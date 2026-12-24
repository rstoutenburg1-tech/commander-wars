import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorld, home, spawn, step, type Gate, type Point, type World } from '../src/game/core';
import { gateGeometry, gateLineWidth, gateOpeningHalf, mapGate, MAPS } from '../src/game/maps';
import { blockingGate, gateInTheWay, sideOfGate, stepGates, teamGates } from '../src/game/structures';
import { quantize, SnapshotDecoder, SnapshotEncoder } from '../src/network/delta';

const SITES = [0, 1, 2, 3];
const FIELDS = ['x', 'z', 'facing', 'openingHalf', 'lineHalf', 'passageHalf'] as const;
const geometry = (g: Gate) => Object.fromEntries(FIELDS.map(field => [field, g[field]]));

test('every Gate of the default Map carries what the Map lookups give', () => {
  const w = createWorld(), map = w.map;
  for (const site of SITES) {
    const gate = w.gates.find(g => g.site === site)!, on = mapGate(map, site), line = gateLineWidth(map, site) / 2, opening = gateOpeningHalf(map, site);
    assert.deepEqual(geometry(gate), {
      x: on.x, z: on.z, facing: on.facingDegrees * Math.PI / 180,
      openingHalf: opening ?? line + 1.5, lineHalf: line + 1.5, passageHalf: opening ?? line,
    });
    const unit = w.units.find(u => u.id === gate.id)!;
    assert.deepEqual([unit.x, unit.z, unit.facing], [gate.x, gate.z, gate.facing]);
  }
});

test('a Map without gate walls takes the whole lane as the gate line', () => {
  const map = { ...MAPS.default, fortifications: undefined }, line = gateLineWidth(map, 0) / 2, g = gateGeometry(map, 0);
  assert.deepEqual([g.openingHalf, g.lineHalf, g.passageHalf], [line + 1.5, line + 1.5, line]);
});

/** A point in a Gate's own frame: `ahead` metres the way it faces, `across` metres along its line. */
const at = (g: Gate, ahead: number, across = 0): Point => ({
  x: g.x + Math.sin(g.facing) * ahead + Math.cos(g.facing) * across,
  z: g.z + Math.cos(g.facing) * ahead - Math.sin(g.facing) * across,
});

test('a second Gate of a team works from its own place and angle, and leaves the first alone', () => {
  const w = createWorld();
  w.aiEnabled = false;
  const first = w.gates.find(g => g.site === 0)!, before = geometry(first);
  const unit = spawn(w, 0, 'gate', { x: 0, z: 40 });
  unit.facing = 1.1;
  const second: Gate = { id: unit.id, site: 0, owner: 0, mode: 'auto', open: false, tower: false, towerRemaining: 0, garrison: [], x: unit.x, z: unit.z, facing: unit.facing, openingHalf: 4, lineHalf: 9, passageHalf: 4 };
  w.gates.push(second);
  w.units = w.units.filter(u => u.id === unit.id || u.id === first.id);
  assert.deepEqual(teamGates(w, 0), [first, second]);

  const stopped = (a: Point, b: Point) => blockingGate(w, a, b)?.id;
  assert.equal(stopped(at(second, 2), at(second, -2)), unit.id, 'a step through the opening');
  assert.equal(stopped(at(second, 2, 6), at(second, -2, 6)), undefined, 'a step past the opening');
  assert.equal(gateInTheWay(w, at(second, 2, 6), at(second, -2, 6))?.id, unit.id, 'a shot across the line');
  assert.equal(gateInTheWay(w, at(second, 2, 11), at(second, -2, 11)), undefined, 'a shot past the line');
  assert.equal(gateInTheWay(w, at(second, 2), at(second, 6)), undefined, 'a shot on one side');
  assert.equal(stopped(at(first, 2), at(first, -2)), first.id, 'the first Gate still stops at its own place');

  const enemy = spawn(w, 1, 'footman', at(second, 3), 0);
  stepGates(w, w.balance.rules.tick);
  assert.equal(second.open, false, 'an enemy does not open it');
  w.units = w.units.filter(u => u.id !== enemy.id);
  spawn(w, 0, 'footman', at(second, 1), 0);
  stepGates(w, w.balance.rules.tick);
  assert.equal(second.open, true, 'its owner\'s troop opens it');
  assert.equal(stopped(at(second, 2), at(second, -2)), undefined);
  assert.equal(first.open, false);
  assert.deepEqual(geometry(first), before);
  assert.ok(sideOfGate(second, at(second, 3)) > 0 && sideOfGate(second, at(second, -3)) < 0);
});

/** The client holds these at the precision of the wire, like every other number it is sent. */
function sameGeometry(client: World, server: World) {
  assert.deepEqual(client.gates.map(geometry), quantize(server.gates.map(geometry)));
}

test('a decoded World has the server\'s Gate geometry, and the wire does not carry it', () => {
  const server = createWorld(), encoder = new SnapshotEncoder(), decoder = new SnapshotDecoder();
  encoder.next(server);
  const full = encoder.full(server);
  for (const field of FIELDS) assert.equal(Object.hasOwn(JSON.parse(full).gates[0], field), false, field);
  assert.doesNotMatch(full, /openingHalf|lineHalf|passageHalf/);
  sameGeometry(decoder.full(JSON.parse(full), encoder.seq), server);

  const apply = () => {
    encoder.next(server);
    const text = encoder.delta()!, delta = JSON.parse(text);
    assert.doesNotMatch(text, /openingHalf|lineHalf|passageHalf/);
    const client = decoder.delta(encoder.seq, delta.base, delta.patch, delta.fx)!;
    sameGeometry(client, server);
  };
  step(server, server.balance.rules.tick);
  apply();
  // A rebuilt Gate has a new id, so the delta sends the whole entry again.
  const gate = server.gates[0], unit = spawn(server, 0, 'gate', { x: gate.x, z: gate.z });
  server.units = server.units.filter(u => u.id !== gate.id);
  gate.id = unit.id;
  apply();
});

test('home is the Territory\'s points for every team in a classic match', () => {
  const w = createWorld();
  for (const team of SITES) {
    const { base, rally, retreat, heroSpawn } = w.map.territories[team], own = home(w, team);
    assert.deepEqual({ base: own.base, rally: own.rally, retreat: own.retreat, heroSpawn: own.heroSpawn }, { base, rally, retreat, heroSpawn });
  }
});
