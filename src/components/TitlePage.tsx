/**
 * Одноколоночный портретный Титульный лист для E-Ink ридеров (Задачи T178, T181).
 * Построен в единой полосе max-w-[536px] mx-auto на фоне #FFFFFF без горизонтальных
 * каруселей, звука, теней и цветных акцентов.
 */

import { useEffect, useRef, useState } from 'react';
import { Clover, Flame, Heart, Search, Sword } from 'lucide-react';
import type {
  GameState,
  HeroEquipmentSlots,
  HeroOriginId,
  HeroStats,
  InitialHeroRollDetails,
  InventoryItem,
  QuestPassport,
} from '../types/game';
import {
  checkHasSelectedApiKey,
  clearStoredCustomApiKey,
  getStoredCustomApiKey,
  requestPlatformApiKeySelection,
  setStoredCustomApiKey,
  subscribeToApiKeyRejection,
} from '../services/apiKeyManager';
import {
  getOfflineBookById,
  isRegisteredOfflineBookPassport,
  OFFLINE_BOOKS,
  toQuestPassportFromOfflineBook,
} from '../data/offlineBooks/registry';
import {
  generateBookCoverIllustration,
  getLastPollinationsOutcome,
  getRemainingPollinationsCooldownSeconds,
} from '../services/imageGenerator';
import {
  detectEinkDeviceModel,
  formatEinkEditionHeader,
} from '../utils/deviceInfo';
import {
  isEinkBackKey,
  popEinkModalHistoryState,
  pushEinkModalHistoryState,
} from '../utils/einkHardwareKeys';
import {
  CUSTOM_DEFAULT_COVER_IMAGE_PATH,
  DEFAULT_QUEST_PRESETS,
  deriveBookTitleFromTheme,
  generateRandomQuestTheme,
  getGameStateStatusBadge,
  HERO_ORIGIN_LIST,
  HERO_ORIGINS,
  MAX_CLUES,
  pickRandomHeroOrigin,
  resolveStoryAct,
  rollInitialHeroStats,
} from '../utils/gameEngine';
import {
  isCustomBookSavedOnShelf,
  loadSavedCustomBooks,
  removeSavedCustomBook,
  saveCustomBookToShelf,
  type SavedCustomBook,
  toQuestPassportFromSavedBook,
} from '../utils/savedBooksStorage';
import { BookInHandsModal } from './BookInHandsModal';
import { DiceRoller } from './DiceRoller';
import { PresetBookCoverArt } from './PresetBookCoverArt';

export interface TitlePageProps {
  readonly savedGame: GameState | null;
  readonly bookmarksCount?: number;
  readonly bookmarkPresence?: readonly [boolean, boolean, boolean];
  readonly isGeneratingFirstPage: boolean;
  readonly generationError: string | null;
  readonly requiresKeyReselection?: boolean;
  readonly onApiKeyStatusChange?: (connected: boolean) => void;
  readonly onStartNewGame: (params: {
    questPassport: QuestPassport;
    hero: HeroStats;
    inventory: readonly InventoryItem[];
    equippedGear?: HeroEquipmentSlots;
    heroOrigin: HeroOriginId;
  }) => void;
  readonly onContinueSavedGame: () => void;
  readonly onClearAutosave?: () => void;
  readonly onRetryFirstPage?: () => void;
  readonly onUseOfflineFallbackFirstPage?: () => void;
  readonly onOpenBookmarks?: () => void;
}

function normalizeShowcaseTitle(title: string): string {
  return title.trim().toLowerCase().replace(/ё/g, 'е');
}

export function TitlePage({
  savedGame,
  bookmarksCount = 0,
  bookmarkPresence = [false, false, false],
  isGeneratingFirstPage,
  generationError,
  requiresKeyReselection = false,
  onApiKeyStatusChange,
  onStartNewGame,
  onContinueSavedGame,
  onClearAutosave,
  onRetryFirstPage,
  onUseOfflineFallbackFirstPage,
  onOpenBookmarks,
}: TitlePageProps) {
  const [deviceModel, setDeviceModel] = useState<string | null>(null);
  const [confirmClearAutosave, setConfirmClearAutosave] = useState<boolean>(false);

  const visiblePresetQuests = DEFAULT_QUEST_PRESETS.filter(
    (preset) =>
      !OFFLINE_BOOKS.some(
        (book) =>
          normalizeShowcaseTitle(book.title) === normalizeShowcaseTitle(preset.title),
      ),
  );
  const hasOfflineBooks = OFFLINE_BOOKS.length > 0;
  const defaultShelfTab: 'presets' | 'offline' = hasOfflineBooks
    ? 'offline'
    : 'presets';
  const defaultSelectedBookId =
    OFFLINE_BOOKS[0]?.id ??
    visiblePresetQuests[0]?.id ??
    DEFAULT_QUEST_PRESETS[0].id;

  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    defaultSelectedBookId,
  );
  const [useCustomTheme, setUseCustomTheme] = useState<boolean>(false);
  const [customThemeLine, setCustomThemeLine] = useState<string>('');
  const [customCoverPrompt, setCustomCoverPrompt] = useState<string>('');
  const [activeShelfTab, setActiveShelfTab] = useState<
    'presets' | 'offline' | 'saved'
  >(defaultShelfTab);
  const [savedBooks, setSavedBooks] = useState<readonly SavedCustomBook[]>(() =>
    loadSavedCustomBooks(),
  );

  const [selectedOrigin, setSelectedOrigin] = useState<HeroOriginId>(() =>
    pickRandomHeroOrigin(),
  );
  const [rollDetails, setRollDetails] = useState<InitialHeroRollDetails>(() =>
    rollInitialHeroStats(undefined, selectedOrigin),
  );
  const [rollCounter, setRollCounter] = useState<number>(1);
  const [hasRolledManually, setHasRolledManually] = useState<boolean>(false);

  const [hasApiKey, setHasApiKey] = useState<boolean>(false);
  const [localKeyPrompt, setLocalKeyPrompt] = useState<string | null>(null);
  const [showManualKeyInput, setShowManualKeyInput] = useState<boolean>(false);
  const [manualKeyDraft, setManualKeyDraft] = useState<string>(() =>
    getStoredCustomApiKey(),
  );
  const [showConnectPromptCard, setShowConnectPromptCard] =
    useState<boolean>(false);
  const [pendingStartQuest, setPendingStartQuest] =
    useState<QuestPassport | null>(null);
  const connectPromptCardRef = useRef<HTMLDivElement | null>(null);

  const [coverUrlsByKey, setCoverUrlsByKey] = useState<
    Readonly<Record<string, string>>
  >({});
  const [isGeneratingCover, setIsGeneratingCover] = useState<boolean>(false);
  const [coverBillingNotice, setCoverBillingNotice] = useState<string | null>(
    null,
  );

  const [inspectedQuest, setInspectedQuest] = useState<QuestPassport | null>(
    null,
  );

  // Автоопределение модели E-Ink ридера для колонтитула
  useEffect(() => {
    let mounted = true;
    void detectEinkDeviceModel().then((detected) => {
      if (mounted) {
        setDeviceModel(detected);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Стек истории и аппаратная кнопка Back для окна осмотра «Книга в руках»
  useEffect(() => {
    if (!inspectedQuest) return;
    pushEinkModalHistoryState('book-in-hands');

    const handlePopState = () => {
      popEinkModalHistoryState('book-in-hands');
      setInspectedQuest(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEinkBackKey(event.key)) {
        event.preventDefault();
        popEinkModalHistoryState('book-in-hands');
        setInspectedQuest(null);
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
      popEinkModalHistoryState('book-in-hands');
    };
  }, [Boolean(inspectedQuest)]);

  useEffect(() => {
    let mounted = true;
    checkHasSelectedApiKey().then((ready) => {
      if (mounted) {
        setHasApiKey(ready);
        onApiKeyStatusChange?.(ready);
      }
    });
    const unsubscribe = subscribeToApiKeyRejection((message) => {
      if (mounted) {
        setHasApiKey(false);
        setShowConnectPromptCard(true);
        setLocalKeyPrompt(message);
        onApiKeyStatusChange?.(false);
      }
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [requiresKeyReselection]);

  const handleConnectGeminiKey = async () => {
    try {
      const opened = await requestPlatformApiKeySelection();
      if (opened) {
        setHasApiKey(true);
        setLocalKeyPrompt(null);
        setShowConnectPromptCard(false);
        onApiKeyStatusChange?.(true);
        return;
      }
    } catch {
      // Открываем поле ручного ввода ключа
    }
    setShowManualKeyInput(true);
  };

  const handleSaveManualKey = () => {
    const trimmed = manualKeyDraft.trim();
    if (!trimmed) {
      clearStoredCustomApiKey();
      setHasApiKey(false);
      onApiKeyStatusChange?.(false);
      return;
    }
    setStoredCustomApiKey(trimmed);
    const saved = getStoredCustomApiKey();
    const isValid = saved.length > 0;
    setHasApiKey(isValid);
    onApiKeyStatusChange?.(isValid);
    if (isValid) {
      setLocalKeyPrompt(null);
      setShowManualKeyInput(false);
      if (showConnectPromptCard) {
        setShowConnectPromptCard(false);
        onStartNewGame({
          questPassport: pendingStartQuest ?? activeQuestPassport,
          hero: rollDetails.hero,
          inventory: rollDetails.inventory,
          equippedGear: rollDetails.equippedGear,
          heroOrigin: rollDetails.origin,
        });
      }
    }
  };

  const handleClearManualKey = () => {
    clearStoredCustomApiKey();
    setManualKeyDraft('');
    checkHasSelectedApiKey().then((ready) => {
      setHasApiKey(ready);
      onApiKeyStatusChange?.(ready);
    });
  };

  const handleSelectOrigin = (originId: HeroOriginId) => {
    if (originId === selectedOrigin) return;
    setSelectedOrigin(originId);
    setRollDetails(rollInitialHeroStats(undefined, originId));
    setRollCounter((prev) => prev + 1);
  };

  const handleRollFateDice = () => {
    const nextRoll = rollInitialHeroStats(undefined, selectedOrigin);
    setRollDetails(nextRoll);
    setRollCounter((prev) => prev + 1);
    setHasRolledManually(true);
  };

  const handlePickRandomPremise = () => {
    const generated = generateRandomQuestTheme(customThemeLine);
    setUseCustomTheme(true);
    setCustomThemeLine(generated.theme);
    setCustomCoverPrompt(generated.coverPrompt);
    setCoverBillingNotice(null);
  };

  const cleanCustomThemeLine =
    customThemeLine.trim().length > 0
      ? customThemeLine.trim()
      : 'Поиск пропавшей экспедиции в катакомбах под Замком Ворона';
  const customCoverLookupKey = `custom-quest::${cleanCustomThemeLine}`;
  const uniqueGeneratedCoverUrl = coverUrlsByKey[customCoverLookupKey];
  const hasUniqueGeneratedCover = Boolean(uniqueGeneratedCoverUrl);

  const customQuestPassport: QuestPassport = {
    id: 'custom-quest',
    title: deriveBookTitleFromTheme(cleanCustomThemeLine),
    premise: cleanCustomThemeLine,
    coverPrompt: customThemeLine.trim().length > 0 ? customCoverPrompt : '',
    coverImageUrl: uniqueGeneratedCoverUrl ?? CUSTOM_DEFAULT_COVER_IMAGE_PATH,
  };

  const isCurrentCustomBookSaved = isCustomBookSavedOnShelf(
    customQuestPassport.premise,
    customQuestPassport.coverImageUrl,
    savedBooks,
  );

  const handleSaveCurrentBookToShelf = () => {
    const updatedBooks = saveCustomBookToShelf({
      title: customQuestPassport.title,
      theme: customQuestPassport.premise,
      coverImageUrl:
        customQuestPassport.coverImageUrl ?? CUSTOM_DEFAULT_COVER_IMAGE_PATH,
      coverPrompt: customQuestPassport.coverPrompt,
    });
    setSavedBooks(updatedBooks);
  };

  const handleBurnSavedBook = (bookId: string) => {
    const updatedBooks = removeSavedCustomBook(bookId);
    setSavedBooks(updatedBooks);
    if (selectedPresetId === bookId) {
      if (updatedBooks.length > 0) {
        setSelectedPresetId(updatedBooks[0].id);
      } else if (OFFLINE_BOOKS.length > 0) {
        setSelectedPresetId(OFFLINE_BOOKS[0].id);
        setActiveShelfTab('offline');
      } else {
        setSelectedPresetId(
          visiblePresetQuests[0]?.id ?? DEFAULT_QUEST_PRESETS[0].id,
        );
        setActiveShelfTab('presets');
      }
    }
  };

  const activeQuestPassport: QuestPassport = (() => {
    if (useCustomTheme && customThemeLine.trim().length > 0) {
      return customQuestPassport;
    }
    const matchingOfflineBook = getOfflineBookById(selectedPresetId);
    if (matchingOfflineBook) {
      return toQuestPassportFromOfflineBook(matchingOfflineBook);
    }
    const matchingPreset = DEFAULT_QUEST_PRESETS.find(
      (preset) => preset.id === selectedPresetId,
    );
    if (matchingPreset) {
      return matchingPreset;
    }
    const matchingSavedBook = savedBooks.find(
      (book) => book.id === selectedPresetId,
    );
    if (matchingSavedBook) {
      return toQuestPassportFromSavedBook(matchingSavedBook);
    }
    if (OFFLINE_BOOKS[0]) {
      return toQuestPassportFromOfflineBook(OFFLINE_BOOKS[0]);
    }
    return visiblePresetQuests[0] ?? DEFAULT_QUEST_PRESETS[0];
  })();

  const handleGenerateCustomCover = async (forceRefresh: boolean = false) => {
    if (isGeneratingCover) return;
    setCoverBillingNotice(null);

    const targetCustomQuest = customQuestPassport;
    const coverMapKey = `${targetCustomQuest.id}::${targetCustomQuest.premise}`;

    setIsGeneratingCover(true);
    try {
      const generatedUrl = await generateBookCoverIllustration(targetCustomQuest, {
        forceRefresh,
        allowPollinationsWithoutKey: true,
      });
      if (generatedUrl) {
        setCoverUrlsByKey((prev) => ({
          ...prev,
          [coverMapKey]: generatedUrl,
        }));
        if (
          savedBooks.some(
            (book) =>
              book.theme.trim().toLowerCase() ===
              targetCustomQuest.premise.trim().toLowerCase(),
          )
        ) {
          const updatedBooks = saveCustomBookToShelf({
            title: targetCustomQuest.title,
            theme: targetCustomQuest.premise,
            coverImageUrl: generatedUrl,
            coverPrompt: targetCustomQuest.coverPrompt,
          });
          setSavedBooks(updatedBooks);
        }
      } else {
        const outcome = getLastPollinationsOutcome();
        if (
          outcome === 'cooldown' ||
          outcome === 'rate_limited' ||
          outcome === 'placeholder'
        ) {
          const remainingSec = getRemainingPollinationsCooldownSeconds();
          setCoverBillingNotice(
            remainingSec > 0
              ? `Использована гравюра серии; пауза генератора (~${remainingSec} сек.) — попробуйте чуть позже`
              : 'Использована гравюра серии; лимит бесплатного генератора временно исчерпан',
          );
        } else {
          setCoverBillingNotice(
            'Использована гравюра серии; сервер рисунков не ответил за 10 сек.',
          );
        }
      }
    } finally {
      setIsGeneratingCover(false);
    }
  };

  const handleSelectBookFromInspectModal = (quest: QuestPassport) => {
    if (quest.id === 'custom-quest') {
      setUseCustomTheme(true);
      if (!customThemeLine.trim()) {
        setCustomThemeLine(quest.premise);
      }
    } else {
      setUseCustomTheme(false);
      setSelectedPresetId(quest.id);
      let targetTab: 'offline' | 'saved' | 'presets' = 'presets';
      if (isRegisteredOfflineBookPassport(quest)) {
        targetTab = 'offline';
      } else if (savedBooks.some((book) => book.id === quest.id)) {
        targetTab = 'saved';
      }
      setActiveShelfTab(targetTab);
    }
    setInspectedQuest(null);
  };

  const attemptStartBook = async (quest: QuestPassport) => {
    const isFullOfflineBook = isRegisteredOfflineBookPassport(quest);
    if (!isFullOfflineBook) {
      const readyKey =
        (hasApiKey && !requiresKeyReselection) || (await checkHasSelectedApiKey());
      if (!readyKey) {
        setHasApiKey(false);
        setPendingStartQuest(quest);
        setShowConnectPromptCard(true);
        connectPromptCardRef.current?.scrollIntoView({
          behavior: 'instant' as ScrollBehavior,
          block: 'center',
        });
        return;
      }
    }

    setShowConnectPromptCard(false);
    setLocalKeyPrompt(null);
    onStartNewGame({
      questPassport: quest,
      hero: rollDetails.hero,
      inventory: rollDetails.inventory,
      equippedGear: rollDetails.equippedGear,
      heroOrigin: rollDetails.origin,
    });
  };

  const handleConnectGoogleAndStart = async () => {
    const targetQuest = pendingStartQuest ?? activeQuestPassport;
    try {
      const opened = await requestPlatformApiKeySelection();
      if (opened || (await checkHasSelectedApiKey())) {
        setHasApiKey(true);
        setShowConnectPromptCard(false);
        setLocalKeyPrompt(null);
        onApiKeyStatusChange?.(true);
        onStartNewGame({
          questPassport: targetQuest,
          hero: rollDetails.hero,
          inventory: rollDetails.inventory,
          equippedGear: rollDetails.equippedGear,
          heroOrigin: rollDetails.origin,
        });
        return;
      }
    } catch {
      // Открываем поле ручного ввода
    }
    setShowManualKeyInput(true);
  };

  const handleStartBookFromInspectModal = (quest: QuestPassport) => {
    if (quest.id === 'custom-quest') {
      setUseCustomTheme(true);
    } else {
      setUseCustomTheme(false);
      setSelectedPresetId(quest.id);
      if (isRegisteredOfflineBookPassport(quest)) {
        setActiveShelfTab('offline');
      } else if (savedBooks.some((book) => book.id === quest.id)) {
        setActiveShelfTab('saved');
      } else {
        setActiveShelfTab('presets');
      }
    }
    setInspectedQuest(null);
    void attemptStartBook(quest);
  };

  const handleStartBook = () => {
    void attemptStartBook(activeQuestPassport);
  };

  const { hero, inventory, rolls } = rollDetails;
  const displayedError = generationError ?? localKeyPrompt;
  const shouldShowFriendlyConnectCard =
    showConnectPromptCard ||
    requiresKeyReselection ||
    Boolean(localKeyPrompt);
  const einkEditionHeader = formatEinkEditionHeader(deviceModel);

  const renderInspectMagnifierSvg = () => (
    <svg viewBox="0 0 20 20" fill="none" className="w-4 h-4" aria-hidden="true">
      <circle cx="8.5" cy="8.5" r="5.2" stroke="currentColor" strokeWidth="1.9" />
      <line
        x1="12.5"
        y1="12.5"
        x2="17"
        y2="17"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="square"
      />
    </svg>
  );

  return (
    <div className="min-h-eink-screen bg-[#FFFFFF] text-[#000000] pt-2.5 pb-28 px-3">
      <div className="w-full max-w-[536px] mx-auto flex flex-col gap-3">
        {/* Верхний колонтитул с определением модели E-Ink и статусом ключа Gemini */}
        <header className="pb-2 border-b-2 border-[#000000] flex flex-wrap items-center justify-between gap-2">
          <div
            data-testid="eink-edition-header"
            className="font-[var(--font-display)] text-xs uppercase tracking-[0.14em] text-[#000000] font-bold"
          >
            {einkEditionHeader}
          </div>

          <div
            data-testid="api-key-status-badge"
            className="flex flex-wrap items-center gap-1.5"
          >
            {hasApiKey && !requiresKeyReselection ? (
              <>
                <span className="font-[var(--font-display)] text-[11px] uppercase tracking-wider text-[#000000] font-semibold">
                  Печать готова
                </span>
                <button
                  type="button"
                  onClick={handleConnectGeminiKey}
                  data-testid="change-google-account-button"
                  className="px-2 py-1 min-h-9 border border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-[11px] uppercase tracking-wider cursor-pointer whitespace-nowrap"
                >
                  Сменить
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleConnectGeminiKey}
                data-testid="connect-google-header-button"
                className="px-2.5 py-1 min-h-9 border border-[#000000] bg-[#F2F2F2] text-[#000000] font-[var(--font-display)] text-[11px] uppercase tracking-wider cursor-pointer whitespace-nowrap"
              >
                Ключ API · Подключить
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowManualKeyInput((prev) => !prev)}
              data-testid="toggle-manual-key-link"
              className="px-1.5 py-1 min-h-9 text-[11px] underline text-[#404040] cursor-pointer whitespace-nowrap"
            >
              Ключ вручную
            </button>
          </div>
        </header>

        {/* Поле ручного ввода ключа Gemini API */}
        {showManualKeyInput && (
          <div className="bg-[#F2F2F2] border-2 border-[#000000] p-2.5 space-y-2">
            <label
              htmlFor="manual-gemini-key"
              className="block font-[var(--font-display)] text-xs uppercase tracking-wider text-[#000000] font-bold"
            >
              Ключ Gemini API:
            </label>
            <input
              id="manual-gemini-key"
              type="password"
              value={manualKeyDraft}
              onChange={(e) => setManualKeyDraft(e.target.value)}
              placeholder="AIzaSy..."
              className="w-full px-3 py-2 min-h-11 bg-[#FFFFFF] border-2 border-[#000000] font-mono text-xs text-[#000000]"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSaveManualKey}
                className="px-3 py-1.5 min-h-10 bg-[#EAEAEA] border-2 border-[#000000] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer"
              >
                Сохранить ключ
              </button>
              {getStoredCustomApiKey() && (
                <button
                  type="button"
                  onClick={handleClearManualKey}
                  className="px-2.5 py-1.5 min-h-10 border border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-xs uppercase tracking-wider cursor-pointer"
                >
                  Удалить
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowManualKeyInput(false)}
                className="px-2 py-1.5 min-h-10 text-xs underline text-[#404040] cursor-pointer"
              >
                Скрыть
              </button>
            </div>
          </div>
        )}

        {/* Основная одноколоночная страница Титульного листа */}
        <main className="flex flex-col gap-3">
          {/* Блок I: Титул, автозакладка и выбор книги */}
          <section
            aria-labelledby="quest-selection-heading"
            className="bg-[#FFFFFF] border-4 border-double border-[#000000] p-3 flex flex-col gap-3"
          >
            <div className="pb-2 border-b border-[#000000]">
              <p className="font-[var(--font-display)] text-[11px] uppercase tracking-[0.18em] text-[#404040]">
                ✦ Интерактивная книга-игра с кубиками ✦
              </p>
              <h1 className="font-[var(--font-display)] text-3xl font-bold uppercase tracking-tight text-[#000000] mt-0.5 leading-none">
                Подземелья Судьбы
              </h1>
              <p className="text-xs italic text-[#404040] mt-1">
                «Переверните страницу, бросьте шестигранные кости и впишите своё
                имя в Лист приключенца...»
              </p>
            </div>

            {/* Ч/б штамп автозакладки */}
            {savedGame && savedGame.currentParagraph ? (
              (() => {
                const autoParagraphNum = savedGame.currentParagraph.number;
                const visitedCount = savedGame.history.length + 1;
                const actInfo = resolveStoryAct(visitedCount);
                const badge = getGameStateStatusBadge(savedGame);
                const isFinished =
                  badge.kind === 'victory' || badge.kind === 'defeat';
                const cluesCount = savedGame.clues?.length ?? 0;
                const activeRibbons =
                  Number(bookmarkPresence[0]) +
                  Number(bookmarkPresence[1]) +
                  Number(bookmarkPresence[2]);

                return (
                  <div
                    aria-label="Автозакладка"
                    data-testid="saved-game-banner"
                    className="bg-[#F2F2F2] border-4 border-double border-[#000000] p-2.5 flex flex-col gap-2"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-1 font-[var(--font-display)] text-[11px] uppercase tracking-wider text-[#000000] font-bold">
                      <span>Автозакладка · § {autoParagraphNum}</span>
                      <span className="font-mono font-normal text-[#404040]">
                        Акт {actInfo.roman} · шаг {visitedCount}
                        {badge.kind !== 'reading' ? ` · ${badge.label}` : ''}
                        {activeRibbons > 0 ? ` · Лент ${activeRibbons}/3` : ''}
                      </span>
                    </div>

                    <div className="text-sm font-bold text-[#000000] leading-snug break-words">
                      «{deriveBookTitleFromTheme(savedGame.questPassport.title)}»
                    </div>

                    <div
                      data-testid="saved-game-stats"
                      className="inline-flex flex-wrap items-center gap-2.5 px-2 py-1 border border-[#000000] bg-[#FFFFFF] font-mono text-xs font-bold tabular-nums text-[#000000] self-start"
                    >
                      <span
                        title="Мастерство"
                        aria-label={`Мастерство: ${savedGame.hero.skill.current}`}
                        className="inline-flex items-center gap-1"
                      >
                        <Sword className="w-3.5 h-3.5 stroke-[2.2] shrink-0" aria-hidden="true" />
                        <span>{savedGame.hero.skill.current}</span>
                      </span>
                      <span
                        title="Выносливость"
                        aria-label={`Выносливость: ${savedGame.hero.stamina.current} из ${savedGame.hero.stamina.max}`}
                        className="inline-flex items-center gap-1"
                      >
                        <Heart className="w-3.5 h-3.5 stroke-[2.2] shrink-0" aria-hidden="true" />
                        <span>
                          {savedGame.hero.stamina.current}/{savedGame.hero.stamina.max}
                        </span>
                      </span>
                      <span
                        title="Удача"
                        aria-label={`Удача: ${savedGame.hero.luck.current}`}
                        className="inline-flex items-center gap-1"
                      >
                        <Clover className="w-3.5 h-3.5 stroke-[2.2] shrink-0" aria-hidden="true" />
                        <span>{savedGame.hero.luck.current}</span>
                      </span>
                      <span
                        title={`Улики: ${cluesCount} из ${MAX_CLUES}`}
                        aria-label={`Улики: ${cluesCount} из ${MAX_CLUES}`}
                        className="inline-flex items-center gap-1 text-[#404040]"
                      >
                        <Search className="w-3.5 h-3.5 stroke-[2.2] shrink-0" aria-hidden="true" />
                        <span>
                          {cluesCount}/{MAX_CLUES}
                        </span>
                      </span>
                    </div>

                    {!confirmClearAutosave ? (
                      <div className="flex flex-col gap-1.5">
                        <button
                          type="button"
                          onClick={onContinueSavedGame}
                          data-testid="continue-autosave-button"
                          className="w-full px-3 py-2 min-h-11 bg-[#EAEAEA] border-4 border-double border-[#000000] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer text-center"
                        >
                          {isFinished
                            ? `► Открыть итог · § ${autoParagraphNum}`
                            : `► Продолжить чтение · § ${autoParagraphNum}`}
                        </button>
                        {(onOpenBookmarks || onClearAutosave) && (
                          <div className="grid grid-cols-2 gap-1.5">
                            {onOpenBookmarks && (
                              <button
                                type="button"
                                onClick={onOpenBookmarks}
                                data-testid="title-open-bookmarks-button"
                                className="px-2.5 py-2 min-h-11 border border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-[11px] uppercase tracking-wider cursor-pointer text-center"
                              >
                                {bookmarksCount > 0
                                  ? `Закладки (${bookmarksCount}/3)`
                                  : 'Все закладки'}
                              </button>
                            )}
                            {onClearAutosave && (
                              <button
                                type="button"
                                onClick={() => setConfirmClearAutosave(true)}
                                data-testid="title-clear-autosave-button"
                                className="px-2.5 py-2 min-h-11 border border-[#000000] bg-[#FFFFFF] text-[#404040] font-[var(--font-display)] text-[11px] uppercase tracking-wider cursor-pointer text-center"
                              >
                                Убрать
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      onClearAutosave && (
                        <div
                          data-testid="title-confirm-clear-autosave"
                          className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#000000] bg-[#FFFFFF] p-2"
                        >
                          <span className="text-xs text-[#000000]">
                            Убрать автозакладку на § {autoParagraphNum}?
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                onClearAutosave();
                                setConfirmClearAutosave(false);
                              }}
                              data-testid="title-confirm-clear-autosave-yes"
                              className="min-h-10 px-3 py-1 bg-[#EAEAEA] border-2 border-[#000000] text-[#000000] font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider cursor-pointer"
                            >
                              Убрать
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmClearAutosave(false)}
                              data-testid="title-confirm-clear-autosave-cancel"
                              className="min-h-10 px-2.5 py-1 border border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-[11px] uppercase tracking-wider cursor-pointer"
                            >
                              Отмена
                            </button>
                          </div>
                        </div>
                      )
                    )}
                  </div>
                );
              })()
            ) : (
              onOpenBookmarks &&
              bookmarksCount > 0 && (
                <div
                  data-testid="manual-bookmarks-strip"
                  className="bg-[#F2F2F2] border border-[#000000] px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                >
                  <span className="text-xs text-[#000000]">
                    Вложено лент-закладок: <strong>{bookmarksCount} из 3</strong>.
                  </span>
                  <button
                    type="button"
                    onClick={onOpenBookmarks}
                    data-testid="title-open-bookmarks-button"
                    className="px-3 py-1.5 min-h-10 border border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-xs uppercase tracking-wider cursor-pointer"
                  >
                    Все закладки ({bookmarksCount}/3)
                  </button>
                </div>
              )
            )}

            {/* Шаг I: Выбор летописи — вертикальная сетка 2 колонки без горизонтального скролла */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  id="quest-selection-heading"
                  className="font-[var(--font-display)] text-base font-bold uppercase tracking-wide text-[#000000]"
                >
                  I. Выберите летопись
                </h2>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePickRandomPremise}
                    data-testid="random-premise-button"
                    className="px-2.5 py-1.5 min-h-10 bg-[#FFFFFF] border-2 border-[#000000] text-[#000000] font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider cursor-pointer inline-flex items-center gap-1"
                  >
                    <span aria-hidden="true">⚄</span>
                    <span>Случайный сюжет</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setUseCustomTheme((prev) => !prev)}
                    data-testid="toggle-custom-theme-button"
                    className="py-1 min-h-10 text-xs underline font-semibold text-[#000000] cursor-pointer"
                  >
                    {useCustomTheme ? 'К полке книг' : 'Своя тема'}
                  </button>
                </div>
              </div>

              {/* Переключатель полок */}
              <div
                role="tablist"
                aria-label="Полки летописей"
                className="grid grid-flow-col auto-cols-fr border border-[#000000] bg-[#FFFFFF] text-[11px] font-[var(--font-display)] uppercase tracking-wider"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={!useCustomTheme && activeShelfTab === 'offline'}
                  data-testid="shelf-tab-offline"
                  onClick={() => {
                    setUseCustomTheme(false);
                    setActiveShelfTab('offline');
                    if (
                      OFFLINE_BOOKS.length > 0 &&
                      !OFFLINE_BOOKS.some((b) => b.id === selectedPresetId)
                    ) {
                      setSelectedPresetId(OFFLINE_BOOKS[0].id);
                    }
                  }}
                  className={`px-2 py-2 min-h-11 text-center cursor-pointer border-r border-[#000000] last:border-r-0 ${
                    !useCustomTheme && activeShelfTab === 'offline'
                      ? 'bg-[#EAEAEA] text-[#000000] font-bold underline decoration-2 underline-offset-4'
                      : 'bg-[#FFFFFF] text-[#404040]'
                  }`}
                >
                  Тома серии ({OFFLINE_BOOKS.length})
                </button>
                {visiblePresetQuests.length > 0 && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={!useCustomTheme && activeShelfTab === 'presets'}
                    data-testid="shelf-tab-presets"
                    onClick={() => {
                      setUseCustomTheme(false);
                      setActiveShelfTab('presets');
                      if (
                        !visiblePresetQuests.some(
                          (p) => p.id === selectedPresetId,
                        )
                      ) {
                        setSelectedPresetId(visiblePresetQuests[0].id);
                      }
                    }}
                    className={`px-2 py-2 min-h-11 text-center cursor-pointer border-r border-[#000000] last:border-r-0 ${
                      !useCustomTheme && activeShelfTab === 'presets'
                        ? 'bg-[#EAEAEA] text-[#000000] font-bold underline decoration-2 underline-offset-4'
                        : 'bg-[#FFFFFF] text-[#404040]'
                    }`}
                  >
                    Издания ({visiblePresetQuests.length})
                  </button>
                )}
                <button
                  type="button"
                  role="tab"
                  aria-selected={!useCustomTheme && activeShelfTab === 'saved'}
                  data-testid="shelf-tab-saved"
                  onClick={() => {
                    setUseCustomTheme(false);
                    setActiveShelfTab('saved');
                    if (
                      savedBooks.length > 0 &&
                      !savedBooks.some((b) => b.id === selectedPresetId)
                    ) {
                      setSelectedPresetId(savedBooks[0].id);
                    }
                  }}
                  className={`px-2 py-2 min-h-11 text-center cursor-pointer ${
                    !useCustomTheme && activeShelfTab === 'saved'
                      ? 'bg-[#EAEAEA] text-[#000000] font-bold underline decoration-2 underline-offset-4'
                      : 'bg-[#FFFFFF] text-[#404040]'
                  }`}
                >
                  Рукописи ({savedBooks.length})
                </button>
              </div>

              {!useCustomTheme ? (
                activeShelfTab === 'presets' ? (
                  <div
                    data-testid="presets-shelf-carousel"
                    className="grid grid-cols-2 gap-2.5"
                  >
                    {visiblePresetQuests.map((preset) => {
                      const isSelected = preset.id === selectedPresetId;
                      return (
                        <div
                          key={preset.id}
                          data-book-id={preset.id}
                          data-testid={`preset-book-card-${preset.id}`}
                          onClick={() => setSelectedPresetId(preset.id)}
                          className={`relative p-2 flex flex-col justify-between cursor-pointer ${
                            isSelected
                              ? 'bg-[#EAEAEA] border-4 border-double border-[#000000]'
                              : 'bg-[#FFFFFF] border border-[#000000]'
                          }`}
                        >
                          <div className="relative aspect-[3/4] w-full border border-[#000000] overflow-hidden bg-[#FFFFFF]">
                            <PresetBookCoverArt
                              questId={preset.id}
                              title={preset.title}
                              className="w-full h-full"
                            />
                            <button
                              type="button"
                              title="Осмотреть книгу"
                              aria-label={`Осмотреть книгу «${preset.title}»`}
                              data-testid={`inspect-book-cover-${preset.id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setInspectedQuest(preset);
                              }}
                              className="absolute top-1.5 right-1.5 z-10 w-10 h-10 flex items-center justify-center bg-[#FFFFFF] border-2 border-[#000000] text-[#000000] cursor-pointer"
                            >
                              {renderInspectMagnifierSvg()}
                            </button>
                          </div>

                          <div className="mt-2 min-h-[2.4rem] flex items-center justify-center text-center px-0.5">
                            <div className="font-[var(--font-display)] text-xs font-bold leading-tight text-[#000000]">
                              {isSelected ? `► «${preset.title}»` : `«${preset.title}»`}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : activeShelfTab === 'offline' ? (
                  OFFLINE_BOOKS.length === 0 ? (
                    <div
                      data-testid="offline-books-empty-state"
                      className="bg-[#F2F2F2] border border-[#000000] p-4 text-center space-y-2"
                    >
                      <div className="font-[var(--font-display)] text-sm uppercase tracking-wider text-[#000000] font-bold">
                        Полка «Тома серии» пуста
                      </div>
                    </div>
                  ) : (
                    <div
                      data-testid="offline-books-grid"
                      className="grid grid-cols-2 gap-2.5"
                    >
                      {OFFLINE_BOOKS.map((book) => {
                        const isSelected = book.id === selectedPresetId;
                        const bookPassport = toQuestPassportFromOfflineBook(book);
                        return (
                          <div
                            key={book.id}
                            data-book-id={book.id}
                            data-testid={`offline-book-card-${book.id}`}
                            onClick={() => setSelectedPresetId(book.id)}
                            className={`relative p-2 flex flex-col justify-between cursor-pointer ${
                              isSelected
                                ? 'bg-[#EAEAEA] border-4 border-double border-[#000000]'
                                : 'bg-[#FFFFFF] border border-[#000000]'
                            }`}
                          >
                            <div className="relative aspect-[3/4] w-full border border-[#000000] overflow-hidden bg-[#FFFFFF]">
                              <PresetBookCoverArt
                                questId={book.id}
                                title={book.title}
                                coverImageUrl={book.coverImage}
                                className="w-full h-full"
                              />
                              <button
                                type="button"
                                title="Осмотреть книгу"
                                aria-label={`Осмотреть книгу «${book.title}»`}
                                data-testid={`inspect-offline-book-${book.id}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setInspectedQuest(bookPassport);
                                }}
                                className="absolute top-1.5 right-1.5 z-10 w-10 h-10 flex items-center justify-center bg-[#FFFFFF] border-2 border-[#000000] text-[#000000] cursor-pointer"
                              >
                                {renderInspectMagnifierSvg()}
                              </button>
                            </div>

                            <div className="mt-2 min-h-[2.4rem] flex items-center justify-center text-center px-0.5">
                              <div className="font-[var(--font-display)] text-xs font-bold leading-tight text-[#000000] line-clamp-2">
                                {isSelected ? `► «${book.title}»` : `«${book.title}»`}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )
                ) : savedBooks.length === 0 ? (
                  <div
                    data-testid="saved-books-empty-state"
                    className="bg-[#F2F2F2] border border-[#000000] p-4 flex flex-col items-center text-center gap-2.5"
                  >
                    <div className="font-[var(--font-display)] text-sm uppercase tracking-wider text-[#000000] font-bold">
                      Полка «Рукописи» пока пуста
                    </div>
                    <p className="text-xs text-[#404040] leading-relaxed">
                      Создайте случайный или собственный сюжет, нарисуйте гравюрную
                      обложку и сохраните книгу на полку рукописей (до 6 томов).
                    </p>
                    <button
                      type="button"
                      onClick={handlePickRandomPremise}
                      className="px-3.5 py-2 min-h-11 bg-[#FFFFFF] border-2 border-[#000000] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer"
                    >
                      ⚄ Сгенерировать случайный сюжет
                    </button>
                  </div>
                ) : (
                  <div
                    data-testid="saved-books-grid"
                    className="grid grid-cols-2 gap-2.5"
                  >
                    {savedBooks.map((book) => {
                      const isSelected = book.id === selectedPresetId;
                      const bookPassport = toQuestPassportFromSavedBook(book);
                      return (
                        <div
                          key={book.id}
                          data-book-id={book.id}
                          data-testid={`saved-book-card-${book.id}`}
                          onClick={() => setSelectedPresetId(book.id)}
                          className={`relative p-2 flex flex-col justify-between cursor-pointer ${
                            isSelected
                              ? 'bg-[#EAEAEA] border-4 border-double border-[#000000]'
                              : 'bg-[#FFFFFF] border border-[#000000]'
                          }`}
                        >
                          <div className="relative aspect-[3/4] w-full border border-[#000000] overflow-hidden bg-[#FFFFFF]">
                            <PresetBookCoverArt
                              questId={book.id}
                              title={book.title}
                              coverImageUrl={book.coverImageUrl}
                              className="w-full h-full"
                            />
                            <button
                              type="button"
                              title="Сжечь рукопись в костре"
                              aria-label={`Сжечь книгу «${book.title}» в костре`}
                              data-testid={`burn-saved-book-${book.id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleBurnSavedBook(book.id);
                              }}
                              className="absolute top-1.5 left-1.5 z-10 w-10 h-10 flex items-center justify-center bg-[#FFFFFF] border-2 border-[#000000] text-[#000000] cursor-pointer"
                            >
                              <Flame className="w-4 h-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              title="Осмотреть книгу"
                              aria-label={`Осмотреть книгу «${book.title}»`}
                              data-testid={`inspect-saved-book-${book.id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setInspectedQuest(bookPassport);
                              }}
                              className="absolute top-1.5 right-1.5 z-10 w-10 h-10 flex items-center justify-center bg-[#FFFFFF] border-2 border-[#000000] text-[#000000] cursor-pointer"
                            >
                              {renderInspectMagnifierSvg()}
                            </button>
                          </div>

                          <div className="mt-2 min-h-[2.4rem] flex items-center justify-center text-center px-0.5">
                            <div
                              title={book.theme}
                              data-testid={`saved-book-title-${book.id}`}
                              className="font-[var(--font-display)] text-xs font-bold leading-tight text-[#000000] line-clamp-2"
                            >
                              {isSelected ? `► «${book.title}»` : `«${book.title}»`}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : (
                <div className="bg-[#F2F2F2] border-2 border-[#000000] p-3 flex flex-col gap-2.5">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                      <label
                        htmlFor="custom-quest-input"
                        className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#000000] font-bold"
                      >
                        Завязка приключения:
                      </label>
                      <button
                        type="button"
                        onClick={handlePickRandomPremise}
                        className="py-1 min-h-9 text-xs underline text-[#000000] cursor-pointer"
                      >
                        Другой случайный сюжет ↻
                      </button>
                    </div>
                    <input
                      id="custom-quest-input"
                      data-testid="custom-quest-input"
                      type="text"
                      maxLength={140}
                      value={customThemeLine}
                      onChange={(e) => {
                        setCustomThemeLine(e.target.value);
                        setCustomCoverPrompt('');
                        setCoverBillingNotice(null);
                      }}
                      placeholder="Например: Поиск экспедиции в катакомбах Замка Ворона"
                      className="w-full px-3 py-2 min-h-11 bg-[#FFFFFF] border-2 border-[#000000] text-sm text-[#000000]"
                    />
                  </div>

                  <div
                    className="bg-[#FFFFFF] border-2 border-[#000000] p-2.5 flex flex-col gap-2.5"
                    data-testid="custom-book-cover-card"
                  >
                    <div className="flex items-start gap-3">
                      <div
                        onClick={() => setInspectedQuest(customQuestPassport)}
                        className="relative w-28 aspect-[3/4] shrink-0 border border-[#000000] overflow-hidden cursor-pointer bg-[#FFFFFF]"
                      >
                        <PresetBookCoverArt
                          questId={customQuestPassport.id}
                          title={customQuestPassport.title}
                          coverImageUrl={customQuestPassport.coverImageUrl}
                          className="w-full h-full"
                        />
                        <button
                          type="button"
                          title="Осмотреть книгу"
                          data-testid="inspect-custom-book-cover"
                          aria-label={`Осмотреть книгу «${customQuestPassport.title}»`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setInspectedQuest(customQuestPassport);
                          }}
                          className="absolute top-1 right-1 z-10 w-8 h-8 flex items-center justify-center bg-[#FFFFFF] border border-[#000000] text-[#000000] cursor-pointer"
                        >
                          {renderInspectMagnifierSvg()}
                        </button>
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="font-[var(--font-display)] text-[10px] uppercase tracking-wider text-[#404040] font-bold">
                          {hasUniqueGeneratedCover
                            ? 'Гравюрная обложка готова'
                            : 'Рукописное издание'}
                        </div>
                        <div
                          data-testid="custom-book-preview-title"
                          className="font-[var(--font-display)] text-base font-bold text-[#000000] leading-snug"
                        >
                          «{customQuestPassport.title}»
                        </div>
                        <p
                          data-testid="custom-book-preview-theme"
                          className="text-xs italic text-[#404040] leading-snug"
                        >
                          {customQuestPassport.premise}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleGenerateCustomCover(hasUniqueGeneratedCover)
                        }
                        disabled={isGeneratingCover || isGeneratingFirstPage}
                        data-testid="generate-cover-button"
                        className="flex-1 px-3 py-2 min-h-11 bg-[#FFFFFF] border-2 border-[#000000] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider disabled:opacity-50 cursor-pointer"
                      >
                        {isGeneratingCover
                          ? 'Печать обложки...'
                          : hasUniqueGeneratedCover
                            ? 'Перерисовать обложку'
                            : 'Нарисовать обложку'}
                      </button>

                      <button
                        type="button"
                        onClick={handleSaveCurrentBookToShelf}
                        disabled={isCurrentCustomBookSaved}
                        data-testid="save-book-to-shelf-button"
                        className={`px-3 py-2 min-h-11 border-2 border-[#000000] font-[var(--font-display)] text-xs uppercase tracking-wider ${
                          isCurrentCustomBookSaved
                            ? 'bg-[#EAEAEA] text-[#000000] font-bold cursor-default'
                            : 'bg-[#FFFFFF] text-[#000000] cursor-pointer'
                        }`}
                      >
                        {isCurrentCustomBookSaved
                          ? '✓ В рукописях'
                          : 'На полку рукописей'}
                      </button>
                    </div>

                    {coverBillingNotice && (
                      <div
                        data-testid="cover-billing-notice"
                        className="text-[11px] italic text-[#404040] leading-snug"
                      >
                        {coverBillingNotice}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-[#D9D9D9] flex flex-wrap items-center justify-between gap-2 text-xs text-[#404040]">
              <span>❖ «Таверна Грифон», 1993</span>
              <div className="flex items-center gap-3">
                {!savedGame?.currentParagraph &&
                  bookmarksCount === 0 &&
                  onOpenBookmarks && (
                    <button
                      type="button"
                      onClick={onOpenBookmarks}
                      data-testid="title-open-bookmarks-button"
                      className="underline text-[#000000] cursor-pointer"
                    >
                      Закладки / свиток
                    </button>
                  )}
                <span className="font-mono">© froggy82</span>
              </div>
            </div>
          </section>

          {/* Блок II: Лист создания персонажа */}
          <section
            aria-labelledby="hero-roll-heading"
            className="bg-[#FFFFFF] border-4 border-double border-[#000000] p-3 flex flex-col gap-2.5"
          >
            <div className="pb-2 border-b border-[#000000]">
              <span className="font-[var(--font-display)] text-[11px] uppercase tracking-widest text-[#404040]">
                ❖ Подготовка героя
              </span>
              <h2
                id="hero-roll-heading"
                className="font-[var(--font-display)] text-lg font-bold uppercase tracking-wide text-[#000000] leading-tight"
              >
                II. Лист создания персонажа
              </h2>
            </div>

            {/* Происхождение героя */}
            <div
              className="bg-[#F2F2F2] border border-[#000000] p-2.5 space-y-2"
              data-testid="hero-origin-selector"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#000000] font-bold">
                  1. Происхождение
                </span>
                <span className="font-[var(--font-display)] text-xs font-bold text-[#000000]">
                  {HERO_ORIGINS[selectedOrigin].title}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {HERO_ORIGIN_LIST.map((origin) => {
                  const isSelected = origin.id === selectedOrigin;
                  return (
                    <button
                      key={origin.id}
                      type="button"
                      onClick={() => handleSelectOrigin(origin.id)}
                      aria-pressed={isSelected}
                      data-testid={`origin-option-${origin.id}`}
                      className={`px-2.5 py-2 min-h-11 text-left font-[var(--font-display)] text-xs uppercase tracking-wider cursor-pointer truncate ${
                        isSelected
                          ? 'bg-[#EAEAEA] border-2 border-[#000000] text-[#000000] font-bold'
                          : 'bg-[#FFFFFF] border border-[#000000] text-[#000000]'
                      }`}
                    >
                      {isSelected ? `► ${origin.shortLabel}` : origin.shortLabel}
                    </button>
                  );
                })}
              </div>

              <p
                data-testid="selected-origin-bonus"
                className="text-xs text-[#000000] leading-snug"
              >
                ✦ {HERO_ORIGINS[selectedOrigin].bonusSummary}
              </p>
            </div>

            {/* Бланк характеристик и кости судьбы */}
            <div
              data-testid="character-stats-sheet"
              className="bg-[#FFFFFF] border-2 border-[#000000]"
            >
              <div className="px-2.5 py-2 border-b border-[#000000] bg-[#F2F2F2] flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-col min-w-0">
                  <span className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#000000] font-bold leading-tight">
                    2. Бланк характеристик
                  </span>
                  <span className="text-[11px] italic text-[#404040] leading-tight">
                    Грани кости + база = итог
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleRollFateDice}
                  disabled={isGeneratingFirstPage}
                  data-testid="roll-fate-dice-button"
                  className="px-3 py-1.5 min-h-11 bg-[#FFFFFF] border-2 border-[#000000] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  ⚄ Бросить кости судьбы
                </button>
              </div>

              <div>
                <DiceRoller
                  dice={[rolls.skillDie]}
                  modifier={6}
                  modifierHint="база"
                  total={hero.skill.current}
                  label="Мастерство"
                  subtitle="владение мечом"
                  icon={<Sword className="w-3.5 h-3.5 stroke-[2.2]" />}
                  layout="sheet-row"
                  rollKey={`skill-${rollCounter}`}
                  totalTestId="initial-skill-value"
                />
                <DiceRoller
                  dice={rolls.staminaDice}
                  modifier={12}
                  modifierHint="база"
                  total={hero.stamina.current}
                  label="Выносливость"
                  subtitle="запас сил"
                  icon={<Heart className="w-3.5 h-3.5 stroke-[2.2]" />}
                  layout="sheet-row"
                  rollKey={`stamina-${rollCounter}`}
                  totalTestId="initial-stamina-value"
                />
                <DiceRoller
                  dice={[rolls.luckDie]}
                  modifier={6}
                  modifierHint="база"
                  total={hero.luck.current}
                  label="Удача"
                  subtitle="благосклонность судьбы"
                  icon={<Clover className="w-3.5 h-3.5 stroke-[2.2]" />}
                  layout="sheet-row"
                  rollKey={`luck-${rollCounter}`}
                  totalTestId="initial-luck-value"
                />
              </div>

              <div className="px-2.5 py-1.5 border-t border-[#D9D9D9] bg-[#F2F2F2] flex items-center justify-between gap-2 text-[11px] text-[#404040]">
                <span>
                  {hasRolledManually
                    ? 'Кости переброшены — характеристики готовы'
                    : 'Значения готовы к открытию книги'}
                </span>
                <span className="font-mono uppercase text-[10px] text-[#000000] font-bold">
                  {hasRolledManually ? 'Переброшено' : 'Готово'}
                </span>
              </div>
            </div>

            {/* Подключение печати / ошибка / походная выкладка */}
            {shouldShowFriendlyConnectCard ? (
              <div
                ref={connectPromptCardRef}
                role="region"
                aria-labelledby="connect-print-card-heading"
                data-testid="connect-print-prompt-card"
                className="bg-[#F2F2F2] border-4 border-double border-[#000000] p-3 space-y-2"
              >
                <h3
                  id="connect-print-card-heading"
                  className="font-[var(--font-display)] text-sm font-bold uppercase tracking-wider text-[#000000]"
                >
                  ✦ Подключите наборный станок
                </h3>
                <p className="text-xs text-[#000000] leading-snug">
                  Для сочинения авторских книг подключите ключ Gemini API через
                  аккаунт Google или введите ключ вручную. Для автономного чтения
                  выбирайте «Тома серии».
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleConnectGoogleAndStart}
                    data-testid="connect-google-and-start-button"
                    className="w-full px-3 py-2 min-h-11 bg-[#EAEAEA] border-2 border-[#000000] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-center cursor-pointer"
                  >
                    Подключить через Google
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowManualKeyInput(true)}
                    className="py-1.5 min-h-10 text-xs underline text-[#000000] cursor-pointer"
                  >
                    Ввести ключ вручную
                  </button>
                  <button
                    type="button"
                    data-testid="start-offline-demo-button"
                    onClick={() => {
                      setShowConnectPromptCard(false);
                      if (onUseOfflineFallbackFirstPage && generationError) {
                        onUseOfflineFallbackFirstPage();
                      } else {
                        onStartNewGame({
                          questPassport: pendingStartQuest ?? activeQuestPassport,
                          hero: rollDetails.hero,
                          inventory: rollDetails.inventory,
                          equippedGear: rollDetails.equippedGear,
                          heroOrigin: rollDetails.origin,
                        });
                      }
                    }}
                    className="py-1.5 min-h-10 text-xs underline font-bold text-[#000000] cursor-pointer"
                  >
                    Открыть резервный оттиск § 1
                  </button>
                </div>
              </div>
            ) : displayedError ? (
              <div
                role="alert"
                className="bg-[#F2F2F2] border-4 border-double border-[#000000] p-3 space-y-2"
              >
                <p className="text-xs text-[#000000] leading-snug break-words">
                  {displayedError}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleConnectGoogleAndStart}
                    className="px-3 py-1.5 min-h-10 bg-[#EAEAEA] border-2 border-[#000000] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer"
                  >
                    Подключить через Google
                  </button>
                  {onUseOfflineFallbackFirstPage && (
                    <button
                      type="button"
                      onClick={onUseOfflineFallbackFirstPage}
                      className="px-3 py-1.5 min-h-10 border border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-xs uppercase tracking-wider cursor-pointer"
                    >
                      Резервный оттиск § 1
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowManualKeyInput(true)}
                    className="px-2.5 py-1.5 min-h-10 border border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-xs uppercase tracking-wider cursor-pointer"
                  >
                    Ключ вручную
                  </button>
                  {onRetryFirstPage && (
                    <button
                      type="button"
                      onClick={onRetryFirstPage}
                      disabled={isGeneratingFirstPage}
                      className="px-3 py-1.5 min-h-10 bg-[#FFFFFF] border-2 border-[#000000] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer"
                    >
                      Перепечатать
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div
                data-testid="title-starter-kit-card"
                className="bg-[#F2F2F2] border border-[#000000] p-2.5 text-xs text-[#000000] space-y-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-[#D9D9D9]">
                  <span className="font-[var(--font-display)] text-xs uppercase tracking-wider font-bold">
                    3. Снаряжение и припасы
                  </span>
                  <span className="font-mono text-xs tabular-nums">
                    Золото: <strong>{hero.gold}</strong> · Провизия:{' '}
                    <strong>{hero.provisions}</strong>
                  </span>
                </div>
                <div>
                  <strong className="font-[var(--font-display)] uppercase tracking-wider">
                    Выкладка:
                  </strong>{' '}
                  Меч · Кожаный доспех · Рюкзак · Фляга
                </div>
                <div>
                  <strong className="font-[var(--font-display)] uppercase tracking-wider">
                    В рюкзаке:
                  </strong>{' '}
                  {inventory.length > 0 ? (
                    <span className="font-medium">
                      {inventory.map((item) => item.name).join(' · ')}
                    </span>
                  ) : (
                    <span className="italic text-[#404040]">
                      Особых находок пока нет
                    </span>
                  )}
                </div>
              </div>
            )}
          </section>
        </main>
      </div>

      {/* Закреплённая нижняя панель старта с безопасным отступом Android WebView */}
      <div
        data-testid="start-book-cta-bar"
        className="fixed bottom-0 inset-x-0 z-30 bg-[#FFFFFF] border-t-4 border-double border-[#000000] px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      >
        <div className="w-full max-w-[536px] mx-auto space-y-1">
          <button
            type="button"
            onClick={handleStartBook}
            disabled={isGeneratingFirstPage}
            data-testid="start-first-page-button"
            className="w-full px-4 py-2.5 min-h-12 bg-[#EAEAEA] border-4 border-double border-[#000000] text-[#000000] font-[var(--font-display)] text-sm font-bold uppercase tracking-wider disabled:opacity-60 cursor-pointer text-center"
          >
            {isGeneratingFirstPage
              ? 'Набирается гранка § 1...'
              : '► Открыть книгу → § 1'}
          </button>
          <p className="text-[10px] text-center text-[#404040] leading-tight">
            Боковые кнопки и края экрана: листание • Нижняя кнопка: назад
          </p>
        </div>
      </div>

      {/* Модальное окно осмотра книги от первого лица («Книга в руках») */}
      <BookInHandsModal
        quest={inspectedQuest}
        isGeneratingFirstPage={isGeneratingFirstPage}
        onClose={() => setInspectedQuest(null)}
        onSelectBook={handleSelectBookFromInspectModal}
        onStartBookImmediately={handleStartBookFromInspectModal}
      />
    </div>
  );
}
