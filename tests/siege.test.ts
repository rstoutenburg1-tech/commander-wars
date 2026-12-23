import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, bodyOverlapsBlockedGround, command, createWorld, defaultSettings, distance, routeOnMap, segmentCrossesBlockedGround, spawn, step, type Point, type Unit, type World } from '../src/game/core';
import { obstacleFile } from './fixtures/solid-match';
import { MAPS, terrainBlocksAt } from '../src/game/maps';
import { gateSide, setGateMode } from '../src/game/structures';
import { artillerySpec, assignSlotIndices, ordinaryAttackModifier, resolveSiegeImpact, stepCombat, troopFormationSlots, type Formation } from '../src/game/combat';
import { hasUnitFlag, isSiegeEngine, refreshStats, statsFor, trainableTroopKinds, unitDefinition } from '../src/game/units';
import { stepEconomy, unlocked, unlockRequirement } from '../src/game/economy';
import { stepAI } from '../src/game/ai';

// #151: siege engines. A ram (slow, tough, strong against gates, nearly useless against soldiers, strikes a gate only while
// its passage is clear) and a catapult (long range with a minimum, an arcing shot with flight time and a small area, bonus
// against the Keep and gate towers). Both are trained like troops, unlocked by Keep Tier, and stand only at a formation's rear.

const TICK = 0.05, SITE = 1, ATTACKER = 0;
const MAP = MAPS.default;

/** A point in the frame of a Territory's gate: `u` metres towards its Keep (negative: outside), `v` across the lane. */
function frame(site: number) {
  const gate = MAP.gates[site], base = MAP.territories[site].base, length = Math.hypot(base.x - gate.x, base.z - gate.z);
  const along = { x: (base.x - gate.x) / length, z: (base.z - gate.z) / length }, across = { x: -along.z, z: along.x };
  return (u: number, v = 0): Point => ({ x: gate.x + along.x * u + across.x * v, z: gate.z + along.z * u + across.z * v });
}
/** The World with only `site`'s gate (locked) and Keep standing, no AI, no income and no automatic engagement unless asked. */
function quiet(site = SITE) {
  const world = createWorld();
  world.aiEnabled = false;
  for (const player of world.players) { player.production.interval = 0; player.autoTracking = false; }
  const g = world.gates.find(entry => entry.site === site)!, gate = world.units.find(unit => unit.id === g.id)!, keep = world.units.find(unit => unit.team === site && unit.kind === 'base')!;
  world.units = [gate, keep]; world.structures = [];
  g.mode = 'locked'; g.open = false;
  return { world, g, gate, keep, at: frame(site) };
}
const run = (world: World, seconds: number, each?: () => void) => { for (let t = 0; t < seconds / TICK; t++) { step(world, TICK); each?.(); } };
/** Seconds of the given world's damage dealt to `target` by `attacker` alone, over `seconds`. */
function damageOver(world: World, target: Unit, seconds: number) {
  const before = target.hp;
  run(world, seconds);
  return before - Math.max(0, target.hp);
}

test('the ram and the catapult are trainable siege troops chosen by role flags, with large bodies and Balance numbers', () => {
  const world = createWorld();
  const kinds = trainableTroopKinds().filter(kind => isSiegeEngine(kind));
  assert.deepEqual([...kinds].sort(), ['catapult', 'ram']);
  for (const kind of kinds) {
    const definition = unitDefinition(kind);
    assert.equal(definition.category, 'troop');
    assert.equal(definition.flags.siege, true);
    assert.equal(definition.flags.canGarrison, false);
    assert.equal(definition.flags.rangedTroop, false, 'siege engines never stand in the ranged ranks');
    assert.equal(definition.footprint, undefined, 'a moving engine does not block ground like a building');
    assert.ok(definition.model.size && definition.model.size.halfDepth >= 2, `${kind} has a presentation size`);
    assert.ok(statsFor(world, kind).radius >= 1.4, `${kind} is a large body`);
    assert.ok(world.balance.troopCosts[kind].gold > world.balance.troopCosts.knight.gold);
  }
  assert.equal(hasUnitFlag('ram', 'ram'), true);
  assert.equal(hasUnitFlag('catapult', 'artillery'), true);
  assert.ok(statsFor(world, 'ram').speed < statsFor(world, 'footman').speed, 'the ram is slow');
  assert.ok(statsFor(world, 'catapult').speed < statsFor(world, 'footman').speed, 'the catapult is slow');
  assert.ok(statsFor(world, 'ram').hp > statsFor(world, 'knight').hp * 3, 'the ram is tough');
  assert.ok(statsFor(world, 'catapult').hp < statsFor(world, 'footman').hp * 2, 'the catapult is fragile');
  assert.ok(statsFor(world, 'catapult').range > statsFor(world, 'musketeer').range * 3, 'the catapult outranges every soldier and the Keep');
  assert.ok(statsFor(world, 'catapult').range > statsFor(world, 'base').range);
  const spec = artillerySpec(world, 'catapult')!;
  assert.ok(spec.minRange > 5 && spec.minRange < statsFor(world, 'catapult').range && spec.area > 1 && spec.area < 5);
  assert.equal(artillerySpec(world, 'ram'), undefined);
});

test('siege engines unlock by Keep Tier (ram at 2, catapult at 3), not by Barracks level, and come out of a wave', () => {
  const world = createWorld();
  world.aiEnabled = false;
  const player = world.players[0];
  const barracks = world.structures.find(structure => structure.team === 0 && structure.structure === 'barracks')!;
  barracks.level = 3;
  assert.equal(unlocked(world, 0, 'knight'), true);
  assert.equal(unlocked(world, 0, 'ram'), false, 'Barracks 3 does not unlock a ram');
  assert.equal(unlocked(world, 0, 'catapult'), false);
  assert.equal(unlockRequirement(world, 'ram'), 'Requires Keep Tier 2');
  assert.equal(unlockRequirement(world, 'catapult'), 'Requires Keep Tier 3');
  assert.equal(unlockRequirement(world, 'knight'), 'Requires Barracks 3');
  assert.equal(applyAction(world, 0, { type: 'roster', kind: 'ram', delta: 1 }), false);
  player.tier = 2;
  assert.equal(unlocked(world, 0, 'ram'), true);
  assert.equal(unlocked(world, 0, 'catapult'), false);
  player.tier = 3;
  assert.equal(unlocked(world, 0, 'catapult'), true);
  player.production.counts = Object.fromEntries(trainableTroopKinds().map(kind => [kind, 0]));
  assert.equal(applyAction(world, 0, { type: 'roster', kind: 'ram', delta: 1 }), true);
  assert.equal(applyAction(world, 0, { type: 'roster', kind: 'catapult', delta: 1 }), true);
  Object.assign(player, { gold: 2000, wood: 2000, ore: 2000 });
  player.production.timer = 0;
  stepEconomy(world, TICK);
  assert.equal(world.units.filter(unit => unit.team === 0 && unit.kind === 'ram').length, 1);
  assert.equal(world.units.filter(unit => unit.team === 0 && unit.kind === 'catapult').length, 1);
});

test('siege engines never join the ranks: they take a rear place behind every soldier and the hero, in every formation', () => {
  const world = createWorld();
  const start = { x: -100, z: -40 };
  for (const formation of ['line', 'wall', 'wedge', 'column'] as Formation[]) for (const [melee, ranged, engines, hero] of [[10, 4, 2, false], [6, 0, 4, true], [0, 5, 1, false], [0, 0, 3, false], [12, 6, 1, true]] as const) for (const facing of [0, Math.PI / 2, -2.1]) {
    const troops: Unit[] = [
      ...Array.from({ length: engines }, (_, i) => spawn(world, 3, i % 2 ? 'catapult' : 'ram', { ...start }, 5)),
      ...Array.from({ length: melee }, () => spawn(world, 3, 'footman', { ...start }, 5)),
      ...Array.from({ length: ranged }, () => spawn(world, 3, 'archer', { ...start }, 5)),
    ];
    assignSlotIndices(troops);
    const leader = hero ? [{ ...troops[0], id: 99999, kind: 'hero' } as Unit] : [];
    const slots = troopFormationSlots(formation, [...troops, ...leader], facing, world.balance);
    const forward = (p: Point) => p.x * Math.sin(facing) + p.z * Math.cos(facing);
    const soldiers = [...troops.filter(unit => !isSiegeEngine(unit.kind)), ...leader], machines = troops.filter(unit => isSiegeEngine(unit.kind));
    const rear = Math.min(...soldiers.map(unit => forward(slots.get(unit.id)!)));
    for (const machine of machines) {
      const place = slots.get(machine.id)!;
      if (soldiers.length) assert.ok(forward(place) <= rear - world.balance.tuning.siege.rankSpacing + 1e-9, `${formation}: an engine stands behind the last rank`);
      for (const other of machines) if (other !== machine) assert.ok(distance(place, slots.get(other.id)!) >= statsFor(world, 'ram').radius * 2, `${formation}: engines stand clear of each other`);
    }
    // Soldiers stand exactly as they would without the engines.
    const without = troopFormationSlots(formation, [...troops.filter(unit => !isSiegeEngine(unit.kind)), ...leader], facing, world.balance);
    for (const unit of soldiers) assert.deepEqual(slots.get(unit.id), without.get(unit.id));
    world.units = world.units.filter(unit => !troops.includes(unit));
  }
});

test('a ram strikes a locked gate from reach without crossing it, many times harder than a footman does', () => {
  const ramDamage = (() => {
    const { world, gate, at } = quiet();
    const ram = spawn(world, ATTACKER, 'ram', at(-14), 3);
    command(world, new Set([ram.id]), 'attack', undefined, gate.id, [], ATTACKER);
    let crossed = false, closest = Infinity;
    const before = gate.hp;
    run(world, 60, () => { if (gateSide(SITE, ram, world.map) > 0) crossed = true; closest = Math.min(closest, -gateSide(SITE, ram, world.map)); });
    assert.equal(crossed, false, 'the ram never passes the closed gate');
    assert.ok(closest > 0.2, `the ram strikes from reach (closest ${closest.toFixed(2)} m from the gate line)`);
    return before - gate.hp;
  })();
  const footmanDamage = (() => {
    const { world, gate, at } = quiet();
    const footman = spawn(world, ATTACKER, 'footman', at(-14), 3);
    command(world, new Set([footman.id]), 'attack', undefined, gate.id, [], ATTACKER);
    const before = gate.hp; run(world, 60); return before - gate.hp;
  })();
  assert.ok(ramDamage > 0, 'the ram damages the gate');
  assert.ok(ramDamage >= footmanDamage * 6, `a ram (${ramDamage.toFixed(0)}) is worth many footmen (${footmanDamage.toFixed(0)}) at a gate`);
});

test('a ram does not strike a gate while a defender stands at its passage, and strikes once the passage is clear', () => {
  const { world, gate, at } = quiet();
  const ram = spawn(world, ATTACKER, 'ram', at(-14), 3);
  command(world, new Set([ram.id]), 'attack', undefined, gate.id, [], ATTACKER);
  const defender = spawn(world, SITE, 'footman', at(-2, 3), 0);
  defender.order = 'hold';
  defender.hp = defender.maxHp = 1e6;
  assert.equal(damageOver(world, gate, 30), 0, 'held passage: no blow lands');
  assert.ok(distance(ram, gate) - statsFor(world, 'gate').radius <= ram.range + 0.5, 'the ram waits in reach');
  world.units = world.units.filter(unit => unit !== defender);
  assert.ok(damageOver(world, gate, 10) > 0, 'clear passage: the ram strikes');
});

test('a siege engine is heavy: a soldier walking head-on into a ram on hold does not shove it off its place (#142 join)', () => {
  // An enemy soldier walking to its place (on a hold order, so it gives way as little as a soldier holding its ground) straight
  // through a ram's place: pushes along the line between two bodies have no sideways part, so with equal weight the faster
  // soldier shoved the ram along for metres. The ram is heavier than any soldier and stays; the soldier is held behind it.
  const { world, at } = quiet();
  const ram = spawn(world, ATTACKER, 'ram', at(-40), 3);
  ram.order = 'hold'; ram.goal = { x: ram.x, z: ram.z };
  const place = { x: ram.x, z: ram.z };
  const walker = spawn(world, SITE, 'archer', at(-60), 0);
  walker.tactical = true; walker.order = 'hold'; walker.goal = at(-15);
  let furthest = 0;
  run(world, 20, () => { furthest = Math.max(furthest, distance(ram, place)); });
  assert.ok(furthest < 2, `the ram was shoved ${furthest.toFixed(1)} m off its place`);
});

test('a ram seeks only Structures and is nearly harmless to soldiers, who wreck it unless it is escorted', () => {
  const { world, at } = quiet();
  world.players[ATTACKER].autoTracking = true;
  const ram = spawn(world, ATTACKER, 'ram', at(-40), 3);
  ram.order = 'advance'; ram.goal = { x: ram.x, z: ram.z };
  const soldier = spawn(world, SITE, 'footman', at(-40, 4), 0);
  soldier.order = 'hold';
  run(world, 5);
  assert.equal(ram.autoTarget, undefined, 'the ram does not take a soldier as its target');
  assert.equal(soldier.hp, soldier.maxHp);
  assert.ok(ordinaryAttackModifier(world, ram, soldier, true) <= 0.1);
  assert.ok(ordinaryAttackModifier(world, ram, world.units.find(unit => unit.kind === 'gate')!, true) > ordinaryAttackModifier(world, ram, world.units.find(unit => unit.kind === 'base')!, true));
  assert.ok(ordinaryAttackModifier(world, ram, world.units.find(unit => unit.kind === 'base')!, true) > 1, 'a smaller bonus against the Keep');
  const archer = spawn(world, SITE, 'archer', at(-60), 0);
  assert.ok(ordinaryAttackModifier(world, soldier, ram, true) >= 1.5, 'soldiers in melee hurt a ram');
  assert.ok(ordinaryAttackModifier(world, archer, ram) <= 0.4, 'arrows barely scratch it');
  // An unescorted ram among footmen goes down fast.
  const attackers = Array.from({ length: 5 }, (_, i) => spawn(world, SITE, 'footman', at(-40, -4 - i), 0));
  command(world, new Set(attackers.map(unit => unit.id)), 'attack', undefined, ram.id, [], SITE);
  run(world, 45);
  assert.ok(ram.hp <= 0, 'five footmen destroy an unescorted ram within 45 s');
});

/** A quiet World with a catapult of the attacker at `from` (holding) and a 3×3 block of enemy footmen centred on `to`. */
function battery(from: Point, to: Point) {
  const world = createWorld();
  world.aiEnabled = false;
  world.units = world.units.filter(unit => unit.kind === 'base' && unit.team === 2);
  world.structures = [];
  for (const player of world.players) { player.production.interval = 0; player.autoTracking = false; }
  world.players[ATTACKER].autoTracking = true;
  const catapult = spawn(world, ATTACKER, 'catapult', from, 4);
  catapult.order = 'hold'; catapult.goal = { ...from };
  const block = [] as Unit[];
  for (let i = 0; i < 9; i++) {
    const unit = spawn(world, 2, 'footman', { x: to.x + (i % 3 - 1) * 1.9, z: to.z + (Math.floor(i / 3) - 1) * 1.9 }, 7);
    unit.order = 'hold'; unit.goal = { x: unit.x, z: unit.z };
    block.push(unit);
  }
  return { world, catapult, block };
}

test('a catapult lobs an arcing shot with flight time onto where its target stood and hits the massed block there', () => {
  const from = { x: -60, z: -30 }, to = { x: -60, z: 5 };
  const { world, catapult, block } = battery(from, to);
  catapult.order = 'advance';
  const stray = spawn(world, 2, 'footman', { x: to.x + 9, z: to.z }, 8);
  stray.order = 'hold'; stray.goal = { x: stray.x, z: stray.z };
  let shot: World['effects'][number] | undefined, launchedAt = 0;
  for (let t = 0; t < 400 && !shot; t++) { step(world, TICK); shot = world.effects.find(effect => effect.kind === 'stone'); launchedAt = world.time; }
  assert.ok(shot, 'the catapult fires');
  const spec = artillerySpec(world, 'catapult')!, range = distance(shot!, shot!.to!);
  assert.ok(range > 25, `fired from long range (${range.toFixed(1)} m)`);
  assert.ok(shot!.flightTime! > 1.5 && Math.abs(shot!.flightTime! - (spec.flightTime + range * spec.flightTimePerMetre)) < 1e-9, 'flight time grows with range');
  assert.ok(shot!.arc! > 5, 'an arc, not a straight shot');
  assert.equal(shot!.area, spec.area);
  assert.equal(shot!.source, catapult.id);
  const impact = shot!.to!;
  // Nothing is hit while the stone is in the air.
  while (world.time < launchedAt + shot!.flightTime! - 2 * TICK) step(world, TICK);
  assert.ok(block.every(unit => unit.hp === unit.maxHp), 'no damage before the stone lands');
  run(world, 0.3);
  const hit = block.filter(unit => unit.hp < unit.maxHp);
  assert.ok(hit.length >= 3, `the shot hits several men of a massed block (${hit.length})`);
  for (const unit of hit) assert.ok(distance(unit, impact) - statsFor(world, unit.kind).radius <= spec.area + 0.3);
  assert.equal(stray.hp, stray.maxHp, 'a man outside the area is untouched');
  assert.ok(world.effects.some(effect => effect.kind === 'impact' && effect.area === spec.area && effect.source === catapult.id), 'the impact carries the area');
});

test('a catapult does not fire inside its minimum range and stops at its own range instead of closing in', () => {
  const near = battery({ x: -60, z: -30 }, { x: -60, z: -22 });
  near.catapult.order = 'advance';
  run(near.world, 15);
  assert.ok(!near.world.effects.some(effect => effect.kind === 'stone') && near.block.every(unit => unit.hp === unit.maxHp), 'no shot at an enemy inside the minimum range');
  assert.ok(distance(near.catapult, { x: -60, z: -30 }) < 1, 'the catapult does not walk into the enemy');
  const far = battery({ x: -60, z: -40 }, { x: -60, z: 35 });
  far.catapult.order = 'advance'; far.catapult.goal = { x: -60, z: 35 };
  far.world.players[ATTACKER].autoTracking = true;
  run(far.world, 40);
  const gap = Math.min(...far.block.map(unit => distance(far.catapult, unit) - statsFor(far.world, unit.kind).radius));
  assert.ok(gap <= far.catapult.range + 0.5 && gap >= far.catapult.range - 3, `stops at its range (${gap.toFixed(1)} m)`);
});

test('a catapult hits the Keep and a towered gate hardest, and cannot target what a closed gate hides', () => {
  const { world, g, gate, keep, at } = quiet();
  const catapult = spawn(world, ATTACKER, 'catapult', at(-30), 3);
  const footman = spawn(world, SITE, 'footman', at(-60), 0);
  const shot = (target: Unit) => {
    const before = target.hp;
    world.projectileHits = [];
    resolveSiegeImpact(world, { projectileId: 1, attacker: structuredClone(catapult), target: target.id, remaining: 0, damage: 100, area: { x: target.x, z: target.z, radius: 0.5 } });
    return before - target.hp;
  };
  // Open the gate for the comparison: a closed gate hides the Keep behind it.
  g.mode = 'heldOpen'; g.open = true;
  const toFootman = shot(footman), toKeep = shot(keep), toGate = shot(gate);
  g.tower = true;
  const toTower = shot(gate);
  assert.ok(toKeep >= toFootman * 3, `Keep ${toKeep} vs footman ${toFootman}`);
  assert.ok(toTower >= toGate * 1.9, `a towered gate ${toTower} vs a bare one ${toGate}`);
  g.tower = false; g.mode = 'locked'; g.open = false;
  // An enemy soldier just inside the locked gate, in range: the catapult does not see it and shoots the gate instead.
  const inside = spawn(world, SITE, 'footman', at(10), 0);
  inside.order = 'hold'; inside.goal = { x: inside.x, z: inside.z };
  world.units = world.units.filter(unit => unit !== footman);
  world.players[ATTACKER].autoTracking = true;
  catapult.order = 'hold'; catapult.goal = { x: catapult.x, z: catapult.z };
  const gateBefore = gate.hp;
  run(world, 25);
  assert.equal(inside.hp, inside.maxHp, 'the soldier behind the closed gate is never hit');
  assert.ok(gate.hp < gateBefore, 'the catapult shoots the gate it can see');
});

test('siege engines keep their place when their Regiment is engaged, and do not open an engagement', () => {
  const { world, at } = quiet();
  world.players[ATTACKER].autoTracking = true;
  const regiment = world.regiments.find(entry => entry.team === ATTACKER && entry.index === 3)!;
  const catapult = spawn(world, ATTACKER, 'catapult', at(-80), 3);
  const footmen = Array.from({ length: 4 }, (_, i) => spawn(world, ATTACKER, 'footman', at(-75, i * 2 - 3), 3));
  for (const unit of [catapult, ...footmen]) { unit.order = 'advance'; unit.goal = { x: unit.x, z: unit.z }; }
  const enemy = spawn(world, SITE, 'footman', at(-72, 0), 0);
  enemy.order = 'hold'; enemy.hp = enemy.maxHp = 1e6;
  const start = { x: catapult.x, z: catapult.z };
  for (let t = 0; t < 100; t++) stepCombat(world, TICK);
  assert.ok(regiment.engagedUntil !== undefined && regiment.engagedUntil > world.time, 'the footmen engage');
  assert.ok(distance(catapult, start) < 2, 'the catapult does not run into the melee');
  // A Regiment of siege engines alone is never engaged by them.
  const lone = quiet();
  lone.world.players[ATTACKER].autoTracking = true;
  const ram = spawn(lone.world, ATTACKER, 'ram', lone.at(-80), 6);
  spawn(lone.world, SITE, 'footman', lone.at(-78), 0).order = 'hold';
  ram.order = 'hold';
  for (let t = 0; t < 40; t++) stepCombat(lone.world, TICK);
  assert.equal(lone.world.regiments.find(entry => entry.team === ATTACKER && entry.index === 6)!.engagedUntil, undefined);
});

test('the AI trains a small siege train once its Keep Tier allows it and sends rams with the assault, catapults behind', () => {
  const settings = defaultSettings();
  settings.slots.forEach((slot, i) => { slot.controller = i < 2 ? 'ai' : 'closed'; slot.difficulty = 'normal'; });
  const world = createWorld(settings);
  const p = world.players[ATTACKER];
  Object.assign(p, { gold: 5000, wood: 5000, ore: 5000 });
  stepAI(world, 10);
  assert.equal(p.production.counts.ram, 0, 'no ram before Keep Tier 2');
  const preset = world.balance.tuning.ai.otherComposition;
  assert.equal(p.production.counts.footman, preset.footman + preset.musketeer + preset.knight, 'locked soldiers become footmen; a locked engine is not traded for extra footmen');
  p.tier = 3; refreshStats(world, ATTACKER); p.aiTimer = 0;
  stepAI(world, 10);
  assert.equal(p.production.counts.ram, 0, 'no engine without an army to escort it');
  const base = world.map.territories[ATTACKER].base;
  for (let i = 0; i < 14; i++) spawn(world, ATTACKER, 'footman', { x: base.x + 24, z: base.z - 24 - i });
  p.aiTimer = 0;
  stepAI(world, 10);
  assert.equal(p.production.counts.ram, 1);
  assert.equal(p.production.counts.catapult, 1);
  p.gold = world.balance.tuning.ai.siegeGoldThreshold - 1; p.aiTimer = 0;
  stepAI(world, 10);
  assert.equal(p.production.counts.ram, 0, 'no engine without gold to spare');
  p.gold = 5000;
  for (let i = 0; i < world.balance.tuning.ai.siegeEngineCap; i++) { spawn(world, ATTACKER, 'ram', { x: base.x + 30, z: base.z - 30 - i * 4 }); spawn(world, ATTACKER, 'catapult', { x: base.x + 36, z: base.z - 30 - i * 4 }); }
  p.aiTimer = 0;
  world.time = world.balance.aiDifficulties.normal.baseAssault + 1;
  stepAI(world, 10);
  assert.equal(p.production.counts.ram, 0, 'the train is full: no more rams');
  assert.equal(p.production.counts.catapult, 0);
  const tuning = world.balance.tuning.ai;
  for (const unit of world.units.filter(entry => entry.team === ATTACKER && isSiegeEngine(entry.kind))) assert.equal(unit.regiment, hasUnitFlag(unit.kind, 'ram') ? tuning.ramRegiment : tuning.artilleryRegiment);
  const rams = world.regiments.find(r => r.team === ATTACKER && r.index === tuning.ramRegiment)!, guns = world.regiments.find(r => r.team === ATTACKER && r.index === tuning.artilleryRegiment)!;
  const front = world.regiments.find(r => r.team === ATTACKER && r.index === 0)!;
  const enemyKeep = world.units.find(unit => unit.kind === 'base' && unit.team === 1)!;
  const trainHead = world.units.filter(unit => unit.team === ATTACKER && unit.kind === 'ram').sort((a, b) => distance(a, enemyKeep) - distance(b, enemyKeep))[0];
  assert.equal(rams.movement, 'advance');
  assert.ok(distance(rams.goal, enemyKeep) < 20, 'rams go for the assault\'s target (and meet its gate on the way)');
  assert.ok(distance(front.goal, trainHead) <= tuning.siegeEscortLead + 2, 'the assault marches with its siege train instead of leaving it behind');
  assert.ok(Math.abs(distance(guns.goal, front.goal) - tuning.artilleryRearOffset) < 2, 'catapults are kept back behind the line');
});

test('a seeded AI match: an AI assault with rams breaks the enemy\'s locked gate, the rams landing a large share of the blows', () => {
  const settings = defaultSettings();
  settings.slots.forEach((slot, i) => { slot.controller = i === ATTACKER ? 'ai' : i === SITE ? 'human' : 'closed'; slot.difficulty = 'normal'; });
  const world = createWorld(settings);
  // Mid-game: the attacker is at Keep Tier 2 with a siege train and an escort; the defender (no AI) has locked its gate and keeps a small guard outside it.
  const p = world.players[ATTACKER];
  p.tier = 2; Object.assign(p, { gold: 3000, wood: 2000, ore: 2000 });
  const at = frame(SITE), gate = world.units.find(unit => unit.kind === 'gate' && unit.team === SITE)!;
  setGateMode(world, SITE, 'locked', SITE);
  for (const player of world.players) if (player.id !== ATTACKER) player.production.interval = 0;
  const home = world.map.territories[ATTACKER].rally;
  for (let i = 0; i < 2; i++) spawn(world, ATTACKER, 'ram', { x: home.x + i * 5, z: home.z }, 0);
  for (let i = 0; i < 10; i++) spawn(world, ATTACKER, 'footman', { x: home.x - 8 + (i % 8) * 2, z: home.z + 6 + Math.floor(i / 8) * 2 }, 0);
  for (let i = 0; i < 4; i++) spawn(world, ATTACKER, 'archer', { x: home.x - 6 + i * 2, z: home.z + 12 }, 0);
  for (let i = 0; i < 4; i++) { const guard = spawn(world, SITE, 'footman', at(-3, i * 2 - 3), 1); guard.order = 'hold'; }
  refreshStats(world, ATTACKER);
  world.time = world.balance.aiDifficulties.normal.baseAssault;
  let ramBlows = 0, allBlows = 0;
  for (let t = 0; t < 900 / TICK && gate.hp > 0; t++) {
    const known = new Set(world.meleeHits);
    step(world, TICK);
    for (const hit of world.meleeHits) if (!known.has(hit) && hit.target === gate.id) {
      allBlows += hit.damage;
      if (world.units.find(unit => unit.id === hit.attacker)?.kind === 'ram') ramBlows += hit.damage;
    }
  }
  assert.ok(gate.hp <= 0, `the gate is broken (${Math.round(gate.hp)} hp left at ${world.time.toFixed(0)} s)`);
  assert.ok(world.gates.find(entry => entry.site === SITE)!.open, 'the breached gate stands open');
  assert.ok(ramBlows >= allBlows * 0.3, `rams landed ${Math.round(ramBlows)} of ${Math.round(allBlows)} damage at the gate`);
});

test('every Keep can be reached with room for the largest siege engine: no crossing is narrower than its body', () => {
  const world = createWorld(), radius = Math.max(...trainableTroopKinds().filter(kind => isSiegeEngine(kind)).map(kind => statsFor(world, kind).radius));
  const fits = (x: number, z: number) => !terrainBlocksAt(MAP, x, z) && Array.from({ length: 16 }, (_, a) => a * Math.PI / 8).every(angle => [1, 0.5].every(f => !terrainBlocksAt(MAP, x + Math.cos(angle) * radius * f, z + Math.sin(angle) * radius * f)));
  for (const a of MAP.territories) for (const b of MAP.territories) {
    if (a === b) continue;
    let at: Point = a.base;
    // The grid route may hug an edge; within 4 m of every point of it there must be ground the whole body fits on.
    for (const next of routeOnMap(a.base, b.base, MAP)) {
      const steps = Math.max(1, Math.ceil(distance(at, next)));
      for (let i = 0; i <= steps; i += 2) {
        const p = { x: at.x + (next.x - at.x) * i / steps, z: at.z + (next.z - at.z) * i / steps };
        let room = fits(p.x, p.z);
        for (let dx = -4; dx <= 4 && !room; dx += 0.5) for (let dz = -4; dz <= 4 && !room; dz += 0.5) room = fits(p.x + dx, p.z + dz);
        assert.ok(room, `Territory ${a.site} to ${b.site}: no room for a ${radius} m body near (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
      }
      at = next;
    }
  }
});

test('with the level\'s real obstacles a ram marches from its home to an enemy gate and strikes it, and a catapult marches into range and fires; no engine body touches solid ground (#142 join)', () => {
  // Solid ground (ADR 0009): an engine's whole body (1.8 m and 1.4 m) stays off walls, rock and obstacles, so it must still find a
  // place in reach of the gate it is sent against. Seat 0's engines are sent from in front of their own Keep to seat 1's locked gate.
  for (const kind of ['ram', 'catapult'] as const) {
    const world = createWorld(defaultSettings(), { obstacles: obstacleFile() });
    world.aiEnabled = false;
    for (const player of world.players) { player.production.interval = 0; player.autoTracking = false; }
    const g = world.gates.find(entry => entry.site === SITE)!, gate = world.units.find(unit => unit.id === g.id)!;
    world.units = world.units.filter(unit => unit.kind === 'base' || unit.kind === 'gate');
    setGateMode(world, SITE, 'locked', SITE);
    const engine = spawn(world, ATTACKER, kind, world.map.territories[ATTACKER].rally, 3);
    command(world, new Set([engine.id]), 'attack', undefined, gate.id, [], ATTACKER);
    const radius = statsFor(world, kind).radius, before = gate.hp;
    let overlaps = 0, crossings = 0, last = { x: engine.x, z: engine.z }, firstBlow: number | undefined;
    for (let t = 0; t < 400 / TICK && firstBlow === undefined; t++) {
      step(world, TICK);
      if (bodyOverlapsBlockedGround(world, engine, radius)) overlaps++;
      if (segmentCrossesBlockedGround(world, last, engine)) crossings++;
      last = { x: engine.x, z: engine.z };
      if (kind === 'catapult' ? world.effects.some(effect => effect.kind === 'stone' && effect.source === engine.id) : gate.hp < before) firstBlow = world.time;
    }
    assert.equal(overlaps, 0, `${kind}: its body overlapped solid ground`);
    assert.equal(crossings, 0, `${kind}: a step crossed solid ground`);
    assert.ok(firstBlow !== undefined, `${kind}: never ${kind === 'ram' ? 'struck' : 'fired at'} the gate; it stands ${(distance(engine, gate) - statsFor(world, 'gate').radius).toFixed(1)} m from it at (${engine.x.toFixed(1)}, ${engine.z.toFixed(1)})`);
    const gap = distance(engine, gate) - statsFor(world, 'gate').radius;
    assert.ok(gap <= engine.range + 0.5, `${kind}: ${gap.toFixed(1)} m from the gate, out of its reach ${engine.range}`);
  }
});
