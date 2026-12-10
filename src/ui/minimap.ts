import { TEAMS } from '../game/config';
import type { Point, World } from '../game/types';
import type { Battlefield } from '../view/battlefield';
import { hasUnitFlag } from '../game/unit-registry';
import { hasTerritoryPanel } from '../game/structures';
export class Minimap {
  readonly canvas = document.createElement('canvas');
  private c: CanvasRenderingContext2D;
  /** Left-click or drag pans the camera; right-click orders the selection there. */
  constructor(parent: HTMLElement, private w: World, private view: Battlefield, onOrder: (point: Point) => void = () => {}) {
    this.canvas.width = 160; this.canvas.height = 160; this.canvas.id = 'minimap'; this.canvas.setAttribute('aria-label', 'Battlefield minimap: click or drag to pan the camera, right-click to move the selection');
    this.c = this.canvas.getContext('2d')!; parent.append(this.canvas);
    const world = (e: PointerEvent): Point => {
      const rect = this.canvas.getBoundingClientRect();
      const half = this.w.map.size.half;
      return { x: (e.clientX - rect.left) / rect.width * half * 2 - half, z: (e.clientY - rect.top) / rect.height * half * 2 - half };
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
    const definition = this.w.map, half = definition.size.half;
    const map = (n: number) => (n + half) / (half * 2) * 160;
    c.fillStyle = '#82b34c';
    const arena = definition.minimap.arena;
    c.fillRect(map(arena.x), map(arena.z), arena.width / half * 160, arena.height / half * 160);
    for (const rect of definition.minimap.territoryRects) {
      const base = definition.territories.find(entry => entry.site === rect.territory)!.base;
      c.fillStyle = '#82b34c';
      c.fillRect(map(base.x + rect.xOffset), map(base.z + rect.zOffset), rect.width / half * 160, rect.height / half * 160);
    }
    c.strokeStyle = '#d1b676';
    c.lineWidth = definition.minimap.laneWidth;
    c.beginPath();
    for (const lane of definition.minimap.lanes) {
      c.moveTo(lane.from.x, lane.from.z); c.lineTo(lane.to.x, lane.to.z);
    }
    c.stroke();
    const polygon = (points: Point[], color: string) => {
      if (!points.length) return;
      c.fillStyle = color; c.beginPath(); c.moveTo(map(points[0].x), map(points[0].z));
      for (const point of points.slice(1)) c.lineTo(map(point.x), map(point.z));
      c.closePath(); c.fill();
    };
    for (const ravine of definition.ravines) polygon(ravine, '#408fb0');
    for (const obstacle of definition.obstacles) polygon(obstacle, '#778274');
    c.fillStyle = '#bba281'; c.strokeStyle = '#775149'; c.lineWidth = 1.5;
    c.beginPath(); c.arc(map(definition.boss.x), map(definition.boss.z), definition.boss.radius / (half * 2) * 160, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = '#75cebf'; c.strokeStyle = '#327466'; c.lineWidth = 1;
    c.beginPath(); c.arc(map(definition.merchant.x), map(definition.merchant.z), definition.merchant.radius / (half * 2) * 160, 0, Math.PI * 2); c.fill(); c.stroke();
    for (const t of this.w.territories.filter(t => hasTerritoryPanel(this.w, t.site) && t.owner !== null)) { const b = definition.territories.find(entry => entry.site === t.site)!.base, half = definition.minimap.capturedTerritoryHalf; c.strokeStyle = TEAMS[t.owner!].color; c.strokeRect(map(b.x) - half, map(b.z) - half, half * 2, half * 2); }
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
