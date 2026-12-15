/**
 * Одноколоночный портретный книжный экран чтения для E-Ink ридеров (Задачи T179, T181).
 * Построен в единой полосе max-w-[680px] mx-auto bg-[#FFFFFF] с липким верхним HUD,
 * переключателем кегля «Аа», кнопками аппаратного листания, шторкой «Листа приключенца»
 * на непрозрачном фоне и мгновенным сбросом прокрутки вверх при переходе.
 */

import { Apple, Clover, Coins, Heart, Sword } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  GameState,
  ParagraphChoice,
  StoryParagraph,
} from '../types/game';
import {
  clearEinkHardwareFocus,
  isEinkBackKey,
  isEinkBackwardKey,
  isEinkEditableTarget,
  isEinkForwardKey,
  performEinkPageStep,
  popEinkModalHistoryState,
  pushEinkModalHistoryState,
  resetEinkScrollToTop,
} from '../utils/einkHardwareKeys';
import {
  buildCombatDefeatNecrologue,
  canUseLuckyReroll,
  deriveBookTitleFromTheme,
  resolveOutcomeEngraving,
  resolveOutcomeEngravingTheme,
  resolveStoryAct,
} from '../utils/gameEngine';
import { AdventurerSheet } from './AdventurerSheet';
import { CombatSheet } from './CombatSheet';
import { ParagraphView, PendingStatCheckState } from './ParagraphView';

export interface BookSpreadProps {
  readonly gameState: GameState;
  readonly totalWorldAnchors?: number;
  readonly bookmarksCount?: number;
  readonly isLoadingNextParagraph: boolean;
  readonly isGeneratingIllustration?: boolean;
  readonly generationError: string | null;
  readonly requiresKeyReselection: boolean;
  readonly pendingStatCheck: PendingStatCheckState | null;
  readonly hasApiKey: boolean;
  readonly fontSizePx: number;
  readonly hasOpenExternalModal?: boolean;
  readonly onCycleFontSize: () => void;
  readonly onStepFontSize: (delta: -1 | 1) => void;
  readonly onSelectChoice: (choice: ParagraphChoice) => void;
  readonly onConfirmPendingStatCheck: () => void;
  readonly onLuckyRerollCheck?: () => void;
  readonly onStartCombat: () => void;
  readonly onResolveCombatRound: () => void;
  readonly onTestLuckInCombat: () => void;
  readonly onUseCombatScroll?: (scrollName: string) => void;
  readonly onFleeCombat?: () => void;
  readonly onProceedAfterFlee?: (targetParagraph: number) => void;
  readonly onLuckyRerollCombat?: () => void;
  readonly onProceedAfterCombatVictory: (targetParagraph: number) => void;
  readonly onConsumeProvision: () => void;
  readonly onUseConsumableItem?: (itemName: string) => void;
  readonly onRetryGeneration: () => void;
  readonly onUseOfflineFallbackParagraph: () => void;
  readonly onOpenBookmarks: () => void;
  readonly onOpenChronicle: () => void;
  readonly onChangeApiKey: () => void;
  readonly onReturnToTitle: () => void;
}

export function BookSpread({
  gameState,
  totalWorldAnchors,
  bookmarksCount = 0,
  isLoadingNextParagraph,
  isGeneratingIllustration = false,
  generationError,
  requiresKeyReselection,
  pendingStatCheck,
  hasApiKey,
  fontSizePx,
  hasOpenExternalModal = false,
  onCycleFontSize,
  onStepFontSize,
  onSelectChoice,
  onConfirmPendingStatCheck,
  onLuckyRerollCheck,
  onStartCombat,
  onResolveCombatRound,
  onTestLuckInCombat,
  onUseCombatScroll,
  onFleeCombat,
  onProceedAfterFlee,
  onLuckyRerollCombat,
  onProceedAfterCombatVictory,
  onConsumeProvision,
  onUseConsumableItem,
  onRetryGeneration,
  onUseOfflineFallbackParagraph,
  onOpenBookmarks,
  onOpenChronicle,
  onChangeApiKey,
  onReturnToTitle,
}: BookSpreadProps) {
  const [isMobileSheetOpen, setIsMobileSheetOpen] = useState<boolean>(false);
  const sheetBackdropRef = useRef<HTMLDivElement | null>(null);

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
  const luckyRerollReady = canUseLuckyReroll(gameState);

  // Мгновенный сброс прокрутки вверх и снятие аппаратного фокуса при переходе или смене фазы боя
  useEffect(() => {
    resetEinkScrollToTop();
  }, [currentParagraphNum, phase, combat?.round, combat?.status]);

  // Регистрация шторки «Лист приключенца» в стеке Back / popstate
  useEffect(() => {
    if (!isMobileSheetOpen) return;
    pushEinkModalHistoryState('adventurer-sheet');

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEinkBackKey(event.key)) {
        event.preventDefault();
        setIsMobileSheetOpen(false);
        return;
      }
      if (isEinkEditableTarget(event.target)) return;
      if (isEinkForwardKey(event.key)) {
        event.preventDefault();
        performEinkPageStep('forward', {
          root: sheetBackdropRef.current,
          hasOpenModal: true,
        });
      } else if (isEinkBackwardKey(event.key)) {
        event.preventDefault();
        performEinkPageStep('backward', {
          root: sheetBackdropRef.current,
          hasOpenModal: true,
        });
      }
    };
    const handlePopState = () => {
      setIsMobileSheetOpen(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('popstate', handlePopState);
    return () => {
      popEinkModalHistoryState('adventurer-sheet');
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [isMobileSheetOpen]);

  // Аппаратное листание кнопками ридера (PageUp/PageDown/Arrow/Volume) и сброс фокуса при касании
  useEffect(() => {
    const anyModalOpen = isMobileSheetOpen || hasOpenExternalModal;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (anyModalOpen) return;
      if (isEinkEditableTarget(event.target)) return;

      if (isEinkForwardKey(event.key)) {
        event.preventDefault();
        performEinkPageStep('forward', { hasOpenModal: false });
      } else if (isEinkBackwardKey(event.key)) {
        event.preventDefault();
        performEinkPageStep('backward', { hasOpenModal: false });
      }
    };

    const handleClearFocus = () => {
      clearEinkHardwareFocus();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('pointerdown', handleClearFocus);
    window.addEventListener('touchstart', handleClearFocus);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('pointerdown', handleClearFocus);
      window.removeEventListener('touchstart', handleClearFocus);
    };
  }, [isMobileSheetOpen, hasOpenExternalModal]);

  const defeatParagraphToRender: StoryParagraph | null = isDefeatEnding
    ? combat?.status === 'defeat' && currentParagraph?.endingCause !== 'combat_defeat'
      ? buildCombatDefeatNecrologue(combat, currentParagraphNum, {
          illustrationUrl: resolveOutcomeEngraving(
            'combat_defeat',
            resolveOutcomeEngravingTheme(gameState.questPassport),
          ).url,
        })
      : currentParagraph
        ? {
            ...currentParagraph,
            isEnding: 'defeat',
            choices: [],
          }
        : null
    : null;

  return (
    <div className="min-h-eink-screen w-full max-w-[680px] mx-auto bg-[#FFFFFF] text-[#000000] flex flex-col justify-between pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      {/* Липкий верхний HUD для портретного E-Ink экрана */}
      <div
        data-testid="mobile-sticky-hud"
        className="sticky top-0 z-30 bg-[#FFFFFF] border-b-2 border-[#000000] px-2.5 py-1.5 shrink-0"
      >
        {/* Строка 1: кнопка-полоса статов (>= 48px), открывающая Лист приключенца */}
        <button
          type="button"
          onClick={() => setIsMobileSheetOpen(true)}
          aria-expanded={isMobileSheetOpen}
          aria-label={`Открыть Лист приключенца: Параграф ${currentParagraphNum}, Акт ${currentActInfo.roman}, Мастерство ${hero.skill.current}, Выносливость ${hero.stamina.current} из ${hero.stamina.max}, Удача ${hero.luck.current}, Золото ${hero.gold}, Провизия ${hero.provisions}`}
          data-testid="mobile-stats-bar-trigger"
          className="w-full min-h-12 px-2 py-1.5 bg-[#FFFFFF] border-2 border-[#000000] flex items-center justify-between gap-1 text-left cursor-pointer"
        >
          {/* § N и Акт */}
          <div className="flex items-center gap-1 shrink-0 pr-1.5 border-r border-[#000000]">
            <span
              className="font-[var(--font-display)] text-xs font-bold text-[#000000] tracking-wide whitespace-nowrap"
              data-testid="mobile-hud-paragraph"
            >
              § {currentParagraphNum}
            </span>
            <span
              className="font-[var(--font-display)] text-[10px] uppercase tracking-wider text-[#404040] whitespace-nowrap"
              data-testid="mobile-hud-act"
            >
              Акт {currentActInfo.roman}
            </span>
          </div>

          {/* Числовые показатели характеристик */}
          <div className="flex items-center justify-evenly flex-1 min-w-0 gap-1 font-mono text-[11px] font-bold tabular-nums text-[#000000]">
            <span
              title={`Мастерство: ${hero.skill.current} (нач. ${hero.skill.max})`}
              aria-label={`Мастерство: ${hero.skill.current}`}
              data-testid="mobile-hud-skill"
              className="inline-flex items-center gap-0.5 whitespace-nowrap"
            >
              <Sword className="w-3 h-3 stroke-[2.2] text-[#000000] shrink-0" aria-hidden="true" />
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
              <Heart className="w-3 h-3 stroke-[2.2] text-[#000000] shrink-0" aria-hidden="true" />
              <span>
                {hero.stamina.current}/{hero.stamina.max}
              </span>
            </span>

            <span
              title={`Удача: ${hero.luck.current} (нач. ${hero.luck.max})`}
              aria-label={`Удача: ${hero.luck.current}`}
              data-testid="mobile-hud-luck"
              className="inline-flex items-center gap-0.5 whitespace-nowrap"
            >
              <Clover className="w-3 h-3 stroke-[2.2] text-[#000000] shrink-0" aria-hidden="true" />
              <span>{hero.luck.current}</span>
            </span>

            <span
              title={`Золото: ${hero.gold} зол.`}
              aria-label={`Золото: ${hero.gold}`}
              data-testid="mobile-hud-gold"
              className="inline-flex items-center gap-0.5 whitespace-nowrap"
            >
              <Coins className="w-3 h-3 stroke-[2.2] text-[#000000] shrink-0" aria-hidden="true" />
              <span>{hero.gold}</span>
            </span>

            <span
              title={`Провизия: ${hero.provisions} порц.`}
              aria-label={`Провизия: ${hero.provisions}`}
              data-testid="mobile-hud-provisions"
              className="inline-flex items-center gap-0.5 whitespace-nowrap"
            >
              <Apple className="w-3 h-3 stroke-[2.2] text-[#000000] shrink-0" aria-hidden="true" />
              <span>{hero.provisions}</span>
            </span>
          </div>

          <span className="shrink-0 pl-1.5 border-l border-[#000000] font-[var(--font-display)] text-[10px] uppercase tracking-wider text-[#000000] font-bold whitespace-nowrap">
            Герой ▲
          </span>
        </button>

        {/* Строка 2: полоса команд чтения (Аа кегль, Закладки, Хроника, Титул) >= 44px */}
        <div className="mt-1.5 grid grid-cols-4 gap-1 text-[10px] font-[var(--font-display)] font-bold uppercase tracking-wide">
          <button
            type="button"
            onClick={onCycleFontSize}
            data-testid="font-size-toggle-button"
            title="Переключить размер шрифта текста"
            className="min-h-11 px-1 py-1 border border-[#000000] bg-[#FFFFFF] text-[#000000] cursor-pointer whitespace-nowrap flex items-center justify-center text-center leading-tight"
          >
            Аа {fontSizePx}
          </button>
          <button
            type="button"
            onClick={onOpenBookmarks}
            data-testid="mobile-open-bookmarks-button"
            className="min-h-11 px-1 py-1 border border-[#000000] bg-[#FFFFFF] text-[#000000] cursor-pointer whitespace-nowrap flex items-center justify-center text-center leading-tight"
          >
            {bookmarksCount > 0 ? `Закл. (${bookmarksCount}/3)` : 'Закладки'}
          </button>
          <button
            type="button"
            onClick={onOpenChronicle}
            data-testid="mobile-open-chronicle-button"
            className="min-h-11 px-1 py-1 border-2 border-[#000000] bg-[#F2F2F2] text-[#000000] cursor-pointer whitespace-nowrap flex items-center justify-center text-center leading-tight"
          >
            Хроника
          </button>
          <button
            type="button"
            onClick={onReturnToTitle}
            data-testid="mobile-return-to-title-button"
            className="min-h-11 px-1 py-1 border border-[#000000] bg-[#FFFFFF] text-[#404040] cursor-pointer whitespace-nowrap flex items-center justify-center text-center leading-tight"
          >
            Титул
          </button>
        </div>

        {/* Статус ключа Gemini только для не-офлайн книг */}
        {!questPassport.offlineBookId && (
          <div className="mt-1">
            <button
              type="button"
              onClick={onChangeApiKey}
              data-testid="api-key-status-badge"
              className="w-full min-h-9 px-2 py-1 border border-[#000000] bg-[#F2F2F2] text-[#000000] font-[var(--font-display)] text-[10px] font-bold uppercase tracking-wider cursor-pointer text-center"
            >
              {hasApiKey && !requiresKeyReselection
                ? 'Печать страниц готова · Сменить ключ'
                : 'Ключ не подключён · Подключить / резерв'}
            </button>
          </div>
        )}
      </div>

      {/* Непрозрачная шторка «Лист приключенца» */}
      {isMobileSheetOpen && (
        <div
          ref={sheetBackdropRef}
          role="dialog"
          aria-modal="true"
          aria-label="Лист приключенца"
          data-testid="mobile-adventurer-bottom-sheet"
          onClick={() => setIsMobileSheetOpen(false)}
          className="fixed inset-0 z-50 bg-[#FFFFFF] flex flex-col justify-end"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[680px] mx-auto h-full max-h-[96dvh] bg-[#FFFFFF] border-t-4 border-x-2 border-double border-[#000000] flex flex-col overflow-hidden"
          >
            <div className="px-3 py-1.5 border-b-2 border-[#000000] flex items-center justify-between gap-2 shrink-0 bg-[#F2F2F2]">
              <div className="w-11 shrink-0" aria-hidden="true" />
              <div
                className="font-[var(--font-display)] text-xs font-bold tracking-[0.2em] text-[#000000] select-none leading-none"
                aria-hidden="true"
              >
                — ❖ —
              </div>
              <button
                type="button"
                onClick={() => setIsMobileSheetOpen(false)}
                data-testid="close-mobile-adventurer-sheet"
                aria-label="Закрыть Лист приключенца"
                className="min-h-11 min-w-11 px-3 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-mono text-sm font-bold cursor-pointer shrink-0 flex items-center justify-center"
              >
                [×]
              </button>
            </div>

            <div
              data-eink-scroll-container="true"
              className="flex-1 min-h-0 flex flex-col gap-3 overflow-y-auto overscroll-contain p-2.5 pb-safe-bottom"
            >
              <AdventurerSheet
                hero={hero}
                inventory={inventory}
                equippedGear={gameState.equippedGear}
                diceLog={diceLog}
                phase={phase}
                isCombatOngoing={combat?.status === 'ongoing'}
                onConsumeProvision={onConsumeProvision}
                onUseConsumableItem={onUseConsumableItem}
                bookTitle={deriveBookTitleFromTheme(questPassport.title)}
                heroOrigin={gameState.heroOrigin}
                originAbilityUsed={gameState.originAbilityUsed}
                clues={gameState.clues}
                worldAnchorsCount={gameState.chronicleMemory?.worldAnchors.length ?? 0}
                totalWorldAnchors={totalWorldAnchors}
                keyFactsCount={gameState.chronicleMemory?.keyFacts.length ?? 0}
                onOpenChronicle={() => {
                  setIsMobileSheetOpen(false);
                  onOpenChronicle();
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Одноколоночная полоса чтения без внешней рамки и лишних боковых полей */}
      <main className="w-full py-2 flex-1">
        <div className="bg-[#FFFFFF] py-1 flex flex-col justify-between">
          {phase === 'combat' && combat ? (
            <div className="space-y-3 px-2.5">
              {currentParagraph && (
                <div className="pb-2 border-b border-[#000000] flex items-baseline justify-between gap-2">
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
                equippedGear={gameState.equippedGear}
                heroOrigin={gameState.heroOrigin}
                clues={gameState.clues}
                canLuckyRerollRound={luckyRerollReady}
                isLoadingNextParagraph={isLoadingNextParagraph}
                onResolveRound={onResolveCombatRound}
                onTestLuckInCombat={onTestLuckInCombat}
                onUseCombatScroll={onUseCombatScroll}
                onUseConsumableItem={onUseConsumableItem}
                onFleeCombat={onFleeCombat}
                onProceedAfterFlee={onProceedAfterFlee}
                onLuckyRerollRound={onLuckyRerollCombat}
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
                      className="w-full px-3 py-2 min-h-12 bg-[#EAEAEA] border-2 border-[#000000] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer"
                    >
                      Перепечатать страницу
                    </button>
                    <button
                      type="button"
                      onClick={onUseOfflineFallbackParagraph}
                      className="w-full px-3 py-2 min-h-12 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer"
                    >
                      Резервный оттиск
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : isDefeatEnding && defeatParagraphToRender ? (
            <div className="flex flex-col justify-between gap-2.5" data-testid="gameover-screen">
              <ParagraphView
                paragraph={defeatParagraphToRender}
                gameState={gameState}
                fontSizePx={fontSizePx}
                isLoadingNextParagraph={isLoadingNextParagraph}
                isGeneratingIllustration={isGeneratingIllustration}
                generationError={generationError}
                requiresKeyReselection={requiresKeyReselection}
                pendingStatCheck={null}
                canLuckyRerollCheck={false}
                onSelectChoice={onSelectChoice}
                onConfirmPendingStatCheck={onConfirmPendingStatCheck}
                onLuckyRerollCheck={onLuckyRerollCheck}
                onRetryGeneration={onRetryGeneration}
                onRequestKeySelection={onChangeApiKey}
                onRestartBook={onReturnToTitle}
                onOpenBookmarks={onOpenBookmarks}
                onPinchZoomFontSize={onStepFontSize}
                onEdgeTapPageStep={(dir) =>
                  performEinkPageStep(dir, {
                    hasOpenModal: isMobileSheetOpen || hasOpenExternalModal,
                  })
                }
              />

              {history.length > 0 && (
                <div className="mx-3 bg-[#F2F2F2] border-2 border-[#000000] p-3 text-left">
                  <div className="font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-[#000000] mb-1">
                    Летопись вашего похода ({history.length + 1} парагр.):
                  </div>
                  <ol className="space-y-0.5 font-mono text-xs text-[#000000] list-decimal pl-7 max-h-28 overflow-y-auto">
                    {history.map((item, idx) => (
                      <li key={`${item.number}-${idx}`}>
                        <strong>§ {item.number}:</strong> {item.choiceMade}
                      </li>
                    ))}
                    <li>
                      <strong>§ {defeatParagraphToRender.number}:</strong>{' '}
                      {defeatParagraphToRender.title ?? 'Завершение странствия'}
                    </li>
                  </ol>
                </div>
              )}
            </div>
          ) : currentParagraph ? (
            <div className="flex flex-col justify-between gap-2.5">
              <ParagraphView
                paragraph={currentParagraph}
                gameState={gameState}
                fontSizePx={fontSizePx}
                isLoadingNextParagraph={isLoadingNextParagraph}
                isGeneratingIllustration={isGeneratingIllustration}
                generationError={generationError}
                requiresKeyReselection={requiresKeyReselection}
                pendingStatCheck={pendingStatCheck}
                canLuckyRerollCheck={luckyRerollReady}
                onSelectChoice={onSelectChoice}
                onConfirmPendingStatCheck={onConfirmPendingStatCheck}
                onLuckyRerollCheck={onLuckyRerollCheck}
                onStartCombat={currentParagraph.enemy ? onStartCombat : undefined}
                onConsumeProvision={onConsumeProvision}
                onRetryGeneration={onRetryGeneration}
                onRequestKeySelection={onChangeApiKey}
                onRestartBook={onReturnToTitle}
                onOpenBookmarks={onOpenBookmarks}
                onPinchZoomFontSize={onStepFontSize}
                onEdgeTapPageStep={(dir) =>
                  performEinkPageStep(dir, {
                    hasOpenModal: isMobileSheetOpen || hasOpenExternalModal,
                  })
                }
              />

              {generationError && (
                <div className="px-3 flex justify-end">
                  <button
                    type="button"
                    onClick={onUseOfflineFallbackParagraph}
                    className="w-full px-3.5 py-2 min-h-12 border-2 border-[#000000] bg-[#F2F2F2] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer"
                  >
                    Открыть резервный печатный оттиск страницы
                  </button>
                </div>
              )}

              {isVictoryEnding && history.length > 0 && (
                <div className="mx-3 bg-[#FFFFFF] border-2 border-[#000000] p-3 text-left">
                  <div className="font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-[#000000] mb-1">
                    Летопись победного похода ({history.length + 1} парагр.):
                  </div>
                  <ol className="space-y-0.5 font-mono text-xs text-[#000000] list-decimal pl-7 max-h-28 overflow-y-auto">
                    {history.map((item, idx) => (
                      <li key={`${item.number}-${idx}`}>
                        <strong>§ {item.number}:</strong> {item.choiceMade}
                      </li>
                    ))}
                    <li>
                      <strong>§ {currentParagraph.number}:</strong> Победное завершение приключения!
                    </li>
                  </ol>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </main>

      {/* Компактный нижний колонтитул */}
      <footer className="w-full px-3 pt-1.5 border-t border-[#000000] flex items-center justify-between gap-2 text-[11px] text-[#404040] shrink-0">
        <span className="truncate">
          «{deriveBookTitleFromTheme(questPassport.title)}»
        </span>
      </footer>
    </div>
  );
}
