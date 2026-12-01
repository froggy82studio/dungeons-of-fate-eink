# Технический план реализации: Спецификация 002 — Книжные иллюстрации, звуковое сопровождение и чистые кости

**Основание:** `.specify/constitution.md` (v1.1.0), `.specify/002-illustrations-and-atmosphere/spec.md`  
**Статус:** Готов к разработке  
**Стек:** React 19 + TypeScript + Vite + Tailwind CSS v4 + `@google/genai` (Text & Image API) + Web Audio API (`AudioContext`) + Node Built-in Test Runner (`node:test`)

---

## 1. Проверка соответствия Конституции (Constitution Check — v1.1.0)

| Принцип Конституции | Архитектурное решение в плане 002 | Статус |
| :--- | :--- | :--- |
| **I. Детерминированная игровая механика** | Математика бросков (`1d6`/`2d6`), боёвка и проверки характеристик в `src/utils/gameEngine.ts` остаются чистыми и детерминированными. Генератор случайных сюжетов в 1 строку использует детерминированную выборку `pickRandomQuestPremise(rng, excludePremise)` из богатого курируемого пула завязок 1990-х с опциональным обогащением через Gemini. | Соответствует |
| **I.3. Контракт с Gemini API и модели изображений** | В `PARAGRAPH_RESPONSE_SCHEMA` (`src/services/storyGenerator.ts`) добавляются поля `illustrationPrompt` (`Type.STRING`) и `isMajorEvent` (`Type.BOOLEAN`). Новый сервис `src/services/imageGenerator.ts` создаёт `new GoogleGenAI({ apiKey })` перед каждым запросом и вызывает `ai.models.generateContent` с каскадом моделей изображений `gemini-3.1-flash-lite-image` → `gemini-2.5-flash-image` (без `responseMimeType` и `responseSchema`, извлекая `inlineData` из `candidates[0].content.parts`). | Соответствует |
| **II. Офлайн-сохранение и отказоустойчивость** | Кэш сгенерированных иллюстраций (включая `coverImageUrl` в `QuestPassport` и `illustrationUrl` в `StoryParagraph`) хранится в оперативной памяти сессии и безопасно сериализуется (с защитой от переполнения квоты `localStorage`). При отсутствии ключа или ошибке генерации изображения интерфейс не блокирует чтение: отображается стильная штриховая SVG-виньетка или слот аккуратно скрывается. | Соответствует |
| **III. Визуальная система, чистые кости и процедурный звук** | Из `DiceRoller.tsx`, `TitlePage.tsx`, `CombatSheet.tsx` и `AdventurerSheet.tsx` удаляются все текстовые формулы вида `1d6 [6] + 6 = 12` — остаются только графические грани кубиков и крупное итоговое число в типографской рамке. Чёрно-белые гравюры вписываются в лист через `mix-blend-multiply`, а ключевые события и обложка оформляются как цветные книжные вклейки. Процедурный звук (`src/utils/soundEffects.ts`) работает на чистом `AudioContext` без внешних MP3. | Соответствует |
| **IV. Архитектура и ворота качества** | Горизонтальный двухполосный разворот (`lg:h-screen lg:overflow-hidden`) сохраняет отсутствие вертикальной прокрутки страницы; новые чистые функции покрываются unit-тестами `node:test`, проверяются `tsc --noEmit` и `vite build`. | Соответствует |

---

## 2. Изменения в архитектуре слоёв и структуре файлов

```text
/
├── .specify/
│   ├── constitution.md                           # Обновлена до v1.1.0
│   └── 002-illustrations-and-atmosphere/
│       ├── spec.md                               # Спецификация 002
│       ├── plan.md                               # Технический план 002
│       └── tasks.md                              # Пошаговый чеклист задач (T023–T038)
├── src/
│   ├── types/
│   │   └── game.ts                               # Расширение QuestPassport (coverImageUrl?) и StoryParagraph (illustrationPrompt?, isMajorEvent?, illustrationUrl?)
│   ├── utils/
│   │   ├── gameEngine.ts                         # Пул из 18+ случайных завязок 90-х + pickRandomQuestPremise(), безопасное сохранение в localStorage без переполнения base64-картинками
│   │   ├── gameEngine.test.ts                    # Тесты для pickRandomQuestPremise и очистки формул в логе
│   │   ├── offlineChapters.ts                    # Добавление illustrationPrompt и isMajorEvent во встроенные резервные параграфы
│   │   └── soundEffects.ts                       # [НОВЫЙ] Процедурный синтезатор Web Audio API (шорох страницы, стук костей, настройка Звук ВКЛ/ВЫКЛ в localStorage)
│   ├── services/
│   │   ├── storyGenerator.ts                     # Расширение системного промпта и PARAGRAPH_RESPONSE_SCHEMA полями illustrationPrompt и isMajorEvent + generateRandomQuestLine()
│   │   ├── storyGenerator.test.ts                # Тесты нормализации illustrationPrompt и isMajorEvent
│   │   └── imageGenerator.ts                     # [НОВЫЙ] Генерация цветных обложек/вклеек и Ч/Б тушевых гравюр через Gemini Image API + in-memory кэш
│   └── components/
│       ├── DiceRoller.tsx                        # Чистый визуал: только грани кубиков 1d6/2d6 и крупное итоговое число в типографской рамке (без текстовых формул)
│       ├── TitlePage.tsx                         # Кнопка «Случайный сюжет», карточка цветной обложки книги с кнопкой «Перерисовать обложку», переключатель «Звук: ВКЛ/ВЫКЛ»
│       ├── ParagraphView.tsx                     # Врезка книжной иллюстрации (Ч/Б гравюра с mix-blend-multiply или цветная вклейка для isMajorEvent) с виньеткой-фолбэком
│       ├── CombatSheet.tsx                       # Чистое отображение бросков раунда боя (кубики + итоговая сила удара без текстовых формул)
│       ├── AdventurerSheet.tsx                   # Журнал бросков в «Листе приключенца» с мини-индикаторами граней и крупным итогом без формул
│       └── BookSpread.tsx                        # Кнопка «Звук: ВКЛ / ВЫКЛ» в верхнем колонтитуле разворота
```

---

## 3. Детальное проектирование по требованиям Спецификации 002

### 3.1. Чистый визуал броска костей (`src/components/DiceRoller.tsx`, `AdventurerSheet.tsx`, `CombatSheet.tsx`)
1. **Отказ от текстовых формул**:
   - Из `DiceRoller.tsx` полностью удаляется функция `formatFormula(...)` и блок `<code>1d6 [6] + 6 = 12</code>`.
   - Компонент `DiceRoller` отображает:
     - Слева: графические штриховые грани выпавших костей (`[⚀]` или `[⚀][⚃]`) с плавной анимацией перекатывания и звуковым эффектом броска.
     - В центре: краткую типографскую подпись назначения броска (например, *«Мастерство»*, *«Ваш удар»*, *«Проверка Удачи»*) и, при наличии, лаконичный статус исхода (*«Успех»* / *«Провал»*).
     - Справа: **крупное итоговое число результата** (`total`) в акцентной типографской рамке с двойной обводкой (например, `17`), без показа слагаемых и математических знаков `+` и `=`.
2. **Чистый журнал бросков в `AdventurerSheet.tsx`**:
   - Вместо записи `[4+5]+8=17` каждая строка журнала бросков показывает название действия, графические квадратики выпавших граней (например, `⚃ ⚄`) и крупное итоговое число в рамке (`17`).
3. **Таблицы характеристик на `TitlePage.tsx` и `CombatSheet.tsx`**:
   - Из карточек «Мастерство», «Выносливость» и «Удача» на титульном листе убираются технические подписи `1d6 + 6` / `2d6 + 12`, заменяясь на художественные подписи (*«Владение клинком»*, *«Запас жизненных сил»*, *«Благосклонность судьбы»*).

### 3.2. Генератор случайной темы в 1 строку (`src/utils/gameEngine.ts`, `src/services/storyGenerator.ts`, `src/components/TitlePage.tsx`)
1. **Курируемый пул завязок 1990-х (`RANDOM_QUEST_PREMISES` в `src/utils/gameEngine.ts`)**:
   - Не менее 18 атмосферных однострочных сюжетов в духе классических книг-игр («Кладбище затонувших галеонов у Чёртова Рифа», «Тайна заброшенной обсерватории магистра Корвуса», «Охота на серебряного оборотня вТеневом бору» и др.).
   - Чистая функция `pickRandomQuestPremise(currentPremise?: string, rng?: () => number): string` гарантированно возвращает новую завязку, не совпадающую с текущей.
2. **Кнопка «Случайный сюжет» на `TitlePage.tsx`**:
   - Размещается рядом с переключателем/полем ввода своей темы в 1 строку (с типографской иконкой кубика/пера).
   - По клику:
     - Проигрывает звук броска костей/перелистывания.
     - Автоматически включает режим пользовательской темы в 1 строку и мгновенно подставляет случайную завязку из `pickRandomQuestPremise(...)` (чтобы интерфейс реагировал за `0 мс` даже без API-ключа).
     - Если подключён ключ Gemini, параллельно позволяет одним кликом сгенерировать или перерисовать цветную обложку под выбранный сюжет.

### 3.3. Генерация книжных иллюстраций (`src/services/imageGenerator.ts`, `src/services/storyGenerator.ts`, `TitlePage.tsx`, `ParagraphView.tsx`)
1. **Расширение модели данных (`src/types/game.ts`)**:
   - В `QuestPassport`:
     - `coverImageUrl?: string` — data-URI или URL сгенерированной цветной обложки текущей книги.
     - `coverPrompt?: string` — описание сцены для обложки.
   - В `StoryParagraph`:
     - `illustrationPrompt?: string` — краткое описание сцены на английском языке для генератора иллюстраций.
     - `isMajorEvent?: boolean` — `true` для боёв с боссами/опасными врагами, ключевых находок, кульминационных ловушек и финальных параграфов; `false` для обычных рядовых сцен.
     - `illustrationUrl?: string` — сгенерированная иллюстрация параграфа (кэшируется по ключу `${questId}::p-${paragraphNumber}`).
2. **Обновление `PARAGRAPH_RESPONSE_SCHEMA` и системного промпта (`src/services/storyGenerator.ts`)**:
   - В `PARAGRAPH_RESPONSE_SCHEMA` добавляются обязательные поля:
     - `illustrationPrompt`: `{ type: Type.STRING, description: 'Vivid concise English visual prompt (15-30 words) describing the scene, characters, or monster in this paragraph without any text or letters' }`
     - `isMajorEvent`: `{ type: Type.BOOLEAN, description: 'true ONLY for boss fights, major artifact discoveries, climax traps, or book ending; false for regular exploration paragraphs' }`
   - В `normalizeGeneratedParagraph` выполняется безопасная нормализация обоих полей (если модель не прислала `illustrationPrompt`, формируется осмысленный fallback-промпт по заголовку квеста и врагу/тексту параграфа).
3. **Сервис генерации изображений (`src/services/imageGenerator.ts`)**:
   - Использует `@google/genai` с инициализацией `new GoogleGenAI({ apiKey })` перед каждым запросом.
   - Каскад моделей изображений: `['gemini-3.1-flash-lite-image', 'gemini-2.5-flash-image']`.
   - **Важное правило SDK (согласно `gemini-api/references/image_video_music.md`)**: при вызове `ai.models.generateContent` для моделей изображений **НЕ** передаются `responseMimeType` и `responseSchema`; передаётся только `contents: { parts: [{ text: styledPrompt }] }` и `config: { imageConfig: { aspectRatio: "4:3" } }` (с автоматическим повтором без `imageConfig`, если резервная модель не принимает параметр). Из ответа перебираются все `response.candidates?.[0]?.content?.parts`, ищется первая часть с `part.inlineData?.data` и формируется `data:${mimeType};base64,${data}`.
   - **Два художественных стиля промптов**:
     - **Цветная обложка / цветная вклейка (`style: 'color_plate'`, используется на Титульном листе и при `isMajorEvent === true`)**:
       *«1990s post-Soviet dark fantasy gamebook cover illustration, traditional gouache and acrylic painting on textured paper, rich dramatic lighting, vintage book plate style of Dmitry Braslavsky and Fighting Fantasy 1990s editions, no text, no letters, no watermark. Scene: ...»*
     - **Чёрно-белая тушевая гравюра (`style: 'ink_engraving'`, используется для обычных параграфов при `isMajorEvent === false`)**:
       *«1990s fantasy gamebook interior illustration, black and white pen and ink crosshatching engraving on pure white background, woodcut line art in the style of Russ Nicholson and vintage 1990s tabletop RPG books, high contrast monochrome ink lines, no text, no letters, no gray gradients. Scene: ...»*
   - **Кэширование и защита `localStorage`**:
     - В `imageGenerator.ts` хранится `Map<string, string>` (кэш иллюстраций сессии по ключу сюжета/параграфа), чтобы при переключении вкладок и повторном открытии страницы картинка не генерировалась заново.
     - При сохранении `GameState` в `localStorage` (`saveAutosave`, `saveBookmarkSlot`) в `gameEngine.ts` добавляется защита `try / catch (QuotaExceededError)`: если base64-картинки превышают лимит `localStorage` браузера, сохранение автоматически записывает компактную копию состояния (оставляя `illustrationPrompt` и флаг `isMajorEvent`, но очищая тяжёлые base64-строки из старых слотов), чтобы автосохранение **никогда** не падало с ошибкой переполнения.
4. **Интеграция в горизонтальный разворот без прокрутки**:
   - На **`TitlePage.tsx`**: в левой странице (7 колонок) органично размещается горизонтальная карточка обложки выбранной книги (с винтажной гравюрной виньеткой по умолчанию, превью сгенерированной цветной обложки и кнопкой **«Нарисовать / Перерисовать обложку»**).
   - В **`ParagraphView.tsx`**: компактная книжная иллюстрация размещается в верхней части страницы или обтекается текстом (`float-right` / компактная горизонтальная вставка высотой `h-28 sm:h-36`), где:
     - Для Ч/Б гравюры (`!paragraph.isMajorEvent`) применяется `mix-blend-multiply contrast-125` на бумажном фоне `#F3ECD8`, благодаря чему белый фон рисунка растворяется в текстуре состаренной бумаги.
     - Для цветной вклейки (`paragraph.isMajorEvent === true`) применяется двойная сургучно-золотистая рамка `.book-frame-double` с подписью *«Цветная вклейка · Ключевая сцена»*.
     - Если ключ Gemini не подключён или генерация не удалась — отображается аккуратная штриховая SVG-виньетка 1990-х или слот компактно сворачивается без поломки вёрстки.

### 3.4. Процедурный звук на базе Web Audio API (`src/utils/soundEffects.ts`)
1. **Полностью автономный синтезатор (`AudioContext`)**:
   - Никаких внешних `.mp3`/`.wav` файлов и сетевых запросов.
   - Ленивая инициализация `AudioContext` при первом пользовательском клике (в соответствии с политикой автовоспроизведения браузеров) и безопасный no-op в окружении Node.js / headless-тестов без `window.AudioContext`.
2. **Звуковые пресеты**:
   - `playPageFlipSound()`: буфер белого/розового шума длительностью `~240 мс`, пропущенный через `BiquadFilterNode` (`bandpass`, плавная развёртка частоты `800 Гц → 1600 Гц → 600 Гц`) с мягкой огибающей `GainNode` (атака `35 мс`, спад `200 мс`), создающий реалистичный шорох плотной книжной страницы.
   - `playDiceRollSound()`: серия из 4–5 коротких импульсов (`0, 48, 105, 175, 250 мс`) с резонансным фильтром дерева/кости (`bandpass 420–950 Гц` + короткий тональный щелчок треугольной волны `180–260 Гц` длительностью `28 мс` с экспоненциальным затуханием).
3. **Управление состоянием звука**:
   - Ключ в `localStorage`: `kniga_igra_sound_enabled_v1` (по умолчанию `true` — `ВКЛ`).
   - Функции: `isSoundEnabled(storage?)`, `setSoundEnabled(enabled, storage?)`, `toggleSoundEnabled(storage?)`.
   - Кнопка-переключатель **`Звук: ВКЛ` / `Звук: ВЫКЛ`** размещается в верхнем колонтитуле как на `TitlePage.tsx`, так и на `BookSpread.tsx`.

---

## 4. План верификации и ворота качества

1. **Unit-тесты (`npx --yes tsx --test src/utils/gameEngine.test.ts src/services/storyGenerator.test.ts`)**:
   - Тестирование `pickRandomQuestPremise` (возвращает непустую строку из коллекции, не повторяет текущую завязку).
   - Тестирование нормализации `illustrationPrompt` и `isMajorEvent` в `normalizeGeneratedParagraph`.
   - Тестирование работы настройки звука `isSoundEnabled` / `toggleSoundEnabled` и безопасного вызова `playPageFlipSound` / `playDiceRollSound` в среде без `AudioContext`.
   - Тестирование защиты `saveAutosave` от переполнения `localStorage`.
2. **Проверка типов и production-сборка**:
   - `npm run lint` (`tsc --noEmit`) — 0 ошибок.
   - `npm run build` (`vite build`) — успешная сборка.
3. **Браузерная верификация (`playwright-cli` при `1440x900`)**:
   - Проверка отсутствия текстовых формул (`1d6 [...] + 6 = ...`) на Титульном листе, в Листе приключенца и в Листе схватки.
   - Проверка кнопки «Случайный сюжет», кнопки «Звук: ВКЛ / ВЫКЛ», отображения виньетки/обложки и сохранения горизонтальной вёрстки без вертикальной прокрутки (`scrollHeight <= innerHeight`).
