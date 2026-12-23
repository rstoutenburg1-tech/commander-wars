import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { WebSocket } from 'ws';
import { RoomManager, type Room } from '../server/rooms.ts';
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from '../src/network/protocol.ts';
import { SnapshotDecoder } from '../src/network/delta.ts';
import { commandCard, defaultSettings, type CardContext, type Hud } from '../src/game/core';
import { slotTooltip } from '../src/ui/command-card.ts';
import { escapeHtml } from '../src/ui/tooltip.ts';

class FakeSocket extends EventEmitter {
  readyState: number = WebSocket.OPEN; bufferedAmount = 0; readonly received: ServerMessage[] = [];
  send(text: string) { this.received.push(JSON.parse(text)); }
  close() { this.readyState = WebSocket.CLOSED; }
}
function setup() {
  let wall = 0; const clock = () => wall;
  const manager = new RoomManager({ clock }), host = new FakeSocket(), guest = new FakeSocket();
  manager.attach(host as unknown as WebSocket); manager.attach(guest as unknown as WebSocket);
  const send = (socket: FakeSocket, message: object) => socket.emit('message', Buffer.from(JSON.stringify(message)), false);
  const settings = defaultSettings();
  settings.slots[1].controller = 'human'; settings.slots[1].alliance = 1; settings.slots[2].controller = 'closed'; settings.slots[3].controller = 'closed';
  send(host, { type: 'create', version: PROTOCOL_VERSION, name: 'Host', settings });
  const code = [...manager.rooms.keys()][0];
  send(guest, { type: 'join', version: PROTOCOL_VERSION, code, name: 'Guest' });
  send(guest, { type: 'ready', ready: true }); send(host, { type: 'start' });
  const room: Room = manager.rooms.get(code)!, world = room.world!;
  clearInterval(room.tickTimer); world.aiEnabled = false;
  const tick = () => { wall += 50; manager['tickRoom'](room); };
  const of = (socket: FakeSocket) => room.members.find(m => m.socket === socket as unknown as WebSocket)!;
  const types = (socket: FakeSocket) => socket.received.map(m => m.type);
  const lastState = (socket: FakeSocket) => [...socket.received].reverse().find(m => m.type === 'snapshot' || m.type === 'delta') as Extract<ServerMessage, { type: 'snapshot' | 'delta' }>;
  return { manager, host, guest, send, room, world, tick, of, types, lastState };
}
const ctxOf = (ids: number[], extra: Partial<CardContext> = {}): CardContext => ({ ids: new Set(ids), ...extra });
const mine = (world: ReturnType<typeof setup>['world'], team: number, kind: string) => world.units.filter(u => u.team === team && u.kind === kind && u.hp > 0);

test('the server stores the selection context and drops ids the player does not own', () => {
  const s = setup();
  try {
    assert.equal(s.of(s.host).selection, undefined, 'nothing sent yet is an empty selection');
    const own = mine(s.world, 0, 'footman')[0].id, foreign = mine(s.world, 1, 'footman')[0].id;
    s.send(s.host, { type: 'selection', ids: [own, foreign, 99999, -3, 1.5, 'x'], regiments: [0, 1, 77], gateSite: 5, territorySite: 0 });
    const stored = s.of(s.host).selection!;
    assert.deepEqual(stored.ids, [own]);
    assert.ok(stored.regiments.includes(0) && !stored.regiments.includes(77), 'only existing own Regiments stay');
    assert.equal(stored.gateSite, undefined, 'a gate the player does not own is dropped');
    assert.ok(!s.types(s.host).includes('error'), 'unknown ids never produce an error');
    assert.equal(s.host.readyState, WebSocket.OPEN);
    s.send(s.host, { type: 'selection', ids: 'nope' });
    assert.equal(s.types(s.host).at(-1), 'error', 'a malformed shape is refused with an error message');
    assert.equal(s.host.readyState, WebSocket.OPEN);
  } finally { s.manager.close(); }
});

test('hud.card equals commandCard for the same world, team and selection, with the browser tooltip text', () => {
  const s = setup();
  try {
    const troops = mine(s.world, 0, 'footman').slice(0, 3).map(u => u.id);
    s.send(s.host, { type: 'selection', ids: troops, regiments: [] });
    s.tick();
    const hud = s.lastState(s.host).hud!;
    const ctx = ctxOf(troops, { regiments: [] }), expected = commandCard(s.world, 0, ctx);
    assert.equal(hud.card.kind, 'troops');
    assert.equal(hud.card.slots.length, expected.length);
    expected.forEach((slot, i) => {
      const got = hud.card.slots[i];
      assert.equal(got.key, slot.key); assert.equal(got.label, slot.label); assert.equal(got.detail, slot.detail);
      assert.equal(got.reason, slot.reason); assert.equal(got.enabled, !slot.reason);
      assert.equal(got.tooltip.title, slot.label); assert.equal(got.tooltip.body, slot.description);
      const html = slotTooltip(slot);
      assert.ok(html.includes(escapeHtml(got.tooltip.title)) && (!got.tooltip.body || html.includes(escapeHtml(got.tooltip.body))), 'same text as the browser tooltip');
    });
    assert.deepEqual(hud.selection.counts, [{ kind: 'footman', name: 'Footman', count: 3 }]);
    assert.equal(hud.result, 'ongoing');
    assert.ok(hud.resources.income.gold > 0);
  } finally { s.manager.close(); }
});

test('an unaffordable Keep upgrade is disabled with its reason, then enabled once affordable', () => {
  const s = setup();
  try {
    const keep = s.world.units.find(u => u.team === 0 && u.kind === 'base')!;
    s.send(s.host, { type: 'selection', ids: [keep.id] });
    for (const x of s.world.structures) if (x.team === 0 && x.level < 1) x.level = 1; // prerequisites met, so only the price blocks the upgrade
    Object.assign(s.world.players[0], { gold: 0, wood: 0, ore: 0 }); s.tick();
    let hud = s.lastState(s.host).hud!;
    assert.equal(hud.card.kind, 'keep');
    const broke = hud.card.slots.find(slot => slot.id === 'upgradeKeep')!;
    assert.equal(broke.enabled, false); assert.match(broke.reason!, /./);
    assert.equal(broke.reason, commandCard(s.world, 0, ctxOf([keep.id]))[0].reason);
    s.send(s.host, { type: 'card', id: 'upgradeKeep', sequence: 1 });
    assert.equal(s.host.received.filter(m => m.type === 'actionResult').at(-1)!.accepted, false, 'refused while unaffordable');
    Object.assign(s.world.players[0], { gold: 9999, wood: 9999, ore: 9999 }); s.tick();
    hud = s.lastState(s.host).hud!;
    assert.equal(hud.card.slots.find(slot => slot.id === 'upgradeKeep')!.enabled, true);
    s.send(s.host, { type: 'card', id: 'upgradeKeep', sequence: 2 });
    assert.ok(s.world.players[0].keepUpgrade, 'the upgrade started');
  } finally { s.manager.close(); }
});

test('a producing Structure card lists train slots, and a card command trains a troop like the browser action', () => {
  const s = setup();
  try {
    const producer = s.world.structures.find(x => x.team === 0 && x.level > 0 && commandCard(s.world, 0, ctxOf([x.id])).some(slot => slot.command.type === 'troop'));
    assert.ok(producer, 'a producing Structure with a troop slot exists');
    s.send(s.host, { type: 'selection', ids: [producer.id] }); s.tick();
    const rich = s.lastState(s.host).hud!.card.slots.find(slot => slot.id === 'troop:footman')!;
    assert.equal(rich.enabled, true);
    const before = s.world.players[0].production.counts.footman ?? 0;
    s.send(s.host, { type: 'card', id: 'troop:footman', sequence: 1 });
    assert.equal(s.world.players[0].production.counts.footman, before + 1, 'trains exactly as the roster action does');
    assert.equal(s.host.received.filter(m => m.type === 'actionResult').at(-1)!.accepted, true);
    s.send(s.host, { type: 'card', id: 'troop:footman', sequence: 2, shift: true });
    assert.equal(s.world.players[0].production.counts.footman, before, 'shift removes one, like the browser');
  } finally { s.manager.close(); }
});

test('a card command equals the browser action for the same slot and is refused when disabled', () => {
  const s = setup();
  try {
    const footmen = mine(s.world, 0, 'footman').slice(0, 2).map(u => u.id);
    s.send(s.host, { type: 'selection', ids: footmen });
    s.send(s.host, { type: 'card', id: 'formation:wall', sequence: 1 });
    const regiments = new Set(s.world.units.filter(u => footmen.includes(u.id)).map(u => u.regiment));
    assert.ok(s.world.regiments.filter(r => r.team === 0 && regiments.has(r.index)).every(r => r.formation === 'wall'));
    // move needs a point
    s.send(s.host, { type: 'card', id: 'move', sequence: 2 });
    assert.equal(s.host.received.filter(m => m.type === 'actionResult').at(-1)!.accepted, false);
    s.send(s.host, { type: 'card', id: 'move', sequence: 3, point: { x: 10, z: 10 } });
    assert.equal(s.host.received.filter(m => m.type === 'actionResult').at(-1)!.accepted, true);
    assert.equal(s.world.units.find(u => u.id === footmen[0])!.order, 'move');
    // a card the selection does not have
    s.send(s.host, { type: 'card', id: 'ability:rally', sequence: 4 });
    assert.equal(s.host.received.filter(m => m.type === 'actionResult').at(-1)!.accepted, false);
  } finally { s.manager.close(); }
});

test('a player never receives another player\'s hud, and an unchanged hud is not repeated on deltas', () => {
  const s = setup();
  try {
    const a = mine(s.world, 0, 'footman')[0].id, b = mine(s.world, 1, 'footman')[0].id;
    s.send(s.host, { type: 'selection', ids: [a, b] });
    s.send(s.guest, { type: 'selection', ids: [b, a] });
    s.tick(); s.tick(); s.tick();
    const snapshots = (socket: FakeSocket) => socket.received.filter((m): m is Extract<ServerMessage, { type: 'snapshot' | 'delta' }> => m.type === 'snapshot' || m.type === 'delta');
    for (const m of snapshots(s.host)) assert.ok(!m.hud || m.hud.selection.unit?.id === a, 'host sees only its own unit');
    for (const m of snapshots(s.guest)) assert.ok(!m.hud || m.hud.selection.unit?.id === b, 'guest sees only its own unit');
    assert.equal(snapshots(s.host).find(m => m.type === 'snapshot')!.hud!.selection.unit!.id, a);
    assert.equal(snapshots(s.guest).find(m => m.type === 'snapshot')!.hud!.selection.unit!.id, b);
    const deltas = snapshots(s.host).filter(m => m.type === 'delta');
    assert.ok(deltas.length >= 1 && deltas.some(m => m.hud === undefined), 'unchanged hud is omitted from deltas');
    // The client keeps the last hud it was sent and decodes the world as before.
    const decoder = new SnapshotDecoder(); const start = s.host.received.find(m => m.type === 'start') as Extract<ServerMessage, { type: 'start' }>;
    assert.ok(start.hud); decoder.full(structuredClone(start.world));
    assert.ok(decoder.world);
  } finally { s.manager.close(); }
});

test('payload size of a state message with a troop selection stays small', () => {
  const s = setup();
  try {
    s.send(s.host, { type: 'selection', ids: mine(s.world, 0, 'footman').map(u => u.id) });
    s.tick();
    const hud = (s.lastState(s.host) as { hud: Hud }).hud;
    const size = JSON.stringify(hud).length;
    console.log(`hud payload for a troop selection: ${size} bytes`);
    assert.ok(size < 6000);
  } finally { s.manager.close(); }
});

test('the HUD messages do not change the protocol version', () => {
  assert.equal(PROTOCOL_VERSION, 1);
  const m: ClientMessage = { type: 'selection', ids: [] }; void m;
});
