import { abilityDefinitions, type Ability } from './ability-registry';
import type { Player } from '../core';
/** Hero abilities in the order they fill the command card: learned skills, then the ultimate, then tome abilities. */
export const learnedAbilities = (p: Player): Ability[] => [...new Set([
  ...p.abilityOrder,
  ...abilityDefinitions().filter(definition => definition.hotkey.slot === 'ultimate' && p.skills[definition.id] > 0).map(definition => definition.id),
  ...p.itemAbilities,
])];
