import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { WebSocket } from 'ws';
import { actionRefusal, applyAction, defaultSettings, step, unitFootprint, type GameAction, type Point, type World } from '../src/game/core';
import { kingdomBuildings, pictureOf, previewAction } from '../src/game/kingdom';
import { PROTOCOL_VERSION, type ServerMessage } from '../src/network/protocol';
import { RoomManager, type Room } from '../server/rooms';
import { lit } from './fixtures/lit';
import { kingdom, nearFor, own, put, rich, stand, startOf, stateOf } from './fixtures/kingdom-base';

// Kingdom mode (ADR 0016): the preview of a building or a wall line.

function base(dark = false) {
  const w = dark ? kingdom() : lit(kingdom()); rich(w);
  put(w, 'keep');
  return w;
}
const round = (n: number) => Math.round(n * 1000) / 1000 + 0;

/** The preview says what the action then does: the same verdict, the same places, the same price. */
function agrees(w: World, action: GameAction, tally: Record<string, number>) {
  const before = stateOf(w), seen = previewAction(w, 0, action);
  assert.equal(stateOf(w), before, 'a preview changed the World');
  const copy = structuredClone(w), id = copy.nextId, stock = { ...copy.players[0] };
  const accepted = applyAction(copy, 0, action);
  assert.equal(seen.ok, accepted, JSON.stringify([action, seen]));
  if (!accepted) {
    const refusal = actionRefusal(copy, 0, action)!;
    assert.deepEqual([seen.reason, seen.message, seen.at], [refusal.reason, refusal.message, refusal.at], JSON.stringify(action));
    tally[refusal.reason] = (tally[refusal.reason] ?? 0) + 1;
    return;
  }
  tally.ok = (tally.ok ?? 0) + 1;
  const built = copy.units.filter(u => u.id >= id);
  assert.deepEqual(seen.boxes, built.map(u => { const f = unitFootprint(u)!; return { x: round(u.x), z: round(u.z), halfWidth: round(f.halfWidth), halfDepth: round(f.halfDepth), yaw: round(f.yaw ?? 0), kind: u.kind }; }).sort((a, b) => seen.boxes.findIndex(s => s.x === a.x && s.z === a.z) - seen.boxes.findIndex(s => s.x === b.x && s.z === b.z)), JSON.stringify(action));
  if (action.type === 'buildWall') assert.ok(Math.abs(seen.price.wood - (stock.wood - copy.players[0].wood)) < 0.01, `wall price ${seen.price.wood}`);
  else assert.deepEqual(seen.price, { gold: stock.gold - copy.players[0].gold, wood: stock.wood - copy.players[0].wood, ore: stock.ore - copy.players[0].ore });
}

const around = (at: Point, step = 17, reach = 2): Point[] => Array.from({ length: (2 * reach + 1) ** 2 }, (_, i) => ({ x: at.x + (i % (2 * reach + 1) - reach) * step, z: at.z + (Math.floor(i / (2 * reach + 1)) - reach) * step }));

test('agrees with the action over a grid of places, for buildings', () => {
  const w = base(), tally: Record<string, number> = {};
  for (const building of kingdomBuildings().map(b => b.id)) for (const point of around(nearFor(w, building))) agrees(w, { type: 'build', building, point, yaw: 0.4 }, tally);
  assert.ok(tally.ok > 20 && tally.blocked > 20 && tally['have-keep'] === 25, JSON.stringify(tally));
});

test('agrees with the action for Gates, Towers and wall lines', () => {
  const w = base(), tally: Record<string, number> = {}, at = startOf(w);
  assert.equal(applyAction(w, 0, { type: 'buildWall', from: { x: at.x + 30, z: at.z - 30 }, to: { x: at.x + 30, z: at.z + 30 } }), true);
  for (const building of ['gate', 'tower']) for (const point of around({ x: at.x + 30, z: at.z }, 9)) agrees(w, { type: 'build', building, point, material: 'stone' }, tally);
  for (const from of around(at, 23)) for (const [dx, dz] of [[24, 0], [0, 40], [1, 0], [150, 0]]) agrees(w, { type: 'buildWall', from, to: { x: from.x + dx, z: from.z + dz } }, tally);
  agrees(w, { type: 'buildWall', from: { x: w.map.size.half - 5, z: 0 }, to: { x: w.map.size.half + 30, z: 0 } }, tally);
  assert.ok(tally.ok > 20 && tally['too-short'] > 0 && tally['too-long'] > 0 && tally.blocked > 0, JSON.stringify(tally));
  rich(w); w.players[0].wood = 1;
  const short = previewAction(w, 0, { type: 'buildWall', from: { x: at.x - 40, z: at.z }, to: { x: at.x - 40, z: at.z + 20 } });
  assert.equal(short.reason, 'cost');
  assert.ok(short.boxes.length === 3 && short.price.wood === 20 && short.price.gold === 20, 'the ghost and its price are there when it cannot be paid');
});

test('a ghost that cannot be built yet still has its box', () => {
  const w = kingdom(), at = startOf(w);
  const seen = previewAction(w, 0, { type: 'build', building: 'siegeworkshop', point: at, yaw: 1 });
  assert.deepEqual([seen.ok, seen.reason, seen.boxes.length, seen.boxes[0].kind, seen.price.wood], [false, 'needs-tier', 1, 'siegeworkshop', w.balance.kingdom.buildings.siegeworkshop.cost.wood]);
});

test('hostile input is refused and changes nothing', () => {
  const w = base(), before = stateOf(w), theirs = own(w, 'builder', 1)[0].id, point = startOf(w);
  const inputs: unknown[] = [undefined, null, 1, 'build', [], {}, { type: 'demolish', id: 1 }, { type: 'order', ids: [1] },
    { type: 'build' }, { type: 'build', building: {}, point: 'x' }, { type: 'build', building: '__proto__', point }, { type: 'build', building: 'farm', point: { x: null, z: 0 } },
    { type: 'build', building: 'farm', point: { x: 1e308, z: -1e308 } }, { type: 'build', building: 'farm', point, yaw: 'a' }, { type: 'build', building: 'farm', point, ids: 'all' },
    { type: 'build', building: 'farm', point, ids: Array(100000).fill(1) }, { type: 'build', building: 'farm', point, ids: [theirs, -1] }, { type: 'build', building: 'gate', point, material: 7 },
    { type: 'buildWall' }, { type: 'buildWall', from: point, to: { x: 1e308, z: 1e308 } }, { type: 'buildWall', from: {}, to: [] }, { type: 'buildWall', from: point, to: point, material: 'glass' }];
  for (const input of inputs) {
    const seen = previewAction(w, 0, input);
    assert.equal(seen.ok, false, JSON.stringify(input)?.slice(0, 80));
    assert.ok(seen.reason && seen.message);
    assert.ok(seen.boxes.length <= 16 && !JSON.stringify(seen).includes('null'), JSON.stringify(seen));
  }
  assert.equal(stateOf(w), before);
});

test('two Worlds that differ only in hidden things answer alike', () => {
  const plain = base(true), hidden = base(true), at = startOf(plain);
  const places = around(at, 29, 3);
  // Enemies where nobody of the seat sees them.
  const unseen = places.filter(p => previewAction(plain, 0, { type: 'build', building: 'farm', point: p }).unseen);
  assert.ok(unseen.length > 5, 'some of the grid is out of sight');
  for (const p of unseen.slice(0, 12)) { const u = stand(hidden, 'farm', p.x, p.z, 1); u.footprint = { halfWidth: 7, halfDepth: 7, yaw: 0 }; stand(hidden, 'footman', p.x + 9, p.z, 1); }
  // A farm partly in sight is no secret: keep those that are wholly out of it.
  const known = new Set(pictureOf(hidden, 0).units.map(u => u.id));
  hidden.units = hidden.units.filter(u => u.team !== 1 || !known.has(u.id));
  assert.ok(hidden.units.length > plain.units.length + 4, 'enemies are hidden there');
  step(plain, 0.05); step(hidden, 0.05);
  let compared = 0;
  for (const point of places) for (const action of [
    { type: 'build', building: 'farm', point }, { type: 'build', building: 'tower', point },
    { type: 'buildWall', from: point, to: { x: point.x + 24, z: point.z } },
  ]) { assert.deepEqual(previewAction(hidden, 0, action), previewAction(plain, 0, action), JSON.stringify(action)); compared++; }
  assert.equal(compared, 147);
});

class FakeSocket extends EventEmitter {
  readyState: number = WebSocket.OPEN; bufferedAmount = 0; readonly received: ServerMessage[] = [];
  send(text: string) { this.received.push(JSON.parse(text)); }
  close() { this.readyState = WebSocket.CLOSED; }
}

test('the server answers the sender alone, at most 15 a second, the newest wins', () => {
  let wall = 0;
  const manager = new RoomManager({ clock: () => wall }), host = new FakeSocket(), guest = new FakeSocket();
  manager.attach(host as unknown as WebSocket); manager.attach(guest as unknown as WebSocket);
  const send = (socket: FakeSocket, message: object) => socket.emit('message', Buffer.from(JSON.stringify(message)), false);
  try {
    const settings = { ...defaultSettings(), mode: 'kingdom' as const };
    settings.slots[1].controller = 'human'; settings.slots[1].alliance = 1; settings.slots[2].controller = 'closed'; settings.slots[3].controller = 'closed';
    send(host, { type: 'create', version: PROTOCOL_VERSION, name: 'Host', settings });
    send(guest, { type: 'join', version: PROTOCOL_VERSION, code: [...manager.rooms.keys()][0], name: 'Guest' });
    send(guest, { type: 'ready', ready: true }); send(host, { type: 'start' });
    const room: Room = [...manager.rooms.values()][0], w = room.world!;
    clearInterval(room.tickTimer); w.aiEnabled = false;
    const previews = (socket: FakeSocket) => socket.received.filter(m => m.type === 'preview') as Extract<ServerMessage, { type: 'preview' }>[];
    const action = { type: 'build', building: 'farm', point: startOf(w) };
    send(host, { type: 'preview', n: 1, action });
    assert.deepEqual(previews(host).map(p => p.n), [1]);
    send(host, { type: 'preview', n: 2, action }); send(host, { type: 'preview', n: 3, action });
    assert.equal(previews(host).length, 1, 'too soon');
    wall += 30; manager['tickRoom'](room);
    assert.equal(previews(host).length, 1);
    wall += 40; manager['tickRoom'](room);
    assert.deepEqual(previews(host).map(p => p.n), [1, 3], 'the one in between is dropped');
    assert.equal(previews(guest).length, 0);
    send(guest, { type: 'preview', n: 1, action });
    assert.equal(previews(guest).length, 1, 'each connection has its own count');
    // A second of one every 20 ms.
    const count = previews(host).length;
    for (let i = 0; i < 50; i++) { wall += 20; send(host, { type: 'preview', n: 10 + i, action }); manager['tickRoom'](room); if (i % 40 === 39) w.players[0].gold += 1; }
    assert.ok(previews(host).length - count <= 15 && previews(host).length - count >= 10, String(previews(host).length - count));
    for (const bad of [{ type: 'preview' }, { type: 'preview', n: 'a', action }, { type: 'preview', n: 1, action: [] }, { type: 'preview', n: 1 }]) {
      wall += 100;
      send(guest, bad);
      assert.equal((guest.received.at(-1) as { message: string }).message, 'Invalid preview');
    }
  } finally { manager.close(); }
});
