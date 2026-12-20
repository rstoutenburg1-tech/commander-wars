import assert from 'node:assert/strict';
import test from 'node:test';
import { actionRefusal, applyAction, bodyOverlapsBlockedGround, bodyRadius, buildHud, commandRegiment, createWorld, defaultSettings, distance, ownSelection, segmentCrossesBlockedGround, spawn, step, type Regiment, type Unit, type World } from '../src/game/core';
import { damageUnit, isRouting, kill, stepRegiments } from '../src/game/combat';
import { stepAI } from '../src/game/ai';
import { worldSnapshot } from '../src/network/delta';
import { EventEmitter } from 'node:events';
import { WebSocket } from 'ws';
import { RoomManager, type Room } from '../server/rooms.ts';
import { PROTOCOL_VERSION, type ServerMessage } from '../src/network/protocol.ts';
import { engagementWorld } from './fixtures/engagement-scenario';
import { BALANCES } from '../src/game/balance';

/** With `utility.switches.routing` on (#188, `CW_ROUTING=1 pnpm test:utility`) the `rout` Behaviour is the trigger and a Regiment at its base or beside its hero rallies at once instead of breaking (ADR 0014). */
const routingOn = BALANCES.default.utility.switches.routing;

// Routing (#150, ADR 0010): a Regiment whose cohesion reaches zero breaks and runs toward its Keep, ignoring orders, until it
// rallies (a few seconds out of combat, sooner near its hero); routing troops take extra damage from behind.

/** Seat 0's Regiment 0 of `count` soldiers on open ground, nobody else in the field (AI and production off, heroes removed). */
function field(count = 10, kind: 'footman' | 'knight' = 'footman', settings = defaultSettings()) {
  const w: World = createWorld(settings);
  w.aiEnabled = false;
  for (const player of w.players) player.production.interval = 0;
  w.units = w.units.filter(unit => unit.kind === 'base' || unit.kind === 'gate');
  const troops = Array.from({ length: count }, (_, i) => spawn(w, 0, kind, { x: -40 + (i % 5) * 2, z: Math.floor(i / 5) * 2 }, 0));
  commandRegiment(w, 0, 0, 'hold');
  return { w, r: regiment(w, 0, 0), troops };
}
const regiment = (w: World, team: number, index: number) => w.regiments.find(entry => entry.team === team && entry.index === index)!;
const run = (w: World, seconds: number, until: () => boolean = () => false) => { for (let tick = 0; tick < Math.round(seconds * 20) && !until(); tick++) step(w, 0.05); };
const anchor = (troops: Unit[]) => { const alive = troops.filter(u => u.hp > 0); return { x: alive.reduce((s, u) => s + u.x, 0) / alive.length, z: alive.reduce((s, u) => s + u.z, 0) / alive.length }; };
/** Breaks the Regiment: cohesion to zero, then one step so the rule sees it. Returns the time it broke. */
function rout(w: World, r: Regiment) { r.cohesion = 0; step(w, 0.05); assert.equal(isRouting(r), true, 'the regiment did not rout'); return w.time; }

test('a Regiment whose cohesion reaches zero routs: formation dropped, orders cleared, every soldier runs', () => {
  const { w, r, troops } = field(10);
  r.cohesion = w.balance.cohesion.casualtyLoss; // one more casualty breaks it
  const enemy = spawn(w, 1, 'footman', { x: -100, z: -100 });
  kill(w, troops[9], enemy);
  assert.equal(r.cohesion, 0);
  step(w, 0.05);
  assert.equal(r.routing, true);
  assert.equal(r.movement, 'retreat');
  assert.equal(r.target, undefined);
  assert.equal(r.march, undefined);
  for (const unit of troops.slice(0, 9)) { assert.equal(unit.order, 'retreat'); assert.equal(unit.target, undefined); }
  assert.equal(r.cohesion, 0);
});

test('a routing Regiment runs toward its own Keep at the run speed, whatever formation it was in', () => {
  const { w, r, troops } = field(10);
  r.formation = 'wall'; // a shield wall marches at 65%; a rout is a run, not a march
  const home = w.map.territories[0].rally, start = distance(anchor(troops), home);
  rout(w, r);
  run(w, 4);
  const covered = start - distance(anchor(troops), home);
  const runSpeed = w.balance.stats.footman.speed * w.balance.tuning.combat.retreatSpeedMultiplier;
  assert.ok(covered > runSpeed * 4 * 0.8, `covered ${covered.toFixed(1)} m toward the Keep in 4 s; run speed is ${runSpeed.toFixed(2)} m/s`);
  assert.ok(covered > w.balance.formations.wall.speed * w.balance.stats.footman.speed * 4 * 1.2, 'ran no faster than a shield wall marches');
  assert.equal(r.routing, true);
});

test('orders and formation changes to a routing Regiment are refused with the reason "routing"; mixed orders reach the rest', () => {
  const { w, r, troops } = field(6);
  const other = Array.from({ length: 4 }, (_, i) => spawn(w, 0, 'footman', { x: -20 + i * 2, z: 10 }, 1));
  commandRegiment(w, 0, 1, 'hold');
  rout(w, r);
  const ids = troops.map(u => u.id);
  const refused = [
    { type: 'order', ids, order: 'move', point: { x: 0, z: 0 } },
    { type: 'order', ids: [], regiments: [0], order: 'hold' },
    { type: 'formation', ids, formation: 'wedge' },
    { type: 'escort', ids, regiments: [0] },
    { type: 'assign', ids, index: 1 },
    { type: 'assign', ids: other.map(u => u.id), index: 0 },
  ];
  for (const action of refused) {
    assert.equal(applyAction(w, 0, action), false, JSON.stringify(action));
    const refusal = actionRefusal(w, 0, action);
    assert.equal(refusal?.reason, 'routing', JSON.stringify(action));
    assert.ok(refusal!.message.length > 0);
  }
  assert.equal(r.movement, 'retreat'); assert.equal(r.formation, 'line'); assert.equal(r.routing, true);
  for (const unit of troops) { assert.equal(unit.order, 'retreat'); assert.equal(unit.regiment, 0); assert.equal(unit.tactical, false); }
  // Direct calls (the AI, escort-all) are ignored as well.
  commandRegiment(w, 0, 0, 'advance', { x: 0, z: 0 });
  assert.equal(r.movement, 'retreat');
  // An order to both Regiments is accepted: the steady one obeys, the routing one keeps running.
  const both = { type: 'order', ids: [...ids, ...other.map(u => u.id)], order: 'move', point: { x: -30, z: 30 } };
  assert.equal(actionRefusal(w, 0, both), null);
  assert.equal(applyAction(w, 0, both), true);
  assert.equal(regiment(w, 0, 1).movement, 'move');
  assert.equal(r.movement, 'retreat');
  for (const unit of troops) { assert.equal(unit.order, 'retreat'); assert.equal(unit.tactical, false); }
  // Engagement and target priority are settings, not orders: they still change.
  assert.equal(applyAction(w, 0, { type: 'regimentSetting', indices: [0], field: 'engagement', value: 'defensive' }), true);
  assert.equal(r.engagement, 'defensive');
});

test('without its hero near, a routing Regiment rallies after 6 s with no enemy within 25 m: cohesion 40, holding, formed, takes orders', () => {
  const { w, r, troops } = field(10);
  const broke = rout(w, r);
  run(w, 6 - 0.15);
  assert.equal(r.routing, true, `rallied after ${(w.time - broke).toFixed(2)} s`);
  run(w, 0.3, () => !r.routing);
  assert.equal(r.routing, undefined, 'still routing 6 s after breaking');
  assert.ok(Math.abs(w.time - broke - w.balance.routing.rallySeconds) < 0.06, `rallied after ${(w.time - broke).toFixed(2)} s`);
  assert.equal(r.cohesion, w.balance.routing.ralliedCohesion);
  assert.equal(r.cohesion, 40);
  assert.equal(r.movement, 'hold');
  for (const unit of troops) assert.equal(unit.order, 'hold');
  // Re-forms: the soldiers walk back into their slots round where the Regiment stands.
  run(w, 8);
  const centre = anchor(troops);
  assert.ok(troops.every(unit => distance(unit, unit.goal) < 1), 'did not re-form');
  assert.ok(troops.every(unit => distance(unit, centre) < 8), 'the re-formed regiment is scattered');
  // Takes orders again.
  assert.equal(applyAction(w, 0, { type: 'order', ids: troops.map(u => u.id), order: 'move', point: { x: -40, z: 0 } }), true);
  assert.equal(r.movement, 'move');
});

test('with its hero within 20 m (or in the Regiment) a routing Regiment rallies after 3 s', { skip: routingOn && 'with routing on a Regiment that breaks beside its hero rallies at once and never runs (ADR 0014); the 3 s rule for a hero that arrives later is tested in tests/behaviour-routing.test.ts' }, () => {
  for (const offset of [0, 15]) {
    const { w, r, troops } = field(10);
    const centre = anchor(troops);
    const hero = spawn(w, 0, 'hero', { x: centre.x + offset, z: centre.z });
    hero.speed = 0; // stays where it is: the soldiers run past it, and stay within 20 m for the 3 s
    const broke = rout(w, r);
    run(w, 3 - 0.15);
    assert.equal(r.routing, true, `hero ${offset} m away: rallied after ${(w.time - broke).toFixed(2)} s`);
    run(w, 0.3, () => !r.routing);
    assert.equal(r.routing, undefined, `hero ${offset} m away: still routing 3 s after breaking`);
    assert.ok(Math.abs(w.time - broke - w.balance.routing.heroRallySeconds) < 0.06);
  }
});

test('a hero further than 20 m does not hurry a routing Regiment', () => {
  const { w, r, troops } = field(10);
  const centre = anchor(troops), hero = spawn(w, 0, 'hero', { x: centre.x + 40, z: centre.z - 30 });
  hero.speed = 0;
  rout(w, r);
  run(w, 4);
  assert.equal(r.routing, true);
});

test('an enemy within 25 m keeps the Regiment routing; the clock starts when the last one is gone', () => {
  const { w, r, troops } = field(6);
  const enemy = spawn(w, 1, 'footman', { x: -36, z: -12 });
  Object.assign(enemy, { speed: 0, attackTimer: 1e9, hp: 1e6, maxHp: 1e6 });
  for (const unit of troops) unit.speed = 0; // nobody can get away
  rout(w, r);
  run(w, 10);
  assert.equal(r.routing, true, 'rallied with an enemy 12 m away');
  enemy.hp = 0; run(w, 0.05);
  const quiet = w.time;
  run(w, 6.3, () => !r.routing);
  assert.equal(r.routing, undefined);
  assert.ok(Math.abs(w.time - quiet - 6) < 0.11, `rallied ${(w.time - quiet).toFixed(2)} s after the enemy fell`);
});

test('routing soldiers take 50% more damage from behind; their formation gives no frontal cover and no flank penalty', () => {
  const { w, r, troops } = field(4);
  r.formation = 'column'; // 30% more from the flanks while formed
  rout(w, r);
  const victim = troops[0];
  const hit = (dx: number, dz: number) => {
    victim.facing = 0; victim.hp = victim.maxHp;
    const attacker = spawn(w, 1, 'footman', { x: victim.x + dx, z: victim.z + dz });
    damageUnit(w, victim, attacker, 20);
    attacker.hp = 0; w.units = w.units.filter(u => u.hp > 0);
    return victim.maxHp - victim.hp;
  };
  assert.ok(Math.abs(hit(0, -2) - 20 * w.balance.routing.rearDamageMultiplier) < 1e-9, 'from behind');
  assert.equal(w.balance.routing.rearDamageMultiplier, 1.5);
  assert.ok(Math.abs(hit(0, 2) - 20) < 1e-9, 'from the front');
  assert.ok(Math.abs(hit(2, 0) - 20) < 1e-9, 'from the side');
  // A formed column hit from behind takes only its flank penalty.
  const formed = field(4);
  formed.r.formation = 'column'; formed.r.facing = 0;
  const target = formed.troops[0], attacker = spawn(formed.w, 1, 'footman', { x: target.x, z: target.z - 2 });
  damageUnit(formed.w, target, attacker, 20);
  assert.ok(Math.abs(target.maxHp - target.hp - 20 * (1 + formed.w.balance.formations.column.flankIncrease)) < 1e-9);
});

test('cohesion falls with hits to the flank and rear, not to the front, and recovers only out of combat', () => {
  const { w, r, troops } = field(4);
  r.facing = 0; r.cohesion = 100;
  const victim = troops[0];
  const hit = (dx: number, dz: number) => {
    const before = r.cohesion, attacker = spawn(w, 1, 'footman', { x: victim.x + dx, z: victim.z + dz });
    damageUnit(w, victim, attacker, 1);
    attacker.hp = 0; w.units = w.units.filter(u => u.hp > 0);
    return before - r.cohesion;
  };
  assert.equal(hit(0, 2), 0);
  assert.equal(hit(2, 0), w.balance.cohesion.flankHitLoss);
  assert.equal(hit(0, -2), w.balance.cohesion.rearHitLoss);
  assert.ok(w.balance.cohesion.rearHitLoss > w.balance.cohesion.flankHitLoss && w.balance.cohesion.flankHitLoss > 0);
  // Engaged: no recovery. Out of combat: the usual recovery.
  r.cohesion = 50; r.engagedSince = w.time; r.engagedUntil = w.time + 10;
  for (let i = 0; i < 20; i++) stepRegiments(w, 0.05);
  assert.equal(r.cohesion, 50);
  r.engagedUntil = w.time;
  for (let i = 0; i < 20; i++) stepRegiments(w, 0.05);
  assert.ok(r.cohesion > 50);
});

test('AI Regiments rout and rally by the same rule and the AI cannot order a routing Regiment', () => {
  const settings = defaultSettings();
  settings.slots.forEach(slot => { slot.controller = 'ai'; });
  const { w, r, troops } = field(10, 'footman', settings);
  // This AI wants to march out at once, so it would order every Regiment it may.
  Object.assign(w.balance.aiDifficulties[w.players[0].difficulty], { firstAttack: 0, minAttackArmy: 1 });
  const formation = r.formation;
  const broke = rout(w, r);
  w.aiEnabled = true;
  for (const player of w.players) player.aiTimer = 0;
  stepAI(w, 0.05);
  assert.equal(r.movement, 'retreat'); assert.equal(r.formation, formation); assert.equal(r.routing, true);
  for (const unit of troops) { assert.equal(unit.order, 'retreat'); assert.equal(unit.regiment, 0); }
  w.aiEnabled = false;
  run(w, 7, () => !r.routing);
  assert.equal(r.routing, undefined);
  assert.ok(Math.abs(w.time - broke - 6) < 0.06);
  // Rallied: the AI's next decision is obeyed.
  assert.equal(r.movement, 'hold');
  w.aiEnabled = true; w.players[0].aiTimer = 0;
  stepAI(w, 0.05);
  assert.equal(r.movement, 'advance');
});

test('the snapshot and the HUD say a Regiment is routing; both drop the field when it rallies', () => {
  const { w, r, troops } = field(6);
  rout(w, r);
  const snapshot = worldSnapshot(w).regiments.find(entry => entry.team === 0 && entry.index === 0)!;
  assert.equal(snapshot.routing, true);
  const hud = buildHud(w, 0, ownSelection(w, 0, { ids: troops.map(u => u.id), regiments: [] }));
  assert.deepEqual(hud.selection.regiments, [{ index: 0, name: 'Regiment 1', size: 6, cohesion: 0, routing: true }]);
  run(w, 7, () => !r.routing);
  assert.equal(worldSnapshot(w).regiments.find(entry => entry.team === 0 && entry.index === 0)!.routing, undefined);
  assert.equal('routing' in buildHud(w, 0, ownSelection(w, 0, { ids: troops.map(u => u.id), regiments: [] })).selection.regiments![0], false);
});

test('a routing Regiment whose last soldier falls stops routing: it holds at the rallied cohesion, so its next recruits do not break', () => {
  const { w, r, troops } = field(3);
  rout(w, r);
  for (const unit of troops) unit.hp = 0;
  step(w, 0.05);
  assert.equal(r.routing, undefined);
  assert.equal(r.cohesion, w.balance.routing.ralliedCohesion); assert.equal(r.movement, 'hold');
  const recruit = spawn(w, 0, 'footman', { x: -40, z: 0 }, 0);
  step(w, 0.05);
  assert.equal(r.routing, undefined); assert.notEqual(recruit.order, 'retreat');
});

// ---- server: the refusal reaches the client as `error` `code: "action-refused"`, `reason: "routing"` ----------------------

class FakeSocket extends EventEmitter {
  readyState: number = WebSocket.OPEN; bufferedAmount = 0; readonly received: ServerMessage[] = [];
  send(text: string) { this.received.push(JSON.parse(text)); }
  close() { this.readyState = WebSocket.CLOSED; }
}

test('the server answers an order or a card command for a routing Regiment with the reason "routing"', () => {
  let wall = 0; const clock = () => wall;
  const manager = new RoomManager({ clock }), host = new FakeSocket();
  manager.attach(host as unknown as WebSocket);
  const send = (message: object) => host.emit('message', Buffer.from(JSON.stringify(message)), false);
  const settings = defaultSettings();
  settings.slots[1].controller = 'ai'; settings.slots[1].alliance = 1; settings.slots[2].controller = 'closed'; settings.slots[3].controller = 'closed';
  send({ type: 'create', version: PROTOCOL_VERSION, name: 'Host', settings });
  send({ type: 'start' });
  const room: Room = [...manager.rooms.values()][0];
  clearInterval(room.tickTimer);
  try {
    const w = room.world!, r = regiment(w, 0, 0), troops = w.units.filter(u => u.team === 0 && u.kind === 'footman');
    w.balance.routing.homeShare = 2; // these troops start at home: this test is about refusing orders, so keep them Routing (#178)
    // With `routing` on a Regiment at home does not break (ADR 0014), so they are put on open ground first.
    for (const u of troops) { u.x = -40 + (u.id % 5) * 2; u.z = 0; u.goal = { x: u.x, z: u.z }; }
    r.cohesion = 0; wall += 50; manager['tickRoom'](room);
    assert.equal(r.routing, true);
    const refused = () => { const error = host.received.at(-1) as Extract<ServerMessage, { type: 'error' }> & { reason?: string }; assert.equal(error.type, 'error'); assert.equal(error.code, 'action-refused'); assert.equal(error.reason, 'routing'); };
    send({ type: 'action', sequence: 1, action: { type: 'order', ids: troops.map(u => u.id), order: 'move', point: { x: 0, z: 0 } } });
    assert.deepEqual(host.received.at(-2), { type: 'actionResult', sequence: 1, accepted: false });
    refused();
    send({ type: 'selection', ids: troops.map(u => u.id) });
    send({ type: 'card', sequence: 2, id: 'move', point: { x: 0, z: 0 } });
    assert.deepEqual(host.received.at(-2), { type: 'actionResult', sequence: 2, accepted: false });
    refused();
    assert.equal(r.movement, 'retreat');
  } finally { manager.close(); }
});

test('a charge shakes its target by 22 cohesion in all, shared over the riders: two charging wedges do not both break at first contact', () => {
  const { world, sides } = engagementWorld('wedge', 'knight', 20, 60);
  const regiments = [0, 1].map(team => regiment(world, team, 0));
  for (const entry of regiments) entry.engagement = 'charge';
  let contact: number | undefined;
  for (let tick = 0; tick < 20 * 60 && (contact === undefined || world.time - contact < 4); tick++) {
    step(world, 0.05);
    contact ??= regiments[0].engagedSince;
    if (contact !== undefined) for (const entry of regiments) assert.equal(entry.routing, undefined, `team ${entry.team} broke ${(world.time - contact).toFixed(1)} s after contact with ${sides[entry.team].filter(u => u.hp > 0).length} riders alive`);
  }
  assert.ok(contact !== undefined, 'the wedges never met');
});

test('a long march with no enemy in sight costs no cohesion and never breaks the Regiment', () => {
  const w: World = createWorld();
  w.aiEnabled = false;
  for (const player of w.players) player.production.interval = 0;
  w.units = w.units.filter(unit => unit.kind === 'base' || unit.kind === 'gate');
  // Open ground: 150 m due east along z = -40 (as in formations-hold.test.ts).
  const troops = Array.from({ length: 16 }, (_, i) => spawn(w, 0, 'footman', { x: -100 - (i % 4) * 2, z: -40 + Math.floor(i / 4) * 2 }, 0));
  const r = regiment(w, 0, 0);
  r.formation = 'wall';
  assert.equal(applyAction(w, 0, { type: 'order', ids: troops.map(u => u.id), regiments: [0], order: 'move', point: { x: 50, z: -40 } }), true);
  let lowest = 100;
  for (let tick = 0; tick < 20 * 100; tick++) { step(w, 0.05); lowest = Math.min(lowest, r.cohesion); assert.equal(r.routing, undefined, `routed at ${w.time.toFixed(1)} s`); }
  assert.equal(lowest, 100);
});

test('the boss within 25 m counts as an enemy near (as a Keep or soldiers in a tower do): no rally beside it', () => {
  const { w, r, troops } = field(4);
  for (const unit of troops) unit.speed = 0;
  const boss = spawn(w, 4, 'boss', { x: -40, z: 15 });
  Object.assign(boss, { speed: 0, attackTimer: 1e9 });
  rout(w, r);
  run(w, 8);
  assert.equal(r.routing, true, 'rallied beside the boss');
});

// Joined with solid ground (#142, ADR 0009) and the hero in formation (#143, ADR 0008).

test('routing soldiers pressed against their own base wall run round it, through the gate and home; no body touches solid ground', () => {
  const w: World = createWorld();
  w.aiEnabled = false;
  for (const player of w.players) player.production.interval = 0;
  w.units = w.units.filter(unit => unit.kind === 'base' || unit.kind === 'gate');
  // Never rallies on the way: the whole run home is measured.
  w.balance.routing.rallySeconds = 1e9; w.balance.routing.heroRallySeconds = 1e9; w.balance.routing.homeShare = 2; w.balance.routing.maxSeconds = 1e9; // (#178: reaching home, or the maximum, would rally it)
  // Seat 0's gate wall runs along the diagonal through its gate; these places are 3 and 6 m outside it, up to 40 m either side of the opening.
  const gate = { x: -153.6, z: 153.6 }, along = { x: Math.SQRT1_2, z: Math.SQRT1_2 }, out = { x: Math.SQRT1_2, z: -Math.SQRT1_2 };
  const starts = [-40, -25, -12, 12, 25, 40].flatMap(t => [3, 6].map(o => ({ x: gate.x + along.x * t + out.x * o, z: gate.z + along.z * t + out.z * o })));
  const troops = starts.map((p, i) => spawn(w, 0, i % 2 ? 'knight' : 'footman', p, 0));
  commandRegiment(w, 0, 0, 'hold');
  const r = regiment(w, 0, 0), home = w.map.territories[0].rally;
  rout(w, r);
  let overlaps = 0, crossings = 0;
  for (let tick = 0; tick < 20 * 60; tick++) {
    const before = troops.map(u => ({ x: u.x, z: u.z }));
    step(w, 0.05);
    troops.forEach((u, i) => {
      if (bodyOverlapsBlockedGround(w, u, bodyRadius(w, u))) overlaps++;
      if (segmentCrossesBlockedGround(w, before[i], u)) crossings++;
    });
  }
  assert.equal(r.routing, true);
  assert.equal(overlaps, 0, 'a routing body overlapped solid ground');
  assert.equal(crossings, 0, 'a routing step crossed solid ground');
  for (const u of troops) assert.ok(distance(u, home) < 15, `a ${u.kind} stood ${distance(u, home).toFixed(0)} m from home after 60 s of routing, at ${u.x.toFixed(1)}, ${u.z.toFixed(1)}`);
});

test('a Regiment that routs lets its joined hero go: the hero stands and fights, and never joins a routing Regiment', { skip: routingOn && 'with routing on a Regiment with its hero joined is beside its hero and rallies at once instead of breaking (ADR 0014); tests/behaviour-routing.test.ts covers it' }, () => {
  const { w, r, troops } = field(10);
  const centre = anchor(troops), hero = spawn(w, 0, 'hero', { x: centre.x, z: centre.z - 6 });
  assert.equal(applyAction(w, 0, { type: 'order', ids: [...troops.map(u => u.id), hero.id], regiments: [0], order: 'move', point: { x: -40, z: 30 } }), true);
  assert.equal(r.hero, hero.id, 'the hero joined the Regiment');
  run(w, 1);
  rout(w, r);
  run(w, 0.1);
  assert.equal(r.hero, undefined, 'the hero is still joined to a routing Regiment');
  assert.notEqual(hero.order, 'retreat', 'the hero ran with the rout');
  const stood = { x: hero.x, z: hero.z };
  // Ordered again with its routing Regiment, the hero obeys alone: it does not join it.
  assert.equal(applyAction(w, 0, { type: 'order', ids: [...troops.map(u => u.id), hero.id], regiments: [0], order: 'move', point: { x: -20, z: 0 } }), true);
  assert.equal(r.hero, undefined);
  assert.equal(r.routing, true);
  assert.equal(hero.order, 'move');
  run(w, 1);
  assert.ok(distance(hero, stood) > 1, 'the hero did not take its own order');
});
