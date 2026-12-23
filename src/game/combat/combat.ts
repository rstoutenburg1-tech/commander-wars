import { TEAMS, bodyFits, changeCohesion, noteFrom, clearRoute, compactSignature, copyPoint, distance, navigationSignature, moveUnit, notify, route, settleUnit, slotGround, spawn, walkable, allied, enemies, localPlayer, updateVictory, type Point, type Regiment, type World, type Unit } from '../core';
import type { Priority } from './target-priorities';
import { isTroopDefinition, refreshStats, hasUnitFlag, isRangedTroopDefinition, isSiegeEngine, isStructureUnit, statsFor, unitDefinition } from '../units';
import { inMerchantZone, equipmentBonuses } from '../items';
import { blockingGate, gateInTheWay, moveWithGates, leaveTower, captureTerritory } from '../structures';
import { skillDefinition, dispatchSkillHooks, type AuraTickResult } from '../abilities';
import { formationFiles, formationMembers, formationRole, isUnitTarget, releaseDeadTarget, troopFormationSlots } from './regiment-movement';
import { launchSiegeShot, ramBlockers, resolveSiegeImpact, siegeMayStrike, siegeTargetable } from './siege';
import { PROJECTILE_IMPACT_DURATION, projectileTiming } from './projectiles';
import { meleeHitDelay } from './melee';
import { SlotBook, ringZeroCapacity, type Slot, type SlotTuning } from './slots';
import { hasRoom, separateUnits } from './separation';
import { marchTroops } from './march';
import { ENGAGEMENT_RANGE, inChargeWindow, isEngaged, updateEngagement } from './engagement';
import { formationBlow, inRoutingRegiment, isRouting, routingSelfDefence } from './routing';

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
  return hasUnitFlag(victim.kind, 'frontline') && victim.garrison === undefined && r?.formation === 'wall' && !isRouting(r) && r.cohesion >= w.balance.tuning.combat.shieldWallMinCohesion &&
    Math.cos(Math.atan2(attacker.x - victim.x, attacker.z - victim.z) - r.facing) > w.balance.tuning.combat.frontalCosThreshold;
}
export function clampBoss(w: World, boss: Unit) {
  const center = w.map.boss, radius = center.radius - statsFor(w, boss.kind).radius, d = distance(boss, center);
  if (d > radius) moveUnit(w, boss, { x: center.x + (boss.x - center.x) / d * radius, z: center.z + (boss.z - center.z) / d * radius });
}
export function damageUnit(w: World, victim: Unit, attacker: Unit, amount: number) {
  if (victim.hp <= 0 || !enemies(w, attacker.team, victim.team) || inMerchantZone(victim, w.map) || inMerchantZone(attacker, w.map) || w.invulnerable && victim.team === localPlayer(w)) return;
  const victimDefinition = unitDefinition(victim.kind);
  if (gateInTheWay(w, attacker, victim, [attacker.garrison ?? -1, victim.garrison ?? -1, victimDefinition.flags.gate ? victim.id : -1])) return;
  const r = w.regiments.find(r => r.team === victim.team && r.index === victim.regiment);
  const frontal = r && Math.cos(Math.atan2(attacker.x - victim.x, attacker.z - victim.z) - r.facing) > w.balance.tuning.combat.frontalCosThreshold;
  // A hero standing in a formation (#143) takes its protection and its exposure like the soldiers round it.
  // Routing (#150): no formation, so no frontal cover and no flank penalty, but more damage from behind; a formed Regiment loses cohesion to blows on its flank and rear.
  const formed = r && (isTroopDefinition(victim.kind) || r.hero === victim.id) && victim.garrison === undefined;
  if (formed) amount *= formationBlow(w, r, victim, attacker, !isGroundMelee(w, attacker));
  if (formed && !isRouting(r) && frontal) {
    const reduction = hasUnitFlag(victim.kind, 'frontline') ? w.balance.formations[r.formation].frontalReduction : w.balance.formations[r.formation].frontalReduction * w.balance.tuning.combat.nonFootmanFrontalFactor;
    amount *= 1 - reduction * r.cohesion / 100;
  } else if (formed && !isRouting(r)) amount *= 1 + w.balance.formations[r.formation].flankIncrease;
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
  if (regiment && isTroopDefinition(victim.kind)) changeCohesion(w, regiment, 'casualty', { by: -w.balance.cohesion.casualtyLoss });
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
    // The hero's death makes the Team's Regiments decide again on their next step, with no commit time (ADR 0014, Stability).
    for (const r of w.regiments) if (r.team === victim.team) r.redecide = true;
    for (const r of w.regiments.filter(r => r.team === victim.team && distance(r.anchor, victim) <= w.balance.cohesion.heroDeathRadius)) changeCohesion(w, r, 'heroDeath', { by: -w.balance.cohesion.heroDeathLoss }, () => noteFrom(r, victim));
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
/** A ground fighter that closes with its enemy: troops with a melee weapon, and the hero, which has no ranged attack (#130). */
function isGroundMelee(w: World, u: Unit) {
  return u.garrison === undefined && (hasUnitFlag(u.kind, 'hero') || hasUnitFlag(u.kind, 'ram') || u.range < w.balance.tuning.combat.meleeReach);
}
/** The ring and place each soldier was last dealt at a Structure or Gate, for the stuck-soldier scan (tests only; never read by the rules). */
export const structureRingForTests = new Map<number, { ring: number; point: Point }>();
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
  melee: boolean; ranged: boolean; attackRange: number; enemy: Unit | undefined; d: number; slotted: boolean; fighting: boolean; via?: Point; slot?: Slot & { point: Point };
  /** An Attack on a troop or hero (#227): the unit is bound by one, and `beyond` says which enemies it must not go after. */
  named?: Unit; beyond: (target: Unit) => boolean;
  /** A hero in a formation (#143): the base speed of its Regiment's slowest soldier, which it moves at, and whether it rides with cavalry. */
  pace?: number; cavalry?: boolean;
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
/** True when a unit standing at `at` would be closer to any neighbour than the overlap floor allows. */
function overlapsNeighbourAt(w: World, hash: UnitSpatialHash, unit: Unit, at: Point) {
  const radius = hash.radii.get(unit.id);
  if (radius === undefined) return false;
  const floor = w.balance.tuning.steering.overlapFloor, cx = Math.floor(at.x / hash.cellSize), cz = Math.floor(at.z / hash.cellSize);
  for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) for (const other of hash.cells.get((cx + ox + 8192) * 16384 + cz + oz + 8192) ?? []) {
    if (other.id !== unit.id && Math.hypot(at.x - other.x, at.z - other.z) < (radius + hash.radii.get(other.id)!) * floor) return true;
  }
  return false;
}
/** True when a unit stands closer to any neighbour than the overlap floor allows. */
const overlapsNeighbour = (w: World, hash: UnitSpatialHash, unit: Unit) => overlapsNeighbourAt(w, hash, unit, unit);
/** A step that ends closer to a neighbour than their radii allow (and closer than it started) is a step into someone: the unit waits instead. With `enemiesOnly`, only an enemy counts as someone. */
function stepsIntoCrowd(w: World, hash: UnitSpatialHash, unit: Unit, before: Point, enemiesOnly = false) {
  const radius = hash.radii.get(unit.id);
  if (radius === undefined) return false;
  const floor = w.balance.tuning.steering.overlapFloor, cx = Math.floor(unit.x / hash.cellSize), cz = Math.floor(unit.z / hash.cellSize);
  for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) {
    const cell = hash.cells.get((cx + ox + 8192) * 16384 + cz + oz + 8192);
    if (!cell) continue;
    for (const other of cell) {
      if (other.id === unit.id || enemiesOnly && !enemies(w, unit.team, other.team)) continue;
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
  for (const role of [0, 1, 2]) {
    const members = troops.filter(unit => formationRole(unit.kind) === role);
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
const naturalFiles = (w: World, formation: Regiment['formation'], count: number, width?: number) => formation === 'wedge' ? Math.max(1, Math.min(8, count)) : formationFiles(formation, count, w.balance, width);
function regimentMarchGoals(w: World, navSignature: string, caps: Map<number, number>) {
  const goals = new Map<number, Point>();
  for (const regiment of w.regiments) {
    // A routing Regiment has dropped its formation (#150): each soldier runs on its own path.
    if (regiment.movement === 'hold' || isRouting(regiment)) { regiment.march = undefined; continue; }
    // The joined hero (#143) marches in the block with the soldiers.
    const troops = formationMembers(w, regiment).filter(troop => troop.movementGroup === undefined);
    if (!troops.some(troop => isTroopDefinition(troop.kind))) continue;
    let march = regiment.march;
    const formationSignature = `${regiment.formation}|${regiment.width ?? ''}|${troops.map(troop => `${troop.id}:${troop.kind}:${troop.slotIndex ?? ''}`).join(',')}`;
    if (!march || march.navigationSignature !== navSignature || march.formationSignature !== formationSignature || distance(march.goal, regiment.goal) > 1 || !march.points.length) {
      // The block always marches as a block, however scattered it starts: each soldier heads for its own place on the
      // moving formation, so it forms while walking (#132) instead of walking separately and forming at the end.
      const points = formationRoute(w, regiment);
      if (points.length === 1) points.push(copyPoint(regiment.goal));
      const signature = `${navSignature}.${compactSignature(`${regiment.goal.x},${regiment.goal.z}|${formationSignature}`)}`;
      march = regiment.march = { goal: copyPoint(regiment.goal), points, signature, navigationSignature: navSignature, formationSignature };
    }
    const active = march;
    const result = marchTroops(w, {
      points: active.points, troops, formation: regiment.formation, signature: active.signature, naturalFiles: naturalFiles(w, regiment.formation, troops.length, regiment.width),
      slots: () => troopFormationSlots(regiment.formation, troops, 0, w.balance, regiment.width),
      // Every soldier dresses into its own slot, with the ordered facing (updateRegimentGoals sets `goal` to it), so nobody swaps places.
      destination: troop => troop.goal,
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
      points: group.points, troops, formation: 'line', signature: group.signature, naturalFiles: naturalFiles(w, 'line', troops.length),
      slots: upright,
      destination: troop => {
        if (!group.reformSlots) {
          const destinations = new Map(troops.map(member => {
            const offset = offsets.get(member.id)!;
            return [member.id, slotGround(w, { x: group.goal.x + offset.x, z: group.goal.z + offset.z }, member)] as const;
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
    // An artillery shot (#151) lands on its fixed point and hits everyone there.
    if (hit.area) { resolveSiegeImpact(w, hit); continue; }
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
        if (defender) changeCohesion(w, defender, 'charge', { by: -hit.chargeCohesionLoss }, () => noteFrom(defender, attacker));
      }
    }
  }
  w.meleeHits.length = meleePending;
  const living = w.units.filter(u => u.hp > 0);
  const heroByTeam = new Map(w.units.filter(unit => hasUnitFlag(unit.kind, 'hero')).map(unit => [unit.team, unit]));
  const targetingHash = targetSpatialHash(w, living);
  // Engagement (#140): a regiment with an enemy in reach is engaged, and stays so while any enemy is within 25 m.
  const troopsByRegiment = new Map<string, Unit[]>();
  for (const u of living) if (isTroopDefinition(u.kind) && u.garrison === undefined) {
    const key = `${u.team}:${u.regiment}`, list = troopsByRegiment.get(key);
    if (list) list.push(u); else troopsByRegiment.set(key, [u]);
  }
  // A hero in a formation (#143) is one of its Regiment's fighters: its contact engages the Regiment, and it marches at the soldiers' pace.
  const ledBy = new Map<number, { regiment: Regiment; pace: number; cavalry: boolean }>();
  for (const regiment of w.regiments) {
    const hero = regiment.hero === undefined ? undefined : unitById.get(regiment.hero), troops = troopsByRegiment.get(`${regiment.team}:${regiment.index}`);
    if (!hero || hero.hp <= 0 || !troops) continue;
    const formed = troops.filter(troop => !troop.tactical);
    ledBy.set(hero.id, { regiment, pace: Math.min(...(formed.length ? formed : troops).map(troop => troop.speed)), cavalry: troops.some(troop => hasUnitFlag(troop.kind, 'cavalry')) });
    troops.push(hero);
  }
  for (const regiment of w.regiments) {
    const troops = troopsByRegiment.get(`${regiment.team}:${regiment.index}`);
    if (!troops) continue;
    let contact = false, near = false;
    for (const troop of troops) {
      // A siege engine (#151) does not open or keep an engagement: its reach is not a soldier's.
      if (isSiegeEngine(troop.kind)) continue;
      const reach = isRangedTroopDefinition(troop.kind) ? troop.range : w.balance.tuning.combat.meleeReach;
      visitTargetCandidates(targetingHash, troop, ENGAGEMENT_RANGE, other => {
        if (near && contact) return;
        if (other.hp <= 0 || !enemies(w, troop.team, other.team) || !isTroopDefinition(other.kind) && !hasUnitFlag(other.kind, 'hero') || other.garrison !== undefined) return;
        const gap = distance(troop, other) - statsFor(w, other.kind).radius;
        if (gap <= ENGAGEMENT_RANGE) near = true;
        if (gap <= reach + 0.5) contact = true;
      });
      if (near && contact) break;
    }
    updateEngagement(regiment, w.time, contact, near);
  }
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
    // A soldier turned away from its named target (#227) claims the enemy it really took, which is in autoTarget.
    const t = unitById.get((u.order === 'attack' ? u.autoTarget ?? u.target : u.target ?? u.autoTarget) ?? -1);
    if (t && t.hp > 0 && enemies(w, u.team, t.team)) setClaim(u, t.id);
  }
  const plans: Plan[] = [];
  // Defenders holding a gate's passage against a ram (#151): the ram's side seeks them first.
  const blockers = ramBlockers(w);
  for (const u of living) {
    const definition = unitDefinition(u.kind);
    if (u.hp <= 0 || definition.flags.gate || definition.attack.style === 'none') continue;
    u.attackTimer = Math.max(0, u.attackTimer - dt);
    if (u.order === 'move' && distance(u, u.goal) < w.balance.tuning.formations.movingDestinationThreshold) u.order = 'advance';
    const led = ledBy.get(u.id);
    const r = isTroopDefinition(u.kind) ? w.regiments.find(r => r.team === u.team && r.index === u.regiment) : led?.regiment;
    const hero = heroByTeam.get(u.team);
    const rally = activeAura(w, u, 'movement');
    const groundMelee = isGroundMelee(w, u);
    const melee = !!definition.flags.hero;
    const attackRange = melee ? w.balance.tuning.combat.meleeReach : u.range + (u.garrison !== undefined ? w.balance.gates.rangeBonus : 0);
    const movingAnchor = r && u.order !== 'hold' && distance(u, u.goal) > w.balance.cohesion.separationDistance ? { x: u.x, z: u.z } : u.goal;
    // A siege engine (#151) keeps its own targets and its place when its Regiment is engaged.
    const siege = isSiegeEngine(u.kind);
    const fighting = isEngaged(r, w.time) && !siege;
    // An engaged regiment fights on its own: no leash, and enemies are looked for out to the fight's range (#140).
    const withinLeash = (t: Unit) => fighting || !r || distance(u, t) - statsFor(w, t.kind).radius <= attackRange || distance(t, t.id === u.autoTarget ? u.autoTargetAnchor ?? movingAnchor : movingAnchor) <= w.balance.doctrine[r.engagement].leash;
    const ranged = isRangedTroopDefinition(u.kind) || definition.flags.artillery === true;
    const targetValid = (t: Unit) => t.hp > 0 && enemies(w, u.team, t.team) && !inMerchantZone(t, w.map) && !(groundMelee && t.garrison !== undefined) && (!definition.flags.boss || !isStructureUnit(t.kind) && distance(t, w.map.boss) <= w.map.boss.radius) && (!siege || siegeTargetable(w, u, t));
    if (definition.flags.boss) {
      clampBoss(w, u);
      updateTargetSpatialHash(targetingHash, u);
      const target = unitById.get(u.target ?? -1);
      if (u.target !== undefined && (!target || !targetValid(target))) u.target = undefined;
    }
    const explicitTarget = unitById.get(u.target ?? -1);
    // An Attack on a troop or hero (#227) binds soldiers and a joined hero, not a hero alone or a siege engine. The place it was ordered at is the Regiment's
    // standing goal, or a detached soldier's own. The named target is never gone after beyond `attackChaseLimit` of it, and once the Regiment (or the detached
    // soldier) is within that distance of the place, neither is any other enemy. An enemy already in reach is always fair.
    let chase: { id: number; place: Point } | undefined;
    if (u.order === 'attack' && (isTroopDefinition(u.kind) && !siege || led)) {
      if (r && !u.tactical) { if (r.order?.movement === 'attack' && r.order.target !== undefined) chase = { id: r.order.target, place: r.order.goal }; }
      else if (u.target !== undefined) chase = { id: u.target, place: u.goal };
      const unit = chase && unitById.get(chase.id);
      if (!unit || unit.hp <= 0 || !isUnitTarget(unit.kind)) chase = undefined;
    }
    const gapTo = (t: Unit) => distance(u, t) - statsFor(w, t.kind).radius;
    const limit = w.balance.utility.attackChaseLimit;
    const beyond = (t: Unit) => !!chase && distance(t, chase.place) > limit && gapTo(t) > attackRange &&
      (t.id === chase.id || distance(r && !u.tactical ? r.anchor : u, chase.place) <= limit);
    const explicit = !inMerchantZone(u, w.map) && explicitTarget && targetValid(explicitTarget) && !beyond(explicitTarget) ? explicitTarget : undefined;
    const named = explicit && explicit.id === chase?.id ? explicit : undefined;
    const tracked = unitById.get(u.autoTarget ?? -1);
    if (!explicit && tracked && targetValid(tracked) && !withinLeash(tracked)) {
      u.autoTarget = undefined;
      u.autoTargetAnchor = undefined;
      u.reacquireAfter = w.time + w.balance.tuning.combat.returnCooldown;
    }
    if (u.reacquireAfter !== undefined && w.time >= u.reacquireAfter) u.reacquireAfter = undefined;
    let enemy = explicit;
    // The named target is preferred, not the only one (#227). A soldier that was turned away from it (it took another enemy) chooses as under an Advance until it can strike it.
    if (named && gapTo(named) <= attackRange) u.autoTarget = undefined;
    else if (named && fighting && w.players[u.team].autoTracking && tracked && tracked !== named && targetValid(tracked)) enemy = undefined;
    if (!enemy && !inMerchantZone(u, w.map) && u.order !== 'move' && u.order !== 'retreat' && (definition.flags.boss || definition.flags.keep || w.players[u.team].autoTracking)) {
      const awareness = u.garrison !== undefined ? u.range + w.balance.gates.rangeBonus + w.balance.tuning.combat.garrisonAwarenessBonus : definition.flags.keep ? u.range : definition.flags.boss ? w.balance.tuning.combat.bossAwareness : u.order === 'hold' ? u.range + w.balance.tuning.combat.holdAwarenessBonus : r ? w.balance.doctrine[r.engagement].aggro : w.balance.tuning.combat.defaultAwareness;
      // Defensive doctrine must still notice enemies already within firing range.
      const aggro = Math.max(attackRange, (ranged ? Math.max(awareness, attackRange) : awareness) + w.balance.tuning.combat.acquireRangeMargin, fighting && u.order !== 'hold' ? ENGAGEMENT_RANGE : 0);
      const priority = definition.flags.hero ? w.players[u.team].heroPriority : r?.priority ?? 'closest';
      const crowded = (t: Unit) => groundMelee && (claims.get(t.id) ?? 0) - (claimed.get(u.id) === t.id ? 1 : 0) > ringZeroCapacity(statsFor(w, t.kind).radius, statsFor(w, u.kind).radius, slotTune);
      const retained = tracked && targetValid(tracked) && !beyond(tracked) && !(crowded(tracked) && distance(u, tracked) - statsFor(w, tracked.kind).radius > attackRange) && !(hasUnitFlag(tracked.kind, 'gate') && w.gates.find(g => g.id === tracked.id)?.open) && !gateInTheWay(w, u, tracked, [u.garrison ?? -1, tracked.garrison ?? -1, hasUnitFlag(tracked.kind, 'gate') ? tracked.id : -1]) && distance(u, tracked) <= aggro * w.balance.tuning.combat.targetRetentionMultiplier && withinLeash(tracked) ? tracked : undefined;
      enemy = retained;
      let best = Infinity;
      visitTargetCandidates(targetingHash, u, aggro, t => {
        // Cheap range checks first: gate tests are the expensive part of this loop.
        // An axis gap beyond the range already proves the distance is out of range.
        const reach = aggro + statsFor(w, t.kind).radius;
        if (Math.abs(u.x - t.x) > reach || Math.abs(u.z - t.z) > reach) return;
        const d = distance(u, t) - statsFor(w, t.kind).radius;
        if (d > aggro || !targetValid(t) || beyond(t)) return;
        if (u.reacquireAfter !== undefined && d > attackRange) return;
        // Neutral boss responds to nearby attackers; ordinary units need an explicit boss order.
        if (hasUnitFlag(t.kind, 'boss') && !definition.flags.keep) return;
        if (!withinLeash(t)) return;
        if (hasUnitFlag(t.kind, 'gate') && w.gates.find(g => g.id === t.id)?.open || gateInTheWay(w, u, t, [u.garrison ?? -1, t.garrison ?? -1, hasUnitFlag(t.kind, 'gate') ? t.id : -1])) return;
        const preferred = t === named || matchesPriority(t, priority) || !!blockers.get(t.id)?.some(team => allied(w, team, u.team));
        const crowd = groundMelee ? tuneCombat.crowdPenalty * Math.max(0, (claims.get(t.id) ?? 0) - (claimed.get(u.id) === t.id ? 1 : 0) - ringZeroCapacity(statsFor(w, t.kind).radius, statsFor(w, u.kind).radius, slotTune)) : 0;
        const score = d + crowd - (preferred ? w.balance.tuning.combat.targetPriorityBias : 0);
        if ((!retained || preferred && !matchesPriority(retained, priority)) && (score < best || score === best && t.id < (enemy?.id ?? Infinity))) { enemy = t; best = score; }
      });
      if (enemy && enemy.id !== u.autoTarget) u.autoTargetAnchor = copyPoint(movingAnchor);
      u.autoTarget = enemy?.id;
      if (enemy) u.reacquireAfter = undefined;
      else u.autoTargetAnchor = undefined;
    }
    enemy ??= named;
    // A Routing troop strikes back at a melee enemy already in reach when cornered or at its own Keep; it never chases (#179, ADR 0010).
    if (!enemy && groundMelee && isRouting(r) && !u.waiting && isTroopDefinition(u.kind) && u.garrison === undefined && u.attackTimer >= 0) {
      const near: Unit[] = [];
      visitTargetCandidates(targetingHash, u, attackRange, t => { if (targetValid(t) && !hasUnitFlag(t.kind, 'gate') && !hasUnitFlag(t.kind, 'boss')) near.push(t); });
      enemy = routingSelfDefence(w, u, near, t => distance(u, t) - statsFor(w, t.kind).radius, attackRange);
    }
    const barrier = gateInTheWay(w, u, enemy ?? u.goal, [u.garrison ?? -1, enemy?.garrison ?? -1, enemy && hasUnitFlag(enemy.kind, 'gate') ? enemy.id : -1]);
    if (barrier && enemy) enemy = enemies(w, u.team, barrier.team) ? barrier : undefined;
    else if (barrier && enemies(w, u.team, barrier.team) && u.order !== 'move' && u.order !== 'retreat' && u.order !== 'hold' && w.players[u.team]?.autoTracking) { enemy = barrier; u.autoTarget = barrier.id; }
    // An engaged soldier whose chosen enemy is out of reach strikes one that is in reach rather than stand beside it (#140).
    if (fighting && enemy && (!explicit || enemy === named) && distance(u, enemy) - statsFor(w, enemy.kind).radius > attackRange) {
      let nearest: Unit | undefined, nearestGap = Infinity;
      visitTargetCandidates(targetingHash, u, attackRange, t => {
        const gap = distance(u, t) - statsFor(w, t.kind).radius;
        if (gap <= attackRange && gap < nearestGap && targetValid(t) && !hasUnitFlag(t.kind, 'boss') && !hasUnitFlag(t.kind, 'gate') && !gateInTheWay(w, u, t, [u.garrison ?? -1, t.garrison ?? -1])) { nearest = t; nearestGap = gap; }
      });
      if (nearest) { enemy = nearest; u.autoTarget = nearest.id; }
    }
    const d = enemy ? distance(u, enemy) - statsFor(w, enemy.kind).radius : Infinity;
    const slotted = groundMelee && !!enemy && u.speed > 0 && !definition.flags.boss && u.order !== 'hold' && u.order !== 'move' && u.order !== 'retreat';
    if (groundMelee) setClaim(u, enemy?.id);
    plans.push({ u, definition, r, hero, rally, melee: !!melee, ranged: !!ranged, attackRange, enemy, d, slotted, fighting, named, beyond, pace: led?.pace, cavalry: led?.cavalry });
  }
  // Each target gives its attackers distinct slots, nearest attacker first: ring 0 swings, the rest queue behind.
  /** Room a soldier needs from a Structure footprint: a body's width, but a besieger may press right up to the Keep or Gate it is hitting. */
  const siegeRoom = (enemy: Unit | undefined, radius: number) => enemy && (isStructureUnit(enemy.kind) || hasUnitFlag(enemy.kind, 'gate')) ? 0.1 : radius;
  steeringHash ??= unitSpatialHash(w, living);
  /** True when another soldier already stands on this place, so a slot there is not one anybody can use (#140). */
  const standsOn = (point: Point, self: Unit, radius: number, ownSide = false) => {
    const hash = steeringHash!, cx = Math.floor(point.x / hash.cellSize), cz = Math.floor(point.z / hash.cellSize);
    for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) for (const other of hash.cells.get((cx + ox + 8192) * 16384 + cz + oz + 8192) ?? []) {
      if (other.id !== self.id && (!ownSide || other.team === self.team) && Math.hypot(other.x - point.x, other.z - point.z) < (radius + hash.radii.get(other.id)!) * 0.9) return true;
    }
    return false;
  };
  /** True when bodies stand on the straight way from one place to another. */
  const runBlocked = (from: Point, to: Point, self: Unit, radius: number, ownSide = false) => {
    const length = distance(from, to);
    for (let along = 0.4; along < length - 0.3; along += 0.4) if (standsOn({ x: from.x + (to.x - from.x) * along / length, z: from.z + (to.z - from.z) * along / length }, self, radius, ownSide)) return true;
    return false;
  };
  /** Whether a soldier can walk to a place: a shut Gate, with its wall line, does not lie between them. One plane test per gate, no search. */
  const reachable = (u: Unit, to: Point) => !gateInTheWay(w, u, to);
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
  /** Soldiers whose open place at their named target went by because the way to it is shut (#227). */
  const turnedAway = new Map<Plan, () => void>();
  for (const { book, list } of books.values()) {
    // A ram (#151) claims its place at a Structure before the soldiers crowding it.
    list.sort((a, b) => Number(!!b.definition.flags.ram) - Number(!!a.definition.flags.ram) || a.d - b.d || a.u.id - b.u.id);
    for (const p of list) {
      const radius = statsFor(w, p.u.kind).radius, targetRadius = statsFor(w, p.enemy!.kind).radius;
      let refused = false;
      const place = (walkable: boolean) => (point: Point, ring: number) => {
        let placed = usableAt(point, ring);
        // A named target's place is one an engaged soldier can walk to (#227): with bodies of either side in the way it goes to a soldier who can, and
        // this one looks elsewhere. With no other enemy to look at it keeps the place and finds its way round.
        if (walkable && placed && ring === 0 && p.fighting && p.enemy === p.named && p.d > p.attackRange && runBlocked(p.u, placed, p.u, radius)) { placed = undefined; refused = true; }
        // A place on the far side of a wall line or a shut Gate is no place for this soldier (#212): it would stand for ever without a way there; it queues instead.
        return placed && (!book.arc || reachable(p.u, placed)) ? placed : undefined;
      };
      const slot = book.claim(p.u, radius, place(true));
      function usableAt(point: Point, ring: number): Point | undefined {
        // Over blocked ground (a Keep stands behind walls and rock) the slot moves outward along its bearing to the first place a whole body fits (#142).
        const room = siegeRoom(p.enemy!, radius), bearing = Math.atan2(point.x - p.enemy!.x, point.z - p.enemy!.z), base = distance(point, p.enemy!);
        let nudged = false;
        for (let out = 0; out <= 3; out += 0.25) {
          const candidate = { x: p.enemy!.x + Math.sin(bearing) * (base + out), z: p.enemy!.z + Math.cos(bearing) * (base + out) };
          if (ring === 0 && base + out - targetRadius > p.attackRange) return undefined;
          if (!walkable(candidate, w.map, w.structures, w.units) || !hasRoom(w, candidate, room) || room === radius && standsOn(candidate, p.u, radius)) continue;
          if (bodyFits(candidate, radius, w.map, w.structures, w.units, room)) return candidate;
          // A place whose centre is open but whose body would touch a wall moves to the nearest ground the body fits on (#142); it is a place to swing from only while still in reach.
          if (nudged) continue;
          nudged = true;
          const place = slotGround(w, candidate, p.u, room);
          if ((ring > 0 || distance(place, p.enemy!) - targetRadius <= p.attackRange) && !(room === radius && standsOn(place, p.u, radius))) return place;
        }
        return undefined;
      }
      if (book.arc) structureRingForTests.set(p.u.id, { ring: slot.ring, point: { x: slot.point.x, z: slot.point.z } });
      slot.point = slotGround(w, slot.point, p.u, siegeRoom(p.enemy!, radius));
      p.slot = slot;
      // With nowhere else to go it takes the place after all, and finds its way round.
      if (refused) turnedAway.set(p, () => {
        const open = book.tryClaim(p.u, radius, place(false), 0);
        if (open) { book.release(p.slot!); open.point = slotGround(w, open.point, p.u, siegeRoom(p.enemy!, radius)); p.slot = open; }
      });
    }
  }
  // Engaged melee soldiers queued behind a full ring go to the nearest enemy that still has a place to swing from (#140), lapping round the flanks.
  const queued = plans.filter(p => p.slotted && p.fighting && (p.u.target === undefined || p.named) && p.d > p.attackRange && p.slot && (p.slot.ring > 0 || runBlocked(p.u, p.slot.point, p.u, statsFor(w, p.u.kind).radius, true)) && p.enemy && !hasUnitFlag(p.enemy.kind, 'gate') && !isStructureUnit(p.enemy.kind));
  queued.sort((a, b) => a.d - b.d || a.u.id - b.u.id);
  for (const p of queued) {
    const candidates: Unit[] = [];
    visitTargetCandidates(targetingHash, p.u, ENGAGEMENT_RANGE, t => {
      if (t.id !== p.enemy!.id && t.hp > 0 && enemies(w, p.u.team, t.team) && (isTroopDefinition(t.kind) || hasUnitFlag(t.kind, 'hero')) && t.garrison === undefined && !inMerchantZone(t, w.map) && !p.beyond(t) && distance(p.u, t) - statsFor(w, t.kind).radius <= ENGAGEMENT_RANGE) candidates.push(t);
    });
    candidates.sort((a, b) => distance(p.u, a) - distance(p.u, b) || a.id - b.id);
    const radius = statsFor(w, p.u.kind).radius;
    let fallback: { t: Unit; slot: Slot & { point: Point } } | undefined;
    for (const t of candidates.slice(0, 24)) {
      let entry = books.get(t.id);
      if (!entry) { entry = { book: new SlotBook({ x: t.x, z: t.z, radius: statsFor(w, t.kind).radius }, slotTune, false), list: [] }; books.set(t.id, entry); }
      const targetRadius = statsFor(w, t.kind).radius;
      const slot = entry.book.tryClaim(p.u, radius, point => {
        if (distance(point, t) - targetRadius > p.attackRange) return undefined;
        // A place to swing from is one the whole body fits on (#142), not only its centre.
        return !standsOn(point, p.u, radius) && bodyFits(point, radius, w.map, w.structures, w.units) ? point : undefined;
      }, 0);
      if (!slot) continue;
      if (gateInTheWay(w, p.u, t, [p.u.garrison ?? -1, t.garrison ?? -1])) { entry.book.release(slot); continue; }
      // The nearest enemy with a free place whose way is open; failing that, the nearest with a free place, reached by sidestepping.
      if (runBlocked(p.u, slot.point, p.u, radius)) {
        if (fallback) entry.book.release(slot); else fallback = { t, slot };
        continue;
      }
      if (fallback) books.get(fallback.t.id)!.book.release(fallback.slot);
      fallback = { t, slot };
      break;
    }
    if (fallback) {
      const { t, slot } = fallback;
      p.enemy = t; p.d = distance(p.u, t) - statsFor(w, t.kind).radius; p.slot = slot;
      p.u.autoTarget = t.id; p.u.autoTargetAnchor = copyPoint(p.u.goal); setClaim(p.u, t.id);
      turnedAway.delete(p);
    }
  }
  for (const takePlace of turnedAway.values()) takePlace();
  // An engaged soldier whose way to its place is shut by bodies sidesteps along the line toward the nearer flank, so a rank lapping round
  // moves like a conveyor: the half of the regiment left of its centre goes left and the half right of it goes right (#140).
  const centroids = new Map<string, Point>();
  for (const [key, list] of troopsByRegiment) centroids.set(key, { x: list.reduce((sum, t) => sum + t.x, 0) / list.length, z: list.reduce((sum, t) => sum + t.z, 0) / list.length });
  // A soldier going for its place at a Gate, Keep or other Structure (#212) is not in an engaged Regiment (nothing it can reach is an enemy troop),
  // yet its first step toward a ring 0 place can be shut by a friend that stands striking in the next place: the crowd rule reverts that step every
  // tick. It is dealt the same way round as an engaged soldier, so it reaches the nearest free place it can walk to. The Regiment is not engaged by it.
  const firstStepShut = (u: Unit, to: Point, radius: number): Unit | undefined => {
    const gap = distance(u, to) || 1, step = 0.15, next = { x: u.x + (to.x - u.x) / gap * step, z: u.z + (to.z - u.z) / gap * step }, floor = w.balance.tuning.steering.overlapFloor;
    for (const other of w.units) {
      if (other.id === u.id || other.hp <= 0) continue;
      const min = (radius + statsFor(w, other.kind).radius) * floor, before = Math.hypot(u.x - other.x, u.z - other.z);
      if (before < min + 1 && Math.hypot(next.x - other.x, next.z - other.z) < min && Math.hypot(next.x - other.x, next.z - other.z) < before - 1e-9) return other;
    }
    return undefined;
  };
  const atStructure = (p: Plan) => !!p.enemy && !p.definition.flags.ram && p.d < p.attackRange + 8 && (isStructureUnit(p.enemy.kind) || hasUnitFlag(p.enemy.kind, 'gate')) && p.slot?.ring === 0;
  for (const p of plans) if (p.slotted && (p.fighting || atStructure(p)) && p.slot && p.d > p.attackRange) {
    const { u } = p, radius = statsFor(w, u.kind).radius, goal = p.slot.point;
    const blocked = runBlocked(u, goal, u, radius), shutBy = atStructure(p) ? firstStepShut(u, goal, radius) : undefined;
    if (!blocked && !shutBy) continue;
    if (!blocked && shutBy) {
      // Only the friend beside it is in the way (the end of a row of strikers): step out from it first, then on to the place.
      const gap = distance(u, shutBy) || 1, out = { x: u.x + (u.x - shutBy.x) / gap * 1.2, z: u.z + (u.z - shutBy.z) / gap * 1.2 };
      if (!blockingGate(w, u, out) && bodyFits(out, radius, w.map, w.structures, w.units) && !runBlocked(u, out, u, radius)) { p.via = out; continue; }
    }
    const length = distance(u, goal) || 1, axis = { x: (goal.x - u.x) / length, z: (goal.z - u.z) / length }, perp = { x: axis.z, z: -axis.x };
    const centre = centroids.get(`${u.team}:${u.regiment}`) ?? u;
    const lateral = (u.x - centre.x) * perp.x + (u.z - centre.z) * perp.z;
    const side = Math.abs(lateral) > 0.3 ? Math.sign(lateral) : u.id % 2 ? 1 : -1;
    // The sidestep must be open ground the whole body fits on, all the way there (#142: a cliff, river or wall on it would pin the
    // soldier or send it the long way round); try the other side, else head straight on.
    // Bodies count too (#212): of the two sides, the one with no body on the way out and none between the waypoint and the place; a side that leads into the
    // row of strikers it is meant to get round (or shuts the soldier in again) is taken only when neither is clear.
    for (const clear of [true, false]) {
      for (const way of [side, -side]) {
        const via = { x: u.x + perp.x * way * 6, z: u.z + perp.z * way * 6 };
        if (blockingGate(w, u, via)) continue;
        let open = true;
        for (let along = 2; open && along <= 6; along += 2) open = bodyFits({ x: u.x + perp.x * way * along, z: u.z + perp.z * way * along }, radius, w.map, w.structures, w.units);
        if (open && clear && (runBlocked(u, via, u, radius) || runBlocked(via, goal, u, radius))) open = false;
        if (open) { p.via = via; break; }
      }
      if (p.via) break;
    }
  }
  const holding = new Set<number>();
  const turnLimit = w.balance.tuning.steering.turnRate * dt;
  const advance = (p: Plan, slotGoal?: Point, nudge = false) => {
    const { u, definition, r, hero, rally, ranged, attackRange, enemy, d } = p;
    const goal = definition.flags.boss ? enemy ?? w.map.boss : enemy && u.order !== 'hold' ? enemy : u.goal;
    // A soldier in its place faces the way the regiment was ordered to face (#132); one still walking faces where it is going.
    // A troop on the march with nothing to fight (#174) faces the way it really walks, which is set after the step below (toward its own place in the formation, or the
    // waypoint of its group), not the Regiment's goal bearing; facing an enemy in a fight is as before.
    const inPlace = !enemy && r && distance(u, goal) < w.balance.tuning.formations.movingDestinationThreshold || distance(u, goal) <= 0.1;
    const marching = !nudge && !enemy && !inPlace;
    if (!nudge && !marching) u.facing = turnToward(u.facing, inPlace ? r?.facing ?? u.facing : Math.atan2(goal.x - u.x, goal.z - u.z), turnLimit);
    // A soldier in a fight is not held to the march pace of a slow formation (the wall): it moves as fast as it can (#140).
    // A hero in a formation (#143) moves at its soldiers' pace, faster or slower than its own: it rides a cavalry charge at the tip
    // and keeps a shield wall's step. Catching up with its place on the march (the march caps it at the block's pace once there) it may use its own speed.
    // A routing soldier (#150) has no formation pace: it runs at its own speed.
    const base = p.pace === undefined ? u.speed : enemy ? p.pace : Math.max(p.pace, u.speed);
    let speed = base * (r && !u.tactical && !(isRouting(r) && !u.waiting) ? p.fighting && enemy ? Math.max(1, w.balance.formations[r.formation].speed) : w.balance.formations[r.formation].speed : 1) * (rally?.movement ?? 1) * (u.order === 'retreat' ? w.balance.tuning.combat.retreatSpeedMultiplier : 1);
    if (definition.flags.hero && !r && w.players[u.team].marchWithArmy && !inMerchantZone(u, w.map)) {
      const escorts = w.units.filter(t => t.hp > 0 && t.team === u.team && isTroopDefinition(t.kind) && t.garrison === undefined && distance(t, u) < w.balance.tuning.combat.heroEscortRadius && !t.tactical && w.regiments.some(group => group.team === u.team && group.index === t.regiment && group.movement === 'follow'));
      if (escorts.length) speed = Math.min(speed, Math.min(...escorts.map(t => t.speed * w.balance.formations[w.regiments.find(group => group.team === t.team && group.index === t.regiment)!.formation].speed)));
    }
    // A group on the march keeps the pace of its slowest member; a straggler is not held back, so it can catch up.
    const cap = enemy ? undefined : marchCaps.get(u.id);
    if (cap !== undefined) speed = Math.min(speed, cap);
    // Stop at the target's hitbox plus weapon reach, even on a large movement tick.
    let amount = ranged && enemy && u.order !== 'hold' ? Math.min(speed * dt, Math.max(0, d - attackRange)) : speed * dt;
    // Ease off over the last metre or two of a walk to a point or a slot, so a unit does not stop dead at full speed.
    // The easing counts down to the point it is really going to (#175): the boss with no enemy walks to its place on the map, not to its goal field.
    const arriving = slotGoal ? distance(u, slotGoal) : enemy ? Infinity : distance(u, goal);
    const ease = w.balance.tuning.steering;
    if (arriving < ease.arrivalSlowDistance) amount *= Math.max(ease.arrivalMinSpeed, arriving / ease.arrivalSlowDistance);
    // The boss never steps past its place: the eased step is at most the way left, so it stops there (a soldier's overshoot lands inside the 0.05 m rest radius and ends, #175).
    if (definition.flags.boss && !enemy) amount = Math.min(amount, arriving);
    const target = slotGoal ?? goal;
    const beforeDistance = distance(u, target), before = { x: u.x, z: u.z };
    const groupGoal = !enemy ? groupGoals.get(u.id) : undefined;
    const movementGoal = slotGoal ?? groupGoal ?? goal;
    steeringHash ??= unitSpatialHash(w, living);
    // The step goes through moveUnit (solid ground, #142): it stops or slides at walls, rock and closed Gates, whatever the route said. A besieger may press up to the Structure it is hitting.
    const unitRadius = steeringHash.radii.get(u.id) === undefined ? undefined : siegeRoom(enemy, steeringHash.radii.get(u.id)!);
    moveWithGates(w, u, movementGoal, amount, separationVector(w, u, steeringHash), unitRadius);
    // A fighter does not walk into another unit: a step that would overlap a neighbour is not taken, so a crowd in a fight queues instead of piling up (marching troops flow through one another and separation sorts them out).
    // Since #150 it also holds at any distance for a soldier chasing a routing enemy, and for a routing soldier against enemies: a pursuit or a rout at full speed
    // would run through the other side. A routing soldier still flows through its own side, as on any march, or a friend standing in its way would hold it for good.
    // A ram going for its Structure (#151) rolls on into the crowd at a gate: the men round it are pushed aside (separation), not the other way round. A routing ram has no enemy and keeps the routing rule.
    const pursuit = enemy && !definition.flags.ram && (d < attackRange + 8 || inRoutingRegiment(w, enemy));
    if ((pursuit || isRouting(r) && !u.waiting) && stepsIntoCrowd(w, steeringHash, u, before, !pursuit)) {
      moveUnit(w, u, before);
      // An engaged soldier boxed in by its own men tries a step to either side of the way it was going rather than stand (#140), as soon as it is
      // half a metre out of reach: with bodies kept off walls (#142) a second rank could otherwise stand pinned behind the first. So does a
      // routing one, or it would stand behind the body in its way for good (#150).
      // The step is a moveUnit like any other (#142): only to ground its whole body fits on, never through a closed Gate.
      const bodyRadius = steeringHash.radii.get(u.id);
      if (amount > 0 && bodyRadius !== undefined && (isRouting(r) && !u.waiting || p.fighting && d > attackRange + 0.5)) {
        const heading = Math.atan2(target.x - before.x, target.z - before.z), room = siegeRoom(enemy, bodyRadius);
        for (const turn of [Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2]) {
          const candidate = { x: before.x + Math.sin(heading + turn) * amount, z: before.z + Math.cos(heading + turn) * amount };
          if (overlapsNeighbourAt(w, steeringHash, u, candidate) || blockingGate(w, before, candidate) || !bodyFits(candidate, bodyRadius, w.map, w.structures, w.units, room)) continue;
          moveUnit(w, u, candidate, { structureRoom: room });
          if (overlapsNeighbour(w, steeringHash, u)) { moveUnit(w, u, before, { structureRoom: room }); continue; }
          break;
        }
      }
    }
    else movementIntents.set(u.id, { goal: copyPoint(target), beforeDistance });
    if (marching) {
      // The way it went this tick; when it did not move (held up in a crowd, or a step too small to tell) the way it is trying to go.
      const walked = distance(u, before) > w.balance.tuning.steering.marchFaceMinStep * amount && amount > 0;
      u.facing = turnToward(u.facing, walked ? Math.atan2(u.x - before.x, u.z - before.z) : Math.atan2(movementGoal.x - u.x, movementGoal.z - u.z), turnLimit);
    }
    u.travel = Math.min(w.balance.tuning.combat.maxTravelDistance, u.travel + Math.min(distance(u, before), amount));
    if (!definition.flags.hero && distance(u, w.map.merchant) < w.map.merchant.radius + statsFor(w, u.kind).radius && distance(u, movementGoal) < 1.5) {
      // The merchant's circle is shut to troops that stop in it: one that has arrived there is walked out to the rim, a step at a time. A soldier still on its way is let through, because lanes cross the circle where rock hems it in (a push back to the rim would be a hop of metres, #118).
      const rim = w.map.merchant.radius + statsFor(w, u.kind).radius, angle = Math.atan2(u.z - w.map.merchant.z, u.x - w.map.merchant.x);
      const out = { x: w.map.merchant.x + Math.cos(angle) * rim, z: w.map.merchant.z + Math.sin(angle) * rim }, gap = distance(u, out);
      const stepOut = { x: u.x + (out.x - u.x) * Math.min(1, amount / (gap || 1)), z: u.z + (out.z - u.z) * Math.min(1, amount / (gap || 1)) };
      moveUnit(w, u, stepOut);
    }
    updateTargetSpatialHash(targetingHash, u);
    moveInUnitHash(steeringHash, u);
  };
  for (const p of plans) {
    const { u, definition, r, hero, rally, melee, ranged, attackRange, enemy, d, slot } = p;
    if (u.hp <= 0) continue;
    // An engaged soldier strikes whatever it can reach, from any rank; the slot only says where it walks to (#140).
    if (enemy && d <= attackRange + 1e-6 && (!slot || slot.ring === 0 || p.fighting)) {
      holding.add(u.id);
      u.facing = turnToward(u.facing, Math.atan2(enemy.x - u.x, enemy.z - u.z), turnLimit);
      if (u.attackTimer === 0 && (!isSiegeEngine(u.kind) || siegeMayStrike(w, u, enemy))) {
        // A charging wedge carries its charge through contact: every rank strikes with the bonus for the first seconds of the fight, not only the rider that had run up (#140).
        // A hero leading cavalry (#143) charges with its riders.
        const charge = (definition.flags.cavalry || p.cavalry) && r?.engagement === 'charge' && (u.travel > w.balance.tuning.combat.chargeTravelMinimum || r.formation === 'wedge' && inChargeWindow(r, w.time)) && !bracedAgainst(w, enemy, u);
        const warcry = activeAura(w, u, 'attackDamage');
        const aura = hero && isTroopDefinition(u.kind) && (r?.hero === hero.id || distance(u, hero) < w.balance.tuning.combat.commandAuraRadius) ? 1 + w.players[u.team].training.command * w.balance.tuning.combat.commandAuraDamagePerRank : 1;
        const meleeAttack = definition.attack.style === 'melee';
        const damage = (definition.flags.hero ? u.meleeDamage : u.damage) * ordinaryAttackModifier(w, u, enemy, meleeAttack) * (charge ? r?.formation === 'wedge' ? w.balance.tuning.combat.chargeWedgeMultiplier : w.balance.tuning.combat.chargeOtherMultiplier : 1) * (warcry?.attackDamage ?? 1) * aura * (u.garrison !== undefined ? w.balance.gates.damageBonus : 1);
        const kind = meleeAttack ? 'melee' : definition.attack.projectile ?? 'arrow';
        if (kind === 'melee') w.meleeHits.push({ attacker: u.id, target: enemy.id, remaining: meleeHitDelay(u.kind), damage, reach: attackRange,
          // A charge shakes its target by chargeLoss in all, shared over the charging Regiment's riders (#150: 22 a blow broke a whole Regiment at first contact).
          chargeCohesionLoss: charge ? w.balance.cohesion.chargeLoss / Math.max(1, troopsByRegiment.get(`${u.team}:${u.regiment}`)?.length ?? 1) : undefined });
        if (charge) {
          w.effects.push({ x: enemy.x, z: enemy.z, radius: 3, life: 0.5, duration: 0.5, color: '#ffd676', kind: 'charge', source: u.id, target: enemy.id });
        }
        u.travel = 0;
        u.attackTimer = u.cooldown / (rally?.attackSpeed ?? 1);
        // An artillery shot (#151) carries its strength before the modifier: it is worked out for each victim where it lands.
        if (definition.flags.artillery) launchSiegeShot(w, u, enemy, u.damage * (warcry?.attackDamage ?? 1) * aura);
        else if (kind !== 'melee') {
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
      if (slot && slot.ring === 0 && distance(u, slot.point) > w.balance.tuning.combat.slotSettleDistance) { holding.delete(u.id); advance(p, slot.point, true); }
    } else if (u.speed > 0 && u.garrison === undefined) advance(p, p.via ?? slot?.point);
  }
  // Soldiers make way for a hero walking to its place in their formation (#143): it gives way last, as a unit holding its ground does.
  for (const id of ledBy.keys()) holding.add(id);
  // A ram on its way to a Structure is heavy: it gives way like a unit holding its ground (#151).
  for (const p of plans) if (p.definition.flags.ram && p.enemy && isStructureUnit(p.enemy.kind)) holding.add(p.u.id);
  separateUnits(w, living, holding);
  // Anything still overlapping solid ground (a Gate rebuilt on it, an obstacle that just turned solid) glides out a short step at a time.
  for (const u of living) if (u.hp > 0) settleUnit(w, u);
  const steering = w.balance.tuning.steering;
  for (const u of living) {
    const intent = movementIntents.get(u.id);
    if (!intent || distance(u, intent.goal) <= w.balance.tuning.formations.movingDestinationThreshold) { u.navigationStuck = undefined; continue; }
    const state = u.navigationStuck;
    const current = distance(u, intent.goal);
    const progressed = intent.beforeDistance - current > steering.stuckProgressEpsilon;
    if (progressed) { u.navigationStuck = undefined; continue; }
    // A chased enemy keeps moving, so "the same goal" is within a few metres of the old one (#140: a soldier chasing a moving target never reached the reroute count and stood still).
    const sameGoal = !!state && distance(state.goal, intent.goal) <= 3;
    const ticks = sameGoal ? state.ticks + 1 : 1;
    if (ticks >= steering.stuckTicksBeforeReroute) {
      clearRoute(u);
      u.navigationStuck = undefined;
    } else u.navigationStuck = { goal: copyPoint(intent.goal), ticks };
  }
  for (const regiment of w.regiments) if (regiment.target !== undefined) releaseDeadTarget(w, regiment, unitById.get(regiment.target));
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
