import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { WebSocket } from 'ws';
import { createGameServer, type GameServerOptions } from '../server/index.ts';
import { defaultSettings } from '../src/game/core';
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from '../src/network/protocol.ts';
import { SnapshotDecoder, quantize } from '../src/network/delta.ts';
import { BALANCES, registerBalance, type Balance } from '../src/game/balance';

class Peer {
  readonly messages: ServerMessage[] = [];
  private waiters: { test: (value: ServerMessage) => boolean; resolve: (value: ServerMessage) => void }[] = [];
  readonly decoder = new SnapshotDecoder();
  deltas = 0;
  constructor(readonly socket: WebSocket) { socket.on('message', data => {
    let message = JSON.parse(data.toString()) as ServerMessage;
    // Rebuild full worlds from deltas exactly as the browser client does, so tests can assert on snapshots.
    if (message.type === 'start' || message.type === 'snapshot') this.decoder.full(structuredClone(message.world), message.type === 'snapshot' ? message.seq : undefined);
    if (message.type === 'delta') {
      this.deltas++;
      const world = this.decoder.delta(message.seq, message.base, message.patch, message.fx);
      if (!world) { this.send({ type: 'resync' }); return; }
      message = { type: 'snapshot', world: structuredClone(world), ack: message.ack, seq: message.seq };
    }
    const index = this.waiters.findIndex(waiter => waiter.test(message));
    if (index >= 0) this.waiters.splice(index, 1)[0].resolve(message); else this.messages.push(message);
  }); }
  /** Lobby-entry messages get the current protocol version unless the test sets its own (or sendRaw). */
  send(message: Omit<ClientMessage, 'version'> & { version?: number } | object) {
    const entry = ['create', 'join', 'resume'].includes((message as { type?: string }).type ?? '');
    this.socket.send(JSON.stringify(entry ? { version: PROTOCOL_VERSION, ...message } : message));
  }
  sendRaw(message: object) { this.socket.send(JSON.stringify(message)); }
  async wait<T extends ServerMessage['type']>(type: T, check: (message: Extract<ServerMessage, { type: T }>) => boolean = () => true): Promise<Extract<ServerMessage, { type: T }>> {
    const matches = (message: ServerMessage) => message.type === type && check(message as Extract<ServerMessage, { type: T }>);
    const index = this.messages.findIndex(matches);
    if (index >= 0) return this.messages.splice(index, 1)[0] as Extract<ServerMessage, { type: T }>;
    let waiter: typeof this.waiters[number];
    return new Promise<ServerMessage>((resolve, reject) => {
      const timer = setTimeout(() => { this.waiters = this.waiters.filter(value => value !== waiter); reject(new Error(`Timed out waiting for ${type}`)); }, 4000);
      waiter = { test: matches, resolve: value => { clearTimeout(timer); resolve(value); } }; this.waiters.push(waiter);
    }) as Promise<Extract<ServerMessage, { type: T }>>;
  }
  async close() { if (this.socket.readyState === WebSocket.CLOSED) return; const closed = once(this.socket, 'close'); this.socket.close(); await closed; }
}
async function fixture(t: TestContext, options: GameServerOptions = {}) {
  const server = await createGameServer({ port: 0, host: '127.0.0.1', ...options }), peers: Peer[] = [];
  t.after(async () => { for (const peer of peers) peer.socket.terminate(); await server.close(); });
  return { server, open: async () => { const socket = new WebSocket(server.url.replace('http:', 'ws:') + '/ws'), peer = new Peer(socket); peers.push(peer); await once(socket, 'open'); return peer; } };
}
function twoHumans() {
  const settings = defaultSettings(); settings.slots[1].controller = 'human';
  settings.slots.forEach((slot, index) => slot.alliance = Math.floor(index / 2));
  settings.slots[2].difficulty = 'hard'; settings.slots[3].difficulty = 'easy'; return settings;
}

test('server room settings select one Balance for both worlds without sending its tables', async t => {
  const balance = structuredClone(BALANCES.default) as Balance;
  balance.stats.footman.damage = 27;
  const unregister = registerBalance('online-fixture', balance);
  t.after(unregister);
  const { server, open } = await fixture(t), host = await open(), guest = await open();
  const settings = twoHumans(); settings.balance = 'online-fixture';
  host.send({ type: 'create', name: 'Host', settings }); const welcome = await host.wait('welcome');
  assert.equal(welcome.lobby.settings.balance, 'online-fixture');
  guest.send({ type: 'join', name: 'Guest', code: welcome.lobby.code }); await guest.wait('welcome');
  guest.send({ type: 'ready', ready: true }); await host.wait('lobby', value => value.lobby.members.some(member => member.seat === 1 && member.ready));
  host.send({ type: 'start' });
  const start = await host.wait('start'), guestStart = await guest.wait('start');
  const clientWorld = host.decoder.world!;
  const room = server.rooms.rooms.get(welcome.lobby.code)!;
  assert.equal(start.world.settings?.balance, 'online-fixture');
  assert.equal(guestStart.world.settings?.balance, 'online-fixture');
  assert.equal(room.world?.balance.stats.footman.damage, 27);
  assert.equal(Object.hasOwn(start.world, 'balance'), false);
  assert.equal(Object.hasOwn(guestStart.world, 'balance'), false);
  assert.equal(clientWorld.balance.stats.footman.damage, 27);
  assert.equal(guest.decoder.world!.balance.stats.footman.damage, 27);
  assert.deepEqual(clientWorld.balance, room.world?.balance, 'both peers and the server resolve the same unquantized values');
  assert.notEqual(clientWorld.balance, BALANCES['online-fixture']);
  assert.equal(JSON.stringify(start.world).includes('"stats"'), false);
});

test('actual WebSocket lobby supports human/AI 2v2 setup, teams, readiness and authoritative seat ownership', async t => {
  const { server, open } = await fixture(t), host = await open(), guest = await open();
  host.send({ type: 'create', name: '<Host>\n', settings: twoHumans() });
  const welcome = await host.wait('welcome'); assert.match(welcome.lobby.code, /^[A-Z2-9]{6}$/); assert.equal(welcome.lobby.members[0].name, 'Host'); assert.equal(welcome.lobby.members[0].ready, true);
  guest.send({ type: 'join', name: 'Guest', code: welcome.lobby.code.toLowerCase() }); const joined = await guest.wait('welcome'); assert.equal(joined.seat, 1);
  host.send({ type: 'start' }); assert.match((await host.wait('error')).message, /connected and ready/);
  guest.send({ type: 'configure', settings: twoHumans() }); assert.match((await guest.wait('error')).message, /Only the host/);
  const rejected = twoHumans(); rejected.slots[1].controller = 'ai'; host.send({ type: 'configure', settings: rejected }); assert.match((await host.wait('error')).message, /occupied human/);
  guest.send({ type: 'team', alliance: 2 }); await host.wait('lobby', message => message.lobby.settings.slots[1].alliance === 2);
  guest.send({ type: 'team', alliance: 0 }); await host.wait('lobby', message => message.lobby.settings.slots[1].alliance === 0 && message.lobby.revision > joined.lobby.revision + 1);
  guest.send({ type: 'ready', ready: true }); await host.wait('lobby', message => message.lobby.members.find(member => member.seat === 1)?.ready === true);
  host.send({ type: 'start' }); const start = await host.wait('start'), otherStart = await guest.wait('start');
  assert.equal(otherStart.seat, 1); assert.equal(start.world.networked, true); assert.deepEqual(start.world.players.map(p => p.alliance), [0, 0, 1, 1]); assert.deepEqual(start.world.players.map(p => p.difficulty), ['normal', 'normal', 'hard', 'easy']);
  const hostHero = start.world.units.find(u => u.team === 0 && u.kind === 'hero')!;
  guest.send({ type: 'action', sequence: 1, action: { type: 'order', ids: [hostHero.id], order: 'move', point: { x: 0, z: 25 } } }); assert.match((await guest.wait('error')).message, /not owned/);
  // An extra claimed seat cannot override the seat derived from the connection.
  guest.send({ type: 'action', sequence: 2, seat: 0, action: { type: 'heroSetting', field: 'combatStyle', value: 'ranged' }, world: { winner: 1 } });
  const snap = await host.wait('snapshot', message => message.world.players[1].combatStyle === 'ranged');
  assert.equal(snap.world.players[0].combatStyle, 'melee'); assert.equal(snap.world.winner, null); // Snapshots carry positions rounded to 3 decimals.
  assert.deepEqual(snap.world.units.find(u => u.id === hostHero.id)!.goal, quantize(hostHero.goal));
  guest.send({ type: 'action', sequence: 2, action: { type: 'production', field: 'reserve', value: 2000 } }); assert.match((await guest.wait('error')).message, /sequence/);
  const forestId = start.world.structures.find(s => s.team === 1 && s.structure === 'forest')!.id;
  guest.send({ type: 'action', sequence: 3, action: { type: 'upgradeStructure', id: forestId } });
  const upgrade = await guest.wait('snapshot', message => message.world.structures.find(s => s.id === forestId)?.construction !== undefined);
  assert.equal(upgrade.world.structures.find(s => s.id === forestId)?.construction !== undefined, true);
  assert.equal(upgrade.world.structures.find(s => s.team === 0 && s.structure === 'forest')?.construction, undefined);
  guest.send({ type: 'action', sequence: 4, action: { type: 'pause' } }); assert.match((await guest.wait('error')).message, /unavailable/);
  assert.equal(server.rooms.rooms.get(welcome.lobby.code)!.phase, 'playing');
});

test('four human commanders can fill a 2v2 lobby and the fourth seat controls only its own army', async t => {
  const { open } = await fixture(t), peers = await Promise.all([open(), open(), open(), open()]);
  const settings = twoHumans(); settings.slots.forEach(slot => slot.controller = 'human');
  peers[0].send({ type: 'create', name: 'Blue', settings }); const welcome = await peers[0].wait('welcome');
  for (let i = 1; i < 4; i++) {
    peers[i].send({ type: 'join', name: `Commander ${i + 1}`, code: welcome.lobby.code });
    assert.equal((await peers[i].wait('welcome')).seat, i);
    peers[i].send({ type: 'ready', ready: true });
    await peers[0].wait('lobby', message => message.lobby.members.find(member => member.seat === i)?.ready === true);
  }
  const extra = await open(); extra.send({ type: 'join', name: 'Fifth player', code: welcome.lobby.code });
  assert.match((await extra.wait('error')).message, /No open human/);
  peers[0].send({ type: 'start' }); const starts = await Promise.all(peers.map(peer => peer.wait('start')));
  assert.deepEqual(starts.map(start => start.seat), [0, 1, 2, 3]);
  assert.ok(starts[3].world.players.every(player => player.controller === 'human'));
  const purple = starts[3].world.units.find(unit => unit.team === 3 && unit.kind === 'hero')!;
  peers[3].send({ type: 'action', sequence: 1, action: { type: 'order', ids: [purple.id], order: 'move', point: { x: 80, z: 80 } } });
  const snapshot = await peers[0].wait('snapshot', message => message.world.units.some(unit => unit.id === purple.id && unit.goal.x === 80 && unit.goal.z === 80));
  assert.equal(snapshot.world.units.find(unit => unit.id === purple.id)!.order, 'move');
  assert.ok(snapshot.world.units.filter(unit => unit.team !== 3 && unit.kind === 'hero').every(unit => unit.order !== 'move'));
  peers[3].send({ type: 'action', sequence: 2, action: { type: 'production', field: 'regiment', value: 8 } });
  const production = await peers[1].wait('snapshot', message => message.world.players[3].production.regiment === 8);
  assert.deepEqual(production.world.players.map(player => player.production.regiment), [0, 0, 0, 8]);
});

test('wrong codes and tokens fail, disconnected seats reserve ownership and reconnect to the same live world', async t => {
  const { server, open } = await fixture(t, { reconnectGraceMs: 100 }), host = await open(), guest = await open(), bad = await open();
  bad.send({ type: 'join', name: 'Wrong', code: 'ABC234' }); assert.match((await bad.wait('error')).message, /Lobby not found/);
  host.send({ type: 'create', name: 'Host', settings: twoHumans() }); const welcome = await host.wait('welcome');
  guest.send({ type: 'join', name: 'Guest', code: welcome.lobby.code }); const joined = await guest.wait('welcome');
  bad.send({ type: 'resume', code: welcome.lobby.code, token: 'wrong' }); assert.match((await bad.wait('error')).message, /no longer available/);
  guest.send({ type: 'ready', ready: true }); await host.wait('lobby', message => message.lobby.members.find(member => member.seat === 1)?.ready === true);
  host.send({ type: 'start' }); const start = await guest.wait('start'); await host.wait('start');
  guest.send({ type: 'action', sequence: 10, action: { type: 'heroSetting', field: 'combatStyle', value: 'ranged' } }); await host.wait('snapshot', message => message.world.players[1].combatStyle === 'ranged');
  await guest.close(); await host.wait('lobby', message => message.lobby.members.find(member => member.seat === 1)?.connected === false);
  const takeover = await host.wait('snapshot', message => message.world.players[1].controller === 'ai'); assert.ok(takeover.world.time > start.world.time);
  const resumed = await open(); resumed.send({ type: 'resume', code: welcome.lobby.code, token: joined.token }); const back = await resumed.wait('welcome'), current = await resumed.wait('start');
  assert.equal(back.id, joined.id); assert.equal(back.seat, 1); assert.equal(current.world.players[1].controller, 'human'); assert.ok(current.world.time >= takeover.world.time);
  resumed.send({ type: 'action', sequence: 1, action: { type: 'heroSetting', field: 'combatStyle', value: 'melee' } }); await host.wait('snapshot', message => message.world.players[1].combatStyle === 'melee' && message.world.players[1].controller === 'human');
  resumed.send({ type: 'leave' }); await resumed.wait('left'); const left = await host.wait('snapshot', message => message.world.players[1].controller === 'ai'); assert.ok(left.world.time >= current.world.time);
  bad.send({ type: 'resume', code: welcome.lobby.code, token: joined.token }); assert.match((await bad.wait('error')).message, /no longer available/);
  assert.equal(server.rooms.rooms.get(welcome.lobby.code)!.members.length, 1);
});

test('lobby host transfers on disconnect, keeps reservation and rejects one-alliance starts', async t => {
  const { open } = await fixture(t), host = await open(), guest = await open(), newcomer = await open();
  const settings = twoHumans(); settings.slots[2].controller = settings.slots[3].controller = 'closed';
  host.send({ type: 'create', name: 'Host', settings }); const welcome = await host.wait('welcome');
  guest.send({ type: 'join', name: 'Guest', code: welcome.lobby.code }); const joined = await guest.wait('welcome');
  await host.close(); const transferred = await guest.wait('lobby', message => message.lobby.hostId === joined.id);
  assert.equal(transferred.lobby.members.find(member => member.seat === 0)?.connected, false);
  newcomer.send({ type: 'join', name: 'New', code: welcome.lobby.code }); assert.match((await newcomer.wait('error')).message, /No open human sections/);
  const single = structuredClone(transferred.lobby.settings); single.slots.forEach(slot => slot.alliance = 0); guest.send({ type: 'configure', settings: single }); await guest.wait('lobby', message => message.lobby.settings.slots.every(slot => slot.alliance === 0));
  guest.send({ type: 'start' }); assert.match((await guest.wait('error')).message, /opposing teams/);
  const resume = await open(); resume.send({ type: 'resume', code: welcome.lobby.code, token: welcome.token }); const restored = await resume.wait('welcome'); assert.equal(restored.seat, 0); assert.equal(restored.lobby.hostId, joined.id);
});

test('server serves the built game and health endpoint without exposing source or dot files', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'commander-wars-server-')); t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, 'index.html'), '<!doctype html><title>Commander Wars</title>'); await mkdir(join(directory, 'assets')); await writeFile(join(directory, 'assets', 'game.js'), 'console.log("game")');
  const { server } = await fixture(t, { distDir: directory });
  assert.equal((await fetch(server.url + '/')).status, 200); assert.match(await (await fetch(server.url + '/lobby/ABC234')).text(), /Commander Wars/);
  const script = await fetch(server.url + '/assets/game.js'); assert.equal(script.status, 200); assert.match(script.headers.get('content-type')!, /javascript/);
  assert.deepEqual(await (await fetch(server.url + '/health')).json(), { ok: true, game: 'commander-wars', rooms: 0 });
  for (const path of ['/src/game/world.ts', '/.env', '/assets/missing.js', '/%2e%2e%5csrc%5cgame%5cworld.ts']) assert.equal((await fetch(server.url + path)).status, 404);
  assert.equal((await fetch(server.url + '/', { method: 'POST' })).status, 405);
});

test('server gzip-negotiates compressible static files and varies by Accept-Encoding', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'commander-wars-gzip-')); t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, 'index.html'), '<!doctype html><title>Commander Wars</title>'); await mkdir(join(directory, 'assets')); await writeFile(join(directory, 'assets', 'game.js'), 'const game = "Commander Wars";'.repeat(100));
  const { server } = await fixture(t, { distDir: directory });
  const get = (acceptEncoding?: string) => new Promise<{ status: number; headers: import('node:http').IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
    const request = httpRequest(`${server.url}/assets/game.js`, { headers: acceptEncoding ? { 'Accept-Encoding': acceptEncoding } : {} }, response => {
      const chunks: Buffer[] = []; response.on('data', chunk => chunks.push(Buffer.from(chunk))); response.on('end', () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks) }));
    }); request.on('error', reject); request.end();
  });
  const plain = await get(), compressed = await get('gzip, deflate');
  assert.equal(plain.status, 200); assert.equal(plain.headers['content-encoding'], undefined); assert.match(plain.body.toString(), /Commander Wars/);
  assert.equal(compressed.status, 200); assert.equal(compressed.headers['content-encoding'], 'gzip'); assert.equal(compressed.headers.vary, 'Accept-Encoding');
  assert.equal(gunzipSync(compressed.body).toString(), plain.body.toString()); assert.ok(compressed.body.length < plain.body.length);
});

test('invalid JSON reports an error and excessive messages close the connection', async t => {
  const { open } = await fixture(t), peer = await open();
  peer.socket.send('not json'); assert.match((await peer.wait('error')).message, /JSON|Unexpected/);
  const closed = once(peer.socket, 'close'); for (let i = 0; i < 65; i++) peer.send({ type: 'unknown' });
  const [code] = await closed; assert.equal(code, 1008);
});

test('server acknowledges each player commands and skips queued snapshots without blocking orders or pings', async t => {
  const { server, open } = await fixture(t), host = await open(), guest = await open();
  host.send({ type: 'create', name: 'Host', settings: twoHumans() }); const welcome = await host.wait('welcome');
  guest.send({ type: 'join', name: 'Guest', code: welcome.lobby.code }); await guest.wait('welcome');
  guest.send({ type: 'ready', ready: true }); await host.wait('lobby', value => value.lobby.members.some(member => member.seat === 1 && member.ready));
  host.send({ type: 'start' }); await host.wait('start'); const start = await guest.wait('start');
  const room = server.rooms.rooms.get(welcome.lobby.code)!, socket = room.members.find(member => member.seat === 1)!.socket!;
  Object.defineProperty(socket, 'bufferedAmount', { configurable: true, get: () => 128 * 1024 });
  guest.send({ type: 'ping', sent: 1 }); assert.equal((await guest.wait('pong')).sent, 1); guest.messages.length = 0;
  const hero = start.world.units.find(unit => unit.team === 1 && unit.kind === 'hero')!;
  guest.send({ type: 'action', sequence: 10, action: { type: 'order', ids: [hero.id], order: 'move', point: { x: 80, z: 80 } } });
  const result = await guest.wait('actionResult'); assert.equal(result.sequence, 10); assert.equal(result.accepted, true);
  const seen = await host.wait('snapshot', value => value.world.units.some(unit => unit.id === hero.id && unit.goal.x === 80));
  assert.equal(seen.ack, 0, 'a different player does not acknowledge the guest command');
  guest.send({ type: 'ping', sent: 2 }); assert.equal((await guest.wait('pong')).sent, 2);
  assert.equal(guest.messages.filter(message => message.type === 'snapshot').length, 0, 'do not queue old positions behind a congested connection');
  delete (socket as any).bufferedAmount;
  const caughtUp = await guest.wait('snapshot', value => value.ack === 10);
  assert.equal(caughtUp.world.units.find(unit => unit.id === hero.id)!.goal.x, 80);
  guest.send({ type: 'action', sequence: 11, action: { type: 'pause' } });
  assert.equal((await guest.wait('actionResult')).accepted, false); await guest.wait('error');
  assert.equal((await guest.wait('snapshot', value => value.ack === 11)).ack, 11, 'failed commands also leave the pending queue');
});

test('abandoned matches reserve their state without consuming simulation ticks and resume when a player returns', async t => {
  const { server, open } = await fixture(t), host = await open(), guest = await open();
  host.send({ type: 'create', name: 'Host', settings: twoHumans() }); const welcome = await host.wait('welcome');
  guest.send({ type: 'join', name: 'Guest', code: welcome.lobby.code }); await guest.wait('welcome');
  guest.send({ type: 'ready', ready: true }); await host.wait('lobby', value => value.lobby.members.some(member => member.seat === 1 && member.ready));
  host.send({ type: 'start' }); await host.wait('start'); await guest.wait('start');
  await host.close(); await guest.close();
  const room = server.rooms.rooms.get(welcome.lobby.code)!;
  // Wait for the server to observe the close before taking the paused sample.
  for (let i = 0; i < 20 && room.members.some(member => member.connected); i++) await new Promise(resolve => setTimeout(resolve, 5));
  const time = room.world!.time; await new Promise(resolve => setTimeout(resolve, 130));
  assert.equal(room.world!.time, time);
  const resumed = await open(); resumed.send({ type: 'resume', code: welcome.lobby.code, token: welcome.token }); await resumed.wait('start');
  assert.ok((await resumed.wait('snapshot', value => value.world.time > time)).world.time > time);
});

test('after one full snapshot the server streams small deltas at 20 Hz and resends a full world on resync', async t => {
  const { open } = await fixture(t), host = await open(), guest = await open();
  host.send({ type: 'create', name: 'Host', settings: twoHumans() }); const welcome = await host.wait('welcome');
  guest.send({ type: 'join', name: 'Guest', code: welcome.lobby.code }); await guest.wait('welcome');
  guest.send({ type: 'ready', ready: true }); await host.wait('lobby', value => value.lobby.members.some(member => member.seat === 1 && member.ready));
  const raw: { type: string; bytes: number; at: number }[] = [];
  guest.socket.on('message', data => { const text = data.toString(); raw.push({ type: JSON.parse(text).type, bytes: text.length, at: performance.now() }); });
  host.send({ type: 'start' }); await guest.wait('start');
  const first = (await guest.wait('snapshot')).world.time;
  await guest.wait('snapshot', value => value.world.time >= first + 1);
  const deltas = raw.filter(message => message.type === 'delta'), fulls = raw.filter(message => message.type === 'snapshot');
  assert.equal(fulls.length, 1, 'only the first snapshot is a full world');
  assert.ok(deltas.length >= 15, `about 20 updates per second (${deltas.length} in one second of game time)`);
  assert.ok(Math.max(...deltas.map(message => message.bytes)) < fulls[0].bytes / 3, 'deltas are much smaller than the full world');
  guest.messages.length = 0; raw.length = 0; guest.send({ type: 'resync' });
  await guest.wait('snapshot'); await guest.wait('snapshot');
  assert.ok(raw.some(message => message.type === 'snapshot'), 'resync answers with a full world');
});

test('protocol version: matching clients connect, mismatched and version-less ones are refused before any lobby traffic', async t => {
  const { server, open } = await fixture(t), host = await open();
  host.send({ type: 'create', name: 'Host', settings: twoHumans() }); const welcome = await host.wait('welcome');
  assert.equal(welcome.lobby.members.length, 1);
  for (const [label, extra] of [['older', { version: PROTOCOL_VERSION - 1 }], ['newer', { version: PROTOCOL_VERSION + 1 }], ['non-numeric', { version: 'one' }], ['missing', {}]] as const) {
    const peer = await open();
    for (const entry of [{ type: 'create', name: 'X' }, { type: 'join', name: 'X', code: welcome.lobby.code }, { type: 'resume', code: welcome.lobby.code, token: welcome.token }]) {
      peer.sendRaw({ ...entry, ...extra });
      const error = await peer.wait('error');
      assert.match(error.message, /out of date.*(Reload|update)/i, `${label} ${entry.type}`);
      assert.equal(error.code, 'protocol-version', `${label} ${entry.type}`);
      assert.equal(error.clientVersion, typeof (extra as { version?: unknown }).version === 'number' ? (extra as { version: number }).version : null, `${label} ${entry.type}`);
      assert.equal(error.serverVersion, PROTOCOL_VERSION, `${label} ${entry.type}`);
    }
    assert.equal(peer.messages.filter(message => message.type === 'welcome' || message.type === 'lobby').length, 0);
  }
  assert.equal(server.rooms.rooms.size, 1);
});
