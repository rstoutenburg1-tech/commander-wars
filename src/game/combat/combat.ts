import { TEAMS, clamp, clearRoute, compactSignature, copyPoint, distance, navigationSignature, notify, projectWalkable, route, spawn, walkable, allied, enemies, localPlayer, updateVictory, type Point, type Regiment, type World, type Unit } from '../core';
import type { Priority } from './target-priorities';
import { isTroopDefinition, refreshStats, hasUnitFlag, isRangedTroopDefinition, isStructureUnit, statsFor, unitDefinition } from '../units';
import { inMerchantZone, equipmentBonuses } from '../items';
import { blockingGate, gateInTheWay, moveWithGates, leaveTower, captureTerritory } from '../structures';
import { skillDefinition, dispatchSkillHooks, type AuraTickResult } from '../abilities';
import { regimentTroops, troopFormationSlots } from './regiment-movement';
import { PROJECTILE_IMPACT_DURATION, projectileTiming } from './projectiles';
import { meleeHitDelay } from './melee';
import { SlotBook, ringZeroCapacity, type Slot, type SlotTuning } from './slots';
import { hasRoom, separateUnits } from './separation';
import { marchTroops } from './march';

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

interface UnitSpatialHash { cellSize: number; cells: Map<number, Unit[]>; radii: Map<number, number>; keys: Map<number, number> }
const unitCellKey = (x: number, z: number, size: number) => (Math.floor(x / size) + 8192) * 16384 + Math.floor(z / size) + 8192;
interface TargetSpatialHash { cellSize: number; cells: Map<string, Unit[]>; maxRadius: number; keys: Map<number, string> }
function cellKey(x: number, z: number, size: number) { return `${Math.floor(x / size)},${Math.floor(z / size)}`; }
/** A ground fighter that closes with its enemy: troops with a melee weapon and a hero fighting in melee. */
function isGroundMelee(w: World, u: Unit) {
  return u.garrison === undefined && (hasUnitFlag(u.kind, 'hero') ? w.players[u.team].combatStyle === 'melee' : u.range < w.balance.tuning.combat.meleeReach);
}
function slotTuning(w: World): SlotTuning {
  const t = w.balance.tuning.combat;
  return { gap: t.slotGap, pitch: t.slotPitch, ringSpacing: t.slotRingSpacing, maxRings: t.slotMaxRings, structureArc: t.slotStructureArc };
}
/** Turn from one heading toward another by at most `limit` radians, the short way round. */
export function turnToward(current: number, desired: number, limit: number) {
  const twoPi = Math.PI * 2;
  let delta = (desired - current) % twoPi;
  if (delta > Math.PI) delta -= twoPi; else if (delta < -Math.PI) delta += twoPi;
  return Math.abs(delta) <= limit ? desired : current + Math.sign(delta) * limit;
}
interface Plan {
  u: Unit; definition: ReturnType<typeof unitDefinition>; r: Regiment | undefined; hero: Unit | undefined; rally: AuraTickResult | undefined;
  melee: boolean; ranged: boolean; attackRange: number; enemy: Unit | undefined; d: number; slotted: boolean; slot?: Slot & { point: Point };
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
  const cells = new Map<number, Unit[]>(), keys = new Map<number, number>();
  for (const unit of units) {
    if (unit.hp <= 0 || unit.garrison !== undefined || isStructureUnit(unit.kind)) continue;
    const key = unitCellKey(unit.x, unit.z, cellSize), cell = cells.get(key);
    if (cell) cell.push(unit); else cells.set(key, [unit]);
    keys.set(unit.id, key);
  }
  return { cellSize, cells, radii, keys };
}
function moveInUnitHash(hash: UnitSpatialHash, unit: Unit) {
  const previous = hash.keys.get(unit.id), next = unitCellKey(unit.x, unit.z, hash.cellSize);
  if (previous === undefined || previous === next) return;
  const old = hash.cells.get(previous);
  if (old) { const index = old.indexOf(unit); if (index >= 0) old.splice(index, 1); }
  const cell = hash.cells.get(next);
  if (cell) cell.push(unit); else hash.cells.set(next, [unit]);
  hash.keys.set(unit.id, next);
}
/** A step that ends closer to a neighbour than their radii allow (and closer than it started) is a step into someone: the unit waits instead. */
function stepsIntoCrowd(w: World, hash: UnitSpatialHash, unit: Unit, before: Point) {
  const radius = hash.radii.get(unit.id);
  if (radius === undefined) return false;
  const floor = w.balance.tuning.steering.overlapFloor, cx = Math.floor(unit.x / hash.cellSize), cz = Math.floor(unit.z / hash.cellSize);
  for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) {
    const cell = hash.cells.get((cx + ox + 8192) * 16384 + cz + oz + 8192);
    if (!cell) continue;
    for (const other of cell) {
      if (other.id === unit.id) continue;
      const min = (radius + hash.radii.get(other.id)!) * floor, d = Math.hypot(unit.x - other.x, unit.z - other.z);
      if (d < min && d < Math.hypot(before.x - other.x, before.z - other.z) - 1e-9) return true;
    }
  }
  return false;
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
    const cell = hash.cells.get((cellX + xCell + 8192) * 16384 + cellZ + z + 8192);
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
/** How far to slide a route corner along its normal to keep the margin clear of blocked ground on all four sides. */
function cornerShift(w: World, center: Point, normal: Point) {
  const margin = w.balance.tuning.steering.formationClearanceMargin, increment = w.balance.tuning.steering.routeClearanceSearchStep;
  const clear = (shift: number) => {
    const target = { x: center.x + normal.x * shift, z: center.z + normal.z * shift };
    return [target, { x: target.x + margin, z: target.z }, { x: target.x - margin, z: target.z }, { x: target.x, z: target.z + margin }, { x: target.x, z: target.z - margin }]
      .every(point => walkable(point, w.map, w.structures, w.units));
  };
  for (let step = 0; step <= Math.ceil(margin * 2 / increment) + 1; step++) for (const side of step === 0 ? [1] : [1, -1]) if (clear(step * increment * side)) return step * increment * side;
  return 0;
}
/**
 * The route a formation takes: from where it stands to its goal over the walkable ground, with every corner slid out
 * to a margin clear of cliffs, water and Structures. The width of the block itself is handled while marching (march.ts).
 */
function formationRoute(w: World, regiment: Pick<Regiment, 'anchor' | 'goal'>) {
  const points = [copyPoint(regiment.anchor), ...route(regiment.anchor, regiment.goal, w.map, w.structures, w.units).map(copyPoint)];
  if (points.length <= 2) return points;
  const adjusted = points.map(point => ({ ...point }));
  for (let index = 1; index < points.length - 1; index++) {
    const previous = points[index - 1], next = points[index + 1], dx = next.x - previous.x, dz = next.z - previous.z, length = Math.hypot(dx, dz) || 1;
    const normal = { x: -dz / length, z: dx / length }, shift = cornerShift(w, points[index], normal);
    adjusted[index] = { x: points[index].x + normal.x * shift, z: points[index].z + normal.z * shift };
  }
  return adjusted;
}
/**
 * Who stands where when a march ends. Soldiers keep their order: those furthest forward take the front rank, each rank is
 * matched to a rank of slots and, within it, left to right. Nobody has to cross another soldier's path to reach a slot.
 */
function reformSlotAssignment(troops: readonly Unit[], facing: number, travel: number, destinations?: ReadonlyMap<number, Point>) {
  const slots: Record<number, Point> = {};
  // The places lie in ranks across `facing`; the soldiers arrive in ranks across the direction they marched, which can differ a little.
  const axes = (angle: number) => { const forward = { x: Math.sin(angle), z: Math.cos(angle) }, side = { x: Math.cos(angle), z: -Math.sin(angle) }; return { along: (p: Point) => p.x * forward.x + p.z * forward.z, across: (p: Point) => p.x * side.x + p.z * side.z }; };
  const place = axes(facing), unitAxes = axes(travel);
  for (const ranged of [false, true]) {
    const members = troops.filter(unit => isRangedTroopDefinition(unit.kind) === ranged);
    if (!members.length) continue;
    const places = members.map(slot => destinations?.get(slot.id) ?? slot.goal);
    const sortedPlaces = places.map((point, index) => ({ point, index })).sort((x, y) => place.along(y.point) - place.along(x.point) || place.across(x.point) - place.across(y.point) || x.index - y.index);
    // Ranks of places: places whose forward coordinate is the same to within half a metre.
    const rows: number[] = [];
    for (let start = 0; start < sortedPlaces.length;) {
      let end = start + 1;
      while (end < sortedPlaces.length && Math.abs(place.along(sortedPlaces[end].point) - place.along(sortedPlaces[start].point)) < 0.5) end++;
      rows.push(end - start); start = end;
    }
    const sortedUnits = [...members].sort((x, y) => unitAxes.along(y) - unitAxes.along(x) || unitAxes.across(x) - unitAxes.across(y) || x.id - y.id);
    let cursor = 0;
    for (const count of rows) {
      const unitsInRow = sortedUnits.slice(cursor, cursor + count).sort((x, y) => unitAxes.across(x) - unitAxes.across(y) || x.id - y.id);
      const placesInRow = sortedPlaces.slice(cursor, cursor + count).sort((x, y) => place.across(x.point) - place.across(y.point) || x.index - y.index);
      unitsInRow.forEach((unit, index) => { slots[unit.id] = copyPoint(placesInRow[index].point); });
      cursor += count;
    }
  }
  return slots;
}
/** The direction of the last leg of a route, as a heading. */
function arrivalHeading(points: readonly Point[], fallback: number) {
  for (let index = points.length - 1; index > 0; index--) if (distance(points[index], points[index - 1]) > 0.1) return Math.atan2(points[index].x - points[index - 1].x, points[index].z - points[index - 1].z);
  return fallback;
}
const naturalFiles = (formation: Regiment['formation'], count: number) => Math.max(1, Math.min(formation === 'wall' ? 6 : 8, count));
function regimentMarchGoals(w: World, navSignature: string, caps: Map<number, number>) {
  const goals = new Map<number, Point>();
  for (const regiment of w.regiments) {
    if (regiment.movement === 'hold') { regiment.march = undefined; continue; }
    const troops = regimentTroops(w, regiment).filter(troop => troop.movementGroup === undefined);
    if (!troops.length) continue;
    let march = regiment.march;
    const formationSignature = `${regiment.formation}|${troops.map(troop => `${troop.id}:${troop.kind}`).join(',')}`;
    if (!march || march.navigationSignature !== navSignature || march.formationSignature !== formationSignature || distance(march.goal, regiment.goal) > 1 || !march.individual && !march.points.length) {
      const slots = troopFormationSlots(regiment.formation, troops, regiment.facing, w.balance);
      const middle = { x: 0, z: 0 };
      for (const slot of slots.values()) { middle.x += slot.x / slots.size; middle.z += slot.z / slots.size; }
      // Scattered troops each walk to their own destination slot; a body that is still together marches as one.
      const spread = Math.max(...troops.map(troop => {
        const slot = slots.get(troop.id)!;
        return distance(troop, { x: regiment.anchor.x + slot.x - middle.x, z: regiment.anchor.z + slot.z - middle.z });
      }));
      const individual = spread > w.balance.tuning.steering.formationRouteSpreadTolerance;
      const points = individual ? [] : formationRoute(w, regiment);
      if (!individual && points.length === 1) points.push(copyPoint(regiment.goal));
      const signature = `${navSignature}.${compactSignature(`${regiment.goal.x},${regiment.goal.z}|${formationSignature}`)}`;
      march = regiment.march = { goal: copyPoint(regiment.goal), points, signature, navigationSignature: navSignature, formationSignature, individual };
    }
    if (march.individual) continue;
    const active = march;
    const result = marchTroops(w, {
      points: active.points, troops, formation: regiment.formation, signature: active.signature, naturalFiles: naturalFiles(regiment.formation, troops.length),
      slots: () => troopFormationSlots(regiment.formation, troops, 0, w.balance),
      destination: troop => {
        active.reformSlots ??= reformSlotAssignment(troops, regiment.facing, arrivalHeading(active.points, regiment.facing));
        troop.goal = active.reformSlots[troop.id] ?? troop.goal;
        return troop.goal;
      },
    });
    for (const [id, goal] of result.goals) goals.set(id, goal);
    for (const [id, cap] of result.caps) caps.set(id, cap);
  }
  return goals;
}

function movementGroupGoals(w: World, navSignature: string, caps: Map<number, number>) {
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
      group.points = formationRoute(w, group);
      if (group.points.length === 1) group.points.push(copyPoint(group.goal));
      group.signature = `${navSignature}.${compactSignature(`${group.goal.x},${group.goal.z}`)}`;
      group.navigationSignature = navSignature;
      for (const troop of troops) { troop.marchProgress = undefined; clearRoute(troop); }
    }
    const offsets = new Map(Object.entries(group.slots).map(([id, point]) => [Number(id), point]));
    // The group's slots as they lie when it faces along +z: x is the side, -z the distance behind the front.
    const cos = Math.cos(group.facing), sin = Math.sin(group.facing);
    const upright = () => new Map(troops.map(troop => { const slot = offsets.get(troop.id)!; return [troop.id, { x: slot.x * cos - slot.z * sin, z: slot.x * sin + slot.z * cos }] as const; }));
    const result = marchTroops(w, {
      points: group.points, troops, formation: 'line', signature: group.signature, naturalFiles: naturalFiles('line', troops.length),
      slots: upright,
      destination: troop => {
        if (!group.reformSlots) {
          const destinations = new Map(troops.map(member => {
            const offset = offsets.get(member.id)!;
            return [member.id, projectWalkable({ x: group.goal.x + offset.x, z: group.goal.z + offset.z }, w.map, w.structures, w.units, member)] as const;
          }));
          group.reformSlots = reformSlotAssignment(troops, group.facing, arrivalHeading(group.points, group.facing), destinations);
        }
        troop.goal = group.reformSlots[troop.id] ?? troop.goal;
        return troop.goal;
      },
    });
    for (const [id, goal] of result.goals) goals.set(id, goal);
    for (const [id, cap] of result.caps) caps.set(id, cap);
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
  const groupGoals = new Map<number, Point>(), marchCaps = new Map<number, number>();
  const hasMarchingRegiment = w.regiments.some(regiment => regiment.movement !== 'hold' && living.some(unit =>
    unit.team === regiment.team && unit.regiment === regiment.index && isTroopDefinition(unit.kind) &&
    unit.garrison === undefined && !unit.tactical && unit.movementGroup === undefined));
  if (hasMarchingRegiment || w.movementGroups.length) {
    const navSignature = navigationSignature(w.map, w.structures, w.units);
    if (hasMarchingRegiment) for (const [id, goal] of regimentMarchGoals(w, navSignature, marchCaps)) groupGoals.set(id, goal);
    if (w.movementGroups.length) for (const [id, goal] of movementGroupGoals(w, navSignature, marchCaps)) groupGoals.set(id, goal);
  }
  let steeringHash: UnitSpatialHash | undefined;
  const movementIntents = new Map<number, { goal: Point; beforeDistance: number }>();
  const tuneCombat = w.balance.tuning.combat, slotTune = slotTuning(w);
  // Melee claimants per target (#118): every melee unit that has a target counts once, so a target that already has
  // more attackers than room around it looks expensive and its neighbours get picked instead.
  const claimed = new Map<number, number>(), claims = new Map<number, number>();
  const setClaim = (unit: Unit, target: number | undefined) => {
    const old = claimed.get(unit.id);
    if (old === target) return;
    if (old !== undefined) claims.set(old, (claims.get(old) ?? 1) - 1);
    if (target === undefined) claimed.delete(unit.id); else { claimed.set(unit.id, target); claims.set(target, (claims.get(target) ?? 0) + 1); }
  };
  for (const u of living) if (isGroundMelee(w, u)) {
    const t = unitById.get(u.target ?? u.autoTarget ?? -1);
    if (t && t.hp > 0 && enemies(w, u.team, t.team)) setClaim(u, t.id);
  }
  const plans: Plan[] = [];
  for (const u of living) {
    const definition = unitDefinition(u.kind);
    if (u.hp <= 0 || definition.flags.gate || definition.attack.style === 'none') continue;
    u.attackTimer = Math.max(0, u.attackTimer - dt);
    if (u.order === 'move' && distance(u, u.goal) < w.balance.tuning.formations.movingDestinationThreshold) u.order = 'advance';
    const r = isTroopDefinition(u.kind) ? w.regiments.find(r => r.team === u.team && r.index === u.regiment) : undefined;
    const hero = heroByTeam.get(u.team);
    const rally = activeAura(w, u, 'movement');
    const groundMelee = isGroundMelee(w, u);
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
      const crowded = (t: Unit) => groundMelee && (claims.get(t.id) ?? 0) - (claimed.get(u.id) === t.id ? 1 : 0) > ringZeroCapacity(statsFor(w, t.kind).radius, statsFor(w, u.kind).radius, slotTune);
      const retained = tracked && targetValid(tracked) && !(crowded(tracked) && distance(u, tracked) - statsFor(w, tracked.kind).radius > attackRange) && !(hasUnitFlag(tracked.kind, 'gate') && w.gates.find(g => g.id === tracked.id)?.open) && !gateInTheWay(w, u, tracked, [u.garrison ?? -1, tracked.garrison ?? -1, hasUnitFlag(tracked.kind, 'gate') ? tracked.id : -1]) && distance(u, tracked) <= aggro * w.balance.tuning.combat.targetRetentionMultiplier && withinLeash(tracked) ? tracked : undefined;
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
        const crowd = groundMelee ? tuneCombat.crowdPenalty * Math.max(0, (claims.get(t.id) ?? 0) - (claimed.get(u.id) === t.id ? 1 : 0) - ringZeroCapacity(statsFor(w, t.kind).radius, statsFor(w, u.kind).radius, slotTune)) : 0;
        const score = d + crowd - (preferred ? w.balance.tuning.combat.targetPriorityBias : 0);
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
    const slotted = groundMelee && !!enemy && u.speed > 0 && !definition.flags.boss && u.order !== 'hold' && u.order !== 'move' && u.order !== 'retreat';
    if (groundMelee) setClaim(u, enemy?.id);
    plans.push({ u, definition, r, hero, rally, melee: !!melee, ranged: !!ranged, attackRange, enemy, d, slotted });
  }
  // Each target gives its attackers distinct slots, nearest attacker first: ring 0 swings, the rest queue behind.
  /** Room a soldier needs from a Structure footprint: a body's width, but a besieger may press right up to the Keep or Gate it is hitting. */
  const siegeRoom = (enemy: Unit | undefined, radius: number) => enemy && (isStructureUnit(enemy.kind) || hasUnitFlag(enemy.kind, 'gate')) ? 0.1 : radius;
  const books = new Map<number, { book: SlotBook; list: Plan[] }>();
  for (const p of plans) if (p.slotted) {
    const target = p.enemy!;
    let entry = books.get(target.id);
    if (!entry) {
      const structure = isStructureUnit(target.kind) || hasUnitFlag(target.kind, 'gate');
      entry = { book: new SlotBook({ x: target.x, z: target.z, radius: statsFor(w, target.kind).radius }, slotTune, structure), list: [] };
      books.set(target.id, entry);
    }
    entry.list.push(p);
  }
  for (const { book, list } of books.values()) {
    list.sort((a, b) => a.d - b.d || a.u.id - b.u.id);
    for (const p of list) {
      const radius = statsFor(w, p.u.kind).radius, targetRadius = statsFor(w, p.enemy!.kind).radius;
      const slot = book.claim(p.u, radius, (point, ring) => {
        // Over blocked ground (a Keep stands behind walls and rock) the slot moves outward along its bearing to the first open place.
        const room = siegeRoom(p.enemy!, radius), bearing = Math.atan2(point.x - p.enemy!.x, point.z - p.enemy!.z), base = distance(point, p.enemy!);
        for (let out = 0; out <= 3; out += 0.25) {
          const candidate = { x: p.enemy!.x + Math.sin(bearing) * (base + out), z: p.enemy!.z + Math.cos(bearing) * (base + out) };
          if (ring === 0 && base + out - targetRadius > p.attackRange) return undefined;
          if (walkable(candidate, w.map, w.structures, w.units) && hasRoom(w, candidate, room)) return candidate;
        }
        return undefined;
      });
      if (!walkable(slot.point, w.map, w.structures, w.units)) slot.point = projectWalkable(slot.point, w.map, w.structures, w.units, p.u);
      p.slot = slot;
    }
  }
  const holding = new Set<number>();
  const tickStart = new Map<number, Point>();
  for (const p of plans) tickStart.set(p.u.id, { x: p.u.x, z: p.u.z });
  const turnLimit = w.balance.tuning.steering.turnRate * dt;
  const advance = (p: Plan, slotGoal?: Point, nudge = false) => {
    const { u, definition, r, hero, rally, ranged, attackRange, enemy, d } = p;
    const goal = definition.flags.boss ? enemy ?? w.map.boss : enemy && u.order !== 'hold' ? enemy : u.goal;
    if (!nudge) u.facing = turnToward(u.facing, distance(u, goal) > 0.1 ? Math.atan2(goal.x - u.x, goal.z - u.z) : r?.facing ?? u.facing, turnLimit);
    let speed = u.speed * (r && !u.tactical ? w.balance.formations[r.formation].speed : 1) * (rally?.movement ?? 1) * (u.order === 'retreat' ? w.balance.tuning.combat.retreatSpeedMultiplier : 1);
    if (definition.flags.hero && w.players[u.team].marchWithArmy && !inMerchantZone(u, w.map)) {
      const escorts = w.units.filter(t => t.hp > 0 && t.team === u.team && isTroopDefinition(t.kind) && t.garrison === undefined && distance(t, u) < w.balance.tuning.combat.heroEscortRadius && !t.tactical && w.regiments.some(group => group.team === u.team && group.index === t.regiment && group.movement === 'follow'));
      if (escorts.length) speed = Math.min(speed, Math.min(...escorts.map(t => t.speed * w.balance.formations[w.regiments.find(group => group.team === t.team && group.index === t.regiment)!.formation].speed)));
    }
    // A group on the march keeps the pace of its slowest member; a straggler is not held back, so it can catch up.
    const cap = enemy ? undefined : marchCaps.get(u.id);
    if (cap !== undefined) speed = Math.min(speed, cap);
    // Stop at the target's hitbox plus weapon reach, even on a large movement tick.
    let amount = ranged && enemy && u.order !== 'hold' ? Math.min(speed * dt, Math.max(0, d - attackRange)) : speed * dt;
    // Ease off over the last metre or two of a walk to a point or a slot, so a unit does not stop dead at full speed.
    const arriving = slotGoal ? distance(u, slotGoal) : enemy ? Infinity : distance(u, u.goal);
    const ease = w.balance.tuning.steering;
    if (arriving < ease.arrivalSlowDistance) amount *= Math.max(ease.arrivalMinSpeed, arriving / ease.arrivalSlowDistance);
    const target = slotGoal ?? goal;
    const beforeDistance = distance(u, target), before = { x: u.x, z: u.z };
    const groupGoal = !enemy ? groupGoals.get(u.id) : undefined;
    const movementGoal = slotGoal ?? groupGoal ?? goal;
    steeringHash ??= unitSpatialHash(w, living);
    moveWithGates(w, u, movementGoal, amount, separationVector(w, u, steeringHash));
    // A unit that had its radius of open ground around it keeps it: it slides along a wall, cliff or Structure corner instead of cutting into it.
    const unitRadius = steeringHash.radii.get(u.id) === undefined ? undefined : siegeRoom(enemy, steeringHash.radii.get(u.id)!);
    if (unitRadius !== undefined && (u.x !== before.x || u.z !== before.z) && hasRoom(w, before, unitRadius) && !hasRoom(w, u, unitRadius)) {
      const moved = { x: u.x, z: u.z };
      const slide = [{ x: moved.x, z: before.z }, { x: before.x, z: moved.z }].filter(candidate => hasRoom(w, candidate, unitRadius) && walkable(candidate, w.map, w.structures, w.units) && !blockingGate(w, before, candidate))
        .sort((a, b) => distance(b, before) - distance(a, before))[0];
      u.x = slide?.x ?? before.x; u.z = slide?.z ?? before.z;
    }
    // A fighter does not walk into another unit: a step that would overlap a neighbour is not taken, so a crowd in a fight queues instead of piling up (marching troops flow through one another and separation sorts them out).
    if (enemy && d < attackRange + 8 && stepsIntoCrowd(w, steeringHash, u, before)) { u.x = before.x; u.z = before.z; }
    else movementIntents.set(u.id, { goal: copyPoint(target), beforeDistance });
    u.travel = Math.min(w.balance.tuning.combat.maxTravelDistance, u.travel + Math.min(distance(u, before), amount));
    if (!definition.flags.hero && distance(u, w.map.merchant) < w.map.merchant.radius + statsFor(w, u.kind).radius && distance(u, movementGoal) < 1.5) {
      // The merchant's circle is shut to troops that stop in it: one that has arrived there is walked out to the rim, a step at a time. A soldier still on its way is let through, because lanes cross the circle where rock hems it in (a push back to the rim would be a hop of metres, #118).
      const rim = w.map.merchant.radius + statsFor(w, u.kind).radius, angle = Math.atan2(u.z - w.map.merchant.z, u.x - w.map.merchant.x);
      const out = { x: w.map.merchant.x + Math.cos(angle) * rim, z: w.map.merchant.z + Math.sin(angle) * rim }, gap = distance(u, out);
      const stepOut = { x: u.x + (out.x - u.x) * Math.min(1, amount / (gap || 1)), z: u.z + (out.z - u.z) * Math.min(1, amount / (gap || 1)) };
      if (walkable(stepOut, w.map, w.structures, w.units)) { u.x = stepOut.x; u.z = stepOut.z; }
    }
    u.x = clamp(u.x, -w.map.size.half + 1, w.map.size.half - 1); u.z = clamp(u.z, -w.map.size.half + 1, w.map.size.half - 1);
    updateTargetSpatialHash(targetingHash, u);
    moveInUnitHash(steeringHash, u);
  };
  for (const p of plans) {
    const { u, definition, r, hero, rally, melee, ranged, attackRange, enemy, d, slot } = p;
    if (u.hp <= 0) continue;
    if (enemy && d <= attackRange + 1e-6 && (!slot || slot.ring === 0)) {
      holding.add(u.id);
      u.facing = turnToward(u.facing, Math.atan2(enemy.x - u.x, enemy.z - u.z), turnLimit);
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
      // A swinging melee unit shuffles into the slot it was given, so a line stands as a line.
      if (slot && distance(u, slot.point) > w.balance.tuning.combat.slotSettleDistance) { holding.delete(u.id); advance(p, slot.point, true); }
    } else if (u.speed > 0 && u.garrison === undefined) advance(p, slot?.point);
  }
  for (const u of living) if (u.hp > 0 && !isStructureUnit(u.kind) && !walkable(u, w.map, w.structures, w.units)) {
    // A step that ended on blocked ground: keep the part of it that is open, or the old place, before any snap to the
    // nearest open cell (which can be a metre away: a jump no unit can walk, #118).
    const from = tickStart.get(u.id), end = { x: u.x, z: u.z };
    const options = from ? [0.5, 0.25].map(f => ({ x: from.x + (end.x - from.x) * f, z: from.z + (end.z - from.z) * f })).concat([{ x: end.x, z: from.z }, { x: from.x, z: end.z }, from]) : [];
    const open = options.find(option => walkable(option, w.map, w.structures, w.units));
    if (open) { u.x = open.x; u.z = open.z; } else Object.assign(u, projectWalkable(u, w.map, w.structures, w.units, u));
  }
  separateUnits(w, living, holding);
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
