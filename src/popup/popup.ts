/**
 * Popup script. Reads current settings on open, binds inputs to the
 * settings store, and writes changes back. The content script listens
 * for chrome.storage changes and re-renders.
 */

import { loadSettings, saveSettings } from '@/common/settings';
import type { Settings } from '@/common/messages';
import { clearRecLog, loadRecLog, REC_LOG_SCHEMA_VERSION } from '@/common/recLog';

async function init() {
  const settings = await loadSettings();
  bindToggle('enabled', settings.enabled, (v) => saveSettings({ enabled: v }));
  bindToggle('showDamage', settings.showDamage, (v) => saveSettings({ showDamage: v }));
  bindToggle('highlightButtons', settings.highlightButtons, (v) => saveSettings({ highlightButtons: v }));
  bindSelect<Settings['aggressiveness']>('aggressiveness', settings.aggressiveness, (v) =>
    saveSettings({ aggressiveness: v }),
  );
  bindSelect<Settings['position']>('position', settings.position, (v) => saveSettings({ position: v }));

  await initLogControls();
}

async function initLogControls() {
  const exportBtn = document.getElementById('exportLog') as HTMLButtonElement | null;
  const clearBtn = document.getElementById('clearLog') as HTMLButtonElement | null;
  const summary = document.getElementById('logSummary');

  const refresh = async () => {
    const store = await loadRecLog();
    const turns = store.entries.length;
    const rooms = new Set(store.entries.map((e) => e.roomId)).size;
    if (summary) {
      summary.textContent = turns
        ? `${turns} turn${turns === 1 ? '' : 's'} across ${rooms} battle${rooms === 1 ? '' : 's'}.`
        : 'No turns recorded yet.';
    }
    if (exportBtn) exportBtn.disabled = turns === 0;
    if (clearBtn) clearBtn.disabled = turns === 0;
  };

  exportBtn?.addEventListener('click', async () => {
    const store = await loadRecLog();
    const payload = { schemaVersion: REC_LOG_SCHEMA_VERSION, exportedAt: new Date().toISOString(), ...store };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const a = document.createElement('a');
    a.href = url;
    a.download = `showdown-support-log-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  });

  clearBtn?.addEventListener('click', async () => {
    await clearRecLog();
    await refresh();
  });

  await refresh();
}

function bindToggle(id: string, current: boolean, onChange: (v: boolean) => void) {
  const el = document.getElementById(id) as HTMLInputElement | null;
  if (!el) return;
  el.checked = current;
  el.addEventListener('change', () => onChange(el.checked));
}

function bindSelect<T extends string>(id: string, current: T, onChange: (v: T) => void) {
  const el = document.getElementById(id) as HTMLSelectElement | null;
  if (!el) return;
  el.value = current;
  el.addEventListener('change', () => onChange(el.value as T));
}

void init();
