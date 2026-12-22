import { isEngaged } from '../../src/game/combat';
import type { Unit, World } from '../../src/game/core';

export { createWorld, defaultSettings, distance, enemies, step } from '../../src/game/core';
export type { Unit, World } from '../../src/game/core';
export const isEngagedRegiment = (world: World, unit: Unit) => isEngaged(world.regiments.find(regiment => regiment.team === unit.team && regiment.index === unit.regiment), world.time);
