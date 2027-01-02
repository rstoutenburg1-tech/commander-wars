import assert from 'node:assert/strict';
import test from 'node:test';
import { damageUnit } from '../src/game/combat';
import { actionRefusal, applyAction, createWorld, defaultSettings, distance, spawn, step, type GameAction, type Point, type Unit, type World } from '../src/game/core';
import { buildRefusal, canSee, stepSight, wallRefusal } from '../src/game/kingdom';
import { unitDefinition, type Kind } from '../src/game/units';
import { quantize } from '../src/network/delta';
import { seatSnapshot } from '../src/network/seat-snapshot';

// Kingdom mode (ADR 0016), fog of war: a building order on ground out of sight is walked to, looked at and then carried out.

function kingdom(): World {
  const settings = { ...defaultSettings(), mode: 'kingdom' as const };
  settings.slots.forEach((slot, i) => { slot.alliance = i; slot.controller = 'human'; });
  return createWorld(settings);
}
const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); each?.(); } };
function until(w: World, limit: number, done: () => boolean, each?: () => void) {
  const from = w.time;
  while (!done()) { assert.ok(w.time - from < limit, `not done within ${limit} s`); step(w, 0.05); each?.(); }
}
function look(w: World) { w.step = (w.step ?? 0) + 1; w.time += 0.05; stepSight(w); }
/** A finished thing of a seat, where it is asked for. */
function put(w: World, team: number, kind: Kind, at: Point, yaw = 0): Unit {
  const unit = spawn(w, team, kind, { x: at.x, z: at.z }, -1);
  unit.x = at.x; unit.z = at.z; unit.goal = { x: at.x, z: at.z };
  const footprint = unitDefinition(kind).footprint;
  if (footprint) unit.footprint = { ...footprint, yaw };
  return unit;
}
const act = (w: World, action: GameAction, seat = 0) => assert.equal(applyAction(w, seat, action), true, `${action.type}: ${actionRefusal(w, seat, action)?.reason}`);
const notices = (w: World, seat = 0) => w.players[seat].notices ?? [];
const stock = (w: World) => { const { gold, wood, ore } = w.players[0]; return [gold, wood, ore]; };
const message = (w: World, seat = 0) => JSON.stringify(quantize(seatSnapshot(w, seat)));
const own = (w: World, kind: string) => w.units.filter(u => u.team === 0 && u.kind === kind && u.hp > 0);

/** Seat 0 with a finished Keep, plenty to pay with, and its builder; nothing else of anyone's but builders far off. */
function set(builders = 1) {
  const w = kingdom(), start = w.kingdom!.starts[0];
  w.units = w.units.filter(u => u.kind === 'builder' || u.kind === 'base');
  Object.assign(w.players[0], { gold: 9000, wood: 9000, ore: 9000, tier: 3 });
  const keep = own(w, 'base')[0];
  const men = own(w, 'builder');
  while (men.length < builders) men.push(put(w, 0, 'builder', { x: men[0].x + 2 * men.length, z: men[0].z }));
  look(w);
  return { w, start, keep, builder: men[0], builders: men };
}
/** A place the check of `id` allows, at least `away` metres from the Keep toward the middle of the Map, so out of everyone's sight. */
function far(w: World, id: string, away = 110): Point {
  const start = w.kingdom!.starts[0], inward = Math.atan2(-start.z, -start.x);
  for (let d = away; d < away + 90; d += 5) for (const turn of [0, 0.12, -0.12, 0.25, -0.25, 0.4, -0.4]) {
    const at = { x: start.x + Math.cos(inward + turn) * d, z: start.z + Math.sin(inward + turn) * d };
    if (!buildRefusal(w, 0, id, at, 0)) return at;
  }
  throw new Error(`no place for ${id}`);
}
const build = (w: World, building: string, point: Point, ids?: number[]): GameAction => ({ type: 'build', building, point, yaw: 0, ids });

for (const [id, kind] of [['farm', 'farm'], ['barracks', 'barracks'], ['gate', 'timbergate'], ['tower', 'timbertower']] as const) {
  test(`a ${id} on ground out of sight is planned, walked to, looked at and then paid for and placed`, () => {
    const { w, builder } = set(), at = far(w, id), before = stock(w), units = w.units.length;
    assert.equal(actionRefusal(w, 0, build(w, id, at)), null);
    act(w, build(w, id, at));
    assert.deepEqual(stock(w), before, 'nothing paid or reserved');
    assert.equal(w.units.length, units, 'nothing stands');
    assert.equal(builder.plan?.building, id);
    assert.equal(builder.job, undefined);
    until(w, 120, () => own(w, kind).length === 1, () => assert.ok(own(w, kind).length || stock(w).every((n, i) => n === before[i])));
    const site = own(w, kind)[0];
    assert.ok(site.build);
    assert.equal(builder.plan, undefined);
    assert.equal(builder.job, site.id);
    assert.ok(distance(site, at) < 1);
    assert.ok(stock(w).some((n, i) => n < before[i]), 'paid then');
    assert.ok(distance(builder, at) > 3, 'as soon as the ground was seen, not on arrival');
  });
}

test('a Gold Mine clicked on a Deposit out of sight is built once the builder has looked at it', () => {
  const { w, builder } = set(), deposit = w.kingdom!.deposits.find(d => d.id.startsWith('deposit-0-') && d.resource === 'gold')!;
  assert.ok(distance(builder, deposit) > 40);
  act(w, build(w, 'goldmine', deposit, [builder.id]));
  assert.deepEqual(builder.plan!.point, { x: deposit.x, z: deposit.z });
  until(w, 120, () => own(w, 'goldmine').length === 1);
  assert.equal(own(w, 'goldmine')[0].deposit, deposit.id);
});

test('the ground asked for is the footprint and its margin: a mine is built at once when that is in sight', () => {
  const { w, builder } = set(), deposit = w.kingdom!.deposits.find(d => d.id.startsWith('deposit-0-') && d.resource === 'gold')!;
  const { halfWidth, halfDepth } = unitDefinition('goldmine').footprint!, margin = w.balance.kingdom.placement.margin, sight = w.balance.kingdom.sight.radius.builder;
  const corner = Math.hypot(halfWidth + margin, halfDepth + margin);
  const stand = (away: number) => { builder.x = deposit.x + away; builder.z = deposit.z; builder.goal = { x: builder.x, z: builder.z }; look(w); };
  stand(sight - corner - 0.3);
  act(w, build(w, 'goldmine', deposit));
  assert.equal(own(w, 'goldmine').length, 1, `at once from ${(sight - corner).toFixed(1)} m`);
  act(w, { type: 'cancelBuild', id: own(w, 'goldmine')[0].id });
  stand(sight);
  act(w, build(w, 'goldmine', deposit));
  assert.equal(own(w, 'goldmine').length, 0);
  assert.ok(builder.plan, 'the far side of the mine is out of sight from there');
});

test('a wall line partly out of sight is planned as a whole, walked along and then built', () => {
  const { w, builder, start } = set();
  const inward = Math.atan2(-start.z, -start.x), at = (d: number) => ({ x: start.x + Math.cos(inward) * d, z: start.z + Math.sin(inward) * d });
  let line: GameAction | undefined;
  for (let d = 25; !line && d < 90; d += 5) if (!wallRefusal(w, 0, at(d), at(d + 100))) line = { type: 'buildWall', from: at(d + 100), to: at(d) };
  assert.ok(line);
  const before = stock(w);
  act(w, line!);
  assert.equal(own(w, 'timberwall').length, 0, 'not even the part in sight');
  assert.deepEqual(stock(w), before);
  assert.ok(builder.plan!.from && builder.plan!.to);
  assert.ok(distance(builder, builder.plan!.from!) <= distance(builder, builder.plan!.to!), 'walked from the nearer end');
  until(w, 150, () => own(w, 'timberwall').length > 0);
  assert.ok(own(w, 'timberwall').length >= 12, 'the whole line at once');
  assert.equal(builder.plan, undefined);
  assert.ok(builder.job !== undefined);
  assert.ok(stock(w)[1] < before[1]);
});

test('what only the seat\'s own knowledge decides is answered at once, and there is no unknown-ground', () => {
  const { w, start } = set(), at = far(w, 'farm');
  const reason = (action: GameAction) => actionRefusal(w, 0, action)?.reason;
  const rich = stock(w);
  Object.assign(w.players[0], { gold: 0, wood: 0, ore: 0 });
  assert.equal(reason(build(w, 'farm', at)), 'cost');
  Object.assign(w.players[0], { gold: rich[0], wood: rich[1], ore: rich[2], tier: 1 });
  assert.equal(reason(build(w, 'market', at)), 'needs-tier');
  w.players[0].tier = 3;
  assert.equal(reason(build(w, 'farm', { x: w.map.size.half + 5, z: 0 })), 'off-map');
  assert.equal(reason(build(w, 'goldmine', at)), 'needs-deposit');
  assert.equal(reason(build(w, 'farm', { x: start.x + 8, z: start.z })), 'blocked', 'the known Keep');
  assert.equal(reason(build(w, 'farm', w.kingdom!.deposits[5])), 'blocked', 'ground of the Map');
  assert.equal(reason(build(w, 'farm', w.map.merchant)), 'blocked');
  assert.equal(reason(build(w, 'farm', at)), undefined);
});

test('a plan that is refused when its ground is seen ends there: told with the building\'s name, nothing paid, the builder stands', () => {
  const cases: { id: string; name: string; why: RegExp; spoil: (w: World, at: Point) => void }[] = [
    { id: 'farm', name: 'Farm', why: /in the way/, spoil: (w, at) => { put(w, 1, 'farm', { x: at.x + 3, z: at.z }); } },
    { id: 'goldmine', name: 'Gold Mine', why: /Deposit is taken/, spoil: (w, at) => { const deposit = w.kingdom!.deposits.find(d => distance(d, at) < 1)!; put(w, 1, 'goldmine', deposit).deposit = deposit.id; } },
    { id: 'barracks', name: 'Barracks', why: /Need 120 gold/, spoil: w => { Object.assign(w.players[0], { gold: 0, wood: 0, ore: 0 }); } },
    { id: 'tower', name: 'Timber Tower', why: /in the way/, spoil: (w, at) => { put(w, 1, 'farm', at); } },
  ];
  for (const c of cases) {
    const { w, builder } = set(), at = c.id === 'goldmine' ? w.kingdom!.deposits.find(d => d.id.startsWith('deposit-0-') && d.resource === 'gold')! : far(w, c.id);
    act(w, build(w, c.id, at));
    c.spoil(w, at);
    const before = stock(w);
    until(w, 120, () => !builder.plan);
    assert.equal(notices(w).filter(n => n.startsWith(`${c.name}: `) && c.why.test(n)).length, 1, `${c.name}: ${notices(w).join(' | ')}`);
    assert.deepEqual(stock(w), before);
    assert.equal(w.units.filter(u => u.team === 0 && u.build).length, 0);
    assert.equal(builder.order, 'hold');
    const stood = { x: builder.x, z: builder.z };
    run(w, 3);
    assert.ok(distance(builder, stood) < 0.5);
  }
});

test('a plan ends with another order, with its builder, or when it is cancelled, and nothing is built', () => {
  const endings: Record<string, (s: ReturnType<typeof set>) => void> = {
    move: ({ w, builder, start }) => act(w, { type: 'order', ids: [builder.id], order: 'move', point: start }),
    hold: ({ w, builder }) => act(w, { type: 'order', ids: [builder.id], order: 'hold' }),
    work: ({ w, builder, keep }) => { keep.hp = keep.maxHp / 2; act(w, { type: 'work', ids: [builder.id], target: keep.id }); },
    cancel: ({ w, builder }) => act(w, { type: 'cancelBuild', id: builder.id }),
    death: ({ w, builder }) => damageUnit(w, builder, put(w, 1, 'hero', builder), 1e6),
  };
  for (const [name, end] of Object.entries(endings)) {
    const s = set(), at = far(s.w, 'farm'), before = stock(s.w);
    act(s.w, build(s.w, 'farm', at));
    run(s.w, 2);
    end(s);
    assert.ok(!s.builder.plan || s.builder.hp <= 0, name);
    s.w.units = s.w.units.filter(u => u.team === 0 || u.kind === 'builder' || u.kind === 'base');
    run(s.w, 100);
    assert.equal(own(s.w, 'farm').length, 0, name);
    assert.equal(stock(s.w)[1] >= before[1] - (name === 'work' ? before[1] : 0), true, name);
    assert.equal(notices(s.w).filter(n => n.startsWith('Farm')).length, 0, name);
  }
});

test('builders sent together share a plan: built once, paid once; one called away leaves the others to it; cancelling ends it for all', () => {
  const s = set(3), { w, builders } = s, at = far(w, 'farm'), ids = builders.map(u => u.id), wood = w.players[0].wood;
  act(w, build(w, 'farm', at, ids));
  assert.ok(builders.every(u => u.plan?.building === 'farm'));
  act(w, { type: 'order', ids: [builders[2].id], order: 'move', point: s.start });
  until(w, 120, () => own(w, 'farm').length > 0);
  run(w, 1);
  assert.equal(own(w, 'farm').length, 1);
  assert.equal(wood - w.players[0].wood, w.balance.kingdom.buildings.farm.cost.wood);
  assert.deepEqual(builders.map(u => u.job === own(w, 'farm')[0].id), [true, true, false]);
  const t = set(2);
  act(t.w, build(t.w, 'farm', at, t.builders.map(u => u.id)));
  act(t.w, { type: 'cancelBuild', id: t.builders[1].id });
  assert.ok(t.builders.every(u => !u.plan));
});

test('with no builder named or free the nearest is sent, so the answer is that of a place in sight', () => {
  const { w, builder, keep } = set(), at = far(w, 'farm');
  keep.hp = keep.maxHp / 2;
  act(w, { type: 'work', ids: [builder.id], target: keep.id });
  act(w, build(w, 'farm', at));
  assert.equal(builder.plan?.building, 'farm');
  assert.equal(builder.job, undefined);
});

test('a plan whose ground cannot be got near ends with a notice', () => {
  const { w, builder, start } = set(), at = far(w, 'farm');
  act(w, build(w, 'farm', at));
  // Shut in where he stands.
  const wall = (dx: number, dz: number, yaw: number) => { const u = put(w, 0, 'farm', { x: builder.x + dx, z: builder.z + dz }, yaw); u.footprint = { halfWidth: 12, halfDepth: 2, yaw }; return u; };
  wall(0, 10, 0); wall(0, -10, 0); wall(10, 0, Math.PI / 2); wall(-10, 0, Math.PI / 2);
  look(w);
  assert.ok(start);
  until(w, 90, () => !builder.plan);
  assert.equal(notices(w).filter(n => /^Farm: .*cannot get close enough/.test(n)).length, 1, notices(w).join(' | '));
  assert.equal(own(w, 'farm').length, 4);
});

test('the plan is on the owner\'s builder for the ghost, and no other seat is sent it', () => {
  const { w, builder } = set(), at = far(w, 'farm');
  const watcher = put(w, 1, 'footman', { x: builder.x + 6, z: builder.z });
  look(w);
  act(w, build(w, 'farm', at));
  const mine = seatSnapshot(w, 0).units.find(u => u.id === builder.id)!;
  assert.deepEqual([mine.plan?.building, mine.plan?.point, mine.plan?.yaw], ['farm', at, 0]);
  assert.equal(canSee(w, 1, builder), true);
  const theirs = seatSnapshot(w, 1).units.find(u => u.id === builder.id)!;
  assert.equal(theirs.plan, undefined);
  assert.ok(!message(w, 1).includes('"plan"'));
  assert.ok(watcher);
});

test('two Worlds that differ only in hidden things answer a grid of places alike, and part only once the ground is seen', t => {
  const make = () => set();
  const probe = make().w, start = probe.kingdom!.starts[0], inward = Math.atan2(-start.z, -start.x);
  let planned = 0, differed = 0, refused = 0;
  for (const away of [70, 100, 130]) for (const turn of [-0.3, 0, 0.3]) for (const id of ['farm', 'barracks', 'tower']) {
    const at = { x: start.x + Math.cos(inward + turn) * away, z: start.z + Math.sin(inward + turn) * away };
    const clean = make(), laden = make();
    // Beyond the point, over the ground the building would take, and out of the way there: routes go by the true ground.
    const beyond = id === 'farm' ? 14 : id === 'barracks' ? 16 : 10;
    const hidden = put(laden.w, 1, 'farm', { x: at.x + Math.cos(inward + turn) * beyond, z: at.z + Math.sin(inward + turn) * beyond });
    look(clean.w); look(laden.w);
    assert.equal(canSee(laden.w, 0, hidden), false);
    const order = build(clean.w, id, at), answer = actionRefusal(clean.w, 0, order);
    assert.deepEqual(actionRefusal(laden.w, 0, order), answer, `${id} at ${away}, ${turn}`);
    if (answer) { refused++; continue; }
    act(clean.w, order); act(laden.w, order);
    planned++;
    for (let tick = 0; tick < 1600 && !canSee(laden.w, 0, hidden); tick++) {
      assert.equal(message(laden.w), message(clean.w), `${id} at ${away}, ${turn}: told nothing before it is seen, tick ${tick}`);
      step(clean.w, 0.05); step(laden.w, 0.05);
    }
    until(clean.w, 100, () => !clean.builder.plan);
    until(laden.w, 100, () => !laden.builder.plan);
    assert.ok(clean.w.units.some(u => u.team === 0 && u.build), 'built on clear ground');
    assert.ok(!laden.w.units.some(u => u.team === 0 && u.build), 'and not onto what was there');
    differed++;
  }
  t.diagnostic(`${planned} planned, ${differed} parted when seen, ${refused} refused alike at once`);
  assert.ok(planned >= 12);
});
