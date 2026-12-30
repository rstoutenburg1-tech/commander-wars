import { distance, home, type Resource, type Unit } from '../../core';
import { isTroopDefinition } from '../../units';
import { isFinished } from '../buildings';
import { eatenBy, foodFrom, makesFood } from '../food';
import { fleetOf, resourceMadeBy } from '../goods';
import { isWorkplace, maxWorkers, workersOf } from '../workers';
import { act, builders, canPay, finishedKeep, type Think } from './act';
import { foesOf, near } from './foes';

/**
 * The computer player's workers and food: which places of work have how many builders, how many builders and Farms it wants, and what the
 * army may still grow by before it eats more than is made. It reads only what is its own, and what it sees of enemies near it.
 */

interface Place { unit: Unit; makes: Resource | 'food'; crew: number; have: number; wanted: number }

/** How many workers a producer is to have, as the difficulty says; Carts are hired to match. */
export const crewOf = (t: Think, producer: Unit) => Math.min(maxWorkers(t.w), t.w.balance.kingdom.ai.difficulty[t.p.difficulty].workers[resourceMadeBy(producer.kind)!]);

/**
 * Hires a Cart for each producer whose store is over half full, when there is the wood for it. Not while one of its Carts finds no way or a
 * lost one is still to come, for then more of them would bring home no more.
 */
export function stepCarts(t: Think) {
  const { w, p } = t, rules = w.balance.kingdom.goods;
  for (const producer of t.own) {
    if (producer.hp <= 0 || !resourceMadeBy(producer.kind) || !isFinished(producer) || (producer.store ?? 0) <= rules.limit / 2 || producer.cartsDue?.length || fleetOf(w, producer) >= rules.cartLimit) continue;
    if (t.own.some(u => u.producer === producer.id && u.cartRun?.blocked) || !canPay(p, rules.cartPrice, t.floor)) continue;
    act(t, { type: 'hireCart', building: producer.id });
  }
}

/** What all its own eat in a minute, those in training too. */
const eaten = (t: Think) => t.own.reduce((sum, u) => u.hp <= 0 ? sum : sum + eatenBy(t.w, u.kind) + (u.queue ?? []).reduce((more, kind) => more + eatenBy(t.w, kind), 0), 0);
const troopsOf = (t: Think) => t.own.filter(u => u.hp > 0 && isTroopDefinition(u.kind)).length;
/** The army it raises before it saves for more of a town. */
const leastArmy = (t: Think) => t.w.balance.kingdom.ai.minArmy[t.p.tier - 1] * t.w.balance.kingdom.ai.difficulty[t.p.difficulty].army;
const farmsOf = (t: Think) => t.own.filter(u => u.hp > 0 && isFinished(u) && makesFood(u.kind));
/** The food a minute that is left for more troops, with every Farm worked by those who have a post there. */
export const foodToSpare = (t: Think) => farmsOf(t).reduce((sum, farm) => sum + foodFrom(t.w, workersOf(t.w, farm).length), 0) - eaten(t);

/** The Farms it wants by now: enough for all it has and is training, and for those who come while the next is built. */
export function farmsWanted(t: Think): number {
  const rules = t.w.balance.kingdom.ai.staff;
  return Math.min(t.w.balance.kingdom.ai.difficulty[t.p.difficulty].farms, Math.ceil((eaten(t) + rules.ahead) / foodFrom(t.w, rules.farmCrew)));
}

/**
 * The places in the order they are filled, each named once for every worker: the first gold and wood, food for those there are, more gold,
 * food for an army still to be raised, more wood, the first ore, food for those to come, then the rest. With much wood in stock one worker cuts it. When the stock of food would not last for long without the Farms they come before everything. `urgent`: how many of
 * them are worth a builder's price at once; `raising`: how many with those who feed an army that is still to be raised; `main`: how many are filled before a second builder is kept free below Tier 3.
 */
function fillingOrder(t: Think, places: readonly Place[]): { order: Place[]; urgent: number; raising: number; main: number } {
  const { w, p } = t, rules = w.balance.kingdom.ai.staff, order: Place[] = [], filled = new Map<Place, number>();
  const least = (makes: Place['makes'], upTo: number) => places.filter(place => place.makes === makes && (filled.get(place) ?? 0) < Math.min(upTo, place.crew))
    .sort((a, b) => (filled.get(a) ?? 0) - (filled.get(b) ?? 0) || a.unit.id - b.unit.id)[0];
  const add = (place: Place) => { filled.set(place, (filled.get(place) ?? 0) + 1); order.push(place); };
  const goods = (makes: Resource, upTo: number) => { for (let place = least(makes, upTo); place; place = least(makes, upTo)) add(place); };
  const made = () => places.reduce((sum, place) => place.makes === 'food' ? sum + foodFrom(w, filled.get(place) ?? 0) : sum, 0);
  const feed = (need: number) => { for (let farm = least('food', Infinity); farm && made() < need; farm = least('food', Infinity)) add(farm); };
  const much = p.wood >= rules.muchWood[p.tier - 1], need = eaten(t);
  if ((p.food ?? 0) * 60 < need * rules.shortSeconds) feed(need);
  const wood = (upTo: number) => { const mill = least('wood', 1); if (!much) goods('wood', upTo); else if (mill && !order.some(place => place.makes === 'wood')) add(mill); };
  // Hungry with too few Farms and no timber for another: timber first, or nothing gets better.
  if ((p.food ?? 0) * 60 < need * rules.shortSeconds && made() < need && p.wood < w.balance.kingdom.buildings.farm.cost.wood) wood(1);
  goods('gold', 1); wood(1);
  feed(need);
  goods('gold', 2);
  const urgent = order.length;
  if (troopsOf(t) < leastArmy(t)) feed(need + rules.ahead);
  const raising = order.length;
  wood(2); goods('ore', 1);
  const main = order.length;
  feed(need + rules.ahead);
  goods('gold', Infinity); wood(Infinity); goods('ore', Infinity);
  return { order, urgent, raising, main };
}

/** Every place of work of the seat with how many it has and wants with the builders there are, some of them kept free for what is to be built. */
export function staffPlan(t: Think) {
  const { w, p } = t, rules = w.balance.kingdom.ai.staff;
  const standing = t.own.filter(u => u.hp > 0 && isFinished(u) && isWorkplace(u.kind));
  const threatened = new Set(standing.filter(unit => near(foesOf(t).soldiers, unit, rules.fear).length >= rules.army).map(unit => unit.id));
  const places = standing.filter(unit => !threatened.has(unit.id)).map((unit): Place => {
    const makes = resourceMadeBy(unit.kind) ?? 'food';
    return { unit, makes, crew: makes === 'food' ? maxWorkers(w) : crewOf(t, unit), have: workersOf(w, unit).length, wanted: 0 };
  });
  const count = builders(t).length, spare = w.balance.kingdom.ai.difficulty[p.difficulty].spare[p.tier - 1], filling = fillingOrder(t, places);
  // A small town fills the places that matter most with all but one; one of the highest Tier has a wall to build.
  const working = Math.max(0, p.tier < 3 ? Math.min(filling.main, count - 1) : 0, count - spare);
  for (const place of filling.order.slice(0, working)) place.wanted++;
  return { places, threatened, spare, kept: Math.max(1, count - working), ...filling };
}

export function stepStaff(t: Think) {
  const { w, p, state } = t, rules = w.balance.kingdom.ai.staff, keep = finishedKeep(t);
  const { places, threatened, spare, kept, order, urgent, raising } = staffPlan(t), all = builders(t);
  // An army beside them: they run home, and come back when it is gone.
  const fleeing = all.filter(u => u.post !== undefined && threatened.has(u.post));
  if (fleeing.length) act(t, { type: 'order', ids: fleeing.map(u => u.id), order: 'move', point: home(w, p.id).rally });
  const idle = all.filter(u => u.post === undefined && u.job === undefined && !u.plan);
  let free = all.filter(u => u.post === undefined).length;
  const post = (builder: Unit, place: Place) => { if (!act(t, { type: 'work', ids: [builder.id], target: place.unit.id })) return false; place.have++; return true; };
  const open = () => order.find(place => place.have < place.wanted);
  while (free > kept && idle.length) {
    const place = open();
    if (!place) break;
    idle.sort((a, b) => distance(a, place.unit) - distance(b, place.unit) || a.id - b.id);
    if (!post(idle.shift()!, place)) break;
    free--;
  }
  // One where there are too many goes where there are too few, or is free to build; not more often than now and then. A Farm with one
  // more than it wants lets him go even when nowhere is short: he would stay there for good.
  const place = open(), over = places.find(p => p.have > p.wanted && (place || free < kept || p.makes === 'food'));
  if (over && w.time >= (state.movedAt ?? -Infinity) + rules.moveSeconds) {
    const last = workersOf(w, over.unit).sort((a, b) => Number(!!a.working) - Number(!!b.working) || b.id - a.id)[0];
    if (free < kept || !place ? act(t, { type: 'order', ids: [last.id], order: 'hold' }) : post(last, place)) state.movedAt = w.time;
  }

  if (!keep) return;
  const waiting = keep.queue?.length ?? 0, there = all.length + waiting, cost = w.balance.kingdom.training.builder.cost;
  // The first of them pay for themselves at once; the others leave alone what the list is saving for, and the price of the next Tier.
  const next = p.tier < 3 && !keep.upgrade ? w.balance.kingdom.tiers[String(p.tier + 1) as '2'].cost.gold : 0;
  const now = there < Math.max(rules.first, urgent + spare), want = Math.min(w.balance.kingdom.troops.builders, Math.max(rules.first, order.length + spare));
  if (state.danger && !now || waiting >= rules.queue || there >= want) return;
  // With every Farm full, nobody more is taken on than they feed.
  if (!now && foodToSpare(t) < eatenBy(w, 'builder') && places.every(place => place.makes !== 'food' || place.have >= place.crew)) return;
  // What somebody is on his way to build is never spent.
  const planned = t.own.reduce((sum, u) => sum + (u.plan && !u.plan.from ? w.balance.kingdom.buildings[u.plan.building as 'farm']?.cost.gold ?? 0 : 0), 0);
  if (canPay(p, { ...cost, gold: cost.gold + Math.max(planned, now ? 0 : there < raising + spare ? state.keeps && troopsOf(t) >= w.balance.kingdom.ai.minArmy[0] ? state.saving.gold : 0 : Math.max(state.saving.gold, next)) }, t.floor)) act(t, { type: 'train', building: keep.id, kind: 'builder' });
}
