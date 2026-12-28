import { BALANCES } from '../balance';
import { bodyFits, connectedOnMap, distance, walkableGround, type Point } from '../core';
import { statsFor } from '../units';
import type { MapDefinition } from './maps';
import { inYard, lanePoint, lineAt, yardEdge, yardFence, yardGround, yardSides, YARD_SLACK, type MerchantYard } from './merchant-yard';
import { obstaclePolygon } from './obstacles';

/** Checking the yard a Map gives Kingdom's trading post (docs/trading-post-fence.md), by the default Balance. */

/** The shortest and longest a side may be, in metres. */
export const YARD_SIDE = { least: 12, most: 80 };
/** The building (8 by 6 m) turned any way reaches this far from its middle: it keeps so far from the outline and from the middle of the path. */
export const POST_REACH = 5;
/** The farthest the selling spot may be from the middle of the building. */
export const SELLING_REACH = 10;

const fmt = (p: Point) => `(${+p.x.toFixed(2)}, ${+p.z.toFixed(2)})`;
const metres = (n: number) => `${+n.toFixed(1)} m`;
/** Half the width of the ground two Caravans need to pass each other on the path. */
const halfPath = () => BALANCES.default.kingdom.trade.yard.lane + statsFor(BALANCES.default, 'caravan').radius;

/** What is wrong with the yard, each with the places it is about; nothing when it can be used. Reads the Map's own ground, not an obstacles file. */
export function checkYard(map: MapDefinition, yard: MerchantYard): { message: string; at: Point[] }[] {
  const problems: { message: string; at: Point[] }[] = [], bad = (message: string, ...at: Point[]) => { problems.push({ message, at }); };
  const { fence } = BALANCES.default.kingdom.trade, body = statsFor(BALANCES.default, 'caravan').radius, { outline, gates, path, sellingSpot } = yard;
  const { x, z } = map.kingdomMerchant ?? map.merchant, post = { x, z };
  if (map.kingdomFenceOpenings) bad('kingdomYard and kingdomFenceOpenings cannot stand together: the trading post has a yard with gates or a round fence with openings', post);
  if (outline.length !== 4) bad(`The outline of the Kingdom yard has ${outline.length} corners; it needs four, in order round it`, ...outline);
  if (gates.length < 2) bad(`The Kingdom yard has ${gates.length} gate${gates.length === 1 ? '' : 's'}; its path needs two`, ...gates);
  if (path.length < 2) bad(`The path of the Kingdom yard has ${path.length} point${path.length === 1 ? '' : 's'}; it needs at least one at each of two gates`, ...path);
  if (problems.length) return problems;

  // The outline: each corner turns the same way.
  const turns = outline.map((a, i) => { const b = outline[(i + 1) % 4], c = outline[(i + 2) % 4]; return (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x); });
  if (!(turns.every(turn => turn > 1e-6) || turns.every(turn => turn < -1e-6))) { bad(`The outline of the Kingdom yard crosses itself or bends inward: its corners ${outline.map(fmt).join(', ')} must go round it in order`, ...outline); return problems; }
  for (const { from, to, length } of yardSides(yard)) if (length < YARD_SIDE.least || length > YARD_SIDE.most) bad(`The side of the Kingdom yard from ${fmt(from)} to ${fmt(to)} is ${metres(length)} long; it must be ${YARD_SIDE.least} to ${YARD_SIDE.most} m`, from, to);
  if (problems.length) return problems;

  const ground = yardGround(yard), { line, sell } = ground;
  if (!inYard(yard, post) || yardEdge(yard, post) < POST_REACH) bad(`The Kingdom trading post at ${fmt(post)} is ${inYard(yard, post) ? `${metres(yardEdge(yard, post))} from the outline of its yard: its building needs ${POST_REACH} m` : 'not inside its yard'}`, post);
  ground.gates.forEach((gate, i) => {
    const given = gates[i];
    if (gate.off > YARD_SLACK) bad(`Gate ${i} of the Kingdom yard at ${fmt(given)} is ${metres(gate.off)} from the outline, not on it (give or take ${YARD_SLACK} m)`, given);
    else if (Math.min(gate.on, gate.side.length - gate.on) < fence.opening / 2 - 1e-6) bad(`Gate ${i} of the Kingdom yard at ${fmt(given)} is ${metres(Math.min(gate.on, gate.side.length - gate.on))} from a corner: a gate is ${fence.opening} m wide and must lie on one side`, given);
    ground.gates.slice(i + 1).forEach((other, k) => {
      if (gate.index === other.index && Math.abs(gate.on - other.on) < fence.opening - 1e-6) bad(`Gates ${i} at ${fmt(given)} and ${i + 1 + k} at ${fmt(gates[i + 1 + k])} of the Kingdom yard overlap: their middles are ${metres(Math.abs(gate.on - other.on))} apart and each is ${fence.opening} m wide`, given, gates[i + 1 + k]);
    });
  });
  for (const [what, p, gate] of [['starts', path[0], ground.ends[0]], ['ends', path[path.length - 1], ground.ends[1]]] as const) if (distance(p, gate.at) > YARD_SLACK) bad(`The path of the Kingdom yard ${what} at ${fmt(p)}, ${metres(distance(p, gate.at))} from the nearest gate, not at one (give or take ${YARD_SLACK} m)`, p);
  if (ground.ends[0] === ground.ends[1]) bad(`The path of the Kingdom yard starts and ends at the same gate at ${fmt(ground.ends[0].at)}: it must lead from one gate to another`, path[0]);
  path.slice(1, -1).forEach((p, i) => { if (!inYard(yard, p)) bad(`Point ${i + 1} of the path of the Kingdom yard at ${fmt(p)} is outside the yard`, p); });
  const stop = lineAt(line, sell);
  if (distance(sellingSpot, stop) > YARD_SLACK) bad(`The selling spot of the Kingdom yard at ${fmt(sellingSpot)} is ${metres(distance(sellingSpot, stop))} from the path, not on it (give or take ${YARD_SLACK} m)`, sellingSpot);
  else if (distance(stop, post) > SELLING_REACH) bad(`The selling spot of the Kingdom yard at ${fmt(sellingSpot)} is ${metres(distance(stop, post))} from the trading post at ${fmt(post)}: it must be beside it, no more than ${SELLING_REACH} m away`, sellingSpot);
  else if (!inYard(yard, stop) || yardEdge(yard, stop) < YARD_SLACK) bad(`The selling spot of the Kingdom yard at ${fmt(sellingSpot)} is in a gate: it must be ${YARD_SLACK} m or more inside the yard`, sellingSpot);
  for (let s = 0; s <= line.length; s += 0.5) if (distance(lineAt(line, s), post) < POST_REACH) { bad(`The path of the Kingdom yard passes ${metres(distance(lineAt(line, s), post))} from the middle of the trading post at ${fmt(lineAt(line, s))}: its building needs ${POST_REACH} m`, lineAt(line, s)); break; }
  if (problems.length) return problems;

  // The ground. What an obstacles file has baked in, as the fence itself, does not count against the yard as a whole, but against its path.
  const open = { ...map, obstacles: [] }, [a, b, c, d] = outline, blocked: Point[] = [], steps = Math.ceil(Math.max(...yardSides(yard).map(side => side.length)));
  for (let i = 0; i <= steps; i++) for (let k = 0; k <= steps; k++) {
    const u = i / steps, v = k / steps, p = { x: (a.x * (1 - u) + b.x * u) * (1 - v) + (d.x * (1 - u) + c.x * u) * v, z: (a.z * (1 - u) + b.z * u) * (1 - v) + (d.z * (1 - u) + c.z * u) * v };
    if (!walkableGround(p, open)) blocked.push(p);
  }
  if (blocked.length) { bad(`The Kingdom yard stands on blocked ground at ${fmt(blocked[0])} (a cliff, deep water, or outside the Map)`, ...blocked); return problems; }
  // As in a Kingdom match: no Gates, gate walls or Structure Sites, but the fence.
  const fenced: MapDefinition = { ...map, fortifications: undefined, gates: [], territories: map.territories.map(t => ({ ...t, structures: [] })), obstacles: [...map.obstacles, ...yardFence(yard, fence).map(obstaclePolygon)] };
  const { lane } = BALANCES.default.kingdom.trade.yard;
  for (let s = 0; s <= line.length; s += 0.5) for (const side of [lane, 0, -lane]) {
    const p = lanePoint(line, s, 1, side);
    if (!problems.length && !bodyFits(p, body, fenced, [], [])) bad(`The path of the Kingdom yard is too narrow or blocked at ${fmt(p)}: two Caravans must be able to pass there (${metres(2 * halfPath())})`, p);
  }
  if (problems.length) return problems;
  const mouths = [lineAt(line, 0), lineAt(line, line.length)];
  for (const t of map.territories) if (!mouths.some(p => connectedOnMap(t.base, p, fenced))) bad(`A Caravan from the base of Territory ${t.site} at ${fmt(t.base)} cannot reach a gate of the Kingdom yard at ${fmt(ground.ends[0].at)} or ${fmt(ground.ends[1].at)}`, t.base, ground.ends[0].at);
  return problems;
}

/** The ground of the Caravans' path that no obstacle may stand on, a stretch at a time; none on a Map without a yard. */
export function yardKeepouts(map: MapDefinition): { polygon: Point[] }[] {
  if (!map.kingdomYard) return [];
  const { points } = yardGround(map.kingdomYard).line, half = halfPath();
  return points.slice(1).flatMap((b, i) => {
    const a = points[i], length = distance(a, b);
    if (!length) return [];
    const n = { x: -(b.z - a.z) / length * half, z: (b.x - a.x) / length * half };
    return [{ polygon: [{ x: a.x + n.x, z: a.z + n.z }, { x: b.x + n.x, z: b.z + n.z }, { x: b.x - n.x, z: b.z - n.z }, { x: a.x - n.x, z: a.z - n.z }] }];
  });
}
