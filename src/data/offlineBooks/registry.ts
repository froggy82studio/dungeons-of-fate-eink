/**
 * Универсальный реестр полных автономных книг-игр (Спецификация 008, Задача T089).
 * Позволяет подключать неограниченное количество книг-игр по единому шаблону:
 * каждая книга хранится в своей папке `book-NN/` (act1.ts..act5.ts + index.ts)
 * и регистрируется в массиве OFFLINE_BOOKS без лимита на количество томов.
 */

import type {
  OfflineBookDefinition,
  OfflineBookMetadata,
  QuestPassport,
  StoryParagraph,
} from '../../types/game';

import { shuffleOfflineBookParagraphs } from '../../utils/offlineBookShuffler';
import { BLACK_FORTRESS_OFFLINE_BOOK } from './book-01';
import { FORGOTTEN_MAGE_OFFLINE_BOOK } from './book-02';
import { SWAMP_ROAD_OFFLINE_BOOK } from './book-03';
import { IRON_TIDE_OFFLINE_BOOK } from './book-04';

export const OFFLINE_BOOK_BADGE_CONTEXT =
  'ПОЛНАЯ ОФФЛАЙН-КНИГА • БЕЗ КЛЮЧА И ИНТЕРНЕТА';

/**
 * Сырые исходные определения книг (с линейной нумерацией 1..N для редактуры и аудита).
 */
export const RAW_OFFLINE_BOOKS: readonly OfflineBookDefinition[] = [
  BLACK_FORTRESS_OFFLINE_BOOK,
  FORGOTTEN_MAGE_OFFLINE_BOOK,
  SWAMP_ROAD_OFFLINE_BOOK,
  IRON_TIDE_OFFLINE_BOOK,
];

/**
 * Реестр подключённых полных офлайн-книг с детерминированной перемешанной нумерацией
 * параграфов в духе печатных книг-игр 1990-х (масштабируется без ограничения томов).
 */
export const OFFLINE_BOOKS: readonly OfflineBookDefinition[] =
  RAW_OFFLINE_BOOKS.map((book) => shuffleOfflineBookParagraphs(book));

function normalizeBookId(id: string | undefined): string {
  return (id ?? '').trim().toLowerCase();
}

/**
 * Находит полную офлайн-книгу по её идентификатору (по умолчанию в реестре OFFLINE_BOOKS).
 */
export function getOfflineBookById(
  bookId: string | undefined,
  books: readonly OfflineBookDefinition[] = OFFLINE_BOOKS,
): OfflineBookDefinition | undefined {
  const target = normalizeBookId(bookId);
  if (!target) return undefined;
  return books.find((book) => normalizeBookId(book.id) === target);
}

/**
 * Возвращает список метаданных всех доступных полных офлайн-книг.
 */
export function listOfflineBookMetadata(
  books: readonly OfflineBookDefinition[] = OFFLINE_BOOKS,
): readonly OfflineBookMetadata[] {
  return books.map(
    ({
      id,
      title,
      subtitle,
      synopsis,
      coverImage,
      handsCoverImage,
      outcomeEngravingTheme,
      paragraphsCount,
      estimatedSteps,
    }) => ({
      id,
      title,
      subtitle,
      synopsis,
      coverImage,
      handsCoverImage,
      ...(outcomeEngravingTheme ? { outcomeEngravingTheme } : {}),
      paragraphsCount,
      estimatedSteps,
    }),
  );
}

/**
 * Извлекает параграф по номеру из конкретной полной офлайн-книги без сетевых запросов.
 */
export function getOfflineBookParagraph(
  bookId: string | undefined,
  paragraphNumber: number,
  books: readonly OfflineBookDefinition[] = OFFLINE_BOOKS,
): StoryParagraph | null {
  const book = getOfflineBookById(bookId, books);
  if (!book) return null;
  const paragraph = book.paragraphsMap[paragraphNumber];
  return paragraph ?? null;
}

/**
 * Преобразует метаданные полной офлайн-книги в QuestPassport для игрового состояния.
 */
export function toQuestPassportFromOfflineBook(
  book: OfflineBookMetadata,
): QuestPassport {
  return {
    id: book.id,
    offlineBookId: book.id,
    title: book.title,
    premise: book.synopsis,
    coverImageUrl: book.coverImage,
    coverPrompt: '',
  };
}

/**
 * Проверяет, относится ли QuestPassport к зарегистрированной полной офлайн-книге.
 */
export function isRegisteredOfflineBookPassport(
  passport: Pick<QuestPassport, 'id' | 'offlineBookId'> | null | undefined,
  books: readonly OfflineBookDefinition[] = OFFLINE_BOOKS,
): boolean {
  if (!passport) return false;
  if (passport.offlineBookId) {
    return Boolean(getOfflineBookById(passport.offlineBookId, books));
  }
  return Boolean(getOfflineBookById(passport.id, books));
}
