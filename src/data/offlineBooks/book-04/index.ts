/**
 * Сборщик четвёртой полной офлайн книги-игры «Архипелаг Железного Прилива» (500 параграфов, 5 актов).
 * Работает на 100% без API-ключа и без сетевых запросов, используя морскую стимпанк-тему гравюр исходов.
 */

import type { OfflineBookDefinition, StoryParagraph } from '../../../types/game';
import { ACT1_PARAGRAPHS } from './act1';
import { ACT2_PARAGRAPHS } from './act2';
import { ACT3_PARAGRAPHS } from './act3';
import { ACT4_PARAGRAPHS } from './act4';
import { ACT5_PARAGRAPHS } from './act5';

const ALL_BOOK04_PARAGRAPHS: readonly StoryParagraph[] = [
  ...ACT1_PARAGRAPHS,
  ...ACT2_PARAGRAPHS,
  ...ACT3_PARAGRAPHS,
  ...ACT4_PARAGRAPHS,
  ...ACT5_PARAGRAPHS,
];

const PARAGRAPHS_MAP: Record<number, StoryParagraph> = {};
for (const paragraph of ALL_BOOK04_PARAGRAPHS) {
  PARAGRAPHS_MAP[paragraph.number] = paragraph;
}

export const IRON_TIDE_OFFLINE_BOOK: OfflineBookDefinition = {
  id: 'iron-tide-offline',
  title: 'Архипелаг Железного Прилива',
  subtitle: 'Полная книга-игра · 500 параграфов',
  synopsis:
    'Угольные пароходы исчезают в туманах Архипелага Железного Прилива, а на рифы выбрасывает пустые медные скафандры. Нанятый на броненосный катер «Кальмар», вы расследуете сговор лоцманов среди островов и спускаетесь на батискафе к затопленной верфи-некрополю.',
  coverImage: '/covers/iron-tide.jpg',
  handsCoverImage: '/covers/iron-tide-hands.jpg',
  outcomeEngravingTheme: 'maritime',
  paragraphsCount: ALL_BOOK04_PARAGRAPHS.length,
  estimatedSteps: '60–80 шагов',
  paragraphsMap: PARAGRAPHS_MAP,
};
