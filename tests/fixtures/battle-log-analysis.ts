/**
 * Reconstructions of the critical decision points from a real Gen 9
 * Random Battle the user lost (ManBunMenace123 vs cghfdtykbh).
 *
 * Each fixture freezes one turn so we can run `recommend()` against it
 * and compare the heuristic's pick to what the opponent actually did.
 *
 * Random Battle uses ~85 EVs across the board, Hardy nature, level
 * varies by species power tier. Levels here match the log when stated,
 * or use typical Gen 9 RB levels when not (Reshiram L75, Eelektross L84,
 * Goodra L80, etc.).
 */

import { SNAPSHOT_VERSION, type BattleSnapshot, type PokemonSnapshot } from '@/engine/snapshot';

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

/**
 * Turn 1: Malamar (just Terastallized into Steel) vs Hatterene (just
 * switched in by opponent). Malamar's revealed moves are Psycho Cut,
 * Knock Off, plus standard Random Battle Malamar kit. Hatterene is
 * Psychic/Fairy — Psycho Cut is NVE (0.5x vs Psychic), Knock Off is SE
 * (Dark 2x vs Psychic).
 */
export const turn1_malamarVsHatterene: BattleSnapshot = {
  version: SNAPSHOT_VERSION,
  capturedAt: 0,
  roomId: 'battle-gen9rb-1',
  format: 'gen9randombattle',
  generation: 9,
  turn: 1,
  phase: 'turn',
  canTerastallize: false,
  recentLog: [],
  field: { weather: null, terrain: null, pseudoWeather: [] },
  player: {
    slot: 'p2',
    name: 'ManBunMenace123',
    isPlayer: true,
    sideConditions: [],
    active: p({
      species: 'malamar',
      displayName: 'Malamar',
      level: 84,
      hp: 274,
      maxHp: 274,
      types: ['Steel'],
      teraType: 'Steel',
      terastallized: true,
      knownMoves: [
        { id: 'psychocut', name: 'Psycho Cut' },
        { id: 'knockoff', name: 'Knock Off' },
        { id: 'foulplay', name: 'Foul Play' },
        { id: 'superpower', name: 'Superpower' },
      ],
      ability: 'contrary',
      item: 'leftovers',
      active: true,
      stats: { hp: 274, atk: 230, def: 218, spa: 184, spd: 218, spe: 195 },
    }),
    team: [
      p({
        species: 'malamar', displayName: 'Malamar', level: 84,
        hp: 274, maxHp: 274, types: ['Steel'], teraType: 'Steel', terastallized: true,
        knownMoves: [
          { id: 'psychocut', name: 'Psycho Cut' },
          { id: 'knockoff', name: 'Knock Off' },
          { id: 'foulplay', name: 'Foul Play' },
          { id: 'superpower', name: 'Superpower' },
        ],
        ability: 'contrary', item: 'leftovers', active: true,
        stats: { hp: 274, atk: 230, def: 218, spa: 184, spd: 218, spe: 195 },
      }),
      p({ species: 'sawsbuckwinter', displayName: 'Sawsbuck-Winter', level: 88, hp: 285, maxHp: 285, types: ['Normal', 'Ice'] }),
      p({ species: 'swalot', displayName: 'Swalot', level: 88, hp: 333, maxHp: 333, types: ['Poison'] }),
      p({ species: 'eelektross', displayName: 'Eelektross', level: 84, hp: 308, maxHp: 308, types: ['Electric'] }),
      p({ species: 'leavanny', displayName: 'Leavanny', level: 84, hp: 269, maxHp: 269, types: ['Bug', 'Grass'] }),
      p({ species: 'goodra', displayName: 'Goodra', level: 80, hp: 264, maxHp: 264, types: ['Dragon'] }),
    ],
  },
  opponent: {
    slot: 'p1', name: 'cghfdtykbh', isPlayer: false, sideConditions: [],
    active: p({
      species: 'hatterene', displayName: 'Hatterene', level: 84,
      hp: 277, maxHp: 277, types: ['Psychic', 'Fairy'],
      knownMoves: [],
      ability: null, item: null, active: true,
    }),
    team: [
      p({ species: 'vileplume', displayName: 'Vileplume', level: 84, types: ['Grass', 'Poison'] }),
      p({ species: 'hatterene', displayName: 'Hatterene', level: 84, hp: 277, maxHp: 277, types: ['Psychic', 'Fairy'], active: true }),
    ],
  },
  legalActions: [
    { id: 'move-1', kind: 'move', label: 'Psycho Cut', moveId: 'psychocut', moveName: 'Psycho Cut', pp: 32 },
    { id: 'move-2', kind: 'move', label: 'Knock Off', moveId: 'knockoff', moveName: 'Knock Off', pp: 32 },
    { id: 'move-3', kind: 'move', label: 'Foul Play', moveId: 'foulplay', moveName: 'Foul Play', pp: 24 },
    { id: 'move-4', kind: 'move', label: 'Superpower', moveId: 'superpower', moveName: 'Superpower', pp: 8 },
    { id: 'switch-2', kind: 'switch', label: 'Switch to Sawsbuck', switchIndex: 1, switchSpecies: 'sawsbuckwinter' },
  ],
};

/**
 * Turn 6 (actually turn 5 in log — Sawsbuck switched to Swalot): Vileplume
 * is active on opponent's side. Swalot has STAB Sludge Bomb (1x neutral
 * on Grass/Poison via 2x Grass * 0.5x Poison) and Earthquake (2x on
 * Poison). EQ should win on raw damage. Heuristic recommended Sludge
 * Bomb per the user.
 *
 * The opponent's Vileplume reveals: Sludge Bomb (used previous turn).
 */
export const turn6_swalotVsVileplume: BattleSnapshot = {
  version: SNAPSHOT_VERSION, capturedAt: 0, roomId: 'battle-gen9rb-1',
  format: 'gen9randombattle', generation: 9, turn: 6, phase: 'turn',
  canTerastallize: false, recentLog: [],
  field: { weather: null, terrain: null, pseudoWeather: [] },
  player: {
    slot: 'p2', name: 'ManBunMenace123', isPlayer: true, sideConditions: [],
    active: p({
      species: 'swalot', displayName: 'Swalot', level: 88,
      hp: 280, maxHp: 333, types: ['Poison'],
      knownMoves: [
        { id: 'sludgebomb', name: 'Sludge Bomb' },
        { id: 'earthquake', name: 'Earthquake' },
        { id: 'icebeam', name: 'Ice Beam' },
        { id: 'painsplit', name: 'Pain Split' },
      ],
      ability: 'liquidooze', item: 'leftovers', active: true,
      stats: { hp: 333, atk: 198, def: 198, spa: 198, spd: 198, spe: 121 },
    }),
    team: [
      p({ species: 'malamar', displayName: 'Malamar', fainted: true, hp: 0, maxHp: 274 }),
      p({ species: 'sawsbuckwinter', displayName: 'Sawsbuck-Winter', level: 88, hp: 213, maxHp: 285, types: ['Normal', 'Ice'] }),
      p({
        species: 'swalot', displayName: 'Swalot', level: 88,
        hp: 280, maxHp: 333, types: ['Poison'],
        knownMoves: [
          { id: 'sludgebomb', name: 'Sludge Bomb' },
          { id: 'earthquake', name: 'Earthquake' },
          { id: 'icebeam', name: 'Ice Beam' },
          { id: 'painsplit', name: 'Pain Split' },
        ],
        ability: 'liquidooze', item: 'leftovers', active: true,
        stats: { hp: 333, atk: 198, def: 198, spa: 198, spd: 198, spe: 121 },
      }),
      p({ species: 'eelektross', displayName: 'Eelektross', level: 84, hp: 308, maxHp: 308, types: ['Electric'] }),
      p({ species: 'leavanny', displayName: 'Leavanny', level: 84, hp: 269, maxHp: 269, types: ['Bug', 'Grass'] }),
      p({ species: 'goodra', displayName: 'Goodra', level: 80, hp: 264, maxHp: 264, types: ['Dragon'] }),
    ],
  },
  opponent: {
    slot: 'p1', name: 'cghfdtykbh', isPlayer: false, sideConditions: [],
    active: p({
      species: 'vileplume', displayName: 'Vileplume', level: 84,
      hp: 277, maxHp: 277, types: ['Grass', 'Poison'],
      knownMoves: [{ id: 'sludgebomb', name: 'Sludge Bomb' }],
      ability: null, item: null, active: true,
    }),
    team: [
      p({ species: 'vileplume', displayName: 'Vileplume', level: 84, hp: 277, maxHp: 277, types: ['Grass', 'Poison'], active: true,
          knownMoves: [{ id: 'sludgebomb', name: 'Sludge Bomb' }] }),
      p({ species: 'hatterene', displayName: 'Hatterene', fainted: true, hp: 0, maxHp: 277, types: ['Psychic', 'Fairy'] }),
    ],
  },
  legalActions: [
    { id: 'move-1', kind: 'move', label: 'Sludge Bomb', moveId: 'sludgebomb', moveName: 'Sludge Bomb', pp: 16 },
    { id: 'move-2', kind: 'move', label: 'Earthquake', moveId: 'earthquake', moveName: 'Earthquake', pp: 16 },
    { id: 'move-3', kind: 'move', label: 'Ice Beam', moveId: 'icebeam', moveName: 'Ice Beam', pp: 16 },
    { id: 'move-4', kind: 'move', label: 'Pain Split', moveId: 'painsplit', moveName: 'Pain Split', pp: 32 },
    { id: 'switch-2', kind: 'switch', label: 'Switch to Sawsbuck', switchIndex: 1, switchSpecies: 'sawsbuckwinter' },
    { id: 'switch-4', kind: 'switch', label: 'Switch to Eelektross', switchIndex: 3, switchSpecies: 'eelektross' },
    { id: 'switch-5', kind: 'switch', label: 'Switch to Leavanny', switchIndex: 4, switchSpecies: 'leavanny' },
    { id: 'switch-6', kind: 'switch', label: 'Switch to Goodra', switchIndex: 5, switchSpecies: 'goodra' },
  ],
};

/**
 * Turn 11 — the critical moment. Sawsbuck at low HP vs Reshiram that
 * just used Dragon Dance (+1 Atk, +1 Spe). Sawsbuck is 4x weak to Fire,
 * so switching out is mandatory. Question is *to what*. The user picked
 * Eelektross per the heuristic, and Reshiram OHKO'd it over two turns
 * with Flare Blitz + Outrage. Goodra (Dragon, 0.5x Fire, 0.5x Dragon)
 * is the correct switch-in.
 */
export const turn11_switchVsBoostedReshiram: BattleSnapshot = {
  version: SNAPSHOT_VERSION, capturedAt: 0, roomId: 'battle-gen9rb-1',
  format: 'gen9randombattle', generation: 9, turn: 11, phase: 'turn',
  canTerastallize: false, recentLog: [],
  field: { weather: null, terrain: null, pseudoWeather: [] },
  player: {
    slot: 'p2', name: 'ManBunMenace123', isPlayer: true, sideConditions: [],
    active: p({
      species: 'sawsbuckwinter', displayName: 'Sawsbuck-Winter', level: 88,
      hp: 60, maxHp: 285, hpPercent: 21, types: ['Normal', 'Ice'],
      knownMoves: [
        { id: 'highhorsepower', name: 'High Horsepower' },
        { id: 'doubleedge', name: 'Double-Edge' },
        { id: 'hornleech', name: 'Horn Leech' },
        { id: 'swordsdance', name: 'Swords Dance' },
      ],
      ability: 'sapsipper', item: 'lifeorb', active: true,
      stats: { hp: 285, atk: 269, def: 192, spa: 165, spd: 174, spe: 218 },
    }),
    team: [
      p({ species: 'malamar', displayName: 'Malamar', fainted: true, hp: 0, maxHp: 274 }),
      p({
        species: 'sawsbuckwinter', displayName: 'Sawsbuck-Winter', level: 88,
        hp: 60, maxHp: 285, hpPercent: 21, types: ['Normal', 'Ice'],
        knownMoves: [
          { id: 'highhorsepower', name: 'High Horsepower' },
          { id: 'doubleedge', name: 'Double-Edge' },
          { id: 'hornleech', name: 'Horn Leech' },
          { id: 'swordsdance', name: 'Swords Dance' },
        ],
        ability: 'sapsipper', item: 'lifeorb', active: true,
        stats: { hp: 285, atk: 269, def: 192, spa: 165, spd: 174, spe: 218 },
      }),
      p({ species: 'swalot', displayName: 'Swalot', fainted: true, hp: 0, maxHp: 333 }),
      p({
        species: 'eelektross', displayName: 'Eelektross', level: 84,
        hp: 308, maxHp: 308, types: ['Electric'],
        knownMoves: [
          { id: 'thunderbolt', name: 'Thunderbolt' },
          { id: 'flamethrower', name: 'Flamethrower' },
          { id: 'gigadrain', name: 'Giga Drain' },
          { id: 'uturn', name: 'U-turn' },
        ],
        ability: 'levitate', item: 'lifeorb',
        stats: { hp: 308, atk: 218, def: 209, spa: 226, spd: 218, spe: 152 },
      }),
      p({
        species: 'leavanny', displayName: 'Leavanny', level: 84,
        hp: 269, maxHp: 269, types: ['Bug', 'Grass'],
        knownMoves: [
          { id: 'leafblade', name: 'Leaf Blade' },
          { id: 'xscissor', name: 'X-Scissor' },
          { id: 'knockoff', name: 'Knock Off' },
          { id: 'swordsdance', name: 'Swords Dance' },
        ],
        ability: 'chlorophyll', item: 'lifeorb',
        stats: { hp: 269, atk: 261, def: 174, spa: 165, spd: 218, spe: 235 },
      }),
      p({
        species: 'goodra', displayName: 'Goodra', level: 80,
        hp: 264, maxHp: 264, types: ['Dragon'],
        knownMoves: [
          { id: 'dracometeor', name: 'Draco Meteor' },
          { id: 'knockoff', name: 'Knock Off' },
          { id: 'fireblast', name: 'Fire Blast' },
          { id: 'thunderbolt', name: 'Thunderbolt' },
        ],
        ability: 'sapsipper', item: 'assaultvest',
        stats: { hp: 264, atk: 195, def: 175, spa: 251, spd: 357, spe: 175 },
      }),
    ],
  },
  opponent: {
    slot: 'p1', name: 'cghfdtykbh', isPlayer: false, sideConditions: [],
    active: p({
      species: 'reshiram', displayName: 'Reshiram', level: 75,
      hp: 247, maxHp: 339, hpPercent: 73, types: ['Dragon', 'Fire'],
      boosts: { atk: 1, spe: 1 },
      knownMoves: [{ id: 'dragondance', name: 'Dragon Dance' }],
      ability: 'turboblaze', item: null, active: true,
    }),
    team: [
      p({ species: 'vileplume', displayName: 'Vileplume', fainted: true, hp: 0, maxHp: 277 }),
      p({ species: 'hatterene', displayName: 'Hatterene', fainted: true, hp: 0, maxHp: 277 }),
      p({ species: 'arbok', displayName: 'Arbok', fainted: true, hp: 0, maxHp: 277 }),
      p({
        species: 'reshiram', displayName: 'Reshiram', level: 75,
        hp: 247, maxHp: 339, hpPercent: 73, types: ['Dragon', 'Fire'],
        boosts: { atk: 1, spe: 1 },
        knownMoves: [{ id: 'dragondance', name: 'Dragon Dance' }],
        ability: 'turboblaze', item: null, active: true,
      }),
    ],
  },
  legalActions: [
    { id: 'move-1', kind: 'move', label: 'High Horsepower', moveId: 'highhorsepower', moveName: 'High Horsepower', pp: 16 },
    { id: 'move-2', kind: 'move', label: 'Double-Edge', moveId: 'doubleedge', moveName: 'Double-Edge', pp: 24 },
    { id: 'move-3', kind: 'move', label: 'Horn Leech', moveId: 'hornleech', moveName: 'Horn Leech', pp: 16 },
    { id: 'move-4', kind: 'move', label: 'Swords Dance', moveId: 'swordsdance', moveName: 'Swords Dance', pp: 32 },
    { id: 'switch-4', kind: 'switch', label: 'Switch to Eelektross', switchIndex: 3, switchSpecies: 'eelektross' },
    { id: 'switch-5', kind: 'switch', label: 'Switch to Leavanny', switchIndex: 4, switchSpecies: 'leavanny' },
    { id: 'switch-6', kind: 'switch', label: 'Switch to Goodra', switchIndex: 5, switchSpecies: 'goodra' },
  ],
};

/**
 * Turn 17/18 from the second loss: Vigoroth (full HP) vs Ursaluna-
 * Bloodmoon at 53% HP after Calm Mind. Body Slam from Vigoroth does
 * 20-24% — it does NOT KO at any roll. The previous heuristic claimed
 * "guaranteed KO" because we were passing the opponent's HP percent
 * (53) directly to the calc as if it were absolute HP points.
 */
export const turn18_vigorothVsLowHpUrsaluna: BattleSnapshot = {
  version: SNAPSHOT_VERSION, capturedAt: 0, roomId: 'battle-gen9rb-2',
  format: 'gen9randombattle', generation: 9, turn: 18, phase: 'turn',
  canTerastallize: false, recentLog: [],
  field: { weather: null, terrain: null, pseudoWeather: [] },
  player: {
    slot: 'p1', name: 'ManBunMenace123', isPlayer: true, sideConditions: [],
    active: p({
      species: 'vigoroth', displayName: 'Vigoroth', level: 84,
      hp: 215, maxHp: 285, hpPercent: 75, types: ['Normal'],
      knownMoves: [
        { id: 'bodyslam', name: 'Body Slam' },
        { id: 'earthquake', name: 'Earthquake' },
        { id: 'bulkup', name: 'Bulk Up' },
        { id: 'slackoff', name: 'Slack Off' },
      ],
      ability: 'vitalspirit', item: 'leftovers', active: true,
      stats: { hp: 285, atk: 183, def: 163, spa: 137, spd: 137, spe: 184 },
    }),
    team: [],
  },
  opponent: {
    slot: 'p2', name: 'FromTheOldSchool', isPlayer: false, sideConditions: [],
    active: p({
      species: 'ursalunabloodmoon', displayName: 'Ursaluna-Bloodmoon', level: 78,
      // Showdown reports opponent HP in percent — maxHp=100, hp=53 means
      // "Ursaluna is at 53%". This is the exact shape the bridge produces.
      hp: 53, maxHp: 100, hpPercent: 53,
      types: ['Ground', 'Normal'],
      teraType: 'Ghost', terastallized: false,
      boosts: { spa: 1, spd: 1 },
      status: 'par',
      knownMoves: [
        { id: 'bloodmoon', name: 'Blood Moon' },
        { id: 'calmmind', name: 'Calm Mind' },
        { id: 'vacuumwave', name: 'Vacuum Wave' },
      ],
      ability: 'mindseye', item: null, active: true,
    }),
    team: [
      p({
        species: 'ursalunabloodmoon', displayName: 'Ursaluna-Bloodmoon', level: 78,
        hp: 53, maxHp: 100, hpPercent: 53, types: ['Ground', 'Normal'],
        boosts: { spa: 1, spd: 1 }, status: 'par', active: true,
        knownMoves: [
          { id: 'bloodmoon', name: 'Blood Moon' },
          { id: 'calmmind', name: 'Calm Mind' },
          { id: 'vacuumwave', name: 'Vacuum Wave' },
        ],
        ability: 'mindseye',
      }),
    ],
  },
  legalActions: [
    { id: 'move-1', kind: 'move', label: 'Body Slam', moveId: 'bodyslam', moveName: 'Body Slam', pp: 24 },
    { id: 'move-2', kind: 'move', label: 'Earthquake', moveId: 'earthquake', moveName: 'Earthquake', pp: 16 },
    { id: 'move-3', kind: 'move', label: 'Bulk Up', moveId: 'bulkup', moveName: 'Bulk Up', pp: 32 },
    { id: 'move-4', kind: 'move', label: 'Slack Off', moveId: 'slackoff', moveName: 'Slack Off', pp: 16 },
  ],
};
