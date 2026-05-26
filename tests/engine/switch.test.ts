import { describe, expect, it } from 'vitest';
import { recommend } from '@/engine/scorer';
import { tauros_vs_ironhands } from '../fixtures/gen9randombattle-switch';

describe('switch decisions', () => {
  it('considers switching when active is low HP and a bulky alternative is available', () => {
    const result = recommend(tauros_vs_ironhands, 'safe');
    expect(result.ordered.length).toBeGreaterThan(0);
    const switchAction = result.ordered.find((a) => a.action.kind === 'switch');
    expect(switchAction).toBeDefined();
    expect(switchAction!.estimatedIncoming).toBeDefined();
  });

  it('produces a reasonable top action (move OR switch — never crashes)', () => {
    const result = recommend(tauros_vs_ironhands, 'balanced');
    const top = result.ordered[0];
    expect(top.action).toBeDefined();
    expect(['move', 'switch']).toContain(top.action.kind);
  });

  it('handles random battle format inference flags', () => {
    const result = recommend(tauros_vs_ironhands, 'balanced');
    // Random Battle EVs are fixed, so EVs should not show up as a caveat
    expect(result.caveats.some((c) => c.includes('EV'))).toBe(false);
  });
});
