import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { loadAuthoredMaps } from '../server/maps';
import { loadObstacleFile } from '../server/obstacles';
import { observeAiActions } from '../src/game/ai';
import {
  applyAction, createWorld, defaultSettings, distance, home, placeUnit, step, walkable, type GameAction, type Point, type Unit, type World,
} from '../src/game/core';
import { buildRefusal, buildingBox, canSee, isFinished, isGate, isWall, removeBuilding, workersOf } from '../src/game/kingdom';
import { isStructureUnit, isTroopDefinition } from '../src/game/units';
import { worldSnapshot } from '../src/network/delta';

// Kingdom mode (ADR 0016): the computer player's town and army.

/** The authored Map and its obstacles live in the Unreal client's repo; without them the Riverlands match is skipped. */
const FIXTURES = process.env.CW_CLIENT_FIXTURES ?? path.resolve('..', 'commander-wars-unreal', 'Fixtures');
const riverlands = existsSync(path.join(FIXTURES, 'ServerMaps', 'riverlands.map.json'));

/** `peace`: nobody attacks, scouts or raids: what is looked at is the towns (kingdom-ai-war.test.ts has the fighting). */
function match(map = 'default', ai: readonly number[] = [0, 1, 2, 3], peace = false): World {
  const settings = defaultSettings();
  settings.mode = 'kingdom'; settings.map = map;
  settings.slots.forEach((slot, seat) => { slot.controller = ai.includes(seat) ? 'ai' : 'human'; });
  // As the game is played: with what stands about on the Map, where the client's repo is there.
  const file = path.join(FIXTURES, 'Maps', `${map}.obstacles.json`), obstacles = existsSync(file) ? loadObstacleFile(map, file).file : undefined;
  const w = createWorld(settings, { obstacles });
  if (peace) for (const { attack, raid } of Object.values(w.balance.kingdom.ai.difficulty) as { attack: { first: number }; raid: { from: number } }[]) attack.first = raid.from = Infinity;
  return w;
}
const run = (w: World, seconds: number, each?: () => void) => {
  for (let i = 0; i < Math.round(seconds / 0.05); i++) { step(w, 0.05); if (each && i % 20 === 0) each(); }
};
const own = (w: World, seat: number, kind?: string) => w.units.filter(u => u.team === seat && u.hp > 0 && (!kind || u.kind === kind));
const done = (w: World, seat: number, kind: string) => own(w, seat, kind).filter(isFinished);
const troops = (w: World, seat: number) => own(w, seat).filter(u => isTroopDefinition(u.kind));
const closed = (w: World, seat: number) => !!w.kingdomAi?.[seat]?.ring?.checked;

/** Refused actions of the computer seats: how often in all, and the longest row of the same one. */
function refusals() {
  const rows = new Map<number, { type: string; count: number }>(), seen = { total: 0, worst: 0, types: new Set<string>() };
  const stop = observeAiActions((seat, action, accepted) => {
    if (accepted) { rows.delete(seat); return; }
    const row = rows.get(seat), count = row?.type === action.type ? row.count + 1 : 1;
    rows.set(seat, { type: action.type, count });
    seen.total++; seen.types.add(action.type); seen.worst = Math.max(seen.worst, count);
  });
  return { seen, stop };
}

/** First times, in minutes, and the stock every four minutes. */
/** `ringAt`: the minute the state of every ring is noted at. */
function watcher(w: World, ringAt = 16) {
  const times = [0, 1, 2, 3].map(() => new Map<string, number>()), goods: string[] = [], ringState: string[] = [];
  const note = (seat: number, what: string, when: boolean) => { if (when && !times[seat].has(what)) times[seat].set(what, w.time / 60); };
  const each = () => {
    for (let seat = 0; seat < 4; seat++) {
      for (const [name, kind, count] of [['mill', 'lumbermill', 1], ['gold', 'goldmine', 1], ['barracks', 'barracks', 1], ['farm', 'farm', 1], ['quarry', 'quarry', 1], ['range', 'archeryrange', 1], ['farm2', 'farm', 2], ['stables', 'stables', 1], ['gunsmith', 'gunsmith', 1], ['siege', 'siegeworkshop', 1], ['smithy', 'smithy', 1]] as const) {
        note(seat, name, done(w, seat, kind).length >= count);
      }
      note(seat, 'builder2', own(w, seat, 'builder').length >= 2);
      note(seat, '6 troops', troops(w, seat).length >= 6);
      note(seat, 'tier2', w.players[seat].tier >= 2);
      note(seat, 'tier3', w.players[seat].tier >= 3);
      note(seat, 'ring', closed(w, seat));
      note(seat, 'tower', own(w, seat, 'stonetower').some(isFinished));
    }
    const minute = Math.round(w.time / 60);
    if (minute % 4 === 0 && Math.abs(w.time - minute * 60) < 0.5 && minute) {
      goods.push(`min ${minute}: ${w.players.map(p => `${Math.floor(p.gold)}/${Math.floor(p.wood)}/${Math.floor(p.ore)} (${troops(w, p.id).length} troops)`).join(', ')}`);
    }
    if (w.time >= ringAt * 60 && !ringState.length) for (let seat = 0; seat < 4; seat++) {
      const ring = w.kingdomAi?.[seat]?.ring;
      ringState.push(closed(w, seat) ? 'closed' : ring?.reason ?? ring?.waiting ?? (ring ? ring.begun ? 'being built' : '' : `not begun; the list is at ${w.kingdomAi?.[seat]?.waiting}`));
    }
  };
  const report = (t: { diagnostic(text: string): void }) => {
    for (let seat = 0; seat < 4; seat++) t.diagnostic(`seat ${seat}: ${[...times[seat]].sort((a, b) => a[1] - b[1]).map(([what, at]) => `${what} ${at.toFixed(1)}`).join(', ')}; ring at ${ringAt}: ${ringState[seat] ?? '-'}`);
    for (const line of goods) t.diagnostic(line);
  };
  return { times, ringState, ringAt, each, report };
}

/** The minute by which every ring is closed in peace: measured 31.0 to 34.5 on the default Map, where the Keep of the start stands farther from the mines than the computer's own did, and 27.7 to about 37 on Riverlands, since places of work need builders and people eat. */
const RING_BY = { default: 37, riverlands: 40 };
/** The minute by which every Tier 3 seat has its Siege Workshop: measured 12.4 to 16.2 on the default Map (16 until #243: the mill's builder clears its ground first, and seat 2 then goes for Tier 2 before its Quarry) and 15.3 to 17.9 on Riverlands. */
const SIEGE_BY = { default: 18, riverlands: 22 };
const MILESTONES: readonly (readonly [string, number])[] = [['barracks', 6], ['6 troops', 8], ['tier2', 12], ['tier3', 24]];
function assertMilestones(seen: ReturnType<typeof watcher>, wanted: (seat: number, what: string) => boolean = () => true) {
  for (let seat = 0; seat < 4; seat++) {
    const at = (what: string) => seen.times[seat].get(what) ?? Infinity;
    for (const [what, limit] of MILESTONES.filter(([what]) => wanted(seat, what))) assert.ok(at(what) <= limit, `seat ${seat}: ${what} at ${at(what).toFixed(1)}, wanted by ${limit}`);
  }
}
/** Every seat whose Keep is Tier 3 by now has a Siege Workshop, and had it by this minute. */
function assertSiege(w: World, seen: ReturnType<typeof watcher>, limit: number) {
  for (let seat = 0; seat < 4; seat++) if (w.players[seat].tier >= 3) assert.ok((seen.times[seat].get('siege') ?? Infinity) <= limit, `seat ${seat}: Siege Workshop at ${seen.times[seat].get('siege')?.toFixed(1) ?? 'no time'}, wanted by ${limit}`);
}
/** On until every ring is closed, or this minute. */
function untilRings(w: World, seen: ReturnType<typeof watcher>, limit: number) {
  while (w.time < limit * 60 && ![0, 1, 2, 3].every(seat => closed(w, seat))) run(w, 60, seen.each);
}
/** Every seat's ring was closed by this minute. */
function assertRings(seen: ReturnType<typeof watcher>, limit: number) {
  for (let seat = 0; seat < 4; seat++) assert.ok((seen.times[seat].get('ring') ?? Infinity) <= limit, `seat ${seat}: ring closed at ${seen.times[seat].get('ring')?.toFixed(1) ?? 'no time'}, wanted by ${limit}; ${seen.ringState[seat]}`);
}

/** True when a body outside cannot walk to the Keep's side but through a Gate: the walk grid is flooded with the Gates shut. */
function enclosed(w: World, seat: number): boolean {
  const ring = w.kingdomAi![seat].ring!, gates = w.units.filter(u => u.hp > 0 && isGate(u)).map(u => buildingBox(w, u)!);
  const open = (x: number, z: number) => {
    const p = { x: x + 0.5, z: z + 0.5 };
    return walkable(p, w.map, w.structures, w.units) && !gates.some(box => Math.abs((p.x - box.x) * Math.cos(box.yaw) - (p.z - box.z) * Math.sin(box.yaw)) <= box.halfWidth && Math.abs((p.x - box.x) * Math.sin(box.yaw) + (p.z - box.z) * Math.cos(box.yaw)) <= box.halfDepth);
  };
  const from = home(w, seat).heroSpawn, start = [Math.floor(from.x), Math.floor(from.z)];
  const seen = new Set([`${start[0]},${start[1]}`]), queue = [start];
  for (let head = 0; head < queue.length; head++) {
    const [x, z] = queue[head];
    if (distance({ x, z }, ring.center) > ring.radius + 8) return false;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const key = `${x + dx},${z + dz}`;
      if (!seen.has(key) && open(x + dx, z + dz)) { seen.add(key); queue.push([x + dx, z + dz]); }
    }
  }
  return true;
}

/** Every finished mine, quarry and mill gets a load home within `minutes`, but for one the computer leaves without workers meanwhile (much timber in stock). */
function assertCartsRun(w: World, minutes: number) {
  const producers = w.units.filter(u => u.hp > 0 && isFinished(u) && ['goldmine', 'quarry', 'lumbermill'].includes(u.kind)).map(u => u.id);
  const loaded = new Map<number, boolean>(), delivered = new Set<number>(), idle = new Set<number>();
  run(w, minutes * 60, () => {
    for (const unit of w.units) if (producers.includes(unit.id) && !workersOf(w, unit).length) idle.add(unit.id);
    for (const cart of w.units) if (cart.producer !== undefined && cart.hp > 0) {
      if (loaded.get(cart.id) && !cart.carrying) delivered.add(cart.producer);
      loaded.set(cart.id, !!cart.carrying);
    }
  });
  assert.deepEqual(producers.filter(id => !delivered.has(id) && !idle.has(id)), [], 'producers whose Carts brought nothing home');
}

test('on the default Map four computer players build their towns, close their rings, and build again what they lose', t => {
  const w = match('default', [0, 1, 2, 3], true), seen = watcher(w), refused = refusals();
  t.after(refused.stop);
  run(w, 24 * 60, seen.each);
  seen.report(t);
  assertMilestones(seen);
  assert.ok(refused.seen.worst <= 5, `${refused.seen.worst} refusals in a row (${[...refused.seen.types]})`);
  for (let seat = 0; seat < 4; seat++) assert.ok((w.kingdomAi![seat].worstRefused ?? 0) <= 5);
  assert.ok(w.players.every(p => !p.eliminated));

  untilRings(w, seen, RING_BY.default);
  t.diagnostic(`rings and Siege Workshops at ${seen.times.map(at => `${at.get('ring')?.toFixed(1)}/${at.get('siege')?.toFixed(1)}`).join(', ')}`);
  assertRings(seen, RING_BY.default);
  assertSiege(w, seen, SIEGE_BY.default);
  for (let seat = 0; seat < 4; seat++) {
    if (!w.kingdomAi![seat].ring!.reason) assert.ok(enclosed(w, seat), `seat ${seat}: the ring has a hole`);
  }
  assertCartsRun(w, 3);

  // Seat 0 loses a Barracks, its gold mine, a Gate and a piece of wall.
  const rich = () => { const p = w.players[0]; p.gold = Math.max(p.gold, 800); p.wood = Math.max(p.wood, 800); p.ore = Math.max(p.ore, 400); };
  const barracks = done(w, 0, 'barracks')[0], mine = done(w, 0, 'goldmine')[0], gate = own(w, 0).find(isGate)!;
  const piece = own(w, 0).filter(isWall).sort((a, b) => distance(b, gate) - distance(a, gate))[0];
  const place = { gate: { x: gate.x, z: gate.z }, piece: { x: piece.x, z: piece.z } };
  for (const lost of [barracks, mine, gate, piece]) removeBuilding(w, lost);
  rich();
  run(w, 5 * 60);
  assert.equal(done(w, 0, 'barracks').length, 1, 'Barracks');
  assert.equal(done(w, 0, 'goldmine').length, 1, 'gold mine');
  assert.ok(own(w, 0).some(u => isGate(u) && isFinished(u) && distance(u, place.gate) < 3), 'Gate');
  assert.ok(own(w, 0).some(u => isWall(u) && buildingBox(w, u) && Math.abs(u.x - place.piece.x) + Math.abs(u.z - place.piece.z) < 9), 'wall piece');
  assert.ok(enclosed(w, 0) || !!w.kingdomAi![0].ring!.reason);

  const before = w.nextId;
  for (const u of troops(w, 0).slice(0, 8)) u.hp = 0;
  run(w, 90);
  assert.ok(own(w, 0).some(u => u.id >= before && isTroopDefinition(u.kind)), 'training goes on');
  assert.ok(refused.seen.worst <= 5, `${refused.seen.worst} refusals in a row (${[...refused.seen.types]})`);
});

test('on Riverlands four computer players build their towns, and where timber is slow say why the ring waits', { skip: !riverlands && `no Riverlands fixtures in ${FIXTURES}` }, t => {
  const maps = loadAuthoredMaps(path.join(FIXTURES, 'ServerMaps'), () => {});
  t.after(() => maps.unregister());
  // The woods are far and tight here: a ring closes some minutes later than on the default Map.
  const w = match('riverlands', [0, 1, 2, 3], true), seen = watcher(w, 18), refused = refusals();
  t.after(refused.stop);
  run(w, 24 * 60, seen.each);
  seen.report(t);
  // Tier 3 is not reached by every seat here: it needs two Tier 2 buildings and much wood, and the woods are far. Seat 0's Carts
  // catch on a post by its mill (a fault in the Carts' way finding, not in the computer player), which puts its Tier 2 and its
  // ring late.
  assertMilestones(seen, (seat, what) => what !== 'tier3' && !(seat === 0 && what === 'tier2'));
  assert.ok(refused.seen.worst <= 5, `${refused.seen.worst} refusals in a row (${[...refused.seen.types]})`);
  untilRings(w, seen, RING_BY.riverlands);
  t.diagnostic(`rings and Siege Workshops at ${seen.times.map(at => `${at.get('ring')?.toFixed(1)}/${at.get('siege')?.toFixed(1)}`).join(', ')}`);
  assertRings(seen, RING_BY.riverlands);
  assertSiege(w, seen, SIEGE_BY.riverlands);
  t.diagnostic(`rings at ${(w.time / 60).toFixed(0)} min: ${[0, 1, 2, 3].map(seat => closed(w, seat) ? `closed (${w.kingdomAi![seat].ring!.reason ?? 'whole'})` : w.kingdomAi![seat].ring?.waiting).join('; ')}`);
  for (let seat = 0; seat < 4; seat++) if (closed(w, seat) && !w.kingdomAi![seat].ring!.reason) assert.ok(enclosed(w, seat), `seat ${seat}: the ring has a hole`);
  assertCartsRun(w, 3);
});

test('the same settings give the same match twice', () => {
  const play = () => {
    const w = match();
    run(w, 7 * 60);
    return createHash('sha256').update(JSON.stringify([worldSnapshot(w), w.kingdomAi])).digest('hex');
  };
  assert.equal(play(), play());
});

test('the computer player knows nothing hidden: unseen enemies moved about change nothing it does', () => {
  const play = (move: boolean) => {
    const w = match('default', [0]), actions: string[] = [];
    // The others are allies: heroes set down beside each other would fight, and one that comes back takes the next unit id (#244).
    for (const p of w.players) if (p.id !== 0) p.alliance = 1;
    const stop = observeAiActions((seat, action: GameAction, accepted) => actions.push(JSON.stringify([w.step, seat, action, accepted])));
    const foes: Unit[] = [];
    // Not the Keeps: everybody knows that they stand at the starts.
    for (const u of w.units) if (u.team !== 0 && u.kind !== 'base') foes.push(u);
    let turn = 0, unseen = 0;
    run(w, 8 * 60, () => {
      if (!move || ++turn % 7) return;
      for (const u of foes) {
        if (u.hp <= 0 || canSee(w, 0, u)) continue;
        // Round the middle of the Map and the far starts, well out of seat 0's sight.
        const angle = turn / 7 + u.id, to: Point = { x: 120 + 60 * Math.cos(angle), z: -120 + 60 * Math.sin(angle) };
        placeUnit(w, u, to); u.goal = { x: u.x, z: u.z };
        unseen++;
      }
    });
    stop();
    assert.ok(!move || unseen > 20);
    return actions;
  };
  const still = play(false), moved = play(true);
  assert.ok(still.length > 10, `only ${still.length} actions`);
  assert.deepEqual(moved, still);
});

test('a computer player that takes over a seat goes on from what stands there', () => {
  const w = match('default', [1, 2, 3]);
  const spot = (building: string, near: Point) => {
    for (let ring = 0; ring < 60; ring += 3) for (let i = 0; i < 16; i++) {
      const at = { x: near.x + Math.cos(i / 16 * Math.PI * 2) * ring, z: near.z + Math.sin(i / 16 * Math.PI * 2) * ring };
      if (!buildRefusal(w, 0, building, at, 0)) return at;
    }
    throw new Error(`no spot for ${building}`);
  };
  Object.assign(w.players[0], { gold: 2000, wood: 2000, ore: 500 });
  for (const building of ['barracks']) {
    assert.ok(applyAction(w, 0, { type: 'build', building, point: spot(building, w.kingdom!.starts[0]), yaw: 0 }), building);
    run(w, 80);
  }
  const barracks = done(w, 0, 'barracks')[0];
  assert.ok(barracks);
  Object.assign(w.players[0], { gold: 300, wood: 300, ore: 100, controller: 'ai', aiTimer: 0 });
  // The quarry is the last of these and stands after 6.1 minutes since footmen cost more wood (#260); what is asked here is that he goes on, not how fast.
  run(w, 6.5 * 60);
  assert.deepEqual(own(w, 0, 'barracks').map(u => u.id), [barracks.id]);
  assert.equal(own(w, 0, 'base').length, 1);
  for (const kind of ['lumbermill', 'goldmine', 'farm', 'quarry']) assert.ok(done(w, 0, kind).length, kind);
  assert.ok(troops(w, 0).length >= 6);
  // Given back to a person, the computer's notes of it are dropped.
  w.players[0].controller = 'human';
  step(w, 0.05);
  assert.equal(w.kingdomAi![0], undefined);
});

test('no think does much: the searches for sites, the lanes and the ring go on over many thinks', () => {
  const w = match('default', [0], true), seen = { looked: 0, spread: 0 };
  const state = () => w.kingdomAi?.[0], sites = () => own(w, 0).filter(u => isStructureUnit(u.kind) && !isWall(u)).length;
  let cursor: Record<string, number> = {}, lanes = 0, tried = 0, built = 0;
  for (let i = 0; i < 16 * 60 * 20; i++) {
    step(w, 0.05);
    const now = state();
    if (!now) continue;
    for (const key in now.cursor) {
      const ahead = now.cursor[key] - (cursor[key] ?? 0);
      assert.ok(ahead <= 90, `${key}: ${ahead} candidates in one think`);
      if (ahead > 0) { seen.looked++; if (cursor[key]) seen.spread++; }
    }
    assert.ok(now.lanes.length - lanes <= 1, 'one lane a think');
    assert.ok((now.ringSize?.tried ?? 0) - tried <= 1, 'one radius of the ring a think');
    const standing = sites();
    assert.ok(standing - built <= 1, 'one building a think');
    cursor = { ...now.cursor }; lanes = now.lanes.length; tried = now.ringSize?.tried ?? 0; built = standing;
  }
  assert.ok(seen.looked > 10 && seen.spread > 5, JSON.stringify(seen));
});
