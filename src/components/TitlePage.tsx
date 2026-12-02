/**
 * Компактный одноколоночный портретный Титульный лист для ONYX BOOX Darwin X
 * (6" E Ink Carta 1300, 1072×1448 / CSS ~536×724, SNOW Field, Задачи T082, T083).
 * - Компактная шапка подключения ключа (без кнопки звука).
 * - Выбор книги с высококонтрастными ч/б обложками (`grayscale contrast-[1.45] brightness-[1.15]`)
 *   и лёгким типографским выделением выбранной книги (`bg-[#EAEAEA]` + двойная рамка + маркер `►`).
 * - Мгновенный бросок характеристик (0ms).
 * - Закреплённая снизу лёгкая двойная кнопка «► Открыть первую страницу → § 1» высотой 54px.
 */

import { Clover, Flame, Heart, Sword } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  GameState,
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
import { generateBookCoverIllustrationDetailed } from '../services/imageGenerator';
import { detectEinkDeviceModel, formatEinkEditionHeader } from '../utils/deviceInfo';
import { EINK_HARDWARE_HINT_TEXT } from '../utils/einkHardwareKeys';
import {
  CUSTOM_DEFAULT_COVER_IMAGE_PATH,
  DEFAULT_QUEST_PRESETS,
  deriveBookTitleFromTheme,
  generateRandomQuestTheme,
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
  readonly isGeneratingFirstPage: boolean;
  readonly generationError: string | null;
  readonly requiresKeyReselection?: boolean;
  readonly inspectedQuest: QuestPassport | null;
  readonly onInspectQuestChange: (quest: QuestPassport | null) => void;
  readonly onApiKeyStatusChange?: (connected: boolean) => void;
  readonly onStartNewGame: (params: {
    questPassport: QuestPassport;
    hero: HeroStats;
    inventory: readonly InventoryItem[];
  }) => void;
  readonly onContinueSavedGame: () => void;
  readonly onRetryFirstPage?: () => void;
  readonly onUseOfflineFallbackFirstPage?: () => void;
  readonly onOpenBookmarks?: () => void;
}

export function TitlePage({
  savedGame,
  isGeneratingFirstPage,
  generationError,
  requiresKeyReselection = false,
  inspectedQuest,
  onInspectQuestChange,
  onApiKeyStatusChange,
  onStartNewGame,
  onContinueSavedGame,
  onRetryFirstPage,
  onUseOfflineFallbackFirstPage,
  onOpenBookmarks,
}: TitlePageProps) {
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    DEFAULT_QUEST_PRESETS[0].id,
  );
  const [useCustomTheme, setUseCustomTheme] = useState<boolean>(false);
  const [customThemeLine, setCustomThemeLine] = useState<string>('');
  const [customCoverPromptEn, setCustomCoverPromptEn] = useState<string>('');
  const [activeShelfTab, setActiveShelfTab] = useState<'presets' | 'saved'>('presets');
  const [savedBooks, setSavedBooks] = useState<readonly SavedCustomBook[]>(() =>
    loadSavedCustomBooks(),
  );
  const [savedShelfPage, setSavedShelfPage] = useState<number>(0);

  const [rollDetails, setRollDetails] = useState<InitialHeroRollDetails>(() =>
    rollInitialHeroStats(),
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

  const [coverUrlsByKey, setCoverUrlsByKey] = useState<Readonly<Record<string, string>>>({});
  const [isGeneratingCover, setIsGeneratingCover] = useState<boolean>(false);
  const [coverBillingNotice, setCoverBillingNotice] = useState<string | null>(null);
  const [deviceModelLabel, setDeviceModelLabel] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    void detectEinkDeviceModel().then((detectedModel) => {
      if (mounted && detectedModel) {
        setDeviceModelLabel(detectedModel);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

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
      // Переходим к ручному вводу ключа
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

  const handleRollFateDice = () => {
    const nextRoll = rollInitialHeroStats();
    setRollDetails(nextRoll);
    setRollCounter((prev) => prev + 1);
    setHasRolledManually(true);
  };

  const handlePickRandomPremise = () => {
    const generated = generateRandomQuestTheme(customThemeLine);
    setUseCustomTheme(true);
    setCustomThemeLine(generated.theme);
    setCustomCoverPromptEn(generated.coverPromptEn);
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
    coverPrompt: customCoverPromptEn.trim() || cleanCustomThemeLine,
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
    });
    setSavedBooks(updatedBooks);
  };

  const handleBurnSavedBook = (bookId: string) => {
    const updatedBooks = removeSavedCustomBook(bookId);
    setSavedBooks(updatedBooks);
    if (savedShelfPage > 0 && updatedBooks.length <= 3) {
      setSavedShelfPage(0);
    }
    if (selectedPresetId === bookId) {
      if (updatedBooks.length > 0) {
        setSelectedPresetId(updatedBooks[0].id);
      } else {
        setSelectedPresetId(DEFAULT_QUEST_PRESETS[0].id);
        setActiveShelfTab('presets');
      }
    }
  };

  const activeQuestPassport: QuestPassport = (() => {
    if (useCustomTheme && customThemeLine.trim().length > 0) {
      return customQuestPassport;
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
    return DEFAULT_QUEST_PRESETS[0];
  })();

  const handleGenerateCustomCover = async (forceRefresh: boolean = false) => {
    if (isGeneratingCover) return;
    setCoverBillingNotice(null);

    const targetCustomQuest = customQuestPassport;
    const coverMapKey = `${targetCustomQuest.id}::${targetCustomQuest.premise}`;

    setIsGeneratingCover(true);
    try {
      const result = await generateBookCoverIllustrationDetailed(targetCustomQuest, {
        forceRefresh,
        allowPollinationsWithoutKey: true,
      });
      if (result.url) {
        const generatedCoverUrl = result.url;
        setCoverUrlsByKey((prev) => ({
          ...prev,
          [coverMapKey]: generatedCoverUrl,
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
            coverImageUrl: generatedCoverUrl,
          });
          setSavedBooks(updatedBooks);
        }
      } else {
        setCoverBillingNotice(
          result.userNotice ??
            'Сервис Pollinations сейчас перегружен — подставлена классическая гравюра серии.',
        );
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
      if (savedBooks.some((book) => book.id === quest.id)) {
        setActiveShelfTab('saved');
      } else {
        setActiveShelfTab('presets');
      }
    }
    onInspectQuestChange(null);
  };

  const attemptStartBook = async (quest: QuestPassport) => {
    const readyKey =
      (hasApiKey && !requiresKeyReselection) || (await checkHasSelectedApiKey());
    if (!readyKey) {
      setHasApiKey(false);
      setPendingStartQuest(quest);
      setShowConnectPromptCard(true);
      connectPromptCardRef.current?.scrollIntoView({
        behavior: 'instant',
        block: 'center',
      });
      return;
    }

    setShowConnectPromptCard(false);
    setLocalKeyPrompt(null);
    onStartNewGame({
      questPassport: quest,
      hero: rollDetails.hero,
      inventory: rollDetails.inventory,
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
        });
        return;
      }
    } catch {
      // Открываем поле ручного ввода ключа
    }
    setShowManualKeyInput(true);
  };

  const handleStartBookFromInspectModal = (quest: QuestPassport) => {
    if (quest.id === 'custom-quest') {
      setUseCustomTheme(true);
    } else {
      setUseCustomTheme(false);
      setSelectedPresetId(quest.id);
      if (savedBooks.some((book) => book.id === quest.id)) {
        setActiveShelfTab('saved');
      } else {
        setActiveShelfTab('presets');
      }
    }
    onInspectQuestChange(null);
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

  return (
    <div className="min-h-[100dvh] w-full bg-[#FFFFFF] text-[#000000] pb-[106px]">
      <div className="w-full max-w-[536px] mx-auto px-3 pt-2.5 flex flex-col gap-3">
        {/* Компактная шапка подключения ключа (без кнопки звука) */}
        <header className="pb-2 border-b-2 border-[#000000] flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span
              data-testid="eink-edition-header"
              className="text-[11px] tracking-wider uppercase text-[#404040] font-[var(--font-display)] font-bold"
            >
              {formatEinkEditionHeader(deviceModelLabel)}
            </span>
            {onOpenBookmarks && (
              <button
                type="button"
                onClick={onOpenBookmarks}
                data-testid="bookmarks-button"
                className="min-h-8 px-2.5 py-0.5 border border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap"
              >
                Закладки
              </button>
            )}
          </div>

          {hasApiKey && !requiresKeyReselection ? (
            <div
              data-testid="api-key-status-badge"
              className="bg-[#F2F2F2] border-2 border-[#000000] px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2"
            >
              <span className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#000000] font-bold">
                ПЕЧАТЬ СТРАНИЦ ГОТОВА
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleConnectGeminiKey}
                  data-testid="change-google-account-button"
                  className="px-2 py-1 border border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider cursor-pointer"
                >
                  Сменить
                </button>
                <button
                  type="button"
                  onClick={() => setShowManualKeyInput((prev) => !prev)}
                  data-testid="toggle-manual-key-link"
                  className="text-xs underline text-[#404040] cursor-pointer"
                >
                  Ключ вручную
                </button>
              </div>
            </div>
          ) : (
            <div
              data-testid="api-key-status-badge"
              className="bg-[#F2F2F2] border-2 border-[#000000] px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2"
            >
              <span className="font-[var(--font-display)] text-xs uppercase tracking-wider text-[#000000] font-bold">
                ПЕЧАТЬ НЕ ПОДКЛЮЧЕНА
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleConnectGeminiKey}
                  data-testid="connect-google-header-button"
                  className="px-2.5 py-1 bg-[#EAEAEA] text-[#000000] border-2 border-[#000000] font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap"
                >
                  ПОДКЛЮЧИТЬ GOOGLE
                </button>
                <button
                  type="button"
                  onClick={() => setShowManualKeyInput((prev) => !prev)}
                  data-testid="toggle-manual-key-link"
                  className="text-xs underline text-[#404040] cursor-pointer whitespace-nowrap"
                >
                  Вручную
                </button>
              </div>
            </div>
          )}

          {/* Полоса ручного ввода ключа */}
          {showManualKeyInput && (
            <div className="bg-[#F2F2F2] border-2 border-[#000000] p-2.5 space-y-2">
              <label
                htmlFor="manual-gemini-key"
                className="block font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-[#000000]"
              >
                Ключ Gemini API:
              </label>
              <input
                id="manual-gemini-key"
                type="password"
                value={manualKeyDraft}
                onChange={(e) => setManualKeyDraft(e.target.value)}
                placeholder="AIzaSy..."
                className="w-full min-h-10 px-2.5 py-1.5 bg-[#FFFFFF] border-2 border-[#000000] font-mono text-xs text-[#000000]"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveManualKey}
                  className="flex-1 min-h-10 px-3 py-1 bg-[#EAEAEA] text-[#000000] border-2 border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer"
                >
                  Сохранить ключ
                </button>
                {getStoredCustomApiKey() && (
                  <button
                    type="button"
                    onClick={handleClearManualKey}
                    className="min-h-10 px-2.5 py-1 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer"
                  >
                    Удалить
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowManualKeyInput(false)}
                  className="min-h-10 px-2.5 py-1 text-xs underline text-[#404040] cursor-pointer"
                >
                  Скрыть
                </button>
              </div>
            </div>
          )}
        </header>

        {/* Титульный заголовок книги */}
        <section className="text-center pb-2 border-b-2 border-[#000000]">
          <p className="font-[var(--font-display)] text-[11px] uppercase tracking-[0.2em] text-[#404040] font-bold">
            Интерактивная книга-игра с кубиками и гиперссылками
          </p>
          <h1 className="font-[var(--font-display)] text-3xl font-bold uppercase tracking-tight text-[#000000] mt-0.5 leading-none">
            Подземелья Судьбы
          </h1>
          <p className="text-xs italic text-[#404040] mt-1">
            «Переверните страницу, бросьте кости и впишите своё имя в Лист приключенца...»
          </p>
        </section>

        {/* Полоса продолжения сохранённой партии */}
        {savedGame && savedGame.currentParagraph && (
          <section
            aria-label="Сохранённая партия"
            data-testid="saved-game-banner"
            className="bg-[#F2F2F2] border-4 border-double border-[#000000] p-3 flex flex-col gap-2"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider text-[#404040]">
                  Заложена закладка · § {savedGame.currentParagraph.number}
                </div>
                <div className="text-sm font-bold text-[#000000] leading-snug break-words">
                  «{deriveBookTitleFromTheme(savedGame.questPassport.title)}»
                </div>
              </div>
              <div
                data-testid="saved-game-stats"
                className="inline-flex items-center gap-2 px-2 py-1 border border-[#000000] bg-[#FFFFFF] font-mono text-xs font-bold tabular-nums shrink-0"
              >
                <span className="inline-flex items-center gap-0.5">
                  <Sword className="w-3.5 h-3.5 stroke-[2.2]" aria-hidden="true" />
                  <span>{savedGame.hero.skill.current}</span>
                </span>
                <span className="inline-flex items-center gap-0.5">
                  <Heart className="w-3.5 h-3.5 stroke-[2.2]" aria-hidden="true" />
                  <span>
                    {savedGame.hero.stamina.current}/{savedGame.hero.stamina.max}
                  </span>
                </span>
                <span className="inline-flex items-center gap-0.5">
                  <Clover className="w-3.5 h-3.5 stroke-[2.2]" aria-hidden="true" />
                  <span>{savedGame.hero.luck.current}</span>
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onContinueSavedGame}
              className="w-full min-h-11 px-3 py-2 bg-[#EAEAEA] text-[#000000] border-4 border-double border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer text-center"
            >
              ► Продолжить сохранённую партию → § {savedGame.currentParagraph.number}
            </button>
          </section>
        )}

        {/* Шаг I: Выбор летописи (одноколоночная карусель с инверсией активной книги) */}
        <section
          aria-labelledby="quest-selection-heading"
          className="bg-[#FFFFFF] border-4 border-double border-[#000000] p-3 flex flex-col gap-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="quest-selection-heading"
              className="font-[var(--font-display)] text-base font-bold uppercase tracking-wide text-[#000000]"
            >
              I. Выберите книгу
            </h2>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handlePickRandomPremise}
                data-testid="random-premise-button"
                className="min-h-9 px-2.5 py-1 bg-[#EAEAEA] text-[#000000] border-2 border-[#000000] font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap"
              >
                ⚄ Случайная
              </button>
              <button
                type="button"
                onClick={() => setUseCustomTheme((prev) => !prev)}
                data-testid="toggle-custom-theme-button"
                className="min-h-9 px-2.5 py-1 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap"
              >
                {useCustomTheme ? 'К полке' : 'Своя тема'}
              </button>
            </div>
          </div>

          {/* Переключатель полок Базовые | Мои книги */}
          {!useCustomTheme && (
            <div
              role="tablist"
              aria-label="Полки летописей"
              className="grid grid-cols-2 border-2 border-[#000000] text-xs font-[var(--font-display)] font-bold uppercase tracking-wider"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeShelfTab === 'presets'}
                data-testid="shelf-tab-presets"
                onClick={() => {
                  setUseCustomTheme(false);
                  setActiveShelfTab('presets');
                  if (!DEFAULT_QUEST_PRESETS.some((p) => p.id === selectedPresetId)) {
                    setSelectedPresetId(DEFAULT_QUEST_PRESETS[0].id);
                  }
                }}
                className={`min-h-9 px-2 py-1 cursor-pointer ${
                  activeShelfTab === 'presets'
                    ? 'bg-[#EAEAEA] text-[#000000] underline decoration-2 underline-offset-4'
                    : 'bg-[#FFFFFF] text-[#404040]'
                }`}
              >
                {activeShelfTab === 'presets' ? '► ' : ''}Базовые (3)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeShelfTab === 'saved'}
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
                className={`min-h-9 px-2 py-1 border-l-2 border-[#000000] cursor-pointer ${
                  activeShelfTab === 'saved'
                    ? 'bg-[#EAEAEA] text-[#000000] underline decoration-2 underline-offset-4'
                    : 'bg-[#FFFFFF] text-[#404040]'
                }`}
              >
                {activeShelfTab === 'saved' ? '► ' : ''}Мои книги ({savedBooks.length})
              </button>
            </div>
          )}

          {!useCustomTheme ? (
            activeShelfTab === 'presets' ? (
              <div
                data-testid="presets-shelf-carousel"
                className="grid grid-cols-3 gap-2"
              >
                {DEFAULT_QUEST_PRESETS.map((preset) => {
                  const isSelected = preset.id === selectedPresetId;
                  return (
                    <div
                      key={preset.id}
                      data-testid={`preset-book-card-${preset.id}`}
                      data-selected={isSelected ? 'true' : 'false'}
                      onClick={() => setSelectedPresetId(preset.id)}
                      className={`relative min-w-0 p-1.5 flex flex-col justify-between cursor-pointer ${
                        isSelected
                          ? 'bg-[#EAEAEA] text-[#000000] border-4 border-double border-[#000000]'
                          : 'bg-[#FFFFFF] text-[#000000] border-2 border-[#D9D9D9]'
                      }`}
                    >
                      <div className="relative h-[182px] w-full border-2 border-[#000000] overflow-hidden bg-[#FFFFFF]">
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
                            onInspectQuestChange(preset);
                          }}
                          className="absolute top-1.5 right-1.5 z-10 w-9 h-9 flex items-center justify-center bg-[#FFFFFF] border-2 border-[#000000] text-[#000000] cursor-pointer"
                        >
                          <svg
                            viewBox="0 0 20 20"
                            fill="none"
                            className="w-4 h-4"
                            aria-hidden="true"
                          >
                            <circle
                              cx="8.5"
                              cy="8.5"
                              r="5.2"
                              stroke="currentColor"
                              strokeWidth="2"
                            />
                            <line
                              x1="12.5"
                              y1="12.5"
                              x2="17"
                              y2="17"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                            />
                          </svg>
                        </button>
                      </div>

                      <div className="mt-1.5 min-h-[2.4rem] flex items-center justify-center text-center px-0.5">
                        <div className="font-[var(--font-display)] text-xs font-bold leading-tight text-[#000000]">
                          {isSelected ? '► ' : ''}«{preset.title}»
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : savedBooks.length === 0 ? (
              <div
                data-testid="saved-books-empty-state"
                className="bg-[#F2F2F2] border-2 border-[#000000] p-4 flex flex-col items-center justify-center text-center gap-2.5"
              >
                <div className="font-[var(--font-display)] text-sm uppercase tracking-wider text-[#000000] font-bold">
                  Полка «Мои книги» пуста
                </div>
                <p className="text-xs text-[#404040] leading-relaxed">
                  Создайте случайный или собственный сюжет и нажмите «Сохранить на полку» — до 6
                  любимых томов будут храниться в личной библиотеке.
                </p>
                <button
                  type="button"
                  onClick={handlePickRandomPremise}
                  className="min-h-11 px-4 py-2 bg-[#EAEAEA] text-[#000000] border-4 border-double border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer"
                >
                  ► ⚄ Сгенерировать случайный сюжет
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {savedBooks.length > 3 && (
                  <div className="flex items-center justify-end gap-1.5 text-[11px] font-[var(--font-display)] font-bold uppercase">
                    <button
                      type="button"
                      onClick={() => setSavedShelfPage(0)}
                      className={`px-2 py-1 border border-[#000000] cursor-pointer ${
                        savedShelfPage === 0
                          ? 'bg-[#EAEAEA] text-[#000000] border-2 underline'
                          : 'bg-[#FFFFFF] text-[#404040]'
                      }`}
                    >
                      Полка 1 (1–3)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSavedShelfPage(1)}
                      className={`px-2 py-1 border border-[#000000] cursor-pointer ${
                        savedShelfPage === 1
                          ? 'bg-[#EAEAEA] text-[#000000] border-2 underline'
                          : 'bg-[#FFFFFF] text-[#404040]'
                      }`}
                    >
                      Полка 2 (4–{savedBooks.length})
                    </button>
                  </div>
                )}

                <div
                  data-testid="saved-books-grid"
                  className="grid grid-cols-3 gap-2"
                >
                  {savedBooks
                    .slice(savedShelfPage * 3, savedShelfPage * 3 + 3)
                    .map((book) => {
                      const isSelected = book.id === selectedPresetId;
                      const bookPassport = toQuestPassportFromSavedBook(book);
                      return (
                        <div
                          key={book.id}
                          data-testid={`saved-book-card-${book.id}`}
                          data-selected={isSelected ? 'true' : 'false'}
                          onClick={() => setSelectedPresetId(book.id)}
                          className={`relative min-w-0 p-1.5 flex flex-col justify-between cursor-pointer ${
                            isSelected
                              ? 'bg-[#EAEAEA] text-[#000000] border-4 border-double border-[#000000]'
                              : 'bg-[#FFFFFF] text-[#000000] border-2 border-[#D9D9D9]'
                          }`}
                        >
                          <div className="relative h-[182px] w-full border-2 border-[#000000] overflow-hidden bg-[#FFFFFF]">
                            <PresetBookCoverArt
                              questId={book.id}
                              title={book.title}
                              coverImageUrl={book.coverImageUrl}
                              className="w-full h-full"
                            />
                            <button
                              type="button"
                              title="Удалить книгу с полки"
                              aria-label={`Удалить книгу «${book.title}»`}
                              data-testid={`burn-saved-book-${book.id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleBurnSavedBook(book.id);
                              }}
                              className="absolute top-1.5 left-1.5 z-10 w-9 h-9 flex items-center justify-center bg-[#FFFFFF] border-2 border-[#000000] text-[#000000] cursor-pointer"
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
                                onInspectQuestChange(bookPassport);
                              }}
                              className="absolute top-1.5 right-1.5 z-10 w-9 h-9 flex items-center justify-center bg-[#FFFFFF] border-2 border-[#000000] text-[#000000] cursor-pointer"
                            >
                              <svg
                                viewBox="0 0 20 20"
                                fill="none"
                                className="w-4 h-4"
                                aria-hidden="true"
                              >
                                <circle
                                  cx="8.5"
                                  cy="8.5"
                                  r="5.2"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                />
                                <line
                                  x1="12.5"
                                  y1="12.5"
                                  x2="17"
                                  y2="17"
                                  stroke="currentColor"
                                  strokeWidth="2.2"
                                  strokeLinecap="round"
                                />
                              </svg>
                            </button>
                          </div>

                          <div className="mt-2 min-h-[2.4rem] flex items-center justify-center text-center px-1">
                            <div
                              title={book.theme}
                              data-testid={`saved-book-title-${book.id}`}
                              className="font-[var(--font-display)] text-sm font-bold leading-tight line-clamp-2 text-[#000000]"
                            >
                              {isSelected ? '► ' : ''}«{book.title}»
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            )
          ) : (
            <div className="bg-[#F2F2F2] border-2 border-[#000000] p-2.5 flex flex-col gap-2.5">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label
                    htmlFor="custom-quest-input"
                    className="block font-[var(--font-display)] text-xs font-bold uppercase tracking-wider text-[#000000]"
                  >
                    Завязка одной строкой:
                  </label>
                  <button
                    type="button"
                    onClick={handlePickRandomPremise}
                    className="text-xs underline text-[#000000] font-bold cursor-pointer whitespace-nowrap"
                  >
                    Другой сюжет ↻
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
                    setCustomCoverPromptEn('');
                    setCoverBillingNotice(null);
                  }}
                  placeholder="Например: Поиск экспедиции в катакомбах под Замком Ворона"
                  className="w-full min-h-11 px-2.5 py-1.5 bg-[#FFFFFF] border-2 border-[#000000] text-sm text-[#000000]"
                />
              </div>

              <div
                className="bg-[#FFFFFF] border-2 border-[#000000] p-2.5 flex items-stretch gap-3"
                data-testid="custom-book-cover-card"
              >
                <div
                  onClick={() => onInspectQuestChange(customQuestPassport)}
                  className="relative w-28 h-36 shrink-0 border-2 border-[#000000] overflow-hidden cursor-pointer"
                >
                  <PresetBookCoverArt
                    questId={customQuestPassport.id}
                    title={customQuestPassport.title}
                    coverImageUrl={customQuestPassport.coverImageUrl}
                    className="w-full h-full"
                  />
                </div>

                <div className="min-w-0 flex-1 flex flex-col justify-between gap-2">
                  <div>
                    <div
                      data-testid="custom-book-preview-title"
                      className="font-[var(--font-display)] text-base font-bold text-[#000000] leading-snug"
                    >
                      «{customQuestPassport.title}»
                    </div>
                    <p
                      data-testid="custom-book-preview-theme"
                      className="text-xs italic text-[#404040] mt-0.5 leading-snug line-clamp-2"
                    >
                      {customQuestPassport.premise}
                    </p>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={handleSaveCurrentBookToShelf}
                      disabled={isCurrentCustomBookSaved}
                      data-testid="save-book-to-shelf-button"
                      className={`min-h-10 px-2.5 py-1 border-2 border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider ${
                        isCurrentCustomBookSaved
                          ? 'bg-[#F2F2F2] text-[#404040] border-[#D9D9D9] cursor-default'
                          : 'bg-[#EAEAEA] text-[#000000] cursor-pointer'
                      }`}
                    >
                      {isCurrentCustomBookSaved
                        ? '✓ Сохранено на полку'
                        : 'Сохранить на полку'}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleGenerateCustomCover(hasUniqueGeneratedCover)}
                      disabled={isGeneratingCover || isGeneratingFirstPage}
                      data-testid="generate-cover-button"
                      className="min-h-9 px-2.5 py-1 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider disabled:bg-[#D9D9D9] disabled:text-[#404040] disabled:border-[#404040] cursor-pointer"
                    >
                      {isGeneratingCover
                        ? 'Печать обложки...'
                        : hasUniqueGeneratedCover
                          ? 'Перерисовать обложку'
                          : 'Нарисовать обложку'}
                    </button>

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
              </div>
            </div>
          )}

          {/* Выбранная книга — короткая аннотация */}
          <div className="bg-[#F2F2F2] border border-[#D9D9D9] px-2.5 py-1.5 text-xs text-[#000000] leading-snug">
            <span className="font-[var(--font-display)] font-bold uppercase tracking-wider">
              Выбрано: «{activeQuestPassport.title}» —{' '}
            </span>
            <span className="italic text-[#404040]">{activeQuestPassport.premise}</span>
          </div>
        </section>

        {/* Шаг II: Лист создания персонажа с мгновенным броском (0ms) */}
        <section
          aria-labelledby="hero-roll-heading"
          className="bg-[#FFFFFF] border-4 border-double border-[#000000] p-3 flex flex-col gap-2.5"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b-2 border-[#000000]">
            <h2
              id="hero-roll-heading"
              className="font-[var(--font-display)] text-base font-bold uppercase tracking-wider text-[#000000]"
            >
              II. Характеристики героя
            </h2>
            <button
              type="button"
              onClick={handleRollFateDice}
              disabled={isGeneratingFirstPage}
              data-testid="roll-fate-dice-button"
              className="min-h-10 px-3 py-1.5 bg-[#EAEAEA] text-[#000000] border-4 border-double border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider disabled:bg-[#F2F2F2] disabled:text-[#404040] disabled:border-[#D9D9D9] cursor-pointer whitespace-nowrap"
            >
              Бросить кости
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="bg-[#F2F2F2] border-2 border-[#000000] p-2 text-center">
              <div className="font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider text-[#404040]">
                Мастерство
              </div>
              <div
                className="font-mono text-2xl font-bold text-[#000000] tabular-nums mt-0.5"
                data-testid="initial-skill-value"
              >
                {hero.skill.current}
              </div>
            </div>
            <div className="bg-[#F2F2F2] border-2 border-[#000000] p-2 text-center">
              <div className="font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider text-[#404040]">
                Выносливость
              </div>
              <div
                className="font-mono text-2xl font-bold text-[#000000] tabular-nums mt-0.5"
                data-testid="initial-stamina-value"
              >
                {hero.stamina.current}
              </div>
            </div>
            <div className="bg-[#F2F2F2] border-2 border-[#000000] p-2 text-center">
              <div className="font-[var(--font-display)] text-[11px] font-bold uppercase tracking-wider text-[#404040]">
                Удача
              </div>
              <div
                className="font-mono text-2xl font-bold text-[#000000] tabular-nums mt-0.5"
                data-testid="initial-luck-value"
              >
                {hero.luck.current}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <DiceRoller
              dice={[rolls.skillDie]}
              modifier={6}
              total={hero.skill.current}
              label="Мастерство"
              size="sm"
              rollKey={`skill-${rollCounter}`}
            />
            <DiceRoller
              dice={rolls.staminaDice}
              modifier={12}
              total={hero.stamina.current}
              label="Выносливость"
              size="sm"
              rollKey={`stamina-${rollCounter}`}
            />
            <DiceRoller
              dice={[rolls.luckDie]}
              modifier={6}
              total={hero.luck.current}
              label="Удача"
              size="sm"
              rollKey={`luck-${rollCounter}`}
            />
          </div>

          {shouldShowFriendlyConnectCard ? (
            <div
              ref={connectPromptCardRef}
              role="region"
              aria-labelledby="connect-print-card-heading"
              data-testid="connect-print-prompt-card"
              className="bg-[#F2F2F2] border-2 border-[#000000] p-3 space-y-2"
            >
              <h3
                id="connect-print-card-heading"
                className="font-[var(--font-display)] text-sm font-bold uppercase tracking-wider text-[#000000]"
              >
                Подключите бесплатную печать страниц
              </h3>
              <p className="text-xs text-[#000000] leading-snug">
                Чтобы книга сочиняла живое приключение под ваши решения, подключите ключ Google или
                откройте встроенный офлайн-оттиск § 1.
              </p>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleConnectGoogleAndStart}
                  data-testid="connect-google-and-start-button"
                  className="w-full min-h-11 px-3 py-2 bg-[#EAEAEA] text-[#000000] border-4 border-double border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase tracking-wider cursor-pointer"
                >
                  ► Подключить через Google (бесплатно)
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setShowManualKeyInput(true)}
                    className="min-h-10 px-2 py-1 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase cursor-pointer"
                  >
                    Ключ вручную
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
                        });
                      }
                    }}
                    className="min-h-10 px-2 py-1 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase cursor-pointer"
                  >
                    Резервный § 1
                  </button>
                </div>
              </div>
            </div>
          ) : displayedError ? (
            <div
              role="alert"
              className="bg-[#F2F2F2] border-2 border-[#000000] p-3 space-y-2"
            >
              <p className="text-xs text-[#000000] leading-snug break-words">
                {displayedError}
              </p>
              <div className="flex flex-wrap gap-2">
                {onUseOfflineFallbackFirstPage && (
                  <button
                    type="button"
                    onClick={onUseOfflineFallbackFirstPage}
                    className="flex-1 min-h-10 px-3 py-1 bg-[#EAEAEA] text-[#000000] border-4 border-double border-[#000000] font-[var(--font-display)] text-xs font-bold uppercase cursor-pointer"
                  >
                    ► Открыть резервный § 1
                  </button>
                )}
                {onRetryFirstPage && (
                  <button
                    type="button"
                    onClick={onRetryFirstPage}
                    disabled={isGeneratingFirstPage}
                    className="min-h-10 px-3 py-1 border-2 border-[#000000] bg-[#FFFFFF] text-[#000000] font-[var(--font-display)] text-xs font-bold uppercase cursor-pointer"
                  >
                    Перепечатать
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-[#F2F2F2] border border-[#D9D9D9] px-2.5 py-2 text-xs text-[#404040] space-y-0.5">
              <div>
                <strong className="font-[var(--font-display)] uppercase text-[#000000]">
                  Снаряжение:{' '}
                </strong>
                {inventory.map((item) => item.name).join(' · ')}
              </div>
              <div className="font-mono text-[#000000]">
                Золото: <strong>{hero.gold}</strong> · Провизия:{' '}
                <strong>{hero.provisions}</strong> порц.
                {hasRolledManually ? ' · Кости утверждены' : ''}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Закреплённая снизу кнопка старта высотой ровно 54px + подсказка аппаратных кнопок */}
      <div
        data-testid="start-book-cta-bar"
        className="fixed bottom-0 inset-x-0 z-30 bg-[#FFFFFF] border-t-2 border-[#000000]"
      >
        <div className="w-full max-w-[536px] mx-auto px-3 pt-2 pb-safe-bottom space-y-1.5">
          <button
            type="button"
            onClick={handleStartBook}
            disabled={isGeneratingFirstPage}
            data-testid="start-first-page-button"
            className="w-full h-[54px] px-4 bg-[#EAEAEA] text-[#000000] border-4 border-double border-[#000000] font-[var(--font-display)] text-base font-bold uppercase tracking-widest disabled:bg-[#F2F2F2] disabled:text-[#404040] disabled:border-[#D9D9D9] cursor-pointer whitespace-nowrap"
          >
            {isGeneratingFirstPage
              ? 'Набирается гранка § 1...'
              : '► Открыть первую страницу → § 1'}
          </button>
          <p
            data-testid="eink-hardware-hint"
            className="text-[11px] text-[#404040] text-center leading-tight"
          >
            {EINK_HARDWARE_HINT_TEXT}
          </p>
        </div>
      </div>

      {/* Модальное окно осмотра книги «Книга в руках» */}
      <BookInHandsModal
        quest={inspectedQuest}
        isGeneratingFirstPage={isGeneratingFirstPage}
        onClose={() => onInspectQuestChange(null)}
        onSelectBook={handleSelectBookFromInspectModal}
        onStartBookImmediately={handleStartBookFromInspectModal}
      />
    </div>
  );
}
