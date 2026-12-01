/**
 * Сервис генерации и E-Ink оптимизации книжных иллюстраций (2 ГБ ОЗУ ONYX BOOX Darwin X):
 *
 * Трёхступенчатый отказоустойчивый каскад:
 * 1. Gemini Image API: `['gemini-3.1-flash-lite-image', 'gemini-3.1-flash-image']`.
 * 2. Бесплатный резерв Pollinations.ai (`model=flux&nologo=true`, таймаут 10 секунд):
 *    `768x1024` для обложек и `1024x440` для панорамных гравюр.
 * 3. Мгновенный офлайн-резерв: возврат `null` для подстановки встроенных иллюстраций
 *    из `public/engravings/` или `/covers/custom-default-cover.jpg`.
 *
 * Оптимизация ОЗУ и энергосбережения (`compressImageForEink`):
 * - Пропускает любое сгенерированное или загруженное изображение (Gemini / Pollinations.ai)
 *   через скрытый `<canvas>` (600px для гравюр, 420px для обложек, пропорциональный aspectRatio);
 * - Переводит пиксели в чистые 16 градаций серого с лёгким повышением контраста прямо на canvas;
 * - Экспортирует в компактный `image/webp` (0.75) с fallback на `image/jpeg` (0.75);
 * - Явно освобождает буфер (`canvas.width = 0; canvas.height = 0`) и отзывает временные blob URL;
 * - Ограничивает размер in-memory кэша иллюстраций (LRU на 12 записей) для экономии ОЗУ.
 */

import { GoogleGenAI } from '@google/genai';
import type { KeyValueStorage, QuestPassport, StoryParagraph } from '../types/game';
import { resolveVerifiedApiKey } from './apiKeyManager';

export const IMAGE_MODEL_CANDIDATES = [
  'gemini-3.1-flash-lite-image',
  'gemini-3.1-flash-image',
] as const;

export const POLLINATIONS_IMAGE_BASE_URL = 'https://image.pollinations.ai/prompt';
export const POLLINATIONS_TIMEOUT_MS = 10_000;
export const POLLINATIONS_COVER_DIMENSIONS = { width: 768, height: 1024 } as const;
export const POLLINATIONS_ENGRAVING_DIMENSIONS = { width: 1024, height: 440 } as const;

export const EINK_ENGRAVING_MAX_WIDTH_PX = 600;
export const EINK_COVER_MAX_WIDTH_PX = 420;
export const EINK_COMPRESSION_QUALITY = 0.75;
export const EINK_GRAYSCALE_CONTRAST_FACTOR = 1.25;
export const MAX_ILLUSTRATION_WIDTH_PX = EINK_ENGRAVING_MAX_WIDTH_PX;
export const ILLUSTRATION_COMPRESSION_QUALITY = EINK_COMPRESSION_QUALITY;

const MAX_IN_MEMORY_CACHE_ENTRIES = 12;
const coverCache = new Map<string, string>();
const paragraphIllustrationCache = new Map<string, string>();
let cachedWorkingImageModel: string | null = null;

function setBoundedCacheEntry(cache: Map<string, string>, key: string, value: string): void {
  if (cache.has(key)) {
    cache.delete(key);
  }
  cache.set(key, value);
  while (cache.size > MAX_IN_MEMORY_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (typeof oldestKey === 'string') {
      cache.delete(oldestKey);
    } else {
      break;
    }
  }
}

export const CLASSIC_90S_BOOK_COVER_STYLE_FORMULA =
  'Classic late-1980s and early-1990s fantasy book cover painting in the style of Larry Elmore and Michael Whelan, traditional oil and gouache illustration, dramatic chiaroscuro lighting, rich textured brushwork, slightly aged offset print color palette, no text, no borders';

/**
 * Формирует промпт для обложки книги-игры по единой стилевой формуле
 * классической фэнтези-живописи Элмора и Уэлана.
 */
export function buildBookCoverPrompt(questPassport: QuestPassport): string {
  const baseScene =
    questPassport.coverPrompt && questPassport.coverPrompt.trim().length > 0
      ? questPassport.coverPrompt.trim()
      : `Dark fantasy adventure scene inspired by "${questPassport.title}": ${questPassport.premise}`;

  return [
    `${CLASSIC_90S_BOOK_COVER_STYLE_FORMULA}.`,
    `Scene: ${baseScene}.`,
    'IMPORTANT: Pure illustration only, NO text, NO letters, NO typography, NO logos, NO borders.',
  ].join(' ');
}

export const ULTRA_WIDE_ENGRAVING_HEADPIECE_PROMPT =
  'ultra-wide horizontal panoramic woodcut ink engraving book headpiece on pure white background, isolated black ink line art with delicate cross-hatching, edges fading naturally into white paper, no frame, no border, no text';

/**
 * Формирует панорамный промпт для внутренней книжной заставки параграфа в режиме E-Ink:
 * всегда генерирует высококонтрастную панорамную чёрно-белую тушевую гравюру-заставку без рамки
 * на чистом белом фоне `#FFFFFF`.
 */
export function buildParagraphIllustrationPrompt(
  paragraph: Pick<
    StoryParagraph,
    'number' | 'title' | 'content' | 'illustrationPrompt' | 'isMajorEvent'
  >,
  questPassport?: QuestPassport,
): string {
  const sceneDescription =
    paragraph.illustrationPrompt && paragraph.illustrationPrompt.trim().length > 0
      ? paragraph.illustrationPrompt.trim()
      : `Fantasy dungeon scene from chapter ${paragraph.number}${
          questPassport ? ` of "${questPassport.title}"` : ''
        }`;

  return [
    `${ULTRA_WIDE_ENGRAVING_HEADPIECE_PROMPT}.`,
    'wide horizontal panoramic woodcut ink engraving book headpiece illustration showing key details of the scene, high-contrast black ink on pure white paper #FFFFFF, no text.',
    'Style: Classic 1990s fantasy gamebook interior black-and-white pen and ink woodcut engraving illustration optimized for E-Ink display.',
    `Scene: ${sceneDescription}.`,
    'Detailed crosshatching, fine black ink linework on pure white background, edges fading naturally into white paper, medieval woodblock print aesthetic.',
    'IMPORTANT: Pure black ink line art only, NO color, NO gray wash, NO text, NO letters, NO numbers, NO watermarks, NO frame, NO borders.',
  ].join(' ');
}

/**
 * Рассчитывает целевые размеры изображения для E-Ink с сохранением пропорций (`aspectRatio`)
 * без увеличения маленьких картинок.
 */
export function calculateEinkTargetDimensions(
  srcWidth: number,
  srcHeight: number,
  maxWidth: number = EINK_ENGRAVING_MAX_WIDTH_PX,
): { readonly width: number; readonly height: number } {
  const safeMaxWidth = Math.max(1, Math.round(maxWidth));
  const safeSrcWidth = Number.isFinite(srcWidth) && srcWidth > 0 ? srcWidth : safeMaxWidth;
  const safeSrcHeight = Number.isFinite(srcHeight) && srcHeight > 0 ? srcHeight : safeMaxWidth;

  const scale = safeSrcWidth > safeMaxWidth ? safeMaxWidth / safeSrcWidth : 1;
  return {
    width: Math.max(1, Math.round(safeSrcWidth * scale)),
    height: Math.max(1, Math.round(safeSrcHeight * scale)),
  };
}

/**
 * Переводит буфер RGBA-пикселей на canvas в чистые 16 градаций серого (4-битная шкала Carta 1300:
 * `0, 17, 34, ..., 255`) с лёгким повышением контраста для чёткого отображения на E-Ink.
 * Мутирует массив на месте без дополнительных аллокаций памяти.
 */
export function quantizeRgbaToEink16Grayscale(
  rgba: Uint8ClampedArray,
  contrastFactor: number = EINK_GRAYSCALE_CONTRAST_FACTOR,
): Uint8ClampedArray {
  for (let i = 0; i < rgba.length; i += 4) {
    const luma = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
    const boosted = (luma - 128) * contrastFactor + 128;
    const clamped = boosted < 0 ? 0 : boosted > 255 ? 255 : boosted;
    const quantized = Math.round(clamped / 17) * 17;
    rgba[i] = quantized;
    rgba[i + 1] = quantized;
    rgba[i + 2] = quantized;
    rgba[i + 3] = 255;
  }
  return rgba;
}

function exportCanvasToEinkDataUrl(
  canvas: HTMLCanvasElement,
  quality: number = EINK_COMPRESSION_QUALITY,
): string | null {
  try {
    const webp = canvas.toDataURL('image/webp', quality);
    if (webp && webp.startsWith('data:image/webp;base64,')) {
      return webp;
    }
  } catch {
    // Fallback на JPEG ниже
  }

  try {
    const jpeg = canvas.toDataURL('image/jpeg', quality);
    if (jpeg && jpeg.startsWith('data:image/jpeg;base64,')) {
      return jpeg;
    }
  } catch {
    // Не удалось экспортировать canvas
  }

  return null;
}

function renderImageToEinkCanvasDataUrl(
  img: HTMLImageElement,
  maxWidth: number = EINK_ENGRAVING_MAX_WIDTH_PX,
  quality: number = EINK_COMPRESSION_QUALITY,
): string | null {
  const canvas = document.createElement('canvas');
  try {
    const { width, height } = calculateEinkTargetDimensions(
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      maxWidth,
    );
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return null;
    }

    // Заливаем подложку чистым белым цветом #FFFFFF на случай прозрачных областей PNG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    try {
      const imageData = ctx.getImageData(0, 0, width, height);
      quantizeRgbaToEink16Grayscale(imageData.data, EINK_GRAYSCALE_CONTRAST_FACTOR);
      ctx.putImageData(imageData, 0, 0);
    } catch {
      // Если пиксельный доступ ограничен CORS, используем стандартный фильтр grayscale на контексте
    }

    return exportCanvasToEinkDataUrl(canvas, quality);
  } finally {
    // Явно обнуляем размеры временного canvas для мгновенного освобождения ОЗУ (2 ГБ на Darwin X)
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Клиентское сжатие и конвертация любого изображения (data URL или blob URL от Gemini / Pollinations.ai)
 * в лёгкий ч/б WebP (16 градаций серого, качество 0.75, fallback на JPEG 0.75)
 * с мгновенным освобождением памяти временного `<canvas>`.
 * В среде без DOM/Canvas (например, в unit-тестах Node.js) возвращает исходный URL.
 */
export async function compressImageForEink(
  dataUrlOrBlobUrl: string,
  maxWidth: number = EINK_ENGRAVING_MAX_WIDTH_PX,
): Promise<string> {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return dataUrlOrBlobUrl;
  }

  return new Promise<string>((resolve) => {
    const img = new Image();
    const cleanupImage = () => {
      img.onload = null;
      img.onerror = null;
      img.src = '';
    };

    try {
      if (!dataUrlOrBlobUrl.startsWith('data:')) {
        img.crossOrigin = 'anonymous';
      }

      img.onload = () => {
        try {
          const exported = renderImageToEinkCanvasDataUrl(
            img,
            maxWidth,
            EINK_COMPRESSION_QUALITY,
          );
          resolve(exported || dataUrlOrBlobUrl);
        } catch {
          resolve(dataUrlOrBlobUrl);
        } finally {
          cleanupImage();
        }
      };

      img.onerror = () => {
        cleanupImage();
        resolve(dataUrlOrBlobUrl);
      };

      img.src = dataUrlOrBlobUrl;
    } catch {
      cleanupImage();
      resolve(dataUrlOrBlobUrl);
    }
  });
}

/**
 * Обратно совместимая обёртка над `compressImageForEink`.
 */
export async function compressImageDataUrl(
  rawDataUrl: string,
  maxWidth: number = EINK_ENGRAVING_MAX_WIDTH_PX,
): Promise<string> {
  return compressImageForEink(rawDataUrl, maxWidth);
}

/**
 * Проверяет, вернул ли Gemini Image API ошибку квоты / биллинга / недоступности модели
 * (`429` / `403` / `404`), при которой нужно перейти к резерву Pollinations.ai.
 */
export function isGeminiImageFallbackError(error: unknown): boolean {
  if (!error) return false;

  let statusCode: number | null = null;
  const parts: string[] = [];

  if (typeof error === 'object') {
    const errObj = error as {
      status?: unknown;
      code?: unknown;
      message?: unknown;
      error?: { code?: unknown; status?: unknown; message?: unknown };
    };
    for (const candidate of [errObj.status, errObj.code, errObj.error?.code]) {
      if (typeof candidate === 'number' && Number.isFinite(candidate)) {
        statusCode = candidate;
        break;
      }
    }
    if (typeof errObj.message === 'string') parts.push(errObj.message);
    if (typeof errObj.error?.message === 'string') parts.push(errObj.error.message);
  } else if (typeof error === 'string') {
    parts.push(error);
  }

  try {
    const serialized = JSON.stringify(error);
    if (serialized && serialized !== '{}') {
      parts.push(serialized);
    }
  } catch {
    // Игнорируем циклические объекты
  }

  if (statusCode === 429 || statusCode === 403 || statusCode === 404) {
    return true;
  }

  const normalized = parts.join(' ').toLowerCase();
  return (
    normalized.includes('"code":429') ||
    normalized.includes('"code": 429') ||
    normalized.includes('status 429') ||
    normalized.includes('resource_exhausted') ||
    normalized.includes('quota') ||
    normalized.includes('too many requests') ||
    normalized.includes('"code":403') ||
    normalized.includes('"code": 403') ||
    normalized.includes('status 403') ||
    normalized.includes('permission_denied') ||
    normalized.includes('billing') ||
    normalized.includes('forbidden') ||
    normalized.includes('proxy_generation_disabled') ||
    normalized.includes('"code":404') ||
    normalized.includes('"code": 404') ||
    normalized.includes('status 404') ||
    normalized.includes('not_found') ||
    normalized.includes('is not found') ||
    normalized.includes('model not found')
  );
}

/**
 * Вычисляет детерминированный положительный seed из строки (для воспроизводимости иллюстраций).
 */
export function computeDeterministicSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (Math.abs(hash) % 99_999_999) + 1;
}

/**
 * Формирует URL бесплатного резервного генератора Pollinations.ai:
 * `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=${w}&height=${h}&model=flux&nologo=true&seed=${seed}`
 */
export function buildPollinationsImageUrl(params: {
  readonly prompt: string;
  readonly width: number;
  readonly height: number;
  readonly seed: number;
}): string {
  const sanitizedPrompt = params.prompt.replace(/\s+/g, ' ').trim().slice(0, 750);
  const encodedPrompt = encodeURIComponent(sanitizedPrompt);
  const width = Math.max(64, Math.round(params.width));
  const height = Math.max(64, Math.round(params.height));
  const seed = Math.max(1, Math.round(Math.abs(params.seed)));
  return `${POLLINATIONS_IMAGE_BASE_URL}/${encodedPrompt}?width=${width}&height=${height}&model=flux&nologo=true&seed=${seed}`;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const runtimeBuffer = (
    globalThis as {
      Buffer?: { from: (arr: Uint8Array) => { toString: (enc: string) => string } };
    }
  ).Buffer;
  if (runtimeBuffer) {
    return runtimeBuffer.from(bytes).toString('base64');
  }

  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function blobToDataUrl(
  blob: Blob,
  fallbackMimeType: string = 'image/jpeg',
): Promise<string | null> {
  if (typeof FileReader !== 'undefined') {
    const readerResult = await new Promise<string | null>((resolve) => {
      try {
        const reader = new FileReader();
        reader.onloadend = () => {
          resolve(typeof reader.result === 'string' ? reader.result : null);
        };
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      } catch {
        resolve(null);
      }
    });
    if (readerResult && readerResult.startsWith('data:image/')) {
      return readerResult;
    }
  }

  if (typeof blob.arrayBuffer === 'function') {
    const buffer = await blob.arrayBuffer();
    if (buffer.byteLength === 0) {
      return null;
    }
    const mimeType =
      blob.type && blob.type.startsWith('image/') ? blob.type : fallbackMimeType;
    return `data:${mimeType};base64,${arrayBufferToBase64(buffer)}`;
  }

  return null;
}

async function loadImageUrlViaCanvasForEink(
  url: string,
  timeoutMs: number,
  maxWidth: number = EINK_ENGRAVING_MAX_WIDTH_PX,
): Promise<string | null> {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined' ||
    timeoutMs <= 0
  ) {
    return null;
  }

  return new Promise<string | null>((resolve) => {
    let settled = false;
    const img = new Image();

    const finish = (value: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      img.src = '';
      resolve(value);
    };

    const timer = setTimeout(() => finish(null), timeoutMs);

    try {
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const exported = renderImageToEinkCanvasDataUrl(
            img,
            maxWidth,
            EINK_COMPRESSION_QUALITY,
          );
          finish(exported);
        } catch {
          finish(null);
        }
      };
      img.onerror = () => finish(null);
      img.src = url;
    } catch {
      finish(null);
    }
  });
}

/**
 * Загружает изображение с Pollinations.ai с жёстким таймаутом (по умолчанию 10 секунд)
 * и сжимает его через `compressImageForEink` в лёгкий ч/б WebP (0.75) с fallback на JPEG (0.75).
 * При таймауте или сбое возвращает `null`.
 */
export async function fetchPollinationsIllustrationAsJpeg(
  url: string,
  options?: {
    readonly timeoutMs?: number;
    readonly maxWidth?: number;
    readonly fetchFn?: typeof fetch;
  },
): Promise<string | null> {
  const timeoutMs = options?.timeoutMs ?? POLLINATIONS_TIMEOUT_MS;
  const maxWidth = options?.maxWidth ?? EINK_ENGRAVING_MAX_WIDTH_PX;
  const fetchImpl = options?.fetchFn ?? (typeof fetch === 'function' ? fetch : undefined);
  const startedAt = Date.now();

  if (fetchImpl) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => {
      controller?.abort();
    }, timeoutMs);

    try {
      const response = await fetchImpl(url, {
        method: 'GET',
        signal: controller?.signal,
      });
      clearTimeout(timer);

      if (response.ok) {
        const contentType = response.headers?.get?.('content-type')?.toLowerCase() ?? '';
        const isImageResponse = !contentType || contentType.startsWith('image/');
        if (isImageResponse) {
          if (
            typeof response.blob === 'function' &&
            typeof window !== 'undefined' &&
            typeof URL !== 'undefined' &&
            typeof URL.createObjectURL === 'function'
          ) {
            const blob = await response.blob();
            const blobUrl = URL.createObjectURL(blob);
            try {
              const compressed = await compressImageForEink(blobUrl, maxWidth);
              if (compressed.startsWith('data:image/')) {
                return compressed;
              }
              const fallbackDataUrl = await blobToDataUrl(blob, 'image/jpeg');
              if (fallbackDataUrl) {
                return await compressImageForEink(fallbackDataUrl, maxWidth);
              }
            } finally {
              URL.revokeObjectURL(blobUrl);
            }
          } else {
            let rawDataUrl: string | null = null;

            if (typeof response.blob === 'function') {
              const blob = await response.blob();
              rawDataUrl = await blobToDataUrl(blob, 'image/jpeg');
            } else if (typeof response.arrayBuffer === 'function') {
              const buffer = await response.arrayBuffer();
              if (buffer.byteLength > 0) {
                rawDataUrl = `data:image/jpeg;base64,${arrayBufferToBase64(buffer)}`;
              }
            }

            if (rawDataUrl) {
              const compressed = await compressImageForEink(rawDataUrl, maxWidth);
              if (
                compressed.startsWith('data:image/webp;base64,') ||
                compressed.startsWith('data:image/jpeg;base64,')
              ) {
                return compressed;
              }
              const base64Index = compressed.indexOf(';base64,');
              if (base64Index !== -1) {
                return `data:image/jpeg;base64,${compressed.slice(
                  base64Index + ';base64,'.length,
                )}`;
              }
            }
          }
        }
      }
    } catch {
      clearTimeout(timer);
    }
  }

  const remainingMs = timeoutMs - (Date.now() - startedAt);
  if (remainingMs > 300) {
    return await loadImageUrlViaCanvasForEink(url, remainingMs, maxWidth);
  }

  return null;
}

/**
 * Извлекает первую картинку (`inlineData`) из ответа `ai.models.generateContent`.
 */
export function extractInlineImageFromResponse(response: unknown): string | null {
  if (!response || typeof response !== 'object') {
    return null;
  }

  const candidates = (response as {
    candidates?: Array<{
      content?: {
        parts?: Array<{
          inlineData?: {
            data?: string;
            mimeType?: string;
          };
        }>;
      };
    }>;
  }).candidates;

  if (!Array.isArray(candidates) || candidates.length === 0) {
    return null;
  }

  const parts = candidates[0]?.content?.parts;
  if (!Array.isArray(parts)) {
    return null;
  }

  for (const part of parts) {
    const base64Data = part?.inlineData?.data;
    if (typeof base64Data === 'string' && base64Data.trim().length > 0) {
      const mimeType =
        typeof part?.inlineData?.mimeType === 'string' && part.inlineData.mimeType.trim()
          ? part.inlineData.mimeType.trim()
          : 'image/png';
      return `data:${mimeType};base64,${base64Data.trim()}`;
    }
  }

  return null;
}

export type SupportedIllustrationAspectRatio = '3:4' | '4:3' | '1:1' | '16:9' | '21:9';

export interface IllustrationCascadeDeps {
  readonly invokeGeminiImage?: (
    modelName: string,
    aspectRatio: SupportedIllustrationAspectRatio,
    prompt: string,
  ) => Promise<unknown>;
  readonly fetchFn?: typeof fetch;
  readonly pollinationsTimeoutMs?: number;
}

/**
 * Выполняет трёхступенчатый каскад генерации иллюстрации с E-Ink оптимизацией памяти:
 * 1) Gemini Image API (`gemini-3.1-flash-lite-image` -> `gemini-3.1-flash-image`) + `compressImageForEink`;
 * 2) При ошибке квоты/биллинга/модели (`429` / `403` / `404`) или отсутствии результата — Pollinations.ai
 *    с таймаутом 10 секунд + `compressImageForEink`;
 * 3) Если и Pollinations не ответил — возвращает `null` для мгновенного офлайн-резерва.
 */
export async function requestIllustrationWithCascade(params: {
  readonly prompt: string;
  readonly aspectRatio: SupportedIllustrationAspectRatio;
  readonly pollinationsWidth: number;
  readonly pollinationsHeight: number;
  readonly einkMaxWidth: number;
  readonly seed: number;
  readonly storage?: KeyValueStorage;
  readonly deps?: IllustrationCascadeDeps;
}): Promise<string | null> {
  const apiKey = params.deps?.invokeGeminiImage
    ? 'TEST_KEY'
    : await resolveVerifiedApiKey(params.storage);

  if (!apiKey) {
    return null;
  }

  const modelsToTry =
    cachedWorkingImageModel &&
    IMAGE_MODEL_CANDIDATES.includes(
      cachedWorkingImageModel as (typeof IMAGE_MODEL_CANDIDATES)[number],
    )
      ? [
          cachedWorkingImageModel,
          ...IMAGE_MODEL_CANDIDATES.filter((m) => m !== cachedWorkingImageModel),
        ]
      : [...IMAGE_MODEL_CANDIDATES];

  const aspectRatiosToTry: SupportedIllustrationAspectRatio[] =
    params.aspectRatio === '21:9' ? ['21:9', '16:9'] : [params.aspectRatio];

  const ai = params.deps?.invokeGeminiImage ? null : new GoogleGenAI({ apiKey });

  let lastGeminiError: unknown = null;

  // Шаг 1: Gemini Image API -> compressImageForEink
  for (const modelName of modelsToTry) {
    for (const candidateAspectRatio of aspectRatiosToTry) {
      try {
        const response = params.deps?.invokeGeminiImage
          ? await params.deps.invokeGeminiImage(
              modelName,
              candidateAspectRatio,
              params.prompt,
            )
          : await ai!.models.generateContent({
              model: modelName,
              contents: {
                parts: [{ text: params.prompt }],
              },
              config: {
                imageConfig: {
                  aspectRatio: candidateAspectRatio,
                },
              },
            });

        const rawDataUrl = extractInlineImageFromResponse(response);
        if (rawDataUrl) {
          cachedWorkingImageModel = modelName;
          return await compressImageForEink(rawDataUrl, params.einkMaxWidth);
        }
      } catch (error) {
        lastGeminiError = error;
        if (cachedWorkingImageModel === modelName) {
          cachedWorkingImageModel = null;
        }
        if (isGeminiImageFallbackError(error)) {
          break;
        }
      }
    }
  }

  // Шаг 2: Бесплатный резерв Pollinations.ai -> compressImageForEink
  const shouldFallbackToPollinations =
    lastGeminiError === null || isGeminiImageFallbackError(lastGeminiError);

  if (shouldFallbackToPollinations) {
    const pollinationsUrl = buildPollinationsImageUrl({
      prompt: params.prompt,
      width: params.pollinationsWidth,
      height: params.pollinationsHeight,
      seed: params.seed,
    });

    const pollinationsDataUrl = await fetchPollinationsIllustrationAsJpeg(pollinationsUrl, {
      timeoutMs: params.deps?.pollinationsTimeoutMs ?? POLLINATIONS_TIMEOUT_MS,
      maxWidth: params.einkMaxWidth,
      fetchFn: params.deps?.fetchFn,
    });

    if (pollinationsDataUrl) {
      return pollinationsDataUrl;
    }
  }

  // Шаг 3: Мгновенный офлайн-резерв
  return null;
}

/**
 * Генерирует книжную обложку (`768x1024`, сжимается до `420px` ч/б WebP 0.75)
 * через трёхступенчатый каскад: Gemini Image API -> Pollinations.ai -> null (офлайн-обложка).
 */
export async function generateBookCoverIllustration(
  questPassport: QuestPassport,
  options?: {
    forceRefresh?: boolean;
    storage?: KeyValueStorage;
    deps?: IllustrationCascadeDeps;
  },
): Promise<string | null> {
  const cacheKey = `${questPassport.id}::${questPassport.title}::${questPassport.premise}`;
  if (!options?.forceRefresh && coverCache.has(cacheKey)) {
    return coverCache.get(cacheKey) ?? null;
  }

  const prompt = buildBookCoverPrompt(questPassport);
  const seed = options?.forceRefresh
    ? Math.floor(Math.random() * 99_999_999) + 1
    : computeDeterministicSeed(cacheKey);

  const dataUrl = await requestIllustrationWithCascade({
    prompt,
    aspectRatio: '3:4',
    pollinationsWidth: POLLINATIONS_COVER_DIMENSIONS.width,
    pollinationsHeight: POLLINATIONS_COVER_DIMENSIONS.height,
    einkMaxWidth: EINK_COVER_MAX_WIDTH_PX,
    seed,
    storage: options?.storage,
    deps: options?.deps,
  });

  if (dataUrl) {
    setBoundedCacheEntry(coverCache, cacheKey, dataUrl);
  }
  return dataUrl;
}

/**
 * Генерирует ультраширокую панорамную чёрно-белую тушевую гравюру-заставку
 * (`1024x440`, сжимается до `600px` ч/б WebP 0.75)
 * через трёхступенчатый каскад: Gemini Image API -> Pollinations.ai -> null (встроенная гравюра).
 */
export async function generateParagraphIllustration(
  paragraph: Pick<
    StoryParagraph,
    'number' | 'title' | 'content' | 'illustrationPrompt' | 'isMajorEvent'
  >,
  questPassport?: QuestPassport,
  options?: {
    forceRefresh?: boolean;
    storage?: KeyValueStorage;
    deps?: IllustrationCascadeDeps;
  },
): Promise<string | null> {
  const cacheKey = `${questPassport?.id ?? 'quest'}::§${paragraph.number}::ink::${
    paragraph.illustrationPrompt ?? ''
  }`;

  if (!options?.forceRefresh && paragraphIllustrationCache.has(cacheKey)) {
    return paragraphIllustrationCache.get(cacheKey) ?? null;
  }

  const prompt = buildParagraphIllustrationPrompt(paragraph, questPassport);
  const seed = options?.forceRefresh
    ? Math.floor(Math.random() * 99_999_999) + 1
    : computeDeterministicSeed(cacheKey);

  const dataUrl = await requestIllustrationWithCascade({
    prompt,
    aspectRatio: '21:9',
    pollinationsWidth: POLLINATIONS_ENGRAVING_DIMENSIONS.width,
    pollinationsHeight: POLLINATIONS_ENGRAVING_DIMENSIONS.height,
    einkMaxWidth: EINK_ENGRAVING_MAX_WIDTH_PX,
    seed,
    storage: options?.storage,
    deps: options?.deps,
  });

  if (dataUrl) {
    setBoundedCacheEntry(paragraphIllustrationCache, cacheKey, dataUrl);
  }
  return dataUrl;
}

/**
 * Очищает in-memory кэш сгенерированных иллюстраций и сбрасывает рабочую модель.
 */
export function clearIllustrationCache(): void {
  coverCache.clear();
  paragraphIllustrationCache.clear();
  cachedWorkingImageModel = null;
}
