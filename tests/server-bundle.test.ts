import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { WebSocket } from 'ws';
import { PROTOCOL_VERSION, type ServerMessage } from '../src/network/protocol.ts';
import { parseServerArgs, listeningLine } from '../server/cli.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundle = path.join(root, 'dist', 'server', 'server.mjs');

function startBundle(args: string[]) {
  const child = spawn(process.execPath, [bundle, ...args], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const lines: string[] = [];
  const port = new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No listening line; output: ${lines.join(' | ')}`)), 15_000);
    createInterface({ input: child.stdout! }).on('line', line => {
      lines.push(line);
      const match = /^CW_SERVER_LISTENING port=(\d+)$/.exec(line);
      if (match) { clearTimeout(timer); resolve(Number(match[1])); }
    });
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`Bundle exited early (${code}); output: ${lines.join(' | ')}`)); });
  });
  return { child, port };
}
async function exited(child: ChildProcess, ms: number) {
  if (child.exitCode !== null) return;
  await Promise.race([once(child, 'exit'), new Promise((_, reject) => setTimeout(() => reject(new Error('bundle did not exit in time')), ms))]);
}
function messages(socket: WebSocket) {
  const received: ServerMessage[] = [];
  socket.on('message', data => received.push(JSON.parse(data.toString()) as ServerMessage));
  const wait = async (type: string) => {
    for (let i = 0; i < 400; i++) { const index = received.findIndex(m => m.type === type); if (index >= 0) return received.splice(index, 1)[0]; await new Promise(r => setTimeout(r, 25)); }
    throw new Error(`Timed out waiting for ${type}`);
  };
  return { received, wait };
}

test('server option parsing keeps hosted defaults and adds the local options', () => {
  assert.deepEqual(parseServerArgs([], {}), { port: 8787, host: '0.0.0.0', reportPort: false, exitOnStdinClose: false });
  assert.deepEqual(parseServerArgs([], { PORT: '9000', HOST: '1.2.3.4' }), { port: 9000, host: '1.2.3.4', reportPort: false, exitOnStdinClose: false });
  assert.deepEqual(parseServerArgs(['--local', '--port', '0', '--parent-pid', '42', '--exit-on-stdin-close'], {}), { port: 0, host: '127.0.0.1', reportPort: true, exitOnStdinClose: true, parentPid: 42 });
  assert.throws(() => parseServerArgs(['--port', '70000']), /PORT/);
  assert.throws(() => parseServerArgs(['--parent-pid', 'x']), /parent-pid/);
  assert.throws(() => parseServerArgs(['--nope']), /Unknown option/);
  assert.equal(listeningLine(51299), 'CW_SERVER_LISTENING port=51299');
});

test('bundle starts on port 0 bound to localhost, plays the lobby handshake, and stops when stdin closes', async t => {
  execFileSync(process.execPath, [path.join(root, 'scripts', 'bundle-server.mjs')], { cwd: root, stdio: 'pipe' });
  const { child, port: portPromise } = startBundle(['--local', '--port', '0', '--exit-on-stdin-close']);
  t.after(() => { if (child.exitCode === null) child.kill(); });
  const port = await portPromise;
  assert.ok(port > 0 && port !== 8787);

  const health = await fetch(`http://127.0.0.1:${port}/health`);
  assert.equal((await health.json() as { ok: boolean }).ok, true);

  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await once(socket, 'open');
  const peer = messages(socket);
  socket.send(JSON.stringify({ version: PROTOCOL_VERSION - 1, type: 'create', name: 'Old' }));
  const refused = await peer.wait('error') as Extract<ServerMessage, { type: 'error' }> & { code?: string };
  assert.equal(refused.code, 'protocol-version');
  socket.send(JSON.stringify({ version: PROTOCOL_VERSION, type: 'create', name: 'Local' }));
  const welcome = await peer.wait('welcome') as Extract<ServerMessage, { type: 'welcome' }>;
  assert.equal(welcome.seat, 0);
  assert.equal(welcome.lobby.settings.map, 'default');
  socket.send(JSON.stringify({ type: 'start' }));
  const started = await peer.wait('start') as Extract<ServerMessage, { type: 'start' }>;
  assert.ok(started.world.units.length > 0);
  socket.close();

  child.stdin!.end();
  await exited(child, 10_000);
  assert.equal(child.exitCode, 0);
});

test('bundle exits when the parent process it watches is gone', async t => {
  execFileSync(process.execPath, [path.join(root, 'scripts', 'bundle-server.mjs')], { cwd: root, stdio: 'pipe' });
  const parent = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 2500)'], { stdio: 'ignore', windowsHide: true });
  t.after(() => { if (parent.exitCode === null) parent.kill(); });
  const { child, port } = startBundle(['--local', '--port', '0', '--parent-pid', String(parent.pid)]);
  t.after(() => { if (child.exitCode === null) child.kill(); });
  await port;
  assert.equal(child.exitCode, null);
  await exited(parent, 10_000);
  await exited(child, 10_000);
  assert.equal(child.exitCode, 0);
});
