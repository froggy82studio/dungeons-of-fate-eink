/**
 * Компонент «Лист приключенца» для E-Ink ридеров (Задачи T017, T181).
 * Оформлен в строгой чёрно-белой палитре (#FFFFFF / #F2F2F2 / #000000) с плотной
 * одноколоночной читабельной вёрсткой для портретного экрана 536×724.
 */

import { Clover, Shield, Sparkles, Sword } from 'lucide-react';
import type {
  DiceLogEntry,
  GamePhase,
  HeroEquipmentSlots,
  HeroOriginId,
  HeroStats,
  InventoryItem,
} from '../types/game';
import {
  computeEquipmentBonuses,
  createDefaultEquippedGear,
  formatConsumableEffectSummary,
  HERO_ORIGINS,
  inferItemModifiers,
  MAX_CHRONICLE_KEY_FACTS,
  MAX_CLUES,
  MAX_EQUIPMENT_ARMOR_BONUS,
  PROVISION_HEAL_AMOUNT,
  resolveConsumableEffects,
} from '../utils/gameEngine';
import { EngravedDieFace } from './DiceRoller';

export interface AdventurerSheetProps {
  readonly hero: HeroStats;
  readonly inventory: readonly InventoryItem[];
  readonly equippedGear?: HeroEquipmentSlots;
  readonly diceLog: readonly DiceLogEntry[];
  readonly phase: GamePhase;
  readonly isCombatOngoing: boolean;
  readonly onConsumeProvision: () => void;
  readonly onUseConsumableItem?: (itemName: string) => void;
  readonly bookTitle?: string;
  readonly heroOrigin?: HeroOriginId;
  readonly originAbilityUsed?: boolean;
  readonly clues?: readonly string[];
  readonly worldAnchorsCount?: number;
  readonly totalWorldAnchors?: number;
  readonly keyFactsCount?: number;
  readonly onOpenChronicle?: () => void;
}

function EngravedSwordIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="w-4 h-4 shrink-0 text-[#000000]"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M19 3L9 13" />
      <path d="M19 3l-2.5 5L11 13.5" />
      <path d="M19 3l-5 2.5L8.5 11" />
      <path d="M6.5 11.5l6 6" />
      <path d="M4.5 19.5l3.5-3.5" />
      <path d="M3.5 18.5l2 2" />
    </svg>
  );
}

function EngravedArmorIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="w-4 h-4 shrink-0 text-[#000000]"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M7 4l2.5 2h5L17 4l3 3-2 4v8H6v-8L4 7l3-3z" />
      <path d="M12 6v13" />
      <path d="M8.5 10.5h7" />
    </svg>
  );
}

function EngravedBackpackIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="w-4 h-4 shrink-0 text-[#000000]"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 6V5a3 3 0 0 1 6 0v1" />
      <rect x="6" y="6" width="12" height="14" rx="2" />
      <path d="M6 11h12" />
      <rect x="9" y="13" width="6" height="4" />
    </svg>
  );
}

function EngravedFlaskIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="w-4 h-4 shrink-0 text-[#000000]"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10 3h4" />
      <path d="M10.5 3v3.5L7 10.5A5.5 5.5 0 0 0 6 14a6 6 0 0 0 12 0 5.5 5.5 0 0 0-1-3.5l-3.5-4V3" />
      <path d="M8.5 14h7" />
    </svg>
  );
}

export function AdventurerSheet({
  hero,
  inventory,
  equippedGear,
  diceLog,
  phase,
  isCombatOngoing,
  onConsumeProvision,
  onUseConsumableItem,
  bookTitle,
  heroOrigin = 'duelist',
  originAbilityUsed = false,
  clues = [],
  worldAnchorsCount = 0,
  totalWorldAnchors,
  keyFactsCount = 0,
  onOpenChronicle,
}: AdventurerSheetProps) {
  const isInCombat = phase === 'combat' || isCombatOngoing;
  const isStaminaFull = hero.stamina.current >= hero.stamina.max;
  const isHeroAlive = hero.stamina.current > 0;
  const canEatProvision =
    !isInCombat &&
    isHeroAlive &&
    hero.provisions > 0 &&
    !isStaminaFull;

  const gear = equippedGear ?? createDefaultEquippedGear();
  const originInfo = HERO_ORIGINS[heroOrigin] ?? HERO_ORIGINS.duelist;
  const equipBonuses = computeEquipmentBonuses(inventory, gear);
  const isUnarmed = gear.weapon === null;
  const hasAnyActiveModifier =
    isUnarmed ||
    equipBonuses.attackBonus > 0 ||
    equipBonuses.armorBonus > 0 ||
    equipBonuses.luckThresholdBonus > 0 ||
    originInfo.firstRoundAttackBonus > 0 ||
    originInfo.skillCheckBonus > 0 ||
    originInfo.hasRerollAbility;

  const armorLabel =
    gear.armor && gear.shield
      ? `${gear.armor} + ${gear.shield}`
      : gear.armor ?? gear.shield ?? 'Без брони';
  const weaponBonus = gear.weapon
    ? ((gear.weaponModifiers ?? inferItemModifiers(gear.weapon))?.attackBonus ?? 0)
    : 0;
  const armorSlotBonus = gear.armor
    ? ((gear.armorModifiers ?? inferItemModifiers(gear.armor))?.armorBonus ?? 0)
    : 0;
  const shieldSlotBonus = gear.shield
    ? ((gear.shieldModifiers ?? inferItemModifiers(gear.shield))?.armorBonus ?? 0)
    : 0;
  const defenseBonus = Math.min(
    MAX_EQUIPMENT_ARMOR_BONUS,
    armorSlotBonus + shieldSlotBonus,
  );
  const isNearClueCap = clues.length >= MAX_CLUES - 2;
  const anchorsCounterText =
    typeof totalWorldAnchors === 'number' && totalWorldAnchors > 0
      ? `${worldAnchorsCount}/${Math.max(worldAnchorsCount, totalWorldAnchors)}`
      : `${worldAnchorsCount}`;

  let provisionHint = `+${PROVISION_HEAL_AMOUNT} Выносливости вне боя`;
  if (isInCombat) {
    provisionHint = 'Недоступно во время схватки';
  } else if (hero.provisions <= 0) {
    provisionHint = 'Запасы провизии иссякли';
  } else if (isStaminaFull) {
    provisionHint = 'Выносливость на максимуме';
  }

  return (
    <aside
      className="bg-[#FFFFFF] border-4 border-double border-[#000000] p-3 flex flex-col justify-between gap-2.5"
      aria-label="Лист приключенца"
      data-testid="adventurer-sheet"
    >
      <div className="space-y-2 shrink-0">
        {bookTitle && (
          <div
            data-testid="adventurer-sheet-book-title"
            className="pb-1.5 border-b border-[#000000] text-center"
          >
            <div className="font-[var(--font-display)] text-[10px] uppercase tracking-[0.18em] text-[#404040]">
              Текущая книга-игра
            </div>
            <div className="font-[var(--font-display)] text-sm font-bold uppercase tracking-wider text-[#000000] leading-snug break-words mt-0.5">
              «{bookTitle}»
            </div>
          </div>
        )}

        <header className="flex flex-wrap items-center justify-between gap-1.5 pb-1.5 border-b-2 border-[#000000]">
          <h2 className="font-[var(--font-display)] text-lg font-bold uppercase tracking-wider text-[#000000] leading-tight">
            Лист приключенца
          </h2>
          <span
            title={originInfo.bonusSummary}
            data-testid="sheet-hero-origin-badge"
            className="px-2 py-0.5 bg-[#EAEAEA] border border-[#000000] font-[var(--font-display)] text-[10px] uppercase tracking-wider text-[#000000] font-bold shrink-0"
          >
            {originInfo.shortLabel}
          </span>
        </header>

        {/* Основные характеристики */}
        <section aria-label="Характеристики героя">
          <div className="grid grid-cols-3 gap-1.5">
            <div className="bg-[#FFFFFF] border-2 border-[#000000] p-1.5 text-center min-w-0">
              <div className="font-[var(--font-display)] text-[10px] uppercase tracking-[0.04em] text-[#000000] border-b border-[#000000] pb-0.5">
                Мастерство
              </div>
              <div
                className="font-mono text-xl font-bold text-[#000000] tabular-nums mt-0.5 leading-tight"
                data-testid="sheet-skill-value"
              >
                {hero.skill.current}
              </div>
              <div className="font-mono text-[10px] text-[#404040] tabular-nums">
                Нач.: {hero.skill.max}
              </div>
            </div>

            <div className="bg-[#F2F2F2] border-2 border-[#000000] p-1.5 text-center min-w-0">
              <div className="font-[var(--font-display)] text-[10px] font-bold uppercase tracking-[0.04em] text-[#000000] border-b border-[#000000] pb-0.5">
                Выносливость
              </div>
              <div
                className="font-mono text-xl font-bold text-[#000000] tabular-nums mt-0.5 leading-tight"
                data-testid="sheet-stamina-value"
              >
                {hero.stamina.current}
              </div>
              <div className="font-mono text-[10px] text-[#404040] tabular-nums">
                Нач.: {hero.stamina.max}
              </div>
            </div>

            <div className="bg-[#FFFFFF] border-2 border-[#000000] p-1.5 text-center min-w-0">
              <div className="font-[var(--font-display)] text-[10px] uppercase tracking-[0.04em] text-[#000000] border-b border-[#000000] pb-0.5">
                Удача
              </div>
              <div
                className="font-mono text-xl font-bold text-[#000000] tabular-nums mt-0.5 leading-tight"
                data-testid="sheet-luck-value"
              >
                {hero.luck.current}
              </div>
              <div className="font-mono text-[10px] text-[#404040] tabular-nums">
                Нач.: {hero.luck.max}
              </div>
            </div>
          </div>

          {hasAnyActiveModifier && (
            <div
              data-testid="sheet-equipment-bonuses"
              className="mt-1.5 bg-[#F2F2F2] border border-[#000000] px-2 py-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] font-mono text-[#000000]"
            >
              {isUnarmed && (
                <span className="inline-flex items-center gap-1 font-bold underline">
                  <Sword className="w-3 h-3 shrink-0" aria-hidden="true" />
                  −1 Атака (безоружен)
                </span>
              )}
              {equipBonuses.attackBonus > 0 && (
                <span className="inline-flex items-center gap-1 font-bold">
                  <Sword className="w-3 h-3 shrink-0" aria-hidden="true" />
                  +{equipBonuses.attackBonus} Атака
                </span>
              )}
              {equipBonuses.armorBonus > 0 && (
                <span className="inline-flex items-center gap-1 font-bold">
                  <Shield className="w-3 h-3 shrink-0" aria-hidden="true" />
                  +{equipBonuses.armorBonus} Защита
                </span>
              )}
              {equipBonuses.luckThresholdBonus > 0 && (
                <span className="inline-flex items-center gap-1 font-bold">
                  <Clover className="w-3 h-3 shrink-0" aria-hidden="true" />
                  +{equipBonuses.luckThresholdBonus} Порог Удачи
                </span>
              )}
              {originInfo.firstRoundAttackBonus > 0 && (
                <span className="inline-flex items-center gap-1 text-[#404040]">
                  <Sword className="w-3 h-3 shrink-0" aria-hidden="true" />
                  +{originInfo.firstRoundAttackBonus} (1-й раунд)
                </span>
              )}
              {originInfo.skillCheckBonus > 0 && (
                <span className="inline-flex items-center gap-1 text-[#000000]">
                  +{originInfo.skillCheckBonus} к Маст. (Следопыт)
                </span>
              )}
              {originInfo.hasRerollAbility && (
                <span
                  data-testid="sheet-lucky-reroll-status"
                  className={`inline-flex items-center gap-1 font-bold ${
                    originAbilityUsed ? 'text-[#404040] line-through' : 'text-[#000000]'
                  }`}
                >
                  <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
                  {originAbilityUsed ? 'Переброс использован' : 'Переброс: готов'}
                </span>
              )}
            </div>
          )}
        </section>

        {/* Снаряжение и выкладка */}
        <section
          aria-label="Снаряжение и выкладка"
          data-testid="sheet-equipped-gear"
          className="bg-[#FFFFFF] border border-[#000000] px-2.5 py-2 space-y-1.5"
        >
          <div className="flex items-center justify-between border-b border-[#000000] pb-0.5">
            <span className="font-[var(--font-display)] text-[10px] uppercase tracking-wider text-[#000000] font-bold">
              Снаряжение и выкладка
            </span>
            <span className="font-mono text-[10px] text-[#404040]">
              при себе
            </span>
          </div>

          <div className="grid grid-cols-1 gap-1.5 text-xs leading-tight">
            <div
              className="flex items-center gap-2 min-w-0"
              data-testid="sheet-gear-weapon"
            >
              <EngravedSwordIcon />
              <span className="text-[10px] uppercase tracking-wider text-[#404040] font-[var(--font-display)] shrink-0">
                Оружие:
              </span>
              <span
                className={`min-w-0 break-words ${
                  isUnarmed ? 'font-bold underline text-[#000000]' : 'font-semibold text-[#000000]'
                }`}
              >
                {gear.weapon ?? 'Безоружен (−1)'}
              </span>
              {weaponBonus > 0 && (
                <span
                  data-testid="sheet-gear-weapon-bonus"
                  className="shrink-0 font-mono text-[11px] font-bold text-[#000000] tabular-nums"
                >
                  (+{weaponBonus})
                </span>
              )}
            </div>

            <div
              className="flex items-center gap-2 min-w-0"
              data-testid="sheet-gear-armor"
            >
              <EngravedArmorIcon />
              <span className="text-[10px] uppercase tracking-wider text-[#404040] font-[var(--font-display)] shrink-0">
                Защита:
              </span>
              <span className="min-w-0 break-words font-semibold text-[#000000]">
                {armorLabel}
              </span>
              {defenseBonus > 0 && (
                <span
                  data-testid="sheet-gear-armor-bonus"
                  className="shrink-0 font-mono text-[11px] font-bold text-[#000000] tabular-nums"
                >
                  (+{defenseBonus})
                </span>
              )}
            </div>

            <div
              className="flex items-center gap-2 min-w-0"
              data-testid="sheet-gear-kit"
            >
              <div className="flex items-center gap-0.5 shrink-0">
                <EngravedBackpackIcon />
                <EngravedFlaskIcon />
              </div>
              <span className="text-[10px] uppercase tracking-wider text-[#404040] font-[var(--font-display)] shrink-0">
                Выкладка:
              </span>
              <div className="font-medium text-[#000000]">
                <span className={!gear.hasBackpack ? 'line-through text-[#404040]' : ''}>
                  Рюкзак
                </span>
                {' · '}
                <span className={!gear.hasFlask ? 'line-through text-[#404040]' : ''}>
                  Фляга
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Золото и провизия */}
        <section
          aria-label="Золото и провизия"
          className="pt-1.5 border-t border-[#000000] space-y-1.5"
        >
          <div className="grid grid-cols-2 gap-1.5 font-mono">
            <div className="bg-[#F2F2F2] border border-[#000000] px-2.5 py-1 flex items-center justify-between whitespace-nowrap text-xs">
              <span className="font-[var(--font-display)] text-[11px] uppercase tracking-wider text-[#404040]">
                Золото:
              </span>
              <span
                className="text-xs font-bold text-[#000000] tabular-nums"
                data-testid="sheet-gold-value"
              >
                {hero.gold} зол.
              </span>
            </div>

            <div className="bg-[#F2F2F2] border border-[#000000] px-2.5 py-1 flex items-center justify-between whitespace-nowrap text-xs">
              <span className="font-[var(--font-display)] text-[11px] uppercase tracking-wider text-[#404040]">
                Провизия:
              </span>
              <span
                className="text-xs font-bold text-[#000000] tabular-nums"
                data-testid="sheet-provisions-value"
              >
                {hero.provisions} порц.
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onConsumeProvision}
            disabled={!canEatProvision}
            data-testid="consume-provision-button"
            className="w-full px-3 py-2 min-h-12 bg-[#EAEAEA] text-[#000000] border-2 border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider disabled:bg-[#F2F2F2] disabled:text-[#404040] disabled:border-[#404040] disabled:cursor-not-allowed cursor-pointer text-center leading-snug"
          >
            Съесть провизию (+{PROVISION_HEAL_AMOUNT} Выносливости)
          </button>
          <p className="text-[11px] text-[#404040] text-center leading-tight">
            {provisionHint}
          </p>
        </section>

        {/* Хроника и улики */}
        <section
          aria-labelledby="clues-heading"
          data-testid="sheet-clues-section"
          className="pt-1.5 border-t border-[#000000]"
        >
          {onOpenChronicle ? (
            <button
              type="button"
              onClick={onOpenChronicle}
              data-testid="sheet-chronicle-trigger"
              className="w-full text-left bg-[#F2F2F2] border-2 border-[#000000] px-2.5 py-2 min-h-11 cursor-pointer space-y-1"
            >
              <div className="flex items-baseline justify-between gap-2">
                <h3
                  id="clues-heading"
                  className="font-[var(--font-display)] text-[11px] uppercase tracking-wider text-[#000000] font-bold"
                >
                  Хроника и улики
                </h3>
                <span className="font-[var(--font-display)] text-[10px] uppercase tracking-wider text-[#000000] font-bold whitespace-nowrap shrink-0 underline">
                  Открыть →
                </span>
              </div>

              <div
                data-testid="sheet-chronicle-counters"
                className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-[#404040] tabular-nums"
              >
                <span className={isNearClueCap ? 'text-[#000000] font-bold underline' : undefined}>
                  Улики: {clues.length}/{MAX_CLUES}
                </span>
                <span aria-hidden="true">·</span>
                <span>Якоря: {anchorsCounterText}</span>
                <span aria-hidden="true">·</span>
                <span>
                  Факты: {keyFactsCount}/{MAX_CHRONICLE_KEY_FACTS}
                </span>
              </div>

              {clues.length === 0 ? (
                <p className="text-[11px] italic text-[#404040] leading-snug">
                  Тайные слова и зацепки пока не найдены.
                </p>
              ) : (
                <ul
                  className="flex flex-wrap gap-1 pt-0.5"
                  data-testid="sheet-clues-list"
                >
                  {clues.map((clue) => (
                    <li
                      key={clue}
                      className="px-1.5 py-0.5 bg-[#FFFFFF] border border-[#000000] font-mono text-[10px] text-[#000000]"
                    >
                      ✦ {clue}
                    </li>
                  ))}
                </ul>
              )}
            </button>
          ) : (
            <div className="space-y-1">
              <h3
                id="clues-heading"
                className="font-[var(--font-display)] text-[11px] uppercase tracking-wider text-[#000000] font-bold"
              >
                Хроника и улики
              </h3>

              <div
                data-testid="sheet-chronicle-counters"
                className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-[#404040] tabular-nums"
              >
                <span className={isNearClueCap ? 'text-[#000000] font-bold underline' : undefined}>
                  Улики: {clues.length}/{MAX_CLUES}
                </span>
                <span aria-hidden="true">·</span>
                <span>Якоря: {anchorsCounterText}</span>
                <span aria-hidden="true">·</span>
                <span>
                  Факты: {keyFactsCount}/{MAX_CHRONICLE_KEY_FACTS}
                </span>
              </div>

              {clues.length === 0 ? (
                <p className="text-[11px] italic text-[#404040] bg-[#F2F2F2] border border-[#000000] px-2 py-1">
                  Тайные слова и зацепки пока не найдены.
                </p>
              ) : (
                <ul
                  className="flex flex-wrap gap-1"
                  data-testid="sheet-clues-list"
                >
                  {clues.map((clue) => (
                    <li
                      key={clue}
                      className="px-1.5 py-0.5 bg-[#FFFFFF] border border-[#000000] font-mono text-[10px] text-[#000000]"
                    >
                      ✦ {clue}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Рюкзак и Журнал бросков */}
      <div className="pt-1.5 border-t border-[#000000] flex flex-col gap-2.5">
        <section aria-labelledby="backpack-heading" className="flex flex-col">
          <div className="flex items-baseline justify-between mb-1 shrink-0">
            <h3
              id="backpack-heading"
              className="font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-[#000000]"
            >
              Рюкзак и находки
            </h3>
            <span className="font-mono text-[11px] text-[#404040] tabular-nums">
              {inventory.length} предм.
            </span>
          </div>

          {inventory.length === 0 ? (
            <p
              className="text-xs italic text-[#404040] bg-[#F2F2F2] border border-[#000000] p-2.5"
              data-testid="sheet-empty-backpack-note"
            >
              В рюкзаке пока нет особых находок.
            </p>
          ) : (
            <ul
              className="bg-[#FFFFFF] border border-[#000000] divide-y divide-[#000000] text-xs"
              data-testid="sheet-inventory-list"
            >
              {inventory.map((item, idx) => {
                const itemMods = item.modifiers ?? inferItemModifiers(item.name);
                const consumableEffect = resolveConsumableEffects(item);
                const canUseConsumable = Boolean(
                  onUseConsumableItem &&
                    consumableEffect &&
                    isHeroAlive &&
                    phase !== 'gameover' &&
                    (!isInCombat || consumableEffect.combatUsable) &&
                    (((consumableEffect.staminaDelta ?? 0) > 0 &&
                      hero.stamina.current < hero.stamina.max) ||
                      ((consumableEffect.luckDelta ?? 0) > 0 &&
                        hero.luck.current < hero.luck.max) ||
                      ((consumableEffect.skillDelta ?? 0) > 0 &&
                        hero.skill.current < hero.skill.max)),
                );
                const isScroll = item.name.toLowerCase().includes('свиток');
                const badges: string[] = [];
                if (isScroll) {
                  badges.push('Свиток');
                }
                if ((itemMods?.attackBonus ?? 0) > 0) {
                  badges.push(`+${itemMods!.attackBonus} Атака`);
                }
                if ((itemMods?.armorBonus ?? 0) > 0) {
                  badges.push(`+${itemMods!.armorBonus} Защита`);
                }
                if ((itemMods?.luckThresholdBonus ?? 0) > 0) {
                  badges.push(`+${itemMods!.luckThresholdBonus} Удача`);
                }
                if (consumableEffect) {
                  badges.push(formatConsumableEffectSummary(consumableEffect));
                } else if (badges.length === 0 && item.isQuestItem) {
                  badges.push('Квест');
                }

                return (
                  <li
                    key={item.id}
                    className="px-2.5 py-1.5 flex items-start justify-between gap-2 leading-snug"
                  >
                    <div className="min-w-0 flex-1 break-words space-y-0.5">
                      <div>
                        <span className="font-mono text-[11px] text-[#404040] mr-1">
                          {idx + 1}.
                        </span>
                        <span className="font-medium text-[#000000]">
                          {item.name}
                        </span>
                      </div>
                      {item.description && item.description !== 'Добавлено по сюжету' && (
                        <div className="text-[10px] italic text-[#404040]">
                          {item.description}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-1 shrink-0 mt-0.5">
                      {badges.map((badge) => (
                        <span
                          key={badge}
                          className="font-[var(--font-display)] text-[9px] font-bold uppercase tracking-wider px-1 border border-[#000000] bg-[#F2F2F2] text-[#000000] whitespace-nowrap"
                        >
                          {badge}
                        </span>
                      ))}
                      {consumableEffect && onUseConsumableItem && (
                        <button
                          type="button"
                          onClick={() => onUseConsumableItem(item.name)}
                          disabled={!canUseConsumable}
                          data-testid={`use-consumable-${item.id}`}
                          className="px-2 py-0.5 min-h-7 border border-[#000000] bg-[#EAEAEA] text-[#000000] font-[var(--font-display)] text-[9px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                        >
                          Применить
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section aria-labelledby="dice-log-heading" className="flex flex-col">
          <div className="flex items-baseline justify-between mb-1 shrink-0">
            <h3
              id="dice-log-heading"
              className="font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-[#000000]"
            >
              Журнал бросков
            </h3>
            <span className="font-mono text-[11px] text-[#404040] tabular-nums">
              {diceLog.length} зап.
            </span>
          </div>

          {diceLog.length === 0 ? (
            <p className="text-xs italic text-[#404040] bg-[#F2F2F2] border border-[#000000] p-2.5">
              Броски костей будут заноситься сюда.
            </p>
          ) : (
            <ul className="space-y-1.5 text-[11px]" data-testid="sheet-dice-log">
              {diceLog.slice(0, 6).map((entry) => (
                <li
                  key={entry.id}
                  className="bg-[#F2F2F2] border border-[#000000] px-2 py-1.5 text-[#000000] space-y-1"
                >
                  <div className="font-semibold leading-tight break-words">
                    {entry.label}
                  </div>
                  <div className="flex items-center justify-between gap-1.5">
                    {entry.outcome ? (
                      <div className="text-[10px] text-[#404040] leading-snug min-w-0">
                        {entry.outcome}
                      </div>
                    ) : (
                      <span />
                    )}
                    <div className="flex items-center gap-1.5 shrink-0">
                      {entry.entryType !== 'event' && entry.dice.length > 0 ? (
                        <div className="flex items-center gap-0.5">
                          {entry.dice.map((face, dieIdx) => (
                            <EngravedDieFace
                              key={`roll-${dieIdx}`}
                              index={dieIdx}
                              value={face}
                              isFixed={false}
                              sizeClass="w-5 h-5"
                            />
                          ))}
                          {entry.modifier > 0 && (
                            <span className="ml-0.5 px-1 py-0.5 border border-[#000000] bg-[#FFFFFF] font-mono text-[10px] font-bold text-[#000000] tabular-nums leading-none">
                              +{entry.modifier}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="px-1 py-0.5 border border-[#000000] bg-[#FFFFFF] font-[var(--font-display)] text-[9px] uppercase tracking-wider text-[#404040] leading-none">
                          Событие
                        </span>
                      )}
                      <span className="min-w-6 px-1.5 py-0.5 border border-[#000000] bg-[#FFFFFF] font-mono text-xs font-bold text-[#000000] tabular-nums text-center leading-none">
                        {entry.total}
                      </span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </aside>
  );
}
