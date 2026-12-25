import { distance, home, type Point, type Unit } from '../../core';
import { hasUnitFlag, isSiegeEngine, isWorkerKind } from '../../units';
import { kingdomBuildings } from '../buildings';
import { heroOf, type Think } from './act';
import { bodyOf, centreOf, enemySeats, foesOf, middleOf, near, roundTo, startOf, strength, townOf } from './foes';
import { armyMen, bringHome, freeHero, homeMen, intoParty, orderMen, partyMen, steady } from './groups';
import type { PartyState } from './state';

/**
 * The one small party a seat has out beside its army: scouts who look for the enemies' towns, raiders who take Carts and Caravans on
 * their roads, or an escort for its own. It runs from what is stronger and comes home after a set time.
 */

const rulesOf = (t: Think) => t.w.balance.kingdom.ai.party;
const plansOf = (t: Think) => t.w.balance.kingdom.ai.difficulty[t.p.difficulty];

/** Knights, else (or with too few of them) footmen; undefined when the town cannot spare them. */
function pick(t: Think, count: number): Unit[] | undefined {
  const men = steady(t, homeMen(t)).filter(u => u.range <= 5 && !isSiegeEngine(u.kind));
  if (homeMen(t).length < count + plansOf(t).attack.guard) return undefined;
  const riders = men.filter(u => hasUnitFlag(u.kind, 'cavalry'));
  const chosen = riders.length >= count ? riders : men.filter(u => !riders.includes(u));
  return chosen.length >= count ? chosen.slice(0, count) : undefined;
}
function send(t: Think, party: PartyState, men?: readonly Unit[]) {
  if (men) intoParty(t, men);
  t.state.party = party;
}

/** Where a start is looked at from: near enough to see the town, out of reach of its Keep. */
function lookout(t: Think, seat: number): Point {
  const to = startOf(t.w, seat), from = home(t.w, t.p.id).rally, away = distance(to, from) || 1, off = Math.min(1, rulesOf(t).lookFrom / away);
  return { x: to.x + (from.x - to.x) * off, z: to.z + (from.z - to.z) * off };
}
const travel = (t: Think, from: Point, to: Point, speed: number) => distance(from, to) / speed * 1.6 + rulesOf(t).stay;

function sendScouts(t: Think): boolean {
  const { w, state, p } = t, rules = rulesOf(t), plan = plansOf(t).attack;
  if (w.time < plan.first - rules.scoutLead || (state.partyAt.scout ?? 0) > w.time || enemySeats(t).some(seat => townOf(t, seat).length)) return false;
  const at = home(w, p.id).rally;
  // The nearest, but of two about as far the next in the round, as the war chooses.
  const { perMetres, perTurn } = w.balance.kingdom.ai.war, far = (seat: number) => distance(startOf(w, seat), at) / perMetres + roundTo(t, seat) * perTurn;
  const seat = enemySeats(t).sort((a, b) => (state.scouted[a] ?? -1) - (state.scouted[b] ?? -1) || far(a) - far(b))[0];
  if (seat === undefined) return false;
  const riders = pick(t, rules.scouts), mounted = riders?.every(u => hasUnitFlag(u.kind, 'cavalry')), hero = freeHero(t), point = lookout(t, seat);
  if (!mounted && !hero) return false;
  const speed = mounted ? riders![0].speed : hero!.speed;
  send(t, { task: 'scout', ...!mounted && { hero: true }, point, seat, limit: w.time + travel(t, at, point, speed) }, mounted ? riders : undefined);
  return true;
}

/** An escort for one of the Carts or Caravans of the building that lost one lately. */
function sendEscort(t: Think): boolean {
  const { w, state } = t, rules = rulesOf(t), { robbed } = state;
  if (!robbed || w.time - robbed.at > rules.escortFor || (state.partyAt.escort ?? 0) > w.time) return false;
  const charge = t.own.find(u => u.hp > 0 && (u.producer ?? u.market) === robbed.from && !u.haulUntil), men = charge && pick(t, rules.escort);
  if (!charge || !men) return false;
  send(t, { task: 'escort', charge: charge.id, point: { x: charge.x, z: charge.z }, limit: w.time + rules.escortSeconds }, men);
  return true;
}

/** Raiders go for a Cart or Caravan in sight, else wait at a known mine, or on the merchant's side of a known town. */
function sendRaid(t: Think): boolean {
  const { w, p, state } = t, rules = rulesOf(t), plan = plansOf(t).raid;
  if (p.tier < 2 || w.time < plan.from || (state.partyAt.raid ??= plan.from) > w.time) return false;
  const at = home(w, p.id).rally, foes = foesOf(t), makers = new Set<string>(kingdomBuildings().filter(b => b.makes).map(b => b.kind));
  const nearest = (list: readonly Unit[]) => [...list].sort((a, b) => distance(a, at) - distance(b, at) || a.id - b.id)[0];
  const prey = nearest(foes.workers.filter(u => u.carrying)), mine = nearest(foes.buildings.filter(u => makers.has(u.kind)));
  let point: Point | undefined = prey;
  if (!point && mine) {
    // Beside the road from the mine to the Keep.
    const keep = centreOf(t, mine.team), away = distance(mine, keep) || 1, along = Math.min(0.4, 24 / away);
    point = { x: mine.x + (keep.x - mine.x) * along, z: mine.z + (keep.z - mine.z) * along };
  }
  const town = enemySeats(t).filter(seat => townOf(t, seat).length).sort((a, b) => roundTo(t, a) - roundTo(t, b))[0];
  if (!point && town !== undefined) point = middleOf([w.map.merchant, centreOf(t, town)]);
  if (!point) return false;
  const men = pick(t, plan.size);
  if (!men) { state.partyAt.raid = w.time + rules.again; return false; }
  send(t, { task: 'raid', point: { x: point.x, z: point.z }, limit: w.time + travel(t, at, point, men[0].speed) + rules.raidSeconds }, men);
  return true;
}

function finish(t: Think) {
  const { w, state } = t, party = state.party!, plan = plansOf(t).raid;
  state.partyAt[party.task] = w.time + (party.task === 'raid' ? plan.every : rulesOf(t).again);
  if (party.seat !== undefined) state.scouted[party.seat] = w.time;
  delete state.party;
  const at = home(w, t.p.id);
  if (party.hero) { const hero = heroOf(t); if (hero) orderMen(t, [], hero, 'move', at.heroSpawn); }
  else { const men = partyMen(t); if (men.length) orderMen(t, men, undefined, 'move', at.rally); }
}

function stepOut(t: Think, party: PartyState) {
  const { w } = t, rules = rulesOf(t), men = party.hero ? [heroOf(t)].filter(u => u !== undefined) : partyMen(t);
  if (!men.length || w.time > party.limit) return finish(t);
  const hero = party.hero ? men[0] : undefined, { at } = bodyOf(men, 40), foes = foesOf(t);
  const go = (order: 'move' | 'advance' | 'attack', point: Point, id?: number) => {
    const last = party.aim;
    if (last && last.id === id && distance(last.point, point) <= 6 && w.time - last.at < rules.reorder) return;
    if (orderMen(t, hero ? [] : men, hero, order, point, id)) party.aim = { id, point: { x: point.x, z: point.z }, at: w.time, since: last && last.id === id ? last.since : w.time };
  };
  const threat = strength(w, near(foes.soldiers, at, rules.fear));
  if (party.task === 'escort') {
    if (!t.own.some(u => u.id === party.charge && u.hp > 0)) return finish(t);
    if (!party.aim && orderMen(t, men, undefined, 'follow', party.point, party.charge)) party.aim = { id: party.charge, point: party.point, at: w.time, since: w.time };
    return;
  }
  if (threat > strength(w, men) * rules.dare) return finish(t);
  if (party.task === 'scout') {
    // What it came for is seen, or there is nothing to see.
    if (foes.buildings.some(u => u.team === party.seat && foes.seen.has(u.id)) && distance(at, party.point) <= rules.seenFrom || distance(at, party.point) <= 6) return finish(t);
    return go('move', party.point);
  }
  const prey = near(foes.workers, at, rules.hunt).filter(u => isWorkerKind(u.kind) && !(party.aim?.id === u.id && w.time - party.aim.since > rules.chase))
    .sort((a, b) => Number(!a.carrying) - Number(!b.carrying) || distance(a, at) - distance(b, at) || a.id - b.id);
  const chosen = prey.find(u => u.id === party.aim?.id) ?? prey[0];
  if (chosen) return go('attack', chosen, chosen.id);
  // On the way they do not stop to fight; there they wait for what comes by.
  go(distance(at, party.point) > 15 ? 'move' : 'advance', party.point);
}

export function stepParty(t: Think, danger: boolean) {
  const { state } = t;
  if (state.party) { stepOut(t, state.party); return; }
  const left = partyMen(t);
  if (left.length) { bringHome(t, left); return; }
  if (danger || state.war.phase === 'gather' || state.war.phase === 'plan') return;
  if (armyMen(t).length === 0 && sendScouts(t)) return;
  if (sendEscort(t)) return;
  sendRaid(t);
}
