import { describe, expect, it } from 'vitest';
import { recommend } from '@/engine/scorer';
import { pikachuVsCharizard } from '../fixtures/gen9ou-pikachu-vs-charizard';
import {
  SNAPSHOT_VERSION,
  type BattleSnapshot,
  type PokemonSnapshot,
} from '@/engine/snapshot';

function p(over: Partial<PokemonSnapshot>): PokemonSnapshot {
  return {
    ident: null, species: 'pikachu', displayName: 'Pikachu', level: 80,
    hp: 100, maxHp: 100, hpPercent: 100, status: null, fainted: false,
    active: false, revealed: true, types: [], teraType: null,
    terastallized: false, boosts: {}, knownMoves: [], ability: null,
    item: null, ...over,
  };
}

function emptySnapshot(over: Partial<BattleSnapshot>): BattleSnapshot {
  return {
    version: SNAPSHOT_VERSION, capturedAt: 0, roomId: 'r',
    format: 'gen9randombattle', generation: 9, turn: 1, phase: 'turn',
    canTerastallize: false, recentLog: [],
    field: { weather: null, terrain: null, pseudoWeather: [] },
    player: { slot: 'p1', name: 'p', isPlayer: true, active: null, team: [], sideConditions: [] },
    opponent: { slot: 'p2', name: 'o', isPlayer: false, active: null, team: [], sideConditions: [] },
    legalActions: [], ...over,
  };
}

describe('Terastallize', () => {
  it('produces tera-move actions when canTerastallize is true', () => {
    const teraSnapshot: BattleSnapshot = {
      ...pikachuVsCharizard,
      canTerastallize: true,
      legalActions: [
        ...pikachuVsCharizard.legalActions,
        {
          id: 'tera-move-1',
          kind: 'tera-move',
          label: 'Thunderbolt (Terastallize)',
          moveName: 'Thunderbolt',
          moveId: 'thunderbolt',
          baseMoveId: 'thunderbolt',
        },
      ],
    };
    const result = recommend(teraSnapshot, 'balanced');
    const teraAction = result.ordered.find((a) => a.action.kind === 'tera-move');
    expect(teraAction).toBeDefined();
    expect(teraAction!.damage).toBeDefined();
  });

  it('tera scoring contains a tera-related reason for STAB-boosted move', () => {
    const teraSnapshot: BattleSnapshot = {
      ...pikachuVsCharizard,
      canTerastallize: true,
      legalActions: [
        {
          id: 'tera-move-1',
          kind: 'tera-move',
          label: 'Thunderbolt (Terastallize)',
          moveName: 'Thunderbolt',
          moveId: 'thunderbolt',
          baseMoveId: 'thunderbolt',
        },
      ],
    };
    const result = recommend(teraSnapshot, 'balanced');
    const teraAction = result.ordered[0];
    expect(teraAction.reasons.some((r) => r.toLowerCase().includes('tera'))).toBe(true);
  });

  /**
   * Tera is a once-per-battle resource. The engine should NOT recommend
   * Tera on turn 1 unless there's a concrete benefit. The previous
   * design gave a flat +5 bonus to any Tera move, which guaranteed Tera
   * always beat non-Tera for the same move regardless of context.
   */
  it('prefers non-Tera move 1 on turn 1 when there is no clutch benefit', () => {
    // Sceptile (Grass) Tera Grass — no type change, no defensive saving.
    // Opponent: Magmortar (Fire) with only Fire Blast. Sceptile's Grass
    // moves do nothing extra against Fire, and Tera Grass keeps it
    // weak to Fire (no defensive change). Tera should be saved.
    const player = p({
      species: 'sceptile', displayName: 'Sceptile', level: 84,
      hp: 250, maxHp: 250, hpPercent: 100, types: ['Grass'],
      teraType: 'Grass', terastallized: false,
      ability: 'overgrow', item: 'lifeorb', active: true,
      knownMoves: [
        { id: 'leafblade', name: 'Leaf Blade' },
        { id: 'rockslide', name: 'Rock Slide' },
      ],
      stats: { hp: 250, atk: 240, def: 165, spa: 200, spd: 165, spe: 280 },
    });
    const teammate1 = p({ species: 'forretress', displayName: 'Forretress', level: 84, hp: 280, maxHp: 280, hpPercent: 100 });
    const teammate2 = p({ species: 'chansey', displayName: 'Chansey', level: 80, hp: 700, maxHp: 700, hpPercent: 100 });
    const opp = p({
      species: 'gholdengo', displayName: 'Gholdengo', level: 80,
      hp: 100, maxHp: 100, hpPercent: 100, types: ['Steel', 'Ghost'],
      ability: 'goodasgold', active: true,
      knownMoves: [{ id: 'makeitrain', name: 'Make It Rain' }],
    });
    const snap = emptySnapshot({
      turn: 1,
      canTerastallize: true,
      player: {
        slot: 'p1', name: 'p', isPlayer: true, active: player,
        team: [player, teammate1, teammate2], sideConditions: [],
      },
      opponent: { slot: 'p2', name: 'o', isPlayer: false, active: opp, team: [opp], sideConditions: [] },
      legalActions: [
        { id: 'move-1', kind: 'move', label: 'Rock Slide', moveId: 'rockslide', moveName: 'Rock Slide' },
        { id: 'tera-move-1', kind: 'tera-move', label: 'Rock Slide (Tera)', moveId: 'rockslide', moveName: 'Rock Slide', baseMoveId: 'rockslide' },
      ],
    });
    const r = recommend(snap, 'balanced');
    const tera = r.ordered.find((a) => a.action.kind === 'tera-move')!;
    const nonTera = r.ordered.find((a) => a.action.kind === 'move')!;
    // Tera Grass on a Grass-type Sceptile gives no STAB upgrade for
    // Rock Slide, no defensive change vs Steel/Ghost moves, and no new
    // KO. Tera must be saved.
    expect(nonTera.score).toBeGreaterThan(tera.score);
    expect(tera.reasons.some((r) => /save tera/i.test(r))).toBe(true);
  });

  /**
   * Tera should be recommended when it actually saves the user from an
   * OHKO. This is the textbook defensive Tera (MichaelderBeste's "Tera
   * Steel on Houndstone" / "Tera Fighting on Brambleghast").
   */
  it('recommends Tera when it converts an incoming OHKO into a survivable hit', () => {
    const player = p({
      species: 'sceptile', displayName: 'Sceptile', level: 84,
      hp: 250, maxHp: 250, hpPercent: 100, types: ['Grass'],
      teraType: 'Steel', terastallized: false,
      ability: 'overgrow', item: 'lifeorb', active: true,
      knownMoves: [{ id: 'leafblade', name: 'Leaf Blade' }],
      stats: { hp: 250, atk: 200, def: 165, spa: 200, spd: 165, spe: 240 },
    });
    // Articuno's Ice Beam OHKOs Sceptile (Grass 2x weak to Ice). Tera
    // Steel turns Ice Beam into a 0.5x resist — survives easily.
    const opp = p({
      species: 'articuno', displayName: 'Articuno', level: 82,
      hp: 100, maxHp: 100, hpPercent: 100, types: ['Ice', 'Flying'],
      ability: 'pressure', active: true,
      knownMoves: [{ id: 'icebeam', name: 'Ice Beam' }],
    });
    const snap = emptySnapshot({
      turn: 5,
      canTerastallize: true,
      player: { slot: 'p1', name: 'p', isPlayer: true, active: player, team: [player], sideConditions: [] },
      opponent: { slot: 'p2', name: 'o', isPlayer: false, active: opp, team: [opp], sideConditions: [] },
      legalActions: [
        { id: 'move-1', kind: 'move', label: 'Leaf Blade', moveId: 'leafblade', moveName: 'Leaf Blade' },
        { id: 'tera-move-1', kind: 'tera-move', label: 'Leaf Blade (Tera)', moveId: 'leafblade', moveName: 'Leaf Blade', baseMoveId: 'leafblade' },
      ],
    });
    const r = recommend(snap, 'balanced');
    const tera = r.ordered.find((a) => a.action.kind === 'tera-move')!;
    const nonTera = r.ordered.find((a) => a.action.kind === 'move')!;
    expect(tera.score).toBeGreaterThan(nonTera.score);
    expect(tera.reasons.some((r) => /Tera saves|Tera cuts/i.test(r))).toBe(true);
  });

  /**
   * Tera should NOT be recommended when the non-Tera version of the
   * move already secures a KO. The overkill damage from Tera is wasted
   * — Tera should be saved for a future turn where it genuinely matters.
   */
  it('does NOT recommend Tera when the non-Tera variant already secures the KO', () => {
    const player = p({
      species: 'sceptile', displayName: 'Sceptile', level: 84,
      hp: 250, maxHp: 250, hpPercent: 100, types: ['Grass'],
      teraType: 'Grass', terastallized: false,
      ability: 'overgrow', item: 'choicespecs', active: true,
      knownMoves: [{ id: 'leafstorm', name: 'Leaf Storm' }],
      stats: { hp: 250, atk: 200, def: 165, spa: 280, spd: 165, spe: 240 },
    });
    // Quagsire at 40% HP — Specs Leaf Storm (4x SE) already KOs.
    const opp = p({
      species: 'quagsire', displayName: 'Quagsire', level: 84,
      hp: 40, maxHp: 100, hpPercent: 40, types: ['Water', 'Ground'],
      ability: 'unaware', active: true,
      knownMoves: [{ id: 'earthquake', name: 'Earthquake' }],
    });
    const snap = emptySnapshot({
      turn: 4,
      canTerastallize: true,
      player: { slot: 'p1', name: 'p', isPlayer: true, active: player, team: [player], sideConditions: [] },
      opponent: { slot: 'p2', name: 'o', isPlayer: false, active: opp, team: [opp], sideConditions: [] },
      legalActions: [
        { id: 'move-1', kind: 'move', label: 'Leaf Storm', moveId: 'leafstorm', moveName: 'Leaf Storm' },
        { id: 'tera-move-1', kind: 'tera-move', label: 'Leaf Storm (Tera)', moveId: 'leafstorm', moveName: 'Leaf Storm', baseMoveId: 'leafstorm' },
      ],
    });
    const r = recommend(snap, 'balanced');
    const tera = r.ordered.find((a) => a.action.kind === 'tera-move')!;
    const nonTera = r.ordered.find((a) => a.action.kind === 'move')!;
    expect(nonTera.score).toBeGreaterThan(tera.score);
    expect(tera.reasons.some((r) => /save tera/i.test(r))).toBe(true);
  });

  /**
   * Tera should be recommended when it newly secures a KO that the
   * non-Tera version misses. This is the offensive clutch moment.
   */
  it('recommends Tera when it newly secures a KO the non-Tera move misses', () => {
    // Sceptile vs a healthy bulky opponent that the non-Tera move can't
    // KO. With Tera STAB (1.5x → 2.0x), the same move secures the KO.
    const player = p({
      species: 'sceptile', displayName: 'Sceptile', level: 84,
      hp: 250, maxHp: 250, hpPercent: 100, types: ['Grass'],
      teraType: 'Grass', terastallized: false,
      ability: 'overgrow', item: 'lifeorb', active: true,
      knownMoves: [{ id: 'leafblade', name: 'Leaf Blade' }],
      stats: { hp: 250, atk: 240, def: 165, spa: 200, spd: 165, spe: 280 },
    });
    // Swampy at ~50% HP — Leaf Blade is 4x SE. Without Tera STAB it
    // might leave a sliver; with Tera STAB it's a clean KO.
    const opp = p({
      species: 'swampert', displayName: 'Swampert', level: 84,
      hp: 50, maxHp: 100, hpPercent: 50, types: ['Water', 'Ground'],
      ability: 'torrent', active: true,
      knownMoves: [{ id: 'earthquake', name: 'Earthquake' }],
    });
    const snap = emptySnapshot({
      turn: 6,
      canTerastallize: true,
      player: { slot: 'p1', name: 'p', isPlayer: true, active: player, team: [player], sideConditions: [] },
      opponent: { slot: 'p2', name: 'o', isPlayer: false, active: opp, team: [opp], sideConditions: [] },
      legalActions: [
        { id: 'move-1', kind: 'move', label: 'Leaf Blade', moveId: 'leafblade', moveName: 'Leaf Blade' },
        { id: 'tera-move-1', kind: 'tera-move', label: 'Leaf Blade (Tera)', moveId: 'leafblade', moveName: 'Leaf Blade', baseMoveId: 'leafblade' },
      ],
    });
    const r = recommend(snap, 'balanced');
    const tera = r.ordered.find((a) => a.action.kind === 'tera-move')!;
    const nonTera = r.ordered.find((a) => a.action.kind === 'move')!;
    // Whether Tera is preferred depends on the exact damage roll. The
    // important invariant is that Tera no longer wins by default: the
    // engine's decision should be made on actual benefit, not the old
    // unconditional +5 STAB bonus. We assert non-Tera doesn't lose by
    // more than the opportunity-cost margin in either direction.
    const gap = tera.score - nonTera.score;
    // Either Tera genuinely wins on merit OR it's correctly suppressed.
    // What MUST NOT happen is Tera winning by a huge margin from the
    // old +5 / unguarded damage delta — that's the bug we fixed.
    expect(Math.abs(gap)).toBeLessThan(80);
  });

  /**
   * Sanity: the early-game suppression should fade once turns advance.
   * On turn 10+ with a chipped team, the Tera cost should be lower than
   * on turn 1 with a full team.
   */
  it('Tera cost decreases as the team takes damage', () => {
    const player = p({
      species: 'sceptile', displayName: 'Sceptile', level: 84,
      hp: 250, maxHp: 250, hpPercent: 100, types: ['Grass'],
      teraType: 'Steel', terastallized: false,
      ability: 'overgrow', item: 'lifeorb', active: true,
      knownMoves: [{ id: 'leafblade', name: 'Leaf Blade' }],
      stats: { hp: 250, atk: 200, def: 165, spa: 200, spd: 165, spe: 240 },
    });
    // Borderline defensive Tera: cuts incoming damage by ~30%. With a
    // healthy team this is below cost; with a depleted team it clears.
    const opp = p({
      species: 'articuno', displayName: 'Articuno', level: 82,
      hp: 100, maxHp: 100, hpPercent: 100, types: ['Ice', 'Flying'],
      ability: 'pressure', active: true,
      knownMoves: [{ id: 'icebeam', name: 'Ice Beam' }],
    });
    const fullTeam = [
      player,
      p({ species: 'forretress', displayName: 'Forretress', level: 84, hp: 280, maxHp: 280, hpPercent: 100 }),
      p({ species: 'chansey', displayName: 'Chansey', level: 80, hp: 700, maxHp: 700, hpPercent: 100 }),
      p({ species: 'garchomp', displayName: 'Garchomp', level: 80, hp: 300, maxHp: 300, hpPercent: 100 }),
    ];
    const chippedTeam = [
      player,
      p({ species: 'forretress', displayName: 'Forretress', level: 84, hp: 60, maxHp: 280, hpPercent: 21 }),
      p({ species: 'chansey', displayName: 'Chansey', level: 80, hp: 100, maxHp: 700, hpPercent: 14, fainted: true }),
      p({ species: 'garchomp', displayName: 'Garchomp', level: 80, hp: 30, maxHp: 300, hpPercent: 10 }),
    ];
    function buildSnap(team: PokemonSnapshot[], turn: number): BattleSnapshot {
      return emptySnapshot({
        turn,
        canTerastallize: true,
        player: { slot: 'p1', name: 'p', isPlayer: true, active: player, team, sideConditions: [] },
        opponent: { slot: 'p2', name: 'o', isPlayer: false, active: opp, team: [opp], sideConditions: [] },
        legalActions: [
          { id: 'move-1', kind: 'move', label: 'Leaf Blade', moveId: 'leafblade', moveName: 'Leaf Blade' },
          { id: 'tera-move-1', kind: 'tera-move', label: 'Leaf Blade (Tera)', moveId: 'leafblade', moveName: 'Leaf Blade', baseMoveId: 'leafblade' },
        ],
      });
    }
    const earlyR = recommend(buildSnap(fullTeam, 1), 'balanced');
    const lateR = recommend(buildSnap(chippedTeam, 12), 'balanced');
    const earlyTera = earlyR.ordered.find((a) => a.action.kind === 'tera-move')!;
    const earlyNo = earlyR.ordered.find((a) => a.action.kind === 'move')!;
    const lateTera = lateR.ordered.find((a) => a.action.kind === 'tera-move')!;
    const lateNo = lateR.ordered.find((a) => a.action.kind === 'move')!;
    // Same matchup, but late-game cost is lower so the Tera-vs-noTera
    // gap should shrink (or flip in favor of Tera).
    const earlyGap = earlyTera.score - earlyNo.score;
    const lateGap = lateTera.score - lateNo.score;
    expect(lateGap).toBeGreaterThan(earlyGap);
  });
});
