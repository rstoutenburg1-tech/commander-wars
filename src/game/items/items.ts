import type { Balance, ItemBonuses } from '../balance';
import { CONSUMABLES, ITEMS, type ConsumableId, type ItemId, type ItemSlot } from './catalog';
import { abilityRank, isShopTomeId, type Ability, type ShopTomeId } from '../abilities';
import { distance, localPlayer, type Player, type Unit, type World } from '../core';
import { announceTo } from '../kingdom';
import { afford, pay } from '../economy';
import { hasUnitFlag, maxMana, refreshStats } from '../units';
import { playerStructureRoleLevel } from '../structures';
import type { MapDefinition } from '../maps';
export function equipmentBonuses(p: Player, balance: Balance): Required<ItemBonuses> {
  const b: Required<ItemBonuses> = { melee: 0, ranged: 0, hp: 0, mitigation: 0, speed: 0, range: 0, mana: 0, manaRegen: 0, hpRegen: 0 };
  const keys: (keyof ItemBonuses)[] = ['melee', 'ranged', 'hp', 'mitigation', 'speed', 'range', 'mana', 'manaRegen', 'hpRegen'];
  for (const id of Object.values(p.equipment)) if (id && p.items[id]) {
    const bonuses = balance.items[id].bonuses;
    for (const key of keys) b[key] += bonuses[key] ?? 0;
  }
  return b;
}
export function equipItem(w: World, team: number, id: ItemId) {
  const p = w.players[team]; if (p.eliminated || !p.items[id]) return false;
  p.equipment[ITEMS[id].slot] = id; refreshStats(w, team); p.mana = Math.min(p.mana, maxMana(p, w.balance)); return true;
}
export function unequipItem(w: World, team: number, slot: ItemSlot) {
  const p = w.players[team]; delete p.equipment[slot]; refreshStats(w, team); p.mana = Math.min(p.mana, maxMana(p, w.balance));
}
export function grantItem(w: World, team: number, id: ItemId) {
  const p = w.players[team]; p.items[id] = true;
  if (!p.equipment[ITEMS[id].slot]) equipItem(w, team, id);
}
export function craftReason(w: World, team: number, id: ItemId) {
  const p = w.players[team], balance = w.balance;
  const recipe = balance.items[id];
  return p.eliminated ? 'Keep destroyed' : !recipe.cost ? 'Merchant exclusive' : playerStructureRoleLevel(w, team, 'workshop') < (recipe.tier ?? 1) ? `Requires Workshop ${recipe.tier}` : p.craft ? 'Crafting in progress' : p.items[id] ? 'Already owned' : !afford(p, recipe.cost) ? 'Insufficient resources' : null;
}
export function startCraft(w: World, team: number, id: ItemId) {
  const p = w.players[team], recipe = w.balance.items[id]; if (craftReason(w, team, id) || !recipe.cost) return false;
  pay(p, recipe.cost); p.craft = { item: id, remaining: recipe.craftTime! }; return true;
}
export function inMerchantZone(unit: Pick<Unit, 'x' | 'z'>, map: MapDefinition) { return distance(unit, map.merchant) < map.merchant.radius; }
export function atMerchant(w: World, team = localPlayer(w)) { const hero = w.units.find(u => u.team === team && hasUnitFlag(u.kind, 'hero') && u.hp > 0); return !!hero && inMerchantZone(hero, w.map); }
export function merchant(w: World, action: 'buy' | 'sell-sword' | 'sell-armor', team = localPlayer(w)) {
  const hero = w.units.find(u => u.team === team && hasUnitFlag(u.kind, 'hero'));
  if (!hero || !inMerchantZone(hero, w.map)) { announceTo(w, [team], 'Move your commander into the merchant safe zone.'); return false; }
  return action === 'buy' ? buyConsumable(w, 'healing', team) : sellItem(w, action === 'sell-sword' ? 'sword' : 'armor', team);
}
/** What a piece of gear or a tome costs: Kingdom (ADR 0016) multiplies the classic price; selling pays the classic value. */
const priceFactor = (w: World) => w.kingdom ? w.balance.kingdom.shop.priceFactor : 1;
export const itemPrice = (w: World, id: ItemId) => Math.round(w.balance.items[id].buy * priceFactor(w));
export const tomePrice = (w: World, id: ShopTomeId) => Math.round(w.balance.shopTomes[id].buy * priceFactor(w));
export function buyItem(w: World, id: ItemId, team = localPlayer(w)) {
  const p = w.players[team], spec = w.balance.items[id]; if (w.winner !== null || p.eliminated || !atMerchant(w, team) || p.items[id] || p.gold < itemPrice(w, id)) return false;
  p.gold -= itemPrice(w, id); w.merchantGold += itemPrice(w, id); grantItem(w, team, id);
  // Kingdom: gear dearer than what is worn in its slot is put on at once (grantItem fills an empty slot).
  const worn = p.equipment[ITEMS[id].slot];
  if (w.kingdom && worn && worn !== id && w.balance.items[worn].buy < spec.buy) equipItem(w, team, id);
  return true;
}
export function sellItem(w: World, id: ItemId, team = localPlayer(w)) {
  const p = w.players[team], spec = w.balance.items[id]; if (!atMerchant(w, team) || !p.items[id] || w.merchantGold < spec.sell) return false;
  p.items[id] = false; if (p.equipment[ITEMS[id].slot] === id) unequipItem(w, team, ITEMS[id].slot);
  p.gold += spec.sell; w.merchantGold -= spec.sell; return true;
}
export function buyConsumable(w: World, id: ConsumableId | ShopTomeId, team = localPlayer(w)) {
  const p = w.players[team], hero = w.units.find(u => u.team === team && hasUnitFlag(u.kind, 'hero') && u.hp > 0);
  if (!hero || !atMerchant(w, team) || p.eliminated || w.winner !== null) return false;
  const tome = isShopTomeId(id);
  if (id !== 'healing' && id !== 'mana' && !tome) return false;
  const cost = isShopTomeId(id) ? tomePrice(w, id) : consumablePrice(id, w.balance);
  if (p.gold < cost || tome && abilityRank(p, id) > 0) return false;
  p.gold -= cost; w.merchantGold += cost;
  if (id === 'healing') hero.hp = Math.min(hero.maxHp, hero.hp + hero.maxHp * w.balance.potion.heal);
  else if (id === 'mana') p.mana = Math.min(maxMana(p, w.balance), p.mana + maxMana(p, w.balance) * w.balance.tuning.items.manaPotionRestoreFraction);
  else if (tome) p.itemAbilities.push(id);
  return true;
}
export function consumablePrice(id: ConsumableId, balance: Balance) { return CONSUMABLES[id].cost === 'potion' ? balance.potion.buy : balance.tuning.items.manaPotionCost; }
export type Training = keyof Player['training'];
export function trainingReason(p: Player, kind: Training, balance: Balance) { const rank = p.training[kind]; return rank >= balance.tuning.items.maxTrainingRank ? 'Maximum rank' : rank >= p.tier ? `Requires Keep Tier ${rank + 1}` : p.gold < balance.tuning.items.trainingGoldPerRank * (rank + 1) || p.ore < balance.tuning.items.trainingOrePerRank * (rank + 1) ? 'Insufficient gold / ore' : null; }
export function trainHero(w: World, kind: Training, team = localPlayer(w)) {
  const p = w.players[team]; if (p.eliminated || trainingReason(p, kind, w.balance)) return false;
  const next = p.training[kind] + 1; p.gold -= w.balance.tuning.items.trainingGoldPerRank * next; p.ore -= w.balance.tuning.items.trainingOrePerRank * next; p.training[kind]++; refreshStats(w, team); return true;
}
