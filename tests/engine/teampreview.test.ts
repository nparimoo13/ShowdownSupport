import { describe, expect, it } from 'vitest';
import { recommend } from '@/engine/scorer';
import { teamPreviewVsCharizard } from '../fixtures/gen9ou-team-preview';

describe('team preview', () => {
  it('returns one scored action per legal lead choice', () => {
    const result = recommend(teamPreviewVsCharizard, 'balanced');
    expect(result.ordered.length).toBe(3);
  });

  it('prefers a lead that resists or threatens the opponent lead', () => {
    const result = recommend(teamPreviewVsCharizard, 'balanced');
    const top = result.ordered[0];
    // Garchomp or Tyranitar both 4x Charizard and resist Fire — either is acceptable.
    expect(['Lead with Garchomp', 'Lead with Tyranitar']).toContain(
      result.ordered[0].action.label.startsWith('Lead with Garchomp')
        ? 'Lead with Garchomp'
        : result.ordered[0].action.label.startsWith('Lead with Tyranitar')
        ? 'Lead with Tyranitar'
        : 'other',
    );
    expect(top.action.label).not.toContain('Toxapex');
  });

  it('flags inferred opponent set in caveats', () => {
    const result = recommend(teamPreviewVsCharizard, 'balanced');
    expect(result.caveats.length).toBeGreaterThan(0);
  });
});
