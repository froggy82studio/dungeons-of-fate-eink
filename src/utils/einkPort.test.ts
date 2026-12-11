import test from 'node:test';
import assert from 'node:assert/strict';
import type { KeyValueStorage } from '../types/game';
import {
  detectEinkDeviceModel,
  formatDeviceModelName,
  formatEinkEditionHeader,
  isGenericDeviceToken,
  parseDeviceModelFromUserAgent,
} from './deviceInfo';
import {
  computeEinkScrollStepPx,
  cycleEinkFontSize,
  DEFAULT_EINK_FONT_SIZE,
  EINK_CHOICE_AVAILABLE_ATTR,
  EINK_FONT_SIZE_STORAGE_KEY,
  EINK_HARDWARE_FOCUSED_ATTR,
  EINK_SCROLL_CONTAINER_ATTR,
  getOpenEinkModalStack,
  isEinkBackKey,
  isEinkBackwardKey,
  isEinkConfirmKey,
  isEinkEditableTarget,
  isEinkForwardKey,
  isScrolledToBottom,
  loadEinkFontSize,
  normalizeEinkFontSize,
  performEinkPageStep,
  popEinkModalHistoryState,
  pushEinkModalHistoryState,
  resetEinkModalStackForTests,
  saveEinkFontSize,
  stepEinkFontSize,
} from './einkHardwareKeys';

function createMemoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('T170: formatDeviceModelName объединяет бренд и модель без дублирования и отсеивает мусорные токены', () => {
  assert.equal(isGenericDeviceToken('unknown'), true);
  assert.equal(isGenericDeviceToken('K'), true);
  assert.equal(isGenericDeviceToken('ONYX'), false);

  assert.equal(formatDeviceModelName('ONYX', 'Darwin X'), 'ONYX Darwin X');
  assert.equal(
    formatDeviceModelName('ONYX', 'ONYX BOOX Darwin X'),
    'ONYX BOOX Darwin X',
  );
  assert.equal(formatDeviceModelName('unknown', 'PocketBook 740'), 'PocketBook 740');
  assert.equal(formatDeviceModelName('Android', 'K'), null);

  assert.equal(formatEinkEditionHeader('ONYX BOOX Page'), 'E-Ink Edition · ONYX BOOX Page');
  assert.equal(formatEinkEditionHeader(null), 'E-Ink Edition');
  assert.equal(formatEinkEditionHeader('   '), 'E-Ink Edition');
});

test('T170: parseDeviceModelFromUserAgent и detectEinkDeviceModel корректно определяют модель из Capacitor, Client Hints и UA', async () => {
  const booxUa =
    'Mozilla/5.0 (Linux; Android 11; ONYX BOOX Poke4 Lite Build/RKQ1.211103.002; wv) AppleWebKit/537.36';
  assert.equal(parseDeviceModelFromUserAgent(booxUa), 'ONYX BOOX Poke4 Lite');

  const desktopUa =
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36';
  assert.equal(parseDeviceModelFromUserAgent(desktopUa), null);

  const genericAndroidUa =
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36';
  assert.equal(parseDeviceModelFromUserAgent(genericAndroidUa), null);

  const fromCapacitor = await detectEinkDeviceModel({
    isNativePlatform: true,
    getDeviceInfo: async () => ({
      manufacturer: 'ONYX',
      model: 'BOOX Tab Ultra C',
      platform: 'android',
    }),
    userAgent: desktopUa,
  });
  assert.equal(fromCapacitor, 'ONYX BOOX Tab Ultra C');

  const fromHints = await detectEinkDeviceModel({
    isNativePlatform: false,
    getHighEntropyModel: async () => 'BOOX Leaf2',
    userAgent: genericAndroidUa,
  });
  assert.equal(fromHints, 'BOOX Leaf2');

  const fromUaFallback = await detectEinkDeviceModel({
    isNativePlatform: false,
    getHighEntropyModel: async () => 'K',
    userAgent: booxUa,
  });
  assert.equal(fromUaFallback, 'ONYX BOOX Poke4 Lite');
});

test('T171: управление кеглем чтения [16..24] в localStorage, цикличное и ступенчатое масштабирование', () => {
  const storage = createMemoryStorage();
  assert.equal(loadEinkFontSize(storage), DEFAULT_EINK_FONT_SIZE);

  assert.equal(normalizeEinkFontSize(19.4), 20);
  assert.equal(normalizeEinkFontSize(10), 16);
  assert.equal(normalizeEinkFontSize(99), 24);
  assert.equal(normalizeEinkFontSize('bad'), DEFAULT_EINK_FONT_SIZE);

  assert.equal(saveEinkFontSize(22, storage), 22);
  assert.equal(storage.getItem(EINK_FONT_SIZE_STORAGE_KEY), '22');
  assert.equal(loadEinkFontSize(storage), 22);

  assert.equal(cycleEinkFontSize(22), 24);
  assert.equal(cycleEinkFontSize(24), 16);
  assert.equal(cycleEinkFontSize(16), 18);

  assert.equal(stepEinkFontSize(24, 1), 24);
  assert.equal(stepEinkFontSize(16, -1), 16);
  assert.equal(stepEinkFontSize(20, 1), 22);
  assert.equal(stepEinkFontSize(20, -1), 18);
});

test('T171: классификация аппаратных клавиш, стека модалок и проверка границ скролла', () => {
  assert.equal(isEinkForwardKey('PageDown'), true);
  assert.equal(isEinkForwardKey('VolumeDown'), true);
  assert.equal(isEinkForwardKey('ArrowDown'), true);
  assert.equal(isEinkBackwardKey('PageUp'), true);
  assert.equal(isEinkBackwardKey('VolumeUp'), true);
  assert.equal(isEinkBackKey('Escape'), true);
  assert.equal(isEinkBackKey('GoBack'), true);
  assert.equal(isEinkBackKey('BrowserBack'), true);
  assert.equal(isEinkConfirmKey('Enter'), true);
  assert.equal(isEinkConfirmKey(' '), true);

  assert.equal(isEinkEditableTarget({ tagName: 'INPUT' }), true);
  assert.equal(isEinkEditableTarget({ tagName: 'TEXTAREA' }), true);
  assert.equal(isEinkEditableTarget({ tagName: 'BUTTON' }), false);
  assert.equal(isEinkEditableTarget({ isContentEditable: true }), true);

  assert.equal(computeEinkScrollStepPx(724), 579);
  assert.equal(computeEinkScrollStepPx(50), 80);

  assert.equal(
    isScrolledToBottom({ scrollTop: 288, clientHeight: 700, scrollHeight: 1000 }),
    true,
  );
  assert.equal(
    isScrolledToBottom({ scrollTop: 200, clientHeight: 700, scrollHeight: 1000 }),
    false,
  );

  resetEinkModalStackForTests();
  pushEinkModalHistoryState('adventurer-sheet');
  pushEinkModalHistoryState('chronicle');
  assert.deepEqual(getOpenEinkModalStack(), ['adventurer-sheet', 'chronicle']);
  assert.equal(popEinkModalHistoryState(), 'chronicle');
  assert.equal(popEinkModalHistoryState('adventurer-sheet'), 'adventurer-sheet');
  assert.deepEqual(getOpenEinkModalStack(), []);
});

test('T171: performEinkPageStep прокручивает на 80% и переключает фокус по доступным кнопкам выбора внизу страницы', () => {
  function createMockElement(tag: string, attrs: Record<string, string> = {}) {
    const map = new Map<string, string>(Object.entries(attrs));
    let focusedCount = 0;
    return {
      tag,
      scrollTop: 0,
      clientHeight: 500,
      scrollHeight: 900,
      get focusedCount() {
        return focusedCount;
      },
      getAttribute(name: string) {
        return map.get(name) ?? null;
      },
      setAttribute(name: string, val: string) {
        map.set(name, val);
      },
      removeAttribute(name: string) {
        map.delete(name);
      },
      focus() {
        focusedCount += 1;
      },
      scrollIntoView() {},
      scrollBy(opts: { top?: number }) {
        this.scrollTop += opts.top ?? 0;
      },
    };
  }

  const container = createMockElement('div', {
    [EINK_SCROLL_CONTAINER_ATTR]: 'true',
  });
  const choice1 = createMockElement('button', {
    [EINK_CHOICE_AVAILABLE_ATTR]: 'true',
  });
  const choice2 = createMockElement('button', {
    [EINK_CHOICE_AVAILABLE_ATTR]: 'true',
  });

  const mockRoot = {
    querySelectorAll(selector: string) {
      if (selector.includes(EINK_SCROLL_CONTAINER_ATTR)) {
        return [container];
      }
      if (selector.includes(EINK_CHOICE_AVAILABLE_ATTR)) {
        return [choice1, choice2];
      }
      if (selector.includes(EINK_HARDWARE_FOCUSED_ATTR)) {
        return [choice1, choice2].filter(
          (c) => c.getAttribute(EINK_HARDWARE_FOCUSED_ATTR) === 'true',
        );
      }
      return [];
    },
  } as unknown as ParentNode;

  // Шаг 1: страница не внизу -> мгновенный скролл на 80% от 500px = 400px
  const res1 = performEinkPageStep('forward', { root: mockRoot });
  assert.equal(res1.action, 'scrolled');
  assert.equal(container.scrollTop, 400);

  // Шаг 2: 400 + 500 >= 900 - 12 (в самом низу) -> фокус на choice1
  const res2 = performEinkPageStep('forward', { root: mockRoot });
  assert.equal(res2.action, 'focused_choice');
  assert.equal(res2.focusedIndex, 0);
  assert.equal(choice1.getAttribute(EINK_HARDWARE_FOCUSED_ATTR), 'true');

  // Шаг 3: ещё forward -> переход фокуса на choice2
  const res3 = performEinkPageStep('forward', { root: mockRoot });
  assert.equal(res3.action, 'focused_choice');
  assert.equal(res3.focusedIndex, 1);
  assert.equal(choice1.getAttribute(EINK_HARDWARE_FOCUSED_ATTR), null);
  assert.equal(choice2.getAttribute(EINK_HARDWARE_FOCUSED_ATTR), 'true');

  // Шаг 4: backward -> возврат на choice1
  const res4 = performEinkPageStep('backward', { root: mockRoot });
  assert.equal(res4.action, 'focused_choice');
  assert.equal(res4.focusedIndex, 0);
  assert.equal(choice1.getAttribute(EINK_HARDWARE_FOCUSED_ATTR), 'true');

  // Шаг 5: backward с choice1 -> снимает фокус и листает вверх
  const res5 = performEinkPageStep('backward', { root: mockRoot });
  assert.equal(res5.action, 'scrolled');
  assert.equal(container.scrollTop, 0);
  assert.equal(choice1.getAttribute(EINK_HARDWARE_FOCUSED_ATTR), null);
});
