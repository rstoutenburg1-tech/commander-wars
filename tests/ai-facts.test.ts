import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorld, spawn, type World } from '../src/game/core';
import { extractFacts, hashFacts, visibleEnemies, factsEqual } from '../src/game/ai';
import { gatePosition, homeStructure } from '../src/game/structures';
import { hasUnitFlag, isArmyUnit } from '../src/game/units';

// Facts from the World (#198): a hand-built World in, the expected Facts out, for each Fact. Seat 1 plays; seat 0 is its enemy.

const SEAT = 1;
/** A World with every soldier removed (heroes stay), so a test places exactly the units it talks about. */
function bare(): World {
  const w = createWorld();
  w.units = w.units.filter(u => !isArmyUnit(u.kind) || hasUnitFlag(u.kind, 'hero'));
  return w;
}
const base = (w: World, seat = SEAT) => w.map.territories[seat].base;
const near = (p: { x: number; z: number }, dx: number, dz = 0) => ({ x: p.x + dx, z: p.z + dz });
/** Spawn, then put the unit exactly where the test wants it (spawn may nudge a unit off blocked ground). */
function put(w: World, team: number, kind: Parameters<typeof spawn>[2], at: { x: number; z: number }, regiment: number) { const u = spawn(w, team, kind, at, regiment); u.x = at.x; u.z = at.z; return u; }
const facts = (w: World) => extractFacts(w, SEAT);

test('resources are banded and income is whole numbers', () => {
  const w = bare(), p = w.players[SEAT], band = w.balance.tuning.ai.factResourceBand;
  Object.assign(p, { gold: band * 4 + 1, wood: band - 1, ore: 0 });
  const f = facts(w);
  assert.deepEqual([f.gold, f.wood, f.ore], [4, 0, 0]);
  assert.ok(Number.isInteger(f['income.gold']) && (f['income.gold'] as number) > 0, 'the home gold mine earns');
  assert.equal(f['income.ore'], 0);
});

test('Keep Tier and a Keep upgrade in progress', () => {
  const w = bare(), p = w.players[SEAT];
  assert.deepEqual([facts(w).tier, facts(w).keepUpgrading], [1, false]);
  p.tier = 2; p.keepUpgrade = { to: 3, remaining: 10, total: 30 };
  assert.deepEqual([facts(w).tier, facts(w).keepUpgrading], [2, true]);
});

test('Structure levels, construction in progress and free Sites', () => {
  const w = bare();
  const before = facts(w);
  const forest = homeStructure(w, SEAT, 'forest')!;
  assert.equal(before['structure.forest'], forest.level);
  assert.equal(before['building.forest'], false);
  const free = before.sitesFree as number;
  assert.ok(free >= 1);
  forest.construction = { to: forest.level + 1, remaining: 5, total: 10 };
  assert.equal(facts(w)['building.forest'], true);
  assert.equal(facts(w).sitesFree, forest.level === 0 ? free - 1 : free, 'a Site under construction is not free');
  forest.construction = undefined; forest.level = 2;
  const built = facts(w);
  assert.equal(built['structure.forest'], 2);
  assert.equal(built.sitesFree, forest.level === 2 && before['structure.forest'] === 0 ? free - 1 : free);
});

test('Territories are known to all: owned, enemy and neutral counts', () => {
  const w = bare();
  assert.deepEqual([facts(w)['territories.owned'], facts(w)['territories.enemy'], facts(w)['territories.neutral']], [0, 0, 0]);
  Object.assign(w.territories[2], { kind: 'captured', owner: SEAT }); Object.assign(w.territories[3], { kind: 'captured', owner: 0 }); Object.assign(w.territories[0], { kind: 'captured', owner: null });
  assert.deepEqual([facts(w)['territories.owned'], facts(w)['territories.enemy'], facts(w)['territories.neutral']], [1, 1, 1]);
});

test('enemy Keeps are known wherever they are', () => {
  const w = bare();
  assert.equal(facts(w).enemyKeeps, 3);
  w.units.find(u => u.team === 0 && hasUnitFlag(u.kind, 'keep'))!.hp = 0;
  assert.equal(facts(w).enemyKeeps, 2);
});

test('each Regiment with soldiers has strength, place and Routing and Engaged flags; empty ones have none', () => {
  const w = bare(), strengthBand = w.balance.tuning.ai.factStrengthBand;
  const home = base(w);
  for (let i = 0; i < strengthBand * 2; i++) spawn(w, SEAT, 'footman', near(home, 5 + i % 3, 4), 5);
  for (let i = 0; i < 2; i++) spawn(w, SEAT, 'archer', { x: 0, z: 0 }, 6);
  const f = facts(w);
  assert.equal(f['regiment.5.strength'], 2);
  assert.equal(f['regiment.5.place'], 'home');
  assert.equal(f['regiment.6.strength'], 0);
  assert.equal(f['regiment.6.place'], 'marching');
  assert.equal(f['regiment.7.strength'], undefined, 'an empty Regiment has no Facts');
  const six = w.regiments.find(r => r.team === SEAT && r.index === 6)!;
  six.movement = 'advance'; six.goal = { x: 0, z: 0 };
  assert.equal(facts(w)['regiment.6.place'], 'atTarget');
  six.goal = near({ x: 0, z: 0 }, 100);
  assert.equal(facts(w)['regiment.6.place'], 'marching');
  six.routing = true; six.engagedUntil = w.time + 5;
  assert.deepEqual([facts(w)['regiment.6.routing'], facts(w)['regiment.6.engaged'], facts(w)['regiment.5.routing']], [true, true, false]);
});

test('siege engines alive are counted per kind', () => {
  const w = bare();
  spawn(w, SEAT, 'ram', base(w), 3); spawn(w, SEAT, 'ram', base(w), 3);
  const dead = spawn(w, SEAT, 'catapult', base(w), 4); dead.hp = 0;
  spawn(w, 0, 'ram', base(w, 0), 3);
  assert.deepEqual([facts(w)['siege.ram'], facts(w)['siege.catapult']], [2, 0]);
});

test('enemy strength counts only what is inside the existing vision radii, and Facts have no other source', () => {
  const w = bare(), tuning = w.balance.tuning.ai, gate = gatePosition(SEAT, w.map), hero = w.units.find(u => u.team === SEAT && hasUnitFlag(u.kind, 'hero'))!;
  const strengthBand = tuning.factStrengthBand;
  hero.x = base(w).x + 100; hero.z = base(w).z + 100; // the hero is away from the base
  const far = { x: 0, z: 0 };
  for (let i = 0; i < strengthBand; i++) spawn(w, 0, 'footman', near(far, i), 8); // far from every eye
  assert.equal(facts(w)['enemy.total'], 0);
  assert.equal(visibleEnemies(w, w.players[SEAT]).length, 0);
  // Inside defenseVisionRadius of the gate: seen, and on the gate approach.
  const atGate = [] as number[];
  for (let i = 0; i < strengthBand; i++) atGate.push(put(w, 0, 'footman', near(gate, tuning.defenseVisionRadius - 3, i * 0.5), 8).id);
  assert.deepEqual([facts(w)['enemy.total'], facts(w)['enemy.gate']], [1, 1]);
  // Just outside the gate radius: not seen.
  for (const id of atGate) { const u = w.units.find(unit => unit.id === id)!; u.x = gate.x + tuning.defenseVisionRadius + 3; u.z = gate.z; }
  hero.x = -9999; hero.z = -9999;
  assert.equal(facts(w)['enemy.total'], 0);
  // Inside visionRadius of the hero: seen.
  hero.x = gate.x + tuning.defenseVisionRadius + 3 + tuning.visionRadius - 5; hero.z = gate.z;
  assert.equal(facts(w)['enemy.total'], 1);
  // Around its forces: a Regiment of ours sees visionRadius too, which the hero's old vision did not give.
  hero.x = -9999; hero.z = -9999;
  assert.equal(facts(w)['enemy.total'], 0);
  put(w, SEAT, 'footman', near(gate, tuning.defenseVisionRadius + 3 + tuning.visionRadius - 5), 9);
  assert.equal(facts(w)['enemy.total'], 1);
  assert.equal(facts(w)['enemy.gate'], 1);
});

test('strength is shown for the approach nearest the enemy, with Territories as approaches', () => {
  const w = bare(), tuning = w.balance.tuning.ai;
  Object.assign(w.territories[3], { kind: 'captured', owner: null });
  const spot = base(w, 3), eye = put(w, SEAT, 'footman', near(spot, 10), 9);
  for (let i = 0; i < tuning.factStrengthBand; i++) put(w, 0, 'footman', near(spot, 20, i * 0.5), 8);
  assert.ok(eye);
  const f = facts(w);
  assert.equal(f['enemy.territory.3'], 1);
  assert.equal(f['enemy.gate'], 0);
});

test('threat at own base: an enemy army unit near the Keep or the gate, not a faraway one', () => {
  const w = bare(), gate = gatePosition(SEAT, w.map);
  assert.equal(facts(w).threat, false);
  spawn(w, 0, 'footman', { x: 0, z: 0 }, 8);
  assert.equal(facts(w).threat, false);
  const raider = spawn(w, 0, 'footman', near(base(w), w.balance.rules.ai.defendRadius - 5), 8);
  assert.equal(facts(w).threat, true);
  Object.assign(raider, near(gate, w.balance.tuning.ai.defenseVisionRadius - 2));
  assert.equal(facts(w).threat, true);
  raider.hp = 0;
  assert.equal(facts(w).threat, false);
});

test('each Gate is open or shut, and our own gate shows its mode, tower and health', () => {
  const w = bare();
  assert.deepEqual([0, 1, 2, 3].map(site => facts(w)[`gate.${site}.open`]), [false, false, false, false]);
  w.gates.find(g => g.site === 2)!.open = true;
  const own = w.gates.find(g => g.site === SEAT)!;
  own.mode = 'locked'; own.tower = true;
  const f = facts(w);
  assert.equal(f['gate.2.open'], true);
  assert.deepEqual([f['gate.mode'], f['gate.tower'], f['gate.health']], ['locked', true, 4]);
  const gateUnit = w.units.find(u => u.id === own.id)!;
  gateUnit.hp = gateUnit.maxHp * 0.3;
  assert.equal(facts(w)['gate.health'], 2);
});

test('hero state: healthy, hurt below retreatHp, dead; and the Regiment it fights in', () => {
  const w = bare(), hero = w.units.find(u => u.team === SEAT && hasUnitFlag(u.kind, 'hero'))!;
  assert.deepEqual([facts(w).hero, facts(w).heroRegiment], ['healthy', -1]);
  const regiment = w.regiments.find(r => r.team === SEAT && r.index === 0)!;
  regiment.hero = hero.id;
  assert.equal(facts(w).heroRegiment, 0);
  hero.hp = hero.maxHp * w.balance.aiDifficulties[w.players[SEAT].difficulty].retreatHp * 0.9;
  assert.equal(facts(w).hero, 'hurt');
  hero.hp = 0;
  assert.deepEqual([facts(w).hero, facts(w).heroRegiment], ['dead', -1]);
});

test('Facts are plain, repeatable and hashable, and reading them changes nothing', () => {
  const w = bare(), before = JSON.stringify(w.units.map(u => [u.id, u.x, u.z, u.hp]));
  const a = facts(w), b = facts(w);
  assert.ok(factsEqual(a, b));
  assert.equal(hashFacts(a), hashFacts(b));
  assert.ok(Object.values(a).every(value => ['number', 'boolean', 'string'].includes(typeof value)));
  assert.equal(JSON.stringify(w.units.map(u => [u.id, u.x, u.z, u.hp])), before);
  w.players[SEAT].gold += 1000;
  assert.ok(!factsEqual(a, facts(w)));
});
