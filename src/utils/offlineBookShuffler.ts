/**
 * Детерминированное перемешивание номеров параграфов для полных офлайн-книг (Спецификация 012, T133).
 *
 * В исходниках `act1.ts..act5.ts` сохраняется линейная нумерация `1..N`, а при регистрации
 * в `registry.ts` все узлы `2..N` равномерно распределяются по всему диапазону книги:
 * - стартовый § 1 остаётся § 1;
 * - соседние по сюжету и графу узлы разводятся по разным сотням (как в книгах-играх 1990-х);
 * - автоматически перепривязываются все ссылки графа и упоминания `§ N` в тексте.
 */

import type {
  OfflineBookDefinition,
  ParagraphChoice,
  StoryParagraph,
} from '../types/game';

/**
 * 32-битный FNV-1a хеш идентификатора книги для стабильного «типографского» сида.
 */
export function hashBookIdToSeed(bookId: string): number {
  const normalized = bookId.trim().toLowerCase() || 'offline-book';
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) || 0x9e3779b9;
}

/**
 * Детерминированный генератор псевдослучайных чисел Mulberry32 в диапазоне [0, 1).
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Переписывает текстовые упоминания номеров параграфов вида `§ N` согласно карте перестановки.
 */
export function rewriteSectionMentions(
  text: string,
  oldToNew: ReadonlyMap<number, number>,
): string {
  if (!text.includes('§')) {
    return text;
  }
  return text.replace(/§(\s*)(\d+)\b/g, (match, space: string, digits: string) => {
    const mapped = oldToNew.get(Number(digits));
    return mapped !== undefined ? `§${space}${mapped}` : match;
  });
}

function collectGraphNeighbors(
  paragraphsMap: Readonly<Record<number, StoryParagraph>>,
): Map<number, Set<number>> {
  const neighbors = new Map<number, Set<number>>();
  const ensure = (id: number): Set<number> => {
    let set = neighbors.get(id);
    if (!set) {
      set = new Set<number>();
      neighbors.set(id, set);
    }
    return set;
  };

  for (const rawKey of Object.keys(paragraphsMap)) {
    const src = Number(rawKey);
    const p = paragraphsMap[src];
    if (!p) continue;
    const srcSet = ensure(src);

    const link = (dst: number | undefined): void => {
      if (typeof dst !== 'number' || !paragraphsMap[dst] || dst === src) return;
      srcSet.add(dst);
      ensure(dst).add(src);
    };

    link(p.victoryTargetParagraph);
    link(p.enemy?.fleeTargetParagraph);
    for (const c of p.choices) {
      link(c.targetParagraph);
      link(c.failureTargetParagraph);
    }
  }

  return neighbors;
}

/**
 * Строит детерминированную биективную перестановку `oldNumber -> newNumber`,
 * оставляя `1 -> 1` и разводя смежные узлы по разным сотням и на максимальную дистанцию.
 */
export function buildParagraphPermutationMap(
  book: Pick<OfflineBookDefinition, 'id' | 'paragraphsMap'>,
): Map<number, number> {
  const rawNumbers = Object.keys(book.paragraphsMap)
    .map(Number)
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);

  const oldToNew = new Map<number, number>();
  if (rawNumbers.length === 0) {
    return oldToNew;
  }

  const hasStartOne = rawNumbers.includes(1);
  if (hasStartOne) {
    oldToNew.set(1, 1);
  }

  const rest = rawNumbers.filter((n) => n !== 1);
  if (rest.length === 0) {
    return oldToNew;
  }

  const rng = createSeededRng(hashBookIdToSeed(book.id));
  const pool = [...rest];

  // Фишер–Йетс с фиксированным сидом
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }

  const graphNeighbors = collectGraphNeighbors(book.paragraphsMap);
  const spreadAcrossHundreds = rest.length >= 200;
  const minLinearGap = rest.length >= 120 ? 55 : Math.max(2, Math.floor(rest.length / 5));
  const minEdgeGap = rest.length >= 120 ? 35 : Math.max(2, Math.floor(rest.length / 6));

  let prevAssigned = hasStartOne ? 1 : pool[0];

  for (let i = 0; i < rest.length; i += 1) {
    const rawId = rest[i];
    const neighborIds = graphNeighbors.get(rawId);
    const assignedNeighborNums: number[] = [];
    if (neighborIds) {
      for (const nId of neighborIds) {
        const mapped = oldToNew.get(nId);
        if (mapped !== undefined) {
          assignedNeighborNums.push(mapped);
        }
      }
    }

    const isGoodCandidate = (
      cand: number,
      requireDiffHundred: boolean,
      requireEdgeGap: boolean,
    ): boolean => {
      if (Math.abs(cand - prevAssigned) < minLinearGap) {
        return false;
      }
      if (
        requireDiffHundred &&
        Math.floor(cand / 100) === Math.floor(prevAssigned / 100)
      ) {
        return false;
      }
      if (requireEdgeGap) {
        for (const nb of assignedNeighborNums) {
          if (Math.abs(cand - nb) < minEdgeGap) {
            return false;
          }
          if (
            spreadAcrossHundreds &&
            Math.floor(cand / 100) === Math.floor(nb / 100)
          ) {
            return false;
          }
        }
      }
      return true;
    };

    let chosenIdx = -1;
    // Уровень 1: и от предыдущего линейного, и от всех уже назначенных граф-соседей — другая сотня + дистанция
    for (let j = i; j < pool.length; j += 1) {
      if (isGoodCandidate(pool[j], spreadAcrossHundreds, true)) {
        chosenIdx = j;
        break;
      }
    }
    // Уровень 2: другая сотня/дистанция от предыдущего + дистанция от граф-соседей без жёсткого запрета одной сотни
    if (chosenIdx === -1) {
      for (let j = i; j < pool.length; j += 1) {
        if (isGoodCandidate(pool[j], spreadAcrossHundreds, false)) {
          let okEdges = true;
          for (const nb of assignedNeighborNums) {
            if (Math.abs(pool[j] - nb) < minEdgeGap) {
              okEdges = false;
              break;
            }
          }
          if (okEdges) {
            chosenIdx = j;
            break;
          }
        }
      }
    }
    // Уровень 3: хотя бы дистанция от предыдущего линейного узла
    if (chosenIdx === -1) {
      for (let j = i; j < pool.length; j += 1) {
        if (isGoodCandidate(pool[j], false, false)) {
          chosenIdx = j;
          break;
        }
      }
    }
    // Фоллбэк: максимальная минимальная дистанция среди оставшихся
    if (chosenIdx === -1) {
      let bestIdx = i;
      let bestScore = -1;
      for (let j = i; j < pool.length; j += 1) {
        const cand = pool[j];
        let score = Math.abs(cand - prevAssigned);
        for (const nb of assignedNeighborNums) {
          score = Math.min(score, Math.abs(cand - nb));
        }
        if (score > bestScore) {
          bestScore = score;
          bestIdx = j;
        }
      }
      chosenIdx = bestIdx;
    }

    if (chosenIdx !== i) {
      const tmp = pool[i];
      pool[i] = pool[chosenIdx];
      pool[chosenIdx] = tmp;
    }

    const assigned = pool[i];
    oldToNew.set(rawId, assigned);
    prevAssigned = assigned;
  }

  return oldToNew;
}

/**
 * Применяет детерминированную перестановку номеров ко всей книге-игре (не мутируя исходный объект).
 */
export function shuffleOfflineBookParagraphs(
  book: OfflineBookDefinition,
): OfflineBookDefinition {
  const oldToNew = buildParagraphPermutationMap(book);
  const remap = (n: number): number => oldToNew.get(n) ?? n;
  const remapOptional = (n: number | undefined): number | undefined =>
    typeof n === 'number' ? remap(n) : undefined;

  const shuffledMap: Record<number, StoryParagraph> = {};

  for (const rawKey of Object.keys(book.paragraphsMap)) {
    const rawNum = Number(rawKey);
    const p = book.paragraphsMap[rawNum];
    if (!p) continue;

    const newNumber = remap(p.number);

    const nextChoices: ParagraphChoice[] = p.choices.map((choice) => ({
      ...choice,
      text: rewriteSectionMentions(choice.text, oldToNew),
      targetParagraph: remap(choice.targetParagraph),
      ...(typeof choice.failureTargetParagraph === 'number'
        ? { failureTargetParagraph: remap(choice.failureTargetParagraph) }
        : {}),
    }));

    const nextParagraph: StoryParagraph = {
      ...p,
      number: newNumber,
      content: p.content.map((block) => rewriteSectionMentions(block, oldToNew)),
      ...(p.loreNote
        ? {
            loreNote: {
              ...p.loreNote,
              ...(p.loreNote.title
                ? { title: rewriteSectionMentions(p.loreNote.title, oldToNew) }
                : {}),
              text: rewriteSectionMentions(p.loreNote.text, oldToNew),
            },
          }
        : {}),
      ...(p.enemy
        ? {
            enemy: {
              ...p.enemy,
              ...(typeof p.enemy.fleeTargetParagraph === 'number'
                ? {
                    fleeTargetParagraph: remapOptional(
                      p.enemy.fleeTargetParagraph,
                    ),
                  }
                : {}),
            },
          }
        : {}),
      ...(typeof p.victoryTargetParagraph === 'number'
        ? { victoryTargetParagraph: remap(p.victoryTargetParagraph) }
        : {}),
      choices: nextChoices,
    };

    shuffledMap[newNumber] = nextParagraph;
  }

  return {
    ...book,
    paragraphsMap: shuffledMap,
  };
}
