import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  Enemy,
  GameState,
  HeroStats,
  KeyValueStorage,
  ParagraphChoice,
  StoryParagraph,
} from '../types/game';
import {
  applyChoiceGoldConsumption,
  applyChoiceItemConsumption,
  applyLuckInCombat,
  applyParagraphEffects,
  buildDefaultBookmarkNote,
  canSelectChoice,
  classifyEquipmentSlotItem,
  clearAutosave,
  computeEquipmentBonuses,
  consumeInventoryItem,
  consumeProvision,
  canUseConsumableItem,
  countBookUniqueWorldAnchors,
  createDefaultEquippedGear,
  createInitialGameState,
  deleteBookmarkSlot,
  exportSaveToJson,
  formatDiarySummary,
  getGameStateStatusBadge,
  getVisibleParagraphChoices,
  hasUnsavedReadingProgress,
  initCombatState,
  isChoiceVisible,
  isStateMatchingBookmark,
  loadAutosave,
  loadBookmarks,
  loadBookmarkSlot,
  normalizeDiarySummaryForDisplay,
  normalizeLoadedGameState,
  parseImportedSaveJson,
  pickRandomHeroOrigin,
  resolveCombatRound,
  roll2d6,
  rollDie,
  rollInitialHeroStats,
  saveAutosave,
  saveBookmarkSlot,
  STARTER_GOLD,
  STARTER_PROVISIONS,
  testLuck,
  testSkill,
  updateBookmarkSlotTitle,
  RANDOM_QUEST_PREMISES,
  pickRandomQuestPremise,
  stripInlineImagesFromState,
  DEFAULT_QUEST_PRESETS,
  decomposeModifierToFixedDice,
} from './gameEngine';
import {
  isSoundEnabled,
  setSoundEnabled,
  toggleSoundEnabled,
  playPageFlipSound,
  playDiceRollSound,
} from './soundEffects';
import { getOfflineFallbackParagraph } from './offlineChapters';

/**
 * Создаёт детерминированный генератор псевдослучайных чисел из очереди значений кубиков (1..6).
 */
function createDiceQueueRng(diceValues: readonly number[]): () => number {
  let index = 0;
  return () => {
    const die = diceValues[index % diceValues.length];
    index += 1;
    // Преобразуем значение грани 1..6 в число [0, 1), дающее ровно эту грань в Math.floor(rng() * 6) + 1
    return (die - 0.5) / 6;
  };
}

function createMemoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, val) => {
      map.set(key, val);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('T002 & T027: rollDie, roll2d6 и decomposeModifierToFixedDice возвращают корректные грани так, что сумма кубиков совпадает с итогом', () => {
  const rng = createDiceQueueRng([1, 6, 3, 4]);
  assert.equal(rollDie(rng), 1);
  assert.equal(rollDie(rng), 6);

  const pair = roll2d6(rng);
  assert.deepEqual(pair.dice, [3, 4]);
  assert.equal(pair.total, 7);

  assert.deepEqual(decomposeModifierToFixedDice(0), []);
  assert.deepEqual(decomposeModifierToFixedDice(6), [6]);
  assert.deepEqual(decomposeModifierToFixedDice(12), [6, 6]);
  assert.deepEqual(decomposeModifierToFixedDice(10), [6, 4]);
});

test('T002: rollInitialHeroStats рассчитывает Мастерство (1d6+6), Выносливость (2d6+12), Удачу (1d6+6) и стартовый инвентарь', () => {
  // Очередь кубиков: Мастерство=4 (->10), Выносливость=5+6=11 (->23), Удача=3 (->9)
  const rng = createDiceQueueRng([4, 5, 6, 3]);
  const initial = rollInitialHeroStats(rng);

  assert.equal(initial.hero.skill.current, 10);
  assert.equal(initial.hero.skill.max, 10);
  assert.equal(initial.hero.stamina.current, 23);
  assert.equal(initial.hero.stamina.max, 23);
  assert.equal(initial.hero.luck.current, 9);
  assert.equal(initial.hero.luck.max, 9);
  assert.equal(initial.hero.gold, STARTER_GOLD);
  assert.equal(initial.hero.provisions, STARTER_PROVISIONS);

  assert.deepEqual(initial.inventory, []);
  assert.deepEqual(initial.equippedGear, {
    weapon: 'Меч',
    armor: 'Кожаный доспех',
    shield: null,
    hasBackpack: true,
    hasFlask: true,
  });
});

test('T003: testLuck проверяет 2d6 <= текущей Удачи и всегда уменьшает текущую Удачу на 1', () => {
  const rng = createDiceQueueRng([4, 5, 6, 1]); // стартовая Удача = 1 + 6 = 7
  const { hero } = rollInitialHeroStats(rng);
  assert.equal(hero.luck.current, 7);

  // Бросок 2d6: 3 + 4 = 7 <= 7 (Успех), Удача становится 6
  const successCheck = testLuck(hero, createDiceQueueRng([3, 4]));
  assert.equal(successCheck.result.success, true);
  assert.equal(successCheck.result.rollTotal, 7);
  assert.equal(successCheck.hero.luck.current, 6);
  assert.equal(successCheck.hero.luck.max, 7);

  // Следующий бросок 2d6: 4 + 3 = 7 > 6 (Провал), Удача становится 5
  const failCheck = testLuck(successCheck.hero, createDiceQueueRng([4, 3]));
  assert.equal(failCheck.result.success, false);
  assert.equal(failCheck.result.rollTotal, 7);
  assert.equal(failCheck.hero.luck.current, 5);
});

test('T003: testSkill проверяет 2d6 <= текущего Мастерства без снижения характеристики', () => {
  const { hero } = rollInitialHeroStats(createDiceQueueRng([3, 4, 4, 3])); // Мастерство = 9
  assert.equal(hero.skill.current, 9);

  const checkPass = testSkill(hero, createDiceQueueRng([4, 5])); // 9 <= 9
  assert.equal(checkPass.result.success, true);
  assert.equal(checkPass.hero.skill.current, 9);

  const checkFail = testSkill(hero, createDiceQueueRng([5, 5])); // 10 > 9
  assert.equal(checkFail.result.success, false);
  assert.equal(checkFail.hero.skill.current, 9);
});

test('T004: resolveCombatRound рассчитывает раунд боя (hero_hit, enemy_hit, draw) и applyLuckInCombat усиливает/смягчает урон', () => {
  // Герой: Мастерство = 10, Выносливость = 20, Удача = 9
  const { hero } = rollInitialHeroStats(createDiceQueueRng([4, 4, 4, 3]));
  const enemy: Enemy = {
    id: 'orc-guard',
    name: 'Орк-стражник',
    skill: 8,
    stamina: 6,
    maxStamina: 6,
  };

  const combat0 = initCombatState(enemy, 42);

  // Раунд 1: Герой выбрасывает 4+4=8 (+10 = 18), Враг выбрасывает 3+3=6 (+8 = 14) -> hero_hit (враг теряет 2 Выносливости: 6 -> 4)
  const r1 = resolveCombatRound(hero, combat0, createDiceQueueRng([4, 4, 3, 3]));
  assert.equal(r1.roundResult.outcome, 'hero_hit');
  assert.equal(r1.combat.enemy.stamina, 4);
  assert.equal(r1.hero.stamina.current, 20);
  assert.equal(r1.combat.canTestLuckThisRound, true);

  // Герой испытывает Удачу при своём попадании: бросок 2+3=5 <= 9 (Успех!) -> урон врагу возрастает с 2 до 4 (Выносливость врага: 4 -> 2)
  const r1Luck = applyLuckInCombat(r1.hero, r1.combat, createDiceQueueRng([2, 3]));
  assert.equal(r1Luck.roundResult.luckTested, true);
  assert.equal(r1Luck.roundResult.luckSuccess, true);
  assert.equal(r1Luck.roundResult.enemyDamageTaken, 4);
  assert.equal(r1Luck.combat.enemy.stamina, 2);
  assert.equal(r1Luck.hero.luck.current, 8);
  assert.equal(r1Luck.combat.canTestLuckThisRound, false);

  // Раунд 2: Герой выбрасывает 1+1=2 (+10 = 12), Враг выбрасывает 4+4=8 (+8 = 16) -> enemy_hit (герой теряет 2 Выносливости: 20 -> 18)
  const r2 = resolveCombatRound(r1Luck.hero, r1Luck.combat, createDiceQueueRng([1, 1, 4, 4]));
  assert.equal(r2.roundResult.outcome, 'enemy_hit');
  assert.equal(r2.hero.stamina.current, 18);

  // Герой испытывает Удачу для смягчения ранения: бросок 2+2=4 <= 8 (Успех!) -> урон снижается с 2 до 1 (Выносливость героя: 18 -> 19)
  const r2Luck = applyLuckInCombat(r2.hero, r2.combat, createDiceQueueRng([2, 2]));
  assert.equal(r2Luck.roundResult.heroDamageTaken, 1);
  assert.equal(r2Luck.hero.stamina.current, 19);
  assert.equal(r2Luck.hero.luck.current, 7);

  // Раунд 3: Герой добивает врага: 5+5=10 (+10 = 20) против 2+2=4 (+8 = 12) -> враг теряет 2 Выносливости (2 -> 0), статус боя = 'victory'
  const r3 = resolveCombatRound(r2Luck.hero, r2Luck.combat, createDiceQueueRng([5, 5, 2, 2]));
  assert.equal(r3.combat.enemy.stamina, 0);
  assert.equal(r3.combat.status, 'victory');
  assert.equal(r3.combat.canTestLuckThisRound, false);
});

test('T004: провал проверки Удачи в бою снижает урон героя до 1 или увеличивает урон врага до 3', () => {
  // Герой с Удачей = 7 (1 + 6)
  const { hero } = rollInitialHeroStats(createDiceQueueRng([4, 4, 4, 1]));
  const enemy: Enemy = {
    id: 'goblin',
    name: 'Гоблин',
    skill: 8,
    stamina: 8,
    maxStamina: 8,
  };
  const combat0 = initCombatState(enemy, 15);

  // Герой попадает, но проваливает Удачу (бросок 6+6=12 > 7) -> враг получает лишь 1 урон (8 -> 7)
  const r1 = resolveCombatRound(hero, combat0, createDiceQueueRng([5, 5, 2, 2]));
  const r1BadLuck = applyLuckInCombat(r1.hero, r1.combat, createDiceQueueRng([6, 6]));
  assert.equal(r1BadLuck.roundResult.enemyDamageTaken, 1);
  assert.equal(r1BadLuck.combat.enemy.stamina, 7);

  // Враг попадает, и герой проваливает Удачу (бросок 6+6=12 > 6) -> герой получает 3 урона (20 -> 17)
  const r2 = resolveCombatRound(r1BadLuck.hero, r1BadLuck.combat, createDiceQueueRng([1, 1, 5, 5]));
  const r2BadLuck = applyLuckInCombat(r2.hero, r2.combat, createDiceQueueRng([6, 6]));
  assert.equal(r2BadLuck.roundResult.heroDamageTaken, 3);
  assert.equal(r2BadLuck.hero.stamina.current, 17);
});

test('T005: consumeProvision восстанавливает +4 Выносливости вне боя (с потолком max) и блокируется в бою', () => {
  const baseState = createInitialGameState(undefined, createDiceQueueRng([4, 4, 4, 3])); // max stamina = 20
  const woundedState = applyParagraphEffects(
    { ...baseState, phase: 'reading' },
    { staminaDelta: -6 }, // current stamina = 14
  );
  assert.equal(woundedState.hero.stamina.current, 14);
  assert.equal(woundedState.hero.provisions, 3);

  // Приём 1 провизии: 14 -> 18, провизия: 3 -> 2
  const healed1 = consumeProvision(woundedState);
  assert.equal(healed1.hero.stamina.current, 18);
  assert.equal(healed1.hero.provisions, 2);

  // Приём 2 провизии: 18 -> 20 (ограничено максимумом 20), провизия: 2 -> 1
  const healed2 = consumeProvision(healed1);
  assert.equal(healed2.hero.stamina.current, 20);
  assert.equal(healed2.hero.provisions, 1);

  // При полной Выносливости провизия не тратится
  const unchanged = consumeProvision(healed2);
  assert.equal(unchanged.hero.provisions, 1);

  // Во время боя провизия недоступна
  const inCombatState = { ...woundedState, phase: 'combat' as const };
  const blockedInCombat = consumeProvision(inCombatState);
  assert.equal(blockedInCombat.hero.stamina.current, 14);
  assert.equal(blockedInCombat.hero.provisions, 3);
});

test('T005: applyParagraphEffects и canSelectChoice корректно управляют предметами и условными ссылками', () => {
  const state0 = {
    ...createInitialGameState(undefined, createDiceQueueRng([3, 3, 3, 3])),
    phase: 'reading' as const,
  };

  const keyChoice: ParagraphChoice = {
    id: 'c-key',
    text: 'Отпереть кованый сундук ржавым ключом',
    targetParagraph: 42,
    type: 'item_required',
    requiredItem: 'Ржавый ключ',
  };

  // Пока ключа нет в рюкзаке — ссылка недоступна
  assert.equal(canSelectChoice(state0, keyChoice), false);

  // Применяем эффект параграфа: находим «Ржавый ключ» и +5 золота
  const stateWithKey = applyParagraphEffects(state0, {
    goldDelta: 5,
    itemsAdded: ['Ржавый ключ'],
  });
  assert.equal(stateWithKey.hero.gold, 15);
  assert.equal(canSelectChoice(stateWithKey, keyChoice), true);

  // Удаляем предмет
  const stateWithoutKey = applyParagraphEffects(stateWithKey, {
    itemsRemoved: ['ржавый ключ'],
  });
  assert.equal(canSelectChoice(stateWithoutKey, keyChoice), false);
});

test('T006: автосохранение, 3 слота закладок и экспорт/импорт .json работают без потери состояния', () => {
  const storage = createMemoryStorage();
  const state = {
    ...createInitialGameState(undefined, createDiceQueueRng([5, 5, 4, 4])),
    phase: 'reading' as const,
  };

  // Автосохранение
  saveAutosave(state, storage);
  const loadedAuto = loadAutosave(storage);
  assert.ok(loadedAuto);
  assert.equal(loadedAuto.hero.skill.current, state.hero.skill.current);

  // Сохранение в слот закладки #1
  const slotsAfterSave = saveBookmarkSlot(1, 'У ворот цитадели', state, storage);
  assert.equal(slotsAfterSave[0], null);
  assert.ok(slotsAfterSave[1]);
  assert.equal(slotsAfterSave[1]?.title, 'У ворот цитадели');

  const loadedSlot1 = loadBookmarkSlot(1, storage);
  assert.ok(loadedSlot1);
  assert.equal(loadedSlot1.questPassport.title, state.questPassport.title);

  // Экспорт и импорт JSON
  const exportedJson = exportSaveToJson(state);
  const importedState = parseImportedSaveJson(exportedJson);
  assert.equal(importedState.hero.stamina.max, state.hero.stamina.max);
  assert.equal(importedState.inventory.length, state.inventory.length);

  // Удаление слота и очистка автосохранения
  deleteBookmarkSlot(1, storage);
  assert.equal(loadBookmarks(storage)[1], null);
  clearAutosave(storage);
  assert.equal(loadAutosave(storage), null);
});

test('T023-T025: pickRandomQuestPremise выбирает неповторяющиеся завязки, а stripInlineImagesFromState защищает localStorage от переполнения', () => {
  assert.ok(RANDOM_QUEST_PREMISES.length >= 18);
  assert.ok(DEFAULT_QUEST_PRESETS.every((p) => typeof p.coverPrompt === 'string' && p.coverPrompt.length > 10));

  const firstPremise = RANDOM_QUEST_PREMISES[0];
  // Даже если rng возвращает 0 (индекс 0), при передаче currentPremise === firstPremise выбирается другая строка
  const picked = pickRandomQuestPremise(firstPremise, () => 0);
  assert.notEqual(picked, firstPremise);
  assert.ok(RANDOM_QUEST_PREMISES.includes(picked));

  // Проверка stripInlineImagesFromState и fallback при переполнении localStorage
  const baseState = createInitialGameState(undefined, createDiceQueueRng([4, 4, 4, 4]));
  const stateWithImages = {
    ...baseState,
    questPassport: {
      ...baseState.questPassport,
      coverImageUrl: 'data:image/png;base64,HUGE_COVER_DATA',
    },
    currentParagraph: {
      number: 1,
      content: ['Тестовый параграф с иллюстрацией.'],
      illustrationPrompt: 'Dark dungeon gate',
      isMajorEvent: false,
      illustrationUrl: 'data:image/png;base64,HUGE_PARAGRAPH_IMAGE',
      choices: [{ id: 'c1', text: 'Идти дальше', targetParagraph: 14, type: 'normal' as const }],
    },
  };

  const stripped = stripInlineImagesFromState(stateWithImages);
  assert.equal(stripped.questPassport.coverImageUrl, undefined);
  assert.equal(stripped.currentParagraph?.illustrationUrl, undefined);
  assert.equal(stripped.currentParagraph?.illustrationPrompt, 'Dark dungeon gate');

  // Имитируем хранилище с лимитом квоты, которое выбрасывает ошибку на строку с HUGE_COVER_DATA
  const map = new Map<string, string>();
  const quotaLimitedStorage: KeyValueStorage = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, val) => {
      if (val.includes('HUGE_COVER_DATA') || val.includes('HUGE_PARAGRAPH_IMAGE')) {
        throw new Error('QuotaExceededError');
      }
      map.set(key, val);
    },
    removeItem: (key) => map.delete(key),
  };

  saveAutosave(stateWithImages, quotaLimitedStorage);
  const recoveredAuto = loadAutosave(quotaLimitedStorage);
  assert.ok(recoveredAuto);
  assert.equal(recoveredAuto.questPassport.coverImageUrl, undefined);
  assert.equal(recoveredAuto.currentParagraph?.illustrationPrompt, 'Dark dungeon gate');

  // T175: saveAutosave и saveBookmarkSlot проактивно удаляют inline data:image даже без QuotaExceededError,
  // сохраняя статические пути (/covers/... и /engravings/...)
  const cleanStorage = createMemoryStorage();
  saveAutosave(stateWithImages, cleanStorage);
  const rawAutosaveJson = cleanStorage.getItem('kniga_igra_autosave_v1') ?? '';
  assert.ok(!rawAutosaveJson.includes('HUGE_COVER_DATA'));
  assert.ok(!rawAutosaveJson.includes('HUGE_PARAGRAPH_IMAGE'));

  const stateWithStaticAndInline = {
    ...stateWithImages,
    questPassport: {
      ...stateWithImages.questPassport,
      coverImageUrl: '/covers/black-fortress.jpg',
    },
  };
  const savedSlots = saveBookmarkSlot(0, 'Проверка E-Ink', stateWithStaticAndInline, cleanStorage);
  assert.equal(savedSlots[0]?.state.questPassport.coverImageUrl, '/covers/black-fortress.jpg');
  assert.equal(savedSlots[0]?.state.currentParagraph?.illustrationUrl, undefined);
});

test('T024 & T026: настройки звука soundEffects и иллюстрационные промпты offlineChapters работают корректно', () => {
  const storage = createMemoryStorage();
  assert.equal(isSoundEnabled(storage), true);

  setSoundEnabled(false, storage);
  assert.equal(isSoundEnabled(storage), false);

  const afterToggle = toggleSoundEnabled(storage);
  assert.equal(afterToggle, true);
  assert.equal(isSoundEnabled(storage), true);

  // В Node-окружении без window.AudioContext вызовы синтезатора должны завершаться безопасно без исключений
  assert.doesNotThrow(() => {
    playPageFlipSound(storage);
    playDiceRollSound(storage);
  });

  // Проверка офлайн-глав на наличие illustrationPrompt и isMajorEvent
  const baseState = createInitialGameState(undefined, createDiceQueueRng([4, 4, 4, 4]));
  const p1 = getOfflineFallbackParagraph(1, baseState);
  assert.ok(p1.illustrationPrompt && p1.illustrationPrompt.length > 15);
  assert.equal(p1.isMajorEvent, false);

  const p85 = getOfflineFallbackParagraph(85, baseState);
  assert.ok(p85.illustrationPrompt && p85.illustrationPrompt.length > 15);
  assert.equal(p85.isMajorEvent, true);

  const p147 = getOfflineFallbackParagraph(147, baseState);
  assert.ok(p147.illustrationPrompt && p147.illustrationPrompt.length > 15);
  assert.equal(p147.isMajorEvent, true);
});

test('T041 & T045: rollNextIllustrationInterval возвращает 10..15, а evaluateParagraphIllustrationSchedule генерирует гравюру на § 1 и раз в 10–15 параграфов', async () => {
  const {
    MIN_ILLUSTRATION_INTERVAL,
    MAX_ILLUSTRATION_INTERVAL,
    rollNextIllustrationInterval,
    evaluateParagraphIllustrationSchedule,
  } = await import('./gameEngine');

  assert.equal(MIN_ILLUSTRATION_INTERVAL, 10);
  assert.equal(MAX_ILLUSTRATION_INTERVAL, 15);

  // Проверяем граничные значения генератора случайных чисел [0..0.999]
  assert.equal(rollNextIllustrationInterval(() => 0), 10);
  assert.equal(rollNextIllustrationInterval(() => 0.5), 13);
  assert.equal(rollNextIllustrationInterval(() => 0.999), 15);

  // 1. Стартовый параграф (§ 1) всегда получает панорамную гравюру и выбирает интервал 10..15
  const startSchedule = evaluateParagraphIllustrationSchedule({
    paragraphNumber: 1,
    isFirstParagraph: true,
    rng: () => 0, // интервал = 10
  });
  assert.equal(startSchedule.shouldGenerate, true);
  assert.equal(startSchedule.nextStepsRemaining, 10);

  // 2. Промежуточные 9 переходов не вызывают генерацию гравюры и уменьшают счётчик с 10 до 1
  let stepsRemaining = startSchedule.nextStepsRemaining;
  for (let step = 1; step <= 9; step += 1) {
    const intermediate = evaluateParagraphIllustrationSchedule({
      paragraphNumber: 10 + step,
      isFirstParagraph: false,
      currentStepsRemaining: stepsRemaining,
      rng: () => 0.999,
    });
    assert.equal(intermediate.shouldGenerate, false);
    assert.equal(intermediate.nextStepsRemaining, 10 - step);
    stepsRemaining = intermediate.nextStepsRemaining;
  }
  assert.equal(stepsRemaining, 1);

  // 3. На 10-м переходе (когда currentStepsRemaining === 1) генерируется новая панорамная гравюра и выбирается новый интервал (15)
  const thresholdSchedule = evaluateParagraphIllustrationSchedule({
    paragraphNumber: 42,
    isFirstParagraph: false,
    currentStepsRemaining: stepsRemaining,
    rng: () => 0.999, // новый интервал = 15
  });
  assert.equal(thresholdSchedule.shouldGenerate, true);
  assert.equal(thresholdSchedule.nextStepsRemaining, 15);
});

test('T050 & T055: resolveStoryAct корректно определяет Акты I–V, а evaluateParagraphIllustrationSchedule генерирует гравюру на каждом переходе в новый Акт', async () => {
  const {
    MIN_PARAGRAPHS_FOR_VICTORY,
    resolveStoryAct,
    evaluateParagraphIllustrationSchedule,
  } = await import('./gameEngine');

  assert.equal(MIN_PARAGRAPHS_FOR_VICTORY, 55);

  // Акт I: 1–6
  assert.equal(resolveStoryAct(1).id, 1);
  assert.equal(resolveStoryAct(6).id, 1);
  assert.equal(resolveStoryAct(6).roman, 'I');

  // Акт II: 7–15
  assert.equal(resolveStoryAct(7).id, 2);
  assert.equal(resolveStoryAct(15).id, 2);
  assert.equal(resolveStoryAct(15).roman, 'II');

  // Акт III: 16–52
  assert.equal(resolveStoryAct(16).id, 3);
  assert.equal(resolveStoryAct(52).id, 3);
  assert.equal(resolveStoryAct(52).roman, 'III');

  // Акт IV: 53–65
  assert.equal(resolveStoryAct(53).id, 4);
  assert.equal(resolveStoryAct(65).id, 4);
  assert.equal(resolveStoryAct(65).roman, 'IV');

  // Акт V: 66+
  assert.equal(resolveStoryAct(66).id, 5);
  assert.equal(resolveStoryAct(80).id, 5);
  assert.equal(resolveStoryAct(80).roman, 'V');

  // Переход из Акта I (1) в Акт II (2) обязан вызвать генерацию гравюры даже при остатке 8 шагов и сбросить счётчик
  const act2Transition = evaluateParagraphIllustrationSchedule({
    paragraphNumber: 28,
    isFirstParagraph: false,
    currentStepsRemaining: 8,
    previousAct: 1,
    nextAct: 2,
    rng: () => 0.5, // новый интервал = 13
  });
  assert.equal(act2Transition.shouldGenerate, true);
  assert.equal(act2Transition.nextStepsRemaining, 13);
  assert.equal(act2Transition.actTransition, 2);
  assert.equal(act2Transition.forceMajorEvent, false);

  // Переход в Акт IV (Кульминация) или Акт V (Развязка) дополнительно включает forceMajorEvent = true
  const act4Transition = evaluateParagraphIllustrationSchedule({
    paragraphNumber: 199,
    isFirstParagraph: false,
    currentStepsRemaining: 11,
    previousAct: 3,
    nextAct: 4,
    rng: () => 0, // новый интервал = 10
  });
  assert.equal(act4Transition.shouldGenerate, true);
  assert.equal(act4Transition.nextStepsRemaining, 10);
  assert.equal(act4Transition.actTransition, 4);
  assert.equal(act4Transition.forceMajorEvent, true);
});

test('T051 & T055: applyCombatScrollRound тратит 1 раунд, расходует свиток из рюкзака и гарантированно применяет эффект без проверки Удачи', async () => {
  const {
    resolveBattleScroll,
    getCombatScrollsFromInventory,
    applyCombatScrollRound,
  } = await import('./gameEngine');

  assert.ok(resolveBattleScroll('Свиток Огненного Копья'));
  assert.ok(resolveBattleScroll('Свиток Ледяных Оков'));
  assert.ok(resolveBattleScroll('Свиток Щита Предков'));
  assert.ok(resolveBattleScroll('Свиток Молнии'));
  assert.equal(resolveBattleScroll('Обычный факел'), null);

  const baseState = createInitialGameState(undefined, createDiceQueueRng([4, 4, 4, 3])); // Мастерство 10, Выносливость 20/20
  const stateWithScrolls = applyParagraphEffects(
    {
      ...baseState,
      phase: 'reading' as const,
    },
    {
      staminaDelta: -5, // Выносливость героя 15/20
      itemsAdded: ['Свиток Огненного Копья', 'Свиток Ледяных Оков', 'Свиток Щита Предков'],
    },
  );

  const availableScrolls = getCombatScrollsFromInventory(stateWithScrolls.inventory);
  assert.equal(availableScrolls.length, 3);

  const enemy: Enemy = {
    id: 'black-knight',
    name: 'Чёрный Рыцарь',
    skill: 10,
    stamina: 4,
    maxStamina: 4,
  };
  const combatState = {
    ...stateWithScrolls,
    phase: 'combat' as const,
    combat: initCombatState(enemy, 108),
  };

  // 1. Применяем «Свиток Ледяных Оков»: снижает Мастерство врага на 2 (10 -> 8) без проверки Удачи
  const afterIce = applyCombatScrollRound(combatState, 'Свиток Ледяных Оков');
  assert.ok(afterIce.combat);
  assert.equal(afterIce.combat.round, 1);
  assert.equal(afterIce.combat.enemy.skill, 8);
  assert.equal(afterIce.combat.enemy.stamina, 4);
  assert.equal(afterIce.combat.canTestLuckThisRound, false);
  assert.equal(afterIce.combat.history[0]?.scrollUsed, 'Свиток Ледяных Оков');
  assert.equal(getCombatScrollsFromInventory(afterIce.inventory).length, 2);

  // 2. Применяем «Свиток Щита Предков»: восстанавливает +3 Выносливости герою (15 -> 18) и снижает Мастерство врага ещё на 1 (8 -> 7)
  const afterShield = applyCombatScrollRound(afterIce, 'Свиток Щита Предков');
  assert.equal(afterShield.hero.stamina.current, 18);
  assert.equal(afterShield.combat?.enemy.skill, 7);
  assert.equal(afterShield.combat?.enemy.stamina, 4);
  assert.equal(afterShield.combat?.round, 2);
  assert.equal(getCombatScrollsFromInventory(afterShield.inventory).length, 1);

  // 3. Применяем «Свиток Огненного Копья»: наносит 4 ед. урона врагу (4 -> 0) и завершает бой победой
  const afterFire = applyCombatScrollRound(afterShield, 'Свиток Огненного Копья');
  assert.equal(afterFire.combat?.enemy.stamina, 0);
  assert.equal(afterFire.combat?.status, 'victory');
  assert.equal(afterFire.combat?.round, 3);
  assert.equal(getCombatScrollsFromInventory(afterFire.inventory).length, 0);
});

test('T051 & T055: applyParagraphEffects повышает начальные характеристики (max и current) с соблюдением жёстких капов 14 / 28 / 14', async () => {
  const {
    MAX_HERO_INITIAL_SKILL,
    MAX_HERO_INITIAL_STAMINA,
    MAX_HERO_INITIAL_LUCK,
  } = await import('./gameEngine');

  assert.equal(MAX_HERO_INITIAL_SKILL, 14);
  assert.equal(MAX_HERO_INITIAL_STAMINA, 28);
  assert.equal(MAX_HERO_INITIAL_LUCK, 14);

  // Стартовые характеристики: Мастерство 12, Выносливость 24, Удача 12
  const baseState = createInitialGameState(undefined, createDiceQueueRng([6, 6, 6, 6]));
  assert.equal(baseState.hero.skill.max, 12);
  assert.equal(baseState.hero.stamina.max, 24);
  assert.equal(baseState.hero.luck.max, 12);

  // Повышаем начальные характеристики на +1 Мастерство, +2 Выносливость, +1 Удача
  const boosted1 = applyParagraphEffects(baseState, {
    initialSkillDelta: 1,
    initialStaminaDelta: 2,
    initialLuckDelta: 1,
  });
  assert.equal(boosted1.hero.skill.max, 13);
  assert.equal(boosted1.hero.skill.current, 13);
  assert.equal(boosted1.hero.stamina.max, 26);
  assert.equal(boosted1.hero.stamina.current, 26);
  assert.equal(boosted1.hero.luck.max, 13);
  assert.equal(boosted1.hero.luck.current, 13);

  // Повторное повышение упирается в жёсткие капы 14 / 28 / 14
  const boostedCapped = applyParagraphEffects(boosted1, {
    initialSkillDelta: 2,
    initialStaminaDelta: 2,
    initialLuckDelta: 2,
  });
  assert.equal(boostedCapped.hero.skill.max, 14);
  assert.equal(boostedCapped.hero.skill.current, 14);
  assert.equal(boostedCapped.hero.stamina.max, 28);
  assert.equal(boostedCapped.hero.stamina.current, 28);
  assert.equal(boostedCapped.hero.luck.max, 14);
  assert.equal(boostedCapped.hero.luck.current, 14);
});

test('Комбинаторный генератор generateRandomQuestTheme и deriveBookTitleFromTheme формируют короткое название книги (2–4 слова) и полную аннотацию', async () => {
  const {
    RANDOM_THEME_LOCATIONS,
    RANDOM_THEME_LOCATION_TITLES,
    RANDOM_THEME_LOCATION_VISUALS,
    RANDOM_THEME_MISSIONS,
    RANDOM_THEME_MISSION_TITLES,
    RANDOM_THEME_MISSION_VISUALS,
    RANDOM_THEME_COMPLICATIONS,
    RANDOM_THEME_COMPLICATION_VISUALS,
    deriveBookTitleFromTheme,
    generateRandomQuestTheme,
  } = await import('./gameEngine');
  const { buildEnglishCoverSceneFromPremise } = await import(
    '../services/imageGenerator'
  );

  assert.equal(RANDOM_THEME_LOCATIONS.length, 12);
  assert.equal(RANDOM_THEME_LOCATION_TITLES.length, 12);
  assert.equal(RANDOM_THEME_LOCATION_VISUALS.length, 12);
  assert.equal(RANDOM_THEME_MISSIONS.length, 12);
  assert.equal(RANDOM_THEME_MISSION_TITLES.length, 12);
  assert.equal(RANDOM_THEME_MISSION_VISUALS.length, 12);
  assert.equal(RANDOM_THEME_COMPLICATIONS.length, 12);
  assert.equal(RANDOM_THEME_COMPLICATION_VISUALS.length, 12);

  const firstGenerated = generateRandomQuestTheme(undefined, () => 0);
  assert.ok(typeof firstGenerated.title === 'string' && firstGenerated.title.trim().length > 3);
  assert.ok(typeof firstGenerated.theme === 'string' && firstGenerated.theme.trim().length > 20);
  assert.equal(firstGenerated.title, RANDOM_THEME_LOCATION_TITLES[0]);
  assert.ok(firstGenerated.theme.includes(RANDOM_THEME_MISSIONS[0]));
  assert.ok(firstGenerated.theme.includes(RANDOM_THEME_LOCATIONS[0]));
  assert.ok(firstGenerated.theme.includes(RANDOM_THEME_COMPLICATIONS[0]));
  // T172: сгенерированный сюжет сразу несёт точные английские визуальные теги
  assert.ok(!/[а-яё]/i.test(firstGenerated.coverPrompt));
  assert.ok(firstGenerated.coverPrompt.includes(RANDOM_THEME_LOCATION_VISUALS[0]));
  assert.ok(firstGenerated.coverPrompt.includes(RANDOM_THEME_MISSION_VISUALS[0]));
  assert.ok(firstGenerated.coverPrompt.includes(RANDOM_THEME_COMPLICATION_VISUALS[0]));
  const directCoverScene = buildEnglishCoverSceneFromPremise({
    id: 'custom-quest',
    title: firstGenerated.title,
    premise: firstGenerated.theme,
    coverPrompt: firstGenerated.coverPrompt,
  });
  assert.equal(directCoverScene, firstGenerated.coverPrompt);

  // Даже если генератор случайных чисел возвращает одно и то же число (0), при передаче excludeTheme === firstGenerated.theme
  // функция обязана вернуть другую, неповторяющуюся комбинацию
  const secondSameRng = generateRandomQuestTheme(firstGenerated.theme, () => 0);
  assert.ok(secondSameRng.theme.trim().length > 20);
  assert.notEqual(secondSameRng.theme, firstGenerated.theme);

  // Серия последовательных вызовов со стандартным Math.random никогда не повторяет предыдущую тему
  // и всегда возвращает короткое книжное название из 2–4 слов
  let previousTheme = firstGenerated.theme;
  for (let i = 0; i < 25; i += 1) {
    const next = generateRandomQuestTheme(previousTheme);
    assert.ok(next.theme.trim().length > 20);
    assert.notEqual(next.theme, previousTheme);
    const wordCount = next.title.trim().split(/\s+/).length;
    assert.ok(wordCount >= 2 && wordCount <= 4, `Ожидалось 2–4 слова в названии: ${next.title}`);
    previousTheme = next.theme;
  }

  // Проверка deriveBookTitleFromTheme на различных типах строк:
  // 1) Длинная фраза из комбинаторного генератора с именем собственным в кавычках «Горгулья» (и идемпотентность повторного вызова)
  const gargoyleTheme =
    'Отыскать пропавшую экспедицию ордена звездочётов на палубе дрейфующего парового бастиона «Горгулья» до наступления рассвета третьей ночи зимнего солнцестояния';
  assert.equal(deriveBookTitleFromTheme(gargoyleTheme), 'Паровой бастион «Горгулья»');
  assert.equal(
    deriveBookTitleFromTheme(deriveBookTitleFromTheme(gargoyleTheme)),
    'Паровой бастион «Горгулья»',
  );

  // 2) Пользовательская строка с топонимом с заглавных букв
  assert.equal(
    deriveBookTitleFromTheme('Поиск пропавшей экспедиции в катакомбах под Замком Ворона'),
    'Катакомбы под Замком Ворона',
  );
  assert.equal(
    deriveBookTitleFromTheme(
      'Спасти последнего механического дракона в затопленном готическом Соборе на Стеклянных Отмелях',
    ),
    'Собор на Стеклянных Отмелях',
  );

  // 3) Произвольная длинная пользовательская строка без кавычек и топонимов — аккуратная обрезка по границе слова до ~32 символов без обрыва посередине слова
  const customLowerSentence =
    'отыскать древний клинок забытых королей среди ледяных пещер северного предела';
  const derivedCustom = deriveBookTitleFromTheme(customLowerSentence);
  assert.ok(derivedCustom.length <= 32, `Длина должна быть <= 32: ${derivedCustom}`);
  assert.equal(derivedCustom, 'Древний клинок забытых королей');
});

test('savedBooksStorage: хранит короткое название title отдельно от полной завязки theme, соблюдает лимит 6 томов и удаляет книгу', async () => {
  const {
    MAX_SAVED_CUSTOM_BOOKS,
    isCustomBookSavedOnShelf,
    loadSavedCustomBooks,
    removeSavedCustomBook,
    saveCustomBookToShelf,
    toQuestPassportFromSavedBook,
  } = await import('./savedBooksStorage');

  assert.equal(MAX_SAVED_CUSTOM_BOOKS, 6);

  const storage = createMemoryStorage();
  assert.deepEqual(loadSavedCustomBooks(storage), []);

  const longTheme1 =
    'Отыскать пропавшую экспедицию ордена звездочётов на палубе дрейфующего парового бастиона «Горгулья» до наступления рассвета третьей ночи зимнего солнцестояния';

  // 1. Сохраняем первую книгу с длинной завязкой: title должен автоматически стать коротким («Паровой бастион «Горгулья»»), а theme сохранить полный текст
  const booksAfter1 = saveCustomBookToShelf(
    {
      id: 'book-1',
      title: longTheme1,
      theme: longTheme1,
      coverImageUrl: 'data:image/jpeg;base64,COVER_1',
      createdAt: '2026-11-30T08:00:00.000Z',
    },
    storage,
  );
  assert.equal(booksAfter1.length, 1);
  assert.equal(booksAfter1[0].id, 'book-1');
  assert.equal(booksAfter1[0].title, 'Паровой бастион «Горгулья»');
  assert.equal(booksAfter1[0].theme, longTheme1);
  assert.equal(
    isCustomBookSavedOnShelf(longTheme1, 'data:image/jpeg;base64,COVER_1', booksAfter1),
    true,
  );
  assert.equal(isCustomBookSavedOnShelf(longTheme1, undefined, booksAfter1), false);

  // Преобразование в QuestPassport сохраняет id, короткий title, полный premise и coverImageUrl
  const passport = toQuestPassportFromSavedBook(booksAfter1[0]);
  assert.equal(passport.id, 'book-1');
  assert.equal(passport.title, 'Паровой бастион «Горгулья»');
  assert.equal(passport.premise, longTheme1);
  assert.equal(passport.coverImageUrl, 'data:image/jpeg;base64,COVER_1');

  // 2. Повторное сохранение той же темы с обновлённой обложкой не создаёт дубликат, а обновляет запись
  const booksAfterUpdate = saveCustomBookToShelf(
    {
      title: 'Паровой бастион «Горгулья»',
      theme: `  ${longTheme1} `,
      coverImageUrl: 'data:image/jpeg;base64,COVER_1_V2',
    },
    storage,
  );
  assert.equal(booksAfterUpdate.length, 1);
  assert.equal(booksAfterUpdate[0].id, 'book-1');
  assert.equal(booksAfterUpdate[0].title, 'Паровой бастион «Горгулья»');
  assert.equal(booksAfterUpdate[0].coverImageUrl, 'data:image/jpeg;base64,COVER_1_V2');

  // 3. Добавляем ещё 6 книг (всего 7 уникальных) — на полке должно остаться ровно 6 самых новых книг
  for (let i = 2; i <= 7; i += 1) {
    saveCustomBookToShelf(
      {
        id: `book-${i}`,
        title: `Летопись № ${i}`,
        theme: `Уникальная завязка приключения № ${i}`,
        coverImageUrl: `data:image/jpeg;base64,COVER_${i}`,
      },
      storage,
    );
  }

  const cappedBooks = loadSavedCustomBooks(storage);
  assert.equal(cappedBooks.length, 6);
  // Самая новая книга (book-7) — первая, а самая старая (book-1) вытеснена
  assert.equal(cappedBooks[0].id, 'book-7');
  assert.equal(
    cappedBooks.some((b) => b.id === 'book-1'),
    false,
  );

  // 4. Удаление книги с полки («Сжечь книгу в костре»)
  const afterRemove = removeSavedCustomBook('book-5', storage);
  assert.equal(afterRemove.length, 5);
  assert.equal(
    afterRemove.some((b) => b.id === 'book-5'),
    false,
  );
  assert.equal(loadSavedCustomBooks(storage).length, 5);
});

test('Narrative Pacing: updateParagraphsSinceLastCombat и resolveNarrativeMode гарантируют минимум 2–3 мирных сюжетных параграфа после боя или проверки', async () => {
  const {
    createInitialGameState,
    resolveNarrativeMode,
    updateParagraphsSinceLastCombat,
  } = await import('./gameEngine');

  const baseState = createInitialGameState();
  assert.equal(baseState.paragraphsSinceLastCombat, 0);

  // 1. В Акте I (Экспозиция, шаги 1–5) режим всегда 'ATMOSPHERE_AND_LORE', даже если paragraphsSinceLastCombat >= 3
  for (let step = 1; step <= 5; step += 1) {
    assert.equal(
      resolveNarrativeMode({ ...baseState, paragraphsSinceLastCombat: 4 }, step),
      'ATMOSPHERE_AND_LORE',
    );
  }

  // 2. В Акте II (шаги 7–15) после боя (paragraphsSinceLastCombat = 0) гарантированно идут 3 мирных параграфа ('ATMOSPHERE_AND_LORE')
  assert.equal(
    resolveNarrativeMode({ ...baseState, paragraphsSinceLastCombat: 0 }, 10),
    'ATMOSPHERE_AND_LORE',
  );
  assert.equal(
    resolveNarrativeMode({ ...baseState, paragraphsSinceLastCombat: 1 }, 11),
    'ATMOSPHERE_AND_LORE',
  );
  assert.equal(
    resolveNarrativeMode({ ...baseState, paragraphsSinceLastCombat: 2 }, 12),
    'ATMOSPHERE_AND_LORE',
  );
  assert.equal(
    resolveNarrativeMode({ ...baseState, paragraphsSinceLastCombat: 3 }, 13),
    'ACTION_ALLOWED',
  );

  // 3. В Акте III (шаги 16–52) после боя:
  // - при paragraphsSinceLastCombat = 0 и 1 -> 'ATMOSPHERE_AND_LORE' (2 мирных сюжетных параграфа)
  // - при paragraphsSinceLastCombat = 2 -> 'RISING_TENSION' (3-й параграф: нагнетание и загадки, ещё без боя)
  // - только при paragraphsSinceLastCombat >= 3 -> 'ACTION_ALLOWED'
  assert.equal(
    resolveNarrativeMode({ ...baseState, currentAct: 3, paragraphsSinceLastCombat: 0 }, 20),
    'ATMOSPHERE_AND_LORE',
  );
  assert.equal(
    resolveNarrativeMode({ ...baseState, currentAct: 3, paragraphsSinceLastCombat: 1 }, 21),
    'ATMOSPHERE_AND_LORE',
  );
  assert.equal(
    resolveNarrativeMode({ ...baseState, currentAct: 3, paragraphsSinceLastCombat: 2 }, 22),
    'RISING_TENSION',
  );
  assert.equal(
    resolveNarrativeMode({ ...baseState, currentAct: 3, paragraphsSinceLastCombat: 3 }, 23),
    'ACTION_ALLOWED',
  );

  // 4. Проверка обновления счётчика updateParagraphsSinceLastCombat:
  // Боевой параграф сбрасывает счётчик в 0
  const combatParagraph = {
    number: 18,
    content: ['Страж обнажает клинок.'],
    enemy: { id: 'e1', name: 'Страж', skill: 8, stamina: 8, maxStamina: 8 },
    choices: [{ id: 'c1', text: 'Продолжить путь', targetParagraph: 25, type: 'normal' as const }],
  };
  assert.equal(updateParagraphsSinceLastCombat(3, combatParagraph), 0);

  // Спокойные параграфы последовательно увеличивают счётчик: 0 -> 1 -> 2 -> 3
  const peacefulParagraph = {
    number: 25,
    content: ['Вы изучаете гобелены древнего зала и беседуете со старым летописцем.'],
    choices: [{ id: 'c2', text: 'Расспросить о хронике', targetParagraph: 32, type: 'normal' as const }],
  };
  const countAfter1 = updateParagraphsSinceLastCombat(0, peacefulParagraph);
  const countAfter2 = updateParagraphsSinceLastCombat(countAfter1, peacefulParagraph);
  const countAfter3 = updateParagraphsSinceLastCombat(countAfter2, peacefulParagraph);
  assert.equal(countAfter1, 1);
  assert.equal(countAfter2, 2);
  assert.equal(countAfter3, 3);

  // Параграф с проверкой Удачи или Мастерства также сбрасывает счётчик в 0
  const checkParagraph = {
    number: 40,
    content: ['Хрупкий карниз над пропастью.'],
    choices: [{ id: 'c3', text: 'Прыгнуть через расщелину', targetParagraph: 55, type: 'luck_check' as const }],
  };
  assert.equal(updateParagraphsSinceLastCombat(countAfter3, checkParagraph), 0);
});

test('Спецификация 006 & 013 (T075): каталог из 22 встроенных панорамных гравюр и детерминированный тематический выбор без повторов', async () => {
  const {
    BUILTIN_PARAGRAPH_ENGRAVINGS,
    CUSTOM_DEFAULT_COVER_IMAGE_PATH,
    pickNextBuiltinEngraving,
  } = await import('./gameEngine');

  assert.equal(CUSTOM_DEFAULT_COVER_IMAGE_PATH, '/covers/custom-default-cover.jpg');
  const totalEngravings = BUILTIN_PARAGRAPH_ENGRAVINGS.length;
  assert.equal(totalEngravings, 22);

  // Все пути ведут в /engravings/engraving-01.jpg .. /engravings/engraving-22.jpg
  for (let i = 1; i <= totalEngravings; i += 1) {
    const padded = String(i).padStart(2, '0');
    const item = BUILTIN_PARAGRAPH_ENGRAVINGS[i - 1];
    assert.equal(item.id, `engraving-${padded}`);
    assert.equal(item.url, `/engravings/engraving-${padded}.jpg`);
    assert.ok(item.keywords.length >= 4);
  }

  // Тематическое совпадение по ключевым словам (классические и новые морские/подводные/стимпанк сцены)
  const tavernPick = pickNextBuiltinEngraving(
    {
      number: 1,
      title: 'Дымный зал трактира',
      content: ['На дубовом столе в таверне догорает свеча рядом с кружкой эля и игральными костями.'],
    },
    [],
    () => 0,
  );
  assert.equal(tavernPick.engravingId, 'engraving-02');
  assert.equal(tavernPick.url, '/engravings/engraving-02.jpg');

  const dungeonPick = pickNextBuiltinEngraving(
    {
      number: 12,
      title: 'Сводчатый коридор',
      content: ['Факелы освещают сырое подземелье и кованую решётку темницы.'],
    },
    tavernPick.nextUsedEngravingIds,
    () => 0,
  );
  assert.equal(dungeonPick.engravingId, 'engraving-04');

  const bathyspherePick = pickNextBuiltinEngraving(
    {
      number: 18,
      title: 'Погружение у затонувших колонн',
      content: ['Клёпаный батискаф опускается на морское дно, где рядом с кессоном шагает водолаз в медном скафандре.'],
    },
    [],
    () => 0,
  );
  assert.equal(bathyspherePick.engravingId, 'engraving-20');

  const boilerPick = pickNextBuiltinEngraving(
    {
      number: 22,
      title: 'Котельная нижнего трюма',
      content: ['Стрелки манометров дрожат над паровыми котлами, шестернями и медными клапанами топки.'],
    },
    [],
    () => 0,
  );
  assert.equal(boilerPick.engravingId, 'engraving-21');

  const steamshipPick = pickNextBuiltinEngraving(
    {
      number: 25,
      title: 'Штормовой фарватер',
      content: ['Колёсный пароход и парусный бриг режут штормовые волны пролива под грозовым небом.'],
    },
    [],
    () => 0,
  );
  assert.equal(steamshipPick.engravingId, 'engraving-17');

  // За полный цикл последовательных вызовов все гравюры выдаются ровно по одному разу без повторов
  let usedIds: readonly string[] = [];
  const seenInFirstCycle = new Set<string>();

  for (let step = 0; step < totalEngravings; step += 1) {
    const result = pickNextBuiltinEngraving(
      {
        number: step + 1,
        title: `Сцена странствия ${step + 1}`,
        content: ['Путник продолжает листать страницы старинной хроники.'],
      },
      usedIds,
      () => 0.35,
    );
    assert.equal(
      seenInFirstCycle.has(result.engravingId),
      false,
      `Гравюра ${result.engravingId} не должна повторяться внутри цикла из ${totalEngravings} показов`,
    );
    seenInFirstCycle.add(result.engravingId);
    usedIds = result.nextUsedEngravingIds;
  }

  assert.equal(seenInFirstCycle.size, totalEngravings);
  assert.equal(usedIds.length, totalEngravings);

  // После полного цикла пул сбрасывается, но последняя гравюра исключается во избежание двух одинаковых подряд
  const lastOfFirstCycle = usedIds[usedIds.length - 1];
  const nextCyclePick = pickNextBuiltinEngraving(
    {
      number: totalEngravings + 1,
      title: 'Новая глава',
      content: ['Дорога уходит за поворот.'],
    },
    usedIds,
    () => 0,
  );
  assert.notEqual(nextCyclePick.engravingId, lastOfFirstCycle);
  assert.deepEqual(nextCyclePick.nextUsedEngravingIds, [
    lastOfFirstCycle,
    nextCyclePick.engravingId,
  ]);
});

test('Спецификация 006 (T075): сохранение книги со случайным или своим сюжетом на полку с универсальной обложкой по умолчанию', async () => {
  const {
    CUSTOM_DEFAULT_COVER_IMAGE_PATH,
    stripInlineImagesFromState,
    createInitialGameState,
  } = await import('./gameEngine');
  const {
    loadSavedCustomBooks,
    saveCustomBookToShelf,
    toQuestPassportFromSavedBook,
  } = await import('./savedBooksStorage');

  const storage = createMemoryStorage();

  // Сохранение книги сразу после выбора сюжета (до генерации ИИ-обложки)
  const afterSave = saveCustomBookToShelf(
    {
      id: 'custom-crossroads-1',
      title: 'Тайна Туманного Перекрёстка',
      theme: 'Вольный картограф ищет пропавший путевой камень за грядой Ветров.',
      coverImageUrl: CUSTOM_DEFAULT_COVER_IMAGE_PATH,
    },
    storage,
  );
  assert.equal(afterSave.length, 1);
  assert.equal(afterSave[0]?.coverImageUrl, '/covers/custom-default-cover.jpg');

  const loaded = loadSavedCustomBooks(storage);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0]?.title, 'Тайна Туманного Перекрёстка');
  assert.equal(loaded[0]?.coverImageUrl, '/covers/custom-default-cover.jpg');

  const customQuestPassport = toQuestPassportFromSavedBook(loaded[0]!);
  assert.equal(customQuestPassport.coverImageUrl, '/covers/custom-default-cover.jpg');

  // stripInlineImagesFromState сохраняет статические пути обложки и встроенных гравюр (/covers/... и /engravings/...)
  const stateWithStaticAssets = {
    ...createInitialGameState(customQuestPassport),
    currentParagraph: {
      number: 1,
      title: 'На распутье',
      content: ['Перед вами расходятся три тропы.'],
      illustrationUrl: '/engravings/engraving-01.jpg',
      choices: [{ id: 'c1', text: 'Идти прямо', targetParagraph: 2, type: 'normal' as const }],
    },
    usedEngravingIds: ['engraving-01'],
  };
  const stripped = stripInlineImagesFromState(stateWithStaticAssets);
  assert.equal(stripped.questPassport.coverImageUrl, '/covers/custom-default-cover.jpg');
  assert.equal(stripped.currentParagraph?.illustrationUrl, '/engravings/engraving-01.jpg');
});

test('Спецификация 007 (T078): applyChronicleUpdates, улики (clue_required), восстановление Удачи (luckDelta > 0) и миграция старых сохранений', async () => {
  const {
    AUTOSAVE_STORAGE_KEY,
    BOOKMARKS_STORAGE_KEY,
    MAX_CHRONICLE_KEY_FACTS,
    MAX_CLUES,
    MAX_WORLD_ANCHORS,
    applyChronicleUpdates,
    hasClue,
  } = await import('./gameEngine');

  const state0 = {
    ...createInitialGameState(undefined, createDiceQueueRng([4, 4, 4, 3])),
    phase: 'reading' as const,
  };

  // 1. Дедупликация и жёсткие лимиты: до 6 динамических якорей, 16 ключевых фактов, 12 улик
  assert.equal(MAX_WORLD_ANCHORS, 6);
  const anchorsAdded = [
    'Тёмный владыка Малкор',
    '  тёмный   владыка Малкор ', // дубль по нормализации
    'Скипетр Королей',
    'Врата Чёрной Крепости',
    'Клятва старого стража',
    'Тайный ход под башней',
    'Зеркало забытой эпохи',
    'Лишний седьмой якорь',
  ];
  const factsAdded = Array.from({ length: 20 }, (_, idx) => `Ключевой факт № ${idx + 1}`);
  const cluesAdded = Array.from({ length: 15 }, (_, idx) => `Пароль-${idx + 1}`);

  const updatedMemory = applyChronicleUpdates(state0, {
    worldAnchorsAdded: anchorsAdded,
    chronicleFactsAdded: factsAdded,
    cluesAdded,
  });

  assert.equal(updatedMemory.chronicleMemory.worldAnchors.length, MAX_WORLD_ANCHORS);
  assert.deepEqual(updatedMemory.chronicleMemory.worldAnchors, [
    'Тёмный владыка Малкор',
    'Скипетр Королей',
    'Врата Чёрной Крепости',
    'Клятва старого стража',
    'Тайный ход под башней',
    'Зеркало забытой эпохи',
  ]);
  assert.equal(updatedMemory.chronicleMemory.keyFacts.length, MAX_CHRONICLE_KEY_FACTS);
  assert.equal(updatedMemory.chronicleMemory.keyFacts[0], 'Ключевой факт № 5');
  assert.equal(updatedMemory.chronicleMemory.keyFacts[15], 'Ключевой факт № 20');
  assert.equal(updatedMemory.clues.length, MAX_CLUES);
  assert.equal(updatedMemory.clues[0], 'Пароль-4');
  assert.equal(updatedMemory.clues[11], 'Пароль-15');

  // 2. applyParagraphEffects обновляет память, добавляет/удаляет улики, разрешает clue_required и восстанавливает Удачу до max
  const clueChoice: ParagraphChoice = {
    id: 'c-clue',
    text: 'Произнести тайное слово «Зола»',
    targetParagraph: 112,
    type: 'clue_required',
    requiredClue: 'тайное слово Зола',
  };
  assert.equal(canSelectChoice(state0, clueChoice), false);

  const woundedLuckState = applyParagraphEffects(state0, { luckDelta: -4 });
  assert.equal(woundedLuckState.hero.luck.current, 5); // 9 -> 5 (max = 9)

  const blessedState = applyParagraphEffects(woundedLuckState, {
    luckDelta: 2,
    cluesAdded: ['Тайное слово Зола'],
    chronicleFactsAdded: ['Получил благословение у старого алтаря'],
    worldAnchorsAdded: ['Скипетр Королей'],
  });
  assert.equal(blessedState.hero.luck.current, 7);
  assert.equal(hasClue(blessedState.clues, 'тайное   слово зола'), true);
  assert.equal(canSelectChoice(blessedState, clueChoice), true);

  // Положительный luckDelta не может превысить hero.luck.max
  const cappedLuckState = applyParagraphEffects(blessedState, {
    luckDelta: 10,
    cluesRemoved: ['Тайное слово Зола'],
  });
  assert.equal(cappedLuckState.hero.luck.current, blessedState.hero.luck.max);
  assert.equal(canSelectChoice(cappedLuckState, clueChoice), false);

  // 3. Миграция старых сохранений без новых полей Спецификации 007
  const legacyRawState = {
    phase: 'reading',
    questPassport: DEFAULT_QUEST_PRESETS[0],
    hero: state0.hero,
    inventory: state0.inventory,
    currentParagraph: null,
    history: [{ number: 1, summary: 'Старт пути', choiceMade: 'Войти в ворота' }],
    combat: null,
    diceLog: [],
    lastCheckResult: null,
    paragraphsSinceLastCombat: 1,
    updatedAt: '2026-11-01T10:00:00.000Z',
  };

  const storage = createMemoryStorage();
  storage.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(legacyRawState));
  storage.setItem(
    BOOKMARKS_STORAGE_KEY,
    JSON.stringify([
      {
        slotIndex: 0,
        title: 'Старая закладка',
        savedAt: '2026-11-01T10:00:00.000Z',
        paragraphNumber: 1,
        questTitle: DEFAULT_QUEST_PRESETS[0].title,
        state: legacyRawState,
      },
      null,
      null,
    ]),
  );

  const migratedAuto = loadAutosave(storage);
  assert.ok(migratedAuto);
  assert.deepEqual(migratedAuto.chronicleMemory, { worldAnchors: [], keyFacts: [] });
  assert.deepEqual(migratedAuto.clues, []);
  assert.equal(migratedAuto.heroOrigin, 'duelist');
  assert.equal(migratedAuto.originAbilityUsed, false);
  assert.deepEqual(migratedAuto.adventureMetrics, {
    enemiesDefeated: 0,
    checksPassed: 0,
    scrollsUsed: 0,
    fleesCount: 0,
  });

  const migratedBookmarks = loadBookmarks(storage);
  assert.ok(migratedBookmarks[0]?.state.chronicleMemory);
  assert.equal(migratedBookmarks[0]?.state.heroOrigin, 'duelist');

  const migratedImported = parseImportedSaveJson(JSON.stringify(legacyRawState));
  assert.deepEqual(migratedImported.clues, []);
  assert.equal(migratedImported.heroOrigin, 'duelist');
});

test('Спецификация 007 (T079): 4 стартовых происхождения HERO_ORIGINS, бонусы экипировки и итоговые титулы', async () => {
  const {
    HERO_ORIGINS,
    buildEndingSummary,
    computeEquipmentBonuses,
    resolveBattleScroll,
    resolveHeroEndingTitle,
  } = await import('./gameEngine');

  assert.equal(Object.keys(HERO_ORIGINS).length, 4);

  // 1. Следопыт: +1 провизия (итого 4) и +1 к проверкам Мастерства
  const pathfinder = rollInitialHeroStats(createDiceQueueRng([3, 4, 4, 3]), 'pathfinder'); // Мастерство = 9
  assert.equal(pathfinder.origin, 'pathfinder');
  assert.equal(pathfinder.hero.provisions, 4);
  // Бросок 5+5=10 > 9 (обычный провал), но с бонусом Следопыта (+1 -> порог 10) проверка успешна!
  const skillCheck = testSkill(pathfinder.hero, createDiceQueueRng([5, 5]), {
    heroOrigin: 'pathfinder',
  });
  assert.equal(skillCheck.result.success, true);
  assert.equal(skillCheck.result.targetValue, 10);

  // 2. Ученик мага: стартует с 1 боевым свитком в рюкзаке (базовая выкладка в equippedGear)
  const mage = rollInitialHeroStats(createDiceQueueRng([3, 4, 4, 3, 1]), 'mage_apprentice');
  assert.equal(mage.origin, 'mage_apprentice');
  assert.equal(mage.inventory.length, 1);
  assert.ok(mage.inventory.some((item) => resolveBattleScroll(item.name) !== null));

  // 3. Обычный стартовый меч/доспех не дают бонусов; именное оружие заменяет слот weapon без дублей в рюкзаке, а прямой подсчёт по инвентарю соблюдает капы 2 / 1 / 2
  const starterState = createInitialGameState(undefined, createDiceQueueRng([4, 4, 4, 3]));
  assert.deepEqual(computeEquipmentBonuses(starterState.inventory, starterState.equippedGear), {
    attackBonus: 0,
    armorBonus: 0,
    luckThresholdBonus: 0,
  });

  const gearedState = applyParagraphEffects(starterState, {
    itemsAdded: ['Рунный клинок', 'Огненный меч', 'Меч света', 'Щит предков', 'Амулет удачи'],
  });
  assert.equal(gearedState.equippedGear?.weapon, 'Меч света');
  assert.equal(gearedState.equippedGear?.shield, 'Щит предков');
  assert.equal(gearedState.inventory.length, 1);
  assert.deepEqual(computeEquipmentBonuses(gearedState.inventory, gearedState.equippedGear), {
    attackBonus: 1,
    armorBonus: 1,
    luckThresholdBonus: 1,
  });
  assert.deepEqual(
    computeEquipmentBonuses([
      { id: 'w1', name: 'Рунный клинок' },
      { id: 'w2', name: 'Огненный меч' },
      { id: 'w3', name: 'Меч света' },
      { id: 's1', name: 'Щит предков' },
      { id: 'a1', name: 'Амулет удачи' },
    ]),
    {
      attackBonus: 2, // кап 2
      armorBonus: 1, // кап 1
      luckThresholdBonus: 1,
    },
  );

  // Амулет удачи (+1 к порогу) помогает пройти проверку при Удаче 9 и броске 5+5=10
  const amuletLuck = testLuck(gearedState.hero, createDiceQueueRng([5, 5]), {
    inventory: gearedState.inventory,
  });
  assert.equal(amuletLuck.result.success, true);
  assert.equal(amuletLuck.result.targetValue, 10);

  // 4. Итоговые книжные титулы и сводка похода
  const scholarVictoryState = {
    ...gearedState,
    phase: 'reading' as const,
    clues: ['Улика 1', 'Улика 2', 'Улика 3', 'Улика 4'],
    adventureMetrics: {
      enemiesDefeated: 3,
      checksPassed: 5,
      scrollsUsed: 1,
      fleesCount: 0,
    },
    currentParagraph: {
      number: 399,
      content: ['Победа!'],
      choices: [],
      isEnding: 'victory' as const,
    },
  };
  assert.equal(resolveHeroEndingTitle(scholarVictoryState).title, 'Хранитель древних тайн');
  assert.equal(buildEndingSummary(scholarVictoryState).cluesDiscovered, 4);

  const defeatState = {
    ...starterState,
    phase: 'gameover' as const,
    hero: {
      ...starterState.hero,
      stamina: { ...starterState.hero.stamina, current: 0 },
    },
  };
  assert.equal(resolveHeroEndingTitle(defeatState).title, 'Пал в подземельях');
});

test('Спецификация 007 (T080): черты врагов (armored, heavy_strike, regenerating, fire_vulnerable), бонус Фехтовальщика, побег и переброс Счастливчика', async () => {
  const {
    applyCombatScrollRound,
    attemptFleeCombat,
    canUseLuckyReroll,
    rerollLastCombatRound,
    rerollSkillOrLuckCheck,
  } = await import('./gameEngine');

  // 1. Бонус Фехтовальщика (+1 в 1-м раунде) и черта врага armored (обычный удар наносит 1 урон, удачный — 4)
  const { hero } = rollInitialHeroStats(createDiceQueueRng([4, 4, 4, 3]), 'duelist'); // Мастерство 10
  const armoredEnemy: Enemy = {
    id: 'iron-golem',
    name: 'Железный голем',
    skill: 8,
    stamina: 8,
    maxStamina: 8,
    trait: 'armored',
  };
  const combatArmored = initCombatState(armoredEnemy, 50);

  // Раунд 1: Герой 3+3=6 + 10 + 1 (Фехтовальщик) = 17; Враг 4+4=8 + 8 = 16 -> hero_hit, но armored снижает урон до 1!
  const r1 = resolveCombatRound(hero, combatArmored, createDiceQueueRng([3, 3, 4, 4]), {
    heroOrigin: 'duelist',
  });
  assert.equal(r1.roundResult.heroAttackStrength, 17);
  assert.equal(r1.roundResult.outcome, 'hero_hit');
  assert.equal(r1.roundResult.enemyDamageTaken, 1);
  assert.equal(r1.combat.enemy.stamina, 7);

  // Удачный выпад пробивает броню на полные 4 урона (1 уже нанесено -> ещё 3)
  const r1Luck = applyLuckInCombat(r1.hero, r1.combat, createDiceQueueRng([2, 2]));
  assert.equal(r1Luck.roundResult.enemyDamageTaken, 4);
  assert.equal(r1Luck.combat.enemy.stamina, 4);

  // Раунд 2: бонус Фехтовальщика больше не действует (3+3=6 + 10 = 16)
  const r2 = resolveCombatRound(r1Luck.hero, r1Luck.combat, createDiceQueueRng([3, 3, 4, 4]), {
    heroOrigin: 'duelist',
  });
  assert.equal(r2.roundResult.heroAttackStrength, 16);
  assert.equal(r2.roundResult.outcome, 'draw');

  // 2. Черты heavy_strike (3 урона врага, -1 щитом -> 2) и regenerating (+1 на 2-м раунде)
  const regenBoss: Enemy = {
    id: 'troll-brute',
    name: 'Тролль-берсерк',
    skill: 9,
    stamina: 10,
    maxStamina: 10,
    trait: 'heavy_strike',
  };
  const bossHit = resolveCombatRound(
    hero,
    initCombatState(regenBoss, 77),
    createDiceQueueRng([1, 1, 5, 5]),
  );
  assert.equal(bossHit.roundResult.outcome, 'enemy_hit');
  assert.equal(bossHit.roundResult.heroDamageTaken, 3);

  const regenTroll: Enemy = {
    id: 'swamp-troll',
    name: 'Болотный тролль',
    skill: 8,
    stamina: 8,
    maxStamina: 8,
    trait: 'regenerating',
  };
  const regenR1 = resolveCombatRound(
    hero,
    initCombatState(regenTroll, 88),
    createDiceQueueRng([3, 3, 2, 2]), // 16 vs 12 (+4 < 5): обычный удар на 2 урона -> 8 -> 6
  );
  const regenR2 = resolveCombatRound(
    regenR1.hero,
    regenR1.combat,
    createDiceQueueRng([3, 3, 2, 2]),
  ); // 6 -> 4, чётный раунд: +1 регенерация -> 5
  assert.equal(regenR2.roundResult.enemyRegenerated, 1);
  assert.equal(regenR2.combat.enemy.stamina, 5);

  // 3. fire_vulnerable: атакующий свиток наносит +2 дополнительного урона (4 + 2 = 6)
  const dryadState = applyParagraphEffects(
    {
      ...createInitialGameState(undefined, createDiceQueueRng([4, 4, 4, 3])),
      phase: 'combat' as const,
      combat: initCombatState(
        {
          id: 'treant',
          name: 'Сухой энтовый страж',
          skill: 8,
          stamina: 8,
          maxStamina: 8,
          trait: 'fire_vulnerable',
        },
        99,
      ),
    },
    { itemsAdded: ['Свиток Огненного Копья'] },
  );
  const afterFireScroll = applyCombatScrollRound(dryadState, 'Свиток Огненного Копья');
  assert.equal(afterFireScroll.combat?.history[0]?.enemyDamageTaken, 6);
  assert.equal(afterFireScroll.combat?.enemy.stamina, 2);
  assert.equal(afterFireScroll.adventureMetrics?.scrollsUsed, 1);

  // 4. Побег из боя: блокируется при canFlee: false, иначе -2 Выносливости и статус 'fled'
  const noFleeState = {
    ...dryadState,
    combat: initCombatState({ ...regenBoss, canFlee: false }, 120),
  };
  const blockedFlee = attemptFleeCombat(noFleeState);
  assert.equal(blockedFlee.combat?.status, 'ongoing');

  const safeFlee = attemptFleeCombat(afterFireScroll);
  assert.equal(safeFlee.combat?.status, 'fled');
  assert.equal(safeFlee.hero.stamina.current, afterFireScroll.hero.stamina.current - 2);
  assert.equal(safeFlee.adventureMetrics?.fleesCount, 1);

  // 5. Талант Счастливчика: одноразовый переброс проверки и раунда боя
  const luckyState0 = {
    ...createInitialGameState(undefined, createDiceQueueRng([4, 4, 4, 1]), 'lucky_rogue'), // Удача 7
    phase: 'reading' as const,
  };
  assert.equal(canUseLuckyReroll(luckyState0), true);

  // Проваливаем Удачу (6+6=12 > 7 -> Удача падает до 6)
  const failedLuck = testLuck(luckyState0.hero, createDiceQueueRng([6, 6]));
  assert.equal(failedLuck.result.success, false);
  const stateAfterFailedLuck = {
    ...luckyState0,
    hero: failedLuck.hero,
    lastCheckResult: failedLuck.result,
  };

  // Переброс Удачи: восстанавливает потраченную на провале 1 ед. Удачи (6 -> 7) перед новым броском 2+2=4 <= 7!
  const rerolledLuck = rerollSkillOrLuckCheck(
    stateAfterFailedLuck,
    'luck',
    createDiceQueueRng([2, 2]),
  );
  assert.ok(rerolledLuck);
  assert.equal(rerolledLuck.outcome.result.success, true);
  assert.equal(rerolledLuck.state.hero.luck.current, 6);
  assert.equal(rerolledLuck.state.originAbilityUsed, true);
  assert.equal(canUseLuckyReroll(rerolledLuck.state), false);

  // Переброс раунда боя: свежий Счастливчик откатывает неудачный удар и перебрасывает раунд
  const luckyCombatStart = {
    ...luckyState0,
    phase: 'combat' as const,
    combat: initCombatState(regenTroll, 150),
  };
  const badRound = resolveCombatRound(
    luckyCombatStart.hero,
    luckyCombatStart.combat!,
    createDiceQueueRng([1, 1, 6, 6]),
    { heroOrigin: 'lucky_rogue' },
  );
  const stateWithBadRound = {
    ...luckyCombatStart,
    hero: badRound.hero,
    combat: badRound.combat,
  };
  const rerolledCombat = rerollLastCombatRound(
    stateWithBadRound,
    createDiceQueueRng([6, 6, 1, 1]),
  );
  assert.ok(rerolledCombat);
  assert.equal(rerolledCombat.resolution.roundResult.outcome, 'hero_hit');
  assert.equal(rerolledCombat.state.hero.stamina.current, luckyCombatStart.hero.stamina.current);
  assert.equal(rerolledCombat.state.originAbilityUsed, true);
});

test('pickRandomHeroOrigin равномерно выбирает одно из 4 стартовых происхождений героя', () => {
  const picked = new Set([
    pickRandomHeroOrigin(() => 0.05),
    pickRandomHeroOrigin(() => 0.3),
    pickRandomHeroOrigin(() => 0.6),
    pickRandomHeroOrigin(() => 0.9),
  ]);
  assert.equal(picked.size, 4);
});

test('Спецификация 008 (T089, T092, T093): реестр offlineBooks и универсальный валидатор графа validateOfflineBookGraph', async () => {
  const {
    OFFLINE_BOOKS,
    OFFLINE_BOOK_BADGE_CONTEXT,
    getOfflineBookById,
    getOfflineBookParagraph,
    isRegisteredOfflineBookPassport,
    listOfflineBookMetadata,
    toQuestPassportFromOfflineBook,
  } = await import('../data/offlineBooks/registry');
  const { validateOfflineBookGraph } = await import('./offlineBookValidator');

  assert.equal(
    OFFLINE_BOOK_BADGE_CONTEXT,
    'ПОЛНАЯ ОФФЛАЙН-КНИГА • БЕЗ КЛЮЧА И ИНТЕРНЕТА',
  );

  function buildSyntheticValidBook(): import('../types/game').OfflineBookDefinition {
    const paragraphsMap: Record<number, import('../types/game').StoryParagraph> = {};

    // Главный позвоночник 1..59 (длина от § 1 до § 60 = 59 шагов)
    for (let i = 1; i <= 59; i += 1) {
      const choices: ParagraphChoice[] = [
        {
          id: `c-${i}-next`,
          text: `Перейти дальше к § ${i + 1}`,
          targetParagraph: i + 1,
          type: 'normal',
        },
      ];

      // 3 двухшаговые ловушки с проверкой Удачи/Мастерства (в § 10 -> 67, § 12 -> 68, § 14 -> 69)
      if (i === 10 || i === 12 || i === 14) {
        choices[0] = {
          id: `c-${i}-trap-check`,
          text: 'Осторожно обойти подозрительную плиту',
          targetParagraph: i + 1,
          failureTargetParagraph: i === 10 ? 67 : i === 12 ? 68 : 69,
          type: i === 12 ? 'skill_check' : 'luck_check',
        };
      }

      // Ветвления на крупные побочные маршруты (охватывающие § 70..430)
      if (i === 20) {
        choices.push({
          id: 'c-branch-a',
          text: 'Свернуть на восточный тракт',
          targetParagraph: 70,
          type: 'normal',
        });
      }
      if (i === 25) {
        choices.push({
          id: 'c-branch-b',
          text: 'Спуститься в подземелье акведука',
          targetParagraph: 191,
          type: 'normal',
        });
      }
      if (i === 30) {
        choices.push({
          id: 'c-branch-c',
          text: 'Проникнуть через заброшенную башню',
          targetParagraph: 311,
          type: 'normal',
        });
      }
      if (i === 50) {
        choices.push({
          id: 'c-50-item-key',
          text: 'Отпереть старую дверь ржавым ключом',
          targetParagraph: 51,
          type: 'item_required',
          requiredItem: 'Предмет-1',
          hiddenWhenLocked: true,
        });
      }
      if (i === 51) {
        choices.push({
          id: 'c-51-item-consume',
          text: 'Взломать засов отмычкой',
          targetParagraph: 52,
          type: 'item_required',
          requiredItem: 'Предмет-2',
          hiddenWhenLocked: true,
          consumedItems: ['Предмет-2'],
        });
      }
      if (i === 52) {
        choices.push({
          id: 'c-52-item-target-remove',
          text: 'Перебросить верёвку через провал',
          targetParagraph: 53,
          type: 'item_required',
          requiredItem: 'Предмет-3',
          hiddenWhenLocked: true,
        });
      }
      if (i === 53) {
        choices.push({
          id: 'c-53-item-lantern',
          text: 'Осветить нишу походным фонарём',
          targetParagraph: 54,
          type: 'item_required',
          requiredItem: 'Предмет-4',
          hiddenWhenLocked: true,
        });
      }
      if (i === 54) {
        choices.push({
          id: 'c-54-item-scroll',
          text: 'Прочесть рунный свиток у барельефа',
          targetParagraph: 55,
          type: 'item_required',
          requiredItem: 'Предмет-5',
          hiddenWhenLocked: true,
        });
      }
      if (i === 55) {
        choices.push({
          id: 'c-55-clue',
          text: 'Назвать кодовое слово «Пепел-5»',
          targetParagraph: 56,
          type: 'clue_required',
          requiredClue: 'Улика-5',
        });
      }

      const enemyTraits = [
        'armored',
        'heavy_strike',
        'regenerating',
        'fire_vulnerable',
      ] as const;

      const enemy =
        i >= 31 && i <= 38
          ? {
              id: `enemy-${i}`,
              name: `Страж ${i}`,
              skill: 7,
              stamina: 6,
              maxStamina: 6,
              trait: enemyTraits[(i - 31) % 4],
              fleeTargetParagraph: i + 1,
            }
          : i === 59
            ? {
                id: 'final-boss-59',
                name: 'Владыка Забытых Врат',
                skill: 10,
                stamina: 12,
                maxStamina: 12,
                trait: 'heavy_strike' as const,
                weaknessClue: 'Улика-1',
                canFlee: false,
              }
            : undefined;

      const cluesAdded = i >= 2 && i <= 11 ? [`Улика-${i - 1}`] : undefined;
      const itemsAdded = i >= 2 && i <= 6 ? [`Предмет-${i - 1}`] : undefined;
      const itemsRemoved = i === 53 ? ['Предмет-3'] : undefined;
      const worldAnchorsAdded =
        i === 4
          ? ['Цитадель Забытых Врат', 'Хранитель Теней']
          : i === 45
            ? ['Тайна капитана стражи']
            : undefined;
      const effects =
        cluesAdded || itemsAdded || itemsRemoved || worldAnchorsAdded
          ? {
              ...(cluesAdded ? { cluesAdded } : {}),
              ...(itemsAdded ? { itemsAdded } : {}),
              ...(itemsRemoved ? { itemsRemoved } : {}),
              ...(worldAnchorsAdded ? { worldAnchorsAdded } : {}),
            }
          : undefined;

      paragraphsMap[i] = {
        number: i,
        title: `Глава ${i}`,
        content: [`События параграфа ${i}.`],
        ...(i === 1
          ? { illustrationUrl: '/engravings/engraving-01.jpg' }
          : i === 35
            ? { illustrationUrl: '/engravings/engraving-02.jpg' }
            : {}),
        ...(effects ? { effects } : {}),
        ...(enemy ? { enemy, victoryTargetParagraph: i + 1 } : {}),
        choices,
      };
    }

    // Кульминационный узел § 60 (шаг 59) -> 6 финалов на шаге 60
    paragraphsMap[60] = {
      number: 60,
      title: 'Развязка',
      content: ['Перед вами финальный выбор.'],
      choices: [
        { id: 'c60-v1', text: 'Победа 1', targetParagraph: 61, type: 'normal' },
        { id: 'c60-v2', text: 'Победа 2', targetParagraph: 62, type: 'normal' },
        {
          id: 'c60-v3-clue',
          text: 'Истинная триумфальная победа',
          targetParagraph: 63,
          type: 'clue_required',
          requiredClue: 'Улика-1',
        },
        { id: 'c60-d1', text: 'Провал 1', targetParagraph: 64, type: 'normal' },
        { id: 'c60-d2', text: 'Провал 2', targetParagraph: 65, type: 'normal' },
        { id: 'c60-d3', text: 'Провал 3', targetParagraph: 66, type: 'normal' },
      ],
    };

    for (const vNum of [61, 62, 63]) {
      paragraphsMap[vNum] = {
        number: vNum,
        title: `Победа ${vNum}`,
        content: ['Вы одержали победу.'],
        illustrationUrl: '/engravings/ending-victory.jpg',
        choices: [],
        isEnding: 'victory',
        endingCause: 'victory',
      };
    }

    for (const dNum of [64, 65, 66]) {
      paragraphsMap[dNum] = {
        number: dNum,
        title: `Провал ${dNum}`,
        content: ['Кульминационный провал.'],
        illustrationUrl: '/engravings/ending-defeat.jpg',
        choices: [],
        isEnding: 'defeat',
        endingCause: 'defeat',
      };
    }

    // 3 ранние ловушки (67, 68, 69)
    for (const trapNum of [67, 68, 69]) {
      paragraphsMap[trapNum] = {
        number: trapNum,
        title: `Ловушка ${trapNum}`,
        content: ['Предупреждение было проигнорировано — ловушка сработала.'],
        illustrationUrl: '/engravings/ending-trap.jpg',
        choices: [],
        isEnding: 'defeat',
        endingCause: 'trap',
      };
    }

    // 3 длинных побочных маршрута (70..190 -> 58, 191..310 -> 58, 311..430 -> 59) + 26 сносок loreNote
    const addSideChain = (start: number, end: number, rejoin: number) => {
      for (let i = start; i <= end; i += 1) {
        const next = i < end ? i + 1 : rejoin;
        paragraphsMap[i] = {
          number: i,
          title: `Маршрут § ${i}`,
          content: [`Побочная сцена ${i}.`],
          ...(i >= 70 && i <= 95
            ? { loreNote: { title: `Архив № ${i}`, text: 'Запись из хроники.' } }
            : {}),
          choices: [
            {
              id: `c-${i}`,
              text: `Двигаться к § ${next}`,
              targetParagraph: next,
              type: 'normal',
            },
          ],
        };
      }
    };

    addSideChain(70, 190, 58);
    addSideChain(191, 310, 58);
    addSideChain(311, 430, 59);

    return {
      id: 'synthetic-offline-01',
      title: 'Тестовый фолиант',
      subtitle: 'Синтетический том',
      synopsis: 'Автономная тестовая книга-игра.',
      coverImage: '/covers/black-fortress.jpg',
      handsCoverImage: '/covers/black-fortress-hands.jpg',
      paragraphsCount: 430,
      estimatedSteps: '55–80 шагов',
      paragraphsMap,
    };
  }

  // 1. Базовая проверка валидного синтетического графа на 430 параграфов и хелперов реестра
  const validBook = buildSyntheticValidBook();
  const validReport = validateOfflineBookGraph(validBook, { enforceLiteraryVolume: false });
  assert.equal(validReport.valid, true, `Ошибки валидного графа: ${validReport.errors.join(' | ')}`);
  assert.equal(validReport.stats.paragraphsCount, 430);
  assert.equal(validReport.stats.reachableCount, 430);
  assert.equal(validReport.stats.victoryEndings.length, 3);
  assert.equal(validReport.stats.culminationDefeatEndings.length, 3);
  assert.equal(validReport.stats.trapEndings.length, 3);
  assert.deepEqual(validReport.stats.culminationDepthRange, { min: 60, max: 60 });
  assert.equal(validReport.stats.finalBossParagraph, 59);
  assert.deepEqual(validReport.stats.bossBypassVictoryEndings, []);
  assert.equal(validReport.stats.totalCombats, 9);
  assert.equal(validReport.stats.missingEnemyTraits.length, 0);
  assert.equal(validReport.stats.totalLoreNotes, 26);
  assert.equal(validReport.stats.totalItemChoices, 5);
  assert.equal(validReport.stats.totalItemConsumptions, 2);
  assert.equal(validReport.stats.unobtainableRequiredItems.length, 0);
  assert.equal(validReport.stats.paragraphsWithoutOpenChoice.length, 0);
  assert.equal(validReport.stats.startWorldAnchorsCount, 0);
  assert.equal(validReport.stats.act1WorldAnchorsCount, 2);
  assert.equal(validReport.stats.totalUniqueWorldAnchors, 3);

  const syntheticBooks = [validBook] as const;
  assert.equal(getOfflineBookById('synthetic-offline-01', syntheticBooks)?.title, 'Тестовый фолиант');
  assert.equal(getOfflineBookParagraph('synthetic-offline-01', 60, syntheticBooks)?.number, 60);
  assert.equal(getOfflineBookParagraph('synthetic-offline-01', 999, syntheticBooks), null);
  const passport = toQuestPassportFromOfflineBook(listOfflineBookMetadata(syntheticBooks)[0]!);
  assert.equal(passport.offlineBookId, 'synthetic-offline-01');
  assert.equal(isRegisteredOfflineBookPassport(passport, syntheticBooks), true);
  assert.equal(isRegisteredOfflineBookPassport(DEFAULT_QUEST_PRESETS[0], syntheticBooks), false);

  // 2. Негативный тест: битая ссылка, остров и тупик без isEnding
  const brokenBook = buildSyntheticValidBook();
  const brokenMap = { ...brokenBook.paragraphsMap };
  brokenMap[5] = {
    ...brokenMap[5]!,
    choices: [{ id: 'broken', text: 'В пустоту', targetParagraph: 999, type: 'normal' }],
  };
  brokenMap[430] = {
    ...brokenMap[430]!,
    choices: [], // тупик без isEnding
  };
  const brokenReport = validateOfflineBookGraph({ ...brokenBook, paragraphsMap: brokenMap });
  assert.equal(brokenReport.valid, false);
  assert.ok(brokenReport.stats.brokenTargets.length > 0);
  assert.ok(brokenReport.stats.deadEndParagraphs.includes(430));

  // 3. Негативный тест: нехватка черты врага, внешний URL гравюры и слепая ловушка из § 1
  const badTraitsBook = buildSyntheticValidBook();
  const badTraitsMap = { ...badTraitsBook.paragraphsMap };
  badTraitsMap[34] = {
    ...badTraitsMap[34]!,
    enemy: { ...badTraitsMap[34]!.enemy!, trait: 'armored' }, // удалили последнюю fire_vulnerable? (38 тоже fire_vulnerable, удалим и её)
  };
  badTraitsMap[38] = {
    ...badTraitsMap[38]!,
    enemy: { ...badTraitsMap[38]!.enemy!, trait: 'armored' },
    illustrationUrl: 'https://example.com/evil.jpg',
  };
  badTraitsMap[1] = {
    ...badTraitsMap[1]!,
    choices: [
      ...badTraitsMap[1]!.choices,
      { id: 'c1-blind', text: 'Прямо в яму', targetParagraph: 67, type: 'normal' },
    ],
  };
  const badTraitsReport = validateOfflineBookGraph({ ...badTraitsBook, paragraphsMap: badTraitsMap });
  assert.equal(badTraitsReport.valid, false);
  assert.ok(badTraitsReport.stats.missingEnemyTraits.includes('fire_vulnerable'));
  assert.equal(badTraitsReport.stats.externalIllustrationUrls.length, 1);
  assert.ok(badTraitsReport.errors.some((e) => e.includes('§ 1')));

  // 4. Негативный тест: требуемая улика выдаётся ПОСЛЕ проверки (или отсутствует)
  const lateClueBook = buildSyntheticValidBook();
  const lateClueMap = { ...lateClueBook.paragraphsMap };
  // Убираем выдачу Улики-5 с § 6 и переносим на § 61 (после проверки § 55!)
  lateClueMap[6] = { ...lateClueMap[6]!, effects: undefined };
  lateClueMap[61] = { ...lateClueMap[61]!, effects: { cluesAdded: ['Улика-5'] } };
  const lateClueReport = validateOfflineBookGraph({ ...lateClueBook, paragraphsMap: lateClueMap });
  assert.equal(lateClueReport.valid, false);
  assert.ok(lateClueReport.stats.unobtainableRequiredClues.some((msg) => msg.includes('Улика-5')));

  // 5. Негативный тест: меньше 420 параграфов и < 25 сносок loreNote
  const smallMap: Record<number, import('../types/game').StoryParagraph> = {};
  for (let i = 1; i <= 10; i += 1) {
    smallMap[i] = validBook.paragraphsMap[i]!;
  }
  const smallReport = validateOfflineBookGraph({
    ...validBook,
    paragraphsCount: 10,
    paragraphsMap: smallMap,
  });
  assert.equal(smallReport.valid, false);
  assert.ok(smallReport.errors.some((e) => e.includes('420..500')));
  assert.ok(smallReport.errors.some((e) => e.includes('loreNote')));

  // 5b. Негативный тест: отсутствие канонических гравюр исхода на ловушке, провале или победе
  const missingOutcomeArtBook = buildSyntheticValidBook();
  const missingOutcomeArtMap = { ...missingOutcomeArtBook.paragraphsMap };
  missingOutcomeArtMap[61] = {
    ...missingOutcomeArtMap[61]!,
    illustrationUrl: '/engravings/engraving-01.jpg',
  };
  missingOutcomeArtMap[67] = {
    ...missingOutcomeArtMap[67]!,
    illustrationUrl: undefined,
  };
  const missingOutcomeReport = validateOfflineBookGraph({
    ...missingOutcomeArtBook,
    paragraphsMap: missingOutcomeArtMap,
  });
  assert.equal(missingOutcomeReport.valid, false);
  assert.equal(missingOutcomeReport.stats.missingOutcomeEngravings.length, 2);

  // 5c. Негативный тест: спойлер якорей на § 1, отсутствие якоря в глубине Акта I и отсутствие отложенного якоря
  const spoilerBook = buildSyntheticValidBook();
  const spoilerMap = { ...spoilerBook.paragraphsMap };
  spoilerMap[1] = {
    ...spoilerMap[1]!,
    effects: {
      worldAnchorsAdded: ['Якорь 1', 'Якорь 2', 'Спойлер-предатель на § 1'],
    },
  };
  spoilerMap[4] = {
    ...spoilerMap[4]!,
    effects: {
      ...spoilerMap[4]!.effects,
      worldAnchorsAdded: undefined,
    },
  };
  spoilerMap[45] = {
    ...spoilerMap[45]!,
    effects: undefined,
  };
  const spoilerReport = validateOfflineBookGraph({
    ...spoilerBook,
    paragraphsMap: spoilerMap,
  });
  assert.equal(spoilerReport.valid, false);
  assert.equal(spoilerReport.stats.startWorldAnchorsCount, 3);
  assert.equal(spoilerReport.stats.act1WorldAnchorsCount, 0);
  assert.equal(spoilerReport.stats.delayedWorldAnchorsCount, 0);
  assert.ok(spoilerReport.errors.some((e) => e.includes('спойлер')));
  assert.ok(spoilerReport.errors.some((e) => e.includes('глубине Акта I')));
  assert.ok(spoilerReport.errors.some((e) => e.includes('отложенные тайные якоря')));

  // 5d. Спецификация 010: недостижимый предмет, скрытый выбор без открытого выхода и нарушение квоты предметов/расхода
  const lateItemBook = buildSyntheticValidBook();
  const lateItemMap = { ...lateItemBook.paragraphsMap };
  lateItemMap[2] = {
    ...lateItemMap[2]!,
    effects: { cluesAdded: ['Улика-1'] }, // убрали выдачу Предмета-1 до § 50
  };
  lateItemMap[61] = {
    ...lateItemMap[61]!,
    effects: { itemsAdded: ['Предмет-1'] }, // выдача только ПОСЛЕ проверки
  };
  const lateItemReport = validateOfflineBookGraph({
    ...lateItemBook,
    paragraphsMap: lateItemMap,
  });
  assert.equal(lateItemReport.valid, false);
  assert.ok(
    lateItemReport.stats.unobtainableRequiredItems.some((msg) => msg.includes('Предмет-1')),
  );

  const noOpenBook = buildSyntheticValidBook();
  const noOpenMap = { ...noOpenBook.paragraphsMap };
  noOpenMap[50] = {
    ...noOpenMap[50]!,
    choices: noOpenMap[50]!.choices.filter((choice) => choice.hiddenWhenLocked),
  };
  const noOpenReport = validateOfflineBookGraph({
    ...noOpenBook,
    paragraphsMap: noOpenMap,
  });
  assert.equal(noOpenReport.valid, false);
  assert.ok(noOpenReport.stats.paragraphsWithoutOpenChoice.includes(50));

  const lowQuotaBook = buildSyntheticValidBook();
  const lowQuotaMap = { ...lowQuotaBook.paragraphsMap };
  lowQuotaMap[54] = {
    ...lowQuotaMap[54]!,
    choices: lowQuotaMap[54]!.choices.filter((choice) => choice.type !== 'item_required'),
  };
  lowQuotaMap[51] = {
    ...lowQuotaMap[51]!,
    choices: lowQuotaMap[51]!.choices.map((choice) =>
      choice.id === 'c-51-item-consume' ? { ...choice, consumedItems: undefined } : choice,
    ),
  };
  const lowQuotaReport = validateOfflineBookGraph({
    ...lowQuotaBook,
    paragraphsMap: lowQuotaMap,
  });
  assert.equal(lowQuotaReport.valid, false);
  assert.equal(lowQuotaReport.stats.totalItemChoices, 4);
  assert.equal(lowQuotaReport.stats.totalItemConsumptions, 1);

  // 5e. Спецификация 011: платный софтлок, goldDelta < 0 без requiredGold, consumedGold > requiredGold, недостижимая цена и предупреждение о дубле выкладки
  const paidSoftlockBook = buildSyntheticValidBook();
  const paidSoftlockMap = { ...paidSoftlockBook.paragraphsMap };
  paidSoftlockMap[48] = {
    ...paidSoftlockMap[48]!,
    choices: [
      {
        id: 'c-48-only-paid',
        text: 'Оплатить паром',
        targetParagraph: 49,
        type: 'normal',
        requiredGold: 5,
      },
    ],
  };
  const paidSoftlockReport = validateOfflineBookGraph({
    ...paidSoftlockBook,
    paragraphsMap: paidSoftlockMap,
  });
  assert.equal(paidSoftlockReport.valid, false);
  assert.ok(paidSoftlockReport.stats.paragraphsWithoutFreeChoice.includes(48));

  const missingPriceBook = buildSyntheticValidBook();
  const missingPriceMap = { ...missingPriceBook.paragraphsMap };
  missingPriceMap[49] = {
    ...missingPriceMap[49]!,
    effects: { goldDelta: -4 },
  };
  missingPriceMap[48] = {
    ...missingPriceMap[48]!,
    choices: [
      {
        id: 'c-48-free-to-spend',
        text: 'Войти в лавку бесплатно',
        targetParagraph: 49,
        type: 'normal',
      },
      {
        id: 'c-48-bad-consumed',
        text: 'Заплатить больше порога',
        targetParagraph: 50,
        type: 'normal',
        requiredGold: 2,
        consumedGold: 5,
      },
    ],
  };
  const missingPriceReport = validateOfflineBookGraph({
    ...missingPriceBook,
    paragraphsMap: missingPriceMap,
  });
  assert.equal(missingPriceReport.valid, false);
  assert.ok(missingPriceReport.stats.inconsistentGoldPricing.length >= 2);

  const unaffordableBook = buildSyntheticValidBook();
  const unaffordableMap = { ...unaffordableBook.paragraphsMap };
  unaffordableMap[47] = {
    ...unaffordableMap[47]!,
    choices: [
      ...unaffordableMap[47]!.choices,
      {
        id: 'c-47-too-expensive',
        text: 'Выкупить золотую корону',
        targetParagraph: 48,
        type: 'normal',
        requiredGold: 99,
      },
    ],
  };
  const unaffordableReport = validateOfflineBookGraph({
    ...unaffordableBook,
    paragraphsMap: unaffordableMap,
  });
  assert.equal(unaffordableReport.valid, false);
  assert.ok(
    unaffordableReport.stats.unaffordableGoldChoices.some((msg) =>
      msg.includes('c-47-too-expensive'),
    ),
  );

  const starterDupBook = buildSyntheticValidBook();
  const starterDupMap = { ...starterDupBook.paragraphsMap };
  starterDupMap[15] = {
    ...starterDupMap[15]!,
    effects: { itemsAdded: ['Меч'] },
  };
  const starterDupReport = validateOfflineBookGraph(
    {
      ...starterDupBook,
      paragraphsMap: starterDupMap,
    },
    { enforceLiteraryVolume: false },
  );
  assert.equal(starterDupReport.valid, true);
  assert.ok(starterDupReport.warnings.some((w) => w.includes('Меч')));

  // 6. Автоматическая валидация всех книг, подключённых в реестре OFFLINE_BOOKS
  for (const registeredBook of OFFLINE_BOOKS) {
    const report = validateOfflineBookGraph(registeredBook);
    assert.equal(
      report.valid,
      true,
      `Офлайн-книга «${registeredBook.id}» не прошла проверку графа: ${report.errors.join(' | ')}`,
    );
    assert.equal(report.warnings.length, 0);
    if (registeredBook.id === 'black-fortress-offline') {
      assert.equal(report.stats.totalGoldChoices, 2);
    }
  }
});

test('Спецификация 006 § 5 & Спецификация 008 & 013: универсальные и морские гравюры исходов, расписание финалов и 3 некролога боевой гибели', async () => {
  const {
    BUILTIN_PARAGRAPH_ENGRAVINGS,
    MARITIME_OUTCOME_ENGRAVINGS,
    OUTCOME_ENGRAVINGS,
    UNIVERSAL_COMBAT_NECROLOGUES,
    buildCombatDefeatNecrologue,
    evaluateParagraphIllustrationSchedule,
    pickNextBuiltinEngraving,
    resolveOutcomeEngraving,
    resolveOutcomeEngravingKind,
    resolveOutcomeEngravingTheme,
  } = await import('./gameEngine');

  // 1. Все 4 классические и 4 морские гравюры исходов изолированы от обычного пула engraving-01..22
  assert.equal(BUILTIN_PARAGRAPH_ENGRAVINGS.length, 22);
  const outcomeUrls = new Set([
    ...Object.values(OUTCOME_ENGRAVINGS).map((e) => e.url),
    ...Object.values(MARITIME_OUTCOME_ENGRAVINGS).map((e) => e.url),
  ]);
  assert.deepEqual(
    [...outcomeUrls].sort(),
    [
      '/engravings/ending-combat.jpg',
      '/engravings/ending-defeat.jpg',
      '/engravings/ending-sea-combat.jpg',
      '/engravings/ending-sea-defeat.jpg',
      '/engravings/ending-sea-trap.jpg',
      '/engravings/ending-sea-victory.jpg',
      '/engravings/ending-trap.jpg',
      '/engravings/ending-victory.jpg',
    ],
  );
  for (const item of BUILTIN_PARAGRAPH_ENGRAVINGS) {
    assert.equal(outcomeUrls.has(item.url), false);
  }
  const pickedNormal = pickNextBuiltinEngraving(
    { number: 12, title: 'Сработавшая ловушка', content: ['Сломанный клинок и поражение.'] },
    [],
  );
  assert.equal(outcomeUrls.has(pickedNormal.url), false);

  // 2. Расписание иллюстраций обязательно срабатывает на финалах
  const endingSchedule = evaluateParagraphIllustrationSchedule({
    paragraphNumber: 210,
    isEnding: 'defeat',
    currentStepsRemaining: 9,
    previousAct: 2,
    nextAct: 2,
  });
  assert.equal(endingSchedule.shouldGenerate, true);
  assert.equal(endingSchedule.forceMajorEvent, false);

  // 3. Семантический и тематический выбор гравюры исхода
  assert.equal(
    resolveOutcomeEngravingKind({ isEnding: 'victory', title: '', content: [] }),
    'victory',
  );
  assert.equal(
    resolveOutcomeEngravingKind({ isEnding: 'defeat', endingCause: 'trap', title: '', content: [] }),
    'trap',
  );
  assert.equal(
    resolveOutcomeEngravingKind({ isEnding: 'defeat', endingCause: 'combat_defeat', title: '', content: [] }),
    'combat_defeat',
  );
  assert.equal(
    resolveOutcomeEngravingKind({ isEnding: 'defeat', endingCause: 'defeat', title: '', content: [] }),
    'story_defeat',
  );
  assert.equal(resolveOutcomeEngraving('trap').url, '/engravings/ending-trap.jpg');
  assert.equal(resolveOutcomeEngraving('combat_defeat').url, '/engravings/ending-combat.jpg');
  assert.equal(resolveOutcomeEngraving('story_defeat').url, '/engravings/ending-defeat.jpg');
  assert.equal(resolveOutcomeEngraving('victory').url, '/engravings/ending-victory.jpg');

  assert.equal(
    resolveOutcomeEngravingTheme({
      id: 'iron-tide-offline',
      offlineBookId: 'iron-tide-offline',
      title: 'Архипелаг Железного Прилива',
      premise: 'Погружение на батискафе к затонувшей верфи',
    }),
    'maritime',
  );
  assert.equal(resolveOutcomeEngraving('trap', 'maritime').url, '/engravings/ending-sea-trap.jpg');
  assert.equal(resolveOutcomeEngraving('combat_defeat', 'maritime').url, '/engravings/ending-sea-combat.jpg');
  assert.equal(resolveOutcomeEngraving('story_defeat', 'maritime').url, '/engravings/ending-sea-defeat.jpg');
  assert.equal(resolveOutcomeEngraving('victory', 'maritime').url, '/engravings/ending-sea-victory.jpg');

  // 4. 3 универсальных параграфа-некролога для гибели в бою и при отступлении
  assert.equal(UNIVERSAL_COMBAT_NECROLOGUES.length, 3);
  const duelDefeat = buildCombatDefeatNecrologue(
    {
      enemy: { id: 'e1', name: 'Болотный тролль', skill: 8, stamina: 5, maxStamina: 10 },
      round: 2,
      history: [
        {
          round: 2,
          heroRoll: [1, 2],
          heroAttackStrength: 10,
          enemyRoll: [6, 5],
          enemyAttackStrength: 19,
          outcome: 'enemy_hit',
          heroDamageTaken: 2,
          enemyDamageTaken: 0,
          summary: 'Противник нанёс вам смертельный удар.',
        },
      ],
      canTestLuckThisRound: false,
      status: 'defeat',
      victoryTargetParagraph: 45,
    },
    34,
    { illustrationUrl: OUTCOME_ENGRAVINGS.combat_defeat.url },
  );
  assert.equal(duelDefeat.isEnding, 'defeat');
  assert.equal(duelDefeat.endingCause, 'combat_defeat');
  assert.equal(duelDefeat.illustrationUrl, '/engravings/ending-combat.jpg');
  assert.ok(duelDefeat.content.join(' ').includes('Болотный тролль'));
  assert.equal(duelDefeat.choices.length, 0);

  const fleeDefeat = buildCombatDefeatNecrologue(
    {
      enemy: { id: 'e2', name: 'Гарпия', skill: 7, stamina: 6, maxStamina: 6 },
      round: 1,
      history: [
        {
          round: 1,
          heroRoll: [1, 1],
          heroAttackStrength: 0,
          enemyRoll: [1, 1],
          enemyAttackStrength: 0,
          outcome: 'enemy_hit',
          heroDamageTaken: 2,
          enemyDamageTaken: 0,
          summary: 'Раунд 1: Вы попытались отступить, но удар вдогонку (-2 Выносливости) оказался роковым!',
        },
      ],
      canTestLuckThisRound: false,
      status: 'defeat',
      victoryTargetParagraph: 50,
    },
    40,
  );
  assert.equal(fleeDefeat.title, 'Роковое отступление');
  assert.ok(fleeDefeat.content.join(' ').includes('Гарпия'));
  assert.equal(fleeDefeat.endingCause, 'combat_defeat');
});

test('Спецификация 010 (T119): скрытые выборы isChoiceVisible, getVisibleParagraphChoices и applyChoiceItemConsumption', () => {
  const baseState = createInitialGameState(
    DEFAULT_QUEST_PRESETS[0],
    createDiceQueueRng([4, 4, 4, 4, 4, 4]),
  );

  const openChoice: ParagraphChoice = {
    id: 'open-1',
    text: 'Пройти по главному коридору',
    targetParagraph: 12,
    type: 'normal',
  };
  const visibleLockedChoice: ParagraphChoice = {
    id: 'visible-locked-item',
    text: 'Взломать железную дверь',
    targetParagraph: 15,
    type: 'item_required',
    requiredItem: 'Кованый ключ',
  };
  const hiddenItemChoice: ParagraphChoice = {
    id: 'hidden-item',
    text: 'Отомкнуть потайной люк',
    targetParagraph: 24,
    type: 'item_required',
    requiredItem: 'Отмычка старого стражника',
    hiddenWhenLocked: true,
    consumedItems: ['Отмычка старого стражника'],
  };
  const hiddenClueChoice: ParagraphChoice = {
    id: 'hidden-clue',
    text: 'Шепнуть тайный отзыв',
    targetParagraph: 31,
    type: 'clue_required',
    requiredClue: 'Лунная печать',
    hiddenWhenLocked: true,
  };

  // Без предмета и улики скрытые варианты полностью отсутствуют, а нескрытый заблокированный остаётся видимым
  assert.equal(isChoiceVisible(baseState, openChoice), true);
  assert.equal(isChoiceVisible(baseState, visibleLockedChoice), true);
  assert.equal(isChoiceVisible(baseState, hiddenItemChoice), false);
  assert.equal(isChoiceVisible(baseState, hiddenClueChoice), false);
  assert.deepEqual(
    getVisibleParagraphChoices(baseState, [
      openChoice,
      visibleLockedChoice,
      hiddenItemChoice,
      hiddenClueChoice,
    ]).map((choice) => choice.id),
    ['open-1', 'visible-locked-item'],
  );

  // С предметом (проверка без учёта регистра и ё/е) и уликой скрытые выборы раскрываются
  const unlockedState = {
    ...baseState,
    inventory: [
      ...baseState.inventory,
      { id: 'item-lockpick', name: 'отмычка старого стражника', description: 'Тонкий инструмент' },
    ],
    clues: ['лунная печать'],
  };
  assert.equal(isChoiceVisible(unlockedState, hiddenItemChoice), true);
  assert.equal(isChoiceVisible(unlockedState, hiddenClueChoice), true);
  assert.deepEqual(
    getVisibleParagraphChoices(unlockedState, [
      openChoice,
      visibleLockedChoice,
      hiddenItemChoice,
      hiddenClueChoice,
    ]).map((choice) => choice.id),
    ['open-1', 'visible-locked-item', 'hidden-item', 'hidden-clue'],
  );

  // Выбор без consumedItems не меняет ссылку на состояние
  assert.equal(applyChoiceItemConsumption(unlockedState, openChoice), unlockedState);

  // Выбор с consumedItems удаляет только указанный предмет, не затрагивая остальные
  const afterConsume = applyChoiceItemConsumption(unlockedState, hiddenItemChoice);
  assert.notEqual(afterConsume, unlockedState);
  assert.equal(
    afterConsume.inventory.some((item) => item.id === 'item-lockpick'),
    false,
  );
  assert.equal(afterConsume.inventory.length, baseState.inventory.length);
  assert.equal(isChoiceVisible(afterConsume, hiddenItemChoice), false);
});

test('Спецификация 011 (T130): слоты equippedGear, чистый рюкзак, замена и потеря оружия (-1 в бою), миграция сохранений и золотые замки', () => {
  const fixedRng = createDiceQueueRng([4, 4, 4, 4, 4, 4]);

  // 1. Чистый стартовый рюкзак для боевых/авантюрных происхождений и 1 свиток для Ученика мага
  for (const origin of ['duelist', 'pathfinder', 'lucky_rogue'] as const) {
    const roll = rollInitialHeroStats(fixedRng, origin);
    assert.equal(roll.inventory.length, 0);
    assert.deepEqual(roll.equippedGear, createDefaultEquippedGear());
  }
  const mageRoll = rollInitialHeroStats(fixedRng, 'mage_apprentice');
  assert.equal(mageRoll.inventory.length, 1);
  assert.ok(mageRoll.inventory[0]?.name.includes('Свиток'));
  assert.deepEqual(mageRoll.equippedGear, createDefaultEquippedGear());

  // 2. Классификация предметов и сюжетная замена без дублирования в рюкзаке
  assert.equal(classifyEquipmentSlotItem('Рунный клинок'), 'weapon');
  assert.equal(classifyEquipmentSlotItem('Мифриловая кольчуга'), 'armor');
  assert.equal(classifyEquipmentSlotItem('Щит предков'), 'shield');
  assert.equal(classifyEquipmentSlotItem('Свиток Щита Предков'), null);
  assert.equal(classifyEquipmentSlotItem('Амулет удачи'), null);

  let state = createInitialGameState(DEFAULT_QUEST_PRESETS[0], fixedRng, 'pathfinder');
  assert.equal(state.inventory.length, 0);

  // Повторная выдача базового «Меч» и «Фляга» игнорируется, пока слоты заняты
  state = applyParagraphEffects(state, {
    itemsAdded: ['Меч', 'Кожаный доспех', 'Рюкзак', 'Фляга'],
  });
  assert.equal(state.inventory.length, 0);
  assert.equal(state.equippedGear?.weapon, 'Меч');

  // Обретение «Рунного клинка», «Мифриловой кольчуги», «Щита предков» и «Амулета удачи»
  state = applyParagraphEffects(state, {
    itemsAdded: ['Рунный клинок', 'Мифриловая кольчуга', 'Щит предков', 'Амулет удачи'],
  });
  assert.equal(state.equippedGear?.weapon, 'Рунный клинок');
  assert.equal(state.equippedGear?.armor, 'Мифриловая кольчуга');
  assert.equal(state.equippedGear?.shield, 'Щит предков');
  assert.deepEqual(
    state.inventory.map((i) => i.name),
    ['Амулет удачи'],
  );

  const gearBonuses = computeEquipmentBonuses(state.inventory, state.equippedGear);
  assert.equal(gearBonuses.attackBonus, 1);
  assert.equal(gearBonuses.armorBonus, 1);
  assert.equal(gearBonuses.luckThresholdBonus, 1);

  // 3. Потеря оружия переводит слот в null (Безоружен) и накладывает -1 к силе удара в бою
  const lostWeaponState = applyParagraphEffects(state, {
    itemsRemoved: ['Рунный клинок', 'Щит предков', 'Фляга'],
  });
  assert.equal(lostWeaponState.equippedGear?.weapon, null);
  assert.equal(lostWeaponState.equippedGear?.shield, null);
  assert.equal(lostWeaponState.equippedGear?.hasFlask, false);
  assert.equal(lostWeaponState.equippedGear?.hasBackpack, true);

  const dummyEnemy: Enemy = {
    id: 'test-goblin',
    name: 'Гоблин',
    skill: 7,
    stamina: 6,
    maxStamina: 6,
  };
  const combat = initCombatState(dummyEnemy, 20);
  // 2d6 = [3, 3] (6) + skill (10) - 1 (безоружен) = 15
  const unarmedRound = resolveCombatRound(
    lostWeaponState.hero,
    combat,
    createDiceQueueRng([3, 3, 2, 2]),
    {
      inventory: lostWeaponState.inventory,
      heroOrigin: lostWeaponState.heroOrigin,
      equippedGear: lostWeaponState.equippedGear,
    },
  );
  assert.equal(
    unarmedRound.roundResult.heroAttackStrength,
    6 + lostWeaponState.hero.skill.current - 1,
  );

  // Возврат обычного «Меча» при пустом слоте восстанавливает weapon без добавления в inventory
  const rearmedState = applyParagraphEffects(lostWeaponState, {
    itemsAdded: ['Меч'],
  });
  assert.equal(rearmedState.equippedGear?.weapon, 'Меч');
  assert.equal(rearmedState.inventory.length, 1);

  // 4. Миграция старого сохранения без equippedGear
  const legacyRawState = {
    ...createInitialGameState(DEFAULT_QUEST_PRESETS[0], fixedRng, 'duelist'),
    equippedGear: undefined,
    inventory: [
      { id: 's1', name: 'Меч', description: 'Старый меч' },
      { id: 's2', name: 'Кожаный доспех', description: 'Куртка' },
      { id: 's3', name: 'Рюкзак', description: 'Мешок' },
      { id: 's4', name: 'Фляга', description: 'Фляга' },
      { id: 's5', name: 'Рунный клинок', description: 'Именной клинок' },
      { id: 's6', name: 'Щит предков', description: 'Именной щит' },
      { id: 's7', name: 'Свиток Молнии', description: 'Магия' },
    ],
  };
  const migrated = normalizeLoadedGameState(legacyRawState);
  assert.equal(migrated.equippedGear?.weapon, 'Рунный клинок');
  assert.equal(migrated.equippedGear?.armor, 'Кожаный доспех');
  assert.equal(migrated.equippedGear?.shield, 'Щит предков');
  assert.equal(migrated.equippedGear?.hasBackpack, true);
  assert.equal(migrated.equippedGear?.hasFlask, true);
  assert.deepEqual(
    migrated.inventory.map((i) => i.name),
    ['Свиток Молнии'],
  );

  // 5. Проверка requiredGold и списание consumedGold без ухода в кредит
  const paidChoice: ParagraphChoice = {
    id: 'paid-bribe',
    text: 'Подкупить стражника',
    targetParagraph: 44,
    type: 'normal',
    requiredGold: 6,
    consumedGold: 6,
  };
  const hiddenPaidChoice: ParagraphChoice = {
    id: 'hidden-paid',
    text: 'Тайный выкуп',
    targetParagraph: 45,
    type: 'normal',
    requiredGold: 12,
    hiddenWhenLocked: true,
  };

  const poorState = { ...state, hero: { ...state.hero, gold: 3 } };
  assert.equal(canSelectChoice(poorState, paidChoice), false);
  assert.equal(isChoiceVisible(poorState, paidChoice), true);
  assert.equal(isChoiceVisible(poorState, hiddenPaidChoice), false);

  const richState = { ...state, hero: { ...state.hero, gold: 12 } };
  assert.equal(canSelectChoice(richState, paidChoice), true);
  assert.equal(isChoiceVisible(richState, hiddenPaidChoice), true);
  assert.equal(applyChoiceGoldConsumption(richState, { consumedGold: undefined }), richState);

  const afterGoldSpend = applyChoiceGoldConsumption(richState, paidChoice);
  assert.equal(afterGoldSpend.hero.gold, 6);
  assert.equal(richState.hero.gold, 12); // исходное состояние не мутировало
});

test('Хроника и дневник: formatDiarySummary, normalizeDiarySummaryForDisplay и динамический подсчёт якорей по томам', async () => {
  // 1. Обрезка строго по границе целых слов, удаление висячих знаков препинания и многоточие
  const longText =
    'Вы опускаетесь в древнее подземелье под разрушенной сторожевой башней, где сырой воздух пахнет железом, холодным воском и старыми тайнами королей, унесённых временем';
  const formatted = formatDiarySummary(longText, 90);
  assert.ok(formatted.endsWith('…'));
  assert.ok(formatted.length <= 90);
  // Проверяем, что перед «…» не обрезано слово пополам (последнее слово присутствует целиком в исходной строке)
  const withoutEllipsis = formatted.slice(0, -1);
  const lastWord = withoutEllipsis.split(/\s+/).at(-1) ?? '';
  assert.ok(lastWord.length > 0);
  assert.ok(new RegExp(`(^|\\s)${lastWord}([\\s,.;:!?—–-]|$)`).test(longText));

  // Короткий текст остаётся нетронутым без лишнего многоточия
  const shortText = 'Вы входите во двор старой таверны.';
  assert.equal(formatDiarySummary(shortText, 128), shortText);

  // Знак препинания на конце обрезанной фразы не оставляет «,...» или «—...»
  const withComma =
    'Старый фонарь мигает у самого входа, освещая скользкие плиты, поросшие мохом, и потрескавшийся барельеф';
  const commaCut = formatDiarySummary(withComma, 66);
  assert.ok(commaCut.endsWith('…'));
  assert.ok(!/[,.;:!?\-–—]…$/.test(commaCut));

  // Восстановление старых записей, обрезанных прежним .slice(0, 140) посередине слова
  const legacyCut =
    'Алый рассвет ещё не рассеял сизый туман над долиной Серых Ветров, когда вы останавливаетесь перед зубчатой стеной Чёрной Крепости. В каменн';
  const normalizedLegacy = normalizeDiarySummaryForDisplay(legacyCut);
  assert.ok(normalizedLegacy.endsWith('…'));
  assert.ok(!normalizedLegacy.includes('каменн'));
  assert.equal(normalizeDiarySummaryForDisplay('Путь через мост открыт.'), 'Путь через мост открыт.');

  // 2. Динамический подсчёт уникальных якорей и отсутствие спойлеров на § 1 во всех 4 офлайн-томах
  const { OFFLINE_BOOKS } = await import('../data/offlineBooks/registry');
  const { validateOfflineBookGraph } = await import('./offlineBookValidator');
  assert.equal(OFFLINE_BOOKS.length, 4);

  for (const book of OFFLINE_BOOKS) {
    const anchorsCount = countBookUniqueWorldAnchors(book);
    const report = validateOfflineBookGraph(book);
    assert.equal(report.valid, true, `Том ${book.id}: ${report.errors.join(' | ')}`);
    assert.equal(report.stats.startWorldAnchorsCount, 0);
    assert.ok(report.stats.act1WorldAnchorsCount >= 1);
    assert.equal(anchorsCount, report.stats.totalUniqueWorldAnchors);
    assert.equal(anchorsCount, 4);
    assert.ok(report.stats.totalUniqueCluesAdded <= 12);
    assert.ok(report.stats.maxRequiredCluesToVictory <= 9);
    assert.deepEqual(report.stats.unobtainableEnemyWeaknessClues, []);
  }
});

test('Надёжность улик и летописи: приоритетное вытеснение usedClues, weaknessClue в бою, keyFacts в финале и валидация графа', async () => {
  const {
    applyChronicleUpdates,
    buildEndingSummary,
    recordUsedClue,
  } = await import('./gameEngine');
  const { validateOfflineBookGraph } = await import('./offlineBookValidator');

  // 1. Защита от переполнения 12/12: первыми вытесняются уже использованные улики (usedClues)
  let usedClues = recordUsedClue([], 'Улика 1');
  usedClues = recordUsedClue(usedClues, 'Улика 4');
  const twelveClues = Array.from({ length: 12 }, (_, idx) => `Улика ${idx + 1}`);
  const afterOverflow = applyChronicleUpdates(
    {
      chronicleMemory: { worldAnchors: [], keyFacts: ['Спасён стражник у ворот'] },
      clues: twelveClues,
      usedClues,
    },
    {
      cluesAdded: ['Улика 13', 'Улика 14'],
    },
  );
  assert.equal(afterOverflow.clues.length, 12);
  assert.equal(afterOverflow.clues.includes('Улика 1'), false);
  assert.equal(afterOverflow.clues.includes('Улика 4'), false);
  assert.equal(afterOverflow.clues.includes('Улика 2'), true);
  assert.equal(afterOverflow.clues.includes('Улика 3'), true);
  assert.equal(afterOverflow.clues.includes('Улика 13'), true);
  assert.equal(afterOverflow.clues.includes('Улика 14'), true);

  // Миграция usedClues при загрузке сохранения
  const baseState = createInitialGameState(DEFAULT_QUEST_PRESETS[0], () => 0.4, 'duelist');
  const normalized = normalizeLoadedGameState({
    ...baseState,
    usedClues: ['Улика 1', 'Улика 1', '  Улика 4  '],
    chronicleMemory: {
      worldAnchors: ['Якорь Чёрной Крепости'],
      keyFacts: ['Пощадил пленного разведчика', 'Заключил союз с алхимиком'],
    },
  });
  assert.deepEqual(normalized.usedClues, ['Улика 1', 'Улика 4']);

  // 2. Эхо ваших поступков в buildEndingSummary
  const endingSummary = buildEndingSummary(normalized);
  assert.deepEqual(endingSummary.keyFacts, [
    'Пощадил пленного разведчика',
    'Заключил союз с алхимиком',
  ]);
  assert.equal(endingSummary.worldAnchorsUnlocked, 1);

  // 3. Боевая механика enemy.weaknessClue: +1 к силе удара, пробитие armored и подавление regenerating
  const armoredBoss: Enemy = {
    id: 'armored-boss',
    name: 'Обсидиановый страж',
    skill: 8,
    stamina: 10,
    maxStamina: 10,
    trait: 'armored',
    weaknessClue: 'Формула Чёрного Состава',
    canFlee: false,
  };
  const heroForCombat: HeroStats = {
    skill: { current: 9, max: 9 },
    stamina: { current: 20, max: 20 },
    luck: { current: 9, max: 9 },
    gold: 10,
    provisions: 2,
  };

  // Без улики: 2d6=[3,3]=6 + skill 9 = 15 > enemy 14, броня снижает урон до 1
  const withoutWeakness = resolveCombatRound(
    heroForCombat,
    initCombatState(armoredBoss, 400),
    createDiceQueueRng([3, 3, 3, 3]),
    { heroOrigin: 'pathfinder', clues: [] },
  );
  assert.equal(withoutWeakness.roundResult.heroAttackStrength, 15);
  assert.equal(withoutWeakness.roundResult.enemyDamageTaken, 1);

  // С уликой weaknessClue: +1 атака (16) и снятие брони -> урон 2
  const withWeakness = resolveCombatRound(
    heroForCombat,
    initCombatState(armoredBoss, 400),
    createDiceQueueRng([3, 3, 3, 3]),
    { heroOrigin: 'pathfinder', clues: ['Формула Чёрного Состава'] },
  );
  assert.equal(withWeakness.roundResult.heroAttackStrength, 16);
  assert.equal(withWeakness.roundResult.enemyDamageTaken, 2);
  assert.ok(withWeakness.roundResult.summary.includes('Формула Чёрного Состава'));

  // Подавление регенерации в чётном раунде
  const regenBoss: Enemy = {
    id: 'regen-boss',
    name: 'Тёмный Рыцарь',
    skill: 8,
    stamina: 8,
    maxStamina: 10,
    trait: 'regenerating',
    weaknessClue: 'Схема портального кольца',
  };
  const regenCombatRound1 = {
    ...initCombatState(regenBoss, 406),
    round: 1,
  };
  const round2Suppressed = resolveCombatRound(
    heroForCombat,
    regenCombatRound1,
    createDiceQueueRng([3, 3, 3, 3]),
    { heroOrigin: 'pathfinder', clues: ['Схема портального кольца'] },
  );
  assert.equal(round2Suppressed.roundResult.enemyRegenerated, undefined);
  assert.equal(round2Suppressed.combat.enemy.stamina, 6);
  assert.ok(round2Suppressed.roundResult.summary.includes('Регенерация врага подавлена'));

  // 4. Негативные проверки валидатора: >12 улик, >9 clue_required до победы и недостижимая weaknessClue
  const makeTestBook = (overrides?: Partial<Record<number, StoryParagraph>>) => {
    const paragraphsMap: Record<number, StoryParagraph> = {
      1: {
        number: 1,
        content: ['Старт'],
        effects: {
          cluesAdded: Array.from({ length: 10 }, (_, idx) => `Код ${idx + 1}`),
        },
        choices: [{ id: 'c1', text: 'Далее', targetParagraph: 2, type: 'normal' }],
      },
      2: {
        number: 2,
        content: ['Шаг 2'],
        effects: { worldAnchorsAdded: ['Якорь 1'] },
        choices: [{ id: 'c2', text: 'К бою', targetParagraph: 3, type: 'normal' }],
      },
      3: {
        number: 3,
        content: ['Бой с боссом'],
        enemy: {
          id: 'boss',
          name: 'Страж',
          skill: 8,
          stamina: 8,
          maxStamina: 8,
          trait: 'armored',
          weaknessClue: 'Несуществующая улика',
        },
        victoryTargetParagraph: 4,
        choices: [{ id: 'c3', text: 'В бой', targetParagraph: 4, type: 'combat' }],
      },
      4: {
        number: 4,
        content: ['Цепь улик'],
        effects: {
          cluesAdded: ['Код 11', 'Код 12', 'Код 13'],
        },
        choices: [
          {
            id: 'c4',
            text: 'Замок 1',
            targetParagraph: 5,
            type: 'clue_required',
            requiredClue: 'Код 1',
          },
        ],
      },
      5: {
        number: 5,
        content: ['Победа'],
        isEnding: 'victory',
        endingCause: 'victory',
        illustrationUrl: '/engravings/outcome-victory.jpg',
        choices: [],
      },
      ...overrides,
    };
    return {
      id: 'synthetic-test-book',
      title: 'Тестовый том',
      subtitle: 'Проверка',
      synopsis: 'Тест',
      coverImage: '/covers/black-fortress.jpg',
      paragraphsCount: Object.keys(paragraphsMap).length,
      estimatedSteps: '5',
      paragraphsMap,
    };
  };

  const reportOverflow = validateOfflineBookGraph(makeTestBook(), {
    minParagraphs: 1,
    maxParagraphs: 50,
    minStepsToEnding: 1,
    maxStepsToEnding: 50,
    minVictoryEndings: 1,
    minDefeatEndings: 0,
    minTrapEndings: 0,
    minCombats: 0,
    minLoreNotes: 0,
    minClues: 1,
    maxClues: 12,
    maxRequiredCluesForVictory: 9,
    minAct1WorldAnchors: 0,
    minDelayedWorldAnchors: 0,
    minItemChoices: 0,
    maxItemChoices: 10,
    minItemConsumptions: 0,
    enforceMandatoryFinalBoss: false,
  });
  assert.equal(reportOverflow.valid, false);
  assert.equal(reportOverflow.stats.totalUniqueCluesAdded, 13);
  assert.ok(reportOverflow.errors.some((e) => e.includes('Превышен лимит уникальных улик')));
  assert.ok(reportOverflow.stats.unobtainableEnemyWeaknessClues.length === 1);

  // Проверка запрета 10 из 12 clue_required на пути к финалу
  const chainParagraphs: Record<number, StoryParagraph> = {
    1: {
      number: 1,
      content: ['Старт'],
      effects: {
        cluesAdded: Array.from({ length: 10 }, (_, idx) => `Шифр ${idx + 1}`),
      },
      choices: [{ id: 'c1', text: 'Шаг 2', targetParagraph: 2, type: 'normal' }],
    },
  };
  for (let i = 2; i <= 11; i++) {
    chainParagraphs[i] = {
      number: i,
      content: [`Замок ${i - 1}`],
      choices: [
        {
          id: `lock-${i}`,
          text: `Открыть ${i - 1}`,
          targetParagraph: i + 1,
          type: 'clue_required',
          requiredClue: `Шифр ${i - 1}`,
        },
      ],
    };
  }
  chainParagraphs[12] = {
    number: 12,
    content: ['Триумф'],
    isEnding: 'victory',
    endingCause: 'victory',
    illustrationUrl: '/engravings/outcome-victory.jpg',
    choices: [],
  };
  const chainReport = validateOfflineBookGraph(
    {
      id: 'chain-10-clues',
      title: 'Цепь из 10 замков',
      subtitle: 'Тест',
      synopsis: 'Тест',
      coverImage: '/covers/black-fortress.jpg',
      paragraphsCount: 12,
      estimatedSteps: '12',
      paragraphsMap: chainParagraphs,
    },
    {
      minParagraphs: 1,
      maxParagraphs: 50,
      minStepsToEnding: 1,
      maxStepsToEnding: 50,
      minVictoryEndings: 1,
      minDefeatEndings: 0,
      minTrapEndings: 0,
      minCombats: 0,
      minLoreNotes: 0,
      minClues: 1,
      maxClues: 12,
      maxRequiredCluesForVictory: 9,
      minAct1WorldAnchors: 0,
      minDelayedWorldAnchors: 0,
      minItemChoices: 0,
      maxItemChoices: 10,
      minItemConsumptions: 0,
      enforceMandatoryFinalBoss: false,
    },
  );
  assert.equal(chainReport.valid, false);
  assert.equal(chainReport.stats.maxRequiredCluesToVictory, 10);
  assert.ok(chainReport.errors.some((e) => e.includes('требует минимум 10 различных улик')));
});

test('Баланс боя: Пристрелка (adaptationBonus), сокрушительный перевес >= 5 и черты ambusher, cowardly, frenzied', async () => {
  const { applyCombatScrollRound, rerollLastCombatRound } = await import('./gameEngine');

  // 1. Черта ambusher: +1 к силе удара врага только в 1-м раунде
  const heroBase: HeroStats = {
    skill: { current: 9, max: 9 },
    stamina: { current: 20, max: 20 },
    luck: { current: 9, max: 9 },
    gold: 5,
    provisions: 2,
  };
  const ambusherEnemy: Enemy = {
    id: 'ambusher-1',
    name: 'Тень в засаде',
    skill: 7,
    stamina: 8,
    maxStamina: 8,
    trait: 'ambusher',
  };
  const ambR1 = resolveCombatRound(
    heroBase,
    initCombatState(ambusherEnemy, 10),
    createDiceQueueRng([2, 2, 3, 3]), // Герой: 4 + 9 = 13; Враг: 6 + 7 + 1 (ambusher R1) = 14
  );
  assert.equal(ambR1.roundResult.enemyAttackStrength, 14);
  assert.equal(ambR1.roundResult.outcome, 'enemy_hit');

  const ambR2 = resolveCombatRound(
    ambR1.hero,
    ambR1.combat,
    createDiceQueueRng([2, 2, 3, 3]), // Во 2-м раунде бонуса засады нет: 4+9=13 vs 6+7=13 -> ничья
  );
  assert.equal(ambR2.roundResult.enemyAttackStrength, 13);
  assert.equal(ambR2.roundResult.outcome, 'draw');

  // 2. Сокрушительный перевес (>= 5): наносит 3 урона (или 2 по armored)
  const regularEnemy: Enemy = {
    id: 'bandit-1',
    name: 'Разбойник',
    skill: 6,
    stamina: 8,
    maxStamina: 8,
  };
  const crushHit = resolveCombatRound(
    heroBase,
    initCombatState(regularEnemy, 11),
    createDiceQueueRng([5, 5, 1, 1]), // Герой 19 vs Враг 8 -> разница 11 >= 5 -> 3 урона
  );
  assert.equal(crushHit.roundResult.enemyDamageTaken, 3);
  assert.equal(crushHit.combat.enemy.stamina, 5);
  assert.ok(crushHit.roundResult.summary.includes('сокрушительный перевес'));

  const armoredEnemy: Enemy = {
    id: 'knight-1',
    name: 'Латник',
    skill: 6,
    stamina: 8,
    maxStamina: 8,
    trait: 'armored',
  };
  const crushArmoredHit = resolveCombatRound(
    heroBase,
    initCombatState(armoredEnemy, 12),
    createDiceQueueRng([5, 5, 1, 1]), // Перевес >= 5 по armored -> 2 урона вместо 1
  );
  assert.equal(crushArmoredHit.roundResult.enemyDamageTaken, 2);

  // 3. Черта cowardly: враг бежит/сдаётся при снижении Выносливости до <= 2 (после удара, Удачи и свитка)
  const cowardEnemy: Enemy = {
    id: 'coward-1',
    name: 'Трусливый лазутчик',
    skill: 6,
    stamina: 4,
    maxStamina: 6,
    trait: 'cowardly',
  };
  const cowardHit = resolveCombatRound(
    heroBase,
    initCombatState(cowardEnemy, 13),
    createDiceQueueRng([3, 3, 4, 4]), // 15 vs 14 (+1 < 5): обычный удар на 2 урона -> 4 -> 2 -> сдаётся
  );
  assert.equal(cowardHit.combat.enemy.stamina, 2);
  assert.equal(cowardHit.combat.status, 'victory');
  assert.equal(cowardHit.combat.enemySurrendered, true);
  assert.ok(cowardHit.roundResult.summary.includes('спасается бегством'));

  const cowardLuckState = resolveCombatRound(
    heroBase,
    initCombatState({ ...cowardEnemy, stamina: 5, maxStamina: 6 }, 14),
    createDiceQueueRng([3, 3, 4, 4]), // 5 -> 3 (ещё дерётся)
  );
  assert.equal(cowardLuckState.combat.status, 'ongoing');
  const cowardLuckFinish = applyLuckInCombat(
    cowardLuckState.hero,
    cowardLuckState.combat,
    createDiceQueueRng([2, 2]), // Удачный выпад: ещё -2 -> 1 -> сдаётся
  );
  assert.equal(cowardLuckFinish.combat.enemy.stamina, 1);
  assert.equal(cowardLuckFinish.combat.status, 'victory');
  assert.equal(cowardLuckFinish.combat.enemySurrendered, true);

  const cowardScrollState = applyParagraphEffects(
    {
      ...createInitialGameState(undefined, createDiceQueueRng([4, 4, 4, 4])),
      phase: 'combat' as const,
      combat: initCombatState({ ...cowardEnemy, stamina: 6, maxStamina: 6 }, 15),
    },
    { itemsAdded: ['Свиток Огненного Копья'] },
  );
  const afterCowardScroll = applyCombatScrollRound(cowardScrollState, 'Свиток Огненного Копья'); // 6 -> 2 -> сдаётся
  assert.equal(afterCowardScroll.combat?.enemy.stamina, 2);
  assert.equal(afterCowardScroll.combat?.status, 'victory');
  assert.equal(afterCowardScroll.combat?.enemySurrendered, true);

  // 4. Черта frenzied: при stamina <= 3 враг получает +1 к атаке, но получает +1 к любому урону героя
  const frenziedEnemy: Enemy = {
    id: 'frenzied-1',
    name: 'Загнанный вепрь',
    skill: 7,
    stamina: 3,
    maxStamina: 8,
    trait: 'frenzied',
  };
  const frenziedEnemyWin = resolveCombatRound(
    heroBase,
    initCombatState(frenziedEnemy, 16),
    createDiceQueueRng([2, 2, 3, 3]), // Герой: 4+9=13; Враг: 6+7+1(frenzied)=14
  );
  assert.equal(frenziedEnemyWin.roundResult.enemyAttackStrength, 14);
  assert.equal(frenziedEnemyWin.roundResult.outcome, 'enemy_hit');

  const frenziedHeroWin = resolveCombatRound(
    heroBase,
    initCombatState({ ...frenziedEnemy, stamina: 3 }, 17),
    createDiceQueueRng([5, 4, 1, 1]), // Герой 18 vs Враг 10 (+8 -> сокрушительный 3) + 1 (frenzied уязвимость) -> 4 урона (срезает 3 до 0)
  );
  assert.equal(frenziedHeroWin.roundResult.enemyDamageTaken, 4);
  assert.equal(frenziedHeroWin.combat.enemy.stamina, 0);
  assert.equal(frenziedHeroWin.combat.status, 'victory');

  // 5. Пристрелка (adaptationBonus): при перевесе врага по Мастерству >= 3 каждый 2-й проигранный раунд даёт +1 до конца боя, и откат Счастливчика снимает бонус
  const weakHero: HeroStats = {
    skill: { current: 7, max: 7 },
    stamina: { current: 24, max: 24 },
    luck: { current: 9, max: 9 },
    gold: 0,
    provisions: 2,
  };
  const eliteBoss: Enemy = {
    id: 'elite-1',
    name: 'Мастер клинка',
    skill: 10, // разница 10 - 7 = 3 >= 3
    stamina: 12,
    maxStamina: 12,
  };
  const adaptStart = initCombatState(eliteBoss, 18);
  const adaptR1 = resolveCombatRound(weakHero, adaptStart, createDiceQueueRng([1, 1, 4, 4]), {
    heroOrigin: 'lucky_rogue',
  });
  assert.equal(adaptR1.combat.lostRoundsCount, 1);
  assert.equal(adaptR1.combat.adaptationBonus ?? 0, 0);
  assert.equal(Boolean(adaptR1.roundResult.adaptationTriggered), false);

  const adaptR2 = resolveCombatRound(adaptR1.hero, adaptR1.combat, createDiceQueueRng([1, 1, 4, 4]), {
    heroOrigin: 'lucky_rogue',
  });
  assert.equal(adaptR2.combat.lostRoundsCount, 2);
  assert.equal(adaptR2.combat.adaptationBonus, 1);
  assert.equal(adaptR2.roundResult.adaptationTriggered, true);
  assert.ok(
    adaptR2.roundResult.summary.includes(
      'Вы изучили манеру боя противника: +1 к силе удара до конца схватки.',
    ),
  );

  // Откат 2-го раунда Счастливчиком должен откатить lostRoundsCount и adaptationBonus перед перебросом!
  const luckyStateForReroll = {
    ...createInitialGameState(undefined, createDiceQueueRng([4, 4, 4, 4]), 'lucky_rogue'),
    hero: adaptR2.hero,
    phase: 'combat' as const,
    combat: adaptR2.combat,
  };
  const rerolledAdapt = rerollLastCombatRound(
    luckyStateForReroll,
    createDiceQueueRng([6, 6, 1, 1]), // Герой побеждает во 2-м раунде: 12+7=19 vs 2+10=12 -> adaptationBonus остаётся 0
  );
  assert.ok(rerolledAdapt);
  assert.equal(rerolledAdapt.resolution.roundResult.outcome, 'hero_hit');
  assert.equal(rerolledAdapt.state.combat?.lostRoundsCount, 1);
  assert.equal(rerolledAdapt.state.combat?.adaptationBonus ?? 0, 0);

  // В 3-м раунде после адаптации (на состоянии adaptR2) герой уже получает +1 к силе удара
  const adaptR3 = resolveCombatRound(adaptR2.hero, adaptR2.combat, createDiceQueueRng([3, 3, 2, 2]));
  assert.equal(adaptR3.roundResult.heroAttackStrength, 6 + 7 + 1); // 14
});

test('Спецификация 012 (T133–T135): детерминированное перемешивание параграфов и «Супер-валидатор» объёма текста', async () => {
  const {
    buildParagraphPermutationMap,
    rewriteSectionMentions,
    shuffleOfflineBookParagraphs,
  } = await import('./offlineBookShuffler');
  const { validateOfflineBookGraph } = await import('./offlineBookValidator');
  const { OFFLINE_BOOKS, RAW_OFFLINE_BOOKS } = await import('../data/offlineBooks/registry');

  // 1. Синтетический граф со всеми типами ссылок и текстовыми упоминаниями § N
  const makeParagraph = (
    num: number,
    content: string[],
    choices: ParagraphChoice[],
    extra?: Partial<StoryParagraph>,
  ): StoryParagraph => ({
    number: num,
    title: `Сцена ${num}`,
    illustrationUrl: '/engravings/engraving-01.jpg',
    content,
    choices,
    ...extra,
  });

  const makeBlock = (len: number, tag: string): string => {
    const base = `Сцена ${tag}: холодный свет факелов скользит по сырой кладке старинного подземелья, гулко отдаются шаги и шелестит сухой пергамент в руках странника. `;
    return base.repeat(Math.ceil(len / base.length)).slice(0, len);
  };

  const syntheticRawMap: Record<number, StoryParagraph> = {};
  for (let i = 1; i <= 14; i += 1) {
    if (i === 1) {
      syntheticRawMap[1] = makeParagraph(
        1,
        [makeBlock(330, '1a'), makeBlock(340, '1b') + ' См. также § 2 и § 3.'],
        [
          { id: 'c-1-a', text: 'Войти через зал § 2', targetParagraph: 2, type: 'normal' },
          {
            id: 'c-1-b',
            text: 'Обойти по карнизу § 3',
            targetParagraph: 3,
            failureTargetParagraph: 4,
            type: 'luck_check',
          },
        ],
        {
          loreNote: {
            title: 'Заметка к § 1',
            text: 'Путнику стоит свериться с § 5 перед боем.',
          },
        },
      );
    } else if (i === 5) {
      syntheticRawMap[5] = makeParagraph(
        5,
        [makeBlock(340, '5a'), makeBlock(340, '5b')],
        [{ id: 'c-5-fight', text: 'Сразиться со стражем', targetParagraph: 6, type: 'combat' }],
        {
          victoryTargetParagraph: 6,
          enemy: {
            id: 'e-5',
            name: 'Страж склепа',
            skill: 7,
            stamina: 6,
            maxStamina: 6,
            canFlee: true,
            fleeTargetParagraph: 7,
          },
        },
      );
    } else if (i === 14) {
      syntheticRawMap[14] = makeParagraph(
        14,
        [makeBlock(330, '14a'), makeBlock(330, '14b'), makeBlock(330, '14c')],
        [],
        {
          isEnding: 'victory',
          endingCause: 'victory',
          illustrationUrl: '/engravings/outcome-victory.jpg',
        },
      );
    } else {
      syntheticRawMap[i] = makeParagraph(
        i,
        [makeBlock(330, `${i}a`), makeBlock(330, `${i}b`)],
        [{ id: `c-${i}-next`, text: 'Двигаться дальше по своду', targetParagraph: i + 1, type: 'normal' }],
      );
    }
  }

  const rawBook: import('../types/game').OfflineBookDefinition = {
    id: 'test-shuffle-book-alpha',
    title: 'Тестовая книга',
    subtitle: 'Проверка перемешивания',
    synopsis: 'Тест перестановки номеров и объёма',
    coverImage: '/covers/black-fortress.jpg',
    paragraphsCount: 14,
    estimatedSteps: '14',
    paragraphsMap: syntheticRawMap,
  };

  const permA1 = buildParagraphPermutationMap(rawBook);
  const permA2 = buildParagraphPermutationMap(rawBook);
  const permB = buildParagraphPermutationMap({ ...rawBook, id: 'test-shuffle-book-beta' });

  // Детерминизм и биективность перестановки (1 -> 1, все 14 ключей уникальны, разный сид -> другая перестановка)
  assert.deepEqual([...permA1.entries()], [...permA2.entries()]);
  assert.equal(permA1.get(1), 1);
  assert.equal(new Set(permA1.values()).size, 14);
  assert.notDeepEqual([...permA1.entries()], [...permB.entries()]);

  const shuffledA = shuffleOfflineBookParagraphs(rawBook);
  assert.equal(rawBook.paragraphsMap[1]!.choices[0]!.targetParagraph, 2); // исходник не мутирован
  assert.equal(shuffledA.paragraphsMap[1]!.number, 1);

  const mapped2 = permA1.get(2)!;
  const mapped3 = permA1.get(3)!;
  const mapped4 = permA1.get(4)!;
  const mapped5 = permA1.get(5)!;
  const mapped6 = permA1.get(6)!;
  const mapped7 = permA1.get(7)!;

  assert.equal(shuffledA.paragraphsMap[1]!.choices[0]!.id, 'c-1-a');
  assert.equal(shuffledA.paragraphsMap[1]!.choices[0]!.targetParagraph, mapped2);
  assert.equal(shuffledA.paragraphsMap[1]!.choices[1]!.targetParagraph, mapped3);
  assert.equal(shuffledA.paragraphsMap[1]!.choices[1]!.failureTargetParagraph, mapped4);
  assert.ok(shuffledA.paragraphsMap[1]!.content[1]!.includes(`§ ${mapped2}`));
  assert.ok(shuffledA.paragraphsMap[1]!.content[1]!.includes(`§ ${mapped3}`));
  assert.ok(shuffledA.paragraphsMap[1]!.loreNote!.text.includes(`§ ${mapped5}`));
  assert.ok(shuffledA.paragraphsMap[1]!.choices[0]!.text.includes(`§ ${mapped2}`));
  assert.equal(shuffledA.paragraphsMap[mapped5]!.victoryTargetParagraph, mapped6);
  assert.equal(shuffledA.paragraphsMap[mapped5]!.enemy!.fleeTargetParagraph, mapped7);
  assert.equal(
    rewriteSectionMentions('См. § 5 и §999', permA1),
    `См. § ${mapped5} и §999`,
  );

  // 2. Позитивные и негативные проверки объёма текста в validateOfflineBookGraph
  const volumeOpts: import('../types/game').OfflineBookValidationOptions = {
    minParagraphs: 1,
    maxParagraphs: 50,
    minParagraphNumber: 1,
    maxParagraphNumber: 50,
    minStepsToEnding: 1,
    maxStepsToEnding: 50,
    minVictoryEndings: 1,
    minDefeatEndings: 0,
    minTrapEndings: 0,
    minCombats: 1,
    minLoreNotes: 1,
    minClues: 0,
    maxClues: 12,
    minAct1WorldAnchors: 0,
    minDelayedWorldAnchors: 0,
    minItemChoices: 0,
    maxItemChoices: 10,
    minItemConsumptions: 0,
    enforceLiteraryVolume: true,
    minParagraphLength: 420,
    minParagraphBlocks: 2,
    minAvgParagraphLength: 650,
    minEndingLength: 950,
    enforceMandatoryFinalBoss: false,
  };

  // Добавляем недостающие черты в opt-тест не нужно, проверяем напрямую: отключим лишние требования черт
  const validVolReport = validateOfflineBookGraph(shuffledA, {
    ...volumeOpts,
    // Проверяем статистику объёма отдельно
  });
  assert.equal(validVolReport.stats.shortParagraphsCount, 0);
  assert.ok(validVolReport.stats.minParagraphLength >= 420);
  assert.ok(validVolReport.stats.avgParagraphLength >= 650);
  assert.ok(validVolReport.stats.minEndingLength >= 950);

  // Негативные кейсы: короткий параграф (< 420), 1 абзац, низкая средняя (< 650), короткий финал (< 950)
  const badVolumeMap: Record<number, StoryParagraph> = {
    ...syntheticRawMap,
    2: makeParagraph(
      2,
      ['Короткий один абзац без деталей.'],
      [{ id: 'c-2-next', text: 'Далее', targetParagraph: 3, type: 'normal' }],
    ),
    14: makeParagraph(
      14,
      ['Финал слишком короток для эпилога.', 'Всего две короткие фразы.'],
      [],
      {
        isEnding: 'victory',
        endingCause: 'victory',
        illustrationUrl: '/engravings/outcome-victory.jpg',
      },
    ),
  };
  const badVolReport = validateOfflineBookGraph(
    { ...rawBook, paragraphsMap: badVolumeMap },
    volumeOpts,
  );
  assert.equal(badVolReport.valid, false);
  assert.equal(badVolReport.stats.shortParagraphsCount, 2);
  assert.ok(badVolReport.errors.some((e) => e.includes('недостаточно проработанные сцены')));

  // 3. Проверка зарегистрированных перемешанных томов из OFFLINE_BOOKS
  assert.equal(OFFLINE_BOOKS.length, RAW_OFFLINE_BOOKS.length);
  for (let idx = 0; idx < OFFLINE_BOOKS.length; idx += 1) {
    const raw = RAW_OFFLINE_BOOKS[idx]!;
    const shuffled = OFFLINE_BOOKS[idx]!;
    const report = validateOfflineBookGraph(shuffled);
    assert.equal(report.valid, true, `${shuffled.id}: ${report.errors.join(' | ')}`);
    assert.equal(report.warnings.length, 0);
    assert.equal(shuffled.paragraphsCount, raw.paragraphsCount);
    assert.equal(shuffled.paragraphsMap[1]?.number, 1);

    // Стартовые переходы из § 1 больше не ведут подряд в 2, 3, 4
    const startTargets = shuffled.paragraphsMap[1]!.choices.map((c) => c.targetParagraph);
    assert.ok(startTargets.every((t) => t > 4));
    assert.ok(new Set(startTargets.map((t) => Math.floor(t / 100))).size >= 2);
  }
});

test('Закладки: умная заметка на полях, обновление заметки, статус состояния и защита несохранённого прогресса', () => {
  const storage = createMemoryStorage();
  const base = createInitialGameState(undefined, createDiceQueueRng([4, 5, 3, 4]));
  const readingState = {
    ...base,
    phase: 'reading' as const,
    clues: ['Старый ключ', 'Записка стражника'],
    history: [
      {
        number: 1,
        summary: 'Вход у ворот',
        choiceMade: 'Осмотреть арку',
      },
    ],
    currentParagraph: {
      number: 122,
      title: '§ 122 · Перед запертыми вратами',
      content: ['Перед вами тяжёлые дубовые ворота.'],
      illustrationPrompt: 'Gate',
      isMajorEvent: false,
      choices: [{ id: 'c1', text: 'Постучать', targetParagraph: 15, type: 'normal' as const }],
    },
  };

  assert.equal(buildDefaultBookmarkNote(readingState), 'Перед запертыми вратами');
  assert.deepEqual(getGameStateStatusBadge(readingState), {
    kind: 'reading',
    label: 'В пути',
  });

  // Если заголовок параграфа отсутствует, используется акт и шаг без дублирования названия книги
  const noTitleState = {
    ...readingState,
    currentParagraph: {
      ...readingState.currentParagraph,
      title: undefined,
    },
  };
  assert.equal(buildDefaultBookmarkNote(noTitleState), 'Акт I · шаг 2');

  // Сохранение с пустой подписью берёт осмысленную заметку по умолчанию
  const saved = saveBookmarkSlot(0, '', readingState, storage);
  const firstSaved = saved[0];
  assert.ok(firstSaved);
  assert.equal(firstSaved.title, 'Перед запертыми вратами');
  assert.equal(isStateMatchingBookmark(readingState, firstSaved), true);
  assert.equal(hasUnsavedReadingProgress(readingState, saved), false);

  // Редактирование заметки на полях не затрагивает игровое состояние слота
  const renamed = updateBookmarkSlotTitle(0, 'Перед боем с гоблином', storage);
  const firstRenamed = renamed[0];
  assert.ok(firstRenamed);
  assert.equal(firstRenamed.title, 'Перед боем с гоблином');
  assert.equal(firstRenamed.paragraphNumber, 122);
  assert.equal(firstRenamed.state.clues?.length ?? 0, 2);

  // Сдвиг вперёд делает прогресс несохранённым в ручные ленты
  const progressed = {
    ...readingState,
    history: [
      ...readingState.history,
      { number: 122, summary: 'Ворота', choiceMade: 'Войти' },
    ],
    currentParagraph: {
      ...readingState.currentParagraph,
      number: 15,
    },
  };
  assert.equal(isStateMatchingBookmark(progressed, renamed[0] ?? null), false);
  assert.equal(hasUnsavedReadingProgress(progressed, renamed), true);

  // Проверка статусных штампов: схватка, победа, поражение
  const combatState = {
    ...progressed,
    phase: 'combat' as const,
    combat: initCombatState(
      { id: 'guard-1', name: 'Страж', skill: 7, stamina: 6, maxStamina: 6 },
      15,
    ),
  };
  assert.deepEqual(getGameStateStatusBadge(combatState), {
    kind: 'combat',
    label: 'Схватка',
  });

  const victoryState = {
    ...progressed,
    currentParagraph: {
      ...progressed.currentParagraph,
      isEnding: 'victory' as const,
      choices: [],
    },
  };
  assert.deepEqual(getGameStateStatusBadge(victoryState), {
    kind: 'victory',
    label: 'Победа',
  });

  const defeatState = {
    ...progressed,
    phase: 'gameover' as const,
  };
  assert.deepEqual(getGameStateStatusBadge(defeatState), {
    kind: 'defeat',
    label: 'Поражение',
  });
});

test('Спецификация 013 (Этап 3): матрица графа Тома IV (500 узлов, без циклов, без жёстких § N, все механики 007–011)', async () => {
  const {
    BOOK04_BLUEPRINT_NODES,
    BOOK04_ILLUSTRATION_MAP,
    buildBook04StructuralPrototype,
  } = await import('../data/offlineBooks/book-04/blueprint');
  const { validateOfflineBookGraph } = await import('./offlineBookValidator');
  const { shuffleOfflineBookParagraphs } = await import('./offlineBookShuffler');

  assert.equal(BOOK04_BLUEPRINT_NODES.length, 500);

  // Проверка строгой направленности вперёд по слоям (L -> L + 1, ноль обратных циклов)
  const layerByNode = new Map<number, number>();
  for (const node of BOOK04_BLUEPRINT_NODES) {
    layerByNode.set(node.number, node.layer);
  }
  for (const node of BOOK04_BLUEPRINT_NODES) {
    const srcLayer = node.layer;
    for (const c of node.choices) {
      assert.equal(
        layerByNode.get(c.targetParagraph),
        srcLayer + 1,
        `Нарушен слой перехода ${node.number} -> ${c.targetParagraph}`,
      );
      if (typeof c.failureTargetParagraph === 'number') {
        assert.equal(
          layerByNode.get(c.failureTargetParagraph),
          srcLayer + 1,
          `Нарушен слой провала ${node.number} -> ${c.failureTargetParagraph}`,
        );
      }
    }
    if (typeof node.victoryTargetParagraph === 'number') {
      assert.equal(layerByNode.get(node.victoryTargetParagraph), srcLayer + 1);
    }
    if (typeof node.enemy?.fleeTargetParagraph === 'number') {
      assert.equal(layerByNode.get(node.enemy.fleeTargetParagraph), srcLayer + 1);
    }
  }

  // Проверка использования всех 6 новых морских/стимпанк/подводных гравюр
  const usedIllustrations = new Set(Object.values(BOOK04_ILLUSTRATION_MAP));
  for (let idx = 17; idx <= 22; idx += 1) {
    assert.ok(
      usedIllustrations.has(`/engravings/engraving-${idx}.jpg`),
      `Ожидалась гравюра engraving-${idx}.jpg в карте иллюстраций Тома IV`,
    );
  }

  const prototype = buildBook04StructuralPrototype();
  assert.equal(prototype.outcomeEngravingTheme, 'maritime');

  // Проверка отсутствия жёстких § N в текстах, выборах и сносках прототипа
  const sectionMentionRegex = /§\s*\d+/;
  for (const p of Object.values(prototype.paragraphsMap)) {
    assert.equal(
      sectionMentionRegex.test(p.content.join(' ')),
      false,
      `Обнаружено жёсткое упоминание номера в § ${p.number}`,
    );
    if (p.loreNote) {
      assert.equal(sectionMentionRegex.test(p.loreNote.text), false);
    }
    for (const c of p.choices) {
      assert.equal(
        sectionMentionRegex.test(c.text),
        false,
        `Обнаружено жёсткое упоминание номера в выборе "${c.id}"`,
      );
    }
  }

  // Валидация линейного и детерминированно перемешанного графов
  for (const candidate of [prototype, shuffleOfflineBookParagraphs(prototype)]) {
    const report = validateOfflineBookGraph(candidate, { enforceLiteraryVolume: false });
    assert.equal(report.valid, true, `${report.errors.join(' | ')}`);
    assert.deepEqual(report.warnings, []);
    assert.equal(report.stats.paragraphsCount, 500);
    assert.equal(report.stats.reachableCount, 500);
    assert.deepEqual(report.stats.culminationDepthRange, { min: 65, max: 65 });
    assert.equal(report.stats.victoryEndings.length, 3);
    assert.equal(report.stats.culminationDefeatEndings.length, 4);
    assert.equal(report.stats.trapEndings.length, 4);
    assert.equal(report.stats.totalCombats, 10);
    assert.deepEqual(report.stats.missingEnemyTraits, []);
    assert.equal(report.stats.totalUniqueCluesAdded, 12);
    assert.equal(report.stats.maxRequiredCluesToVictory, 1);
    assert.deepEqual(report.stats.unobtainableRequiredClues, []);
    assert.deepEqual(report.stats.unobtainableEnemyWeaknessClues, []);
    assert.equal(report.stats.totalItemChoices, 6);
    assert.equal(report.stats.totalItemConsumptions, 4);
    assert.deepEqual(report.stats.unobtainableRequiredItems, []);
    assert.equal(report.stats.totalGoldChoices, 3);
    assert.deepEqual(report.stats.unaffordableGoldChoices, []);
    assert.deepEqual(report.stats.inconsistentGoldPricing, []);
    assert.deepEqual(report.stats.paragraphsWithoutFreeChoice, []);
    assert.equal(report.stats.totalLoreNotes, 34);
    assert.deepEqual(report.stats.missingOutcomeEngravings, []);
    assert.equal(report.stats.startWorldAnchorsCount, 0);
    assert.equal(report.stats.act1WorldAnchorsCount, 2);
    assert.equal(report.stats.delayedWorldAnchorsCount, 2);
  }

  // Проверка совместимости всех 4 улучшений экипировки Тома IV с движком слотов
  assert.equal(classifyEquipmentSlotItem('Абордажный клинок лоцмана'), 'weapon');
  assert.equal(classifyEquipmentSlotItem('Медный панцирь лоцмана'), 'armor');
  assert.equal(classifyEquipmentSlotItem('Стальной щит капера'), 'shield');
  assert.equal(classifyEquipmentSlotItem('Амулет удачи маячника'), null);

  let heroGearState = createInitialGameState(undefined, createDiceQueueRng([4, 4, 4, 4]), 'duelist');
  heroGearState = applyParagraphEffects(heroGearState, {
    itemsAdded: [
      'Абордажный клинок лоцмана',
      'Медный панцирь лоцмана',
      'Стальной щит капера',
      'Амулет удачи маячника',
    ],
  });
  assert.equal(heroGearState.equippedGear?.weapon, 'Абордажный клинок лоцмана');
  assert.equal(heroGearState.equippedGear?.armor, 'Медный панцирь лоцмана');
  assert.equal(heroGearState.equippedGear?.shield, 'Стальной щит капера');
  assert.deepEqual(
    heroGearState.inventory.map((item) => item.name),
    ['Амулет удачи маячника'],
  );
  const bonuses = computeEquipmentBonuses(heroGearState.inventory, heroGearState.equippedGear);
  assert.equal(bonuses.attackBonus, 1);
  assert.equal(bonuses.armorBonus, 1);
  assert.equal(bonuses.luckThresholdBonus, 1);
});

test('Защиты кульминации в gameEngine и offlineBookValidator: некрологи босса, weaknessClue, finalBossDefeated и блокировка обхода босса', async () => {
  const {
    buildCombatDefeatNecrologue,
    CULMINATION_BOSS_NECROLOGUE,
    isFinalBossEnemy,
    isOfflineChronicleBackstory,
    resolveCanonicalWeaknessClue,
  } = await import('./gameEngine');
  const { validateOfflineBookGraph } = await import('./offlineBookValidator');

  // 1. finalBossDefeated в createInitialGameState и normalizeLoadedGameState
  const fresh = createInitialGameState();
  assert.equal(fresh.finalBossDefeated, false);

  const migratedLegacy = normalizeLoadedGameState({
    ...fresh,
    finalBossDefeated: undefined,
  });
  assert.equal(migratedLegacy.finalBossDefeated, false);

  const migratedDefeated = normalizeLoadedGameState({
    ...fresh,
    finalBossDefeated: true,
  });
  assert.equal(migratedDefeated.finalBossDefeated, true);

  // 2. isOfflineChronicleBackstory
  assert.equal(
    isOfflineChronicleBackstory({
      actsPlan: {
        startingLocation: 'Таверна',
        heroBackstory: 'Бывший дознаватель Ордена Ночных Фонарей идёт по следу пропавшей печати.',
        keyClue: 'Имя Вал-Корра',
        midGuardian: 'Страж',
        finalBoss: 'Владыка Малкор',
        victoryCondition: 'Победить Малкора',
      },
    }),
    true,
  );
  assert.equal(
    isOfflineChronicleBackstory({
      actsPlan: {
        startingLocation: 'Гавань',
        heroBackstory: 'Вольный капитан торгового брига ищет пропавший маяк.',
        keyClue: 'Шифр бухты',
        midGuardian: 'Береговой страж',
        finalBoss: 'Адмирал Вейн',
        victoryCondition: 'Открыть маяк',
      },
    }),
    false,
  );
  assert.equal(isOfflineChronicleBackstory(null), false);

  // 3. isFinalBossEnemy
  const aiPlan = {
    startingLocation: 'Станция',
    heroBackstory: 'Вы — следопыт.',
    keyClue: 'Код шлюза',
    midGuardian: 'Железный голем',
    finalBoss: 'Архимаг Игнис, Повелитель Пепла',
    victoryCondition: 'Одолеть Архимага Игниса',
  };
  const bossByFlee: Enemy = {
    id: 'b1',
    name: 'Хранитель трона',
    skill: 11,
    stamina: 14,
    maxStamina: 14,
    canFlee: false,
  };
  const bossByName: Enemy = {
    id: 'b2',
    name: 'Игнис Повелитель Пепла',
    skill: 10,
    stamina: 12,
    maxStamina: 12,
    canFlee: true,
  };
  const ordinaryEnemy: Enemy = {
    id: 'e1',
    name: 'Пещерный мародёр',
    skill: 8,
    stamina: 8,
    maxStamina: 8,
    canFlee: true,
  };

  assert.equal(isFinalBossEnemy(bossByFlee, { visitedCount: 54, actsPlan: aiPlan }), false);
  assert.equal(isFinalBossEnemy(bossByFlee, { visitedCount: 55, actsPlan: aiPlan }), true);
  assert.equal(isFinalBossEnemy(bossByName, { visitedCount: 58, actsPlan: aiPlan }), true);
  assert.equal(isFinalBossEnemy(ordinaryEnemy, { visitedCount: 60, actsPlan: aiPlan }), false);

  // 4. resolveCanonicalWeaknessClue
  const clues = ['Истинное имя Вал-Корра', 'Медный перстень Старшего Механика', 'Тайное слово Зола'];
  assert.equal(resolveCanonicalWeaknessClue('  истинное имя вал-корра ', clues), 'Истинное имя Вал-Корра');
  assert.equal(resolveCanonicalWeaknessClue('Перстень Старшего Механика', clues), 'Медный перстень Старшего Механика');
  assert.equal(resolveCanonicalWeaknessClue('Секрет слова Золы', clues), 'Тайное слово Зола');
  assert.equal(resolveCanonicalWeaknessClue('Неизвестная руна', clues), 'Неизвестная руна');
  assert.equal(resolveCanonicalWeaknessClue('   ', clues), undefined);

  // 5. CULMINATION_BOSS_NECROLOGUE и buildCombatDefeatNecrologue (нейтральный, хроникальный, бегство, совместимость)
  const bossCombat = initCombatState(bossByFlee, 424);
  const neutralBossNecrologue = buildCombatDefeatNecrologue(bossCombat, 420, {
    visitedCount: 58,
    isFinalBoss: true,
    isOfflineChronicleHero: false,
  });
  assert.equal(neutralBossNecrologue.title, CULMINATION_BOSS_NECROLOGUE.title);
  assert.equal(neutralBossNecrologue.title, 'Павший на пороге разгадки');
  assert.equal(neutralBossNecrologue.content.join(' ').includes('Ночных Фонарей'), false);

  const chronicleBossNecrologue = buildCombatDefeatNecrologue(bossCombat, 420, {
    visitedCount: 58,
    isFinalBoss: true,
    isOfflineChronicleHero: true,
    illustrationUrl: '/engravings/ending-combat.jpg',
  });
  assert.equal(chronicleBossNecrologue.title, 'Павший на пороге разгадки');
  assert.ok(chronicleBossNecrologue.content.join(' ').includes('Ордена Ночных Фонарей'));
  assert.ok(chronicleBossNecrologue.content.join(' ').includes('старый медный жетон дознавателя'));
  assert.equal(chronicleBossNecrologue.illustrationUrl, '/engravings/ending-combat.jpg');

  const fleeFailCombat = {
    ...bossCombat,
    status: 'defeat' as const,
    history: [
      {
        round: 1,
        heroRoll: [1, 1] as const,
        heroAttackStrength: 0,
        enemyRoll: [1, 1] as const,
        enemyAttackStrength: 0,
        outcome: 'enemy_hit' as const,
        heroDamageTaken: 2,
        enemyDamageTaken: 0,
        summary: 'Отступление не удалось (-2 Выносливости).',
      },
    ],
  };
  const fleeBossNecrologue = buildCombatDefeatNecrologue(fleeFailCombat, 420, {
    visitedCount: 58,
    isFinalBoss: true,
    isOfflineChronicleHero: true,
  });
  assert.equal(fleeBossNecrologue.title, 'Роковое отступление');

  // Обратная совместимость без новых опций
  const compatNecrologue = buildCombatDefeatNecrologue(bossCombat, 35);
  assert.notEqual(compatNecrologue.title, 'Павший на пороге разгадки');

  // 6. Негативная проверка валидатора: обход финального босса к победе и отсутствие босса на глубине >= minBossDepth
  const makeBossBypassTestBook = (withBypassEdge: boolean, withBoss: boolean) => {
    const paragraphsMap: Record<number, StoryParagraph> = {};
    const fillerTraits = ['armored', 'heavy_strike', 'regenerating', 'fire_vulnerable'] as const;
    for (let i = 1; i <= 59; i += 1) {
      const choices: ParagraphChoice[] = [
        { id: `c-${i}`, text: `Шаг ${i + 1}`, targetParagraph: i + 1, type: 'normal' },
      ];
      if (withBypassEdge && i === 57) {
        choices.push({ id: 'c-bypass', text: 'Обход к финалу', targetParagraph: 61, type: 'normal' });
      }
      const fillerEnemy =
        i >= 10 && i <= 13
          ? {
              id: `e-${i}`,
              name: `Страж ${i}`,
              skill: 7,
              stamina: 6,
              maxStamina: 6,
              trait: fillerTraits[i - 10],
              fleeTargetParagraph: i + 1,
            }
          : undefined;
      paragraphsMap[i] = {
        number: i,
        content: [`Текст ${i}`],
        ...(i === 2 ? { effects: { cluesAdded: ['Ключевая Улика'], worldAnchorsAdded: ['Якорь 1'] } } : {}),
        ...(fillerEnemy ? { enemy: fillerEnemy, victoryTargetParagraph: i + 1 } : {}),
        ...(withBoss && i === 59
          ? {
              enemy: {
                id: 'final-boss',
                name: 'Владыка',
                skill: 10,
                stamina: 12,
                maxStamina: 12,
                weaknessClue: 'Ключевая Улика',
                canFlee: false,
              },
              victoryTargetParagraph: 60,
            }
          : {}),
        choices,
      };
    }
    paragraphsMap[60] = {
      number: 60,
      content: ['Развязка'],
      choices: [
        {
          id: 'c-60-v',
          text: 'Победа',
          targetParagraph: 61,
          type: 'clue_required',
          requiredClue: 'Ключевая Улика',
        },
      ],
    };
    paragraphsMap[61] = {
      number: 61,
      content: ['Финал'],
      isEnding: 'victory',
      endingCause: 'victory',
      illustrationUrl: '/engravings/ending-victory.jpg',
      choices: [],
    };
    return {
      id: 'boss-bypass-test',
      title: 'Тест босса',
      subtitle: 'Тест',
      synopsis: 'Тест',
      coverImage: '/covers/black-fortress.jpg',
      paragraphsCount: 61,
      estimatedSteps: '60',
      paragraphsMap,
    };
  };

  const baseTestOpts = {
    minParagraphs: 1,
    maxParagraphs: 100,
    minVictoryEndings: 1,
    minDefeatEndings: 0,
    minTrapEndings: 0,
    minCombats: 0,
    minLoreNotes: 0,
    minClues: 0,
    minAct1WorldAnchors: 0,
    minDelayedWorldAnchors: 0,
    minItemChoices: 0,
    minItemConsumptions: 0,
    enforceLiteraryVolume: false,
    enforceMandatoryFinalBoss: true,
    minBossDepth: 55,
  };

  const bypassReport = validateOfflineBookGraph(makeBossBypassTestBook(true, true), baseTestOpts);
  assert.equal(bypassReport.valid, false);
  assert.equal(bypassReport.stats.finalBossParagraph, 59);
  assert.deepEqual(bypassReport.stats.bossBypassVictoryEndings, [61]);
  assert.ok(bypassReport.errors.some((e) => e.includes('можно обойти')));

  const missingBossReport = validateOfflineBookGraph(makeBossBypassTestBook(false, false), baseTestOpts);
  assert.equal(missingBossReport.valid, false);
  assert.equal(missingBossReport.stats.finalBossParagraph, null);
  assert.ok(missingBossReport.errors.some((e) => e.includes('Отсутствует обязательный главный босс')));

  const cleanBossReport = validateOfflineBookGraph(makeBossBypassTestBook(false, true), baseTestOpts);
  assert.equal(cleanBossReport.valid, true, cleanBossReport.errors.join(' | '));
  assert.equal(cleanBossReport.stats.finalBossParagraph, 59);
  assert.deepEqual(cleanBossReport.stats.bossBypassVictoryEndings, []);
});

test('Улучшения движка: реальный бросок luckCheckResult, зелья consumeInventoryItem, явные itemModifiers и совместная ресурсная проверка графа', async () => {
  const { validateOfflineBookGraph } = await import('./offlineBookValidator');

  // 1. applyLuckInCombat возвращает реальные кости luckCheckResult
  const rng = createDiceQueueRng([2, 3]); // сумма 5 <= 9
  const baseHero: HeroStats = {
    skill: { current: 9, max: 9 },
    stamina: { current: 16, max: 20 },
    luck: { current: 9, max: 9 },
    gold: 10,
    provisions: 2,
  };
  const enemy: Enemy = {
    id: 'luck-foe',
    name: 'Тролль',
    skill: 8,
    stamina: 8,
    maxStamina: 8,
  };
  const combat0 = initCombatState(enemy, 25);
  const combatAfterRound = {
    ...combat0,
    round: 1,
    canTestLuckThisRound: true,
    history: [
      {
        round: 1,
        heroRoll: [5, 5] as const,
        heroAttackStrength: 19,
        enemyRoll: [2, 2] as const,
        enemyAttackStrength: 12,
        outcome: 'hero_hit' as const,
        heroDamageTaken: 0,
        enemyDamageTaken: 2,
        summary: 'Удар героя.',
      },
    ],
    enemy: { ...enemy, stamina: 6 },
  };
  const luckOutcome = applyLuckInCombat(baseHero, combatAfterRound, rng);
  assert.ok(luckOutcome.luckCheckResult);
  assert.deepEqual(luckOutcome.luckCheckResult?.roll, [2, 3]);
  assert.equal(luckOutcome.luckCheckResult?.rollTotal, 5);
  assert.equal(luckOutcome.luckCheckResult?.targetValue, 9);
  assert.equal(luckOutcome.luckCheckResult?.success, true);
  assert.equal(luckOutcome.hero.luck.current, 8);

  // 2. Расходуемые зелья и эликсиры (consumeInventoryItem & canUseConsumableItem)
  let itemState: GameState = {
    ...createInitialGameState(),
    phase: 'reading',
    hero: {
      skill: { current: 8, max: 9 },
      stamina: { current: 10, max: 18 },
      luck: { current: 6, max: 9 },
      gold: 10,
      provisions: 1,
    },
    inventory: [
      { id: 'pot-1', name: 'Целебное зелье', description: 'Лечит раны' },
      {
        id: 'pot-2',
        name: 'Склянка боевой ярости',
        description: 'Можно пить в бою',
        isConsumable: true,
        consumableEffect: { staminaDelta: 4, skillDelta: 2, combatUsable: true },
      },
    ],
  };

  assert.equal(canUseConsumableItem(itemState, itemState.inventory[0]!), true);
  itemState = consumeInventoryItem(itemState, 'Целебное зелье');
  assert.equal(itemState.hero.stamina.current, 14);
  assert.equal(itemState.inventory.length, 1);

  // Внезапно начавшийся бой блокирует небоевые зелья, но разрешает combatUsable
  const combatItemState = {
    ...itemState,
    phase: 'combat' as const,
    combat: initCombatState(enemy, 30),
  };
  assert.equal(
    canUseConsumableItem(combatItemState, { name: 'Целебное зелье' }),
    false,
  );
  assert.equal(
    canUseConsumableItem(combatItemState, combatItemState.inventory[0]!),
    true,
  );
  const afterCombatPotion = consumeInventoryItem(combatItemState, 'pot-2');
  assert.equal(afterCombatPotion.hero.stamina.current, 18); // ограничено max=18
  assert.equal(afterCombatPotion.hero.skill.current, 9); // ограничено max=9
  assert.equal(afterCombatPotion.inventory.length, 0);

  // 3. Явные itemModifiers от AI сохраняются на слотах, в инвентаре и через normalizeLoadedGameState
  const modState0 = createInitialGameState();
  const modState1 = applyParagraphEffects(modState0, {
    staminaDelta: 0,
    luckDelta: 0,
    goldDelta: 0,
    itemsAdded: ['Клинок Зари', 'Талисман Совы'],
    itemsRemoved: [],
    itemModifiers: [
      { itemName: 'Клинок Зари', attackBonus: 2, description: 'Пылает в темноте' },
      { itemName: 'Талисман Совы', luckThresholdBonus: 1, description: 'Помогает с проверками' },
    ],
  });
  assert.equal(modState1.equippedGear?.weapon, 'Клинок Зари');
  assert.deepEqual(modState1.equippedGear?.weaponModifiers, { attackBonus: 2 });
  const bonuses = computeEquipmentBonuses(modState1.inventory, modState1.equippedGear);
  assert.equal(bonuses.attackBonus, 2);
  assert.equal(bonuses.luckThresholdBonus, 1);

  const reloaded = normalizeLoadedGameState(JSON.parse(JSON.stringify(modState1)));
  assert.ok(reloaded);
  assert.deepEqual(reloaded?.equippedGear?.weaponModifiers, { attackBonus: 2 });
  assert.deepEqual(
    reloaded?.inventory.find((i) => i.name === 'Талисман Совы')?.modifiers,
    { luckThresholdBonus: 1 },
  );

  // Снятие оружия очищает weaponModifiers
  const disarmed = applyParagraphEffects(reloaded!, {
    staminaDelta: 0,
    luckDelta: 0,
    goldDelta: 0,
    itemsAdded: [],
    itemsRemoved: ['Клинок Зари'],
  });
  assert.equal(disarmed.equippedGear?.weapon, null);
  assert.equal(disarmed.equippedGear?.weaponModifiers, undefined);

  // 4. Совместная проверка ресурсов в validateOfflineBookGraph ловит взаимоисключающие ветки
  const incompatibleBook = {
    id: 'joint-resource-fail',
    title: 'Конфликт ресурсов',
    subtitle: 'Тест',
    synopsis: 'Тест',
    coverImage: '/covers/black-fortress.jpg',
    paragraphsCount: 5,
    estimatedSteps: '4',
    paragraphsMap: {
      1: {
        number: 1,
        content: ['Старт'],
        choices: [
          { id: 'c1', text: 'Взять улику', targetParagraph: 2, type: 'normal' as const },
          { id: 'c2', text: 'Взять золото', targetParagraph: 3, type: 'normal' as const },
        ],
      },
      2: {
        number: 2,
        content: ['Улика без золота'],
        effects: { cluesAdded: ['Ключ'], goldDelta: -10 },
        choices: [{ id: 'c2-4', text: 'К воротам', targetParagraph: 4, type: 'normal' as const }],
      },
      3: {
        number: 3,
        content: ['Золото без улики'],
        effects: { goldDelta: 10 },
        choices: [{ id: 'c3-4', text: 'К воротам', targetParagraph: 4, type: 'normal' as const }],
      },
      4: {
        number: 4,
        content: ['Ворота требуют сразу и улику, и 15 золота'],
        choices: [
          {
            id: 'c4-5',
            text: 'Войти к победе',
            targetParagraph: 5,
            type: 'clue_required' as const,
            requiredClue: 'Ключ',
            requiredGold: 15,
          },
          {
            id: 'c4-dead',
            text: 'Уйти ни с чем',
            targetParagraph: 5,
            type: 'normal' as const,
          },
        ],
      },
      5: {
        number: 5,
        content: ['Финал'],
        isEnding: 'victory' as const,
        endingCause: 'victory' as const,
        illustrationUrl: '/engravings/ending-victory.jpg',
        choices: [],
      },
    },
  };
  // Делаем § 4 единственным путём через замок (убираем c4-dead и ставим тупиковый провал для 2-й ветки)
  incompatibleBook.paragraphsMap[4] = {
    number: 4,
    content: ['Ворота требуют и улику, и золото'],
    choices: [
      {
        id: 'c4-5',
        text: 'Войти к победе',
        targetParagraph: 5,
        type: 'clue_required' as const,
        requiredClue: 'Ключ',
        requiredGold: 15,
      },
    ],
  };

  const incompatibleReport = validateOfflineBookGraph(incompatibleBook, {
    minParagraphs: 1,
    maxParagraphs: 10,
    minVictoryEndings: 1,
    minDefeatEndings: 0,
    minTrapEndings: 0,
    minCombats: 0,
    minLoreNotes: 0,
    minClues: 0,
    minAct1WorldAnchors: 0,
    minDelayedWorldAnchors: 0,
    minItemChoices: 0,
    minItemConsumptions: 0,
    enforceLiteraryVolume: false,
    enforceMandatoryFinalBoss: false,
  });
  assert.equal(incompatibleReport.valid, false);
  assert.ok(
    incompatibleReport.errors.some((err) =>
      err.includes('единому ресурсно-согласованному пути'),
    ),
  );
});
