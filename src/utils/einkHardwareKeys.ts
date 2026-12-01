/**
 * Глобальный контроллер 3 физических кнопок, сенсорного масштабирования (Pinch-to-Zoom)
 * и боковых зон листания для электронной книги ONYX BOOX Darwin X (Задачи T080, T083, Спецификация 007 § 4):
 *
 * 1. Правая боковая физическая кнопка («Вперёд» — коды `PageDown` / `ArrowDown` / `VolumeDown`):
 *    - мгновенно без плавной прокрутки (`behavior: 'instant'`) пролистывает длинный текст параграфа
 *      или «Листа схватки» вниз на 80% высоты экрана;
 *    - если текст уже докручен до конца — фокусирует и подсвечивает первый доступный вариант перехода (`choices[0]`).
 * 2. Левая боковая физическая кнопка («Назад» — коды `PageUp` / `ArrowUp` / `VolumeUp`):
 *    - мгновенно пролистывает страницу вверх на 80% высоты экрана (`behavior: 'instant'`).
 * 3. Нижняя центральная физическая кнопка под экраном («Назад / Возврат» — событие `popstate` / аппаратная кнопка `Back` Android):
 *    - если открыто модальное окно («Лист приключенца», «Книга в руках», «Закладки»), закрывает его
 *      и возвращает к тексту параграфа без выхода из приложения (через управление `window.history.pushState`).
 * 4. Multi-touch Pinch-to-Zoom и индикатор `Аа`:
 *    - переключение размера шрифта текста параграфа (16 → 18 → 20 → 22 → 24 px) с сохранением в `localStorage` (`eink_font_size`).
 */

import type { KeyValueStorage } from '../types/game';

export const FORWARD_HARDWARE_KEY_NAMES: readonly string[] = [
  'PageDown',
  'ArrowDown',
  'VolumeDown',
  'AudioVolumeDown',
];

export const BACKWARD_HARDWARE_KEY_NAMES: readonly string[] = [
  'PageUp',
  'ArrowUp',
  'VolumeUp',
  'AudioVolumeUp',
];

export const BACK_RETURN_HARDWARE_KEY_NAMES: readonly string[] = [
  'Escape',
  'GoBack',
  'BrowserBack',
];

export const EINK_HARDWARE_HINT_TEXT =
  'Боковые кнопки и края экрана: листание • Нижняя кнопка: назад';

export const EINK_FONT_SIZES = [16, 18, 20, 22, 24] as const;
export type EinkFontSize = (typeof EINK_FONT_SIZES)[number];
export const DEFAULT_EINK_FONT_SIZE: EinkFontSize = 20;
export const EINK_FONT_SIZE_STORAGE_KEY = 'eink_font_size';

function getBrowserStorage(storage?: KeyValueStorage): KeyValueStorage | null {
  if (storage) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

/**
 * Приводит произвольное значение размера шрифта к ближайшему допустимому шагу шкалы E-Ink (16..24 px).
 */
export function normalizeEinkFontSize(value: unknown): EinkFontSize {
  const numeric = typeof value === 'string' ? Number(value) : value;
  if (typeof numeric !== 'number' || !Number.isFinite(numeric)) {
    return DEFAULT_EINK_FONT_SIZE;
  }
  let closest: EinkFontSize = DEFAULT_EINK_FONT_SIZE;
  let minDiff = Number.POSITIVE_INFINITY;
  for (const candidate of EINK_FONT_SIZES) {
    const diff = Math.abs(candidate - numeric);
    if (diff < minDiff) {
      minDiff = diff;
      closest = candidate;
    }
  }
  return closest;
}

/**
 * Загружает сохранённый размер шрифта чтения из `localStorage` (`eink_font_size`).
 */
export function loadEinkFontSize(storage?: KeyValueStorage): EinkFontSize {
  const store = getBrowserStorage(storage);
  if (!store) return DEFAULT_EINK_FONT_SIZE;
  try {
    const raw = store.getItem(EINK_FONT_SIZE_STORAGE_KEY);
    if (!raw) return DEFAULT_EINK_FONT_SIZE;
    return normalizeEinkFontSize(raw);
  } catch {
    return DEFAULT_EINK_FONT_SIZE;
  }
}

/**
 * Сохраняет выбранный размер шрифта чтения в `localStorage` (`eink_font_size`).
 */
export function saveEinkFontSize(
  size: number,
  storage?: KeyValueStorage,
): EinkFontSize {
  const normalized = normalizeEinkFontSize(size);
  const store = getBrowserStorage(storage);
  if (store) {
    try {
      store.setItem(EINK_FONT_SIZE_STORAGE_KEY, String(normalized));
    } catch {
      // Игнорируем недоступность localStorage
    }
  }
  return normalized;
}

/**
 * Вычисляет следующий размер шрифта по шкале 16 → 18 → 20 → 22 → 24 px:
 * - `cycle`: циклически переключает размер по нажатию индикатора `Аа`;
 * - `increase` / `decrease`: ступенчатое увеличение или уменьшение при жесте щипка (Pinch-to-Zoom).
 */
export function stepEinkFontSize(
  currentSize: number,
  direction: 'increase' | 'decrease' | 'cycle',
): EinkFontSize {
  const normalized = normalizeEinkFontSize(currentSize);
  const currentIndex = EINK_FONT_SIZES.indexOf(normalized);

  if (direction === 'cycle') {
    const nextIndex = (currentIndex + 1) % EINK_FONT_SIZES.length;
    return EINK_FONT_SIZES[nextIndex];
  }

  if (direction === 'increase') {
    const nextIndex = Math.min(EINK_FONT_SIZES.length - 1, currentIndex + 1);
    return EINK_FONT_SIZES[nextIndex];
  }

  const nextIndex = Math.max(0, currentIndex - 1);
  return EINK_FONT_SIZES[nextIndex];
}

/**
 * Определяет направление жеста Pinch-to-Zoom двумя пальцами по изменению расстояния между точками касания.
 */
export function evaluatePinchFontZoom(
  initialDistancePx: number,
  currentDistancePx: number,
  thresholdPx: number = 28,
): 'increase' | 'decrease' | null {
  if (
    !Number.isFinite(initialDistancePx) ||
    !Number.isFinite(currentDistancePx) ||
    initialDistancePx <= 0 ||
    currentDistancePx <= 0
  ) {
    return null;
  }
  const delta = currentDistancePx - initialDistancePx;
  if (delta >= thresholdPx) {
    return 'increase';
  }
  if (delta <= -thresholdPx) {
    return 'decrease';
  }
  return null;
}

/**
 * Проверяет, соответствует ли нажатая клавиша правой боковой физической кнопке «Вперёд» ONYX BOOX Darwin X.
 */
export function isForwardPageKey(key: string, code?: string): boolean {
  return (
    FORWARD_HARDWARE_KEY_NAMES.includes(key) ||
    (typeof code === 'string' && FORWARD_HARDWARE_KEY_NAMES.includes(code))
  );
}

/**
 * Проверяет, соответствует ли нажатая клавиша левой боковой физической кнопке «Назад» ONYX BOOX Darwin X.
 */
export function isBackwardPageKey(key: string, code?: string): boolean {
  return (
    BACKWARD_HARDWARE_KEY_NAMES.includes(key) ||
    (typeof code === 'string' && BACKWARD_HARDWARE_KEY_NAMES.includes(code))
  );
}

/**
 * Проверяет, соответствует ли нажатая клавиша нижней центральной физической кнопке «Возврат / Back».
 */
export function isHardwareBackKey(key: string, code?: string): boolean {
  return (
    BACK_RETURN_HARDWARE_KEY_NAMES.includes(key) ||
    (typeof code === 'string' && BACK_RETURN_HARDWARE_KEY_NAMES.includes(code))
  );
}

/**
 * Вычисляет шаг мгновенного пролистывания страницы (80% от высоты видимой области экрана E-Ink).
 */
export function calculatePageScrollStep(viewportHeight: number): number {
  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) {
    return 480;
  }
  return Math.max(80, Math.round(viewportHeight * 0.8));
}

/**
 * Определяет, докручен ли скролл-контейнер или окно страницы до самого низа (с допуском `thresholdPx`).
 */
export function isScrolledToBottom(
  scrollTop: number,
  viewportHeight: number,
  scrollHeight: number,
  thresholdPx: number = 12,
): boolean {
  if (
    !Number.isFinite(scrollTop) ||
    !Number.isFinite(viewportHeight) ||
    !Number.isFinite(scrollHeight)
  ) {
    return true;
  }
  return scrollTop + viewportHeight >= scrollHeight - Math.max(0, thresholdPx);
}

/**
 * Проверяет, находится ли фокус в текстовом поле ввода, где перехват клавиш стрелок нежелателен.
 */
function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return false;
  }
  const tagName = target.tagName.toUpperCase();
  if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
    return true;
  }
  return target.isContentEditable;
}

/**
 * Ищет первый доступный вариант перехода (`choices[0]`) на странице параграфа,
 * фокусирует его и помечает атрибутом `data-eink-hardware-focused="true"` для высококонтрастной подсветки.
 */
export function focusFirstAvailableChoice(root: ParentNode = document): HTMLElement | null {
  const candidates = root.querySelectorAll<HTMLButtonElement>(
    'button[data-eink-choice-available="true"]:not(:disabled), button[data-testid^="paragraph-choice-"]:not(:disabled)',
  );

  const firstChoice = candidates[0] ?? null;
  if (!firstChoice) {
    return null;
  }

  root
    .querySelectorAll<HTMLElement>('[data-eink-hardware-focused="true"]')
    .forEach((el) => {
      if (el !== firstChoice) {
        el.removeAttribute('data-eink-hardware-focused');
      }
    });

  firstChoice.setAttribute('data-eink-hardware-focused', 'true');
  firstChoice.focus({ preventScroll: false });
  return firstChoice;
}

/**
 * Выполняет мгновенный шаг прокрутки (`behavior: 'instant'`) вверх или вниз на 80% высоты контейнера/экрана.
 * При движении вперёд (`direction === 'forward'`), если страница уже докручена до конца и не открыто модальное окно,
 * переводит фокус и подсветку на первый доступный вариант перехода (`choices[0]`).
 */
export function performEinkPageStep(
  direction: 'forward' | 'backward',
  options?: {
    hasOpenModal?: boolean;
  },
): {
  readonly action: 'scrolled' | 'focused_choice' | 'noop';
  readonly stepPx: number;
} {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { action: 'noop', stepPx: 0 };
  }

  const modalContainer = document.querySelector<HTMLElement>(
    '[data-eink-scrollable-modal="true"]',
  );
  const customScrollContainer =
    modalContainer ??
    document.querySelector<HTMLElement>('[data-eink-scroll-container="true"]');

  if (
    customScrollContainer &&
    customScrollContainer.scrollHeight > customScrollContainer.clientHeight + 4
  ) {
    const viewportHeight = customScrollContainer.clientHeight || window.innerHeight;
    const stepPx = calculatePageScrollStep(viewportHeight);

    if (direction === 'forward') {
      const atBottom = isScrolledToBottom(
        customScrollContainer.scrollTop,
        viewportHeight,
        customScrollContainer.scrollHeight,
      );
      if (!atBottom) {
        customScrollContainer.scrollBy({ top: stepPx, behavior: 'instant' });
        return { action: 'scrolled', stepPx };
      }
      if (!options?.hasOpenModal && !modalContainer) {
        const focused = focusFirstAvailableChoice(document);
        if (focused) {
          return { action: 'focused_choice', stepPx: 0 };
        }
      }
      return { action: 'noop', stepPx: 0 };
    }

    customScrollContainer.scrollBy({ top: -stepPx, behavior: 'instant' });
    return { action: 'scrolled', stepPx: -stepPx };
  }

  const docEl =
    (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
  const viewportHeight = window.innerHeight || docEl.clientHeight || 724;
  const scrollTop = window.scrollY ?? docEl.scrollTop ?? 0;
  const scrollHeight = Math.max(
    docEl.scrollHeight || 0,
    document.body?.scrollHeight || 0,
    viewportHeight,
  );
  const stepPx = calculatePageScrollStep(viewportHeight);

  if (direction === 'forward') {
    const atBottom = isScrolledToBottom(scrollTop, viewportHeight, scrollHeight);
    if (!atBottom) {
      window.scrollBy({ top: stepPx, behavior: 'instant' });
      return { action: 'scrolled', stepPx };
    }
    if (!options?.hasOpenModal && !modalContainer) {
      const focused = focusFirstAvailableChoice(document);
      if (focused) {
        return { action: 'focused_choice', stepPx: 0 };
      }
    }
    return { action: 'noop', stepPx: 0 };
  }

  window.scrollBy({ top: -stepPx, behavior: 'instant' });
  return { action: 'scrolled', stepPx: -stepPx };
}

export interface EinkHardwareControllerOptions {
  /** Возвращает true, если сейчас открыто любое модальное окно («Лист приключенца», «Книга в руках», «Закладки»). */
  readonly isAnyModalOpen: () => boolean;
  /** Закрывает верхнее открытое модальное окно и возвращает читателя к тексту параграфа. */
  readonly onCloseTopModal: () => void;
}

/**
 * Подключает глобальные слушатели 3 физических кнопок ONYX BOOX Darwin X:
 * - `keydown` для боковых кнопок («Вперёд» / «Назад») и кнопки возврата (`Escape` / `GoBack` / `BrowserBack`);
 * - `popstate` для нижней центральной физической кнопки Android `Back` под экраном.
 */
export function registerEinkHardwareKeys(
  options: EinkHardwareControllerOptions,
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  const handleKeyDown = (event: KeyboardEvent) => {
    if (isEditableTarget(event.target)) {
      if (isHardwareBackKey(event.key, event.code) && options.isAnyModalOpen()) {
        event.preventDefault();
        options.onCloseTopModal();
      }
      return;
    }

    if (isForwardPageKey(event.key, event.code)) {
      event.preventDefault();
      performEinkPageStep('forward', {
        hasOpenModal: options.isAnyModalOpen(),
      });
      return;
    }

    if (isBackwardPageKey(event.key, event.code)) {
      event.preventDefault();
      performEinkPageStep('backward', {
        hasOpenModal: options.isAnyModalOpen(),
      });
      return;
    }

    if (isHardwareBackKey(event.key, event.code) && options.isAnyModalOpen()) {
      event.preventDefault();
      options.onCloseTopModal();
    }
  };

  const handlePopState = () => {
    if (options.isAnyModalOpen()) {
      options.onCloseTopModal();
    }
  };

  window.addEventListener('keydown', handleKeyDown);
  window.addEventListener('popstate', handlePopState);

  return () => {
    window.removeEventListener('keydown', handleKeyDown);
    window.removeEventListener('popstate', handlePopState);
  };
}

/**
 * Добавляет запись в `window.history` при открытии модального окна на ONYX BOOX Darwin X,
 * чтобы нажатие нижней центральной аппаратной кнопки `Back` вызывало `popstate` и закрывало
 * открытый лист («Лист приключенца», «Книга в руках», «Закладки») без выхода из приложения.
 */
export function pushEinkModalHistoryState(modalId: string): void {
  if (typeof window === 'undefined' || !window.history?.pushState) {
    return;
  }
  try {
    const currentState = window.history.state as { einkModalId?: string } | null;
    if (currentState?.einkModalId === modalId) {
      return;
    }
    window.history.pushState({ einkModalOpen: true, einkModalId: modalId }, '');
  } catch {
    // Игнорируем ограничения sandbox/history в тестовых средах
  }
}
