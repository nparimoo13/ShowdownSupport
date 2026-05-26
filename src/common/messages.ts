/**
 * Message contracts used in three places:
 *   - bridge (MAIN world) -> content script (ISOLATED) via window.postMessage
 *   - popup <-> content script via chrome.runtime messages
 *   - background <-> content script via chrome.runtime messages
 */

import type { BattleSnapshot } from '@/engine/snapshot';

/** Sent via window.postMessage between bridge and content script */
export const POSTMSG_NAMESPACE = 'showdown-support';

export type BridgeMessage =
  | { type: 'snapshot'; snapshot: BattleSnapshot }
  | { type: 'battle-ended'; roomId: string }
  | { type: 'bridge-ready' };

export interface PostMessageEnvelope {
  namespace: typeof POSTMSG_NAMESPACE;
  message: BridgeMessage;
}

/** Settings shared across the extension */
export interface Settings {
  enabled: boolean;
  aggressiveness: 'safe' | 'balanced' | 'aggressive';
  showDamage: boolean;
  highlightButtons: boolean;
  position: 'right' | 'left' | 'bottom';
}

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  aggressiveness: 'balanced',
  showDamage: true,
  highlightButtons: true,
  position: 'right',
};

/** chrome.runtime messages */
export type RuntimeMessage =
  | { type: 'get-settings' }
  | { type: 'update-settings'; settings: Partial<Settings> }
  | { type: 'settings-changed'; settings: Settings };

export type RuntimeResponse =
  | { ok: true; settings?: Settings }
  | { ok: false; error: string };
