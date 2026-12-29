import { cloneDefinition, deepFreeze } from '../core';

export type Ability = string;
export type SkillId = string;

export type SkillBranch = 'Command' | 'Warfare' | 'Endurance' | 'Ultimate';
export type AbilityHotkeySlot = 'normal' | 'ultimate';
export type AuraChannel = 'movement' | 'attackSpeed' | 'attackDamage' | 'damageTaken';
export interface AuraVisualDefinition { ringColor: string; emblem: { style: 'flag' | 'chevrons' | 'shield'; color: string } }
export type AbilityEffectVisual = {
  color: string;
  duration: number;
  radiusSource: string;
  style: string;
};
export interface SkillDefinition {
  id: string;
  name: string;
  branch: SkillBranch;
  active: boolean;
  description: string;
  /** Shown instead of `description` in a Kingdom match, which has no Cohesion (ADR 0017). */
  kingdomDescription?: string;
  prerequisite?: string;
  hotkey?: { slot: AbilityHotkeySlot };
  effect?: AbilityEffectVisual;
  shopTome?: { name: string; description: string };
  auraChannels?: readonly AuraChannel[];
  auraVisual?: AuraVisualDefinition;
}
export type AbilityDefinition = SkillDefinition & { active: true; hotkey: { slot: AbilityHotkeySlot }; effect: AbilityEffectVisual };

export const SKILL_DEFINITION_DATA = {
  rally: { id: 'rally', name: 'Rally', branch: 'Command', active: true, description: 'Unlock troop speed and cohesion burst. Each rank improves speed and restores {amount:balance.tuning.abilities.rallyCohesionPerRank} cohesion.', kingdomDescription: 'Unlock a troop speed burst. Each rank improves it.', hotkey: { slot: 'normal' }, effect: { color: '#ffdf65', duration: 1.3, radiusSource: 'balance.abilities.$ability.radius', style: 'flag' }, auraChannels: ['movement', 'attackSpeed'], auraVisual: { ringColor: '#f6d883', emblem: { style: 'flag', color: '#ffd46e' } } },
  discipline: { id: 'discipline', name: 'Discipline', branch: 'Command', active: false, description: '+{percent:balance.tuning.hero.disciplineHpPerRank} troop HP and faster cohesion recovery per rank.', kingdomDescription: '+{percent:balance.tuning.hero.disciplineHpPerRank} troop HP per rank.', prerequisite: 'rally' },
  inspiration: { id: 'inspiration', name: 'Command Aura', branch: 'Command', active: false, description: '+{percent:balance.tuning.hero.inspirationDamagePerRank} army damage per rank.', prerequisite: 'discipline' },
  cleave: { id: 'cleave', name: 'Sweeping Strike', branch: 'Warfare', active: true, description: 'Unlock a melee area attack. Each rank increases damage.', hotkey: { slot: 'normal' }, effect: { color: '#ffbc65', duration: 0.9, radiusSource: 'balance.abilities.$ability.radius', style: 'sweep' } },
  martial: { id: 'martial', name: 'Martial Training', branch: 'Warfare', active: false, description: '+{percent:balance.tuning.hero.martialDamagePerRank} commander damage and +{percent:balance.tuning.hero.martialAttackSpeedPerRank} attack speed per rank.', prerequisite: 'cleave' },
  warcry: { id: 'warcry', name: 'War Cry', branch: 'Warfare', active: true, description: 'Unlock a nearby army damage buff. Each rank adds +{percent:balance.tuning.combat.warcryDamagePerRank} damage.', prerequisite: 'martial', hotkey: { slot: 'normal' }, effect: { color: '#fb7759', duration: 1.3, radiusSource: 'balance.abilities.$ability.radius', style: 'offense' }, shopTome: { name: 'War Cry tome', description: 'Unlock nearby army damage buff at rank I, without a normal skill slot.' }, auraChannels: ['attackDamage'], auraVisual: { ringColor: '#f49772', emblem: { style: 'chevrons', color: '#f49772' } } },
  wind: { id: 'wind', name: 'Second Wind', branch: 'Endurance', active: true, description: 'Unlock commander healing: {percent:balance.tuning.abilities.windHealBase} HP plus {percent:balance.tuning.abilities.windHealPerRank} per additional rank.', hotkey: { slot: 'normal' }, effect: { color: '#65efa1', duration: 1.3, radiusSource: 'balance.tuning.abilities.windEffectRadius', style: 'heal' } },
  resilience: { id: 'resilience', name: 'Resilience', branch: 'Endurance', active: false, description: '+{percent:balance.tuning.hero.resilienceHpPerRank} commander HP and +{amount:balance.tuning.hero.resilienceRegenPerRank} HP/s regeneration per rank.', prerequisite: 'wind' },
  standfast: { id: 'standfast', name: 'Stand Fast', branch: 'Endurance', active: true, description: 'Unlock temporary nearby troop protection. Ranks improve reduction.', prerequisite: 'resilience', hotkey: { slot: 'normal' }, effect: { color: '#72cdff', duration: 1.3, radiusSource: 'balance.abilities.$ability.radius', style: 'defense' }, shopTome: { name: 'Stand Fast tome', description: 'Unlock nearby army protection at rank I, without a normal skill slot.' }, auraChannels: ['damageTaken'], auraVisual: { ringColor: '#8dd4f0', emblem: { style: 'shield', color: '#8dd4f0' } } },
  ultimate: { id: 'ultimate', name: "Commander's Resolve", branch: 'Ultimate', active: true, description: 'Restore {percent:balance.tuning.abilities.ultimateHeroHeal} hero HP, {percent:balance.tuning.abilities.ultimateTroopHeal} nearby troop HP and full cohesion.', kingdomDescription: 'Restore {percent:balance.tuning.abilities.ultimateHeroHeal} hero HP and {percent:balance.tuning.abilities.ultimateTroopHeal} nearby troop HP.', hotkey: { slot: 'ultimate' }, effect: { color: '#cc9eff', duration: 1.3, radiusSource: 'balance.abilities.$ability.radius', style: 'resolve' } },
} satisfies Record<string, SkillDefinition>;

deepFreeze(SKILL_DEFINITION_DATA);
const definitions = new Map<string, SkillDefinition>(Object.entries(SKILL_DEFINITION_DATA));
export type ShopTomeId = string;
export function isShopTomeId(id: string): id is ShopTomeId { return definitions.get(id)?.shopTome !== undefined; }

export function skillDefinitions(): readonly SkillDefinition[] { return Object.freeze([...definitions.values()]); }
export function skillDefinition(id: string): SkillDefinition {
  const definition = definitions.get(id);
  if (!definition) throw new Error(`Unknown skill definition: ${id}`);
  return definition;
}
export function hasSkillDefinition(id: string): boolean { return definitions.has(id); }
export function shopTomeDefinitions(): readonly (SkillDefinition & { shopTome: NonNullable<SkillDefinition['shopTome']> })[] {
  return Object.freeze(skillDefinitions().filter((definition): definition is SkillDefinition & { shopTome: NonNullable<SkillDefinition['shopTome']> } => !!definition.shopTome));
}
export function shopTomeDefinition(id: string): NonNullable<SkillDefinition['shopTome']> {
  const definition = definitions.get(id);
  if (!definition?.shopTome) throw new Error(`Unknown shop tome: ${id}`);
  return definition.shopTome;
}
export function isAbilityDefinition(definition: SkillDefinition): definition is AbilityDefinition {
  return definition.active && !!definition.hotkey && !!definition.effect;
}
export function abilityDefinitions(): readonly AbilityDefinition[] { return Object.freeze(skillDefinitions().filter(isAbilityDefinition)); }
export function abilityDefinition(id: string): AbilityDefinition {
  const definition = definitions.get(id);
  if (!definition || !isAbilityDefinition(definition)) throw new Error(`Unknown ability definition: ${id}`);
  return definition;
}
export function hasAbilityDefinition(id: string): boolean {
  const definition = definitions.get(id);
  return !!definition && isAbilityDefinition(definition);
}

export function registerSkillDefinition(definition: SkillDefinition): () => void {
  if (!definition.id.trim()) throw new Error('Skill definition id is required');
  if (definitions.has(definition.id)) throw new Error(`Skill definition is already registered: ${definition.id}`);
  if (definition.active && !isAbilityDefinition(definition)) throw new Error(`Active skill requires ability metadata: ${definition.id}`);
  if (!definition.active && (definition.hotkey || definition.effect)) throw new Error(`Passive skill cannot define ability metadata: ${definition.id}`);
  const entry = deepFreeze(cloneDefinition(definition));
  definitions.set(entry.id, entry);
  return () => {
    if (definitions.get(entry.id) !== entry) return;
    definitions.delete(entry.id);
  };
}

export function registerAbilityDefinition(definition: AbilityDefinition): () => void {
  return registerSkillDefinition(definition);
}
