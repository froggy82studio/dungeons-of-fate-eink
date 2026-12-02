/**
 * Модальное окно осмотра книги от первого лица «Книга в руках» для ONYX BOOX Darwin X
 * (6" E Ink Carta 1300, SNOW Field, Задачи T079, T081, T083).
 * Использует откалиброванную 4-ступенчатую шкалу серого (#FFFFFF / #F2F2F2 / #D9D9D9 / #404040 / #000000),
 * фильтр `grayscale contrast-[1.35] brightness-[1.04]` и закрытие нижней кнопкой Back (`popstate`).
 */

import type { QuestPassport } from '../types/game';
import { EINK_HARDWARE_HINT_TEXT } from '../utils/einkHardwareKeys';
import { deriveBookTitleFromTheme } from '../utils/gameEngine';
import { PresetBookCoverArt } from './PresetBookCoverArt';

export interface BookInHandsModalProps {
  readonly quest: QuestPassport | null;
  readonly isGeneratingFirstPage?: boolean;
  readonly onClose: () => void;
  readonly onSelectBook: (quest: QuestPassport) => void;
  readonly onStartBookImmediately: (quest: QuestPassport) => void;
}

export function BookInHandsModal({
  quest,
  isGeneratingFirstPage = false,
  onClose,
  onSelectBook,
  onStartBookImmediately,
}: BookInHandsModalProps) {
  if (!quest) {
    return null;
  }

  const displayTitle = deriveBookTitleFromTheme(quest.title);
  const showSeparatePremise =
    quest.premise.trim().toLowerCase() !== displayTitle.trim().toLowerCase();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="book-in-hands-title"
      data-testid="book-in-hands-modal"
      className="fixed inset-0 z-50 bg-[#FFFFFF] text-[#000000] flex flex-col items-center justify-center p-2"
    >
      <div className="relative w-full max-w-[536px] max-h-[96dvh] flex flex-col border-4 border-double border-[#000000] bg-[#FFFFFF] text-[#000000] p-3 overflow-hidden">
        {/* Верхняя строка окна с заголовком и лёгкой кнопкой [×] */}
        <div className="flex items-center justify-between gap-2 pb-2 border-b-2 border-[#000000] shrink-0">
          <span className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#000000] font-bold truncate">
            Осмотр книги · Carta 1300
          </span>
          <button
            type="button"
            onClick={onClose}
            data-testid="close-book-inspect-modal"
            aria-label="Закрыть окно осмотра книги"
            className="min-h-11 min-w-11 px-3 py-1 bg-[#EAEAEA] border-2 border-[#000000] text-[#000000] font-mono text-sm font-bold cursor-pointer shrink-0 flex items-center justify-center"
          >
            [×]
          </button>
        </div>

        {/* Центральная часть: высококонтрастная ч/б гравюра обложки на чисто белом фоне #FFFFFF */}
        <div
          data-eink-scrollable-modal="true"
          className="my-2.5 flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-2.5 bg-[#FFFFFF]"
        >
          <div
            data-testid="book-in-hands-scene-image"
            className="w-full max-w-[232px] mx-auto aspect-[3/4] border-4 border-double border-[#000000] bg-[#FFFFFF] p-1"
          >
            <PresetBookCoverArt
              questId={quest.id}
              title={displayTitle}
              coverImageUrl={quest.coverImageUrl}
              className="w-full h-full"
            />
          </div>

          {/* Чёткая типографская карточка аннотации на чистом светлом листе */}
          <div className="bg-[#FFFFFF] border-2 border-[#000000] p-2.5 text-center">
            <div className="font-[var(--font-display)] text-[10px] uppercase tracking-wider text-[#404040] font-bold">
              Библиотека приключений и фантастики · Книга-Игра
            </div>
            <h2
              id="book-in-hands-title"
              data-testid="book-in-hands-short-title"
              className="mt-1 font-[var(--font-display)] text-lg font-bold uppercase tracking-wide text-[#000000] leading-tight"
            >
              «{displayTitle}»
            </h2>
            {showSeparatePremise && (
              <p
                data-testid="book-in-hands-premise"
                className="mt-1 text-sm italic text-[#000000] leading-snug"
              >
                {quest.premise}
              </p>
            )}
          </div>
        </div>

        {/* Нижняя панель с лёгкими типографскими кнопками */}
        <div className="pt-2 border-t-2 border-[#000000] flex flex-col gap-2 shrink-0">
          <button
            type="button"
            disabled={isGeneratingFirstPage}
            onClick={() => onStartBookImmediately(quest)}
            data-testid="inspect-start-book-button"
            className="w-full h-[54px] px-4 bg-[#EAEAEA] border-4 border-double border-[#000000] text-[#000000] font-[var(--font-display)] text-sm font-bold uppercase tracking-widest disabled:bg-[#F2F2F2] disabled:text-[#404040] disabled:border-[#D9D9D9] cursor-pointer whitespace-nowrap"
          >
            {isGeneratingFirstPage
              ? 'Набирается гранка § 1...'
              : '► Открыть первую страницу → § 1'}
          </button>

          <button
            type="button"
            onClick={() => onSelectBook(quest)}
            data-testid="inspect-select-book-button"
            className="w-full min-h-11 px-4 py-2 bg-[#FFFFFF] border-2 border-[#000000] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap"
          >
            Выбрать эту книгу
          </button>

          <p className="text-[11px] text-[#404040] text-center leading-tight">
            {EINK_HARDWARE_HINT_TEXT}
          </p>
        </div>
      </div>
    </div>
  );
}
