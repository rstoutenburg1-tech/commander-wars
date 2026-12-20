import assert from 'node:assert/strict';
import test from 'node:test';
import { decisionHistory, enableDecisionLog, evaluateConsiderations, fallBackPoint, lastDecision, rallyReady, regimentView } from '../src/game/behaviour';
import { isRouting } from '../src/game/combat';
import { actionRefusal, applyAction, commandRegiment, createWorld, distance, spawn, step, type Point, type Regiment, type Unit, type World } from '../src/game/core';
import { BALANCES, validateUtility } from '../src/game/balance';
import { worldSnapshot } from '../src/network/delta';

// #188 (ADR 0014): behind `utility.switches.routing` a losing Regiment falls back in order (`fallback`), breaks (`rout`) and rallies (`rally`) as Behaviours, with the rules of
// ADR 0010 unchanged. These tests turn the switches on themselves (and off, for the comparison with the old rules). The existing Routing tests run both ways in
// tests/routing.test.ts, tests/routing-reports.test.ts and the rest of the suite (`CW_ROUTING=1 pnpm test:utility`).

const DT = 0.05;
const run = (w: World, steps: number) => { for (let i = 0; i < steps; i++) step(w, DT); };
const seconds = (w: World, s: number) => run(w, Math.round(s / DT));
const regiment = (w: World, team = 0, index = 0) => w.regiments.find(r => r.team === team && r.index === index)!;

interface Options { routing?: boolean; engageHold?: boolean; attackedOnMarch?: boolean; mine?: number; at?: Point; foes?: number; foeAt?: Point; order?: 'advance' | 'hold' | 'move' | 'attack' | 'retreat'; goal?: Point; cohesion?: number; foeSpeed?: number }
/** Team 0's footmen in a block at `at` (open ground, 250 m from their Keep); team 1's footmen advance on them from `foeAt`. No AI player, no hero, no field troops. */
function skirmish(o: Options = {}) {
  const w = createWorld();
  w.aiEnabled = false;
  for (const p of w.players) { p.production.interval = 0; p.autoTracking = true; }
  w.units = w.units.filter(u => u.kind === 'base' || u.kind === 'gate');
  Object.assign(w.balance.utility.switches, { engageHold: o.engageHold ?? false, attackedOnMarch: o.attackedOnMarch ?? false, shoot: false, routing: o.routing ?? true });
  enableDecisionLog(w);
  const at = o.at ?? { x: -40, z: 0 }, foeAt = o.foeAt ?? { x: -42, z: 22 };
  const mine = Array.from({ length: o.mine ?? 10 }, (_, i) => spawn(w, 0, 'footman', { x: at.x + (i % 5) * 2, z: at.z + Math.floor(i / 5) * 2 }, 0));
  const foes = Array.from({ length: o.foes ?? 16 }, (_, i) => spawn(w, 1, 'footman', { x: foeAt.x + (i % 8) * 2, z: foeAt.z + Math.floor(i / 8) * 2 }, 0));
  const r = regiment(w);
  const goal = o.goal ?? at;
  if (o.order === 'hold') commandRegiment(w, 0, 0, 'hold'); else commandRegiment(w, 0, 0, o.order ?? 'advance', goal);
  commandRegiment(w, 1, 0, 'advance', goal);
  if (o.cohesion !== undefined) r.cohesion = o.cohesion;
  return { w, r, mine, foes };
}
const anchorOf = (units: Unit[]) => { const alive = units.filter(u => u.hp > 0); return { x: alive.reduce((s, u) => s + u.x, 0) / alive.length, z: alive.reduce((s, u) => s + u.z, 0) / alive.length }; };
const chosen = (w: World, r: Regiment) => decisionHistory(w, r).map(e => e.chosen);
const near = (actual: number, expected: number, message?: string) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message ?? ''} expected ${expected}, got ${actual}`);

test('Balance: routing is off by default, its numbers are validated, and a Retreat order forbids rout', { skip: BALANCES.default.utility.switches.routing && 'run with the switch off' }, () => {
  const u = BALANCES.default.utility;
  assert.equal(u.switches.routing, false);
  assert.equal(u.routBelow, 0);
  assert.equal(u.fallBackDistance, 15);
  const names = (id: string) => u.behaviours.find(b => b.id === id)!.considerations.map(c => c.consideration);
  assert.deepEqual(names('fallback'), ['cohesion', 'forceRatio', 'flankRearThreat', 'distanceToBase']);
  assert.deepEqual(names('rout'), ['cohesion', 'forceRatio', 'flankRearThreat', 'distanceToBase', 'heroNear']);
  assert.deepEqual(names('rally'), ['rallyReady']);
  assert.equal(u.stance.retreat.fallback, 'forced');
  assert.equal(u.stance.retreat.rout, undefined, 'a Regiment that is already retreating does not rout');
  for (const order of ['move', 'moveEngaged', 'advance', 'hold', 'attack', 'follow'] as const) assert.equal(u.stance[order].rout, 'allowed', order);
  for (const order of ['move', 'hold', 'attack', 'follow', 'moveEngaged'] as const) assert.equal(u.stance[order].fallback, undefined, `no fallback under ${order}: an Attack is obeyed and a Move or Hold stays`);
  const on = structuredClone(u); on.switches.routing = true;
  assert.doesNotThrow(() => validateUtility(on), 'the group needs no other switch');
  const bad = (change: (u: any) => void) => { const copy = structuredClone(u) as any; change(copy); return () => validateUtility(copy); };
  assert.throws(bad(x => { x.fallBackDistance = 0; }), /utility\.fallBackDistance must be greater than 0/);
  assert.throws(bad(x => { delete x.fallBackDistance; }), /utility\.fallBackDistance/);
  assert.throws(bad(x => { x.routBelow = 10; }), /considerations\[0\]\.curve\.from must be utility\.routBelow \/ 100/);
  assert.doesNotThrow(bad(x => { x.routBelow = 10; x.behaviours.find((b: any) => b.id === 'rout').considerations[0].curve.from = 0.1; }));
});

// ---- Rally ready ---------------------------------------------------------------------------------------------------------------------------------------------

test('Rally ready: 0 for a steady Regiment, a ramp while Routing, 1 when a rule of ADR 0010 holds', () => {
  const { w, r, foes } = skirmish({ cohesion: 100, foes: 1, foeAt: { x: -40, z: 80 } });
  assert.equal(rallyReady(w, r), 0, 'a steady Regiment is not rallying');
  r.cohesion = 50; assert.equal(rallyReady(w, r), 0);
  // Routing in the open with the quiet clock running: 3 s of the 6 are quiet.
  foes[0].hp = 0; foes[0].garrison = undefined;
  r.cohesion = 0; seconds(w, 0.1);
  assert.equal(isRouting(r), true);
  const t0 = r.routingQuietSince!;
  assert.ok(rallyReady(w, r) < 0.1, 'just broke');
  const quiet = w.time;
  while (w.time - t0 < 3 - 1e-9) { step(w, DT); if (!isRouting(r)) break; }
  assert.equal(isRouting(r), true);
  const mid = rallyReady(w, r);
  near(mid, (w.time - t0) / w.balance.routing.rallySeconds);
  assert.ok(mid > 0.4 && mid < 0.6, `halfway to the quiet time: ${mid}`);
  assert.ok(quiet >= t0);
  // The quiet time (6 s) reached: ready.
  r.routingQuietSince = w.time - w.balance.routing.rallySeconds;
  assert.equal(rallyReady(w, r), 1);
  // With the hero near the quiet time is 3 s.
  r.routingQuietSince = w.time - w.balance.routing.heroRallySeconds - 0.01;
  assert.ok(rallyReady(w, r) < 1);
  const c = anchorOf(w.units.filter(u => u.team === 0 && u.regiment === 0 && u.kind === 'footman'));
  const hero = spawn(w, 0, 'hero', { x: c.x + 10, z: c.z });
  hero.speed = 0;
  assert.equal(rallyReady(w, r), 1, 'hero within 20 m: 3 s are enough');
});

test('Rally ready: the maximum rout time, an enemy near that stops the clock, and the home share', () => {
  const { w, r, mine } = skirmish({ foes: 1, foeAt: { x: -40, z: 18 } });
  mine.forEach(u => { u.speed = 0; });
  Object.assign(w.units.find(u => u.team === 1 && u.kind === 'footman')!, { speed: 0, attackTimer: 1e9, hp: 1e6, maxHp: 1e6 });
  r.cohesion = 0; seconds(w, 0.1);
  assert.equal(isRouting(r), true);
  seconds(w, 10);
  assert.ok(isRouting(r), 'an enemy 18 m away keeps it routing');
  assert.ok(rallyReady(w, r) < 0.3, `an enemy within 25 m stops the quiet clock; the maximum rout time is 60 s: ${rallyReady(w, r)}`);
  seconds(w, 20);
  const ramp = rallyReady(w, r);
  assert.ok(ramp > 0.45 && ramp < 0.55, `30 s of 60: ${ramp}`);
  // Home: the troops moved into their base.
  const keep = w.map.territories[0].base;
  mine.forEach(u => { u.x = keep.x; u.z = keep.z; });
  assert.equal(rallyReady(w, r), 1, 'the home share is met');
});

test('Rally ready: a broken Regiment that has not run is ready at home or beside its hero, and not elsewhere', () => {
  const away = skirmish({ cohesion: 0, foes: 0 });
  assert.ok(rallyReady(away.w, away.r) < 1, 'at 0 Cohesion in the open');
  const keep = away.w.map.territories[0].base;
  const home = skirmish({ cohesion: 0, foes: 0, at: { x: keep.x, z: keep.z } });
  assert.equal(rallyReady(home.w, home.r), 1, 'at home');
  const hero = skirmish({ cohesion: 0, foes: 0 });
  const c = anchorOf(hero.mine);
  spawn(hero.w, 0, 'hero', { x: c.x + 12, z: c.z });
  assert.equal(rallyReady(hero.w, hero.r), 1, 'beside its hero');
  const far = skirmish({ cohesion: 0, foes: 0 });
  const c2 = anchorOf(far.mine);
  spawn(far.w, 0, 'hero', { x: c2.x + 40, z: c2.z });
  assert.ok(rallyReady(far.w, far.r) < 1, 'a hero 40 m away is not beside it');
});

test('every Consideration, including Rally ready, comes back from evaluateConsiderations by name', () => {
  const { w, r } = skirmish();
  const all = evaluateConsiderations(w, r, 10, regimentView(w, r));
  assert.ok('rallyReady' in all);
  assert.deepEqual(Object.keys(evaluateConsiderations(w, r, 10, regimentView(w, r), new Set(['rallyReady']))), ['rallyReady']);
});

test('the fall back point is fallBackDistance toward the muster point, and the muster point itself when it is nearer', () => {
  const { w, r } = skirmish();
  const view = regimentView(w, r), centre = view.centre!, home = w.map.territories[0].rally;
  const point = fallBackPoint(w, r, view)!;
  assert.ok(Math.abs(distance(centre, point) - w.balance.utility.fallBackDistance) < 1);
  assert.ok(distance(point, home) < distance(centre, home) - 10, 'nearer home');
  const close = skirmish({ at: { x: home.x + 5, z: home.z + 5 } });
  const view2 = regimentView(close.w, close.r);
  assert.ok(distance(fallBackPoint(close.w, close.r, view2)!, home) < 1.5, 'the muster point at most');
});

// ---- The Behaviours ------------------------------------------------------------------------------------------------------------------------------------------

test('a losing Regiment under an Advance falls back in order before it breaks: an effective Move toward home, the standing order kept', () => {
  const { w, r, mine } = skirmish();
  const home = w.map.territories[0].rally, start = distance(anchorOf(mine), home);
  let fell: { cohesion: number; movement: string } | undefined;
  for (let t = 0; t < 20 * 40 && !isRouting(r); t++) {
    step(w, DT);
    if (r.behaviour === 'fallback' && !fell) fell = { cohesion: r.cohesion, movement: r.movement };
  }
  assert.ok(fell, 'it fell back');
  assert.ok(fell.cohesion > 0, 'while it still had Cohesion');
  assert.equal(fell.movement, 'move', 'an effective Move');
  assert.equal(r.order!.movement, 'advance', 'the standing order is the player\'s');
  assert.ok(chosen(w, r).indexOf('fallback') < chosen(w, r).indexOf('rout'), 'before it broke');
  assert.ok(distance(anchorOf(mine), home) < start - 3, 'nearer home');
  const entry = decisionHistory(w, r).find(e => e.chosen === 'fallback')!;
  assert.ok(entry.considerations.cohesion < 0.5 && entry.considerations.forceRatio < 0.5, 'the log shows why');
});

test('a strong Regiment does not fall back, and neither does one at home', () => {
  const strong = skirmish({ mine: 16, foes: 6 });
  seconds(strong.w, 30);
  assert.ok(!chosen(strong.w, strong.r).includes('fallback') && !chosen(strong.w, strong.r).includes('rout'));
  const keep = skirmish().w.map.territories[0].base;
  const home = skirmish({ at: { x: keep.x, z: keep.z }, foeAt: { x: keep.x, z: keep.z + 20 }, cohesion: 20 });
  seconds(home.w, 10);
  assert.ok(!chosen(home.w, home.r).includes('fallback'), 'at home there is nowhere to fall back to');
});

test('under an Attack order a losing Regiment does not fall back (ADR rule 3), and can still rout', () => {
  const { w, r, foes } = skirmish({ order: 'attack' });
  commandRegiment(w, 0, 0, 'attack', undefined, foes[0].id);
  for (let t = 0; t < 20 * 60 && !isRouting(r); t++) step(w, DT);
  assert.ok(!chosen(w, r).includes('fallback'), 'never a fallback');
  assert.equal(isRouting(r), true, 'the way off an Attack is the rout');
  assert.equal(r.order!.movement, 'attack', 'its standing order is still the Attack');
});

test('a Regiment at 0 Cohesion with bad odds and a threatened rear routs; at its base, or beside its hero, it does not: it rallies at once', () => {
  // In the open, the enemy behind it (the Regiment faces +z, its goal; the enemy stands at -z).
  const open = skirmish({ cohesion: 0, foeAt: { x: -42, z: -22 }, order: 'move', goal: { x: -40, z: 30 } });
  open.r.facing = 0;
  seconds(open.w, 0.5);
  assert.equal(isRouting(open.r), true, 'it broke');
  const entry = decisionHistory(open.w, open.r).find(e => e.chosen === 'rout')!;
  assert.ok(entry.considerations.forceRatio < 0.5 && entry.considerations.flankRearThreat > 0.5, 'bad odds and a threatened rear');
  assert.equal(entry.order, 'moveEngaged', 'a Move that is broken reads the Engaged row, where rout is allowed');
  // At its base.
  const keep = open.w.map.territories[0].base;
  const base = skirmish({ cohesion: 0, at: { x: keep.x, z: keep.z }, foeAt: { x: keep.x + 2, z: keep.z - 22 } });
  seconds(base.w, 0.3);
  assert.equal(isRouting(base.r), false);
  assert.ok(!chosen(base.w, base.r).includes('rout'));
  assert.equal(base.r.cohesion >= base.w.balance.routing.ralliedCohesion, true, 'it rallied at once');
  assert.equal(chosen(base.w, base.r)[0], 'rally');
  assert.equal(base.r.behaviour, 'hold');
  assert.equal(base.r.movement, 'hold');
  // Beside its hero: it holds where it stands, hero or no hero joined.
  const hero = skirmish({ cohesion: 0, foeAt: { x: -42, z: -22 } });
  const c = anchorOf(hero.mine);
  spawn(hero.w, 0, 'hero', { x: c.x + 8, z: c.z });
  seconds(hero.w, 0.3);
  assert.equal(isRouting(hero.r), false);
  assert.equal(chosen(hero.w, hero.r)[0], 'rally');
  assert.equal(hero.r.cohesion >= hero.w.balance.routing.ralliedCohesion, true);
  assert.ok(distance(anchorOf(hero.mine), c) < 2, 'it did not run');
});

test('the Routing mark is on the wire exactly while rout is the current Behaviour', () => {
  const { w, r, foes } = skirmish();
  let sawRout = false, sawRally = false, was = false;
  for (let t = 0; t < 20 * 120; t++) {
    step(w, DT);
    const entry = worldSnapshot(w).regiments.find(e => e.team === 0 && e.index === 0)!;
    assert.equal(entry.routing === true, r.behaviour === 'rout', `step ${t}: mark ${entry.routing}, Behaviour ${r.behaviour}`);
    assert.equal(r.routing === true, r.behaviour === 'rout');
    if (r.behaviour === 'rout') sawRout = true;
    if (was && !isRouting(r)) { sawRally = true; assert.equal(r.behaviour, 'hold', 'hold is the Behaviour after a rally'); }
    was = isRouting(r);
    if (t === 20 * 30) foes.forEach(u => { u.hp = 0; }); // the chase ends: the Regiment can rally in the quiet
  }
  assert.ok(sawRout && sawRally, 'it broke and rallied');
});

test('rout and rally come on the same steps as the old rules, from the same fight', () => {
  const timeline = (routing: boolean) => {
    const { w, r, foes } = skirmish({ routing, order: 'hold' });
    const events: string[] = [];
    let was = false;
    for (let t = 0; t < 20 * 90; t++) {
      step(w, DT);
      if (isRouting(r) !== was) { events.push(`${isRouting(r) ? 'rout' : 'rally'}@${t}`); was = isRouting(r); }
      if (t === 20 * 40) foes.forEach(u => { u.hp = 0; }); // the chase ends: the Regiment rallies in the quiet
    }
    return events;
  };
  const off = timeline(false), on = timeline(true);
  assert.ok(off.length >= 2, `the scenario routs and rallies with the rules as they were: ${off}`);
  assert.deepEqual(on, off);
});

test('a Retreat order always withdraws and never routs; under it fallback is forced', () => {
  const { w, r, mine } = skirmish({ order: 'retreat', cohesion: 0 });
  const home = w.map.territories[0].rally, start = distance(anchorOf(mine), home);
  seconds(w, 20);
  assert.equal(isRouting(r), false, 'a Regiment already retreating does not rout');
  assert.ok(chosen(w, r).every(c => c === 'fallback'));
  assert.equal(r.movement, 'retreat');
  assert.equal(r.behaviour, 'fallback');
  assert.ok(distance(anchorOf(mine), home) < start - 20, 'it withdrew');
  const entry = lastDecision(w, r)!;
  assert.equal(entry.order, 'retreat');
  assert.equal(entry.scores.find(s => s.id === 'rout')?.mark, 'forbidden');
  assert.equal(entry.reason, 'forced');
});

test('what the rules do today with the switch off: a Regiment under a Retreat order whose Cohesion reaches 0 routs', () => {
  const { w, r } = skirmish({ routing: false, order: 'retreat', cohesion: 0 });
  seconds(w, 0.2);
  assert.equal(isRouting(r), true);
  const on = skirmish({ routing: true, order: 'retreat', cohesion: 0 });
  seconds(on.w, 0.2);
  assert.equal(isRouting(on.r), false);
});

test('orders to a Routing Regiment are refused as before, and a Regiment that rallies takes orders again', () => {
  const { w, r, mine } = skirmish({ order: 'advance' });
  for (let t = 0; t < 20 * 60 && !isRouting(r); t++) step(w, DT);
  assert.equal(isRouting(r), true);
  const action = { type: 'order', ids: mine.map(u => u.id), order: 'move', point: { x: 0, z: 0 } };
  assert.equal(applyAction(w, 0, action), false);
  assert.equal(actionRefusal(w, 0, action)?.reason, 'routing');
  commandRegiment(w, 0, 0, 'advance', { x: 0, z: 0 });
  assert.equal(r.movement, 'retreat');
  assert.equal(r.order!.movement, 'advance', 'the standing order was not overwritten by the rout');
  w.units.filter(u => u.team === 1).forEach(u => { u.hp = 0; });
  for (let t = 0; t < 20 * 20 && isRouting(r); t++) step(w, DT);
  assert.equal(isRouting(r), false);
  assert.equal(r.movement, 'hold');
  assert.equal(applyAction(w, 0, action), true);
  assert.equal(r.movement, 'move');
});

test('with attackedOnMarch on, a Regiment attacked on a Move stops, fights back and can be routed under the moveEngaged row', () => {
  const { w, r } = skirmish({ engageHold: true, attackedOnMarch: true, routing: true, order: 'move', goal: { x: 60, z: 0 }, at: { x: -70, z: 0 }, foes: 24, foeAt: { x: -70, z: 18 } });
  for (let t = 0; t < 20 * 90 && !isRouting(r); t++) step(w, DT);
  assert.equal(isRouting(r), true, 'it was routed');
  const history = decisionHistory(w, r);
  assert.ok(history.some(e => e.order === 'moveEngaged' && e.chosen !== 'march'), 'it stopped marching when attacked');
  const rout = history.find(e => e.chosen === 'rout')!;
  assert.equal(rout.order, 'moveEngaged');
  assert.equal(rout.scores.find(s => s.id === 'rout')!.mark, 'allowed');
  assert.equal(r.order!.movement, 'move', 'its Move is its standing order');
});

test('routing on its own: a Regiment under a Hold or an Advance with no enemy near carries out its order as before', () => {
  for (const order of ['hold', 'advance'] as const) {
    const { w, r } = skirmish({ order, foes: 0, goal: { x: -40, z: 30 } });
    seconds(w, 3);
    assert.ok(decisionHistory(w, r).every(e => e.chosen === (order === 'hold' ? 'hold' : 'march')), `${order}: ${chosen(w, r)}`);
  }
});

test('a hero that comes within 20 m of a Regiment that is running hurries its rally to 3 s, with the switch on and off', () => {
  for (const routing of [false, true]) {
    const { w, r, mine } = skirmish({ routing, foes: 0, order: 'hold' });
    r.cohesion = 0; run(w, 1);
    assert.equal(isRouting(r), true);
    const broke = w.time - DT;
    const c = anchorOf(mine), hero = spawn(w, 0, 'hero', { x: c.x + 10, z: c.z });
    hero.speed = 0;
    for (let t = 0; t < 20 * 10 && isRouting(r); t++) step(w, DT);
    assert.equal(isRouting(r), false, `routing ${routing}`);
    assert.ok(Math.abs(w.time - broke - w.balance.routing.heroRallySeconds) < 0.11, `routing ${routing}: rallied ${(w.time - broke).toFixed(2)} s after breaking`);
  }
});

test('a Regiment with its hero joined that is broken rallies at once and keeps the hero; a hero never joins a Regiment that is running', () => {
  const { w, r, mine } = skirmish({ foes: 0, order: 'hold' });
  const c = anchorOf(mine), hero = spawn(w, 0, 'hero', { x: c.x, z: c.z - 6 });
  assert.equal(applyAction(w, 0, { type: 'order', ids: [...mine.map(u => u.id), hero.id], regiments: [0], order: 'move', point: { x: -40, z: 30 } }), true);
  assert.equal(r.hero, hero.id, 'the hero joined the Regiment');
  seconds(w, 1);
  r.cohesion = 0; seconds(w, 0.3);
  assert.equal(isRouting(r), false, 'it did not break');
  assert.equal(r.cohesion >= w.balance.routing.ralliedCohesion, true);
  assert.equal(r.hero, hero.id, 'the hero stays joined: a rally is a Hold');
  // A Regiment that does run, with its hero far off: an order to both moves the hero alone.
  const far = skirmish({ foes: 0, order: 'hold' });
  const h2 = spawn(far.w, 0, 'hero', { x: -40 + 80, z: 80 });
  h2.speed = 0;
  far.r.cohesion = 0; run(far.w, 2);
  assert.equal(isRouting(far.r), true);
  assert.equal(applyAction(far.w, 0, { type: 'order', ids: [...far.mine.map(u => u.id), h2.id], regiments: [0], order: 'move', point: { x: -20, z: 0 } }), true);
  assert.equal(far.r.hero, undefined);
  assert.equal(far.r.movement, 'retreat');
});

test('the boss is not counted in the odds (the Considerations leave it out) but a Regiment at 0 Cohesion beside it still breaks, and does not rally beside it', () => {
  const { w, r } = skirmish({ foes: 0, order: 'hold' });
  const boss = spawn(w, 4, 'boss', { x: -40, z: 15 });
  Object.assign(boss, { speed: 0, attackTimer: 1e9 });
  r.cohesion = 0; seconds(w, 0.3);
  assert.equal(isRouting(r), true, 'it broke');
  const entry = decisionHistory(w, r).find(e => e.chosen === 'rout')!;
  assert.equal(entry.considerations.forceRatio, 1, 'the boss is no enemy for the odds');
  assert.equal(entry.considerations.flankRearThreat, 0);
  seconds(w, 8);
  assert.equal(isRouting(r), true, 'the boss within 25 m counts as an enemy near, as the old rally rule has it: no rally beside it');
});
