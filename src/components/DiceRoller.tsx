/**
 * Компонент «Кубики судьбы» в высококонтрастном чёрно-белом режиме E-Ink (Задачи T013, T027, T079).
 * Отрисовывает графические штриховые/гравюрные кости с точками (пипсами) мгновенно за 1 кадр (0ms)
 * без анимации вращения для защиты от E-Ink ghosting на экране ONYX BOOX Darwin X:
 * - бросаемые кубики (чисто-белая грань #FFFFFF с чёрным контуром #000000),
 * - фиксированные небросаемые кубики модификатора ([6] для +6 или [6, 6] для +12),
 * чтобы сумма всех видимых кубиков всегда в точности равнялась итоговому числу справа.
 */

import { decomposeModifierToFixedDice } from '../utils/gameEngine';

/**
 * Координаты точек (пипсов) на грани шестигранного кубика в сетке 100x100.
 */
const PIP_POSITIONS: Readonly<Record<number, ReadonlyArray<readonly [number, number]>>> = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [26, 26],
    [50, 50],
    [74, 74],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [26, 26],
    [74, 26],
    [50, 50],
    [26, 74],
    [74, 74],
  ],
  6: [
    [28, 24],
    [72, 24],
    [28, 50],
    [72, 50],
    [28, 76],
    [72, 76],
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
        {/* Контрастная гравюрная подложка кости (#000000 / #FFFFFF) */}
        <rect
          x="10"
          y="10"
          width="84"
          height="84"
          rx="8"
          fill={isFixed ? '#000000' : '#FFFFFF'}
          stroke="#000000"
          strokeWidth="3"
        />
        {/* Лицевая грань кости */}
        <rect
          x="6"
          y="6"
          width="84"
          height="84"
          rx="8"
          fill="#FFFFFF"
          stroke="#000000"
          strokeWidth="4"
        />
        {/* Внутренняя тонкая гравюрная рамка */}
        <rect
          x="13"
          y="13"
          width="70"
          height="70"
          rx="4"
          fill="none"
          stroke="#000000"
          strokeWidth="1.5"
          strokeDasharray={isFixed ? undefined : '4 2'}
        />

        {/* Точки (пипсы) кости — глубокий чёрный #000000 */}
        {pips.map(([cx, cy], pipIdx) => (
          <circle
            key={`${face}-${pipIdx}`}
            cx={cx}
            cy={cy}
            r={face === 1 ? 11 : 8.5}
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
  readonly total?: number;
  readonly targetValue?: number;
  readonly comparison?: '≤' | '≥';
  readonly label?: string;
  readonly outcomeText?: string;
  readonly variant?: 'ink' | 'wax' | 'stamp';
  readonly size?: 'sm' | 'md' | 'lg';
  readonly isRolling?: boolean;
  readonly rollKey?: string | number;
  readonly onRollClick?: () => void;
  readonly rollButtonText?: string;
}

export function DiceRoller({
  dice,
  modifier = 0,
  total,
  label,
  outcomeText,
  variant = 'ink',
  size = 'md',
  onRollClick,
  rollButtonText = 'Бросить кости',
}: DiceRollerProps) {
  const activeFaces: readonly [number, number] | readonly [number] =
    dice.length === 2 ? [dice[0], dice[1]] : [dice[0]];

  const diceSum = dice.reduce((acc, val) => acc + val, 0);
  const computedTotal =
    typeof total === 'number' ? total : diceSum + modifier;

  // Определяем величину постоянного слагаемого и раскладываем её на фиксированные (небросаемые) кубики 1..6
  const effectiveModifier =
    modifier > 0 ? modifier : Math.max(0, computedTotal - diceSum);
  const fixedFaces = decomposeModifierToFixedDice(effectiveModifier);
  const totalDiceCount = activeFaces.length + fixedFaces.length;

  const dieSizeClass =
    size === 'sm'
      ? totalDiceCount >= 4
        ? 'w-6 h-6 sm:w-7 sm:h-7'
        : 'w-7 h-7 sm:w-8 sm:h-8'
      : size === 'lg'
        ? 'w-12 h-12 sm:w-14 sm:h-14'
        : 'w-10 h-10 sm:w-11 sm:h-11';

  return (
    <div
      className="bg-[#FFFFFF] border-2 border-[#000000] px-2 py-1.5 flex items-center justify-between gap-1.5"
      data-testid="dice-roller"
    >
      {/* Бросаемые и постоянные гравюрные кубики + подпись характеристики/действия */}
      <div className="flex items-center gap-1.5 min-w-0">
        <div className="flex items-center gap-0.5 shrink-0">
          {activeFaces.map((faceValue, idx) => (
            <EngravedDieFace
              key={`roll-${idx}`}
              index={idx}
              value={faceValue}
              sizeClass={dieSizeClass}
              isAnimating={false}
              isFixed={false}
              accentColor={variant}
            />
          ))}
          {fixedFaces.map((faceValue, idx) => (
            <EngravedDieFace
              key={`fixed-${idx}`}
              index={activeFaces.length + idx}
              value={faceValue}
              sizeClass={dieSizeClass}
              isAnimating={false}
              isFixed={true}
              accentColor={variant}
            />
          ))}
        </div>

        <div className="flex flex-col text-left min-w-0">
          {label && (
            <span className="font-[var(--font-display)] text-[11px] sm:text-xs tracking-wide uppercase text-[#000000] font-bold leading-tight break-words">
              {label}
            </span>
          )}
          {outcomeText && (
            <span className="text-[11px] font-bold leading-tight mt-0.5 text-[#000000]">
              {outcomeText}
            </span>
          )}
        </div>
      </div>

      {/* Крупное итоговое число броска в контрастной рамке + опциональная кнопка */}
      <div className="flex items-center gap-2 shrink-0">
        <div
          className="min-w-11 h-9 px-2.5 border-2 border-[#000000] bg-[#000000] text-[#FFFFFF] flex items-center justify-center"
          aria-label={`Итоговое значение: ${computedTotal}`}
        >
          <span
            className="font-mono text-lg sm:text-xl font-bold tabular-nums leading-none text-[#FFFFFF]"
            data-testid="dice-total"
          >
            {computedTotal}
          </span>
        </div>

        {onRollClick && (
          <button
            type="button"
            onClick={onRollClick}
            className="px-3 py-1.5 min-h-9 font-[var(--font-display)] text-xs uppercase tracking-wider bg-[#000000] text-[#FFFFFF] border-2 border-[#000000] cursor-pointer whitespace-nowrap shrink-0"
          >
            {rollButtonText}
          </button>
        )}
      </div>
    </div>
  );
}
