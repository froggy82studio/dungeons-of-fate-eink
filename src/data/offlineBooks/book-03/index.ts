/**
 * Сборщик третьей полной офлайн книги-игры «Проклятие Болотного Тракта» (500 параграфов, 5 актов).
 * Работает на 100% без API-ключа Gemini и без сетевых запросов.
 */

import type { OfflineBookDefinition, StoryParagraph } from '../../../types/game';
import { ACT1_PARAGRAPHS } from './act1';
import { ACT2_PARAGRAPHS } from './act2';
import { ACT3_PARAGRAPHS } from './act3';
import { ACT4_PARAGRAPHS } from './act4';
import { ACT5_PARAGRAPHS } from './act5';

const ALL_BOOK03_PARAGRAPHS: readonly StoryParagraph[] = [
  ...ACT1_PARAGRAPHS,
  ...ACT2_PARAGRAPHS,
  ...ACT3_PARAGRAPHS,
  ...ACT4_PARAGRAPHS,
  ...ACT5_PARAGRAPHS,
];

const PARAGRAPHS_MAP: Record<number, StoryParagraph> = {};
for (const paragraph of ALL_BOOK03_PARAGRAPHS) {
  PARAGRAPHS_MAP[paragraph.number] = paragraph;
}

export const SWAMP_ROAD_OFFLINE_BOOK: OfflineBookDefinition = {
  id: 'swamp-road-offline',
  title: 'Проклятие Болотного Тракта',
  subtitle: 'Полная книга-игра · 500 параграфов',
  synopsis:
    'Торговый тракт через Гиблые Топи окутан ядовитым туманом, а королевский обоз с Ковчегом Печати Границы исчез без следа. Староста пограничной заставы нанял вас найти источник проклятия — не подозревая, что вы раскроете его собственное предательство.',
  coverImage: '/covers/swamp-road.jpg',
  handsCoverImage: '/covers/swamp-road-hands.jpg',
  paragraphsCount: ALL_BOOK03_PARAGRAPHS.length,
  estimatedSteps: '60–80 шагов',
  paragraphsMap: PARAGRAPHS_MAP,
};
