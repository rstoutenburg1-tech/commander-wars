import { spawn, type World } from '../core';
import { unitDefinitionWithFlag, type Kind } from '../units';
import { kingdomHome } from './home';

export const isKingdom = (w: World) => w.kingdom !== undefined;

/** What an open seat begins with besides its stock: a finished Keep at its start, the hero before it, and one builder beside him, who belongs to no Regiment. */
export function spawnKingdomSeat(w: World, team: number) {
  const { x, z } = w.kingdom!.starts.find(start => start.site === w.map.territories[team].site)!, definition = unitDefinitionWithFlag('keep');
  const keep = spawn(w, team, definition.id as Kind, { x, z }, -1);
  keep.footprint = { ...definition.footprint!, yaw: 0 };
  const at = kingdomHome(w, team).heroSpawn;
  spawn(w, team, unitDefinitionWithFlag('hero').id as Kind, { ...at });
  spawn(w, team, unitDefinitionWithFlag('builder').id as Kind, { x: at.x + w.balance.kingdom.builderBeside, z: at.z }, -1);
}
