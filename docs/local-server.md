# Bundled local rules server

The installed PC client (Unreal, repo `commander-wars-unreal`) plays solo by starting this repo's rules server on the player's machine, so the TypeScript rules stay the only rulebook (ADR 0003, issue #97). The client needs no Node or pnpm install: it ships `node.exe` plus one bundled file.

## Build the bundle

```
pnpm server:bundle
```

Writes `dist/server/server.mjs` (about 380 KB, ESM, with `ws` and the whole rules code inlined) and a small `README.txt`. The script (`scripts/bundle-server.mjs`) uses the esbuild that Vite already installs; there is no new dependency. The file runs under any Node 22 or newer: `node dist/server/server.mjs ...`. Nothing else must ship beside it (it serves no client files; `/health` and `/ws` only matter for solo play).

## Options

With no options the server behaves as the hosted one (`PORT`, default 8787; `HOST`, default 0.0.0.0). Options (`server/cli.ts`):

| Option | Effect |
|---|---|
| `--local` | Same as `--host 127.0.0.1 --report-port`. |
| `--host <addr>`, `--port <n>` | Override `HOST` / `PORT`. Port `0` picks a free port. |
| `--report-port` | After the port is open, print one line `CW_SERVER_LISTENING port=NNNN` on stdout. |
| `--parent-pid <pid>` | Poll once a second; shut down cleanly when that process no longer exists. |
| `--obstacles-dir <dir>` | Directory of `<map>.obstacles.json` files (the level's solid objects). Also the env `CW_OBSTACLES_DIR`; the option wins; either wins over the repo's `maps/`. Read at match creation; a missing file is no obstacles, a refused one is logged and ignored. Obstacles with `territory` and `minTier` turn solid as that Territory's owner reaches the Keep Tier (units inside are moved out; one walk-grid rebuild per change, about 0.5 s with 5,000 obstacles). See ADR 0006. |
| `--maps-dir <dir>` | Directory of authored Map files `<name>.map.json` (what Publish Map writes, format version 2, ADR 0012). Also the env `CW_MAPS_DIR`; the option wins. Read once at start; each file goes through the same import as `pnpm map:import`, and the accepted Maps are registered beside the coded ones. Logs `Map <name> loaded from <file> (<n> warnings)` (then `  - WARNING: ...` lines) for an accepted Map and `Map file <file> refused; skipped:` then `  - REFUSED: ...` lines for a refused one; a refused file does not stop the server. A lobby naming a Map the server lacks is refused with `Unknown match Map '<name>': this server does not have it`. The Map's obstacles still come from `--obstacles-dir`. |
| `--exit-on-stdin-close` | Shut down cleanly when stdin reaches end-of-file (the parent closed the pipe or died). |

Typical solo use: `node server.mjs --local --port 0 --parent-pid <client pid> --exit-on-stdin-close`.

Test: `tests/server-bundle.test.ts` builds the bundle, starts it on port 0, plays the lobby handshake (stale client refused, create, start) and checks both exit options.

## How the match loop keeps time (#211)

The loop (`server/rooms.ts`, pure part `server/match-clock.ts`) runs the steps the wall clock owes. Each firing of the timer reads a monotonic clock (`performance.now`) and adds `Game Speed * elapsed / step length` (0.05 s) to a credit; it runs one fixed `step` per whole credit, so the simulation, the step length and the replay baseline are unchanged. The timer only decides when the clock is looked at.

- Why: on Windows the bundled Node (v26) fires a 50 ms `setInterval` every 63.7 ms (timer resolution about 15.6 ms), so a loop that ran one step per firing played at 0.79 of real time. Measured fires per second: `setInterval(5)` 62.8 (every 16 ms), `10` 62.5 (16 ms), `16` 41.3 (31 ms), `25` 31.3 (32 ms), `50` 15.8 (64 ms). The loop uses a 10 ms interval (`TICK_FIRING_MS`), which fires every 16 ms on Windows: at Game Speed 1 and 2 a firing runs at most one step, and snapshots are 48 or 64 ms apart (under 1.5 steps).
- A firing that ran no step sends no snapshot (an urgent one, such as after an order or a resync, still goes out). Game Speed 0 runs no step. While everyone is offline no step runs and no debt builds, so a match does not fast-forward when a player returns.
- A firing runs at most `MAX_STEPS_PER_FIRING` (4) steps. When steps cost more than real time allows, the rest of the debt is dropped and counted, and the match slows down instead of freezing.
- Real-time check on this PC: `CW_REAL_TIME=1 pnpm exec tsx --test tests/server-loop.test.ts` (12 s; match time over wall time was 0.995).

Every 30 s of a running match the server prints one line on stdout, for example `CW_SERVER_TICK room=ABCD steps=600 mean_ms=0.420 max_ms=3.100 dropped=0 match_s=30.00 wall_s=30.00 units=120`: room code; steps run in this window; mean and max time of one step (ms); steps dropped by the cap in this window; match time and wall time since the match began (seconds); Unit count. Steps whose mean nears 50 ms mean the server cannot keep up; `dropped` above 0 means it did not.
