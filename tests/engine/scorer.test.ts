import { describe, expect, it } from 'vitest';
import { recommend } from '@/engine/scorer';
import { pikachuVsCharizard } from '../fixtures/gen9ou-pikachu-vs-charizard';

describe('scorer', () => {
  it('ranks an Electric STAB move on top vs Charizard (Thunderbolt or Volt Tackle)', () => {
    const result = recommend(pikachuVsCharizard, 'balanced');
    expect(result.ordered.length).toBeGreaterThan(0);
    const top = result.ordered[0];
    expect(['Thunderbolt', 'Volt Tackle']).toContain(top.action.moveName);
  });

  it('ranks Thunderbolt above Iron Tail (super-effective vs not very effective)', () => {
    const result = recommend(pikachuVsCharizard, 'balanced');
    const ironTail = result.ordered.find((a) => a.action.moveName === 'Iron Tail');
    const thunderbolt = result.ordered.find((a) => a.action.moveName === 'Thunderbolt');
    expect(thunderbolt).toBeDefined();
    expect(ironTail).toBeDefined();
    expect(thunderbolt!.score).toBeGreaterThan(ironTail!.score);
  });

  it('penalizes high-recoil moves under the safe preset', () => {
    const safe = recommend(pikachuVsCharizard, 'safe');
    const voltTackle = safe.ordered.find((a) => a.action.moveName === 'Volt Tackle');
    const thunderbolt = safe.ordered.find((a) => a.action.moveName === 'Thunderbolt');
    expect(voltTackle).toBeDefined();
    expect(thunderbolt).toBeDefined();
    expect(thunderbolt!.score).toBeGreaterThan(voltTackle!.score);
  });

  it('produces a damage estimate for damaging moves', () => {
    const result = recommend(pikachuVsCharizard, 'balanced');
    const top = result.ordered[0];
    expect(top.damage).toBeDefined();
    expect(top.damage!.maxPercent).toBeGreaterThan(50);
  });

  it('returns confidence between 0 and 1', () => {
    const result = recommend(pikachuVsCharizard, 'balanced');
    expect(result.confidence).toBeGreaterThanOrEqual(0);
    expect(result.confidence).toBeLessThanOrEqual(1);
  });

  it('flags caveats when opponent moves are partly inferred', () => {
    const result = recommend(pikachuVsCharizard, 'balanced');
    // Charizard has only 1 of 4 moves revealed in the fixture
    expect(result.caveats.length).toBeGreaterThan(0);
  });

  it('aggressive preset prefers KO-likely moves more strongly', () => {
    const balanced = recommend(pikachuVsCharizard, 'balanced');
    const aggressive = recommend(pikachuVsCharizard, 'aggressive');
    const balancedTop = balanced.ordered[0];
    const aggressiveTop = aggressive.ordered[0];
    expect(aggressiveTop.score).toBeGreaterThanOrEqual(balancedTop.score);
  });
});
