/**
 * Translates a Showdown room (battle + request) into a BattleSnapshot.
 *
 * Runs in the page's MAIN world so it has access to `window.Dex` for
 * canonical id normalization. Falls back to lightweight normalization
 * when Dex is unavailable (some early load states).
 */

import {
  SNAPSHOT_VERSION,
  type BattlePhase,
  type BattleSnapshot,
  type BoostTable,
  type FieldSnapshot,
  type LegalAction,
  type MoveInfo,
  type PokemonSnapshot,
  type SideSnapshot,
  type StatTable,
} from '@/engine/snapshot';
import type {
  ShowdownBattle,
  ShowdownPokemon,
  ShowdownRequest,
  ShowdownRequestActive,
  ShowdownRoom,
  ShowdownServerPokemon,
  ShowdownSide,
} from '@/types/showdown';

function toId(name: string | undefined | null): string {
  if (!name) return '';
  return String(name).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function parseGenFromFormat(format: string): number {
  const m = format.match(/gen(\d+)/i);
  return m ? Number(m[1]) : 9;
}

function parseCondition(cond: string | undefined): { hp: number; maxHp: number; status: string | null; fainted: boolean } {
  if (!cond || cond === '0 fnt') return { hp: 0, maxHp: 0, status: null, fainted: true };
  const parts = cond.split(' ');
  const [hpStr, statusRaw] = parts;
  let hp = 0;
  let maxHp = 100;
  if (hpStr.includes('/')) {
    const [h, m] = hpStr.split('/').map((n) => Number(n));
    hp = h;
    maxHp = m;
  } else {
    hp = Number(hpStr);
    maxHp = 100;
  }
  const status = statusRaw && statusRaw !== 'fnt' ? statusRaw : null;
  const fainted = statusRaw === 'fnt' || hp === 0;
  return { hp, maxHp, status, fainted };
}

function speciesFromDetails(details: string): { species: string; level: number; gender?: 'M' | 'F' | 'N' } {
  // e.g. "Pikachu, L83, F" or "Garchomp, M" or "Mew"
  const parts = details.split(',').map((p) => p.trim());
  const species = parts[0];
  let level = 100;
  let gender: 'M' | 'F' | 'N' | undefined;
  for (const p of parts.slice(1)) {
    if (p.startsWith('L')) level = Number(p.slice(1)) || 100;
    else if (p === 'M' || p === 'F') gender = p;
    else if (p === 'shiny' || p === 'tera') continue;
  }
  return { species, level, gender };
}

function makeMoveInfo(id: string, name: string, opts: Partial<MoveInfo> = {}): MoveInfo {
  return {
    id: toId(id),
    name: name || id,
    pp: opts.pp,
    maxPp: opts.maxPp,
    disabled: opts.disabled,
    target: opts.target,
  };
}

function makeStats(serverPoke: ShowdownServerPokemon | undefined, maxHp: number): StatTable | undefined {
  if (!serverPoke) return undefined;
  return {
    hp: maxHp,
    atk: serverPoke.stats.atk,
    def: serverPoke.stats.def,
    spa: serverPoke.stats.spa,
    spd: serverPoke.stats.spd,
    spe: serverPoke.stats.spe,
  };
}

function buildPokemonFromServer(server: ShowdownServerPokemon, clientPoke: ShowdownPokemon | null): PokemonSnapshot {
  const { species, level, gender } = speciesFromDetails(server.details);
  const cond = parseCondition(server.condition);
  const types = clientPoke?.types ?? [];
  const stats = makeStats(server, cond.maxHp);
  const knownMoves: MoveInfo[] = server.moves.map((mv) => makeMoveInfo(mv, mv));
  return {
    ident: server.ident,
    species: toId(species),
    displayName: species,
    level,
    gender,
    hp: cond.hp,
    maxHp: cond.maxHp,
    hpPercent: cond.maxHp > 0 ? (cond.hp / cond.maxHp) * 100 : 0,
    status: cond.status,
    fainted: cond.fainted,
    active: Boolean(server.active || clientPoke?.side?.active?.includes(clientPoke ?? null)),
    revealed: true,
    types,
    teraType: server.teraType ?? null,
    terastallized: Boolean(server.terastallized || clientPoke?.terastallized),
    boosts: (clientPoke?.boosts ?? {}) as BoostTable,
    knownMoves,
    ability: toId(server.ability || server.baseAbility) || null,
    item: toId(server.item) || null,
    stats,
  };
}

function buildPokemonFromClient(clientPoke: ShowdownPokemon): PokemonSnapshot {
  const { species, level, gender } = speciesFromDetails(clientPoke.details);
  const speciesId = toId(clientPoke.species || species);
  const knownMoves: MoveInfo[] = (clientPoke.moveTrack ?? []).map(([name]) => makeMoveInfo(toId(name), name));
  return {
    ident: clientPoke.ident,
    species: speciesId,
    displayName: species,
    level,
    gender,
    hp: clientPoke.hp ?? 0,
    maxHp: clientPoke.maxhp ?? 100,
    hpPercent: clientPoke.maxhp > 0 ? (clientPoke.hp / clientPoke.maxhp) * 100 : 0,
    status: clientPoke.status || null,
    fainted: clientPoke.fainted ?? false,
    active: Boolean(clientPoke.side?.active?.includes(clientPoke)),
    revealed: true,
    types: clientPoke.types ?? [],
    teraType: clientPoke.teraType ?? null,
    terastallized: Boolean(clientPoke.terastallized),
    boosts: (clientPoke.boosts ?? {}) as BoostTable,
    knownMoves,
    ability: toId(clientPoke.ability || clientPoke.baseAbility) || null,
    item: toId(clientPoke.item) || null,
  };
}

function pickActive(side: ShowdownSide): ShowdownPokemon | null {
  const active = side.active?.[0];
  return active ?? null;
}

function buildPlayerSide(
  battle: ShowdownBattle,
  request: ShowdownRequest | null,
  side: ShowdownSide,
): SideSnapshot {
  const serverPokes = request?.side?.pokemon ?? [];
  const clientByIdent = new Map<string, ShowdownPokemon>();
  for (const p of side.pokemon ?? []) clientByIdent.set(p.ident, p);

  const team: PokemonSnapshot[] = serverPokes.map((sp) => {
    const cp = clientByIdent.get(sp.ident) ?? null;
    return buildPokemonFromServer(sp, cp);
  });

  let active: PokemonSnapshot | null = null;
  const activeClient = pickActive(side);
  if (activeClient) {
    active = team.find((p) => p.ident === activeClient.ident) ?? buildPokemonFromClient(activeClient);
    active.active = true;
  }

  return {
    slot: side.sideid,
    name: side.name ?? null,
    isPlayer: true,
    active,
    team,
    sideConditions: Object.keys(side.sideConditions ?? {}),
  };
}

function buildOpponentSide(side: ShowdownSide): SideSnapshot {
  const team = (side.pokemon ?? []).map(buildPokemonFromClient);
  // Pad to revealed-only — Showdown's `pokemon` array on the foe side
  // grows as Pokemon are revealed, so its length already matches reveals.
  const activeClient = pickActive(side);
  let active: PokemonSnapshot | null = null;
  if (activeClient) {
    active = team.find((p) => p.ident === activeClient.ident) ?? buildPokemonFromClient(activeClient);
    active.active = true;
  }
  return {
    slot: side.sideid,
    name: side.name ?? null,
    isPlayer: false,
    active,
    team,
    sideConditions: Object.keys(side.sideConditions ?? {}),
  };
}

const TERRAIN_IDS = new Set(['electricterrain', 'grassyterrain', 'mistyterrain', 'psychicterrain']);

function buildField(battle: ShowdownBattle): FieldSnapshot {
  const all = (battle.pseudoWeather ?? []).map(([name]) => String(name));
  const terrainEntry = all.find((p) => TERRAIN_IDS.has(toId(p)));
  const pseudoWeather = all.filter((p) => !TERRAIN_IDS.has(toId(p)));
  return {
    weather: battle.weather || null,
    terrain: terrainEntry ? toId(terrainEntry) : null,
    pseudoWeather,
  };
}

function derivePhase(request: ShowdownRequest | null | undefined, ended: boolean): BattlePhase {
  if (ended) return 'finished';
  if (!request) return 'unknown';
  if (request.wait) return 'wait';
  if (request.teamPreview) return 'preview';
  if (request.forceSwitch?.some(Boolean)) return 'forceSwitch';
  if (request.active) return 'turn';
  return 'unknown';
}

function buildLegalActions(
  request: ShowdownRequest | null,
  playerSide: SideSnapshot,
  canTera: boolean,
): LegalAction[] {
  if (!request) return [];
  const actions: LegalAction[] = [];

  if (request.teamPreview) {
    playerSide.team.forEach((mon, idx) => {
      actions.push({
        id: `team-${idx + 1}`,
        kind: 'switch',
        label: `Lead with ${mon.displayName}`,
        switchIndex: idx,
        switchSpecies: mon.species,
      });
    });
    return actions;
  }

  if (request.forceSwitch?.some(Boolean)) {
    playerSide.team.forEach((mon, idx) => {
      if (mon.fainted || mon.active) return;
      actions.push({
        id: `switch-${idx + 1}`,
        kind: 'switch',
        label: `Switch to ${mon.displayName}`,
        switchIndex: idx,
        switchSpecies: mon.species,
      });
    });
    return actions;
  }

  const active: ShowdownRequestActive | undefined = request.active?.[0];
  if (active) {
    active.moves.forEach((mv, i) => {
      if (mv.disabled) return;
      const baseAction: LegalAction = {
        id: `move-${i + 1}`,
        kind: 'move',
        label: mv.move,
        moveId: toId(mv.id || mv.move),
        moveName: mv.move,
        pp: mv.pp,
        disabled: mv.disabled,
      };
      actions.push(baseAction);
      if (canTera) {
        actions.push({
          ...baseAction,
          id: `tera-move-${i + 1}`,
          kind: 'tera-move',
          label: `${mv.move} (Terastallize)`,
          baseMoveId: baseAction.moveId,
        });
      }
    });

    if (!active.trapped) {
      playerSide.team.forEach((mon, idx) => {
        if (mon.fainted || mon.active) return;
        actions.push({
          id: `switch-${idx + 1}`,
          kind: 'switch',
          label: `Switch to ${mon.displayName}`,
          switchIndex: idx,
          switchSpecies: mon.species,
        });
      });
    }
  }

  return actions;
}

export function buildSnapshot(room: ShowdownRoom): BattleSnapshot | null {
  const battle = room.battle;
  if (!battle) return null;

  const request = room.request ?? null;

  // Identify our side. The classic client tracks this via mySide; if absent,
  // fall back to request.side.id, then default to p1.
  const playerSideId = battle.mySide?.sideid ?? request?.side?.id ?? 'p1';
  const playerSide = playerSideId === 'p2' ? battle.p2 : battle.p1;
  const opponentSide = playerSide === battle.p1 ? battle.p2 : battle.p1;
  if (!playerSide || !opponentSide) return null;

  const player = buildPlayerSide(battle, request, playerSide);
  const opponent = buildOpponentSide(opponentSide);

  const canTera = Boolean(request?.active?.[0]?.canTerastallize);
  const phase = derivePhase(request, battle.ended ?? false);
  const legalActions = buildLegalActions(request, player, canTera);
  const format = battle.tier ?? '';
  const generation = battle.gen ?? parseGenFromFormat(format);

  return {
    version: SNAPSHOT_VERSION,
    capturedAt: Date.now(),
    roomId: room.id,
    format,
    generation,
    turn: battle.turn ?? 0,
    phase,
    player,
    opponent,
    field: buildField(battle),
    legalActions,
    canTerastallize: canTera,
    recentLog: (battle.stepQueue ?? []).slice(-25),
  };
}
