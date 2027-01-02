import { bodyFits, home, spawn, type Player, type World } from '../core';
import { hasUnitFlag, statsFor, unitDefinitionWithFlag, type Kind } from '../units';
import { buildingBox } from './body';
import { isFinished } from './buildings';
import { exitPoint, ownSide } from './training';

/** A fallen hero returns at the Keep after the usual time (ADR 0016). */
export function stepHeroReturn(w: World, player: Player, dt: number) {
  if (player.respawn <= 0) return;
  player.respawn -= dt;
  if (player.respawn > 0) return;
  player.respawn = 0;
  const keep = w.units.find(u => u.team === player.id && u.hp > 0 && isFinished(u) && hasUnitFlag(u.kind, 'keep'));
  // It has fallen in this very step: the seat is out at the end of it.
  if (!keep) return;
  const at = home(w, player.id);
  const kind = unitDefinitionWithFlag('hero').id as Kind, radius = statsFor(w, kind).radius, box = buildingBox(w, keep)!;
  // His point, unless a wall or a building is in the way: then beside the Keep, on its own side.
  const open = bodyFits(at.heroSpawn, radius, w.map, w.structures, w.units) && ownSide(w, keep, box, at.heroSpawn);
  spawn(w, player.id, kind, { ...open ? at.heroSpawn : exitPoint(w, keep, radius, at.heroSpawn) ?? at.heroSpawn });
}
