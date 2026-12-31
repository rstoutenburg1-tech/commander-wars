import assert from 'node:assert/strict';
import test from 'node:test';
import { home, step, type World } from '../src/game/core';
import { FREE, branchesOf, handOver, kingdomAiState, kingdomBuildings, stepArmy, stepUpgrades, type Think } from '../src/game/kingdom';
import type { Kind } from '../src/game/units';
import { kingdom, own, put, rich, stand } from './fixtures/kingdom-base';
import { lit } from './fixtures/lit';

// Kingdom mode (ADR 0018, #288): each computer profile has its own Branches and upgrades its troop buildings.

const TYPES = ['barracks', 'archeryrange', 'gunsmith', 'stables'] as const;
type Profile = { branches: Record<string, string>; mix: Record<string, number> };
const profiles = (w: World) => w.balance.kingdom.ai.profiles as unknown as Profile[];

/** What the computer player of this seat looks at when it thinks. */
const thinkOf = (w: World, seat = 0): Think => ({ w, p: w.players[seat], state: kingdomAiState(w, seat), own: w.units.filter(u => u.team === seat && u.hp > 0), floor: FREE });
const wait = (w: World, seconds: number) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) step(w, 0.05); };

/** A rich seat with these buildings and this many footmen. Nobody thinks by himself: the test calls the computer's parts. */
function town(buildings: readonly string[], { tier = 2, troops = 12, seat = 0 } = {}): World {
  const w = lit(kingdom());
  w.players[seat].controller = 'ai';
  for (const building of buildings) put(w, building, 0, seat);
  rich(w, tier);
  const at = home(w, seat).rally;
  for (let i = 0; i < troops; i++) stand(w, 'footman', at.x + i % 6 * 2, at.z + Math.floor(i / 6) * 2, seat);
  // A building has its level from the first step it is found finished.
  wait(w, 0.1);
  return w;
}
const ALL = ['lumbermill', 'quarry', 'farm', 'barracks', 'archeryrange', 'gunsmith', 'stables'];
const one = (w: World, kind: string, seat = 0) => own(w, kind, seat)[0];

test('the four profiles each name a Branch for every building type, differ in two at least, and field all eight kinds', () => {
  const w = kingdom(), list = profiles(w);
  assert.equal(list.length, 4);
  const fielded = new Set<string>();
  for (const [i, profile] of list.entries()) {
    for (const type of TYPES) {
      const kind = branchesOf(w, type)[profile.branches[type]]?.kind;
      assert.ok(kind, `profile ${i}: no Branch for ${type}`);
      assert.ok(profile.mix[kind] > 0, `profile ${i}: ${kind} is not in its mix`);
      assert.ok(profile.mix[kingdomBuildings().find(b => b.id === type)!.trains![0].kind] > 0, `profile ${i}: no basic troop of ${type}`);
      fielded.add(kind);
    }
    for (const other of list.slice(0, i)) assert.ok(TYPES.filter(type => other.branches[type] !== profile.branches[type]).length >= 2, `profile ${i} is like another`);
  }
  assert.equal(fielded.size, 8);
});

test('a computer player takes its profile\'s Branch with the first upgrade of each building type', () => {
  for (const seat of [0, 1, 2, 3]) {
    const w = town(ALL, { seat });
    stepUpgrades(thinkOf(w, seat));
    for (const type of TYPES) {
      assert.equal(one(w, type, seat).upgrade?.to, 2, `seat ${seat}: ${type}`);
      assert.equal(w.players[seat].branches?.[type]?.branch, profiles(w)[seat].branches[type], `seat ${seat}: ${type}`);
    }
    wait(w, 31);
    w.players[seat].tier = 3;
    stepUpgrades(thinkOf(w, seat));
    for (const type of TYPES) assert.equal(w.players[seat].branches?.[type]?.branch, profiles(w)[seat].branches[type], `seat ${seat}: ${type} kept`);
  }
});

test('a profile that names no Branch the Balance has takes the type\'s first', () => {
  const w = town(['lumbermill', 'barracks', 'archeryrange']);
  profiles(w)[0].branches.barracks = 'halberdier';
  delete profiles(w)[0].branches.archeryrange;
  stepUpgrades(thinkOf(w));
  for (const type of ['barracks', 'archeryrange']) assert.equal(w.players[0].branches?.[type]?.branch, Object.keys(branchesOf(w, type))[0], type);
});

test('level 2 once Keep Tier 2 allows, level 3 once Tier 3 allows', () => {
  const w = town(['barracks'], { tier: 1 }), barracks = one(w, 'barracks');
  stepUpgrades(thinkOf(w));
  assert.equal(barracks.upgrade, undefined, 'Tier 1');
  w.players[0].tier = 2;
  stepUpgrades(thinkOf(w));
  assert.equal(barracks.upgrade?.to, 2);
  wait(w, 31);
  assert.equal(barracks.level, 2);
  stepUpgrades(thinkOf(w));
  assert.equal(barracks.upgrade, undefined, 'level 3 needs Tier 3');
  w.players[0].tier = 3;
  stepUpgrades(thinkOf(w));
  assert.equal(barracks.upgrade?.to, 3);
});

test('one building of a type at a time', () => {
  const w = town(['barracks', 'barracks']);
  stepUpgrades(thinkOf(w));
  assert.equal(own(w, 'barracks').filter(u => u.upgrade).length, 1);
  stepUpgrades(thinkOf(w));
  assert.equal(own(w, 'barracks').filter(u => u.upgrade).length, 1);
  wait(w, 31);
  stepUpgrades(thinkOf(w));
  assert.deepEqual(own(w, 'barracks').map(u => u.upgrade?.to ?? u.level).sort(), [2, 2]);
});

test('no upgrade with few troops, with enemies at home, or out of what a keep step waits for', () => {
  const few = town(['barracks'], { troops: 5 });
  stepUpgrades(thinkOf(few));
  assert.equal(one(few, 'barracks').upgrade, undefined);
  assert.equal(kingdomAiState(few, 0).levelSaving, undefined);

  const w = town(['barracks']), state = kingdomAiState(w, 0), barracks = one(w, 'barracks'), p = w.players[0];
  state.danger = { id: 0, point: { x: 0, z: 0 }, at: w.time, since: w.time, seat: 1, most: 1 };
  stepUpgrades(thinkOf(w));
  assert.equal(barracks.upgrade, undefined, 'enemies at home');
  delete state.danger;
  const { cost } = w.balance.kingdom.levels.barracks['2'];
  state.keeps = true;
  state.saving = { gold: 100, wood: 100, ore: 100 };
  Object.assign(p, { gold: cost.gold + 99, wood: cost.wood + 99, ore: cost.ore + 99 });
  stepUpgrades(thinkOf(w));
  assert.equal(barracks.upgrade, undefined, 'the keep step comes first');
  assert.deepEqual(state.levelSaving, { gold: cost.gold + 100, wood: cost.wood + 100, ore: cost.ore + 100 });
  Object.assign(p, state.levelSaving);
  stepUpgrades(thinkOf(w));
  assert.equal(barracks.upgrade?.to, 2);
  assert.equal(state.levelSaving, undefined);
});

test('training leaves alone what is set aside for a level', () => {
  const w = town(['barracks']), p = w.players[0];
  Object.assign(p, { gold: 40, wood: 40, ore: 0 });
  stepUpgrades(thinkOf(w));
  assert.ok(kingdomAiState(w, 0).levelSaving);
  stepArmy(thinkOf(w));
  assert.equal(one(w, 'barracks').queue, undefined);
});

test('the basic troop until a building can train the Branch\'s kind, then that by the mix, and none where an upgrade is under way', () => {
  const w = town(['barracks'], { troops: 4 }), barracks = one(w, 'barracks');
  stepArmy(thinkOf(w));
  assert.deepEqual(barracks.queue, ['footman']);
  delete barracks.queue; delete barracks.training;
  barracks.upgrade = { to: 2, remaining: 30, total: 30 };
  w.players[0].branches = { barracks: { branch: 'pikeman' } };
  stepArmy(thinkOf(w));
  assert.equal(barracks.queue, undefined, 'under way');
  delete barracks.upgrade;
  barracks.level = 2;
  w.players[0].branches = { barracks: { branch: 'pikeman', fixed: true } };
  stepArmy(thinkOf(w));
  // Four footmen and no pikeman at all: he is the furthest behind.
  assert.deepEqual(barracks.queue, ['pikeman']);
});

test('the Branch\'s kinds join the Regiments of their buildings', () => {
  const w = town(['barracks'], { troops: 0 }), at = home(w, 0).rally;
  const kinds: [Kind, number][] = [['pikeman', 0], ['swordsman', 0], ['longbowman', 1], ['crossbowman', 1], ['sharpshooter', 2], ['grenadier', 2], ['lancer', 3], ['hussar', 3]];
  const men = kinds.map(([kind], i) => { const unit = stand(w, kind, at.x + i * 2, at.z); unit.regiment = 7; return unit; });
  handOver(thinkOf(w), men);
  assert.deepEqual(men.map(u => [u.kind, u.regiment]), kinds);
});

test('a dear Branch kind that is furthest behind is saved for, but never by a small army', () => {
  const stables = (troops: number) => {
    const w = town(['farm', 'stables'], { troops, tier: 2 }), building = one(w, 'stables'), p = w.players[0];
    building.level = 2;
    p.branches = { stables: { branch: 'lancer', fixed: true } };
    profiles(w)[0].branches.stables = 'lancer';
    profiles(w)[0].mix = { footman: 1, knight: 1, lancer: 1 };
    const { knight, lancer } = w.balance.kingdom.training;
    Object.assign(p, { gold: 10000, wood: 10000, ore: lancer.cost.ore - 1 });
    assert.ok(knight.cost.ore < p.ore, 'a knight could be paid');
    stepArmy(thinkOf(w));
    return building.queue;
  };
  assert.equal(stables(30), undefined);
  assert.deepEqual(stables(2), ['knight']);
});
