import { GRID_KEYS, type CommandSlot, type GridKey } from '../game/core';
import type { Input } from '../view/input';
import { escapeHtml, type Tooltip } from './tooltip';

/** Tooltip body for a command: name and hotkey, cost or state, what it does, and why it's unavailable. */
export function slotTooltip(slot: CommandSlot) {
  return `<header><strong>${escapeHtml(slot.label)}</strong><kbd>${slot.key.toUpperCase()}</kbd></header>`
    + (slot.detail ? `<div class="tip-detail">${escapeHtml(slot.detail)}</div>` : '')
    + (slot.description ? `<p>${escapeHtml(slot.description)}</p>` : '')
    + (slot.reason ? `<p class="tip-reason">${escapeHtml(slot.reason)}</p>` : '');
}

const COMMAND_GLYPHS: Record<CommandSlot['command']['type'], string> = {
  move: '➤', stop: '■', hold: '⬡', attackMove: '⚔', formation: '⬟', retreat: '↶',
  escort: '⚑', engagement: '⚔', priority: '⌖', rejoin: '↻', ability: '✦', panel: '▤',
  upgradeStructure: '⌂', upgradeKeep: '♜', troop: '♟', support: '✚', gate: '▥', territoryRegiment: '▦',
};

/** The 4×3 command grid in the bottom bar. Buttons mirror the QWER / ASDF / ZXCV keys. */
export class CommandCardView {
  readonly root = document.createElement('div');
  private buttons = new Map<GridKey, HTMLButtonElement>();
  private slots: CommandSlot[] = [];

  constructor(parent: HTMLElement, private input: Input, private tooltip: Tooltip) {
    this.root.id = 'command-card'; this.root.setAttribute('role', 'toolbar'); this.root.setAttribute('aria-label', 'Command card');
    for (const key of GRID_KEYS) {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.grid = key;
      b.innerHTML = `<kbd>${key.toUpperCase()}</kbd><span class="icon" aria-hidden="true"></span><span class="label"></span><small class="cost"></small>`;
      b.addEventListener('click', e => { const slot = this.slot(key); if (slot && !slot.reason) { input.run(slot.command, e.shiftKey); this.update(); } });
      b.addEventListener('contextmenu', e => {
        // Right-click a troop button removes one from the wave, matching Shift+key.
        e.preventDefault(); const slot = this.slot(key);
        if (slot?.command.type === 'troop') { input.run(slot.command, true); this.update(); }
      });
      b.addEventListener('pointerenter', () => { const slot = this.slot(key); if (slot) tooltip.show(b, slotTooltip(slot)); });
      b.addEventListener('pointerleave', () => tooltip.hide(b));
      this.buttons.set(key, b); this.root.append(b);
    }
    parent.append(this.root);
    this.update();
  }

  private slot(key: GridKey) { return this.slots.find(s => s.key === key); }

  update() {
    this.slots = this.input.card();
    for (const key of GRID_KEYS) {
      const b = this.buttons.get(key)!, slot = this.slot(key);
      const label = slot?.label ?? '', iconText = slot ? COMMAND_GLYPHS[slot.command.type] : '';
      const manaCost = slot?.command.type === 'ability' ? slot.detail?.match(/^(\d+) mana$/)?.[1] ?? '' : '';
      const icon = b.querySelector<HTMLElement>('.icon')!, span = b.querySelector<HTMLElement>('.label')!, small = b.querySelector('small')!;
      if (icon.textContent !== iconText) icon.textContent = iconText;
      if (span.textContent !== label) span.textContent = label;
      if (small.textContent !== manaCost) small.textContent = manaCost;
      const aria = slot ? `${slot.label} (${key.toUpperCase()})${slot.reason ? `: ${slot.reason}` : ''}` : '';
      if (b.getAttribute('aria-label') !== aria) b.setAttribute('aria-label', aria);
      // Unavailable commands stay enabled (aria-disabled) so their tooltip can say why.
      b.classList.toggle('empty', !slot); b.disabled = !slot;
      b.classList.toggle('unavailable', !!slot?.reason); b.setAttribute('aria-disabled', String(!!slot?.reason));
      const remaining = slot?.command.type === 'ability' ? slot.reason?.match(/^Ready in (\d+)s$/) : null;
      const duration = slot?.description?.match(/(\d+(?:\.\d+)?)s cooldown\./);
      const cooldownProgress = remaining
        ? Math.min(1, Number(remaining[1]) / Math.max(1, Number(duration?.[1] ?? remaining[1])))
        : 0;
      b.classList.toggle('cooldown', !!remaining);
      if (remaining) b.style.setProperty('--cooldown-progress', String(cooldownProgress));
      else b.style.removeProperty('--cooldown-progress');
      const targeting = (slot?.command.type === 'move' && this.input.targeting === 'move') || (slot?.command.type === 'attackMove' && this.input.targeting === 'attackMove');
      b.classList.toggle('active', !!slot?.active || targeting);
      if (slot) this.tooltip.refresh(b, slotTooltip(slot)); else this.tooltip.hide(b);
    }
  }
}
