# Protocol transcripts and wire reference

This document is for a reader who has never seen the Commander Wars TypeScript code, typically someone writing the Unreal Engine C++ client. It describes the WebSocket protocol exactly as the TypeScript server and its reference client implement it (protocol version **1**), and the shared transcript files that both repositories test against.

The sources of truth are `src/network/protocol.ts` (messages), `src/network/delta.ts` (snapshot and patch encoding), `server/rooms.ts` (server behaviour) and `src/network/client.ts` (reference client). Where this document and that code disagree, the code wins and this document has a bug.

The client is view-only: it never decides a rule. It sends player actions and renders the state the server sends (ADR 0003).

## Files

Everything lives in `tests/fixtures/protocol/` of the rules repo (`commander-wars`).

| File | Content |
|---|---|
| `index.json` | Protocol version, Map reference, list of scenarios. Start here. |
| `hud.json` | Transcript: the server-built HUD (selection context, command cards, card commands). See "The HUD". |
| `lobby.json` | Transcript: lobby exchange (create, join, configure, team, ready, start, refusals). |
| `match.json` | Transcript: a scripted match on the real-scale default Map. |
| `match.expected.json` | Checkpoints: the battlefield state a correct client holds after chosen messages of `match.json`. |

Regenerate with `pnpm protocol:transcripts` (see the last section). Never edit the files by hand.

### index.json

```
{ format: 1, protocolVersion: 1,
  map: { name: "default", exportFile: "default.map.json", exportCommand: "pnpm map:export default", exportSha256: "<hex>" },
  scenarios: [ { name, transcript: "<file>", expected?: "<file>", messages: <count>, checkpoints?: <count> } ] }
```

`exportSha256` is the SHA-256 of the exact bytes `pnpm map:export default` writes (`dist/maps/default.map.json`). Compare it with your copy of the Map export to know that the transcripts and your Map belong together.

### Transcript file (lobby.json, match.json)

```
{ format: 1, protocolVersion: 1, scenario: "match", map: "default", description: "...",
  connections: ["host", ...],
  messages: [ { dir: "c2s" | "s2c", conn: "<connection label>", t: <number>, message: <JSON message> }, ... ] }
```

- `messages` is in the exact order the events happened on the server. The array index is the message index used by checkpoints (0-based).
- `dir`: `c2s` is a message the client sent, `s2c` a message the server sent.
- `conn`: the connection the message belongs to. Each connection is one WebSocket and has its own decoder state. `lobby.json` has `stale`, `host`, `guest`; `match.json` has only `host`.
- `t`: simulation time in seconds (`world.time`) when the message was recorded; `0` before a match exists. It is informational. Decoding never uses it.
- `message`: the exact JSON object that was on the wire (parsed). Number formatting is whatever JSON produces; compare numbers as doubles.
- The files are laid out one message per line so diffs are readable. They are ordinary JSON.

To test your decoder: for each connection, feed its `s2c` messages in order to your protocol layer; do not feed `c2s` messages (use them to understand context, and to test your encoder: your encoder should produce JSON equal to each `c2s` message, ignoring key order).

### Checkpoint file (match.expected.json)

```
{ format: 1, protocolVersion: 1, scenario: "match", transcript: "match.json",
  checkpoints: [ { after, label, conn, seq, time, winner, paused, phase, units, structures, players, effects }, ... ] }
```

A checkpoint is the state a correct client holds **after applying message index `after`** (and every earlier `s2c` message of connection `conn`). It is produced by the real TypeScript `SnapshotDecoder`, so no TypeScript oracle is needed to verify a C++ decoder: apply messages up to `after`, then compare.

| Field | Meaning |
|---|---|
| `after` | Message index in `match.json` (apply messages `0..after`). |
| `label` | Human description of what the moment shows. |
| `conn` | Connection whose messages are applied (`host`). |
| `seq` | Sequence number of the last full snapshot or delta applied (`null` right after `start`, before the first snapshot). |
| `time` | `world.time` (seconds). Exact double as on the wire. |
| `winner` | Winning team index (alliance, see `world.winner`) or `null`. |
| `paused` | `world.paused`. |
| `phase` | `phase` of the last `lobby` message received (`"lobby"`, `"playing"`, `"finished"`), or `null` if none yet. The world itself has no phase field: match start is the `start` message and the end is `winner !== null`. |
| `units[]` | `{ id, kind, team, x, z, hp, maxHp, alive, facing }` for every unit in `world.units`, in array order. `alive` is `hp > 0`. A unit that dies is **removed** from `world.units` in the same simulation step, so a death shows as the id disappearing. `facing` is radians. |
| `structures[]` | `{ id, structure, team, site, level, construction }` in array order. `construction` is `null` or `{ to, remaining, total }` (an upgrade in progress). |
| `players[]` | `{ seat, controller, alliance, gold, wood, ore, level, xp, mana, eliminated }` per seat, in seat order (`seat` is the array index). Resources per seat. |
| `effects[]` | `{ kind, x, z, life }` for every live effect, in array order (after local aging). `kind` may be `null`. |

Compare numbers with a tolerance of about `1e-9` (they are doubles taken from JSON; `life` and `time` are the result of repeated subtraction/addition on the server and must be computed in 64-bit floating point with the operation order given in the delta rules below).

Checkpoint moments in `match.json` (see the file for exact indexes): match started, first snapshot, first delta, after movement orders, Structure upgrade started and finished, melee engaged and finished (a death), ranged engaged and finished (a death), ability cast, resync snapshot, delta after resync, keep assault underway, match end.

## Connection and lobby flow

The client opens a WebSocket to `ws://<host>:<port>/ws` and exchanges **text frames holding one JSON object each**. The server refuses binary frames (`error`). Every message has a string `type`.

1. The first message must be `create`, `join` or `resume`. It carries `version` (an integer). If `version` is not exactly the server's `PROTOCOL_VERSION` (currently `1`), or is missing, the server replies `error` and the connection stays unjoined. The reply is `{ "type": "error", "message": "This game is out of date (yours: protocol <n|unknown>, server: 1). Reload the page or update your client, then try again.", "code": "protocol-version", "clientVersion": <number|null>, "serverVersion": 1 }`. Recognise the refusal by `code`, not by the English text. `clientVersion` is the `version` the client sent, or `null` when it was missing or not a number. The client should show an update message. Only these three messages carry `version`.
2. On success the server sends `welcome` to the new member and a `lobby` to everyone in the room.
3. While `lobby.phase === "lobby"` members send `configure` (host), `team`, `ready`, and the host sends `start`.
4. `start` makes the server create the match: every member gets a `start` message (full world), everyone gets a `lobby` with `phase: "playing"`, and the server begins ticking the room at `world.balance.rules.tick` seconds (0.05 s, 20 Hz). After each tick a broadcast follows (below).
5. During play members send `action`; the server answers each with `actionResult`. A client may send `ping` at any time (answered by `pong`) and `resync` when it cannot apply a delta.
6. When a team wins the server sets `phase: "finished"` (a `lobby` message), stops ticking and sends one last broadcast containing `winner`.
7. `leave` removes the member (`left`). A dropped connection keeps its seat reserved (`resume` with the token restores it: the server answers `welcome` then `start` with the current full world, and sets the next broadcast to a full `snapshot`).

Rate limit: more than 60 messages from one connection in one second closes it (WebSocket close code 1008). Server errors are non-fatal `error` messages unless stated.

### Client to server messages

| `type` | Fields | Notes |
|---|---|---|
| `create` | `version`, `name`, `settings?` | Creates a lobby; sender becomes host and takes the first `human` slot of `settings` (default settings if omitted). |
| `join` | `version`, `code`, `name` | `code` is the 6-character lobby code (case-insensitive). Takes the first free `human` slot. Refused if the match already started. |
| `resume` | `version`, `code`, `token` | Re-attach to a reserved seat using the `token` from `welcome`. |
| `configure` | `settings` | Host only, lobby phase only. Replaces the match settings; resets everyone's ready flag except the host's. |
| `team` | `alliance` | Integer 0..3: the sender's seat joins that team. Resets ready flags. |
| `ready` | `ready` (boolean) | Sets the sender's ready flag. |
| `start` | none | Host only. Needs at least two opposing teams, and every human seat connected and ready. |
| `action` | `action`, `sequence` | A player command (below). `sequence` is an integer that must be strictly greater than the previous one the member sent (the first must be `>= 1`). |
| `selection` | `ids`, `regiments?`, `gateSite?`, `territorySite?` | The player's current selection, so the server can build their HUD. Send it whenever the selection changes. See "The HUD". |
| `card` | `id`, `sequence`, `point?`, `target?`, `shift?` | Run a command card slot by its `id`. Shares the `action` sequence counter and gets an `actionResult`. See "The HUD". |
| `preview` | `n`, `action` | Kingdom: what a `build` or `buildWall` action would do; changes nothing. See "Kingdom cards and preview". |
| `ping` | `sent` (number) | Echoed back as `pong`. |
| `resync` | none | "Send me a full snapshot." |
| `leave` | none | Leave the lobby/match. The seat is taken over by AI if a match is running. |

The seat of an action is always the sender's seat; the server ignores any other fields.

`MatchSettings`: `{ balance: string, map: string, slots: [Slot, Slot, Slot, Slot] }` (exactly four slots). `Slot`: `{ controller: "human" | "ai" | "closed", alliance: 0..3, difficulty: "easy" | "normal" | "hard", name: string }`. Slot index is the seat and the team colour: 0 Azure, 1 Crimson, 2 Amber, 3 Violet (the default `name`s). `balance` and `map` are **names**; the default is `"default"` for both.

### Server to client messages

| `type` | Fields | Meaning |
|---|---|---|
| `welcome` | `id`, `token`, `seat`, `lobby` | Sent to a member who just created/joined/resumed. `id` identifies the member; `token` is the secret for `resume`; `seat` is the 0..3 seat. |
| `lobby` | `lobby` | Full lobby state, sent to every member on every change. |
| `start` | `world`, `seat`, `ack?`, `hud?` | The match has begun (or the client resumed). `world` is a full world snapshot, not rounded (see below). Carries no `seq`. |
| `snapshot` | `seq`, `ack`, `hud`, `world` | A full world, rounded. `seq` is the snapshot's sequence number. |
| `delta` | `seq`, `ack`, `hud?`, `base`, `patch`, `fx` | Changes since snapshot `base` (below). |
| `actionResult` | `sequence`, `accepted` | Verdict for the `action` with that `sequence`. When `accepted` is false an `error` message follows immediately. |
| `preview` | `n`, `ok`, `reason?`, `message?`, `at?`, `price`, `boxes` | Answer to `preview`, to the sender alone. |
| `pong` | `sent` | Echo of `ping.sent`. |
| `error` | `message`, `code?`, plus code-specific fields | Human-readable refusal. Does not close the connection. `code` is an optional machine-readable string; most errors have none. Codes: `protocol-version`, with the extra fields `clientVersion` (number or `null`) and `serverVersion` (number); `action-refused` (after `actionResult` `accepted: false` for a `rallyPoint` or `gameSpeed` action, for any refused Kingdom action (with `at: {x, z}` where the trouble has a place, and for a disabled Kingdom card slot), for an `order`, `escort` or `assign` that reaches only routing Regiments, or for a `card` command refused for one of these reasons), with the extra field `reason` (see Actions). A client must ignore unknown `code`s and extra fields. |
| `left` | none | Reply to `leave`. |

`ack` (on `start`, `snapshot`, `delta`) is the highest action `sequence` this member has had processed. Messages built by the server are `{"type":"snapshot","seq":N,"ack":A,"world":{...}}` and `{"type":"delta","seq":N,"ack":A,"base":B,"patch":{...},"fx":[...]}`; key order carries no meaning.

`LobbyState`: `{ code, hostId, phase: "lobby" | "playing" | "finished", settings: MatchSettings, members: [{ id, seat, name, ready, connected }], revision }`. `revision` increases with every lobby broadcast. The first member is `ready` and is the host. `name` is stripped of `<`, `>` and control characters and cut to 24 characters. `lobby.settings.slots[seat].name` shows the member's name.

Refusals seen in `lobby.json` (all `error` replies): wrong protocol version; `start` while a human is not ready (`Every human player must be connected and ready`); `configure` by a non-host (`Only the host can change game setup`). Other refusals: unknown lobby (`Lobby not found...`), no open seat (`No open human sections...`), match already started (`This match has already started`), setup change after start (`Game setup is locked after the match starts`), invalid sequence (`Invalid action sequence`), unowned or illegal action (`Action unavailable or not owned by your section`, preceded by `actionResult` with `accepted: false`).

### Actions (the `action` payload)

`GameAction` is a JSON object with a `type`. A client sends only these; `accepted: true` means the simulation applied it.

| `type` | Fields |
|---|---|
| `order` | `ids: number[]` (unit ids), `regiments?: number[]`, `order: "move" \| "advance" \| "hold" \| "attack" \| "follow" \| "retreat"`, `point?: {x, z}` (required for move/advance/attack), `target?: number` (enemy unit id for attack). `facing` and `width` from an old client are accepted and ignored (ADR 0015) |
| (routing) | An `order`, `escort` or `assign` that reaches only soldiers of **routing** Regiments (`Regiment.routing`, #150, ADR 0010) is refused (`error` `code: "action-refused"`, `reason: "routing"`, message `Routing troops ignore orders until they rally`). An `assign` is also refused when its target Regiment is routing. One that also reaches the hero or a steady Regiment is accepted: those obey, the routing soldiers keep running. Engagement and target priority (`regimentSetting`) are settings and are still accepted. |
| `assign` | `ids`, `index` (regiment 0..) |
| `escort` | `ids`, `regiments?`, `all?` |
| `summon` | `regiment?` (0 based; absent: all). Kingdom only (ADR 0017): the Regiments walk once to where the hero stands now. All leaves Garrisons, Caravan escorts and set-up Catapults. Refused with `reason` `hero-down` or `no-troops`. In Kingdom `escort` and an `order` `follow` without `target` that reaches troops or the hero are refused (`cannot-follow`), a hero cannot be a `follow` target (`cannot-escort`) and `heroSetting` `escortLayout` is refused. |
| `stopEscorts`, `pause` | (`pause` is always refused in networked matches; use `gameSpeed` 0) |
| `rallyPoint` | `source: number` (a production Structure id, e.g. a Barracks, or the Keep's unit id), `point: {x, z}`. Sets the source's Rally Point: new waves from it march there with an ordinary move order and form up. The Keep's is the default for every production Structure without its own. A `point` inside the source's own footprint **clears** it. Refused (`error` `code: "action-refused"`, `reason`): `invalid` (missing or non-finite point or source), `not-owned` (not your Structure in your Territory, nor your living Keep), `not-production` (a Structure that raises no troops), `off-map` (outside the Map, not clamped), `unreachable` (blocked ground, or ground the source's troops cannot walk to). Shown to the owner in `hud.rallyPoints`; also on the wire as `structures[].rally` and `players[seat].rally` (Keep). |
| `gameSpeed` | `speed: 0 \| 0.5 \| 1 \| 2`. Accepted only when the match settings have exactly one `human` slot. The server runs that many fixed simulation steps per tick of its 20 Hz clock (0.5: one step every second tick; 0: none, a pause). The simulation is identical at every speed; actions are accepted at speed 0 and take effect when it resumes. Refused (`error` `code: "action-refused"`, `reason`): `invalid-speed`, `multiplayer`. The current speed is `world.gameSpeed` (absent means 1). |
| `rejoin` | `ids` |
| `ability` | `ability` (id string, e.g. `rally`) |
| `skill` | `skill` (id string) |
| `training` | `training` (`warfare`, `vitality`, `command`) |
| `upgradeStructure` | `id` (structure id) |
| `upgradeKeep` | none |
| `production` | `field: "interval" \| "reserve" \| "regiment"`, `value` |
| `roster` | `kind`, `delta: -1 \| 1` |
| `heroSetting`, `regimentSetting` | settings fields (see `src/game/core/actions.ts`) |
| `craft`, `equip`, `unequip`, `buy`, `sell`, `consumable`, `support`, `gate`, `garrison`, `dismount`, `territoryRegiment` | see `GameAction` in `src/game/core/actions.ts` |

The transcripts use `order`, `upgradeStructure`, `skill` and `ability` (`match.json`) and `rallyPoint` and `gameSpeed` (`hud.json`). Orders for units of another seat are rejected. Order points are clamped to the Map.

## The HUD

The server computes each player's HUD from the rules, so a client with no World never reimplements them. Everything below is additive: the protocol version stays **1** (the policy in `protocol.ts` bumps it only for wire-incompatible changes; old clients ignore `hud`, and a server that predates `selection`/`card` answers them with an `error`).

**Selection context.** Send `{type:"selection", ids:[...], regiments?:[...], gateSite?, territorySite?}` whenever the selection changes. `ids` are unit and Structure ids (the Keep and a gate are units), `regiments` are Regiment indexes, `gateSite` opens the gate card, `territorySite` selects a captured Territory's Structure card. The server keeps only what the sender owns right now: unknown, dead or foreign ids are dropped without an error (a malformed shape, such as `ids` not an array, gets an `error`). Before the first message the selection is empty. The reply is the next state message.

**`hud` on state messages.** `start` and `snapshot` always carry `hud`; a `delta` carries it **only when it changed** since the last one sent to that connection, so keep the last `hud` you received. It is built for the receiving seat only. Shape:

```
hud: {
  card: { kind: "none"|"troops"|"hero"|"structure"|"keep"|"gate",
          slots: [ { key: "q".."v" (grid key, QWER/ASDF/ZXCV), id, label, icon, detail?, enabled, reason?, active?,
                     cooldown?: { remaining, total }, tooltip: { title, body? }, needsPoint?, clientOnly? } ] },
  selection: { title, unit?: { id, kind, name, hp, maxHp, mana?, maxMana?, level? },
               counts?: [ { kind, name, count } ], regiments?: [ { index, name, size, cohesion, routing? } ],
               structure?: { id, structure, name, level }, gate?: { site, name, mode: "auto"|"locked"|"heldOpen", open, tower, hp, maxHp } },
  resources: { income: { gold, wood, ore } },
  result: "ongoing" | "victory" | "defeat",
  rallyPoints?: [ { source, keep, x, z } ] }
```

- Slot text is the browser's own: `label`, `detail` (the cost or state line, e.g. `180g / 40w / 30o`), `reason` (why it cannot run) and `tooltip.body` come from the same Balance-backed functions as the browser command card. `enabled` is false exactly when `reason` is set. The tooltip the browser shows is title + hotkey + `detail` + `tooltip.body` + `reason`.
- `id` is stable (`move`, `ability:rally`, `troop:footman`, `upgradeKeep`, `upgradeStructure:<id>`, `gate:lock:<site>`, `gate:holdOpen:<site>`, `gate:auto:<site>`, `support:resupply` ...). `engagement` and `priority` cycle on each use, so their id has no value. `icon` is `ability:<id>`, `troop:<kind>` or `command:<type>`. `cooldown` is present for abilities and support operations (seconds, whole numbers).
- `needsPoint` slots (move, attack-move) need `point` in the `card` message (and optionally `target`, an enemy unit id, for attack-move). `clientOnly` slots open a window in the client (hero menu, production panel); `card` does nothing for them.
- Costs are not a separate field: they are in `detail`. Troop slots are never disabled for price (adding to a wave charges nothing); they are disabled only by `Requires Barracks N` or a full wave.
- **Resources** are not in `hud`: gold, wood, ore, xp, mana and level are `world.players[seat]` in every snapshot. Only the per-second `income` needs the rules, so it is in `hud.resources`.
- **Rally Points.** `rallyPoints` lists the receiving seat's Rally Points, so the client can draw a flag at each: `source` is the Structure id, or the Keep's unit id with `keep: true` (the default for all production). Absent when none is set; when the last one is cleared the next `hud` has no `rallyPoints`.
- **Routing.** `selection.regiments[].routing` is `true` while that Regiment is routing (#150): it runs toward its Keep, ignores orders and rallies a few seconds after it is clear of enemies; absent otherwise. The same flag is `world.regiments[].routing` in the snapshot.
- **Result.** `world.winner` is also on the wire (a seat id, `-1` for no survivor, `null` while playing); `hud.result` applies the alliance rule for you.

**Card command.** `{type:"card", id, sequence, point?, target?, shift?}` runs the slot whose `id` matches in the server's current card for your selection, through the same `applyAction` path as an `action`, so rule validation is unchanged. `shift: true` on a `troop:<kind>` slot removes one from the wave, as shift-click does in the browser. A slot that is disabled, missing or client-only gets `actionResult` with `accepted: false` and an `error`; when the refusal has a reason (for example `routing`: every selected soldier belongs to a routing Regiment) the `error` carries `code: "action-refused"` and `reason`, as for an `action`. Orders that need several actions (a mixed selection) are all applied; the result is accepted if any was.

## Kingdom cards and preview

Kingdom mode (ADR 0016) only; a classic HUD is unchanged. All additive.

**Card kinds**: `troops`, `hero`, `keep`, `builder`, `building:<building id>`, `wall`, `gate`, `tower`, `site` (an unfinished building), `worker` (Cart or Caravan, no slots). A client keeps its slot order per kind, and must take any string.

**Pages**: `card.pages?: [ { id, title, slots } ]`. A slot `page:<id>` (`clientOnly`) opens one; the client goes back by itself. A page slot is pressed with an ordinary `card` message.

**What a slot needs**:

| Field | The client |
|---|---|
| (none) | sends `card` with the slot's `id` |
| `needsPoint` | waits for a ground click: `card` with `point` |
| `needsTarget` | waits for a click on a Unit: `card` with `target` |
| `place: { building, material?, halfWidth, halfDepth, snap?: "deposit"\|"wall", resource? }` | shows a turned ghost, asks `preview`, then sends `{type:"action", action:{type:"build", building, material?, point, yaw, ids}}` with the selected builders' ids. `card` with a `point` places it unturned |
| `line: { material, pieceLength }` | lets a line be dragged, asks `preview`, then sends `{type:"action", action:{type:"buildWall", from, to, material, ids}}` |

The `demolish` slot is accepted on the first press without acting; the next `hud` shows it as `Press again to demolish` with `active: true` for 3 s.

**Preview**. `{type:"preview", n:12, action:{type:"build", building:"goldmine", point:{x:-200,z:180}, yaw:0, ids:[3]}}` is answered `{type:"preview", n:12, ok:false, reason:"deposit-taken", message:"That Deposit is taken", price:{gold:0,wood:100,ore:0}, boxes:[{x:-200,z:180,halfWidth:10,halfDepth:11.875,yaw:0,kind:"goldmine"}]}`. `boxes` are where the building or each wall piece would stand after snapping (`x`, `z`, half sizes in metres, `yaw` in radians); empty where a line has no pieces (too short, too long, blocked ground). At most 15 are answered a second for each connection; one that comes too soon waits and is replaced by any newer one, so match `n`. `unseen: true` beside `ok: true`: not all of that ground is in sight, so the order sends a builder to look first (`Unit.plan`) and it may still turn out taken. They count toward the 60 messages a second.

**HUD data**: `builders: { total, idle, limit, idleIds }`, `troops: { have, cap }`, `troopCap`, `food: { stock, capacity, made, eaten }` (the seat's own food; `made` and `eaten` a minute now); `selection.unit.job?: { id, name, task: "build"|"repair"|"look"|"work" }` for a builder (`look`: on his way to unseen ground; `id` is then his own, and `cancelBuild` with it ends the plan; `work`: his post at a mine, quarry, mill or Farm, there or on his way); `selection.unit.producer?: { resource, store, limit, rate, carts, workers, workersMax }` for a mine, quarry or mill (`rate`: made a second now; `workers` counts those on their way); for a Farm `producer` is `{ resource: "food", rate, workers, workersMax }`, with no store, limit or Carts; `rallyPoints[].workplace?`: the own building new builders go to work at. `Unit.noWorkers` marks an own finished place of work with nobody posted; the action `work` on one gives a post (`Unit.post`), refused `full`; `selection.unit.building?: { state: "building"|"damaged"|"ready", needs: string[], workers, secondsLeft? }` for a building.

## Map

The Map is **never sent over the wire**. `settings.map` is a name (`"default"`); the client reads the Map by that name from the Map export file `<name>.map.json` produced by `pnpm map:export <name>` (format: `docs/map-export-format.md`). The same holds for the Balance (`settings.balance`): its tables are not sent, only its name. A client that needs Balance-derived numbers must obtain them another way; the wire carries every per-unit value the transcripts need (`hp`, `maxHp`, `speed`, `range`, `damage`, ...). Units are metres; `x` and `z` are the ground plane (`docs/map-export-format.md`).

## Snapshot shape (`world`)

`world` (in `start` and `snapshot`) is the simulation world without `balance` and `map`. All numbers are JSON numbers. Fields:

| Field | Type |
|---|---|
| `time` | number, seconds of simulation time |
| `units` | `Unit[]` (array order is meaningful and kept by deltas) |
| `players` | `Player[]` (4 entries, index = seat) |
| `effects` | `Effect[]` |
| `projectileHits` | `{ projectileId, attacker, target, remaining, damage }[]` (`attacker` is a unit object copy) |
| `meleeHits` | `{ attacker, target, remaining, damage, reach, chargeCohesionLoss? }[]` (ids) |
| `events` | `string[]` (messages shown to the player) |
| `nextId`, `nextProjectileId` | number |
| `winner` | `number \| null` (winning alliance) |
| `paused`, `aiEnabled`, `invulnerable`, `networked` | boolean |
| `bossTimer`, `merchantGold` | number |
| `regiments` | `Regiment[]` |
| `structures` | `Structure[]` |
| `gates` | `Gate[]`: `{ id, site, owner, mode, open, tower, towerRemaining, garrison }` where `mode` is `auto`, `locked` or `heldOpen`. The `gate` action takes `lock`, `holdOpen`, `auto`, `repair` or `tower` and a `site` (`toggle` was removed in #130; protocol version stays 1) |
| `territories` | `Territory[]` |
| `settings` | `MatchSettings` |
| `gameSpeed?` | `0 \| 0.5 \| 1 \| 2`, simulation steps per server tick (#152); absent means 1 |

`Unit`: `{ id, team, kind, x, z, hp, maxHp, damage, meleeDamage, speed, range, cooldown, attackTimer, order, goal: {x, z}, facing, regiment, travel, tactical }` plus optional `target`, `autoTarget`, `autoTargetAnchor`, `reacquireAfter`, `garrison`, `navigationStuck`, `spot` (`{x, z}`: a soldier's own place in the loose clump, from the Regiment's `goal`, ADR 0015). `kind` is one of `hero, footman, archer, musketeer, knight, base, boss, gate` (the Keep is `base`). `team` is the owning seat (0..3), except that neutral units such as the boss have `team: 4`, which is outside the four seats and has no Regiment (no entry in `regiments`; `regiment` is `0`). The server omits `navigationRoute`. Optional fields are absent when unset; an absent key and a patch `d` entry mean the same.

`Player` (per seat): `{ controller, alliance, difficulty, name, id, gold, wood, ore, level, xp, respawn, eliminated, tier, production: { interval, counts, reserve, timer, regiment, status }, mana, auraTimers, cooldowns, aiTimer, aiState, highestLevel, skills, abilityOrder, bankedXP, items, equipment, itemAbilities, combatStyle, training, autoTracking, heroPriority, escortLayout, siegeUntil, supportReady }` plus optional `keepUpgrade`, `craft` and `rally: {x, z}` (the Keep's Rally Point).

`Regiment`: `{ team, index, movement, engagement, priority, cohesion, facing, anchor, goal }` plus optional `target`, `engagedSince`, `engagedUntil` (ADR 0007), `routing` (`true` while the Regiment is routing, #150, ADR 0010: its `movement` is then `retreat` and its `cohesion` 0; absent otherwise) and `routingQuietSince` (while routing: the `time` since which no enemy has been within 25 m of it; absent while one is). `Structure`: `{ id, team, site, siteIndex, structure, level, x, z }` (Structures carry no hit points in the snapshot: the Keep (`base`) and the gates are units with `hp`/`maxHp`) plus optional `construction: { to, remaining, total }`, `spawnTimer` and `rally: {x, z}` (its Rally Point); `structure` is one of `barracks, crafting, goldmine, forest, quarry`. `Gate`: `{ id, site, owner, open, tower, towerRemaining, garrison: number[] }`. `Territory`: `{ site, owner: number | null, kind: "home" | "captured", regiment }`.

`Effect` (short-lived visual events): `{ x, z, color, life, radius }` plus optional `to: {x, z}`, `duration`, `kind`, `source`, `target`, `height`, `toHeight`, `flightTime`, `projectileId`. `color` is a CSS hex string (`"#rrggbb"`, for example `"#ffdf65"`). `height` is a vertical offset in metres above the ground at `x`, `z`, and `toHeight` the same at `to`; the server currently sets `0`, or `6.5` when the source or target unit is garrisoned (on a tower). They are present only on some effects (abilities, projectiles, impacts) and absent otherwise (treat as `0`). There is no projectile list in the snapshot: a flying projectile is an `Effect` with a `projectileId` (`kind` `arrow` or `shot`, `life` counting down its flight; the later `impact` effect repeats the `projectileId`) and its damage lands through the matching `projectileHits` entry. Units carry no height: a client samples ground height from the Map export at the unit's `x`, `z`. `kind` is `melee`, `arrow`, `shot`, `impact`, `charge`, `boss-warning`, `boss-smash`, or an ability id (`rally`, `wind`, `cleave`, `warcry`, `standfast`, `ultimate`). `life` is the remaining seconds and `duration` the total.

**Number rounding.** In `snapshot` and `delta` messages every number is rounded to 3 decimals (integers unchanged, `-0` becomes `0`), except values stored under the keys `time`, `life` and `duration`, which are exact doubles. The `start` message and the `fx` entries and `effects` array are **not** rounded (they are the server's raw doubles). The decoder does not round anything; it stores what it receives.

## Decoding: the exact algorithm

A client keeps `world` (a JSON tree) and `seq` (number or unset).

### Full world

- `start`: `world := message.world`, `seq := unset`. Because `seq` is unset, no delta can apply yet; the server's first broadcast after `start` or `resume` is always a full `snapshot`.
- `snapshot`: `world := message.world`, `seq := message.seq`.

### Delta

`delta { seq, base, patch, fx }` applies only when a world exists and `this.seq == base`. Otherwise the delta **cannot be applied**: ignore it and send `{ "type": "resync" }`. (A client that is merely behind never gets a gap: the server sends a delta only to a member whose last-sent sequence is `seq - 1`, and a full `snapshot` otherwise.) When it applies:

1. `before := world.time`.
2. `held := world.effects` (the array the client holds).
3. Apply `patch` to `world` in place (rules below).
4. `elapsed := world.time - before` (after the patch, so it uses the patched `time`).
5. `world.effects := [ e for e in held if (e.life -= elapsed) > 1e-9 ] + fx`. That is: reduce every held effect's `life` by `elapsed` (modifying it), drop those whose resulting `life` is not greater than `1e-9`, then append the `fx` array (new effects since `base`, as sent, not aged).
6. `seq := message.seq`.

`effects` never appear inside `patch`. They live only in full snapshots and `fx`; between messages the client ages them itself with the rule above. A full `snapshot` carries every effect currently alive on the server (effects the client held before are replaced).

### Patch format

A patch describes the changes to one JSON value.

```
Patch = { s?: { key: Value }, p?: { key: Patch }, d?: string[], a?: 1, ids?: number[] }
```

**Object patch (no `a`)**, applied to an object `o`, in this order:

1. `d`: for each key in `d`, delete `o[key]`.
2. `s`: for each `key, value`, set `o[key] := copy(value)` (replace the whole value).
3. `p`: for each `key, sub`, set `o[key] := apply(o[key], sub)` (patch the nested value; the nested patch is applied in place and its result stored back).

The same rules apply when the target is a JSON **array** and the patch has no `a`: keys are decimal indexes (`"0"`, `"1"`, ...) and `s`/`p` update elements by index. The encoder uses this for equal-length arrays of objects without ids (for example `regiments`, `territories`, `meleeHits`: elements without a numeric `id`): only changed elements and fields appear. Such patches never contain `d`.

**Keyed-array patch (`a: 1`)**, applied to an array of objects that each have a numeric `id` (`units`, `players`, `structures`, `gates`...). Elements are matched by `id`; object keys in `s` and `p` are decimal ids:

1. Build `byId` from the current array.
2. `p`: for each `id, sub`, if the element exists, patch it in place with the nested patch (object rules above).
3. `s`: for each `id, value`: if the element exists, replace it wholesale (delete all its keys, then copy `value`'s keys); otherwise create it from `copy(value)`.
4. `ids`: if present, rebuild the array as `[ byId[id] for id in ids ]`, skipping ids that do not exist. This both **removes** elements (those not listed) and **orders** the array. `ids` is present whenever the length changed or the order of ids changed. If `ids` is absent, the array keeps its current order and members.

So: an element appears in the array if it was already there and is listed in `ids` (or `ids` is absent), or was added by `s`. A unit that died is removed by a patch with `ids` that omits it.

**Root replacement.** A patch of the form `{ s: { "$": value } }` (only that key) means "the whole value is `value`". The encoder produces it only when the whole snapshot is not mergeable, which does not occur for worlds; implement it anyway.

**Whole-value replacement.** When a value changes between incompatible shapes (an array of non-keyed items such as `events`, an array that changed length without ids, an array that became empty or non-empty, a scalar), the encoder puts the new value in the parent's `s`. Empty and non-empty arrays are always replaced whole.

**Copies.** `copy(v)` is a deep copy; never share nodes between the patch and the held world.

The encoder (`diff()` in `delta.ts`) works on the rounded snapshot without `effects`; an unchanged snapshot yields `patch: {}`.

### Which broadcasts are full

The server (`RoomManager.snapshot`) sends each member, per broadcast, a `delta` if that member's last-sent sequence is `seq - 1`, and a full `snapshot` otherwise. Full snapshots therefore occur: for the first broadcast after `start`/`resume`, after the member sent `resync`, and when that member's socket was too congested (>= 64 KiB buffered) so a broadcast was skipped. A client can never see a gap in `seq` that is not followed by a `snapshot`; if it does, send `resync`. Send at most one `resync` per sequence gap and do not repeat it while waiting for the `snapshot`: the server answers each one with a full snapshot, and it closes a connection that sends more than 60 messages in a second.

Broadcasts happen once per room tick (20 Hz) while the match is playing, whatever the Game Speed (at speed 2 one broadcast covers two simulation steps; at speed 0 the patches are empty), plus one when it finishes. A `resync` or an `action` marks the room urgent, which only matters at the end of the match; during play every tick broadcasts anyway.

### Applying `actionResult` and `ack`

`actionResult.sequence` echoes the action. The reference client uses `ack` to drop acknowledged predictions (`src/network/prediction.ts`); the Unreal client has no prediction at first and may ignore `ack`.

## What the match transcript shows

`match.json` is one connection (`host`, seat 0, Azure) against one idle AI seat (Crimson) on the default Map; seats 2 and 3 are `closed`. The generator holds the AI off (`aiEnabled` false from the start) and prepares the world with scripted forced state, the way `tests/replay/script.ts` does, to keep the file small: it sets resources and XP, spawns two wounded enemy troops next to Azure's troops, moves Azure's army next to the enemy Keep and leaves the Keep at 1 hit point. Everything the server sends in response is the real server output. To thin the file, the script advances several simulation steps between some broadcasts, so consecutive messages can be more than 0.05 s apart.

The file contains, in order: `create`, `welcome`, `lobby`, `start` (c2s), `start` (s2c full world), `lobby` (playing), first `snapshot` (`seq` 1), deltas, an accepted `order` and its `actionResult` (`accepted: true`), an order for an enemy unit and its `actionResult` (`accepted: false`) followed by `error`, a Structure upgrade (`construction` visible, then level raised), a melee fight with `melee` effects ending in a death, a ranged fight with an `arrow` then `impact` effect ending in a death, `skill` + `ability` (a `rally` effect), a `resync` followed by a full `snapshot`, a further delta, the assault on the Keep, `lobby` with `phase: "finished"` and the last delta with `winner: 0`. Use `match.expected.json` labels to find each moment; the indexes are in the `after` fields.

`lobby.json` has three connections: `stale` (sends `create` with `version: 0`, receives `error`), `host` and `guest`. It also shows `ping`/`pong`, `configure` by the host (accepted), a `start` refused because the guest is not ready, a `configure` refused for a non-host, `team` changes, `ready`, and a successful `start` that sends each seat a `start` message with its own `seat`.

Ids in the transcripts are deterministic placeholders (`00000000-0000-4000-8000-00000000000N` for members, a counter in hex for tokens, a fixed lobby code), not real random values. Treat them as opaque strings.

## What the hud transcript shows

`hud.json` is one connection (`host`) with the same setup as `match.json`. In order: `start` and a first `snapshot` with an empty selection (`card.kind` `none`); a `selection` of three footmen plus one enemy and one unknown id (both dropped) and the next state message with the troop card; a `selection` of the Keep, whose `upgradeKeep` slot is disabled for cost (`reason` `Need ... gold / ... wood / ... ore`) and, after the generator grants resources, enabled (the `hud` appears again in a delta because it changed); a `selection` of a production Structure whose card has train slots (some enabled, some `Requires Barracks N`); a `card` `troop:footman` (trains one) and the same with `shift: true` (removes one), each answered by `actionResult`; a `rallyPoint` action on the Barracks (accepted, `hud.rallyPoints` and `structures[].rally` appear), one on the enemy Keep (`actionResult` `accepted: false`, then `error` with `code: "action-refused"`, `reason: "unreachable"`), one on the Barracks itself (clears it); and `gameSpeed` 2 (accepted; `gameSpeed` appears in the next delta and `time` advances two steps per tick).

## Regenerating and checking

```
pnpm protocol:transcripts      # rewrites tests/fixtures/protocol/*
pnpm test                      # includes tests/protocol-transcripts.test.ts
```

`scripts/protocol-transcripts.ts` drives the real `RoomManager` from `server/rooms.ts` with in-memory sockets, a fixed random source (lobby codes, member ids, tokens), a manual clock (`Date.now` is replaced while it runs) and manual room ticks. The game itself uses no randomness. Two runs produce identical bytes. `tests/protocol-transcripts.test.ts` regenerates in memory and requires the committed files to match byte for byte, so any change in the server's output for the script (rules, Balance numbers, Map, protocol) fails the test until the files are regenerated and reviewed. Regenerate whenever the rules, the default Balance or the default Map change, and copy the files to the Unreal repo together with `default.map.json`.

The Unreal repo should keep these files under its own fixtures directory unchanged, pin `protocolVersion` from `index.json`, and refuse to run if its decoder's version differs.
