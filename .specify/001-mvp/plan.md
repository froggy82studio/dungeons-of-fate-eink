# Технический план реализации: MVP «Книга-Игра»

**Основание:** `.specify/constitution.md` (v1.0.0), `.specify/001-mvp/spec.md`  
**Статус:** Готов к разработке  
**Стек:** React 19 + TypeScript + Vite + Tailwind CSS v4 + `@google/genai` + Node Built-in Test Runner (`node:test`)

---

## 1. Проверка соответствия Конституции (Constitution Check)

| Принцип Конституции | Архитектурное решение в плане | Статус |
| :--- | :--- | :--- |
| **I. Детерминированная игровая механика** | Все броски `1d6`/`2d6`, генерация характеристик, проверки Удачи/Мастерства, раунды боя, расход провизии и мутации инвентаря изолированы в чистых функциях `src/utils/gameEngine.ts` с инъекцией генератора случайных чисел (`rng`) для детерминированных unit-тестов. | Выполнено |
| **I.3. Структурированный контракт с Gemini API** | Чистое клиентское SPA без серверного прокси: `new GoogleGenAI({ apiKey })` создаётся непосредственно перед каждым вызовом `ai.models.generateContent` в `src/services/storyGenerator.ts` (используя `process.env.API_KEY`, подставляемый после выбора ключа через `window.aistudio.openSelectKey()`, с fallback на ключ из `localStorage` или `process.env.GEMINI_API_KEY`) со строгой JSON-схемой (`responseMimeType: "application/json"`, `responseSchema` на базе `Type`). | Выполнено |
| **II. Офлайн-сохранение и отказоустойчивость** | Автосохранение в `localStorage` после каждого действия + 3 именованных слота закладок + экспорт/импорт `.json`. При сбое генерации состояние не мутируется, отображается типографский блок ошибки с кнопкой «Перепечатать страницу». | Выполнено |
| **III. Визуальная система «Постсоветская типография 1990-х»** | Газетно-книжная палитра (`#F3ECD8`, `#EAE0C8`, `#231F20`, `#8B261D`, `#2E4A3E`, `#5C5346`), шрифты `PT Serif` / `Lora` (текст), `Oswald` (заголовки, номера `— § N —`, таблицы), `JetBrains Mono` (формулы кубиков), буквица первого абзаца, двойные типографские рамки, орнаменты `* * *`. | Выполнено |
| **IV. Архитектура и ворота качества** | Чёткое разделение на 3 слоя (`src/types/game.ts` + `src/utils/gameEngine.ts`, `src/services/storyGenerator.ts` + `src/services/apiKeyManager.ts`, `src/components/*` + `src/App.tsx`), покрытие `gameEngine.ts` unit-тестами `node:test`, проверка `tsc --noEmit` и `vite build`. | Выполнено |

---

## 2. Архитектура слоёв и структура файлов

```text
/
├── index.html                        # Подключение шрифтов PT Serif, Oswald, JetBrains Mono (кириллица)
├── src/
│   ├── index.css                     # Токены палитры 1990-х, типографика, буквица (.book-dropcap), двойные рамки, CSS-шум бумаги
│   ├── main.tsx                      # Точка входа React
│   ├── App.tsx                       # Корневой оркестратор экранов (Титульный лист / Разворот книги / Финал)
│   ├── types/
│   │   └── game.ts                   # Строгие интерфейсы состояния игры, героя, боя, параграфов, ссылок, слотов и глобальная декларация window.aistudio
│   ├── utils/
│   │   ├── gameEngine.ts             # Чистые детерминированные функции механики, кубиков, боя, инвентаря и localStorage
│   │   └── gameEngine.test.ts        # Unit-тесты (node:test) для всех правил игрового движка
│   ├── services/
│   │   ├── apiKeyManager.ts          # Клиентский менеджер ключа: window.aistudio.hasSelectedApiKey() / openSelectKey() + fallback на localStorage
│   │   └── storyGenerator.ts         # Инициализация new GoogleGenAI({ apiKey }) перед каждым запросом, промпт-инжиниринг и JSON Schema
│   └── components/
│       ├── TitlePage.tsx             # Титульный лист: плашка «Печать разрешена / Подключить ключ Gemini», выбор завязки, бросок костей судьбы
│       ├── BookSpread.tsx            # Двухполосный книжный разворот с переплётом и адаптивной шторкой на мобильных
│       ├── ParagraphView.tsx         # Полоса чтения: номер «— § N —», буквица, художественный текст, эффекты, гиперссылки
│       ├── CombatSheet.tsx           # «Лист схватки»: таблица параметров врага, кнопка раунда, «Испытать Удачу в бою», лог раундов
│       ├── AdventurerSheet.tsx       # «Лист приключенца»: таблицы Мастерства/Выносливости/Удачи, провизия, золото, рюкзак, лог 2d6
│       ├── DiceRoller.tsx            # Визуализация броска кубиков 2d6 в типографском стиле с формулой и итогом
│       └── BookmarksModal.tsx        # Управление сохранениями: 3 слота закладок, экспорт и импорт .json
```

---

## 3. Модель данных (`src/types/game.ts`)

### 3.1. Характеристики и инвентарь («Лист приключенца»)
- **`HeroStats`**:
  - `skill: { current: number; max: number }` — Мастерство (`1d6 + 6`, диапазон `7–12`).
  - `stamina: { current: number; max: number }` — Выносливость (`2d6 + 12`, диапазон `14–24`).
  - `luck: { current: number; max: number }` — Удача (`1d6 + 6`, диапазон `7–12`).
  - `gold: number` — Золотые монеты (стартовое значение `10`).
  - `provisions: number` — Запас провизии (стартовое значение `3`, каждая восстанавливает `+4` Выносливости вне боя).
- **`InventoryItem`**:
  - `id: string`, `name: string`, `description?: string`, `isQuestItem?: boolean`.
  - Стартовый набор: *Меч*, *Кожаный доспех*, *Рюкзак*, *Фляга с водой*.

### 3.2. Параграф, враги и гиперссылки
- **`ChoiceType`**: `'normal' | 'item_required' | 'luck_check' | 'skill_check' | 'combat'`.
- **`ParagraphChoice`**:
  - `id: string`
  - `text: string` — книжная формулировка выбора (например: *«Если решите отпереть окованную дверь — перейдите к § 14»*).
  - `targetParagraph: number` — целевой номер параграфа (при успешном действии или обычном переходе).
  - `failureTargetParagraph?: number` — целевой номер параграфа при провале проверки Удачи или Мастерства.
  - `type: ChoiceType`
  - `requiredItem?: string` — название предмета для `item_required`.
- **`Enemy`**:
  - `id: string`, `name: string`, `skill: number`, `stamina: number`, `maxStamina: number`, `description?: string`.
- **`ParagraphEffects`**:
  - `staminaDelta?: number`
  - `skillDelta?: number`
  - `luckDelta?: number`
  - `goldDelta?: number`
  - `provisionsDelta?: number`
  - `itemsAdded?: string[]`
  - `itemsRemoved?: string[]`
- **`StoryParagraph`**:
  - `number: number`
  - `title?: string`
  - `content: string[]` — массив абзацев художественного текста.
  - `effects?: ParagraphEffects`
  - `enemy?: Enemy`
  - `victoryTargetParagraph?: number` — параграф перехода после победы в бою.
  - `choices: ParagraphChoice[]`
  - `isEnding?: 'victory' | 'defeat' | null`

### 3.3. Состояние боя и общей сессии
- **`CombatRoundResult`**:
  - `round: number`
  - `heroRoll: [number, number]`, `heroAttackStrength: number` (`2d6 + Мастерство героя`)
  - `enemyRoll: [number, number]`, `enemyAttackStrength: number` (`2d6 + Мастерство врага`)
  - `outcome: 'hero_hit' | 'enemy_hit' | 'draw'`
  - `heroDamageTaken: number`, `enemyDamageTaken: number`
  - `luckTested?: boolean`, `luckSuccess?: boolean`
  - `summary: string`
- **`CombatState`**:
  - `enemy: Enemy`
  - `round: number`
  - `history: CombatRoundResult[]`
  - `canTestLuckThisRound: boolean`
  - `status: 'ongoing' | 'victory' | 'defeat'`
  - `victoryTargetParagraph: number`
- **`GameState`**:
  - `phase: 'title' | 'reading' | 'combat' | 'gameover'`
  - `questPassport: { id: string; title: string; premise: string }`
  - `hero: HeroStats`
  - `inventory: InventoryItem[]`
  - `currentParagraph: StoryParagraph | null`
  - `history: Array<{ number: number; summary: string; choiceMade: string }>` (хранит историю переходов, в Gemini отправляются последние 5)
  - `combat: CombatState | null`
  - `diceLog: DiceLogEntry[]`
  - `lastCheckResult: { type: 'luck' | 'skill' | 'combat'; success: boolean; rollTotal: number; targetValue: number; details: string } | null`
  - `updatedAt: string`

---

## 4. Детерминированный игровой движок (`src/utils/gameEngine.ts`)

Все функции принимают опциональный `rng: () => number = Math.random`, что гарантирует 100% воспроизводимость в unit-тестах:

1. **`rollDie(rng)` / `roll2d6(rng)`**:
   - Возвращает честные значения кубиков `1..6` и кортеж `[d1, d2]` с суммой `2..12`.
2. **`rollInitialHeroStats(rng)`**:
   - `Мастерство = rollDie(rng) + 6` (`7..12`).
   - `Выносливость = roll2d6(rng).total + 12` (`14..24`).
   - `Удача = rollDie(rng) + 6` (`7..12`).
   - Создаёт стартовый инвентарь (*Меч*, *Кожаный доспех*, *Рюкзак*, *Фляга*), `gold = 10`, `provisions = 3`.
3. **`testLuck(hero, rng)`**:
   - Бросает `2d6`. Успех, если `total <= hero.luck.current`.
   - **Независимо от исхода** уменьшает `hero.luck.current` на `1` (до минимума `0`).
4. **`testSkill(hero, rng)`**:
   - Бросает `2d6`. Успех, если `total <= hero.skill.current` (Мастерство при проверке не снижается).
5. **`resolveCombatRound(hero, combatState, rng)`**:
   - Бросок героя `2d6 + hero.skill.current`, бросок врага `2d6 + enemy.skill`.
   - Если `heroAttackStrength > enemyAttackStrength`: враг теряет `2` Выносливости (`outcome: 'hero_hit'`).
   - Если `enemyAttackStrength > heroAttackStrength`: герой теряет `2` Выносливости (`outcome: 'enemy_hit'`).
   - Если равны: оба парировали удар, урон `0` (`outcome: 'draw'`).
   - Устанавливает `canTestLuckThisRound = outcome !== 'draw' && hero.luck.current > 0`.
6. **`applyLuckInCombat(hero, combatState, rng)`**:
   - Вызывает `testLuck(hero, rng)` для последнего раунда боя (`canTestLuckThisRound === true`):
   - Если последний раунд был `'hero_hit'`:
     - При удаче: враг получает дополнительно `+2` урона (итого `4` урона за раунд).
     - При неудаче: враг получает `-1` урона обратно (итого `1` урон за раунд).
   - Если последний раунд был `'enemy_hit'`:
     - При удаче: герой восстанавливает `+1` Выносливости (итого `1` урон вместо `2`).
     - При неудаче: герой получает дополнительно `+1` урона (итого `3` урона).
   - Сбрасывает `canTestLuckThisRound = false` и обновляет статус боя (`'ongoing' | 'victory' | 'defeat'`).
7. **`consumeProvision(state)`**:
   - Доступно только вне боя (`state.phase === 'reading'`), если `hero.provisions > 0` и `hero.stamina.current < hero.stamina.max`.
   - Списывает `1` провизию и прибавляет `min(4, max - current)` к Выносливости.
8. **`applyParagraphEffects(state, effects)`**:
   - Применяет изменения статов (с ограничением `0..max`), золота, провизии и добавление/удаление предметов (без дубликатов).
9. **`canSelectChoice(state, choice)`**:
   - Проверяет доступность ссылки. Для `type === 'item_required'` ищет предмет в `state.inventory` (регистронезависимое сопоставление).
10. **Хранилище и закладки (`localStorage`)**:
    - Ключи: `kniga_igra_autosave_v1` и `kniga_igra_bookmarks_v1` (массив до 3 слотов).
    - Функции: `saveAutosave`, `loadAutosave`, `saveBookmarkSlot(slotIndex, title, state)`, `loadBookmarkSlot(slotIndex)`, `exportSaveToJson(state)`, `parseImportedSaveJson(rawJson)` со строгой валидацией структуры.

---

## 5. Нарративный движок и клиентская интеграция с Gemini API (`src/services/apiKeyManager.ts` + `src/services/storyGenerator.ts`)

### 5.1. Чистое клиентское SPA и менеджер ключа (`src/services/apiKeyManager.ts`)
Для публикации по ссылке из Google AI Studio без использования личного ключа автора приложение работает как **чистое клиентское SPA** (без `server.ts`):
- **Интеграция с платформой AI Studio**:
  - Проверка наличия выбранного пользователем ключа через `await window.aistudio.hasSelectedApiKey()`.
  - Открытие стандартного диалога выбора ключа пользователя через `await window.aistudio.openSelectKey()`. После вызова `openSelectKey()` платформа автоматически инжектирует выбранный ключ в `process.env.API_KEY`.
- **Fallback вне AI Studio (`localStorage`)**:
  - Если `window.aistudio` недоступен (приложение открыто на внешнем хостинге или локально вне контейнера AI Studio), менеджер ключа проверяет и сохраняет пользовательский ключ в `localStorage` под ключом `kniga_igra_custom_api_key_v1`, предоставляя компактное типографское поле ввода ключа.
- **Разрешение актуального ключа (`resolveActiveApiKey()`)**:
  - Возвращает `process.env.API_KEY || getStoredCustomApiKey() || process.env.GEMINI_API_KEY`.
- **Типографская плашка на Титульном листе (`TitlePage.tsx`)**:
  - В верхней части титульного листа отображается стилизованный типографский штамп-разрешение:
    - Если ключ ещё не выбран: штамп **«Требуется допуск к печати / Подключить ключ Gemini»** с кнопкой вызова `window.aistudio.openSelectKey()` (или полем ручного ввода при отсутствии `window.aistudio`).
    - Если ключ подключён: штемпельно-зелёный штамп (`#2E4A3E`) **«Печать разрешена · Ключ Gemini подключён»** с возможностью сменить ключ.
- **Динамическая инициализация `GoogleGenAI` перед каждым запросом**:
  - В `src/services/storyGenerator.ts` экземпляр `new GoogleGenAI({ apiKey: process.env.API_KEY || resolveActiveApiKey() })` создаётся **непосредственно внутри функции генерации перед каждым вызовом `ai.models.generateContent`**, чтобы гарантированно подхватывался актуальный ключ, только что выбранный пользователем через `window.aistudio.openSelectKey()`.
  - При получении ошибки `Requested entity was not found` или `API_KEY_INVALID` состояние выбора ключа сбрасывается и пользователю предлагается повторно выбрать ключ через `window.aistudio.openSelectKey()`.
  - Модель по умолчанию: `gemini-4-hydrogen` (быстрая генерация структурированного художественного текста на русском языке).

### 5.2. Входной контекст запроса (`StoryGenerationRequest`)
Модель получает компактный детерминированный срез состояния:
1. **Паспорт приключения (`questPassport`)**: название и завязка выбранного мира (3 классических пресета: *«Тайна Чёрной Крепости»*, *«Лабиринт Забытого Чародея»*, *«Проклятие Болотного Тракта»* + возможность задать собственную тему в 1 строку).
2. **Целевой номер параграфа (`targetParagraph`)** и текст выбранной гиперссылки.
3. **Сводка последних 5 параграфов** (чтобы сюжет развивался связно и не зацикливался).
4. **Текущие характеристики и инвентарь героя** (чтобы модель предлагала релевантные проверки предметов из рюкзака или давала новые находки).
5. **Результат последнего броска или боя (`lastActionOutcome`)** — например: *«Проверка Удачи УСПЕШНА (выпало 6 при Удаче 9)»* или *«Враг Страж Катакомб повержен в бою»*.

### 5.3. Строгая JSON-схема ответа (`responseSchema`)
```ts
const PARAGRAPH_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    number: { type: Type.INTEGER },
    title: { type: Type.STRING },
    content: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "2-4 абзаца художественного текста в стиле книг-игр 1990-х годов во втором лице («Вы входите...»).",
    },
    effects: {
      type: Type.OBJECT,
      properties: {
        staminaDelta: { type: Type.INTEGER },
        luckDelta: { type: Type.INTEGER },
        goldDelta: { type: Type.INTEGER },
        provisionsDelta: { type: Type.INTEGER },
        itemsAdded: { type: Type.ARRAY, items: { type: Type.STRING } },
        itemsRemoved: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
    },
    enemy: {
      type: Type.OBJECT,
      nullable: true,
      properties: {
        name: { type: Type.STRING },
        skill: { type: Type.INTEGER, description: "Мастерство противника от 5 до 11" },
        stamina: { type: Type.INTEGER, description: "Выносливость противника от 6 до 16" },
        description: { type: Type.STRING },
      },
    },
    victoryTargetParagraph: { type: Type.INTEGER, nullable: true },
    isEnding: { type: Type.STRING, nullable: true },
    choices: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          text: { type: Type.STRING },
          targetParagraph: { type: Type.INTEGER },
          failureTargetParagraph: { type: Type.INTEGER, nullable: true },
          type: {
            type: Type.STRING,
            description: "Один из: normal, item_required, luck_check, skill_check, combat",
          },
          requiredItem: { type: Type.STRING, nullable: true },
        },
        required: ["id", "text", "targetParagraph", "type"],
      },
    },
  },
  required: ["number", "content", "choices"],
};
```

### 5.4. Нормализация и защита от ошибок ИИ
- Пост-валидатор в `storyGenerator.ts` проверяет ответ модели:
  - Гарантирует совпадение `paragraph.number === requestedTargetParagraph`.
  - Ограничивает характеристики врага безопасными рамками (`skill: 5..11`, `stamina: 4..18`), чтобы бои оставались честными и проходимыми.
  - Проверяет, что при наличии `enemy` либо среди ссылок есть `type: 'combat'`, либо автоматически формирует ссылку перехода к бою и `victoryTargetParagraph`.
  - При сетевой ошибке или сбое API сохраняет текущий параграф неприкосновенным и возвращает структурированную ошибку для отображения кнопки **«Перепечатать страницу»** (повторный запрос с теми же параметрами).

---

## 6. Визуальная система «Постсоветская типография 1990-х»

### 6.1. Цветовая палитра (CSS Custom Properties в `src/index.css`)
- `--paper-bg: #F3ECD8` — основной фон книжной страницы.
- `--sheet-bg: #EAE0C8` — фон «Листа приключенца» и карточек таблиц.
- `--ink-primary: #231F20` — основной цвет типографской краски.
- `--accent-wax: #8B261D` — сургучно-красный (рамки боя, опасные выборы, буквица, печати).
- `--accent-stamp: #2E4A3E` — штемпельно-зелёный (успех проверки Удачи, найденные предметы, кнопка провизии).
- `--ink-muted: #5C5346` — выцветший графит (колонтитулы, сноски, заблокированные ссылки).

### 6.2. Типографика и книжная вёрстка
- **Шрифты Google Fonts (`index.html`)**:
  - `PT Serif` (400, 400i, 700) — основной текст параграфов и сносок.
  - `Oswald` (500, 600, 700) — титульные заголовки, номера параграфов `— § 147 —`, шапки таблиц «Листа приключенца».
  - `JetBrains Mono` (400, 600) — формулы бросков (`2d6 = 4 + 5 = 9`), значения характеристик и счётчики.
- **Книжные декоративные элементы**:
  - Двойная типографская рамка (`border-double border-4 border-[#231F20]/80`) вокруг титульного листа и «Листа схватки».
  - Буквица (`.book-dropcap`) первого абзаца каждого параграфа (`float: left`, `font-size: 3.25rem`, `line-height: 0.85`, цвет `#8B261D`).
  - Разделители секций `* * *` и штриховые SVG-виньетки (скрещённые мечи, шестигранные кости, ключ, свиток).
  - Тонкий CSS-шум бумажного зерна поверх `#F3ECD8` без внешних растровых текстур.

---

## 7. План верификации и ворота качества

1. **Unit-тесты (`npx --yes tsx --test src/utils/gameEngine.test.ts`)**:
   - Проверка диапазонов генерации героя (`Мастерство 7..12`, `Выносливость 14..24`, `Удача 7..12`).
   - Проверка формулы `testLuck` (успех при `2d6 <= Удача` и обязательное списание `-1` Удачи).
   - Проверка раунда боя (`hero_hit`, `enemy_hit`, `draw`) и применения Удачи в бою (усиление удара до `4`, ослабление до `1`, снижение урона врага до `1`, штраф при неудаче до `3`).
   - Проверка расхода провизии (`+4` Выносливости с потолком `maxStamina`, запрет во время боя).
   - Проверка фильтрации условных ссылок `item_required` по наличию предмета в рюкзаке.
   - Проверка сериализации/десериализации закладок и импорта `.json`.
2. **Статический анализ и сборка**:
   - `npm run lint` (`tsc --noEmit`) — 0 ошибок типизации.
   - `npm run build` (`vite build`) — чистая production-сборка.
3. **Браузерная проверка сценариев (`playwright-cli`)**:
   - Сценарий 1: Выбор завязки на титульном листе → бросок костей судьбы → открытие `§ 1`.
   - Сценарий 2: Переход по гиперссылкам, проверка блокировки ссылки без нужного предмета, выполнение проверки Удачи с анимацией `2d6`.
   - Сценарий 3: Проведение пошагового боя в «Листе схватки» с проверкой Удачи и переходом к победному параграфу.
   - Сценарий 4: Использование провизии (`+4` Выносливости), сохранение в слот закладки, перезагрузка страницы и проверка восстановления состояния из `localStorage`.
