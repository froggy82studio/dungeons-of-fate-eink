/**
 * Резервный типографский оттиск (офлайн-главы книги-игры 1993 года).
 * Позволяет пройти полный цикл приключения (ветвление 5+ параграфов, находка предмета
 * и условная ссылка [Требуется: Ржавый ключ], ловушка и приём провизии, проверка Удачи 2d6,
 * пошаговый бой в «Листе схватки» и победный финал), если ключ Gemini API ещё не подключён
 * или пользователь выбрал резервный печатный оттиск при сбое сети.
 */

import type { GameState, StoryParagraph } from '../types/game';

const OFFLINE_PARAGRAPHS: Readonly<Record<number, StoryParagraph>> = {
  1: {
    number: 1,
    title: 'У железных ворот цитадели',
    content: [
      'Холодный осенний ветер гонит палую листву по каменным плитам внутреннего двора. Перед Вами высятся окованные почерневшим железом ворота древней твердыни, откуда доносится глухой гул подземных горнов.',
      'Справа от входа Вы замечаете полуразрушенную караульную нишу, где среди обломков щитов тускло поблёскивает металл. Прямо перед Вами — узкая стрельчатая калитка, ведущая в сырой сводчатый коридор.',
    ],
    illustrationPrompt:
      'Ancient iron-bound fortress gates in a stone courtyard with fallen autumn leaves, a ruined guard alcove with broken shields on the right, and a narrow Gothic archway ahead.',
    isMajorEvent: false,
    choices: [
      {
        id: 'p1-search-niche',
        text: 'Обыскать старую караульную нишу среди обломков оружия',
        targetParagraph: 14,
        type: 'normal',
      },
      {
        id: 'p1-enter-corridor',
        text: 'Осторожно толкнуть стрельчатую калитку и войти в коридор',
        targetParagraph: 27,
        type: 'normal',
      },
      {
        id: 'p1-luck-ledge',
        text: 'Испытайте свою Удачу, чтобы бесшумно проскользнуть по карнизу над воротами',
        targetParagraph: 38,
        failureTargetParagraph: 49,
        type: 'luck_check',
      },
    ],
  },
  14: {
    number: 14,
    title: 'Находка в караульне',
    content: [
      'Раздвинув ножнами меча трухлявые доски и проржавевшие кольчуги, Вы обнаруживаете тайник прежнего начальника стражи. Однако при попытке поднять крышку срабатывает скрытая пружина, и железный шип оцарапывает Вам предплечье!',
      'Превозмогая боль, Вы извлекаете из ниши массивный Ржавый ключ с клеймом ворона и кожаный кошель с тремя золотыми монетами. Теперь Вы можете восстановить силы провизией и двинуться дальше.',
    ],
    illustrationPrompt:
      'An old stone guardroom cache amidst rusted chainmail and broken planks, a sprung iron spike trap, a heavy rusted iron key with a raven crest, and a leather coin pouch.',
    isMajorEvent: false,
    effects: {
      staminaDelta: -2,
      goldDelta: 3,
      itemsAdded: ['Ржавый ключ', 'Свиток Огненного Копья'],
    },
    choices: [
      {
        id: 'p14-to-27',
        text: 'Вернуться к стрельчатой калитке и спуститься в сводчатый коридор',
        targetParagraph: 27,
        type: 'normal',
      },
      {
        id: 'p14-to-38-skill',
        text: 'Проверить своё Мастерство, чтобы взломать боковую решётку арсенала',
        targetParagraph: 38,
        failureTargetParagraph: 49,
        type: 'skill_check',
      },
    ],
  },
  27: {
    number: 27,
    title: 'Развилка у кованого сундука',
    content: [
      'Сводчатый коридор приводит Вас в круглый подземный зал, освещённый чадящими факелами. В центре зала на каменном постаменте покоится окованный полосами стали сундук с массивной замочной скважиной в форме ворона.',
      'У дальнего выхода из зала слышится тяжёлая поступь и скрежет костей по камню — там несёт бессменную стражу древний умертвий.',
    ],
    illustrationPrompt:
      'Circular underground dungeon hall lit by smoking wall torches, an iron-banded treasure chest with a raven keyhole on a central stone pedestal, and a skeletal warrior silhouette in the distant archway.',
    isMajorEvent: false,
    choices: [
      {
        id: 'p27-open-chest-key',
        text: 'Отпереть кованый сундук на постаменте',
        targetParagraph: 64,
        type: 'item_required',
        requiredItem: 'Ржавый ключ',
      },
      {
        id: 'p27-luck-trap',
        text: 'Испытайте свою Удачу, чтобы обойти постамент по теневой галерее',
        targetParagraph: 38,
        failureTargetParagraph: 49,
        type: 'luck_check',
      },
      {
        id: 'p27-fight-guard',
        text: 'Выйти навстречу стражу у дальних сводов с обнажённым клинком',
        targetParagraph: 85,
        type: 'normal',
      },
    ],
  },
  38: {
    number: 38,
    title: 'Тайная галерея алхимика',
    content: [
      'Благосклонность судьбы и Ваша сноровка позволили Вам миновать опасный участок без единого звука. Вы оказываетесь в заброшенной лаборатории замкового алхимика.',
      'На дубовом столе сохранился запечатанный флакон целебного бальзама, боевой «Свиток Ледяных Оков» и наставление фехтовальщика. Изучив трактат и глотнув бальзама, Вы чувствуете прилив свежих сил и рост воинского мастерства.',
    ],
    illustrationPrompt:
      'Abandoned medieval alchemist laboratory in a castle cellar, an oak table with glass retorts, a glowing healing potion vial, old parchment scrolls, and a ring of iron keys.',
    isMajorEvent: false,
    effects: {
      staminaDelta: 2,
      initialSkillDelta: 1,
      goldDelta: 5,
      itemsAdded: ['Ржавый ключ', 'Свиток Ледяных Оков'],
    },
    choices: [
      {
        id: 'p38-to-64',
        text: 'Открыть найденным ключом потайной ларец у алтаря',
        targetParagraph: 64,
        type: 'item_required',
        requiredItem: 'Ржавый ключ',
      },
      {
        id: 'p38-to-85',
        text: 'Спуститься по винтовой лестнице в чертог Стража Катакомб',
        targetParagraph: 85,
        type: 'normal',
      },
    ],
  },
  49: {
    number: 49,
    title: 'Обвал каменного карниза',
    content: [
      'Каменная плита под Вашим сапогом предательски крошится! Вы с грохотом срываетесь вниз на каменный настил, больно ударившись плечом о ступени.',
      'Шум падения эхом разносится по сводам подземелья. Поднявшись на ноги и отряхнув плащ, Вы видите перед собой лишь два пути.',
    ],
    illustrationPrompt:
      'Crumbling stone ledge in a dark dungeon vault, falling masonry blocks and dust clouds above stone stairs, an adventurer bracing with a cloak and sword.',
    isMajorEvent: false,
    effects: {
      staminaDelta: -3,
    },
    choices: [
      {
        id: 'p49-to-27',
        text: 'Хромая, пройти в круглый зал с кованым сундуком',
        targetParagraph: 27,
        type: 'normal',
      },
      {
        id: 'p49-to-85',
        text: 'Сразу направиться на звук шагов в нижний чертог',
        targetParagraph: 85,
        type: 'normal',
      },
    ],
  },
  64: {
    number: 64,
    title: 'Сокровище кованого ларца',
    content: [
      'Ржавый ключ с глухим щелчком проворачивается в замке, и тяжёлая крышка откидывается. Внутри на истлевшем бархате лежит Серебряный амулет Света, боевой «Свиток Молнии» и горсть старинных червонцев!',
      'Вы вешаете амулет на шею — его мягкое сияние навсегда укрепляет Вашу благосклонность судьбы перед решающей схваткой в глубине подземелья.',
    ],
    illustrationPrompt:
      'An opened iron-bound coffer on a dungeon pedestal revealing a radiant silver sun amulet resting on faded crimson velvet surrounded by gleaming ancient gold coins.',
    isMajorEvent: true,
    effects: {
      initialLuckDelta: 1,
      goldDelta: 12,
      itemsAdded: ['Серебряный амулет Света', 'Свиток Молнии'],
    },
    choices: [
      {
        id: 'p64-to-85',
        text: 'Направиться к бронзовым вратам нижнего чертога',
        targetParagraph: 85,
        type: 'normal',
      },
    ],
  },
  85: {
    number: 85,
    title: 'Страж Внутреннего Святилища',
    content: [
      'Вы вступаете под высокие готические своды Внутреннего Святилища. Путь к алтарю преграждает Костяной Страж Цитадели в потускневших латах, сжимающий двуручный зазубренный клинок.',
      'Глазницы стража вспыхивают багровым огнём. Отступления нет — только сталь решит, кто выйдет из этого зала живым!',
    ],
    illustrationPrompt:
      'Menacing undead Bone Warden in corroded plate armor with glowing crimson eye sockets wielding a jagged two-handed greatsword before a Gothic dungeon altar.',
    isMajorEvent: true,
    enemy: {
      id: 'enemy-bone-warden-85',
      name: 'Костяной Страж Цитадели',
      skill: 7,
      stamina: 6,
      maxStamina: 6,
      description: 'Древний воин в изъеденных ржавчиной доспехах, охраняющий вход к реликвии.',
    },
    victoryTargetParagraph: 147,
    choices: [
      {
        id: 'p85-after-victory',
        text: 'Перешагнуть через поверженного стража и взойти к алтарю святилища',
        targetParagraph: 147,
        type: 'normal',
      },
    ],
  },
  147: {
    number: 147,
    title: 'Скипетр Древних Королей',
    content: [
      'Последний удар Вашего клинка сокрушает стража, и его доспехи с гулким звоном рассыпаются по каменным плитам. Путь к главному алтарю свободен.',
      'Вы поднимаетесь по ступеням и берёте в руки искомую реликвию. Тьма над древней крепостью рассеивается, а первый луч рассвета пробивается сквозь бойницы башни. Ваше опасное странствие увенчалось полной победой!',
    ],
    illustrationPrompt:
      'Triumphant fantasy warrior raising the glowing golden Scepter of Ancient Kings atop a stone sanctuary altar as a beam of dawn sunlight pierces through high fortress embrasures.',
    isMajorEvent: true,
    effects: {
      goldDelta: 25,
      itemsAdded: ['Скипетр Древних Королей'],
    },
    choices: [],
    isEnding: 'victory',
  },
};

/**
 * Возвращает детерминированный резервный параграф по номеру (или ближайший по смыслу этап),
 * адаптированный под название текущего квеста.
 */
export function getOfflineFallbackParagraph(
  requestedNumber: number,
  state: GameState,
): StoryParagraph {
  const direct = OFFLINE_PARAGRAPHS[requestedNumber];
  if (direct) {
    if (requestedNumber === 1) {
      return {
        ...direct,
        title: `Глава I. ${state.questPassport.title}`,
        content: [
          state.questPassport.premise,
          ...direct.content.slice(1),
        ],
      };
    }
    return direct;
  }

  // Если номер нестандартный, маршрутизируем по глубине прохождения истории
  const stepsCount = state.history.length;
  if (stepsCount === 0) return { ...OFFLINE_PARAGRAPHS[1], number: requestedNumber };
  if (stepsCount === 1) return { ...OFFLINE_PARAGRAPHS[14], number: requestedNumber };
  if (stepsCount === 2) return { ...OFFLINE_PARAGRAPHS[27], number: requestedNumber };
  if (stepsCount === 3) return { ...OFFLINE_PARAGRAPHS[85], number: requestedNumber };
  return { ...OFFLINE_PARAGRAPHS[147], number: requestedNumber };
}
