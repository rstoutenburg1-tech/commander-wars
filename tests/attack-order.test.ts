import assert from 'node:assert/strict';
import test from 'node:test';
import { command, commandRegiment, distance, spawn, step, type Point, type Unit, type World } from '../src/game/core';
import type { Formation } from '../src/game/combat';
import { engagementWorld, inReach } from './fixtures/engagement-scenario';

// #227: an Attack on one enemy unit is fought by the whole Regiment, and the named target does not drag it away.

const DT = 0.05, SEAT = 0;
/** Slack on the 25 m for a block of bodies: the centre of a settled block and the overshoot of a running one. */
const TOLERANCE = 3;

type Mode = 'advance' | 'footman' | 'heroBehind' | 'heroLeaves';
const FORMATIONS: Formation[] = ['line', 'column', 'wedge'];

const soldiers = (side: readonly Unit[]) => side.filter(unit => unit.hp > 0);
const centre = (units: readonly Unit[]) => ({ x: units.reduce((s, u) => s + u.x, 0) / units.length, z: units.reduce((s, u) => s + u.z, 0) / units.length });
const regimentOf = (world: World) => world.regiments.find(entry => entry.team === SEAT && entry.index === 0)!;

/** 35 footmen against 20 footmen and a hero; blows struck and enemy losses over 30 s after contact. */
function fight(formation: Formation, mode: Mode) {
  const { world, sides } = engagementWorld(formation, 'footman', 35, 50);
  for (const unit of sides[1].slice(20)) unit.hp = 0;
  const foes = sides[1].slice(0, 20);
  const hero = spawn(world, 1, 'hero', { x: -40, z: 32 });
  Object.assign(hero, { tactical: true, order: 'hold', goal: { x: hero.x, z: hero.z } });
  if (mode === 'footman') commandRegiment(world, SEAT, 0, 'attack', { x: foes[10].x, z: foes[10].z }, foes[10].id);
  if (mode === 'heroBehind' || mode === 'heroLeaves') commandRegiment(world, SEAT, 0, 'attack', { x: hero.x, z: hero.z }, hero.id);
  let contact: number | undefined, blows = 0;
  const timers = new Map<number, number>();
  for (let tick = 0; tick < 60 / DT; tick++) {
    step(world, DT);
    const mine = soldiers(sides[0]);
    if (contact === undefined && mine.some(unit => inReach(world, unit))) {
      contact = world.time;
      if (mode === 'heroLeaves') Object.assign(hero, { order: 'move', goal: { x: 10, z: 60 } });
    }
    for (const unit of mine) {
      if (contact !== undefined && unit.attackTimer > (timers.get(unit.id) ?? 0) + 1e-6) blows++;
      timers.set(unit.id, unit.attackTimer);
    }
    if (contact !== undefined && world.time - contact >= 30) break;
  }
  assert.ok(contact !== undefined, 'the two sides never met');
  return { blows, losses: 20 - soldiers(foes).length + (hero.hp > 0 ? 0 : 1) };
}

const runs = new Map<string, ReturnType<typeof fight>>();
const result = (formation: Formation, mode: Mode) => {
  const key = `${formation}:${mode}`;
  let run = runs.get(key);
  if (!run) runs.set(key, run = fight(formation, mode));
  return run;
};

for (const formation of FORMATIONS) for (const [mode, name] of [['footman', 'a footman'], ['heroBehind', 'a hero behind its men'], ['heroLeaves', 'a hero that walks away']] as const) {
  test(`${formation}: an Attack on ${name} strikes and kills at least 80% as much as an Advance`, () => {
    const advance = result(formation, 'advance'), attack = result(formation, mode);
    assert.ok(attack.blows >= advance.blows * 0.8, `blows ${attack.blows} against ${advance.blows} under an Advance`);
    assert.ok(attack.losses >= advance.losses * 0.8, `enemy losses ${attack.losses} against ${advance.losses} under an Advance`);
  });
}

/** 35 footmen ordered onto a lone hero 15 m off, which then runs far. The hero cannot die and does not strike. */
function runningHero() {
  const { world, sides } = engagementWorld('line', 'footman', 35, 50);
  for (const unit of sides[1]) unit.hp = 0;
  const hero = spawn(world, 1, 'hero', { x: -40, z: -10 });
  Object.assign(hero, { tactical: true, order: 'hold', goal: { x: hero.x, z: hero.z }, hp: 1e6, maxHp: 1e6, damage: 0, meleeDamage: 0 });
  const place: Point = { x: hero.x, z: hero.z };
  commandRegiment(world, SEAT, 0, 'attack', place, hero.id);
  Object.assign(hero, { order: 'move', goal: { x: -40, z: 60 }, speed: 6 });
  let furthest = 0;
  for (let tick = 0; tick < 40 / DT; tick++) {
    step(world, DT);
    furthest = Math.max(furthest, distance(centre(soldiers(sides[0])), place));
  }
  return { world, sides, hero, place, furthest };
}

test('the Regiment never goes over 25 m from the ordered place after a running target, and settles by it', () => {
  const { world, sides, hero, place, furthest } = runningHero();
  const limit = 25;
  assert.ok(distance(hero, place) > limit + 20, `the hero ran: ${distance(hero, place)}`);
  assert.ok(furthest <= limit + TOLERANCE, `centre ${furthest} m from the ordered place`);
  assert.ok(distance(centre(soldiers(sides[0])), place) <= 6, `settled ${distance(centre(soldiers(sides[0])), place)} m from the place`);
  assert.equal(regimentOf(world).target, undefined, 'the target is given up');
});

test('the Regiment stays where it is when the named target dies far from it', () => {
  const { world, sides } = engagementWorld('line', 'footman', 35, 50);
  for (const unit of sides[1]) unit.hp = 0;
  const hero = spawn(world, 1, 'hero', { x: -40, z: 40 });
  Object.assign(hero, { tactical: true, order: 'hold', goal: { x: hero.x, z: hero.z } });
  commandRegiment(world, SEAT, 0, 'attack', hero, hero.id);
  for (let tick = 0; tick < 2 / DT; tick++) step(world, DT);
  hero.hp = 0;
  step(world, DT);
  const at = centre(soldiers(sides[0]));
  for (let tick = 0; tick < 10 / DT; tick++) step(world, DT);
  assert.ok(distance(centre(soldiers(sides[0])), at) <= TOLERANCE, `marched ${distance(centre(soldiers(sides[0])), at)} m after its target died`);
});

test('the Regiment keeps fighting after the named target dies', () => {
  const { world, sides } = engagementWorld('line', 'footman', 35, 30);
  const foes = sides[1];
  commandRegiment(world, SEAT, 0, 'attack', foes[10], foes[10].id);
  for (let tick = 0; tick < 6 / DT; tick++) step(world, DT);
  foes[10].hp = 0;
  const before = soldiers(foes).length;
  for (let tick = 0; tick < 20 / DT; tick++) step(world, DT);
  assert.ok(soldiers(foes).length < before - 4, `enemy ${before} to ${soldiers(foes).length}`);
});

/** Frozen enemies for the single-soldier cases: they neither move, strike nor die. */
const freeze = (world: World, unit: Unit) => Object.assign(unit, { speed: 0, attackTimer: 1e9, hp: 1e6, maxHp: 1e6, tactical: true, order: 'hold', goal: { x: unit.x, z: unit.z } });
function empty() {
  const { world } = engagementWorld('line', 'footman', 1, 50);
  world.units = world.units.filter(unit => unit.kind === 'base' || unit.kind === 'gate');
  return world;
}

test('a lone soldier goes for its named target past a nearer enemy that is out of reach', () => {
  const world = empty();
  const mine = spawn(world, SEAT, 'footman', { x: -40, z: -10 });
  const near = freeze(world, spawn(world, 1, 'footman', { x: -34, z: -8 }));
  const named = freeze(world, spawn(world, 1, 'footman', { x: -40, z: 2 }));
  command(world, new Set([mine.id]), 'attack', named, named.id);
  for (let tick = 0; tick < 8 / DT; tick++) step(world, DT);
  assert.ok(named.hp < named.maxHp, 'the named target was struck');
  assert.equal(near.hp, near.maxHp);
});

test('a soldier that cannot strike its named target strikes an enemy already in reach', () => {
  const world = empty();
  const mine = spawn(world, SEAT, 'footman', { x: -40, z: 0 });
  const near = freeze(world, spawn(world, 1, 'footman', { x: -40, z: 1.2 }));
  const named = freeze(world, spawn(world, 1, 'footman', { x: -40, z: 12 }));
  command(world, new Set([mine.id]), 'attack', named, named.id);
  for (let tick = 0; tick < 3 / DT; tick++) step(world, DT);
  assert.ok(near.hp < near.maxHp, 'the enemy in reach was struck');
  assert.equal(mine.target, named.id, 'the named target stays the preferred one');
});

test('detached troops give up a named target that runs beyond the limit', () => {
  const world = empty();
  const mine = [0, 1, 2].map(i => spawn(world, SEAT, 'footman', { x: -42 + i * 2, z: -20 }));
  const named = freeze(world, spawn(world, 1, 'footman', { x: -40, z: -8 }));
  const place = { x: named.x, z: named.z };
  command(world, new Set(mine.map(unit => unit.id)), 'attack', place, named.id);
  Object.assign(named, { speed: 6, order: 'move', goal: { x: -40, z: 60 } });
  let furthest = 0;
  for (let tick = 0; tick < 30 / DT; tick++) {
    step(world, DT);
    furthest = Math.max(furthest, distance(centre(mine), place));
  }
  assert.ok(distance(named, place) > 45, 'the target ran');
  assert.ok(furthest <= 25 + TOLERANCE, `went ${furthest} m`);
  assert.ok(distance(centre(mine), place) <= 6, `ended ${distance(centre(mine), place)} m from the place`);
});

for (const kind of ['gate', 'base'] as const) {
  test(`an Attack on a ${kind === 'base' ? 'Keep' : 'Gate'} keeps its target`, () => {
    const { world, sides } = engagementWorld('line', 'footman', 20, 50);
    for (const unit of sides[1]) unit.hp = 0;
    const structure = world.units.find(unit => unit.kind === kind && unit.team === 1)!;
    const foe = freeze(world, spawn(world, 1, 'footman', { x: -40, z: -10 }));
    commandRegiment(world, SEAT, 0, 'attack', structure, structure.id);
    for (let tick = 0; tick < 12 / DT; tick++) step(world, DT);
    assert.equal(regimentOf(world).target, structure.id);
    assert.ok(soldiers(sides[0]).every(unit => unit.target === structure.id), 'every soldier keeps the Structure');
    assert.equal(foe.hp, foe.maxHp, 'the soldiers go past an enemy by the road, as before');
  });
}
