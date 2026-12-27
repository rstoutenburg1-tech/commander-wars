import assert from 'node:assert/strict';
import test from 'node:test';
import { decisionHistory, enableDecisionLog, lastDecision, observeDecisionTime } from '../src/game/behaviour';
import { isEngaged } from '../src/game/combat';
import { commandRegiment, createWorld, distance, spawn, step, type Point, type Regiment, type World } from '../src/game/core';
import { BALANCES, validateUtility } from '../src/game/balance';

// #187 (ADR 0014): ranged troops keep shooting from where they stand while they can (`shoot`) and a Regiment steps back in order when
// a melee enemy closes (`stepback`). The Considerations are tested in tests/behaviour-considerations.test.ts.

const DT = 0.05;
const run = (w: World, steps: number) => { for (let i = 0; i < steps; i++) step(w, DT); };
const seconds = (w: World, s: number) => run(w, Math.round(s / DT));

interface Options { order?: 'advance' | 'hold' | 'move'; archers?: number; footmen?: number; at?: Point; foeAt?: Point; foes?: number; goal?: Point }
/** Team 0's archers (and any footmen) in a block at `at`; team 1's footmen advance on them from `foeAt`. No AI player, no hero, no field troops. */
function skirmish(o: Options = {}) {
  const w = createWorld();
  w.aiEnabled = false;
  for (const p of w.players) { p.production.interval = 0; p.autoTracking = true; }
  w.players[0].controller = 'ai'; // `stepback` is AI players' only (ADR 0014 amendment 4)
  w.units = w.units.filter(u => u.kind === 'base' || u.kind === 'gate');
  enableDecisionLog(w);
  const at = o.at ?? { x: -42, z: 0 }, foeAt = o.foeAt ?? { x: -42, z: 45 };
  const archers = Array.from({ length: o.archers ?? 8 }, (_, i) => spawn(w, 0, 'archer', { x: at.x + (i % 4) * 2.5, z: at.z - Math.floor(i / 4) * 2.5 }));
  const footmen = Array.from({ length: o.footmen ?? 0 }, (_, i) => spawn(w, 0, 'footman', { x: at.x + (i % 4) * 2.5, z: at.z + 2.5 + Math.floor(i / 4) * 2.5 }));
  const foes = Array.from({ length: o.foes ?? 6 }, (_, i) => spawn(w, 1, 'footman', { x: foeAt.x + (i % 3) * 2.5, z: foeAt.z + Math.floor(i / 3) * 2.5 }));
  const r = w.regiments.find(x => x.team === 0 && x.index === 0)!;
  const goal = o.goal ?? at;
  commandRegiment(w, 0, 0, o.order ?? 'advance', o.order === 'hold' ? undefined : goal);
  commandRegiment(w, 1, 0, 'advance', { x: at.x, z: at.z - 20 });
  return { w, r, archers, footmen, foes };
}
const chosen = (w: World, r: Regiment) => decisionHistory(w, r).map(e => e.chosen);
const foeHealth = (foes: { hp: number }[]) => foes.reduce((sum, u) => sum + Math.max(0, u.hp), 0);

test('Balance: the numbers of shoot and stepback are validated', () => {
  const u = BALANCES.default.utility;
  assert.equal(u.stepBackDistance, 8);
  assert.equal(u.considerations.closingRadius, 12);
  const names = (id: string) => u.behaviours.find(b => b.id === id)!.considerations.map(c => c.consideration);
  assert.deepEqual(names('shoot'), ['replyReady', 'rangedShare', 'enemyClosing']);
  assert.deepEqual(names('stepback'), ['rangedShare', 'enemyClosing', 'wayBack']);
  const bad = (change: (u: any) => void) => { const copy = structuredClone(u) as any; change(copy); return () => validateUtility(copy); };
  assert.throws(bad(x => { x.stepBackDistance = 0; }), /utility\.stepBackDistance must be greater than 0/);
  assert.throws(bad(x => { delete x.stepBackDistance; }), /utility\.stepBackDistance/);
  assert.throws(bad(x => { x.considerations.closingRadius = 0; }), /utility\.considerations\.closingRadius must be greater than 0/);
});

test('a ranged Regiment with a closing enemy and a clear way back steps back, and goes on shooting', () => {
  const { w, r, foes } = skirmish();
  let stepped: { from: Point; to: Point } | undefined, sawMove = false, shotsBefore = 0, shotsAfter = 0;
  const shots = new Set<number>();
  for (let t = 0; t < 40 / DT; t++) {
    const before = { ...r.anchor }, behaviour = r.behaviour;
    step(w, DT);
    for (const effect of w.effects) if (effect.kind === 'arrow' && effect.projectileId !== undefined && !shots.has(effect.projectileId)) { shots.add(effect.projectileId); if (stepped) shotsAfter++; else shotsBefore++; }
    if (r.behaviour === 'stepback' && behaviour !== 'stepback') stepped = { from: before, to: before };
    if (r.behaviour === 'stepback' && r.movement === 'move') { sawMove = true; if (stepped) stepped.to = { ...r.anchor }; }
  }
  const history = chosen(w, r);
  assert.ok(shotsBefore > 0, 'it shot from where it stood');
  assert.ok(history.includes('stepback'), 'it stepped back');
  assert.ok(sawMove, 'a step back is an effective Move');
  assert.ok(stepped && stepped.to.z < stepped.from.z - 1, 'and went away from the enemy (the enemy comes from +z)');
  // It shoots under `engage` as well as under `shoot`: what counts is the arrows.
  assert.ok(shotsAfter > 2 * shotsBefore, `and it resumed shooting after stepping back (${shotsBefore} arrows before, ${shotsAfter} after)`);
  assert.ok(foeHealth(foes) < foes.length * foes[0].maxHp, 'the enemy was hurt');
  const entry = decisionHistory(w, r).find(e => e.chosen === 'stepback')!;
  assert.ok(entry.considerations.enemyClosing > 0 && entry.considerations.wayBack === 1 && entry.considerations.rangedShare === 1, 'the log shows why');
  assert.equal(r.order!.movement, 'advance', 'the standing order is kept');
});

test('with no way back it holds and shoots; it does not step back', () => {
  // The block's centre is at x = -93.25: eight metres behind it, away from the enemy coming from the east, is past the edge of open ground (x = -99.5).
  const { w, r, foes } = skirmish({ at: { x: -97, z: 0 }, foeAt: { x: -84, z: 0 } });
  commandRegiment(w, 1, 0, 'advance', { x: -97, z: 0 });
  seconds(w, 25);
  const history = decisionHistory(w, r);
  assert.ok(history.some(e => e.chosen === 'shoot'), 'it shot');
  assert.ok(!history.some(e => e.chosen === 'stepback'), 'it never stepped back');
  const closing = history.filter(e => e.considerations.enemyClosing > 0.3);
  assert.ok(closing.length > 0, 'the enemy did close');
  assert.ok(closing.every(e => e.considerations.wayBack === 0), 'with the way back shut');
  assert.ok(foeHealth(foes) < foes.length * foes[0].maxHp, 'the enemy was hurt');
});

test('under a Hold it shoots and never steps back (Stance table), and the log names the Behaviours', () => {
  const { w, r, archers, foes } = skirmish({ order: 'hold' });
  const place = archers.map(u => ({ x: u.x, z: u.z }));
  seconds(w, 40);
  const history = decisionHistory(w, r);
  assert.ok(history.every(e => e.order === 'hold'), 'read from the Hold row');
  assert.ok(history.every(e => e.chosen === 'hold' || e.chosen === 'shoot'), `chose ${[...new Set(chosen(w, r))]}`);
  assert.ok(history.some(e => e.chosen === 'shoot'), 'it shot');
  const entry = history.find(e => e.chosen === 'shoot')!;
  assert.equal(entry.scores.find(s => s.id === 'stepback')!.mark, 'forbidden');
  assert.ok(entry.scores.find(s => s.id === 'shoot')!.score > 0);
  assert.equal(r.movement, 'hold');
  assert.ok(archers.filter(u => u.hp > 0).every((u, i) => distance(u, place[archers.indexOf(u)]) < 3), 'nobody left its place');
  assert.ok(foeHealth(foes) < foes.length * foes[0].maxHp, 'the enemy was hurt');
});

test('a Regiment that is mostly melee does not shoot or step back: it does what it did', () => {
  const { w, r } = skirmish({ archers: 2, footmen: 8 });
  seconds(w, 30);
  assert.ok(decisionHistory(w, r).length > 20);
  assert.ok(chosen(w, r).every(id => id !== 'shoot' && id !== 'stepback'), `chose ${[...new Set(chosen(w, r))]}`);
});

test('an Attack is kept: a ranged Regiment on an Attack shoots its target and does not step back', () => {
  const { w, r, foes } = skirmish({ order: 'advance' });
  commandRegiment(w, 0, 0, 'attack', foes[0], foes[0].id);
  seconds(w, 30);
  assert.ok(!chosen(w, r).includes('stepback'), 'stepback is forbidden under an Attack');
  assert.equal(r.movement, 'attack', 'the order is not replaced by a hold');
  assert.ok(foes[0].hp < foes[0].maxHp);
});

test('a ranged Regiment attacked on the march does not stop to shoot back; arrived, it shoots what is near', () => {
  const goal = { x: 70, z: 0 }, from = { x: -70, z: 0 };
  const { w, r, archers, foes } = skirmish({ order: 'move', at: from, goal, foeAt: { x: -45, z: 16 }, archers: 8 });
  w.players[0].controller = 'human';
  let engaged = false;
  for (let t = 0; t < 120 / DT && !r.order!.stand; t++) {
    step(w, DT);
    engaged ||= isEngaged(r, w.time);
    // One at his own place has arrived, a step or two before the Regiment has: footmen as fast as archers are still beside them then.
    if (!r.order!.stand) assert.ok(archers.every(u => u.autoTarget === undefined || u.order !== 'move' || distance(u, u.goal) < 1), 'no soldier on the march takes a target');
  }
  assert.ok(engaged, 'it was attacked');
  assert.ok(decisionHistory(w, r).every(e => e.chosen === 'march'), `chose ${[...new Set(chosen(w, r))]}`);
  assert.equal(r.order!.movement, 'move');
  assert.ok(r.order!.stand, 'it arrived');
  // The attackers come after it; standing guard it shoots them.
  commandRegiment(w, 1, 0, 'advance', { ...r.anchor });
  seconds(w, 60);
  assert.ok(foes.some(u => u.hp < u.maxHp), 'the attackers were hurt by arrows');
});

test('the same fight twice gives the same decisions, tick for tick', () => {
  const log = () => { const { w, r } = skirmish(); seconds(w, 30); return JSON.stringify(decisionHistory(w, r).map(e => [e.step, e.chosen, e.reason, e.order, e.scores.map(s => s.score)])); };
  assert.equal(log(), log());
});

test('the decision-time observer is called once per Regiment decision call, and costs nothing unset', () => {
  const { w } = skirmish();
  const times: number[] = [];
  observeDecisionTime(ms => times.push(ms));
  try { run(w, 10); } finally { observeDecisionTime(undefined); }
  assert.equal(times.length, 10 * w.regiments.length, 'one call for every Regiment on every step');
  assert.ok(times.every(ms => ms >= 0 && Number.isFinite(ms)));
  const count = times.length;
  run(w, 10);
  assert.equal(times.length, count, 'unset: not called');
});
