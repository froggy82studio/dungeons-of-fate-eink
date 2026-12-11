/**
 * Компонент «Кубики судьбы» для E-Ink дисплеев (Задачи T177).
 * Мгновенная отрисовка плоских высококонтрастных ч/б гравюрных костей за 1 кадр (0ms)
 * без анимации перекатывания, многоточий «…», градиентов и цветных пипсов.
 */

import type { ReactNode } from 'react';

const PIP_POSITIONS: Readonly<
  Record<number, ReadonlyArray<readonly [number, number]>>
> = {
  1: [[50, 50]],
  2: [
    [30, 30],
    [70, 70],
  ],
  3: [
    [28, 28],
    [50, 50],
    [72, 72],
  ],
  4: [
    [30, 30],
    [70, 30],
    [30, 70],
    [70, 70],
  ],
  5: [
    [28, 28],
    [72, 28],
    [50, 50],
    [28, 72],
    [72, 72],
  ],
  6: [
    [31, 26],
    [69, 26],
    [31, 50],
    [69, 50],
    [31, 74],
    [69, 74],
  ],
};

function clampDieFace(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(Math.max(Math.round(value), 1), 6);
}

export interface EngravedDieFaceProps {
  readonly value: number;
  readonly sizeClass?: string;
  readonly isAnimating?: boolean;
  readonly isFixed?: boolean;
  readonly accentColor?: 'ink' | 'wax' | 'stamp';
  readonly index?: number;
}

export function EngravedDieFace({
  value,
  sizeClass = 'w-10 h-10',
  isFixed = false,
  index = 0,
}: EngravedDieFaceProps) {
  const face = clampDieFace(value);
  const pips = PIP_POSITIONS[face] ?? PIP_POSITIONS[1];

  return (
    <div
      className={`relative inline-flex items-center justify-center select-none ${sizeClass}`}
      aria-label={
        isFixed
          ? `Постоянный кубик ${index + 1}: грань ${face}`
          : `Кубик ${index + 1}: грань ${face}`
      }
      data-testid={isFixed ? 'fixed-die-face' : 'rolled-die-face'}
    >
      <svg
        viewBox="0 0 100 100"
        className="w-full h-full overflow-visible"
        role="img"
        aria-hidden="true"
      >
        <rect
          x="6"
          y="6"
          width="88"
          height="88"
          rx="12"
          fill={isFixed ? '#F2F2F2' : '#FFFFFF'}
          stroke="#000000"
          strokeWidth="3.2"
        />
        <rect
          x="13"
          y="13"
          width="74"
          height="74"
          rx="7"
          fill="none"
          stroke="#404040"
          strokeWidth="1"
        />
        {pips.map(([cx, cy], pipIdx) => (
          <circle
            key={`${face}-${pipIdx}`}
            cx={cx}
            cy={cy}
            r={face === 1 ? 10.5 : 7.5}
            fill="#000000"
          />
        ))}
      </svg>
    </div>
  );
}

export interface DiceRollerProps {
  readonly dice: readonly [number, number] | readonly [number];
  readonly modifier?: number;
  readonly modifierHint?: string;
  readonly total?: number;
  readonly targetValue?: number;
  readonly comparison?: '≤' | '≥';
  readonly label?: string;
  readonly subtitle?: string;
  readonly icon?: ReactNode;
  readonly outcomeText?: string;
  readonly variant?: 'ink' | 'wax' | 'stamp';
  readonly size?: 'sm' | 'md' | 'lg';
  readonly layout?: 'card' | 'sheet-row';
  readonly isRolling?: boolean;
  readonly rollKey?: string | number;
  readonly onRollClick?: () => void;
  readonly rollButtonText?: string;
  readonly totalTestId?: string;
}

export function DiceRoller({
  dice,
  modifier = 0,
  modifierHint,
  total,
  label,
  subtitle,
  icon,
  outcomeText,
  size = 'md',
  layout = 'card',
  isRolling = false,
  onRollClick,
  rollButtonText = 'Бросить кости',
  totalTestId = 'dice-total',
}: DiceRollerProps) {
  const activeFaces: readonly [number, number] | readonly [number] =
    dice.length === 2 ? [dice[0], dice[1]] : [dice[0]];

  const diceSum = dice.reduce((acc, val) => acc + val, 0);
  const computedTotal =
    typeof total === 'number' ? total : diceSum + modifier;

  const effectiveModifier =
    modifier > 0 ? modifier : Math.max(0, computedTotal - diceSum);

  const dieSizeClass =
    layout === 'sheet-row'
      ? 'w-8 h-8'
      : size === 'sm'
        ? 'w-7 h-7'
        : size === 'lg'
          ? 'w-12 h-12'
          : 'w-9 h-9';

  if (layout === 'sheet-row') {
    return (
      <div
        className="px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[#D9D9D9] last:border-b-0 bg-[#FFFFFF]"
        data-testid="dice-roller"
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {icon && (
            <span
              className="w-6 h-6 shrink-0 inline-flex items-center justify-center border border-[#000000] bg-[#F2F2F2] text-[#000000]"
              aria-hidden="true"
            >
              {icon}
            </span>
          )}
          <div className="flex flex-col min-w-0">
            {label && (
              <span className="font-[var(--font-display)] text-xs tracking-wide uppercase font-bold leading-tight text-[#000000] whitespace-nowrap">
                {label}
              </span>
            )}
            {subtitle && (
              <span className="text-[11px] italic text-[#404040] leading-tight truncate">
                {subtitle}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-1.5 shrink-0">
          <div className="flex items-center gap-1 px-1.5 py-1 bg-[#F2F2F2] border border-[#000000]">
            {activeFaces.map((faceValue, idx) => (
              <EngravedDieFace
                key={`roll-${idx}`}
                index={idx}
                value={faceValue}
                sizeClass={dieSizeClass}
                isFixed={false}
              />
            ))}
          </div>

          {effectiveModifier > 0 && (
            <div className="flex flex-col items-center leading-none px-0.5">
              <span className="font-mono text-xs font-bold text-[#000000] tabular-nums whitespace-nowrap">
                +{effectiveModifier}
              </span>
              {modifierHint && (
                <span className="text-[9px] italic text-[#404040] mt-0.5 whitespace-nowrap">
                  {modifierHint}
                </span>
              )}
            </div>
          )}

          <span
            aria-hidden="true"
            className="font-mono text-xs text-[#404040] select-none"
          >
            =
          </span>

          <div
            className="min-w-11 h-9 px-2 border-2 border-[#000000] bg-[#FFFFFF] flex items-center justify-center"
            aria-label={`Итоговое значение: ${computedTotal}`}
          >
            <span
              className="font-mono text-xl font-bold tabular-nums leading-none text-[#000000]"
              data-testid={totalTestId}
            >
              {computedTotal}
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="bg-[#F2F2F2] border border-[#000000] px-2.5 py-1.5 flex items-center justify-between gap-2"
      data-testid="dice-roller"
    >
      <div className="flex items-center gap-2 min-w-0">
        <div className="flex items-center gap-1 shrink-0">
          {activeFaces.map((faceValue, idx) => (
            <EngravedDieFace
              key={`roll-${idx}`}
              index={idx}
              value={faceValue}
              sizeClass={dieSizeClass}
              isFixed={false}
            />
          ))}
          {effectiveModifier > 0 && (
            <span className="ml-0.5 px-1.5 py-0.5 border border-[#000000] bg-[#FFFFFF] font-mono text-xs font-bold text-[#000000] tabular-nums whitespace-nowrap">
              +{effectiveModifier}
            </span>
          )}
        </div>

        <div className="flex flex-col text-left min-w-0">
          {label && (
            <span className="font-[var(--font-display)] text-xs tracking-wide uppercase text-[#000000] font-semibold leading-tight break-words">
              {label}
            </span>
          )}
          {outcomeText && (
            <span className="text-[11px] font-medium leading-tight mt-0.5 text-[#000000]">
              {outcomeText}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <div
          className="min-w-11 h-9 px-2.5 border-2 border-[#000000] bg-[#FFFFFF] flex items-center justify-center"
          aria-label={`Итоговое значение: ${computedTotal}`}
        >
          <span
            className="font-mono text-lg font-bold tabular-nums leading-none text-[#000000]"
            data-testid={totalTestId}
          >
            {computedTotal}
          </span>
        </div>

        {onRollClick && (
          <button
            type="button"
            onClick={onRollClick}
            disabled={isRolling}
            className="px-3 py-1.5 min-h-9 font-[var(--font-display)] text-xs font-bold uppercase tracking-wider bg-[#FFFFFF] border-2 border-[#000000] text-[#000000] disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            {rollButtonText}
          </button>
        )}
      </div>
    </div>
  );
}
