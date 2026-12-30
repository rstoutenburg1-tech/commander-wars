import { clearRoute, clearWay, copyPoint, distance, moveUnit, navigationSignature, projectWalkable, route, slotGround, walkable, type Point, type Regiment, type Unit, type World } from '../core';
import { hasUnitFlag, isRangedTroopDefinition, isSiegeEngine, isWorkerKind, statsFor } from '../units';

/**
 * How a group walks (ADR 0015). There is no formation: every soldier has a spot of his own in a loose clump round the ordered point and walks to it at his own speed.
 * This file deals the spots, finds the ways (one search for all who go the same way), lets standing men step aside for walking ones and says when a man has arrived.
 */

/** Room between two spots, in the sum of the two radii, for men with and without a ranged weapon, and how far out the clump may spread (1 is about as tight as the spots allow). */
const SPOT_ROOM = 1.3, RANGED_SPOT_ROOM = 1.65, LOOSENESS = 0.8;
/** Rounds in which spots too near each other are moved apart, and the overlap in metres that is left alone. */
const LOOSEN_ROUNDS = 40, LOOSEN_LEFT = 0.03;
/** Most places looked at for one more man in a clump. */
const FREE_SPOT_TRIES = 600;

const median = (values: number[]) => { values.sort((a, b) => a - b); const half = values.length >> 1; return values.length % 2 ? values[half] : (values[half - 1] + values[half]) / 2; };
const roomOf = (w: World, u: Unit) => statsFor(w, u.kind).radius * (isRangedTroopDefinition(u.kind) ? RANGED_SPOT_ROOM : SPOT_ROOM);
/** Metres from the ordered point within which a clump of these men finds room. */
export const clumpRadius = (w: World, men: readonly Unit[]) => LOOSENESS * Math.sqrt(men.reduce((sum, u) => sum + (2 * roomOf(w, u)) ** 2, 0));

/**
 * A spot for each man, from the ordered point: where he stands in the group now, drawn in where the group is spread wider than a loose clump and moved apart where two would stand too near each other.
 * A group that is already together walks side by side and nobody crosses another's way. A hero among them gets the point itself.
 */
export function looseSpots(w: World, men: readonly Unit[]): Map<number, Point> {
  const spots = new Map<number, Point>();
  if (!men.length) return spots;
  // The middle is the median, so that a few men far off do not draw the others out of place.
  const centre = { x: median(men.map(u => u.x)), z: median(men.map(u => u.z)) };
  const all = men.map(u => ({ u, room: roomOf(w, u), pinned: hasUnitFlag(u.kind, 'hero'), away: distance(u, centre), x: u.x - centre.x, z: u.z - centre.z })).sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.away - b.away || a.u.id - b.u.id);
  let area = 0;
  for (const man of all) {
    area += (2 * man.room) ** 2;
    const reach = man.pinned ? 0 : LOOSENESS * Math.sqrt(area);
    if (man.away > reach) { man.x *= reach / man.away; man.z *= reach / man.away; }
  }
  for (let round = 0; round < LOOSEN_ROUNDS; round++) {
    let worst = 0;
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j], keep = a.room + b.room;
      let dx = b.x - a.x, dz = b.z - a.z;
      if (dx >= keep || dx <= -keep || dz >= keep || dz <= -keep) continue;
      let d = Math.hypot(dx, dz);
      if (d >= keep) continue;
      worst = Math.max(worst, keep - d);
      if (d < 1e-3) { const angle = (a.u.id * 1.618 + b.u.id * 0.754) % (Math.PI * 2); dx = Math.cos(angle); dz = Math.sin(angle); d = 1; }
      const push = keep - Math.min(d, keep), share = a.pinned ? 0 : b.pinned ? 1 : 0.5;
      a.x -= dx / d * push * share; a.z -= dz / d * push * share;
      b.x += dx / d * push * (1 - share); b.z += dz / d * push * (1 - share);
    }
    if (worst < LOOSEN_LEFT) break;
  }
  const pinned = all[0].pinned, mean = pinned ? { x: 0, z: 0 } : { x: all.reduce((sum, man) => sum + man.x, 0) / all.length, z: all.reduce((sum, man) => sum + man.z, 0) / all.length };
  for (const man of all) spots.set(man.u.id, { x: man.x - mean.x, z: man.z - mean.z });
  return spots;
}

/** A spot for one more man (a recruit, a man who rejoins) among men who have theirs: of the free places nearest the point, the one nearest to him. */
export function freeSpot(w: World, u: Unit, point: Point, others: readonly Unit[]): Point {
  const room = roomOf(w, u);
  let best: Point | undefined, bestGap = Infinity, more = 0;
  for (let k = 0; k < FREE_SPOT_TRIES && more < 6; k++) {
    const angle = k * 2.399963, reach = room * 1.1 * Math.sqrt(k), spot = { x: Math.sin(angle) * reach, z: Math.cos(angle) * reach }, at = { x: point.x + spot.x, z: point.z + spot.z };
    if (others.some(other => distance(other.goal, at) < room + roomOf(w, other))) continue;
    if (best) more++;
    const gap = distance(u, at);
    if (gap < bestGap) { best = spot; bestGap = gap; }
  }
  return best ?? { x: 0, z: 0 };
}

/** A man stands where he is from now on: he has arrived, or he has stepped aside, and he does not walk back. */
export function standHere(u: Unit, r: Regiment | undefined) {
  u.goal = { x: u.x, z: u.z };
  // One who waits before a wall keeps his spot for when there is a way in (kingdom/breach.ts).
  if (u.breach?.goal) u.breach.goal = { x: u.x, z: u.z };
  else if (r && !u.tactical) u.spot = { x: u.x - r.goal.x, z: u.z - r.goal.z };
  u.navigationStuck = undefined; clearRoute(u);
}

/**
 * Whether a Regiment's men stand where a fight leaves them (ADR 0017): under an Advance or a Move that has arrived, a Hold, and an Attack whose target is gone. An Advance that met the fight on its way
 * goes on to its goal (ADR 0016), as a Move, Retreat or Follow does, and an Attack goes on while its target lives.
 */
export function staysPut(w: World, r: Regiment): boolean {
  const order = r.order?.movement ?? r.movement, target = r.order?.target ?? r.target;
  if (r.movement !== 'advance' && r.movement !== 'attack' && r.movement !== 'hold') return false;
  if (order === 'advance' && r.order && !r.order.arrived || order === 'move' && !r.order?.stand || order === 'retreat' || order === 'follow') return false;
  if (order === 'attack' && target !== undefined && w.units.some(u => u.id === target && u.hp > 0)) return false;
  return true;
}
/** Metres from the middle of the fight beyond which a man who is still on his way was not in it, and how near his spot one who stands is. */
const COMING_UP = 25, STANDS = 2;
/**
 * The fight is over: its place is the Regiment's goal from now on, for its order too, and every man's spot is where he stands. Only one who was still on his way to it from far off (a recruit) comes up.
 */
export function stayPut(w: World, r: Regiment, men: readonly Unit[]) {
  const there = men.filter(u => distance(u, u.goal) <= STANDS), middle = there.length ? there : men;
  r.goal = projectWalkable({ x: median(middle.map(u => u.x)), z: median(middle.map(u => u.z)) }, w.map, w.structures, w.units);
  if (r.order) { r.order.goal = copyPoint(r.goal); delete r.order.aim; }
  const coming = men.filter(u => distance(u, u.goal) > STANDS && distance(u, r.goal) > COMING_UP), settled = men.filter(u => !coming.includes(u));
  for (const u of settled) standHere(u, r);
  for (const u of coming) { u.spot = freeSpot(w, u, r.goal, settled); u.goal = spotGround(w, u, r.goal); settled.push(u); }
}

// ---- Ways ----

/** Metres between two looks at the free width along a way, and the width a group keeps to where only one side of its way is open. */
const LOOK_EVERY = 2, PACKED = 8, PROBE_STEP = 0.5, EDGE = 0.2;
/** A corner further along the shared way is taken at once only when that saves this many metres; at most `CORNERS_TRIED` are tried for one man. */
const SHORTCUT = 3, CORNERS_TRIED = 8;
/** Most looks along one way: the longest way over the largest Map is far below it. */
const LOOKS = 1500;

interface Passage { point: Point; tangent: Point; along: number; from: number; to: number }
/** Free metres from a point along a direction, up to a limit. */
function freeWidth(w: World, p: Point, dx: number, dz: number, limit: number) {
  let free = 0;
  while (free < limit && walkable({ x: p.x + dx * (free + PROBE_STEP), z: p.z + dz * (free + PROBE_STEP) }, w.map, w.structures, w.units)) free += PROBE_STEP;
  return free;
}
/** The places along a way where a group `half` metres to either side cannot walk side by side as it is (a Gate, a bridge, a corner), with the free width there. */
function passages(w: World, way: readonly Point[], half: number, radius: number): { found: Passage[]; length: number; heading: Point } {
  const found: Passage[] = [], room = radius + EDGE, limit = Math.max(half, PACKED) + room;
  let along = 0, looks = 0, heading = { x: 0, z: 1 }, last: Passage | undefined, skipped: Passage | undefined;
  for (let leg = 1; leg < way.length; leg++) {
    const a = way[leg - 1], b = way[leg], length = distance(a, b);
    if (length < 1e-6) continue;
    const tangent = heading = { x: (b.x - a.x) / length, z: (b.z - a.z) / length };
    for (let s = leg === 1 ? LOOK_EVERY : 0; s < length && looks < LOOKS; s += LOOK_EVERY, looks++) {
      const point = { x: a.x + tangent.x * s, z: a.z + tangent.z * s }, corner = s === 0;
      const right = freeWidth(w, point, tangent.z, -tangent.x, limit) - room, left = freeWidth(w, point, -tangent.z, tangent.x, limit) - room;
      if (!corner && right >= half && left >= half) { if (skipped) { found.push(skipped); skipped = undefined; } last = undefined; continue; }
      const width = Math.min(2 * half, PACKED);
      let from = -Math.min(half, Math.max(0, left)), to = Math.min(half, Math.max(0, right));
      if (to - from < width) { to = Math.min(Math.max(0, right), from + width); from = -Math.min(Math.max(0, left), width - to); }
      const passage = { point, tangent, along: along + s, from, to };
      // Of a stretch of the same width only the first and last look count.
      if (!corner && last && Math.abs(last.from - from) + Math.abs(last.to - to) < 0.75) { skipped = passage; continue; }
      if (skipped) { found.push(skipped); skipped = undefined; }
      found.push(passage); last = passage;
    }
    if (skipped) { found.push(skipped); skipped = undefined; }
    last = undefined;
    along += length;
  }
  return { found, length: along, heading };
}

/** Whether a walking man needs a way: he has none, the ground has changed, or his goal has moved on. */
const lacksWay = (u: Unit, signature: string) => !u.navigationRoute || u.navigationRoute.signature !== signature || distance(u.navigationRoute.target, u.goal) > 1.5;

/**
 * Ways for all who set out in this step. Those bound for the same point share one search, from the man in their middle; where it passes something narrow each man gets a lane of his own over the free
 * width there, in the order in which their spots lie, so that they go through side by side. A man who cannot see the shared way looks for his own.
 */
export function findWays(w: World, walkers: readonly { u: Unit; r: Regiment | undefined }[]) {
  if (!walkers.length) return;
  const signature = navigationSignature(w.map, w.structures, w.units), groups = new Map<string, Unit[]>();
  for (const { u, r } of walkers) {
    if (!lacksWay(u, signature)) {
      // The goal of an escort creeps on: the end of the way follows it.
      const way = u.navigationRoute!;
      if (way.points.length && distance(way.points[way.points.length - 1], way.target) < 0.01) way.points[way.points.length - 1] = copyPoint(u.goal);
      way.target = copyPoint(u.goal);
      continue;
    }
    // Siege engines are too wide for a shared way; a man on his own has nobody to share with (builders and Carts have no Regiment to share it in).
    if (isSiegeEngine(u.kind) || hasUnitFlag(u.kind, 'hero') || isWorkerKind(u.kind)) { u.navigationRoute = undefined; continue; }
    const key = r && !u.tactical ? `${u.team}|${u.order}|${r.goal.x.toFixed(1)},${r.goal.z.toFixed(1)}` : `${u.team}|${u.regiment}`;
    const list = groups.get(key);
    if (list) list.push(u); else groups.set(key, [u]);
  }
  for (const men of groups.values()) {
    if (men.length === 1) { ownWay(w, men[0], signature); continue; }
    const middle = { x: median(men.map(u => u.x)), z: median(men.map(u => u.z)) }, end = { x: median(men.map(u => u.goal.x)), z: median(men.map(u => u.goal.z)) };
    let lead = men[0], radius = 0, half = 0;
    for (const u of men) { if (distance(u, middle) < distance(lead, middle)) lead = u; radius = Math.max(radius, statsFor(w, u.kind).radius); half = Math.max(half, distance(u.goal, end)); }
    const way = [copyPoint(lead), ...route(lead, end, w.map, w.structures, w.units)], { found, length, heading } = passages(w, way, half, radius);
    for (const u of men) shareWay(w, u, signature, found, end, half, length + (u.goal.x - end.x) * heading.x + (u.goal.z - end.z) * heading.z);
  }
}
/** A man's own way to his goal; `wide`: one his whole body fits along, not a line without width. */
export function ownWay(w: World, u: Unit, signature = navigationSignature(w.map, w.structures, w.units), wide = false) {
  const points = route(u, u.goal, w.map, w.structures, w.units, wide ? statsFor(w, u.kind).radius - 0.01 : undefined).map(copyPoint);
  u.navigationRoute = { target: copyPoint(u.goal), points, signature, ...wide && { wide } };
}
function shareWay(w: World, u: Unit, signature: string, passages: readonly Passage[], end: Point, half: number, bound: number) {
  const points: Point[] = [], tangents: Point[] = [];
  for (const { point, tangent, along, from, to } of passages) {
    if (along > bound - 1) break;
    const side = (u.goal.x - end.x) * tangent.z - (u.goal.z - end.z) * tangent.x, lane = half > 0 ? from + (side + half) / (2 * half) * (to - from) : (from + to) / 2;
    const at = { x: point.x + tangent.z * lane, z: point.z - tangent.x * lane };
    points.push(walkable(at, w.map, w.structures, w.units) ? at : copyPoint(point)); tangents.push(tangent);
  }
  points.push(copyPoint(u.goal));
  const left = new Array<number>(points.length).fill(0);
  for (let i = points.length - 2; i >= 0; i--) left[i] = left[i + 1] + distance(points[i], points[i + 1]);
  let start = -1, best = Infinity;
  for (let i = 0, tried = 0; i < points.length && tried < CORNERS_TRIED; i++) {
    const goal = i === points.length - 1, dx = points[i].x - u.x, dz = points[i].z - u.z;
    if (!goal && dx * tangents[i].x + dz * tangents[i].z < 0.3) continue; // behind him
    const total = Math.hypot(dx, dz) + left[i];
    if (start >= 0 && total > best - SHORTCUT) continue;
    tried++;
    if (clearWay(u, points[i], w.map, w.structures, w.units)) { start = i; best = total; }
  }
  if (start < 0) ownWay(w, u, signature);
  else u.navigationRoute = { target: copyPoint(u.goal), points: points.slice(start), signature };
}
/** The next point on a man's way. One he has walked past, though not over, is behind him: he does not turn back for it. */
export function nextPoint(w: World, u: Unit): Point {
  const points = u.navigationRoute?.points;
  if (!points?.length) return u.goal;
  // The turns of a Kingdom worker, or of a man on a way as wide as he is, are dropped only by the step itself, which knows how wide he is.
  if (w.kingdom && (isWorkerKind(u.kind) || u.navigationRoute!.wide)) return points[0];
  while (points.length > 1) {
    const [at, on] = points, dx = on.x - at.x, dz = on.z - at.z, length = Math.hypot(dx, dz);
    const past = ((u.x - at.x) * dx + (u.z - at.z) * dz) / (length || 1);
    if (distance(u, at) >= 1 && (past < 0 || !clearWay(u, on, w.map, w.structures, w.units))) break;
    points.shift();
  }
  return points[0];
}

// ---- Friends in the way ----

/** How far ahead of the bodies' touching a walking man makes a standing friend step aside, and passes a slower one, in metres. */
const CALL_AHEAD = 1.5, PASS_AHEAD = 1.5;
export interface Walking { u: Unit; heading: Point; left: number; end: Point }

/** Friends near a man, by a spatial hash the caller keeps. */
export type Near = (at: Point, reach: number, visit: (other: Unit) => void) => void;

/** Standing men step to the side for friends who walk by, no further than the walker needs and no faster than they walk. They stand where that leaves them (`standHere`). */
export function stepAside(w: World, walking: readonly Walking[], standing: ReadonlySet<number>, near: Near, dt: number, moved: (u: Unit) => void) {
  const stepped = new Set<number>();
  for (const { u, heading, left, end } of walking) {
    const radius = statsFor(w, u.kind).radius;
    near(u, 2 * radius + CALL_AHEAD + 1, other => {
      if (other.team !== u.team || !standing.has(other.id) || stepped.has(other.id)) return;
      const keep = radius + statsFor(w, other.kind).radius, dx = other.x - u.x, dz = other.z - u.z, ahead = dx * heading.x + dz * heading.z;
      if (ahead < -0.2 || ahead > Math.min(keep + CALL_AHEAD, left + keep) || distance(other, end) < keep) return;
      const side = dx * heading.z - dz * heading.x, short = keep - Math.abs(side);
      if (short <= 0) return;
      const step = Math.min(short, other.speed * dt) * (side >= 0 ? 1 : -1);
      stepped.add(other.id);
      moveUnit(w, other, { x: other.x + heading.z * step, z: other.z - heading.x * step });
      moved(other);
    });
  }
}
/** The sideways pull on a walking man from friends ahead who are slower than he is or come toward him: he passes them, and two who meet head on both keep to the same hand. */
export function passFriends(w: World, u: Unit, heading: Point, standing: ReadonlySet<number>, near: Near): number {
  const radius = statsFor(w, u.kind).radius;
  let pull = 0;
  near(u, 2 * radius + PASS_AHEAD + 1, other => {
    if (other.id === u.id || other.team !== u.team || hasUnitFlag(other.kind, 'hero')) return;
    const keep = radius + statsFor(w, other.kind).radius, dx = other.x - u.x, dz = other.z - u.z, ahead = dx * heading.x + dz * heading.z;
    if (ahead < 0 || ahead > keep + PASS_AHEAD) return;
    const side = dx * heading.z - dz * heading.x;
    if (Math.abs(side) >= keep) return;
    const closing = u.speed - (standing.has(other.id) ? 0 : other.speed * (Math.sin(other.facing) * heading.x + Math.cos(other.facing) * heading.z));
    if (closing < u.speed * 0.15) return;
    pull += (side > 0.05 ? -1 : 1) * (1 - Math.abs(side) / keep) * Math.min(1, closing / u.speed) * Math.min(1, 1.2 - (ahead - keep) / PASS_AHEAD);
  });
  return Math.max(-1, Math.min(1, pull));
}

/** Rounds without progress after which a man held up by friends who have arrived counts as arrived too. */
const HELD_UP = 5;
/** A man has arrived when he is at his spot, or near the point with friends who have arrived in his way: one stands on his spot, or he gets no further for them. */
export function hasArrived(w: World, u: Unit, standing: ReadonlySet<number>, near: Near, point: Point, reach: number): boolean {
  if (distance(u, u.goal) <= 0.1) return true;
  if (distance(u, point) > reach && distance(u, u.goal) > 2) return false;
  const radius = statsFor(w, u.kind).radius;
  let there = false;
  near(u, 2 * radius + 1.5, other => {
    if (there || other.id === u.id || other.team !== u.team || !standing.has(other.id)) return;
    const keep = radius + statsFor(w, other.kind).radius, gap = distance(u, other);
    if (gap > keep + 0.35) return;
    there = distance(other, u.goal) < keep * 0.95 || (u.navigationStuck?.ticks ?? 0) >= HELD_UP && (other.x - u.x) * (u.goal.x - u.x) + (other.z - u.z) * (u.goal.z - u.z) > 0;
  });
  return there;
}

/** Where a spot really lies: on ground his body fits on. */
export const spotGround = (w: World, u: Unit, point: Point) => slotGround(w, { x: point.x + u.spot!.x, z: point.z + u.spot!.z }, u);
