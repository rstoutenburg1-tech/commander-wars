import {
  boxDistance, boxOverlapsPolygon, distance, groundOpen, unitFootprint,
  type BuildSite, type GroundBox, type ObstacleRules, type Point, type Unit, type World,
} from '../core';
import { terrainHeightAt, type MapDefinition } from '../maps';
import { isStructureUnit } from '../units';
import type { BuildingDefinition } from './buildings';
import { knownUnits } from './knowledge';

/**
 * The trees of a Kingdom match (ADR 0016): the obstacles the obstacle file calls trees. Whatever is built fells the ones it stands
 * on, and a Lumber Mill stands near others. What is felled is never stored: it follows from the buildings that stand. All of this is server side.
 */

export interface Tree { index: number; x: number; z: number; r: number; polygon: Point[] }
export const isTreeId = (id: string) => id.startsWith('tree') || id.startsWith('fill-tree');

const BUCKET = 16;
interface Forest { trees: Tree[]; buckets: Map<number, Tree[]>; groups?: Point[] }
const forests = new WeakMap<ObstacleRules['entries'], Forest>();
const keyOf = (bx: number, bz: number) => (bx + 4096) * 8192 + (bz + 4096);
function forestOf(w: World): Forest | undefined {
  const entries = w.obstacleRules?.entries;
  if (!entries) return undefined;
  let forest = forests.get(entries);
  if (!forest) {
    forest = { trees: [], buckets: new Map() };
    for (const [index, { tree, polygon }] of entries.entries()) {
      if (!tree) continue;
      const one = { index, x: tree.x, z: tree.z, r: tree.r, polygon }, key = keyOf(Math.floor(tree.x / BUCKET), Math.floor(tree.z / BUCKET)), list = forest.buckets.get(key);
      forest.trees.push(one);
      if (list) list.push(one); else forest.buckets.set(key, [one]);
    }
    forests.set(entries, forest);
  }
  return forest.trees.length ? forest : undefined;
}
/** False without an obstacle file that has trees: then a mill stands near a Woods point instead. */
export const treesKnown = (w: World) => !!forestOf(w);

/** The trees whose middle is within `reach` of the point, on each axis. */
export function treesAround(w: World, at: Point, reach: number): Tree[] {
  const forest = forestOf(w), out: Tree[] = [];
  if (!forest) return out;
  for (let bz = Math.floor((at.z - reach) / BUCKET); bz <= Math.floor((at.z + reach) / BUCKET); bz++) for (let bx = Math.floor((at.x - reach) / BUCKET); bx <= Math.floor((at.x + reach) / BUCKET); bx++) {
    for (const tree of forest.buckets.get(keyOf(bx, bz)) ?? []) if (Math.abs(tree.x - at.x) <= reach && Math.abs(tree.z - at.z) <= reach) out.push(tree);
  }
  return out;
}

const grow = (box: GroundBox, by: number): GroundBox => ({ ...box, halfWidth: box.halfWidth + by, halfDepth: box.halfDepth + by });
/** A building, wall piece, Gate or Tower on this box fells the tree: it touches the box grown by the margin. */
export function fells(w: World, box: GroundBox, tree: Tree) {
  const grown = grow(box, w.balance.kingdom.placement.margin);
  return boxDistance(tree, grown) <= tree.r * 1.03 && boxOverlapsPolygon(grown, tree.polygon);
}

const standing = (units: readonly Unit[]) => units.filter(u => u.hp > 0 && isStructureUnit(u.kind) && unitFootprint(u));
const boxOfUnit = (u: Unit): GroundBox => { const f = unitFootprint(u)!; return { x: u.x, z: u.z, halfWidth: f.halfWidth, halfDepth: f.halfDepth, yaw: f.yaw ?? 0 }; };
const diagonal = (box: GroundBox) => Math.hypot(box.halfWidth, box.halfDepth);
/** Changes whenever a building is placed, cut back or gone. */
export const fellingSignature = (w: World) => standing(w.units).map(u => `${u.id}:${unitFootprint(u)!.halfWidth}`).join(',');
const felledBy = (w: World, box: GroundBox) => treesAround(w, box, diagonal(box) + w.balance.kingdom.placement.margin + 2).filter(tree => fells(w, box, tree));
/**
 * The entries (of `obstacleRules`) of the trees felled by the buildings standing among `units`: all there are, or those a seat knows of.
 * `near`: only trees within `reach` of a point are asked about, so buildings far from it are passed over.
 */
export function felledTrees(w: World, units: readonly Unit[] = w.units, near?: { at: Point; reach: number }): Set<number> {
  const out = new Set<number>();
  if (!treesKnown(w)) return out;
  for (const building of standing(units)) {
    const box = boxOfUnit(building);
    if (near && distance(box, near.at) > near.reach + diagonal(box) + 4) continue;
    for (const tree of felledBy(w, box)) out.add(tree.index);
  }
  return out;
}

/**
 * The trees that go when `seat` builds on these boxes, for each box in turn, a tree once: those that no building the seat knows of has
 * felled already. The preview shows them, and the builder clears them before he builds.
 */
export function treesToFell(w: World, seat: number, boxes: readonly GroundBox[]): Tree[][] {
  if (!treesKnown(w) || !boxes.length) return boxes.map(() => []);
  const found = boxes.map(box => felledBy(w, box));
  if (!found.some(list => list.length)) return found;
  const reach = Math.max(...boxes.map(box => distance(box, boxes[0]) + diagonal(box))) + 4, gone = felledTrees(w, knownUnits(w, seat), { at: boxes[0], reach });
  return found.map(list => list.filter(tree => !gone.has(tree.index) && !!gone.add(tree.index)));
}
/** A building site's work, and with trees on its ground the seconds of it that go into clearing them first. */
export function siteWork(w: World, work: number, trees: readonly Tree[]): { need: number; clearing?: number } {
  const clearing = trees.length * w.balance.kingdom.placement.treeSeconds;
  return clearing ? { need: work + clearing, clearing } : { need: work };
}
/** The share of a building site that is not built yet, which is paid back; clearing the ground costs nothing. */
export const shareLeft = ({ done, need, clearing = 0 }: BuildSite) => Math.max(0, 1 - Math.max(0, done - clearing) / (need - clearing));

/**
 * The trees that count for a mill of `seat` on this box, nearest first: within reach of it, and felled neither by it nor by a standing
 * building the seat knows of. One it has never seen does not show by the trees that are gone (fog of war).
 */
export function countingTrees(w: World, seat: number, box: GroundBox): { x: number; z: number }[] {
  const reach = w.balance.kingdom.placement.treesReach, far = reach + diagonal(box), felled = felledTrees(w, knownUnits(w, seat), { at: box, reach: far * 1.5 });
  return treesAround(w, box, far)
    .map(tree => ({ tree, gap: boxDistance(tree, box) }))
    .filter(({ tree, gap }) => gap <= reach && !felled.has(tree.index) && !fells(w, box, tree))
    .sort((a, b) => a.gap - b.gap || a.tree.index - b.tree.index)
    .map(({ tree }) => ({ x: tree.x, z: tree.z }));
}

/** The Map with no tree in its blocked ground: what is built, which fells what it stands on, is tested against it. */
interface Bare { map: MapDefinition; blocked: Int8Array; heights: Float32Array; size: number }
const bare = new WeakMap<object, Bare>();
function bareOf(w: World): Bare {
  const rules = w.obstacleRules!;
  // `tiers` is replaced whenever a Tier gate may have changed.
  let found = bare.get(rules.tiers);
  if (!found) {
    const size = Math.ceil(w.map.size.half) * 2 + 1;
    const obstacles = [...rules.base, ...rules.entries.filter(e => !e.tree && (e.minTier === undefined || e.territory === undefined || (rules.tiers[w.map.territories.findIndex(t => t.site === e.territory)] ?? 1) >= e.minTier)).map(e => e.polygon)];
    found = { map: { ...w.map, obstacles }, blocked: new Int8Array(size * size), heights: new Float32Array(size * size).fill(NaN), size };
    bare.set(rules.tiers, found);
  }
  return found;
}
/** The Map without its trees; the Map itself when there are none. */
export const bareMap = (w: World): MapDefinition => treesKnown(w) ? bareOf(w).map : w.map;

/**
 * A quick look, on a 1 m raster, at the ground of a building that must not be blocked (the box grown by the margin) or uneven (the box).
 * False only when it surely does not fit; the placement tests have the last word.
 */
export function groundMayFit(w: World, box: GroundBox): boolean {
  const rules = w.balance.kingdom.placement, ground = bareOf(w), half = Math.ceil(w.map.size.half);
  const grown = grow(box, rules.margin), sin = Math.sin(grown.yaw), cos = Math.cos(grown.yaw);
  const reach = Math.ceil(Math.hypot(grown.halfWidth, grown.halfDepth));
  let low = Infinity, high = -Infinity;
  for (let z = Math.max(-half, Math.ceil(box.z - reach)); z <= Math.min(half, box.z + reach); z++) for (let x = Math.max(-half, Math.ceil(box.x - reach)); x <= Math.min(half, box.x + reach); x++) {
    const dx = x - box.x, dz = z - box.z, across = Math.abs(dx * cos - dz * sin), along = Math.abs(dx * sin + dz * cos);
    if (across > grown.halfWidth || along > grown.halfDepth) continue;
    const i = (z + half) * ground.size + x + half;
    if (!ground.blocked[i]) ground.blocked[i] = groundOpen({ x, z }, ground.map) ? 1 : 2;
    if (ground.blocked[i] === 2) return false;
    if (!w.map.terrain?.heights || across > box.halfWidth || along > box.halfDepth) continue;
    let height = ground.heights[i];
    if (Number.isNaN(height)) height = ground.heights[i] = terrainHeightAt(w.map, x, z);
    low = Math.min(low, height); high = Math.max(high, height);
    if (high - low > rules.unevenLimit + 0.1) return false;
  }
  return true;
}

/** The middles of the groups of trees enough to feed a mill, on a coarse grid; worked out once for a match. */
export function treeGroups(w: World): Point[] {
  const forest = forestOf(w);
  if (!forest) return [];
  if (!forest.groups) {
    const cells = new Map<number, { x: number; z: number; n: number }>();
    for (const tree of forest.trees) {
      const key = keyOf(Math.floor(tree.x / 12), Math.floor(tree.z / 12)), cell = cells.get(key) ?? { x: 0, z: 0, n: 0 };
      cell.x += tree.x; cell.z += tree.z; cell.n++;
      cells.set(key, cell);
    }
    forest.groups = [...cells.values()].filter(c => c.n >= w.balance.kingdom.placement.treesNeeded).map(c => ({ x: c.x / c.n, z: c.z / c.n }));
  }
  return forest.groups;
}

/** A mill (`woods`) is near enough to trees; with no trees known, or on a coded Map, near enough to a Woods point will do. */
export function nearTrees(w: World, seat: number, definition: BuildingDefinition, box: GroundBox): boolean {
  if (!definition.woods) return true;
  const rules = w.balance.kingdom.placement;
  const known = treesKnown(w);
  if (known && countingTrees(w, seat, box).length >= rules.treesNeeded) return true;
  // On a coded Map the trees stand off the played ground, out of a mill's reach nearly everywhere: its Woods points count as well.
  return (!known || w.map.source !== 'authored') && w.kingdom!.woods.some(place => boxDistance(place, box) <= rules.woodsReach);
}
