import { describe, expect, it } from 'vitest';
import { buildLogEntry, reconstructOutcome } from '@/common/recLog';
import { recommend } from '@/engine/scorer';
import {
  turn1_malamarVsHatterene,
  turn6_swalotVsVileplume,
} from '../fixtures/battle-log-analysis';

describe('recLog', () => {
  it('buildLogEntry captures the recommendation and battle state', () => {
    const rec = recommend(turn1_malamarVsHatterene, 'balanced');
    const entry = buildLogEntry(turn1_malamarVsHatterene, rec);
    expect(entry.roomId).toBe(turn1_malamarVsHatterene.roomId);
    expect(entry.turn).toBe(turn1_malamarVsHatterene.turn);
    expect(entry.player?.species).toBe('malamar');
    expect(entry.opponent?.species).toBe('hatterene');
    expect(entry.topActions.length).toBeGreaterThan(0);
    expect(entry.recommended).not.toBeNull();
    expect(entry.recommended?.primaryReason).toContain('Knock Off');
  });

  it('reconstructOutcome detects player and opponent switches', () => {
    const rec = recommend(turn1_malamarVsHatterene, 'balanced');
    const prevEntry = buildLogEntry(turn1_malamarVsHatterene, rec);
    // Pretend the next snapshot is turn 6 (player swapped to Swalot,
    // opponent swapped to Vileplume).
    const outcome = reconstructOutcome(prevEntry, turn6_swalotVsVileplume);
    expect(outcome.playerSwitched).toBe(true);
    expect(outcome.opponentSwitched).toBe(true);
    expect(outcome.playerActed).toMatch(/switch/);
  });
});
