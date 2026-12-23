import type { Balance } from '../balance';
import { isTroopDefinition, isRangedTroopDefinition, isSiegeEngine, hasUnitFlag, statsFor } from '../units';
import { clearRoute, copyPoint, distance, projectWalkable, slotGround, type Point, type Regiment, type Unit, type World } from '../core';
import type { Formation } from './formation-definitions';

interface EscortFootprint { width: number; depth: number; center: number }

export function escortOffset(layout: 'ring' | 'vanguard' | 'rearguard', index: number, count: number, facing: number, footprints?: readonly EscortFootprint[]): Point {
  const angle = facing + (layout === 'ring' ? index / Math.max(1, count) * Math.PI * 2 : 0);
  if (layout === 'ring') return { x: Math.sin(angle) * 9, z: Math.cos(angle) * 9 };
  // Center each row, including a single regiment or a partially filled row.
  // Vanguard anchors include rank depth so its last rank stays ahead of the hero.
  const sizes = Array.from({ length: Math.max(1, count) }, (_, i) => footprints?.[i] ?? { width: 8, depth: 0, center: 0 });
  const rowStart = Math.floor(index / 3) * 3, row = sizes.slice(rowStart, rowStart + 3), gap = 2;
  const width = row.reduce((sum, size) => sum + size.width, 0) + Math.max(0, row.length - 1) * gap;
  const before = row.slice(0, index - rowStart).reduce((sum, size) => sum + size.width + gap, 0);
  const size = sizes[index] ?? { width: 8, depth: 0, center: 0 };
  const side = -width / 2 + before + size.width / 2 - size.center;
  let edge = 8;
  for (let start = 0; start < rowStart; start += 3) edge += Math.max(...sizes.slice(start, start + 3).map(size => size.depth)) + gap;
  const front = layout === 'vanguard' ? edge + size.depth : -edge;
  return { x: side * Math.cos(angle) + front * Math.sin(angle), z: -side * Math.sin(angle) + front * Math.cos(angle) };
}

/**
 * Files (soldiers abreast) a formation stands in: its own default, or the ordered width in metres clamped to what the
 * formation allows (Balance minFiles/maxFiles). A formation with no files setting (the wedge, whose shape is fixed) keeps its shape.
 */
export function formationFiles(formation: Formation, count: number, balance: Balance, width?: number) {
  const definition = balance.formations[formation];
  if (definition.maxFiles <= 0) return Math.max(1, count);
  let files = definition.defaultFiles;
  if (width !== undefined && Number.isFinite(width)) files = Math.floor(width / definition.spacing + 1e-9) + 1;
  return Math.max(1, Math.min(count, Math.max(definition.minFiles, Math.min(definition.maxFiles, files))));
}

export function formationSlot(formation: Formation, i: number, n: number, facing: number, balance: Balance, width?: number): Point {
  const spacing = balance.formations[formation].spacing;
  let side: number, back: number;
  if (formation === 'wedge') {
    let row = 0, index = i;
    while (index > row) { index -= row + 1; row++; }
    side = (index - row / 2) * spacing; back = -row * spacing;
  } else {
    const files = formationFiles(formation, n, balance, width);
    side = (i % files - (files - 1) / 2) * spacing;
    back = -Math.floor(i / files) * spacing;
  }
  return { x: side * Math.cos(facing) + back * Math.sin(facing), z: -side * Math.sin(facing) + back * Math.cos(facing) };
}

/**
 * Gives every soldier a fixed place in the formation (#132). A soldier keeps its `slotIndex` for as long as it lives; when
 * soldiers die, the holes are filled from the rear (the rearmost soldier takes the frontmost hole), so one death moves one
 * soldier, not everyone behind it. A recruit takes a hole first, then the next place at the rear. Melee and ranged soldiers
 * are counted separately, as the ranks are.
 */
/** A soldier's place group in a formation: melee ranks first, then ranged ranks, then the siege engines at the rear (#151). */
export const formationRole = (kind: string) => isSiegeEngine(kind) ? 2 : isRangedTroopDefinition(kind) ? 1 : 0;
export function assignSlotIndices(troops: readonly Unit[]) {
  for (const role of [0, 1, 2]) {
    const group = troops.filter(unit => formationRole(unit.kind) === role), count = group.length, taken = new Set<number>(), movers: Unit[] = [];
    for (const unit of [...group].sort((a, b) => (a.slotIndex ?? Infinity) - (b.slotIndex ?? Infinity) || a.id - b.id)) {
      if (unit.slotIndex !== undefined && unit.slotIndex < count && !taken.has(unit.slotIndex)) taken.add(unit.slotIndex); else movers.push(unit);
    }
    if (!movers.length) continue;
    const free: number[] = [];
    for (let index = 0; index < count; index++) if (!taken.has(index)) free.push(index);
    movers.sort((a, b) => (b.slotIndex ?? Infinity) - (a.slotIndex ?? Infinity) || a.id - b.id);
    movers.forEach((unit, order) => { unit.slotIndex = free[order]; });
  }
}
const bySlot = (a: Unit, b: Unit) => formationRole(a.kind) - formationRole(b.kind) || (a.slotIndex ?? Infinity) - (b.slotIndex ?? Infinity) || a.id - b.id;

export function regimentTroops(w: World, r: Regiment) {
  const troops: Unit[] = [];
  for (const u of w.units) if (u.hp > 0 && u.team === r.team && u.regiment === r.index && isTroopDefinition(u.kind) && u.garrison === undefined && !u.tactical) troops.push(u);
  return sortTroops(troops);
}
/** `troops` in formation order (`bySlot`) as a new array, or `troops` itself when it has fewer than two. */
export function sortTroops(troops: Unit[]): Unit[] {
  if (troops.length < 2) return troops;
  // Sorted by `bySlot`, with each kind's formation role looked up once instead of on every comparison (#220: this sort was most of the cost of a Regiment's decision). The order is a total one
  // (the id ends it), so the result is exactly the one `troops.sort(bySlot)` gives.
  const roles = new Map<string, number>();
  const keyed = troops.map(unit => { let role = roles.get(unit.kind); if (role === undefined) roles.set(unit.kind, role = formationRole(unit.kind)); return { unit, role }; });
  keyed.sort((a, b) => a.role - b.role || (a.unit.slotIndex ?? Infinity) - (b.unit.slotIndex ?? Infinity) || a.unit.id - b.unit.id);
  return keyed.map(entry => entry.unit);
}

/**
 * The hero joined to this Regiment (#143), alive and on the ground. A Regiment holds a hero only while the hero is joined;
 * the hero's own `regiment` then names it and it is not detached (`tactical` false).
 */
export function ledHero(w: World, r: Regiment): Unit | undefined {
  if (r.hero === undefined) return undefined;
  const hero = w.units.find(u => u.id === r.hero);
  return hero && hero.hp > 0 && hero.team === r.team && hero.garrison === undefined ? hero : undefined;
}
/** The Regiment a hero is joined to (#143), if any. */
export function heroRegiment(w: World, hero: Unit): Regiment | undefined {
  return w.regiments.find(r => r.team === hero.team && r.hero === hero.id);
}
/** Everyone who stands in the Regiment's formation: its soldiers in slot order, then the joined hero if there is one. */
export function formationMembers(w: World, r: Regiment): Unit[] {
  const troops = regimentTroops(w, r), hero = ledHero(w, r);
  return hero ? [...troops, hero] : troops;
}
/** The hero takes a place in the Regiment's formation (#143), leaving any other it was in. Its order is set by the Regiment. */
export function joinRegiment(w: World, hero: Unit, r: Regiment) {
  const current = heroRegiment(w, hero);
  if (current === r) return;
  if (current) current.hero = undefined;
  r.hero = hero.id;
  hero.regiment = r.index; hero.tactical = false;
  hero.autoTarget = undefined; hero.autoTargetAnchor = undefined; hero.reacquireAfter = undefined; hero.navigationStuck = undefined; hero.marchProgress = undefined; clearRoute(hero);
}
/**
 * The hero leaves its formation (#143). Ordered alone it is given its own order next; when the Regiment lets it go (destroyed,
 * Retreat, escorting the hero) it stops where it stands and fights anything that comes near, as after a Stop.
 */
export function leaveRegiment(w: World, hero: Unit, stop = false) {
  const r = heroRegiment(w, hero);
  if (!r) return;
  r.hero = undefined;
  hero.tactical = true; hero.marchProgress = undefined; hero.navigationStuck = undefined; clearRoute(hero);
  if (stop) { hero.order = 'advance'; hero.goal = { x: hero.x, z: hero.z }; hero.target = undefined; }
}

/**
 * Separate weapon roles into complete ranks, even when the melee row is small. A hero in the list (#143) takes the place
 * nearest the middle of the front rank (the tip of a wedge, the head of a column) and the soldiers fill the rest in slot order.
 */
export function troopFormationSlots(formation: Formation, troops: readonly Unit[], facing: number, balance: Balance, orderedWidth?: number): Map<number, Point> {
  const leader = troops.find(u => hasUnitFlag(u.kind, 'hero'));
  const engines = troops.filter(u => u !== leader && isSiegeEngine(u.kind)).sort(bySlot);
  const ordered = troops.filter(u => u !== leader && !isSiegeEngine(u.kind)).sort(bySlot);
  const slots = soldierSlots(formation, ordered, leader, facing, balance, orderedWidth);
  if (engines.length) placeEngines(slots, engines, facing, balance);
  return slots;
}
/**
 * Siege engines (#151) never stand in the ranks: they take a rear place, in rows of `tuning.siege.rankFiles` engines
 * `tuning.siege.rankSpacing` metres apart, the first row that far behind the last rank of soldiers.
 */
function placeEngines(slots: Map<number, Point>, engines: readonly Unit[], facing: number, balance: Balance) {
  const { rankSpacing: spacing, rankFiles } = balance.tuning.siege, files = Math.max(1, rankFiles);
  let rear = Infinity;
  for (const slot of slots.values()) rear = Math.min(rear, slot.x * Math.sin(facing) + slot.z * Math.cos(facing));
  const first = rear === Infinity ? 0 : rear - spacing;
  engines.forEach((engine, index) => {
    const row = Math.floor(index / files), count = Math.min(files, engines.length - row * files);
    const side = (index % files - (count - 1) / 2) * spacing, back = first - row * spacing;
    slots.set(engine.id, { x: side * Math.cos(facing) + back * Math.sin(facing), z: -side * Math.sin(facing) + back * Math.cos(facing) });
  });
}
function soldierSlots(formation: Formation, ordered: Unit[], leader: Unit | undefined, facing: number, balance: Balance, orderedWidth?: number): Map<number, Point> {
  if (leader) {
    const melee = ordered.filter(u => !isRangedTroopDefinition(u.kind)).length + 1;
    const front = formation === 'wedge' ? 1 : Math.min(melee, formationFiles(formation, ordered.length + 1, balance, orderedWidth));
    ordered.splice(Math.floor((front - 1) / 2), 0, leader);
  }
  const meleeCount = ordered.filter(u => !isRangedTroopDefinition(u.kind)).length;
  if (!meleeCount || meleeCount === ordered.length) return new Map(ordered.map((u, i) => [u.id, formationSlot(formation, i, ordered.length, facing, balance, orderedWidth)]));
  const slots = new Map<number, Point>(), spacing = balance.formations[formation].spacing;
  const width = formationFiles(formation, ordered.length, balance, orderedWidth);
  let row = 0;
  for (const rank of [ordered.slice(0, meleeCount), ordered.slice(meleeCount)]) {
    let start = 0;
    while (start < rank.length) {
      const count = Math.min(formation === 'wedge' ? row + 1 : width, rank.length - start);
      for (let i = 0; i < count; i++) {
        const side = (i - (count - 1) / 2) * spacing, back = -row * spacing;
        slots.set(rank[start + i].id, { x: side * Math.cos(facing) + back * Math.sin(facing), z: -side * Math.sin(facing) + back * Math.cos(facing) });
      }
      start += count; row++;
    }
  }
  return slots;
}

const regimentSlotCache = new WeakMap<Regiment, { balance: Balance; signature: string; slots: Map<number, Point> }>();
export function cachedRegimentSlots(regiment: Regiment, troops: readonly Unit[], balance: Balance) {
  const signature = `${regiment.formation}|${regiment.facing}|${regiment.width ?? ''}|${troops.map(unit => `${unit.id}:${unit.kind}:${unit.slotIndex ?? ''}`).join(',')}`;
  const cached = regimentSlotCache.get(regiment);
  if (cached?.balance === balance && cached.signature === signature) return cached.slots;
  const slots = troopFormationSlots(regiment.formation, troops, regiment.facing, balance, regiment.width);
  regimentSlotCache.set(regiment, { balance, signature, slots });
  return slots;
}

export function centroid(troops: readonly Point[]): Point {
  return { x: troops.reduce((sum, u) => sum + u.x, 0) / troops.length, z: troops.reduce((sum, u) => sum + u.z, 0) / troops.length };
}

/** A kind an Attack names as a unit (#227): a troop or a hero. A Keep, Gate, other Structure or the boss is attacked as it always was. */
export const isUnitTarget = (kind: string) => isTroopDefinition(kind) || hasUnitFlag(kind, 'hero');

/**
 * The named troop or hero of an Attack has died (#227): the Regiment fights on where it is, it does not march to where the target fell.
 * Asked where a death can be seen: at the end of combat, and before the goals are set for a death from between the two.
 */
export function releaseDeadTarget(w: World, r: Regiment, target: Unit | undefined) {
  if (r.movement !== 'attack' || !target || target.hp > 0 || !isUnitTarget(target.kind)) return;
  r.target = undefined;
  // A Regiment's goal is where its front rank stands, so the goal that leaves the block where it is lies ahead of its centre by the mean of its places.
  const members = formationMembers(w, r), slots = [...cachedRegimentSlots(r, members, w.balance).values()];
  const mean = slots.length ? centroid(slots) : { x: 0, z: 0 };
  r.goal = projectWalkable({ x: r.anchor.x - mean.x, z: r.anchor.z - mean.z }, w.map, w.structures, w.units);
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

function escortFootprint(r: Regiment, troops: Unit[], balance: Balance): EscortFootprint {
  const slots = [...troopFormationSlots(r.formation, troops, 0, balance, r.width).values()];
  const min = Math.min(...slots.map(slot => slot.x)), max = Math.max(...slots.map(slot => slot.x));
  const radius = Math.max(...troops.map(u => statsFor(balance, u.kind).radius));
  return { width: max - min + radius * 2, depth: -Math.min(...slots.map(slot => slot.z)), center: (min + max) / 2 };
}

// Every troop heads straight for its destination slot. The anchor measures the
// actual group position; it is never a rendezvous that must be reached first.
export function updateRegimentGoals(w: World, r: Regiment, options: { reform?: boolean; newMember?: Unit } = {}) {
  assignSlotIndices(regimentTroops(w, r));
  const troops = regimentTroops(w, r);
  if (troops.length) r.anchor = centroid(troops);
  // The joined hero (#143) leaves when it has fallen, when the Regiment has no soldiers left, or when the Regiment escorts the hero or retreats.
  let led = ledHero(w, r);
  if (r.hero !== undefined && (!led || !troops.length || r.movement === 'follow' || r.movement === 'retreat')) {
    if (led) leaveRegiment(w, led, true); else r.hero = undefined;
    led = undefined;
  }
  const hero = w.units.find(u => u.team === r.team && hasUnitFlag(u.kind, 'hero') && u.hp > 0);
  if (r.movement === 'follow' && hero) {
    const escorts = w.regiments.filter(group => group.team === r.team && group.movement === 'follow' && regimentTroops(w, group).length);
    const facing = escortFacing(hero), footprints = escorts.map(group => escortFootprint(group, regimentTroops(w, group), w.balance));
    const offset = escortOffset(w.players[r.team].escortLayout, Math.max(0, escorts.indexOf(r)), escorts.length, facing, footprints);
    r.goal = projectWalkable({ x: hero.x + offset.x, z: hero.z + offset.z }, w.map, w.structures, w.units, hero);
    r.facing = facing;
  } else if (r.movement === 'retreat') r.goal = { ...w.map.territories[r.team].rally };
  releaseDeadTarget(w, r, w.units.find(u => u.id === r.target));
  const target = w.units.find(u => u.id === r.target && u.hp > 0 && u.team !== r.team);
  // #227: a named troop or hero is chased no further than `attackChaseLimit` from the place of the order; beyond it the Regiment gives it up and goes to that place.
  const place = target && r.order?.movement === 'attack' && r.order.target === target.id && isUnitTarget(target.kind) ? r.order.goal : undefined;
  const given = !!place && distance(target!, place) > w.balance.utility.attackChaseLimit;
  if (r.movement === 'attack' && target) r.goal = given ? copyPoint(place!) : projectWalkable(target, w.map, w.structures, w.units, target);
  if (!target || given) r.target = undefined;
  const members = led ? [...troops, led] : troops;
  const slots = cachedRegimentSlots(r, members, w.balance);
  members.forEach(u => {
    // Hold stops each soldier where it stands. Only a new recruit or an explicit
    // formation change needs a slot in an already stationary regiment.
    if (u.movementGroup === undefined && (r.movement !== 'hold' || options.reform || u === options.newMember)) {
      const offset = slots.get(u.id)!;
      u.goal = r.march?.reformSlots?.[u.id] ?? slotGround(w, { x: r.goal.x + offset.x, z: r.goal.z + offset.z }, u);
    }
    u.order = r.movement;
    u.target = r.target;
  });
  return troops;
}
