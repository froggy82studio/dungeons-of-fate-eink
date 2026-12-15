/**
 * Компонент пошагового боя «Лист схватки» для E-Ink ридеров (Задачи T016, T181).
 * Оформлен в строгой монохромной палитре (#FFFFFF / #F2F2F2 / #000000) без анимаций и теней,
 * с крупными кнопками (>= 48px) и поддержкой аппаратного фокуса переходов.
 */

import { Heart, Shield, Sparkles, Sword } from 'lucide-react';
import type {
  CombatState,
  HeroEquipmentSlots,
  HeroOriginId,
  HeroStats,
  InventoryItem,
} from '../types/game';
import {
  computeEquipmentBonuses,
  ENEMY_TRAIT_INFO,
  FLEE_COMBAT_STAMINA_PENALTY,
  formatConsumableEffectSummary,
  getCombatScrollsFromInventory,
  hasClue,
  HERO_ORIGINS,
  resolveConsumableEffects,
} from '../utils/gameEngine';
import { DiceRoller } from './DiceRoller';

export interface CombatSheetProps {
  readonly hero: HeroStats;
  readonly combat: CombatState;
  readonly inventory?: readonly InventoryItem[];
  readonly equippedGear?: HeroEquipmentSlots;
  readonly heroOrigin?: HeroOriginId;
  readonly clues?: readonly string[];
  readonly canLuckyRerollRound?: boolean;
  readonly isLoadingNextParagraph?: boolean;
  readonly onResolveRound: () => void;
  readonly onTestLuckInCombat: () => void;
  readonly onUseCombatScroll?: (scrollName: string) => void;
  readonly onUseConsumableItem?: (itemName: string) => void;
  readonly onFleeCombat?: () => void;
  readonly onProceedAfterFlee?: (targetParagraph: number) => void;
  readonly onLuckyRerollRound?: () => void;
  readonly onProceedAfterVictory: (targetParagraph: number) => void;
  readonly onRestartAfterDefeat: () => void;
  readonly onOpenBookmarks?: () => void;
}

export function CombatSheet({
  hero,
  combat,
  inventory = [],
  equippedGear,
  heroOrigin = 'duelist',
  clues = [],
  canLuckyRerollRound = false,
  isLoadingNextParagraph = false,
  onResolveRound,
  onTestLuckInCombat,
  onUseCombatScroll,
  onUseConsumableItem,
  onFleeCombat,
  onProceedAfterFlee,
  onLuckyRerollRound,
  onProceedAfterVictory,
  onRestartAfterDefeat,
  onOpenBookmarks,
}: CombatSheetProps) {
  const { enemy, round, history, canTestLuckThisRound, status, victoryTargetParagraph } =
    combat;
  const lastRound = history.length > 0 ? history[history.length - 1] : null;
  const isHeroDead = hero.stamina.current <= 0 || status === 'defeat';
  const isEnemyDefeated = enemy.stamina <= 0 || status === 'victory';
  const hasFled = status === 'fled' && !isHeroDead;
  const availableScrolls = getCombatScrollsFromInventory(inventory);
  const combatConsumables = inventory
    .map((item) => {
      const effect = resolveConsumableEffects(item);
      if (!effect || !effect.combatUsable) return null;
      const canHeal =
        ((effect.staminaDelta ?? 0) > 0 && hero.stamina.current < hero.stamina.max) ||
        ((effect.luckDelta ?? 0) > 0 && hero.luck.current < hero.luck.max) ||
        ((effect.skillDelta ?? 0) > 0 && hero.skill.current < hero.skill.max);
      return { item, effect, canHeal };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  const equipBonuses = computeEquipmentBonuses(inventory, equippedGear);
  const unarmedPenalty =
    equippedGear && equippedGear.weapon === null ? -1 : 0;
  const originInfo = HERO_ORIGINS[heroOrigin] ?? HERO_ORIGINS.duelist;
  const duelistActiveNow = originInfo.firstRoundAttackBonus > 0 && round === 0;
  const weaknessClueName = enemy.weaknessClue?.trim();
  const weaknessClueActive = Boolean(
    weaknessClueName && hasClue(clues, weaknessClueName),
  );
  const clueVulnerabilityBonus = weaknessClueActive ? 1 : 0;
  const adaptationBonus = Math.max(0, Math.round(combat.adaptationBonus ?? 0));
  const lastRoundHeroModifier = lastRound
    ? lastRound.heroAttackStrength - (lastRound.heroRoll[0] + lastRound.heroRoll[1])
    : hero.skill.current;
  const lastRoundEnemyModifier = lastRound
    ? lastRound.enemyAttackStrength - (lastRound.enemyRoll[0] + lastRound.enemyRoll[1])
    : enemy.skill;

  const traitInfo = enemy.trait ? ENEMY_TRAIT_INFO[enemy.trait] : null;
  const canFleeNow = enemy.canFlee !== false && Boolean(onFleeCombat);
  const fleeTarget = enemy.fleeTargetParagraph ?? victoryTargetParagraph;
  const showLuckyReroll =
    canLuckyRerollRound &&
    Boolean(onLuckyRerollRound) &&
    status === 'ongoing' &&
    Boolean(lastRound) &&
    !lastRound?.scrollUsed &&
    !lastRound?.luckTested;

  return (
    <section
      className="bg-[#FFFFFF] border-4 border-double border-[#000000] p-2.5 flex flex-col justify-between gap-2"
      aria-labelledby="combat-sheet-heading"
      data-testid="combat-sheet"
    >
      {/* Шапка Листа схватки */}
      <header className="flex flex-wrap items-baseline justify-between gap-1.5 pb-1.5 border-b-2 border-[#000000]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <h2
              id="combat-sheet-heading"
              className="font-[var(--font-display)] text-base font-bold uppercase tracking-wider text-[#000000] break-words"
            >
              Лист схватки: {enemy.name}
            </h2>
            {traitInfo && (
              <span
                title={traitInfo.description}
                data-testid="combat-enemy-trait"
                className="px-1.5 py-0.5 bg-[#000000] text-[#FFFFFF] font-[var(--font-display)] text-[10px] uppercase tracking-wider shrink-0"
              >
                {traitInfo.label}
              </span>
            )}
          </div>
          {enemy.description && (
            <p className="text-[11px] italic text-[#404040] mt-0.5 leading-snug">
              {enemy.description}
            </p>
          )}
          {traitInfo && (
            <p className="text-[11px] text-[#000000] font-semibold mt-0.5 leading-snug">
              Особенность: {traitInfo.description}
            </p>
          )}
          {weaknessClueActive && weaknessClueName && (
            <p
              data-testid="combat-weakness-active"
              className="text-[11px] text-[#000000] font-bold mt-0.5 leading-snug"
            >
              ✦ Уязвимость «{weaknessClueName}»: +1 к атаке героя, броня и регенерация врага сняты.
            </p>
          )}
        </div>
        <span className="font-[var(--font-display)] text-xs font-bold uppercase tracking-[0.16em] text-[#000000] border border-[#000000] bg-[#F2F2F2] px-2 py-0.5 shrink-0">
          Раунд {round}
        </span>
      </header>

      {/* Сравнительные карточки Героя и Врага */}
      <div className="grid grid-cols-1 gap-2 min-w-0">
        {/* Карточка Героя */}
        <div className="bg-[#FFFFFF] border-2 border-[#000000] p-2 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#000000] pb-1 mb-1">
            <span className="font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider text-[#000000]">
              Странствующий герой ({originInfo.shortLabel})
            </span>
            {(equipBonuses.attackBonus > 0 ||
              equipBonuses.armorBonus > 0 ||
              unarmedPenalty < 0 ||
              duelistActiveNow ||
              weaknessClueActive ||
              adaptationBonus > 0) && (
              <span
                data-testid="combat-hero-bonuses"
                className="inline-flex flex-wrap items-center gap-1.5 font-mono text-[10px] font-bold text-[#000000]"
              >
                {unarmedPenalty < 0 && (
                  <span
                    title="Вы безоружны (-1 к силе удара до обретения нового оружия)"
                    className="inline-flex items-center gap-0.5 underline"
                  >
                    Безоружен ({unarmedPenalty})
                  </span>
                )}
                {(equipBonuses.attackBonus > 0 ||
                  duelistActiveNow ||
                  weaknessClueActive ||
                  adaptationBonus > 0) && (
                  <span className="inline-flex items-center gap-0.5">
                    <Sword className="w-3 h-3 shrink-0 text-[#000000]" aria-hidden="true" />+
                    {equipBonuses.attackBonus +
                      (duelistActiveNow ? originInfo.firstRoundAttackBonus : 0) +
                      clueVulnerabilityBonus +
                      adaptationBonus}
                  </span>
                )}
                {adaptationBonus > 0 && (
                  <span
                    title="Вы изучили манеру боя противника"
                    data-testid="combat-adaptation-badge"
                    className="text-[#000000]"
                  >
                    Пристрелка +{adaptationBonus}
                  </span>
                )}
                {equipBonuses.armorBonus > 0 && (
                  <span className="inline-flex items-center gap-0.5">
                    <Shield className="w-3 h-3 shrink-0 text-[#000000]" aria-hidden="true" />+
                    {equipBonuses.armorBonus}
                  </span>
                )}
              </span>
            )}
          </div>
          <dl className="grid grid-cols-3 gap-1.5 text-center font-mono min-w-0">
            <div className="bg-[#F2F2F2] px-1.5 py-1 border border-[#000000] min-w-0">
              <dt className="font-[var(--font-display)] text-[10px] uppercase tracking-[0.04em] text-[#404040]">
                Мастерство
              </dt>
              <dd className="text-base font-bold text-[#000000] tabular-nums">
                {hero.skill.current}
              </dd>
            </div>
            <div className="bg-[#F2F2F2] px-1.5 py-1 border border-[#000000] min-w-0">
              <dt className="font-[var(--font-display)] text-[10px] uppercase tracking-[0.04em] text-[#000000] font-bold">
                Выносливость
              </dt>
              <dd
                className="text-base font-bold text-[#000000] tabular-nums"
                data-testid="combat-hero-stamina"
              >
                {hero.stamina.current}/{hero.stamina.max}
              </dd>
            </div>
            <div className="bg-[#F2F2F2] px-1.5 py-1 border border-[#000000] min-w-0">
              <dt className="font-[var(--font-display)] text-[10px] uppercase tracking-[0.04em] text-[#404040]">
                Удача
              </dt>
              <dd className="text-base font-bold text-[#000000] tabular-nums">
                {hero.luck.current}
              </dd>
            </div>
          </dl>
        </div>

        {/* Карточка Противника */}
        <div className="bg-[#F2F2F2] border-2 border-[#000000] p-2 min-w-0">
          <div className="flex items-center justify-between gap-2 border-b border-[#000000] pb-1 mb-1 min-w-0">
            <span className="font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider text-[#000000] break-words min-w-0">
              Противник: {enemy.name}
            </span>
          </div>
          <dl className="grid grid-cols-2 gap-1.5 text-center font-mono min-w-0">
            <div className="bg-[#FFFFFF] px-2 py-1 border border-[#000000] min-w-0">
              <dt
                title="Мастерство"
                className="font-[var(--font-display)] text-[10px] uppercase tracking-[0.04em] text-[#404040] inline-flex items-center justify-center gap-1"
              >
                <Sword className="w-3 h-3 stroke-[2.2] text-[#000000] shrink-0" aria-hidden="true" />
                <span>Мастерство</span>
              </dt>
              <dd
                className="text-base font-bold text-[#000000] tabular-nums"
                data-testid="combat-enemy-skill"
              >
                {enemy.skill}
              </dd>
            </div>
            <div className="bg-[#FFFFFF] px-2 py-1 border border-[#000000] min-w-0">
              <dt
                title="Выносливость"
                className="font-[var(--font-display)] text-[10px] uppercase tracking-[0.04em] text-[#000000] font-bold inline-flex items-center justify-center gap-1"
              >
                <Heart className="w-3 h-3 stroke-[2.2] text-[#000000] shrink-0" aria-hidden="true" />
                <span>Выносливость</span>
              </dt>
              <dd
                className="text-base font-bold text-[#000000] tabular-nums"
                data-testid="combat-enemy-stamina"
              >
                {enemy.stamina}/{enemy.maxStamina}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Одноразовые боевые магические свитки */}
      {status === 'ongoing' && !isHeroDead && !isEnemyDefeated && (
        <div
          className="bg-[#F2F2F2] border border-[#000000] px-2.5 py-1.5 space-y-1.5"
          data-testid="combat-scrolls-section"
        >
          {availableScrolls.length > 0 ? (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-[var(--font-display)] text-[11px] uppercase tracking-wider text-[#000000] font-bold">
                  Боевые свитки ({availableScrolls.length}):
                </span>
                <span className="text-[11px] italic text-[#404040]">
                  1 раунд · Без промаха
                </span>
              </div>
              <div className="flex flex-col gap-1.5">
                {availableScrolls.map((scroll, idx) => (
                  <button
                    key={`${scroll.name}-${idx}`}
                    type="button"
                    disabled={isLoadingNextParagraph}
                    onClick={() => onUseCombatScroll?.(scroll.name)}
                    data-testid={`use-combat-scroll-${scroll.id}`}
                    data-eink-choice-available={!isLoadingNextParagraph ? 'true' : undefined}
                    className="w-full min-h-12 px-3 py-2 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed text-left flex flex-wrap items-center justify-between gap-1.5"
                  >
                    <span className="font-[var(--font-display)] text-xs uppercase tracking-wider font-bold">
                      ✦ {scroll.name}
                    </span>
                    <span className="font-mono text-[11px] text-[#404040]">
                      [{scroll.effectSummary}]
                    </span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="flex items-center justify-between gap-2 text-[11px] text-[#404040]">
              <span className="font-[var(--font-display)] uppercase tracking-wider text-[#000000] font-bold">
                Боевые свитки (0)
              </span>
              <span className="italic">нет в рюкзаке</span>
            </div>
          )}

          {combatConsumables.length > 0 && onUseConsumableItem && (
            <div className="pt-1.5 border-t border-[#000000] space-y-1">
              <div className="font-[var(--font-display)] text-[11px] uppercase tracking-wider text-[#000000] font-bold">
                Боевые эликсиры ({combatConsumables.length}):
              </div>
              <div className="flex flex-col gap-1.5">
                {combatConsumables.map(({ item, effect, canHeal }) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!canHeal || isLoadingNextParagraph}
                    onClick={() => onUseConsumableItem(item.name)}
                    data-testid={`combat-use-consumable-${item.id}`}
                    data-eink-choice-available={
                      canHeal && !isLoadingNextParagraph ? 'true' : undefined
                    }
                    className="w-full min-h-11 px-3 py-1.5 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed text-left flex flex-wrap items-center justify-between gap-1.5"
                  >
                    <span className="font-[var(--font-display)] text-xs uppercase tracking-wider font-bold">
                      ► {item.name}
                    </span>
                    <span className="font-mono text-[11px] text-[#404040]">
                      [{formatConsumableEffectSummary(effect)}]
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Результаты последнего раунда */}
      {lastRound && (
        <div className="space-y-1.5 pt-1.5 border-t border-[#000000]">
          {!lastRound.scrollUsed && lastRound.heroAttackStrength > 0 && (
            <div className="grid grid-cols-1 gap-2">
              <DiceRoller
                dice={lastRound.heroRoll}
                modifier={lastRoundHeroModifier}
                total={lastRound.heroAttackStrength}
                label="Ваш удар"
                variant={lastRound.outcome === 'hero_hit' ? 'stamp' : 'ink'}
                size="sm"
                rollKey={`hero-round-${lastRound.round}`}
              />
              <DiceRoller
                dice={lastRound.enemyRoll}
                modifier={lastRoundEnemyModifier}
                total={lastRound.enemyAttackStrength}
                label="Удар врага"
                variant={lastRound.outcome === 'enemy_hit' ? 'wax' : 'ink'}
                size="sm"
                rollKey={`enemy-round-${lastRound.round}`}
              />
            </div>
          )}

          <div className="px-3 py-1.5 border-2 border-[#000000] bg-[#F2F2F2] text-xs font-bold text-[#000000]">
            {lastRound.summary}
          </div>
        </div>
      )}

      {/* Кнопки управления боем */}
      {status === 'ongoing' && !isHeroDead && !isEnemyDefeated && (
        <div className="pt-2 border-t border-[#000000] space-y-2">
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={onResolveRound}
              data-testid="combat-resolve-round-button"
              data-eink-choice-available="true"
              className="w-full px-4 py-2.5 min-h-12 bg-[#EAEAEA] text-[#000000] border-4 border-double border-[#000000] font-[var(--font-display)] text-sm font-bold uppercase tracking-wider cursor-pointer text-center"
            >
              ► {round === 0 ? 'Провести первый раунд боя' : 'Провести раунд боя'}
            </button>

            {canTestLuckThisRound && hero.luck.current > 0 && lastRound && (
              <button
                type="button"
                onClick={onTestLuckInCombat}
                data-testid="combat-test-luck-button"
                data-eink-choice-available="true"
                className="w-full px-4 py-2.5 min-h-12 bg-[#EAEAEA] text-[#000000] border-2 border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer text-center"
              >
                {lastRound.outcome === 'hero_hit'
                  ? `Испытать Удачу: усилить удар до 4 (Удача: ${hero.luck.current})`
                  : `Испытать Удачу: снизить рану до 1 (Удача: ${hero.luck.current})`}
              </button>
            )}

            {showLuckyReroll && (
              <button
                type="button"
                onClick={onLuckyRerollRound}
                data-testid="combat-lucky-reroll-button"
                data-eink-choice-available="true"
                className="w-full px-3.5 py-2 min-h-11 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer inline-flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#000000]" aria-hidden="true" />
                <span>Перебросить раунд (Счастливчик)</span>
              </button>
            )}
          </div>

          <div className="flex flex-col gap-2">
            {canFleeNow ? (
              <button
                type="button"
                onClick={onFleeCombat}
                data-testid="combat-flee-button"
                data-eink-choice-available="true"
                className="w-full px-3.5 py-2 min-h-11 border border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-xs uppercase tracking-wider cursor-pointer text-center"
              >
                Отступить из боя (−{FLEE_COMBAT_STAMINA_PENALTY} Выносливости)
              </button>
            ) : (
              <span className="text-[11px] italic text-[#404040]">
                Отступление из этой схватки невозможно — путь назад отрезан.
              </span>
            )}
          </div>
        </div>
      )}

      {/* Финал схватки: Успешное отступление */}
      {hasFled && (
        <div className="pt-2.5 border-t border-[#000000]" data-testid="combat-fled-banner">
          <div className="bg-[#F2F2F2] border-4 border-double border-[#000000] p-3 flex flex-col gap-3">
            <div>
              <div className="font-[var(--font-display)] text-xs uppercase tracking-widest text-[#404040]">
                Тактическое отступление
              </div>
              <h3 className="font-[var(--font-display)] text-base font-bold uppercase text-[#000000]">
                Вы оторвались от противника «{enemy.name}»
              </h3>
            </div>

            <button
              type="button"
              onClick={() => (onProceedAfterFlee ?? onProceedAfterVictory)(fleeTarget)}
              disabled={isLoadingNextParagraph}
              data-testid="combat-proceed-flee-button"
              data-eink-choice-available="true"
              className="w-full px-5 py-2.5 min-h-12 bg-[#EAEAEA] border-4 border-double border-[#000000] text-[#000000] font-[var(--font-display)] text-sm font-bold uppercase tracking-wider disabled:opacity-50 cursor-pointer text-center"
            >
              {isLoadingNextParagraph
                ? `Печатается § ${fleeTarget}...`
                : `► Уйти от погони → § ${fleeTarget}`}
            </button>
          </div>
        </div>
      )}

      {/* Финал схватки: Победа над противником */}
      {isEnemyDefeated && !isHeroDead && (
        <div className="pt-2.5 border-t border-[#000000]">
          <div className="bg-[#FFFFFF] border-4 border-double border-[#000000] p-3 flex flex-col gap-3">
            <div>
              <div className="font-[var(--font-display)] text-xs uppercase tracking-widest text-[#404040]">
                Исход поединка
              </div>
              <h3 className="font-[var(--font-display)] text-base font-bold uppercase text-[#000000]">
                {combat.enemySurrendered
                  ? `${enemy.name} сломлен и бежал с поля боя!`
                  : `${enemy.name} повержен!`}
              </h3>
            </div>

            <button
              type="button"
              onClick={() => onProceedAfterVictory(victoryTargetParagraph)}
              disabled={isLoadingNextParagraph}
              data-testid="combat-proceed-victory-button"
              data-eink-choice-available="true"
              className="w-full px-5 py-2.5 min-h-12 bg-[#EAEAEA] border-4 border-double border-[#000000] text-[#000000] font-[var(--font-display)] text-sm font-bold uppercase tracking-wider disabled:opacity-50 cursor-pointer text-center"
            >
              {isLoadingNextParagraph
                ? `Печатается § ${victoryTargetParagraph}...`
                : `► Продолжить путь → § ${victoryTargetParagraph}`}
            </button>
          </div>
        </div>
      )}

      {/* Финал схватки: Гибель героя */}
      {isHeroDead && (
        <div className="pt-2.5 border-t border-[#000000]">
          <div className="bg-[#F2F2F2] border-4 border-double border-[#000000] p-3 flex flex-col gap-3">
            <div>
              <div className="font-[var(--font-display)] text-xs font-bold uppercase tracking-widest text-[#000000]">
                Выносливость упала до нуля
              </div>
              <h3 className="font-[var(--font-display)] text-base font-bold uppercase text-[#000000]">
                Вы пали в бою с противником «{enemy.name}»
              </h3>
            </div>
            <div className="flex flex-col gap-2">
              {onOpenBookmarks && (
                <button
                  type="button"
                  onClick={onOpenBookmarks}
                  data-eink-choice-available="true"
                  className="w-full px-4 py-2.5 min-h-12 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer text-center"
                >
                  Загрузить закладку
                </button>
              )}
              <button
                type="button"
                onClick={onRestartAfterDefeat}
                data-eink-choice-available="true"
                className="w-full px-4 py-2.5 min-h-12 bg-[#EAEAEA] border-4 border-double border-[#000000] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer text-center"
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
