import { distance } from '../../core';
import { ITEMS, atMerchant, itemPrice, type ItemId } from '../../items';
import { merchantSpot } from '../shop';
import { act, type Think } from './act';
import { armyHero, freeHero } from './groups';

/**
 * A computer player's hero at home, with nobody at its town and gold well beyond what the town is saving for, goes to the merchant
 * for the dearest gear it can pay for and would wear. True while he is on that errand, so that he is not called home.
 */
export function stepShop(t: Think, danger: boolean): boolean {
  const { w, p, state } = t, hero = freeHero(t);
  if (!hero || danger || armyHero(t) || state.war.phase !== 'home') return false;
  // Nothing it could pay for even with all it has: no spot is looked for.
  if (!(Object.keys(ITEMS) as ItemId[]).some(id => !p.items[id] && itemPrice(w, id) <= p.gold)) return false;
  const spot = merchantSpot(w, p.id, hero), going = distance(hero.goal, spot) < 3;
  // Setting out takes much gold to spare; once on the way, or there, only the price.
  const next = p.tier < 3 ? w.balance.kingdom.tiers[String(p.tier + 1) as '2'].cost.gold : 0;
  const spare = going || atMerchant(w, p.id) ? p.gold : p.gold - Math.max(state.saving.gold, next) - w.balance.kingdom.shop.aiSpare;
  const worth = (id: ItemId) => w.balance.items[id].buy;
  const best = (Object.keys(ITEMS) as ItemId[])
    .filter(id => !p.items[id] && itemPrice(w, id) <= spare && worth(id) > (p.equipment[ITEMS[id].slot] ? worth(p.equipment[ITEMS[id].slot]!) : 0))
    .sort((a, b) => worth(b) - worth(a) || a.localeCompare(b))[0];
  if (!best) return false;
  // Bought: the hero is called home as any hero who is away.
  if (atMerchant(w, p.id)) { act(t, { type: 'buy', item: best }); return false; }
  return going || act(t, { type: 'order', ids: [hero.id], order: 'move', point: spot });
}
