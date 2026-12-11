/**
 * Модальное окно осмотра книги от первого лица «Книга в руках» (Задачи T178, T181).
 * Оформлено для E-Ink: непрозрачный #FFFFFF фон, чёткие двойные рамки #000000,
 * монохромные гравюры и закрытие по Escape / аппаратной кнопке Back.
 */

import { useEffect, useState } from 'react';
import type { QuestPassport } from '../types/game';
import { isEinkBackKey } from '../utils/einkHardwareKeys';
import { deriveBookTitleFromTheme } from '../utils/gameEngine';
import {
  CUSTOM_BOOK_HANDS_IMAGE_PATH,
  CUSTOM_DEFAULT_COVER_IMAGE_PATH,
  resolveBookInHandsImagePath,
} from './PresetBookCoverArt';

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
  const [sceneLoadFailed, setSceneLoadFailed] = useState<boolean>(false);

  const handsScenePath = quest
    ? resolveBookInHandsImagePath(quest.id, quest)
    : CUSTOM_BOOK_HANDS_IMAGE_PATH;

  useEffect(() => {
    setSceneLoadFailed(false);
  }, [handsScenePath]);

  useEffect(() => {
    if (!quest) return;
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
  }, [quest, onClose]);

  if (!quest) {
    return null;
  }

  const isCustomBook = handsScenePath === CUSTOM_BOOK_HANDS_IMAGE_PATH;
  const customOverlayCoverUrl = quest.coverImageUrl || CUSTOM_DEFAULT_COVER_IMAGE_PATH;
  const displayTitle = deriveBookTitleFromTheme(quest.title);
  const showSeparatePremise =
    quest.premise.trim().toLowerCase() !== displayTitle.trim().toLowerCase();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="book-in-hands-title"
      data-testid="book-in-hands-modal"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-[#FFFFFF] flex items-center justify-center p-2.5 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[512px] max-h-[94dvh] flex flex-col border-4 border-double border-[#000000] bg-[#FFFFFF] p-3 overflow-hidden"
      >
        {/* Верхняя строка окна с заголовком и кнопкой [×] */}
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#000000] shrink-0">
          <div className="min-w-0">
            <span className="font-[var(--font-display)] text-[10px] sm:text-[11px] uppercase tracking-[0.08em] text-[#000000] font-bold block leading-snug">
              ✦ Вы нашли старый том в таверне ✦
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            data-testid="close-book-inspect-modal"
            aria-label="Закрыть окно осмотра книги"
            className="min-h-11 min-w-11 px-3 py-1 bg-[#FFFFFF] border-2 border-[#000000] text-[#000000] font-mono text-sm font-bold cursor-pointer shrink-0 flex items-center justify-center"
          >
            [×]
          </button>
        </div>

        {/* Центральная часть со сценой осмотра */}
        <div className="my-2.5 flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-2.5">
          <div className="relative w-full aspect-[1200/896] border-2 border-[#000000] bg-[#FFFFFF] overflow-hidden">
            {!sceneLoadFailed ? (
              <img
                src={handsScenePath}
                alt={`Книга «${displayTitle}» в руках путешественника`}
                referrerPolicy="no-referrer"
                onError={() => setSceneLoadFailed(true)}
                data-testid="book-in-hands-scene-image"
                className="w-full h-full object-cover object-center block select-none grayscale brightness-[1.24] contrast-[1.02]"
              />
            ) : (
              <div className="w-full h-full bg-[#F2F2F2] flex items-center justify-center p-4 text-center text-xs text-[#404040]">
                Издание «{displayTitle}»
              </div>
            )}

            {isCustomBook && customOverlayCoverUrl && (
              <div className="pointer-events-none absolute left-[51.3%] top-[17.0%] -translate-x-1/2 w-[27%] aspect-[3/4] border-2 border-[#000000] bg-[#FFFFFF] p-[2px]">
                <img
                  src={customOverlayCoverUrl}
                  alt={`Миниатюра обложки «${displayTitle}»`}
                  data-testid="custom-book-overlay-thumbnail"
                  className={`w-full h-full object-contain object-center block ${
                    customOverlayCoverUrl.startsWith('data:image/')
                      ? 'grayscale'
                      : 'grayscale brightness-[1.24] contrast-[1.02]'
                  }`}
                />
              </div>
            )}
          </div>

          {/* Типографская карточка названия и завязки */}
          <div className="bg-[#F2F2F2] border-2 border-[#000000] p-2.5 text-center space-y-1">
            <div className="font-[var(--font-display)] text-[10px] uppercase tracking-[0.16em] text-[#404040] font-bold">
              ❖ Интерактивное приключение ❖
            </div>
            <h2
              id="book-in-hands-title"
              data-testid="book-in-hands-short-title"
              className="font-[var(--font-display)] text-base font-bold uppercase tracking-wide text-[#000000] leading-tight"
            >
              «{displayTitle}»
            </h2>
            {showSeparatePremise && (
              <p
                data-testid="book-in-hands-premise"
                className="text-xs italic text-[#000000] leading-snug"
              >
                {quest.premise}
              </p>
            )}
            <div className="pt-1 border-t border-[#D9D9D9] font-[var(--font-display)] text-[10px] uppercase tracking-wider text-[#404040]">
              Издательство «Таверна Грифон», 1993
            </div>
          </div>
        </div>

        {/* Нижняя панель с двумя крупными кнопками */}
        <div className="pt-2.5 border-t border-[#000000] flex flex-col gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onSelectBook(quest)}
            data-testid="inspect-select-book-button"
            className="w-full px-4 py-2.5 min-h-12 bg-[#FFFFFF] border-2 border-[#000000] text-[#000000] font-[var(--font-display)] text-sm uppercase tracking-wider cursor-pointer text-center"
          >
            Выбрать эту книгу
          </button>

          <button
            type="button"
            disabled={isGeneratingFirstPage}
            onClick={() => onStartBookImmediately(quest)}
            data-testid="inspect-start-book-button"
            className="w-full px-4 py-2.5 min-h-12 bg-[#EAEAEA] border-4 border-double border-[#000000] text-[#000000] font-[var(--font-display)] text-sm font-bold uppercase tracking-wider disabled:opacity-60 cursor-pointer text-center"
          >
            {isGeneratingFirstPage
              ? 'Набирается гранка § 1...'
              : '► Открыть книгу → § 1'}
          </button>
        </div>
      </div>
    </div>
  );
}
