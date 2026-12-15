/**
 * Универсальный детерминированный валидатор графа полной офлайн книги-игры
 * (Спецификация 008, Задача T092).
 *
 * Проверяет каждую книгу на соответствие стандартам объёма (420–500 параграфов),
 * целостности переходов, 100% достижимости из § 1, отсутствия тупиков без isEnding,
 * баланса финалов (3+ победы, 3+ кульминационных провала) на длине 55–80 шагов,
 * 3–5 двухшаговых ловушек с предупреждениями, доступности всех улик clue_required,
 * покрытия всех 4 черт врагов в 8+ боях, 25+ сносок loreNote и локальных гравюр /engravings/*.
 */

import type {
  EnemyTrait,
  OfflineBookDefinition,
  OfflineBookValidationOptions,
  OfflineBookValidationReport,
  StoryParagraph,
} from '../types/game';
import {
  MARITIME_OUTCOME_ENGRAVINGS,
  MAX_CLUES,
  OUTCOME_ENGRAVINGS,
  STARTER_GOLD,
} from './gameEngine';

const STARTER_GEAR_KEYS = new Set<string>([
  'меч',
  'кожаный доспех',
  'рюкзак',
  'фляга',
]);

export const REQUIRED_ENEMY_TRAITS: readonly EnemyTrait[] = [
  'armored',
  'heavy_strike',
  'regenerating',
  'fire_vulnerable',
];

export const DEFAULT_OFFLINE_BOOK_VALIDATION_OPTIONS: Required<OfflineBookValidationOptions> = {
  minParagraphs: 420,
  maxParagraphs: 500,
  minParagraphNumber: 1,
  maxParagraphNumber: 500,
  minStepsToEnding: 55,
  maxStepsToEnding: 80,
  minVictoryEndings: 3,
  minDefeatEndings: 3,
  minTrapEndings: 3,
  maxTrapEndings: 5,
  minCombats: 8,
  minLoreNotes: 25,
  minClues: 10,
  maxClues: MAX_CLUES,
  maxRequiredCluesForVictory: 9,
  maxStartWorldAnchors: 0,
  minAct1WorldAnchors: 1,
  minAct1AnchorStep: 3,
  maxAct1AnchorStep: 14,
  minDelayedWorldAnchors: 1,
  minDelayedAnchorStep: 20,
  minItemChoices: 5,
  maxItemChoices: 6,
  minItemConsumptions: 2,
  maxEnemySkill: 11,
  maxEnemyStamina: 14,
  enforceLiteraryVolume: true,
  minParagraphLength: 420,
  minParagraphBlocks: 2,
  minAvgParagraphLength: 650,
  minEndingLength: 950,
  enforceMandatoryFinalBoss: true,
  minBossDepth: 55,
};

function normalizePhraseKey(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase().replace(/ё/g, 'е');
}

function getParagraphVictoryTarget(paragraph: StoryParagraph): number | undefined {
  if (typeof paragraph.victoryTargetParagraph === 'number') {
    return paragraph.victoryTargetParagraph;
  }
  return paragraph.choices[0]?.targetParagraph;
}

interface OutgoingEdge {
  readonly to: number;
  readonly kind: 'normal' | 'item_required' | 'clue_required' | 'luck_check' | 'skill_check' | 'combat_victory' | 'combat_flee' | 'check_failure';
  readonly choiceId?: string;
  readonly requiredClueKey?: string;
  readonly requiredItemKey?: string;
  readonly consumedItemKeys?: readonly string[];
  readonly requiredGold?: number;
  readonly consumedGold?: number;
}

function collectOutgoingEdges(
  paragraph: StoryParagraph,
  validParagraphIds: ReadonlySet<number>,
  brokenTargets: string[],
): OutgoingEdge[] {
  const edges: OutgoingEdge[] = [];
  const src = paragraph.number;

  if (paragraph.isEnding) {
    return edges;
  }

  for (const choice of paragraph.choices) {
    if (choice.type === 'combat' && paragraph.enemy) {
      // Для боевого выбора исход определяется через victoryTargetParagraph (ниже)
      if (typeof choice.targetParagraph === 'number') {
        if (!validParagraphIds.has(choice.targetParagraph)) {
          brokenTargets.push(
            `§ ${src} choice "${choice.id}" -> missing target § ${choice.targetParagraph}`,
          );
        }
      }
      continue;
    }

    if (!validParagraphIds.has(choice.targetParagraph)) {
      brokenTargets.push(
        `§ ${src} choice "${choice.id}" -> missing target § ${choice.targetParagraph}`,
      );
    } else {
      const consumedItemKeys = (choice.consumedItems ?? [])
        .map(normalizePhraseKey)
        .filter(Boolean);
      const requiredGold =
        typeof choice.requiredGold === 'number' &&
        Number.isFinite(choice.requiredGold) &&
        choice.requiredGold > 0
          ? Math.round(choice.requiredGold)
          : undefined;
      const consumedGold =
        typeof choice.consumedGold === 'number' &&
        Number.isFinite(choice.consumedGold) &&
        choice.consumedGold > 0
          ? Math.round(choice.consumedGold)
          : undefined;
      edges.push({
        to: choice.targetParagraph,
        kind: choice.type === 'combat' ? 'normal' : choice.type,
        choiceId: choice.id,
        ...(choice.type === 'clue_required' && choice.requiredClue
          ? { requiredClueKey: normalizePhraseKey(choice.requiredClue) }
          : {}),
        ...(choice.type === 'item_required' && choice.requiredItem
          ? { requiredItemKey: normalizePhraseKey(choice.requiredItem) }
          : {}),
        ...(consumedItemKeys.length > 0 ? { consumedItemKeys } : {}),
        ...(requiredGold !== undefined ? { requiredGold } : {}),
        ...(consumedGold !== undefined ? { consumedGold } : {}),
      });
    }

    if (choice.type === 'luck_check' || choice.type === 'skill_check') {
      if (typeof choice.failureTargetParagraph !== 'number') {
        brokenTargets.push(
          `§ ${src} choice "${choice.id}" (${choice.type}) -> missing failureTargetParagraph`,
        );
      } else if (!validParagraphIds.has(choice.failureTargetParagraph)) {
        brokenTargets.push(
          `§ ${src} choice "${choice.id}" (${choice.type} failure) -> missing target § ${choice.failureTargetParagraph}`,
        );
      } else {
        edges.push({
          to: choice.failureTargetParagraph,
          kind: 'check_failure',
        });
      }
    } else if (typeof choice.failureTargetParagraph === 'number') {
      if (!validParagraphIds.has(choice.failureTargetParagraph)) {
        brokenTargets.push(
          `§ ${src} choice "${choice.id}" (failure) -> missing target § ${choice.failureTargetParagraph}`,
        );
      } else {
        edges.push({
          to: choice.failureTargetParagraph,
          kind: 'check_failure',
        });
      }
    }
  }

  if (paragraph.enemy) {
    const victoryTarget = getParagraphVictoryTarget(paragraph);
    if (typeof victoryTarget !== 'number') {
      brokenTargets.push(`§ ${src} (combat) -> missing victoryTargetParagraph`);
    } else if (!validParagraphIds.has(victoryTarget)) {
      brokenTargets.push(
        `§ ${src} (combat victory) -> missing target § ${victoryTarget}`,
      );
    } else {
      edges.push({ to: victoryTarget, kind: 'combat_victory' });
    }

    if (
      paragraph.enemy.canFlee !== false &&
      typeof paragraph.enemy.fleeTargetParagraph === 'number'
    ) {
      if (!validParagraphIds.has(paragraph.enemy.fleeTargetParagraph)) {
        brokenTargets.push(
          `§ ${src} (combat flee) -> missing target § ${paragraph.enemy.fleeTargetParagraph}`,
        );
      } else {
        edges.push({
          to: paragraph.enemy.fleeTargetParagraph,
          kind: 'combat_flee',
        });
      }
    }
  }

  return edges;
}

/**
 * Проверяет, существует ли путь от § 1 до целевого узла `targetNode`,
 * на котором требуемая улика `clueKey` была добавлена ДО входа в `targetNode`
 * (без прохода через переходы, требующие эту же самую улику до её получения).
 */
function canObtainClueBeforeParagraph(
  targetNode: number,
  clueKey: string,
  paragraphsMap: Readonly<Record<number, StoryParagraph>>,
  adjacency: ReadonlyMap<number, readonly OutgoingEdge[]>,
): boolean {
  if (!clueKey) return false;
  if (targetNode === 1) return false;

  const paragraphAddsClue = (nodeId: number): boolean => {
    const added = paragraphsMap[nodeId]?.effects?.cluesAdded ?? [];
    return added.some((item) => normalizePhraseKey(item) === clueKey);
  };

  const initialHasClue = paragraphAddsClue(1);
  const visited = new Set<string>();
  const queue: Array<{ node: number; hasClue: boolean }> = [
    { node: 1, hasClue: initialHasClue },
  ];
  visited.add(`1:${initialHasClue ? 1 : 0}`);

  let head = 0;
  while (head < queue.length) {
    const current = queue[head++];
    const edges = adjacency.get(current.node) ?? [];

    for (const edge of edges) {
      if (edge.requiredClueKey === clueKey && !current.hasClue) {
        continue;
      }

      if (edge.to === targetNode && current.hasClue) {
        return true;
      }

      const nextHasClue = current.hasClue || paragraphAddsClue(edge.to);
      const stateKey = `${edge.to}:${nextHasClue ? 1 : 0}`;
      if (!visited.has(stateKey)) {
        visited.add(stateKey);
        queue.push({ node: edge.to, hasClue: nextHasClue });
      }
    }
  }

  return false;
}

/**
 * Проверяет, существует ли путь от § 1 до целевого узла `targetNode`,
 * на котором требуемый предмет `itemKey` был выдан через `itemsAdded` ДО входа в `targetNode`
 * и не был потрачен до момента проверки.
 */
function canObtainItemBeforeParagraph(
  targetNode: number,
  itemKey: string,
  paragraphsMap: Readonly<Record<number, StoryParagraph>>,
  adjacency: ReadonlyMap<number, readonly OutgoingEdge[]>,
): boolean {
  if (!itemKey) return false;
  if (targetNode === 1) return false;

  const paragraphAddsItem = (nodeId: number): boolean => {
    const added = paragraphsMap[nodeId]?.effects?.itemsAdded ?? [];
    return added.some((item) => normalizePhraseKey(item) === itemKey);
  };

  const paragraphRemovesItem = (nodeId: number): boolean => {
    const removed = paragraphsMap[nodeId]?.effects?.itemsRemoved ?? [];
    return removed.some((item) => normalizePhraseKey(item) === itemKey);
  };

  const initialHasItem = paragraphAddsItem(1) && !paragraphRemovesItem(1);
  const visited = new Set<string>();
  const queue: Array<{ node: number; hasItem: boolean }> = [
    { node: 1, hasItem: initialHasItem },
  ];
  visited.add(`1:${initialHasItem ? 1 : 0}`);

  let head = 0;
  while (head < queue.length) {
    const current = queue[head++];
    const edges = adjacency.get(current.node) ?? [];

    for (const edge of edges) {
      if (edge.requiredItemKey === itemKey && !current.hasItem) {
        continue;
      }

      if (edge.to === targetNode && current.hasItem) {
        return true;
      }

      const consumedOnEdge = edge.consumedItemKeys?.includes(itemKey) ?? false;
      const survivedEdge = current.hasItem && !consumedOnEdge;
      const nextHasItem =
        (survivedEdge && !paragraphRemovesItem(edge.to)) ||
        paragraphAddsItem(edge.to);
      const stateKey = `${edge.to}:${nextHasItem ? 1 : 0}`;
      if (!visited.has(stateKey)) {
        visited.add(stateKey);
        queue.push({ node: edge.to, hasItem: nextHasItem });
      }
    }
  }

  return false;
}

/**
 * Проверяет, существует ли путь от § 1 до целевого узла `targetNode`,
 * на котором накопленный запас золота (с учётом STARTER_GOLD, goldDelta и промежуточных трат)
 * достигает требуемого порога `requiredGold`.
 */
function canAccumulateGoldBeforeParagraph(
  targetNode: number,
  requiredGold: number,
  paragraphsMap: Readonly<Record<number, StoryParagraph>>,
  adjacency: ReadonlyMap<number, readonly OutgoingEdge[]>,
): boolean {
  if (!Number.isFinite(requiredGold) || requiredGold <= 0) return true;
  const startParagraph = paragraphsMap[1];
  if (!startParagraph) return false;

  const initialGold = Math.max(0, STARTER_GOLD + (startParagraph.effects?.goldDelta ?? 0));
  if (targetNode === 1) {
    return initialGold >= requiredGold;
  }

  const maxHops = Math.max(1, Object.keys(paragraphsMap).length);
  const bestGold = new Map<number, number>();
  const queue: Array<{ node: number; gold: number; steps: number }> = [
    { node: 1, gold: initialGold, steps: 0 },
  ];
  bestGold.set(1, initialGold);

  let head = 0;
  while (head < queue.length) {
    const current = queue[head++];
    if (current.steps >= maxHops) continue;

    const edges = adjacency.get(current.node) ?? [];
    for (const edge of edges) {
      if ((edge.requiredGold ?? 0) > current.gold) {
        continue;
      }

      const afterChoiceSpend = Math.max(
        0,
        current.gold - Math.max(0, edge.consumedGold ?? 0),
      );
      const targetDelta = paragraphsMap[edge.to]?.effects?.goldDelta ?? 0;
      const nextGold = Math.max(0, afterChoiceSpend + targetDelta);

      if (edge.to === targetNode && nextGold >= requiredGold) {
        return true;
      }

      const prevBest = bestGold.get(edge.to) ?? -1;
      if (nextGold > prevBest) {
        bestGold.set(edge.to, nextGold);
        queue.push({
          node: edge.to,
          gold: nextGold,
          steps: current.steps + 1,
        });
      }
    }
  }

  return false;
}

/**
 * Вычисляет минимальное число различных улик (clue_required), которые необходимо
 * иметь/собрать на пути от § 1 до каждого достижимого победного финала.
 */
function computeMinDistinctCluesToVictories(
  victoryEndings: readonly number[],
  adjacency: ReadonlyMap<number, readonly OutgoingEdge[]>,
): ReadonlyMap<number, number> {
  const result = new Map<number, number>();
  if (victoryEndings.length === 0 || !adjacency.has(1)) {
    return result;
  }

  const victorySet = new Set<number>(victoryEndings);
  const clueKeyToBit = new Map<string, bigint>();
  for (const edges of adjacency.values()) {
    for (const edge of edges) {
      if (edge.requiredClueKey && !clueKeyToBit.has(edge.requiredClueKey)) {
        clueKeyToBit.set(edge.requiredClueKey, 1n << BigInt(clueKeyToBit.size));
      }
    }
  }

  const maxCluesPossible = clueKeyToBit.size;
  const buckets: Array<Array<{ node: number; mask: bigint }>> = Array.from(
    { length: maxCluesPossible + 1 },
    () => [],
  );
  const minimalMasksPerNode = new Map<number, bigint[]>();

  const tryAcceptMask = (node: number, mask: bigint): boolean => {
    const existing = minimalMasksPerNode.get(node) ?? [];
    for (const prevMask of existing) {
      if ((prevMask & mask) === prevMask) {
        return false;
      }
    }
    if (existing.length >= 24) {
      return false;
    }
    existing.push(mask);
    minimalMasksPerNode.set(node, existing);
    return true;
  };

  tryAcceptMask(1, 0n);
  buckets[0].push({ node: 1, mask: 0n });

  for (let clueCount = 0; clueCount <= maxCluesPossible; clueCount++) {
    const queue = buckets[clueCount];
    let head = 0;
    while (head < queue.length) {
      const current = queue[head++];
      if (victorySet.has(current.node) && !result.has(current.node)) {
        result.set(current.node, clueCount);
        if (result.size === victorySet.size) {
          return result;
        }
      }

      for (const edge of adjacency.get(current.node) ?? []) {
        let nextMask = current.mask;
        let nextCount = clueCount;
        if (edge.requiredClueKey) {
          const bit = clueKeyToBit.get(edge.requiredClueKey);
          if (bit !== undefined && (current.mask & bit) === 0n) {
            nextMask = current.mask | bit;
            nextCount = clueCount + 1;
          }
        }
        if (nextCount <= maxCluesPossible && tryAcceptMask(edge.to, nextMask)) {
          buckets[nextCount].push({ node: edge.to, mask: nextMask });
        }
      }
    }
  }

  return result;
}

/**
 * Проверяет существование хотя бы одного единого ресурсно-согласованного маршрута от § 1
 * до любого победного финала, вдоль которого одновременно выполняются все встреченные
 * требования по уликам (requiredClue), предметам (requiredItem / consumedItems) и золоту (requiredGold / consumedGold).
 */
export function canReachAnyVictoryWithJointResources(
  victoryEndings: readonly number[],
  paragraphsMap: Readonly<Record<number, StoryParagraph>>,
  adjacency: ReadonlyMap<number, readonly OutgoingEdge[]>,
): { readonly feasible: boolean; readonly reachedVictoryParagraph: number | null } {
  const startParagraph = paragraphsMap[1];
  if (!startParagraph || victoryEndings.length === 0) {
    return { feasible: false, reachedVictoryParagraph: null };
  }

  const victorySet = new Set<number>(victoryEndings);

  // Обратный BFS от победных финалов, чтобы отсекать тупиковые ветки и вести поиск к победе
  const reverseAdj = new Map<number, number[]>();
  for (const [src, edges] of adjacency.entries()) {
    for (const edge of edges) {
      const parents = reverseAdj.get(edge.to) ?? [];
      parents.push(src);
      reverseAdj.set(edge.to, parents);
    }
  }
  const distToVictory = new Map<number, number>();
  const revQueue: number[] = [];
  for (const v of victorySet) {
    distToVictory.set(v, 0);
    revQueue.push(v);
  }
  let revHead = 0;
  let maxDistToVictory = 0;
  while (revHead < revQueue.length) {
    const curr = revQueue[revHead++];
    const nextDist = (distToVictory.get(curr) ?? 0) + 1;
    for (const prev of reverseAdj.get(curr) ?? []) {
      if (!distToVictory.has(prev)) {
        distToVictory.set(prev, nextDist);
        if (nextDist > maxDistToVictory) {
          maxDistToVictory = nextDist;
        }
        revQueue.push(prev);
      }
    }
  }
  if (!distToVictory.has(1)) {
    return { feasible: false, reachedVictoryParagraph: null };
  }

  const clueKeyToBit = new Map<string, bigint>();
  const itemKeyToBit = new Map<string, bigint>();

  const registerClue = (rawKey?: string) => {
    if (!rawKey) return;
    if (!clueKeyToBit.has(rawKey)) {
      clueKeyToBit.set(rawKey, 1n << BigInt(clueKeyToBit.size));
    }
  };
  const registerItem = (rawKey?: string) => {
    if (!rawKey) return;
    if (!itemKeyToBit.has(rawKey)) {
      itemKeyToBit.set(rawKey, 1n << BigInt(itemKeyToBit.size));
    }
  };

  for (const edges of adjacency.values()) {
    for (const edge of edges) {
      registerClue(edge.requiredClueKey);
      registerItem(edge.requiredItemKey);
      for (const consumed of edge.consumedItemKeys ?? []) {
        registerItem(consumed);
      }
    }
  }

  const applyNodeClues = (nodeId: number, clueMask: bigint): bigint => {
    const effects = paragraphsMap[nodeId]?.effects;
    if (!effects) return clueMask;
    let next = clueMask;
    for (const removed of effects.cluesRemoved ?? []) {
      const bit = clueKeyToBit.get(normalizePhraseKey(removed));
      if (bit !== undefined) next &= ~bit;
    }
    for (const added of effects.cluesAdded ?? []) {
      const bit = clueKeyToBit.get(normalizePhraseKey(added));
      if (bit !== undefined) next |= bit;
    }
    return next;
  };

  const applyNodeItems = (nodeId: number, itemMask: bigint): bigint => {
    const effects = paragraphsMap[nodeId]?.effects;
    if (!effects) return itemMask;
    let next = itemMask;
    for (const removed of effects.itemsRemoved ?? []) {
      const bit = itemKeyToBit.get(normalizePhraseKey(removed));
      if (bit !== undefined) next &= ~bit;
    }
    for (const added of effects.itemsAdded ?? []) {
      const bit = itemKeyToBit.get(normalizePhraseKey(added));
      if (bit !== undefined) next |= bit;
    }
    return next;
  };

  let starterItemsMask = 0n;
  for (const starterKey of STARTER_GEAR_KEYS) {
    const bit = itemKeyToBit.get(starterKey);
    if (bit !== undefined) {
      starterItemsMask |= bit;
    }
  }

  const initialClues = applyNodeClues(1, 0n);
  const initialItems = applyNodeItems(1, starterItemsMask);
  const initialGold = Math.min(
    1000,
    Math.max(0, STARTER_GOLD + (startParagraph.effects?.goldDelta ?? 0)),
  );

  interface JointState {
    readonly node: number;
    readonly clueMask: bigint;
    readonly itemMask: bigint;
    readonly gold: number;
  }

  const acceptedPerNode = new Map<number, JointState[]>();
  const tryAccept = (candidate: JointState): boolean => {
    const list = acceptedPerNode.get(candidate.node) ?? [];
    for (const prev of list) {
      if (
        (prev.clueMask & candidate.clueMask) === candidate.clueMask &&
        (prev.itemMask & candidate.itemMask) === candidate.itemMask &&
        prev.gold >= candidate.gold
      ) {
        return false;
      }
    }
    // Вытесняем более слабые состояния, которые полностью доминируются новым
    const filtered = list.filter(
      (prev) =>
        !(
          (candidate.clueMask & prev.clueMask) === prev.clueMask &&
          (candidate.itemMask & prev.itemMask) === prev.itemMask &&
          candidate.gold >= prev.gold
        ),
    );
    if (filtered.length >= 64) {
      return false;
    }
    filtered.push(candidate);
    acceptedPerNode.set(candidate.node, filtered);
    return true;
  };

  const buckets: JointState[][] = Array.from(
    { length: maxDistToVictory + 1 },
    () => [],
  );
  const initialState: JointState = {
    node: 1,
    clueMask: initialClues,
    itemMask: initialItems,
    gold: initialGold,
  };
  tryAccept(initialState);
  let minBucket = distToVictory.get(1) ?? 0;
  buckets[minBucket].push(initialState);

  let expansions = 0;
  const maxExpansions = 100_000;

  while (minBucket <= maxDistToVictory && expansions < maxExpansions) {
    const bucket = buckets[minBucket];
    if (!bucket || bucket.length === 0) {
      minBucket += 1;
      continue;
    }

    const curr = bucket.pop()!;
    expansions += 1;
    if (victorySet.has(curr.node)) {
      return { feasible: true, reachedVictoryParagraph: curr.node };
    }

    for (const edge of adjacency.get(curr.node) ?? []) {
      const targetDist = distToVictory.get(edge.to);
      if (targetDist === undefined) {
        continue;
      }
      if (edge.requiredClueKey) {
        const bit = clueKeyToBit.get(edge.requiredClueKey);
        if (bit !== undefined && (curr.clueMask & bit) === 0n) {
          continue;
        }
      }
      if (edge.requiredItemKey) {
        const bit = itemKeyToBit.get(edge.requiredItemKey);
        if (bit !== undefined && (curr.itemMask & bit) === 0n) {
          continue;
        }
      }
      if ((edge.requiredGold ?? 0) > curr.gold) {
        continue;
      }

      let nextItems = curr.itemMask;
      for (const consumed of edge.consumedItemKeys ?? []) {
        const bit = itemKeyToBit.get(consumed);
        if (bit !== undefined) {
          nextItems &= ~bit;
        }
      }

      const goldAfterSpend = Math.max(
        0,
        curr.gold - Math.max(0, edge.consumedGold ?? 0),
      );
      const nextGold = Math.min(
        1000,
        Math.max(
          0,
          goldAfterSpend + (paragraphsMap[edge.to]?.effects?.goldDelta ?? 0),
        ),
      );
      const nextClues = applyNodeClues(edge.to, curr.clueMask);
      nextItems = applyNodeItems(edge.to, nextItems);

      const nextState: JointState = {
        node: edge.to,
        clueMask: nextClues,
        itemMask: nextItems,
        gold: nextGold,
      };
      if (tryAccept(nextState)) {
        buckets[targetDist].push(nextState);
        if (targetDist < minBucket) {
          minBucket = targetDist;
        }
      }
    }
  }

  return { feasible: false, reachedVictoryParagraph: null };
}

/**
 * Проверяет граф полной офлайн-книги по всем требованиям Спецификации 008.
 */
export function validateOfflineBookGraph(
  book: OfflineBookDefinition,
  options?: OfflineBookValidationOptions,
): OfflineBookValidationReport {
  const cfg: Required<OfflineBookValidationOptions> = {
    ...DEFAULT_OFFLINE_BOOK_VALIDATION_OPTIONS,
    ...options,
  };

  const errors: string[] = [];
  const warnings: string[] = [];

  const paragraphEntries = Object.entries(book.paragraphsMap)
    .map(([rawKey, paragraph]) => ({ key: Number(rawKey), paragraph }))
    .sort((a, b) => a.key - b.key);

  const paragraphsCount = paragraphEntries.length;
  const validParagraphIds = new Set<number>();

  for (const { key, paragraph } of paragraphEntries) {
    if (!Number.isInteger(key) || key !== paragraph.number) {
      errors.push(
        `Ключ параграфа ${key} не совпадает с paragraph.number (${paragraph.number}).`,
      );
    }
    if (key < cfg.minParagraphNumber || key > cfg.maxParagraphNumber) {
      errors.push(
        `Номер параграфа § ${key} выходит за допустимый диапазон § ${cfg.minParagraphNumber}..§ ${cfg.maxParagraphNumber}.`,
      );
    }
    validParagraphIds.add(paragraph.number);
  }

  if (book.paragraphsCount !== paragraphsCount) {
    errors.push(
      `В метаданных книги указано paragraphsCount=${book.paragraphsCount}, фактически найдено ${paragraphsCount} параграфов.`,
    );
  }

  if (paragraphsCount < cfg.minParagraphs || paragraphsCount > cfg.maxParagraphs) {
    errors.push(
      `Общее количество параграфов (${paragraphsCount}) должно быть в диапазоне ${cfg.minParagraphs}..${cfg.maxParagraphs}.`,
    );
  }

  if (!validParagraphIds.has(1)) {
    errors.push('Отсутствует обязательный стартовый параграф § 1.');
  }

  const brokenTargets: string[] = [];
  const deadEndParagraphs: number[] = [];
  const adjacency = new Map<number, OutgoingEdge[]>();
  const reverseParents = new Map<number, number[]>();
  const incomingEdgesByTarget = new Map<
    number,
    Array<{ from: number; edge: OutgoingEdge }>
  >();

  let totalCombats = 0;
  const coveredTraitsSet = new Set<EnemyTrait>();
  const uniqueCluesAdded = new Set<string>();
  let totalLoreNotes = 0;
  const externalIllustrationUrls: string[] = [];

  for (const { paragraph } of paragraphEntries) {
    const num = paragraph.number;

    // Проверка локальности иллюстраций
    if (paragraph.illustrationUrl !== undefined) {
      const trimmedUrl = paragraph.illustrationUrl.trim();
      if (trimmedUrl.length > 0 && !trimmedUrl.startsWith('/engravings/')) {
        externalIllustrationUrls.push(`§ ${num}: ${trimmedUrl}`);
      }
    }

    // Проверка сносок loreNote
    if (paragraph.loreNote && paragraph.loreNote.text.trim().length > 0) {
      totalLoreNotes += 1;
    }

    // Учёт выдаваемых улик
    for (const clue of paragraph.effects?.cluesAdded ?? []) {
      const key = normalizePhraseKey(clue);
      if (key) {
        uniqueCluesAdded.add(key);
      }
    }

    // Учёт боёв и черт врагов
    if (paragraph.enemy) {
      totalCombats += 1;
      if (paragraph.enemy.trait) {
        coveredTraitsSet.add(paragraph.enemy.trait);
      }
    }

    // Сбор исходящих рёбер графа
    const edges = collectOutgoingEdges(paragraph, validParagraphIds, brokenTargets);
    adjacency.set(num, edges);

    for (const edge of edges) {
      const parents = reverseParents.get(edge.to) ?? [];
      if (!parents.includes(num)) {
        parents.push(num);
      }
      reverseParents.set(edge.to, parents);

      const incoming = incomingEdgesByTarget.get(edge.to) ?? [];
      incoming.push({ from: num, edge });
      incomingEdgesByTarget.set(edge.to, incoming);
    }

    if (!paragraph.isEnding && edges.length === 0) {
      deadEndParagraphs.push(num);
    }
  }

  if (brokenTargets.length > 0) {
    errors.push(
      `Обнаружены битые ссылки переходов (${brokenTargets.length}): ${brokenTargets
        .slice(0, 5)
        .join('; ')}`,
    );
  }

  if (deadEndParagraphs.length > 0) {
    errors.push(
      `Обнаружены нефинальные тупики без переходов (${deadEndParagraphs.length}): § ${deadEndParagraphs
        .slice(0, 10)
        .join(', § ')}`,
    );
  }

  if (externalIllustrationUrls.length > 0) {
    errors.push(
      `Найдены внешние или нестандартные URL иллюстраций (разрешены только /engravings/...): ${externalIllustrationUrls
        .slice(0, 5)
        .join('; ')}`,
    );
  }

  // BFS достижимости и кратчайших расстояний от § 1
  const minDist = new Map<number, number>();
  if (validParagraphIds.has(1)) {
    const queue: number[] = [1];
    minDist.set(1, 0);
    let head = 0;
    while (head < queue.length) {
      const curr = queue[head++];
      const dist = minDist.get(curr) ?? 0;
      for (const edge of adjacency.get(curr) ?? []) {
        if (!minDist.has(edge.to)) {
          minDist.set(edge.to, dist + 1);
          queue.push(edge.to);
        }
      }
    }
  }

  const unreachableParagraphs = paragraphEntries
    .map(({ paragraph }) => paragraph.number)
    .filter((num) => !minDist.has(num));

  if (unreachableParagraphs.length > 0) {
    errors.push(
      `Недостижимые из § 1 параграфы (${unreachableParagraphs.length}): § ${unreachableParagraphs
        .slice(0, 10)
        .join(', § ')}`,
    );
  }

  // Проверка достижимости без прохождения clue_required (для валидации триумфальной победы)
  const reachableWithoutClues = new Set<number>();
  if (validParagraphIds.has(1)) {
    const qNoClue: number[] = [1];
    reachableWithoutClues.add(1);
    let head = 0;
    while (head < qNoClue.length) {
      const curr = qNoClue[head++];
      for (const edge of adjacency.get(curr) ?? []) {
        if (edge.kind === 'clue_required') continue;
        if (!reachableWithoutClues.has(edge.to)) {
          reachableWithoutClues.add(edge.to);
          qNoClue.push(edge.to);
        }
      }
    }
  }

  // Анализ финалов, глубин пути и смертельных ловушек
  const victoryEndings: number[] = [];
  const defeatEndings: number[] = [];
  const trapEndings: number[] = [];
  const culminationDefeatEndings: number[] = [];
  const culminationDepths: number[] = [];

  for (const { paragraph } of paragraphEntries) {
    if (paragraph.isEnding === 'victory') {
      victoryEndings.push(paragraph.number);
    } else if (paragraph.isEnding === 'defeat') {
      defeatEndings.push(paragraph.number);
    }
  }

  if (victoryEndings.length < cfg.minVictoryEndings) {
    errors.push(
      `Недостаточно победных финалов (${victoryEndings.length}): требуется минимум ${cfg.minVictoryEndings}.`,
    );
  }

  const clueGatedVictoryEndings = victoryEndings.filter(
    (num) => minDist.has(num) && !reachableWithoutClues.has(num),
  );
  if (victoryEndings.length > 0 && clueGatedVictoryEndings.length === 0) {
    errors.push(
      'Отсутствует истинная триумфальная победа, требующая предварительного перехода clue_required.',
    );
  }

  for (const num of victoryEndings) {
    const dist = minDist.get(num);
    if (dist === undefined) continue;
    culminationDepths.push(dist);
    if (dist < cfg.minStepsToEnding || dist > cfg.maxStepsToEnding) {
      errors.push(
        `Победный финал § ${num} имеет длину пути ${dist} шагов (допустимо ${cfg.minStepsToEnding}..${cfg.maxStepsToEnding}).`,
      );
    }
  }

  for (const num of defeatEndings) {
    const dist = minDist.get(num);
    if (dist === undefined) continue;
    if (dist < cfg.minStepsToEnding) {
      trapEndings.push(num);
    } else if (dist <= cfg.maxStepsToEnding) {
      culminationDefeatEndings.push(num);
      culminationDepths.push(dist);
    } else {
      culminationDepths.push(dist);
      errors.push(
        `Провальный финал § ${num} имеет длину пути ${dist} шагов (превышает ${cfg.maxStepsToEnding}).`,
      );
    }
  }

  if (culminationDefeatEndings.length < cfg.minDefeatEndings) {
    errors.push(
      `Недостаточно кульминационных провальных финалов в диапазоне ${cfg.minStepsToEnding}..${cfg.maxStepsToEnding} шагов (${culminationDefeatEndings.length}): требуется минимум ${cfg.minDefeatEndings}.`,
    );
  }

  if (trapEndings.length < cfg.minTrapEndings || trapEndings.length > cfg.maxTrapEndings) {
    errors.push(
      `Количество ранних смертельных ловушек (${trapEndings.length}) должно быть в диапазоне ${cfg.minTrapEndings}..${cfg.maxTrapEndings}.`,
    );
  }

  // Проверка обязательных тематических гравюр исхода на всех ловушках, кульминационных провалах и победах
  const expectedOutcomeEngravings =
    book.outcomeEngravingTheme === 'maritime'
      ? MARITIME_OUTCOME_ENGRAVINGS
      : OUTCOME_ENGRAVINGS;
  const missingOutcomeEngravings: string[] = [];
  for (const num of trapEndings) {
    const url = book.paragraphsMap[num]?.illustrationUrl?.trim();
    if (url !== expectedOutcomeEngravings.trap.url) {
      missingOutcomeEngravings.push(
        `§ ${num} (ловушка -> ${expectedOutcomeEngravings.trap.url})`,
      );
    }
  }
  for (const num of culminationDefeatEndings) {
    const url = book.paragraphsMap[num]?.illustrationUrl?.trim();
    if (url !== expectedOutcomeEngravings.story_defeat.url) {
      missingOutcomeEngravings.push(
        `§ ${num} (провал -> ${expectedOutcomeEngravings.story_defeat.url})`,
      );
    }
  }
  for (const num of victoryEndings) {
    const url = book.paragraphsMap[num]?.illustrationUrl?.trim();
    if (url !== expectedOutcomeEngravings.victory.url) {
      missingOutcomeEngravings.push(
        `§ ${num} (победа -> ${expectedOutcomeEngravings.victory.url})`,
      );
    }
  }

  if (missingOutcomeEngravings.length > 0) {
    errors.push(
      `Отсутствуют или не соответствуют стандарту универсальные гравюры исходов (${missingOutcomeEngravings.length}): ${missingOutcomeEngravings
        .slice(0, 6)
        .join('; ')}`,
    );
  }

  // Проверка двухшагового паттерна предупреждения для каждой ранней ловушки
  const trapSet = new Set<number>(trapEndings);
  for (const trapNum of trapEndings) {
    const parents = reverseParents.get(trapNum) ?? [];
    if (parents.includes(1)) {
      errors.push(
        `Ловушка § ${trapNum} срабатывает напрямую из стартового параграфа § 1 без шага предупреждения.`,
      );
    }
    for (const parentNum of parents) {
      const parent = book.paragraphsMap[parentNum];
      if (!parent) continue;
      const parentEdges = adjacency.get(parentNum) ?? [];
      const hasCheckFailureIntoTrap = parent.choices.some(
        (c) =>
          (c.type === 'luck_check' || c.type === 'skill_check') &&
          c.failureTargetParagraph === trapNum,
      );
      const hasAlternativeNonTrapPath = parentEdges.some(
        (edge) => !trapSet.has(edge.to),
      );
      if (!hasCheckFailureIntoTrap && !hasAlternativeNonTrapPath) {
        errors.push(
          `Слепая ловушка § ${trapNum}: родительский узел § ${parentNum} не оставляет альтернативного безопасного/проверочного пути.`,
        );
      }
    }
  }

  // Проверка доступности всех требуемых улик ДО узла clue_required
  const unobtainableRequiredClues: string[] = [];
  for (const { paragraph } of paragraphEntries) {
    for (const choice of paragraph.choices) {
      if (choice.type !== 'clue_required') continue;
      const rawClue = choice.requiredClue?.trim() ?? '';
      const clueKey = normalizePhraseKey(rawClue);
      if (!clueKey) {
        errors.push(
          `Параграф § ${paragraph.number}, выбор "${choice.id}" имеет тип clue_required без requiredClue.`,
        );
        continue;
      }
      if (
        !canObtainClueBeforeParagraph(
          paragraph.number,
          clueKey,
          book.paragraphsMap,
          adjacency,
        )
      ) {
        unobtainableRequiredClues.push(`§ ${paragraph.number}: "${rawClue}"`);
      }
    }
  }

  if (unobtainableRequiredClues.length > 0) {
    errors.push(
      `Некоторые требуемые улики нельзя получить до узла проверки (${unobtainableRequiredClues.length}): ${unobtainableRequiredClues
        .slice(0, 5)
        .join('; ')}`,
    );
  }

  // Проверка уязвимостей врагов (enemy.weaknessClue): указанная улика должна быть достижима до входа в бой
  const unobtainableEnemyWeaknessClues: string[] = [];
  for (const { paragraph } of paragraphEntries) {
    const rawWeakness = paragraph.enemy?.weaknessClue?.trim() ?? '';
    if (!rawWeakness) continue;
    const clueKey = normalizePhraseKey(rawWeakness);
    if (
      !canObtainClueBeforeParagraph(
        paragraph.number,
        clueKey,
        book.paragraphsMap,
        adjacency,
      )
    ) {
      unobtainableEnemyWeaknessClues.push(
        `§ ${paragraph.number} (${paragraph.enemy?.name ?? 'враг'}): "${rawWeakness}"`,
      );
    }
  }

  if (unobtainableEnemyWeaknessClues.length > 0) {
    errors.push(
      `Указанная уязвимость врага (weaknessClue) недоступна до начала боя (${unobtainableEnemyWeaknessClues.length}): ${unobtainableEnemyWeaknessClues
        .slice(0, 5)
        .join('; ')}`,
    );
  }

  // Проверка баланса врагов (потолки Мастерства/Выносливости и обязательная weaknessClue при SK >= 10)
  const unbalancedEnemies: string[] = [];
  for (const { paragraph } of paragraphEntries) {
    const enemy = paragraph.enemy;
    if (!enemy) continue;
    if (enemy.skill > cfg.maxEnemySkill) {
      unbalancedEnemies.push(
        `§ ${paragraph.number} (${enemy.name}): Мастерство ${enemy.skill} > ${cfg.maxEnemySkill}`,
      );
    }
    if (enemy.stamina > cfg.maxEnemyStamina) {
      unbalancedEnemies.push(
        `§ ${paragraph.number} (${enemy.name}): Выносливость ${enemy.stamina} > ${cfg.maxEnemyStamina}`,
      );
    }
    if (enemy.skill >= 10 && !enemy.weaknessClue?.trim()) {
      unbalancedEnemies.push(
        `§ ${paragraph.number} (${enemy.name}): элитный враг/босс (SK ${enemy.skill}) должен иметь weaknessClue`,
      );
    }
  }

  if (unbalancedEnemies.length > 0) {
    errors.push(
      `Нарушен баланс характеристик врагов (${unbalancedEnemies.length}): ${unbalancedEnemies
        .slice(0, 5)
        .join('; ')}`,
    );
  }

  // Проверка баланса триумфальной победы: финал не должен требовать сбора почти всех (10–12 из 12) улик
  const minCluesByVictory = computeMinDistinctCluesToVictories(
    victoryEndings,
    adjacency,
  );
  let maxRequiredCluesToVictory = 0;
  for (const vNum of victoryEndings) {
    const requiredCount = minCluesByVictory.get(vNum) ?? 0;
    if (requiredCount > maxRequiredCluesToVictory) {
      maxRequiredCluesToVictory = requiredCount;
    }
    if (requiredCount > cfg.maxRequiredCluesForVictory) {
      errors.push(
        `Победный финал § ${vNum} требует минимум ${requiredCount} различных улик clue_required (допустимо не более ${cfg.maxRequiredCluesForVictory}, чтобы не требовать 12 из 12).`,
      );
    }
  }

  // Проверка предметных взаимодействий (item_required), скрытых выборов (hiddenWhenLocked) и расхода предметов
  let totalItemChoices = 0;
  let totalItemConsumptions = 0;
  const unobtainableRequiredItems: string[] = [];
  const paragraphsWithoutOpenChoice: number[] = [];

  for (const { paragraph } of paragraphEntries) {
    if (paragraph.isEnding) continue;

    const hasHiddenChoice = paragraph.choices.some((choice) =>
      Boolean(choice.hiddenWhenLocked),
    );
    if (hasHiddenChoice) {
      const hasOpenAlternative =
        paragraph.choices.some(
          (choice) =>
            !choice.hiddenWhenLocked &&
            choice.type !== 'item_required' &&
            choice.type !== 'clue_required',
        ) ||
        (Boolean(paragraph.enemy) &&
          (typeof getParagraphVictoryTarget(paragraph) === 'number' ||
            (paragraph.enemy?.canFlee !== false &&
              typeof paragraph.enemy?.fleeTargetParagraph === 'number')));

      if (!hasOpenAlternative) {
        paragraphsWithoutOpenChoice.push(paragraph.number);
      }
    }

    for (const choice of paragraph.choices) {
      if (choice.type !== 'item_required') continue;
      totalItemChoices += 1;

      const rawItem = choice.requiredItem?.trim() ?? '';
      const itemKey = normalizePhraseKey(rawItem);
      if (!itemKey) {
        errors.push(
          `Параграф § ${paragraph.number}, выбор "${choice.id}" имеет тип item_required без requiredItem.`,
        );
        continue;
      }

      if (
        !canObtainItemBeforeParagraph(
          paragraph.number,
          itemKey,
          book.paragraphsMap,
          adjacency,
        )
      ) {
        unobtainableRequiredItems.push(`§ ${paragraph.number}: "${rawItem}"`);
      }

      const targetEffects = book.paragraphsMap[choice.targetParagraph]?.effects;
      const removedInTarget = (targetEffects?.itemsRemoved ?? []).some(
        (item) => normalizePhraseKey(item) === itemKey,
      );
      const removedInChoice = (choice.consumedItems ?? []).some(
        (item) => normalizePhraseKey(item) === itemKey,
      );
      if (removedInTarget || removedInChoice) {
        totalItemConsumptions += 1;
      }
    }
  }

  if (unobtainableRequiredItems.length > 0) {
    errors.push(
      `Некоторые требуемые предметы нельзя получить до узла проверки (${unobtainableRequiredItems.length}): ${unobtainableRequiredItems
        .slice(0, 5)
        .join('; ')}`,
    );
  }

  if (paragraphsWithoutOpenChoice.length > 0) {
    errors.push(
      `Параграфы со скрытым выбором (hiddenWhenLocked) без открытого альтернативного перехода (${paragraphsWithoutOpenChoice.length}): § ${paragraphsWithoutOpenChoice
        .slice(0, 10)
        .join(', § ')}`,
    );
  }

  if (
    totalItemChoices < cfg.minItemChoices ||
    totalItemChoices > cfg.maxItemChoices
  ) {
    errors.push(
      `Количество предметных взаимодействий (item_required) равно ${totalItemChoices}, требуется от ${cfg.minItemChoices} до ${cfg.maxItemChoices}.`,
    );
  }

  if (totalItemConsumptions < cfg.minItemConsumptions) {
    errors.push(
      `Количество расходуемых предметных взаимодействий равно ${totalItemConsumptions}, требуется минимум ${cfg.minItemConsumptions}.`,
    );
  }

  // Контроль чистоты базовой походной выкладки (Спецификация 011):
  // в томах не должно быть дублирующей выдачи «Меч», «Кожаный доспех», «Рюкзак», «Фляга» (кроме возврата после изъятия)
  // и проверок базовой выкладки через item_required.
  const removedStarterGearKeys = new Set<string>();
  for (const { paragraph } of paragraphEntries) {
    for (const item of paragraph.effects?.itemsRemoved ?? []) {
      const key = normalizePhraseKey(item);
      if (STARTER_GEAR_KEYS.has(key)) {
        removedStarterGearKeys.add(key);
      }
    }
    for (const choice of paragraph.choices) {
      for (const item of choice.consumedItems ?? []) {
        const key = normalizePhraseKey(item);
        if (STARTER_GEAR_KEYS.has(key)) {
          removedStarterGearKeys.add(key);
        }
      }
    }
  }

  for (const { paragraph } of paragraphEntries) {
    for (const item of paragraph.effects?.itemsAdded ?? []) {
      const key = normalizePhraseKey(item);
      if (STARTER_GEAR_KEYS.has(key) && !removedStarterGearKeys.has(key)) {
        warnings.push(
          `Параграф § ${paragraph.number}: базовая походная выкладка «${item}» выдаётся через itemsAdded без предварительной утраты.`,
        );
      }
    }
    for (const choice of paragraph.choices) {
      if (choice.type !== 'item_required') continue;
      const rawItem = choice.requiredItem?.trim() ?? '';
      const key = normalizePhraseKey(rawItem);
      if (STARTER_GEAR_KEYS.has(key)) {
        warnings.push(
          `Параграф § ${paragraph.number}, выбор "${choice.id}": проверка базового предмета выкладки «${rawItem}» через item_required.`,
        );
      }
    }
  }

  // Проверка платных переходов (requiredGold / consumedGold) и согласованности списания goldDelta < 0 (Спецификация 011, T127)
  let totalGoldChoices = 0;
  const unaffordableGoldChoices: string[] = [];
  const inconsistentGoldPricing: string[] = [];
  const paragraphsWithoutFreeChoice: number[] = [];

  for (const { paragraph } of paragraphEntries) {
    const goldDelta = paragraph.effects?.goldDelta ?? 0;
    if (goldDelta < 0) {
      const requiredCost = Math.abs(Math.round(goldDelta));
      const incomingEdges = incomingEdgesByTarget.get(paragraph.number) ?? [];
      for (const { from, edge } of incomingEdges) {
        const edgeReqGold = edge.requiredGold ?? 0;
        if (edgeReqGold < requiredCost) {
          const edgeLabel = edge.choiceId ? `выбор "${edge.choiceId}"` : edge.kind;
          inconsistentGoldPricing.push(
            `§ ${from} (${edgeLabel}) -> § ${paragraph.number} (goldDelta: -${requiredCost}): requiredGold=${edgeReqGold}`,
          );
        }
      }
    }

    if (paragraph.isEnding) continue;

    const hasGoldLockedChoice = paragraph.choices.some(
      (choice) => typeof choice.requiredGold === 'number' && choice.requiredGold > 0,
    );
    if (hasGoldLockedChoice) {
      const hasFreeOpenAlternative =
        paragraph.choices.some(
          (choice) =>
            !(typeof choice.requiredGold === 'number' && choice.requiredGold > 0) &&
            !choice.hiddenWhenLocked &&
            choice.type !== 'item_required' &&
            choice.type !== 'clue_required',
        ) ||
        (Boolean(paragraph.enemy) &&
          (typeof getParagraphVictoryTarget(paragraph) === 'number' ||
            (paragraph.enemy?.canFlee !== false &&
              typeof paragraph.enemy?.fleeTargetParagraph === 'number')));
      if (!hasFreeOpenAlternative) {
        paragraphsWithoutFreeChoice.push(paragraph.number);
      }
    }

    for (const choice of paragraph.choices) {
      const reqGold =
        typeof choice.requiredGold === 'number' && Number.isFinite(choice.requiredGold)
          ? Math.round(choice.requiredGold)
          : 0;
      const consGold =
        typeof choice.consumedGold === 'number' && Number.isFinite(choice.consumedGold)
          ? Math.round(choice.consumedGold)
          : 0;

      if (reqGold > 0 || consGold > 0) {
        totalGoldChoices += 1;
      }

      if (consGold > 0 && reqGold < consGold) {
        inconsistentGoldPricing.push(
          `§ ${paragraph.number} выбор "${choice.id}": consumedGold (${consGold}) > requiredGold (${reqGold})`,
        );
      }

      if (
        reqGold > 0 &&
        !canAccumulateGoldBeforeParagraph(
          paragraph.number,
          reqGold,
          book.paragraphsMap,
          adjacency,
        )
      ) {
        unaffordableGoldChoices.push(
          `§ ${paragraph.number} выбор "${choice.id}" (requiredGold: ${reqGold})`,
        );
      }
    }
  }

  if (paragraphsWithoutFreeChoice.length > 0) {
    errors.push(
      `Параграфы с платным выбором (requiredGold) без бесплатного открытого выхода (${paragraphsWithoutFreeChoice.length}): § ${paragraphsWithoutFreeChoice
        .slice(0, 10)
        .join(', § ')}`,
    );
  }

  if (inconsistentGoldPricing.length > 0) {
    errors.push(
      `Несогласованное списание золота без защиты requiredGold (${inconsistentGoldPricing.length}): ${inconsistentGoldPricing
        .slice(0, 5)
        .join('; ')}`,
    );
  }

  if (unaffordableGoldChoices.length > 0) {
    errors.push(
      `Платные переходы с недостижимой ценой от § 1 (${unaffordableGoldChoices.length}): ${unaffordableGoldChoices
        .slice(0, 5)
        .join('; ')}`,
    );
  }

  // Проверка совместной достижимости хотя бы одного победного финала по единому ресурсному маршруту
  if (
    victoryEndings.length > 0 &&
    validParagraphIds.has(1) &&
    unobtainableRequiredItems.length === 0 &&
    unobtainableRequiredClues.length === 0 &&
    unaffordableGoldChoices.length === 0
  ) {
    const jointCheck = canReachAnyVictoryWithJointResources(
      victoryEndings,
      book.paragraphsMap,
      adjacency,
    );
    if (!jointCheck.feasible) {
      errors.push(
        'Ни один победный финал не достижим по единому ресурсно-согласованному пути от § 1 (требуемые улики, предметы или золото несовместимы на одном маршруте).',
      );
    }
  }

  // Проверка количества боёв и покрытия всех 4 черт врагов
  if (totalCombats < cfg.minCombats) {
    errors.push(
      `Недостаточно боевых параграфов (${totalCombats}): требуется минимум ${cfg.minCombats}.`,
    );
  }

  const coveredEnemyTraits = REQUIRED_ENEMY_TRAITS.filter((t) =>
    coveredTraitsSet.has(t),
  );
  const missingEnemyTraits = REQUIRED_ENEMY_TRAITS.filter(
    (t) => !coveredTraitsSet.has(t),
  );
  if (missingEnemyTraits.length > 0) {
    errors.push(
      `В боевых встречах не использованы все обязательные черты врагов: отсутствуют ${missingEnemyTraits.join(', ')}.`,
    );
  }

  // Проверка количества уникальных улик (10..12) и сносок loreNote
  if (uniqueCluesAdded.size < cfg.minClues) {
    errors.push(
      `Недостаточно уникальных улик/кодовых слов (${uniqueCluesAdded.size}): требуется минимум ${cfg.minClues}.`,
    );
  }

  if (uniqueCluesAdded.size > cfg.maxClues) {
    errors.push(
      `Превышен лимит уникальных улик/кодовых слов в книге (${uniqueCluesAdded.size}): разрешено максимум ${cfg.maxClues}.`,
    );
  }

  if (totalLoreNotes < cfg.minLoreNotes) {
    errors.push(
      `Недостаточно книжных сносок loreNote (${totalLoreNotes}): требуется минимум ${cfg.minLoreNotes}.`,
    );
  }

  // Антиспойлер-проверка «Сквозных якорей мира» (worldAnchorsAdded):
  // в стартовом § 1 якоря не открываются (0 на старте), 1–2 вводных якоря появляются в глубине Акта I,
  // а тайные якоря поздних актов открываются на глубине >= minDelayedAnchorStep.
  const startAnchors = (book.paragraphsMap[1]?.effects?.worldAnchorsAdded ?? [])
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  const startWorldAnchorsCount = startAnchors.length;

  if (validParagraphIds.has(1) && startWorldAnchorsCount > cfg.maxStartWorldAnchors) {
    errors.push(
      `В стартовом параграфе § 1 указано ${startWorldAnchorsCount} якорей мира (разрешено максимум ${cfg.maxStartWorldAnchors}, чтобы не спойлерить тайны на первом экране).`,
    );
  }

  const uniqueWorldAnchors = new Set<string>();
  const act1AnchorKeys = new Set<string>();
  const delayedAnchorKeys = new Set<string>();
  for (const { paragraph } of paragraphEntries) {
    const added = (paragraph.effects?.worldAnchorsAdded ?? [])
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    if (added.length === 0) continue;
    const dist = minDist.get(paragraph.number);
    for (const anchor of added) {
      const key = normalizePhraseKey(anchor);
      if (!key) continue;
      uniqueWorldAnchors.add(key);
      if (paragraph.number === 1 || dist === undefined) continue;
      if (dist >= cfg.minAct1AnchorStep && dist <= cfg.maxAct1AnchorStep) {
        act1AnchorKeys.add(key);
      }
      if (dist >= cfg.minDelayedAnchorStep) {
        delayedAnchorKeys.add(key);
      }
    }
  }

  const act1WorldAnchorsCount = act1AnchorKeys.size;
  const delayedWorldAnchorsCount = delayedAnchorKeys.size;
  const totalUniqueWorldAnchors = uniqueWorldAnchors.size;

  if (act1WorldAnchorsCount < cfg.minAct1WorldAnchors) {
    errors.push(
      `Отсутствуют вводные якоря мира (worldAnchorsAdded) в глубине Акта I на шагах ${cfg.minAct1AnchorStep}–${cfg.maxAct1AnchorStep}: найдено ${act1WorldAnchorsCount}, требуется минимум ${cfg.minAct1WorldAnchors}.`,
    );
  }

  if (delayedWorldAnchorsCount < cfg.minDelayedWorldAnchors) {
    errors.push(
      `Отсутствуют отложенные тайные якоря мира (worldAnchorsAdded) в поздних актах на глубине >= ${cfg.minDelayedAnchorStep} шагов: найдено ${delayedWorldAnchorsCount}, требуется минимум ${cfg.minDelayedWorldAnchors}.`,
    );
  }

  const culminationDepthRange =
    culminationDepths.length > 0
      ? {
          min: Math.min(...culminationDepths),
          max: Math.max(...culminationDepths),
        }
      : null;

  // Проверка обязательности главного финального босса кульминации (canFlee === false, непустая weaknessClue,
  // глубина >= minBossDepth) и невозможности обойти его на пути от § 1 к любому победному финалу.
  const collectReachableWithoutNode = (excludedNode: number): Set<number> => {
    const reached = new Set<number>();
    if (!validParagraphIds.has(1) || excludedNode === 1) {
      return reached;
    }
    const q: number[] = [1];
    reached.add(1);
    let head = 0;
    while (head < q.length) {
      const curr = q[head++];
      for (const edge of adjacency.get(curr) ?? []) {
        if (edge.to === excludedNode) continue;
        if (!reached.has(edge.to)) {
          reached.add(edge.to);
          q.push(edge.to);
        }
      }
    }
    return reached;
  };

  const bossCandidates = paragraphEntries
    .map(({ paragraph }) => {
      const depth = minDist.get(paragraph.number);
      const hasValidBoss =
        Boolean(paragraph.enemy) &&
        paragraph.enemy?.canFlee === false &&
        Boolean(paragraph.enemy?.weaknessClue?.trim()) &&
        depth !== undefined &&
        depth >= cfg.minBossDepth;
      return hasValidBoss ? { number: paragraph.number, depth: depth! } : null;
    })
    .filter((item): item is { number: number; depth: number } => item !== null)
    .sort((a, b) => b.depth - a.depth || b.number - a.number);

  let finalBossParagraph: number | null = null;
  let bossBypassVictoryEndings: number[] = [];

  if (bossCandidates.length > 0) {
    for (const candidate of bossCandidates) {
      const reachedWithoutBoss = collectReachableWithoutNode(candidate.number);
      const bypass = victoryEndings.filter((v) => reachedWithoutBoss.has(v));
      if (bypass.length === 0) {
        finalBossParagraph = candidate.number;
        bossBypassVictoryEndings = [];
        break;
      }
    }
    if (finalBossParagraph === null) {
      const primaryCandidate = bossCandidates[0]!;
      finalBossParagraph = primaryCandidate.number;
      const reachedWithoutBoss = collectReachableWithoutNode(primaryCandidate.number);
      bossBypassVictoryEndings = victoryEndings.filter((v) =>
        reachedWithoutBoss.has(v),
      );
    }
  } else {
    bossBypassVictoryEndings = [...victoryEndings];
  }

  if (cfg.enforceMandatoryFinalBoss) {
    if (finalBossParagraph === null) {
      errors.push(
        `Отсутствует обязательный главный босс кульминации (canFlee: false и непустая weaknessClue) на глубине >= ${cfg.minBossDepth} шагов.`,
      );
    } else if (bossBypassVictoryEndings.length > 0) {
      errors.push(
        `Финальный босс § ${finalBossParagraph} можно обойти: при удалении его узла остаются достижимыми победные финалы § ${bossBypassVictoryEndings.join(', § ')}.`,
      );
    }
  }

  // Контроль художественной насыщенности и живого книжного ритма (Спецификация 012, T134)
  let totalTextLength = 0;
  let minParagraphLength = paragraphsCount > 0 ? Number.POSITIVE_INFINITY : 0;
  let minEndingLength = Number.POSITIVE_INFINITY;
  let hasAnyEnding = false;
  let shortParagraphsCount = 0;
  const shortParagraphSamples: string[] = [];

  for (const { paragraph } of paragraphEntries) {
    const blocks = paragraph.content
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    const charCount = blocks.join('\n\n').length;
    const blockCount = blocks.length;

    totalTextLength += charCount;
    if (charCount < minParagraphLength) {
      minParagraphLength = charCount;
    }

    const isEndingNode = Boolean(paragraph.isEnding);
    if (isEndingNode) {
      hasAnyEnding = true;
      if (charCount < minEndingLength) {
        minEndingLength = charCount;
      }
    }

    const failsBaseLength = charCount < cfg.minParagraphLength;
    const failsBlocks = blockCount < cfg.minParagraphBlocks;
    const failsEndingLength = isEndingNode && charCount < cfg.minEndingLength;

    if (failsBaseLength || failsBlocks || failsEndingLength) {
      shortParagraphsCount += 1;
      if (shortParagraphSamples.length < 10) {
        shortParagraphSamples.push(
          `§ ${paragraph.number} (${charCount} симв., ${blockCount} абз.${isEndingNode ? ', финал' : ''})`,
        );
      }
    }
  }

  if (!Number.isFinite(minParagraphLength)) {
    minParagraphLength = 0;
  }
  if (!hasAnyEnding || !Number.isFinite(minEndingLength)) {
    minEndingLength = 0;
  }
  const avgParagraphLength =
    paragraphsCount > 0 ? Math.round(totalTextLength / paragraphsCount) : 0;

  if (cfg.enforceLiteraryVolume) {
    if (shortParagraphsCount > 0) {
      errors.push(
        `Обнаружены недостаточно проработанные сцены (${shortParagraphsCount}): минимум ${cfg.minParagraphLength} симв. и ${cfg.minParagraphBlocks} абз. (финалы от ${cfg.minEndingLength} симв.). Примеры: ${shortParagraphSamples.join('; ')}`,
      );
    }
    if (avgParagraphLength < cfg.minAvgParagraphLength) {
      errors.push(
        `Средний объём параграфа по книге составляет ${avgParagraphLength} симв., требуется минимум ${cfg.minAvgParagraphLength} симв.`,
      );
    }
  }

  return {
    bookId: book.id,
    valid: errors.length === 0,
    errors,
    warnings,
    stats: {
      paragraphsCount,
      reachableCount: minDist.size,
      unreachableParagraphs,
      brokenTargets,
      deadEndParagraphs,
      victoryEndings,
      defeatEndings,
      trapEndings,
      culminationDefeatEndings,
      culminationDepthRange,
      finalBossParagraph,
      bossBypassVictoryEndings,
      totalCombats,
      coveredEnemyTraits,
      missingEnemyTraits,
      totalUniqueCluesAdded: uniqueCluesAdded.size,
      maxRequiredCluesToVictory,
      unobtainableRequiredClues,
      unobtainableEnemyWeaknessClues,
      unbalancedEnemies,
      totalItemChoices,
      totalItemConsumptions,
      unobtainableRequiredItems,
      paragraphsWithoutOpenChoice,
      totalGoldChoices,
      unaffordableGoldChoices,
      inconsistentGoldPricing,
      paragraphsWithoutFreeChoice,
      totalLoreNotes,
      externalIllustrationUrls,
      missingOutcomeEngravings,
      startWorldAnchorsCount,
      act1WorldAnchorsCount,
      delayedWorldAnchorsCount,
      totalUniqueWorldAnchors,
      minParagraphLength,
      avgParagraphLength,
      minEndingLength,
      shortParagraphsCount,
      shortParagraphSamples,
    },
  };
}
