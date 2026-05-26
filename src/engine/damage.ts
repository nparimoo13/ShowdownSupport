/**
 * Thin wrapper around @smogon/calc.
 *
 * Builds `Pokemon`, `Move`, and `Field` objects from our normalized
 * BattleSnapshot + InferredSet, then runs `calculate` and returns a
 * compact `DamageEstimate` with KO chance.
 */

import {
  calculate,
  Field,
  Generations as CalcGenerations,
  Move as CalcMove,
  Pokemon as CalcPokemon,
  Side as CalcSide,
} from '@smogon/calc';
import type { FieldSnapshot, SideSnapshot } from './snapshot';
import type { InferredSet } from './inference';

type CalcGen = ReturnType<typeof CalcGenerations.get>;

function getCalcGen(generation: number): CalcGen {
  const num = Math.min(Math.max(generation, 1), 9) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  return CalcGenerations.get(num);
}

export interface DamageEstimate {
  /** Lowest damage roll (HP points) */
  minDamage: number;
  /** Highest damage roll (HP points) */
  maxDamage: number;
  /** Min damage as % of defender's max HP */
  minPercent: number;
  /** Max damage as % of defender's max HP */
  maxPercent: number;
  /** Fraction of 16 rolls that one-shot the defender given current HP */
  koChance: number;
  /** Whether the move guarantees a KO at minimum roll */
  guaranteedKo: boolean;
  /** Recoil HP as % of attacker max HP at max damage roll (0 if none) */
  recoilPercent: number;
  /** Human-readable description from @smogon/calc */
  description: string;
}

const STATUS_MAP: Record<string, '' | 'psn' | 'tox' | 'par' | 'brn' | 'slp' | 'frz'> = {
  '': '',
  psn: 'psn',
  tox: 'tox',
  par: 'par',
  brn: 'brn',
  slp: 'slp',
  frz: 'frz',
};

function toCalcStatus(s: string | null | undefined): '' | 'psn' | 'tox' | 'par' | 'brn' | 'slp' | 'frz' {
  if (!s) return '';
  return STATUS_MAP[s] ?? '';
}

function capitalize(s: string): string {
  if (!s) return s;
  return s[0].toUpperCase() + s.slice(1).toLowerCase();
}

function calcSideFromConditions(conditions: string[]): CalcSide {
  const ids = new Set(conditions.map((c) => c.toLowerCase().replace(/[^a-z0-9]/g, '')));
  const spikesLayers = conditions.reduce(
    (n, c) => (c.toLowerCase().includes('spikes') && !c.toLowerCase().includes('toxic') ? n + 1 : n),
    0,
  );
  return new CalcSide({
    spikes: Math.min(spikesLayers, 3),
    steelsurge: ids.has('steelsurge'),
    isSR: ids.has('stealthrock'),
    isReflect: ids.has('reflect'),
    isLightScreen: ids.has('lightscreen'),
    isAuroraVeil: ids.has('auroraveil'),
    isTailwind: ids.has('tailwind'),
    isProtected: false,
    isSeeded: false,
    isForesight: false,
    isHelpingHand: false,
    isFlowerGift: false,
    isFriendGuard: false,
    isBattery: false,
    isPowerSpot: false,
    vinelash: false,
    wildfire: false,
    cannonade: false,
    volcalith: false,
  });
}

const WEATHER_MAP: Record<string, string> = {
  raindance: 'Rain',
  primordialsea: 'Heavy Rain',
  sunnyday: 'Sun',
  desolateland: 'Harsh Sunshine',
  sandstorm: 'Sand',
  snow: 'Snow',
  snowscape: 'Snow',
  hail: 'Hail',
  deltastream: 'Strong Winds',
};

const TERRAIN_MAP: Record<string, string> = {
  electricterrain: 'Electric',
  grassyterrain: 'Grassy',
  mistyterrain: 'Misty',
  psychicterrain: 'Psychic',
};

function buildField(field: FieldSnapshot, attackerSide: CalcSide, defenderSide: CalcSide): Field {
  const weatherId = field.weather ? field.weather.toLowerCase().replace(/[^a-z0-9]/g, '') : '';
  const terrainId = field.terrain ? field.terrain.toLowerCase().replace(/[^a-z0-9]/g, '') : '';
  return new Field({
    gameType: 'Singles',
    weather: (WEATHER_MAP[weatherId] ?? undefined) as never,
    terrain: (TERRAIN_MAP[terrainId] ?? undefined) as never,
    attackerSide,
    defenderSide,
  });
}

function toCalcId(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Resolve a calc-friendly species name with a cosmetic-forme fallback.
 *
 * `@smogon/calc`'s dex doesn't list every cosmetic forme (Sawsbuck-Winter,
 * Vivillon-Meadow, Polteageist-Antique, Shellos-East, etc.). The dex's
 * `species.get` is also strict about id-casing — it only matches the
 * lowercase toID form. We normalize, try the exact id, and on miss strip
 * the rightmost hyphenated segment until we hit the base species, which
 * shares the cosmetic forme's stats and types.
 */
function resolveSpeciesName(gen: CalcGen, set: InferredSet): string {
  const preferred = set.speciesName || capitalize(set.species);
  if (gen.species.get(toCalcId(preferred) as never)) return preferred;
  // Try stripping hyphenated formes one at a time from the right.
  const ascii = preferred.replace(/[^A-Za-z0-9-]/g, '');
  const parts = ascii.split('-');
  while (parts.length > 1) {
    parts.pop();
    const candidate = parts.join('-');
    if (gen.species.get(toCalcId(candidate) as never)) return candidate;
  }
  return preferred;
}

/**
 * @smogon/calc stores ability/item lookups by display name. Passing the
 * normalized id ("lifeorb") silently fails — the calc keeps the string
 * but never applies the modifier. We resolve the canonical name via the
 * calc's own dex and fall back to a hard-coded common-name map for the
 * few entries the dex misses.
 */
function resolveItemName(gen: CalcGen, item: string | null | undefined): string | undefined {
  if (!item) return undefined;
  const id = toCalcId(item);
  if (!id) return undefined;
  const entry = (gen as unknown as { items: { get(id: string): { name?: string } | undefined } }).items.get(id);
  if (entry?.name) return entry.name;
  return COMMON_ITEM_NAMES[id] ?? item;
}

function resolveAbilityName(gen: CalcGen, ability: string | null | undefined): string | undefined {
  if (!ability) return undefined;
  const id = toCalcId(ability);
  if (!id || id === 'noability') return undefined;
  const entry = (gen as unknown as { abilities: { get(id: string): { name?: string } | undefined } }).abilities.get(id);
  if (entry?.name) return entry.name;
  return COMMON_ABILITY_NAMES[id] ?? ability;
}

/** Hand-written fallbacks for cases where the calc dex misses an entry. */
const COMMON_ITEM_NAMES: Record<string, string> = {
  lifeorb: 'Life Orb',
  choiceband: 'Choice Band',
  choicespecs: 'Choice Specs',
  choicescarf: 'Choice Scarf',
  assaultvest: 'Assault Vest',
  heavydutyboots: 'Heavy-Duty Boots',
  leftovers: 'Leftovers',
  airballoon: 'Air Balloon',
  focussash: 'Focus Sash',
  rockyhelmet: 'Rocky Helmet',
};

const COMMON_ABILITY_NAMES: Record<string, string> = {
  sapsipper: 'Sap Sipper',
  liquidooze: 'Liquid Ooze',
  thickfat: 'Thick Fat',
  airlock: 'Air Lock',
};

function buildPokemon(gen: CalcGen, set: InferredSet, _isAttacker: boolean): CalcPokemon {
  const speciesName = resolveSpeciesName(gen, set);
  const overrides: Record<string, unknown> = {};
  if (set.exactStats) {
    // Override the computed stats by adjusting base stats. The calc derives
    // stats from base + IV + EV + nature; the safest way to inject exact
    // values is via the `overrides.baseStats` channel.
    overrides.baseStats = {
      hp: Math.max(1, Math.round(((set.maxHp - set.level - 10) * 100) / set.level - 31 - Math.floor(set.evs.hp / 4)) / 2),
      atk: deriveBaseStat(set.exactStats.atk, set.level, set.evs.atk),
      def: deriveBaseStat(set.exactStats.def, set.level, set.evs.def),
      spa: deriveBaseStat(set.exactStats.spa, set.level, set.evs.spa),
      spd: deriveBaseStat(set.exactStats.spd, set.level, set.evs.spd),
      spe: deriveBaseStat(set.exactStats.spe, set.level, set.evs.spe),
    };
  }
  const pokemon = new CalcPokemon(gen, speciesName, {
    level: set.level,
    ability: resolveAbilityName(gen, set.ability) as never,
    item: resolveItemName(gen, set.item) as never,
    nature: set.nature,
    ivs: set.ivs,
    evs: set.evs,
    boosts: set.boosts as Record<string, number>,
    status: toCalcStatus(set.status),
    teraType: set.terastallized && set.teraType ? (capitalize(set.teraType) as never) : undefined,
    moves: set.moves,
    ...(Object.keys(overrides).length ? { overrides: overrides as never } : {}),
  });

  // Always derive current HP from the percent against the calc-resolved
  // real maxHp. Passing the snapshot's `hp` directly was a major source
  // of bugs: for opponents the snapshot reports HP in percent (maxHp=100)
  // so curHP would be e.g. 53 against a real 304 HP Pokemon — making
  // every weak roll above 53 register as a guaranteed KO.
  const realMax = pokemon.maxHP();
  const curHp = Math.max(1, Math.round((realMax * set.hpPercent) / 100));
  (pokemon as unknown as { originalCurHP: number }).originalCurHP = curHp;
  return pokemon;
}

/** Inverse of the standard stat formula assuming neutral nature and 31 IVs. */
function deriveBaseStat(stat: number, level: number, ev: number): number {
  const evComponent = Math.floor(ev / 4);
  // stat = floor(((2*base + 31 + evComponent) * level) / 100) + 5
  const base = (((stat - 5) * 100) / level - 31 - evComponent) / 2;
  return Math.max(1, Math.round(base));
}

export interface CalcContext {
  generation: number;
  attacker: InferredSet;
  defender: InferredSet;
  field: FieldSnapshot;
  attackerSide: SideSnapshot;
  defenderSide: SideSnapshot;
}

export type MoveAnalysis =
  | { kind: 'damage'; damage: DamageEstimate }
  | { kind: 'status'; moveName: string }
  | { kind: 'error'; moveName: string; basePower: number; category: string };

/**
 * Run @smogon/calc against the given context. Returns a discriminated
 * union so callers can tell apart real status moves, real damage, and
 * calc failures (where we know the move would have done damage but the
 * dex was missing data — e.g. cosmetic formes).
 */
export function analyzeMove(ctx: CalcContext, moveName: string, opts?: { tera?: boolean }): MoveAnalysis {
  const gen = getCalcGen(ctx.generation);
  let move: CalcMove | null = null;
  try {
    move = new CalcMove(gen, moveName);
    if (move.category === 'Status') return { kind: 'status', moveName };
  } catch {
    // Move lookup failed — treat as status (probably a typo or new move).
    return { kind: 'status', moveName };
  }

  try {
    const attackerSide = calcSideFromConditions(ctx.attackerSide.sideConditions);
    const defenderSide = calcSideFromConditions(ctx.defenderSide.sideConditions);
    const field = buildField(ctx.field, attackerSide, defenderSide);
    const attackerSet = opts?.tera && ctx.attacker.teraType
      ? { ...ctx.attacker, terastallized: true }
      : ctx.attacker;
    const attacker = buildPokemon(gen, attackerSet, true);
    const defender = buildPokemon(gen, ctx.defender, false);

    const result = calculate(gen, attacker, defender, move, field);
    return { kind: 'damage', damage: summarizeResult(result, move) };
  } catch (err) {
    console.warn('[ShowdownSupport scorer] calc failed', moveName, err);
    return {
      kind: 'error',
      moveName,
      basePower: move.bp,
      category: move.category,
    };
  }
}

/** Legacy facade for code paths that only care about damage. */
export function estimateDamage(ctx: CalcContext, moveName: string, opts?: { tera?: boolean }): DamageEstimate | null {
  const analysis = analyzeMove(ctx, moveName, opts);
  return analysis.kind === 'damage' ? analysis.damage : null;
}

function summarizeResult(result: ReturnType<typeof calculate>, move: CalcMove): DamageEstimate {
  const damageRaw = result.damage;
  const rolls = flattenDamage(damageRaw);
  const defenderMaxHp = result.defender.maxHP();
  const defenderCurHp = result.defender.curHP();

  const minDamage = rolls.length ? rolls[0] : 0;
  const maxDamage = rolls.length ? rolls[rolls.length - 1] : 0;
  const koHits = rolls.filter((r) => r >= defenderCurHp).length;
  const koChance = rolls.length ? koHits / rolls.length : 0;
  const guaranteedKo = rolls.length > 0 && rolls[0] >= defenderCurHp;
  const description = (() => {
    try {
      return result.desc();
    } catch {
      return '';
    }
  })();
  const attackerMaxHp = result.attacker.maxHP();
  let recoilPercent = 0;
  if (move.recoil) {
    const [num, denom] = move.recoil;
    if (denom > 0) {
      recoilPercent = ((maxDamage * num) / denom / attackerMaxHp) * 100;
    }
  }
  if (move.struggleRecoil) recoilPercent = Math.max(recoilPercent, 25);
  if (move.mindBlownRecoil) recoilPercent = Math.max(recoilPercent, 50);
  if (move.hasCrashDamage) recoilPercent = Math.max(recoilPercent, 25);
  return {
    minDamage,
    maxDamage,
    minPercent: defenderMaxHp ? (minDamage / defenderMaxHp) * 100 : 0,
    maxPercent: defenderMaxHp ? (maxDamage / defenderMaxHp) * 100 : 0,
    koChance,
    guaranteedKo,
    recoilPercent,
    description,
  };
}

function flattenDamage(damage: number | number[] | number[][]): number[] {
  if (typeof damage === 'number') return [damage];
  if (Array.isArray(damage)) {
    if (damage.length === 0) return [];
    if (typeof damage[0] === 'number') return [...(damage as number[])].sort((a, b) => a - b);
    // Multi-hit / fixed-damage moves return number[][]
    const sums = (damage as number[][]).map((rolls) => rolls.reduce((a, b) => a + b, 0));
    return sums.sort((a, b) => a - b);
  }
  return [];
}
