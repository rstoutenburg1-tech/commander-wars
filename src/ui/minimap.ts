import { MAP, TEAMS } from '../game/config';
import type { Point, World } from '../game/types';
import type { Battlefield } from '../view/battlefield';
import { hasUnitFlag } from '../game/unit-registry';
export class Minimap {
  readonly canvas = document.createElement('canvas');
  private c: CanvasRenderingContext2D;
  /** Left-click or drag pans the camera; right-click orders the selection there. */
  constructor(parent: HTMLElement, private w: World, private view: Battlefield, onOrder: (point: Point) => void = () => {}) {
    this.canvas.width = 160; this.canvas.height = 160; this.canvas.id = 'minimap'; this.canvas.setAttribute('aria-label', 'Battlefield minimap: click or drag to pan the camera, right-click to move the selection');
    this.c = this.canvas.getContext('2d')!; parent.append(this.canvas);
    const world = (e: PointerEvent): Point => {
      const rect = this.canvas.getBoundingClientRect();
      return { x: (e.clientX - rect.left) / rect.width * MAP.half * 2 - MAP.half, z: (e.clientY - rect.top) / rect.height * MAP.half * 2 - MAP.half };
    };
    let dragging = false;
    this.canvas.addEventListener('contextmenu', e => e.preventDefault());
    this.canvas.addEventListener('pointerdown', e => {
      if (e.button === 2) { onOrder(world(e)); return; }
      if (e.button !== 0) return;
      dragging = true; this.canvas.setPointerCapture(e.pointerId); view.center(world(e));
    });
    this.canvas.addEventListener('pointermove', e => { if (dragging) view.center(world(e)); });
    const stop = () => { dragging = false; };
    this.canvas.addEventListener('pointerup', stop); this.canvas.addEventListener('pointercancel', stop); this.canvas.addEventListener('lostpointercapture', stop);
  }
  update() {
    const c = this.c; c.fillStyle = '#408fb0'; c.fillRect(0, 0, 160, 160);
    const map = (n: number) => (n + MAP.half) / (MAP.half * 2) * 160;
    c.fillStyle = '#82b34c';
    c.fillRect(map(-MAP.arenaHalf), map(-MAP.arenaHalf), MAP.arenaHalf / MAP.half * 160, MAP.arenaHalf / MAP.half * 160);
    for (const b of MAP.bases) c.fillRect(map(b.x - MAP.baseHalf), map(b.z - MAP.baseHalf), MAP.baseHalf / MAP.half * 160, MAP.baseHalf / MAP.half * 160);
    c.strokeStyle = '#d1b676'; c.lineWidth = 7;
    c.beginPath(); c.moveTo(20, 20); c.lineTo(140, 140); c.moveTo(140, 20); c.lineTo(20, 140); c.stroke();
    c.fillStyle = '#bba281'; c.strokeStyle = '#775149'; c.lineWidth = 1.5;
    c.beginPath(); c.arc(map(MAP.boss.x), map(MAP.boss.z), MAP.boss.radius / (MAP.half * 2) * 160, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = '#75cebf'; c.strokeStyle = '#327466'; c.lineWidth = 1;
    c.beginPath(); c.arc(map(MAP.merchant.x), map(MAP.merchant.z), MAP.merchant.radius / (MAP.half * 2) * 160, 0, Math.PI * 2); c.fill(); c.stroke();
    for (const t of this.w.territories.filter(t => t.captured && t.owner !== null)) { const b = MAP.bases[t.site]; c.strokeStyle = TEAMS[t.owner!].color; c.strokeRect(map(b.x) - 15, map(b.z) - 15, 30, 30); }
    for (const u of this.w.units) {
      c.fillStyle = TEAMS[u.team]?.color ?? '#e5a155';
      const r = hasUnitFlag(u.kind, 'keep') ? 4 : hasUnitFlag(u.kind, 'hero') || hasUnitFlag(u.kind, 'boss') ? 3 : hasUnitFlag(u.kind, 'gate') ? 2.5 : 1.5;
      c.fillRect(map(u.x) - r, map(u.z) - r, r * 2, r * 2);
    }
    c.strokeStyle = '#fff6d0'; c.lineWidth = 1.5;
    const corners = this.view.footprint();
    c.beginPath(); corners.forEach((p, i) => i ? c.lineTo(map(p.x), map(p.z)) : c.moveTo(map(p.x), map(p.z))); c.closePath(); c.stroke();
  }
}
