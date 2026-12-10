import type { Ability } from './config';
import type { Player } from './types';
import { abilityDefinitions } from './ability-registry';
/** Hero abilities in the order they fill the command card: learned skills, then the ultimate, then tome abilities. */
export const learnedAbilities = (p: Player): Ability[] => [...new Set([
  ...p.abilityOrder,
  ...abilityDefinitions().filter(definition => definition.hotkey.slot === 'ultimate' && p.skills[definition.id] > 0).map(definition => definition.id),
  ...p.itemAbilities,
])];
