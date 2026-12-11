/**
 * Аппаратное управление E-Ink ридером, стек кнопки «Назад» и масштабирование кегля (Задача T171).
 */

import type { KeyValueStorage } from '../types/game';

export const EINK_FONT_SIZE_STORAGE_KEY = 'eink_font_size';
export const EINK_ALLOWED_FONT_SIZES = [16, 18, 20, 22, 24] as const;
export const DEFAULT_EINK_FONT_SIZE = 20;
export const EINK_PINCH_THRESHOLD_PX = 28;

export const EINK_HARDWARE_FOCUSED_ATTR = 'data-eink-hardware-focused';
export const EINK_CHOICE_AVAILABLE_ATTR = 'data-eink-choice-available';
export const EINK_SCROLL_CONTAINER_ATTR = 'data-eink-scroll-container';

const memoryFontStorage = new Map<string, string>();
let openModalStack: string[] = [];

function resolveFontStorage(customStorage?: KeyValueStorage): KeyValueStorage {
  if (customStorage) {
    return customStorage;
  }
  try {
    if (
      typeof globalThis !== 'undefined' &&
      'localStorage' in globalThis &&
      globalThis.localStorage
    ) {
      return globalThis.localStorage;
    }
  } catch {
    // Игнорируем приватный режим
  }
  return {
    getItem: (key) => memoryFontStorage.get(key) ?? null,
    setItem: (key, value) => {
      memoryFontStorage.set(key, value);
    },
    removeItem: (key) => {
      memoryFontStorage.delete(key);
    },
  };
}

/**
 * Приводит произвольное число к ближайшему допустимому размеру шрифта [16, 18, 20, 22, 24].
 */
export function normalizeEinkFontSize(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) {
    return DEFAULT_EINK_FONT_SIZE;
  }
  let closest: number = EINK_ALLOWED_FONT_SIZES[0];
  let bestDiff = Math.abs(numeric - closest);
  for (const candidate of EINK_ALLOWED_FONT_SIZES) {
    const diff = Math.abs(numeric - candidate);
    if (diff < bestDiff) {
      bestDiff = diff;
      closest = candidate;
    }
  }
  return closest;
}

export function loadEinkFontSize(storage?: KeyValueStorage): number {
  const store = resolveFontStorage(storage);
  const raw = store.getItem(EINK_FONT_SIZE_STORAGE_KEY);
  if (!raw) return DEFAULT_EINK_FONT_SIZE;
  return normalizeEinkFontSize(Number(raw));
}

export function saveEinkFontSize(
  size: number,
  storage?: KeyValueStorage,
): number {
  const normalized = normalizeEinkFontSize(size);
  const store = resolveFontStorage(storage);
  store.setItem(EINK_FONT_SIZE_STORAGE_KEY, String(normalized));
  return normalized;
}

/**
 * Циклическое переключение кегля для кнопки «Аа» в HUD: 16 -> 18 -> 20 -> 22 -> 24 -> 16.
 */
export function cycleEinkFontSize(currentSize: number): number {
  const normalized = normalizeEinkFontSize(currentSize);
  const idx = EINK_ALLOWED_FONT_SIZES.indexOf(
    normalized as (typeof EINK_ALLOWED_FONT_SIZES)[number],
  );
  const nextIdx = (idx + 1) % EINK_ALLOWED_FONT_SIZES.length;
  return EINK_ALLOWED_FONT_SIZES[nextIdx];
}

/**
 * Ступенчатое изменение кегля без зацикливания (для Pinch-to-Zoom).
 */
export function stepEinkFontSize(currentSize: number, delta: -1 | 1): number {
  const normalized = normalizeEinkFontSize(currentSize);
  const idx = EINK_ALLOWED_FONT_SIZES.indexOf(
    normalized as (typeof EINK_ALLOWED_FONT_SIZES)[number],
  );
  const nextIdx = Math.min(
    EINK_ALLOWED_FONT_SIZES.length - 1,
    Math.max(0, idx + delta),
  );
  return EINK_ALLOWED_FONT_SIZES[nextIdx];
}

export function isEinkEditableTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') {
    return false;
  }
  const el = target as {
    tagName?: unknown;
    isContentEditable?: unknown;
  };
  if (el.isContentEditable === true) {
    return true;
  }
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function isEinkForwardKey(key: string): boolean {
  return (
    key === 'PageDown' ||
    key === 'ArrowDown' ||
    key === 'VolumeDown' ||
    key === 'AudioVolumeDown'
  );
}

export function isEinkBackwardKey(key: string): boolean {
  return (
    key === 'PageUp' ||
    key === 'ArrowUp' ||
    key === 'VolumeUp' ||
    key === 'AudioVolumeUp'
  );
}

export function isEinkBackKey(key: string): boolean {
  return key === 'Escape' || key === 'GoBack' || key === 'BrowserBack';
}

export function isEinkConfirmKey(key: string): boolean {
  return key === 'Enter' || key === ' ';
}

export function computeEinkScrollStepPx(viewportHeight: number): number {
  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) {
    return 80;
  }
  return Math.max(80, Math.round(viewportHeight * 0.8));
}

export function isScrolledToBottom(metrics: {
  readonly scrollTop: number;
  readonly clientHeight: number;
  readonly scrollHeight: number;
  readonly tolerancePx?: number;
}): boolean {
  const tolerance = metrics.tolerancePx ?? 12;
  return (
    metrics.scrollTop + metrics.clientHeight >= metrics.scrollHeight - tolerance
  );
}

/**
 * Снимает атрибут аппаратного фокуса со всех элементов в документе или переданном корне.
 */
export function clearEinkHardwareFocus(root?: ParentNode | null): void {
  const targetRoot =
    root ?? (typeof document !== 'undefined' ? document : null);
  if (!targetRoot) return;
  const focused = targetRoot.querySelectorAll(
    `[${EINK_HARDWARE_FOCUSED_ATTR}="true"]`,
  );
  focused.forEach((node) => {
    node.removeAttribute(EINK_HARDWARE_FOCUSED_ATTR);
  });
}

/**
 * Мгновенно сбрасывает прокрутку окна и всех [data-eink-scroll-container="true"] вверх
 * и очищает аппаратный фокус.
 */
export function resetEinkScrollToTop(root?: ParentNode | null): void {
  clearEinkHardwareFocus(root);
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }
  const targetRoot =
    root ?? (typeof document !== 'undefined' ? document : null);
  if (!targetRoot) return;
  const containers = targetRoot.querySelectorAll(
    `[${EINK_SCROLL_CONTAINER_ATTR}="true"]`,
  );
  containers.forEach((node) => {
    if ('scrollTop' in node && typeof (node as HTMLElement).scrollTop === 'number') {
      (node as HTMLElement).scrollTop = 0;
    }
  });
}

export function getAvailableEinkChoiceElements(
  root?: ParentNode | null,
): HTMLElement[] {
  const targetRoot =
    root ?? (typeof document !== 'undefined' ? document : null);
  if (!targetRoot) return [];
  return Array.from(
    targetRoot.querySelectorAll<HTMLElement>(
      `[${EINK_CHOICE_AVAILABLE_ATTR}="true"]:not([disabled])`,
    ),
  );
}

export function findActiveEinkScrollContainer(
  root?: ParentNode | null,
): HTMLElement | null {
  const targetRoot =
    root ?? (typeof document !== 'undefined' ? document : null);
  if (!targetRoot) return null;

  const candidates = Array.from(
    targetRoot.querySelectorAll<HTMLElement>(
      `[${EINK_SCROLL_CONTAINER_ATTR}="true"]`,
    ),
  );
  for (const el of candidates) {
    if (el.scrollHeight > el.clientHeight + 2) {
      return el;
    }
  }

  if (typeof document !== 'undefined') {
    return (
      (document.scrollingElement as HTMLElement | null) ??
      document.documentElement
    );
  }
  return null;
}

export interface EinkPageStepResult {
  readonly action: 'scrolled' | 'focused_choice' | 'noop';
  readonly focusedIndex: number | null;
}

/**
 * Выполняет мгновенный шаг листания на 80% экрана или переводит/перемещает
 * аппаратный фокус на доступные кнопки выбора в конце страницы.
 */
export function performEinkPageStep(
  direction: 'forward' | 'backward',
  options?: {
    readonly root?: ParentNode | null;
    readonly hasOpenModal?: boolean;
  },
): EinkPageStepResult {
  const root =
    options?.root ?? (typeof document !== 'undefined' ? document : null);
  const container = findActiveEinkScrollContainer(root);
  const viewportHeight =
    container && container.clientHeight > 0
      ? container.clientHeight
      : typeof window !== 'undefined'
        ? window.innerHeight
        : 724;
  const stepPx = computeEinkScrollStepPx(viewportHeight);
  const choices = options?.hasOpenModal
    ? []
    : getAvailableEinkChoiceElements(root);
  const currentFocusedIndex = choices.findIndex(
    (el) => el.getAttribute(EINK_HARDWARE_FOCUSED_ATTR) === 'true',
  );

  if (direction === 'forward') {
    if (
      container &&
      !isScrolledToBottom({
        scrollTop: container.scrollTop,
        clientHeight: container.clientHeight,
        scrollHeight: container.scrollHeight,
      })
    ) {
      clearEinkHardwareFocus(root);
      if (typeof container.scrollBy === 'function') {
        container.scrollBy({
          top: stepPx,
          behavior: 'instant' as ScrollBehavior,
        });
      } else {
        container.scrollTop += stepPx;
      }
      return { action: 'scrolled', focusedIndex: null };
    }

    if (choices.length > 0) {
      const nextIndex =
        currentFocusedIndex < 0
          ? 0
          : Math.min(choices.length - 1, currentFocusedIndex + 1);
      clearEinkHardwareFocus(root);
      const targetBtn = choices[nextIndex];
      targetBtn.setAttribute(EINK_HARDWARE_FOCUSED_ATTR, 'true');
      targetBtn.focus({ preventScroll: true });
      if (typeof targetBtn.scrollIntoView === 'function') {
        targetBtn.scrollIntoView({ block: 'nearest', behavior: 'instant' as ScrollBehavior });
      }
      return { action: 'focused_choice', focusedIndex: nextIndex };
    }

    return { action: 'noop', focusedIndex: null };
  }

  // backward
  if (currentFocusedIndex > 0) {
    const prevIndex = currentFocusedIndex - 1;
    clearEinkHardwareFocus(root);
    const targetBtn = choices[prevIndex];
    targetBtn.setAttribute(EINK_HARDWARE_FOCUSED_ATTR, 'true');
    targetBtn.focus({ preventScroll: true });
    if (typeof targetBtn.scrollIntoView === 'function') {
      targetBtn.scrollIntoView({ block: 'nearest', behavior: 'instant' as ScrollBehavior });
    }
    return { action: 'focused_choice', focusedIndex: prevIndex };
  }

  clearEinkHardwareFocus(root);
  if (container && container.scrollTop > 0) {
    if (typeof container.scrollBy === 'function') {
      container.scrollBy({
        top: -stepPx,
        behavior: 'instant' as ScrollBehavior,
      });
    } else {
      container.scrollTop = Math.max(0, container.scrollTop - stepPx);
    }
    return { action: 'scrolled', focusedIndex: null };
  }

  return { action: 'noop', focusedIndex: null };
}

/**
 * Стек модальных окон для корректного закрытия аппаратной кнопкой Back / popstate.
 */
export function pushEinkModalHistoryState(modalId: string): void {
  const cleanId = modalId.trim();
  if (!cleanId) return;
  if (openModalStack[openModalStack.length - 1] !== cleanId) {
    openModalStack = [...openModalStack, cleanId];
  }
  if (typeof window !== 'undefined' && window.history?.pushState) {
    try {
      window.history.pushState({ einkModalId: cleanId }, '');
    } catch {
      // Игнорируем ограничения sandbox history
    }
  }
}

export function popEinkModalHistoryState(modalId?: string): string | null {
  if (openModalStack.length === 0) return null;
  if (modalId) {
    const idx = openModalStack.lastIndexOf(modalId);
    if (idx === -1) return null;
    const removed = openModalStack[idx];
    openModalStack = [
      ...openModalStack.slice(0, idx),
      ...openModalStack.slice(idx + 1),
    ];
    return removed;
  }
  const top = openModalStack[openModalStack.length - 1];
  openModalStack = openModalStack.slice(0, -1);
  return top;
}

export function getOpenEinkModalStack(): readonly string[] {
  return [...openModalStack];
}

export function resetEinkModalStackForTests(): void {
  openModalStack = [];
}
