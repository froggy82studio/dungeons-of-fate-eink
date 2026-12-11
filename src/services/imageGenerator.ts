/**
 * Сервис генерации книжных иллюстраций (Задача T030, Принципы I и III Конституции).
 *
 * Трёхступенчатый каскад генерации:
 * 1. Gemini Image API (`gemini-3.1-flash-lite-image` -> `gemini-3.1-flash-image`)
 *    с извлечением `inlineData` и сжатием на `<canvas>` до 512px.
 * 2. Бесплатный резерв Pollinations.ai (`model=flux&nologo=true`) при ошибках 429 / 403 / 404
 *    (квота, отсутствие биллинга или недоступность модели), с умным таймером лимита 46 секунд,
 *    таймаутом 10 секунд, детектором заглушки «Free limit reached» в нижних 18% кадра
 *    и конвертацией в `data:image/jpeg;base64,...` для сохранения в `localStorage`.
 * 3. Мгновенный офлайн-резерв: возврат `null`, чтобы `App.tsx` и `TitlePage.tsx` подставили
 *    готовую иллюстрацию из `public/engravings/` или `custom-default-cover.jpg`.
 */

import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { GoogleGenAI } from '@google/genai';
import type { KeyValueStorage, QuestPassport, StoryParagraph } from '../types/game';
import {
  isProxyGenerationDisabledError,
  resolveVerifiedApiKey,
} from './apiKeyManager';

export const IMAGE_MODEL_CANDIDATES = [
  'gemini-3.1-flash-lite-image',
  'gemini-3.1-flash-image',
] as const;

export const EINK_COVER_MAX_WIDTH_PX = 420;
export const EINK_ENGRAVING_MAX_WIDTH_PX = 600;
export const EINK_COMPRESSION_QUALITY = 0.75;
export const MAX_ILLUSTRATION_WIDTH_PX = EINK_COVER_MAX_WIDTH_PX;
export const ILLUSTRATION_COMPRESSION_QUALITY = EINK_COMPRESSION_QUALITY;

export const EINK_QUANTIZE_CONTRAST_FACTOR = 1.15;
export const EINK_WHITE_CLIP_THRESHOLD = 230;
export const EINK_SHADOW_GAMMA = 0.74;
export const MAX_ILLUSTRATION_CACHE_ENTRIES = 12;

export const POLLINATIONS_RATE_LIMIT_MS = 46_000;
export const POLLINATIONS_TIMEOUT_MS = 10_000;
export const POLLINATIONS_COVER_WIDTH = 768;
export const POLLINATIONS_COVER_HEIGHT = 1024;
export const POLLINATIONS_ENGRAVING_WIDTH = 1024;
export const POLLINATIONS_ENGRAVING_HEIGHT = 448;

export const POLLINATIONS_PROMPT_MAX_LENGTH = 750;

export type PollinationsFallbackOutcome =
  | 'none'
  | 'success'
  | 'cooldown'
  | 'placeholder'
  | 'rate_limited'
  | 'network_or_timeout';

const coverCache = new Map<string, string>();
const paragraphIllustrationCache = new Map<string, string>();
let cachedWorkingImageModel: string | null = null;
let lastPollinationsRequestTime = 0;
let lastPollinationsOutcome: PollinationsFallbackOutcome = 'none';

function setCacheEntryWithEinkLimit(
  targetMap: Map<string, string>,
  otherMap: Map<string, string>,
  key: string,
  value: string,
): void {
  if (targetMap.has(key)) {
    targetMap.delete(key);
  }
  targetMap.set(key, value);

  while (targetMap.size + otherMap.size > MAX_ILLUSTRATION_CACHE_ENTRIES) {
    if (otherMap.size > 0 && targetMap.size <= 4) {
      const oldestOther = otherMap.keys().next().value;
      if (oldestOther !== undefined) {
        otherMap.delete(oldestOther);
        continue;
      }
    }
    const oldestTarget = targetMap.keys().next().value;
    if (oldestTarget !== undefined) {
      targetMap.delete(oldestTarget);
    } else {
      break;
    }
  }
}

export function getIllustrationCacheStats(): {
  readonly coverCount: number;
  readonly paragraphCount: number;
  readonly totalCount: number;
} {
  return {
    coverCount: coverCache.size,
    paragraphCount: paragraphIllustrationCache.size,
    totalCount: coverCache.size + paragraphIllustrationCache.size,
  };
}

export function getLastPollinationsRequestTime(): number {
  return lastPollinationsRequestTime;
}

export function getLastPollinationsOutcome(): PollinationsFallbackOutcome {
  return lastPollinationsOutcome;
}

export function getRemainingPollinationsCooldownSeconds(
  now: number = Date.now(),
): number {
  if (lastPollinationsRequestTime <= 0) return 0;
  const elapsed = now - lastPollinationsRequestTime;
  if (elapsed >= POLLINATIONS_RATE_LIMIT_MS) return 0;
  return Math.max(1, Math.ceil((POLLINATIONS_RATE_LIMIT_MS - elapsed) / 1000));
}

export function resetPollinationsRateLimit(): void {
  lastPollinationsRequestTime = 0;
  lastPollinationsOutcome = 'none';
}

export function resetCachedImageModelForTests(): void {
  cachedWorkingImageModel = null;
}

export const CLASSIC_90S_BOOK_COVER_STYLE_FORMULA =
  'Classic 1990s fantasy gamebook bookplate, high-key black ink woodcut etching and fine crosshatching on bright white paper background, balanced midtone shading, open sky and readable silhouette details, NO color, NO text, NO borders';

export const MAX_POLLINATIONS_COVER_PROMPT_LENGTH = POLLINATIONS_PROMPT_MAX_LENGTH;
const POLLINATIONS_STYLE_SEPARATOR = '. ';
const MAX_POLLINATIONS_COVER_SCENE_LENGTH =
  MAX_POLLINATIONS_COVER_PROMPT_LENGTH -
  CLASSIC_90S_BOOK_COVER_STYLE_FORMULA.length -
  POLLINATIONS_STYLE_SEPARATOR.length;

const LOCATION_VISUAL_MAP: ReadonlyArray<readonly [RegExp, string]> = [
  [/катакомб|подземель/i, 'flooded stone catacombs and torchlit subterranean vaults'],
  [/замок ворона|замка ворона|замке ворона|ворона/i, 'gothic Raven Castle spires under dark storm clouds'],
  [/летуч\S*\s+галеон|кладбищ\S*\s+галеон|грозов\S*\s+риф/i, 'wrecked flying airship galleons above jagged Storm Reef'],
  [/зеркальн\S*\s+чертог|сгоревш\S*\s+поместь|морвейн/i, 'charred gothic manor halls with cracked ornate mirrors'],
  [/механическ\S*\s+обсерватори|хребт\S*\s+ветр/i, 'brass clockwork observatory dome atop windswept ridge'],
  [/рудник|штольн|железн\S*\s+барон/i, 'deep iron mine tunnels with glowing forge smoke'],
  [/туманн\S*\s+гат|м[её]ртв\S*\s+ив|гибл\S*\s+тракт|болот/i, 'misty haunted swamp causeway with dead willows'],
  [/хрустальн\S*\s+грот|древ\S*\s+веков/i, 'luminous crystal cavern beneath giant world-tree roots'],
  [/паров\S*\s+бастион|горгуль|дрейфующ/i, 'drifting steam-powered sky bastion fortress with gargoyles'],
  [/часов\S*\s+механизм|старой столиц/i, 'giant clockwork gearwork labyrinth beneath a citadel'],
  [/базальтов\S*\s+шпил|оазис|медн\S*\s+зме/i, 'basalt desert spires over a sunken oasis of brass serpents'],
  [/аббатств|склеп|ч[её]рн\S*\s+прилив|остров/i, 'ruined seaside abbey crypts battered by dark waves'],
  [/зв[её]здн\S*\s+кузниц|обледенел\S*\s+купол/i, 'ice-bound star-forge dome glowing with celestial fire'],
  [/лес|чащ/i, 'ancient primeval dark forest with gnarled oaks'],
  [/корабл|пират|парус|мор/i, 'storm-tossed fantasy galleon sailing dark seas'],
];

const SUBJECT_VISUAL_MAP: ReadonlyArray<readonly [RegExp, string]> = [
  [/звездоч[её]т|экспедиц/i, 'armored seeker finding lost expedition banners'],
  [/скипетр|корон|древних корол/i, 'gleaming royal scepter upon a stone altar'],
  [/печать|забытого чароде|чароде|маг|некромант/i, 'arcane sorcerer sigil glowing amidst runes'],
  [/гримуар|летописц|свиток|книг/i, 'iron-bound spellbook grimoire glowing with runes'],
  [/железн\S*\s+колосс|бронзов\S*\s+автомат/i, 'towering ancient iron colossus awakening in torchlight'],
  [/ковчег|алхимик/i, 'alchemist reliquary chest steaming with arcane vials'],
  [/багров\S*\s+маяк|призрачн\S*\s+легион/i, 'crimson lighthouse beam cutting through spectral warriors'],
  [/пепельн\S*\s+лун|ковен/i, 'ashen moon eclipse over hooded cultists in stone circle'],
  [/сердце упавшей звезды|эфирн\S*\s+реактор/i, 'radiant fallen star heart in an ethereal reactor'],
  [/костяного трона|страж|скелет/i, 'skeletal armored guardian before a bone throne'],
  [/разлом|бездн\S*\s+теней/i, 'crackling shadow abyssal rift tearing open dark stone'],
  [/хронометр|забытой цитадел/i, 'golden astral chronometer inside a forgotten citadel'],
  [/меч|рыцар|воин|геро/i, 'cloaked warrior holding sword and torch'],
];

const THREAT_VISUAL_MAP: ReadonlyArray<readonly [RegExp, string]> = [
  [/полночн\S*\s+колокол/i, 'midnight belltower under storm moon'],
  [/кровав\S*\s+затмени|врата/i, 'crimson blood eclipse above stone portal'],
  [/гончи|инквизитор/i, 'shadowy hounds and hooded inquisitor in fog'],
  [/эфирн\S*\s+фонар/i, 'hero holding a flickering brass arcane lantern'],
  [/тролл|орд/i, 'hulking cave trolls in subterranean shadows'],
  [/руническ\S*\s+печат/i, 'crumbling glowing runic seals on pillars'],
  [/прилив|затопит/i, 'rushing dark floodwaters rising through stone arches'],
  [/дракон/i, 'fierce winged dragon perched over treasure and mist'],
];

/**
 * Аккуратно сокращает строку до `maxLength` строго по границам фраз (запятая/точка)
 * или пробелов между словами, не обрывая слова на полуслове.
 */
export function trimPromptOnPhraseBoundary(text: string, maxLength: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim().replace(/[,;:\s]+$/, '');
  if (normalized.length <= maxLength) {
    return normalized;
  }

  const slice = normalized.slice(0, maxLength);
  const minAcceptedCut = Math.floor(maxLength * 0.45);
  const lastPhraseBreak = Math.max(slice.lastIndexOf(', '), slice.lastIndexOf('. '), slice.lastIndexOf('; '));
  if (lastPhraseBreak >= minAcceptedCut) {
    return slice.slice(0, lastPhraseBreak).trim().replace(/[,;:\s]+$/, '');
  }

  const lastSpace = slice.lastIndexOf(' ');
  if (lastSpace > 0) {
    return slice.slice(0, lastSpace).trim().replace(/[,;:\s]+$/, '');
  }

  return slice;
}

function findFirstRoleMatch(
  sourceText: string,
  entries: ReadonlyArray<readonly [RegExp, string]>,
): string | null {
  for (const [pattern, englishPhrase] of entries) {
    if (pattern.test(sourceText)) {
      return englishPhrase;
    }
  }
  return null;
}

/**
 * Преобразует завязку книги (включая русскоязычные случайные и пользовательские темы)
 * в компактную англоязычную сцену из 1 локации + 1 объекта/героя + 1 угрозы,
 * без обрезки слов на полуслове.
 */
export function buildEnglishCoverSceneFromPremise(
  questPassport: QuestPassport,
  maxLength: number = MAX_POLLINATIONS_COVER_SCENE_LENGTH,
): string {
  const customCoverPrompt = (questPassport.coverPrompt ?? '').trim();
  const isGenericWrapper =
    customCoverPrompt.length === 0 ||
    /^dark 1990s fantasy book cover scene for quest:/i.test(customCoverPrompt);

  if (!isGenericWrapper && !/[а-яё]/i.test(customCoverPrompt)) {
    return trimPromptOnPhraseBoundary(customCoverPrompt, maxLength);
  }

  const sourceText = `${questPassport.title ?? ''} ${questPassport.premise ?? ''} ${customCoverPrompt}`.trim();
  const roleParts = [
    findFirstRoleMatch(sourceText, LOCATION_VISUAL_MAP),
    findFirstRoleMatch(sourceText, SUBJECT_VISUAL_MAP),
    findFirstRoleMatch(sourceText, THREAT_VISUAL_MAP),
  ].filter((part): part is string => Boolean(part));

  // Если завязка содержит латинские слова (например, пользователь написал на английском), сохраняем их при наличии места
  const latinWords = (questPassport.premise ?? '')
    .replace(/[а-яёА-ЯЁ«»"“”]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (roleParts.length > 0) {
    const selected: string[] = [];
    for (const part of roleParts) {
      const candidate = selected.length > 0 ? `${selected.join(', ')}, ${part}` : part;
      if (candidate.length <= maxLength) {
        selected.push(part);
      }
    }

    if (selected.length === 0) {
      return trimPromptOnPhraseBoundary(roleParts[0], maxLength);
    }

    if (latinWords.length >= 6 && selected.length < 3) {
      const withLatin = `${selected.join(', ')}, ${latinWords}`;
      if (withLatin.length <= maxLength) {
        return trimPromptOnPhraseBoundary(withLatin, maxLength);
      }
    }

    return trimPromptOnPhraseBoundary(selected.join(', '), maxLength);
  }

  if (latinWords.length >= 8) {
    return trimPromptOnPhraseBoundary(`Fantasy adventure scene: ${latinWords}`, maxLength);
  }

  return trimPromptOnPhraseBoundary(
    'Cloaked lone adventurer with sword and glowing lantern facing ancient ruins in storm mist',
    maxLength,
  );
}

/**
 * Формирует промпт для цветной обложки книги-игры: сначала визуальная сцена по завязке,
 * затем точная стилевая формула классической книжной живописи рубежа 1980–1990-х годов.
 */
export function buildBookCoverPrompt(questPassport: QuestPassport): string {
  const englishScene = buildEnglishCoverSceneFromPremise(questPassport, 320);
  const premiseClause = questPassport.premise?.trim()
    ? ` Book premise: "${questPassport.premise.trim()}".`
    : '';

  return [
    `${englishScene}.`,
    `${CLASSIC_90S_BOOK_COVER_STYLE_FORMULA}.${premiseClause}`,
    'IMPORTANT: High-key monochrome black-ink woodcut engraving on white paper with clear midtone details and fine crosshatching, NO solid black shadows, NO color, NO text, NO letters, NO typography, NO logos, NO borders.',
  ].join(' ');
}

export const ULTRA_WIDE_ENGRAVING_HEADPIECE_PROMPT =
  'ultra-wide horizontal panoramic black ink woodcut book headpiece on pure white paper background, crisp fine ink line art and delicate cross-hatching, balanced light midtones without solid black fills, edges fading naturally into white paper, NO frame, NO border, NO text';

export const POLLINATIONS_INK_ENGRAVING_STYLE_FORMULA =
  'Horizontal panoramic black ink woodcut book engraving, crisp fine crosshatching on bright white paper background, light airy midtones without heavy black shadows, edges fading to white, NO color, NO frame, NO border, NO text';

export const POLLINATIONS_COLOR_PLATE_STYLE_FORMULA =
  'Horizontal panoramic black ink woodcut key-scene engraving plate, crisp detailed crosshatching on bright white paper background, balanced midtone depth without pitch black blobs, edges fading to white, NO color, NO frame, NO border, NO text';

export const MAX_POLLINATIONS_PARAGRAPH_PROMPT_LENGTH = POLLINATIONS_PROMPT_MAX_LENGTH;

function extractParagraphScene(
  paragraph: Pick<StoryParagraph, 'number' | 'illustrationPrompt'>,
  questPassport?: QuestPassport,
  maxLength: number = 420,
): string {
  const rawScene =
    paragraph.illustrationPrompt && paragraph.illustrationPrompt.trim().length > 0
      ? paragraph.illustrationPrompt.trim()
      : `Fantasy dungeon scene from chapter ${paragraph.number}${
          questPassport ? ` of ${questPassport.title}` : ''
        }`;

  const cleanedScene = rawScene.replace(/#[0-9a-f]{3,8}\b/gi, '').replace(/\.+$/, '');
  return trimPromptOnPhraseBoundary(cleanedScene, maxLength);
}

/**
 * Формирует панорамный промпт для внутренней книжной заставки параграфа в тушевом стиле E-Ink:
 * сначала визуальная сцена параграфа, затем высококонтрастная ксилография/тушевая гравюра
 * на чисто-белом фоне без цветной заливки и рамок.
 */
export function buildParagraphIllustrationPrompt(
  paragraph: Pick<
    StoryParagraph,
    'number' | 'title' | 'content' | 'illustrationPrompt' | 'isMajorEvent'
  >,
  questPassport?: QuestPassport,
): string {
  const sceneDescription = extractParagraphScene(paragraph, questPassport, 420);

  if (paragraph.isMajorEvent) {
    return [
      `${sceneDescription}.`,
      'Ultra-wide horizontal panoramic 1990s fantasy gamebook key-scene woodcut engraving plate, crisp pure black ink line art and fine cross-hatching on bright white paper background, balanced midtones without solid black blobs, edges fading naturally into white paper, NO color, NO frame, NO border, NO text.',
      'IMPORTANT: High-key black-and-white ink engraving artwork on white paper with clear midtone details, NO color, NO text, NO captions, NO letters, NO numbers, NO frame, NO borders.',
    ].join(' ');
  }

  return [
    `${sceneDescription}.`,
    `${ULTRA_WIDE_ENGRAVING_HEADPIECE_PROMPT}.`,
    'Style: Classic 1990s fantasy gamebook interior black-and-white pen and ink woodcut engraving illustration, medieval woodblock print aesthetic.',
    'IMPORTANT: Pure black ink line art only, NO color, NO text, NO letters, NO numbers, NO watermarks, NO frame, NO borders.',
  ].join(' ');
}

export function buildCompactPollinationsCoverPrompt(
  questPassport: QuestPassport,
): string {
  const englishScene = buildEnglishCoverSceneFromPremise(
    questPassport,
    MAX_POLLINATIONS_COVER_SCENE_LENGTH,
  );
  return `${englishScene}${POLLINATIONS_STYLE_SEPARATOR}${CLASSIC_90S_BOOK_COVER_STYLE_FORMULA}`;
}

export function buildCompactPollinationsParagraphPrompt(
  paragraph: Pick<
    StoryParagraph,
    'number' | 'title' | 'content' | 'illustrationPrompt' | 'isMajorEvent'
  >,
  questPassport?: QuestPassport,
): string {
  const styleFormula = paragraph.isMajorEvent
    ? POLLINATIONS_COLOR_PLATE_STYLE_FORMULA
    : POLLINATIONS_INK_ENGRAVING_STYLE_FORMULA;
  const maxSceneBudget = Math.max(
    80,
    MAX_POLLINATIONS_PARAGRAPH_PROMPT_LENGTH - styleFormula.length - 2,
  );
  const scene = extractParagraphScene(paragraph, questPassport, maxSceneBudget);
  return `${scene}. ${styleFormula}`;
}

/**
 * Усекает промпт Pollinations до `maxLength` (750) строго по границе слова,
 * сохраняя стилевой хвост и запреты `NO text, NO borders` нетронутыми.
 */
export function clampPollinationsPromptPreservingTail(
  prompt: string,
  maxLength: number = POLLINATIONS_PROMPT_MAX_LENGTH,
): string {
  const normalized = prompt.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }

  const lastDot = normalized.lastIndexOf('. ');
  if (lastDot > 0) {
    const tail = normalized.slice(lastDot + 2).trim();
    if (tail.length > 0 && tail.length <= maxLength - 24) {
      const sceneBudget = maxLength - tail.length - 2;
      const trimmedScene = trimPromptOnPhraseBoundary(
        normalized.slice(0, lastDot),
        sceneBudget,
      );
      if (trimmedScene.length > 0) {
        return `${trimmedScene}. ${tail}`;
      }
    }
  }

  return trimPromptOnPhraseBoundary(normalized, maxLength);
}

export function computePromptSeed(text: string, forceRandom: boolean = false): number {
  if (forceRandom) {
    return Math.floor(Math.random() * 900_000) + 100_000;
  }
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 900_000) + 100_000;
}

export function buildPollinationsImageUrl(params: {
  readonly prompt: string;
  readonly width: number;
  readonly height: number;
  readonly seed: number;
}): string {
  const cleanPrompt = clampPollinationsPromptPreservingTail(
    params.prompt,
    POLLINATIONS_PROMPT_MAX_LENGTH,
  );
  return `https://image.pollinations.ai/prompt/${encodeURIComponent(
    cleanPrompt,
  )}?width=${params.width}&height=${params.height}&model=flux&nologo=true&seed=${params.seed}`;
}

export function buildPollinationsProxyUrl(params: {
  readonly prompt: string;
  readonly width: number;
  readonly height: number;
  readonly seed: number;
}): string {
  const cleanPrompt = clampPollinationsPromptPreservingTail(
    params.prompt,
    POLLINATIONS_PROMPT_MAX_LENGTH,
  );
  const query = new URLSearchParams({
    prompt: cleanPrompt,
    width: String(params.width),
    height: String(params.height),
    seed: String(params.seed),
  });
  return `/api/pollinations-image?${query.toString()}`;
}

function extractImageErrorText(error: unknown): string {
  const parts: string[] = [];
  if (error instanceof Error) {
    parts.push(error.message);
  } else if (typeof error === 'string') {
    parts.push(error);
  }
  try {
    const serialized = JSON.stringify(error ?? '');
    if (serialized && serialized !== '{}') {
      parts.push(serialized);
    }
  } catch {
    // Игнорируем циклические объекты
  }
  return parts.join(' ');
}

/**
 * Распознаёт ошибки Gemini Image API (429 / 403 / 404 — квота Free Tier,
 * отсутствие биллинга или недоступность модели), при которых следует переключиться
 * на бесплатный резервный генератор Pollinations.ai.
 */
export function isGeminiImageFallbackError(error: unknown): boolean {
  if (!error) return false;
  if (isProxyGenerationDisabledError(error)) {
    return true;
  }
  if (typeof error === 'object') {
    const record = error as { status?: unknown; code?: unknown };
    if (
      record.status === 429 ||
      record.status === 403 ||
      record.status === 404 ||
      record.code === 429 ||
      record.code === 403 ||
      record.code === 404
    ) {
      return true;
    }
  }
  const normalized = extractImageErrorText(error).toLowerCase();
  return (
    normalized.includes('429') ||
    normalized.includes('403') ||
    normalized.includes('404') ||
    normalized.includes('resource_exhausted') ||
    normalized.includes('permission_denied') ||
    normalized.includes('not_found') ||
    normalized.includes('is not found') ||
    normalized.includes('requested entity was not found') ||
    normalized.includes('quota') ||
    normalized.includes('billing') ||
    normalized.includes('free tier') ||
    normalized.includes('rate limit')
  );
}

/**
 * Шаг 5: Детектор заглушки Pollinations.ai («Free limit reached» с пчелой).
 * Анализирует нижние 18% изображения: если это чистый белый прямоугольник
 * (сплошные белые поля слева/справа и горизонтальные белые отступы)
 * с небольшим тёмным текстом по центру — возвращает `true`.
 */
export function detectPollinationsLimitPlaceholder(imageData: {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}): boolean {
  const { width, height, data } = imageData;
  if (width < 20 || height < 20 || data.length < width * height * 4) {
    return false;
  }

  const bandTop = Math.floor(height * 0.82);
  const bandHeight = height - bandTop;
  if (bandHeight < 4) {
    return false;
  }

  const leftMarginEnd = Math.floor(width * 0.2);
  const rightMarginStart = Math.ceil(width * 0.8);

  let sideTotal = 0;
  let sideWhite = 0;
  let centerTotal = 0;
  let centerWhite = 0;
  let centerDark = 0;

  let pureWhitePaddingRowsTop = 0;
  let pureWhitePaddingRowsBottom = 0;
  const topPaddingCheckEnd = bandTop + Math.max(1, Math.floor(bandHeight * 0.3));
  const bottomPaddingCheckStart = height - Math.max(1, Math.floor(bandHeight * 0.25));

  for (let y = bandTop; y < height; y++) {
    let rowWhiteCount = 0;
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const isWhite = r >= 242 && g >= 242 && b >= 242;
      const isDarkText = r < 225 || g < 225 || b < 225;

      if (isWhite) {
        rowWhiteCount++;
      }

      if (x < leftMarginEnd || x >= rightMarginStart) {
        sideTotal++;
        if (isWhite) sideWhite++;
      } else {
        centerTotal++;
        if (isWhite) centerWhite++;
        if (isDarkText) centerDark++;
      }
    }

    const rowWhiteRatio = rowWhiteCount / width;
    if (y < topPaddingCheckEnd && rowWhiteRatio >= 0.98) {
      pureWhitePaddingRowsTop++;
    }
    if (y >= bottomPaddingCheckStart && rowWhiteRatio >= 0.98) {
      pureWhitePaddingRowsBottom++;
    }
  }

  if (sideTotal === 0 || centerTotal === 0) {
    return false;
  }

  const sideWhiteRatio = sideWhite / sideTotal;
  const centerWhiteRatio = centerWhite / centerTotal;
  const centerDarkRatio = centerDark / centerTotal;

  // Белый прямоугольник: почти 100% белый фон по бокам, преимущественно белый центр,
  // небольшая концентрация тёмных пикселей текста по центру и чистая белая кайма сверху/снизу
  return (
    sideWhiteRatio >= 0.97 &&
    centerWhiteRatio >= 0.78 &&
    centerDarkRatio >= 0.002 &&
    centerDarkRatio <= 0.2 &&
    pureWhitePaddingRowsTop >= 1 &&
    pureWhitePaddingRowsBottom >= 1
  );
}

/**
 * Фильтр цветных абстрактных заглушек Pollinations.ai (Задача T174):
 * если более 15% пикселей обладают высокой цветовой насыщенностью (`max(R,G,B) - min(R,G,B) > 45`),
 * изображение отбраковывается как нерелевантная цветная заглушка.
 */
export function detectPollinationsColorPlaceholder(imageData: {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}): boolean {
  const { width, height, data } = imageData;
  const totalPixels = width * height;
  if (totalPixels < 4 || data.length < totalPixels * 4) {
    return false;
  }

  let colorfulPixels = 0;
  for (let i = 0; i < totalPixels * 4; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    if (chroma > 45) {
      colorfulPixels += 1;
    }
  }

  return colorfulPixels / totalPixels > 0.15;
}

const BAYER_4X4_OFFSETS: readonly number[] = [
  -0.46875, 0.03125, -0.34375, 0.15625,
  0.28125, -0.21875, 0.40625, -0.09375,
  -0.28125, 0.21875, -0.40625, 0.09375,
  0.46875, -0.03125, 0.34375, -0.15625,
];

/**
 * Квантование RGBA-буфера в 16 градаций серого E Ink Carta 1300 (`0, 17, 34, ..., 255`)
 * с мягким гамма-подъёмом теней (`shadowGamma = 0.74`), щадящим контрастом (`1.15`),
 * сохранением полутонов (`whiteClipThreshold = 230`) и опциональным Bayer 4×4 дизерингом.
 */
export function quantizeRgbaToEink16Grayscale(
  data: Uint8ClampedArray,
  options?: {
    readonly contrastFactor?: number;
    readonly whiteClipThreshold?: number;
    readonly shadowGamma?: number;
    readonly width?: number;
  },
): Uint8ClampedArray {
  const contrastFactor = options?.contrastFactor ?? EINK_QUANTIZE_CONTRAST_FACTOR;
  const whiteClipThreshold = options?.whiteClipThreshold ?? EINK_WHITE_CLIP_THRESHOLD;
  const shadowGamma = options?.shadowGamma ?? EINK_SHADOW_GAMMA;
  const width = options?.width && options.width > 0 ? Math.floor(options.width) : 0;
  const out = new Uint8ClampedArray(data.length);
  const limit = data.length - (data.length % 4);

  for (let i = 0; i < limit; i += 4) {
    const alpha = data[i + 3] / 255;
    const r = data[i] * alpha + 255 * (1 - alpha);
    const g = data[i + 1] * alpha + 255 * (1 - alpha);
    const b = data[i + 2] * alpha + 255 * (1 - alpha);

    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const lifted = luma <= 0 ? 0 : 255 * Math.pow(luma / 255, shadowGamma);
    const contrasted = Math.max(0, Math.min(255, (lifted - 128) * contrastFactor + 128));

    let level: number;
    if (contrasted > whiteClipThreshold) {
      level = 255;
    } else if (width > 0) {
      const pixelIndex = i >> 2;
      const x = pixelIndex % width;
      const y = Math.floor(pixelIndex / width);
      const dither = BAYER_4X4_OFFSETS[((y & 3) << 2) + (x & 3)] * 17;
      level = Math.min(255, Math.max(0, Math.round((contrasted + dither) / 17) * 17));
    } else {
      level = Math.min(255, Math.max(0, Math.round(contrasted / 17) * 17));
    }

    out[i] = level;
    out[i + 1] = level;
    out[i + 2] = level;
    out[i + 3] = 255;
  }

  return out;
}

function encodeCanvasForEink(
  canvas: HTMLCanvasElement,
  quality: number = EINK_COMPRESSION_QUALITY,
): string | null {
  try {
    const webp = canvas.toDataURL('image/webp', quality);
    if (webp && webp.startsWith('data:image/webp')) {
      return webp;
    }
  } catch {
    // Старые Android WebView без поддержки WebP-кодирования откатываются в JPEG
  }

  try {
    const jpeg = canvas.toDataURL('image/jpeg', quality);
    if (jpeg && jpeg.startsWith('data:image/jpeg')) {
      return jpeg;
    }
  } catch {
    // Игнорируем сбой кодирования
  }

  return null;
}

function renderImageElementToEinkDataUrl(
  img: HTMLImageElement,
  maxWidth: number,
  quality: number,
  rejectPollinationsPlaceholders: boolean,
): string | null {
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;
  if (!srcWidth || !srcHeight) {
    return null;
  }

  if (rejectPollinationsPlaceholders) {
    const inspectMaxWidth = Math.min(srcWidth, 512);
    const inspectScale = inspectMaxWidth / srcWidth;
    const inspectWidth = Math.max(20, Math.round(srcWidth * inspectScale));
    const inspectHeight = Math.max(20, Math.round(srcHeight * inspectScale));

    const inspectCanvas = document.createElement('canvas');
    inspectCanvas.width = inspectWidth;
    inspectCanvas.height = inspectHeight;
    const inspectCtx = inspectCanvas.getContext('2d');
    if (!inspectCtx) {
      return null;
    }
    inspectCtx.fillStyle = '#FFFFFF';
    inspectCtx.fillRect(0, 0, inspectWidth, inspectHeight);
    inspectCtx.drawImage(img, 0, 0, inspectWidth, inspectHeight);

    const inspectData = inspectCtx.getImageData(0, 0, inspectWidth, inspectHeight);
    if (
      detectPollinationsLimitPlaceholder(inspectData) ||
      detectPollinationsColorPlaceholder(inspectData)
    ) {
      return null;
    }
  }

  const scale = srcWidth > maxWidth ? maxWidth / srcWidth : 1;
  const targetWidth = Math.max(1, Math.round(srcWidth * scale));
  const targetHeight = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);
  const quantized = quantizeRgbaToEink16Grayscale(imageData.data, {
    width: targetWidth,
  });
  imageData.data.set(quantized);
  ctx.putImageData(imageData, 0, 0);

  return encodeCanvasForEink(canvas, quality);
}

/**
 * Сжимает, квантует под 16 градаций E Ink и масштабирует base64 data-URI изображения
 * на браузерном `<canvas>` до ширины не более `maxWidth` (`420px` обложки / `600px` панорамы)
 * в формат WebP (`0.75`) с fallback в JPEG.
 * В среде без DOM/Canvas (например, в unit-тестах Node.js) возвращает исходный data-URI.
 */
export async function compressImageDataUrl(
  rawDataUrl: string,
  maxWidth: number = EINK_COVER_MAX_WIDTH_PX,
  quality: number = EINK_COMPRESSION_QUALITY,
): Promise<string> {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return rawDataUrl;
  }

  return new Promise<string>((resolve) => {
    try {
      const img = new Image();
      img.onload = () => {
        try {
          const converted = renderImageElementToEinkDataUrl(
            img,
            maxWidth,
            quality,
            false,
          );
          resolve(converted ?? rawDataUrl);
        } catch {
          resolve(rawDataUrl);
        }
      };

      img.onerror = () => {
        resolve(rawDataUrl);
      };

      img.src = rawDataUrl;
    } catch {
      resolve(rawDataUrl);
    }
  });
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
          resolve(reader.result);
        } else {
          reject(new Error('FileReader returned empty result'));
        }
      };
      reader.onerror = () => reject(new Error('FileReader error'));
      reader.readAsDataURL(blob);
    });
  }
  const buffer = await blob.arrayBuffer();
  const mime = blob.type && blob.type.startsWith('image/') ? blob.type : 'image/jpeg';
  return `data:${mime};base64,${arrayBufferToBase64(buffer)}`;
}

async function inspectAndConvertPollinationsDataUrl(
  rawDataUrl: string,
  maxWidth: number = EINK_COVER_MAX_WIDTH_PX,
): Promise<string | null> {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    if (rawDataUrl.startsWith('data:image/jpeg;base64,')) {
      return rawDataUrl;
    }
    const commaIdx = rawDataUrl.indexOf(',');
    if (commaIdx !== -1) {
      return `data:image/jpeg;base64,${rawDataUrl.slice(commaIdx + 1)}`;
    }
    return null;
  }

  return await new Promise<string | null>((resolve) => {
    try {
      const img = new Image();
      img.onload = () => {
        try {
          resolve(
            renderImageElementToEinkDataUrl(
              img,
              maxWidth,
              EINK_COMPRESSION_QUALITY,
              true,
            ),
          );
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = rawDataUrl;
    } catch {
      resolve(null);
    }
  });
}

async function loadPollinationsDirectImgNoReferrer(
  directUrl: string,
  timeoutMs: number,
  maxWidth: number = EINK_COVER_MAX_WIDTH_PX,
): Promise<string | null> {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return null;
  }
  return await new Promise<string | null>((resolve) => {
    let settled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, timeoutMs);
    img.onload = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        try {
          resolve(
            renderImageElementToEinkDataUrl(
              img,
              maxWidth,
              EINK_COMPRESSION_QUALITY,
              true,
            ),
          );
        } catch {
          resolve(null);
        }
      }
    };
    img.onerror = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(null);
      }
    };
    img.src = directUrl;
  });
}

async function requestPollinationsViaCapacitorHttp(
  directUrl: string,
  timeoutMs: number,
  maxWidth: number,
  previousRequestTime: number,
): Promise<string | null> {
  try {
    const response = await CapacitorHttp.get({
      url: directUrl,
      responseType: 'blob',
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
      headers: {
        Accept: 'image/*',
      },
    });

    if (response.status === 402 || response.status === 429) {
      lastPollinationsOutcome = 'rate_limited';
      return null;
    }

    if (response.status < 200 || response.status >= 300) {
      lastPollinationsRequestTime = previousRequestTime;
      lastPollinationsOutcome = 'network_or_timeout';
      return null;
    }

    const headerType =
      response.headers?.['content-type'] ?? response.headers?.['Content-Type'] ?? '';
    const normalizedMime =
      typeof headerType === 'string' && headerType.toLowerCase().startsWith('image/')
        ? headerType.split(';')[0].trim()
        : 'image/jpeg';

    if (typeof response.data !== 'string' || response.data.trim().length === 0) {
      lastPollinationsRequestTime = previousRequestTime;
      lastPollinationsOutcome = 'network_or_timeout';
      return null;
    }

    const rawDataUrl = response.data.startsWith('data:')
      ? response.data
      : `data:${normalizedMime};base64,${response.data}`;
    const converted = await inspectAndConvertPollinationsDataUrl(rawDataUrl, maxWidth);
    if (!converted) {
      lastPollinationsOutcome = 'placeholder';
      return null;
    }
    lastPollinationsOutcome = 'success';
    return converted;
  } catch {
    lastPollinationsRequestTime = previousRequestTime;
    lastPollinationsOutcome = 'network_or_timeout';
    return null;
  }
}

async function requestPollinationsIllustration(params: {
  readonly prompt: string;
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly maxOutputWidth?: number;
  readonly fetchFn?: typeof fetch;
  readonly nowFn?: () => number;
  readonly timeoutMs?: number;
}): Promise<string | null> {
  const nowFn = params.nowFn ?? Date.now;
  const now = nowFn();
  const maxOutputWidth = params.maxOutputWidth ?? EINK_COVER_MAX_WIDTH_PX;

  // Шаг 4: Умный таймер лимита 46 секунд — защита от заглушки «Free limit reached»
  if (
    lastPollinationsRequestTime > 0 &&
    now - lastPollinationsRequestTime < POLLINATIONS_RATE_LIMIT_MS
  ) {
    lastPollinationsOutcome = 'cooldown';
    return null;
  }

  const previousRequestTime = lastPollinationsRequestTime;
  lastPollinationsRequestTime = now;
  const directUrl = buildPollinationsImageUrl({
    prompt: params.prompt,
    width: params.width,
    height: params.height,
    seed: params.seed,
  });
  const timeoutMs = params.timeoutMs ?? POLLINATIONS_TIMEOUT_MS;

  // В нативном Android APK используем точечный CapacitorHttp.get, чтобы обойти CORS и прогнать через <canvas>
  if (typeof window !== 'undefined' && !params.fetchFn && Capacitor.isNativePlatform()) {
    return await requestPollinationsViaCapacitorHttp(
      directUrl,
      timeoutMs,
      maxOutputWidth,
      previousRequestTime,
    );
  }

  const fetchImpl = params.fetchFn ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!fetchImpl) {
    lastPollinationsRequestTime = previousRequestTime;
    lastPollinationsOutcome = 'network_or_timeout';
    return null;
  }

  // В реальном браузере используем локальный прокси /api/pollinations-image (убирает Origin/Turnstile 403),
  // а в unit-тестах (при переданном fetchFn или без window) — прямой URL.
  const useSameOriginProxy = typeof window !== 'undefined' && !params.fetchFn;
  const targetUrl = useSameOriginProxy
    ? buildPollinationsProxyUrl({
        prompt: params.prompt,
        width: params.width,
        height: params.height,
        seed: params.seed,
      })
    : directUrl;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(targetUrl, { signal: controller.signal });
    const contentType = response.headers?.get?.('content-type')?.toLowerCase() ?? '';

    // В статической сборке без server.ts загружаем напрямую через <img crossOrigin="anonymous">
    // с обязательным прогоном через <canvas> для фильтра заглушек и E-Ink квантования.
    if (
      useSameOriginProxy &&
      (response.status === 404 || contentType.includes('text/html'))
    ) {
      clearTimeout(timeoutId);
      const loadedDirect = await loadPollinationsDirectImgNoReferrer(
        directUrl,
        timeoutMs,
        maxOutputWidth,
      );
      if (loadedDirect) {
        lastPollinationsOutcome = 'success';
        return loadedDirect;
      }
      lastPollinationsRequestTime = previousRequestTime;
      lastPollinationsOutcome = 'network_or_timeout';
      return null;
    }

    if (!response.ok) {
      if (response.status === 402 || response.status === 429) {
        lastPollinationsOutcome = 'rate_limited';
      } else {
        lastPollinationsRequestTime = previousRequestTime;
        lastPollinationsOutcome = 'network_or_timeout';
      }
      return null;
    }

    if (contentType && !contentType.startsWith('image/')) {
      lastPollinationsRequestTime = previousRequestTime;
      lastPollinationsOutcome = 'network_or_timeout';
      return null;
    }

    const blob = await response.blob();
    if (!blob || blob.size === 0) {
      lastPollinationsRequestTime = previousRequestTime;
      lastPollinationsOutcome = 'network_or_timeout';
      return null;
    }

    const rawDataUrl = await blobToDataUrl(blob);
    const converted = await inspectAndConvertPollinationsDataUrl(
      rawDataUrl,
      maxOutputWidth,
    );
    if (!converted) {
      lastPollinationsOutcome = 'placeholder';
      return null;
    }
    lastPollinationsOutcome = 'success';
    return converted;
  } catch {
    // Шаг 3: При таймауте 10 сек или сетевом сбое откатываем таймер, чтобы игрок мог повторить сразу, и возвращаем null
    lastPollinationsRequestTime = previousRequestTime;
    lastPollinationsOutcome = 'network_or_timeout';
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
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

export interface ImageGenerateContentClient {
  models: {
    generateContent: (params: {
      model: string;
      contents: {
        parts: Array<{ text: string }>;
      };
      config: {
        imageConfig: {
          aspectRatio: SupportedIllustrationAspectRatio;
        };
      };
    }) => Promise<unknown>;
  };
}

export interface IllustrationRequestOptions {
  readonly forceRefresh?: boolean;
  readonly allowPollinationsWithoutKey?: boolean;
  readonly storage?: KeyValueStorage;
  readonly geminiClient?: ImageGenerateContentClient;
  readonly fetchFn?: typeof fetch;
  readonly nowFn?: () => number;
  readonly timeoutMs?: number;
}

async function requestIllustrationWithCascade(params: {
  readonly geminiPrompt: string;
  readonly geminiAspectRatio: SupportedIllustrationAspectRatio;
  readonly pollinationsPrompt: string;
  readonly pollinationsWidth: number;
  readonly pollinationsHeight: number;
  readonly maxOutputWidth: number;
  readonly seed: number;
  readonly options?: IllustrationRequestOptions;
}): Promise<string | null> {
  lastPollinationsOutcome = 'none';
  const apiKey = await resolveVerifiedApiKey(params.options?.storage);

  if (apiKey) {
    // Шаг 1: Создаём экземпляр GoogleGenAI и пробуем актуальные модели Gemini Image API
    const ai: ImageGenerateContentClient =
      params.options?.geminiClient ?? new GoogleGenAI({ apiKey });

    const modelsToTry = cachedWorkingImageModel
      ? [
          cachedWorkingImageModel,
          ...IMAGE_MODEL_CANDIDATES.filter((m) => m !== cachedWorkingImageModel),
        ]
      : [...IMAGE_MODEL_CANDIDATES];

    // Если запрошено ультраширокое соотношение "21:9", автоматически пробуем "16:9" как безопасный fallback
    const aspectRatiosToTry: SupportedIllustrationAspectRatio[] =
      params.geminiAspectRatio === '21:9'
        ? ['21:9', '16:9']
        : [params.geminiAspectRatio];

    let abortGeminiLoop = false;

    for (const modelName of modelsToTry) {
      if (abortGeminiLoop) break;
      for (const candidateAspectRatio of aspectRatiosToTry) {
        try {
          const response = await ai.models.generateContent({
            model: modelName,
            contents: {
              parts: [{ text: params.geminiPrompt }],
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
            return await compressImageDataUrl(
              rawDataUrl,
              params.maxOutputWidth,
              EINK_COMPRESSION_QUALITY,
            );
          }
        } catch (error) {
          if (cachedWorkingImageModel === modelName) {
            cachedWorkingImageModel = null;
          }
          if (isProxyGenerationDisabledError(error)) {
            // Прокси-генерация Gemini отключена: сразу переходим к бесплатному резерву Pollinations.ai
            abortGeminiLoop = true;
            break;
          }
          if (isGeminiImageFallbackError(error)) {
            // При ошибке квоты / биллинга / 404 сразу переходим к следующей модели
            break;
          }
        }
      }
    }
  } else if (!params.options?.allowPollinationsWithoutKey) {
    return null;
  }

  // Шаг 2: Бесплатный резерв Pollinations.ai (при любой неудаче Step 1 или при явном запросе без ключа)
  return await requestPollinationsIllustration({
    prompt: params.pollinationsPrompt,
    width: params.pollinationsWidth,
    height: params.pollinationsHeight,
    maxOutputWidth: params.maxOutputWidth,
    seed: params.seed,
    fetchFn: params.options?.fetchFn,
    nowFn: params.options?.nowFn,
    timeoutMs: params.options?.timeoutMs,
  });
}

/**
 * Генерирует монохромную гравюрную обложку E-Ink для выбранной летописи (`QuestPassport`).
 * Кэширует результат в памяти (лимит <= 12 записей).
 * При отсутствии ключа или ошибке API безопасно возвращает `null`.
 */
export async function generateBookCoverIllustration(
  questPassport: QuestPassport,
  options?: IllustrationRequestOptions,
): Promise<string | null> {
  const cacheKey = `${questPassport.id}::${questPassport.title}::${questPassport.premise}`;
  if (!options?.forceRefresh && coverCache.has(cacheKey)) {
    return coverCache.get(cacheKey) ?? null;
  }

  const geminiPrompt = buildBookCoverPrompt(questPassport);
  const pollinationsPrompt = buildCompactPollinationsCoverPrompt(questPassport);
  const seed = computePromptSeed(
    `${questPassport.title}::${questPassport.premise}`,
    Boolean(options?.forceRefresh),
  );

  const dataUrl = await requestIllustrationWithCascade({
    geminiPrompt,
    geminiAspectRatio: '3:4',
    pollinationsPrompt,
    pollinationsWidth: POLLINATIONS_COVER_WIDTH,
    pollinationsHeight: POLLINATIONS_COVER_HEIGHT,
    maxOutputWidth: EINK_COVER_MAX_WIDTH_PX,
    seed,
    options,
  });

  if (dataUrl) {
    setCacheEntryWithEinkLimit(coverCache, paragraphIllustrationCache, cacheKey, dataUrl);
  }
  return dataUrl;
}

/**
 * Генерирует ультраширокую панорамную иллюстрацию-заставку для параграфа книги-игры
 * (`aspectRatio: "21:9"` с безопасным fallback на `"16:9"`, а в Pollinations.ai — `1024x448`):
 * высококонтрастная чёрно-белая тушевая гравюра без рамки на чисто-белом фоне для E-Ink.
 * При отсутствии ключа или сбое обоих сервисов безопасно возвращает `null`.
 */
export async function generateParagraphIllustration(
  paragraph: Pick<
    StoryParagraph,
    'number' | 'title' | 'content' | 'illustrationPrompt' | 'isMajorEvent'
  >,
  questPassport?: QuestPassport,
  options?: IllustrationRequestOptions,
): Promise<string | null> {
  const cacheKey = `${questPassport?.id ?? 'quest'}::§${paragraph.number}::${
    paragraph.isMajorEvent ? 'key' : 'ink'
  }::${paragraph.illustrationPrompt ?? ''}`;

  if (!options?.forceRefresh && paragraphIllustrationCache.has(cacheKey)) {
    return paragraphIllustrationCache.get(cacheKey) ?? null;
  }

  const geminiPrompt = buildParagraphIllustrationPrompt(paragraph, questPassport);
  const pollinationsPrompt = buildCompactPollinationsParagraphPrompt(
    paragraph,
    questPassport,
  );
  const seed = computePromptSeed(
    `${questPassport?.title ?? ''}::${paragraph.number}::${paragraph.illustrationPrompt ?? ''}`,
    Boolean(options?.forceRefresh),
  );

  const dataUrl = await requestIllustrationWithCascade({
    geminiPrompt,
    geminiAspectRatio: '21:9',
    pollinationsPrompt,
    pollinationsWidth: POLLINATIONS_ENGRAVING_WIDTH,
    pollinationsHeight: POLLINATIONS_ENGRAVING_HEIGHT,
    maxOutputWidth: EINK_ENGRAVING_MAX_WIDTH_PX,
    seed,
    options,
  });

  if (dataUrl) {
    setCacheEntryWithEinkLimit(
      paragraphIllustrationCache,
      coverCache,
      cacheKey,
      dataUrl,
    );
  }
  return dataUrl;
}

/**
 * Очищает in-memory кэш сгенерированных иллюстраций.
 */
export function clearIllustrationCache(): void {
  coverCache.clear();
  paragraphIllustrationCache.clear();
}
