/**
 * Normalized battle state captured from the Showdown client and passed
 * from the bridge (MAIN world) to the content script (ISOLATED world).
 *
 * Schema is intentionally close to shwdn2op's BattleSnapshot so we can
 * cross-reference fixtures, but it carries everything the scorer needs.
 */

export type BattlePhase = 'preview' | 'turn' | 'forceSwitch' | 'wait' | 'finished' | 'unknown';

export interface StatTable {
  hp: number;
  atk: number;
  def: number;
  spa: number;
  spd: number;
  spe: number;
}

export interface BoostTable {
  atk?: number;
  def?: number;
  spa?: number;
  spd?: number;
  spe?: number;
  accuracy?: number;
  evasion?: number;
}

export interface MoveInfo {
  id: string;
  name: string;
  pp?: number;
  maxPp?: number;
  disabled?: boolean;
  target?: string;
}

export interface PokemonSnapshot {
  /** stable identifier, e.g. "p1a: Pikachu" */
  ident: string | null;
  /** species id as used by dex, e.g. "pikachu" */
  species: string;
  /** display name (nickname or species) */
  displayName: string;
  level: number;
  gender?: 'M' | 'F' | 'N';
  hp: number;
  maxHp: number;
  hpPercent: number;
  status: string | null;
  fainted: boolean;
  active: boolean;
  revealed: boolean;
  /** known on our side, partially known on opponent side */
  types: string[];
  teraType: string | null;
  terastallized: boolean;
  boosts: BoostTable;
  /** Moves we know about. For the player, all 4. For opponent, only revealed. */
  knownMoves: MoveInfo[];
  /** Best-effort ability id, may be null for unrevealed opponents */
  ability: string | null;
  /** Best-effort item id, may be null for unrevealed opponents */
  item: string | null;
  /** Exact stats — only present for the player's side */
  stats?: StatTable;
}

export interface SideSnapshot {
  slot: 'p1' | 'p2' | 'p3' | 'p4';
  name: string | null;
  isPlayer: boolean;
  active: PokemonSnapshot | null;
  team: PokemonSnapshot[];
  sideConditions: string[];
}

export interface FieldSnapshot {
  weather: string | null;
  terrain: string | null;
  pseudoWeather: string[];
}

export type LegalActionKind = 'move' | 'switch' | 'tera-move' | 'special';

export interface LegalAction {
  id: string;
  kind: LegalActionKind;
  /** Human label shown in the suggestion UI */
  label: string;
  /** For move actions */
  moveId?: string;
  moveName?: string;
  pp?: number;
  disabled?: boolean;
  /** For switch actions: target team index (0-based) */
  switchIndex?: number;
  switchSpecies?: string;
  /** For tera-move: also requires Terastallize, applies to the same move */
  baseMoveId?: string;
}

export interface BattleSnapshot {
  version: string;
  capturedAt: number;
  roomId: string;
  format: string;
  generation: number;
  turn: number;
  phase: BattlePhase;
  player: SideSnapshot;
  opponent: SideSnapshot;
  field: FieldSnapshot;
  legalActions: LegalAction[];
  /** Whether we may Terastallize this turn */
  canTerastallize: boolean;
  /** Last few protocol log lines for context */
  recentLog: string[];
}

export const SNAPSHOT_VERSION = '0.1.0';
