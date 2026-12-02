/**
 * Компонент пошагового боя «Лист схватки» для ONYX BOOX Darwin X
 * (6" E Ink Carta 1300, одноколоночный портретный режим, 0ms отрисовка, Задача T081).
 */

import { Heart, Sword } from 'lucide-react';
import type { CombatState, HeroStats, InventoryItem } from '../types/game';
import { getCombatScrollsFromInventory } from '../utils/gameEngine';
import { DiceRoller } from './DiceRoller';

export interface CombatSheetProps {
  readonly hero: HeroStats;
  readonly combat: CombatState;
  readonly inventory?: readonly InventoryItem[];
  readonly isLoadingNextParagraph?: boolean;
  readonly onResolveRound: () => void;
  readonly onTestLuckInCombat: () => void;
  readonly onUseCombatScroll?: (scrollName: string) => void;
  readonly onProceedAfterVictory: (targetParagraph: number) => void;
  readonly onRestartAfterDefeat: () => void;
  readonly onOpenBookmarks?: () => void;
}

export function CombatSheet({
  hero,
  combat,
  inventory = [],
  isLoadingNextParagraph = false,
  onResolveRound,
  onTestLuckInCombat,
  onUseCombatScroll,
  onProceedAfterVictory,
  onRestartAfterDefeat,
  onOpenBookmarks,
}: CombatSheetProps) {
  const { enemy, round, history, canTestLuckThisRound, status, victoryTargetParagraph } =
    combat;
  const lastRound = history.length > 0 ? history[history.length - 1] : null;
  const isHeroDead = hero.stamina.current <= 0 || status === 'defeat';
  const isEnemyDefeated = enemy.stamina <= 0 || status === 'victory';
  const availableScrolls = getCombatScrollsFromInventory(inventory);

  return (
    <section
      className="bg-[#FFFFFF] border-4 border-double border-[#000000] p-3 flex flex-col gap-3 text-[#000000]"
      aria-labelledby="combat-sheet-heading"
      data-testid="combat-sheet"
    >
      {/* Заголовок Листа схватки */}
      <header className="flex items-start justify-between gap-2 pb-2 border-b-2 border-[#000000]">
        <div className="min-w-0">
          <h2
            id="combat-sheet-heading"
            className="font-[var(--font-display)] text-xl font-bold uppercase tracking-wider text-[#000000] break-words leading-tight"
          >
            Схватка: {enemy.name}
          </h2>
          {enemy.description && (
            <p className="text-sm italic text-[#404040] mt-0.5 leading-snug">
              {enemy.description}
            </p>
          )}
        </div>
        <span className="px-2 py-0.5 bg-[#000000] text-[#FFFFFF] font-[var(--font-display)] text-xs font-bold uppercase tracking-widest shrink-0">
          Раунд {round}
        </span>
      </header>

      {/* Одноколоночные карточки Героя и Врага */}
      <div className="flex flex-col gap-2">
        {/* Карточка Противника */}
        <div className="bg-[#F2F2F2] border-2 border-[#000000] p-2.5">
          <div className="flex items-center justify-between gap-2 border-b border-[#D9D9D9] pb-1 mb-1.5">
            <span className="font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-[#000000]">
              Противник: {enemy.name}
            </span>
          </div>
          <dl className="grid grid-cols-2 gap-2 text-center font-mono">
            <div className="bg-[#FFFFFF] px-2 py-1.5 border border-[#000000]">
              <dt className="font-[var(--font-display)] text-[11px] uppercase tracking-wider text-[#404040] inline-flex items-center justify-center gap-1">
                <Sword className="w-3.5 h-3.5 stroke-[2.2] text-[#000000] shrink-0" aria-hidden="true" />
                <span>Мастерство</span>
              </dt>
              <dd
                className="text-xl font-bold text-[#000000] tabular-nums"
                data-testid="combat-enemy-skill"
              >
                {enemy.skill}
              </dd>
            </div>
            <div className="bg-[#FFFFFF] px-2 py-1.5 border border-[#000000]">
              <dt className="font-[var(--font-display)] text-[11px] uppercase tracking-wider text-[#404040] inline-flex items-center justify-center gap-1">
                <Heart className="w-3.5 h-3.5 stroke-[2.2] text-[#000000] shrink-0" aria-hidden="true" />
                <span>Выносливость</span>
              </dt>
              <dd
                className="text-xl font-bold text-[#000000] tabular-nums"
                data-testid="combat-enemy-stamina"
              >
                {enemy.stamina}/{enemy.maxStamina}
              </dd>
            </div>
          </dl>
        </div>

        {/* Карточка Героя */}
        <div className="bg-[#FFFFFF] border-2 border-[#000000] p-2.5">
          <div className="font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-[#404040] border-b border-[#D9D9D9] pb-1 mb-1.5">
            Странствующий герой (Вы)
          </div>
          <dl className="grid grid-cols-3 gap-1.5 text-center font-mono">
            <div className="bg-[#F2F2F2] px-1.5 py-1 border border-[#000000]">
              <dt className="font-[var(--font-display)] text-[10px] uppercase tracking-wider text-[#404040]">
                Мастерство
              </dt>
              <dd className="text-lg font-bold text-[#000000] tabular-nums">
                {hero.skill.current}
              </dd>
            </div>
            <div className="bg-[#F2F2F2] px-1.5 py-1 border border-[#000000]">
              <dt className="font-[var(--font-display)] text-[10px] uppercase tracking-wider text-[#404040]">
                Выносливость
              </dt>
              <dd
                className="text-lg font-bold text-[#000000] tabular-nums"
                data-testid="combat-hero-stamina"
              >
                {hero.stamina.current}/{hero.stamina.max}
              </dd>
            </div>
            <div className="bg-[#F2F2F2] px-1.5 py-1 border border-[#000000]">
              <dt className="font-[var(--font-display)] text-[10px] uppercase tracking-wider text-[#404040]">
                Удача
              </dt>
              <dd className="text-lg font-bold text-[#000000] tabular-nums">
                {hero.luck.current}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Одноразовые боевые свитки */}
      {status === 'ongoing' && !isHeroDead && !isEnemyDefeated && (
        <div
          className="bg-[#F2F2F2] border-2 border-[#000000] p-2.5 space-y-2"
          data-testid="combat-scrolls-section"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-1">
            <span className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#000000] font-bold">
              Боевые свитки ({availableScrolls.length})
            </span>
            <span className="text-xs italic text-[#404040]">
              1 раунд · без промаха · одноразовый
            </span>
          </div>

          {availableScrolls.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              {availableScrolls.map((scroll, idx) => (
                <button
                  key={`${scroll.name}-${idx}`}
                  type="button"
                  onClick={() => onUseCombatScroll?.(scroll.name)}
                  data-testid={`use-combat-scroll-${scroll.id}`}
                  className="w-full min-h-12 px-3 py-2 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] cursor-pointer text-left flex flex-wrap items-center justify-between gap-1.5"
                >
                  <span className="font-[var(--font-display)] text-xs uppercase tracking-wider font-bold">
                    ✦ {scroll.name}
                  </span>
                  <span className="font-mono text-xs text-[#404040]">
                    [{scroll.effectSummary}]
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-xs italic text-[#404040]">
              В рюкзаке пока нет боевых свитков.
            </p>
          )}
        </div>
      )}

      {/* Мгновенные результаты бросков последнего раунда */}
      {lastRound && (
        <div className="space-y-2 pt-2 border-t-2 border-[#000000]">
          {!lastRound.scrollUsed && (
            <div className="flex flex-col gap-2">
              <DiceRoller
                dice={lastRound.heroRoll}
                modifier={hero.skill.current}
                total={lastRound.heroAttackStrength}
                label="Ваш удар"
                size="sm"
                rollKey={`hero-round-${lastRound.round}`}
              />
              <DiceRoller
                dice={lastRound.enemyRoll}
                modifier={enemy.skill}
                total={lastRound.enemyAttackStrength}
                label="Удар врага"
                size="sm"
                rollKey={`enemy-round-${lastRound.round}`}
              />
            </div>
          )}

          <div className="px-3 py-2 border-2 border-[#000000] bg-[#F2F2F2] text-sm font-bold text-[#000000]">
            {lastRound.summary}
          </div>
        </div>
      )}

      {/* Кнопки управления боем */}
      {status === 'ongoing' && !isHeroDead && !isEnemyDefeated && (
        <div className="pt-2 border-t-2 border-[#000000] flex flex-col gap-2">
          <button
            type="button"
            onClick={onResolveRound}
            data-testid="combat-resolve-round-button"
            className="w-full h-[54px] px-4 bg-[#EAEAEA] text-[#000000] border-4 border-double border-[#000000] font-[var(--font-display)] text-sm font-bold uppercase tracking-widest cursor-pointer whitespace-nowrap"
          >
            {round === 0 ? '► Провести первый раунд боя' : '► Провести раунд боя'}
          </button>

          {canTestLuckThisRound && hero.luck.current > 0 && lastRound && (
            <button
              type="button"
              onClick={onTestLuckInCombat}
              data-testid="combat-test-luck-button"
              className="w-full min-h-12 px-4 py-2 bg-[#FFFFFF] text-[#000000] border-2 border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer text-center"
            >
              {lastRound.outcome === 'hero_hit'
                ? `Испытать Удачу: усилить удар до 4 (Удача: ${hero.luck.current})`
                : `Испытать Удачу: снизить рану до 1 (Удача: ${hero.luck.current})`}
            </button>
          )}
        </div>
      )}

      {/* Финал схватки: Победа */}
      {isEnemyDefeated && !isHeroDead && (
        <div className="pt-2 border-t-2 border-[#000000]">
          <div className="bg-[#F2F2F2] border-4 border-double border-[#000000] p-3 flex flex-col gap-2.5 text-center">
            <div className="font-[var(--font-display)] text-xs uppercase tracking-widest text-[#404040] font-bold">
              Исход поединка
            </div>
            <h3 className="font-[var(--font-display)] text-xl font-bold uppercase text-[#000000]">
              {enemy.name} повержен!
            </h3>
            <button
              type="button"
              onClick={() => onProceedAfterVictory(victoryTargetParagraph)}
              disabled={isLoadingNextParagraph}
              data-testid="combat-proceed-victory-button"
              className="w-full h-[54px] px-4 bg-[#EAEAEA] text-[#000000] border-4 border-double border-[#000000] font-[var(--font-display)] text-sm font-bold uppercase tracking-widest disabled:bg-[#F2F2F2] disabled:text-[#404040] disabled:border-[#D9D9D9] cursor-pointer whitespace-nowrap"
            >
              {isLoadingNextParagraph
                ? `Печатается § ${victoryTargetParagraph}...`
                : `► Продолжить путь → § ${victoryTargetParagraph}`}
            </button>
          </div>
        </div>
      )}

      {/* Финал схватки: Гибель */}
      {isHeroDead && (
        <div className="pt-2 border-t-2 border-[#000000]">
          <div className="bg-[#F2F2F2] border-4 border-double border-[#000000] p-3 flex flex-col gap-2.5 text-center">
            <div className="font-[var(--font-display)] text-xs uppercase tracking-widest text-[#404040] font-bold">
              Выносливость упала до нуля
            </div>
            <h3 className="font-[var(--font-display)] text-xl font-bold uppercase text-[#000000]">
              Вы пали в бою с «{enemy.name}»
            </h3>
            <div className="flex flex-col gap-2">
              {onOpenBookmarks && (
                <button
                  type="button"
                  onClick={onOpenBookmarks}
                  className="w-full min-h-12 px-4 py-2 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer"
                >
                  Загрузить закладку
                </button>
              )}
              <button
                type="button"
                onClick={onRestartAfterDefeat}
                className="w-full h-[54px] px-4 bg-[#EAEAEA] text-[#000000] border-4 border-double border-[#000000] font-[var(--font-display)] text-sm font-bold uppercase tracking-widest cursor-pointer"
              >
                ► Начать книгу заново
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
