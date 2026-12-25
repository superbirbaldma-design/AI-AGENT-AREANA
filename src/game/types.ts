export type SideId = 'solaris' | 'vesper';

export type PowerCategory = 'strike' | 'defense' | 'control' | 'restore';

export type EffectType =
  | 'beam'
  | 'volley'
  | 'nova'
  | 'dash'
  | 'shield'
  | 'tether'
  | 'drain';

export type Doctrine = 'aggressive' | 'balanced' | 'defensive' | 'opportunist';

export interface PowerDefinition {
  id: string;
  name: string;
  description: string;
  category: PowerCategory;
  effectType: EffectType;
  /** Damage, shield amount, or heal amount */
  magnitude: number;
  /** Secondary stun duration (seconds) for control/heavy powers */
  stunDuration: number;
  /** Energy cost (0-100 scale) */
  energyCost: number;
  /** Cooldown in seconds */
  cooldown: number;
  /** Effective range in arena units (max ~600) */
  range: number;
  /** Radius for nova/tether/dash impact */
  aoeRadius: number;
  /** Hex accent color */
  color: string;
  /** Whether forged/created by the user */
  isCustom?: boolean;
  /** Source of stats */
  origin?: 'preset' | 'ai' | 'manual';
  /** Concise tactical cue */
  tacticalNote?: string;
}

export interface TacticalPlan {
  openingStance: string;
  priorityPowerId: string;
  preferredRange: number;
  aggression: number; // 0.1 to 1.0
  kiteThreshold: number; // HP ratio 0.1 to 0.7
  quote: string;
  generatedAt: number;
}

export interface AgentConfig {
  id: SideId;
  name: string;
  subtitle: string;
  doctrine: Doctrine;
  primaryColor: string;
  secondaryColor: string;
  powerIds: [string, string, string];
  tacticalPlan?: TacticalPlan | null;
}

export interface ActiveCast {
  powerId: string;
  powerName: string;
  category: PowerCategory;
  effectType: EffectType;
  color: string;
  elapsed: number;
  windup: number;
  targetX: number;
  targetY: number;
  resolved: boolean;
}

export interface FighterState {
  id: SideId;
  name: string;
  doctrine: Doctrine;
  color: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  radius: number;
  hp: number;
  maxHp: number;
  ghostHp: number;
  shield: number;
  maxShield: number;
  energy: number;
  maxEnergy: number;
  stunTimer: number;
  hitFlashTimer: number;
  basicAttackCooldown: number;
  surgeTimer: number;
  cooldowns: Record<string, number>;
  activeCast: ActiveCast | null;
  strafeDir: number;
  strafeSwapTimer: number;
  damageDealt: number;
  damageBlocked: number;
  healingDone: number;
  powersCast: number;
  stunsLanded: number;
  powerUsage: Record<string, { casts: number; output: number }>;
  dashTrail: Array<{ x: number; y: number; alpha: number }>;
  koProgress: number; // 0 alive -> 1 dissolved
}

export interface Projectile {
  id: number;
  owner: SideId;
  powerId: string | null;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  color: string;
  life: number;
  maxLife: number;
  stunDuration: number;
  isDrain: boolean;
}

export interface VfxEffect {
  id: number;
  type: 'beam' | 'nova' | 'shield' | 'tether' | 'drain' | 'surge' | 'ko';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  radius: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface FloatingCallout {
  id: number;
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export interface BattleLogEntry {
  id: number;
  time: number;
  side: SideId | 'system';
  type: 'cast' | 'hit' | 'block' | 'heal' | 'stun' | 'surge' | 'ko';
  message: string;
  value?: number;
  powerName?: string;
}

export interface HpSnapshot {
  time: number;
  solarisHp: number;
  vesperHp: number;
}

export type BattlePhase = 'ready' | 'fighting' | 'ko_beat' | 'finished';

export interface SimulationState {
  arenaWidth: number;
  arenaHeight: number;
  centerX: number;
  centerY: number;
  arenaRadius: number;
  phase: BattlePhase;
  elapsed: number;
  maxDuration: number;
  hitstopTimer: number;
  koBeatTimer: number;
  trauma: number;
  winner: SideId | 'draw' | null;
  winReason: 'ko' | 'timeout' | null;
  nextEntityId: number;
  lastSampleTime: number;
  seed: number;
  surgesUsed: number;
  fighters: Record<SideId, FighterState>;
  powersById: Record<string, PowerDefinition>;
  configs: Record<SideId, AgentConfig>;
  projectiles: Projectile[];
  effects: VfxEffect[];
  callouts: FloatingCallout[];
  logs: BattleLogEntry[];
  timeline: HpSnapshot[];
}

export interface SideBattleStats {
  name: string;
  doctrine: Doctrine;
  powerIds: [string, string, string];
  powerNames: string[];
  finalHp: number;
  maxHp: number;
  damageDealt: number;
  damageBlocked: number;
  healingDone: number;
  powersCast: number;
  stunsLanded: number;
  powerUsage: Record<string, { casts: number; output: number }>;
}

export interface BattleAnalysis {
  headline: string;
  summary: string;
  turningPoint: string;
  counterSuggestion: string;
  generatedAt: number;
}

export interface BattleRecord {
  id: string;
  timestamp: number;
  duration: number;
  winner: SideId | 'draw';
  winReason: 'ko' | 'timeout';
  mvpPowerName: string;
  mvpPowerId: string;
  mvpSide: SideId | null;
  surgesUsed: number;
  solaris: SideBattleStats;
  vesper: SideBattleStats;
  timeline: HpSnapshot[];
  highlights: string[];
  analysis?: BattleAnalysis | null;
}

export interface PowerPerformanceRow {
  powerId: string;
  name: string;
  category: PowerCategory;
  isCustom: boolean;
  equippedCount: number;
  uses: number;
  totalOutput: number;
  avgOutputPerUse: number;
  wins: number;
  losses: number;
  winRate: number;
}

export interface DashboardMetrics {
  totalBattles: number;
  solarisWins: number;
  vesperWins: number;
  draws: number;
  solarisWinRate: number;
  vesperWinRate: number;
  avgDuration: number;
  totalDamage: number;
  totalHealing: number;
  totalBlocked: number;
  totalPowersCast: number;
  solarisAvgDamage: number;
  vesperAvgDamage: number;
  solarisAvgBlock: number;
  vesperAvgBlock: number;
  solarisAvgHeal: number;
  vesperAvgHeal: number;
  longestStreak: { side: SideId; count: number } | null;
  currentStreak: { side: SideId; count: number } | null;
}

export interface AgentProfile {
  attack: number;
  defense: number;
  control: number;
  restore: number;
  avgCost: number;
  avgCooldown: number;
}

export type AudioEventType =
  | 'beam'
  | 'volley'
  | 'nova'
  | 'dash'
  | 'shield'
  | 'tether'
  | 'drain'
  | 'hit'
  | 'block'
  | 'surge'
  | 'ko'
  | 'victory';
