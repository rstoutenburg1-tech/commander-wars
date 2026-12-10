import defaultBalance from './balance-default';
import { cloneDefinition, deepFreeze } from './definition-data';

export type Cost = { gold: number; wood: number; ore: number };
export interface ItemBonuses { melee?: number; ranged?: number; hp?: number; mitigation?: number; speed?: number; range?: number; mana?: number; manaRegen?: number; hpRegen?: number }
export type AbilityBalance = { cost: number; cooldown: number; [numberName: string]: number };
type DeepMutable<T> = T extends readonly (infer U)[] ? DeepMutable<U>[] : T extends object ? { -readonly [K in keyof T]: DeepMutable<T[K]> } : T;

/** JSON-compatible numeric rules selected once when a match is created. */
export type Balance = DeepMutable<Omit<typeof defaultBalance, 'stats' | 'troopCosts' | 'upgrades' | 'skills' | 'items' | 'shopTomes' | 'productionIntervals' | 'abilities'> & {
  stats: Record<string, { hp: number; damage: number; range: number; speed: number; cooldown: number; cost: number; xp: number; radius: number }>;
  troopCosts: Record<string, Cost>;
  upgrades: Record<string, Record<number, { cost: Cost; time: number; requiresTier: number }>>;
  abilities: Record<string, AbilityBalance> & typeof defaultBalance.abilities;
  skills: Record<string, { max: number; level: number; tier: number; prerequisiteRank?: number }>;
  shopTomes: Record<string, { buy: number }>;
  items: Record<string, { buy: number; sell: number; bonuses: ItemBonuses; tier?: number; cost?: Cost; craftTime?: number }>;
  productionIntervals: number[];
}>;

/** Add named definitions here when a rebalance needs to coexist with the default. */
export const BALANCES: Record<string, Balance> = { default: deepFreeze(defaultBalance as unknown as Balance) };

/** Register an isolated immutable definition. The returned cleanup removes this exact entry. */
export function registerBalance(name: string, balance: Balance): () => void {
  if (!name.trim() || name === 'default' || Object.hasOwn(BALANCES, name)) throw new Error(`Balance name is unavailable: ${name}`);
  const entry = deepFreeze(cloneDefinition(balance));
  BALANCES[name] = entry;
  return () => { if (BALANCES[name] === entry) delete BALANCES[name]; };
}
