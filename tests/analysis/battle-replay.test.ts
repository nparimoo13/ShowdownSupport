/**
 * Battle-replay regression tests for the user's lost game.
 *
 * These tests document what the heuristic *should* recommend at each
 * critical decision point. They start as expected-behavior assertions
 * that may need engine fixes to pass.
 */

import { describe, expect, it } from 'vitest';
import { recommend } from '@/engine/scorer';
import {
  turn1_malamarVsHatterene,
  turn6_swalotVsVileplume,
  turn11_switchVsBoostedReshiram,
  turn18_vigorothVsLowHpUrsaluna,
} from '../fixtures/battle-log-analysis';

describe('Battle log replay — Gen 9 Random Battle loss', () => {
  it('Turn 1: Malamar vs Hatterene → Knock Off (SE) should beat Psycho Cut (NVE)', () => {
    const result = recommend(turn1_malamarVsHatterene, 'balanced');
    const knockOff = result.ordered.find((a) => a.action.moveName === 'Knock Off');
    const psychoCut = result.ordered.find((a) => a.action.moveName === 'Psycho Cut');
    expect(knockOff).toBeDefined();
    expect(psychoCut).toBeDefined();
    expect(knockOff!.score).toBeGreaterThan(psychoCut!.score);
  });

  /**
   * Real damage values vs L84 Vileplume:
   *   Ice Beam     39-46%  (2x SE on Grass, no STAB)
   *   Sludge Bomb  29-35%  (1x neutral, STAB)
   *   Earthquake   23-27%  (2x SE on Poison only, no STAB)
   *
   * Ice Beam is the correct top pick, not Sludge Bomb. The user reported
   * picking Sludge Bomb per the heuristic, which was suboptimal.
   */
  it('Turn 6: Swalot vs Vileplume → Ice Beam (2x SE on Grass) should beat Sludge Bomb (neutral STAB)', () => {
    const result = recommend(turn6_swalotVsVileplume, 'balanced');
    const iceBeam = result.ordered.find((a) => a.action.moveName === 'Ice Beam');
    const sludgeBomb = result.ordered.find((a) => a.action.moveName === 'Sludge Bomb');
    expect(iceBeam).toBeDefined();
    expect(sludgeBomb).toBeDefined();
    expect(iceBeam!.score).toBeGreaterThan(sludgeBomb!.score);
  });

  /**
   * Ground-truth damage from +1 Atk Reshiram (Life Orb):
   *   Eelektross  → 68-80% max (Outrage / Flare Blitz)
   *   Goodra      → 187-222% Outrage (guaranteed OHKO), 47-55% Flare Blitz
   *   Leavanny    → 369-437% Flare Blitz, 92-109% Outrage (always OHKO)
   *
   * The heuristic must (a) recommend switching over staying with a 21% HP
   * Sawsbuck that gets KO'd before swinging, and (b) prefer the switch
   * that's least likely to be OHKO'd. Eelektross is correct against an
   * optimal opponent who picks the max-damage move (Outrage on Goodra).
   * Leavanny must rank dead last (4x Fire weakness, 423% Flare Blitz).
   */
  it('Turn 11: should recommend a switch over staying with 21% HP Sawsbuck (KO\'d before attacking)', () => {
    const result = recommend(turn11_switchVsBoostedReshiram, 'balanced');
    const top = result.ordered[0];
    expect(top.action.kind).toBe('switch');
  });

  /**
   * Real damage: Vigoroth Body Slam vs Ursaluna-Bloodmoon does 60-72
   * raw damage points out of 304 max HP = 20-24%. Against an Ursaluna
   * at 53% HP (161 absolute HP remaining), Body Slam NEVER KOs.
   *
   * Before the HP-percent fix, we passed curHP=53 to the calc (treating
   * the snapshot's percent as absolute HP). The calc then said rolls of
   * 60-72 always exceed 53 — guaranteed KO. Hence the user seeing three
   * straight "KO" claims that never materialized.
   */
  it('Turn 18: Body Slam vs 53% Ursaluna-Bloodmoon must NOT claim a KO', () => {
    const result = recommend(turn18_vigorothVsLowHpUrsaluna, 'balanced');
    const bodySlam = result.ordered.find((a) => a.action.moveName === 'Body Slam');
    expect(bodySlam).toBeDefined();
    expect(bodySlam!.damage).toBeDefined();
    expect(bodySlam!.damage!.guaranteedKo).toBe(false);
    expect(bodySlam!.damage!.koChance).toBeLessThan(0.3);
    expect(bodySlam!.damage!.maxPercent).toBeLessThan(35);
  });

  it('Turn 11: Leavanny (4x Fire weakness) must rank below other switches', () => {
    const result = recommend(turn11_switchVsBoostedReshiram, 'balanced');
    const goodra = result.ordered.find((a) => a.action.switchSpecies === 'goodra');
    const eelektross = result.ordered.find((a) => a.action.switchSpecies === 'eelektross');
    const leavanny = result.ordered.find((a) => a.action.switchSpecies === 'leavanny');
    expect(leavanny!.score).toBeLessThan(eelektross!.score);
    expect(leavanny!.score).toBeLessThan(goodra!.score);
  });

  it('Turn 11: Eelektross switch-in estimate should reflect Reshiram\'s likely physical STAB after Dragon Dance', () => {
    const result = recommend(turn11_switchVsBoostedReshiram, 'balanced');
    const eelektross = result.ordered.find((a) => a.action.switchSpecies === 'eelektross');
    expect(eelektross).toBeDefined();
    // Actual Flare Blitz from +1 Reshiram did 61% in the real game.
    // The heuristic must not claim <40%.
    expect(eelektross!.estimatedIncoming).toBeGreaterThan(40);
  });

  it('Turn 11: damaging moves on Sawsbuck-Winter must not be labeled "status" (calc must succeed)', () => {
    const result = recommend(turn11_switchVsBoostedReshiram, 'balanced');
    const highHorsepower = result.ordered.find((a) => a.action.moveName === 'High Horsepower');
    const doubleEdge = result.ordered.find((a) => a.action.moveName === 'Double-Edge');
    const hornLeech = result.ordered.find((a) => a.action.moveName === 'Horn Leech');
    expect(highHorsepower?.damage).toBeDefined();
    expect(doubleEdge?.damage).toBeDefined();
    expect(hornLeech?.damage).toBeDefined();
  });
});
