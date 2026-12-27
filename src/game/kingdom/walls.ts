import { boxDistance, boxOnBlockedGround, clearRoute, distance, hasBody, home, placeBeside, spawn, type ActionRefusal, type GroundBox, type Point, type Unit, type World } from '../core';
import { refreshStats, statsFor } from '../units';
import { buildersFor, inTheWay, kingdomRefusal, lookersFor } from './build';
import { bareMap, siteWork, treesToFell } from './trees';
import { beginPlan } from './plan';
import { defenceDefinition, round3, roundPoint, type Material } from './defences';
import { along, defenceNeeds, enemiesIn, joints, offMap, offset, onPlace, facingIn, snapLine, uneven, wallClashes } from './defence-site';
import { sendTo } from './work';
import { groundInSight } from './knowledge';
import type { Shape } from './preview';

/** Walls drawn as a line (ADR 0016): pieces of at most 8 m, each a Unit of its own. All or nothing; `wallRefusal` only reads. */

/** Length of the slices a line is tested in against the ground. */
const SLICE = 0.5;

interface WallPlan { unseen: boolean; from: Point; to: Point; material: Material; pieces: GroundBox[]; length: number; price: { gold: number; wood: number; ore: number } }

/**
 * Where the line meets blocked ground, trees not counted, which are felled: only its ends may. An end that runs on into solid rock, cliff or deep water is cut off half a metre
 * or so inside it, so that no piece is built where nobody can work on it. Returns the stretch kept, or the point that is in the way.
 */
function ground(w: World, from: Point, axis: Point, yaw: number, length: number): { start: number; end: number } | Point {
  const count = Math.max(1, Math.ceil(length / SLICE)), step = length / count, halfDepth = w.balance.kingdom.walls.thickness / 2, bare = bareMap(w);
  const slice = (i: number): GroundBox => ({ ...offset(from, axis, (i + 0.5) * step), halfWidth: step / 2, halfDepth, yaw });
  const blocked = Array.from({ length: count }, (_, i) => boxOnBlockedGround(slice(i), bare));
  const first = blocked.indexOf(false), last = blocked.lastIndexOf(false);
  if (first < 0) return slice(Math.floor(count / 2));
  const middle = blocked.indexOf(true, first);
  if (middle >= 0 && middle < last) return slice(middle);
  /** Blocked right across: nothing gets round the end of a wall that reaches here. */
  const solid = (i: number) => { const box = slice(i); return [-1, -0.5, 0, 0.5, 1].every(side => boxOnBlockedGround({ x: box.x + Math.sin(yaw) * side * halfDepth, z: box.z + Math.cos(yaw) * side * halfDepth, halfWidth: step / 2, halfDepth: 0.01, yaw }, bare)); };
  let start = 0, end = length;
  for (let i = first - 1; i >= 0; i--) if (solid(i)) { start = Math.max(0, (i - 1) * step); break; }
  for (let i = last + 1; i < count; i++) if (solid(i)) { end = Math.min(length, (i + 2) * step); break; }
  return { start, end };
}

function assess(w: World, seat: number, rawFrom: unknown, rawTo: unknown, rawMaterial: unknown, shape?: Shape): WallPlan | ActionRefusal {
  if (!w.kingdom) return kingdomRefusal('not-kingdom');
  const isPoint = (p: unknown): p is Point => !!p && typeof p === 'object' && Number.isFinite((p as Point).x) && Number.isFinite((p as Point).z);
  if (!isPoint(rawFrom) || !isPoint(rawTo)) return kingdomRefusal('invalid');
  const material = defenceNeeds(w, seat, rawMaterial);
  if (typeof material !== 'string') return material;
  const rules = w.balance.kingdom.walls, places = joints(w, seat);
  const from = snapLine(w, seat, { x: rawFrom.x, z: rawFrom.z }, places), to = snapLine(w, seat, { x: rawTo.x, z: rawTo.z }, places);
  const whole = distance(from, to);
  if (whole < rules.minLength - 1e-6) return kingdomRefusal('too-short');
  if (whole > rules.maxLength + 1e-6) return kingdomRefusal('too-long');
  const axis = { x: (to.x - from.x) / whole, z: (to.z - from.z) / whole }, yaw = Math.atan2(-axis.z, axis.x);
  const halfDepth = rules.thickness / 2;
  if (offMap(w, { ...offset(from, axis, whole / 2), halfWidth: whole / 2, halfDepth, yaw })) return kingdomRefusal('off-map');
  const kept = ground(w, from, axis, yaw, whole);
  if (!('start' in kept)) return inTheWay('rock', roundPoint(kept));
  const length = kept.end - kept.start, count = Math.max(1, Math.ceil(length / rules.pieceLength - 1e-6)), each = length / count;
  const { price } = rules[material], player = w.players[seat];
  const cost = { gold: price.gold * length, wood: price.wood * length, ore: price.ore * length };
  const pieceAt = (i: number): GroundBox => {
    const centre = roundPoint(offset(from, axis, kept.start + each * (i + 0.5)));
    // Rounded up, so that neighbours never leave a seam between them.
    return { ...centre, halfWidth: Math.ceil(each / 2 * 1000 - 1e-6) / 1000, halfDepth, yaw: facingIn(yaw, centre, home(w, seat).base) };
  };
  if (shape) Object.assign(shape, { boxes: Array.from({ length: count }, (_, i) => ({ ...pieceAt(i), kind: defenceDefinition('wall', material)!.kind })), price: cost });
  if (player.gold < cost.gold || player.wood < cost.wood || player.ore < cost.ore) {
    return kingdomRefusal('cost', `Need ${Math.ceil(cost.gold)} gold, ${Math.ceil(cost.wood)} wood and ${Math.ceil(cost.ore)} ore`);
  }
  const pieces: GroundBox[] = [];
  for (let i = 0; i < count; i++) {
    const box = pieceAt(i), centre = { x: box.x, z: box.z };
    if (offMap(w, box)) return kingdomRefusal('off-map', undefined, centre);
    const covered = onPlace(w, box) ?? (wallClashes(w, seat, box) && inTheWay('building'));
    if (covered) return { ...covered, at: centre };
    const reason = uneven(w, box) ? 'uneven' : enemiesIn(w, seat, box) ? 'units-in-the-way' : undefined;
    if (reason) return kingdomRefusal(reason, undefined, centre);
    pieces.push(box);
  }
  return { unseen: pieces.some(box => !groundInSight(w, seat, box)), from, to, material, pieces, length, price: cost };
}

export function wallRefusal(w: World, seat: number, from: unknown, to: unknown, material?: unknown, shape?: Shape): ActionRefusal | null {
  const found = assess(w, seat, from, to, material, shape);
  if (shape && !('reason' in found)) shape.unseen = found.unseen;
  return 'reason' in found ? found : null;
}

/** A body left inside new walls goes out on the side it was on (on the line: the side toward home), or to the nearest free ground. */
function clearBodies(w: World, seat: number, pieces: readonly GroundBox[]) {
  const alliance = w.players[seat].alliance;
  for (const unit of w.units) {
    if (!hasBody(unit) || w.players[unit.team]?.alliance !== alliance) continue;
    const radius = statsFor(w, unit.kind).radius, box = pieces.find(piece => boxDistance(unit, piece) < radius);
    if (!box) continue;
    const axis = along(box.yaw), normal = { x: Math.sin(box.yaw), z: Math.cos(box.yaw) };
    const sideOf = (p: Point) => (p.x - box.x) * normal.x + (p.z - box.z) * normal.z;
    const side = Math.sign(sideOf(unit)) || Math.sign(sideOf(home(w, unit.team).base)) || 1;
    const on = offset(box, axis, (unit.x - box.x) * axis.x + (unit.z - box.z) * axis.z);
    placeBeside(w, unit, offset(on, normal, side * (box.halfDepth + radius + 0.1)), offset(on, normal, side * (box.halfDepth + radius + 2)));
    clearRoute(unit); unit.commitment = undefined; unit.goal = { x: unit.x, z: unit.z };
  }
}

/** Places the line as unfinished pieces, takes its price and gives the pieces to the builders, from the end nearest them. */
export function buildWall(w: World, seat: number, from: unknown, to: unknown, material?: unknown, ids?: readonly number[], looked?: boolean): boolean {
  const found = assess(w, seat, from, to, material);
  if ('reason' in found) return false;
  const { pieces, price } = found, balance = w.balance.kingdom, player = w.players[seat];
  if (found.unseen && !looked) {
    // Planned as a whole line (plan.ts).
    beginPlan(w, lookersFor(w, seat, ids, found.from), { building: 'wall', material: found.material, from: found.from, to: found.to }, ids);
    return true;
  }
  const definition = defenceDefinition('wall', found.material)!;
  player.gold -= price.gold; player.wood -= price.wood; player.ore -= price.ore;
  const trees = treesToFell(w, seat, pieces);
  const built: Unit[] = pieces.map((box, i) => {
    const piece = spawn(w, seat, definition.kind, { x: box.x, z: box.z }, -1);
    piece.footprint = { halfWidth: box.halfWidth, halfDepth: box.halfDepth, yaw: box.yaw };
    piece.facing = box.yaw;
    piece.build = { done: 0, ...siteWork(w, balance.walls[found.material].work, trees[i]), paid: { gold: price.gold / pieces.length, wood: price.wood / pieces.length, ore: price.ore / pieces.length } };
    return piece;
  });
  // A piece's health goes by its length, which refreshStats reads from its footprint.
  refreshStats(w, seat);
  for (const piece of built) piece.hp = piece.maxHp * balance.unfinishedHealth;
  clearBodies(w, seat, pieces);
  const first = built[0], last = built[built.length - 1];
  const nearestEnd = (u: Point) => Math.min(distance(u, first), distance(u, last));
  const workers = buildersFor(w, seat, ids, nearestEnd);
  if (workers.length && distance(workers[0], last) < distance(workers[0], first)) built.reverse();
  // Each takes a piece; when it is done he goes on to the nearest one nobody has, which is the next along the line.
  workers.forEach((worker, i) => sendTo(worker, built[i % built.length], ids, looked));
  return true;
}
