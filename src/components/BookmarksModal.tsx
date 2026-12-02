/**
 * Полноэкранное модальное окно «Книжные закладки» для ONYX BOOX Darwin X
 * (6" E Ink Carta 1300, SNOW Field, Задачи T018, T081, T083).
 * Без полупрозрачного фона, без градиентов и без анимаций (0ms).
 */

import { Clover, Heart, Sword } from 'lucide-react';
import { ChangeEvent, useRef, useState } from 'react';
import type { BookmarkSlot, BookmarkSlotIndex, GameState } from '../types/game';
import { EINK_HARDWARE_HINT_TEXT } from '../utils/einkHardwareKeys';
import {
  deriveBookTitleFromTheme,
  exportSaveToJson,
  parseImportedSaveJson,
} from '../utils/gameEngine';

export interface BookmarksModalProps {
  readonly isOpen: boolean;
  readonly currentState: GameState;
  readonly canSaveCurrentGame: boolean;
  readonly bookmarks: ReadonlyArray<BookmarkSlot | null>;
  readonly onClose: () => void;
  readonly onSaveSlot: (slotIndex: BookmarkSlotIndex, title: string) => void;
  readonly onLoadSlot: (slotIndex: BookmarkSlotIndex) => void;
  readonly onDeleteSlot: (slotIndex: BookmarkSlotIndex) => void;
  readonly onImportState: (state: GameState) => void;
}

const SLOT_ROMAN_LABELS: readonly [string, string, string] = [
  'Закладка I',
  'Закладка II',
  'Закладка III',
];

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

export function BookmarksModal({
  isOpen,
  currentState,
  canSaveCurrentGame,
  bookmarks,
  onClose,
  onSaveSlot,
  onLoadSlot,
  onDeleteSlot,
  onImportState,
}: BookmarksModalProps) {
  const [slotTitles, setSlotTitles] = useState<Record<number, string>>({
    0: '',
    1: '',
    2: '',
  });
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) {
    return null;
  }

  const currentParagraphNum = currentState.currentParagraph?.number ?? 1;

  const handleSaveToSlot = (slotIndex: BookmarkSlotIndex) => {
    const bookShortTitle = deriveBookTitleFromTheme(
      currentState.questPassport.title,
    );
    const customTitle =
      slotTitles[slotIndex]?.trim() ||
      `${bookShortTitle} (§ ${currentParagraphNum})`;
    onSaveSlot(slotIndex, customTitle);
    setStatusMessage({
      type: 'success',
      text: `${SLOT_ROMAN_LABELS[slotIndex]} вложена на § ${currentParagraphNum}.`,
    });
  };

  const handleDownloadJson = () => {
    const jsonContent = exportSaveToJson(currentState);
    const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kniga-igra-p${currentParagraphNum}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setStatusMessage({
      type: 'success',
      text: `Файл kniga-igra-p${currentParagraphNum}.json выгружен.`,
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
        text: `Партия «${deriveBookTitleFromTheme(validatedState.questPassport.title)}» загружена.`,
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Не удалось прочитать файл сохранения.';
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

  const slotIndices: readonly BookmarkSlotIndex[] = [0, 1, 2];

  return (
    <div
      className="fixed inset-0 z-50 bg-[#FFFFFF] text-[#000000] flex flex-col items-center justify-start p-2 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bookmarks-modal-title"
      data-testid="bookmarks-modal"
    >
      <div className="w-full max-w-[536px] h-full flex flex-col border-4 border-double border-[#000000] bg-[#FFFFFF] overflow-hidden">
        {/* Закреплённая шапка окна закладок */}
        <header className="bg-[#FFFFFF] px-3 py-2.5 border-b-2 border-[#000000] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="font-[var(--font-display)] text-[11px] uppercase tracking-widest text-[#404040] font-bold">
              Хранилище прогресса
            </div>
            <h2
              id="bookmarks-modal-title"
              className="font-[var(--font-display)] text-xl font-bold uppercase tracking-wider text-[#000000] leading-tight"
            >
              Закладки летописи
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            data-testid="close-bookmarks-modal"
            aria-label="Закрыть окно закладок"
            className="min-h-11 min-w-11 px-3 py-1 border-2 border-[#000000] bg-[#EAEAEA] text-[#000000] font-mono text-sm font-bold cursor-pointer shrink-0 flex items-center justify-center"
          >
            [×]
          </button>
        </header>

        {/* Прокручиваемое содержимое слотов */}
        <div
          data-eink-scrollable-modal="true"
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 flex flex-col gap-3"
        >
          {statusMessage && (
            <div
              role="status"
              className="px-3 py-2 border-2 border-[#000000] bg-[#F2F2F2] text-xs font-bold text-[#000000]"
            >
              {statusMessage.text}
            </div>
          )}

          <section aria-label="Слоты закладок" className="flex flex-col gap-2.5">
            {slotIndices.map((slotIndex) => {
              const slot = bookmarks[slotIndex] ?? null;
              return (
                <div
                  key={slotIndex}
                  className="bg-[#F2F2F2] border-2 border-[#000000] p-2.5 flex flex-col gap-2"
                  data-testid={`bookmark-slot-${slotIndex}`}
                >
                  {slot ? (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-[#000000]">
                          {SLOT_ROMAN_LABELS[slotIndex]} • § {slot.paragraphNumber}
                          <span className="font-mono text-[11px] font-normal text-[#404040] ml-1.5">
                            ({formatSavedDate(slot.savedAt)})
                          </span>
                        </div>

                        <div
                          data-testid={`bookmark-slot-${slotIndex}-stats`}
                          className="inline-flex items-center gap-2 px-2 py-0.5 border border-[#000000] bg-[#FFFFFF] font-mono text-xs font-bold tabular-nums text-[#000000]"
                        >
                          <span
                            title="Мастерство"
                            aria-label={`Мастерство: ${slot.state.hero.skill.current}`}
                            className="inline-flex items-center gap-0.5"
                          >
                            <Sword className="w-3 h-3 stroke-[2.2] shrink-0" aria-hidden="true" />
                            <span>{slot.state.hero.skill.current}</span>
                          </span>
                          <span
                            title="Выносливость"
                            aria-label={`Выносливость: ${slot.state.hero.stamina.current} из ${slot.state.hero.stamina.max}`}
                            className="inline-flex items-center gap-0.5"
                          >
                            <Heart className="w-3 h-3 stroke-[2.2] shrink-0" aria-hidden="true" />
                            <span>
                              {slot.state.hero.stamina.current}/{slot.state.hero.stamina.max}
                            </span>
                          </span>
                          <span
                            title="Удача"
                            aria-label={`Удача: ${slot.state.hero.luck.current}`}
                            className="inline-flex items-center gap-0.5"
                          >
                            <Clover className="w-3 h-3 stroke-[2.2] shrink-0" aria-hidden="true" />
                            <span>{slot.state.hero.luck.current}</span>
                          </span>
                        </div>
                      </div>

                      <div className="text-sm font-bold text-[#000000] leading-snug break-words">
                        {slot.title}
                        <span className="font-normal text-[#404040] ml-1.5 text-xs">
                          · «{deriveBookTitleFromTheme(slot.questTitle)}»
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 pt-1.5 border-t border-[#D9D9D9]">
                        <button
                          type="button"
                          onClick={() => {
                            onLoadSlot(slotIndex);
                            onClose();
                          }}
                          className="flex-1 min-h-11 px-2 py-1.5 bg-[#EAEAEA] text-[#000000] border-4 border-double border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer text-center whitespace-nowrap"
                        >
                          ► Открыть
                        </button>

                        {canSaveCurrentGame && (
                          <button
                            type="button"
                            onClick={() => handleSaveToSlot(slotIndex)}
                            className="flex-1 min-h-11 px-2 py-1.5 bg-[#FFFFFF] text-[#000000] border-2 border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer text-center whitespace-nowrap"
                          >
                            Перезаписать
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            onDeleteSlot(slotIndex);
                            setStatusMessage({
                              type: 'success',
                              text: `${SLOT_ROMAN_LABELS[slotIndex]} удалена.`,
                            });
                          }}
                          className="min-h-11 px-3 py-1.5 border-2 border-[#404040] bg-[#FFFFFF] text-[#404040] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer text-center whitespace-nowrap shrink-0"
                        >
                          Удалить
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-[#000000]">
                        {SLOT_ROMAN_LABELS[slotIndex]}{' '}
                        <span className="text-[#404040] font-normal normal-case italic">
                          • Свободный слот
                        </span>
                      </div>

                      {canSaveCurrentGame && (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            aria-label={`Подпись для слота ${SLOT_ROMAN_LABELS[slotIndex]}`}
                            value={slotTitles[slotIndex] ?? ''}
                            onChange={(e) =>
                              setSlotTitles((prev) => ({
                                ...prev,
                                [slotIndex]: e.target.value,
                              }))
                            }
                            placeholder={`Подпись (§ ${currentParagraphNum})`}
                            className="flex-1 min-w-0 min-h-11 px-2.5 py-1.5 bg-[#FFFFFF] border-2 border-[#000000] text-sm text-[#000000] focus:outline-2 focus:outline-[#000000]"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveToSlot(slotIndex)}
                            className="min-h-11 px-3 py-1.5 bg-[#EAEAEA] text-[#000000] border-2 border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Вложить (§ {currentParagraphNum})
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </section>

          {/* Экспорт / импорт файла сохранения .json */}
          <section className="pt-2.5 border-t-2 border-[#000000] flex flex-col gap-2">
            <div className="text-xs text-[#404040]">
              Перенос партии через файл <code className="font-mono font-bold text-[#000000]">.json</code>:
            </div>

            <div className="grid grid-cols-2 gap-2">
              {canSaveCurrentGame && (
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="min-h-11 px-3 py-1.5 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap text-center"
                >
                  Скачать (.json)
                </button>
              )}

              <label className="min-h-11 px-3 py-1.5 bg-[#EAEAEA] text-[#000000] border-2 border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer inline-flex items-center justify-center whitespace-nowrap text-center">
                <span>Загрузить (.json)</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportFileChange}
                  className="sr-only"
                />
              </label>
            </div>
          </section>
        </div>

        <footer className="px-3 py-2 border-t border-[#D9D9D9] bg-[#F2F2F2] text-[11px] text-[#404040] text-center shrink-0">
          {EINK_HARDWARE_HINT_TEXT}
        </footer>
      </div>
    </div>
  );
}
