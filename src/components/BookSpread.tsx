/**
 * Эксклюзивный одноколоночный портретный книжный экран для ONYX BOOX Darwin X
 * (6" E Ink Carta 1300, 1072×1448 / CSS ~536×724, SNOW Field, Задачи T081, T083).
 * - Липкая верхняя панель статов (§ N, Акт, Sword/Heart/Clover/Coins, индикатор шрифта Аа и кнопка ГЕРОЙ).
 * - Полноэкранный мгновенный «Лист приключенца» (0ms) поверх экрана с кнопкой [×] и закрытием по нижней кнопке Back.
 * - Отсутствие двухколоночного десктопного разворота и переключателей звука.
 */

import { Clover, Coins, Heart, Sword } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { GameState, ParagraphChoice } from '../types/game';
import {
  EINK_HARDWARE_HINT_TEXT,
  type EinkFontSize,
} from '../utils/einkHardwareKeys';
import { deriveBookTitleFromTheme, resolveStoryAct } from '../utils/gameEngine';
import { AdventurerSheet } from './AdventurerSheet';
import { CombatSheet } from './CombatSheet';
import { ParagraphView, PendingStatCheckState } from './ParagraphView';

export interface BookSpreadProps {
  readonly gameState: GameState;
  readonly isLoadingNextParagraph: boolean;
  readonly isGeneratingIllustration?: boolean;
  readonly generationError: string | null;
  readonly requiresKeyReselection: boolean;
  readonly pendingStatCheck: PendingStatCheckState | null;
  readonly hasApiKey: boolean;
  readonly fontSizePx: EinkFontSize;
  readonly isAdventurerSheetOpen: boolean;
  readonly onOpenAdventurerSheet: () => void;
  readonly onCloseAdventurerSheet: () => void;
  readonly onCycleFontSize: () => void;
  readonly onChangeFontSize: (nextSize: EinkFontSize) => void;
  readonly onSelectChoice: (choice: ParagraphChoice) => void;
  readonly onConfirmPendingStatCheck: () => void;
  readonly onStartCombat: () => void;
  readonly onResolveCombatRound: () => void;
  readonly onTestLuckInCombat: () => void;
  readonly onUseCombatScroll?: (scrollName: string) => void;
  readonly onProceedAfterCombatVictory: (targetParagraph: number) => void;
  readonly onConsumeProvision: () => void;
  readonly onRetryGeneration: () => void;
  readonly onUseOfflineFallbackParagraph: () => void;
  readonly onOpenBookmarks: () => void;
  readonly onChangeApiKey: () => void;
  readonly onReturnToTitle: () => void;
}

export function BookSpread({
  gameState,
  isLoadingNextParagraph,
  isGeneratingIllustration = false,
  generationError,
  requiresKeyReselection,
  pendingStatCheck,
  hasApiKey,
  fontSizePx,
  isAdventurerSheetOpen,
  onOpenAdventurerSheet,
  onCloseAdventurerSheet,
  onCycleFontSize,
  onChangeFontSize,
  onSelectChoice,
  onConfirmPendingStatCheck,
  onStartCombat,
  onResolveCombatRound,
  onTestLuckInCombat,
  onUseCombatScroll,
  onProceedAfterCombatVictory,
  onConsumeProvision,
  onRetryGeneration,
  onUseOfflineFallbackParagraph,
  onOpenBookmarks,
  onChangeApiKey,
  onReturnToTitle,
}: BookSpreadProps) {
  const {
    phase,
    questPassport,
    hero,
    inventory,
    currentParagraph,
    history,
    combat,
    diceLog,
  } = gameState;

  const currentParagraphNum = currentParagraph?.number ?? 1;
  const visitedCount = history.length + (currentParagraph ? 1 : 0);
  const currentActInfo = resolveStoryAct(visitedCount);
  const isVictoryEnding = currentParagraph?.isEnding === 'victory';
  const isDefeatEnding =
    phase === 'gameover' ||
    hero.stamina.current <= 0 ||
    currentParagraph?.isEnding === 'defeat';
  const isLowStamina = hero.stamina.current <= 6;
  const bookContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    if (typeof document !== 'undefined') {
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
      document
        .querySelectorAll<HTMLElement>('[data-eink-hardware-focused="true"]')
        .forEach((el) => el.removeAttribute('data-eink-hardware-focused'));
    }
    if (bookContainerRef.current) {
      bookContainerRef.current.scrollTop = 0;
    }
  }, [currentParagraph?.number, history.length, phase, Boolean(combat), combat?.status]);

  return (
    <div
      ref={bookContainerRef}
      className="min-h-[100dvh] w-full bg-[#FFFFFF] text-[#000000] flex flex-col"
    >
      {/* Единый портретный контейнер под 6" ONYX BOOX Darwin X (536px) */}
      <div className="w-full max-w-[536px] mx-auto min-h-[100dvh] bg-[#FFFFFF] flex flex-col justify-between">
        {/* Компактная липкая верхняя панель статов и управления */}
        <header
          data-testid="mobile-sticky-hud"
          className="sticky top-0 z-30 bg-[#FFFFFF] border-b-2 border-[#000000] shrink-0"
        >
          {/* Строка 1: § N, Акт, монохромные иконки Sword/Heart/Clover/Coins, индикатор Аа и кнопка ГЕРОЙ */}
          <div className="px-2 py-1.5 flex items-center justify-between gap-1.5">
            {/* Параграф и Акт */}
            <div className="flex items-center gap-1 shrink-0 pr-1.5 border-r border-[#D9D9D9]">
              <span
                className="font-[var(--font-display)] text-sm font-bold text-[#000000] whitespace-nowrap"
                data-testid="mobile-hud-paragraph"
              >
                § {currentParagraphNum}
              </span>
              <span
                className="font-[var(--font-display)] text-[11px] uppercase tracking-wide text-[#404040] font-bold whitespace-nowrap"
                data-testid="mobile-hud-act"
              >
                Акт {currentActInfo.roman}
              </span>
            </div>

            {/* Монохромные чёрно-белые статы */}
            <div className="flex items-center justify-around flex-1 min-w-0 gap-1.5 font-mono text-xs font-bold tabular-nums text-[#000000]">
              <span
                title={`Мастерство: ${hero.skill.current}`}
                aria-label={`Мастерство: ${hero.skill.current}`}
                data-testid="mobile-hud-skill"
                className="inline-flex items-center gap-0.5 whitespace-nowrap"
              >
                <Sword className="w-3.5 h-3.5 stroke-[2.2] shrink-0" aria-hidden="true" />
                <span>{hero.skill.current}</span>
              </span>

              <span
                title={`Выносливость: ${hero.stamina.current} из ${hero.stamina.max}`}
                aria-label={`Выносливость: ${hero.stamina.current} из ${hero.stamina.max}`}
                data-testid="mobile-hud-stamina"
                className={`inline-flex items-center gap-0.5 whitespace-nowrap ${
                  isLowStamina ? 'underline decoration-2' : ''
                }`}
              >
                <Heart className="w-3.5 h-3.5 stroke-[2.2] shrink-0" aria-hidden="true" />
                <span>
                  {hero.stamina.current}/{hero.stamina.max}
                </span>
              </span>

              <span
                title={`Удача: ${hero.luck.current}`}
                aria-label={`Удача: ${hero.luck.current}`}
                data-testid="mobile-hud-luck"
                className="inline-flex items-center gap-0.5 whitespace-nowrap"
              >
                <Clover className="w-3.5 h-3.5 stroke-[2.2] shrink-0" aria-hidden="true" />
                <span>{hero.luck.current}</span>
              </span>

              <span
                title={`Золото: ${hero.gold}`}
                aria-label={`Золото: ${hero.gold}`}
                data-testid="mobile-hud-gold"
                className="inline-flex items-center gap-0.5 whitespace-nowrap"
              >
                <Coins className="w-3.5 h-3.5 stroke-[2.2] shrink-0" aria-hidden="true" />
                <span>{hero.gold}</span>
              </span>
            </div>

            {/* Индикатор размера шрифта Аа + кнопка ГЕРОЙ */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onCycleFontSize}
                data-testid="eink-font-size-button"
                aria-label={`Размер шрифта ${fontSizePx} пикселей. Нажмите для переключения`}
                title={`Размер шрифта: ${fontSizePx}px`}
                className="min-h-9 px-2 py-1 border-2 border-[#000000] bg-[#F2F2F2] text-[#000000] font-[var(--font-serif)] text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                Аа <span className="font-mono text-[10px]">{fontSizePx}</span>
              </button>

              <button
                type="button"
                onClick={
                  isAdventurerSheetOpen
                    ? onCloseAdventurerSheet
                    : onOpenAdventurerSheet
                }
                aria-expanded={isAdventurerSheetOpen}
                data-testid="mobile-stats-bar-trigger"
                className={`min-h-9 px-2.5 py-1 border-2 border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap ${
                  isAdventurerSheetOpen
                    ? 'bg-[#EAEAEA] text-[#000000] underline decoration-2'
                    : 'bg-[#FFFFFF] text-[#000000]'
                }`}
              >
                ГЕРОЙ
              </button>
            </div>
          </div>

          {/* Строка 2: компактные книжные команды без звука */}
          <div className="px-2 py-1 bg-[#F2F2F2] border-t border-[#D9D9D9] grid grid-cols-3 gap-1.5 text-[11px] font-[var(--font-display)] font-bold uppercase tracking-wider">
            <button
              type="button"
              onClick={onOpenBookmarks}
              data-testid="bookmarks-button"
              className="min-h-8 px-2 py-1 border border-[#000000] bg-[#FFFFFF] text-[#000000] cursor-pointer whitespace-nowrap text-center"
            >
              Закладки
            </button>
            <button
              type="button"
              onClick={onChangeApiKey}
              data-testid="api-key-status-badge"
              className={`min-h-8 px-2 py-1 border border-[#000000] cursor-pointer whitespace-nowrap text-center truncate ${
                hasApiKey && !requiresKeyReselection
                  ? 'bg-[#FFFFFF] text-[#000000]'
                  : 'bg-[#EAEAEA] text-[#000000]'
              }`}
            >
              {hasApiKey && !requiresKeyReselection ? 'Печать: ВКЛ' : 'Подключить ключ'}
            </button>
            <button
              type="button"
              onClick={onReturnToTitle}
              className="min-h-8 px-2 py-1 border border-[#000000] bg-[#FFFFFF] text-[#404040] cursor-pointer whitespace-nowrap text-center"
            >
              Титул
            </button>
          </div>
        </header>

        {/* Мгновенный полноэкранный «Лист приключенца» (0ms, без анимации шторки) */}
        {isAdventurerSheetOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Лист приключенца"
            data-testid="mobile-adventurer-bottom-sheet"
            className="fixed inset-0 z-50 bg-[#FFFFFF] text-[#000000] flex flex-col items-center overflow-hidden"
          >
            <div className="w-full max-w-[536px] h-full flex flex-col bg-[#FFFFFF]">
              <div className="px-3 py-2 border-b-2 border-[#000000] bg-[#F2F2F2] flex items-center justify-between gap-2 shrink-0">
                <span className="font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-[#000000]">
                  Лист приключенца · § {currentParagraphNum} · Акт {currentActInfo.roman}
                </span>
                <button
                  type="button"
                  onClick={onCloseAdventurerSheet}
                  data-testid="close-mobile-adventurer-sheet"
                  aria-label="Закрыть Лист приключенца"
                  className="min-h-11 min-w-11 px-3 py-1 bg-[#EAEAEA] text-[#000000] border-2 border-[#000000] font-mono text-sm font-bold cursor-pointer shrink-0 flex items-center justify-center"
                >
                  [×]
                </button>
              </div>

              <div
                data-eink-scrollable-modal="true"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2.5"
              >
                <AdventurerSheet
                  hero={hero}
                  inventory={inventory}
                  diceLog={diceLog}
                  phase={phase}
                  isCombatOngoing={combat?.status === 'ongoing'}
                  onConsumeProvision={onConsumeProvision}
                  bookTitle={deriveBookTitleFromTheme(questPassport.title)}
                />
              </div>

              <div className="px-3 py-2 border-t border-[#D9D9D9] bg-[#F2F2F2] text-[11px] text-[#404040] text-center shrink-0">
                {EINK_HARDWARE_HINT_TEXT}
              </div>
            </div>
          </div>
        )}

        {/* Основная одноколоночная книжная полоса */}
        <main className="flex-1 w-full bg-[#FFFFFF]">
          {phase === 'combat' && combat ? (
            <div className="p-2.5 space-y-3">
              {currentParagraph && (
                <div className="pb-1.5 border-b border-[#D9D9D9] flex items-baseline justify-between gap-2">
                  <span className="font-[var(--font-display)] text-base font-bold tracking-widest text-[#000000] shrink-0">
                    — § {currentParagraph.number} —
                  </span>
                  <p className="text-xs italic text-[#404040] truncate">
                    {currentParagraph.content[currentParagraph.content.length - 1]}
                  </p>
                </div>
              )}

              <CombatSheet
                hero={hero}
                combat={combat}
                inventory={inventory}
                isLoadingNextParagraph={isLoadingNextParagraph}
                onResolveRound={onResolveCombatRound}
                onTestLuckInCombat={onTestLuckInCombat}
                onUseCombatScroll={onUseCombatScroll}
                onProceedAfterVictory={onProceedAfterCombatVictory}
                onRestartAfterDefeat={onReturnToTitle}
                onOpenBookmarks={onOpenBookmarks}
              />

              {generationError && (
                <div
                  role="alert"
                  className="bg-[#F2F2F2] border-2 border-[#000000] p-3 flex flex-col gap-2"
                >
                  <p className="text-xs text-[#000000]">{generationError}</p>
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={onRetryGeneration}
                      className="w-full min-h-11 px-3 py-2 bg-[#EAEAEA] text-[#000000] border-4 border-double border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer"
                    >
                      ► Перепечатать страницу
                    </button>
                    <button
                      type="button"
                      onClick={onUseOfflineFallbackParagraph}
                      className="w-full min-h-11 px-3 py-2 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer"
                    >
                      Резервный оттиск
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : isDefeatEnding ? (
            <div className="p-4 space-y-4 text-center" data-testid="gameover-screen">
              <div className="font-[var(--font-display)] text-xs uppercase tracking-widest text-[#404040] font-bold">
                Печальный эпилог · Страница § {currentParagraphNum}
              </div>
              <h2 className="font-[var(--font-display)] text-2xl font-bold uppercase text-[#000000]">
                Ваша песнь оборвалась в темноте
              </h2>
              <p className="text-base text-[#000000] leading-relaxed">
                Выносливость вашего героя иссякла. Тьма подземелий сомкнулась над вами,
                но летопись ваших деяний сохранена на полях книги.
              </p>

              {history.length > 0 && (
                <div className="bg-[#F2F2F2] border-2 border-[#000000] p-3 text-left">
                  <div className="font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-[#404040] mb-1.5">
                    Летопись вашего похода ({history.length} парагр.):
                  </div>
                  <ol className="space-y-1 font-mono text-xs text-[#000000] list-decimal pl-4">
                    {history.map((item, idx) => (
                      <li key={`${item.number}-${idx}`}>
                        <strong>§ {item.number}:</strong> {item.choiceMade}
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              <div className="flex flex-col gap-2 pt-2">
                <button
                  type="button"
                  onClick={onOpenBookmarks}
                  className="w-full min-h-12 px-4 py-2 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer"
                >
                  Загрузить закладку
                </button>
                <button
                  type="button"
                  onClick={onReturnToTitle}
                  className="w-full h-[54px] px-4 bg-[#EAEAEA] text-[#000000] border-4 border-double border-[#000000] font-[var(--font-display)] text-sm font-bold uppercase tracking-widest cursor-pointer"
                >
                  ► Начать новое приключение
                </button>
              </div>
            </div>
          ) : currentParagraph ? (
            <div className="flex flex-col gap-3">
              <ParagraphView
                paragraph={currentParagraph}
                gameState={gameState}
                isLoadingNextParagraph={isLoadingNextParagraph}
                isGeneratingIllustration={isGeneratingIllustration}
                generationError={generationError}
                requiresKeyReselection={requiresKeyReselection}
                pendingStatCheck={pendingStatCheck}
                fontSizePx={fontSizePx}
                onChangeFontSize={onChangeFontSize}
                onSelectChoice={onSelectChoice}
                onConfirmPendingStatCheck={onConfirmPendingStatCheck}
                onStartCombat={currentParagraph.enemy ? onStartCombat : undefined}
                onRetryGeneration={onRetryGeneration}
                onRequestKeySelection={onChangeApiKey}
                onRestartBook={onReturnToTitle}
                onOpenBookmarks={onOpenBookmarks}
              />

              {generationError && (
                <div className="px-[24px]">
                  <button
                    type="button"
                    onClick={onUseOfflineFallbackParagraph}
                    className="w-full min-h-12 px-3.5 py-2 border-2 border-[#000000] bg-[#F2F2F2] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer"
                  >
                    Открыть резервный печатный оттиск страницы
                  </button>
                </div>
              )}

              {isVictoryEnding && history.length > 0 && (
                <div className="mx-[24px] bg-[#F2F2F2] border-2 border-[#000000] p-3 text-left">
                  <div className="font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-[#000000] mb-1">
                    Летопись победного похода ({history.length + 1} парагр.):
                  </div>
                  <ol className="space-y-0.5 font-mono text-xs text-[#000000] list-decimal pl-4">
                    {history.map((item, idx) => (
                      <li key={`${item.number}-${idx}`}>
                        <strong>§ {item.number}:</strong> {item.choiceMade}
                      </li>
                    ))}
                    <li>
                      <strong>§ {currentParagraph.number}:</strong> Победное завершение
                      приключения!
                    </li>
                  </ol>
                </div>
              )}
            </div>
          ) : null}
        </main>

        {/* Подвал с подсказкой по аппаратным кнопкам и сенсорным краям экрана */}
        <footer
          data-testid="eink-hardware-hint"
          className="mt-4 px-3 py-2 border-t-2 border-[#000000] bg-[#F2F2F2] text-center space-y-0.5 shrink-0"
        >
          <p className="text-[11px] font-medium text-[#000000]">
            {EINK_HARDWARE_HINT_TEXT}
          </p>
          <p className="text-[10px] text-[#404040] font-mono">
            «{deriveBookTitleFromTheme(questPassport.title)}» · Акт {currentActInfo.roman}: {currentActInfo.title}
          </p>
        </footer>
      </div>
    </div>
  );
}
