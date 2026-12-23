import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { RoomManager, type Room, type RoomRandom } from '../server/rooms.ts';
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from '../src/network/protocol.ts';
import { SnapshotDecoder } from '../src/network/delta.ts';
import { commandCard, defaultSettings, exportMap, spawn, step, type MatchSettings, type World } from '../src/game/core';

/**
 * Generates the shared protocol transcripts (tests/fixtures/protocol/*) by driving the real RoomManager
 * through a scripted, fully deterministic session. Nothing here reimplements server behaviour: sockets are
 * in-memory stand-ins, randomness and the clock are injected, and the room is ticked by hand.
 * See docs/protocol-transcripts.md.
 */
export const FORMAT = 1;
export const MAP_NAME = 'default';
export const FIXTURE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures', 'protocol');

export interface TranscriptEntry { dir: 'c2s' | 's2c'; conn: string; t: number; message: unknown }
export interface Checkpoint {
  /** Index into `messages` of the last message applied before the state below was read. */
  after: number; label: string;
  conn: string; seq: number | null; time: number; winner: number | null; paused: boolean; phase: string | null;
  units: { id: number; kind: string; team: number; x: number; z: number; hp: number; maxHp: number; alive: boolean; facing: number }[];
  structures: { id: number; structure: string; team: number; site: number; level: number; construction: { to: number; remaining: number; total: number } | null }[];
  players: { seat: number; controller: string; alliance: number; gold: number; wood: number; ore: number; level: number; xp: number; mana: number; eliminated: boolean }[];
  effects: { kind: string | null; x: number; z: number; life: number }[];
}
export interface Generated { files: Record<string, string> }

// ---- determinism: fixed ids, tokens, codes and a manual clock -------------------------------------------------------

function fixedRandom(): RoomRandom {
  let codes = 0, ids = 0, tokens = 0;
  const hex = (n: number, width: number) => n.toString(16).padStart(width, '0');
  return {
    int: max => (codes++ * 7 + 3) % max,
    uuid: () => `00000000-0000-4000-8000-${hex(++ids, 12)}`,
    token: () => hex(++tokens, 64),
  };
}

/** Stands in for a ws WebSocket: RoomManager only uses on(), send(), close(), readyState and bufferedAmount. */
class FakeSocket extends EventEmitter {
  readyState: number = WebSocket.OPEN; bufferedAmount = 0;
  constructor(private onSend: (text: string) => void) { super(); }
  send(text: string) { this.onSend(text); }
  close() { this.readyState = WebSocket.CLOSED; }
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

class Session {
  readonly entries: TranscriptEntry[] = [];
  readonly manager: RoomManager;
  private sockets = new Map<string, FakeSocket>();
  private clock = 1_000_000;
  private realNow = Date.now;
  /** The server loop's monotonic clock (#211): one step length per tick() call, so each tick still owes exactly one step. */
  private mono = 0;
  world?: World;
  room?: Room;
  constructor() {
    Date.now = () => this.clock;
    this.manager = new RoomManager({ random: fixedRandom(), clock: () => this.mono });
  }
  close() { this.manager.close(); Date.now = this.realNow; }
  /** The simulation time stamped on each entry: 0 until a match exists. */
  private get t() { return this.world ? round6(this.world.time) : 0; }
  connect(conn: string) {
    const socket = new FakeSocket(text => this.entries.push({ dir: 's2c', conn, t: this.t, message: JSON.parse(text) }));
    this.sockets.set(conn, socket);
    this.manager.attach(socket as unknown as WebSocket);
  }
  /** Client sends a message. Lobby-entry messages carry the current protocol version unless `version` is given. */
  send(conn: string, message: object) {
    this.clock += 100; // keeps the per-connection rate limit far away
    this.entries.push({ dir: 'c2s', conn, t: this.t, message });
    this.sockets.get(conn)!.emit('message', Buffer.from(JSON.stringify(message)), false);
  }
  enter(conn: string, message: Extract<ClientMessage, { type: 'create' | 'join' | 'resume' }> | (Omit<Extract<ClientMessage, { type: 'create' }>, 'version'> & { version?: number })) {
    this.send(conn, { version: PROTOCOL_VERSION, ...message });
  }
  attachRoom(code: string) { this.room = this.manager.rooms.get(code)!; this.world = this.room.world; }
  /** One room tick (the server's own interval callback), after `extraSteps` unbroadcast simulation steps. Thins the transcript. */
  tick(extraSteps = 0) {
    const room = this.room!, world = room.world!;
    for (let i = 0; i < extraSteps && world.winner === null; i++) step(world, world.balance.rules.tick);
    this.world = world; this.clock += world.balance.rules.tick * 1000; this.mono += world.balance.rules.tick * 1000;
    this.manager['tickRoom'](room);
  }
  get last() { return this.entries.length - 1; }
}

// ---- lobby scenario --------------------------------------------------------------------------------------------------

function lobbyScenario() {
  const s = new Session();
  try {
    // A client built for another protocol version is refused before it can create or join anything.
    s.connect('stale');
    s.enter('stale', { type: 'create', version: 0, name: 'Old Client' });
    s.connect('host'); s.connect('guest');
    s.enter('host', { type: 'create', version: PROTOCOL_VERSION, name: 'Hosta' });
    const code = [...s.manager.rooms.keys()][0];
    s.send('host', { type: 'ping', sent: 1000 });
    const settings: MatchSettings = defaultSettings();
    settings.slots[1].controller = 'human'; settings.slots[1].alliance = 1;
    settings.slots[2].controller = 'closed'; settings.slots[3].controller = 'closed';
    s.send('host', { type: 'configure', settings });
    s.enter('guest', { type: 'join', version: PROTOCOL_VERSION, code, name: 'Guesto' });
    s.send('host', { type: 'start' }); // refused: the guest is not ready
    s.send('guest', { type: 'configure', settings }); // refused: only the host may configure
    s.send('guest', { type: 'team', alliance: 2 });
    s.send('guest', { type: 'team', alliance: 1 });
    s.send('guest', { type: 'ready', ready: true });
    s.send('host', { type: 'start' });
    return { entries: s.entries };
  } finally { s.close(); }
}

// ---- match scenario --------------------------------------------------------------------------------------------------

interface Mark { label: string; after: number }

/** Keeps the world quiet and the script short: no AI decisions, one human seat against one idle opponent seat. */
function matchScenario() {
  const s = new Session(), marks: Mark[] = [];
  const mark = (label: string) => marks.push({ label, after: s.last });
  try {
    s.connect('host');
    const settings = defaultSettings();
    settings.slots[1].controller = 'ai'; settings.slots[1].alliance = 1;
    settings.slots[2].controller = 'closed'; settings.slots[3].controller = 'closed';
    s.enter('host', { type: 'create', version: PROTOCOL_VERSION, name: 'Hosta', settings });
    const code = [...s.manager.rooms.keys()][0];
    s.send('host', { type: 'start' });
    s.attachRoom(code);
    const world = s.world!, room = s.room!;
    clearInterval(room.tickTimer); // ticks are driven by hand below, never by wall-clock time
    world.aiEnabled = false;
    mark('match started');
    let seq = 0;
    const act = (action: object) => s.send('host', { type: 'action', sequence: ++seq, action });
    const mine = (kind: string) => world.units.filter(u => u.team === 0 && u.kind === kind && u.hp > 0);
    const alive = (id: number) => world.units.some(u => u.id === id && u.hp > 0);

    s.tick(); mark('first snapshot'); // the first broadcast after `start` is a full snapshot (seq 1)
    s.tick(); mark('first delta');
    // Scripted fixtures, like tests/replay: resources and XP so every command below is affordable.
    Object.assign(world.players[0], { gold: 5000, wood: 2000, ore: 2000, xp: 100_000 });

    const footmen = mine('footman'), hero = mine('hero')[0];
    // Movement orders (accepted), and an order for a unit that is not ours (rejected).
    act({ type: 'order', ids: [footmen[0].id, footmen[1].id], order: 'move', point: { x: footmen[0].x + 12, z: footmen[0].z - 12 } });
    act({ type: 'order', ids: [world.units.find(u => u.team === 1 && u.kind === 'hero')!.id], order: 'hold' });
    s.tick(); s.tick(); mark('after movement orders');

    // A Structure upgrade (construction state appears in the delta, then the level changes).
    const forest = world.structures.find(x => x.team === 0 && x.structure === 'forest')!;
    act({ type: 'upgradeStructure', id: forest.id });
    s.tick(); mark('structure upgrade started');
    s.tick(Math.ceil(forest.construction!.remaining / world.balance.rules.tick) + 2); mark('structure upgrade finished');

    // Melee: a wounded enemy footman is placed next to ours.
    const victim = spawn(world, 1, 'footman', { x: footmen[2].x + 1.2, z: footmen[2].z });
    victim.hp = 30;
    act({ type: 'order', ids: [footmen[2].id], order: 'attack', point: { x: victim.x, z: victim.z }, target: victim.id });
    s.tick(3); mark('melee engaged');
    for (let i = 0; i < 40 && alive(victim.id); i++) s.tick();
    mark('melee finished');

    // Ranged: an archer shoots a wounded enemy musketeer from range.
    const archer = spawn(world, 0, 'archer', { x: footmen[3].x - 4, z: footmen[3].z + 4 });
    const target = spawn(world, 1, 'footman', { x: archer.x + 6, z: archer.z });
    target.hp = 40;
    act({ type: 'order', ids: [archer.id], order: 'attack', point: { x: target.x, z: target.z }, target: target.id });
    s.tick(3); mark('ranged engaged');
    for (let i = 0; i < 60 && alive(target.id); i++) s.tick();
    mark('ranged finished');

    // Ability: learn the hero skill, then cast it.
    act({ type: 'skill', skill: 'rally' });
    act({ type: 'ability', ability: 'rally' });
    s.tick(); mark('ability cast');
    s.tick(5);

    // Resync: the client says it lost state; the next broadcast is a full snapshot.
    s.send('host', { type: 'resync' });
    s.tick(); mark('resync snapshot');
    s.tick(); mark('delta after resync');

    // Match end: the army reaches the enemy Keep, which is one hit from falling.
    const keep = world.units.find(u => u.team === 1 && u.kind === 'base')!;
    keep.hp = 1;
    for (const [i, unit] of [...footmen.slice(0, 3), hero].entries()) { unit.x = keep.x + 4 + i; unit.z = keep.z + 4; unit.goal = { x: unit.x, z: unit.z }; }
    act({ type: 'order', ids: [...footmen.slice(0, 3).map(u => u.id), hero.id], order: 'attack', point: { x: keep.x, z: keep.z }, target: keep.id });
    s.tick(); mark('keep assault underway');
    for (let i = 0; i < 200 && world.winner === null; i++) s.tick();
    mark('match end');
    return { entries: s.entries, marks };
  } finally { s.close(); }
}

// ---- HUD scenario ---------------------------------------------------------------------------------------------------

/** The server-built HUD: selection context messages, hud on state messages, and a card command. */
function hudScenario() {
  const s = new Session();
  try {
    s.connect('host');
    const settings = defaultSettings();
    settings.slots[1].controller = 'ai'; settings.slots[1].alliance = 1;
    settings.slots[2].controller = 'closed'; settings.slots[3].controller = 'closed';
    s.enter('host', { type: 'create', version: PROTOCOL_VERSION, name: 'Hosta', settings });
    const code = [...s.manager.rooms.keys()][0];
    s.send('host', { type: 'start' });
    s.attachRoom(code);
    const world = s.world!, room = s.room!;
    clearInterval(room.tickTimer); world.aiEnabled = false;
    s.tick(); // full snapshot, empty selection
    // Troop card: three footmen, plus ids the player does not own, which the server drops.
    const footmen = world.units.filter(u => u.team === 0 && u.kind === 'footman' && u.hp > 0).slice(0, 3).map(u => u.id);
    const foreign = world.units.find(u => u.team === 1 && u.kind === 'footman')!.id;
    s.send('host', { type: 'selection', ids: [...footmen, foreign, 999_999], regiments: [] });
    s.tick();
    // Keep card: upgrade disabled for cost, then affordable. Prerequisite Structures are built so only the price blocks it.
    for (const x of world.structures) if (x.team === 0 && x.level < 1) x.level = 1;
    Object.assign(world.players[0], { gold: 0, wood: 0, ore: 0 });
    const keep = world.units.find(u => u.team === 0 && u.kind === 'base')!;
    s.send('host', { type: 'selection', ids: [keep.id] });
    s.tick();
    Object.assign(world.players[0], { gold: 5000, wood: 2000, ore: 2000 });
    s.tick();
    // Production Structure card: train-troop slots, one locked behind a Barracks level.
    const barracks = world.structures.find(x => x.team === 0 && x.structure !== 'forest' && commandCard(world, 0, { ids: new Set([x.id]) }).some(slot => slot.command.type === 'troop'))!;
    s.send('host', { type: 'selection', ids: [barracks.id] });
    s.tick();
    s.send('host', { type: 'card', id: 'troop:footman', sequence: 1 }); // train a troop
    s.tick();
    s.send('host', { type: 'card', id: 'troop:footman', sequence: 2, shift: true }); // shift removes one
    s.tick();
    // Rally Point (#152): set on the Barracks (hud.rallyPoints appears), refused on unreachable ground (error with a reason), cleared on the Barracks itself.
    const rallyBarracks = world.structures.find(x => x.team === 0 && x.structure === 'barracks')!, enemyKeep = world.units.find(u => u.team === 1 && u.kind === 'base')!;
    s.send('host', { type: 'action', sequence: 3, action: { type: 'rallyPoint', source: rallyBarracks.id, point: { ...world.map.territories[0].rally } } });
    s.tick();
    s.send('host', { type: 'action', sequence: 4, action: { type: 'rallyPoint', source: rallyBarracks.id, point: { x: enemyKeep.x, z: enemyKeep.z } } });
    s.tick();
    s.send('host', { type: 'action', sequence: 5, action: { type: 'rallyPoint', source: rallyBarracks.id, point: { x: rallyBarracks.x, z: rallyBarracks.z } } });
    s.tick();
    // Game Speed (#152): one human seat, so double speed is accepted; each room tick then runs two simulation steps.
    s.send('host', { type: 'action', sequence: 6, action: { type: 'gameSpeed', speed: 2 } });
    s.tick();
    return { entries: s.entries };
  } finally { s.close(); }
}

// ---- checkpoints -------------------------------------------------------------------------------------------------------

/** Replays the s2c messages of one connection through the real SnapshotDecoder and reads the plain battlefield state. */
export function checkpointsFor(entries: TranscriptEntry[], marks: Mark[], conn: string): Checkpoint[] {
  const decoder = new SnapshotDecoder();
  let phase: string | null = null;
  const states = new Map<number, Omit<Checkpoint, 'after' | 'label'>>();
  const wanted = new Set(marks.map(mark => mark.after));
  entries.forEach((entry, index) => {
    if (entry.dir === 's2c' && entry.conn === conn) {
      const m = entry.message as ServerMessage;
      if (m.type === 'start') decoder.full(structuredClone(m.world));
      else if (m.type === 'snapshot') decoder.full(structuredClone(m.world), m.seq);
      else if (m.type === 'delta' && !decoder.delta(m.seq, m.base, m.patch, m.fx)) throw new Error(`delta ${m.seq} does not build on ${decoder.seq}`);
      else if (m.type === 'lobby') phase = m.lobby.phase;
    }
    if (wanted.has(index) && decoder.world) states.set(index, readState(decoder, conn, phase));
  });
  return marks.map(mark => {
    const state = states.get(mark.after);
    if (!state) throw new Error(`no decoded state at message ${mark.after} (${mark.label})`);
    return { after: mark.after, label: mark.label, ...state };
  });
}

function readState(decoder: SnapshotDecoder, conn: string, phase: string | null): Omit<Checkpoint, 'after' | 'label'> {
  const w = decoder.world!;
  return {
    conn, seq: decoder.seq ?? null, time: w.time, winner: w.winner, paused: w.paused, phase,
    units: w.units.map(u => ({ id: u.id, kind: u.kind, team: u.team, x: u.x, z: u.z, hp: u.hp, maxHp: u.maxHp, alive: u.hp > 0, facing: u.facing })),
    structures: w.structures.map(x => ({ id: x.id, structure: x.structure, team: x.team, site: x.site, level: x.level, construction: x.construction ? { ...x.construction } : null })),
    players: w.players.map((p, seat) => ({ seat, controller: p.controller, alliance: p.alliance, gold: p.gold, wood: p.wood, ore: p.ore, level: p.level, xp: p.xp, mana: p.mana, eliminated: p.eliminated })),
    effects: w.effects.map(e => ({ kind: e.kind ?? null, x: e.x, z: e.z, life: e.life })),
  };
}

// ---- files -------------------------------------------------------------------------------------------------------------

/** One message per line so the files diff well; otherwise plain JSON. */
function transcriptFile(scenario: string, description: string, entries: TranscriptEntry[]) {
  const conns = [...new Set(entries.map(e => e.conn))];
  const head = JSON.stringify({ format: FORMAT, protocolVersion: PROTOCOL_VERSION, scenario, map: MAP_NAME, description, connections: conns });
  return head.slice(0, -1) + ',"messages":[\n' + entries.map(e => JSON.stringify(e)).join(',\n') + '\n]}\n';
}
function expectedFile(scenario: string, checkpoints: Checkpoint[]) {
  const head = JSON.stringify({ format: FORMAT, protocolVersion: PROTOCOL_VERSION, scenario, transcript: `${scenario}.json` });
  return head.slice(0, -1) + ',"checkpoints":[\n' + checkpoints.map(c => JSON.stringify(c)).join(',\n') + '\n]}\n';
}

export function generate(): Generated {
  const files: Record<string, string> = {};
  const lobby = lobbyScenario();
  files['lobby.json'] = transcriptFile('lobby', 'Lobby: refused stale client, create, ping, configure, join, refused start and configure, team, ready, start.', lobby.entries);
  const match = matchScenario();
  files['match.json'] = transcriptFile('match', 'Scripted 1v1 on the default Map: start, movement, melee, ranged, death, ability, Structure upgrade, accepted and rejected actions, resync, match end.', match.entries);
  const checkpoints = checkpointsFor(match.entries, match.marks, 'host');
  files['match.expected.json'] = expectedFile('match', checkpoints);
  const hud = hudScenario();
  files['hud.json'] = transcriptFile('hud', 'Server-built HUD: selection context (with foreign and unknown ids dropped), a troop card, a Keep card with the upgrade disabled for cost then enabled, a production Structure card with train-troop slots, card commands that train and untrain a troop, a Rally Point set, refused and cleared, and Game Speed set to 2.', hud.entries);
  const mapJson = JSON.stringify(exportMap(MAP_NAME)) + '\n';
  files['index.json'] = JSON.stringify({
    format: FORMAT, protocolVersion: PROTOCOL_VERSION,
    map: { name: MAP_NAME, exportFile: `${MAP_NAME}.map.json`, exportCommand: `pnpm map:export ${MAP_NAME}`, exportSha256: createHash('sha256').update(mapJson).digest('hex') },
    scenarios: [
      { name: 'lobby', transcript: 'lobby.json', messages: lobby.entries.length },
      { name: 'hud', transcript: 'hud.json', messages: hud.entries.length },
      { name: 'match', transcript: 'match.json', expected: 'match.expected.json', messages: match.entries.length, checkpoints: checkpoints.length },
    ],
  }, null, 2) + '\n';
  return { files };
}

async function main() {
  const { files } = generate();
  await mkdir(FIXTURE_DIR, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    await writeFile(path.join(FIXTURE_DIR, name), text);
    console.log(`wrote tests/fixtures/protocol/${name} (${(text.length / 1024).toFixed(0)} KiB)`);
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
