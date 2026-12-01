# Технический план реализации: Спецификация 004 — Пятиактная структура длинного квеста, боевые свитки, рост героя и гравюры на смене актов

**Основание:** `.specify/constitution.md` (v1.1.0), `.specify/004-epic-plot-and-battle-scrolls/spec.md`  
**Статус:** Готов к разработке  
**Стек:** React 19 + TypeScript + Vite + Tailwind CSS v4 + `@google/genai` (Text & Image API) + Web Audio API (`AudioContext`) + Node Built-in Test Runner (`node:test`)

---

## 1. Проверка соответствия Конституции (Constitution Check — v1.1.0)

| Принцип Конституции | Архитектурное решение в плане 004 | Статус |
| :--- | :--- | :--- |
| **I. Детерминированная игровая механика** | Расчёт текущего акта (`resolveStoryAct(visitedCount)`), срабатывание панорамных гравюр на смене акта (`evaluateParagraphIllustrationSchedule`), применение одноразовых боевых свитков в бою (`applyCombatScrollRound`) и повышение начальных характеристик с жёсткими капами `14 / 28 / 14` (`applyParagraphEffects`) реализуются как чистые, детерминированные функции в `src/utils/gameEngine.ts` без зависимости от React или Gemini API. | Соответствует |
| **I.3. Контракт с Gemini API и защита от преждевременного финала** | В `storyGenerator.ts` передаётся контекст текущего Акта (`I..V`, название, драматургическая задача и рекомендации по силе врагов), в `responseSchema` добавляются поля `initialSkillDelta`, `initialStaminaDelta`, `initialLuckDelta`, а в `normalizeGeneratedParagraph` вводится жёсткий программный предохранитель: `isVictory: true` отклоняется, если `visitedCount < 55`. | Соответствует |
| **II. Офлайн-сохранение и обратная совместимость** | Новые поля состояния (`currentAct`, эффекты свитков в бою, `initial*Delta`) обратно совместимы со старыми сохранениями в `localStorage` и JSON-закладками: если `currentAct` отсутствует в старом сохранении, он автоматически вычисляется по `history.length`. | Соответствует |
| **III. Визуальная система «Типографский артефакт 1990-х»** | Боевые свитки встроены компактной секцией непосредственно в «Лист схватки» (`CombatSheet.tsx`) без отдельной громоздкой книги заклинаний; плашки повышения начальных характеристик оформляются в стиле типографских штампов (`Начальное Мастерство увеличено: 10 → 11`); переходы в Акт IV и Акт V отмечаются цветными панорамными заставками (`isMajorEvent = true`). | Соответствует |
| **IV. Архитектура и ворота качества** | Все новые механики покрываются модульными тестами (`node:test` в `gameEngine.test.ts` и `storyGenerator.test.ts`), проходят `tsc --noEmit`, `vite build` и проверку горизонтального разворота `1440x900` без вертикальной прокрутки страницы. | Соответствует |

---

## 2. Изменения в архитектуре слоёв и структуре файлов

```text
/
├── .specify/
│   ├── constitution.md                             # Действующая Конституция (v1.1.0)
│   ├── 003-book-covers-and-engravings/             # Предыдущий этап (T038–T048)
│   └── 004-epic-plot-and-battle-scrolls/
│       ├── spec.md                                 # Спецификация 004
│       ├── plan.md                                 # Технический план 004
│       └── tasks.md                                # Пошаговый чеклист задач (T049–T058)
├── src/
│   ├── types/
│   │   └── game.ts                                 # StoryActId (1..5), StoryActInfo, BattleScrollDefinition, initial*Delta в ParagraphEffects, currentAct в GameState
│   ├── utils/
│   │   ├── gameEngine.ts                           # resolveStoryAct, обновлённый evaluateParagraphIllustrationSchedule (смена актов + isMajorEvent для Актов IV–V), каталог боевых свитков, applyCombatScrollRound, капы initialSkill(14)/initialStamina(28)/initialLuck(14) в applyParagraphEffects
│   │   ├── offlineChapters.ts                      # Добавление стартового боевого свитка / находок в резервные оттиски для офлайн-проверки
│   │   └── gameEngine.test.ts                      # Unit-тесты 5 актов, гравюр на смене акта, боевых свитков и капов характеристик
│   ├── services/
│   │   ├── storyGenerator.ts                       # Передача текущего Акта (I–V) и масштаба врагов в промпт, поля initial*Delta в responseSchema, запрет isVictory до 55 параграфа
│   │   └── storyGenerator.test.ts                  # Unit-тесты промпта 5 актов, блокировки ранней победы (< 55) и нормализации initial*Delta
│   └── components/
│       ├── CombatSheet.tsx                         # Секция «Боевые свитки из рюкзака» в Листе схватки с мгновенным применением за 1 раунд и расходованием свитка
│       ├── ParagraphView.tsx                       # Заметная типографская плашка повышения начальных характеристик («Начальное Мастерство увеличено: 10 → 11») и индикация текущего Акта
│       ├── BookSpread.tsx                          # Прокидывание обработчика применения боевого свитка onUseCombatScroll в CombatSheet
│       └── App.tsx                                 # Интеграция resolveStoryAct, принудительного isMajorEvent на старте Актов IV–V и обработчика handleUseCombatScroll
```

---

## 3. Детальное проектирование по требованиям Спецификации 004

### 3.1. Пятиактная драматургия и защита от раннего финала (`src/types/game.ts`, `src/utils/gameEngine.ts`, `src/services/storyGenerator.ts`)

1. **Модель актов (`StoryActId = 1 | 2 | 3 | 4 | 5`)**:
   - Функция `resolveStoryAct(visitedCount: number): StoryActInfo` в `src/utils/gameEngine.ts` определяет текущий акт по числу пройденных параграфов (`visitedCount = Math.max(1, state.history.length)`):
     - **Акт I — Экспозиция (`1..6`):** погружение в атмосферу мира, знакомство с окружением, первые мирные встречи и мелкие находки без смертельных боссов (`рекомендуемое Мастерство врагов: 6–7, Выносливость: 5–8`).
     - **Акт II — Завязка (`7..15`):** получение главной цели, первая серьёзная преграда, получение ключевой зацепки или первого боевого свитка (`рекомендуемое Мастерство врагов: 7–8, Выносливость: 7–10`).
     - **Акт III — Развитие действия (`16..52`):** основное путешествие, развилки, ловушки, поиск 2–3 ключевых артефактов/ключей, нарастание сложности врагов и возможностей для роста характеристик (`рекомендуемое Мастерство врагов: 8–10, Выносливость: 8–14`).
     - **Акт IV — Кульминация (`53..65`):** решающее столкновение с главным антагонистом / стражем финала, требующее собранных зацепок, боевых свитков и высоких характеристик (`рекомендуемое Мастерство босса: 10–12, Выносливость: 12–18`).
     - **Акт V — Развязка (`66+`):** эпилог и победный финал с подведением итогов пути (`isVictory: true` разрешён при выполнении главной цели).
   - Константа `MIN_PARAGRAPHS_FOR_VICTORY = 55`:
     - В системном промпте `storyGenerator.ts` модели даётся явная директива текущего Акта и запрет устанавливать `isVictory: true`, пока `visitedCount < 55`.
     - В `normalizeGeneratedParagraph` добавляется детерминированный фильтр (`visitedCount?: number`): если `visitedCount !== undefined && visitedCount < MIN_PARAGRAPHS_FOR_VICTORY`, то `isVictory` принудительно сбрасывается в `false`, а при пустом массиве `choices` автоматически генерируются переходы для продолжения приключения.

### 3.2. Панорамные гравюры при переходе в каждый новый Акт (`src/utils/gameEngine.ts`, `src/App.tsx`)

1. **Обновление `evaluateParagraphIllustrationSchedule`**:
   - Сигнатура расширяется параметрами `previousVisitedCount?: number` и `nextVisitedCount?: number` (или `previousAct?: StoryActId`, `nextAct?: StoryActId`).
   - Правила расписания:
     - **Стартовый параграф (`paragraphNumber === 1` или `isFirstParagraph === true`)**:
       - `shouldGenerate = true`;
       - `actTransition = 1`;
       - `forceMajorEvent = false`;
       - `nextStepsRemaining = rollNextIllustrationInterval(rng)` (`10..15`).
     - **Переход в новый Акт (`nextAct > previousAct`, т.е. первый параграф Акта II на шаге 7, Акта III на шаге 16, Акта IV на шаге 53, Акта V на шаге 66)**:
       - `shouldGenerate = true` (вне зависимости от текущего `currentStepsRemaining`);
       - `actTransition = nextAct`;
       - `forceMajorEvent = nextAct >= 4` (для Акта IV и Акта V автоматически включается цветная панорамная вклейка `isMajorEvent = true`, а для Актов I–III — классическая чёрно-белая тушевая гравюра);
       - `nextStepsRemaining = rollNextIllustrationInterval(rng)` (`10..15`, чтобы сбросить счётчик и исключить две гравюры подряд).
     - **Обычный переход внутри того же Акта**:
       - Если `currentStepsRemaining <= 1`, то `shouldGenerate = true`, `nextStepsRemaining = rollNextIllustrationInterval(rng)`.
       - Иначе `shouldGenerate = false`, `nextStepsRemaining = currentStepsRemaining - 1`.

### 3.3. Одноразовые боевые магические свитки (`src/types/game.ts`, `src/utils/gameEngine.ts`, `src/components/CombatSheet.tsx`, `src/services/storyGenerator.ts`)

1. **Распознавание и каталог боевых свитков (`src/utils/gameEngine.ts`)**:
   - Вводится каталог канонических боевых свитков (`BATTLE_SCROLL_CATALOG`) и функция `resolveBattleScroll(itemName: string): BattleScrollDefinition | null`, которая распознаёт как точные названия свитков из каталога, так и любой предмет со словом `«Свиток ...»` из генератора Gemini:
     - **«Свиток Огненного Копья»** (`damage: 4`): сжигает врага струёй пламени, нанося **4 ед. урона Выносливости** врага.
     - **«Свиток Молнии»** (`damage: 3`, `enemySkillDelta: -1`): поражает врага разрядом на **3 ед. урона Выносливости** и оглушает его (**−1 к Мастерству врага** до конца боя).
     - **«Свиток Ледяных Оков»** (`enemySkillDelta: -2`): сковывает движения противника инеем, снижая **Мастерство врага на 2 ед.** (но не ниже `4`) на весь текущий бой.
     - **«Свиток Щита Предков»** (`heroStaminaHeal: 3`, `enemySkillDelta: -1`): окутывает героя оберегом, восстанавливая **+3 Выносливости героя** (до `max`) и ослабляя натиск врага (**−1 к Мастерству врага**).
     - Любой иной предмет со словом `«Свиток...»`, сгенерированный ИИ, автоматически получает профиль боевого свитка (`damage: 3` ед. урона Выносливости врага), чтобы каждый найденный в книге свиток гарантированно работал в бою.
   - Функция `getCombatScrollsFromInventory(items: readonly string[]): BattleScrollDefinition[]` возвращает список доступных боевых свитков из рюкзака героя.
2. **Применение свитка в бою (`applyCombatScrollRound(state: GameState, scrollName: string): GameState`)**:
   - Доступно только при активном бое (`state.activeCombat && !state.activeCombat.isFinished`) и наличии свитка `scrollName` в `state.inventory.items`.
   - Тратит **1 раунд боя** (`roundNumber + 1`) вместо обычного броска атаки.
   - **Удаляет 1 экземпляр использованного свитка** из `state.inventory.items`.
   - Срабатывает **гарантированно** (без броска `2d6`, без промаха и без активации `canTestLuck`):
     - уменьшает `enemy.stamina` на величину урона свитка (`3–4` ед.);
     - уменьшает `enemy.skill` на величину ослабления (`1–2` ед., минимум до `4`);
     - восстанавливает `hero.stamina.current` (до `hero.stamina.max`), если у свитка есть лечащий эффект;
     - записывает подробную строку в `combat.log` и проверяет условие победы над врагом (`enemy.stamina <= 0`).
3. **Компактная секция в «Листе схватки» (`src/components/CombatSheet.tsx`)**:
   - Если у героя в рюкзаке есть хотя бы один боевой свиток (или блок отображается с пометкой о доступных свитках), в `CombatSheet.tsx` рендерится компактная секция **«Боевые свитки в рюкзаке (1 раунд, без промаха)»** с кнопками применения каждого свитка и кратким описанием эффекта (`−4 Вын. врага`, `−2 Маст. врага`, `+3 Вын. героя` и т.д.).

### 3.4. Сбалансированный рост начальных характеристик героя (`src/types/game.ts`, `src/utils/gameEngine.ts`, `src/components/ParagraphView.tsx`, `src/services/storyGenerator.ts`)

1. **Жёсткие капы и расширение `ParagraphEffects`**:
   - В `src/utils/gameEngine.ts` задаются константы верхних пределов развития героя:
     - `MAX_HERO_INITIAL_SKILL = 14` (стартовый максимум `12`);
     - `MAX_HERO_INITIAL_STAMINA = 28` (стартовый максимум `24`);
     - `MAX_HERO_INITIAL_LUCK = 14` (стартовый максимум `12`).
   - В интерфейс `ParagraphEffects` (`src/types/game.ts`) добавляются опциональные поля:
     - `readonly initialSkillDelta?: number;` (`+1` или `+2`)
     - `readonly initialStaminaDelta?: number;` (`+1` или `+2`)
     - `readonly initialLuckDelta?: number;` (`+1` или `+2`)
   - В `applyParagraphEffects(state, effects)`:
     - Если задан положительный `initialSkillDelta` (`1..2`), `hero.skill.max` увеличивается с ограничением `Math.min(MAX_HERO_INITIAL_SKILL, hero.skill.max + delta)`, а `hero.skill.current` увеличивается на фактический прирост `actualDelta` (плюс обычный `skillDelta`, если есть) с потолком нового `max`.
     - Аналогично для `initialStaminaDelta` (потолок `MAX_HERO_INITIAL_STAMINA = 28`) и `initialLuckDelta` (потолок `MAX_HERO_INITIAL_LUCK = 14`).
2. **Отображение в `ParagraphView.tsx` и `storyGenerator.ts`**:
   - В `ParagraphView.tsx` при наличии `initialSkillDelta`, `initialStaminaDelta` или `initialLuckDelta` выводится заметная типографская плашка-штемпель (например: **`Начальное Мастерство увеличено: 10 → 11 (+1)`**).
   - В `storyGenerator.ts` в JSON-схему `stateChanges` добавляются `initialSkillDelta`, `initialStaminaDelta`, `initialLuckDelta` (диапазон `0..2`), а в системный промпт — правило редкого награждения героя ростом начальных характеристик и находкой боевых свитков, а также пропорционального роста силы врагов в Актах III–IV (`Мастерство` врагов от `6–7` в Акте I до `10–12` у финального босса в Акте IV).

---

## 4. План верификации и ворота качества

1. **Unit-тесты (`npx --yes tsx --test src/utils/gameEngine.test.ts src/services/storyGenerator.test.ts`)**:
   - Проверка `resolveStoryAct(visitedCount)` для границ всех 5 актов (`1..6`, `7..15`, `16..52`, `53..65`, `66+`).
   - Проверка `evaluateParagraphIllustrationSchedule` на обязательную генерацию гравюры на `§ 1`, на первом параграфе каждого нового Акта (со сбросом счётчика `10..15` и установкой `forceMajorEvent = true` для Актов IV–V).
   - Проверка `applyCombatScrollRound`: трата 1 раунда боя, удаление свитка из инвентаря, гарантированный урон/ослабление врага или исцеление героя без активации `canTestLuck`.
   - Проверка `applyParagraphEffects` с `initialSkillDelta`, `initialStaminaDelta`, `initialLuckDelta` и жёсткими капами `14 / 28 / 14`.
   - Проверка `normalizeGeneratedParagraph`: запрет `isVictory: true` при `visitedCount < 55` и разрешение при `visitedCount >= 55`.
2. **Проверка типов и production-сборка**:
   - `npm run lint` (`tsc --noEmit`) — 0 ошибок.
   - `npm run build` (`vite build`) — чистая сборка.
3. **Браузерная верификация (`playwright-cli` при `1440x900`)**:
   - Проверка отображения текущего Акта, секции боевых свитков в «Листе схватки» и отсутствия вертикальной прокрутки страницы.
