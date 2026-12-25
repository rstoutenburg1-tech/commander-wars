import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { WebSocket } from 'ws';
import { obstaclesForMatch, REPO_OBSTACLES_DIR } from './obstacles';
import { actionRefusal, applyAction, buildHud, gameSpeed, cardActions, cardSlot, cleanSelection, ownSelection, defaultSettings, validateSettings, createWorld, step, type MatchSettings, type StoredSelection, type World } from '../src/game/core';
import { PROTOCOL_VERSION, type LobbyMember, type LobbyState, type ServerMessage } from '../src/network/protocol';
import { MatchClock, TickStats, TICK_FIRING_MS, TICK_REPORT_MS } from './match-clock';
import { SnapshotEncoder, worldSnapshot } from '../src/network/delta';
import { SeatEncoder, type AllianceView } from '../src/network/seat-snapshot';
import { announce } from '../src/game/kingdom';
import { PreviewQueue, needsSecondPress, stillArmed, type Armed } from './kingdom-presses';

/** baseSeq: the last snapshot this member's socket was sent; undefined means the next one must be full. */
interface Member extends LobbyMember { token: string; socket?: WebSocket; lastSequence: number; disconnectedAt?: number; baseSeq?: number; selection?: StoredSelection; hudJson?: string;
  /** Kingdom (fog of war): this seat's own encoder. A classic room has one for all, `Room.encoder`. */
  view?: SeatEncoder;
  /** Kingdom: a slot pressed once that acts on a second press. */
  armed?: Armed }
export interface Room { code: string; hostId: string; phase: LobbyState['phase']; settings: MatchSettings; members: Member[]; revision: number; world?: World; offlineSince?: number; encoder?: SnapshotEncoder; tickTimer?: ReturnType<typeof setInterval>;
  /** Game Speed (#152): steps owed to the wall clock (gameSpeed * elapsed / step length), see match-clock.ts. */
  clock?: MatchClock; stats?: TickStats }
interface Connection { room?: Room; member?: Member; rateStart: number; rateCount: number; previews?: PreviewQueue }
/** Replaceable sources of randomness (lobby codes, member ids, reconnect tokens). Production uses node:crypto; the protocol transcript generator injects fixed sequences. */
export interface RoomRandom { int(max: number): number; uuid(): string; token(): string }
export interface RoomOptions {
  reconnectGraceMs?: number; roomIdleMs?: number; random?: RoomRandom;
  /** Directory of `<map>.obstacles.json` files; wins over the repo's `maps/` directory (CLI `--obstacles-dir`, env CW_OBSTACLES_DIR). */
  obstaclesDir?: string;
  /** The repo's obstacle directory (default: `maps/` at the repo root). Tests point it elsewhere. */
  repoObstaclesDir?: string;
  /** Receives one line per refusal of an obstacles file (default: console.warn). */
  obstaclesLog?: (line: string) => void;
  /** Monotonic milliseconds (default: performance.now). Tests inject a fake one. */
  clock?: () => number;
  /** Receives the CW_SERVER_TICK line every 30 s of a running match (default: console.log). */
  tickLog?: (line: string) => void;
}
const CRYPTO_RANDOM: RoomRandom = { int: max => randomInt(max), uuid: () => randomUUID(), token: () => randomBytes(32).toString('hex') };

export function sanitizeName(value: unknown, fallback = 'Commander') {
  if (typeof value !== 'string') return fallback;
  return value.replace(/[<>\u0000-\u001f\u007f]/g, '').trim().slice(0, 24) || fallback;
}
function fail(message: string): never { throw new Error(message); }
/** A refusal that carries machine-readable fields next to its human-readable message. */
class CodedError extends Error { constructor(message: string, readonly fields: { code: string } & Record<string, unknown>) { super(message); } }

export class RoomManager {
  readonly rooms = new Map<string, Room>();
  private connections = new Map<WebSocket, Connection>();
  private maintenanceTimer: ReturnType<typeof setInterval>;
  private reconnectGraceMs: number;
  private roomIdleMs: number;
  private urgentSnapshots = new Set<Room>();
  private random: RoomRandom;
  private now: () => number;
  private tickLog: (line: string) => void;
  private obstacles: Pick<RoomOptions, 'obstaclesDir' | 'repoObstaclesDir' | 'obstaclesLog'>;
  constructor(options: RoomOptions = {}) {
    this.random = options.random ?? CRYPTO_RANDOM;
    this.now = options.clock ?? (() => performance.now());
    this.tickLog = options.tickLog ?? (line => console.log(line));
    this.obstacles = { obstaclesDir: options.obstaclesDir, repoObstaclesDir: options.repoObstaclesDir ?? REPO_OBSTACLES_DIR, obstaclesLog: options.obstaclesLog };
    this.reconnectGraceMs = options.reconnectGraceMs ?? 60_000;
    this.roomIdleMs = options.roomIdleMs ?? 300_000;
    this.maintenanceTimer = setInterval(() => this.expireRooms(), 1000);
    this.maintenanceTimer.unref();
  }
  attach(socket: WebSocket) {
    this.connections.set(socket, { rateStart: Date.now(), rateCount: 0 });
    socket.on('message', (data, binary) => {
      const connection = this.connections.get(socket); if (!connection) return;
      const now = Date.now();
      if (now - connection.rateStart >= 1000) { connection.rateStart = now; connection.rateCount = 0; }
      if (++connection.rateCount > 60) { socket.close(1008, 'Too many messages'); return; }
      try {
        if (binary) fail('Use JSON text messages');
        const message: unknown = JSON.parse(data.toString());
        this.receive(socket, connection, message);
      } catch (error) { this.send(socket, { type: 'error', message: error instanceof Error ? error.message : 'Invalid message', ...(error instanceof CodedError ? error.fields : {}) }); }
    });
    socket.on('close', () => this.disconnected(socket));
    socket.on('error', () => { /* close performs reservation and host transfer. */ });
  }
  private send(socket: WebSocket | undefined, message: ServerMessage) {
    if (socket?.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount > 2_000_000) { socket.close(1013, 'Connection cannot keep up'); return; }
    socket.send(JSON.stringify(message));
  }
  state(room: Room): LobbyState {
    return { code: room.code, hostId: room.hostId, phase: room.phase, settings: structuredClone(room.settings), members: room.members.map(({ id, seat, name, ready, connected }) => ({ id, seat, name, ready, connected })), revision: room.revision };
  }
  private broadcast(room: Room, message: ServerMessage) { for (const member of room.members) this.send(member.socket, message); }
  /** This member's HUD as JSON, built from their stored selection against the live world; never another seat's. */
  private hud(room: Room, member: Member) {
    return JSON.stringify(buildHud(room.world!, member.seat, this.cardContext(room, member)));
  }
  private cardContext(room: Room, member: Member) {
    const ctx = ownSelection(room.world!, member.seat, member.selection);
    return room.world!.kingdom ? { ...ctx, armed: stillArmed(member.armed, ctx, this.now()) } : ctx;
  }
  private snapshot(room: Room) {
    if (!room.world) return;
    // Encode once per room, not once per player. Members normally get only the
    // changes since the snapshot they were last sent. A congested connection
    // skips snapshots instead of queueing old positions, then gets a full one.
    // In Kingdom (fog of war) each seat has its own encoder, and only what it is really sent goes through it.
    const world = room.world, views = new Map<number, AllianceView>();
    let shared: SnapshotEncoder | undefined, sharedSeq = 0;
    if (!world.kingdom) { shared = room.encoder ??= new SnapshotEncoder(); sharedSeq = shared.next(world); }
    for (const member of room.members) {
      const socket = member.socket;
      if (socket?.readyState !== WebSocket.OPEN) continue;
      if (socket.bufferedAmount >= 64 * 1024) { member.baseSeq = undefined; continue; }
      const own = shared ? undefined : (member.view ??= new SeatEncoder(member.seat)).next(world, views), seq = own?.seq ?? sharedSeq;
      const delta = member.baseSeq === seq - 1 ? own ? own.delta() : shared!.delta() : null, hud = this.hud(room, member);
      // A delta carries the HUD only when it changed; a full snapshot always does.
      socket.send(delta
        ? `{"type":"delta","seq":${seq},"ack":${member.lastSequence},${hud !== member.hudJson ? `"hud":${hud},` : ''}${delta.slice(1)}`
        : `{"type":"snapshot","seq":${seq},"ack":${member.lastSequence},"hud":${hud},${own?.left.length ? `"left":${JSON.stringify(own.left)},` : ''}"world":${own ? own.full() : shared!.full(world)}}`);
      member.baseSeq = seq; member.hudJson = hud;
    }
  }
  private sendStart(room: Room, member: Member) {
    const hud = this.hud(room, member); member.hudJson = hud;
    // A Kingdom seat keeps its encoder over a reconnect, so that `left` covers what happened while it was away.
    const own = room.world!.kingdom ? (member.view ??= new SeatEncoder(member.seat)).next(room.world!) : undefined;
    this.send(member.socket, { type: 'start', world: own ? JSON.parse(own.full()) : worldSnapshot(room.world!), seat: member.seat, ack: member.lastSequence, hud: JSON.parse(hud), ...own?.left.length ? { left: own.left } : {} });
  }
  /** Keep only what this seat owns right now; ids that do not exist are dropped quietly. */
  private owned(world: World, seat: number, selection: StoredSelection): StoredSelection {
    const own = ownSelection(world, seat, selection);
    return { ids: [...own.ids], regiments: [...own.regiments ?? []], gateSite: own.gateSite, territorySite: own.territorySite };
  }
  private lobby(room: Room) { room.revision++; this.broadcast(room, { type: 'lobby', lobby: this.state(room) }); }
  private code() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let value: string;
    do { value = Array.from({ length: 6 }, () => alphabet[this.random.int(alphabet.length)]).join(''); } while (this.rooms.has(value));
    return value;
  }
  private settings(value: unknown) {
    const settings = validateSettings(value);
    settings.slots.forEach((slot, index) => slot.name = sanitizeName(slot.name, `Commander ${index + 1}`));
    return settings;
  }
  private member(room: Room, socket: WebSocket, seat: number, name: unknown) {
    const member: Member = { id: this.random.uuid(), token: this.random.token(), seat, name: sanitizeName(name), ready: !room.members.length, connected: true, socket, lastSequence: 0 };
    room.settings.slots[seat].name = member.name; room.members.push(member); room.offlineSince = undefined;
    const connection = this.connections.get(socket)!; connection.room = room; connection.member = member;
    if (!room.hostId) room.hostId = member.id;
    this.send(socket, { type: 'welcome', id: member.id, token: member.token, seat: member.seat, lobby: this.state(room) });
    this.lobby(room); return member;
  }
  private resetReadiness(room: Room) { for (const member of room.members) member.ready = member.id === room.hostId; }
  private findRoom(value: unknown) {
    if (typeof value !== 'string' || !/^[A-Z2-9]{6}$/.test(value.trim().toUpperCase())) fail('Enter a valid six-character lobby code');
    const room = this.rooms.get((value as string).trim().toUpperCase()); return room ?? fail('Lobby not found. Check the code or ask the host to create a new lobby.');
  }
  private receive(socket: WebSocket, connection: Connection, input: unknown) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Invalid message');
    const message = input as Record<string, unknown>;
    if (message.type === 'ping') {
      if (typeof message.sent !== 'number' || !Number.isFinite(message.sent)) fail('Invalid ping');
      this.send(socket, { type: 'pong', sent: message.sent }); return;
    }
    if (message.type === 'create' || message.type === 'join' || message.type === 'resume') {
      if (message.version !== PROTOCOL_VERSION) {
        const clientVersion = typeof message.version === 'number' ? message.version : null;
        throw new CodedError(`This game is out of date (yours: protocol ${clientVersion ?? 'unknown'}, server: ${PROTOCOL_VERSION}). Reload the page or update your client, then try again.`, { code: 'protocol-version', clientVersion, serverVersion: PROTOCOL_VERSION });
      }
      if (connection.member) fail('Leave your current lobby first');
      if (message.type === 'create') {
        if (this.rooms.size >= 256) fail('Lobby server is full');
        const settings = this.settings(message.settings ?? defaultSettings()), seat = settings.slots.findIndex(slot => slot.controller === 'human');
        if (seat < 0) fail('The host needs a human player section');
        const room: Room = { code: this.code(), hostId: '', phase: 'lobby', settings, members: [], revision: 0 };
        this.rooms.set(room.code, room); this.member(room, socket, seat, message.name); return;
      }
      const room = this.findRoom(message.code);
      if (message.type === 'join') {
        if (room.phase !== 'lobby') fail('This match has already started');
        const seat = room.settings.slots.findIndex((slot, seat) => slot.controller === 'human' && !room.members.some(member => member.seat === seat));
        if (seat < 0) fail('No open human sections. Ask the host to add one.');
        this.member(room, socket, seat, message.name); return;
      }
      if (typeof message.token !== 'string') fail('Invalid reconnect token');
      const member = room.members.find(member => member.token === message.token);
      if (!member) fail('This lobby reservation is no longer available');
      const oldSocket = member.socket;
      member.socket = socket; member.connected = true; member.disconnectedAt = undefined; member.lastSequence = 0; member.baseSeq = undefined;
      connection.room = room; connection.member = member; room.offlineSince = undefined;
      if (room.world) { room.world.players[member.seat].controller = 'human'; room.world.players[member.seat].aiTimer = 0; }
      if (oldSocket && oldSocket !== socket) oldSocket.close(1000, 'Session resumed elsewhere');
      this.send(socket, { type: 'welcome', id: member.id, token: member.token, seat: member.seat, lobby: this.state(room) });
      if (room.world) this.sendStart(room, member);
      this.lobby(room); return;
    }
    const room = connection.room, member = connection.member;
    if (!room || !member || member.socket !== socket) fail('Join a lobby first');
    if (message.type === 'leave') { this.leave(room, member, socket); return; }
    if (message.type === 'resync') { member.baseSeq = undefined; this.urgentSnapshots.add(room); return; }
    if (message.type === 'selection') {
      if (!Array.isArray(message.ids) || (message.regiments !== undefined && !Array.isArray(message.regiments))) fail('Invalid selection');
      const clean = cleanSelection(message);
      // Another selection: what was pressed once is forgotten.
      if (member.armed && clean.ids.slice().sort((a, b) => a - b).join(',') !== member.armed.ids) member.armed = undefined;
      member.selection = room.world ? this.owned(room.world, member.seat, clean) : clean;
      if (room.phase === 'playing' && room.world) this.urgentSnapshots.add(room);
      return;
    }
    if (message.type === 'card') {
      if (room.phase !== 'playing' || !room.world) fail('The match is not running');
      if (!Number.isSafeInteger(message.sequence) || (message.sequence as number) <= member.lastSequence) fail('Invalid action sequence');
      if (typeof message.id !== 'string' || message.id.length > 80) fail('Invalid command');
      const p = message.point as { x?: unknown; z?: unknown } | undefined;
      if (p !== undefined && (!p || typeof p.x !== 'number' || typeof p.z !== 'number' || !Number.isFinite(p.x) || !Number.isFinite(p.z))) fail('Invalid point');
      member.lastSequence = message.sequence as number;
      const ctx = this.cardContext(room, member);
      if (room.world.kingdom) {
        const armed = needsSecondPress(room.world, member.seat, ctx, message.id, this.now());
        member.armed = armed;
        if (armed) {
          this.send(socket, { type: 'actionResult', sequence: member.lastSequence, accepted: true });
          this.urgentSnapshots.add(room); return;
        }
      }
      const actions = cardActions(room.world, member.seat, ctx, message.id, { point: p as { x: number; z: number } | undefined, target: Number.isSafeInteger(message.target) ? message.target as number : undefined, shift: message.shift === true });
      let accepted = false;
      for (const action of actions) if (applyAction(room.world, member.seat, action)) accepted = true;
      this.send(socket, { type: 'actionResult', sequence: member.lastSequence, accepted });
      this.urgentSnapshots.add(room);
      if (!accepted) {
        // A coded reason when there is one (#150: an order to a routing Regiment), as for a plain `action`.
        const world = room.world, refusal = actions.map(action => actionRefusal(world, member.seat, action)).find(entry => entry !== null);
        if (refusal) throw new CodedError(refusal.message, { code: 'action-refused', reason: refusal.reason, ...(refusal.at && { at: refusal.at }) });
        // Kingdom: a disabled slot says why, as a refused action does.
        const why = world.kingdom ? cardSlot(world, member.seat, ctx, message.id)?.refusal : undefined;
        if (why) throw new CodedError(why.message, { code: 'action-refused', reason: why.reason, ...(why.at && { at: why.at }) });
        fail('Command unavailable');
      }
      return;
    }
    if (message.type === 'preview') {
      if (room.phase !== 'playing' || !room.world) fail('The match is not running');
      if (!Number.isSafeInteger(message.n) || !message.action || typeof message.action !== 'object' || Array.isArray(message.action)) fail('Invalid preview');
      const reply = (connection.previews ??= new PreviewQueue()).offer(this.now(), room.world, member.seat, { n: message.n as number, action: message.action });
      if (reply) this.send(socket, reply);
      return;
    }
    if (message.type === 'action') {
      if (room.phase !== 'playing' || !room.world) fail('The match is not running');
      if (!Number.isSafeInteger(message.sequence) || (message.sequence as number) <= member.lastSequence) fail('Invalid action sequence');
      member.lastSequence = message.sequence as number;
      const accepted = applyAction(room.world, member.seat, message.action);
      this.send(socket, { type: 'actionResult', sequence: member.lastSequence, accepted });
      this.urgentSnapshots.add(room);
      if (!accepted) {
        const refusal = actionRefusal(room.world, member.seat, message.action);
        if (refusal) throw new CodedError(refusal.message, { code: 'action-refused', reason: refusal.reason, ...(refusal.at && { at: refusal.at }) });
        fail('Action unavailable or not owned by your section');
      }
      return;
    }
    if (room.phase !== 'lobby') fail('Game setup is locked after the match starts');
    if (message.type === 'configure') {
      if (member.id !== room.hostId) fail('Only the host can change game setup');
      const settings = this.settings(message.settings);
      for (const occupant of room.members) {
        if (settings.slots[occupant.seat].controller !== 'human') fail('An occupied human section cannot be removed');
        settings.slots[occupant.seat].name = occupant.name;
      }
      room.settings = settings; this.resetReadiness(room); this.lobby(room); return;
    }
    if (message.type === 'team') {
      if (!Number.isInteger(message.alliance) || (message.alliance as number) < 0 || (message.alliance as number) > 3) fail('Invalid team');
      room.settings.slots[member.seat].alliance = message.alliance as number; this.resetReadiness(room); this.lobby(room); return;
    }
    if (message.type === 'ready') {
      if (typeof message.ready !== 'boolean') fail('Invalid ready state');
      member.ready = message.ready; this.lobby(room); return;
    }
    if (message.type === 'start') {
      if (member.id !== room.hostId) fail('Only the host can start the match');
      const active = room.settings.slots.filter(slot => slot.controller !== 'closed');
      if (active.length < 2 || new Set(active.map(slot => slot.alliance)).size < 2) fail('Choose at least two opposing teams');
      for (const [seat, slot] of room.settings.slots.entries()) if (slot.controller === 'human') {
        const occupant = room.members.find(member => member.seat === seat);
        if (!occupant?.connected || !occupant.ready) fail('Every human player must be connected and ready');
      }
      room.world = createWorld(room.settings, { obstacles: obstaclesForMatch(room.settings.map ?? 'default', this.obstacles.obstaclesDir, this.obstacles.repoObstaclesDir, this.obstacles.obstaclesLog) }); room.world.networked = true; room.phase = 'playing'; room.encoder = new SnapshotEncoder();
      const started = this.now(); room.clock = new MatchClock(started, room.world.balance.rules.tick * 1000); room.stats = new TickStats(started);
      room.tickTimer = setInterval(() => this.tickRoom(room), TICK_FIRING_MS);
      room.tickTimer.unref();
      for (const occupant of room.members) occupant.baseSeq = undefined;
      for (const occupant of room.members) this.sendStart(room, occupant);
      this.lobby(room); return;
    }
    fail('Unknown lobby message');
  }
  private transferHost(room: Room) {
    if (room.members.some(member => member.id === room.hostId && member.connected)) return;
    const next = room.members.find(member => member.connected);
    if (next) { room.hostId = next.id; if (room.phase === 'lobby') next.ready = true; }
  }
  private disconnected(socket: WebSocket) {
    const connection = this.connections.get(socket); this.connections.delete(socket);
    const room = connection?.room, member = connection?.member;
    if (!room || !member || member.socket !== socket) return;
    member.socket = undefined; member.connected = false; member.disconnectedAt = Date.now();
    if (room.phase === 'lobby') member.ready = false;
    this.transferHost(room); if (!room.members.some(member => member.connected)) room.offlineSince = Date.now();
    this.lobby(room);
  }
  private takeover(room: Room, member: Member) {
    if (!room.world || room.world.players[member.seat].controller === 'ai') return;
    const player = room.world.players[member.seat]; player.controller = 'ai'; player.aiTimer = 0;
    announce(room.world, `${sanitizeName(member.name)} disconnected. AI is commanding their section.`);
  }
  private leave(room: Room, member: Member, socket: WebSocket) {
    if (room.world) { this.takeover(room, member); room.settings.slots[member.seat].controller = 'ai'; }
    room.members = room.members.filter(occupant => occupant !== member); member.socket = undefined; member.connected = false;
    const connection = this.connections.get(socket)!; connection.room = undefined; connection.member = undefined;
    this.transferHost(room); if (!room.members.some(member => member.connected)) room.offlineSince = Date.now();
    this.send(socket, { type: 'left' }); this.lobby(room);
  }
  private tickRoom(room: Room) {
    const now = Date.now();
    if (!this.rooms.has(room.code)) return;
    const wall = this.now(), clock = room.clock, stats = room.stats;
    const online = room.offlineSince === undefined && room.members.some(member => member.connected);
    // Reserve abandoned matches for reconnect, but do not make the free host
    // simulate or serialize invisible armies while everyone is offline.
    if (online && room.phase === 'playing' && room.world && clock && stats) {
      for (const member of room.members) if (!member.connected && member.disconnectedAt !== undefined && now - member.disconnectedAt >= this.reconnectGraceMs) this.takeover(room, member);
      // Game Speed (#152): the same fixed-length steps; how many is what the wall clock owes (0 runs none), capped per firing.
      const owed = clock.advance(wall, gameSpeed(room.world), true), tick = room.world.balance.rules.tick;
      stats.dropped += owed.dropped;
      let ran = 0;
      for (; ran < owed.steps && room.world.winner === null; ran++) { const from = this.now(); step(room.world, tick); stats.record(this.now() - from); }
      if (room.world.winner !== null) {
        room.phase = 'finished'; clearInterval(room.tickTimer); room.tickTimer = undefined;
        this.lobby(room); this.urgentSnapshots.add(room);
      }
      if (wall - stats.windowStart >= TICK_REPORT_MS) this.tickLog(stats.line(room.code, wall, room.world.time, room.world.units.length));
      for (const member of room.members) {
        const reply = member.socket && room.world && this.connections.get(member.socket)?.previews?.due(wall, room.world, member.seat);
        if (reply) this.send(member.socket, reply);
      }
      if (ran > 0 || this.urgentSnapshots.has(room)) this.snapshot(room);
      this.urgentSnapshots.delete(room);
    } else clock?.advance(wall, 0, false);
  }
  private expireRooms() {
    const now = Date.now();
    for (const room of this.rooms.values()) if (room.offlineSince !== undefined && now - room.offlineSince > this.roomIdleMs) {
      clearInterval(room.tickTimer); this.rooms.delete(room.code); this.urgentSnapshots.delete(room);
    }
  }
  close() { clearInterval(this.maintenanceTimer); for (const room of this.rooms.values()) clearInterval(room.tickTimer); this.rooms.clear(); this.connections.clear(); }
}
