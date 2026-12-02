/**
 * Компонент полноэкранного «Листа приключенца» для ONYX BOOX Darwin X
 * (6" E Ink Carta 1300, одноколоночный портретный режим, Задача T081).
 * Откалиброванная 4-ступенчатая шкала чистого нейтрального серого:
 * #FFFFFF (лист), #F2F2F2 (плашки), #D9D9D9 / #404040 (разделители/подписи), #000000 (текст/инверсия).
 */

import type {
  DiceLogEntry,
  GamePhase,
  HeroStats,
  InventoryItem,
} from '../types/game';
import {
  decomposeModifierToFixedDice,
  PROVISION_HEAL_AMOUNT,
} from '../utils/gameEngine';
import { EngravedDieFace } from './DiceRoller';

export interface AdventurerSheetProps {
  readonly hero: HeroStats;
  readonly inventory: readonly InventoryItem[];
  readonly diceLog: readonly DiceLogEntry[];
  readonly phase: GamePhase;
  readonly isCombatOngoing: boolean;
  readonly onConsumeProvision: () => void;
  readonly bookTitle?: string;
}

export function AdventurerSheet({
  hero,
  inventory,
  diceLog,
  phase,
  isCombatOngoing,
  onConsumeProvision,
  bookTitle,
}: AdventurerSheetProps) {
  const isInCombat = phase === 'combat' || isCombatOngoing;
  const isStaminaFull = hero.stamina.current >= hero.stamina.max;
  const isHeroAlive = hero.stamina.current > 0;
  const canEatProvision =
    !isInCombat &&
    isHeroAlive &&
    hero.provisions > 0 &&
    !isStaminaFull;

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
      className="bg-[#FFFFFF] border-4 border-double border-[#000000] p-3 flex flex-col gap-3 text-[#000000]"
      aria-label="Лист приключенца"
      data-testid="adventurer-sheet"
    >
      <div className="space-y-2.5">
        {bookTitle && (
          <div
            data-testid="adventurer-sheet-book-title"
            className="pb-2 border-b border-[#D9D9D9] text-center"
          >
            <div className="font-[var(--font-display)] text-[11px] uppercase tracking-widest text-[#404040]">
              Текущая книга-игра
            </div>
            <div className="font-[var(--font-display)] text-base font-bold uppercase tracking-wider text-[#000000] leading-snug break-words mt-0.5">
              «{bookTitle}»
            </div>
          </div>
        )}

        <header className="flex items-baseline justify-between pb-1.5 border-b-2 border-[#000000]">
          <h2 className="font-[var(--font-display)] text-xl font-bold uppercase tracking-wider text-[#000000]">
            Лист приключенца
          </h2>
          <span className="font-[var(--font-display)] text-xs uppercase tracking-widest text-[#404040]">
            Карточка героя
          </span>
        </header>

        {/* Таблица 3 основных характеристик: Мастерство, Выносливость, Удача */}
        <section aria-label="Характеристики героя">
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-[#F2F2F2] border-2 border-[#000000] p-2 text-center min-w-0">
              <div className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#000000] font-bold border-b border-[#D9D9D9] pb-1">
                Мастерство
              </div>
              <div
                className="font-mono text-2xl font-bold text-[#000000] tabular-nums mt-1 leading-none"
                data-testid="sheet-skill-value"
              >
                {hero.skill.current}
              </div>
              <div className="font-mono text-[11px] text-[#404040] tabular-nums mt-1">
                Нач.: {hero.skill.max}
              </div>
            </div>

            <div className="bg-[#F2F2F2] border-2 border-[#000000] p-2 text-center min-w-0">
              <div className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#000000] font-bold border-b border-[#D9D9D9] pb-1">
                Выносливость
              </div>
              <div
                className="font-mono text-2xl font-bold text-[#000000] tabular-nums mt-1 leading-none"
                data-testid="sheet-stamina-value"
              >
                {hero.stamina.current}
              </div>
              <div className="font-mono text-[11px] text-[#404040] tabular-nums mt-1">
                Нач.: {hero.stamina.max}
              </div>
            </div>

            <div className="bg-[#F2F2F2] border-2 border-[#000000] p-2 text-center min-w-0">
              <div className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#000000] font-bold border-b border-[#D9D9D9] pb-1">
                Удача
              </div>
              <div
                className="font-mono text-2xl font-bold text-[#000000] tabular-nums mt-1 leading-none"
                data-testid="sheet-luck-value"
              >
                {hero.luck.current}
              </div>
              <div className="font-mono text-[11px] text-[#404040] tabular-nums mt-1">
                Нач.: {hero.luck.max}
              </div>
            </div>
          </div>
        </section>

        {/* Золото, Провизия и кнопка «Съесть провизию» */}
        <section
          aria-label="Золото и провизия"
          className="pt-2 border-t-2 border-[#000000] space-y-2"
        >
          <div className="grid grid-cols-2 gap-2 font-mono">
            <div className="bg-[#F2F2F2] border-2 border-[#000000] px-2.5 py-1.5 flex items-center justify-between whitespace-nowrap text-xs">
              <span className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#404040] font-bold">
                Золото:
              </span>
              <span
                className="text-sm font-bold text-[#000000] tabular-nums"
                data-testid="sheet-gold-value"
              >
                {hero.gold} зол.
              </span>
            </div>

            <div className="bg-[#F2F2F2] border-2 border-[#000000] px-2.5 py-1.5 flex items-center justify-between whitespace-nowrap text-xs">
              <span className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#404040] font-bold">
                Провизия:
              </span>
              <span
                className="text-sm font-bold text-[#000000] tabular-nums"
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
            className="w-full min-h-12 px-3 py-2 border-4 border-double border-[#000000] bg-[#EAEAEA] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider disabled:bg-[#F2F2F2] disabled:text-[#404040] disabled:border-2 disabled:border-[#D9D9D9] disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
          >
            ► Съесть провизию (+{PROVISION_HEAL_AMOUNT} Выносливости)
          </button>
          <p className="text-xs text-[#404040] text-center leading-tight">
            {provisionHint}
          </p>
        </section>
      </div>

      {/* Одноколоночный вертикальный поток: Рюкзак и Журнал бросков */}
      <div className="pt-2.5 border-t-2 border-[#000000] flex flex-col gap-3">
        <section aria-labelledby="backpack-heading" className="flex flex-col">
          <div className="flex items-baseline justify-between mb-1.5">
            <h3
              id="backpack-heading"
              className="font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-[#000000]"
            >
              Рюкзак и снаряжение
            </h3>
            <span className="font-mono text-xs text-[#404040] tabular-nums">
              {inventory.length} предм.
            </span>
          </div>

          {inventory.length === 0 ? (
            <p className="text-sm italic text-[#404040] bg-[#F2F2F2] border border-[#D9D9D9] p-2.5">
              Ваш заплечный мешок пуст.
            </p>
          ) : (
            <ul
              className="bg-[#FFFFFF] border-2 border-[#000000] divide-y divide-[#D9D9D9] text-sm"
              data-testid="sheet-inventory-list"
            >
              {inventory.map((item, idx) => (
                <li
                  key={item.id}
                  className="px-3 py-2 flex items-start justify-between gap-2 leading-snug"
                >
                  <div className="min-w-0 break-words">
                    <span className="font-mono text-xs text-[#404040] mr-1.5">
                      {idx + 1}.
                    </span>
                    <span className="font-semibold text-[#000000]">
                      {item.name}
                    </span>
                  </div>
                  {item.isQuestItem && (
                    <span className="px-1.5 py-0.5 bg-[#000000] text-[#FFFFFF] font-[var(--font-display)] text-[10px] uppercase tracking-wider shrink-0">
                      Находка
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="dice-log-heading" className="flex flex-col">
          <div className="flex items-baseline justify-between mb-1.5">
            <h3
              id="dice-log-heading"
              className="font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-[#000000]"
            >
              Журнал бросков
            </h3>
            <span className="font-mono text-xs text-[#404040] tabular-nums">
              {diceLog.length} зап.
            </span>
          </div>

          {diceLog.length === 0 ? (
            <p className="text-sm italic text-[#404040] bg-[#F2F2F2] border border-[#D9D9D9] p-2.5">
              Броски костей будут заноситься сюда.
            </p>
          ) : (
            <ul className="space-y-1.5 text-xs" data-testid="sheet-dice-log">
              {diceLog.slice(0, 6).map((entry) => {
                const fixedFaces = decomposeModifierToFixedDice(entry.modifier);
                return (
                  <li
                    key={entry.id}
                    className="bg-[#F2F2F2] border border-[#000000] px-2.5 py-2 text-[#000000] space-y-1"
                  >
                    <div className="font-bold leading-tight break-words">
                      {entry.label}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      {entry.outcome ? (
                        <div className="text-xs text-[#404040] leading-snug min-w-0">
                          {entry.outcome}
                        </div>
                      ) : (
                        <span />
                      )}
                      <div className="flex items-center gap-1.5 shrink-0">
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
                          {fixedFaces.map((face, fixIdx) => (
                            <EngravedDieFace
                              key={`fix-${fixIdx}`}
                              index={entry.dice.length + fixIdx}
                              value={face}
                              isFixed={true}
                              sizeClass="w-5 h-5"
                            />
                          ))}
                        </div>
                        <span className="min-w-7 px-1.5 py-0.5 border border-[#000000] bg-[#000000] font-mono text-xs font-bold text-[#FFFFFF] tabular-nums text-center leading-none">
                          {entry.total}
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </aside>
  );
}
