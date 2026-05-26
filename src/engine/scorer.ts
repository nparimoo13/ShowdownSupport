/**
 * Action scorer.
 *
 * Given a BattleSnapshot, score every legal action with a deterministic
 * heuristic built on @smogon/calc damage estimates plus speed, hazards,
 * type matchups, and switch survivability.
 *
 * The scorer is intentionally explainable: every recommendation comes
 * with a short list of reasons drawn from the underlying calc results so
 * the UI can show the user *why* a move ranks where it does.
 */

import type { BattleSnapshot, LegalAction, PokemonSnapshot } from './snapshot';
import { exactPlayer, inferOpponent, type InferredSet } from './inference';
import { analyzeMove, estimateDamage, type CalcContext, type DamageEstimate, type MoveAnalysis } from './damage';
import { describeMoveAction, describeSwitchAction } from './explain';

export type Aggressiveness = 'safe' | 'balanced' | 'aggressive';

export interface ScoredAction {
  action: LegalAction;
  score: number;
  /** Most important short reason, shown in the primary card */
  primaryReason: string;
  /** Up to ~3 supporting reasons shown in the alternatives list */
  reasons: string[];
  /** Damage estimate for move actions (defender-relative) */
  damage?: DamageEstimate;
  /** Speed comparison for move/switch (positive = we are faster) */
  speedAdvantage?: number;
  /** Switch-related: estimated incoming HP loss if we send this Pokemon */
  estimatedIncoming?: number;
}

export interface Recommendation {
  ordered: ScoredAction[];
  confidence: number;
  /** Notes about why confidence is reduced (inferred fields, etc.) */
  caveats: string[];
}

interface Weights {
  ko: number;
  damage: number;
  speed: number;
  effectiveness: number;
  survival: number;
  recoil: number;
  hazard: number;
  freeSwitch: number;
}

const WEIGHTS: Record<Aggressiveness, Weights> = {
  safe: { ko: 50, damage: 0.6, speed: 8, effectiveness: 10, survival: 35, recoil: 1.5, hazard: 12, freeSwitch: 18 },
  balanced: { ko: 80, damage: 1, speed: 10, effectiveness: 12, survival: 22, recoil: 0.6, hazard: 10, freeSwitch: 12 },
  aggressive: { ko: 120, damage: 1.4, speed: 14, effectiveness: 15, survival: 12, recoil: 0.2, hazard: 6, freeSwitch: 6 },
};

/**
 * Random Battle bias.
 *
 * Top random-battle ladder players (e.g. MichaelderBeste) repeatedly
 * emphasize that **defensive Pokemon are stronger than offensive ones**
 * in Random Battle: levels balance offense, bulky mons get higher levels
 * (which scales HP exponentially against damage), Leftovers + recovery
 * outpaces chip, and hazards win games. This preset shifts the weights
 * toward survival, hazards, and momentum protection — without flipping
 * the user's chosen aggressiveness preference upside down.
 */
function applyRandomBattleBias(weights: Weights): Weights {
  return {
    ko: weights.ko * 0.9,
    damage: weights.damage * 0.85,
    speed: weights.speed,
    effectiveness: weights.effectiveness,
    survival: weights.survival * 1.4,
    recoil: weights.recoil * 1.4,
    hazard: weights.hazard * 1.6,
    freeSwitch: weights.freeSwitch * 1.3,
  };
}

function isRandomBattleFormat(format: string): boolean {
  return /random/i.test(format);
}

function weightsForFormat(aggressiveness: Aggressiveness, format: string): Weights {
  const base = WEIGHTS[aggressiveness];
  return isRandomBattleFormat(format) ? applyRandomBattleBias(base) : base;
}

function speedStat(set: InferredSet): number {
  if (set.exactStats) return applySpeedModifiers(set.exactStats.spe, set);
  // Approximate: derive from base*2 + 31 + ev/4 formula, neutral nature.
  const base = guessBaseSpe(set);
  const evComponent = Math.floor((set.evs.spe ?? 0) / 4);
  const raw = Math.floor(((2 * base + 31 + evComponent) * set.level) / 100) + 5;
  return applySpeedModifiers(raw, set);
}

function applySpeedModifiers(raw: number, set: InferredSet): number {
  const boost = set.boosts.spe ?? 0;
  const multiplier = boost >= 0 ? (2 + boost) / 2 : 2 / (2 - boost);
  let stat = Math.floor(raw * multiplier);
  if (set.item === 'choicescarf') stat = Math.floor(stat * 1.5);
  if (set.status === 'par' && set.ability !== 'quickfeet') stat = Math.floor(stat * 0.5);
  return stat;
}

function guessBaseSpe(_set: InferredSet): number {
  // Without dex access on the hot path, default to 90 — middle-of-the-road
  // base speed. The estimate is only used when stats are not available
  // (opponent), and is consistent enough for relative comparisons.
  return 90;
}

function effectivenessNote(damage: DamageEstimate | null): string | null {
  if (!damage) return null;
  if (damage.maxPercent >= 100) return 'super-effective hit';
  if (damage.maxPercent === 0) return 'no effect';
  if (damage.maxPercent < 15) return 'resisted';
  return null;
}

/** Find the player Pokemon corresponding to a switch action. */
function teamMember(snapshot: BattleSnapshot, idx: number): PokemonSnapshot | null {
  return snapshot.player.team[idx] ?? null;
}

/**
 * Lightweight fallback when the calc throws but we still know the move
 * is damaging — typically a cosmetic-forme species the calc dex doesn't
 * cover. Score by base power scaled to a rough percent, so the move
 * doesn't collapse to the "status" floor and disappear from the top of
 * the ranking.
 */
function fallbackDamageScore(basePower: number, weights: Weights): { score: number; pseudoPercent: number } {
  const pseudoPercent = Math.min(80, basePower * 0.7);
  const score = weights.damage * pseudoPercent + weights.ko * 0.2;
  return { score, pseudoPercent };
}

/** Move ids that scale offensively when used (setup moves). */
const SETUP_MOVES = new Set([
  'swordsdance', 'nastyplot', 'dragondance', 'calmmind', 'bulkup', 'workup',
  'tailglow', 'cosmicpower', 'irondefense', 'agility', 'autotomize',
  'rockpolish', 'shellsmash', 'quiverdance', 'noretreat', 'shiftgear',
  'curse', 'coil', 'bellydrum', 'howl',
]);

const HAZARD_MOVES = new Set(['stealthrock', 'spikes', 'toxicspikes', 'stickyweb']);
const HAZARD_REMOVAL = new Set(['defog', 'rapidspin', 'tidyup', 'mortalspin', 'courtchange']);
const RECOVERY_MOVES = new Set([
  'recover', 'roost', 'softboiled', 'milkdrink', 'slackoff', 'wish',
  'morningsun', 'moonlight', 'synthesis', 'shoreup', 'strengthsap',
]);
const STATUS_INFLICT = new Set(['toxic', 'willowisp', 'thunderwave', 'spore', 'sleeppowder', 'hypnosis', 'glare', 'nuzzle', 'stunspore']);
const PARALYSIS_INFLICT = new Set(['thunderwave', 'glare', 'nuzzle', 'stunspore']);
const PHAZING = new Set(['haze', 'clearsmog', 'roar', 'whirlwind', 'dragontail']);
const PROTECT_LIKE = new Set(['protect', 'detect', 'kingsshield', 'banefulbunker', 'spikyshield', 'silktrap', 'burningbulwark']);

/**
 * Tera is a once-per-battle resource. The opportunity cost is the
 * baseline penalty paid for spending it: higher when the team is
 * healthy and full (Tera is precious), lower when the team is depleted
 * (Tera is now-or-never). Tuned so a "normal" offensive Tera with a
 * small STAB boost falls below the non-Tera variant of the same move,
 * but a clutch defensive save or a newly-secured KO clears the cost.
 */
function teraOpportunityCost(snapshot: BattleSnapshot): number {
  const team = snapshot.player.team;
  if (team.length === 0) return 22;
  let alive = 0;
  let totalHp = 0;
  for (const mon of team) {
    if (mon.fainted) continue;
    alive++;
    totalHp += mon.hpPercent;
  }
  const teamRatio = team.length > 0 ? alive / team.length : 1;
  const avgHp = alive > 0 ? totalHp / alive : 0;
  // 12 (depleted, just one chipped mon) → 28 (full healthy team).
  const cost = 12 + 10 * teamRatio + 6 * (avgHp / 100);
  // Early-game suppression: turns 1-3 add a small extra cost so the
  // engine doesn't burn Tera on the lead matchup before scouting.
  const turnBuffer = snapshot.turn <= 3 ? 4 : 0;
  return cost + turnBuffer;
}

/** Hazards present on our side (the side that takes chip on switch). */
function playerHazardWeight(snapshot: BattleSnapshot): number {
  let w = 0;
  for (const c of snapshot.player.sideConditions) {
    const id = c.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (id === 'stealthrock') w += 1.0;
    if (id === 'spikes') w += 0.6;
    if (id === 'toxicspikes') w += 0.5;
    if (id === 'stickyweb') w += 0.4;
  }
  return w;
}

/**
 * Bonus for hazard-removing moves (Defog, Rapid Spin, Tidy Up,
 * Mortal Spin, Court Change). The bonus is applied regardless of
 * whether the move itself deals damage — Rapid Spin and Tidy Up are
 * damaging in modern gens but their strategic value is primarily the
 * removal in random formats.
 */
function hazardRemovalBonus(
  moveId: string,
  weights: Weights,
  snapshot: BattleSnapshot,
  baseIfNoHazards: number | true,
): number {
  if (!HAZARD_REMOVAL.has(moveId)) return 0;
  const hazardWeight = playerHazardWeight(snapshot);
  if (hazardWeight <= 0) {
    return baseIfNoHazards === true ? 4 : baseIfNoHazards;
  }
  // 70-130% of weights.hazard at one hazard layer, more for stacked.
  let bonus = weights.hazard * (0.7 + 0.6 * Math.min(2, hazardWeight));
  if (moveId === 'tidyup') bonus += 4;
  return bonus;
}

/**
 * Heuristic value for known status moves we can't damage-score. The
 * value is **context-aware**: setup moves are great when we're safe and
 * useless when we're about to die; recovery is great when we're hurt
 * and useless at full HP; phazing is gold against a boosted opponent.
 */
function statusMoveBaseScore(
  moveName: string,
  weights: Weights,
  snapshot: BattleSnapshot,
  ctx: { incomingThreatPercent: number; attackerHpPercent: number; opponentHpPercent: number; opponentKnownToBeKoed: boolean },
): number {
  const id = moveName.toLowerCase().replace(/[^a-z0-9]/g, '');
  let base = 4;

  if (SETUP_MOVES.has(id)) {
    // Safe = high value; risky = low. Scale 0..1 from "OHKO incoming"
    // (0) to "barely threatened" (1). Bias slightly above linear so a
    // moderately safe turn still rewards setup.
    const safety = clamp01(1 - ctx.incomingThreatPercent / 80);
    base = 8 + 22 * safety;
    // If the opponent is nearly dead, just kill them — setup is wasted.
    if (ctx.opponentHpPercent <= 30) base *= 0.5;
    // If the opponent is at full HP and not threatening us, setup is
    // the textbook play (think Calm Mind on a wall against a resisted
    // attacker).
    if (ctx.incomingThreatPercent < 20 && ctx.opponentHpPercent >= 75) base += 6;
  } else if (HAZARD_MOVES.has(id)) {
    // Format-aware: hazard weight is amplified in Random Battle by the
    // weights tilt, so this scales naturally with format choice.
    base = weights.hazard * 2;
  } else if (HAZARD_REMOVAL.has(id)) {
    base = hazardRemovalBonus(id, weights, snapshot, /* hasBaseStatus */ true);
  } else if (RECOVERY_MOVES.has(id)) {
    // Healing scales with how much HP we'd recover and how safe the
    // turn is. At full HP it's wasted; at 50% taking a 10% hit it's
    // ideal.
    const missing = clamp01((100 - ctx.attackerHpPercent) / 100);
    const safety = clamp01(1 - ctx.incomingThreatPercent / 60);
    base = 5 + 25 * missing * safety;
  } else if (STATUS_INFLICT.has(id)) {
    base = 14;
    // Don't status an already-statused mon.
    const opp = snapshot.opponent.active;
    if (opp?.status) base = 2;
    // Paralysis on a faster offensive opponent flips the speed tier —
    // textbook play per top-ladder commentary. Estimate "faster" by
    // checking the opponent has more speed than our active.
    if (PARALYSIS_INFLICT.has(id) && opp && !opp.status) {
      const playerActive = snapshot.player.active;
      // We need the player's set to compare speed. Without it, infer
      // crudely: if opponent's species/level pair suggests high speed
      // (we can't compute exactly here) we still want to reward T-wave.
      // Use the boosts on the opponent as an indicator of an active
      // offensive sweeper too.
      const oppAtkBoost = Math.max(opp.boosts.atk ?? 0, opp.boosts.spa ?? 0);
      if (oppAtkBoost >= 1) base = 24; // Crippling a sweeper is huge.
      else if (playerActive && opp.level >= playerActive.level) base = 20;
    }
    // Burns are great against physical attackers but we can't tell that
    // here without revealing the calc's category for the opponent's
    // best move. Leave at 14 baseline.
  } else if (PHAZING.has(id)) {
    const opp = snapshot.opponent.active;
    const atkBoost = opp?.boosts.atk ?? 0;
    const spaBoost = opp?.boosts.spa ?? 0;
    base = Math.max(atkBoost, spaBoost) >= 1 ? 28 : 6;
  } else if (PROTECT_LIKE.has(id)) {
    // Useful as a stalling tool when burned/poisoned opponent, and to
    // scout Choice locks. Modest baseline.
    base = 8;
  }

  // Final guardrail: if we're going to die before this move resolves
  // the move has effectively zero value. The caller still calls us so
  // the action ranks above an illegal pick, but the boost goes away.
  void weights;
  return base;
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

const PRIORITY_MOVES = new Set([
  'quickattack', 'extremespeed', 'bulletpunch', 'machpunch', 'iceshard',
  'shadowsneak', 'suckerpunch', 'aquajet', 'vacuumwave', 'accelerock',
  'firstimpression', 'fakeout', 'feint', 'protect', 'detect', 'endure',
  'spikyshield', 'kingsshield', 'banefulbunker', 'silktrap',
  'grassyglide', 'jetpunch',
]);

function isPriorityMove(name: string): boolean {
  return PRIORITY_MOVES.has(name.toLowerCase().replace(/[^a-z0-9]/g, ''));
}

/**
 * Estimate the worst incoming hit if we use a non-priority move and the
 * opponent attacks first. Used to discount attack scores when the
 * attacker would die before swinging.
 */
function worstIncomingThisTurn(snapshot: BattleSnapshot, ctx: CalcContext): number {
  const opp = snapshot.opponent.active;
  if (!opp) return 0;
  const incomingCtx: CalcContext = {
    generation: ctx.generation,
    attacker: ctx.defender,
    defender: ctx.attacker,
    field: ctx.field,
    attackerSide: snapshot.opponent,
    defenderSide: snapshot.player,
  };
  let worst = 0;
  for (const move of ctx.defender.moves) {
    const dmg = estimateDamage(incomingCtx, move);
    if (!dmg) continue;
    if (dmg.maxPercent > worst) worst = dmg.maxPercent;
  }
  return worst;
}

function scoreMoveAction(
  snapshot: BattleSnapshot,
  action: LegalAction,
  ctx: CalcContext,
  weights: Weights,
  tera: boolean,
): ScoredAction {
  const moveName = action.moveName ?? action.label;
  const analysis = analyzeMove(ctx, moveName, { tera });
  const reasons: string[] = [];
  let damage: DamageEstimate | undefined;

  // Compute whether the attacker is KO'd before they can act. If so, no
  // damage / setup / recovery has any effect — only priority moves and
  // (handled elsewhere) switches do anything useful. This was a major
  // source of bad picks: the heuristic would recommend an 80%-damage
  // move from a 21% HP attacker that gets one-shot before swinging.
  const playerSpe = speedStat(ctx.attacker);
  const oppSpe = speedStat(ctx.defender);
  const advantage = playerSpe - oppSpe;
  const attackerHpPercent = ctx.attacker.maxHp
    ? (ctx.attacker.hp / ctx.attacker.maxHp) * 100
    : 100;
  const hasPriority = isPriorityMove(moveName);
  const koedFirst =
    advantage < 0 && !hasPriority && worstIncomingThisTurn(snapshot, ctx) >= attackerHpPercent;

  let score = 0;

  if (analysis.kind === 'damage') {
    damage = analysis.damage;
    if (koedFirst) {
      // Move never lands. Strip all damage/KO reward. Don't add the
      // effectiveness bonus either — they happen to no one.
      reasons.push("KO'd before attacking");
    } else {
      score += weights.ko * damage.koChance;
      score += weights.damage * ((damage.minPercent + damage.maxPercent) / 2);
      const effNote = effectivenessNote(damage);
      if (effNote === 'super-effective hit') {
        score += weights.effectiveness * 2;
        reasons.push('super-effective');
      } else if (effNote === 'resisted') {
        score -= weights.effectiveness;
        reasons.push('resisted');
      } else if (effNote === 'no effect') {
        score -= 100;
        reasons.push('no effect');
      }
      if (damage.guaranteedKo) {
        reasons.push('guaranteed KO');
      } else if (damage.koChance >= 0.5) {
        reasons.push(`${Math.round(damage.koChance * 100)}% chance to KO`);
      } else if (damage.maxPercent >= 50) {
        reasons.push(`hits ${Math.round(damage.minPercent)}-${Math.round(damage.maxPercent)}%`);
      }
    }
    // Recoil applies even if we KO'd-first only to the attacker's
    // pre-faint HP, but since we already faint it's moot. So skip the
    // recoil penalty when koedFirst.
    if (!koedFirst && damage.recoilPercent > 0) {
      score -= weights.recoil * damage.recoilPercent;
      if (damage.recoilPercent >= 25) reasons.push(`${Math.round(damage.recoilPercent)}% recoil`);
    }
    // Hazard-removal bonus: Rapid Spin / Tidy Up / Mortal Spin deal
    // damage AND clear our hazards. Add the clearing value on top of
    // the damage score so they outrank pure damage when our side is
    // weighed down with chip.
    if (!koedFirst) {
      const moveId = moveName.toLowerCase().replace(/[^a-z0-9]/g, '');
      const hzBonus = hazardRemovalBonus(moveId, weights, snapshot, 0);
      if (hzBonus > 0) {
        score += hzBonus;
        const hazWeight = playerHazardWeight(snapshot);
        if (hazWeight > 0) reasons.push('clears our hazards');
      }
    }
  } else if (analysis.kind === 'error') {
    const { score: fbScore, pseudoPercent } = fallbackDamageScore(analysis.basePower, weights);
    if (!koedFirst) {
      score += fbScore;
      reasons.push(`~${Math.round(pseudoPercent)}% (BP-only estimate)`);
    } else {
      reasons.push("KO'd before attacking");
    }
    damage = {
      minDamage: 0,
      maxDamage: 0,
      minPercent: pseudoPercent * 0.85,
      maxPercent: pseudoPercent,
      koChance: 0,
      guaranteedKo: false,
      recoilPercent: 0,
      description: 'calc unavailable for this matchup',
    };
  } else {
    if (!koedFirst) {
      const incomingThreat = worstIncomingThisTurn(snapshot, ctx);
      const opponentHp = ctx.defender.hpPercent ?? 100;
      const baseScore = statusMoveBaseScore(moveName, weights, snapshot, {
        incomingThreatPercent: incomingThreat,
        attackerHpPercent,
        opponentHpPercent: opponentHp,
        opponentKnownToBeKoed: opponentHp <= 0,
      });
      score += baseScore;
      reasons.push('status / utility');
    } else {
      reasons.push("KO'd before attacking");
    }
  }

  if (koedFirst) {
    // Floor the score below the worst viable switch so the UI always
    // ranks switching higher when staying in means a free KO.
    score -= weights.survival * 0.5;
  }
  if (advantage > 0) {
    score += weights.speed;
    if (!koedFirst) reasons.push('outspeeds');
  } else if (advantage < 0) {
    score -= weights.speed * 0.7;
    if (!koedFirst) reasons.push('outsped');
  }

  if (tera) {
    // Tera is a once-per-battle resource. The previous design gave a
    // flat +5 bonus for any Tera move, which — combined with the calc's
    // STAB damage boost — meant the engine always recommended Tera on
    // the very first move it could. Now we model Tera as cost-vs-benefit:
    //
    //   benefit = (newly-secured KO, big damage boost, defensive saving)
    //   cost    = baseline opportunity (scaled by team health)
    //
    // If benefit < cost, the non-Tera version of the same move wins.
    //
    // This keeps Tera in reserve for genuinely clutch moments — securing
    // a KO that otherwise wouldn't land, or surviving a hit that would
    // otherwise OHKO us.
    const teraCost = teraOpportunityCost(snapshot);
    let teraBenefit = 0;
    const teraReasons: string[] = [];

    // 1) Offensive benefit: compare to the same move WITHOUT Tera.
    if (analysis.kind === 'damage' && !koedFirst) {
      const noTeraAnalysis = analyzeMove(ctx, moveName, { tera: false });
      if (noTeraAnalysis.kind === 'damage') {
        const teraKo = analysis.damage.koChance;
        const noTeraKo = noTeraAnalysis.damage.koChance;
        const teraAvg = (analysis.damage.minPercent + analysis.damage.maxPercent) / 2;
        const noTeraAvg =
          (noTeraAnalysis.damage.minPercent + noTeraAnalysis.damage.maxPercent) / 2;

        // OVERKILL REFUND. The main damage scorer above already added
        // `weights.damage * teraAvg + weights.ko * teraKo` for the Tera
        // variant. When the non-Tera variant already secures the KO,
        // every extra point of Tera damage is wasted — there's no
        // bigger target to hit, and the second move could have been
        // anything. Strip the over-credit so Tera isn't recommended
        // for already-won turns.
        if (noTeraKo >= 0.9) {
          const overkillDmg = Math.max(0, teraAvg - noTeraAvg);
          const overkillKo = Math.max(0, teraKo - noTeraKo);
          score -= weights.damage * overkillDmg;
          score -= weights.ko * overkillKo;
        }

        // Tera newly secures a (near-)guaranteed KO that wasn't there
        // before. This is the textbook offensive Tera moment.
        if (teraKo >= 0.9 && noTeraKo < 0.6) {
          teraBenefit += weights.ko * 0.5;
          teraReasons.push('Tera newly secures KO');
        } else if (teraKo - noTeraKo >= 0.3) {
          teraBenefit += weights.ko * 0.25 * (teraKo - noTeraKo);
          teraReasons.push(`Tera +${Math.round((teraKo - noTeraKo) * 100)}% KO`);
        }

        // Large incremental damage on a meaningful hit — but ONLY when
        // the non-Tera variant isn't already KOing. Otherwise the gain
        // is pure overkill (refunded above).
        const dmgGain = teraAvg - noTeraAvg;
        if (dmgGain >= 25 && teraAvg >= 40 && noTeraKo < 0.9) {
          teraBenefit += weights.damage * dmgGain * 0.4;
          if (!teraReasons.length) teraReasons.push(`Tera +${Math.round(dmgGain)}% damage`);
        }
      }
    }

    // 2) Defensive benefit: re-probe the opponent's worst move with vs
    // without Tera. The biggest wins are turning an OHKO into a 2HKO
    // or a 2HKO into a 4HKO+.
    if (ctx.attacker.teraType && !koedFirst) {
      const incomingCtx: CalcContext = {
        generation: ctx.generation,
        attacker: ctx.defender,
        defender: { ...ctx.attacker, terastallized: false, teraType: null },
        field: ctx.field,
        attackerSide: snapshot.opponent,
        defenderSide: snapshot.player,
      };
      const teraIncomingCtx: CalcContext = {
        ...incomingCtx,
        defender: { ...ctx.attacker, terastallized: true, teraType: ctx.attacker.teraType },
      };
      let worstNoTera = 0;
      let worstWithTera = 0;
      for (const move of ctx.defender.moves) {
        const d1 = estimateDamage(incomingCtx, move);
        const d2 = estimateDamage(teraIncomingCtx, move);
        if (d1 && d1.maxPercent > worstNoTera) worstNoTera = d1.maxPercent;
        if (d2 && d2.maxPercent > worstWithTera) worstWithTera = d2.maxPercent;
      }
      const defensiveSaving = worstNoTera - worstWithTera;
      if (defensiveSaving >= 25) {
        // Scale linearly with how much damage we avoid. A 50% saving
        // is worth roughly one survival unit; 100% saving (OHKO →
        // resist) is worth two.
        teraBenefit += weights.survival * (defensiveSaving / 50);
        teraReasons.push(`Tera cuts incoming ${Math.round(defensiveSaving)}%`);
      }
      // Bonus: explicitly avoid an OHKO. This is the most valuable
      // defensive Tera scenario.
      if (worstNoTera >= 100 && worstWithTera < 80) {
        teraBenefit += weights.survival * 0.6;
        teraReasons.push('Tera saves from OHKO');
      }
    }

    // 3) Apply the net effect. Cost is always paid; benefit may or may
    // not exceed it. If the net is positive, surface the reasons; if
    // negative, surface a single "save Tera for later" reason so the
    // user understands the engine isn't merely ignoring the option.
    const net = teraBenefit - teraCost;
    score += net;
    if (net > 0) {
      reasons.push(...teraReasons);
    } else {
      reasons.push('save Tera for later');
    }
  }

  const primaryReason = describeMoveAction(action, damage ?? null, advantage > 0, tera, analysis.kind);
  return {
    action,
    score,
    primaryReason,
    reasons,
    damage,
    speedAdvantage: advantage,
  };
}

/**
 * Estimate hazard chip damage on switch-in as a % of the candidate's
 * max HP. Uses the standard rules (SR scales by Rock weakness, Spikes
 * by layer count and only on grounded mons, etc.).
 */
function hazardChipPercent(candidate: PokemonSnapshot, sideConditions: string[]): number {
  let chip = 0;
  const conds = sideConditions.map((c) => c.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const types = candidate.types.map((t) => t.toLowerCase());
  const isFlying = types.includes('flying');
  const grounded = !isFlying && candidate.ability !== 'levitate' && candidate.item !== 'airballoon';
  const hasBoots = candidate.item === 'heavydutyboots';

  if (hasBoots) return 0;

  if (conds.includes('stealthrock')) {
    const rockEff = rockTypeEffectiveness(types);
    chip += 12.5 * rockEff;
  }
  if (grounded) {
    const spikesLayers = conds.filter((c) => c === 'spikes').length;
    if (spikesLayers === 1) chip += 12.5;
    else if (spikesLayers === 2) chip += 16.67;
    else if (spikesLayers >= 3) chip += 25;
    if (conds.includes('stickyweb')) {
      // Sticky Web doesn't chip but slows; we ignore the speed change here.
    }
    if (conds.includes('toxicspikes')) chip += 6.25; // poison turn 1 chip
  }
  return chip;
}

function rockTypeEffectiveness(types: string[]): number {
  // Effectiveness of Rock against the candidate's types.
  const chart: Record<string, number> = {
    bug: 2, fire: 2, flying: 2, ice: 2,
    fighting: 0.5, ground: 0.5, steel: 0.5,
  };
  let mult = 1;
  for (const t of types) {
    if (t in chart) mult *= chart[t];
  }
  return mult;
}

function maxOffensiveBoost(boosts: PokemonSnapshot['boosts']): number {
  return Math.max(boosts.atk ?? 0, boosts.spa ?? 0);
}

function scoreSwitchAction(
  snapshot: BattleSnapshot,
  action: LegalAction,
  weights: Weights,
): ScoredAction {
  const idx = action.switchIndex ?? -1;
  const candidate = teamMember(snapshot, idx);
  const reasons: string[] = [];
  let score = 0;

  if (!candidate || candidate.fainted) {
    return {
      action,
      score: -1000,
      primaryReason: 'unavailable',
      reasons: ['cannot switch'],
    };
  }

  const playerSet = exactPlayer(candidate, snapshot.format, snapshot.generation);
  const opponentActive = snapshot.opponent.active;
  if (!opponentActive) {
    return {
      action,
      score: 0,
      primaryReason: `switch to ${candidate.displayName}`,
      reasons: [],
    };
  }
  const opponentSet = inferOpponent(opponentActive, snapshot.format, snapshot.generation);

  const ctx: CalcContext = {
    generation: snapshot.generation,
    attacker: opponentSet,
    defender: playerSet,
    field: snapshot.field,
    attackerSide: snapshot.opponent,
    defenderSide: snapshot.player,
  };

  let worstIncomingPercent = 0;
  for (const move of opponentSet.moves) {
    const dmg = estimateDamage(ctx, move);
    if (!dmg) continue;
    // Keep the raw percent (no cap) so the scorer can distinguish
    // "barely OHKO'd" from "OHKO'd with overkill" — important when no
    // switch survives and we must pick the least-bad option.
    if (dmg.maxPercent > worstIncomingPercent) worstIncomingPercent = dmg.maxPercent;
  }

  const oppBoost = maxOffensiveBoost(opponentActive.boosts);
  const hazardChip = hazardChipPercent(candidate, snapshot.player.sideConditions);
  const rawIncoming = worstIncomingPercent + hazardChip;
  const displayIncoming = Math.min(100, rawIncoming);
  const candidateHpPercent = candidate.hpPercent;
  const survival = Math.max(0, candidateHpPercent - displayIncoming);
  score += weights.survival * (survival / 100);

  // Tapered OHKO penalty. Begin penalizing at 70% incoming and ramp
  // smoothly to full weight at 100%+. Above 100% the penalty keeps
  // growing (but at a slower rate) so a switch that's OHKO'd by every
  // move ranks below one that's only OHKO'd by one move.
  const ohkoPressure = Math.max(0, (rawIncoming - 70) / 30); // 0 at 70%, 1 at 100%
  if (ohkoPressure > 0) {
    score -= weights.survival * Math.min(1.5, ohkoPressure);
  }
  if (rawIncoming >= 95) {
    reasons.push(rawIncoming >= 150 ? 'OHKOed with overkill' : 'OHKOed by likely move');
  } else if (displayIncoming < 30) {
    reasons.push(`takes ≤${Math.round(displayIncoming)}% from likely moves`);
  }

  if (hazardChip > 0) {
    score -= weights.hazard * (hazardChip / 25);
    if (hazardChip >= 25) reasons.push(`${Math.round(hazardChip)}% hazard chip`);
  }

  // Penalize switching into a Pokemon already boosted on offense — this
  // was the lethal case in the user's loss (Eelektross into +1 Reshiram).
  if (oppBoost >= 1) {
    score -= weights.survival * 0.4 * oppBoost;
    reasons.push(`opponent is +${oppBoost}`);
  }

  const candidateSpe = speedStat(playerSet);
  const opponentSpe = speedStat(opponentSet);
  if (candidateSpe > opponentSpe) {
    score += weights.speed * 0.6;
    reasons.push('outspeeds incoming threat');
  } else if (oppBoost >= 1 && candidateSpe < opponentSpe) {
    // Slow into a boosted sweeper is doubly bad — likely to die without
    // doing anything back.
    score -= weights.speed * 0.4;
  }

  // Offensive threat back from the switch-in. This is critical for
  // matchups where every switch is OHKO'd — the best switch is the one
  // that revenge-kills the threat after we faint. We probe the candidate's
  // best move against the opponent and add a reward proportional to
  // expected damage.
  const offenseCtx: CalcContext = {
    generation: snapshot.generation,
    attacker: playerSet,
    defender: opponentSet,
    field: snapshot.field,
    attackerSide: snapshot.player,
    defenderSide: snapshot.opponent,
  };
  let bestOutgoingPercent = 0;
  let bestOutgoingMove = '';
  for (const move of playerSet.moves) {
    const dmg = estimateDamage(offenseCtx, move);
    if (!dmg) continue;
    const expected = (dmg.minPercent + dmg.maxPercent) / 2;
    if (expected > bestOutgoingPercent) {
      bestOutgoingPercent = expected;
      bestOutgoingMove = move;
    }
  }
  // Weight offensive threat about as strongly as defensive survival so
  // a switch that revenge-kills outweighs one that merely "survives" but
  // does nothing back. Cap at ~100% to avoid blow-up on guaranteed OHKOs.
  const cappedOffense = Math.min(100, bestOutgoingPercent);
  score += weights.survival * 0.6 * (cappedOffense / 100);
  if (cappedOffense >= 80) {
    reasons.push(`threatens OHKO with ${bestOutgoingMove}`);
  } else if (cappedOffense >= 50) {
    reasons.push(`hits back for ~${Math.round(cappedOffense)}%`);
  }

  // Discourage handing the opponent a momentum-free switch.
  score -= weights.freeSwitch * 0.2;

  // KEEP MOMENTUM. Per top-ladder commentary, switching out of a winning
  // matchup is a recurring beginner mistake. If the *current* active
  // outspeeds the opponent and threatens ≥45% damage with its best
  // move, switching wastes the favorable position.
  const winningNow = activeMatchupAdvantage(snapshot);
  if (winningNow >= 1) {
    score -= weights.freeSwitch * winningNow;
    reasons.push('keep momentum: current matchup is favorable');
  }

  return {
    action,
    score,
    primaryReason: describeSwitchAction(candidate, displayIncoming, survival),
    reasons,
    estimatedIncoming: displayIncoming,
    speedAdvantage: candidateSpe - opponentSpe,
  };
}

/**
 * Returns a 0-2 score indicating how favorable the *current* matchup is
 * for the active Pokemon. Used to penalize switching away when we have
 * the upper hand.
 *
 *   0   = neutral / losing matchup, switching is fine
 *   1   = mild advantage (outspeed + threaten damage)
 *   2   = strong advantage (outspeed + threaten KO + resist incoming)
 */
function activeMatchupAdvantage(snapshot: BattleSnapshot): number {
  const player = snapshot.player.active;
  const opp = snapshot.opponent.active;
  if (!player || !opp) return 0;
  const playerSet = exactPlayer(player, snapshot.format, snapshot.generation);
  const oppSet = inferOpponent(opp, snapshot.format, snapshot.generation);

  const outCtx: CalcContext = {
    generation: snapshot.generation,
    attacker: playerSet, defender: oppSet,
    field: snapshot.field,
    attackerSide: snapshot.player, defenderSide: snapshot.opponent,
  };
  const inCtx: CalcContext = {
    generation: snapshot.generation,
    attacker: oppSet, defender: playerSet,
    field: snapshot.field,
    attackerSide: snapshot.opponent, defenderSide: snapshot.player,
  };
  let bestOut = 0;
  for (const m of playerSet.moves) {
    const d = estimateDamage(outCtx, m);
    if (d && d.maxPercent > bestOut) bestOut = d.maxPercent;
  }
  let worstIn = 0;
  for (const m of oppSet.moves) {
    const d = estimateDamage(inCtx, m);
    if (d && d.maxPercent > worstIn) worstIn = d.maxPercent;
  }
  const outspeeds = speedStat(playerSet) > speedStat(oppSet);
  if (!outspeeds) return 0;
  if (bestOut >= 90 && worstIn < 50) return 2;
  if (bestOut >= 45 && worstIn < 60) return 1;
  return 0;
}

function aggregateConfidence(snapshot: BattleSnapshot): { confidence: number; caveats: string[] } {
  const caveats: string[] = [];
  const opp = snapshot.opponent.active;
  if (!opp) return { confidence: 1, caveats };
  const inferred = inferOpponent(opp, snapshot.format, snapshot.generation);
  const flags = inferred.inferred;
  if (flags.moves) caveats.push('opponent moves partly guessed');
  if (flags.item) caveats.push('opponent item unknown');
  if (flags.ability) caveats.push('opponent ability unknown');
  if (flags.evs) caveats.push('opponent EV spread guessed');
  return { confidence: inferred.confidence, caveats };
}

export function recommend(snapshot: BattleSnapshot, aggressiveness: Aggressiveness = 'balanced'): Recommendation {
  const weights = weightsForFormat(aggressiveness, snapshot.format);

  if (snapshot.legalActions.length === 0) {
    return { ordered: [], confidence: 0, caveats: ['no legal actions'] };
  }

  // Team preview: nobody is active yet. Score each lead candidate against
  // the opponent's revealed (or first-listed) Pokemon as the likely lead.
  if (snapshot.phase === 'preview') {
    return recommendTeamPreview(snapshot, weights);
  }

  const player = snapshot.player.active;
  const opponent = snapshot.opponent.active;
  if (!player) {
    return { ordered: [], confidence: 0, caveats: ['no active Pokemon'] };
  }

  const playerSet = exactPlayer(player, snapshot.format, snapshot.generation);
  const opponentSet = opponent
    ? inferOpponent(opponent, snapshot.format, snapshot.generation)
    : null;

  const scored: ScoredAction[] = [];
  for (const action of snapshot.legalActions) {
    if (action.kind === 'move' && opponentSet) {
      const ctx: CalcContext = {
        generation: snapshot.generation,
        attacker: playerSet,
        defender: opponentSet,
        field: snapshot.field,
        attackerSide: snapshot.player,
        defenderSide: snapshot.opponent,
      };
      scored.push(scoreMoveAction(snapshot, action, ctx, weights, false));
    } else if (action.kind === 'tera-move' && opponentSet) {
      const ctx: CalcContext = {
        generation: snapshot.generation,
        attacker: playerSet,
        defender: opponentSet,
        field: snapshot.field,
        attackerSide: snapshot.player,
        defenderSide: snapshot.opponent,
      };
      scored.push(scoreMoveAction(snapshot, action, ctx, weights, true));
    } else if (action.kind === 'switch') {
      scored.push(scoreSwitchAction(snapshot, action, weights));
    } else {
      scored.push({ action, score: 0, primaryReason: action.label, reasons: [] });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const { confidence, caveats } = aggregateConfidence(snapshot);
  return { ordered: scored, confidence, caveats };
}

function recommendTeamPreview(snapshot: BattleSnapshot, weights: Weights): Recommendation {
  const opponentLead = snapshot.opponent.team[0];
  if (!opponentLead) {
    const ordered = snapshot.legalActions.map<ScoredAction>((a) => ({
      action: a,
      score: 0,
      primaryReason: a.label,
      reasons: ['team preview — opponent unknown'],
    }));
    return { ordered, confidence: 0.3, caveats: ['opponent team unrevealed'] };
  }
  const opponentSet = inferOpponent(opponentLead, snapshot.format, snapshot.generation);

  const scored: ScoredAction[] = [];
  for (const action of snapshot.legalActions) {
    if (action.kind !== 'switch' || action.switchIndex === undefined) {
      scored.push({ action, score: 0, primaryReason: action.label, reasons: [] });
      continue;
    }
    const candidate = snapshot.player.team[action.switchIndex];
    if (!candidate) {
      scored.push({ action, score: -1000, primaryReason: 'unavailable', reasons: [] });
      continue;
    }
    const candidateSet = exactPlayer(candidate, snapshot.format, snapshot.generation);
    const reasons: string[] = [];
    let score = 0;

    // How well does this lead hit the opponent's lead with its best move?
    let bestOutgoing = 0;
    const outgoingCtx: CalcContext = {
      generation: snapshot.generation,
      attacker: candidateSet,
      defender: opponentSet,
      field: snapshot.field,
      attackerSide: snapshot.player,
      defenderSide: snapshot.opponent,
    };
    for (const move of candidateSet.moves) {
      const dmg = estimateDamage(outgoingCtx, move);
      if (!dmg) continue;
      const expected = (dmg.minPercent + dmg.maxPercent) / 2;
      if (expected > bestOutgoing) bestOutgoing = expected;
    }
    score += weights.damage * bestOutgoing;

    // How much do they hit us back?
    let worstIncoming = 0;
    const incomingCtx: CalcContext = {
      generation: snapshot.generation,
      attacker: opponentSet,
      defender: candidateSet,
      field: snapshot.field,
      attackerSide: snapshot.opponent,
      defenderSide: snapshot.player,
    };
    for (const move of opponentSet.moves) {
      const dmg = estimateDamage(incomingCtx, move);
      if (!dmg) continue;
      if (dmg.maxPercent > worstIncoming) worstIncoming = dmg.maxPercent;
    }
    score += weights.survival * ((100 - Math.min(worstIncoming, 100)) / 100);
    if (worstIncoming >= 100) {
      score -= weights.survival * 0.8;
      reasons.push('OHKOed by likely move');
    }

    // Speed control matters a lot for leads.
    const cSpe = speedStat(candidateSet);
    const oSpe = speedStat(opponentSet);
    if (cSpe > oSpe) {
      score += weights.speed;
      reasons.push('outspeeds opposing lead');
    } else {
      score -= weights.speed * 0.5;
    }

    if (bestOutgoing >= 50) reasons.push(`hits lead for ~${Math.round(bestOutgoing)}%`);
    if (worstIncoming < 30) reasons.push('takes <30% back');

    scored.push({
      action,
      score,
      primaryReason: `Lead with ${candidate.displayName}${bestOutgoing >= 50 ? ` — hits ~${Math.round(bestOutgoing)}%` : ''}`,
      reasons,
      estimatedIncoming: worstIncoming,
      speedAdvantage: cSpe - oSpe,
    });
  }

  scored.sort((a, b) => b.score - a.score);
  const caveats = ['team preview — opponent set partly inferred'];
  return { ordered: scored, confidence: opponentSet.confidence, caveats };
}
