import type { MapDefinition } from './maps';
import { mapGate, mapLane } from './maps';
import type { Gate, Point, Unit, World } from './types';
import { distance } from './math';
import { localPlayer } from './match';
import { moveOnMap, projectWalkable } from './navigation';
import { afford, pay } from './economy';
import { notify, spawn } from './world';
import { hasUnitFlag } from './unit-registry';
export const gatePosition = (site: number, map: MapDefinition): Point => { const gate = mapGate(map, site); return { x: gate.x, z: gate.z }; };
export function gateSide(site: number, p: Point, map: MapDefinition) {
  const center = gatePosition(site, map), facing = mapGate(map, site).facingDegrees * Math.PI / 180;
  return (p.x - center.x) * Math.sin(facing) + (p.z - center.z) * Math.cos(facing);
}
// Every gate spans the only walkable approach between a corner and the arena.
export function blockingGate(w: World, a: Point, b: Point, ignore?: number | number[]): Unit | undefined {
  let nearest: Unit | undefined, best = Infinity;
  for (const g of w.gates) {
    if (g.open || (Array.isArray(ignore) ? ignore.includes(g.id) : g.id === ignore)) continue;
    // Test the cheap side-of-gate geometry before scanning units for the gate.
    const from = gateSide(g.site, a, w.map), to = gateSide(g.site, b, w.map);
    if (from * to > 0 || Math.abs(from - to) < 0.0001) continue;
    const unit = w.units.find(u => u.id === g.id && u.hp > 0); if (!unit) continue;
    const t = from / (from - to), cross = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    if (distance(cross, unit) > mapLane(w.map, g.site).width / 2 + 1.5) continue;
    const d = distance(a, cross); if (d < best) { nearest = unit; best = d; }
  }
  return nearest;
}
export function moveWithGates(w: World, a: Point, destination: Point, amount: number) {
  const before = { ...a }; moveOnMap(a, destination, amount, w.map);
  if (blockingGate(w, before, a)) { a.x = before.x; a.z = before.z; }
}
export function toggleGate(w: World, site: number, team = localPlayer(w)) {
  const g = w.gates.find(g => g.site === site), p = w.players[team];
  if (!g || g.owner !== team || p.eliminated || !w.units.some(u => u.id === g.id && u.hp > 0) || p.gold < w.balance.gates.toggleGold) return false;
  p.gold -= w.balance.gates.toggleGold; g.open = !g.open;
  if (team === 0) notify(w, `Gate ${g.open ? 'opened' : 'closed'} · ${w.balance.gates.toggleGold} gold.`); return true;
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
  const u = spawn(w, team, 'gate', gatePosition(site, w.map)); u.facing = mapGate(w.map, site).facingDegrees * Math.PI / 180;
  g.id = u.id; g.open = true; g.tower = false; g.towerRemaining = 0; return true;
}
export const canGarrison = (u: Unit) => hasUnitFlag(u.kind, 'canGarrison');
export function leaveTower(w: World, u: Unit) {
  if (u.garrison === undefined) return;
  const g = w.gates.find(g => g.id === u.garrison);
  if (g) g.garrison = g.garrison.filter(id => id !== u.id);
  if (g && u.hp > 0) { const center = gatePosition(g.site, w.map), facing = mapGate(w.map, g.site).facingDegrees * Math.PI / 180; Object.assign(u, projectWalkable({ x: center.x + Math.sin(facing) * 3, z: center.z + Math.cos(facing) * 3 }, w.map)); }
  u.garrison = undefined; u.order = 'hold'; u.goal = { x: u.x, z: u.z }; u.target = undefined; u.autoTarget = undefined; u.tactical = true;
}
export function garrisonUnit(w: World, site: number, id: number, team = localPlayer(w)) {
  const g = w.gates.find(g => g.site === site), u = w.units.find(u => u.id === id && u.hp > 0);
  const gate = g && w.units.find(u => u.id === g.id && u.hp > 0);
  if (!g || !gate || g.owner !== team || !g.tower || !u || u.team !== team || !canGarrison(u) || u.garrison !== undefined || g.garrison.length >= w.balance.gates.capacity || distance(u, gate) > w.balance.tuning.gates.garrisonDistance) return false;
  u.garrison = g.id; g.garrison.push(u.id); u.order = 'hold'; u.target = undefined; u.autoTarget = undefined; u.tactical = true; positionGarrison(w, g, u); return true;
}
function positionGarrison(w: World, g: Gate, u: Unit) {
  const center = gatePosition(g.site, w.map), angle = mapGate(w.map, g.site).facingDegrees * Math.PI / 180, offset = (g.garrison.indexOf(u.id) - 1) * 2.2;
  Object.assign(u, projectWalkable({ x: center.x + Math.cos(angle) * offset, z: center.z - Math.sin(angle) * offset }, w.map)); u.goal = { x: u.x, z: u.z };
}
export function stepGates(w: World, dt: number) {
  for (const g of w.gates) {
    const gate = w.units.find(u => u.id === g.id && u.hp > 0);
    g.garrison = g.garrison.filter(id => w.units.some(u => u.id === id && u.hp > 0 && u.garrison === g.id));
    if (!gate) {
      g.open = true; g.tower = false; g.towerRemaining = 0;
      for (const id of [...g.garrison]) { const u = w.units.find(u => u.id === id); if (u) leaveTower(w, u); }
      continue;
    }
    if (g.towerRemaining > 0 && (g.towerRemaining -= dt) <= 0) { g.tower = true; g.towerRemaining = 0; if (g.owner === 0) { const count = w.balance.gates.capacity, countText = ({ 1: 'one', 2: 'two', 3: 'three', 4: 'four' } as Record<number, string>)[count] ?? `${count}`; notify(w, `Gate tower ready · station up to ${countText} archers, musketeers or heroes.`); } }
    for (const id of g.garrison) { const u = w.units.find(u => u.id === id)!; positionGarrison(w, g, u); }
  }
}
