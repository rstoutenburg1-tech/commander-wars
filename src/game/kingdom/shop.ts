import { abilityRank, isShopTomeId } from '../abilities';
import { ITEMS, atMerchant, consumablePrice, itemPrice, tomePrice, type ItemId } from '../items';
import { inSafeArea, lineAt, lineNearest, yardGround } from '../maps';
import { bodyFits, connectedOnGround, distance, type ActionRefusal, type Point, type Unit, type World } from '../core';
import { hasUnitFlag, statsFor } from '../units';
import { kingdomHome } from './home';

/**
 * The merchant in Kingdom (ADR 0016): the reasons the rules of items/ refuse a purchase or a sale, and where a hero is sent to
 * trade. The rules themselves are `buyItem`, `sellItem` and `buyConsumable`.
 */

const TEXT: Record<string, string> = {
  invalid: 'The merchant does not have that',
  owned: 'Already owned',
  learned: 'Already learned',
  'not-owned': 'You do not own it',
  'hero-down': 'Your hero is down',
  'not-at-merchant': 'Bring your hero to the merchant',
  cost: 'Not enough gold',
  'merchant-gold': 'The merchant cannot afford it',
};
const shopRefused = (reason: string): ActionRefusal => ({ reason, message: TEXT[reason] });

/** Why the seat cannot make this `buy`, `sell` or `consumable` action now; null when it can, and always in a classic match. */
export function shopRefusal(w: World, seat: number, input: unknown): ActionRefusal | null {
  const p = w.players[seat], { type, item } = input as { type: string; item?: unknown };
  if (!w.kingdom || !p) return null;
  const gear = typeof item === 'string' && Object.hasOwn(ITEMS, item) ? item as ItemId : undefined;
  const tome = typeof item === 'string' && isShopTomeId(item) ? item : undefined;
  if (type === 'consumable' ? !tome && item !== 'healing' && item !== 'mana' : !gear) return shopRefused('invalid');
  // What can never be done comes before what a walk or a wait would put right.
  if (type === 'buy' && p.items[gear!]) return shopRefused('owned');
  if (type === 'sell' && !p.items[gear!]) return shopRefused('not-owned');
  if (tome && abilityRank(p, tome) > 0) return shopRefused('learned');
  if (!w.units.some(u => u.team === seat && u.hp > 0 && hasUnitFlag(u.kind, 'hero'))) return shopRefused('hero-down');
  if (!atMerchant(w, seat)) return shopRefused('not-at-merchant');
  if (type === 'sell') return w.merchantGold < w.balance.items[gear!].sell ? shopRefused('merchant-gold') : null;
  const price = gear ? itemPrice(w, gear) : tome ? tomePrice(w, tome) : consumablePrice(item as 'healing' | 'mana', w.balance);
  return p.gold < price ? shopRefused('cost') : null;
}

/**
 * Where a hero is sent to trade: inside the merchant's zone and beside its middle, where his building stands, on the side of the
 * seat's own start; the first such spot round from there that the hero can walk to. In a yard it is also clear of the Caravans' path.
 */
export function merchantSpot(w: World, seat: number, hero: Unit): Point {
  const merchant = w.map.merchant, start = kingdomHome(w, seat).base, radius = statsFor(w, hero.kind).radius;
  const { yard } = merchant, beside = Math.min(w.balance.kingdom.shop.beside, merchant.radius * 0.6), from = Math.atan2(start.z - merchant.z, start.x - merchant.x);
  const at = (turn: number, out = beside) => ({ x: merchant.x + out * Math.cos(from + turn * Math.PI / 8), z: merchant.z + out * Math.sin(from + turn * Math.PI / 8) });
  const line = yard && yardGround(yard).line, clear = w.balance.kingdom.trade.yard.lane + statsFor(w, 'caravan').radius + radius + 0.2;
  for (const out of yard ? [beside, 7, 11, 13] : [beside]) for (let i = 0; i < 16; i++) {
    const spot = at(i % 2 ? (i + 1) / 2 : -i / 2, out);
    if (line && (!inSafeArea(merchant, spot) || distance(spot, lineAt(line, lineNearest(line, spot))) < clear)) continue;
    if (bodyFits(spot, radius, w.map, w.structures, w.units) && connectedOnGround(hero, spot, w.map, w.structures, w.units)) return spot;
  }
  return at(0);
}
