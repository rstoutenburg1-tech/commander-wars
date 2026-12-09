import { GRID_KEYS, type CommandSlot } from '../game/command-card';
import type { Input } from '../view/input';

/** The 4×3 command grid overlaid on the battlefield. Buttons mirror the QWER / ASDF / ZXCV keys. */
export class CommandCardView {
  readonly root = document.createElement('div');
  private buttons = new Map<string, HTMLButtonElement>();
  private slots: CommandSlot[] = [];

  constructor(parent: HTMLElement, private input: Input) {
    this.root.id = 'command-card'; this.root.setAttribute('role', 'toolbar'); this.root.setAttribute('aria-label', 'Command card');
    for (const key of GRID_KEYS) {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.grid = key;
      b.innerHTML = `<kbd>${key.toUpperCase()}</kbd><span class="label"></span><small></small>`;
      b.addEventListener('click', e => { const slot = this.slots.find(s => s.key === key); if (slot && !slot.reason) { input.run(slot.command, e.shiftKey); this.update(); } });
      b.addEventListener('contextmenu', e => {
        // Right-click a troop button removes one from the wave, matching Shift+key.
        e.preventDefault(); const slot = this.slots.find(s => s.key === key);
        if (slot?.command.type === 'troop') { input.run(slot.command, true); this.update(); }
      });
      this.buttons.set(key, b); this.root.append(b);
    }
    parent.append(this.root);
    this.update();
  }

  update() {
    this.slots = this.input.card();
    for (const key of GRID_KEYS) {
      const b = this.buttons.get(key)!, slot = this.slots.find(s => s.key === key);
      const label = slot?.label ?? '', detail = slot?.detail ?? '';
      const title = slot ? `${slot.label} (${key.toUpperCase()})${slot.detail ? ` · ${slot.detail}` : ''}${slot.reason ? ` — ${slot.reason}` : ''}${slot.command.type === 'troop' ? ' · Shift or right-click removes one' : ''}` : '';
      const span = b.querySelector<HTMLElement>('.label')!, small = b.querySelector('small')!;
      if (span.textContent !== label) span.textContent = label;
      if (small.textContent !== detail) small.textContent = detail;
      if (b.title !== title) b.title = title;
      b.classList.toggle('empty', !slot); b.disabled = !slot || !!slot.reason;
      const targeting = (slot?.command.type === 'move' && this.input.targeting === 'move') || (slot?.command.type === 'attackMove' && this.input.targeting === 'attackMove');
      b.classList.toggle('active', !!slot?.active || targeting);
    }
    this.root.hidden = !this.slots.length;
  }
}
