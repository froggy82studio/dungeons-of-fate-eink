/**
 * Корневой компонент интерактивной «Книги-Игры» (Задачи T019, T033).
 * Связывает Титульный лист, Книжный разворот, Лист приключенца, Лист схватки,
 * систему закладок localStorage, процедурный звук Web Audio API,
 * генератор параграфов и генератор иллюстраций Gemini API.
 */

import { useEffect, useRef, useState } from 'react';
import { BookmarksModal } from './components/BookmarksModal';
import { BookSpread } from './components/BookSpread';
import { ChronicleModal } from './components/ChronicleModal';
import type { PendingStatCheckState } from './components/ParagraphView';
import { TitlePage } from './components/TitlePage';
import {
  checkHasSelectedApiKey,
  isAIStudioEnvironment,
  requestPlatformApiKeySelection,
  subscribeToApiKeyRejection,
} from './services/apiKeyManager';
import {
  generateParagraphIllustration,
} from './services/imageGenerator';
import {
  buildFallbackStoryActsPlan,
  generateNextParagraph,
  generateStoryActsPlan,
  StoryGeneratorError,
} from './services/storyGenerator';
import type {
  BookmarkSlot,
  BookmarkSlotIndex,
  DiceLogEntry,
  GameState,
  HeroEquipmentSlots,
  HeroOriginId,
  HeroStats,
  InventoryItem,
  ParagraphChoice,
  QuestPassport,
  StoryParagraph,
} from './types/game';
import {
  applyChoiceGoldConsumption,
  applyChoiceItemConsumption,
  applyCombatScrollRound,
  applyLuckInCombat,
  applyParagraphEffects,
  attemptFleeCombat,
  buildCombatDefeatNecrologue,
  canSelectChoice,
  clearAutosave,
  consumeInventoryItem,
  consumeProvision,
  countBookUniqueWorldAnchors,
  createDefaultEquippedGear,
  createEmptyAdventureMetrics,
  createEmptyChronicleMemory,
  createInitialGameState,
  DEFAULT_QUEST_PRESETS,
  deleteBookmarkSlot,
  deriveBookTitleFromTheme,
  evaluateParagraphIllustrationSchedule,
  formatDiarySummary,
  hasClue,
  HERO_ORIGINS,
  initCombatState,
  isFinalBossEnemy,
  isOfflineChronicleBackstory,
  loadAutosave,
  loadBookmarks,
  loadBookmarkSlot,
  MIN_PARAGRAPHS_FOR_VICTORY,
  pickNextBuiltinEngraving,
  recordUsedClue,
  rerollLastCombatRound,
  rerollSkillOrLuckCheck,
  resolveCombatRound,
  resolveOutcomeEngraving,
  resolveOutcomeEngravingKind,
  resolveOutcomeEngravingTheme,
  resolveStoryAct,
  rollInitialHeroStats,
  rollNextIllustrationInterval,
  saveAutosave,
  saveBookmarkSlot,
  testLuck,
  testSkill,
  updateBookmarkSlotTitle,
  updateParagraphsSinceLastCombat,
} from './utils/gameEngine';
import {
  getOfflineBookById,
  getOfflineBookParagraph,
  isRegisteredOfflineBookPassport,
} from './data/offlineBooks/registry';
import { getOfflineFallbackParagraph } from './utils/offlineChapters';
import {
  cycleEinkFontSize,
  getOpenEinkModalStack,
  loadEinkFontSize,
  popEinkModalHistoryState,
  pushEinkModalHistoryState,
  saveEinkFontSize,
  stepEinkFontSize,
} from './utils/einkHardwareKeys';

interface RetryTurnRequest {
  readonly baseState: GameState;
  readonly chosenActionText: string;
  readonly targetParagraph: number;
  readonly diceOutcome?: string;
}

function createDiceLogEntry(params: {
  label: string;
  dice: readonly [number, number] | readonly [number] | readonly [];
  modifier?: number;
  total: number;
  outcome?: string;
  entryType?: 'roll' | 'event';
}): DiceLogEntry {
  return {
    id: `roll-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    label: params.label,
    dice: params.dice,
    modifier: params.modifier ?? 0,
    total: params.total,
    outcome: params.outcome,
    ...(params.entryType ? { entryType: params.entryType } : {}),
  };
}

export default function App() {
  const [savedAutosave, setSavedAutosave] = useState<GameState | null>(() =>
    loadAutosave(),
  );
  const [gameState, setGameState] = useState<GameState>(() => {
    const existing = loadAutosave();
    return existing ?? createInitialGameState();
  });
  const [bookmarks, setBookmarks] = useState<ReadonlyArray<BookmarkSlot | null>>(
    () => loadBookmarks(),
  );
  const [isBookmarksOpen, setIsBookmarksOpen] = useState<boolean>(false);
  const [isChronicleOpen, setIsChronicleOpen] = useState<boolean>(false);

  const [isLoadingParagraph, setIsLoadingParagraph] = useState<boolean>(false);
  const [isGeneratingIllustration, setIsGeneratingIllustration] =
    useState<boolean>(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [requiresKeyReselection, setRequiresKeyReselection] =
    useState<boolean>(false);
  const [lastFailedRequest, setLastFailedRequest] =
    useState<RetryTurnRequest | null>(null);
  const [pendingStatCheck, setPendingStatCheck] =
    useState<PendingStatCheckState | null>(null);
  const [hasApiKey, setHasApiKey] = useState<boolean>(false);
  const [fontSizePx, setFontSizePx] = useState<number>(() =>
    loadEinkFontSize(),
  );

  const latestGameStateRef = useRef<GameState>(gameState);
  const latestIllustrationRequestIdRef = useRef<number>(0);
  useEffect(() => {
    latestGameStateRef.current = gameState;
  }, [gameState]);

  useEffect(() => {
    if (!isBookmarksOpen) return;
    pushEinkModalHistoryState('bookmarks');
    return () => {
      popEinkModalHistoryState('bookmarks');
    };
  }, [isBookmarksOpen]);

  useEffect(() => {
    if (!isChronicleOpen) return;
    pushEinkModalHistoryState('chronicle');
    return () => {
      popEinkModalHistoryState('chronicle');
    };
  }, [isChronicleOpen]);

  useEffect(() => {
    const handlePopState = () => {
      const stack = getOpenEinkModalStack();
      const top = stack[stack.length - 1];
      if (top === 'chronicle') {
        setIsChronicleOpen(false);
      } else if (top === 'bookmarks') {
        setIsBookmarksOpen(false);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  useEffect(() => {
    // Защита от выгрузки фоновой вкладки на Android (Задача T060):
    // сохраняем актуальное состояние игры при сворачивании браузера или уходе со страницы.
    const flushAutosaveOnBackground = () => {
      const current = latestGameStateRef.current;
      if (current && current.currentParagraph) {
        saveAutosave(current);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushAutosaveOnBackground();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', flushAutosaveOnBackground);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', flushAutosaveOnBackground);
    };
  }, []);

  useEffect(() => {
    checkHasSelectedApiKey().then(setHasApiKey);
    const unsubscribe = subscribeToApiKeyRejection((message) => {
      setHasApiKey(false);
      setRequiresKeyReselection(true);
      setGenerationError(message);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') !== '1') return;
    const existing = loadAutosave();
    if (existing?.currentParagraph) {
      setGameState((prev) => ({
        ...prev,
        phase: prev.phase === 'title' ? 'reading' : prev.phase,
      }));
      return;
    }

    const requestedOriginRaw = params.get('origin');
    const originId: HeroOriginId =
      requestedOriginRaw && requestedOriginRaw in HERO_ORIGINS
        ? (requestedOriginRaw as HeroOriginId)
        : 'duelist';
    const rolled = rollInitialHeroStats(undefined, originId);
    const initialState: GameState = {
      ...createInitialGameState(DEFAULT_QUEST_PRESETS[0], undefined, rolled.origin),
      hero: rolled.hero,
      inventory: rolled.inventory,
      diceLog: [
        createDiceLogEntry({
          label: `Создание персонажа (${HERO_ORIGINS[rolled.origin].shortLabel})`,
          dice: [rolled.hero.skill.max - 6],
          modifier: 6,
          total: rolled.hero.skill.max,
          outcome: `Мастерство ${rolled.hero.skill.max}, Выносливость ${rolled.hero.stamina.max}, Удача ${rolled.hero.luck.max}`,
        }),
      ],
    };
    const firstParagraph = getOfflineFallbackParagraph(1, initialState);
    const readingState = applyParagraphEffects(
      {
        ...initialState,
        phase: 'reading',
        currentParagraph: firstParagraph,
        updatedAt: new Date().toISOString(),
      },
      firstParagraph.effects,
    );
    saveAutosave(readingState);
    setSavedAutosave(readingState);
    setGameState(readingState);
  }, []);

  const handleCycleFontSize = () => {
    setFontSizePx((prev) => saveEinkFontSize(cycleEinkFontSize(prev)));
  };

  const handleStepFontSize = (delta: -1 | 1) => {
    setFontSizePx((prev) => saveEinkFontSize(stepEinkFontSize(prev, delta)));
  };

  const persistGameState = (nextState: GameState) => {
    setGameState(nextState);
    if (nextState.currentParagraph) {
      saveAutosave(nextState);
      setSavedAutosave(nextState);
    }
  };

  /**
   * Асинхронная подгрузка иллюстрации к текущему параграфу (гравюры или цветной вклейки)
   * без блокировки чтения текста. При отсутствии платного ключа или ошибке квоты Gemini Image API
   * автоматически и бесшовно подставляет очередную неповторяющуюся гравюру из коллекции
   * /engravings/engraving-01.jpg..16.jpg (Спецификация 006 § 3, Задача T074).
   */
  const triggerParagraphIllustration = async (
    targetParagraph: StoryParagraph,
    questPassport: QuestPassport,
    forceRefresh: boolean = false,
  ) => {
    if (isRegisteredOfflineBookPassport(questPassport)) {
      return;
    }

    if (!forceRefresh && targetParagraph.illustrationUrl) {
      return;
    }

    const requestId = latestIllustrationRequestIdRef.current + 1;
    latestIllustrationRequestIdRef.current = requestId;
    setIsGeneratingIllustration(true);
    try {
      const aiIllustrationUrl = await generateParagraphIllustration(
        targetParagraph,
        questPassport,
        {
          forceRefresh,
          allowPollinationsWithoutKey: true,
        },
      );

      if (latestIllustrationRequestIdRef.current !== requestId) {
        return;
      }

      setGameState((prev) => {
        if (
          !prev.currentParagraph ||
          prev.currentParagraph.number !== targetParagraph.number
        ) {
          return prev;
        }

        if (aiIllustrationUrl) {
          const updated: GameState = {
            ...prev,
            currentParagraph: {
              ...prev.currentParagraph,
              illustrationUrl: aiIllustrationUrl,
            },
            updatedAt: new Date().toISOString(),
          };
          saveAutosave(updated);
          setSavedAutosave(updated);
          return updated;
        }

        const visitedCount = prev.history.length + 1;
        const outcomeKind = resolveOutcomeEngravingKind(prev.currentParagraph, {
          visitedCount,
        });
        if (outcomeKind) {
          const outcomeEngraving = resolveOutcomeEngraving(
            outcomeKind,
            resolveOutcomeEngravingTheme(prev.questPassport),
          );
          const updatedWithOutcome: GameState = {
            ...prev,
            currentParagraph: {
              ...prev.currentParagraph,
              illustrationUrl: outcomeEngraving.url,
            },
            updatedAt: new Date().toISOString(),
          };
          saveAutosave(updatedWithOutcome);
          setSavedAutosave(updatedWithOutcome);
          return updatedWithOutcome;
        }

        const fallbackEngraving = pickNextBuiltinEngraving(
          prev.currentParagraph,
          prev.usedEngravingIds ?? [],
        );
        const updatedWithFallback: GameState = {
          ...prev,
          currentParagraph: {
            ...prev.currentParagraph,
            illustrationUrl: fallbackEngraving.url,
          },
          usedEngravingIds: fallbackEngraving.nextUsedEngravingIds,
          updatedAt: new Date().toISOString(),
        };
        saveAutosave(updatedWithFallback);
        setSavedAutosave(updatedWithFallback);
        return updatedWithFallback;
      });
    } finally {
      if (latestIllustrationRequestIdRef.current === requestId) {
        setIsGeneratingIllustration(false);
      }
    }
  };

  /**
   * Применяет полученный параграф (от Gemini API или из резервного оттиска) к состоянию игры.
   */
  const commitGeneratedParagraph = (
    baseState: GameState,
    paragraph: StoryParagraph,
    chosenActionText: string,
  ) => {

    const previousParagraph = baseState.currentParagraph;
    const nextHistory = previousParagraph
      ? [
          ...baseState.history,
          {
            number: previousParagraph.number,
            summary: formatDiarySummary(previousParagraph.content[0] ?? ''),
            choiceMade: chosenActionText,
          },
        ]
      : baseState.history;

    const isFirstParagraph =
      paragraph.number === 1 ||
      (!previousParagraph && baseState.history.length === 0);

    const previousVisitedCount =
      baseState.history.length + (previousParagraph ? 1 : 0);
    const nextVisitedCount = nextHistory.length + 1;
    const previousAct =
      baseState.currentAct ??
      (previousVisitedCount > 0 ? resolveStoryAct(previousVisitedCount).id : 1);
    const nextAct = resolveStoryAct(nextVisitedCount).id;

    const schedule = evaluateParagraphIllustrationSchedule({
      paragraphNumber: paragraph.number,
      isFirstParagraph,
      isEnding: paragraph.isEnding,
      currentStepsRemaining: baseState.stepsUntilNextIllustration,
      previousAct,
      nextAct,
      previousVisitedCount,
      nextVisitedCount,
    });

    const isOfflineFullBook = isRegisteredOfflineBookPassport(
      baseState.questPassport,
    );
    let nextUsedEngravingIds = baseState.usedEngravingIds;
    let paragraphForCommit: StoryParagraph =
      schedule.actTransition !== null
        ? {
            ...paragraph,
            // На переходах в Акт IV (Кульминация) и Акт V (Развязка) принудительно включается цветная панорамная вклейка,
            // а на переходах в Акты I–III — классическая чёрно-белая тушевая гравюра (Спецификация 004 § 2)
            isMajorEvent: schedule.forceMajorEvent,
          }
        : paragraph;

    const nextParagraphsSinceLastCombat = updateParagraphsSinceLastCombat(
      baseState.paragraphsSinceLastCombat,
      paragraphForCommit,
    );

    const stateWithParagraph: GameState = {
      ...baseState,
      phase: paragraphForCommit.isEnding === 'defeat' ? 'gameover' : 'reading',
      currentParagraph: paragraphForCommit,
      history: nextHistory,
      combat: null,
      stepsUntilNextIllustration: schedule.nextStepsRemaining,
      currentAct: nextAct,
      paragraphsSinceLastCombat: nextParagraphsSinceLastCombat,
      usedEngravingIds: nextUsedEngravingIds,
      updatedAt: new Date().toISOString(),
    };

    let stateAfterEffects = applyParagraphEffects(
      stateWithParagraph,
      paragraphForCommit.effects,
    );

    // Если Выносливость упала до 0 от ловушки или эффекта не боевого параграфа — переводим его в оформленный финал-ловушку
    if (
      stateAfterEffects.hero.stamina.current <= 0 &&
      !paragraphForCommit.isEnding
    ) {
      paragraphForCommit = {
        ...paragraphForCommit,
        isEnding: 'defeat',
        endingCause:
          nextVisitedCount < MIN_PARAGRAPHS_FOR_VICTORY ? 'trap' : 'defeat',
        choices: [],
      };
    }

    const outcomeKind = resolveOutcomeEngravingKind(paragraphForCommit, {
      visitedCount: nextVisitedCount,
    });

    const shouldAttachIllustration =
      isOfflineFullBook ||
      schedule.shouldGenerate ||
      Boolean(paragraphForCommit.isEnding);
    const isBrowserOffline =
      typeof navigator !== 'undefined' && navigator.onLine === false;

    if (isOfflineFullBook || (shouldAttachIllustration && isBrowserOffline)) {
      if (outcomeKind && !paragraphForCommit.illustrationUrl) {
        paragraphForCommit = {
          ...paragraphForCommit,
          illustrationUrl: resolveOutcomeEngraving(
            outcomeKind,
            resolveOutcomeEngravingTheme(baseState.questPassport),
          ).url,
        };
      } else if (
        (schedule.shouldGenerate || isBrowserOffline) &&
        !paragraphForCommit.illustrationUrl
      ) {
        const localEngraving = pickNextBuiltinEngraving(
          paragraphForCommit,
          baseState.usedEngravingIds ?? [],
        );
        paragraphForCommit = {
          ...paragraphForCommit,
          illustrationUrl: localEngraving.url,
        };
        nextUsedEngravingIds = localEngraving.nextUsedEngravingIds;
      }
    }

    // Сбрасываем предыдущее состояние ожидания гравюры при переходе к новому параграфу
    latestIllustrationRequestIdRef.current += 1;
    setIsGeneratingIllustration(false);

    stateAfterEffects = {
      ...stateAfterEffects,
      currentParagraph: paragraphForCommit,
      usedEngravingIds: nextUsedEngravingIds,
    };

    persistGameState(stateAfterEffects);
    setGenerationError(null);
    setRequiresKeyReselection(false);
    setLastFailedRequest(null);
    setPendingStatCheck(null);

    if (
      !isOfflineFullBook &&
      !isBrowserOffline &&
      !paragraphForCommit.illustrationUrl &&
      (schedule.shouldGenerate || Boolean(paragraphForCommit.isEnding))
    ) {
      void triggerParagraphIllustration(
        paragraphForCommit,
        stateAfterEffects.questPassport,
        false,
      );
    }
  };

  /**
   * Выполняет запрос параграфа к Gemini API с сохранением запроса для кнопки «Перепечатать страницу».
   */
  const executeParagraphRequest = async (req: RetryTurnRequest) => {
    setIsLoadingParagraph(true);
    setGenerationError(null);
    setLastFailedRequest(req);

    try {
      const generated = await generateNextParagraph({
        state: req.baseState,
        chosenActionText: req.chosenActionText,
        targetParagraph: req.targetParagraph,
        diceOutcome: req.diceOutcome,
      });
      commitGeneratedParagraph(req.baseState, generated, req.chosenActionText);
    } catch (error) {
      if (error instanceof StoryGeneratorError) {
        setGenerationError(error.message);
        setRequiresKeyReselection(error.requiresKeyReselection);
        if (error.requiresKeyReselection) {
          setHasApiKey(false);
        }
      } else {
        const message =
          error instanceof Error
            ? error.message
            : 'Произошла ошибка при наборе следующего параграфа.';
        setGenerationError(message);
      }
    } finally {
      setIsLoadingParagraph(false);
    }
  };

  const resolveOfflineParagraphForState = (
    targetParagraph: number,
    baseState: GameState,
  ): StoryParagraph | null => {
    const offlineBookId =
      baseState.questPassport.offlineBookId ??
      (getOfflineBookById(baseState.questPassport.id)?.id || undefined);
    if (!offlineBookId) return null;
    return getOfflineBookParagraph(offlineBookId, targetParagraph);
  };

  /**
   * Открывает резервный типографский оттиск страницы, если ключ Gemini не подключён или сеть недоступна.
   */
  const handleUseOfflineFallbackParagraph = () => {
    const targetReq = lastFailedRequest ?? {
      baseState: gameState,
      chosenActionText: 'Открыть первую страницу',
      targetParagraph: 1,
    };
    const fallbackParagraph =
      resolveOfflineParagraphForState(
        targetReq.targetParagraph,
        targetReq.baseState,
      ) ??
      getOfflineFallbackParagraph(
        targetReq.targetParagraph,
        targetReq.baseState,
      );
    commitGeneratedParagraph(
      targetReq.baseState,
      fallbackParagraph,
      targetReq.chosenActionText,
    );
  };

  /**
   * Начало новой книги с Титульного листа (§ 1).
   */
  const handleStartNewGame = async (params: {
    questPassport: QuestPassport;
    hero: HeroStats;
    inventory: readonly InventoryItem[];
    equippedGear?: HeroEquipmentSlots;
    heroOrigin?: HeroOriginId;
  }) => {
    const resolvedOrigin: HeroOriginId =
      params.heroOrigin && params.heroOrigin in HERO_ORIGINS
        ? params.heroOrigin
        : 'duelist';

    const initialLog: DiceLogEntry = createDiceLogEntry({
      label: `Создание персонажа (${HERO_ORIGINS[resolvedOrigin].shortLabel})`,
      dice: [params.hero.skill.max - 6],
      modifier: 6,
      total: params.hero.skill.max,
      outcome: `Мастерство ${params.hero.skill.max}, Выносливость ${params.hero.stamina.max}, Удача ${params.hero.luck.max}`,
    });

    const freshState: GameState = {
      phase: 'title',
      questPassport: params.questPassport,
      hero: params.hero,
      inventory: params.inventory,
      equippedGear: params.equippedGear ?? createDefaultEquippedGear(),
      currentParagraph: null,
      history: [],
      combat: null,
      diceLog: [initialLog],
      lastCheckResult: null,
      stepsUntilNextIllustration: rollNextIllustrationInterval(),
      currentAct: 1,
      paragraphsSinceLastCombat: 0,
      usedEngravingIds: [],
      chronicleMemory: createEmptyChronicleMemory(),
      clues: [],
      heroOrigin: resolvedOrigin,
      originAbilityUsed: false,
      finalBossDefeated: false,
      adventureMetrics: createEmptyAdventureMetrics(),
      updatedAt: new Date().toISOString(),
    };

    setGameState(freshState);

    const fullOfflineStartParagraph = resolveOfflineParagraphForState(1, freshState);
    if (fullOfflineStartParagraph) {
      commitGeneratedParagraph(
        freshState,
        fullOfflineStartParagraph,
        'Открыть первую страницу книги (§ 1)',
      );
      return;
    }

    const hasConfiguredKey = await checkHasSelectedApiKey();
    setHasApiKey(hasConfiguredKey);

    if (!hasConfiguredKey) {
      const firstOfflineParagraph = getOfflineFallbackParagraph(1, freshState);
      commitGeneratedParagraph(
        freshState,
        firstOfflineParagraph,
        'Открыть первую страницу книги (§ 1)',
      );
      return;
    }

    let stateWithActsPlan = freshState;
    if (!freshState.questPassport.actsPlan) {
      setIsLoadingParagraph(true);
      setGenerationError(null);
      try {
        const actsPlan = await generateStoryActsPlan({
          questPassport: freshState.questPassport,
          heroOrigin: resolvedOrigin,
        });
        stateWithActsPlan = {
          ...freshState,
          questPassport: {
            ...freshState.questPassport,
            ...(!freshState.questPassport.coverPrompt && actsPlan.coverPrompt
              ? { coverPrompt: actsPlan.coverPrompt }
              : {}),
            actsPlan,
          },
        };
        setGameState(stateWithActsPlan);
      } catch (error) {
        if (error instanceof StoryGeneratorError && error.requiresKeyReselection) {
          setGenerationError(error.message);
          setRequiresKeyReselection(true);
          setHasApiKey(false);
          setLastFailedRequest({
            baseState: freshState,
            chosenActionText: 'Открыть первую страницу книги (§ 1)',
            targetParagraph: 1,
          });
          setIsLoadingParagraph(false);
          return;
        }
        const fallbackActsPlan = buildFallbackStoryActsPlan(
          freshState.questPassport,
          resolvedOrigin,
        );
        stateWithActsPlan = {
          ...freshState,
          questPassport: {
            ...freshState.questPassport,
            ...(!freshState.questPassport.coverPrompt && fallbackActsPlan.coverPrompt
              ? { coverPrompt: fallbackActsPlan.coverPrompt }
              : {}),
            actsPlan: fallbackActsPlan,
          },
        };
        setGameState(stateWithActsPlan);
      }
    }

    await executeParagraphRequest({
      baseState: stateWithActsPlan,
      chosenActionText: 'Открыть первую страницу книги (§ 1)',
      targetParagraph: 1,
    });
  };

  /**
   * Продолжение сохранённой партии из автосохранения.
   */
  const handleContinueSavedGame = () => {
    const loaded = loadAutosave();
    if (loaded && loaded.currentParagraph) {
      setGameState({
        ...loaded,
        phase: loaded.phase === 'title' ? 'reading' : loaded.phase,
      });
      setGenerationError(null);
    }
  };

  /**
   * Обработка клика по гиперссылке выбора в конце параграфа.
   */
  const handleSelectChoice = async (choice: ParagraphChoice) => {
    if (!canSelectChoice(gameState, choice)) {
      return;
    }

    if (choice.type === 'combat' && gameState.currentParagraph?.enemy) {
      handleStartCombat();
      return;
    }

    // Проверка Удачи перед переходом
    if (choice.type === 'luck_check') {
      const outcome = testLuck(gameState.hero, Math.random, {
        inventory: gameState.inventory,
      });
      const logEntry = createDiceLogEntry({
        label: 'Проверка Удачи',
        dice: outcome.result.roll,
        total: outcome.result.rollTotal,
        outcome: outcome.result.success
          ? `Успех (${outcome.result.rollTotal} ≤ ${outcome.result.targetValue})`
          : `Провал (${outcome.result.rollTotal} > ${outcome.result.targetValue})`,
      });

      const destinationParagraph = outcome.result.success
        ? choice.targetParagraph
        : choice.failureTargetParagraph ?? choice.targetParagraph + 11;

      const prevMetrics =
        gameState.adventureMetrics ?? createEmptyAdventureMetrics();

      const updatedState: GameState = {
        ...gameState,
        hero: outcome.hero,
        diceLog: [logEntry, ...gameState.diceLog],
        lastCheckResult: outcome.result,
        paragraphsSinceLastCombat: 0,
        adventureMetrics: outcome.result.success
          ? { ...prevMetrics, checksPassed: prevMetrics.checksPassed + 1 }
          : prevMetrics,
        updatedAt: new Date().toISOString(),
      };

      persistGameState(updatedState);
      setPendingStatCheck({
        choice,
        checkResult: outcome.result,
        destinationParagraph,
      });
      return;
    }

    // Проверка Мастерства перед переходом
    if (choice.type === 'skill_check') {
      const outcome = testSkill(gameState.hero, Math.random, {
        heroOrigin: gameState.heroOrigin,
      });
      const logEntry = createDiceLogEntry({
        label: 'Проверка Мастерства',
        dice: outcome.result.roll,
        total: outcome.result.rollTotal,
        outcome: outcome.result.success
          ? `Успех (${outcome.result.rollTotal} ≤ ${outcome.result.targetValue})`
          : `Провал (${outcome.result.rollTotal} > ${outcome.result.targetValue})`,
      });

      const destinationParagraph = outcome.result.success
        ? choice.targetParagraph
        : choice.failureTargetParagraph ?? choice.targetParagraph + 13;

      const prevMetrics =
        gameState.adventureMetrics ?? createEmptyAdventureMetrics();

      const updatedState: GameState = {
        ...gameState,
        hero: outcome.hero,
        diceLog: [logEntry, ...gameState.diceLog],
        lastCheckResult: outcome.result,
        paragraphsSinceLastCombat: 0,
        adventureMetrics: outcome.result.success
          ? { ...prevMetrics, checksPassed: prevMetrics.checksPassed + 1 }
          : prevMetrics,
        updatedAt: new Date().toISOString(),
      };

      persistGameState(updatedState);
      setPendingStatCheck({
        choice,
        checkResult: outcome.result,
        destinationParagraph,
      });
      return;
    }

    // Обычный, предметный, уликовый или платный переход
    const stateAfterItemConsumption = applyChoiceItemConsumption(
      gameState,
      choice,
    );
    const stateAfterChoiceConsumption = applyChoiceGoldConsumption(
      stateAfterItemConsumption,
      choice,
    );
    const nextBaseState: GameState = {
      ...stateAfterChoiceConsumption,
      ...(choice.type === 'clue_required' && choice.requiredClue
        ? {
            usedClues: recordUsedClue(
              stateAfterChoiceConsumption.usedClues,
              choice.requiredClue,
            ),
          }
        : {}),
      lastCheckResult: null,
    };

    const fullOfflineNextParagraph = resolveOfflineParagraphForState(
      choice.targetParagraph,
      nextBaseState,
    );
    if (fullOfflineNextParagraph) {
      commitGeneratedParagraph(nextBaseState, fullOfflineNextParagraph, choice.text);
      return;
    }

    const hasConfiguredKey = await checkHasSelectedApiKey();
    if (!hasConfiguredKey) {
      const nextOfflineParagraph = getOfflineFallbackParagraph(
        choice.targetParagraph,
        nextBaseState,
      );
      commitGeneratedParagraph(nextBaseState, nextOfflineParagraph, choice.text);
      return;
    }

    await executeParagraphRequest({
      baseState: nextBaseState,
      chosenActionText: choice.text,
      targetParagraph: choice.targetParagraph,
    });
  };

  /**
   * Одноразовый бесплатный переброс проваленной проверки («Счастливчик», T085).
   */
  const handleLuckyRerollCheck = () => {
    if (!pendingStatCheck) return;
    const checkType = pendingStatCheck.checkResult.type;
    if (checkType !== 'luck' && checkType !== 'skill') return;
    const rerolled = rerollSkillOrLuckCheck(gameState, checkType);
    if (!rerolled) return;

    const { state: stateAfterReroll, outcome } = rerolled;
    const prevMetrics =
      stateAfterReroll.adventureMetrics ?? createEmptyAdventureMetrics();
    const updatedMetrics = outcome.result.success
      ? { ...prevMetrics, checksPassed: prevMetrics.checksPassed + 1 }
      : prevMetrics;

    const destinationParagraph = outcome.result.success
      ? pendingStatCheck.choice.targetParagraph
      : pendingStatCheck.choice.failureTargetParagraph ??
        pendingStatCheck.choice.targetParagraph +
          (outcome.result.type === 'luck' ? 11 : 13);

    const rerollLog = createDiceLogEntry({
      label: `Переброс (Счастливчик): ${
        outcome.result.type === 'luck' ? 'Удача' : 'Мастерство'
      }`,
      dice: outcome.result.roll,
      total: outcome.result.rollTotal,
      outcome: outcome.result.success
        ? `Успех (${outcome.result.rollTotal} ≤ ${outcome.result.targetValue})`
        : `Провал (${outcome.result.rollTotal} > ${outcome.result.targetValue})`,
    });

    persistGameState({
      ...stateAfterReroll,
      diceLog: [rerollLog, ...gameState.diceLog],
      adventureMetrics: updatedMetrics,
    });
    setPendingStatCheck({
      choice: pendingStatCheck.choice,
      checkResult: outcome.result,
      destinationParagraph,
    });
  };

  /**
   * Подтверждение перехода после броска на Удачу или Мастерство.
   */
  const handleConfirmPendingStatCheck = async () => {
    if (!pendingStatCheck) return;
    const { choice, checkResult, destinationParagraph } = pendingStatCheck;
    setPendingStatCheck(null);

    const baseStateAfterItemConsumption = applyChoiceItemConsumption(
      gameState,
      choice,
    );
    const baseStateAfterGold = applyChoiceGoldConsumption(
      baseStateAfterItemConsumption,
      choice,
    );
    const baseStateAfterChoiceConsumption: GameState =
      choice.type === 'clue_required' && choice.requiredClue
        ? {
            ...baseStateAfterGold,
            usedClues: recordUsedClue(
              baseStateAfterGold.usedClues,
              choice.requiredClue,
            ),
          }
        : baseStateAfterGold;

    const fullOfflineCheckParagraph = resolveOfflineParagraphForState(
      destinationParagraph,
      baseStateAfterChoiceConsumption,
    );
    if (fullOfflineCheckParagraph) {
      commitGeneratedParagraph(
        baseStateAfterChoiceConsumption,
        fullOfflineCheckParagraph,
        choice.text,
      );
      return;
    }

    const hasConfiguredKey = await checkHasSelectedApiKey();
    if (!hasConfiguredKey) {
      const nextOfflineParagraph = getOfflineFallbackParagraph(
        destinationParagraph,
        baseStateAfterChoiceConsumption,
      );
      commitGeneratedParagraph(
        baseStateAfterChoiceConsumption,
        nextOfflineParagraph,
        choice.text,
      );
      return;
    }

    await executeParagraphRequest({
      baseState: baseStateAfterChoiceConsumption,
      chosenActionText: choice.text,
      targetParagraph: destinationParagraph,
      diceOutcome: checkResult.details,
    });
  };

  /**
   * Переход в режим пошагового боя («Лист схватки»).
   */
  const handleStartCombat = () => {
    const enemy = gameState.currentParagraph?.enemy;
    if (!enemy) return;

    const victoryTarget =
      gameState.currentParagraph?.victoryTargetParagraph ??
      gameState.currentParagraph?.choices[0]?.targetParagraph ??
      147;

    const combatState = initCombatState(enemy, victoryTarget);
    persistGameState({
      ...gameState,
      phase: 'combat',
      combat: combatState,
      updatedAt: new Date().toISOString(),
    });
  };

  /**
   * Проведение одного раунда боя в «Листе схватки» с учётом черт врагов и экипировки.
   */
  const handleResolveCombatRound = () => {
    if (!gameState.combat) return;
    const resolution = resolveCombatRound(
      gameState.hero,
      gameState.combat,
      Math.random,
      {
        inventory: gameState.inventory,
        heroOrigin: gameState.heroOrigin,
        equippedGear: gameState.equippedGear,
        clues: gameState.clues,
      },
    );

    const weaknessClue = gameState.combat.enemy.weaknessClue?.trim();
    const clueVulnerabilityBonus =
      weaknessClue && hasClue(gameState.clues ?? [], weaknessClue) ? 1 : 0;

    const heroLog = createDiceLogEntry({
      label: `Бой Р${resolution.roundResult.round}: Ваш удар`,
      dice: resolution.roundResult.heroRoll,
      modifier:
        resolution.roundResult.heroAttackStrength -
        (resolution.roundResult.heroRoll[0] + resolution.roundResult.heroRoll[1]),
      total: resolution.roundResult.heroAttackStrength,
      outcome: resolution.roundResult.summary,
    });

    const prevMetrics =
      gameState.adventureMetrics ?? createEmptyAdventureMetrics();
    const nextMetrics =
      resolution.combat.status === 'victory' && gameState.combat.status !== 'victory'
        ? { ...prevMetrics, enemiesDefeated: prevMetrics.enemiesDefeated + 1 }
        : prevMetrics;

    const finalizeCombatDefeatIfNeeded = (candidateState: GameState): GameState => {
      if (!candidateState.combat || candidateState.combat.status !== 'defeat') {
        return candidateState;
      }
      const isOfflineFullBook = isRegisteredOfflineBookPassport(
        candidateState.questPassport,
      );
      const visitedCount = candidateState.history.length + 1;
      const isFinalBoss = isFinalBossEnemy(candidateState.combat.enemy, {
        visitedCount,
        actsPlan: candidateState.questPassport.actsPlan,
      });
      const isOfflineChronicleHero =
        isOfflineFullBook ||
        isOfflineChronicleBackstory(candidateState.questPassport);
      const necrologue = buildCombatDefeatNecrologue(
        candidateState.combat,
        candidateState.currentParagraph?.number ?? 1,
        {
          ...(isOfflineFullBook
            ? {
                illustrationUrl: resolveOutcomeEngraving(
                  'combat_defeat',
                  resolveOutcomeEngravingTheme(candidateState.questPassport),
                ).url,
              }
            : {}),
          visitedCount,
          isFinalBoss,
          isOfflineChronicleHero,
        },
      );
      return {
        ...candidateState,
        phase: 'gameover',
        currentParagraph: necrologue,
      };
    };

    const nextState = finalizeCombatDefeatIfNeeded({
      ...gameState,
      phase: resolution.combat.status === 'defeat' ? 'gameover' : gameState.phase,
      hero: resolution.hero,
      combat: resolution.combat,
      ...(clueVulnerabilityBonus > 0 && resolution.combat.status === 'victory'
        ? { usedClues: recordUsedClue(gameState.usedClues, weaknessClue) }
        : {}),
      diceLog: [heroLog, ...gameState.diceLog],
      adventureMetrics: nextMetrics,
      updatedAt: new Date().toISOString(),
    });

    persistGameState(nextState);

    if (
      nextState.combat?.status === 'defeat' &&
      nextState.currentParagraph &&
      !isRegisteredOfflineBookPassport(nextState.questPassport)
    ) {
      void triggerParagraphIllustration(
        nextState.currentParagraph,
        nextState.questPassport,
        false,
      );
    }
  };

  /**
   * Испытание Удачи в бою для усиления удара до 4 или снижения ранения до 1.
   */
  const handleTestLuckInCombat = () => {
    if (!gameState.combat) return;
    const resolution = applyLuckInCombat(
      gameState.hero,
      gameState.combat,
      Math.random,
      { inventory: gameState.inventory },
    );

    const luckLog = createDiceLogEntry({
      label: `Бой Р${resolution.roundResult.round}: Удача в бою`,
      dice: resolution.luckCheckResult?.roll ?? [],
      modifier: 0,
      total:
        resolution.luckCheckResult?.rollTotal ?? resolution.hero.luck.current,
      outcome: resolution.luckCheckResult
        ? `${resolution.roundResult.luckSuccess ? 'Успех' : 'Провал'} (${resolution.luckCheckResult.rollTotal} ≤ ${resolution.luckCheckResult.targetValue})`
        : resolution.roundResult.luckSuccess
          ? 'Удача в бою: УСПЕХ'
          : 'Удача в бою: ПРОВАЛ',
      entryType: resolution.luckCheckResult ? 'roll' : 'event',
    });

    const prevMetrics =
      gameState.adventureMetrics ?? createEmptyAdventureMetrics();
    const nextMetrics =
      resolution.combat.status === 'victory' && gameState.combat.status !== 'victory'
        ? { ...prevMetrics, enemiesDefeated: prevMetrics.enemiesDefeated + 1 }
        : prevMetrics;

    const isOfflineFullBook = isRegisteredOfflineBookPassport(
      gameState.questPassport,
    );
    const luckVisitedCount = gameState.history.length + 1;
    const luckIsFinalBoss = isFinalBossEnemy(resolution.combat.enemy, {
      visitedCount: luckVisitedCount,
      actsPlan: gameState.questPassport.actsPlan,
    });
    const luckIsOfflineChronicleHero =
      isOfflineFullBook || isOfflineChronicleBackstory(gameState.questPassport);
    const defeatedParagraph =
      resolution.combat.status === 'defeat'
        ? buildCombatDefeatNecrologue(
            resolution.combat,
            gameState.currentParagraph?.number ?? 1,
            {
              ...(isOfflineFullBook
                ? {
                    illustrationUrl: resolveOutcomeEngraving(
                      'combat_defeat',
                      resolveOutcomeEngravingTheme(gameState.questPassport),
                    ).url,
                  }
                : {}),
              visitedCount: luckVisitedCount,
              isFinalBoss: luckIsFinalBoss,
              isOfflineChronicleHero: luckIsOfflineChronicleHero,
            },
          )
        : gameState.currentParagraph;

    const luckWeaknessClue = gameState.combat.enemy.weaknessClue?.trim();
    const luckUsedWeakness =
      Boolean(luckWeaknessClue) &&
      hasClue(gameState.clues ?? [], luckWeaknessClue!) &&
      resolution.combat.status === 'victory';

    const nextState: GameState = {
      ...gameState,
      phase: resolution.combat.status === 'defeat' ? 'gameover' : gameState.phase,
      currentParagraph: defeatedParagraph,
      hero: resolution.hero,
      combat: resolution.combat,
      ...(luckUsedWeakness
        ? { usedClues: recordUsedClue(gameState.usedClues, luckWeaknessClue) }
        : {}),
      diceLog: [luckLog, ...gameState.diceLog],
      adventureMetrics: nextMetrics,
      updatedAt: new Date().toISOString(),
    };

    persistGameState(nextState);

    if (
      resolution.combat.status === 'defeat' &&
      defeatedParagraph &&
      !isOfflineFullBook
    ) {
      void triggerParagraphIllustration(
        defeatedParagraph,
        nextState.questPassport,
        false,
      );
    }
  };

  /**
   * Одноразовый переброс последнего раунда схватки для «Счастливчика» (T085).
   */
  const handleLuckyRerollCombat = () => {
    const rerolled = rerollLastCombatRound(gameState);
    if (!rerolled) return;

    const { state: stateAfterReroll, resolution } = rerolled;
    const weaknessClue = stateAfterReroll.combat?.enemy.weaknessClue?.trim();
    const clueVulnerabilityBonus =
      weaknessClue && hasClue(stateAfterReroll.clues ?? [], weaknessClue) ? 1 : 0;

    const rerollLog = createDiceLogEntry({
      label: `Переброс раунда Р${resolution.roundResult.round} (Счастливчик)`,
      dice: resolution.roundResult.heroRoll,
      modifier:
        resolution.roundResult.heroAttackStrength -
        (resolution.roundResult.heroRoll[0] + resolution.roundResult.heroRoll[1]),
      total: resolution.roundResult.heroAttackStrength,
      outcome: resolution.roundResult.summary,
    });

    const prevMetrics =
      stateAfterReroll.adventureMetrics ?? createEmptyAdventureMetrics();
    const nextMetrics =
      resolution.combat.status === 'victory'
        ? { ...prevMetrics, enemiesDefeated: prevMetrics.enemiesDefeated + 1 }
        : prevMetrics;

    const isOfflineFullBook = isRegisteredOfflineBookPassport(
      stateAfterReroll.questPassport,
    );
    const rerollVisitedCount = stateAfterReroll.history.length + 1;
    const rerollIsFinalBoss = isFinalBossEnemy(resolution.combat.enemy, {
      visitedCount: rerollVisitedCount,
      actsPlan: stateAfterReroll.questPassport.actsPlan,
    });
    const rerollIsOfflineChronicleHero =
      isOfflineFullBook ||
      isOfflineChronicleBackstory(stateAfterReroll.questPassport);
    const defeatedParagraph =
      resolution.combat.status === 'defeat'
        ? buildCombatDefeatNecrologue(
            resolution.combat,
            stateAfterReroll.currentParagraph?.number ?? 1,
            {
              ...(isOfflineFullBook
                ? {
                    illustrationUrl: resolveOutcomeEngraving(
                      'combat_defeat',
                      resolveOutcomeEngravingTheme(stateAfterReroll.questPassport),
                    ).url,
                  }
                : {}),
              visitedCount: rerollVisitedCount,
              isFinalBoss: rerollIsFinalBoss,
              isOfflineChronicleHero: rerollIsOfflineChronicleHero,
            },
          )
        : stateAfterReroll.currentParagraph;

    const nextState: GameState = {
      ...stateAfterReroll,
      currentParagraph: defeatedParagraph,
      ...(clueVulnerabilityBonus > 0 && resolution.combat.status === 'victory'
        ? { usedClues: recordUsedClue(stateAfterReroll.usedClues, weaknessClue) }
        : {}),
      diceLog: [rerollLog, ...gameState.diceLog],
      adventureMetrics: nextMetrics,
    };

    persistGameState(nextState);

    if (
      resolution.combat.status === 'defeat' &&
      defeatedParagraph &&
      !isOfflineFullBook
    ) {
      void triggerParagraphIllustration(
        defeatedParagraph,
        nextState.questPassport,
        false,
      );
    }
  };

  /**
   * Отступление из схватки (-2 Выносливости, T085).
   */
  const handleFleeCombat = () => {
    const nextState = attemptFleeCombat(gameState);
    if (nextState === gameState || !nextState.combat) return;

    const lastRound = nextState.combat.history[nextState.combat.history.length - 1];
    const fleeLog = createDiceLogEntry({
      label: `Бой Р${nextState.combat.round}: Отступление`,
      dice: [],
      modifier: 0,
      total: nextState.hero.stamina.current,
      outcome: lastRound?.summary ?? 'Герой отступил из схватки (−2 Выносливости)',
      entryType: 'event',
    });

    const isOfflineFullBook = isRegisteredOfflineBookPassport(
      nextState.questPassport,
    );
    const fleeVisitedCount = nextState.history.length + 1;
    const fleeIsFinalBoss = isFinalBossEnemy(nextState.combat.enemy, {
      visitedCount: fleeVisitedCount,
      actsPlan: nextState.questPassport.actsPlan,
    });
    const fleeIsOfflineChronicleHero =
      isOfflineFullBook || isOfflineChronicleBackstory(nextState.questPassport);
    const defeatedParagraph =
      nextState.combat.status === 'defeat'
        ? buildCombatDefeatNecrologue(
            nextState.combat,
            nextState.currentParagraph?.number ?? 1,
            {
              ...(isOfflineFullBook
                ? {
                    illustrationUrl: resolveOutcomeEngraving(
                      'combat_defeat',
                      resolveOutcomeEngravingTheme(nextState.questPassport),
                    ).url,
                  }
                : {}),
              visitedCount: fleeVisitedCount,
              isFinalBoss: fleeIsFinalBoss,
              isOfflineChronicleHero: fleeIsOfflineChronicleHero,
            },
          )
        : nextState.currentParagraph;

    const finalizedState: GameState = {
      ...nextState,
      currentParagraph: defeatedParagraph,
      diceLog: [fleeLog, ...gameState.diceLog],
    };

    persistGameState(finalizedState);

    if (
      nextState.combat.status === 'defeat' &&
      defeatedParagraph &&
      !isOfflineFullBook
    ) {
      void triggerParagraphIllustration(
        defeatedParagraph,
        finalizedState.questPassport,
        false,
      );
    }
  };

  /**
   * Применение одноразового боевого магического свитка в «Листе схватки» (Задача T054).
   */
  const handleUseCombatScroll = (scrollName: string) => {
    if (!gameState.combat) return;
    const nextState = applyCombatScrollRound(gameState, scrollName);
    if (nextState === gameState || !nextState.combat) {
      return;
    }

    const lastRound =
      nextState.combat.history[nextState.combat.history.length - 1];

    const scrollLog = createDiceLogEntry({
      label: `Бой Р${nextState.combat.round}: ${scrollName}`,
      dice: [],
      modifier: 0,
      total: lastRound?.enemyDamageTaken ?? 0,
      outcome: lastRound?.summary ?? `Применён «${scrollName}»`,
      entryType: 'event',
    });

    const prevMetrics =
      nextState.adventureMetrics ?? createEmptyAdventureMetrics();
    const nextMetrics =
      nextState.combat.status === 'victory'
        ? { ...prevMetrics, enemiesDefeated: prevMetrics.enemiesDefeated + 1 }
        : prevMetrics;

    const scrollWeaknessClue = nextState.combat.enemy.weaknessClue?.trim();
    const scrollUsedWeakness =
      Boolean(scrollWeaknessClue) &&
      hasClue(nextState.clues ?? [], scrollWeaknessClue!) &&
      nextState.combat.status === 'victory';

    persistGameState({
      ...nextState,
      ...(scrollUsedWeakness
        ? { usedClues: recordUsedClue(nextState.usedClues, scrollWeaknessClue) }
        : {}),
      diceLog: [scrollLog, ...nextState.diceLog],
      adventureMetrics: nextMetrics,
      updatedAt: new Date().toISOString(),
    });
  };

  /**
   * Переход к следующему параграфу после победы над противником в «Листе схватки».
   */
  const handleProceedAfterCombatVictory = async (targetParagraph: number) => {
    const enemyName = gameState.combat?.enemy.name ?? 'Противник';
    const defeatedFinalBoss =
      Boolean(gameState.finalBossDefeated) ||
      isFinalBossEnemy(gameState.combat?.enemy, {
        visitedCount: gameState.history.length + 1,
        actsPlan: gameState.questPassport.actsPlan,
      });
    const baseStateAfterVictory: GameState = {
      ...gameState,
      phase: 'reading',
      combat: null,
      lastCheckResult: null,
      paragraphsSinceLastCombat: 0,
      finalBossDefeated: defeatedFinalBoss,
    };

    const actionText = `Победа над противником «${enemyName}» и переход к § ${targetParagraph}`;

    const fullOfflineVictoryParagraph = resolveOfflineParagraphForState(
      targetParagraph,
      baseStateAfterVictory,
    );
    if (fullOfflineVictoryParagraph) {
      commitGeneratedParagraph(
        baseStateAfterVictory,
        fullOfflineVictoryParagraph,
        actionText,
      );
      return;
    }

    const hasConfiguredKey = await checkHasSelectedApiKey();
    if (!hasConfiguredKey) {
      const nextOfflineParagraph = getOfflineFallbackParagraph(
        targetParagraph,
        baseStateAfterVictory,
      );
      commitGeneratedParagraph(
        baseStateAfterVictory,
        nextOfflineParagraph,
        actionText,
      );
      return;
    }

    await executeParagraphRequest({
      baseState: baseStateAfterVictory,
      chosenActionText: actionText,
      targetParagraph,
      diceOutcome: `Враг «${enemyName}» повержен в честном поединке. Остаток Выносливости героя: ${gameState.hero.stamina.current}/${gameState.hero.stamina.max}.`,
    });
  };

  /**
   * Переход к следующему параграфу после тактического отступления из схватки.
   */
  const handleProceedAfterFlee = async (targetParagraph: number) => {
    const enemyName = gameState.combat?.enemy.name ?? 'Противник';
    const baseStateAfterFlee: GameState = {
      ...gameState,
      phase: 'reading',
      combat: null,
      lastCheckResult: null,
      paragraphsSinceLastCombat: 0,
    };

    const actionText = `Тактическое отступление от противника «${enemyName}» к § ${targetParagraph}`;

    const fullOfflineFleeParagraph = resolveOfflineParagraphForState(
      targetParagraph,
      baseStateAfterFlee,
    );
    if (fullOfflineFleeParagraph) {
      commitGeneratedParagraph(
        baseStateAfterFlee,
        fullOfflineFleeParagraph,
        actionText,
      );
      return;
    }

    const hasConfiguredKey = await checkHasSelectedApiKey();
    if (!hasConfiguredKey) {
      const nextOfflineParagraph = getOfflineFallbackParagraph(
        targetParagraph,
        baseStateAfterFlee,
      );
      commitGeneratedParagraph(
        baseStateAfterFlee,
        nextOfflineParagraph,
        actionText,
      );
      return;
    }

    await executeParagraphRequest({
      baseState: baseStateAfterFlee,
      chosenActionText: actionText,
      targetParagraph,
      diceOutcome: `Герой разорвал дистанцию и отступил от «${enemyName}» (−2 Выносливости). Остаток Выносливости: ${gameState.hero.stamina.current}/${gameState.hero.stamina.max}.`,
    });
  };

  /**
   * Приём провизии (+4 Выносливости вне боя).
   */
  const handleConsumeProvision = () => {
    const nextState = consumeProvision(gameState);
    if (nextState !== gameState) {
      persistGameState(nextState);
    }
  };

  /**
   * Применение расходуемого предмета (зелье, эликсир, бальзам, противоядие).
   */
  const handleUseConsumableItem = (itemName: string) => {
    const nextState = consumeInventoryItem(gameState, itemName);
    if (nextState !== gameState) {
      persistGameState(nextState);
    }
  };

  /**
   * Повторный запрос при сбое («Перепечатать страницу»).
   */
  const handleRetryGeneration = async () => {
    if (lastFailedRequest) {
      await executeParagraphRequest(lastFailedRequest);
    }
  };

  /**
   * Вызов выбора ключа Gemini.
   */
  const handleChangeApiKey = async () => {
    if (isAIStudioEnvironment()) {
      await requestPlatformApiKeySelection();
      setHasApiKey(true);
      setRequiresKeyReselection(false);
      return;
    }
    const currentPhase = gameState.phase;
    if (currentPhase !== 'title') {
      setGameState((prev) => ({ ...prev, phase: 'title' }));
    }
  };

  /**
   * Управление 3 слотами закладок, автозакладкой и импортом .json.
   */
  const handleSaveBookmarkSlot = (
    slotIndex: BookmarkSlotIndex,
    title: string,
    sourceState: GameState = gameState,
  ) => {
    const updatedSlots = saveBookmarkSlot(slotIndex, title, sourceState);
    setBookmarks(updatedSlots);
  };

  const handleUpdateBookmarkTitle = (
    slotIndex: BookmarkSlotIndex,
    title: string,
  ) => {
    const updatedSlots = updateBookmarkSlotTitle(slotIndex, title);
    setBookmarks(updatedSlots);
  };

  const handleLoadBookmarkSlot = (slotIndex: BookmarkSlotIndex) => {
    const loadedState = loadBookmarkSlot(slotIndex);
    if (loadedState) {
      const restored: GameState = {
        ...loadedState,
        phase: loadedState.phase === 'title' ? 'reading' : loadedState.phase,
      };
      persistGameState(restored);
      setGenerationError(null);
      setPendingStatCheck(null);
    }
  };

  const handleDeleteBookmarkSlot = (slotIndex: BookmarkSlotIndex) => {
    const updatedSlots = deleteBookmarkSlot(slotIndex);
    setBookmarks(updatedSlots);
  };

  const handleClearAutosave = () => {
    clearAutosave();
    setSavedAutosave(null);
    if (gameState.phase === 'title') {
      setGameState(createInitialGameState());
    }
  };

  const handleImportState = (importedState: GameState) => {
    const restored: GameState = {
      ...importedState,
      phase:
        importedState.phase === 'title' && importedState.currentParagraph
          ? 'reading'
          : importedState.phase,
    };
    persistGameState(restored);
    setGenerationError(null);
    setPendingStatCheck(null);
    setIsBookmarksOpen(false);
  };

  const isOnTitlePage =
    gameState.phase === 'title' || !gameState.currentParagraph;
  const filledBookmarksCount = bookmarks.filter(Boolean).length;

  const activeOfflineBook = isRegisteredOfflineBookPassport(gameState.questPassport)
    ? getOfflineBookById(gameState.questPassport.offlineBookId ?? gameState.questPassport.id)
    : undefined;
  const totalWorldAnchors = activeOfflineBook
    ? countBookUniqueWorldAnchors(activeOfflineBook)
    : undefined;
  const isBookCompleted = Boolean(
    gameState.currentParagraph?.isEnding ||
      gameState.phase === 'gameover' ||
      gameState.hero.stamina.current <= 0,
  );

  return (
    <>
      {isOnTitlePage ? (
        <TitlePage
          savedGame={savedAutosave}
          bookmarksCount={filledBookmarksCount}
          bookmarkPresence={[
            Boolean(bookmarks[0]),
            Boolean(bookmarks[1]),
            Boolean(bookmarks[2]),
          ]}
          isGeneratingFirstPage={isLoadingParagraph}
          generationError={generationError}
          requiresKeyReselection={requiresKeyReselection}
          onApiKeyStatusChange={(connected) => {
            setHasApiKey(connected);
            if (connected) {
              setRequiresKeyReselection(false);
              setGenerationError(null);
            }
          }}
          onStartNewGame={handleStartNewGame}
          onContinueSavedGame={handleContinueSavedGame}
          onClearAutosave={handleClearAutosave}
          onRetryFirstPage={lastFailedRequest ? handleRetryGeneration : undefined}
          onUseOfflineFallbackFirstPage={handleUseOfflineFallbackParagraph}
          onOpenBookmarks={() => setIsBookmarksOpen(true)}
        />
      ) : (
        <BookSpread
          gameState={gameState}
          totalWorldAnchors={totalWorldAnchors}
          bookmarksCount={filledBookmarksCount}
          isLoadingNextParagraph={isLoadingParagraph}
          isGeneratingIllustration={isGeneratingIllustration}
          generationError={generationError}
          requiresKeyReselection={requiresKeyReselection}
          pendingStatCheck={pendingStatCheck}
          hasApiKey={hasApiKey}
          fontSizePx={fontSizePx}
          hasOpenExternalModal={isBookmarksOpen || isChronicleOpen}
          onCycleFontSize={handleCycleFontSize}
          onStepFontSize={handleStepFontSize}
          onSelectChoice={handleSelectChoice}
          onConfirmPendingStatCheck={handleConfirmPendingStatCheck}
          onLuckyRerollCheck={handleLuckyRerollCheck}
          onStartCombat={handleStartCombat}
          onResolveCombatRound={handleResolveCombatRound}
          onTestLuckInCombat={handleTestLuckInCombat}
          onUseCombatScroll={handleUseCombatScroll}
          onFleeCombat={handleFleeCombat}
          onProceedAfterFlee={handleProceedAfterFlee}
          onLuckyRerollCombat={handleLuckyRerollCombat}
          onProceedAfterCombatVictory={handleProceedAfterCombatVictory}
          onConsumeProvision={handleConsumeProvision}
          onUseConsumableItem={handleUseConsumableItem}
          onRetryGeneration={handleRetryGeneration}
          onUseOfflineFallbackParagraph={handleUseOfflineFallbackParagraph}
          onOpenBookmarks={() => setIsBookmarksOpen(true)}
          onOpenChronicle={() => setIsChronicleOpen(true)}
          onChangeApiKey={handleChangeApiKey}
          onReturnToTitle={() => {
            setSavedAutosave(loadAutosave());
            setGameState((prev) => ({ ...prev, phase: 'title' }));
            setGenerationError(null);
            setPendingStatCheck(null);
          }}
        />
      )}

      <BookmarksModal
        isOpen={isBookmarksOpen}
        openedFrom={isOnTitlePage ? 'title' : 'reading'}
        currentState={gameState}
        autosaveState={savedAutosave}
        bookmarks={bookmarks}
        onClose={() => setIsBookmarksOpen(false)}
        onSaveSlot={handleSaveBookmarkSlot}
        onUpdateSlotTitle={handleUpdateBookmarkTitle}
        onLoadSlot={handleLoadBookmarkSlot}
        onDeleteSlot={handleDeleteBookmarkSlot}
        onContinueAutosave={handleContinueSavedGame}
        onClearAutosave={handleClearAutosave}
        onImportState={handleImportState}
      />

      <ChronicleModal
        isOpen={isChronicleOpen}
        onClose={() => setIsChronicleOpen(false)}
        bookTitle={deriveBookTitleFromTheme(gameState.questPassport.title)}
        currentParagraphNumber={gameState.currentParagraph?.number ?? 1}
        chronicleMemory={gameState.chronicleMemory}
        clues={gameState.clues}
        history={gameState.history}
        adventureMetrics={gameState.adventureMetrics}
        totalWorldAnchors={totalWorldAnchors}
        isCompleted={isBookCompleted}
      />
    </>
  );
}
