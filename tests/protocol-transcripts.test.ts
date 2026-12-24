import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { generate, FIXTURE_DIR, type Checkpoint, type TranscriptEntry } from '../scripts/protocol-transcripts.ts';
import { PROTOCOL_VERSION, type ServerMessage } from '../src/network/protocol.ts';
import { SnapshotDecoder } from '../src/network/delta.ts';
import { exportMap } from '../src/game/core';

// The shared fixtures for the Unreal client (docs/protocol-transcripts.md). Regenerate with `pnpm protocol:transcripts`.

const read = (name: string) => readFileSync(path.join(FIXTURE_DIR, name), 'utf8');
const json = <T>(name: string) => JSON.parse(read(name)) as T;
interface Transcript { format: number; protocolVersion: number; scenario: string; map: string; connections: string[]; messages: TranscriptEntry[] }
interface Expected { transcript: string; protocolVersion: number; checkpoints: Checkpoint[] }
interface Index { protocolVersion: number; map: { name: string; exportSha256: string }; scenarios: { name: string; transcript: string; expected?: string; messages: number; checkpoints?: number }[] }

test('regenerating the transcripts reproduces the committed files byte for byte, and is repeatable', () => {
  const first = generate().files, second = generate().files;
  assert.deepEqual(Object.keys(first).sort(), readdirSync(FIXTURE_DIR).filter(name => name !== '.gitattributes').sort(), 'fixture directory holds exactly the generated files');
  for (const [name, text] of Object.entries(first)) {
    assert.equal(text, second[name], `${name} differs between two runs`);
    assert.equal(read(name), text, `${name} is stale: run pnpm protocol:transcripts and review the diff`);
  }
});

test('index.json names the protocol version, the Map export and every scenario', () => {
  const index = json<Index>('index.json');
  assert.equal(index.protocolVersion, PROTOCOL_VERSION);
  assert.equal(index.map.name, 'default');
  assert.equal(index.map.exportSha256, createHash('sha256').update(JSON.stringify(exportMap(index.map.name)) + '\n').digest('hex'), 'the Map export the transcripts refer to changed');
  for (const scenario of index.scenarios) {
    const transcript = json<Transcript>(scenario.transcript);
    assert.equal(transcript.messages.length, scenario.messages);
    assert.equal(transcript.scenario, scenario.name);
    assert.equal(transcript.map, index.map.name);
  }
});

test('transcripts carry the current protocol version and every lobby entry uses it, except the one refusal', () => {
  const index = json<Index>('index.json'), refused: TranscriptEntry[] = [];
  for (const scenario of index.scenarios) {
    const transcript = json<Transcript>(scenario.transcript);
    assert.equal(transcript.protocolVersion, PROTOCOL_VERSION);
    transcript.messages.forEach((entry, i) => {
      assert.ok(entry.dir === 'c2s' || entry.dir === 's2c');
      assert.ok(transcript.connections.includes(entry.conn));
      const message = entry.message as { type: string; version?: number };
      if (entry.dir === 'c2s' && ['create', 'join', 'resume'].includes(message.type)) {
        if (message.version === PROTOCOL_VERSION) return;
        refused.push(entry);
        const reply = transcript.messages[i + 1];
        assert.equal(reply.conn, entry.conn); assert.equal((reply.message as ServerMessage).type, 'error');
        assert.match(((reply.message as { message: string }).message), /out of date.*protocol/);
      }
    });
  }
  assert.equal(refused.length, 1, 'the lobby transcript holds exactly one wrong-version connection');
});

test('lobby transcript covers create, join, configure, team, ready and start, with refused requests', () => {
  const { messages } = json<Transcript>('lobby.json'), types = (dir: string) => messages.filter(m => m.dir === dir).map(m => (m.message as { type: string }).type);
  for (const type of ['create', 'join', 'configure', 'team', 'ready', 'start', 'ping']) assert.ok(types('c2s').includes(type), `c2s ${type}`);
  for (const type of ['welcome', 'lobby', 'start', 'error', 'pong']) assert.ok(types('s2c').includes(type), `s2c ${type}`);
  const starts = messages.filter(m => m.dir === 's2c' && (m.message as { type: string }).type === 'start');
  assert.deepEqual(starts.map(m => m.conn).sort(), ['guest', 'host'], 'each seat gets its own full world');
});

/** Independent reader of the battlefield state, checked against the committed checkpoints. */
function read_state(decoder: SnapshotDecoder) {
  const w = decoder.world!;
  return {
    seq: decoder.seq ?? null, time: w.time, winner: w.winner, paused: w.paused,
    units: w.units.map(u => ({ id: u.id, kind: u.kind, team: u.team, x: u.x, z: u.z, hp: u.hp, maxHp: u.maxHp, alive: u.hp > 0, facing: u.facing })),
    structures: w.structures.map(x => ({ id: x.id, structure: x.structure, team: x.team, site: x.site, level: x.level, construction: x.construction ?? null })),
    players: w.players.map((p, seat) => ({ seat, controller: p.controller, alliance: p.alliance, gold: p.gold, wood: p.wood, ore: p.ore, level: p.level, xp: p.xp, mana: p.mana, eliminated: p.eliminated })),
    effects: w.effects.map(e => ({ kind: e.kind ?? null, x: e.x, z: e.z, life: e.life })),
  };
}

test('replaying the match transcript through SnapshotDecoder reproduces every checkpoint', () => {
  const transcript = json<Transcript>('match.json'), expected = json<Expected>('match.expected.json');
  assert.equal(expected.transcript, 'match.json'); assert.equal(expected.protocolVersion, PROTOCOL_VERSION);
  assert.ok(expected.checkpoints.length >= 8);
  const decoder = new SnapshotDecoder(), byIndex = new Map(expected.checkpoints.map(c => [c.after, c]));
  let phase: string | null = null, checked = 0;
  transcript.messages.forEach((entry, index) => {
    if (entry.dir === 's2c') {
      const m = entry.message as ServerMessage;
      if (m.type === 'start') decoder.full(structuredClone(m.world));
      else if (m.type === 'snapshot') decoder.full(structuredClone(m.world), m.seq);
      else if (m.type === 'delta') assert.ok(decoder.delta(m.seq, m.base, m.patch, m.fx), `delta ${m.seq} applies to ${decoder.seq}`);
      else if (m.type === 'lobby') phase = m.lobby.phase;
    }
    const checkpoint = byIndex.get(index);
    if (!checkpoint) return;
    const { after: _a, label: _l, conn: _c, phase: expectedPhase, ...state } = checkpoint;
    assert.deepEqual(read_state(decoder), state, `checkpoint "${checkpoint.label}" after message ${index}`);
    assert.equal(phase, expectedPhase); checked++;
  });
  assert.equal(checked, expected.checkpoints.length);
});

test('the match transcript covers the required events', () => {
  const { messages } = json<Transcript>('match.json'), s2c = messages.filter(m => m.dir === 's2c').map(m => m.message as ServerMessage & { fx?: { kind?: string }[] });
  const kinds = new Set(s2c.flatMap(m => m.type === 'delta' ? m.fx!.map(fx => fx.kind) : []));
  for (const kind of ['melee', 'arrow', 'impact', 'rally']) assert.ok(kinds.has(kind), `fx ${kind}`);
  const results = s2c.filter(m => m.type === 'actionResult') as unknown as { accepted: boolean }[];
  assert.ok(results.some(r => r.accepted) && results.some(r => !r.accepted), 'accepted and rejected action results');
  const types = messages.map(m => m.dir === 's2c' ? (m.message as ServerMessage).type : 'c2s:' + (m.message as { type: string }).type);
  assert.equal(types[1], 'welcome'); assert.ok(types.includes('start'));
  const resync = types.indexOf('c2s:resync');
  assert.ok(resync > types.indexOf('delta'), 'a resync after a delta');
  assert.equal(types.slice(resync + 1).find(t => t === 'snapshot' || t === 'delta'), 'snapshot', 'the next broadcast is a full snapshot');
  const { checkpoints } = json<Expected>('match.expected.json');
  const named = (label: string) => checkpoints.find(c => c.label === label)!;
  assert.ok(named('structure upgrade started').structures.some(s => s.construction), 'Structure upgrade under construction');
  assert.ok(named('structure upgrade finished').structures.some(s => s.team === 0 && s.structure === 'forest' && s.level === 1 && !s.construction), 'Structure upgrade finished');
  const ids = (label: string) => new Set(named(label).units.map(u => u.id));
  assert.ok([...ids('melee engaged')].some(id => !ids('melee finished').has(id)), 'a melee death');
  assert.ok([...ids('ranged engaged')].some(id => !ids('ranged finished').has(id)), 'a ranged death');
  const end = named('match end');
  assert.equal(end.winner, 0); assert.equal(end.phase, 'finished');
  assert.equal(named('match started').winner, null); assert.equal(named('match started').phase, 'playing');
});

test('the hud transcript shows a selection context, a troop card, Keep cards (disabled for cost, then enabled), train slots and a training card command', () => {
  const { messages } = json<Transcript>('hud.json');
  const c2s = messages.filter(m => m.dir === 'c2s').map(m => m.message as { type: string; id?: string; ids?: number[] });
  const states = messages.filter(m => m.dir === 's2c').map(m => m.message as ServerMessage).filter(m => m.type === 'snapshot' || m.type === 'delta' || m.type === 'start') as { type: string; hud?: import('../src/game/core').Hud }[];
  assert.ok(c2s.some(m => m.type === 'selection'), 'a selection context message');
  assert.ok(states.every(m => m.type === 'delta' || m.hud), 'start and snapshot always carry a hud');
  const huds = states.flatMap(m => m.hud ? [m.hud] : []);
  assert.ok(huds.some(h => h.card.kind === 'troops' && h.card.slots.some(slot => slot.id.startsWith('engagement') && slot.tooltip.body)), 'troop card');
  const keep = huds.filter(h => h.card.kind === 'keep').map(h => h.card.slots.find(slot => slot.id === 'upgradeKeep')!);
  assert.ok(keep.some(slot => !slot.enabled && /Need \d+ gold/.test(slot.reason ?? '')), 'Keep upgrade disabled for cost');
  assert.ok(keep.some(slot => slot.enabled), 'Keep upgrade enabled once affordable');
  const structure = huds.filter(h => h.card.kind === 'structure').flatMap(h => h.card.slots);
  assert.ok(structure.some(slot => slot.id === 'troop:footman' && slot.enabled) && structure.some(slot => slot.id.startsWith('troop:') && !slot.enabled), 'train slots, enabled and disabled');
  const train = c2s.filter(m => m.type === 'card' && m.id === 'troop:footman');
  assert.equal(train.length, 2);
  const results = messages.filter(m => m.dir === 's2c' && (m.message as { type: string }).type === 'actionResult').map(m => (m.message as unknown as { accepted: boolean }).accepted);
  // Two card commands, then (#152) a Rally Point set, refused, cleared, and Game Speed 2.
  assert.deepEqual(results, [true, true, true, false, true, true]);
  assert.ok(huds.some(h => h.rallyPoints?.length === 1 && !h.rallyPoints[0].keep), 'hud.rallyPoints after the Barracks rally point');
  const refusal = messages.find(m => m.dir === 's2c' && (m.message as { code?: string }).code === 'action-refused')?.message as { reason?: string } | undefined;
  assert.equal(refusal?.reason, 'unreachable');
  assert.ok(messages.some(m => m.dir === 's2c' && (m.message as { type: string; patch?: { s?: Record<string, unknown> } }).patch?.s?.gameSpeed === 2), 'gameSpeed in a delta');
  const selected = messages.find(m => m.dir === 'c2s' && (m.message as { type: string }).type === 'selection')!.message as { ids: number[] };
  assert.ok(selected.ids.includes(999_999), 'the transcript sends an unknown id on purpose');
});
