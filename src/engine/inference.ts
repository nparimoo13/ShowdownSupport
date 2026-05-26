/**
 * Opponent set inference.
 *
 * The player's side comes from the server-sent request and is fully exact
 * (stats, moves, item, ability). The opponent side is partial — we know
 * species + level + revealed moves/ability/item and must fill the rest to
 * feed @smogon/calc.
 *
 * Strategy:
 *   - Random Battles (Gen 9): every set is generated with EVs of 85 across
 *     the board and a neutral nature. Stats are fully determined by
 *     species + level.
 *   - Other singles formats: use a "competitive default" — max EVs in the
 *     species's better offensive stat, 252 Speed, neutral or boosting
 *     nature. Future work: swap in Smogon usage stats.
 *   - Unknown ability: pick the species's first listed ability.
 *   - Unknown item: default to Leftovers.
 *
 * Every inferred field is labelled so the UI can warn the user when
 * recommendations rely on heavy inference.
 */

import { Generations, type Generation, type StatsTable } from '@pkmn/data';
import { Dex } from '@pkmn/dex';
import type { PokemonSnapshot } from './snapshot';

const gens = new Generations(Dex);

export interface InferredSet {
  /** Normalized id, e.g. "sawsbuckwinter" */
  species: string;
  /** Display form with hyphens, e.g. "Sawsbuck-Winter". Calc-friendly. */
  speciesName: string;
  level: number;
  hp: number;
  maxHp: number;
  /**
   * Current HP as a percent of max (0-100). Always trustworthy whether
   * we know absolute HP or not. The damage wrapper uses this to set the
   * calc Pokemon's curHP *after* the real species maxHp is known, which
   * is the only correct way to compute KO probability against opponents
   * whose absolute HP we never see.
   */
  hpPercent: number;
  status: PokemonSnapshot['status'];
  ability: string;
  item: string | null;
  teraType: string | null;
  terastallized: boolean;
  nature: string;
  evs: StatsTable;
  ivs: StatsTable;
  /** Known + likely moves. Revealed moves first. */
  moves: string[];
  boosts: PokemonSnapshot['boosts'];
  types: string[];
  /** Exact stats for the player side; undefined for the opponent. */
  exactStats?: StatsTable;
  /** 0-1, how much of the set was directly observed vs inferred */
  confidence: number;
  inferred: {
    ability: boolean;
    item: boolean;
    nature: boolean;
    evs: boolean;
    moves: boolean;
  };
}

function clampPercent(p: number): number {
  if (!Number.isFinite(p)) return 100;
  return Math.max(0, Math.min(100, p));
}

const NEUTRAL_EVS: StatsTable = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
const FULL_IVS: StatsTable = { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 };
const RANDOM_BATTLE_EVS: StatsTable = { hp: 85, atk: 85, def: 85, spa: 85, spd: 85, spe: 85 };

function isRandomFormat(format: string): boolean {
  return /random/i.test(format);
}

function getGen(generation: number): Generation {
  const num = Math.min(Math.max(generation, 1), 9);
  return gens.get(num);
}

function normalizeId(name: string | null | undefined): string {
  if (!name) return '';
  return String(name).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function chooseAbility(
  gen: Generation,
  speciesId: string,
  revealed: string | null,
): { ability: string; inferred: boolean } {
  if (revealed) return { ability: revealed, inferred: false };
  const species = gen.species.get(speciesId);
  if (!species) return { ability: 'noability', inferred: true };
  const fallback = species.abilities[0] ?? species.abilities.H ?? 'noability';
  return { ability: normalizeId(fallback as string), inferred: true };
}

function isPhysical(gen: Generation, speciesId: string): boolean {
  const species = gen.species.get(speciesId);
  if (!species) return true;
  return species.baseStats.atk >= species.baseStats.spa;
}

function chooseNature(physical: boolean, format: string): { nature: string; inferred: boolean } {
  if (isRandomFormat(format)) return { nature: 'Hardy', inferred: false };
  return { nature: physical ? 'Jolly' : 'Timid', inferred: true };
}

function chooseEvs(physical: boolean, format: string): { evs: StatsTable; inferred: boolean } {
  if (isRandomFormat(format)) return { evs: { ...RANDOM_BATTLE_EVS }, inferred: false };
  const evs: StatsTable = { ...NEUTRAL_EVS, hp: 4, spe: 252 };
  if (physical) evs.atk = 252;
  else evs.spa = 252;
  return { evs, inferred: true };
}

/**
 * Pick a plausible item when the opponent's is unknown.
 *
 * In Random Battle and competitive singles, offensive Pokemon typically
 * hold Life Orb / Choice Band / Choice Specs (all damage multipliers),
 * while bulky ones hold Leftovers / Heavy-Duty Boots. Defaulting unknown
 * offensive opponents to Leftovers makes the heuristic blind to a huge
 * fraction of real-world damage. We pick Life Orb (1.3x damage, modest
 * recoil) as the conservative offensive default — close to Band/Specs
 * worst case but doesn't lock the user into one move.
 */
function chooseItem(
  gen: Generation,
  speciesId: string,
  revealed: string | null,
  _format: string,
): { item: string | null; inferred: boolean } {
  if (revealed !== null) return { item: revealed || null, inferred: false };
  const species = gen.species.get(speciesId);
  if (!species) return { item: 'lifeorb', inferred: true };
  const { atk, spa, hp, def, spd } = species.baseStats;
  const offense = Math.max(atk, spa);
  const bulk = hp + (def + spd) / 2;
  if (offense >= 100 || offense > bulk * 0.45) {
    return { item: 'lifeorb', inferred: true };
  }
  return { item: 'leftovers', inferred: true };
}

/**
 * Strong, generic STAB moves per type used as worst-case placeholders
 * when the opponent has revealed fewer than four moves. We carry both a
 * physical and a special option per type and pick whichever the species
 * is more likely to run, biased by its higher offensive stat and any
 * observed offensive boost.
 *
 * Picked to reflect typical Random Battle / competitive sets so worst-
 * case incoming-damage estimates stay realistic.
 */
const STAB_PHYSICAL: Record<string, string> = {
  normal: 'Body Slam',
  fire: 'Flare Blitz',
  water: 'Liquidation',
  electric: 'Wild Charge',
  grass: 'Wood Hammer',
  ice: 'Icicle Crash',
  fighting: 'Close Combat',
  poison: 'Gunk Shot',
  ground: 'Earthquake',
  flying: 'Brave Bird',
  psychic: 'Zen Headbutt',
  bug: 'U-turn',
  rock: 'Stone Edge',
  ghost: 'Poltergeist',
  dragon: 'Outrage',
  dark: 'Knock Off',
  steel: 'Iron Head',
  fairy: 'Play Rough',
};

const STAB_SPECIAL: Record<string, string> = {
  normal: 'Hyper Voice',
  fire: 'Fire Blast',
  water: 'Hydro Pump',
  electric: 'Thunderbolt',
  grass: 'Leaf Storm',
  ice: 'Ice Beam',
  fighting: 'Focus Blast',
  poison: 'Sludge Bomb',
  ground: 'Earth Power',
  flying: 'Hurricane',
  psychic: 'Psychic',
  bug: 'Bug Buzz',
  rock: 'Power Gem',
  ghost: 'Shadow Ball',
  dragon: 'Draco Meteor',
  dark: 'Dark Pulse',
  steel: 'Flash Cannon',
  fairy: 'Moonblast',
};

/** Returns 'physical' | 'special' | 'mixed' bias for a species. */
function offensiveBias(
  gen: Generation,
  speciesId: string,
  boosts: PokemonSnapshot['boosts'],
): 'physical' | 'special' | 'mixed' {
  const species = gen.species.get(speciesId);
  const atkBoost = boosts.atk ?? 0;
  const spaBoost = boosts.spa ?? 0;
  if (atkBoost > 0 && atkBoost > spaBoost) return 'physical';
  if (spaBoost > 0 && spaBoost > atkBoost) return 'special';
  if (!species) return 'mixed';
  const atk = species.baseStats.atk;
  const spa = species.baseStats.spa;
  if (atk - spa >= 20) return 'physical';
  if (spa - atk >= 20) return 'special';
  return 'mixed';
}

function inferMoves(
  gen: Generation,
  speciesId: string,
  revealed: string[],
  boosts: PokemonSnapshot['boosts'],
  desiredCount = 4,
): { moves: string[]; inferred: boolean } {
  const seen = new Set(revealed.map(normalizeId));
  const out: string[] = [...revealed];
  if (out.length >= desiredCount) {
    return { moves: out.slice(0, desiredCount), inferred: false };
  }

  const species = gen.species.get(speciesId);
  if (!species) return { moves: out, inferred: true };

  const bias = offensiveBias(gen, speciesId, boosts);
  for (const typeRaw of species.types as string[]) {
    const type = typeRaw.toLowerCase();
    const phys = STAB_PHYSICAL[type];
    const spec = STAB_SPECIAL[type];
    const order: string[] = [];
    if (bias === 'physical') {
      // Clearly physical species: ignore the special placeholder for
      // this type. Padding both directions caused Magmortar (SpA-biased
      // monotype Fire) to be modeled with Flare Blitz, dramatically
      // overstating its incoming damage vs neutral defenders.
      if (phys) order.push(phys);
    } else if (bias === 'special') {
      if (spec) order.push(spec);
    } else {
      // Mixed attackers: include both so the worst-case damage probe
      // sees the highest realistic hit.
      if (phys) order.push(phys);
      if (spec) order.push(spec);
    }
    for (const placeholder of order) {
      const id = normalizeId(placeholder);
      if (!seen.has(id) && out.length < desiredCount) {
        out.push(placeholder);
        seen.add(id);
      }
    }
  }
  return { moves: out, inferred: true };
}

function makeInferredSet(snapshot: PokemonSnapshot, format: string, generation: number, isPlayer: boolean): InferredSet {
  const gen = getGen(generation);
  const species = gen.species.get(snapshot.species);
  const physical = isPhysical(gen, snapshot.species);

  // Player: always trust the server. Opponent: fall back to defaults.
  const abilityChoice = isPlayer
    ? { ability: snapshot.ability ?? 'noability', inferred: false }
    : chooseAbility(gen, snapshot.species, snapshot.ability);
  const itemChoice = isPlayer
    ? { item: snapshot.item, inferred: false }
    : chooseItem(gen, snapshot.species, snapshot.item, format);
  const natureChoice = isPlayer
    ? { nature: 'Hardy', inferred: false }
    : chooseNature(physical, format);
  const evsChoice = isPlayer
    ? { evs: isRandomFormat(format) ? { ...RANDOM_BATTLE_EVS } : { ...NEUTRAL_EVS }, inferred: false }
    : chooseEvs(physical, format);
  const movesChoice = isPlayer
    ? { moves: snapshot.knownMoves.map((m) => m.name), inferred: false }
    : inferMoves(gen, snapshot.species, snapshot.knownMoves.map((m) => m.name), snapshot.boosts);

  const inferredFlags = isPlayer
    ? { ability: false, item: false, nature: false, evs: false, moves: false }
    : {
        ability: abilityChoice.inferred,
        item: itemChoice.inferred,
        nature: natureChoice.inferred,
        evs: evsChoice.inferred,
        moves: movesChoice.inferred,
      };
  const inferredCount = Object.values(inferredFlags).filter(Boolean).length;
  const confidence = 1 - inferredCount / Object.keys(inferredFlags).length;

  const hpPercent = clampPercent(
    snapshot.hpPercent || (snapshot.maxHp > 0 ? (snapshot.hp / snapshot.maxHp) * 100 : 100),
  );

  return {
    species: snapshot.species,
    speciesName: snapshot.displayName || snapshot.species,
    level: snapshot.level,
    hp: snapshot.hp,
    maxHp: snapshot.maxHp,
    hpPercent,
    status: snapshot.status,
    ability: abilityChoice.ability,
    item: itemChoice.item,
    teraType: snapshot.teraType,
    terastallized: snapshot.terastallized,
    nature: natureChoice.nature,
    evs: evsChoice.evs,
    ivs: { ...FULL_IVS },
    moves: movesChoice.moves,
    boosts: snapshot.boosts,
    types: snapshot.types.length ? snapshot.types : (species?.types as string[] | undefined) ?? [],
    exactStats: isPlayer && snapshot.stats ? { ...snapshot.stats } : undefined,
    confidence,
    inferred: inferredFlags,
  };
}

export function inferOpponent(snapshot: PokemonSnapshot, format: string, generation: number): InferredSet {
  return makeInferredSet(snapshot, format, generation, false);
}

export function exactPlayer(snapshot: PokemonSnapshot, format: string, generation: number): InferredSet {
  return makeInferredSet(snapshot, format, generation, true);
}
