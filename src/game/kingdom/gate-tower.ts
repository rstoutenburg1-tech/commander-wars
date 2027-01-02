import { allied, boxDistance, clearRoute, distance, hasBody, home, placeUnit, spawn, stationUnit, bodyFits, boxOnBlockedGround, walkGrid, type ActionRefusal, type GroundBox, type Point, type Unit, type World } from '../core';
import { refreshStats, statsFor } from '../units';
import { buildersFor, inTheWay, kingdomRefusal, lookersFor, outOfReach } from './build';
import { bareMap, shareLeft, siteWork, treesToFell } from './trees';
import { beginPlan } from './plan';
import { defenceDefinition, isDefenceRole, isGate, isWall, roundPoint, type DefenceRole, type Material } from './defences';
import { along, boxOf, buildings, defenceNeeds, enemiesIn, joinerClashes, joints, offMap, offset, onPlace, facingIn, snap, uneven } from './defence-site';
import { removeBuilding } from './demolish';
import { resettle } from './towers';
import { groundInSight, inView, knownUnits } from './knowledge';
import { sendTo } from './work';
import type { Shape } from './preview';

/** Placing a Gate, on a wall line or by itself, and a Tower (ADR 0016). `joinerRefusal` only reads. */

/** A piece of wall left shorter than this beside a Gate is not worth keeping: no body gets through such a gap. */
const STUB = 0.05;

interface Cut { piece: Unit; keep?: { at: Point; halfWidth: number } }
interface Plan { unseen: boolean; role: DefenceRole; material: Material; box: GroundBox; cuts: Cut[] }

/** The own wall pieces on the line of `piece`, as metres along it from its middle. */
function lineOf(w: World, seat: number, piece: Unit) {
  const base = boxOf(piece), axis = along(base.yaw), normal = { x: -axis.z, z: axis.x };
  return buildings(w).filter(u => u.team === seat && isWall(u)).flatMap(u => {
    const box = boxOf(u), dx = u.x - piece.x, dz = u.z - piece.z;
    if (Math.abs(Math.sin(box.yaw - base.yaw)) > 0.01 || Math.abs(dx * normal.x + dz * normal.z) > 0.1) return [];
    const at = dx * axis.x + dz * axis.z;
    return [{ unit: u, from: at - box.halfWidth, to: at + box.halfWidth }];
  }).sort((a, b) => a.from - b.from);
}

/**
 * Where a Gate dropped on a wall goes: only an own piece that runs under or right beside the pressed point (`walls.snap` of its line) takes it,
 * on that line and at its angle. Its middle stays at the pressed point, moved at most `gates.slide` metres along the wall to stay within the
 * unbroken stretch, to leave no stub too short to be a wall, or to meet the wall on the far side of a hole. Pressed at the end of a wall it
 * carries the wall on. The pieces under it are removed or cut back.
 */
function onWall(w: World, seat: number, point: Point): { box: Omit<GroundBox, 'halfDepth'>; cuts: Cut[] } | undefined {
  const { gates: rules, walls } = w.balance.kingdom, half = rules.width / 2;
  const near = buildings(w).filter(u => u.team === seat && isWall(u) && boxDistance(point, boxOf(u)) <= walls.snap)
    .sort((a, b) => boxDistance(point, boxOf(a)) - boxDistance(point, boxOf(b)) || a.id - b.id)[0];
  if (!near) return undefined;
  const yaw = boxOf(near).yaw, axis = along(yaw), line = lineOf(w, seat, near);
  let low = -near.footprint!.halfWidth, high = near.footprint!.halfWidth;
  // The pieces that carry on from this one with no break.
  for (let grown = true; grown;) {
    grown = false;
    for (const part of line) if (part.from <= high + 0.05 && part.to >= low - 0.05 && (part.from < low || part.to > high)) { low = Math.min(low, part.from); high = Math.max(high, part.to); grown = true; }
  }
  const wanted = (point.x - near.x) * axis.x + (point.z - near.z) * axis.z;
  let at = wanted;
  const move = (to: number) => { if (Math.abs(to - wanted) <= rules.slide) at = to; };
  // Pressed at an end (the last metre of it, or past it) the Gate stays where it was pressed and carries the wall on.
  if (high - low >= rules.width) { if (wanted > low + 1 && wanted < high - 1) move(Math.min(high - half, Math.max(low + half, wanted))); }
  else move((low + high) / 2);
  // A stub too short to be a wall is taken in.
  if (at - half > low && at - half - low < walls.minLength) move(low + half);
  if (at + half < high && high - at - half < walls.minLength) move(high - half);
  // A hole is filled to the wall on its far side.
  for (const part of line) {
    if (part.from > high + 0.05 && part.from > at + half && part.from - at - half <= walls.snap) move(part.from - half);
    else if (part.to < low - 0.05 && part.to < at - half && at - half - part.to <= walls.snap) move(part.to + half);
  }
  const cuts: Cut[] = [];
  for (const part of line) {
    if (Math.min(part.to, at + half) - Math.max(part.from, at - half) <= STUB) continue;
    const left = at - half - part.from, right = part.to - (at + half);
    const [from, to] = left >= right ? [part.from, at - half] : [at + half, part.to];
    cuts.push({ piece: part.unit, keep: to - from > STUB ? { at: roundPoint(offset(near, axis, (from + to) / 2)), halfWidth: Math.ceil((to - from) / 2 * 1000 - 1e-6) / 1000 } : undefined });
  }
  return { box: { ...roundPoint(offset(near, axis, at)), halfWidth: half, yaw }, cuts };
}

function assess(w: World, seat: number, role: DefenceRole, rawPoint: unknown, rawYaw: unknown, rawMaterial: unknown, shape?: Shape): Plan | ActionRefusal {
  if (!w.kingdom) return kingdomRefusal('not-kingdom');
  const p = rawPoint as Point | undefined, given = rawYaw ?? 0;
  if (!p || typeof p !== 'object' || !Number.isFinite(p.x) || !Number.isFinite(p.z) || typeof given !== 'number' || !Number.isFinite(given)) return kingdomRefusal('invalid');
  const material = defenceNeeds(w, seat, rawMaterial);
  if (typeof material !== 'string') return material;
  const rules = w.balance.kingdom, halfDepth = rules.walls.thickness / 2, player = w.players[seat];
  const { cost } = (role === 'gate' ? rules.gates : rules.towers)[material];
  if (player.gold < cost.gold || player.wood < cost.wood || player.ore < cost.ore) return kingdomRefusal('cost', `Need ${cost.gold} gold, ${cost.wood} wood and ${cost.ore} ore`);
  let box: GroundBox, cuts: Cut[] = [];
  if (role === 'gate') {
    const found = onWall(w, seat, p);
    cuts = found?.cuts ?? [];
    const at = found?.box ?? { ...roundPoint(p), halfWidth: rules.gates.width / 2, yaw: given };
    box = { x: at.x, z: at.z, halfWidth: at.halfWidth, halfDepth, yaw: facingIn(at.yaw, at, home(w, seat).base) };
  } else {
    const at = roundPoint(snap(w, { x: p.x, z: p.z }, joints(w, seat)));
    box = { ...at, halfWidth: rules.towers.size / 2, halfDepth: rules.towers.size / 2, yaw: facingIn(given, at, home(w, seat).base) };
  }
  if (offMap(w, box)) return kingdomRefusal('off-map');
  if (shape) Object.assign(shape, { boxes: [{ ...box, kind: defenceDefinition(role, material)!.kind }], price: cost });
  const replaced = new Set(cuts.map(cut => cut.piece));
  const covered = onPlace(w, box);
  if (covered) return covered;
  if (boxOnBlockedGround(box, bareMap(w))) return inTheWay('rock');
  const clash = joinerClashes(w, seat, box, role as 'gate' | 'tower', replaced);
  if (clash) return inTheWay('building', clash);
  if (uneven(w, box)) return kingdomRefusal('uneven');
  if (enemiesIn(w, seat, box)) return kingdomRefusal('units-in-the-way');
  const felled = treesToFell(w, seat, [box])[0], shut = felled.length && outOfReach(w, box, felled, () => walkGrid(w.map, w.structures, knownUnits(w, seat)));
  if (shut) return shut;
  return { unseen: !groundInSight(w, seat, box), role, material, box, cuts };
}

export function joinerRefusal(w: World, seat: number, role: DefenceRole, point: unknown, yaw?: unknown, material?: unknown, shape?: Shape): ActionRefusal | null {
  const found = assess(w, seat, role, point, yaw, material, shape);
  if (shape && !('reason' in found)) shape.unseen = found.unseen;
  return 'reason' in found ? found : null;
}

/**
 * What would destroy a finished Gate breaks its doors instead (ADR 0016, "Forced open"): the Unit stays, marked `forced`, with 1 health (every rule reads a Unit
 * with none as gone), and its passage is open to all. Whoever was going for it lets it go, as if it had fallen.
 */
export function forceOpen(w: World, gate: Unit) {
  gate.hp = 1;
  gate.forced = true;
  const entry = w.gates.find(g => g.id === gate.id);
  if (entry) entry.open = true;
  letGo(w, gate, () => true);
}

/** Those of the teams `who` accepts who were going for this Gate let it go. */
function letGo(w: World, gate: Unit, who: (team: number) => boolean) {
  for (const u of w.units) {
    if (u.target === gate.id && who(u.team)) u.target = undefined;
    if (u.autoTarget === gate.id && who(u.team)) u.autoTarget = undefined;
  }
  for (const r of w.regiments) if (r.target === gate.id && who(r.team)) r.target = undefined;
}

/** A team that remembered an enemy Gate as whole may have ordered an Attack on it since it was forced: seeing it forced ends the order, as if it had fallen. */
export function dropForcedTargets(w: World) {
  for (const gate of w.units) if (gate.forced && gate.hp > 0) letGo(w, gate, team => !allied(w, team, gate.team) && inView(w, team, gate));
}

/** True for the building ids that are placed here and not as ordinary buildings. */
export const isJoiner = (id: unknown): id is DefenceRole => id !== 'wall' && isDefenceRole(id);

export function startJoiner(w: World, seat: number, role: DefenceRole, point: unknown, yaw?: unknown, material?: unknown, ids?: readonly number[], looked?: boolean): boolean {
  const found = assess(w, seat, role, point, yaw, material);
  if ('reason' in found) return false;
  const { box, cuts } = found, balance = w.balance.kingdom, rules = (role === 'gate' ? balance.gates : balance.towers)[found.material], player = w.players[seat];
  if (found.unseen && !looked) {
    beginPlan(w, lookersFor(w, seat, ids, box), { building: role, point: { x: box.x, z: box.z }, yaw: box.yaw, material: found.material }, ids);
    return true;
  }
  const price = { gold: rules.cost.gold, wood: rules.cost.wood, ore: rules.cost.ore };
  player.gold -= price.gold; player.wood -= price.wood; player.ore -= price.ore;
  const [trees] = treesToFell(w, seat, [box]);
  for (const { piece, keep } of cuts) {
    if (!keep) {
      // A piece the Gate takes the place of: what was not built of it is paid back.
      if (piece.build) { const { paid } = piece.build, left = shareLeft(piece.build); player.gold += paid.gold * left; player.wood += paid.wood * left; player.ore += paid.ore * left; }
      removeBuilding(w, piece);
      continue;
    }
    stationUnit(piece, keep.at);
    piece.footprint = { ...piece.footprint!, halfWidth: keep.halfWidth };
    resettle(w, piece);
  }
  const inside = w.units.filter(u => hasBody(u) && boxDistance(u, box) < statsFor(w, u.kind).radius);
  const building = spawn(w, seat, defenceDefinition(role, found.material)!.kind, { x: box.x, z: box.z }, -1);
  building.footprint = { halfWidth: box.halfWidth, halfDepth: box.halfDepth, yaw: box.yaw };
  building.facing = box.yaw;
  building.build = { done: 0, ...siteWork(w, rules.work, trees), paid: price };
  refreshStats(w, seat);
  building.hp = building.maxHp * balance.unfinishedHealth;
  if (isGate(building)) {
    const half = balance.gates.opening / 2;
    building.opening = half;
    w.gates.push({ id: building.id, site: -1, owner: seat, mode: 'auto', open: false, tower: false, towerRemaining: 0, garrison: [], x: building.x, z: building.z, facing: box.yaw, openingHalf: half, lineHalf: box.halfWidth, passageHalf: half });
  }
  for (const unit of inside) {
    placeUnit(w, unit, unit);
    clearRoute(unit); unit.commitment = undefined;
    if (!bodyFits(unit.goal, statsFor(w, unit.kind).radius, w.map, w.structures, w.units)) unit.goal = { x: unit.x, z: unit.z };
  }
  for (const worker of buildersFor(w, seat, ids, u => distance(u, building))) sendTo(worker, building, ids, looked);
  return true;
}
