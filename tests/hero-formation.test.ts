import assert from 'node:assert/strict';
import test from 'node:test';
import { cast } from '../src/game/abilities';
import { applyAction, command, commandRegiment, createWorld, distance, orderGroups, planOrderRequest, regimentMembers, spawn, step, type Point, type Unit, type World } from '../src/game/core';
import { cachedRegimentSlots, damageUnit, formationMembers, troopFormationSlots, type Formation } from '../src/game/combat';
import { statsFor } from '../src/game/units';

// #143: the hero fights in formation. Ordered together with Regiments, the hero joins the largest of them and takes a real
// place in it: the tip of a wedge, the middle of the front rank of a line or wall, the head of a column. It marches at the
// formation's pace, holds its place, gets the formation's bonuses and fights under the engagement rule (#140). It leaves
// when ordered alone, when its Regiment is destroyed or on Retreat.

const START: Point = { x: -100, z: -40 }, END: Point = { x: 50, z: -40 }, EAST = Math.PI / 2, SEAT = 3, TICK = 0.05;
const FORMATION_KINDS: Record<Formation, 'footman' | 'knight'> = { line: 'footman', wall: 'footman', wedge: 'knight', column: 'footman' };

function quietWorld() {
  const world = createWorld();
  world.aiEnabled = false;
  for (const player of world.players) { player.production.interval = 0; player.autoTracking = false; }
  world.units = []; world.structures = [];
  for (const gate of world.gates) { gate.mode = 'heldOpen'; gate.open = true; }
  return world;
}

/** A regiment standing formed at `start` facing east, and the seat's hero `heroBehind` metres behind its middle. */
function heroAndRegiment(formation: Formation, count = 12, options: { world?: World; start?: Point; index?: number; kind?: 'footman' | 'knight'; heroBehind?: number; team?: number; facing?: number } = {}) {
  const world = options.world ?? quietWorld(), start = options.start ?? START, index = options.index ?? 0, team = options.team ?? SEAT, facing = options.facing ?? EAST;
  const regiment = world.regiments.find(entry => entry.team === team && entry.index === index)!;
  regiment.formation = formation; regiment.facing = facing;
  const troops = Array.from({ length: count }, () => spawn(world, team, options.kind ?? FORMATION_KINDS[formation], { ...start }, index));
  const slots = troopFormationSlots(formation, troops, facing, world.balance);
  troops.forEach(unit => { const slot = slots.get(unit.id)!; unit.x = start.x + slot.x; unit.z = start.z + slot.z; unit.goal = { x: unit.x, z: unit.z }; unit.facing = facing; });
  regiment.anchor = { x: troops.reduce((s, u) => s + u.x, 0) / troops.length, z: troops.reduce((s, u) => s + u.z, 0) / troops.length };
  let hero = world.units.find(unit => unit.team === team && unit.kind === 'hero');
  const behind = options.heroBehind ?? 6;
  if (!hero) hero = spawn(world, team, 'hero', { x: start.x - Math.sin(facing) * behind, z: start.z - Math.cos(facing) * behind });
  return { world, regiment, troops, hero };
}
/** Steps until every member of the regiment, the hero included, stands within 0.5 m of its place; returns the seconds it took. */
function settle(world: World, regiment: ReturnType<typeof heroAndRegiment>['regiment'], limit = 60) {
  const from = world.time;
  for (let tick = 0; tick < limit / TICK; tick++) {
    step(world, TICK);
    const members = formationMembers(world, regiment), offsets = cachedRegimentSlots(regiment, members, world.balance);
    if (members.every(unit => distance(unit, { x: regiment.goal.x + offsets.get(unit.id)!.x, z: regiment.goal.z + offsets.get(unit.id)!.z }) < 0.5)) return world.time - from;
  }
  return undefined;
}
const order = (world: World, ids: readonly Unit[], point: Point, regiments: number[] = [0], kind: 'move' | 'advance' | 'attack' | 'retreat' | 'hold' = 'move', team = SEAT) =>
  assert.equal(applyAction(world, team, { type: 'order', ids: ids.map(u => u.id), regiments, order: kind, point }), true);
/** Forward (along the regiment's facing) and side coordinates of an offset. */
const axes = (facing: number) => ({ forward: (p: Point) => p.x * Math.sin(facing) + p.z * Math.cos(facing), side: (p: Point) => p.x * Math.cos(facing) - p.z * Math.sin(facing) });

test('the hero\'s place in every formation: the tip of the wedge, the middle of the front rank of line and wall, the head of the column', () => {
  const world = quietWorld();
  for (const formation of ['line', 'wall', 'wedge', 'column'] as const) for (const [melee, ranged] of [[12, 0], [5, 0], [16, 8], [0, 6], [1, 0]]) for (const facing of [0, EAST, -2.1]) {
    const troops = [...Array.from({ length: melee }, () => spawn(world, SEAT, 'footman', { ...START }, 1)), ...Array.from({ length: ranged }, () => spawn(world, SEAT, 'archer', { ...START }, 1))];
    troops.forEach((unit, i) => { unit.slotIndex = unit.kind === 'archer' ? i - melee : i; });
    const hero = { ...troops[0] ?? spawn(world, SEAT, 'footman', { ...START }, 1), id: 99999, kind: 'hero' } as Unit;
    const slots = troopFormationSlots(formation, [...troops, hero], facing, world.balance);
    assert.equal(slots.size, troops.length + 1, 'everyone has a place');
    const { forward, side } = axes(facing), place = slots.get(hero.id)!;
    const front = Math.max(...[...slots.values()].map(forward));
    assert.ok(Math.abs(forward(place) - front) < 1e-9, `${formation} ${melee}+${ranged}: the hero is not in the front rank`);
    const frontRank = [...slots.values()].filter(slot => Math.abs(forward(slot) - front) < 1e-9);
    assert.ok(Math.abs(side(place)) <= Math.min(...frontRank.map(slot => Math.abs(side(slot)))) + 1e-9, `${formation} ${melee}+${ranged}: the hero is not in the middle of the front rank`);
    if (formation === 'wedge') assert.equal(frontRank.length, 1, 'the hero alone is the tip of the wedge');
    // Nobody shares the hero's place.
    for (const unit of troops) assert.ok(distance(slots.get(unit.id)!, place) > 1, `${formation}: soldier ${unit.id} stands on the hero's place`);
    for (const unit of troops) unit.hp = 0;
    world.units = world.units.filter(unit => unit.hp > 0);
  }
});

for (const formation of ['line', 'wall', 'wedge', 'column'] as const) {
  test(`${formation}: ordered with the regiment the hero joins it, marches at its pace and stands in its place at the end`, () => {
    const { world, regiment, troops, hero } = heroAndRegiment(formation, formation === 'wedge' ? 10 : 12);
    order(world, [...troops, hero], END);
    assert.equal(regiment.hero, hero.id, 'the hero joined the regiment');
    assert.equal(hero.tactical, false);
    const pace = statsFor(world, FORMATION_KINDS[formation]).speed * world.balance.formations[formation].speed;
    let travelled = 0, seconds = 0, last = { x: hero.x, z: hero.z }, settledAt: number | undefined;
    for (let tick = 0; tick < 20 * 200; tick++) {
      step(world, TICK);
      // Mid-march (formed, not yet dressing at the end): the hero's pace is the block's.
      if (world.time > 8 && distance(hero, regiment.goal) > 20) { travelled += distance(hero, last); seconds += TICK; }
      last = { x: hero.x, z: hero.z };
      const offsets = cachedRegimentSlots(regiment, formationMembers(world, regiment), world.balance);
      const slot = offsets.get(hero.id)!;
      if (settledAt === undefined && distance(hero, { x: regiment.goal.x + slot.x, z: regiment.goal.z + slot.z }) < 0.5 && troops.every(unit => distance(unit, unit.goal) < 0.5)) settledAt = world.time;
      if (settledAt !== undefined && world.time > settledAt + 3) break;
    }
    const speed = travelled / seconds;
    console.log(`${formation}: hero marched at ${speed.toFixed(2)} m/s, the formation's pace is ${pace.toFixed(2)} m/s; in place at ${settledAt?.toFixed(1)} s`);
    assert.ok(seconds > 3, 'no mid-march window measured');
    assert.ok(speed <= pace * 1.05 && speed >= pace * 0.9, `the hero marched at ${speed.toFixed(2)} m/s, the formation's pace is ${pace.toFixed(2)}`);
    assert.notEqual(settledAt, undefined, 'the hero never stood in its place');
    const offsets = cachedRegimentSlots(regiment, formationMembers(world, regiment), world.balance), { forward } = axes(regiment.facing);
    assert.ok(forward(offsets.get(hero.id)!) >= Math.max(...troops.map(unit => forward(offsets.get(unit.id)!))) - 1e-9, 'the hero\'s place is in the front rank');
    const front = Math.max(...troops.map(unit => forward(unit))), heroForward = forward(hero);
    assert.ok(heroForward >= front - 0.6, `the hero stands ${(front - heroForward).toFixed(2)} m behind the front rank`);
    assert.equal(regiment.hero, hero.id, 'still joined');
  });
}

test('joining: the hero joins the largest Regiment of the selection, ties to the nearest; the order plan sends it with that Regiment', () => {
  const world = quietWorld();
  const big = heroAndRegiment('line', 8, { world, index: 0, start: { x: -100, z: -40 } });
  const small = heroAndRegiment('line', 5, { world, index: 1, start: { x: -100, z: -10 } });
  const hero = big.hero;
  const ids = new Set([...big.troops, ...small.troops, hero].map(unit => unit.id));
  const groups = orderGroups(world, SEAT, ids);
  assert.equal(groups.length, 2, 'two regiments, no loose group for the hero');
  assert.ok(groups.find(group => group.regiment === 0)!.ids.includes(hero.id), 'the hero is ordered with the larger regiment');
  const plan = planOrderRequest({ order: 'move', clickPoint: END, groups, ids: [...ids], regiments: [] });
  for (const action of plan.actions) assert.ok(applyAction(world, SEAT, action));
  assert.equal(big.regiment.hero, hero.id);
  assert.equal(small.regiment.hero, undefined);
  // A tie goes to the nearer regiment: kill three of the big one, so both have five, and put the hero beside the small one.
  for (const unit of big.troops.slice(0, 3)) unit.hp = 0;
  world.units = world.units.filter(unit => unit.hp > 0);
  hero.x = -100; hero.z = -14;
  command(world, new Set([...big.troops, ...small.troops, hero].filter(unit => unit.hp > 0).map(unit => unit.id)), 'advance', END, undefined, [], SEAT);
  assert.equal(small.regiment.hero, hero.id, 'a tie goes to the nearest regiment');
  assert.equal(big.regiment.hero, undefined, 'the hero is in one regiment at a time');
});

test('joining: an attack order and a formation order also take the hero into the formation', () => {
  const { world, regiment, troops, hero } = heroAndRegiment('line', 10);
  const enemy = spawn(world, 0, 'footman', { x: -60, z: -40 });
  assert.equal(applyAction(world, SEAT, { type: 'order', ids: [...troops, hero].map(unit => unit.id), regiments: [0], order: 'attack', point: enemy, target: enemy.id }), true);
  assert.equal(regiment.hero, hero.id);
  assert.equal(hero.target, enemy.id, 'the hero attacks with its regiment');
  order(world, [hero], { x: -100, z: -60 }, []);
  assert.equal(regiment.hero, undefined);
  assert.equal(applyAction(world, SEAT, { type: 'formation', ids: [...troops, hero].map(unit => unit.id), regiments: [0], formation: 'wedge' }), true);
  assert.equal(regiment.hero, hero.id, 'a formation order takes the hero in');
  const offsets = cachedRegimentSlots(regiment, formationMembers(world, regiment), world.balance);
  assert.ok(distance(hero.goal, { x: regiment.goal.x + offsets.get(hero.id)!.x, z: regiment.goal.z + offsets.get(hero.id)!.z }) < 1, 'and sends it to the tip');
});

test('leaving: ordered alone the hero leaves and goes its own way; the regiment ordered alone keeps the hero with it', () => {
  const { world, regiment, troops, hero } = heroAndRegiment('line', 10);
  order(world, [...troops, hero], END);
  for (let tick = 0; tick < 20 * 5; tick++) step(world, TICK);
  // The regiment ordered without the hero: the hero stays in its place and goes along.
  order(world, troops, { x: -40, z: -40 });
  assert.equal(regiment.hero, hero.id, 'ordering the regiment alone does not drop the hero');
  for (let tick = 0; tick < 20 * 5; tick++) step(world, TICK);
  assert.equal(regiment.hero, hero.id);
  // Hold with the hero selected (the card sends the hold order, then stopEscorts): the hero halts in its place.
  order(world, [...troops, hero], { x: -40, z: -40 }, [0], 'hold');
  assert.equal(applyAction(world, SEAT, { type: 'stopEscorts' }), true);
  assert.equal(regiment.hero, hero.id, 'Hold keeps the hero in its regiment');
  assert.equal(hero.order, 'hold');
  const away = { x: -80, z: -10 };
  order(world, [hero], away, []);
  assert.equal(regiment.hero, undefined, 'ordered alone, the hero left');
  assert.equal(hero.tactical, true);
  for (let tick = 0; tick < 20 * 20; tick++) step(world, TICK);
  assert.ok(distance(hero, away) < 2, `the hero went its own way (${distance(hero, away).toFixed(1)} m from its point)`);
});

test('leaving: on Retreat, when the regiment is destroyed and when the hero falls', () => {
  {
    const { world, regiment, troops, hero } = heroAndRegiment('line', 10);
    order(world, [...troops, hero], END);
    order(world, [...troops, hero], END, [0], 'retreat');
    assert.equal(regiment.hero, undefined, 'Retreat with the hero: it leaves');
    assert.equal(hero.order, 'retreat');
  }
  {
    const { world, regiment, troops, hero } = heroAndRegiment('line', 10);
    order(world, [...troops, hero], END);
    commandRegiment(world, SEAT, 0, 'retreat');
    assert.equal(regiment.hero, undefined, 'the regiment retreated on its own: the hero leaves and stays');
    assert.notEqual(hero.order, 'retreat');
    order(world, [...troops, hero], END);
    applyAction(world, SEAT, { type: 'escort', ids: troops.map(unit => unit.id), regiments: [0] });
    assert.equal(regiment.hero, undefined, 'a regiment told to escort the hero cannot also hold it');
  }
  {
    const { world, regiment, troops, hero } = heroAndRegiment('line', 10);
    order(world, [...troops, hero], END);
    for (let tick = 0; tick < 20 * 3; tick++) step(world, TICK);
    for (const unit of troops) unit.hp = 0;
    step(world, TICK);
    assert.equal(regiment.hero, undefined, 'the regiment was destroyed: the hero leaves');
    assert.ok(hero.hp > 0 && hero.tactical, 'and fights on alone');
  }
  {
    const { world, regiment, troops, hero } = heroAndRegiment('line', 10);
    order(world, [...troops, hero], END);
    hero.hp = 0;
    step(world, TICK); step(world, TICK);
    assert.equal(regiment.hero, undefined, 'the hero fell: the regiment no longer holds it');
    assert.ok(troops.every(unit => unit.hp > 0 && unit.order === 'move'), 'the regiment marches on');
  }
});

test('a wedge charge led by the hero: the hero at the tip strikes first, with the charge, and starts the engagement', () => {
  // Open ground out of the merchant's circle (where nobody fights): the wedge forms at z = -40 facing north, the enemy line holds at z = +30.
  const world = quietWorld();
  world.players[SEAT].autoTracking = true; world.players[0].autoTracking = true;
  const { regiment, troops, hero } = heroAndRegiment('wedge', 10, { world, start: { x: -40, z: -45 }, facing: 0 });
  regiment.engagement = 'charge';
  order(world, [...troops, hero], { x: -40, z: -40 });
  assert.equal(regiment.hero, hero.id);
  assert.notEqual(settle(world, regiment), undefined, 'the wedge never formed round the hero');
  const enemyRegiment = world.regiments.find(entry => entry.team === 0 && entry.index === 0)!;
  enemyRegiment.formation = 'line';
  const enemies = Array.from({ length: 12 }, () => spawn(world, 0, 'footman', { x: -40, z: 30 }, 0));
  const slots = troopFormationSlots('line', enemies, Math.PI, world.balance);
  enemies.forEach(unit => { const slot = slots.get(unit.id)!; unit.x = -40 + slot.x; unit.z = 30 + slot.z; unit.goal = { x: unit.x, z: unit.z }; });
  commandRegiment(world, 0, 0, 'hold');
  order(world, [...troops, hero], { x: -40, z: 30 }, [0], 'advance');
  let first: number | undefined, charged = false, struckAt: number | undefined;
  for (let tick = 0; tick < 20 * 40 && first === undefined; tick++) {
    step(world, TICK);
    for (const effect of world.effects) {
      if (effect.kind === 'melee' && effect.source !== undefined && [hero, ...troops].some(unit => unit.id === effect.source) && first === undefined) { first = effect.source; struckAt = world.time; }
      if (effect.kind === 'charge' && effect.source === hero.id) charged = true;
    }
  }
  assert.equal(first, hero.id, `the first blow was struck by ${first} (the hero is ${hero.id})`);
  assert.ok(charged, 'the hero struck with the charge bonus');
  assert.ok(regiment.engagedSince !== undefined && regiment.engagedSince <= struckAt!, 'the hero\'s contact engaged its regiment');
});

test('the joined hero gets the formation\'s bonuses: a shield wall\'s frontal reduction, and it counts as near its regiment', () => {
  const { world, regiment, troops, hero } = heroAndRegiment('wall', 10, { start: { x: -40, z: -10 } });
  const attacker = spawn(world, 0, 'footman', { x: hero.x + 30, z: hero.z });
  hero.hp = hero.maxHp;
  damageUnit(world, hero, attacker, 100);
  const alone = hero.maxHp - hero.hp;
  assert.ok(alone > 0, 'the blow landed');
  order(world, [...troops, hero], { x: -40, z: -10 }, [0], 'hold');
  order(world, [...troops, hero], { x: -40, z: -10 }, [0], 'advance');
  assert.equal(regiment.hero, hero.id);
  regiment.facing = EAST;
  hero.hp = hero.maxHp;
  damageUnit(world, hero, attacker, 100);
  const inWall = hero.maxHp - hero.hp;
  assert.ok(inWall < alone - 1, `frontal damage in the wall ${inWall.toFixed(1)}, alone ${alone.toFixed(1)}`);
});

test('the joined hero counts as near its regiment: on the march it recovers cohesion at the near-hero rate wherever the hero stands', () => {
  const cohesionAfter = (join: boolean) => {
    const { world, regiment, troops, hero } = heroAndRegiment('line', 10, { start: { x: -40, z: -10 } });
    order(world, join ? [...troops, hero] : troops, { x: -40, z: 30 }, [0], 'move');
    assert.equal(regiment.hero, join ? hero.id : undefined);
    hero.x += 40; hero.z += 40;
    regiment.cohesion = 50;
    step(world, TICK);
    return regiment.cohesion;
  };
  assert.ok(cohesionAfter(true) > cohesionAfter(false), 'a regiment with its hero in its ranks recovers faster than one whose hero is 40 m away');
});

test('hero abilities still work while joined', () => {
  const { world, regiment, troops, hero } = heroAndRegiment('line', 10);
  order(world, [...troops, hero], END);
  const player = world.players[SEAT];
  player.skills.rally = 1; player.mana = 200;
  assert.equal(cast(world, SEAT, 'rally'), true);
  step(world, TICK);
  assert.equal(regiment.hero, hero.id);
});

// #158: the player's path in a real solo match (the default Map, production, waves every 20 s, Rally Points). The Unreal live
// script failed here because it selected the Regiment by its soldiers at 19.5 s and ordered at 22.8 s: the first wave (two
// footmen, ids 50 and 51) joined Regiment 0 at 20 s, so the selection no longer held the whole Regiment and the hero stayed
// loose. That is the rule (ADR 0008: whole by number or by every living soldier); a selection by number keeps it whole.
const SOLO = 0;
function soloMatch() {
  const world = createWorld();
  const hero = world.units.find(unit => unit.team === SOLO && unit.kind === 'hero')!;
  const regiment = (index: number) => world.regiments.find(entry => entry.team === SOLO && entry.index === index)!;
  const members = (index: number) => regimentMembers(world, SOLO, index);
  const until = (time: number) => { while (world.time < time - 1e-9) step(world, TICK); };
  return { world, hero, regiment, members, until };
}
/** The hero stands in its place: the middle of the front rank (the tip of a wedge, the head of a column). */
function assertHeroInPlace(world: World, regiment: World['regiments'][number], hero: Unit, label: string) {
  const members = formationMembers(world, regiment), offsets = cachedRegimentSlots(regiment, members, world.balance), { forward, side } = axes(regiment.facing);
  const place = offsets.get(hero.id)!, front = Math.max(...[...offsets.values()].map(forward));
  assert.ok(Math.abs(forward(place) - front) < 1e-9, `${label}: the hero's place is not in the front rank`);
  const frontRank = [...offsets.values()].filter(slot => Math.abs(forward(slot) - front) < 1e-9);
  assert.ok(Math.abs(side(place)) <= Math.min(...frontRank.map(slot => Math.abs(side(slot)))) + 1e-9, `${label}: the hero's place is not the middle of the front rank`);
  if (regiment.formation === 'wedge') assert.equal(frontRank.length, 1, `${label}: the hero is alone at the tip`);
  assert.ok(distance(hero, { x: regiment.goal.x + place.x, z: regiment.goal.z + place.z }) < 0.6, `${label}: the hero stands ${distance(hero, { x: regiment.goal.x + place.x, z: regiment.goal.z + place.z }).toFixed(2)} m from its place`);
}

test('#158 solo match: a wave that lands between selecting the Regiment by its soldiers and the order leaves the hero loose; selected by number it joins', () => {
  const { world, hero, regiment, members, until } = soloMatch();
  const keep = world.units.find(unit => unit.team === SOLO && unit.kind === 'base')!;
  assert.equal(applyAction(world, SOLO, { type: 'rallyPoint', source: keep.id, point: { x: hero.x + 6, z: hero.z - 6 } }), true, 'the Keep\'s Rally Point, as the live script sets it');
  until(19.5);
  const before = members(0).map(unit => unit.id);
  const selected = new Set([...before, hero.id]);
  assert.ok(orderGroups(world, SOLO, selected).some(group => group.regiment === 0 && group.ids.includes(hero.id)), 'at 19.5 s the selection holds the whole Regiment and the hero');
  until(22.8);
  const recruits = members(0).filter(unit => !before.includes(unit.id));
  assert.equal(recruits.length, 2, 'the 20 s wave added two footmen to Regiment 0');
  assert.ok(recruits.every(unit => unit.tactical), 'they march to the Keep\'s Rally Point');
  const stale = orderGroups(world, SOLO, selected);
  assert.ok(!stale.some(group => group.regiment !== undefined), 'the old selection no longer holds a whole Regiment');
  for (const action of planOrderRequest({ order: 'move', clickPoint: { x: -194.6, z: 201.1 }, groups: stale, ids: [...selected], regiments: [] }).actions) assert.ok(applyAction(world, SOLO, action));
  assert.equal(regiment(0).hero, undefined, 'the hero stays loose: the rule, not a fault');
  // The same moment, the Regiment selected by number (1, then the hero): it joins, and the recruits leave the Rally Point for their places.
  const ids = [...members(0).map(unit => unit.id), hero.id];
  const groups = orderGroups(world, SOLO, new Set(ids), [0]);
  for (const action of planOrderRequest({ order: 'move', clickPoint: { x: -194.6, z: 201.1 }, groups, ids, regiments: [0] }).actions) assert.ok(applyAction(world, SOLO, action));
  assert.equal(regiment(0).hero, hero.id, 'selected by number the Regiment is whole and the hero joins');
  assert.ok(recruits.every(unit => !unit.tactical), 'the reinforcements walk in to their places');
  assert.notEqual(settle(world, regiment(0)), undefined, 'the Regiment never formed round the hero');
  assertHeroInPlace(world, regiment(0), hero, 'line with reinforcements');
});

test('#158 solo match: reinforcements walking in from the Barracks, a Regiment one soldier short, two Regiments, and every formation', () => {
  const { world, hero, regiment, members, until } = soloMatch();
  // No Rally Point: the 20 s wave spawns at the Barracks and walks to its places in Regiment 0.
  until(20.2);
  const walking = members(0).filter(unit => distance(unit, regiment(0).goal) > 8);
  assert.equal(walking.length, 2, 'two reinforcements are walking in from the Barracks');
  assert.ok(walking.every(unit => !unit.tactical), 'as members of the formation');
  // Box-selected (every living soldier and the hero) while they walk: whole, so the hero joins.
  const ids = [...members(0), hero].map(unit => unit.id);
  const point = { x: -190, z: 196 };
  for (const action of planOrderRequest({ order: 'move', clickPoint: point, groups: orderGroups(world, SOLO, new Set(ids)), ids, regiments: [] }).actions) assert.ok(applyAction(world, SOLO, action));
  assert.equal(regiment(0).hero, hero.id, 'joined while the reinforcements walk in');
  assert.notEqual(settle(world, regiment(0)), undefined);
  assertHeroInPlace(world, regiment(0), hero, 'line');
  // One soldier short of its size: a soldier falls. The hero is ordered away alone, then back with the Regiment.
  const size = members(0).length;
  members(0)[0].hp = 0;
  step(world, TICK);
  assert.equal(members(0).length, size - 1);
  assert.ok(applyAction(world, SOLO, { type: 'order', ids: [hero.id], regiments: [], order: 'move', point: { x: -185, z: 205 } }));
  assert.equal(regiment(0).hero, undefined, 'ordered alone, the hero left');
  const short = [...members(0), hero].map(unit => unit.id);
  for (const action of planOrderRequest({ order: 'move', clickPoint: point, groups: orderGroups(world, SOLO, new Set(short)), ids: short, regiments: [] }).actions) assert.ok(applyAction(world, SOLO, action));
  assert.equal(regiment(0).hero, hero.id, 'a Regiment one soldier short is still whole');
  assert.notEqual(settle(world, regiment(0)), undefined);
  assertHeroInPlace(world, regiment(0), hero, 'line one short');
  // Two Regiments: one soldier assigned to Regiment 2 (Ctrl+2). Both selected with the hero: it joins the larger.
  assert.ok(applyAction(world, SOLO, { type: 'assign', ids: [members(0)[0].id], index: 1 }));
  assert.ok(applyAction(world, SOLO, { type: 'order', ids: [hero.id], regiments: [], order: 'move', point: { x: -185, z: 205 } }));
  const both = [...members(0), ...members(1), hero].map(unit => unit.id);
  const groups = orderGroups(world, SOLO, new Set(both));
  assert.deepEqual(groups.map(group => group.regiment), [0, 1], 'two whole Regiments, no loose group');
  for (const action of planOrderRequest({ order: 'move', clickPoint: point, groups, ids: both, regiments: [] }).actions) assert.ok(applyAction(world, SOLO, action));
  assert.equal(regiment(0).hero, hero.id, 'the hero joins the larger Regiment');
  assert.equal(regiment(1).hero, undefined);
  assert.notEqual(settle(world, regiment(0)), undefined);
  assertHeroInPlace(world, regiment(0), hero, 'line, two Regiments');
  // Every formation: wedge tip, column head, shield wall and line front-rank middle.
  for (const formation of ['wedge', 'column', 'wall', 'line'] as const) {
    assert.ok(applyAction(world, SOLO, { type: 'formation', ids: [...members(0), hero].map(unit => unit.id), regiments: [0], formation }));
    assert.equal(regiment(0).hero, hero.id);
    assert.notEqual(settle(world, regiment(0)), undefined, `${formation} never formed`);
    assertHeroInPlace(world, regiment(0), hero, formation);
  }
});
