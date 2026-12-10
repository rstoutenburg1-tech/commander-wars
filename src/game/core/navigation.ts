import type { MapDefinition } from '../maps';
import { clamp, distance, moveToward } from './math';
import type { Point } from './types';

export function projectSegment(p: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return { x: a.x + dx * t, z: a.z + dz * t };
}
function insidePolygon(p: Point, polygon: Point[]) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}
export function walkable(p: Point, map: MapDefinition) {
  const onArena = Math.abs(p.x - map.arena.x) <= map.arena.half && Math.abs(p.z - map.arena.z) <= map.arena.half;
  const onBase = map.territories.some(({ base }) => Math.abs(p.x - base.x) <= base.half && Math.abs(p.z - base.z) <= base.half);
  const onLane = map.lanes.some(lane => distance(p, projectSegment(p, lane.from, lane.to)) <= lane.width / 2);
  // Ravines cut through otherwise walkable land; water outside the arena, bases and lanes is already excluded above.
  return (onArena || onBase || onLane) && ![...map.ravines, ...map.obstacles].some(area => insidePolygon(p, area));
}
export function accessible(a: Point, b: Point, map: MapDefinition) {
  const n = Math.max(1, Math.ceil(distance(a, b) / 3));
  for (let i = 0; i <= n; i++) if (!walkable({ x: a.x + (b.x - a.x) * i / n, z: a.z + (b.z - a.z) * i / n }, map)) return false;
  return true;
}
export function projectWalkable(p: Point, map: MapDefinition): Point {
  if (walkable(p, map)) return { x: p.x, z: p.z };
  const candidates = [{ x: clamp(p.x, map.arena.x - map.arena.half + 0.4, map.arena.x + map.arena.half - 0.4), z: clamp(p.z, map.arena.z - map.arena.half + 0.4, map.arena.z + map.arena.half - 0.4) }];
  for (const territory of map.territories) {
    const base = territory.base;
    candidates.push({ x: clamp(p.x, base.x - base.half + 0.4, base.x + base.half - 0.4), z: clamp(p.z, base.z - base.half + 0.4, base.z + base.half - 0.4) });
  }
  for (const lane of map.lanes) {
    const q = projectSegment(p, lane.from, lane.to), d = distance(p, q), t = Math.min(1, (lane.width / 2 - 0.4) / d);
    candidates.push({ x: q.x + (p.x - q.x) * t, z: q.z + (p.z - q.z) * t });
  }
  candidates.sort((a, b) => distance(a, p) - distance(b, p));
  return candidates.filter(candidate => walkable(candidate, map))[0] ?? { x: map.arena.x, z: map.arena.z };
}

// Keep the original nine-waypoint route graph; derive its nodes and edges from each Map.
const graphs = new WeakMap<MapDefinition, { nodes: Point[]; edges: number[][] }>();
export function navigationWaypoints(map: MapDefinition): Point[] {
  return [{ x: map.arena.x, z: map.arena.z }, ...map.lanes.flatMap(lane => lane.waypoints.map(point => ({ ...point })))];
}
function graph(map: MapDefinition) {
  let value = graphs.get(map);
  if (!value) {
    const nodes = navigationWaypoints(map);
    const edges = nodes.map(a => nodes.map(b => accessible(a, b, map) ? distance(a, b) : Infinity));
    value = { nodes, edges }; graphs.set(map, value);
  }
  return value;
}
export function route(a: Point, destination: Point, map: MapDefinition): Point[] {
  const { nodes, edges } = graph(map), b = projectWalkable(destination, map);
  if (accessible(a, b, map)) return [b];
  const costs = nodes.map(n => accessible(a, n, map) ? distance(a, n) : Infinity), previous = nodes.map(() => -1), visited = new Set<number>();
  for (let iter = 0; iter < nodes.length; iter++) {
    let at = -1; for (let i = 0; i < nodes.length; i++) if (!visited.has(i) && (at < 0 || costs[i] < costs[at])) at = i;
    if (at < 0 || !Number.isFinite(costs[at])) break;
    visited.add(at);
    for (let j = 0; j < nodes.length; j++) if (costs[at] + edges[at][j] < costs[j]) { costs[j] = costs[at] + edges[at][j]; previous[j] = at; }
  }
  let end = -1, best = Infinity;
  for (let i = 0; i < nodes.length; i++) if (accessible(nodes[i], b, map) && costs[i] + distance(nodes[i], b) < best) { end = i; best = costs[i] + distance(nodes[i], b); }
  const path = [b]; while (end >= 0) { path.unshift(nodes[end]); end = previous[end]; }
  return path;
}
// Reuse routes until their destination changes materially. Formation slots move every tick.
const routes = new WeakMap<Point, { target: Point; path: Point[]; map: MapDefinition }>();
export function clearRoute(a: Point) { routes.delete(a); }
export function moveOnMap(a: Point, destination: Point, amount: number, map: MapDefinition) {
  if (distance(a, destination) < 0.05) return;
  let cached = routes.get(a);
  if (!cached || cached.map !== map || distance(cached.target, destination) > 1.5) { cached = { target: { ...destination }, path: route(a, destination, map), map }; routes.set(a, cached); }
  while (cached.path.length > 1 && distance(a, cached.path[0]) < 1) cached.path.shift();
  const waypoint = cached.path.length === 1 ? projectWalkable(destination, map) : cached.path[0];
  moveToward(a, waypoint, amount);
  if (!walkable(a, map)) Object.assign(a, projectWalkable(a, map));
}
