import path from 'node:path';
import { exportMap } from '../../src/game/core/map-export.ts';
import { MAPS, mapGate, mapLane } from '../../src/game/maps/index.ts';
import { STRUCTURES } from '../../src/game/structures/structure-registry.ts';
import { unitDefinitionWithFlag } from '../../src/game/units/unit-registry.ts';
import { encodeRgbaPng } from './png.ts';
import { nodeFs, type ArtFileSystem } from './spend.ts';

/** Gate bar size in metres: 10 m along the wall, 3 m deep. */
const GATE_LENGTH = 10;
const GATE_DEPTH = 3;
/** How far the plan reaches past the gate along the lane, and the margin around everything, in metres. */
const LANE_REACH = 40;
const MARGIN = 10;
export const DEFAULT_PLAN_SIZE = 2048;

const COLOURS = {
  unwalkable: '#2e2e33',
  walkable: '#c9b98c',
  deepWater: '#1f4f9c',
  ford: '#7cc4e8',
  bridge: '#8a5a2b',
  cliff: '#7a7a85',
  keep: '#d62828',
  gate: '#ffe600',
  barracks: '#f77f00',
  crafting: '#9d4edd',
  goldmine: '#ffd60a',
  forest: '#2d9d3c',
  quarry: '#e0e0e0',
} as const;
const STRUCTURE_COLOURS: Record<string, string> = {
  barracks: COLOURS.barracks, crafting: COLOURS.crafting, goldmine: COLOURS.goldmine, forest: COLOURS.forest, quarry: COLOURS.quarry,
};

interface Rect { x: number; z: number; halfWidth: number; halfDepth: number }
interface Metres { x: number; z: number }

export interface BasePlanLegend {
  map: string;
  territory: number;
  orientation: { right: '+x'; down: '+z'; note: string };
  sizePixels: number;
  region: { minX: number; maxX: number; minZ: number; maxZ: number };
  metresPerPixel: number;
  colours: Array<{ hex: string; meaning: string }>;
  keep: { centre: Metres; footprint: { halfWidth: number; halfDepth: number } };
  structures: Array<{ id: string; hex: string; centre: Metres; footprint: { halfWidth: number; halfDepth: number } }>;
  gate: { centre: Metres; facingDegrees: number; lengthMetres: number; depthMetres: number };
}

export interface BasePlan { png: Uint8Array; legend: BasePlanLegend }

function rgb(hex: string): [number, number, number] {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

/** Renders a flat-colour, text-free, to-scale plan of one Territory's base. World +x is right and +z is down, as on the minimap. */
export function renderBasePlan(mapName: string, territoryIndex: number, size = DEFAULT_PLAN_SIZE): BasePlan {
  if (!Number.isInteger(size) || size < 16 || size > 8192) throw new Error('--size must be an integer from 16 to 8192.');
  const map = Object.hasOwn(MAPS, mapName) ? MAPS[mapName] : undefined;
  if (!map) throw new Error(`Unknown Map: ${mapName}`);
  const territory = map.territories.find(entry => entry.site === territoryIndex);
  if (!territory) throw new Error(`Map ${mapName} has no territory ${territoryIndex}.`);
  const gate = mapGate(map, territory.site), lane = mapLane(map, territory.site);
  const keepFootprint = unitDefinitionWithFlag('keep').footprint;
  if (!keepFootprint) throw new Error('The Keep definition has no footprint.');

  // Region: the base square plus the lane point LANE_REACH beyond the gate, squared up, with a margin.
  const dx = lane.to.x - lane.from.x, dz = lane.to.z - lane.from.z, length = Math.hypot(dx, dz) || 1;
  const reach = { x: gate.x + dx / length * LANE_REACH, z: gate.z + dz / length * LANE_REACH };
  const minX0 = Math.min(territory.base.x - territory.base.half, reach.x), maxX0 = Math.max(territory.base.x + territory.base.half, reach.x);
  const minZ0 = Math.min(territory.base.z - territory.base.half, reach.z), maxZ0 = Math.max(territory.base.z + territory.base.half, reach.z);
  const side = Math.max(maxX0 - minX0, maxZ0 - minZ0) + 2 * MARGIN;
  const minX = (minX0 + maxX0) / 2 - side / 2, minZ = (minZ0 + maxZ0) / 2 - side / 2;
  const metresPerPixel = side / size;

  const exported = exportMap(mapName).terrain;
  const grid = exported.grid, half = map.size.half;
  const codes = exported.kindCodes;
  const kindAt = (x: number, z: number): string => {
    const c = Math.floor((x + half) / grid.terrainCell), r = Math.floor((z + half) / grid.terrainCell);
    if (c < 0 || r < 0 || c >= grid.terrainColumns || r >= grid.terrainRows) return 'open';
    return codes[Number(exported.kinds[r][c])];
  };
  const groundAt = (x: number, z: number): boolean => {
    const c = Math.floor((x + half) / grid.walkCell), r = Math.floor((z + half) / grid.walkCell);
    if (c < 0 || r < 0 || c >= grid.walkColumns || r >= grid.walkRows) return false;
    return exported.walkableGround[r][c] === '1';
  };

  const keep: Rect = { x: territory.base.x, z: territory.base.z, ...keepFootprint };
  const sites = territory.structures.map(site => ({ id: site.structure, rect: { x: site.x, z: site.z, ...STRUCTURES[site.structure].footprint } as Rect }));
  const facing = gate.facingDegrees * Math.PI / 180;
  // Same turn as the game: forward is (sin, cos) and the span axis is (cos, -sin) in (x, z).
  const fx = Math.sin(facing), fz = Math.cos(facing), sx = Math.cos(facing), sz = -Math.sin(facing);
  const inRect = (r: Rect, x: number, z: number) => Math.abs(x - r.x) <= r.halfWidth && Math.abs(z - r.z) <= r.halfDepth;

  const colourOf = (hex: string) => rgb(hex);
  const base = { unwalkable: colourOf(COLOURS.unwalkable), walkable: colourOf(COLOURS.walkable), deepWater: colourOf(COLOURS.deepWater), ford: colourOf(COLOURS.ford), bridge: colourOf(COLOURS.bridge), cliff: colourOf(COLOURS.cliff), keep: colourOf(COLOURS.keep), gate: colourOf(COLOURS.gate) };
  const siteColours = sites.map(site => colourOf(STRUCTURE_COLOURS[site.id] ?? '#ff00ff'));
  const pixels = new Uint8Array(size * size * 4);
  for (let py = 0; py < size; py++) {
    const z = minZ + (py + 0.5) * metresPerPixel;
    for (let px = 0; px < size; px++) {
      const x = minX + (px + 0.5) * metresPerPixel;
      let colour: [number, number, number];
      const kind = kindAt(x, z);
      if (kind === 'deepWater') colour = base.deepWater;
      else if (kind === 'cliff') colour = base.cliff;
      else if (kind === 'ford') colour = base.ford;
      else if (kind === 'bridge') colour = base.bridge;
      else colour = groundAt(x, z) ? base.walkable : base.unwalkable;
      if (inRect(keep, x, z)) colour = base.keep;
      for (let index = 0; index < sites.length; index++) if (inRect(sites[index].rect, x, z)) colour = siteColours[index];
      const relX = x - gate.x, relZ = z - gate.z;
      if (Math.abs(relX * sx + relZ * sz) <= GATE_LENGTH / 2 && Math.abs(relX * fx + relZ * fz) <= GATE_DEPTH / 2) colour = base.gate;
      const offset = (py * size + px) * 4;
      pixels[offset] = colour[0]; pixels[offset + 1] = colour[1]; pixels[offset + 2] = colour[2]; pixels[offset + 3] = 255;
    }
  }

  const legend: BasePlanLegend = {
    map: mapName, territory: territory.site,
    orientation: { right: '+x', down: '+z', note: 'Top-down plan matching the minimap: world +x points right, world +z points down. Metres.' },
    sizePixels: size,
    region: { minX, maxX: minX + side, minZ, maxZ: minZ + side },
    metresPerPixel,
    colours: [
      { hex: COLOURS.unwalkable, meaning: 'unwalkable ground' },
      { hex: COLOURS.walkable, meaning: 'walkable ground' },
      { hex: COLOURS.deepWater, meaning: 'deep water' },
      { hex: COLOURS.ford, meaning: 'ford' },
      { hex: COLOURS.bridge, meaning: 'bridge' },
      { hex: COLOURS.cliff, meaning: 'cliff' },
      { hex: COLOURS.keep, meaning: 'Keep footprint' },
      ...sites.map(site => ({ hex: STRUCTURE_COLOURS[site.id], meaning: `Structure Site footprint: ${site.id}` })),
      { hex: COLOURS.gate, meaning: `gate, ${GATE_LENGTH} m long and ${GATE_DEPTH} m deep, turned to its facing` },
    ],
    keep: { centre: { x: keep.x, z: keep.z }, footprint: keepFootprint },
    structures: sites.map(site => ({ id: site.id, hex: STRUCTURE_COLOURS[site.id], centre: { x: site.rect.x, z: site.rect.z }, footprint: { halfWidth: site.rect.halfWidth, halfDepth: site.rect.halfDepth } })),
    gate: { centre: { x: gate.x, z: gate.z }, facingDegrees: gate.facingDegrees, lengthMetres: GATE_LENGTH, depthMetres: GATE_DEPTH },
  };
  return { png: encodeRgbaPng(size, size, pixels), legend };
}

export interface BasePlanFileOptions { mapName: string; territory: number; out?: string; size?: number }
export interface BasePlanDependencies { cwd?: string; files?: Pick<ArtFileSystem, 'writeFile' | 'mkdir'> }

export async function renderBasePlanToFile(options: BasePlanFileOptions, dependencies: BasePlanDependencies = {}): Promise<{ outputPath: string; legendPath: string }> {
  const cwd = dependencies.cwd ?? process.cwd();
  const files = dependencies.files ?? nodeFs;
  const plan = renderBasePlan(options.mapName, options.territory, options.size ?? DEFAULT_PLAN_SIZE);
  const outputPath = path.resolve(cwd, options.out ?? path.join('art-src', 'raw', `plan-${options.mapName}-t${options.territory}.png`));
  const legendPath = `${outputPath}.legend.json`;
  await files.mkdir(path.dirname(outputPath), { recursive: true });
  await files.writeFile(outputPath, plan.png);
  await files.writeFile(legendPath, JSON.stringify(plan.legend, null, 2) + '\n');
  return { outputPath, legendPath };
}
