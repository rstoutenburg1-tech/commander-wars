export const escapeHtml = (value: unknown) => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * One floating tooltip for the whole HUD. Elements with a `data-tip` attribute get a
 * plain-text tooltip automatically; richer ones (the command card) call `show` directly.
 */
export class Tooltip {
  readonly root = document.createElement('div');
  private anchor?: Element;

  constructor(parent: HTMLElement) {
    this.root.id = 'tooltip'; this.root.setAttribute('role', 'tooltip'); this.root.hidden = true;
    parent.append(this.root);
    parent.addEventListener('pointerover', e => {
      const el = (e.target as Element).closest<HTMLElement>('[data-tip]');
      if (el && el !== this.anchor) this.show(el, `<p>${escapeHtml(el.dataset.tip)}</p>`);
    });
    parent.addEventListener('pointerout', e => {
      const el = (e.target as Element).closest('[data-tip]');
      if (el && el === this.anchor && !el.contains(e.relatedTarget as Node)) this.hide();
    });
    // A click usually changes what the anchor means (or removes it), so re-read on the next hover.
    parent.addEventListener('pointerdown', () => { if (this.anchor?.hasAttribute('data-tip')) this.hide(); });
  }

  /** Show `html` next to `anchor`, preferring above it and staying inside the window. */
  show(anchor: Element, html: string) {
    this.anchor = anchor;
    if (this.root.innerHTML !== html) this.root.innerHTML = html;
    this.root.hidden = false;
    const a = anchor.getBoundingClientRect(), t = this.root.getBoundingClientRect(), margin = 8;
    const above = a.top - t.height - margin;
    const top = above >= margin ? above : Math.min(a.bottom + margin, innerHeight - t.height - margin);
    const left = Math.max(margin, Math.min(a.left + a.width / 2 - t.width / 2, innerWidth - t.width - margin));
    this.root.style.left = `${Math.round(left)}px`; this.root.style.top = `${Math.round(top)}px`;
  }
  /** Re-render if `anchor` is the element currently described. */
  refresh(anchor: Element, html: string) { if (this.anchor === anchor && !this.root.hidden) this.show(anchor, html); }
  hide(anchor?: Element) {
    if (anchor && anchor !== this.anchor) return;
    this.anchor = undefined; this.root.hidden = true;
  }
}
