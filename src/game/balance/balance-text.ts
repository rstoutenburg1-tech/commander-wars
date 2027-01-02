import { ITEMS, type ItemId } from '../items';
import { skillDefinition, type SkillId } from '../abilities';
import type { Balance } from './balance';
import { unitDefinition } from '../units';

const percent = (value: number) => `${Math.round(value * 100)}%`;
const amount = (value: number) => Number.isInteger(value) ? `${value}` : `${Number(value.toFixed(2))}`;

export function resolveBalanceNumber(balance: Balance, path: string, abilityId?: string): number | undefined {
  const resolved = path.replaceAll('$ability', abilityId ?? '');
  const parts = resolved.split('.');
  if (parts[0] === 'balance') parts.shift();
  let value: unknown = balance;
  for (const key of parts) {
    if (value === null || typeof value !== 'object') return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return typeof value === 'number' ? value : undefined;
}

/** Gameplay descriptions whose figures come from the selected Balance. */
export function troopRoleDescription(kind: string, balance: Balance) {
  const role = unitDefinition(kind).hud.role;
  return role.replace(/\{bonus:([^}]+)\}/g, (_match, victim: string) => {
    const normal = balance.attackModifiers.normal as Record<string, Record<string, number>>;
    const modifier = normal[kind]?.[victim] ?? 1;
    return percent(modifier - 1);
  });
}

export function itemDescription(id: ItemId, balance: Balance) {
  const bonuses = balance.items[id].bonuses;
  const parts = [
    bonuses.melee !== undefined && `+${amount(bonuses.melee)} melee damage`,
    bonuses.ranged !== undefined && `+${amount(bonuses.ranged)} ranged damage`,
    bonuses.hp !== undefined && `+${amount(bonuses.hp)} HP`,
    bonuses.mitigation !== undefined && `${percent(bonuses.mitigation)} damage reduction`,
    bonuses.speed !== undefined && `+${percent(bonuses.speed)} movement speed`,
    bonuses.range !== undefined && `+${amount(bonuses.range)} range`,
    bonuses.mana !== undefined && `+${amount(bonuses.mana)} mana`,
    bonuses.manaRegen !== undefined && `+${amount(bonuses.manaRegen)} mana/s`,
    bonuses.hpRegen !== undefined && `+${amount(bonuses.hpRegen)} HP/s`,
  ].filter((part): part is string => typeof part === 'string');
  return parts.join(', ') || ITEMS[id].description;
}

export function skillDescription(id: SkillId, balance: Balance, kingdom = false) {
  const definition = skillDefinition(id);
  return (kingdom && definition.kingdomDescription || definition.description).replace(/\{(percent|amount):([^}]+)\}/g, (_match, format: 'percent' | 'amount', path: string) => {
    const value = resolveBalanceNumber(balance, path, id);
    if (value === undefined) return '';
    return format === 'percent' ? percent(value) : amount(value);
  });
}
