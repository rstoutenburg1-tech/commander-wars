import { ITEMS, SKILLS, type ItemId, type SkillId } from './config';
import type { Balance } from './balance';
import { unitDefinition } from './unit-registry';

const percent = (value: number) => `${Math.round(value * 100)}%`;
const amount = (value: number) => Number.isInteger(value) ? `${value}` : `${Number(value.toFixed(2))}`;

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

export function skillDescription(id: SkillId, balance: Balance) {
  const tuning = balance.tuning;
  switch (id) {
    case 'rally': return `Unlock troop speed and cohesion burst. Each rank improves speed and restores ${amount(tuning.abilities.rallyCohesionPerRank)} cohesion.`;
    case 'discipline': return `+${percent(tuning.hero.disciplineHpPerRank)} troop HP and faster cohesion recovery per rank.`;
    case 'inspiration': return `+${percent(tuning.hero.inspirationDamagePerRank)} army damage per rank.`;
    case 'cleave': return SKILLS.cleave.description;
    case 'martial': return `+${percent(tuning.hero.martialDamagePerRank)} commander damage and +${percent(tuning.hero.martialAttackSpeedPerRank)} attack speed per rank.`;
    case 'warcry': return `Unlock a nearby army damage buff. Each rank adds +${percent(tuning.combat.warcryDamagePerRank)} damage.`;
    case 'wind': return `Unlock commander healing: ${percent(tuning.abilities.windHealBase)} HP plus ${percent(tuning.abilities.windHealPerRank)} per additional rank.`;
    case 'resilience': return `+${percent(tuning.hero.resilienceHpPerRank)} commander HP and +${amount(tuning.hero.resilienceRegenPerRank)} HP/s regeneration per rank.`;
    case 'standfast': return SKILLS.standfast.description;
    case 'ultimate': return `Restore ${percent(tuning.abilities.ultimateHeroHeal)} hero HP, ${percent(tuning.abilities.ultimateTroopHeal)} nearby troop HP and full cohesion.`;
  }
}
