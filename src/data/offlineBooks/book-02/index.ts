/**
 * Сборщик второй полной офлайн книги-игры «Лабиринт Забытого Чародея» (450 параграфов, 5 актов).
 * Работает на 100% без API-ключа Gemini и без сетевых запросов.
 */

import type { OfflineBookDefinition, StoryParagraph } from '../../../types/game';
import { ACT1_PARAGRAPHS } from './act1';
import { ACT2_PARAGRAPHS } from './act2';
import { ACT3_PARAGRAPHS } from './act3';
import { ACT4_PARAGRAPHS } from './act4';
import { ACT5_PARAGRAPHS } from './act5';

const ALL_BOOK02_PARAGRAPHS: readonly StoryParagraph[] = [
  ...ACT1_PARAGRAPHS,
  ...ACT2_PARAGRAPHS,
  ...ACT3_PARAGRAPHS,
  ...ACT4_PARAGRAPHS,
  ...ACT5_PARAGRAPHS,
];

const PARAGRAPHS_MAP: Record<number, StoryParagraph> = {};
for (const paragraph of ALL_BOOK02_PARAGRAPHS) {
  PARAGRAPHS_MAP[paragraph.number] = paragraph;
}

export const FORGOTTEN_MAGE_OFFLINE_BOOK: OfflineBookDefinition = {
  id: 'forgotten-mage-offline',
  title: 'Лабиринт Забытого Чародея',
  subtitle: 'Полная книга-игра · 450 параграфов',
  synopsis:
    'Под руинами старого монастыря раскинулся подземный лабиринт чародея Малгрима, полный механических ловушек, каменных стражей и забытых гримуаров.',
  coverImage: '/covers/forgotten-mage.jpg',
  handsCoverImage: '/covers/forgotten-mage-hands.jpg',
  paragraphsCount: ALL_BOOK02_PARAGRAPHS.length,
  estimatedSteps: '60–75 шагов',
  paragraphsMap: PARAGRAPHS_MAP,
};
