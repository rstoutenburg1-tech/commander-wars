import { createServer, type Server } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { resolve, relative, isAbsolute, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { RoomManager, type RoomOptions } from './rooms';
import { loadAuthoredMaps } from './maps';
import { listeningLine, parseServerArgs, watchParent, watchStdin } from './cli';

export interface GameServerOptions extends RoomOptions {
  /** Directory of authored Map files read once at start (`--maps-dir`, env CW_MAPS_DIR). Its Maps are registered beside the coded ones and removed again when the server closes. */
  mapsDir?: string; mapsLog?: (line: string) => void;
  port?: number; host?: string; distDir?: string; heartbeatMs?: number }
export interface GameServer { http: Server; wss: WebSocketServer; rooms: RoomManager; url: string; port: number; close(): Promise<void> }
const mime: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2' };
const gzipAsync = promisify(gzip);
const compressible = new Set(['.glb', '.json', '.js', '.css', '.html', '.svg']);
function acceptsGzip(header: string | string[] | undefined) {
  const value = Array.isArray(header) ? header.join(',') : header ?? '';
  return value.split(',').some(part => {
    const [encoding, ...parameters] = part.trim().toLowerCase().split(';');
    return encoding === 'gzip' && !parameters.some(parameter => parameter.trim() === 'q=0' || parameter.trim() === 'q=0.0');
  });
}

export async function createGameServer(options: GameServerOptions = {}): Promise<GameServer> {
  const dist = resolve(options.distDir ?? fileURLToPath(new URL('../dist/', import.meta.url)));
  const authoredMaps = options.mapsDir ? loadAuthoredMaps(options.mapsDir, options.mapsLog) : undefined, rooms = new RoomManager(options);
  const compressed = new Map<string, Buffer<ArrayBufferLike>>();
  const http = createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405); response.end('Method not allowed'); return; }
    let pathname: string;
    try { pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname); }
    catch { response.writeHead(400); response.end('Invalid URL'); return; }
    if (pathname === '/health') { response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); response.end(request.method === 'HEAD' ? '' : JSON.stringify({ ok: true, game: 'commander-wars', rooms: rooms.rooms.size })); return; }
    if (pathname.includes('\0') || pathname.includes('\\') || pathname.split('/').some(segment => segment.startsWith('.'))) { response.writeHead(404); response.end('Not found'); return; }
    const requested = resolve(dist, `.${pathname}`), inside = relative(dist, requested);
    if (inside.startsWith('..') || isAbsolute(inside)) { response.writeHead(404); response.end('Not found'); return; }
    try {
      let file = requested;
      try { if (!(await stat(file)).isFile()) file = resolve(dist, 'index.html'); }
      catch { if (extname(pathname)) throw new Error('Not found'); file = resolve(dist, 'index.html'); }
      const extension = extname(file), raw = Buffer.from(await readFile(file));
      const headers: Record<string, string> = { 'Content-Type': mime[extension] ?? 'application/octet-stream', 'Cache-Control': extension === '.html' ? 'no-cache' : 'public, max-age=3600' };
      let bytes: Buffer<ArrayBufferLike> = raw;
      if (compressible.has(extension) && acceptsGzip(request.headers['accept-encoding'])) {
        bytes = compressed.get(file) ?? Buffer.from(await gzipAsync(raw, { level: 6 }));
        compressed.set(file, bytes);
        headers['Content-Encoding'] = 'gzip'; headers['Vary'] = 'Accept-Encoding';
      }
      headers['Content-Length'] = String(bytes.byteLength);
      response.writeHead(200, headers);
      response.end(request.method === 'HEAD' ? undefined : bytes);
    } catch { response.writeHead(404); response.end('Game build not found. Run the production build first.'); }
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024, perMessageDeflate: { threshold: 1024, serverNoContextTakeover: true, clientNoContextTakeover: true, concurrencyLimit: 4, zlibDeflateOptions: { level: 3 } } });
  const alive = new WeakMap<object, boolean>();
  http.on('upgrade', (request, socket, head) => {
    let path = '';
    try { path = new URL(request.url ?? '/', 'http://localhost').pathname; } catch { /* Reject malformed requests below. */ }
    if (path !== '/ws') { socket.write('HTTP/1.1 404 Not Found\r\n\r\n'); socket.destroy(); return; }
    wss.handleUpgrade(request, socket, head, client => { wss.emit('connection', client, request); });
  });
  wss.on('connection', socket => { alive.set(socket, true); socket.on('pong', () => alive.set(socket, true)); rooms.attach(socket); });
  const heartbeat = setInterval(() => { for (const socket of wss.clients) { if (!alive.get(socket)) socket.terminate(); else { alive.set(socket, false); socket.ping(); } } }, options.heartbeatMs ?? 30_000);
  heartbeat.unref();
  try { await new Promise<void>((resolve, reject) => { http.once('error', reject); http.listen(options.port ?? 8787, options.host ?? '0.0.0.0', () => { http.removeListener('error', reject); resolve(); }); }); }
  catch (error) { clearInterval(heartbeat); rooms.close(); wss.close(); authoredMaps?.unregister(); throw error; }
  const address = http.address(); if (!address || typeof address === 'string') throw new Error('Server did not open a TCP port');
  return { http, wss, rooms, port: address.port, url: `http://127.0.0.1:${address.port}`, close: async () => {
    clearInterval(heartbeat); rooms.close(); authoredMaps?.unregister(); for (const socket of wss.clients) socket.terminate();
    await Promise.all([new Promise<void>(resolve => wss.close(() => resolve())), new Promise<void>((resolve, reject) => http.close(error => error ? reject(error) : resolve()))]);
  } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const cli = parseServerArgs(process.argv.slice(2), process.env);
  const game = await createGameServer({ port: cli.port, host: cli.host, obstaclesDir: cli.obstaclesDir, mapsDir: cli.mapsDir });
  console.log(`Commander Wars multiplayer server: ${game.url} (LAN access on port ${game.port})`);
  if (cli.reportPort) console.log(listeningLine(game.port));
  let stopping = false;
  const shutdown = () => { if (stopping) return; stopping = true; void game.close().then(() => process.exit(0), () => process.exit(1)); };
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, shutdown);
  if (cli.exitOnStdinClose) watchStdin(shutdown);
  if (cli.parentPid !== undefined) watchParent(cli.parentPid, shutdown);
}
