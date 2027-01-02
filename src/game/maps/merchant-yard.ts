import { boxCorners, boxDistance, boxOverlapsPolygon, distance, projectSegment, type GroundBox, type Point } from '../core';
import type { MapDefinition } from './maps';
import { FENCE_PREFIX, fenceToward, merchantFence, type FenceRules } from './merchant-fence';
import type { Obstacle } from './obstacles';

/**
 * The yard of Kingdom's trading post, on a Map that gives it one (ADR 0016, docs/trading-post-fence.md): a fenced square in place of the round
 * safe area, with gates and a path that the Caravans follow. All points are in Map metres, each one that a marker in the level can carry.
 */
export interface MerchantYard {
  /** Its four corners, in order round it. */
  outline: Point[];
  /** The middles of its gates, on the outline: gaps in the fence as wide as an opening. */
  gates: Point[];
  /** The Caravans' path, in order from one gate to another. */
  path: Point[];
  /** Where on the path a Caravan stops to sell, beside the building. */
  sellingSpot: Point;
}
/** The merchant of a World's Map: with a `yard` its inside is the safe area, and `radius` means nothing. Only `kingdomLayout` sets it. */
export type MerchantGround = Point & { radius: number; yard?: MerchantYard };

/** How far (m) the points of gates, path ends and selling spot may lie from the line they belong on: they are put there by hand. */
export const YARD_SLACK = 2;
/** How far (m) outside a gate a Caravan's line begins and ends. */
export const YARD_STUB = 2;
const TURN = 2 * Math.PI;

export interface YardSide { from: Point; to: Point; length: number; /** Along the side, and out of the yard. */ along: Point; out: Point }
export interface YardGate { at: Point; side: YardSide; index: number; /** Metres from the start of its side. */ on: number; /** How far off the outline it was given. */ off: number }
/** A line of points with the metres from its start to each. */
export interface YardLine { points: Point[]; marks: number[]; length: number }
export interface YardGround {
  sides: YardSide[]; gates: YardGate[];
  /** The gates at the start and the end of the path. */
  ends: [YardGate, YardGate];
  /** The path from gate to gate with `YARD_STUB` metres of open ground before and after it. */
  line: YardLine;
  /** Metres along the line at which a Caravan sells. */
  sell: number;
}

const nearest = <T>(list: readonly T[], gap: (item: T) => number): T => list.reduce((best, item) => gap(item) < gap(best) ? item : best);

export function yardSides({ outline }: MerchantYard): YardSide[] {
  const middle = { x: outline.reduce((s, p) => s + p.x, 0) / outline.length, z: outline.reduce((s, p) => s + p.z, 0) / outline.length };
  return outline.map((from, i) => {
    const to = outline[(i + 1) % outline.length], length = distance(from, to) || 1, along = { x: (to.x - from.x) / length, z: (to.z - from.z) / length };
    const turned = (middle.x - from.x) * along.z - (middle.z - from.z) * along.x > 0 ? -1 : 1;
    return { from, to, length, along, out: { x: along.z * turned, z: -along.x * turned } };
  });
}
/** A gate, brought onto the side of the outline nearest to it. */
function gateOn(sides: readonly YardSide[], p: Point): YardGate {
  const gap = (side: YardSide) => distance(p, projectSegment(p, side.from, side.to)), side = nearest(sides, gap), at = projectSegment(p, side.from, side.to);
  return { at, side, index: sides.indexOf(side), on: distance(side.from, at), off: gap(side) };
}
export function yardLine(points: Point[]): YardLine {
  const marks = [0];
  for (let i = 1; i < points.length; i++) marks.push(marks[i - 1] + distance(points[i - 1], points[i]));
  return { points, marks, length: marks[marks.length - 1] };
}
/** The point `s` metres along a line. */
export function lineAt({ points, marks, length }: YardLine, s: number): Point {
  const at = Math.max(0, Math.min(length, s));
  let i = 1;
  while (i < points.length - 1 && marks[i] < at) i++;
  const part = (at - marks[i - 1]) / (marks[i] - marks[i - 1] || 1);
  return { x: points[i - 1].x + (points[i].x - points[i - 1].x) * part, z: points[i - 1].z + (points[i].z - points[i - 1].z) * part };
}
/** The metres along a line at which it comes nearest to p, between `from` and `to`. */
export function lineNearest(line: YardLine, p: Point, from = 0, to = line.length): number {
  let best = Math.max(0, from), gap = distance(p, lineAt(line, best));
  const look = (s: number) => { const d = distance(p, lineAt(line, s)); if (d < gap) { gap = d; best = s; } };
  for (let i = 1; i < line.points.length; i++) look(Math.max(from, Math.min(to, line.marks[i - 1] + distance(line.points[i - 1], projectSegment(p, line.points[i - 1], line.points[i])))));
  look(to);
  return best;
}
/** The unit vector along a line at `s`, in the direction it is walked (1 or -1), smoothed over its corners. */
export function lineHeading(line: YardLine, s: number, direction: number): Point {
  const a = lineAt(line, s - 0.75), b = lineAt(line, s + 0.75), length = distance(a, b) || 1;
  return { x: (b.x - a.x) / length * direction, z: (b.z - a.z) / length * direction };
}
/** The point `lane` metres to the right of one who walks the line at `s`. */
export function lanePoint(line: YardLine, s: number, direction: number, lane: number): Point {
  const p = lineAt(line, s), heading = lineHeading(line, s, direction);
  return { x: p.x - heading.z * lane, z: p.z + heading.x * lane };
}

const grounds = new WeakMap<MerchantYard, YardGround>();
/** The yard's sides, gates and line, with each point brought onto the line it belongs on. Kept for each yard: it never changes. */
export function yardGround(yard: MerchantYard): YardGround {
  const known = grounds.get(yard);
  if (known) return known;
  const sides = yardSides(yard), gates = yard.gates.map(p => gateOn(sides, p)), { path } = yard;
  const ends = [path[0], path[path.length - 1]].map(p => nearest(gates, gate => distance(gate.at, p))) as [YardGate, YardGate];
  const stub = ({ at, side }: YardGate): Point => ({ x: at.x + side.out.x * YARD_STUB, z: at.z + side.out.z * YARD_STUB });
  const line = yardLine([stub(ends[0]), ends[0].at, ...path.slice(1, -1), ends[1].at, stub(ends[1])]);
  const ground = { sides, gates, ends, line, sell: lineNearest(line, yard.sellingSpot) };
  grounds.set(yard, ground);
  return ground;
}

// ---- The fence ----

/**
 * The fence of a yard: along each side in order, straight runs between its corners and its gates, in pieces of at most `piece` metres.
 * Ids count the runs all the way round and the pieces of each: `merchant-fence-<run>-<piece>`.
 */
export function yardFence(yard: MerchantYard, rules: FenceRules): Obstacle[] {
  const { sides, gates } = yardGround(yard), pieces: Obstacle[] = [];
  let run = 0;
  sides.forEach((side, index) => {
    const own = gates.filter(gate => gate.index === index).sort((a, b) => a.on - b.on);
    const starts = [0, ...own.map(gate => gate.on + rules.opening / 2)], stops = [...own.map(gate => gate.on - rules.opening / 2), side.length];
    starts.forEach((from, i) => {
      const length = stops[i] - from;
      if (length <= 1e-6) return;
      const count = Math.ceil(length / rules.piece - 1e-9), step = length / count;
      for (let k = 0; k < count; k++) {
        const at = from + (k + 0.5) * step;
        pieces.push({ id: `${FENCE_PREFIX}${run}-${k}`, shape: 'box', x: side.from.x + side.along.x * at, z: side.from.z + side.along.z * at, hx: step / 2, hz: rules.thickness / 2, yaw: (Math.atan2(side.along.z, side.along.x) + TURN) % TURN });
      }
      run++;
    });
  });
  return pieces;
}
/** The fence of a Map's trading post in a Kingdom match, whichever it has: straight round its yard, or on the rim of the round safe area. `rules` is Balance `kingdom.trade`. */
export function kingdomFence(map: Pick<MapDefinition, 'merchant' | 'kingdomMerchant' | 'kingdomFenceOpenings' | 'kingdomYard' | 'territories'>, rules: { safeRadius: number; fence: FenceRules }): Obstacle[] {
  if (map.kingdomYard) return yardFence(map.kingdomYard, rules.fence);
  const { x, z } = map.kingdomMerchant ?? map.merchant;
  return merchantFence({ x, z, radius: rules.safeRadius }, fenceToward(map, map.territories.map(t => t.base)), rules.fence);
}

// ---- The safe area ----

/** Whether p is inside the outline. */
export const inYard = (yard: MerchantYard, p: Point) => yardGround(yard).sides.every(({ from, out }) => (p.x - from.x) * out.x + (p.z - from.z) * out.z < 0);
/** How far p is from the outline, inside it or out. */
export const yardEdge = (yard: MerchantYard, p: Point) => Math.min(...yardGround(yard).sides.map(({ from, to }) => distance(p, projectSegment(p, from, to))));
/** Whether p is in the merchant's safe area. */
export const inSafeArea = (merchant: MerchantGround, p: Point) => merchant.yard ? inYard(merchant.yard, p) : distance(p, merchant) < merchant.radius;
/** How far p is from the merchant's safe area; 0 inside it. */
export const safeAreaGap = (merchant: MerchantGround, p: Point) => merchant.yard ? inYard(merchant.yard, p) ? 0 : yardEdge(merchant.yard, p) : Math.max(0, distance(p, merchant) - merchant.radius);
/** Whether a box comes nearer than `room` to the merchant's safe area. */
export function nearSafeArea(merchant: MerchantGround, box: GroundBox, room: number): boolean {
  const { yard } = merchant;
  if (!yard) return boxDistance(merchant, box) < merchant.radius + room;
  return boxOverlapsPolygon(box, yard.outline) || yard.outline.some(p => boxDistance(p, box) < room) || boxCorners(box).some(p => yardEdge(yard, p) < room);
}
/** Whether the straight way from a to b leads through the yard: past one of its sides, or from one point of the outline to another. */
export function crossesYard(yard: MerchantYard, a: Point, b: Point): boolean {
  const turn = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  return inYard(yard, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }) || yardGround(yard).sides.some(({ from, to }) => turn(a, b, from) * turn(a, b, to) < 0 && turn(from, to, a) * turn(from, to, b) < 0);
}
