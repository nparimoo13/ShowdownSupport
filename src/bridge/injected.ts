/**
 * Runs in the MAIN world on play.pokemonshowdown.com.
 *
 * Reads the Showdown client's internal battle state (`window.app` for the
 * classic Backbone client, `window.PS` for the new preact client) and emits
 * a normalized BattleSnapshot through window.postMessage. The content
 * script (ISOLATED world) listens for those messages and renders the UI.
 *
 * We do not modify any Showdown state from here — strictly read.
 */

import { buildSnapshot } from './snapshotBuilder';
import {
  POSTMSG_NAMESPACE,
  type BridgeMessage,
  type PostMessageEnvelope,
} from '@/common/messages';
import type { ShowdownBattle, ShowdownRoom } from '@/types/showdown';

type ClientFlavor = 'classic' | 'preact' | 'unknown';

interface TrackedRoom {
  room: ShowdownRoom;
  lastTurn: number;
  lastRqid: number | null;
  lastPhase: string;
  lastEnded: boolean;
}

const trackedRooms = new Map<string, TrackedRoom>();
let pollHandle: number | null = null;
let lastFlavor: ClientFlavor = 'unknown';

function post(message: BridgeMessage) {
  const env: PostMessageEnvelope = { namespace: POSTMSG_NAMESPACE, message };
  window.postMessage(env, '*');
}

function detectFlavor(): ClientFlavor {
  if (typeof window.app === 'object' && window.app?.rooms) return 'classic';
  if (typeof window.PS === 'object' && window.PS?.rooms) return 'preact';
  return 'unknown';
}

function getAllRooms(): ShowdownRoom[] {
  const flavor = detectFlavor();
  const rooms: ShowdownRoom[] = [];
  if (flavor === 'classic' && window.app?.rooms) {
    for (const id of Object.keys(window.app.rooms)) {
      const r = window.app.rooms[id];
      if (r) rooms.push(r);
    }
  } else if (flavor === 'preact' && window.PS?.rooms) {
    for (const id of Object.keys(window.PS.rooms)) {
      const r = window.PS.rooms[id];
      if (r) rooms.push(r);
    }
  }
  return rooms;
}

function isBattleRoom(room: ShowdownRoom): boolean {
  if (room.type === 'battle') return true;
  if (typeof room.id === 'string' && room.id.startsWith('battle-')) return true;
  return Boolean(room.battle);
}

/** Snapshot-worthy change detection — avoid spamming the content script. */
function shouldEmit(room: ShowdownRoom, tracked: TrackedRoom): boolean {
  const battle = room.battle;
  if (!battle) return false;
  const turn = battle.turn ?? 0;
  const rqid = room.request?.rqid ?? null;
  const phase = derivePhase(room);
  const ended = battle.ended ?? false;
  if (
    turn !== tracked.lastTurn ||
    rqid !== tracked.lastRqid ||
    phase !== tracked.lastPhase ||
    ended !== tracked.lastEnded
  ) {
    tracked.lastTurn = turn;
    tracked.lastRqid = rqid;
    tracked.lastPhase = phase;
    tracked.lastEnded = ended;
    return true;
  }
  return false;
}

function derivePhase(room: ShowdownRoom): string {
  const req = room.request;
  const battle = room.battle;
  if (battle?.ended) return 'finished';
  if (!req) return 'unknown';
  if (req.wait) return 'wait';
  if (req.teamPreview) return 'preview';
  if (req.forceSwitch?.some(Boolean)) return 'forceSwitch';
  if (req.active) return 'turn';
  return 'unknown';
}

function tickRoom(room: ShowdownRoom) {
  if (!isBattleRoom(room) || !room.battle) return;
  let tracked = trackedRooms.get(room.id);
  if (!tracked) {
    tracked = {
      room,
      lastTurn: -1,
      lastRqid: null,
      lastPhase: '',
      lastEnded: false,
    };
    trackedRooms.set(room.id, tracked);
  } else {
    tracked.room = room;
  }
  if (!shouldEmit(room, tracked)) return;

  try {
    const snapshot = buildSnapshot(room);
    if (snapshot) post({ type: 'snapshot', snapshot });
    if (room.battle?.ended) {
      post({ type: 'battle-ended', roomId: room.id });
    }
  } catch (err) {
    // Bridge must never throw into the page — log and continue.
    console.warn('[ShowdownSupport bridge] snapshot failed', err);
  }
}

function pollOnce() {
  const flavor = detectFlavor();
  if (flavor !== lastFlavor) {
    lastFlavor = flavor;
    post({ type: 'bridge-ready' });
  }
  if (flavor === 'unknown') return;

  // Drop tracking for rooms that no longer exist.
  const liveIds = new Set<string>();
  for (const room of getAllRooms()) {
    liveIds.add(room.id);
    tickRoom(room);
  }
  for (const id of trackedRooms.keys()) {
    if (!liveIds.has(id)) trackedRooms.delete(id);
  }
}

function startPolling() {
  if (pollHandle !== null) return;
  // 250 ms gives near-instant feel without burning CPU. Showdown turn
  // transitions are typically network-bound at >100 ms anyway.
  pollHandle = window.setInterval(pollOnce, 250);
  pollOnce();
}

startPolling();
