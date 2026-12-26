import { enemies, localPlayer, type Unit, type World } from '../core';
import { isBuilderKind, isTroopDefinition } from '../units';
import { isFinished, kingdomBuildings } from './buildings';
import { tellSeat } from './notice';
import { shareOf } from './workers';

/**
 * Food (ADR 0016): Farms make it straight into the seat's stock while builders work there, and troops and builders eat it. With none
 * left and more eaten than made the seat is hungry: they slowly lose health, though never their lives, and nobody new is trained.
 */

/** A seat of a Kingdom match has food; of an enemy's a client's picture knows nothing. */
const hasFood = (w: World, seat: number) => !!w.kingdom && w.players[seat]?.food !== undefined;
/** What one of this kind eats in a minute. */
export const eatenBy = (w: World, kind: string): number => w.balance.kingdom.food.eats[kind as keyof World['balance']['kingdom']['food']['eats']] ?? 0;

let farms: Set<string> | undefined;
/** Whether a building of this kind makes food. */
export const makesFood = (kind: string) => (farms ??= new Set(kingdomBuildings().filter(building => building.food).map(building => building.kind as string))).has(kind);
/** What a Farm makes in a minute with `count` builders at work. */
export const foodFrom = (w: World, count: number) => w.balance.kingdom.food.farm * shareOf(w, count);

export interface FoodInfo { stock: number; capacity: number; made: number; eaten: number }
/** The seat's stock, and what is made and eaten in a minute as things stand. */
function balanceOf(w: World, seat: number): FoodInfo {
  const atWork = new Map<number, number>(), own = w.units.filter(u => u.team === seat && u.hp > 0);
  let eaten = 0;
  for (const u of own) {
    eaten += eatenBy(w, u.kind);
    if (u.post !== undefined && u.working) atWork.set(u.post, (atWork.get(u.post) ?? 0) + 1);
  }
  const made = own.reduce((sum, u) => sum + (makesFood(u.kind) && isFinished(u) ? foodFrom(w, atWork.get(u.id) ?? 0) : 0), 0);
  return { stock: w.players[seat].food ?? 0, capacity: w.balance.kingdom.food.capacity, made, eaten };
}

/** What the HUD says of a seat's food. */
export function foodInfo(w: World, seat: number): { food?: FoodInfo } {
  if (!hasFood(w, seat)) return {};
  const food = balanceOf(w, seat);
  return { food: { ...food, stock: Math.floor(food.stock) } };
}

/** The part of what a seat needs that it has not got: 0 while there is food in stock, or as much is made as eaten. */
export function hungerOf(w: World, seat: number): number {
  if (!hasFood(w, seat) || w.players[seat].food! > 0) return 0;
  const { made, eaten } = balanceOf(w, seat);
  return eaten > made ? 1 - made / eaten : 0;
}
/** Whether a seat is too hungry to begin training one of this kind. A builder is let through where there is none: he can work on a Farm. */
export const tooHungry = (w: World, seat: number, kind: string) =>
  hungerOf(w, seat) > 0 && !(isBuilderKind(kind) && !w.units.some(u => u.team === seat && u.hp > 0 && isBuilderKind(u.kind)));

function starve(w: World, u: Unit, hunger: number, dt: number) {
  const { hungerLoss, hungerFloor, recovery } = w.balance.kingdom.food;
  if (hunger > 0) {
    const lost = Math.min(Math.max(0, u.hp - u.maxHp * hungerFloor), u.maxHp * hungerLoss * hunger * dt);
    if (lost > 0) { u.hp -= lost; u.starved = (u.starved ?? 0) + lost; }
  } else if (u.starved !== undefined) {
    // Only what hunger took comes back, and none of it twice when something else has healed him.
    const left = Math.min(u.starved, u.maxHp - u.hp), back = Math.min(left, u.maxHp * recovery * dt);
    u.hp += back;
    if (left - back > 1e-6) u.starved = left - back; else delete u.starved;
  }
}

export function stepFood(w: World, dt: number) {
  const rules = w.balance.kingdom.food;
  for (const player of w.players) {
    if (!hasFood(w, player.id) || player.eliminated || w.fogged && enemies(w, localPlayer(w), player.id)) continue;
    const { made, eaten } = balanceOf(w, player.id), net = (made - eaten) / 60;
    player.food = Math.max(0, Math.min(rules.capacity, player.food! + net * dt));
    const hunger = player.food === 0 && eaten > made ? 1 - made / eaten : 0;
    for (const u of w.units) if (u.team === player.id && u.hp > 0 && (hunger > 0 || u.starved !== undefined) && (isTroopDefinition(u.kind) || isBuilderKind(u.kind))) starve(w, u, hunger, dt);
    const told = player.foodTold ??= {}, short = net < 0 && player.food / -net <= rules.warning;
    // Each is said when it comes to be so, and again only after it has been otherwise and the pause is over.
    if (!hunger) delete told.hungry;
    if (!short) delete told.short;
    const due = (at: number | undefined) => at === undefined || w.time - at >= rules.noticeSeconds - 1e-6;
    if (hunger > 0) {
      if (!told.hungry && due(told.hungryAt)) { told.hungry = true; told.hungryAt = w.time; tellSeat(w, player.id, 'Your people are hungry: put builders to work on a Farm.'); }
    } else if (short && !told.short && due(told.shortAt)) {
      told.short = true; told.shortAt = w.time;
      tellSeat(w, player.id, `Your food will run out in ${Math.max(1, Math.ceil(player.food / -net))} seconds: put builders to work on a Farm.`);
    }
  }
}
