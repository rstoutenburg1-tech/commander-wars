import { boxDistance, boxOnBlockedGround, connectedOnGround, distance, home, unitFootprint, type GroundBox, type Point, type Unit, type World } from '../../core';
import { isStructureUnit } from '../../units';
import { buildingDefinition } from '../buildings';
import { isDefence, isGate, isTower, isWall } from '../defences';
import { bareMap } from '../trees';
import { wallRefusal } from '../walls';
import { rateOf, workersOf } from '../workers';
import { fleetOf } from '../goods';
import { act, attempt, canPay, freeBuilders, lookingForDefence, type Think } from './act';
import { forwardOf, keptGround } from './sites';
import type { Ring, RingGate, RingLine } from './state';

/**
 * The computer player's ring of wall: straight lines round the Keep and the town, through woods and ending in rock or water where that is near, with a
 * Gate wherever a way to the mines, the mill or the Map's middle crosses it. The Gates are built first, so that Carts never find
 * their way shut, then the walls, one line at a time as they can be paid for. What falls is built again.
 */

/** `wait`: nothing later in the list should be bought first. `underway`: the list goes on. */
export type Progress = 'met' | 'underway' | 'acted' | 'wait';

/** Metres between the samples of a line, and the shortest stretch worth a wall. */
const SAMPLE = 1, SHORTEST = 2;
const HALF_GATE = 4;
const boxOf = (u: Unit): GroundBox => { const f = unitFootprint(u)!; return { x: u.x, z: u.z, halfWidth: f.halfWidth, halfDepth: f.halfDepth, yaw: f.yaw ?? 0 }; };
const lerp = (a: Point, b: Point, s: number): Point => { const l = distance(a, b) || 1; return { x: a.x + (b.x - a.x) * s / l, z: a.z + (b.z - a.z) * s / l }; };
const blockedAt = (w: World, p: Point) => Math.abs(p.x) > w.map.size.half - 1 || Math.abs(p.z) > w.map.size.half - 1 ||
  boxOnBlockedGround({ x: p.x, z: p.z, halfWidth: 0.25, halfDepth: 0.25, yaw: 0 }, bareMap(w));
const material = (w: World) => w.balance.kingdom.walls.timber.price;

const corners = (w: World, center: Point, radius: number, count: number): Point[] => {
  const forward = forwardOf(w, center);
  return Array.from({ length: count }, (_, i) => {
    const angle = forward + (i + 0.5) / count * Math.PI * 2;
    return { x: center.x + Math.cos(angle) * radius, z: center.z + Math.sin(angle) * radius };
  });
};

/** Metres of the ring at this radius that stand on buildings, where no wall can go. */
function fouled(w: World, points: readonly Point[], kept: readonly GroundBox[]): number {
  const solid = w.units.filter(u => u.hp > 0 && isStructureUnit(u.kind) && !isDefence(u) && unitFootprint(u)).map(boxOf).concat(kept);
  let bad = 0;
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length], length = distance(a, b);
    for (let s = 0; s < length; s += SAMPLE) { const q = lerp(a, b, s); if (!blockedAt(w, q) && solid.some(box => boxDistance(q, box) < 1)) bad += SAMPLE; }
  });
  return bad;
}

/** Where the segment a-b crosses c-d, as metres along c-d. */
function crossing(a: Point, b: Point, c: Point, d: Point): { along: number; ahead: number } | undefined {
  const rx = b.x - a.x, rz = b.z - a.z, sx = d.x - c.x, sz = d.z - c.z, cross = rx * sz - rz * sx;
  if (Math.abs(cross) < 1e-9) return undefined;
  const u = ((c.x - a.x) * sz - (c.z - a.z) * sx) / cross, v = ((c.x - a.x) * rz - (c.z - a.z) * rx) / cross;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? { along: v * Math.hypot(sx, sz), ahead: u } : undefined;
}

/** Looks at one radius a think and plans the ring at the one that stands on the fewest buildings; undefined while it is looking. */
export function planRing(t: Think, center: Point): Ring | undefined {
  const { w, state } = t, { radii, corners: count, radius } = w.balance.kingdom.ai.ring;
  if (!state.ringSize || distance(state.ringSize.center, center) > 0) state.ringSize = { center: { x: center.x, z: center.z }, tried: 0, radius, bad: Infinity };
  const size = state.ringSize;
  if (size.bad > 0 && size.tried < radii.length) {
    const choice = radii[size.tried++], bad = fouled(w, corners(w, center, choice, count), keptGround(t));
    if (bad < size.bad) { size.bad = bad; size.radius = choice; }
    return undefined;
  }
  delete state.ringSize;
  return ringAt(t, center, size.radius, size.bad);
}

/** The ring at this radius, `best` metres of which stand on buildings: its Gates where the lanes cross it, and its lines. */
function ringAt(t: Think, center: Point, radius: number, best: number): Ring {
  const { w, state } = t, rules = w.balance.kingdom.ai.ring;
  const points = corners(w, center, radius, rules.corners), ring: Ring = { center: { x: center.x, z: center.z }, radius, gates: [], lines: [] };
  const edges = points.map((a, i) => [a, points[(i + 1) % points.length]] as const);
  const forward = forwardOf(w, center);
  // With no room for a ring, only the side toward the Map's middle is walled.
  const partial = best > rules.partialAbove * edges.reduce((sum, [a, b]) => sum + distance(a, b), 0);
  if (partial) ring.reason = 'no room for a ring here: only the side toward the Map centre is walled';
  const wanted = edges.map(([a, b]) => !partial || Math.cos(Math.atan2((a.z + b.z) / 2 - center.z, (a.x + b.x) / 2 - center.x) - forward) > 0.3);
  const gatesOn: number[][] = edges.map(() => []);
  for (const lane of state.lanes) {
    // The first edge the way out crosses.
    let found: { edge: number; along: number } | undefined;
    for (let i = 1; i < lane.points.length && !found; i++) {
      let first = Infinity;
      edges.forEach(([a, b], edge) => {
        const at = crossing(lane.points[i - 1], lane.points[i], a, b);
        if (at && at.ahead < first) { first = at.ahead; found = { edge, along: at.along }; }
      });
    }
    if (!found || !wanted[found.edge]) continue;
    const [a, b] = edges[found.edge], length = distance(a, b), margin = HALF_GATE + 1;
    const along = Math.min(length - margin, Math.max(margin, found.along));
    if (ring.gates.some(g => distance(g, lerp(a, b, along)) < rules.gateMerge)) continue;
    // A Gate that would stand in rock is moved along the line.
    const yaw = Math.atan2(-(b.z - a.z), b.x - a.x), halfDepth = w.balance.kingdom.walls.thickness / 2;
    const clear = [0, 4, -4, 8, -8].map(step => along + step).find(s => s >= HALF_GATE && s <= length - HALF_GATE &&
      !boxOnBlockedGround({ ...lerp(a, b, s), halfWidth: HALF_GATE, halfDepth, yaw }, bareMap(w)));
    if (clear === undefined) continue;
    gatesOn[found.edge].push(clear);
    ring.gates.push({ ...lerp(a, b, clear), yaw });
  }
  edges.forEach(([a, b], edge) => {
    if (!wanted[edge]) return;
    const length = distance(a, b);
    let from: number | undefined;
    const close = (to: number) => {
      if (from !== undefined && to - from >= SHORTEST) ring.lines.push({ from: lerp(a, b, from), to: lerp(a, b, to) });
      from = undefined;
    };
    for (let s = 0; s <= length + 1e-6; s += SAMPLE / 2) {
      const gate = gatesOn[edge].find(g => Math.abs(g - s) < HALF_GATE);
      if (gate !== undefined) { if (from !== undefined) close(gate - HALF_GATE); continue; }
      if (blockedAt(w, lerp(a, b, s))) { if (from !== undefined) close(Math.min(length, s + 0.5)); continue; }
      // A line leaves a Gate at its very end, and rock from a little inside it.
      const after = gatesOn[edge].find(g => s - g >= HALF_GATE && s - g < HALF_GATE + SAMPLE / 2);
      from ??= after !== undefined ? after + HALF_GATE : s > 0 && blockedAt(w, lerp(a, b, s - SAMPLE / 2)) ? Math.max(0, s - 1) : s;
    }
    close(length);
  });
  return ring;
}

const ownDefences = (t: Think) => t.w.units.filter(u => u.hp > 0 && isDefence(u) && t.w.players[u.team]?.alliance === t.p.alliance);
const ownGateAt = (t: Think, at: Point) => ownDefences(t).find(u => isGate(u) && distance(u, at) < 3);

/** The first stretch of a line with no wall on it, as metres along it. */
function hole(t: Think, line: RingLine, boxes: readonly GroundBox[]): { from: number; to: number } | undefined {
  const length = distance(line.from, line.to);
  let from: number | undefined, to = 0;
  for (let s = 0.5; s <= length - 0.5 + 1e-6; s += SAMPLE) {
    const q = lerp(line.from, line.to, s);
    if (!blockedAt(t.w, q) && !boxes.some(box => boxDistance(q, box) < 0.4)) { from ??= s; to = s; }
    else if (from !== undefined) { if (to > from) break; from = undefined; }
  }
  if (from === undefined || to - from < SAMPLE / 2) return undefined;
  // Reaching to the neighbours' ends, which the line then snaps to.
  let start = Math.max(0, from - 1), end = Math.min(length, to + 1);
  // A wall is at least two metres long.
  if (end - start < SHORTEST) { start = Math.max(0, Math.min(start, length - SHORTEST)); end = Math.min(length, start + SHORTEST); }
  return { from: start, to: end };
}

/** Takes the part round `at` out of a line, for good, and says why the ring is not whole. */
function cut(ring: Ring, index: number, at: Point, why: string) {
  const { from, to } = ring.lines[index], length = distance(from, to);
  const s = Math.max(0, Math.min(length, ((at.x - from.x) * (to.x - from.x) + (at.z - from.z) * (to.z - from.z)) / (length || 1)));
  const parts: RingLine[] = [];
  if (s - 4.5 >= SHORTEST) parts.push({ from, to: lerp(from, to, s - 4.5) });
  if (length - s - 4.5 >= SHORTEST) parts.push({ from: lerp(from, to, s + 4.5), to });
  ring.lines.splice(index, 1, ...parts);
  ring.reason ??= why;
}

/** Waits for timber: what the whole of the ring still needs is kept from training. */
function save(t: Think, ring: Ring): Progress {
  t.state.saving = { gold: 0, wood: timberLeft(t, ring, ownDefences(t).map(boxOf)), ore: 0 };
  ring.waiting = 'waiting for timber';
  return 'wait';
}

export function stepRing(t: Think, center: Point, lanesKnown: boolean): Progress {
  const { w, p, state } = t;
  if (state.ring && distance(state.ring.center, center) > 15) delete state.ring;
  if (!state.ring) {
    // A seat taken over that has walls of its own keeps them as they are.
    if (ownDefences(t).some(u => u.team === p.id && isWall(u))) return 'met';
    if (!lanesKnown) return 'underway';
    state.ring = planRing(t, center);
    if (!state.ring) return 'wait';
  }
  const ring = state.ring, idle = freeBuilders(t);
  delete ring.waiting;
  // Where timber comes slowly, a ring not yet begun must not hold up the Keep: it waits for the highest Tier.
  if (!ring.begun && p.tier < 3) {
    if (timberLeft(t, ring, ownDefences(t).map(boxOf)) > woodRate(t, center) * w.balance.kingdom.ai.ring.patience) { ring.waiting = 'timber comes too slowly here: the ring waits until the Keep is Tier 3'; return 'underway'; }
  }
  if (lookingForDefence(t)) return 'underway';
  let unbuilt = false;
  for (let i = 0; i < ring.gates.length; i++) {
    const gate = ring.gates[i], standing = ownGateAt(t, gate);
    if (standing) { unbuilt ||= !!standing.build; continue; }
    const price = w.balance.kingdom.gates.timber.cost;
    if (!canPay(p, price, t.floor)) return save(t, ring);
    if (!idle.length) { ring.waiting = 'waiting for a builder'; return 'underway'; }
    const refused = attempt(t, { type: 'build', building: 'gate', point: { x: gate.x, z: gate.z }, yaw: gate.yaw, ids: [idle[0].id] });
    if (refused === 'units-in-the-way') return 'underway';
    if (refused) {
      // Something stands there: the ring goes without this Gate, and without the wall that would shut the way.
      ring.reason ??= `a Gate could not be placed (${refused})`;
      ring.gates.splice(i, 1);
      return 'underway';
    }
    ring.begun = true;
    return 'acted';
  }
  if (unbuilt) return 'underway';
  const boxes = ownDefences(t).map(boxOf);
  for (let i = 0; i < ring.lines.length; i++) {
    const line = ring.lines[i], gap = hole(t, line, boxes);
    if (!gap) continue;
    const from = lerp(line.from, line.to, gap.from), to = lerp(line.from, line.to, gap.to), price = material(w), length = gap.to - gap.from;
    const cost = { gold: price.gold * length, wood: price.wood * length, ore: price.ore * length };
    if (!canPay(p, cost, t.floor)) return save(t, ring);
    if (!idle.length) { ring.waiting = 'waiting for a builder'; return 'underway'; }
    const refused = attempt(t, { type: 'buildWall', from, to, ids: idle.slice(0, 2).map(u => u.id) });
    if (!refused) return 'acted';
    if (refused === 'cost') return save(t, ring);
    if (refused === 'units-in-the-way') continue;
    // Too little left of a line to build anything: that is no hole worth telling of.
    if (refused === 'too-short') { ring.lines.splice(i, 1); return 'underway'; }
    cut(ring, i, wallRefusal(w, p.id, from, to)?.at ?? lerp(line.from, line.to, (gap.from + gap.to) / 2), `part of the wall could not be placed (${refused})`);
    return 'underway';
  }
  if (ownDefences(t).some(u => u.build && !isTower(u))) return 'underway';
  if (!ring.checked) { ring.checked = true; openWays(t, ring); }
  return 'met';
}

/** A way out the finished ring has shut after all is opened: the wall on it comes down and stays down. */
function openWays(t: Think, ring: Ring) {
  const { w, p, state } = t, from = home(w, p.id).heroSpawn;
  for (const lane of state.lanes) {
    const end = lane.points.find(q => distance(q, ring.center) > ring.radius + 12);
    if (!end || connectedOnGround(from, end, w.map, w.structures, w.units)) continue;
    for (const piece of ownDefences(t).filter(u => u.team === p.id && isWall(u) && !u.build)) {
      const box = boxOf(piece);
      if (!lane.points.some((q, i) => i && Array.from({ length: Math.ceil(distance(lane.points[i - 1], q)) + 1 }, (_, s) => lerp(lane.points[i - 1], q, s)).some(at => boxDistance(at, box) < 1))) continue;
      const index = ring.lines.findIndex(line => boxDistance(lerp(line.from, line.to, ((piece.x - line.from.x) * (line.to.x - line.from.x) + (piece.z - line.from.z) * (line.to.z - line.from.z)) / (distance(line.from, line.to) || 1)), box) < 0.5);
      if (index >= 0) cut(ring, index, piece, `the way to ${lane.id} was left open`);
      act(t, { type: 'demolish', id: piece.id });
    }
  }
}

/** Where a Tower stands beside a Gate: inside the wall, just clear of the opening. */
const towerSpot = (ring: Ring, gate: RingGate, side: number): Point => {
  const axis = { x: Math.cos(gate.yaw), z: -Math.sin(gate.yaw) }, in_ = { x: ring.center.x - gate.x, z: ring.center.z - gate.z };
  const out = in_.x * -axis.z + in_.z * axis.x < 0 ? -1 : 1;
  return { x: gate.x + axis.x * side * 5.7 - axis.z * out * 3.2, z: gate.z + axis.z * side * 5.7 + axis.x * out * 3.2 };
};

/** Timber the unbuilt Gates and lines still need. */
function timberLeft(t: Think, ring: Ring, boxes: readonly GroundBox[]) {
  const gates = ring.gates.filter(gate => !ownGateAt(t, gate)).length * t.w.balance.kingdom.gates.timber.cost.wood;
  return gates + ring.lines.reduce((sum, line) => { const gap = hole(t, line, boxes); return sum + (gap ? (distance(line.from, line.to) - gap.from) * material(t.w).wood : 0); }, 0);
}

/** Wood a second that the Carts of the seat's mills can bring to the Keep, by the straight way. */
function woodRate(t: Think, center: Point) {
  const { w } = t, goods = w.balance.kingdom.goods, speed = w.balance.stats.cart.speed, mill = buildingDefinition('lumbermill')!.kind;
  return t.own.filter(u => u.kind === mill && !u.build).reduce((sum, u) => {
    // From edge to edge: about the half widths of Keep and mill less than between their middles.
    const way = Math.max(0, distance(u, center) - 20), trip = 2 * way / speed + goods.loadSeconds + goods.unloadSeconds;
    return sum + Math.min(rateOf(w, u, workersOf(w, u).length), fleetOf(w, u) * goods.load / trip);
  }, 0);
}

/** A stone Tower at each Gate of the ring; one place is tried a think. */
export function stepTowers(t: Think): Progress {
  const { w, p, state } = t, ring = state.ring;
  if (!ring || p.tier < w.balance.kingdom.walls.stoneTier) return 'underway';
  if (lookingForDefence(t)) return 'underway';
  let unbuilt = false;
  const from = (ring.towerAt ?? 0) % Math.max(1, ring.gates.length);
  for (const gate of [...ring.gates.slice(from), ...ring.gates.slice(0, from)]) {
    if (gate.noTower) continue;
    const tower = ownDefences(t).find(u => isTower(u) && distance(u, gate) < 9);
    if (tower) { unbuilt ||= !!tower.build; continue; }
    if (!ownGateAt(t, gate)) continue;
    const price = w.balance.kingdom.towers.stone.cost, idle = freeBuilders(t);
    if (!canPay(p, price, t.floor)) { state.saving = { ...price }; return 'wait'; }
    if (!idle.length) return 'wait';
    const sides = [1, -1].filter(side => !gate.shut?.includes(side)), side = sides[(gate.turn ?? 0) % sides.length];
    const refused = attempt(t, { type: 'build', building: 'tower', point: towerSpot(ring, gate, side), yaw: gate.yaw, material: 'stone', ids: [idle[0].id] });
    if (!refused) return 'acted';
    gate.turn = (gate.turn ?? 0) + 1;
    if (refused !== 'units-in-the-way') { (gate.shut ??= []).push(side); if (gate.shut.length > 1) gate.noTower = true; }
    ring.towerAt = ring.gates.indexOf(gate) + 1;
    return 'underway';
  }
  return unbuilt ? 'underway' : 'met';
}
