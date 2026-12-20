import { allied, bodyFits, connectedOnGround, distance, enemies, projectWalkable, type Point, type Regiment, type Unit, type World } from '../core';
import { hitSide, inRoutingRegiment, isHome, isRouting, ledHero, rallyReading, regimentTroops } from '../combat';
import { canGarrison, gatePosition } from '../structures';
import { mapGate } from '../maps';
import { hasUnitFlag, isArmyUnit, isRangedTroopDefinition, isStructureUnit, isTroopDefinition, statsFor } from '../units';

/**
 * The Considerations of ADR 0014 (#185): each input a Regiment weighs, worked out for one Regiment from the World as a number
 * from 0 to 1. Every one is a pure function: it reads the World and writes nothing, uses `+ - * /`, comparisons, `min`, `max`
 * and `abs` (the geometry only through `distance`, `hitSide` and `isHome`, which the rules already use), and no random number.
 * Nothing here is evaluated per troop per tick: the decision loop (#186) calls `evaluateConsiderations` once per Regiment at
 * its decision cadence, and the Considerations share one `RegimentView` (its troops, centre and the enemy list), so the World
 * is scanned for it once per decision and each Consideration is one bounded pass over that view.
 *
 * Every normalising number is in Balance `utility.considerations`; the doctrine's `aggro` and `leash` and the `routing` radii are
 * read from `doctrine` and `routing`, where the rules hold them. Stance is a Balance table the scorer reads, not a Consideration,
 * and ammunition is dropped, since no kind has any (ADR 0014, "Considerations").
 */

export const CONSIDERATION_IDS = ['cohesion', 'strengthLeft', 'forceRatio', 'flankRearThreat', 'enemyProximity', 'distanceToBase', 'heroNear', 'underFireWithoutReply', 'replyReady', 'rangedShare', 'enemyClosing', 'wayBack', 'rallyReady', 'baseThreat', 'beatenEnemyNear', 'pursuitSpent', 'heroFar', 'towerOpen', 'strikeNear', 'orderDone'] as const;
export type ConsiderationId = typeof CONSIDERATION_IDS[number];

const clamp01 = (x: number) => x < 0 ? 0 : x > 1 ? 1 : x;

/** What the Considerations of one Regiment share, built once per decision. */
export interface RegimentView {
  /** `regimentTroops`: formed, alive, not garrisoned, not detached. */
  troops: readonly Unit[];
  /** The mean position of `troops`; undefined when there are none. */
  centre: Point | undefined;
  /** Enemy troops and heroes (never a Structure, gate, Keep or the boss), alive, not garrisoned. */
  enemies: readonly Unit[];
}

export function regimentView(w: World, r: Regiment): RegimentView {
  const troops = regimentTroops(w, r);
  const centre = troops.length ? { x: troops.reduce((sum, u) => sum + u.x, 0) / troops.length, z: troops.reduce((sum, u) => sum + u.z, 0) / troops.length } : undefined;
  const foes = w.units.filter(u => u.hp > 0 && u.garrison === undefined && !u.waiting && isArmyUnit(u.kind) && enemies(w, r.team, u.team));
  return { troops, centre, enemies: foes };
}

/** Hit points times damage: what a unit is worth in a fight (ADR 0014). */
const power = (u: Unit) => u.hp * u.damage;

/** Cohesion: 0 at Cohesion 0, 1 at 100. */
export function cohesion(_w: World, r: Regiment): number { return clamp01(r.cohesion / 100); }

/**
 * Strength left: 0 with no troops, 1 as strong as it has been. `peak` is the most troops the Regiment has had since it formed;
 * the rules do not keep it yet (the decision loop, #186, adds that state), so the caller passes it. A peak below the present count is 1.
 */
export function strengthLeft(w: World, r: Regiment, peak: number, view = regimentView(w, r)): number {
  const now = view.troops.length;
  return now <= 0 ? 0 : peak <= now ? 1 : now / peak;
}

/**
 * Force ratio: own power over own plus enemy power of the troops and heroes within `forceRadius` of the Regiment's centre, own side
 * including allied Regiments. 0 outnumbered to nothing, 0.5 even, 1 with no enemy near; 0 for a Regiment with no troops.
 */
export function forceRatio(w: World, r: Regiment, view = regimentView(w, r)): number {
  const centre = view.centre;
  if (!centre) return 0;
  const radius = w.balance.utility.considerations.forceRadius;
  let own = 0, foe = 0;
  for (const u of w.units) {
    if (u.hp <= 0 || u.garrison !== undefined || u.waiting || !isArmyUnit(u.kind) || !allied(w, r.team, u.team)) continue;
    if (distance(u, centre) <= radius) own += power(u);
  }
  for (const e of view.enemies) if (distance(e, centre) <= radius) foe += power(e);
  return own + foe <= 0 ? 1 : own / (own + foe);
}

/**
 * Flank or rear threat: 0 none, 1 all the enemy power near is behind it. Enemy power within `forceRadius` of the centre in the
 * arcs of the Regiment's facing (`hitSide`): the rear counts in full, a flank `flankThreatWeight`, the front not at all, over all
 * the enemy power within `forceRadius`. 0 with none.
 */
export function flankRearThreat(w: World, r: Regiment, view = regimentView(w, r)): number {
  const centre = view.centre;
  if (!centre) return 0;
  const { forceRadius, flankThreatWeight } = w.balance.utility.considerations;
  let total = 0, behind = 0;
  for (const e of view.enemies) {
    if (distance(e, centre) > forceRadius) continue;
    const p = power(e), side = hitSide(w, centre, e, r.facing);
    total += p;
    behind += side === 'rear' ? p : side === 'flank' ? p * flankThreatWeight : 0;
  }
  return total <= 0 ? 0 : behind / total;
}

/** The enemy troop or hero nearest to any of the Regiment's troops, with that distance (ties go to the first in `w.units` order); undefined with none or with no troops. */
export function nearestEnemy(view: RegimentView, accept: (enemy: Unit) => boolean = () => true): { enemy: Unit; distance: number } | undefined {
  let best: Unit | undefined, nearest = Infinity;
  for (const e of view.enemies) if (accept(e)) for (const u of view.troops) { const d = distance(u, e); if (d < nearest) { nearest = d; best = e; } }
  return best ? { enemy: best, distance: nearest } : undefined;
}

/**
 * Enemy proximity: the nearest enemy troop or hero to any of the Regiment's troops. 1 within the doctrine's `aggro`, falling
 * linearly to 0 at `proximityFactor` times its `leash`; 0 with no enemy. `aggro` and `leash` are read from Balance `doctrine`
 * (the Regiment's own engagement setting), the one place they are read for this. With the `pursue` switch on a Routing enemy is not counted (see `pursue`).
 */
export function enemyProximity(w: World, r: Regiment, view = regimentView(w, r)): number {
  // With `pursue` on (#190) a beaten enemy is pursued, not engaged: it is not "near" for `march` and `engage`, so `engage` cannot carry the Regiment past `pursueLimit` after a Routing enemy.
  const found = nearestEnemy(view, w.balance.utility.switches.pursue ? e => !isBeaten(w, e) : undefined);
  if (!found) return 0;
  const nearest = found.distance;
  const { aggro, leash } = w.balance.doctrine[r.engagement];
  const far = w.balance.utility.considerations.proximityFactor * leash;
  if (nearest <= aggro) return 1;
  if (far <= aggro) return 0;
  return clamp01(1 - (nearest - aggro) / (far - aggro));
}

/**
 * How far past home a point is, in metres, 0 at home. Home is as ADR 0010 has it: `isHome` (the whole base, or `routing.homeRadius`
 * of the Keep when the Map has no base wall), or within `routing.musterRadius` of the Territory's muster point.
 */
export function homeGap(w: World, team: number, p: Point): number {
  if (isHome(w, team, p)) return 0;
  const territory = w.map.territories[team];
  let gap = Infinity;
  const walled = !!w.map.fortifications?.find(f => f.territory === team)?.baseWall.length && !!territory;
  if (walled) {
    const { x, z, half } = territory.base;
    const dx = Math.abs(p.x - x) - half, dz = Math.abs(p.z - z) - half;
    gap = Math.hypot(dx > 0 ? dx : 0, dz > 0 ? dz : 0);
  } else {
    const keep = w.units.find(u => u.team === team && u.kind === 'base' && u.hp > 0) ?? territory?.base;
    if (keep) gap = distance(p, keep) - w.balance.routing.homeRadius;
  }
  const muster = territory?.rally;
  if (muster) { const g = distance(p, muster) - w.balance.routing.musterRadius; if (g < gap) gap = g; }
  return gap > 0 ? gap : 0;
}

/** Distance to base: 1 at home, falling to 0 at `homeFalloff` metres beyond it, measured from the Regiment's centre; 0 with no troops. */
export function distanceToBase(w: World, r: Regiment, view = regimentView(w, r)): number {
  if (!view.centre) return 0;
  return clamp01(1 - homeGap(w, r.team, view.centre) / w.balance.utility.considerations.homeFalloff);
}

/**
 * Hero near: 1 when the Team's hero is joined to the Regiment or within `routing.heroRadius` of any of its troops, falling
 * linearly to 0 at `heroFalloff` metres; 0 with no hero alive (or no troops).
 */
export function heroNear(w: World, r: Regiment, view = regimentView(w, r)): number {
  if (ledHero(w, r)) return 1;
  const hero = w.units.find(u => u.team === r.team && u.hp > 0 && hasUnitFlag(u.kind, 'hero'));
  if (!hero || !view.troops.length) return 0;
  let nearest = Infinity;
  for (const u of view.troops) { const d = distance(u, hero); if (d < nearest) nearest = d; }
  const near = w.balance.routing.heroRadius, far = w.balance.utility.considerations.heroFalloff;
  if (nearest <= near) return 1;
  if (far <= near) return 0;
  return clamp01(1 - (nearest - near) / (far - near));
}

/** A unit's weapon reach as combat measures it: the melee reach for a ground melee fighter, else its range. */
function weaponReach(w: World, u: Unit): number {
  const melee = hasUnitFlag(u.kind, 'hero') || hasUnitFlag(u.kind, 'ram') || u.range < w.balance.tuning.combat.meleeReach;
  return melee ? w.balance.tuning.combat.meleeReach : u.range;
}
const canHit = (w: World, from: Unit, to: Unit) => distance(from, to) - statsFor(w, to.kind).radius <= weaponReach(w, from);

/**
 * Under fire without reply: the share of the Regiment's troops that an enemy shooter (ranged troop or artillery) can hit while
 * none of the Regiment's troops can hit that shooter back. 0 none, 1 every troop.
 */
export function underFireWithoutReply(w: World, r: Regiment, view = regimentView(w, r)): number {
  if (!view.troops.length) return 0;
  const shooters = view.enemies.filter(e => (isRangedTroopDefinition(e.kind) || hasUnitFlag(e.kind, 'artillery')) && e.range >= w.balance.tuning.combat.meleeReach && !view.troops.some(u => canHit(w, u, e)));
  if (!shooters.length) return 0;
  let hit = 0;
  for (const u of view.troops) if (shooters.some(e => canHit(w, e, u))) hit++;
  return hit / view.troops.length;
}

/** The ranged troops among a Regiment's troops (archers, musketeers: the `rangedTroop` flag; siege engines are not counted). */
const rangedOf = (view: RegimentView) => view.troops.filter(u => isRangedTroopDefinition(u.kind));

/** Ranged share (ADR 0014, `shoot` and `stepback`): 0 none of the Regiment's troops is ranged, 1 all are. */
export function rangedShare(_w: World, _r: Regiment, view: RegimentView): number {
  return view.troops.length ? rangedOf(view).length / view.troops.length : 0;
}

/** Reply ready (`shoot`): the share of the Regiment's ranged troops that have an enemy troop or hero in weapon range now. 0 when none has (or none is ranged), 1 when all do. */
export function replyReady(w: World, _r: Regiment, view: RegimentView): number {
  const ranged = rangedOf(view);
  if (!ranged.length) return 0;
  let ready = 0;
  for (const u of ranged) {
    const reach = weaponReach(w, u);
    if (view.enemies.some(e => { const room = reach + statsFor(w, e.kind).radius; return Math.abs(u.x - e.x) <= room && Math.abs(u.z - e.z) <= room && canHit(w, u, e); })) ready++;
  }
  return ready / ranged.length;
}

/** Whether an enemy can come at ranged troops in melee: a melee troop, hero or engine that is not holding or retreating. Enemy archers and artillery do not close. */
const closesInMelee = (e: Unit) => !isRangedTroopDefinition(e.kind) && !hasUnitFlag(e.kind, 'artillery') && e.order !== 'hold' && e.order !== 'retreat';

/**
 * Enemy closing (`stepback`): how near a melee enemy is to the Regiment's ranged troops, in the band between contact and `closingRadius`. 0 with none within
 * `closingRadius` metres (the gap between bodies); rising linearly to 1 just short of melee contact; 0 again in contact, where it is too late to step back. 0 with no ranged troop.
 */
export function enemyClosing(w: World, _r: Regiment, view: RegimentView): number {
  const ranged = rangedOf(view);
  if (!ranged.length) return 0;
  const far = w.balance.utility.considerations.closingRadius, contact = w.balance.tuning.combat.meleeReach + 0.5;
  let nearest = Infinity;
  for (const e of view.enemies) if (closesInMelee(e)) for (const u of ranged) { const gap = distance(u, e) - statsFor(w, e.kind).radius; if (gap < nearest) nearest = gap; }
  if (nearest <= contact || nearest >= far) return 0;
  return clamp01((far - nearest) / (far - contact));
}

/**
 * The place `stepBackDistance` metres behind the Regiment's centre: directly away from the nearest enemy that can close with it (else against its facing).
 * Undefined with no troops. It is the destination of `stepback` and the one point `wayBack` tests.
 */
export function stepBackPoint(w: World, r: Regiment, view: RegimentView): Point | undefined {
  const centre = view.centre;
  if (!centre) return undefined;
  const found = nearestEnemy(view, closesInMelee);
  let dx = -Math.sin(r.facing), dz = -Math.cos(r.facing);
  if (found) { const gap = distance(centre, found.enemy); if (gap > 1e-6) { dx = (centre.x - found.enemy.x) / gap; dz = (centre.z - found.enemy.z) / gap; } }
  const back = w.balance.utility.stepBackDistance;
  return { x: centre.x + dx * back, z: centre.z + dz * back };
}

/**
 * The place `utility.fallBackDistance` metres from the Regiment's centre toward home (the Territory's muster point, where a Retreat order goes), or the muster point itself when it
 * is nearer; walkable ground. Undefined with no troops or when the centre is on it. It is the destination of `fallback`.
 */
export function fallBackPoint(w: World, r: Regiment, view: RegimentView): Point | undefined {
  const centre = view.centre, home = w.map.territories[r.team]?.rally;
  if (!centre || !home) return undefined;
  const gap = distance(centre, home);
  if (gap < 1e-6) return undefined;
  const step = Math.min(w.balance.utility.fallBackDistance, gap) / gap;
  return projectWalkable({ x: centre.x + (home.x - centre.x) * step, z: centre.z + (home.z - centre.z) * step }, w.map, w.structures, w.units, view.troops[0]);
}

/**
 * Way back (`stepback`): 0 shut, 1 clear. One test, no search: a body of the Regiment's widest troop fits at the step-back point (the query `slotGround` uses, `bodyFits`)
 * and that point is on the same ground as the Regiment (`connectedOnGround`, so a wall or river between is shut). 0 with no troops.
 */
export function wayBack(w: World, r: Regiment, view: RegimentView): number {
  const centre = view.centre, point = stepBackPoint(w, r, view);
  if (!centre || !point) return 0;
  const radius = Math.max(...view.troops.map(u => statsFor(w, u.kind).radius));
  return bodyFits(point, radius, w.map, w.structures, w.units) && connectedOnGround(centre, point, w.map, w.structures, w.units) ? 1 : 0;
}

/**
 * Rally ready (`rally`, #188): 1 when a rally rule of ADR 0010 holds now, else a ramp below 1 toward the nearest of them; 0 for a Regiment that is neither Routing nor broken
 * (Cohesion at or below `utility.routBelow`), so it costs nothing for the rest. For a Routing Regiment it is `rallyReading`, the rules of `routing.ts` as they stand: enough of the
 * troops home (`routing.homeShare`), the rout older than `routing.maxSeconds`, or the quiet time (`rallySeconds`, `heroRallySeconds` with the hero near) with no enemy within `quietRadius`.
 * A broken Regiment that has not run is ready at home (the share rule, or its centre home) or with the hero near (Hero near at 1): it does not rout (ADR 0014, "Routing becomes a Behaviour").
 */
export function rallyReady(w: World, r: Regiment, view = regimentView(w, r)): number {
  const routing = isRouting(r);
  if (!routing && r.cohesion > w.balance.utility.routBelow) return 0;
  const reading = rallyReading(w, r);
  if (reading.ready) return 1;
  if (!routing && (distanceToBase(w, r, view) === 1 || heroNear(w, r, view) === 1)) return 1;
  return reading.ramp < 0.99 ? reading.ramp : 0.99;
}

/** The Keep of the Regiment's Team, or its Territory's base centre when it has fallen: the point `defendRadius` is measured from. */
function keepPoint(w: World, team: number): Point | undefined { return w.units.find(u => u.team === team && u.kind === 'base' && u.hp > 0) ?? w.map.territories[team]?.base; }

/** Enemy troops and heroes inside the walls of the Regiment's base (`isHome`, or within `defendRadius` of its Keep). */
const insideWalls = (w: World, team: number, keep: Point | undefined, e: Unit) => isHome(w, team, e) || !!keep && distance(e, keep) <= w.balance.utility.considerations.defendRadius;

/** The Gate's place for a Team (undefined on a Map with none for it). */
function gateOf(w: World, team: number): Point | undefined { return w.map.gates.some(g => g.territory === team) ? gatePosition(team, w.map) : undefined; }

/** The enemy troops and heroes that threaten the Regiment's base: `inside` the walls, and `atGate` (within `gateRadius` of the Gate, not inside). */
export function baseIntruders(w: World, r: Regiment, view: RegimentView): { inside: Unit[]; atGate: Unit[] } {
  const keep = keepPoint(w, r.team), gate = gateOf(w, r.team), radius = w.balance.utility.considerations.gateRadius;
  const inside: Unit[] = [], atGate: Unit[] = [];
  for (const e of view.enemies) {
    if (insideWalls(w, r.team, keep, e)) inside.push(e);
    else if (gate && distance(e, gate) <= radius) atGate.push(e);
  }
  return { inside, atGate };
}

/**
 * Base threat (`defend`, #189): the enemy power inside the walls of the Regiment's base or at its Gate, over the Regiment's own power (hit points times damage), 0 to 1.
 * 0 with no such enemy (or no troops), 0.5 when it is half the Regiment's power, 1 when it is as large as the Regiment's or larger. It does not ask where the Regiment is: that is Distance to base.
 */
export function baseThreat(w: World, r: Regiment, view = regimentView(w, r)): number {
  if (!view.troops.length) return 0;
  const { inside, atGate } = baseIntruders(w, r, view);
  let foe = 0;
  for (const e of inside) foe += power(e);
  for (const e of atGate) foe += power(e);
  if (foe <= 0) return 0;
  let own = 0;
  for (const u of view.troops) own += power(u);
  return own <= 0 ? 1 : clamp01(foe / own);
}

/**
 * What `defend` does now: an enemy inside the walls is engaged (the one nearest the Regiment's troops); with none inside and an enemy at the Gate the Regiment holds the Gate, at the place
 * `utility.gateHoldDepth` metres inside it (on its base side), facing out along the lane. Undefined with neither, or with no Gate.
 */
export type DefendAim = { kind: 'intruder'; enemy: Unit } | { kind: 'gate'; point: Point; facing: number };
export function defendAim(w: World, r: Regiment, view: RegimentView): DefendAim | undefined {
  const { inside, atGate } = baseIntruders(w, r, view);
  if (inside.length) {
    const found = nearestEnemy({ ...view, enemies: inside });
    if (found) return { kind: 'intruder', enemy: found.enemy };
  }
  const gate = gateOf(w, r.team);
  if (!atGate.length || !gate) return undefined;
  const inward = mapGate(w.map, r.team).facingDegrees * Math.PI / 180, depth = w.balance.utility.gateHoldDepth;
  const point = projectWalkable({ x: gate.x + Math.sin(inward) * depth, z: gate.z + Math.cos(inward) * depth }, w.map, w.structures, w.units, view.troops[0]);
  return { kind: 'gate', point, facing: inward + Math.PI };
}

/** An enemy that is beaten: a troop of a Routing Regiment, or a hero Joined to one. */
export function isBeaten(w: World, e: Unit): boolean {
  return isTroopDefinition(e.kind) ? inRoutingRegiment(w, e) : w.regiments.some(r => r.team === e.team && r.hero === e.id && isRouting(r));
}

/**
 * Beaten enemy near (`pursue`, #190): of the enemy power (troops and heroes, as Force ratio counts it) within `pursueRadius` of the Regiment's centre, the share that is Routing.
 * 0 with no enemy near (or no troops), 0.5 when half the power is beaten, 1 when all of it is.
 */
export function beatenEnemyNear(w: World, r: Regiment, view = regimentView(w, r)): number {
  const centre = view.centre;
  if (!centre) return 0;
  const radius = w.balance.utility.considerations.pursueRadius;
  let total = 0, beaten = 0;
  for (const e of view.enemies) {
    if (distance(e, centre) > radius) continue;
    const p = power(e);
    total += p;
    if (isBeaten(w, e)) beaten += p;
  }
  return total <= 0 ? 0 : beaten / total;
}

/**
 * Pursuit spent (`pursue`, #190): 0 when no pursuit has begun, 1 when the Regiment's centre is `utility.pursueLimit` from where the pursuit began, or the pursuit has been called off
 * (`Regiment.pursuit.spent`, kept until no beaten enemy is near), and the share of the limit between.
 */
export function pursuitSpent(w: World, r: Regiment, view = regimentView(w, r)): number {
  const p = r.pursuit;
  if (!p) return 0;
  if (p.spent) return 1;
  return view.centre ? clamp01(distance(view.centre, p.from) / w.balance.utility.pursueLimit) : 1;
}

/**
 * Where `pursue` sends the Regiment: the nearest beaten enemy troop (to any of the Regiment's troops), with the point a Regiment's centre is sent to short of it by `engageStandoff`,
 * held within `pursueLimit` of where the pursuit began (`from`, else the Regiment's centre now) so that the Regiment cannot go further than the limit. Undefined with none.
 */
export function pursuitAim(w: World, r: Regiment, view: RegimentView): { enemy: Unit; goal: Point } | undefined {
  const found = nearestEnemy(view, e => isTroopDefinition(e.kind) && isBeaten(w, e)), centre = view.centre;
  if (!found || !centre) return undefined;
  const u = w.balance.utility, enemy = found.enemy, from = r.pursuit?.from ?? centre;
  const gap = distance(r.anchor, enemy), back = gap > 0 ? Math.min(u.engageStandoff, gap) / gap : 0;
  let goal = { x: enemy.x + (r.anchor.x - enemy.x) * back, z: enemy.z + (r.anchor.z - enemy.z) * back };
  const reach = distance(from, goal);
  if (reach > u.pursueLimit) goal = { x: from.x + (goal.x - from.x) / reach * u.pursueLimit, z: from.z + (goal.z - from.z) / reach * u.pursueLimit };
  return { enemy, goal: projectWalkable(goal, w.map, w.structures, w.units, enemy) };
}

/**
 * Hero far (`regroup`, #190): how far the Team's hero is from the Regiment, 0 when it is Joined to it or within `routing.heroRadius` of any of its troops, rising linearly to 1 at
 * `heroFalloff` metres. 0 with no hero alive (a Regiment has nobody to regroup with) or no troops; Hero near is the other way about but reads 0 for no hero.
 */
export function heroFar(w: World, r: Regiment, view = regimentView(w, r)): number {
  if (ledHero(w, r)) return 0;
  const hero = w.units.find(u => u.team === r.team && u.hp > 0 && u.garrison === undefined && hasUnitFlag(u.kind, 'hero'));
  if (!hero || !view.troops.length) return 0;
  let nearest = Infinity;
  for (const u of view.troops) { const d = distance(u, hero); if (d < nearest) nearest = d; }
  const near = w.balance.routing.heroRadius, far = w.balance.utility.considerations.heroFalloff;
  if (nearest <= near) return 0;
  if (far <= near) return 1;
  return clamp01((nearest - near) / (far - near));
}

/**
 * Strike near (`regroup`, #190): the share of the Regiment's troops that have something to strike: a living enemy they have taken as their target, or an enemy Structure (a gate or a Keep: not
 * counted by Enemy proximity) within the doctrine's `aggro` of them. 0 when none has, 1 when all do. A Regiment before a locked Gate or at a Keep is not idle, whatever its hero is doing.
 */
export function strikeNear(w: World, r: Regiment, view = regimentView(w, r)): number {
  if (!view.troops.length) return 0;
  const aggro = w.balance.doctrine[r.engagement].aggro;
  const structures = w.units.filter(e => e.hp > 0 && isStructureUnit(e.kind) && enemies(w, r.team, e.team));
  let busy = 0;
  for (const u of view.troops) {
    const target = u.target ?? u.autoTarget;
    if (target !== undefined && w.units.some(e => e.id === target && e.hp > 0 && enemies(w, r.team, e.team)) || structures.some(e => distance(u, e) - statsFor(w, e.kind).radius <= aggro)) busy++;
  }
  return busy / view.troops.length;
}

/**
 * Order done (`regroup`, #190): 1 when the Regiment's standing order has been carried out, else 0. The formation has arrived at the standing goal (`formations.movingDestinationThreshold`, the arrival
 * test `stepback` and `fallback` use) and the order has no attack target. 0 for a Regiment that has no standing order yet or no troops.
 */
export function orderDone(w: World, r: Regiment, view = regimentView(w, r)): number {
  const order = r.order;
  if (!order || !view.troops.length || order.target !== undefined) return 0;
  return distance(r.anchor, order.goal) <= w.balance.tuning.formations.movingDestinationThreshold ? 1 : 0;
}

/** The Team's hero when it is alive and on the ground (`regroup` goes to it). */
export function teamHero(w: World, r: Regiment): Unit | undefined {
  return w.units.find(u => u.team === r.team && u.hp > 0 && u.garrison === undefined && hasUnitFlag(u.kind, 'hero'));
}

/** The place `regroup` sends the Regiment: half `routing.heroRadius` short of the hero, on the line from it to the Regiment's centre, so that the troops end within the hero's radius. Undefined with no hero or troops. */
export function regroupPoint(w: World, r: Regiment, view: RegimentView): Point | undefined {
  const hero = teamHero(w, r), centre = view.centre;
  if (!hero || !centre) return undefined;
  const gap = distance(centre, hero), stop = w.balance.routing.heroRadius / 2, back = gap > stop ? stop / gap : 0;
  return projectWalkable({ x: hero.x + (centre.x - hero.x) * back, z: hero.z + (centre.z - hero.z) * back }, w.map, w.structures, w.units, view.troops[0]);
}

/**
 * The troops `garrison` would put up now, nearest the Gate first: troops of the Regiment of a kind flagged `aiGarrison` that may garrison and stand within `tuning.gates.garrisonDistance` of
 * the Team's Gate, as many as the open places of its tower (`gates.capacity` less those taken). Empty with no Gate, no gate (the unit) left alive, no tower built or none open.
 */
export function garrisonTroops(w: World, r: Regiment, view: RegimentView): { site: number; troops: Unit[] } | undefined {
  const g = w.gates.find(g => g.site === r.team), gate = g && w.units.find(u => u.id === g.id && u.hp > 0);
  if (!g || !gate || !g.tower || g.owner !== r.team) return undefined;
  const places = w.balance.gates.capacity - g.garrison.length, reach = w.balance.tuning.gates.garrisonDistance;
  if (places <= 0) return undefined;
  const troops = view.troops.filter(u => hasUnitFlag(u.kind, 'aiGarrison') && canGarrison(u) && distance(u, gate) <= reach)
    .sort((a, b) => distance(a, gate) - distance(b, gate) || a.id - b.id).slice(0, places);
  return troops.length ? { site: g.site, troops } : undefined;
}

/**
 * Tower open (`garrison`, #190): 0 when there is no tower, it is full, or none of the Regiment's troops of a kind flagged `aiGarrison` is within `garrisonDistance` of it; otherwise the
 * share of the tower's places (`gates.capacity`) that those troops would fill, so 1 when they would fill it.
 */
export function towerOpen(w: World, r: Regiment, view = regimentView(w, r)): number {
  const plan = garrisonTroops(w, r, view);
  return plan ? clamp01(plan.troops.length / w.balance.gates.capacity) : 0;
}

/**
 * Every Consideration of this file for one Regiment, by name, for `Situation.considerations`. `peak` is as in `strengthLeft`. The decision loop
 * passes the `view` it already built and `only`, the names its Behaviours use, so a decision computes each one it needs once and no more; with
 * neither it returns all of them.
 */
export function evaluateConsiderations(w: World, r: Regiment, peak: number, view = regimentView(w, r), only?: ReadonlySet<string>): Record<ConsiderationId, number> {
  const out: Record<string, number> = {};
  const table: Record<ConsiderationId, () => number> = {
    cohesion: () => cohesion(w, r),
    strengthLeft: () => strengthLeft(w, r, peak, view),
    forceRatio: () => forceRatio(w, r, view),
    flankRearThreat: () => flankRearThreat(w, r, view),
    enemyProximity: () => enemyProximity(w, r, view),
    distanceToBase: () => distanceToBase(w, r, view),
    heroNear: () => heroNear(w, r, view),
    underFireWithoutReply: () => underFireWithoutReply(w, r, view),
    replyReady: () => replyReady(w, r, view),
    rangedShare: () => rangedShare(w, r, view),
    enemyClosing: () => enemyClosing(w, r, view),
    wayBack: () => wayBack(w, r, view),
    rallyReady: () => rallyReady(w, r, view),
    baseThreat: () => baseThreat(w, r, view),
    beatenEnemyNear: () => beatenEnemyNear(w, r, view),
    pursuitSpent: () => pursuitSpent(w, r, view),
    heroFar: () => heroFar(w, r, view),
    towerOpen: () => towerOpen(w, r, view),
    strikeNear: () => strikeNear(w, r, view),
    orderDone: () => orderDone(w, r, view),
  };
  for (const id of CONSIDERATION_IDS) if (!only || only.has(id)) out[id] = table[id]();
  return out as Record<ConsiderationId, number>;
}
