import { gateGeometry, mapGate, type MapDefinition } from '../maps';
import { WEDGED_RADIUS, squeezes, allied, bodyFits, distance, freeGroundNear, localPlayer, moveOnMap, moveOnMapSteered, moveUnit, placeUnit, walkable, notify, spawn, type Gate, type GateMode, type Point, type Unit, type World } from '../core';
import { announceTo, inView } from '../kingdom';
import { afford, pay } from '../economy';
import { hasUnitFlag, isSiegeEngine, isTroopDefinition, statsFor, unitDefinition } from '../units';
import { stepOutOfTower } from '../kingdom';
export const gatePosition = (site: number, map: MapDefinition): Point => { const gate = mapGate(map, site); return { x: gate.x, z: gate.z }; };
/** Which side of a Gate's plane a point is on: metres along the way the Gate faces. */
export const sideOfGate = (g: Pick<Gate, 'x' | 'z' | 'facing'>, p: Point) => (p.x - g.x) * Math.sin(g.facing) + (p.z - g.z) * Math.cos(g.facing);
/** `sideOfGate` for the Gate the Map places at a Territory. */
export const gateSide = (site: number, p: Point, map: MapDefinition) => sideOfGate(gateGeometry(map, site), p);
/**
 * The Gates a team owns, standing or destroyed, its own Territory's Gate first: that is the one a caller takes when it
 * means "this team's Gate".
 */
export function teamGates(w: World, team: number): Gate[] {
  return w.gates.filter(g => g.owner === team).sort((a, b) => Number(b.site === team) - Number(a.site === team));
}
// For ground movement a gate blocks a step that crosses its plane within its opening; for the line of sight a closed gate seals its whole line, wall and opening.
const openingReach = (g: Gate) => g.openingHalf;
const lineReach = (g: Gate) => g.lineHalf;
function closedGateAcross(w: World, a: Point, b: Point, ignore: number | number[] | undefined, reach: (g: Gate) => number): Unit | undefined {
  let nearest: Unit | undefined, best = Infinity;
  for (const g of w.gates) {
    if (g.open || (Array.isArray(ignore) ? ignore.includes(g.id) : g.id === ignore)) continue;
    // Test the cheap side-of-gate geometry before scanning units for the gate.
    const from = sideOfGate(g, a), to = sideOfGate(g, b);
    // A step crosses the plane when its ends lie on different sides (a point exactly on the plane counts as the far side). No size floor: a tolerance here lets a unit creep across in hops smaller than it (#117).
    if (from >= 0 === to >= 0) continue;
    const unit = w.units.find(u => u.id === g.id && u.hp > 0); if (!unit) continue;
    const t = from / (from - to), cross = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    if (distance(cross, unit) > reach(g)) continue;
    const d = distance(a, cross); if (d < best) { nearest = unit; best = d; }
  }
  return nearest;
}
/** A closed, living gate that a ground step from a to b would pass through: the opening. Walls block the rest of the line. */
export const blockingGate = (w: World, a: Point, b: Point, ignore?: number | number[]) => closedGateAcross(w, a, b, ignore, openingReach);
/** A closed, living gate between a and b for sight, targeting and fire: the whole gate line, wall included. */
export const shutGateBetween = (w: World, a: Point, b: Point) => closedGateAcross(w, a, b, undefined, lineReach);
export const gateInTheWay = (w: World, a: Point, b: Point, ignore?: number | number[]) => w.kingdom ? undefined : closedGateAcross(w, a, b, ignore, lineReach); // Kingdom: blows and shots are stopped by `blowStopped` and `shotStopped` (ADR 0016)
/**
 * One walking step of `amount` towards `destination`: the route is planned on a stand-in so navigation never writes the unit's position, then the step goes through
 * `moveUnit`, which stops it at walls and closed Gates. A step the closed Gate stops slides sideways along it, as before.
 */
/**
 * Bodies wider than this (metres of radius: the siege engines, #151) follow their route with care (#142 joined with #151). A route
 * keeps only PLAN_CLEARANCE (0.75 m) from walls, rock and obstacles, so a 1.8 m ram would press for good against a corner its
 * route turns at or a spur its route grazes: it aims for each turn on ground its whole body fits on, and when the step along the
 * route is shut it steps sideways along the obstacle, towards the nearer side (within WIDE_SEARCH metres) from which the way to
 * the route's next turn is open, on ground its whole body fits on.
 */
const WIDE_BODY = 1;
const WIDE_SEARCH = 4;
export function moveWithGates(w: World, a: Point & Partial<Unit>, destination: Point, amount: number, steering?: Point, structureRoom?: number) {
  // The stand-in carries only what navigation reads of a unit: copying the whole of one is dear and this runs for every step of every walker.
  const before = { x: a.x, z: a.z }, probe: Point & Partial<Unit> = { x: a.x, z: a.z, navigationRoute: a.navigationRoute };
  if ('id' in a && 'kind' in a) { probe.id = a.id; probe.kind = a.kind; }
  const radius = a.kind === undefined ? 0 : statsFor(w, a.kind).radius, room = Math.min(radius, structureRoom ?? radius);
  // A Cart, wider than a route's clearance too, takes the same care: it walks alone and would press for good against a corner its route turns at.
  // Kingdom's workers and siege engines walk a route as wide as they are: a thin post beside a zero-width line would stop a Cart or a Ram for good.
  const engine = !!w.kingdom && a.kind !== undefined && isSiegeEngine(a.kind);
  const worker = w.kingdom && a.kind !== undefined && unitDefinition(a.kind).category === 'worker', body = worker || engine || a.navigationRoute?.wide ? radius - 0.01 : undefined;
  const fit = radius > WIDE_BODY || worker ? (turn: Point) => freeGroundNear(w, turn, radius, before, room) ?? turn : undefined;
  if (steering) moveOnMapSteered(probe, destination, amount, w.map, w.structures, w.units, steering, w.balance.tuning.steering.lateralGain, fit, body);
  else moveOnMap(probe, destination, amount, w.map, w.structures, w.units, fit, body);
  if ('navigationRoute' in a || 'id' in a) a.navigationRoute = probe.navigationRoute;
  const end = { x: probe.x, z: probe.z }, options = { structureRoom };
  if (!blockingGate(w, before, end)) {
    const reached = moveUnit(w, a, end, options);
    // A body already on its destination (inside the 0.05 m rest radius of moveOnGrid) is not stuck, so it does not look for a way round (#175).
    // In Kingdom a man too, whose way grazes a slanted wall, would press against it for good.
    if (!fit && !w.kingdom || amount <= 0 || distance(before, destination) < 0.05 || distance(reached, before) >= amount * 0.25) return;
    // The walk grid knows no body wider than a man's, so a way may lead a Ram between two rocks it does not fit between. In Kingdom, where an army waits for its engines, it squeezes through.
    const squeeze = () => { Object.assign(a, before); moveUnit(w, a, end, { radius: WEDGED_RADIUS }); };
    if (engine) return squeeze();
    const aim = probe.navigationRoute?.points[0] ?? destination, heading = Math.atan2(aim.x - before.x, aim.z - before.z);
    const ahead = { x: Math.sin(heading) * amount, z: Math.cos(heading) * amount }, across = { x: Math.cos(heading), z: -Math.sin(heading) };
    const fits = (p: Point) => bodyFits(p, radius, w.map, w.structures, w.units, room);
    let side = 0, nearest = Infinity;
    for (const sign of [1, -1]) for (let offset = Math.min(amount, 0.25); offset <= WIDE_SEARCH; offset += 0.25) {
      const p = { x: before.x + across.x * offset * sign, z: before.z + across.z * offset * sign };
      if (!fits(p)) break;
      if (fits({ x: p.x + ahead.x, z: p.z + ahead.z })) { if (offset < nearest) { nearest = offset; side = sign; } break; }
    }
    // A horseman or a hero in a gap only a man fits.
    if (!side) { if (w.kingdom && a.kind !== undefined && squeezes(a.kind) && radius > WEDGED_RADIUS) squeeze(); return; }
    const step = Math.min(amount, nearest), candidate = { x: before.x + across.x * step * side, z: before.z + across.z * step * side };
    if (!blockingGate(w, before, candidate)) moveUnit(w, a, candidate, options);
    return;
  }
  const dx = destination.x - before.x, dz = destination.z - before.z, length = Math.hypot(dx, dz);
  if (length < 1e-6 || amount <= 0) return;
  const forward = 1 - w.balance.tuning.steering.gateSlideFraction;
  const lateral = w.balance.tuning.steering.gateSlideFraction;
  let best: Point | undefined, bestDistance = Infinity;
  for (const side of [1, -1]) {
    const candidate = {
      x: before.x + dx / length * amount * forward - dz / length * amount * lateral * side,
      z: before.z + dz / length * amount * forward + dx / length * amount * lateral * side,
    };
    if (!walkable(candidate, w.map, w.structures, w.units) || blockingGate(w, before, candidate)) continue;
    const remaining = distance(candidate, destination);
    if (remaining < bestDistance) { best = candidate; bestDistance = remaining; }
  }
  if (best) moveUnit(w, a, best, options);
}
/**
 * Lock, Hold open and Auto (#130): the owner picks how the gate behaves. Free, owner only, and the gate must be standing.
 * A mode takes hold at once; `auto` is decided by the next `stepGates`.
 */
export function setGateMode(w: World, site: number, mode: GateMode, team = localPlayer(w)) {
  return applyGateMode(w, w.gates.find(g => g.site === site), mode, team);
}
/** `setGateMode` for a Kingdom Gate, which is named by its Unit id (ADR 0016). */
export const setGateModeById = (w: World, id: number, mode: GateMode, team = localPlayer(w)) => applyGateMode(w, w.gates.find(g => g.id === id), mode, team);
function applyGateMode(w: World, g: Gate | undefined, mode: GateMode, team: number) {
  const p = w.players[team];
  // A forced Gate has no doors to set: it keeps its mode for when they are repaired.
  if (!g || !p || g.owner !== team || p.eliminated || !w.units.some(u => u.id === g.id && u.hp > 0 && !u.forced)) return false;
  g.mode = mode; refreshGate(w, g);
  if (w.kingdom || team === 0) announceTo(w, [team], `Gate ${mode === 'locked' ? 'locked' : mode === 'heldOpen' ? 'held open' : 'on auto'}.`);
  return true;
}
/** Whether a unit of the gate's owner or an ally is at the passage: standing in it, or close and heading through it. */
function friendlyAtPassage(w: World, g: Gate, gate: Unit) {
  const t = w.balance.tuning.gates, half = g.passageHalf;
  for (const u of w.units) {
    if (u.hp <= 0 || u.garrison !== undefined || !(isTroopDefinition(u.kind) || hasUnitFlag(u.kind, 'hero') || unitDefinition(u.kind).category === 'worker') || !allied(w, u.team, g.owner)) continue;
    const d = distance(u, gate);
    if (d > t.autoOpenReach) continue;
    const side = sideOfGate(g, u), lateral = Math.sqrt(Math.max(0, d * d - side * side));
    if (Math.abs(side) <= t.passageHalfDepth && lateral <= half + t.passageMargin) return true;
    if (u.order === 'hold' || u.speed <= 0) continue;
    const named = w.units.find(o => o.id === (u.target ?? u.autoTarget) && o.hp > 0);
    // Kingdom: a Gate does not open after an enemy nobody sees.
    const aim = named && inView(w, u.team, named) ? named : u.goal;
    if (side * sideOfGate(g, aim) < 0) return true;
  }
  return false;
}
/** The gate's open state from its mode and, in auto, from the friends at its passage. A destroyed gate stays open. */
function refreshGate(w: World, g: Gate) {
  const gate = w.units.find(u => u.id === g.id && u.hp > 0);
  // A Kingdom Gate still being built is solid, whatever its mode.
  g.open = !gate || !!gate.forced || !gate.build && (g.mode === 'heldOpen' ? true : g.mode === 'locked' ? false : friendlyAtPassage(w, g, gate));
}
export function towerReason(w: World, site: number, team = localPlayer(w)) {
  const g = w.gates.find(g => g.site === site);
  return !g || g.owner !== team || w.players[team].eliminated ? 'Not your gate' : !w.units.some(u => u.id === g.id && u.hp > 0) ? 'Rebuild the gate first' : g.tower ? 'Tower already built' : g.towerRemaining > 0 ? 'Tower under construction' : !afford(w.players[team], w.balance.gates.tower) ? `Need ${w.balance.gates.tower.gold} gold / ${w.balance.gates.tower.wood} wood / ${w.balance.gates.tower.ore} ore` : null;
}
export function buildTower(w: World, site: number, team = localPlayer(w)) {
  if (towerReason(w, site, team)) return false;
  pay(w.players[team], w.balance.gates.tower); w.gates.find(g => g.site === site)!.towerRemaining = w.balance.gates.towerTime; return true;
}
export function repairGate(w: World, site: number, team = localPlayer(w)) {
  const g = w.gates.find(g => g.site === site);
  if (!g || g.owner !== team || w.players[team].eliminated || w.units.some(u => u.id === g.id && u.hp > 0) || !afford(w.players[team], w.balance.gates.repair)) return false;
  pay(w.players[team], w.balance.gates.repair);
  const u = spawn(w, team, 'gate', { x: g.x, z: g.z }); u.facing = g.facing;
  g.id = u.id; g.mode = 'auto'; g.open = true; g.tower = false; g.towerRemaining = 0; return true;
}
export const canGarrison = (u: Unit) => hasUnitFlag(u.kind, 'canGarrison');
export function leaveTower(w: World, u: Unit) {
  if (u.garrison === undefined) return;
  const g = w.gates.find(g => g.id === u.garrison);
  if (g) g.garrison = g.garrison.filter(id => id !== u.id);
  if (w.kingdom) { if (u.hp > 0) stepOutOfTower(w, u); }
  else if (g && u.hp > 0) placeUnit(w, u, { x: g.x + Math.sin(g.facing) * 3, z: g.z + Math.cos(g.facing) * 3 });
  u.garrison = undefined; u.order = 'hold'; u.goal = { x: u.x, z: u.z }; u.target = undefined; u.autoTarget = undefined; u.autoTargetAnchor = undefined; u.reacquireAfter = undefined; u.tactical = true;
}
export function garrisonUnit(w: World, site: number, id: number, team = localPlayer(w)) {
  const g = w.gates.find(g => g.site === site), u = w.units.find(u => u.id === id && u.hp > 0);
  const gate = g && w.units.find(u => u.id === g.id && u.hp > 0);
  if (!g || !gate || g.owner !== team || !g.tower || !u || u.team !== team || !canGarrison(u) || u.garrison !== undefined || g.garrison.length >= w.balance.gates.capacity || distance(u, gate) > w.balance.tuning.gates.garrisonDistance) return false;
  u.garrison = g.id; g.garrison.push(u.id); u.order = 'hold'; u.target = undefined; u.autoTarget = undefined; u.autoTargetAnchor = undefined; u.reacquireAfter = undefined; u.tactical = true; positionGarrison(w, g, u); return true;
}
function positionGarrison(w: World, g: Gate, u: Unit) {
  const offset = (g.garrison.indexOf(u.id) - 1) * 2.2;
  placeUnit(w, u, { x: g.x + Math.cos(g.facing) * offset, z: g.z - Math.sin(g.facing) * offset }); u.goal = { x: u.x, z: u.z };
}
export function stepGates(w: World, dt: number) {
  // A Kingdom Gate's entry goes with its Unit; a classic one stays, to be rebuilt.
  if (w.kingdom && w.gates.some(g => !w.units.some(u => u.id === g.id && u.hp > 0))) w.gates = w.gates.filter(g => w.units.some(u => u.id === g.id && u.hp > 0));
  for (const g of w.gates) {
    const gate = w.units.find(u => u.id === g.id && u.hp > 0);
    g.garrison = g.garrison.filter(id => w.units.some(u => u.id === id && u.hp > 0 && u.garrison === g.id));
    if (!gate) {
      g.open = true; g.tower = false; g.towerRemaining = 0;
      for (const id of [...g.garrison]) { const u = w.units.find(u => u.id === id); if (u) leaveTower(w, u); }
      continue;
    }
    refreshGate(w, g);
    if (g.towerRemaining > 0 && (g.towerRemaining -= dt) <= 0) { g.tower = true; g.towerRemaining = 0; if (g.owner === 0) { const count = w.balance.gates.capacity, countText = ({ 1: 'one', 2: 'two', 3: 'three', 4: 'four' } as Record<number, string>)[count] ?? `${count}`; notify(w, `Gate tower ready · station up to ${countText} archers or musketeers.`); } }
    for (const id of g.garrison) { const u = w.units.find(u => u.id === id)!; positionGarrison(w, g, u); }
  }
}
