import { TEAMS, clamp, clearRoute, compactSignature, copyPoint, distance, navigationSignature, notify, projectWalkable, route, spawn, walkable, allied, enemies, localPlayer, updateVictory, type Point, type Regiment, type World, type Unit } from '../core';
import type { Priority } from './target-priorities';
import { isTroopDefinition, refreshStats, hasUnitFlag, isRangedTroopDefinition, isStructureUnit, statsFor, unitDefinition } from '../units';
import { inMerchantZone, equipmentBonuses } from '../items';
import { blockingGate, gateInTheWay, moveWithGates, leaveTower, captureTerritory } from '../structures';
import { skillDefinition, dispatchSkillHooks, type AuraTickResult } from '../abilities';
import { regimentTroops, troopFormationSlots } from './regiment-movement';
import { PROJECTILE_IMPACT_DURATION, projectileTiming } from './projectiles';
import { meleeHitDelay } from './melee';

function activeAura(w: World, unit: Unit, modifier: 'movement' | 'attackSpeed' | 'attackDamage'): AuraTickResult | undefined {
  const active: AuraTickResult[] = [];
  dispatchSkillHooks('auraTick', (id, hook) => {
    if (!skillDefinition(id).auraChannels?.includes(modifier)) return;
    const aura = hook(w, unit);
    if (aura && aura[modifier] !== undefined) active.push(aura);
  });
  return active.sort((a, b) => b.rank - a.rank)[0];
}
export const matchesPriority = (u: Unit, priority: Priority) => priority === 'ranged' ? isRangedTroopDefinition(u.kind) : u.kind === priority;
export function ordinaryAttackModifier(w: World, attacker: Unit, victim: Unit, meleeAttack = false) {
  const structure = isStructureUnit(victim.kind);
  const ranged = isRangedTroopDefinition(attacker.kind);
  if (structure && ranged && w.players[attacker.team]?.siegeUntil > w.time) return w.balance.attackModifiers.siege;
  const table = meleeAttack ? w.balance.attackModifiers.melee : w.balance.attackModifiers.normal;
  return table[attacker.kind]?.[victim.kind] ?? 1;
}
export function bracedAgainst(w: World, victim: Unit, attacker: Unit) {
  const r = w.regiments.find(r => r.team === victim.team && r.index === victim.regiment);
  return hasUnitFlag(victim.kind, 'frontline') && victim.garrison === undefined && r?.formation === 'wall' && r.cohesion >= w.balance.tuning.combat.shieldWallMinCohesion &&
    Math.cos(Math.atan2(attacker.x - victim.x, attacker.z - victim.z) - r.facing) > w.balance.tuning.combat.frontalCosThreshold;
}
export function clampBoss(w: World, boss: Unit) {
  const center = w.map.boss, radius = center.radius - statsFor(w, boss.kind).radius, d = distance(boss, center);
  if (d > radius) { boss.x = center.x + (boss.x - center.x) / d * radius; boss.z = center.z + (boss.z - center.z) / d * radius; }
}
export function damageUnit(w: World, victim: Unit, attacker: Unit, amount: number) {
  if (victim.hp <= 0 || !enemies(w, attacker.team, victim.team) || inMerchantZone(victim, w.map) || inMerchantZone(attacker, w.map) || w.invulnerable && victim.team === localPlayer(w)) return;
  const victimDefinition = unitDefinition(victim.kind);
  if (gateInTheWay(w, attacker, victim, [attacker.garrison ?? -1, victim.garrison ?? -1, victimDefinition.flags.gate ? victim.id : -1])) return;
  const r = w.regiments.find(r => r.team === victim.team && r.index === victim.regiment);
  const frontal = r && Math.cos(Math.atan2(attacker.x - victim.x, attacker.z - victim.z) - r.facing) > w.balance.tuning.combat.frontalCosThreshold;
  if (r && isTroopDefinition(victim.kind) && victim.garrison === undefined && frontal) {
    const reduction = hasUnitFlag(victim.kind, 'frontline') ? w.balance.formations[r.formation].frontalReduction : w.balance.formations[r.formation].frontalReduction * w.balance.tuning.combat.nonFootmanFrontalFactor;
    amount *= 1 - reduction * r.cohesion / 100;
  }
  if (victimDefinition.flags.hero) amount *= 1 - equipmentBonuses(w.players[victim.team], w.balance).mitigation;
  if (victim.garrison !== undefined) amount *= 1 - w.balance.gates.mitigation;
  dispatchSkillHooks('damageModifier', (id, hook) => {
    if (!skillDefinition(id).auraChannels?.includes('damageTaken')) return;
    const modifier = hook(w, victim, attacker, amount);
    if (modifier !== undefined) amount *= modifier;
  });
  victim.hp -= amount;
  if (victimDefinition.flags.boss && w.players[attacker.team]) w.players[attacker.team].xp += Math.min(amount, victim.hp + amount) * w.balance.tuning.combat.bossXpFraction;
  if (victim.hp <= 0) kill(w, victim, attacker);
}
export function kill(w: World, victim: Unit, attacker: Unit) {
  if (!enemies(w, attacker.team, victim.team)) return;
  victim.hp = 0;
  leaveTower(w, victim);
  const p = w.players[attacker.team];
  const definition = unitDefinition(victim.kind);
  if (p && attacker.team !== victim.team) { p.gold += w.balance.stats[definition.statsKey].cost * w.balance.rules.killBounty; p.xp += w.balance.stats[definition.statsKey].xp; }
  const regiment = w.regiments.find(r => r.team === victim.team && r.index === victim.regiment);
  if (regiment && isTroopDefinition(victim.kind)) regiment.cohesion = clamp(regiment.cohesion - w.balance.cohesion.casualtyLoss, 0, 100);
  if (definition.flags.gate) {
    const gate = w.gates.find(g => g.id === victim.id);
    if (gate) { gate.open = true; gate.tower = false; gate.towerRemaining = 0; for (const id of [...gate.garrison]) { const u = w.units.find(u => u.id === id); if (u) leaveTower(w, u); } }
    notify(w, `${TEAMS[victim.team].name} gate breached.`);
  }
  if (definition.flags.boss && p) { p.gold += w.balance.boss.gold; p.ore += w.balance.boss.ore; notify(w, `${TEAMS[p.id].name} defeated the Iron Golem: +${w.balance.boss.gold} gold, +${w.balance.boss.ore} ore.`); }
  if (definition.flags.hero) {
    const owner = w.players[victim.team];
    owner.respawn = w.balance.rules.hero.respawn[owner.tier - 1];
    owner.level = Math.max(1, owner.level - w.balance.rules.hero.deathLevels); refreshStats(w, victim.team);
    owner.xp = 0;
    dispatchSkillHooks('onHeroDeath', (_id, hook) => hook(w, owner));
    for (const r of w.regiments.filter(r => r.team === victim.team)) r.cohesion = clamp(r.cohesion - w.balance.cohesion.heroDeathLoss, 0, 100);
    notify(w, `${TEAMS[victim.team].name} commander fell. Respawning in ${owner.respawn}s.`);
  }
  if (definition.flags.keep) {
    w.players[victim.team].eliminated = true;
    for (const u of w.units) if (u.team === victim.team) u.hp = 0;
    notify(w, `${TEAMS[victim.team].name} base destroyed.`);
    if (p) captureTerritory(w, victim.team, p.id);
    updateVictory(w);
  }
}

interface UnitSpatialHash { cellSize: number; cells: Map<string, Unit[]>; radii: Map<number, number> }
interface TargetSpatialHash { cellSize: number; cells: Map<string, Unit[]>; maxRadius: number; keys: Map<number, string> }
function cellKey(x: number, z: number, size: number) { return `${Math.floor(x / size)},${Math.floor(z / size)}`; }
function separationCellSize(w: World, units: readonly Unit[]) {
  const factor = w.balance.tuning.steering.separationDistanceFactor;
  let largestRadius = 0;
  for (const unit of units) if (unit.hp > 0 && unit.garrison === undefined && !isStructureUnit(unit.kind)) largestRadius = Math.max(largestRadius, statsFor(w, unit.kind).radius);
  return Math.max(1, largestRadius * 2 * factor);
}
function unitSpatialHash(w: World, units: readonly Unit[]): UnitSpatialHash {
  const factor = w.balance.tuning.steering.separationDistanceFactor;
  let largestRadius = 0;
  const radii = new Map<number, number>();
  for (const unit of units) if (unit.hp > 0 && unit.garrison === undefined && !isStructureUnit(unit.kind)) {
    const radius = statsFor(w, unit.kind).radius;
    radii.set(unit.id, radius);
    largestRadius = Math.max(largestRadius, radius);
  }
  const cellSize = Math.max(1, largestRadius * 2 * factor);
  const cells = new Map<string, Unit[]>();
  for (const unit of units) {
    if (unit.hp <= 0 || unit.garrison !== undefined || isStructureUnit(unit.kind)) continue;
    const key = cellKey(unit.x, unit.z, cellSize), cell = cells.get(key);
    if (cell) cell.push(unit); else cells.set(key, [unit]);
  }
  return { cellSize, cells, radii };
}
function targetSpatialHash(w: World, units: readonly Unit[]): TargetSpatialHash {
  const tune = w.balance.tuning.combat;
  let maxRadius = 0, maxWeaponRange = 0;
  for (const unit of units) {
    maxRadius = Math.max(maxRadius, statsFor(w, unit.kind).radius);
    maxWeaponRange = Math.max(maxWeaponRange, unit.range + w.balance.gates.rangeBonus + tune.garrisonAwarenessBonus, unit.range + tune.holdAwarenessBonus);
  }
  const maxDoctrineAggro = Math.max(...Object.values(w.balance.doctrine).map(doctrine => doctrine.aggro));
  const maxAcquireRange = Math.max(maxWeaponRange, Math.max(maxDoctrineAggro, tune.defaultAwareness, tune.bossAwareness, maxWeaponRange) + tune.acquireRangeMargin);
  const cellSize = Math.max(1, (maxAcquireRange + maxRadius) / 2);
  const cells = new Map<string, Unit[]>();
  const keys = new Map<number, string>();
  for (const unit of units) {
    const key = cellKey(unit.x, unit.z, cellSize), cell = cells.get(key);
    if (cell) cell.push(unit); else cells.set(key, [unit]);
    keys.set(unit.id, key);
  }
  return { cellSize, cells, maxRadius, keys };
}
function updateTargetSpatialHash(hash: TargetSpatialHash, unit: Unit) {
  const previous = hash.keys.get(unit.id), next = cellKey(unit.x, unit.z, hash.cellSize);
  if (previous === next) return;
  const oldCell = previous === undefined ? undefined : hash.cells.get(previous);
  if (oldCell) {
    const index = oldCell.findIndex(candidate => candidate.id === unit.id);
    if (index >= 0) oldCell.splice(index, 1);
    if (!oldCell.length) hash.cells.delete(previous!);
  }
  const nextCell = hash.cells.get(next);
  if (nextCell) nextCell.push(unit); else hash.cells.set(next, [unit]);
  hash.keys.set(unit.id, next);
}
function visitTargetCandidates(hash: TargetSpatialHash, unit: Unit, range: number, visit: (target: Unit) => void) {
  const reach = range + hash.maxRadius, size = hash.cellSize;
  const minX = Math.floor((unit.x - reach) / size), maxX = Math.floor((unit.x + reach) / size);
  const minZ = Math.floor((unit.z - reach) / size), maxZ = Math.floor((unit.z + reach) / size);
  for (let cellZ = minZ; cellZ <= maxZ; cellZ++) for (let cellX = minX; cellX <= maxX; cellX++) {
    const cell = hash.cells.get(`${cellX},${cellZ}`);
    if (cell) for (const target of cell) visit(target);
  }
}
function separationVector(w: World, unit: Unit, hash: UnitSpatialHash): Point {
  const tune = w.balance.tuning.steering;
  let x = 0, z = 0;
  const cellX = Math.floor(unit.x / hash.cellSize), cellZ = Math.floor(unit.z / hash.cellSize), radius = hash.radii.get(unit.id)!;
  for (let z = -1; z <= 1; z++) for (let xCell = -1; xCell <= 1; xCell++) {
    const cell = hash.cells.get(`${cellX + xCell},${cellZ + z}`);
    if (!cell) continue;
    for (const other of cell) {
      if (other.id === unit.id) continue;
      const dx = unit.x - other.x, dz = unit.z - other.z, d = Math.hypot(dx, dz);
      const minimum = (radius + hash.radii.get(other.id)!) * tune.separationDistanceFactor;
      if (d >= minimum) continue;
      const angle = d > 0.001 ? Math.atan2(dz, dx) : (unit.id * 1.618 + other.id * 0.754) % (Math.PI * 2);
      const weight = (minimum - d) / minimum;
      x += Math.cos(angle) * weight; z += Math.sin(angle) * weight;
    }
  }
  const magnitude = Math.hypot(x, z);
  if (magnitude > 1) { x /= magnitude; z /= magnitude; }
  return { x, z };
}
function pathLengths(points: readonly Point[]) {
  const lengths = [0];
  for (let index = 1; index < points.length; index++) lengths.push(lengths[index - 1] + distance(points[index - 1], points[index]));
  return lengths;
}
function projectOnPath(point: Point, points: readonly Point[], lengths: readonly number[]) {
  let bestDistance = Infinity, bestProgress = 0;
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1], b = points[index], dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
    if (length < 1e-6) continue;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.z - a.z) * dz) / (length * length)));
    const x = a.x + dx * t, z = a.z + dz * t, error = Math.hypot(point.x - x, point.z - z);
    if (error < bestDistance || error === bestDistance && lengths[index - 1] > bestProgress) {
      bestDistance = error; bestProgress = lengths[index - 1] + length * t;
    }
  }
  return bestProgress;
}
function pointOnPath(progress: number, points: readonly Point[], lengths: readonly number[]) {
  const total = lengths.at(-1) ?? 0, at = Math.max(0, Math.min(total, progress));
  for (let index = 1; index < points.length; index++) {
    if (at > lengths[index] && index < points.length - 1) continue;
    const a = points[index - 1], b = points[index], span = lengths[index] - lengths[index - 1];
    const fraction = span > 1e-6 ? Math.max(0, Math.min(1, (at - lengths[index - 1]) / span)) : 1;
    const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz) || 1;
    return { point: { x: a.x + dx * fraction, z: a.z + dz * fraction }, normal: { x: -dz / length, z: dx / length }, tangent: { x: dx / length, z: dz / length } };
  }
  const last = points.at(-1) ?? { x: 0, z: 0 }, prior = points.at(-2) ?? last;
  const dx = last.x - prior.x, dz = last.z - prior.z, length = Math.hypot(dx, dz) || 1;
  return { point: { ...last }, normal: { x: -dz / length, z: dx / length }, tangent: { x: dx / length, z: dz / length } };
}
function offsetAlongPath(offset: Point, facing: number, tangent: Point): Point {
  const forward = { x: Math.sin(facing), z: Math.cos(facing) }, side = { x: Math.cos(facing), z: -Math.sin(facing) };
  const along = offset.x * forward.x + offset.z * forward.z, across = offset.x * side.x + offset.z * side.z;
  return { x: along * tangent.x + across * tangent.z, z: along * tangent.z - across * tangent.x };
}
function formationRouteShift(w: World, center: Point, normal: Point, offsets: readonly Point[]) {
  if (!offsets.length) return 0;
  let extent = 0;
  for (const offset of offsets) extent = Math.max(extent, Math.abs(offset.x) + Math.abs(offset.z));
  const margin = w.balance.tuning.steering.formationClearanceMargin;
  const increment = w.balance.tuning.steering.routeClearanceSearchStep, steps = Math.ceil((extent + margin) / increment);
  let best = 0, bestCount = -1, bestMagnitude = Infinity;
  for (let step = 0; step <= steps; step++) for (const side of step === 0 ? [1] : [1, -1]) {
    const shift = step * increment * side, magnitude = Math.abs(shift);
    let clear = 0;
    for (const offset of offsets) {
      const target = { x: center.x + normal.x * shift + offset.x, z: center.z + normal.z * shift + offset.z };
      if ([target, { x: target.x + margin, z: target.z }, { x: target.x - margin, z: target.z }, { x: target.x, z: target.z + margin }, { x: target.x, z: target.z - margin }]
        .every(point => walkable(point, w.map, w.structures, w.units))) clear++;
    }
    if (clear > bestCount || clear === bestCount && magnitude < bestMagnitude) { best = shift; bestCount = clear; bestMagnitude = magnitude; }
    if (clear === offsets.length) return shift;
  }
  return best;
}
function formationAwareRoute(w: World, regiment: Pick<Regiment, 'anchor' | 'goal' | 'formation' | 'facing'>, troops: readonly Unit[]) {
  const points = [copyPoint(regiment.anchor), ...route(regiment.anchor, regiment.goal, w.map, w.structures, w.units).map(copyPoint)];
  if (points.length <= 2) return points;
  const adjusted = points.map(point => ({ ...point }));
  for (let index = 1; index < points.length - 1; index++) {
    const previous = points[index - 1], next = points[index + 1], dx = next.x - previous.x, dz = next.z - previous.z;
    const length = Math.hypot(dx, dz) || 1, tangent = { x: dx / length, z: dz / length }, normal = { x: -tangent.z, z: tangent.x };
    const slots = troopFormationSlots(regiment.formation, troops, regiment.facing, w.balance);
    const offsets = [...slots.values()].map(slot => offsetAlongPath(slot, regiment.facing, tangent));
    const shift = formationRouteShift(w, points[index], normal, offsets);
    adjusted[index] = { x: points[index].x + normal.x * shift, z: points[index].z + normal.z * shift };
  }
  return adjusted;
}
function reformSlotAssignment(troops: readonly Unit[], destinations?: ReadonlyMap<number, Point>) {
  const slots: Record<number, Point> = {};
  for (const ranged of [false, true]) {
    const members = troops.filter(unit => isRangedTroopDefinition(unit.kind) === ranged);
    const pairs = members.flatMap((unit, unitIndex) => members.map((slot, slotIndex) => ({ unitIndex, slotIndex, distance: distance(unit, destinations?.get(slot.id) ?? slot.goal), unitId: unit.id })));
    pairs.sort((a, b) => a.distance - b.distance || a.unitId - b.unitId || a.slotIndex - b.slotIndex);
    const assignedUnits = new Set<number>(), assignedSlots = new Set<number>();
    for (const pair of pairs) {
      if (assignedUnits.has(pair.unitIndex) || assignedSlots.has(pair.slotIndex)) continue;
      assignedUnits.add(pair.unitIndex); assignedSlots.add(pair.slotIndex);
      slots[members[pair.unitIndex].id] = copyPoint(destinations?.get(members[pair.slotIndex].id) ?? members[pair.slotIndex].goal);
      if (assignedUnits.size === members.length) break;
    }
  }
  return slots;
}
function regimentMarchGoals(w: World, navSignature: string) {
  const goals = new Map<number, Point>();
  for (const regiment of w.regiments) {
    if (regiment.movement === 'hold') { regiment.march = undefined; continue; }
    const troops = regimentTroops(w, regiment).filter(troop => troop.movementGroup === undefined);
    if (!troops.length) continue;
    let march = regiment.march;
    const formationSignature = `${regiment.formation}|${troops.map(troop => `${troop.id}:${troop.kind}`).join(',')}`;
    if (!march || march.navigationSignature !== navSignature || march.formationSignature !== formationSignature || distance(march.goal, regiment.goal) > 1 || !march.individual && !march.points.length) {
      const slots = troopFormationSlots(regiment.formation, troops, regiment.facing, w.balance);
      const spread = Math.max(...troops.map(troop => {
        const slot = slots.get(troop.id)!;
        return distance(troop, { x: regiment.anchor.x + slot.x, z: regiment.anchor.z + slot.z });
      }));
      const individual = spread > w.balance.tuning.steering.formationRouteSpreadTolerance;
      const points = individual ? [] : formationAwareRoute(w, regiment, troops).map(copyPoint);
      if (!individual && points.length === 1) points.push(copyPoint(regiment.goal));
      const signature = `${navSignature}.${compactSignature(`${regiment.goal.x},${regiment.goal.z}|${formationSignature}`)}`;
      march = regiment.march = { goal: copyPoint(regiment.goal), points, signature, navigationSignature: navSignature, formationSignature, individual };
    }
    if (march.individual) continue;
    const lengths = pathLengths(march.points), total = lengths.at(-1) ?? 0;
    const groupProgress = projectOnPath(regiment.anchor, march.points, lengths);
    const slots = troopFormationSlots(regiment.formation, troops, regiment.facing, w.balance);
    for (const troop of troops) {
      let progress = troop.marchProgress;
      if (!progress || progress.signature !== march.signature) {
        const slot = slots.get(troop.id)!;
        const anchorPosition = { x: troop.x - slot.x, z: troop.z - slot.z };
        const initial = projectOnPath(anchorPosition, march.points, lengths);
        progress = troop.marchProgress = { signature: march.signature, offset: initial - groupProgress };
      }
      const memberProgress = Math.max(0, Math.min(total, groupProgress + progress.offset));
      if (total - memberProgress <= w.balance.tuning.steering.formationReformDistance) {
        march.reformSlots ??= reformSlotAssignment(troops);
        troop.goal = march.reformSlots[troop.id] ?? troop.goal;
        goals.set(troop.id, troop.goal);
        continue;
      }
      const targetPath = pointOnPath(memberProgress + w.balance.tuning.steering.routeLookaheadDistance, march.points, lengths);
      const offset = slots.get(troop.id)!;
      const marchOffset = offsetAlongPath(offset, regiment.facing, targetPath.tangent);
      const target = { x: targetPath.point.x + marchOffset.x, z: targetPath.point.z + marchOffset.z };
      goals.set(troop.id, walkable(target, w.map, w.structures, w.units) ? target : projectWalkable(target, w.map, w.structures, w.units, troop));
    }
  }
  return goals;
}

function movementGroupGoals(w: World, navSignature: string) {
  const goals = new Map<number, Point>();
  for (const group of w.movementGroups) {
    const troops = group.memberIds.map(id => w.units.find(unit => unit.id === id))
      .filter((unit): unit is Unit => !!unit && unit.hp > 0 && unit.team === group.team && isTroopDefinition(unit.kind) && unit.garrison === undefined);
    if (!troops.length) continue;
    if (group.complete) { for (const troop of troops) goals.set(troop.id, troop.goal); continue; }
    group.anchor = { x: troops.reduce((sum, troop) => sum + troop.x, 0) / troops.length, z: troops.reduce((sum, troop) => sum + troop.z, 0) / troops.length };
    if (group.reformSlots && troops.every(troop => distance(troop, group.reformSlots![troop.id] ?? troop.goal) <= w.balance.tuning.formations.movingDestinationThreshold)) {
      group.complete = true;
      for (const troop of troops) goals.set(troop.id, troop.goal);
      continue;
    }
    if (group.navigationSignature !== navSignature || !group.points.length) {
      const routeDefinition = { anchor: group.anchor, goal: group.goal, formation: 'line' as const, facing: group.facing };
      group.points = formationAwareRoute(w, routeDefinition, troops).map(copyPoint);
      if (group.points.length === 1) group.points.push(copyPoint(group.goal));
      group.signature = `${navSignature}.${compactSignature(`${group.goal.x},${group.goal.z}`)}`;
      group.navigationSignature = navSignature;
      for (const troop of troops) { troop.marchProgress = undefined; clearRoute(troop); }
    }
    const lengths = pathLengths(group.points), total = lengths.at(-1) ?? 0;
    const groupProgress = projectOnPath(group.anchor, group.points, lengths);
    const offsets = new Map(Object.entries(group.slots).map(([id, point]) => [Number(id), point]));
    for (const troop of troops) {
      let progress = troop.marchProgress;
      if (!progress || progress.signature !== group.signature) {
        const slot = offsets.get(troop.id)!;
        const anchorPosition = { x: troop.x - slot.x, z: troop.z - slot.z };
        progress = troop.marchProgress = { signature: group.signature, offset: projectOnPath(anchorPosition, group.points, lengths) - groupProgress };
      }
      const memberProgress = Math.max(0, Math.min(total, groupProgress + progress.offset));
      if (total - memberProgress <= w.balance.tuning.steering.formationReformDistance) {
        if (!group.reformSlots) {
          const destinations = new Map(troops.map(member => {
            const offset = offsets.get(member.id)!;
            return [member.id, projectWalkable({ x: group.goal.x + offset.x, z: group.goal.z + offset.z }, w.map, w.structures, w.units, member)] as const;
          }));
          group.reformSlots = reformSlotAssignment(troops, destinations);
        }
        troop.goal = group.reformSlots[troop.id] ?? troop.goal;
        goals.set(troop.id, troop.goal);
        continue;
      }
      const targetPath = pointOnPath(memberProgress + w.balance.tuning.steering.routeLookaheadDistance, group.points, lengths);
      const slot = offsets.get(troop.id)!, marchOffset = offsetAlongPath(slot, group.facing, targetPath.tangent);
      const target = { x: targetPath.point.x + marchOffset.x, z: targetPath.point.z + marchOffset.z };
      goals.set(troop.id, walkable(target, w.map, w.structures, w.units) ? target : projectWalkable(target, w.map, w.structures, w.units, troop));
    }
  }
  return goals;
}

export function stepCombat(w: World, dt: number) {
  const unitById = new Map(w.units.map(unit => [unit.id, unit]));
  const dueHits = [] as typeof w.projectileHits;
  const pendingHits = [] as typeof w.projectileHits;
  for (const hit of w.projectileHits) {
    hit.remaining -= dt;
    if (hit.remaining <= 1e-9) dueHits.push(hit); else pendingHits.push(hit);
  }
  w.projectileHits = pendingHits;
  for (const hit of dueHits) {
    const effect = w.effects.find(candidate => candidate.projectileId === hit.projectileId);
    const source = hit.attacker, target = unitById.get(hit.target);
    const point = target?.hp && target.hp > 0 ? target : effect?.to ?? { x: 0, z: 0 };
    const height = target?.hp && target.hp > 0 ? target.garrison !== undefined ? 6.5 : 0 : effect?.toHeight ?? 0;
    if (source && target?.hp && target.hp > 0) damageUnit(w, target, source, hit.damage);
    w.effects.push({ x: point.x, z: point.z, height, life: PROJECTILE_IMPACT_DURATION, duration: PROJECTILE_IMPACT_DURATION,
      radius: 0.65, color: effect?.color ?? TEAMS[source?.team ?? 0]?.color ?? '#ffc872', kind: 'impact',
      projectileId: hit.projectileId, source: hit.attacker.id, target: hit.target });
  }
  let meleePending = 0;
  for (let i = 0; i < w.meleeHits.length; i++) {
    const hit = w.meleeHits[i];
    hit.remaining -= dt;
    if (hit.remaining > 1e-9) { w.meleeHits[meleePending++] = hit; continue; }
    const attacker = unitById.get(hit.attacker), target = unitById.get(hit.target);
    if (attacker?.hp && attacker.hp > 0 && target?.hp && target.hp > 0 && distance(attacker, target) - statsFor(w, target.kind).radius <= hit.reach + 1e-6) {
      damageUnit(w, target, attacker, hit.damage);
      if (hit.chargeCohesionLoss) {
        const defender = w.regiments.find(regiment => regiment.team === target.team && regiment.index === target.regiment);
        if (defender) defender.cohesion = clamp(defender.cohesion - hit.chargeCohesionLoss, 0, 100);
      }
    }
  }
  w.meleeHits.length = meleePending;
  const living = w.units.filter(u => u.hp > 0);
  const heroByTeam = new Map(w.units.filter(unit => hasUnitFlag(unit.kind, 'hero')).map(unit => [unit.team, unit]));
  const targetingHash = targetSpatialHash(w, living);
  const groupGoals = new Map<number, Point>();
  const hasMarchingRegiment = w.regiments.some(regiment => regiment.movement !== 'hold' && living.some(unit =>
    unit.team === regiment.team && unit.regiment === regiment.index && isTroopDefinition(unit.kind) &&
    unit.garrison === undefined && !unit.tactical && unit.movementGroup === undefined));
  if (hasMarchingRegiment || w.movementGroups.length) {
    const navSignature = navigationSignature(w.map, w.structures, w.units);
    if (hasMarchingRegiment) for (const [id, goal] of regimentMarchGoals(w, navSignature)) groupGoals.set(id, goal);
    if (w.movementGroups.length) for (const [id, goal] of movementGroupGoals(w, navSignature)) groupGoals.set(id, goal);
  }
  let steeringHash: UnitSpatialHash | undefined;
  const movementIntents = new Map<number, { goal: Point; beforeDistance: number }>();
  for (const u of living) {
    const definition = unitDefinition(u.kind);
    if (u.hp <= 0 || definition.flags.gate || definition.attack.style === 'none') continue;
    u.attackTimer = Math.max(0, u.attackTimer - dt);
    if (u.order === 'move' && distance(u, u.goal) < w.balance.tuning.formations.movingDestinationThreshold) u.order = 'advance';
    const r = isTroopDefinition(u.kind) ? w.regiments.find(r => r.team === u.team && r.index === u.regiment) : undefined;
    const hero = heroByTeam.get(u.team);
    const rally = activeAura(w, u, 'movement');
    const groundMelee = u.garrison === undefined && (definition.flags.hero ? w.players[u.team].combatStyle === 'melee' : u.range < w.balance.tuning.combat.meleeReach);
    const melee = definition.flags.hero && u.garrison === undefined && w.players[u.team].combatStyle === 'melee';
    const attackRange = melee ? w.balance.tuning.combat.meleeReach : u.range + (u.garrison !== undefined ? w.balance.gates.rangeBonus : 0);
    const movingAnchor = r && u.order !== 'hold' && distance(u, u.goal) > w.balance.cohesion.separationDistance ? { x: u.x, z: u.z } : u.goal;
    const withinLeash = (t: Unit) => !r || distance(u, t) - statsFor(w, t.kind).radius <= attackRange || distance(t, t.id === u.autoTarget ? u.autoTargetAnchor ?? movingAnchor : movingAnchor) <= w.balance.doctrine[r.engagement].leash;
    const ranged = isRangedTroopDefinition(u.kind) || definition.flags.hero && !melee;
    const targetValid = (t: Unit) => t.hp > 0 && enemies(w, u.team, t.team) && !inMerchantZone(t, w.map) && !(groundMelee && t.garrison !== undefined) && (!definition.flags.boss || !isStructureUnit(t.kind) && distance(t, w.map.boss) <= w.map.boss.radius);
    if (definition.flags.boss) {
      clampBoss(w, u);
      updateTargetSpatialHash(targetingHash, u);
      const target = unitById.get(u.target ?? -1);
      if (u.target !== undefined && (!target || !targetValid(target))) u.target = undefined;
    }
    const explicitTarget = unitById.get(u.target ?? -1);
    const explicit = !inMerchantZone(u, w.map) && explicitTarget && targetValid(explicitTarget) ? explicitTarget : undefined;
    const tracked = unitById.get(u.autoTarget ?? -1);
    if (!explicit && tracked && targetValid(tracked) && !withinLeash(tracked)) {
      u.autoTarget = undefined;
      u.autoTargetAnchor = undefined;
      u.reacquireAfter = w.time + w.balance.tuning.combat.returnCooldown;
    }
    if (u.reacquireAfter !== undefined && w.time >= u.reacquireAfter) u.reacquireAfter = undefined;
    let enemy = explicit;
    if (!enemy && !inMerchantZone(u, w.map) && u.order !== 'move' && u.order !== 'retreat' && (definition.flags.boss || definition.flags.keep || w.players[u.team].autoTracking)) {
      const awareness = u.garrison !== undefined ? u.range + w.balance.gates.rangeBonus + w.balance.tuning.combat.garrisonAwarenessBonus : definition.flags.keep ? u.range : definition.flags.boss ? w.balance.tuning.combat.bossAwareness : u.order === 'hold' ? u.range + w.balance.tuning.combat.holdAwarenessBonus : r ? w.balance.doctrine[r.engagement].aggro : w.balance.tuning.combat.defaultAwareness;
      // Defensive doctrine must still notice enemies already within firing range.
      const aggro = Math.max(attackRange, (ranged ? Math.max(awareness, attackRange) : awareness) + w.balance.tuning.combat.acquireRangeMargin);
      const priority = definition.flags.hero ? w.players[u.team].heroPriority : r?.priority ?? 'closest';
      const retained = tracked && targetValid(tracked) && !(hasUnitFlag(tracked.kind, 'gate') && w.gates.find(g => g.id === tracked.id)?.open) && !gateInTheWay(w, u, tracked, [u.garrison ?? -1, tracked.garrison ?? -1, hasUnitFlag(tracked.kind, 'gate') ? tracked.id : -1]) && distance(u, tracked) <= aggro * w.balance.tuning.combat.targetRetentionMultiplier && withinLeash(tracked) ? tracked : undefined;
      enemy = retained;
      let best = Infinity;
      visitTargetCandidates(targetingHash, u, aggro, t => {
        // Cheap range checks first: gate tests are the expensive part of this loop.
        // An axis gap beyond the range already proves the distance is out of range.
        const reach = aggro + statsFor(w, t.kind).radius;
        if (Math.abs(u.x - t.x) > reach || Math.abs(u.z - t.z) > reach) return;
        const d = distance(u, t) - statsFor(w, t.kind).radius;
        if (d > aggro || !targetValid(t)) return;
        if (u.reacquireAfter !== undefined && d > attackRange) return;
        // Neutral boss responds to nearby attackers; ordinary units need an explicit boss order.
        if (hasUnitFlag(t.kind, 'boss') && !definition.flags.keep) return;
        if (!withinLeash(t)) return;
        if (hasUnitFlag(t.kind, 'gate') && w.gates.find(g => g.id === t.id)?.open || gateInTheWay(w, u, t, [u.garrison ?? -1, t.garrison ?? -1, hasUnitFlag(t.kind, 'gate') ? t.id : -1])) return;
        const preferred = matchesPriority(t, priority);
        const score = d - (preferred ? w.balance.tuning.combat.targetPriorityBias : 0);
        if ((!retained || preferred && !matchesPriority(retained, priority)) && (score < best || score === best && t.id < (enemy?.id ?? Infinity))) { enemy = t; best = score; }
      });
      if (enemy && enemy.id !== u.autoTarget) u.autoTargetAnchor = copyPoint(movingAnchor);
      u.autoTarget = enemy?.id;
      if (enemy) u.reacquireAfter = undefined;
      else u.autoTargetAnchor = undefined;
    }
    const barrier = gateInTheWay(w, u, enemy ?? u.goal, [u.garrison ?? -1, enemy?.garrison ?? -1, enemy && hasUnitFlag(enemy.kind, 'gate') ? enemy.id : -1]);
    if (barrier && enemy) enemy = enemies(w, u.team, barrier.team) ? barrier : undefined;
    else if (barrier && enemies(w, u.team, barrier.team) && u.order !== 'move' && u.order !== 'retreat' && u.order !== 'hold' && w.players[u.team]?.autoTracking) { enemy = barrier; u.autoTarget = barrier.id; }
    const d = enemy ? distance(u, enemy) - statsFor(w, enemy.kind).radius : Infinity;
    if (enemy && d <= attackRange + 1e-6) {
      u.facing = Math.atan2(enemy.x - u.x, enemy.z - u.z);
      if (u.attackTimer === 0) {
        const charge = definition.flags.cavalry && r?.engagement === 'charge' && u.travel > w.balance.tuning.combat.chargeTravelMinimum && !bracedAgainst(w, enemy, u);
        const warcry = activeAura(w, u, 'attackDamage');
        const aura = hero && isTroopDefinition(u.kind) && distance(u, hero) < w.balance.tuning.combat.commandAuraRadius ? 1 + w.players[u.team].training.command * w.balance.tuning.combat.commandAuraDamagePerRank : 1;
        const meleeAttack = definition.attack.style === 'melee' || definition.flags.hero && u.garrison === undefined && (melee || d < w.balance.tuning.combat.meleeReach);
        const damage = (definition.flags.hero && u.garrison === undefined && (melee || d < w.balance.tuning.combat.meleeReach) ? u.meleeDamage : u.damage) * ordinaryAttackModifier(w, u, enemy, meleeAttack) * (charge ? r?.formation === 'wedge' ? w.balance.tuning.combat.chargeWedgeMultiplier : w.balance.tuning.combat.chargeOtherMultiplier : 1) * (warcry?.attackDamage ?? 1) * aura * (u.garrison !== undefined ? w.balance.gates.damageBonus : 1);
        const kind = meleeAttack ? 'melee' : definition.attack.projectile ?? 'arrow';
        if (kind === 'melee') w.meleeHits.push({ attacker: u.id, target: enemy.id, remaining: meleeHitDelay(u.kind), damage, reach: attackRange,
          chargeCohesionLoss: charge ? w.balance.cohesion.chargeLoss : undefined });
        if (charge) {
          w.effects.push({ x: enemy.x, z: enemy.z, radius: 3, life: 0.5, duration: 0.5, color: '#ffd676', kind: 'charge', source: u.id, target: enemy.id });
        }
        u.travel = 0;
        u.attackTimer = u.cooldown / (rally?.attackSpeed ?? 1);
        if (kind !== 'melee') {
          const { flightTime, duration } = projectileTiming(kind);
          const projectileId = w.nextProjectileId++;
          w.projectileHits.push({ projectileId, attacker: structuredClone(u), target: enemy.id, remaining: flightTime, damage });
          w.effects.push({ x: u.x, z: u.z, to: { x: enemy.x, z: enemy.z }, color: TEAMS[u.team]?.color ?? '#ffc872', life: duration, duration, flightTime, projectileId, radius: 0.3, kind, source: u.id, target: enemy.id,
            height: u.garrison !== undefined ? 6.5 : 0, toHeight: enemy.garrison !== undefined ? 6.5 : 0 });
        }
        if (kind === 'melee') w.effects.push({ x: u.x, z: u.z, to: { x: enemy.x, z: enemy.z }, color: TEAMS[u.team]?.color ?? '#ffc872', life: 0.3, duration: 0.3, radius: 0.3, kind, source: u.id, target: enemy.id,
          height: u.garrison !== undefined ? 6.5 : 0, toHeight: enemy.garrison !== undefined ? 6.5 : 0 });
      }
    } else if (u.speed > 0 && u.garrison === undefined) {
      const goal = definition.flags.boss ? enemy ?? w.map.boss : enemy && u.order !== 'hold' ? enemy : u.goal;
      u.facing = distance(u, goal) > 0.1 ? Math.atan2(goal.x - u.x, goal.z - u.z) : r?.facing ?? u.facing;
      let speed = u.speed * (r && !u.tactical ? w.balance.formations[r.formation].speed : 1) * (rally?.movement ?? 1) * (u.order === 'retreat' ? w.balance.tuning.combat.retreatSpeedMultiplier : 1);
      if (definition.flags.hero && w.players[u.team].marchWithArmy && !inMerchantZone(u, w.map)) {
        const escorts = w.units.filter(t => t.hp > 0 && t.team === u.team && isTroopDefinition(t.kind) && t.garrison === undefined && distance(t, u) < w.balance.tuning.combat.heroEscortRadius && !t.tactical && w.regiments.some(group => group.team === u.team && group.index === t.regiment && group.movement === 'follow'));
        if (escorts.length) speed = Math.min(speed, Math.min(...escorts.map(t => t.speed * w.balance.formations[w.regiments.find(group => group.team === t.team && group.index === t.regiment)!.formation].speed)));
      }
      // Stop at the target's hitbox plus weapon reach, even on a large movement tick.
      const amount = ranged && enemy && u.order !== 'hold' ? Math.min(speed * dt, Math.max(0, d - attackRange)) : speed * dt;
      u.travel = Math.min(w.balance.tuning.combat.maxTravelDistance, u.travel + Math.min(distance(u, goal), amount));
      const beforeDistance = distance(u, goal);
      const groupGoal = !enemy ? groupGoals.get(u.id) : undefined;
      const movementGoal = groupGoal ?? goal;
      steeringHash ??= unitSpatialHash(w, living);
      moveWithGates(w, u, movementGoal, amount, separationVector(w, u, steeringHash));
      movementIntents.set(u.id, { goal: copyPoint(goal), beforeDistance });
      if (!definition.flags.hero && distance(u, w.map.merchant) < w.map.merchant.radius + statsFor(w, u.kind).radius) {
        const angle = Math.atan2(u.z - w.map.merchant.z, u.x - w.map.merchant.x);
        u.x = w.map.merchant.x + Math.cos(angle) * (w.map.merchant.radius + statsFor(w, u.kind).radius);
        u.z = w.map.merchant.z + Math.sin(angle) * (w.map.merchant.radius + statsFor(w, u.kind).radius);
      }
      u.x = clamp(u.x, -w.map.size.half + 1, w.map.size.half - 1); u.z = clamp(u.z, -w.map.size.half + 1, w.map.size.half - 1);
      updateTargetSpatialHash(targetingHash, u);
    }
  }
  for (const u of living) if (u.hp > 0 && !isStructureUnit(u.kind) && !walkable(u, w.map, w.structures, w.units)) Object.assign(u, projectWalkable(u, w.map, w.structures, w.units, u));
  // The existing axis cull limits this deterministic pair pass to units that
  // can be within the largest combined radius, without allocating another hash.
  const separationRange = steeringHash?.cellSize ?? separationCellSize(w, living);
  for (let first = 0; first < living.length; first++) for (let second = first + 1; second < living.length; second++) {
    const a = living[first], b = living[second];
    if (Math.abs(a.x - b.x) >= separationRange || Math.abs(a.z - b.z) >= separationRange) continue;
    if (a.hp <= 0 || b.hp <= 0 || isStructureUnit(a.kind) || isStructureUnit(b.kind) || a.garrison !== undefined || b.garrison !== undefined) continue;
    const d = distance(a, b), min = (statsFor(w, a.kind).radius + statsFor(w, b.kind).radius) * w.balance.tuning.steering.separationDistanceFactor;
    if (d >= min) continue;
    const angle = d > 0.01 ? Math.atan2(b.z - a.z, b.x - a.x) : (a.id * 1.618) % (Math.PI * 2);
    const push = (min - d) * w.balance.tuning.steering.separationPushFactor;
    const beforeA = { x: a.x, z: a.z }, beforeB = { x: b.x, z: b.z };
    a.x -= Math.cos(angle) * push; a.z -= Math.sin(angle) * push;
    b.x += Math.cos(angle) * push; b.z += Math.sin(angle) * push;
    if (!walkable(a, w.map, w.structures, w.units)) Object.assign(a, projectWalkable(a, w.map, w.structures, w.units, a)); if (!walkable(b, w.map, w.structures, w.units)) Object.assign(b, projectWalkable(b, w.map, w.structures, w.units, b));
    if (blockingGate(w, beforeA, a)) Object.assign(a, beforeA); if (blockingGate(w, beforeB, b)) Object.assign(b, beforeB);
  }
  const steering = w.balance.tuning.steering;
  for (const u of living) {
    const intent = movementIntents.get(u.id);
    if (!intent || distance(u, intent.goal) <= w.balance.tuning.formations.movingDestinationThreshold) { u.navigationStuck = undefined; continue; }
    const state = u.navigationStuck;
    const current = distance(u, intent.goal);
    const progressed = intent.beforeDistance - current > steering.stuckProgressEpsilon;
    if (progressed) { u.navigationStuck = undefined; continue; }
    const sameGoal = !!state && distance(state.goal, intent.goal) <= 0.1;
    const ticks = sameGoal ? state.ticks + 1 : 1;
    if (ticks >= steering.stuckTicksBeforeReroute) {
      clearRoute(u);
      u.navigationStuck = undefined;
    } else u.navigationStuck = { goal: copyPoint(intent.goal), ticks };
  }
  for (let index = w.units.length - 1; index >= 0; index--) if (w.units[index].hp <= 0) w.units.splice(index, 1);
  for (const boss of w.units.filter(u => hasUnitFlag(u.kind, 'boss'))) clampBoss(w, boss);
  for (const p of w.players) {
    if (p.eliminated) continue;
    if (p.respawn > 0) {
      p.respawn -= dt;
      if (p.respawn <= 0) spawn(w, p.id, 'hero', { ...w.map.territories[p.id].heroSpawn });
    }
  }
}
