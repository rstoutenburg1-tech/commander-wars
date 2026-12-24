import { commandRegiment, createWorld, spawn, type Unit, type World } from '../../src/game/core';
import { startPlaces } from './places';

type TroopKind = 'footman' | 'archer' | 'musketeer' | 'knight';

/** Two regiments facing across open ground of the default Map (no AI, no production), for the combat spacing tests (#118). */
export function meleeWorld(kindA: TroopKind = 'footman', kindB: TroopKind = kindA, count = 40, gap = 40) {
  const world: World = createWorld();
  world.aiEnabled = false;
  for (const player of world.players) player.production.interval = 0;
  world.units = world.units.filter(unit => unit.kind === 'base' || unit.kind === 'gate');
  const centre = { x: -40, z: 0 };
  const place = (team: 0 | 1, kind: TroopKind, direction: 1 | -1) => {
    const places = startPlaces('broad', count, direction > 0 ? Math.PI : 0), units: Unit[] = [];
    for (let index = 0; index < count; index++) {
      const slot = places[index];
      units.push(spawn(world, team, kind, { x: centre.x + slot.x, z: centre.z + direction * gap / 2 + slot.z }, 0));
    }
    return units;
  };
  const a = place(0, kindA, -1), b = place(1, kindB, 1);
  commandRegiment(world, 0, 0, 'advance', { x: centre.x, z: centre.z + gap / 2 });
  commandRegiment(world, 1, 0, 'advance', { x: centre.x, z: centre.z - gap / 2 });
  return { world, a, b, centre };
}
