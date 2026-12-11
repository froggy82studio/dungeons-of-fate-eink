/**
 * Автоопределение модели E-Ink устройства (Задача T170).
 * Использует @capacitor/device в Android APK и безопасный fallback через
 * User-Agent Client Hints / navigator.userAgent в браузере и WebView.
 */

import { Capacitor } from '@capacitor/core';
import { Device } from '@capacitor/device';

const GENERIC_DEVICE_TOKENS = new Set([
  '',
  'k',
  'unknown',
  'android',
  'web',
  'localhost',
  'macintosh',
  'windows',
  'linux',
  'chromeos',
  'x86_64',
  'aarch64',
  'armv7l',
  'arm64',
  'safari',
  'chrome',
  'mozilla',
  'webkit',
  'generic',
  'mobile',
  'wv',
]);

export function isGenericDeviceToken(value: unknown): boolean {
  if (typeof value !== 'string') return true;
  const trimmed = value.trim();
  if (trimmed.length === 0) return true;
  return GENERIC_DEVICE_TOKENS.has(trimmed.toLowerCase());
}

/**
 * Объединяет производителя и модель устройства без дублирования бренда.
 * Например: ("ONYX", "Darwin X") -> "ONYX Darwin X",
 *           ("ONYX", "ONYX BOOX Darwin X") -> "ONYX BOOX Darwin X".
 */
export function formatDeviceModelName(
  manufacturer?: string | null,
  model?: string | null,
): string | null {
  const cleanManufacturer = !isGenericDeviceToken(manufacturer)
    ? String(manufacturer).trim().replace(/\s+/g, ' ')
    : '';
  const cleanModel = !isGenericDeviceToken(model)
    ? String(model).trim().replace(/\s+/g, ' ')
    : '';

  if (!cleanManufacturer && !cleanModel) {
    return null;
  }
  if (!cleanManufacturer) {
    return cleanModel;
  }
  if (!cleanModel) {
    return cleanManufacturer;
  }

  const lowerManufacturer = cleanManufacturer.toLowerCase();
  const lowerModel = cleanModel.toLowerCase();

  if (
    lowerModel === lowerManufacturer ||
    lowerModel.startsWith(`${lowerManufacturer} `) ||
    lowerModel.includes(lowerManufacturer)
  ) {
    return cleanModel;
  }

  return `${cleanManufacturer} ${cleanModel}`;
}

/**
 * Извлекает модель Android-устройства из строки User-Agent (например, ONYX BOOX, PocketBook, Meebook).
 */
export function parseDeviceModelFromUserAgent(userAgent: string): string | null {
  if (typeof userAgent !== 'string' || userAgent.trim().length === 0) {
    return null;
  }

  const androidMatch = userAgent.match(
    /Android\s+[^;)]+;\s*(?:[a-z]{2}(?:-[A-Z]{2})?;\s*)?([^;)]+?)(?:\s+Build\/|;|\))/i,
  );

  if (androidMatch && androidMatch[1]) {
    const candidate = androidMatch[1]
      .replace(/\bwv\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!isGenericDeviceToken(candidate)) {
      return candidate;
    }
  }

  const ereaderMatch = userAgent.match(
    /\b((?:ONYX\s+)?BOOX[^;)/]*|PocketBook[^;)/]*|Meebook[^;)/]*|Bigme[^;)/]*|Kindle[^;)/]*|Kobo[^;)/]*)\b/i,
  );
  if (ereaderMatch && ereaderMatch[1]) {
    const candidate = ereaderMatch[1].replace(/\s+/g, ' ').trim();
    if (!isGenericDeviceToken(candidate)) {
      return candidate;
    }
  }

  return null;
}

export interface DetectDeviceModelOptions {
  readonly isNativePlatform?: boolean;
  readonly getDeviceInfo?: () => Promise<{
    readonly manufacturer?: string;
    readonly model?: string;
    readonly platform?: string;
  }>;
  readonly getHighEntropyModel?: () => Promise<string | undefined>;
  readonly userAgent?: string;
}

/**
 * Асинхронно определяет модель устройства в Capacitor APK или браузере/WebView.
 */
export async function detectEinkDeviceModel(
  options?: DetectDeviceModelOptions,
): Promise<string | null> {
  const isNative =
    options?.isNativePlatform ??
    (typeof Capacitor !== 'undefined' && typeof Capacitor.isNativePlatform === 'function'
      ? Capacitor.isNativePlatform()
      : false);

  if (isNative || options?.getDeviceInfo) {
    try {
      const info = options?.getDeviceInfo
        ? await options.getDeviceInfo()
        : await Device.getInfo();
      const formatted = formatDeviceModelName(info?.manufacturer, info?.model);
      if (formatted) {
        return formatted;
      }
    } catch {
      // Переходим к браузерному fallback
    }
  }

  if (options?.getHighEntropyModel) {
    try {
      const hintModel = await options.getHighEntropyModel();
      const formatted = formatDeviceModelName(null, hintModel);
      if (formatted) {
        return formatted;
      }
    } catch {
      // Игнорируем ошибку Client Hints
    }
  } else if (typeof navigator !== 'undefined') {
    const uaData = (
      navigator as Navigator & {
        userAgentData?: {
          getHighEntropyValues?: (
            hints: readonly string[],
          ) => Promise<{ readonly model?: string }>;
        };
      }
    ).userAgentData;

    if (typeof uaData?.getHighEntropyValues === 'function') {
      try {
        const hints = await uaData.getHighEntropyValues(['model']);
        const formatted = formatDeviceModelName(null, hints?.model);
        if (formatted) {
          return formatted;
        }
      } catch {
        // Игнорируем недоступность Client Hints
      }
    }
  }

  const uaString =
    options?.userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  return parseDeviceModelFromUserAgent(uaString);
}

/**
 * Форматирует строку издания для шапки Титульного листа:
 * `"E-Ink Edition · <Модель>"` или `"E-Ink Edition"`.
 */
export function formatEinkEditionHeader(model?: string | null): string {
  const clean = typeof model === 'string' ? model.trim() : '';
  return clean.length > 0 ? `E-Ink Edition · ${clean}` : 'E-Ink Edition';
}
