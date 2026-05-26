/**
 * Human-readable summaries for ranked actions. Kept separate from the
 * scorer so we can tweak phrasing without touching the math.
 */

import type { LegalAction, PokemonSnapshot } from './snapshot';
import type { DamageEstimate } from './damage';

function pct(n: number): string {
  return `${Math.round(n)}%`;
}

export function describeMoveAction(
  action: LegalAction,
  damage: DamageEstimate | null | undefined,
  outspeeds: boolean,
  tera: boolean,
  analysisKind: 'damage' | 'status' | 'error' = damage ? 'damage' : 'status',
): string {
  const name = action.moveName ?? action.label;
  const prefix = tera ? `${name} + Terastallize` : name;
  if (analysisKind === 'status') {
    return outspeeds ? `${prefix} (status / utility)` : `${prefix} (status, outsped)`;
  }
  if (analysisKind === 'error' && damage) {
    return `${prefix} — ~${pct(damage.maxPercent)} (est.)`;
  }
  if (!damage) {
    return prefix;
  }
  if (damage.guaranteedKo) return `${prefix} — guaranteed KO`;
  if (damage.koChance >= 0.5) {
    return `${prefix} — ${Math.round(damage.koChance * 100)}% to KO (${pct(damage.minPercent)}–${pct(damage.maxPercent)})`;
  }
  return `${prefix} — ${pct(damage.minPercent)}–${pct(damage.maxPercent)}`;
}

export function describeSwitchAction(
  candidate: PokemonSnapshot,
  worstIncomingPercent: number,
  survival: number,
): string {
  if (worstIncomingPercent >= 100) {
    return `Switch to ${candidate.displayName} — risks OHKO`;
  }
  if (survival > 60) {
    return `Switch to ${candidate.displayName} — comfortably takes hits (≤${pct(worstIncomingPercent)})`;
  }
  return `Switch to ${candidate.displayName} — takes ~${pct(worstIncomingPercent)} from likely move`;
}
