import { distance, home, route, type Point, type Unit } from '../../core';
import { hasUnitFlag, isBuilderKind, isSiegeEngine, isTroopDefinition } from '../../units';
import { isFinished, kingdomBuildings } from '../buildings';
import { isDefence, isTower } from '../defences';
import { troopCap } from '../troops';
import { finishedKeep, type Think } from './act';
import { keepInDanger } from './defend';
import { behindWall, bodyOf, centreOf, enemySeats, foesOf, knownStrength, lateWar, middleOf, near, roundTo, startOf, strength, townOf, walledIn } from './foes';
import { buildingWear } from '../long-war';
import { armyHero, armyMen, bringHome, freeHero, handOver, homeMen, intoArmy, orderMen, routs, steady, ATTACK } from './groups';
import type { WarPhase } from './state';

/**
 * The computer player's attacks (ADR 0016): an army of a set size gathers outside the Gate, goes to one enemy's town in one body,
 * breaks it, and comes home when it is done or too weak. Every phase ends by a time limit, and each attack is larger than the last.
 */

const rulesOf = (t: Think) => t.w.balance.kingdom.ai.war;
const plansOf = (t: Think) => t.w.balance.kingdom.ai.difficulty[t.p.difficulty].attack;

function enter(t: Think, phase: WarPhase, seconds = Infinity) {
  const { war } = t.state;
  war.phase = phase; war.since = t.w.time; war.limit = t.w.time + seconds; war.weak = 0;
  delete war.aim;
}
/** The army that is out: its steady men and the hero, where most of them are, and how strong they are there. */
function field(t: Think) {
  const men = armyMen(t), hero = armyHero(t);
  const { at, men: there } = men.length ? bodyOf(men, rulesOf(t).body) : { at: hero ?? home(t.w, t.p.id).rally, men: [] };
  const own = strength(t.w, [...steady(t, there), ...hero && distance(hero, at) <= rulesOf(t).body ? [hero] : []]);
  return { men, hero, at, own };
}
const seconds = (t: Think, men: readonly Unit[], metres: number) => metres / Math.min(...men.map(u => u.speed || 1), 5);
const siegeIn = (men: readonly Unit[]) => men.some(u => isSiegeEngine(u.kind));

/**
 * The enemy to go for: known, near and weak, the same one for a while, and not one who has just thrown it back; of two alike the next
 * in the round, so that not everybody goes for the same. */
export function chooseSeat(t: Think, from: Point, any = false): number | undefined {
  const { war } = t.state, rules = rulesOf(t), engines = siegeIn(homeMen(t)) || siegeIn(armyMen(t));
  let best: number | undefined, least = Infinity;
  for (const seat of enemySeats(t)) {
    const town = townOf(t, seat);
    if (!town.length && !any) continue;
    const towers = foesOf(t).buildings.filter(u => u.team === seat && isTower(u)).length;
    const score = distance(from, centreOf(t, seat)) / rules.perMetres + knownStrength(t, seat) * rules.perStrength + towers + town.length * rules.perBuilding +
      Math.min(war.failed[seat] ?? 0, rules.failures) * rules.perFailure + roundTo(t, seat) * rules.perTurn + (walledIn(t, seat) && !engines ? rules.walled : 0) - (seat === war.chase?.seat && t.w.time <= war.chase.until ? rules.same : 0) - (seat === war.target && t.w.time - war.chosen < rules.keepTo ? rules.same : 0);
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
  const { rally } = home(t.w, t.p.id), men = steady(t, homeMen(t)).filter(u => distance(u, rally) <= rulesOf(t).homeWithin), guard = lateWar(t) && enemySeats(t).length < 2 ? 0 : plansOf(t).guard, stays = (u: Unit) => u.range > 5 && !isSiegeEngine(u.kind) ? 0 : isSiegeEngine(u.kind) ? 2 : 1;
  const home_ = [...men].sort((a, b) => stays(a) - stays(b) || b.id - a.id).slice(0, guard);
  return men.filter(u => !home_.includes(u));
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
    if (walledIn(t, foe) && !siegeIn(men) && long <= rules.fullPatience) return false;
    // Even an empty town has its Keep, and a hero may be there; one that has thrown it back wants more each time.
    const foes = knownStrength(t, foe) + rules.keepWorth * (1 + (war.failed[foe] ?? 0));
    return all >= most - 3 || men.length >= most * rules.half && force >= foes * rules.stronger || long > rules.fullPatience && force >= foes;
  }
  if (chase && men.length >= plan.size * rules.least) return true;
  if (men.length < (waited > rules.patience ? Math.max(rules.fewest, wanted * rules.least) : wanted)) return false;
  const force = strength(w, [...men, ...hero ? [hero] : []]), foe = chooseSeat(t, home(w, p.id).rally);
  // Thrown back before, it waits to be stronger, but not when the town feeds no more than it has.
  if (waited > rules.patience) return waited > 2 * rules.patience || all >= most - 2 || foe === undefined || force >= (war.need[foe] ?? 0) * rules.least;
  // With the hero, and with engines against walls, unless they take too long to come.
  if (!hero) return false;
  if (foe === undefined) return false;
  if (walledIn(t, foe) && !siegeIn(men) && t.own.some(u => isFinished(u) && kingdomBuildings().some(b => b.kind === u.kind && b.trains?.some(entry => isSiegeEngine(entry.kind) && (entry.tier ?? 1) <= p.tier)))) return false;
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
  const part = men.filter(u => u.regiment === index);
  return !part.length || index !== ATTACK.siege && part.length <= men.length * rulesOf(t).few || routs(t, index) || distance(middleOf(part), to) <= rulesOf(t).together || near(part, to, rulesOf(t).together).length >= part.length * rulesOf(t).most;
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
  // It runs only from what is stronger than it; past anything less it walks, and fights what stands in its way.
  if (men.length || hero) orderMen(t, men, hero, strength(w, near(foesOf(t).soldiers, at, rules.look)) > own ? 'retreat' : 'move', rally);
  war.next = w.time + plan.rest;
  enter(t, 'return', men.length ? seconds(t, men, distance(at, rally) * 1.5) + 30 : 0);
}

/** Orders the army at something, again only when it is something else, somewhere else, or long ago. */
function aim(t: Think, men: readonly Unit[], hero: Unit | undefined, order: 'advance' | 'attack', point: Point, id?: number) {
  const { war } = t.state, rules = rulesOf(t), last = war.aim, { time } = t.w;
  if (last && last.id === id && distance(last.point, point) <= rules.moved && time - last.at < rules.again) return;
  if (!orderMen(t, men, hero, order, point, id)) return;
  war.aim = { id, point: { x: point.x, z: point.z }, at: time, since: last && last.id === id ? last.since : time };
}

/** What stands or walks near and is to be dealt with before going on: Carts worth taking, then those who defend. False when there is nothing. */
function takeNear(t: Think, men: readonly Unit[], hero: Unit | undefined, at: Point, own: number): boolean {
  const { w, state } = t, { war } = state, rules = rulesOf(t), foes = foesOf(t), last = war.aim;
  // Under a Keep that shoots every minute counts: there its buildings come before all but those next to the army and a real defence.
  const hurry = war.phase === 'fight' && foes.buildings.some(u => u.team === war.target && hasUnitFlag(u.kind, 'keep')), { hunt, notice } = hurry ? rules.inTown : rules;
  // On the march it turns aside for a while only, unless they are many: an army led about by a few men never arrives.
  const late = war.phase === 'march' && lateWar(t) && w.time > (war.aside ?? Infinity);
  const defenders = near(foes.soldiers, at, rules.meet), force = strength(w, defenders);
  if (force >= own * (late ? rules.many : notice)) {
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

/** The building to break next: what is near and open first, producers before the rest, the Keep as soon as it is open, else last. */
function nextBuilding(t: Think, at: Point, men: readonly Unit[]): Unit | undefined {
  const { war } = t.state, rules = rulesOf(t), engines = siegeIn(men), centre = centreOf(t, war.target!);
  let best: Unit | undefined, least = Infinity;
  for (const u of foesOf(t).buildings) {
    if (isDefence(u) || (u.team === war.target ? distance(u, centre) > rules.town && distance(u, at) > rules.meet : distance(u, at) > rules.meet)) continue;
    const kind = kingdomBuildings().find(b => b.kind === u.kind), shut = behindWall(t, at, u);
    const rank = hasUnitFlag(u.kind, 'keep') ? shut ? rules.rank.shutKeep : rules.rank.keep : kind?.makes ? rules.rank.producer : kind?.trains ? rules.rank.troops : rules.rank.other;
    const score = distance(u, at) + rank + (shut ? engines ? rules.rank.shut : rules.rank.noWay : 0) - (u.id === war.aim?.id ? rules.rank.same : 0);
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
 * The enemy's Keep when the army can break it before those in sight there have broken the army: without it nobody trains any more, so
 * that is worth more than any fight for the town. Half the army's blows are counted, because it melts meanwhile; more of them late.
 */
function keepToStorm(t: Think, men: readonly Unit[], hero: Unit | undefined, at: Point): Unit | undefined {
  const { w, state } = t, rules = rulesOf(t), foes = foesOf(t), keep = foes.buildings.find(u => u.team === state.war.target && hasUnitFlag(u.kind, 'keep'));
  if (!keep) return undefined;
  const walls = behindWall(t, at, keep), army = [...near(steady(t, men), at, rules.body), ...hero && distance(hero, at) <= rules.body ? [hero] : []];
  if (!army.length || walls && !siegeIn(army)) return undefined;
  const against = w.balance.attackModifiers.normal as Record<string, Record<string, number>>, blows = (u: Unit) => u.damage / (u.cooldown || 1);
  const ours = army.reduce((sum, u) => sum + blows(u) * (against[u.kind]?.[keep.kind] ?? 1), 0) * buildingWear(w), health = army.reduce((sum, u) => sum + u.hp, 0);
  const theirs = blows(keep) + foes.soldiers.filter(u => distance(u, keep) <= rules.look || distance(u, at) <= rules.look).reduce((sum, u) => sum + blows(u), 0);
  const foot = army.filter(u => !isSiegeEngine(u.kind)), way = foot.length ? seconds(t, foot, Math.max(0, distance(at, keep) - rules.together)) : 0;
  // Worn by a long war it falls in seconds: then it is worth the army.
  if (lateWar(t) && keep.hp / ours <= rules.quickStorm && army.length >= rules.fewest) return keep;
  return health / theirs >= (lateWar(t) ? rules.lateStorm : 2) * keep.hp / ours + way / 2 + (walls ? rules.breach / buildingWear(w) : 0) ? keep : undefined;
}

function stepFight(t: Think) {
  const { w, state } = t, { war } = state, rules = rulesOf(t), { men, hero, at, own } = field(t), target = war.target!;
  const storm = w.time <= war.limit ? keepToStorm(t, men, hero, at) : undefined;
  if (storm) { war.weak = 0; war.won = w.time; aim(t, men, hero, 'attack', storm, storm.id); return; }
  if (beaten(t, at, own, men)) return goHome(t, true);
  // Anything that stood here and has lost health since the last look is something won.
  const standing = near(foesOf(t).buildings, at, rules.town).reduce((sum, u) => sum + u.hp, 0);
  if (standing < war.standing - 1) war.won = w.time;
  war.standing = standing;
  if (w.time > war.limit || w.time - war.won > rules.stuck) return goHome(t, true);
  if (!enemySeats(t).includes(target)) return onward(t, men, at, own);
  // Late his Keep is what matters: not seen yet, it is looked for where he started, and they fight on the way there.
  const begun = startOf(w, target);
  if (lateWar(t) && men.length >= rules.fewest && distance(at, begun) > rules.together && !foesOf(t).buildings.some(u => u.team === target && hasUnitFlag(u.kind, 'keep'))) { aim(t, men, hero, 'advance', begun); return; }
  if (takeNear(t, men, hero, at, own)) return;
  const building = nextBuilding(t, at, men);
  if (building) { aim(t, men, hero, 'attack', building, building.id); return; }
  // Nothing known stands any more, and he is not out: his start is looked at, then the mines and woods, those near it first. He may have
  // built his Keep anew at any of them.
  const start = startOf(w, target), places: Point[] = [start, ...[...w.kingdom!.deposits, ...w.kingdom!.woods].sort((a, b) => distance(a, start) - distance(b, start) || a.x - b.x || a.z - b.z)];
  const next = places[war.leg];
  if (!next) return onward(t, men, at, own);
  if (distance(at, next) <= rules.together || w.time > war.legLimit) {
    const after = places[++war.leg];
    war.legLimit = w.time + rules.placeSeconds + (after ? seconds(t, men, distance(at, after)) * rules.slack : 0);
    war.won = war.legLimit; delete war.aim;
    return;
  }
  aim(t, men, hero, 'advance', next);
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
    // To a town that has just lost its Keep they go without the slow engines, unless it has walls.
    const quick = t.w.time - (t.state.fell[war.target!] ?? -Infinity) <= rulesOf(t).fellSeconds && !walledIn(t, war.target!), men = levy(t).filter(u => !quick || !isSiegeEngine(u.kind));
    // A Regiment of the last army that still runs takes nobody in.
    if (Object.values(ATTACK).some(index => routs(t, index))) { if (w.time > war.limit) enter(t, 'home'); return; }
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
    if (w.time >= war.next && !danger && !men.some(u => routs(t, u.regiment)) && levy(t).length >= Math.max(plansOf(t).size, 2 * men.length)) {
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
    if (war.legLimit === 0) march(t, men, hero, here);
    if (!together(t, men, war.way[0]) && w.time < war.limit) return;
    if (men.length < rules.fewest) return goHome(t, false);
    war.attacks++;
    war.start = own; war.met = 0; war.leg = Math.min(1, war.way.length - 1); war.aside = w.time + rules.asideSeconds;
    enter(t, 'march', marchLimit(t, men));
    march(t, men, hero, here);
    return;
  }
  if (war.phase === 'march') {
    // His Keep within reach is worth more than the fight before it.
    const storm = distance(here, centreOf(t, war.target!)) <= rules.town && !!keepToStorm(t, men, hero, here);
    if (!storm && beaten(t, here, own, men)) return goHome(t, true);
    if (!enemySeats(t).includes(war.target!)) return onward(t, men, here, own);
    // Late, an army that has lost too much on the way to break the town comes back whole instead.
    if (!storm && lateWar(t) && own < war.start * rules.turnBack && own < knownStrength(t, war.target!) + rules.keepWorth) return goHome(t, false);
    // His men beaten on the way are missing at his home.
    if (lateWar(t)) {
      const force = strength(w, near(foesOf(t).soldiers.filter(u => u.team === war.target), here, rules.look));
      if (war.met && force < war.met * rules.retreat) { t.state.known[war.target!] = { strength: Math.max(0, knownStrength(t, war.target!) - (war.met - force) / 2), at: w.time }; war.met = 0; }
      war.met = Math.max(war.met ?? 0, force);
    }
    const last = war.leg >= war.way.length - 1;
    const arrived = storm || last && together(t, men, war.way[war.leg]) || w.time > war.limit || foesOf(t).buildings.some(u => u.team === war.target && !isDefence(u) && distance(u, here) <= rules.arrive);
    if (arrived || last && w.time > war.legLimit) {
      war.won = w.time; war.standing = 0; war.leg = 0; war.legLimit = w.time + rules.placeSeconds;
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
