/**
 * Книжные обложки 3:4 в высококонтрастном монохромном E-Ink исполнении (Задача T178).
 */

import { useEffect, useState } from 'react';
import { getOfflineBookById } from '../data/offlineBooks/registry';
import type { QuestPassport } from '../types/game';

interface PresetBookCoverArtProps {
  readonly questId: string;
  readonly title: string;
  readonly coverImageUrl?: string;
  readonly className?: string;
  readonly showTitleBanner?: boolean;
}

export interface PresetCoverDescriptor {
  readonly testId: string;
  readonly imagePath: string;
  readonly handsImagePath: string;
}

export const PRESET_COVER_MAP: Readonly<Record<string, PresetCoverDescriptor>> = {
  'black-fortress': {
    testId: 'preset-cover-black-fortress',
    imagePath: '/covers/black-fortress.jpg',
    handsImagePath: '/covers/black-fortress-hands.jpg',
  },
  'black-fortress-offline': {
    testId: 'preset-cover-black-fortress',
    imagePath: '/covers/black-fortress.jpg',
    handsImagePath: '/covers/black-fortress-hands.jpg',
  },
  'forgotten-sorcerer': {
    testId: 'preset-cover-forgotten-sorcerer',
    imagePath: '/covers/forgotten-mage.jpg',
    handsImagePath: '/covers/forgotten-mage-hands.jpg',
  },
  'forgotten-mage-offline': {
    testId: 'preset-cover-forgotten-sorcerer',
    imagePath: '/covers/forgotten-mage.jpg',
    handsImagePath: '/covers/forgotten-mage-hands.jpg',
  },
  'forgotten-mage': {
    testId: 'preset-cover-forgotten-sorcerer',
    imagePath: '/covers/forgotten-mage.jpg',
    handsImagePath: '/covers/forgotten-mage-hands.jpg',
  },
  'forgotten-mage-labyrinth': {
    testId: 'preset-cover-forgotten-sorcerer',
    imagePath: '/covers/forgotten-mage.jpg',
    handsImagePath: '/covers/forgotten-mage-hands.jpg',
  },
  'swamp-curse': {
    testId: 'preset-cover-swamp-curse',
    imagePath: '/covers/swamp-road.jpg',
    handsImagePath: '/covers/swamp-road-hands.jpg',
  },
  'swamp-road': {
    testId: 'preset-cover-swamp-curse',
    imagePath: '/covers/swamp-road.jpg',
    handsImagePath: '/covers/swamp-road-hands.jpg',
  },
  'swamp-road-curse': {
    testId: 'preset-cover-swamp-curse',
    imagePath: '/covers/swamp-road.jpg',
    handsImagePath: '/covers/swamp-road-hands.jpg',
  },
  'swamp-road-offline': {
    testId: 'preset-cover-swamp-curse',
    imagePath: '/covers/swamp-road.jpg',
    handsImagePath: '/covers/swamp-road-hands.jpg',
  },
  'iron-tide': {
    testId: 'preset-cover-iron-tide',
    imagePath: '/covers/iron-tide.jpg',
    handsImagePath: '/covers/iron-tide-hands.jpg',
  },
  'iron-tide-offline': {
    testId: 'preset-cover-iron-tide',
    imagePath: '/covers/iron-tide.jpg',
    handsImagePath: '/covers/iron-tide-hands.jpg',
  },
  'iron-tide-archipelago': {
    testId: 'preset-cover-iron-tide',
    imagePath: '/covers/iron-tide.jpg',
    handsImagePath: '/covers/iron-tide-hands.jpg',
  },
};

export const CUSTOM_BOOK_HANDS_IMAGE_PATH = '/covers/custom-book-hands.jpg';
export const CUSTOM_DEFAULT_COVER_IMAGE_PATH = '/covers/custom-default-cover.jpg';

export function resolveBookInHandsImagePath(
  questId: string,
  quest?: Pick<QuestPassport, 'id' | 'offlineBookId'>,
): string {
  const offlineBook = getOfflineBookById(quest?.offlineBookId ?? questId);
  if (offlineBook?.handsCoverImage) {
    return offlineBook.handsCoverImage;
  }
  const normalizedId = questId.trim().toLowerCase();
  return PRESET_COVER_MAP[normalizedId]?.handsImagePath ?? CUSTOM_BOOK_HANDS_IMAGE_PATH;
}

export function PresetBookCoverArt({
  questId,
  title,
  coverImageUrl,
  className = 'w-full h-full',
  showTitleBanner = false,
}: PresetBookCoverArtProps) {
  const normalizedId = questId.trim().toLowerCase();
  const presetDescriptor = PRESET_COVER_MAP[normalizedId];

  const resolvedImageUrl =
    coverImageUrl || presetDescriptor?.imagePath || CUSTOM_DEFAULT_COVER_IMAGE_PATH;
  const [imageLoadFailed, setImageLoadFailed] = useState<boolean>(false);

  useEffect(() => {
    setImageLoadFailed(false);
  }, [resolvedImageUrl]);

  const containerTestId = presetDescriptor?.testId ?? 'preset-cover-custom';
  const showRasterImage = Boolean(resolvedImageUrl) && !imageLoadFailed;
  const isAlreadyQuantized = resolvedImageUrl.startsWith('data:image/');
  const imageFilterClass = isAlreadyQuantized
    ? 'grayscale'
    : 'grayscale brightness-[1.24] contrast-[1.02]';

  return (
    <div
      className={`relative overflow-hidden bg-[#FFFFFF] select-none ${className}`}
      data-testid={containerTestId}
    >
      {showRasterImage ? (
        <img
          src={resolvedImageUrl}
          alt={`Обложка книги «${title}»`}
          referrerPolicy="no-referrer"
          onError={() => setImageLoadFailed(true)}
          data-testid="book-cover-image"
          className={`w-full h-full object-cover object-center block ${imageFilterClass}`}
        />
      ) : (
        <svg
          viewBox="0 0 300 400"
          className="w-full h-full block bg-[#FFFFFF]"
          preserveAspectRatio="xMidYMid slice"
          role="img"
          aria-label={`Гравюрная обложка книги «${title}»`}
        >
          <defs>
            <pattern
              id={`eink-hatch-${normalizedId}`}
              width="8"
              height="8"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <line x1="0" y1="0" x2="0" y2="8" stroke="#D9D9D9" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="300" height="400" fill="#FFFFFF" />
          <rect width="300" height="400" fill={`url(#eink-hatch-${normalizedId})`} />
          <rect x="16" y="16" width="268" height="368" fill="none" stroke="#000000" strokeWidth="3" />
          <path
            d="M90 310 L90 165 C90 95 210 95 210 165 L210 310 Z"
            fill="#FFFFFF"
            stroke="#000000"
            strokeWidth="3"
          />
          <line x1="110" y1="275" x2="190" y2="145" stroke="#000000" strokeWidth="3.2" />
          <line x1="190" y1="275" x2="110" y2="145" stroke="#000000" strokeWidth="3.2" />
          <rect
            x="132"
            y="192"
            width="36"
            height="36"
            rx="4"
            fill="#FFFFFF"
            stroke="#000000"
            strokeWidth="2.5"
          />
          <circle cx="141" cy="201" r="2.8" fill="#000000" />
          <circle cx="150" cy="210" r="2.8" fill="#000000" />
          <circle cx="159" cy="219" r="2.8" fill="#000000" />
        </svg>
      )}

      {showTitleBanner && (
        <div className="pointer-events-none absolute inset-x-2 bottom-2 bg-[#FFFFFF] border-2 border-[#000000] px-2 py-1 text-center">
          <div className="font-[var(--font-display)] text-[10px] uppercase tracking-widest text-[#000000] font-bold truncate">
            «{title}»
          </div>
        </div>
      )}
    </div>
  );
}
