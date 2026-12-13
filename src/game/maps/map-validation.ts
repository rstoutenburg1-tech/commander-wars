import { connectedOnMap, type Point } from '../core';
import type { MapDefinition } from './maps';
import { terrainBlocksAt, terrainKindAt } from './terrain';

const KIND_TEXT = { cliff: 'a cliff', deepWater: 'deep water' } as const;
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
