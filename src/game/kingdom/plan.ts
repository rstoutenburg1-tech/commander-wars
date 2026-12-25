import { clearRoute, distance, type BuildPlan, type GroundBox, type Point, type Unit, type World } from '../core';
import { isBuilderKind, unitDefinition } from '../units';
import { buildRefusal, startBuild } from './build';
import { buildingDefinition } from './buildings';
import { defenceDefinition, isDefenceRole } from './defences';
import { groundInSight } from './knowledge';
import { tellSeat } from './notice';
import { buildWall, wallRefusal } from './walls';
import { stalled } from './work';
import { leavePost } from './workers';

/**
 * Planned buildings (ADR 0016, fog of war): a building order that only the sight of its ground stands against sends builders to
 * look. Nothing is paid, reserved or put on the Map; once the ground has been seen the order is carried out as any other, with
 * the price taken then, or ends with the ordinary reason. The plan is kept on each builder who has it (`Unit.plan`).
 */

/** Metres of a wall line looked at as one piece of ground. */
const STRETCH = 4;
/** Steps between two looks at whether what the seat has come to know already rules a plan out. */
const RECHECK = 20;
/** Reasons that stay once known: a plan they stand against is over before its ground is all seen. */
const LASTING = new Set(['blocked', 'deposit-taken']);

/** The ground of a wall line, stretch by stretch from `from`. */
function stretches(w: World, from: Point, to: Point): GroundBox[] {
  const length = distance(from, to), count = Math.max(1, Math.ceil(length / STRETCH)), each = length / count;
  const x = (to.x - from.x) / length, z = (to.z - from.z) / length, yaw = Math.atan2(-z, x), halfDepth = w.balance.kingdom.walls.thickness / 2;
  return Array.from({ length: count }, (_, i) => ({ x: from.x + x * each * (i + 0.5), z: from.z + z * each * (i + 0.5), halfWidth: each / 2, halfDepth, yaw }));
}

/** The kind a plan will put up. */
export function plannedKind(plan: BuildPlan) {
  const role = plan.from ? 'wall' : plan.building;
  return isDefenceRole(role) ? defenceDefinition(role, plan.material ?? 'timber')!.kind : buildingDefinition(plan.building)!.kind;
}

/** The ground a building or Gate or Tower of this plan would stand on, with the room it must have seen round it. */
function footing(w: World, plan: BuildPlan): { box: GroundBox; margin: number } {
  const rules = w.balance.kingdom, at = { x: plan.point!.x, z: plan.point!.z, yaw: plan.yaw ?? 0 };
  if (plan.building === 'gate') return { box: { ...at, halfWidth: rules.gates.width / 2, halfDepth: rules.walls.thickness / 2 }, margin: 0 };
  if (plan.building === 'tower') return { box: { ...at, halfWidth: rules.towers.size / 2, halfDepth: rules.towers.size / 2 }, margin: 0 };
  const { halfWidth, halfDepth } = unitDefinition(plannedKind(plan)).footprint!;
  return { box: { ...at, halfWidth, halfDepth }, margin: rules.placement.margin };
}

/** Where a builder with this plan walks. */
const aimOf = (w: World, plan: BuildPlan): Point => plan.from ? stretches(w, plan.from, plan.to!)[plan.looked ?? 0] : plan.point!;

/** Two builders have the same plan when they would put up the same thing in the same place. */
const keyOf = (team: number, plan: BuildPlan) => JSON.stringify([team, plan.building, plan.point, plan.yaw, plan.material, plan.from, plan.to]);
const holding = (w: World, team: number) => w.units.filter(u => u.team === team && u.hp > 0 && u.plan !== undefined);

function walk(w: World, builder: Unit) {
  const aim = aimOf(w, builder.plan!);
  // The point itself, not ground found beside it: that would follow buildings the owner has not seen.
  builder.goal = { x: aim.x, z: aim.z };
  delete builder.jobProgress; clearRoute(builder);
}

function halt(builder: Unit) {
  delete builder.plan; delete builder.jobProgress;
  builder.order = 'hold'; builder.goal = { x: builder.x, z: builder.z }; clearRoute(builder);
}

/** Gives these builders the plan and sends them off; whatever they were doing is forgotten, but for the post of one `ids` did not name. */
export function beginPlan(w: World, builders: readonly Unit[], plan: BuildPlan, ids: readonly number[] | undefined) {
  // A wall is walked from the end nearer the first of them; those sent together share it.
  const turned = !!plan.from && distance(builders[0], plan.to!) < distance(builders[0], plan.from);
  const shared: BuildPlan = turned ? { ...plan, from: plan.to, to: plan.from } : plan;
  for (const builder of builders) {
    leavePost(builder, ids);
    delete builder.job; delete builder.unpaid; delete builder.working;
    builder.plan = structuredClone(shared); builder.order = 'move'; builder.tactical = true; builder.target = undefined; builder.navigationStuck = undefined;
    walk(w, builder);
  }
}

/** Ends the plan this builder has, for everyone who has it. */
export function cancelPlan(w: World, seat: number, id: number): boolean {
  const named = holding(w, seat).find(u => u.id === id);
  if (!named) return false;
  const key = keyOf(seat, named.plan!);
  for (const builder of holding(w, seat)) if (keyOf(seat, builder.plan!) === key) halt(builder);
  return true;
}

/** The ordinary answer to the planned order, as the seat knows the ground now. */
const refusalOf = (w: World, seat: number, plan: BuildPlan) => plan.from ? wallRefusal(w, seat, plan.from, plan.to, plan.material) : buildRefusal(w, seat, plan.building, plan.point, plan.yaw, plan.material);

function carryOut(w: World, seat: number, plan: BuildPlan, builders: readonly Unit[]) {
  const ids = builders.map(u => u.id), name = unitDefinition(plannedKind(plan)).hud.name;
  for (const builder of builders) halt(builder);
  const done = plan.from ? buildWall(w, seat, plan.from, plan.to, plan.material, ids, true) : startBuild(w, seat, plan.building, plan.point!, plan.yaw, ids, plan.material, true);
  if (!done) tellSeat(w, seat, `${name}: ${refusalOf(w, seat, plan)?.message ?? 'It cannot be built'}`);
}

export function stepPlans(w: World) {
  if (!w.units.some(u => u.plan)) return;
  const groups = new Map<string, Unit[]>();
  for (const builder of w.units) {
    if (!builder.plan || builder.hp <= 0 || !isBuilderKind(builder.kind)) continue;
    const key = keyOf(builder.team, builder.plan), group = groups.get(key);
    if (group) group.push(builder); else groups.set(key, [builder]);
  }
  for (const builders of groups.values()) {
    const seat = builders[0].team, plan = builders[0].plan!;
    let seen: boolean;
    if (plan.from) {
      // A long line cannot all be in sight at once: each stretch counts once it has been looked at.
      const line = stretches(w, plan.from, plan.to!), before = Math.max(...builders.map(u => u.plan!.looked ?? 0));
      let looked = before;
      while (looked < line.length && groundInSight(w, seat, line[looked])) looked++;
      for (const builder of builders) if (looked > (builder.plan!.looked ?? 0)) { builder.plan!.looked = looked; if (looked < line.length) walk(w, builder); }
      seen = looked >= line.length;
    } else {
      const { box, margin } = footing(w, plan);
      seen = groundInSight(w, seat, box, margin);
    }
    if (seen) { carryOut(w, seat, plan, builders); continue; }
    if ((w.step ?? 0) % RECHECK === 0) {
      const refused = refusalOf(w, seat, plan);
      if (refused && LASTING.has(refused.reason)) {
        tellSeat(w, seat, `${unitDefinition(plannedKind(plan)).hud.name}: ${refused.message}`);
        for (const builder of builders) halt(builder);
        continue;
      }
    }
    let left = builders.length;
    for (const builder of builders) if (stalled(w, builder)) {
      halt(builder);
      if (--left === 0) tellSeat(w, seat, `${unitDefinition(plannedKind(plan)).hud.name}: your builders cannot get close enough to see the ground`);
    }
  }
}
