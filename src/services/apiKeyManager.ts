/**
 * Клиентский менеджер доступа к ключу Gemini API (Задача T008).
 * Поддерживает встроенный интерфейс Google AI Studio (window.aistudio.hasSelectedApiKey / openSelectKey)
 * и резервное хранение пользовательского ключа в localStorage при запуске вне AI Studio.
 */

import type { KeyValueStorage } from '../types/game';

export const CUSTOM_API_KEY_STORAGE_KEY = 'kniga_igra_custom_api_key_v1';

export const SELECT_KEY_PROMPT_MESSAGE =
  'Подключите бесплатную печать страниц через свой обычный аккаунт Google, чтобы книга сочиняла живое приключение.';

const memoryKeyStorage = new Map<string, string>();

let platformKeySelectedByUser = false;
let platformProxyKeyRejected = false;

type ApiKeyRejectionListener = (message: string) => void;
const rejectionListeners = new Set<ApiKeyRejectionListener>();

export function subscribeToApiKeyRejection(
  listener: ApiKeyRejectionListener,
): () => void {
  rejectionListeners.add(listener);
  return () => {
    rejectionListeners.delete(listener);
  };
}

function notifyApiKeyRejection(message: string): void {
  for (const listener of rejectionListeners) {
    try {
      listener(message);
    } catch {
      // Игнорируем ошибки слушателей UI
    }
  }
}

const fallbackKeyStorage: KeyValueStorage = {
  getItem(key: string): string | null {
    return memoryKeyStorage.get(key) ?? null;
  },
  setItem(key: string, value: string): void {
    memoryKeyStorage.set(key, value);
  },
  removeItem(key: string): void {
    memoryKeyStorage.delete(key);
  },
};

function resolveStorage(customStorage?: KeyValueStorage): KeyValueStorage {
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
    // Игнорируем ошибку доступа к localStorage в приватном режиме
  }
  return fallbackKeyStorage;
}

/**
 * Проверяет, является ли строка пустой, технической заглушкой или встроенным прокси-токеном среды.
 */
export function isBuiltInProxyOrPlaceholderKey(value: unknown): boolean {
  if (typeof value !== 'string') return true;
  const trimmed = value.trim();
  if (trimmed.length === 0) return true;
  const upper = trimmed.toUpperCase();
  return (
    trimmed === 'MY_GEMINI_API_KEY' ||
    trimmed === 'YOUR_GEMINI_API_KEY' ||
    trimmed === 'YOUR_API_KEY' ||
    trimmed === 'undefined' ||
    trimmed === 'null' ||
    upper.includes('PROXY') ||
    upper.startsWith('AI_STUDIO_') ||
    upper.startsWith('AISTUDIO_')
  );
}

function isUsableKeyString(value: unknown): value is string {
  return typeof value === 'string' && !isBuiltInProxyOrPlaceholderKey(value);
}

function readEnvVar(name: 'API_KEY' | 'GEMINI_API_KEY'): string {
  // 1. Динамическое чтение из globalThis.process.env (не затирается статическим define Vite)
  try {
    const runtimeProcess = (globalThis as Record<string, unknown>)['process'] as
      | { env?: Record<string, unknown> }
      | undefined;
    const runtimeValue = runtimeProcess?.env?.[name];
    if (isUsableKeyString(runtimeValue)) {
      return runtimeValue.trim();
    }
  } catch {
    // Игнорируем в окружении без доступа к globalThis.process
  }

  // 2. Статическое чтение через process.env (подставляется Vite define или Node.js)
  try {
    const staticValue =
      name === 'API_KEY' ? process.env.API_KEY : process.env.GEMINI_API_KEY;
    if (isUsableKeyString(staticValue)) {
      return staticValue.trim();
    }
  } catch {
    // В браузере без полифилла process безопасно возвращаем пустую строку
  }
  return '';
}

/**
 * Проверяет, запущено ли приложение внутри контейнера Google AI Studio
 * с поддержкой диалога выбора ключа window.aistudio.
 */
export function isAIStudioEnvironment(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.aistudio !== 'undefined' &&
    typeof window.aistudio.hasSelectedApiKey === 'function' &&
    typeof window.aistudio.openSelectKey === 'function'
  );
}

/**
 * Читает пользовательский ключ из localStorage (валиден, если задан пользователем и не является прокси-заглушкой).
 */
export function getStoredCustomApiKey(storage?: KeyValueStorage): string {
  const store = resolveStorage(storage);
  const raw = store.getItem(CUSTOM_API_KEY_STORAGE_KEY);
  if (!raw) return '';
  const trimmed = raw.trim();
  if (isBuiltInProxyOrPlaceholderKey(trimmed)) {
    return '';
  }
  return trimmed;
}

/**
 * Сохраняет пользовательский ключ в localStorage.
 */
export function setStoredCustomApiKey(
  apiKey: string,
  storage?: KeyValueStorage,
): void {
  const store = resolveStorage(storage);
  const trimmed = apiKey.trim();
  if (!trimmed || isBuiltInProxyOrPlaceholderKey(trimmed)) {
    store.removeItem(CUSTOM_API_KEY_STORAGE_KEY);
    return;
  }
  platformProxyKeyRejected = false;
  store.setItem(CUSTOM_API_KEY_STORAGE_KEY, trimmed);
}

/**
 * Удаляет сохранённый пользовательский ключ из localStorage.
 */
export function clearStoredCustomApiKey(storage?: KeyValueStorage): void {
  const store = resolveStorage(storage);
  store.removeItem(CUSTOM_API_KEY_STORAGE_KEY);
}

/**
 * Возвращает синхронно известный активный ключ API.
 * ВАЖНО: игнорирует process.env.GEMINI_API_KEY (и любые токены среды), если пользователь
 * сам не задал ключ в localStorage и не выбрал его через window.aistudio.hasSelectedApiKey().
 */
export function resolveActiveApiKey(storage?: KeyValueStorage): string {
  const customKey = getStoredCustomApiKey(storage);
  if (customKey) {
    return customKey;
  }

  if (platformKeySelectedByUser && !platformProxyKeyRejected) {
    const platformKey = readEnvVar('API_KEY') || readEnvVar('GEMINI_API_KEY');
    if (platformKey) {
      return platformKey;
    }
  }

  return '';
}

/**
 * Асинхронно проверяет и возвращает подтверждённый пользователем ключ API
 * перед запросом к Gemini API (в storyGenerator.ts и imageGenerator.ts).
 * Ключ считается валидным ТОЛЬКО если он:
 * 1) сохранён пользователем в localStorage, ИЛИ
 * 2) выбран пользователем через window.aistudio.openSelectKey() / hasSelectedApiKey(),
 * и не является встроенным прокси-токеном среды.
 */
export async function resolveVerifiedApiKey(
  storage?: KeyValueStorage,
): Promise<string> {
  const customKey = getStoredCustomApiKey(storage);
  if (customKey) {
    return customKey;
  }

  if (platformKeySelectedByUser && !platformProxyKeyRejected) {
    const selectedPlatformKey =
      readEnvVar('API_KEY') || readEnvVar('GEMINI_API_KEY');
    if (
      selectedPlatformKey &&
      !isBuiltInProxyOrPlaceholderKey(selectedPlatformKey)
    ) {
      return selectedPlatformKey;
    }
  }

  if (isAIStudioEnvironment() && window.aistudio) {
    try {
      const hasPlatformKey = await window.aistudio.hasSelectedApiKey();
      if (hasPlatformKey) {
        const platformKey = readEnvVar('API_KEY') || readEnvVar('GEMINI_API_KEY');
        if (platformKey && !isBuiltInProxyOrPlaceholderKey(platformKey)) {
          platformKeySelectedByUser = true;
          return platformKey;
        }
      }
    } catch {
      // Переходим к возврату пустого ключа
    }
  }

  platformKeySelectedByUser = false;
  return '';
}

/**
 * Проверяет, подключён ли ключ пользователем (в localStorage или через window.aistudio.hasSelectedApiKey()).
 * Полностью игнорирует встроенный process.env.GEMINI_API_KEY на новом ПК, если пользователь сам не подключил ключ.
 */
export async function checkHasSelectedApiKey(
  storage?: KeyValueStorage,
): Promise<boolean> {
  const customKey = getStoredCustomApiKey(storage);
  if (customKey.length > 0) {
    return true;
  }

  if (platformProxyKeyRejected) {
    platformKeySelectedByUser = false;
    return false;
  }

  if (platformKeySelectedByUser) {
    const platformKey = readEnvVar('API_KEY') || readEnvVar('GEMINI_API_KEY');
    if (!platformKey || !isBuiltInProxyOrPlaceholderKey(platformKey)) {
      return true;
    }
  }

  if (isAIStudioEnvironment() && window.aistudio) {
    try {
      const hasPlatformKey = await window.aistudio.hasSelectedApiKey();
      if (hasPlatformKey) {
        const platformKey = readEnvVar('API_KEY') || readEnvVar('GEMINI_API_KEY');
        if (!platformKey || !isBuiltInProxyOrPlaceholderKey(platformKey)) {
          platformKeySelectedByUser = true;
          return true;
        }
      }
    } catch {
      // Если мост AI Studio недоступен, считаем ключ неподключённым
    }
  }

  platformKeySelectedByUser = false;
  return false;
}

/**
 * Открывает стандартный диалог подключения через Google AI Studio (window.aistudio.openSelectKey()).
 * Возвращает true, если диалог платформы был вызван.
 */
export async function requestPlatformApiKeySelection(): Promise<boolean> {
  if (
    typeof window !== 'undefined' &&
    typeof window.aistudio?.openSelectKey === 'function'
  ) {
    platformProxyKeyRejected = false;
    await window.aistudio.openSelectKey();
    platformKeySelectedByUser = true;
    return true;
  }
  return false;
}

/**
 * Сбрасывает статус подтверждённого платформенного ключа при ошибке авторизации.
 */
export function markPlatformApiKeyInvalid(): void {
  platformKeySelectedByUser = false;
}

function extractRawErrorText(error: unknown): string {
  const parts: string[] = [];
  if (error instanceof Error) {
    parts.push(error.message);
  } else if (typeof error === 'string') {
    parts.push(error);
  }
  try {
    const serialized = JSON.stringify(error ?? '');
    if (serialized && serialized !== '{}') {
      parts.push(serialized);
    }
  } catch {
    // Игнорируем циклические объекты
  }
  return parts.join(' ');
}

/**
 * Распознаёт ошибку встроенного прокси-токена среды PROXY_GENERATION_DISABLED,
 * возникающую при попытке генерации без подключённого аккаунта Google.
 */
export function isProxyGenerationDisabledError(error: unknown): boolean {
  const normalized = extractRawErrorText(error).toLowerCase();
  return (
    normalized.includes('proxy_generation_disabled') ||
    normalized.includes('proxy generation is disabled') ||
    normalized.includes('proxy generation disabled')
  );
}

/**
 * При получении ошибки PROXY_GENERATION_DISABLED помечает встроенный прокси-токен как невалидный,
 * автоматически вызывает window.aistudio.openSelectKey(), уведомляет UI и возвращает дружелюбную подсказку.
 */
export async function handleProxyGenerationDisabledError(): Promise<string> {
  platformProxyKeyRejected = true;
  platformKeySelectedByUser = false;

  if (
    typeof window !== 'undefined' &&
    typeof window.aistudio?.openSelectKey === 'function'
  ) {
    try {
      await window.aistudio.openSelectKey();
    } catch {
      // Игнорируем ошибку закрытия диалога
    }
  }

  notifyApiKeyRejection(SELECT_KEY_PROMPT_MESSAGE);
  return SELECT_KEY_PROMPT_MESSAGE;
}

/**
 * Распознаёт ошибку недействительного или неподключённого доступа
 * (включая "PROXY_GENERATION_DISABLED", "Requested entity was not found" и "API_KEY_INVALID"),
 * при которой требуется подключение аккаунта Google.
 */
export function isApiKeyInvalidOrNotFoundError(error: unknown): boolean {
  if (isProxyGenerationDisabledError(error)) {
    return true;
  }
  const normalized = extractRawErrorText(error).toLowerCase();
  return (
    normalized.includes('requested entity was not found') ||
    normalized.includes('api_key_invalid') ||
    normalized.includes('api key not valid') ||
    normalized.includes('invalid api key') ||
    normalized.includes('api key is missing') ||
    normalized.includes('unregistered callers') ||
    normalized.includes('unauthenticated') ||
    normalized.includes('не подключён ключ gemini') ||
    normalized.includes('выбрать ключ') ||
    normalized.includes('подключите бесплатную печать')
  );
}

/**
 * Преобразует сырую ошибку SDK (включая JSON-ответы вида {"error":{"code":...,"message":...}})
 * в понятное игроку сообщение на русском языке в книжной стилистике без технического JSON-мусора.
 */
export function formatGeminiErrorMessage(error: unknown): string {
  if (isProxyGenerationDisabledError(error)) {
    return SELECT_KEY_PROMPT_MESSAGE;
  }

  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'Сбой соединения с типографией';

  const normalized = rawMessage.toLowerCase();

  if (
    normalized.includes('user location is not supported') ||
    normalized.includes('failed_precondition')
  ) {
    return 'Прямой доступ к печати страниц ограничен для вашего региона (FAILED_PRECONDITION)';
  }

  if (
    normalized.includes('resource_exhausted') ||
    normalized.includes('"code":429') ||
    normalized.includes('"code": 429') ||
    normalized.includes('quota')
  ) {
    return 'Типография сейчас перегружена запросами — подождите минуту или смените аккаунт Google (код 429)';
  }

  if (
    normalized.includes('not_found') ||
    normalized.includes('"code":404') ||
    normalized.includes('"code": 404') ||
    normalized.includes('is not found')
  ) {
    return 'Модель набора текста временно недоступна для выбранного аккаунта Google (код 404)';
  }

  if (
    normalized.includes('permission_denied') ||
    normalized.includes('"code":403') ||
    normalized.includes('"code": 403')
  ) {
    return 'Доступ к печати страниц не подтверждён — выберите аккаунт Google заново (код 403)';
  }

  // Если сообщение является JSON-строкой вида {"error":{"message":"..."}}, извлекаем чистое поле message
  const jsonStart = rawMessage.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(rawMessage.slice(jsonStart)) as {
        error?: { code?: number; status?: string; message?: string };
        message?: string;
      };
      const innerMsg = parsed?.error?.message ?? parsed?.message;
      const innerCode = parsed?.error?.code;
      if (typeof innerMsg === 'string' && innerMsg.trim().length > 0) {
        if (innerMsg.toLowerCase().includes('proxy_generation_disabled')) {
          return SELECT_KEY_PROMPT_MESSAGE;
        }
        const cleanMsg = innerMsg.trim().slice(0, 140);
        return innerCode ? `Код ${innerCode}: ${cleanMsg}` : cleanMsg;
      }
    } catch {
      // Если JSON обрезан или невалиден, очищаем фигурные скобки ниже
    }
  }

  return rawMessage.replace(/[{}"]/g, '').trim().slice(0, 140) || 'Сбой соединения с типографией';
}
