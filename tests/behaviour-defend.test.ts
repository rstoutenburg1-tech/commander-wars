import assert from 'node:assert/strict';
import test from 'node:test';
import { baseIntruders, baseThreat, decisionHistory, defendAim, enableDecisionLog, evaluateConsiderations, regimentView } from '../src/game/behaviour';
import { commandRegiment, createWorld, distance, spawn, step, type Point, type Regiment, type Unit, type World } from '../src/game/core';
import { BALANCES, validateUtility, type UtilitySwitch } from '../src/game/balance';

// #189 (ADR 0014): behind `utility.switches.defendBase` a Regiment at its base under an Advance or a Follow engages an enemy inside the walls and holds the Gate (stands inside it)
// when the enemy is at the Gate and not inside. A Hold stays held, a Retreat withdraws, a Move stands (rule 2 and amendments 1 and 2). These tests set the switches themselves; the
// existing Gate and gate-tower tests run both ways with `CW_DEFEND_BASE=1 pnpm test:utility`.

const DT = 0.05;
const run = (w: World, steps: number) => { for (let i = 0; i < steps; i++) step(w, DT); };
const seconds = (w: World, s: number) => run(w, Math.round(s / DT));
const near = (actual: number, expected: number, message?: string) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message ?? ''} expected ${expected}, got ${actual}`);

type Combo = Partial<Record<UtilitySwitch, boolean>>;
const ALONE: Combo = { defendBase: true };
const WITH_ENGAGE: Combo = { engageHold: true, defendBase: true };
const ALL: Combo = { engageHold: true, attackedOnMarch: true, shoot: true, routing: true, defendBase: true };
const COMBOS: [string, Combo][] = [['defendBase alone', ALONE], ['with engageHold', WITH_ENGAGE], ['all five on', ALL]];

/** Where team 0's Keep, base square and Gate are on the default Map. */
const KEEP = { x: -240, z: 240 };
const AT_HOME = { x: -205, z: 205 };
const GATE = { x: -153.6, z: 153.6 };

interface Options { switches?: Combo; order?: 'advance' | 'hold' | 'move' | 'follow' | 'retreat'; mine?: number; at?: Point; foes?: Point[]; foeSteady?: boolean }
/**
 * Team 0's footmen in a block at `at` (inside its base), the enemy footmen at `foes` (team 1); no AI player, no hero, no field troops. The enemy troops are made unable to
 * move or strike, with hit points enough to last, so what is tested is what the Regiment does, not how a fight ends.
 */
function base(o: Options = {}) {
  const w = createWorld();
  w.aiEnabled = false;
  for (const p of w.players) { p.production.interval = 0; p.autoTracking = true; }
  w.units = w.units.filter(u => u.kind === 'base' || u.kind === 'gate');
  Object.assign(w.balance.utility.switches, { engageHold: false, attackedOnMarch: false, shoot: false, routing: false, defendBase: false }, o.switches ?? ALONE);
  enableDecisionLog(w);
  const at = o.at ?? AT_HOME;
  const mine = Array.from({ length: o.mine ?? 10 }, (_, i) => spawn(w, 0, 'footman', { x: at.x + ((i % 5) - 2) * 2, z: at.z + Math.floor(i / 5) * 2 - 1 }, 0));
  const foes = (o.foes ?? []).map(p => spawn(w, 1, 'footman', p, 0));
  if (o.foeSteady !== false) for (const e of foes) Object.assign(e, { speed: 0, attackTimer: 1e9, hp: 1e6, maxHp: 1e6 });
  const r = w.regiments.find(x => x.team === 0 && x.index === 0)!;
  const order = o.order ?? 'advance';
  if (order === 'hold') commandRegiment(w, 0, 0, 'hold');
  else if (order === 'follow') commandRegiment(w, 0, 0, 'follow');
  else commandRegiment(w, 0, 0, order, order === 'retreat' ? undefined : at);
  return { w, r, mine, foes };
}
const centre = (units: Unit[]): Point => { const alive = units.filter(u => u.hp > 0); return { x: alive.reduce((s, u) => s + u.x, 0) / alive.length, z: alive.reduce((s, u) => s + u.z, 0) / alive.length }; };
const chosen = (w: World, r: Regiment) => decisionHistory(w, r).map(e => e.chosen);
// Inside the walls but out of the Keep's own reach (22 m), so only the Regiment's troops hurt it.
const INSIDE = { x: -262, z: 218 }, AT_THE_GATE = { x: -150, z: 150 }, FAR_OUT = { x: -60, z: 60 };

test('Balance: defendBase is off by default, stands alone, and its numbers are validated', { skip: BALANCES.default.utility.switches.defendBase && 'run with the switch off' }, () => {
  const u = BALANCES.default.utility;
  assert.equal(u.switches.defendBase, false);
  assert.equal(u.considerations.defendRadius, 40);
  assert.equal(u.considerations.gateRadius, 25);
  assert.equal(u.gateHoldDepth, 12);
  assert.deepEqual(u.behaviours.find(b => b.id === 'defend')!.considerations.map(c => c.consideration), ['baseThreat', 'distanceToBase']);
  for (const order of ['advance', 'follow'] as const) assert.equal(u.stance[order].defend, 'allowed', order);
  for (const order of ['move', 'moveEngaged', 'hold', 'attack', 'retreat'] as const) assert.equal(u.stance[order].defend, undefined, `no defend under ${order}`);
  const on = structuredClone(u); on.switches.defendBase = true;
  assert.doesNotThrow(() => validateUtility(on), 'the group needs no other switch');
  const bad = (change: (x: any) => void) => { const copy = structuredClone(u) as any; change(copy); return () => validateUtility(copy); };
  assert.throws(bad(x => { x.considerations.defendRadius = 0; }), /utility\.considerations\.defendRadius must be greater than 0/);
  assert.throws(bad(x => { delete x.considerations.gateRadius; }), /utility\.considerations\.gateRadius/);
  assert.throws(bad(x => { x.gateHoldDepth = -1; }), /utility\.gateHoldDepth must be a number of at least 0/);
  assert.throws(bad(x => { delete x.gateHoldDepth; }), /utility\.gateHoldDepth/);
});

// ---- Base threat ---------------------------------------------------------------------------------------------------------------------------------------------

test('Base threat: 0 with no enemy near the base, in proportion to the enemy power inside the walls or at the Gate, 1 when it matches the Regiment', () => {
  const { w, r } = base({ order: 'hold' });
  const value = () => baseThreat(w, r, regimentView(w, r));
  assert.equal(value(), 0, 'no enemy at all');
  const far = spawn(w, 1, 'footman', FAR_OUT, 0);
  assert.equal(value(), 0, 'an enemy far out on the lane is no threat to the base');
  far.x = -100; far.z = 100; assert.equal(value(), 0, 'nor 75 m from the Gate');
  // Power is hit points times damage; the Regiment has ten footmen. An enemy squad of 1, 5, 10 and 15 footmen inside the walls:
  const squad = (n: number, at: Point) => Array.from({ length: n }, (_, i) => spawn(w, 1, 'footman', { x: at.x + i * 0.5, z: at.z }, 0));
  far.hp = 0;
  const one = squad(1, INSIDE);
  near(value(), 0.1, 'one of ten');
  one.forEach(u => { u.hp = 0; });
  const five = squad(5, INSIDE);
  near(value(), 0.5, 'five of ten: the middle');
  five.forEach(u => { u.hp = 0; });
  squad(10, INSIDE);
  near(value(), 1, 'as large as the Regiment');
  squad(5, INSIDE);
  assert.equal(value(), 1, 'larger than the Regiment is held at 1');
});

test('Base threat counts the Gate and the Keep radius, not the lane, and not a Regiment with no troops', () => {
  const { w, r, mine } = base({ order: 'hold' });
  const value = () => baseThreat(w, r, regimentView(w, r));
  const e = spawn(w, 1, 'footman', AT_THE_GATE, 0);
  near(value(), 0.1, 'an enemy at the Gate, outside the walls, counts');
  assert.deepEqual(baseIntruders(w, r, regimentView(w, r)).atGate, [e]);
  e.x = GATE.x + 26; e.z = GATE.z - 26; // 36 m from the Gate
  assert.equal(value(), 0, 'beyond gateRadius of the Gate');
  e.x = KEEP.x + 30; e.z = KEEP.z; assert.deepEqual(baseIntruders(w, r, regimentView(w, r)).inside, [e]); near(value(), 0.1, 'within defendRadius of the Keep');
  e.x = KEEP.x + 64; e.z = KEEP.z + 64; near(value(), 0.1, 'inside the base square, far from the Keep: the base square counts');
  e.x = KEEP.x + 70; e.z = KEEP.z; assert.equal(value(), 0, 'just outside the wall, not at the Gate');
  assert.equal(baseIntruders(w, r, regimentView(w, r)).inside.length, 0);
  e.x = KEEP.x + 20; e.z = KEEP.z;
  mine.forEach(u => { u.hp = 0; });
  assert.equal(baseThreat(w, r, regimentView(w, r)), 0, 'no troops');
});

test('Base threat is among the evaluated Considerations and stays in 0 to 1', () => {
  const { w, r } = base({ order: 'hold', foes: [INSIDE, AT_THE_GATE] });
  const all = evaluateConsiderations(w, r, 10);
  assert.ok(all.baseThreat > 0 && all.baseThreat <= 1);
  assert.deepEqual(Object.keys(evaluateConsiderations(w, r, 10, regimentView(w, r), new Set(['baseThreat']))), ['baseThreat']);
});

test('the aim: the nearest intruder inside, else the Gate hold point inside the Gate facing out', () => {
  const { w, r } = base({ order: 'hold', foes: [AT_THE_GATE] });
  const aim = defendAim(w, r, regimentView(w, r));
  assert.equal(aim?.kind, 'gate');
  if (aim?.kind !== 'gate') return;
  const depth = w.balance.utility.gateHoldDepth;
  assert.ok(Math.abs(distance(aim.point, GATE) - depth) < 0.5, `${depth} m inside the Gate: ${JSON.stringify(aim.point)}`);
  assert.ok(distance(aim.point, KEEP) < distance(GATE, KEEP), 'on the base side');
  near(Math.sin(aim.facing), Math.sin(135 * Math.PI / 180)); near(Math.cos(aim.facing), Math.cos(135 * Math.PI / 180));
  const inside = spawn(w, 1, 'footman', INSIDE, 0);
  const second = defendAim(w, r, regimentView(w, r));
  assert.equal(second?.kind, 'intruder', 'an enemy inside the walls comes before one at the Gate');
  assert.equal(second?.kind === 'intruder' && second.enemy, inside);
  const quiet = base({ order: 'hold', foes: [FAR_OUT] });
  assert.equal(defendAim(quiet.w, quiet.r, regimentView(quiet.w, quiet.r)), undefined, 'no aim without a threat');
});

// ---- The Behaviour -------------------------------------------------------------------------------------------------------------------------------------------

for (const [name, switches] of COMBOS) {
  test(`Advance: an enemy inside the walls is engaged (${name}); the same Regiment with the switch off stays in its place`, () => {
    const off = base({ switches: {}, foes: [INSIDE] });
    seconds(off.w, 6);
    assert.ok(distance(centre(off.mine), AT_HOME) < 4, 'with every switch off an enemy 34 m away outside its aggro does not draw the Regiment');
    const { w, r, mine, foes } = base({ switches, foes: [INSIDE] });
    const start = distance(centre(mine), INSIDE);
    seconds(w, 30);
    assert.ok(chosen(w, r).some(c => c === 'defend' || c === 'engage'), `${chosen(w, r)}`);
    assert.ok(distance(centre(mine), INSIDE) < start - 12, `the Regiment closed on the intruder: ${start} to ${distance(centre(mine), INSIDE)}`);
    assert.ok(foes[0].hp < 1e6, 'its troops struck the intruder');
    if (!switches.engageHold) assert.equal(r.behaviour, 'defend');
    else assert.ok(r.behaviour === 'defend' || r.behaviour === 'engage');
    assert.equal(r.order?.movement, 'advance', 'the standing order is untouched');
  });

  test(`Advance: with the enemy at the Gate and not inside, the Regiment holds the Gate, inside it, facing out (${name})`, () => {
    const { w, r, mine } = base({ switches, foes: [AT_THE_GATE] });
    seconds(w, 40);
    assert.ok(chosen(w, r).includes('defend'), `${chosen(w, r)}`);
    assert.equal(r.behaviour, 'defend');
    const c = centre(mine);
    assert.ok(distance(c, GATE) < 20, `near the Gate: ${JSON.stringify(c)}`);
    assert.ok(distance(c, KEEP) < distance(GATE, KEEP), 'on the base side of the Gate');
    assert.ok(Math.abs(Math.sin(r.facing) - Math.sin(135 * Math.PI / 180)) < 0.2 && Math.cos(r.facing) < -0.5, `facing out along the lane: ${r.facing}`);
    for (const u of mine) assert.ok(distance(u, KEEP) < distance(GATE, KEEP) + 4, `a troop did not go out through the Gate: ${JSON.stringify(u)}`);
  });

  test(`Advance: no enemy near the base means no defend and the order is carried out (${name})`, () => {
    const { w, r, mine } = base({ switches, foes: [FAR_OUT] });
    seconds(w, 4);
    assert.ok(!chosen(w, r).includes('defend'));
    assert.ok(distance(centre(mine), AT_HOME) < 4);
  });

  test(`Follow: it defends too (${name})`, () => {
    const { w, r, mine } = base({ switches, order: 'follow', foes: [INSIDE] });
    const start = distance(centre(mine), INSIDE);
    seconds(w, 14);
    assert.ok(chosen(w, r).includes('defend'), `${chosen(w, r)}`);
    assert.ok(distance(centre(mine), INSIDE) < start - 12, 'closed on the intruder');
    assert.equal(r.order?.movement, 'follow');
  });

  test(`Hold: it stays in place at home with an enemy inside, and never defends (${name})`, () => {
    const { w, r, mine } = base({ switches, order: 'hold', foes: [INSIDE, AT_THE_GATE] });
    const before = centre(mine);
    seconds(w, 8);
    assert.ok(!chosen(w, r).includes('defend'), `${chosen(w, r)}`);
    assert.ok(distance(centre(mine), before) < 1, 'it did not leave its place');
    assert.equal(r.movement, 'hold');
  });

  test(`Retreat: it withdraws, and does not defend, with an enemy inside the walls (${name})`, () => {
    const { w, r, mine } = base({ switches, order: 'retreat', at: { x: -262, z: 262 }, foes: [{ x: -270, z: 250 }] });
    const rally = w.map.territories[0].rally;
    const start = distance(centre(mine), rally);
    seconds(w, 6);
    assert.ok(!chosen(w, r).includes('defend'), `${chosen(w, r)}`);
    assert.ok(distance(centre(mine), rally) < start - 8, 'it withdrew toward the muster point');
    assert.equal(r.movement, 'retreat');
  });
}

test('a Regiment far out on the lane does not defend, only one at home does (distance to base)', () => {
  const lane = base({ switches: ALONE, at: { x: -100, z: 100 }, foes: [AT_THE_GATE] });
  seconds(lane.w, 3);
  assert.ok(!chosen(lane.w, lane.r).includes('defend'), `${chosen(lane.w, lane.r)}`);
});

test('defend is let go when the enemy leaves: the Regiment takes up its standing order again', () => {
  const { w, r, mine, foes } = base({ switches: ALONE, foes: [AT_THE_GATE] });
  seconds(w, 40);
  assert.equal(r.behaviour, 'defend');
  foes[0].hp = 0;
  seconds(w, 3);
  assert.equal(r.behaviour, 'march');
  near(r.goal.x, AT_HOME.x); near(r.goal.z, AT_HOME.z);
  seconds(w, 40);
  assert.ok(distance(centre(mine), AT_HOME) < 6, 'back at its place');
});

// ---- A finished Move (amendment 2) ---------------------------------------------------------------------------------------------------------------------------

for (const [name, switches] of [['all five on', ALL], ['with engageHold and attackedOnMarch', { engageHold: true, attackedOnMarch: true, defendBase: true }]] as [string, Combo][]) {
  test(`a finished Move at home stays put with an enemy inside the walls, and fights back only when attacked (${name})`, () => {
    const { w, r, mine, foes } = base({ switches, order: 'move', foes: [INSIDE] });
    const before = centre(mine);
    seconds(w, 8);
    assert.ok(!chosen(w, r).includes('defend'), 'defend is not in the Move row');
    assert.ok(!chosen(w, r).includes('engage'), 'nor engage: it starts no fight');
    assert.ok(distance(centre(mine), before) < 3, 'it stood where it arrived');
    assert.equal(foes[0].hp, 1e6, 'its troops struck nothing');
    // Attacked: its troops are struck (the rules' Engaged state), and it fights back where it stands (the `moveEngaged` row), still not by defend.
    const striker = foes[0];
    Object.assign(striker, { x: mine[0].x + 1, z: mine[0].z + 1, attackTimer: 0, hp: 1e6, speed: 0 });
    striker.damage = 5; striker.range = 2; striker.order = 'advance'; striker.target = mine[0].id;
    seconds(w, 4);
    assert.ok(!chosen(w, r).includes('defend'));
    assert.ok(striker.hp < 1e6, 'it fought back once attacked');
  });
}

// ---- Existing behaviour is untouched when the group is off ----------------------------------------------------------------------------------------------------

test('with every switch off nothing is scored and no Regiment keeps decision state', { skip: Object.values(BALANCES.default.utility.switches).some(Boolean) && 'a switch is on for this run' }, () => {
  const { w, r } = base({ switches: {}, foes: [AT_THE_GATE, INSIDE] });
  seconds(w, 3);
  assert.deepEqual(chosen(w, r), []);
  assert.equal(r.order, undefined);
  assert.equal(r.behaviour, undefined);
});
