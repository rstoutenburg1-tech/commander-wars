import assert from 'node:assert/strict';
import test from 'node:test';
import { foeInReach } from '../src/game/combat';
import { command, commandRegiment, distance, spawn, step, type Point, type Unit, type World } from '../src/game/core';
import { engagementWorld, inReach } from './fixtures/engagement-scenario';
import { jitter } from './fixtures/jitter';
import type { Start } from './fixtures/places';

// #227: an Attack on one enemy unit is fought by the whole Regiment, and the named target does not drag it away.

const DT = 0.05, SEAT = 0;
/** Slack on the 25 m for a block of bodies: the centre of a settled block and the overshoot of a running one. */
const TOLERANCE = 3;

type Mode = 'advance' | 'advanceHeroLeaves' | 'footman' | 'heroBehind' | 'heroLeaves';
const STARTS: Start[] = ['broad', 'deep', 'loose'];

const soldiers = (side: readonly Unit[]) => side.filter(unit => unit.hp > 0);
const centre = (units: readonly Unit[]) => ({ x: units.reduce((s, u) => s + u.x, 0) / units.length, z: units.reduce((s, u) => s + u.z, 0) / units.length });
const regimentOf = (world: World) => world.regiments.find(entry => entry.team === SEAT && entry.index === 0)!;

/** 35 footmen against 20 footmen and a hero; blows struck and enemy losses over 30 s after contact, the mean of `SETUPS` runs. */
const SETUPS = 4;
/** An Attack on a footman kills as many as an Advance over many set-ups (0.95 to 1.05 of it), but one mean of four strays by a fifth either way. */
const FOOTMAN_SETUPS = 12;
function fight(start: Start, mode: Mode, run: number) {
  const { world, sides } = engagementWorld(start, 'footman', 35, 50);
  jitter(sides, run);
  for (const unit of sides[1].slice(20)) unit.hp = 0;
  const foes = sides[1].slice(0, 20);
  // The Advance these are measured against is one that engages from three leashes, which is an AI player's now (ADR 0014 amendment 4).
  world.players[SEAT].controller = 'ai';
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
      if (mode === 'heroLeaves' || mode === 'advanceHeroLeaves') Object.assign(hero, { order: 'move', goal: { x: 10, z: 60 } });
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
const result = (start: Start, mode: Mode, setups: number) => {
  const key = `${start}:${mode}:${setups}`;
  let run = runs.get(key);
  if (!run) {
    const all = Array.from({ length: setups }, (_, i) => fight(start, mode, i)), mean = (of: 'blows' | 'losses') => all.reduce((sum, one) => sum + one[of], 0) / setups;
    runs.set(key, run = { blows: mean('blows'), losses: mean('losses') });
  }
  return run;
};

// Each Attack is measured against an Advance in the same fight: a hero who walks away under the one walks away under the other (#228).
for (const start of STARTS) for (const [mode, name, measure] of [['footman', 'a footman', 'advance'], ['heroBehind', 'a hero behind its men', 'advance'], ['heroLeaves', 'a hero that walks away', 'advanceHeroLeaves']] as const) {
  test(`${start}: an Attack on ${name} strikes and kills at least 80% as much as an Advance`, t => {
    const setups = mode === 'footman' ? FOOTMAN_SETUPS : SETUPS, advance = result(start, measure, setups), attack = result(start, mode, setups);
    t.diagnostic(`Attack ${attack.blows} blows, ${attack.losses} losses; Advance ${advance.blows} blows, ${advance.losses} losses`);
    assert.ok(attack.blows >= advance.blows * 0.8, `blows ${attack.blows} against ${advance.blows} under an Advance`);
    assert.ok(attack.losses >= advance.losses * 0.8, `enemy losses ${attack.losses} against ${advance.losses} under an Advance`);
  });
}

/** 35 footmen ordered onto a lone hero 15 m off, which then runs far. The hero cannot die and does not strike. */
function runningHero() {
  const { world, sides } = engagementWorld('broad', 'footman', 35, 50);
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
  const { world, sides } = engagementWorld('broad', 'footman', 35, 50);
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
  const killed = Array.from({ length: SETUPS }, (_, run) => {
    const { world, sides } = engagementWorld('broad', 'footman', 35, 30), foes = sides[1];
    jitter(sides, run);
    commandRegiment(world, SEAT, 0, 'attack', foes[10], foes[10].id);
    for (let tick = 0; tick < 6 / DT; tick++) step(world, DT);
    foes[10].hp = 0;
    const before = soldiers(foes).length;
    for (let tick = 0; tick < 20 / DT; tick++) step(world, DT);
    return before - soldiers(foes).length;
  });
  assert.ok(killed.reduce((sum, count) => sum + count, 0) / SETUPS > 4, `killed ${killed.join(', ')} more`);
});

/** Frozen enemies for the single-soldier cases: they neither move, strike nor die. */
const freeze = (world: World, unit: Unit) => Object.assign(unit, { speed: 0, attackTimer: 1e9, hp: 1e6, maxHp: 1e6, tactical: true, order: 'hold', goal: { x: unit.x, z: unit.z } });
function empty() {
  const { world } = engagementWorld('broad', 'footman', 1, 50);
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
    const { world, sides } = engagementWorld('broad', 'footman', 20, 50);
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

// ---- A fighting soldier keeps to his enemy (ADR 0017, #266) ----

/** The enemy each soldier can strike from where he stands and has chosen. */
const foes = (world: World, units: readonly Unit[]) => new Map(units.filter(u => u.hp > 0).flatMap(u => { const foe = foeInReach(world, u); return foe ? [[u.id, foe] as const] : []; }));
/**
 * Steps the World and checks that nobody whose enemy was alive and in reach when a step began has left him in it, but to spread the blows (ADR 0014 amendment 5): for one he can strike from where he stands and
 * that fewer men are on. Returns how often that was looked at.
 */
function keepTheirs(world: World, units: readonly Unit[], seconds: number) {
  let looked = 0;
  for (let tick = 0; tick < seconds / 0.05; tick++) {
    for (const r of world.regiments) r.cohesion = 100; // a rout is an order to run
    const before = foes(world, units), on = (id: number) => units.filter(u => u.hp > 0 && (u.autoTarget ?? u.target) === id).length, crowds = new Map([...new Set([...before.values()].map(foe => foe.id))].map(id => [id, on(id)]));
    step(world, 0.05);
    for (const unit of units) {
      const foe = before.get(unit.id);
      if (!foe || foe.hp <= 0 || unit.hp <= 0) continue;
      looked++;
      const now = unit.autoTarget ?? unit.target;
      if (now !== undefined && now !== foe.id && foeInReach(world, unit) && (crowds.get(now) ?? 0) + 2 <= crowds.get(foe.id)!) continue;
      assert.equal(now, foe.id, `soldier ${unit.id} left his enemy at ${world.time.toFixed(2)} s`);
    }
  }
  return looked;
}

for (const start of STARTS) for (const order of ['advance', 'attack'] as const) {
  test(`${start}: ${order === 'attack' ? 'an Attack on another enemy' : 'another Advance'} in a fight takes nobody from the living enemy he has in reach`, () => {
    const { world, sides: [mine, theirs] } = engagementWorld(start, 'footman', 30, 30), steady = () => { for (const r of world.regiments) r.cohesion = 100; };
    for (let tick = 0; tick < 40 / DT && !mine.some(u => inReach(world, u)); tick++) step(world, DT);
    for (let tick = 0; tick < 4 / DT; tick++) { step(world, DT); steady(); }
    const before = foes(world, mine), from = new Map(mine.map(u => [u.id, { x: u.x, z: u.z }]));
    assert.ok(before.size >= 6, `${before.size} men are fighting`);
    if (order === 'advance') commandRegiment(world, SEAT, 0, 'advance', { x: -10, z: 30 });
    else { const other = soldiers(theirs).sort((a, b) => b.z - a.z)[0]; commandRegiment(world, SEAT, 0, 'attack', other, other.id); }
    for (const [id, foe] of before) assert.equal(mine.find(u => u.id === id)!.autoTarget, foe.id);
    assert.ok(keepTheirs(world, mine, 1.5) > 60);
    for (const [id, foe] of before) {
      const unit = mine.find(u => u.id === id)!;
      if (unit.hp > 0 && foe.hp > 0) assert.ok(distance(unit, from.get(id)!) < 2, `soldier ${id} walked ${distance(unit, from.get(id)!).toFixed(1)} m`);
    }
  });
}
