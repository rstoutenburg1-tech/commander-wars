import type { Player } from '../core';
import type { Ability } from './ability-registry';

export const abilityRank = (player: Player, ability: Ability) => player.skills[ability] + (player.itemAbilities.includes(ability) ? 1 : 0);
