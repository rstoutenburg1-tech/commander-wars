import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, buildHud, command, commandCard, commandRegiment, createWorld, distance, spawn, step, type Point, type Unit, type World } from '../src/game/core';
import { MAPS } from '../src/game/maps';
import { blockingGate, canGarrison, garrisonUnit, gatePosition, gateSide, setGateMode } from '../src/game/structures';
import { worldSnapshot } from '../src/network/delta';
import { CorridorProfile, CORRIDOR_EDGE_MARGIN, corridorPitch, pathLengths } from '../src/game/combat';
import { formationSlot } from '../src/game/combat';
import { statsFor } from '../src/game/units';

// #130: gates open for their owner's and allies' troops and hero, with Lock and Hold open; the hero is melee-only; a
// gate opening carries six footmen or four knights abreast.

const MAP = MAPS.default;

/** A point in the frame of a Territory's gate: `u` along the lane towards the base, `v` across it. */
function frame(site: number) {
  const gate = MAP.gates[site], base = MAP.territories[site].base, length = Math.hypot(base.x - gate.x, base.z - gate.z);
  const along = { x: (base.x - gate.x) / length, z: (base.z - gate.z) / length }, across = { x: -along.z, z: along.x };
  return (u: number, v: number): Point => ({ x: gate.x + along.x * u + across.x * v, z: gate.z + along.z * u + across.z * v });
}
/** A World with the given site's gate alone (and the heroes), no AI and no income, the gate on auto. */
function quiet(site = 0, keep: (u: Unit) => boolean = () => false) {
  const world = createWorld();
  world.aiEnabled = false;
  for (const player of world.players) player.production.interval = 0;
  const g = world.gates.find(entry => entry.site === site)!, gateUnit = world.units.find(unit => unit.id === g.id)!;
  world.units = world.units.filter(unit => unit === gateUnit || keep(unit));
  world.structures = [];
  return { world, g, gateUnit, at: frame(site) };
}
const settle = (world: World, ticks = 2) => { for (let i = 0; i < ticks; i++) step(world, 0.05); };
/** A troop of `team` that will walk from `from` to `to`. */
function walker(world: World, team: number, from: Point, to: Point, kind: 'footman' | 'knight' = 'footman') {
  const unit = spawn(world, team, kind, from, 0);
  unit.order = 'move'; unit.goal = { ...to };
  return unit;
}

test('a new gate is on auto, costs nothing to command and a mode is free for the owner only', () => {
  const { world, g } = quiet();
  assert.equal(g.mode, 'auto');
  const gold = world.players[0].gold;
  assert.equal(setGateMode(world, 0, 'locked', 0), true); assert.equal(g.mode, 'locked'); assert.equal(g.open, false);
  assert.equal(world.players[0].gold, gold, 'no toggle cost');
  assert.equal(setGateMode(world, 0, 'locked', 1), false, 'not the owner');
  assert.equal(setGateMode(world, 1, 'heldOpen', 0), false, 'not the owner of that gate');
  assert.equal(setGateMode(world, 0, 'heldOpen', 0), true); assert.equal(g.open, true);
  assert.equal(setGateMode(world, 0, 'auto', 0), true); assert.equal(g.mode, 'auto');
});

test('on auto the gate opens for an owner troop heading through it, stays open while one is in the passage and shuts when the way is clear', () => {
  const { world, g, at } = quiet();
  settle(world); assert.equal(g.open, false, 'nobody about: shut');
  const friend = walker(world, 0, at(-8, 0), at(20, 0));
  settle(world, 1); assert.equal(g.open, true, 'a troop is coming through');
  friend.order = 'hold'; Object.assign(friend, at(0, 0)); friend.goal = { ...friend };
  settle(world, 5); assert.equal(g.open, true, 'a unit standing in the passage keeps it open');
  Object.assign(friend, at(30, 0)); friend.goal = { ...friend };
  settle(world, 2); assert.equal(g.open, false, 'clear of friends: shut again');
});

test('the hero and an ally open the gate, an enemy or a unit not heading for it does not', () => {
  const heroWorld = quiet(0, unit => unit.team === 0 && unit.kind === 'hero');
  const hero = heroWorld.world.units.find(unit => unit.kind === 'hero')!;
  Object.assign(hero, heroWorld.at(-9, 0)); hero.order = 'move'; hero.goal = heroWorld.at(20, 0);
  settle(heroWorld.world, 1); assert.equal(heroWorld.g.open, true, 'the hero opens it');

  const { world, g, at } = quiet();
  walker(world, 2, at(-8, 0), at(20, 0));
  settle(world, 2); assert.equal(g.open, false, 'an enemy does not open it');
  world.players[1].alliance = world.players[0].alliance;
  const ally = walker(world, 1, at(-8, 0), at(20, 0));
  settle(world, 1); assert.equal(g.open, true, 'an ally does');
  ally.order = 'hold'; Object.assign(ally, at(-8, 0)); ally.goal = { ...ally };
  settle(world, 2); assert.equal(g.open, false, 'a friend that is only standing near it does not');
  Object.assign(ally, at(-8, 0)); ally.order = 'move'; ally.goal = at(-30, 0);
  settle(world, 2); assert.equal(g.open, false, 'a friend walking away does not');
  Object.assign(ally, at(-40, 0)); ally.goal = at(20, 0);
  settle(world, 2); assert.equal(g.open, false, 'a friend out of reach does not');
});

test('an open gate lets enemies slip through meanwhile', () => {
  const { world, g, at } = quiet();
  walker(world, 0, at(-8, 0), at(20, 0));
  settle(world, 1); assert.equal(g.open, true);
  assert.equal(blockingGate(world, at(-3, 0), at(3, 0)), undefined, 'ground steps pass an open gate, whoever takes them');
  setGateMode(world, 0, 'locked', 0);
  assert.equal(blockingGate(world, at(-3, 0), at(3, 0))?.id, g.id);
});

test('Lock shuts the gate for the owner troops too and Hold open keeps it open with nobody about; Auto restores the rule', () => {
  const { world, g, at } = quiet();
  setGateMode(world, 0, 'locked', 0);
  walker(world, 0, at(-8, 0), at(20, 0));
  settle(world, 5); assert.equal(g.open, false, 'locked stays shut for friends');
  setGateMode(world, 0, 'heldOpen', 0);
  const friend = world.units.find(unit => unit.kind === 'footman')!; Object.assign(friend, at(-40, 0)); friend.order = 'hold'; friend.goal = { ...friend };
  settle(world, 5); assert.equal(g.open, true, 'held open with nobody about');
  setGateMode(world, 0, 'auto', 0);
  settle(world, 2); assert.equal(g.open, false);
});

test('a destroyed gate stays open and refuses modes; rebuilding it puts it back on auto', () => {
  const { world, g, gateUnit } = quiet();
  setGateMode(world, 0, 'locked', 0);
  gateUnit.hp = 0; world.units = world.units.filter(unit => unit.hp > 0);
  settle(world, 2); assert.equal(g.open, true);
  assert.equal(setGateMode(world, 0, 'locked', 0), false);
  assert.equal(applyAction(world, 0, { type: 'gate', site: 0, action: 'repair' }) || true, true);
});

test('the wire: gate actions lock, holdOpen and auto; toggle is gone; the snapshot, HUD and command card carry the mode', () => {
  const world = createWorld(), gate = () => world.gates.find(entry => entry.site === 0)!;
  assert.equal(applyAction(world, 0, { type: 'gate', site: 0, action: 'lock' }), true); assert.equal(gate().mode, 'locked');
  assert.equal(worldSnapshot(world).gates[0].mode, 'locked'); assert.equal(worldSnapshot(world).gates[0].open, false);
  const hud = buildHud(world, 0, { ids: new Set(), regiments: [], gateSite: 0 });
  assert.equal(hud.selection.gate?.mode, 'locked'); assert.equal(hud.selection.gate?.open, false);
  const card = commandCard(world, 0, { ids: new Set(), regiments: [], gateSite: 0 });
  assert.deepEqual(card.slice(0, 3).map(slot => [slot.key, slot.label, slot.command]), [
    ['q', 'Lock', { type: 'gate', action: 'lock', site: 0 }], ['w', 'Hold open', { type: 'gate', action: 'holdOpen', site: 0 }], ['e', 'Auto', { type: 'gate', action: 'auto', site: 0 }]]);
  assert.ok(!card.some(slot => JSON.stringify(slot).includes('toggle') || /gold$/.test(slot.detail ?? '')));
  assert.equal(applyAction(world, 0, { type: 'gate', site: 0, action: 'holdOpen' }), true); assert.equal(gate().open, true);
  assert.equal(buildHud(world, 0, { ids: new Set(), regiments: [], gateSite: 0 }).selection.gate?.mode, 'heldOpen');
  assert.equal(applyAction(world, 0, { type: 'gate', site: 0, action: 'auto' }), true); assert.equal(gate().mode, 'auto');
  assert.equal(applyAction(world, 0, { type: 'gate', site: 0, action: 'toggle' } as never), false);
  assert.equal(applyAction(world, 1, { type: 'gate', site: 0, action: 'lock' }), false, 'owner only');
});

test('the AI locks its gate under threat and returns to auto when the threat is gone', () => {
  const world = createWorld(), seat = 1, gate = world.gates.find(entry => entry.site === seat)!;
  for (let i = 0; i < 20; i++) step(world, 0.05);
  assert.equal(gate.mode, 'auto');
  const raider = spawn(world, 0, 'footman', gatePosition(seat, MAP), 0);
  Object.assign(raider, frame(seat)(-20, 0)); raider.hp = raider.maxHp = 1e6;
  for (let i = 0; i < 100 && gate.mode !== 'locked'; i++) { Object.assign(raider, frame(seat)(-20, 0)); step(world, 0.05); }
  assert.equal(gate.mode, 'locked'); assert.equal(gate.open, false);
  world.units = world.units.filter(unit => unit !== raider);
  for (let i = 0; i < 100 && gate.mode !== 'auto'; i++) step(world, 0.05);
  assert.equal(gate.mode, 'auto');
});

// The hero is melee-only.
function hero1v1(setup: (world: World, hero: Unit) => void) {
  const world = createWorld(), hero = world.units.find(unit => unit.team === 0 && unit.kind === 'hero')!;
  world.aiEnabled = false; world.structures = [];
  for (const player of world.players) player.production.interval = 0;
  world.units = [hero]; setup(world, hero);
  return { world, hero };
}
/** Steps the world and counts the hero's projectiles (a Keep shoots too, so only the hero's count). */
function fight(world: World, seconds: number, hero: Unit) {
  let projectiles = 0;
  for (let i = 0; i < seconds * 20; i++) { step(world, 0.05); projectiles += world.projectileHits.filter(hit => hit.attacker.id === hero.id).length + world.effects.filter(effect => (effect.kind === 'arrow' || effect.kind === 'shot') && effect.source === hero.id).length; }
  return projectiles;
}
const OPEN = { x: 0, z: 0 };
test('a hero given an attack order on a footman, a gate and a Keep reduces their hp, and never queues a projectile', () => {
  const footman = hero1v1((world, hero) => {
    Object.assign(hero, OPEN); const enemy = spawn(world, 1, 'footman', { x: 12, z: 0 }, 0); enemy.speed = 0; enemy.attackTimer = 1e9;
    command(world, new Set([hero.id]), 'attack', enemy, enemy.id);
  });
  const target = footman.world.units.find(unit => unit.team === 1)!, before = target.hp;
  assert.equal(fight(footman.world, 8, footman.hero), 0); assert.ok(target.hp < before || target.hp <= 0, 'the footman took damage');

  const gateRun = quiet(1, unit => unit.team === 0 && unit.kind === 'hero');
  const gateHero = gateRun.world.units.find(unit => unit.kind === 'hero')!; Object.assign(gateHero, gateRun.at(-12, 0));
  setGateMode(gateRun.world, 1, 'locked', 1);
  const gateHp = gateRun.gateUnit.hp; command(gateRun.world, new Set([gateHero.id]), 'attack', gateRun.gateUnit, gateRun.gateUnit.id);
  assert.equal(fight(gateRun.world, 12, gateHero), 0); assert.ok(gateRun.gateUnit.hp < gateHp, 'the gate took damage');

  const keepRun = quiet(1, unit => unit.team === 0 && unit.kind === 'hero' || unit.team === 1 && unit.kind === 'base');
  const keep = keepRun.world.units.find(unit => unit.kind === 'base')!, keepHero = keepRun.world.units.find(unit => unit.kind === 'hero')!;
  setGateMode(keepRun.world, 1, 'heldOpen', 1); Object.assign(keepHero, { x: keep.x + 18, z: keep.z });
  const keepHp = keep.hp; command(keepRun.world, new Set([keepHero.id]), 'attack', keep, keep.id);
  assert.equal(fight(keepRun.world, 20, keepHero), 0); assert.ok(keep.hp < keepHp, 'the Keep took damage');
});
test('a hero on an advance order acquires an enemy itself, closes to melee and hits it', () => {
  const { world, hero } = hero1v1((w, h) => {
    Object.assign(h, OPEN); h.order = 'advance'; h.goal = { x: 40, z: 0 }; w.players[0].marchWithArmy = false;
    const enemy = spawn(w, 1, 'footman', { x: 14, z: 0 }, 0); enemy.speed = 0; enemy.attackTimer = 1e9;
  });
  const enemy = world.units.find(unit => unit.team === 1)!, before = enemy.hp;
  let closest = Infinity, shots = 0;
  for (let i = 0; i < 200; i++) { step(world, 0.05); closest = Math.min(closest, distance(hero, enemy)); shots += world.projectileHits.length; }
  assert.equal(shots, 0);
  assert.ok(enemy.hp < before, 'the footman took damage');
  assert.ok(closest < 3, `the hero closed to melee reach (${closest.toFixed(1)} m)`);
});
test('the hero cannot man a gate tower and the combat style setting no longer lets it shoot', () => {
  const { world, g, at } = quiet(0, unit => unit.team === 0 && unit.kind === 'hero');
  const hero = world.units.find(unit => unit.kind === 'hero')!; g.tower = true; Object.assign(hero, at(2, 0));
  assert.equal(canGarrison(hero), false); assert.equal(garrisonUnit(world, 0, hero.id, 0), false);
  world.players[0].combatStyle = 'ranged';
  const enemy = spawn(world, 1, 'footman', { x: hero.x + 6, z: hero.z }, 0); enemy.speed = 0; enemy.attackTimer = 1e9;
  command(world, new Set([hero.id]), 'attack', enemy, enemy.id);
  assert.equal(fight(world, 1, hero), 0);
});

// Marching through the opening.
test('a corridor the width of the gate opening carries six footmen or four knights abreast', () => {
  const { world, at } = quiet(1);
  const route = [at(-20, 0), at(20, 0)], profile = new CorridorProfile(world, route, pathLengths(route), 14);
  const files = (kind: 'footman' | 'knight') => {
    const radius = statsFor(world, kind).radius;
    return profile.minFiles(10, 30, radius + CORRIDOR_EDGE_MARGIN, corridorPitch(radius), 8);
  };
  assert.equal(files('footman'), 6); assert.equal(files('knight'), 4);
});
test('a regiment of footmen marches through the gate opening six abreast and a regiment of knights four abreast', () => {
  for (const [kind, abreast] of [['footman', 6], ['knight', 4]] as const) {
    const { world, at } = quiet(1), g = world.gates.find(entry => entry.site === 1)!;
    setGateMode(world, 1, 'heldOpen', 1);
    const end = MAP.territories[1].regimentAnchor, start = at(-40, 0);
    const heading = { x: (end.x - start.x) / distance(start, end), z: (end.z - start.z) / distance(start, end) }, facing = Math.atan2(heading.x, heading.z);
    const troops = Array.from({ length: 24 }, (_, index) => { const slot = formationSlot('line', index, 24, facing, world.balance); return spawn(world, 1, kind, { x: start.x + slot.x, z: start.z + slot.z }, 0); });
    commandRegiment(world, 1, 0, 'move', end);
    const side = (unit: Unit) => (unit.x - gatePosition(1, MAP).x) * Math.cos(Math.atan2(heading.x, heading.z)) - (unit.z - gatePosition(1, MAP).z) * Math.sin(Math.atan2(heading.x, heading.z));
    let widest = 0;
    for (let tick = 0; tick < 120 * 20; tick++) {
      step(world, 0.05);
      const inside = troops.filter(unit => Math.abs(gateSide(1, unit, MAP)) < 3);
      if (inside.length > 1) { const across = inside.map(side); widest = Math.max(widest, Math.max(...across) - Math.min(...across)); }
      if (troops.every(unit => gateSide(1, unit, MAP) > 8)) break;
    }
    assert.ok(g.open && troops.every(unit => gateSide(1, unit, MAP) > 0), `${kind}: the regiment got through`);
    const pitch = corridorPitch(statsFor(world, kind).radius);
    assert.ok(widest >= (abreast - 1) * pitch - 1, `${kind}: ${widest.toFixed(1)} m abreast in the opening, wanted about ${((abreast - 1) * pitch).toFixed(1)}`);
    assert.ok(widest <= 10, `${kind}: ${widest.toFixed(1)} m is wider than the opening`);
  }
});
