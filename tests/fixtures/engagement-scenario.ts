import { commandRegiment, createWorld, distance, enemies, spawn, step, type Unit, type World } from '../../src/game/core';
import { troopFormationSlots, type Formation } from '../../src/game/combat';
import { statsFor } from '../../src/game/units';

type TroopKind = 'footman' | 'archer' | 'musketeer' | 'knight';

/** Two regiments of `count` soldiers in the same formation facing across open ground, ordered to attack (#140). */
export function engagementWorld(formation: Formation, kind: TroopKind, count = 20, gap = 60) {
  const world: World = createWorld();
  world.aiEnabled = false;
  for (const player of world.players) player.production.interval = 0;
  world.units = world.units.filter(unit => unit.kind === 'base' || unit.kind === 'gate');
  const centre = { x: -40, z: 0 };
  const sides: Unit[][] = [];
  for (const [team, direction] of [[0, -1], [1, 1]] as const) {
    const facing = direction > 0 ? Math.PI : 0;
    const regiment = world.regiments.find(entry => entry.team === team && entry.index === 0)!;
    regiment.formation = formation;
    const troops = Array.from({ length: count }, () => spawn(world, team, kind, { x: centre.x, z: centre.z + direction * gap / 2 }, 0));
    const slots = troopFormationSlots(formation, troops, facing, world.balance);
    troops.forEach(unit => { const slot = slots.get(unit.id)!; unit.x = centre.x + slot.x; unit.z = centre.z + direction * gap / 2 + slot.z; unit.goal = { x: unit.x, z: unit.z }; });
    sides.push(troops);
  }
  commandRegiment(world, 0, 0, 'advance', { x: centre.x, z: centre.z + gap / 2 });
  commandRegiment(world, 1, 0, 'advance', { x: centre.x, z: centre.z - gap / 2 });
  return { world, sides };
}

const edgeReach = (world: World, unit: Unit, target: Unit) => distance(unit, target) - statsFor(world, target.kind).radius;
const reachOf = (world: World, unit: Unit) => unit.kind === 'hero' ? world.balance.tuning.combat.meleeReach : unit.range;
/** The living enemy nearest to `unit` that it could hit right now, if any. */
export const inReach = (world: World, unit: Unit) => world.units.some(other => other.hp > 0 && enemies(world, unit.team, other.team) && other.kind !== 'base' && other.kind !== 'gate' && edgeReach(world, unit, other) <= reachOf(world, unit) + 0.05);
export const nearestEnemy = (world: World, unit: Unit) => world.units.filter(o => o.hp > 0 && enemies(world, unit.team, o.team) && o.kind !== 'base' && o.kind !== 'gate')
  .reduce((best, o) => !best || distance(unit, o) < distance(unit, best) ? o : best, undefined as Unit | undefined);

export interface WindowStat { second: number; share: Record<number, number>; living: Record<number, number> }

/**
 * Runs the fight and reports, per 1 s window after first contact (any soldier with an enemy in reach), the share of
 * living soldiers per team that struck in the window (attack timer restarted) and the longest idle spell with an enemy
 * within 25 m (seconds).
 */
export function measureEngagement(world: World, sides: Unit[][], seconds = 10, dt = 0.05, maxTicks = 20 * 60) {
  let contact: number | undefined;
  const windows: WindowStat[] = [], lastStrike = new Map<number, number>(), idle = new Map<number, number>(), worstIdle = { value: 0, unit: -1, at: 0 };
  const previous = new Map<number, number>(), lastPlace = new Map<number, { x: number; z: number }>();
  for (let tick = 0; tick < maxTicks; tick++) {
    step(world, dt);
    const troops = sides.flat().filter(unit => unit.hp > 0);
    if (contact === undefined && troops.some(unit => inReach(world, unit))) contact = world.time;
    if (contact === undefined) continue;
    for (const unit of troops) {
      const before = previous.get(unit.id) ?? 0;
      const justStruck = unit.attackTimer > before + 1e-6;
      if (justStruck) lastStrike.set(unit.id, world.time);
      previous.set(unit.id, unit.attackTimer);
      const enemy = nearestEnemy(world, unit);
      const last = lastPlace.get(unit.id), moved = !last || Math.hypot(unit.x - last.x, unit.z - last.z) > 0.02;
      lastPlace.set(unit.id, { x: unit.x, z: unit.z });
      // Idle: standing still without striking while an enemy is within 25 m.
      const run = !enemy || distance(unit, enemy) > 25 || justStruck || moved ? 0 : (idle.get(unit.id) ?? 0) + dt;
      idle.set(unit.id, run);
      if (world.time - contact > 1 && run > worstIdle.value) { worstIdle.value = run; worstIdle.unit = unit.id; worstIdle.at = world.time - contact; }
    }
    if (world.time - contact >= windows.length + 1 - 1e-9) {
      const share: Record<number, number> = {}, living: Record<number, number> = {};
      for (const team of [0, 1]) {
        const members = sides[team].filter(unit => unit.hp > 0);
        living[team] = members.length;
        // Striking: an enemy in reach and a blow landed within the last cooldown (plus a little).
        share[team] = members.length ? members.filter(unit => inReach(world, unit) && lastStrike.get(unit.id) !== undefined && world.time - lastStrike.get(unit.id)! <= unit.cooldown + 0.25).length / members.length : 1;
      }
      windows.push({ second: windows.length + 1, share, living });
      if (windows.length >= seconds) break;
    }
    if (sides.some(side => side.every(unit => unit.hp <= 0))) break;
  }
  return { contact, windows, worstIdle };
}
