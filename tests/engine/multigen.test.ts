import { describe, expect, it } from 'vitest';
import { recommend } from '@/engine/scorer';
import { mamoswineVsLando } from '../fixtures/gen7ou-mamoswine';

describe('multi-generation support', () => {
  it('scores actions correctly in Gen 7 OU (no Terastallization)', () => {
    const result = recommend(mamoswineVsLando, 'balanced');
    expect(result.ordered.length).toBe(4);
    // No tera actions because canTerastallize is false in Gen 7.
    expect(result.ordered.every((a) => a.action.kind !== 'tera-move')).toBe(true);
  });

  it('ranks Icicle Crash highly (4x super-effective vs Landorus-T)', () => {
    const result = recommend(mamoswineVsLando, 'balanced');
    const icicleCrash = result.ordered.find((a) => a.action.moveName === 'Icicle Crash');
    const stoneEdge = result.ordered.find((a) => a.action.moveName === 'Stone Edge');
    expect(icicleCrash).toBeDefined();
    expect(stoneEdge).toBeDefined();
    expect(icicleCrash!.score).toBeGreaterThan(stoneEdge!.score);
  });

  it('Earthquake is 0% damage vs a Flying-type Landorus-T (no effect penalty)', () => {
    const result = recommend(mamoswineVsLando, 'balanced');
    const earthquake = result.ordered.find((a) => a.action.moveName === 'Earthquake');
    expect(earthquake).toBeDefined();
    expect(earthquake!.damage?.maxPercent).toBe(0);
  });
});
