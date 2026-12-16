import { distance, projectWalkable, walkable, type Point, type Unit, type World } from '../core';
import { hasUnitFlag, statsFor } from '../units';
import type { Formation } from './formation-definitions';
import { CorridorProfile, CORRIDOR_EDGE_MARGIN, corridorPitch } from './corridor';

export function pathLengths(points: readonly Point[]) {
  const lengths = [0];
  for (let index = 1; index < points.length; index++) lengths.push(lengths[index - 1] + distance(points[index - 1], points[index]));
  return lengths;
}
export function projectOnPath(point: Point, points: readonly Point[], lengths: readonly number[]) {
  let bestDistance = Infinity, bestProgress = 0;
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1], b = points[index], dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
    if (length < 1e-6) continue;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.z - a.z) * dz) / (length * length)));
    const x = a.x + dx * t, z = a.z + dz * t, error = Math.hypot(point.x - x, point.z - z);
    if (error < bestDistance || error === bestDistance && lengths[index - 1] > bestProgress) {
      bestDistance = error; bestProgress = lengths[index - 1] + length * t;
    }
  }
  return bestProgress;
}

/** Corridor probes reach this far to either side of the route; wider than any formation. */
const PROBE_LIMIT = 14;
/** How far behind the block and ahead of its head the corridor must be wide enough for the files it keeps. */
const TAIL_MARGIN = 4;
const HEAD_LOOKAHEAD = 8;
/** Ticks the way ahead must stay wide before the block widens again, so a corridor edge does not flicker the formation. */
const WIDEN_AFTER_TICKS = 10;
/** A unit this far from its place is a straggler: it is not held to the slowest member's pace. */
const STRAGGLER_DISTANCE = 4;
/** A soldier this far behind its place along the route is catching up: it is not held to the block's pace. A stuck one further behind than `ABANDONED_LAG` is not waited for. */
const LAG_TOLERANCE = 0.2;
const ABANDONED_LAG = 12;
/** While anyone is catching up, the block walks at this share of the slowest soldier's pace, so even the slowest can close the gap. */
const WAITING_PACE = 0.8;

/**
 * The formation squeezed to at most `files` files without anyone changing places: soldiers keep their front-to-back
 * order and are dealt into full rows of `files` (the last row may be short), left to right by their natural side, so
 * the block grows longer and narrower. Full rows matter in a squeeze: six files fill a gate opening that eight, cut
 * into two rows of four, would leave a third empty (#130).
 */
export function narrowSlots(natural: ReadonlyMap<number, Point>, files: number, spacing: number): Map<number, Point> {
  const entries = [...natural].sort((a, b) => b[1].z - a[1].z || a[1].x - b[1].x || a[0] - b[0]);
  let widest = 1, run = 0, rankZ = Infinity;
  for (const [, point] of entries) {
    if (Math.abs(point.z - rankZ) < spacing * 0.05) run++; else { run = 1; rankZ = point.z; }
    widest = Math.max(widest, run);
  }
  const per = Math.max(1, Math.min(files, widest));
  const slots = new Map<number, Point>();
  for (let row = 0; row * per < entries.length; row++) {
    const part = entries.slice(row * per, (row + 1) * per).sort((a, b) => a[1].x - b[1].x || a[0] - b[0]);
    part.forEach(([id], index) => slots.set(id, { x: (index - (part.length - 1) / 2) * spacing, z: -row * spacing }));
  }
  return slots;
}

/** A place on a march keeps this much more than the unit's radius clear of blocked ground, so a block rounds a corner without grazing it. */
const CORNER_MARGIN = 1;
/** Slide a point along `normal` (at most a few metres) to the nearest spot with `margin` of walkable ground all round. */
function clearOfCorners(w: World, point: Point, normal: Point, margin: number): Point {
  const diagonal = margin * Math.SQRT1_2;
  const ring: readonly (readonly [number, number])[] = [[margin, 0], [-margin, 0], [0, margin], [0, -margin], [diagonal, diagonal], [diagonal, -diagonal], [-diagonal, diagonal], [-diagonal, -diagonal]];
  const open = (p: Point) => walkable(p, w.map, w.structures, w.units) && ring.every(([dx, dz]) => walkable({ x: p.x + dx, z: p.z + dz }, w.map, w.structures, w.units));
  if (open(point)) return point;
  for (let step = 1; step <= 8; step++) for (const side of [1, -1]) {
    const candidate = { x: point.x + normal.x * step * 0.5 * side, z: point.z + normal.z * step * 0.5 * side };
    if (open(candidate)) return candidate;
  }
  return point;
}

interface MarchState { columns: number; widerTicks: number; slots: Map<string, Map<number, Point>>; slotSignature: string }
const marchStates = new WeakMap<object, MarchState>();
const profiles = new WeakMap<object, CorridorProfile>();

export interface MarchInput {
  /** Identity of the route: the state (files, corridor measurements) lives and dies with this array. */
  points: readonly Point[];
  troops: readonly Unit[];
  formation: Formation;
  signature: string;
  /** The formation's own slots facing along +z: x is the side, -z the distance behind the front rank. */
  slots: () => Map<number, Point>;
  naturalFiles: number;
  /** The final destination slot of a troop, once the block is close enough to the end of the route to form up. */
  destination: (troop: Unit) => Point;
}
export interface MarchResult { goals: Map<number, Point>; caps: Map<number, number>; columns: number }

/**
 * One tick of a formation march along a route (#119). The block keeps ranks and files by unit radius in travel order;
 * its width follows the free width of the corridor ahead (from the walkability grid): a column through a gate opening,
 * over a bridge, across a ford or between cliffs, the full width again on open ground. Every troop heads for its own
 * place on the route a few metres ahead, so nobody takes a detour of their own; the block is centred in the
 * corridor wherever it would not otherwise fit, and troops that are in place do not outrun the slowest member.
 */
export function marchTroops(w: World, input: MarchInput): MarchResult {
  const { points, troops } = input, tune = w.balance.tuning.steering;
  const goals = new Map<number, Point>(), caps = new Map<number, number>();
  const lengths = pathLengths(points), total = lengths.at(-1) ?? 0;
  let profile = profiles.get(points);
  if (!profile) { profile = new CorridorProfile(w, points, lengths, PROBE_LIMIT); profiles.set(points, profile); }
  let state = marchStates.get(points);
  if (!state) { state = { columns: input.naturalFiles, widerTicks: 0, slots: new Map(), slotSignature: '' }; marchStates.set(points, state); }
  const slotSignature = `${input.signature}|${troops.length}`;
  if (state.slotSignature !== slotSignature) { state.slots.clear(); state.slotSignature = slotSignature; }
  const formationSpacing = w.balance.formations[input.formation].spacing;
  let radius = 0.5;
  for (const troop of troops) radius = Math.max(radius, statsFor(w, troop.kind).radius);
  // In a squeeze the files stand a body's width and 0.45 m apart (#130), not the formation's roomier spacing.
  const spacing = corridorPitch(radius);
  const slotsFor = (columns: number) => {
    const key = columns >= input.naturalFiles ? 'natural' : String(columns);
    let slots = state!.slots.get(key);
    if (!slots) {
      let natural = state!.slots.get('natural');
      if (!natural) { natural = input.slots(); state!.slots.set('natural', natural); }
      slots = key === 'natural' ? natural : narrowSlots(natural, columns, spacing);
      state!.slots.set(key, slots);
    }
    return slots;
  };
  // A unit keeps this far from blocked ground in a squeeze: its radius and a hand's width. On the open march it keeps a wider margin for the corners it rounds.
  const room = radius + CORRIDOR_EDGE_MARGIN, cornerRoom = radius + CORNER_MARGIN;
  const meanBack = (slots: Map<number, Point>) => troops.reduce((sum, troop) => sum - slots.get(troop.id)!.z, 0) / troops.length;

  // Where the block's middle is on the route: the median of what each troop's own progress implies, so a few
  // stragglers or a stuck unit neither stall the march nor drag it back.
  let slots = slotsFor(state.columns), mean = meanBack(slots);
  const implied = troops.map(troop => projectOnPath(troop, points, lengths) - (mean + slots.get(troop.id)!.z)).sort((a, b) => a - b);
  const rawAnchor = implied[Math.floor((implied.length - 1) / 2)];

  // Files the corridor allows around the block, narrowing at once and widening only after the way has stayed clear.
  const lengthFor = (files: number) => {
    const slots = slotsFor(files);
    let back = 0;
    for (const slot of slots.values()) back = Math.max(back, -slot.z);
    return back;
  };
  let fit = 1;
  for (let files = input.naturalFiles; files >= 2; files--) {
    const half = lengthFor(files) / 2;
    if (profile.minFiles(rawAnchor - half - TAIL_MARGIN, rawAnchor + half + HEAD_LOOKAHEAD, room, files >= input.naturalFiles ? formationSpacing : spacing, input.naturalFiles) >= files) { fit = files; break; }
  }
  if (fit < state.columns) { state.columns = fit; state.widerTicks = 0; }
  else if (fit > state.columns) { if (++state.widerTicks >= WIDEN_AFTER_TICKS) { state.columns = fit; state.widerTicks = 0; } }
  else state.widerTicks = 0;
  slots = slotsFor(state.columns); mean = meanBack(slots);
  let widest = 0;
  for (const slot of slots.values()) widest = Math.max(widest, Math.abs(slot.x));
  const halfBlock = widest + room;

  // The route ends where the front rank ends: the block's middle stops that far short, and once it is within reach the soldiers form up.
  let front = 0;
  for (const slot of slots.values()) front = Math.max(front, mean + slot.z);
  const anchor = Math.min(rawAnchor, Math.max(0, total - front));
  const arriving = rawAnchor >= total - front - tune.formationReformDistance;
  // A hero in the block (#143) keeps the soldiers' pace rather than setting it.
  let slowest = Infinity;
  for (const troop of troops) if (!hasUnitFlag(troop.kind, 'hero')) slowest = Math.min(slowest, troop.speed * w.balance.formations[input.formation].speed);
  if (slowest === Infinity) for (const troop of troops) slowest = Math.min(slowest, troop.speed * w.balance.formations[input.formation].speed);
  const lags = new Map<number, number>();
  let waiting = false;
  for (const troop of troops) {
    const memberProgress = Math.max(0, Math.min(total, anchor + mean + slots.get(troop.id)!.z)), lag = memberProgress - projectOnPath(troop, points, lengths);
    lags.set(troop.id, lag);
    if (lag > LAG_TOLERANCE && lag < ABANDONED_LAG) waiting = true;
  }
  const pace = waiting ? slowest * WAITING_PACE : slowest;
  for (const troop of troops) {
    const slot = slots.get(troop.id)!, relative = mean + slot.z, memberProgress = Math.max(0, Math.min(total, anchor + relative));
    troop.marchProgress = { signature: input.signature, offset: relative };
    if (arriving) { goals.set(troop.id, input.destination(troop)); continue; }
    const ahead = profile.at(Math.min(total, memberProgress + tune.routeLookaheadDistance)), clearance = profile.clearanceAt(Math.min(total, memberProgress + tune.routeLookaheadDistance));
    // Slide the block sideways only as far as it takes to keep it inside the free ground.
    const lower = -clearance.right + halfBlock, upper = clearance.left - halfBlock;
    const shift = lower <= upper ? Math.max(lower, Math.min(upper, 0)) : (clearance.left - clearance.right) / 2;
    // Side axis of the formation (to the right of travel) and the route's own normal point opposite ways.
    const target = { x: ahead.point.x + ahead.tangent.z * slot.x + ahead.normal.x * shift, z: ahead.point.z - ahead.tangent.x * slot.x + ahead.normal.z * shift };
    const placed = walkable(target, w.map, w.structures, w.units) ? target : projectWalkable(target, w.map, w.structures, w.units, troop);
    const goal = clearOfCorners(w, placed, ahead.normal, state.columns < input.naturalFiles ? room : cornerRoom);
    goals.set(troop.id, goal);
    caps.set(troop.id, distance(troop, goal) > STRAGGLER_DISTANCE || lags.get(troop.id)! > LAG_TOLERANCE ? Infinity : pace);
  }
  return { goals, caps, columns: state.columns };
}
