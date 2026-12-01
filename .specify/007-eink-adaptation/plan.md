# Технический план реализации: Спецификация 007 — E-Ink Edition для ONYX BOOX Darwin X (3 физические кнопки, без звука)

**Основание:** `.specify/constitution.md`, `.specify/007-eink-adaptation/spec.md`  
**Статус:** Готов к разработке  
**Целевое устройство:** ONYX BOOX Darwin X (экран 6" E-Ink Carta, портретное разрешение 1072×1448 / логический CSS viewport ~536×724, 16 градаций серого, Android 11, 3 физические кнопки корпуса)  
**Стек:** React 19 + TypeScript + Vite + Tailwind CSS v4 + `@google/genai` + Node Built-in Test Runner (`node:test`)

---

## 1. Проверка соответствия Конституции и адаптация под E-Ink Edition

| Принцип проекта | Архитектурное решение в плане 007 | Статус |
| :--- | :--- | :--- |
| **I. Детерминированная игровая механика** | Все математические правила книги-игры (`1d6+6`, `2d6+12`, боёвка, боевые свитки, проверки Удачи и Мастерства, `pickNextBuiltinEngraving`) остаются неизменными и детерминированными в `src/utils/gameEngine.ts`. | Соответствует |
| **II. Офлайн-сохранение и защита прогресса** | Автосохранение в `localStorage`, экспорт/импорт `.json`, 3 слота закладок и защита от выгрузки фоновой вкладки Android 11 (`visibilitychange` / `pagehide`) полностью сохраняются. | Соответствует |
| **III. Визуальная система и отказ от аудио для E-Ink** | Аудио-подсистема (`src/utils/soundEffects.ts`) полностью удаляется по требованию E-Ink Edition. Цветовая палитра переводится в высококонтрастный 1-битный чёрно-белый режим (`#FFFFFF` фон, `#000000` текст и рамки, `bg-black text-white` для активных элементов, `0ms` отрисовка без CSS-шума, градиентов, теней и анимаций для предотвращения E-Ink ghosting). | Соответствует |
| **IV. Архитектура и ворота качества** | Контроллер физических кнопок `src/utils/einkHardwareKeys.ts` проектируется с чистыми тестируемыми функциями расчёта шага прокрутки (`80%` высоты экрана) и выбора первого доступного перехода (`choices[0]`), покрывается unit-тестами `node:test`, проходит `tsc --noEmit` и `vite build`. | Соответствует |

---

## 2. Изменения в архитектуре слоёв и структуре файлов

```text
/
├── .specify/
│   ├── constitution.md                             # Конституция проекта
│   └── 007-eink-adaptation/
│       ├── spec.md                                 # Спецификация 007 (ONYX BOOX Darwin X E-Ink Edition)
│       ├── plan.md                                 # Технический план 007
│       └── tasks.md                                # Чеклист задач (T077–T085)
├── index.html                                      # theme-color="#FFFFFF", чисто-белый body bg-[#FFFFFF] text-[#000000]
├── src/
│   ├── index.css                                   # Высококонтрастная E-Ink тема (#FFFFFF / #000000), удаление paper-noise, градиентов и теней, глобальный запрет transition/animation (0ms)
│   ├── App.tsx                                     # Удаление всех импортов/вызовов soundEffects и состояния soundEnabled, принудительный ч/б режим иллюстраций, подключение контроллера 3 физических кнопок
│   ├── utils/
│   │   ├── soundEffects.ts                         # [УДАЛЯЕТСЯ] Полное удаление процедурного аудио-синтезатора Web Audio API
│   │   ├── einkHardwareKeys.ts                     # [НОВЫЙ] Контроллер 3 физических кнопок ONYX BOOX Darwin X (PageDown/ArrowDown/VolumeDown, PageUp/ArrowUp/VolumeUp, Android Back / popstate)
│   │   └── gameEngine.test.ts                      # Добавление модульных тестов для чистой логики einkHardwareKeys (расчёт шага 80% экрана, определение конца страницы и фокусировка первого доступного выбора)
│   ├── services/
│   │   └── imageGenerator.ts                       # Отключение генерации цветных вклеек: всегда генерируется только высококонтрастная чёрно-белая тушевая гравюра на белом фоне #FFFFFF
│   └── components/
│       ├── TitlePage.tsx                           # Компактный одноколоночный портретный Титульный лист для 6" E-Ink (без кнопки звука, ч/б обложки с инверсией активной, мгновенный бросок статов, нижняя кнопка 54px «Открыть первую страницу → § 1» и подсказка физических кнопок)
│       ├── BookSpread.tsx                          # Эксклюзивный одноколоночный портретный режим (удаление 2-колоночного lg-разворота и кнопки звука), липкая верхняя строка статов + кнопка «ГЕРОЙ», полноэкранный «Лист приключенца» с кнопкой [×] и нижняя подсказка 3 физических кнопок
│       ├── ParagraphView.tsx                       # Типографика PT Serif 19px–20px (leading-[1.65]), ч/б фильтр grayscale contrast-125 для гравюр без полупрозрачных масок, data-атрибуты на доступных кнопках выбора для фокуса правой физической кнопкой
│       ├── CombatSheet.tsx                         # Удаление звуковых вызовов, мгновенный бросок кубиков (0ms), ч/б рамки border-2/border-4 border-black и инверсия активных кнопок
│       ├── AdventurerSheet.tsx                     # Мгновенный полноэкранный чёрно-белый «Лист приключенца» (#FFFFFF / #000000) с кнопкой закрытия [×]
│       ├── DiceRoller.tsx                          # Мгновенная отрисовка граней кубиков (0ms без animate-dice-tumble), строгие ч/б контуры
│       ├── PresetBookCoverArt.tsx                  # Применение фильтра grayscale contrast-125 ко всем обложкам и чёрно-белых рамок без теней
│       ├── BookInHandsModal.tsx                    # Мгновенное модальное окно без backdrop-blur и полутонов, фильтр grayscale contrast-125, закрытие по нижней физической кнопке Back (popstate)
│       └── BookmarksModal.tsx                      # Чисто-белое модальное окно закладок с чёрными рамками border-4 border-double border-black, закрытие по нижней физической кнопке Back (popstate)
```

---

## 3. Детальное проектирование по требованиям Спецификации 007

### 3.1. Полное удаление звука из кода и интерфейса (Требование 1)

1. **Удаление модуля `src/utils/soundEffects.ts`**:
   - Файл `src/utils/soundEffects.ts` полностью удаляется из репозитория.
2. **Очистка всех компонентов от аудио-вызовов и пропсов**:
   - В `src/App.tsx`: удалить импорт из `./utils/soundEffects`, состояние `soundEnabled`, эффект `initMobileAudioUnlock()`, обработчик `handleToggleSound` и все вызовы `playPageFlipSound()`, `playDiceRollSound()`.
   - В `src/components/TitlePage.tsx`: удалить импорт `Volume2`, `VolumeX`, `playDiceRollSound`, `playPageFlipSound`, пропсы `soundEnabled` и `onToggleSound`, а также кнопку переключателя звука в верхней шапке.
   - В `src/components/BookSpread.tsx`: удалить импорт `Volume2`, `VolumeX`, пропсы `soundEnabled` и `onToggleSound`, а также кнопку переключателя звука из верхней и нижней панелей.
   - В `src/components/CombatSheet.tsx`: удалить импорт и вызовы `playDiceRollSound`, `playSwordClashSound`, `playPageFlipSound` — все раунды схватки, применение боевых свитков и проверки Удачи рассчитываются и отображаются мгновенно и бесшумно.

---

### 3.2. Эксклюзивная портретная вёрстка под экран ONYX BOOX Darwin X (Требование 2)

1. **Высококонтрастная 1-битная палитра E-Ink в `src/index.css` и `index.html`**:
   - В `index.html`: установить `<meta name="theme-color" content="#FFFFFF" />` и классы `body`: `bg-[#FFFFFF] text-[#000000] antialiased selection:bg-[#000000] selection:text-[#FFFFFF]`.
   - В `src/index.css`:
     - Переопределить цветовые токены:
       ```css
       --color-paper: #FFFFFF;
       --color-sheet: #FFFFFF;
       --color-ink: #000000;
       --color-wax: #000000;
       --color-stamp: #000000;
       --color-graphite: #000000;
       ```
     - Полностью удалить `--paper-noise-svg`, `box-shadow` и любые полупрозрачные градиенты.
     - Классы `.book-paper` и `.book-sheet` получают чистый белый фон `background-color: #FFFFFF; background-image: none; color: #000000;`.
     - Классы рамок `.book-frame-double`, `.book-frame-wax`, `.book-frame-stamp` переводятся на чёткие чёрные линии без внутренних теней (`border: 4px double #000000; box-shadow: none;`).
     - Буквица `.book-dropcap::first-letter` окрашивается в глубокий чёрный цвет `#000000`.
2. **Одноколоночный портретный книжный режим**:
   - В `BookSpread.tsx` полностью убирается двухколоночная десктопная сетка (`lg:grid-cols-12`, правая боковая колонка и декоративный корешок книги).
   - Контейнер страницы центрируется в комфортной портретной колонке под 6-дюймовый экран (`max-w-[560px] mx-auto min-h-screen bg-[#FFFFFF] text-[#000000]`).
3. **Крупная книжная типографика для 6" E-Ink**:
   - В `ParagraphView.tsx` основной художественный текст параграфа набирается шрифтом `PT Serif` размером `19px–20px` (`text-[19px] sm:text-[20px]`) с межстрочным интервалом `1.65` (`leading-[1.65]`) и чисто-чёрным цветом `#000000`.
4. **Верхняя липкая панель статов и полноэкранный «Лист приключенца»**:
   - В верхней части `BookSpread.tsx` закрепляется (`sticky top-0 z-30 bg-[#FFFFFF] border-b-2 border-black`) компактная однострочная панель:
     - Слева: номер параграфа `§ N` и римский номер Акта (`Акт I..V`);
     - В центре: монохромные чёрно-белые иконки `Sword` (Мастерство), `Heart` (Выносливость `cur/max`), `Clover` (Удача `cur/max`), `Coins` (Золото);
     - Справа: кнопка `ГЕРОЙ` (`border-2 border-black px-2.5 py-1 font-display font-bold uppercase`, при открытом листе — `bg-black text-white`) и кнопка закладок.
   - При нажатии на кнопку `ГЕРОЙ` поверх экрана мгновенно (`0ms`, без анимации выезда) открывается полноэкранный книжный лист «Лист приключенца» (`fixed inset-0 z-50 bg-[#FFFFFF] text-[#000000] overflow-y-auto`) с крупной кнопкой возврата `[×]` в правом верхнем углу и поддержкой закрытия нижней центральной физической кнопкой `Back`.

---

### 3.3. Мгновенная отрисовка за 1 кадр — защита от E-Ink Ghosting (Требование 3)

1. **Глобальное отключение анимаций и плавных переходов (`0ms`)**:
   - В `src/index.css` добавляется глобальное правило для E-Ink режима:
     ```css
     *, *::before, *::after {
       transition-duration: 0ms !important;
       animation-duration: 0ms !important;
       animation-iteration-count: 1 !important;
       scroll-behavior: auto !important;
     }
     ```
   - Удаляются keyframes и классы `animate-dice-tumble`, `animate-sheet-slide-up`, `animate-spin`, `animate-pulse` и задержки `setTimeout` перед показом выпавших граней кубиков в `DiceRoller.tsx` и `CombatSheet.tsx`: результат броска костей отображается за 1 кадр (`0ms`).
2. **Высококонтрастный чёрно-белый фильтр для всех обложек и гравюр**:
   - В `PresetBookCoverArt.tsx`, `BookInHandsModal.tsx` и `ParagraphView.tsx` ко всем изображениям (`<img>`) применяется фильтр `grayscale contrast-125`.
   - В `ParagraphView.tsx` и `src/services/imageGenerator.ts` отключается режим цветных вклеек: даже для ключевых событий (`isMajorEvent === true`) всегда используется режим чёрно-белой штриховой гравюры в чёткой типографской рамке или на чистом белом фоне `#FFFFFF`.

---

### 3.4. Поддержка 3 физических кнопок ONYX BOOX Darwin X (Требование 4)

1. **Модуль `src/utils/einkHardwareKeys.ts`**:
   - **Чистые вспомогательные функции** (доступные для модульного тестирования в `node:test`):
     - `isForwardPageKey(key: string, code?: string): boolean` — возвращает `true` для `PageDown`, `ArrowDown`, `VolumeDown` (правая боковая физическая кнопка ONYX BOOX Darwin X).
     - `isBackwardPageKey(key: string, code?: string): boolean` — возвращает `true` для `PageUp`, `ArrowUp`, `VolumeUp` (левая боковая физическая кнопка ONYX BOOX Darwin X).
     - `calculatePageScrollStep(viewportHeight: number): number` — возвращает `Math.max(120, Math.round(viewportHeight * 0.8))` (шаг мгновенного пролистывания на `80%` высоты экрана).
     - `isScrolledToBottom(scrollTop: number, viewportHeight: number, scrollHeight: number, thresholdPx?: number): boolean` — определяет, докручен ли текущий экран до конца (с допуском `16px`).
   - **Обработка боковых кнопок («Вперёд» и «Назад»)**:
     - Игнорирует нажатия, если фокус находится в `<input>`, `<textarea>` или `<select>`.
     - При нажатии **правой боковой кнопки** (`PageDown` / `ArrowDown` / `VolumeDown`):
       - Вызывает `event.preventDefault()`.
       - Определяет активный скролл-контейнер (если открыто полноэкранное модальное окно — его скролл-контейнер, иначе `window` / `document.scrollingElement`).
       - Если страница ещё **не докручена до конца**: мгновенно пролистывает вниз на `80%` высоты экрана (`scrollBy({ top: step, behavior: 'instant' })`).
       - Если страница **уже докручена до конца** (и не открыто модальное окно): находит первый доступный вариант перехода `[data-eink-choice-available="true"]` (`choices[0]`), переводит на него фокус (`.focus({ preventScroll: false })`) и выделяет его контрастной рамкой/инверсией, чтобы читатель сразу видел активный переход.
     - При нажатии **левой боковой кнопки** (`PageUp` / `ArrowUp` / `VolumeUp`):
       - Вызывает `event.preventDefault()`.
       - Мгновенно пролистывает активный контейнер вверх на `80%` высоты экрана (`scrollBy({ top: -step, behavior: 'instant' })`).
   - **Обработка нижней центральной физической кнопки под экраном (`Back` / `popstate`)**:
     - Хук/контроллер синхронизирует открытые модальные окна («Лист приключенца», «Книга в руках», «Закладки») со стеком истории браузера через `window.history.pushState({ einkModalOpen: true }, '')`.
     - При нажатии нижней центральной физической кнопки ONYX BOOX Darwin X (генерирующей событие `popstate` в Android WebView / браузере или клавишу `Escape` / ` GoBack` / `BrowserBack`) открытое модальное окно мгновенно закрывается и читатель возвращается к тексту текущего параграфа без закрытия вкладки приложения.
2. **Ненавязчивая книжная подсказка внизу экрана**:
   - В нижней части экрана (`TitlePage.tsx` и `BookSpread.tsx`) размещается аккуратная типографская строка:
     `Боковые кнопки: листание страницы • Нижняя кнопка: закрыть лист / назад`.

---

### 3.5. Компактный Титульный лист для E-Ink (Требование 5)

1. **Перестройка `src/components/TitlePage.tsx` под 6" портретный экран (536×724 CSS px)**:
   - Компактная верхняя строка: название серии и статус/кнопка подключения ключа Gemini API (без переключателя звука).
   - Блок выбора книги: компактный горизонтальный свайп-ряд или список обложек (`grayscale contrast-125`), где выбранная карточка книги выделяется строгой инверсией заголовка/рамки (`bg-black text-white border-4 border-double border-black`).
   - Компактный блок характеристик героя (Мастерство, Выносливость, Удача) с мгновенным (`0ms`) броском/перебросом костей без звуковых эффектов и без анимации вращения.
   - Закреплённая снизу главная кнопка старта `«Открыть первую страницу → § 1»` высотой ровно `54px` (`h-[54px] bg-black text-white border-2 border-black font-display font-bold uppercase tracking-wider`) и строка-подсказка по 3 физическим кнопкам под ней.

---

## 4. План верификации и ворота качества

1. **Модульные тесты (`npx --yes tsx --test src/utils/gameEngine.test.ts src/services/storyGenerator.test.ts`)**:
   - Тестирование чистых функций контроллера аппаратных кнопок `src/utils/einkHardwareKeys.ts`:
     - распознавание кодов правой боковой кнопки (`PageDown`, `ArrowDown`, `VolumeDown`) и левой боковой кнопки (`PageUp`, `ArrowUp`, `VolumeUp`);
     - расчёт шага прокрутки `80%` от высоты экрана (`724px -> 579px`);
     - определение достижения конца страницы (`isScrolledToBottom`).
   - Проверка отсутствия импортов `soundEffects` во всём проекте.
2. **Статический анализ и сборка**:
   - `npm run lint` (`tsc --noEmit`) — 0 ошибок типов.
   - `npm run build` (`vite build`) — успешная production-сборка.
3. **Браузерная проверка в портретном разрешении ONYX BOOX Darwin X (`536×724`)**:
   - Проверка чисто-белого фона `#FFFFFF` и чёрного текста `#000000`, отсутствия кнопки звука, работы кнопки `«Открыть первую страницу → § 1»` (`54px`), открытия/закрытия полноэкранного «Листа приключенца» (`ГЕРОЙ` / `[×]` / `popstate`) и мгновенного листания боковыми клавишами `PageDown` / `PageUp` с фокусировкой `choices[0]` в конце параграфа.
