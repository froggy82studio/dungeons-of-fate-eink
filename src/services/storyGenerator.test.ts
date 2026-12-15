import test from 'node:test';
import assert from 'node:assert/strict';
import type { KeyValueStorage } from '../types/game';
import { createInitialGameState } from '../utils/gameEngine';
import {
  checkHasSelectedApiKey,
  clearStoredCustomApiKey,
  formatGeminiErrorMessage,
  getStoredCustomApiKey,
  handleProxyGenerationDisabledError,
  isApiKeyInvalidOrNotFoundError,
  isBuiltInProxyOrPlaceholderKey,
  isProxyGenerationDisabledError,
  resolveActiveApiKey,
  resolveVerifiedApiKey,
  SELECT_KEY_PROMPT_MESSAGE,
  setStoredCustomApiKey,
} from './apiKeyManager';
import {
  BOSS_ESCALATION_STEP_THRESHOLD,
  buildTurnPrompt,
  buildTurnPromptFromState,
  extractJsonFromModelText,
  GAMEBOOK_SYSTEM_PROMPT,
  generateNextParagraph,
  MAX_HISTORY_CONTEXT_ITEMS,
  MAX_PARAGRAPH_NUMBER,
  normalizeChoiceType,
  normalizeEnemyTrait,
  normalizeGeneratedParagraph,
  PARAGRAPH_RESPONSE_SCHEMA,
  resetCachedStoryModelForTests,
  STORY_MODEL_CANDIDATES,
  STORY_MODEL_NAME,
  StoryGeneratorError,
} from './storyGenerator';
import {
  buildBookCoverPrompt,
  buildCompactPollinationsCoverPrompt,
  buildCompactPollinationsParagraphPrompt,
  buildEnglishCoverSceneFromPremise,
  buildParagraphIllustrationPrompt,
  buildPollinationsImageUrl,
  clampPollinationsPromptPreservingTail,
  CLASSIC_90S_BOOK_COVER_STYLE_FORMULA,
  clearIllustrationCache,
  detectPollinationsColorPlaceholder,
  detectPollinationsLimitPlaceholder,
  EINK_COMPRESSION_QUALITY,
  EINK_COVER_MAX_WIDTH_PX,
  EINK_ENGRAVING_MAX_WIDTH_PX,
  extractInlineImageFromResponse,
  generateBookCoverIllustration,
  getIllustrationCacheStats,
  MAX_ILLUSTRATION_CACHE_ENTRIES,
  MAX_POLLINATIONS_COVER_PROMPT_LENGTH,
  MAX_POLLINATIONS_PARAGRAPH_PROMPT_LENGTH,
  POLLINATIONS_COLOR_PLATE_STYLE_FORMULA,
  POLLINATIONS_INK_ENGRAVING_STYLE_FORMULA,
  POLLINATIONS_PROMPT_MAX_LENGTH,
  quantizeRgbaToEink16Grayscale,
  trimPromptOnPhraseBoundary,
  ULTRA_WIDE_ENGRAVING_HEADPIECE_PROMPT,
  generateParagraphIllustration,
  getLastPollinationsOutcome,
  getLastPollinationsRequestTime,
  IMAGE_MODEL_CANDIDATES,
  MAX_ILLUSTRATION_WIDTH_PX,
  POLLINATIONS_RATE_LIMIT_MS,
  resetCachedImageModelForTests,
  resetPollinationsRateLimit,
} from './imageGenerator';

function createMemoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('T008: apiKeyManager игнорирует process.env.GEMINI_API_KEY без выбора пользователя, проверяет localStorage / window.aistudio и обрабатывает PROXY_GENERATION_DISABLED', async () => {
  const storage = createMemoryStorage();
  assert.equal(getStoredCustomApiKey(storage), '');

  const prevApiKey = process.env.API_KEY;
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'AIzaSyBuiltInEnvironmentTokenShouldBeIgnored';
  process.env.API_KEY = 'AIzaSyBuiltInEnvironmentTokenShouldBeIgnored';

  try {
    // Без пользовательского ключа в localStorage и без window.aistudio.hasSelectedApiKey()
    // ключ должен считаться НЕ подключённым даже при наличии process.env.GEMINI_API_KEY
    assert.equal(await checkHasSelectedApiKey(storage), false);
    assert.equal(resolveActiveApiKey(storage), '');
    assert.equal(await resolveVerifiedApiKey(storage), '');

    // Встроенные прокси-заглушки отклоняются
    assert.equal(isBuiltInProxyOrPlaceholderKey('AI_STUDIO_PROXY_TOKEN'), true);
    assert.equal(isBuiltInProxyOrPlaceholderKey('MY_GEMINI_API_KEY'), true);
    assert.equal(isBuiltInProxyOrPlaceholderKey('AIzaSyValidUserKey123'), false);

    // Сохранение пользовательского ключа в localStorage делает ключ валидным
    setStoredCustomApiKey('  AIzaSyTestKey123  ', storage);
    assert.equal(getStoredCustomApiKey(storage), 'AIzaSyTestKey123');
    assert.equal(resolveActiveApiKey(storage), 'AIzaSyTestKey123');
    assert.equal(await resolveVerifiedApiKey(storage), 'AIzaSyTestKey123');
    assert.equal(await checkHasSelectedApiKey(storage), true);

    clearStoredCustomApiKey(storage);
    assert.equal(getStoredCustomApiKey(storage), '');
    assert.equal(await checkHasSelectedApiKey(storage), false);
  } finally {
    if (prevApiKey !== undefined) {
      process.env.API_KEY = prevApiKey;
    } else {
      delete process.env.API_KEY;
    }
    if (prevGeminiKey !== undefined) {
      process.env.GEMINI_API_KEY = prevGeminiKey;
    } else {
      delete process.env.GEMINI_API_KEY;
    }
  }

  assert.equal(
    isApiKeyInvalidOrNotFoundError(new Error('Requested entity was not found.')),
    true,
  );
  assert.equal(
    isApiKeyInvalidOrNotFoundError(new Error('API_KEY_INVALID: key expired')),
    true,
  );
  assert.equal(
    isProxyGenerationDisabledError(
      new Error('{"error":{"code":403,"message":"PROXY_GENERATION_DISABLED","status":"PERMISSION_DENIED"}}'),
    ),
    true,
  );
  assert.equal(
    isApiKeyInvalidOrNotFoundError(new Error('PROXY_GENERATION_DISABLED')),
    true,
  );
  assert.equal(
    formatGeminiErrorMessage(
      new Error('{"error":{"code":403,"message":"Proxy generation is disabled (PROXY_GENERATION_DISABLED)","status":"PERMISSION_DENIED"}}'),
    ),
    SELECT_KEY_PROMPT_MESSAGE,
  );
  assert.equal(await handleProxyGenerationDisabledError(), SELECT_KEY_PROMPT_MESSAGE);
  assert.equal(
    isApiKeyInvalidOrNotFoundError(new Error('503 Service Unavailable')),
    false,
  );

  // Проверка разбора сырых JSON-ошибок @google/genai
  assert.ok(
    formatGeminiErrorMessage(
      new Error('{"error":{"code":404,"message":"models/gemini-2.5-flash is not found","status":"NOT_FOUND"}}'),
    ).includes('404'),
  );
  assert.ok(
    formatGeminiErrorMessage(
      new Error('{"error":{"code":400,"message":"User location is not supported for the API use.","status":"FAILED_PRECONDITION"}}'),
    ).includes('регион'),
  );
});

test('T009–T010 & T081: buildTurnPromptFromState сжимает историю до последних 12 параграфов и включает Память летописи', () => {
  assert.equal(MAX_HISTORY_CONTEXT_ITEMS, 12);
  assert.equal(MAX_PARAGRAPH_NUMBER, 550);

  const baseState = createInitialGameState(undefined, undefined, 'pathfinder');
  const historyNums = [1, 12, 24, 38, 51, 77, 104, 125, 160, 210, 275, 340, 412, 488, 520];
  const stateWithHistory = {
    ...baseState,
    chronicleMemory: {
      worldAnchors: ['Владыка Малкор', 'Скипетр Королей'],
      keyFacts: ['Пощадил старого гоблина у моста'],
    },
    clues: ['Тайное слово Зола'],
    history: historyNums.map((num) => ({
      number: num,
      summary: `Событие параграфа ${num}`,
      choiceMade: `Переход из ${num}`,
    })),
  };

  const promptParams = buildTurnPromptFromState(stateWithHistory, {
    chosenActionText: 'Отпереть массивный засов',
    targetParagraph: 142,
    diceOutcome: 'Проверка Удачи УСПЕШНА (выпало 5 при Удаче 9)',
  });

  // Должны остаться последние 12 записей (начиная с § 38 до § 520)
  assert.equal(promptParams.historySummary.length, 12);
  assert.ok(promptParams.historySummary[0].includes('§ 38'));
  assert.ok(promptParams.historySummary[11].includes('§ 520'));

  const promptText = buildTurnPrompt(promptParams);
  assert.ok(promptText.includes('СЕТТИНГ КВЕСТА: Тайна Чёрной Крепости'));
  assert.ok(promptText.includes('ПАМЯТЬ ЛЕТОПИСИ:'));
  assert.ok(promptText.includes('Владыка Малкор | Скипетр Королей'));
  assert.ok(promptText.includes('Пощадил старого гоблина у моста'));
  assert.ok(promptText.includes('Тайное слово Зола'));
  assert.ok(promptText.includes('Происхождение: Следопыт'));
  assert.ok(promptText.includes('ДЕЙСТВИЕ ИГРОКА: Отпереть массивный засов (переход к § 142)'));
  assert.ok(
    promptText.includes('РЕЗУЛЬТАТ БРОСКА / БОЯ: Проверка Удачи УСПЕШНА (выпало 5 при Удаче 9)'),
  );
});

test('T009–T010 & T029: normalizeChoiceType и normalizeGeneratedParagraph корректно валидируют ответ Gemini, включая illustrationPrompt и isMajorEvent', () => {
  assert.equal(normalizeChoiceType('LUCK_CHECK'), 'luck_check');
  assert.equal(normalizeChoiceType('skill_check'), 'skill_check');
  assert.equal(normalizeChoiceType('ITEM_REQUIRED'), 'item_required');
  assert.equal(normalizeChoiceType('NORMAL'), 'normal');

  const rawModelOutput = {
    paragraphNumber: 42,
    text: 'Вы входите в сводчатый зал старой башни.\n\nИз тени выступает скелет в ржавых латах и заносит зазубренный клинок.',
    illustrationPrompt: 'An undead skeleton warrior in rusted armor raising a notched sword in a vaulted stone tower hall',
    isMajorEvent: true,
    enemy: {
      name: 'Скелет-стражник',
      skill: 14, // должно быть ограничено до 11
      stamina: 2, // должно быть ограничено минимум до 4
    },
    stateChanges: {
      staminaDelta: -2,
      luckDelta: 0,
      goldDelta: 7,
      itemsAdded: ['Ржавый ключ'],
      itemsRemoved: [],
    },
    choices: [
      {
        id: 'c1',
        targetParagraph: 108,
        label: 'Обыскать каменный саркофаг после победы над стражем',
        type: 'NORMAL',
      },
      {
        id: 'c2',
        targetParagraph: 215,
        label: 'Испытайте свою Удачу, перепрыгивая провал в полу',
        type: 'luck_check',
      },
    ],
    isVictory: false,
  };

  const paragraph = normalizeGeneratedParagraph(rawModelOutput, {
    requestedParagraphNumber: 42,
    usedParagraphNumbers: [1, 14],
  });

  assert.equal(paragraph.number, 42);
  assert.equal(paragraph.content.length, 2);
  assert.equal(
    paragraph.illustrationPrompt,
    'An undead skeleton warrior in rusted armor raising a notched sword in a vaulted stone tower hall',
  );
  assert.equal(paragraph.isMajorEvent, true);
  assert.ok(paragraph.enemy);
  assert.equal(paragraph.enemy.name, 'Скелет-стражник');
  assert.equal(paragraph.enemy.skill, 11);
  assert.equal(paragraph.enemy.stamina, 4);
  assert.equal(paragraph.victoryTargetParagraph, 108);

  assert.equal(paragraph.effects?.staminaDelta, -2);
  assert.equal(paragraph.effects?.goldDelta, 7);
  assert.deepEqual(paragraph.effects?.itemsAdded, ['Ржавый ключ']);

  assert.equal(paragraph.choices.length, 2);
  assert.equal(paragraph.choices[0].type, 'normal');
  assert.equal(paragraph.choices[1].type, 'luck_check');
  assert.ok(typeof paragraph.choices[1].failureTargetParagraph === 'number');
  assert.notEqual(
    paragraph.choices[1].failureTargetParagraph,
    paragraph.choices[1].targetParagraph,
  );
});

test('T011: при отсутствии ключа generateNextParagraph выбрасывает StoryGeneratorError и не повреждает GameState', async () => {
  const emptyStorage = createMemoryStorage();
  const initialState = createInitialGameState();
  const snapshotBefore = JSON.stringify(initialState);

  const prevApiKey = process.env.API_KEY;
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  delete process.env.API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    await assert.rejects(
      async () => {
        await generateNextParagraph({
          state: initialState,
          chosenActionText: 'Открыть первую страницу',
          targetParagraph: 1,
          storage: emptyStorage,
        });
      },
      (err: unknown) => {
        assert.ok(err instanceof StoryGeneratorError);
        assert.equal(err.code, 'MISSING_API_KEY');
        assert.equal(err.requiresKeyReselection, true);
        assert.equal(err.canRetry, true);
        return true;
      },
    );
  } finally {
    if (prevApiKey !== undefined) process.env.API_KEY = prevApiKey;
    if (prevGeminiKey !== undefined) process.env.GEMINI_API_KEY = prevGeminiKey;
  }

  // Состояние игры осталось неизменным
  assert.equal(JSON.stringify(initialState), snapshotBefore);
});

test('STORY_MODEL_CANDIDATES содержит актуальную цепочку моделей и автоматически переключается при 404 и 429', async () => {
  assert.equal(STORY_MODEL_NAME, 'gemini-3.8-flash');
  assert.deepEqual(STORY_MODEL_CANDIDATES, [
    'gemini-3.8-flash',
    'gemini-4-hydrogen',
    'gemini-3.5-flash-lite',
  ]);

  resetCachedStoryModelForTests();
  const storage = createMemoryStorage();
  setStoredCustomApiKey('AIzaSyTestFallbackKey123', storage);
  const initialState = createInitialGameState();

  const attemptedModels: string[] = [];
  const paragraph = await generateNextParagraph({
    state: initialState,
    chosenActionText: 'Открыть тяжёлую кованую дверь',
    targetParagraph: 14,
    storage,
    client: {
      models: {
        generateContent: async ({ model }) => {
          attemptedModels.push(model);
          if (model === 'gemini-3.8-flash') {
            throw new Error(
              '{"error":{"code":404,"message":"models/gemini-3.8-flash is not found","status":"NOT_FOUND"}}',
            );
          }
          if (model === 'gemini-4-hydrogen') {
            throw new Error(
              '{"error":{"code":429,"message":"Resource exhausted","status":"RESOURCE_EXHAUSTED"}}',
            );
          }
          return {
            text: JSON.stringify({
              paragraphNumber: 14,
              text: 'Вы входите в гулкий зал старой твердыни.',
              illustrationPrompt: 'Echoing stone castle hall with iron chandeliers',
              isMajorEvent: false,
              stateChanges: {
                staminaDelta: 0,
                luckDelta: 0,
                goldDelta: 0,
                itemsAdded: [],
                itemsRemoved: [],
              },
              choices: [
                { id: 'c1', targetParagraph: 25, label: 'Идти к лестнице', type: 'normal' },
                { id: 'c2', targetParagraph: 38, label: 'Осмотреть камин', type: 'normal' },
              ],
              isVictory: false,
            }),
          };
        },
      },
    },
  });

  assert.deepEqual(attemptedModels, [
    'gemini-3.8-flash',
    'gemini-4-hydrogen',
    'gemini-3.5-flash-lite',
  ]);
  assert.equal(paragraph.number, 14);
  resetCachedStoryModelForTests();
});

test('T030: imageGenerator использует каскад gemini-3.1-flash-lite-image -> gemini-3.1-flash-image, строит промпты гравюр/обложек и возвращает null без ключа', async () => {
  assert.deepEqual(IMAGE_MODEL_CANDIDATES, [
    'gemini-3.1-flash-lite-image',
    'gemini-3.1-flash-image',
  ]);
  assert.equal(EINK_COVER_MAX_WIDTH_PX, 420);
  assert.equal(EINK_ENGRAVING_MAX_WIDTH_PX, 600);
  assert.equal(EINK_COMPRESSION_QUALITY, 0.75);
  assert.equal(MAX_ILLUSTRATION_WIDTH_PX, 420);
  assert.equal(POLLINATIONS_PROMPT_MAX_LENGTH, 750);

  const initialState = createInitialGameState();
  const coverPrompt = buildBookCoverPrompt(initialState.questPassport);
  assert.ok(coverPrompt.includes(CLASSIC_90S_BOOK_COVER_STYLE_FORMULA));
  assert.ok(coverPrompt.includes('NO text'));
  assert.ok(coverPrompt.includes('NO color'));

  const customSteamQuest = {
    id: 'custom-quest',
    title: 'Паровой бастион «Горгулья»',
    premise:
      'Забрать сердце упавшей звезды из эфирного реактора на палубе дрейфующего парового бастиона «Горгулья», до того как иссякнет последний заряд эфирного фонаря',
    coverPrompt: '',
  };
  const translatedScene = buildEnglishCoverSceneFromPremise(customSteamQuest);
  assert.ok(translatedScene.includes('steam-powered sky bastion'));
  assert.ok(translatedScene.includes('fallen star heart'));
  assert.ok(translatedScene.includes('brass arcane lantern'));

  // Ролевой отбор (макс. 1 локация + 1 объект + 1 угроза), без перегруза сцены
  const multiLocationQuest = {
    id: 'multi-loc',
    title: 'Подземелья Замка Ворона',
    premise:
      'Сквозь затопленные катакомбы в мрачном лесу к башням Замка Ворона за древним скипетром и гримуаром среди рунических печатей и стаи троллей',
    coverPrompt: '',
  };
  const roleScene = buildEnglishCoverSceneFromPremise(multiLocationQuest);
  assert.equal(roleScene.split(', ').length <= 3, true);
  assert.ok(!roleScene.includes('primeval dark forest'));

  const geminiCustomPrompt = buildBookCoverPrompt(customSteamQuest);
  assert.ok(geminiCustomPrompt.includes(CLASSIC_90S_BOOK_COVER_STYLE_FORMULA));
  assert.ok(geminiCustomPrompt.includes(customSteamQuest.premise));
  assert.ok(
    geminiCustomPrompt.indexOf('steam-powered sky bastion') <
      geminiCustomPrompt.indexOf(CLASSIC_90S_BOOK_COVER_STYLE_FORMULA),
  );

  const pollinationsCustomPrompt =
    buildCompactPollinationsCoverPrompt(customSteamQuest);
  assert.equal(MAX_POLLINATIONS_COVER_PROMPT_LENGTH, 750);
  assert.ok(
    pollinationsCustomPrompt.endsWith(CLASSIC_90S_BOOK_COVER_STYLE_FORMULA),
  );
  assert.ok(
    pollinationsCustomPrompt.indexOf('steam-powered sky bastion') <
      pollinationsCustomPrompt.indexOf(CLASSIC_90S_BOOK_COVER_STYLE_FORMULA),
  );
  assert.ok(pollinationsCustomPrompt.length <= MAX_POLLINATIONS_COVER_PROMPT_LENGTH);

  // Длинный англоязычный промпт аккуратно режется по границам фраз/слов, сохраняя точную формулу в пределах 750 символов
  const longEnglishQuest = {
    id: 'long-custom',
    title: 'Длинная тема',
    premise: 'A lone knight explores a sunken fortress',
    coverPrompt:
      'A lone medieval knight carrying a flickering iron lantern across a flooded cobblestone bridge, crumbling gothic fortress towers illuminated by violent violet lightning, ancient gargoyles perched along broken battlements, swirling storm mist rising from a dark chasm below, intricate bronze shield with dragon crest, moss-covered statues guarding an ancient iron portcullis above echoing vaults, weathered flagstones slick with cold rain, distant watchtower beacons burning along mountain peaks, heavy timber drawbridge chains straining in howling wind',
  };
  const longPollinationsPrompt = buildCompactPollinationsCoverPrompt(longEnglishQuest);
  assert.ok(longPollinationsPrompt.length <= MAX_POLLINATIONS_COVER_PROMPT_LENGTH);
  assert.ok(longPollinationsPrompt.endsWith(CLASSIC_90S_BOOK_COVER_STYLE_FORMULA));
  assert.equal(
    trimPromptOnPhraseBoundary('one two three, four five six, seven eight nine', 22),
    'one two three',
  );

  const engravingPrompt = buildParagraphIllustrationPrompt({
    number: 14,
    content: ['Вы идёте по коридору.'],
    illustrationPrompt: 'Stone dungeon corridor with an iron chest',
    isMajorEvent: false,
  });
  assert.ok(engravingPrompt.startsWith('Stone dungeon corridor with an iron chest.'));
  assert.ok(engravingPrompt.includes(ULTRA_WIDE_ENGRAVING_HEADPIECE_PROMPT));
  assert.ok(engravingPrompt.includes('black-and-white pen and ink woodcut engraving'));

  const majorScenePrompt = buildParagraphIllustrationPrompt({
    number: 85,
    content: ['Страж поднимает меч.'],
    illustrationPrompt: 'Armored skeleton guardian before a royal throne',
    isMajorEvent: true,
  });
  assert.ok(
    majorScenePrompt.startsWith('Armored skeleton guardian before a royal throne.'),
  );
  assert.ok(majorScenePrompt.includes('panoramic'));
  assert.ok(majorScenePrompt.includes('woodcut engraving'));
  assert.ok(majorScenePrompt.includes('NO color'));

  const longParagraphScene =
    'Ancient vaulted stone bridge spanning a mist-filled chasm #FFFFFF, flickering iron wall sconces casting long shadows across mossy flagstones, hooded rogue crouching behind a cracked marble pillar while ghostly sentinels patrol the far archway, distant storm lightning illuminating jagged cavern spires';
  const compactEngravingPrompt = buildCompactPollinationsParagraphPrompt({
    number: 14,
    content: ['Вы идёте по мосту.'],
    illustrationPrompt: longParagraphScene,
    isMajorEvent: false,
  });
  assert.equal(MAX_POLLINATIONS_PARAGRAPH_PROMPT_LENGTH, 750);
  assert.ok(compactEngravingPrompt.length <= MAX_POLLINATIONS_PARAGRAPH_PROMPT_LENGTH);
  assert.ok(compactEngravingPrompt.startsWith('Ancient vaulted stone bridge'));
  assert.ok(!compactEngravingPrompt.includes('#FFFFFF'));
  assert.ok(compactEngravingPrompt.endsWith(POLLINATIONS_INK_ENGRAVING_STYLE_FORMULA));

  const compactMajorPrompt = buildCompactPollinationsParagraphPrompt({
    number: 85,
    content: ['Страж поднимает меч.'],
    illustrationPrompt: 'Armored skeleton guardian before a royal throne',
    isMajorEvent: true,
  });
  assert.ok(compactMajorPrompt.length <= MAX_POLLINATIONS_PARAGRAPH_PROMPT_LENGTH);
  assert.ok(compactMajorPrompt.startsWith('Armored skeleton guardian'));
  assert.ok(compactMajorPrompt.endsWith(POLLINATIONS_COLOR_PLATE_STYLE_FORMULA));
  assert.ok(compactMajorPrompt.includes('NO color'));
  assert.ok(compactMajorPrompt.includes('NO text'));

  // T173: прямое усечение длинного промпта для Pollinations сохраняет стилевой хвост и запреты NO text, NO borders
  const overlongRaw =
    `${'ancient dark gothic stone dungeon corridor with flickering torches and iron chains, '.repeat(12)}end of corridor. ` +
    'black ink woodcut engraving on pure white background, NO text, NO borders';
  const clampedPollinations = clampPollinationsPromptPreservingTail(overlongRaw, 750);
  assert.ok(clampedPollinations.length <= 750);
  assert.ok(clampedPollinations.endsWith('NO text, NO borders'));
  const urlWithLongPrompt = buildPollinationsImageUrl({
    prompt: overlongRaw,
    width: 768,
    height: 1024,
    seed: 555123,
  });
  const encodedPromptPart = urlWithLongPrompt
    .split('/prompt/')[1]
    .split('?')[0];
  const decodedPrompt = decodeURIComponent(encodedPromptPart);
  assert.ok(decodedPrompt.length <= 750);
  assert.ok(decodedPrompt.endsWith('NO text, NO borders'));

  // Проверка извлечения inlineData из структуры ответа @google/genai
  const extracted = extractInlineImageFromResponse({
    candidates: [
      {
        content: {
          parts: [
            { text: 'Here is the illustration' },
            { inlineData: { mimeType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUg==' } },
          ],
        },
      },
    ],
  });
  assert.equal(extracted, 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==');
  assert.equal(extractInlineImageFromResponse({}), null);

  // При отсутствии ключа генераторы обложки и иллюстрации безопасно возвращают null без исключений
  const emptyStorage = createMemoryStorage();
  const prevApiKey = process.env.API_KEY;
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  delete process.env.API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    const coverResult = await generateBookCoverIllustration(initialState.questPassport, {
      forceRefresh: true,
      storage: emptyStorage,
    });
    assert.equal(coverResult, null);

    const paragraphResult = await generateParagraphIllustration(
      {
        number: 1,
        content: ['Начало пути.'],
        illustrationPrompt: 'Dungeon gate',
        isMajorEvent: false,
      },
      initialState.questPassport,
      {
        forceRefresh: true,
        storage: emptyStorage,
      },
    );
    assert.equal(paragraphResult, null);
  } finally {
    if (prevApiKey !== undefined) process.env.API_KEY = prevApiKey;
    if (prevGeminiKey !== undefined) process.env.GEMINI_API_KEY = prevGeminiKey;
  }
});

test('imageGenerator: резерв Pollinations.ai (768x1024 / 1024x448, таймаут 10с, таймер 46с) и детектор заглушки «Free limit reached»', async () => {
  clearIllustrationCache();
  resetCachedImageModelForTests();
  resetPollinationsRateLimit();

  const storage = createMemoryStorage();
  setStoredCustomApiKey('AIzaSyFreeTierKey123', storage);
  const initialState = createInitialGameState();

  const url = buildPollinationsImageUrl({
    prompt: 'Classic 1990s fantasy book cover',
    width: 768,
    height: 1024,
    seed: 123456,
  });
  assert.ok(
    url.startsWith(
      'https://image.pollinations.ai/prompt/Classic%201990s%20fantasy%20book%20cover?width=768&height=1024&model=flux&nologo=true&seed=123456',
    ),
  );

  // 1. При 429/403 от Gemini срабатывает Pollinations с размерами 768x1024 и возвращает data:image/jpeg;base64,...
  const attemptedImageModels: string[] = [];
  const requestedUrls: string[] = [];
  let fakeNow = 100_000;

  const mockJpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const coverUrl = await generateBookCoverIllustration(initialState.questPassport, {
    forceRefresh: true,
    storage,
    nowFn: () => fakeNow,
    geminiClient: {
      models: {
        generateContent: async ({ model }) => {
          attemptedImageModels.push(model);
          throw new Error(
            '{"error":{"code":429,"message":"Quota exceeded on free tier","status":"RESOURCE_EXHAUSTED"}}',
          );
        },
      },
    },
    fetchFn: (async (input: RequestInfo | URL) => {
      requestedUrls.push(String(input));
      return new Response(mockJpegBytes, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      });
    }) as typeof fetch,
  });

  assert.deepEqual(attemptedImageModels, [
    'gemini-3.1-flash-lite-image',
    'gemini-3.1-flash-image',
  ]);
  assert.equal(requestedUrls.length, 1);
  assert.ok(requestedUrls[0].includes('width=768&height=1024&model=flux&nologo=true'));
  assert.ok(coverUrl?.startsWith('data:image/jpeg;base64,'));
  assert.equal(getLastPollinationsRequestTime(), 100_000);

  // 2. Умный таймер 46 секунд: повторный запрос через 20 секунд НЕ обращается к Pollinations и возвращает null
  fakeNow += 20_000;
  let fetchCalledWithinCooldown = false;
  const skippedResult = await generateParagraphIllustration(
    {
      number: 7,
      content: ['Узкий тоннель.'],
      illustrationPrompt: 'Narrow tunnel',
      isMajorEvent: false,
    },
    initialState.questPassport,
    {
      forceRefresh: true,
      storage,
      nowFn: () => fakeNow,
      geminiClient: {
        models: {
          generateContent: async () => {
            throw new Error('{"error":{"code":403,"status":"PERMISSION_DENIED"}}');
          },
        },
      },
      fetchFn: (async () => {
        fetchCalledWithinCooldown = true;
        return new Response(mockJpegBytes, { status: 200 });
      }) as typeof fetch,
    },
  );
  assert.equal(fetchCalledWithinCooldown, false);
  assert.equal(skippedResult, null);

  // 3. Через 46+ секунд (46_000 мс) запрос гравюры снова идёт в Pollinations с размером 1024x448
  fakeNow += POLLINATIONS_RATE_LIMIT_MS;
  const engravingUrls: string[] = [];
  const engravingResult = await generateParagraphIllustration(
    {
      number: 8,
      content: ['Старый мост.'],
      illustrationPrompt: 'Old stone bridge over misty chasm',
      isMajorEvent: false,
    },
    initialState.questPassport,
    {
      forceRefresh: true,
      storage,
      nowFn: () => fakeNow,
      geminiClient: {
        models: {
          generateContent: async () => {
            throw new Error('{"error":{"code":404,"status":"NOT_FOUND"}}');
          },
        },
      },
      fetchFn: (async (input: RequestInfo | URL) => {
        engravingUrls.push(String(input));
        return new Response(mockJpegBytes, {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        });
      }) as typeof fetch,
    },
  );
  assert.equal(engravingUrls.length, 1);
  assert.ok(engravingUrls[0].includes('width=1024&height=448&model=flux&nologo=true'));
  assert.ok(engravingResult?.startsWith('data:image/jpeg;base64,'));

  // 4. При таймауте Pollinations безопасно возвращает null (Шаг 3: офлайн-резерв)
  fakeNow += POLLINATIONS_RATE_LIMIT_MS + 1000;
  const timeoutResult = await generateParagraphIllustration(
    {
      number: 9,
      content: ['Зал теней.'],
      illustrationPrompt: 'Hall of shadows',
      isMajorEvent: false,
    },
    initialState.questPassport,
    {
      forceRefresh: true,
      storage,
      nowFn: () => fakeNow,
      timeoutMs: 25,
      geminiClient: {
        models: {
          generateContent: async () => {
            throw new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}');
          },
        },
      },
      fetchFn: ((_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new Error('Aborted due to timeout'));
          });
        })) as typeof fetch,
    },
  );
  assert.equal(timeoutResult, null);

  // 5. Детектор заглушки «Free limit reached» в нижних 18% изображения
  const width = 100;
  const height = 100;
  const fillPixel = (
    buf: Uint8ClampedArray,
    x: number,
    y: number,
    r: number,
    g: number,
    b: number,
  ) => {
    const idx = (y * width + x) * 4;
    buf[idx] = r;
    buf[idx + 1] = g;
    buf[idx + 2] = b;
    buf[idx + 3] = 255;
  };

  // 5a. Синтетическая заглушка: верхние 82% цветные, нижние 18% — чистый белый прямоугольник с мелким текстом по центру
  const placeholderPixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (y < 82) {
        fillPixel(placeholderPixels, x, y, 40, 60, 120);
      } else {
        // Белый фон прямоугольника
        fillPixel(placeholderPixels, x, y, 255, 255, 255);
      }
    }
  }
  // Мелкий тёмный текст по центру (x: 35..65, y: 89..93)
  for (let y = 89; y <= 93; y++) {
    for (let x = 35; x <= 65; x += 2) {
      fillPixel(placeholderPixels, x, y, 30, 30, 30);
    }
  }
  assert.equal(
    detectPollinationsLimitPlaceholder({ width, height, data: placeholderPixels }),
    true,
  );

  // 5b. Реальная живописная обложка: тёмные цвета доходят до самого низа -> false
  const realCoverPixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      fillPixel(realCoverPixels, x, y, 35, 22, 18);
    }
  }
  assert.equal(
    detectPollinationsLimitPlaceholder({ width, height, data: realCoverPixels }),
    false,
  );

  // 5c. Чистый белый лист без текста внизу -> false
  const emptyWhitePixels = new Uint8ClampedArray(width * height * 4).fill(255);
  assert.equal(
    detectPollinationsLimitPlaceholder({ width, height, data: emptyWhitePixels }),
    false,
  );

  resetPollinationsRateLimit();
  clearIllustrationCache();
});

test('imageGenerator: Pollinations.ai запускается без ключа (allowPollinationsWithoutKey), при PROXY_GENERATION_DISABLED / 400 / пустом inlineData и не блокирует повтор при таймауте', async () => {
  clearIllustrationCache();
  resetCachedImageModelForTests();
  resetPollinationsRateLimit();

  const emptyStorage = createMemoryStorage();
  const initialState = createInitialGameState();
  const mockJpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const prevApiKey = process.env.API_KEY;
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  delete process.env.API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    let fakeNow = 200_000;
    const keylessUrls: string[] = [];

    // 1. Без ключа + allowPollinationsWithoutKey: true -> сразу рисует обложку через Pollinations.ai
    const keylessCover = await generateBookCoverIllustration(
      initialState.questPassport,
      {
        forceRefresh: true,
        allowPollinationsWithoutKey: true,
        storage: emptyStorage,
        nowFn: () => fakeNow,
        fetchFn: (async (input: RequestInfo | URL) => {
          keylessUrls.push(String(input));
          return new Response(mockJpegBytes, {
            status: 200,
            headers: { 'content-type': 'image/jpeg' },
          });
        }) as typeof fetch,
      },
    );

    assert.equal(keylessUrls.length, 1);
    assert.ok(keylessCover?.startsWith('data:image/jpeg;base64,'));
    assert.equal(getLastPollinationsOutcome(), 'success');

    // 2. С ключом, когда Gemini возвращает PROXY_GENERATION_DISABLED -> не обрывается, а идёт в Pollinations
    const keyStorage = createMemoryStorage();
    setStoredCustomApiKey('AIzaSyTestUserKey12345', keyStorage);
    fakeNow += POLLINATIONS_RATE_LIMIT_MS + 1000;
    const proxyTriedModels: string[] = [];
    const proxyFallbackUrls: string[] = [];

    const proxyFallbackCover = await generateBookCoverIllustration(
      initialState.questPassport,
      {
        forceRefresh: true,
        storage: keyStorage,
        nowFn: () => fakeNow,
        geminiClient: {
          models: {
            generateContent: async ({ model }) => {
              proxyTriedModels.push(model);
              throw new Error(
                '{"error":{"code":403,"message":"PROXY_GENERATION_DISABLED"}}',
              );
            },
          },
        },
        fetchFn: (async (input: RequestInfo | URL) => {
          proxyFallbackUrls.push(String(input));
          return new Response(mockJpegBytes, {
            status: 200,
            headers: { 'content-type': 'image/jpeg' },
          });
        }) as typeof fetch,
      },
    );

    // При PROXY_GENERATION_DISABLED цикл сразу прерывается после первой модели и уходит в Pollinations
    assert.equal(proxyTriedModels.length, 1);
    assert.equal(proxyFallbackUrls.length, 1);
    assert.ok(proxyFallbackCover?.startsWith('data:image/jpeg;base64,'));

    // 3. С ключом, когда Gemini возвращает 400 или текст без inlineData -> тоже уходит в Pollinations
    fakeNow += POLLINATIONS_RATE_LIMIT_MS + 1000;
    const textOnlyFallbackUrls: string[] = [];
    const textOnlyCover = await generateBookCoverIllustration(
      initialState.questPassport,
      {
        forceRefresh: true,
        storage: keyStorage,
        nowFn: () => fakeNow,
        geminiClient: {
          models: {
            generateContent: async () => ({
              candidates: [{ content: { parts: [{ text: 'Cannot render image' }] } }],
            }),
          },
        },
        fetchFn: (async (input: RequestInfo | URL) => {
          textOnlyFallbackUrls.push(String(input));
          return new Response(mockJpegBytes, {
            status: 200,
            headers: { 'content-type': 'image/jpeg' },
          });
        }) as typeof fetch,
      },
    );
    assert.equal(textOnlyFallbackUrls.length, 1);
    assert.ok(textOnlyCover?.startsWith('data:image/jpeg;base64,'));

    // 4. При таймауте Pollinations таймер откатывается, позволяя мгновенный повтор
    fakeNow += POLLINATIONS_RATE_LIMIT_MS + 1000;
    const beforeTimeoutStamp = getLastPollinationsRequestTime();
    const timedOut = await generateBookCoverIllustration(
      initialState.questPassport,
      {
        forceRefresh: true,
        allowPollinationsWithoutKey: true,
        storage: emptyStorage,
        nowFn: () => fakeNow,
        timeoutMs: 15,
        fetchFn: ((_input: RequestInfo | URL, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new Error('Timeout aborted'));
            });
          })) as typeof fetch,
      },
    );
    assert.equal(timedOut, null);
    assert.equal(getLastPollinationsOutcome(), 'network_or_timeout');
    assert.equal(getLastPollinationsRequestTime(), beforeTimeoutStamp);
  } finally {
    if (prevApiKey !== undefined) process.env.API_KEY = prevApiKey;
    if (prevGeminiKey !== undefined) process.env.GEMINI_API_KEY = prevGeminiKey;
    resetPollinationsRateLimit();
    clearIllustrationCache();
  }
});

test('T174 & T175: квантование в 16 градаций серого E Ink с подъёмом теней, фильтр цветных заглушек (>15%) и лимит RAM-кэша <= 12', async () => {
  // 1. Квантование в 16 градаций E Ink (0, 17, ..., 255):
  //    - чистая бумага (>230 после подъёма) -> 255
  //    - тёмная фактура (35) НЕ проваливается в сплошной 0, оставаясь различимым тёмным полутоном (51)
  //    - облака/полутон (170) НЕ выгорают в пустой 255, оставаясь светло-серым штрихом (204)
  //    - прозрачный пиксель -> белый фон 255
  const rawRgba = new Uint8ClampedArray([
    225, 225, 225, 255, // светлая бумага -> 255
    35, 35, 35, 255,    // тёмная деталь -> подъём теней сохраняет 51 (3*17) вместо чёрного пятна
    170, 170, 170, 255, // светлый полутон -> 204 (12*17), не выгорает в 255
    10, 10, 10, 0,      // полностью прозрачный пиксель -> белый фон 255
  ]);
  const quantized = quantizeRgbaToEink16Grayscale(rawRgba);
  assert.equal(quantized[0], 255);
  assert.equal(quantized[1], 255);
  assert.equal(quantized[2], 255);
  assert.equal(quantized[3], 255);

  assert.equal(quantized[4] % 17, 0);
  assert.equal(quantized[4], 51);
  assert.equal(quantized[5], 51);
  assert.equal(quantized[6], 51);
  assert.equal(quantized[7], 255);

  assert.equal(quantized[8] % 17, 0);
  assert.equal(quantized[8], 204);
  assert.equal(quantized[9], 204);
  assert.equal(quantized[10], 204);

  assert.equal(quantized[12], 255);
  assert.equal(quantized[13], 255);
  assert.equal(quantized[14], 255);
  assert.equal(quantized[15], 255);

  // С шириной width > 0 включается Bayer 4x4 дизеринг строго в шагах 17
  const gradient = new Uint8ClampedArray(16 * 4);
  for (let i = 0; i < 16; i += 1) {
    gradient[i * 4] = 85;
    gradient[i * 4 + 1] = 85;
    gradient[i * 4 + 2] = 85;
    gradient[i * 4 + 3] = 255;
  }
  const dithered = quantizeRgbaToEink16Grayscale(gradient, { width: 4 });
  const uniqueLevels = new Set<number>();
  for (let i = 0; i < 16; i += 1) {
    assert.equal(dithered[i * 4] % 17, 0);
    uniqueLevels.add(dithered[i * 4]);
  }
  assert.equal(uniqueLevels.size >= 2, true);

  // 2. Детектор цветных абстрактных заглушек (>15% пикселей с max-min > 45)
  const w = 10;
  const h = 10;
  const monoPixels = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h * 4; i += 4) {
    monoPixels[i] = 40;
    monoPixels[i + 1] = 42;
    monoPixels[i + 2] = 44;
    monoPixels[i + 3] = 255;
  }
  // 10% цветных пикселей (меньше порога 15%) -> допускается
  for (let p = 0; p < 10; p += 1) {
    monoPixels[p * 4] = 220;
    monoPixels[p * 4 + 1] = 30;
    monoPixels[p * 4 + 2] = 30;
  }
  assert.equal(
    detectPollinationsColorPlaceholder({ width: w, height: h, data: monoPixels }),
    false,
  );
  // 25% цветных пикселей (> 15%) -> отбраковывается
  for (let p = 0; p < 25; p += 1) {
    monoPixels[p * 4] = 220;
    monoPixels[p * 4 + 1] = 30;
    monoPixels[p * 4 + 2] = 180;
  }
  assert.equal(
    detectPollinationsColorPlaceholder({ width: w, height: h, data: monoPixels }),
    true,
  );

  // 3. Лимит RAM-кэша <= 12 записей
  clearIllustrationCache();
  assert.equal(MAX_ILLUSTRATION_CACHE_ENTRIES, 12);
  const storage = createMemoryStorage();
  setStoredCustomApiKey('AIzaSyCacheTestKey1234', storage);
  const mockGemini = {
    models: {
      generateContent: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    mimeType: 'image/png',
                    data: 'iVBORw0KGgoAAAANSUhEUg==',
                  },
                },
              ],
            },
          },
        ],
      }),
    },
  };

  for (let i = 1; i <= 16; i += 1) {
    await generateParagraphIllustration(
      {
        number: i,
        content: [`Сцена ${i}`],
        illustrationPrompt: `Dungeon room ${i}`,
        isMajorEvent: false,
      },
      undefined,
      {
        storage,
        geminiClient: mockGemini,
      },
    );
  }
  const statsAfter = getIllustrationCacheStats();
  assert.ok(statsAfter.totalCount <= 12);
  assert.equal(statsAfter.totalCount, 12);
  clearIllustrationCache();
});

test('T052 & T055: normalizeGeneratedParagraph блокирует преждевременную победу (isVictory: true) до 55 параграфов и пропускает её на 55+ параграфе', () => {
  const prematureVictoryOutput = {
    paragraphNumber: 77,
    text: 'Вы повергли стража башни, но впереди ещё долгий путь к главной твердыне.',
    illustrationPrompt: 'Ancient stone archway leading deeper into the fortress',
    isMajorEvent: false,
    stateChanges: {
      staminaDelta: 0,
      luckDelta: 0,
      goldDelta: 5,
      initialSkillDelta: 1,
      initialStaminaDelta: 2,
      initialLuckDelta: 1,
      itemsAdded: ['Свиток Молнии'],
      itemsRemoved: [],
    },
    choices: [],
    isVictory: true,
  };

  // При visitedCount = 20 (< 55) победа принудительно отменяется, а пустые choices заменяются путями продолжения
  const blockedVictory = normalizeGeneratedParagraph(prematureVictoryOutput, {
    requestedParagraphNumber: 77,
    usedParagraphNumbers: [1, 14, 28],
    visitedCount: 20,
  });

  assert.equal(blockedVictory.isEnding, null);
  assert.ok(blockedVictory.choices.length >= 2);
  assert.equal(blockedVictory.effects?.initialSkillDelta, 1);
  assert.equal(blockedVictory.effects?.initialStaminaDelta, 2);
  assert.equal(blockedVictory.effects?.initialLuckDelta, 1);
  assert.deepEqual(blockedVictory.effects?.itemsAdded, ['Свиток Молнии']);

  // При visitedCount = 56 (>= 55) в Акте IV/V победа разрешена, а босс может иметь Мастерство 12
  const legitimateVictoryOutput = {
    paragraphNumber: 400,
    text: 'Вы сокрушили Повелителя Чёрной Крепости и освободили долину от древнего проклятия!',
    illustrationPrompt: 'Hero standing victorious atop the crumbling black fortress tower at dawn',
    isMajorEvent: true,
    choices: [],
    isVictory: true,
  };

  const allowedVictory = normalizeGeneratedParagraph(legitimateVictoryOutput, {
    requestedParagraphNumber: 400,
    usedParagraphNumbers: [1, 14, 28, 77],
    visitedCount: 56,
  });

  assert.equal(allowedVictory.isEnding, 'victory');
  assert.equal(allowedVictory.choices.length, 0);

  // В Акте IV (visitedCount = 54) босс ограничивается жёсткими капами Мастерства 11 и Выносливости 14
  const act4BossParagraph = normalizeGeneratedParagraph(
    {
      paragraphNumber: 350,
      text: 'Перед вами восстаёт Владыка Цитадели.',
      enemy: {
        name: 'Владыка Цитадели',
        skill: 12,
        stamina: 18,
      },
      choices: [{ id: 'c1', targetParagraph: 400, label: 'Забрать корону', type: 'NORMAL' }],
      isVictory: false,
    },
    {
      requestedParagraphNumber: 350,
      usedParagraphNumbers: [1, 14],
      visitedCount: 54,
    },
  );
  assert.equal(act4BossParagraph.enemy?.skill, 11);
  assert.equal(act4BossParagraph.enemy?.stamina, 14);

  // Проверка потолка врагов по актам (Акт I: 7/7, Акт II: 8/9, Акт III: 9/11) и новых черт
  const act1Enemy = normalizeGeneratedParagraph(
    {
      paragraphNumber: 12,
      text: 'Из зарослей выскакивает разбойник.',
      enemy: { name: 'Засадный разбойник', skill: 10, stamina: 12, trait: 'ambusher' },
      choices: [{ id: 'c1', targetParagraph: 13, label: 'Сразиться', type: 'combat' }],
      isVictory: false,
    },
    { visitedCount: 6, narrativeMode: 'ACTION_ALLOWED', paragraphsSinceLastCombat: 3 },
  );
  assert.equal(act1Enemy.enemy?.skill, 7);
  assert.equal(act1Enemy.enemy?.stamina, 7);
  assert.equal(act1Enemy.enemy?.trait, 'ambusher');

  const act2Enemy = normalizeGeneratedParagraph(
    {
      paragraphNumber: 45,
      text: 'На мосту затаился мародёр.',
      enemy: { name: 'Мостовой мародёр', skill: 10, stamina: 12, trait: 'cowardly' },
      choices: [{ id: 'c1', targetParagraph: 46, label: 'Сразиться', type: 'combat' }],
      isVictory: false,
    },
    { visitedCount: 12, narrativeMode: 'ACTION_ALLOWED', paragraphsSinceLastCombat: 3 },
  );
  assert.equal(act2Enemy.enemy?.skill, 8);
  assert.equal(act2Enemy.enemy?.stamina, 9);
  assert.equal(act2Enemy.enemy?.trait, 'cowardly');

  const act3Enemy = normalizeGeneratedParagraph(
    {
      paragraphNumber: 120,
      text: 'Обезумевший капитан бросается в атаку.',
      enemy: { name: 'Безумный капитан', skill: 11, stamina: 15, trait: 'frenzied' },
      choices: [{ id: 'c1', targetParagraph: 121, label: 'Сразиться', type: 'combat' }],
      isVictory: false,
    },
    { visitedCount: 30, narrativeMode: 'ACTION_ALLOWED', paragraphsSinceLastCombat: 3 },
  );
  assert.equal(act3Enemy.enemy?.skill, 9);
  assert.equal(act3Enemy.enemy?.stamina, 11);
  assert.equal(act3Enemy.enemy?.trait, 'frenzied');
});

test('Narrative Pacing в storyGenerator: buildTurnPrompt передаёт режим темпа, а normalizeGeneratedParagraph принудительно обнуляет enemy в мирных параграфах после боя и в начале Акта I', () => {
  const baseState = createInitialGameState();

  // 1. Сразу после боя в Акте III (visitedCount = 20, paragraphsSinceLastCombat = 0):
  // buildTurnPromptFromState должен выбрать режим 'ATMOSPHERE_AND_LORE'
  const stateAfterCombat = {
    ...baseState,
    currentAct: 3 as const,
    paragraphsSinceLastCombat: 0,
    history: Array.from({ length: 19 }, (_, idx) => ({
      number: idx + 1,
      summary: `Событие ${idx + 1}`,
      choiceMade: `Шаг ${idx + 1}`,
    })),
  };

  const promptAfterCombat = buildTurnPromptFromState(stateAfterCombat, {
    chosenActionText: 'Осмотреть библиотеку бастиона',
    targetParagraph: 88,
  });
  assert.equal(promptAfterCombat.narrativeMode, 'ATMOSPHERE_AND_LORE');

  const promptTextLore = buildTurnPrompt(promptAfterCombat);
  assert.ok(promptTextLore.includes('ATMOSPHERE_AND_LORE'));
  assert.ok(promptTextLore.includes('ЗАПРЕТИТЬ бой'));

  // 2. Программная страховка в normalizeGeneratedParagraph:
  // Если модель вопреки инструкции вернула врага и luck_check в режиме 'ATMOSPHERE_AND_LORE'
  // (или в Акте I на параграфах 1–5, или при paragraphsSinceLastCombat < 2), враг принудительно обнуляется!
  const rawUnwantedActionOutput = {
    paragraphNumber: 88,
    text: 'Вы входите в древний скрипторий с фолиантами.',
    enemy: {
      name: 'Случайный гоблин',
      skill: 8,
      stamina: 8,
    },
    choices: [
      {
        id: 'c1',
        targetParagraph: 105,
        label: 'Прочитать свиток летописца',
        type: 'luck_check',
      },
      {
        id: 'c2',
        targetParagraph: 112,
        label: 'Поговорить с хранителем архива',
        type: 'normal',
      },
    ],
    isVictory: false,
  };

  const sanitizedLoreParagraph = normalizeGeneratedParagraph(rawUnwantedActionOutput, {
    requestedParagraphNumber: 88,
    usedParagraphNumbers: [1, 14],
    visitedCount: 20,
    narrativeMode: 'ATMOSPHERE_AND_LORE',
    paragraphsSinceLastCombat: 0,
  });
  assert.equal(sanitizedLoreParagraph.enemy, undefined);
  assert.equal(sanitizedLoreParagraph.choices[0].type, 'normal');
  assert.equal(sanitizedLoreParagraph.choices[0].failureTargetParagraph, undefined);

  // Проверка страховки для начала Акта I (visitedCount = 3, даже без явной передачи narrativeMode)
  const sanitizedEarlyAct1 = normalizeGeneratedParagraph(rawUnwantedActionOutput, {
    requestedParagraphNumber: 12,
    usedParagraphNumbers: [1, 5],
    visitedCount: 3,
  });
  assert.equal(sanitizedEarlyAct1.enemy, undefined);

  // 3. На 3-м шаге после боя в Акте III (paragraphsSinceLastCombat = 2) включается 'RISING_TENSION':
  // бой всё ещё запрещён (enemy -> undefined), но проверка luck_check / skill_check уже разрешена
  const stateRisingTension = {
    ...stateAfterCombat,
    paragraphsSinceLastCombat: 2,
  };
  const promptTension = buildTurnPromptFromState(stateRisingTension, {
    chosenActionText: 'Прислушаться к шороху за дверью',
    targetParagraph: 120,
  });
  assert.equal(promptTension.narrativeMode, 'RISING_TENSION');
  assert.ok(buildTurnPrompt(promptTension).includes('RISING_TENSION'));

  const sanitizedTensionParagraph = normalizeGeneratedParagraph(rawUnwantedActionOutput, {
    requestedParagraphNumber: 120,
    usedParagraphNumbers: [1, 14, 88],
    visitedCount: 22,
    narrativeMode: 'RISING_TENSION',
    paragraphsSinceLastCombat: 2,
  });
  assert.equal(sanitizedTensionParagraph.enemy, undefined);
  assert.equal(sanitizedTensionParagraph.choices[0].type, 'luck_check');

  // 4. После 3 мирных параграфов (paragraphsSinceLastCombat = 3) включается 'ACTION_ALLOWED', где враг сохраняется
  const stateActionAllowed = {
    ...stateAfterCombat,
    paragraphsSinceLastCombat: 3,
  };
  const promptAction = buildTurnPromptFromState(stateActionAllowed, {
    chosenActionText: 'Войти в караульный чертог',
    targetParagraph: 145,
  });
  assert.equal(promptAction.narrativeMode, 'ACTION_ALLOWED');

  const allowedActionParagraph = normalizeGeneratedParagraph(rawUnwantedActionOutput, {
    requestedParagraphNumber: 145,
    usedParagraphNumbers: [1, 14, 88, 120],
    visitedCount: 23,
    narrativeMode: 'ACTION_ALLOWED',
    paragraphsSinceLastCombat: 3,
  });
  assert.ok(allowedActionParagraph.enemy);
  assert.equal(allowedActionParagraph.enemy.name, 'Случайный гоблин');
});

test('Спецификация 007 (T081 & T087): нормализация диапазона 2..550, loreNote, черт врагов, canFlee, clue_required и полей Памяти летописи', () => {
  assert.equal(normalizeChoiceType('CLUE_REQUIRED'), 'clue_required');
  assert.equal(normalizeEnemyTrait('FIRE_VULNERABLE'), 'fire_vulnerable');
  assert.equal(normalizeEnemyTrait('unknown_trait'), undefined);

  const richParagraph = normalizeGeneratedParagraph(
    {
      paragraphNumber: 542,
      text: 'На каменном постаменте лежит обгорелый лист судового журнала.\n\nИз тени поднимается древний древесный страж.',
      loreNote: {
        title: 'Обрывок журнала',
        text: 'Огонь обращает корни Стража в пепел, а слово прохода — «Пепел».',
      },
      enemy: {
        name: 'Корневой страж',
        skill: 9,
        stamina: 11,
        trait: 'fire_vulnerable',
        canFlee: false,
      },
      stateChanges: {
        staminaDelta: 0,
        luckDelta: 1,
        goldDelta: -3,
        provisionsDelta: 1,
        itemsAdded: ['Амулет удачи'],
        itemsRemoved: [],
        worldAnchorsAdded: ['Проклятая роща Малгрима'],
        chronicleFactsAdded: ['Узнал слабость Корневого стража к огню'],
        cluesAdded: ['Пепел'],
        cluesRemoved: ['Старый пароль'],
      },
      choices: [
        {
          id: 'c1',
          targetParagraph: 549,
          label: 'Произнести тайное слово у ворот',
          type: 'clue_required',
          requiredClue: 'Пепел',
        },
        {
          id: 'c2',
          targetParagraph: 550,
          label: 'Сломанная условная ссылка без текста улики',
          type: 'clue_required',
          requiredClue: '   ',
        },
      ],
      isVictory: false,
    },
    {
      requestedParagraphNumber: 542,
      usedParagraphNumbers: [1, 412],
      visitedCount: 28,
      narrativeMode: 'ACTION_ALLOWED',
      paragraphsSinceLastCombat: 3,
    },
  );

  assert.equal(richParagraph.number, 542);
  assert.deepEqual(richParagraph.loreNote, {
    title: 'Обрывок журнала',
    text: 'Огонь обращает корни Стража в пепел, а слово прохода — «Пепел».',
  });
  assert.equal(richParagraph.enemy?.trait, 'fire_vulnerable');
  assert.equal(richParagraph.enemy?.canFlee, false);
  assert.equal(richParagraph.effects?.luckDelta, 1);
  assert.equal(richParagraph.effects?.provisionsDelta, 1);
  assert.deepEqual(richParagraph.effects?.worldAnchorsAdded, ['Проклятая роща Малгрима']);
  assert.deepEqual(richParagraph.effects?.chronicleFactsAdded, [
    'Узнал слабость Корневого стража к огню',
  ]);
  assert.deepEqual(richParagraph.effects?.cluesAdded, ['Пепел']);
  assert.deepEqual(richParagraph.effects?.cluesRemoved, ['Старый пароль']);
  assert.equal(richParagraph.choices[0].type, 'clue_required');
  assert.equal(richParagraph.choices[0].requiredClue, 'Пепел');
  assert.equal(richParagraph.choices[0].targetParagraph, 549);
  assert.equal(richParagraph.choices[1].type, 'normal');
  assert.equal(richParagraph.choices[1].targetParagraph, 550);
});

test('Спецификация 006 § 5 & AI-правила: нормализация endingCause (trap, defeat, victory) и защита экспозиции', () => {
  // 1. В ранней экспозиции (visitedCount <= 5) или на § 1 преждевременный провал/ловушка блокируются
  const blockedEarlyTrap = normalizeGeneratedParagraph(
    {
      paragraphNumber: 3,
      text: 'Слишком ранняя западня.',
      illustrationPrompt: 'A dark corridor',
      isMajorEvent: false,
      stateChanges: { staminaDelta: 0, luckDelta: 0, goldDelta: 0, itemsAdded: [], itemsRemoved: [] },
      choices: [],
      isVictory: false,
      endingCause: 'trap',
    },
    { visitedCount: 3 },
  );
  assert.equal(blockedEarlyTrap.isEnding, null);
  assert.ok(blockedEarlyTrap.choices.length >= 2);

  // 2. После экспозиции (шаг 12) явная ловушка корректно оформляется как endingCause: 'trap'
  const validTrap = normalizeGeneratedParagraph(
    {
      paragraphNumber: 94,
      text: 'Вы проигнорировали предупреждение и провалились в яму с кольями.',
      illustrationPrompt: 'Sprung pit trap',
      isMajorEvent: false,
      stateChanges: { staminaDelta: 0, luckDelta: 0, goldDelta: 0, itemsAdded: [], itemsRemoved: [] },
      choices: [],
      isVictory: false,
      endingCause: 'trap',
    },
    { visitedCount: 12 },
  );
  assert.equal(validTrap.isEnding, 'defeat');
  assert.equal(validTrap.endingCause, 'trap');
  assert.equal(validTrap.choices.length, 0);

  // 3. В кульминации (шаг 62) сюжетный провал сохраняет endingCause: 'defeat'
  const culminationDefeat = normalizeGeneratedParagraph(
    {
      paragraphNumber: 488,
      text: 'Ритуал завершился раньше, чем вы успели остановить заговорщиков.',
      illustrationPrompt: 'Extinguished candle and torn map',
      isMajorEvent: true,
      stateChanges: { staminaDelta: 0, luckDelta: 0, goldDelta: 0, itemsAdded: [], itemsRemoved: [] },
      choices: [],
      isVictory: false,
      endingCause: 'defeat',
    },
    { visitedCount: 62 },
  );
  assert.equal(culminationDefeat.isEnding, 'defeat');
  assert.equal(culminationDefeat.endingCause, 'defeat');
  assert.equal(culminationDefeat.choices.length, 0);

  // 4. Победа разрешена после 55 шагов и маркируется endingCause: 'victory'
  const victoryEnd = normalizeGeneratedParagraph(
    {
      paragraphNumber: 505,
      text: 'Тёмный замысел сокрушён, а ваше имя войдёт в хронику.',
      illustrationPrompt: 'Chronicle scroll and intact sword',
      isMajorEvent: true,
      stateChanges: { staminaDelta: 0, luckDelta: 0, goldDelta: 0, itemsAdded: [], itemsRemoved: [] },
      choices: [],
      isVictory: true,
      endingCause: 'victory',
    },
    { visitedCount: 64 },
  );
  assert.equal(victoryEnd.isEnding, 'victory');
  assert.equal(victoryEnd.endingCause, 'victory');
  assert.equal(victoryEnd.choices.length, 0);
});

test('Спецификация 010 (T119): нормализация hiddenWhenLocked, consumedItems и страховка открытого перехода', () => {
  // 1. Валидный скрытый выбор по предмету с расходом сохраняет hiddenWhenLocked и consumedItems
  const withHiddenChoice = normalizeGeneratedParagraph(
    {
      paragraphNumber: 120,
      text: 'Запертая кованая решётка преграждает путь в нижний каземат.',
      stateChanges: {
        staminaDelta: 0,
        luckDelta: 0,
        goldDelta: 0,
        itemsAdded: [],
        itemsRemoved: [],
      },
      choices: [
        {
          id: 'c-hidden-scroll',
          targetParagraph: 135,
          label: 'Разрядить магический замок свитком',
          type: 'item_required',
          requiredItem: 'Свиток Молнии',
          hiddenWhenLocked: true,
          consumedItems: ['Свиток Молнии'],
        },
        {
          id: 'c-open-bypass',
          targetParagraph: 141,
          label: 'Пойти в обход по сырой галерее',
          type: 'normal',
          hiddenWhenLocked: true, // на normal-выборе флаг должен сбрасываться
        },
      ],
      isVictory: false,
    },
    { visitedCount: 18 },
  );

  assert.equal(withHiddenChoice.choices[0]?.type, 'item_required');
  assert.equal(withHiddenChoice.choices[0]?.hiddenWhenLocked, true);
  assert.deepEqual(withHiddenChoice.choices[0]?.consumedItems, ['Свиток Молнии']);
  assert.equal(withHiddenChoice.choices[1]?.type, 'normal');
  assert.equal(withHiddenChoice.choices[1]?.hiddenWhenLocked, undefined);

  // 2. Если модель вернула ТОЛЬКО скрытые выборы, нормализатор обязан дописать открытый переход
  const allHiddenParagraph = normalizeGeneratedParagraph(
    {
      paragraphNumber: 215,
      text: 'В полутемной крипте вы замечаете старый саркофаг и алтарь.',
      stateChanges: {
        staminaDelta: 0,
        luckDelta: 0,
        goldDelta: 0,
        itemsAdded: [],
        itemsRemoved: [],
      },
      choices: [
        {
          id: 'c-only-hidden-item',
          targetParagraph: 222,
          label: 'Поддеть плиту ломом',
          type: 'item_required',
          requiredItem: 'Железный лом',
          hiddenWhenLocked: true,
        },
        {
          id: 'c-only-hidden-clue',
          targetParagraph: 230,
          label: 'Прошептать тайное имя',
          type: 'clue_required',
          requiredClue: 'Имя хранителя',
          hiddenWhenLocked: true,
        },
      ],
      isVictory: false,
    },
    { visitedCount: 22 },
  );

  const openFallbacks = allHiddenParagraph.choices.filter(
    (choice) =>
      !choice.hiddenWhenLocked &&
      choice.type !== 'item_required' &&
      choice.type !== 'clue_required',
  );
  assert.equal(openFallbacks.length >= 1, true);
  assert.equal(openFallbacks[0]?.type, 'normal');
});

test('Спецификация 011 (T130): слоты экипировки в промпте, нормализация requiredGold/consumedGold и автостраховка бесплатного перехода', () => {
  // 1. buildTurnPromptFromState передаёт equippedGear отдельно от находок рюкзака (включая состояние Безоружен)
  const baseState = createInitialGameState(undefined, undefined, 'duelist');
  const upgradedState = {
    ...baseState,
    equippedGear: {
      weapon: 'Рунный клинок',
      armor: 'Кожаный доспех',
      shield: 'Щит предков',
      hasBackpack: true,
      hasFlask: true,
    },
    inventory: [{ id: 'scroll-1', name: 'Свиток Молнии', description: 'Магия' }],
  };
  const promptParams = buildTurnPromptFromState(upgradedState, {
    chosenActionText: 'Войти в лавку алхимика',
    targetParagraph: 45,
  });
  const promptText = buildTurnPrompt(promptParams);
  assert.ok(promptText.includes('Экипировка и выкладка: Оружие: Рунный клинок; Защита: Кожаный доспех + Щит предков'));
  assert.ok(promptText.includes('Рюкзак (находки и боевые свитки): Свиток Молнии'));

  const unarmedPrompt = buildTurnPrompt({
    ...promptParams,
    playerState: {
      ...promptParams.playerState,
      equippedGear: {
        weapon: null,
        armor: null,
        shield: null,
        hasBackpack: true,
        hasFlask: false,
      },
      inventory: [],
    },
  });
  assert.ok(unarmedPrompt.includes('Безоружен'));
  assert.ok(unarmedPrompt.includes('Без брони'));
  assert.ok(unarmedPrompt.includes('нет особых находок'));

  // 2. normalizeGeneratedParagraph нормализует requiredGold / consumedGold (выравнивая requiredGold >= consumedGold)
  // и дописывает бесплатный открытый выбор, если все сгенерированные варианты требуют золото
  const allPaidParagraph = normalizeGeneratedParagraph(
    {
      paragraphNumber: 144,
      text: 'Подземный торговец раскладывает на ящике пузырьки и свитки.',
      stateChanges: {
        staminaDelta: 0,
        luckDelta: 0,
        goldDelta: 0,
        itemsAdded: [],
        itemsRemoved: [],
      },
      choices: [
        {
          id: 'c-buy-1',
          targetParagraph: 151,
          label: 'Купить эликсир',
          type: 'normal',
          requiredGold: 2,
          consumedGold: 5, // requiredGold должен подняться минимум до 5
        },
        {
          id: 'c-buy-2',
          targetParagraph: 152,
          label: 'Дать взятку шепотом',
          type: 'normal',
          consumedGold: 3, // requiredGold не передан -> выводится из consumedGold (3)
          hiddenWhenLocked: true, // при наличии requiredGold разрешено скрывать при нехватке
        },
        {
          id: 'c-bad-zero',
          targetParagraph: 153,
          label: 'Купить за ноль монет',
          type: 'normal',
          requiredGold: 0, // обнулённый мусор отбрасывается
          consumedGold: -2,
        },
      ],
      isVictory: false,
    },
    { visitedCount: 16 },
  );

  assert.equal(allPaidParagraph.choices[0]?.requiredGold, 5);
  assert.equal(allPaidParagraph.choices[0]?.consumedGold, 5);
  assert.equal(allPaidParagraph.choices[1]?.requiredGold, 3);
  assert.equal(allPaidParagraph.choices[1]?.consumedGold, 3);
  assert.equal(allPaidParagraph.choices[1]?.hiddenWhenLocked, true);
  assert.equal(allPaidParagraph.choices[2]?.requiredGold, undefined);
  assert.equal(allPaidParagraph.choices[2]?.consumedGold, undefined);

  // Если убрать c-bad-zero (оставив 100% платные выборы), нормализатор обязан дописать бесплатный вариант
  const strictAllPaid = normalizeGeneratedParagraph(
    {
      paragraphNumber: 146,
      text: 'Паромщик требует плату за переправу.',
      stateChanges: {
        staminaDelta: 0,
        luckDelta: 0,
        goldDelta: 0,
        itemsAdded: [],
        itemsRemoved: [],
      },
      choices: [
        {
          id: 'c-ferry-pay',
          targetParagraph: 161,
          label: 'Заплатить паромщику 4 монеты',
          type: 'normal',
          requiredGold: 4,
          consumedGold: 4,
        },
      ],
      isVictory: false,
    },
    { visitedCount: 18 },
  );

  const freeChoices = strictAllPaid.choices.filter(
    (c) =>
      !(typeof c.requiredGold === 'number' && c.requiredGold > 0) &&
      !c.hiddenWhenLocked &&
      c.type !== 'item_required' &&
      c.type !== 'clue_required',
  );
  assert.equal(freeChoices.length, 1);
  assert.equal(freeChoices[0]?.type, 'normal');
});

test('Хроника и якоря в AI-промпте: запрет worldAnchorsAdded на § 1–2 и динамическое число якорей (3–6)', () => {
  const baseState = createInitialGameState(undefined, undefined, 'mage_apprentice');
  const startPromptParams = buildTurnPromptFromState(baseState, {
    chosenActionText: 'Открыть первую страницу',
    targetParagraph: 1,
  });
  const startPromptText = buildTurnPrompt(startPromptParams);

  assert.ok(startPromptText.includes('на § 1–2 оставь worldAnchorsAdded пустым'));
  assert.ok(startPromptText.includes('Сквозные якоря мира (открыто: 0)'));
  assert.ok(!startPromptText.includes('/3)'));
});

test('Улики и роли летописи в AI-промпте: лимит 12, предупреждение при >=10 и нормализация enemy.weaknessClue', () => {
  assert.ok(GAMEBOOK_SYSTEM_PROMPT.includes('СТРОГОЕ РАЗДЕЛЕНИЕ РОЛЕЙ'));
  assert.ok(GAMEBOOK_SYSTEM_PROMPT.includes('12 из 12 улик'));
  assert.ok(GAMEBOOK_SYSTEM_PROMPT.includes('enemy.weaknessClue'));

  const baseState = createInitialGameState(undefined, undefined, 'duelist');
  const nearCapState = {
    ...baseState,
    clues: Array.from({ length: 10 }, (_, idx) => `Улика ${idx + 1}`),
  };
  const promptParams = buildTurnPromptFromState(nearCapState, {
    chosenActionText: 'Войти в зал',
    targetParagraph: 42,
  });
  const promptText = buildTurnPrompt(promptParams);
  assert.ok(promptText.includes('Улики и кодовые слова (10/12)'));
  assert.ok(promptText.includes('слоты улик почти заполнены'));

  const normalizedBoss = normalizeGeneratedParagraph(
    {
      paragraphNumber: 77,
      text: 'Из тьмы выходит древний страж врат.',
      illustrationPrompt: 'Ancient iron guardian blocking a castle archway',
      isMajorEvent: true,
      enemy: {
        name: 'Железный Страж Врат',
        skill: 9,
        stamina: 12,
        trait: 'armored',
        weaknessClue: '  Шифр Вороньей Башни  ',
      },
      stateChanges: {
        staminaDelta: 0,
        luckDelta: 0,
        goldDelta: 0,
        itemsAdded: [],
        itemsRemoved: [],
      },
      choices: [
        {
          id: 'c1',
          targetParagraph: 88,
          label: 'Пройти за врата',
          type: 'combat',
        },
      ],
      isVictory: false,
    },
    { visitedCount: 20, narrativeMode: 'ACTION_ALLOWED', paragraphsSinceLastCombat: 3 },
  );
  assert.equal(normalizedBoss.enemy?.weaknessClue, 'Шифр Вороньей Башни');
});

test('Пятиактный план (StoryActsPlan) и защиты кульминации в storyGenerator: generateStoryActsPlan, промпт, уязвимость и софтлок', async () => {
  const {
    ACTS_PLAN_RESPONSE_SCHEMA,
    buildActsPlanPrompt,
    buildFallbackStoryActsPlan,
    generateStoryActsPlan,
    normalizeStoryActsPlan,
  } = await import('./storyGenerator');

  assert.ok(ACTS_PLAN_RESPONSE_SCHEMA.required?.includes('finalBoss'));
  assert.ok(GAMEBOOK_SYSTEM_PROMPT.includes('НЕПРЕРЫВНОСТЬ ПЕРЕХОДОВ'));
  assert.ok(GAMEBOOK_SYSTEM_PROMPT.includes('ЖИВАЯ ПРЯМАЯ РЕЧЬ NPC'));

  const passport = {
    id: 'ai-sky-bastion',
    title: 'Обсерватория Белой Звезды',
    premise: 'Пробраться в ледяную обсерваторию и остановить лорда астрономов.',
  };

  const fallbackPlan = buildFallbackStoryActsPlan(passport, 'pathfinder');
  assert.ok(fallbackPlan.heroBackstory.includes('следопыт'));
  assert.equal(fallbackPlan.heroBackstory.includes('Ночных Фонарей'), false);

  const planPrompt = buildActsPlanPrompt(passport, 'duelist');
  assert.ok(planPrompt.includes('Обсерватория Белой Звезды'));

  const partialNormalized = normalizeStoryActsPlan(
    { finalBoss: '  Магистр Ворн  ', keyClue: '' },
    passport,
    'duelist',
  );
  assert.equal(partialNormalized.finalBoss, 'Магистр Ворн');
  assert.equal(partialNormalized.keyClue, fallbackPlan.keyClue);

  // generateStoryActsPlan: переключение модели при 404/429 и нормализация JSON
  resetCachedStoryModelForTests();
  const storage = createMemoryStorage();
  setStoredCustomApiKey('AIzaSyActsPlanKey123', storage);
  const triedModels: string[] = [];
  const generatedPlan = await generateStoryActsPlan({
    questPassport: passport,
    heroOrigin: 'mage_apprentice',
    storage,
    client: {
      models: {
        generateContent: async ({ model }) => {
          triedModels.push(model);
          if (model === 'gemini-3.8-flash') {
            throw new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}');
          }
          return {
            text: JSON.stringify({
              startingLocation: 'Заснеженный трактир «Три Совы» у подножия пика',
              heroBackstory: 'Вы — бывший ученик звёздной школы, поклявшийся вернуть украденную астролябию.',
              keyClue: 'Шифр Лунного Зеркала',
              midGuardian: 'Капитан ледяной стражи Керн',
              finalBoss: 'Магистр Ворн, Звездочёт Бездны',
              victoryCondition: 'Победить Магистра Ворна и остановить линзу обсерватории',
            }),
          };
        },
      },
    },
  });
  assert.deepEqual(triedModels, ['gemini-3.8-flash', 'gemini-4-hydrogen']);
  assert.equal(generatedPlan.finalBoss, 'Магистр Ворн, Звездочёт Бездны');
  assert.equal(generatedPlan.keyClue, 'Шифр Лунного Зеркала');
  resetCachedStoryModelForTests();

  // buildTurnPromptFromState / buildTurnPrompt: передаёт провизию, actsPlan, СТАТУС ФИНАЛЬНОГО БОССА и ПОДСТРАХОВКУ ОТ СОФТЛОКА
  const exhaustedState = {
    ...createInitialGameState({ ...passport, actsPlan: generatedPlan }, undefined, 'duelist'),
    hero: {
      skill: { current: 9, max: 9 },
      stamina: { current: 5, max: 20 },
      luck: { current: 8, max: 8 },
      gold: 0,
      provisions: 0,
    },
    clues: ['Шифр Лунного Зеркала'],
    finalBossDefeated: false,
    history: Array.from({ length: 54 }, (_, idx) => ({
      number: idx + 1,
      summary: `Шаг ${idx + 1}`,
      choiceMade: `Выбор ${idx + 1}`,
    })),
  };
  const exhaustedPrompt = buildTurnPrompt(
    buildTurnPromptFromState(exhaustedState, {
      chosenActionText: 'Подняться к куполу обсерватории',
      targetParagraph: 410,
    }),
  );
  assert.ok(exhaustedPrompt.includes('Провизия: 0 порц.'));
  assert.ok(exhaustedPrompt.includes('СТАТУС ФИНАЛЬНОГО БОССА'));
  assert.ok(exhaustedPrompt.includes('Магистр Ворн, Звездочёт Бездны'));
  assert.ok(exhaustedPrompt.includes('ПОДСТРАХОВКА ОТ СОФТЛОКА'));

  // normalizeGeneratedParagraph:
  // 1) Притягивание перефразированной weaknessClue к точной строке из clues
  const snappedBoss = normalizeGeneratedParagraph(
    {
      paragraphNumber: 410,
      text: 'Магистр Ворн преграждает путь.',
      enemy: {
        name: 'Магистр Ворн, Звездочёт Бездны',
        skill: 11,
        stamina: 14,
        trait: 'armored',
        weaknessClue: 'Лунного Зеркала (шифр)',
        canFlee: false,
      },
      choices: [{ id: 'c1', targetParagraph: 420, label: 'Сразиться', type: 'combat' }],
      isVictory: false,
    },
    {
      visitedCount: 56,
      narrativeMode: 'ACTION_ALLOWED',
      paragraphsSinceLastCombat: 3,
      clues: ['Шифр Лунного Зеркала'],
      actsPlan: generatedPlan,
      finalBossDefeated: false,
      playerStamina: 14,
      playerProvisions: 1,
    },
  );
  assert.equal(snappedBoss.enemy?.weaknessClue, 'Шифр Лунного Зеркала');
  assert.equal(snappedBoss.enemy?.skill, 11);
  assert.equal(snappedBoss.enemy?.stamina, 14);
  assert.equal(snappedBoss.enemy?.trait, 'armored');

  // 2) Кап босса при отсутствии подходящей улики и критическом истощении (stamina <= 6, provisions === 0) на шаге 55+
  const softlockCappedBoss = normalizeGeneratedParagraph(
    {
      paragraphNumber: 411,
      text: 'Измождённый герой сталкивается со стражем купола.',
      enemy: {
        name: 'Магистр Ворн, Звездочёт Бездны',
        skill: 11,
        stamina: 14,
        trait: 'regenerating',
        weaknessClue: 'Неизвестная улика',
        canFlee: false,
      },
      choices: [{ id: 'c1', targetParagraph: 420, label: 'Драться до конца', type: 'combat' }],
      isVictory: false,
    },
    {
      visitedCount: 56,
      narrativeMode: 'ACTION_ALLOWED',
      paragraphsSinceLastCombat: 3,
      clues: ['Другая зацепка'],
      actsPlan: generatedPlan,
      finalBossDefeated: false,
      playerStamina: 5,
      playerProvisions: 0,
    },
  );
  assert.equal(softlockCappedBoss.enemy?.skill, 10);
  assert.equal(softlockCappedBoss.enemy?.stamina, 10);
  assert.equal(softlockCappedBoss.enemy?.trait, undefined);

  // 3) Блокировка isVictory: true пока finalBossDefeated === false при наличии actsPlan.finalBoss
  const prematureVictoryBlocked = normalizeGeneratedParagraph(
    {
      paragraphNumber: 415,
      text: 'Звёздный зал затихает.',
      choices: [],
      isVictory: true,
      endingCause: 'victory',
    },
    {
      visitedCount: 60,
      actsPlan: generatedPlan,
      finalBossDefeated: false,
    },
  );
  assert.equal(prematureVictoryBlocked.isEnding, null);
  assert.ok(prematureVictoryBlocked.choices.length >= 2);

  // 4) Очистка повторного финального босса при finalBossDefeated === true и разрешение победы
  const suppressedBossParagraph = normalizeGeneratedParagraph(
    {
      paragraphNumber: 425,
      text: 'Эхо поверженного магистра растворяется в морозном воздухе.',
      enemy: {
        name: 'Магистр Ворн',
        skill: 11,
        stamina: 14,
        canFlee: true,
      },
      choices: [{ id: 'c1', targetParagraph: 430, label: 'Выйти к шпилю', type: 'combat' }],
      isVictory: true,
      endingCause: 'victory',
    },
    {
      visitedCount: 61,
      narrativeMode: 'ACTION_ALLOWED',
      paragraphsSinceLastCombat: 3,
      actsPlan: generatedPlan,
      finalBossDefeated: true,
    },
  );
  assert.equal(suppressedBossParagraph.enemy, undefined);
  assert.equal(suppressedBossParagraph.isEnding, 'victory');
  assert.equal(suppressedBossParagraph.choices.length, 0);
});

test('Улучшения AI-генерации: эскалация строго с шага 85, анти-потеря контекста, coverPrompt, itemModifiers, failureTargetParagraph и JSON/ретрай', async () => {
  const {
    ACTS_PLAN_RESPONSE_SCHEMA,
    buildActsPlanPrompt,
    generateStoryActsPlan,
    normalizeStoryActsPlan,
  } = await import('./storyGenerator');

  // 1. Порог эскалации босса === 85 и не срабатывает на 84-м шаге
  assert.equal(BOSS_ESCALATION_STEP_THRESHOLD, 85);
  const passport = {
    id: 'ai-escalation-test',
    title: 'Королевский склеп',
    premise: 'Остановить некроманта под столицей.',
  };
  const plan = normalizeStoryActsPlan(
    {
      startingLocation: 'Площадь перед собором',
      heroBackstory: 'Вы — бывший стражник гарнизона.',
      keyClue: 'Имя лича Вейран',
      midGuardian: 'Костяной рыцарь',
      finalBoss: 'Некромант Вейран',
      victoryCondition: 'Победить Вейрана',
      coverPrompt: 'Warrior with torch inside gothic crypt facing a hooded necromancer',
    },
    passport,
    'duelist',
  );
  assert.ok(ACTS_PLAN_RESPONSE_SCHEMA.properties?.coverPrompt);
  assert.ok(buildActsPlanPrompt(passport, 'duelist').includes('coverPrompt'));
  assert.equal(
    plan.coverPrompt,
    'Warrior with torch inside gothic crypt facing a hooded necromancer',
  );

  // Кириллический coverPrompt заменяется английским fallback
  const cyrillicCoverPlan = normalizeStoryActsPlan(
    { coverPrompt: 'Воин с факелом в склепе' },
    passport,
    'duelist',
  );
  assert.ok(cyrillicCoverPlan.coverPrompt && !/[а-яё]/i.test(cyrillicCoverPlan.coverPrompt));

  const makeHistory = (count: number) =>
    Array.from({ length: count }, (_, idx) => ({
      number: idx + 1,
      summary: `Событие ${idx + 1}`,
      choiceMade: `Ход ${idx + 1}`,
    }));

  const stateAt84 = {
    ...createInitialGameState({ ...passport, actsPlan: plan }, undefined, 'duelist'),
    history: makeHistory(83),
    finalBossDefeated: false,
  };
  const prompt84 = buildTurnPrompt(
    buildTurnPromptFromState(stateAt84, {
      chosenActionText: 'Спуститься ниже',
      targetParagraph: 300,
    }),
  );
  assert.equal(prompt84.includes('ЭСКАЛАЦИЯ КУЛЬМИНАЦИИ'), false);

  const stateAt85 = {
    ...stateAt84,
    history: makeHistory(84),
    usedClues: ['Старый шифр'],
    inventory: [
      {
        id: 'pot-ai',
        name: 'Лунный бальзам',
        description: 'Восстанавливает силы',
        isConsumable: true,
        consumableEffect: { staminaDelta: 5, combatUsable: true },
      },
    ],
    equippedGear: {
      weapon: 'Клинок Зари',
      weaponModifiers: { attackBonus: 2 },
      armor: 'Кожаный доспех',
      shield: null,
      hasBackpack: true,
      hasFlask: true,
    },
  };
  const promptParams85 = buildTurnPromptFromState(stateAt85, {
    chosenActionText: 'Войти в зал саркофага',
    targetParagraph: 301,
  });
  assert.equal(promptParams85.historySummary.length, MAX_HISTORY_CONTEXT_ITEMS);
  assert.ok(promptParams85.earlierHistoryDigest?.includes('§1(Ход 1)'));
  assert.ok(promptParams85.visitedParagraphNumbers?.includes(84));

  const prompt85 = buildTurnPrompt(promptParams85);
  assert.ok(prompt85.includes('ЭСКАЛАЦИЯ КУЛЬМИНАЦИИ'));
  assert.ok(prompt85.includes('СВОДКА РАННИХ ШАГОВ'));
  assert.ok(prompt85.includes('УЖЕ ЗАНЯТЫЕ НОМЕРА ПАРАГРАФОВ'));
  assert.ok(prompt85.includes('Уже использованные одноразовые улики'));
  assert.ok(prompt85.includes('Бонусы надетых слотов: Клинок Зари (+2 Атака)'));
  assert.ok(prompt85.includes('Лунный бальзам [расходуемое: +5 Выносл., можно в бою]'));

  // 2. Схема failureTargetParagraph + дедуп failureTargetParagraph !== targetParagraph
  const choiceProps = (PARAGRAPH_RESPONSE_SCHEMA.properties?.choices as { items?: { properties?: Record<string, unknown> } })?.items?.properties;
  assert.ok(choiceProps?.failureTargetParagraph);
  assert.ok(PARAGRAPH_RESPONSE_SCHEMA.properties?.stateChanges);

  const normalizedChecks = normalizeGeneratedParagraph(
    {
      paragraphNumber: 120,
      text: 'Вы пробуете вскрыть рунный засов.',
      stateChanges: {
        staminaDelta: 0,
        luckDelta: 0,
        goldDelta: 0,
        itemsAdded: ['Зелье крови'],
        itemsRemoved: [],
        itemModifiers: [
          {
            itemName: 'Зелье крови',
            isConsumable: true,
            staminaRestore: 6,
            combatUsable: true,
            description: 'Быстро заживляет раны в схватке',
          },
        ],
      },
      choices: [
        {
          id: 'c-luck',
          targetParagraph: 140,
          failureTargetParagraph: 140, // дубль -> должен быть сброшен
          label: 'Попытаться проскочить',
          type: 'luck_check',
        },
        {
          id: 'c-skill',
          targetParagraph: 145,
          failureTargetParagraph: 146,
          label: 'Взломать замок',
          type: 'skill_check',
        },
      ],
      isVictory: false,
    },
    { visitedCount: 15, narrativeMode: 'RISING_TENSION', paragraphsSinceLastCombat: 2 },
  );
  assert.ok(
    typeof normalizedChecks.choices[0]?.failureTargetParagraph === 'number' &&
      normalizedChecks.choices[0].failureTargetParagraph !== 140,
  );
  assert.equal(normalizedChecks.choices[1]?.failureTargetParagraph, 146);
  assert.equal(normalizedChecks.effects?.itemModifiers?.[0]?.itemName, 'Зелье крови');
  assert.equal(normalizedChecks.effects?.itemModifiers?.[0]?.staminaRestore, 6);

  // 3. extractJsonFromModelText (markdown fence и обрамляющий текст)
  const fenced = extractJsonFromModelText('Вот ваш ответ:\n```json\n{"ok":true,"n":5}\n```\nУдачи!');
  assert.deepEqual(fenced, { ok: true, n: 5 });

  // 4. Автоматический однократный повтор в generateNextParagraph и generateStoryActsPlan
  resetCachedStoryModelForTests();
  const storage = createMemoryStorage();
  setStoredCustomApiKey('AIzaSyRetryTestKey123', storage);

  let paragraphCalls = 0;
  const retriedParagraph = await generateNextParagraph({
    state: stateAt84,
    chosenActionText: 'Открыть дверь',
    targetParagraph: 250,
    storage,
    client: {
      models: {
        generateContent: async () => {
          paragraphCalls += 1;
          if (paragraphCalls === 1) {
            return { text: '{broken-json' };
          }
          return {
            text: '```json\n' + JSON.stringify({
              paragraphNumber: 250,
              text: 'Тяжёлая дверь поддаётся с протяжным скрипом.',
              illustrationPrompt: 'Heavy stone door opening inside ancient crypt',
              isMajorEvent: false,
              stateChanges: { staminaDelta: 0, luckDelta: 0, goldDelta: 0, itemsAdded: [], itemsRemoved: [] },
              choices: [
                { id: 'c1', targetParagraph: 251, label: 'Войти внутрь', type: 'normal' },
                { id: 'c2', targetParagraph: 252, label: 'Осмотреть порог', type: 'normal' },
              ],
              isVictory: false,
            }) + '\n```',
          };
        },
      },
    },
  });
  assert.equal(paragraphCalls, 2);
  assert.equal(retriedParagraph.number, 250);

  let planCalls = 0;
  const retriedPlan = await generateStoryActsPlan({
    questPassport: passport,
    heroOrigin: 'duelist',
    storage,
    client: {
      models: {
        generateContent: async () => {
          planCalls += 1;
          if (planCalls === 1) {
            return { text: '   ' };
          }
          return {
            text: '```json\n' + JSON.stringify({
              startingLocation: 'Соборная площадь',
              heroBackstory: 'Вы — дознаватель стражи.',
              keyClue: 'Печать Вейрана',
              midGuardian: 'Скелет-рыцарь',
              finalBoss: 'Некромант Вейран',
              victoryCondition: 'Победить Вейрана',
              coverPrompt: 'Dark cathedral entrance under stormy moon',
            }) + '\n```',
          };
        },
      },
    },
  });
  assert.equal(planCalls, 2);
  assert.equal(retriedPlan.coverPrompt, 'Dark cathedral entrance under stormy moon');

  // При отсутствии ключа повтор не запускается
  clearStoredCustomApiKey(storage);
  await assert.rejects(
    () =>
      generateNextParagraph({
        state: stateAt84,
        chosenActionText: 'Шаг',
        targetParagraph: 251,
        storage,
      }),
    (err: unknown) => err instanceof StoryGeneratorError && err.code === 'MISSING_API_KEY',
  );
  resetCachedStoryModelForTests();
});



