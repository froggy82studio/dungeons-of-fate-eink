/**
 * Архитектура графа и механическая матрица Тома IV — «Архипелаг Железного Прилива» (`iron-tide-offline`).
 *
 * Спецификации 007, 008, 010, 011, 012, 013:
 * - 500 узлов (§ 1..§ 500) в строго слоистом направленном графе L = 0..65 (без обратных циклов);
 * - 5 актов по 100 узлов (Акт I: 1–100, Акт II: 101–200, Акт III: 201–300, Акт IV: 301–400, Акт V: 401–500);
 * - 3 сквозные среды: надводные проливы, острова и Белый Маяк, подводная верфь и Собор Котлов;
 * - 12 улик, 10 схваток (все 4 черты, элитные враги с weaknessClue), 4 двухшаговые ловушки,
 *   7 кульминационных финалов на L = 65 (3 победы включая триумф с clue_required, 4 провала),
 *   6 скрытых предметных развилок (hiddenWhenLocked, >= 4 с расходом), 3 платные покупки (requiredGold)
 *   с бесплатным обходом, 4 улучшения экипировки (equippedGear), антиспойлер-якоря и морские гравюры.
 */

import type {
  Enemy,
  LoreNote,
  OfflineBookDefinition,
  ParagraphChoice,
  ParagraphEffects,
  StoryParagraph,
} from '../../../types/game';

export type Book04Route =
  | 'intro'
  | 'surface'
  | 'islands'
  | 'subsea'
  | 'hub'
  | 'finale';

export interface Book04BlueprintNode {
  readonly number: number;
  readonly act: 1 | 2 | 3 | 4 | 5;
  readonly layer: number;
  readonly route: Book04Route;
  readonly illustrationUrl?: string;
  readonly isMajorEvent?: boolean;
  readonly hasLoreNote: boolean;
  readonly loreNote?: LoreNote;
  readonly effects?: ParagraphEffects;
  readonly enemy?: Enemy;
  readonly victoryTargetParagraph?: number;
  readonly choices: readonly ParagraphChoice[];
  readonly isEnding?: 'victory' | 'defeat';
  readonly endingCause?: 'victory' | 'defeat' | 'trap' | 'combat_defeat';
}

interface LayerSpec {
  readonly layer: number;
  readonly act: 1 | 2 | 3 | 4 | 5;
  readonly start?: number;
  readonly end?: number;
  readonly nodes?: readonly number[];
}

function getLayerNodes(spec: LayerSpec): readonly number[] {
  if (spec.nodes) return spec.nodes;
  const out: number[] = [];
  for (let n = spec.start!; n <= spec.end!; n++) {
    out.push(n);
  }
  return out;
}

const LAYER_SPECS: readonly LayerSpec[] = [
  { layer: 0, act: 1, start: 1, end: 1 },
  { layer: 1, act: 1, start: 2, end: 4 },
  { layer: 2, act: 1, start: 5, end: 10 },
  { layer: 3, act: 1, start: 11, end: 18 },
  { layer: 4, act: 1, start: 19, end: 26 },
  { layer: 5, act: 1, start: 27, end: 34 },
  { layer: 6, act: 1, start: 35, end: 42 },
  { layer: 7, act: 1, start: 43, end: 50 },
  { layer: 8, act: 1, start: 51, end: 58 },
  { layer: 9, act: 1, start: 59, end: 66 },
  { layer: 10, act: 1, start: 67, end: 74 },
  { layer: 11, act: 1, start: 75, end: 83 },
  { layer: 12, act: 1, start: 84, end: 92 },
  { layer: 13, act: 1, start: 93, end: 100 },
  { layer: 14, act: 2, start: 101, end: 106 },
  { layer: 15, act: 2, start: 107, end: 114 },
  { layer: 16, act: 2, start: 115, end: 122 },
  { layer: 17, act: 2, start: 123, end: 130 },
  { layer: 18, act: 2, start: 131, end: 138 },
  { layer: 19, act: 2, start: 139, end: 146 },
  { layer: 20, act: 2, start: 147, end: 154 },
  { layer: 21, act: 2, start: 155, end: 162 },
  { layer: 22, act: 2, start: 163, end: 170 },
  { layer: 23, act: 2, start: 171, end: 178 },
  { layer: 24, act: 2, start: 179, end: 186 },
  { layer: 25, act: 2, start: 187, end: 194 },
  { layer: 26, act: 2, start: 195, end: 200 },
  { layer: 27, act: 3, start: 201, end: 206 },
  { layer: 28, act: 3, start: 207, end: 214 },
  { layer: 29, act: 3, start: 215, end: 222 },
  { layer: 30, act: 3, start: 223, end: 230 },
  { layer: 31, act: 3, start: 231, end: 238 },
  { layer: 32, act: 3, start: 239, end: 246 },
  { layer: 33, act: 3, start: 247, end: 254 },
  { layer: 34, act: 3, start: 255, end: 262 },
  { layer: 35, act: 3, start: 263, end: 270 },
  { layer: 36, act: 3, start: 271, end: 278 },
  { layer: 37, act: 3, start: 279, end: 286 },
  { layer: 38, act: 3, start: 287, end: 294 },
  { layer: 39, act: 3, start: 295, end: 300 },
  { layer: 40, act: 4, start: 301, end: 306 },
  { layer: 41, act: 4, start: 307, end: 314 },
  { layer: 42, act: 4, start: 315, end: 322 },
  { layer: 43, act: 4, start: 323, end: 330 },
  { layer: 44, act: 4, start: 331, end: 338 },
  { layer: 45, act: 4, start: 339, end: 346 },
  { layer: 46, act: 4, start: 347, end: 354 },
  { layer: 47, act: 4, start: 355, end: 362 },
  { layer: 48, act: 4, start: 363, end: 370 },
  { layer: 49, act: 4, start: 371, end: 378 },
  { layer: 50, act: 4, start: 379, end: 386 },
  { layer: 51, act: 4, start: 387, end: 394 },
  { layer: 52, act: 4, start: 395, end: 400 },
  { layer: 53, act: 5, start: 401, end: 406 },
  { layer: 54, act: 5, start: 407, end: 417 },
  { layer: 55, act: 5, start: 418, end: 429 },
  { layer: 56, act: 5, start: 430, end: 442 },
  {
    layer: 57,
    act: 5,
    nodes: [443, 444, 445, 446, 447, 448, 449, 450, 451, 453, 454, 455, 458, 462],
  },
  { layer: 58, act: 5, nodes: [452] },
  { layer: 59, act: 5, nodes: [460] },
  { layer: 60, act: 5, nodes: [456, 457, 459, 461] },
  { layer: 61, act: 5, start: 463, end: 470 },
  { layer: 62, act: 5, start: 471, end: 478 },
  { layer: 63, act: 5, start: 479, end: 486 },
  { layer: 64, act: 5, start: 487, end: 493 },
  { layer: 65, act: 5, start: 494, end: 500 },
];

const TRAP_NUMBERS = new Set<number>([98, 198, 298, 398]);
const TRIUMPH_VICTORY_NUMBER = 494;
// Выделенные узлы платных покупок (единственный вход с requiredGold)
const PAID_ONLY_TARGETS = new Set<number>([159, 160, 250]);

export const BOOK04_ILLUSTRATION_MAP: Readonly<Record<number, string>> = {
  1: '/engravings/engraving-18.jpg',
  12: '/engravings/engraving-17.jpg',
  20: '/engravings/engraving-02.jpg',
  32: '/engravings/engraving-17.jpg',
  41: '/engravings/engraving-19.jpg',
  56: '/engravings/engraving-08.jpg',
  79: '/engravings/engraving-03.jpg',
  90: '/engravings/engraving-19.jpg',
  96: '/engravings/engraving-12.jpg',
  98: '/engravings/ending-sea-trap.jpg',
  101: '/engravings/engraving-18.jpg',
  116: '/engravings/engraving-11.jpg',
  134: '/engravings/engraving-08.jpg',
  152: '/engravings/engraving-02.jpg',
  174: '/engravings/engraving-19.jpg',
  181: '/engravings/engraving-08.jpg',
  190: '/engravings/engraving-21.jpg',
  198: '/engravings/ending-sea-trap.jpg',
  201: '/engravings/engraving-18.jpg',
  224: '/engravings/engraving-05.jpg',
  234: '/engravings/engraving-09.jpg',
  242: '/engravings/engraving-18.jpg',
  252: '/engravings/engraving-21.jpg',
  274: '/engravings/engraving-08.jpg',
  290: '/engravings/engraving-01.jpg',
  298: '/engravings/ending-sea-trap.jpg',
  301: '/engravings/engraving-20.jpg',
  316: '/engravings/engraving-20.jpg',
  328: '/engravings/engraving-05.jpg',
  334: '/engravings/engraving-22.jpg',
  374: '/engravings/engraving-20.jpg',
  381: '/engravings/engraving-15.jpg',
  390: '/engravings/engraving-21.jpg',
  398: '/engravings/ending-sea-trap.jpg',
  401: '/engravings/engraving-22.jpg',
  426: '/engravings/engraving-21.jpg',
  452: '/engravings/engraving-22.jpg',
  491: '/engravings/engraving-21.jpg',
  492: '/engravings/engraving-18.jpg',
  494: '/engravings/ending-sea-victory.jpg',
  495: '/engravings/ending-sea-victory.jpg',
  496: '/engravings/ending-sea-victory.jpg',
  497: '/engravings/ending-sea-defeat.jpg',
  498: '/engravings/ending-sea-defeat.jpg',
  499: '/engravings/ending-sea-defeat.jpg',
  500: '/engravings/ending-sea-defeat.jpg',
};

export const BOOK04_MAJOR_EVENT_NODES = new Set<number>([
  1, 96, 181, 224, 281, 301, 381, 401, 452, 491, 492, 494, 495, 496, 497, 498,
  499, 500,
]);

export const BOOK04_LORE_NOTE_NODES = new Set<number>([
  1, 14, 27, 45, 68, 86, 102, 118, 136, 152, 168, 184, 203, 220, 238, 254, 270,
  286, 302, 318, 336, 354, 370, 386, 402, 418, 436, 450, 464, 474, 480, 486,
  491, 494,
]);

export const BOOK04_EFFECTS_MAP: Readonly<Record<number, ParagraphEffects>> = {
  // Акт I
  1: {
    chronicleFactsAdded: [
      'Адмиралтейский Суд нанял вас расследовать исчезновение пароходов у Архипелага Железного Прилива.',
    ],
  },
  7: { staminaDelta: 1 },
  11: {
    worldAnchorsAdded: ['Исчезнувшие угольные пароходы'],
    goldDelta: 3,
  },
  12: { worldAnchorsAdded: ['Исчезнувшие угольные пароходы'] },
  13: { worldAnchorsAdded: ['Исчезнувшие угольные пароходы'] },
  14: { worldAnchorsAdded: ['Исчезнувшие угольные пароходы'] },
  15: { worldAnchorsAdded: ['Исчезнувшие угольные пароходы'] },
  16: { worldAnchorsAdded: ['Исчезнувшие угольные пароходы'] },
  17: { worldAnchorsAdded: ['Исчезнувшие угольные пароходы'] },
  18: { worldAnchorsAdded: ['Исчезнувшие угольные пароходы'] },
  20: { cluesAdded: ['Жетон пропавшего кочегара'] },
  23: { cluesAdded: ['Жетон пропавшего кочегара'] },
  25: { cluesAdded: ['Жетон пропавшего кочегара'] },
  38: { cluesAdded: ['Клеймо Гильдии Чёрного Котла'] },
  41: { cluesAdded: ['Клеймо Гильдии Чёрного Котла'] },
  45: { goldDelta: 3, provisionsDelta: 1 },
  79: { itemsAdded: ['Багор лоцмана'] },
  82: { goldDelta: 2 },
  93: { worldAnchorsAdded: ['Затонувшая верфь Чёрной Котловины'] },
  94: { worldAnchorsAdded: ['Затонувшая верфь Чёрной Котловины'] },
  95: { worldAnchorsAdded: ['Затонувшая верфь Чёрной Котловины'] },
  96: {
    worldAnchorsAdded: ['Затонувшая верфь Чёрной Котловины'],
    cluesAdded: ['Зашифрованная лоция шкипера'],
    chronicleFactsAdded: [
      'Найдена зашифрованная лоция шкипера, указывающая путь к Белому Маяку и тайным шлюзам.',
    ],
  },
  97: { worldAnchorsAdded: ['Затонувшая верфь Чёрной Котловины'] },
  99: { worldAnchorsAdded: ['Затонувшая верфь Чёрной Котловины'] },
  100: { worldAnchorsAdded: ['Затонувшая верфь Чёрной Котловины'] },

  // Акт II
  108: { itemsAdded: ['Отмычка такелажника'], goldDelta: 2 },
  124: { itemsAdded: ['Свиток Огненного Копья'] },
  129: { cluesAdded: ['Депеша с адмиралтейской печатью'] },
  141: { itemsAdded: ['Абордажный клинок лоцмана'] },
  158: {
    cluesAdded: [
      'Депеша с адмиралтейской печатью',
      'Ампула соляного антитоксина',
    ],
  },
  159: {
    goldDelta: -4,
    provisionsDelta: 1,
    itemsAdded: ['Свиток Молнии'],
  },
  160: {
    goldDelta: -3,
    luckDelta: 1,
  },
  165: { cluesAdded: ['Ампула соляного антитоксина'] },
  170: { luckDelta: 1, staminaDelta: 2 },
  176: { cluesAdded: ['Схема клапанов шлюза № 4'] },
  181: {
    itemsAdded: ['Стальной щит капера', 'Свиток Ледяных Оков'],
  },
  182: { itemsAdded: ['Карбидный фонарь с клапаном'] },

  // Акт III
  224: {
    cluesAdded: ['Дневник смотрительницы Селены'],
    worldAnchorsAdded: ['Измена лорда-лоцмана Корвина Вейла'],
    chronicleFactsAdded: [
      'Дневник смотрительницы Селены Орн изобличил главу лоцманов Корвина Вейла.',
    ],
  },
  228: { itemsAdded: ['Свиток Щита Предков'] },
  241: {
    itemsAdded: ['Амулет удачи маячника', 'Свиток Молнии'],
  },
  245: {
    cluesAdded: ['Дневник смотрительницы Селены'],
    worldAnchorsAdded: ['Измена лорда-лоцмана Корвина Вейла'],
  },
  250: {
    goldDelta: -5,
    staminaDelta: 2,
    itemsAdded: ['Свиток Щита Предков'],
  },
  260: { cluesAdded: ['Латунный ключ кессонного лифта'] },
  262: { itemsAdded: ['Медный панцирь лоцмана'] },
  281: {
    cluesAdded: ['Камертон глубинного резонанса'],
    itemsAdded: ['Свиток Огненного Копья'],
    initialSkillDelta: 1,
  },

  // Акт IV
  308: { itemsAdded: ['Магнитный ключ докера'] },
  324: { itemsAdded: ['Свиток Щита Предков'] },
  328: {
    cluesAdded: ['Исповедь зодчего Никлауса Рена'],
    worldAnchorsAdded: ['Измена лорда-лоцмана Корвина Вейла'],
  },
  341: {
    cluesAdded: ['Медный перстень Старшего Механика'],
    itemsAdded: ['Свиток Молнии'],
  },
  381: {
    cluesAdded: ['Глубинный Патент Чёрной Котловины'],
    worldAnchorsAdded: ['Глубинный Патент Чёрной Котловины'],
    chronicleFactsAdded: [
      'Добыт подлинный Глубинный Патент Чёрной Котловины — главное доказательство для Суда Адмиралтейства.',
    ],
  },

  // Акт V
  433: {
    itemsAdded: ['Свиток Огненного Копья', 'Свиток Ледяных Оков'],
  },
  460: { itemsAdded: ['Свиток Щита Предков'] },
  476: { itemsAdded: ['Свиток Молнии'] },
};

export const BOOK04_COMBATS: Readonly<
  Record<number, { readonly enemy: Enemy; readonly victoryTargetParagraph: number }>
> = {
  32: {
    enemy: {
      id: 'b4-tar-ghoul',
      name: 'Смоляной упырь трюма',
      skill: 7,
      stamina: 6,
      maxStamina: 6,
      trait: 'fire_vulnerable',
      description:
        'Вымокшая в мазуте и тёмной смоле тварь заброшенных отсеков; вспыхивает от любого огня.',
      canFlee: true,
      fleeTargetParagraph: 40,
    },
    victoryTargetParagraph: 39,
  },
  56: {
    enemy: {
      id: 'b4-brass-automaton',
      name: 'Автоматон-лоцман в медной броне',
      skill: 7,
      stamina: 8,
      maxStamina: 8,
      trait: 'armored',
      description:
        'Громоздкий паровой механизм с клёпаным панцирем и тяжёлым цепным клевцом.',
      canFlee: true,
      fleeTargetParagraph: 64,
    },
    victoryTargetParagraph: 63,
  },
  134: {
    enemy: {
      id: 'b4-harpoon-brute',
      name: 'Гарпунёр-мутант каперского дока',
      skill: 8,
      stamina: 8,
      maxStamina: 8,
      trait: 'heavy_strike',
      description:
        'Изуродованный глубинами пират, орудующий тяжёлым зубчатым гарпуном.',
      canFlee: true,
      fleeTargetParagraph: 142,
    },
    victoryTargetParagraph: 141,
  },
  174: {
    enemy: {
      id: 'b4-coral-drowned',
      name: 'Коралловый утопленник свайного тракта',
      skill: 8,
      stamina: 9,
      maxStamina: 9,
      trait: 'regenerating',
      description:
        'Морской симбионт, чья хитиновая плоть затягивает раны солёной водой.',
      canFlee: true,
      fleeTargetParagraph: 182,
    },
    victoryTargetParagraph: 181,
  },
  234: {
    enemy: {
      id: 'b4-oil-wraith',
      name: 'Масляный дух маячной жаровни',
      skill: 9,
      stamina: 9,
      maxStamina: 9,
      trait: 'fire_vulnerable',
      description:
        'Сгусток проклятого чёрного масла, оберегающий подступы к башне Маяка.',
      canFlee: true,
      fleeTargetParagraph: 240,
    },
    victoryTargetParagraph: 241,
  },
  274: {
    enemy: {
      id: 'b4-anchor-golem',
      name: 'Якорный голем старой верфи',
      skill: 9,
      stamina: 11,
      maxStamina: 11,
      trait: 'heavy_strike',
      description:
        'Исполин из корабельных цепей и чугунных якорей, стерегущий подъёмник.',
      canFlee: false,
    },
    victoryTargetParagraph: 281,
  },
  334: {
    enemy: {
      id: 'b4-vent-symbiont',
      name: 'Симбионт термального разлома',
      skill: 9,
      stamina: 10,
      maxStamina: 10,
      trait: 'regenerating',
      description:
        'Живучая глубоководная тварь, питающаяся жаром подводных гейзеров.',
      canFlee: true,
      fleeTargetParagraph: 342,
    },
    victoryTargetParagraph: 341,
  },
  374: {
    enemy: {
      id: 'b4-riveted-diver',
      name: 'Склёпанный водолаз-страж эллинга',
      skill: 10,
      stamina: 12,
      maxStamina: 12,
      trait: 'armored',
      weaknessClue: 'Схема клапанов шлюза № 4',
      description:
        'Огромный бронированный страж в тяжёлом медном скафандре у тайника зодчего.',
      canFlee: false,
    },
    victoryTargetParagraph: 381,
  },
  426: {
    enemy: {
      id: 'b4-abyss-engineer-shadow',
      name: 'Тень Старшего Механика бездны',
      skill: 10,
      stamina: 10,
      maxStamina: 10,
      trait: 'armored',
      weaknessClue: 'Камертон глубинного резонанса',
      description:
        'Прикованный к главному редуктору призрак в медных латах, оглушаемый звуком камертона.',
      canFlee: true,
      fleeTargetParagraph: 434,
    },
    victoryTargetParagraph: 433,
  },
  452: {
    enemy: {
      id: 'b4-corwin-vale',
      name: 'Лорд-лоцман Корвин Вейл в экзо-латах',
      skill: 11,
      stamina: 14,
      maxStamina: 14,
      trait: 'heavy_strike',
      weaknessClue: 'Медный перстень Старшего Механика',
      description:
        'Истинный главарь заговора в паровом экзоскелете из литой латуни и рунной стали.',
      canFlee: false,
    },
    victoryTargetParagraph: 460,
  },
};

function getActFromLayer(layer: number): 1 | 2 | 3 | 4 | 5 {
  for (const spec of LAYER_SPECS) {
    if (spec.layer === layer) return spec.act;
  }
  return 5;
}

function getRouteForNode(
  act: 1 | 2 | 3 | 4 | 5,
  layer: number,
  indexInLayer: number,
  layerSize: number,
): Book04Route {
  if (layer === 0) return 'intro';
  if (layer === 65) return 'finale';
  if (
    layer === 13 ||
    layer === 26 ||
    layer === 39 ||
    layer === 52 ||
    layer === 64
  ) {
    return 'hub';
  }
  if (act === 1) return 'surface';
  if (act === 2 || act === 3) return 'islands';
  if (act === 4) return 'subsea';
  return indexInLayer < layerSize / 2 ? 'subsea' : 'hub';
}

function buildDefaultLayerTargets(
  sourceNum: number,
  sourceIndex: number,
  currentLayer: LayerSpec,
  nextLayer: LayerSpec,
): readonly number[] {
  const curNodes = getLayerNodes(currentLayer);
  const nextNodes = getLayerNodes(nextLayer).filter(
    (n) => !TRAP_NUMBERS.has(n) && !PAID_ONLY_TARGETS.has(n),
  );

  // Гарантируем, что у каждого узла текущего слоя 2 чистых перехода вперёд,
  // а каждый открытый узел следующего слоя имеет входящее ребро.
  const curSize = curNodes.length;
  if (currentLayer.layer === 0) {
    return [2, 3, 4];
  }
  if (currentLayer.layer === 64) {
    if (sourceNum === 491) return [495, 498, 499];
    if (sourceNum === 492) return [496, 497, 500];
    if (sourceNum === 487) return [495, 497];
    if (sourceNum === 488) return [495, 498];
    if (sourceNum === 489) return [496, 498, 499];
    if (sourceNum === 490) return [495, 497, 499];
    return [496, 499, 500];
  }

  // Особая привязка, чтобы перед 494 на L=64 в 491/492 обязательно входили пути из 485/486,
  // а бои 32, 56, 134, 174, 234, 274, 334, 374, 426, 452 и ключевые проверки были 100% связаны.
  const nextCount = nextNodes.length;
  if (nextCount === 1) {
    return [nextNodes[0]];
  }
  const primaryIdx = Math.floor((sourceIndex * nextCount) / curSize) % nextCount;
  const secondaryIdx = (primaryIdx + 1) % nextCount;
  const t1 = nextNodes[primaryIdx];
  const t2 = nextNodes[secondaryIdx];
  return t1 === t2 ? [t1] : [t1, t2];
}

function buildChoicesForNode(
  num: number,
  currentLayer: LayerSpec,
  nextLayer: LayerSpec | undefined,
): readonly ParagraphChoice[] {
  if (TRAP_NUMBERS.has(num) || (num >= 494 && num <= 500)) {
    return [];
  }

  const combatSpec = BOOK04_COMBATS[num];
  if (combatSpec) {
    return [
      {
        id: `c-${num}-combat`,
        text: `Вступить в бой: ${combatSpec.enemy.name}`,
        targetParagraph: combatSpec.victoryTargetParagraph,
        type: 'combat',
      },
    ];
  }

  // Сюжетные ловушки с двухшаговым предупреждением (Шаг 1)
  if (num === 90) {
    return [
      {
        id: 'c-90-safe',
        text: 'Отвести катер на тихий ход по безопасной протоке фарватера',
        targetParagraph: 96,
        type: 'normal',
      },
      {
        id: 'c-90-hook',
        text: 'Оттолкнуть шипящую паровую мину багром лоцмана и пройти напрямую',
        targetParagraph: 97,
        type: 'item_required',
        requiredItem: 'Багор лоцмана',
        hiddenWhenLocked: true,
      },
      {
        id: 'c-90-risk',
        text: 'Проскочить мимо плавающей мины на полном пару (проверка Удачи)',
        targetParagraph: 97,
        failureTargetParagraph: 98,
        type: 'luck_check',
      },
    ];
  }
  if (num === 190) {
    return [
      {
        id: 'c-190-safe',
        text: 'Подняться на сухую сервисную галерею над приливным шлюзом',
        targetParagraph: 195,
        type: 'normal',
      },
      {
        id: 'c-190-lantern',
        text: 'Осветить защёлки карбидным фонарём с клапаном и пройти короткой штольней',
        targetParagraph: 197,
        type: 'item_required',
        requiredItem: 'Карбидный фонарь с клапаном',
        consumedItems: ['Карбидный фонарь с клапаном'],
        hiddenWhenLocked: true,
      },
      {
        id: 'c-190-risk',
        text: 'Пробежать под вибрирующим приливным шлюзом (проверка Мастерства)',
        targetParagraph: 197,
        failureTargetParagraph: 198,
        type: 'skill_check',
      },
    ];
  }
  if (num === 290) {
    return [
      {
        id: 'c-290-safe',
        text: 'Спуститься по высеченным в базальте ступеням маяка',
        targetParagraph: 295,
        type: 'normal',
      },
      {
        id: 'c-290-risk',
        text: 'Довериться старой тросовой лебёдке над обрывом (проверка Мастерства)',
        targetParagraph: 297,
        failureTargetParagraph: 298,
        type: 'skill_check',
      },
    ];
  }
  if (num === 390) {
    return [
      {
        id: 'c-390-safe',
        text: 'Перекрыть балластный люк и обойти через холодный технический лаз',
        targetParagraph: 395,
        type: 'normal',
      },
      {
        id: 'c-390-ice',
        text: 'Сковать свитком Ледяных Оков свищ перегретой трубы (расходуется)',
        targetParagraph: 397,
        type: 'item_required',
        requiredItem: 'Свиток Ледяных Оков',
        consumedItems: ['Свиток Ледяных Оков'],
        hiddenWhenLocked: true,
      },
      {
        id: 'c-390-risk',
        text: 'Проскочить мимо ревущего паропровода на задержке дыхания (проверка Удачи)',
        targetParagraph: 397,
        failureTargetParagraph: 398,
        type: 'luck_check',
      },
    ];
  }

  // Платные узлы торговли (Спека 011)
  if (num === 152) {
    return [
      {
        id: 'c-152-scroll',
        text: 'Купить у торговца дока Свиток Молнии и судовой паёк (4 зол.)',
        targetParagraph: 159,
        type: 'normal',
        requiredGold: 4,
      },
      {
        id: 'c-152-guide',
        text: 'Нанять беглого кочегара показать тайный причал (3 зол.)',
        targetParagraph: 160,
        type: 'normal',
        requiredGold: 3,
      },
      {
        id: 'c-152-leave',
        text: 'Обойти плавучий рынок «Ржавый Клевец» без трат',
        targetParagraph: 161,
        type: 'normal',
      },
    ];
  }
  if (num === 242) {
    return [
      {
        id: 'c-242-buy',
        text: 'Выкупить у контрабандиста резервный защитный свиток и отдых (5 зол.)',
        targetParagraph: 250,
        type: 'normal',
        requiredGold: 5,
      },
      {
        id: 'c-242-free',
        text: 'Отказаться от сделки и подняться к обсерватории Маяка',
        targetParagraph: 251,
        type: 'normal',
      },
    ];
  }

  // Скрытые предметные выборы и проверки улик
  if (num === 116) {
    return [
      {
        id: 'c-116-clue',
        text: 'Открыть судовой сундук по номеру жетона пропавшего кочегара',
        targetParagraph: 124,
        type: 'clue_required',
        requiredClue: 'Жетон пропавшего кочегара',
      },
      {
        id: 'c-116-lockpick',
        text: 'Взломать боковой замок сундука отмычкой такелажника (расходуется)',
        targetParagraph: 124,
        type: 'item_required',
        requiredItem: 'Отмычка такелажника',
        consumedItems: ['Отмычка такелажника'],
        hiddenWhenLocked: true,
      },
      {
        id: 'c-116-normal',
        text: 'Оставить запертый рундук и пройти к каперскому молу',
        targetParagraph: 125,
        type: 'normal',
      },
    ];
  }
  if (num === 120) {
    return [
      {
        id: 'c-120-clue',
        text: 'Предъявить клеймо Гильдии Чёрного Котла дозорному на шлюзе',
        targetParagraph: 129,
        type: 'clue_required',
        requiredClue: 'Клеймо Гильдии Чёрного Котла',
      },
      {
        id: 'c-120-normal',
        text: 'Проскользнуть мимо пирса под прикрытием ночного тумана',
        targetParagraph: 128,
        type: 'normal',
      },
    ];
  }
  if (num === 150) {
    return [
      {
        id: 'c-150-clue',
        text: 'Сверить зашифрованную лоцию шкипера с потайным рундуком бухты',
        targetParagraph: 158,
        type: 'clue_required',
        requiredClue: 'Зашифрованная лоция шкипера',
      },
      {
        id: 'c-150-normal',
        text: 'Пройти вдоль прибрежных складов дальше на остров',
        targetParagraph: 157,
        type: 'normal',
      },
    ];
  }
  if (num === 216) {
    return [
      {
        id: 'c-216-clue',
        text: 'Потребовать отчёт у смотрительницы Селены по адмиралтейской депеше',
        targetParagraph: 224,
        type: 'clue_required',
        requiredClue: 'Депеша с адмиралтейской печатью',
      },
      {
        id: 'c-216-normal',
        text: 'Осмотреть нижний ярус башни Белого Маяка',
        targetParagraph: 223,
        type: 'normal',
      },
    ];
  }
  if (num === 220) {
    return [
      {
        id: 'c-220-clue',
        text: 'Использовать соляной антитоксин для прохода сквозь серные фумаролы',
        targetParagraph: 228,
        type: 'clue_required',
        requiredClue: 'Ампула соляного антитоксина',
      },
      {
        id: 'c-220-normal',
        text: 'Обойти фумаролы по каменистому карнизу',
        targetParagraph: 227,
        type: 'normal',
      },
    ];
  }
  if (num === 252) {
    return [
      {
        id: 'c-252-clue',
        text: 'Стравить давление кессонного люка по схеме клапанов шлюза № 4',
        targetParagraph: 260,
        type: 'clue_required',
        requiredClue: 'Схема клапанов шлюза № 4',
      },
      {
        id: 'c-252-fire',
        text: 'Срезать свитком Огненного Копья прикипевшие болты люка (расходуется)',
        targetParagraph: 260,
        type: 'item_required',
        requiredItem: 'Свиток Огненного Копья',
        consumedItems: ['Свиток Огненного Копья'],
        hiddenWhenLocked: true,
      },
      {
        id: 'c-252-normal',
        text: 'Спуститься к причалу ремонтного эллинга по старой лестнице',
        targetParagraph: 259,
        type: 'normal',
      },
    ];
  }
  if (num === 316) {
    return [
      {
        id: 'c-316-clue',
        text: 'Запустить кессонный лифт латунным ключом смотрителей',
        targetParagraph: 324,
        type: 'clue_required',
        requiredClue: 'Латунный ключ кессонного лифта',
      },
      {
        id: 'c-316-mag',
        text: 'Отпереть аварийный боковой шлюз магнитным ключом докера',
        targetParagraph: 324,
        type: 'item_required',
        requiredItem: 'Магнитный ключ докера',
        hiddenWhenLocked: true,
      },
      {
        id: 'c-316-normal',
        text: 'Продолжить спуск в медном скафандре по якорным цепям',
        targetParagraph: 325,
        type: 'normal',
      },
    ];
  }
  if (num === 320) {
    return [
      {
        id: 'c-320-clue',
        text: 'Оглушить глубинные мины камертоном резонанса',
        targetParagraph: 328,
        type: 'clue_required',
        requiredClue: 'Камертон глубинного резонанса',
      },
      {
        id: 'c-320-normal',
        text: 'Осторожно обойти минное поле среди коралловых колонн',
        targetParagraph: 329,
        type: 'normal',
      },
    ];
  }
  if (num === 352) {
    return [
      {
        id: 'c-352-clue',
        text: 'Сопоставить дневник Селены с архивом затопленной штурманской',
        targetParagraph: 359,
        type: 'clue_required',
        requiredClue: 'Дневник смотрительницы Селены',
      },
      {
        id: 'c-352-normal',
        text: 'Двинуться вдоль труб термального коллектора',
        targetParagraph: 360,
        type: 'normal',
      },
    ];
  }
  if (num === 442) {
    return [
      {
        id: 'c-442-clue',
        text: 'Заглушить гул проклятых труб камертоном глубинного резонанса',
        targetParagraph: 449,
        type: 'clue_required',
        requiredClue: 'Камертон глубинного резонанса',
      },
      {
        id: 'c-442-normal',
        text: 'Пробиться сквозь паровую завесу к верхнему ярусу Собора Котлов',
        targetParagraph: 450,
        type: 'normal',
      },
    ];
  }
  if (num === 456) {
    return [
      {
        id: 'c-456-clue',
        text: 'Предъявить клеймо Гильдии Чёрного Котла у караульной переборки',
        targetParagraph: 464,
        type: 'clue_required',
        requiredClue: 'Клеймо Гильдии Чёрного Котла',
      },
      {
        id: 'c-456-normal',
        text: 'Перелезть по трубопроводу над машинным залом',
        targetParagraph: 463,
        type: 'normal',
      },
    ];
  }
  if (num === 466) {
    return [
      {
        id: 'c-466-clue',
        text: 'Сверить шифр лоции с журналом отгрузок верфи',
        targetParagraph: 473,
        type: 'clue_required',
        requiredClue: 'Зашифрованная лоция шкипера',
      },
      {
        id: 'c-466-normal',
        text: 'Направиться к центральной переборке главного котла',
        targetParagraph: 474,
        type: 'normal',
      },
    ];
  }
  if (num === 469) {
    return [
      {
        id: 'c-469-clue',
        text: 'Вложить жетон кочегара в контрольный замок поминального регистра',
        targetParagraph: 476,
        type: 'clue_required',
        requiredClue: 'Жетон пропавшего кочегара',
      },
      {
        id: 'c-469-normal',
        text: 'Пройти по железным мосткам вдоль маховика',
        targetParagraph: 475,
        type: 'normal',
      },
    ];
  }
  if (num === 472) {
    return [
      {
        id: 'c-472-clue',
        text: 'Закрыть главный паровой обвод по схеме клапанов шлюза № 4',
        targetParagraph: 480,
        type: 'clue_required',
        requiredClue: 'Схема клапанов шлюза № 4',
      },
      {
        id: 'c-472-normal',
        text: 'Спуститься к нижней палубе утопленного флагмана',
        targetParagraph: 479,
        type: 'normal',
      },
    ];
  }
  if (num === 477) {
    return [
      {
        id: 'c-477-clue',
        text: 'Огласить депешу с адмиралтейской печатью перед уцелевшими матросами',
        targetParagraph: 484,
        type: 'clue_required',
        requiredClue: 'Депеша с адмиралтейской печатью',
      },
      {
        id: 'c-477-normal',
        text: 'Подняться к верхнему мостику Собора Котлов',
        targetParagraph: 483,
        type: 'normal',
      },
    ];
  }
  if (num === 481) {
    return [
      {
        id: 'c-481-clue',
        text: 'Запереть аварийный контур медным перстнем Старшего Механика',
        targetParagraph: 488,
        type: 'clue_required',
        requiredClue: 'Медный перстень Старшего Механика',
      },
      {
        id: 'c-481-normal',
        text: 'Выйти к шлюзу всплытия батискафа',
        targetParagraph: 487,
        type: 'normal',
      },
    ];
  }
  if (num === 485) {
    return [
      {
        id: 'c-485-clue',
        text: 'Зачитать исповедь зодчего Никлауса Рена у пульта главного котла',
        targetParagraph: 491,
        type: 'clue_required',
        requiredClue: 'Исповедь зодчего Никлауса Рена',
      },
      {
        id: 'c-485-normal',
        text: 'Подойти к своду развязки над главным котлом',
        targetParagraph: 492,
        type: 'normal',
      },
    ];
  }

  // Предфинальные развилки L = 64 перед § 494–500 (единственный вход в § 494 — через clue_required)
  if (num === 491) {
    return [
      {
        id: 'c-491-triumph',
        text: 'Вложить Глубинный Патент в замок котла и передать улики Суду Адмиралтейства',
        targetParagraph: TRIUMPH_VICTORY_NUMBER,
        type: 'clue_required',
        requiredClue: 'Глубинный Патент Чёрной Котловины',
      },
      {
        id: 'c-491-v1',
        text: 'Разбить главный маховик силой клинка и затопить котельную',
        targetParagraph: 495,
        type: 'normal',
      },
      {
        id: 'c-491-d2',
        text: 'Довериться ложному слову лорда-лоцмана и вернуться в порт без Патента',
        targetParagraph: 498,
        type: 'normal',
      },
      {
        id: 'c-491-d3',
        text: 'Взорвать переборку ценой собственного пути всплытия',
        targetParagraph: 499,
        type: 'normal',
      },
    ];
  }
  if (num === 492) {
    return [
      {
        id: 'c-492-triumph',
        text: 'Остановить котёл по Глубинному Патенту и зажечь Белый Маяк на рассвете',
        targetParagraph: TRIUMPH_VICTORY_NUMBER,
        type: 'clue_required',
        requiredClue: 'Глубинный Патент Чёрной Котловины',
      },
      {
        id: 'c-492-v2',
        text: 'Подняться на батискафе к катеру «Кальмар» со спасённым экипажем',
        targetParagraph: 496,
        type: 'normal',
      },
      {
        id: 'c-492-d1',
        text: 'Упустить флагманский пароход заговорщиков в штормовом тумане',
        targetParagraph: 497,
        type: 'normal',
      },
      {
        id: 'c-492-d4',
        text: 'Отступить на разрушенный причал в сгущающийся ядовитый туман',
        targetParagraph: 500,
        type: 'normal',
      },
    ];
  }

  if (num === 460) {
    return [
      {
        id: 'c-460-watch',
        text: 'Подойти к караульной переборке машинного зала',
        targetParagraph: 456,
        type: 'normal',
      },
      {
        id: 'c-460-stairs',
        text: 'Подняться по крутому обходному трапу',
        targetParagraph: 457,
        type: 'normal',
      },
      {
        id: 'c-460-blueprints',
        text: 'Проскользнуть в тихую комнату чертежей',
        targetParagraph: 459,
        type: 'normal',
      },
      {
        id: 'c-460-crane',
        text: 'Выйти в отсек подъёмного крана',
        targetParagraph: 461,
        type: 'normal',
      },
    ];
  }

  if (!nextLayer) return [];

  const curNodes = getLayerNodes(currentLayer);
  const sourceIdx = Math.max(0, curNodes.indexOf(num));
  const targets = buildDefaultLayerTargets(num, sourceIdx, currentLayer, nextLayer);
  return targets.map((t, idx) => ({
    id: `c-${num}-${idx === 0 ? 'a' : idx === 1 ? 'b' : 'c'}`,
    text:
      idx === 0
        ? `Продолжить путь вперёд (основной рубеж ${currentLayer.layer + 1})`
        : `Выбрать обходной маршрут (рубеж ${currentLayer.layer + 1})`,
    targetParagraph: t,
    type: 'normal',
  }));
}

function createBlueprintNodes(): readonly Book04BlueprintNode[] {
  const layerByNumber = new Map<number, LayerSpec>();
  for (const spec of LAYER_SPECS) {
    for (const n of getLayerNodes(spec)) {
      layerByNumber.set(n, spec);
    }
  }

  const nodes: Book04BlueprintNode[] = [];

  for (let num = 1; num <= 500; num++) {
    const spec = layerByNumber.get(num)!;
    const nextSpec = LAYER_SPECS.find((s) => s.layer === spec.layer + 1);
    const layerNodes = getLayerNodes(spec);
    const layerSize = layerNodes.length;
    const indexInLayer = Math.max(0, layerNodes.indexOf(num));
    const route = getRouteForNode(spec.act, spec.layer, indexInLayer, layerSize);
    const combat = BOOK04_COMBATS[num];
    const isTrap = TRAP_NUMBERS.has(num);
    const isCulminationVictory = num >= 494 && num <= 496;
    const isCulminationDefeat = num >= 497 && num <= 500;

    nodes.push({
      number: num,
      act: spec.act,
      layer: spec.layer,
      route,
      ...(BOOK04_ILLUSTRATION_MAP[num]
        ? { illustrationUrl: BOOK04_ILLUSTRATION_MAP[num] }
        : {}),
      ...(BOOK04_MAJOR_EVENT_NODES.has(num) ? { isMajorEvent: true } : {}),
      hasLoreNote: BOOK04_LORE_NOTE_NODES.has(num),
      ...(BOOK04_EFFECTS_MAP[num] ? { effects: BOOK04_EFFECTS_MAP[num] } : {}),
      ...(combat
        ? {
            enemy: combat.enemy,
            victoryTargetParagraph: combat.victoryTargetParagraph,
          }
        : {}),
      choices: buildChoicesForNode(num, spec, nextSpec),
      ...(isTrap
        ? { isEnding: 'defeat' as const, endingCause: 'trap' as const }
        : {}),
      ...(isCulminationVictory
        ? { isEnding: 'victory' as const, endingCause: 'victory' as const }
        : {}),
      ...(isCulminationDefeat
        ? { isEnding: 'defeat' as const, endingCause: 'defeat' as const }
        : {}),
    });
  }

  // Явно обеспечиваем гарантию прямых путей к боям и ключевым узлам слоёв
  // без пересоздания циклов, если стандартная сетка не дала входящего ребра в какой-то узел:
  const incomingCounts = new Map<number, number>();
  for (let num = 1; num <= 500; num++) incomingCounts.set(num, 0);
  for (const node of nodes) {
    if (node.victoryTargetParagraph) {
      incomingCounts.set(
        node.victoryTargetParagraph,
        (incomingCounts.get(node.victoryTargetParagraph) ?? 0) + 1,
      );
    }
    if (node.enemy?.fleeTargetParagraph) {
      incomingCounts.set(
        node.enemy.fleeTargetParagraph,
        (incomingCounts.get(node.enemy.fleeTargetParagraph) ?? 0) + 1,
      );
    }
    for (const c of node.choices) {
      incomingCounts.set(c.targetParagraph, (incomingCounts.get(c.targetParagraph) ?? 0) + 1);
      if (c.failureTargetParagraph) {
        incomingCounts.set(
          c.failureTargetParagraph,
          (incomingCounts.get(c.failureTargetParagraph) ?? 0) + 1,
        );
      }
    }
  }

  // Добавляем недостающие входящие рёбра из предыдущего слоя (для 100% достижимости)
  const mutableNodes = nodes.map((n) => ({
    ...n,
    choices: [...n.choices],
  }));

  // Гарантируем явную привязку к каждому бою, ловушке, 491/492 и источнику предметов
  const requiredPrevLayerEdges: ReadonlyArray<readonly [number, number]> = [
    [25, 32],
    [49, 56],
    [71, 79],
    [79, 90],
    [102, 108],
    [108, 116],
    [116, 124],
    [124, 134],
    [144, 152],
    [166, 174],
    [181, 190],
    [182, 190],
    [226, 234],
    [234, 242],
    [244, 252],
    [266, 274],
    [281, 290],
    [301, 308],
    [308, 316],
    [326, 334],
    [366, 374],
    [381, 390],
    [382, 390],
    [414, 426],
    [444, 452],
    [485, 491],
    [486, 492],
  ];

  for (const [fromNum, toNum] of requiredPrevLayerEdges) {
    const parent = mutableNodes[fromNum - 1];
    if (
      parent.enemy ||
      parent.isEnding ||
      parent.choices.some((c) => c.targetParagraph === toNum)
    ) {
      continue;
    }
    parent.choices.push({
      id: `c-${fromNum}-link-${toNum}`,
      text: 'Свернуть на смежный участок маршрута',
      targetParagraph: toNum,
      type: 'normal',
    });
  }

  // Добиваем любой узел без входящих рёбер из предыдущего слоя (исключая paid-only и triumph)
  for (let num = 2; num <= 500; num++) {
    if (PAID_ONLY_TARGETS.has(num) || num === TRIUMPH_VICTORY_NUMBER) continue;
    const hasIncoming = mutableNodes.some(
      (parent) =>
        parent.victoryTargetParagraph === num ||
        parent.enemy?.fleeTargetParagraph === num ||
        parent.choices.some(
          (c) => c.targetParagraph === num || c.failureTargetParagraph === num,
        ),
    );
    if (hasIncoming) continue;

    const targetSpec = layerByNumber.get(num)!;
    const prevSpec = LAYER_SPECS.find((s) => s.layer === targetSpec.layer - 1);
    if (!prevSpec) continue;

    const prevLayerNodes = getLayerNodes(prevSpec);
    // Берём первый не-боевой, не-финальный, не-платный/специальный родитель предыдущего слоя
    let candidateParentNum = prevLayerNodes[0];
    for (const p of prevLayerNodes) {
      const candidate = mutableNodes[p - 1];
      if (
        !candidate.enemy &&
        !candidate.isEnding &&
        p !== 152 &&
        p !== 242 &&
        p !== 90 &&
        p !== 190 &&
        p !== 290 &&
        p !== 390
      ) {
        candidateParentNum = p;
        break;
      }
    }
    const parent = mutableNodes[candidateParentNum - 1];
    parent.choices.push({
      id: `c-${candidateParentNum}-reach-${num}`,
      text: 'Выйти к следующему рубежу пути',
      targetParagraph: num,
      type: 'normal',
    });
  }

  return mutableNodes;
}

export const BOOK04_BLUEPRINT_NODES: readonly Book04BlueprintNode[] =
  createBlueprintNodes();

/**
 * Формирует структурный прототип Тома IV по матрице графа для математической верификации
 * топологии, улик, боёв, ловушек, скрытых выборов, золотых замков и морских исходов
 * до финального литературного наполнения в act1.ts..act5.ts.
 */
export function buildBook04StructuralPrototype(): OfflineBookDefinition {
  const map: Record<number, StoryParagraph> = {};

  for (const node of BOOK04_BLUEPRINT_NODES) {
    map[node.number] = {
      number: node.number,
      title: `Сцена № ${node.number}`,
      ...(node.illustrationUrl ? { illustrationUrl: node.illustrationUrl } : {}),
      ...(node.isMajorEvent ? { isMajorEvent: true } : {}),
      ...(node.hasLoreNote
        ? {
            loreNote: {
              title: `Судовая запись № ${node.number}`,
              text: 'Выдержка из архивной лоции Архипелага Железного Прилива.',
            },
          }
        : {}),
      content: [
        `Прототип сцены Акта ${node.act} (слой глубины ${node.layer}, ветка ${node.route}).`,
        'Второй обязательный абзац структурной проверки графа.',
      ],
      ...(node.effects ? { effects: node.effects } : {}),
      ...(node.enemy ? { enemy: node.enemy } : {}),
      ...(node.victoryTargetParagraph !== undefined
        ? { victoryTargetParagraph: node.victoryTargetParagraph }
        : {}),
      choices: node.choices,
      ...(node.isEnding ? { isEnding: node.isEnding } : {}),
      ...(node.endingCause ? { endingCause: node.endingCause } : {}),
    };
  }

  return {
    id: 'iron-tide-offline',
    title: 'Архипелаг Железного Прилива',
    subtitle: 'Полная книга-игра · 500 параграфов',
    synopsis:
      'Угольные пароходы исчезают в туманах Архипелага Железного Прилива, а на рифы выбрасывает пустые медные скафандры. Нанятый на броненосный катер «Кальмар», вы расследуете сговор лоцманов среди островов и спускаетесь на батискафе к затопленной верфи-некрополю.',
    coverImage: '/covers/iron-tide.jpg',
    handsCoverImage: '/covers/iron-tide-hands.jpg',
    outcomeEngravingTheme: 'maritime',
    paragraphsCount: 500,
    estimatedSteps: '60–80 шагов',
    paragraphsMap: map,
  };
}
