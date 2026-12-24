import { bodyFits, home, spawn, type Player, type World } from '../core';
import { hasUnitFlag, statsFor, unitDefinitionWithFlag, type Kind } from '../units';
import { buildingBox } from './body';
import { isFinished } from './buildings';
import { tellSeat } from './notice';
import { exitPoint, ownSide } from './training';

/**
 * A fallen hero returns at the finished Keep after the usual time (ADR 0016). With no finished Keep the count stops at zero and
 * `Player.heroWaiting` is set: he comes as soon as a Keep is finished.
 */
export function stepHeroReturn(w: World, player: Player, dt: number) {
  if (player.respawn > 0) {
    player.respawn -= dt;
    if (player.respawn > 0) return;
    player.respawn = 0;
  } else if (!player.heroWaiting) return;
  const keep = w.units.find(u => u.team === player.id && u.hp > 0 && isFinished(u) && hasUnitFlag(u.kind, 'keep'));
  if (!keep) {
    if (!player.heroWaiting) tellSeat(w, player.id, 'Your hero is waiting for a Keep to return to.');
    player.heroWaiting = true;
    return;
  }
  const at = home(w, player.id);
  // A Keep finished this very step is not yet where the seat is at home: he comes on the next.
  if (at.base.x !== keep.x || at.base.z !== keep.z) { player.heroWaiting = true; return; }
  delete player.heroWaiting;
  const kind = unitDefinitionWithFlag('hero').id as Kind, radius = statsFor(w, kind).radius, box = buildingBox(w, keep)!;
  // His point, unless a wall or a building is in the way: then beside the Keep, on its own side.
  const open = bodyFits(at.heroSpawn, radius, w.map, w.structures, w.units) && ownSide(w, keep, box, at.heroSpawn);
  spawn(w, player.id, kind, { ...open ? at.heroSpawn : exitPoint(w, keep, radius, at.heroSpawn) ?? at.heroSpawn });
}
