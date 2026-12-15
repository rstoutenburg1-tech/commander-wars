import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, createWorld, distance, spawn, step, type Point, type Regiment, type Unit, type World } from '../src/game/core';
import { cachedRegimentSlots, damageUnit, FORMATIONS, formationFiles, regimentTroops, troopFormationSlots, type Formation } from '../src/game/combat';
import { commandCard } from '../src/game/core';
import { statsFor } from '../src/game/units';
import { gateSide } from '../src/game/structures';

// #132: regiments hold their shape. Each soldier keeps a fixed slot for the life of the formation, the block moves at the
// pace of its slowest living soldier, forms while it walks, and dresses into exact slots facing the ordered way at the end.
// Column is the fourth formation: narrow, fastest on the march, no frontal protection, the worst flank damage.

/** Open ground (no cliffs, water or Structures within 14 m of the line): 150 m due east along z = -40 from x = -100. */
const START: Point = { x: -100, z: -40 }, END: Point = { x: 50, z: -40 }, EAST = Math.PI / 2, SEAT = 3;
const MIXED = [...Array(16).fill('footman'), ...Array(8).fill('archer')] as ('footman' | 'archer' | 'knight')[];
const TICK = 0.05;

function quietWorld() {
  const world = createWorld();
  world.aiEnabled = false;
  for (const player of world.players) { player.production.interval = 0; player.autoTracking = false; }
  world.units = []; world.structures = [];
  for (const gate of world.gates) { gate.mode = 'heldOpen'; gate.open = true; }
  return world;
}
const regimentOf = (world: World) => world.regiments.find(entry => entry.team === SEAT && entry.index === 0)!;

/** A regiment standing formed at `start` facing east, or scattered about it when `scatter` is set (deterministic jitter). */
function formedRegiment(formation: Formation, kinds: readonly ('footman' | 'archer' | 'knight')[], options: { scatter?: number; start?: Point; world?: World } = {}) {
  const world = options.world ?? quietWorld(), start = options.start ?? START, regiment = regimentOf(world);
  regiment.formation = formation;
  const troops = kinds.map(kind => spawn(world, SEAT, kind, { ...start }, 0));
  const slots = troopFormationSlots(formation, troops, EAST, world.balance);
  troops.forEach((unit, index) => {
    const slot = slots.get(unit.id)!, jitter = options.scatter ?? 0;
    // A fixed pseudo-random scatter: the same on every run.
    const dx = jitter * (Math.sin(index * 12.9898) * 2), dz = jitter * (Math.cos(index * 78.233) * 2);
    unit.x = start.x + slot.x + dx; unit.z = start.z + slot.z + dz; unit.goal = { x: unit.x, z: unit.z };
  });
  regiment.anchor = { x: troops.reduce((s, u) => s + u.x, 0) / troops.length, z: troops.reduce((s, u) => s + u.z, 0) / troops.length };
  return { world, regiment, troops };
}
const order = (world: World, troops: readonly Unit[], point: Point, extra: { facing?: number; width?: number } = {}) =>
  assert.equal(applyAction(world, SEAT, { type: 'order', ids: troops.map(u => u.id), regiments: [0], order: 'move', point, ...extra }), true);

/** Absolute slot of every soldier: the regiment's goal plus its slot offset (the ordered facing and width). */
function destinationSlots(world: World, regiment: Regiment) {
  const troops = regimentTroops(world, regiment), offsets = cachedRegimentSlots(regiment, troops, world.balance);
  return new Map(troops.map(unit => [unit.id, { x: regiment.goal.x + offsets.get(unit.id)!.x, z: regiment.goal.z + offsets.get(unit.id)!.z }]));
}
/** How far each soldier is from its place in the block, ignoring where the block is: positions about the middle against slots about the middle. */
function shapeError(world: World, regiment: Regiment) {
  const troops = regimentTroops(world, regiment), offsets = cachedRegimentSlots(regiment, troops, world.balance), n = troops.length;
  const cx = troops.reduce((s, u) => s + u.x, 0) / n, cz = troops.reduce((s, u) => s + u.z, 0) / n;
  const sx = troops.reduce((s, u) => s + offsets.get(u.id)!.x, 0) / n, sz = troops.reduce((s, u) => s + offsets.get(u.id)!.z, 0) / n;
  return Math.max(...troops.map(u => Math.hypot(u.x - cx - (offsets.get(u.id)!.x - sx), u.z - cz - (offsets.get(u.id)!.z - sz))));
}
const angleBetween = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
/** Along-facing rank order: no soldier whose slot is a rank behind another's stands in front of it. */
function rankOrderHolds(world: World, regiment: Regiment, tolerance = 0.5) {
  const troops = regimentTroops(world, regiment), offsets = cachedRegimentSlots(regiment, troops, world.balance);
  const forward = (p: Point) => p.x * Math.sin(regiment.facing) + p.z * Math.cos(regiment.facing);
  for (const a of troops) for (const b of troops) {
    if (forward(offsets.get(a.id)!) - forward(offsets.get(b.id)!) > 0.5 && forward(a) < forward(b) - tolerance) return false;
  }
  return true;
}

for (const formation of Object.keys(FORMATIONS) as Formation[]) {
  test(`${formation}: after a 150 m march on open ground every soldier is within 0.5 m of its slot, ranks and slots are kept and it faces the way it marched`, () => {
    const { world, regiment, troops } = formedRegiment(formation, MIXED);
    order(world, troops, END);
    const identity = new Map([...cachedRegimentSlots(regiment, troops, world.balance)].map(([id, slot]) => [id, { ...slot }]));
    let worstOnTheMarch = 0, rankBroken = 0, arrivedAt: number | undefined;
    for (let tick = 0; tick < 20 * 160; tick++) {
      step(world, TICK);
      const settled = destinationSlots(world, regiment);
      if (world.time > 4 && troops.every(u => distance(u, regiment.goal) > 18)) {
        worstOnTheMarch = Math.max(worstOnTheMarch, shapeError(world, regiment));
        if (!rankOrderHolds(world, regiment)) rankBroken++;
      }
      if (arrivedAt === undefined && troops.every(u => distance(u, settled.get(u.id)!) < 0.5)) arrivedAt = world.time;
      if (arrivedAt !== undefined && world.time > arrivedAt + 5) break;
    }
    const final = destinationSlots(world, regiment);
    const worst = Math.max(...troops.map(u => distance(u, final.get(u.id)!)));
    console.log(`${formation}: on the march worst shape error ${worstOnTheMarch.toFixed(2)} m, at the end ${worst.toFixed(2)} m, arrived ${arrivedAt?.toFixed(1)} s`);
    assert.ok(worstOnTheMarch <= 0.5, `${worstOnTheMarch.toFixed(2)} m out of shape on the march`);
    assert.equal(rankBroken, 0, 'a rear-rank soldier got in front of a front-rank one on the march');
    assert.ok(worst <= 0.5, `${worst.toFixed(2)} m from its slot at the end`);
    assert.ok(rankOrderHolds(world, regiment), 'rank order lost at the destination');
    for (const [id, slot] of cachedRegimentSlots(regiment, regimentTroops(world, regiment), world.balance)) assert.deepEqual(slot, identity.get(id), `soldier ${id} changed slot`);
    for (const unit of troops) assert.ok(angleBetween(unit.facing, EAST) < 5 * Math.PI / 180, `soldier ${unit.id} faces ${unit.facing.toFixed(2)} rad`);
  });
}

test('a scattered regiment forms while it walks: no stop to form, and it is in shape well before it arrives', () => {
  const { world, regiment, troops } = formedRegiment('line', MIXED, { scatter: 3 });
  const centroid = () => troops.reduce((s, u) => s + u.x, 0) / troops.length;
  assert.ok(shapeError(world, regiment) > 4, 'the start is a scattered blob');
  order(world, troops, END);
  const pace = statsFor(world, 'footman').speed * world.balance.formations.line.speed;
  let formedAt: number | undefined, last = centroid(), slowest = Infinity;
  for (let tick = 0; tick < 20 * 40; tick++) {
    step(world, TICK);
    // Once under way the middle of the group keeps moving: no window of two seconds in which it crawls.
    if ((tick + 1) % 40 === 0) { if (world.time > 6) slowest = Math.min(slowest, (centroid() - last) / 2); last = centroid(); }
    if (formedAt === undefined && shapeError(world, regiment) <= 0.5) formedAt = world.time;
  }
  console.log(`scattered start: in shape after ${formedAt?.toFixed(1)} s, slowest 2 s stretch of the middle ${slowest.toFixed(2)} m/s of ${pace.toFixed(2)}`);
  assert.notEqual(formedAt, undefined, 'never formed');
  assert.ok(formedAt! < 30, `took ${formedAt!.toFixed(0)} s to form`);
  assert.ok(centroid() - START.x > 60, 'the regiment was still marching while it formed');
  assert.ok(slowest > 0.7 * pace, `the group's middle slowed to ${slowest.toFixed(2)} m/s`);
});

test('the regiment moves at the pace of its slowest living soldier, and speeds up when the slow ones die', () => {
  const { world, regiment, troops } = formedRegiment('line', MIXED);
  const footman = statsFor(world, 'footman').speed, archer = statsFor(world, 'archer').speed;
  assert.ok(archer > footman, 'archers are the quicker soldiers');
  order(world, troops, END);
  const rate = (seconds: number) => { const from = troops.filter(u => u.hp > 0).reduce((s, u) => s + u.x, 0) / troops.filter(u => u.hp > 0).length; for (let tick = 0; tick < seconds / TICK; tick++) step(world, TICK); return (troops.filter(u => u.hp > 0).reduce((s, u) => s + u.x, 0) / troops.filter(u => u.hp > 0).length - from) / seconds; };
  rate(5);
  const slow = rate(10);
  assert.ok(slow <= footman * 1.02, `marched at ${slow.toFixed(2)} m/s, the footmen's pace is ${footman}`);
  assert.ok(slow >= footman * 0.9, `marched at only ${slow.toFixed(2)} m/s`);
  for (const unit of troops.filter(u => u.kind === 'footman')) unit.hp = 0;
  world.units = world.units.filter(u => u.hp > 0);
  rate(5);
  const quick = rate(10);
  assert.ok(quick > footman * 1.2 && quick <= archer * 1.02, `after the footmen died the archers marched at ${quick.toFixed(2)} m/s (their pace is ${archer})`);
});

test('an order with a facing and a width dresses the block to exact slots, facing that way, with the files the width allows', () => {
  const cases = [{ formation: 'line', width: 7, files: 4 }, { formation: 'line', width: 1000, files: 8 }, { formation: 'line', width: 0.1, files: 2 }, { formation: 'wall', width: 1000, files: 6 }, { formation: 'column', width: 1000, files: 4 }, { formation: 'column', width: 0.1, files: 2 }] as const;
  const near: Point = { x: -40, z: -40 };
  for (const { formation, width, files } of cases) for (const facing of formation === 'line' ? [Math.PI, -Math.PI / 2, 0.4] : [Math.PI, 0.4]) {
    const { world, regiment, troops } = formedRegiment(formation, MIXED);
    order(world, troops, near, { facing, width });
    assert.equal(regiment.width, width);
    assert.equal(regiment.facing, Math.atan2(Math.sin(facing), Math.cos(facing)));
    for (let tick = 0; tick < 20 * 90; tick++) step(world, TICK);
    const final = destinationSlots(world, regiment), worst = Math.max(...troops.map(u => distance(u, final.get(u.id)!)));
    const offsets = cachedRegimentSlots(regiment, regimentTroops(world, regiment), world.balance);
    const across = new Set([...offsets.values()].map(slot => Math.round((slot.x * Math.cos(facing) - slot.z * Math.sin(facing)) / 0.1)));
    const abreast = Math.max(...[...new Set([...offsets.values()].map(slot => Math.round((slot.x * Math.sin(facing) + slot.z * Math.cos(facing)) / 0.1)))].map(rank => [...offsets.values()].filter(slot => Math.round((slot.x * Math.sin(facing) + slot.z * Math.cos(facing)) / 0.1) === rank).length));
    assert.ok(across.size >= files && abreast === files, `${formation} width ${width}: ${abreast} abreast, wanted ${files}`);
    assert.ok(worst <= 0.5, `${formation} width ${width} facing ${facing}: ${worst.toFixed(2)} m from its slot`);
    for (const unit of troops) assert.ok(angleBetween(unit.facing, facing) < 5 * Math.PI / 180, `${formation}: soldier ${unit.id} faces ${unit.facing.toFixed(2)}, ordered ${facing}`);
    assert.ok(rankOrderHolds(world, regiment), 'rank order lost');
  }
});

test('an order without facing or width behaves as before, and a later plain order forgets the width', () => {
  const { world, regiment, troops } = formedRegiment('line', MIXED);
  order(world, troops, END);
  assert.equal(regiment.width, undefined);
  assert.equal(regiment.facingOrdered, false);
  assert.ok(angleBetween(regiment.facing, EAST) < 1e-9);
  order(world, troops, END, { facing: 1, width: 5 });
  assert.equal(regiment.width, 5);
  order(world, troops, END);
  assert.equal(regiment.width, undefined);
  assert.equal(applyAction(world, SEAT, { type: 'order', ids: troops.map(u => u.id), order: 'move', point: END, facing: Number.NaN }), false);
  assert.equal(applyAction(world, SEAT, { type: 'order', ids: troops.map(u => u.id), order: 'move', point: END, width: -3 }), false);
  assert.equal(applyAction(world, SEAT, { type: 'order', ids: troops.map(u => u.id), order: 'move', point: END, facing: 'north' as unknown as number }), false);
});

test('slots hold when soldiers die: the survivors close the gaps and re-form within 20 s', () => {
  const { world, regiment, troops } = formedRegiment('line', MIXED);
  order(world, troops, END);
  for (let tick = 0; tick < 20 * 20; tick++) step(world, TICK);
  const before = new Map(troops.map(unit => [unit.id, unit.slotIndex]));
  for (const unit of [troops[0], troops[5], troops[17]]) unit.hp = 0;
  world.units = world.units.filter(u => u.hp > 0);
  step(world, TICK);
  const moved = troops.filter(unit => unit.hp > 0 && unit.slotIndex !== before.get(unit.id));
  assert.ok(moved.length <= 3, `${moved.length} soldiers changed slots after three deaths: gaps are filled from the rear, not by shifting everyone behind them`);
  let reformedAt: number | undefined;
  const from = world.time;
  for (let tick = 0; tick < 20 * 20 && reformedAt === undefined; tick++) { step(world, TICK); if (shapeError(world, regiment) <= 0.5) reformedAt = world.time - from; }
  console.log(`after three deaths the block was back in shape in ${reformedAt?.toFixed(1)} s`);
  assert.notEqual(reformedAt, undefined, 'did not close the gaps within 20 s');
});

test('Column: narrow, the fastest on the march, no frontal protection and the worst damage from the flanks', () => {
  const world = createWorld(), { line, wall, wedge, column } = world.balance.formations;
  assert.ok(column.speed > wedge.speed && column.speed > line.speed && column.speed > wall.speed, 'Column is the fastest formation');
  assert.ok(column.speed - wedge.speed < 0.15, 'only a little faster than the wedge');
  assert.equal(column.frontalReduction, 0);
  assert.ok(column.flankIncrease > Math.max(line.flankIncrease, wall.flankIncrease, wedge.flankIncrease), 'the worst flank damage');
  assert.ok(column.minFiles === 2 && column.maxFiles === 4, '2 to 4 files');
  for (const files of [column.minFiles, column.defaultFiles, column.maxFiles]) assert.ok(files >= 2 && files <= 4);
  assert.equal(formationFiles('column', 40, world.balance), column.defaultFiles);
  assert.equal(formationFiles('column', 40, world.balance, 1000), 4);
  assert.equal(formationFiles('column', 40, world.balance, 0.1), 2);
  assert.equal(formationFiles('column', 3, world.balance, 1000), 3, 'never more files than soldiers');
  // The slots of a regiment in Column are two to four files wide, and the files are a full pitch apart.
  const troops = Array.from({ length: 24 }, () => spawn(world, SEAT, 'footman', { ...START }, 0));
  for (const width of [undefined, 0, 3, 5, 1000]) {
    const slots = [...troopFormationSlots('column', troops, 0, world.balance, width).values()];
    const files = new Set(slots.map(slot => Math.round(slot.x / 0.05)));
    assert.ok(files.size >= 2 && files.size <= 4, `${files.size} files at width ${width}`);
  }
  // Frontal: no reduction. Flank: more damage; the same attacker from the front, the side and behind.
  const hits = (formation: Formation) => {
    const w = createWorld(); w.aiEnabled = false; w.units = [];
    const r = w.regiments.find(x => x.team === 0 && x.index === 0)!; r.formation = formation; r.facing = 0; r.cohesion = 100;
    const result: number[] = [];
    for (const at of [{ x: 0, z: 5 }, { x: 5, z: 0 }, { x: 0, z: -5 }]) {
      const victim = spawn(w, 0, 'footman', { x: 0, z: 0 }, 0), attacker = spawn(w, 1, 'footman', at, 0);
      const before = victim.hp; damageUnit(w, victim, attacker, 100); result.push(before - victim.hp);
      victim.hp = 0; attacker.hp = 0; w.units = w.units.filter(u => u.hp > 0);
    }
    return result;
  };
  const [front, side, rear] = hits('column'), [lineFront, lineSide] = hits('line');
  assert.equal(front, 100, 'no frontal reduction');
  assert.ok(Math.abs(side - 130) < 1e-9 && Math.abs(rear - 130) < 1e-9, `flank damage ${side}, rear ${rear}`);
  assert.ok(lineFront < 100 && lineSide === 100, 'the line keeps its frontal reduction and takes no extra on the flank');
});

test('Column marches faster than the wedge, the line and the wall over the same 150 m', () => {
  const times = new Map<Formation, number>();
  for (const formation of ['column', 'wedge', 'line', 'wall'] as const) {
    const { world, regiment, troops } = formedRegiment(formation, Array(16).fill('footman'));
    order(world, troops, END);
    for (let tick = 0; tick < 20 * 200 && !times.has(formation); tick++) { step(world, TICK); if (troops.every(u => distance(u, regiment.goal) < 12)) times.set(formation, world.time); }
  }
  console.log(`150 m march: ${[...times].map(([f, t]) => `${f} ${t.toFixed(1)} s`).join(', ')}`);
  assert.ok(times.get('column')! < times.get('wedge')! && times.get('wedge')! < times.get('line')! && times.get('line')! < times.get('wall')!);
  const footman = statsFor(createWorld(), 'footman').speed, balance = createWorld().balance.formations;
  assert.ok(Math.abs(times.get('column')! - 150 / (footman * balance.column.speed)) < 8, 'the column marches at its speed setting');
});

test('the command card has a Column slot, and the troop card still has twelve keys', () => {
  const world = createWorld(), troops = Array.from({ length: 6 }, () => spawn(world, 0, 'footman', { x: 0, z: 0 }, 0)), ids = new Set(troops.map(u => u.id));
  const card = commandCard(world, 0, { ids });
  const column = card.find(slot => slot.command.type === 'formation' && slot.command.formation === 'column')!;
  assert.equal(column.key, 'f');
  assert.equal(column.label, 'Column');
  assert.ok(column.description);
  assert.equal(applyAction(world, 0, { type: 'formation', ids: [...ids], formation: 'column' }), true);
  assert.equal(world.regiments[0].formation, 'column');
  assert.equal(commandCard(world, 0, { ids }).find(slot => slot.key === 'f')!.active, true);
  assert.equal(applyAction(world, 0, { type: 'formation', ids: [...ids], formation: 'phalanx' as Formation }), false);
});

// Through the real default-Map gate and a bridge the block narrows and re-forms beyond it, in a stated time.
const MAP = createWorld().map;
function laneWorld(v: number) {
  const world = quietWorld(), lane = (u: number, across: number): Point => ({ x: (u + across) / Math.SQRT2, z: (u - across) / Math.SQRT2 });
  const start = lane(152, v), end = lane(95, v);
  return { world, start, end, heading: { x: (end.x - start.x) / distance(start, end), z: (end.z - start.z) / distance(start, end) }, lane };
}
/** Rotation-free shape error: the block's positions against its slots after the best turn about their middles. */
function shapeErrorTurned(world: World, regiment: Regiment) {
  const troops = regimentTroops(world, regiment), offsets = cachedRegimentSlots(regiment, troops, world.balance), n = troops.length;
  const cx = troops.reduce((s, u) => s + u.x, 0) / n, cz = troops.reduce((s, u) => s + u.z, 0) / n;
  const sx = troops.reduce((s, u) => s + offsets.get(u.id)!.x, 0) / n, sz = troops.reduce((s, u) => s + offsets.get(u.id)!.z, 0) / n;
  let dot = 0, cross = 0;
  for (const u of troops) { const a = { x: offsets.get(u.id)!.x - sx, z: offsets.get(u.id)!.z - sz }, b = { x: u.x - cx, z: u.z - cz }; dot += a.x * b.x + a.z * b.z; cross += a.x * b.z - a.z * b.x; }
  const turn = Math.atan2(cross, dot), cos = Math.cos(turn), sin = Math.sin(turn);
  return Math.max(...troops.map(u => { const a = { x: offsets.get(u.id)!.x - sx, z: offsets.get(u.id)!.z - sz }; return Math.hypot(u.x - cx - (a.x * cos - a.z * sin), u.z - cz - (a.x * sin + a.z * cos)); }));
}
const gateFrame = (site: number) => {
  const gate = MAP.gates[site], base = MAP.territories[site].base, length = Math.hypot(base.x - gate.x, base.z - gate.z);
  const along = { x: (base.x - gate.x) / length, z: (base.z - gate.z) / length }, across = { x: -along.z, z: along.x };
  return (u: number, v: number): Point => ({ x: gate.x + along.x * u + across.x * v, z: gate.z + along.z * u + across.z * v });
};
const REFORM_SECONDS = 25;

test('through the default Map gate the regiment narrows and is back in shape within 25 s of the last soldier passing', () => {
  const site = 1, world = quietWorld(), at = gateFrame(site), gate = world.gates.find(entry => entry.site === site)!;
  world.units = createWorld().units.filter(unit => unit.id === gate.id);
  const start = at(-48, 0), end = MAP.territories[site].regimentAnchor, heading = { x: end.x - start.x, z: end.z - start.z };
  const regiment = world.regiments.find(entry => entry.team === site && entry.index === 0)!;
  regiment.formation = 'line';
  const troops = Array.from({ length: 24 }, () => spawn(world, site, 'footman', { ...start }, 0));
  const slots = troopFormationSlots('line', troops, Math.atan2(heading.x, heading.z), world.balance);
  troops.forEach(unit => { unit.x = start.x + slots.get(unit.id)!.x; unit.z = start.z + slots.get(unit.id)!.z; unit.goal = { x: unit.x, z: unit.z }; });
  regiment.anchor = { x: troops.reduce((s, u) => s + u.x, 0) / 24, z: troops.reduce((s, u) => s + u.z, 0) / 24 };
  let squeezed = 0;
  const side = (unit: Unit) => gateSide(site, unit, world.map), before = Math.sign(side(troops[0]));
  assert.equal(applyAction(world, site, { type: 'order', ids: troops.map(u => u.id), regiments: [0], order: 'move', point: end }), true);
  const result = (() => {
    let passedAt: number | undefined, reformedAt: number | undefined;
    for (let tick = 0; tick < 20 * 200 && reformedAt === undefined; tick++) {
      step(world, TICK);
      if (passedAt === undefined && troops.some(unit => Math.abs(side(unit)) < 4)) squeezed = Math.max(squeezed, shapeErrorTurned(world, regiment));
      if (passedAt === undefined && troops.every(unit => Math.sign(side(unit)) === -before && Math.abs(side(unit)) > 8)) passedAt = world.time;
      if (passedAt !== undefined && shapeErrorTurned(world, regiment) <= 0.75) reformedAt = world.time - passedAt;
    }
    return { passedAt, reformedAt };
  })();
  console.log(`gate: shape error ${squeezed.toFixed(1)} m in the opening, last soldier 8 m beyond at ${result.passedAt?.toFixed(1)} s, back in shape ${result.reformedAt?.toFixed(1)} s later`);
  assert.ok(squeezed > 2, 'the regiment narrowed in the gate (otherwise this test proves nothing)');
  assert.notEqual(result.passedAt, undefined, 'never got through the gate');
  assert.ok(result.reformedAt !== undefined && result.reformedAt <= REFORM_SECONDS, `re-formed ${result.reformedAt?.toFixed(1)} s after passing`);
});

test('over the 8 m bridge the regiment narrows and is back in shape within 25 s of the last soldier crossing', () => {
  const { world, start, end, heading, lane } = laneWorld(22);
  const regiment = world.regiments.find(entry => entry.team === SEAT && entry.index === 0)!;
  regiment.formation = 'line';
  const troops = Array.from({ length: 24 }, () => spawn(world, SEAT, 'footman', { ...start }, 0));
  const slots = troopFormationSlots('line', troops, Math.atan2(heading.x, heading.z), world.balance);
  troops.forEach(unit => { unit.x = start.x + slots.get(unit.id)!.x; unit.z = start.z + slots.get(unit.id)!.z; unit.goal = { x: unit.x, z: unit.z }; });
  regiment.anchor = { x: troops.reduce((s, u) => s + u.x, 0) / 24, z: troops.reduce((s, u) => s + u.z, 0) / 24 };
  assert.equal(applyAction(world, SEAT, { type: 'order', ids: troops.map(u => u.id), regiments: [0], order: 'move', point: end }), true);
  let passedAt: number | undefined, reformedAt: number | undefined, widest = 0, narrowed = 0;
  const bridgeMiddle = lane(133, 22);
  for (let tick = 0; tick < 20 * 200 && reformedAt === undefined; tick++) {
    step(world, TICK);
    const onBridge = troops.filter(unit => distance(unit, bridgeMiddle) < 6);
    if (onBridge.length > 1) widest = Math.max(widest, Math.max(...onBridge.map(u => (u.x - u.z) / Math.SQRT2)) - Math.min(...onBridge.map(u => (u.x - u.z) / Math.SQRT2)));
    if (passedAt === undefined && onBridge.length > 1) narrowed = Math.max(narrowed, shapeErrorTurned(world, regiment));
    if (passedAt === undefined && troops.every(unit => (unit.x + unit.z) / Math.SQRT2 < 133 - 14)) passedAt = world.time;
    if (passedAt !== undefined && shapeErrorTurned(world, regiment) <= 0.75) reformedAt = world.time - passedAt;
  }
  console.log(`bridge: last soldier across at ${passedAt?.toFixed(1)} s, back in shape ${reformedAt?.toFixed(1)} s later, ${widest.toFixed(1)} m abreast on the bridge`);
  assert.ok(narrowed > 3, 'the regiment narrowed on the bridge (otherwise this test proves nothing)');
  assert.notEqual(passedAt, undefined, 'never got over the bridge');
  assert.ok(widest <= 8, `${widest.toFixed(1)} m abreast on an 8 m bridge`);
  assert.ok(reformedAt !== undefined && reformedAt <= REFORM_SECONDS, `re-formed ${reformedAt?.toFixed(1)} s after crossing`);
});
