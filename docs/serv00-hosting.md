# Serv00 hosting

Target address: **https://commanderwars.serv00.net** (the address is the Serv00 account login + `.serv00.net`; if `commanderwars` is taken, pick another login and use that name everywhere below).

Serv00's free plan gives 512 MB RAM, 15 processes, unlimited transfer and a free `LOGIN.serv00.net` subdomain. Node.js apps run under Phusion Passenger.

```
 Browser ──HTTPS──▶ Serv00 web server ──▶ Phusion Passenger ──socket──▶ node app.js
 (every player)      commanderwars.serv00.net        (1 process)            │
                                                                            ├─ GET /        → dist/ (game)
                                                                            ├─ GET /health  → status JSON
                                                                            └─ WS  /ws      → lobbies + matches (in memory)
```

## Memory budget (measured November 9, 2026)

| Configuration | Idle | 1 match | 8 live matches |
|---|---|---|---|
| Old `npm start` via `tsx` (4 processes) | ~224 MB | ~240 MB | ~280 MB |
| Bundled server, plain `node` (1 process) | 51–66 MB | ~75–105 MB | ~130–136 MB |

`pnpm build` now also bundles the server into `dist-server/server.mjs`, which runs with plain `node` and needs no `node_modules`. Nothing is built on Serv00: GitHub Actions (or your PC) builds, and only `app.js`, `dist-server/` and `dist/` (under 1 MB) are uploaded. Building on Serv00 is not recommended: `tsc`/`vite build` peak around 300 MB on their own.

## One-time setup

1. **Create the account.** Register at [serv00.com](https://serv00.com) with the login `commanderwars`. The welcome email lists your SSH server (`sN.serv00.com`) and password.

2. **Turn the website into a Node.js site.** In the DevilWEB panel go to **WWW websites**, delete the default PHP site `commanderwars.serv00.net`, then add it again with type **Node.js**, binary **`/usr/local/bin/node24`** and environment **production**. Over SSH the equivalent is below; run `devil www` first to confirm the argument order on your server.
   ```sh
   devil www del commanderwars.serv00.net
   devil www add commanderwars.serv00.net nodejs /usr/local/bin/node24 production
   ```

3. **Exactly one process, HTTPS only.** Lobbies live in one process's memory; a second process would make lobby codes fail at random.
   ```sh
   devil www options commanderwars.serv00.net processes 1
   devil www options commanderwars.serv00.net sslonly on
   ```
   If `https://` does not load, add a Let's Encrypt certificate for the site in the panel's **SSL** tab. Leave the `pow` and `waf` options off: bot challenges can block the game's WebSocket.

4. **Deploy key.** On your PC (PowerShell or Git Bash):
   ```sh
   ssh-keygen -t ed25519 -f commander-wars-deploy -N "" -C "commander-wars deploy"
   ```
   Then on Serv00 (`ssh commanderwars@sN.serv00.com`):
   ```sh
   mkdir -p ~/.ssh && chmod 700 ~/.ssh
   echo 'PASTE THE CONTENTS OF commander-wars-deploy.pub HERE' >> ~/.ssh/authorized_keys
   chmod 600 ~/.ssh/authorized_keys
   ```

5. **GitHub settings** (repository → Settings → Secrets and variables → Actions):
   - Variables: `SERV00_HOST` = `sN.serv00.com`, `SERV00_USER` = `commanderwars`, `SERV00_DOMAIN` = `commanderwars.serv00.net`
   - Secret: `SERV00_SSH_KEY` = the full contents of the private file `commander-wars-deploy`
   - Delete the local private key file afterwards if you do not want to deploy from your PC.

## Deploying

Deploying restarts the server and ends any lobbies or matches in progress. Deploy between play sessions.

**From GitHub:** Actions → **Deploy to Serv00** → Run workflow → choose the branch → type `deploy`. It installs locked dependencies, runs all tests, builds, starts the release without `node_modules` as a smoke test, uploads, swaps the files in, runs `devil www restart` and checks `/health`. GitHub only lists a manually triggered workflow once its file is on `main`.

**From your PC** (Git Bash, before the workflow is on `main`):
```sh
pnpm install --frozen-lockfile && pnpm test && pnpm build && pnpm package:serv00
SERV00_HOST=sN.serv00.com SERV00_USER=commanderwars SERV00_DOMAIN=commanderwars.serv00.net \
SERV00_SSH_OPTS="-i commander-wars-deploy" bash scripts/deploy-serv00.sh
```

Server errors are in `~/domains/commanderwars.serv00.net/logs/error.log` on Serv00. Do not delete the `logs` folder.

## Verification

1. `https://commanderwars.serv00.net/health` returns `{"ok":true,"game":"commander-wars",...}` and the home page loads over HTTPS.
2. Two independent browser sessions (or a friend on another network): create a lobby, join by code, ready up and start a mixed human/AI match. Orders synchronize; a page reload resumes the seat.
3. `/src/game/world.ts`, `/server/index.ts`, `/.git/config`, `/app.js` and `/dist-server/server.mjs` all return 404.

These checks passed against a local simulation of Passenger (listen redirected to a Unix socket, app started via `app.js` from a folder with no `node_modules`). They still need to be repeated on the real Serv00 server, especially WebSockets through Serv00's front-end proxy.

## Keeping it alive

- **Log in at least every 90 days.** Serv00's terms remove accounts not logged into via DevilWEB or SSH for 90 days, with no data recovery. Deploys use SSH, but log into the panel periodically anyway.
- After 24 hours without requests the app stops and starts again on the next visit (a few seconds). Changing site settings in the panel also restarts it and ends live matches.
- One process supports the current prototype, not unlimited concurrent matches. Each live match adds roughly 5–15 MB and ~2.3 Mbit/s of snapshots per connected player.
