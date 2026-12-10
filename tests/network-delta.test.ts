import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/game/world';
import { step } from '../src/game/simulation';
import { defaultSettings } from '../src/game/match';
import { applyPatch, diff, quantize, SnapshotDecoder, SnapshotEncoder, type Json } from '../src/network/delta';
import type { World } from '../src/game/types';

function aiMatch() {
  const settings = defaultSettings(); settings.slots.forEach(slot => { if (slot.controller !== 'closed') slot.controller = 'ai'; });
  const w = createWorld(settings); w.networked = true; return w;
}
const live = (w: World) => w.effects.filter(effect => effect.life > 1e-6).length;
function sameState(client: World, server: World) {
  const { effects: _a, map: clientMap, ...a } = client, { effects: _b, map: serverMap, ...b } = server;
  assert.deepEqual(JSON.parse(JSON.stringify(a)), quantize(b));
  assert.deepEqual(clientMap, serverMap, 'both worlds resolve the same local Map definition');
  assert.equal(live(client), live(server), 'effects arrive once and age like the simulation');
}

test('patches add, change, remove and reorder id-keyed and positional entries', () => {
  const before = quantize({ units: [{ id: 1, x: 1 }, { id: 2, x: 2 }, { id: 3, x: 3 }], regiments: [{ a: 1 }, { a: 2 }], tag: 'x', gone: 1 });
  const after = quantize({ units: [{ id: 3, x: 3.25 }, { id: 1, x: 1 }, { id: 4, x: 4 }], regiments: [{ a: 1 }, { a: 5, b: [1, 2] }], tag: 'y' });
  const patch = diff(before, after)!;
  assert.deepEqual(applyPatch(structuredClone(before) as Json, patch), after);
  assert.equal(diff(after, structuredClone(after)), undefined, 'nothing changed: no patch');
  assert.ok(!JSON.stringify(patch).includes('"id":1'), 'unchanged entries are not resent');
});

test('numbers are rounded on the wire, but exact timing fields and -0 are handled', () => {
  assert.deepEqual(quantize({ x: 1.23456, z: -0.0001, time: 1.23456, life: 0.123456, n: 7, nested: [{ y: 2.0004 }] }),
    { x: 1.235, z: 0, time: 1.23456, life: 0.123456, n: 7, nested: [{ y: 2 }] });
  assert.ok(Object.is(quantize(-0.0001), 0));
});

test('full snapshots and deltas omit Balance tables and keep only the settings name', () => {
  const server = createWorld(), encoder = new SnapshotEncoder();
  encoder.next(server);
  const full = JSON.parse(encoder.full(server)) as Record<string, unknown>;
  assert.equal(Object.hasOwn(full, 'balance'), false);
  assert.equal(Object.hasOwn(full, 'map'), false);
  assert.equal((full.settings as { balance?: string }).balance, 'default');
  assert.equal((full.settings as { map?: string }).map, 'default');
  server.balance.stats.footman.damage++;
  encoder.next(server);
  const delta = encoder.delta()!;
  assert.equal(delta.includes('"balance"'), false);
  assert.equal(delta.includes('"stats"'), false);
});

test('generic ability aura timers survive full snapshots and delta updates', () => {
  const server = createWorld(), encoder = new SnapshotEncoder(), client = new SnapshotDecoder();
  server.players[0].auraTimers.rally = 12.34567;
  const sequence = encoder.next(server);
  client.full(JSON.parse(encoder.full(server)), sequence);
  assert.equal(client.world!.players[0].auraTimers.rally, 12.346);
  server.players[0].auraTimers['fixture-aura'] = 18.125;
  const nextSequence = encoder.next(server), update = JSON.parse(encoder.delta()!);
  assert.ok(client.delta(nextSequence, update.base, update.patch, update.fx));
  assert.equal(client.world!.players[0].auraTimers['fixture-aura'], 18.125);
});

test('deltas rebuild the authoritative world tick by tick through a long AI battle', () => {
  const server = aiMatch(), encoder = new SnapshotEncoder(), client = new SnapshotDecoder();
  let fullBytes = 0, fullSamples = 0, deltaBytes = 0, deltas = 0;
  while (server.time < 240) {
    step(server, server.balance.rules.tick);
    const seq = encoder.next(server), delta = encoder.delta();
    if (!delta) { client.full(JSON.parse(encoder.full(server)), seq); continue; }
    const message = JSON.parse(delta);
    assert.ok(client.delta(seq, message.base, message.patch, message.fx));
    deltaBytes += delta.length; deltas++;
    if (deltas % 20 === 0) { fullBytes += encoder.full(server).length; fullSamples++; }
    if (deltas % 100 === 0) sameState(client.world!, server);
  }
  sameState(client.world!, server);
  const averageDelta = deltaBytes / deltas, averageFull = fullBytes / fullSamples;
  assert.ok(averageDelta * 5 < averageFull, `deltas are much smaller than full snapshots (${averageDelta.toFixed(0)} vs ${averageFull.toFixed(0)} bytes)`);
});

test('a delta that skips state is refused so the client can resync, and a full snapshot recovers', () => {
  const server = aiMatch(), encoder = new SnapshotEncoder(), client = new SnapshotDecoder();
  step(server, server.balance.rules.tick); const first = encoder.next(server); client.full(JSON.parse(encoder.full(server)), first);
  for (let i = 0; i < 3; i++) { step(server, server.balance.rules.tick); encoder.next(server); }
  const skipped = JSON.parse(encoder.delta()!);
  assert.equal(client.delta(encoder.seq, skipped.base, skipped.patch, skipped.fx), undefined, 'base 3 does not build on state 1');
  client.full(JSON.parse(encoder.full(server)), encoder.seq);
  step(server, server.balance.rules.tick); encoder.next(server);
  const next = JSON.parse(encoder.delta()!);
  assert.ok(client.delta(encoder.seq, next.base, next.patch, next.fx));
  sameState(client.world!, server);
});
