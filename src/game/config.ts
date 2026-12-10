import { isRangedTroopDefinition, isTroopDefinition, trainableTroopKinds, troopKinds, type Kind, type TroopKind } from './unit-registry';
export { ABILITIES, SKILLS, SHOP_TOMES, isShopTomeId } from './ability-registry';
export type { ConsumableId, ShopTomeId } from './ability-registry';
export { trainableTroopKinds, troopKinds };
export type { Kind, TroopKind };
export const isTroop = (kind: Kind | string): kind is TroopKind => isTroopDefinition(kind);
export const isRangedTroop = (kind: Kind | string): kind is TroopKind => isRangedTroopDefinition(kind);

export const TEAMS = [
  { name: 'Azure', color: '#55d8db' }, { name: 'Crimson', color: '#ef6b68' },
  { name: 'Amber', color: '#e9b75e' }, { name: 'Violet', color: '#b596eb' },
];

export const SUPPORT = {
  resupply: { name: 'Field resupply' },
  siege: { name: 'Siege ammunition' },
};
export type Support = keyof typeof SUPPORT;
export type OutpostBuilding = 'barracks' | 'goldmine' | 'forest' | 'quarry';
export const OUTPOSTS: Record<OutpostBuilding, { name: string }> = {
  barracks: { name: 'Barracks' }, goldmine: { name: 'Gold mine' }, forest: { name: 'Forest' }, quarry: { name: 'Quarry' },
};
export type Building = 'base' | 'barracks' | 'crafting' | 'goldmine' | 'forest' | 'quarry';
export const BUILDINGS: Record<Building, { name: string }> = {
  base: { name: 'Keep' }, barracks: { name: 'Barracks' }, crafting: { name: 'Workshop' },
  goldmine: { name: 'Gold mine' }, forest: { name: 'Forest' }, quarry: { name: 'Quarry' },
};
export const ranks = ['Captain', 'Commander', 'General', 'Marshal'];
export const FORMATIONS = {
  line: { name: 'Battle line' },
  wall: { name: 'Shield wall' },
  wedge: { name: 'Cavalry wedge' },
};
export const TARGET_PRIORITIES = { closest: 'Nearest', hero: 'Heroes', ranged: 'Ranged troops', footman: 'Footmen', archer: 'Archers', musketeer: 'Musketeers', knight: 'Knights', base: 'Keeps' };
export type Ability = string;
export type SkillId = string;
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
export const POTION = { name: 'Healing draught' };
