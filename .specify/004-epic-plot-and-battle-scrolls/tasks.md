# Чеклист задач: Спецификация 004 — Пятиактная структура длинного квеста, боевые свитки, рост героя и гравюры на смене актов

**Спецификация:** `.specify/004-epic-plot-and-battle-scrolls/spec.md`  
**Технический план:** `.specify/004-epic-plot-and-battle-scrolls/plan.md`  
**Конституция:** `.specify/constitution.md` (v1.1.0)

---

## Фаза 1. Детерминированное ядро: 5 актов, гравюры на смене актов, боевые свитки и рост характеристик (Требования 1, 2, 3, 4)

- [x] **T049** Расширить типы в `src/types/game.ts`:
  - добавить `StoryActId` (`1 | 2 | 3 | 4 | 5`), `StoryActInfo` (номер, римская цифра, название акта, диапазон параграфов, рекомендации по врагам) и опциональное поле `currentAct?: StoryActId` в `GameState`;
  - добавить интерфейс `BattleScrollDefinition` (название, описание эффекта, фиксированный урон `3–4`, снижение Мастерства врага `1–2`, исцеление Выносливости героя `3`);
  - добавить в `ParagraphEffects` опциональные поля повышения начальных (максимальных) характеристик: `initialSkillDelta?: number`, `initialStaminaDelta?: number`, `initialLuckDelta?: number`.
- [x] **T050** Реализовать 5-актную структуру и обновлённое расписание гравюр в `src/utils/gameEngine.ts`:
  - добавить `MIN_PARAGRAPHS_FOR_VICTORY = 55` и чистую функцию `resolveStoryAct(visitedCount: number): StoryActInfo` (Акт I: `1–6`, Акт II: `7–15`, Акт III: `16–52`, Акт IV: `53–65`, Акт V: `66+`);
  - обновить `evaluateParagraphIllustrationSchedule`: обязательная генерация на `§ 1` и на первом параграфе каждого нового Акта (вне зависимости от текущего `stepsUntilNextIllustration`), сброс счётчика на новый случайный интервал `10..15` при смене Акта и флаг `forceMajorEvent: true` при переходе в Акт IV (Кульминация) и Акт V (Развязка).
- [x] **T051** Реализовать механику одноразовых боевых свитков и роста начальных характеристик в `src/utils/gameEngine.ts`:
  - добавить каталог `BATTLE_SCROLL_CATALOG` (*«Свиток Огненного Копья»*, *«Свиток Ледяных Оков»*, *«Свиток Щита Предков»*, *«Свиток Молнии»*), функции `resolveBattleScroll(itemName)` и `getCombatScrollsFromInventory(items)`;
  - реализовать чистую функцию `applyCombatScrollRound(state, scrollName)`: тратит 1 раунд боя, расходует (удаляет) свиток из рюкзака, гарантированно применяет урон (`3–4` ед. Выносливости врага) / ослабление Мастерства врага (`1–2` ед.) / исцеление героя (`+3` Выносливости) без проверки Удачи и фиксирует запись в журнале боя;
  - обновить `applyParagraphEffects` с поддержкой `initialSkillDelta`, `initialStaminaDelta`, `initialLuckDelta` (повышение `max` и `current` на `+1..+2` с жёсткими капами `initialSkill <= 14`, `initialStamina <= 28`, `initialLuck <= 14`).

---

## Фаза 2. Нарративный генератор Gemini API: драматургия 5 актов, прогрессия врагов и защита от ранней победы (Требования 1, 3, 4)

- [x] **T052** Обновить `src/services/storyGenerator.ts`:
  - передавать в системный и пользовательский промпт текущий Акт (`I–V`), его драматургическую задачу, инструкции по выдаче одноразовых боевых свитков и редких повышений начальных характеристик (`initialSkillDelta`, `initialStaminaDelta`, `initialLuckDelta` на `+1` или `+2`), а также плавное масштабирование силы врагов (от `Мастерство 6–7` в Акте I до `Мастерство 10–12` у финального босса в Акте IV);
  - добавить `initialSkillDelta`, `initialStaminaDelta`, `initialLuckDelta` в `PARAGRAPH_RESPONSE_SCHEMA` и `normalizeGeneratedParagraph`;
  - ввести строгий запрет преждевременной победы (`isVictory: true`) до наступления Акта IV–V (минимум `55` пройденных параграфов) как в системном промпте, так и на уровне программной валидации в `normalizeGeneratedParagraph`.

---

## Фаза 3. Книжный интерфейс: боевые свитки в «Листе схватки», плашки роста героя и смена актов (Требования 1, 2, 3, 4)

- [x] **T053** Обновить `src/components/CombatSheet.tsx`:
  - добавить компактную секцию **«Боевые свитки»** прямо в «Лист схватки» с отображением найденных свитков из рюкзака героя, описанием их гарантированного эффекта и кнопкой применения (тратит 1 раунд боя и расходует свиток).
- [x] **T054** Обновить `src/components/ParagraphView.tsx`, `src/components/BookSpread.tsx` и `src/App.tsx`:
  - отображать в `ParagraphView.tsx` заметную типографскую плашку при повышении начальных характеристик героя (например: `Начальное Мастерство увеличено: 10 → 11`);
  - подключить в `App.tsx` обновлённое расписание `evaluateParagraphIllustrationSchedule` (с обязательной генерацией гравюры на смене Акта и автоматическим `isMajorEvent = true` для Актов IV–V) и обработчик `handleUseCombatScroll` для `CombatSheet.tsx`.

---

## Фаза 4. Тестирование и ворота качества (Принцип IV Конституции)

- [x] **T055** Добавить unit-тесты в `src/utils/gameEngine.test.ts` и `src/services/storyGenerator.test.ts`:
  - проверка `resolveStoryAct` для всех 5 актов (`1–6`, `7–15`, `16–52`, `53–65`, `66+`);
  - проверка `evaluateParagraphIllustrationSchedule` при переходах между актами (сброс интервала `10..15`, `forceMajorEvent = true` на Актах IV и V);
  - проверка `applyCombatScrollRound` (расход свитка, трата 1 раунда, гарантированный эффект без промаха и без усиления Удачей);
  - проверка `applyParagraphEffects` на рост начальных характеристик и соблюдение жёстких капов (`14 / 28 / 14`);
  - проверка запрета `isVictory: true` до 55 пройденных параграфов в `storyGenerator.test.ts`.
- [x] **T056** Запустить и убедиться в прохождении всех unit-тестов: `npx --yes tsx --test src/utils/gameEngine.test.ts src/services/storyGenerator.test.ts`.
- [x] **T057** Выполнить проверку типов `npm run lint` (`tsc --noEmit`) и сборку `npm run build` (`vite build`) без ошибок.
- [x] **T058** Проверить интерфейс в реальном браузере (`playwright-cli` при `1440x900`) без вертикальной прокрутки страницы.
