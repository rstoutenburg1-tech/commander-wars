import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, command, spawn, step, defaultSettings, type World } from '../src/game/core';
import { applyPatch, diff, quantize, SnapshotDecoder, SnapshotEncoder, type Json } from '../src/network/delta';

function aiMatch() {
  const settings = defaultSettings(); settings.slots.forEach(slot => { if (slot.controller !== 'closed') slot.controller = 'ai'; });
  const w = createWorld(settings); w.networked = true; return w;
}
const live = (w: World) => w.effects.filter(effect => effect.life > 1e-6).length;
function sameState(client: World, server: World) {
  const { effects: _a, map: clientMap, ...a } = client, { effects: _b, map: serverMap, ...b } = server;
  a.units = a.units.map(({ navigationRoute: _route, ...unit }) => unit);
  b.units = b.units.map(({ navigationRoute: _route, ...unit }) => unit);
  a.regiments = a.regiments.map(regiment => regiment.march ? { ...regiment, march: { ...regiment.march, points: [] } } : regiment);
  // These are server side only (#192): taken from the server alone, so a client that got one would differ.
  delete b.step;
  b.regiments = b.regiments.map(({ aiSituation: _situation, peak: _peak, redecide: _redecide, deferredSince: _deferred, pursuit: _pursuit, garrisoned: _garrisoned, garrisonThreatAt: _threat, ...regiment }) => regiment.march ? { ...regiment, march: { ...regiment.march, points: [] } } : regiment);
  a.movementGroups = a.movementGroups.map(group => ({ ...group, points: [] }));
  b.movementGroups = b.movementGroups.map(group => ({ ...group, points: [] }));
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

test('a client rebuilt from a full snapshot without route caches predicts the same march positions', () => {
  const source = createWorld(), encoder = new SnapshotEncoder(), authorityDecoder = new SnapshotDecoder(), client = new SnapshotDecoder();
  const server = source;
  server.aiEnabled = false;
  const troops = Array.from({ length: 8 }, (_, index) => spawn(server, 0, 'footman', {
    x: -28 - Math.floor(index / 4), z: (1.5 - index % 4) * 1.5,
  }, Math.floor(index / 4)));
  command(server, new Set(troops.map(unit => unit.id)), 'move', { x: 28, z: 0 }, undefined, [], 0);
  for (let tick = 0; tick < 30; tick++) step(server, 0.05);

  const seq = encoder.next(server), full = JSON.parse(encoder.full(server)) as Record<string, unknown>;
  const serializedUnits = full.units as Array<Record<string, unknown>>;
  assert.ok(serializedUnits.every(unit => !Object.hasOwn(unit, 'navigationRoute')), 'derived unit routes are omitted from the snapshot');
  assert.ok((full.regiments as Array<{ march?: { points?: unknown[] } }>).every(regiment => !regiment.march || regiment.march.points?.length === 0), 'regiment route points are omitted from the snapshot');
  assert.ok((full.movementGroups as Array<{ points?: unknown[] }>).every(group => group.points?.length === 0), 'selection group route points are omitted from the snapshot');
  const routeCaches = new Map(server.units.map(unit => [unit.id, structuredClone(unit.navigationRoute)]));
  const authority = authorityDecoder.full(full as Parameters<SnapshotDecoder['full']>[0], seq);
  for (const unit of authority.units) unit.navigationRoute = routeCaches.get(unit.id);
  for (let index = 0; index < authority.regiments.length; index++) {
    const sourceMarch = server.regiments[index].march;
    if (sourceMarch && authority.regiments[index].march) authority.regiments[index].march!.points = structuredClone(sourceMarch.points);
  }
  for (let index = 0; index < authority.movementGroups.length; index++) authority.movementGroups[index].points = structuredClone(server.movementGroups[index].points);
  client.full(full as Parameters<SnapshotDecoder['full']>[0], seq);
  for (let tick = 0; tick < 100; tick++) {
    step(authority, 0.05);
    step(client.world!, 0.05);
    assert.deepEqual(
      client.world!.units.map(unit => ({ id: unit.id, x: unit.x, z: unit.z })),
      authority.units.map(unit => ({ id: unit.id, x: unit.x, z: unit.z })),
      `prediction diverged at tick ${tick + 1}`,
    );
  }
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

// ADR 0014, "Agreed by the owner" 5: of the Behaviour state a client gets `behaviour`. `order` and `behaviourSince` go with it, because the client's movement prediction runs the same
// Behaviour loop and without them puts its own troops in the wrong place (#192). Nothing else of that state leaves the server.
test('of the Behaviour state only behaviour, order and behaviourSince reach a client, in a full snapshot and in deltas', () => {
  const server = aiMatch(), encoder = new SnapshotEncoder(), client = new SnapshotDecoder();
  const kept = ['behaviour', 'order', 'behaviourSince'], secret = ['aiSituation', 'peak', 'redecide', 'deferredSince', 'pursuit', 'garrisoned', 'garrisonThreatAt'];
  const seen = new Set<string>();
  const check = (sent: World) => {
    assert.ok(!('step' in sent), 'World.step');
    for (const r of sent.regiments) for (const key of Object.keys(r)) { assert.ok(!secret.includes(key), `Regiment.${key} was sent`); if (kept.includes(key)) seen.add(key); }
  };
  for (let t = 0; t < 40; t++) {
    step(server, server.balance.rules.tick);
    // Every field is set on the server, so that each is really left out and not only absent.
    Object.assign(server.regiments[t % 4], { peak: t + 1, redecide: true, deferredSince: t, pursuit: { from: { x: t, z: 0 }, spent: false }, garrisoned: [t], garrisonThreatAt: t, aiSituation: `${t}` });
    const seq = encoder.next(server), text = encoder.delta();
    if (!text) { const full = JSON.parse(encoder.full(server)); check(full); client.full(full, seq); continue; }
    assert.ok(!/"(step|aiSituation|peak|redecide|deferredSince|pursuit|garrisoned|garrisonThreatAt)"/.test(text), text.slice(0, 300));
    const message = JSON.parse(text); check(client.delta(seq, message.base, message.patch, message.fx)!);
  }
  assert.deepEqual([...seen].sort(), [...kept].sort());
});
