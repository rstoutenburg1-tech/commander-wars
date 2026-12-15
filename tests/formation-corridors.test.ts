import assert from 'node:assert/strict';
import test from 'node:test';
import { commandRegiment, createWorld, distance, routeOnMap, spawn, step, walkable, type Point, type Unit, type World } from '../src/game/core';
import { MAPS, terrainKindAt } from '../src/game/maps';
import { formationSlot, narrowSlots } from '../src/game/combat';
import { gateSide } from '../src/game/structures';
import { statsFor } from '../src/game/units';

// #119: a regiment on the march keeps ranks and files by unit radius, narrows to a column where the corridor is narrow
// (a gate opening, an 8 m bridge, a ford or a gap between cliffs), keeps its order while passing, and widens again on
// open ground. Nobody takes a long detour of their own, the pace is the slowest member's, and no place the formation
// takes up is on blocked ground.

const MAP = MAPS.default;
const SPACING = createWorld().balance.formations.line.spacing;
const NATURAL_WIDTH = 7 * SPACING; // eight files between centres

/** A point in the frame of a lane: `u` along it away from the map centre (diagonal lanes), `v` across it. Lane 3 runs along x = z. */
const lane3 = (u: number, v: number): Point => ({ x: (u + v) / Math.SQRT2, z: (u - v) / Math.SQRT2 });
function gateFrame(site: number) {
  const gate = MAP.gates[site], base = MAP.territories[site].base, length = Math.hypot(base.x - gate.x, base.z - gate.z);
  const along = { x: (base.x - gate.x) / length, z: (base.z - gate.z) / length }, across = { x: -along.z, z: along.x };
  return (u: number, v: number): Point => ({ x: gate.x + along.x * u + across.x * v, z: gate.z + along.z * u + across.z * v });
}

interface Crossing {
  name: string; width: number; start: Point; end: Point; heading: Point;
  /** Position along the way of the crossing's middle (metres from `start`) and the half length of ground it covers. */
  middle: number; half: number;
}
function quietWorld(site?: number) {
  const world = createWorld();
  world.aiEnabled = false;
  for (const player of world.players) player.production.interval = 0;
  world.units = [];
  world.structures = [];
  for (const gate of world.gates) { gate.mode = 'heldOpen'; gate.open = true; }
  if (site !== undefined) {
    const gate = world.gates.find(entry => entry.site === site)!;
    world.units = createWorld().units.filter(unit => unit.id === gate.id);
  }
  return world;
}
function formUp(world: World, team: number, kinds: readonly ('footman' | 'knight' | 'archer')[], start: Point, heading: Point) {
  const facing = Math.atan2(heading.x, heading.z), count = kinds.length;
  return kinds.map((kind, index) => {
    const slot = formationSlot('line', index, count, facing, world.balance);
    return spawn(world, team, kind, { x: start.x + slot.x, z: start.z + slot.z }, 0);
  });
}
const along = (heading: Point, from: Point, p: Point) => (p.x - from.x) * heading.x + (p.z - from.z) * heading.z;
const across = (heading: Point, from: Point, p: Point) => -(p.x - from.x) * heading.z + (p.z - from.z) * heading.x;
const extent = (values: number[]) => values.length ? Math.max(...values) - Math.min(...values) : 0;

interface Trace { maxExtentBefore: number; maxExtentInside: number; minExtentAfter: number; passedAt: number | undefined; arrivedAt: number | undefined; maxPath: number; blockedGoals: number; overlaps: number; positions: number[][] }
/** Marches a regiment from `start` to `end` through the crossing and records how wide it is before, inside and after it. */
function march(world: World, troops: Unit[], team: number, crossing: Crossing, seconds = 150): Trace {
  const direction = { x: crossing.end.x - crossing.start.x, z: crossing.end.z - crossing.start.z }, length = Math.hypot(direction.x, direction.z);
  const heading = { x: direction.x / length, z: direction.z / length };
  commandRegiment(world, team, 0, 'move', crossing.end);
  const origin = crossing.start, trace: Trace = { maxExtentBefore: 0, maxExtentInside: 0, minExtentAfter: Infinity, passedAt: undefined, arrivedAt: undefined, maxPath: 0, blockedGoals: 0, overlaps: 0, positions: [] };
  const travelled = new Map(troops.map(unit => [unit.id, 0])), last = new Map(troops.map(unit => [unit.id, { x: unit.x, z: unit.z }]));
  for (let tick = 0; tick < seconds * 20; tick++) {
    step(world, 0.05);
    for (const unit of troops) {
      travelled.set(unit.id, travelled.get(unit.id)! + distance(unit, last.get(unit.id)!));
      last.set(unit.id, { x: unit.x, z: unit.z });
      if (!walkable(unit.goal, world.map, world.structures, world.units)) trace.blockedGoals++;
    }
    for (const slot of Object.values(world.regiments.find(r => r.team === team && r.index === 0)!.march?.reformSlots ?? {})) {
      if (!walkable(slot, world.map, world.structures, world.units)) trace.blockedGoals++;
    }
    const sample = troops.map(unit => ({ a: along(heading, origin, unit), c: across(heading, origin, unit) }));
    const m = crossing.middle, h = crossing.half;
    // The body of the regiment on its way in: the units within one block depth before the crossing, while the head is in it.
    const head = Math.max(...sample.map(entry => entry.a));
    const inside = sample.filter(entry => Math.abs(entry.a - m) <= h), before = sample.filter(entry => entry.a < m - h && entry.a > m - h - 14);
    if (inside.length) {
      trace.maxExtentInside = Math.max(trace.maxExtentInside, extent(inside.map(entry => entry.c)));
      if (head < m + h + 4) trace.maxExtentBefore = Math.max(trace.maxExtentBefore, extent(before.map(entry => entry.c)));
    }
    if (trace.passedAt === undefined && sample.every(entry => entry.a > m + h)) trace.passedAt = world.time;
    if (trace.passedAt !== undefined && world.time - trace.passedAt > 40 && trace.minExtentAfter === Infinity) trace.minExtentAfter = extent(sample.map(entry => entry.c));
    if (trace.arrivedAt === undefined && troops.every(unit => distance(unit, unit.goal) < 1.5)) trace.arrivedAt = world.time;
    if (tick % 20 === 0) for (let a = 0; a < troops.length; a++) for (let b = a + 1; b < troops.length; b++) {
      if (distance(troops[a], troops[b]) < 0.85 * (statsFor(world, troops[a].kind).radius + statsFor(world, troops[b].kind).radius)) trace.overlaps++;
    }
    if (trace.arrivedAt !== undefined && trace.passedAt !== undefined && world.time - trace.passedAt > 40) break;
  }
  trace.maxPath = Math.max(...travelled.values());
  trace.positions = troops.map(unit => [unit.id, unit.x, unit.z]);
  return trace;
}
const routeLength = (from: Point, to: Point) => { const route = routeOnMap(from, to, MAP); return [from, ...route].reduce((sum, p, i, all) => sum + (i ? distance(all[i - 1], p) : 0), 0); };

function gateCrossing(site: number): { world: World; troops: Unit[]; crossing: Crossing } {
  const world = quietWorld(site), at = gateFrame(site);
  const start = at(-48, 0), end = MAP.territories[site].regimentAnchor;
  const heading = { x: (end.x - start.x) / distance(start, end), z: (end.z - start.z) / distance(start, end) };
  const troops = formUp(world, site, Array(40).fill('footman'), start, heading);
  return { world, troops, crossing: { name: `gate of Territory ${site}`, width: 10, start, end, heading, middle: 48, half: 6 } };
}
function laneCrossing(v: number, name: string, width: number): { world: World; troops: Unit[]; crossing: Crossing } {
  const world = quietWorld(), start = lane3(152, v), end = lane3(95, v), heading = { x: (end.x - start.x) / distance(start, end), z: (end.z - start.z) / distance(start, end) };
  const troops = formUp(world, 3, Array(40).fill('footman'), start, heading);
  // The crossing lies where the lane meets the water, 133 m from the centre.
  return { world, troops, crossing: { name, width, start, end, heading, middle: 152 - 133, half: 10 } };
}

for (const site of [0, 2]) {
  test(`a regiment ordered through the Gate of Territory ${site} passes as a column no wider than the opening and re-forms beyond it`, () => {
    const { world, troops, crossing } = gateCrossing(site);
    const trace = march(world, troops, site, crossing);
    assert.notEqual(trace.passedAt, undefined, 'the regiment never got through the gate');
    assert.ok(trace.passedAt! < 100, `took ${trace.passedAt!.toFixed(0)} s to pass`);
    assert.ok(trace.maxExtentInside <= crossing.width, `${trace.maxExtentInside.toFixed(1)} m abreast inside a ${crossing.width} m opening`);
    assert.ok(trace.maxExtentBefore <= crossing.width + 1, `${trace.maxExtentBefore.toFixed(1)} m wide in front of the opening: the line did not narrow to a column`);
    assert.ok(trace.minExtentAfter >= NATURAL_WIDTH * 0.85, `only ${trace.minExtentAfter.toFixed(1)} m wide 40 s after passing: the line did not widen again`);
    assert.equal(trace.blockedGoals, 0, 'a formation place or destination slot lay on blocked ground');
    assert.equal(trace.overlaps, 0, 'soldiers overlapped');
    assert.notEqual(trace.arrivedAt, undefined, 'the regiment did not re-form at its destination');
    const direct = routeLength(crossing.start, crossing.end);
    assert.ok(trace.maxPath <= direct * 1.3 + 25, `a soldier walked ${trace.maxPath.toFixed(0)} m for a ${direct.toFixed(0)} m route: a detour`);
  });
}

test('a regiment crossing an 8 m bridge passes as a column and re-forms on the far bank', () => {
  const { world, troops, crossing } = laneCrossing(22, 'bridge', 8);
  assert.equal(terrainKindAt(MAP, lane3(133, 22).x, lane3(133, 22).z), 'bridge');
  const trace = march(world, troops, 3, crossing);
  assert.notEqual(trace.passedAt, undefined, 'the regiment never got over the bridge');
  assert.ok(trace.maxExtentInside <= crossing.width + 0.5, `${trace.maxExtentInside.toFixed(1)} m abreast on an 8 m bridge`);
  assert.ok(trace.minExtentAfter >= NATURAL_WIDTH * 0.85, `only ${trace.minExtentAfter.toFixed(1)} m wide after the bridge`);
  assert.equal(trace.blockedGoals, 0);
  assert.equal(trace.overlaps, 0);
  assert.notEqual(trace.arrivedAt, undefined, 'the regiment did not re-form at its destination');
  assert.ok(trace.maxPath <= routeLength(crossing.start, crossing.end) * 1.3 + 25, `a soldier walked ${trace.maxPath.toFixed(0)} m`);
});

test('a regiment crossing the 24 m ford keeps its formation and gets over without detours', () => {
  const { world, troops, crossing } = laneCrossing(0, 'ford', 24);
  assert.equal(terrainKindAt(MAP, lane3(133, 0).x, lane3(133, 0).z), 'ford');
  const trace = march(world, troops, 3, crossing);
  assert.notEqual(trace.passedAt, undefined, 'the regiment never got over the ford');
  assert.ok(trace.maxExtentInside <= crossing.width, `${trace.maxExtentInside.toFixed(1)} m abreast in a 24 m ford`);
  assert.ok(trace.minExtentAfter >= NATURAL_WIDTH * 0.85, `only ${trace.minExtentAfter.toFixed(1)} m wide after the ford`);
  assert.equal(trace.blockedGoals, 0);
  assert.equal(trace.overlaps, 0);
  assert.notEqual(trace.arrivedAt, undefined);
  assert.ok(trace.maxPath <= routeLength(crossing.start, crossing.end) * 1.3 + 25, `a soldier walked ${trace.maxPath.toFixed(0)} m`);
});

test('the order is kept through a narrow crossing: soldiers who led the line still lead the column', () => {
  const { world, troops, crossing } = gateCrossing(1);
  const rank = (unit: Unit) => along(crossing.heading, crossing.start, unit);
  const initial = [...troops].sort((a, b) => rank(b) - rank(a) || a.id - b.id), frontTen = new Set(initial.slice(0, 10).map(unit => unit.id));
  commandRegiment(world, 1, 0, 'move', crossing.end);
  let checked = false;
  for (let tick = 0; tick < 100 * 20 && !checked; tick++) {
    step(world, 0.05);
    const inGate = troops.filter(unit => Math.abs(gateSide(1, unit, world.map)) < 4);
    if (inGate.length >= 6) {
      // The first soldiers through are the front rank's, not the rear's.
      const nearest = [...troops].sort((a, b) => rank(b) - rank(a)).slice(0, 8);
      assert.ok(nearest.filter(unit => frontTen.has(unit.id)).length >= 5, 'the rear of the line overtook its front inside the gate');
      checked = true;
    }
  }
  assert.ok(checked, 'nobody reached the gate');
});

test('slots narrowed for a corridor are distinct, spaced by the formation spacing and keep every rank in order', () => {
  const world = createWorld();
  const troops = Array.from({ length: 40 }, (_, index) => spawn(world, 0, index < 30 ? 'footman' : 'archer', { x: index, z: 0 }, 0));
  const natural = new Map(troops.map((unit, index) => [unit.id, formationSlot('line', index, 40, 0, world.balance)]));
  for (const files of [8, 6, 5, 4, 3, 2, 1]) {
    const slots = narrowSlots(natural, files, SPACING), points = [...slots.values()];
    assert.equal(slots.size, 40);
    for (let a = 0; a < points.length; a++) for (let b = a + 1; b < points.length; b++) assert.ok(distance(points[a], points[b]) >= SPACING - 1e-6, `${files} files: two places ${distance(points[a], points[b]).toFixed(2)} m apart`);
    assert.ok(Math.max(...points.map(p => Math.abs(p.x))) * 2 <= (Math.min(files, 8) - 1) * SPACING + 1e-6, `${files} files: wider than ${files} files`);
    // A soldier never moves in front of one who was in front in the natural formation.
    const order = [...natural].sort((a, b) => b[1].z - a[1].z || a[1].x - b[1].x);
    for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) {
      if (order[i][1].z - order[j][1].z > SPACING * 0.5) assert.ok(slots.get(order[i][0])!.z >= slots.get(order[j][0])!.z - 1e-6, `${files} files: a rear-rank soldier was placed in front of a front-rank one`);
    }
  }
});

test('a mixed regiment keeps the pace of its slowest member: knights do not run ahead of the footmen', () => {
  const world = quietWorld(), start = { x: -90, z: -30 }, end = { x: 30, z: -30 }, heading = { x: 1, z: 0 };
  const troops = formUp(world, 0, Array.from({ length: 40 }, (_, index) => index % 2 ? 'knight' : 'footman'), start, heading);
  commandRegiment(world, 0, 0, 'move', end);
  for (let tick = 0; tick < 20 * 20; tick++) step(world, 0.05);
  const knights = troops.filter(unit => unit.kind === 'knight'), footmen = troops.filter(unit => unit.kind === 'footman');
  const front = (units: Unit[]) => units.reduce((sum, unit) => sum + unit.x, 0) / units.length;
  assert.ok(front(knights) - front(footmen) < 6, `knights ${(front(knights) - front(footmen)).toFixed(1)} m ahead of the footmen`);
  const speed = statsFor(world, 'footman').speed * world.balance.formations.line.speed;
  assert.ok(front(footmen) - (start.x - 3) <= speed * 20 + 2, 'the regiment outran its slowest member');
});

test('a regiment marched through a gate is deterministic, and a cloned World predicts it', () => {
  const run = () => { const { world, troops, crossing } = gateCrossing(0); commandRegiment(world, 0, 0, 'move', crossing.end); for (let tick = 0; tick < 40 * 20; tick++) step(world, 0.05); return { world, troops }; };
  const first = run(), second = run();
  const positions = (world: World) => world.units.map(unit => [unit.id, unit.x, unit.z]);
  assert.deepEqual(positions(first.world), positions(second.world));
  const predicted = structuredClone(first.world);
  for (let tick = 0; tick < 100; tick++) { step(first.world, 0.05); step(predicted, 0.05); }
  assert.deepEqual(positions(predicted), positions(first.world));
});
