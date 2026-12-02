import test from 'node:test';
import assert from 'node:assert/strict';
import type { Enemy, KeyValueStorage, ParagraphChoice } from '../types/game';
import {
  applyLuckInCombat,
  applyParagraphEffects,
  canSelectChoice,
  clearAutosave,
  consumeProvision,
  createInitialGameState,
  deleteBookmarkSlot,
  exportSaveToJson,
  initCombatState,
  loadAutosave,
  loadBookmarks,
  loadBookmarkSlot,
  parseImportedSaveJson,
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
  RANDOM_QUEST_PREMISES,
  pickRandomQuestPremise,
  stripInlineImagesFromState,
  DEFAULT_QUEST_PRESETS,
  decomposeModifierToFixedDice,
} from './gameEngine';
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

  const itemNames = initial.inventory.map((i) => i.name);
  assert.deepEqual(itemNames, ['Меч', 'Кожаный доспех', 'Рюкзак', 'Фляга']);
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
});

test('T026: иллюстрационные промпты offlineChapters работают корректно', () => {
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
    RANDOM_THEME_MISSIONS,
    RANDOM_THEME_MISSION_TITLES,
    RANDOM_THEME_COMPLICATIONS,
    deriveBookTitleFromTheme,
    generateRandomQuestTheme,
  } = await import('./gameEngine');

  assert.equal(RANDOM_THEME_LOCATIONS.length, 12);
  assert.equal(RANDOM_THEME_LOCATION_TITLES.length, 12);
  assert.equal(RANDOM_THEME_MISSIONS.length, 12);
  assert.equal(RANDOM_THEME_MISSION_TITLES.length, 12);
  assert.equal(RANDOM_THEME_COMPLICATIONS.length, 12);

  const firstGenerated = generateRandomQuestTheme(undefined, () => 0);
  assert.ok(typeof firstGenerated.title === 'string' && firstGenerated.title.trim().length > 3);
  assert.ok(typeof firstGenerated.theme === 'string' && firstGenerated.theme.trim().length > 20);
  assert.equal(firstGenerated.title, RANDOM_THEME_LOCATION_TITLES[0]);
  assert.ok(firstGenerated.theme.includes(RANDOM_THEME_MISSIONS[0]));
  assert.ok(firstGenerated.theme.includes(RANDOM_THEME_LOCATIONS[0]));
  assert.ok(firstGenerated.theme.includes(RANDOM_THEME_COMPLICATIONS[0]));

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

test('Спецификация 006 (T075): каталог из 16 встроенных панорамных гравюр и детерминированный тематический выбор без повторов', async () => {
  const {
    BUILTIN_PARAGRAPH_ENGRAVINGS,
    CUSTOM_DEFAULT_COVER_IMAGE_PATH,
    pickNextBuiltinEngraving,
  } = await import('./gameEngine');

  assert.equal(CUSTOM_DEFAULT_COVER_IMAGE_PATH, '/covers/custom-default-cover.jpg');
  assert.equal(BUILTIN_PARAGRAPH_ENGRAVINGS.length, 16);

  // Все 16 путей ведут в /engravings/engraving-01.jpg .. /engravings/engraving-16.jpg
  for (let i = 1; i <= 16; i += 1) {
    const padded = String(i).padStart(2, '0');
    const item = BUILTIN_PARAGRAPH_ENGRAVINGS[i - 1];
    assert.equal(item.id, `engraving-${padded}`);
    assert.equal(item.url, `/engravings/engraving-${padded}.jpg`);
    assert.ok(item.keywords.length >= 4);
  }

  // Тематическое совпадение по ключевым словам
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

  // За 16 последовательных вызовов все 16 гравюр выдаются ровно по одному разу без единого повтора
  let usedIds: readonly string[] = [];
  const seenInFirstCycle = new Set<string>();

  for (let step = 0; step < 16; step += 1) {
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
      `Гравюра ${result.engravingId} не должна повторяться внутри цикла из 16 показов`,
    );
    seenInFirstCycle.add(result.engravingId);
    usedIds = result.nextUsedEngravingIds;
  }

  assert.equal(seenInFirstCycle.size, 16);
  assert.equal(usedIds.length, 16);

  // На 17-м вызове пул сбрасывается, но последняя (16-я) гравюра исключается, чтобы избежать двух одинаковых гравюр подряд
  const lastOfFirstCycle = usedIds[usedIds.length - 1];
  const seventeenthPick = pickNextBuiltinEngraving(
    {
      number: 17,
      title: 'Новая глава',
      content: ['Дорога уходит за поворот.'],
    },
    usedIds,
    () => 0,
  );
  assert.notEqual(seventeenthPick.engravingId, lastOfFirstCycle);
  assert.deepEqual(seventeenthPick.nextUsedEngravingIds, [
    lastOfFirstCycle,
    seventeenthPick.engravingId,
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

test('Спецификация 007 (T084): einkHardwareKeys распознаёт 3 физические кнопки ONYX BOOX Darwin X, рассчитывает шаг прокрутки 80% и нижнюю границу', async () => {
  const {
    EINK_HARDWARE_HINT_TEXT,
    isForwardPageKey,
    isBackwardPageKey,
    isHardwareBackKey,
    calculatePageScrollStep,
    isScrolledToBottom,
  } = await import('./einkHardwareKeys');

  assert.equal(
    EINK_HARDWARE_HINT_TEXT,
    'Боковые кнопки и края экрана: листание • Нижняя кнопка: назад',
  );

  // Правая боковая физическая кнопка («Вперёд»)
  assert.equal(isForwardPageKey('PageDown'), true);
  assert.equal(isForwardPageKey('ArrowDown'), true);
  assert.equal(isForwardPageKey('VolumeDown'), true);
  assert.equal(isForwardPageKey('AudioVolumeDown'), true);
  assert.equal(isForwardPageKey('Unidentified', 'PageDown'), true);
  assert.equal(isForwardPageKey('PageUp'), false);
  assert.equal(isForwardPageKey('Enter'), false);

  // Левая боковая физическая кнопка («Назад»)
  assert.equal(isBackwardPageKey('PageUp'), true);
  assert.equal(isBackwardPageKey('ArrowUp'), true);
  assert.equal(isBackwardPageKey('VolumeUp'), true);
  assert.equal(isBackwardPageKey('AudioVolumeUp'), true);
  assert.equal(isBackwardPageKey('Unidentified', 'PageUp'), true);
  assert.equal(isBackwardPageKey('PageDown'), false);

  // Нижняя центральная кнопка («Назад / Возврат»)
  assert.equal(isHardwareBackKey('Escape'), true);
  assert.equal(isHardwareBackKey('GoBack'), true);
  assert.equal(isHardwareBackKey('BrowserBack'), true);
  assert.equal(isHardwareBackKey('PageDown'), false);

  // Шаг прокрутки 80% от логической высоты экрана ONYX BOOX Darwin X (724px -> 579px)
  assert.equal(calculatePageScrollStep(724), 579);
  assert.equal(calculatePageScrollStep(1000), 800);
  assert.equal(calculatePageScrollStep(50), 80); // нижний предел безопасности 80px
  assert.equal(calculatePageScrollStep(0), 480); // fallback при некорректной высоте

  // Определение достижения конца текста параграфа
  assert.equal(isScrolledToBottom(0, 724, 1500), false);
  assert.equal(isScrolledToBottom(760, 724, 1500), false);
  assert.equal(isScrolledToBottom(764, 724, 1500), true); // 764 + 724 = 1488 >= 1500 - 12
  assert.equal(isScrolledToBottom(0, 724, 724), true);
});

test('Спецификация 007 (T084): масштабирование шрифта (16..24px), сохранение в localStorage (eink_font_size) и Pinch-to-Zoom', async () => {
  const {
    EINK_FONT_SIZES,
    DEFAULT_EINK_FONT_SIZE,
    EINK_FONT_SIZE_STORAGE_KEY,
    normalizeEinkFontSize,
    loadEinkFontSize,
    saveEinkFontSize,
    stepEinkFontSize,
    evaluatePinchFontZoom,
  } = await import('./einkHardwareKeys');

  assert.deepEqual(EINK_FONT_SIZES, [16, 18, 20, 22, 24]);
  assert.equal(DEFAULT_EINK_FONT_SIZE, 20);
  assert.equal(EINK_FONT_SIZE_STORAGE_KEY, 'eink_font_size');

  // Нормализация к ближайшему шагу шкалы
  assert.equal(normalizeEinkFontSize(20), 20);
  assert.equal(normalizeEinkFontSize('22'), 22);
  assert.equal(normalizeEinkFontSize(12), 16);
  assert.equal(normalizeEinkFontSize(30), 24);
  assert.equal(normalizeEinkFontSize('invalid'), 20);

  // Циклическое переключение кнопкой «Аа»: 16 -> 18 -> 20 -> 22 -> 24 -> 16
  assert.equal(stepEinkFontSize(16, 'cycle'), 18);
  assert.equal(stepEinkFontSize(18, 'cycle'), 20);
  assert.equal(stepEinkFontSize(20, 'cycle'), 22);
  assert.equal(stepEinkFontSize(22, 'cycle'), 24);
  assert.equal(stepEinkFontSize(24, 'cycle'), 16);

  // Ступенчатое увеличение/уменьшение щипком (ограничено 16..24)
  assert.equal(stepEinkFontSize(20, 'increase'), 22);
  assert.equal(stepEinkFontSize(24, 'increase'), 24);
  assert.equal(stepEinkFontSize(20, 'decrease'), 18);
  assert.equal(stepEinkFontSize(16, 'decrease'), 16);

  // Сохранение и загрузка из localStorage (eink_font_size)
  const storage = createMemoryStorage();
  assert.equal(loadEinkFontSize(storage), 20);
  assert.equal(saveEinkFontSize(22, storage), 22);
  assert.equal(storage.getItem('eink_font_size'), '22');
  assert.equal(loadEinkFontSize(storage), 22);

  // Оценка жеста Pinch-to-Zoom двумя пальцами
  assert.equal(evaluatePinchFontZoom(100, 140), 'increase');
  assert.equal(evaluatePinchFontZoom(140, 100), 'decrease');
  assert.equal(evaluatePinchFontZoom(100, 115), null); // внутри мёртвой зоны (< 28px)
  assert.equal(evaluatePinchFontZoom(0, 100), null);
});

test('deviceInfo: определение модели электронной книги из Capacitor Device API и формирование заголовка E-Ink Edition', async () => {
  const {
    EINK_EDITION_BASE_LABEL,
    detectEinkDeviceModel,
    formatDeviceModelName,
    formatEinkEditionHeader,
    parseAndroidModelFromUserAgent,
  } = await import('./deviceInfo');

  assert.equal(EINK_EDITION_BASE_LABEL, 'E-Ink Edition');

  // 1. Форматирование производителя и модели из android.os.Build без дублирования
  assert.equal(
    formatDeviceModelName({ manufacturer: 'ONYX', model: 'Darwin X', platform: 'android' }),
    'ONYX Darwin X',
  );
  assert.equal(
    formatDeviceModelName({
      manufacturer: 'ONYX',
      model: 'ONYX BOOX Darwin X',
      platform: 'android',
    }),
    'ONYX BOOX Darwin X',
  );
  assert.equal(
    formatDeviceModelName({
      manufacturer: 'PocketBook',
      model: 'PB743G',
      platform: 'android',
    }),
    'PocketBook PB743G',
  );
  assert.equal(
    formatDeviceModelName({
      manufacturer: 'unknown',
      model: 'unknown',
      platform: 'android',
    }),
    null,
  );
  // На десктопном веб-браузере общие названия ОС игнорируются
  assert.equal(
    formatDeviceModelName({
      manufacturer: 'Apple Computer, Inc.',
      model: 'Macintosh',
      platform: 'web',
    }),
    null,
  );

  // 2. Заголовок в верхней шапке
  assert.equal(formatEinkEditionHeader(null), 'E-Ink Edition');
  assert.equal(formatEinkEditionHeader(''), 'E-Ink Edition');
  assert.equal(formatEinkEditionHeader('unknown'), 'E-Ink Edition');
  assert.equal(formatEinkEditionHeader('ONYX BOOX Poke 5'), 'E-Ink Edition · ONYX BOOX Poke 5');

  // 3. Fallback из Android User-Agent (включая отсев редуцированного маркера 'K')
  assert.equal(
    parseAndroidModelFromUserAgent(
      'Mozilla/5.0 (Linux; Android 11; ONYX BOOX Darwin X Build/RKQ1.211119.001) AppleWebKit/537.36',
    ),
    'ONYX BOOX Darwin X',
  );
  assert.equal(
    parseAndroidModelFromUserAgent(
      'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36',
    ),
    null,
  );

  // 4. detectEinkDeviceModel: приоритет Capacitor Android, затем Client Hints, затем User-Agent
  const fromCapacitor = await detectEinkDeviceModel({
    getDeviceInfo: async () => ({
      manufacturer: 'ONYX',
      model: 'BOOX Palma',
      platform: 'android',
    }),
    getHighEntropyModel: async () => 'IgnoredHint',
    userAgent: 'Mozilla/5.0 (Linux; Android 11; FallbackModel) AppleWebKit/537.36',
  });
  assert.equal(fromCapacitor, 'ONYX BOOX Palma');

  const fromFallbackAfterError = await detectEinkDeviceModel({
    getDeviceInfo: async () => {
      throw new Error('Plugin unavailable');
    },
    getHighEntropyModel: async () => 'BOOX Leaf 2',
    userAgent: '',
  });
  assert.equal(fromFallbackAfterError, 'BOOX Leaf 2');

  const fromUaFallback = await detectEinkDeviceModel({
    getDeviceInfo: async () => ({
      manufacturer: '',
      model: 'Linux x86_64',
      platform: 'web',
    }),
    getHighEntropyModel: async () => '',
    userAgent:
      'Mozilla/5.0 (Linux; Android 12; PocketBook InkPad Color 3; wv) AppleWebKit/537.36',
  });
  assert.equal(fromUaFallback, 'PocketBook InkPad Color 3');

  const nothingDetected = await detectEinkDeviceModel({
    getDeviceInfo: async () => ({
      manufacturer: 'Google Inc.',
      model: 'Macintosh',
      platform: 'web',
    }),
    getHighEntropyModel: async () => undefined,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
  });
  assert.equal(nothingDetected, null);
});
