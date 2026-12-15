/**
 * Модальное окно «Хроника пути» для E-Ink ридеров (Задачи T085, T181).
 * Оформлено на непрозрачном #FFFFFF фоне в двойной чёрной рамке (#000000)
 * без теней, цветных акцентов и полупрозрачных подложек.
 */

import { useEffect, useRef } from 'react';
import type {
  AdventureMetrics,
  ChronicleMemory,
  HistoryEntry,
} from '../types/game';
import {
  isEinkBackKey,
  isEinkBackwardKey,
  isEinkEditableTarget,
  isEinkForwardKey,
  performEinkPageStep,
} from '../utils/einkHardwareKeys';
import {
  MAX_CHRONICLE_KEY_FACTS,
  MAX_CLUES,
  MAX_WORLD_ANCHORS,
  createEmptyAdventureMetrics,
  createEmptyChronicleMemory,
  normalizeDiarySummaryForDisplay,
} from '../utils/gameEngine';

export interface ChronicleModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly bookTitle: string;
  readonly currentParagraphNumber: number;
  readonly chronicleMemory?: ChronicleMemory;
  readonly clues?: readonly string[];
  readonly history: readonly HistoryEntry[];
  readonly adventureMetrics?: AdventureMetrics;
  readonly totalWorldAnchors?: number;
  readonly isCompleted?: boolean;
}

export function ChronicleModal({
  isOpen,
  onClose,
  bookTitle,
  currentParagraphNumber,
  chronicleMemory,
  clues = [],
  history,
  adventureMetrics,
  totalWorldAnchors,
  isCompleted = false,
}: ChronicleModalProps) {
  const modalBackdropRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEinkBackKey(event.key)) {
        event.preventDefault();
        onClose();
        return;
      }
      if (isEinkEditableTarget(event.target)) return;
      if (isEinkForwardKey(event.key)) {
        event.preventDefault();
        performEinkPageStep('forward', {
          root: modalBackdropRef.current,
          hasOpenModal: true,
        });
      } else if (isEinkBackwardKey(event.key)) {
        event.preventDefault();
        performEinkPageStep('backward', {
          root: modalBackdropRef.current,
          hasOpenModal: true,
        });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const memory = chronicleMemory ?? createEmptyChronicleMemory();
  const metrics = adventureMetrics ?? createEmptyAdventureMetrics();
  const unlockedAnchors = memory.worldAnchors.slice(0, MAX_WORLD_ANCHORS);
  const hasKnownTotal = typeof totalWorldAnchors === 'number' && totalWorldAnchors > 0;
  const effectiveTotalAnchors = hasKnownTotal
    ? Math.max(unlockedAnchors.length, totalWorldAnchors)
    : undefined;
  const sealedAnchorsCount = hasKnownTotal
    ? Math.max(0, effectiveTotalAnchors! - unlockedAnchors.length)
    : !isCompleted && unlockedAnchors.length < MAX_WORLD_ANCHORS
      ? 1
      : 0;
  const anchorsCounterText =
    effectiveTotalAnchors !== undefined
      ? `Якорей: ${unlockedAnchors.length}/${effectiveTotalAnchors}`
      : `Якорей: ${unlockedAnchors.length}`;
  const sealedPlaceholderText = hasKnownTotal
    ? '❖ [ Тайна скрыта — ищите улики ]'
    : '❖ [ Следующая тайна скрыта впереди ]';

  return (
    <div
      ref={modalBackdropRef}
      className="fixed inset-0 z-50 bg-[#FFFFFF] flex items-center justify-center p-2.5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="chronicle-modal-title"
      data-testid="chronicle-modal"
      onClick={onClose}
    >
      <div
        data-eink-scroll-container="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[512px] max-h-[94dvh] overflow-y-auto bg-[#FFFFFF] border-4 border-double border-[#000000] px-3 pb-3 pt-0 flex flex-col gap-3"
      >
        {/* Sticky шапка модального окна */}
        <header className="sticky top-0 z-10 bg-[#FFFFFF] pt-3 pb-2 border-b-2 border-[#000000] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="font-[var(--font-display)] text-[10px] uppercase tracking-[0.18em] text-[#404040] truncate">
              «{bookTitle}» · § {currentParagraphNumber}
            </div>
            <h2
              id="chronicle-modal-title"
              className="font-[var(--font-display)] text-lg font-bold uppercase tracking-wider text-[#000000] leading-tight"
            >
              Хроника пути
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            data-testid="close-chronicle-modal"
            aria-label="Закрыть Хронику пути"
            className="min-h-11 min-w-11 px-3 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-mono text-sm font-bold cursor-pointer shrink-0 flex items-center justify-center"
          >
            [×]
          </button>
        </header>

        {/* Секция 1: Летопись и якоря мира */}
        <section
          aria-labelledby="chronicle-memory-heading"
          data-testid="chronicle-memory-section"
          className="bg-[#FFFFFF] border-2 border-[#000000] p-3 space-y-2.5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#000000] pb-1">
            <h3
              id="chronicle-memory-heading"
              className="font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-[#000000]"
            >
              I. Летопись и якоря мира
            </h3>
            <span
              data-testid="chronicle-memory-counter"
              className="font-mono text-[11px] text-[#404040] tabular-nums"
            >
              {anchorsCounterText} · Фактов: {memory.keyFacts.length}/{MAX_CHRONICLE_KEY_FACTS}
            </span>
          </div>
          <p className="text-[11px] italic text-[#404040] leading-snug">
            Якоря мира отражают глубину раскрытия тайны, а факты летописи формируют ваш финальный эпилог.
          </p>

          <div>
            <div className="font-[var(--font-display)] text-[11px] uppercase tracking-wider text-[#404040] mb-1">
              Сквозные якоря мира:
            </div>
            <ul
              data-testid="chronicle-anchors-grid"
              className="grid grid-cols-1 gap-1.5"
            >
              {unlockedAnchors.map((anchor) => (
                <li
                  key={anchor}
                  data-testid="chronicle-anchor-unlocked"
                  className="bg-[#FFFFFF] border-2 border-[#000000] px-2.5 py-1.5 text-xs font-bold text-[#000000] break-words"
                >
                  ◈ {anchor}
                </li>
              ))}
              {Array.from({ length: sealedAnchorsCount }, (_, idx) => (
                <li
                  key={`sealed-anchor-${idx}`}
                  data-testid="chronicle-anchor-sealed"
                  className="bg-[#F2F2F2] border border-dashed border-[#404040] px-2.5 py-1.5 text-xs italic text-[#404040] break-words"
                >
                  {sealedPlaceholderText}
                </li>
              ))}
            </ul>
          </div>

          <div>
            <div className="font-[var(--font-display)] text-[11px] uppercase tracking-wider text-[#404040] mb-1">
              Ключевые события и последствия выбора:
            </div>
            {memory.keyFacts.length === 0 ? (
              <p className="text-xs italic text-[#404040]">
                Ключевые поворотные факты ещё не занесены в летопись.
              </p>
            ) : (
              <ol className="space-y-1 text-xs text-[#000000] list-decimal pl-4">
                {memory.keyFacts.map((fact, idx) => (
                  <li key={`${fact}-${idx}`} className="leading-snug break-words">
                    {fact}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </section>

        {/* Секция 2: Улики и тайны */}
        <section
          aria-labelledby="chronicle-clues-heading"
          data-testid="chronicle-clues-section"
          className="bg-[#FFFFFF] border-2 border-[#000000] p-3 space-y-2"
        >
          <div className="flex items-baseline justify-between gap-2 border-b border-[#000000] pb-1">
            <h3
              id="chronicle-clues-heading"
              className="font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-[#000000]"
            >
              II. Улики и тайны
            </h3>
            <span className="font-mono text-[11px] text-[#404040] tabular-nums">
              {clues.length}/{MAX_CLUES}
            </span>
          </div>
          <p className="text-[11px] italic text-[#404040] leading-snug">
            Прикладные пароли, коды и уязвимости врагов — открывают скрытые пути и ломают защиту боссов.
          </p>

          {clues.length === 0 ? (
            <p className="text-xs italic text-[#404040]">
              Пока не найдено ни одного тайного пароля, шифра или уязвимости врагов.
            </p>
          ) : (
            <ul className="flex flex-wrap gap-1.5">
              {clues.map((clue) => (
                <li
                  key={clue}
                  className="px-2.5 py-1 bg-[#F2F2F2] border border-[#000000] font-mono text-xs font-semibold text-[#000000] break-words max-w-full"
                >
                  ✦ {clue}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Секция 3: Путевой дневник */}
        <section
          aria-labelledby="chronicle-history-heading"
          data-testid="chronicle-history-section"
          className="bg-[#FFFFFF] border-2 border-[#000000] p-3 space-y-2"
        >
          <div className="flex items-baseline justify-between gap-2 border-b border-[#000000] pb-1">
            <h3
              id="chronicle-history-heading"
              className="font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-[#000000]"
            >
              III. Путевой дневник
            </h3>
            <span className="font-mono text-[11px] text-[#404040] tabular-nums">
              Пройдено: {history.length} перех.
            </span>
          </div>
          <p className="text-[11px] italic text-[#404040] leading-snug">
            Хронология пройденных параграфов и совершённых решений в текущем походе.
          </p>

          {history.length === 0 ? (
            <p className="text-xs italic text-[#404040]">
              Вы находитесь на самом первом параграфе книги.
            </p>
          ) : (
            <ol className="space-y-1.5 text-xs">
              {history.map((entry, idx) => {
                const displaySummary = entry.summary
                  ? normalizeDiarySummaryForDisplay(entry.summary)
                  : '';
                return (
                  <li
                    key={`${entry.number}-${idx}`}
                    className="bg-[#F2F2F2] border border-[#000000] px-2.5 py-1.5 space-y-0.5"
                  >
                    <div className="flex items-baseline justify-between gap-2 min-w-0">
                      <span className="font-mono font-bold text-[#000000] whitespace-nowrap shrink-0">
                        {idx + 1}. § {entry.number}
                      </span>
                      <span className="text-[11px] font-medium text-[#000000] text-right min-w-0 break-words">
                        {entry.choiceMade}
                      </span>
                    </div>
                    {displaySummary && (
                      <p className="text-[11px] italic text-[#404040] leading-snug break-words">
                        {displaySummary}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {/* Статистика похода */}
        <footer className="pt-2 border-t-2 border-[#000000] grid grid-cols-2 gap-1.5 font-mono text-[11px] text-center">
          <div className="bg-[#F2F2F2] border border-[#000000] px-2 py-1">
            <span className="text-[#404040]">Врагов:</span>{' '}
            <strong className="text-[#000000] tabular-nums">{metrics.enemiesDefeated}</strong>
          </div>
          <div className="bg-[#F2F2F2] border border-[#000000] px-2 py-1">
            <span className="text-[#404040]">Проверок:</span>{' '}
            <strong className="text-[#000000] tabular-nums">{metrics.checksPassed}</strong>
          </div>
          <div className="bg-[#F2F2F2] border border-[#000000] px-2 py-1">
            <span className="text-[#404040]">Свитков:</span>{' '}
            <strong className="text-[#000000] tabular-nums">{metrics.scrollsUsed}</strong>
          </div>
          <div className="bg-[#F2F2F2] border border-[#000000] px-2 py-1">
            <span className="text-[#404040]">Отступлений:</span>{' '}
            <strong className="text-[#000000] tabular-nums">{metrics.fleesCount}</strong>
          </div>
        </footer>
      </div>
    </div>
  );
}
