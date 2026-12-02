import type { DeviceInfo } from '@capacitor/device';

export const EINK_EDITION_BASE_LABEL = 'E-Ink Edition';

const IGNORED_GENERIC_VALUES = new Set([
  '',
  'unknown',
  'n/a',
  'na',
  'none',
  'null',
  'undefined',
  'k',
  'android',
  'web',
  'localhost',
]);

const IGNORED_WEB_OS_MODELS = new Set([
  'macintosh',
  'macintel',
  'windows',
  'win32',
  'win64',
  'linux',
  'linux x86_64',
  'linux aarch64',
  'linux armv7l',
  'linux armv8l',
  'chromeos',
  'cros',
  'x11',
]);

function normalizeDeviceToken(value?: string | null): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.replace(/\s+/g, ' ').trim();
  if (!trimmed) return '';
  if (IGNORED_GENERIC_VALUES.has(trimmed.toLowerCase())) {
    return '';
  }
  return trimmed;
}

/**
 * Форматирует наименование модели устройства из ресурсов Android/Capacitor
 * без дублирования производителя (например: `ONYX` + `Darwin X` -> `ONYX Darwin X`,
 * а `ONYX` + `ONYX BOOX Darwin X` -> `ONYX BOOX Darwin X`).
 */
export function formatDeviceModelName(info: {
  manufacturer?: string | null;
  model?: string | null;
  platform?: string | null;
}): string | null {
  const rawModel = normalizeDeviceToken(info.model);
  if (!rawModel) return null;

  const isWebPlatform = info.platform === 'web';
  if (isWebPlatform && IGNORED_WEB_OS_MODELS.has(rawModel.toLowerCase())) {
    return null;
  }

  const rawManufacturer = isWebPlatform ? '' : normalizeDeviceToken(info.manufacturer);
  if (!rawManufacturer) {
    return rawModel;
  }

  const modelLower = rawModel.toLowerCase();
  const manufacturerLower = rawManufacturer.toLowerCase();
  if (modelLower === manufacturerLower || modelLower.includes(manufacturerLower)) {
    return rawModel;
  }

  return `${rawManufacturer} ${rawModel}`;
}

/**
 * Извлекает модель Android-устройства из User-Agent, если приложение открыто
 * в браузере или WebView без нативного плагина.
 */
export function parseAndroidModelFromUserAgent(userAgent?: string | null): string | null {
  if (typeof userAgent !== 'string' || !userAgent.trim()) return null;
  const androidMatch = userAgent.match(/Android\s+[^;)]+;\s*([^;)]+?)(?:\s+Build\/|;|\))/i);
  if (!androidMatch) return null;

  const candidate = normalizeDeviceToken(androidMatch[1]);
  if (!candidate) return null;
  if (/^(mobile|tablet|wv|linux)$/i.test(candidate)) return null;

  return candidate;
}

/**
 * Формирует строку для верхней шапки титульного листа:
 * `"E-Ink Edition · <Модель устройства>"` или `"E-Ink Edition"`, если модель не определена.
 */
export function formatEinkEditionHeader(deviceModel?: string | null): string {
  const cleanModel = normalizeDeviceToken(deviceModel);
  if (!cleanModel) {
    return EINK_EDITION_BASE_LABEL;
  }
  return `${EINK_EDITION_BASE_LABEL} · ${cleanModel}`;
}

export interface DetectDeviceDeps {
  getDeviceInfo?: () => Promise<Partial<DeviceInfo>>;
  getHighEntropyModel?: () => Promise<string | undefined>;
  userAgent?: string;
}

/**
 * Читает наименование модели устройства из нативных ресурсов Android через `@capacitor/device`
 * (с аккуратным fallback через User-Agent / Client Hints при запуске в WebView/браузере).
 */
export async function detectEinkDeviceModel(deps?: DetectDeviceDeps): Promise<string | null> {
  // 1. Нативный Capacitor Device API (Android APK: android.os.Build.MANUFACTURER + MODEL)
  try {
    const info = deps?.getDeviceInfo
      ? await deps.getDeviceInfo()
      : await (await import('@capacitor/device')).Device.getInfo();

    const formatted = formatDeviceModelName({
      manufacturer: info?.manufacturer,
      model: info?.model,
      platform: info?.platform,
    });
    if (formatted) {
      return formatted;
    }
  } catch {
    // Продолжаем к fallback, если нативный плагин недоступен в текущей среде
  }

  // 2. Client Hints API (актуальный Chromium / Android WebView)
  try {
    let hintModel: string | undefined;
    if (deps?.getHighEntropyModel) {
      hintModel = await deps.getHighEntropyModel();
    } else if (typeof navigator !== 'undefined') {
      const navWithUAData = navigator as Navigator & {
        userAgentData?: {
          getHighEntropyValues?: (hints: string[]) => Promise<{ model?: string }>;
        };
      };
      const hints = await navWithUAData.userAgentData?.getHighEntropyValues?.(['model']);
      hintModel = hints?.model;
    }

    const formattedHint = formatDeviceModelName({ model: hintModel });
    if (formattedHint) {
      return formattedHint;
    }
  } catch {
    // Игнорируем ошибку Client Hints
  }

  // 3. Fallback из User-Agent (Android браузер / WebView)
  const ua =
    deps?.userAgent ??
    (typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string'
      ? navigator.userAgent
      : '');

  return parseAndroidModelFromUserAgent(ua);
}
