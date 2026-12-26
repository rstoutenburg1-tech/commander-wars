import {
  boxCells, boxCorners, boxDistance, boxOnBlockedGround, boxOverlapsPolygon, distance, home, route, unitFootprint, walkGrid,
  type GroundBox, type Point, type Unit, type World,
} from '../../core';
import { isStructureUnit, unitDefinition } from '../../units';
import { buildRefusal, groundRefusal } from '../build';
import { buildingDefinition, type BuildingDefinition } from '../buildings';
import { withKnownUnits } from '../knowledge';
import { isDefence } from '../defences';
import type { KingdomDeposit, KingdomPlace } from '../layout';
import { pictureOf } from '../sight';
import { millGroundMayFit, nearTrees, treeGroups, treesKnown } from '../trees';
import type { Think } from './act';

/**
 * Where the computer player puts its buildings. Candidates come in a fixed order from the seat and the World only, a few are tried
 * with `buildRefusal` at each think, and the search goes on at the next where it stopped.
 */

export interface Site { point: Point; yaw: number }
/** `searching`: go on at the next think. `none`: every candidate was refused. */
export type Found = Site | 'searching' | 'none';

/** Candidates looked at in one think, at most, and how many of them may ask for the exact ground test, which is not cheap. */
const PREFILTERED = 90;
export const GROUND_TESTS = 6;
/** The walk grid keeps this far from what blocks: a shut cell that deep inside a box means blocked ground in it. */
const GRID_ROOM = 2;
const QUARTER = Math.PI / 2;
/** The side of the Keep each building likes, in degrees from the way to the Map's middle. */
const SIDE: Record<string, number> = { barracks: 45, archeryrange: -45, gunsmith: 95, stables: -95, siegeworkshop: 135, workshop: -135, market: 70, farm: 180 };

export const forwardOf = (w: World, from: Point): number => Math.atan2(w.map.arena.z - from.z, w.map.arena.x - from.x);
const polar = (from: Point, angle: number, d: number): Point => ({ x: from.x + Math.cos(angle) * d, z: from.z + Math.sin(angle) * d });
/** The front of a building at `at` turned toward `to`, to the nearest quarter. */
const facing = (at: Point, to: Point) => Math.round(Math.atan2(to.x - at.x, to.z - at.z) / QUARTER) * QUARTER;
const footprintAt = (w: World, kind: string, at: Point, yaw: number): GroundBox => {
  const { halfWidth, halfDepth } = unitDefinition(kind).footprint!;
  return { x: at.x, z: at.z, halfWidth, halfDepth, yaw };
};
const boxOfUnit = (u: Unit): GroundBox => { const f = unitFootprint(u)!; return { x: u.x, z: u.z, halfWidth: f.halfWidth, halfDepth: f.halfDepth, yaw: f.yaw ?? 0 }; };
/** Ground kept for buildings that do not stand: all but that of `id`. */
const keptFor = (t: Think, id: string): GroundBox[] => Object.entries(t.state.reserved).flatMap(([other, site]) => {
  const kind = buildingDefinition(other)!.kind;
  return other === id || site === 'none' || t.own.some(u => u.kind === kind) ? [] : [footprintAt(t.w, kind, site.point, site.yaw)];
});
const startOf = (w: World, seat: number) => w.kingdom!.starts.find(s => s.site === w.map.territories[seat].site)!;

/** Works out one lane a think from the town to a Deposit, the Woods, the Map's middle or the retreat point; true once all are known. */
export function stepLanes(t: Think, anchor: Point): boolean {
  const { w, state, p } = t;
  if (!state.anchor || distance(state.anchor, anchor) > 15) { state.anchor = { x: anchor.x, z: anchor.z }; state.lanes = []; state.reserved = {}; }
  const nearest = <T extends KingdomPlace>(places: readonly T[]) => [...places].sort((a, b) => distance(a, anchor) - distance(b, anchor))[0];
  const at = home(w, p.id), targets: [string, Point | undefined][] = [
    ['gold', nearest(w.kingdom!.deposits.filter(d => d.resource === 'gold'))], ['ore', nearest(w.kingdom!.deposits.filter(d => d.resource === 'ore'))],
    ['woods', nearest(w.kingdom!.woods)], ['centre', w.map.arena], ['retreat', at.retreat],
  ];
  const next = targets[state.lanes.length];
  if (!next) return true;
  // From the Keep's place itself: Carts take the nearest side of the Keep, so their ways run as if from its middle.
  const [id, target] = next, from = { x: anchor.x, z: anchor.z };
  const points = target ? [from, ...route(from, { x: target.x, z: target.z }, w.map, w.structures, w.units).map(q => ({ x: q.x, z: q.z }))] : [from];
  state.lanes.push({ id, points });
  return state.lanes.length >= targets.length;
}

/** Whether the ground of the box is free: most of what is not is told by the walk grid, the rest by the exact test, a few times a think. */
function groundFree(t: Think, box: GroundBox): boolean | 'later' {
  const { w } = t, grid = walkGrid(w.map, w.structures, w.units), halfWidth = box.halfWidth - GRID_ROOM, halfDepth = box.halfDepth - GRID_ROOM;
  let shut = false;
  if (halfWidth > 0 && halfDepth > 0) boxCells(grid, { ...box, halfWidth, halfDepth }, index => { shut ||= !grid.ground[index]; });
  if (shut) return false;
  t.ground ??= GROUND_TESTS;
  if (t.ground-- <= 0) return 'later';
  return !boxOnBlockedGround(box, w.map);
}

/** The ground kept in the town, for whoever else wants to build there. */
export const keptGround = (t: Think): GroundBox[] => keptFor(t, '');

/** Lists of candidates worked out once: they depend on the Map and the place they are taken from only. */
const lists = new WeakMap<World, Map<string, unknown>>();
function listed<T>(w: World, key: string, make: () => T): T {
  let known = lists.get(w);
  if (!known) lists.set(w, known = new Map());
  let list = known.get(key) as T | undefined;
  if (list === undefined) known.set(key, list = make());
  return list;
}

/** True when the box comes within `clear` of a lane. */
function onLane(t: Think, box: GroundBox, clear: number, reach: number): boolean {
  const room = reach + Math.max(box.halfWidth, box.halfDepth) + clear;
  for (const lane of t.state.lanes) for (let i = 1; i < lane.points.length; i++) {
    const a = lane.points[i - 1], b = lane.points[i], length = distance(a, b), steps = Math.max(1, Math.ceil(length / 2));
    for (let s = 0; s <= steps; s++) {
      const q = { x: a.x + (b.x - a.x) * s / steps, z: a.z + (b.z - a.z) * s / steps };
      if (distance(q, box) <= room && boxDistance(q, box) < clear) return true;
    }
  }
  return false;
}

/** The cheap tests of a town site: inside the town, clear of its open places, lanes, gates and other buildings. */
function townFits(t: Think, box: GroundBox, anchor: Point, tight: boolean, kept: readonly GroundBox[]): boolean | 'later' {
  const { w, state, p } = t, rules = w.balance.kingdom.ai.town, reach = tight ? rules.farReach : rules.reach;
  if (boxCorners(box).some(c => distance(c, anchor) > reach || Math.abs(c.x) > w.map.size.half - 1 || Math.abs(c.z) > w.map.size.half - 1)) return false;
  const at = home(w, p.id);
  if (boxDistance(at.rally, box) < (tight ? rules.muster / 2 : rules.muster) || boxDistance(at.heroSpawn, box) < 3 || boxDistance(at.retreat, box) < 3) return false;
  // Inside the ring while there is room in it (then outside), never on its line or before a Gate. A town with no room left takes
  // the ground of a ring that is not begun: the ring is then planned again round it.
  if (state.ring && (state.ring.begun || !tight)) {
    const away = boxCorners(box).map(c => distance(c, state.ring!.center));
    if (Math.max(...away) > state.ring.radius * 0.965 - 2 && (!tight || boxDistance(state.ring.center, box) < state.ring.radius + 3)) return false;
    if (state.ring.gates.some(g => boxDistance(g, box) < 8)) return false;
  }
  const grown = { ...box, halfWidth: box.halfWidth + rules.gap, halfDepth: box.halfDepth + rules.gap };
  if (kept.some(other => distance(other, box) < 45 && boxOverlapsPolygon(grown, boxCorners(other)))) return false;
  for (const u of w.units) {
    if (u.hp <= 0 || !isStructureUnit(u.kind) || !unitFootprint(u) || distance(u, box) > 45) continue;
    if (boxOverlapsPolygon(grown, boxCorners(boxOfUnit(u)))) return false;
  }
  return !onLane(t, box, tight ? rules.lane / 4 : rules.lane / 2, reach) && groundFree(t, box);
}

/**
 * Tries the candidates from where the search stands; `make` gives a candidate's site, nothing when the cheap tests drop it, or
 * `later` when this think has tested enough.
 */
function search(t: Think, key: string, building: string, count: number, make: (i: number) => Site | undefined | 'later',
  refused: (site: Site) => unknown = site => buildRefusal(t.w, t.p.id, building, site.point, site.yaw)): Found {
  const { w, state } = t;
  const kept = state.found[key];
  delete state.found[key];
  if (kept) return kept;
  // The costly check is shared by every search of one think.
  t.checks ??= w.balance.kingdom.ai.sitesPerThink;
  let i = state.cursor[key] ?? 0;
  for (let looked = 0; i < count && looked < PREFILTERED && t.checks > 0; i++, looked++) {
    const site = make(i);
    if (site === 'later') break;
    if (!site || state.bad.some(b => distance(b, site.point) < 4 && Math.abs(b.yaw - site.yaw) < 0.1)) continue;
    t.checks--;
    if (!refused(site)) { delete state.cursor[key]; state.found[key] = site; return 'searching'; }
  }
  if (i < count) { state.cursor[key] = i; return 'searching'; }
  delete state.cursor[key];
  state.exhausted[key] = (state.exhausted[key] ?? 0) + 1;
  // A spot where a Cart was shut in is better than none: the next pass may take it again, with new Carts.
  state.bad.length = 0;
  return 'none';
}

/** Every place of a fine grid round the Keep, nearest first, square to the Map: for a town that has no room on the rings. */
function townGrid(anchor: Point, reach: number, square: boolean): Site[] {
  const sites: Site[] = [];
  for (let x = -reach; x <= reach; x += 4) for (let z = -reach; z <= reach; z += 4) {
    const point = { x: anchor.x + x, z: anchor.z + z };
    if (Math.hypot(x, z) <= reach) for (const yaw of square ? [0] : [0, QUARTER]) sites.push({ point, yaw });
  }
  return sites.sort((a, b) => distance(a.point, anchor) - distance(b.point, anchor));
}

const gridOf = (t: Think, building: BuildingDefinition, anchor: Point, reach: number): Site[] => {
  const { halfWidth, halfDepth } = unitDefinition(building.kind).footprint!, square = halfWidth === halfDepth;
  return listed(t.w, `town ${anchor.x} ${anchor.z} ${reach} ${square}`, () => townGrid(anchor, reach, square));
};

/** Rings of places round the Keep, those on the side the building likes first. */
function townRings(t: Think, id: string, anchor: Point, tight: boolean): Site[] {
  const rules = t.w.balance.kingdom.ai.town, side = (SIDE[id] ?? 110) * Math.PI / 180, forward = forwardOf(t.w, anchor);
  const distances = id === 'farm' ? [34, 30, 38, 26, 42, 22, 46, 50, 62, 68, 74] : [28, 32, 24, 36, 40, 44, 22, 48, 66, 72, 78];
  const candidates: { angle: number; d: number; score: number }[] = [];
  for (const d of distances) {
    if (d > (tight ? rules.farReach : rules.far) || d < rules.near) continue;
    for (let k = 0; k < 24; k++) {
      const off = k / 24 * Math.PI * 2 - Math.PI, turn = Math.abs(Math.atan2(Math.sin(off - side), Math.cos(off - side)));
      candidates.push({ angle: forward + off, d, score: turn * 30 + Math.abs(d - 30) });
    }
  }
  candidates.sort((a, b) => a.score - b.score || a.d - b.d || a.angle - b.angle);
  return candidates.map(({ angle, d }) => { const point = polar(anchor, angle, d); return { point, yaw: facing(point, anchor) }; });
}
const ringsOf = (t: Think, id: string, anchor: Point, tight: boolean) => listed(t.w, `rings ${id} ${anchor.x} ${anchor.z} ${tight}`, () => townRings(t, id, anchor, tight));

/**
 * Keeps ground inside the ring for the buildings that come late (Balance `town.reserve`, in that order), before Farms and Markets have
 * taken it: looks for one of them at a think. True once the first of them, which matters most, has its place or there is none.
 */
export function planTown(t: Think, anchor: Point): boolean {
  const { w, p, state } = t, { reserve, reach } = w.balance.kingdom.ai.town, ids: readonly string[] = reserve;
  // Ground something was built on after all, as a mill by the trees, is given up for another place.
  const room = w.balance.kingdom.placement.lane, standing = t.own.filter(u => isStructureUnit(u.kind) && !isDefence(u) && unitFootprint(u)).map(boxOfUnit);
  for (const id in state.reserved) {
    const site = state.reserved[id], kind = buildingDefinition(id)!.kind;
    if (site === 'none' || t.own.some(u => u.kind === kind)) continue;
    const box = footprintAt(w, kind, site.point, site.yaw), wide = { ...box, halfWidth: box.halfWidth + room, halfDepth: box.halfDepth + room };
    if (standing.some(other => distance(other, box) < 45 && boxOverlapsPolygon(wide, boxCorners(other)))) delete state.reserved[id];
  }
  const next = ids.map(buildingDefinition).find(building => building && !state.reserved[building.id] && !t.own.some(u => u.kind === building.kind));
  if (next) {
    // The side it likes first, then wherever it fits.
    const rings = [...ringsOf(t, next.id, anchor, false), ...gridOf(t, next, anchor, reach)], key = `plan ${next.id}`, kept = keptFor(t, next.id);
    const found = search(t, key, next.id, rings.length, i => {
      const free = townFits(t, footprintAt(w, next.kind, rings[i].point, rings[i].yaw), anchor, false, kept);
      return free === 'later' ? free : free ? rings[i] : undefined;
    }, site => groundRefusal(w, p.id, next, footprintAt(w, next.kind, site.point, site.yaw)));
    if (found !== 'searching') state.reserved[next.id] = found;
  }
  return !ids.length || !!state.reserved[ids[0]] || t.own.some(u => u.kind === buildingDefinition(ids[0])?.kind);
}

/** A site in the town: the one kept for it, if any. Once every candidate has been refused, the next search takes narrower lanes, less room and a fine grid over more ground. */
export function townSite(t: Think, building: BuildingDefinition, anchor: Point): Found {
  const rules = t.w.balance.kingdom.ai.town, passes = t.state.exhausted[building.id] ?? 0, tight = passes > 0;
  const own = t.state.reserved[building.id], others = keptFor(t, building.id);
  if (own && own !== 'none' && !t.own.some(u => u.kind === building.kind)) {
    const why = t.state.bad.some(b => distance(b, own.point) < 4) ? 'bad' : buildRefusal(t.w, t.p.id, building.id, own.point, own.yaw)?.reason;
    if (!why) return own;
    if (why === 'units-in-the-way' || why === 'cost') return 'searching';
    // Another place is looked for.
    delete t.state.reserved[building.id];
    return 'searching';
  }
  const fits = (site: Site) => { const free = townFits(t, footprintAt(t.w, building.kind, site.point, site.yaw), anchor, tight, others); return free === 'later' ? free : free ? site : undefined; };
  if (passes > 1) {
    const grid = gridOf(t, building, anchor, rules.farReach);
    return search(t, building.id, building.id, grid.length, i => fits(grid[i]));
  }
  const rings = ringsOf(t, building.id, anchor, tight);
  return search(t, building.id, building.id, rings.length, i => fits(rings[i]));
}

/** A Deposit or Woods nearest to the start of a player who is still in and not an ally is his. */
function theirs({ w, p }: Think, place: Point): boolean {
  const start = [...w.kingdom!.starts].sort((a, b) => distance(a, place) - distance(b, place))[0];
  const owner = w.players.find((q, seat) => w.map.territories[seat]?.site === start.site && q);
  return !!owner && !owner.eliminated && owner.alliance !== p.alliance;
}
/** Deposits of this resource that are nobody else's to take, nearest first. */
export function deposits(t: Think, resource: KingdomDeposit['resource'], anchor: Point): KingdomDeposit[] {
  return t.w.kingdom!.deposits.filter(d => d.resource === resource && !theirs(t, d)).sort((a, b) => distance(a, anchor) - distance(b, anchor));
}

/** A mine or quarry on a free Deposit, turned whichever way it fits. */
export function depositSite(t: Think, building: BuildingDefinition, anchor: Point): Found {
  const taken = new Set(t.own.map(u => u.deposit)), places = deposits(t, building.deposit!, anchor).filter(d => !taken.has(d.id));
  if (!places.length) return 'none';
  return search(t, building.id, building.id, places.length * 4, i => {
    const place = places[Math.floor(i / 4)];
    return { point: { x: place.x, z: place.z }, yaw: facing(place, anchor) + i % 4 * QUARTER };
  });
}

/** The Woods a mill may be put at: the two nearest that are nobody else's and not too far for Carts. */
const woodsFor = (t: Think, anchor: Point) => t.w.kingdom!.woods.filter(place => distance(place, anchor) <= t.w.balance.kingdom.ai.town.woodsFar && !theirs(t, place))
  .sort((a, b) => distance(a, anchor) - distance(b, anchor)).slice(0, 2);

/** Groups of trees looked at for a mill, and how far apart they are taken. */
const GROUPS = 12, GROUP_GAP = 24;

/** The groups of trees nearest the Keep, spread out: as the Woods, nobody else's and not too far for Carts. */
function groupsFor(t: Think, anchor: Point): Point[] {
  const { w } = t, near = listed(w, `groups ${anchor.x} ${anchor.z}`, () => treeGroups(w).filter(group => distance(group, anchor) <= w.balance.kingdom.ai.town.woodsFar)
    .sort((a, b) => distance(a, anchor) - distance(b, anchor) || a.x - b.x || a.z - b.z));
  const out: Point[] = [];
  for (const group of near) {
    if (out.every(other => distance(other, group) >= GROUP_GAP) && !theirs(t, group)) out.push(group);
    if (out.length >= GROUPS) break;
  }
  return out;
}

/** Whether a mill fits the ground among the trees, which it fells: a quick look, a few times a think. */
function woodedGroundFree(t: Think, box: GroundBox): boolean | 'later' {
  t.ground ??= GROUND_TESTS;
  if (t.ground-- <= 0) return 'later';
  return millGroundMayFit(t.w, box);
}

/** A mill by trees near the Keep, on the town's side where it can be; with no trees known, beside the nearest Woods. */
export function woodsSite(t: Think, building: BuildingDefinition, anchor: Point): Found {
  const { w, p } = t, trees = treesKnown(w), room = w.balance.kingdom.placement, { halfWidth, halfDepth } = unitDefinition(building.kind).footprint!;
  // Places of a grid round each point, the shortest way for the Carts first: good ground by the trees can be very small.
  const grid = (key: string, place: Point, reach: number, step: number, takes: (box: GroundBox) => boolean) => listed(w, `${key} ${place.x} ${place.z} ${anchor.x} ${anchor.z}`, () => {
    const sites: Site[] = [];
    for (let x = -reach; x <= reach; x++) for (let z = -reach; z <= reach; z++) {
      const point = { x: place.x + x * step, z: place.z + z * step }, yaw = facing(point, anchor);
      if (takes(footprintAt(w, building.kind, point, yaw))) sites.push({ point, yaw });
    }
    return sites.sort((a, b) => distance(a.point, anchor) - distance(b.point, anchor) || a.point.x - b.point.x || a.point.z - b.point.z);
  });
  // A coded Map's Woods come before its trees, which stand off the played ground. A mill moves itself a little to fit, so trees take a coarser grid.
  const candidates = [
    ...!trees || w.map.source !== 'authored' ? woodsFor(t, anchor).flatMap(place => grid('woods', place, Math.ceil((room.woodsReach + Math.max(halfWidth, halfDepth)) / 3), 3, box => { const gap = boxDistance(place, box); return gap > 0 && gap <= room.woodsReach; })) : [],
    ...trees ? groupsFor(t, anchor).flatMap(place => grid('trees', place, 3, 6, () => true)) : [],
  ];
  const standing = t.own.filter(u => u.hp > 0 && isStructureUnit(u.kind) && unitFootprint(u)).map(boxOfUnit).concat(keptGround(t));
  return withKnownUnits(w, p.id, () => search(t, building.id, building.id, candidates.length, i => {
    const { point, yaw } = candidates[i], box = footprintAt(w, building.kind, point, yaw), wide = { ...box, halfWidth: halfWidth + room.lane, halfDepth: halfDepth + room.lane };
    if (standing.some(other => distance(other, box) < 45 && boxOverlapsPolygon(wide, boxCorners(other)))) return undefined;
    if (trees && !nearTrees(w, p.id, building, box)) return undefined;
    const free = trees ? woodedGroundFree(t, box) : groundFree(t, box);
    return free === 'later' ? free : free ? candidates[i] : undefined;
  }));
}

/** A new Keep: at the start, or else as far from the enemies the seat knows of as `keepAway` asks. */
export function keepSite(t: Think, building: BuildingDefinition): Found {
  const { w, p } = t, start = startOf(w, p.id), away = w.balance.kingdom.ai.town.keepAway;
  const foes = pictureOf(w, p.id).units.filter(u => w.players[u.team]?.alliance !== p.alliance && u.team < w.players.length);
  const clear = (q: Point) => foes.reduce((least, u) => Math.min(least, distance(u, q)), Infinity);
  const forward = forwardOf(w, start), anchors: Point[] = [start];
  for (const d of [50, 90, 130]) for (let k = 0; k < 8; k++) anchors.push(polar(start, forward + k / 8 * Math.PI * 2, d));
  // The quiet places first, in their order; then the others, the farthest from any enemy first.
  const ordered = [...anchors.filter(q => clear(q) >= away), ...anchors.filter(q => clear(q) < away).sort((a, b) => clear(b) - clear(a))];
  const spots = 25;
  return search(t, building.id, building.id, ordered.length * spots, i => {
    const at = ordered[Math.floor(i / spots)], k = i % spots;
    const point = k ? polar(at, forward + (k - 1) / 8 * Math.PI * 2, 6 * Math.ceil(k / 8)) : { x: at.x, z: at.z };
    const free = groundFree(t, footprintAt(w, building.kind, point, 0));
    return free === 'later' ? free : free ? { point, yaw: 0 } : undefined;
  });
}
