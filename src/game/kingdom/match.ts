import { spawn, type World } from '../core';
import { unitDefinitionWithFlag, type Kind } from '../units';
import { kingdomHome } from './home';

export const isKingdom = (w: World) => w.kingdom !== undefined;

/** What an open seat begins with besides its stock: the hero, and one builder beside him, who belongs to no Regiment. */
export function spawnKingdomSeat(w: World, team: number) {
  const at = kingdomHome(w, team).heroSpawn;
  spawn(w, team, unitDefinitionWithFlag('hero').id as Kind, { ...at });
  spawn(w, team, unitDefinitionWithFlag('builder').id as Kind, { x: at.x + w.balance.kingdom.builderBeside, z: at.z }, -1);
}
