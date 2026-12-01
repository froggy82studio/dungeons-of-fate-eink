/**
 * Строгие типы и структуры данных проекта «Книга-Игра»
 * Соответствует Конституции проекта (Принцип I, II, IV)
 */

export type RandomGenerator = () => number;

export interface StatPair {
  readonly current: number;
  readonly max: number;
}

export interface HeroStats {
  readonly skill: StatPair;     // Мастерство: 1d6 + 6 (7..12)
  readonly stamina: StatPair;   // Выносливость: 2d6 + 12 (14..24)
  readonly luck: StatPair;      // Удача: 1d6 + 6 (7..12), снижается на 1 при каждой проверке
  readonly gold: number;        // Золотые монеты
  readonly provisions: number;  // Провизия (+4 Выносливости вне боя)
}

export interface InventoryItem {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly isQuestItem?: boolean;
}

export type ChoiceType =
  | 'normal'
  | 'item_required'
  | 'luck_check'
  | 'skill_check'
  | 'combat';

export interface ParagraphChoice {
  readonly id: string;
  readonly text: string;
  readonly targetParagraph: number;
  readonly failureTargetParagraph?: number;
  readonly type: ChoiceType;
  readonly requiredItem?: string;
}

export interface Enemy {
  readonly id: string;
  readonly name: string;
  readonly skill: number;
  readonly stamina: number;
  readonly maxStamina: number;
  readonly description?: string;
}

export type StoryActId = 1 | 2 | 3 | 4 | 5;

export interface StoryActInfo {
  readonly id: StoryActId;
  readonly roman: 'I' | 'II' | 'III' | 'IV' | 'V';
  readonly title: string;
  readonly rangeLabel: string;
  readonly narrativeGoal: string;
  readonly enemyScalingHint: string;
  readonly isColorPlateTransition: boolean;
}

export interface BattleScrollDefinition {
  readonly id: string;
  readonly name: string;
  readonly effectSummary: string;
  readonly enemyStaminaDamage: number;
  readonly enemySkillPenalty: number;
  readonly heroStaminaHeal: number;
}

export interface ParagraphEffects {
  readonly staminaDelta?: number;
  readonly skillDelta?: number;
  readonly luckDelta?: number;
  readonly initialSkillDelta?: number;
  readonly initialStaminaDelta?: number;
  readonly initialLuckDelta?: number;
  readonly goldDelta?: number;
  readonly provisionsDelta?: number;
  readonly itemsAdded?: readonly string[];
  readonly itemsRemoved?: readonly string[];
}

export type EndingType = 'victory' | 'defeat' | null;

export interface StoryParagraph {
  readonly number: number;
  readonly title?: string;
  readonly content: readonly string[];
  readonly effects?: ParagraphEffects;
  readonly enemy?: Enemy;
  readonly victoryTargetParagraph?: number;
  readonly choices: readonly ParagraphChoice[];
  readonly isEnding?: EndingType;
  readonly illustrationPrompt?: string;
  readonly isMajorEvent?: boolean;
  readonly illustrationUrl?: string;
}

export type CombatRoundOutcome = 'hero_hit' | 'enemy_hit' | 'draw';

export interface CombatRoundResult {
  readonly round: number;
  readonly heroRoll: readonly [number, number];
  readonly heroAttackStrength: number;
  readonly enemyRoll: readonly [number, number];
  readonly enemyAttackStrength: number;
  readonly outcome: CombatRoundOutcome;
  readonly heroDamageTaken: number;
  readonly enemyDamageTaken: number;
  readonly luckTested?: boolean;
  readonly luckSuccess?: boolean;
  readonly scrollUsed?: string;
  readonly summary: string;
}

export type CombatStatus = 'ongoing' | 'victory' | 'defeat';

export interface CombatState {
  readonly enemy: Enemy;
  readonly round: number;
  readonly history: readonly CombatRoundResult[];
  readonly canTestLuckThisRound: boolean;
  readonly status: CombatStatus;
  readonly victoryTargetParagraph: number;
}

export interface DiceLogEntry {
  readonly id: string;
  readonly timestamp: string;
  readonly label: string;
  readonly dice: readonly [number, number] | readonly [number];
  readonly modifier: number;
  readonly total: number;
  readonly outcome?: string;
}

export interface QuestPassport {
  readonly id: string;
  readonly title: string;
  readonly premise: string;
  readonly coverImageUrl?: string;
  readonly coverPrompt?: string;
}

export interface HistoryEntry {
  readonly number: number;
  readonly summary: string;
  readonly choiceMade: string;
}

export interface CheckResult {
  readonly type: 'luck' | 'skill' | 'combat';
  readonly success: boolean;
  readonly roll: readonly [number, number];
  readonly rollTotal: number;
  readonly targetValue: number;
  readonly details: string;
}

export type GamePhase = 'title' | 'reading' | 'combat' | 'gameover';

export type NarrativeMode =
  | 'ATMOSPHERE_AND_LORE'
  | 'RISING_TENSION'
  | 'ACTION_ALLOWED';

export interface BuiltinParagraphEngraving {
  readonly id: string;
  readonly url: string;
  readonly title: string;
  readonly keywords: readonly string[];
}

export interface GameState {
  readonly phase: GamePhase;
  readonly questPassport: QuestPassport;
  readonly hero: HeroStats;
  readonly inventory: readonly InventoryItem[];
  readonly currentParagraph: StoryParagraph | null;
  readonly history: readonly HistoryEntry[];
  readonly combat: CombatState | null;
  readonly diceLog: readonly DiceLogEntry[];
  readonly lastCheckResult: CheckResult | null;
  readonly stepsUntilNextIllustration?: number;
  readonly currentAct?: StoryActId;
  readonly paragraphsSinceLastCombat: number;
  readonly usedEngravingIds?: readonly string[];
  readonly updatedAt: string;
}

export type BookmarkSlotIndex = 0 | 1 | 2;

export interface BookmarkSlot {
  readonly slotIndex: BookmarkSlotIndex;
  readonly title: string;
  readonly savedAt: string;
  readonly paragraphNumber: number;
  readonly questTitle: string;
  readonly state: GameState;
}

export interface InitialHeroRollDetails {
  readonly hero: HeroStats;
  readonly inventory: readonly InventoryItem[];
  readonly rolls: {
    readonly skillDie: number;
    readonly staminaDice: readonly [number, number];
    readonly luckDie: number;
  };
}

export interface StatCheckOutcome {
  readonly hero: HeroStats;
  readonly result: CheckResult;
}

export interface CombatResolutionOutcome {
  readonly hero: HeroStats;
  readonly combat: CombatState;
  readonly roundResult: CombatRoundResult;
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

declare global {
  interface AIStudioPlatform {
    hasSelectedApiKey(): Promise<boolean>;
    openSelectKey(): Promise<void>;
  }

  interface Window {
    aistudio?: AIStudioPlatform;
  }
}
