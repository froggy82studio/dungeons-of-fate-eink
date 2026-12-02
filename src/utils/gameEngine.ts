/**
 * Чистый детерминированный игровой движок «Книги-Игры» (Принцип I и Принцип II Конституции).
 * Не зависит от React или Gemini API. Все случайные броски поддерживают инъекцию генератора rng.
 */

import type {
  BattleScrollDefinition,
  BookmarkSlot,
  BookmarkSlotIndex,
  BuiltinParagraphEngraving,
  CheckResult,
  CombatResolutionOutcome,
  CombatRoundOutcome,
  CombatRoundResult,
  CombatState,
  CombatStatus,
  Enemy,
  GameState,
  HeroStats,
  InitialHeroRollDetails,
  InventoryItem,
  KeyValueStorage,
  NarrativeMode,
  ParagraphChoice,
  ParagraphEffects,
  QuestPassport,
  RandomGenerator,
  StatCheckOutcome,
  StoryActId,
  StoryActInfo,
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

export const STORY_ACTS: Readonly<Record<StoryActId, StoryActInfo>> = {
  1: {
    id: 1,
    roman: 'I',
    title: 'Экспозиция',
    rangeLabel: 'параграфы 1–6',
    narrativeGoal:
      'Погружение в атмосферу мира, знакомство с окружением, первые мирные встречи и мелкие находки без смертельных боссов.',
    enemyScalingHint:
      'Редкие рядовые противники (Мастерство врага: 6–7, Выносливость: 5–8). Победа в квесте строго запрещена.',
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
      'Стражи и засады средней опасности (Мастерство врага: 7–8, Выносливость: 7–10). Победа в квесте строго запрещена.',
    isColorPlateTransition: false,
  },
  3: {
    id: 3,
    roman: 'III',
    title: 'Развитие действия',
    rangeLabel: 'параграфы 16–52',
    narrativeGoal:
      'Основное путешествие вглубь мира, развилки, ловушки, торговцы, поиск 2–3 ключевых артефактов/ключей и боевых свитков, редкие возможности повысить начальные характеристики героя (+1..+2).',
    enemyScalingHint:
      'Опасные противники и мини-боссы пропорционально росту героя (Мастерство врага: 8–10, Выносливость: 8–14). Победа в квесте строго запрещена.',
    isColorPlateTransition: false,
  },
  4: {
    id: 4,
    roman: 'IV',
    title: 'Кульминация',
    rangeLabel: 'параграфы 53–65',
    narrativeGoal:
      'Проникновение в цитадель/святилище финала и решающее столкновение с главным антагонистом или стражем финала (требующее собранных зацепок, боевых свитков и высоких характеристик).',
    enemyScalingHint:
      'Элитные стражи и главный босс финала (Мастерство врага: 10–12, Выносливость: 12–18). Завершение квеста победой разрешено только после 55-го пройденного параграфа при разгроме главного врага или достижении главной цели.',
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
      'Финальное испытание или триумфальный эпилог (при выполнении главной цели установи isVictory: true).',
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
  {
    id: 'forgotten-sorcerer',
    title: 'Лабиринт Забытого Чародея',
    premise:
      'Под руинами старого монастыря раскинулся подземный лабиринт чародея Малгрима, полный механических ловушек, каменных стражей и забытых гримуаров.',
    coverPrompt:
      'An adventurer entering a subterranean arcane labyrinth beneath monastery ruins, glowing runic stone golems, brass clockwork pendulum traps, and ancient spellbooks on a stone lectern.',
  },
  {
    id: 'swamp-curse',
    title: 'Проклятие Болотного Тракта',
    premise:
      'Торговый тракт через Гиблые Топи окутан ядовитым туманом, а караваны исчезают без следа. Староста пограничной заставы нанял вас найти источник проклятия.',
    coverPrompt:
      'A misty cursed swamp road at dusk with an abandoned merchant wagon, twisted dead willow trees, eerie green marsh lanterns, and a cloaked swordsman facing a lurking bog monster.',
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

export const RANDOM_THEME_LOCATIONS_EN: readonly string[] = [
  'inside flooded gothic catacombs beneath a raven castle',
  'amidst a graveyard of flying galleons near a stormy reef',
  'in the shattered mirror halls of a burned noble manor',
  'under the clockwork domes of a cliffside mechanical observatory',
  'in deep subterranean mine shafts of an iron fortress',
  'along misty marshland causeways with dead gnarled willows',
  'in crystal caverns beneath the roots of an ancient world-tree',
  'on the deck of an airborne steam fortress shaped like a gargoyle',
  'inside a labyrinth of giant clockwork gears beneath an old capital',
  'among basalt spires of a desert oasis of a brass serpent',
  'in ruined abbey crypts on a dark tidal island',
  'beneath the frozen star-forge dome of the ancients',
];

export const RANDOM_THEME_MISSIONS_EN: readonly string[] = [
  'a hooded adventurer searching with a lantern for lost astronomers',
  'a lone warrior reaching for a fractured royal scepter',
  'breaking a cursed arcane seal on an ancient wizard altar',
  'rescuing a chained chronicler and a locked iron grimoire',
  'confronting an awakening ancient iron colossus',
  'intercepting a black alchemical ark carried by shadowy figures',
  'extinguishing a crimson beacon of a spectral legion',
  'uncovering an ashen moon cult ritual in hooded cloaks',
  'claiming the glowing core of a fallen star inside an arcane reactor',
  'dueling an armored skeleton guardian before a bone throne',
  'sealing a shadowy rift between stone pillars',
  'activating a towering ancient bronze chronometer',
];

export interface GeneratedQuestTheme {
  readonly title: string;
  readonly theme: string;
  readonly coverPromptEn: string;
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
  const coverPromptEn = `${RANDOM_THEME_MISSIONS_EN[mIdx]} ${RANDOM_THEME_LOCATIONS_EN[lIdx]}`;
  return {
    title,
    theme,
    coverPromptEn,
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

/**
 * Генерация стартовых характеристик героя по канону классических книг-игр:
 * - Мастерство = 1d6 + 6 (7..12)
 * - Выносливость = 2d6 + 12 (14..24)
 * - Удача = 1d6 + 6 (7..12)
 * + стартовое снаряжение (меч, кожаный доспех, рюкзак, фляга), 3 провизии и 10 золота.
 */
export function rollInitialHeroStats(
  rng: RandomGenerator = Math.random,
): InitialHeroRollDetails {
  const skillDie = rollDie(rng);
  const staminaRoll = roll2d6(rng);
  const luckDie = rollDie(rng);

  const skillValue = skillDie + 6;
  const staminaValue = staminaRoll.total + 12;
  const luckValue = luckDie + 6;

  const hero: HeroStats = {
    skill: { current: skillValue, max: skillValue },
    stamina: { current: staminaValue, max: staminaValue },
    luck: { current: luckValue, max: luckValue },
    gold: STARTER_GOLD,
    provisions: STARTER_PROVISIONS,
  };

  return {
    hero,
    inventory: STARTER_INVENTORY.map((item) => ({ ...item })),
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

  if (prevAct !== undefined && targetAct !== undefined && targetAct > prevAct) {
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
];

/**
 * Выбирает подходящую по смыслу панорамную гравюру из встроенной коллекции BUILTIN_PARAGRAPH_ENGRAVINGS,
 * исключая уже показанные в текущем прохождении (usedEngravingIds), чтобы гравюры не повторялись подряд (Задача T072).
 * Если все 16 гравюр уже были показаны, пул сбрасывается с исключением последней показанной гравюры.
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
 * Создаёт начальное состояние новой игровой партии.
 */
export function createInitialGameState(
  questPassport: QuestPassport = DEFAULT_QUEST_PRESETS[0],
  rng: RandomGenerator = Math.random,
): GameState {
  const { hero, inventory } = rollInitialHeroStats(rng);
  return {
    phase: 'title',
    questPassport,
    hero,
    inventory,
    currentParagraph: null,
    history: [],
    combat: null,
    diceLog: [],
    lastCheckResult: null,
    stepsUntilNextIllustration: rollNextIllustrationInterval(rng),
    currentAct: 1,
    paragraphsSinceLastCombat: 0,
    usedEngravingIds: [],
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Проверка Удачи:
 * - Бросается 2d6.
 * - Если сумма <= текущей Удачи (и текущая Удача > 0), проверка успешна.
 * - После каждой проверки текущий показатель Удачи уменьшается на 1 (не ниже 0).
 */
export function testLuck(
  hero: HeroStats,
  rng: RandomGenerator = Math.random,
): StatCheckOutcome {
  const { dice, total } = roll2d6(rng);
  const targetLuck = hero.luck.current;
  const success = targetLuck > 0 && total <= targetLuck;
  const nextLuckCurrent = Math.max(0, targetLuck - 1);

  const updatedHero: HeroStats = {
    ...hero,
    luck: {
      ...hero.luck,
      current: nextLuckCurrent,
    },
  };

  const result: CheckResult = {
    type: 'luck',
    success,
    roll: dice,
    rollTotal: total,
    targetValue: targetLuck,
    details: success
      ? `Удача улыбнулась вам! Выпало ${total} (при Удаче ${targetLuck}). Удача снижена до ${nextLuckCurrent}.`
      : `Удача отвернулась! Выпало ${total} (требовалось не более ${targetLuck}). Удача снижена до ${nextLuckCurrent}.`,
  };

  return {
    hero: updatedHero,
    result,
  };
}

/**
 * Проверка Мастерства:
 * - Бросается 2d6.
 * - Если сумма <= текущего Мастерства, проверка успешна.
 * - Мастерство при проверке не расходуется.
 */
export function testSkill(
  hero: HeroStats,
  rng: RandomGenerator = Math.random,
): StatCheckOutcome {
  const { dice, total } = roll2d6(rng);
  const targetSkill = hero.skill.current;
  const success = total <= targetSkill;

  const result: CheckResult = {
    type: 'skill',
    success,
    roll: dice,
    rollTotal: total,
    targetValue: targetSkill,
    details: success
      ? `Проверка Мастерства успешна! Выпало ${total} (при Мастерстве ${targetSkill}).`
      : `Проверка Мастерства провалена! Выпало ${total} (требовалось не более ${targetSkill}).`,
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
 * Расчёт одного раунда боя:
 * - Сила удара врага = 2d6 + Мастерство врага
 * - Сила удара героя = 2d6 + Мастерство героя
 * - Победитель раунда наносит 2 единицы урона Выносливости проигравшего.
 * - При равенстве удары парированы (0 урона).
 */
export function resolveCombatRound(
  hero: HeroStats,
  combatState: CombatState,
  rng: RandomGenerator = Math.random,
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

  const heroAttackStrength = heroDice.total + hero.skill.current;
  const enemyAttackStrength = enemyDice.total + combatState.enemy.skill;

  let outcome: CombatRoundOutcome = 'draw';
  let heroDamageTaken = 0;
  let enemyDamageTaken = 0;
  let summary = '';

  if (heroAttackStrength > enemyAttackStrength) {
    outcome = 'hero_hit';
    enemyDamageTaken = BASE_COMBAT_DAMAGE;
    summary = `Раунд ${nextRoundNumber}: ваша сила удара ${heroAttackStrength} против ${enemyAttackStrength}. Вы ранили противника на ${BASE_COMBAT_DAMAGE} Выносливости!`;
  } else if (enemyAttackStrength > heroAttackStrength) {
    outcome = 'enemy_hit';
    heroDamageTaken = BASE_COMBAT_DAMAGE;
    summary = `Раунд ${nextRoundNumber}: сила удара врага ${enemyAttackStrength} превысила вашу ${heroAttackStrength}. Вы теряете ${BASE_COMBAT_DAMAGE} Выносливости!`;
  } else {
    outcome = 'draw';
    summary = `Раунд ${nextRoundNumber}: клинки скрестились на равных (${heroAttackStrength} против ${enemyAttackStrength}). Оба бойца парировали удар.`;
  }

  const nextHeroStamina = Math.max(0, hero.stamina.current - heroDamageTaken);
  const nextEnemyStamina = Math.max(0, combatState.enemy.stamina - enemyDamageTaken);
  const status = evaluateCombatStatus(nextHeroStamina, nextEnemyStamina);

  const roundResult: CombatRoundResult = {
    round: nextRoundNumber,
    heroRoll: heroDice.dice,
    heroAttackStrength,
    enemyRoll: enemyDice.dice,
    enemyAttackStrength,
    outcome,
    heroDamageTaken,
    enemyDamageTaken,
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
  };

  return {
    hero: updatedHero,
    combat: updatedCombat,
    roundResult,
  };
}

/**
 * Применение «Проверки Удачи» в бою к результату последнего раунда:
 * - Если герой нанёс удар ('hero_hit'):
 *   - Удача: урон врагу увеличивается с 2 до 4 (+2 дополнительного урона).
 *   - Неудача: удар оказался скользящим, урон врагу снижается с 2 до 1 (враг восстанавливает +1 Выносливости).
 * - Если враг нанёс удар ('enemy_hit'):
 *   - Удача: герой увернулся от полного удара, урон снижается с 2 до 1 (герой восстанавливает +1 Выносливости).
 *   - Неудача: рана оказалась глубже, урон герою увеличивается с 2 до 3 (герой теряет ещё 1 Выносливость).
 */
export function applyLuckInCombat(
  hero: HeroStats,
  combatState: CombatState,
  rng: RandomGenerator = Math.random,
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
  const luckCheck = testLuck(hero, rng);
  let nextHeroStamina = luckCheck.hero.stamina.current;
  let nextEnemyStamina = combatState.enemy.stamina;
  let updatedHeroDamage = lastRound.heroDamageTaken;
  let updatedEnemyDamage = lastRound.enemyDamageTaken;
  let luckAppendix = '';

  if (lastRound.outcome === 'hero_hit') {
    if (luckCheck.result.success) {
      // Усиление удара с 2 до 4 (дополнительно 2 единицы урона врагу)
      const extraDamage = LUCK_BOOSTED_COMBAT_DAMAGE - BASE_COMBAT_DAMAGE;
      nextEnemyStamina = Math.max(0, nextEnemyStamina - extraDamage);
      updatedEnemyDamage = LUCK_BOOSTED_COMBAT_DAMAGE;
      luckAppendix = ` [Испытание Удачи: УСПЕХ (${luckCheck.result.rollTotal} ≤ ${luckCheck.result.targetValue}) — удар усилен до ${LUCK_BOOSTED_COMBAT_DAMAGE} урона!]`;
    } else {
      // Снижение удара с 2 до 1 (возврат 1 единицы Выносливости врагу)
      const restored = BASE_COMBAT_DAMAGE - LUCK_WEAKENED_COMBAT_DAMAGE;
      nextEnemyStamina = clamp(
        nextEnemyStamina + restored,
        0,
        combatState.enemy.maxStamina,
      );
      updatedEnemyDamage = LUCK_WEAKENED_COMBAT_DAMAGE;
      luckAppendix = ` [Испытание Удачи: ПРОВАЛ (${luckCheck.result.rollTotal} > ${luckCheck.result.targetValue}) — клинок лишь оцарапал врага на ${LUCK_WEAKENED_COMBAT_DAMAGE} урон.]`;
    }
  } else if (lastRound.outcome === 'enemy_hit') {
    if (luckCheck.result.success) {
      // Смягчение полученного урона с 2 до 1 (возврат 1 единицы Выносливости герою)
      const mitigated = BASE_COMBAT_DAMAGE - LUCK_MITIGATED_ENEMY_DAMAGE;
      nextHeroStamina = clamp(
        nextHeroStamina + mitigated,
        0,
        luckCheck.hero.stamina.max,
      );
      updatedHeroDamage = LUCK_MITIGATED_ENEMY_DAMAGE;
      luckAppendix = ` [Испытание Удачи: УСПЕХ (${luckCheck.result.rollTotal} ≤ ${luckCheck.result.targetValue}) — вы уклонились, снизив урон до ${LUCK_MITIGATED_ENEMY_DAMAGE}!]`;
    } else {
      // Увеличение полученного урона с 2 до 3 (ещё 1 единица урона герою)
      const extraPenalty = LUCK_PENALTY_ENEMY_DAMAGE - BASE_COMBAT_DAMAGE;
      nextHeroStamina = Math.max(0, nextHeroStamina - extraPenalty);
      updatedHeroDamage = LUCK_PENALTY_ENEMY_DAMAGE;
      luckAppendix = ` [Испытание Удачи: ПРОВАЛ (${luckCheck.result.rollTotal} > ${luckCheck.result.targetValue}) — удар врага оказался тяжёлым (${LUCK_PENALTY_ENEMY_DAMAGE} урона).]`;
    }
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

  const nextStatus = evaluateCombatStatus(nextHeroStamina, nextEnemyStamina);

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
  };

  return {
    hero: updatedHero,
    combat: updatedCombat,
    roundResult: updatedRoundResult,
  };
}

/**
 * Применение одноразового боевого магического свитка в «Листе схватки» (Задача T051, Спецификация 004 § 3):
 * - Тратит 1 раунд боя (вместо обычного броска атаки) и уничтожает (расходует) свиток из рюкзака.
 * - Срабатывает гарантированно (без промаха, без ответного урона в этом раунде и без усиления Удачей).
 * - Наносит фиксированный урон (3–4 ед. Выносливости врага), снижает Мастерство врага (на 1–2 ед., минимум до 4)
 *   или восстанавливает +3 Выносливости героя (до max).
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
  const enemyDamageTaken = Math.max(0, scrollDef.enemyStaminaDamage);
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
    effectParts.push(`враг теряет ${enemyDamageTaken} Выносливости`);
  }
  if (actualSkillDrop > 0) {
    effectParts.push(`Мастерство врага снижено на ${actualSkillDrop} (до ${nextEnemySkill})`);
  }
  if (actualHeroHeal > 0) {
    effectParts.push(`Вы восстанавливаете +${actualHeroHeal} Выносливости`);
  }

  const effectDescription =
    effectParts.length > 0 ? effectParts.join(', ') : scrollDef.effectSummary;
  const summary = `Раунд ${nextRoundNumber}: Вы применили «${scrollDef.name}» — ${effectDescription}! Свиток рассыпался в пепел.`;

  const outcome: CombatRoundOutcome = enemyDamageTaken > 0 ? 'hero_hit' : 'draw';
  const nextStatus = evaluateCombatStatus(nextHeroStamina, nextEnemyStamina);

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
  };

  return {
    ...state,
    hero: updatedHero,
    inventory: nextInventory,
    combat: updatedCombat,
    updatedAt: new Date().toISOString(),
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
 * Применение эффектов параграфа (изменение текущих и начальных статов с жёсткими капами 14/28/14,
 * золота, провизии и предметов в рюкзаке — Задачи T005, T051).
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

  let nextInventory = [...state.inventory];

  if (effects.itemsRemoved && effects.itemsRemoved.length > 0) {
    const removedSet = new Set(effects.itemsRemoved.map(normalizeItemName));
    nextInventory = nextInventory.filter(
      (item) => !removedSet.has(normalizeItemName(item.name)),
    );
  }

  if (effects.itemsAdded && effects.itemsAdded.length > 0) {
    for (const rawName of effects.itemsAdded) {
      const trimmed = rawName.trim();
      if (!trimmed) continue;
      const normalized = normalizeItemName(trimmed);
      const exists = nextInventory.some(
        (item) => normalizeItemName(item.name) === normalized,
      );
      if (!exists) {
        nextInventory.push({
          id: `item-${slugifyItemId(trimmed)}`,
          name: trimmed,
          isQuestItem: true,
        });
      }
    }
  }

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
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Проверяет, находится ли предмет с указанным названием в рюкзаке героя (регистронезависимо).
 */
export function hasInventoryItem(
  inventory: readonly InventoryItem[],
  requiredItemName: string,
): boolean {
  const target = normalizeItemName(requiredItemName);
  if (!target) return true;
  return inventory.some((item) => normalizeItemName(item.name) === target);
}

/**
 * Проверяет, доступна ли гиперссылка выбора для нажатия.
 */
export function canSelectChoice(
  state: Pick<GameState, 'inventory' | 'hero'>,
  choice: ParagraphChoice,
): boolean {
  if (choice.type === 'item_required' && choice.requiredItem) {
    return hasInventoryItem(state.inventory, choice.requiredItem);
  }
  return true;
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
  const payload: GameState = {
    ...state,
    updatedAt: new Date().toISOString(),
  };
  try {
    store.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // При переполнении квоты localStorage сохраняем облегчённую копию без тяжёлых data:image строк
    const compactPayload = stripInlineImagesFromState(payload);
    store.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(compactPayload));
  }
}

/**
 * Загрузка автосохранения из localStorage.
 */
export function loadAutosave(storage?: KeyValueStorage): GameState | null {
  const store = resolveStorage(storage);
  const raw = store.getItem(AUTOSAVE_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isValidGameState(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Очистка автосохранения.
 */
export function clearAutosave(storage?: KeyValueStorage): void {
  const store = resolveStorage(storage);
  store.removeItem(AUTOSAVE_STORAGE_KEY);
}

/**
 * Загрузка всех 3 слотов закладок.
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
        return item as BookmarkSlot;
      }
      return null;
    });
  } catch {
    return emptySlots;
  }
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
  const trimmedTitle = title.trim() || `Закладка § ${paragraphNumber}`;
  const nowIso = new Date().toISOString();

  const slot: BookmarkSlot = {
    slotIndex,
    title: trimmedTitle,
    savedAt: nowIso,
    paragraphNumber,
    questTitle: state.questPassport.title,
    state: {
      ...state,
      updatedAt: nowIso,
    },
  };

  currentSlots[slotIndex] = slot;
  try {
    store.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(currentSlots));
  } catch {
    // При переполнении квоты очищаем тяжёлые inline base64-иллюстрации во всех слотах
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
      return obj.state;
    }
    if (isValidGameState(obj)) {
      return obj;
    }
  }

  throw new Error('Файл сохранения имеет неверную структуру или не относится к «Книге-Игре».');
}
