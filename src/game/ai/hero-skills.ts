import { cast, dispatchSkillHooks, skillDefinitions, trainSkill, type SkillId } from '../abilities';
import type { Player, Unit, World } from '../core';

/** How an AI player spends its hero's skill points and uses his abilities: the classic AI and the Kingdom one. */

const AI_SKILL_TRAINING_PROFILES = {
  rallyOpening: ['rally', 'wind', 'discipline', 'resilience', 'cleave', 'inspiration', 'martial', 'ultimate'],
  cleaveOpening: ['cleave', 'martial', 'wind', 'rally', 'resilience', 'discipline', 'inspiration', 'ultimate'],
} as const satisfies Record<string, readonly SkillId[]>;
const AI_ABILITY_USE_ORDER: readonly SkillId[] = ['wind', 'rally', 'cleave'];

export function trainHeroSkills(w: World, p: Player) {
  const trainingOrder = p.id === 2 ? AI_SKILL_TRAINING_PROFILES.cleaveOpening : AI_SKILL_TRAINING_PROFILES.rallyOpening;
  const definitions = skillDefinitions();
  for (const id of trainingOrder) if (definitions.some(definition => definition.id === id)) trainSkill(w, p.id, id);
}

export function useHeroAbilities(w: World, p: Player, hero: Unit | undefined, visible: Unit[], tactics: boolean) {
  const definitions = skillDefinitions();
  const abilityUseDefinitions = [...AI_ABILITY_USE_ORDER.flatMap(id => definitions.filter(definition => definition.id === id)), ...definitions.filter(definition => !AI_ABILITY_USE_ORDER.includes(definition.id as typeof AI_ABILITY_USE_ORDER[number]))];
  dispatchSkillHooks('aiUse', (_id, useAbility) => useAbility({ world: w, player: p, hero, visible, tactics, cast }), abilityUseDefinitions);
}
