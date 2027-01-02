import { hasUnitFlag, isTroopDefinition, isWorkerKind } from '../units';
import { chaseLost, escortGoal, escortSpot, inView, isEscorting, quarryOf } from '../kingdom';
import { copyPoint, distance, home, projectWalkable, type Point, type Regiment, type Unit, type World } from '../core';
import { clumpRadius, freeSpot, looseSpots, spotGround, standHere } from './walking';

/** Where Regiment `index` of `count` walks while it escorts the hero, from the hero: `radii` are the reaches of the escorts' clumps. */
export function escortOffset(layout: 'ring' | 'vanguard' | 'rearguard', index: number, count: number, facing: number, radii?: readonly number[]): Point {
  const reach = (i: number) => radii?.[i] ?? 4;
  if (layout === 'ring') {
    const angle = facing + index / Math.max(1, count) * Math.PI * 2, away = Math.max(9, reach(index) + 3);
    return { x: Math.sin(angle) * away, z: Math.cos(angle) * away };
  }
  // Three abreast; each row is centred, also one with a single Regiment or a partly filled one, and lies wholly on its side of the hero.
  const rowStart = Math.floor(index / 3) * 3, gap = 2, rowOf = (start: number) => Array.from({ length: Math.min(3, Math.max(1, count) - start) }, (_, i) => reach(start + i));
  const row = rowOf(rowStart), width = row.reduce((sum, r) => sum + 2 * r, 0) + (row.length - 1) * gap;
  const side = -width / 2 + row.slice(0, index - rowStart).reduce((sum, r) => sum + 2 * r + gap, 0) + reach(index);
  let edge = 8;
  for (let start = 0; start < rowStart; start += 3) edge += 2 * Math.max(...rowOf(start)) + gap;
  const front = (layout === 'vanguard' ? 1 : -1) * (edge + reach(index));
  return { x: side * Math.cos(facing) + front * Math.sin(facing), z: -side * Math.sin(facing) + front * Math.cos(facing) };
}

/** The Regiment's soldiers on the field, by id: alive, not in a tower and not detached. */
export function regimentTroops(w: World, r: Regiment) {
  const troops: Unit[] = [];
  for (const u of w.units) if (u.hp > 0 && u.team === r.team && u.regiment === r.index && isTroopDefinition(u.kind) && u.garrison === undefined && !u.tactical) troops.push(u);
  return troops;
}

export function centroid(troops: readonly Point[]): Point {
  return { x: troops.reduce((sum, u) => sum + u.x, 0) / troops.length, z: troops.reduce((sum, u) => sum + u.z, 0) / troops.length };
}

/** A kind an Attack names as a unit (#227): a troop or a hero. A Keep, Gate, other Structure or the boss is attacked as it always was. */
export const isUnitTarget = (kind: string) => isTroopDefinition(kind) || hasUnitFlag(kind, 'hero') || isWorkerKind(kind);

/** Every soldier is given a spot round the Regiment's goal from where he stands now (walking.ts). */
export function dealSpots(w: World, r: Regiment, troops: readonly Unit[]) {
  for (const [id, spot] of looseSpots(w, troops)) troops.find(u => u.id === id)!.spot = spot;
}
/** This share of the Regiment within this many metres of their own spots: it has arrived. A few stragglers do not hold it up. */
const ARRIVAL_SHARE = 0.75, ARRIVAL_DISTANCE = 2;
export function regimentArrived(troops: readonly Unit[]) {
  let there = 0;
  for (const u of troops) if (distance(u, u.goal) <= ARRIVAL_DISTANCE) there++;
  return troops.length > 0 && there >= troops.length * ARRIVAL_SHARE;
}

/**
 * The named troop or hero of an Attack has died (#227): the Regiment fights on where it is, it does not march to where the target fell.
 * Asked where a death can be seen: at the end of combat, and before the goals are set for a death from between the two.
 */
export function releaseDeadTarget(w: World, r: Regiment, target: Unit | undefined) {
  // Kingdom: only a death the side saw ends the chase.
  if (r.movement !== 'attack' || !target || target.hp > 0 || !isUnitTarget(target.kind) || !inView(w, r.team, target)) return;
  r.target = undefined;
  r.goal = projectWalkable(r.anchor, w.map, w.structures, w.units);
  for (const u of regimentTroops(w, r)) standHere(u, r);
}

const escortHeadings = new WeakMap<Unit, { position: Point; goal: Point; order: Unit['order']; target?: number; facing: number }>();
function escortFacing(hero: Unit) {
  const marching = hero.order === 'move' || hero.order === 'advance' || hero.order === 'retreat';
  const old = escortHeadings.get(hero);
  const goalChanged = !old || Math.hypot(hero.goal.x - old.goal.x, hero.goal.z - old.goal.z) > 0.1 || hero.order !== old.order || hero.target !== old.target;
  let facing = old?.facing ?? hero.facing;
  if ((marching || hero.order === 'attack' && hero.target !== undefined) && goalChanged && Math.hypot(hero.goal.x - hero.x, hero.goal.z - hero.z) > 0.75) facing = Math.atan2(hero.goal.x - hero.x, hero.goal.z - hero.z);
  else if (marching && old && hero.target === undefined && hero.autoTarget === undefined && Math.hypot(hero.x - old.position.x, hero.z - old.position.z) > 0.04) facing = Math.atan2(hero.x - old.position.x, hero.z - old.position.z);
  // Weapon swings and nearby auto-target changes must not spin every escort slot.
  escortHeadings.set(hero, { position: { x: hero.x, z: hero.z }, goal: copyPoint(hero.goal), order: hero.order, target: hero.target, facing });
  return facing;
}

/**
 * Sets the order, target and goal of every soldier from those of the Regiment; called every step. A soldier's goal is his own spot round the Regiment's goal. The spots are dealt when the order is
 * given; a soldier without one (a recruit, a man who rejoins) takes a free one. Under a Hold everybody stands where he is. `anchor` is only the middle of the soldiers, nobody walks to it.
 */
export function updateRegimentGoals(w: World, r: Regiment) {
  const troops = regimentTroops(w, r);
  if (troops.length) r.anchor = centroid(troops);
  const hero = w.units.find(u => u.team === r.team && hasUnitFlag(u.kind, 'hero') && u.hp > 0);
  const escorting = isEscorting(w, r);
  if (escorting) {
    const goal = escortGoal(w, r, troops);
    if (goal) { r.goal = goal; r.facing = Math.atan2(goal.x - r.anchor.x, goal.z - r.anchor.z); }
  } else if (r.movement === 'follow' && hero && !w.kingdom) {
    const escorts = w.regiments.filter(group => group.team === r.team && group.movement === 'follow' && !isEscorting(w, group)).map(group => ({ group, men: regimentTroops(w, group) })).filter(({ men }) => men.length);
    const facing = escortFacing(hero);
    const offset = escortOffset(w.players[r.team].escortLayout, Math.max(0, escorts.findIndex(({ group }) => group === r)), escorts.length, facing, escorts.map(({ men }) => clumpRadius(w, men)));
    r.goal = projectWalkable({ x: hero.x + offset.x, z: hero.z + offset.z }, w.map, w.structures, w.units, hero);
    r.facing = facing;
  } else if (r.movement === 'retreat') r.goal = { ...home(w, r.team).rally };
  // Only an Attack with a named enemy has one to give up: the search through all Units is left out otherwise.
  if (r.movement === 'attack' && r.target !== undefined) releaseDeadTarget(w, r, w.units.find(u => u.id === r.target));
  // Kingdom: a named enemy out of sight is gone after where he was last seen, never where he is (kingdom/quarry.ts).
  const lost = !!w.kingdom && !escorting && r.target !== undefined && quarryOf(w, r.team, r.target) === 'lost';
  const target = lost || escorting || r.target === undefined ? undefined : w.units.find(u => u.id === r.target && u.hp > 0 && u.team !== r.team);
  if (w.kingdom && target && isUnitTarget(target.kind) && r.order?.target === target.id) r.order.lastSeen = { x: target.x, z: target.z };
  // #227: a named troop or hero is chased no further than `attackChaseLimit` from the place of the order; beyond it the Regiment gives it up and goes to that place.
  const place = target && r.order?.movement === 'attack' && r.order.target === target.id && isUnitTarget(target.kind) ? r.order.goal : undefined;
  // Kingdom: a player's Regiment does not give it up (ADR 0016).
  const given = !!place && !(w.kingdom && w.players[r.team]?.controller === 'human') && distance(target!, place) > w.balance.utility.attackChaseLimit;
  if (r.movement === 'attack' && target) r.goal = given ? copyPoint(place!) : projectWalkable(target, w.map, w.structures, w.units, target);
  if (lost) chaseLost(w, r, troops);
  else if (!escorting && (!target || given)) r.target = undefined;
  const reach = escorting ? clumpRadius(w, troops) : 0;
  const settled = troops.filter(u => u.spot);
  for (const u of troops) {
    if (!u.spot) { u.spot = freeSpot(w, u, r.goal, settled); settled.push(u); u.goal = spotGround(w, u, r.goal); }
    else if (r.movement !== 'hold') u.goal = escorting ? escortSpot(w, r, u, reach) : spotGround(w, u, r.goal);
    u.order = r.movement;
    // Summoned (ADR 0017): each man walks without fighting until he is near the place, and from then on fights what is there.
    if (r.order?.summon && (r.movement === 'move' || r.movement === 'advance')) {
      if (distance(u, r.order.goal) <= w.balance.kingdom.summonReach) u.answered = true;
      u.order = u.answered ? 'advance' : 'move';
    }
    // What is escorted is nobody's target.
    u.target = escorting ? undefined : r.target;
  }
  return troops;
}
