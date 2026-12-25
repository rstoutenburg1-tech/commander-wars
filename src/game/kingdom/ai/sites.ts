import {
  boxCorners, boxDistance, boxOnBlockedGround, boxOverlapsPolygon, distance, home, route, unitFootprint,
  type GroundBox, type Point, type Unit, type World,
} from '../../core';
import { isStructureUnit, unitDefinition } from '../../units';
import { buildRefusal } from '../build';
import type { BuildingDefinition } from '../buildings';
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

/** Candidates whose cheap tests are run in one think, at most. */
const PREFILTERED = 60;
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
const startOf = (w: World, seat: number) => w.kingdom!.starts.find(s => s.site === w.map.territories[seat].site)!;

/** Works out one lane a think from the town to a Deposit, the Woods, the Map's middle or the retreat point; true once all are known. */
export function stepLanes(t: Think, anchor: Point): boolean {
  const { w, state, p } = t;
  if (!state.anchor || distance(state.anchor, anchor) > 15) { state.anchor = { x: anchor.x, z: anchor.z }; state.lanes = []; }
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
function townFits(t: Think, box: GroundBox, anchor: Point, tight: boolean): boolean {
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
  const gap = tight ? rules.gap / 2 : rules.gap;
  const grown = { ...box, halfWidth: box.halfWidth + gap, halfDepth: box.halfDepth + gap };
  for (const u of w.units) {
    if (u.hp <= 0 || !isStructureUnit(u.kind) || !unitFootprint(u) || distance(u, box) > 45) continue;
    if (boxOverlapsPolygon(grown, boxCorners(boxOfUnit(u)))) return false;
  }
  return !onLane(t, box, tight ? rules.lane / 4 : rules.lane / 2, reach) && !boxOnBlockedGround(box, w.map);
}

/** Tries the candidates from where the search stands; `make` gives a candidate's site, or nothing when the cheap tests drop it. */
function search(t: Think, key: string, building: string, count: number, make: (i: number) => Site | undefined): Found {
  const { w, state, p } = t;
  const kept = state.found[key];
  delete state.found[key];
  if (kept) return kept;
  // The costly check is shared by every search of one think.
  t.checks ??= w.balance.kingdom.ai.sitesPerThink;
  let i = state.cursor[key] ?? 0;
  for (let looked = 0; i < count && looked < PREFILTERED && t.checks > 0; i++, looked++) {
    const site = make(i);
    if (!site || state.bad.some(b => distance(b, site.point) < 4 && Math.abs(b.yaw - site.yaw) < 0.1)) continue;
    t.checks--;
    if (!buildRefusal(w, p.id, building, site.point, site.yaw)) { delete state.cursor[key]; state.found[key] = site; return 'searching'; }
  }
  if (i < count) { state.cursor[key] = i; return 'searching'; }
  delete state.cursor[key];
  state.exhausted[key] = (state.exhausted[key] ?? 0) + 1;
  // A spot where a Cart was shut in is better than none: the next pass may take it again, with new Carts.
  state.bad.length = 0;
  return 'none';
}

/** Every place of a fine grid round the Keep, nearest first, square to the Map: for a town that has no room on the rings. */
function townGrid(anchor: Point, reach: number): Site[] {
  const sites: Site[] = [];
  for (let x = -reach; x <= reach; x += 4) for (let z = -reach; z <= reach; z += 4) {
    const point = { x: anchor.x + x, z: anchor.z + z };
    if (Math.hypot(x, z) <= reach) for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) sites.push({ point, yaw });
  }
  return sites.sort((a, b) => distance(a.point, anchor) - distance(b.point, anchor));
}

/** A site in the town. Once every candidate has been refused, the next search takes narrower lanes, less room and a fine grid over more ground. */
export function townSite(t: Think, building: BuildingDefinition, anchor: Point): Found {
  const rules = t.w.balance.kingdom.ai.town, passes = t.state.exhausted[building.id] ?? 0, tight = passes > 0;
  const fits = (site: Site) => townFits(t, footprintAt(t.w, building.kind, site.point, site.yaw), anchor, tight) ? site : undefined;
  if (passes > 1) {
    const grid = townGrid(anchor, rules.farReach);
    return search(t, building.id, building.id, grid.length, i => fits(grid[i]));
  }
  const side = (SIDE[building.id] ?? 110) * Math.PI / 180, forward = forwardOf(t.w, anchor);
  const distances = building.id === 'farm' ? [34, 30, 38, 26, 42, 22, 46, 50, 62, 68, 74] : [28, 32, 24, 36, 40, 44, 22, 48, 66, 72, 78];
  const candidates: { angle: number; d: number; score: number }[] = [];
  for (const d of distances) {
    if (d > (tight ? rules.farReach : rules.far) || d < rules.near) continue;
    for (let k = 0; k < 24; k++) {
      const off = k / 24 * Math.PI * 2 - Math.PI, turn = Math.abs(Math.atan2(Math.sin(off - side), Math.cos(off - side)));
      candidates.push({ angle: forward + off, d, score: turn * 30 + Math.abs(d - 30) });
    }
  }
  candidates.sort((a, b) => a.score - b.score || a.d - b.d || a.angle - b.angle);
  return search(t, building.id, building.id, candidates.length, i => {
    const point = polar(anchor, candidates[i].angle, candidates[i].d), yaw = facing(point, anchor);
    return fits({ point, yaw });
  });
}

/** Deposits of this resource that are nobody else's to take, nearest first. */
export function deposits(t: Think, resource: KingdomDeposit['resource'], anchor: Point): KingdomDeposit[] {
  const { w, p } = t, alliance = p.alliance;
  // A Deposit nearest to the start of a player who is still in and not an ally is his.
  const theirs = (d: KingdomDeposit) => {
    const start = [...w.kingdom!.starts].sort((a, b) => distance(a, d) - distance(b, d))[0];
    const owner = w.players.find((q, seat) => w.map.territories[seat]?.site === start.site && q);
    return !!owner && !owner.eliminated && owner.alliance !== alliance;
  };
  return w.kingdom!.deposits.filter(d => d.resource === resource && !theirs(d)).sort((a, b) => distance(a, anchor) - distance(b, anchor));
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

/** Groups of trees looked at for a mill, and how far apart they are taken. */
const GROUPS = 12, GROUP_GAP = 24;

/** The groups of trees nearest the Keep, spread out. */
function nearGroups(w: World, anchor: Point): Point[] {
  const out: Point[] = [];
  for (const group of [...treeGroups(w)].sort((a, b) => distance(a, anchor) - distance(b, anchor) || a.x - b.x || a.z - b.z)) {
    if (out.every(other => distance(other, group) >= GROUP_GAP)) out.push(group);
    if (out.length >= GROUPS) break;
  }
  return out;
}

/** A mill by trees near the Keep, on the town's side where it can be; with no trees known, beside the nearest Woods. */
export function woodsSite(t: Think, building: BuildingDefinition, anchor: Point): Found {
  const { w } = t, trees = treesKnown(w), woods = [...w.kingdom!.woods].sort((a, b) => distance(a, anchor) - distance(b, anchor)).slice(0, 2);
  // A grid round each place, the shortest way for the Carts first: good ground by the trees can be very small. A coded Map's
  // Woods come before its trees, which stand off the played ground. A mill moves itself a little to fit, so trees take a coarser grid.
  const candidates: Point[] = [];
  const grid = (place: Point, reach: number, step: number) => {
    const at: Point[] = [];
    for (let x = -reach; x <= reach; x++) for (let z = -reach; z <= reach; z++) at.push({ x: place.x + x * step, z: place.z + z * step });
    candidates.push(...at.sort((a, b) => distance(a, anchor) - distance(b, anchor) || a.x - b.x || a.z - b.z));
  };
  if (!trees || w.map.source !== 'authored') for (const place of woods) grid(place, 8, 3);
  if (trees) for (const place of nearGroups(w, anchor)) grid(place, 3, 6);
  return search(t, building.id, building.id, candidates.length, i => {
    const point = candidates[i], yaw = facing(point, anchor), box = footprintAt(w, building.kind, point, yaw);
    if (trees) return nearTrees(w, building, box) && millGroundMayFit(w, box) ? { point, yaw } : undefined;
    const reached = woods.some(place => { const gap = boxDistance(place, box); return gap > 0 && gap <= w.balance.kingdom.placement.woodsReach; });
    return reached && !boxOnBlockedGround(box, w.map) ? { point, yaw } : undefined;
  });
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
    return boxOnBlockedGround(footprintAt(w, building.kind, point, 0), w.map) ? undefined : { point, yaw: 0 };
  });
}
