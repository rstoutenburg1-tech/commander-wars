import assert from 'node:assert/strict';
import { lit } from './fixtures/lit';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { WebSocket } from 'ws';
import { damageUnit } from '../src/game/combat';
import {
  applyAction, command, createWorld, defaultSettings, spawn, step, type MatchSettings, type Point, type Unit, type World,
} from '../src/game/core';
import { buildRefusal, canSee, pictureOf, seesPoint, stepSight, type Left } from '../src/game/kingdom';
import { refreshStats, statsFor, unitDefinition, unitDefinitions, type Kind } from '../src/game/units';
import { quantize, SnapshotDecoder, SnapshotEncoder, worldSnapshot } from '../src/network/delta';
import { SnapshotPlayback } from '../src/network/playback';
import { PROTOCOL_VERSION, type ServerMessage } from '../src/network/protocol';
import { SeatEncoder, seatSnapshot } from '../src/network/seat-snapshot';
import { RoomManager, type Room } from '../server/rooms';
import { LeakCheck } from './fixtures/leak-check';
import { staff } from './fixtures/workers';

// Kingdom mode (ADR 0016): fog of war, decided by the server, one snapshot for each seat.

function kingdom(alliances = [0, 1, 2, 3]): World {
  const settings: MatchSettings = { ...defaultSettings(), mode: 'kingdom' };
  settings.slots.forEach((slot, i) => { slot.alliance = alliances[i]; slot.controller = 'human'; });
  return createWorld(settings);
}
/** A World with nobody in it but what a test puts there. */
function bare(alliances?: number[]) { const w = kingdom(alliances); w.units.length = 0; return w; }
/** A Unit (a finished building, for a building kind) where it is asked for, whatever the ground. */
function put(w: World, team: number, kind: Kind, x: number, z: number): Unit {
  const unit = spawn(w, team, kind, { x, z }, kind === 'footman' || kind === 'archer' ? 0 : -1);
  unit.x = x; unit.z = z; unit.goal = { x, z };
  const footprint = unitDefinition(kind).footprint ?? (unitDefinition(kind).category === 'structure-unit' ? { halfWidth: 4, halfDepth: 1 } : undefined);
  if (footprint) unit.footprint = { ...footprint, yaw: 0 };
  return unit;
}
/** Moves a Unit and lets the sight be worked out again, without the World playing on. */
function move(w: World, unit: Unit, x: number, z = unit.z) { unit.x = x; unit.z = z; unit.goal = { x, z }; look(w); }
function look(w: World) { w.step = (w.step ?? 0) + 1; w.time += 0.05; stepSight(w); }

test('sight by each kind: the Balance radius, never less than the longest reach and 5 m', () => {
  const w = bare();
  const rules = w.balance.kingdom.sight;
  for (const definition of unitDefinitions()) {
    if (definition.flags.boss) continue;
    const radius = rules.radius[definition.id as keyof typeof rules.radius];
    assert.ok(radius > 0, `${definition.id} has a radius`);
    assert.ok(radius >= statsFor(w, definition.id as Kind).range + rules.rangeMargin - 1e-9, `${definition.id} sees further than it reaches`);
    w.units.length = 0;
    const unit = put(w, 0, definition.id as Kind, 0, 0);
    look(w);
    assert.equal(seesPoint(w, 0, { x: radius - 0.05, z: 0 }), true, `${definition.id} inside`);
    assert.equal(seesPoint(w, 0, { x: 0, z: -radius - 0.05 }), false, `${definition.id} outside`);
    assert.equal(seesPoint(w, 1, { x: 0, z: 0 }), false, 'another alliance sees nothing by it');
    if (definition.category !== 'structure-unit') continue;
    unit.build = { done: 0, need: 10, paid: { gold: 0, wood: 0, ore: 0 } };
    look(w);
    assert.equal(seesPoint(w, 0, { x: rules.unfinished - 0.05, z: 0 }), true, `unfinished ${definition.id}`);
    assert.equal(seesPoint(w, 0, { x: rules.unfinished + 0.05, z: 0 }), false, `unfinished ${definition.id}`);
  }
});

test('the alliance shares what each of its seats sees', () => {
  const w = bare([0, 0, 1, 1]);
  put(w, 1, 'footman', -60, 0);
  const enemy = put(w, 2, 'footman', -30, 0);
  look(w);
  assert.equal(canSee(w, 0, enemy), true);
  assert.equal(canSee(w, 1, enemy), true);
  assert.equal(canSee(w, 3, enemy), true, 'his own side');
  assert.deepEqual(pictureOf(w, 0).units.map(u => u.id), [1, 2].map(i => w.units[i - 1].id));
});

test('a building is seen when any part of its box is in sight', () => {
  const w = bare();
  put(w, 0, 'footman', 0, 0);
  const radius = w.balance.kingdom.sight.radius.footman, keep = put(w, 1, 'base', radius + 11.9, 0);
  look(w);
  assert.equal(seesPoint(w, 0, keep), false, 'the middle is out of sight');
  assert.equal(canSee(w, 0, keep), true, 'its near edge is not');
  move(w, keep, radius + 12.1);
  assert.equal(canSee(w, 0, keep), false);
  // A turned box: its corner reaches in.
  keep.footprint = { halfWidth: 12, halfDepth: 12, yaw: Math.PI / 4 };
  move(w, keep, radius + 16.9);
  assert.equal(canSee(w, 0, keep), true);
});

test('an enemy who attacks is seen for 2 seconds more', () => {
  const w = bare();
  const victim = put(w, 0, 'footman', 0, 40), attacker = put(w, 1, 'catapult', 60, 40);
  look(w);
  assert.equal(canSee(w, 0, attacker), false);
  damageUnit(w, victim, attacker, 1);
  look(w);
  assert.equal(canSee(w, 0, attacker), true);
  assert.equal(canSee(w, 2, attacker), false, 'only to those attacked');
  for (let i = 0; i < 37; i++) look(w);
  assert.equal(canSee(w, 0, attacker), true, '1.9 s after');
  for (let i = 0; i < 3; i++) look(w);
  assert.equal(canSee(w, 0, attacker), false, '2.05 s after');
});

test('a building once seen is remembered as it was, until its spot is seen again', () => {
  const w = bare();
  const scout = put(w, 0, 'footman', 0, 0), farm = put(w, 1, 'farm', 30, 0), mine = put(w, 1, 'barracks', 30, 40);
  look(w);
  const seenAt = w.time, hp = farm.hp;
  move(w, scout, -100);
  farm.hp -= 50; farm.queue = ['footman']; // changed in the dark
  look(w);
  let held = pictureOf(w, 0).units.find(u => u.id === farm.id)!;
  assert.equal(held.remembered, true);
  assert.equal(held.seenAt, seenAt);
  assert.equal(held.hp, hp, 'as it was');
  assert.equal(held.queue, undefined);
  assert.equal(canSee(w, 0, farm), false);
  move(w, scout, 0);
  held = pictureOf(w, 0).units.find(u => u.id === farm.id)!;
  assert.equal(held.remembered, undefined);
  assert.equal(held.hp, hp - 50);
  assert.ok(pictureOf(w, 0).units.some(u => u.id === mine.id), 'in sight');
  move(w, scout, -100);
  w.units.splice(w.units.indexOf(farm), 1); // gone in the dark
  look(w);
  assert.ok(pictureOf(w, 0).units.some(u => u.id === farm.id && u.remembered), 'still remembered');
  move(w, scout, 0);
  assert.ok(!pictureOf(w, 0).units.some(u => u.id === farm.id), 'looked at, and gone');
  move(w, scout, -100);
  assert.ok(!pictureOf(w, 0).units.some(u => u.id === farm.id), 'forgotten');
  assert.ok(pictureOf(w, 0).units.some(u => u.id === mine.id && u.remembered));
  // The one who owns it never "remembers" it, and an alliance that is out sees everything, as does everybody when the match is over.
  assert.ok(pictureOf(w, 1).units.every(u => !u.remembered));
  w.players[0].eliminated = true;
  assert.equal(pictureOf(w, 0).units.length, w.units.length);
  w.players[0].eliminated = false; w.winner = 1;
  assert.equal(pictureOf(w, 0).units.length, w.units.length);
});

test('the memory is part of the World and two runs of one match keep the same', () => {
  const play = () => {
    const w = kingdom();
    for (let team = 1; team < 4; team++) command(w, new Set(w.units.filter(u => u.team === team).map(u => u.id)), 'move', { x: 0, z: 0 }, undefined, [], team);
    for (let i = 0; i < 600; i++) step(w, 0.05);
    return JSON.stringify(w.fog);
  };
  assert.equal(play(), play());
});

/** A seat's encoder and decoder, as the server and a client use them. */
function follow(w: World, seat: number) {
  const encoder = new SeatEncoder(seat), decoder = new SnapshotDecoder();
  let started = false;
  return {
    encoder, decoder,
    /** Sends a message (lost or skipped as asked) and returns what has left. */
    send(mode: 'ok' | 'lost' | 'full' = 'ok'): Left[] {
      const message = encoder.next(w);
      if (mode === 'lost') return message.left;
      const text = started && mode === 'ok' ? message.delta() : null;
      if (text) {
        const { base, patch, fx, left } = JSON.parse(text);
        if (decoder.delta(message.seq, base, patch, fx, left)) return decoder.left;
      }
      decoder.full(JSON.parse(message.full()), message.seq, message.left);
      started = true;
      return decoder.left;
    },
  };
}
const why = (left: Left[], unit: Unit) => left.find(entry => entry.id === unit.id)?.why;

test('every reason why something leaves the picture', () => {
  const w = bare();
  const hero = put(w, 0, 'hero', 0, 0), dies = put(w, 1, 'footman', 20, 0), walks = put(w, 1, 'footman', 20, 5), farm = put(w, 1, 'farm', 20, 20), far = put(w, 1, 'farm', 30, -20);
  const demolished = put(w, 1, 'barracks', 20, -35), cancelled = put(w, 1, 'farm', -30, 0), wall = put(w, 1, 'timberwall', -20, 20), ram = put(w, 1, 'ram', 0, 30);
  // A seat without a Keep is out, and one that is out sees everything.
  put(w, 0, 'base', -230, -230);
  cancelled.build = { done: 1, need: 10, paid: { gold: 0, wood: 0, ore: 0 } };
  look(w);
  const seat = follow(w, 0);
  assert.deepEqual(seat.send(), []);
  const kill = (unit: Unit) => { unit.hp = 0; w.units.splice(w.units.indexOf(unit), 1); };

  // Killed and destroyed in sight; the killer need not be seen.
  kill(dies); kill(farm); look(w);
  let left = seat.send();
  assert.equal(why(left, dies), 'killed'); assert.equal(why(left, farm), 'destroyed'); assert.equal(left.length, 2);
  assert.deepEqual(seat.send(), [], 'said once');

  // Walks out of sight, then dies there.
  move(w, walks, 120);
  assert.equal(why(seat.send(), walks), 'hidden');
  kill(walks); look(w);
  assert.deepEqual(seat.send(), [], 'not mentioned again');

  // Taken down by its owner, cancelled, and replaced by a Gate.
  assert.equal(applyAction(w, 1, { type: 'demolish', id: demolished.id }), true);
  assert.equal(applyAction(w, 1, { type: 'cancelBuild', id: cancelled.id }), true);
  left = seat.send();
  assert.equal(why(left, demolished), 'removed', 'told before the next step');
  assert.equal(why(left, cancelled), 'removed');
  look(w);
  assert.deepEqual(seat.send(), []);
  w.players[1].tier = 3; w.players[1].gold = w.players[1].wood = w.players[1].ore = 10000;
  put(w, 1, 'base', 90, 90); put(w, 1, 'builder', -20, 24); look(w); seat.send();
  wall.footprint = { halfWidth: 4, halfDepth: 1, yaw: 0 };
  assert.equal(applyAction(w, 1, { type: 'build', building: 'gate', point: { x: -20, z: 20 }, material: 'timber' }), true);
  look(w);
  assert.equal(why(seat.send(), wall), 'removed');

  // A Cart that goes with its producer.
  const mine = put(w, 1, 'goldmine', -10, -30), cart = put(w, 1, 'cart', -5, -10);
  cart.producer = mine.id; cart.haul = 'returning';
  look(w); seat.send();
  w.units.splice(w.units.indexOf(mine), 1);
  step(w, 0.05);
  assert.ok(!w.units.includes(cart));
  left = seat.send();
  assert.equal(why(left, cart), 'removed'); assert.equal(why(left, mine), 'destroyed');

  // Remembered, gone in the dark, then looked at.
  move(w, hero, -150); move(w, ram, 120);
  left = seat.send();
  assert.equal(why(left, ram), 'hidden');
  assert.equal(why(left, far), undefined, 'a remembered building stays');
  assert.equal(seat.decoder.world!.units.find(u => u.id === far.id)!.remembered, true);
  kill(far); look(w);
  assert.equal(why(seat.send(), far), undefined, 'nobody saw it fall');
  move(w, hero, 0);
  assert.equal(why(seat.send(), far), 'removed');
});

test('a seat that skipped messages is told all that left since the last one it had', () => {
  const w = bare();
  put(w, 0, 'hero', 0, 0);
  const dies = put(w, 1, 'footman', 20, 0), walks = put(w, 1, 'footman', 20, 5), farm = put(w, 1, 'farm', 20, 20), own = put(w, 0, 'footman', -5, 0);
  look(w);
  const seat = follow(w, 0);
  seat.send();
  // Nothing is made for a skipped message (the server makes one only when it sends).
  move(w, walks, 120);
  walks.hp = 0; w.units.splice(w.units.indexOf(walks), 1); look(w);
  for (const unit of [dies, farm, own]) { unit.hp = 0; w.units.splice(w.units.indexOf(unit), 1); }
  look(w);
  const left = seat.send('full');
  assert.equal(why(left, walks), 'hidden', 'it was hidden when it died');
  assert.equal(why(left, dies), 'killed');
  assert.equal(why(left, farm), 'destroyed');
  assert.equal(why(left, own), 'killed');
  assert.equal(seat.decoder.world!.units.length, 1);
});

test('a unit that comes back does not slide from where it was last seen', () => {
  const w = bare();
  put(w, 0, 'hero', 0, 0);
  const enemy = put(w, 1, 'footman', 20, 0);
  look(w);
  const seat = follow(w, 0), playback = new SnapshotPlayback();
  let now = 0;
  const frame = () => { seat.send(); playback.push(seat.decoder.world!, now += 50); return playback.sample(seat.decoder.world!, now).units.find(u => u.id === enemy.id); };
  frame(); frame();
  move(w, enemy, 200);
  for (let i = 0; i < 4; i++) { look(w); assert.ok((frame()?.x ?? 20) === 20 || frame() === undefined); }
  move(w, enemy, -20);
  for (let i = 0; i < 4; i++) { look(w); assert.equal(frame()!.x, -20); }
});

test('a client steps its picture without keeping a fog of its own', () => {
  const w = kingdom();
  for (let team = 1; team < 4; team++) command(w, new Set(w.units.filter(u => u.team === team).map(u => u.id)), 'move', { x: 0, z: 0 }, undefined, [], team);
  const seat = follow(w, 0);
  for (let i = 0; i < 400; i++) step(w, 0.05);
  seat.send();
  const client = structuredClone(seat.decoder.world!);
  assert.equal(client.fogged, true);
  for (let i = 0; i < 40; i++) step(client, 0.05);
  assert.equal(client.fog, undefined);
  assert.equal(client.nextId > Math.max(...client.units.map(u => u.id)), true);
});

// The server.

class FakeSocket extends EventEmitter {
  readyState: number = WebSocket.OPEN; bufferedAmount = 0; received: string[] = [];
  send(text: string) { this.received.push(text); }
  close() { this.readyState = WebSocket.CLOSED; }
}
const say = (socket: FakeSocket, message: object) => socket.emit('message', Buffer.from(JSON.stringify(message)), false);

function room(mode: 'classic' | 'kingdom', humans = 4) {
  const manager = new RoomManager({ clock: () => 0, tickLog: () => {} });
  const settings: MatchSettings = { ...defaultSettings(), ...mode === 'kingdom' && { mode } };
  settings.slots.forEach((slot, i) => { slot.controller = i < humans ? 'human' : 'closed'; slot.alliance = i; });
  const sockets = Array.from({ length: humans }, () => new FakeSocket());
  sockets.forEach(socket => manager.attach(socket as unknown as WebSocket));
  say(sockets[0], { type: 'create', version: PROTOCOL_VERSION, name: 'Seat0', settings });
  const match: Room = [...manager.rooms.values()][0];
  sockets.slice(1).forEach((socket, i) => say(socket, { type: 'join', version: PROTOCOL_VERSION, name: `Seat${i + 1}`, code: match.code }));
  sockets.slice(1).forEach(socket => say(socket, { type: 'ready', ready: true }));
  say(sockets[0], { type: 'start' });
  clearInterval(match.tickTimer);
  return { manager, sockets, room: match, world: match.world!, send: () => manager['snapshot'](match), close: () => manager.close() };
}

/** What a client holds after these messages. */
function reader() {
  const decoder = new SnapshotDecoder();
  return {
    decoder, resyncs: 0,
    read(text: string) {
      const message = JSON.parse(text) as ServerMessage;
      if (message.type === 'start') decoder.full(JSON.parse(text).world, undefined, message.left);
      else if (message.type === 'snapshot') decoder.full(JSON.parse(text).world, message.seq, message.left);
      else if (message.type === 'delta') { const m = JSON.parse(text); if (!decoder.delta(m.seq, m.base, m.patch, m.fx, m.left)) this.resyncs++; }
      else return undefined;
      return message;
    },
  };
}
const COMPARED = ['time', 'units', 'players', 'regiments', 'gates', 'events', 'territories', 'winner', 'fogged', 'nextId'] as const;
function samePicture(client: World, w: World, seat: number, label: string) {
  const want = quantize(seatSnapshot(w, seat)) as unknown as World, got = quantize(client) as unknown as World;
  for (const key of COMPARED) {
    const theirs = key === 'gates' ? got.gates.map(g => g.site < 0 ? g : { ...g }) : got[key];
    assert.deepEqual(theirs, want[key], `${label}: ${key}`);
  }
}

test('a delta stream decodes to the seat\'s own picture, through losses, skipped messages and a reconnect', () => {
  const m = room('kingdom', 2);
  try {
    const w = m.world, readers = [reader(), reader()];
    let sockets = m.sockets;
    const drain = () => sockets.forEach((socket, seat) => { for (const text of socket.received) readers[seat].read(text); socket.received = []; });
    drain();
    for (let seat = 0; seat < 2; seat++) command(w, new Set(w.units.filter(u => u.team === seat).map(u => u.id)), 'move', { x: seat ? 8 : -8, z: 0 }, undefined, [], seat);
    const play = (steps: number) => { for (let i = 0; i < steps; i++) { step(w, 0.05); m.send(); drain(); } };
    const same = (label: string) => readers.forEach((r, seat) => samePicture(r.decoder.world!, w, seat, `${label}, seat ${seat}`));
    play(100); same('running');
    // A message lost on the way: the next delta does not build on what the client holds, so it asks again.
    step(w, 0.05); m.send(); sockets.forEach(s => s.received = []);
    step(w, 0.05); m.send(); drain();
    assert.ok(readers[0].resyncs > 0);
    say(sockets[0], { type: 'resync' }); say(sockets[1], { type: 'resync' });
    play(5); same('after a resync');
    // Congestion: nothing is sent, then a full snapshot.
    sockets[0].bufferedAmount = 128 * 1024;
    const behind = readers[0].decoder.world!.units.map(u => u.id);
    play(400);
    sockets[0].bufferedAmount = 0;
    step(w, 0.05); m.send();
    const next = JSON.parse(sockets[0].received[0]);
    assert.equal(next.type, 'snapshot');
    for (const entry of (next.left ?? []) as Left[]) assert.ok(behind.includes(entry.id), 'left is measured from the last message sent');
    drain(); play(3); same('after congestion');
    // Reconnect.
    const token = JSON.parse(JSON.stringify(m.room.members[1])).token as string;
    const had = readers[1].decoder.world!.units.map(u => u.id);
    sockets[1].emit('close');
    for (let i = 0; i < 400; i++) step(w, 0.05);
    const back = new FakeSocket();
    m.manager.attach(back as unknown as WebSocket);
    say(back, { type: 'resume', version: PROTOCOL_VERSION, code: m.room.code, token });
    sockets = [sockets[0], back];
    const start = back.received.map(text => JSON.parse(text)).find(message => message.type === 'start');
    const ids = new Set(start.world.units.map((u: Unit) => u.id));
    for (const entry of (start.left ?? []) as Left[]) assert.ok(had.includes(entry.id) && !ids.has(entry.id));
    for (const id of had) assert.ok(ids.has(id) || (start.left as Left[] | undefined)?.some(e => e.id === id), 'what it had is here or accounted for');
    drain(); play(3); same('after a reconnect');
  } finally { m.close(); }
});

test('a classic match sends every seat the same bytes, those of the one shared encoder', () => {
  const m = room('classic', 2);
  try {
    const reference = new SnapshotEncoder();
    const start = m.sockets.map(socket => JSON.parse(socket.received.find(t => t.startsWith('{"type":"start"'))!));
    assert.deepEqual(start[0].world, JSON.parse(JSON.stringify(worldSnapshot(m.world))));
    for (const message of start) assert.deepEqual(Object.keys(message), ['type', 'world', 'seat', 'ack', 'hud']);
    for (let i = 0; i < 20; i++) {
      m.sockets.forEach(s => s.received = []);
      step(m.world, 0.05);
      const seq = reference.next(m.world);
      m.send();
      const [a, b] = m.sockets.map(s => s.received[0].replace(/"ack":\d+,(?:"hud":\{.*?\},(?="base"|"world"))?/, ''));
      assert.equal(a, b);
      assert.equal(a, i ? `{"type":"delta","seq":${seq},${reference.delta()!.slice(1)}` : `{"type":"snapshot","seq":${seq},"world":${reference.full(m.world)}}`);
    }
    assert.equal(m.world.fog, undefined);
  } finally { m.close(); }
});

/** A finished building of the seat at open ground near a point. */
function raise(w: World, team: number, building: string, near: Point, from = 0): Unit {
  if (building === 'base') return w.units.find(u => u.team === team && u.kind === 'base')!;
  const stock = { ...w.players[team] }, balance = w.balance;
  // The ground is chosen as if the seat had looked at it.
  lit(w);
  Object.assign(w.players[team], { gold: 1e6, wood: 1e6, ore: 1e6, tier: 3 });
  try {
    for (let ring = from; ring <= 200; ring += 4) for (let i = 0; i < Math.max(1, ring); i += 3) {
      const angle = i / Math.max(1, ring) * Math.PI * 2, point = { x: near.x + ring * Math.cos(angle), z: near.z + ring * Math.sin(angle) };
      if (buildRefusal(w, team, building, point, 0)) continue;
      const id = w.nextId;
      if (!applyAction(w, team, { type: 'build', building, point, yaw: 0 })) continue;
      const unit = w.units.find(u => u.id === id)!;
      delete unit.build; unit.hp = unit.maxHp;
      for (const u of w.units) if (u.job === id) delete u.job;
      return unit;
    }
    throw new Error(`no ground for ${building}`);
  } finally { w.balance = balance; Object.assign(w.players[team], { gold: stock.gold, wood: stock.wood, ore: stock.ore }); }
}

test('a ten-minute four-seat match: no seat is sent anything it neither sees nor remembers', t => {
  const m = room('kingdom', 4);
  try {
    const w = m.world, check = new LeakCheck(), readers = [0, 1, 2, 3].map(reader), reasons: Record<string, number> = {};
    let remembered = 0, seenEnemies = 0, checked = 0;
    const drain = () => m.sockets.forEach((socket, seat) => {
      for (const text of socket.received) {
        const message = readers[seat].read(text);
        if (!message) continue;
        const client = readers[seat].decoder.world!;
        assert.deepEqual(check.check(w, seat, JSON.parse(text), client), [], `seat ${seat} at ${w.time.toFixed(2)} s`);
        for (const entry of readers[seat].decoder.left) reasons[entry.why] = (reasons[entry.why] ?? 0) + 1;
        for (const unit of client.units) if (unit.remembered) remembered++; else if (unit.team !== seat) seenEnemies++;
        checked++;
      }
      socket.received = [];
    });
    check.watch(w); drain();
    const own = (seat: number, kinds?: string[]) => new Set(w.units.filter(u => u.team === seat && u.hp > 0 && u.speed > 0 && u.kind !== 'cart' && (!kinds || kinds.includes(u.kind))).map(u => u.id));
    const keeps: Unit[] = [], barracks: Unit[] = [], farms: Unit[] = [];
    for (let seat = 0; seat < 4; seat++) {
      const start = w.kingdom!.starts[seat];
      Object.assign(w.players[seat], { gold: 5000 + seat, wood: 5000 + seat, ore: 5000 + seat });
      keeps.push(raise(w, seat, 'base', start));
      farms.push(raise(w, seat, 'farm', start)); farms.push(raise(w, seat, 'farm', start, 8));
      barracks.push(raise(w, seat, 'barracks', start));
      staff(w, raise(w, seat, 'goldmine', w.kingdom!.deposits.find(d => d.id.startsWith(`deposit-${seat}-`) && d.resource === 'gold')!), 2);
      assert.equal(applyAction(w, seat, { type: 'train', building: barracks[seat].id, kind: 'footman', count: 5 }), true);
      for (let i = 0; i < 14; i++) spawn(w, seat, 'footman', { x: start.x + (i % 7) * 2 - 6, z: start.z + Math.floor(i / 7) * 2 + 4 }, 0);
    }
    // Heroes grown sturdy: they walk ahead and see the enemy towns that the orders below are about, and a new one falls before he does (#244).
    // Vitality alone no longer does it, so they are what a Tier 1 hero can grow to: level 10, Resilience, a rank of Vitality and the Bulwark.
    for (let seat = 0; seat < 4; seat++) {
      const p = w.players[seat];
      p.level = 10; p.skills.resilience = 5; p.training.vitality = 1; p.items.bulwark = true; p.equipment.armor = 'bulwark';
      refreshStats(w, seat);
    }
    for (const farm of farms) farm.hp = 60;
    // Outposts toward the middle of the Map, each with the next seat's men close by, so that there is fighting from the start.
    for (let seat = 0; seat < 4; seat++) {
      const s = w.kingdom!.starts[seat], outpost = raise(w, seat, 'farm', { x: s.x * 0.25, z: s.z * 0.25 });
      outpost.hp = 60;
      for (let i = 0; i < 6; i++) spawn(w, (seat + 1) % 4, 'footman', { x: outpost.x + i * 2 - 5, z: outpost.z + 14 }, 0);
    }
    /** Heroes and troops of each seat walk to another seat's base, or home. */
    const march = (offset: number) => {
      for (let seat = 0; seat < 4; seat++) {
        const to = w.kingdom!.starts[(seat + offset) % 4], ids = own(seat, ['hero', 'footman']);
        if (ids.size) command(w, ids, offset ? 'advance' : 'move', { x: to.x, z: to.z }, undefined, [], seat);
      }
    };
    const script: Record<number, () => void> = {
      30: () => march(1), 100: () => march(0),
      140: () => { for (let seat = 0; seat < 4; seat++) applyAction(w, seat, { type: 'train', building: barracks[seat].id, kind: 'footman', count: 5 }); applyAction(w, 1, { type: 'demolish', id: farms[2].id }); },
      // 110 s out: at 3.5 m/s the armies of opposite seats are 340 m on their way, and meet, only after 97.
      200: () => march(2), 310: () => march(0),
      300: () => { for (let seat = 0; seat < 4; seat++) { const s = w.kingdom!.starts[seat]; applyAction(w, seat, { type: 'buildWall', from: { x: s.x - 14, z: s.z + 30 }, to: { x: s.x + 14, z: s.z + 30 } }); } },
      330: () => march(3), 420: () => march(0),
      450: () => say(m.sockets[3], { type: 'leave' }),
      460: () => march(1), 540: () => march(0),
    };
    /** Each seat sets its troops on an enemy building it sees, as its picture shows it. */
    const raid = () => {
      for (let seat = 0; seat < 4; seat++) {
        const target = pictureOf(w, seat).units.find(u => u.team !== seat && !u.remembered && u.kind === 'farm');
        const ids = own(seat, ['footman']);
        if (target && ids.size) command(w, ids, 'attack', undefined, target.id, [], seat);
      }
    };
    // Orders as players give them: at whatever the picture holds, at ids it does not hold, and escorts of its own Carts and builders.
    let attacks = 0, escorts = 0;
    const orders = () => {
      for (let seat = 0; seat < 4; seat++) {
        const known = pictureOf(w, seat).units.filter(u => u.team !== seat), ids = [...own(seat, ['footman'])];
        if (!ids.length) continue;
        const target = known.length ? known[(seat * 7 + Math.round(w.time)) % known.length].id : undefined;
        if (target !== undefined && applyAction(w, seat, { type: 'order', ids: ids.slice(0, 8), order: 'attack', point: w.kingdom!.starts[(seat + 1) % 4], target })) attacks++;
        applyAction(w, seat, { type: 'order', ids, order: 'attack', point: w.kingdom!.starts[seat], target: (seat * 131 + Math.round(w.time)) % w.nextId });
        const charge = w.units.find(u => u.team === seat && u.hp > 0 && (u.kind === 'cart' || u.kind === 'builder'));
        if (charge && Math.round(w.time / 25) % 3 === 0 && applyAction(w, seat, { type: 'order', ids, order: 'follow', target: charge.id })) escorts++;
      }
    };
    const from = performance.now();
    for (let tick = 0; tick < 12000; tick++) {
      if (tick % 500 === 300) orders();
      script[Math.round(tick / 20)]?.(); delete script[Math.round(tick / 20)];
      if (tick % 200 === 100) raid();
      step(w, 0.05);
      check.watch(w);
      // A message every quarter second.
      if (tick % 5 === 4) { m.send(); drain(); }
    }
    t.diagnostic(`${checked} messages checked in ${((performance.now() - from) / 1000).toFixed(0)} s; left: ${JSON.stringify(reasons)}; ${w.units.length} units at the end; winner ${w.winner}`);
    t.diagnostic(`${attacks} attack orders at what was known, ${escorts} escorts`);
    assert.ok(attacks > 10 && escorts > 0);
    assert.equal(readers.reduce((sum, r) => sum + r.resyncs, 0), 0);
    // The match did what the check is there for.
    assert.ok(seenEnemies > 1000 && remembered > 1000, `${seenEnemies} seen, ${remembered} remembered`);
    for (const reason of ['killed', 'destroyed', 'removed', 'hidden']) assert.ok(reasons[reason] > 0, reason);
    assert.equal(w.winner, null);
  } finally { m.close(); }
});

test('the leak check names the path of a leak', () => {
  const w = bare();
  put(w, 0, 'hero', 0, 0);
  const hidden = put(w, 1, 'footman', 150, 0);
  look(w);
  const seat = follow(w, 0), check = new LeakCheck();
  seat.send();
  const honest = seat.decoder.world!, wire = () => JSON.parse(JSON.stringify(seatSnapshot(w, 0))) as World;
  assert.deepEqual(check.check(w, 0, { type: 'snapshot', world: wire() }, honest), []);
  const leaky = wire();
  leaky.units.push(structuredClone(hidden));
  leaky.players[1].gold = 7;
  leaky.events.unshift('Red commander fell.');
  leaky.units[0].target = put(w, 1, 'footman', 160, 0).id;
  const found = check.check(w, 0, { type: 'snapshot', world: leaky }, leaky).join('\n');
  for (const path of [`client.units[${hidden.id}]`, 'client.players[1].gold', 'client.events[0]', 'message.world.units.0.target']) assert.ok(found.includes(path), `${path} in\n${found}`);
});

