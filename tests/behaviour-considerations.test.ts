import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorld, distance, spawn, type Regiment, type Unit, type World } from '../src/game/core';
import { hitSide, isHome } from '../src/game/combat';
import { BALANCES, validateUtility } from '../src/game/balance';
import {
  CONSIDERATION_IDS, cohesion, distanceToBase, enemyProximity, evaluateConsiderations, flankRearThreat, forceRatio, heroNear, homeGap, regimentView,
  strengthLeft, underFireWithoutReply, enemyClosing, rangedShare, replyReady, stepBackPoint, wayBack,
} from '../src/game/behaviour';

// The Considerations of ADR 0014 (#185): each on a small hand-built World, with a value at each end of its range and one in the middle.

/** Seat 0's Regiment 0 of `count` footmen in a 5-wide block around (-40, 0), open ground, facing +z; nothing else on the field. */
function field(count = 10) {
  const w: World = createWorld();
  w.aiEnabled = false;
  for (const player of w.players) player.production.interval = 0;
  w.units = w.units.filter(unit => unit.kind === 'base' || unit.kind === 'gate');
  const troops = Array.from({ length: count }, (_, i) => spawn(w, 0, 'footman', { x: -42 + (i % 5) * 2, z: Math.floor(i / 5) * 2 }, 0));
  const r = w.regiments.find(entry => entry.team === 0 && entry.index === 0)!;
  r.facing = 0;
  return { w, r, troops };
}
const near = (actual: number, expected: number, message?: string) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message ?? ''} expected ${expected}, got ${actual}`);
const centreOf = (w: World, r: Regiment) => regimentView(w, r).centre!;
/** An enemy footman (seat 1) at `offset` metres from the Regiment's centre. */
const foe = (w: World, r: Regiment, dx: number, dz: number, kind: 'footman' | 'archer' | 'catapult' = 'footman') => { const c = centreOf(w, r); return spawn(w, 1, kind, { x: c.x + dx, z: c.z + dz }, 0); };

test('Cohesion is 0 at Cohesion 0, 1 at 100 and in proportion between', () => {
  const { w, r } = field();
  r.cohesion = 0; assert.equal(cohesion(w, r), 0);
  r.cohesion = 40; near(cohesion(w, r), 0.4);
  r.cohesion = 100; assert.equal(cohesion(w, r), 1);
  r.cohesion = 250; assert.equal(cohesion(w, r), 1, 'held to 1');
});

test('strength left is troops over the most it has had', () => {
  const { w, r, troops } = field(10);
  assert.equal(strengthLeft(w, r, 10), 1, 'as strong as it has been');
  assert.equal(strengthLeft(w, r, 4), 1, 'a peak below the present count is 1');
  near(strengthLeft(w, r, 20), 0.5);
  for (const u of troops) u.hp = 0;
  assert.equal(strengthLeft(w, r, 10), 0, 'no troops left');
  const { w: w2, r: r2, troops: t2 } = field(10);
  t2[0].garrison = 1; t2[1].tactical = true; // a garrisoned troop and a detached one are not counted
  near(strengthLeft(w2, r2, 10), 0.8);
});

test('force ratio: 1 with no enemy near, 0.5 even, 0 outnumbered to nothing; allies count and the far away do not', () => {
  const { w, r, troops } = field(10);
  assert.equal(forceRatio(w, r), 1, 'no enemy near');
  const far = foe(w, r, 0, w.balance.utility.considerations.forceRadius + 5);
  assert.equal(forceRatio(w, r), 1, 'an enemy beyond forceRadius is not near');
  far.hp = 0;
  const near1 = Array.from({ length: 10 }, (_, i) => foe(w, r, -4 + (i % 5) * 2, 15));
  near(forceRatio(w, r), 0.5, 'ten footmen each');
  near1.slice(0, 5).forEach(u => { u.hp = 0; });
  near(forceRatio(w, r), 10 / 15, 'two to one in favour');
  for (const u of troops) u.hp = 1;
  assert.ok(forceRatio(w, r) < 0.01, 'one hit point each: outnumbered');
  for (const u of troops) u.hp = 0;
  assert.equal(forceRatio(w, r), 0, 'no troops left');
  // an allied Regiment's power counts on our side
  const { w: w2, r: r2 } = field(10);
  for (const p of w2.players) p.alliance = p.id === 0 || p.id === 2 ? 0 : p.id;
  foe(w2, r2, 0, 15); foe(w2, r2, 2, 15);
  const before = forceRatio(w2, r2);
  const c = centreOf(w2, r2); spawn(w2, 2, 'footman', { x: c.x, z: c.z - 6 }, 0);
  assert.ok(forceRatio(w2, r2) > before, 'a Seat 2 footman beside us (same alliance) adds to our side');
});

test('flank or rear threat: 0 with none or in front, 1 all behind, half for a flank (the weight), by the facing of the Regiment', () => {
  const { w, r } = field(10);
  assert.equal(flankRearThreat(w, r), 0, 'no enemy');
  foe(w, r, 0, 15); // in front: facing is +z
  assert.equal(flankRearThreat(w, r), 0, 'all in front');
  const rear = foe(w, r, 0, -15);
  assert.equal(hitSide(w, centreOf(w, r), rear, r.facing), 'rear');
  near(flankRearThreat(w, r), 0.5, 'one in front, one behind: half of the enemy power is behind');
  const { w: w2, r: r2 } = field(10);
  foe(w2, r2, 0, -15);
  assert.equal(flankRearThreat(w2, r2), 1, 'all of it behind');
  const { w: w3, r: r3 } = field(10);
  foe(w3, r3, 15, 0);
  near(flankRearThreat(w3, r3), w3.balance.utility.considerations.flankThreatWeight, 'all on the flank');
  const { w: w4, r: r4 } = field(10);
  foe(w4, r4, 0, -w4.balance.utility.considerations.forceRadius - 5);
  assert.equal(flankRearThreat(w4, r4), 0, 'a rear enemy beyond forceRadius is not near');
});

test('enemy proximity reads the doctrine: 1 within aggro, 0 at proximityFactor times leash, a ramp between; none is 0', () => {
  const { w, r, troops } = field(1);
  const { aggro, leash } = w.balance.doctrine[r.engagement], factor = w.balance.utility.considerations.proximityFactor;
  assert.equal(enemyProximity(w, r), 0, 'no enemy at all');
  const e = foe(w, r, 0, aggro - 1);
  assert.equal(enemyProximity(w, r), 1, 'within aggro');
  e.z = troops[0].z + factor * leash + 1; e.x = troops[0].x;
  assert.equal(enemyProximity(w, r), 0, 'beyond proximityFactor * leash');
  e.z = troops[0].z + (aggro + factor * leash) / 2;
  near(enemyProximity(w, r), 0.5, 'halfway between aggro and the far end');
  // the doctrine's own numbers decide: change them in this World's Balance and the value follows
  r.engagement = 'defensive';
  const defensive = w.balance.doctrine.defensive;
  e.z = troops[0].z + defensive.aggro; assert.equal(enemyProximity(w, r), 1);
  e.z = troops[0].z + factor * defensive.leash; assert.equal(enemyProximity(w, r), 0);
  // a Keep or gate is not an enemy here: with the troop gone only the enemy Keep and gates stand, and the value is 0
  e.hp = 0;
  assert.equal(enemyProximity(w, r), 0);
});

test('distance to base: 1 at home, 0 at homeFalloff beyond it, a ramp between', () => {
  const { w, r, troops } = field(1);
  const base = w.map.territories[0].base, falloff = w.balance.utility.considerations.homeFalloff;
  const place = (x: number, z: number) => { troops[0].x = x; troops[0].z = z; };
  place(base.x, base.z);
  assert.ok(isHome(w, 0, troops[0]));
  assert.equal(distanceToBase(w, r), 1, 'inside the walls');
  place(base.x + base.half + falloff / 2, base.z);
  near(distanceToBase(w, r), 0.5, 'half the falloff past the wall');
  assert.equal(homeGap(w, 0, troops[0]), falloff / 2);
  place(-40, 0);
  assert.equal(distanceToBase(w, r), 0, 'far from home');
  place(w.map.territories[0].rally.x, w.map.territories[0].rally.z);
  assert.equal(distanceToBase(w, r), 1, 'at the muster point');
  troops[0].hp = 0;
  assert.equal(distanceToBase(w, r), 0, 'no troops, nothing at home');
});

test('hero near: 1 joined or within routing.heroRadius, 0 at heroFalloff or with no hero alive, a ramp between', () => {
  const { w, r, troops } = field(5);
  assert.equal(heroNear(w, r), 0, 'no hero in the World');
  const hero = spawn(w, 0, 'hero', { x: troops[0].x, z: troops[0].z + 3 }, 0);
  assert.equal(heroNear(w, r), 1, 'beside its troops');
  const { heroRadius } = w.balance.routing, falloff = w.balance.utility.considerations.heroFalloff;
  const nearest = () => Math.min(...troops.map(u => distance(u, hero)));
  hero.x = troops[0].x; hero.z = troops[0].z + 200;
  assert.equal(heroNear(w, r), 0, 'far away');
  const target = (heroRadius + falloff) / 2;
  hero.z = troops[0].z + target; hero.x = troops[0].x;
  near(heroNear(w, r), 1 - (nearest() - heroRadius) / (falloff - heroRadius));
  assert.ok(heroNear(w, r) > 0 && heroNear(w, r) < 1);
  hero.hp = 0;
  assert.equal(heroNear(w, r), 0, 'dead hero');
  hero.hp = 100; hero.z = troops[0].z + 200; r.hero = hero.id;
  assert.equal(heroNear(w, r), 1, 'joined, wherever it stands');
});

test('under fire without reply: 0 with no shooter or one that is answered, 1 when every troop can be hit and none can reply, a share between', () => {
  const { w, r, troops } = field(10);
  assert.equal(underFireWithoutReply(w, r), 0, 'no enemy');
  const melee = foe(w, r, 0, 2);
  assert.equal(underFireWithoutReply(w, r), 0, 'a melee enemy is not a shooter');
  melee.hp = 0;
  const archer = foe(w, r, 0, 10, 'archer');
  assert.ok(archer.range >= 7 && archer.range < 12);
  // the archer is out of reach of our footmen (melee reach) and everyone stands within its range: all under fire
  for (const u of troops) { u.x = -40 + (u.id % 3); u.z = 0; }
  archer.x = -40; archer.z = 8;
  assert.equal(underFireWithoutReply(w, r), 1, 'all of them, no reply');
  // half of our troops stand beyond the archer's range: a share
  troops.slice(0, 5).forEach(u => { u.z = -archer.range * 2; });
  near(underFireWithoutReply(w, r), 0.5);
  // one of ours within weapon reach of the archer can hit back: the fire is answered
  troops[9].x = archer.x; troops[9].z = archer.z - 1;
  assert.equal(underFireWithoutReply(w, r), 0, 'a reply exists');
});

test('under fire without reply: ranged troops of ours answer a shooter within their range', () => {
  const { w, r } = field(0);
  const ours = Array.from({ length: 4 }, (_, i) => spawn(w, 0, 'archer', { x: -42 + i * 2, z: 0 }, 0));
  const c = centreOf(w, r);
  const enemyArcher = spawn(w, 1, 'archer', { x: c.x, z: c.z + ours[0].range - 1 }, 0);
  assert.equal(underFireWithoutReply(w, r), 0, 'the Regiment has archers in reach of theirs');
  enemyArcher.z = c.z + ours[0].range * 3;
  assert.equal(underFireWithoutReply(w, r), 0, 'too far for either');
  const cat = spawn(w, 1, 'catapult', { x: c.x, z: c.z + ours[0].range + 10 }, 0);
  assert.ok(cat.range > ours[0].range + 10);
  assert.equal(underFireWithoutReply(w, r), 1, 'artillery outranges them: all under fire, no reply');
});

/** Seat 0's Regiment 0 of `ranged` archers and `melee` footmen in a block at x = -42..-34, facing +z (open ground, nothing else on the field). */
function mixed(ranged: number, melee: number, at = -42) {
  const f = field(0);
  const troops = [
    ...Array.from({ length: ranged }, (_, i) => spawn(f.w, 0, 'archer', { x: at + (i % 4) * 2.5, z: -Math.floor(i / 4) * 2.5 }, 0)),
    ...Array.from({ length: melee }, (_, i) => spawn(f.w, 0, 'footman', { x: at + (i % 4) * 2.5, z: 3 + Math.floor(i / 4) * 2.5 }, 0)),
  ];
  return { ...f, troops };
}
const ahead = (w: World, r: Regiment, from: Unit, gap: number, kind: 'footman' | 'archer' | 'catapult' = 'footman') => spawn(w, 1, kind, { x: from.x, z: from.z + gap + w.balance.stats[kind].radius }, 0);

test('ranged share: 0 with no archers, 1 with all, the share between; a catapult is not counted', () => {
  const none = mixed(0, 6); assert.equal(rangedShare(none.w, none.r, regimentView(none.w, none.r)), 0);
  const all = mixed(6, 0); assert.equal(rangedShare(all.w, all.r, regimentView(all.w, all.r)), 1);
  const half = mixed(3, 3); near(rangedShare(half.w, half.r, regimentView(half.w, half.r)), 0.5);
  const empty = field(0); assert.equal(rangedShare(empty.w, empty.r, regimentView(empty.w, empty.r)), 0, 'no troops');
});

test('reply ready: 0 with no enemy in weapon range or no ranged troop, 1 when every ranged troop has one, the share between', () => {
  const { w, r, troops } = mixed(4, 2);
  const view = () => regimentView(w, r);
  assert.equal(replyReady(w, r, view()), 0, 'no enemy at all');
  const range = troops[0].range;
  const far = ahead(w, r, troops[0], range + 6);
  assert.equal(replyReady(w, r, view()), 0, 'an enemy beyond every weapon');
  far.hp = 0;
  const foe = ahead(w, r, troops[0], range - 1);
  foe.x = troops[0].x; foe.z = troops[0].z + range - 1;
  const ready = replyReady(w, r, view());
  assert.ok(ready > 0 && ready < 1, `only the archers near it can reply: ${ready}`);
  // Bring every archer to within range of the enemy: all reply (the footmen do not count).
  for (const u of troops.slice(0, 4)) { u.x = foe.x + (u.id % 3) - 1; u.z = foe.z - range + 1; }
  assert.equal(replyReady(w, r, view()), 1);
  const melee = mixed(0, 4); ahead(melee.w, melee.r, melee.troops[0], 1);
  assert.equal(replyReady(melee.w, melee.r, regimentView(melee.w, melee.r)), 0, 'no ranged troop: nothing to reply with');
  const two = mixed(4, 0), shot = spawn(two.w, 1, 'footman', { x: two.troops[0].x, z: two.troops[0].z + two.troops[0].range - 1 }, 0);
  for (const u of two.troops.slice(2)) u.z = shot.z - 50;
  near(replyReady(two.w, two.r, regimentView(two.w, two.r)), 0.5, 'two of four have one in range');
});

test('enemy closing: 0 with none near, a ramp up to 1 just short of melee contact, 0 in contact; archers, a holding enemy and a retreating one do not close', () => {
  const { w, r, troops } = mixed(4, 0);
  const view = () => regimentView(w, r), far = w.balance.utility.considerations.closingRadius, contact = w.balance.tuning.combat.meleeReach + 0.5;
  assert.equal(enemyClosing(w, r, view()), 0, 'no enemy');
  const foe = ahead(w, r, troops[0], far + 3); foe.order = 'advance';
  assert.equal(enemyClosing(w, r, view()), 0, 'beyond closingRadius');
  foe.z = troops[0].z + w.balance.stats.footman.radius + far; assert.equal(enemyClosing(w, r, view()), 0, 'at closingRadius exactly');
  foe.z = troops[0].z + w.balance.stats.footman.radius + (far + contact) / 2; near(enemyClosing(w, r, view()), 0.5, 'half way between');
  foe.z = troops[0].z + w.balance.stats.footman.radius + contact + 0.01; assert.ok(enemyClosing(w, r, view()) > 0.99, 'just short of contact');
  foe.z = troops[0].z + w.balance.stats.footman.radius + contact; assert.equal(enemyClosing(w, r, view()), 0, 'in contact');
  foe.z = troops[0].z + w.balance.stats.footman.radius + 6; const mid = enemyClosing(w, r, view()); assert.ok(mid > 0 && mid < 1);
  foe.order = 'hold'; assert.equal(enemyClosing(w, r, view()), 0, 'an enemy on Hold is not closing');
  foe.order = 'retreat'; assert.equal(enemyClosing(w, r, view()), 0, 'nor one retreating');
  foe.hp = 0; ahead(w, r, troops[0], 6, 'archer').order = 'advance'; assert.equal(enemyClosing(w, r, view()), 0, 'an enemy archer does not come to melee');
  const melee = mixed(0, 4); ahead(melee.w, melee.r, melee.troops[0], 6).order = 'advance';
  assert.equal(enemyClosing(melee.w, melee.r, regimentView(melee.w, melee.r)), 0, 'no ranged troop to protect');
});

test('way back: 1 on open ground behind, 0 where the step back would leave open ground; the step is directly away from the nearest enemy that closes', () => {
  const open = mixed(4, 0);
  const foe = ahead(open.w, open.r, open.troops[0], 8); foe.order = 'advance';
  const view = regimentView(open.w, open.r), centre = view.centre!, back = open.w.balance.utility.stepBackDistance;
  const point = stepBackPoint(open.w, open.r, view)!;
  near(distance(point, centre), back, 'stepBackDistance away');
  assert.ok(distance(point, foe) > distance(centre, foe), 'away from the enemy');
  near((point.x - centre.x) * (foe.z - centre.z) - (point.z - centre.z) * (foe.x - centre.x), 0, 'on the line through it');
  assert.equal(wayBack(open.w, open.r, view), 1);
  // Facing +z with no enemy that closes: the step is against the facing.
  foe.hp = 0;
  const calm = regimentView(open.w, open.r), p2 = stepBackPoint(open.w, open.r, calm)!;
  near(p2.x, calm.centre!.x); near(p2.z, calm.centre!.z - back);
  // At the edge of open ground (open ground ends at x = -99.5), with the enemy to the east, there is no way back.
  const edge = mixed(4, 0, -97);
  const east = spawn(edge.w, 1, 'footman', { x: -80, z: 0 }, 0); east.order = 'advance';
  assert.equal(wayBack(edge.w, edge.r, regimentView(edge.w, edge.r)), 0, 'the point is off open ground');
  assert.equal(wayBack(field(0).w, field(0).r, regimentView(field(0).w, field(0).r)), 0, 'no troops');
});

test('every Consideration is 0 to 1, evaluateConsiderations has one entry for each id, and the World is not written', () => {
  const { w, r } = field(10);
  foe(w, r, 3, 12); foe(w, r, 0, -14, 'archer');
  spawn(w, 0, 'hero', { x: -30, z: 9 }, 0);
  const before = JSON.stringify(w);
  const all = evaluateConsiderations(w, r, 14);
  assert.equal(JSON.stringify(w), before, 'pure: nothing in the World changed');
  assert.deepEqual(Object.keys(all), [...CONSIDERATION_IDS]);
  for (const [id, value] of Object.entries(all)) assert.ok(value >= 0 && value <= 1 && Number.isFinite(value), `${id} = ${value}`);
  assert.equal(JSON.stringify(evaluateConsiderations(w, r, 14)), JSON.stringify(all), 'the same World gives the same values');
});

test('the Consideration numbers are Balance, validated; the doctrine numbers are not copied into them', () => {
  const block = BALANCES.default.utility.considerations;
  assert.deepEqual(Object.keys(block).sort(), ['closingRadius', 'defendRadius', 'flankThreatWeight', 'forceRadius', 'gateRadius', 'heroFalloff', 'homeFalloff', 'proximityFactor', 'pursueRadius']);
  const mutate = (change: (u: any) => void) => { const u = structuredClone(BALANCES.default.utility) as any; change(u); return () => validateUtility(u); };
  assert.throws(mutate(u => { delete u.considerations; }), /Balance utility\.considerations must be an object/);
  assert.throws(mutate(u => { u.considerations.forceRadius = 0; }), /utility\.considerations\.forceRadius must be greater than 0/);
  assert.throws(mutate(u => { u.considerations.proximityFactor = 0.5; }), /utility\.considerations\.proximityFactor must be a number of at least 1/);
  assert.throws(mutate(u => { u.considerations.flankThreatWeight = 2; }), /utility\.considerations\.flankThreatWeight must be a number from 0 to 1/);
  assert.throws(mutate(u => { u.considerations.aggro = 5; }), /utility\.considerations\.aggro is not a known name/);
});
