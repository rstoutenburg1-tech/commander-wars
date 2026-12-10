export type Kind = 'hero' | 'footman' | 'archer' | 'musketeer' | 'knight' | 'base' | 'boss' | 'gate';
export type TroopKind = 'footman' | 'archer' | 'musketeer' | 'knight';
export const isTroop = (kind: Kind): kind is TroopKind => kind === 'footman' || kind === 'archer' || kind === 'musketeer' || kind === 'knight';
export const isRangedTroop = (kind: Kind): kind is 'archer' | 'musketeer' => kind === 'archer' || kind === 'musketeer';

// Map coordinates and dimensions are owned by the Map definition in the next content move.
export const MAP = {
  half: 125, baseHalf: 26, arenaHalf: 50, laneWidth: 24,
  bases: [{ x: -96, z: 96 }, { x: -96, z: -96 }, { x: 96, z: -96 }, { x: 96, z: 96 }],
  merchant: { x: -34, z: -12, radius: 10 },
  boss: { x: 0, z: 0, radius: 20 },
};
export const TEAMS = [
  { name: 'Azure', color: '#55d8db' }, { name: 'Crimson', color: '#ef6b68' },
  { name: 'Amber', color: '#e9b75e' }, { name: 'Violet', color: '#b596eb' },
];

export const TROOP_ROLES: Record<TroopKind, string> = {
  footman: 'Shield wall blocks frontal cavalry charges. Strong against knights.',
  archer: 'Strong against footmen; weak against knights and structures.',
  musketeer: 'Strong against knights and heroes; vulnerable to cavalry.',
  knight: 'Strong against ranged troops. Flank shield walls to land charges.',
};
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
export const ABILITIES = {
  rally: { name: 'Rally' },
  wind: { name: 'Second Wind' },
  cleave: { name: 'Sweeping Strike' },
  warcry: { name: 'War Cry' },
  standfast: { name: 'Stand Fast' },
  ultimate: { name: "Commander's Resolve" },
};
export type Ability = keyof typeof ABILITIES;
export type SkillId = Ability | 'discipline' | 'inspiration' | 'martial' | 'resilience';
export interface SkillSpec { name: string; branch: 'Command' | 'Warfare' | 'Endurance' | 'Ultimate'; description: string; prerequisite?: SkillId; active?: boolean }
export const SKILLS: Record<SkillId, SkillSpec> = {
  rally: { name: 'Rally', branch: 'Command', description: 'Unlock troop speed and cohesion burst. Ranks improve speed and restoration.', active: true },
  discipline: { name: 'Discipline', branch: 'Command', description: 'Improves troop HP and cohesion recovery per rank.', prerequisite: 'rally' },
  inspiration: { name: 'Command Aura', branch: 'Command', description: 'Improves nearby army damage per rank.', prerequisite: 'discipline' },
  cleave: { name: 'Sweeping Strike', branch: 'Warfare', description: 'Unlock a melee area attack. Each rank increases damage.', active: true },
  martial: { name: 'Martial Training', branch: 'Warfare', description: 'Improves commander damage and attack speed per rank.', prerequisite: 'cleave' },
  warcry: { name: 'War Cry', branch: 'Warfare', description: 'Unlock a nearby army damage buff. Ranks strengthen it.', prerequisite: 'martial', active: true },
  wind: { name: 'Second Wind', branch: 'Endurance', description: 'Unlock commander healing. Additional ranks improve the amount restored.', active: true },
  resilience: { name: 'Resilience', branch: 'Endurance', description: 'Improves commander HP and regeneration per rank.', prerequisite: 'wind' },
  standfast: { name: 'Stand Fast', branch: 'Endurance', description: 'Unlock temporary nearby troop protection. Ranks improve reduction.', prerequisite: 'resilience', active: true },
  ultimate: { name: "Commander's Resolve", branch: 'Ultimate', description: 'Restore hero and nearby troop HP and fully restore cohesion.', active: true },
};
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
export const SHOP_TOMES = {
  warcry: { name: 'War Cry tome' },
  standfast: { name: 'Stand Fast tome' },
};
export const troopKinds: TroopKind[] = ['footman', 'archer', 'musketeer', 'knight'];
