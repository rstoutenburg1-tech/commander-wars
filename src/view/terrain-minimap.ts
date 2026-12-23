import { terrainGrid, TERRAIN_KINDS, type MapDefinition, type TerrainKind } from '../game/maps';

const colors: Partial<Record<TerrainKind, string>> = {
  deepWater: '#233e4c', ford: '#c1d1bc', bridge: '#f1c389', cliff: '#36363b',
};
const layers = new WeakMap<MapDefinition, HTMLCanvasElement>();

/** Paint the rules raster once at minimap resolution, below unit pips and the camera outline. */
export function drawMinimapTerrain(context: CanvasRenderingContext2D, map: MapDefinition, size: number) {
  if (!map.terrain || typeof context.drawImage !== 'function') return;
  let layer = layers.get(map);
  if (!layer || layer.width !== size) {
    const { columns, kinds, cell } = terrainGrid(map)!;
    const step = 2 * map.size.half / size / cell;
    layer = document.createElement('canvas');
    layer.width = layer.height = size;
    const c = layer.getContext('2d')!;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const index = Math.floor((y + 0.5) * step) * columns + Math.floor((x + 0.5) * step);
      const color = colors[TERRAIN_KINDS[kinds[index]]];
      if (color) { c.fillStyle = color; c.fillRect(x, y, 1, 1); }
    }
    layers.set(map, layer);
  }
  context.drawImage(layer, 0, 0);
}
