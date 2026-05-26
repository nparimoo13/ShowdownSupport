/**
 * Background service worker.
 *
 * Handles install/upgrade defaults and acts as a relay if the popup ever
 * needs to query the active content script. For v1 the popup writes
 * directly to chrome.storage and the content script listens, so the
 * worker is mostly a placeholder for future cross-tab coordination.
 */

import { DEFAULT_SETTINGS } from '@/common/messages';

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.sync.get('shsupport.settings');
  if (!existing['shsupport.settings']) {
    await chrome.storage.sync.set({ 'shsupport.settings': DEFAULT_SETTINGS });
  }
});
