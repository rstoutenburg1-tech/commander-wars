import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, commandRegiment, createWorld, distance, route, spawn, step, type Point, type Unit, type World } from '../src/game/core';
import { MAPS } from '../src/game/maps';
import { statsFor, type TroopKind } from '../src/game/units';
import { startPlaces, STARTS, type Start } from './fixtures/places';

// ADR 0015: a group has no formation. Every soldier walks at his own speed, the shortest way, to a spot of his own near the ordered point, and stands there.

const DT = 0.05, MAP = MAPS.default;
const run = (w: World, seconds: number, each?: () => boolean | void) => { for (let i = 0; i < seconds / DT; i++) { step(w, DT); if (each?.()) return i * DT; } return undefined; };
const centre = (men: readonly Unit[]) => ({ x: men.reduce((s, u) => s + u.x, 0) / men.length, z: men.reduce((s, u) => s + u.z, 0) / men.length });
const at = (men: readonly Unit[]) => new Map(men.map(u => [u.id, { x: u.x, z: u.z }]));

function field(kinds: readonly TroopKind[], count: number, start: Start | 'scattered', from: Point = { x: -40, z: -20 }, team = 0) {
  const w = createWorld();
  w.aiEnabled = false;
  for (const p of w.players) p.production.interval = 0;
  w.units = []; w.structures = [];
  const places = start === 'scattered' ? Array.from({ length: count }, (_, i) => ({ x: (i * 7919 % 97 / 97 - 0.5) * 20, z: (i * 104729 % 89 / 89 - 0.5) * 20 })) : startPlaces(start, count);
  const men = places.map((p, i) => spawn(w, team, kinds[i % kinds.length], { x: from.x + p.x, z: from.z + p.z }, 0));
  commandRegiment(w, team, 0, 'hold');
  run(w, 1);
  return { w, men };
}
/** The largest overlap of two bodies, as a share of the sum of their radii. */
function overlap(w: World, men: readonly Unit[]) {
  let worst = 0;
  for (let i = 0; i < men.length; i++) for (let j = i + 1; j < men.length; j++) worst = Math.max(worst, 1 - distance(men[i], men[j]) / (statsFor(w, men[i].kind).radius + statsFor(w, men[j].kind).radius));
  return worst;
}

const groups: { name: string; kinds: TroopKind[]; count: number; start: Start | 'scattered' }[] = [
  ...STARTS.map(start => ({ name: `36 footmen, ${start}`, kinds: ['footman'] as TroopKind[], count: 36, start })),
  { name: '36 footmen, scattered', kinds: ['footman'], count: 36, start: 'scattered' },
  { name: '30 footmen, archers and knights, scattered', kinds: ['footman', 'archer', 'knight'], count: 30, start: 'scattered' },
];
for (const { name, kinds, count, start } of groups) for (const about of [false, true]) {
  test(`${name}${about ? ', turned about' : ''}: a Move is walked at full speed and by the straight way, and then everybody stands`, t => {
    const { w, men } = field(kinds, count, start);
    if (about) { commandRegiment(w, 0, 0, 'move', { x: -40, z: 25 }); run(w, 30); }
    const from = at(men), z = centre(men).z, goal = { x: -40, z: z > 0 ? z - 40 : z + 40 }, walked = new Map<number, number>();
    let before = at(men);
    const count5 = () => { for (const u of men) walked.set(u.id, (walked.get(u.id) ?? 0) + distance(u, before.get(u.id)!)); before = at(men); };
    commandRegiment(w, 0, 0, 'move', goal);
    run(w, 5, count5);
    const speed = men.reduce((sum, u) => sum + walked.get(u.id)! / 5 / u.speed, 0) / men.length;
    run(w, 30, count5);
    const way = men.reduce((sum, u) => sum + walked.get(u.id)!, 0), straight = men.reduce((sum, u) => sum + distance(u, from.get(u.id)!), 0);
    t.diagnostic(`${(speed * 100).toFixed(0)}% of the walking speed over 5 s, ${(way / straight).toFixed(3)} x the straight way`);
    assert.ok(speed >= 0.9, `${(speed * 100).toFixed(0)}% of the walking speed`);
    assert.ok(way <= 1.15 * straight, `${(way / straight).toFixed(2)} x the straight way`);
    // They stand round the point, clear of one another, and stay where they are.
    assert.ok(distance(centre(men), goal) < 1.5);
    assert.ok(men.every(u => distance(u, goal) < 12), 'a clump, not a line');
    assert.ok(overlap(w, men) <= 0.1, `bodies overlap by ${overlap(w, men).toFixed(2)}`);
    const placed = at(men);
    run(w, 10, () => { for (const u of men) assert.ok(distance(u, placed.get(u.id)!) <= 0.3, `soldier ${u.id} moved after he had arrived`); });
  });
}

test('men keep their places among each other: a group that is together walks side by side', () => {
  const { w, men } = field(['footman'], 24, 'broad'), rel = (u: Unit) => { const c = centre(men); return { x: u.x - c.x, z: u.z - c.z }; }, before = new Map(men.map(u => [u.id, rel(u)]));
  commandRegiment(w, 0, 0, 'move', { x: 10, z: 20 });
  run(w, 45);
  for (const u of men) assert.ok(distance(rel(u), before.get(u.id)!) < 4.5, `soldier ${u.id} changed places by ${distance(rel(u), before.get(u.id)!).toFixed(1)} m`);
});

test('a new order on the way takes effect on the next step, and a facing and a width in an order are ignored', () => {
  const { w, men } = field(['footman'], 20, 'broad');
  commandRegiment(w, 0, 0, 'move', { x: -40, z: 40 });
  run(w, 4);
  const twin = structuredClone(w), before = at(men);
  const order = { type: 'order', ids: [], regiments: [0], order: 'move', point: { x: 10, z: -20 } };
  assert.equal(applyAction(w, 0, order), true);
  assert.equal(applyAction(twin, 0, { ...order, facing: 1, width: 4 }), true, 'an old client may still send them');
  step(w, DT); step(twin, DT);
  for (const u of men) assert.ok(u.x > before.get(u.id)!.x + 0.02, `soldier ${u.id} did not turn to the new point`);
  run(w, 5); run(twin, 5);
  assert.deepEqual(twin.units.map(u => [u.id, u.x, u.z]), w.units.map(u => [u.id, u.x, u.z]));
});

test('a standing friend steps aside for one who walks by, and does not walk back', () => {
  const { w, men } = field(['footman'], 1, 'broad', { x: 0, z: -20 }), [stander] = men;
  const walker = spawn(w, 0, 'footman', { x: 0.1, z: -30 }, 1);
  commandRegiment(w, 0, 1, 'move', { x: 0, z: -5 });
  run(w, 14);
  assert.ok(distance(walker, { x: 0, z: -5 }) < 1.5, 'the walker is through');
  const aside = distance(stander, { x: 0, z: -20 });
  assert.ok(aside > 0.3 && aside < 2.5, `stepped ${aside.toFixed(1)} m aside`);
  const stood = { x: stander.x, z: stander.z };
  run(w, 5);
  assert.ok(distance(stander, stood) < 0.05, 'he stays there');
});

test('two groups that meet head on pass each other', () => {
  const { w, men } = field(['footman'], 16, 'broad', { x: -30, z: -25 }), others = startPlaces('broad', 16, Math.PI).map(p => spawn(w, 0, 'footman', { x: -30 + p.x, z: 15 + p.z }, 1));
  commandRegiment(w, 0, 0, 'move', { x: -30, z: 20 });
  commandRegiment(w, 0, 1, 'move', { x: -30, z: -30 });
  // The way is about 47 m, 20 s for a footman.
  run(w, 20 * 1.5);
  assert.ok([...men, ...others].every(u => distance(u, u.goal) <= 0.2), `${[...men, ...others].filter(u => distance(u, u.goal) > 0.2).length} are still on the way`);
});

// ---- Narrow places ----

/** Seconds a queue of `count` men takes through an opening once the first is there: rows of as many as fit side by side, a body apart. */
const queue = (w: World, kind: TroopKind, count: number, width: number) => { const { radius, speed } = statsFor(w, kind), body = 2.2 * radius; return (Math.ceil(count / (Math.floor((width - 2 * radius) / body) + 1)) - 1) * body / speed; };
function through(w: World, men: Unit[], team: number, to: Point, mid: Point, dir: Point, width: number) {
  const beyond = (u: Unit) => (u.x - mid.x) * dir.x + (u.z - mid.z) * dir.z > 1, exit = { x: mid.x + dir.x, z: mid.z + dir.z };
  const alone = Math.max(...men.map(u => { const way = [u, ...route(u, exit, w.map, w.structures, w.units)]; return way.slice(1).reduce((sum, p, i) => sum + distance(way[i], p), 0) / u.speed; }));
  const limit = 1.5 * (alone + queue(w, men[0].kind as TroopKind, men.length, width));
  commandRegiment(w, team, 0, 'move', to);
  const last = run(w, limit, () => men.every(beyond));
  assert.ok(last !== undefined, `${men.filter(u => !beyond(u)).length} men are not through after ${limit.toFixed(1)} s (alone ${alone.toFixed(1)} s)`);
  run(w, 25);
  assert.ok(men.every(u => distance(u, u.goal) <= 0.2), 'everybody arrives, nobody is stuck');
}
for (const kind of ['footman', 'knight'] as const) for (const site of [0, 1]) {
  test(`36 ${kind === 'knight' ? 'knights' : 'footmen'} pass the Gate of Territory ${site} without a jam`, () => {
    const gate = MAP.gates[site], base = MAP.territories[site].base, length = distance(gate, base), dir = { x: (base.x - gate.x) / length, z: (base.z - gate.z) / length };
    const { w, men } = field([kind], 36, 'scattered', { x: gate.x - dir.x * 40, z: gate.z - dir.z * 40 }, site);
    w.units.push(createWorld().units.find(u => u.kind === 'gate' && u.team === site)!);
    through(w, men, site, { x: gate.x + dir.x * 22, z: gate.z + dir.z * 22 }, gate, dir, 10);
  });
}
// The default Map has no bridge (#141): two ravines leave a deck of this width between them.
for (const [kind, width] of [['footman', 8], ['footman', 4], ['knight', 8]] as const) {
  test(`36 ${kind === 'knight' ? 'knights' : 'footmen'} pass a bridge ${width} m wide and 24 m long without a jam`, () => {
    const { w, men } = field([kind], 36, 'scattered', { x: -6, z: -34 }), h = width / 2;
    w.map = structuredClone(w.map);
    w.map.ravines = [...w.map.ravines!, [{ x: -49, z: -12 }, { x: -h, z: -12 }, { x: -h, z: 12 }, { x: -49, z: 12 }], [{ x: h, z: -12 }, { x: 49, z: -12 }, { x: 49, z: 12 }, { x: h, z: 12 }]];
    through(w, men, 0, { x: 8, z: 34 }, { x: 0, z: 12 }, { x: 0, z: 1 }, width);
  });
}
