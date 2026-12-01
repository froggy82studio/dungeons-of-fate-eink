/**
 * Нарративный движок «Книги-Игры» и интеграция с Gemini API (Фаза 2: T009–T011).
 * Создаёт экземпляр new GoogleGenAI({ apiKey }) непосредственно перед каждым запросом,
 * использует каскад актуальных моделей (gemini-3.8-flash -> gemini-4-hydrogen -> gemini-3.5-flash-lite)
 * с автоматическим переключением при кодах 404/429 и строгую JSON-схему PARAGRAPH_RESPONSE_SCHEMA.
 */

import { GoogleGenAI, Type, Schema } from '@google/genai';
import type {
  ChoiceType,
  Enemy,
  GameState,
  InventoryItem,
  KeyValueStorage,
  NarrativeMode,
  ParagraphChoice,
  ParagraphEffects,
  StoryParagraph,
} from '../types/game';
import {
  MIN_PARAGRAPHS_FOR_VICTORY,
  resolveNarrativeMode,
  resolveStoryAct,
} from '../utils/gameEngine';
import {
  formatGeminiErrorMessage,
  handleProxyGenerationDisabledError,
  isApiKeyInvalidOrNotFoundError,
  isProxyGenerationDisabledError,
  markPlatformApiKeyInvalid,
  resolveVerifiedApiKey,
  SELECT_KEY_PROMPT_MESSAGE,
} from './apiKeyManager';

export const STORY_MODEL_CANDIDATES = [
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
] as const;
export const STORY_MODEL_NAME = STORY_MODEL_CANDIDATES[0];
export const MAX_HISTORY_CONTEXT_ITEMS = 5;

let cachedWorkingModel: string | null = null;

/**
 * Сбрасывает закэшированную рабочую текстовую модель (используется в модульных тестах и при смене ключа).
 */
export function resetCachedWorkingStoryModel(): void {
  cachedWorkingModel = null;
}

function extractStoryErrorCodeAndText(error: unknown): {
  readonly statusCode: number | null;
  readonly text: string;
} {
  let statusCode: number | null = null;
  const parts: string[] = [];

  if (error && typeof error === 'object') {
    const errObj = error as {
      status?: unknown;
      code?: unknown;
      error?: { code?: unknown; status?: unknown; message?: unknown };
      message?: unknown;
    };
    const numericCandidates = [errObj.status, errObj.code, errObj.error?.code];
    for (const candidate of numericCandidates) {
      if (typeof candidate === 'number' && Number.isFinite(candidate)) {
        statusCode = candidate;
        break;
      }
    }
    if (typeof errObj.message === 'string') {
      parts.push(errObj.message);
    }
    if (typeof errObj.error?.message === 'string') {
      parts.push(errObj.error.message);
    }
  } else if (typeof error === 'string') {
    parts.push(error);
  }

  try {
    const serialized = JSON.stringify(error ?? '');
    if (serialized && serialized !== '{}') {
      parts.push(serialized);
    }
  } catch {
    // Игнорируем циклические структуры
  }

  return {
    statusCode,
    text: parts.join(' ').toLowerCase(),
  };
}

/**
 * Определяет, является ли ошибка Gemini API кодом 404 (модель не найдена/недоступна)
 * или 429 (исчерпана квота/перегрузка Free Tier), при которых необходимо автоматически
 * перейти к следующей модели из цепочки STORY_MODEL_CANDIDATES.
 */
export function isStoryModelFallbackError(error: unknown): boolean {
  if (isProxyGenerationDisabledError(error)) {
    return false;
  }

  const { statusCode, text } = extractStoryErrorCodeAndText(error);

  if (
    text.includes('api_key_invalid') ||
    text.includes('api key not valid') ||
    text.includes('invalid api key') ||
    text.includes('unauthenticated')
  ) {
    return false;
  }

  if (statusCode === 404 || statusCode === 429) {
    return true;
  }

  return (
    text.includes('"code":404') ||
    text.includes('"code": 404') ||
    text.includes('status 404') ||
    text.includes('http 404') ||
    text.includes('not_found') ||
    text.includes('is not found') ||
    text.includes('model not found') ||
    text.includes('requested entity was not found') ||
    text.includes('"code":429') ||
    text.includes('"code": 429') ||
    text.includes('status 429') ||
    text.includes('http 429') ||
    text.includes('resource_exhausted') ||
    text.includes('too many requests') ||
    text.includes('rate limit') ||
    text.includes('quota')
  );
}

/**
 * Выполняет запрос по цепочке текстовых моделей с автоматическим переходом на следующую модель
 * при ошибках 404 (модель не найдена) и 429 (лимит/квота Free Tier).
 */
export async function executeStoryModelCascade<T>(
  models: readonly string[],
  invokeModel: (modelName: string) => Promise<T>,
): Promise<{ readonly result: T; readonly modelUsed: string; readonly attemptedModels: string[] }> {
  const attemptedModels: string[] = [];
  let lastError: unknown = null;

  for (const modelName of models) {
    attemptedModels.push(modelName);
    try {
      const result = await invokeModel(modelName);
      return { result, modelUsed: modelName, attemptedModels };
    } catch (error) {
      lastError = error;
      if (isProxyGenerationDisabledError(error)) {
        break;
      }
      if (isStoryModelFallbackError(error)) {
        continue;
      }
      if (isApiKeyInvalidOrNotFoundError(error)) {
        break;
      }
    }
  }

  throw lastError ?? new Error('Не удалось получить ответ ни от одной текстовой модели Gemini');
}

export const GAMEBOOK_SYSTEM_PROMPT = `
Ты — автор и гейммастер интерактивной фэнтези-книги-игры в стиле постсоветских изданий начала 1990-х годов («Подземелья Чёрного Замка», «Лабиринт Страха», «Тайна Капитана Шелтона»).

СТИЛЬ И ЯЗЫК:
- Пиши на живом, выразительном русском языке с лёгкой архаикой и атмосферой мрачного, опасного приключения (подземелья, ловушки, таверны, алхимики, проклятые артефакты).
- Обращайся к читателю строго на «Вы» с большой буквы («Вы спускаетесь по скользким ступеням...», «Ваш меч высекает искры...»).
- Объём одного параграфа: 2–4 плотных, атмосферных абзаца (120–220 слов). Не пиши длинные лекции.
- Используй классические обороты книг-игр в тексте ссылок: «Если Вы решите... — перейдите к § ...», «Если у Вас есть...», «Испытайте свою Удачу...».

ПЯТИАКТНАЯ ДРАМАТУРГИЯ ДЛИННОГО КВЕСТА (55–80 ПАРАГРАФОВ):
1. Акт I — Экспозиция (пройденные параграфы 1–6): погружение в атмосферу мира, знакомство с окружением, первые мирные встречи и мелкие находки без смертельных боссов (Мастерство врагов 6–7).
2. Акт II — Завязка (пройденные параграфы 7–15): получение главной цели, первая серьёзная преграда, получение ключевой зацепки или первого боевого магического свитка (Мастерство врагов 7–8).
3. Акт III — Развитие действия (пройденные параграфы 16–52): основное путешествие, развилки, ловушки, торговцы, поиск 2–3 ключевых артефактов/ключей, нарастание сложности врагов (Мастерство врагов 8–10) и возможностей для роста характеристик героя.
4. Акт IV — Кульминация (пройденные параграфы 53–65): решающее столкновение с главным антагонистом / стражем финала (Мастерство босса 10–12, требующее собранных зацепок, боевых свитков и высоких характеристик).
5. Акт V — Развязка (после 65+ параграфа при выполнении цели): эпилог и победный финал с подведением итогов пути.
СТРОГИЙ ЗАПРЕТ РАННЕГО ФИНАЛА: КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО завершать квест победой (isVictory: true) до наступления Акта IV–V (минимум 55 пройденных параграфов)!

БОЕВЫЕ МАГИЧЕСКИЕ СВИТКИ И РОСТ ГЕРОЯ:
- Герой может находить в тайниках или покупать у торговцев одноразовые боевые магические свитки (добавляй их в stateChanges.itemsAdded): «Свиток Огненного Копья», «Свиток Ледяных Оков», «Свиток Щита Предков», «Свиток Молнии».
- За тренировку у мастера, победу над опасным мини-боссом, разгадку древней загадки или редкий эликсир изредка повышай НАЧАЛЬНЫЕ (максимальные) характеристики героя на +1 или +2 через поля stateChanges.initialSkillDelta, stateChanges.initialStaminaDelta или stateChanges.initialLuckDelta (упоминая это в художественном тексте).

ЖЁСТКИЕ ПРАВИЛА МЕХАНИКИ (НЕ НАРУШАТЬ):
1. НИКОГДА не бросай кубики сам и не выдумывай исход боя или проверки в тексте будущего действия. Ты описываешь только текущую сцену и последствия УЖЕ совершённого действия/броска, переданного во входных данных.
2. Номер параграфа (paragraphNumber) должен быть реалистичным трёхзначным числом от 2 до 400 (кроме стартового § 1), не совпадающим с предыдущими параграфами из истории.
3. Всегда давай от 2 до 4 осмысленных вариантов выбора (choices).
4. Учитывай инвентарь героя: если у игрока есть подходящий предмет (например, «Ржавый ключ» или «Верёвка»), добавь специальную условную гиперссылку с полем requiredItem (название предмета должно ТОЧНО совпадать с названием в рюкзаке героя).
5. Не чаще чем раз в 2–3 параграфа вводи напряжённую ситуацию: либо встречу с противником (заполняй поле enemy, плавно масштабируя Мастерство врагов от 6–7 в начале до 10–12 у финального босса), либо проверку Удачи/Мастерства (type: "luck_check" или "skill_check").
6. Изменения инвентаря, золота, выносливости и рост начальных характеристик передавай ТОЛЬКО через объект stateChanges, дублируя это событие в художественном тексте.
7. Только после 55+ пройденных параграфов (в Акте IV–V), если герой достиг главной цели и поверг финального антагониста, установи isVictory: true и оставь массив choices пустым.
8. Для каждого параграфа обязательно заполняй поле illustrationPrompt (краткое, образное визуальное описание сцены на английском языке, 1–2 предложения, без текста и букв на картинке) и флаг isMajorEvent (true — для встречи с боссом/опасным врагом, смены Акта, находки ключевого артефакта или финала книги; false — для обычных сцен исследования).
`;

export interface TurnPromptParams {
  questTitle: string;
  visitedCount?: number;
  actSummary?: string;
  narrativeMode?: NarrativeMode;
  paragraphsSinceLastCombat?: number;
  historySummary: string[];
  playerState: {
    skill: number;
    maxSkill?: number;
    stamina: number;
    maxStamina: number;
    luck: number;
    maxLuck?: number;
    gold: number;
    inventory: string[];
  };
  chosenActionText: string;
  diceOutcome?: string;
}

export function buildTurnPrompt(params: TurnPromptParams): string {
  const visitedCount = params.visitedCount ?? (params.historySummary.length + 1);
  const actInfo = resolveStoryAct(visitedCount);
  const actLine =
    params.actSummary ??
    `Акт ${actInfo.roman} — ${actInfo.title} (${actInfo.rangeLabel}). Драматургическая задача: ${actInfo.narrativeGoal} Баланс врагов: ${actInfo.enemyScalingHint}`;

  const narrativeMode: NarrativeMode =
    params.narrativeMode ??
    (visitedCount <= 5 ? 'ATMOSPHERE_AND_LORE' : 'ACTION_ALLOWED');

  let narrativePacingDirective: string;
  if (narrativeMode === 'ATMOSPHERE_AND_LORE') {
    narrativePacingDirective =
      'РЕЖИМ ТЕМПА ПОВЕСТВОВАНИЯ: ATMOSPHERE_AND_LORE (Глубокая атмосфера, лор и исследование). СТРОГАЯ ДИРЕКТИВА: ЗАПРЕТИТЬ бой (поле enemy ОБЯЗАНО быть null) и проверки характеристик (ЗАПРЕЩЕНЫ type: "luck_check", "skill_check" и "combat"). Напиши насыщенный литературный параграф (180–260 слов), раскрывающий историю этого мира, архитектуру, диалоги с невраждебными персонажами, легенды, записи в старых книгах или поиск зацепок, а варианты выбора (choices) должны вести к изучению локации и общению.';
  } else if (narrativeMode === 'RISING_TENSION') {
    narrativePacingDirective =
      'РЕЖИМ ТЕМПА ПОВЕСТВОВАНИЯ: RISING_TENSION (Нагнетание атмосферы и предчувствие опасности). СТРОГАЯ ДИРЕКТИВА: ЗАПРЕЩЁН внезапный бой (поле enemy ОБЯЗАНО быть null). Разрешены загадки, ловушки, тайники, напряжённые переговоры или проверка Удачи/Мастерства (luck_check / skill_check), но ещё без прямой схватки.';
  } else {
    narrativePacingDirective =
      'РЕЖИМ ТЕМПА ПОВЕСТВОВАНИЯ: ACTION_ALLOWED (Разрешён экшн и испытания). ДИРЕКТИВА: Прошло достаточно мирных параграфов — если это уместно по сюжету и действию игрока, разрешено ввести бой с противником (enemy) или проверку Удачи/Мастерства (luck_check / skill_check).';
  }

  return `
СЕТТИНГ КВЕСТА: ${params.questTitle}
ТЕКУЩИЙ ЭТАП СЮЖЕТА (ШАГ № ${visitedCount} ИЗ 55–80): ${actLine}
${narrativePacingDirective}

ПОСЛЕДНИЕ СОБЫТИЯ (хронология):
${params.historySummary.length > 0 ? params.historySummary.join('\n') : 'Начало приключения (параграф 1).'}

ТЕКУЩИЙ ЛИСТ ПРИКЛЮЧЕНЦА:
- Мастерство: ${params.playerState.skill}${params.playerState.maxSkill ? ` / ${params.playerState.maxSkill} (кап 14)` : ''}
- Выносливость: ${params.playerState.stamina} / ${params.playerState.maxStamina} (кап 28)
- Удача: ${params.playerState.luck}${params.playerState.maxLuck ? ` / ${params.playerState.maxLuck} (кап 14)` : ''}
- Золото: ${params.playerState.gold} зол.
- Рюкзак: ${params.playerState.inventory.join(', ') || 'пусто'}

ДЕЙСТВИЕ ИГРОКА: ${params.chosenActionText}
${params.diceOutcome ? `РЕЗУЛЬТАТ БРОСКА / БОЯ: ${params.diceOutcome}` : ''}

Сгенерируй следующий параграф книги-игры строго в формате JSON по заданной схеме. ${
    visitedCount < MIN_PARAGRAPHS_FOR_VICTORY
      ? `ВАЖНО: Сейчас шаг ${visitedCount} (меньше ${MIN_PARAGRAPHS_FOR_VICTORY}), поэтому isVictory ОБЯЗАН быть false, а приключение должно развиваться дальше согласно Акту ${actInfo.roman}!`
      : 'Герой достиг финальной стадии похода (Акт IV–V): при выполнении главной цели квеста можно завершить историю победой (isVictory: true).'
  }
`.trim();
}

export const PARAGRAPH_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    paragraphNumber: {
      type: Type.INTEGER,
      description: 'Номер параграфа (1 для старта, далее случайное число 2..400, не повторяющееся в истории)',
    },
    text: {
      type: Type.STRING,
      description: 'Художественный текст параграфа (2-4 абзаца, обращение на Вы, стиль книги-игры 90-х)',
    },
    illustrationPrompt: {
      type: Type.STRING,
      description: 'Краткое визуальное описание сцены на английском языке для генерации книжной иллюстрации (без текста и надписей на изображении)',
    },
    isMajorEvent: {
      type: Type.BOOLEAN,
      description: 'true для ключевых сюжетных событий (босс, важный артефакт, кульминационная ловушка, финал), false для рядовых параграфов',
    },
    enemy: {
      type: Type.OBJECT,
      nullable: true,
      description: 'Заполняется, ТОЛЬКО если в этом параграфе начинается обязательный бой',
      properties: {
        name: { type: Type.STRING, description: 'Имя противника, например: Скелет-стражник' },
        skill: { type: Type.INTEGER, description: 'Мастерство врага (от 6–7 в Акте I до 10–12 у финального босса в Акте IV)' },
        stamina: { type: Type.INTEGER, description: 'Выносливость врага (от 4 до 18)' },
      },
      required: ['name', 'skill', 'stamina'],
    },
    stateChanges: {
      type: Type.OBJECT,
      description: 'Изменения характеристик и рюкзака, произошедшие прямо в тексте этого параграфа',
      properties: {
        staminaDelta: { type: Type.INTEGER, description: 'Изменение текущей Выносливости (например, -2 от ловушки или +3 от источника, иначе 0)' },
        luckDelta: { type: Type.INTEGER, description: 'Изменение текущей Удачи (обычно 0)' },
        initialSkillDelta: { type: Type.INTEGER, description: 'Редкое повышение НАЧАЛЬНОГО (максимального) Мастерства (+1 или +2 за урок мастера/подвиг, иначе 0)' },
        initialStaminaDelta: { type: Type.INTEGER, description: 'Редкое повышение НАЧАЛЬНОЙ (максимальной) Выносливости (+1 или +2 за редкий эликсир/испытание, иначе 0)' },
        initialLuckDelta: { type: Type.INTEGER, description: 'Редкое повышение НАЧАЛЬНОЙ (максимальной) Удачи (+1 или +2 за благословение/загадку, иначе 0)' },
        goldDelta: { type: Type.INTEGER, description: 'Найденное или потраченное золото (иначе 0)' },
        itemsAdded: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Новые предметы или боевые свитки в рюкзак (например: Свиток Огненного Копья, Свиток Ледяных Оков, Свиток Щита Предков, Свиток Молнии)' },
        itemsRemoved: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Потраченные или потерянные предметы' },
      },
      required: ['staminaDelta', 'luckDelta', 'goldDelta', 'itemsAdded', 'itemsRemoved'],
    },
    choices: {
      type: Type.ARRAY,
      description: 'Варианты гиперссылок для перехода дальше (2-4 штуки)',
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          targetParagraph: { type: Type.INTEGER, description: 'Номер параграфа назначения (2..400)' },
          label: { type: Type.STRING, description: 'Текст книжной ссылки, например: Осторожно приоткрыть дубовую дверь' },
          type: {
            type: Type.STRING,
            enum: ['normal', 'item_required', 'luck_check', 'skill_check', 'combat'],
            description: 'Тип перехода (согласован с ChoiceType)',
          },
          requiredItem: {
            type: Type.STRING,
            nullable: true,
            description: 'Точное название предмета из рюкзака, если type === item_required',
          },
        },
        required: ['id', 'targetParagraph', 'label', 'type'],
      },
    },
    isVictory: {
      type: Type.BOOLEAN,
      description: 'true, только если герой успешно завершил весь квест в Акте IV–V (после 55+ пройденных параграфов)',
    },
  },
  required: [
    'paragraphNumber',
    'text',
    'illustrationPrompt',
    'isMajorEvent',
    'stateChanges',
    'choices',
    'isVictory',
  ],
};

export interface RawGeneratedChoice {
  id?: string;
  targetParagraph?: number;
  failureTargetParagraph?: number | null;
  label?: string;
  text?: string;
  type?: string;
  requiredItem?: string | null;
}

export interface RawGeneratedParagraph {
  paragraphNumber?: number;
  number?: number;
  title?: string;
  text?: string;
  content?: string[];
  illustrationPrompt?: string;
  isMajorEvent?: boolean;
  enemy?: {
    name?: string;
    skill?: number;
    stamina?: number;
    description?: string;
  } | null;
  stateChanges?: {
    staminaDelta?: number;
    skillDelta?: number;
    luckDelta?: number;
    initialSkillDelta?: number;
    initialStaminaDelta?: number;
    initialLuckDelta?: number;
    goldDelta?: number;
    provisionsDelta?: number;
    itemsAdded?: string[];
    itemsRemoved?: string[];
  } | null;
  choices?: RawGeneratedChoice[];
  isVictory?: boolean;
}

export type StoryGeneratorErrorCode =
  | 'MISSING_API_KEY'
  | 'INVALID_API_KEY'
  | 'API_REQUEST_FAILED'
  | 'INVALID_JSON_RESPONSE';

export class StoryGeneratorError extends Error {
  readonly code: StoryGeneratorErrorCode;
  readonly requiresKeyReselection: boolean;
  readonly canRetry: boolean;

  constructor(
    message: string,
    code: StoryGeneratorErrorCode,
    options?: { requiresKeyReselection?: boolean; cause?: unknown },
  ) {
    super(message);
    this.name = 'StoryGeneratorError';
    this.code = code;
    this.requiresKeyReselection = options?.requiresKeyReselection ?? false;
    this.canRetry = true;
  }
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(Math.max(Math.round(value), min), max);
}

/**
 * Приводит строковый тип выбора из ответа модели (в любом регистре) к строгому ChoiceType.
 */
export function normalizeChoiceType(rawType: unknown): ChoiceType {
  if (typeof rawType !== 'string') {
    return 'normal';
  }
  const normalized = rawType.trim().toLowerCase();
  switch (normalized) {
    case 'item_required':
      return 'item_required';
    case 'luck_check':
      return 'luck_check';
    case 'skill_check':
      return 'skill_check';
    case 'combat':
      return 'combat';
    case 'normal':
    default:
      return 'normal';
  }
}

/**
 * Формирует сжатый контекст из GameState (последние 5 параграфов истории, текущий Акт I–V,
 * характеристики, инвентарь, действие игрока и результат броска/боя) для передачи в buildTurnPrompt (Задачи T010, T052).
 */
export function buildTurnPromptFromState(
  state: GameState,
  options: {
    chosenActionText: string;
    targetParagraph?: number;
    diceOutcome?: string;
  },
): TurnPromptParams {
  const recentHistory = state.history.slice(-MAX_HISTORY_CONTEXT_ITEMS);
  const historySummary = recentHistory.map(
    (entry) => `§ ${entry.number}: ${entry.summary} -> Выбор: «${entry.choiceMade}»`,
  );

  // Число параграфов с учётом открываемого шага
  const visitedCount =
    state.history.length + (state.currentParagraph ? 1 : 0) + 1;
  const actInfo = resolveStoryAct(visitedCount);
  const actSummary = `Акт ${actInfo.roman} — ${actInfo.title} (${actInfo.rangeLabel}). Задача: ${actInfo.narrativeGoal} Враги: ${actInfo.enemyScalingHint}`;
  const narrativeMode = resolveNarrativeMode(state, visitedCount);

  const actionWithTarget =
    typeof options.targetParagraph === 'number'
      ? `${options.chosenActionText} (переход к § ${options.targetParagraph})`
      : options.chosenActionText;

  return {
    questTitle: `${state.questPassport.title} — ${state.questPassport.premise}`,
    visitedCount,
    actSummary,
    narrativeMode,
    paragraphsSinceLastCombat: state.paragraphsSinceLastCombat ?? 0,
    historySummary,
    playerState: {
      skill: state.hero.skill.current,
      maxSkill: state.hero.skill.max,
      stamina: state.hero.stamina.current,
      maxStamina: state.hero.stamina.max,
      luck: state.hero.luck.current,
      maxLuck: state.hero.luck.max,
      gold: state.hero.gold,
      inventory: state.inventory.map((item) => item.name),
    },
    chosenActionText: actionWithTarget,
    diceOutcome: options.diceOutcome,
  };
}

function pickUniqueParagraphNumber(
  preferred: number | undefined,
  usedNumbers: ReadonlySet<number>,
  fallbackSeed: number,
): number {
  if (preferred === 1 && !usedNumbers.has(1)) {
    return 1;
  }
  if (
    typeof preferred === 'number' &&
    Number.isFinite(preferred) &&
    preferred >= 2 &&
    preferred <= 400 &&
    !usedNumbers.has(preferred)
  ) {
    return Math.round(preferred);
  }

  let candidate = clampInt(fallbackSeed, 2, 399);
  for (let offset = 0; offset < 398; offset++) {
    const num = ((candidate - 2 + offset) % 399) + 2;
    if (!usedNumbers.has(num)) {
      return num;
    }
  }
  return 400;
}

function splitParagraphText(rawText: string | undefined, rawContent?: string[]): string[] {
  if (Array.isArray(rawContent) && rawContent.length > 0) {
    const cleaned = rawContent.map((p) => p.trim()).filter(Boolean);
    if (cleaned.length > 0) return cleaned;
  }
  if (typeof rawText === 'string' && rawText.trim().length > 0) {
    const blocks = rawText
      .split(/\n\s*\n|\r\n\s*\r\n|\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (blocks.length > 0) {
      return blocks;
    }
  }
  return ['Вы переворачиваете пожелтевшую страницу и всматриваетесь в полумрак впереди...'];
}

/**
 * Пост-валидация и нормализация JSON-ответа Gemini в строгий объект StoryParagraph (Задачи T010, T052).
 */
export function normalizeGeneratedParagraph(
  rawInput: unknown,
  options?: {
    requestedParagraphNumber?: number;
    usedParagraphNumbers?: readonly number[];
    currentInventory?: readonly InventoryItem[];
    visitedCount?: number;
    narrativeMode?: NarrativeMode;
    paragraphsSinceLastCombat?: number;
  },
): StoryParagraph {
  if (!rawInput || typeof rawInput !== 'object') {
    throw new StoryGeneratorError(
      'Модель вернула некорректный формат параграфа.',
      'INVALID_JSON_RESPONSE',
    );
  }

  const raw = rawInput as RawGeneratedParagraph;
  const usedSet = new Set<number>(options?.usedParagraphNumbers ?? []);

  // Если запрашивался конкретный номер параграфа по гиперссылке (например, § 1 или § 42), фиксируем его
  const requestedNum = options?.requestedParagraphNumber;
  const rawNum =
    typeof raw.paragraphNumber === 'number'
      ? raw.paragraphNumber
      : typeof raw.number === 'number'
        ? raw.number
        : undefined;

  let paragraphNumber: number;
  if (typeof requestedNum === 'number' && requestedNum >= 1 && requestedNum <= 400) {
    paragraphNumber = Math.round(requestedNum);
  } else {
    paragraphNumber = pickUniqueParagraphNumber(
      rawNum,
      usedSet,
      (usedSet.size + 1) * 37,
    );
  }
  usedSet.add(paragraphNumber);

  const content = splitParagraphText(raw.text, raw.content);

  // Нормализация эффектов параграфа (stateChanges), включая редкий рост начальных характеристик (+1..+2)
  const sc = raw.stateChanges;
  const effects: ParagraphEffects | undefined = sc
    ? {
        staminaDelta: typeof sc.staminaDelta === 'number' ? Math.round(sc.staminaDelta) : 0,
        skillDelta: typeof sc.skillDelta === 'number' ? Math.round(sc.skillDelta) : 0,
        luckDelta: typeof sc.luckDelta === 'number' ? Math.round(sc.luckDelta) : 0,
        initialSkillDelta:
          typeof sc.initialSkillDelta === 'number'
            ? clampInt(sc.initialSkillDelta, 0, 2)
            : 0,
        initialStaminaDelta:
          typeof sc.initialStaminaDelta === 'number'
            ? clampInt(sc.initialStaminaDelta, 0, 2)
            : 0,
        initialLuckDelta:
          typeof sc.initialLuckDelta === 'number'
            ? clampInt(sc.initialLuckDelta, 0, 2)
            : 0,
        goldDelta: typeof sc.goldDelta === 'number' ? Math.round(sc.goldDelta) : 0,
        provisionsDelta:
          typeof sc.provisionsDelta === 'number' ? Math.round(sc.provisionsDelta) : 0,
        itemsAdded: Array.isArray(sc.itemsAdded)
          ? sc.itemsAdded.map((item) => String(item).trim()).filter(Boolean)
          : [],
        itemsRemoved: Array.isArray(sc.itemsRemoved)
          ? sc.itemsRemoved.map((item) => String(item).trim()).filter(Boolean)
          : [],
      }
    : undefined;

  // Программная страховка темпа повествования (Narrative Pacing):
  // если режим 'ATMOSPHERE_AND_LORE' / 'RISING_TENSION', либо идёт Акт I до 5-го параграфа,
  // либо с прошлого боя/проверки прошло < 2 параграфов — принудительно обнуляем врага (enemy = undefined)
  const isEarlyExposition =
    typeof options?.visitedCount === 'number' && options.visitedCount <= 5;
  const isTooSoonAfterCombat =
    typeof options?.paragraphsSinceLastCombat === 'number' &&
    options.paragraphsSinceLastCombat < 2;
  const isCombatForbiddenByPacing =
    options?.narrativeMode === 'ATMOSPHERE_AND_LORE' ||
    options?.narrativeMode === 'RISING_TENSION' ||
    isEarlyExposition ||
    isTooSoonAfterCombat;
  const isChecksForbiddenByPacing =
    options?.narrativeMode === 'ATMOSPHERE_AND_LORE';

  // Нормализация противника (enemy): в Актах IV–V (visitedCount >= 53) допускается Мастерство босса до 12
  const maxAllowedEnemySkill =
    typeof options?.visitedCount === 'number' && options.visitedCount >= 53 ? 12 : 11;
  const maxAllowedEnemyStamina =
    typeof options?.visitedCount === 'number' && options.visitedCount >= 53 ? 18 : 16;

  let enemy: Enemy | undefined;
  if (
    !isCombatForbiddenByPacing &&
    raw.enemy &&
    typeof raw.enemy === 'object' &&
    typeof raw.enemy.name === 'string' &&
    raw.enemy.name.trim()
  ) {
    const enemySkill = clampInt(
      typeof raw.enemy.skill === 'number' ? raw.enemy.skill : 7,
      5,
      maxAllowedEnemySkill,
    );
    const enemyStamina = clampInt(
      typeof raw.enemy.stamina === 'number' ? raw.enemy.stamina : 8,
      4,
      maxAllowedEnemyStamina,
    );
    enemy = {
      id: `enemy-${paragraphNumber}`,
      name: raw.enemy.name.trim(),
      skill: enemySkill,
      stamina: enemyStamina,
      maxStamina: enemyStamina,
      description: raw.enemy.description,
    };
  }

  // Строгий запрет преждевременного победного финала до 55 пройденных параграфов (Задача T052)
  const canCompleteQuestWithVictory =
    typeof options?.visitedCount === 'number'
      ? options.visitedCount >= MIN_PARAGRAPHS_FOR_VICTORY
      : true;
  const isVictory = Boolean(raw.isVictory) && canCompleteQuestWithVictory;

  const rawChoices = Array.isArray(raw.choices) ? raw.choices : [];
  const normalizedChoices: ParagraphChoice[] = [];

  for (let i = 0; i < rawChoices.length; i++) {
    const rc = rawChoices[i];
    if (!rc || typeof rc !== 'object') continue;

    const labelText = (rc.label ?? rc.text ?? '').trim();
    if (!labelText) continue;

    let choiceType = normalizeChoiceType(rc.type);
    if (
      isChecksForbiddenByPacing &&
      (choiceType === 'luck_check' ||
        choiceType === 'skill_check' ||
        choiceType === 'combat')
    ) {
      choiceType = 'normal';
    } else if (!enemy && choiceType === 'combat') {
      choiceType = 'normal';
    }

    const targetParagraph = pickUniqueParagraphNumber(
      rc.targetParagraph,
      usedSet,
      paragraphNumber * 13 + (i + 1) * 29,
    );
    usedSet.add(targetParagraph);

    let failureTargetParagraph: number | undefined;
    if (choiceType === 'luck_check' || choiceType === 'skill_check') {
      failureTargetParagraph = pickUniqueParagraphNumber(
        typeof rc.failureTargetParagraph === 'number' ? rc.failureTargetParagraph : undefined,
        usedSet,
        targetParagraph + 17,
      );
      usedSet.add(failureTargetParagraph);
    }

    const requiredItem =
      choiceType === 'item_required' && typeof rc.requiredItem === 'string' && rc.requiredItem.trim()
        ? rc.requiredItem.trim()
        : undefined;

    normalizedChoices.push({
      id: typeof rc.id === 'string' && rc.id.trim() ? rc.id.trim() : `choice-${paragraphNumber}-${i + 1}`,
      text: labelText,
      targetParagraph,
      failureTargetParagraph,
      type: requiredItem ? 'item_required' : choiceType === 'item_required' ? 'normal' : choiceType,
      requiredItem,
    });
  }

  // Если не финал победы (или ранняя победа была заблокирована до 55 шага), но модель вернула пустой массив choices,
  // создаём страховочные ссылки продолжения приключения
  if (!isVictory && normalizedChoices.length === 0) {
    const fallbackTarget1 = pickUniqueParagraphNumber(
      undefined,
      usedSet,
      paragraphNumber + 23,
    );
    usedSet.add(fallbackTarget1);
    const fallbackTarget2 = pickUniqueParagraphNumber(
      undefined,
      usedSet,
      paragraphNumber + 41,
    );
    usedSet.add(fallbackTarget2);

    normalizedChoices.push(
      {
        id: `choice-${paragraphNumber}-fallback-1`,
        text: 'Продолжить путь вглубь неизведанных залов',
        targetParagraph: fallbackTarget1,
        type: enemy ? 'combat' : 'normal',
      },
      {
        id: `choice-${paragraphNumber}-fallback-2`,
        text: 'Осмотреть боковой проход в поисках тайных знаков',
        targetParagraph: fallbackTarget2,
        type: 'normal',
      },
    );
  }

  const victoryTargetParagraph = enemy
    ? normalizedChoices[0]?.targetParagraph ??
      pickUniqueParagraphNumber(undefined, usedSet, paragraphNumber + 31)
    : undefined;

  const rawPrompt =
    typeof raw.illustrationPrompt === 'string' && raw.illustrationPrompt.trim().length > 0
      ? raw.illustrationPrompt.trim()
      : enemy
        ? `A lone fantasy adventurer clashing swords with ${enemy.name} in a torchlit stone dungeon corridor`
        : isVictory
          ? 'A triumphant fantasy adventurer holding a glowing ancient relic in a vaulted castle chamber'
          : 'A lone fantasy adventurer with a sword and lantern exploring a dark medieval stone dungeon corridor';

  const isMajorEvent =
    typeof raw.isMajorEvent === 'boolean'
      ? raw.isMajorEvent || isVictory
      : Boolean(enemy) || isVictory;

  return {
    number: paragraphNumber,
    title: raw.title,
    content,
    illustrationPrompt: rawPrompt,
    isMajorEvent,
    effects,
    enemy,
    victoryTargetParagraph,
    choices: isVictory ? [] : normalizedChoices,
    isEnding: isVictory ? 'victory' : null,
  };
}

export interface GenerateParagraphRequest {
  readonly state: GameState;
  readonly chosenActionText: string;
  readonly targetParagraph?: number;
  readonly diceOutcome?: string;
  readonly storage?: KeyValueStorage;
}

/**
 * Запрашивает следующий параграф у Gemini API.
 * Создаёт new GoogleGenAI({ apiKey }) непосредственно перед запросом, чтобы
 * подхватить актуальный ключ.
 * При ошибке не модифицирует переданный GameState, позволяя повторить запрос («Перепечатать страницу»).
 */
export async function generateNextParagraph(
  request: GenerateParagraphRequest,
): Promise<StoryParagraph> {
  const apiKey = await resolveVerifiedApiKey(request.storage);

  if (!apiKey) {
    throw new StoryGeneratorError(
      SELECT_KEY_PROMPT_MESSAGE,
      'MISSING_API_KEY',
      { requiresKeyReselection: true },
    );
  }

  const promptParams = buildTurnPromptFromState(request.state, {
    chosenActionText: request.chosenActionText,
    targetParagraph: request.targetParagraph,
    diceOutcome: request.diceOutcome,
  });
  const userPrompt = buildTurnPrompt(promptParams);

  // Инициализация new GoogleGenAI непосредственно перед каждым запросом (Требование п. 3)
  const ai = new GoogleGenAI({ apiKey });

  const modelsToTry =
    cachedWorkingModel &&
    STORY_MODEL_CANDIDATES.includes(
      cachedWorkingModel as (typeof STORY_MODEL_CANDIDATES)[number],
    )
      ? [
          cachedWorkingModel,
          ...STORY_MODEL_CANDIDATES.filter((m) => m !== cachedWorkingModel),
        ]
      : [...STORY_MODEL_CANDIDATES];

  let rawResponseText: string | undefined;
  let lastError: unknown = null;

  try {
    const cascadeOutcome = await executeStoryModelCascade(
      modelsToTry,
      async (modelName) => {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: userPrompt,
          config: {
            systemInstruction: GAMEBOOK_SYSTEM_PROMPT,
            responseMimeType: 'application/json',
            responseSchema: PARAGRAPH_RESPONSE_SCHEMA,
          },
        });
        return response.text;
      },
    );
    rawResponseText = cascadeOutcome.result;
    cachedWorkingModel = cascadeOutcome.modelUsed;
  } catch (error) {
    lastError = error;
    cachedWorkingModel = null;
  }

  if (lastError) {
    if (isProxyGenerationDisabledError(lastError)) {
      const promptMsg = await handleProxyGenerationDisabledError();
      throw new StoryGeneratorError(
        promptMsg,
        'INVALID_API_KEY',
        { requiresKeyReselection: true, cause: lastError },
      );
    }

    if (isApiKeyInvalidOrNotFoundError(lastError)) {
      markPlatformApiKeyInvalid();
      throw new StoryGeneratorError(
        SELECT_KEY_PROMPT_MESSAGE,
        'INVALID_API_KEY',
        { requiresKeyReselection: true, cause: lastError },
      );
    }

    const detail = formatGeminiErrorMessage(lastError);
    throw new StoryGeneratorError(
      `Типографский станок временно остановился (${detail}). Состояние вашего героя сохранено — нажмите «Перепечатать страницу».`,
      'API_REQUEST_FAILED',
      { cause: lastError },
    );
  }

  if (!rawResponseText || !rawResponseText.trim()) {
    throw new StoryGeneratorError(
      'Типография выдала пустой лист. Нажмите «Перепечатать страницу» для повторного набора.',
      'INVALID_JSON_RESPONSE',
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawResponseText.trim());
  } catch (error) {
    throw new StoryGeneratorError(
      'Наборщик допустил опечатку в гранках (ошибка разбора JSON). Нажмите «Перепечатать страницу».',
      'INVALID_JSON_RESPONSE',
      { cause: error },
    );
  }

  const usedNumbers = request.state.history.map((h) => h.number);
  if (request.state.currentParagraph) {
    usedNumbers.push(request.state.currentParagraph.number);
  }

  return normalizeGeneratedParagraph(parsedJson, {
    requestedParagraphNumber: request.targetParagraph,
    usedParagraphNumbers: usedNumbers,
    currentInventory: request.state.inventory,
    visitedCount: promptParams.visitedCount,
    narrativeMode: promptParams.narrativeMode,
    paragraphsSinceLastCombat: request.state.paragraphsSinceLastCombat,
  });
}
