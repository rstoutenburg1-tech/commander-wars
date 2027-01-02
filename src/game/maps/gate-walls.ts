import type { Point } from '../core';
import type { MapDefinition } from './maps';

/** Thickness of a gate wall, across its line, in metres (the level 3 wall). The wall blocks everything within half of it of its line. */
export const GATE_WALL_THICKNESS = 2;

/** A wall segment as a rectangle: the segment's own ends, widened by half the thickness to either side. Joints between segments are extended by half the thickness so the corner stays closed. */
function strip(a: Point, b: Point, extendA: boolean, extendB: boolean): Point[] | undefined {
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  if (length === 0) return undefined;
  const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length, half = GATE_WALL_THICKNESS / 2;
  const start = { x: a.x - (extendA ? dx * half : 0), z: a.z - (extendA ? dz * half : 0) };
  const end = { x: b.x + (extendB ? dx * half : 0), z: b.z + (extendB ? dz * half : 0) };
  const nx = -dz * half, nz = dx * half;
  return [{ x: start.x + nx, z: start.z + nz }, { x: end.x + nx, z: end.z + nz }, { x: end.x - nx, z: end.z - nz }, { x: start.x - nx, z: start.z - nz }];
}

/** How far a base wall reaches from its line, away from its base: the wall is drawn with its inner face on the line, and is at most this thick. */
export const BASE_WALL_THICKNESS = 3.5;
/** The ground a wall tower covers round its point. */
export const BASE_TOWER_RADIUS = 2.5;
/** The base wall's own inner face is not under it: ground on the line stays open. */
const FACE = 0.001;
const TOWER_SIDES = 16;

/**
 * The ground the base walls and their towers block (#216), where the lines and points of `fortifications` put them. A base
 * wall stands outward of its line; a tower round its point. At a corner that points outward both pieces run on past it, so
 * that it stays closed.
 */
export function baseWallBlockers(map: MapDefinition): Point[][] {
  const out: Point[][] = [], radius = BASE_TOWER_RADIUS / Math.cos(Math.PI / TOWER_SIDES);
  for (const { territory, baseWall, baseTowers } of map.fortifications ?? []) {
    const base = map.territories.find(entry => entry.site === territory)?.base ?? map.arena;
    for (let i = 0; i + 1 < baseWall.length; i++) {
      const a = baseWall[i], b = baseWall[i + 1], length = Math.hypot(b.x - a.x, b.z - a.z);
      if (length === 0) continue;
      const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
      const side = -dz * ((a.x + b.x) / 2 - base.x) + dx * ((a.z + b.z) / 2 - base.z) < 0 ? -1 : 1, nx = -dz * side, nz = dx * side;
      // The corner points outward when the neighbouring piece leaves it towards this piece's inner side.
      const runsOn = (corner: Point, next: Point | undefined) => next && (next.x - corner.x) * nx + (next.z - corner.z) * nz < 0 ? BASE_WALL_THICKNESS : 0;
      const before = runsOn(a, baseWall[i - 1]), after = runsOn(b, baseWall[i + 2]);
      const at = (p: Point, along: number, across: number) => ({ x: p.x + dx * along + nx * across, z: p.z + dz * along + nz * across });
      out.push([at(a, -before, FACE), at(b, after, FACE), at(b, after, BASE_WALL_THICKNESS), at(a, -before, BASE_WALL_THICKNESS)]);
    }
    for (const tower of baseTowers) out.push(Array.from({ length: TOWER_SIDES }, (_, i) => ({ x: tower.x + Math.cos(2 * Math.PI * i / TOWER_SIDES) * radius, z: tower.z + Math.sin(2 * Math.PI * i / TOWER_SIDES) * radius })));
  }
  return out;
}

const cache = new WeakMap<object, { obstacles: readonly Point[][]; count: number; blockers: readonly Point[][] }>();

/**
 * The ground the gate walls block, as polygons derived from the Map's `fortifications.gateWall` lines, so the
 * drawn wall and the blocked ground cannot drift apart. One thin rectangle per line segment, GATE_WALL_THICKNESS wide.
 */
export function gateWallStrips(map: MapDefinition): Point[][] {
  const strips: Point[][] = [];
  for (const fortification of map.fortifications ?? []) for (const line of fortification.gateWall) {
    for (let i = 0; i + 1 < line.length; i++) {
      const shape = strip(line[i], line[i + 1], i > 0, i + 2 < line.length);
      if (shape) strips.push(shape);
    }
  }
  return strips;
}

/** Everything that blocks ground as a polygon: the Map's obstacles, the gate wall strips and the base walls with their towers. Cached per Map. */
export function mapBlockers(map: MapDefinition): readonly Point[][] {
  if (!map.fortifications?.length) return map.obstacles;
  const cached = cache.get(map.fortifications);
  if (cached && cached.obstacles === map.obstacles && cached.count === map.obstacles.length) return cached.blockers;
  const blockers = [...map.obstacles, ...gateWallStrips(map), ...baseWallBlockers(map)];
  cache.set(map.fortifications, { obstacles: map.obstacles, count: map.obstacles.length, blockers });
  return blockers;
}

/**
 * Half the width of a Gate's opening: the distance from the Gate's centre to the inner end of the nearer gate wall,
 * along the gate line. Undefined when the Map has no gate walls for the Territory (the whole lane is then the gate line).
 */
export function gateOpeningHalf(map: MapDefinition, territory: number): number | undefined {
  const gate = map.gates.find(entry => entry.territory === territory), walls = map.fortifications?.find(entry => entry.territory === territory)?.gateWall;
  if (!gate || !walls?.length || walls.some(line => line.length < 2)) return undefined;
  return Math.min(...walls.map(line => Math.hypot(line[0].x - gate.x, line[0].z - gate.z)));
}

/** Half the width of a Gate's body across the lane, in metres: the Gate unit's radius (balance stats.gate.radius). The walls start at its ends. */
export const GATE_BODY_HALF_WIDTH = 5;
/**
 * The narrowest opening a Gate may have, in metres. Everything that walks through is a single soldier (the widest
 * is the hero, radius 1, so 2 m), and a regiment is not a rigid block: its soldiers each steer to a spot and
 * file through a narrow place one after another, as they already do over the 8 m bridges. So the opening must be at
 * least as wide as a bridge.
 */
export const MIN_GATE_OPENING = 8;
