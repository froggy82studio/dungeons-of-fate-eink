/**
 * Беззвучная заглушка звукового модуля для E-Ink издания (Задача T177).
 * Полностью исключает создание AudioContext и аудио-слушателей на электронных книгах,
 * сохраняя совместимость API настроек для существующих тестов.
 */

import type { KeyValueStorage } from '../types/game';

export const SOUND_ENABLED_STORAGE_KEY = 'kniga_igra_sound_enabled_v1';

const memorySoundStorage = new Map<string, string>();

const fallbackSoundStorage: KeyValueStorage = {
  getItem(key: string): string | null {
    return memorySoundStorage.get(key) ?? null;
  },
  setItem(key: string, value: string): void {
    memorySoundStorage.set(key, value);
  },
  removeItem(key: string): void {
    memorySoundStorage.delete(key);
  },
};

function resolveSoundStorage(customStorage?: KeyValueStorage): KeyValueStorage {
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
  return fallbackSoundStorage;
}

export function isSoundEnabled(storage?: KeyValueStorage): boolean {
  const store = resolveSoundStorage(storage);
  const raw = store.getItem(SOUND_ENABLED_STORAGE_KEY);
  if (raw === null) {
    return true;
  }
  return raw !== 'false' && raw !== '0';
}

export function setSoundEnabled(
  enabled: boolean,
  storage?: KeyValueStorage,
): void {
  const store = resolveSoundStorage(storage);
  store.setItem(SOUND_ENABLED_STORAGE_KEY, enabled ? 'true' : 'false');
}

export function toggleSoundEnabled(storage?: KeyValueStorage): boolean {
  const next = !isSoundEnabled(storage);
  setSoundEnabled(next, storage);
  return next;
}

export function initMobileAudioUnlock(): () => void {
  return () => {};
}

export function playPageFlipSound(_storage?: KeyValueStorage): void {
  // Беззвучный режим на E-Ink
}

export function playDiceRollSound(_storage?: KeyValueStorage): void {
  // Беззвучный режим на E-Ink
}
