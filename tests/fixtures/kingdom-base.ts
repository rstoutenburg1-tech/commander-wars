import assert from 'node:assert/strict';
import { applyAction, createWorld, defaultSettings, spawn, type Point, type Unit, type World } from '../../src/game/core';
import { previewAction } from '../../src/game/kingdom';
import type { Kind } from '../../src/game/units';

/** Set-up shared by the tests of what a Kingdom player can press. */

export const kingdom = () => createWorld({ ...defaultSettings(), mode: 'kingdom' });
export const rich = (w: World, tier = 3) => { for (const p of w.players) { p.gold = p.wood = p.ore = 10000; p.tier = tier; } };
export const startOf = (w: World, team = 0) => w.kingdom!.starts[team];
export const own = (w: World, kind: string, team = 0) => w.units.filter(u => u.team === team && u.hp > 0 && u.kind === kind);

export function nearFor(w: World, building: string, seat = 0): Point {
  if (building === 'lumbermill') return w.kingdom!.woods.find(p => p.id.startsWith(`woods-${seat}-`))!;
  const resource = building === 'goldmine' ? 'gold' : building === 'quarry' ? 'ore' : undefined;
  return resource ? w.kingdom!.deposits.find(d => d.id.startsWith(`deposit-${seat}-`) && d.resource === resource)! : startOf(w, seat);
}
/** A place where the building may be put now; `from` metres out at the least. */
export function spot(w: World, building: string, near: Point = nearFor(w, building), from = 0, material?: 'timber' | 'stone', seat = 0): Point {
  for (let ring = from; ring <= 200; ring += 3) for (let i = 0; i < Math.max(1, ring); i += 2) {
    const angle = i / Math.max(1, ring) * Math.PI * 2, at = { x: near.x + ring * Math.cos(angle), z: near.z + ring * Math.sin(angle) };
    const seen = previewAction(w, seat, { type: 'build', building, point: at, yaw: 0, material });
    if (seen.ok && !seen.unseen) return at;
  }
  throw new Error(`no spot for ${building} near ${near.x}, ${near.z}`);
}
/** Places a building through the player's action and finishes it at once, whatever it needs or costs. For set-up only. */
export function put(w: World, building: string, from = 0, seat = 0): Unit {
  // Every seat starts with its Keep.
  if (building === 'keep') return own(w, 'base', seat)[0];
  const p = w.players[seat], stock = { gold: p.gold, wood: p.wood, ore: p.ore, tier: p.tier }, id = w.nextId;
  Object.assign(p, { gold: 10000, wood: 10000, ore: 10000, tier: 3 });
  assert.equal(applyAction(w, seat, { type: 'build', building, point: spot(w, building, nearFor(w, building, seat), from, undefined, seat), yaw: 0 }), true, building);
  Object.assign(p, stock);
  const unit = w.units.find(u => u.id === id)!;
  delete unit.build; unit.hp = unit.maxHp;
  for (const u of w.units) if (u.job === id) delete u.job;
  return unit;
}
export function stand(w: World, kind: Kind, x: number, z: number, team = 0): Unit {
  const unit = spawn(w, team, kind, { x, z }, kind === 'footman' || kind === 'archer' ? 0 : -1);
  unit.x = x; unit.z = z; unit.goal = { x, z };
  return unit;
}
/** What a refused or read-only call must leave as it was. */
export const stateOf = (w: World) => { const { map: _map, balance: _balance, ...rest } = w; return JSON.stringify(rest); };
