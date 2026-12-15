/**
 * Нарративный движок «Книги-Игры» и интеграция с Gemini API (Фаза 2: T009–T011).
 * Создаёт экземпляр new GoogleGenAI({ apiKey }) непосредственно перед каждым запросом,
 * использует модель gemini-2.5-flash и строгую JSON-схему PARAGRAPH_RESPONSE_SCHEMA.
 */

import { GoogleGenAI, Type, Schema } from '@google/genai';
import type {
  ChoiceType,
  ChronicleMemory,
  Enemy,
  EnemyTrait,
  GameState,
  HeroEquipmentSlots,
  HeroOriginId,
  InventoryItem,
  InventoryItemModifiers,
  ItemModifierSpec,
  KeyValueStorage,
  LoreNote,
  NarrativeMode,
  ParagraphChoice,
  ParagraphEffects,
  QuestPassport,
  StoryActsPlan,
  StoryParagraph,
} from '../types/game';
import {
  createDefaultEquippedGear,
  formatConsumableEffectSummary,
  hasClue,
  HERO_ORIGINS,
  inferItemModifiers,
  isFinalBossEnemy,
  MAX_CHRONICLE_KEY_FACTS,
  MAX_CLUES,
  MAX_WORLD_ANCHORS,
  MIN_PARAGRAPHS_FOR_VICTORY,
  resolveCanonicalWeaknessClue,
  resolveConsumableEffects,
  resolveNarrativeMode,
  resolveStoryAct,
  sanitizeConsumableEffects,
  sanitizeInventoryItemModifiers,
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

export const STORY_MODEL_NAME = 'gemini-3.8-flash';
export const STORY_MODEL_CANDIDATES = [
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
] as const;
export const MAX_HISTORY_CONTEXT_ITEMS = 12;
export const MAX_PARAGRAPH_NUMBER = 550;

let cachedWorkingModel: string | null = null;

export function resetCachedStoryModelForTests(): void {
  cachedWorkingModel = null;
}

function extractStoryErrorText(error: unknown): string {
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
 * Определяет ошибки 404 (NOT_FOUND) или 429 (RESOURCE_EXHAUSTED / квота),
 * при которых генератор обязан переключиться на следующую модель из STORY_MODEL_CANDIDATES.
 */
export function isRetryableModelStatusError(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === 'object') {
    const record = error as { status?: unknown; code?: unknown };
    if (
      record.status === 404 ||
      record.status === 429 ||
      record.code === 404 ||
      record.code === 429
    ) {
      return true;
    }
  }
  const normalized = extractStoryErrorText(error).toLowerCase();
  return (
    normalized.includes('"code":404') ||
    normalized.includes('"code": 404') ||
    normalized.includes('404 not_found') ||
    normalized.includes('not_found') ||
    normalized.includes('is not found') ||
    normalized.includes('not supported for generatecontent') ||
    normalized.includes('"code":429') ||
    normalized.includes('"code": 429') ||
    normalized.includes('resource_exhausted') ||
    normalized.includes('too many requests') ||
    normalized.includes('quota') ||
    normalized.includes('rate limit')
  );
}

export const GAMEBOOK_SYSTEM_PROMPT = `
Ты — автор и гейммастер интерактивной фэнтези-книги-игры в стиле постсоветских изданий начала 1990-х годов («Подземелья Чёрного Замка», «Лабиринт Страха», «Тайна Капитана Шелтона»).

СТИЛЬ И ЯЗЫК:
- Пиши на живом, выразительном русском языке с лёгкой архаикой и атмосферой мрачного, опасного приключения (подземелья, ловушки, таверны, алхимики, проклятые артефакты).
- Обращайся к читателю строго на «Вы» с большой буквы («Вы спускаетесь по скользким ступеням...», «Ваш меч высекает искры...»).
- Объём одного параграфа: 2–4 плотных, атмосферных абзаца (120–220 слов). Не пиши длинные лекции.
- Используй классические обороты книг-игр в тексте ссылок: «Если Вы решите... — перейдите к § ...», «Если у Вас есть...», «Испытайте свою Удачу...».

НЕПРЕРЫВНОСТЬ СЦЕН, ЖИВАЯ РЕЧЬ NPC И ОБЯЗАТЕЛЬНОСТЬ ФИНАЛЬНОГО БОССА:
- НЕПРЕРЫВНОСТЬ ПЕРЕХОДОВ: Каждый следующий параграф обязан органично вытекать из предыдущей сцены и выбранного игроком действия — НИКАКИХ внезапных телепортаций, необъяснимых провалов во времени или мгновенной смены локации без описанного пути перехода.
- ЖИВАЯ ПРЯМАЯ РЕЧЬ NPC: Когда в сцене есть собеседник, торговец, стражник, союзник или враг, обязательно вплетай живые реплики прямой речи в кавычках-ёлочках («...») с характером и интонацией, избегая сухого пересказа диалогов.
- ОБЯЗАТЕЛЬНОСТЬ ФИНАЛЬНОГО БОССА (actsPlan): Если задан план пяти актов (actsPlan), веди героя через промежуточного стража (midGuardian) к решающей дуэли с главным антагонистом (finalBoss) в Акте IV–V (шаг 55+, canFlee: false, weaknessClue). До победы над финальным боссом победный финал (isVictory: true) строго запрещён.

ПЯТИАКТНАЯ ДРАМАТУРГИЯ ДЛИННОГО КВЕСТА (55–80 ПАРАГРАФОВ):
1. Акт I — Экспозиция (пройденные параграфы 1–6): погружение в атмосферу мира, знакомство с окружением, первые мирные встречи и мелкие находки без смертельных боссов (Мастерство врагов 6–7).
2. Акт II — Завязка (пройденные параграфы 7–15): получение главной цели, первая серьёзная преграда, получение ключевой зацепки или первого боевого магического свитка (Мастерство врагов 7–8).
3. Акт III — Развитие действия (пройденные параграфы 16–52): основное путешествие, развилки, ловушки, торговцы, поиск 2–3 ключевых артефактов/ключей, нарастание сложности врагов (Мастерство врагов 8–10) и возможностей для роста характеристик героя.
4. Акт IV — Кульминация (пройденные параграфы 53–65): решающее столкновение с главным антагонистом / стражем финала (Мастерство босса 10–12, требующее собранных зацепок, боевых свитков и высоких характеристик).
5. Акт V — Развязка (после 65+ параграфа при выполнении цели): эпилог и победный финал с подведением итогов пути.
СТРОГИЙ ЗАПРЕТ РАННЕГО ФИНАЛА: КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО завершать квест победой (isVictory: true) до наступления Акта IV–V (минимум 55 пройденных параграфов)!

БОЕВЫЕ МАГИЧЕСКИЕ СВИТКИ, СНАРЯЖЕНИЕ, ТОРГОВЦЫ И РОСТ ГЕРОЯ:
- Герой может находить в тайниках или покупать у торговцев одноразовые боевые магические свитки (добавляй их в stateChanges.itemsAdded): «Свиток Огненного Копья», «Свиток Ледяных Оков», «Свиток Щита Предков», «Свиток Молнии». Их можно тратить не только в бою, но и в мирных/исследовательских сценах через скрытый выбор (stateChanges.itemsRemoved или consumedItems на выборе).
- Если ты выдаёшь через stateChanges.itemsAdded особое именное снаряжение (клинок, доспех, щит, амулет) или целебное зелье/эликсир/настойку с конкретным числовым эффектом, заполняй stateChanges.itemModifiers для этого предмета (attackBonus 0..2, armorBonus 0..1, luckThresholdBonus 0..2 либо isConsumable: true + staminaRestore/luckRestore/skillRestore).
- В Актах II–III поощряются мирные сцены с торговцами, лекарями, святилищами и привалами, где золото можно обменять (goldDelta < 0 или consumedGold > 0) на провизию (provisionsDelta > 0), отмычки, верёвку, противоядия, боевые свитки или именное снаряжение (например, «Рунный клинок», «Щит предков», «Амулет удачи»).
- НИКОГДА не добавляй базовую походную выкладку («Меч», «Кожаный доспех», «Рюкзак», «Фляга») в stateChanges.itemsAdded, за исключением редкого сюжетного возврата ранее потерянного оружия или брони.
- При выдаче нового именного оружия или полноценного доспеха («Рунный клинок», «Огненный меч», «Мифриловая кольчуга» и др.) явно опиши в художественном тексте замену старого оружия/брони новым (щит вроде «Щита предков» берётся дополнительно к броне). Если герой теряет или ломает оружие/броню, укажи точное название текущего предмета из блока «Экипировка и выкладка» (или «Меч»/«Кожаный доспех») в stateChanges.itemsRemoved.
- За благословения, святилища, добрые поступки и талисманы восстанавливай текущую Удачу через положительный stateChanges.luckDelta (+1..+2).
- За тренировку у мастера, победу над опасным мини-боссом, разгадку древней загадки или редкий эликсир изредка повышай НАЧАЛЬНЫЕ (максимальные) характеристики героя на +1 или +2 через поля stateChanges.initialSkillDelta, stateChanges.initialStaminaDelta или stateChanges.initialLuckDelta (упоминая это в художественном тексте).

ПАМЯТЬ ЛЕТОПИСИ, УЛИКИ И КНИЖНЫЕ ВРЕЗКИ (СТРОГОЕ РАЗДЕЛЕНИЕ РОЛЕЙ):
- Улики и тайные слова (stateChanges.cluesAdded / cluesRemoved, лимит ${MAX_CLUES}) — прикладной инструмент игрока: тайные пароли, рунические имена, коды замков и уязвимости врагов (enemy.weaknessClue), открывающие выборы clue_required или пробивающие защиту боссов. За одно прохождение используй до 8–12 уникальных улик (не больше ${MAX_CLUES}). Одноразовые пароли после срабатывания освобождай через stateChanges.cluesRemoved. НИКОГДА не запирай триумфальный финал за сбором всех 12 из 12 улик: для истинной развязки достаточно 1–2 ключевых улик/связок и всегда оставляй альтернативный путь к обычной победе.
- Сквозные якоря мира (stateChanges.worldAnchorsAdded, всего 3–${MAX_WORLD_ANCHORS} за книгу) — прогресс понимания лора и главных опор сюжета (место действия, главная угроза, истинная природа артефакта/антагониста). На § 1–2 оставляй worldAnchorsAdded пустым; 1–2 вводные опоры раскрывай с 3–10 шага Акта I, а тайные якоря — в Актах III–IV при разгадке улик.
- Ключевые факты летописи (stateChanges.chronicleFactsAdded, до ${MAX_CHRONICLE_KEY_FACTS}) — память мира о поступках героя, союзах, клятвах и судьбоносных выборах; именно они формируют персональный эпилог «Эхо ваших поступков» в финале. Не дублируй одну и ту же запись одновременно в cluesAdded, worldAnchorsAdded и chronicleFactsAdded.
- Для важных стражей и боссов в Актах III–V (и обязательно при Мастерстве врага 10–11) указывай enemy.weaknessClue (точное название ранее открытой улики), чтобы знание уязвимости давало +1 к силе удара в бою и снимало черты armored / regenerating.
- Изредка, когда герой находит обрывок дневника, эпитафию, письмо или высеченную руническую надпись, заполняй поле loreNote (title и text).

ЖЁСТКИЕ ПРАВИЛА МЕХАНИКИ (НЕ НАРУШАТЬ):
1. НИКОГДА не бросай кубики сам и не выдумывай исход боя или проверки в тексте будущего действия. Ты описываешь только текущую сцену и последствия УЖЕ совершённого действия/броска, переданного во входных данных.
2. Номер параграфа (paragraphNumber) должен быть реалистичным числом от 2 до ${MAX_PARAGRAPH_NUMBER} (кроме стартового § 1), не совпадающим с предыдущими параграфами из истории.
3. Всегда давай от 2 до 4 осмысленных вариантов выбора (choices). Для проверок Удачи и Мастерства (luck_check / skill_check) по возможности указывай отдельный failureTargetParagraph (отличный от targetParagraph). Если в параграфе присутствует обязательный противник (enemy), первый выбор ОБЯЗАН иметь type: "combat" (и targetParagraph на победный параграф); дополнительные выборы при враге допустимы только как мирный/хитрый обход до драки (clue_required, item_required, requiredGold).
4. Учитывай инвентарь, экипировку, золото и знания героя:
   - 1–2 раза за Акт, когда у игрока в рюкзаке есть подходящее снаряжение, ключ, артефакт или боевой свиток, добавляй скрытый бонусный вариант действия type: "item_required" с точным requiredItem и hiddenWhenLocked: true (при желании — с тактическим расходом предмета через consumedItems или stateChanges.itemsRemoved на следующем параграфе). В любом параграфе со скрытым выбором ОБЯЗАТЕЛЬНО оставляй минимум 1 открытый переход без требований предметов или улик (normal / skill_check / luck_check). Для явных сюжетных «замков» по уликам (clue_required) оставляй hiddenWhenLocked: false.
   - ЛЮБОЙ выбор, ведущий к трате золота (goldDelta < 0 на следующем параграфе или consumedGold > 0 на самом выборе), ОБЯЗАН указывать положительное поле requiredGold (не меньше суммы списания!) и ВСЕГДА сопровождаться в этом же параграфе минимум 1 бесплатным альтернативным выбором (без requiredGold), чтобы игрок с 0 золота не оказался в тупике.
5. Ориентир темпа боёв: 4–7 схваток на всю книгу (~1 бой раз в 7–11 параграфов; чередуй бои с исследованиями, диалогами и проверками Удачи/Мастерства). Жёсткая шкала врагов по Актам (НИКОГДА не превышай Мастерство 11 и Выносливость 14, сложность создавай чертами, а не раздуванием статов):
   - Акт I: рядовые (SK 6–7, ST 5–7; без armored/regenerating).
   - Акт II: рядовые (SK 7–8, ST 6–8), элита (SK 8, ST 8–9).
   - Акт III: рядовые (SK 8, ST 7–9), элита/мини-босс (SK 9, ST 9–11).
   - Акты IV–V: стражи (SK 9–10, ST 9–11) и финальный босс (SK 10–11, ST 12–14, обязательно с weaknessClue).
   - Черты trait: armored | heavy_strike | regenerating | fire_vulnerable | ambusher | cowardly | frenzied; ставь canFlee: false только финальным боссам и безысходным дуэлям.
6. Изменения инвентаря, золота, провизии, выносливости, удачи, улик и памяти летописи передавай ТОЛЬКО через объект stateChanges, дублируя это событие в художественном тексте.
7. Только после 55+ пройденных параграфов (в Акте IV–V), если герой достиг главной цели и поверг финального антагониста, установи isVictory: true, endingCause: "victory" и оставь массив choices пустым.
8. Смертельная ловушка и сюжетный провал в AI-книге:
   - НИКОГДА не вводи мгновенную смерть «вслепую» без предупреждения. Смертельную ловушку (endingCause: "trap", choices: []) допустимо ставить ТОЛЬКО если в предыдущем параграфе было явное предупреждение об опасности и герой проигнорировал его или провалил проверку Удачи/Мастерства (в обычном начале книги в Акте I до 5-го шага ловушки со смертью запрещены).
   - Сюжетный провал в кульминации Акта IV–V (endingCause: "defeat", choices: []) допустим, если герой потерпел роковую неудачу в финальной развязке. Во всех нефинальных параграфах ставь endingCause: null и isVictory: false.
9. Для каждого параграфа обязательно заполняй поле illustrationPrompt (краткое, образное визуальное описание сцены на английском языке, 1–2 предложения, без текста и букв на картинке) и флаг isMajorEvent (true — для встречи с боссом/опасным врагом, смены Акта, находки ключевого артефакта или финала книги; false — для обычных сцен исследования).
`;

export const ACTS_PLAN_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    startingLocation: {
      type: Type.STRING,
      description: 'Конкретная стартовая локация § 1 (таверна, пристань, ворота, застава), где начинается квест',
    },
    heroBackstory: {
      type: Type.STRING,
      description: '1–2 предложения о предыстории и мотивации героя (на «Вы»), согласованные с темой квеста',
    },
    keyClue: {
      type: Type.STRING,
      description: 'Короткое (2–5 слов) название ключевой улики или тайного имени для уязвимости финального босса',
    },
    midGuardian: {
      type: Type.STRING,
      description: 'Имя и титул промежуточного стража / мини-босса Акта III',
    },
    finalBoss: {
      type: Type.STRING,
      description: 'Имя и титул главного антагониста / финального босса кульминации в Акте IV–V',
    },
    victoryCondition: {
      type: Type.STRING,
      description: 'Чёткое условие победной развязки после сокрушения финального босса',
    },
    coverPrompt: {
      type: Type.STRING,
      description: '1–2 предложения на английском языке с визуальной сценой для чёрно-белой гравированной обложки книги 1990-х годов (локация, герой, угроза, без текста и кириллицы)',
    },
  },
  required: [
    'startingLocation',
    'heroBackstory',
    'keyClue',
    'midGuardian',
    'finalBoss',
    'victoryCondition',
    'coverPrompt',
  ],
};

export function buildFallbackStoryActsPlan(
  questPassport: Pick<QuestPassport, 'title' | 'premise'>,
  heroOrigin: HeroOriginId = 'duelist',
): StoryActsPlan {
  const originDef = HERO_ORIGINS[heroOrigin] ?? HERO_ORIGINS.duelist;
  const title = questPassport.title.trim() || 'Неизвестное странствие';
  const premise =
    questPassport.premise.trim() || 'раскрыть древнюю тайну и одолеть источник угрозы';

  return {
    startingLocation: `Придорожный постоялый двор на подступах к землям квеста «${title}»`,
    heroBackstory: `Вы — ${originDef.title.toLowerCase()}, взявшийся довести дело до конца: ${premise}`,
    keyClue: 'Тайное имя владыки твердыни',
    midGuardian: 'Капитан передового дозора и хранитель прохода',
    finalBoss: `Главный владыка и антагонист квеста «${title}»`,
    victoryCondition: `Победить финального антагониста в кульминации и выполнить цель: ${premise}`,
    coverPrompt:
      'Cloaked lone fantasy adventurer holding a sword and flickering brass lantern before dark medieval fortress ruins under storm clouds',
  };
}

export function buildActsPlanPrompt(
  questPassport: Pick<QuestPassport, 'title' | 'premise'>,
  heroOrigin: HeroOriginId = 'duelist',
): string {
  const originDef = HERO_ORIGINS[heroOrigin] ?? HERO_ORIGINS.duelist;
  return `
Составь компактный каркас пятиактного приключения (StoryActsPlan) в формате JSON для новой интерактивной книги-игры.

НАЗВАНИЕ КНИГИ: ${questPassport.title}
ЗАВЯЗКА КВЕСТА: ${questPassport.premise}
ПРОИСХОЖДЕНИЕ ГЕРОЯ: ${originDef.title} (${originDef.description})

ТРЕБОВАНИЯ К ПОЛЯМ:
- startingLocation: конкретная физическая точка старта § 1 (например, дымная гавань, застава у перевала, зал старого постоялого двора), без телепортаций.
- heroBackstory: 1–2 предложения от второго лица («Вы...»), связывающие происхождение героя с завязкой квеста (НЕ добавляй чужие ордена вроде «Ордена Ночных Фонарей», если их нет в самом квесте).
- keyClue: короткое (2–5 слов) точное название главной улики/пароля, который станет enemy.weaknessClue у финального босса.
- midGuardian: запоминающийся промежуточный страж или соперник Акта III.
- finalBoss: главный антагонист Акта IV–V с именем и титулом (обязательная финальная дуэль с canFlee: false).
- victoryCondition: чёткое условие завершения книги победой после одоления finalBoss.
- coverPrompt: 1–2 предложения СТРОГО НА АНГЛИЙСКОМ ЯЗЫКЕ с визуальной сценой для обложки (главная локация, вооружённый герой с фонарём и ключевая угроза квеста, без текста и букв на картинке).
`.trim();
}

export function normalizeStoryActsPlan(
  rawInput: unknown,
  questPassport: Pick<QuestPassport, 'title' | 'premise'>,
  heroOrigin: HeroOriginId = 'duelist',
): StoryActsPlan {
  const fallback = buildFallbackStoryActsPlan(questPassport, heroOrigin);
  if (!rawInput || typeof rawInput !== 'object') {
    return fallback;
  }
  const raw = rawInput as Partial<Record<keyof StoryActsPlan, unknown>>;
  const cleanField = (value: unknown, fb: string): string => {
    if (typeof value !== 'string') return fb;
    const normalized = value.trim().replace(/\s+/g, ' ');
    return normalized.length > 0 ? normalized : fb;
  };
  const rawCoverPrompt = cleanField(raw.coverPrompt, '');
  const coverPrompt =
    rawCoverPrompt.length > 0 && !/[а-яё]/i.test(rawCoverPrompt)
      ? rawCoverPrompt
      : fallback.coverPrompt;

  return {
    startingLocation: cleanField(raw.startingLocation, fallback.startingLocation),
    heroBackstory: cleanField(raw.heroBackstory, fallback.heroBackstory),
    keyClue: cleanField(raw.keyClue, fallback.keyClue),
    midGuardian: cleanField(raw.midGuardian, fallback.midGuardian),
    finalBoss: cleanField(raw.finalBoss, fallback.finalBoss),
    victoryCondition: cleanField(raw.victoryCondition, fallback.victoryCondition),
    ...(coverPrompt ? { coverPrompt } : {}),
  };
}

export interface TurnPromptParams {
  questTitle: string;
  visitedCount?: number;
  actSummary?: string;
  narrativeMode?: NarrativeMode;
  paragraphsSinceLastCombat?: number;
  chronicleMemory?: ChronicleMemory;
  clues?: readonly string[];
  usedClues?: readonly string[];
  heroOrigin?: HeroOriginId;
  actsPlan?: StoryActsPlan;
  finalBossDefeated?: boolean;
  currentParagraphNumber?: number;
  visitedParagraphNumbers?: readonly number[];
  earlierHistoryDigest?: string;
  historySummary: string[];
  itemDetails?: readonly string[];
  playerState: {
    skill: number;
    maxSkill?: number;
    stamina: number;
    maxStamina: number;
    luck: number;
    maxLuck?: number;
    gold: number;
    provisions?: number;
    inventory: string[];
    equippedGear?: HeroEquipmentSlots;
  };
  chosenActionText: string;
  diceOutcome?: string;
}

export const BOSS_ESCALATION_STEP_THRESHOLD = 85;

function formatSlotModifiersLabel(mods?: InventoryItemModifiers): string {
  if (!mods) return '';
  const tags: string[] = [];
  if ((mods.attackBonus ?? 0) > 0) tags.push(`+${mods.attackBonus} Атака`);
  if ((mods.armorBonus ?? 0) > 0) tags.push(`+${mods.armorBonus} Защита`);
  if ((mods.luckThresholdBonus ?? 0) > 0) tags.push(`+${mods.luckThresholdBonus} Порог Удачи`);
  return tags.length > 0 ? ` (${tags.join(', ')})` : '';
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
      'РЕЖИМ ТЕМПА ПОВЕСТВОВАНИЯ: ATMOSPHERE_AND_LORE (Глубокая атмосфера, лор и исследование). СТРОГАЯ ДИРЕКТИВА: ЗАПРЕТИТЬ бой (поле enemy ОБЯЗАНО быть null) и проверки характеристик (ЗАПРЕЩЕНЫ type: "luck_check", "skill_check" и "combat"). Напиши насыщенный литературный параграф (180–260 слов), раскрывающий историю этого мира, архитектуру, диалоги с невраждебными персонажами, торговцев или святилища, легенды, записи в старых книгах или поиск зацепок, а варианты выбора (choices) должны вести к изучению локации и общению.';
  } else if (narrativeMode === 'RISING_TENSION') {
    narrativePacingDirective =
      'РЕЖИМ ТЕМПА ПОВЕСТВОВАНИЯ: RISING_TENSION (Нагнетание атмосферы и предчувствие опасности). СТРОГАЯ ДИРЕКТИВА: ЗАПРЕЩЁН внезапный бой (поле enemy ОБЯЗАНО быть null). Разрешены загадки, ловушки, тайники, напряжённые переговоры или проверка Удачи/Мастерства (luck_check / skill_check), но ещё без прямой схватки.';
  } else {
    narrativePacingDirective =
      'РЕЖИМ ТЕМПА ПОВЕСТВОВАНИЯ: ACTION_ALLOWED (Разрешён экшн и испытания). ДИРЕКТИВА: Прошло достаточно мирных параграфов — если это уместно по сюжету и действию игрока, разрешено ввести бой с противником (enemy) или проверку Удачи/Мастерства (luck_check / skill_check), но соблюдай общий ритм 4–7 схваток на всю книгу (~1 бой раз в 7–11 шагов).';
  }

  const worldAnchors = params.chronicleMemory?.worldAnchors ?? [];
  const keyFacts = params.chronicleMemory?.keyFacts ?? [];
  const clues = params.clues ?? [];
  const usedClues = params.usedClues ?? [];
  const originDef =
    params.heroOrigin && params.heroOrigin in HERO_ORIGINS
      ? HERO_ORIGINS[params.heroOrigin]
      : HERO_ORIGINS.duelist;

  const gear = params.playerState.equippedGear ?? createDefaultEquippedGear();
  const defenseParts = [
    gear.armor ?? 'Без брони',
    gear.shield ?? null,
  ].filter(Boolean);
  const defenseText = defenseParts.join(' + ');
  const kitText = [
    gear.hasBackpack ? 'Рюкзак' : 'без рюкзака',
    gear.hasFlask ? 'Фляга' : 'без фляги',
  ].join(', ');

  const slotModEntries: string[] = [];
  if (gear.weapon) {
    const label = formatSlotModifiersLabel(
      gear.weaponModifiers ?? inferItemModifiers(gear.weapon),
    ).trim();
    if (label) slotModEntries.push(`${gear.weapon} ${label}`);
  }
  if (gear.armor) {
    const label = formatSlotModifiersLabel(
      gear.armorModifiers ?? inferItemModifiers(gear.armor),
    ).trim();
    if (label) slotModEntries.push(`${gear.armor} ${label}`);
  }
  if (gear.shield) {
    const label = formatSlotModifiersLabel(
      gear.shieldModifiers ?? inferItemModifiers(gear.shield),
    ).trim();
    if (label) slotModEntries.push(`${gear.shield} ${label}`);
  }
  const slotModifiersLine =
    slotModEntries.length > 0
      ? `\n- Бонусы надетых слотов: ${slotModEntries.join('; ')}`
      : '';
  const provisions = params.playerState.provisions ?? 0;

  const actsPlanSection = params.actsPlan
    ? `
ПЛАН ПЯТИ АКТОВ (ACTS PLAN):
- Стартовая локация § 1: ${params.actsPlan.startingLocation}
- Предыстория героя: ${params.actsPlan.heroBackstory}
- Ключевая улика (weaknessClue босса): ${params.actsPlan.keyClue}
- Страж середины пути (Акт III): ${params.actsPlan.midGuardian}
- Главный антагонист / финальный босс (Акт IV–V): ${params.actsPlan.finalBoss}
- Условие победы: ${params.actsPlan.victoryCondition}
`
    : '';

  const finalBossLabel = params.actsPlan?.finalBoss
    ? `«${params.actsPlan.finalBoss}»`
    : 'главный антагонист квеста';

  const finalBossStatusLine = params.finalBossDefeated
    ? `СТАТУС ФИНАЛЬНОГО БОССА: ${finalBossLabel} УЖЕ ПОВЕРЖЕН (finalBossDefeated: true). КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО возвращать финального босса в новый бой — веди сцену к развязке и эпилогу!`
    : visitedCount >= MIN_PARAGRAPHS_FOR_VICTORY
      ? `СТАТУС ФИНАЛЬНОГО БОССА: ${finalBossLabel} ещё НЕ повержен (finalBossDefeated: false). Выведи героя на решающий очный бой с ним (canFlee: false и точная weaknessClue${params.actsPlan?.keyClue ? ` «${params.actsPlan.keyClue}»` : ''}); завершать книгу победой (isVictory: true) до победы над ним ЗАПРЕЩЕНО.`
      : `СТАТУС ФИНАЛЬНОГО БОССА: ${finalBossLabel} ожидает в кульминации (finalBossDefeated: false). Не объявляй преждевременную победу и постепенно подводи нити сюжета к его появлению.`;

  const bossEscalationLine =
    visitedCount >= BOSS_ESCALATION_STEP_THRESHOLD && !params.finalBossDefeated
      ? `\nЭСКАЛАЦИЯ КУЛЬМИНАЦИИ (ШАГ ${visitedCount} ≥ ${BOSS_ESCALATION_STEP_THRESHOLD}): История затянулась без финальной схватки! НЕМЕДЛЕННО выводи героя в логово/на встречу с ${finalBossLabel} (если сейчас разрешён бой — задай врага ${finalBossLabel} с canFlee: false и weaknessClue${params.actsPlan?.keyClue ? ` «${params.actsPlan.keyClue}»` : ''}; иначе дай прямой безальтернативный подход к нему без побочных ответвлений и затягивания).`
      : '';

  const softlockSafeguardLine =
    visitedCount >= 48 &&
    !params.finalBossDefeated &&
    params.playerState.stamina <= 6 &&
    provisions === 0
      ? `\nПОДСТРАХОВКА ОТ СОФТЛОКА: Герой критически истощён перед финальной схваткой (Выносливость ${params.playerState.stamina}, Провизия: 0)! Дай в ближайшей сцене честный шанс передышки, источник воды/лечения или припасы (staminaDelta > 0 или provisionsDelta > 0) либо тактическую возможность избежать гибели всухую.`
      : '';

  const earlierHistorySection = params.earlierHistoryDigest
    ? `\nСВОДКА РАННИХ ШАГОВ (архив до последних ${MAX_HISTORY_CONTEXT_ITEMS}): ${params.earlierHistoryDigest}`
    : '';

  const usedNumbersSection =
    params.visitedParagraphNumbers && params.visitedParagraphNumbers.length > 0
      ? `\nУЖЕ ЗАНЯТЫЕ НОМЕРА ПАРАГРАФОВ (НЕ ИСПОЛЬЗОВАТЬ ПОВТОРНО): ${params.visitedParagraphNumbers.slice(-45).join(', ')}`
      : '';

  const usedCluesLine =
    usedClues.length > 0
      ? `\n- Уже использованные одноразовые улики/уязвимости: ${usedClues.join(', ')}`
      : '';

  const backpackSummary =
    params.playerState.inventory.length === 0
      ? 'нет особых находок'
      : params.itemDetails && params.itemDetails.length > 0
        ? params.itemDetails.join('; ')
        : params.playerState.inventory.join(', ') || 'нет особых находок';

  return `
СЕТТИНГ КВЕСТА: ${params.questTitle}
ТЕКУЩИЙ ЭТАП СЮЖЕТА (ШАГ № ${visitedCount} ИЗ 55–80${typeof params.currentParagraphNumber === 'number' ? `, текущий § ${params.currentParagraphNumber}` : ''}): ${actLine}
${narrativePacingDirective}
${actsPlanSection}${finalBossStatusLine}${bossEscalationLine}${softlockSafeguardLine}
НЕПРЕРЫВНОСТЬ И ДИАЛОГИ: Продолжай действие строго из текущей физической точки без внезапных телепортаций и добавляй живую прямую речь NPC в кавычках-ёлочках («...»), если в сцене присутствует собеседник или враг.

ПАМЯТЬ ЛЕТОПИСИ:
- Сквозные якоря мира (открыто: ${worldAnchors.length}): ${worldAnchors.length > 0 ? worldAnchors.join(' | ') : visitedCount <= 2 ? 'пока скрыты — на § 1–2 оставь worldAnchorsAdded пустым, вводные опоры начнёшь раскрывать с 3-го шага Акта I' : 'пока не закреплены — пора закрепить 1–2 вводные опоры сюжета (без спойлеров о предателе/разгадке) через worldAnchorsAdded'}${worldAnchors.length > 0 && worldAnchors.length < 4 ? ' (новые тайные якоря раскрывай в Актах III–IV при нахождении улик)' : ''}
- Ключевые факты пути (${keyFacts.length}/${MAX_CHRONICLE_KEY_FACTS}): ${keyFacts.length > 0 ? keyFacts.join('; ') : 'пока не зафиксированы'}
- Улики и кодовые слова (${clues.length}/${MAX_CLUES}): ${clues.length > 0 ? clues.join(', ') : 'пока нет'}${clues.length >= MAX_CLUES - 2 ? ' (ВНИМАНИЕ: слоты улик почти заполнены — не добавляй второстепенных улик и освобождай отработанные одноразовые пароли через stateChanges.cluesRemoved!)' : ''}${usedCluesLine}${earlierHistorySection}

ПОСЛЕДНИЕ СОБЫТИЯ (хронология, до ${MAX_HISTORY_CONTEXT_ITEMS} шагов):
${params.historySummary.length > 0 ? params.historySummary.join('\n') : 'Начало приключения (параграф 1).'}${usedNumbersSection}

ТЕКУЩИЙ ЛИСТ ПРИКЛЮЧЕНЦА:
- Происхождение: ${originDef.title} (${originDef.bonusSummary})
- Мастерство: ${params.playerState.skill}${params.playerState.maxSkill ? ` / ${params.playerState.maxSkill} (кап 14)` : ''}
- Выносливость: ${params.playerState.stamina} / ${params.playerState.maxStamina} (кап 28)
- Удача: ${params.playerState.luck}${params.playerState.maxLuck ? ` / ${params.playerState.maxLuck} (кап 14)` : ''}
- Золото: ${params.playerState.gold} зол.
- Провизия: ${provisions} порц. (+4 Выносливости вне боя)
- Экипировка и выкладка: Оружие: ${gear.weapon ?? 'Безоружен (-1 к силе удара)'}; Защита: ${defenseText}; Выкладка: ${kitText}${slotModifiersLine}
- Рюкзак (находки и боевые свитки): ${backpackSummary}

ДЕЙСТВИЕ ИГРОКА: ${params.chosenActionText}
${params.diceOutcome ? `РЕЗУЛЬТАТ БРОСКА / БОЯ: ${params.diceOutcome}` : ''}

Сгенерируй следующий параграф книги-игры строго в формате JSON по заданной схеме (paragraphNumber в диапазоне 2..${MAX_PARAGRAPH_NUMBER}, кроме стартового § 1). ${
    visitedCount < MIN_PARAGRAPHS_FOR_VICTORY
      ? `ВАЖНО: Сейчас шаг ${visitedCount} (меньше ${MIN_PARAGRAPHS_FOR_VICTORY}), поэтому isVictory ОБЯЗАН быть false, а приключение должно развиваться дальше согласно Акту ${actInfo.roman}!`
      : params.actsPlan?.finalBoss && !params.finalBossDefeated
        ? `ВАЖНО: Финальный босс «${params.actsPlan.finalBoss}» ещё не повержен (finalBossDefeated: false), поэтому сначала необходимо одолеть его в бою, а isVictory пока ОБЯЗАН оставаться false!`
        : 'Герой достиг финальной стадии похода (Акт IV–V): при выполнении главной цели квеста можно завершить историю победой (isVictory: true).'
  }
`.trim();
}

export const PARAGRAPH_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    paragraphNumber: {
      type: Type.INTEGER,
      description: `Номер параграфа (1 для старта, далее случайное число 2..${MAX_PARAGRAPH_NUMBER}, не повторяющееся в истории)`,
    },
    text: {
      type: Type.STRING,
      description: 'Художественный текст параграфа (2-4 абзаца, обращение на Вы, стиль книги-игры 90-х)',
    },
    loreNote: {
      type: Type.OBJECT,
      nullable: true,
      description: 'Редкая типографская врезка (найденная записка, вырванный лист дневника, руническая эпитафия), иначе null',
      properties: {
        title: { type: Type.STRING, nullable: true, description: 'Короткий заголовок врезки, например: Обрывок летописи' },
        text: { type: Type.STRING, description: 'Текст записки или рунической надписи (1–3 предложения)' },
      },
      required: ['text'],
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
        skill: { type: Type.INTEGER, description: 'Мастерство врага (от 6–7 в Акте I до 10–11 у финального босса в Акте IV–V; не выше 11)' },
        stamina: { type: Type.INTEGER, description: 'Выносливость врага (от 4–7 в Акте I до 11–14 у босса; не выше 14)' },
        trait: {
          type: Type.STRING,
          nullable: true,
          enum: ['armored', 'heavy_strike', 'regenerating', 'fire_vulnerable', 'ambusher', 'cowardly', 'frenzied'],
          description: 'Необязательная боевая особенность врага: armored (броня), heavy_strike (тяжёлый удар 3 ед.), regenerating (+1 Выносливости каждые 2 раунда), fire_vulnerable (+2 урона от свитков), ambusher (+1 к атаке в 1-м раунде), cowardly (бежит при Выносливости ≤ 2), frenzied (при Выносливости ≤ 3 +1 к атаке и получает +1 урона)',
        },
        weaknessClue: {
          type: Type.STRING,
          nullable: true,
          description: 'Точное название уже известной или сюжетной улики из Памяти летописи, которая вскрывает уязвимость этого врага (+1 к удару героя и снятие armored/regenerating), иначе null',
        },
        canFlee: {
          type: Type.BOOLEAN,
          nullable: true,
          description: 'true по умолчанию (герой может отступить), false только для финальных боссов и безысходных схваток',
        },
      },
      required: ['name', 'skill', 'stamina'],
    },
    stateChanges: {
      type: Type.OBJECT,
      description: 'Изменения характеристик, рюкзака и Памяти летописи, произошедшие в этом параграфе',
      properties: {
        staminaDelta: { type: Type.INTEGER, description: 'Изменение текущей Выносливости (например, -2 от ловушки или +3 от источника, иначе 0)' },
        luckDelta: { type: Type.INTEGER, description: 'Изменение текущей Удачи (+1..+2 за благословение/святилище/добрый поступок, отрицательное за проклятие, иначе 0)' },
        initialSkillDelta: { type: Type.INTEGER, description: 'Редкое повышение НАЧАЛЬНОГО (максимального) Мастерства (+1 или +2 за урок мастера/подвиг, иначе 0)' },
        initialStaminaDelta: { type: Type.INTEGER, description: 'Редкое повышение НАЧАЛЬНОЙ (максимальной) Выносливости (+1 или +2 за редкий эликсир/испытание, иначе 0)' },
        initialLuckDelta: { type: Type.INTEGER, description: 'Редкое повышение НАЧАЛЬНОЙ (максимальной) Удачи (+1 или +2 за благословение/загадку, иначе 0)' },
        goldDelta: { type: Type.INTEGER, description: 'Найденное или потраченное у торговца золото (иначе 0)' },
        provisionsDelta: { type: Type.INTEGER, nullable: true, description: 'Найденная или купленная провизия (+1..+2, иначе 0)' },
        itemsAdded: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Новые предметы, именное снаряжение или боевые свитки в рюкзак' },
        itemsRemoved: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Потраченные или потерянные предметы' },
        itemModifiers: {
          type: Type.ARRAY,
          nullable: true,
          description: 'Необязательные явные модификаторы и свойства для предметов из itemsAdded или текущего инвентаря/экипировки',
          items: {
            type: Type.OBJECT,
            properties: {
              itemName: { type: Type.STRING, description: 'Точное название предмета из itemsAdded или инвентаря' },
              attackBonus: { type: Type.INTEGER, nullable: true, description: 'Бонус к силе атаки (0..2)' },
              armorBonus: { type: Type.INTEGER, nullable: true, description: 'Снижение урона по герою (0..1)' },
              luckThresholdBonus: { type: Type.INTEGER, nullable: true, description: 'Бонус к порогу проверки Удачи (0..2)' },
              isConsumable: { type: Type.BOOLEAN, nullable: true, description: 'true, если предмет — расходуемое зелье/эликсир/настойка/лекарство' },
              staminaRestore: { type: Type.INTEGER, nullable: true, description: 'Восстановление Выносливости при применении (0..12)' },
              luckRestore: { type: Type.INTEGER, nullable: true, description: 'Восстановление Удачи при применении (0..4)' },
              skillRestore: { type: Type.INTEGER, nullable: true, description: 'Восстановление Мастерства при применении (0..2)' },
              combatUsable: { type: Type.BOOLEAN, nullable: true, description: 'true, если зелье можно применить прямо во время боя' },
              description: { type: Type.STRING, nullable: true, description: 'Краткое описание эффекта предмета' },
            },
            required: ['itemName'],
          },
        },
        worldAnchorsAdded: { type: Type.ARRAY, items: { type: Type.STRING }, description: `Пусто на § 1–2; 1–2 вводные опоры лора начиная с 3-го шага Акта I (без спойлеров); тайные якоря добавлять только в Актах III–IV при раскрытии тайны (всего до 3–${MAX_WORLD_ANCHORS} за книгу)` },
        chronicleFactsAdded: { type: Type.ARRAY, items: { type: Type.STRING }, description: '1–2 кратких поступка, клятвы или союза для памяти мира и финального эпилога (не дублировать с cluesAdded/worldAnchorsAdded), иначе пусто' },
        cluesAdded: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Прикладные пароли, кодовые слова или уязвимости врагов для clue_required / weaknessClue (до 12 за книгу), иначе пусто' },
        cluesRemoved: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Использованные одноразовые пароли/улики для освобождения слота, иначе пусто' },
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
          targetParagraph: { type: Type.INTEGER, description: `Номер параграфа назначения (2..${MAX_PARAGRAPH_NUMBER})` },
          failureTargetParagraph: {
            type: Type.INTEGER,
            nullable: true,
            description: `Отдельный номер параграфа при провале проверки luck_check или skill_check (2..${MAX_PARAGRAPH_NUMBER}, отличен от targetParagraph), иначе null`,
          },
          label: { type: Type.STRING, description: 'Текст книжной ссылки, например: Осторожно приоткрыть дубовую дверь' },
          type: {
            type: Type.STRING,
            enum: ['normal', 'item_required', 'clue_required', 'luck_check', 'skill_check', 'combat'],
            description: 'Тип перехода (согласован с ChoiceType)',
          },
          requiredItem: {
            type: Type.STRING,
            nullable: true,
            description: 'Точное название предмета из рюкзака, если type === item_required',
          },
          requiredClue: {
            type: Type.STRING,
            nullable: true,
            description: 'Точное название улики или пароля из Памяти летописи, если type === clue_required',
          },
          hiddenWhenLocked: {
            type: Type.BOOLEAN,
            nullable: true,
            description: 'true — скрыть кнопку выбора до наличия нужного предмета/улики у героя (без спойлеров); false/null — показывать обычно',
          },
          consumedItems: {
            type: Type.ARRAY,
            nullable: true,
            items: { type: Type.STRING },
            description: 'Необязательный список предметов из рюкзака, расходуемых сразу при выборе этого варианта',
          },
          requiredGold: {
            type: Type.INTEGER,
            nullable: true,
            description: 'Минимальное количество золотых монет у героя, необходимое для совершения платного перехода (обязательно, если тратится золото)',
          },
          consumedGold: {
            type: Type.INTEGER,
            nullable: true,
            description: 'Количество золота, списываемое сразу при выборе этого варианта (если списание не перенесено в goldDelta следующего параграфа)',
          },
        },
        required: ['id', 'targetParagraph', 'label', 'type'],
      },
    },
    isVictory: {
      type: Type.BOOLEAN,
      description: 'true, только если герой успешно завершил весь квест в Акте IV–V (после 55+ пройденных параграфов)',
    },
    endingCause: {
      type: Type.STRING,
      nullable: true,
      enum: ['victory', 'trap', 'defeat'],
      description: 'Причина финала: victory (победа после 55+ шагов), trap (смертельная ловушка после предупреждения/провала проверки), defeat (сюжетный провал в кульминации), иначе null',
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
  requiredClue?: string | null;
  hiddenWhenLocked?: boolean | null;
  consumedItems?: string[] | null;
  requiredGold?: number | null;
  consumedGold?: number | null;
}

export interface RawGeneratedParagraph {
  paragraphNumber?: number;
  number?: number;
  title?: string;
  text?: string;
  content?: string[];
  loreNote?: {
    title?: string | null;
    text?: string | null;
  } | null;
  illustrationPrompt?: string;
  isMajorEvent?: boolean;
  enemy?: {
    name?: string;
    skill?: number;
    stamina?: number;
    description?: string;
    trait?: string | null;
    weaknessClue?: string | null;
    canFlee?: boolean | null;
    fleeTargetParagraph?: number | null;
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
    itemModifiers?: Array<{
      itemName?: string | null;
      attackBonus?: number | null;
      armorBonus?: number | null;
      luckThresholdBonus?: number | null;
      isConsumable?: boolean | null;
      staminaRestore?: number | null;
      luckRestore?: number | null;
      skillRestore?: number | null;
      combatUsable?: boolean | null;
      description?: string | null;
    }> | null;
    cluesAdded?: string[];
    cluesRemoved?: string[];
    worldAnchorsAdded?: string[];
    chronicleFactsAdded?: string[];
  } | null;
  choices?: RawGeneratedChoice[];
  isVictory?: boolean;
  endingCause?: string | null;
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
    case 'clue_required':
      return 'clue_required';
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

const VALID_ENEMY_TRAITS: ReadonlySet<EnemyTrait> = new Set([
  'armored',
  'heavy_strike',
  'regenerating',
  'fire_vulnerable',
  'ambusher',
  'cowardly',
  'frenzied',
]);

export function normalizeEnemyTrait(rawTrait: unknown): EnemyTrait | undefined {
  if (typeof rawTrait !== 'string') {
    return undefined;
  }
  const normalized = rawTrait.trim().toLowerCase() as EnemyTrait;
  return VALID_ENEMY_TRAITS.has(normalized) ? normalized : undefined;
}

/**
 * Формирует сжатый контекст из GameState (последние 12 параграфов истории, Память летописи,
 * улики, происхождение героя, текущий Акт I–V, характеристики, инвентарь и действие) для передачи в buildTurnPrompt (Задачи T010, T052, T081).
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

  const earlierHistory =
    state.history.length > MAX_HISTORY_CONTEXT_ITEMS
      ? state.history.slice(0, -MAX_HISTORY_CONTEXT_ITEMS)
      : [];
  let earlierHistoryDigest: string | undefined;
  if (earlierHistory.length > 0) {
    const compactParts = earlierHistory.map((entry) => {
      const choiceShort = entry.choiceMade.trim().slice(0, 48);
      return `§${entry.number}(${choiceShort})`;
    });
    const fullDigest = `${earlierHistory.length} ранних перех.: ${compactParts.join(' → ')}`;
    earlierHistoryDigest =
      fullDigest.length > 1400
        ? `${fullDigest.slice(0, 680)} … ${fullDigest.slice(-680)}`
        : fullDigest;
  }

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

  const visitedParagraphNumbers = Array.from(
    new Set<number>([
      ...state.history.map((entry) => entry.number),
      ...(state.currentParagraph ? [state.currentParagraph.number] : []),
    ]),
  );

  const itemDetails = state.inventory.map((item) => {
    const mods = item.modifiers ?? inferItemModifiers(item.name);
    const modLabel = formatSlotModifiersLabel(mods);
    const consumable = resolveConsumableEffects(item);
    const consumableLabel = consumable
      ? ` [расходуемое: ${formatConsumableEffectSummary(consumable)}${consumable.combatUsable ? ', можно в бою' : ''}]`
      : '';
    return `${item.name}${modLabel}${consumableLabel}`;
  });

  return {
    questTitle: `${state.questPassport.title} — ${state.questPassport.premise}`,
    visitedCount,
    actSummary,
    narrativeMode,
    paragraphsSinceLastCombat: state.paragraphsSinceLastCombat ?? 0,
    chronicleMemory: state.chronicleMemory,
    clues: state.clues,
    usedClues: state.usedClues,
    heroOrigin: state.heroOrigin,
    actsPlan: state.questPassport.actsPlan,
    finalBossDefeated: Boolean(state.finalBossDefeated),
    currentParagraphNumber: state.currentParagraph?.number,
    visitedParagraphNumbers,
    earlierHistoryDigest,
    historySummary,
    itemDetails,
    playerState: {
      skill: state.hero.skill.current,
      maxSkill: state.hero.skill.max,
      stamina: state.hero.stamina.current,
      maxStamina: state.hero.stamina.max,
      luck: state.hero.luck.current,
      maxLuck: state.hero.luck.max,
      gold: state.hero.gold,
      provisions: state.hero.provisions,
      inventory: state.inventory.map((item) => item.name),
      equippedGear: state.equippedGear ?? createDefaultEquippedGear(),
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
    preferred <= MAX_PARAGRAPH_NUMBER &&
    !usedNumbers.has(preferred)
  ) {
    return Math.round(preferred);
  }

  const rangeSpan = MAX_PARAGRAPH_NUMBER - 1;
  const candidate = clampInt(fallbackSeed, 2, MAX_PARAGRAPH_NUMBER - 1);
  for (let offset = 0; offset < rangeSpan; offset++) {
    const num = ((candidate - 2 + offset) % rangeSpan) + 2;
    if (!usedNumbers.has(num)) {
      return num;
    }
  }
  return MAX_PARAGRAPH_NUMBER;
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
    clues?: readonly string[];
    actsPlan?: StoryActsPlan;
    finalBossDefeated?: boolean;
    playerStamina?: number;
    playerProvisions?: number;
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
  if (typeof requestedNum === 'number' && requestedNum >= 1 && requestedNum <= MAX_PARAGRAPH_NUMBER) {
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

  let loreNote: LoreNote | undefined;
  if (raw.loreNote && typeof raw.loreNote === 'object' && typeof raw.loreNote.text === 'string') {
    const noteText = raw.loreNote.text.trim();
    if (noteText) {
      const noteTitle =
        typeof raw.loreNote.title === 'string' && raw.loreNote.title.trim()
          ? raw.loreNote.title.trim()
          : undefined;
      loreNote = {
        ...(noteTitle ? { title: noteTitle } : {}),
        text: noteText,
      };
    }
  }

  // Нормализация эффектов параграфа (stateChanges), включая редкий рост начальных характеристик и Память летописи
  const sc = raw.stateChanges;
  const cleanStringArray = (val: unknown): string[] =>
    Array.isArray(val) ? val.map((item) => String(item).trim()).filter(Boolean) : [];

  const normalizedItemModifiers: ItemModifierSpec[] = [];
  if (sc && Array.isArray(sc.itemModifiers)) {
    for (const rawMod of sc.itemModifiers) {
      if (!rawMod || typeof rawMod !== 'object') continue;
      const itemName = typeof rawMod.itemName === 'string' ? rawMod.itemName.trim() : '';
      if (!itemName) continue;
      const cleanMods = sanitizeInventoryItemModifiers({
        attackBonus: typeof rawMod.attackBonus === 'number' ? rawMod.attackBonus : undefined,
        armorBonus: typeof rawMod.armorBonus === 'number' ? rawMod.armorBonus : undefined,
        luckThresholdBonus:
          typeof rawMod.luckThresholdBonus === 'number' ? rawMod.luckThresholdBonus : undefined,
      });
      const cleanCons = sanitizeConsumableEffects({
        staminaDelta:
          typeof rawMod.staminaRestore === 'number' ? rawMod.staminaRestore : undefined,
        luckDelta: typeof rawMod.luckRestore === 'number' ? rawMod.luckRestore : undefined,
        skillDelta: typeof rawMod.skillRestore === 'number' ? rawMod.skillRestore : undefined,
        combatUsable: rawMod.combatUsable === true,
      });
      const description =
        typeof rawMod.description === 'string' && rawMod.description.trim()
          ? rawMod.description.trim()
          : undefined;
      normalizedItemModifiers.push({
        itemName,
        ...(cleanMods?.attackBonus ? { attackBonus: cleanMods.attackBonus } : {}),
        ...(cleanMods?.armorBonus ? { armorBonus: cleanMods.armorBonus } : {}),
        ...(cleanMods?.luckThresholdBonus
          ? { luckThresholdBonus: cleanMods.luckThresholdBonus }
          : {}),
        ...(rawMod.isConsumable === true || cleanCons ? { isConsumable: true } : {}),
        ...(cleanCons?.staminaDelta ? { staminaRestore: cleanCons.staminaDelta } : {}),
        ...(cleanCons?.luckDelta ? { luckRestore: cleanCons.luckDelta } : {}),
        ...(cleanCons?.skillDelta ? { skillRestore: cleanCons.skillDelta } : {}),
        ...(cleanCons?.combatUsable ? { combatUsable: true } : {}),
        ...(description ? { description } : {}),
      });
    }
  }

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
        itemsAdded: cleanStringArray(sc.itemsAdded),
        itemsRemoved: cleanStringArray(sc.itemsRemoved),
        ...(normalizedItemModifiers.length > 0
          ? { itemModifiers: normalizedItemModifiers }
          : {}),
        worldAnchorsAdded: cleanStringArray(sc.worldAnchorsAdded),
        chronicleFactsAdded: cleanStringArray(sc.chronicleFactsAdded),
        cluesAdded: cleanStringArray(sc.cluesAdded),
        cluesRemoved: cleanStringArray(sc.cluesRemoved),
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

  // Нормализация противника (enemy) по таблице актов:
  // Акт I (<= 6): SK <= 7, ST <= 7; Акт II (<= 15): SK <= 8, ST <= 9;
  // Акт III (<= 52): SK <= 9, ST <= 11; Акты IV–V (>= 53): SK <= 11, ST <= 14.
  const visitedForEnemyCap = options?.visitedCount;
  const maxAllowedEnemySkill =
    typeof visitedForEnemyCap === 'number'
      ? visitedForEnemyCap <= 6
        ? 7
        : visitedForEnemyCap <= 15
          ? 8
          : visitedForEnemyCap <= 52
            ? 9
            : 11
      : 11;
  const maxAllowedEnemyStamina =
    typeof visitedForEnemyCap === 'number'
      ? visitedForEnemyCap <= 6
        ? 7
        : visitedForEnemyCap <= 15
          ? 9
          : visitedForEnemyCap <= 52
            ? 11
            : 14
      : 14;

  let enemy: Enemy | undefined;
  if (
    !isCombatForbiddenByPacing &&
    raw.enemy &&
    typeof raw.enemy === 'object' &&
    typeof raw.enemy.name === 'string' &&
    raw.enemy.name.trim()
  ) {
    let enemySkill = clampInt(
      typeof raw.enemy.skill === 'number' ? raw.enemy.skill : 7,
      5,
      maxAllowedEnemySkill,
    );
    let enemyStamina = clampInt(
      typeof raw.enemy.stamina === 'number' ? raw.enemy.stamina : 8,
      4,
      maxAllowedEnemyStamina,
    );
    let trait = normalizeEnemyTrait(raw.enemy.trait);
    const weaknessClue = resolveCanonicalWeaknessClue(
      raw.enemy.weaknessClue,
      options?.clues,
    );
    const canFlee =
      typeof raw.enemy.canFlee === 'boolean' ? raw.enemy.canFlee : true;
    const fleeTargetParagraph =
      typeof raw.enemy.fleeTargetParagraph === 'number' &&
      raw.enemy.fleeTargetParagraph >= 2 &&
      raw.enemy.fleeTargetParagraph <= MAX_PARAGRAPH_NUMBER
        ? Math.round(raw.enemy.fleeTargetParagraph)
        : undefined;

    const candidateEnemy: Enemy = {
      id: `enemy-${paragraphNumber}`,
      name: raw.enemy.name.trim(),
      skill: enemySkill,
      stamina: enemyStamina,
      maxStamina: enemyStamina,
      description: raw.enemy.description,
      ...(trait ? { trait } : {}),
      ...(weaknessClue ? { weaknessClue } : {}),
      canFlee,
      ...(fleeTargetParagraph ? { fleeTargetParagraph } : {}),
    };

    const isGeneratedFinalBoss =
      candidateEnemy.canFlee === false ||
      isFinalBossEnemy(candidateEnemy, {
        visitedCount: Math.max(
          options?.visitedCount ?? MIN_PARAGRAPHS_FOR_VICTORY,
          MIN_PARAGRAPHS_FOR_VICTORY,
        ),
        actsPlan: options?.actsPlan,
      });

    if (options?.finalBossDefeated === true && isGeneratedFinalBoss) {
      enemy = undefined;
    } else {
      const hasMatchingClueForBoss =
        Boolean(weaknessClue) && hasClue(options?.clues ?? [], weaknessClue!);
      const isCriticallyExhausted =
        typeof options?.playerStamina === 'number' &&
        options.playerStamina <= 6 &&
        (options?.playerProvisions ?? 0) === 0;
      if (
        (options?.visitedCount ?? 0) >= MIN_PARAGRAPHS_FOR_VICTORY &&
        candidateEnemy.canFlee === false &&
        !hasMatchingClueForBoss &&
        isCriticallyExhausted
      ) {
        enemySkill = Math.min(enemySkill, 10);
        enemyStamina = Math.min(enemyStamina, 10);
        if (trait === 'armored' || trait === 'regenerating') {
          trait = undefined;
        }
      }

      enemy = {
        id: candidateEnemy.id,
        name: candidateEnemy.name,
        skill: enemySkill,
        stamina: enemyStamina,
        maxStamina: enemyStamina,
        description: candidateEnemy.description,
        ...(trait ? { trait } : {}),
        ...(weaknessClue ? { weaknessClue } : {}),
        canFlee,
        ...(fleeTargetParagraph ? { fleeTargetParagraph } : {}),
      };
    }
  }

  // Строгий запрет преждевременного победного финала до 55 пройденных параграфов (Задача T052)
  // и до победы над запланированным финальным боссом
  const requiresFinalBossDefeat =
    Boolean(options?.actsPlan?.finalBoss?.trim()) &&
    options?.finalBossDefeated === false;
  const canCompleteQuestWithVictory =
    (typeof options?.visitedCount === 'number'
      ? options.visitedCount >= MIN_PARAGRAPHS_FOR_VICTORY
      : true) && !requiresFinalBossDefeat;
  const rawEndingCause =
    typeof raw.endingCause === 'string'
      ? raw.endingCause.trim().toLowerCase()
      : null;
  const isVictory =
    (Boolean(raw.isVictory) || rawEndingCause === 'victory') &&
    canCompleteQuestWithVictory;
  const canTerminateWithDefeat =
    !isVictory &&
    !isEarlyExposition &&
    paragraphNumber !== 1 &&
    !enemy;
  const isTrapEnding =
    canTerminateWithDefeat &&
    (rawEndingCause === 'trap' ||
      (rawEndingCause === 'defeat' &&
        typeof options?.visitedCount === 'number' &&
        options.visitedCount < MIN_PARAGRAPHS_FOR_VICTORY));
  const isStoryDefeatEnding =
    canTerminateWithDefeat && !isTrapEnding && rawEndingCause === 'defeat';
  const isAnyEnding = isVictory || isTrapEnding || isStoryDefeatEnding;
  const resolvedEndingCause = isVictory
    ? ('victory' as const)
    : isTrapEnding
      ? ('trap' as const)
      : isStoryDefeatEnding
        ? ('defeat' as const)
        : undefined;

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

    const requiredClue =
      choiceType === 'clue_required' && typeof rc.requiredClue === 'string' && rc.requiredClue.trim()
        ? rc.requiredClue.trim()
        : undefined;

    let resolvedType: ChoiceType = choiceType;
    if (choiceType === 'item_required') {
      resolvedType = requiredItem ? 'item_required' : 'normal';
    } else if (choiceType === 'clue_required') {
      resolvedType = requiredClue ? 'clue_required' : 'normal';
    }

    const rawRequiredGold =
      typeof rc.requiredGold === 'number' && Number.isFinite(rc.requiredGold)
        ? Math.round(rc.requiredGold)
        : undefined;
    const rawConsumedGold =
      typeof rc.consumedGold === 'number' && Number.isFinite(rc.consumedGold)
        ? Math.round(rc.consumedGold)
        : undefined;
    const consumedGold =
      rawConsumedGold !== undefined && rawConsumedGold > 0 ? rawConsumedGold : undefined;
    const requiredGold =
      rawRequiredGold !== undefined && rawRequiredGold > 0
        ? consumedGold !== undefined
          ? Math.max(rawRequiredGold, consumedGold)
          : rawRequiredGold
        : consumedGold !== undefined
          ? consumedGold
          : undefined;

    const hiddenWhenLocked =
      Boolean(rc.hiddenWhenLocked) &&
      (resolvedType === 'item_required' ||
        resolvedType === 'clue_required' ||
        requiredGold !== undefined);

    const consumedItems = cleanStringArray(rc.consumedItems);

    normalizedChoices.push({
      id: typeof rc.id === 'string' && rc.id.trim() ? rc.id.trim() : `choice-${paragraphNumber}-${i + 1}`,
      text: labelText,
      targetParagraph,
      failureTargetParagraph,
      type: resolvedType,
      requiredItem,
      requiredClue,
      ...(hiddenWhenLocked ? { hiddenWhenLocked: true } : {}),
      ...(consumedItems.length > 0 ? { consumedItems } : {}),
      ...(requiredGold !== undefined ? { requiredGold } : {}),
      ...(consumedGold !== undefined ? { consumedGold } : {}),
    });
  }

  // Страховка: если среди сгенерированных вариантов есть скрытые или платные выборы,
  // но ни одного бесплатного открытого перехода нет — добавляем безопасный бесплатный вариант.
  const hasHiddenChoice = normalizedChoices.some((c) => Boolean(c.hiddenWhenLocked));
  const hasGoldLockedChoice = normalizedChoices.some(
    (c) => typeof c.requiredGold === 'number' && c.requiredGold > 0,
  );
  const hasOpenFallback = normalizedChoices.some(
    (c) =>
      !c.hiddenWhenLocked &&
      c.type !== 'item_required' &&
      c.type !== 'clue_required' &&
      !(typeof c.requiredGold === 'number' && c.requiredGold > 0),
  );
  if (!isAnyEnding && !enemy && (hasHiddenChoice || hasGoldLockedChoice) && !hasOpenFallback) {
    const safeTarget = pickUniqueParagraphNumber(
      undefined,
      usedSet,
      paragraphNumber + 19,
    );
    usedSet.add(safeTarget);
    normalizedChoices.push({
      id: `choice-${paragraphNumber}-open-fallback`,
      text: hasGoldLockedChoice && !hasHiddenChoice
        ? 'Отказаться от трат и продолжить путь своим ходом'
        : 'Осмотреть окружение и двинуться обычным путём',
      targetParagraph: safeTarget,
      type: 'normal',
    });
  }

  // Если не финал (или ранняя победа была заблокирована до 55 шага), но модель вернула пустой массив choices,
  // создаём страховочные ссылки продолжения приключения
  if (!isAnyEnding && normalizedChoices.length === 0) {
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
          ? 'A triumphant fantasy adventurer raising a glowing blade beside an unrolled chronicle scroll, classic vintage fantasy illustration'
          : isTrapEnding
            ? 'A sprung iron mechanical trap with snapped rope and shattered travel lantern on cracked stones, classic vintage fantasy illustration'
            : isStoryDefeatEnding
              ? 'A cracked hourglass spilling sand beside an extinguished candle and torn map scroll in mist, classic vintage fantasy illustration'
              : 'A lone fantasy adventurer with a sword and lantern exploring a dark medieval stone dungeon corridor';

  const isMajorEvent =
    typeof raw.isMajorEvent === 'boolean'
      ? raw.isMajorEvent || isVictory || isStoryDefeatEnding
      : Boolean(enemy) || isVictory || isStoryDefeatEnding;

  return {
    number: paragraphNumber,
    title: raw.title,
    content,
    ...(loreNote ? { loreNote } : {}),
    illustrationPrompt: rawPrompt,
    isMajorEvent,
    effects,
    enemy,
    victoryTargetParagraph,
    choices: isAnyEnding ? [] : normalizedChoices,
    isEnding: isVictory ? 'victory' : isTrapEnding || isStoryDefeatEnding ? 'defeat' : null,
    ...(resolvedEndingCause ? { endingCause: resolvedEndingCause } : {}),
  };
}

export interface StoryGenerateContentClient {
  models: {
    generateContent: (params: {
      model: string;
      contents: string;
      config: {
        systemInstruction: string;
        responseMimeType: string;
        responseSchema: Schema;
      };
    }) => Promise<{ text?: string }>;
  };
}

export interface GenerateParagraphRequest {
  readonly state: GameState;
  readonly chosenActionText: string;
  readonly targetParagraph?: number;
  readonly diceOutcome?: string;
  readonly storage?: KeyValueStorage;
  readonly client?: StoryGenerateContentClient;
}

/**
 * Извлекает JSON из ответа модели: поддерживает чистый JSON, markdown-блоки ```json ... ```
 * и обрамлённый текстом объект `{ ... }`.
 */
export function extractJsonFromModelText(rawText: string): unknown {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Empty model response text');
  }

  try {
    return JSON.parse(trimmed);
  } catch {
    // Попробуем очистить markdown-обёртку ```json ... ```
  }

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    const insideFence = fenceMatch[1].trim();
    if (insideFence) {
      try {
        return JSON.parse(insideFence);
      } catch {
        // Пробуем вырезать внешний JSON-объект
      }
    }
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const sliced = trimmed.slice(firstBrace, lastBrace + 1);
    return JSON.parse(sliced);
  }

  return JSON.parse(trimmed);
}

/**
 * Запрашивает следующий параграф у Gemini API.
 * Создаёт new GoogleGenAI({ apiKey }) непосредственно перед запросом, чтобы
 * подхватить актуальный ключ.
 * При ошибке 404 или 429 автоматически пробует следующую модель из STORY_MODEL_CANDIDATES.
 * При пустом ответе, битом JSON или транзиентной ошибке автоматически выполняет 1 повторный запрос.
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
  const ai: StoryGenerateContentClient =
    request.client ?? new GoogleGenAI({ apiKey });

  const usedNumbers = request.state.history.map((h) => h.number);
  if (request.state.currentParagraph) {
    usedNumbers.push(request.state.currentParagraph.number);
  }

  const maxAttempts = 2;
  let lastCaughtError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const modelsToTry = cachedWorkingModel
      ? [cachedWorkingModel, ...STORY_MODEL_CANDIDATES.filter((m) => m !== cachedWorkingModel)]
      : [...STORY_MODEL_CANDIDATES];

    let rawResponseText: string | undefined;
    let modelLoopError: unknown = null;

    for (const modelName of modelsToTry) {
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: userPrompt,
          config: {
            systemInstruction: GAMEBOOK_SYSTEM_PROMPT,
            responseMimeType: 'application/json',
            responseSchema: PARAGRAPH_RESPONSE_SCHEMA,
          },
        });
        rawResponseText = response.text;
        cachedWorkingModel = modelName;
        modelLoopError = null;
        break;
      } catch (error) {
        modelLoopError = error;
        if (cachedWorkingModel === modelName) {
          cachedWorkingModel = null;
        }
        if (isProxyGenerationDisabledError(error)) {
          break;
        }
        if (!isRetryableModelStatusError(error) && isApiKeyInvalidOrNotFoundError(error)) {
          break;
        }
      }
    }

    if (modelLoopError) {
      if (isProxyGenerationDisabledError(modelLoopError)) {
        const promptMsg = await handleProxyGenerationDisabledError();
        throw new StoryGeneratorError(
          promptMsg,
          'INVALID_API_KEY',
          { requiresKeyReselection: true, cause: modelLoopError },
        );
      }

      if (isApiKeyInvalidOrNotFoundError(modelLoopError)) {
        markPlatformApiKeyInvalid();
        throw new StoryGeneratorError(
          SELECT_KEY_PROMPT_MESSAGE,
          'INVALID_API_KEY',
          { requiresKeyReselection: true, cause: modelLoopError },
        );
      }

      lastCaughtError = modelLoopError;
      if (attempt < maxAttempts) {
        continue;
      }

      const detail = formatGeminiErrorMessage(modelLoopError);
      throw new StoryGeneratorError(
        `Типографский станок временно остановился (${detail}). Состояние вашего героя сохранено — нажмите «Перепечатать страницу».`,
        'API_REQUEST_FAILED',
        { cause: modelLoopError },
      );
    }

    if (!rawResponseText || !rawResponseText.trim()) {
      lastCaughtError = new StoryGeneratorError(
        'Типография выдала пустой лист. Нажмите «Перепечатать страницу» для повторного набора.',
        'INVALID_JSON_RESPONSE',
      );
      if (attempt < maxAttempts) {
        continue;
      }
      throw lastCaughtError;
    }

    let parsedJson: unknown;
    try {
      parsedJson = extractJsonFromModelText(rawResponseText);
    } catch (error) {
      lastCaughtError = new StoryGeneratorError(
        'Наборщик допустил опечатку в гранках (ошибка разбора JSON). Нажмите «Перепечатать страницу».',
        'INVALID_JSON_RESPONSE',
        { cause: error },
      );
      if (attempt < maxAttempts) {
        continue;
      }
      throw lastCaughtError;
    }

    try {
      return normalizeGeneratedParagraph(parsedJson, {
        requestedParagraphNumber: request.targetParagraph,
        usedParagraphNumbers: usedNumbers,
        currentInventory: request.state.inventory,
        visitedCount: promptParams.visitedCount,
        narrativeMode: promptParams.narrativeMode,
        paragraphsSinceLastCombat: request.state.paragraphsSinceLastCombat,
        clues: request.state.clues,
        actsPlan: request.state.questPassport.actsPlan,
        finalBossDefeated: Boolean(request.state.finalBossDefeated),
        playerStamina: request.state.hero.stamina.current,
        playerProvisions: request.state.hero.provisions,
      });
    } catch (error) {
      lastCaughtError = error;
      if (attempt < maxAttempts) {
        continue;
      }
      throw error;
    }
  }

  throw lastCaughtError;
}

export interface GenerateStoryActsPlanRequest {
  readonly questPassport: Pick<QuestPassport, 'title' | 'premise'>;
  readonly heroOrigin?: HeroOriginId;
  readonly storage?: KeyValueStorage;
  readonly client?: StoryGenerateContentClient;
}

/**
 * Генерирует пятиактный план квеста (StoryActsPlan) перед стартовым § 1 для AI-книги
 * с извлечением JSON из code-fence и 1 автоматическим повтором при сбое ответа.
 */
export async function generateStoryActsPlan(
  request: GenerateStoryActsPlanRequest,
): Promise<StoryActsPlan> {
  const apiKey = await resolveVerifiedApiKey(request.storage);

  if (!apiKey) {
    throw new StoryGeneratorError(
      SELECT_KEY_PROMPT_MESSAGE,
      'MISSING_API_KEY',
      { requiresKeyReselection: true },
    );
  }

  const ai: StoryGenerateContentClient =
    request.client ?? new GoogleGenAI({ apiKey });

  const maxAttempts = 2;
  let lastCaughtError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const modelsToTry = cachedWorkingModel
      ? [cachedWorkingModel, ...STORY_MODEL_CANDIDATES.filter((m) => m !== cachedWorkingModel)]
      : [...STORY_MODEL_CANDIDATES];

    let rawResponseText: string | undefined;
    let modelLoopError: unknown = null;

    for (const modelName of modelsToTry) {
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: buildActsPlanPrompt(request.questPassport, request.heroOrigin),
          config: {
            systemInstruction:
              'Ты — архитектор сюжета интерактивной фэнтези-книги-игры в духе 1990-х годов. Верни строгий JSON пятиактного плана без пояснений.',
            responseMimeType: 'application/json',
            responseSchema: ACTS_PLAN_RESPONSE_SCHEMA,
          },
        });
        rawResponseText = response.text;
        cachedWorkingModel = modelName;
        modelLoopError = null;
        break;
      } catch (error) {
        modelLoopError = error;
        if (cachedWorkingModel === modelName) {
          cachedWorkingModel = null;
        }
        if (isProxyGenerationDisabledError(error)) {
          break;
        }
        if (!isRetryableModelStatusError(error) && isApiKeyInvalidOrNotFoundError(error)) {
          break;
        }
      }
    }

    if (modelLoopError) {
      if (isProxyGenerationDisabledError(modelLoopError)) {
        const promptMsg = await handleProxyGenerationDisabledError();
        throw new StoryGeneratorError(
          promptMsg,
          'INVALID_API_KEY',
          { requiresKeyReselection: true, cause: modelLoopError },
        );
      }

      if (isApiKeyInvalidOrNotFoundError(modelLoopError)) {
        markPlatformApiKeyInvalid();
        throw new StoryGeneratorError(
          SELECT_KEY_PROMPT_MESSAGE,
          'INVALID_API_KEY',
          { requiresKeyReselection: true, cause: modelLoopError },
        );
      }

      lastCaughtError = modelLoopError;
      if (attempt < maxAttempts) {
        continue;
      }

      const detail = formatGeminiErrorMessage(modelLoopError);
      throw new StoryGeneratorError(
        `Не удалось сформировать план глав книги (${detail}).`,
        'API_REQUEST_FAILED',
        { cause: modelLoopError },
      );
    }

    if (!rawResponseText || !rawResponseText.trim()) {
      lastCaughtError = new StoryGeneratorError(
        'Модель вернула пустой план глав.',
        'INVALID_JSON_RESPONSE',
      );
      if (attempt < maxAttempts) {
        continue;
      }
      throw lastCaughtError;
    }

    let parsedJson: unknown;
    try {
      parsedJson = extractJsonFromModelText(rawResponseText);
    } catch (error) {
      lastCaughtError = new StoryGeneratorError(
        'Ошибка разбора JSON при построении плана глав.',
        'INVALID_JSON_RESPONSE',
        { cause: error },
      );
      if (attempt < maxAttempts) {
        continue;
      }
      throw lastCaughtError;
    }

    return normalizeStoryActsPlan(
      parsedJson,
      request.questPassport,
      request.heroOrigin,
    );
  }

  throw lastCaughtError;
}
