import assert from 'node:assert/strict';
import test from 'node:test';
import { beatenEnemyNear, decisionHistory, enableDecisionLog, evaluateConsiderations, pursuitAim, pursuitSpent, regimentView } from '../src/game/behaviour';
import { commandRegiment, createWorld, distance, spawn, step, type Point, type Regiment, type Unit, type World } from '../src/game/core';
import { BALANCES, validateUtility, type UtilitySwitch } from '../src/game/balance';

// #190 (ADR 0014): behind `utility.switches.pursue` a Regiment under an Advance whose enemy routs pursues it no further than `utility.pursueLimit` from where it began, then returns to its
// order. A Hold stays held, a Follow stays with its hero, a Move pursues nothing and a Retreat withdraws. The suite runs both ways with `CW_PURSUE=1 pnpm test:utility`.

const DT = 0.05;
const run = (w: World, steps: number) => { for (let i = 0; i < steps; i++) step(w, DT); };
const seconds = (w: World, s: number) => run(w, Math.round(s / DT));
const near = (actual: number, expected: number, message?: string) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message ?? ''} expected ${expected}, got ${actual}`);

type Combo = Partial<Record<UtilitySwitch, boolean>>;
const ALONE: Combo = { pursue: true };
const WITH_ENGAGE: Combo = { engageHold: true, pursue: true };
const ALL: Combo = { engageHold: true, attackedOnMarch: true, shoot: true, routing: true, defendBase: true, pursue: true };
const COMBOS: [string, Combo][] = [['pursue alone', ALONE], ['with engageHold', WITH_ENGAGE], ['all six built on', ALL]];

const START = { x: -40, z: 0 };
/** Where the Advance order points: behind the Regiment, so that anything it does toward the enemy is not the order. */
const BACK = { x: -40, z: -70 };

interface Options { switches?: Combo; order?: 'advance' | 'hold' | 'move' | 'follow' | 'retreat'; mine?: number; foes?: Point[]; beaten?: boolean; frozen?: boolean; doctrine?: 'aggressive' | 'defensive' | 'charge' }
/**
 * Team 0's footmen in a block at START under an order, team 1's footmen at `foes` (one more Regiment). With `beaten` (the default) the enemy Regiment is Routing; with `frozen` (the
 * default) its troops cannot move or strike and last, and it is held from rallying, so what is tested is what the pursuing Regiment does. No AI player, no hero.
 */
function field(o: Options = {}) {
  const w = createWorld();
  w.aiEnabled = false;
  for (const p of w.players) { p.production.interval = 0; p.autoTracking = true; }
  w.units = w.units.filter(u => u.kind === 'base' || u.kind === 'gate');
  Object.assign(w.balance.utility.switches, { engageHold: false, attackedOnMarch: false, shoot: false, routing: false, defendBase: false, pursue: false }, o.switches ?? ALONE);
  Object.assign(w.balance.routing, { maxSeconds: 1e9, rallySeconds: 1e9, heroRallySeconds: 1e9 });
  enableDecisionLog(w);
  const mine = Array.from({ length: o.mine ?? 10 }, (_, i) => spawn(w, 0, 'footman', { x: START.x + (i % 5) * 2, z: START.z + Math.floor(i / 5) * 2 }, 0));
  const foes = (o.foes ?? [{ x: -38, z: 44 }]).map(p => spawn(w, 1, 'footman', p, 0));
  const r = w.regiments.find(x => x.team === 0 && x.index === 0)!, er = w.regiments.find(x => x.team === 1 && x.index === 0)!;
  if (o.doctrine) r.engagement = o.doctrine;
  if (o.frozen !== false) for (const e of foes) Object.assign(e, { speed: 0, attackTimer: 1e9, hp: 1e6, maxHp: 1e6, damage: 0.005 });
  if (o.beaten !== false) { er.routing = true; er.cohesion = 0; }
  const order = o.order ?? 'advance';
  if (order === 'hold') commandRegiment(w, 0, 0, 'hold');
  else if (order === 'follow') commandRegiment(w, 0, 0, 'follow');
  else commandRegiment(w, 0, 0, order, order === 'retreat' ? undefined : BACK);
  return { w, r, er, mine, foes };
}
const centre = (units: Unit[]): Point => { const alive = units.filter(u => u.hp > 0); return { x: alive.reduce((s, u) => s + u.x, 0) / alive.length, z: alive.reduce((s, u) => s + u.z, 0) / alive.length }; };
const chosen = (w: World, r: Regiment) => decisionHistory(w, r).map(e => e.chosen);

test('Balance: pursue is off by default, stands alone, its numbers are validated and only an Advance allows it', { skip: BALANCES.default.utility.switches.pursue && 'run with the switch off' }, () => {
  const u = BALANCES.default.utility;
  assert.equal(u.switches.pursue, false);
  assert.equal(u.pursueLimit, 25);
  assert.equal(u.considerations.pursueRadius, 50);
  assert.deepEqual(u.behaviours.find(b => b.id === 'pursue')!.considerations.map(c => c.consideration), ['beatenEnemyNear', 'forceRatio', 'pursuitSpent']);
  assert.equal(u.stance.advance.pursue, 'allowed');
  for (const order of ['move', 'moveEngaged', 'hold', 'attack', 'follow', 'retreat'] as const) assert.equal(u.stance[order].pursue, undefined, `no pursue under ${order}`);
  assert.equal(u.doctrineFit.defensive.pursue, 0);
  const on = structuredClone(u); on.switches.pursue = true;
  assert.doesNotThrow(() => validateUtility(on), 'the group needs no other switch');
  const bad = (change: (x: any) => void) => { const copy = structuredClone(u) as any; change(copy); return () => validateUtility(copy); };
  assert.throws(bad(x => { x.pursueLimit = 0; }), /utility\.pursueLimit must be greater than 0/);
  assert.throws(bad(x => { delete x.pursueLimit; }), /utility\.pursueLimit/);
  assert.throws(bad(x => { x.considerations.pursueRadius = 0; }), /utility\.considerations\.pursueRadius must be greater than 0/);
  assert.throws(bad(x => { delete x.considerations.pursueRadius; }), /utility\.considerations\.pursueRadius/);
});

// ---- Beaten enemy near and Pursuit spent ---------------------------------------------------------------------------------------------------------------------

test('Beaten enemy near: 0 with no enemy near and for a healthy one, in proportion to the beaten power, 1 when all of it is beaten, and the far away do not count', () => {
  const { w, r, er } = field({ beaten: false, foes: [] });
  const value = () => beatenEnemyNear(w, r, regimentView(w, r));
  assert.equal(value(), 0, 'no enemy at all');
  const foe = (z: number) => spawn(w, 1, 'footman', { x: -38, z }, 0);
  const a = foe(30);
  assert.equal(value(), 0, 'a healthy enemy near');
  const b = foe(32);
  er.routing = true;
  assert.equal(value(), 1, 'every enemy near is in a Routing Regiment');
  // One of the two is of another, healthy Regiment: half of the power is beaten.
  b.regiment = 1;
  near(value(), 0.5, 'the middle');
  b.regiment = 0;
  const far = foe(w.balance.utility.considerations.pursueRadius + 10);
  far.regiment = 1;
  assert.equal(value(), 1, 'a healthy enemy beyond pursueRadius is not near');
  far.z = 30; assert.ok(value() < 1, 'a healthy enemy within it is');
  far.hp = 0; a.hp = 0; b.hp = 0;
  assert.equal(value(), 0, 'all dead');
});

test('Pursuit spent: 0 before a pursuit, in proportion to the way gone, 1 at pursueLimit or once called off', () => {
  const { w, r } = field({ foes: [] });
  const limit = w.balance.utility.pursueLimit, view = () => regimentView(w, r);
  assert.equal(pursuitSpent(w, r, view()), 0, 'not begun');
  r.pursuit = { from: { ...START, x: START.x + 4 }, spent: false }; // the block's centre is at (-36, 1)
  const c = view().centre!;
  r.pursuit.from = { x: c.x, z: c.z };
  assert.equal(pursuitSpent(w, r, view()), 0, 'begun, not moved');
  r.pursuit.from = { x: c.x, z: c.z - limit / 2 }; near(pursuitSpent(w, r, view()), 0.5, 'half the limit');
  r.pursuit.from = { x: c.x, z: c.z - limit }; assert.equal(pursuitSpent(w, r, view()), 1, 'at the limit');
  r.pursuit.from = { x: c.x, z: c.z - 2 * limit }; assert.equal(pursuitSpent(w, r, view()), 1, 'past it');
  r.pursuit.from = { x: c.x, z: c.z }; r.pursuit.spent = true; assert.equal(pursuitSpent(w, r, view()), 1, 'called off');
});

test('the pursuit aim: at the nearest beaten troop, held within pursueLimit of where the pursuit began; none for a healthy enemy', () => {
  const { w, r, foes } = field({ foes: [{ x: -38, z: 40 }, { x: -38, z: 20 }] });
  foes[1].regiment = 1; // healthy
  const aim = pursuitAim(w, r, regimentView(w, r))!;
  assert.equal(aim.enemy, foes[0], 'the beaten one, not the nearer healthy one');
  const c = regimentView(w, r).centre!;
  assert.ok(distance(aim.goal, c) <= w.balance.utility.pursueLimit + 0.5, `held to the limit: ${distance(aim.goal, c)}`);
  assert.ok(distance(aim.goal, c) > w.balance.utility.pursueLimit - 5, 'and as far as the limit');
  foes[0].z = 20; foes[0].x = -36;
  const close = pursuitAim(w, r, regimentView(w, r))!;
  assert.ok(Math.abs(close.goal.z - 20) < 1.5, 'an enemy within the limit is gone to');
  foes[0].regiment = 1;
  assert.equal(pursuitAim(w, r, regimentView(w, r)), undefined, 'no beaten enemy');
});

test('Beaten enemy near and Pursuit spent are among the evaluated Considerations and stay in 0 to 1', () => {
  const { w, r } = field();
  const all = evaluateConsiderations(w, r, 10);
  assert.equal(all.beatenEnemyNear, 1);
  assert.equal(all.pursuitSpent, 0);
  assert.deepEqual(Object.keys(evaluateConsiderations(w, r, 10, regimentView(w, r), new Set(['beatenEnemyNear', 'pursuitSpent']))), ['beatenEnemyNear', 'pursuitSpent']);
});

// ---- The Behaviour -------------------------------------------------------------------------------------------------------------------------------------------

for (const [name, switches] of COMBOS) {
  test(`Advance: a Regiment whose enemy routs pursues no further than pursueLimit, then returns to its order (${name})`, () => {
    const { w, r, mine, foes } = field({ switches });
    const limit = w.balance.utility.pursueLimit;
    const begun = centre(mine);
    let furthest = 0;
    for (let i = 0; i < 40 / DT; i++) { step(w, DT); furthest = Math.max(furthest, distance(centre(mine), begun)); if (i === 12 / DT) assert.ok(chosen(w, r).includes('pursue'), `${chosen(w, r)}`); }
    const log = chosen(w, r), first = log.indexOf('pursue');
    assert.ok(first >= 0, `it pursued: ${log}`);
    assert.ok(furthest > limit * 0.7, `it went a good way after the enemy: ${furthest}`);
    assert.ok(furthest <= limit + 4, `and no further than the limit (${limit} m): ${furthest}`);
    assert.ok(!log.slice(log.findIndex((c, i) => i > first && c !== 'pursue' && c !== null)).includes('pursue'), `it does not begin again: ${log}`);
    assert.notEqual(r.behaviour, 'pursue', 'it has given up');
    assert.equal(r.order?.movement, 'advance', 'the standing order is untouched');
    assert.ok(foes[0].hp === 1e6, 'the enemy was out of its troops reach at the limit');
    assert.equal(r.behaviour, 'march', 'back on its order');
    assert.equal(r.movement, 'advance'); near(r.goal.x, BACK.x); near(r.goal.z, BACK.z);
    assert.ok(!r.pursuit || r.pursuit.spent === true, 'it does not begin again while the beaten enemy is still near (forgotten once out of reach)');
    // The beaten enemy (which cannot be killed here) is let go of by the troops that are in its reach once it is dead; the Regiment then marches the way it was told.
    for (const e of foes) e.hp = 0;
    seconds(w, 60);
    assert.ok(distance(centre(mine), BACK) < 12 && distance(centre(mine), begun) > 50, `marching the way it was told: ${JSON.stringify(centre(mine))}`);
    assert.equal(r.pursuit, undefined, 'no beaten enemy near: the pursuit is forgotten');
  });

  test(`Advance: a healthy enemy is not pursued, and neither is a mixed one (${name})`, () => {
    const healthy = field({ switches, beaten: false });
    seconds(healthy.w, 12);
    assert.ok(!chosen(healthy.w, healthy.r).includes('pursue'), `${chosen(healthy.w, healthy.r)}`);
    const mixed = field({ switches, foes: [{ x: -38, z: 40 }, { x: -36, z: 40 }] });
    mixed.foes[1].regiment = 1;
    seconds(mixed.w, 12);
    assert.ok(!chosen(mixed.w, mixed.r).includes('pursue'), 'half the enemy power near is not beaten');
  });

  test(`Hold: it stays in its place with a beaten enemy near, and never pursues (${name})`, () => {
    const { w, r, mine } = field({ switches, order: 'hold' });
    const before = centre(mine);
    seconds(w, 10);
    assert.ok(!chosen(w, r).includes('pursue'), `${chosen(w, r)}`);
    assert.ok(distance(centre(mine), before) < 1, 'it did not leave its place');
    assert.equal(r.movement, 'hold');
  });

  test(`Move: a Regiment under a Move pursues nothing (${name})`, () => {
    const { w, r, mine } = field({ switches, order: 'move' });
    seconds(w, 10);
    assert.ok(!chosen(w, r).includes('pursue'), `${chosen(w, r)}`);
    assert.ok(centre(mine).z < START.z, 'it marched to its goal behind it');
    assert.equal(r.pursuit, undefined);
  });

  test(`Retreat: it withdraws and does not pursue (${name})`, () => {
    const { w, r } = field({ switches, order: 'retreat' });
    seconds(w, 6);
    assert.ok(!chosen(w, r).includes('pursue'), `${chosen(w, r)}`);
    assert.equal(r.movement, 'retreat');
  });
}

test('Follow and the defensive doctrine do not pursue', () => {
  const follow = field({ order: 'follow' });
  seconds(follow.w, 10);
  assert.ok(!chosen(follow.w, follow.r).includes('pursue'), `follow: ${chosen(follow.w, follow.r)}`);
  const defensive = field({ doctrine: 'defensive' });
  seconds(defensive.w, 10);
  assert.ok(!chosen(defensive.w, defensive.r).includes('pursue'), `defensive: ${chosen(defensive.w, defensive.r)}`);
  assert.ok(!defensive.r.pursuit);
});

test('a new order calls a pursuit off at once', () => {
  const { w, r, mine } = field();
  seconds(w, 4);
  assert.equal(r.behaviour, 'pursue');
  assert.ok(r.pursuit);
  commandRegiment(w, 0, 0, 'advance', { x: -40, z: -30 });
  assert.equal(r.pursuit, undefined);
  seconds(w, 1);
  assert.ok(centre(mine).z < 20, 'it carries out the new order');
});

test('a pursued enemy that really runs: the Regiment follows it as far as the limit and no further', () => {
  // The enemy Regiment is broken by the old rules (Cohesion 0) and runs for its Keep at full speed; ours chases it, then lets go.
  const { w, r, er, mine, foes } = field({ foes: [{ x: -38, z: 25 }, { x: -36, z: 25 }, { x: -34, z: 25 }], beaten: false, frozen: false });
  Object.assign(w.balance.routing, { maxSeconds: 60, rallySeconds: 6 });
  er.cohesion = 0;
  const begun = centre(mine);
  let furthest = 0;
  let broke = false;
  for (let i = 0; i < 30 / DT; i++) { step(w, DT); broke ||= er.routing === true; furthest = Math.max(furthest, distance(centre(mine), begun)); }
  assert.ok(broke, 'the enemy broke');
  assert.ok(chosen(w, r).includes('pursue'), `${chosen(w, r)}`);
  assert.ok(furthest <= w.balance.utility.pursueLimit + 4, `no further than the limit: ${furthest}`);
  assert.ok(foes.every(e => distance(e, begun) > 20), 'the enemy ran');
});

// ---- Existing behaviour is untouched when the group is off ----------------------------------------------------------------------------------------------------

test('with every switch off nothing is scored and no Regiment keeps decision or pursuit state', { skip: Object.values(BALANCES.default.utility.switches).some(Boolean) && 'a switch is on for this run' }, () => {
  const { w, r } = field({ switches: {} });
  seconds(w, 10);
  assert.deepEqual(chosen(w, r), []);
  assert.equal(r.order, undefined);
  assert.equal(r.behaviour, undefined);
  assert.equal(r.pursuit, undefined);
});
