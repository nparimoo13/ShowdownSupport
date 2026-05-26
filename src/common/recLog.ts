/**
 * Per-battle recommendation log.
 *
 * For every turn we record:
 *  - the relevant battle state (active mons, HP, boosts, revealed moves)
 *  - the engine's top-N scored actions and the reasoning the user saw
 *  - the *outcome* (what move actually happened, HP change, whether the
 *    opponent switched, etc.) which is filled in on the next snapshot
 *
 * The log is stored in chrome.storage.local (sync has a 100 KB cap per
 * item, which a single long battle can blow past). The popup can dump
 * the log as JSON for offline analysis and regression-fixture authoring.
 */

import type { BattleSnapshot, PokemonSnapshot } from '@/engine/snapshot';
import type { Recommendation, ScoredAction } from '@/engine/scorer';

export const REC_LOG_STORAGE_KEY = 'shsupport.recLog';
export const REC_LOG_SCHEMA_VERSION = 1;
/** Hard cap on stored turns so storage doesn't grow without bound. */
const MAX_TURNS = 600;
/** Hard cap on the number of distinct battles kept in the log. */
const MAX_BATTLES = 12;

export interface RecLogPokemonSummary {
  species: string;
  displayName: string;
  level: number;
  hpPercent: number;
  status: string | null;
  ability: string | null;
  item: string | null;
  teraType: string | null;
  terastallized: boolean;
  boosts: PokemonSnapshot['boosts'];
  /** Moves we've seen the Pokemon use, or all 4 for the player. */
  revealedMoves: string[];
  types: string[];
}

export interface RecLogScoredAction {
  label: string;
  kind: string;
  /** For switches, the species we'd swap to. */
  switchSpecies?: string;
  score: number;
  primaryReason: string;
  reasons: string[];
  /** For damaging moves, the engine's max-percent estimate. */
  estDamageMaxPercent?: number;
  /** 0-1 chance of KO under the engine's calc. */
  estKoChance?: number;
  /** For switches: estimated incoming damage from the opposing active. */
  estIncomingPercent?: number;
}

export interface RecLogOutcome {
  /** Move the player picked, or "switch" if they swapped out. */
  playerActed?: string;
  /** Move the opponent actually used. */
  opponentActed?: string;
  /** Did the opponent switch on this turn? */
  opponentSwitched?: boolean;
  /** Did the player switch on this turn? */
  playerSwitched?: boolean;
  /** HP change on player active (negative = took damage). */
  playerHpDeltaPercent?: number;
  /** HP change on opponent active. */
  opponentHpDeltaPercent?: number;
  /** Free-form notes pulled from recentLog ("It's super effective!" etc.). */
  notes?: string[];
}

export interface RecLogEntry {
  roomId: string;
  format: string;
  turn: number;
  phase: BattleSnapshot['phase'];
  capturedAt: number;
  player: RecLogPokemonSummary | null;
  opponent: RecLogPokemonSummary | null;
  field: BattleSnapshot['field'];
  confidence: number;
  caveats: string[];
  topActions: RecLogScoredAction[];
  /** The action the engine ranked first this turn, copied for convenience. */
  recommended: RecLogScoredAction | null;
  outcome?: RecLogOutcome;
}

export interface RecLogStore {
  version: number;
  /** Most recent first. Older entries are pruned past MAX_TURNS. */
  entries: RecLogEntry[];
}

/* ----------------------- snapshot -> log helpers ------------------------- */

function summarizePokemon(mon: PokemonSnapshot | null): RecLogPokemonSummary | null {
  if (!mon) return null;
  return {
    species: mon.species,
    displayName: mon.displayName,
    level: mon.level,
    hpPercent: Number.isFinite(mon.hpPercent) ? Math.round(mon.hpPercent * 10) / 10 : 0,
    status: mon.status,
    ability: mon.ability,
    item: mon.item,
    teraType: mon.teraType,
    terastallized: mon.terastallized,
    boosts: { ...mon.boosts },
    revealedMoves: mon.knownMoves.map((m) => m.name),
    types: [...mon.types],
  };
}

function summarizeScoredAction(scored: ScoredAction): RecLogScoredAction {
  return {
    label: scored.action.label,
    kind: scored.action.kind,
    switchSpecies: scored.action.switchSpecies,
    score: Math.round(scored.score * 100) / 100,
    primaryReason: scored.primaryReason,
    reasons: [...scored.reasons],
    estDamageMaxPercent: scored.damage
      ? Math.round(scored.damage.maxPercent * 10) / 10
      : undefined,
    estKoChance: scored.damage
      ? Math.round(scored.damage.koChance * 100) / 100
      : undefined,
    estIncomingPercent:
      scored.estimatedIncoming !== undefined
        ? Math.round(scored.estimatedIncoming * 10) / 10
        : undefined,
  };
}

export function buildLogEntry(snapshot: BattleSnapshot, recommendation: Recommendation): RecLogEntry {
  const ordered = recommendation.ordered.slice(0, 5).map(summarizeScoredAction);
  return {
    roomId: snapshot.roomId,
    format: snapshot.format,
    turn: snapshot.turn,
    phase: snapshot.phase,
    capturedAt: snapshot.capturedAt,
    player: summarizePokemon(snapshot.player.active),
    opponent: summarizePokemon(snapshot.opponent.active),
    field: snapshot.field,
    confidence: Math.round(recommendation.confidence * 100) / 100,
    caveats: [...recommendation.caveats],
    topActions: ordered,
    recommended: ordered[0] ?? null,
  };
}

/* ----------------------- outcome reconstruction -------------------------- */

const SUPER_EFFECTIVE_RE = /super effective/i;
const NVE_RE = /not very effective/i;
const MISS_RE = /\b(missed|avoided|but it failed)/i;
const CRIT_RE = /critical hit/i;

/**
 * Best-effort diff of two consecutive snapshots to fill the previous
 * entry's outcome. We pull move names from the protocol log and HP
 * changes from the snapshots. Imperfect by design — the protocol log
 * doesn't always include the actor in a parseable form, but it covers
 * the common cases (single damaging move per side).
 */
export function reconstructOutcome(prev: RecLogEntry, curr: BattleSnapshot): RecLogOutcome {
  const outcome: RecLogOutcome = {};
  const notes: string[] = [];

  const prevPlayer = prev.player;
  const prevOpp = prev.opponent;
  const currPlayer = summarizePokemon(curr.player.active);
  const currOpp = summarizePokemon(curr.opponent.active);

  if (prevPlayer && currPlayer && prevPlayer.species !== currPlayer.species) {
    outcome.playerSwitched = true;
    outcome.playerActed = `switch -> ${currPlayer.displayName}`;
  }
  if (prevOpp && currOpp && prevOpp.species !== currOpp.species) {
    outcome.opponentSwitched = true;
  }

  if (prevPlayer && currPlayer && prevPlayer.species === currPlayer.species) {
    outcome.playerHpDeltaPercent =
      Math.round((currPlayer.hpPercent - prevPlayer.hpPercent) * 10) / 10;
  }
  if (prevOpp && currOpp && prevOpp.species === currOpp.species) {
    outcome.opponentHpDeltaPercent =
      Math.round((currOpp.hpPercent - prevOpp.hpPercent) * 10) / 10;
  }

  const moves = scanRecentLog(curr.recentLog, prev, currOpp ?? prevOpp);
  if (moves.playerActed && !outcome.playerActed) outcome.playerActed = moves.playerActed;
  if (moves.opponentActed) outcome.opponentActed = moves.opponentActed;

  for (const line of curr.recentLog) {
    if (SUPER_EFFECTIVE_RE.test(line)) notes.push('super effective');
    if (NVE_RE.test(line)) notes.push('resisted');
    if (MISS_RE.test(line)) notes.push('missed / avoided');
    if (CRIT_RE.test(line)) notes.push('critical hit');
  }
  if (notes.length) outcome.notes = Array.from(new Set(notes));

  return outcome;
}

interface RecentMoves {
  playerActed?: string;
  opponentActed?: string;
}

/**
 * Showdown protocol log lines look like:
 *   "|move|p2a: Vigoroth|Body Slam|p1a: Ursaluna"
 *   "|-damage|p1a: Ursaluna|76/304"
 * We pick out |move| lines and map them to player vs opponent based on
 * which side label appears as the source.
 */
function scanRecentLog(log: string[], prev: RecLogEntry, opp: RecLogPokemonSummary | null): RecentMoves {
  const out: RecentMoves = {};
  const playerName = prev.player?.displayName;
  const opponentName = opp?.displayName ?? prev.opponent?.displayName;
  for (const raw of log) {
    if (!raw.startsWith('|move|')) continue;
    const parts = raw.split('|');
    // parts: ['', 'move', '<side>: <nick>', '<MoveName>', '<target>?']
    const source = parts[2] ?? '';
    const moveName = parts[3] ?? '';
    if (!moveName) continue;
    const sideTag = source.split(':')[0]?.trim();
    if (!sideTag) continue;
    const nick = source.split(':')[1]?.trim() ?? '';
    if (playerName && (nick === playerName || sideTag.startsWith('p2'))) {
      out.playerActed = out.playerActed ?? moveName;
    } else if (opponentName && (nick === opponentName || sideTag.startsWith('p1'))) {
      out.opponentActed = out.opponentActed ?? moveName;
    }
  }
  return out;
}

/* --------------------------- storage layer ------------------------------- */

export async function loadRecLog(): Promise<RecLogStore> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    return { version: REC_LOG_SCHEMA_VERSION, entries: [] };
  }
  const result = await chrome.storage.local.get(REC_LOG_STORAGE_KEY);
  const stored = result[REC_LOG_STORAGE_KEY] as RecLogStore | undefined;
  if (!stored || typeof stored !== 'object') {
    return { version: REC_LOG_SCHEMA_VERSION, entries: [] };
  }
  return {
    version: stored.version ?? REC_LOG_SCHEMA_VERSION,
    entries: Array.isArray(stored.entries) ? stored.entries : [],
  };
}

async function saveRecLog(store: RecLogStore): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  await chrome.storage.local.set({ [REC_LOG_STORAGE_KEY]: store });
}

export async function clearRecLog(): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  await chrome.storage.local.remove(REC_LOG_STORAGE_KEY);
}

/**
 * Append a new entry to the log, optionally filling the outcome on the
 * most recent entry for the same room. Returns the updated store so
 * callers can chain UI updates if desired.
 */
export async function appendLogEntry(
  snapshot: BattleSnapshot,
  recommendation: Recommendation,
): Promise<RecLogStore> {
  const store = await loadRecLog();
  const entry = buildLogEntry(snapshot, recommendation);
  const prev = store.entries.find(
    (e) => e.roomId === snapshot.roomId && (!e.outcome || Object.keys(e.outcome).length === 0),
  );
  if (prev && prev.turn < snapshot.turn) {
    prev.outcome = reconstructOutcome(prev, snapshot);
  }
  // Avoid duplicate consecutive entries (same room+turn) which happen
  // when the bridge re-emits a snapshot without a phase change.
  const head = store.entries[0];
  if (head && head.roomId === entry.roomId && head.turn === entry.turn && head.phase === entry.phase) {
    store.entries[0] = entry;
  } else {
    store.entries.unshift(entry);
  }

  prune(store);
  await saveRecLog(store);
  return store;
}

function prune(store: RecLogStore) {
  if (store.entries.length > MAX_TURNS) {
    store.entries.length = MAX_TURNS;
  }
  const seenRooms: string[] = [];
  store.entries = store.entries.filter((e) => {
    if (seenRooms.includes(e.roomId)) return true;
    if (seenRooms.length >= MAX_BATTLES) return false;
    seenRooms.push(e.roomId);
    return true;
  });
}
