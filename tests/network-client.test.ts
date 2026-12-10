import test from 'node:test';
import assert from 'node:assert/strict';
import { NetworkClient, reconcileEffects, websocketUrl } from '../src/network/client';
import { createWorld } from '../src/game/world';
import { defaultSettings } from '../src/game/match';
import { applyAction } from '../src/game/actions';
import type { LobbyState, ServerMessage } from '../src/network/protocol';
import type { World } from '../src/game/types';
import { step } from '../src/game/simulation';

test('public lobby endpoints use secure sockets and preserve custom server paths', () => {
  assert.equal(websocketUrl(undefined, 'https://game.example/play?room=ABC'), 'wss://game.example/ws');
  assert.equal(websocketUrl('https://lobby.example', 'http://localhost:5173'), 'wss://lobby.example/ws');
  assert.equal(websocketUrl('wss://lobby.example/game/ws', 'http://localhost:5173'), 'wss://lobby.example/game/ws');
  assert.equal(websocketUrl(undefined, 'http://localhost:5173'), 'ws://localhost:5173/ws');
  assert.throws(() => websocketUrl('javascript:alert(1)', 'https://game.example'), /address/);
});

test('snapshots preserve ongoing spell identity without reusing a later attack', () => {
  const previous = createWorld(), incoming = createWorld();
  previous.time = 10; incoming.time = 10.1;
  const arrow = { x: 1, z: 2, to: { x: 3, z: 4 }, kind: 'arrow' as const, source: 5, target: 6, radius: .3, color: '#ffeedd', duration: .5, life: .45 };
  const ended = { ...arrow, source: 7, life: .05 };
  previous.effects = [arrow, ended];
  incoming.effects = [{ ...arrow, life: .35 }, { ...arrow, source: 5, life: .45 }];
  const effects = reconcileEffects(previous, incoming);
  assert.equal(effects[0], arrow); assert.equal(arrow.life, .35);
  assert.notEqual(effects[1], arrow); assert.ok(!effects.includes(ended));
});

class FakeSocket {
  static OPEN = 1;
  static instances: FakeSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  listeners = new Map<string, ((event: any) => void)[]>();
  constructor(public url: string) { FakeSocket.instances.push(this); }
  addEventListener(name: string, callback: (event: any) => void) { this.listeners.set(name, [...this.listeners.get(name) ?? [], callback]); }
  emit(name: string, event: any = {}) { for (const callback of this.listeners.get(name) ?? []) callback(event); }
  open() { this.readyState = 1; this.emit('open'); }
  send(message: string) { this.sent.push(message); }
  receive(message: ServerMessage) { this.emit('message', { data: JSON.stringify(message) }); }
  close() { this.readyState = 3; this.emit('close'); }
}

test('delayed confirmations preserve newer orders and rapid roster changes exactly once, with authoritative costs', () => {
  const original = { WebSocket: globalThis.WebSocket, location: (globalThis as any).location, sessionStorage: (globalThis as any).sessionStorage };
  Object.assign(globalThis, { WebSocket: FakeSocket, location: { href: 'https://game.example/' }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} } });
  const client = new NetworkClient();
  try {
    const settings = defaultSettings(); settings.slots[1].controller = 'human';
    const lobby: LobbyState = { code: 'ABC234', hostId: 'host', phase: 'playing', revision: 1, settings, members: [] };
    const server = createWorld(settings); server.networked = true;
    const hero = server.units.find(unit => unit.team === 1 && unit.kind === 'hero')!;
    client.connect({ mode: 'join', name: 'Friend', code: lobby.code });
    const socket = FakeSocket.instances.at(-1)!; socket.open();
    socket.receive({ type: 'welcome', id: 'friend', token: 'token', seat: 1, lobby });
    socket.receive({ type: 'start', world: server, seat: 1, ack: 0 });
    const reference = client.world!;
    const first = { type: 'order' as const, ids: [hero.id], order: 'move' as const, point: { x: 75, z: 75 } };
    const second = { ...first, point: { x: 80, z: 70 } };
    client.sendAction(first); client.sendAction(second);
    client.sendAction({ type: 'roster', kind: 'archer', delta: 1 });
    client.sendAction({ type: 'roster', kind: 'archer', delta: 1 });
    assert.deepEqual(reference.units.find(unit => unit.id === hero.id)!.goal, second.point);
    assert.equal(reference.players[1].production.counts.archer, 2);
    socket.receive({ type: 'snapshot', world: server, ack: 0 });
    assert.equal(client.world, reference);
    assert.deepEqual(reference.units.find(unit => unit.id === hero.id)!.goal, second.point, 'old updates cannot cancel a newer command');
    assert.equal(reference.players[1].production.counts.archer, 2, 'replaying does not double count');
    applyAction(server, 1, first);
    socket.receive({ type: 'snapshot', world: server, ack: 1 });
    assert.deepEqual(reference.units.find(unit => unit.id === hero.id)!.goal, second.point);
    applyAction(server, 1, second); applyAction(server, 1, { type: 'roster', kind: 'archer', delta: 1 });
    socket.receive({ type: 'snapshot', world: server, ack: 3 });
    assert.equal(reference.players[1].production.counts.archer, 2);
    applyAction(server, 1, { type: 'roster', kind: 'archer', delta: 1 });
    socket.receive({ type: 'snapshot', world: server, ack: 4 });
    assert.equal(client.pendingCount, 0); assert.equal(reference.players[1].production.counts.archer, 2);
    const gold = reference.players[1].gold;
    const forestId = reference.structures.find(s => s.team === 1 && s.structure === 'forest')!.id;
    client.sendAction({ type: 'upgradeStructure', id: forestId });
    assert.equal(reference.players[1].gold, gold); assert.equal(reference.structures.find(s => s.id === forestId)!.construction, undefined);
    client.sendAction({ type: 'heroSetting', field: 'combatStyle', value: 'ranged' });
    assert.equal(reference.players[1].combatStyle, 'ranged');
    socket.receive({ type: 'actionResult', sequence: 6, accepted: false });
    assert.equal(reference.players[1].combatStyle, 'melee', 'a rejected control rolls back');
    assert.equal(reference.players[0].production.counts.archer, 0, 'another player is never predicted');
    socket.receive({ type: 'pong', sent: performance.now() - 200 });
    assert.ok(client.latencyMs! >= 200);
    client.sendAction(first); socket.close(); assert.equal(client.pendingCount, 0);
    assert.equal(client.sendAction(second), false, 'do not queue or replay gameplay while disconnected');
  } finally { client.disconnect(false); Object.assign(globalThis, original); }
});

test('resume restores the same world and seat without opening a second match or replaying commands', () => {
  const storage = new Map<string, string>();
  const original = { WebSocket: globalThis.WebSocket, location: (globalThis as any).location, sessionStorage: (globalThis as any).sessionStorage };
  Object.assign(globalThis, { WebSocket: FakeSocket, location: { href: 'https://game.example/' }, sessionStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) } });
  const settings = defaultSettings(); settings.slots[2].controller = 'human';
  const lobby: LobbyState = { code: 'ABC123', hostId: 'host', phase: 'lobby', revision: 1, settings, members: [{ id: 'friend', seat: 2, name: 'Friend', ready: false, connected: true }] };
  let starts = 0;
  const client = new NetworkClient({ onMatch: () => starts++ });
  try {
    client.connect({ mode: 'join', name: 'Friend', code: 'ABC123' });
    const first = FakeSocket.instances.at(-1)!;
    first.open(); assert.deepEqual(JSON.parse(first.sent[0]), { type: 'join', name: 'Friend', code: 'ABC123' });
    first.receive({ type: 'welcome', id: 'friend', token: 'reservation', seat: 2, lobby });
    assert.equal(client.status, 'connected');
    assert.equal(NetworkClient.savedSession()?.token, 'reservation');
    first.receive({ type: 'start', world: createWorld(), seat: 2 });
    const reference = client.world!; assert.equal(reference.localPlayer, 2); assert.equal(reference.networked, true);
    const forestId = client.world!.structures.find(s => s.team === 2 && s.structure === 'forest')!.id;
    client.sendAction({ type: 'upgradeStructure', id: forestId });
    assert.deepEqual(JSON.parse(first.sent.at(-1)!), { type: 'action', action: { type: 'upgradeStructure', id: forestId }, sequence: 1 });
    first.close(); assert.equal(client.status, 'reconnecting');
    assert.equal(client.sendAction({ type: 'upgradeStructure', id: -1 }), false);
    client.reconnect();
    const resumed = FakeSocket.instances.at(-1)!;
    resumed.open(); assert.deepEqual(JSON.parse(resumed.sent[0]), { type: 'resume', code: 'ABC123', token: 'reservation' });
    resumed.receive({ type: 'welcome', id: 'friend', token: 'reservation', seat: 2, lobby });
    const next = createWorld(); next.time = 100; next.players[2].gold = 123;
    resumed.receive({ type: 'start', world: next, seat: 2 });
    assert.equal(client.world, reference); assert.equal(reference.time, 100); assert.equal(reference.players[2].gold, 123);
    assert.equal(reference.localPlayer, 2); assert.equal(starts, 1);
    client.chooseTeam(1); assert.deepEqual(JSON.parse(resumed.sent.at(-1)!), { type: 'team', alliance: 1 });
    client.sendAction({ type: 'upgradeStructure', id: forestId });
    assert.ok(JSON.parse(resumed.sent.at(-1)!).sequence > 1);
    client.disconnect(); assert.equal(NetworkClient.savedSession(), undefined);
    assert.equal(client.status, 'disconnected');
    client.connect({ mode: 'join', name: 'Friend', code: 'ABC123' });
    const reserved = FakeSocket.instances.at(-1)!; reserved.open();
    reserved.receive({ type: 'welcome', id: 'friend', token: 'expired', seat: 2, lobby });
    reserved.close(); client.reconnect();
    const expired = FakeSocket.instances.at(-1)!; expired.open();
    expired.receive({ type: 'error', message: 'This lobby has expired.' });
    assert.equal(client.status, 'disconnected'); assert.equal(client.lastError, 'This lobby has expired.');
    assert.equal(NetworkClient.savedSession(), undefined); assert.equal(client.token, '');
  } finally { client.disconnect(false); Object.assign(globalThis, original); }
});

test('a silent stalled connection stops accepting orders and reconnects instead of staying falsely online', () => {
  const original = { WebSocket: globalThis.WebSocket, location: (globalThis as any).location, sessionStorage: (globalThis as any).sessionStorage, performance: globalThis.performance, setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval };
  let now = 0, heartbeat: (() => void) | undefined;
  Object.assign(globalThis, { WebSocket: FakeSocket, location: { href: 'https://game.example/' }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, performance: { now: () => now }, setInterval: (callback: () => void) => { heartbeat = callback; return { unref() {} }; }, clearInterval() {} });
  const client = new NetworkClient();
  try {
    client.connect({ mode: 'host', name: 'Host' });
    const socket = FakeSocket.instances.at(-1)!; socket.open();
    socket.receive({ type: 'welcome', id: 'host', token: 'token', seat: 0, lobby: { code: 'ABC234', hostId: 'host', phase: 'lobby', revision: 1, settings: defaultSettings(), members: [] } });
    now = 2000; heartbeat!(); assert.deepEqual(JSON.parse(socket.sent.at(-1)!), { type: 'ping', sent: 2000 });
    now = 2250; socket.receive({ type: 'pong', sent: 2000 }); assert.equal(client.latencyMs, 250);
    socket.close = () => { socket.readyState = 2; }; // A dead TCP connection never completes the close handshake.
    now = 11000; heartbeat!();
    assert.equal(client.status, 'reconnecting'); assert.equal(socket.readyState, 2);
    assert.notEqual(FakeSocket.instances.at(-1), socket, 'start a replacement without waiting for close');
    assert.equal(client.sendAction({ type: 'roster', kind: 'archer', delta: 1 }), false);
  } finally { client.disconnect(false); Object.assign(globalThis, original); }
});

test('own units start moving before the server confirms an order, and confirmation does not snap them back', () => {
  const original = { WebSocket: globalThis.WebSocket, location: (globalThis as any).location, sessionStorage: (globalThis as any).sessionStorage };
  Object.assign(globalThis, { WebSocket: FakeSocket, location: { href: 'https://game.example/' }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} } });
  const client = new NetworkClient();
  try {
    const settings = defaultSettings(); settings.slots[1].controller = 'human';
    const lobby: LobbyState = { code: 'ABC234', hostId: 'host', phase: 'playing', revision: 1, settings, members: [] };
    const server = createWorld(settings); server.networked = true;
    const hero = server.units.find(unit => unit.team === 1 && unit.kind === 'hero')!;
    const enemy = server.units.find(unit => unit.team === 0 && unit.kind === 'hero')!;
    client.connect({ mode: 'join', name: 'Friend', code: lobby.code });
    const socket = FakeSocket.instances.at(-1)!; socket.open();
    socket.receive({ type: 'welcome', id: 'friend', token: 'token', seat: 1, lobby });
    socket.receive({ type: 'pong', sent: performance.now() - 100 });
    socket.receive({ type: 'start', world: structuredClone(server), seat: 1, ack: 0 });
    let now = performance.now();
    const at = (world: World | undefined, id: number) => { const unit = world!.units.find(unit => unit.id === id)!; return { x: unit.x, z: unit.z }; };
    const start = at(client.renderWorld(now), hero.id);
    const order = { type: 'order' as const, ids: [hero.id], order: 'move' as const, point: { x: hero.x + 40, z: hero.z } };
    client.sendAction(order);
    now += 120; const moved = at(client.renderWorld(now), hero.id);
    // 120 ms at the hero's marching speed (2.4/s) is ~0.25 world units toward the (walkable) destination.
    const goal = client.world!.units.find(unit => unit.id === hero.id)!.goal, toGoal = (p: { x: number; z: number }) => Math.hypot(goal.x - p.x, goal.z - p.z);
    assert.ok(toGoal(start) - toGoal(moved) > 0.15, `own hero moves within a few frames with no server reply (${(toGoal(start) - toGoal(moved)).toFixed(2)})`);
    assert.deepEqual(at(client.renderWorld(now), enemy.id), at(server, enemy.id), 'other players are never predicted');
    // The server receives the order half a round trip later; its snapshot must not pull the hero back.
    applyAction(server, 1, order);
    for (let i = 0; i < 3; i++) step(server, server.balance.rules.tick);
    socket.receive({ type: 'snapshot', world: structuredClone(server), ack: 1 });
    const confirmed = at(client.renderWorld(now), hero.id);
    assert.ok(Math.hypot(confirmed.x - moved.x, confirmed.z - moved.z) < 0.05, 'confirmation is blended, not snapped');
    now += 500; const later = at(client.renderWorld(now), hero.id);
    assert.ok(toGoal(later) < toGoal(confirmed) - 0.5, 'keeps moving toward the destination');
  } finally { client.disconnect(false); Object.assign(globalThis, original); }
});
