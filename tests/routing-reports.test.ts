import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, commandRegiment, createWorld, distance, spawn, step, type Regiment, type Unit, type World } from '../src/game/core';
import { stepTerritory } from '../src/game/economy';
import { isTroopDefinition } from '../src/game/units';
import { captureTerritory } from '../src/game/structures';
import { isRouting } from '../src/game/combat';

// The owner's four Routing reports from the playtest of 2026-12-16, one test each (#177, parent spec #158).
// All four now pass (#178 to #180 fixed the three that failed).

const OUT = 1e6;
const regiment = (w: World, team: number, index: number) => w.regiments.find(r => r.team === team && r.index === index)!;
const run = (w: World, seconds: number, until: () => boolean = () => false) => { for (let tick = 0; tick < Math.round(seconds * 20) && !until(); tick++) step(w, 0.05); };
/** Seat 0's Regiment 0 of `count` troops, the field empty of everything else (AI and production off). The troops cannot die. */
function field(count: number, at: { x: number; z: number }) {
  const w: World = createWorld();
  w.aiEnabled = false;
  for (const player of w.players) player.production.interval = 0;
  w.units = w.units.filter(unit => unit.kind === 'base' || unit.kind === 'gate');
  const troops = Array.from({ length: count }, (_, i) => spawn(w, 0, 'footman', { x: at.x + (i % 5) * 2, z: at.z + Math.floor(i / 5) * 2 }, 0));
  for (const unit of troops) Object.assign(unit, { hp: OUT, maxHp: OUT });
  return { w, r: regiment(w, 0, 0), troops };
}
function rout(w: World, r: Regiment) { r.cohesion = 0; step(w, 0.05); assert.equal(isRouting(r), true, 'the regiment did not rout'); }
/** An enemy that stands where it is, cannot be killed and cannot hurt: it only counts as "near". */
const dummyEnemy = (w: World, x: number, z: number) => Object.assign(spawn(w, 1, 'footman', { x, z }), { speed: 0, attackTimer: OUT, hp: OUT, maxHp: OUT });

test('report 1: a Regiment chased home rallies at its base (#178)', () => {
  const { w, r } = field(10, { x: -170, z: 160 });
  const home = w.map.territories[0].rally;
  // Knights of the other side, faster than footmen, follow the Regiment all the way to its Keep and stay on it.
  const chasers = Array.from({ length: 4 }, (_, i) => Object.assign(spawn(w, 1, 'knight', { x: -170 + i * 2, z: 172 }, 0), { hp: OUT, maxHp: OUT, damage: 0, meleeDamage: 0 }));
  for (const c of chasers) c.speed *= 1.2;
  commandRegiment(w, 1, 0, 'advance', home);
  rout(w, r);
  const homeAndChased = () => r.routing === true && w.units.filter(u => u.team === 0 && u.regiment === 0 && u.hp > 0 && isTroopDefinition(u.kind)).every(u => distance(u, home) < 20);
  run(w, 90, () => !r.routing);
  assert.ok(chasers.some(c => distance(c, home) < 60), 'the chasers did not follow the Regiment home, so this is not the report');
  assert.ok(w.time < 55, `rallied only at ${w.time.toFixed(1)} s, so by the maximum and not at home`);
  assert.equal(r.routing, undefined, `still routing 90 s after breaking (${homeAndChased() ? 'at home, chased' : 'not yet home'})`);
});

test('report 2: Routing troops at their own Keep strike back at an enemy in reach (#179)', () => {
  const { w, r, troops } = field(6, { x: 0, z: 0 });
  const keep = w.units.find(u => u.team === 0 && u.kind === 'base')!, toward = w.map.territories[0].rally, gap = distance(keep, toward);
  // On the ground beside the Keep, well inside the home radius (the muster point itself lies 68 m out, in front of the wall's gap).
  const keepRally = { x: keep.x + (toward.x - keep.x) / gap * 12, z: keep.z + (toward.z - keep.z) / gap * 12 };
  w.balance.routing.homeShare = 2; // the troops stand at home: without this they would rally at once; this test is about a Regiment that is still Routing
  rout(w, r); // in the open first: with `routing` on, a Regiment that is already at home does not break (ADR 0014), so it is moved home once it runs
  troops.forEach((unit, i) => { unit.x = keepRally.x + (i % 3) * 1.5; unit.z = keepRally.z + Math.floor(i / 3) * 1.5; unit.goal = { x: unit.x, z: unit.z }; });
  // The Keep's own fire is taken out of it so only the troops can hurt the enemy.
  for (const base of w.units.filter(u => u.team === 0 && u.kind === 'base')) Object.assign(base, { damage: 0, attackTimer: OUT });
  const enemy = dummyEnemy(w, keepRally.x + 3, keepRally.z);
  assert.equal(r.routing, true);
  run(w, 8);
  assert.ok(enemy.hp < OUT, 'no Routing troop struck the enemy standing 3 m from them at their own Keep');
});

/** A Routing Regiment of survivors that cannot move, and a footman wave ready to be recruited to it. */
function routingRegiment() {
  const { w, r, troops } = field(4, { x: -100, z: 100 });
  for (const unit of troops) unit.speed = 0;
  rout(w, r);
  const player = w.players[0];
  player.production.interval = 20;
  Object.assign(player, { gold: 10000, wood: 10000, ore: 10000 });
  player.production.counts = { footman: 1, archer: 0, musketeer: 0, knight: 0 };
  return { w, r, troops, player };
}
const recruitsOf = (w: World, before: Set<number>): Unit[] => w.units.filter(u => u.team === 0 && isTroopDefinition(u.kind) && !before.has(u.id));
function assertRecruitNotRouting(w: World, r: Regiment, recruit: Unit) {
  assert.equal(recruit.regiment, r.index);
  assert.notEqual(recruit.order, 'retreat', 'the recruit took the retreat order of the Routing Regiment');
  assert.equal(r.routing, true, 'the Regiment is still Routing: its survivors have not rallied');
}

test('report 3a: a recruit of the home Territory that joins a Routing Regiment does not arrive Routing (#180)', () => {
  const { w, r, player } = routingRegiment();
  const before = new Set(w.units.map(u => u.id));
  player.production.regiment = 0; player.production.timer = 0.01;
  step(w, 0.05);
  const [recruit] = recruitsOf(w, before);
  assert.ok(recruit, 'no recruit was raised');
  assertRecruitNotRouting(w, r, recruit);
});

test('report 3b: a recruit of a captured Territory that joins a Routing Regiment does not arrive Routing (#180)', () => {
  const { w, r } = routingRegiment();
  captureTerritory(w, 1, 0);
  w.territories[1].regiment = 0;
  const barracks = w.structures.find(s => s.site === 1 && s.structure === 'barracks')!;
  barracks.level = 1; barracks.spawnTimer = 0;
  const before = new Set(w.units.map(u => u.id));
  stepTerritory(w, 1, 0.05);
  const [recruit] = recruitsOf(w, before);
  assert.ok(recruit, 'no recruit was raised');
  assertRecruitNotRouting(w, r, recruit);
});

test('report 4 (passes today): a Regiment that marches, turns and re-forms with no enemy near keeps its Cohesion and never routs', () => {
  const { w, r, troops } = field(16, { x: -100, z: -40 });
  const ids = troops.map(u => u.id);
  let lowest = 100;
  const go = (action: object, seconds: number) => { assert.equal(applyAction(w, 0, { ids, regiments: [0], ...action }), true, JSON.stringify(action)); for (let t = 0; t < seconds * 20; t++) { step(w, 0.05); lowest = Math.min(lowest, r.cohesion); assert.equal(r.routing, undefined, `routed at ${w.time.toFixed(1)} s`); } };
  go({ type: 'order', order: 'move', point: { x: 50, z: -40 } }, 40);
  go({ type: 'formation', formation: 'wedge' }, 10);
  go({ type: 'order', order: 'move', point: { x: -90, z: -10 } }, 40); // turns about and marches back
  go({ type: 'formation', formation: 'column' }, 10);
  go({ type: 'formation', formation: 'wall' }, 10);
  go({ type: 'order', order: 'hold' }, 10);
  assert.equal(lowest, 100);
});

// #178: rally at base, in the field, and the maximum rout time.
test('#178: a Regiment that rallies at base faces the nearest Gate and engages an enemy inside the base', () => {
  const { w, r, troops } = field(6, { x: 0, z: 0 });
  const keep = w.map.territories[0].rally;
  troops.forEach((unit, i) => { unit.x = keep.x + (i % 3) * 1.5; unit.z = keep.z + Math.floor(i / 3) * 1.5; unit.goal = { x: unit.x, z: unit.z }; });
  for (const base of w.units.filter(u => u.team === 0 && u.kind === 'base')) Object.assign(base, { damage: 0, attackTimer: OUT });
  r.cohesion = 0; step(w, 0.05);
  assert.equal(r.routing, undefined, 'a Regiment standing at home did not rally');
  assert.equal(r.movement, 'hold');
  const gate = w.map.gates.find(g => g.territory === 0)!;
  const cx = troops.reduce((a, u) => a + u.x, 0) / troops.length, cz = troops.reduce((a, u) => a + u.z, 0) / troops.length;
  const want = Math.atan2(gate.x - cx, gate.z - cz);
  assert.ok(Math.abs(Math.atan2(Math.sin(r.facing - want), Math.cos(r.facing - want))) < 0.5, 'not facing the nearest Gate');
  const enemy = dummyEnemy(w, keep.x + 3, keep.z);
  run(w, 8);
  assert.ok(enemy.hp < OUT, 'the rallied Regiment did not engage an enemy inside the base');
});

test('#178: a rout in the field with no enemy near still rallies after the quiet time, where it stands', () => {
  const { w, r, troops } = field(6, { x: 0, z: 0 });
  for (const unit of troops) unit.speed = 0;
  rout(w, r);
  const t0 = w.time;
  run(w, 30, () => !r.routing);
  assert.equal(r.routing, undefined);
  assert.ok(Math.abs(w.time - t0 - w.balance.routing.rallySeconds) < 0.5, `rallied after ${(w.time - t0).toFixed(1)} s`);
});

test('#178: a rout that reaches the maximum time ends where the Regiment stands, even with an enemy near', () => {
  const { w, r, troops } = field(6, { x: 0, z: 0 });
  for (const unit of troops) unit.speed = 0;
  dummyEnemy(w, 8, 0);
  rout(w, r);
  const t0 = w.time, at = troops.map(u => ({ x: u.x, z: u.z }));
  run(w, w.balance.routing.maxSeconds - 2);
  assert.equal(r.routing, true, 'ended before the maximum');
  run(w, 4, () => !r.routing);
  assert.equal(r.routing, undefined, 'still routing past the maximum');
  assert.ok(Math.abs(w.time - t0 - w.balance.routing.maxSeconds) < 1);
  troops.forEach((u, i) => assert.ok(distance(u, at[i]) < 3, 'moved'));
});

test('#179: a Routing troop struck by a faster attacker strikes back and does not chase; one with a slower attacker keeps running', () => {
  for (const [attackerSpeed, strikes] of [[1.5, true], [0.5, false]] as const) {
    const { w, r, troops } = field(1, { x: -100, z: 100 });
    const [troop] = troops;
    w.balance.routing.homeShare = 2;
    rout(w, r);
    const attacker = Object.assign(spawn(w, 1, 'footman', { x: troop.x + 1.2, z: troop.z }, 0), { hp: OUT, maxHp: OUT, damage: 0, meleeDamage: 0, attackTimer: OUT, speed: troop.speed * w.balance.tuning.combat.retreatSpeedMultiplier * attackerSpeed });
    attacker.target = troop.id;
    const start = { x: troop.x, z: troop.z };
    const enemyHp = attacker.hp;
    run(w, 1);
    if (strikes) { assert.ok(attacker.hp < enemyHp, 'the cornered troop did not strike back'); assert.ok(distance(troop, start) < 3, 'it chased or ran instead of standing'); }
    else assert.ok(distance(troop, start) > 2 && attacker.hp === enemyHp, 'a troop with a slower attacker should keep running');
  }
});

test('#180: a waiting recruit can be ordered, does not count for the rally test, and joins the Regiment when it rallies with no assignment by hand', () => {
  const { w, r, troops, player } = routingRegiment();
  const before = new Set(w.units.map(u => u.id));
  player.production.regiment = 0; player.production.timer = 0.01;
  step(w, 0.05);
  const [recruit] = recruitsOf(w, before);
  assert.equal(recruit.waiting, true);
  assert.equal(recruit.order, 'move', 'it did not go to the muster point');
  player.production.interval = 0; // no more waves
  // Ordered on its own: accepted.
  assert.equal(applyAction(w, 0, { type: 'order', ids: [recruit.id], order: 'move', point: { x: recruit.x + 3, z: recruit.z - 3 } }), true);
  assert.equal(recruit.order, 'move');
  // It does not count: the survivors stand away from home and cannot move, so the rally clock (field, no enemy) alone ends the rout.
  const t0 = w.time;
  run(w, 30, () => !r.routing);
  assert.equal(r.routing, undefined);
  assert.ok(Math.abs(w.time - t0 - w.balance.routing.rallySeconds) < 0.5, 'the recruit changed when the Regiment rallied');
  assert.equal(recruit.waiting, undefined, 'the recruit is still waiting after the rally');
  assert.equal(recruit.tactical, false);
  assert.equal(recruit.order, r.movement);
  assert.ok(troops.length > 0);
});

test('#180: a waiting recruit standing home does not rally a Regiment whose survivors have not got home', () => {
  const { w, r, player } = routingRegiment();
  w.balance.routing.rallySeconds = 1e9; w.balance.routing.heroRallySeconds = 1e9;
  const before = new Set(w.units.map(u => u.id));
  player.production.regiment = 0; player.production.timer = 0.01;
  step(w, 0.05);
  const [recruit] = recruitsOf(w, before);
  const keep = w.map.territories[0].base;
  Object.assign(recruit, { x: keep.x, z: keep.z });
  run(w, 10);
  assert.equal(r.routing, true);
});

test('#179 follow-up: Routing troops standing at the Territory muster point strike any enemy in reach', () => {
  const { w, r, troops } = field(6, { x: 0, z: 0 });
  const muster = w.map.territories[0].rally;
  w.balance.routing.homeShare = 2; // stay Routing
  rout(w, r); // in the open first (with `routing` on a Regiment at home does not break), then moved to the muster point
  troops.forEach((unit, i) => { unit.x = muster.x + (i % 3) * 1.5; unit.z = muster.z + Math.floor(i / 3) * 1.5; unit.goal = { x: unit.x, z: unit.z }; });
  const enemy = dummyEnemy(w, muster.x + 3, muster.z);
  run(w, 8);
  assert.ok(enemy.hp < OUT, 'no Routing troop at the muster point struck the enemy');
  // Beyond the muster radius they do not (no one is striking them, they keep running).
  const far = field(6, { x: 0, z: 0 });
  const w2 = far.w, m2 = w2.map.territories[0].rally, off = w2.balance.routing.musterRadius + 20;
  far.troops.forEach((unit, i) => { unit.x = m2.x + off + (i % 3) * 1.5; unit.z = m2.z - off + Math.floor(i / 3) * 1.5; unit.goal = { x: unit.x, z: unit.z }; });
  const e2 = dummyEnemy(w2, far.troops[0].x + 3, far.troops[0].z);
  w2.balance.routing.homeShare = 2;
  rout(w2, far.r);
  run(w2, 3);
  assert.equal(e2.hp, OUT, 'troops away from home and not struck should not strike');
});
