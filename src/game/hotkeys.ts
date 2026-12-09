import type { Ability } from './config';
import type { Player } from './types';
/** Hero abilities in the order they fill the command card: learned skills, then the ultimate, then tome abilities. */
export const learnedAbilities = (p: Player): Ability[] => [...new Set([...p.abilityOrder, ...(p.skills.ultimate ? ['ultimate' as const] : []), ...p.itemAbilities])];
