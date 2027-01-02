import { distance, home, route, type Point, type Unit } from '../../core';
import { hasUnitFlag, isBuilderKind, isSiegeEngine, isTroopDefinition, unitDefinition } from '../../units';
import { isFinished, kingdomBuildings } from '../buildings';
import { isDefence, isGate, isTower, takesMen } from '../defences';
import { isFootTroop, kegCostRefusal } from '../keg';
import { materialFactor, siegeRefusal } from '../material';
import { troopCap } from '../troops';
import { act, finishedKeep, type Think } from './act';
import { keepInDanger } from './defend';
import { behindWall, bodyOf, centreOf, enemySeats, foesOf, forcedOpen, guarded, keepOfSeat, knownStrength, lacks, lateWar, menOn, middleOf, near, roundTo, shutGate, strength, townOf } from './foes';
import { armyHero, armyMen, bringHome, freeHero, handOver, homeMen, intoArmy, onKegErrand, orderMen, trailKegs, trailing, ATTACK } from './groups';
import type { WarPhase } from './state';

/**
 * The computer player's attacks (ADR 0016): an army of a set size gathers outside the Gate, goes to one enemy's town in one body,
 * breaks it, and comes home when it is done or too weak. Every phase ends by a time limit, and each attack is larger than the last.
 */

const rulesOf = (t: Think) => t.w.balance.kingdom.ai.war;
const plansOf = (t: Think) => t.w.balance.kingdom.ai.difficulty[t.p.difficulty].attack;

function enter(t: Think, phase: WarPhase, seconds = Infinity) {
  const { war, call } = t.state;
  // A new phase has orders of its own.
  if (call) call.over = true;
  war.phase = phase; war.since = t.w.time; war.limit = t.w.time + seconds; war.weak = 0;
  delete war.aim; delete war.guns; delete war.held; delete war.blow;
}
/** The army that is out: its men and the hero, where most of them are, and how strong they are there. */
function field(t: Think) {
  const men = armyMen(t), hero = armyHero(t);
  const { at, men: there } = men.length ? bodyOf(men, rulesOf(t).body) : { at: hero ?? home(t.w, t.p.id).rally, men: [] };
  const own = strength(t.w, [...there, ...hero && distance(hero, at) <= rulesOf(t).body ? [hero] : []]);
  return { men, hero, at, own };
}
const seconds = (t: Think, men: readonly Unit[], metres: number) => metres / Math.min(...men.map(u => u.speed || 1), 5);
const withHero = (men: readonly Unit[], hero: Unit | undefined) => hero ? [...men, hero] : men;
/** Whether it has a building that trains an engine with this flag now. */
const canTrain = (t: Think, flag: 'ram' | 'artillery') => t.own.some(u => isFinished(u) && kingdomBuildings().some(b => b.kind === u.kind && b.trains?.some(entry => hasUnitFlag(entry.kind, flag) && (entry.tier ?? 1) <= t.p.tier)));

/**
 * The enemy to go for: known, near and weak, the same one for a while, and not one who has just thrown it back; of two alike the next
 * in the round, so that not everybody goes for the same. */
export function chooseSeat(t: Think, from: Point, any = false): number | undefined {
  const { war } = t.state, rules = rulesOf(t), all = withHero([...homeMen(t), ...armyMen(t)], freeHero(t));
  let best: number | undefined, least = Infinity;
  for (const seat of enemySeats(t)) {
    const town = townOf(t, seat);
    if (!town.length && !any) continue;
    const towers = foesOf(t).buildings.filter(u => u.team === seat && isTower(u)).length;
    const score = distance(from, centreOf(t, seat)) / rules.perMetres + knownStrength(t, seat) * rules.perStrength + towers + town.length * rules.perBuilding +
      Math.min(war.failed[seat] ?? 0, rules.failures) * rules.perFailure + roundTo(t, seat) * rules.perTurn + (lacks(t, seat, all) ? rules.walled : 0) - (seat === war.chase?.seat && t.w.time <= war.chase.until ? rules.same : 0) - (seat === war.target && t.w.time - war.chosen < rules.keepTo ? rules.same : 0);
    if (score < least - 1e-9) { least = score; best = seat; }
  }
  return best;
}
function takeOn(t: Think, seat: number) {
  const { war } = t.state;
  if (war.target !== seat) { war.target = seat; war.chosen = t.w.time; }
}

/** The men who may go: the ones nearest their end of training stay as the guard, archers and musketeers first. */
function levy(t: Think): Unit[] {
  const { rally } = home(t.w, t.p.id), men = homeMen(t).filter(u => distance(u, rally) <= rulesOf(t).homeWithin), guard = lateWar(t) && enemySeats(t).length < 2 ? 0 : plansOf(t).guard, stays = (u: Unit) => u.range > 5 && !isSiegeEngine(u.kind) ? 0 : isSiegeEngine(u.kind) ? 2 : u.keg ? 3 : 1;
  const home_ = [...men].sort((a, b) => stays(a) - stays(b) || b.id - a.id).slice(0, guard);
  return men.filter(u => !home_.includes(u));
}

/**
 * Those of them who go: Rams and Catapults roll at a third of a man's pace and the whole army waits for them, so they stay at home
 * when the way in is known to be open, or a timber Gate that the others can hack. Catapults go all the same when men are above it.
 */
function bound(t: Think, men: readonly Unit[]): Unit[] {
  const foe = t.state.war.target!, gate = shutGate(t, foe, home(t.w, t.p.id).rally);
  const foot = men.filter(u => !isSiegeEngine(u.kind));
  if (!forcedOpen(t, foe) && !(gate && unitDefinition(gate.kind).material === 'timber' && !lacks(t, foe, withHero(foot, freeHero(t))))) return [...men];
  return men.filter(u => !isSiegeEngine(u.kind) || !!gate && hasUnitFlag(u.kind, 'artillery') && guarded(t, gate));
}

/** Whether it still waits for a Catapult against a Gate with men above it: none goes yet, and one can be trained. */
function wantsGun(t: Think, foe: number, men: readonly Unit[]): boolean {
  if (men.some(u => hasUnitFlag(u.kind, 'artillery')) || !canTrain(t, 'artillery')) return false;
  const gate = shutGate(t, foe, home(t.w, t.p.id).rally);
  return !!gate && guarded(t, gate);
}

/** Whether the army is large enough to go now. */
function ready(t: Think): boolean {
  const { w, p, state } = t, { war } = state, rules = rulesOf(t), plan = plansOf(t);
  const from = Math.max(plan.first, war.next);
  // Whoever has just been thrown back from this town is followed home with what there is, before he has an army again.
  const chase = war.chase !== undefined && w.time <= war.chase.until;
  if (w.time < (chase ? plan.first : from) || armyMen(t).length) return false;
  const men = levy(t), waited = w.time - from, hero = freeHero(t), most = Math.floor(troopCap(w) * w.balance.kingdom.ai.difficulty[p.difficulty].army);
  const all = t.own.filter(u => isTroopDefinition(u.kind)).length;
  // A town that can feed no more sends what it has; one that has waited long sends less than it wanted.
  const wanted = Math.min(plan.size + plan.growth * war.attacks, Math.max(plan.size * rules.least, most - (all - men.length) - 1));
  if (lateWar(t)) {
    // Half an army only feeds the enemy's: now it goes with all it can have, or with much more than there is to meet, as when he has just lost his army here.
    const foe = chooseSeat(t, home(w, p.id).rally), long = w.time - Math.max(from, plan.late), force = strength(w, [...men, ...hero ? [hero] : []]);
    if (foe === undefined ? long <= rules.patience : men.length < Math.max(plan.size, long <= rules.fullPatience ? all * rules.whole : 0) || !hero && long <= rules.fullPatience) return false;
    if (foe === undefined || long > 2 * rules.fullPatience) return true;
    if ((lacks(t, foe, withHero(men, hero)) || wantsGun(t, foe, men)) && long <= rules.fullPatience) return false;
    // Even an empty town has its Keep, and a hero may be there; one that has thrown it back wants more each time.
    const foes = knownStrength(t, foe) + rules.keepWorth * (1 + (war.failed[foe] ?? 0));
    return all >= most - 3 || men.length >= most * rules.half && force >= foes * rules.stronger || long > rules.fullPatience && force >= foes;
  }
  if (chase && men.length >= plan.size * rules.least) return true;
  if (men.length < (waited > rules.patience ? Math.max(rules.fewest, wanted * rules.least) : wanted)) return false;
  const force = strength(w, [...men, ...hero ? [hero] : []]), foe = chooseSeat(t, home(w, p.id).rally);
  // Not to meet, on the road or at home, an army it has lately seen to be too strong for it: it waits a while for more men.
  if (foe !== undefined && waited <= rules.patience && all < most - 2 && force < knownStrength(t, foe) * rules.stronger) return false;
  // Against a ring it cannot open it waits for the engine it can train; with no Gate to go for, longer.
  const lack = foe === undefined ? undefined : lacks(t, foe, withHero(men, hero));
  if (lack && canTrain(t, lack) && waited <= (lack === 'artillery' ? 2 : 1) * rules.patience) return false;
  if (foe !== undefined && wantsGun(t, foe, men) && waited <= 2 * rules.patience) return false;
  // Thrown back before, it waits to be stronger, but not when the town feeds no more than it has.
  if (waited > rules.patience) return waited > 2 * rules.patience || all >= most - 2 || foe === undefined || force >= (war.need[foe] ?? 0) * rules.least;
  // With the hero, unless he takes too long to come.
  if (!hero) return false;
  if (foe === undefined) return false;
  return force >= (war.need[foe] ?? 0);
}

/** The way from here to the enemy's town in legs, ending some way before its middle. */
function layWay(t: Think, from: Point, to: Point, before: number): Point[] {
  const { w } = t, rules = rulesOf(t), points = [from, ...route({ x: from.x, z: from.z }, { x: to.x, z: to.z }, w.map, w.structures, w.units)], way: Point[] = [];
  let since = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], length = distance(a, b), steps = Math.max(1, Math.ceil(length / 4));
    for (let s = 1; s <= steps; s++) {
      const q = { x: a.x + (b.x - a.x) * s / steps, z: a.z + (b.z - a.z) * s / steps };
      since += length / steps;
      if (distance(q, to) <= before) { way.push(q); return way; }
      if (since >= rules.leg) { way.push(q); since = 0; }
    }
  }
  if (!way.length || distance(way[way.length - 1], to) > before) way.push({ x: points[points.length - 1].x, z: points[points.length - 1].z });
  return way;
}

/** Orders the army on to the present leg of its way. */
function march(t: Think, men: readonly Unit[], hero: Unit | undefined, at: Point) {
  const { war } = t.state, rules = rulesOf(t), to = war.way[war.leg];
  delete war.aim;
  war.legLimit = t.w.time + seconds(t, men, distance(at, to)) * rules.slack + rules.legSeconds;
  orderMen(t, men, hero, 'advance', to);
}
/** The most time the whole way may take: that of the slowest, and more for what they meet on it. */
const marchLimit = (t: Think, men: readonly Unit[]) => seconds(t, men, t.state.war.way.length * rulesOf(t).leg) * rulesOf(t).slack + rulesOf(t).marchSeconds;
/** Whether every part of the army has come up to this place, but for a few stragglers; its engines are always waited for. */
const together = (t: Think, men: readonly Unit[], to: Point) => Object.values(ATTACK).every(index => {
  const part = men.filter(u => u.regiment === index && !trailing(t, u));
  return !part.length || index !== ATTACK.siege && part.length <= men.length * rulesOf(t).few || distance(middleOf(part), to) <= rulesOf(t).together || near(part, to, rulesOf(t).together).length >= part.length * rulesOf(t).most;
});

/** Home: with what is left, the more quickly the nearer the enemy. `failed`: it was thrown back, and wants to be stronger next time. */
function goHome(t: Think, failed: boolean) {
  const { w, state, p } = t, { war } = state, plan = plansOf(t), rules = rulesOf(t), { men, hero, at, own } = field(t), rally = home(w, p.id).rally;
  if (war.target !== undefined) {
    if (failed) {
      war.failed[war.target] = (war.failed[war.target] ?? 0) + 1;
      war.need[war.target] = Math.max(war.need[war.target] ?? 0, strength(w, near(foesOf(t).soldiers, at, rules.look).filter(u => u.team === war.target)) * rules.stronger);
    } else { delete war.failed[war.target]; delete war.need[war.target]; }
  }
  // Whoever is on his way with a keg comes home with the rest.
  delete war.blow;
  // It runs only from what is stronger than it; past anything less it walks, and fights what stands in its way.
  if (men.length || hero) orderMen(t, men, hero, strength(w, near(foesOf(t).soldiers, at, rules.look)) > own ? 'retreat' : 'move', rally);
  war.next = w.time + plan.rest;
  enter(t, 'return', men.length ? seconds(t, men, distance(at, rally) * 1.5) + 30 : 0);
}

/** Orders the army at something, again only when it is something else, somewhere else, or long ago. */
function aim(t: Think, men: readonly Unit[], hero: Unit | undefined, order: 'advance' | 'attack', point: Point, id?: number) {
  const { war } = t.state, rules = rulesOf(t), last = war.aim, { time } = t.w;
  // Rams strike nothing but Gates, and a Catapult aims at nobody on the ground: such men alone are sent to the place instead.
  if (order === 'attack' && siegeRefusal(t.w, t.p.id, { order, ids: [...men.map(u => u.id), ...hero ? [hero.id] : []], target: id })) { order = 'advance'; id = undefined; }
  if (last && last.id === id && distance(last.point, point) <= rules.moved && time - last.at < rules.again) return;
  if (!orderMen(t, men, hero, order, point, id)) return;
  war.aim = { id, point: { x: point.x, z: point.z }, at: time, since: last && last.id === id ? last.since : time };
}

/** A place this far before a Gate, on the side away from the town behind it. */
function before(t: Think, gate: Unit, metres: number): Point {
  const centre = centreOf(t, gate.team), gap = distance(gate, centre) || 1;
  return { x: gate.x + (gate.x - centre.x) / gap * metres, z: gate.z + (gate.z - centre.z) / gap * metres };
}
/** Orders the army to a place before a Gate, and not again while that is what it was last told: every order calls a keg's man off his errand. */
function waitAt(t: Think, men: readonly Unit[], hero: Unit | undefined, point: Point) {
  const { war } = t.state, last = war.aim, { time } = t.w;
  if (last && last.id === undefined && distance(last.point, point) <= rulesOf(t).moved) return;
  if (orderMen(t, men, hero, 'advance', point)) war.aim = { point, at: time, since: time };
}

/** How long those who fight hand to hand would take to break this Gate, in seconds. */
const hackSeconds = (t: Think, men: readonly Unit[], gate: Unit) =>
  gate.hp / men.filter(u => !isSiegeEngine(u.kind)).reduce((sum, u) => sum + u.damage / (u.cooldown || 1) * materialFactor(t.w, u, gate), 0);

/**
 * Powder kegs for the Gate in the way, bought while the army gathers: one for a timber Gate that would take long to hack, one for each
 * blast a stone Gate needs, each for a Regiment of its own. None with a Ram at hand, nor against a full Garrison without a Catapult.
 */
function buyKegs(t: Think, men: readonly Unit[]) {
  const { w, p, state } = t, { war } = state, rules = rulesOf(t), keg = w.balance.kingdom.keg;
  const smith = t.own.find(u => u.hp > 0 && u.kind === 'gunsmith' && isFinished(u));
  const gate = war.target === undefined ? undefined : shutGate(t, war.target, home(w, p.id).rally);
  if (!smith || !gate || men.some(u => hasUnitFlag(u.kind, 'ram'))) return;
  const gun = men.some(u => hasUnitFlag(u.kind, 'artillery')), timber = unitDefinition(gate.kind).material === 'timber';
  if (!gun && menOn(t, gate) >= w.balance.kingdom.towers.capacity) return;
  if (timber ? hackSeconds(t, men, gate) <= rules.kegWorth : gun) return;
  const have = t.own.filter(u => u.hp > 0 && u.keg);
  const wanted = (timber ? 1 : Math.ceil(gate.hp / (gate.maxHp * keg.stoneShare) - 1e-9)) - have.length;
  // The back rank carries first: men of the front fall in every fight on the way, and their keg with the last of them.
  const carriers = [ATTACK.ranged, ATTACK.melee].filter(index => !have.some(u => u.regiment === index))
    .flatMap(index => men.find(u => u.regiment === index && isFootTroop(u.kind)) ?? []);
  // Half of what a stone Gate needs is wasted: all of them or none.
  if (wanted <= 0 || carriers.length < wanted || p.gold < keg.price.gold * wanted || p.wood < keg.price.wood * wanted || p.ore < keg.price.ore * wanted || kegCostRefusal(w, p.id)) return;
  for (const man of carriers.slice(0, wanted)) act(t, { type: 'buyKeg', building: smith.id, unit: man.id });
  war.limit = Math.max(war.limit, w.time + rules.patience);
}

/**
 * With a keg in the army and the Gate before it, the army waits a little way off and one man at a time takes his keg to the doors, for
 * so long at the most; `busy` with enemies near, the others fight them meanwhile. True while the army is to leave it at that.
 */
function blowWay(t: Think, men: readonly Unit[], hero: Unit | undefined, gate: Unit, at: Point, busy: boolean): boolean {
  const { w, state } = t, { war } = state, rules = rulesOf(t), carriers = men.filter(u => u.keg);
  if (!carriers.length || distance(at, gate) > rules.kegFrom && !carriers.some(u => onKegErrand(t, u))) return false;
  if (war.blow?.gate !== gate.id) { war.blow = { gate: gate.id, until: w.time + rules.kegSeconds }; delete war.aim; }
  if (w.time > war.blow.until) return false;
  war.won = w.time;
  if (!busy) waitAt(t, men, hero, before(t, gate, rules.kegStand));
  if (carriers.some(u => u.kegTarget === gate.id)) return true;
  // The rules take the first of a Regiment's carriers, so he must be the one who has his keg.
  const next = carriers.filter(u => u.keg === 'carried' && t.own.find(o => o.hp > 0 && o.keg && o.regiment === u.regiment) === u)
    .sort((a, b) => distance(a, gate) - distance(b, gate) || a.id - b.id)[0];
  if (next) act(t, { type: 'blowGate', regiment: next.regiment, gate: gate.id });
  return true;
}

/**
 * With men above the Gate in the way and a Catapult to clear them, the others wait out of their reach, for so long at the most.
 */
function holdBack(t: Think, rest: readonly Unit[], hero: Unit | undefined, gate: Unit, busy: boolean): boolean {
  const { w, state } = t, { war } = state, rules = rulesOf(t);
  if (!guarded(t, gate)) return false;
  if (w.time - (war.held ??= w.time) >= rules.clearWait) return false;
  war.won = w.time;
  if (!busy) waitAt(t, rest, hero, before(t, gate, rules.holdOff));
  return true;
}

/** What stands or walks near and is to be dealt with before going on: Carts worth taking, then those who defend. False when there is nothing. */
function takeNear(t: Think, men: readonly Unit[], hero: Unit | undefined, at: Point, own: number): boolean {
  const { w, state } = t, { war } = state, rules = rulesOf(t), foes = foesOf(t), last = war.aim;
  // Under a Keep that shoots every minute counts: there its buildings come before all but those next to the army and a real defence.
  const hurry = war.phase === 'fight' && foes.buildings.some(u => u.team === war.target && hasUnitFlag(u.kind, 'keep')), { hunt, notice } = hurry ? rules.inTown : rules;
  // On the march it turns aside for a while only, unless they are many: an army led about by a few men never arrives.
  const late = war.phase === 'march' && lateWar(t) && w.time > (war.aside ?? Infinity);
  const defenders = near(foes.soldiers, at, rules.meet), force = strength(w, defenders);
  if (defenders.length && force >= own * (late ? rules.many : notice)) {
    const nearest = [...defenders].sort((a, b) => distance(a, at) - distance(b, at) || a.id - b.id)[0];
    aim(t, men, hero, 'advance', middleOf(near(defenders, nearest, 12)));
    return true;
  }
  if (late) return false;
  const tired = (u: Unit) => last?.id === u.id && w.time - last.since > rules.chase;
  const worth = near(foes.workers, at, hunt).filter(u => (u.carrying || hasUnitFlag(u.kind, 'caravan') || isBuilderKind(u.kind)) && !tired(u) && !behindWall(t, at, u));
  // One already chosen is seen through; one that got away is let go for this leg.
  const victim = worth.find(u => u.id === last?.id) ?? (last?.id !== undefined && w.time - last.since > rules.chase && foes.workers.some(u => u.id === last.id) ? undefined : worth.sort((a, b) => distance(a, at) - distance(b, at) || a.id - b.id)[0]);
  if (!victim) return false;
  const fast = men.filter(u => u.regiment !== ATTACK.siege);
  aim(t, fast.length ? fast : men, hero, 'attack', victim, victim.id);
  return true;
}

/** What the Catapults throw at before anything else: a manned Tower or gatehouse in reach, then, while the Keep is shut off, a Tower of the Gate in the way. */
function gunMark(t: Think, at: Point): Unit | undefined {
  const { war } = t.state, rules = rulesOf(t), foes = foesOf(t), theirs = foes.buildings.filter(u => u.team === war.target && isDefence(u) && !u.forced);
  const pick = (list: Unit[]) => list.find(u => u.id === war.guns?.id) ?? list.sort((a, b) => distance(a, at) - distance(b, at) || a.id - b.id)[0];
  const inReach = theirs.filter(u => distance(u, at) <= rules.gunReach);
  const manned = inReach.filter(u => takesMen(u) && foes.manned.has(u.id));
  if (manned.length) return pick(manned);
  const keep = keepOfSeat(t, war.target!), gate = theirs.filter(isGate).sort((a, b) => distance(a, at) - distance(b, at) || a.id - b.id)[0];
  if (!gate || !keep || !behindWall(t, at, keep)) return undefined;
  return pick(inReach.filter(u => isTower(u) && distance(u, gate) <= rules.gateTower));
}
/** Orders the Catapults at their own mark, again only when it is another one or long ago; with none they go with the army again. */
function aimGuns(t: Think, guns: readonly Unit[], mark: Unit | undefined) {
  const { war } = t.state, rules = rulesOf(t), last = war.guns, { time } = t.w;
  if (!mark) { if (last) { delete war.guns; delete war.aim; } return; }
  if (last && last.id === mark.id && time - last.at < rules.again) return;
  if (orderMen(t, guns, undefined, 'attack', mark, mark.id)) war.guns = { id: mark.id, point: { x: mark.x, z: mark.z }, at: time, since: last && last.id === mark.id ? last.since : time };
}

/** The building to break next: the Keep, with which the seat falls. Only shut off by walls these men cannot open does what is near and open come first, producers before the rest. */
function nextBuilding(t: Think, at: Point, men: readonly Unit[]): Unit | undefined {
  const { war } = t.state, rules = rulesOf(t), open = !lacks(t, war.target!, men), centre = centreOf(t, war.target!), keep = keepOfSeat(t, war.target!);
  if (keep && (open || !behindWall(t, at, keep))) return keep;
  let best: Unit | undefined, least = Infinity;
  for (const u of foesOf(t).buildings) {
    if (isDefence(u) || (u.team === war.target ? distance(u, centre) > rules.town && distance(u, at) > rules.meet : distance(u, at) > rules.meet)) continue;
    const kind = kingdomBuildings().find(b => b.kind === u.kind), shut = behindWall(t, at, u);
    const rank = hasUnitFlag(u.kind, 'keep') ? rules.rank.shutKeep : kind?.makes ? rules.rank.producer : kind?.trains ? rules.rank.troops : rules.rank.other;
    const score = distance(u, at) + rank + (shut ? open ? rules.rank.shut : rules.rank.noWay : 0) - (u.id === war.aim?.id ? rules.rank.same : 0);
    if (score < least) { least = score; best = u; }
  }
  return best;
}

/** Too weak for what is in sight there, or hardly anything left of it. */
function beaten(t: Think, at: Point, own: number, men: readonly Unit[]): boolean {
  const { w, state } = t, { war } = state, rules = rulesOf(t), foes = foesOf(t);
  const keep = foes.buildings.some(u => hasUnitFlag(u.kind, 'keep') && isFinished(u) && foes.seen.has(u.id) && distance(u, at) <= rules.meet) ? rules.keepWorth : 0;
  const against = strength(w, near(foes.soldiers, at, rules.look));
  const weak = against > 0 && own < (against + keep) * rules.retreat || own < war.start * rules.spent && against + keep > own * rules.retreat || !men.length;
  war.weak = weak ? war.weak + 1 : 0;
  return war.weak >= rules.sure || !men.length;
}

/**
 * The enemy's Keep when the army can break it before those in sight there have broken the army: with it the whole seat falls, so
 * that is worth more than any fight for the town. Half the army's blows are counted, because it melts meanwhile; more of them late.
 */
function keepToStorm(t: Think, men: readonly Unit[], hero: Unit | undefined, at: Point): Unit | undefined {
  const { w, state } = t, rules = rulesOf(t), foes = foesOf(t), keep = keepOfSeat(t, state.war.target!);
  if (!keep) return undefined;
  const walls = behindWall(t, at, keep), army = [...near(men, at, rules.body), ...hero && distance(hero, at) <= rules.body ? [hero] : []];
  if (!army.length || walls && lacks(t, state.war.target!, army)) return undefined;
  const against = w.balance.attackModifiers.normal as Record<string, Record<string, number>>, blows = (u: Unit) => u.damage / (u.cooldown || 1);
  const ours = army.reduce((sum, u) => sum + blows(u) * (against[u.kind]?.[keep.kind] ?? 1) * materialFactor(w, u, keep), 0), health = army.reduce((sum, u) => sum + (isSiegeEngine(u.kind) ? 0 : u.hp), 0);
  const theirs = blows(keep) + foes.soldiers.filter(u => !isSiegeEngine(u.kind)).filter(u => distance(u, keep) <= rules.look || distance(u, at) <= rules.look).reduce((sum, u) => sum + blows(u), 0);
  const foot = army.filter(u => !isSiegeEngine(u.kind)), way = foot.length ? seconds(t, foot, Math.max(0, distance(at, keep) - rules.together)) : 0;
  // One that falls in seconds is worth the army.
  if (lateWar(t) && keep.hp / ours <= rules.quickStorm) return keep;
  return health / theirs >= (lateWar(t) ? rules.lateStorm : 2) * keep.hp / ours + way / 2 + (walls ? rules.breach : 0) ? keep : undefined;
}

function stepFight(t: Think) {
  const { w, state } = t, { war } = state, rules = rulesOf(t), { men, hero, at, own } = field(t), target = war.target!;
  // Catapults have marks of their own. Where only they can open the way, the rest wait a while for them to set up.
  const guns = men.filter(u => hasUnitFlag(u.kind, 'artillery')), foot = men.filter(u => !guns.includes(u)), keep = keepOfSeat(t, target);
  const waiting = !!keep && guns.length > 0 && !guns.some(u => u.setUp === 'set-up') && w.time - war.since < rules.setUpWait && !!lacks(t, target, withHero(foot, hero));
  const mark = guns.length ? gunMark(t, at) ?? (waiting ? keep : undefined) : undefined, rest = mark ? foot : men;
  aimGuns(t, guns, mark);
  // The Gate still between the army and his town; a man already on his way to it with a keg keeps it in mind wherever the army drifts.
  const errand = men.find(u => onKegErrand(t, u));
  const gate = errand || behindWall(t, at, keep ?? centreOf(t, target)) ? shutGate(t, target, errand ? foesOf(t).buildings.find(u => u.id === errand.kegTarget) ?? at : at) : undefined;
  const atGate = !!gate && w.time <= war.limit && (!!errand || guns.length > 0 && guarded(t, gate) && w.time - (war.held ?? w.time) < rules.clearWait ||
    foot.some(u => u.keg) && distance(at, gate) <= rules.kegFrom && !(war.blow?.gate === gate.id && w.time > war.blow.until));
  const storm = !waiting && !atGate && w.time <= war.limit ? keepToStorm(t, men, hero, at) : undefined;
  if (storm) { war.weak = 0; war.won = w.time; aim(t, rest, hero, 'attack', storm, storm.id); return; }
  if (beaten(t, at, own, men)) return goHome(t, true);
  // Anything that stood here and has lost health since the last look is something won.
  const standing = near(foesOf(t).buildings, at, rules.town).reduce((sum, u) => sum + u.hp, 0);
  if (standing < war.standing - 1) war.won = w.time;
  war.standing = standing;
  // An engine still coming up is not a standstill: a Ram rolls far behind the rest. The fight's own limit holds all the same.
  if (men.some(u => isSiegeEngine(u.kind) && distance(u, at) > rules.together)) war.won = w.time;
  if (w.time > war.limit || w.time - war.won > rules.stuck) return goHome(t, true);
  if (!enemySeats(t).includes(target)) return onward(t, men, at, own);
  if (gate && atGate) {
    // Those without a keg's errand fight what is near; the errand goes on beside that.
    const busy = takeNear(t, rest, hero, at, own);
    if (guns.length && holdBack(t, rest, hero, gate, busy) || blowWay(t, rest, hero, gate, at, busy) || busy) return;
  }
  // His Keep is what matters: not seen yet, they go to where it stands, and fight on the way there.
  if (!keep) { aim(t, rest, hero, 'advance', centreOf(t, target)); return; }
  if (takeNear(t, rest, hero, at, own) || waiting) return;
  const building = nextBuilding(t, at, withHero(men, hero));
  if (building) aim(t, rest, hero, 'attack', building, building.id);
}

/** The town is broken: on to the next while the army is strong, to a start where no town is known yet if need be; else home. */
function onward(t: Think, men: readonly Unit[], at: Point, own: number) {
  const { war } = t.state, rules = rulesOf(t), before = war.target;
  if (before !== undefined) { delete war.failed[before]; delete war.need[before]; t.state.scouted[before] = t.w.time; }
  const seat = own >= war.start * rules.goOn && men.length >= rules.fewest ? chooseSeat(t, at) ?? chooseSeat(t, at, true) : undefined;
  // Late the others have full towns: what is left of the army goes home and comes back whole, unless it is enough as it is.
  if (seat === undefined || seat === before || lateWar(t) && own < knownStrength(t, seat)) return goHome(t, false);
  takeOn(t, seat);
  enter(t, 'plan', rules.planSeconds);
}

/** One think of the war. `danger`: those at home have an enemy to meet. */
export function stepWar(t: Think, danger: boolean) {
  stepPhase(t, danger);
  trailKegs(t);
}
function stepPhase(t: Think, danger: boolean) {
  const { w, p, state } = t, { war } = state, rules = rulesOf(t), at = home(w, p.id);
  if (war.phase === 'home') {
    const left = armyMen(t);
    if (left.length) bringHome(t, left);
    if (danger || !finishedKeep(t) || !ready(t)) return;
    // Nobody found after a long time: the nearest start is as good a guess as any.
    const seat = chooseSeat(t, at.rally) ?? (w.time - Math.max(plansOf(t).first, war.next) > rules.patience ? chooseSeat(t, at.rally, true) : undefined);
    if (seat === undefined) return;
    takeOn(t, seat);
    enter(t, 'plan', rules.planSeconds);
    return;
  }
  if (war.phase === 'plan') {
    const out = armyMen(t), from = out.length ? bodyOf(out, rules.body).at : at.rally, to = centreOf(t, war.target!);
    if (danger && !out.length) return enter(t, 'home');
    war.way = layWay(t, from, to, rules.before); war.leg = 0;
    if (out.length) { enter(t, 'march', marchLimit(t, out)); const { men, hero, at: here } = field(t); march(t, men, hero, here); return; }
    // The first leg ends outside the ring: there they gather.
    while (war.way.length > 1 && distance(war.way[0], at.base) < rules.gatherAt) war.way.shift();
    const men = bound(t, levy(t));
    if (men.length < rules.fewest) return enter(t, 'home');
    intoArmy(t, men);
    enter(t, 'gather', seconds(t, men, distance(at.rally, war.way[0])) * rules.slack + rules.gatherSeconds);
    // Told off now, sent at the next think: each takes its time.
    war.legLimit = 0;
    return;
  }
  if (war.phase === 'return') {
    const men = armyMen(t);
    // Enough have been trained meanwhile for the next attack: those still on their way belong to the town from now on.
    if (w.time >= war.next && !danger && levy(t).length >= Math.max(plansOf(t).size, 2 * men.length)) {
      handOver(t, men);
      if (!armyMen(t).length) { war.next = w.time; enter(t, 'home'); return; }
    }
    if (!men.length || w.time > war.limit || men.every(u => distance(u, at.rally) <= rules.backWithin)) { war.next = w.time + plansOf(t).rest; enter(t, 'home'); return; }
    if (men.some(u => distance(u.goal, at.rally) > rules.backWithin)) orderMen(t, men, undefined, 'move', at.rally);
    return;
  }
  if (keepInDanger(t)) return goHome(t, false);
  delete war.chase;
  const { men, hero, at: here, own } = field(t);
  if (!men.length) return goHome(t, true);
  if (war.phase === 'gather') {
    if (danger) { war.limit = Math.max(war.limit, w.time + rules.legSeconds); delete war.aim; war.legLimit = 0; return; }
    buyKegs(t, men);
    if (war.legLimit === 0) march(t, men, hero, here);
    if ((!together(t, men, war.way[0]) || men.some(u => u.keg === 'fetching')) && w.time < war.limit) return;
    if (men.length < rules.fewest) return goHome(t, false);
    war.attacks++;
    war.start = own; war.leg = Math.min(1, war.way.length - 1); war.aside = w.time + rules.asideSeconds;
    enter(t, 'march', marchLimit(t, men));
    march(t, men, hero, here);
    return;
  }
  if (war.phase === 'march') {
    // His Keep within reach is worth more than the fight before it.
    const storm = distance(here, centreOf(t, war.target!)) <= rules.town && !!keepToStorm(t, men, hero, here);
    if (!storm && beaten(t, here, own, men)) return goHome(t, true);
    if (!enemySeats(t).includes(war.target!)) return onward(t, men, here, own);
    const last = war.leg >= war.way.length - 1;
    const arrived = storm || last && together(t, men, war.way[war.leg]) || w.time > war.limit || foesOf(t).buildings.some(u => u.team === war.target && !isDefence(u) && distance(u, here) <= rules.arrive);
    if (arrived || last && w.time > war.legLimit) {
      war.won = w.time; war.standing = 0;
      enter(t, 'fight', rules.fightSeconds);
      return stepFight(t);
    }
    if (takeNear(t, men, hero, here, own)) return;
    // Back on the way after a fight, or on to the next leg when all have come up.
    if (war.aim) { march(t, men, hero, here); return; }
    if (together(t, men, war.way[war.leg]) || w.time > war.legLimit) { if (!last) { war.leg++; war.aside = w.time + rules.asideSeconds; } march(t, men, hero, here); }
    return;
  }
  stepFight(t);
}
