# Public hosting

Live game: [commander-wars-online-umd4.onrender.com](https://commander-wars-online-umd4.onrender.com) (Ohio). The original Oregon service, [commander-wars-online.onrender.com](https://commander-wars-online.onrender.com), stays up until every player has switched.

Published October 5, 2026 on the approved address and Free instance type. The website and authoritative match server are hosted together; the home PC and Cloudflare tunnel are not involved.

Service dashboard: [commander-wars-online](https://dashboard.render.com/web/srv-db1tbpbncjis73c9b680). Initial deployed game commit: `1063ef5`.

## Ohio service and delta snapshots — December 2026 (not yet deployed)

Tracked in issue #2. Players are spread across the US, so the game moves to a new Free service in **Ohio** (`render.yaml`: `commander-wars-ohio`). Render cannot change an existing service's region, so the Ohio service has its own URL; keep the Oregon service running until every player uses the new link, then suspend it.

Changes measured locally on a 4-AI match:

- **Snapshots:** the server sends one full world, then only the changes, 20 times a second instead of the full world 10 times a second. Positions are rounded to 0.001 on the wire; effects are sent once and aged by the client. Average snapshot 3.3 KB instead of 49 KB; about 0.54 Mbit/s per player instead of 4 Mbit/s. A congested connection skips updates and then receives a full world; a client that cannot apply an update asks for one (`resync`).
- **Server CPU:** the enemy search tests range before gate geometry, giving byte-identical match results at about half the simulation cost. Simulation plus encoding now takes about 3.3 ms per tick where the old simulation alone took 6.2 ms on the same machine.
- **Own-unit prediction:** the browser runs a private copy of the deterministic simulation one round trip ahead, with unconfirmed orders applied, and draws your own units from it. Units start moving on the next frame after a click; server corrections fade out over about 0.1 s. Other players' units still play back from server snapshots, now 75 ms behind instead of 100 ms. Combat, costs and ability outcomes remain authoritative.

Created December 2026 at [commander-wars-online-umd4.onrender.com](https://commander-wars-online-umd4.onrender.com). `/health` responds. Initially it served the previous build (client asset `index-CIyebnS1.js`, full snapshots only), so deploy the phase 1 commit to it after merging.

## Multiplayer responsiveness update — October 18, 2026

Published game commit `70b8ed5` on the existing Free service. [Deployment](https://dashboard.render.com/web/srv-db1tbpbncjis73c9b680/deploys/dep-dbak93c9v7es738rma80). Render passed all 150 tests and the production build. The public entry page was verified to serve the exact final client asset `/assets/index-CIyebnS1.js`.

Changes: immediate local control feedback with per-player acknowledgements and replay of unconfirmed controls; smooth position/turn/effect playback between snapshots; correct recovery after background-tab pauses; attack-move fallback for enemies that die in transit; detection and replacement of stalled connections without waiting for TCP close; one serialization per room; skipping obsolete snapshots for congested sockets; and suspension of matches when everyone is offline. Combat, resources and ability outcomes remain authoritative.

Two independent browser sessions passed both the existing multiplayer flow and a deliberately delayed network flow on the public server. The latter added at least 320 ms round-trip delay, variable jitter and missing snapshots. It verified immediate order goals/markers before confirmation, no goal reversions, exactly-once rapid roster changes, synchronized commands, reload/resume and commands after resume. One public run measured roughly 467 ms round-trip latency and 202 distinct displayed positions from 20 authoritative positions. No browser exceptions occurred. This validates the tested flows, not large late-game four-human server capacity.

Players should refresh their pages and create a fresh lobby after deployment so every client loads the updated code. No paid hosting upgrade or domain change was made.

## Deployment

Use one Render Node web service for both the browser build and the authoritative multiplayer server. The root `render.yaml` selects a single **Free** instance in Ohio (the original service is in Oregon), using the locally verified Node version and locked dependency versions. Do not upgrade to a paid instance or purchase a domain without further approval. Free hosting sleeps after 15 minutes without inbound traffic and can take about a minute to wake up. Keep this deployment within the free workspace's bandwidth and build allowances; do not enable paid overages.

The service uses the public repository URL `https://github.com/rstoutenburg1-tech/commander-wars`, branch `main`, without granting additional GitHub integration permissions. Changing repository visibility would require updating its Render source connection. Render supplies HTTPS and forwards `/ws` to the same Node process. The server binds to Render's `PORT` on all interfaces, so no client server-address entry or separate frontend host is needed. Do not create multiple instances: lobby codes and match state currently exist in one process's memory.

Auto-deploys are disabled because restarting or deploying the server ends active lobbies and matches. Deploy a tested commit manually between play sessions. No database, purchased domain, tunnel or running home PC is required.

To update: push the tested game commit to `main`, then use **Manual Deploy → Deploy latest commit** in the service dashboard between play sessions. The cloud build installs locked dependencies, runs the tests and builds the client before starting the server. Changes to `render.yaml` alone do not change this manually created service; keep its dashboard settings in sync when changing deployment commands or runtime settings.

## Players and source access

Players open the approved URL, host a lobby and share its lobby code or invite link. Every friend must open this same public website; a local or old tunnel link points to a different server. Friends need no GitHub account, repository access, download or installation.

The game website serves only `dist/`, its health endpoint and the WebSocket connection. It does not serve server source or repository files. The existing GitHub repository is public, so its source remains accessible there unless its visibility is separately changed. Browser JavaScript and visual assets must be delivered to players and are inspectable, as with any browser game. The Vite production build does not emit source maps.

## Verification after publication

Passed on the public HTTPS service: all 140 tests and the production build in Render; public `/health`; homepage rendering; two independent browser sessions joining one lobby with two humans plus Hard/Easy AI in 2v2; guest seat controls; synchronized upgrades, skills, hotkey casts and movement; dropped-connection and full-page-reload resume; responsive setup; no browser exceptions. The website returns 404 for `/src/game/world.ts`, `/server/index.ts`, `/.git/config` and the client source-map path. These browser sessions reached the real remote server from this PC; a human friend joining from a different network remains a useful final playtest.

1. Confirm public `/health` responds and the homepage loads over HTTPS.
2. Open the public URL in two independent browser sessions. Create a lobby, join by code, ready both human seats and start a mixed human/AI match.
3. Verify each player controls their own section, orders synchronize, and reconnect restores a dropped seat.
4. Confirm `/src/game/world.ts`, `/server/index.ts`, `/.git/config` and source maps are not served.
5. Confirm the public service works without the home tunnel or local server being involved; have a friend join from another network for the real internet check.

The single instance supports the current prototype design, not unlimited concurrent matches. Monitor CPU, memory and outbound bandwidth before expanding playtesting.

References: [Render web services](https://render.com/docs/web-services), [Free instance limitations](https://render.com/docs/free), [Starter compute comparison](https://render.com/articles/render-vs-railway), [Blueprint configuration](https://render.com/docs/blueprint-spec).
