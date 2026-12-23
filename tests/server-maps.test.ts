import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { WebSocket } from 'ws';
import { createGameServer } from '../server/index.ts';
import { loadAuthoredMaps } from '../server/maps.ts';
import { parseServerArgs } from '../server/cli.ts';
import { bodyOverlapsBlockedGround, bodyRadius, connectedOnMap, createWorld, defaultSettings, step } from '../src/game/core';
import { MAPS } from '../src/game/maps';
import { isStructureUnit } from '../src/game/units';
import { PROTOCOL_VERSION, type ServerMessage } from '../src/network/protocol.ts';

// #164: the server registers authored Maps (ADR 0012) from a directory at start, so a lobby can name one.
const HALF = 312.5, CELL = 2.5, STRIDE = Math.ceil(HALF * 2 / CELL) + 1;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** A flat authored Map: the default Map's bases, Sites, Gates, boss and merchant on level ground with no water and no lanes. */
function authoredFile(name: string) {
  const source = JSON.parse(JSON.stringify(MAPS.default));
  return {
    formatVersion: 2, source: 'authored', name,
    map: {
      size: { half: HALF }, boss: source.boss, merchant: source.merchant,
      gates: source.gates.map((gate: object) => ({ ...gate, lineWidth: 60 })), territories: source.territories,
      terrain: { cell: CELL, heights: new Array<number>(STRIDE * STRIDE).fill(0), waterSurface: new Array<number | null>(STRIDE * STRIDE).fill(null), fords: [], bridges: [] },
    },
  };
}
function mapsDirectory(files: Record<string, unknown>) {
  const directory = mkdtempSync(path.join(tmpdir(), 'cw-maps-'));
  for (const [file, content] of Object.entries(files)) writeFileSync(path.join(directory, file), typeof content === 'string' ? content : JSON.stringify(content));
  return directory;
}

function lobbyClient(url: string) {
  const socket = new WebSocket(url), received: ServerMessage[] = [];
  socket.on('message', data => received.push(JSON.parse(data.toString()) as ServerMessage));
  const wait = async <T extends ServerMessage['type']>(type: T) => {
    for (let i = 0; i < 400; i++) { const at = received.findIndex(message => message.type === type); if (at >= 0) return received.splice(at, 1)[0] as Extract<ServerMessage, { type: T }>; await new Promise(resolve => setTimeout(resolve, 25)); }
    throw new Error(`Timed out waiting for ${type}`);
  };
  return { socket, wait, ready: once(socket, 'open') };
}

test('--maps-dir and CW_MAPS_DIR are server options, the option wins', () => {
  assert.equal(parseServerArgs([], {}).mapsDir, undefined);
  assert.equal(parseServerArgs([], { CW_MAPS_DIR: '/env' }).mapsDir, '/env');
  assert.equal(parseServerArgs(['--maps-dir', '/flag'], { CW_MAPS_DIR: '/env' }).mapsDir, '/flag');
  assert.throws(() => parseServerArgs(['--maps-dir'], {}), /needs a value/);
});

test('loadAuthoredMaps registers accepted Maps, reports refused ones and skips files that are not Maps', () => {
  const bad = authoredFile('flat-bad') as ReturnType<typeof authoredFile> & { formatVersion: number };
  bad.formatVersion = 1;
  const taken = authoredFile('default');
  const directory = mapsDirectory({ 'flat-ok.map.json': authoredFile('flat-ok'), 'flat-bad.map.json': bad, 'default.map.json': taken, 'broken.map.json': '{ nope', 'flat-ok.obstacles.json': '{}', 'notes.txt': 'x' });
  const lines: string[] = [];
  const loaded = loadAuthoredMaps(directory, line => lines.push(line));
  try {
    assert.deepEqual(loaded.accepted, ['flat-ok']);
    assert.ok(Object.hasOwn(MAPS, 'flat-ok') && MAPS['flat-ok'].source === 'authored');
    assert.deepEqual(loaded.refused.map(entry => entry.file).sort(), ['broken.map.json', 'default.map.json', 'flat-bad.map.json']);
    assert.ok(lines.includes('Map flat-ok loaded from flat-ok.map.json (0 warnings)'), lines.join('\n'));
    assert.ok(lines.includes('Map file flat-bad.map.json refused; skipped:'));
    assert.ok(lines.some(line => /^  - REFUSED: .*format version 1 is not known/.test(line)), lines.join('\n'));
    assert.ok(lines.some(line => /^  - REFUSED: .*taken/.test(line)));
  } finally { loaded.unregister(); rmSync(directory, { recursive: true, force: true }); }
  assert.ok(!Object.hasOwn(MAPS, 'flat-ok'));
  assert.deepEqual(loadAuthoredMaps(path.join(directory, 'missing'), line => lines.push(line)).accepted, []);
  assert.ok(lines.some(line => /Maps directory .* cannot be read/.test(line)));
});

test('a server started with a Maps directory accepts a lobby that names an authored Map; one without it refuses with a reason', async t => {
  const directory = mapsDirectory({ 'lobby-flat.map.json': authoredFile('lobby-flat') });
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const lines: string[] = [];
  const withMap = await createGameServer({ port: 0, host: '127.0.0.1', mapsDir: directory, mapsLog: line => lines.push(line) });
  assert.ok(lines.includes('Map lobby-flat loaded from lobby-flat.map.json (0 warnings)'));
  const settings = { ...defaultSettings(), map: 'lobby-flat' };
  const client = lobbyClient(`ws://127.0.0.1:${withMap.port}/ws`);
  await client.ready;
  client.socket.send(JSON.stringify({ version: PROTOCOL_VERSION, type: 'create', name: 'Host', settings }));
  const welcome = await client.wait('welcome');
  assert.equal(welcome.lobby.settings.map, 'lobby-flat');
  client.socket.send(JSON.stringify({ type: 'start' }));
  assert.ok((await client.wait('start')).world.units.length > 0, 'the match starts on the authored Map');
  client.socket.close();
  await withMap.close();
  assert.ok(!Object.hasOwn(MAPS, 'lobby-flat'), 'closing the server removes its Maps');

  const without = await createGameServer({ port: 0, host: '127.0.0.1' });
  try {
    const other = lobbyClient(`ws://127.0.0.1:${without.port}/ws`);
    await other.ready;
    other.socket.send(JSON.stringify({ version: PROTOCOL_VERSION, type: 'create', name: 'Host', settings }));
    const refusal = await other.wait('error');
    assert.match(refusal.message, /Unknown match Map 'lobby-flat': this server does not have it/);
    other.socket.close();
  } finally { await without.close(); }
});

test('an all-AI match on an authored fixture Map loaded from a directory keeps units on walkable ground and every base reaches every other', () => {
  const directory = mapsDirectory({ 'solid-flat.map.json': authoredFile('solid-flat') });
  const loaded = loadAuthoredMaps(directory, () => {});
  try {
    assert.deepEqual(loaded.accepted, ['solid-flat']);
    const settings = defaultSettings();
    settings.map = 'solid-flat';
    settings.slots.forEach(slot => { slot.controller = 'ai'; });
    const world = createWorld(settings);
    const bases = world.map.territories.map(territory => territory.base);
    for (const a of bases) for (const b of bases) assert.ok(connectedOnMap(a, b, world.map), 'bases reach each other');
    let bad = 0, samples = 0;
    for (let tick = 0; tick < 20 * 90 && world.winner === null; tick++) {
      step(world, 0.05);
      if (tick % 4) continue;
      for (const unit of world.units) {
        if (unit.hp <= 0 || isStructureUnit(unit.kind) || unit.kind === 'boss' || unit.garrison !== undefined) continue;
        samples++;
        if (bodyOverlapsBlockedGround(world, unit, bodyRadius(world, unit))) bad++;
      }
    }
    assert.ok(samples > 100);
    assert.equal(bad, 0, `${bad} of ${samples} samples on blocked ground`);
  } finally { loaded.unregister(); rmSync(directory, { recursive: true, force: true }); }
});

test('the server bundle takes --maps-dir: it logs the Map it loaded and a lobby can name it', async t => {
  execFileSync(process.execPath, [path.join(root, 'scripts', 'bundle-server.mjs')], { cwd: root, stdio: 'pipe' });
  const directory = mapsDirectory({ 'bundle-flat.map.json': authoredFile('bundle-flat') });
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const child = spawn(process.execPath, [path.join(root, 'dist', 'server', 'server.mjs'), '--local', '--port', '0', '--maps-dir', directory], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  t.after(() => { if (child.exitCode === null) child.kill(); });
  const lines: string[] = [];
  const port = await new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No listening line; output: ${lines.join(' | ')}`)), 15_000);
    createInterface({ input: child.stdout! }).on('line', line => { lines.push(line); const match = /^CW_SERVER_LISTENING port=(\d+)$/.exec(line); if (match) { clearTimeout(timer); resolve(Number(match[1])); } });
  });
  assert.ok(lines.includes('Map bundle-flat loaded from bundle-flat.map.json (0 warnings)'), lines.join(' | '));
  const client = lobbyClient(`ws://127.0.0.1:${port}/ws`);
  await client.ready;
  client.socket.send(JSON.stringify({ version: PROTOCOL_VERSION, type: 'create', name: 'Local', settings: { ...defaultSettings(), map: 'bundle-flat' } }));
  assert.equal((await client.wait('welcome')).lobby.settings.map, 'bundle-flat');
  client.socket.close();
  child.kill();
});
