/**
 * Реалистичные вертикальные книжные обложки (3:4, без лишних внутренних рамок и текста)
 * для 3 предустановленных книг-игр и пользовательской летописи в высококонтрастном
 * чёрно-белом режиме E-Ink (grayscale contrast-125, Задача T079).
 */

import { useEffect, useState } from 'react';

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
  readonly fallbackBg: string;
  readonly accentColor: string;
}

export const PRESET_COVER_MAP: Readonly<Record<string, PresetCoverDescriptor>> = {
  'black-fortress': {
    testId: 'preset-cover-black-fortress',
    imagePath: '/covers/black-fortress.jpg',
    handsImagePath: '/covers/black-fortress-hands.jpg',
    fallbackBg: '#FFFFFF',
    accentColor: '#000000',
  },
  'forgotten-sorcerer': {
    testId: 'preset-cover-forgotten-sorcerer',
    imagePath: '/covers/forgotten-mage.jpg',
    handsImagePath: '/covers/forgotten-mage-hands.jpg',
    fallbackBg: '#FFFFFF',
    accentColor: '#000000',
  },
  'forgotten-mage': {
    testId: 'preset-cover-forgotten-sorcerer',
    imagePath: '/covers/forgotten-mage.jpg',
    handsImagePath: '/covers/forgotten-mage-hands.jpg',
    fallbackBg: '#FFFFFF',
    accentColor: '#000000',
  },
  'forgotten-mage-labyrinth': {
    testId: 'preset-cover-forgotten-sorcerer',
    imagePath: '/covers/forgotten-mage.jpg',
    handsImagePath: '/covers/forgotten-mage-hands.jpg',
    fallbackBg: '#FFFFFF',
    accentColor: '#000000',
  },
  'swamp-curse': {
    testId: 'preset-cover-swamp-curse',
    imagePath: '/covers/swamp-road.jpg',
    handsImagePath: '/covers/swamp-road-hands.jpg',
    fallbackBg: '#FFFFFF',
    accentColor: '#000000',
  },
  'swamp-road': {
    testId: 'preset-cover-swamp-curse',
    imagePath: '/covers/swamp-road.jpg',
    handsImagePath: '/covers/swamp-road-hands.jpg',
    fallbackBg: '#FFFFFF',
    accentColor: '#000000',
  },
  'swamp-road-curse': {
    testId: 'preset-cover-swamp-curse',
    imagePath: '/covers/swamp-road.jpg',
    handsImagePath: '/covers/swamp-road-hands.jpg',
    fallbackBg: '#FFFFFF',
    accentColor: '#000000',
  },
};

export const CUSTOM_BOOK_HANDS_IMAGE_PATH = '/covers/custom-book-hands.jpg';
export const CUSTOM_DEFAULT_COVER_IMAGE_PATH = '/covers/custom-default-cover.jpg';

/**
 * Возвращает путь к живописной сцене осмотра книги от первого лица («Книга в руках»)
 * для заданного идентификатора квеста.
 */
export function resolveBookInHandsImagePath(questId: string): string {
  const normalizedId = questId.trim().toLowerCase();
  return PRESET_COVER_MAP[normalizedId]?.handsImagePath ?? CUSTOM_BOOK_HANDS_IMAGE_PATH;
}

/**
 * Возвращает путь к контрастной обложке-гравюре книги для показа на чистом белом листе `#FFFFFF`.
 */
export function resolveBookCoverImagePath(
  questId: string,
  coverImageUrl?: string,
): string {
  if (coverImageUrl && coverImageUrl.trim().length > 0) {
    return coverImageUrl;
  }
  const normalizedId = questId.trim().toLowerCase();
  return PRESET_COVER_MAP[normalizedId]?.imagePath ?? CUSTOM_DEFAULT_COVER_IMAGE_PATH;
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

  const resolvedImageUrl = resolveBookCoverImagePath(questId, coverImageUrl);
  const [imageLoadFailed, setImageLoadFailed] = useState<boolean>(false);

  useEffect(() => {
    setImageLoadFailed(false);
  }, [resolvedImageUrl]);

  const containerTestId = presetDescriptor?.testId ?? 'preset-cover-custom';
  const showRasterImage = Boolean(resolvedImageUrl) && !imageLoadFailed;

  return (
    <div
      className={`relative overflow-hidden bg-[#FFFFFF] select-none ${className}`}
      data-testid={containerTestId}
    >
      {showRasterImage ? (
        <img
          src={resolvedImageUrl}
          alt={`Обложка книги «${title}»`}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImageLoadFailed(true)}
          data-testid="book-cover-image"
          className="w-full h-full object-cover object-center block grayscale contrast-[1.45] brightness-[1.15]"
        />
      ) : (
        /* Резервный стилизованный штриховой гравюрный фон E-Ink (#FFFFFF / #000000) */
        <svg
          viewBox="0 0 300 400"
          className="w-full h-full block"
          preserveAspectRatio="xMidYMid slice"
          role="img"
          aria-label={`Гравюрная обложка книги «${title}»`}
        >
          <defs>
            <pattern
              id={`engraving-hatch-${normalizedId}`}
              width="8"
              height="8"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(35)"
            >
              <line x1="0" y1="0" x2="0" y2="8" stroke="#000000" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="300" height="400" fill="#FFFFFF" />
          <rect width="300" height="400" fill={`url(#engraving-hatch-${normalizedId})`} />
          <rect x="24" y="24" width="252" height="352" fill="#FFFFFF" stroke="#000000" strokeWidth="4" />
          <path
            d="M90 310 L90 165 C90 95 210 95 210 165 L210 310 Z"
            fill="#FFFFFF"
            stroke="#000000"
            strokeWidth="3"
          />
          <line x1="110" y1="275" x2="190" y2="145" stroke="#000000" strokeWidth="3" />
          <line x1="190" y1="275" x2="110" y2="145" stroke="#000000" strokeWidth="3" />
          <rect
            x="132"
            y="192"
            width="36"
            height="36"
            rx="4"
            fill="#FFFFFF"
            stroke="#000000"
            strokeWidth="3"
          />
          <circle cx="141" cy="201" r="3" fill="#000000" />
          <circle cx="150" cy="210" r="3" fill="#000000" />
          <circle cx="159" cy="219" r="3" fill="#000000" />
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
