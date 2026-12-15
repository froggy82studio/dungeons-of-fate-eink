/**
 * Чистый детерминированный игровой движок «Книги-Игры» (Принцип I и Принцип II Конституции).
 * Не зависит от React или Gemini API. Все случайные броски поддерживают инъекцию генератора rng.
 */

import type {
  AdventureMetrics,
  BattleScrollDefinition,
  BookmarkSlot,
  BookmarkSlotIndex,
  BuiltinParagraphEngraving,
  CheckResult,
  ChronicleMemory,
  CombatResolutionOutcome,
  CombatRoundOutcome,
  CombatRoundResult,
  CombatState,
  CombatStatus,
  ConsumableEffects,
  EndingCause,
  EndingSummary,
  EndingType,
  Enemy,
  EnemyTrait,
  EquipmentBonuses,
  GameState,
  HeroEndingTitleResult,
  HeroEquipmentSlots,
  HeroOriginDefinition,
  HeroOriginId,
  HeroStats,
  InitialHeroRollDetails,
  InventoryItem,
  InventoryItemModifiers,
  ItemModifierSpec,
  KeyValueStorage,
  NarrativeMode,
  OfflineBookDefinition,
  OutcomeEngravingKind,
  ParagraphChoice,
  ParagraphEffects,
  QuestPassport,
  RandomGenerator,
  StatCheckOutcome,
  StoryActId,
  StoryActInfo,
  StoryActsPlan,
  StoryParagraph,
} from '../types/game';

export const AUTOSAVE_STORAGE_KEY = 'kniga_igra_autosave_v1';
export const BOOKMARKS_STORAGE_KEY = 'kniga_igra_bookmarks_v1';
export const CUSTOM_DEFAULT_COVER_IMAGE_PATH = '/covers/custom-default-cover.jpg';
export const MAX_BOOKMARK_SLOTS = 3;
export const PROVISION_HEAL_AMOUNT = 4;
export const BASE_COMBAT_DAMAGE = 2;
export const LUCK_BOOSTED_COMBAT_DAMAGE = 4;
export const LUCK_WEAKENED_COMBAT_DAMAGE = 1;
export const LUCK_MITIGATED_ENEMY_DAMAGE = 1;
export const LUCK_PENALTY_ENEMY_DAMAGE = 3;
export const FLEE_COMBAT_STAMINA_PENALTY = 2;

export const MAX_WORLD_ANCHORS = 6;
export const MAX_CHRONICLE_KEY_FACTS = 16;
export const MAX_CLUES = 12;

export const MAX_EQUIPMENT_ATTACK_BONUS = 2;
export const MAX_EQUIPMENT_ARMOR_BONUS = 1;
export const MAX_EQUIPMENT_LUCK_THRESHOLD_BONUS = 2;

export const MAX_HERO_INITIAL_SKILL = 14;
export const MAX_HERO_INITIAL_STAMINA = 28;
export const MAX_HERO_INITIAL_LUCK = 14;

export const MIN_PARAGRAPHS_FOR_VICTORY = 55;

export const STARTER_GOLD = 10;
export const STARTER_PROVISIONS = 3;

export const STARTER_INVENTORY: readonly InventoryItem[] = [
  { id: 'starter-sword', name: 'Меч', description: 'Стальной клинок странствующего воина' },
  { id: 'starter-armor', name: 'Кожаный доспех', description: 'Прочная куртка из дублёной кожи' },
  { id: 'starter-backpack', name: 'Рюкзак', description: 'Походный заплечный мешок' },
  { id: 'starter-flask', name: 'Фляга', description: 'Походная фляга с ключевой водой' },
];

export const HERO_ORIGINS: Readonly<Record<HeroOriginId, HeroOriginDefinition>> = {
  duelist: {
    id: 'duelist',
    title: 'Фехтовальщик',
    shortLabel: 'Фехтовальщик',
    description: 'Закалённый клинок пограничных поединков и старых турниров.',
    bonusSummary: '+1 к силе удара в 1-м раунде каждого боя',
    extraProvisions: 0,
    skillCheckBonus: 0,
    firstRoundAttackBonus: 1,
    hasRerollAbility: false,
    startsWithRandomScroll: false,
  },
  pathfinder: {
    id: 'pathfinder',
    title: 'Следопыт',
    shortLabel: 'Следопыт',
    description: 'Знаток глухих трактов, переправ и потайных троп.',
    bonusSummary: '+1 порция провизии на старте и +1 к проверкам Мастерства',
    extraProvisions: 1,
    skillCheckBonus: 1,
    firstRoundAttackBonus: 0,
    hasRerollAbility: false,
    startsWithRandomScroll: false,
  },
  lucky_rogue: {
    id: 'lucky_rogue',
    title: 'Счастливчик',
    shortLabel: 'Счастливчик',
    description: 'Авантюрист, привыкший выходить сухим из самых безнадёжных засад.',
    bonusSummary: '1 раз за книгу: бесплатный переброс неудачной проверки или раунда',
    extraProvisions: 0,
    skillCheckBonus: 0,
    firstRoundAttackBonus: 0,
    hasRerollAbility: true,
    startsWithRandomScroll: false,
  },
  mage_apprentice: {
    id: 'mage_apprentice',
    title: 'Ученик мага',
    shortLabel: 'Ученик мага',
    description: 'Бывший послушник ордена, сохранивший тайный боевой пергамент.',
    bonusSummary: 'Начинает поход с одним случайным боевым свитком в рюкзаке',
    extraProvisions: 0,
    skillCheckBonus: 0,
    firstRoundAttackBonus: 0,
    hasRerollAbility: false,
    startsWithRandomScroll: true,
  },
};

export const HERO_ORIGIN_LIST: readonly HeroOriginDefinition[] = [
  HERO_ORIGINS.duelist,
  HERO_ORIGINS.pathfinder,
  HERO_ORIGINS.lucky_rogue,
  HERO_ORIGINS.mage_apprentice,
];

export const ENEMY_TRAIT_INFO: Readonly<
  Record<EnemyTrait, { readonly label: string; readonly description: string }>
> = {
  armored: {
    label: 'Крепкая броня',
    description: 'Обычный удар героя наносит 1 урон вместо 2 (удачный выпад и свитки бьют в полную силу).',
  },
  heavy_strike: {
    label: 'Тяжёлый удар',
    description: 'При победе в раунде противник наносит 3 урона Выносливости вместо 2.',
  },
  regenerating: {
    label: 'Регенерация',
    description: 'Восстанавливает +1 Выносливости каждый 2-й раунд, если остаётся в живых.',
  },
  fire_vulnerable: {
    label: 'Уязвимость к огню',
    description: 'Атакующие боевые свитки наносят этому врагу +2 дополнительного урона.',
  },
  ambusher: {
    label: 'Засада',
    description: 'В 1-м раунде боя противник получает +1 к силе удара за счёт внезапного выпада.',
  },
  cowardly: {
    label: 'Трусливый',
    description: 'Бросает оружие и спасается бегством, когда Выносливость падает до 2 или ниже.',
  },
  frenzied: {
    label: 'Яростный',
    description: 'При Выносливости ≤ 3 получает +1 к силе удара, но теряет защиту (+1 к урону героя).',
  },
};

export const STORY_ACTS: Readonly<Record<StoryActId, StoryActInfo>> = {
  1: {
    id: 1,
    roman: 'I',
    title: 'Экспозиция',
    rangeLabel: 'параграфы 1–6',
    narrativeGoal:
      'Погружение в атмосферу мира, знакомство с окружением, первые мирные встречи и мелкие находки без смертельных боссов.',
    enemyScalingHint:
      'Редкие рядовые противники (Мастерство: 6–7, Выносливость: 5–7; без брони и регенерации). Победа в квесте строго запрещена.',
    isColorPlateTransition: false,
  },
  2: {
    id: 2,
    roman: 'II',
    title: 'Завязка',
    rangeLabel: 'параграфы 7–15',
    narrativeGoal:
      'Уточнение главной цели похода, первая серьёзная преграда, получение ключевой зацепки или первого боевого магического свитка.',
    enemyScalingHint:
      'Стражи и засады (рядовые: Мастерство 7–8, Выносливость 6–8; элита: Мастерство 8, Выносливость 8–9). Победа в квесте строго запрещена.',
    isColorPlateTransition: false,
  },
  3: {
    id: 3,
    roman: 'III',
    title: 'Развитие действия',
    rangeLabel: 'параграфы 16–52',
    narrativeGoal:
      'Основное путешествие вглубь мира, развилки, ловушки, торговцы, поиск ключевых улик/артефактов и боевых свитков, редкие возможности повысить начальные характеристики героя (+1..+2).',
    enemyScalingHint:
      'Рядовые: Мастерство 8, Выносливость 7–9; элита/мини-боссы: Мастерство 9, Выносливость 9–11 (с возможностью отступления или уязвимостью). Победа в квесте строго запрещена.',
    isColorPlateTransition: false,
  },
  4: {
    id: 4,
    roman: 'IV',
    title: 'Кульминация',
    rangeLabel: 'параграфы 53–65',
    narrativeGoal:
      'Проникновение в цитадель/святилище финала и решающее столкновение с главным антагонистом или стражем финала (требующее собранных улик, боевых свитков и экипировки).',
    enemyScalingHint:
      'Элитные стражи (Мастерство 9–10, Выносливость 9–11) и финальный босс (Мастерство 10–11, Выносливость 11–14, обязательно с weaknessClue). Завершение квеста победой разрешено только после 55-го пройденного параграфа.',
    isColorPlateTransition: true,
  },
  5: {
    id: 5,
    roman: 'V',
    title: 'Развязка',
    rangeLabel: 'после 65+ параграфа',
    narrativeGoal:
      'Эпилог и победный финал с подведением итогов пути при выполнении главной цели похода.',
    enemyScalingHint:
      'Финальное испытание (Мастерство ≤ 11, Выносливость ≤ 14 с weaknessClue) или триумфальный эпилог (при выполнении главной цели установи isVictory: true).',
    isColorPlateTransition: true,
  },
};

/**
 * Определяет текущий Акт 5-актной структуры квеста по числу пройденных параграфов (Задача T050):
 * - Акт I (Экспозиция): 1–6
 * - Акт II (Завязка): 7–15
 * - Акт III (Развитие действия): 16–52
 * - Акт IV (Кульминация): 53–65
 * - Акт V (Развязка): 66+
 */
export function resolveStoryAct(visitedCount: number): StoryActInfo {
  const safeCount = Number.isFinite(visitedCount) ? Math.max(1, Math.round(visitedCount)) : 1;
  if (safeCount <= 6) {
    return STORY_ACTS[1];
  }
  if (safeCount <= 15) {
    return STORY_ACTS[2];
  }
  if (safeCount <= 52) {
    return STORY_ACTS[3];
  }
  if (safeCount <= 65) {
    return STORY_ACTS[4];
  }
  return STORY_ACTS[5];
}

/**
 * Проверяет, содержит ли параграф боевое столкновение (`enemy`) или проверку характеристик (`luck_check` / `skill_check` / `combat`).
 */
export function isActionOrCheckParagraph(
  paragraph: StoryParagraph | null | undefined,
  hadStatCheckOrCombatTransition: boolean = false,
): boolean {
  if (hadStatCheckOrCombatTransition) {
    return true;
  }
  if (!paragraph) {
    return false;
  }
  if (paragraph.enemy) {
    return true;
  }
  if (
    Array.isArray(paragraph.choices) &&
    paragraph.choices.some(
      (choice) =>
        choice.type === 'luck_check' ||
        choice.type === 'skill_check' ||
        choice.type === 'combat',
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Обновляет счётчик `paragraphsSinceLastCombat`:
 * - сбрасывается в `0`, когда в параграфе был бой (`enemy`) или проверка (`luck_check` / `skill_check`);
 * - увеличивается на `+1` на каждом спокойном сюжетном параграфе.
 */
export function updateParagraphsSinceLastCombat(
  previousCount: number | undefined,
  paragraph: StoryParagraph | null | undefined,
  hadStatCheckOrCombatTransition: boolean = false,
): number {
  const safePrev =
    typeof previousCount === 'number' && Number.isFinite(previousCount)
      ? Math.max(0, Math.round(previousCount))
      : 0;
  if (isActionOrCheckParagraph(paragraph, hadStatCheckOrCombatTransition)) {
    return 0;
  }
  return safePrev + 1;
}

/**
 * Определяет режим темпа повествования (Narrative Pacing) для следующего параграфа:
 * - В Акте I (Экспозиция, 1–5 параграфы) и всегда, когда `paragraphsSinceLastCombat < 2`
 *   (или `< 3` в Актах I–II), возвращает `'ATMOSPHERE_AND_LORE'`.
 * - Когда `paragraphsSinceLastCombat === 2` (в Акте III) — возвращает `'RISING_TENSION'`
 *   (нагнетание атмосферы, предчувствие опасности, загадки, но ещё без боя).
 * - Только когда прошло достаточно мирных параграфов (и не в начале Экспозиции) — разрешает `'ACTION_ALLOWED'`.
 */
export function resolveNarrativeMode(
  state: GameState,
  targetVisitedCount?: number,
): NarrativeMode {
  const rawVisitedCount =
    typeof targetVisitedCount === 'number' && Number.isFinite(targetVisitedCount)
      ? Math.max(1, Math.round(targetVisitedCount))
      : state.history.length + (state.currentParagraph ? 1 : 0) + 1;

  const actId: StoryActId =
    typeof targetVisitedCount === 'number'
      ? resolveStoryAct(rawVisitedCount).id
      : state.currentAct && state.currentAct > 1 && rawVisitedCount <= 2
        ? state.currentAct
        : resolveStoryAct(rawVisitedCount).id;

  const peacefulCount =
    typeof state.paragraphsSinceLastCombat === 'number' &&
    Number.isFinite(state.paragraphsSinceLastCombat)
      ? Math.max(0, Math.round(state.paragraphsSinceLastCombat))
      : 0;

  // В Акте I (Экспозиция, 1–5 параграфы) всегда возвращаем 'ATMOSPHERE_AND_LORE'
  if (actId === 1 && rawVisitedCount <= 5) {
    return 'ATMOSPHERE_AND_LORE';
  }

  // Всегда, когда прошло меньше 2 мирных параграфов после боя/проверки — 'ATMOSPHERE_AND_LORE'
  if (peacefulCount < 2) {
    return 'ATMOSPHERE_AND_LORE';
  }

  // В Актах I–II требуется минимум 3 мирных параграфа
  if (actId <= 2 && peacefulCount < 3) {
    return 'ATMOSPHERE_AND_LORE';
  }

  // В Акте III при paragraphsSinceLastCombat === 2 включается режим 'RISING_TENSION' (нагнетание без боя)
  if (actId === 3 && peacefulCount === 2) {
    return 'RISING_TENSION';
  }

  return 'ACTION_ALLOWED';
}

export const BATTLE_SCROLL_CATALOG: readonly BattleScrollDefinition[] = [
  {
    id: 'scroll-fire-spear',
    name: 'Свиток Огненного Копья',
    effectSummary: '4 урона Выносливости врага',
    enemyStaminaDamage: 4,
    enemySkillPenalty: 0,
    heroStaminaHeal: 0,
  },
  {
    id: 'scroll-ice-shackles',
    name: 'Свиток Ледяных Оков',
    effectSummary: '−2 к Мастерству врага на текущий бой',
    enemyStaminaDamage: 0,
    enemySkillPenalty: 2,
    heroStaminaHeal: 0,
  },
  {
    id: 'scroll-ancestor-shield',
    name: 'Свиток Щита Предков',
    effectSummary: '+3 Выносливости герою и −1 к Мастерству врага',
    enemyStaminaDamage: 0,
    enemySkillPenalty: 1,
    heroStaminaHeal: 3,
  },
  {
    id: 'scroll-lightning',
    name: 'Свиток Молнии',
    effectSummary: '3 урона Выносливости и −1 к Мастерству врага',
    enemyStaminaDamage: 3,
    enemySkillPenalty: 1,
    heroStaminaHeal: 0,
  },
];

/**
 * Распознаёт предмет как одноразовый боевой магический свиток (Задача T051).
 * Поддерживает как канонические свитки из BATTLE_SCROLL_CATALOG, так и любые
 * сгенерированные Gemini предметы со словом «Свиток ...».
 */
export function resolveBattleScroll(itemName: string): BattleScrollDefinition | null {
  const trimmed = itemName.trim();
  if (!trimmed) return null;
  const normalized = trimmed.toLowerCase().replace(/ё/g, 'е');

  for (const preset of BATTLE_SCROLL_CATALOG) {
    if (preset.name.toLowerCase().replace(/ё/g, 'е') === normalized) {
      return { ...preset, name: trimmed };
    }
  }

  if (!normalized.includes('свиток')) {
    return null;
  }

  if (normalized.includes('лед') || normalized.includes('оков') || normalized.includes('стуж')) {
    return {
      id: `scroll-${ normalized.replace(/[^a-zа-я0-9]+/gi, '-') }`,
      name: trimmed,
      effectSummary: '−2 к Мастерству врага на текущий бой',
      enemyStaminaDamage: 0,
      enemySkillPenalty: 2,
      heroStaminaHeal: 0,
    };
  }

  if (
    normalized.includes('щит') ||
    normalized.includes('предк') ||
    normalized.includes('оберег') ||
    normalized.includes('исцел')
  ) {
    return {
      id: `scroll-${ normalized.replace(/[^a-zа-я0-9]+/gi, '-') }`,
      name: trimmed,
      effectSummary: '+3 Выносливости герою и −1 к Мастерству врага',
      enemyStaminaDamage: 0,
      enemySkillPenalty: 1,
      heroStaminaHeal: 3,
    };
  }

  if (normalized.includes('молн') || normalized.includes('гром')) {
    return {
      id: `scroll-${ normalized.replace(/[^a-zа-я0-9]+/gi, '-') }`,
      name: trimmed,
      effectSummary: '3 урона Выносливости и −1 к Мастерству врага',
      enemyStaminaDamage: 3,
      enemySkillPenalty: 1,
      heroStaminaHeal: 0,
    };
  }

  return {
    id: `scroll-${ normalized.replace(/[^a-zа-я0-9]+/gi, '-') }`,
    name: trimmed,
    effectSummary: '4 урона Выносливости врага',
    enemyStaminaDamage: 4,
    enemySkillPenalty: 0,
    heroStaminaHeal: 0,
  };
}

/**
 * Извлекает список всех доступных одноразовых боевых свитков из рюкзака героя.
 */
export function getCombatScrollsFromInventory(
  inventory: readonly InventoryItem[],
): readonly BattleScrollDefinition[] {
  const result: BattleScrollDefinition[] = [];
  for (const item of inventory) {
    const scroll = resolveBattleScroll(item.name);
    if (scroll) {
      result.push(scroll);
    }
  }
  return result;
}

export const DEFAULT_QUEST_PRESETS: readonly QuestPassport[] = [
  {
    id: 'black-fortress',
    title: 'Тайна Чёрной Крепости',
    premise:
      'В глубине гранитных башен Чёрной Крепости скрыт древний скипетр королей. Вам предстоит проникнуть за ворота цитадели и сокрушить её тёмного владыку.',
    coverPrompt:
      'A lone medieval warrior in leather armor holding a torch and steel sword before the towering iron gates of a grim black granite fortress on a stormy crag, gargoyles and flickering braziers.',
  },
];

/**
 * Богатый пул атмосферных однострочных фэнтези-завязок в духе постсоветских книг-игр 1990-х годов (Задача T025).
 */
export const RANDOM_QUEST_PREMISES: readonly string[] = [
  'Поиск пропавшей экспедиции в затопленных катакомбах под Замком Ворона',
  'Кладбище затонувших галеонов у Чёртова Рифа и проклятое золото пиратского адмирала',
  'Тайна заброшенной обсерватории магистра Корвуса на вершине Грозового пика',
  'Охота на серебряного оборотня в непроходимой чаще Теневого бора',
  'Побег из подземных рудников Железного Барона через древние гномьи штольни',
  'Похищенный колокол Старого Аббатства и заговор ковена Пепельной Луны',
  'Караван через Мёртвые Солончаки к затерянному оазису Медного Змея',
  'Загадка механического часовщика в заброшенном квартале Вольного Города',
  'Спуск в ледяную расселину Хребта Ветров за клинком павшего паладина',
  'Ночной дозор на маяке Кровавого Мыса перед вторжением морских чудовищ',
  'Расследование исчезновения алхимиков в подземных каналах Старой Столицы',
  'Снятие печати с гробницы Короля-Лича в курганах Седой Пустоши',
  'Турнир наёмников в Костяном Бастионе за право владеть Короной Севера',
  'Перехват чёрного дилижанса некроманта на перевале Сломанного Копья',
  'Поиск живой воды в хрустальных гротах под корнями Древа Веков',
  'Осада пограничного форта Каменный Щит ордой подземных троллей',
  'Тайна зеркального зала в сгоревшем поместье графа Морвейна',
  'Поход за печатью древних звездочётов в руины Затонувшего Храма',
  'Вызволение пленённого летописца из башни Безмолвного Инквизитора',
  'Последний рейс летучего фрегата сквозь грозовые вихри Архипелага Теней',
];

/**
 * Детерминированно выбирает случайную однострочную завязку из RANDOM_QUEST_PREMISES,
 * гарантированно отличную от текущей строки currentPremise (если она передана).
 */
export function pickRandomQuestPremise(
  currentPremise?: string,
  rng: RandomGenerator = Math.random,
): string {
  const normalizedCurrent = currentPremise ? currentPremise.trim().toLowerCase() : '';
  const candidates = RANDOM_QUEST_PREMISES.filter(
    (item) => item.trim().toLowerCase() !== normalizedCurrent,
  );
  const pool = candidates.length > 0 ? candidates : RANDOM_QUEST_PREMISES;
  const raw = rng();
  const safeRatio = Number.isFinite(raw) ? clamp(raw, 0, 0.999999999) : 0;
  const index = Math.floor(safeRatio * pool.length);
  return pool[index];
}

/**
 * Колода 1: 12 локаций и мест действия для комбинаторного генератора завязок
 * (героическое и тёмное фэнтези, мрачная сказка, готика, мистика, научное и технофэнтези 1990-х).
 */
export const RANDOM_THEME_LOCATIONS: readonly string[] = [
  'в затопленных катакомбах под Замком Ворона',
  'среди кладбища летучих галеонов у Грозового Рифа',
  'в зеркальных чертогах сгоревшего поместья графа Морвейна',
  'под сводами механической обсерватории на Хребте Ветров',
  'в подземных штольнях заброшенного рудника Железного Барона',
  'посреди туманных гатей и мёртвых ив Гиблого Тракта',
  'в хрустальных гротах под корнями тысячелетнего Древа Веков',
  'на палубе дрейфующего парового бастиона «Горгулья»',
  'в лабиринте часовых механизмов под Старой Столицей',
  'среди базальтовых шпилей затерянного в песках Оазиса Медного Змея',
  'в склепах разрушенного аббатства на острове Чёрного Прилива',
  'внутри обледенелого купола звёздной кузницы Древних',
];

/**
 * Короткие книжные названия в именительном падеже (2–4 слова), соответствующие 12 локациям.
 */
export const RANDOM_THEME_LOCATION_TITLES: readonly string[] = [
  'Катакомбы Замка Ворона',
  'Галеоны Грозового Рифа',
  'Поместье графа Морвейна',
  'Обсерватория Хребта Ветров',
  'Рудник Железного Барона',
  'Туманы Гиблого Тракта',
  'Гроты Древа Веков',
  'Паровой бастион «Горгулья»',
  'Часовой лабиринт Столицы',
  'Оазис Медного Змея',
  'Аббатство Чёрного Прилива',
  'Звёздная кузница Древних',
];

/**
 * Колода 2: 12 целей и миссий для комбинаторного генератора завязок.
 */
export const RANDOM_THEME_MISSIONS: readonly string[] = [
  'Отыскать пропавшую экспедицию ордена звездочётов',
  'Добыть расколотый скипетр древних королей',
  'Снять проклятую печать с алтаря Забытого Чародея',
  'Вызволить пленённого летописца и тайный гримуар',
  'Остановить пробуждение железного колосса древних',
  'Перехватить чёрный ковчег гильдии алхимиков',
  'Погасить багровый маяк призрачного легиона',
  'Раскрыть заговор ковена Пепельной Луны',
  'Забрать сердце упавшей звезды из эфирного реактора',
  'Одолеть бессмертного стража костяного трона',
  'Запечатать разлом между миром живых и бездной теней',
  'Запустить древний хронометр забытой цитадели',
];

/**
 * Короткие книжные названия в именительном падеже (2–4 слова), соответствующие 12 миссиям.
 */
export const RANDOM_THEME_MISSION_TITLES: readonly string[] = [
  'Тайна ордена звездочётов',
  'Скипетр древних королей',
  'Печать Забытого Чародея',
  'Тайный гримуар летописца',
  'Пробуждение железного колосса',
  'Чёрный ковчег алхимиков',
  'Маяк призрачного легиона',
  'Заговор Пепельной Луны',
  'Сердце упавшей звезды',
  'Страж костяного трона',
  'Разлом бездны теней',
  'Хронометр забытой цитадели',
];

/**
 * Колода 3: 12 осложнений и временных рамок для комбинаторного генератора завязок.
 */
export const RANDOM_THEME_COMPLICATIONS: readonly string[] = [
  'пока не пробил двенадцатый удар полночного колокола',
  'прежде чем кровавое затмение сомкнёт врата навсегда',
  'скрываясь от гончих Безмолвного Инквизитора',
  'пока ядовитый болотный туман не поглотил обратный путь',
  'опережая наёмников Чёрной Роты на каждом перекрёстке',
  'до того как иссякнет последний заряд эфирного фонаря',
  'прорываясь сквозь осаду орды подземных троллей',
  'пока древние рунические печати рушатся одна за другой',
  'не поддаваясь гипнотическому шёпоту проклятых реликвий',
  'прежде чем прилив затопит нижние ярусы подземелья',
  'когда каждый неверный шаг пробуждает бронзовых автоматонов',
  'до наступления рассвета третьей ночи зимнего солнцестояния',
];

/**
 * Компактные англоязычные визуальные дескрипторы для 3 колод (Задача T172),
 * исключающие дублирование словарей между генератором сюжетов и генератором обложек.
 */
export const RANDOM_THEME_LOCATION_VISUALS: readonly string[] = [
  'flooded stone catacombs under gothic Raven Castle',
  'wrecked flying airship galleons above jagged Storm Reef',
  'charred gothic manor halls with cracked ornate mirrors',
  'brass clockwork observatory dome atop windswept ridge',
  'deep iron mine tunnels with glowing forge smoke',
  'misty haunted swamp causeway with dead willows',
  'luminous crystal cavern beneath giant world-tree roots',
  'drifting steam-powered sky bastion fortress with gargoyles',
  'giant clockwork gearwork labyrinth beneath a citadel',
  'basalt desert spires over a sunken oasis of brass serpents',
  'ruined seaside abbey crypts battered by dark waves',
  'ice-bound star-forge dome glowing with celestial fire',
];

export const RANDOM_THEME_MISSION_VISUALS: readonly string[] = [
  'armored seeker finding lost expedition banners',
  'gleaming royal scepter upon a stone altar',
  'arcane sorcerer sigil glowing amidst runes',
  'iron-bound spellbook grimoire glowing with runes',
  'towering ancient iron colossus awakening in torchlight',
  'alchemist reliquary chest steaming with arcane vials',
  'crimson lighthouse beam cutting through spectral warriors',
  'ashen moon eclipse over hooded cultists in stone circle',
  'radiant fallen star heart in an ethereal reactor',
  'skeletal armored guardian before a bone throne',
  'crackling shadow abyssal rift tearing open dark stone',
  'golden astral chronometer inside a forgotten citadel',
];

export const RANDOM_THEME_COMPLICATION_VISUALS: readonly string[] = [
  'midnight belltower under storm moon',
  'crimson blood eclipse above stone portal',
  'shadowy hounds and hooded inquisitor in fog',
  'creeping poisonous swamp mist over dark stones',
  'cloaked mercenaries patrolling torchlit crossroads',
  'hero holding a flickering brass arcane lantern',
  'hulking cave trolls in subterranean shadows',
  'crumbling glowing runic seals on pillars',
  'cursed glowing relics whispering in darkness',
  'rushing dark floodwaters rising through stone arches',
  'awakening bronze clockwork automatons in shadows',
  'wintry solstice dawn light over ancient ruins',
];

export interface GeneratedQuestTheme {
  readonly title: string;
  readonly theme: string;
  readonly coverPrompt: string;
}

function pickDeckIndex(deckLength: number, rng: RandomGenerator): number {
  const raw = rng();
  const safeRatio = Number.isFinite(raw) ? clamp(raw, 0, 0.999999999) : 0;
  return Math.floor(safeRatio * deckLength);
}

function buildCombinatorialBookTitle(
  mIdx: number,
  lIdx: number,
  cIdx: number,
): string {
  // Если локация содержит имя собственное в кавычках (например, «Горгулья»), отдаём приоритет ей
  const locationTitle = RANDOM_THEME_LOCATION_TITLES[lIdx];
  const missionTitle = RANDOM_THEME_MISSION_TITLES[mIdx];
  if (locationTitle.includes('«')) {
    return locationTitle;
  }
  return (mIdx + lIdx + cIdx) % 2 === 0 ? locationTitle : missionTitle;
}

const OBLIQUE_NOUN_TO_NOMINATIVE: Readonly<Record<string, string>> = {
  бастиона: 'Бастион',
  бастионе: 'Бастион',
  парового: 'Паровой',
  трактира: 'Трактир',
  трактире: 'Трактир',
  таверны: 'Таверна',
  таверне: 'Таверна',
  корабля: 'Корабль',
  корабле: 'Корабль',
  фрегата: 'Фрегат',
  фрегате: 'Фрегат',
  галеона: 'Галеон',
  галеонов: 'Галеоны',
  замка: 'Замок',
  замком: 'Замок',
  замке: 'Замок',
  крепости: 'Крепость',
  башни: 'Башня',
  башне: 'Башня',
  ордена: 'Орден',
  ордене: 'Орден',
  ковена: 'Ковен',
  монастыря: 'Монастырь',
  аббатства: 'Аббатство',
  храма: 'Храм',
  храме: 'Храм',
  поместья: 'Поместье',
  поместье: 'Поместье',
  маяка: 'Маяк',
  маяке: 'Маяк',
  острова: 'Остров',
  острове: 'Остров',
  города: 'Город',
  городе: 'Город',
  цитадели: 'Цитадель',
  лабиринта: 'Лабиринт',
  лабиринте: 'Лабиринт',
  собора: 'Собор',
  соборе: 'Собор',
  рудника: 'Рудник',
  рудников: 'Рудники',
  оазиса: 'Оазис',
  оазисе: 'Оазис',
  кузницы: 'Кузница',
  обсерватории: 'Обсерватория',
  катакомбах: 'Катакомбы',
  катакомб: 'Катакомбы',
  подземельях: 'Подземелья',
  подземелий: 'Подземелья',
  руинах: 'Руины',
  руин: 'Руины',
  пещерах: 'Пещеры',
  пещер: 'Пещеры',
};

const TRAILING_STOP_WORDS = new Set([
  'в',
  'во',
  'на',
  'под',
  'над',
  'у',
  'к',
  'ко',
  'с',
  'со',
  'из',
  'от',
  'до',
  'за',
  'по',
  'о',
  'об',
  'при',
  'для',
  'без',
  'через',
  'сквозь',
  'среди',
  'посреди',
  'между',
  'и',
  'или',
  'а',
  'но',
  'да',
  'пока',
  'прежде',
  'чем',
  'когда',
  'где',
]);

const LEADING_INFINITIVES = new Set([
  'отыскать',
  'найти',
  'добыть',
  'снять',
  'вызволить',
  'остановить',
  'перехватить',
  'погасить',
  'раскрыть',
  'забрать',
  'одолеть',
  'запечатать',
  'запустить',
  'спасти',
  'исследовать',
  'проникнуть',
  'вернуться',
  'разгадать',
  'победить',
  'украсть',
  'защитить',
]);

function capitalizeFirst(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

/**
 * Извлекает лаконичное книжное название в именительном падеже (2–4 слова)
 * из произвольной строки завязки `theme` (как сгенерированной, так и введённой вручную):
 * - если строка совпадает с элементами комбинаторных колод — возвращает каноническое название в именительном падеже;
 * - если в строке есть название в кавычках «...» — формирует вокруг него название из 2–4 слов;
 * - если в строке есть топоним с заглавной буквы — формирует из него лаконичное название в 2–4 слова;
 * - иначе аккуратно обрезает по границе слова до ~32 символов без обрыва на полуслове.
 */
export function deriveBookTitleFromTheme(theme: string): string {
  let cleaned = theme.trim().replace(/\s+/g, ' ').trim();
  if (
    (cleaned.startsWith('«') &&
      cleaned.endsWith('»') &&
      cleaned.indexOf('»') === cleaned.length - 1) ||
    (cleaned.startsWith('"') &&
      cleaned.endsWith('"') &&
      cleaned.indexOf('"', 1) === cleaned.length - 1)
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  if (!cleaned) {
    return 'Подземелья Судьбы';
  }

  const lowerCleaned = cleaned.toLowerCase();

  // 1. Проверяем точное вхождение комбинаторных колод (именительный падеж, 2–4 слова)
  const matchedLocIdx = RANDOM_THEME_LOCATIONS.findIndex((loc) =>
    lowerCleaned.includes(loc.toLowerCase()),
  );
  const matchedMisIdx = RANDOM_THEME_MISSIONS.findIndex((mis) =>
    lowerCleaned.includes(mis.toLowerCase()),
  );

  if (matchedLocIdx !== -1 && RANDOM_THEME_LOCATION_TITLES[matchedLocIdx].includes('«')) {
    return RANDOM_THEME_LOCATION_TITLES[matchedLocIdx];
  }
  if (matchedLocIdx !== -1 && matchedMisIdx !== -1) {
    const cIdx = RANDOM_THEME_COMPLICATIONS.findIndex((comp) =>
      lowerCleaned.includes(comp.toLowerCase()),
    );
    return buildCombinatorialBookTitle(
      matchedMisIdx,
      matchedLocIdx,
      cIdx >= 0 ? cIdx : 0,
    );
  }
  if (matchedLocIdx !== -1) {
    return RANDOM_THEME_LOCATION_TITLES[matchedLocIdx];
  }
  if (matchedMisIdx !== -1) {
    return RANDOM_THEME_MISSION_TITLES[matchedMisIdx];
  }

  // 2. Если строка уже короткая (<= 32 символов и <= 4 слов) — возвращаем её без потерь
  const initialWords = cleaned.split(' ').filter(Boolean);
  if (cleaned.length <= 32 && initialWords.length <= 4) {
    return capitalizeFirst(cleaned.replace(/[,:;.\-—]+$/g, ''));
  }

  // 3. Если в строке есть название в кавычках «...» или "..."
  const quotedMatch = cleaned.match(/(?:«([^»]+)»|"([^"]+)")/);
  if (quotedMatch) {
    const quotedName = (quotedMatch[1] ?? quotedMatch[2] ?? '').trim();
    if (quotedName) {
      const beforeQuote = cleaned.slice(0, quotedMatch.index ?? 0).trim();
      const beforeWords = beforeQuote
        .replace(/[,:;.\-—]+/g, ' ')
        .split(/\s+/)
        .filter(Boolean);

      const pickedPrefix: string[] = [];
      for (let i = beforeWords.length - 1; i >= 0 && pickedPrefix.length < 2; i -= 1) {
        const rawWord = beforeWords[i].replace(/[^a-zA-Zа-яА-ЯёЁ\-]/g, '');
        const low = rawWord.toLowerCase();
        if (!rawWord || TRAILING_STOP_WORDS.has(low) || LEADING_INFINITIVES.has(low)) {
          break;
        }
        const nominative = OBLIQUE_NOUN_TO_NOMINATIVE[low];
        if (nominative) {
          pickedPrefix.unshift(nominative);
        } else if (pickedPrefix.length === 0) {
          pickedPrefix.unshift(rawWord);
        }
      }

      const combined =
        pickedPrefix.length > 0
          ? `${capitalizeFirst(pickedPrefix.join(' '))} «${quotedName}»`
          : `«${capitalizeFirst(quotedName)}»`;
      const combinedWords = combined.split(/\s+/);
      if (combinedWords.length <= 4) {
        return combined;
      }
      return `${capitalizeFirst(pickedPrefix[pickedPrefix.length - 1] ?? '')} «${quotedName}»`.trim();
    }
  }

  // 4. Если в строке есть топоним с заглавной буквы (после первого слова)
  const rawTokens = cleaned.replace(/[.;!?]+/g, '').split(/\s+/);
  const capIndices: number[] = [];
  for (let i = 1; i < rawTokens.length; i += 1) {
    const cleanTok = rawTokens[i].replace(/^[,:;\-—«"']+|[»"',:;\-—]+$/g, '');
    if (/^[А-ЯЁA-Z][а-яёa-zА-ЯЁA-Z\-]*$/.test(cleanTok)) {
      capIndices.push(i);
    }
  }

  if (capIndices.length > 0) {
    const firstCap = capIndices[0];
    // Собираем непрерывную группу топонима (включая подряд идущие слова с заглавной буквы и связующий предлог между ними)
    let endCap = firstCap;
    while (endCap + 1 < rawTokens.length && endCap - firstCap < 3) {
      const nextClean = rawTokens[endCap + 1].replace(/^[,:;\-—«"']+/g, '');
      if (/^[А-ЯЁA-Z]/.test(nextClean)) {
        endCap += 1;
        continue;
      }
      if (
        TRAILING_STOP_WORDS.has(nextClean.toLowerCase()) &&
        endCap + 2 < rawTokens.length &&
        endCap - firstCap < 2 &&
        /^[А-ЯЁA-Z]/.test(rawTokens[endCap + 2].replace(/^[,:;\-—«"']+/g, ''))
      ) {
        endCap += 2;
        continue;
      }
      break;
    }

    const rawToponymWords = rawTokens
      .slice(firstCap, endCap + 1)
      .map((w) => w.replace(/[,:;.\-—]+$/g, ''));

    const nominativeToponymWords = rawToponymWords.map((cleanedWord, idx) =>
      idx === 0
        ? (OBLIQUE_NOUN_TO_NOMINATIVE[cleanedWord.toLowerCase()] ?? cleanedWord)
        : cleanedWord,
    );

    // Если сам топоним уже состоит из 3–4 слов (например: «Собор на Стеклянных Отмелях»), возвращаем его сразу в именительном падеже
    if (nominativeToponymWords.length >= 3) {
      return capitalizeFirst(nominativeToponymWords.slice(0, 4).join(' '));
    }

    // Проверяем слово или предлог перед топонимом
    const prev1 = firstCap >= 1 ? rawTokens[firstCap - 1].replace(/[,:;]+$/g, '') : '';
    const prev2 = firstCap >= 2 ? rawTokens[firstCap - 2].replace(/[,:;]+$/g, '') : '';
    const prev1Low = prev1.toLowerCase();
    const prev2Low = prev2.toLowerCase();

    if (
      TRAILING_STOP_WORDS.has(prev1Low) &&
      prev2 &&
      !TRAILING_STOP_WORDS.has(prev2Low) &&
      !LEADING_INFINITIVES.has(prev2Low)
    ) {
      // Например: «Катакомбы под Замком Ворона» (после предлога «под» сохраняется косвенный падеж «Замком Ворона»)
      const headNoun = OBLIQUE_NOUN_TO_NOMINATIVE[prev2Low] ?? capitalizeFirst(prev2);
      const phrase = [headNoun, prev1Low, ...rawToponymWords].slice(0, 4).join(' ');
      return capitalizeFirst(phrase);
    }

    if (prev1 && !TRAILING_STOP_WORDS.has(prev1Low) && !LEADING_INFINITIVES.has(prev1Low)) {
      const headNoun = OBLIQUE_NOUN_TO_NOMINATIVE[prev1Low];
      if (headNoun) {
        const phrase = [headNoun, ...rawToponymWords].slice(0, 4).join(' ');
        return capitalizeFirst(phrase);
      }
      if (nominativeToponymWords.length >= 2) {
        return capitalizeFirst(nominativeToponymWords.slice(0, 4).join(' '));
      }
      const phrase = [capitalizeFirst(prev1), ...rawToponymWords].slice(0, 4).join(' ');
      return capitalizeFirst(phrase);
    }

    if (nominativeToponymWords.length >= 2) {
      return capitalizeFirst(nominativeToponymWords.slice(0, 4).join(' '));
    }
    return `Тайна ${rawToponymWords.join(' ')}`.split(/\s+/).slice(0, 4).join(' ');
  }

  // 5. Аккуратная обрезка по границе слова до ~32 символов (2–4 слова, без обрыва на полуслове)
  const clauses = cleaned.split(/[,;—–:]/)[0].trim();
  const words = clauses.split(/\s+/).filter(Boolean);
  const startIdx =
    words.length > 2 && LEADING_INFINITIVES.has(words[0].toLowerCase()) ? 1 : 0;
  const candidateWords = words.slice(startIdx);

  const selected: string[] = [];
  for (const word of candidateWords) {
    const cleanWord = word.replace(/[,:;.\-—]+$/g, '');
    if (!cleanWord) continue;
    const nextJoined = [...selected, cleanWord].join(' ');
    if (selected.length >= 4 || (selected.length >= 2 && nextJoined.length > 32)) {
      break;
    }
    selected.push(cleanWord);
  }

  while (
    selected.length > 1 &&
    TRAILING_STOP_WORDS.has(selected[selected.length - 1].toLowerCase())
  ) {
    selected.pop();
  }

  const fallbackResult = selected.length > 0 ? selected.join(' ') : words.slice(0, 3).join(' ');
  return capitalizeFirst(fallbackResult);
}

/**
 * Комбинаторный генератор уникальных завязок для кнопки «Случайный сюжет» (12 × 12 × 12 = 1 728 комбинаций).
 * Формирует как полную литературную завязку (`theme`), так и короткое книжное название
 * в именительном падеже (`title`, 2–4 слова). Работает мгновенно без запросов к Gemini API
 * и гарантирует, что сгенерированная тема отличается от предыдущей (`excludeTheme`).
 */
export function generateRandomQuestTheme(
  excludeTheme?: string,
  rng: RandomGenerator = Math.random,
): GeneratedQuestTheme {
  const normalizedExclude = excludeTheme ? excludeTheme.trim().toLowerCase() : '';

  let mIdx = pickDeckIndex(RANDOM_THEME_MISSIONS.length, rng);
  let lIdx = pickDeckIndex(RANDOM_THEME_LOCATIONS.length, rng);
  let cIdx = pickDeckIndex(RANDOM_THEME_COMPLICATIONS.length, rng);

  let theme = `${RANDOM_THEME_MISSIONS[mIdx]} ${RANDOM_THEME_LOCATIONS[lIdx]}, ${RANDOM_THEME_COMPLICATIONS[cIdx]}`;

  for (let attempt = 0; attempt < 6 && theme.trim().toLowerCase() === normalizedExclude; attempt += 1) {
    mIdx = pickDeckIndex(RANDOM_THEME_MISSIONS.length, rng);
    lIdx = pickDeckIndex(RANDOM_THEME_LOCATIONS.length, rng);
    cIdx = pickDeckIndex(RANDOM_THEME_COMPLICATIONS.length, rng);
    theme = `${RANDOM_THEME_MISSIONS[mIdx]} ${RANDOM_THEME_LOCATIONS[lIdx]}, ${RANDOM_THEME_COMPLICATIONS[cIdx]}`;
  }

  // Детерминированный сдвиг индексов на случай константного генератора rng в тестах
  if (theme.trim().toLowerCase() === normalizedExclude) {
    mIdx = (mIdx + 1) % RANDOM_THEME_MISSIONS.length;
    lIdx = (lIdx + 1) % RANDOM_THEME_LOCATIONS.length;
    cIdx = (cIdx + 1) % RANDOM_THEME_COMPLICATIONS.length;
    theme = `${RANDOM_THEME_MISSIONS[mIdx]} ${RANDOM_THEME_LOCATIONS[lIdx]}, ${RANDOM_THEME_COMPLICATIONS[cIdx]}`;
  }

  const title = buildCombinatorialBookTitle(mIdx, lIdx, cIdx);
  const coverPrompt = [
    RANDOM_THEME_LOCATION_VISUALS[lIdx],
    RANDOM_THEME_MISSION_VISUALS[mIdx],
    RANDOM_THEME_COMPLICATION_VISUALS[cIdx],
  ].join(', ');

  return {
    title,
    theme,
    coverPrompt,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function normalizeItemName(name: string): string {
  return name.trim().toLowerCase().replace(/ё/g, 'е');
}

function slugifyItemId(name: string): string {
  return normalizeItemName(name).replace(/[^a-zа-я0-9]+/gi, '-').replace(/^-|-$/g, '') || 'item';
}

/**
 * Бросок одного шестигранного кубика 1d6 (результат 1..6).
 */
export function rollDie(rng: RandomGenerator = Math.random): number {
  const raw = rng();
  const normalized = Number.isFinite(raw) ? clamp(raw, 0, 0.999999999) : 0;
  return Math.floor(normalized * 6) + 1;
}

/**
 * Бросок двух шестигранных кубиков 2d6 (кортеж [d1, d2] и сумма 2..12).
 */
export function roll2d6(rng: RandomGenerator = Math.random): {
  readonly dice: readonly [number, number];
  readonly total: number;
} {
  const d1 = rollDie(rng);
  const d2 = rollDie(rng);
  return {
    dice: [d1, d2],
    total: d1 + d2,
  };
}

/**
 * Раскладывает постоянный положительный модификатор (например, +6 для Мастерства/Удачи,
 * +12 для Выносливости или +Мастерство в бою) на фиксированные небросаемые кубики с гранями 1..6,
 * чтобы сумма точек на всех отображаемых кубиках точно совпадала с итоговым числом.
 */
export function decomposeModifierToFixedDice(modifier: number): readonly number[] {
  if (!Number.isFinite(modifier) || modifier <= 0) {
    return [];
  }
  const fixedFaces: number[] = [];
  let remaining = Math.round(modifier);
  while (remaining > 0) {
    const face = Math.min(6, remaining);
    fixedFaces.push(face);
    remaining -= face;
  }
  return fixedFaces;
}

export function createEmptyChronicleMemory(): ChronicleMemory {
  return {
    worldAnchors: [],
    keyFacts: [],
  };
}

export function createEmptyAdventureMetrics(): AdventureMetrics {
  return {
    enemiesDefeated: 0,
    checksPassed: 0,
    scrollsUsed: 0,
    fleesCount: 0,
  };
}

function normalizePhraseText(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

function normalizePhraseKey(text: string): string {
  return normalizePhraseText(text).toLowerCase().replace(/ё/g, 'е');
}

function mergeUniqueStrings(
  existing: readonly string[],
  added: readonly string[] | undefined,
  maxItems: number,
  removed?: readonly string[],
  evictFirst?: readonly string[],
): readonly string[] {
  const removedKeys = new Set(
    (removed ?? []).map((item) => normalizePhraseKey(item)).filter(Boolean),
  );
  const evictFirstKeys = new Set(
    (evictFirst ?? []).map((item) => normalizePhraseKey(item)).filter(Boolean),
  );

  const result: string[] = [];
  const seenKeys = new Set<string>();

  for (const raw of existing) {
    const clean = normalizePhraseText(raw);
    if (!clean) continue;
    const key = normalizePhraseKey(clean);
    if (removedKeys.has(key) || seenKeys.has(key)) continue;
    seenKeys.add(key);
    result.push(clean);
  }

  for (const raw of added ?? []) {
    const clean = normalizePhraseText(raw);
    if (!clean) continue;
    const key = normalizePhraseKey(clean);
    if (removedKeys.has(key) || seenKeys.has(key)) continue;
    seenKeys.add(key);
    result.push(clean);
  }

  while (result.length > maxItems) {
    const evictIdx =
      evictFirstKeys.size > 0
        ? result.findIndex((item) => evictFirstKeys.has(normalizePhraseKey(item)))
        : -1;
    if (evictIdx !== -1) {
      result.splice(evictIdx, 1);
    } else {
      result.shift();
    }
  }
  return result;
}

/**
 * Помечает улику/кодовое слово как уже применённую (в `clue_required` или против уязвимости босса),
 * чтобы при заполнении 12/12 слотов старые отработанные зацепки вытеснялись раньше неиспользованных.
 */
export function recordUsedClue(
  usedClues: readonly string[] | undefined,
  clue: string | undefined,
): readonly string[] {
  const clean = clue ? normalizePhraseText(clue) : '';
  if (!clean) {
    return usedClues ?? [];
  }
  return mergeUniqueStrings(usedClues ?? [], [clean], MAX_CLUES * 4);
}

/**
 * Детерминированно обновляет «Память летописи» (сквозные якоря мира и ключевые факты)
 * и список открытых улик/кодовых слов с дедупликацией и соблюдением лимитов (Задача T078).
 * При переполнении 12 слотов улик первыми вытесняются уже использованные улики (`usedClues`).
 */
export function applyChronicleUpdates(
  state: Pick<GameState, 'chronicleMemory' | 'clues' | 'usedClues'>,
  updates?: Pick<
    ParagraphEffects,
    'worldAnchorsAdded' | 'chronicleFactsAdded' | 'cluesAdded' | 'cluesRemoved'
  >,
): {
  readonly chronicleMemory: ChronicleMemory;
  readonly clues: readonly string[];
} {
  const prevMemory = state.chronicleMemory ?? createEmptyChronicleMemory();
  const prevClues = state.clues ?? [];

  if (!updates) {
    return {
      chronicleMemory: prevMemory,
      clues: prevClues,
    };
  }

  // Сквозные якоря мира сохраняют первые фундаментальные опоры книги без вытеснения новыми
  const mergedAnchors = mergeUniqueStrings(
    prevMemory.worldAnchors,
    updates.worldAnchorsAdded,
    MAX_WORLD_ANCHORS + 16,
  ).slice(0, MAX_WORLD_ANCHORS);

  const mergedKeyFacts = mergeUniqueStrings(
    prevMemory.keyFacts,
    updates.chronicleFactsAdded,
    MAX_CHRONICLE_KEY_FACTS,
  );

  const mergedClues = mergeUniqueStrings(
    prevClues,
    updates.cluesAdded,
    MAX_CLUES,
    updates.cluesRemoved,
    state.usedClues,
  );

  return {
    chronicleMemory: {
      worldAnchors: mergedAnchors,
      keyFacts: mergedKeyFacts,
    },
    clues: mergedClues,
  };
}

/**
 * Подсчитывает количество уникальных сквозных якорей мира в офлайн-книге.
 */
export function countBookUniqueWorldAnchors(
  book: Pick<OfflineBookDefinition, 'paragraphsMap'> | null | undefined,
): number {
  if (!book) return 0;
  const seen = new Set<string>();
  for (const paragraph of Object.values(book.paragraphsMap)) {
    for (const rawAnchor of paragraph.effects?.worldAnchorsAdded ?? []) {
      const key = normalizePhraseKey(rawAnchor);
      if (key) {
        seen.add(key);
      }
    }
  }
  return seen.size;
}

/**
 * Обрезает превью параграфа для «Путевого дневника» по границе целого слова
 * с очисткой висячей пунктуации и добавлением многоточия.
 */
export function formatDiarySummary(
  rawText: string,
  maxLength = 128,
): string {
  const normalized = rawText.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  if (normalized.length <= maxLength) {
    return normalized;
  }

  const slice = normalized.slice(0, maxLength);
  const lastSpace = slice.lastIndexOf(' ');
  const cutIndex = lastSpace >= Math.floor(maxLength * 0.45) ? lastSpace : maxLength;
  const trimmed = slice
    .slice(0, cutIndex)
    .replace(/[\s,;:\-—–]+$/u, '')
    .trim();

  if (!trimmed) {
    return `${normalized.slice(0, maxLength).trim()}…`;
  }
  if (/[.!?…]$/u.test(trimmed)) {
    return trimmed;
  }
  return `${trimmed}…`;
}

/**
 * Подчищает ранее сохранённые превью «Путевого дневника», если они были обрезаны посередине слова.
 */
export function normalizeDiarySummaryForDisplay(summary: string): string {
  const normalized = summary.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  if (/[.!?…]$/u.test(normalized)) {
    return normalized;
  }
  if (normalized.length >= 110) {
    const lastSpace = normalized.lastIndexOf(' ');
    const cleanHead =
      lastSpace >= 60
        ? normalized.slice(0, lastSpace).replace(/[\s,;:\-—–]+$/u, '').trim()
        : normalized.replace(/[\s,;:\-—–]+$/u, '').trim();
    return cleanHead ? `${cleanHead}…` : normalized;
  }
  return normalized;
}

export type EquipmentSlotCategory =
  | 'weapon'
  | 'armor'
  | 'shield'
  | 'backpack'
  | 'flask'
  | null;

export function createDefaultEquippedGear(): HeroEquipmentSlots {
  return {
    weapon: 'Меч',
    armor: 'Кожаный доспех',
    shield: null,
    hasBackpack: true,
    hasFlask: true,
  };
}

/**
 * Распознаёт пассивные боевые и защитные модификаторы именного снаряжения по названию (Задача T079).
 * Обычные стартовые предметы («Меч», «Кожаный доспех») бонусов не дают.
 */
export function inferItemModifiers(itemName: string): InventoryItemModifiers | undefined {
  const norm = normalizeItemName(itemName);
  if (!norm || norm === 'меч' || norm === 'кожаный доспех' || norm === 'рюкзак' || norm === 'фляга') {
    return undefined;
  }
  if (norm.includes('свиток')) {
    return undefined;
  }

  let attackBonus = 0;
  let armorBonus = 0;
  let luckThresholdBonus = 0;

  if (
    norm.includes('рунный клинок') ||
    norm.includes('клинок') ||
    norm.includes('огненный меч') ||
    norm.includes('меч света') ||
    norm.includes('зачарованный меч') ||
    norm.includes('серебряный палаш') ||
    norm.includes('волшебный посох') ||
    norm.includes('боевой топор')
  ) {
    attackBonus = 1;
  }

  if (
    norm.includes('щит предков') ||
    norm.includes('стальной щит') ||
    norm.includes('рунный щит') ||
    norm.includes('кольчуг') ||
    norm.includes('латн') ||
    norm.includes('мифрилов') ||
    norm.includes('панцир')
  ) {
    armorBonus = 1;
  }

  if (
    norm.includes('амулет удачи') ||
    norm.includes('талисман удачи') ||
    norm.includes('кольцо фортуны') ||
    norm.includes('благословенный медальон') ||
    norm.includes('четырехлист') ||
    norm.includes('клевер') ||
    norm.includes('перо феникса')
  ) {
    luckThresholdBonus = 1;
  }

  if (attackBonus === 0 && armorBonus === 0 && luckThresholdBonus === 0) {
    return undefined;
  }

  return {
    ...(attackBonus > 0 ? { attackBonus } : {}),
    ...(armorBonus > 0 ? { armorBonus } : {}),
    ...(luckThresholdBonus > 0 ? { luckThresholdBonus } : {}),
  };
}

function isStarterWeaponName(normalized: string): boolean {
  return (
    normalized === 'меч' ||
    normalized === 'оружие' ||
    normalized === 'стальной меч' ||
    normalized === 'обычный меч'
  );
}

function isStarterArmorName(normalized: string): boolean {
  return (
    normalized === 'кожаный доспех' ||
    normalized === 'доспех' ||
    normalized === 'броня'
  );
}

/**
 * Классифицирует предмет по слотам походной выкладки героя (Спецификация 011, T123):
 * оружие, доспех, щит, рюкзак, фляга или null (функциональный предмет/свиток/амулет для списка находок).
 */
export function classifyEquipmentSlotItem(itemName: string): EquipmentSlotCategory {
  const norm = normalizeItemName(itemName);
  if (!norm) return null;
  if (norm.includes('свиток')) return null;

  if (isStarterWeaponName(norm)) return 'weapon';
  if (isStarterArmorName(norm)) return 'armor';
  if (norm === 'рюкзак' || norm === 'походный рюкзак') return 'backpack';
  if (norm === 'фляга' || norm === 'фляга с водой') return 'flask';

  if (
    norm.includes('щит предков') ||
    norm.includes('стальной щит') ||
    norm.includes('рунный щит') ||
    norm === 'щит' ||
    /(^|[\s«"(])щит($|[\s»"),.])/i.test(norm)
  ) {
    return 'shield';
  }

  if (
    norm.includes('кольчуг') ||
    norm.includes('латн') ||
    norm.includes('мифрилов') ||
    norm.includes('панцир')
  ) {
    return 'armor';
  }

  const mods = inferItemModifiers(itemName);
  if ((mods?.attackBonus ?? 0) > 0) {
    return 'weapon';
  }

  return null;
}

export function sanitizeInventoryItemModifiers(
  raw?: InventoryItemModifiers | null,
): InventoryItemModifiers | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const attackBonus =
    typeof raw.attackBonus === 'number' && Number.isFinite(raw.attackBonus)
      ? clamp(Math.round(raw.attackBonus), 0, MAX_EQUIPMENT_ATTACK_BONUS)
      : 0;
  const armorBonus =
    typeof raw.armorBonus === 'number' && Number.isFinite(raw.armorBonus)
      ? clamp(Math.round(raw.armorBonus), 0, MAX_EQUIPMENT_ARMOR_BONUS)
      : 0;
  const luckThresholdBonus =
    typeof raw.luckThresholdBonus === 'number' && Number.isFinite(raw.luckThresholdBonus)
      ? clamp(Math.round(raw.luckThresholdBonus), 0, MAX_EQUIPMENT_LUCK_THRESHOLD_BONUS)
      : 0;

  if (attackBonus === 0 && armorBonus === 0 && luckThresholdBonus === 0) {
    return undefined;
  }

  return {
    ...(attackBonus > 0 ? { attackBonus } : {}),
    ...(armorBonus > 0 ? { armorBonus } : {}),
    ...(luckThresholdBonus > 0 ? { luckThresholdBonus } : {}),
  };
}

export function sanitizeConsumableEffects(
  raw?: ConsumableEffects | null,
): ConsumableEffects | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const staminaDelta =
    typeof raw.staminaDelta === 'number' && Number.isFinite(raw.staminaDelta)
      ? clamp(Math.round(raw.staminaDelta), 0, 12)
      : 0;
  const luckDelta =
    typeof raw.luckDelta === 'number' && Number.isFinite(raw.luckDelta)
      ? clamp(Math.round(raw.luckDelta), 0, 4)
      : 0;
  const skillDelta =
    typeof raw.skillDelta === 'number' && Number.isFinite(raw.skillDelta)
      ? clamp(Math.round(raw.skillDelta), 0, 2)
      : 0;

  if (staminaDelta === 0 && luckDelta === 0 && skillDelta === 0) {
    return undefined;
  }

  return {
    ...(staminaDelta > 0 ? { staminaDelta } : {}),
    ...(luckDelta > 0 ? { luckDelta } : {}),
    ...(skillDelta > 0 ? { skillDelta } : {}),
    ...(raw.combatUsable === true ? { combatUsable: true } : {}),
  };
}

const CONSUMABLE_ITEM_KEYWORD_PATTERN =
  /зелье|эликсир|настойк|бальзам|отвар|склянк|противояд|лекарств|микстур|нектар|целебн|мазь|живая вода/i;

/**
 * Распознаёт расходуемый предмет (зелье, эликсир, настойка, противоядие и др.)
 * по явным полям от AI или по названию, исключая боевые свитки и экипировку.
 */
export function resolveConsumableEffects(
  item: Pick<InventoryItem, 'name' | 'isConsumable' | 'consumableEffect'>,
): ConsumableEffects | undefined {
  const explicit = sanitizeConsumableEffects(item.consumableEffect);
  if (explicit) {
    return explicit;
  }

  const norm = normalizeItemName(item.name);
  if (
    !norm ||
    norm.includes('свиток') ||
    norm === 'меч' ||
    norm === 'кожаный доспех' ||
    norm === 'рюкзак' ||
    norm === 'фляга'
  ) {
    return undefined;
  }

  if (classifyEquipmentSlotItem(item.name) !== null) {
    return undefined;
  }

  const matchedKeyword = CONSUMABLE_ITEM_KEYWORD_PATTERN.test(norm);
  if (!matchedKeyword && item.isConsumable !== true) {
    return undefined;
  }

  if (/удач|фортун/i.test(norm)) {
    return { luckDelta: 2, staminaDelta: 1 };
  }
  if (/мастер|силы|ярост/i.test(norm)) {
    return {
      skillDelta: 1,
      ...(/боев|ярост/i.test(norm) ? { combatUsable: true } : {}),
    };
  }
  if (/противояд/i.test(norm)) {
    return { staminaDelta: 3 };
  }

  const staminaRestore = /больш|мощн|нектар|живая вода/i.test(norm)
    ? 6
    : PROVISION_HEAL_AMOUNT;
  return {
    staminaDelta: staminaRestore,
    ...(/боев/i.test(norm) ? { combatUsable: true } : {}),
  };
}

export function formatConsumableEffectSummary(effect: ConsumableEffects): string {
  const parts: string[] = [];
  if ((effect.staminaDelta ?? 0) > 0) {
    parts.push(`+${effect.staminaDelta} Выносл.`);
  }
  if ((effect.luckDelta ?? 0) > 0) {
    parts.push(`+${effect.luckDelta} Удача`);
  }
  if ((effect.skillDelta ?? 0) > 0) {
    parts.push(`+${effect.skillDelta} Маст.`);
  }
  return parts.join(', ') || `+${PROVISION_HEAL_AMOUNT} Выносл.`;
}

export function canUseConsumableItem(
  state: GameState,
  item: Pick<InventoryItem, 'name' | 'isConsumable' | 'consumableEffect'>,
): boolean {
  if (state.hero.stamina.current <= 0 || state.currentParagraph?.isEnding) {
    return false;
  }
  const effect = resolveConsumableEffects(item);
  if (!effect) {
    return false;
  }
  const isInCombat =
    state.phase === 'combat' || state.combat?.status === 'ongoing';
  if (isInCombat && !effect.combatUsable) {
    return false;
  }

  const restoresStamina =
    (effect.staminaDelta ?? 0) > 0 &&
    state.hero.stamina.current < state.hero.stamina.max;
  const restoresLuck =
    (effect.luckDelta ?? 0) > 0 &&
    state.hero.luck.current < state.hero.luck.max;
  const restoresSkill =
    (effect.skillDelta ?? 0) > 0 &&
    state.hero.skill.current < state.hero.skill.max;

  return restoresStamina || restoresLuck || restoresSkill;
}

/**
 * Суммирует активные пассивные бонусы снаряжения (как из рюкзака, так и из слотов экипировки)
 * с жёсткими капами баланса 2d6 (Задачи T079, T123).
 */
export function computeEquipmentBonuses(
  inventory: readonly InventoryItem[] = [],
  equippedGear?: HeroEquipmentSlots,
): EquipmentBonuses {
  let attackBonus = 0;
  let armorBonus = 0;
  let luckThresholdBonus = 0;
  const countedNames = new Set<string>();

  for (const item of inventory) {
    const norm = normalizeItemName(item.name);
    if (norm) {
      countedNames.add(norm);
    }
    const mods = item.modifiers ?? inferItemModifiers(item.name);
    if (!mods) continue;
    attackBonus += Math.max(0, Math.round(mods.attackBonus ?? 0));
    armorBonus += Math.max(0, Math.round(mods.armorBonus ?? 0));
    luckThresholdBonus += Math.max(0, Math.round(mods.luckThresholdBonus ?? 0));
  }

  if (equippedGear) {
    const slotEntries: Array<{
      readonly name: string | null;
      readonly explicit?: InventoryItemModifiers;
    }> = [
      { name: equippedGear.weapon, explicit: equippedGear.weaponModifiers },
      { name: equippedGear.armor, explicit: equippedGear.armorModifiers },
      { name: equippedGear.shield, explicit: equippedGear.shieldModifiers },
    ];
    for (const slot of slotEntries) {
      if (!slot.name) continue;
      const norm = normalizeItemName(slot.name);
      if (!norm || countedNames.has(norm)) continue;
      countedNames.add(norm);
      const mods = slot.explicit ?? inferItemModifiers(slot.name);
      if (!mods) continue;
      attackBonus += Math.max(0, Math.round(mods.attackBonus ?? 0));
      armorBonus += Math.max(0, Math.round(mods.armorBonus ?? 0));
      luckThresholdBonus += Math.max(0, Math.round(mods.luckThresholdBonus ?? 0));
    }
  }

  return {
    attackBonus: clamp(attackBonus, 0, MAX_EQUIPMENT_ATTACK_BONUS),
    armorBonus: clamp(armorBonus, 0, MAX_EQUIPMENT_ARMOR_BONUS),
    luckThresholdBonus: clamp(luckThresholdBonus, 0, MAX_EQUIPMENT_LUCK_THRESHOLD_BONUS),
  };
}

/**
 * Случайно выбирает одно из 4 стартовых происхождений героя при броске костей судьбы.
 */
export function pickRandomHeroOrigin(
  rng: RandomGenerator = Math.random,
): HeroOriginId {
  if (HERO_ORIGIN_LIST.length === 0) {
    return 'duelist';
  }
  const index = pickDeckIndex(HERO_ORIGIN_LIST.length, rng);
  return HERO_ORIGIN_LIST[index]?.id ?? 'duelist';
}

/**
 * Генерация стартовых характеристик героя по канону классических книг-игр с учётом происхождения (Задачи T079, T123):
 * - Мастерство = 1d6 + 6 (7..12)
 * - Выносливость = 2d6 + 12 (14..24)
 * - Удача = 1d6 + 6 (7..12)
 * + базовая экипировка в equippedGear, чистый стартовый рюкзак (или 1 боевой свиток для Ученика мага),
 *   3 провизии (+1 для Следопыта) и 10 золота.
 */
export function rollInitialHeroStats(
  rng: RandomGenerator = Math.random,
  origin: HeroOriginId = 'duelist',
): InitialHeroRollDetails {
  const safeOrigin: HeroOriginId = origin in HERO_ORIGINS ? origin : 'duelist';
  const originDef = HERO_ORIGINS[safeOrigin];

  const skillDie = rollDie(rng);
  const staminaRoll = roll2d6(rng);
  const luckDie = rollDie(rng);

  const skillValue = skillDie + 6;
  const staminaValue = staminaRoll.total + 12;
  const luckValue = luckDie + 6;

  const equippedGear = createDefaultEquippedGear();
  const inventory: InventoryItem[] = [];

  if (originDef.startsWithRandomScroll && BATTLE_SCROLL_CATALOG.length > 0) {
    const scrollIdx = pickDeckIndex(BATTLE_SCROLL_CATALOG.length, rng);
    const chosenScroll = BATTLE_SCROLL_CATALOG[scrollIdx] ?? BATTLE_SCROLL_CATALOG[0];
    inventory.push({
      id: `starter-${chosenScroll.id}`,
      name: chosenScroll.name,
      description: chosenScroll.effectSummary,
      isQuestItem: false,
    });
  }

  const hero: HeroStats = {
    skill: { current: skillValue, max: skillValue },
    stamina: { current: staminaValue, max: staminaValue },
    luck: { current: luckValue, max: luckValue },
    gold: STARTER_GOLD,
    provisions: STARTER_PROVISIONS + originDef.extraProvisions,
  };

  return {
    hero,
    inventory,
    equippedGear,
    origin: safeOrigin,
    rolls: {
      skillDie,
      staminaDice: staminaRoll.dice,
      luckDie,
    },
  };
}

export const MIN_ILLUSTRATION_INTERVAL = 10;
export const MAX_ILLUSTRATION_INTERVAL = 15;

/**
 * Выбирает случайный интервал (от 10 до 15 пройденных параграфов включительно)
 * до следующей внутренней книжной гравюры (Задача T041, Спецификация 003 § 4).
 */
export function rollNextIllustrationInterval(
  rng: RandomGenerator = Math.random,
): number {
  const raw = rng();
  const safeRatio = Number.isFinite(raw) ? clamp(raw, 0, 0.999999999) : 0;
  const span = MAX_ILLUSTRATION_INTERVAL - MIN_ILLUSTRATION_INTERVAL + 1;
  return MIN_ILLUSTRATION_INTERVAL + Math.floor(safeRatio * span);
}

/**
 * Вычисляет, должна ли генерироваться панорамная гравюра для открываемого параграфа,
 * и возвращает обновлённый счётчик шагов до следующей иллюстрации (Задачи T041, T050):
 * - Стартовый параграф (§ 1) всегда получает панорамную гравюру по умолчанию.
 * - При каждом переходе в новый Акт (на первом параграфе Акта II, III, IV и V)
 *   панорамная гравюра генерируется обязательно (вне зависимости от currentStepsRemaining),
 *   счётчик сбрасывается на новый случайный интервал 10..15, а для Актов IV и V
 *   автоматически выставляется forceMajorEvent = true (цветная панорамная вклейка).
 * - Внутри одного Акта гравюра генерируется при достижении конца интервала (remaining <= 1).
 */
export function evaluateParagraphIllustrationSchedule(params: {
  readonly paragraphNumber: number;
  readonly isFirstParagraph?: boolean;
  readonly isEnding?: EndingType | boolean;
  readonly currentStepsRemaining?: number;
  readonly previousAct?: StoryActId;
  readonly nextAct?: StoryActId;
  readonly previousVisitedCount?: number;
  readonly nextVisitedCount?: number;
  readonly rng?: RandomGenerator;
}): {
  readonly shouldGenerate: boolean;
  readonly nextStepsRemaining: number;
  readonly actTransition: StoryActId | null;
  readonly forceMajorEvent: boolean;
} {
  const rng = params.rng ?? Math.random;
  if (params.paragraphNumber === 1 || params.isFirstParagraph === true) {
    return {
      shouldGenerate: true,
      nextStepsRemaining: rollNextIllustrationInterval(rng),
      actTransition: 1,
      forceMajorEvent: false,
    };
  }

  const prevAct: StoryActId | undefined =
    params.previousAct ??
    (typeof params.previousVisitedCount === 'number'
      ? resolveStoryAct(params.previousVisitedCount).id
      : undefined);

  const targetAct: StoryActId | undefined =
    params.nextAct ??
    (typeof params.nextVisitedCount === 'number'
      ? resolveStoryAct(params.nextVisitedCount).id
      : undefined);

  const hasActTransition =
    prevAct !== undefined && targetAct !== undefined && targetAct > prevAct;

  if (
    params.isEnding === 'victory' ||
    params.isEnding === 'defeat' ||
    params.isEnding === true
  ) {
    return {
      shouldGenerate: true,
      nextStepsRemaining: rollNextIllustrationInterval(rng),
      actTransition: hasActTransition && targetAct ? targetAct : null,
      forceMajorEvent: Boolean(hasActTransition && targetAct && targetAct >= 4),
    };
  }

  if (hasActTransition && targetAct) {
    return {
      shouldGenerate: true,
      nextStepsRemaining: rollNextIllustrationInterval(rng),
      actTransition: targetAct,
      forceMajorEvent: targetAct >= 4,
    };
  }

  const remaining =
    typeof params.currentStepsRemaining === 'number' &&
    Number.isFinite(params.currentStepsRemaining) &&
    params.currentStepsRemaining >= 1
      ? Math.round(params.currentStepsRemaining)
      : rollNextIllustrationInterval(rng);

  if (remaining <= 1) {
    return {
      shouldGenerate: true,
      nextStepsRemaining: rollNextIllustrationInterval(rng),
      actTransition: null,
      forceMajorEvent: false,
    };
  }

  return {
    shouldGenerate: false,
    nextStepsRemaining: remaining - 1,
    actTransition: null,
    forceMajorEvent: false,
  };
}

/**
 * Встроенная коллекция из 16 панорамных чёрно-белых тушевых гравюр и книжных заставок (Задача T072, Спецификация 006 § 3–4).
 * Используется для мгновенной бесшовной подстановки иллюстраций на бесплатном тарифе API или офлайн.
 */
export const BUILTIN_PARAGRAPH_ENGRAVINGS: readonly BuiltinParagraphEngraving[] = [
  {
    id: 'engraving-01',
    url: '/engravings/engraving-01.jpg',
    title: 'Горный перевал и древняя каменная тропа в тумане',
    keywords: ['гор', 'перевал', 'троп', 'скал', 'туман', 'дорог', 'ущель', 'хребет', 'вершин', 'mountain', 'pass', 'cliff', 'mist', 'path'],
  },
  {
    id: 'engraving-02',
    url: '/engravings/engraving-02.jpg',
    title: 'Стол в таверне со свечой, кружкой, свитком карты и игральными костями',
    keywords: ['таверн', 'трактир', 'стол', 'свеч', 'кружк', 'карт', 'кост', 'постоял', 'пир', 'tavern', 'inn', 'candle', 'map', 'dice', 'table'],
  },
  {
    id: 'engraving-03',
    url: '/engravings/engraving-03.jpg',
    title: 'Раскрытый походный рюкзак с фонарём, флягой, верёвкой, ключом и кинжалом',
    keywords: ['рюкзак', 'фонар', 'фляг', 'веревк', 'верёвк', 'привал', 'снаряжен', 'провизи', 'котомк', 'backpack', 'lantern', 'rope', 'flask', 'camp'],
  },
  {
    id: 'engraving-04',
    url: '/engravings/engraving-04.jpg',
    title: 'Сводчатый подземный коридор с факелами на стенах и кованой решёткой',
    keywords: ['коридор', 'подземел', 'факел', 'решетк', 'решётк', 'свод', 'катакомб', 'туннел', 'темниц', 'каземат', 'corridor', 'dungeon', 'torch', 'portcullis', 'gate'],
  },
  {
    id: 'engraving-05',
    url: '/engravings/engraving-05.jpg',
    title: 'Старинные фолианты, чернильница с пером, песочные часы и астролябия',
    keywords: ['фолиант', 'книг', 'библиотек', 'чернил', 'пер', 'астроляб', 'скриптор', 'летопис', 'архив', 'чарод', 'маг', 'tome', 'book', 'library', 'quill', 'astrolabe', 'study'],
  },
  {
    id: 'engraving-06',
    url: '/engravings/engraving-06.jpg',
    title: 'Дремучий ночной лес с узловатыми дубами, камнями с рунами и лунным светом',
    keywords: ['лес', 'дуб', 'чащ', 'дерев', 'рун', 'лун', 'рощ', 'болот', 'топь', 'forest', 'woods', 'oak', 'rune', 'moon', 'swamp'],
  },
  {
    id: 'engraving-07',
    url: '/engravings/engraving-07.jpg',
    title: 'Заброшенный каменный мост через бурную реку у подножия скал',
    keywords: ['мост', 'рек', 'переправ', 'поток', 'пропаст', 'берег', 'вод', 'bridge', 'river', 'gorge', 'crossing', 'stream'],
  },
  {
    id: 'engraving-08',
    url: '/engravings/engraving-08.jpg',
    title: 'Средневековый оружейный натюрморт: меч в ножнах, щит, колчан и шлем',
    keywords: ['меч', 'щит', 'шлем', 'колчан', 'оружи', 'арсенал', 'доспех', 'клин', 'страж', 'бой', 'воин', 'sword', 'shield', 'helmet', 'armor', 'weapon', 'guard'],
  },
  {
    id: 'engraving-09',
    url: '/engravings/engraving-09.jpg',
    title: 'Таинственный алтарь с чашей огня и древними барельефами',
    keywords: ['алтар', 'храм', 'святилищ', 'чаш', 'огн', 'плам', 'барельеф', 'ритуал', 'жертвенник', 'altar', 'shrine', 'temple', 'flame', 'brazier'],
  },
  {
    id: 'engraving-10',
    url: '/engravings/engraving-10.jpg',
    title: 'Панорама средневекового города с остроконечными крышами и башнями на закате',
    keywords: ['город', 'башн', 'крыш', 'крепост', 'замок', 'цитадел', 'ворот', 'стен', 'улиц', 'площад', 'city', 'town', 'tower', 'castle', 'fortress', 'skyline'],
  },
  {
    id: 'engraving-11',
    url: '/engravings/engraving-11.jpg',
    title: 'Сундук, окованный железом, связка старинных ключей и россыпь золотых монет',
    keywords: ['сундук', 'ключ', 'монет', 'золот', 'сокровищ', 'тайник', 'клад', 'замок', 'chest', 'key', 'coin', 'gold', 'treasure'],
  },
  {
    id: 'engraving-12',
    url: '/engravings/engraving-12.jpg',
    title: 'Классический книжный орнамент-заставка с переплетёнными ветвями, грифонами и компасом',
    keywords: ['грифон', 'компас', 'ветв', 'странств', 'путешеств', 'griffin', 'compass', 'ornament'],
  },
  {
    id: 'engraving-13',
    url: '/engravings/engraving-13.jpg',
    title: 'Широкая винтажная книжная заставка-орнамент с переплетённым дубовым листом, желудями и центральным щитом',
    keywords: ['герб', 'рыцар', 'желуд', 'лист', 'доблест', 'crest', 'heraldic', 'acorn'],
  },
  {
    id: 'engraving-14',
    url: '/engravings/engraving-14.jpg',
    title: 'Симметричный средневековый геометрический и кельтский плетёный орнамент-фриз с узлами и звёздами',
    keywords: ['узор', 'плетен', 'звезд', 'звёзд', 'символ', 'знак', 'печать', 'knot', 'star', 'pattern'],
  },
  {
    id: 'engraving-15',
    url: '/engravings/engraving-15.jpg',
    title: 'Барочный типографский орнамент-виньетка с акантовыми завитками, песочными часами и раскрытым свитком',
    keywords: ['свиток', 'час', 'врем', 'судьб', 'пророчеств', 'хроник', 'scroll', 'hourglass', 'fate'],
  },
  {
    id: 'engraving-16',
    url: '/engravings/engraving-16.jpg',
    title: 'Готический архитектурный орнамент-бордюр со стрельчатыми арками, горгульями и розой ветров в центре',
    keywords: ['арк', 'готич', 'горгул', 'собор', 'колонн', 'зал', 'Черной Крепости', 'Чёрной Крепости', 'arch', 'gargoyle', 'gothic', 'hall'],
  },
  {
    id: 'engraving-17',
    url: '/engravings/engraving-17.jpg',
    title: 'Броненосный паровой колёсный парусник в штормовом проливе среди рифов',
    keywords: [
      'катер',
      'пароход',
      'парусник',
      'корабл',
      'судн',
      'бриг',
      'палуб',
      'борт',
      'мачт',
      'колёс',
      'колес',
      'шторм',
      'волн',
      'пролив',
      'фарватер',
      'абордаж',
      'кальмар',
      'steamship',
      'vessel',
      'deck',
      'storm',
      'sea',
    ],
  },
  {
    id: 'engraving-18',
    url: '/engravings/engraving-18.jpg',
    title: 'Туманная портовая гавань с причалом, паровыми кранами и прибрежным маяком',
    keywords: [
      'гаван',
      'порт',
      'причал',
      'пристан',
      'пирс',
      'маяк',
      'мол',
      'верф',
      'док',
      'лоцман',
      'кран',
      'якор',
      'канат',
      'швартов',
      'harbor',
      'harbour',
      'lighthouse',
      'dock',
      'pier',
      'wharf',
    ],
  },
  {
    id: 'engraving-19',
    url: '/engravings/engraving-19.jpg',
    title: 'Скалистый остров-архипелаг с рифами, остовом парохода и сигнальным костром',
    keywords: [
      'архипелаг',
      'остров',
      'атолл',
      'риф',
      'отмел',
      'бухт',
      'мыс',
      'обломк',
      'крушени',
      'остов',
      'сигнальн',
      'костр',
      'прилив',
      'archipelago',
      'island',
      'reef',
      'shipwreck',
      'shore',
    ],
  },
  {
    id: 'engraving-20',
    url: '/engravings/engraving-20.jpg',
    title: 'Латунный батискаф и тяжёлый медный водолазный скафандр у затонувших колонн',
    keywords: [
      'батискаф',
      'скафандр',
      'водолаз',
      'подводн',
      'погружен',
      'дно',
      'глуб',
      'иллюминатор',
      'кессон',
      'шлем',
      'латун',
      'наутилус',
      'bathysphere',
      'diver',
      'diving',
      'underwater',
      'subsea',
    ],
  },
  {
    id: 'engraving-21',
    url: '/engravings/engraving-21.jpg',
    title: 'Машинное отделение с паровыми котлами, медными трубами, манометрами и шестернями',
    keywords: [
      'котл',
      'котел',
      'котельн',
      'манометр',
      'шестер',
      'шестёр',
      'клапан',
      'труб',
      'паров',
      'пар',
      'топк',
      'механик',
      'машинн',
      'трюм',
      'штольн',
      'шлюз',
      'boiler',
      'steam',
      'gear',
      'valve',
      'engine',
      'pressure',
    ],
  },
  {
    id: 'engraving-22',
    url: '/engravings/engraving-22.jpg',
    title: 'Затонувший эллинг и подводная бездна с якорными цепями и силуэтом левиафана',
    keywords: [
      'эллинг',
      'бездн',
      'пучин',
      'левиафан',
      'спрут',
      'разлом',
      'затоплен',
      'некропол',
      'собор котлов',
      'котловин',
      'abyss',
      'leviathan',
      'sunken',
      'shipyard',
      'trench',
    ],
  },
];

/**
 * Выбирает подходящую по смыслу панорамную гравюру из встроенной коллекции BUILTIN_PARAGRAPH_ENGRAVINGS,
 * исключая уже показанные в текущем прохождении (usedEngravingIds), чтобы гравюры не повторялись подряд (Задача T072).
 * Если все гравюры из пула уже были показаны, пул сбрасывается с исключением последней показанной гравюры.
 */
export function pickNextBuiltinEngraving(
  paragraph: Pick<
    StoryParagraph,
    'number' | 'title' | 'content' | 'illustrationPrompt'
  >,
  usedEngravingIds: readonly string[] = [],
  rng: RandomGenerator = Math.random,
): {
  readonly engravingId: string;
  readonly url: string;
  readonly nextUsedEngravingIds: readonly string[];
} {
  const validIds = new Set(BUILTIN_PARAGRAPH_ENGRAVINGS.map((e) => e.id));
  const cleanUsed = usedEngravingIds.filter((id) => validIds.has(id));
  const usedSet = new Set(cleanUsed);

  let baseUsed: readonly string[] = cleanUsed;
  let available = BUILTIN_PARAGRAPH_ENGRAVINGS.filter((item) => !usedSet.has(item.id));

  if (available.length === 0) {
    const lastShownId = cleanUsed.length > 0 ? cleanUsed[cleanUsed.length - 1] : null;
    baseUsed = lastShownId ? [lastShownId] : [];
    available = BUILTIN_PARAGRAPH_ENGRAVINGS.filter((item) => item.id !== lastShownId);
  }

  const combinedText = [
    paragraph.title ?? '',
    ...(paragraph.content ?? []),
    paragraph.illustrationPrompt ?? '',
  ]
    .join(' ')
    .toLowerCase();

  let maxScore = 0;
  const scored = available.map((item) => {
    let score = 0;
    for (const kw of item.keywords) {
      if (combinedText.includes(kw.toLowerCase())) {
        score += 1;
      }
    }
    if (score > maxScore) {
      maxScore = score;
    }
    return { item, score };
  });

  const bestCandidates =
    maxScore > 0
      ? scored.filter((entry) => entry.score === maxScore).map((entry) => entry.item)
      : available;

  const pickIdx = pickDeckIndex(bestCandidates.length, rng);
  const picked = bestCandidates[pickIdx] ?? available[0] ?? BUILTIN_PARAGRAPH_ENGRAVINGS[0];

  return {
    engravingId: picked.id,
    url: picked.url,
    nextUsedEngravingIds: [...baseUsed, picked.id],
  };
}

/**
 * 4 универсальные панорамные гравюры исходов (Спецификация 006 § 5, Спецификация 008):
 * изолированы от случайного пула engraving-01..16 и подставляются только для финалов,
 * смертельных ловушек и гибели в схватке с врагом.
 */
export const OUTCOME_ENGRAVINGS: Readonly<
  Record<OutcomeEngravingKind, BuiltinParagraphEngraving>
> = {
  trap: {
    id: 'ending-trap',
    url: '/engravings/ending-trap.jpg',
    title: 'Сработавшая западня и разбитый фонарь',
    keywords: ['ловушк', 'западн', 'капкан', 'шлюз', 'маятник', 'яд', 'обвал', 'trap'],
  },
  combat_defeat: {
    id: 'ending-combat',
    url: '/engravings/ending-combat.jpg',
    title: 'Переломленный меч на расколотом щите',
    keywords: ['бой', 'схватк', 'враг', 'клинок', 'щит', 'пал', 'combat', 'duel'],
  },
  story_defeat: {
    id: 'ending-defeat',
    url: '/engravings/ending-defeat.jpg',
    title: 'Разбитые песочные часы и огарок свечи',
    keywords: ['провал', 'поражен', 'утрат', 'тьма', 'плен', 'проигрыш', 'defeat'],
  },
  victory: {
    id: 'ending-victory',
    url: '/engravings/ending-victory.jpg',
    title: 'Свиток хроники и клинок в лавровом венке под восходом солнца',
    keywords: ['побед', 'триумф', 'рассвет', 'лавра', 'свиток', 'слава', 'victory'],
  },
};

export type OutcomeEngravingTheme = 'classic' | 'maritime';

/**
 * Морской стимпанк-набор из 4 канонических гравюр исходов (Спецификация 013):
 * дополняет базовую четвёрку для «Архипелага Железного Прилива» и морских стимпанк-книг,
 * сохраняя классические гравюры исходов для Томов I–III.
 */
export const MARITIME_OUTCOME_ENGRAVINGS: Readonly<
  Record<OutcomeEngravingKind, BuiltinParagraphEngraving>
> = {
  trap: {
    id: 'ending-sea-trap',
    url: '/engravings/ending-sea-trap.jpg',
    title: 'Прорванный паропровод, сорванный клапан шлюза и треснувший иллюминатор',
    keywords: ['ловушк', 'шлюз', 'клапан', 'паропровод', 'манометр', 'иллюминатор', 'мина', 'trap'],
  },
  combat_defeat: {
    id: 'ending-sea-combat',
    url: '/engravings/ending-sea-combat.jpg',
    title: 'Переломленный палаш и помятый медный водолазный шлем на палубе',
    keywords: ['бой', 'палаш', 'гарпун', 'шлем', 'водолаз', 'палуб', 'combat', 'duel'],
  },
  story_defeat: {
    id: 'ending-sea-defeat',
    url: '/engravings/ending-sea-defeat.jpg',
    title: 'Треснувший барометр, сломанный секстант и погасший маяк на горизонте',
    keywords: ['провал', 'барометр', 'секстант', 'лоцман', 'маяк', 'туман', 'defeat'],
  },
  victory: {
    id: 'ending-sea-victory',
    url: '/engravings/ending-sea-victory.jpg',
    title: 'Целый абордажный палаш и компас в лаврах под светом Белого Маяка',
    keywords: ['побед', 'триумф', 'компас', 'маяк', 'рассвет', 'палаш', 'victory'],
  },
};

const MARITIME_THEME_REGEX =
  /iron-tide|архипелаг|железн\S*\s+прилив|батискаф|подводн\S*\s+верф|бел\S*\s+маяк|пароход|броненос|стимпанк|водолаз|левиафан|шлюз|катер/i;

export function resolveOutcomeEngravingTheme(
  quest?: Pick<QuestPassport, 'id' | 'offlineBookId' | 'title' | 'premise'> | null,
): OutcomeEngravingTheme {
  if (!quest) {
    return 'classic';
  }
  const combined = `${quest.offlineBookId ?? ''} ${quest.id ?? ''} ${quest.title ?? ''} ${quest.premise ?? ''}`;
  return MARITIME_THEME_REGEX.test(combined) ? 'maritime' : 'classic';
}

export const UNIVERSAL_COMBAT_NECROLOGUES = [
  {
    id: 'combat-duel-fatal',
    title: 'Павший клинок',
    buildParagraphs: (enemyName: string): readonly [string, string] => [
      `Последний выпад противника («${enemyName}») пробивает вашу защиту, и холод мгновенно разливается по жилам. Ослабевшие пальцы разжимаются, роняя оружие наземь, а шум схватки сменяется глухой, вязкой тишиной.`,
      'Ваш путь обрывается на пороге несвершённого замысла — донести начатое до последней страницы предстоит кому-то другому.',
    ],
  },
  {
    id: 'combat-exhaustion-fatal',
    title: 'Исход неравной схватки',
    buildParagraphs: (enemyName: string): readonly [string, string] => [
      `Вы держитесь до последнего вздоха, но накопленные раны и усталость берут верх. После очередного тяжёлого столкновения с противником («${enemyName}») колени подгибаются, в глазах темнеет, и земля уходит из-под ног.`,
      'Над полем схватки опускается мгла, а летопись вашего странствия обрывается на полуслове.',
    ],
  },
  {
    id: 'combat-flee-fatal',
    title: 'Роковое отступление',
    buildParagraphs: (enemyName: string): readonly [string, string] => [
      `Попытка разорвать дистанцию оборачивается роковым промедлением: противник («${enemyName}») настигает вас прежде, чем удаётся укрыться. Резкая боль обрывает бег и дыхание, и тьма быстро смыкается над вами.`,
      'Странствие завершается на полпути, не дойдя до развязки.',
    ],
  },
] as const;

export const CULMINATION_BOSS_NECROLOGUE = {
  id: 'combat-culmination-boss-fatal',
  title: 'Павший на пороге разгадки',
  buildNeutralParagraphs: (enemyName: string): readonly [string, string] => [
    `Решающая схватка с главным противником («${enemyName}») обрывается смертельным выпадом у самой цели похода. Клинок выскальзывает из немеющих пальцев, а каменные своды глухо отзываются последним эхом так и не завершённого поединка.`,
    'Вы дошли до самого сердца тайны и почти коснулись разгадки, но последняя страница этой летописи остаётся недописанной — завершить начатое предстоит уже другому путнику.',
  ],
  buildChronicleParagraphs: (enemyName: string): readonly [string, string] => [
    `Решающая схватка с главным противником («${enemyName}») обрывается смертельным выпадом у самой цели похода. Из пробитого ремня на каменные плиты со звоном выкатывается старый медный жетон дознавателя Ордена Ночных Фонарей, тускнея в сгущающейся тени.`,
    'Хроника Ордена Ночных Фонарей сохранит вашу клятву до конца: вы дошли до самого порога разгадки, но перевернуть последнюю страницу суждено уже следующему дознавателю.',
  ],
  buildParagraphs: (
    enemyName: string,
    options?: { readonly isOfflineChronicleHero?: boolean },
  ): readonly [string, string] =>
    options?.isOfflineChronicleHero
      ? CULMINATION_BOSS_NECROLOGUE.buildChronicleParagraphs(enemyName)
      : CULMINATION_BOSS_NECROLOGUE.buildNeutralParagraphs(enemyName),
} as const;

function normalizeMatchText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»"'`.,:;!?()—–-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeMatchWords(normalized: string): string[] {
  return normalized
    .split(' ')
    .map((word) => word.trim())
    .filter((word) => word.length >= 3);
}

const RUSSIAN_ENDING_SUFFIXES = [
  'ами',
  'ями',
  'ого',
  'его',
  'ому',
  'ему',
  'ыми',
  'ими',
  'ая',
  'яя',
  'ое',
  'ее',
  'ые',
  'ие',
  'ой',
  'ей',
  'ом',
  'ем',
  'ах',
  'ях',
  'ов',
  'ев',
  'а',
  'я',
  'о',
  'е',
  'ы',
  'и',
  'у',
  'ю',
  'ь',
] as const;

function stemRussianWord(word: string): string {
  for (const suffix of RUSSIAN_ENDING_SUFFIXES) {
    if (word.endsWith(suffix) && word.length - suffix.length >= 3) {
      return word.slice(0, word.length - suffix.length);
    }
  }
  return word;
}

function tokensSemanticallyMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const stemA = stemRussianWord(a);
  const stemB = stemRussianWord(b);
  if (stemA === stemB && stemA.length >= 3) {
    return true;
  }
  if (a.length >= 5 && b.length >= 5) {
    const prefixLen = Math.min(5, a.length - 1, b.length - 1);
    if (prefixLen >= 4 && a.slice(0, prefixLen) === b.slice(0, prefixLen)) {
      return true;
    }
  }
  if (a.length >= 4 && b.length >= 4 && a.slice(0, 4) === b.slice(0, 4)) {
    return true;
  }
  return false;
}

const GENERIC_BOSS_TOKENS = new Set<string>([
  'лорд',
  'владыка',
  'архимаг',
  'капитан',
  'страж',
  'рыцарь',
  'мастер',
  'повелитель',
  'верховный',
  'темный',
  'черный',
  'древний',
  'старый',
  'бледный',
  'тень',
  'призрак',
  'голем',
  'король',
  'хранитель',
  'некромант',
  'паломник',
  'лоцман',
  'антагонист',
  'главный',
]);

/**
 * Проверяет, относится ли предыстория героя в паспорте квеста к хронике Ордена Ночных Фонарей.
 */
export function isOfflineChronicleBackstory(
  questPassport?: Pick<QuestPassport, 'actsPlan'> | null,
): boolean {
  const backstory = questPassport?.actsPlan?.heroBackstory?.trim() ?? '';
  if (!backstory) return false;
  const normalized = normalizeMatchText(backstory);
  return /орден[а-я]*\s+ночных\s+фонарей/i.test(normalized);
}

/**
 * Определяет, является ли противник главным финальным боссом кульминации (55+ шагов).
 */
export function isFinalBossEnemy(
  enemy: Enemy | null | undefined,
  options?: {
    readonly visitedCount?: number;
    readonly actsPlan?: StoryActsPlan;
  },
): boolean {
  if (!enemy) return false;
  if (
    typeof options?.visitedCount !== 'number' ||
    options.visitedCount < MIN_PARAGRAPHS_FOR_VICTORY
  ) {
    return false;
  }
  if (enemy.canFlee === false) {
    return true;
  }
  const rawBoss = options.actsPlan?.finalBoss?.trim() ?? '';
  const rawEnemy = enemy.name?.trim() ?? '';
  if (!rawBoss || !rawEnemy) {
    return false;
  }

  const normBoss = normalizeMatchText(rawBoss);
  const normEnemy = normalizeMatchText(rawEnemy);
  if (!normBoss || !normEnemy) {
    return false;
  }
  if (
    normEnemy === normBoss ||
    (normEnemy.length >= 4 && normBoss.includes(normEnemy)) ||
    (normBoss.length >= 4 && normEnemy.includes(normBoss))
  ) {
    return true;
  }

  const bossTokens = tokenizeMatchWords(normBoss);
  const enemyTokens = tokenizeMatchWords(normEnemy);
  if (bossTokens.length === 0 || enemyTokens.length === 0) {
    return false;
  }

  const matchedBossTokens = bossTokens.filter((bt) =>
    enemyTokens.some((et) => tokensSemanticallyMatch(bt, et)),
  );
  if (matchedBossTokens.length >= 2) {
    return true;
  }
  if (matchedBossTokens.length === 1) {
    const token = matchedBossTokens[0];
    if (
      !GENERIC_BOSS_TOKENS.has(token) &&
      (bossTokens.length === 1 || enemyTokens.length === 1 || token.length >= 5)
    ) {
      return true;
    }
  }
  return false;
}

const CLUE_FILLER_TOKENS = new Set<string>([
  'улика',
  'улики',
  'тайное',
  'тайный',
  'тайная',
  'слово',
  'пароль',
  'шифр',
  'ключ',
  'слабость',
  'уязвимость',
  'знание',
  'секрет',
  'код',
]);

/**
 * Притягивает перефразированную моделью уязвимость enemy.weaknessClue к точной строке из массива clues.
 */
export function resolveCanonicalWeaknessClue(
  rawWeaknessClue: string | null | undefined,
  clues?: readonly string[],
): string | undefined {
  const trimmed = typeof rawWeaknessClue === 'string' ? rawWeaknessClue.trim() : '';
  if (!trimmed) {
    return undefined;
  }
  if (!clues || clues.length === 0) {
    return trimmed;
  }

  const normRaw = normalizeMatchText(trimmed);
  if (!normRaw) {
    return trimmed;
  }

  for (const clue of clues) {
    if (normalizeMatchText(clue) === normRaw) {
      return clue;
    }
  }

  let bestContainmentClue: string | null = null;
  let bestContainmentLen = -1;
  for (const clue of clues) {
    const normClue = normalizeMatchText(clue);
    if (!normClue || normClue.length < 4) continue;
    if (normRaw.includes(normClue) || normClue.includes(normRaw)) {
      if (normClue.length > bestContainmentLen) {
        bestContainmentLen = normClue.length;
        bestContainmentClue = clue;
      }
    }
  }
  if (bestContainmentClue) {
    return bestContainmentClue;
  }

  const rawTokens = tokenizeMatchWords(normRaw);
  if (rawTokens.length === 0) {
    return trimmed;
  }

  let bestScore = 0;
  let bestMatches = 0;
  let bestLength = -1;
  let bestCandidate: string | null = null;

  for (const clue of clues) {
    const normClue = normalizeMatchText(clue);
    const allClueTokens = tokenizeMatchWords(normClue);
    if (allClueTokens.length === 0) continue;

    const significantTokens = allClueTokens.filter((t) => !CLUE_FILLER_TOKENS.has(t));
    const tokensToCheck =
      significantTokens.length > 0 ? significantTokens : allClueTokens;

    let matched = 0;
    for (const ct of tokensToCheck) {
      if (rawTokens.some((rt) => tokensSemanticallyMatch(ct, rt))) {
        matched += 1;
      }
    }

    const score = matched / tokensToCheck.length;
    const isStrongMatch =
      score >= 0.5 &&
      (matched >= 2 || score >= 0.8 || (tokensToCheck.length === 1 && matched === 1));

    if (
      isStrongMatch &&
      (score > bestScore ||
        (score === bestScore &&
          (matched > bestMatches ||
            (matched === bestMatches && normClue.length > bestLength))))
    ) {
      bestScore = score;
      bestMatches = matched;
      bestLength = normClue.length;
      bestCandidate = clue;
    }
  }

  return bestCandidate ?? trimmed;
}

const TRAP_HINT_REGEX =
  /ловуш|западн|капкан|шлюз|маятник|газ|яд|обвал|пропаст|бездн|шип|плит|механизм|водоворот|trap|pit|gas|pendulum/i;

/**
 * Определяет семантический вид гравюры исхода для финального параграфа.
 */
export function resolveOutcomeEngravingKind(
  paragraph: Pick<StoryParagraph, 'isEnding' | 'endingCause' | 'title' | 'content'> | null | undefined,
  options?: { readonly visitedCount?: number },
): OutcomeEngravingKind | null {
  if (!paragraph || !paragraph.isEnding) {
    return null;
  }
  if (paragraph.isEnding === 'victory') {
    return 'victory';
  }
  if (paragraph.endingCause === 'combat_defeat') {
    return 'combat_defeat';
  }
  if (paragraph.endingCause === 'trap') {
    return 'trap';
  }
  if (paragraph.endingCause === 'defeat') {
    return 'story_defeat';
  }
  if (
    typeof options?.visitedCount === 'number' &&
    options.visitedCount < MIN_PARAGRAPHS_FOR_VICTORY
  ) {
    return 'trap';
  }
  const combinedText = `${paragraph.title ?? ''} ${paragraph.content.join(' ')}`;
  if (TRAP_HINT_REGEX.test(combinedText)) {
    return 'trap';
  }
  return 'story_defeat';
}

export function resolveOutcomeEngraving(
  kind: OutcomeEngravingKind,
  themeOrQuest:
    | OutcomeEngravingTheme
    | Pick<QuestPassport, 'id' | 'offlineBookId' | 'title' | 'premise'>
    | null = 'classic',
): BuiltinParagraphEngraving {
  const theme: OutcomeEngravingTheme =
    typeof themeOrQuest === 'string'
      ? themeOrQuest
      : resolveOutcomeEngravingTheme(themeOrQuest);
  return theme === 'maritime'
    ? MARITIME_OUTCOME_ENGRAVINGS[kind]
    : OUTCOME_ENGRAVINGS[kind];
}

/**
 * Формирует универсальный краткий параграф-некролог без контекста сеттинга
 * для гибели от врага (в раундах боя, при попытке отступления или от финального босса кульминации).
 */
export function buildCombatDefeatNecrologue(
  combat: CombatState,
  paragraphNumber: number,
  options?: {
    readonly illustrationUrl?: string;
    readonly visitedCount?: number;
    readonly isFinalBoss?: boolean;
    readonly isOfflineChronicleHero?: boolean;
  },
): StoryParagraph {
  const combatHistory = Array.isArray(combat.history) ? combat.history : [];
  const lastRound =
    combatHistory.length > 0
      ? combatHistory[combatHistory.length - 1]
      : undefined;
  const diedWhileFleeing = Boolean(
    lastRound &&
      lastRound.heroAttackStrength === 0 &&
      lastRound.heroDamageTaken > 0 &&
      typeof lastRound.summary === 'string' &&
      lastRound.summary.toLowerCase().includes('отступ'),
  );

  const enemyName =
    typeof combat.enemy?.name === 'string' && combat.enemy.name.trim()
      ? combat.enemy.name.trim()
      : 'Неизвестный противник';
  const roundCount =
    typeof combat.round === 'number' && Number.isFinite(combat.round)
      ? combat.round
      : 1;

  const isCulminationBoss =
    !diedWhileFleeing &&
    (options?.isFinalBoss ??
      isFinalBossEnemy(combat.enemy, { visitedCount: options?.visitedCount }));

  const title = isCulminationBoss
    ? CULMINATION_BOSS_NECROLOGUE.title
    : (
        diedWhileFleeing
          ? UNIVERSAL_COMBAT_NECROLOGUES[2]
          : UNIVERSAL_COMBAT_NECROLOGUES[
              Math.abs(paragraphNumber + roundCount + enemyName.length) % 2
            ] ?? UNIVERSAL_COMBAT_NECROLOGUES[0]
      ).title;

  const content = isCulminationBoss
    ? [
        ...CULMINATION_BOSS_NECROLOGUE.buildParagraphs(enemyName, {
          isOfflineChronicleHero: Boolean(options?.isOfflineChronicleHero),
        }),
      ]
    : [
        ...(
          diedWhileFleeing
            ? UNIVERSAL_COMBAT_NECROLOGUES[2]
            : UNIVERSAL_COMBAT_NECROLOGUES[
                Math.abs(paragraphNumber + roundCount + enemyName.length) % 2
              ] ?? UNIVERSAL_COMBAT_NECROLOGUES[0]
        ).buildParagraphs(enemyName),
      ];

  return {
    number: paragraphNumber,
    title,
    content,
    choices: [],
    isEnding: 'defeat',
    endingCause: 'combat_defeat',
    isMajorEvent: true,
    illustrationPrompt: `A broadsword snapped in half across a split wooden shield and fallen traveler cloak after a mortal combat encounter with ${enemyName}, vintage fantasy woodcut engraving, no text`,
    ...(options?.illustrationUrl
      ? { illustrationUrl: options.illustrationUrl }
      : {}),
  };
}


/**
 * Создаёт начальное состояние новой игровой партии (с учётом происхождения героя и Памяти летописи).
 */
export function createInitialGameState(
  questPassport: QuestPassport = DEFAULT_QUEST_PRESETS[0],
  rng: RandomGenerator = Math.random,
  origin: HeroOriginId = 'duelist',
): GameState {
  const {
    hero,
    inventory,
    equippedGear,
    origin: resolvedOrigin,
  } = rollInitialHeroStats(rng, origin);
  return {
    phase: 'title',
    questPassport,
    hero,
    inventory,
    equippedGear: equippedGear ?? createDefaultEquippedGear(),
    currentParagraph: null,
    history: [],
    combat: null,
    diceLog: [],
    lastCheckResult: null,
    stepsUntilNextIllustration: rollNextIllustrationInterval(rng),
    currentAct: 1,
    paragraphsSinceLastCombat: 0,
    usedEngravingIds: [],
    chronicleMemory: createEmptyChronicleMemory(),
    clues: [],
    usedClues: [],
    heroOrigin: resolvedOrigin,
    originAbilityUsed: false,
    finalBossDefeated: false,
    adventureMetrics: createEmptyAdventureMetrics(),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Проверка Удачи:
 * - Бросается 2d6.
 * - Если сумма <= (текущая Удача + бонус порога от амулетов) и текущая Удача > 0, проверка успешна.
 * - После каждой проверки текущий показатель Удачи уменьшается на 1 (не ниже 0).
 */
export function testLuck(
  hero: HeroStats,
  rng: RandomGenerator = Math.random,
  options?: { readonly inventory?: readonly InventoryItem[] },
): StatCheckOutcome {
  const { dice, total } = roll2d6(rng);
  const luckBonus = options?.inventory
    ? computeEquipmentBonuses(options.inventory).luckThresholdBonus
    : 0;
  const effectiveTargetLuck = hero.luck.current + luckBonus;
  const success = hero.luck.current > 0 && total <= effectiveTargetLuck;
  const nextLuckCurrent = Math.max(0, hero.luck.current - 1);

  const updatedHero: HeroStats = {
    ...hero,
    luck: {
      ...hero.luck,
      current: nextLuckCurrent,
    },
  };

  const bonusLabel = luckBonus > 0 ? ` (+${luckBonus} от амулета)` : '';
  const result: CheckResult = {
    type: 'luck',
    success,
    roll: dice,
    rollTotal: total,
    targetValue: effectiveTargetLuck,
    details: success
      ? `Удача улыбнулась вам! Выпало ${total} (при пороге ${effectiveTargetLuck}${bonusLabel}). Удача снижена до ${nextLuckCurrent}.`
      : `Удача отвернулась! Выпало ${total} (требовалось не более ${effectiveTargetLuck}${bonusLabel}). Удача снижена до ${nextLuckCurrent}.`,
  };

  return {
    hero: updatedHero,
    result,
  };
}

/**
 * Проверка Мастерства:
 * - Бросается 2d6.
 * - Если сумма <= (текущее Мастерство + бонус происхождения), проверка успешна.
 * - Мастерство при проверке не расходуется.
 */
export function testSkill(
  hero: HeroStats,
  rng: RandomGenerator = Math.random,
  options?: { readonly heroOrigin?: HeroOriginId },
): StatCheckOutcome {
  const { dice, total } = roll2d6(rng);
  const originBonus =
    options?.heroOrigin && options.heroOrigin in HERO_ORIGINS
      ? HERO_ORIGINS[options.heroOrigin].skillCheckBonus
      : 0;
  const targetSkill = hero.skill.current + originBonus;
  const success = total <= targetSkill;
  const bonusLabel = originBonus > 0 ? ` (+${originBonus} «Следопыт»)` : '';

  const result: CheckResult = {
    type: 'skill',
    success,
    roll: dice,
    rollTotal: total,
    targetValue: targetSkill,
    details: success
      ? `Проверка Мастерства успешна! Выпало ${total} (при Мастерстве ${targetSkill}${bonusLabel}).`
      : `Проверка Мастерства провалена! Выпало ${total} (требовалось не более ${targetSkill}${bonusLabel}).`,
  };

  return {
    hero,
    result,
  };
}

/**
 * Инициализация состояния пошагового боя («Лист схватки»).
 */
export function initCombatState(
  enemy: Enemy,
  victoryTargetParagraph: number,
): CombatState {
  const safeMaxStamina = Math.max(1, enemy.maxStamina || enemy.stamina);
  const safeStamina = clamp(enemy.stamina, 1, safeMaxStamina);

  return {
    enemy: {
      ...enemy,
      stamina: safeStamina,
      maxStamina: safeMaxStamina,
    },
    round: 0,
    history: [],
    canTestLuckThisRound: false,
    status: 'ongoing',
    victoryTargetParagraph,
    adaptationBonus: 0,
    lostRoundsCount: 0,
    enemySurrendered: false,
  };
}

function evaluateCombatStatus(heroStamina: number, enemyStamina: number): CombatStatus {
  if (heroStamina <= 0) {
    return 'defeat';
  }
  if (enemyStamina <= 0) {
    return 'victory';
  }
  return 'ongoing';
}

/**
 * Расчёт одного раунда боя с учётом черт врага, пассивных бонусов снаряжения и происхождения героя (Задача T080):
 * - Сила удара врага = 2d6 + Мастерство врага
 * - Сила удара героя = 2d6 + Мастерство героя + attackBonus экипировки + бонус Фехтовальщика в 1-м раунде
 * - Черты врага:
 *   - armored: обычный удар героя наносит 1 урон вместо 2
 *   - heavy_strike: удар врага наносит 3 урона вместо 2
 *   - regenerating: живой враг восстанавливает +1 Выносливости в конце каждого чётного раунда
 * - Прямая защита (armorBonus) снижает урон от удара врага на 1 (минимум до 1 урона).
 */
export function resolveCombatRound(
  hero: HeroStats,
  combatState: CombatState,
  rng: RandomGenerator = Math.random,
  options?: {
    readonly inventory?: readonly InventoryItem[];
    readonly heroOrigin?: HeroOriginId;
    readonly equippedGear?: HeroEquipmentSlots;
    readonly clues?: readonly string[];
  },
): CombatResolutionOutcome {
  if (combatState.status !== 'ongoing') {
    const lastRound =
      combatState.history[combatState.history.length - 1] ?? {
        round: combatState.round,
        heroRoll: [1, 1] as const,
        heroAttackStrength: hero.skill.current + 2,
        enemyRoll: [1, 1] as const,
        enemyAttackStrength: combatState.enemy.skill + 2,
        outcome: 'draw' as const,
        heroDamageTaken: 0,
        enemyDamageTaken: 0,
        summary: 'Схватка уже завершена.',
      };
    return {
      hero,
      combat: combatState,
      roundResult: lastRound,
    };
  }

  const nextRoundNumber = combatState.round + 1;
  const heroDice = roll2d6(rng);
  const enemyDice = roll2d6(rng);

  const equipBonuses = computeEquipmentBonuses(
    options?.inventory ?? [],
    options?.equippedGear,
  );
  const unarmedPenalty =
    options?.equippedGear && options.equippedGear.weapon === null ? -1 : 0;
  const originFirstRoundBonus =
    nextRoundNumber === 1 &&
    options?.heroOrigin &&
    options.heroOrigin in HERO_ORIGINS
      ? HERO_ORIGINS[options.heroOrigin].firstRoundAttackBonus
      : 0;

  const weaknessClueName = combatState.enemy.weaknessClue?.trim();
  const weaknessClueActive = Boolean(
    weaknessClueName && hasClue(options?.clues ?? [], weaknessClueName),
  );
  const clueVulnerabilityBonus = weaknessClueActive ? 1 : 0;

  const prevAdaptationBonus = Math.max(0, Math.round(combatState.adaptationBonus ?? 0));
  const prevLostRounds = Math.max(0, Math.round(combatState.lostRoundsCount ?? 0));

  const effectiveHeroBaseSkill =
    hero.skill.current +
    equipBonuses.attackBonus +
    unarmedPenalty +
    clueVulnerabilityBonus;

  const heroAttackStrength =
    heroDice.total +
    effectiveHeroBaseSkill +
    originFirstRoundBonus +
    prevAdaptationBonus;

  const trait = combatState.enemy.trait;
  const isEnemyAmbusherRound1 = trait === 'ambusher' && nextRoundNumber === 1;
  const isEnemyFrenziedActive = trait === 'frenzied' && combatState.enemy.stamina <= 3;
  const enemyTraitAttackBonus =
    (isEnemyAmbusherRound1 ? 1 : 0) + (isEnemyFrenziedActive ? 1 : 0);

  const enemyAttackStrength =
    enemyDice.total + combatState.enemy.skill + enemyTraitAttackBonus;

  let outcome: CombatRoundOutcome = 'draw';
  let heroDamageTaken = 0;
  let enemyDamageTaken = 0;
  let summary = '';

  if (heroAttackStrength > enemyAttackStrength) {
    outcome = 'hero_hit';
    const attackDiff = heroAttackStrength - enemyAttackStrength;
    const isCrushingBlow = attackDiff >= 5;
    const isArmorEffective = trait === 'armored' && !weaknessClueActive;
    const baseHitDamage = isArmorEffective
      ? isCrushingBlow
        ? 2
        : 1
      : isCrushingBlow
        ? 3
        : BASE_COMBAT_DAMAGE;
    const frenziedExtraDamage = isEnemyFrenziedActive ? 1 : 0;
    enemyDamageTaken = baseHitDamage + frenziedExtraDamage;

    const tags: string[] = [];
    if (isCrushingBlow) {
      tags.push(`сокрушительный перевес +${attackDiff}`);
    }
    if (isEnemyFrenziedActive) {
      tags.push('ослабленная защита яростного врага +1 урон');
    }

    if (isArmorEffective) {
      summary = `Раунд ${nextRoundNumber}: ваша сила удара ${heroAttackStrength} против ${enemyAttackStrength}. Крепкая броня врага смягчила удар (${enemyDamageTaken} урон${enemyDamageTaken === 1 ? '' : 'а'} Выносливости${tags.length > 0 ? `: ${tags.join(', ')}` : ''}).`;
    } else if (trait === 'armored' && weaknessClueActive) {
      summary = `Раунд ${nextRoundNumber}: ваша сила удара ${heroAttackStrength} против ${enemyAttackStrength}. Уязвимость «${weaknessClueName}» пробила броню врага (${enemyDamageTaken} урона Выносливости${tags.length > 0 ? `: ${tags.join(', ')}` : ''})!`;
    } else if (weaknessClueActive) {
      summary = `Раунд ${nextRoundNumber}: ваша сила удара ${heroAttackStrength} против ${enemyAttackStrength} (учтена уязвимость «${weaknessClueName}»). Вы ранили противника на ${enemyDamageTaken} Выносливости${tags.length > 0 ? ` (${tags.join(', ')})` : ''}!`;
    } else {
      summary = `Раунд ${nextRoundNumber}: ваша сила удара ${heroAttackStrength} против ${enemyAttackStrength}. Вы ранили противника на ${enemyDamageTaken} Выносливости${tags.length > 0 ? ` (${tags.join(', ')})` : ''}!`;
    }
  } else if (enemyAttackStrength > heroAttackStrength) {
    outcome = 'enemy_hit';
    const rawEnemyDamage = trait === 'heavy_strike' ? 3 : BASE_COMBAT_DAMAGE;
    heroDamageTaken = Math.max(1, rawEnemyDamage - equipBonuses.armorBonus);
    summary = `Раунд ${nextRoundNumber}: сила удара врага ${enemyAttackStrength} превысила вашу ${heroAttackStrength}. Вы теряете ${heroDamageTaken} Выносливости!`;
  } else {
    outcome = 'draw';
    summary = `Раунд ${nextRoundNumber}: клинки скрестились на равных (${heroAttackStrength} против ${enemyAttackStrength}). Оба бойца парировали удар.`;
  }

  const nextHeroStamina = Math.max(0, hero.stamina.current - heroDamageTaken);
  let nextEnemyStamina = Math.max(0, combatState.enemy.stamina - enemyDamageTaken);
  let enemyRegenerated = 0;

  if (
    trait === 'regenerating' &&
    nextEnemyStamina > 0 &&
    nextHeroStamina > 0 &&
    nextRoundNumber % 2 === 0 &&
    nextEnemyStamina < combatState.enemy.maxStamina
  ) {
    if (weaknessClueActive) {
      summary += ` Регенерация врага подавлена уязвимостью «${weaknessClueName}».`;
    } else {
      const healed = Math.min(1, combatState.enemy.maxStamina - nextEnemyStamina);
      nextEnemyStamina += healed;
      enemyRegenerated = healed;
      summary += ' Противник восстанавливает +1 Выносливости за счёт регенерации.';
    }
  }

  let status = evaluateCombatStatus(nextHeroStamina, nextEnemyStamina);
  let enemySurrendered = Boolean(combatState.enemySurrendered);

  if (
    trait === 'cowardly' &&
    nextHeroStamina > 0 &&
    nextEnemyStamina > 0 &&
    nextEnemyStamina <= 2
  ) {
    status = 'victory';
    enemySurrendered = true;
    summary += ' Противник в ужасе бросает оружие и спасается бегством (Выносливость ≤ 2)!';
  }

  const nextLostRoundsCount = prevLostRounds + (outcome === 'enemy_hit' ? 1 : 0);
  let nextAdaptationBonus = prevAdaptationBonus;
  let adaptationTriggered = false;

  if (
    status === 'ongoing' &&
    outcome === 'enemy_hit' &&
    nextLostRoundsCount % 2 === 0 &&
    combatState.enemy.skill - (effectiveHeroBaseSkill + prevAdaptationBonus) >= 3
  ) {
    nextAdaptationBonus = prevAdaptationBonus + 1;
    adaptationTriggered = true;
    summary += ' Вы изучили манеру боя противника: +1 к силе удара до конца схватки.';
  }

  const roundResult: CombatRoundResult = {
    round: nextRoundNumber,
    heroRoll: heroDice.dice,
    heroAttackStrength,
    enemyRoll: enemyDice.dice,
    enemyAttackStrength,
    outcome,
    heroDamageTaken,
    enemyDamageTaken,
    ...(enemyRegenerated > 0 ? { enemyRegenerated } : {}),
    ...(adaptationTriggered ? { adaptationTriggered: true } : {}),
    summary,
  };

  const updatedHero: HeroStats = {
    ...hero,
    stamina: {
      ...hero.stamina,
      current: nextHeroStamina,
    },
  };

  const canTestLuckThisRound =
    status === 'ongoing' && outcome !== 'draw' && updatedHero.luck.current > 0;

  const updatedCombat: CombatState = {
    ...combatState,
    enemy: {
      ...combatState.enemy,
      stamina: nextEnemyStamina,
    },
    round: nextRoundNumber,
    history: [...combatState.history, roundResult],
    canTestLuckThisRound,
    status,
    adaptationBonus: nextAdaptationBonus,
    lostRoundsCount: nextLostRoundsCount,
    enemySurrendered,
  };

  return {
    hero: updatedHero,
    combat: updatedCombat,
    roundResult,
  };
}

/**
 * Применение «Проверки Удачи» в бою к результату последнего раунда (с учётом черт врага и брони):
 * - Если герой нанёс удар ('hero_hit'):
 *   - Удача: удар становится критическим — итоговый урон врагу составляет 4 (даже против бронированного врага).
 *   - Неудача: удар оказался скользящим — итоговый урон врагу составляет 1.
 * - Если враг нанёс удар ('enemy_hit'):
 *   - Удача: урон врага снижается на 1 (с 2 до 1, с 3 до 2 или с 1 до 0).
 *   - Неудача: рана оказалась глубже, урон врага возрастает на +1 (с 2 до 3 или с 3 до 4).
 */
export function applyLuckInCombat(
  hero: HeroStats,
  combatState: CombatState,
  rng: RandomGenerator = Math.random,
  options?: { readonly inventory?: readonly InventoryItem[] },
): CombatResolutionOutcome {
  const lastIndex = combatState.history.length - 1;
  if (
    !combatState.canTestLuckThisRound ||
    lastIndex < 0 ||
    hero.luck.current <= 0
  ) {
    const fallbackRound =
      combatState.history[lastIndex] ?? {
        round: combatState.round,
        heroRoll: [1, 1] as const,
        heroAttackStrength: hero.skill.current + 2,
        enemyRoll: [1, 1] as const,
        enemyAttackStrength: combatState.enemy.skill + 2,
        outcome: 'draw' as const,
        heroDamageTaken: 0,
        enemyDamageTaken: 0,
        summary: 'Испытание Удачи в этом раунде недоступно.',
      };
    return {
      hero,
      combat: {
        ...combatState,
        canTestLuckThisRound: false,
      },
      roundResult: fallbackRound,
    };
  }

  const lastRound = combatState.history[lastIndex];
  const luckCheck = testLuck(hero, rng, { inventory: options?.inventory });
  let nextHeroStamina = luckCheck.hero.stamina.current;
  let nextEnemyStamina = combatState.enemy.stamina;
  let updatedHeroDamage = lastRound.heroDamageTaken;
  let updatedEnemyDamage = lastRound.enemyDamageTaken;
  let luckAppendix = '';

  if (lastRound.outcome === 'hero_hit') {
    if (luckCheck.result.success) {
      const targetDamage = LUCK_BOOSTED_COMBAT_DAMAGE;
      const extraDamage = Math.max(0, targetDamage - lastRound.enemyDamageTaken);
      nextEnemyStamina = Math.max(0, nextEnemyStamina - extraDamage);
      updatedEnemyDamage = targetDamage;
      luckAppendix = ` [Испытание Удачи: УСПЕХ (${luckCheck.result.rollTotal} ≤ ${luckCheck.result.targetValue}) — удар усилен до ${targetDamage} урона!]`;
    } else {
      const targetDamage = LUCK_WEAKENED_COMBAT_DAMAGE;
      const restored = Math.max(0, lastRound.enemyDamageTaken - targetDamage);
      nextEnemyStamina = clamp(
        nextEnemyStamina + restored,
        0,
        combatState.enemy.maxStamina,
      );
      updatedEnemyDamage = targetDamage;
      luckAppendix = ` [Испытание Удачи: ПРОВАЛ (${luckCheck.result.rollTotal} > ${luckCheck.result.targetValue}) — клинок лишь оцарапал врага на ${targetDamage} урон.]`;
    }
  } else if (lastRound.outcome === 'enemy_hit') {
    if (luckCheck.result.success) {
      const targetDamage =
        lastRound.heroDamageTaken <= 1
          ? 0
          : Math.max(LUCK_MITIGATED_ENEMY_DAMAGE, lastRound.heroDamageTaken - 1);
      const mitigated = Math.max(0, lastRound.heroDamageTaken - targetDamage);
      nextHeroStamina = clamp(
        nextHeroStamina + mitigated,
        0,
        luckCheck.hero.stamina.max,
      );
      updatedHeroDamage = targetDamage;
      luckAppendix = ` [Испытание Удачи: УСПЕХ (${luckCheck.result.rollTotal} ≤ ${luckCheck.result.targetValue}) — вы уклонились, снизив урон до ${targetDamage}!]`;
    } else {
      const targetDamage = lastRound.heroDamageTaken + 1;
      const extraPenalty = Math.max(0, targetDamage - lastRound.heroDamageTaken);
      nextHeroStamina = Math.max(0, nextHeroStamina - extraPenalty);
      updatedHeroDamage = targetDamage;
      luckAppendix = ` [Испытание Удачи: ПРОВАЛ (${luckCheck.result.rollTotal} > ${luckCheck.result.targetValue}) — удар врага оказался тяжёлым (${targetDamage} урона).]`;
    }
  }

  let nextStatus = evaluateCombatStatus(nextHeroStamina, nextEnemyStamina);
  let enemySurrendered = Boolean(combatState.enemySurrendered);

  if (
    combatState.enemy.trait === 'cowardly' &&
    nextHeroStamina > 0 &&
    nextEnemyStamina > 0 &&
    nextEnemyStamina <= 2
  ) {
    nextStatus = 'victory';
    enemySurrendered = true;
    luckAppendix +=
      ' Противник в ужасе бросает оружие и спасается бегством (Выносливость ≤ 2)!';
  }

  const updatedRoundResult: CombatRoundResult = {
    ...lastRound,
    heroDamageTaken: updatedHeroDamage,
    enemyDamageTaken: updatedEnemyDamage,
    luckTested: true,
    luckSuccess: luckCheck.result.success,
    summary: `${lastRound.summary}${luckAppendix}`,
  };

  const nextHistory = [...combatState.history];
  nextHistory[lastIndex] = updatedRoundResult;

  const updatedHero: HeroStats = {
    ...luckCheck.hero,
    stamina: {
      ...luckCheck.hero.stamina,
      current: nextHeroStamina,
    },
  };

  const updatedCombat: CombatState = {
    ...combatState,
    enemy: {
      ...combatState.enemy,
      stamina: nextEnemyStamina,
    },
    history: nextHistory,
    canTestLuckThisRound: false,
    status: nextStatus,
    enemySurrendered,
  };

  return {
    hero: updatedHero,
    combat: updatedCombat,
    roundResult: updatedRoundResult,
    luckCheckResult: luckCheck.result,
  };
}

/**
 * Применение одноразового боевого магического свитка в «Листе схватки» (Задачи T051, T080):
 * - Тратит 1 раунд боя, расходует свиток и срабатывает гарантированно.
 * - Игнорирует крепкую броню (`armored`), а по врагу с `fire_vulnerable` атакующие свитки наносят +2 урона.
 */
export function applyCombatScrollRound(
  state: GameState,
  scrollName: string,
): GameState {
  const combatState = state.combat;
  if (!combatState || combatState.status !== 'ongoing') {
    return state;
  }

  const targetNormalized = normalizeItemName(scrollName);
  const itemIndex = state.inventory.findIndex(
    (item) => normalizeItemName(item.name) === targetNormalized,
  );
  if (itemIndex < 0) {
    return state;
  }

  const inventoryItem = state.inventory[itemIndex];
  const scrollDef = resolveBattleScroll(inventoryItem.name);
  if (!scrollDef) {
    return state;
  }

  const nextRoundNumber = combatState.round + 1;
  const fireVulnerabilityBonus =
    combatState.enemy.trait === 'fire_vulnerable' && scrollDef.enemyStaminaDamage > 0
      ? 2
      : 0;
  const enemyDamageTaken = Math.max(
    0,
    scrollDef.enemyStaminaDamage + fireVulnerabilityBonus,
  );
  const nextEnemyStamina = Math.max(0, combatState.enemy.stamina - enemyDamageTaken);
  const nextEnemySkill = Math.max(
    4,
    combatState.enemy.skill - Math.max(0, scrollDef.enemySkillPenalty),
  );
  const actualSkillDrop = combatState.enemy.skill - nextEnemySkill;

  const nextHeroStamina = clamp(
    state.hero.stamina.current + Math.max(0, scrollDef.heroStaminaHeal),
    0,
    state.hero.stamina.max,
  );
  const actualHeroHeal = nextHeroStamina - state.hero.stamina.current;

  const effectParts: string[] = [];
  if (enemyDamageTaken > 0) {
    const bonusNote =
      fireVulnerabilityBonus > 0 ? ' (включая +2 за уязвимость к огню)' : '';
    effectParts.push(`враг теряет ${enemyDamageTaken} Выносливости${bonusNote}`);
  }
  if (actualSkillDrop > 0) {
    effectParts.push(`Мастерство врага снижено на ${actualSkillDrop} (до ${nextEnemySkill})`);
  }
  if (actualHeroHeal > 0) {
    effectParts.push(`Вы восстанавливаете +${actualHeroHeal} Выносливости`);
  }

  const effectDescription =
    effectParts.length > 0 ? effectParts.join(', ') : scrollDef.effectSummary;
  let summary = `Раунд ${nextRoundNumber}: Вы применили «${scrollDef.name}» — ${effectDescription}! Свиток рассыпался в пепел.`;

  const outcome: CombatRoundOutcome = enemyDamageTaken > 0 ? 'hero_hit' : 'draw';
  let nextStatus = evaluateCombatStatus(nextHeroStamina, nextEnemyStamina);
  let enemySurrendered = Boolean(combatState.enemySurrendered);

  if (
    combatState.enemy.trait === 'cowardly' &&
    nextHeroStamina > 0 &&
    nextEnemyStamina > 0 &&
    nextEnemyStamina <= 2
  ) {
    nextStatus = 'victory';
    enemySurrendered = true;
    summary += ' Противник в ужасе бросает оружие и спасается бегством (Выносливость ≤ 2)!';
  }

  const roundResult: CombatRoundResult = {
    round: nextRoundNumber,
    heroRoll: [6, 6],
    heroAttackStrength: state.hero.skill.current + 12,
    enemyRoll: [1, 1],
    enemyAttackStrength: nextEnemySkill + 2,
    outcome,
    heroDamageTaken: 0,
    enemyDamageTaken,
    scrollUsed: scrollDef.name,
    summary,
  };

  const nextInventory = state.inventory.filter((_, idx) => idx !== itemIndex);

  const updatedHero: HeroStats = {
    ...state.hero,
    stamina: {
      ...state.hero.stamina,
      current: nextHeroStamina,
    },
  };

  const updatedCombat: CombatState = {
    ...combatState,
    enemy: {
      ...combatState.enemy,
      skill: nextEnemySkill,
      stamina: nextEnemyStamina,
    },
    round: nextRoundNumber,
    history: [...combatState.history, roundResult],
    canTestLuckThisRound: false,
    status: nextStatus,
    enemySurrendered,
  };

  const prevMetrics = state.adventureMetrics ?? createEmptyAdventureMetrics();

  return {
    ...state,
    hero: updatedHero,
    inventory: nextInventory,
    combat: updatedCombat,
    adventureMetrics: {
      ...prevMetrics,
      scrollsUsed: prevMetrics.scrollsUsed + 1,
    },
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Побег из активной схватки (Задача T080):
 * - Недопустим при `enemy.canFlee === false` (финальные боссы / безысходные схватки).
 * - Стоит герою 2 ед. Выносливости. При падении до 0 наступает поражение (`gameover`).
 */
export function attemptFleeCombat(state: GameState): GameState {
  const combat = state.combat;
  if (!combat || combat.status !== 'ongoing' || combat.enemy.canFlee === false) {
    return state;
  }

  const nextRound = combat.round + 1;
  const nextHeroStamina = Math.max(
    0,
    state.hero.stamina.current - FLEE_COMBAT_STAMINA_PENALTY,
  );
  const survived = nextHeroStamina > 0;
  const prevMetrics = state.adventureMetrics ?? createEmptyAdventureMetrics();

  const fleeRound: CombatRoundResult = {
    round: nextRound,
    heroRoll: [1, 1],
    heroAttackStrength: 0,
    enemyRoll: [1, 1],
    enemyAttackStrength: 0,
    outcome: 'enemy_hit',
    heroDamageTaken: FLEE_COMBAT_STAMINA_PENALTY,
    enemyDamageTaken: 0,
    summary: survived
      ? `Раунд ${nextRound}: Вы разорвали дистанцию и отступили из боя, потеряв ${FLEE_COMBAT_STAMINA_PENALTY} Выносливости.`
      : `Раунд ${nextRound}: Вы попытались отступить, но удар вдогонку (-${FLEE_COMBAT_STAMINA_PENALTY} Выносливости) оказался роковым!`,
  };

  return {
    ...state,
    phase: survived ? state.phase : 'gameover',
    hero: {
      ...state.hero,
      stamina: {
        ...state.hero.stamina,
        current: nextHeroStamina,
      },
    },
    combat: {
      ...combat,
      round: nextRound,
      history: [...combat.history, fleeRound],
      canTestLuckThisRound: false,
      status: survived ? 'fled' : 'defeat',
    },
    adventureMetrics: {
      ...prevMetrics,
      fleesCount: prevMetrics.fleesCount + 1,
    },
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Проверяет, доступен ли одноразовый бесплатный переброс таланта «Счастливчика» (Задача T080).
 */
export function canUseLuckyReroll(state: Pick<GameState, 'heroOrigin' | 'originAbilityUsed'>): boolean {
  return state.heroOrigin === 'lucky_rogue' && state.originAbilityUsed !== true;
}

/**
 * Одноразовый бесплатный переброс последней проверки Удачи или Мастерства для «Счастливчика» (Задача T080).
 * Для проверки Удачи возвращает потраченную на неудачной попытке 1 ед. Удачи перед новым броском.
 */
export function rerollSkillOrLuckCheck(
  state: GameState,
  checkType: 'luck' | 'skill',
  rng: RandomGenerator = Math.random,
): {
  readonly state: GameState;
  readonly outcome: StatCheckOutcome;
} | null {
  if (!canUseLuckyReroll(state) || !state.lastCheckResult) {
    return null;
  }

  const baseHero: HeroStats =
    checkType === 'luck'
      ? {
          ...state.hero,
          luck: {
            ...state.hero.luck,
            current: Math.min(state.hero.luck.max, state.hero.luck.current + 1),
          },
        }
      : state.hero;

  const outcome =
    checkType === 'luck'
      ? testLuck(baseHero, rng, { inventory: state.inventory })
      : testSkill(baseHero, rng, { heroOrigin: state.heroOrigin });

  return {
    state: {
      ...state,
      hero: outcome.hero,
      lastCheckResult: outcome.result,
      originAbilityUsed: true,
      updatedAt: new Date().toISOString(),
    },
    outcome,
  };
}

/**
 * Одноразовый бесплатный переброс последнего обычного раунда схватки для «Счастливчика» (Задача T080).
 */
export function rerollLastCombatRound(
  state: GameState,
  rng: RandomGenerator = Math.random,
): {
  readonly state: GameState;
  readonly resolution: CombatResolutionOutcome;
} | null {
  const combat = state.combat;
  if (
    !canUseLuckyReroll(state) ||
    !combat ||
    combat.history.length === 0 ||
    combat.status === 'victory' ||
    combat.status === 'fled'
  ) {
    return null;
  }

  const lastRound = combat.history[combat.history.length - 1];
  if (lastRound.scrollUsed || lastRound.luckTested) {
    return null;
  }

  const restoredHeroStamina = clamp(
    state.hero.stamina.current + lastRound.heroDamageTaken,
    1,
    state.hero.stamina.max,
  );
  const restoredEnemyStamina = clamp(
    combat.enemy.stamina + lastRound.enemyDamageTaken - (lastRound.enemyRegenerated ?? 0),
    1,
    combat.enemy.maxStamina,
  );

  const revertedHero: HeroStats = {
    ...state.hero,
    stamina: {
      ...state.hero.stamina,
      current: restoredHeroStamina,
    },
  };

  const revertedCombat: CombatState = {
    ...combat,
    enemy: {
      ...combat.enemy,
      stamina: restoredEnemyStamina,
    },
    round: Math.max(0, combat.round - 1),
    history: combat.history.slice(0, -1),
    canTestLuckThisRound: false,
    status: 'ongoing',
    adaptationBonus: Math.max(
      0,
      (combat.adaptationBonus ?? 0) - (lastRound.adaptationTriggered ? 1 : 0),
    ),
    lostRoundsCount: Math.max(
      0,
      (combat.lostRoundsCount ?? 0) - (lastRound.outcome === 'enemy_hit' ? 1 : 0),
    ),
    enemySurrendered: false,
  };

  const resolution = resolveCombatRound(revertedHero, revertedCombat, rng, {
    inventory: state.inventory,
    heroOrigin: state.heroOrigin,
    equippedGear: state.equippedGear,
    clues: state.clues,
  });

  const nextPhase = resolution.combat.status === 'defeat' ? 'gameover' : 'combat';

  return {
    state: {
      ...state,
      phase: nextPhase,
      hero: resolution.hero,
      combat: resolution.combat,
      originAbilityUsed: true,
      updatedAt: new Date().toISOString(),
    },
    resolution,
  };
}

/**
 * Применение провизии:
 * - Недоступно во время активного боя (phase === 'combat').
 * - Требует provisions > 0 и stamina.current < stamina.max.
 * - Списывает 1 провизию и восстанавливает +4 Выносливости (но не выше максимума).
 */
export function consumeProvision(state: GameState): GameState {
  if (state.phase === 'combat' || state.combat?.status === 'ongoing') {
    return state;
  }
  if (
    state.hero.provisions <= 0 ||
    state.hero.stamina.current >= state.hero.stamina.max ||
    state.hero.stamina.current <= 0
  ) {
    return state;
  }

  const nextStamina = clamp(
    state.hero.stamina.current + PROVISION_HEAL_AMOUNT,
    0,
    state.hero.stamina.max,
  );

  return {
    ...state,
    hero: {
      ...state.hero,
      stamina: {
        ...state.hero.stamina,
        current: nextStamina,
      },
      provisions: state.hero.provisions - 1,
    },
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Применение расходуемого предмета из рюкзака (зелье, эликсир, бальзам, противоядие).
 */
export function consumeInventoryItem(
  state: GameState,
  itemNameOrId: string,
): GameState {
  const targetNorm = normalizeItemName(itemNameOrId);
  const itemIndex = state.inventory.findIndex(
    (item) =>
      item.id === itemNameOrId ||
      (targetNorm.length > 0 && normalizeItemName(item.name) === targetNorm),
  );
  if (itemIndex === -1) {
    return state;
  }

  const targetItem = state.inventory[itemIndex]!;
  if (!canUseConsumableItem(state, targetItem)) {
    return state;
  }

  const effect = resolveConsumableEffects(targetItem);
  if (!effect) {
    return state;
  }

  const nextStamina = clamp(
    state.hero.stamina.current + (effect.staminaDelta ?? 0),
    0,
    state.hero.stamina.max,
  );
  const nextLuck = clamp(
    state.hero.luck.current + (effect.luckDelta ?? 0),
    0,
    state.hero.luck.max,
  );
  const nextSkill = clamp(
    state.hero.skill.current + (effect.skillDelta ?? 0),
    1,
    state.hero.skill.max,
  );

  const nextInventory = [
    ...state.inventory.slice(0, itemIndex),
    ...state.inventory.slice(itemIndex + 1),
  ];

  return {
    ...state,
    hero: {
      ...state.hero,
      skill: {
        ...state.hero.skill,
        current: nextSkill,
      },
      stamina: {
        ...state.hero.stamina,
        current: nextStamina,
      },
      luck: {
        ...state.hero.luck,
        current: nextLuck,
      },
    },
    inventory: nextInventory,
    updatedAt: new Date().toISOString(),
  };
}

function applyItemRemovalToInventoryAndGear(
  inventory: readonly InventoryItem[],
  equippedGear: HeroEquipmentSlots,
  removedNames: readonly string[],
): {
  readonly inventory: InventoryItem[];
  readonly equippedGear: HeroEquipmentSlots;
  readonly gearChanged: boolean;
} {
  const removedNormalized = removedNames
    .map(normalizeItemName)
    .filter(Boolean);
  const removedSet = new Set(removedNormalized);

  const nextInventory = inventory.filter(
    (item) => !removedSet.has(normalizeItemName(item.name)),
  );

  let nextGear: HeroEquipmentSlots = { ...equippedGear };
  let gearChanged = false;

  for (const normRemoved of removedNormalized) {
    if (
      nextGear.weapon !== null &&
      (normalizeItemName(nextGear.weapon) === normRemoved ||
        normRemoved === 'меч' ||
        normRemoved === 'оружие')
    ) {
      nextGear = { ...nextGear, weapon: null, weaponModifiers: undefined };
      gearChanged = true;
    }
    if (
      nextGear.armor !== null &&
      (normalizeItemName(nextGear.armor) === normRemoved ||
        normRemoved === 'кожаный доспех' ||
        normRemoved === 'доспех' ||
        normRemoved === 'броня')
    ) {
      nextGear = { ...nextGear, armor: null, armorModifiers: undefined };
      gearChanged = true;
    }
    if (
      nextGear.shield !== null &&
      (normalizeItemName(nextGear.shield) === normRemoved ||
        normRemoved === 'щит')
    ) {
      nextGear = { ...nextGear, shield: null, shieldModifiers: undefined };
      gearChanged = true;
    }
    if (
      nextGear.hasBackpack &&
      (normRemoved === 'рюкзак' || normRemoved === 'походный рюкзак')
    ) {
      nextGear = { ...nextGear, hasBackpack: false };
      gearChanged = true;
    }
    if (
      nextGear.hasFlask &&
      (normRemoved === 'фляга' || normRemoved === 'фляга с водой')
    ) {
      nextGear = { ...nextGear, hasFlask: false };
      gearChanged = true;
    }
  }

  return {
    inventory: nextInventory,
    equippedGear: nextGear,
    gearChanged,
  };
}

/**
 * Применение эффектов параграфа (изменение текущих и начальных статов с жёсткими капами 14/28/14,
 * золота, провизии, слотов экипировки и предметов в рюкзаке — Задачи T005, T051, T123).
 */
export function applyParagraphEffects(
  state: GameState,
  effects?: ParagraphEffects,
): GameState {
  if (!effects) {
    return state;
  }

  const rawInitialSkillGain = clamp(Math.round(effects.initialSkillDelta ?? 0), 0, 2);
  const rawInitialStaminaGain = clamp(Math.round(effects.initialStaminaDelta ?? 0), 0, 2);
  const rawInitialLuckGain = clamp(Math.round(effects.initialLuckDelta ?? 0), 0, 2);

  const nextSkillMax = clamp(
    state.hero.skill.max + rawInitialSkillGain,
    1,
    MAX_HERO_INITIAL_SKILL,
  );
  const actualInitialSkillGain = nextSkillMax - state.hero.skill.max;

  const nextStaminaMax = clamp(
    state.hero.stamina.max + rawInitialStaminaGain,
    1,
    MAX_HERO_INITIAL_STAMINA,
  );
  const actualInitialStaminaGain = nextStaminaMax - state.hero.stamina.max;

  const nextLuckMax = clamp(
    state.hero.luck.max + rawInitialLuckGain,
    1,
    MAX_HERO_INITIAL_LUCK,
  );
  const actualInitialLuckGain = nextLuckMax - state.hero.luck.max;

  const nextSkill = clamp(
    state.hero.skill.current + actualInitialSkillGain + (effects.skillDelta ?? 0),
    1,
    nextSkillMax,
  );
  const nextStamina = clamp(
    state.hero.stamina.current + actualInitialStaminaGain + (effects.staminaDelta ?? 0),
    0,
    nextStaminaMax,
  );
  const nextLuck = clamp(
    state.hero.luck.current + actualInitialLuckGain + (effects.luckDelta ?? 0),
    0,
    nextLuckMax,
  );
  const nextGold = Math.max(0, state.hero.gold + (effects.goldDelta ?? 0));
  const nextProvisions = Math.max(
    0,
    state.hero.provisions + (effects.provisionsDelta ?? 0),
  );

  let nextGear: HeroEquipmentSlots = state.equippedGear
    ? { ...state.equippedGear }
    : createDefaultEquippedGear();
  let nextInventory: InventoryItem[] = [...state.inventory];

  if (effects.itemsRemoved && effects.itemsRemoved.length > 0) {
    const removalOutcome = applyItemRemovalToInventoryAndGear(
      nextInventory,
      nextGear,
      effects.itemsRemoved,
    );
    nextInventory = removalOutcome.inventory;
    nextGear = removalOutcome.equippedGear;
  }

  const modifierSpecByName = new Map<string, ItemModifierSpec>();
  for (const spec of effects.itemModifiers ?? []) {
    const specNorm = normalizeItemName(spec.itemName);
    if (specNorm) {
      modifierSpecByName.set(specNorm, spec);
    }
  }

  const mergeModifiersForItem = (
    itemName: string,
    spec?: ItemModifierSpec,
  ): InventoryItemModifiers | undefined => {
    const inferred = inferItemModifiers(itemName);
    if (!spec) {
      return inferred;
    }
    const explicit = sanitizeInventoryItemModifiers({
      attackBonus: spec.attackBonus,
      armorBonus: spec.armorBonus,
      luckThresholdBonus: spec.luckThresholdBonus,
    });
    if (!explicit) {
      return inferred;
    }
    return sanitizeInventoryItemModifiers({
      attackBonus: explicit.attackBonus ?? inferred?.attackBonus,
      armorBonus: explicit.armorBonus ?? inferred?.armorBonus,
      luckThresholdBonus: explicit.luckThresholdBonus ?? inferred?.luckThresholdBonus,
    });
  };

  const resolveSpecConsumable = (
    itemName: string,
    spec?: ItemModifierSpec,
  ): { isConsumable?: boolean; consumableEffect?: ConsumableEffects } => {
    const explicitEffect = sanitizeConsumableEffects(
      spec
        ? {
            staminaDelta: spec.staminaRestore,
            luckDelta: spec.luckRestore,
            skillDelta: spec.skillRestore,
            combatUsable: spec.combatUsable,
          }
        : undefined,
    );
    const inferredEffect = resolveConsumableEffects({
      name: itemName,
      isConsumable: spec?.isConsumable,
      consumableEffect: explicitEffect,
    });
    if (inferredEffect) {
      return {
        isConsumable: true,
        consumableEffect: inferredEffect,
      };
    }
    return {};
  };

  if (effects.itemsAdded && effects.itemsAdded.length > 0) {
    for (const rawName of effects.itemsAdded) {
      const trimmed = rawName.trim();
      if (!trimmed) continue;
      const normalized = normalizeItemName(trimmed);
      const spec = modifierSpecByName.get(normalized);
      const slotCategory = classifyEquipmentSlotItem(trimmed);

      if (slotCategory === 'weapon') {
        if (isStarterWeaponName(normalized)) {
          if (nextGear.weapon === null) {
            nextGear = { ...nextGear, weapon: 'Меч', weaponModifiers: undefined };
          }
        } else {
          const weaponModifiers = mergeModifiersForItem(trimmed, spec);
          nextGear = {
            ...nextGear,
            weapon: trimmed,
            weaponModifiers,
          };
          nextInventory = nextInventory.filter(
            (item) => normalizeItemName(item.name) !== normalized,
          );
        }
        continue;
      }

      if (slotCategory === 'armor') {
        if (isStarterArmorName(normalized)) {
          if (nextGear.armor === null) {
            nextGear = {
              ...nextGear,
              armor: 'Кожаный доспех',
              armorModifiers: undefined,
            };
          }
        } else {
          const armorModifiers = mergeModifiersForItem(trimmed, spec);
          nextGear = {
            ...nextGear,
            armor: trimmed,
            armorModifiers,
          };
          nextInventory = nextInventory.filter(
            (item) => normalizeItemName(item.name) !== normalized,
          );
        }
        continue;
      }

      if (slotCategory === 'shield') {
        const shieldModifiers = mergeModifiersForItem(trimmed, spec);
        nextGear = {
          ...nextGear,
          shield: trimmed,
          shieldModifiers,
        };
        nextInventory = nextInventory.filter(
          (item) => normalizeItemName(item.name) !== normalized,
        );
        continue;
      }

      if (slotCategory === 'backpack') {
        nextGear = { ...nextGear, hasBackpack: true };
        continue;
      }

      if (slotCategory === 'flask') {
        nextGear = { ...nextGear, hasFlask: true };
        continue;
      }

      const mergedModifiers = mergeModifiersForItem(trimmed, spec);
      const consumableData = resolveSpecConsumable(trimmed, spec);
      const itemDescription =
        typeof spec?.description === 'string' && spec.description.trim()
          ? spec.description.trim()
          : undefined;
      const isScroll = normalized.includes('свиток');

      const existingIdx = nextInventory.findIndex(
        (item) => normalizeItemName(item.name) === normalized,
      );
      if (existingIdx === -1) {
        nextInventory.push({
          id: `item-${slugifyItemId(trimmed)}`,
          name: trimmed,
          ...(itemDescription ? { description: itemDescription } : {}),
          isQuestItem: !consumableData.isConsumable && !isScroll,
          ...(mergedModifiers ? { modifiers: mergedModifiers } : {}),
          ...consumableData,
        });
      } else if (spec) {
        const prev = nextInventory[existingIdx]!;
        nextInventory[existingIdx] = {
          ...prev,
          ...(itemDescription ? { description: itemDescription } : {}),
          ...(mergedModifiers ? { modifiers: mergedModifiers } : {}),
          ...consumableData,
        };
      }
    }
  }

  // Если AI передал itemModifiers для уже экипированного или находящегося в рюкзаке предмета
  if (modifierSpecByName.size > 0) {
    if (nextGear.weapon) {
      const spec = modifierSpecByName.get(normalizeItemName(nextGear.weapon));
      if (spec) {
        nextGear = {
          ...nextGear,
          weaponModifiers: mergeModifiersForItem(nextGear.weapon, spec),
        };
      }
    }
    if (nextGear.armor) {
      const spec = modifierSpecByName.get(normalizeItemName(nextGear.armor));
      if (spec) {
        nextGear = {
          ...nextGear,
          armorModifiers: mergeModifiersForItem(nextGear.armor, spec),
        };
      }
    }
    if (nextGear.shield) {
      const spec = modifierSpecByName.get(normalizeItemName(nextGear.shield));
      if (spec) {
        nextGear = {
          ...nextGear,
          shieldModifiers: mergeModifiersForItem(nextGear.shield, spec),
        };
      }
    }
    nextInventory = nextInventory.map((item) => {
      const spec = modifierSpecByName.get(normalizeItemName(item.name));
      if (!spec) return item;
      const mergedModifiers = mergeModifiersForItem(item.name, spec);
      const consumableData = resolveSpecConsumable(item.name, spec);
      const itemDescription =
        typeof spec.description === 'string' && spec.description.trim()
          ? spec.description.trim()
          : item.description;
      return {
        ...item,
        ...(itemDescription ? { description: itemDescription } : {}),
        ...(mergedModifiers ? { modifiers: mergedModifiers } : {}),
        ...consumableData,
      };
    });
  }

  const { chronicleMemory, clues } = applyChronicleUpdates(state, effects);
  const nextPhase = nextStamina <= 0 ? 'gameover' : state.phase;

  return {
    ...state,
    phase: nextPhase,
    hero: {
      skill: { current: nextSkill, max: nextSkillMax },
      stamina: { current: nextStamina, max: nextStaminaMax },
      luck: { current: nextLuck, max: nextLuckMax },
      gold: nextGold,
      provisions: nextProvisions,
    },
    inventory: nextInventory,
    equippedGear: nextGear,
    chronicleMemory,
    clues,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Проверяет, находится ли предмет с указанным названием в рюкзаке или в слотах экипировки героя (регистронезависимо).
 */
export function hasInventoryItem(
  inventory: readonly InventoryItem[],
  requiredItemName: string,
  equippedGear?: HeroEquipmentSlots,
): boolean {
  const target = normalizeItemName(requiredItemName);
  if (!target) return true;
  if (inventory.some((item) => normalizeItemName(item.name) === target)) {
    return true;
  }
  if (!equippedGear) {
    return false;
  }
  const equippedNames: string[] = [];
  if (equippedGear.weapon) equippedNames.push(equippedGear.weapon);
  if (equippedGear.armor) equippedNames.push(equippedGear.armor);
  if (equippedGear.shield) equippedNames.push(equippedGear.shield);
  if (equippedGear.hasBackpack) equippedNames.push('Рюкзак');
  if (equippedGear.hasFlask) equippedNames.push('Фляга');
  return equippedNames.some((name) => normalizeItemName(name) === target);
}

/**
 * Проверяет, открыта ли указанная улика или кодовое слово в памяти героя (Задача T078).
 */
export function hasClue(
  clues: readonly string[] = [],
  requiredClue: string,
): boolean {
  const target = normalizePhraseKey(requiredClue);
  if (!target) return true;
  return clues.some((clue) => normalizePhraseKey(clue) === target);
}

/**
 * Проверяет, доступна ли гиперссылка выбора для нажатия (по золоту, предмету и улике).
 */
export function canSelectChoice(
  state: Pick<GameState, 'inventory' | 'hero' | 'clues' | 'equippedGear'>,
  choice: ParagraphChoice,
): boolean {
  if (
    typeof choice.requiredGold === 'number' &&
    Number.isFinite(choice.requiredGold) &&
    choice.requiredGold > 0
  ) {
    if (state.hero.gold < choice.requiredGold) {
      return false;
    }
  }
  if (choice.type === 'item_required' && choice.requiredItem) {
    return hasInventoryItem(
      state.inventory,
      choice.requiredItem,
      state.equippedGear,
    );
  }
  if (choice.type === 'clue_required' && choice.requiredClue) {
    return hasClue(state.clues ?? [], choice.requiredClue);
  }
  return true;
}

/**
 * Определяет, должен ли вариант выбора отображаться игроку (скрывает hiddenWhenLocked до выполнения условия).
 */
export function isChoiceVisible(
  state: Pick<GameState, 'inventory' | 'hero' | 'clues' | 'equippedGear'>,
  choice: ParagraphChoice,
): boolean {
  if (!choice.hiddenWhenLocked) {
    return true;
  }
  return canSelectChoice(state, choice);
}

/**
 * Возвращает список вариантов выбора параграфа, видимых при текущем инвентаре, золоте и уликах героя.
 */
export function getVisibleParagraphChoices(
  state: Pick<GameState, 'inventory' | 'hero' | 'clues' | 'equippedGear'>,
  choices: readonly ParagraphChoice[],
): readonly ParagraphChoice[] {
  return choices.filter((choice) => isChoiceVisible(state, choice));
}

/**
 * Расходует предметы из рюкзака (и при необходимости из слотов экипировки),
 * привязанные непосредственно к выбранной ссылке (choice.consumedItems).
 */
export function applyChoiceItemConsumption(
  state: GameState,
  choice: Pick<ParagraphChoice, 'consumedItems'>,
): GameState {
  if (!choice.consumedItems || choice.consumedItems.length === 0) {
    return state;
  }
  const baseGear = state.equippedGear ?? createDefaultEquippedGear();
  const removalOutcome = applyItemRemovalToInventoryAndGear(
    state.inventory,
    baseGear,
    choice.consumedItems,
  );
  const inventoryChanged =
    removalOutcome.inventory.length !== state.inventory.length;
  if (!inventoryChanged && !removalOutcome.gearChanged) {
    return state;
  }
  return {
    ...state,
    inventory: removalOutcome.inventory,
    equippedGear: state.equippedGear || removalOutcome.gearChanged
      ? removalOutcome.equippedGear
      : state.equippedGear,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Детерминированно списывает золото, привязанное непосредственно к выбранной ссылке (choice.consumedGold),
 * с защитой от ухода баланса ниже нуля (Задача T124).
 */
export function applyChoiceGoldConsumption(
  state: GameState,
  choice: Pick<ParagraphChoice, 'consumedGold'>,
): GameState {
  if (
    typeof choice.consumedGold !== 'number' ||
    !Number.isFinite(choice.consumedGold) ||
    choice.consumedGold <= 0
  ) {
    return state;
  }
  const cost = Math.round(choice.consumedGold);
  const nextGold = Math.max(0, state.hero.gold - cost);
  if (nextGold === state.hero.gold) {
    return state;
  }
  return {
    ...state,
    hero: {
      ...state.hero,
      gold: nextGold,
    },
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Детерминированно присваивает итоговый книжный титул героя по итогам похода (Задача T079).
 */
export function resolveHeroEndingTitle(
  state: Pick<
    GameState,
    | 'phase'
    | 'hero'
    | 'history'
    | 'currentParagraph'
    | 'clues'
    | 'heroOrigin'
    | 'adventureMetrics'
  >,
): HeroEndingTitleResult {
  const visitedCount = state.history.length + (state.currentParagraph ? 1 : 0);
  const metrics = state.adventureMetrics ?? createEmptyAdventureMetrics();
  const cluesCount = state.clues?.length ?? 0;

  const isDefeat =
    state.currentParagraph?.isEnding === 'defeat' ||
    state.hero.stamina.current <= 0 ||
    state.phase === 'gameover';

  if (isDefeat) {
    if (visitedCount >= 40) {
      return {
        title: 'Павший у порога славы',
        subtitle: 'До развязки оставалось лишь несколько страниц летописи.',
        rank: 'fallen',
      };
    }
    if (metrics.enemiesDefeated >= 4) {
      return {
        title: 'Несломленный воин, павший в бою',
        subtitle: 'Ваша сталь сокрушила многих врагов, прежде чем судьба оборвала нить.',
        rank: 'fallen',
      };
    }
    return {
      title: 'Пал в подземельях',
      subtitle: 'Имена погибших смельчаков хранятся в старых рукописях.',
      rank: 'fallen',
    };
  }

  if (cluesCount >= 4 && metrics.checksPassed >= 5) {
    return {
      title: 'Хранитель древних тайн',
      subtitle: 'Ни один шифр, ловушка и заговор не устояли перед вашим умом.',
      rank: 'legend',
    };
  }

  if (metrics.enemiesDefeated >= 6) {
    return {
      title: 'Покоритель цитадели',
      subtitle: 'Хроника запомнит вашу отвагу в самых яростных схватках.',
      rank: 'legend',
    };
  }

  if (metrics.fleesCount === 0 && metrics.checksPassed >= 3) {
    return {
      title: 'Безупречный рыцарь судьбы',
      subtitle: 'Вы ни разу не отступили перед лицом опасности.',
      rank: 'hero',
    };
  }

  if (state.heroOrigin === 'mage_apprentice' && metrics.scrollsUsed >= 2) {
    return {
      title: 'Магистр тайных свитков',
      subtitle: 'Сила древних пергаментов привела вас к триумфу.',
      rank: 'hero',
    };
  }

  return {
    title: 'Герой летописи',
    subtitle: 'Поход завершён победой, а ваша книга займёт почётное место на полке.',
    rank: 'survivor',
  };
}

/**
 * Формирует компактную сводку итогов приключения для экрана финала (Задача T079).
 */
export function buildEndingSummary(state: GameState): EndingSummary {
  const metrics = state.adventureMetrics ?? createEmptyAdventureMetrics();
  const keyFacts = state.chronicleMemory?.keyFacts ?? [];
  const worldAnchors = state.chronicleMemory?.worldAnchors ?? [];
  return {
    visitedParagraphs: state.history.length + (state.currentParagraph ? 1 : 0),
    enemiesDefeated: metrics.enemiesDefeated,
    checksPassed: metrics.checksPassed,
    scrollsUsed: metrics.scrollsUsed,
    fleesCount: metrics.fleesCount,
    cluesDiscovered: state.clues?.length ?? 0,
    keyFactsCount: keyFacts.length,
    keyFacts,
    worldAnchorsUnlocked: worldAnchors.length,
    heroTitle: resolveHeroEndingTitle(state),
  };
}

// ============================================================================
// Офлайн-сохранение, закладки (3 слота) и экспорт/импорт .json (Принцип II)
// ============================================================================

const memoryStorageFallback = new Map<string, string>();

const fallbackStorage: KeyValueStorage = {
  getItem(key: string): string | null {
    return memoryStorageFallback.get(key) ?? null;
  },
  setItem(key: string, value: string): void {
    memoryStorageFallback.set(key, value);
  },
  removeItem(key: string): void {
    memoryStorageFallback.delete(key);
  },
};

function resolveStorage(customStorage?: KeyValueStorage): KeyValueStorage {
  if (customStorage) {
    return customStorage;
  }
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // В случае блокировки cookies/storage используем безопасный in-memory fallback
  }
  return fallbackStorage;
}

function isValidStatPair(val: unknown): val is { current: number; max: number } {
  if (!val || typeof val !== 'object') return false;
  const record = val as Record<string, unknown>;
  return (
    typeof record.current === 'number' &&
    Number.isFinite(record.current) &&
    typeof record.max === 'number' &&
    Number.isFinite(record.max)
  );
}

/**
 * Проверяет корректность структуры GameState при чтении из localStorage или импорте .json.
 */
export function isValidGameState(candidate: unknown): candidate is GameState {
  if (!candidate || typeof candidate !== 'object') return false;
  const obj = candidate as Record<string, unknown>;

  const validPhases = new Set(['title', 'reading', 'combat', 'gameover']);
  if (typeof obj.phase !== 'string' || !validPhases.has(obj.phase)) {
    return false;
  }

  if (!obj.questPassport || typeof obj.questPassport !== 'object') {
    return false;
  }
  const passport = obj.questPassport as Record<string, unknown>;
  if (typeof passport.title !== 'string' || typeof passport.premise !== 'string') {
    return false;
  }

  if (!obj.hero || typeof obj.hero !== 'object') {
    return false;
  }
  const hero = obj.hero as Record<string, unknown>;
  if (
    !isValidStatPair(hero.skill) ||
    !isValidStatPair(hero.stamina) ||
    !isValidStatPair(hero.luck) ||
    typeof hero.gold !== 'number' ||
    typeof hero.provisions !== 'number'
  ) {
    return false;
  }

  if (!Array.isArray(obj.inventory) || !Array.isArray(obj.history)) {
    return false;
  }

  if (typeof obj.paragraphsSinceLastCombat !== 'number' || !Number.isFinite(obj.paragraphsSinceLastCombat)) {
    obj.paragraphsSinceLastCombat = 0;
  }

  return true;
}

/**
 * Создаёт компактную копию состояния игры без тяжёлых base64-строк иллюстраций
 * на случай превышения лимита квоты localStorage браузера (Задача T025).
 */
export function stripInlineImagesFromState(state: GameState): GameState {
  const hasHeavyInlineCover =
    Boolean(state.questPassport.coverImageUrl) &&
    !state.questPassport.coverImageUrl!.startsWith('/');

  const cleanPassport: QuestPassport = hasHeavyInlineCover
    ? {
        id: state.questPassport.id,
        title: state.questPassport.title,
        premise: state.questPassport.premise,
        coverImageUrl:
          state.questPassport.id === 'custom-quest'
            ? CUSTOM_DEFAULT_COVER_IMAGE_PATH
            : undefined,
        coverPrompt: state.questPassport.coverPrompt,
      }
    : state.questPassport;

  const hasHeavyInlineParagraphIllustration =
    Boolean(state.currentParagraph?.illustrationUrl) &&
    !state.currentParagraph!.illustrationUrl!.startsWith('/');

  const cleanParagraph =
    state.currentParagraph && hasHeavyInlineParagraphIllustration
      ? {
          ...state.currentParagraph,
          illustrationUrl: undefined,
        }
      : state.currentParagraph;

  return {
    ...state,
    questPassport: cleanPassport,
    currentParagraph: cleanParagraph,
  };
}

/**
 * Автосохранение текущей сессии в localStorage с защитой от переполнения квоты base64-картинками.
 */
export function saveAutosave(
  state: GameState,
  storage?: KeyValueStorage,
): void {
  const store = resolveStorage(storage);
  // Проактивно удаляем тяжёлые inline data:image строки до записи в localStorage (T175),
  // сохраняя статические пути /covers/... и /engravings/...
  const payload = stripInlineImagesFromState({
    ...state,
    updatedAt: new Date().toISOString(),
  });
  try {
    store.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    store.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(payload));
  }
}

/**
 * Безопасная миграция старых сохранений и закладок без новых полей Спецификаций 007 и 011 (Задачи T078, T123).
 */
export function normalizeLoadedGameState(state: GameState): GameState {
  const rawMemory = state.chronicleMemory;
  const chronicleMemory: ChronicleMemory = {
    worldAnchors: Array.isArray(rawMemory?.worldAnchors)
      ? mergeUniqueStrings([], rawMemory.worldAnchors, MAX_WORLD_ANCHORS)
      : [],
    keyFacts: Array.isArray(rawMemory?.keyFacts)
      ? mergeUniqueStrings([], rawMemory.keyFacts, MAX_CHRONICLE_KEY_FACTS)
      : [],
  };

  const clues = Array.isArray(state.clues)
    ? mergeUniqueStrings([], state.clues, MAX_CLUES)
    : [];

  const usedClues = Array.isArray(state.usedClues)
    ? mergeUniqueStrings([], state.usedClues, MAX_CLUES * 4)
    : [];

  const heroOrigin: HeroOriginId =
    state.heroOrigin && state.heroOrigin in HERO_ORIGINS
      ? state.heroOrigin
      : 'duelist';

  const rawMetrics = state.adventureMetrics;
  const adventureMetrics: AdventureMetrics = {
    enemiesDefeated:
      typeof rawMetrics?.enemiesDefeated === 'number' &&
      Number.isFinite(rawMetrics.enemiesDefeated)
        ? Math.max(0, Math.round(rawMetrics.enemiesDefeated))
        : 0,
    checksPassed:
      typeof rawMetrics?.checksPassed === 'number' &&
      Number.isFinite(rawMetrics.checksPassed)
        ? Math.max(0, Math.round(rawMetrics.checksPassed))
        : 0,
    scrollsUsed:
      typeof rawMetrics?.scrollsUsed === 'number' &&
      Number.isFinite(rawMetrics.scrollsUsed)
        ? Math.max(0, Math.round(rawMetrics.scrollsUsed))
        : 0,
    fleesCount:
      typeof rawMetrics?.fleesCount === 'number' &&
      Number.isFinite(rawMetrics.fleesCount)
        ? Math.max(0, Math.round(rawMetrics.fleesCount))
        : 0,
  };

  let equippedGear: HeroEquipmentSlots;
  let migratedInventory: readonly InventoryItem[] = state.inventory.map((item) => {
    const cleanModifiers = sanitizeInventoryItemModifiers(item.modifiers);
    const cleanConsumableEffect = sanitizeConsumableEffects(item.consumableEffect);
    return {
      ...item,
      ...(cleanModifiers ? { modifiers: cleanModifiers } : {}),
      ...(item.isConsumable === true ? { isConsumable: true } : {}),
      ...(cleanConsumableEffect ? { consumableEffect: cleanConsumableEffect } : {}),
    };
  });

  if (state.equippedGear && typeof state.equippedGear === 'object') {
    const rawGear = state.equippedGear;
    const weapon =
      typeof rawGear.weapon === 'string' && rawGear.weapon.trim()
        ? rawGear.weapon.trim()
        : null;
    const armor =
      typeof rawGear.armor === 'string' && rawGear.armor.trim()
        ? rawGear.armor.trim()
        : null;
    const shield =
      typeof rawGear.shield === 'string' && rawGear.shield.trim()
        ? rawGear.shield.trim()
        : null;
    const weaponModifiers = weapon
      ? sanitizeInventoryItemModifiers(rawGear.weaponModifiers)
      : undefined;
    const armorModifiers = armor
      ? sanitizeInventoryItemModifiers(rawGear.armorModifiers)
      : undefined;
    const shieldModifiers = shield
      ? sanitizeInventoryItemModifiers(rawGear.shieldModifiers)
      : undefined;
    equippedGear = {
      weapon,
      armor,
      shield,
      ...(weaponModifiers ? { weaponModifiers } : {}),
      ...(armorModifiers ? { armorModifiers } : {}),
      ...(shieldModifiers ? { shieldModifiers } : {}),
      hasBackpack: rawGear.hasBackpack !== false,
      hasFlask: rawGear.hasFlask !== false,
    };
  } else {
    let migratedGear: HeroEquipmentSlots = createDefaultEquippedGear();
    const keptItems: InventoryItem[] = [];
    for (const item of migratedInventory) {
      const trimmedName = item.name.trim();
      const norm = normalizeItemName(trimmedName);
      const slotCategory = classifyEquipmentSlotItem(trimmedName);
      const itemMods = sanitizeInventoryItemModifiers(item.modifiers);
      if (slotCategory === 'backpack') {
        migratedGear = { ...migratedGear, hasBackpack: true };
        continue;
      }
      if (slotCategory === 'flask') {
        migratedGear = { ...migratedGear, hasFlask: true };
        continue;
      }
      if (slotCategory === 'shield') {
        migratedGear = {
          ...migratedGear,
          shield: trimmedName,
          ...(itemMods ? { shieldModifiers: itemMods } : {}),
        };
        continue;
      }
      if (slotCategory === 'armor') {
        if (!isStarterArmorName(norm)) {
          migratedGear = {
            ...migratedGear,
            armor: trimmedName,
            ...(itemMods ? { armorModifiers: itemMods } : {}),
          };
        }
        continue;
      }
      if (slotCategory === 'weapon') {
        if (!isStarterWeaponName(norm)) {
          migratedGear = {
            ...migratedGear,
            weapon: trimmedName,
            ...(itemMods ? { weaponModifiers: itemMods } : {}),
          };
        }
        continue;
      }
      keptItems.push(item);
    }
    equippedGear = migratedGear;
    migratedInventory = keptItems;
  }

  return {
    ...state,
    inventory: migratedInventory,
    equippedGear,
    paragraphsSinceLastCombat:
      typeof state.paragraphsSinceLastCombat === 'number' &&
      Number.isFinite(state.paragraphsSinceLastCombat)
        ? Math.max(0, Math.round(state.paragraphsSinceLastCombat))
        : 0,
    usedEngravingIds: Array.isArray(state.usedEngravingIds)
      ? state.usedEngravingIds
      : [],
    chronicleMemory,
    clues,
    usedClues,
    heroOrigin,
    originAbilityUsed: Boolean(state.originAbilityUsed),
    finalBossDefeated: Boolean(state.finalBossDefeated),
    adventureMetrics,
  };
}

/**
 * Загрузка автосохранения из localStorage с миграцией старых форматов.
 */
export function loadAutosave(storage?: KeyValueStorage): GameState | null {
  const store = resolveStorage(storage);
  const raw = store.getItem(AUTOSAVE_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isValidGameState(parsed) ? normalizeLoadedGameState(parsed) : null;
  } catch {
    return null;
  }
}

export const loadGameState = loadAutosave;

/**
 * Очистка автосохранения.
 */
export function clearAutosave(storage?: KeyValueStorage): void {
  const store = resolveStorage(storage);
  store.removeItem(AUTOSAVE_STORAGE_KEY);
}

/**
 * Загрузка всех 3 слотов закладок с безопасной миграцией старых состояний.
 */
export function loadBookmarks(
  storage?: KeyValueStorage,
): ReadonlyArray<BookmarkSlot | null> {
  const store = resolveStorage(storage);
  const raw = store.getItem(BOOKMARKS_STORAGE_KEY);
  const emptySlots: Array<BookmarkSlot | null> = [null, null, null];
  if (!raw) return emptySlots;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return emptySlots;
    return [0, 1, 2].map((idx) => {
      const item = parsed[idx];
      if (
        item &&
        typeof item === 'object' &&
        isValidGameState((item as Record<string, unknown>).state)
      ) {
        const slot = item as BookmarkSlot;
        return {
          ...slot,
          state: normalizeLoadedGameState(slot.state),
        };
      }
      return null;
    });
  } catch {
    return emptySlots;
  }
}

export interface GameStateStatusBadge {
  readonly kind: 'combat' | 'victory' | 'defeat' | 'reading';
  readonly label: string;
}

/**
 * Краткий типографский статус состояния партии (для карточки автозакладки и лент).
 */
export function getGameStateStatusBadge(state: GameState): GameStateStatusBadge {
  if (state.currentParagraph?.isEnding === 'victory') {
    return { kind: 'victory', label: 'Победа' };
  }
  if (
    state.phase === 'gameover' ||
    state.hero.stamina.current <= 0 ||
    state.currentParagraph?.isEnding === 'defeat'
  ) {
    return { kind: 'defeat', label: 'Поражение' };
  }
  if (state.phase === 'combat' && state.combat?.status === 'ongoing') {
    return { kind: 'combat', label: 'Схватка' };
  }
  return { kind: 'reading', label: 'В пути' };
}

/**
 * Формирует осмысленную заметку на полях по умолчанию без дублирования названия книги и номера §.
 */
export function buildDefaultBookmarkNote(state: GameState): string {
  const bookTitle = deriveBookTitleFromTheme(state.questPassport.title)
    .trim()
    .toLowerCase();
  const rawParagraphTitle = state.currentParagraph?.title
    ?.replace(/^§\s*\d+\s*[·—–:-]*\s*/i, '')
    .trim();

  if (
    rawParagraphTitle &&
    rawParagraphTitle.toLowerCase() !== bookTitle &&
    rawParagraphTitle.length >= 3
  ) {
    return rawParagraphTitle;
  }

  const visitedCount = state.history.length + (state.currentParagraph ? 1 : 0);
  const actInfo = resolveStoryAct(Math.max(1, visitedCount));
  return `Акт ${actInfo.roman} · шаг ${Math.max(1, visitedCount)}`;
}

/**
 * Проверяет, совпадает ли текущее состояние (параграф, глубина похода и ключевые параметры) с вложенной лентой.
 */
export function isStateMatchingBookmark(
  state: GameState | null,
  slot: BookmarkSlot | null,
): boolean {
  const cur = state?.currentParagraph;
  const slotState = slot?.state;
  const slotCur = slotState?.currentParagraph;
  if (!cur || !slotState || !slotCur) {
    return false;
  }
  return (
    state.questPassport.id === slotState.questPassport.id &&
    cur.number === slotCur.number &&
    state.history.length === slotState.history.length &&
    state.hero.stamina.current === slotState.hero.stamina.current &&
    state.hero.gold === slotState.hero.gold &&
    (state.clues?.length ?? 0) === (slotState.clues?.length ?? 0) &&
    state.phase === slotState.phase
  );
}

/**
 * Проверяет, есть ли прогресс чтения/боя, который ещё не сохранён ни в одну из 3 ручных лент.
 */
export function hasUnsavedReadingProgress(
  state: GameState | null,
  bookmarks: ReadonlyArray<BookmarkSlot | null>,
): boolean {
  if (!state?.currentParagraph) {
    return false;
  }
  if (bookmarks.some((slot) => isStateMatchingBookmark(state, slot))) {
    return false;
  }
  return (
    state.history.length > 0 ||
    state.phase === 'combat' ||
    (state.clues?.length ?? 0) > 0
  );
}

/**
 * Сохранение текущего состояния игры в один из 3 слотов закладок (индексы 0, 1, 2).
 */
export function saveBookmarkSlot(
  slotIndex: BookmarkSlotIndex,
  title: string,
  state: GameState,
  storage?: KeyValueStorage,
): ReadonlyArray<BookmarkSlot | null> {
  if (slotIndex < 0 || slotIndex >= MAX_BOOKMARK_SLOTS) {
    throw new RangeError(`Недопустимый индекс слота закладки: ${slotIndex}`);
  }
  const store = resolveStorage(storage);
  const currentSlots = [...loadBookmarks(store)];
  const paragraphNumber = state.currentParagraph?.number ?? 1;
  const trimmedTitle = title.trim() || buildDefaultBookmarkNote(state);
  const nowIso = new Date().toISOString();

  const slot: BookmarkSlot = {
    slotIndex,
    title: trimmedTitle,
    savedAt: nowIso,
    paragraphNumber,
    questTitle: state.questPassport.title,
    state: stripInlineImagesFromState({
      ...state,
      updatedAt: nowIso,
    }),
  };

  currentSlots[slotIndex] = slot;
  try {
    store.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(currentSlots));
  } catch {
    const compactSlots = currentSlots.map((s) =>
      s
        ? {
            ...s,
            state: stripInlineImagesFromState(s.state),
          }
        : null,
    );
    store.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(compactSlots));
    return compactSlots;
  }
  return currentSlots;
}

/**
 * Обновление «заметки на полях» у уже вложенной закладки без перезаписи её игрового состояния.
 */
export function updateBookmarkSlotTitle(
  slotIndex: BookmarkSlotIndex,
  title: string,
  storage?: KeyValueStorage,
): ReadonlyArray<BookmarkSlot | null> {
  if (slotIndex < 0 || slotIndex >= MAX_BOOKMARK_SLOTS) {
    throw new RangeError(`Недопустимый индекс слота закладки: ${slotIndex}`);
  }
  const store = resolveStorage(storage);
  const currentSlots = [...loadBookmarks(store)];
  const existing = currentSlots[slotIndex];
  if (!existing) {
    return currentSlots;
  }
  const nextTitle = title.trim() || buildDefaultBookmarkNote(existing.state);
  currentSlots[slotIndex] = {
    ...existing,
    title: nextTitle,
  };
  store.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(currentSlots));
  return currentSlots;
}

/**
 * Загрузка состояния игры из указанного слота закладки.
 */
export function loadBookmarkSlot(
  slotIndex: BookmarkSlotIndex,
  storage?: KeyValueStorage,
): GameState | null {
  const slots = loadBookmarks(storage);
  const slot = slots[slotIndex];
  return slot ? slot.state : null;
}

/**
 * Удаление закладки из указанного слота.
 */
export function deleteBookmarkSlot(
  slotIndex: BookmarkSlotIndex,
  storage?: KeyValueStorage,
): ReadonlyArray<BookmarkSlot | null> {
  const store = resolveStorage(storage);
  const currentSlots = [...loadBookmarks(store)];
  if (slotIndex >= 0 && slotIndex < MAX_BOOKMARK_SLOTS) {
    currentSlots[slotIndex] = null;
    store.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(currentSlots));
  }
  return currentSlots;
}

/**
 * Экспорт состояния игры в форматированную JSON-строку для сохранения в файл .json.
 */
export function exportSaveToJson(state: GameState): string {
  return JSON.stringify(
    {
      format: 'kniga-igra-save-v1',
      exportedAt: new Date().toISOString(),
      state,
    },
    null,
    2,
  );
}

/**
 * Валидированный импорт состояния игры из JSON-строки.
 * Поддерживает как обёртку `kniga-igra-save-v1`, так и прямой объект `GameState`.
 */
export function parseImportedSaveJson(rawJson: string): GameState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Не удалось прочитать JSON-файл сохранения: повреждён синтаксис.');
  }

  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (obj.format === 'kniga-igra-save-v1' && isValidGameState(obj.state)) {
      return normalizeLoadedGameState(obj.state);
    }
    if (isValidGameState(obj)) {
      return normalizeLoadedGameState(obj);
    }
  }

  throw new Error('Файл сохранения имеет неверную структуру или не относится к «Книге-Игре».');
}
