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
| `--exit-on-stdin-close` | Shut down cleanly when stdin reaches end-of-file (the parent closed the pipe or died). |

Typical solo use: `node server.mjs --local --port 0 --parent-pid <client pid> --exit-on-stdin-close`.

Test: `tests/server-bundle.test.ts` builds the bundle, starts it on port 0, plays the lobby handshake (stale client refused, create, start) and checks both exit options.
