import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { loadAuthoredMaps } from '../server/maps';
import { loadObstacleFile } from '../server/obstacles';
import { createWorld, defaultSettings, home, spawn, step, type World } from '../src/game/core';
import { hungerOf } from '../src/game/kingdom';
import { builders, type Think } from '../src/game/kingdom';
import { staffPlan } from '../src/game/kingdom';
import { FREE, kingdomAiState } from '../src/game/kingdom';
import { put, stand } from './fixtures/kingdom-base';
import { lit } from './fixtures/lit';

// Kingdom mode (ADR 0016): the computer player's workers and food.

/** The authored Map and its obstacles live in the Unreal client's repo; without them the Riverlands match is skipped. */
const FIXTURES = process.env.CW_CLIENT_FIXTURES ?? path.resolve('..', 'commander-wars-unreal', 'Fixtures');
const riverlands = existsSync(path.join(FIXTURES, 'ServerMaps', 'riverlands.map.json'));
const SEATS = [0, 1, 2, 3];

const own = (w: World, seat: number, kind?: string) => w.units.filter(u => u.team === seat && u.hp > 0 && (!kind || u.kind === kind));
/** What the computer player of this seat looks at when it thinks. */
const thinkOf = (w: World, seat: number): Think => ({ w, p: w.players[seat], state: kingdomAiState(w, seat), own: own(w, seat), floor: FREE });
const run = (w: World, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); if (each && i % 20 === 0) each(); } };

/** Four normal computers to minute 15. */
function town(t: TestContext, map: string) {
  const settings = defaultSettings();
  settings.mode = 'kingdom'; settings.map = map;
  settings.slots.forEach(slot => { slot.controller = 'ai'; });
  const w = createWorld(settings, { obstacles: map === 'riverlands' ? loadObstacleFile(map, path.join(FIXTURES, 'Maps', 'riverlands.obstacles.json')).file : undefined });
  const staffed = new Map<number, number>(), hungry = SEATS.map(() => 0), attack = SEATS.map(() => Infinity), tier = SEATS.map(() => 1);
  let looks = 0, free = 0;
  run(w, 16 * 60, () => {
    for (const seat of SEATS) {
      tier[seat] = Math.max(tier[seat], w.players[seat].tier);
      if (w.time <= 15 * 60 && hungerOf(w, seat) > 0) hungry[seat]++;
      if ((w.kingdomAi?.[seat]?.war.attacks ?? 0) > 0) attack[seat] = Math.min(attack[seat], w.time / 60);
      if (w.time > 7 * 60 && w.time <= 8 * 60 && !staffed.has(seat)) {
        const { places } = staffPlan(thinkOf(w, seat));
        if (places.length >= 4 && places.every(place => place.have === place.wanted)) {
          staffed.set(seat, w.time / 60);
          t.diagnostic(`seat ${seat} at ${(w.time / 60).toFixed(1)}: ${places.map(place => `${place.unit.kind} ${place.have} of ${place.crew}`).join(', ')}`);
          for (const kind of ['goldmine', 'lumbermill', 'farm']) assert.ok(places.some(place => place.unit.kind === kind && place.have), `seat ${seat}: nobody at a ${kind}`);
          assert.ok(places.every(place => place.have <= place.crew), `seat ${seat}: more than its Carts carry`);
        }
      }
      if (w.time > 3 * 60) { looks++; if (builders(thinkOf(w, seat)).some(u => u.post === undefined)) free++; }
    }
  });
  t.diagnostic(`hungry ${hungry.join('/')} s; first attacks at ${attack.map(at => at.toFixed(1)).join(', ')}`);
  for (const seat of SEATS) {
    assert.ok(staffed.has(seat), `seat ${seat}: its places of work are not staffed as it means to by minute 8`);
    assert.ok(hungry[seat] <= 60, `seat ${seat} was hungry for ${hungry[seat]} s`);
    // The highest it had: a seat whose Keep has fallen by now has none.
    assert.ok(tier[seat] >= 2, `seat ${seat}: no Tier 2`);
  }
  // Who finishes a place of work takes up work there by himself, until the computer calls him away.
  t.diagnostic(`somebody without a post ${(free / looks * 100).toFixed(0)}% of the time`);
  assert.ok(free >= 0.9 * looks, `a builder free for building only ${free} of ${looks} times`);
  const first = Math.min(...attack);
  assert.ok(first >= 10 && first <= 16, `the first attack at ${first.toFixed(1)} min`);
}

test('on the default Map every place of work is staffed by minute 8, nobody is hungry, and the first attack comes between minutes 10 and 16', t => town(t, 'default'));

test('on Riverlands too', { skip: !riverlands && `no Riverlands fixtures in ${FIXTURES}` }, t => {
  const maps = loadAuthoredMaps(path.join(FIXTURES, 'ServerMaps'), () => {});
  t.after(() => maps.unregister());
  town(t, 'riverlands');
});

/** Seat 0 is a computer that builds nothing, with a Keep, a mine, a mill, a Farm and this many builders. */
function yard(count: number): World {
  const settings = defaultSettings();
  settings.mode = 'kingdom';
  settings.slots.forEach((slot, seat) => { slot.controller = seat === 0 ? 'ai' : 'human'; });
  const w = createWorld(settings), { eats } = w.balance.kingdom.food;
  // Everything is in sight, but people eat and seat 0 thinks.
  lit(w); w.aiEnabled = true;
  (w.balance.kingdom.food as { eats: unknown }).eats = eats;
  (w.balance.kingdom.ai as unknown as { order: unknown[] }).order = [];
  for (const building of ['goldmine', 'lumbermill', 'farm']) put(w, building);
  const { rally } = home(w, 0);
  for (let i = own(w, 0, 'builder').length; i < count; i++) spawn(w, 0, 'builder', { x: rally.x + i * 1.5, z: rally.z }, -1);
  Object.assign(w.players[0], { gold: 0, wood: 0, ore: 0 });
  return w;
}
const at = (w: World, kind: string) => own(w, 0, 'builder').filter(u => u.post === own(w, 0, kind)[0].id);

test('gold and wood are staffed first, and when food runs out the Farm before them', () => {
  const w = yard(3);
  run(w, 5);
  assert.deepEqual([at(w, 'goldmine').length, at(w, 'lumbermill').length, at(w, 'farm').length], [1, 1, 0], 'one stays free');
  w.players[0].food = 5;
  run(w, 60);
  assert.ok(at(w, 'farm').length >= 1, 'food first');
  assert.equal(at(w, 'lumbermill').length + at(w, 'goldmine').length + at(w, 'farm').length, 2, 'one stays free');
});

test('hungry with no Farm and no timber for one, a last worker cuts wood and does not dig gold', () => {
  const w = yard(2);
  own(w, 0, 'farm')[0].hp = 0;
  stand(w, 'footman', home(w, 0).rally.x, home(w, 0).rally.z);
  w.players[0].food = 0;
  run(w, 5);
  assert.deepEqual([at(w, 'goldmine').length, at(w, 'lumbermill').length], [0, 1]);
});

test('a dead worker is replaced: the free builder takes his place, and with gold another is trained', () => {
  const w = yard(3);
  run(w, 5);
  at(w, 'goldmine')[0].hp = 0;
  w.players[0].gold = 50;
  run(w, 30);
  assert.equal(at(w, 'goldmine').length, 1);
  assert.equal(own(w, 0, 'builder').length, 3);
});

test('workers run home from an army beside them, and come back when it is gone', () => {
  const w = yard(3);
  run(w, 40);
  const mine = own(w, 0, 'goldmine')[0], foes = Array.from({ length: 6 }, (_, i) => stand(w, 'footman', mine.x + 25 + i * 1.5, mine.z, 1));
  run(w, 7);
  assert.equal(at(w, 'goldmine').length, 0);
  for (const foe of foes) foe.hp = 0;
  run(w, 60);
  assert.equal(at(w, 'goldmine').length, 1);
});
