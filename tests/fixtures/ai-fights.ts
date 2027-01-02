import { createWorld, defaultSettings, distance, enemies, isEngagedRegiment, step, type Unit, type World } from './ai-fights-support';
import { nearestEnemy } from './engagement-scenario';
import { gateInTheWay } from '../../src/game/structures';
import { inMerchantZone } from '../../src/game/items';

// A seeded four-seat AI match, watched for its first large fights (#140). "Seeded" means an alliance layout: the rules are deterministic.

/**
 * `pursuit`: inside the measuring window (from when the fight was seen until its ten seconds are measured) a Regiment of either
 * side received a Retreat order or started routing (#150): one side runs and the other chases, so it is not a standing fight and
 * its striking share says nothing about whether soldiers fight. Its idle limit still holds.
 *
 * `siege` (#212, owner decision 2026-12-19): soldiers whose nearest enemy is behind a shut Gate cannot reach it, so they are left out of the soldiers
 * counted; a fight with fewer than 3 soldiers left on its smaller side in every measured second is a siege across a shut Gate. Its share is not
 * scored and its soldiers are not held to the idle limit (a besieger waits for a place at the Gate; a defender cannot strike through it).
 *
 * Owner decision 2026-12-21: in any fight, a soldier whose enemies are all on the other side of a shut Gate or a wall is not idle, so a line can be
 * held just inside a Gate. One enemy within reach (IDLE_REACH) on the soldier's own side and the idle limit holds.
 *
 * Owner decision 2026-12-22 (#225): a soldier inside the merchant's safe circle (`inMerchantZone`, the rules' own test) counts neither in the
 * striking share nor toward the idle limit, because nobody may fight there. One outside it is held as before, whatever stands in the circle.
 *
 * `safe`: leaving those out left fewer than 3 soldiers on the smaller side in every measured second, so its share says nothing and is not scored.
 * The soldiers outside the circle are still held to the idle limit.
 */
export interface FightReport { safe: boolean; siege: boolean; start: number; soldiers: number; shares: number[]; worstIdle: number; pursuit: boolean }

/** A melee soldier that is free to fight: not garrisoned, and not on a Move or Retreat order (those soldiers do not look for enemies). */
/** Metres to the nearest enemy troop within which a soldier counts as being in the fight. */
const CLOSE = 12;
/** Metres to an enemy troop within which a soldier that neither moves nor strikes counts as idle. */
const IDLE_REACH = 25;
/** True when the straight line from a to b crosses a base wall or a gate wall of the Map, or a shut Gate. */
export function wallBetween(world: World, a: Unit, b: Unit): boolean {
  if (gateInTheWay(world, a, b, [a.garrison ?? -1, b.garrison ?? -1])) return true;
  const side = (p: { x: number; z: number }, q: { x: number; z: number }, r: { x: number; z: number }) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x) > 0;
  return (world.map.fortifications ?? []).some(entry => [entry.baseWall, ...entry.gateWall].some(line => line.some((from, i) => {
    const to = line[i + 1];
    return to !== undefined && side(a, b, from) !== side(a, b, to) && side(from, to, a) !== side(from, to, b);
  })));
}
/** True when an enemy within IDLE_REACH (the same enemies as nearestEnemy) has no wall or shut Gate between it and the soldier. */
export const enemyOnThisSide = (world: World, unit: Unit) => world.units.some(other => other.hp > 0 && enemies(world, unit.team, other.team) && other.kind !== 'base' && other.kind !== 'gate'
  && distance(unit, other) <= IDLE_REACH && !wallBetween(world, unit, other));
const isMelee = (unit: Unit) => (unit.kind === 'footman' || unit.kind === 'knight') && unit.garrison === undefined && unit.order !== 'retreat' && unit.order !== 'move';

export function watchAiFights(alliance: number[], wanted = 3, limitSeconds = 900, dt = 0.05, resume?: World): FightReport[] {
  const settings = defaultSettings();
  settings.slots.forEach((slot, index) => { slot.controller = 'ai'; slot.difficulty = 'normal'; slot.alliance = alliance[index]; });
  const world: World = resume ?? createWorld(settings);
  const lastStrike = new Map<number, number>(), previous = new Map<number, number>(), lastPlace = new Map<number, { x: number; z: number }>(), idle = new Map<number, number>();
  // `start` is first contact: the first blow any watched soldier lands after the fight was seen.
  const trackers: { seen: number; start?: number; members: Unit[]; regiments: Set<string>; shares: number[]; worstIdle: number; pursuit: boolean; mostNear: number; mostCounted: number }[] = [];
  let lastStart = -Infinity;
  for (let tick = 0; tick < limitSeconds / dt && world.winner === null; tick++) {
    step(world, dt);
    const troops = world.units.filter(unit => unit.hp > 0 && isMelee(unit));
    for (const unit of troops) {
      const struck = unit.attackTimer > (previous.get(unit.id) ?? 0) + 1e-6;
      if (struck) lastStrike.set(unit.id, world.time);
      previous.set(unit.id, unit.attackTimer);
      const last = lastPlace.get(unit.id), moved = !last || Math.hypot(unit.x - last.x, unit.z - last.z) > 0.02;
      lastPlace.set(unit.id, { x: unit.x, z: unit.z });
      const enemy = nearestEnemy(world, unit);
      idle.set(unit.id, !enemy || inMerchantZone(unit, world.map) || distance(unit, enemy) > IDLE_REACH || struck || moved || !enemyOnThisSide(world, unit) ? 0 : (idle.get(unit.id) ?? 0) + dt);
    }
    const active = new Set(troops.map(unit => unit.id));
    for (const tracker of trackers) {
      // A Regiment of the fight that is ordered to Retreat or routs while it is measured makes it a pursuit.
      if (tracker.shares.length < 10 && world.regiments.some(regiment => tracker.regiments.has(`${regiment.team}:${regiment.index}`) && (regiment.movement === 'retreat' || (regiment as { routing?: boolean }).routing === true))) tracker.pursuit = true;
      if (tracker.start === undefined) {
        if (tracker.members.some(unit => lastStrike.get(unit.id) !== undefined && lastStrike.get(unit.id)! >= tracker.seen)) tracker.start = world.time; else continue;
      }
      const index = Math.floor(world.time - tracker.start);
      for (const unit of tracker.members) if (unit.hp > 0 && tracker.shares.length < 10 && world.time - tracker.start > 1) tracker.worstIdle = Math.max(tracker.worstIdle, active.has(unit.id) ? idle.get(unit.id) ?? 0 : 0);
      if (index >= 1 && index <= 10 && tracker.shares.length < index) {
        // Soldiers with an enemy troop within CLOSE metres (the rest are still walking in); a blow at anything (a Gate or Keep too) counts as striking.
        // A side that outnumbers the other cannot all reach it, so the share is that of the smaller side: nobody on it should stand back.
        const near = tracker.members.filter(unit => { const enemy = unit.hp > 0 ? nearestEnemy(world, unit) : undefined; return enemy !== undefined && distance(unit, enemy) <= CLOSE && !gateInTheWay(world, unit, enemy, [unit.garrison ?? -1, enemy.garrison ?? -1]); });
        const sides = new Map<number, Unit[]>();
        for (const unit of near) { const alliance = world.players[unit.team].alliance, list = sides.get(alliance); if (list) list.push(unit); else sides.set(alliance, [unit]); }
        tracker.mostNear = Math.max(tracker.mostNear, sides.size ? Math.min(...[...sides.values()].map(list => list.length)) : 0);
        // Those in the merchant's circle are left out (#225). A side left with nobody adds nothing (0 never raises the best share).
        const smaller = [...sides.values()].map(list => list.filter(unit => !inMerchantZone(unit, world.map))).sort((x, y) => x.length - y.length)[0] ?? [];
        tracker.mostCounted = Math.max(tracker.mostCounted, smaller.length);
        tracker.shares.push(smaller.length ? smaller.filter(unit => lastStrike.get(unit.id) !== undefined && world.time - lastStrike.get(unit.id)! <= unit.cooldown + 0.25).length / smaller.length : near.length ? 0 : 1);
      }
    }
    if (trackers.length < wanted && tick % 10 === 0 && world.time - lastStart > 30) {
      const fight = largeFight(world, troops);
      if (fight) { trackers.push({ seen: world.time, members: fight, regiments: new Set(fight.map(unit => `${unit.team}:${unit.regiment}`)), shares: [], worstIdle: 0, pursuit: false, mostNear: 0, mostCounted: 0 }); lastStart = world.time; }
    }
    if (trackers.length >= wanted && trackers.every(tracker => tracker.shares.length >= 10 || tracker.start === undefined && world.time - tracker.seen > 60)) break;
  }
  return trackers.filter(tracker => tracker.start !== undefined).map(tracker => ({ start: tracker.start!, soldiers: tracker.members.length, shares: tracker.shares, worstIdle: tracker.worstIdle, pursuit: tracker.pursuit, siege: tracker.mostNear < 3, safe: tracker.mostNear >= 3 && tracker.mostCounted < 3 }));
}

/** Engaged melee soldiers linked within 25 m of each other; a component with three or more soldiers of each of two enemy teams is a large fight. */
export function largeFight(world: World, troops: readonly Unit[]) {
  const engaged = troops.filter(unit => isEngagedRegiment(world, unit));
  const parent = new Map<number, number>();
  const find = (id: number): number => { let root = id; while (parent.get(root) !== root) root = parent.get(root)!; return root; };
  for (const unit of engaged) parent.set(unit.id, unit.id);
  for (let a = 0; a < engaged.length; a++) for (let b = a + 1; b < engaged.length; b++) if (Math.abs(engaged[a].x - engaged[b].x) < 25 && distance(engaged[a], engaged[b]) < 25) parent.set(find(engaged[a].id), find(engaged[b].id));
  const groups = new Map<number, Unit[]>();
  for (const unit of engaged) { const root = find(unit.id), list = groups.get(root); if (list) list.push(unit); else groups.set(root, [unit]); }
  for (const members of groups.values()) {
    const byTeam = new Map<number, number>();
    for (const unit of members) byTeam.set(unit.team, (byTeam.get(unit.team) ?? 0) + 1);
    const big = [...byTeam.entries()].filter(([, count]) => count >= 3).map(([team]) => team);
    if (big.length >= 2 && big.some(a => big.some(b => world.players[a].alliance !== world.players[b].alliance))) return members;
  }
  return undefined;
}
