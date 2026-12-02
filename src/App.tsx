/**
 * Корневой компонент интерактивной «Книги-Игры» (Задачи T019, T033).
 * Связывает Титульный лист, Книжный разворот, Лист приключенца, Лист схватки,
 * систему закладок localStorage, процедурный звук Web Audio API,
 * генератор параграфов и генератор иллюстраций Gemini API.
 */

import { useEffect, useRef, useState } from 'react';
import { BookmarksModal } from './components/BookmarksModal';
import { BookSpread } from './components/BookSpread';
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
  generateNextParagraph,
  StoryGeneratorError,
} from './services/storyGenerator';
import type {
  BookmarkSlot,
  BookmarkSlotIndex,
  DiceLogEntry,
  GameState,
  HeroStats,
  InventoryItem,
  ParagraphChoice,
  QuestPassport,
  StoryParagraph,
} from './types/game';
import {
  applyCombatScrollRound,
  applyLuckInCombat,
  applyParagraphEffects,
  consumeProvision,
  createInitialGameState,
  deleteBookmarkSlot,
  evaluateParagraphIllustrationSchedule,
  initCombatState,
  loadAutosave,
  loadBookmarks,
  loadBookmarkSlot,
  pickNextBuiltinEngraving,
  resolveCombatRound,
  resolveStoryAct,
  rollNextIllustrationInterval,
  saveAutosave,
  saveBookmarkSlot,
  testLuck,
  testSkill,
  updateParagraphsSinceLastCombat,
} from './utils/gameEngine';
import {
  type EinkFontSize,
  loadEinkFontSize,
  pushEinkModalHistoryState,
  registerEinkHardwareKeys,
  saveEinkFontSize,
  stepEinkFontSize,
} from './utils/einkHardwareKeys';
import { getOfflineFallbackParagraph } from './utils/offlineChapters';

interface RetryTurnRequest {
  readonly baseState: GameState;
  readonly chosenActionText: string;
  readonly targetParagraph: number;
  readonly diceOutcome?: string;
}

function createDiceLogEntry(params: {
  label: string;
  dice: readonly [number, number] | readonly [number];
  modifier?: number;
  total: number;
  outcome?: string;
}): DiceLogEntry {
  return {
    id: `roll-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    label: params.label,
    dice: params.dice,
    modifier: params.modifier ?? 0,
    total: params.total,
    outcome: params.outcome,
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
  const [isAdventurerSheetOpen, setIsAdventurerSheetOpen] =
    useState<boolean>(false);
  const [inspectedQuest, setInspectedQuest] = useState<QuestPassport | null>(
    null,
  );
  const [fontSizePx, setFontSizePx] = useState<EinkFontSize>(() =>
    loadEinkFontSize(),
  );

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

  const latestGameStateRef = useRef<GameState>(gameState);
  useEffect(() => {
    latestGameStateRef.current = gameState;
  }, [gameState]);

  const scrollToTopInstant = () => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    if (typeof document !== 'undefined') {
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
      document
        .querySelectorAll<HTMLElement>('[data-eink-scroll-container="true"]')
        .forEach((el) => {
          el.scrollTop = 0;
        });
    }
  };

  useEffect(() => {
    scrollToTopInstant();
  }, [
    gameState.phase,
    gameState.currentParagraph?.number,
    gameState.history.length,
    Boolean(gameState.combat),
  ]);

  const modalStateRef = useRef({
    isBookmarksOpen,
    isAdventurerSheetOpen,
    hasInspectedQuest: Boolean(inspectedQuest),
  });
  useEffect(() => {
    modalStateRef.current = {
      isBookmarksOpen,
      isAdventurerSheetOpen,
      hasInspectedQuest: Boolean(inspectedQuest),
    };
  }, [isBookmarksOpen, isAdventurerSheetOpen, inspectedQuest]);

  // Глобальный контроллер 3 физических кнопок ONYX BOOX Darwin X (Задачи T080, T083)
  useEffect(() => {
    return registerEinkHardwareKeys({
      isAnyModalOpen: () =>
        modalStateRef.current.isBookmarksOpen ||
        modalStateRef.current.isAdventurerSheetOpen ||
        modalStateRef.current.hasInspectedQuest,
      onCloseTopModal: () => {
        if (modalStateRef.current.isBookmarksOpen) {
          setIsBookmarksOpen(false);
          return;
        }
        if (modalStateRef.current.isAdventurerSheetOpen) {
          setIsAdventurerSheetOpen(false);
          return;
        }
        if (modalStateRef.current.hasInspectedQuest) {
          setInspectedQuest(null);
        }
      },
    });
  }, []);

  const handleOpenBookmarks = () => {
    pushEinkModalHistoryState('bookmarks');
    setIsBookmarksOpen(true);
  };

  const handleOpenAdventurerSheet = () => {
    pushEinkModalHistoryState('adventurer-sheet');
    setIsAdventurerSheetOpen(true);
  };

  const handleInspectQuestChange = (quest: QuestPassport | null) => {
    if (quest) {
      pushEinkModalHistoryState('book-in-hands');
    }
    setInspectedQuest(quest);
  };

  const handleChangeFontSize = (nextSize: EinkFontSize) => {
    const saved = saveEinkFontSize(nextSize);
    setFontSizePx(saved);
  };

  const handleCycleFontSize = () => {
    const nextSize = stepEinkFontSize(fontSizePx, 'cycle');
    handleChangeFontSize(nextSize);
  };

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
    if (!forceRefresh && targetParagraph.illustrationUrl) {
      return;
    }

    setIsGeneratingIllustration(true);
    try {
      const readyKey = await checkHasSelectedApiKey();
      const aiIllustrationUrl = readyKey
        ? await generateParagraphIllustration(targetParagraph, questPassport, {
            forceRefresh,
          })
        : null;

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
      setIsGeneratingIllustration(false);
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
            summary: previousParagraph.content[0]?.slice(0, 140) ?? '',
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
      currentStepsRemaining: baseState.stepsUntilNextIllustration,
      previousAct,
      nextAct,
      previousVisitedCount,
      nextVisitedCount,
    });

    const paragraphForCommit: StoryParagraph =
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
      updatedAt: new Date().toISOString(),
    };

    const stateAfterEffects = applyParagraphEffects(
      stateWithParagraph,
      paragraphForCommit.effects,
    );

    persistGameState(stateAfterEffects);
    setGenerationError(null);
    setRequiresKeyReselection(false);
    setLastFailedRequest(null);
    setPendingStatCheck(null);

    if (schedule.shouldGenerate) {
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

  /**
   * Открывает резервный типографский оттиск страницы, если ключ Gemini не подключён или сеть недоступна.
   */
  const handleUseOfflineFallbackParagraph = () => {
    const targetReq = lastFailedRequest ?? {
      baseState: gameState,
      chosenActionText: 'Открыть первую страницу',
      targetParagraph: 1,
    };
    const fallbackParagraph = getOfflineFallbackParagraph(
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
  }) => {
    const initialLog: DiceLogEntry = createDiceLogEntry({
      label: 'Создание персонажа',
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
      currentParagraph: null,
      history: [],
      combat: null,
      diceLog: [initialLog],
      lastCheckResult: null,
      stepsUntilNextIllustration: rollNextIllustrationInterval(),
      currentAct: 1,
      paragraphsSinceLastCombat: 0,
      usedEngravingIds: [],
      updatedAt: new Date().toISOString(),
    };

    setGameState(freshState);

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

    await executeParagraphRequest({
      baseState: freshState,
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
    if (choice.type === 'combat' && gameState.currentParagraph?.enemy) {
      handleStartCombat();
      return;
    }

    // Проверка Удачи перед переходом
    if (choice.type === 'luck_check') {
      const outcome = testLuck(gameState.hero);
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

      const updatedState: GameState = {
        ...gameState,
        hero: outcome.hero,
        diceLog: [logEntry, ...gameState.diceLog],
        lastCheckResult: outcome.result,
        paragraphsSinceLastCombat: 0,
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
      const outcome = testSkill(gameState.hero);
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

      const updatedState: GameState = {
        ...gameState,
        hero: outcome.hero,
        diceLog: [logEntry, ...gameState.diceLog],
        lastCheckResult: outcome.result,
        paragraphsSinceLastCombat: 0,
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

    // Обычный или предметный переход
    const nextBaseState: GameState = {
      ...gameState,
      lastCheckResult: null,
    };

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
   * Подтверждение перехода после броска на Удачу или Мастерство.
   */
  const handleConfirmPendingStatCheck = async () => {
    if (!pendingStatCheck) return;
    const { choice, checkResult, destinationParagraph } = pendingStatCheck;
    setPendingStatCheck(null);

    const hasConfiguredKey = await checkHasSelectedApiKey();
    if (!hasConfiguredKey) {
      const nextOfflineParagraph = getOfflineFallbackParagraph(
        destinationParagraph,
        gameState,
      );
      commitGeneratedParagraph(gameState, nextOfflineParagraph, choice.text);
      return;
    }

    await executeParagraphRequest({
      baseState: gameState,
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
   * Проведение одного раунда боя в «Листе схватки».
   */
  const handleResolveCombatRound = () => {
    if (!gameState.combat) return;
    const resolution = resolveCombatRound(gameState.hero, gameState.combat);

    const heroLog = createDiceLogEntry({
      label: `Бой Р${resolution.roundResult.round}: Ваш удар`,
      dice: resolution.roundResult.heroRoll,
      modifier: gameState.hero.skill.current,
      total: resolution.roundResult.heroAttackStrength,
      outcome: resolution.roundResult.summary,
    });

    persistGameState({
      ...gameState,
      hero: resolution.hero,
      combat: resolution.combat,
      diceLog: [heroLog, ...gameState.diceLog],
      updatedAt: new Date().toISOString(),
    });
  };

  /**
   * Испытание Удачи в бою для усиления удара до 4 или снижения ранения до 1.
   */
  const handleTestLuckInCombat = () => {
    if (!gameState.combat) return;
    const resolution = applyLuckInCombat(gameState.hero, gameState.combat);

    const luckLog = createDiceLogEntry({
      label: `Бой Р${resolution.roundResult.round}: Удача в бою`,
      dice: [1, 1],
      modifier: 0,
      total: resolution.hero.luck.current,
      outcome: resolution.roundResult.luckSuccess
        ? 'Удача в бою: УСПЕХ'
        : 'Удача в бою: ПРОВАЛ',
    });

    persistGameState({
      ...gameState,
      hero: resolution.hero,
      combat: resolution.combat,
      diceLog: [luckLog, ...gameState.diceLog],
      updatedAt: new Date().toISOString(),
    });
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
      dice: [6, 6],
      modifier: 0,
      total: lastRound?.enemyDamageTaken ?? 0,
      outcome: lastRound?.summary ?? `Применён «${scrollName}»`,
    });

    persistGameState({
      ...nextState,
      diceLog: [scrollLog, ...nextState.diceLog],
      updatedAt: new Date().toISOString(),
    });
  };

  /**
   * Переход к следующему параграфу после победы над противником в «Листе схватки».
   */
  const handleProceedAfterCombatVictory = async (targetParagraph: number) => {
    const enemyName = gameState.combat?.enemy.name ?? 'Противник';
    const baseStateAfterVictory: GameState = {
      ...gameState,
      phase: 'reading',
      combat: null,
      lastCheckResult: null,
      paragraphsSinceLastCombat: 0,
    };

    const actionText = `Победа над противником «${enemyName}» и переход к § ${targetParagraph}`;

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
   * Приём провизии (+4 Выносливости вне боя).
   */
  const handleConsumeProvision = () => {
    const nextState = consumeProvision(gameState);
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
   * Управление 3 слотами закладок и импортом .json.
   */
  const handleSaveBookmarkSlot = (
    slotIndex: BookmarkSlotIndex,
    title: string,
  ) => {
    const updatedSlots = saveBookmarkSlot(slotIndex, title, gameState);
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

  return (
    <>
      {isOnTitlePage ? (
        <TitlePage
          savedGame={savedAutosave}
          isGeneratingFirstPage={isLoadingParagraph}
          generationError={generationError}
          requiresKeyReselection={requiresKeyReselection}
          inspectedQuest={inspectedQuest}
          onInspectQuestChange={handleInspectQuestChange}
          onApiKeyStatusChange={(connected) => {
            setHasApiKey(connected);
            if (connected) {
              setRequiresKeyReselection(false);
              setGenerationError(null);
            }
          }}
          onStartNewGame={handleStartNewGame}
          onContinueSavedGame={handleContinueSavedGame}
          onRetryFirstPage={lastFailedRequest ? handleRetryGeneration : undefined}
          onUseOfflineFallbackFirstPage={handleUseOfflineFallbackParagraph}
          onOpenBookmarks={handleOpenBookmarks}
        />
      ) : (
        <BookSpread
          gameState={gameState}
          isLoadingNextParagraph={isLoadingParagraph}
          isGeneratingIllustration={isGeneratingIllustration}
          generationError={generationError}
          requiresKeyReselection={requiresKeyReselection}
          pendingStatCheck={pendingStatCheck}
          hasApiKey={hasApiKey}
          fontSizePx={fontSizePx}
          isAdventurerSheetOpen={isAdventurerSheetOpen}
          onOpenAdventurerSheet={handleOpenAdventurerSheet}
          onCloseAdventurerSheet={() => setIsAdventurerSheetOpen(false)}
          onCycleFontSize={handleCycleFontSize}
          onChangeFontSize={handleChangeFontSize}
          onSelectChoice={handleSelectChoice}
          onConfirmPendingStatCheck={handleConfirmPendingStatCheck}
          onStartCombat={handleStartCombat}
          onResolveCombatRound={handleResolveCombatRound}
          onTestLuckInCombat={handleTestLuckInCombat}
          onUseCombatScroll={handleUseCombatScroll}
          onProceedAfterCombatVictory={handleProceedAfterCombatVictory}
          onConsumeProvision={handleConsumeProvision}
          onRetryGeneration={handleRetryGeneration}
          onUseOfflineFallbackParagraph={handleUseOfflineFallbackParagraph}
          onOpenBookmarks={handleOpenBookmarks}
          onChangeApiKey={handleChangeApiKey}
          onReturnToTitle={() => {
            setIsAdventurerSheetOpen(false);
            setSavedAutosave(loadAutosave());
            setGameState((prev) => ({ ...prev, phase: 'title' }));
            setGenerationError(null);
            setPendingStatCheck(null);
          }}
        />
      )}

      <BookmarksModal
        isOpen={isBookmarksOpen}
        currentState={gameState}
        canSaveCurrentGame={Boolean(gameState.currentParagraph)}
        bookmarks={bookmarks}
        onClose={() => setIsBookmarksOpen(false)}
        onSaveSlot={handleSaveBookmarkSlot}
        onLoadSlot={handleLoadBookmarkSlot}
        onDeleteSlot={handleDeleteBookmarkSlot}
        onImportState={handleImportState}
      />
    </>
  );
}
