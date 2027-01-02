import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { WebSocket } from 'ws';
import { RoomManager, type Room } from '../server/rooms.ts';
import { PROTOCOL_VERSION, type ServerMessage } from '../src/network/protocol.ts';
import { worldSnapshot } from '../src/network/delta.ts';
import { actionRefusal, applyAction, buildHud, createWorld, defaultSettings, gameSpeed, ownSelection, step, type MatchSettings, type World } from '../src/game/core';
import { isTroopDefinition } from '../src/game/units';

/** Seat 0 human, seat 1 AI, seats 2 and 3 closed; AI decisions off so only production moves troops. */
function solo(humans = 1): World {
  const settings = defaultSettings();
  settings.slots[1].controller = humans > 1 ? 'human' : 'ai'; settings.slots[1].alliance = 1;
  settings.slots[2].controller = 'closed'; settings.slots[3].controller = 'closed';
  const w = createWorld(settings); w.networked = true; w.aiEnabled = false;
  return w;
}
const barracksOf = (w: World, team: number) => w.structures.find(s => s.team === team && s.structure === 'barracks')!;
const keepOf = (w: World, team: number) => w.units.find(u => u.team === team && u.kind === 'base' && u.hp > 0)!;
/** Open ground in front of seat 0's base, on the Map's own muster point. */
const ground = (w: World) => ({ ...w.map.territories[0].rally });

test('a rally point set on an owned Barracks is stored and sent to its owner in the HUD', () => {
  const w = solo(), barracks = barracksOf(w, 0), point = ground(w);
  assert.equal(applyAction(w, 0, { type: 'rallyPoint', source: barracks.id, point }), true);
  assert.deepEqual(barracks.rally, point);
  const hud = buildHud(w, 0, ownSelection(w, 0, { ids: [], regiments: [] }));
  assert.deepEqual(hud.rallyPoints, [{ source: barracks.id, keep: false, x: point.x, z: point.z }]);
  // Another seat's HUD does not carry it.
  assert.equal(buildHud(w, 1, ownSelection(w, 1, { ids: [], regiments: [] })).rallyPoints, undefined);
});

test('the Keep rally point is the default for all of the player\'s production and appears in the HUD', () => {
  const w = solo(), keep = keepOf(w, 0), point = ground(w);
  assert.equal(applyAction(w, 0, { type: 'rallyPoint', source: keep.id, point }), true);
  assert.deepEqual(w.players[0].rally, point);
  const hud = buildHud(w, 0, ownSelection(w, 0, { ids: [], regiments: [] }));
  assert.deepEqual(hud.rallyPoints, [{ source: keep.id, keep: true, x: point.x, z: point.z }]);
});

test('setting the rally point on the Structure itself clears it', () => {
  const w = solo(), barracks = barracksOf(w, 0), keep = keepOf(w, 0);
  applyAction(w, 0, { type: 'rallyPoint', source: barracks.id, point: ground(w) });
  applyAction(w, 0, { type: 'rallyPoint', source: keep.id, point: ground(w) });
  assert.equal(applyAction(w, 0, { type: 'rallyPoint', source: barracks.id, point: { x: barracks.x + 1, z: barracks.z - 1 } }), true);
  assert.equal(barracks.rally, undefined);
  assert.equal(applyAction(w, 0, { type: 'rallyPoint', source: keep.id, point: { x: keep.x, z: keep.z } }), true);
  assert.equal(w.players[0].rally, undefined);
  assert.equal(buildHud(w, 0, ownSelection(w, 0, { ids: [], regiments: [] })).rallyPoints, undefined);
});

test('a rally point is refused with a reason when it is unreachable, off the Map, foreign or not production', () => {
  const w = solo(), barracks = barracksOf(w, 0), enemyKeep = keepOf(w, 1);
  const refuse = (action: object, reason: string) => {
    assert.equal(applyAction(w, 0, action), false, JSON.stringify(action));
    assert.equal(actionRefusal(w, 0, action)?.reason, reason, JSON.stringify(action));
    assert.ok(actionRefusal(w, 0, action)!.message.length > 0);
  };
  refuse({ type: 'rallyPoint', source: barracks.id, point: { x: enemyKeep.x, z: enemyKeep.z } }, 'unreachable');
  refuse({ type: 'rallyPoint', source: barracks.id, point: { x: w.map.size.half + 50, z: 0 } }, 'off-map');
  refuse({ type: 'rallyPoint', source: barracksOf(w, 1).id, point: ground(w) }, 'not-owned');
  refuse({ type: 'rallyPoint', source: enemyKeep.id, point: ground(w) }, 'not-owned');
  refuse({ type: 'rallyPoint', source: w.structures.find(s => s.team === 0 && s.structure === 'goldmine')!.id, point: ground(w) }, 'not-production');
  refuse({ type: 'rallyPoint', source: barracks.id }, 'invalid');
  refuse({ type: 'rallyPoint', source: barracks.id, point: { x: Number.NaN, z: 0 } }, 'invalid');
  assert.equal(barracks.rally, undefined);
  // An ordinary refusal of another action has no specific reason.
  assert.equal(actionRefusal(w, 0, { type: 'upgradeKeep' }), null);
});

function raiseWave(w: World) {
  const before = w.nextId;
  w.players[0].production.timer = 0;
  step(w, w.balance.rules.tick);
  return w.units.filter(u => u.id >= before && u.team === 0 && isTroopDefinition(u.kind));
}

test('a new wave marches to its Barracks rally point and forms up there', () => {
  const w = solo(), barracks = barracksOf(w, 0), point = { x: -160, z: 160 };
  assert.equal(applyAction(w, 0, { type: 'rallyPoint', source: barracks.id, point }), true);
  const wave = raiseWave(w);
  assert.ok(wave.length > 0, 'the wave was raised');
  for (const u of wave) assert.equal(u.order, 'move');
  for (let i = 0; i < 1200; i++) step(w, w.balance.rules.tick);
  const centre = { x: wave.reduce((s, u) => s + u.x, 0) / wave.length, z: wave.reduce((s, u) => s + u.z, 0) / wave.length };
  assert.ok(Math.hypot(centre.x - point.x, centre.z - point.z) < 8, `wave centre ${JSON.stringify(centre)} near ${JSON.stringify(point)}`);
});

test('the Keep rally point applies when the Barracks has none, and the Barracks rally point wins over it', () => {
  const w = solo(), barracks = barracksOf(w, 0), keep = keepOf(w, 0), keepPoint = { x: -160, z: 160 }, barracksPoint = { x: -200, z: 175 };
  assert.equal(applyAction(w, 0, { type: 'rallyPoint', source: keep.id, point: keepPoint }), true);
  for (const u of raiseWave(w)) assert.ok(Math.hypot(u.goal.x - keepPoint.x, u.goal.z - keepPoint.z) < 12, 'heads for the Keep rally point');
  assert.equal(applyAction(w, 0, { type: 'rallyPoint', source: barracks.id, point: barracksPoint }), true);
  const wave = raiseWave(w);
  assert.ok(wave.length > 0);
  for (const u of wave) assert.ok(Math.hypot(u.goal.x - barracksPoint.x, u.goal.z - barracksPoint.z) < 12, 'heads for the Barracks rally point');
});

test('without a rally point a wave keeps its regiment order (unchanged behaviour)', () => {
  const w = solo(), wave = raiseWave(w);
  assert.ok(wave.length > 0);
  for (const u of wave) assert.notEqual(u.order, 'move');
});

test('game speed is accepted with one human seat and refused with two', () => {
  const w = solo();
  assert.equal(gameSpeed(w), 1);
  for (const speed of [0, 0.5, 2, 1]) {
    assert.equal(applyAction(w, 0, { type: 'gameSpeed', speed }), true);
    assert.equal(gameSpeed(w), speed);
  }
  assert.equal(applyAction(w, 0, { type: 'gameSpeed', speed: 3 }), false);
  assert.equal(actionRefusal(w, 0, { type: 'gameSpeed', speed: 3 })?.reason, 'invalid-speed');
  const versus = solo(2);
  assert.equal(applyAction(versus, 0, { type: 'gameSpeed', speed: 2 }), false);
  assert.equal(actionRefusal(versus, 0, { type: 'gameSpeed', speed: 2 })?.reason, 'multiplayer');
  assert.equal(gameSpeed(versus), 1);
});

test('a seat that is out may still set the speed and pause, as a seat that plays may, and nothing else', () => {
  const w = solo(), hero = w.units.find(u => u.team === 0 && u.kind === 'hero')!, barracks = barracksOf(w, 0);
  w.players[0].eliminated = true;
  for (const speed of [0, 0.5, 2, 1]) {
    assert.equal(applyAction(w, 0, { type: 'gameSpeed', speed }), true);
    assert.equal(gameSpeed(w), speed);
  }
  assert.equal(applyAction(w, 0, { type: 'gameSpeed', speed: 3 }), false);
  w.networked = false;
  for (const paused of [true, false]) { assert.equal(applyAction(w, 0, { type: 'pause' }), true); assert.equal(w.paused, paused); }
  for (const action of [
    { type: 'order', ids: [hero.id], order: 'move', point: { x: hero.x + 10, z: hero.z } }, { type: 'stopEscorts' }, { type: 'escort', ids: [], all: true },
    { type: 'heroSetting', field: 'autoTracking', value: false }, { type: 'production', field: 'reserve', value: 200 }, { type: 'regimentSetting', indices: [0], field: 'engagement', value: 'charge' },
    { type: 'unequip', slot: 'melee' }, { type: 'rallyPoint', source: barracks.id, point: { x: barracks.x, z: barracks.z } }, {},
  ]) assert.equal(applyAction(w, 0, action), false, JSON.stringify(action));
  // The server's matches have no `pause` action for anybody (speed 0 is their pause), and no speed with two people in them.
  w.networked = true;
  assert.equal(applyAction(w, 0, { type: 'pause' }), false);
  assert.equal(applyAction(w, 0, { type: 'gameSpeed', speed: 2 }), true);
  const versus = solo(2);
  versus.players[0].eliminated = true;
  assert.equal(applyAction(versus, 0, { type: 'gameSpeed', speed: 2 }), false);
  assert.equal(actionRefusal(versus, 0, { type: 'gameSpeed', speed: 2 })?.reason, 'multiplayer');
  assert.equal(gameSpeed(versus), 1);
  // Nor once the match is over.
  w.winner = 1;
  assert.equal(applyAction(w, 0, { type: 'gameSpeed', speed: 1 }), false);
});

test('orders are accepted at speed 0 and apply on resume; step() itself never reads the speed', () => {
  const w = solo(), hero = w.units.find(u => u.team === 0 && u.kind === 'hero')!;
  applyAction(w, 0, { type: 'gameSpeed', speed: 0 });
  assert.equal(applyAction(w, 0, { type: 'order', ids: [hero.id], order: 'move', point: { x: hero.x + 10, z: hero.z } }), true);
  assert.equal(hero.order, 'move');
});

// ---- server -------------------------------------------------------------------------------------------------------

class FakeSocket extends EventEmitter {
  readyState: number = WebSocket.OPEN; bufferedAmount = 0; readonly received: ServerMessage[] = [];
  send(text: string) { this.received.push(JSON.parse(text)); }
  close() { this.readyState = WebSocket.CLOSED; }
}
function room(humans = 1) {
  let wall = 0; const clock = () => wall;
  const manager = new RoomManager({ clock }), host = new FakeSocket(), guest = new FakeSocket();
  manager.attach(host as unknown as WebSocket); manager.attach(guest as unknown as WebSocket);
  const send = (socket: FakeSocket, message: object) => socket.emit('message', Buffer.from(JSON.stringify(message)), false);
  const settings: MatchSettings = defaultSettings();
  settings.slots[1].controller = humans > 1 ? 'human' : 'ai'; settings.slots[1].alliance = 1;
  settings.slots[2].controller = 'closed'; settings.slots[3].controller = 'closed';
  send(host, { type: 'create', version: PROTOCOL_VERSION, name: 'Host', settings });
  const code = [...manager.rooms.keys()][0];
  if (humans > 1) { send(guest, { type: 'join', version: PROTOCOL_VERSION, code, name: 'Guest' }); send(guest, { type: 'ready', ready: true }); }
  send(host, { type: 'start' });
  const r: Room = manager.rooms.get(code)!;
  clearInterval(r.tickTimer);
  let sequence = 0;
  const act = (action: object, socket = host) => send(socket, { type: 'action', sequence: ++sequence, action });
  return { manager, host, guest, room: r, world: r.world!, tick: () => { wall += 50; manager['tickRoom'](r); }, act };
}

test('the server runs 2, 1, 0.5 or 0 simulation steps per tick of its clock', () => {
  const s = room();
  try {
    const tick = s.world.balance.rules.tick, at = () => Math.round(s.world.time / tick);
    s.tick(); assert.equal(at(), 1);
    s.act({ type: 'gameSpeed', speed: 2 }); s.tick(); assert.equal(at(), 3);
    s.act({ type: 'gameSpeed', speed: 0.5 }); s.tick(); s.tick(); s.tick(); s.tick(); assert.equal(at(), 5);
    s.act({ type: 'gameSpeed', speed: 0 }); for (let i = 0; i < 5; i++) s.tick(); assert.equal(at(), 5);
    const state = [...s.host.received].reverse().find(m => m.type === 'snapshot' || m.type === 'delta');
    assert.ok(state, 'the server keeps broadcasting while paused');
    s.act({ type: 'gameSpeed', speed: 1 }); s.tick(); assert.equal(at(), 6);
  } finally { s.manager.close(); }
});

test('the simulation is deterministic across speeds: the same ticks give the same world', () => {
  const fast = room(), normal = room();
  try {
    fast.act({ type: 'gameSpeed', speed: 2 });
    for (let i = 0; i < 60; i++) fast.tick();
    for (let i = 0; i < 120; i++) normal.tick();
    const plain = (w: World) => { const { gameSpeed: _speed, ...rest } = worldSnapshot(w); return JSON.stringify(rest); };
    assert.equal(fast.world.time, normal.world.time);
    assert.equal(plain(fast.world), plain(normal.world));
  } finally { fast.manager.close(); normal.manager.close(); }
});

test('the server refuses game speed in a match with two humans, with a machine-readable reason', () => {
  const s = room(2);
  try {
    s.act({ type: 'gameSpeed', speed: 2 });
    const result = s.host.received.find(m => m.type === 'actionResult');
    assert.deepEqual(result, { type: 'actionResult', sequence: 1, accepted: false });
    const error = s.host.received.at(-1) as Extract<ServerMessage, { type: 'error' }> & { reason?: string };
    assert.equal(error.type, 'error'); assert.equal(error.code, 'action-refused'); assert.equal(error.reason, 'multiplayer');
    assert.equal(gameSpeed(s.world), 1);
  } finally { s.manager.close(); }
});

test('the server takes the game speed from a seat that is out in a solo match, and refuses it with two humans', () => {
  for (const humans of [1, 2]) {
    const s = room(humans);
    try {
      s.world.players[0].eliminated = true;
      s.act({ type: 'gameSpeed', speed: 0 });
      assert.deepEqual(s.host.received.find(m => m.type === 'actionResult'), { type: 'actionResult', sequence: 1, accepted: humans === 1 });
      assert.equal(gameSpeed(s.world), humans === 1 ? 0 : 1);
      s.act({ type: 'production', field: 'reserve', value: 200 });
      assert.deepEqual(s.host.received.filter(m => m.type === 'actionResult').at(-1), { type: 'actionResult', sequence: 2, accepted: false });
    } finally { s.manager.close(); }
  }
});

test('the server refuses an unreachable rally point with a reason, and the speed is in the state it sends', () => {
  const s = room();
  try {
    const barracks = barracksOf(s.world, 0), enemyKeep = keepOf(s.world, 1);
    s.act({ type: 'rallyPoint', source: barracks.id, point: { x: enemyKeep.x, z: enemyKeep.z } });
    const error = s.host.received.at(-1) as Extract<ServerMessage, { type: 'error' }> & { reason?: string };
    assert.equal(error.code, 'action-refused'); assert.equal(error.reason, 'unreachable');
    s.act({ type: 'gameSpeed', speed: 2 }); s.tick();
    const state = [...s.host.received].reverse().find(m => m.type === 'snapshot' || m.type === 'delta')!;
    const world = state.type === 'snapshot' ? state.world : undefined;
    if (world) assert.equal(world.gameSpeed, 2);
    else assert.equal((state as Extract<ServerMessage, { type: 'delta' }>).patch.s?.gameSpeed, 2);
  } finally { s.manager.close(); }
});
