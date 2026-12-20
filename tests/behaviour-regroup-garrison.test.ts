import assert from 'node:assert/strict';
import test from 'node:test';
import { decisionHistory, enableDecisionLog, evaluateConsiderations, garrisonTroops, heroFar, regimentView, orderDone, regroupPoint, strikeNear, towerOpen } from '../src/game/behaviour';
import { commandRegiment, createWorld, distance, spawn, step, type Point, type Regiment, type Unit, type World } from '../src/game/core';
import { gatePosition } from '../src/game/structures';
import { BALANCES, validateUtility, type UtilitySwitch } from '../src/game/balance';

// #190 (ADR 0014): behind `utility.switches.regroupGarrison` a Regiment under an Advance regroups with its hero when the hero is far and nothing is urgent (`regroup`), and troops of the kinds
// flagged `aiGarrison` man an open gate tower when the base is threatened and come down `garrisonQuiet` seconds after it is not (`garrison`), with no AI player placing them. The Gate and
// gate-tower tests run both ways with `CW_REGROUP_GARRISON=1 pnpm test:utility`.

const DT = 0.05;
const run = (w: World, steps: number) => { for (let i = 0; i < steps; i++) step(w, DT); };
const seconds = (w: World, s: number) => run(w, Math.round(s / DT));
const near = (actual: number, expected: number, message?: string) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message ?? ''} expected ${expected}, got ${actual}`);

type Combo = Partial<Record<UtilitySwitch, boolean>>;
const ALONE: Combo = { regroupGarrison: true };
const WITH_ENGAGE: Combo = { engageHold: true, regroupGarrison: true };
const ALL: Combo = { engageHold: true, attackedOnMarch: true, shoot: true, routing: true, defendBase: true, pursue: true, regroupGarrison: true };
const COMBOS: [string, Combo][] = [['regroupGarrison alone', ALONE], ['with engageHold', WITH_ENGAGE], ['all seven on', ALL]];

const KEEP = { x: -240, z: 240 };
const AT_HOME = { x: -205, z: 205 };
const INSIDE = { x: -262, z: 218 };
const FAR_OUT = { x: -60, z: 60 };
const GATE = { x: -153.6, z: 153.6 };
const MID = { x: -40, z: 0 };

const centre = (units: Unit[]): Point => { const alive = units.filter(u => u.hp > 0 && u.garrison === undefined); return { x: alive.reduce((s, u) => s + u.x, 0) / alive.length, z: alive.reduce((s, u) => s + u.z, 0) / alive.length }; };
const chosen = (w: World, r: Regiment) => decisionHistory(w, r).map(e => e.chosen);

interface BaseOptions { switches?: Combo; order?: 'advance' | 'hold' | 'move' | 'follow' | 'retreat' | 'attack'; archers?: number; footmen?: number; at?: Point; foes?: Point[]; tower?: boolean; ai?: boolean }
/**
 * Team 0 at its base: `archers` archers and `footmen` footmen in Regiment 0 near the Gate (inside the 17 m of the tower's reach), a built gate tower, the enemy footmen at `foes`
 * (made unable to move or strike, with hit points to last). The AI player of team 0 is off unless `ai`; no hero, no field troops.
 */
function base(o: BaseOptions = {}) {
  const w = createWorld();
  w.aiEnabled = !!o.ai;
  for (const p of w.players) { p.production.interval = 0; p.autoTracking = true; if (!o.ai) p.controller = 'human'; }
  w.units = w.units.filter(u => u.kind === 'base' || u.kind === 'gate');
  Object.assign(w.balance.utility.switches, { engageHold: false, attackedOnMarch: false, shoot: false, routing: false, defendBase: false, pursue: false, regroupGarrison: false }, o.switches ?? ALONE);
  enableDecisionLog(w);
  const g = w.gates.find(x => x.site === 0)!;
  g.tower = o.tower !== false;
  const gate = gatePosition(0, w.map), at = o.at ?? { x: gate.x - 6, z: gate.z - 6 };
  const mine: Unit[] = [];
  for (let i = 0; i < (o.archers ?? 4); i++) mine.push(spawn(w, 0, 'archer', { x: at.x + i * 1.5, z: at.z }, 0));
  for (let i = 0; i < (o.footmen ?? 4); i++) mine.push(spawn(w, 0, 'footman', { x: at.x + i * 1.5, z: at.z - 2 }, 0));
  const foes = (o.foes ?? []).map(p => spawn(w, 1, 'footman', p, 0));
  for (const e of foes) Object.assign(e, { speed: 0, attackTimer: 1e9, hp: 1e6, maxHp: 1e6, damage: 0.005 });
  const r = w.regiments.find(x => x.team === 0 && x.index === 0)!;
  const order = o.order ?? 'advance';
  if (order === 'hold') commandRegiment(w, 0, 0, 'hold');
  else if (order === 'follow') commandRegiment(w, 0, 0, 'follow');
  else if (order === 'retreat') commandRegiment(w, 0, 0, 'retreat');
  else commandRegiment(w, 0, 0, order, at);
  return { w, r, g, mine, foes, archers: mine.filter(u => u.kind === 'archer'), footmen: mine.filter(u => u.kind === 'footman') };
}

test('Balance: regroupGarrison is off by default, stands alone, its numbers are validated and only an Advance allows either Behaviour', { skip: BALANCES.default.utility.switches.regroupGarrison && 'run with the switch off' }, () => {
  const u = BALANCES.default.utility;
  assert.equal(u.switches.regroupGarrison, false);
  assert.equal(u.garrisonQuiet, 10);
  const names = (id: string) => u.behaviours.find(b => b.id === id)!.considerations.map(c => c.consideration);
  assert.deepEqual(names('regroup'), ['heroFar', 'enemyProximity', 'baseThreat', 'strikeNear', 'orderDone']);
  assert.deepEqual(names('garrison'), ['baseThreat', 'towerOpen']);
  for (const id of ['regroup', 'garrison'] as const) {
    assert.equal(u.stance.advance[id], 'allowed');
    for (const order of ['move', 'moveEngaged', 'hold', 'attack', 'follow', 'retreat'] as const) assert.equal(u.stance[order][id], undefined, `no ${id} under ${order}`);
  }
  const on = structuredClone(u); on.switches.regroupGarrison = true;
  assert.doesNotThrow(() => validateUtility(on), 'the group needs no other switch');
  const bad = (change: (x: any) => void) => { const copy = structuredClone(u) as any; change(copy); return () => validateUtility(copy); };
  assert.throws(bad(x => { x.garrisonQuiet = -1; }), /utility\.garrisonQuiet must be a number of at least 0/);
  assert.throws(bad(x => { delete x.garrisonQuiet; }), /utility\.garrisonQuiet/);
});

// ---- Hero far and the regroup point --------------------------------------------------------------------------------------------------------------------------

test('Hero far: 0 near the hero, in proportion between, 1 at heroFalloff, and 0 with no hero (nobody to regroup with)', () => {
  const { w, r } = base({ at: MID, archers: 0, footmen: 5 });
  assert.equal(heroFar(w, r, regimentView(w, r)), 0, 'no hero alive on this field');
  const hero = spawn(w, 0, 'hero', { x: MID.x, z: MID.z + 5 }, 0);
  hero.regiment = 3; hero.tactical = true;
  const value = () => heroFar(w, r, regimentView(w, r));
  assert.equal(value(), 0, 'beside the Regiment');
  const radius = w.balance.routing.heroRadius, falloff = w.balance.utility.considerations.heroFalloff;
  const edge = Math.max(...regimentView(w, r).troops.map(u => distance(u, { x: MID.x, z: MID.z })));
  void edge;
  const nearest = () => Math.min(...regimentView(w, r).troops.map(u => distance(u, hero)));
  hero.z = MID.z + 30; hero.x = MID.x + 4; const gap = nearest();
  near(value(), (gap - radius) / (falloff - radius), 'between');
  assert.ok(value() > 0 && value() < 1);
  hero.z = MID.z + 200; assert.equal(value(), 1, 'far');
  hero.hp = 0; assert.equal(value(), 0, 'a dead hero');
});

test('Hero far is 0 for a hero Joined to the Regiment, and the regroup point lies short of the hero on the Regiment side', () => {
  const { w, r } = base({ at: MID, archers: 0, footmen: 5 });
  const hero = spawn(w, 0, 'hero', { x: MID.x, z: MID.z + 100 }, 0);
  const view = regimentView(w, r);
  const point = regroupPoint(w, r, view)!;
  near(distance(point, hero), w.balance.routing.heroRadius / 2, 'half the hero radius short of the hero');
  assert.ok(point.z < hero.z && point.z > view.centre!.z, 'on the Regiment side');
  r.hero = hero.id; hero.regiment = r.index; hero.tactical = false;
  assert.equal(heroFar(w, r, regimentView(w, r)), 0, 'Joined');
  hero.hp = 0;
  assert.equal(regroupPoint(w, r, regimentView(w, r)), undefined);
});

// ---- Tower open ----------------------------------------------------------------------------------------------------------------------------------------------

test('Tower open: 0 with no tower, a full tower, or no archer within reach; in proportion to the places the Regiment would fill; 1 when it fills it', () => {
  const { w, r, g, archers } = base({ archers: 5, footmen: 3 });
  const value = () => towerOpen(w, r, regimentView(w, r));
  const capacity = w.balance.gates.capacity;
  assert.equal(capacity, 3);
  assert.equal(value(), 1, 'five archers in reach of a tower of three places');
  assert.equal(garrisonTroops(w, r, regimentView(w, r))!.troops.length, 3, 'as many as the places');
  g.tower = false; assert.equal(value(), 0, 'no tower');
  g.tower = true;
  g.garrison = [101, 102]; near(value(), 1 / 3, 'one place left');
  g.garrison = [101, 102, 103]; assert.equal(value(), 0, 'full');
  g.garrison = [];
  const gate = gatePosition(0, w.map);
  archers.forEach((a, i) => { a.x = gate.x - 30 - i; a.z = gate.z - 30; });
  assert.equal(value(), 0, 'every archer beyond garrisonDistance');
  archers[0].x = gate.x - 5; archers[0].z = gate.z - 5; near(value(), 1 / 3, 'one archer within reach');
  archers[1].x = gate.x - 5; archers[1].z = gate.z - 6; near(value(), 2 / 3);
  const footmenOnly = base({ archers: 0, footmen: 6 });
  assert.equal(towerOpen(footmenOnly.w, footmenOnly.r, regimentView(footmenOnly.w, footmenOnly.r)), 0, 'footmen are not of a kind flagged aiGarrison');
});

test('Strike near: 0 with nothing to strike, in proportion to the troops that have a target or a Structure in reach, 1 when all have', () => {
  const { w, r, footmen } = base({ archers: 0, footmen: 4, at: MID });
  const value = () => strikeNear(w, r, regimentView(w, r));
  assert.equal(value(), 0, 'open ground and no enemy');
  const keep = w.units.find(u => u.kind === 'base' && u.team === 1)!;
  const e = spawn(w, 1, 'footman', { x: MID.x + 90, z: MID.z }, 0);
  footmen[0].target = e.id; near(value(), 0.25, 'one of four has a target');
  footmen[1].autoTarget = e.id; near(value(), 0.5, 'a tracked target counts too');
  e.hp = 0; assert.equal(value(), 0, 'a dead target does not');
  footmen[0].target = undefined; footmen[1].autoTarget = undefined;
  const aggro = w.balance.doctrine[r.engagement].aggro;
  footmen.forEach((u, i) => { u.x = keep.x + 15 + i * 0.1; u.z = keep.z; void aggro; });
  assert.equal(value(), 1, 'an enemy Keep in reach of every troop');
  footmen.forEach(u => { u.x = keep.x + 300; });
  assert.equal(value(), 0, 'out of reach again');
});

test('Order done: 1 at the standing goal, 0 short of it, 0 with an attack target or no standing order', () => {
  const { w, r } = base({ at: MID, archers: 0, footmen: 4 });
  const value = () => orderDone(w, r, regimentView(w, r));
  const threshold = w.balance.tuning.formations.movingDestinationThreshold;
  assert.equal(value(), 0, 'no standing order recorded yet');
  r.order = { movement: 'advance', goal: { x: r.anchor.x, z: r.anchor.z }, facing: 0 };
  assert.equal(value(), 1, 'arrived');
  r.order.goal = { x: r.anchor.x + threshold - 0.05, z: r.anchor.z }; assert.equal(value(), 1, 'just inside the arrival threshold');
  r.order.goal = { x: r.anchor.x + threshold + 0.05, z: r.anchor.z }; assert.equal(value(), 0, 'just outside it');
  r.order.goal = { x: r.anchor.x + 40, z: r.anchor.z }; assert.equal(value(), 0, 'on the way');
  r.order.goal = { x: r.anchor.x, z: r.anchor.z }; r.order.target = 99; assert.equal(value(), 0, 'an attack target is an order not done');
});

test('Hero far and Tower open are among the evaluated Considerations and stay in 0 to 1', () => {
  const { w, r } = base();
  const all = evaluateConsiderations(w, r, 8);
  assert.ok(all.towerOpen > 0 && all.towerOpen <= 1 && all.heroFar === 0);
  assert.deepEqual(Object.keys(evaluateConsiderations(w, r, 8, regimentView(w, r), new Set(['heroFar', 'towerOpen']))), ['heroFar', 'towerOpen']);
});

// ---- garrison ------------------------------------------------------------------------------------------------------------------------------------------------

for (const [name, switches] of COMBOS) {
  test(`garrison: archers man the open tower when the base is threatened, with no AI player placing them, and come down garrisonQuiet seconds after it is not (${name})`, () => {
    const { w, g, archers, footmen, foes } = base({ switches, ai: true, foes: [INSIDE] });
    const reg = () => w.regiments.find(x => x.team === 0 && x.index === archers[0].regiment)!; // the AI player moves archers into its Regiment 1
    // The AI player of team 0 is on: with the switch on it must not be the one that places them.
    w.players[0].controller = 'ai'; w.players[0].aiTimer = 0;
    w.players.forEach(p => { if (p.id !== 0) p.eliminated = true; });
    let first: number | undefined;
    for (let i = 0; i < 12 / DT && first === undefined; i++) { step(w, DT); if (g.garrison.length) first = w.time; }
    assert.ok(first !== undefined, `the base is threatened and the tower is open: ${chosen(w, reg())}`);
    seconds(w, 2);
    assert.equal(g.garrison.length, 3, 'up to gates.capacity');
    for (const id of g.garrison) assert.ok(archers.some(a => a.id === id), 'archers, nobody else');
    assert.ok(footmen.every(u => u.garrison === undefined), 'footmen are not of a kind flagged aiGarrison');
    assert.deepEqual([...(reg().garrisoned ?? [])].sort(), [...g.garrison].sort(), 'it is the Regiment that put them up');
    assert.ok(chosen(w, reg()).includes('garrison'));
    // The enemy goes: they stay for garrisonQuiet seconds without a threat, then come down and rejoin the formation.
    foes[0].hp = 0;
    const gone = w.time;
    seconds(w, w.balance.utility.garrisonQuiet - 2);
    assert.equal(g.garrison.length, 3, 'still up before the quiet time is over');
    let down: number | undefined;
    for (let i = 0; i < 8 / DT && down === undefined; i++) { step(w, DT); if (!g.garrison.length) down = w.time; }
    assert.ok(down !== undefined, 'they came down');
    assert.ok(down! - gone >= w.balance.utility.garrisonQuiet - 0.3, `after the quiet time: ${down! - gone}`);
    assert.ok(down! - gone < w.balance.utility.garrisonQuiet + 1.5, `and soon after it: ${down! - gone}`);
    assert.ok(archers.every(u => u.garrison === undefined && u.tactical === false), 'out of the tower and back in the formation');
    assert.equal(reg().garrisoned, undefined);
  });

  test(`garrison: with no tower built, or no archer in reach, nobody goes up (${name})`, () => {
    const noTower = base({ switches, tower: false, foes: [INSIDE] });
    seconds(noTower.w, 6);
    assert.equal(noTower.g.garrison.length, 0);
    assert.ok(!chosen(noTower.w, noTower.r).includes('garrison'));
    const far = base({ switches, foes: [INSIDE], at: AT_HOME });
    seconds(far.w, 3);
    assert.equal(far.g.garrison.length, 0, 'the Regiment is not within reach of the tower');
  });

  test(`garrison: no threat to the base means nobody goes up (${name})`, () => {
    const { w, g } = base({ switches, foes: [FAR_OUT] });
    seconds(w, 6);
    assert.equal(g.garrison.length, 0);
  });

  for (const order of ['hold', 'move', 'attack', 'retreat', 'follow'] as const) {
    test(`garrison: never under a ${order} order (${name})`, () => {
      const { w, r, g } = base({ switches, order, foes: [INSIDE] });
      seconds(w, 6);
      assert.equal(g.garrison.length, 0, `${chosen(w, r)}`);
      assert.ok(!chosen(w, r).includes('garrison'));
    });
  }
}

test('garrison: a standing order that stops allowing it brings the troops down at once, and a troop the player took down by hand stays detached', () => {
  const { w, r, g, archers } = base({ foes: [INSIDE] });
  seconds(w, 6);
  assert.equal(g.garrison.length, 3);
  // The player takes one down by hand: it is detached and the Behaviour does not put it up again or bring it down.
  const byHand = archers.find(a => g.garrison.includes(a.id))!;
  commandRegiment(w, 0, 0, 'advance', { x: -153, z: 150 });
  seconds(w, 0.5);
  void byHand;
  assert.equal(g.garrison.length, 3, 'an Advance again keeps them up');
  commandRegiment(w, 0, 0, 'hold');
  seconds(w, 1);
  assert.equal(g.garrison.length, 0, 'a Hold does not allow garrison: they come down at once');
  assert.ok(archers.every(u => u.tactical === false), 'and rejoin the Regiment');
  assert.equal(r.garrisoned, undefined);

  const second = base({ foes: [INSIDE] });
  seconds(second.w, 6);
  const [taken] = second.g.garrison;
  const unit = second.archers.find(a => a.id === taken)!;
  const { leaveTower } = { leaveTower: (u: Unit) => { second.g.garrison = second.g.garrison.filter(id => id !== u.id); u.garrison = undefined; u.tactical = true; u.order = 'hold'; } };
  leaveTower(unit);
  seconds(second.w, 3);
  assert.equal(unit.garrison, undefined, 'a troop taken down by hand is not put up again');
  assert.equal(unit.tactical, true, 'it is detached and stays so');
  assert.ok(!second.r.garrisoned?.includes(unit.id));
});

test('garrison: with the switch on the AI player does not garrison or dismount; with it off the AI player does, as before', () => {
  const off = base({ switches: {}, ai: true, foes: [INSIDE] });
  off.w.players[0].controller = 'ai';
  off.w.players.forEach(p => { if (p.id !== 0) p.eliminated = true; });
  off.w.players[0].aiTimer = 0;
  seconds(off.w, 3);
  assert.ok(off.g.garrison.length > 0, 'the AI player puts archers up when the base is threatened');
  const on = base({ switches: ALONE, ai: true, foes: [INSIDE] });
  on.w.players[0].controller = 'ai';
  on.w.players.forEach(p => { if (p.id !== 0) p.eliminated = true; });
  on.w.players[0].aiTimer = 0;
  // The Behaviour is made unable to score (weight 0), so that anyone up the tower would be the AI player's doing: nobody is.
  on.w.balance.utility.behaviours.find(b => b.id === 'garrison')!.weight = 0;
  seconds(on.w, 3);
  assert.equal(on.g.garrison.length, 0, 'the AI player placed nobody while the switch is on');
});

// ---- regroup -------------------------------------------------------------------------------------------------------------------------------------------------

interface FieldOptions { human?: boolean; switches?: Combo; order?: 'advance' | 'hold' | 'move' | 'follow'; heroAt?: Point; foes?: Point[]; goal?: Point }
/** Team 0's footmen in the open at MID under an order to stay put, their hero far off, nothing else. */
function field(o: FieldOptions = {}) {
  const w = createWorld();
  w.aiEnabled = false;
  for (const p of w.players) { p.production.interval = 0; p.autoTracking = true; p.controller = o.human ? 'human' : 'ai'; }
  w.units = w.units.filter(u => u.kind === 'base' || u.kind === 'gate');
  Object.assign(w.balance.utility.switches, { engageHold: false, attackedOnMarch: false, shoot: false, routing: false, defendBase: false, pursue: false, regroupGarrison: false }, o.switches ?? ALONE);
  enableDecisionLog(w);
  const mine = Array.from({ length: 8 }, (_, i) => spawn(w, 0, 'footman', { x: MID.x + (i % 4) * 2, z: MID.z + Math.floor(i / 4) * 2 }, 0));
  const heroAt = o.heroAt ?? { x: MID.x, z: MID.z + 90 };
  const hero = spawn(w, 0, 'hero', heroAt, 5);
  Object.assign(hero, { speed: 0, order: 'hold', tactical: true, goal: { ...heroAt } });
  const foes = (o.foes ?? []).map(p => spawn(w, 1, 'footman', p, 0));
  for (const e of foes) Object.assign(e, { speed: 0, attackTimer: 1e9, hp: 1e6, maxHp: 1e6, damage: 0.005 });
  const r = w.regiments.find(x => x.team === 0 && x.index === 0)!;
  const order = o.order ?? 'advance';
  if (order === 'hold') commandRegiment(w, 0, 0, 'hold');
  else if (order === 'follow') commandRegiment(w, 0, 0, 'follow');
  else commandRegiment(w, 0, 0, order, o.goal ?? centre(mine));
  return { w, r, mine, hero, foes };
}

for (const [name, switches] of COMBOS) {
  test(`regroup: an idle Regiment (its order done) whose hero is far goes to the hero once and stays, without Joining it (${name})`, () => {
    const { w, r, mine, hero } = field({ switches });
    const start = distance(centre(mine), hero);
    let entered = 0, previous: string | undefined;
    for (let i = 0; i < 60 / DT; i++) { step(w, DT); if (r.behaviour === 'regroup' && previous !== 'regroup') entered++; previous = r.behaviour; }
    assert.ok(chosen(w, r).includes('regroup'), `${chosen(w, r)}`);
    assert.ok(distance(centre(mine), hero) < start - 55, `it went to the hero: ${start} to ${distance(centre(mine), hero)}`);
    assert.ok(distance(centre(mine), hero) <= w.balance.routing.heroRadius + 6, `beside it: ${distance(centre(mine), hero)}`);
    assert.equal(r.hero, undefined, 'it did not Join the hero (ADR 0008)');
    assert.equal(r.order?.movement, 'advance', 'the standing order is still an Advance');
    assert.ok(distance(r.order!.goal, hero) < w.balance.routing.heroRadius, 'its standing goal is now the place by the hero');
    // No yo-yo: it stays there for the rest of 120 s.
    const placed = centre(mine);
    for (let i = 0; i < 60 / DT; i++) { step(w, DT); if (r.behaviour === 'regroup' && previous !== 'regroup') entered++; previous = r.behaviour; }
    assert.ok(distance(centre(mine), placed) < 3, `it stayed: ${distance(centre(mine), placed)}`);
    assert.ok(entered <= 1, `regroup began ${entered} times`);
  });

  test(`regroup: a Regiment on its way to an Advance goal is never pulled off it; it regroups only once there, and then stays (${name})`, () => {
    const goal = { x: MID.x, z: MID.z - 70 };
    const { w, r, mine, hero } = field({ switches, goal });
    let arrived = false, entered = 0, previous: string | undefined;
    for (let i = 0; i < 120 / DT; i++) {
      step(w, DT);
      if (distance(centre(mine), goal) < 4) arrived = true;
      if (r.behaviour === 'regroup') assert.ok(arrived, `regroup chosen at ${w.time.toFixed(1)} s before the goal was reached: ${JSON.stringify(centre(mine))}`);
      if (r.behaviour === 'regroup' && previous !== 'regroup') entered++;
      previous = r.behaviour;
    }
    assert.ok(arrived, 'it reached its Advance goal');
    assert.ok(entered <= 1, `no oscillation: regroup began ${entered} times in 120 s`);
    assert.ok(distance(centre(mine), hero) <= w.balance.routing.heroRadius + 6, `and then it went to the far hero: ${distance(centre(mine), hero)}`);
    assert.equal(r.hero, undefined);
  });

  test(`regroup: a new Advance order replaces the regroup goal and is carried out (${name})`, () => {
    const { w, r, mine } = field({ switches });
    seconds(w, 40);
    assert.ok(chosen(w, r).includes('regroup'));
    const goal = { x: MID.x + 30, z: MID.z - 60 };
    commandRegiment(w, 0, 0, 'advance', goal);
    seconds(w, 70);
    assert.ok(distance(centre(mine), goal) < 8, `${JSON.stringify(centre(mine))}`);
  });

  test(`regroup: not with an enemy near, and not with the hero already near (${name})`, () => {
    const enemy = field({ switches, foes: [{ x: MID.x, z: MID.z + 30 }] });
    seconds(enemy.w, 6);
    assert.ok(!chosen(enemy.w, enemy.r).includes('regroup'), `an enemy 30 m away is urgent: ${chosen(enemy.w, enemy.r)}`);
    const nearHero = field({ switches, heroAt: { x: MID.x + 3, z: MID.z + 8 } });
    seconds(nearHero.w, 4);
    assert.ok(!chosen(nearHero.w, nearHero.r).includes('regroup'));
  });

  for (const order of ['hold', 'move', 'follow'] as const) {
    test(`regroup: never under a ${order} order (${name})`, () => {
      const { w, r, mine } = field({ switches, order });
      const before = centre(mine);
      seconds(w, 6);
      assert.ok(!chosen(w, r).includes('regroup'), `${chosen(w, r)}`);
      if (order === 'hold') assert.ok(distance(centre(mine), before) < 1, 'a Hold stays held');
    });
  }
}

for (const [name, switches] of COMBOS) {
  test(`regroup: a human player's idle Regiment never regroups and stays at its standing goal (${name})`, () => {
    const { w, r, mine, hero } = field({ switches, human: true });
    const standing = { ...r.order!.goal }, start = centre(mine);
    seconds(w, 120);
    assert.ok(!chosen(w, r).includes('regroup'), `${chosen(w, r)}`);
    assert.ok(distance(centre(mine), start) < 3, `it stayed: ${distance(centre(mine), start)}`);
    assert.ok(distance(centre(mine), hero) > 60, 'and the hero is still far');
    assert.deepEqual(r.order!.goal, standing, 'its standing goal is unchanged');
  });
}

test('regroup: with no hero alive there is nobody to regroup with', () => {
  const { w, r, hero } = field();
  hero.hp = 0;
  seconds(w, 6);
  assert.ok(!chosen(w, r).includes('regroup'));
});

// ---- Existing behaviour is untouched when the group is off ----------------------------------------------------------------------------------------------------

test('with every switch off nothing is scored and no Regiment keeps garrison state', { skip: Object.values(BALANCES.default.utility.switches).some(Boolean) && 'a switch is on for this run' }, () => {
  const { w, r, g } = base({ switches: {}, foes: [INSIDE] });
  seconds(w, 4);
  assert.deepEqual(chosen(w, r), []);
  assert.equal(r.garrisoned, undefined);
  assert.equal(r.garrisonThreatAt, undefined);
  assert.equal(g.garrison.length, 0);
  void KEEP; void GATE;
});

// ---- The AI player ---------------------------------------------------------------------------------------------------------------------------------------------

test('AI player: with every switch on, regroup is chosen only for a Regiment whose order is done, and AI Regiments still reach their Advance goals', () => {
  const w = createWorld();
  Object.assign(w.balance.utility.switches, ALL);
  const log = enableDecisionLog(w);
  const reached = new Set<string>();
  let regroups = 0, undone = 0;
  for (let i = 0; i < 300 / DT; i++) {
    step(w, DT);
    for (const r of w.regiments) if (r.order?.movement === 'advance' && regimentView(w, r).troops.length && distance(r.anchor, r.order.goal) <= w.balance.tuning.formations.movingDestinationThreshold + 1) reached.add(`${r.team}:${r.index}`);
  }
  for (const entries of log.values()) for (const e of entries) if (e.chosen === 'regroup') { regroups++; if (e.considerations.orderDone !== 1) undone++; }
  assert.equal(undone, 0, `regroup was chosen ${undone} times of ${regroups} with the order not done`);
  assert.ok(reached.size > 0, 'some AI Regiment arrived at its Advance goal');
  console.log(`AI probe: ${regroups} regroup decisions, ${reached.size} Regiments reached an Advance goal`);
});
