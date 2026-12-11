/**
 * Сборщик первой полной офлайн книги-игры «Тайна Чёрной Крепости» (450 параграфов, 5 актов).
 * Работает на 100% без API-ключа Gemini и без сетевых запросов.
 */

import type { OfflineBookDefinition, StoryParagraph } from '../../../types/game';
import { ACT1_PARAGRAPHS } from './act1';
import { ACT2_PARAGRAPHS } from './act2';
import { ACT3_PARAGRAPHS } from './act3';
import { ACT4_PARAGRAPHS } from './act4';
import { ACT5_PARAGRAPHS } from './act5';

const ALL_BOOK01_PARAGRAPHS: readonly StoryParagraph[] = [
  ...ACT1_PARAGRAPHS,
  ...ACT2_PARAGRAPHS,
  ...ACT3_PARAGRAPHS,
  ...ACT4_PARAGRAPHS,
  ...ACT5_PARAGRAPHS,
];

const PARAGRAPHS_MAP: Record<number, StoryParagraph> = {};
for (const paragraph of ALL_BOOK01_PARAGRAPHS) {
  PARAGRAPHS_MAP[paragraph.number] = paragraph;
}

export const BLACK_FORTRESS_OFFLINE_BOOK: OfflineBookDefinition = {
  id: 'black-fortress-offline',
  title: 'Тайна Чёрной Крепости',
  subtitle: 'Полная книга-игра · 450 параграфов',
  synopsis:
    'В глубине гранитных башен Чёрной Крепости скрыт древний скипетр королей. Вам предстоит проникнуть за ворота цитадели и сокрушить её тёмного владыку.',
  coverImage: '/covers/black-fortress.jpg',
  handsCoverImage: '/covers/black-fortress-hands.jpg',
  paragraphsCount: ALL_BOOK01_PARAGRAPHS.length,
  estimatedSteps: '60–65 шагов',
  paragraphsMap: PARAGRAPHS_MAP,
};
