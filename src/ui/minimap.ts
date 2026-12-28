import { type Point, type World } from '../game/core';
import { drawMinimapTerrain } from '../view/terrain-minimap';
import type { Battlefield } from '../view/cartoon-battlefield';
import { BONE_TRIM, NEUTRAL_STEEL, teamBeast, teamHex } from '../view/team-palette';
import { hasUnitFlag } from '../game/units';
import { hasTerritoryPanel } from '../game/structures';
import { beastEmblemPaths, drawEmblemPolygons } from '../view/heraldry';

// Map.minimap lanes and crest sizes are authored in canvas pixels. World positions use the full span.
const MINIMAP_SIZE = 160;
const MINIMAP_PALETTE = {
  loam: '#6B6150',
  stone: '#8C877D',
  ochre: '#9C8466',
  moss: '#5C6448',
  smoke: '#5A6068',
  ember: '#FF7A1F',
  neutralSteel: NEUTRAL_STEEL,
  gold: '#C9A24A',
  darkOutline: '#2B2F34',
  bone: BONE_TRIM,
} as const;

export function insideMinimapDisc(x: number, y: number, radius: number, inset = 2): { x: number; y: number } {
  const center = MINIMAP_SIZE / 2;
  const dx = x - center, dy = y - center, distance = Math.hypot(dx, dy);
  const maxDistance = Math.max(0, center - radius - inset);
  if (distance <= maxDistance) return { x, y };
  const scale = maxDistance / distance;
  return { x: center + dx * scale, y: center + dy * scale };
}

export class Minimap {
  readonly canvas = document.createElement('canvas');
  private c: CanvasRenderingContext2D;
  /** Left-click or drag pans the camera; right-click orders the selection there. */
  constructor(parent: HTMLElement, private w: World, private view: Battlefield, onOrder: (point: Point) => void = () => {}) {
    this.canvas.width = this.canvas.height = MINIMAP_SIZE; this.canvas.id = 'minimap'; this.canvas.setAttribute('aria-label', 'Battlefield minimap: click or drag to pan the camera, right-click to move the selection');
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
    const c = this.c; c.fillStyle = MINIMAP_PALETTE.moss; c.fillRect(0, 0, MINIMAP_SIZE, MINIMAP_SIZE);
    const definition = this.w.map, half = definition.size.half;
    const pixels = (length: number) => length / (2 * half) * MINIMAP_SIZE;
    const map = (n: number) => pixels(n + half);
    c.fillStyle = MINIMAP_PALETTE.loam;
    const arena = definition.minimap.arena;
    c.fillRect(map(arena.x), map(arena.z), pixels(2 * arena.width), pixels(2 * arena.height));
    for (const rect of definition.minimap.territoryRects) {
      const base = definition.territories.find(entry => entry.site === rect.territory)!.base;
      c.fillStyle = MINIMAP_PALETTE.loam;
      c.fillRect(map(base.x + rect.xOffset), map(base.z + rect.zOffset), pixels(2 * rect.width), pixels(2 * rect.height));
    }
    c.strokeStyle = MINIMAP_PALETTE.ochre;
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
    for (const ravine of definition.ravines) polygon(ravine, MINIMAP_PALETTE.smoke);
    for (const obstacle of definition.obstacles) polygon(obstacle, MINIMAP_PALETTE.stone);
    drawMinimapTerrain(c, definition, MINIMAP_SIZE);
    const crest = (team: number, x: number, y: number, radius: number) => {
      // Pull the crest inward along its bearing so it stays readable at the circular frame edge.
      const center = insideMinimapDisc(x, y, radius);
      c.fillStyle = teamHex(team); c.strokeStyle = MINIMAP_PALETTE.darkOutline; c.lineWidth = 1;
      c.beginPath(); c.arc(center.x, center.y, radius, 0, Math.PI * 2); c.fill(); c.stroke();
      c.fillStyle = MINIMAP_PALETTE.bone;
      const emblemSize = radius * 1.6;
      drawEmblemPolygons(c, [beastEmblemPaths(teamBeast(team)).minimap], center.x - emblemSize / 2, center.y - emblemSize / 2, emblemSize);
    };
    c.fillStyle = MINIMAP_PALETTE.neutralSteel; c.strokeStyle = MINIMAP_PALETTE.ember; c.lineWidth = 1.5;
    c.beginPath(); c.arc(map(definition.boss.x), map(definition.boss.z), pixels(definition.boss.radius), 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = MINIMAP_PALETTE.gold; c.strokeStyle = MINIMAP_PALETTE.darkOutline; c.lineWidth = 1;
    c.beginPath();
    if (definition.merchant.yard) { for (const p of definition.merchant.yard.outline) c.lineTo(map(p.x), map(p.z)); c.closePath(); }
    else c.arc(map(definition.merchant.x), map(definition.merchant.z), pixels(definition.merchant.radius), 0, Math.PI * 2);
    c.fill(); c.stroke();
    for (const t of this.w.territories.filter(t => hasTerritoryPanel(this.w, t.site) && t.owner !== null)) { const b = definition.territories.find(entry => entry.site === t.site)!.base, half = definition.minimap.capturedTerritoryHalf; c.strokeStyle = teamHex(t.owner!); c.strokeRect(map(b.x) - half, map(b.z) - half, half * 2, half * 2); }
    for (const structure of this.w.structures) if (structure.level > 0 && Number.isInteger(structure.team) && structure.team >= 0) crest(structure.team, map(structure.x), map(structure.z), 5);
    for (const u of this.w.units) {
      if (hasUnitFlag(u.kind, 'keep')) { crest(u.team, map(u.x), map(u.z), 8); continue; }
      c.fillStyle = teamHex(u.team);
      const r = hasUnitFlag(u.kind, 'hero') || hasUnitFlag(u.kind, 'boss') ? 3 : hasUnitFlag(u.kind, 'gate') ? 2.5 : 1.5;
      c.fillRect(map(u.x) - r, map(u.z) - r, r * 2, r * 2);
    }
    c.strokeStyle = MINIMAP_PALETTE.bone; c.lineWidth = 1.5;
    const corners = this.view.footprint();
    c.beginPath(); corners.forEach((p, i) => i ? c.lineTo(map(p.x), map(p.z)) : c.moveTo(map(p.x), map(p.z))); c.closePath(); c.stroke();
  }
}
