/**
 * Одноколоночная полоса чтения параграфа для E-Ink ридеров (Задача T180).
 * Особенности:
 * - строгий монохром (#FFFFFF / #F2F2F2 / #000000) без масок и прозрачности;
 * - динамический кегль [16, 18, 20, 22, 24] с интерлиньяжем 1.65 и жестом Pinch-to-Zoom;
 * - компактные поля px-3 (12px) и невидимые 12px боковые зоны листания на 80% экрана;
 * - разметка доступных переходов [data-eink-choice-available="true"] для аппаратных клавиш.
 */

import { Heart, Sparkles, Sword } from 'lucide-react';
import { useRef } from 'react';
import type { TouchEvent } from 'react';
import type {
  CheckResult,
  GameState,
  ParagraphChoice,
  ParagraphEffects,
  StoryParagraph,
} from '../types/game';
import {
  DEFAULT_EINK_FONT_SIZE,
  EINK_PINCH_THRESHOLD_PX,
  normalizeEinkFontSize,
} from '../utils/einkHardwareKeys';
import {
  buildEndingSummary,
  canSelectChoice,
  ENEMY_TRAIT_INFO,
  getVisibleParagraphChoices,
  hasClue,
  hasInventoryItem,
} from '../utils/gameEngine';
import { DiceRoller } from './DiceRoller';

export interface PendingStatCheckState {
  readonly choice: ParagraphChoice;
  readonly checkResult: CheckResult;
  readonly destinationParagraph: number;
}

export interface ParagraphViewProps {
  readonly paragraph: StoryParagraph;
  readonly gameState: GameState;
  readonly fontSizePx?: number;
  readonly isLoadingNextParagraph: boolean;
  readonly isGeneratingIllustration?: boolean;
  readonly generationError: string | null;
  readonly requiresKeyReselection?: boolean;
  readonly pendingStatCheck?: PendingStatCheckState | null;
  readonly canLuckyRerollCheck?: boolean;
  readonly onSelectChoice: (choice: ParagraphChoice) => void;
  readonly onConfirmPendingStatCheck?: () => void;
  readonly onLuckyRerollCheck?: () => void;
  readonly onStartCombat?: () => void;
  readonly onConsumeProvision?: () => void;
  readonly onRetryGeneration: () => void;
  readonly onRequestKeySelection?: () => void;
  readonly onRestartBook?: () => void;
  readonly onOpenBookmarks?: () => void;
  readonly onPinchZoomFontSize?: (delta: -1 | 1) => void;
  readonly onEdgeTapPageStep?: (direction: 'backward' | 'forward') => void;
}

const EINK_FONT_SIZE_CLASS_MAP: Record<number, string> = {
  16: 'text-[16px]',
  18: 'text-[18px]',
  20: 'text-[20px]',
  22: 'text-[22px]',
  24: 'text-[24px]',
};

function hasAnyEffect(effects?: ParagraphEffects): boolean {
  if (!effects) return false;
  return Boolean(
    (effects.staminaDelta && effects.staminaDelta !== 0) ||
      (effects.skillDelta && effects.skillDelta !== 0) ||
      (effects.luckDelta && effects.luckDelta !== 0) ||
      (effects.initialSkillDelta && effects.initialSkillDelta > 0) ||
      (effects.initialStaminaDelta && effects.initialStaminaDelta > 0) ||
      (effects.initialLuckDelta && effects.initialLuckDelta > 0) ||
      (effects.goldDelta && effects.goldDelta !== 0) ||
      (effects.provisionsDelta && effects.provisionsDelta !== 0) ||
      (effects.itemsAdded && effects.itemsAdded.length > 0) ||
      (effects.itemsRemoved && effects.itemsRemoved.length > 0) ||
      (effects.cluesAdded && effects.cluesAdded.length > 0) ||
      (effects.cluesRemoved && effects.cluesRemoved.length > 0),
  );
}

function hasInitialStatGrowth(effects?: ParagraphEffects): boolean {
  if (!effects) return false;
  return Boolean(
    (effects.initialSkillDelta && effects.initialSkillDelta > 0) ||
      (effects.initialStaminaDelta && effects.initialStaminaDelta > 0) ||
      (effects.initialLuckDelta && effects.initialLuckDelta > 0),
  );
}

function formatSignedNumber(value: number): string {
  return value > 0 ? `+${value}` : `${value}`;
}

function getTouchDistance(e: TouchEvent<HTMLElement>): number | null {
  if (e.touches.length !== 2) return null;
  const dx = e.touches[0].clientX - e.touches[1].clientX;
  const dy = e.touches[0].clientY - e.touches[1].clientY;
  return Math.hypot(dx, dy);
}

export function ParagraphView({
  paragraph,
  gameState,
  fontSizePx = DEFAULT_EINK_FONT_SIZE,
  isLoadingNextParagraph,
  isGeneratingIllustration = false,
  generationError,
  requiresKeyReselection = false,
  pendingStatCheck = null,
  canLuckyRerollCheck = false,
  onSelectChoice,
  onConfirmPendingStatCheck,
  onLuckyRerollCheck,
  onStartCombat,
  onConsumeProvision,
  onRetryGeneration,
  onRequestKeySelection,
  onRestartBook,
  onOpenBookmarks,
  onPinchZoomFontSize,
  onEdgeTapPageStep,
}: ParagraphViewProps) {
  const pinchAnchorDistanceRef = useRef<number | null>(null);

  const normalizedFontSize = normalizeEinkFontSize(fontSizePx);
  const proseFontClass =
    EINK_FONT_SIZE_CLASS_MAP[normalizedFontSize] ??
    EINK_FONT_SIZE_CLASS_MAP[DEFAULT_EINK_FONT_SIZE];

  const showEffectsBox = hasAnyEffect(paragraph.effects);
  const showInitialGrowthBanner = hasInitialStatGrowth(paragraph.effects);
  const effects = paragraph.effects;
  const isMajorScene = Boolean(paragraph.isMajorEvent);
  const enemyTraitInfo = paragraph.enemy?.trait
    ? ENEMY_TRAIT_INFO[paragraph.enemy.trait]
    : null;
  const endingSummary = paragraph.isEnding ? buildEndingSummary(gameState) : null;
  const visibleChoices = getVisibleParagraphChoices(gameState, paragraph.choices);
  const hasActiveEnemyEncounter = Boolean(paragraph.enemy && onStartCombat);
  const combatChoice = paragraph.choices.find((c) => c.type === 'combat');
  const combatVictoryTarget =
    paragraph.victoryTargetParagraph ?? combatChoice?.targetParagraph;
  const footerChoices = hasActiveEnemyEncounter
    ? visibleChoices.filter((c) => c.type !== 'combat')
    : visibleChoices;

  const handleTouchStart = (e: TouchEvent<HTMLElement>) => {
    pinchAnchorDistanceRef.current = getTouchDistance(e);
  };

  const handleTouchMove = (e: TouchEvent<HTMLElement>) => {
    if (!onPinchZoomFontSize || pinchAnchorDistanceRef.current === null) return;
    const currentDist = getTouchDistance(e);
    if (currentDist === null) return;
    const delta = currentDist - pinchAnchorDistanceRef.current;
    if (Math.abs(delta) >= EINK_PINCH_THRESHOLD_PX) {
      onPinchZoomFontSize(delta > 0 ? 1 : -1);
      pinchAnchorDistanceRef.current = currentDist;
    }
  };

  const handleTouchEnd = (e: TouchEvent<HTMLElement>) => {
    if (e.touches.length < 2) {
      pinchAnchorDistanceRef.current = null;
    }
  };

  return (
    <article
      className="relative w-full flex flex-col justify-between gap-2.5 px-3"
      aria-label={`Параграф ${paragraph.number}`}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      {/* Невидимые 12px боковые сенсорные зоны для мгновенного листания на 80% экрана */}
      {onEdgeTapPageStep && (
        <>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Листнуть страницу назад"
            data-testid="eink-edge-tap-backward"
            onClick={() => onEdgeTapPageStep('backward')}
            className="absolute inset-y-0 left-0 w-3 bg-transparent border-0 p-0 cursor-pointer z-10"
          />
          <button
            type="button"
            tabIndex={-1}
            aria-label="Листнуть страницу вперёд"
            data-testid="eink-edge-tap-forward"
            onClick={() => onEdgeTapPageStep('forward')}
            className="absolute inset-y-0 right-0 w-3 bg-transparent border-0 p-0 cursor-pointer z-10"
          />
        </>
      )}

      <div className="space-y-3">
        {/* Заголовок параграфа */}
        <header className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b-2 border-[#000000]">
          <div
            className="font-[var(--font-display)] text-2xl font-bold tracking-widest text-[#000000]"
            data-testid="paragraph-number-heading"
          >
            — § {paragraph.number} —
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {paragraph.title && (
              <h2 className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#404040] font-bold">
                {paragraph.title}
              </h2>
            )}
            {isMajorScene && (
              <span
                data-testid="major-scene-badge"
                className="px-2 py-0.5 bg-[#000000] text-[#FFFFFF] font-[var(--font-display)] text-[10px] font-bold uppercase tracking-wider"
              >
                Ключевая сцена
              </span>
            )}
          </div>
        </header>

        {/* Панорамная гравюра в строгой ч/б рамке без масок и прозрачности */}
        {paragraph.illustrationUrl ? (
          <figure
            className="w-full m-0"
            data-testid="paragraph-illustration-slot"
          >
            <img
              src={paragraph.illustrationUrl}
              alt={`Рис. к § ${paragraph.number}`}
              data-testid="paragraph-illustration-image"
              className={`w-full h-32 object-cover object-center block border-y-2 border-[#000000] bg-[#FFFFFF] ${
                paragraph.illustrationUrl.startsWith('data:image/')
                  ? 'grayscale'
                  : 'grayscale brightness-[1.24] contrast-[1.02]'
              }`}
            />
            <figcaption className="mt-1 text-center text-[11px] italic text-[#404040]">
              Рис. к § {paragraph.number}
            </figcaption>
          </figure>
        ) : isGeneratingIllustration ? (
          <figure
            data-testid="paragraph-illustration-loading"
            className="w-full m-0"
          >
            <div className="w-full h-32 flex items-center justify-center px-3 text-center text-xs italic text-[#404040] border-y-2 border-dashed border-[#000000] bg-[#F2F2F2]">
              Гравёр печатает панорамную заставку к § {paragraph.number}...
            </div>
            <figcaption className="mt-1 text-center text-[11px] italic text-[#404040]">
              Рис. к § {paragraph.number}
            </figcaption>
          </figure>
        ) : null}

        {/* Результат проверки, приведшей к этому параграфу */}
        {gameState.lastCheckResult && !pendingStatCheck && (
          <DiceRoller
            dice={gameState.lastCheckResult.roll}
            total={gameState.lastCheckResult.rollTotal}
            targetValue={gameState.lastCheckResult.targetValue}
            comparison="≤"
            label={
              gameState.lastCheckResult.type === 'luck'
                ? 'Исход проверки Удачи'
                : 'Исход проверки Мастерства'
            }
            outcomeText={gameState.lastCheckResult.details}
            variant={gameState.lastCheckResult.success ? 'stamp' : 'wax'}
            size="sm"
          />
        )}

        {/* Художественный текст параграфа с настраиваемым кеглем и строгим интерлиньяжем 1.65 */}
        <div
          data-testid="paragraph-prose-body"
          data-eink-font-size={normalizedFontSize}
          className={`space-y-2.5 ${proseFontClass} leading-[1.65] font-[var(--font-serif)] text-[#000000]`}
        >
          {paragraph.content.map((paragraphText, index) => (
            <p
              key={index}
              className={
                index === 0
                  ? 'book-dropcap text-justify'
                  : 'text-justify indent-5'
              }
            >
              {paragraphText}
            </p>
          ))}
        </div>

        {/* Архивная сноска / врезка (loreNote) */}
        {paragraph.loreNote?.text && (
          <aside
            aria-label={paragraph.loreNote.title || 'Архивная заметка'}
            data-testid="paragraph-lore-note"
            className="bg-[#F2F2F2] border-l-4 border-[#000000] border-y border-r border-[#000000] px-3 py-2 space-y-0.5"
          >
            <div className="font-[var(--font-display)] text-[11px] uppercase tracking-wider text-[#000000] font-bold">
              ✦ {paragraph.loreNote.title || 'Выписка на полях хроники'}
            </div>
            <p className="text-xs italic leading-relaxed text-[#000000]">
              {paragraph.loreNote.text}
            </p>
          </aside>
        )}

        {/* Плашка повышения начальных характеристик */}
        {showInitialGrowthBanner && effects && (
          <div
            data-testid="initial-stat-growth-banner"
            className="bg-[#FFFFFF] border-2 border-[#000000] px-3 py-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono text-[#000000]"
          >
            <span className="font-[var(--font-display)] uppercase tracking-wider font-bold">
              ✦ Возвышение героя:
            </span>
            {Boolean(effects.initialSkillDelta && effects.initialSkillDelta > 0) && (
              <span className="font-bold">
                Начальное Мастерство увеличено:{' '}
                {Math.max(1, gameState.hero.skill.max - (effects.initialSkillDelta ?? 0))} →{' '}
                {gameState.hero.skill.max}
              </span>
            )}
            {Boolean(effects.initialStaminaDelta && effects.initialStaminaDelta > 0) && (
              <span className="font-bold">
                Начальная Выносливость увеличена:{' '}
                {Math.max(1, gameState.hero.stamina.max - (effects.initialStaminaDelta ?? 0))} →{' '}
                {gameState.hero.stamina.max}
              </span>
            )}
            {Boolean(effects.initialLuckDelta && effects.initialLuckDelta > 0) && (
              <span className="font-bold">
                Начальная Удача увеличена:{' '}
                {Math.max(1, gameState.hero.luck.max - (effects.initialLuckDelta ?? 0))} →{' '}
                {gameState.hero.luck.max}
              </span>
            )}
          </div>
        )}

        {/* Врезка изменений характеристик и инвентаря */}
        {showEffectsBox && effects && (
          <aside
            aria-label="Изменения в Листе приключенца"
            className="bg-[#F2F2F2] border border-[#000000] px-3 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono text-[#000000]"
          >
            <span className="font-[var(--font-display)] uppercase tracking-wider text-[#404040] font-bold">
              Запись в Листе:
            </span>
            {Boolean(effects.staminaDelta) && (
              <span className="font-bold">
                Выносливость: {formatSignedNumber(effects.staminaDelta!)}
              </span>
            )}
            {Boolean(effects.skillDelta) && (
              <span className="font-bold">
                Мастерство: {formatSignedNumber(effects.skillDelta!)}
              </span>
            )}
            {Boolean(effects.luckDelta) && (
              <span className="font-bold">
                Удача: {formatSignedNumber(effects.luckDelta!)}
              </span>
            )}
            {Boolean(effects.goldDelta) && (
              <span className="font-bold">
                Золото: {formatSignedNumber(effects.goldDelta!)} зол.
              </span>
            )}
            {Boolean(effects.provisionsDelta) && (
              <span className="font-bold">
                Провизия: {formatSignedNumber(effects.provisionsDelta!)} порц.
              </span>
            )}
            {effects.itemsAdded?.map((item) => (
              <span key={`add-${item}`} className="font-bold">
                + Приобретено: «{item}»
              </span>
            ))}
            {effects.itemsRemoved?.map((item) => (
              <span key={`rem-${item}`} className="font-bold underline">
                − Утрачено: «{item}»
              </span>
            ))}
            {effects.cluesAdded?.map((clue) => (
              <span key={`clue-add-${clue}`} className="font-bold">
                + Улика: «{clue}»
              </span>
            ))}
            {effects.cluesRemoved?.map((clue) => (
              <span key={`clue-rem-${clue}`} className="text-[#404040] font-semibold">
                − Использована улика: «{clue}»
              </span>
            ))}
          </aside>
        )}

        {/* Встреченный враг и кнопка начала схватки */}
        {paragraph.enemy && onStartCombat && (
          <div className="bg-[#FFFFFF] border-4 border-double border-[#000000] px-3 py-2.5 flex flex-col gap-2.5">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <div className="flex flex-wrap items-baseline gap-1.5 min-w-0">
                  <span className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#404040] font-bold">
                    Противник:
                  </span>
                  <span className="font-[var(--font-display)] text-base font-bold text-[#000000] break-words">
                    {paragraph.enemy.name}
                  </span>
                </div>

                <div
                  className="inline-flex items-center gap-2.5 font-mono text-xs font-bold tabular-nums px-2 py-0.5 bg-[#F2F2F2] border border-[#000000] text-[#000000] shrink-0"
                  data-testid="paragraph-enemy-stats"
                >
                  <span
                    title="Мастерство"
                    aria-label={`Мастерство: ${paragraph.enemy.skill}`}
                    className="inline-flex items-center gap-1"
                  >
                    <Sword
                      className="w-3.5 h-3.5 stroke-[2.2] text-[#000000] shrink-0"
                      aria-hidden="true"
                    />
                    <span>{paragraph.enemy.skill}</span>
                  </span>
                  <span
                    title="Выносливость"
                    aria-label={`Выносливость: ${paragraph.enemy.stamina}`}
                    className="inline-flex items-center gap-1"
                  >
                    <Heart
                      className="w-3.5 h-3.5 stroke-[2.2] text-[#000000] shrink-0"
                      aria-hidden="true"
                    />
                    <span>{paragraph.enemy.stamina}</span>
                  </span>
                </div>
                {enemyTraitInfo && (
                  <span
                    title={enemyTraitInfo.description}
                    data-testid="paragraph-enemy-trait"
                    className="px-1.5 py-0.5 bg-[#000000] text-[#FFFFFF] font-[var(--font-display)] text-[10px] font-bold uppercase tracking-wider shrink-0"
                  >
                    {enemyTraitInfo.label}
                  </span>
                )}
              </div>
              {paragraph.enemy.weaknessClue?.trim() &&
                hasClue(gameState.clues ?? [], paragraph.enemy.weaknessClue.trim()) && (
                  <div
                    data-testid="paragraph-enemy-weakness-known"
                    className="text-[11px] font-bold text-[#000000] leading-snug"
                  >
                    ✦ Известна уязвимость: «{paragraph.enemy.weaknessClue.trim()}» (+1 к атаке, снимает броню и регенерацию)
                  </div>
                )}
              {typeof combatVictoryTarget === 'number' && (
                <div
                  className="text-[11px] font-mono text-[#404040]"
                  data-testid="paragraph-combat-victory-hint"
                >
                  Победа в схватке откроет путь → § {combatVictoryTarget}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onStartCombat}
              disabled={isLoadingNextParagraph}
              data-testid="paragraph-start-combat-button"
              data-eink-choice-available={!isLoadingNextParagraph ? 'true' : undefined}
              className="w-full px-3 py-2.5 min-h-12 bg-[#EAEAEA] text-[#000000] border-4 border-double border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider disabled:opacity-50 cursor-pointer whitespace-normal text-center leading-snug"
            >
              ► [Бой] Обнажить меч и начать схватку
            </button>
          </div>
        )}

        {/* Окно подтверждения проверки Удачи или Мастерства */}
        {pendingStatCheck && (
          <div className="bg-[#FFFFFF] border-4 border-double border-[#000000] p-2.5 flex flex-col gap-2.5">
            <DiceRoller
              dice={pendingStatCheck.checkResult.roll}
              total={pendingStatCheck.checkResult.rollTotal}
              targetValue={pendingStatCheck.checkResult.targetValue}
              comparison="≤"
              label={
                pendingStatCheck.checkResult.type === 'luck'
                  ? 'Проверка Удачи'
                  : 'Проверка Мастерства'
              }
              outcomeText={pendingStatCheck.checkResult.details}
              variant={pendingStatCheck.checkResult.success ? 'stamp' : 'wax'}
              size="sm"
              rollKey={`${pendingStatCheck.choice.id}-${pendingStatCheck.checkResult.rollTotal}`}
            />
            <div className="flex flex-col gap-2">
              {!pendingStatCheck.checkResult.success &&
                canLuckyRerollCheck &&
                onLuckyRerollCheck && (
                  <button
                    type="button"
                    onClick={onLuckyRerollCheck}
                    disabled={isLoadingNextParagraph}
                    data-testid="lucky-reroll-check-button"
                    data-eink-choice-available={!isLoadingNextParagraph ? 'true' : undefined}
                    className="w-full px-3 py-2.5 min-h-12 border-2 border-[#000000] bg-[#F2F2F2] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider disabled:opacity-50 cursor-pointer inline-flex items-center justify-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#000000]" aria-hidden="true" />
                    <span>Перебросить (Счастливчик)</span>
                  </button>
                )}
              <button
                type="button"
                onClick={onConfirmPendingStatCheck}
                disabled={isLoadingNextParagraph}
                data-testid="confirm-stat-check-button"
                data-eink-choice-available={!isLoadingNextParagraph ? 'true' : undefined}
                className="w-full px-4 py-2.5 min-h-12 bg-[#EAEAEA] text-[#000000] border-4 border-double border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider disabled:opacity-50 cursor-pointer whitespace-normal text-center leading-snug"
              >
                ►{' '}
                {pendingStatCheck.checkResult.success
                  ? `Успех! Перейти к § ${pendingStatCheck.destinationParagraph}`
                  : `Провал! Перейти к § ${pendingStatCheck.destinationParagraph}`}
              </button>
            </div>
          </div>
        )}

        {/* Ошибка генерации */}
        {generationError && (
          <div
            role="alert"
            className="bg-[#F2F2F2] border-4 border-double border-[#000000] p-2.5 flex flex-col gap-2.5"
          >
            <div className="min-w-0">
              <div className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#000000] font-bold">
                Опечатка типографского станка
              </div>
              <p className="text-xs text-[#000000] mt-0.5">{generationError}</p>
            </div>
            <div className="flex flex-col gap-2">
              {requiresKeyReselection && onRequestKeySelection && (
                <button
                  type="button"
                  onClick={onRequestKeySelection}
                  className="w-full px-3.5 py-2 min-h-12 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer text-center"
                >
                  Подключить через Google (бесплатно)
                </button>
              )}
              <button
                type="button"
                onClick={onRetryGeneration}
                disabled={isLoadingNextParagraph}
                className="w-full px-4 py-2 min-h-12 bg-[#EAEAEA] text-[#000000] border-4 border-double border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider disabled:opacity-50 cursor-pointer text-center"
              >
                Перепечатать страницу
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Быстрый приём провизии при критически низкой Выносливости (≤ 6) вне боя */}
      {!paragraph.isEnding &&
        gameState.phase !== 'combat' &&
        gameState.hero.stamina.current <= 6 &&
        gameState.hero.stamina.current > 0 &&
        gameState.hero.provisions > 0 &&
        onConsumeProvision && (
          <div className="bg-[#F2F2F2] border-2 border-[#000000] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#000000]">
              Мало сил ({gameState.hero.stamina.current}/{gameState.hero.stamina.max}) · Провизия: {gameState.hero.provisions} порц.
            </span>
            <button
              type="button"
              onClick={onConsumeProvision}
              disabled={isLoadingNextParagraph}
              data-testid="inline-low-stamina-provision-button"
              className="px-3 py-1.5 min-h-10 bg-[#EAEAEA] border-2 border-[#000000] text-[#000000] font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
            >
              ► Съесть провизию (+4 Выносл.)
            </button>
          </div>
        )}

      {/* Варианты переходов или финал книги */}
      {(paragraph.isEnding === 'victory' ||
        paragraph.isEnding === 'defeat' ||
        footerChoices.length > 0) && (
        <footer className="pt-2.5 border-t-2 border-[#000000]" data-testid="paragraph-footer-choices">
          {paragraph.isEnding === 'victory' ? (
            <div
              className="bg-[#FFFFFF] border-4 border-double border-[#000000] p-3 space-y-2.5"
              data-testid="victory-ending-card"
            >
              <div className="flex flex-col gap-2.5">
                <div>
                  <div className="font-[var(--font-display)] text-xs font-bold uppercase tracking-widest text-[#404040]">
                    Книга пройдена до последней страницы
                  </div>
                  <h3 className="font-[var(--font-display)] text-lg font-bold uppercase text-[#000000]">
                    {endingSummary
                      ? `Титул: ${endingSummary.heroTitle.title}`
                      : 'Триумфальное завершение приключения!'}
                  </h3>
                  {endingSummary && (
                    <p className="text-xs italic text-[#404040] mt-0.5">
                      {endingSummary.heroTitle.subtitle}
                    </p>
                  )}
                </div>
                {onRestartBook && (
                  <button
                    type="button"
                    onClick={onRestartBook}
                    data-eink-choice-available="true"
                    className="w-full px-5 py-2.5 min-h-12 bg-[#EAEAEA] text-[#000000] border-4 border-double border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer text-center"
                  >
                    ► Вернуться к титульному листу
                  </button>
                )}
              </div>
              {endingSummary && (
                <div
                  data-testid="ending-summary-metrics"
                  className="pt-2 border-t border-[#000000] grid grid-cols-3 gap-1.5 font-mono text-[11px] text-center"
                >
                  <div className="bg-[#F2F2F2] border border-[#000000] px-1.5 py-1">
                    <div className="text-[10px] text-[#404040]">Глав</div>
                    <strong className="text-[#000000] tabular-nums">{endingSummary.visitedParagraphs}</strong>
                  </div>
                  <div className="bg-[#F2F2F2] border border-[#000000] px-1.5 py-1">
                    <div className="text-[10px] text-[#404040]">Врагов</div>
                    <strong className="text-[#000000] tabular-nums">{endingSummary.enemiesDefeated}</strong>
                  </div>
                  <div className="bg-[#F2F2F2] border border-[#000000] px-1.5 py-1">
                    <div className="text-[10px] text-[#404040]">Проверок</div>
                    <strong className="text-[#000000] tabular-nums">{endingSummary.checksPassed}</strong>
                  </div>
                  <div className="bg-[#F2F2F2] border border-[#000000] px-1.5 py-1">
                    <div className="text-[10px] text-[#404040]">Свитков</div>
                    <strong className="text-[#000000] tabular-nums">{endingSummary.scrollsUsed}</strong>
                  </div>
                  <div className="bg-[#F2F2F2] border border-[#000000] px-1.5 py-1">
                    <div className="text-[10px] text-[#404040]">Отступл.</div>
                    <strong className="text-[#000000] tabular-nums">{endingSummary.fleesCount}</strong>
                  </div>
                  <div className="bg-[#F2F2F2] border border-[#000000] px-1.5 py-1">
                    <div className="text-[10px] text-[#404040]">Улик</div>
                    <strong className="text-[#000000] tabular-nums">{endingSummary.cluesDiscovered}</strong>
                  </div>
                </div>
              )}
              {endingSummary && endingSummary.keyFacts.length > 0 && (
                <div
                  data-testid="ending-echo-keyfacts"
                  className="pt-2 border-t border-[#000000] text-left space-y-1"
                >
                  <div className="font-[var(--font-display)] text-[10px] uppercase tracking-wider text-[#404040] font-bold">
                    Эхо ваших поступков ({endingSummary.keyFacts.length}):
                  </div>
                  <ul className="space-y-0.5 text-xs text-[#000000] list-disc pl-4">
                    {endingSummary.keyFacts.slice(0, 5).map((fact, idx) => (
                      <li key={`${fact}-${idx}`} className="leading-snug break-words">
                        {fact}
                      </li>
                    ))}
                  </ul>
                  {endingSummary.keyFacts.length > 5 && (
                    <p className="text-[11px] italic text-[#404040]">
                      И ещё {endingSummary.keyFacts.length - 5} зап. в «Хронике пути».
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : paragraph.isEnding === 'defeat' ? (
            <div
              className="bg-[#F2F2F2] border-4 border-double border-[#000000] p-3 space-y-2.5"
              data-testid="defeat-ending-card"
            >
              <div className="flex flex-col gap-2.5">
                <div>
                  <div className="font-[var(--font-display)] text-xs font-bold uppercase tracking-widest text-[#000000]">
                    {paragraph.endingCause === 'trap'
                      ? 'Сработавшая ловушка · Ваше странствие оборвалось'
                      : paragraph.endingCause === 'combat_defeat'
                        ? 'Исход последнего боя · Вы пали в схватке'
                        : 'Несвершённый замысел · Ваше странствие оборвалось'}
                  </div>
                  <h3 className="font-[var(--font-display)] text-lg font-bold uppercase text-[#000000]">
                    {endingSummary ? endingSummary.heroTitle.title : 'Конец вашего пути'}
                  </h3>
                  {endingSummary && (
                    <p className="text-xs italic text-[#404040] mt-0.5">
                      {endingSummary.heroTitle.subtitle}
                    </p>
                  )}
                </div>
                <div className="flex flex-col gap-2">
                  {onOpenBookmarks && (
                    <button
                      type="button"
                      onClick={onOpenBookmarks}
                      data-eink-choice-available="true"
                      className="w-full px-4 py-2.5 min-h-12 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer text-center"
                    >
                      Открыть закладку
                    </button>
                  )}
                  {onRestartBook && (
                    <button
                      type="button"
                      onClick={onRestartBook}
                      data-eink-choice-available="true"
                      className="w-full px-4 py-2.5 min-h-12 bg-[#EAEAEA] text-[#000000] border-4 border-double border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer text-center"
                    >
                      ► Начать заново
                    </button>
                  )}
                </div>
              </div>
              {endingSummary && (
                <div
                  data-testid="ending-summary-metrics"
                  className="pt-2 border-t border-[#000000] grid grid-cols-3 gap-1.5 font-mono text-[11px] text-center"
                >
                  <div className="bg-[#FFFFFF] border border-[#000000] px-1.5 py-1">
                    <div className="text-[10px] text-[#404040]">Глав</div>
                    <strong className="text-[#000000] tabular-nums">{endingSummary.visitedParagraphs}</strong>
                  </div>
                  <div className="bg-[#FFFFFF] border border-[#000000] px-1.5 py-1">
                    <div className="text-[10px] text-[#404040]">Врагов</div>
                    <strong className="text-[#000000] tabular-nums">{endingSummary.enemiesDefeated}</strong>
                  </div>
                  <div className="bg-[#FFFFFF] border border-[#000000] px-1.5 py-1">
                    <div className="text-[10px] text-[#404040]">Проверок</div>
                    <strong className="text-[#000000] tabular-nums">{endingSummary.checksPassed}</strong>
                  </div>
                  <div className="bg-[#FFFFFF] border border-[#000000] px-1.5 py-1">
                    <div className="text-[10px] text-[#404040]">Свитков</div>
                    <strong className="text-[#000000] tabular-nums">{endingSummary.scrollsUsed}</strong>
                  </div>
                  <div className="bg-[#FFFFFF] border border-[#000000] px-1.5 py-1">
                    <div className="text-[10px] text-[#404040]">Отступл.</div>
                    <strong className="text-[#000000] tabular-nums">{endingSummary.fleesCount}</strong>
                  </div>
                  <div className="bg-[#FFFFFF] border border-[#000000] px-1.5 py-1">
                    <div className="text-[10px] text-[#404040]">Улик</div>
                    <strong className="text-[#000000] tabular-nums">{endingSummary.cluesDiscovered}</strong>
                  </div>
                </div>
              )}
              {endingSummary && endingSummary.keyFacts.length > 0 && (
                <div
                  data-testid="ending-echo-keyfacts"
                  className="pt-2 border-t border-[#000000] text-left space-y-1"
                >
                  <div className="font-[var(--font-display)] text-[10px] uppercase tracking-wider text-[#404040] font-bold">
                    Эхо ваших поступков ({endingSummary.keyFacts.length}):
                  </div>
                  <ul className="space-y-0.5 text-xs text-[#000000] list-disc pl-4">
                    {endingSummary.keyFacts.slice(0, 5).map((fact, idx) => (
                      <li key={`${fact}-${idx}`} className="leading-snug break-words">
                        {fact}
                      </li>
                    ))}
                  </ul>
                  {endingSummary.keyFacts.length > 5 && (
                    <p className="text-[11px] italic text-[#404040]">
                      И ещё {endingSummary.keyFacts.length - 5} зап. в «Хронике пути».
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-[#404040]">
                  {isLoadingNextParagraph
                    ? 'Типографский станок печатает следующий параграф...'
                    : 'Куда вы направитесь дальше?'}
                </span>
                <span className="text-xs tracking-[0.35em] text-[#404040]" aria-hidden="true">
                  * * *
                </span>
              </div>

              <ul
                className="grid grid-cols-1 gap-2"
                aria-label="Варианты действий"
              >
                {footerChoices.map((choice) => {
                  const isAllowed = canSelectChoice(gameState, choice);
                  const isHiddenUnlocked = Boolean(choice.hiddenWhenLocked) && isAllowed;
                  const isDisabled =
                    !isAllowed || isLoadingNextParagraph || Boolean(pendingStatCheck);

                  const hasGoldRequirement =
                    typeof choice.requiredGold === 'number' &&
                    Number.isFinite(choice.requiredGold) &&
                    choice.requiredGold > 0;
                  const requiredGoldAmount = hasGoldRequirement
                    ? Math.round(choice.requiredGold!)
                    : 0;
                  const hasEnoughGold =
                    !hasGoldRequirement || gameState.hero.gold >= requiredGoldAmount;

                  let badgeText = '';

                  if (choice.type === 'item_required') {
                    const hasItem = choice.requiredItem
                      ? hasInventoryItem(
                          gameState.inventory,
                          choice.requiredItem,
                          gameState.equippedGear,
                        )
                      : true;
                    if (isHiddenUnlocked) {
                      badgeText = choice.requiredItem
                        ? `[Снаряжение: ${choice.requiredItem}]`
                        : '[Тайный путь]';
                    } else {
                      badgeText = hasItem
                        ? `[Есть: ${choice.requiredItem}]`
                        : `[Требуется: ${choice.requiredItem}]`;
                    }
                  } else if (choice.type === 'clue_required') {
                    const hasRequiredClue = choice.requiredClue
                      ? hasClue(gameState.clues ?? [], choice.requiredClue)
                      : true;
                    if (isHiddenUnlocked) {
                      badgeText = choice.requiredClue
                        ? `[Тайный путь · ${choice.requiredClue}]`
                        : '[Тайный путь]';
                    } else {
                      badgeText = hasRequiredClue
                        ? `[Улика открыта: ${choice.requiredClue}]`
                        : `[Нужна улика: ${choice.requiredClue}]`;
                    }
                  } else if (choice.type === 'luck_check') {
                    badgeText = `[Проверка Удачи: ${gameState.hero.luck.current}]`;
                  } else if (choice.type === 'skill_check') {
                    badgeText = `[Проверка Маст.: ${gameState.hero.skill.current}]`;
                  } else if (choice.type === 'combat') {
                    badgeText = '[Бой]';
                  }

                  const goldBadgeText = hasGoldRequirement
                    ? hasEnoughGold
                      ? `[Цена: ${requiredGoldAmount} зол.]`
                      : `[Нужно: ${requiredGoldAmount} зол.]`
                    : '';

                  return (
                    <li key={choice.id} className="flex">
                      <button
                        type="button"
                        disabled={isDisabled}
                        onClick={() => onSelectChoice(choice)}
                        data-testid={`paragraph-choice-${choice.id}`}
                        data-eink-choice-available={!isDisabled ? 'true' : undefined}
                        data-hidden-unlocked={isHiddenUnlocked ? 'true' : undefined}
                        data-gold-locked={hasGoldRequirement && !hasEnoughGold ? 'true' : undefined}
                        className={`w-full min-h-12 text-left px-3.5 py-2.5 border-2 flex flex-col justify-between gap-1.5 whitespace-normal ${
                          !isAllowed
                            ? 'bg-[#F2F2F2] border-dashed border-[#404040] text-[#404040] cursor-not-allowed'
                            : 'bg-[#FFFFFF] border-[#000000] text-[#000000] cursor-pointer'
                        } disabled:opacity-65`}
                      >
                        <div className="text-sm leading-snug break-words whitespace-normal">
                          <span className={!isAllowed ? 'line-through' : 'font-semibold'}>
                            {isAllowed ? '► ' : ''}
                            {choice.text}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pt-1 border-t border-[#000000]">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                            {badgeText && (
                              <span className="font-mono text-[11px] font-bold text-[#000000] whitespace-normal break-words leading-snug">
                                {badgeText}
                              </span>
                            )}
                            {goldBadgeText && (
                              <span
                                data-testid={`choice-gold-badge-${choice.id}`}
                                className="font-mono text-[11px] font-bold text-[#000000] whitespace-nowrap leading-snug"
                              >
                                {goldBadgeText}
                              </span>
                            )}
                            {!badgeText && !goldBadgeText && (
                              <span className="text-[11px] text-[#404040]">
                                Выбор
                              </span>
                            )}
                          </div>
                          <span className="font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-[#000000] whitespace-nowrap shrink-0">
                            {choice.type === 'luck_check' || choice.type === 'skill_check'
                              ? `Бросить кости → § ${choice.targetParagraph}`
                              : `§ ${choice.targetParagraph} →`}
                          </span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </footer>
      )}
    </article>
  );
}
