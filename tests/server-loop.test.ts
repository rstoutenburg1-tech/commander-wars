import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { WebSocket } from 'ws';
import { defaultSettings, type MatchSettings } from '../src/game/core';
import { PROTOCOL_VERSION, type ServerMessage } from '../src/network/protocol';
import { MAX_STEPS_PER_FIRING } from '../server/match-clock';
import { RoomManager, type Room } from '../server/rooms';

class FakeSocket extends EventEmitter {
  readyState: number = WebSocket.OPEN; bufferedAmount = 0; readonly received: ServerMessage[] = [];
  send(text: string) { this.received.push(JSON.parse(text)); }
  close() { this.readyState = WebSocket.CLOSED; }
}

/** One human against the AI, a fake monotonic clock and a recorded CW_SERVER_TICK output; the real interval is cleared, tests fire the loop themselves. */
function match() {
  const state = { wall: 0, stepCost: 0, reads: 0, lines: [] as string[] };
  // A firing reads the clock once for the wall time, then twice around each step; the second read of a pair adds the step cost.
  const clock = () => { const read = state.reads++; if (read >= 2 && read % 2 === 0) state.wall += state.stepCost; return state.wall; };
  const manager = new RoomManager({ clock, tickLog: line => state.lines.push(line) });
  const host = new FakeSocket();
  manager.attach(host as unknown as WebSocket);
  const send = (message: object) => host.emit('message', Buffer.from(JSON.stringify(message)), false);
  const settings: MatchSettings = defaultSettings();
  settings.slots[1].controller = 'ai'; settings.slots[1].alliance = 1; settings.slots[2].controller = 'closed'; settings.slots[3].controller = 'closed';
  send({ type: 'create', version: PROTOCOL_VERSION, name: 'Host', settings });
  send({ type: 'start' });
  const room: Room = [...manager.rooms.values()][0];
  clearInterval(room.tickTimer);
  const world = room.world!, tick = world.balance.rules.tick, stepMs = tick * 1000;
  world.aiEnabled = false;
  const snapshots = () => host.received.filter(m => m.type === 'snapshot' || m.type === 'delta').length;
  let sequence = 0;
  const speed = (value: number) => send({ type: 'action', sequence: ++sequence, action: { type: 'gameSpeed', speed: value } });
  /** Fire the loop `count` times, `gap` ms apart; returns the match time advanced per firing, in steps. */
  const fire = (count: number, gap: number) => {
    const perFiring: number[] = [];
    for (let i = 0; i < count; i++) {
      state.wall += gap; state.reads = 0; const before = Math.round(world.time / tick);
      manager['tickRoom'](room); perFiring.push(Math.round(world.time / tick) - before);
    }
    return perFiring;
  };
  return { state, manager, host, send, room, world, tick, stepMs, snapshots, speed, fire, close: () => manager.close() };
}

test('an irregular timer (firings 63.7 ms apart) keeps match time within 2% of wall time, no firing runs more than two steps', () => {
  const m = match();
  try {
    const steps = m.fire(Math.round(10_000 / 63.7), 63.7);
    const wallSeconds = m.state.wall / 1000;
    assert.ok(Math.abs(m.world.time / wallSeconds - 1) < 0.02, `ratio ${m.world.time / wallSeconds}`);
    assert.ok(Math.max(...steps) <= 2);
  } finally { m.close(); }
});

test('with the firing interval the server uses (16 ms, the Windows timer step) each firing runs at most one step at Game Speed 1 and 2', () => {
  for (const speed of [1, 2]) {
    const m = match();
    try {
      m.speed(speed);
      const steps = m.fire(Math.round(10_000 / 15.6), 15.6);
      assert.ok(Math.max(...steps) <= 1, `speed ${speed}`);
      // gap between snapshots (firings between steps) never exceeds 1.5 steps of wall time
      let gap = 0, widest = 0;
      for (const ran of steps) { gap += 15.6; if (ran > 0) { widest = Math.max(widest, gap); gap = 0; } }
      assert.ok(widest <= 1.5 * m.stepMs, `speed ${speed} widest ${widest}`);
    } finally { m.close(); }
  }
});

test('Game Speed 2 and 0.5 run within 2% of twice and half of wall time; speed 0 runs no step', () => {
  for (const [speed, factor] of [[2, 2], [0.5, 0.5]] as const) {
    const m = match();
    try {
      m.speed(speed);
      m.fire(Math.round(10_000 / 63.7), 63.7);
      const ratio = m.world.time / (m.state.wall / 1000);
      assert.ok(Math.abs(ratio / factor - 1) < 0.02, `speed ${speed} ratio ${ratio}`);
    } finally { m.close(); }
  }
  const m = match();
  try {
    m.speed(0); const before = m.world.time;
    m.fire(200, 50);
    assert.equal(m.world.time, before);
  } finally { m.close(); }
});

test('when steps cost more than real time allows, a firing runs at most the cap, the rest is dropped and counted, and the match falls behind', () => {
  const m = match();
  try {
    m.state.stepCost = 200; // four times the step length of the fake clock
    const perFiring = m.fire(50, 16);
    assert.ok(Math.max(...perFiring) <= MAX_STEPS_PER_FIRING);
    assert.ok(m.room.stats!.dropped > 0, 'dropped steps are counted');
    assert.ok(m.world.time > 0);
    assert.ok(m.world.time < (m.state.wall / 1000) * 0.5, 'the match falls behind wall time instead of looping forever');
  } finally { m.close(); }
});

test('everyone offline for 30 s runs no step and builds no debt: no burst on return', () => {
  const m = match();
  try {
    m.fire(20, 50);
    const before = m.world.time;
    m.host.readyState = WebSocket.CLOSED; m.host.emit('close');
    assert.ok(m.room.offlineSince !== undefined);
    m.fire(600, 50); // 30 s
    assert.equal(m.world.time, before);
    // back: reconnect through the member state the way the lobby does
    for (const member of m.room.members) member.connected = true; m.room.offlineSince = undefined;
    const steps = m.fire(5, 50);
    assert.deepEqual(steps, [1, 1, 1, 1, 1]);
  } finally { m.close(); }
});

test('a firing with no step sends no snapshot; each firing that ran a step sends one; an urgent snapshot goes out anyway', () => {
  const m = match();
  try {
    const base = m.snapshots();
    m.fire(1, 20); assert.equal(m.snapshots(), base);       // 0.4 step owed
    m.fire(1, 20); assert.equal(m.snapshots(), base);       // 0.8
    m.fire(1, 20); assert.equal(m.snapshots(), base + 1);   // 1.2: a step ran
    let count = m.snapshots();
    for (const ran of m.fire(40, 20)) { count += ran > 0 ? 1 : 0; }
    assert.equal(m.snapshots(), count);
    m.send({ type: 'resync' }); m.fire(1, 1); // owed nothing, urgent
    assert.equal(m.snapshots(), count + 1);
  } finally { m.close(); }
});

test('after 30 s a CW_SERVER_TICK line appears with the room, steps, step times, dropped, match time, wall time and units', () => {
  const m = match();
  try {
    m.fire(595, 50); assert.equal(m.state.lines.length, 0);
    m.fire(10, 50);
    assert.equal(m.state.lines.length, 1);
    const line = m.state.lines[0];
    assert.ok(line.startsWith('CW_SERVER_TICK '));
    const fields = Object.fromEntries(line.split(' ').slice(1).map(pair => pair.split('=')));
    assert.equal(fields.room, m.room.code);
    assert.ok(Number(fields.steps) >= 590);
    assert.ok(Number.isFinite(Number(fields.mean_ms)) && Number.isFinite(Number(fields.max_ms)));
    assert.equal(fields.dropped, '0');
    assert.ok(Math.abs(Number(fields.match_s) - 30) < 0.5);
    assert.ok(Math.abs(Number(fields.wall_s) - 30) < 0.5);
    assert.equal(Number(fields.units), m.world.units.length);
    m.fire(100, 50); assert.equal(m.state.lines.length, 1);
  } finally { m.close(); }
});

// Real timers on this PC; run with CW_REAL_TIME=1 (about 12 s).
test('real time: a real match loop keeps match time with wall time', { skip: process.env.CW_REAL_TIME ? false : 'set CW_REAL_TIME=1' }, async () => {
  const lines: string[] = [];
  const manager = new RoomManager({ tickLog: line => lines.push(line) }), host = new FakeSocket();
  manager.attach(host as unknown as WebSocket);
  const send = (message: object) => host.emit('message', Buffer.from(JSON.stringify(message)), false);
  const settings = defaultSettings();
  settings.slots[1].controller = 'ai'; settings.slots[1].alliance = 1; settings.slots[2].controller = 'closed'; settings.slots[3].controller = 'closed';
  send({ type: 'create', version: PROTOCOL_VERSION, name: 'Host', settings }); send({ type: 'start' });
  const room: Room = [...manager.rooms.values()][0];
  const start = performance.now();
  await new Promise(resolve => setTimeout(resolve, 12_000));
  const wall = (performance.now() - start) / 1000, ratio = room.world!.time / wall;
  manager.close();
  console.log(`CW_REAL_TIME match=${room.world!.time.toFixed(2)}s wall=${wall.toFixed(2)}s ratio=${ratio.toFixed(4)}`);
  assert.ok(Math.abs(ratio - 1) < 0.02, `ratio ${ratio}`);
});
