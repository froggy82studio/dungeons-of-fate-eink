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

export interface InventoryItemModifiers {
  readonly attackBonus?: number;
  readonly armorBonus?: number;
  readonly luckThresholdBonus?: number;
}

export interface ConsumableEffects {
  readonly staminaDelta?: number;
  readonly luckDelta?: number;
  readonly skillDelta?: number;
  readonly combatUsable?: boolean;
}

export interface InventoryItem {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly isQuestItem?: boolean;
  readonly modifiers?: InventoryItemModifiers;
  readonly isConsumable?: boolean;
  readonly consumableEffect?: ConsumableEffects;
}

export type HeroOriginId =
  | 'pathfinder'
  | 'duelist'
  | 'lucky_rogue'
  | 'mage_apprentice';

export interface HeroOriginDefinition {
  readonly id: HeroOriginId;
  readonly title: string;
  readonly shortLabel: string;
  readonly description: string;
  readonly bonusSummary: string;
  readonly extraProvisions: number;
  readonly skillCheckBonus: number;
  readonly firstRoundAttackBonus: number;
  readonly hasRerollAbility: boolean;
  readonly startsWithRandomScroll: boolean;
}

export interface ChronicleMemory {
  readonly worldAnchors: readonly string[];
  readonly keyFacts: readonly string[];
}

export interface AdventureMetrics {
  readonly enemiesDefeated: number;
  readonly checksPassed: number;
  readonly scrollsUsed: number;
  readonly fleesCount: number;
}

export interface LoreNote {
  readonly title?: string;
  readonly text: string;
}

export type ChoiceType =
  | 'normal'
  | 'item_required'
  | 'clue_required'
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
  readonly requiredClue?: string;
  readonly hiddenWhenLocked?: boolean;
  readonly consumedItems?: readonly string[];
  readonly requiredGold?: number;
  readonly consumedGold?: number;
}

export type EnemyTrait =
  | 'armored'
  | 'heavy_strike'
  | 'regenerating'
  | 'fire_vulnerable'
  | 'ambusher'
  | 'cowardly'
  | 'frenzied';

export interface Enemy {
  readonly id: string;
  readonly name: string;
  readonly skill: number;
  readonly stamina: number;
  readonly maxStamina: number;
  readonly description?: string;
  readonly trait?: EnemyTrait;
  readonly weaknessClue?: string;
  readonly canFlee?: boolean;
  readonly fleeTargetParagraph?: number;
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

export interface ItemModifierSpec {
  readonly itemName: string;
  readonly attackBonus?: number;
  readonly armorBonus?: number;
  readonly luckThresholdBonus?: number;
  readonly isConsumable?: boolean;
  readonly staminaRestore?: number;
  readonly luckRestore?: number;
  readonly skillRestore?: number;
  readonly combatUsable?: boolean;
  readonly description?: string;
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
  readonly itemModifiers?: readonly ItemModifierSpec[];
  readonly cluesAdded?: readonly string[];
  readonly cluesRemoved?: readonly string[];
  readonly worldAnchorsAdded?: readonly string[];
  readonly chronicleFactsAdded?: readonly string[];
}

export type EndingType = 'victory' | 'defeat' | null;

export type EndingCause = 'victory' | 'trap' | 'defeat' | 'combat_defeat';

export type OutcomeEngravingKind = 'trap' | 'combat_defeat' | 'story_defeat' | 'victory';

export interface StoryParagraph {
  readonly number: number;
  readonly title?: string;
  readonly content: readonly string[];
  readonly loreNote?: LoreNote;
  readonly effects?: ParagraphEffects;
  readonly enemy?: Enemy;
  readonly victoryTargetParagraph?: number;
  readonly choices: readonly ParagraphChoice[];
  readonly isEnding?: EndingType;
  readonly endingCause?: EndingCause;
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
  readonly enemyRegenerated?: number;
  readonly luckTested?: boolean;
  readonly luckSuccess?: boolean;
  readonly scrollUsed?: string;
  readonly adaptationTriggered?: boolean;
  readonly summary: string;
}

export type CombatStatus = 'ongoing' | 'victory' | 'defeat' | 'fled';

export interface CombatState {
  readonly enemy: Enemy;
  readonly round: number;
  readonly history: readonly CombatRoundResult[];
  readonly canTestLuckThisRound: boolean;
  readonly status: CombatStatus;
  readonly victoryTargetParagraph: number;
  readonly adaptationBonus?: number;
  readonly lostRoundsCount?: number;
  readonly enemySurrendered?: boolean;
}

export interface DiceLogEntry {
  readonly id: string;
  readonly timestamp: string;
  readonly label: string;
  readonly dice: readonly [number, number] | readonly [number] | readonly [];
  readonly modifier: number;
  readonly total: number;
  readonly outcome?: string;
  readonly entryType?: 'roll' | 'event';
}

export interface StoryActsPlan {
  readonly startingLocation: string;
  readonly heroBackstory: string;
  readonly keyClue: string;
  readonly midGuardian: string;
  readonly finalBoss: string;
  readonly victoryCondition: string;
  readonly coverPrompt?: string;
}

export interface QuestPassport {
  readonly id: string;
  readonly offlineBookId?: string;
  readonly title: string;
  readonly premise: string;
  readonly coverImageUrl?: string;
  readonly coverPrompt?: string;
  readonly actsPlan?: StoryActsPlan;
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

export interface HeroEquipmentSlots {
  readonly weapon: string | null;
  readonly armor: string | null;
  readonly shield: string | null;
  readonly weaponModifiers?: InventoryItemModifiers;
  readonly armorModifiers?: InventoryItemModifiers;
  readonly shieldModifiers?: InventoryItemModifiers;
  readonly hasBackpack: boolean;
  readonly hasFlask: boolean;
}

export interface GameState {
  readonly phase: GamePhase;
  readonly questPassport: QuestPassport;
  readonly hero: HeroStats;
  readonly inventory: readonly InventoryItem[];
  readonly equippedGear?: HeroEquipmentSlots;
  readonly currentParagraph: StoryParagraph | null;
  readonly history: readonly HistoryEntry[];
  readonly combat: CombatState | null;
  readonly diceLog: readonly DiceLogEntry[];
  readonly lastCheckResult: CheckResult | null;
  readonly stepsUntilNextIllustration?: number;
  readonly currentAct?: StoryActId;
  readonly paragraphsSinceLastCombat: number;
  readonly usedEngravingIds?: readonly string[];
  readonly chronicleMemory?: ChronicleMemory;
  readonly clues?: readonly string[];
  readonly usedClues?: readonly string[];
  readonly heroOrigin?: HeroOriginId;
  readonly originAbilityUsed?: boolean;
  readonly finalBossDefeated?: boolean;
  readonly adventureMetrics?: AdventureMetrics;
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
  readonly equippedGear?: HeroEquipmentSlots;
  readonly origin: HeroOriginId;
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
  readonly luckCheckResult?: CheckResult;
}

export interface EquipmentBonuses {
  readonly attackBonus: number;
  readonly armorBonus: number;
  readonly luckThresholdBonus: number;
}

export interface HeroEndingTitleResult {
  readonly title: string;
  readonly subtitle: string;
  readonly rank: 'legend' | 'hero' | 'survivor' | 'fallen';
}

export interface EndingSummary {
  readonly visitedParagraphs: number;
  readonly enemiesDefeated: number;
  readonly checksPassed: number;
  readonly scrollsUsed: number;
  readonly fleesCount: number;
  readonly cluesDiscovered: number;
  readonly keyFactsCount: number;
  readonly keyFacts: readonly string[];
  readonly worldAnchorsUnlocked: number;
  readonly heroTitle: HeroEndingTitleResult;
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface OfflineBookMetadata {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly synopsis: string;
  readonly coverImage: string;
  readonly handsCoverImage?: string;
  readonly outcomeEngravingTheme?: 'classic' | 'maritime';
  readonly paragraphsCount: number;
  readonly estimatedSteps: string;
}

export interface OfflineBookDefinition extends OfflineBookMetadata {
  readonly paragraphsMap: Readonly<Record<number, StoryParagraph>>;
}

export interface OfflineBookValidationOptions {
  readonly minParagraphs?: number;
  readonly maxParagraphs?: number;
  readonly minParagraphNumber?: number;
  readonly maxParagraphNumber?: number;
  readonly minStepsToEnding?: number;
  readonly maxStepsToEnding?: number;
  readonly minVictoryEndings?: number;
  readonly minDefeatEndings?: number;
  readonly minTrapEndings?: number;
  readonly maxTrapEndings?: number;
  readonly minCombats?: number;
  readonly minLoreNotes?: number;
  readonly minClues?: number;
  readonly maxClues?: number;
  readonly maxRequiredCluesForVictory?: number;
  readonly maxStartWorldAnchors?: number;
  readonly minAct1WorldAnchors?: number;
  readonly minAct1AnchorStep?: number;
  readonly maxAct1AnchorStep?: number;
  readonly minDelayedWorldAnchors?: number;
  readonly minDelayedAnchorStep?: number;
  readonly minItemChoices?: number;
  readonly maxItemChoices?: number;
  readonly minItemConsumptions?: number;
  readonly maxEnemySkill?: number;
  readonly maxEnemyStamina?: number;
  readonly enforceLiteraryVolume?: boolean;
  readonly minParagraphLength?: number;
  readonly minParagraphBlocks?: number;
  readonly minAvgParagraphLength?: number;
  readonly minEndingLength?: number;
  readonly enforceMandatoryFinalBoss?: boolean;
  readonly minBossDepth?: number;
}

export interface OfflineBookValidationReport {
  readonly bookId: string;
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
  readonly stats: {
    readonly paragraphsCount: number;
    readonly reachableCount: number;
    readonly unreachableParagraphs: readonly number[];
    readonly brokenTargets: readonly string[];
    readonly deadEndParagraphs: readonly number[];
    readonly victoryEndings: readonly number[];
    readonly defeatEndings: readonly number[];
    readonly trapEndings: readonly number[];
    readonly culminationDefeatEndings: readonly number[];
    readonly culminationDepthRange: { readonly min: number; readonly max: number } | null;
    readonly finalBossParagraph: number | null;
    readonly bossBypassVictoryEndings: readonly number[];
    readonly totalCombats: number;
    readonly coveredEnemyTraits: readonly EnemyTrait[];
    readonly missingEnemyTraits: readonly EnemyTrait[];
    readonly totalUniqueCluesAdded: number;
    readonly maxRequiredCluesToVictory: number;
    readonly unobtainableRequiredClues: readonly string[];
    readonly unobtainableEnemyWeaknessClues: readonly string[];
    readonly unbalancedEnemies: readonly string[];
    readonly totalItemChoices: number;
    readonly totalItemConsumptions: number;
    readonly unobtainableRequiredItems: readonly string[];
    readonly paragraphsWithoutOpenChoice: readonly number[];
    readonly totalGoldChoices: number;
    readonly unaffordableGoldChoices: readonly string[];
    readonly inconsistentGoldPricing: readonly string[];
    readonly paragraphsWithoutFreeChoice: readonly number[];
    readonly totalLoreNotes: number;
    readonly externalIllustrationUrls: readonly string[];
    readonly missingOutcomeEngravings: readonly string[];
    readonly startWorldAnchorsCount: number;
    readonly act1WorldAnchorsCount: number;
    readonly delayedWorldAnchorsCount: number;
    readonly totalUniqueWorldAnchors: number;
    readonly minParagraphLength: number;
    readonly avgParagraphLength: number;
    readonly minEndingLength: number;
    readonly shortParagraphsCount: number;
    readonly shortParagraphSamples: readonly string[];
  };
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
