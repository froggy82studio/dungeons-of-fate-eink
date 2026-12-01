# Чеклист задач: Спецификация 002 — Книжные иллюстрации, звуковое сопровождение и чистые кости

**Спецификация:** `.specify/002-illustrations-and-atmosphere/spec.md`  
**Технический план:** `.specify/002-illustrations-and-atmosphere/plan.md`  
**Конституция:** `.specify/constitution.md` (v1.1.0)

---

## Фаза 1. Процедурный звук Web Audio API и генератор случайных завязок (Требования 2 и 4)

- [x] **T023** Расширить `src/types/game.ts`:
  - добавить в `QuestPassport` опциональные поля `coverImageUrl?: string` и `coverPrompt?: string`;
  - добавить в `StoryParagraph` опциональные поля `illustrationPrompt?: string`, `isMajorEvent?: boolean` и `illustrationUrl?: string`.
- [x] **T024** Реализовать в `src/utils/soundEffects.ts` процедурный синтезатор звуков на базе встроенного браузерного `AudioContext` (100% офлайн, без внешних MP3):
  - `playPageFlipSound()` — мягкий фильтрованный шум шороха перелистывания бумажной страницы (`~250 мс`);
  - `playDiceRollSound()` — серия коротких деревянно-костяных стуков с затуханием при броске кубиков;
  - управление настройкой звука в `localStorage` (`kniga_igra_sound_enabled_v1`): `isSoundEnabled`, `setSoundEnabled`, `toggleSoundEnabled` с безопасным fallback в среде без `window.AudioContext`.
- [x] **T025** Добавить в `src/utils/gameEngine.ts` коллекцию из 18+ атмосферных однострочных фэнтези-завязок в духе книг-игр 1990-х (`RANDOM_QUEST_PREMISES`), чистую функцию `pickRandomQuestPremise(currentPremise?, rng?)` и защиту `saveAutosave` / `saveBookmarkSlot` от переполнения `localStorage` при наличии base64-иллюстраций.
- [x] **T026** Обновить `src/utils/offlineChapters.ts`: добавить осмысленные `illustrationPrompt` и флаг `isMajorEvent` во встроенные резервные параграфы (включая стартовый `§ 1`, ключевые схватки и развязки).

---

## Фаза 2. Чистый визуал броска костей без текстовых формул (Требование 1)

- [x] **T027** Переработать `src/components/DiceRoller.tsx`:
  - полностью удалить текстовые формулы вида `1d6 [6] + 6 = 12` и `2d6 [1 + 4] + 12 = 17`;
  - отображать только графические штриховые грани выпавших кубиков (`1d6` / `2d6`) с анимацией перекатывания и рядом — **крупное итоговое число результата** в типографской рамке.
- [x] **T028** Обновить отображение бросков и характеристик в `src/components/TitlePage.tsx`, `src/components/CombatSheet.tsx` и `src/components/AdventurerSheet.tsx`:
  - убрать формулы `1d6 + 6` / `2d6 + 12` из карточек характеристик на Титульном листе;
  - в «Листе схватки» и «Журнале бросков» (`AdventurerSheet.tsx`) показывать только выпавшие грани кубиков и крупное итоговое число без математических формул сложения.

---

## Фаза 3. Генерация книжных иллюстраций и расширение схемы Gemini API (Требование 3)

- [x] **T029** Обновить `src/services/storyGenerator.ts`:
  - дополнить `GAMEBOOK_SYSTEM_PROMPT` и `PARAGRAPH_RESPONSE_SCHEMA` полями `illustrationPrompt` (краткое визуальное описание сцены на английском языке без текста на изображении) и `isMajorEvent` (`boolean` — `true` для боссов, ключевых артефактов, кульминационных ловушек и финала);
  - обновить `normalizeGeneratedParagraph` для валидации и заполнения `illustrationPrompt` и `isMajorEvent`.
- [x] **T030** Создать сервис генерации иллюстраций `src/services/imageGenerator.ts`:
  - инициализация `new GoogleGenAI({ apiKey })` непосредственно перед каждым запросом;
  - каскад моделей изображений `gemini-3.1-flash-image-preview` → `gemini-2.5-flash-image` через `ai.models.generateContent` (без `responseMimeType` и `responseSchema`, с извлечением `inlineData` из `candidates[0].content.parts`);
  - масштабирование и сжатие полученных изображений на `<canvas>` (до `~512px` по ширине, JPEG/WebP качество `0.8`) для защиты `localStorage` от переполнения при сохранении закладок;
  - функция `generateBookCoverIllustration(questPassport)` — цветная обложка в стиле советско-российской фэнтези-иллюстрации начала 90-х (гуашь/акрил, драматическая композиция без текста поверх рисунка) с кэшированием по сюжету;
  - функция `generateParagraphIllustration(paragraph, questPassport)` — чёрно-белая тушевая гравюра пером (`isMajorEvent === false`) или цветная вклейка в единой стилистике обложки (`isMajorEvent === true`) с in-memory кэшированием и безопасным возвратом `null` при отсутствии ключа или ошибке API.

---

## Фаза 4. Обновление книжного интерфейса и интеграция звука и иллюстраций

- [x] **T031** Обновить `src/components/TitlePage.tsx`:
  - добавить кнопку **«Случайный сюжет»** (с иконкой кубика/пера) для мгновенной подстановки случайной однострочной завязки;
  - добавить блок цветной книжной обложки в стиле 90-х с кнопкой **«Нарисовать / Перерисовать обложку»**, индикатором печати и гравюрной виньеткой-заглушкой при отсутствии ключа;
  - добавить переключатель **`Звук: ВКЛ / ВЫКЛ`** в верхний колонтитул титульного листа;
  - сохранить горизонтальную двухполосную компоновку без вертикальной прокрутки (`lg:h-screen lg:overflow-hidden`).
- [x] **T032** Обновить `src/components/ParagraphView.tsx`:
  - встроить слот книжной иллюстрации параграфа: для обычных сцен (`!paragraph.isMajorEvent`) — чёрно-белая тушевая гравюра с `mix-blend-multiply` на бумажном фоне, для ключевых сцен (`paragraph.isMajorEvent === true`) — цветная вклейка в двойной типографской рамке;
  - при отсутствии ключа или ошибке генерации изображения аккуратно показывать компактную штриховую виньетку или скрывать слот без поломки вёрстки.
- [x] **T033** Обновить `src/components/BookSpread.tsx` и `src/App.tsx`:
  - добавить переключатель **`Звук: ВКЛ / ВЫКЛ`** в верхний колонтитул книжного разворота;
  - подключить вызовы `playPageFlipSound()` при открытии первой страницы и переходах по гиперссылкам, а также `playDiceRollSound()` при бросках костей судьбы, проверках Удачи/Мастерства и раундах боя;
  - подключить асинхронную подгрузку обложки квеста и иллюстрации текущего параграфа с сохранением `coverImageUrl` / `illustrationUrl` в состоянии игры.

---

## Фаза 5. Тестирование и ворота качества (Принцип IV)

- [x] **T034** Добавить unit-тесты в `src/utils/gameEngine.test.ts` и `src/services/storyGenerator.test.ts` (проверка `pickRandomQuestPremise`, нормализации `illustrationPrompt` / `isMajorEvent`, настроек `soundEffects.ts` и построения промптов `imageGenerator.ts`).
- [x] **T035** Прогнать все unit-тесты `npx --yes tsx --test src/utils/gameEngine.test.ts src/services/storyGenerator.test.ts`.
- [x] **T036** Выполнить проверку типов `npm run lint` (`tsc --noEmit`) и сборку `npm run build` (`vite build`) без ошибок.
- [x] **T037** Проверить обновлённый интерфейс в реальном браузере (`playwright-cli` при `1440x900`): отсутствие текстовых формул у костей, работу кнопки «Случайный сюжет», переключателя «Звук: ВКЛ / ВЫКЛ», отображение обложки/иллюстраций и отсутствие вертикальной прокрутки.
