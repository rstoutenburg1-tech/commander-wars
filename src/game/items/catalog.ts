export type ItemSlot = 'melee' | 'ranged' | 'armor' | 'boots' | 'charm';
export interface ItemSpec { name: string; slot: ItemSlot; description: string }
export const ITEMS = {
  sword: { name: 'Longsword', slot: 'melee', description: 'Improves melee combat.' },
  armor: { name: 'Reinforced armor', slot: 'armor', description: 'Improves durability.' },
  bow: { name: 'Hunter bow', slot: 'ranged', description: 'Improves ranged combat.' },
  boots: { name: 'Pathfinder boots', slot: 'boots', description: 'Improves movement.' },
  amulet: { name: 'Mana amulet', slot: 'charm', description: 'Improves mana reserves.' },
  captainblade: { name: 'Captain blade', slot: 'melee', description: 'Improves melee combat.' },
  runicarmor: { name: 'Runic plate', slot: 'armor', description: 'Improves durability and regeneration.' },
  kingsblade: { name: 'Kingbreaker', slot: 'melee', description: 'Improves melee combat and durability.' },
  dragonbow: { name: 'Dragonbone bow', slot: 'ranged', description: 'Improves ranged combat.' },
  bulwark: { name: 'Titan bulwark', slot: 'armor', description: 'Greatly improves durability.' },
  archmage: { name: 'Archmage sigil', slot: 'charm', description: 'Improves mana and regeneration.' },
} satisfies Record<string, ItemSpec>;
export type ItemId = keyof typeof ITEMS;
export const CONSUMABLES = {
  healing: { name: 'Healing', cost: 'potion', quickBuy: true },
  mana: { name: 'Mana draught', cost: 'manaPotion' },
} as const;
export type ConsumableId = keyof typeof CONSUMABLES;
export function isConsumableId(id: string): id is ConsumableId { return Object.hasOwn(CONSUMABLES, id); }
export function quickBuyConsumable(): ConsumableId {
  const id = Object.keys(CONSUMABLES).find(candidate => {
    const definition = CONSUMABLES[candidate as ConsumableId];
    return 'quickBuy' in definition && definition.quickBuy;
  });
  if (!id) throw new Error('No quick-buy consumable is registered');
  return id as ConsumableId;
}
export const POTION = { name: 'Healing draught' };
