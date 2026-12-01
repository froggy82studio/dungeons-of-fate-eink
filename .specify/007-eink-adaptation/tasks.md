# Чеклист задач: Спецификация 007 — E-Ink Edition для ONYX BOOX Darwin X (3 физические кнопки, без звука)

**Спецификация:** `.specify/007-eink-adaptation/spec.md`  
**Технический план:** `.specify/007-eink-adaptation/plan.md`  
**Конституция:** `.specify/constitution.md`

---

## Фаза 1. Полное удаление аудио-подсистемы из кода и интерфейса (Требование 1)

- [x] **T077** Удалить файл `src/utils/soundEffects.ts` и очистить `src/App.tsx`, `src/components/TitlePage.tsx`, `src/components/BookSpread.tsx` и `src/components/CombatSheet.tsx` от всех вызовов звуковых эффектов (`playDiceRollSound`, `playPageFlipSound`, `playSwordClashSound`, `initMobileAudioUnlock`, `isSoundEnabled`, `toggleSoundEnabled`) и кнопок переключателя «Звук: ВКЛ/ВЫКЛ».

---

## Фаза 2. Высококонтрастная 1-битная палитра E-Ink и мгновенная отрисовка 0ms (Требования 2, 3)

- [x] **T078** Перевести `index.html` и `src/index.css` на высококонтрастную чёрно-белую палитру E-Ink (`#FFFFFF` чистый белый фон, `#000000` глубокий чёрный текст и рамки, `theme-color="#FFFFFF"`):
  - полностью удалить бумажный шум (`--paper-noise-svg`), полупрозрачные градиенты, размытия и тени (`box-shadow`);
  - глобально отключить все CSS-переходы и анимации (`transition-duration: 0ms !important; animation-duration: 0ms !important; scroll-behavior: auto !important;`) для защиты от E-Ink ghosting.
- [x] **T079** Отключить анимации вращения кубиков и цветные иллюстрации в `src/components/DiceRoller.tsx`, `src/components/PresetBookCoverArt.tsx`, `src/components/BookInHandsModal.tsx`, `src/components/ParagraphView.tsx` и `src/services/imageGenerator.ts`:
  - сделать выпадение граней кубиков в `DiceRoller.tsx` и `CombatSheet.tsx` мгновенным (`0ms`);
  - применить высококонтрастный чёрно-белый фильтр (`grayscale contrast-125`) ко всем обложкам и встроенным панорамным гравюрам, отключив генерацию цветных вклеек.

---

## Фаза 3. Контроллер 3 физических кнопок ONYX BOOX Darwin X (Требование 4)

- [x] **T080** Создать модуль `src/utils/einkHardwareKeys.ts` для управления 3 физическими кнопками корпуса ONYX BOOX Darwin X:
  - правая боковая кнопка («Вперёд» — `PageDown` / `ArrowDown` / `VolumeDown`): мгновенная прокрутка (`behavior: 'instant'`) вниз на `80%` высоты экрана, а при достижении конца параграфа — фокусировка и визуальная подсветка первого доступного варианта перехода (`choices[0]`);
  - левая боковая кнопка («Назад» — `PageUp` / `ArrowUp` / `VolumeUp`): мгновенная прокрутка вверх на `80%` высоты экрана;
  - нижняя центральная физическая кнопка под экраном («Назад / Возврат» — `popstate` / аппаратная кнопка `Back` Android через `window.history.pushState`): мгновенное закрытие открытого модального окна («Лист приключенца», «Книга в руках», «Закладки») с возвратом к тексту параграфа без выхода из приложения.

---

## Фаза 4. Эксклюзивная одноколоночная портретная вёрстка 6" E-Ink и Титульный лист (Требования 2, 4, 5)

- [x] **T081** Перестроить `src/components/BookSpread.tsx`, `src/components/ParagraphView.tsx`, `src/components/AdventurerSheet.tsx`, `src/components/CombatSheet.tsx` и `src/components/BookmarksModal.tsx` под одноколоночный портретный экран 6" ONYX BOOX Darwin X (`1072×1448` / CSS `~536×724`):
  - убрать двухколоночный десктопный разворот, оставив единую портретную книжную полосу на всю ширину экрана;
  - настроить крупную книжную типографику `PT Serif` размером `19px–20px` с межстрочным интервалом `1.65`;
  - сделать компактную липкую верхнюю панель статов (`§ N`, Акт, монохромные иконки `Sword`, `Heart`, `Clover`, `Coins` + кнопка `ГЕРОЙ`), открывающую полноэкранный «Лист приключенца» (`#FFFFFF` / `#000000`) с кнопкой возврата `[×]`;
  - добавить внизу экрана ненавязчивую подсказку: `Боковые кнопки и края экрана: листание • Нижняя кнопка: назад`.
- [x] **T082** Перестроить `src/components/TitlePage.tsx` под 6-дюймовый вертикальный экран E-Ink:
  - компактная шапка подключения ключа без кнопки звука;
  - выбор книги с ч/б обложками (`grayscale contrast-[1.35] brightness-[1.04]`) и строгой инверсией (`bg-black text-white`) выбранной книги;
  - мгновенный бросок стартовых характеристик (`0ms`);
  - закреплённая снизу кнопка `«Открыть первую страницу → § 1»` высотой `54px` (`bg-black text-white`) и подсказка по 3 физическим кнопкам.
- [x] **T083** Интегрировать контроллер `einkHardwareKeys.ts` и управление историей модальных окон (`popstate` / `pushState`), Multi-touch Pinch-to-Zoom (`16..24px`, `eink_font_size`) и невидимые боковые зоны листания (`24px`) в `src/App.tsx`, `src/components/BookSpread.tsx`, `src/components/ParagraphView.tsx` и `src/components/TitlePage.tsx`.

---

## Фаза 5. Модульные тесты и верификация (Принцип IV Конституции)

- [x] **T084** Добавить модульные тесты в `src/utils/gameEngine.test.ts` для проверки чистых функций `src/utils/einkHardwareKeys.ts` (распознавание кодов 3 физических кнопок, расчёт шага прокрутки `80%` высоты экрана, определение достижения конца страницы, масштабирование шрифта `16..24px` и Pinch-to-Zoom) и запустить `npx --yes tsx --test src/utils/gameEngine.test.ts src/services/storyGenerator.test.ts`.
- [x] **T085** Выполнить `npm run lint` (`tsc --noEmit`), `npm run build` (`vite build`) и визуальную проверку в браузере в портретном разрешении ONYX BOOX Darwin X (`536×724`).
