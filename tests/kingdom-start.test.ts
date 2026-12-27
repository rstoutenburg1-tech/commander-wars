import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { WebSocket } from 'ws';
import { createGameServer } from '../server/index';
import { applyAction, bodyFits, connectedOnMap, createWorld, defaultSettings, home, orderGroups, ownSelection, spawn, step, validateSettings, walkable, walkableOnMap, placeUnit, type MatchSettings, type World } from '../src/game/core';
import { isKingdom, kingdomLayout } from '../src/game/kingdom';
import { MAPS, type Obstacle, type ObstacleFile } from '../src/game/maps';
import { statsFor, unitDefinition } from '../src/game/units';
import { SnapshotDecoder, SnapshotEncoder, worldSnapshot } from '../src/network/delta';
import { MovementPredictor } from '../src/network/prediction';
import { PROTOCOL_VERSION, type ServerMessage } from '../src/network/protocol';

const kingdomSettings = (): MatchSettings => ({ ...defaultSettings(), mode: 'kingdom' });
const fileOf = (obstacles: Obstacle[]): ObstacleFile => ({ version: 1, map: 'default', obstacles });
const box = (id: string, x: number, z: number, hx = 2, hz = 2): Obstacle => ({ id, shape: 'box', x, z, hx, hz, yaw: 0 });
const unitOf = (w: World, team: number, kind: string) => w.units.find(u => u.team === team && u.kind === kind)!;
const radiusOf = (w: World, kind: string) => w.balance.stats[kind].radius;
const fits = (w: World, u: { x: number; z: number; kind: string }) => bodyFits(u, radiusOf(w, u.kind), w.map, w.structures, w.units);
const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); each?.(); } };

test('the mode setting is accepted, refused with a reason, and left out of classic settings', () => {
  const settings = validateSettings(kingdomSettings());
  assert.equal(settings.mode, 'kingdom');
  for (const classic of [defaultSettings(), { ...defaultSettings(), mode: 'classic' }]) {
    const result = validateSettings(classic);
    assert.equal(Object.hasOwn(result, 'mode'), false);
    assert.equal(JSON.stringify(result), JSON.stringify(validateSettings(defaultSettings())));
  }
  for (const mode of ['empire', '', 1, null]) assert.throws(() => validateSettings({ ...defaultSettings(), mode }), /Unknown match mode: use 'classic' or 'kingdom'/);
  assert.equal(isKingdom(createWorld(settings)), true);
  const classic = createWorld();
  assert.equal(isKingdom(classic), false);
  assert.equal(Object.hasOwn(classic, 'kingdom'), false);
  assert.equal(home(classic, 0), classic.map.territories[0], 'classic home allocates nothing');
});

test('the lobby passes the mode to the match', async t => {
  const server = await createGameServer({ port: 0, host: '127.0.0.1' });
  const socket = new WebSocket(server.url.replace('http:', 'ws:') + '/ws');
  t.after(async () => { socket.terminate(); await server.close(); });
  const messages: ServerMessage[] = [];
  socket.on('message', data => messages.push(JSON.parse(data.toString())));
  const receive = async <T extends ServerMessage['type']>(type: T) => {
    for (;;) {
      const found = messages.find(message => message.type === type);
      if (found) return found as Extract<ServerMessage, { type: T }>;
      await once(socket, 'message');
    }
  };
  await once(socket, 'open');
  socket.send(JSON.stringify({ type: 'create', version: PROTOCOL_VERSION, name: 'Host', settings: kingdomSettings() }));
  assert.equal((await receive('welcome')).lobby.settings.mode, 'kingdom');
  socket.send(JSON.stringify({ type: 'start' }));
  const start = await receive('start');
  assert.equal(start.world.settings?.mode, 'kingdom');
  assert.equal(start.world.kingdom?.starts.length, 4);
});

test('the Kingdom layout of the default Map has starts, Deposits and Woods, and no base or gate walls', () => {
  const before = JSON.stringify(MAPS.default);
  const { map, layout } = kingdomLayout(MAPS.default, 15);
  assert.equal(JSON.stringify(MAPS.default), before, 'the input is unchanged');
  assert.deepEqual(layout.starts, MAPS.default.territories.map(({ site, base }) => ({ site, x: base.x, z: base.z })));
  assert.equal(layout.deposits.length, 8);
  assert.equal(layout.deposits.filter(d => d.resource === 'gold').length, 4);
  assert.equal(layout.deposits.filter(d => d.resource === 'ore').length, 4);
  assert.equal(layout.woods.length, 4);
  assert.equal(new Set([...layout.deposits, ...layout.woods].map(place => place.id)).size, 12);
  assert.deepEqual(map.gates, []);
  assert.equal(map.fortifications, undefined);
  assert.ok(map.territories.every(territory => !territory.structures.length));
  let opened = 0;
  for (const fortification of MAPS.default.fortifications!) for (const [a, b] of fortification.gateWall) {
    const middle = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    assert.equal(walkableOnMap(middle, MAPS.default), false, 'a gate wall blocks in classic');
    if (walkableOnMap(middle, map)) opened++;
  }
  assert.equal(opened, 8, 'no gate wall blocks any more');
  for (const a of layout.starts) for (const b of layout.starts) assert.ok(connectedOnMap(a, b, map), `starts ${a.site} and ${b.site} are connected`);
});

test('obstacles of ready-made bases are left out and the rest stay, Tier-gated ones too', () => {
  const base = MAPS.default.territories[0].base;
  const file = fileOf([
    box('hand-inside', base.x + 30, base.z - 30), box('bailey-0001', 0, 60), box('rock-far', 0, -60),
    { ...box('wall-tier', base.x - 30, base.z + 30), territory: 0, minTier: 2 }, { ...box('field-tier', 60, 0), territory: 0, minTier: 2 },
  ]);
  const before = JSON.stringify(file);
  assert.deepEqual(kingdomLayout(MAPS.default, 15, file).obstacles!.obstacles.map(o => o.id), ['rock-far', 'field-tier']);
  assert.equal(JSON.stringify(file), before);
  const w = createWorld(kingdomSettings(), { obstacles: file });
  assert.equal(walkable({ x: 0, z: -60 }, w.map, w.structures, w.units), false);
  assert.equal(walkable({ x: 0, z: 60 }, w.map, w.structures, w.units), true);
  assert.equal(walkable({ x: base.x + 30, z: base.z - 30 }, w.map, w.structures, w.units), true);
  assert.equal(walkable({ x: 60, z: 0 }, w.map, w.structures, w.units), true, 'it waits for a Tier 2 Keep');
  w.players[0].tier = 2;
  step(w, 0.05);
  assert.equal(walkable({ x: 60, z: 0 }, w.map, w.structures, w.units), false);
});

test('each open seat starts with a finished level one Keep, a hero, a builder and a stock, and nothing else stands', () => {
  const settings = kingdomSettings(); settings.slots[3].controller = 'closed';
  const w = createWorld(settings);
  for (const team of [0, 1, 2]) {
    assert.deepEqual(w.units.filter(u => u.team === team).map(u => u.kind), ['base', 'hero', 'builder']);
    const keep = unitOf(w, team, 'base'), start = w.kingdom!.starts[team];
    assert.deepEqual([keep.x, keep.z, keep.build, keep.hp, keep.maxHp], [start.x, start.z, undefined, statsFor(w, 'base').hp, statsFor(w, 'base').hp]);
    assert.deepEqual(keep.footprint, { ...unitDefinition('base').footprint, yaw: 0 });
    assert.equal(w.players[team].tier, 1);
    assert.equal(unitOf(w, team, 'builder').regiment, -1);
    assert.equal(unitOf(w, team, 'builder').maxHp, 220);
  }
  assert.equal(w.units.length, 9, 'no Gate, troops or boss, and nothing for the closed seat');
  for (const unit of w.units) if (unit.kind !== 'base') assert.ok(fits(w, unit), `${unit.kind} of team ${unit.team} stands on open ground`);
  assert.deepEqual([w.structures, w.gates], [[], []]);
  for (const player of w.players) assert.deepEqual([player.gold, player.wood, player.ore], [400, 300, 100]);
  for (let team = 0; team < 4; team++) assert.equal(w.regiments.filter(r => r.team === team).length, 9);
  assert.equal(w.players[3].eliminated, true);
  assert.equal(w.winner, null);
  step(w, 0.05);
  for (const team of [0, 1, 2]) for (const kind of ['base', 'hero', 'builder']) assert.ok(unitOf(w, team, kind).hp > 0, 'and after the first step');
  assert.deepEqual([w.players[0].gold, w.players[0].wood, w.players[0].ore], [400, 300, 100]);
});

test('home is the Keep, and the start for a seat without one', () => {
  const w = createWorld(kingdomSettings()), start = w.kingdom!.starts[0];
  const first = home(w, 0);
  assert.deepEqual([first.base.x, first.base.z], [start.x, start.z]);
  assert.equal(home(w, 0), first, 'worked out once');
  unitOf(w, 0, 'base').hp = 0;
  const keep = spawn(w, 0, 'base', { x: -180, z: 180 });
  const held = home(w, 0);
  assert.deepEqual([held.base.x, held.base.z], [keep.x, keep.z]);
  for (const point of [held.rally, held.retreat, held.heroSpawn]) assert.ok(walkable(point, w.map, w.structures, w.units));
  keep.hp = 0;
  assert.deepEqual([home(w, 0).base.x, home(w, 0).base.z], [start.x, start.z]);
});

test('a builder walks round an obstacle to a point, where it is sent and no further', () => {
  const w = createWorld(kingdomSettings(), { obstacles: fileOf([box('wall', 0, 0, 2, 25)]) });
  const builder = unitOf(w, 0, 'builder');
  placeUnit(w, builder, { x: -30, z: 0 });
  builder.goal = { x: builder.x, z: builder.z };
  const selection = ownSelection(w, 0, { ids: [builder.id], regiments: [] });
  assert.ok(selection.ids.has(builder.id));
  assert.deepEqual(orderGroups(w, 0, selection.ids).map(group => group.ids), [[builder.id]]);
  assert.equal(applyAction(w, 0, { type: 'order', ids: [builder.id], order: 'move', point: { x: 30, z: 0 } }), true);
  let widest = 0;
  run(w, 45, () => { assert.ok(fits(w, builder)); widest = Math.max(widest, Math.abs(builder.z)); });
  assert.ok(widest > 25, `it went round the end (${widest})`);
  assert.ok(Math.hypot(builder.x - 30, builder.z) < 1, `it arrived (${builder.x}, ${builder.z})`);

  applyAction(w, 0, { type: 'order', ids: [builder.id], order: 'move', point: { x: 45, z: 0 } });
  run(w, 1);
  applyAction(w, 0, { type: 'order', ids: [builder.id], order: 'hold' });
  const held = { x: builder.x, z: builder.z };
  for (const order of ['follow', 'retreat'] as const) applyAction(w, 0, { type: 'order', ids: [builder.id], order });
  run(w, 2);
  assert.equal(builder.order, 'hold');
  assert.deepEqual({ x: builder.x, z: builder.z }, held, 'hold stands, and orders without a point are ignored');
  applyAction(w, 0, { type: 'order', ids: [builder.id], order: 'retreat', point: { x: held.x, z: 20 } });
  run(w, 10);
  assert.ok(Math.hypot(builder.x - held.x, builder.z - 20) < 1, 'another order walks it to the point');
});

test('a builder refuses to fight, and an enemy hero kills it for XP and no gold', () => {
  const w = createWorld(kingdomSettings());
  // The computer seats are left idle (kingdom-ai.test.ts has them).
  w.aiEnabled = false;
  const builder = unitOf(w, 0, 'builder'), enemy = unitOf(w, 1, 'hero');
  placeUnit(w, builder, { x: 40, z: 40 }); builder.goal = { x: builder.x, z: builder.z };
  placeUnit(w, enemy, { x: 46, z: 40 }); enemy.goal = { x: enemy.x, z: enemy.z };
  assert.equal(applyAction(w, 0, { type: 'order', ids: [builder.id], order: 'attack', point: { x: enemy.x, z: enemy.z }, target: enemy.id }), true);
  assert.equal(builder.target, undefined);
  const before = { xp: w.players[1].xp, gold: w.players[1].gold };
  run(w, 40, () => assert.ok(!w.effects.some(effect => effect.source === builder.id), 'it never strikes'));
  assert.equal(w.units.includes(builder), false, 'killed');
  assert.equal(enemy.hp, enemy.maxHp);
  assert.equal(w.players[1].xp - before.xp, w.balance.stats.builder.xp);
  assert.equal(w.players[1].gold, before.gold);
});

test('ten minutes with four seats: no throw, no winner and no classic income, though units die', () => {
  const w = createWorld(kingdomSettings());
  // The computer seats are left idle (kingdom-ai.test.ts has them).
  w.aiEnabled = false;
  for (const team of [0, 1]) for (let i = 0; i < 8; i++) spawn(w, team, 'footman', { x: team ? 8 : -8, z: i * 1.5 }, 0);
  for (const team of [0, 1]) applyAction(w, team, { type: 'order', ids: w.units.filter(u => u.team === team).map(u => u.id), regiments: [0], order: 'advance', point: { x: 0, z: 5 } });
  const count = w.units.length, seen = new Set(w.units);
  run(w, 600);
  assert.ok([...seen].some(unit => unit.hp <= 0), 'units died');
  assert.ok(w.units.length < count);
  assert.equal(w.winner, null);
  assert.ok(w.players.every(p => p.gold === 400 && p.wood === 300 && p.ore === 100));
  assert.ok(!w.units.some(u => u.kind === 'boss' || u.kind === 'gate'));
});

test('a decoded World has the server\'s ground, and a predicted builder order ends where the server\'s does', () => {
  const server = createWorld(kingdomSettings()); server.networked = true;
  const encoder = new SnapshotEncoder(); encoder.next(server);
  const decoder = new SnapshotDecoder(), client = decoder.full(JSON.parse(encoder.full(server)));
  assert.equal(client.settings?.mode, 'kingdom');
  assert.deepEqual(client.kingdom, worldSnapshot(server).kingdom);
  let seed = 7, open = 0;
  const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  const points = MAPS.default.fortifications!.flatMap(f => f.gateWall.map(([a, b]) => ({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 })));
  while (points.length < 500) points.push({ x: (random() - 0.5) * 625, z: (random() - 0.5) * 625 });
  for (const p of points) {
    const ground = walkable(p, server.map, server.structures, server.units);
    assert.equal(walkable(p, client.map, client.structures, client.units), ground, `${p.x}, ${p.z}`);
    if (ground) open++;
  }
  assert.ok(open > 50 && open < 500);

  const builder = unitOf(server, 0, 'builder');
  const action = { type: 'order' as const, ids: [builder.id], order: 'move' as const, point: { x: -190, z: 185 } };
  const predictor = new MovementPredictor();
  predictor.rebase(client, 0, [action], 4 * server.balance.rules.tick);
  assert.equal(applyAction(server, 0, action), true);
  run(server, 4 * 0.05);
  const predicted = () => predictor.world!.units.find(u => u.id === builder.id)!;
  const gap = () => Math.hypot(predicted().x - builder.x, predicted().z - builder.z);
  assert.ok(gap() < 0.01, `after the lead: ${gap()}`);
  run(server, 8); run(predictor.world!, 8);
  assert.ok(Math.hypot(builder.x + 220, builder.z - 220) > 10, 'it walked');
  assert.ok(gap() < 0.05, `after eight seconds: ${gap()}`);
});
