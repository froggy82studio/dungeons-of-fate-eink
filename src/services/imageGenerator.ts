/**
 * Сервис генерации и E-Ink оптимизации книжных иллюстраций (2 ГБ ОЗУ ONYX BOOX Darwin X):
 *
 * Трёхступенчатый отказоустойчивый каскад:
 * 1. Gemini Image API: `['gemini-3.1-flash-lite-image', 'gemini-3.1-flash-image']`.
 *    Любой сбой шага Gemini (включая `PROXY_GENERATION_DISABLED`, 400, 403, 404, 429,
 *    сетевую ошибку или текстовый ответ без картинки) автоматически переходит к шагу 2.
 * 2. Бесплатный резерв Pollinations.ai (`model=flux&nologo=true`, таймаут 10 секунд, пауза 46 сек.):
 *    - в веб-приложении с `server.ts` идёт через серверный прокси `/api/pollinations-image` (без `Origin`);
 *    - в статических сборках и Android APK (Capacitor / `file:` / при 404 от `/api/...`) сразу загружается
 *      через `new Image()` (`crossOrigin = 'anonymous'`) на `<canvas>` и проходит E-Ink-сжатие;
 *    - отсеивает цветную абстрактную заглушку (`> 15%` пикселей с `max-min > 45`)
 *      и нижнюю белую плашку «Free limit reached».
 * 3. Мгновенный офлайн-резерв: возврат `null` для подстановки встроенных иллюстраций
 *    из `public/engravings/` или `/covers/custom-default-cover.jpg`.
 */

import { GoogleGenAI } from '@google/genai';
import type { KeyValueStorage, QuestPassport, StoryParagraph } from '../types/game';
import { resolveVerifiedApiKey } from './apiKeyManager';

export const IMAGE_MODEL_CANDIDATES = [
  'gemini-3.1-flash-lite-image',
  'gemini-3.1-flash-image',
] as const;

export const POLLINATIONS_IMAGE_BASE_URL = 'https://image.pollinations.ai/prompt';
export const POLLINATIONS_PROXY_PATH = '/api/pollinations-image';
export const POLLINATIONS_PROMPT_MAX_LENGTH = 750;
export const POLLINATIONS_TIMEOUT_MS = 10_000;
export const POLLINATIONS_COOLDOWN_MS = 46_000;
export const POLLINATIONS_COVER_DIMENSIONS = { width: 768, height: 1024 } as const;
export const POLLINATIONS_ENGRAVING_DIMENSIONS = { width: 1024, height: 440 } as const;
export const POLLINATIONS_COLOR_SATURATION_THRESHOLD = 45;
export const POLLINATIONS_MAX_COLORFUL_PIXEL_RATIO = 0.15;

export const EINK_ENGRAVING_MAX_WIDTH_PX = 600;
export const EINK_COVER_MAX_WIDTH_PX = 420;
export const EINK_COMPRESSION_QUALITY = 0.75;
export const EINK_GRAYSCALE_CONTRAST_FACTOR = 1.45;
export const EINK_WHITE_THRESHOLD = 165;
export const MAX_ILLUSTRATION_WIDTH_PX = EINK_ENGRAVING_MAX_WIDTH_PX;
export const ILLUSTRATION_COMPRESSION_QUALITY = EINK_COMPRESSION_QUALITY;

export const STRICT_EINK_STYLE_CLAUSE =
  'black and white ink woodcut engraving illustration isolated on pure white #FFFFFF background, crisp black line art, high contrast, no dark background, no gray fill';

const MAX_IN_MEMORY_CACHE_ENTRIES = 12;
const coverCache = new Map<string, string>();
const paragraphIllustrationCache = new Map<string, string>();
let cachedWorkingImageModel: string | null = null;
let lastPollinationsRequestTime = 0;
let serverPollinationsProxyUnavailable = false;

export type IllustrationFailureReason =
  | 'missing_key'
  | 'pollinations_cooldown'
  | 'pollinations_overloaded'
  | 'pollinations_placeholder'
  | 'pollinations_timeout'
  | 'pollinations_unavailable';

export interface IllustrationGenerationResult {
  readonly url: string | null;
  readonly source: 'cache' | 'gemini' | 'pollinations' | 'offline_fallback';
  readonly failureReason: IllustrationFailureReason | null;
  readonly cooldownRemainingSeconds: number;
  readonly userNotice: string | null;
}

export function getLastPollinationsRequestTime(): number {
  return lastPollinationsRequestTime;
}

export function resetPollinationsCooldown(): void {
  lastPollinationsRequestTime = 0;
}

export function resetPollinationsProxyAvailability(): void {
  serverPollinationsProxyUnavailable = false;
}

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
  '1990s dark fantasy gamebook cover composition in the dramatic style of Larry Elmore and Michael Whelan, detailed pen-and-ink woodcut engraving, crisp black ink hatching';

export const BOOK_COVER_PROMPT_SUFFIX =
  'IMPORTANT: Pure black ink on pure white #FFFFFF paper, NO text, NO letters, NO borders.';

export const PARAGRAPH_ENGRAVING_PROMPT_SUFFIX =
  'IMPORTANT: Pure black ink only, NO color, NO gray wash, NO frame, NO text, NO borders.';

/**
 * Аккуратно обрезает строку по границе слова, укладываясь строго в `maxLength`.
 */
export function truncatePromptAtWordBoundary(text: string, maxLength: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (maxLength <= 0) {
    return '';
  }
  if (normalized.length <= maxLength) {
    return normalized;
  }
  if (maxLength <= 3) {
    return normalized.slice(0, maxLength);
  }
  const sliceLimit = maxLength - 3;
  const rawCut = normalized.slice(0, sliceLimit);
  const lastSpace = rawCut.lastIndexOf(' ');
  const cleanCut =
    lastSpace >= Math.floor(sliceLimit * 0.5)
      ? rawCut.slice(0, lastSpace).trimEnd()
      : rawCut.trimEnd();
  return `${cleanCut}...`;
}

function assembleBudgetedPrompt(params: {
  readonly prefix: string;
  readonly scene: string;
  readonly suffix: string;
  readonly maxLength?: number;
}): string {
  const limit = params.maxLength ?? POLLINATIONS_PROMPT_MAX_LENGTH;
  const prefix = params.prefix.replace(/\s+/g, ' ').trim();
  const suffix = params.suffix.replace(/\s+/g, ' ').trim();
  const cleanScene = params.scene.replace(/\s+/g, ' ').replace(/[.]+$/, '').trim();

  // Формат: `${prefix} Scene: ${trimmedScene}. ${suffix}`
  const fixedOverhead = prefix.length + ' Scene: '.length + '. '.length + suffix.length;
  const availableSceneChars = Math.max(0, limit - fixedOverhead);
  const trimmedScene = truncatePromptAtWordBoundary(cleanScene, availableSceneChars);

  const combined =
    trimmedScene.length > 0
      ? `${prefix} Scene: ${trimmedScene}. ${suffix}`
      : `${prefix} ${suffix}`;

  return combined.length <= limit ? combined : combined.slice(0, limit);
}

/**
 * Формирует промпт для обложки книги-игры, сочетая строгий тушевый стиль для E-Ink
 * на чисто белой бумаге `#FFFFFF` и драматическую композицию фэнтези-обложек 1990-х.
 * Гарантированно укладывается в `750` символов, обрезая при необходимости только описание сцены
 * по границе слова и никогда не затрагивая финальные ограничения (`NO text, NO borders`).
 */
export function buildBookCoverPrompt(questPassport: QuestPassport): string {
  const baseScene =
    questPassport.coverPrompt && questPassport.coverPrompt.trim().length > 0
      ? questPassport.coverPrompt.trim()
      : `${questPassport.title}: ${questPassport.premise}`;

  return assembleBudgetedPrompt({
    prefix: `${STRICT_EINK_STYLE_CLAUSE}. ${CLASSIC_90S_BOOK_COVER_STYLE_FORMULA}.`,
    scene: baseScene,
    suffix: BOOK_COVER_PROMPT_SUFFIX,
    maxLength: POLLINATIONS_PROMPT_MAX_LENGTH,
  });
}

export const ULTRA_WIDE_ENGRAVING_HEADPIECE_PROMPT =
  '1990s fantasy gamebook ultra-wide panoramic pen-and-ink woodcut engraving headpiece isolated on pure white #FFFFFF paper, delicate cross-hatching fading into white edges';

/**
 * Формирует панорамный промпт для внутренней книжной заставки параграфа в режиме E-Ink
 * строго в пределах 750 символов (~261 символ каркаса + описание сцены без повторов и кириллицы).
 */
export function buildParagraphIllustrationPrompt(
  paragraph: Pick<
    StoryParagraph,
    'number' | 'title' | 'content' | 'illustrationPrompt' | 'isMajorEvent'
  >,
  _questPassport?: QuestPassport,
): string {
  const sceneDescription =
    paragraph.illustrationPrompt && paragraph.illustrationPrompt.trim().length > 0
      ? paragraph.illustrationPrompt.trim()
      : `Fantasy dungeon scene from chapter ${paragraph.number}`;

  return assembleBudgetedPrompt({
    prefix: `${ULTRA_WIDE_ENGRAVING_HEADPIECE_PROMPT}.`,
    scene: sceneDescription,
    suffix: PARAGRAPH_ENGRAVING_PROMPT_SUFFIX,
    maxLength: POLLINATIONS_PROMPT_MAX_LENGTH,
  });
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
 * Переводит буфер RGBA-пикселей на canvas в чистые 16 градаций серого Carta 1300
 * (`0, 17, 34, ..., 255`):
 * - светлые/серые тона фона (`luma > whiteThreshold`, по умолчанию 165) вытягиваются в чисто белый `255` (`#FFFFFF`);
 * - тёмные штрихи углубляются к `0` (`#000000`) с повышением контраста для чёткого вида тушевой гравюры.
 * Мутирует массив на месте без дополнительных аллокаций памяти.
 */
export function quantizeRgbaToEink16Grayscale(
  rgba: Uint8ClampedArray,
  contrastFactor: number = EINK_GRAYSCALE_CONTRAST_FACTOR,
  whiteThreshold: number = EINK_WHITE_THRESHOLD,
): Uint8ClampedArray {
  for (let i = 0; i < rgba.length; i += 4) {
    const luma = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
    let quantized: number;
    if (luma > whiteThreshold) {
      quantized = 255;
    } else {
      const normalized = luma / whiteThreshold;
      const deepened = Math.pow(Math.max(0, Math.min(1, normalized)), contrastFactor);
      const scaled = deepened * 204;
      const clamped = scaled < 24 ? 0 : scaled > 238 ? 238 : scaled;
      quantized = Math.round(clamped / 17) * 17;
    }
    rgba[i] = quantized;
    rgba[i + 1] = quantized;
    rgba[i + 2] = quantized;
    rgba[i + 3] = 255;
  }
  return rgba;
}

/**
 * Проверяет долю цветных пикселей с высокой насыщенностью (`max(R,G,B) - min(R,G,B) > 45`):
 * если таких пикселей больше 15% кадра, Pollinations прислал цветную абстрактную заглушку
 * вместо запрошенной чёрно-белой тушевой гравюры.
 */
export function isPollinationsColorfulPlaceholderRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): boolean {
  if (width < 4 || height < 4 || rgba.length < width * height * 4) {
    return false;
  }

  const totalPixels = width * height;
  let saturatedPixels = 0;

  for (let i = 0; i < totalPixels * 4; i += 4) {
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const maxChannel = r > g ? (r > b ? r : b) : g > b ? g : b;
    const minChannel = r < g ? (r < b ? r : b) : g < b ? g : b;
    if (maxChannel - minChannel > POLLINATIONS_COLOR_SATURATION_THRESHOLD) {
      saturatedPixels += 1;
    }
  }

  return saturatedPixels / totalPixels > POLLINATIONS_MAX_COLORFUL_PIXEL_RATIO;
}

/**
 * Детектор заглушки Pollinations.ai («Free limit reached» с пчелой или яркая цветная абстракция):
 * 1) отсеивает яркую цветную заглушку (> 15% пикселей с `max(R,G,B) - min(R,G,B) > 45`);
 * 2) проверяет нижние 18% изображения на наличие сплошного чисто-белого прямоугольника
 *    по краям (`>= 94%` чисто-белых пикселей с краёв) и мелкого тёмного текста строго по центру.
 */
export function isPollinationsPlaceholderRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): boolean {
  if (isPollinationsColorfulPlaceholderRgba(rgba, width, height)) {
    return true;
  }

  if (width < 16 || height < 20 || rgba.length < width * height * 4) {
    return false;
  }

  const startY = Math.floor(height * 0.82);
  const leftMarginEnd = Math.floor(width * 0.22);
  const rightMarginStart = Math.ceil(width * 0.78);

  let totalPixels = 0;
  let totalWhite = 0;
  let edgePixels = 0;
  let edgeWhite = 0;
  let edgeDark = 0;
  let centerPixels = 0;
  let centerDark = 0;

  for (let y = startY; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const isPureWhite = r >= 242 && g >= 242 && b >= 242;
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const isDarkText = luma < 155;

      totalPixels += 1;
      if (isPureWhite) totalWhite += 1;

      if (x < leftMarginEnd || x >= rightMarginStart) {
        edgePixels += 1;
        if (isPureWhite) edgeWhite += 1;
        if (isDarkText) edgeDark += 1;
      } else {
        centerPixels += 1;
        if (isDarkText) centerDark += 1;
      }
    }
  }

  if (totalPixels === 0 || edgePixels === 0 || centerPixels === 0) {
    return false;
  }

  const totalWhiteRatio = totalWhite / totalPixels;
  const edgeWhiteRatio = edgeWhite / edgePixels;
  const edgeDarkRatio = edgeDark / edgePixels;
  const centerDarkRatio = centerDark / centerPixels;

  return (
    edgeWhiteRatio >= 0.94 &&
    totalWhiteRatio >= 0.82 &&
    edgeDarkRatio <= 0.015 &&
    centerDarkRatio >= 0.003 &&
    centerDarkRatio <= 0.18
  );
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

interface RenderToCanvasOutcome {
  readonly dataUrl: string | null;
  readonly rejectedAsPlaceholder: boolean;
}

function renderImageToEinkCanvasResult(
  img: HTMLImageElement,
  maxWidth: number = EINK_ENGRAVING_MAX_WIDTH_PX,
  quality: number = EINK_COMPRESSION_QUALITY,
  options?: { readonly rejectPollinationsPlaceholder?: boolean },
): RenderToCanvasOutcome {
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
      return { dataUrl: null, rejectedAsPlaceholder: false };
    }

    // Заливаем подложку чистым белым цветом #FFFFFF на случай прозрачных областей PNG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    try {
      const imageData = ctx.getImageData(0, 0, width, height);
      if (
        options?.rejectPollinationsPlaceholder &&
        isPollinationsPlaceholderRgba(imageData.data, width, height)
      ) {
        return { dataUrl: null, rejectedAsPlaceholder: true };
      }
      quantizeRgbaToEink16Grayscale(
        imageData.data,
        EINK_GRAYSCALE_CONTRAST_FACTOR,
        EINK_WHITE_THRESHOLD,
      );
      ctx.putImageData(imageData, 0, 0);
    } catch {
      // Если пиксельный доступ ограничен CORS, используем стандартный экспорт
    }

    return {
      dataUrl: exportCanvasToEinkDataUrl(canvas, quality),
      rejectedAsPlaceholder: false,
    };
  } finally {
    // Явно обнуляем размеры временного canvas для мгновенного освобождения ОЗУ (2 ГБ на Darwin X)
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Клиентское сжатие и конвертация любого изображения (data URL или blob URL от Gemini / Pollinations.ai)
 * в лёгкий ч/б WebP (16 градаций серого с чистым белым #FFFFFF фоном, качество 0.75, fallback на JPEG 0.75)
 * с мгновенным освобождением памяти временного `<canvas>`.
 * Если включён `rejectPollinationsPlaceholder` и обнаружена цветная заглушка или нижний баннер лимита,
 * отбрасывает картинку и возвращает `null`.
 * В среде без DOM/Canvas (например, в unit-тестах Node.js) возвращает исходный URL.
 */
export async function compressImageForEink(
  dataUrlOrBlobUrl: string,
  maxWidth: number = EINK_ENGRAVING_MAX_WIDTH_PX,
  options?: { readonly rejectPollinationsPlaceholder?: boolean },
): Promise<string | null> {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return dataUrlOrBlobUrl;
  }

  return new Promise<string | null>((resolve) => {
    const img = new Image();
    const cleanupImage = () => {
      img.onload = null;
      img.onerror = null;
      img.src = '';
    };

    try {
      if (!dataUrlOrBlobUrl.startsWith('data:') && !dataUrlOrBlobUrl.startsWith('blob:')) {
        img.crossOrigin = 'anonymous';
      }

      img.onload = () => {
        try {
          const outcome = renderImageToEinkCanvasResult(
            img,
            maxWidth,
            EINK_COMPRESSION_QUALITY,
            options,
          );
          if (outcome.rejectedAsPlaceholder) {
            resolve(null);
            return;
          }
          if (!outcome.dataUrl && options?.rejectPollinationsPlaceholder) {
            resolve(null);
            return;
          }
          resolve(outcome.dataUrl || dataUrlOrBlobUrl);
        } catch {
          resolve(options?.rejectPollinationsPlaceholder ? null : dataUrlOrBlobUrl);
        } finally {
          cleanupImage();
        }
      };

      img.onerror = () => {
        cleanupImage();
        resolve(options?.rejectPollinationsPlaceholder ? null : dataUrlOrBlobUrl);
      };

      img.src = dataUrlOrBlobUrl;
    } catch {
      cleanupImage();
      resolve(options?.rejectPollinationsPlaceholder ? null : dataUrlOrBlobUrl);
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
  const result = await compressImageForEink(rawDataUrl, maxWidth);
  return result ?? rawDataUrl;
}

/**
 * Проверяет, вернул ли Gemini Image API ошибку (400, 401, 403, 404, 429, 5xx,
 * `PROXY_GENERATION_DISABLED`, сетевой сбой или ограничение региона), при которой нужно
 * перейти к резерву Pollinations.ai.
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

  if (
    statusCode === 400 ||
    statusCode === 401 ||
    statusCode === 403 ||
    statusCode === 404 ||
    statusCode === 429 ||
    (statusCode !== null && statusCode >= 500)
  ) {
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
    normalized.includes('model not found') ||
    normalized.includes('"code":400') ||
    normalized.includes('"code": 400') ||
    normalized.includes('status 400') ||
    normalized.includes('invalid_argument') ||
    normalized.includes('failed_precondition') ||
    normalized.includes('"code":401') ||
    normalized.includes('"code": 401') ||
    normalized.includes('unauthenticated') ||
    normalized.includes('failed to fetch') ||
    normalized.includes('networkerror') ||
    normalized.includes('network error') ||
    normalized.includes('timeout') ||
    normalized.includes('econnreset')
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
 * Формирует прямой URL бесплатного резервного генератора Pollinations.ai:
 * `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=${w}&height=${h}&model=flux&nologo=true&seed=${seed}`
 */
export function buildPollinationsImageUrl(params: {
  readonly prompt: string;
  readonly width: number;
  readonly height: number;
  readonly seed: number;
}): string {
  const sanitizedPrompt = params.prompt
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, POLLINATIONS_PROMPT_MAX_LENGTH);
  const encodedPrompt = encodeURIComponent(sanitizedPrompt);
  const width = Math.max(64, Math.round(params.width));
  const height = Math.max(64, Math.round(params.height));
  const seed = Math.max(1, Math.round(Math.abs(params.seed)));
  return `${POLLINATIONS_IMAGE_BASE_URL}/${encodedPrompt}?width=${width}&height=${height}&model=flux&nologo=true&seed=${seed}`;
}

/**
 * Формирует URL серверного прокси `/api/pollinations-image` (для веб-режима с `server.ts`,
 * чтобы сервер запрашивал Pollinations.ai без заголовка `Origin` и блокировки Cloudflare Turnstile 403).
 */
export function buildPollinationsProxyUrl(params: {
  readonly prompt: string;
  readonly width: number;
  readonly height: number;
  readonly seed: number;
}): string {
  const sanitizedPrompt = params.prompt
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, POLLINATIONS_PROMPT_MAX_LENGTH);
  const width = Math.max(64, Math.round(params.width));
  const height = Math.max(64, Math.round(params.height));
  const seed = Math.max(1, Math.round(Math.abs(params.seed)));
  const search = new URLSearchParams({
    prompt: sanitizedPrompt,
    width: String(width),
    height: String(height),
    model: 'flux',
    nologo: 'true',
    seed: String(seed),
  });
  return `${POLLINATIONS_PROXY_PATH}?${search.toString()}`;
}

export function isStaticOrCapacitorRuntime(): boolean {
  if (serverPollinationsProxyUnavailable) {
    return true;
  }
  if (typeof window === 'undefined') {
    return false;
  }
  const protocol = window.location?.protocol ?? '';
  if (protocol === 'capacitor:' || protocol === 'file:') {
    return true;
  }
  const cap = (
    window as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean };
    }
  ).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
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

interface ImageCanvasLoadResult {
  readonly url: string | null;
  readonly reason: IllustrationFailureReason | null;
}

async function loadImageUrlViaCanvasForEink(
  url: string,
  timeoutMs: number,
  maxWidth: number = EINK_ENGRAVING_MAX_WIDTH_PX,
): Promise<ImageCanvasLoadResult> {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined' ||
    timeoutMs <= 0
  ) {
    return { url: null, reason: 'pollinations_unavailable' };
  }

  return new Promise<ImageCanvasLoadResult>((resolve) => {
    let settled = false;
    const img = new Image();

    const finish = (result: ImageCanvasLoadResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      img.src = '';
      resolve(result);
    };

    const timer = setTimeout(
      () => finish({ url: null, reason: 'pollinations_timeout' }),
      timeoutMs,
    );

    try {
      // Приоритетный путь для статических сборок / Android APK:
      // загрузка через new Image() с crossOrigin = 'anonymous' и проверка на <canvas>
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const outcome = renderImageToEinkCanvasResult(
            img,
            maxWidth,
            EINK_COMPRESSION_QUALITY,
            { rejectPollinationsPlaceholder: true },
          );
          if (outcome.rejectedAsPlaceholder) {
            finish({ url: null, reason: 'pollinations_placeholder' });
            return;
          }
          finish({
            url: outcome.dataUrl,
            reason: outcome.dataUrl ? null : 'pollinations_overloaded',
          });
        } catch {
          finish({ url: null, reason: 'pollinations_overloaded' });
        }
      };
      img.onerror = () => finish({ url: null, reason: 'pollinations_overloaded' });
      img.src = url;
    } catch {
      finish({ url: null, reason: 'pollinations_overloaded' });
    }
  });
}

async function processImageResponseForEink(
  response: Response,
  maxWidth: number,
): Promise<ImageCanvasLoadResult> {
  if (
    typeof response.blob === 'function' &&
    typeof window !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  ) {
    const blob = await response.blob();
    const blobUrl = URL.createObjectURL(blob);
    try {
      const compressed = await compressImageForEink(blobUrl, maxWidth, {
        rejectPollinationsPlaceholder: true,
      });
      if (compressed === null) {
        return { url: null, reason: 'pollinations_placeholder' };
      }
      if (compressed.startsWith('data:image/')) {
        return { url: compressed, reason: null };
      }
      const fallbackDataUrl = await blobToDataUrl(blob, 'image/jpeg');
      if (fallbackDataUrl) {
        const compressedFallback = await compressImageForEink(
          fallbackDataUrl,
          maxWidth,
          { rejectPollinationsPlaceholder: true },
        );
        return {
          url: compressedFallback,
          reason: compressedFallback ? null : 'pollinations_placeholder',
        };
      }
      return { url: null, reason: 'pollinations_overloaded' };
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  }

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

  if (!rawDataUrl) {
    return { url: null, reason: 'pollinations_overloaded' };
  }

  const compressed = await compressImageForEink(rawDataUrl, maxWidth, {
    rejectPollinationsPlaceholder: true,
  });
  if (compressed === null) {
    return { url: null, reason: 'pollinations_placeholder' };
  }
  if (
    compressed.startsWith('data:image/webp;base64,') ||
    compressed.startsWith('data:image/jpeg;base64,')
  ) {
    return { url: compressed, reason: null };
  }
  const base64Index = compressed.indexOf(';base64,');
  if (base64Index !== -1) {
    return {
      url: `data:image/jpeg;base64,${compressed.slice(
        base64Index + ';base64,'.length,
      )}`,
      reason: null,
    };
  }

  return { url: null, reason: 'pollinations_overloaded' };
}

async function fetchViaUrlWithTimeout(
  url: string,
  timeoutMs: number,
  maxWidth: number,
  fetchImpl: typeof fetch,
): Promise<{
  readonly result: ImageCanvasLoadResult;
  readonly proxyMissing: boolean;
}> {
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

    const contentType = response.headers?.get?.('content-type')?.toLowerCase() ?? '';
    if (response.status === 404 || (response.ok && contentType.includes('text/html'))) {
      return {
        result: { url: null, reason: 'pollinations_unavailable' },
        proxyMissing: true,
      };
    }

    if (response.ok && (!contentType || contentType.startsWith('image/'))) {
      const processed = await processImageResponseForEink(response, maxWidth);
      return { result: processed, proxyMissing: false };
    }

    return {
      result: {
        url: null,
        reason: response.status === 504 ? 'pollinations_timeout' : 'pollinations_overloaded',
      },
      proxyMissing: false,
    };
  } catch (error) {
    clearTimeout(timer);
    const isAbort =
      error instanceof Error &&
      (error.name === 'AbortError' || error.message.toLowerCase().includes('abort'));
    return {
      result: {
        url: null,
        reason: isAbort ? 'pollinations_timeout' : 'pollinations_overloaded',
      },
      proxyMissing: false,
    };
  }
}

async function fetchPollinationsDetailed(params: {
  readonly directUrl: string;
  readonly proxyUrl?: string;
  readonly timeoutMs: number;
  readonly maxWidth: number;
  readonly fetchFn?: typeof fetch;
}): Promise<ImageCanvasLoadResult> {
  const startedAt = Date.now();

  // В тестах с инъекцией fetchFn или в Node.js напрямую используем fetchFn(directUrl)
  if (params.fetchFn || typeof window === 'undefined') {
    const fetchImpl = params.fetchFn ?? (typeof fetch === 'function' ? fetch : undefined);
    if (fetchImpl) {
      const { result } = await fetchViaUrlWithTimeout(
        params.directUrl,
        params.timeoutMs,
        params.maxWidth,
        fetchImpl,
      );
      if (result.url || result.reason === 'pollinations_placeholder') {
        return result;
      }
      if (typeof window === 'undefined') {
        return result;
      }
    }
    const remainingMs = params.timeoutMs - (Date.now() - startedAt);
    if (remainingMs > 300) {
      return await loadImageUrlViaCanvasForEink(params.directUrl, remainingMs, params.maxWidth);
    }
    return { url: null, reason: 'pollinations_timeout' };
  }

  // Приоритетный путь для статических сборок и Android APK (Capacitor / file: / 404 от /api):
  // сразу загружаем через new Image() с crossOrigin = 'anonymous' на <canvas>.
  if (isStaticOrCapacitorRuntime() || !params.proxyUrl) {
    return await loadImageUrlViaCanvasForEink(
      params.directUrl,
      params.timeoutMs,
      params.maxWidth,
    );
  }

  // В веб-среде с Node/Express (`server.ts`) пробуем серверный прокси /api/pollinations-image без Origin
  const browserFetch = typeof fetch === 'function' ? fetch : undefined;
  if (browserFetch) {
    const { result, proxyMissing } = await fetchViaUrlWithTimeout(
      params.proxyUrl,
      params.timeoutMs,
      params.maxWidth,
      browserFetch,
    );

    if (proxyMissing) {
      serverPollinationsProxyUnavailable = true;
      const remainingMs = params.timeoutMs - (Date.now() - startedAt);
      if (remainingMs > 300) {
        return await loadImageUrlViaCanvasForEink(
          params.directUrl,
          remainingMs,
          params.maxWidth,
        );
      }
      return { url: null, reason: 'pollinations_timeout' };
    }

    if (result.url || result.reason === 'pollinations_placeholder') {
      return result;
    }

    return result;
  }

  return await loadImageUrlViaCanvasForEink(params.directUrl, params.timeoutMs, params.maxWidth);
}

/**
 * Загружает изображение с Pollinations.ai с жёстким таймаутом (по умолчанию 10 секунд),
 * использует прокси `/api/pollinations-image` в серверной среде или `new Image()` (`crossOrigin = 'anonymous'`)
 * в статической сборке / Capacitor APK, отсеивает цветные и текстовые заглушки и сжимает в лёгкий ч/б WebP (0.75).
 * При таймауте, сбое или заглушке возвращает `null`.
 */
export async function fetchPollinationsIllustrationAsJpeg(
  url: string,
  options?: {
    readonly timeoutMs?: number;
    readonly maxWidth?: number;
    readonly proxyUrl?: string;
    readonly fetchFn?: typeof fetch;
  },
): Promise<string | null> {
  const outcome = await fetchPollinationsDetailed({
    directUrl: url,
    proxyUrl: options?.proxyUrl,
    timeoutMs: options?.timeoutMs ?? POLLINATIONS_TIMEOUT_MS,
    maxWidth: options?.maxWidth ?? EINK_ENGRAVING_MAX_WIDTH_PX,
    fetchFn: options?.fetchFn,
  });
  return outcome.url;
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
  readonly nowFn?: () => number;
}

function buildPollinationsFailureNotice(
  reason: IllustrationFailureReason | null,
  cooldownRemainingSeconds: number,
): string {
  switch (reason) {
    case 'missing_key':
      return 'Подключите ключ Gemini или нажмите «Нарисовать обложку» для бесплатной отрисовки.';
    case 'pollinations_cooldown':
      return `Пауза лимита бесплатной отрисовки: повторите через ${cooldownRemainingSeconds} сек. или подключите ключ Gemini.`;
    case 'pollinations_placeholder':
      return 'Pollinations вернул цветную или лимитную заглушку вместо тушевой гравюры — подставлена классическая гравюра серии.';
    case 'pollinations_timeout':
      return 'Сервис Pollinations не успел ответить за 10 сек. — подставлена классическая гравюра серии.';
    case 'pollinations_overloaded':
    case 'pollinations_unavailable':
    default:
      return 'Бесплатный сервис Pollinations сейчас перегружен — подставлена классическая гравюра серии. Попробуйте снова чуть позже или с ключом Gemini.';
  }
}

function isAspectRatioOnlyError(error: unknown): boolean {
  const msg =
    error instanceof Error
      ? error.message.toLowerCase()
      : typeof error === 'string'
        ? error.toLowerCase()
        : '';
  return msg.includes('aspect') || msg.includes('ratio');
}

/**
 * Выполняет трёхступенчатый каскад генерации иллюстрации с детальным статусом причины при отказе:
 * 1) Gemini Image API (`gemini-3.1-flash-lite-image` -> `gemini-3.1-flash-image`) + `compressImageForEink`;
 *    Любой сбой шага Gemini (`PROXY_GENERATION_DISABLED`, `400`, `403`, `404`, `429`, `5xx`, сетевой сбой
 *    или текстовый ответ без картинки) гарантированно переводит каскад к шагу 2.
 * 2) Pollinations.ai (прокси `/api/pollinations-image` или `new Image()` с `crossOrigin = 'anonymous'`)
 *    с учётом паузы 46 сек. и детектором цветной/лимитной заглушки.
 * 3) Мгновенный офлайн-резерв (`url: null` + точная подсказка `userNotice`).
 */
export async function requestIllustrationWithCascadeDetailed(params: {
  readonly prompt: string;
  readonly aspectRatio: SupportedIllustrationAspectRatio;
  readonly pollinationsWidth: number;
  readonly pollinationsHeight: number;
  readonly einkMaxWidth: number;
  readonly seed: number;
  readonly allowPollinationsWithoutKey?: boolean;
  readonly allowAnonymousPollinations?: boolean;
  readonly storage?: KeyValueStorage;
  readonly deps?: IllustrationCascadeDeps;
}): Promise<IllustrationGenerationResult> {
  const allowNoKeyPollinations = Boolean(
    params.allowPollinationsWithoutKey ?? params.allowAnonymousPollinations,
  );
  const apiKey = params.deps?.invokeGeminiImage
    ? 'TEST_KEY'
    : await resolveVerifiedApiKey(params.storage);

  if (!apiKey && !allowNoKeyPollinations) {
    return {
      url: null,
      source: 'offline_fallback',
      failureReason: 'missing_key',
      cooldownRemainingSeconds: 0,
      userNotice: buildPollinationsFailureNotice('missing_key', 0),
    };
  }

  if (apiKey) {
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
            const compressed = await compressImageForEink(rawDataUrl, params.einkMaxWidth);
            if (compressed) {
              return {
                url: compressed,
                source: 'gemini',
                failureReason: null,
                cooldownRemainingSeconds: 0,
                userNotice: null,
              };
            }
          }
        } catch (error) {
          if (cachedWorkingImageModel === modelName) {
            cachedWorkingImageModel = null;
          }
          if (!isAspectRatioOnlyError(error)) {
            break;
          }
        }
      }
    }
  }

  // Шаг 2: Бесплатный резерв Pollinations.ai (при отсутствии ключа с флагом allowPollinationsWithoutKey
  // ИЛИ при любом сбое / пустом ответе шага Gemini)
  const now = (params.deps?.nowFn ?? Date.now)();
  const elapsedMs = now - lastPollinationsRequestTime;
  if (lastPollinationsRequestTime > 0 && elapsedMs < POLLINATIONS_COOLDOWN_MS) {
    const remainingSec = Math.max(
      1,
      Math.ceil((POLLINATIONS_COOLDOWN_MS - elapsedMs) / 1000),
    );
    return {
      url: null,
      source: 'offline_fallback',
      failureReason: 'pollinations_cooldown',
      cooldownRemainingSeconds: remainingSec,
      userNotice: buildPollinationsFailureNotice('pollinations_cooldown', remainingSec),
    };
  }
  lastPollinationsRequestTime = now;

  const pollinationsUrl = buildPollinationsImageUrl({
    prompt: params.prompt,
    width: params.pollinationsWidth,
    height: params.pollinationsHeight,
    seed: params.seed,
  });
  const proxyUrl = buildPollinationsProxyUrl({
    prompt: params.prompt,
    width: params.pollinationsWidth,
    height: params.pollinationsHeight,
    seed: params.seed,
  });

  const pollinationsOutcome = await fetchPollinationsDetailed({
    directUrl: pollinationsUrl,
    proxyUrl,
    timeoutMs: params.deps?.pollinationsTimeoutMs ?? POLLINATIONS_TIMEOUT_MS,
    maxWidth: params.einkMaxWidth,
    fetchFn: params.deps?.fetchFn,
  });

  if (pollinationsOutcome.url) {
    return {
      url: pollinationsOutcome.url,
      source: 'pollinations',
      failureReason: null,
      cooldownRemainingSeconds: 0,
      userNotice: null,
    };
  }

  // Шаг 3: Мгновенный офлайн-резерв с понятной причиной для пользователя
  const failureReason = pollinationsOutcome.reason ?? 'pollinations_overloaded';
  return {
    url: null,
    source: 'offline_fallback',
    failureReason,
    cooldownRemainingSeconds: 0,
    userNotice: buildPollinationsFailureNotice(failureReason, 0),
  };
}

/**
 * Обратно совместимая обёртка над `requestIllustrationWithCascadeDetailed`, возвращающая URL или `null`.
 */
export async function requestIllustrationWithCascade(params: {
  readonly prompt: string;
  readonly aspectRatio: SupportedIllustrationAspectRatio;
  readonly pollinationsWidth: number;
  readonly pollinationsHeight: number;
  readonly einkMaxWidth: number;
  readonly seed: number;
  readonly allowPollinationsWithoutKey?: boolean;
  readonly allowAnonymousPollinations?: boolean;
  readonly storage?: KeyValueStorage;
  readonly deps?: IllustrationCascadeDeps;
}): Promise<string | null> {
  const result = await requestIllustrationWithCascadeDetailed(params);
  return result.url;
}

/**
 * Генерирует книжную обложку (`768x1024`, сжимается до `420px` ч/б WebP 0.75)
 * с подробным статусом источника/причины отказа для UI.
 */
export async function generateBookCoverIllustrationDetailed(
  questPassport: QuestPassport,
  options?: {
    forceRefresh?: boolean;
    allowPollinationsWithoutKey?: boolean;
    allowAnonymousPollinations?: boolean;
    storage?: KeyValueStorage;
    deps?: IllustrationCascadeDeps;
  },
): Promise<IllustrationGenerationResult> {
  const cacheKey = `${questPassport.id}::${questPassport.title}::${questPassport.premise}`;
  if (!options?.forceRefresh && coverCache.has(cacheKey)) {
    const cached = coverCache.get(cacheKey) ?? null;
    if (cached) {
      return {
        url: cached,
        source: 'cache',
        failureReason: null,
        cooldownRemainingSeconds: 0,
        userNotice: null,
      };
    }
  }

  const prompt = buildBookCoverPrompt(questPassport);
  const seed = options?.forceRefresh
    ? Math.floor(Math.random() * 99_999_999) + 1
    : computeDeterministicSeed(cacheKey);

  const result = await requestIllustrationWithCascadeDetailed({
    prompt,
    aspectRatio: '3:4',
    pollinationsWidth: POLLINATIONS_COVER_DIMENSIONS.width,
    pollinationsHeight: POLLINATIONS_COVER_DIMENSIONS.height,
    einkMaxWidth: EINK_COVER_MAX_WIDTH_PX,
    seed,
    allowPollinationsWithoutKey: options?.allowPollinationsWithoutKey,
    allowAnonymousPollinations: options?.allowAnonymousPollinations,
    storage: options?.storage,
    deps: options?.deps,
  });

  if (result.url) {
    setBoundedCacheEntry(coverCache, cacheKey, result.url);
  }
  return result;
}

/**
 * Генерирует книжную обложку (`768x1024`, сжимается до `420px` ч/б WebP 0.75)
 * через трёхступенчатый каскад: Gemini Image API -> Pollinations.ai (cooldown 46с) -> null (офлайн-обложка).
 */
export async function generateBookCoverIllustration(
  questPassport: QuestPassport,
  options?: {
    forceRefresh?: boolean;
    allowPollinationsWithoutKey?: boolean;
    allowAnonymousPollinations?: boolean;
    storage?: KeyValueStorage;
    deps?: IllustrationCascadeDeps;
  },
): Promise<string | null> {
  const result = await generateBookCoverIllustrationDetailed(questPassport, options);
  return result.url;
}

/**
 * Генерирует ультраширокую панорамную чёрно-белую тушевую гравюру-заставку
 * (`1024x440`, сжимается до `600px` ч/б WebP 0.75)
 * через трёхступенчатый каскад: Gemini Image API -> Pollinations.ai (cooldown 46с) -> null (встроенная гравюра).
 */
export async function generateParagraphIllustration(
  paragraph: Pick<
    StoryParagraph,
    'number' | 'title' | 'content' | 'illustrationPrompt' | 'isMajorEvent'
  >,
  questPassport?: QuestPassport,
  options?: {
    forceRefresh?: boolean;
    allowPollinationsWithoutKey?: boolean;
    allowAnonymousPollinations?: boolean;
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
    allowPollinationsWithoutKey: options?.allowPollinationsWithoutKey,
    allowAnonymousPollinations: options?.allowAnonymousPollinations,
    storage: options?.storage,
    deps: options?.deps,
  });

  if (dataUrl) {
    setBoundedCacheEntry(paragraphIllustrationCache, cacheKey, dataUrl);
  }
  return dataUrl;
}

/**
 * Очищает in-memory кэш сгенерированных иллюстраций, рабочую модель и флаг прокси / cooldown Pollinations.ai.
 */
export function clearIllustrationCache(): void {
  coverCache.clear();
  paragraphIllustrationCache.clear();
  cachedWorkingImageModel = null;
  lastPollinationsRequestTime = 0;
  serverPollinationsProxyUnavailable = false;
}
