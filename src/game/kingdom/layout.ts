import type { Point } from '../core';
import type { MapDefinition, ObstacleFile } from '../maps';
import { STRUCTURES } from '../structures';

/** A place on the Kingdom Map, with an id that is the same on the server and on every client. */
export interface KingdomPlace extends Point { id: string }
export interface KingdomDeposit extends KingdomPlace { resource: 'gold' | 'ore' }
/** What a Kingdom match takes from a Map in place of its Structure Sites (ADR 0016). `site` is the Territory's number. */
export interface KingdomLayout {
  starts: (Point & { site: number })[];
  deposits: KingdomDeposit[];
  woods: KingdomPlace[];
}
/** Obstacles with an id like this are parts of a ready-made base outside its square (Riverlands). */
const BAILEY_PREFIX = 'bailey-';
/** Width of the way laid from a start to each of its Deposits and Woods on a coded Map: its round end holds the largest mine, turned any way. */
const SITE_WAY_WIDTH = 36;

/**
 * The Kingdom version of a Map and its obstacle file; neither input is changed. Structure Sites, Gates and fortifications
 * (base walls and gate walls) are gone, as are the file's obstacles that belong to a ready-made base: those whose centre is
 * inside a base square and those named `bailey-`. The Map's own blocking shapes, its Terrain and all other obstacles stay.
 *
 * On a coded Map only the arena, base squares and lanes are played on, and the Structure Sites a Deposit or Woods is made from
 * stand off that ground. So a lane is added from the start to each, after the Map's own, or no builder could reach it.
 * An authored Map is played on all over and gets none.
 */
export function kingdomLayout(source: MapDefinition, file?: ObstacleFile): { map: MapDefinition; obstacles?: ObstacleFile; layout: KingdomLayout } {
  const layout: KingdomLayout = { starts: [], deposits: [], woods: [] };
  for (const { site, base, structures } of source.territories) {
    layout.starts.push({ site, x: base.x, z: base.z });
    structures.forEach(({ structure, x, z }, index) => {
      const income = STRUCTURES[structure].income;
      if (income === 'wood') layout.woods.push({ id: `woods-${site}-${index}`, x, z });
      else if (income) layout.deposits.push({ id: `deposit-${site}-${index}`, resource: income, x, z });
    });
  }
  const { fortifications: _fortifications, ...rest } = source;
  const ways = source.source === 'authored' ? [] : [...layout.deposits, ...layout.woods].map(({ id, x, z }) => {
    const site = Number(id.split('-')[1]), from = layout.starts.find(start => start.site === site)!;
    return { territory: site, from: { x: from.x, z: from.z }, to: { x, z }, width: SITE_WAY_WIDTH };
  });
  const map: MapDefinition = { ...rest, gates: [], lanes: [...source.lanes, ...ways], territories: source.territories.map(territory => ({ ...territory, structures: [] })) };
  const inBase = (p: Point) => source.territories.some(({ base }) => Math.abs(p.x - base.x) <= base.half && Math.abs(p.z - base.z) <= base.half);
  const obstacles = file && { ...file, obstacles: file.obstacles.filter(obstacle => !obstacle.id.startsWith(BAILEY_PREFIX) && !inBase(obstacle)) };
  return { map, obstacles, layout };
}
