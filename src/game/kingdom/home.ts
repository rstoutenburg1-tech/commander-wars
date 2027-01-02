import { freeGroundNear, unitFootprint, type Home, type Point, type Unit, type World } from '../core';
import { hasUnitFlag, statsFor, unitDefinitionWithFlag } from '../units';

/** `home` is read many times a tick: the Keep is looked for once a tick, and the points are worked out again only when it changes or a unit is made. */
interface Remembered { time: number; nextId: number; keep?: Unit; key: string; home: Home }
const remembered = new WeakMap<World, Remembered[]>();

/**
 * Where a team is at home in a Kingdom match: at its Keep, or its start when it has none (a closed seat, or one that is out). The muster point,
 * the retreat point and the hero's point lie from there toward the middle of the Map, on open ground.
 */
export function kingdomHome(w: World, team: number): Home {
  const known = remembered.get(w)?.[team];
  if (known && known.time === w.time && known.nextId === w.nextId && !(known.keep && known.keep.hp <= 0)) return known.home;
  const territory = w.map.territories[team], start = w.kingdom!.starts.find(s => s.site === territory?.site);
  // As in classic, a team with no Territory (the neutral one) has no home.
  if (!territory || !start) return undefined as unknown as Home;
  const keep = w.units.find(u => u.team === team && u.hp > 0 && !u.build && hasUnitFlag(u.kind, 'keep'));
  const anchor = keep ?? start, key = known?.nextId === w.nextId && known.keep === keep ? known.key : `${anchor.x},${anchor.z},${groundOf(w)}`;
  const home = known?.key === key ? known.home : pointsRound(w, anchor, territory.base.half);
  let teams = remembered.get(w);
  if (!teams) remembered.set(w, teams = []);
  teams[team] = { time: w.time, nextId: w.nextId, keep, key, home };
  return home;
}

/** What stands on the ground, as one text: the points are found again only when that changes, not every time a unit is made. */
const groundOf = (w: World) => w.units.filter(u => u.hp > 0 && unitFootprint(u)).map(u => { const f = unitFootprint(u)!; return `${u.id},${u.x},${u.z},${f.halfWidth},${f.halfDepth},${f.yaw ?? 0},${!!u.build}`; }).join(";");

function pointsRound(w: World, anchor: Point, half: number): Home {
  const dx = w.map.arena.x - anchor.x, dz = w.map.arena.z - anchor.z, length = Math.hypot(dx, dz);
  const ahead = length > 0 ? { x: dx / length, z: dz / length } : { x: 0, z: 1 };
  const radius = statsFor(w, unitDefinitionWithFlag('hero').id).radius;
  const at = (away: number) => {
    const p = { x: anchor.x + ahead.x * away, z: anchor.z + ahead.z * away };
    return freeGroundNear(w, p, radius) ?? p;
  };
  const { hero, muster, retreat } = w.balance.kingdom.home;
  return { base: { x: anchor.x, z: anchor.z, half }, heroSpawn: at(hero), rally: at(muster), retreat: at(retreat) };
}
