/**
 * Модальное окно «Закладки летописи» для E-Ink ридеров (Задачи T181).
 * Оформлено на непрозрачном #FFFFFF фоне в двойной чёрной рамке (#000000),
 * без inline-стилей и цветных лент (ленты различаются номерами I–III и заполнением).
 */

import {
  Check,
  Clover,
  Heart,
  Pencil,
  Search,
  Sword,
  X,
} from 'lucide-react';
import { ChangeEvent, useEffect, useRef, useState } from 'react';
import type { BookmarkSlot, BookmarkSlotIndex, GameState } from '../types/game';
import { isEinkBackKey } from '../utils/einkHardwareKeys';
import {
  buildDefaultBookmarkNote,
  deriveBookTitleFromTheme,
  exportSaveToJson,
  getGameStateStatusBadge,
  hasUnsavedReadingProgress,
  isStateMatchingBookmark,
  MAX_CLUES,
  parseImportedSaveJson,
  resolveStoryAct,
} from '../utils/gameEngine';

export interface BookmarksModalProps {
  readonly isOpen: boolean;
  readonly openedFrom: 'title' | 'reading';
  readonly currentState: GameState;
  readonly autosaveState: GameState | null;
  readonly bookmarks: ReadonlyArray<BookmarkSlot | null>;
  readonly onClose: () => void;
  readonly onSaveSlot: (
    slotIndex: BookmarkSlotIndex,
    title: string,
    sourceState?: GameState,
  ) => void;
  readonly onUpdateSlotTitle: (slotIndex: BookmarkSlotIndex, title: string) => void;
  readonly onLoadSlot: (slotIndex: BookmarkSlotIndex) => void;
  readonly onDeleteSlot: (slotIndex: BookmarkSlotIndex) => void;
  readonly onContinueAutosave: () => void;
  readonly onClearAutosave: () => void;
  readonly onImportState: (state: GameState) => void;
}

const RIBBON_LABELS: readonly [string, string, string] = [
  'Первая лента',
  'Вторая лента',
  'Третья лента',
];

type PendingSlotConfirmation =
  | { readonly kind: 'overwrite'; readonly slotIndex: BookmarkSlotIndex }
  | { readonly kind: 'delete'; readonly slotIndex: BookmarkSlotIndex }
  | { readonly kind: 'load_over_unsaved'; readonly slotIndex: BookmarkSlotIndex };

function formatSavedDate(isoString: string): string {
  try {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return isoString;
    return date.toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoString;
  }
}

function RibbonLiasseIcon({
  filled,
}: {
  readonly filled: boolean;
}) {
  return (
    <svg
      width="14"
      height="22"
      viewBox="0 0 14 22"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M1 1H13V20.5L7 15.8L1 20.5V1Z"
        fill={filled ? '#000000' : 'none'}
        stroke="#000000"
        strokeWidth="1.6"
        strokeLinejoin="miter"
      />
    </svg>
  );
}

function CompactStateMetrics({
  state,
  testId,
}: {
  readonly state: GameState;
  readonly testId?: string;
}) {
  const cluesCount = state.clues?.length ?? 0;
  return (
    <div
      data-testid={testId}
      className="inline-flex flex-wrap items-center gap-2 px-2 py-0.5 border border-[#000000] bg-[#F2F2F2] font-mono text-[11px] font-bold tabular-nums text-[#000000] shrink-0"
    >
      <span
        title="Мастерство"
        aria-label={`Мастерство: ${state.hero.skill.current}`}
        className="inline-flex items-center gap-0.5"
      >
        <Sword className="w-3 h-3 stroke-[2.2] shrink-0 text-[#000000]" aria-hidden="true" />
        <span>{state.hero.skill.current}</span>
      </span>
      <span
        title="Выносливость"
        aria-label={`Выносливость: ${state.hero.stamina.current} из ${state.hero.stamina.max}`}
        className="inline-flex items-center gap-0.5"
      >
        <Heart className="w-3 h-3 stroke-[2.2] shrink-0 text-[#000000]" aria-hidden="true" />
        <span>
          {state.hero.stamina.current}/{state.hero.stamina.max}
        </span>
      </span>
      <span
        title="Удача"
        aria-label={`Удача: ${state.hero.luck.current}`}
        className="inline-flex items-center gap-0.5"
      >
        <Clover className="w-3 h-3 stroke-[2.2] shrink-0 text-[#000000]" aria-hidden="true" />
        <span>{state.hero.luck.current}</span>
      </span>
      <span
        title={`Улики: ${cluesCount} из ${MAX_CLUES}`}
        aria-label={`Улики: ${cluesCount} из ${MAX_CLUES}`}
        className="inline-flex items-center gap-0.5"
      >
        <Search className="w-3 h-3 stroke-[2.2] shrink-0 text-[#000000]" aria-hidden="true" />
        <span>
          {cluesCount}/{MAX_CLUES}
        </span>
      </span>
    </div>
  );
}

export function BookmarksModal({
  isOpen,
  openedFrom,
  currentState,
  autosaveState,
  bookmarks,
  onClose,
  onSaveSlot,
  onUpdateSlotTitle,
  onLoadSlot,
  onDeleteSlot,
  onContinueAutosave,
  onClearAutosave,
  onImportState,
}: BookmarksModalProps) {
  const [slotTitles, setSlotTitles] = useState<Record<number, string>>({
    0: '',
    1: '',
    2: '',
  });
  const [editingSlotIndex, setEditingSlotIndex] =
    useState<BookmarkSlotIndex | null>(null);
  const [editingDraftTitle, setEditingDraftTitle] = useState<string>('');
  const [pendingSlotConfirm, setPendingSlotConfirm] =
    useState<PendingSlotConfirmation | null>(null);
  const [confirmClearAutosave, setConfirmClearAutosave] =
    useState<boolean>(false);
  const [showAutosaveTransferPicker, setShowAutosaveTransferPicker] =
    useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setPendingSlotConfirm(null);
      setConfirmClearAutosave(false);
      setShowAutosaveTransferPicker(false);
      setEditingSlotIndex(null);
      setEditingDraftTitle('');
      setStatusMessage(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEinkBackKey(event.key)) {
        event.preventDefault();
        onClose();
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

  const isReadingMode =
    openedFrom === 'reading' && Boolean(currentState.currentParagraph);
  const activeReadingParagraphNum = currentState.currentParagraph?.number ?? 1;
  const effectiveExportState = isReadingMode ? currentState : autosaveState;
  const canExportScroll = Boolean(effectiveExportState?.currentParagraph);

  const stateAtRisk = isReadingMode ? currentState : autosaveState;
  const hasUnsavedToProtect = hasUnsavedReadingProgress(stateAtRisk, bookmarks);

  const handleSaveToSlot = (
    slotIndex: BookmarkSlotIndex,
    sourceState: GameState = currentState,
    explicitTitle?: string,
  ) => {
    const targetParagraphNum = sourceState.currentParagraph?.number ?? 1;
    const rawTitle =
      explicitTitle !== undefined
        ? explicitTitle
        : (slotTitles[slotIndex] ?? '');
    const customTitle =
      rawTitle.trim() || buildDefaultBookmarkNote(sourceState);
    onSaveSlot(slotIndex, customTitle, sourceState);
    setSlotTitles((prev) => ({ ...prev, [slotIndex]: '' }));
    setPendingSlotConfirm(null);
    setShowAutosaveTransferPicker(false);
    setStatusMessage({
      type: 'success',
      text: `${RIBBON_LABELS[slotIndex]} вложена на § ${targetParagraphNum}.`,
    });
  };

  const handleRequestOpenSlot = (slotIndex: BookmarkSlotIndex) => {
    const slot = bookmarks[slotIndex];
    if (!slot) return;

    if (
      hasUnsavedToProtect &&
      !isStateMatchingBookmark(stateAtRisk, slot)
    ) {
      setPendingSlotConfirm({ kind: 'load_over_unsaved', slotIndex });
      return;
    }

    onLoadSlot(slotIndex);
    onClose();
  };

  const handleConfirmSlotAction = () => {
    if (!pendingSlotConfirm) return;
    const { kind, slotIndex } = pendingSlotConfirm;

    if (kind === 'overwrite') {
      const slot = bookmarks[slotIndex];
      const nextNote =
        slotTitles[slotIndex]?.trim() ||
        buildDefaultBookmarkNote(currentState) ||
        slot?.title ||
        '';
      handleSaveToSlot(slotIndex, currentState, nextNote);
      return;
    }

    if (kind === 'delete') {
      onDeleteSlot(slotIndex);
      setPendingSlotConfirm(null);
      setStatusMessage({
        type: 'success',
        text: `${RIBBON_LABELS[slotIndex]} убрана из книги.`,
      });
      return;
    }

    if (kind === 'load_over_unsaved') {
      setPendingSlotConfirm(null);
      onLoadSlot(slotIndex);
      onClose();
    }
  };

  const handleSaveEditedNote = (slotIndex: BookmarkSlotIndex) => {
    onUpdateSlotTitle(slotIndex, editingDraftTitle);
    setEditingSlotIndex(null);
    setEditingDraftTitle('');
    setStatusMessage({
      type: 'success',
      text: `Заметка на полях обновлена (${RIBBON_LABELS[slotIndex]}).`,
    });
  };

  const handleDownloadJson = () => {
    if (!effectiveExportState?.currentParagraph) return;
    const paragraphNum = effectiveExportState.currentParagraph.number;
    const jsonContent = exportSaveToJson(effectiveExportState);
    const blob = new Blob([jsonContent], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kniga-igra-p${paragraphNum}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setStatusMessage({
      type: 'success',
      text: `Архивный свиток kniga-igra-p${paragraphNum}.json записан.`,
    });
  };

  const handleImportFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const rawText = await file.text();
      const validatedState = parseImportedSaveJson(rawText);
      onImportState(validatedState);
      setStatusMessage({
        type: 'success',
        text: `Свиток «${deriveBookTitleFromTheme(validatedState.questPassport.title)}» прочтён.`,
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Не удалось прочитать файл архивного свитка.';
      setStatusMessage({
        type: 'error',
        text: message,
      });
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const renderAutosavePanel = () => {
    if (isReadingMode) {
      const visitedCount = currentState.history.length + 1;
      const actInfo = resolveStoryAct(visitedCount);
      const badge = getGameStateStatusBadge(currentState);
      const bookTitle = deriveBookTitleFromTheme(
        currentState.questPassport.title,
      );

      return (
        <section
          aria-label="Автозакладка текущей партии"
          data-testid="autosave-bookmark-card"
          className="bg-[#F2F2F2] border-2 border-[#000000] px-3 py-2.5 flex flex-col gap-1.5"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#000000] font-bold leading-tight">
                Автозакладка · § {activeReadingParagraphNum}
              </div>
              <div className="font-mono text-[10.5px] text-[#404040] leading-tight mt-0.5">
                Акт {actInfo.roman} · шаг {visitedCount}
                {badge.kind !== 'reading' ? ` · ${badge.label}` : ''}
              </div>
            </div>
            <CompactStateMetrics state={currentState} />
          </div>
          <div className="text-xs text-[#404040] leading-snug">
            «{bookTitle}» сохраняется автоматически при каждом переходе. Для возврата перед развилкой вложите одну из трёх лент ниже.
          </div>
        </section>
      );
    }

    if (autosaveState && autosaveState.currentParagraph) {
      const autoParagraphNum = autosaveState.currentParagraph.number;
      const visitedCount = autosaveState.history.length + 1;
      const actInfo = resolveStoryAct(visitedCount);
      const badge = getGameStateStatusBadge(autosaveState);
      const bookTitle = deriveBookTitleFromTheme(
        autosaveState.questPassport.title,
      );
      const isFinished = badge.kind === 'victory' || badge.kind === 'defeat';

      return (
        <section
          aria-label="Автозакладка"
          data-testid="autosave-bookmark-card"
          className="bg-[#F2F2F2] border-2 border-[#000000] px-3 py-2.5 flex flex-col gap-2"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#000000] font-bold leading-tight">
                Автозакладка · § {autoParagraphNum}
              </div>
              <div className="font-mono text-[10.5px] text-[#404040] leading-tight mt-0.5">
                Акт {actInfo.roman} · шаг {visitedCount}
                {badge.kind !== 'reading' ? ` · ${badge.label}` : ''}
                {autosaveState.updatedAt
                  ? ` · ${formatSavedDate(autosaveState.updatedAt)}`
                  : ''}
              </div>
            </div>
            <CompactStateMetrics state={autosaveState} />
          </div>

          <div className="text-xs font-bold text-[#000000] leading-snug break-words">
            «{bookTitle}»
          </div>

          {confirmClearAutosave ? (
            <div
              data-testid="confirm-clear-autosave-panel"
              className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#000000] bg-[#FFFFFF] px-2 py-1.5"
            >
              <span className="text-xs text-[#000000]">
                Убрать автозакладку на § {autoParagraphNum}?
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    onClearAutosave();
                    setConfirmClearAutosave(false);
                    setShowAutosaveTransferPicker(false);
                    setStatusMessage({
                      type: 'success',
                      text: 'Автозакладка убрана.',
                    });
                  }}
                  data-testid="confirm-clear-autosave-yes"
                  className="min-h-10 px-3 py-1 bg-[#EAEAEA] border-2 border-[#000000] text-[#000000] font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap"
                >
                  Убрать
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAutosave(false)}
                  data-testid="confirm-clear-autosave-cancel"
                  className="min-h-10 px-2.5 py-1 border border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-[11px] uppercase tracking-wider cursor-pointer whitespace-nowrap"
                >
                  Отмена
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-[#000000]">
              <button
                type="button"
                onClick={() => {
                  onContinueAutosave();
                  onClose();
                }}
                data-testid="open-autosave-button"
                className="min-h-11 px-3 py-1.5 bg-[#EAEAEA] border-2 border-[#000000] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap"
              >
                {isFinished
                  ? `Открыть итог · § ${autoParagraphNum}`
                  : `Открыть · § ${autoParagraphNum}`}
              </button>

              <button
                type="button"
                onClick={() =>
                  setShowAutosaveTransferPicker((prev) => !prev)
                }
                data-testid="transfer-autosave-toggle"
                className="min-h-11 px-2.5 py-1.5 border border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-[11px] uppercase tracking-wider cursor-pointer whitespace-nowrap"
              >
                {showAutosaveTransferPicker
                  ? 'Скрыть ленты'
                  : 'Сохранить в ленту'}
              </button>

              <button
                type="button"
                onClick={() => setConfirmClearAutosave(true)}
                data-testid="clear-autosave-button"
                className="min-h-11 px-2.5 py-1.5 border border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-[11px] uppercase tracking-wider underline cursor-pointer whitespace-nowrap ml-auto"
              >
                Убрать
              </button>
            </div>
          )}

          {showAutosaveTransferPicker && !confirmClearAutosave && (
            <div
              data-testid="autosave-transfer-picker"
              className="pt-1.5 border-t border-[#000000] flex flex-wrap items-center gap-1.5"
            >
              <span className="text-[11px] text-[#404040] mr-1">
                Заложить в:
              </span>
              {([0, 1, 2] as const).map((idx) => {
                const occupied = Boolean(bookmarks[idx]);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() =>
                      handleSaveToSlot(
                        idx,
                        autosaveState,
                        buildDefaultBookmarkNote(autosaveState),
                      )
                    }
                    data-testid={`transfer-autosave-slot-${idx}`}
                    className="min-h-10 px-2.5 py-1 border border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-[11px] uppercase tracking-wider cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <RibbonLiasseIcon filled={true} />
                    <span>
                      {RIBBON_LABELS[idx]}
                      {occupied ? ' (заменить)' : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      );
    }

    return (
      <section
        aria-label="Автозакладка"
        data-testid="autosave-bookmark-card"
        className="bg-[#F2F2F2] border border-[#000000] px-3 py-2 text-xs text-[#404040] leading-snug"
      >
        Автозакладка не заложена — начните любую книгу на титульном листе или прочтите архивный свиток <code>.json</code> ниже.
      </section>
    );
  };

  const slotIndices: readonly BookmarkSlotIndex[] = [0, 1, 2];

  return (
    <div
      className="fixed inset-0 z-50 bg-[#FFFFFF] flex items-center justify-center p-2.5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bookmarks-modal-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[512px] max-h-[94dvh] overflow-y-auto bg-[#FFFFFF] border-4 border-double border-[#000000] px-3 pb-3 pt-0 flex flex-col gap-2.5"
      >
        {/* Закреплённая шапка окна закладок */}
        <header className="sticky top-0 z-10 bg-[#FFFFFF] pt-3 pb-2 border-b-2 border-[#000000] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="font-[var(--font-display)] text-[10px] uppercase tracking-[0.18em] text-[#404040]">
              Переплёт и память
            </div>
            <h2
              id="bookmarks-modal-title"
              className="font-[var(--font-display)] text-lg font-bold uppercase tracking-wider text-[#000000] leading-tight"
            >
              Закладки летописи
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            data-testid="close-bookmarks-modal"
            aria-label="Закрыть окно закладок"
            className="min-h-11 min-w-11 px-3 py-1 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-mono text-sm font-bold cursor-pointer shrink-0 flex items-center justify-center"
          >
            [×]
          </button>
        </header>

        {/* Статусное уведомление */}
        {statusMessage && (
          <div
            role="status"
            data-testid="bookmarks-status-message"
            className={`px-2.5 py-1.5 border-2 border-[#000000] text-xs font-bold ${
              statusMessage.type === 'success'
                ? 'bg-[#F2F2F2] text-[#000000]'
                : 'bg-[#EAEAEA] text-[#000000] underline'
            }`}
          >
            {statusMessage.text}
          </div>
        )}

        {renderAutosavePanel()}

        {/* 3 монохромные ленты-ляссе */}
        <section aria-label="Личные закладки" className="flex flex-col gap-2">
          {slotIndices.map((slotIndex) => {
            const slot = bookmarks[slotIndex] ?? null;
            const ribbonName = RIBBON_LABELS[slotIndex];
            const isEditing = editingSlotIndex === slotIndex;
            const slotPending =
              pendingSlotConfirm?.slotIndex === slotIndex
                ? pendingSlotConfirm
                : null;

            return (
              <div
                key={slotIndex}
                className="bg-[#FFFFFF] border-2 border-[#000000] p-3 flex flex-col gap-2"
                data-testid={`bookmark-slot-${slotIndex}`}
              >
                {slot ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <RibbonLiasseIcon filled={true} />
                        <div className="min-w-0">
                          <div className="font-[var(--font-display)] text-xs font-bold uppercase tracking-wider leading-tight text-[#000000]">
                            {ribbonName} · § {slot.paragraphNumber}
                            {isReadingMode &&
                              isStateMatchingBookmark(currentState, slot) && (
                                <span className="ml-1.5 text-[10px] text-[#000000] underline font-bold">
                                  · Вы здесь
                                </span>
                              )}
                          </div>
                          <div className="font-mono text-[10.5px] text-[#404040] leading-tight mt-0.5">
                            {(() => {
                              const steps = slot.state.history.length + 1;
                              const act = resolveStoryAct(steps);
                              const badge = getGameStateStatusBadge(slot.state);
                              return (
                                <>
                                  Акт {act.roman} · шаг {steps} ·{' '}
                                  {formatSavedDate(slot.savedAt)}
                                  {badge.kind !== 'reading'
                                    ? ` · ${badge.label}`
                                    : ''}
                                </>
                              );
                            })()}
                          </div>
                        </div>
                      </div>

                      <CompactStateMetrics
                        state={slot.state}
                        testId={`bookmark-slot-${slotIndex}-stats`}
                      />
                    </div>

                    {isEditing ? (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <input
                          type="text"
                          aria-label={`Редактировать заметку для ${ribbonName}`}
                          value={editingDraftTitle}
                          onChange={(e) => setEditingDraftTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              handleSaveEditedNote(slotIndex);
                            } else if (isEinkBackKey(e.key)) {
                              e.stopPropagation();
                              setEditingSlotIndex(null);
                            }
                          }}
                          placeholder="Заметка на полях..."
                          className="flex-1 min-w-[160px] min-h-10 px-2.5 py-1 bg-[#FFFFFF] border-2 border-[#000000] text-xs text-[#000000]"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveEditedNote(slotIndex)}
                          aria-label={`Сохранить заметку для ${ribbonName}`}
                          className="min-h-10 px-2.5 py-1 bg-[#EAEAEA] border-2 border-[#000000] text-[#000000] font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Сохранить</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingSlotIndex(null)}
                          aria-label="Отменить правку заметки"
                          className="min-h-10 min-w-10 px-2 py-1 border border-[#000000] bg-[#FFFFFF] text-[#000000] cursor-pointer inline-flex items-center justify-center"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-2 text-xs leading-snug">
                        <div className="min-w-0 break-words">
                          <span className="font-bold text-[#000000]">
                            {slot.title}
                          </span>
                          <span className="font-normal text-[#404040] ml-1.5 text-[11px]">
                            · «{deriveBookTitleFromTheme(slot.questTitle)}»
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSlotIndex(slotIndex);
                            setEditingDraftTitle(slot.title);
                            setPendingSlotConfirm(null);
                          }}
                          title="Править заметку на полях"
                          aria-label={`Править заметку на полях для ${ribbonName}`}
                          data-testid={`edit-bookmark-note-${slotIndex}`}
                          className="min-h-9 min-w-9 px-1.5 py-0.5 text-[#000000] border border-[#000000] bg-[#F2F2F2] cursor-pointer shrink-0 inline-flex items-center justify-center"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    )}

                    {slotPending ? (
                      <div
                        data-testid={`bookmark-slot-${slotIndex}-confirm`}
                        className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#000000] bg-[#F2F2F2] px-2.5 py-1.5"
                      >
                        <span className="text-xs text-[#000000]">
                          {slotPending.kind === 'overwrite'
                            ? `Переложить «${ribbonName}» на § ${activeReadingParagraphNum}?`
                            : slotPending.kind === 'delete'
                              ? `Убрать «${ribbonName}» (§ ${slot.paragraphNumber})?`
                              : `Текущий прогресс (§ ${stateAtRisk?.currentParagraph?.number ?? 1}) заменит автозакладку. Открыть § ${slot.paragraphNumber}?`}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={handleConfirmSlotAction}
                            data-testid={`bookmark-slot-${slotIndex}-confirm-yes`}
                            className="min-h-10 px-3 py-1 bg-[#EAEAEA] border-2 border-[#000000] text-[#000000] font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap"
                          >
                            {slotPending.kind === 'delete'
                              ? 'Убрать'
                              : slotPending.kind === 'overwrite'
                                ? 'Да, переложить'
                                : 'Открыть'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingSlotConfirm(null)}
                            data-testid={`bookmark-slot-${slotIndex}-confirm-cancel`}
                            className="min-h-10 px-2.5 py-1 border border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-[11px] uppercase tracking-wider cursor-pointer whitespace-nowrap"
                          >
                            Отмена
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-[#000000]">
                        <button
                          type="button"
                          onClick={() => handleRequestOpenSlot(slotIndex)}
                          data-testid={`open-bookmark-slot-${slotIndex}`}
                          className="flex-1 min-h-11 px-3 py-1.5 bg-[#EAEAEA] border-2 border-[#000000] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer text-center whitespace-nowrap"
                        >
                          Открыть · § {slot.paragraphNumber}
                        </button>

                        {isReadingMode && (
                          <button
                            type="button"
                            onClick={() =>
                              setPendingSlotConfirm({
                                kind: 'overwrite',
                                slotIndex,
                              })
                            }
                            data-testid={`overwrite-bookmark-slot-${slotIndex}`}
                            className="flex-1 min-h-11 px-2.5 py-1.5 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider cursor-pointer text-center whitespace-nowrap"
                          >
                            Переложить (§ {activeReadingParagraphNum})
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            setPendingSlotConfirm({ kind: 'delete', slotIndex })
                          }
                          data-testid={`delete-bookmark-slot-${slotIndex}`}
                          className="min-h-11 px-2.5 py-1.5 border border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-[11px] uppercase tracking-wider underline cursor-pointer text-center whitespace-nowrap ml-auto"
                        >
                          Убрать
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="flex items-center gap-2">
                      <RibbonLiasseIcon filled={false} />
                      <div className="font-[var(--font-display)] text-xs uppercase tracking-wider font-bold text-[#000000]">
                        {ribbonName}{' '}
                        <span className="text-[#404040] font-normal normal-case italic">
                          · Чистая лента
                        </span>
                      </div>
                    </div>

                    {isReadingMode ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="text"
                          aria-label={`Заметка на полях для ${ribbonName}`}
                          value={slotTitles[slotIndex] ?? ''}
                          onChange={(e) =>
                            setSlotTitles((prev) => ({
                              ...prev,
                              [slotIndex]: e.target.value,
                            }))
                          }
                          placeholder="Заметка на полях (напр.: перед вратами)"
                          className="flex-1 min-w-[140px] min-h-11 px-2.5 py-1.5 bg-[#FFFFFF] border-2 border-[#000000] text-xs text-[#000000]"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveToSlot(slotIndex)}
                          data-testid={`save-bookmark-slot-${slotIndex}`}
                          className="min-h-11 px-3 py-1.5 bg-[#EAEAEA] border-2 border-[#000000] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Вложить (§ {activeReadingParagraphNum})
                        </button>
                      </div>
                    ) : (
                      <p className="text-xs italic text-[#404040] leading-snug">
                        Чтобы вложить ленту, откройте нужный параграф в книге.
                      </p>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </section>

        {/* Подвал экспорта и импорта архивного свитка .json */}
        <footer className="pt-2 border-t-2 border-[#000000] flex flex-col gap-2">
          <div className="text-[11px] text-[#404040]">
            Архивный свиток <code>(.json)</code>:
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {canExportScroll && (
              <button
                type="button"
                onClick={handleDownloadJson}
                data-testid="export-scroll-json-button"
                className="flex-1 min-h-11 px-2.5 py-1.5 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap text-center"
              >
                Записать свиток (.json)
              </button>
            )}

            <label className="flex-1 min-h-11 px-2.5 py-1.5 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider cursor-pointer inline-flex items-center justify-center whitespace-nowrap text-center">
              <span>Прочесть свиток (.json)</span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportFileChange}
                className="sr-only"
              />
            </label>
          </div>
        </footer>
      </div>
    </div>
  );
}
