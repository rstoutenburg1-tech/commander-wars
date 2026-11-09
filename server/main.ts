// Process entry point. Kept separate from index.ts so tests can import the
// server without starting it, and so the production bundle always starts:
// under Phusion Passenger (Serv00), process.argv[1] is Passenger's loader,
// not this file, so a "main module" check would never fire there.
import { createGameServer } from './index';

const port = Number(process.env.PORT ?? 8787);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT must be between 0 and 65535');
const game = await createGameServer({ port, host: process.env.HOST ?? '0.0.0.0' });
console.log(game.port ? `Commander Wars multiplayer server: ${game.url} (LAN access on port ${game.port})` : `Commander Wars multiplayer server listening on ${game.url}`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void game.close().then(() => process.exit(0)); });
