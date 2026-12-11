/**
 * Хранилище пользовательской полки «Мои книги» в localStorage.
 * Позволяет сохранять понравившиеся сгенерированные сюжеты вместе с их
 * нарисованной обложкой (до 6 книг, чтобы исключить переполнение квоты localStorage).
 */

import type { KeyValueStorage, QuestPassport } from '../types/game';
import { deriveBookTitleFromTheme } from './gameEngine';

export const SAVED_CUSTOM_BOOKS_STORAGE_KEY = 'dungeons_of_fate_saved_custom_books_v1';
export const MAX_SAVED_CUSTOM_BOOKS = 6;

export interface SavedCustomBook {
  readonly id: string;
  readonly title: string;
  readonly theme: string;
  readonly coverImageUrl: string;
  readonly coverPrompt?: string;
  readonly createdAt: string;
}

function resolveStorage(customStorage?: KeyValueStorage): KeyValueStorage | null {
  if (customStorage) {
    return customStorage;
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

function normalizeThemeKey(theme: string): string {
  return theme.trim().toLowerCase().replace(/\s+/g, ' ');
}

function resolveShortBookTitle(title: string | undefined, theme: string): string {
  const cleanTheme = theme.trim();
  const cleanTitle = (title ?? '').trim();
  if (
    !cleanTitle ||
    (cleanTitle.toLowerCase() === cleanTheme.toLowerCase() && cleanTheme.length > 32)
  ) {
    return deriveBookTitleFromTheme(cleanTheme);
  }
  return cleanTitle;
}

function isValidSavedCustomBook(candidate: unknown): candidate is SavedCustomBook {
  if (!candidate || typeof candidate !== 'object') {
    return false;
  }
  const rec = candidate as Record<string, unknown>;
  return (
    typeof rec.id === 'string' &&
    rec.id.trim().length > 0 &&
    typeof rec.title === 'string' &&
    rec.title.trim().length > 0 &&
    typeof rec.theme === 'string' &&
    rec.theme.trim().length > 0 &&
    typeof rec.coverImageUrl === 'string' &&
    rec.coverImageUrl.trim().length > 0 &&
    typeof rec.createdAt === 'string'
  );
}

/**
 * Загружает список сохранённых книг с полки «Мои книги» из localStorage.
 */
export function loadSavedCustomBooks(
  storage?: KeyValueStorage,
): readonly SavedCustomBook[] {
  const targetStorage = resolveStorage(storage);
  if (!targetStorage) {
    return [];
  }

  try {
    const raw = targetStorage.getItem(SAVED_CUSTOM_BOOKS_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter(isValidSavedCustomBook)
      .slice(0, MAX_SAVED_CUSTOM_BOOKS)
      .map((book) => ({
        ...book,
        title: resolveShortBookTitle(book.title, book.theme),
      }));
  } catch {
    return [];
  }
}

function persistSavedBooksList(
  books: readonly SavedCustomBook[],
  storage?: KeyValueStorage,
): readonly SavedCustomBook[] {
  const targetStorage = resolveStorage(storage);
  const capped = books.slice(0, MAX_SAVED_CUSTOM_BOOKS);
  if (!targetStorage) {
    return capped;
  }

  // Защита от QuotaExceededError: если все книги с base64-обложками не помещаются,
  // последовательно вытесняем самые старые записи с конца полки.
  let workingList = [...capped];
  while (workingList.length > 0) {
    try {
      targetStorage.setItem(
        SAVED_CUSTOM_BOOKS_STORAGE_KEY,
        JSON.stringify(workingList),
      );
      return workingList;
    } catch {
      workingList = workingList.slice(0, workingList.length - 1);
    }
  }

  try {
    targetStorage.removeItem(SAVED_CUSTOM_BOOKS_STORAGE_KEY);
  } catch {
    // Игнорируем ошибки очистки
  }
  return [];
}

/**
 * Добавляет (или обновляет) сгенерированную книгу с обложкой на полку «Мои книги».
 * Соблюдает жёсткий лимит MAX_SAVED_CUSTOM_BOOKS (6 книг), вытесняя самую старую книгу при переполнении.
 */
export function saveCustomBookToShelf(
  params: {
    readonly id?: string;
    readonly title?: string;
    readonly theme: string;
    readonly coverImageUrl: string;
    readonly coverPrompt?: string;
    readonly createdAt?: string;
  },
  storage?: KeyValueStorage,
): readonly SavedCustomBook[] {
  const cleanTheme = params.theme.trim();
  const cleanTitle = resolveShortBookTitle(params.title, cleanTheme);
  const cleanCoverUrl = params.coverImageUrl.trim();
  const cleanCoverPrompt = params.coverPrompt?.trim() || undefined;

  const existing = loadSavedCustomBooks(storage);
  if (!cleanTheme || !cleanCoverUrl) {
    return existing;
  }

  const normalizedKey = normalizeThemeKey(cleanTheme);
  const matchingExisting = existing.find(
    (book) => normalizeThemeKey(book.theme) === normalizedKey,
  );

  const newEntry: SavedCustomBook = {
    id:
      params.id?.trim() ||
      matchingExisting?.id ||
      `saved-book-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: cleanTitle,
    theme: cleanTheme,
    coverImageUrl: cleanCoverUrl,
    ...(cleanCoverPrompt
      ? { coverPrompt: cleanCoverPrompt }
      : matchingExisting?.coverPrompt
        ? { coverPrompt: matchingExisting.coverPrompt }
        : {}),
    createdAt: params.createdAt ?? new Date().toISOString(),
  };

  const withoutDuplicate = existing.filter(
    (book) =>
      book.id !== newEntry.id &&
      normalizeThemeKey(book.theme) !== normalizedKey,
  );

  const updated = [newEntry, ...withoutDuplicate].slice(0, MAX_SAVED_CUSTOM_BOOKS);
  return persistSavedBooksList(updated, storage);
}

/**
 * Удаляет («сжигает в костре») книгу с полки «Мои книги» по её идентификатору.
 */
export function removeSavedCustomBook(
  bookId: string,
  storage?: KeyValueStorage,
): readonly SavedCustomBook[] {
  const existing = loadSavedCustomBooks(storage);
  const filtered = existing.filter((book) => book.id !== bookId);
  return persistSavedBooksList(filtered, storage);
}

/**
 * Проверяет, сохранена ли уже книга с данной темой и обложкой на полке «Мои книги».
 */
export function isCustomBookSavedOnShelf(
  theme: string,
  coverImageUrl: string | undefined,
  savedBooks: readonly SavedCustomBook[],
): boolean {
  const cleanTheme = theme.trim();
  const cleanCover = coverImageUrl?.trim() ?? '';
  if (!cleanTheme || !cleanCover) {
    return false;
  }
  const normalizedKey = normalizeThemeKey(cleanTheme);
  return savedBooks.some(
    (book) =>
      normalizeThemeKey(book.theme) === normalizedKey &&
      book.coverImageUrl === cleanCover,
  );
}

/**
 * Преобразует сохранённую книгу с полки «Мои книги» в паспорт квеста QuestPassport.
 */
export function toQuestPassportFromSavedBook(
  book: SavedCustomBook,
): QuestPassport {
  return {
    id: book.id,
    title: book.title,
    premise: book.theme,
    coverImageUrl: book.coverImageUrl,
    coverPrompt:
      book.coverPrompt ||
      `Dark 1990s fantasy book cover scene for quest: ${book.theme}`,
  };
}
