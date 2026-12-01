/**
 * Одноколоночная полоса чтения параграфа для ONYX BOOX Darwin X
 * (6" E Ink Carta 1300, SNOW Field, Multi-touch Pinch-to-Zoom и 24px боковые зоны листания,
 * Задачи T081, T083).
 */

import { Heart, Sword } from 'lucide-react';
import { type TouchEvent, useRef } from 'react';
import type {
  CheckResult,
  GameState,
  ParagraphChoice,
  ParagraphEffects,
  StoryParagraph,
} from '../types/game';
import {
  DEFAULT_EINK_FONT_SIZE,
  type EinkFontSize,
  evaluatePinchFontZoom,
  performEinkPageStep,
  stepEinkFontSize,
} from '../utils/einkHardwareKeys';
import { canSelectChoice } from '../utils/gameEngine';
import { DiceRoller } from './DiceRoller';

export interface PendingStatCheckState {
  readonly choice: ParagraphChoice;
  readonly checkResult: CheckResult;
  readonly destinationParagraph: number;
}

export interface ParagraphViewProps {
  readonly paragraph: StoryParagraph;
  readonly gameState: Pick<GameState, 'hero' | 'inventory' | 'lastCheckResult'>;
  readonly isLoadingNextParagraph: boolean;
  readonly isGeneratingIllustration?: boolean;
  readonly generationError: string | null;
  readonly requiresKeyReselection?: boolean;
  readonly pendingStatCheck?: PendingStatCheckState | null;
  readonly fontSizePx?: EinkFontSize;
  readonly onChangeFontSize?: (nextSize: EinkFontSize) => void;
  readonly onSelectChoice: (choice: ParagraphChoice) => void;
  readonly onConfirmPendingStatCheck?: () => void;
  readonly onStartCombat?: () => void;
  readonly onRetryGeneration: () => void;
  readonly onRequestKeySelection?: () => void;
  readonly onRestartBook?: () => void;
  readonly onOpenBookmarks?: () => void;
}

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
      (effects.itemsRemoved && effects.itemsRemoved.length > 0),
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

function getTouchPairDistance(e: TouchEvent<HTMLElement>): number | null {
  if (e.touches.length !== 2) return null;
  const dx = e.touches[0].clientX - e.touches[1].clientX;
  const dy = e.touches[0].clientY - e.touches[1].clientY;
  return Math.hypot(dx, dy);
}

export function ParagraphView({
  paragraph,
  gameState,
  isLoadingNextParagraph,
  isGeneratingIllustration = false,
  generationError,
  requiresKeyReselection = false,
  pendingStatCheck = null,
  fontSizePx = DEFAULT_EINK_FONT_SIZE,
  onChangeFontSize,
  onSelectChoice,
  onConfirmPendingStatCheck,
  onStartCombat,
  onRetryGeneration,
  onRequestKeySelection,
  onRestartBook,
  onOpenBookmarks,
}: ParagraphViewProps) {
  const showEffectsBox = hasAnyEffect(paragraph.effects);
  const showInitialGrowthBanner = hasInitialStatGrowth(paragraph.effects);
  const effects = paragraph.effects;
  const isMajorScene = Boolean(paragraph.isMajorEvent);

  const pinchStartDistanceRef = useRef<number | null>(null);

  const handleTouchStart = (e: TouchEvent<HTMLElement>) => {
    if (e.touches.length === 2) {
      pinchStartDistanceRef.current = getTouchPairDistance(e);
    } else {
      pinchStartDistanceRef.current = null;
    }
  };

  const handleTouchMove = (e: TouchEvent<HTMLElement>) => {
    if (e.touches.length !== 2 || pinchStartDistanceRef.current === null || !onChangeFontSize) {
      return;
    }
    const currentDistance = getTouchPairDistance(e);
    if (currentDistance === null) return;

    const zoomDirection = evaluatePinchFontZoom(
      pinchStartDistanceRef.current,
      currentDistance,
    );
    if (zoomDirection) {
      const nextSize = stepEinkFontSize(fontSizePx, zoomDirection);
      if (nextSize !== fontSizePx) {
        onChangeFontSize(nextSize);
      }
      pinchStartDistanceRef.current = currentDistance;
    }
  };

  const handleTouchEnd = () => {
    pinchStartDistanceRef.current = null;
  };

  return (
    <article
      className="relative w-full flex flex-col gap-4 bg-[#FFFFFF] text-[#000000] px-[24px] py-3"
      aria-label={`Параграф ${paragraph.number}`}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      {/* Невидимая левая боковая сенсорная зона (24px): короткий тап листает страницу вверх на 80% */}
      <button
        type="button"
        onClick={() => performEinkPageStep('backward')}
        data-testid="eink-tap-zone-prev"
        aria-label="Листать страницу вверх"
        className="absolute inset-y-0 left-0 w-[24px] z-10 bg-transparent border-0 p-0 m-0 cursor-pointer focus:outline-none"
      />

      {/* Невидимая правая боковая сенсорная зона (24px): короткий тап листает страницу вниз на 80% */}
      <button
        type="button"
        onClick={() => performEinkPageStep('forward')}
        data-testid="eink-tap-zone-next"
        aria-label="Листать страницу вниз"
        className="absolute inset-y-0 right-0 w-[24px] z-10 bg-transparent border-0 p-0 m-0 cursor-pointer focus:outline-none"
      />

      <div className="space-y-3">
        {/* Заголовок параграфа: — § N — */}
        <header className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b-2 border-[#000000]">
          <div
            className="font-[var(--font-display)] text-2xl font-bold tracking-widest text-[#000000]"
            data-testid="paragraph-number-heading"
          >
            — § {paragraph.number} —
          </div>
          <div className="flex items-center gap-2">
            {paragraph.title && (
              <h2 className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#404040] font-bold">
                {paragraph.title}
              </h2>
            )}
            {isMajorScene && (
              <span className="px-2 py-0.5 bg-[#000000] text-[#FFFFFF] font-[var(--font-display)] text-[10px] font-bold uppercase tracking-wider">
                Ключевая сцена
              </span>
            )}
          </div>
        </header>

        {/* Панорамная чёрно-белая гравюра (Carta 1300: grayscale contrast-[1.35] brightness-[1.04]) */}
        {paragraph.illustrationUrl ? (
          <figure className="w-full m-0" data-testid="paragraph-illustration-slot">
            <img
              src={paragraph.illustrationUrl}
              alt={`Рис. к § ${paragraph.number}`}
              decoding="async"
              data-testid="paragraph-illustration-image"
              className="w-full h-32 object-cover object-center block grayscale contrast-[1.35] brightness-[1.04] border-y-2 border-[#000000]"
            />
            <figcaption className="mt-1 text-center text-xs italic text-[#404040]">
              Рис. к § {paragraph.number}
            </figcaption>
          </figure>
        ) : isGeneratingIllustration ? (
          <div
            data-testid="paragraph-illustration-loading"
            className="w-full py-1.5 text-center text-xs italic text-[#404040] bg-[#F2F2F2] border border-[#D9D9D9]"
          >
            Гравёр печатает панорамную заставку к § {paragraph.number}...
          </div>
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
            size="sm"
          />
        )}

        {/* Художественный текст параграфа: PT Serif, 16..24px (по умолчанию 20px), межстрочный интервал 1.65 */}
        <div
          data-testid="paragraph-body-text"
          data-font-size={fontSizePx}
          style={{ fontSize: `${fontSizePx}px` }}
          className="space-y-3 font-[var(--font-serif)] leading-[1.65] text-[#000000]"
        >
          {paragraph.content.map((paragraphText, index) => (
            <p
              key={index}
              className={
                index === 0 ? 'book-dropcap text-justify' : 'text-justify indent-6'
              }
            >
              {paragraphText}
            </p>
          ))}
        </div>

        {/* Плашка возвышения героя (рост начальных характеристик) */}
        {showInitialGrowthBanner && effects && (
          <div
            data-testid="initial-stat-growth-banner"
            className="bg-[#000000] text-[#FFFFFF] border-2 border-[#000000] px-3 py-2 flex flex-col gap-1 text-xs font-mono"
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
            className="bg-[#F2F2F2] border-2 border-[#000000] px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono text-[#000000]"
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
          </aside>
        )}

        {/* Плашка обязательного противника и вызова «Листа схватки» */}
        {paragraph.enemy && onStartCombat && (
          <div className="bg-[#F2F2F2] border-4 border-double border-[#000000] p-3 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-1.5 min-w-0">
                <span className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#404040] font-bold">
                  Противник:
                </span>
                <span className="font-[var(--font-display)] text-lg font-bold text-[#000000] break-words">
                  {paragraph.enemy.name}
                </span>
              </div>

              <div
                className="inline-flex items-center gap-2.5 font-mono text-sm font-bold tabular-nums px-2 py-0.5 bg-[#FFFFFF] border-2 border-[#000000] shrink-0 text-[#000000]"
                data-testid="paragraph-enemy-stats"
              >
                <span
                  title="Мастерство"
                  aria-label={`Мастерство: ${paragraph.enemy.skill}`}
                  className="inline-flex items-center gap-1"
                >
                  <Sword className="w-3.5 h-3.5 stroke-[2.2] shrink-0" aria-hidden="true" />
                  <span>{paragraph.enemy.skill}</span>
                </span>
                <span
                  title="Выносливость"
                  aria-label={`Выносливость: ${paragraph.enemy.stamina}`}
                  className="inline-flex items-center gap-1"
                >
                  <Heart className="w-3.5 h-3.5 stroke-[2.2] shrink-0" aria-hidden="true" />
                  <span>{paragraph.enemy.stamina}</span>
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onStartCombat}
              disabled={isLoadingNextParagraph}
              data-testid="paragraph-start-combat-button"
              className="w-full h-[54px] px-4 bg-[#000000] text-[#FFFFFF] border-2 border-[#000000] font-[var(--font-display)] text-sm font-bold uppercase tracking-wider disabled:bg-[#D9D9D9] disabled:text-[#404040] disabled:border-[#404040] cursor-pointer text-center"
            >
              [Бой] Обнажить меч и начать схватку
            </button>
          </div>
        )}

        {/* Промежуточное окно броска кубиков при проверке Удачи или Мастерства */}
        {pendingStatCheck && (
          <div className="bg-[#F2F2F2] border-4 border-double border-[#000000] p-3 flex flex-col gap-2.5">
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
              size="sm"
              rollKey={`${pendingStatCheck.choice.id}-${pendingStatCheck.checkResult.rollTotal}`}
            />
            <button
              type="button"
              onClick={onConfirmPendingStatCheck}
              disabled={isLoadingNextParagraph}
              data-testid="confirm-stat-check-button"
              className="w-full h-[54px] px-4 bg-[#000000] text-[#FFFFFF] border-2 border-[#000000] font-[var(--font-display)] text-sm font-bold uppercase tracking-wider disabled:bg-[#D9D9D9] disabled:text-[#404040] disabled:border-[#404040] cursor-pointer text-center"
            >
              {pendingStatCheck.checkResult.success
                ? `Успех! Перейти к § ${pendingStatCheck.destinationParagraph}`
                : `Провал! Перейти к § ${pendingStatCheck.destinationParagraph}`}
            </button>
          </div>
        )}

        {/* Плашка ошибки генерации */}
        {generationError && (
          <div
            role="alert"
            className="bg-[#F2F2F2] border-4 border-double border-[#000000] p-3 flex flex-col gap-2"
          >
            <div className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#000000] font-bold">
              Опечатка типографского станка
            </div>
            <p className="text-sm text-[#000000]">{generationError}</p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={onRetryGeneration}
                disabled={isLoadingNextParagraph}
                className="w-full min-h-12 px-4 py-2 bg-[#000000] text-[#FFFFFF] border-2 border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider disabled:bg-[#D9D9D9] disabled:text-[#404040] disabled:border-[#404040] cursor-pointer"
              >
                Перепечатать страницу
              </button>
              {requiresKeyReselection && onRequestKeySelection && (
                <button
                  type="button"
                  onClick={onRequestKeySelection}
                  className="w-full min-h-11 px-3 py-2 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer"
                >
                  Подключить через Google (бесплатно)
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Нижняя секция: одноколоночный список вариантов перехода или финал книги */}
      <footer className="pt-3 border-t-2 border-[#000000]">
        {paragraph.isEnding === 'victory' ? (
          <div className="bg-[#F2F2F2] border-4 border-double border-[#000000] p-3.5 flex flex-col gap-3 text-center">
            <div className="font-[var(--font-display)] text-xs uppercase tracking-widest text-[#404040] font-bold">
              Книга пройдена до последней страницы
            </div>
            <h3 className="font-[var(--font-display)] text-xl font-bold uppercase text-[#000000]">
              Триумфальное завершение приключения!
            </h3>
            {onRestartBook && (
              <button
                type="button"
                onClick={onRestartBook}
                className="w-full h-[54px] px-4 bg-[#000000] text-[#FFFFFF] border-2 border-[#000000] font-[var(--font-display)] text-sm font-bold uppercase tracking-widest cursor-pointer"
              >
                Вернуться к титульному листу
              </button>
            )}
          </div>
        ) : paragraph.isEnding === 'defeat' ? (
          <div className="bg-[#F2F2F2] border-4 border-double border-[#000000] p-3.5 flex flex-col gap-3 text-center">
            <div className="font-[var(--font-display)] text-xs uppercase tracking-widest text-[#404040] font-bold">
              Ваше странствие оборвалось
            </div>
            <h3 className="font-[var(--font-display)] text-xl font-bold uppercase text-[#000000]">
              Конец вашего пути
            </h3>
            <div className="flex flex-col gap-2">
              {onOpenBookmarks && (
                <button
                  type="button"
                  onClick={onOpenBookmarks}
                  className="w-full min-h-12 px-4 py-2 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer"
                >
                  Открыть закладку
                </button>
              )}
              {onRestartBook && (
                <button
                  type="button"
                  onClick={onRestartBook}
                  className="w-full h-[54px] px-4 bg-[#000000] text-[#FFFFFF] border-2 border-[#000000] font-[var(--font-display)] text-sm font-bold uppercase tracking-widest cursor-pointer"
                >
                  Начать заново
                </button>
              )}
            </div>
          </div>
        ) : (
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <span className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#404040] font-bold">
                {isLoadingNextParagraph
                  ? 'Типографский станок печатает следующий параграф...'
                  : 'Куда вы направитесь дальше?'}
              </span>
              <span className="text-xs tracking-[0.35em] text-[#404040]" aria-hidden="true">
                * * *
              </span>
            </div>

            <ul className="flex flex-col gap-2.5" aria-label="Варианты действий">
              {paragraph.choices.map((choice) => {
                const isAllowed = canSelectChoice(gameState, choice);
                const isDisabled =
                  !isAllowed || isLoadingNextParagraph || Boolean(pendingStatCheck);

                let badgeText = '';
                if (choice.type === 'item_required') {
                  badgeText = isAllowed
                    ? `[Есть: ${choice.requiredItem}]`
                    : `[Требуется: ${choice.requiredItem}]`;
                } else if (choice.type === 'luck_check') {
                  badgeText = `[Проверка Удачи: ${gameState.hero.luck.current}]`;
                } else if (choice.type === 'skill_check') {
                  badgeText = `[Проверка Маст.: ${gameState.hero.skill.current}]`;
                } else if (choice.type === 'combat') {
                  badgeText = '[Бой]';
                }

                const isCombatChoice = choice.type === 'combat' && isAllowed;

                return (
                  <li key={choice.id} className="flex">
                    <button
                      type="button"
                      disabled={isDisabled}
                      onClick={() => onSelectChoice(choice)}
                      data-testid={`paragraph-choice-${choice.id}`}
                      data-eink-choice-available={isAllowed ? 'true' : 'false'}
                      className={`w-full min-h-[54px] text-left px-3.5 py-2.5 border-2 flex flex-col justify-between gap-1.5 whitespace-normal ${
                        !isAllowed
                          ? 'bg-[#F2F2F2] border-[#D9D9D9] text-[#404040] cursor-not-allowed'
                          : isCombatChoice
                            ? 'bg-[#000000] border-[#000000] text-[#FFFFFF] cursor-pointer'
                            : 'bg-[#FFFFFF] border-[#000000] text-[#000000] active:bg-[#000000] active:text-[#FFFFFF] cursor-pointer'
                      }`}
                    >
                      <div className="text-[16px] leading-snug break-words whitespace-normal">
                        <span className={!isAllowed ? 'line-through' : 'font-semibold'}>
                          {choice.text}
                        </span>
                      </div>

                      <div
                        className={`flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pt-1.5 border-t ${
                          isCombatChoice ? 'border-[#D9D9D9]' : 'border-[#D9D9D9]'
                        }`}
                      >
                        <span
                          className={`font-mono text-xs font-bold whitespace-normal break-words leading-snug ${
                            isCombatChoice ? 'text-[#FFFFFF]' : 'text-[#404040]'
                          }`}
                        >
                          {badgeText || 'Выбор'}
                        </span>
                        <span
                          className={`font-[var(--font-display)] text-xs font-bold uppercase tracking-wider whitespace-nowrap shrink-0 ${
                            isCombatChoice ? 'text-[#FFFFFF]' : 'text-[#000000]'
                          }`}
                        >
                          {choice.type === 'luck_check' || choice.type === 'skill_check'
                            ? `Бросить кости → § ${choice.targetParagraph}`
                            : `перейдите к § ${choice.targetParagraph} →`}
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
    </article>
  );
}
