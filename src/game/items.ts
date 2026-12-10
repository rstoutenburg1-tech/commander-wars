import type { Balance, ItemBonuses } from './balance';
import { ITEMS, isShopTomeId, type ItemId, type ItemSlot, type Ability, type ConsumableId, type ShopTomeId } from './config';
import type { Player, World } from './types';
import { afford, pay } from './economy';
import { refreshStats } from './hero';
import { distance } from './math';
import { localPlayer } from './match';
import { hasUnitFlag } from './unit-registry';
import { playerStructureRoleLevel } from './structures';
export function equipmentBonuses(p: Player, balance: Balance): Required<ItemBonuses> {
  const b: Required<ItemBonuses> = { melee: 0, ranged: 0, hp: 0, mitigation: 0, speed: 0, range: 0, mana: 0, manaRegen: 0, hpRegen: 0 };
  const keys: (keyof ItemBonuses)[] = ['melee', 'ranged', 'hp', 'mitigation', 'speed', 'range', 'mana', 'manaRegen', 'hpRegen'];
  for (const id of Object.values(p.equipment)) if (id && p.items[id]) {
    const bonuses = balance.items[id].bonuses;
    for (const key of keys) b[key] += bonuses[key] ?? 0;
  }
  return b;
}
export const maxMana = (p: Player, balance: Balance) => balance.rules.hero.mana + equipmentBonuses(p, balance).mana;
export const abilityRank = (p: Player, ability: Ability) => p.skills[ability] + (p.itemAbilities.includes(ability) ? 1 : 0);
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
export function atMerchant(w: World, team = localPlayer(w)) { const hero = w.units.find(u => u.team === team && hasUnitFlag(u.kind, 'hero') && u.hp > 0); return !!hero && distance(hero, w.map.merchant) < w.map.merchant.radius; }
export function buyItem(w: World, id: ItemId, team = localPlayer(w)) {
  const p = w.players[team], spec = w.balance.items[id]; if (w.winner !== null || p.eliminated || !atMerchant(w, team) || p.items[id] || p.gold < spec.buy) return false;
  p.gold -= spec.buy; w.merchantGold += spec.buy; grantItem(w, team, id); return true;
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
  const cost = id === 'healing' ? w.balance.potion.buy : id === 'mana' ? w.balance.tuning.items.manaPotionCost : w.balance.shopTomes[id].buy;
  if (p.gold < cost || tome && abilityRank(p, id) > 0) return false;
  p.gold -= cost; w.merchantGold += cost;
  if (id === 'healing') hero.hp = Math.min(hero.maxHp, hero.hp + hero.maxHp * w.balance.potion.heal);
  else if (id === 'mana') p.mana = Math.min(maxMana(p, w.balance), p.mana + maxMana(p, w.balance) * w.balance.tuning.items.manaPotionRestoreFraction);
  else if (tome) p.itemAbilities.push(id);
  return true;
}
export type Training = keyof Player['training'];
export function trainingReason(p: Player, kind: Training, balance: Balance) { const rank = p.training[kind]; return rank >= balance.tuning.items.maxTrainingRank ? 'Maximum rank' : rank >= p.tier ? `Requires Keep Tier ${rank + 1}` : p.gold < balance.tuning.items.trainingGoldPerRank * (rank + 1) || p.ore < balance.tuning.items.trainingOrePerRank * (rank + 1) ? 'Insufficient gold / ore' : null; }
export function trainHero(w: World, kind: Training, team = localPlayer(w)) {
  const p = w.players[team]; if (p.eliminated || trainingReason(p, kind, w.balance)) return false;
  const next = p.training[kind] + 1; p.gold -= w.balance.tuning.items.trainingGoldPerRank * next; p.ore -= w.balance.tuning.items.trainingOrePerRank * next; p.training[kind]++; refreshStats(w, team); return true;
}
