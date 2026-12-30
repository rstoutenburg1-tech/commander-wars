import assert from 'node:assert/strict';
import test from 'node:test';
import { lit } from './fixtures/lit';
import { actionRefusal, applyAction, boxDistance, createWorld, defaultSettings, distance, spawn, step, walkable, type GameAction, type Point, type Unit, type World } from '../src/game/core';
import { buildingBox } from '../src/game/kingdom';
import { unitDefinition } from '../src/game/units';
import { worldSnapshot } from '../src/network/delta';

// Kingdom mode (ADR 0016): troops sent into a Tower from afar walk there and go in.

const run = (w: World, seconds: number) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) step(w, 0.05); };
function doAction(w: World, action: GameAction) { assert.equal(applyAction(w, 0, action), true, JSON.stringify(actionRefusal(w, 0, action))); }

/** A finished Tower on open ground and `count` archers of one Regiment about 45 m from it. */
function scene(count: number) {
  const w = lit(createWorld({ ...defaultSettings(), mode: 'kingdom' }));
  for (const p of w.players) { p.gold = p.wood = p.ore = 10000; p.tier = 2; }
  const open = (c: Point) => Array.from({ length: 60 }, (_, i) => i).every(i => walkable({ x: c.x + (i % 10) * 3 - 6, z: c.z + Math.floor(i / 10) * 4 - 10 }, w.map, w.structures, w.units));
  const start = w.kingdom!.starts[0];
  let c: Point | undefined;
  for (let ring = 25; ring <= 150 && !c; ring += 5) for (let k = 0; k < 24 && !c; k++) {
    const at = { x: start.x + Math.cos(k / 24 * Math.PI * 2) * ring, z: start.z + Math.sin(k / 24 * Math.PI * 2) * ring };
    if (open(at)) c = at;
  }
  assert.ok(c, 'open ground for a Tower');
  const tower = spawn(w, 0, 'timbertower', c, -1);
  tower.footprint = { ...unitDefinition('timbertower').footprint!, yaw: 0 };
  const men = Array.from({ length: count }, (_, i) => spawn(w, 0, 'archer', { x: c.x + (i % 4) * 3, z: c.z + 22 + Math.floor(i / 4) * 3 }, 1));
  return { w, tower, men, c };
}
const enter = (w: World, tower: Unit, u: Unit) => doAction(w, { type: 'garrison', unit: u.id, tower: tower.id });
const inside = (w: World, tower: Unit) => w.units.filter(u => u.garrison === tower.id);

test('six men sent from afar to a Tower for four walk there: four go in and two wait beside it, told once', () => {
  const { w, tower, men } = scene(6);
  for (const u of men) enter(w, tower, u);
  assert.equal(inside(w, tower).length, 0, 'men on their way are not inside');
  run(w, 25);
  assert.equal(inside(w, tower).length, 4);
  const left = men.filter(u => u.garrison === undefined);
  assert.equal(left.length, 2);
  for (const u of left) assert.ok(u.order === 'hold' && u.boarding === undefined && boxDistance(u, buildingBox(w, tower)!) < 8, `beside it, ${boxDistance(u, buildingBox(w, tower)!)}`);
  assert.equal(w.players[0].notices!.filter(n => n === 'The Tower is full.').length, 1);
  assert.ok(worldSnapshot(w).units.every(u => !('boarding' in u) && !('turnedAway' in u)), 'not on the wire');
});

test('a man on his way to a Tower is not dragged off by his Regiment, and any other order or the Tower\'s loss ends his walk', () => {
  const { w, tower, men, c } = scene(8);
  doAction(w, { type: 'order', ids: men.map(u => u.id), order: 'move', point: { x: c.x + 6, z: c.z + 30 }, regiments: [1] });
  run(w, 1);
  enter(w, tower, men[0]); enter(w, tower, men[1]);
  doAction(w, { type: 'order', ids: [men[1].id], order: 'hold' });
  assert.equal(men[1].boarding, undefined, 'another order ends it');
  run(w, 20);
  assert.equal(men[0].garrison, tower.id);
  assert.equal(men[1].garrison, undefined);

  const lost = scene(2);
  enter(lost.w, lost.tower, lost.men[0]);
  run(lost.w, 1);
  doAction(lost.w, { type: 'demolish', id: lost.tower.id });
  run(lost.w, 0.1);
  assert.ok(lost.men[0].boarding === undefined && lost.men[0].order === 'hold' && distance(lost.men[0], lost.men[0].goal) < 0.5);
});

/** Four of a kind on a stone Tower against twenty on the ground sent to it from `far` metres at `angle`; true when the twenty are dead and a man on the Tower lives. */
let site: Point | undefined;
function duel(kind: 'archer' | 'musketeer', far: number, angle: number): boolean {
  const w = lit(createWorld({ ...defaultSettings(), mode: 'kingdom' }));
  for (const p of w.players) { p.tier = 1; p.controller = 'human'; }
  for (const u of w.units) if (u.kind === 'hero') { u.hp = 0; w.players[u.team].respawn = 0; }
  for (let r = 0; r < 220 && !site; r += 4) for (let i = 0; i < 24 && !site; i++) {
    const c = { x: 60 + r * Math.cos(i / 24 * Math.PI * 2), z: 60 + r * Math.sin(i / 24 * Math.PI * 2) };
    if (Array.from({ length: 23 * 23 }, (_, k) => ({ x: (k % 23) * 4 - 44, z: Math.floor(k / 23) * 4 - 44 })).every(o => Math.hypot(o.x, o.z) > 44 || walkable({ x: c.x + o.x, z: c.z + o.z }, w.map, w.structures, w.units))) site = c;
  }
  const c = site!, tower = spawn(w, 0, 'stonetower', c, -1);
  tower.footprint = { ...unitDefinition('stonetower').footprint!, yaw: 0 };
  const up = Array.from({ length: 4 }, (_, i) => spawn(w, 0, kind, { x: c.x + i * 1.5 - 2, z: c.z + 6 }, 1));
  for (const u of up) enter(w, tower, u);
  const sin = Math.sin(angle), cos = Math.cos(angle);
  const foes = Array.from({ length: 20 }, (_, i) => {
    const out = far + Math.floor(i / 5) * 1.5, side = (i % 5 - 2) * 1.5;
    const u = spawn(w, 1, kind, { x: c.x + sin * out + cos * side, z: c.z + cos * out - sin * side }, 1); u.goal = { x: u.x, z: u.z }; return u;
  });
  assert.equal(applyAction(w, 1, { type: 'order', ids: foes.map(u => u.id), order: 'advance', point: { x: c.x + sin * 3, z: c.z + cos * 3 }, regiments: [1] }), true);
  for (let i = 0; i < 20 * 120 && up.some(u => u.hp > 0) && foes.some(u => u.hp > 0); i++) step(w, 0.05);
  return up.some(u => u.hp > 0) && foes.every(u => u.hp <= 0);
}

for (const kind of ['archer', 'musketeer'] as const) test(`four ${kind}s on a Tower beat twenty on the ground in at least ten of twelve set-ups`, t => {
  const won = Array.from({ length: 12 }, (_, i) => duel(kind, [12, 18, 26, 36][i % 4], i / 12 * Math.PI * 2 + 0.13));
  t.diagnostic(`${won.filter(Boolean).length} of 12`);
  assert.ok(won.filter(Boolean).length >= 10, won.join(' '));
});
