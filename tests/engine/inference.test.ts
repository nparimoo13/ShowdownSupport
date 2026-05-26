import { describe, expect, it } from 'vitest';
import { inferOpponent, exactPlayer } from '@/engine/inference';
import { pikachuVsCharizard } from '../fixtures/gen9ou-pikachu-vs-charizard';

describe('inference', () => {
  it('infers unrevealed opponent moves up to four', () => {
    const opponent = pikachuVsCharizard.opponent.active!;
    const inferred = inferOpponent(opponent, 'gen9ou', 9);
    expect(inferred.moves.length).toBeGreaterThanOrEqual(2);
    expect(inferred.moves[0]).toBe('Flamethrower'); // revealed comes first
    expect(inferred.inferred.moves).toBe(true);
  });

  it('uses revealed item when present', () => {
    const player = pikachuVsCharizard.player.active!;
    const set = exactPlayer(player, 'gen9ou', 9);
    expect(set.item).toBe('lightball');
    expect(set.inferred.item).toBe(false);
  });

  it('defaults unknown opponent item: Life Orb for offensive species, Leftovers for bulky', () => {
    // Charizard has SpA 109 — qualifies as offensive → Life Orb default
    const opponent = pikachuVsCharizard.opponent.active!;
    const inferred = inferOpponent(opponent, 'gen9ou', 9);
    expect(inferred.item).toBe('lifeorb');
    expect(inferred.inferred.item).toBe(true);
  });

  it('keeps revealed ability for opponent', () => {
    const opponent = pikachuVsCharizard.opponent.active!;
    const inferred = inferOpponent(opponent, 'gen9ou', 9);
    expect(inferred.ability).toBe('blaze');
    expect(inferred.inferred.ability).toBe(false);
  });

  it('uses random battle EVs in random formats', () => {
    const opponent = pikachuVsCharizard.opponent.active!;
    const inferred = inferOpponent(opponent, 'gen9randombattle', 9);
    expect(inferred.evs.atk).toBe(85);
    expect(inferred.inferred.evs).toBe(false);
  });

  it('returns confidence between 0 and 1', () => {
    const opponent = pikachuVsCharizard.opponent.active!;
    const inferred = inferOpponent(opponent, 'gen9ou', 9);
    expect(inferred.confidence).toBeGreaterThanOrEqual(0);
    expect(inferred.confidence).toBeLessThanOrEqual(1);
  });
});
