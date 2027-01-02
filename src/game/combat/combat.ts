import { TEAMS, bodyFits, changeCohesion, noteFrom, clearRoute, copyPoint, distance, moveUnit, notify, settleUnit, slotGround, spawn, walkable, boxDistance, nearestOnBox, roundBox, allied, enemies, home, localPlayer, updateVictory, type Point, type Regiment, type World, type Unit } from '../core';
import type { Priority } from './target-priorities';
import { eliteSpec, isTroopDefinition, refreshStats, hasUnitFlag, isRangedTroopDefinition, isSiegeEngine, isStructureUnit, isWorkerKind, statsFor, unitDefinition } from '../units';
import { inMerchantZone, equipmentBonuses } from '../items';
import { blockingGate, gateInTheWay, moveWithGates, shutGateBetween, leaveTower, captureTerritory } from '../structures';
import { skillDefinition, dispatchSkillHooks, type AuraTickResult } from '../abilities';
import { announceTo, blowStopped, breachTarget, buildingBox, canGetAt, canHurt, cartAttacked, cornerPassed, firingPlace, forceOpen, inTheirReach, inView, isDefence, isKingdom, materialFactor, passKegs, plunder, revealAttacker, sameGround, shotStopped, sideGround, stationHeight, garrisonRules, stepHeroReturn, targetGap, tellSeat, throughOwnGate, walkAs, type SideGround } from '../kingdom';
import { decideBoss } from '../behaviour';
import { isUnitTarget, regimentArrived, releaseDeadTarget } from './regiment-movement';
import { launchSiegeShot, ramBlockers, resolveSiegeImpact, siegeMayStrike, siegeTargetable, stepSetUp } from './siege';
import { PROJECTILE_IMPACT_DURATION, launchThrown, projectileTiming, resolveThrownImpact } from './projectiles';
import { meleeHitDelay } from './melee';
import { SlotBook, ringCount, ringRadius, ringZeroCapacity, slotPoint, placesToSwing, type Slot, type SlotTarget, type SlotTuning } from './slots';
import { hasRoom, separateUnits, workersPass } from './separation';
import { clumpRadius, findWays, hasArrived, nextPoint, ownWay, passFriends, standHere, stayPut, staysPut, stepAside, type Near, type Walking } from './walking';
import { dealWalks } from './walks';
import { ENGAGEMENT_RANGE, isEngaged, updateEngagement } from './engagement';
import { hitSide, inRoutingRegiment, isRouting, regimentBlow, routingSelfDefence } from './routing';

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
  const material = materialFactor(w, attacker, victim);
  if (structure && ranged && w.players[attacker.team]?.siegeUntil > w.time) return w.balance.attackModifiers.siege * material;
  const table = meleeAttack ? w.balance.attackModifiers.melee : w.balance.attackModifiers.normal;
  return (table[attacker.kind]?.[victim.kind] ?? 1) * material;
}
/** Frontline infantry who face a charging rider brace, and those with `braceAllSides` whichever way he comes: the charge does nothing more than an ordinary blow (ADR 0015, 0018). Otherwise, or while they rout, it has its full force. Against an elite lance only `braceAllSides` braces. */
function bracedAgainst(w: World, victim: Unit, rider: Unit) {
  if (victim.garrison !== undefined || inRoutingRegiment(w, victim)) return false;
  if (hasUnitFlag(victim.kind, 'braceAllSides')) return true;
  if (rider.elite && hasUnitFlag(rider.kind, 'lance')) return false;
  return hasUnitFlag(victim.kind, 'frontline') && hitSide(w, victim, rider, victim.facing) === 'front';
}
/** An arrow or a shot, what a shield stops; a thrown stone and a blow are not. */
const isShotAt = (attacker: Unit) => { const { projectile } = unitDefinition(attacker.kind).attack; return projectile === 'arrow' || projectile === 'shot'; };
/** The share of an arrow or a shot that gets past a big shield: one that comes from the front of the man who carries it does less (ADR 0018), and from any side on an elite man who holds. */
function shieldFactor(w: World, victim: Unit, attacker: Unit) {
  if (!hasUnitFlag(victim.kind, 'shield') || !isShotAt(attacker)) return 1;
  const allSides = victim.elite && victim.order === 'hold';
  return allSides || hitSide(w, victim, attacker, victim.facing) === 'front' ? w.balance.tuning.combat.shieldFactor : 1;
}
/** What the elite traits that go by who strikes whom make of a blow or a shot (ADR 0018): fire arrows on siege engines, the pavise against shooters. */
function eliteFactor(w: World, victim: Unit, attacker: Unit) {
  let factor = 1;
  if (attacker.elite && hasUnitFlag(attacker.kind, 'longbow') && hasUnitFlag(victim.kind, 'siege')) factor *= eliteSpec(w, attacker.kind)?.siegeEngineDamage ?? 1;
  if (victim.elite && hasUnitFlag(victim.kind, 'heavyBolt') && isShotAt(attacker)) factor *= eliteSpec(w, victim.kind)?.shooterDamage ?? 1;
  return factor;
}
/**
 * The reach of an elite man with `braceAllSides` over the man before him (ADR 0018), when `enemy` is beyond his own: he is in the
 * second row while a friend on foot stands between the two. Undefined otherwise. It is no change of his range, so he stays a man who
 * fights hand to hand.
 */
function overRank(w: World, u: Unit, enemy: Unit, gap: number): number | undefined {
  if (!u.elite || !hasUnitFlag(u.kind, 'braceAllSides') || !isUnitTarget(enemy.kind)) return undefined;
  const reach = u.range + (eliteSpec(w, u.kind)?.secondRow ?? 0);
  if (gap > reach) return undefined;
  const length = distance(u, enemy) || 1, x = (enemy.x - u.x) / length, z = (enemy.z - u.z) / length, radius = statsFor(w, u.kind).radius;
  const between = w.units.some(friend => {
    if (friend === u || friend.team !== u.team || friend.hp <= 0 || friend.garrison !== undefined || !isTroopDefinition(friend.kind) || isSiegeEngine(friend.kind)) return false;
    const along = (friend.x - u.x) * x + (friend.z - u.z) * z;
    return along > 0 && along < length && Math.abs((friend.x - u.x) * z - (friend.z - u.z) * x) < radius + statsFor(w, friend.kind).radius;
  });
  return between ? reach : undefined;
}
export function clampBoss(w: World, boss: Unit) {
  const center = w.map.boss, radius = center.radius - statsFor(w, boss.kind).radius, d = distance(boss, center);
  if (d > radius) moveUnit(w, boss, { x: center.x + (boss.x - center.x) / d * radius, z: center.z + (boss.z - center.z) / d * radius });
}
export function damageUnit(w: World, victim: Unit, attacker: Unit, amount: number) {
  if (victim.hp <= 0 || victim.forced || !enemies(w, attacker.team, victim.team) || inMerchantZone(victim, w.map) || inMerchantZone(attacker, w.map) || w.invulnerable && victim.team === localPlayer(w)) return;
  const victimDefinition = unitDefinition(victim.kind);
  if (gateInTheWay(w, attacker, victim, [attacker.garrison ?? -1, victim.garrison ?? -1, victimDefinition.flags.gate ? victim.id : -1])) return;
  const r = w.regiments.find(r => r.team === victim.team && r.index === victim.regiment);
  // The Regiment loses Cohesion to blows on a soldier's flank and rear; a Routing one takes more damage from behind (#150).
  if (r && isTroopDefinition(victim.kind) && victim.garrison === undefined) amount *= regimentBlow(w, r, victim, attacker, !isGroundMelee(w, attacker));
  amount *= shieldFactor(w, victim, attacker) * eliteFactor(w, victim, attacker);
  if (victimDefinition.flags.hero) amount *= 1 - equipmentBonuses(w.players[victim.team], w.balance).mitigation;
  if (victim.garrison !== undefined) {
    // Kingdom: no blow on foot reaches a man of a Garrison, however it was begun or whatever it sweeps.
    if (w.kingdom && isGroundMelee(w, attacker)) return;
    const { cover, stoneCover } = garrisonRules(w);
    const through = attacker.elite && hasUnitFlag(attacker.kind, 'marksman') ? eliteSpec(w, attacker.kind)?.coverIgnored ?? 0 : 0;
    amount *= 1 - (hasUnitFlag(attacker.kind, 'artillery') ? stoneCover : cover * (1 - through));
  }
  dispatchSkillHooks('damageModifier', (id, hook) => {
    if (!skillDefinition(id).auraChannels?.includes('damageTaken')) return;
    const modifier = hook(w, victim, attacker, amount);
    if (modifier !== undefined) amount *= modifier;
  });
  victim.hp -= amount;
  if (victimDefinition.flags.cart) cartAttacked(w, victim);
  if (w.kingdom && isStructureUnit(victim.kind)) victim.damagedAt = w.time;
  if (w.kingdom) { revealAttacker(w, attacker, victim); victim.struck = { by: attacker.id, at: w.time }; }
  if (victimDefinition.flags.boss && w.players[attacker.team]) w.players[attacker.team].xp += Math.min(amount, victim.hp + amount) * w.balance.tuning.combat.bossXpFraction;
  if (victim.hp <= 0) kill(w, victim, attacker);
}
/** `friendly`: a Powder keg fells its own side too, who give no XP and no plunder. */
export function kill(w: World, victim: Unit, attacker: Unit, friendly = false) {
  if (!friendly && !enemies(w, attacker.team, victim.team)) return;
  // Kingdom: a finished Gate is forced open, never removed. It pays no plunder; the XP is that of a Gate broken.
  if (w.kingdom && unitDefinition(victim.kind).flags.gate && !victim.build) {
    forceOpen(w, victim);
    const taker = w.players[attacker.team];
    if (taker && attacker.team !== victim.team) taker.xp += w.balance.stats[unitDefinition(victim.kind).statsKey].xp;
    notify(w, `${TEAMS[victim.team].name} gate breached.`);
    return;
  }
  victim.hp = 0;
  if (isKingdom(w) && !friendly) plunder(w, victim, attacker);
  leaveTower(w, victim);
  const p = friendly ? undefined : w.players[attacker.team];
  const definition = unitDefinition(victim.kind);
  // A Kingdom kill pays no gold (ADR 0016: plunder replaces bounties); the XP stays.
  if (p && attacker.team !== victim.team) { if (!isKingdom(w)) p.gold += w.balance.stats[definition.statsKey].cost * w.balance.rules.killBounty; p.xp += w.balance.stats[definition.statsKey].xp; }
  const regiment = w.regiments.find(r => r.team === victim.team && r.index === victim.regiment);
  if (regiment && isTroopDefinition(victim.kind)) changeCohesion(w, regiment, 'casualty', { by: -w.balance.cohesion.casualtyLoss });
  // Those on a Tower or a Kingdom gatehouse come out alive.
  if (definition.flags.tower || w.kingdom && (definition.flags.gate || definition.flags.wall)) for (const u of w.units) if (u.garrison === victim.id) leaveTower(w, u);
  if (definition.flags.gate) {
    const gate = w.gates.find(g => g.id === victim.id);
    if (gate) { gate.open = true; gate.tower = false; gate.towerRemaining = 0; for (const id of [...gate.garrison]) { const u = w.units.find(u => u.id === id); if (u) leaveTower(w, u); } }
    if (w.kingdom) w.gates = w.gates.filter(g => g !== gate);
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
    // Kingdom: how long he is away says what Tier his side is, which the enemy is not told.
    const fell = `${TEAMS[victim.team].name} commander fell.`, respawning = `${fell} Respawning in ${owner.respawn}s.`;
    if (!w.kingdom) announceTo(w, [victim.team, attacker.team], respawning);
    else { tellSeat(w, victim.team, respawning); if (!friendly) tellSeat(w, attacker.team, fell); }
  }
  const box = buildingBox(w, victim);
  // Kingdom (ADR 0016): a building that falls, the Keep too, is a building lost and nothing more. Its ground is open from the next step.
  if (box) {
    for (const u of w.units) if (u.job === victim.id) { delete u.job; delete u.working; delete u.unpaid; delete u.jobProgress; u.goal = { x: u.x, z: u.z }; clearRoute(u); }
    w.effects.push({ x: victim.x, z: victim.z, radius: Math.max(box.halfWidth, box.halfDepth), area: Math.max(box.halfWidth, box.halfDepth), life: COLLAPSE_DURATION, duration: COLLAPSE_DURATION,
      color: TEAMS[victim.team]?.color ?? '#ffc872', kind: 'impact', source: victim.id });
    tellSeat(w, victim.team, `Your ${definition.hud.name} was destroyed.`);
  } else if (definition.flags.keep) {
    w.players[victim.team].eliminated = true;
    for (const u of w.units) if (u.team === victim.team) u.hp = 0;
    notify(w, `${TEAMS[victim.team].name} base destroyed.`);
    if (p) captureTerritory(w, victim.team, p.id);
    updateVictory(w);
  }
}

/** How far out of reach an enemy counts as when a wall stops the blow, in metres. */
const BEHIND_WALL = 0.5;
/** Metres of the way round a building a soldier takes at a time toward a place on another side of it. */
const ROUND_STEP = 5;
/** How long the dust of a building's collapse shows, in seconds. Presentation only. */
const COLLAPSE_DURATION = 0.9;
/** A Kingdom soldier or hero comes before any building or builder as a target (ADR 0016). */
const comesFirst = (kind: string) => isTroopDefinition(kind) || hasUnitFlag(kind, 'hero');
/** The order in which a Kingdom unit takes targets of its own accord: soldiers and heroes, then builders and Carts, then buildings. */
const targetRank = (kind: string) => comesFirst(kind) ? 0 : isWorkerKind(kind) ? 1 : 2;
/** What places are dealt round for a target. */
function slotTarget(w: World, target: Unit): SlotTarget {
  return { x: target.x, z: target.z, radius: statsFor(w, target.kind).radius, box: buildingBox(w, target) };
}
interface UnitSpatialHash { cellSize: number; cells: Map<number, Unit[]>; radii: Map<number, number>; keys: Map<number, number> }
const unitCellKey = (x: number, z: number, size: number) => (Math.floor(x / size) + 8192) * 16384 + Math.floor(z / size) + 8192;
interface TargetSpatialHash { cellSize: number; cells: Map<number, Unit[]>; maxRadius: number; keys: Map<number, number> }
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
  u: Unit; definition: ReturnType<typeof unitDefinition>; r: Regiment | undefined; hero: Unit | undefined; isHero: boolean; rally: AuraTickResult | undefined;
  ranged: boolean; attackRange: number; enemy: Unit | undefined; d: number; slotted: boolean; fighting: boolean; via?: Point; slot?: Slot & { point: Point };
  /** An Attack on a troop or hero (#227): the unit is bound by one, and `beyond` says which enemies it must not go after. */
  named?: Unit; beyond: (target: Unit) => boolean;
  /** The commitment to `enemy` has gone too long without progress; `waiting`: no place to swing from, so it stands behind the fight. */
  stale?: boolean; waiting?: boolean;
  /** Kingdom: ordered at a building, he has turned to a soldier or hero and goes back to it afterwards. */
  aside?: boolean;
  /** Kingdom: he takes only what is at hand or strikes him, so he is dealt no place out in the fight. */
  limited?: boolean;
  /** Nothing to fight and at his spot when the step began: he stands. */
  resting: boolean;
}
/** How near a waypoint counts as reached, and the metres of walk a preferred enemy (the Regiment's priority, or a named target, #227) is worth. */
/** A man this near his goal stands. */
const AT_REST = 0.1;
/** Metres from his goal within which one on an Attack-move has arrived. */
const MARCH_DONE = 2;
const WAYPOINT_REACHED = 1, PREFERRED_WALK_BIAS = 6;
/** Metres of walk a place against the enemy is worth over one at weapon's reach, and how far inside that reach the latter lies. */
const RING_BIAS = 2.5, REACH_SLACK = 0.15;
/** Metres a committed soldier must gain on its enemy (or on its way-round waypoint) for it to count as progress. */
const COMMIT_PROGRESS = 0.25;
/** Share of their radii two soldiers on the way to dealt places keep when they pass (`steering.overlapFloor` for everybody else). */
const PASSING_FLOOR = 0.92;
/** Seconds without getting nearer after which a soldier whose side is shut tries the other. */
const BOXED_IN = 0.4;
/** A striking soldier turns to another enemy in reach only when this many fewer men are on it. */
const FEWER_MEN = 3;
/** And only to one this far inside his reach, metres: one at its edge can walk out of it in the same step, and he would have left an enemy he could strike for one he cannot. */
const STAYS_IN_REACH = 0.2;
/** Share of its pace a routing soldier keeps while it forces its way between enemies that box it in, and the share of their radii he comes to at the nearest. */
const SHOULDER_PACE = 0.5, SHOULDER_ROOM = 0.9;
/** How far inside his weapon's reach the hero comes before he stops, and how much heavier than a soldier he is to push. */
const HERO_CLOSES = 0.5, HERO_INERTIA = 20;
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
/** The share of their radii two units keep: two of one side who are both on the way to a place dealt to them (`walkers`) pass a little closer, or a crowd of them would stand locked. */
const keeps = (w: World, a: Unit, b: Unit, walkers?: ReadonlySet<number>) => walkers && a.team === b.team && walkers.has(a.id) && walkers.has(b.id) ? PASSING_FLOOR : w.balance.tuning.steering.overlapFloor;
/** A walking hero and his own men do not touch each other, nor do two walking workers. */
const passes = (a: Unit, b: Unit, passing: ReadonlySet<number> | undefined) => workersPass(a, b) || !!passing && a.team === b.team && (passing.has(a.id) || passing.has(b.id));
/** True when a unit standing at `at` would be closer to any neighbour than the overlap floor allows. */
function overlapsNeighbourAt(w: World, hash: UnitSpatialHash, unit: Unit, at: Point, walkers?: ReadonlySet<number>, passing?: ReadonlySet<number>) {
  const radius = hash.radii.get(unit.id);
  if (radius === undefined) return false;
  const cx = Math.floor(at.x / hash.cellSize), cz = Math.floor(at.z / hash.cellSize);
  for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) for (const other of hash.cells.get((cx + ox + 8192) * 16384 + cz + oz + 8192) ?? []) {
    if (other.id !== unit.id && !passes(unit, other, passing) && Math.hypot(at.x - other.x, at.z - other.z) < (radius + hash.radii.get(other.id)!) * keeps(w, unit, other, walkers)) return true;
  }
  return false;
}
/** A step that ends closer to a neighbour than their radii allow (and closer than it started) is a step into someone: the unit waits instead. With `enemiesOnly`, only an enemy counts as someone. */
function stepsIntoCrowd(w: World, hash: UnitSpatialHash, unit: Unit, before: Point, enemiesOnly = false, walkers?: ReadonlySet<number>, passing?: ReadonlySet<number>) {
  const radius = hash.radii.get(unit.id);
  if (radius === undefined) return false;
  const cx = Math.floor(unit.x / hash.cellSize), cz = Math.floor(unit.z / hash.cellSize);
  for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) {
    const cell = hash.cells.get((cx + ox + 8192) * 16384 + cz + oz + 8192);
    if (!cell) continue;
    for (const other of cell) {
      if (other.id === unit.id || enemiesOnly && !enemies(w, unit.team, other.team) || passes(unit, other, passing)) continue;
      const min = (radius + hash.radii.get(other.id)!) * keeps(w, unit, other, walkers), d = Math.hypot(unit.x - other.x, unit.z - other.z);
      if (d < min && d < Math.hypot(before.x - other.x, before.z - other.z) - 1e-9) return true;
    }
  }
  return false;
}
function targetSpatialHash(w: World, units: readonly Unit[]): TargetSpatialHash {
  const tune = w.balance.tuning.combat;
  let maxRadius = 0, maxWeaponRange = 0;
  for (const unit of units) {
    const box = buildingBox(w, unit);
    maxRadius = Math.max(maxRadius, box ? Math.hypot(box.halfWidth, box.halfDepth) : statsFor(w, unit.kind).radius);
    maxWeaponRange = Math.max(maxWeaponRange, unit.range + garrisonRules(w).reach + tune.garrisonAwarenessBonus, unit.range + tune.holdAwarenessBonus);
  }
  const maxDoctrineAggro = Math.max(...Object.values(w.balance.doctrine).map(doctrine => doctrine.aggro));
  const maxAcquireRange = Math.max(maxWeaponRange, Math.max(maxDoctrineAggro, tune.defaultAwareness, tune.bossAwareness, maxWeaponRange) + tune.acquireRangeMargin);
  const cellSize = Math.max(1, (maxAcquireRange + maxRadius) / 2);
  const cells = new Map<number, Unit[]>();
  const keys = new Map<number, number>();
  for (const unit of units) {
    const key = unitCellKey(unit.x, unit.z, cellSize), cell = cells.get(key);
    if (cell) cell.push(unit); else cells.set(key, [unit]);
    keys.set(unit.id, key);
  }
  return { cellSize, cells, maxRadius, keys };
}
function updateTargetSpatialHash(hash: TargetSpatialHash, unit: Unit) {
  const previous = hash.keys.get(unit.id), next = unitCellKey(unit.x, unit.z, hash.cellSize);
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
    const cell = hash.cells.get((cellX + 8192) * 16384 + cellZ + 8192);
    if (cell) for (const target of cell) visit(target);
  }
}
function separationVector(w: World, unit: Unit, hash: UnitSpatialHash, passing: ReadonlySet<number>): Point {
  const tune = w.balance.tuning.steering;
  let x = 0, z = 0;
  const cellX = Math.floor(unit.x / hash.cellSize), cellZ = Math.floor(unit.z / hash.cellSize), radius = hash.radii.get(unit.id)!;
  for (let z = -1; z <= 1; z++) for (let xCell = -1; xCell <= 1; xCell++) {
    const cell = hash.cells.get((cellX + xCell + 8192) * 16384 + cellZ + z + 8192);
    if (!cell) continue;
    for (const other of cell) {
      if (other.id === unit.id || passes(unit, other, passing)) continue;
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
/**
 * The enemy soldier or hero this soldier is fighting and can strike from where he stands. No deal of places and no Advance or Attack takes him
 * from him while he lives and is in reach (ADR 0017); only the spreading of strikers over the enemies they can reach (`FEWER_MEN`) does. A hero and a siege engine choose afresh.
 */
export function foeInReach(w: World, u: Unit, foe = w.units.find(t => t.id === (u.autoTarget ?? u.target))): Unit | undefined {
  if (!foe || !isTroopDefinition(u.kind) || isSiegeEngine(u.kind) || u.garrison !== undefined) return undefined;
  if (foe.hp <= 0 || foe.garrison !== undefined && isGroundMelee(w, u) || !comesFirst(foe.kind) || !enemies(w, u.team, foe.team) || targetGap(w, u, foe) > u.range) return undefined;
  return w.kingdom && (isGroundMelee(w, u) ? blowStopped(w, u, foe) : shotStopped(w, u, foe)) ? undefined : foe;
}
/** The place reserved for a soldier goes back, with the way to it. */
function dropPlace(u: Unit) { const c = u.commitment; if (c) { delete c.place; delete c.path; delete c.pathBest; } }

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
    // An artillery shot (#151) or a thrown hit lands on its fixed point and hits everyone there.
    if (hit.area) { (hasUnitFlag(hit.attacker.kind, 'thrown') ? resolveThrownImpact : resolveSiegeImpact)(w, hit); continue; }
    const effect = w.effects.find(candidate => candidate.projectileId === hit.projectileId);
    const source = hit.attacker, target = unitById.get(hit.target);
    const point = target?.hp && target.hp > 0 ? target : effect?.to ?? { x: 0, z: 0 };
    const height = target?.hp && target.hp > 0 ? stationHeight(w, target) : effect?.toHeight ?? 0;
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
    if (attacker?.hp && attacker.hp > 0 && target?.hp && target.hp > 0 && targetGap(w, attacker, target) <= hit.reach + 1e-6 && !blowStopped(w, attacker, target)) {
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
  /** Regiments in a fight whose men stand where they are when they have no enemy left. */
  const staying = new Set<Regiment>();
  for (const regiment of w.regiments) {
    const troops = troopsByRegiment.get(`${regiment.team}:${regiment.index}`);
    if (!troops) continue;
    let contact = false, near = false;
    for (const troop of troops) {
      // A siege engine (#151) does not open or keep an engagement: its reach is not a soldier's.
      if (isSiegeEngine(troop.kind)) continue;
      const reach = isRangedTroopDefinition(troop.kind) ? troop.range : w.balance.tuning.combat.meleeReach;
      // One further off along x than this is neither near nor in reach: nothing more is asked of him.
      const farthest = Math.max(ENGAGEMENT_RANGE, reach + 0.5) + targetingHash.maxRadius;
      visitTargetCandidates(targetingHash, troop, ENGAGEMENT_RANGE, other => {
        if (near && contact || Math.abs(other.x - troop.x) > farthest) return;
        if (other.hp <= 0 || !enemies(w, troop.team, other.team) || !isTroopDefinition(other.kind) && !hasUnitFlag(other.kind, 'hero') || other.garrison !== undefined) return;
        const gap = distance(troop, other) - statsFor(w, other.kind).radius;
        // Kingdom: an enemy behind a wall whom he can neither walk to nor shoot is no fight.
        if (w.kingdom && gap <= ENGAGEMENT_RANGE && !inTheirReach(w, [troop], other, u => isRangedTroopDefinition(u.kind))) return;
        if (gap <= ENGAGEMENT_RANGE) near = true;
        // Nor is one a shooter has no line of fire to in his reach.
        if (!contact && gap <= reach + 0.5 && !shotStopped(w, troop, other)) contact = true;
      });
      if (near && contact) break;
    }
    const members = troops.filter(u => !u.tactical), order = regiment.order;
    // Kingdom: one that waits before a wall for a way in has not arrived.
    if (order?.movement === 'advance' && !order.arrived && distance(regiment.goal, order.goal) <= 1 && regimentArrived(members) &&
      !(w.kingdom && (members.some(u => u.breach) || order.aim && !sameGround(w, regiment.team, members[0], order.aim)))) order.arrived = true;
    // The fight is over: its men stay where it ended, unless they were on their way (ADR 0017).
    if (updateEngagement(regiment, w.time, contact, near) && members.length && staysPut(w, regiment)) stayPut(w, regiment, members);
    else if (regiment.engagedSince !== undefined && staysPut(w, regiment)) staying.add(regiment);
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
  // Kingdom: nobody goes for an enemy wall piece, Gate or empty Tower without being told to (ADR 0016).
  const manned = w.kingdom ? new Set(living.map(u => u.garrison)) : undefined;
  const passive = (t: Unit) => !!manned && isDefence(t) && !manned.has(t.id);
  for (const u of living) {
    const definition = unitDefinition(u.kind);
    // A builder or a Cart has no weapon and seeks nobody: it only walks, stands and is pushed about like anyone.
    // Nor does a man who has been sent to a Gate with his Powder keg, on the way or setting it: the errand is his only business.
    if (u.hp > 0 && (definition.category === 'worker' || u.kegTarget !== undefined)) {
      u.autoTarget = undefined;
      plans.push({ u, definition, r: undefined, hero: undefined, isHero: false, rally: undefined, ranged: false, attackRange: 0, enemy: undefined, d: Infinity, slotted: false, fighting: false, beyond: () => false, resting: distance(u, u.goal) <= AT_REST });
      continue;
    }
    // A building still being built does nothing (ADR 0016).
    if (u.hp <= 0 || u.build || definition.flags.gate || definition.attack.style === 'none') continue;
    // Whatever cleared the soldier's targets also ended its commitment.
    if (u.commitment && u.autoTarget === undefined && u.target === undefined) delete u.commitment;
    u.attackTimer = Math.max(0, u.attackTimer - dt);
    if (u.order === 'move' && distance(u, u.goal) < w.balance.tuning.regiments.movingDestinationThreshold) u.order = 'advance';
    const r = isTroopDefinition(u.kind) ? w.regiments.find(r => r.team === u.team && r.index === u.regiment) : undefined, isHero = definition.flags.hero === true;
    const hero = heroByTeam.get(u.team);
    const rally = activeAura(w, u, 'movement');
    const groundMelee = isGroundMelee(w, u);
    const attackRange = isHero ? w.balance.tuning.combat.meleeReach : u.range + (u.garrison !== undefined ? garrisonRules(w).reach : 0);
    const movingAnchor = r && u.order !== 'hold' && distance(u, u.goal) > w.balance.cohesion.separationDistance ? { x: u.x, z: u.z } : u.goal;
    // A siege engine (#151) keeps its own targets and its place when its Regiment is engaged.
    const siege = isSiegeEngine(u.kind);
    const fighting = isEngaged(r, w.time) && !siege;
    // An engaged regiment fights on its own: no leash, and enemies are looked for out to the fight's range (#140).
    const anchorOf = (t: Unit) => t.id === u.autoTarget ? u.autoTargetAnchor ?? movingAnchor : movingAnchor;
    const withinLeash = (t: Unit) => fighting || !r || (shoots ? gapTo(t) : targetGap(w, u, t)) <= attackRange ||
      (buildingBox(w, t) ? targetGap(w, anchorOf(t), t) : distance(t, anchorOf(t))) <= w.balance.doctrine[r.engagement].leash;
    const ranged = isRangedTroopDefinition(u.kind) || definition.flags.artillery === true;
    // Kingdom: a shooter on the ground needs a line of fire (`shotStopped`).
    const shoots = !!w.kingdom && u.garrison === undefined && isRangedTroopDefinition(u.kind);
    const targetValid = (t: Unit) => t.hp > 0 && enemies(w, u.team, t.team) && !inMerchantZone(t, w.map) && !(groundMelee && t.garrison !== undefined) && (!definition.flags.boss || !isStructureUnit(t.kind) && distance(t, w.map.boss) <= w.map.boss.radius) && (!siege || siegeTargetable(w, u, t)) && (!w.kingdom || inView(w, u.team, t) && canHurt(w, u, t) && canGetAt(w, u, t, attackRange, groundMelee));
    if (definition.flags.boss) {
      clampBoss(w, u);
      updateTargetSpatialHash(targetingHash, u);
      const target = unitById.get(u.target ?? -1);
      if (u.target !== undefined && (!target || !targetValid(target))) u.target = undefined;
    }
    const explicitTarget = unitById.get(u.target ?? -1);
    // An Attack on a troop or hero (#227) binds soldiers, not a hero or a siege engine. The place it was ordered at is the Regiment's
    // standing goal, or a detached soldier's own. The named target is never gone after beyond `attackChaseLimit` of it, and once the Regiment (or the detached
    // soldier) is within that distance of the place, neither is any other enemy. An enemy already in reach is always fair.
    let chase: { id: number; place: Point } | undefined;
    if (u.order === 'attack' && isTroopDefinition(u.kind) && !siege) {
      if (r && !u.tactical) { if (r.order?.movement === 'attack' && r.order.target !== undefined) chase = { id: r.order.target, place: r.order.goal }; }
      else if (u.target !== undefined) chase = { id: u.target, place: u.goal };
      const unit = chase && unitById.get(chase.id);
      if (!unit || unit.hp <= 0 || !isUnitTarget(unit.kind) || !inView(w, u.team, unit)) chase = undefined;
    }
    // A blow or a shot that a wall stands in the way of is out of reach. A shooter asks about the same enemy several times in turn.
    let asked: Unit | undefined, answer = 0;
    const gapTo = (t: Unit) => {
      if (shoots && asked === t) return answer;
      const gap = targetGap(w, u, t), stopped = !!w.kingdom && gap <= attackRange && (groundMelee ? blowStopped(w, u, t) : shoots && shotStopped(w, u, t));
      asked = t;
      return answer = stopped ? attackRange + BEHIND_WALL : gap;
    };
    const limit = w.balance.utility.attackChaseLimit;
    // Kingdom: a player's Attack holds until the enemy is dead or out of sight, however far he walks. A computer player's keeps the limit.
    const controller = w.players[u.team]?.controller, unbounded = !!w.kingdom && controller === 'human';
    const beyond = (t: Unit) => !unbounded && !!chase && distance(t, chase.place) > limit && gapTo(t) > attackRange &&
      (t.id === chase.id || distance(r && !u.tactical ? r.anchor : u, chase.place) <= limit);
    // Kingdom: men who fight hand to hand do not go out through their own shut Gate after an enemy of their own accord, and so open it for him.
    // Nor do shooters for a line of fire, whether the Gate is on the straight line or not.
    const outdoors = (t: Unit) => { if (!w.kingdom || !groundMelee && !shoots || !w.gates.length || gapTo(t) <= attackRange) return false; if (shoots) return throughOwnGate(w, u.team, u, t); const gate = shutGateBetween(w, u, t); return !!gate && allied(w, u.team, gate.team); };
    let explicit = !inMerchantZone(u, w.map) && explicitTarget && targetValid(explicitTarget) && !beyond(explicitTarget) ? explicitTarget : undefined;
    const awareness = u.garrison !== undefined ? u.range + garrisonRules(w).reach + w.balance.tuning.combat.garrisonAwarenessBonus : definition.flags.keep ? u.range : definition.flags.boss ? w.balance.tuning.combat.bossAwareness : u.order === 'hold' ? u.range + w.balance.tuning.combat.holdAwarenessBonus : r ? w.balance.doctrine[r.engagement].aggro : w.balance.tuning.combat.defaultAwareness;
    // Defensive doctrine must still notice enemies already within firing range.
    const aggro = Math.max(attackRange, (ranged ? Math.max(awareness, attackRange) : awareness) + w.balance.tuning.combat.acquireRangeMargin, fighting && u.order !== 'hold' ? ENGAGEMENT_RANGE : 0);
    // Kingdom: on an Attack-move, until he is there, a man fights whatever the tracking switch says (ADR 0016).
    const retiring = u.order === 'move' || u.order === 'retreat';
    const marching = !!w.kingdom && u.order === 'advance' && (r && !u.tactical ? r.order?.movement === 'advance' && !r.order.stand : u.aim?.fight === true) && (!!u.breach || distance(u, u.goal) > MARCH_DONE);
    // One who has the enemy he fights in reach keeps to him, whatever he was ordered at since (ADR 0017).
    const lost = unitById.get(u.autoTarget ?? -1), foe = lost && !retiring && !inMerchantZone(u, w.map) && (w.kingdom && controller === 'human' || u.target !== undefined || w.players[u.team]?.autoTracking) ? foeInReach(w, u, lost) : undefined;
    const held = foe && targetValid(foe) && !gateInTheWay(w, u, foe, [foe.garrison ?? -1]) ? foe : undefined;
    if (held) explicit = undefined;
    // Kingdom: nobody hacks at a building while an enemy soldier or hero is at hand. The order stands, and he goes back to it.
    let aside = false;
    if (w.kingdom && explicit && !comesFirst(explicit.kind) && !retiring) {
      const reach = w.players[u.team].autoTracking || marching ? aggro : attackRange;
      visitTargetCandidates(targetingHash, u, reach, t => { if (!aside && comesFirst(t.kind) && gapTo(t) <= reach && targetValid(t) && withinLeash(t) && !gateInTheWay(w, u, t) && !outdoors(t)) aside = true; });
      if (aside) explicit = undefined; else u.autoTarget = undefined;
    }
    // Kingdom: what shuts his group out of where it is going, and an ordered target he cannot get at yet.
    const breach = w.kingdom && !explicit ? breachTarget(w, u, unitById) : undefined;
    if (w.kingdom && !explicit && explicitTarget && explicitTarget.hp > 0 && u.order === 'attack' && inView(w, u.team, explicitTarget)) aside = true;
    const named = explicit && explicit.id === chase?.id ? explicit : undefined;
    // Kingdom: who takes only some of the enemies near him. With tracking off, whoever stands, holds or guards; and a computer player's men on their way home.
    const limited = !!w.kingdom && (retiring ? controller === 'ai' : !(w.players[u.team].autoTracking || definition.flags.boss || definition.flags.keep || aside || marching));
    // Where such a man on his way home was led from is kept when he loses his enemy, until he is back there: taking the same one again further off would lead him away step by step.
    const homeward = limited && retiring;
    if (homeward && u.autoTargetAnchor && u.autoTarget === undefined && distance(u, u.goal) <= distance(u.autoTargetAnchor, u.goal)) u.autoTargetAnchor = undefined;
    const mayTake = (t: Unit) => {
      if (!limited) return true;
      const rules = w.balance.kingdom.strikeBack, gap = gapTo(t), struck = u.struck?.by === t.id && w.time - u.struck.at <= rules.answerSeconds;
      // Buildings are no danger to one who passes or stands, unless they shoot at him.
      if (isStructureUnit(t.kind) && !struck) return false;
      // One who flees swings at what is beside him as he passes, and runs on while he cannot.
      if (u.order === 'retreat') return gap <= attackRange && (u.attackTimer === 0 || u.cooldown - u.attackTimer < meleeHitDelay(u.kind));
      // On the way home: what is beside the way, never dragged back further from home than that, not even by one who stays in reach.
      if (retiring) return gap <= Math.max(attackRange, struck ? rules.answer : rules.way) && distance(t, u.goal) <= distance(u.autoTargetAnchor ?? u, u.goal) + rules.way;
      if (gap <= attackRange) return true;
      // Standing: whoever struck him, if close to his place. He does not chase.
      return struck && u.order !== 'hold' && distance(t, u.goal) <= rules.answer;
    };
    const tracked = unitById.get(u.autoTarget ?? -1);
    if (!explicit && tracked && tracked !== breach && targetValid(tracked) && !withinLeash(tracked)) {
      u.autoTarget = undefined;
      if (!homeward) u.autoTargetAnchor = undefined;
      u.reacquireAfter = w.time + w.balance.tuning.combat.returnCooldown;
    }
    if (u.reacquireAfter !== undefined && w.time >= u.reacquireAfter) u.reacquireAfter = undefined;
    let enemy = held ?? explicit;
    // The boss takes an enemy only while `engage` is its Behaviour (#219); on `guard` or `return` it has none.
    const prowls = !definition.flags.boss || decideBoss(w, u) === 'engage';
    // The named target is preferred, not the only one (#227). In a fight he strikes it when it is in reach and goes for it when dealt a place at it; otherwise he chooses as under an Advance.
    if (held) u.reacquireAfter = undefined;
    else if (named && gapTo(named) <= attackRange) u.autoTarget = undefined;
    else if (named && fighting && w.players[u.team].autoTracking && u.commitment?.target !== named.id) enemy = undefined;
    if (!enemy && prowls && !inMerchantZone(u, w.map) && (limited || !retiring && (definition.flags.boss || definition.flags.keep || w.players[u.team].autoTracking || aside || marching))) {
      const priority = definition.flags.hero ? w.players[u.team].heroPriority : r?.priority ?? 'closest';
      const crowded = (t: Unit) => groundMelee && !isHero && (claims.get(t.id) ?? 0) - (claimed.get(u.id) === t.id ? 1 : 0) > placesToSwing(slotTarget(w, t), statsFor(w, u.kind).radius, slotTune);
      // A soldier keeps the enemy it chose (the Scouring rule): a crowd round a troop or hero is no reason to think again, only one round a Gate or Structure is.
      // A shooter who has lost his line of fire looks for another enemy, and goes round for this one when there is none.
      const retained = tracked && !(shoots && gapTo(tracked) > attackRange && targetGap(w, u, tracked) <= attackRange) && targetValid(tracked) && mayTake(tracked) && !passive(tracked) && !beyond(tracked) && !outdoors(tracked) && !((hasUnitFlag(tracked.kind, 'gate') || isStructureUnit(tracked.kind)) && crowded(tracked) && targetGap(w, u, tracked) > attackRange) && !(hasUnitFlag(tracked.kind, 'gate') && w.gates.find(g => g.id === tracked.id)?.open) && !gateInTheWay(w, u, tracked, [u.garrison ?? -1, tracked.garrison ?? -1, hasUnitFlag(tracked.kind, 'gate') ? tracked.id : -1]) && (buildingBox(w, tracked) ? targetGap(w, u, tracked) : distance(u, tracked)) <= aggro * w.balance.tuning.combat.targetRetentionMultiplier && withinLeash(tracked) ? tracked : undefined;
      enemy = retained;
      let best = Infinity, bestRank = Infinity;
      // In a Kingdom match builders and Carts are taken only when no soldier or hero is to be had, and buildings only when none of those is.
      const rank = (t: Unit) => w.kingdom ? targetRank(t.kind) : 0, heldRank = retained ? rank(retained) : 0, heldSecond = heldRank > 0;
      const held = retained && u.commitment?.target === retained.id ? u.commitment : undefined, heldGap = retained ? gapTo(retained) : Infinity;
      // A committed soldier that has made no progress chooses afresh (in an engaged Regiment the re-deal below does that instead).
      const reconsider = !!held && groundMelee && !fighting && heldGap > attackRange && isUnitTarget(retained!.kind) && w.time - held.at >= w.balance.utility.commitStallSeconds - 1e-9;
      // One that keeps its enemy looks round only for a preferred one.
      if (!retained || heldSecond || reconsider || !matchesPriority(retained, priority) && (priority !== 'closest' || named && !fighting || blockers.size)) visitTargetCandidates(targetingHash, u, aggro, t => {
        // Cheap range checks first: gate tests are the expensive part of this loop.
        // An axis gap beyond the range already proves the distance is out of range.
        // One of his own side is never taken (`targetValid`), and is not measured.
        if (!enemies(w, u.team, t.team)) return;
        const box = buildingBox(w, t), reach = aggro + (box ? Math.hypot(box.halfWidth, box.halfDepth) : statsFor(w, t.kind).radius);
        if (Math.abs(u.x - t.x) > reach || Math.abs(u.z - t.z) > reach) return;
        let d = box ? boxDistance(u, box) : distance(u, t) - statsFor(w, t.kind).radius;
        if (d > aggro || !targetValid(t) || !mayTake(t) || passive(t) || beyond(t)) return;
        if (shoots) d = gapTo(t);
        // Not back to the enemy just left, and no leaving a troop or hero in reach for one that is not.
        if (held && !heldSecond && d > attackRange && (t.id === held.left || heldGap <= attackRange && isUnitTarget(retained!.kind))) return;
        if (u.reacquireAfter !== undefined && d > attackRange) return;
        // Neutral boss responds to nearby attackers; ordinary units need an explicit boss order.
        if (hasUnitFlag(t.kind, 'boss') && !definition.flags.keep) return;
        if (!withinLeash(t) || outdoors(t)) return;
        if (hasUnitFlag(t.kind, 'gate') && w.gates.find(g => g.id === t.id)?.open || gateInTheWay(w, u, t, [u.garrison ?? -1, t.garrison ?? -1, hasUnitFlag(t.kind, 'gate') ? t.id : -1])) return;
        const preferred = t === named || matchesPriority(t, priority) || !!blockers.get(t.id)?.some(team => allied(w, team, u.team));
        const crowd = groundMelee && !isHero ? tuneCombat.crowdPenalty * Math.max(0, (claims.get(t.id) ?? 0) - (claimed.get(u.id) === t.id ? 1 : 0) - placesToSwing(slotTarget(w, t), statsFor(w, u.kind).radius, slotTune)) : 0;
        const score = d + crowd - (preferred ? w.balance.tuning.combat.targetPriorityBias : 0);
        const later = rank(t);
        if ((!retained || reconsider || later < heldRank || preferred && !(t === named && fighting) && !matchesPriority(retained, priority)) &&
          (later === bestRank ? score < best || score === best && t.id < (enemy?.id ?? Infinity) : later < bestRank)) { enemy = t; best = score; bestRank = later; }
      });
      if (reconsider) held!.at = w.time;
      // On the way home the place the fighting began is kept from enemy to enemy, or one after another would lead him off.
      if (enemy && enemy.id !== u.autoTarget && !(homeward && u.autoTargetAnchor)) u.autoTargetAnchor = copyPoint(movingAnchor);
      u.autoTarget = enemy?.id;
      if (enemy) u.reacquireAfter = undefined;
      else if (!homeward) u.autoTargetAnchor = undefined;
    }
    if (!prowls && !explicit) u.autoTarget = undefined;
    enemy ??= named;
    // Soldiers, heroes and workers come before it, other buildings after it.
    if (breach && (!enemy || targetRank(enemy.kind) === 2) && !inMerchantZone(u, w.map) && (!siege || siegeTargetable(w, u, breach)) && gapTo(breach) <= Math.max(aggro, w.balance.kingdom.siege.engageRange)) { enemy = breach; u.autoTarget = breach.id; }
    // A Routing troop strikes back at a melee enemy already in reach when cornered or at its own Keep; it never chases (#179, ADR 0010).
    if (!enemy && groundMelee && isRouting(r) && !u.waiting && isTroopDefinition(u.kind) && u.garrison === undefined && u.attackTimer >= 0) {
      const near: Unit[] = [];
      visitTargetCandidates(targetingHash, u, attackRange, t => { if (targetValid(t) && !passive(t) && !hasUnitFlag(t.kind, 'gate') && !hasUnitFlag(t.kind, 'boss')) near.push(t); });
      enemy = routingSelfDefence(w, u, near, gapTo, attackRange);
    }
    let barrier = gateInTheWay(w, u, enemy ?? u.goal, [u.garrison ?? -1, enemy?.garrison ?? -1, enemy && hasUnitFlag(enemy.kind, 'gate') ? enemy.id : -1]);
    if (barrier && !inView(w, u.team, barrier)) barrier = undefined;
    if (barrier && enemy) enemy = enemies(w, u.team, barrier.team) ? barrier : undefined;
    else if (barrier && !passive(barrier) && enemies(w, u.team, barrier.team) && u.order !== 'move' && u.order !== 'retreat' && u.order !== 'hold' && (w.players[u.team]?.autoTracking || marching)) { enemy = barrier; u.autoTarget = barrier.id; }
    // An engaged soldier, or the hero, whose chosen enemy is out of reach strikes one that is in reach rather than stand beside it (#140).
    if ((fighting || isHero && u.order !== 'hold') && enemy && (!explicit || named) && gapTo(enemy) > attackRange) {
      let nearest: Unit | undefined, nearestGap = Infinity;
      visitTargetCandidates(targetingHash, u, attackRange, t => {
        const gap = gapTo(t);
        if (gap <= attackRange && gap < nearestGap && targetValid(t) && !passive(t) && !hasUnitFlag(t.kind, 'boss') && !hasUnitFlag(t.kind, 'gate') && !gateInTheWay(w, u, t, [u.garrison ?? -1, t.garrison ?? -1])) { nearest = t; nearestGap = gap; }
      });
      if (nearest) { enemy = nearest; u.autoTarget = nearest.id; }
    }
    // One that strikes stays with his enemy until it is dead, unless far more men are on it than on another he can strike from where he stands.
    if (fighting && groundMelee && enemy && enemy !== named && u.attackTimer === 0 && isUnitTarget(enemy.kind) && !inRoutingRegiment(w, enemy) && gapTo(enemy) <= attackRange) {
      let other: Unit | undefined, fewest = (claims.get(enemy.id) ?? 0) - FEWER_MEN;
      if (fewest >= 0) visitTargetCandidates(targetingHash, u, attackRange, t => {
        const on = claims.get(t.id) ?? 0;
        if (on > fewest || on === fewest && other && t.id > other.id || gapTo(t) > attackRange - STAYS_IN_REACH || !isUnitTarget(t.kind) || !targetValid(t) || inRoutingRegiment(w, t) || gateInTheWay(w, u, t)) return;
        other = t; fewest = on;
      });
      if (other) {
        const place = u.commitment?.place;
        u.commitment = { target: other.id, best: gapTo(other), at: w.time, left: enemy.id, ...(place ? { place: { x: enemy.x + place.x - other.x, z: enemy.z + place.z - other.z } } : {}) };
        enemy = other; u.autoTarget = other.id;
      }
    }
    // Kingdom: a Catapult under a Move goes; it does not stop for what it could throw at (`stepSetUp`).
    if (w.kingdom && definition.flags.artillery && retiring && distance(u, u.goal) > w.balance.tuning.regiments.movingDestinationThreshold) { enemy = undefined; u.autoTarget = undefined; }
    const d = enemy ? gapTo(enemy) : Infinity;
    const slotted = groundMelee && !!enemy && u.speed > 0 && !definition.flags.boss && u.order !== 'hold' && u.order !== 'move' && u.order !== 'retreat';
    if (groundMelee) setClaim(u, enemy?.id);
    let stale = false;
    const commitment = u.commitment;
    if (!groundMelee || !enemy || definition.flags.boss) delete u.commitment;
    else if (commitment?.target !== enemy.id) { u.commitment = { target: enemy.id, best: d, at: w.time, left: commitment?.target }; }
    else {
      if (d <= attackRange) { delete commitment.wait; delete commitment.path; delete commitment.pathBest; }
      if (commitment.path) {
        if (distance(u, commitment.path[0]) <= WAYPOINT_REACHED) { commitment.path = commitment.path.slice(1); commitment.at = w.time; commitment.pathBest = commitment.path.length ? distance(u, commitment.path[0]) : undefined; }
        else if (distance(u, commitment.path[0]) <= commitment.pathBest! - COMMIT_PROGRESS) { commitment.pathBest = distance(u, commitment.path[0]); commitment.at = w.time; }
        if (!commitment.path.length) { delete commitment.path; delete commitment.pathBest; }
      }
      const toWaypoint = commitment.via ? distance(u, commitment.via) : Infinity;
      if (d <= attackRange || d <= commitment.best - COMMIT_PROGRESS) { commitment.best = d; commitment.at = w.time; }
      else if (toWaypoint <= (commitment.viaBest ?? 0) - COMMIT_PROGRESS) { commitment.viaBest = toWaypoint; commitment.at = w.time; }
      stale = w.time - commitment.at >= w.balance.utility.commitStallSeconds - 1e-9;
      // No nearer for so long: his place goes back, and he is dealt another on his Regiment's beat.
      if (stale) { if (commitment.place) commitment.failed = commitment.place; dropPlace(u); }
    }
    // His enemy is dead or gone and there is no other: he stands where the fight has left him. With tracking off only one on his way fights unasked, so he keeps to it until the fight is over.
    if (!enemy && lost && (!marching || w.players[u.team].autoTracking) && r && !u.tactical && !siege && staying.has(r) && comesFirst(lost.kind)) standHere(u, r);
    const resting = !enemy && !definition.flags.boss && distance(u, u.goal) <= AT_REST;
    plans.push({ u, definition, r, hero, isHero, rally, ranged: !!ranged, attackRange, enemy, d, slotted, fighting, named, beyond, stale, resting, aside, limited });
  }
  // Each target gives its attackers distinct slots, nearest attacker first: ring 0 swings, the rest queue behind.
  /** Room a soldier needs from a Structure footprint: a body's width, but a besieger may press right up to the Keep or Gate it is hitting. */
  const siegeRoom = (enemy: Unit | undefined, radius: number) => enemy && (isStructureUnit(enemy.kind) || hasUnitFlag(enemy.kind, 'gate')) ? 0.1 : radius;
  steeringHash ??= unitSpatialHash(w, living);
  /** True when another soldier already stands on this place, so a slot there is not one anybody can use (#140). */
  const standsOn = (point: Point, self: Unit, radius: number, share = 0.9, enemiesOnly = false) => {
    const hash = steeringHash!, cx = Math.floor(point.x / hash.cellSize), cz = Math.floor(point.z / hash.cellSize);
    for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) for (const other of hash.cells.get((cx + ox + 8192) * 16384 + cz + oz + 8192) ?? []) {
      if (other.id !== self.id && (!enemiesOnly || !allied(w, self.team, other.team)) && Math.hypot(other.x - point.x, other.z - point.z) < (radius + hash.radii.get(other.id)!) * share) return true;
    }
    return false;
  };
  /** True when bodies stand on the straight way from one place to another. */
  const runBlocked = (from: Point, to: Point, self: Unit, radius: number) => {
    const length = distance(from, to);
    for (let along = 0.4; along < length - 0.3; along += 0.4) if (standsOn({ x: from.x + (to.x - from.x) * along / length, z: from.z + (to.z - from.z) * along / length }, self, radius)) return true;
    return false;
  };
  /** True when a soldier that is striking stands on this place: a place reserved for another is lost to him, not to one only passing over it. */
  const strikerOn = (point: Point, self: Unit, radius: number) => plans.some(p => p.u !== self && p.d <= p.attackRange && Math.hypot(p.u.x - point.x, p.u.z - point.z) < (radius + statsFor(w, p.u.kind).radius) * 0.9);
  /** Whether a soldier can walk to a place: a shut Gate, with its wall line, does not lie between them. One plane test per gate, no search. */
  const reachable = (u: Unit, to: Point) => !gateInTheWay(w, u, to);
  /** Kingdom: a place to swing from has no wall between it and the enemy. */
  const swings = (from: Point, enemy: Unit) => !w.kingdom || !blowStopped(w, from, enemy);
  // A soldier with a place reserved for him keeps it, wherever his enemy goes, until another strikes from there or solid ground shuts it.
  for (const p of plans) {
    const place = p.slotted ? p.u.commitment?.place : undefined;
    if (!place) continue;
    // One that has begun to run is chased, not surrounded: the places round it are given up, or its Regiment could not get away.
    if (inRoutingRegiment(w, p.enemy!)) { dropPlace(p.u); continue; }
    const point = { x: p.enemy!.x + place.x, z: p.enemy!.z + place.z }, radius = statsFor(w, p.u.kind).radius;
    if (!strikerOn(point, p.u, radius) && swings(point, p.enemy!) && bodyFits(point, radius, w.map, w.structures, w.units)) p.slot = { ring: 0, index: 0, count: 1, point };
    else dropPlace(p.u);
  }
  const kept = plans.filter(p => p.slot && p.u.commitment?.place).map(p => ({ team: p.u.team, point: p.slot!.point, radius: statsFor(w, p.u.kind).radius }));
  const books = new Map<number, { book: SlotBook; list: Plan[] }>();
  for (const p of plans) if (p.slotted) {
    const target = p.enemy!;
    let entry = books.get(target.id);
    if (!entry) {
      const structure = isStructureUnit(target.kind) || hasUnitFlag(target.kind, 'gate');
      entry = { book: new SlotBook(slotTarget(w, target), slotTune, structure), list: [] };
      books.set(target.id, entry);
    }
    if (p.slot) entry.book.occupy(p.slot.point, statsFor(w, p.u.kind).radius, 0); else entry.list.push(p);
  }
  const heroAt = new Set(plans.filter(p => p.isHero && p.enemy).map(p => p.enemy!.id));
  for (const [, { book, list }] of [...books].sort((a, b) => Number(heroAt.has(b[0])) - Number(heroAt.has(a[0])))) {
    // The hero claims his place ahead of any soldier: his men make room for him. A ram (#151) claims its place at a Structure before the soldiers crowding it.
    // A soldier striking, then one that held a place to swing from, keeps it: a newcomer only a little nearer does not take it away.
    list.sort((a, b) => Number(b.isHero) - Number(a.isHero) || Number(!!b.definition.flags.ram) - Number(!!a.definition.flags.ram) || Number(b.d <= b.attackRange) - Number(a.d <= a.attackRange) || Number(!!b.u.commitment?.placed) - Number(!!a.u.commitment?.placed) || a.d - b.d || a.u.id - b.u.id);
    for (const p of list) {
      const radius = statsFor(w, p.u.kind).radius, targetRadius = statsFor(w, p.enemy!.kind).radius;
      const slot = book.claim(p.u, radius, place);
      // A place on the far side of a wall line or a shut Gate is no place for this soldier (#212): it would stand for ever without a way there; it queues instead.
      // Round a Kingdom building a place behind a cliff or wall, with no way there at all, is no place either.
      function place(point: Point, ring: number) { const placed = usableAt(point, ring); return placed && (!book.arc || reachable(p.u, placed)) && (!w.kingdom || sameGround(w, p.u.team, p.u, placed) && (ring > 0 || swings(placed, p.enemy!))) ? placed : undefined; }
      function usableAt(point: Point, ring: number): Point | undefined {
        // Over blocked ground (a Keep stands behind walls and rock) the slot moves outward along its bearing to the first place a whole body fits (#142).
        // Outward is away from the centre of a round target, and straight off the nearest edge of a building.
        const box = book.target.box, from = box ? nearestOnBox(point, box) : p.enemy!, edge = box ? 0 : targetRadius;
        const room = siegeRoom(p.enemy!, radius), bearing = Math.atan2(point.x - from.x, point.z - from.z), base = distance(point, from);
        let nudged = false;
        for (let out = 0; out <= 3; out += 0.25) {
          const candidate = { x: from.x + Math.sin(bearing) * (base + out), z: from.z + Math.cos(bearing) * (base + out) };
          if (ring === 0 && base + out - edge > p.attackRange) return undefined;
          if (!walkable(candidate, w.map, w.structures, w.units) || !hasRoom(w, candidate, room) || room === radius && standsOn(candidate, p.u, radius, 0.9, p.isHero) || p.fighting && kept.some(other => other.team === p.u.team && distance(other.point, candidate) < radius + other.radius)) continue;
          if (bodyFits(candidate, radius, w.map, w.structures, w.units, room)) return candidate;
          // A place whose centre is open but whose body would touch a wall moves to the nearest ground the body fits on (#142); it is a place to swing from only while still in reach.
          if (nudged) continue;
          nudged = true;
          const place = slotGround(w, candidate, p.u, room);
          if ((ring > 0 || targetGap(w, place, p.enemy!) <= p.attackRange) && !(room === radius && standsOn(place, p.u, radius, 0.9, p.isHero))) return place;
        }
        return undefined;
      }
      if (book.arc) structureRingForTests.set(p.u.id, { ring: slot.ring, point: { x: slot.point.x, z: slot.point.z } });
      slot.point = slotGround(w, slot.point, p.u, siegeRoom(p.enemy!, radius));
      p.slot = slot;
      if (p.isHero && slot.ring === 0) kept.push({ team: p.u.team, point: slot.point, radius });
    }
  }
  // Engaged melee soldiers without a place are dealt one (the Scouring rule), a Regiment at a time when the fight begins and then on its beat: the free place to swing from, at any enemy of the fight,
  // that is the shortest walk between the bodies (walks.ts). It is reserved, and the walk to it is one commitment. Until its beat a soldier walks straight at the enemy it chose.
  const beat = w.balance.utility.dealBeatSeconds, onBeat = (r: Regiment) => { const phase = (r.team * 7 + r.index * 3) % 10 / 10 * beat; return Math.floor((w.time - phase) / beat + 1e-6) > Math.floor((w.time - dt - phase) / beat + 1e-6); };
  const dealing = new Map<string, Plan[]>();
  // Of the Regiments whose fight begins in this step one is dealt at once, unless another engaged one is on its beat, and the others on their beat: a deal is the dearest thing in a step.
  const beginning = w.regiments.some(r => r.engagedSince !== undefined && onBeat(r)) ? undefined : w.regiments.find(r => r.engagedSince === w.time);
  for (const p of plans) {
    if (!p.slotted || p.limited || !p.fighting || !p.r || p.u.target !== undefined && !p.named && !p.aside || p.d <= p.attackRange || !p.enemy || !isUnitTarget(p.enemy.kind) || p.u.commitment?.place || !onBeat(p.r) && p.r !== beginning) continue;
    // A running enemy is chased, not surrounded.
    if (inRoutingRegiment(w, p.enemy)) continue;
    const key = `${p.r.team}:${p.r.index}:${statsFor(w, p.u.kind).radius}`, list = dealing.get(key);
    if (list) list.push(p); else dealing.set(key, [p]);
  }
  const strikers = new Set(plans.filter(p => p.d <= p.attackRange).map(p => p.u.id));
  for (const list of dealing.values()) {
    const { r, u: first, attackRange } = list[0], radius = statsFor(w, first.kind).radius, seats: { t: Unit; enemy: number; point: Point; bias: number }[] = [], men = new Map<number, number>();
    const open = (point: Point, more: number) => bodyFits(point, radius + more, w.map, w.structures, w.units);
    const near = (t: Unit) => !w.kingdom || sameGround(w, first.team, first, t);
    const reserved = plans.filter(p => p.u.team === first.team && p.slot && (p.u.commitment?.place || p.isHero && p.slot.ring === 0)).map(p => ({ point: p.slot!.point, keep: (radius + statsFor(w, p.u.kind).radius) }));
    const bodies = living.filter(u => u.hp > 0 && steeringHash!.radii.has(u.id) && (u.team !== first.team || strikers.has(u.id))).map(u => ({ x: u.x, z: u.z, id: u.id, keep: (radius + steeringHash!.radii.get(u.id)!) }));
    // Men of other Regiments going for an enemy, and all the men at it already: striking it or with a place at it.
    const mine = new Set(list.map(p => p.u.id)), othersAt = new Map<number, number>(), at = new Map<number, number>();
    for (const [id, target] of claimed) if (!mine.has(id)) othersAt.set(target, (othersAt.get(target) ?? 0) + 1);
    for (const p of plans) if (p.enemy && (p.u.commitment?.place || p.d <= p.attackRange)) at.set(p.enemy.id, (at.get(p.enemy.id) ?? 0) + 1);
    const free = (point: Point) => reserved.every(other => distance(other.point, point) >= other.keep);
    for (const t of living) {
      if (t.hp <= 0 || t.garrison !== undefined || !isUnitTarget(t.kind) || !enemies(w, first.team, t.team) || inRoutingRegiment(w, t) || inMerchantZone(t, w.map)) continue;
      if (!near(t) || !inView(w, first.team, t)) continue;
      const targetRadius = statsFor(w, t.kind).radius;
      if (!list.some(p => distance(p.u, t) - targetRadius <= ENGAGEMENT_RANGE)) continue;
      const bias = matchesPriority(t, r!.priority) || list.some(p => p.named === t) ? PREFERRED_WALK_BIAS : 0;
      const others = othersAt.get(t.id) ?? 0, room = ringZeroCapacity(targetRadius, radius, slotTune), on = at.get(t.id) ?? 0;
      men.set(t.id, room - on);
      if (on >= room) continue;
      // Two rings: against him, and as far off as the weapon reaches, from where a second rank strikes between the men of the first.
      const close = ringRadius(targetRadius, radius, 0, slotTune), reach = targetRadius + attackRange - REACH_SLACK;
      for (const [ring, near, count] of [[close, RING_BIAS, ringCount(close, slotTune)], [reach, 0, Math.floor(Math.PI * reach / radius * 2)]]) {
        for (let index = 0; index < count; index++) { const point = slotPoint(t, ring, index, count); if (!standsOn(point, t, radius, 1) && free(point) && open(point, 0) && swings(point, t)) seats.push({ t, enemy: t.id, point, bias: bias + near - tuneCombat.crowdPenalty * others }); }
      }
    }
    const walks = dealWalks(list.map(p => p.u), seats, bodies, radius * 2, open, seat => {
      const { t } = seats[seat], left = men.get(t.id)! - 1;
      men.set(t.id, left);
      for (const other of seats) if (other.t === t) other.bias = left > 0 ? other.bias - tuneCombat.crowdPenalty : -Infinity;
    }, (walker, seat) => {
      const { u, beyond } = list[walker], { t, point } = seats[seat], failed = u.commitment?.target === t.id ? u.commitment.failed : undefined;
      if (failed && Math.hypot(t.x + failed.x - point.x, t.z + failed.z - point.z) < radius) return false;
      return distance(u, t) - statsFor(w, t.kind).radius <= ENGAGEMENT_RANGE && !beyond(t) && !gateInTheWay(w, u, t, [u.garrison ?? -1, t.garrison ?? -1]);
    });
    for (const { walker, seat, points } of walks) {
      const p = list[walker], { point } = seats[seat], u = p.u;
      // Of the enemies he can strike from there, the one with the fewest men on it.
      let t = seats[seat].t;
      if (t !== p.named) for (const { t: other } of seats) if (other !== t && distance(other, point) - statsFor(w, other.kind).radius <= attackRange - REACH_SLACK + 1e-6 && (claims.get(other.id) ?? 0) < (claims.get(t.id) ?? 0)) t = other;
      const d = distance(u, t) - statsFor(w, t.kind).radius;
      while (points.length && distance(u, points[0]) <= WAYPOINT_REACHED) points.shift();
      u.commitment = { target: t.id, best: d, at: w.time, left: t.id === p.enemy!.id ? u.commitment?.left : p.enemy!.id, place: { x: point.x - t.x, z: point.z - t.z }, ...(points.length ? { path: points, pathBest: distance(u, points[0]) } : {}) };
      p.stale = false; p.enemy = t; p.d = d; p.slot = { ring: 0, index: 0, count: 1, point };
      u.autoTarget = t.id; u.autoTargetAnchor = copyPoint(u.goal); setClaim(u, t.id);
    }
    // Nothing he can reach: he waits behind the fight and looks again on the next beat.
    for (const p of list) if (!p.u.commitment!.place) { p.u.commitment!.wait = true; p.u.commitment!.at = w.time; }
  }
  for (const p of plans) if (p.u.commitment) p.u.commitment.placed = p.slot?.ring === 0;
  const atBoss = (p: Plan) => !!p.enemy && hasUnitFlag(p.enemy.kind, 'boss');
  // A soldier with no place to swing from at any enemy waits close behind the fight on its own side of it, facing it; it does not go round.
  for (const p of plans) if (p.slotted && !p.isHero && (p.fighting && p.u.commitment?.wait || atBoss(p) && p.slot && p.slot.ring > 0) && p.slot && p.d > p.attackRange && !isStructureUnit(p.enemy!.kind) && !hasUnitFlag(p.enemy!.kind, 'gate')) {
    const enemy = p.enemy!, radius = statsFor(w, p.u.kind).radius, gap = distance(p.u, enemy) || 1;
    const stand = Math.min(gap, ringRadius(statsFor(w, enemy.kind).radius, radius, 1, slotTune));
    p.waiting = true;
    p.slot.point = slotGround(w, { x: enemy.x + (p.u.x - enemy.x) / gap * stand, z: enemy.z + (p.u.z - enemy.z) / gap * stand }, p.u, radius);
  }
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
      // A Kingdom building is its footprint, not a body of its radius.
      if (other.id === u.id || other.hp <= 0 || buildingBox(w, other)) continue;
      const min = (radius + statsFor(w, other.kind).radius) * floor, before = Math.hypot(u.x - other.x, u.z - other.z);
      if (before < min + 1 && Math.hypot(next.x - other.x, next.z - other.z) < min && Math.hypot(next.x - other.x, next.z - other.z) < before - 1e-9) return other;
    }
    return undefined;
  };
  const atStructure = (p: Plan) => !!p.enemy && !p.definition.flags.ram && p.d < p.attackRange + 8 && (isStructureUnit(p.enemy.kind) || hasUnitFlag(p.enemy.kind, 'gate')) && p.slot?.ring === 0;
  /** Open ground the whole body fits on all the way to a waypoint, with no shut Gate between. */
  function openWay(u: Unit, to: Point, radius: number) {
    if (blockingGate(w, u, to)) return false;
    const length = distance(u, to);
    for (let along = Math.min(2, length); ; along = Math.min(along + 2, length)) {
      if (!bodyFits({ x: u.x + (to.x - u.x) * along / (length || 1), z: u.z + (to.z - u.z) * along / (length || 1) }, radius, w.map, w.structures, w.units)) return false;
      if (along >= length) return true;
    }
  }
  // The hero needs no way round: his own men do not hold him up.
  for (const p of plans) if (p.slotted && !p.isHero && (p.fighting || atStructure(p) || atBoss(p)) && !p.waiting && p.slot && p.d > p.attackRange) {
    const { u } = p, radius = statsFor(w, u.kind).radius, goal = p.slot.point, held = u.commitment;
    // In a fight with a troop or hero the walk is the one it was dealt: straight, or by its waypoints.
    if (p.fighting && isUnitTarget(p.enemy!.kind) && !inRoutingRegiment(w, p.enemy!) && (u.target === undefined || p.named || p.aside)) {
      if (held?.path) { if (openWay(u, held.path[0], radius)) p.via = held.path[0]; else dropPlace(u); }
      continue;
    }
    // A chosen way round is kept until it is reached, solid ground shuts it, or the commitment ends.
    if (held?.via) {
      if (!p.stale && distance(u, held.via) > 0.5 && openWay(u, held.via, radius)) { p.via = held.via; continue; }
      delete held.via; delete held.viaBest;
    }
    if (atBoss(p)) {
      // A big round body is gone round along the outside of its strikers, not by a step to the side: a sixth of a turn at a time, the short way.
      const boss = p.enemy!, targetRadius = statsFor(w, boss.kind).radius, ring = ringRadius(targetRadius, radius, 0, slotTune);
      const from = Math.atan2(u.x - boss.x, u.z - boss.z), turn = Math.atan2(Math.sin(Math.atan2(goal.x - boss.x, goal.z - boss.z) - from), Math.cos(Math.atan2(goal.x - boss.x, goal.z - boss.z) - from));
      if (Math.abs(turn) > Math.PI / 6) {
        const at = from + Math.sign(turn) * Math.PI / 6, out = ring + slotTune.ringSpacing * 2.5;
        const via = { x: boss.x + Math.sin(at) * out, z: boss.z + Math.cos(at) * out };
        if (openWay(u, via, radius)) p.via = via;
      }
      continue;
    }
    const keep = (via: Point) => { p.via = via; if (held) { held.via = via; held.viaBest = distance(u, via); } };
    // Only bodies near at hand start a sidestep.
    const near = Math.min(1, w.balance.utility.sidestepLookAhead / (distance(u, goal) || 1));
    const blocked = runBlocked(u, { x: u.x + (goal.x - u.x) * near, z: u.z + (goal.z - u.z) * near }, u, radius), shutBy = atStructure(p) ? firstStepShut(u, goal, radius) : undefined;
    if (!blocked && !shutBy) continue;
    if (!blocked && shutBy) {
      // Only the friend beside it is in the way (the end of a row of strikers): step out from it first, then on to the place.
      const gap = distance(u, shutBy) || 1, out = { x: u.x + (u.x - shutBy.x) / gap * 1.2, z: u.z + (u.z - shutBy.z) / gap * 1.2 };
      if (!blockingGate(w, u, out) && bodyFits(out, radius, w.map, w.structures, w.units) && !runBlocked(u, out, u, radius)) { keep(out); continue; }
    }
    const box = buildingBox(w, p.enemy!);
    if (box) {
      // A place far round a building is walked to along the outside of its strikers, a few metres at a time: a step to the side of the straight line would lead off into them.
      const round = roundBox(box, radius + slotTune.gap + slotTune.ringSpacing * 1.5), here = round.nearest(u);
      let along = (round.nearest(goal) - here + round.length) % round.length;
      if (along > round.length / 2) along -= round.length;
      // The short way round, unless something solid (a wall built close beside it) shuts it before the place and the other way is open: else he would turn back at it for good.
      const shut = (whole: number) => {
        for (let gone = ROUND_STEP; gone < Math.abs(whole); gone += ROUND_STEP) if (!bodyFits(round.at(here + Math.sign(whole) * gone), radius, w.map, w.structures, w.units)) return true;
        return false;
      };
      const other = along - Math.sign(along) * round.length;
      if (Math.abs(along) > ROUND_STEP && shut(along) && !shut(other)) along = other;
      if (Math.abs(along) > ROUND_STEP) {
        const via = round.at(here + Math.sign(along) * ROUND_STEP);
        if (openWay(u, via, radius)) { keep(via); continue; }
      }
    }
    const length = distance(u, goal) || 1, axis = { x: (goal.x - u.x) / length, z: (goal.z - u.z) / length }, perp = { x: axis.z, z: -axis.x };
    const centre = centroids.get(`${u.team}:${u.regiment}`) ?? u;
    const lateral = (u.x - centre.x) * perp.x + (u.z - centre.z) * perp.z;
    const side = held?.side ?? (Math.abs(lateral) > 0.3 ? Math.sign(lateral) : u.id % 2 ? 1 : -1);
    // The sidestep must be open ground the whole body fits on, all the way there (#142: a cliff, river or wall on it would pin the
    // soldier or send it the long way round); try the other side, else head straight on.
    // Bodies count too (#212): of the two sides, the one with no body on the way out and none between the waypoint and the place; a side that leads into the
    // row of strikers it is meant to get round (or shuts the soldier in again) is taken only when neither is clear.
    for (const clear of [true, false]) {
      for (const way of [side, -side]) {
        // A side he has just taken is not left again at once, or he turns to and fro on the spot (#224).
        if (held?.side === side && way !== side && w.time - (held.sideAt ?? -Infinity) < w.balance.utility.commitStallSeconds) continue;
        const via = { x: u.x + perp.x * way * 6, z: u.z + perp.z * way * 6 };
        if (blockingGate(w, u, via)) continue;
        let open = true;
        for (let along = 2; open && along <= 6; along += 2) open = bodyFits({ x: u.x + perp.x * way * along, z: u.z + perp.z * way * along }, radius, w.map, w.structures, w.units);
        if (open && clear && (runBlocked(u, via, u, radius) || runBlocked(via, goal, u, radius))) open = false;
        if (open) { keep(via); if (held) { if (held.side !== way) held.sideAt = w.time; held.side = way; } break; }
      }
      if (p.via) break;
    }
  }
  const dealtWalkers = new Set(plans.filter(p => p.fighting && p.d > p.attackRange && p.u.commitment?.place).map(p => p.u.id));
  const holding = new Set<number>();
  const turnLimit = w.balance.tuning.steering.turnRate * dt;
  // Everybody who walks to a point walks on his own (ADR 0015): with nothing to fight, or on the way to a named target still far off.
  const farOff = (p: Plan) => p.u.order === 'attack' && !!p.enemy && p.enemy.id === p.u.target && !p.fighting && p.d > ENGAGEMENT_RANGE && !!p.r && !p.u.tactical;
  const standing = new Set<number>(), walkers: Plan[] = [], walking: Walking[] = [];
  for (const p of plans) {
    if (p.u.speed <= 0 || p.u.garrison !== undefined || p.definition.flags.boss) continue;
    // A siege engine is too heavy to step aside: it keeps its place and goes back to it.
    if (p.resting) { if (!isSiegeEngine(p.u.kind)) standing.add(p.u.id); } else if (!p.enemy || farOff(p)) walkers.push(p);
  }
  const onTheWay = new Set(walkers.map(p => p.u.id));
  if (!w.kingdom) findWays(w, walkers);
  else {
    // Kingdom: each side's ways lead round the Gates that are shut to it.
    const bySide = new Map<SideGround | undefined, Plan[]>();
    for (const p of walkers) { const side = p.definition.category === 'worker' ? undefined : sideGround(w, p.u.team), list = bySide.get(side); if (list) list.push(p); else bySide.set(side, [p]); }
    for (const list of bySide.values()) { walkAs(w, list[0].u); findWays(w, list); }
    walkAs(w);
  }
  // A walking hero passes through his own men and they through him; where he stops they are pushed off him.
  const passing = new Set(plans.filter(p => p.isHero && !p.resting && p.u.garrison === undefined && p.d > p.attackRange).map(p => p.u.id));
  const near: Near = (at, reach, visit) => {
    const { cellSize, cells } = steeringHash!, x0 = Math.floor((at.x - reach) / cellSize), x1 = Math.floor((at.x + reach) / cellSize), z0 = Math.floor((at.z - reach) / cellSize), z1 = Math.floor((at.z + reach) / cellSize);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) for (const other of cells.get((x + 8192) * 16384 + z + 8192) ?? []) visit(other);
  };
  const advance = (p: Plan, slotGoal?: Point, nudge = false) => {
    const { u, definition, r, rally, ranged, attackRange, enemy, d, isHero } = p, onWay = onTheWay.has(u.id);
    walkAs(w, u);
    // At a building he makes for the nearest of its edge, not for a middle he can never stand in.
    const box = enemy ? buildingBox(w, enemy) : undefined, edge = box && nearestOnBox(u, box);
    const shoots = !!w.kingdom && !!enemy && u.order !== 'hold' && !onWay && isRangedTroopDefinition(u.kind);
    const goal = definition.flags.boss ? enemy ?? w.map.boss : enemy && u.order !== 'hold' && !onWay ? shoots && edge && firingPlace(w, u, enemy, attackRange) || (edge ?? enemy) : u.goal;
    // One who stands with nothing to fight looks the way his Regiment went; one who walks faces the way he really walks (#174), which is set after the step below; a fighter faces his enemy.
    const inPlace = !enemy && r && distance(u, goal) < w.balance.tuning.regiments.movingDestinationThreshold || distance(u, goal) <= AT_REST;
    const marching = !nudge && (!enemy || onWay) && !inPlace;
    // So does one on his way to an enemy he is not yet near enough to fight (#157, #176): his way may lead round something, and he would walk it sideways.
    // Near him, or standing, he faces him. A shooter with no line of fire is not near enough, however close.
    const faring = !nudge && !!enemy && !onWay && !inPlace && !p.waiting && !definition.flags.boss && (d > attackRange + w.balance.tuning.steering.fightFaceDistance || shoots && shotStopped(w, u, enemy));
    if (!nudge && !marching && !faring) u.facing = turnToward(u.facing, inPlace ? r?.facing ?? u.facing : Math.atan2(goal.x - u.x, goal.z - u.z), turnLimit);
    const speed = u.speed * (rally?.movement ?? 1) * (u.order === 'retreat' ? w.balance.tuning.combat.retreatSpeedMultiplier : 1);
    // Stop at the target's hitbox plus weapon reach, even on a large movement tick.
    // One who has no line of fire yet is still on his way round a wall.
    let amount = ranged && enemy && u.order !== 'hold' && !(shoots && d - attackRange < speed * dt && shotStopped(w, u, enemy)) ? Math.min(speed * dt, Math.max(0, d - attackRange)) : speed * dt;
    // Ease off over the last metre or two of a walk to a point or a slot, so a unit does not stop dead at full speed.
    // The easing counts down to the point it is really going to (#175): the boss with no enemy walks to its place on the map, not to its goal field.
    const arriving = p.via ? Infinity : slotGoal ? distance(u, slotGoal) : enemy ? Infinity : distance(u, goal);
    const ease = w.balance.tuning.steering;
    if (arriving < ease.arrivalSlowDistance) amount *= Math.max(ease.arrivalMinSpeed, arriving / ease.arrivalSlowDistance);
    // The boss never steps past its place: the eased step is at most the way left, so it stops there (a soldier's overshoot lands inside the 0.05 m rest radius and ends, #175).
    if (definition.flags.boss && !enemy) amount = Math.min(amount, arriving);
    const movementGoal = slotGoal ?? goal, target = onWay ? copyPoint(nextPoint(w, u)) : movementGoal;
    const beforeDistance = distance(u, target), before = { x: u.x, z: u.z };
    // A route is kept while its end is within 1.5 m of the goal; the short legs of a dealt walk need its last point to be the goal itself, or he turns back to a corner he has passed.
    if (u.commitment?.place && u.navigationRoute?.points.length === 1) u.navigationRoute.points[0] = copyPoint(movementGoal);
    steeringHash ??= unitSpatialHash(w, living);
    // The step goes through moveUnit (solid ground, #142): it stops or slides at walls, rock and closed Gates, whatever the route said. A besieger may press up to the Structure it is hitting.
    const unitRadius = steeringHash.radii.get(u.id) === undefined ? undefined : siegeRoom(enemy, steeringHash.radii.get(u.id)!);
    const steering = separationVector(w, u, steeringHash, passing);
    const heading = beforeDistance > 1e-6 ? { x: (target.x - u.x) / beforeDistance, z: (target.z - u.z) / beforeDistance } : undefined;
    if (heading && onWay && !isHero) { const side = passFriends(w, u, heading, standing, near); steering.x += heading.z * side; steering.z -= heading.x * side; }
    const round = w.kingdom && r && !isSiegeEngine(u.kind) && u.navigationRoute?.points.length && !u.navigationRoute.wide ? cornerPassed(w, u, u.navigationRoute.points[0], statsFor(w, u.kind).radius) : undefined, off = round ? distance(u, round) : 0;
    if (round && off > 0.05) moveUnit(w, u, { x: u.x + (round.x - u.x) * Math.min(1, amount / off), z: u.z + (round.z - u.z) * Math.min(1, amount / off) }, unitRadius === undefined ? undefined : { structureRoom: unitRadius });
    // A corner he cannot get round straight on, as a Gate's post, he passes the ordinary way.
    if (!round || off <= 0.05 || distance(u, before) < amount * 0.25) moveWithGates(w, u, movementGoal, amount, steering, unitRadius);
    if (heading && !isHero && amount > 0 && !p.waiting) walking.push({ u, heading, left: onWay ? distance(u, movementGoal) + (target === movementGoal ? 0 : distance(target, movementGoal)) : beforeDistance, end: movementGoal });
    // A fighter does not walk into another unit: a step that would overlap a neighbour is not taken, so a crowd in a fight queues instead of piling up (marching troops flow through one another and separation sorts them out).
    // Since #150 it also holds at any distance for a soldier chasing a routing enemy, and for a routing soldier against enemies: a pursuit or a rout at full speed
    // would run through the other side. A routing soldier still flows through its own side, as on any march, or a friend standing in its way would hold it for good.
    // A ram going for its Structure (#151) rolls on into the crowd at a gate: the men round it are pushed aside (separation), not the other way round. A routing ram has no enemy and keeps the routing rule.
    // Toward a place round a building a soldier who is not in a fight walks as on a march, through his friends: queueing there, those bound for the far side would lock one another at a corner.
    const pursuit = enemy && !onWay && !definition.flags.ram && !(box && !p.fighting) && (d < attackRange + 8 || p.fighting || inRoutingRegiment(w, enemy));
    if ((pursuit || isRouting(r) && !u.waiting) && stepsIntoCrowd(w, steeringHash, u, before, !pursuit || isHero, dealtWalkers, passing)) {
      moveUnit(w, u, before);
      // An engaged soldier boxed in by its own men tries a step to either side of the way it was going rather than stand (#140), as soon as it is
      // it is out of reach at all (#224: short by a little it would stand there for good): with bodies kept off walls (#142) a second rank could otherwise stand pinned behind the first. So does a
      // routing one, or it would stand behind the body in its way for good (#150).
      // The step is a moveUnit like any other (#142): only to ground its whole body fits on, never through a closed Gate.
      const bodyRadius = steeringHash.radii.get(u.id);
      if (amount > 0 && bodyRadius !== undefined && (isRouting(r) && !u.waiting || (p.fighting || isHero || !!enemy && hasUnitFlag(enemy.kind, 'boss')) && !p.waiting && d > attackRange)) {
        const heading = Math.atan2(target.x - before.x, target.z - before.z), room = siegeRoom(enemy, bodyRadius);
        // A committed soldier keeps to the side it chose; one on his way to a place dealt to him tries the other when he has been held up for a moment, and keeps to that then.
        const own = u.commitment?.side, other = u.commitment?.place && own && w.time - u.commitment.at >= BOXED_IN - 1e-9 ? [-own * Math.PI / 6, -own * Math.PI / 3, -own * Math.PI * 0.47] : [];
        let stepped = false;
        for (const turn of own ? [own * Math.PI / 6, own * Math.PI / 3, own * Math.PI * 0.47, ...other] : [Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2]) {
          const candidate = { x: before.x + Math.sin(heading + turn) * amount, z: before.z + Math.cos(heading + turn) * amount };
          if (overlapsNeighbourAt(w, steeringHash, u, candidate, dealtWalkers, passing) || blockingGate(w, before, candidate) || !bodyFits(candidate, bodyRadius, w.map, w.structures, w.units, room)) continue;
          moveUnit(w, u, candidate, { structureRoom: room });
          if (overlapsNeighbourAt(w, steeringHash, u, u, dealtWalkers, passing)) { moveUnit(w, u, before, { structureRoom: room }); continue; }
          if (u.commitment) u.commitment.side = Math.sign(turn);
          stepped = true;
          break;
        }
        // A routing soldier with no way past shoulders on between the enemies at a slower pace and separation parts them, or a surrounded Regiment would be cut down to the last man.
        if (!stepped && isRouting(r) && !u.waiting) {
          const push = { x: before.x + Math.sin(heading) * amount * SHOULDER_PACE, z: before.z + Math.cos(heading) * amount * SHOULDER_PACE };
          let parted = true;
          near(push, bodyRadius + 1, other => { if (enemies(w, u.team, other.team) && Math.hypot(other.x - push.x, other.z - push.z) < (bodyRadius + steeringHash!.radii.get(other.id)!) * SHOULDER_ROOM) parted = false; });
          if (parted && !blockingGate(w, before, push) && bodyFits(push, bodyRadius, w.map, w.structures, w.units, room)) moveUnit(w, u, push, { structureRoom: room });
        }
      }
    }
    else movementIntents.set(u.id, { goal: copyPoint(target), beforeDistance });
    if (marching || faring) {
      // The way it went this tick; when it did not move (held up in a crowd, or a step too small to tell) the way it is trying to go.
      const walked = distance(u, before) > w.balance.tuning.steering.marchFaceMinStep * amount && amount > 0;
      // One with an enemy and no step to take stands: he looks at his enemy.
      const aim = faring ? amount > 0 ? u.navigationRoute?.points[0] ?? target : enemy! : target;
      let heading = walked ? Math.atan2(u.x - before.x, u.z - before.z) : Math.atan2(aim.x - before.x, aim.z - before.z);
      // On his way to an enemy he looks at the next turn of it while his steps keep within 60 degrees of that: a step aside in a crowd does not swing him about.
      if (faring) heading = Math.atan2(aim.x - before.x, aim.z - before.z);
      u.facing = turnToward(u.facing, heading, turnLimit);
    }
    u.travel = Math.min(w.balance.tuning.combat.maxTravelDistance, u.travel + Math.min(distance(u, before), amount));
    // In Kingdom a fence stands on the rim, and nobody is walked out through it.
    if (!w.kingdom && !definition.flags.hero && !definition.flags.caravan && distance(u, w.map.merchant) < w.map.merchant.radius + statsFor(w, u.kind).radius && distance(u, movementGoal) < 1.5) {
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
    const { u, definition, r, hero, rally, attackRange, enemy, d, slot } = p;
    if (u.hp <= 0) continue;
    // A Kingdom Catapult that is setting up, set up with nothing in reach, or packing up, stands.
    const gun = w.kingdom && definition.flags.artillery && u.speed > 0 ? stepSetUp(w, u, enemy, attackRange, dt) : undefined;
    if (gun && gun !== 'walk') holding.add(u.id);
    if (gun === 'stay') { if (enemy) u.facing = turnToward(u.facing, Math.atan2(enemy.x - u.x, enemy.z - u.z), turnLimit); continue; }
    // An engaged soldier strikes whatever it can reach, from any rank; the slot only says where it walks to (#140).
    const over = enemy && d > attackRange + 1e-6 ? overRank(w, u, enemy, d) : undefined;
    if (enemy && (d <= attackRange + 1e-6 || over !== undefined) && (!slot || slot.ring === 0 || w.kingdom && isStructureUnit(enemy.kind) || p.fighting || p.isHero)) {
      holding.add(u.id);
      const box = buildingBox(w, enemy), struck = box ? nearestOnBox(u, box) : enemy;
      u.facing = turnToward(u.facing, Math.atan2(struck.x - u.x, struck.z - u.z), turnLimit);
      // Between the choice and the shot the enemy may have stepped behind a wall.
      if (u.attackTimer === 0 && (!isSiegeEngine(u.kind) || siegeMayStrike(w, u, enemy)) && !shotStopped(w, u, enemy)) {
        // A horseman under the Charge doctrine strikes with the charge bonus after a run (his kind's `chargeMultiplier`, else the common one), but not at a man who braces.
        const charge = definition.flags.cavalry && r?.engagement === 'charge' && u.travel > w.balance.tuning.combat.chargeTravelMinimum && !bracedAgainst(w, enemy, u);
        const warcry = activeAura(w, u, 'attackDamage');
        const aura = hero && isTroopDefinition(u.kind) && distance(u, hero) < w.balance.tuning.combat.commandAuraRadius ? 1 + w.players[u.team].training.command * w.balance.tuning.combat.commandAuraDamagePerRank : 1;
        const meleeAttack = definition.attack.style === 'melee';
        const damage = (definition.flags.hero ? u.meleeDamage : u.damage) * ordinaryAttackModifier(w, u, enemy, meleeAttack) * (charge ? w.balance.stats[definition.statsKey].chargeMultiplier ?? w.balance.tuning.combat.chargeMultiplier : 1) * (warcry?.attackDamage ?? 1) * aura * (u.garrison !== undefined ? garrisonRules(w).strength : 1);
        const kind = meleeAttack ? 'melee' : definition.attack.projectile ?? 'arrow';
        if (kind === 'melee') w.meleeHits.push({ attacker: u.id, target: enemy.id, remaining: meleeHitDelay(u.kind), damage, reach: over ?? attackRange,
          // A charge shakes its target by chargeLoss in all, shared over the charging Regiment's riders (#150: 22 a blow broke a whole Regiment at first contact).
          chargeCohesionLoss: charge ? w.balance.cohesion.chargeLoss / Math.max(1, troopsByRegiment.get(`${u.team}:${u.regiment}`)?.length ?? 1) : undefined });
        if (charge) {
          w.effects.push({ x: enemy.x, z: enemy.z, radius: 3, life: 0.5, duration: 0.5, color: '#ffd676', kind: 'charge', source: u.id, target: enemy.id });
        }
        u.travel = 0;
        u.attackTimer = u.cooldown / (rally?.attackSpeed ?? 1);
        // An artillery shot (#151) carries its strength before the modifier: it is worked out for each victim where it lands.
        if (definition.flags.artillery) launchSiegeShot(w, u, enemy, u.damage * (warcry?.attackDamage ?? 1) * aura);
        // A thrown hit likewise; a man of a Garrison throws harder, as he shoots harder.
        else if (definition.flags.thrown) launchThrown(w, u, enemy, u.damage * (warcry?.attackDamage ?? 1) * aura * (u.garrison !== undefined ? garrisonRules(w).strength : 1));
        else if (kind !== 'melee') {
          const { flightTime, duration } = projectileTiming(kind);
          const projectileId = w.nextProjectileId++;
          const { commitment: _commitment, ...shooter } = u;
          w.projectileHits.push({ projectileId, attacker: structuredClone(shooter), target: enemy.id, remaining: flightTime, damage });
          w.effects.push({ x: u.x, z: u.z, to: { x: enemy.x, z: enemy.z }, color: TEAMS[u.team]?.color ?? '#ffc872', life: duration, duration, flightTime, projectileId, radius: 0.3, kind, source: u.id, target: enemy.id,
            height: stationHeight(w, u), toHeight: stationHeight(w, enemy) });
        }
        if (kind === 'melee') w.effects.push({ x: u.x, z: u.z, to: { x: enemy.x, z: enemy.z }, color: TEAMS[u.team]?.color ?? '#ffc872', life: 0.3, duration: 0.3, radius: 0.3, kind, source: u.id, target: enemy.id,
          height: stationHeight(w, u), toHeight: stationHeight(w, enemy) });
      }
      // A swinging melee unit shuffles into the slot it was given, so a line stands as a line.
      // The hero only comes well within reach; he does not shuffle on.
      if (p.isHero) { if (slot && d > attackRange - HERO_CLOSES && u.order !== 'hold') advance(p, slot.point, true); }
      else if (slot && slot.ring === 0 && distance(u, slot.point) > w.balance.tuning.combat.slotSettleDistance) { holding.delete(u.id); advance(p, slot.point, true); }
    } else if (u.speed > 0 && u.garrison === undefined) advance(p, p.via ?? slot?.point);
  }
  walkAs(w);
  stepAside(w, walking, standing, near, dt, other => moveInUnitHash(steeringHash!, other));
  // A ram on its way to a Structure is heavy: it gives way like a unit holding its ground (#151).
  for (const p of plans) if (p.definition.flags.ram && p.enemy && isStructureUnit(p.enemy.kind)) holding.add(p.u.id);
  separateUnits(w, living, holding, { standing, passing, heroInertia: HERO_INERTIA });
  // Anything still overlapping solid ground (a Gate rebuilt on it, an obstacle that just turned solid) glides out a short step at a time.
  for (const u of living) if (u.hp > 0) settleUnit(w, u);
  // One who has been pushed or has stepped aside stands where that left him; one who has arrived stands. A named target's place (#227) is no spot to give up.
  const reach = new Map<Regiment, number>();
  for (const p of plans) {
    const { u, r } = p;
    if (u.hp <= 0 || p.isHero && !p.resting) continue;
    if (p.resting) { if (standing.has(u.id) && (u.x !== u.goal.x || u.z !== u.goal.z)) standHere(u, r); continue; }
    if (!onTheWay.has(u.id) || p.enemy || u.order === 'attack' && u.tactical) continue;
    const own = r && !u.tactical ? r : undefined;
    if (own && !reach.has(own)) reach.set(own, clumpRadius(w, troopsByRegiment.get(`${own.team}:${own.index}`) ?? [u]) + 2);
    if (hasArrived(w, u, standing, near, u.breach?.goal ?? own?.goal ?? u.goal, own ? reach.get(own)! : 3)) standHere(u, r);
  }
  const steering = w.balance.tuning.steering;
  for (const u of living) {
    const intent = movementIntents.get(u.id);
    if (!intent || distance(u, intent.goal) <= w.balance.tuning.regiments.movingDestinationThreshold) { u.navigationStuck = undefined; continue; }
    const state = u.navigationStuck;
    const current = distance(u, intent.goal);
    // In Kingdom a man on a way must get nearer than he has been: caught at a corner he may step back and forth for good.
    const way = w.kingdom && onTheWay.has(u.id) ? u.navigationRoute : undefined, held = way?.nearest && distance(way.nearest.goal, intent.goal) <= 0.01 ? way.nearest.gap : Infinity;
    const nearest = Math.min(intent.beforeDistance, held), progressed = nearest - current > steering.stuckProgressEpsilon;
    if (way) way.nearest = { goal: copyPoint(intent.goal), gap: progressed ? current : nearest };
    if (progressed) { u.navigationStuck = undefined; continue; }
    // A chased enemy keeps moving, so "the same goal" is within a few metres of the old one (#140: a soldier chasing a moving target never reached the reroute count and stood still).
    const sameGoal = !!state && distance(state.goal, intent.goal) <= 3;
    const ticks = sameGoal ? state.ticks + 1 : 1;
    if (ticks >= steering.stuckTicksBeforeReroute) {
      // One who walks with others on a shared way and gets no further looks for a way of his own; in Kingdom, where a way may pass the corner of a building nearer than he can, one as wide as he is.
      if (onTheWay.has(u.id) && !isSiegeEngine(u.kind) && !hasUnitFlag(u.kind, 'cart')) { walkAs(w, u); ownWay(w, u, undefined, !!w.kingdom && !isWorkerKind(u.kind)); walkAs(w); } else clearRoute(u);
      u.navigationStuck = undefined;
    } else u.navigationStuck = { goal: copyPoint(intent.goal), ticks };
  }
  for (const regiment of w.regiments) if (regiment.target !== undefined) releaseDeadTarget(w, regiment, unitById.get(regiment.target));
  passKegs(w);
  for (let index = w.units.length - 1; index >= 0; index--) if (w.units[index].hp <= 0) w.units.splice(index, 1);
  for (const boss of w.units.filter(u => hasUnitFlag(u.kind, 'boss'))) clampBoss(w, boss);
  for (const p of w.players) {
    if (p.eliminated) continue;
    if (isKingdom(w)) stepHeroReturn(w, p, dt);
    else if (p.respawn > 0) {
      p.respawn -= dt;
      if (p.respawn <= 0) spawn(w, p.id, 'hero', { ...home(w, p.id).heroSpawn });
    }
  }
}
