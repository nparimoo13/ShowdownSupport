/**
 * Suggestion overlay rendered in the ISOLATED-world content script.
 *
 * The overlay is a fixed-position panel that lives at the side of the
 * Showdown UI. It shows the primary recommendation and up to N
 * alternatives, and (optionally) outlines the matching move/switch
 * button in Showdown's own DOM so the user knows what to click.
 */

import type { Recommendation, ScoredAction } from '@/engine/scorer';
import type { LegalAction } from '@/engine/snapshot';
import type { Settings } from '@/common/messages';

const ROOT_ID = 'showdown-support-overlay';
const HIGHLIGHT_CLASS = 'shsupport-recommend';
const POSITION_STORAGE_KEY = 'showdown-support-overlay-position';

interface CustomPosition {
  left: number;
  top: number;
}

export class Overlay {
  private root: HTMLDivElement | null = null;
  private settings: Settings | null = null;
  private currentHighlights: Element[] = [];
  private dragState: {
    pointerId: number;
    startX: number;
    startY: number;
    startLeft: number;
    startTop: number;
  } | null = null;

  setSettings(settings: Settings) {
    this.settings = settings;
    if (!settings.enabled) {
      this.destroy();
      return;
    }
    if (!this.root) this.mount();
    this.applyPosition();
  }

  private mount() {
    let root = document.getElementById(ROOT_ID) as HTMLDivElement | null;
    if (!root) {
      root = document.createElement('div');
      root.id = ROOT_ID;
      root.className = 'shsupport-overlay';
      document.body.appendChild(root);
    }
    this.root = root;
    this.bindDragHandlers(root);
    this.renderEmpty('Waiting for battle…');
  }

  private applyPosition() {
    if (!this.root || !this.settings) return;
    this.root.classList.remove('position-right', 'position-left', 'position-bottom');
    this.root.style.left = '';
    this.root.style.top = '';
    this.root.style.right = '';
    this.root.style.bottom = '';

    const custom = loadCustomPosition();
    if (custom) {
      this.root.classList.add('position-custom');
      this.applyCustomPosition(custom);
      return;
    }

    this.root.classList.remove('position-custom');
    this.root.classList.add(`position-${this.settings.position}`);
  }

  private applyCustomPosition(position: CustomPosition) {
    if (!this.root) return;
    const clamped = clampPosition(position.left, position.top, this.root);
    this.root.style.left = `${clamped.left}px`;
    this.root.style.top = `${clamped.top}px`;
    this.root.style.right = 'auto';
    this.root.style.bottom = 'auto';
    saveCustomPosition(clamped);
  }

  destroy() {
    this.clearHighlights();
    if (this.root) {
      this.root.remove();
      this.root = null;
    }
  }

  renderEmpty(message: string) {
    if (!this.root || !this.settings?.enabled) return;
    this.root.innerHTML = `
      <div class="shsupport-header" title="Drag to move. Double-click to reset position.">
        <h2>ShowdownSupport</h2>
        <span class="shsupport-drag-hint" aria-hidden="true">drag</span>
      </div>
      <div class="shsupport-empty">${escapeHtml(message)}</div>
    `;
    this.clearHighlights();
  }

  render(recommendation: Recommendation) {
    if (!this.root || !this.settings?.enabled) return;
    const { ordered, confidence, caveats } = recommendation;
    if (ordered.length === 0) {
      this.renderEmpty('No legal actions detected.');
      return;
    }
    const [primary, ...rest] = ordered;
    const showDamage = this.settings.showDamage;
    const confidenceLabel = formatConfidence(confidence, caveats);

    this.root.innerHTML = `
      <div class="shsupport-header" title="Drag to move. Double-click to reset position.">
        <h2>Suggestion</h2>
        <span class="shsupport-drag-hint" aria-hidden="true">drag</span>
      </div>
      ${renderPrimary(primary, showDamage)}
      ${rest.length ? `<ul class="shsupport-alternatives">${rest.slice(0, 4).map((a) => renderAlt(a, showDamage)).join('')}</ul>` : ''}
      <div class="shsupport-confidence">${escapeHtml(confidenceLabel)}</div>
    `;

    if (this.settings.highlightButtons) {
      this.highlightAction(primary.action);
    } else {
      this.clearHighlights();
    }
  }

  private bindDragHandlers(root: HTMLDivElement) {
    root.addEventListener('pointerdown', (event) => {
      if (!(event.target instanceof Element)) return;
      const header = event.target.closest('.shsupport-header');
      if (!header) return;

      const rect = root.getBoundingClientRect();
      root.classList.remove('position-right', 'position-left', 'position-bottom');
      root.classList.add('position-custom');
      root.style.left = `${rect.left}px`;
      root.style.top = `${rect.top}px`;
      root.style.right = 'auto';
      root.style.bottom = 'auto';

      this.dragState = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startLeft: rect.left,
        startTop: rect.top,
      };
      root.setPointerCapture(event.pointerId);
      root.classList.add('is-dragging');
      event.preventDefault();
    });

    root.addEventListener('pointermove', (event) => {
      if (!this.dragState || this.dragState.pointerId !== event.pointerId) return;
      const left = this.dragState.startLeft + event.clientX - this.dragState.startX;
      const top = this.dragState.startTop + event.clientY - this.dragState.startY;
      this.applyCustomPosition({ left, top });
    });

    const endDrag = (event: PointerEvent) => {
      if (!this.dragState || this.dragState.pointerId !== event.pointerId) return;
      this.dragState = null;
      root.classList.remove('is-dragging');
      if (root.hasPointerCapture(event.pointerId)) root.releasePointerCapture(event.pointerId);
    };
    root.addEventListener('pointerup', endDrag);
    root.addEventListener('pointercancel', endDrag);

    root.addEventListener('dblclick', (event) => {
      if (!(event.target instanceof Element) || !event.target.closest('.shsupport-header')) return;
      clearCustomPosition();
      this.applyPosition();
    });
  }

  private clearHighlights() {
    for (const el of this.currentHighlights) el.classList.remove(HIGHLIGHT_CLASS);
    this.currentHighlights = [];
  }

  /**
   * Find Showdown's own move/switch button in the page and add a CSS
   * highlight class to it. Showdown renders move buttons as
   * `button[name="chooseMove"]` with `value=<index>` (1-based) and
   * switch buttons as `button[name="chooseSwitch"]` with `value=<index>`
   * in the classic client. The preact client uses the same names.
   */
  private highlightAction(action: LegalAction) {
    this.clearHighlights();
    const root = document.querySelector('.battle-controls') ?? document.body;

    let selector: string | null = null;
    if (action.kind === 'move' || action.kind === 'tera-move') {
      const idx = Number(action.id.split('-').pop());
      if (Number.isFinite(idx)) {
        selector = `button[name="chooseMove"][value="${idx}"], button[data-tooltip*="move|"]:nth-of-type(${idx})`;
      }
    } else if (action.kind === 'switch' && typeof action.switchIndex === 'number') {
      const idx = action.switchIndex + 1;
      selector = `button[name="chooseSwitch"][value="${idx}"], button[name="chooseTeamPreview"][value="${idx}"]`;
    }
    if (!selector) return;

    const matches = root.querySelectorAll(selector);
    matches.forEach((el) => {
      el.classList.add(HIGHLIGHT_CLASS);
      this.currentHighlights.push(el);
    });
  }
}

function renderPrimary(action: ScoredAction, showDamage: boolean): string {
  const reasonLine = showDamage ? action.primaryReason : stripDamageNumbers(action.primaryReason);
  const supporting = action.reasons.slice(0, 2).join(' · ');
  return `
    <div class="shsupport-primary">
      <div class="label">Recommended</div>
      <div class="action">${escapeHtml(reasonLine)}</div>
      ${supporting ? `<div class="reason">${escapeHtml(supporting)}</div>` : ''}
    </div>
  `;
}

function renderAlt(action: ScoredAction, showDamage: boolean): string {
  const label = showDamage ? action.primaryReason : stripDamageNumbers(action.primaryReason);
  const supporting = action.reasons.slice(0, 1).join('');
  return `
    <li>
      <span class="action">${escapeHtml(label)}</span>
      ${supporting ? `<span class="reason">${escapeHtml(supporting)}</span>` : ''}
    </li>
  `;
}

function formatConfidence(confidence: number, caveats: string[]): string {
  const pct = Math.round(confidence * 100);
  if (caveats.length === 0) return `Confidence ${pct}%`;
  return `Confidence ${pct}% · ${caveats.join(', ')}`;
}

function stripDamageNumbers(s: string): string {
  return s.replace(/\s*[—-]\s*\d+%[–-]\d+%/g, '').replace(/\s*\(\d+%[–-]\d+%\)/g, '');
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function loadCustomPosition(): CustomPosition | null {
  try {
    const raw = window.localStorage.getItem(POSITION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CustomPosition>;
    if (typeof parsed.left !== 'number' || typeof parsed.top !== 'number') return null;
    return parsed as CustomPosition;
  } catch {
    return null;
  }
}

function saveCustomPosition(position: CustomPosition) {
  try {
    window.localStorage.setItem(POSITION_STORAGE_KEY, JSON.stringify(position));
  } catch {
    // Best-effort only. Dragging still works for the current page session.
  }
}

function clearCustomPosition() {
  try {
    window.localStorage.removeItem(POSITION_STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
}

function clampPosition(left: number, top: number, element: HTMLElement): CustomPosition {
  const rect = element.getBoundingClientRect();
  const margin = 8;
  const maxLeft = Math.max(margin, window.innerWidth - rect.width - margin);
  const maxTop = Math.max(margin, window.innerHeight - rect.height - margin);
  return {
    left: Math.min(Math.max(margin, left), maxLeft),
    top: Math.min(Math.max(margin, top), maxTop),
  };
}
