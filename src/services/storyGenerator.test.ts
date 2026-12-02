import test from 'node:test';
import assert from 'node:assert/strict';
import type { KeyValueStorage } from '../types/game';
import { createInitialGameState, generateRandomQuestTheme } from '../utils/gameEngine';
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
  buildTurnPrompt,
  buildTurnPromptFromState,
  executeStoryModelCascade,
  generateNextParagraph,
  isStoryModelFallbackError,
  normalizeChoiceType,
  normalizeGeneratedParagraph,
  STORY_MODEL_CANDIDATES,
  STORY_MODEL_NAME,
  StoryGeneratorError,
} from './storyGenerator';
import {
  buildBookCoverPrompt,
  buildParagraphIllustrationPrompt,
  buildPollinationsImageUrl,
  buildPollinationsProxyUrl,
  calculateEinkTargetDimensions,
  clearIllustrationCache,
  compressImageForEink,
  EINK_COMPRESSION_QUALITY,
  EINK_COVER_MAX_WIDTH_PX,
  EINK_ENGRAVING_MAX_WIDTH_PX,
  EINK_WHITE_THRESHOLD,
  extractInlineImageFromResponse,
  generateBookCoverIllustration,
  generateBookCoverIllustrationDetailed,
  generateParagraphIllustration,
  IMAGE_MODEL_CANDIDATES,
  isGeminiImageFallbackError,
  isPollinationsColorfulPlaceholderRgba,
  isPollinationsPlaceholderRgba,
  MAX_ILLUSTRATION_WIDTH_PX,
  POLLINATIONS_COLOR_SATURATION_THRESHOLD,
  POLLINATIONS_COOLDOWN_MS,
  POLLINATIONS_COVER_DIMENSIONS,
  POLLINATIONS_ENGRAVING_DIMENSIONS,
  POLLINATIONS_MAX_COLORFUL_PIXEL_RATIO,
  POLLINATIONS_PROMPT_MAX_LENGTH,
  POLLINATIONS_PROXY_PATH,
  POLLINATIONS_TIMEOUT_MS,
  quantizeRgbaToEink16Grayscale,
  resetPollinationsCooldown,
  STRICT_EINK_STYLE_CLAUSE,
} from './imageGenerator';
import { createAppServer } from '../../server';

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

test('T009–T010: buildTurnPromptFromState сжимает историю до последних 5 параграфов и формирует промпт', () => {
  const baseState = createInitialGameState();
  const stateWithHistory = {
    ...baseState,
    history: [1, 12, 24, 38, 51, 77, 104].map((num) => ({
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

  // Должны остаться только последние 5 записей (24, 38, 51, 77, 104)
  assert.equal(promptParams.historySummary.length, 5);
  assert.ok(promptParams.historySummary[0].includes('§ 24'));
  assert.ok(promptParams.historySummary[4].includes('§ 104'));

  const promptText = buildTurnPrompt(promptParams);
  assert.ok(promptText.includes('СЕТТИНГ КВЕСТА: Тайна Чёрной Крепости'));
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

test('Текстовые модели storyGenerator: актуальная цепочка gemini-3.8-flash -> gemini-4-hydrogen -> gemini-3.5-flash-lite и авто-переход при 404/429', async () => {
  assert.deepEqual(STORY_MODEL_CANDIDATES, [
    'gemini-3.8-flash',
    'gemini-4-hydrogen',
    'gemini-3.5-flash-lite',
  ]);
  assert.equal(STORY_MODEL_NAME, 'gemini-3.8-flash');

  assert.equal(
    isStoryModelFallbackError(
      new Error('{"error":{"code":404,"message":"models/gemini-3.8-flash is not found","status":"NOT_FOUND"}}'),
    ),
    true,
  );
  assert.equal(
    isStoryModelFallbackError(
      new Error('{"error":{"code":429,"message":"Quota exceeded","status":"RESOURCE_EXHAUSTED"}}'),
    ),
    true,
  );
  assert.equal(
    isStoryModelFallbackError(new Error('API_KEY_INVALID: bad key')),
    false,
  );
  assert.equal(
    isStoryModelFallbackError(new Error('PROXY_GENERATION_DISABLED')),
    false,
  );

  // Каскад проходит 404 -> 429 и успешно завершается на 3-й модели gemini-3.5-flash-lite
  const cascadeOutcome = await executeStoryModelCascade(
    STORY_MODEL_CANDIDATES,
    async (modelName) => {
      if (modelName === 'gemini-3.8-flash') {
        throw new Error('{"error":{"code":404,"status":"NOT_FOUND"}}');
      }
      if (modelName === 'gemini-4-hydrogen') {
        throw new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}');
      }
      return `ok:${modelName}`;
    },
  );
  assert.equal(cascadeOutcome.modelUsed, 'gemini-3.5-flash-lite');
  assert.equal(cascadeOutcome.result, 'ok:gemini-3.5-flash-lite');
  assert.deepEqual(cascadeOutcome.attemptedModels, [
    'gemini-3.8-flash',
    'gemini-4-hydrogen',
    'gemini-3.5-flash-lite',
  ]);

  // При ошибке API_KEY_INVALID каскад немедленно останавливается на первой модели
  const invalidKeyAttempts: string[] = [];
  await assert.rejects(async () => {
    await executeStoryModelCascade(STORY_MODEL_CANDIDATES, async (modelName) => {
      invalidKeyAttempts.push(modelName);
      throw new Error('API_KEY_INVALID');
    });
  });
  assert.deepEqual(invalidKeyAttempts, ['gemini-3.8-flash']);
});

test('T030: imageGenerator использует трёхступенчатый каскад (Gemini 3.1 Image -> Pollinations.ai 10s JPEG -> офлайн null)', async () => {
  clearIllustrationCache();

  assert.deepEqual(IMAGE_MODEL_CANDIDATES, [
    'gemini-3.1-flash-lite-image',
    'gemini-3.1-flash-image',
  ]);
  assert.equal(EINK_ENGRAVING_MAX_WIDTH_PX, 600);
  assert.equal(EINK_COVER_MAX_WIDTH_PX, 420);
  assert.equal(EINK_COMPRESSION_QUALITY, 0.75);
  assert.equal(MAX_ILLUSTRATION_WIDTH_PX, 600);
  assert.equal(POLLINATIONS_TIMEOUT_MS, 10_000);
  assert.deepEqual(POLLINATIONS_COVER_DIMENSIONS, { width: 768, height: 1024 });
  assert.deepEqual(POLLINATIONS_ENGRAVING_DIMENSIONS, { width: 1024, height: 440 });

  // Проверка пропорционального масштабирования для обложек (420px) и гравюр (600px)
  assert.deepEqual(calculateEinkTargetDimensions(768, 1024, EINK_COVER_MAX_WIDTH_PX), {
    width: 420,
    height: 560,
  });
  assert.deepEqual(calculateEinkTargetDimensions(1024, 440, EINK_ENGRAVING_MAX_WIDTH_PX), {
    width: 600,
    height: 258,
  });
  assert.deepEqual(calculateEinkTargetDimensions(300, 200, EINK_ENGRAVING_MAX_WIDTH_PX), {
    width: 300,
    height: 200,
  });

  // Проверка квантования Carta 1300 в чистые 16 градаций серого (кратные 17, alpha=255):
  // светлые тона > 165 уходят строго в 255 (#FFFFFF), тёмные углубляются в тушевый штрих
  assert.equal(EINK_WHITE_THRESHOLD, 165);
  assert.equal(POLLINATIONS_COOLDOWN_MS, 46_000);
  const samplePixels = new Uint8ClampedArray([
    10, 10, 10, 200, // тёмный штрих -> 0
    180, 180, 180, 255, // серый фон (> 165) -> 255 (#FFFFFF)
    250, 240, 245, 128, // почти белый -> 255 (#FFFFFF)
    120, 70, 35, 255, // тёмно-средний тон -> шаг 17
  ]);
  quantizeRgbaToEink16Grayscale(samplePixels);
  for (let i = 0; i < samplePixels.length; i += 4) {
    assert.equal(samplePixels[i], samplePixels[i + 1]);
    assert.equal(samplePixels[i + 1], samplePixels[i + 2]);
    assert.equal(samplePixels[i] % 17, 0);
    assert.equal(samplePixels[i + 3], 255);
  }
  assert.equal(samplePixels[0], 0);
  assert.equal(samplePixels[4], 255);
  assert.equal(samplePixels[8], 255);

  // В среде Node.js без DOM compressImageForEink безопасно возвращает исходный data URL
  assert.equal(
    await compressImageForEink('data:image/jpeg;base64,/9j/4AAQ', 420),
    'data:image/jpeg;base64,/9j/4AAQ',
  );

  assert.equal(isGeminiImageFallbackError(new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}')), true);
  assert.equal(isGeminiImageFallbackError(new Error('{"error":{"code":403,"status":"PERMISSION_DENIED"}}')), true);
  assert.equal(isGeminiImageFallbackError(new Error('{"error":{"code":404,"status":"NOT_FOUND"}}')), true);

  const initialState = createInitialGameState();
  const coverPrompt = buildBookCoverPrompt(initialState.questPassport);
  assert.ok(coverPrompt.includes(STRICT_EINK_STYLE_CLAUSE));
  assert.ok(coverPrompt.includes('1990s'));
  assert.ok(coverPrompt.includes('Larry Elmore'));
  assert.ok(coverPrompt.endsWith('NO text, NO letters, NO borders.'));
  assert.ok(coverPrompt.length <= POLLINATIONS_PROMPT_MAX_LENGTH);
  assert.equal(/\b(oil|gouache|color palette)\b/i.test(coverPrompt), false);

  // Длинная завязка урезается по границе слова до сборки и никогда не обрезает хвост с запретами
  const oversizedCoverPrompt = buildBookCoverPrompt({
    ...initialState.questPassport,
    coverPrompt:
      'Ancient sunken cathedral hall filled with towering bone arches and ghostly knights marching in endless rows under flickering torchlight while dark waters rise across the carved flagstones ' +
      'toward a shattered obsidian altar guarded by a winged bronze gargoyle statue holding an iron crown and broken sword',
  });
  assert.ok(oversizedCoverPrompt.length <= POLLINATIONS_PROMPT_MAX_LENGTH);
  assert.ok(oversizedCoverPrompt.endsWith('NO text, NO letters, NO borders.'));

  // Случайная завязка формирует лаконичный английский coverPromptEn, дающий короткий валидный промт
  const randomTheme = generateRandomQuestTheme();
  assert.ok(randomTheme.coverPromptEn.length > 20 && randomTheme.coverPromptEn.length < 180);
  const randomCoverPrompt = buildBookCoverPrompt({
    id: 'custom-quest',
    title: randomTheme.title,
    premise: randomTheme.theme,
    coverPrompt: randomTheme.coverPromptEn,
  });
  assert.ok(randomCoverPrompt.length <= 650);
  assert.ok(randomCoverPrompt.endsWith('NO text, NO letters, NO borders.'));

  const pollinationsSampleUrl = buildPollinationsImageUrl({
    prompt: coverPrompt,
    width: 768,
    height: 1024,
    seed: 4242,
  });
  assert.ok(pollinationsSampleUrl.startsWith('https://image.pollinations.ai/prompt/'));
  assert.ok(pollinationsSampleUrl.includes('width=768&height=1024&model=flux&nologo=true&seed=4242'));

  const engravingPrompt = buildParagraphIllustrationPrompt({
    number: 14,
    content: ['Вы идёте по коридору.'],
    illustrationPrompt: 'Stone dungeon corridor with an iron chest',
    isMajorEvent: false,
  });
  assert.ok(
    engravingPrompt.includes(
      '1990s fantasy gamebook ultra-wide panoramic pen-and-ink woodcut engraving headpiece isolated on pure white #FFFFFF paper',
    ),
  );
  assert.ok(engravingPrompt.length <= 420);
  assert.ok(engravingPrompt.endsWith('NO frame, NO text, NO borders.'));

  // Фолбэк без illustrationPrompt не добавляет русское название книги в промт для Pollinations
  const fallbackEngravingPrompt = buildParagraphIllustrationPrompt(
    {
      number: 7,
      content: ['Тихий зал.'],
      isMajorEvent: false,
    },
    initialState.questPassport,
  );
  assert.equal(/[а-яё]/i.test(fallbackEngravingPrompt), false);
  assert.ok(fallbackEngravingPrompt.includes('Scene: Fantasy dungeon scene from chapter 7.'));

  const majorSceneEngravingPrompt = buildParagraphIllustrationPrompt({
    number: 85,
    content: ['Страж поднимает меч.'],
    illustrationPrompt:
      'Armored skeleton guardian before a royal throne surrounded by ruined pillars, shattered banners, and piles of ancient shields ' +
      'extending across a vast cavernous hall filled with shadows and carved stone stairs descending into forgotten vaults below the citadel ' +
      'while ancient iron braziers cast long jagged shadows across cracked marble steps and fallen statues along the gallery walls',
    isMajorEvent: true,
  });
  assert.ok(majorSceneEngravingPrompt.includes('1990s fantasy gamebook ultra-wide panoramic'));
  assert.ok(majorSceneEngravingPrompt.length <= POLLINATIONS_PROMPT_MAX_LENGTH);
  assert.ok(majorSceneEngravingPrompt.endsWith('NO frame, NO text, NO borders.'));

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

  // Шаг 1: Gemini возвращает 404 на первой модели, успешно отвечает вторая (Pollinations не вызывается)
  let pollinationsCalled = false;
  const geminiModelsTried: string[] = [];
  const tier1Cover = await generateBookCoverIllustration(initialState.questPassport, {
    forceRefresh: true,
    deps: {
      invokeGeminiImage: async (modelName) => {
        geminiModelsTried.push(modelName);
        if (modelName === 'gemini-3.1-flash-lite-image') {
          throw new Error('{"error":{"code":404,"status":"NOT_FOUND"}}');
        }
        return {
          candidates: [
            {
              content: {
                parts: [{ inlineData: { mimeType: 'image/jpeg', data: '/9j/4AAQSkZJRg==' } }],
              },
            },
          ],
        };
      },
      fetchFn: (async () => {
        pollinationsCalled = true;
        throw new Error('Should not be called');
      }) as typeof fetch,
    },
  });
  assert.deepEqual(geminiModelsTried, ['gemini-3.1-flash-lite-image', 'gemini-3.1-flash-image']);
  assert.equal(pollinationsCalled, false);
  assert.equal(tier1Cover, 'data:image/jpeg;base64,/9j/4AAQSkZJRg==');

  // Шаг 2: Gemini возвращает 429/403 (Free Tier без биллинга) -> автоматический переход на Pollinations.ai
  // Проверка для обложки (768x1024) и для панорамной гравюры (1024x440)
  const fetchedUrls: string[] = [];
  const fakeJpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const mockOkFetch = (async (input: string | URL | Request) => {
    fetchedUrls.push(String(input));
    return {
      ok: true,
      headers: new Headers({ 'content-type': 'image/jpeg' }),
      arrayBuffer: async () => fakeJpegBytes.buffer,
    } as unknown as Response;
  }) as typeof fetch;

  let fakeNowMs = 1_000_000;
  const tier2Cover = await generateBookCoverIllustration(initialState.questPassport, {
    forceRefresh: true,
    deps: {
      invokeGeminiImage: async () => {
        throw new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}');
      },
      fetchFn: mockOkFetch,
      nowFn: () => fakeNowMs,
    },
  });
  assert.ok(tier2Cover?.startsWith('data:image/jpeg;base64,'));
  assert.ok(fetchedUrls[0]?.includes('width=768&height=1024&model=flux&nologo=true&seed='));

  // Повторный запрос раньше 46 секунд блокируется cooldown-таймером и возвращает null
  fakeNowMs += 10_000;
  const cooldownBlocked = await generateParagraphIllustration(
    {
      number: 13,
      content: ['Тихий коридор.'],
      illustrationPrompt: 'Quiet stone corridor',
      isMajorEvent: false,
    },
    initialState.questPassport,
    {
      forceRefresh: true,
      deps: {
        invokeGeminiImage: async () => {
          throw new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}');
        },
        fetchFn: mockOkFetch,
        nowFn: () => fakeNowMs,
      },
    },
  );
  assert.equal(cooldownBlocked, null);
  assert.equal(fetchedUrls.length, 1);

  // Спустя >= 46 секунд Pollinations.ai снова разрешается
  fakeNowMs += 37_000;
  const tier2Engraving = await generateParagraphIllustration(
    {
      number: 14,
      content: ['Каменный свод уходит во тьму.'],
      illustrationPrompt: 'Vaulted stone crypt with burning iron braziers',
      isMajorEvent: false,
    },
    initialState.questPassport,
    {
      forceRefresh: true,
      deps: {
        invokeGeminiImage: async () => {
          throw new Error('{"error":{"code":403,"status":"PERMISSION_DENIED"}}');
        },
        fetchFn: mockOkFetch,
        nowFn: () => fakeNowMs,
      },
    },
  );
  assert.ok(tier2Engraving?.startsWith('data:image/jpeg;base64,'));
  assert.ok(fetchedUrls[1]?.includes('width=1024&height=440&model=flux&nologo=true&seed='));

  // Явная кнопка «Нарисовать обложку» без ключа Gemini (allowAnonymousPollinations: true) обращается к Pollinations.ai
  resetPollinationsCooldown();
  const anonCover = await generateBookCoverIllustration(initialState.questPassport, {
    forceRefresh: true,
    allowAnonymousPollinations: true,
    storage: emptyStorage,
    deps: {
      fetchFn: mockOkFetch,
      nowFn: () => 5_000_000,
    },
  });
  assert.ok(anonCover?.startsWith('data:image/jpeg;base64,'));
  assert.equal(fetchedUrls.length, 3);

  // Шаг 3: И Gemini (429), и Pollinations (таймаут) недоступны -> возвращается null для офлайн-резерва
  resetPollinationsCooldown();
  const tier3OfflineFallback = await generateParagraphIllustration(
    {
      number: 27,
      content: ['Впереди слышен шорох.'],
      illustrationPrompt: 'Ancient mossy stone archway',
      isMajorEvent: false,
    },
    initialState.questPassport,
    {
      forceRefresh: true,
      deps: {
        invokeGeminiImage: async () => {
          throw new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}');
        },
        pollinationsTimeoutMs: 40,
        nowFn: () => 6_000_000,
        fetchFn: (async (_input: string | URL | Request, init?: RequestInit) => {
          return await new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new Error('AbortError'));
            });
          });
        }) as typeof fetch,
      },
    },
  );
  assert.equal(tier3OfflineFallback, null);

  // Детектор белой плашки заглушки Pollinations («Free limit reached» в нижних 18% изображения)
  const w = 100;
  const h = 100;
  const bannerPixels = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = (y * w + x) * 4;
      if (y < 82) {
        // Верхние 82% — иллюстрация
        bannerPixels[idx] = 60;
        bannerPixels[idx + 1] = 60;
        bannerPixels[idx + 2] = 60;
        bannerPixels[idx + 3] = 255;
      } else {
        // Нижние 18% — чистый белый прямоугольник с мелким тёмным текстом по центру
        const isCenteredText = y >= 88 && y <= 93 && x >= 35 && x <= 65 && x % 2 === 0;
        const val = isCenteredText ? 20 : 255;
        bannerPixels[idx] = val;
        bannerPixels[idx + 1] = val;
        bannerPixels[idx + 2] = val;
        bannerPixels[idx + 3] = 255;
      }
    }
  }
  assert.equal(isPollinationsPlaceholderRgba(bannerPixels, w, h), true);

  // Обычная тёмная/детальная гравюра по всему кадру не считается заглушкой
  const engravingPixels = new Uint8ClampedArray(w * h * 4).fill(40);
  for (let i = 3; i < engravingPixels.length; i += 4) engravingPixels[i] = 255;
  assert.equal(isPollinationsPlaceholderRgba(engravingPixels, w, h), false);

  // Полностью белый лист без текста по центру тоже не считается заглушкой
  const pureWhitePixels = new Uint8ClampedArray(w * h * 4).fill(255);
  assert.equal(isPollinationsPlaceholderRgba(pureWhitePixels, w, h), false);

  // Детектор цветной заглушки Pollinations (> 15% пикселей с max(R,G,B) - min(R,G,B) > 45)
  assert.equal(POLLINATIONS_COLOR_SATURATION_THRESHOLD, 45);
  assert.equal(POLLINATIONS_MAX_COLORFUL_PIXEL_RATIO, 0.15);
  const colorfulPixels = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < colorfulPixels.length; i += 4) {
    // Яркий бирюзово-розовый фон (> 45 разницы каналов по 100% кадра)
    colorfulPixels[i] = 240;
    colorfulPixels[i + 1] = 40;
    colorfulPixels[i + 2] = 190;
    colorfulPixels[i + 3] = 255;
  }
  assert.equal(isPollinationsColorfulPlaceholderRgba(colorfulPixels, w, h), true);
  assert.equal(isPollinationsPlaceholderRgba(colorfulPixels, w, h), true);

  // До 10% цветных пикселей не отбрасываются как заглушка
  const mostlyMonochromePixels = new Uint8ClampedArray(w * h * 4);
  for (let p = 0; p < w * h; p += 1) {
    const idx = p * 4;
    if (p < w * h * 0.1) {
      mostlyMonochromePixels[idx] = 200;
      mostlyMonochromePixels[idx + 1] = 50;
      mostlyMonochromePixels[idx + 2] = 50;
    } else {
      mostlyMonochromePixels[idx] = 30;
      mostlyMonochromePixels[idx + 1] = 30;
      mostlyMonochromePixels[idx + 2] = 30;
    }
    mostlyMonochromePixels[idx + 3] = 255;
  }
  assert.equal(isPollinationsColorfulPlaceholderRgba(mostlyMonochromePixels, w, h), false);

  // Прокси URL и каскад всех ошибок Gemini (PROXY_GENERATION_DISABLED, 400, сеть, только текст) -> Pollinations
  const proxySampleUrl = buildPollinationsProxyUrl({
    prompt: coverPrompt,
    width: 768,
    height: 1024,
    seed: 777,
  });
  assert.ok(proxySampleUrl.startsWith(`${POLLINATIONS_PROXY_PATH}?`));
  assert.ok(proxySampleUrl.includes('width=768&height=1024&model=flux&nologo=true&seed=777'));

  const allFallbackErrors = [
    new Error('PROXY_GENERATION_DISABLED'),
    new Error('{"error":{"code":400,"status":"INVALID_ARGUMENT","message":"Bad image arg"}}'),
    new TypeError('Failed to fetch'),
  ];
  for (const err of allFallbackErrors) {
    assert.equal(isGeminiImageFallbackError(err), true);
    resetPollinationsCooldown();
    let fallbackFetchHits = 0;
    const detailedRes = await generateBookCoverIllustrationDetailed(initialState.questPassport, {
      forceRefresh: true,
      deps: {
        invokeGeminiImage: async () => {
          throw err;
        },
        fetchFn: (async () => {
          fallbackFetchHits += 1;
          return {
            ok: true,
            headers: new Headers({ 'content-type': 'image/jpeg' }),
            arrayBuffer: async () => fakeJpegBytes.buffer,
          } as unknown as Response;
        }) as typeof fetch,
        nowFn: () => 8_000_000,
      },
    });
    assert.equal(fallbackFetchHits, 1);
    assert.equal(detailedRes.source, 'pollinations');
    assert.ok(detailedRes.url?.startsWith('data:image/jpeg;base64,'));
  }

  // Текстовый ответ Gemini без inlineData также переходит на Pollinations
  resetPollinationsCooldown();
  const textOnlyFallback = await generateBookCoverIllustrationDetailed(initialState.questPassport, {
    forceRefresh: true,
    deps: {
      invokeGeminiImage: async () => ({
        candidates: [{ content: { parts: [{ text: 'Cannot generate image' }] } }],
      }),
      fetchFn: mockOkFetch,
      nowFn: () => 9_000_000,
    },
  });
  assert.equal(textOnlyFallback.source, 'pollinations');
  assert.ok(textOnlyFallback.url?.startsWith('data:image/jpeg;base64,'));

  // allowPollinationsWithoutKey: true + точные подсказки userNotice для паузы 46 сек. и перегрузки сервиса
  resetPollinationsCooldown();
  let noticeClock = 10_000_000;
  const overloadedRes = await generateBookCoverIllustrationDetailed(initialState.questPassport, {
    forceRefresh: true,
    allowPollinationsWithoutKey: true,
    storage: emptyStorage,
    deps: {
      fetchFn: (async () => ({ ok: false, status: 503 }) as Response) as typeof fetch,
      nowFn: () => noticeClock,
    },
  });
  assert.equal(overloadedRes.url, null);
  assert.equal(overloadedRes.failureReason, 'pollinations_overloaded');
  assert.ok(overloadedRes.userNotice?.includes('перегружен'));

  noticeClock += 10_000;
  const cooldownNoticeRes = await generateBookCoverIllustrationDetailed(initialState.questPassport, {
    forceRefresh: true,
    allowPollinationsWithoutKey: true,
    storage: emptyStorage,
    deps: {
      fetchFn: mockOkFetch,
      nowFn: () => noticeClock,
    },
  });
  assert.equal(cooldownNoticeRes.url, null);
  assert.equal(cooldownNoticeRes.failureReason, 'pollinations_cooldown');
  assert.equal(cooldownNoticeRes.cooldownRemainingSeconds, 36);
  assert.ok(cooldownNoticeRes.userNotice?.includes('36 сек.'));
});

test('Серверный прокси /api/pollinations-image валидирует prompt и возвращает 400/404 без падений', async () => {
  const app = createAppServer();
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const missingPromptRes = await fetch(`${baseUrl}/api/pollinations-image`);
    assert.equal(missingPromptRes.status, 400);

    const unknownRouteRes = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(unknownRouteRes.status, 404);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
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

  // В Акте IV (visitedCount = 54) босс с Мастерством 12 сохраняет Мастерство 12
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
  assert.equal(act4BossParagraph.enemy?.skill, 12);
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
