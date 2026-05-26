/**
 * Regression tests for ladder-derived Random Battle principles.
 *
 * Sourced from MichaelderBeste's "The Secret Behind Random Battles"
 * ladder-climb VOD (https://www.youtube.com/watch?v=EJ8AuzleI_0). Each
 * test encodes one strategic principle so future tuning doesn't silently
 * regress them.
 */

import { describe, expect, it } from 'vitest';
import { recommend } from '@/engine/scorer';
import {
  SNAPSHOT_VERSION,
  type BattleSnapshot,
  type PokemonSnapshot,
} from '@/engine/snapshot';

function p(over: Partial<PokemonSnapshot>): PokemonSnapshot {
  return {
    ident: null,
    species: 'pikachu',
    displayName: 'Pikachu',
    level: 80,
    hp: 100,
    maxHp: 100,
    hpPercent: 100,
    status: null,
    fainted: false,
    active: false,
    revealed: true,
    types: [],
    teraType: null,
    terastallized: false,
    boosts: {},
    knownMoves: [],
    ability: null,
    item: null,
    ...over,
  };
}

function emptySnapshot(over: Partial<BattleSnapshot>): BattleSnapshot {
  return {
    version: SNAPSHOT_VERSION,
    capturedAt: 0,
    roomId: 'r',
    format: 'gen9randombattle',
    generation: 9,
    turn: 1,
    phase: 'turn',
    canTerastallize: false,
    recentLog: [],
    field: { weather: null, terrain: null, pseudoWeather: [] },
    player: { slot: 'p1', name: 'p', isPlayer: true, active: null, team: [], sideConditions: [] },
    opponent: { slot: 'p2', name: 'o', isPlayer: false, active: null, team: [], sideConditions: [] },
    legalActions: [],
    ...over,
  };
}

describe('Random Battle principles (MichaelderBeste VOD)', () => {
  /**
   * Principle: defensive Pokemon > offensive Pokemon in RB. The
   * format-specific weight tilt should make hazards and survival
   * matter more in random formats than in OU/Ubers.
   */
  it('Random Battle bias makes hazards score higher than in OU', () => {
    // Forretress vs a benign opponent (Chansey - cannot OHKO). Two
    // options: a damaging move and Stealth Rock. With RB bias,
    // Stealth Rock should score relatively higher than under OU bias.
    const player = p({
      species: 'forretress', displayName: 'Forretress', level: 84,
      hp: 280, maxHp: 280, hpPercent: 100, types: ['Bug', 'Steel'],
      ability: 'sturdy', item: 'leftovers', active: true,
      knownMoves: [
        { id: 'gyroball', name: 'Gyro Ball' },
        { id: 'stealthrock', name: 'Stealth Rock' },
      ],
      stats: { hp: 280, atk: 200, def: 280, spa: 130, spd: 175, spe: 60 },
    });
    const opp = p({
      species: 'chansey', displayName: 'Chansey', level: 80,
      hp: 100, maxHp: 100, hpPercent: 100, types: ['Normal'],
      ability: 'naturalcure', active: true,
      knownMoves: [{ id: 'softboiled', name: 'Soft-Boiled' }],
    });
    const snap = emptySnapshot({
      format: 'gen9randombattle',
      player: { slot: 'p1', name: 'p', isPlayer: true, active: player, team: [player], sideConditions: [] },
      opponent: { slot: 'p2', name: 'o', isPlayer: false, active: opp, team: [opp], sideConditions: [] },
      legalActions: [
        { id: 'move-1', kind: 'move', label: 'Gyro Ball', moveId: 'gyroball', moveName: 'Gyro Ball' },
        { id: 'move-2', kind: 'move', label: 'Stealth Rock', moveId: 'stealthrock', moveName: 'Stealth Rock' },
      ],
    });
    const rbResult = recommend(snap, 'balanced');
    const ouResult = recommend({ ...snap, format: 'gen9ou' }, 'balanced');
    const rbSR = rbResult.ordered.find((a) => a.action.moveName === 'Stealth Rock')!;
    const ouSR = ouResult.ordered.find((a) => a.action.moveName === 'Stealth Rock')!;
    expect(rbSR.score).toBeGreaterThan(ouSR.score);
  });

  /**
   * Principle: hazards win games. Rapid Spin / Defog should rank well
   * above filler moves when our side actually has hazards on it.
   */
  it('Hazard removal (Rapid Spin) is valued more when our side has hazards', () => {
    const player = p({
      species: 'forretress', displayName: 'Forretress', level: 84,
      hp: 200, maxHp: 280, hpPercent: 71, types: ['Bug', 'Steel'],
      ability: 'sturdy', item: 'leftovers', active: true,
      knownMoves: [
        { id: 'rapidspin', name: 'Rapid Spin' },
        { id: 'painsplit', name: 'Pain Split' },
      ],
      stats: { hp: 280, atk: 200, def: 280, spa: 130, spd: 175, spe: 60 },
    });
    // Chansey: non-threatening, so Forretress is not KO'd before
    // attacking — Rapid Spin actually resolves.
    const opp = p({
      species: 'chansey', displayName: 'Chansey', level: 80,
      hp: 100, maxHp: 100, hpPercent: 100, types: ['Normal'],
      ability: 'naturalcure', active: true,
      knownMoves: [{ id: 'softboiled', name: 'Soft-Boiled' }],
    });
    const withHazards = emptySnapshot({
      player: { slot: 'p1', name: 'p', isPlayer: true, active: player, team: [player], sideConditions: ['stealthrock', 'spikes'] },
      opponent: { slot: 'p2', name: 'o', isPlayer: false, active: opp, team: [opp], sideConditions: [] },
      legalActions: [
        { id: 'move-1', kind: 'move', label: 'Rapid Spin', moveId: 'rapidspin', moveName: 'Rapid Spin' },
        { id: 'move-2', kind: 'move', label: 'Pain Split', moveId: 'painsplit', moveName: 'Pain Split' },
      ],
    });
    const noHazards = emptySnapshot({
      ...withHazards,
      player: { ...withHazards.player, sideConditions: [] },
    });
    const withHazResult = recommend(withHazards, 'balanced');
    const noHazResult = recommend(noHazards, 'balanced');
    const withRS = withHazResult.ordered.find((a) => a.action.moveName === 'Rapid Spin')!;
    const noRS = noHazResult.ordered.find((a) => a.action.moveName === 'Rapid Spin')!;
    expect(withRS.score).toBeGreaterThan(noRS.score);
    // And Rapid Spin should rank above filler when hazards are up.
    const withPS = withHazResult.ordered.find((a) => a.action.moveName === 'Pain Split')!;
    expect(withRS.score).toBeGreaterThan(withPS.score);
  });

  /**
   * Principle: paralyzing a boosted faster threat flips the speed tier.
   * Thunder Wave on a +1 sweeper should outrank a passive filler move.
   */
  it('Thunder Wave is highly valued vs a boosted opponent', () => {
    const player = p({
      species: 'chansey', displayName: 'Chansey', level: 80,
      hp: 700, maxHp: 700, hpPercent: 100, types: ['Normal'],
      ability: 'naturalcure', item: 'eviolite', active: true,
      knownMoves: [
        { id: 'thunderwave', name: 'Thunder Wave' },
        { id: 'painsplit', name: 'Pain Split' },
      ],
      stats: { hp: 700, atk: 80, def: 130, spa: 130, spd: 250, spe: 110 },
    });
    // Boosted Dragonite: T-wave on it is canon.
    const opp = p({
      species: 'dragonite', displayName: 'Dragonite', level: 75,
      hp: 100, maxHp: 100, hpPercent: 100, types: ['Dragon', 'Flying'],
      ability: 'multiscale', active: true, status: null,
      boosts: { atk: 1, spe: 1 },
      knownMoves: [{ id: 'dragondance', name: 'Dragon Dance' }],
    });
    const snap = emptySnapshot({
      player: { slot: 'p1', name: 'p', isPlayer: true, active: player, team: [player], sideConditions: [] },
      opponent: { slot: 'p2', name: 'o', isPlayer: false, active: opp, team: [opp], sideConditions: [] },
      legalActions: [
        { id: 'move-1', kind: 'move', label: 'Thunder Wave', moveId: 'thunderwave', moveName: 'Thunder Wave' },
        { id: 'move-2', kind: 'move', label: 'Pain Split', moveId: 'painsplit', moveName: 'Pain Split' },
      ],
    });
    const r = recommend(snap, 'balanced');
    const tw = r.ordered.find((a) => a.action.moveName === 'Thunder Wave')!;
    const ps = r.ordered.find((a) => a.action.moveName === 'Pain Split')!;
    expect(tw.score).toBeGreaterThan(ps.score);
  });

  /**
   * Principle: defensive Tera. Tera Steel on a Grass-type vs Ice moves
   * converts a 2x weakness into a 0.5x resist (4x damage reduction).
   * This is exactly the "Tera Fighting on Brambleghast vs Lucario"
   * scenario in the VOD.
   */
  it('Defensive Tera bonus rewards Tera that cuts incoming damage substantially', () => {
    const player = p({
      species: 'sceptile', displayName: 'Sceptile', level: 84,
      hp: 250, maxHp: 250, hpPercent: 100, types: ['Grass'],
      teraType: 'Steel', terastallized: false,
      ability: 'overgrow', item: 'lifeorb', active: true,
      knownMoves: [
        { id: 'leafblade', name: 'Leaf Blade' },
      ],
      stats: { hp: 250, atk: 200, def: 165, spa: 200, spd: 165, spe: 240 },
    });
    // Articuno: only damage move is Ice Beam (2x SE on Grass, 0.5x on Steel).
    const opp = p({
      species: 'articuno', displayName: 'Articuno', level: 82,
      hp: 100, maxHp: 100, hpPercent: 100, types: ['Ice', 'Flying'],
      ability: 'pressure', active: true,
      knownMoves: [{ id: 'icebeam', name: 'Ice Beam' }],
    });
    const snap = emptySnapshot({
      canTerastallize: true,
      player: { slot: 'p1', name: 'p', isPlayer: true, active: player, team: [player], sideConditions: [] },
      opponent: { slot: 'p2', name: 'o', isPlayer: false, active: opp, team: [opp], sideConditions: [] },
      legalActions: [
        { id: 'move-1', kind: 'move', label: 'Leaf Blade', moveId: 'leafblade', moveName: 'Leaf Blade' },
        { id: 'tera-move-1', kind: 'tera-move', label: 'Leaf Blade (Terastallize)', moveId: 'leafblade', moveName: 'Leaf Blade', baseMoveId: 'leafblade' },
      ],
    });
    const r = recommend(snap, 'balanced');
    const teraVer = r.ordered.find((a) => a.action.kind === 'tera-move')!;
    const noTera = r.ordered.find((a) => a.action.kind === 'move')!;
    // Tera Steel turns Ice Beam (2x SE on Grass) into a 0.5x resist —
    // a 4x damage reduction. The defensive Tera bonus must kick in.
    expect(teraVer.score).toBeGreaterThan(noTera.score);
    expect(teraVer.reasons.some((r) => /Tera cuts incoming/i.test(r))).toBe(true);
  });

  /**
   * Principle: keep momentum. When the active outspeeds and threatens
   * a near-OHKO with a resisted/limited incoming threat, switching is
   * wasteful.
   */
  it('Keep momentum: switching from a winning matchup is penalized', () => {
    // Sceptile (fast Grass attacker) vs Quagsire (4x weak to Grass,
    // its only revealed move is Earthquake which Sceptile shrugs off).
    const player = p({
      species: 'sceptile', displayName: 'Sceptile', level: 84,
      hp: 250, maxHp: 250, hpPercent: 100, types: ['Grass'],
      ability: 'overgrow', item: 'lifeorb', active: true,
      knownMoves: [
        { id: 'leafstorm', name: 'Leaf Storm' },
        { id: 'gigadrain', name: 'Giga Drain' },
      ],
      stats: { hp: 250, atk: 200, def: 165, spa: 240, spd: 165, spe: 280 },
    });
    const opp = p({
      species: 'quagsire', displayName: 'Quagsire', level: 84,
      hp: 100, maxHp: 100, hpPercent: 100, types: ['Water', 'Ground'],
      ability: 'unaware', active: true,
      knownMoves: [{ id: 'earthquake', name: 'Earthquake' }],
    });
    const switchTarget = p({
      species: 'forretress', displayName: 'Forretress', level: 84,
      hp: 280, maxHp: 280, hpPercent: 100, types: ['Bug', 'Steel'],
    });
    const snap = emptySnapshot({
      player: {
        slot: 'p1', name: 'p', isPlayer: true,
        active: player, team: [player, switchTarget], sideConditions: [],
      },
      opponent: { slot: 'p2', name: 'o', isPlayer: false, active: opp, team: [opp], sideConditions: [] },
      legalActions: [
        { id: 'move-1', kind: 'move', label: 'Leaf Storm', moveId: 'leafstorm', moveName: 'Leaf Storm' },
        { id: 'switch-2', kind: 'switch', label: 'Switch to Forretress', switchIndex: 1, switchSpecies: 'forretress' },
      ],
    });
    const r = recommend(snap, 'balanced');
    const attack = r.ordered.find((a) => a.action.moveName === 'Leaf Storm')!;
    const swap = r.ordered.find((a) => a.action.switchSpecies === 'forretress')!;
    expect(attack.score).toBeGreaterThan(swap.score);
    expect(swap.reasons.some((r) => /momentum/i.test(r))).toBe(true);
  });
});
