import { STRUCTURES } from '../structures';
import { hasUnitFlag, isStructureUnit, statsFor, troopKinds } from '../units';
import { knownUnits, musterRegimentOf, workplaceAt, rallyBeside } from '../kingdom';
import { bodyFits, projectWalkable, unitFootprint, walkable } from './navigation';
import type { Point, Structure, Unit, World } from './types';
import { home } from './world';

/**
 * Rally Points (#152). A player sets one on a production Structure or on the Keep (the Keep's is the default for
 * every production Structure without its own). New waves are sent there with an ordinary move order when they spawn.
 */
export type RallyRefusalReason = 'invalid' | 'not-owned' | 'not-production' | 'off-map' | 'unreachable';
/** `at`: where the trouble is, when the refusal says (a Kingdom wall line). */
export interface ActionRefusal { reason: string; message: string; at?: { x: number; z: number } }

const REFUSAL_TEXT: Record<RallyRefusalReason, string> = {
  invalid: 'A rally point needs a source and a ground point',
  'not-owned': 'Set a rally point from your own Barracks or Keep',
  'not-production': 'This Structure does not raise troops',
  'off-map': 'The rally point must be on the Map',
  unreachable: 'Troops cannot reach that ground',
};
const refusal = (reason: RallyRefusalReason): ActionRefusal => ({ reason, message: REFUSAL_TEXT[reason] });

type RallySource = { kind: 'structure'; structure: Structure } | { kind: 'keep'; keep: Unit } | { kind: 'building'; building: Unit };
function rallySource(w: World, seat: number, id: unknown): RallySource | undefined {
  if (!Number.isSafeInteger(id) || (id as number) <= 0) return undefined;
  const structure = w.structures.find(s => s.id === id);
  if (structure) return structure.team === seat && w.territories[structure.site]?.owner === seat ? { kind: 'structure', structure } : undefined;
  const keep = w.units.find(u => u.id === id && u.hp > 0 && u.team === seat && !u.build && hasUnitFlag(u.kind, 'keep'));
  if (keep) return { kind: 'keep', keep };
  // A Kingdom building; only a troop building takes one (see rallyPointRefusal).
  const building = w.kingdom ? w.units.find(u => u.id === id && u.hp > 0 && u.team === seat && isStructureUnit(u.kind)) : undefined;
  return building ? { kind: 'building', building } : undefined;
}
function insideBox(p: Point, centre: Point, box: { halfWidth: number; halfDepth: number; yaw?: number }) {
  const dx = p.x - centre.x, dz = p.z - centre.z, sin = Math.sin(box.yaw ?? 0), cos = Math.cos(box.yaw ?? 0);
  return Math.abs(dx * cos - dz * sin) <= box.halfWidth && Math.abs(dx * sin + dz * cos) <= box.halfDepth;
}
/** Where the source's waves appear: the same spawn positions production uses. */
function spawnPoint(w: World, seat: number, source: RallySource): Point {
  // Kingdom: reach is measured from where the seat's hero comes out, on open ground beside its home.
  if (w.kingdom) return home(w, seat).heroSpawn;
  if (source.kind === 'keep') return w.map.territories[seat].productionSpawns[0] ?? source.keep;
  if (source.kind === 'building') return source.building;
  const s = source.structure, site = w.map.territories[s.site].structures[s.siteIndex];
  const profile = w.balance.territoryRules[w.territories[s.site].kind];
  return (profile.productionPositions === 'site' ? site.barracksSpawns?.[0] : w.map.territories[s.site].productionSpawns[0]) ?? site;
}
const point = (value: unknown): Point | undefined => {
  const p = value as { x?: unknown; z?: unknown } | undefined;
  return p && typeof p === 'object' && typeof p.x === 'number' && typeof p.z === 'number' && Number.isFinite(p.x) && Number.isFinite(p.z) ? { x: p.x, z: p.z } : undefined;
};

/** Why `rallyPoint` with this source and point is refused for `seat`, or null when it would be accepted. */
export function rallyPointRefusal(w: World, seat: number, sourceId: unknown, rawPoint: unknown): ActionRefusal | null {
  const p = point(rawPoint);
  if (!p) return refusal('invalid');
  const source = rallySource(w, seat, sourceId);
  if (!source) return refusal('not-owned');
  if (source.kind === 'structure' && !STRUCTURES[source.structure.structure].producesTroops) return refusal('not-production');
  if (source.kind === 'building' && musterRegimentOf(source.building) === undefined) return refusal('not-production');
  if (onSource(source, p)) return null; // clears the rally point
  // Kingdom: the Keep's on an own place of work sends new builders to work there.
  const work = source.kind === 'keep' ? workplaceAt(w, seat, p) : undefined;
  if (work) return rallyBeside(w, work) ? null : refusal('unreachable');
  const half = w.map.size.half;
  if (Math.abs(p.x) > half || Math.abs(p.z) > half) return refusal('off-map');
  // The point must be ground a soldier's whole body stands on (#142, ADR 0009), the widest troop's, not only its centre.
  const radius = Math.max(...troopKinds().map(kind => statsFor(w, kind).radius));
  // Kingdom, fog of war: judged by what the seat knows stands on the Map.
  const units = knownUnits(w, seat);
  if (!walkable(p, w.map, w.structures, units) || !bodyFits(p, radius, w.map, w.structures, units)) return refusal('unreachable');
  const reached = projectWalkable(p, w.map, w.structures, units, spawnPoint(w, seat, source));
  return Math.hypot(reached.x - p.x, reached.z - p.z) > 0.01 ? refusal('unreachable') : null;
}
const insideUnit = (p: Point, unit: Unit) => insideBox(p, unit, unitFootprint(unit) ?? { halfWidth: 0, halfDepth: 0 });
function onSource(source: RallySource, p: Point) {
  return source.kind === 'structure' ? insideBox(p, source.structure, STRUCTURES[source.structure.structure].footprint)
    : insideUnit(p, source.kind === 'keep' ? source.keep : source.building);
}

/** Set (or, with a point on the source itself, clear) a Rally Point. Returns false when refused; see rallyPointRefusal. */
export function setRallyPoint(w: World, seat: number, sourceId: unknown, rawPoint: unknown): boolean {
  if (rallyPointRefusal(w, seat, sourceId, rawPoint)) return false;
  const source = rallySource(w, seat, sourceId)!, p = point(rawPoint)!;
  const value = onSource(source, p) ? undefined : p;
  if (source.kind === 'structure') source.structure.rally = value;
  else if (source.kind === 'building') source.building.rally = value;
  else {
    const player = w.players[seat], work = value && workplaceAt(w, seat, value);
    player.rally = work ? rallyBeside(w, work) : value;
    if (work) player.rallyWork = work.id; else delete player.rallyWork;
  }
  return true;
}

/** The Rally Point new waves from this Structure march to: its own, else its owner's Keep's, else none. */
export function rallyPointFor(w: World, structure: Structure): Point | undefined {
  return structure.rally ?? w.players[structure.team]?.rally;
}

/** The owner's Rally Points for the HUD (`hud.rallyPoints`): one entry per Structure with one, plus the Keep's. */
export function rallyPointsOf(w: World, seat: number): { source: number; keep: boolean; x: number; z: number; workplace?: number }[] {
  const out: { source: number; keep: boolean; x: number; z: number; workplace?: number }[] = [];
  const keep = w.players[seat]?.rally && w.units.find(u => u.team === seat && u.hp > 0 && hasUnitFlag(u.kind, 'keep'));
  // `workplace`: the own building new builders go to work at.
  const workplace = keep && w.players[seat].rallyWork, works = workplace !== undefined && w.units.some(u => u.id === workplace && u.hp > 0);
  if (keep) out.push({ source: keep.id, keep: true, x: w.players[seat].rally!.x, z: w.players[seat].rally!.z, ...works && { workplace } });
  for (const u of w.units) if (u.team === seat && u.hp > 0 && u.rally) out.push({ source: u.id, keep: false, x: u.rally.x, z: u.rally.z });
  for (const s of w.structures) if (s.team === seat && s.rally) out.push({ source: s.id, keep: false, x: s.rally.x, z: s.rally.z });
  return out;
}
