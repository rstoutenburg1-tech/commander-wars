import assert from 'node:assert/strict';
import test from 'node:test';
import { cast, skillDefinition } from '../src/game/abilities';
import { skillDescription } from '../src/game/balance';
import { damageUnit, startRout } from '../src/game/combat';
import {
  applyAction, commandCard, createWorld, defaultSettings, placeUnit, spawn, step,
  type Point, type Unit, type World,
} from '../src/game/core';
import { seatSnapshot } from '../src/network/seat-snapshot';
import { lit } from './fixtures/lit';

// Kingdom mode has no Cohesion and no Routing (ADR 0017, #265).

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const centre = (units: readonly Unit[]): Point => ({ x: units.reduce((s, u) => s + u.x, 0) / units.length, z: units.reduce((s, u) => s + u.z, 0) / units.length });
const kingdom = () => lit(createWorld({ ...defaultSettings(), mode: 'kingdom' }));
const men = (w: World, team: number, count: number, at: Point, regiment = 0) =>
  Array.from({ length: count }, (_, i) => { const u = spawn(w, team, 'footman', { x: at.x + (i % 10) * 1.5, z: at.z + Math.floor(i / 10) * 1.5 }, regiment); placeUnit(w, u, u); u.goal = { x: u.x, z: u.z }; return u; });
const order = (w: World, units: readonly Unit[], kind: 'advance' | 'move', point: Point) =>
  assert.equal(applyAction(w, units[0].team, { type: 'order', ids: units.map(u => u.id), order: kind, point: { x: point.x, z: point.z } }), true);
const alive = (units: readonly Unit[]) => units.filter(u => u.hp > 0);
const heroOf = (w: World, team: number) => w.units.find(u => u.team === team && u.kind === 'hero' && u.hp > 0)!;

/** No Regiment is marked Routing, rallying or short of Cohesion, and no soldier waits for a rally. */
function steady(w: World) {
  for (const r of w.regiments) {
    assert.equal(r.routing, undefined, `routing at ${w.time}`);
    assert.equal(r.cohesion, 100, `cohesion ${r.cohesion} at ${w.time}`);
    assert.ok(r.behaviour !== 'rout' && r.behaviour !== 'rally' && r.behaviour !== 'fallback', `${r.behaviour} at ${w.time}`);
    assert.equal(r.hitLossAt, undefined);
  }
}
const run = (w: World, seconds: number) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); steady(w); } };

test('30 footmen fight 60 to the last man, lose their hero on the way, and obey a Move in the middle of it', () => {
  const w = kingdom(), at = { x: 60, z: 60 };
  const few = men(w, 0, 30, at), many = men(w, 1, 60, { x: at.x, z: at.z + 16 });
  const hero = heroOf(w, 0);
  placeUnit(w, hero, { x: at.x + 7, z: at.z + 2 });
  order(w, few, 'advance', { x: at.x + 7, z: at.z + 16 });
  order(w, many, 'advance', { x: at.x + 7, z: at.z });
  run(w, 4);
  damageUnit(w, hero, many[0], 1e6);
  assert.ok(hero.hp <= 0);
  for (let i = 0; alive(few).length > 24; i++) { assert.ok(i < 120 / 0.05, 'nobody falls'); step(w, 0.05); steady(w); }
  const left = alive(few);
  assert.ok(left.length > 5 && left.length < 30, `${left.length} left`);
  const away = { x: at.x, z: at.z - 60 }, before = distance(centre(left), away);
  order(w, left, 'move', away);
  run(w, 4);
  assert.ok(alive(left).length, 'some live');
  assert.ok(distance(centre(alive(left)), away) < before - 8, `${before} to ${distance(centre(alive(left)), away)}`);
  // Back into them, to the end.
  order(w, alive(few), 'advance', centre(alive(many)));
  for (let i = 0; alive(few).length; i++) {
    assert.ok(i < 400 / 0.05, `${alive(few).length} still stand`);
    if (i % 100 === 0 && alive(few).length) order(w, alive(few), 'advance', centre(alive(many)));
    step(w, 0.05); steady(w);
  }
});

test('nothing breaks a Kingdom Regiment: not even the rout rule itself', () => {
  const w = kingdom(), own = men(w, 0, 8, { x: 60, z: 60 });
  men(w, 1, 30, { x: 60, z: 68 });
  const r = w.regiments.find(r => r.team === 0 && r.index === 0)!;
  startRout(w, r);
  steady(w);
  assert.notEqual(r.movement, 'retreat');
  assert.ok(own.length);
});

test('the wire: a Kingdom Regiment is sent with Cohesion 100 and no Routing mark', () => {
  const w = kingdom();
  men(w, 0, 12, { x: 60, z: 60 });
  men(w, 1, 30, { x: 60, z: 66 });
  run(w, 6);
  const regiments = seatSnapshot(w, 0).regiments as { cohesion: number; routing?: boolean }[];
  assert.ok(regiments.length);
  for (const r of regiments) assert.deepEqual([r.cohesion, 'routing' in r], [100, false]);
});

test('Rally, Discipline and Commander\'s Resolve keep their other effects; no Kingdom text names Cohesion', () => {
  const w = kingdom(), p = w.players[0], hero = heroOf(w, 0);
  Object.assign(p.skills, { rally: 1, discipline: 1, ultimate: 1 });
  p.mana = 1000; p.level = 10; p.abilityOrder = ['rally'];
  const man = men(w, 0, 1, { x: hero.x + 3, z: hero.z })[0];
  man.hp = 1; hero.hp = 1;
  assert.equal(cast(w, 0, 'rally'), true);
  assert.ok(p.auraTimers.rally > w.time);
  assert.equal(cast(w, 0, 'ultimate'), true);
  assert.ok(man.hp > 1 && hero.hp > 1);
  steady(w);
  for (const id of ['rally', 'discipline', 'ultimate']) {
    assert.doesNotMatch(skillDescription(id, w.balance, true), /cohesion/i, id);
    assert.match(skillDescription(id, w.balance), /cohesion/i, id);
    assert.ok(skillDefinition(id));
  }
  const card = commandCard(w, 0, { ids: new Set([hero.id]) }).filter(slot => slot.command.type === 'ability');
  assert.deepEqual(card.map(slot => slot.label), ['Rally', "Commander's Resolve"]);
  for (const slot of card) assert.doesNotMatch(slot.description ?? '', /cohesion/i, slot.label);
});
