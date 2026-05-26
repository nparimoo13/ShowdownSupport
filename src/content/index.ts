/**
 * Content script (ISOLATED world).
 *
 * Receives BattleSnapshot messages from the bridge (MAIN world) via
 * window.postMessage, runs the scorer, and renders the suggestion UI.
 * Also listens for settings changes from the popup so toggles take
 * effect immediately.
 */

import { Overlay } from '@/ui/overlay';
import { recommend, type Recommendation } from '@/engine/scorer';
import { loadSettings, onSettingsChanged } from '@/common/settings';
import {
  POSTMSG_NAMESPACE,
  type PostMessageEnvelope,
  type Settings,
} from '@/common/messages';
import type { BattleSnapshot } from '@/engine/snapshot';
import { appendLogEntry } from '@/common/recLog';

const overlay = new Overlay();
let currentSettings: Settings | null = null;
let lastSnapshotByRoom = new Map<string, BattleSnapshot>();
let lastRoomId: string | null = null;

async function bootstrap() {
  currentSettings = await loadSettings();
  overlay.setSettings(currentSettings);

  onSettingsChanged((settings) => {
    currentSettings = settings;
    overlay.setSettings(settings);
    // Re-render with the latest snapshot to reflect new settings.
    if (lastRoomId) {
      const snap = lastSnapshotByRoom.get(lastRoomId);
      if (snap) renderForSnapshot(snap);
    }
  });

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data as PostMessageEnvelope | undefined;
    if (!data || data.namespace !== POSTMSG_NAMESPACE) return;

    switch (data.message.type) {
      case 'snapshot':
        handleSnapshot(data.message.snapshot);
        break;
      case 'battle-ended':
        lastSnapshotByRoom.delete(data.message.roomId);
        if (lastRoomId === data.message.roomId) {
          overlay.renderEmpty('Battle ended.');
        }
        break;
      case 'bridge-ready':
        // Bridge has detected the Showdown client and is ready to send.
        break;
    }
  });
}

function handleSnapshot(snapshot: BattleSnapshot) {
  lastSnapshotByRoom.set(snapshot.roomId, snapshot);
  lastRoomId = snapshot.roomId;
  renderForSnapshot(snapshot);
}

function renderForSnapshot(snapshot: BattleSnapshot) {
  if (!currentSettings?.enabled) return;
  if (snapshot.phase === 'finished') {
    overlay.renderEmpty('Battle finished.');
    return;
  }
  if (snapshot.phase === 'wait') {
    overlay.renderEmpty('Waiting for opponent…');
    return;
  }
  if (snapshot.legalActions.length === 0) {
    overlay.renderEmpty('No legal actions yet.');
    return;
  }
  try {
    const start = performance.now();
    const recommendation = recommend(snapshot, currentSettings.aggressiveness);
    const ms = Math.round(performance.now() - start);
    if (recommendation.ordered.length === 0) {
      overlay.renderEmpty('Could not score actions.');
      return;
    }
    overlay.render(recommendation);
    if (ms > 250) console.info('[ShowdownSupport] slow turn analysis', ms, 'ms');
    void recordToLog(snapshot, recommendation);
  } catch (err) {
    console.warn('[ShowdownSupport] scorer failed', err);
    overlay.renderEmpty('Analysis failed — see console.');
  }
}

async function recordToLog(snapshot: BattleSnapshot, recommendation: Recommendation) {
  try {
    if (snapshot.phase !== 'turn' && snapshot.phase !== 'preview' && snapshot.phase !== 'forceSwitch') return;
    await appendLogEntry(snapshot, recommendation);
  } catch (err) {
    console.warn('[ShowdownSupport] failed to update recommendation log', err);
  }
}

void bootstrap();
