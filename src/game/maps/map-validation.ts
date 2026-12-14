import { connectedOnMap, walkable, type Point } from '../core';
import type { MapDefinition } from './maps';
import { terrainBlocksAt, terrainKindAt } from './terrain';

const KIND_TEXT = { cliff: 'a cliff', deepWater: 'deep water' } as const;
/** A wall line is sampled this often, and probed this far to either side, to find where it cuts walkable ground. */
const LINE_STEP = 1, LINE_PROBE = 1, GATE_PLANE_TOLERANCE = 1.5;
const fmt = (p: Point) => `(${+p.x.toFixed(2)}, ${+p.z.toFixed(2)})`;

/**
 * Checks that a Map can be played. Pure: returns a list of readable problems, empty when the Map is
 * playable. Run at registration only (registerMap); it builds the Map's navigation grid, so do not
 * call it per World or per tick. The built-in default Map is checked by a test, not at import.
 */
export function validateMap(map: MapDefinition): string[] {
  const problems: string[] = [];
  const blocked = (what: string, p: Point) => {
    if (!terrainBlocksAt(map, p.x, p.z)) return;
    const kind = terrainKindAt(map, p.x, p.z) as keyof typeof KIND_TEXT;
    problems.push(`${what} at ${fmt(p)} is on ${KIND_TEXT[kind]}`);
  };
  for (const gate of map.gates) blocked(`Gate of Territory ${gate.territory}`, gate);
  for (const t of map.territories) {
    const who = `of Territory ${t.site}`;
    blocked(`Base centre ${who}`, t.base);
    blocked(`Hero spawn ${who}`, t.heroSpawn);
    blocked(`Troop spawn ${who}`, t.troopSpawn);
    blocked(`Regiment anchor ${who}`, t.regimentAnchor);
    t.startingTroops.forEach((p, i) => blocked(`Starting troop ${i} ${who}`, p));
    t.productionSpawns.forEach((p, i) => blocked(`Production spawn ${i} ${who}`, p));
    t.structures.forEach((site, i) => {
      blocked(`Structure Site ${i} ${who}`, site);
      site.barracksSpawns?.forEach((p, j) => blocked(`Barracks spawn ${j} of Structure Site ${i} ${who}`, p));
    });
  }
  checkFortifications(map, problems);
  if (problems.length) return problems;

  const bare = map.terrain ? { ...map, terrain: undefined } : undefined;
  const anchors = [...map.territories.map(t => ({ name: `Territory ${t.site} base`, at: t.base as Point })), { name: 'the arena', at: map.arena as Point }];
  for (let i = 0; i < anchors.length; i++) for (let j = i + 1; j < anchors.length; j++) {
    const a = anchors[i], b = anchors[j];
    if (connectedOnMap(a.at, b.at, map)) continue;
    // Report the first-listed base as the one that cannot reach; bases are listed before the arena.
    const cause = bare && connectedOnMap(a.at, b.at, bare) ? 'blocked by Terrain' : 'no walkable ground connects them';
    const from = b.name === 'the arena' ? a : b, to = b.name === 'the arena' ? b : a;
    problems.push(`${from.name[0].toUpperCase()}${from.name.slice(1)} cannot reach ${to.name}: ${cause}`);
  }
  return problems;
}

/** Where a fortification line cuts walkable ground (walkable on both sides of it), or undefined. The Gate's own plane is exempt. */
function crossing(map: MapDefinition, line: readonly Point[], territory: number): Point | undefined {
  const gate = map.gates.find(entry => entry.territory === territory), facing = (gate?.facingDegrees ?? 0) * Math.PI / 180;
  const ground = (p: Point) => walkable(p, map, [], []);
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1], length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length === 0) continue;
    const nx = -(b.z - a.z) / length, nz = (b.x - a.x) / length, steps = Math.ceil(length / LINE_STEP);
    for (let k = 0; k <= steps; k++) {
      const t = k / steps, p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      if (gate && Math.abs((p.x - gate.x) * Math.sin(facing) + (p.z - gate.z) * Math.cos(facing)) <= GATE_PLANE_TOLERANCE) continue;
      if (ground({ x: p.x + nx * LINE_PROBE, z: p.z + nz * LINE_PROBE }) && ground({ x: p.x - nx * LINE_PROBE, z: p.z - nz * LINE_PROBE })) return p;
    }
  }
  return undefined;
}

function checkFortifications(map: MapDefinition, problems: string[]) {
  for (const f of map.fortifications ?? []) {
    const who = `of Territory ${f.territory}`;
    const lines: [string, Point[]][] = [[`Base wall ${who}`, f.baseWall], ...f.gateWall.map((line, i): [string, Point[]] => [`Gate wall ${i} ${who}`, line])];
    for (const [what, line] of lines) {
      const at = crossing(map, line, f.territory);
      if (at) problems.push(`${what} crosses walkable ground at ${fmt(at)}`);
    }
    f.gateWall.forEach((line, i) => {
      const end = line[line.length - 1];
      if (end && terrainKindAt(map, end.x, end.z) !== 'cliff') problems.push(`Gate wall ${i} ${who} ends at ${fmt(end)}, which is not on a cliff`);
    });
  }
}
