import * as THREE from 'three';
import { terrainGrid, terrainHeightAt, TERRAIN_KINDS, type MapDefinition, type TerrainGrid } from '../game/maps';

export const WATER_DEPTH = 0.14;
const cache = new WeakMap<MapDefinition, TerrainRelief>();

/** Keep the rules' immutable samples and mask. Only bridge corners need a second set of heights. */
export class TerrainRelief {
  private readonly heights;
  private readonly decks?: Float64Array;
  readonly minHeight: number;
  readonly maxHeight: number;

  constructor(map: MapDefinition, readonly grid: TerrainGrid) {
    this.heights = map.terrain?.heights;
    let min = 0, max = 0;
    if (this.heights) for (const h of this.heights) { min = Math.min(min, h); max = Math.max(max, h); }
    const bridges = map.terrain?.bridges;
    if (bridges?.length) {
      const { columns, rows, kinds, cell } = grid;
      const decks = this.decks = new Float64Array((columns + 1) * (rows + 1)).fill(NaN);
      for (let index = 0; index < kinds.length; index++) {
        if (TERRAIN_KINDS[kinds[index]] !== 'bridge') continue;
        const i = index % columns, j = Math.floor(index / columns);
        for (let r = j; r <= j + 1; r++) for (let c = i; c <= i + 1; c++) {
          const corner = r * (columns + 1) + c;
          if (!Number.isNaN(decks[corner])) continue;
          const x = grid.min + c * cell, z = grid.min + r * cell;
          const bed = this.heights?.[corner] ?? 0;
          // No elevation is authored. Span the banks along the nearest path segment.
          // Polygon decks and end caps follow the ground with a small timber lip.
          let nearest = Infinity, grade = bed;
          for (const bridge of bridges) {
            if (!('path' in bridge)) continue;
            for (let k = 1; k < bridge.path.length; k++) {
              const a = bridge.path[k - 1], b = bridge.path[k], dx = b.x - a.x, dz = b.z - a.z;
              const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
              const distance = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
              if (distance >= nearest || distance > bridge.width / 2 + cell) continue;
              nearest = distance;
              grade = terrainHeightAt(map, a.x, a.z) * (1 - t) + terrainHeightAt(map, b.x, b.z) * t;
            }
          }
          decks[corner] = Math.max(bed + 0.09, grade + 0.2);
          max = Math.max(max, decks[corner]);
        }
      }
    }
    this.minHeight = min;
    this.maxHeight = max + (map.terrain?.cliffs?.length ? 5.75 : WATER_DEPTH);
  }

  /** Same arithmetic as terrainHeightAt, without a per-query closure or intermediate points. */
  height(x: number, z: number, surface = false): number {
    const { min, cell, columns, rows, kinds } = this.grid;
    const fx = Math.max(0, Math.min(columns, (x - min) / cell));
    const fz = Math.max(0, Math.min(rows, (z - min) / cell));
    const i = Math.min(columns - 1, Math.floor(fx)), j = Math.min(rows - 1, Math.floor(fz));
    const tx = fx - i, tz = fz - j, stride = columns + 1, n = j * stride + i;
    const samples = surface && TERRAIN_KINDS[kinds[j * columns + i]] === 'bridge' ? this.decks : this.heights;
    if (!samples) return 0;
    const top = (samples[n] ?? 0) * (1 - tx) + (samples[n + 1] ?? 0) * tx;
    const bottom = (samples[n + stride] ?? 0) * (1 - tx) + (samples[n + stride + 1] ?? 0) * tx;
    return top * (1 - tz) + bottom * tz;
  }

  kindAt(i: number, j: number) {
    const { columns, rows, kinds } = this.grid;
    return i < 0 || i >= columns || j < 0 || j >= rows ? 'open' : TERRAIN_KINDS[kinds[j * columns + i]];
  }

  cliffCorner(i: number, j: number) {
    const interior = this.kindAt(i, j) === 'cliff' && this.kindAt(i - 1, j) === 'cliff'
      && this.kindAt(i, j - 1) === 'cliff' && this.kindAt(i - 1, j - 1) === 'cliff';
    const h = this.heights?.[j * (this.grid.columns + 1) + i] ?? 0;
    return h + (interior ? 5 : 3.3) + 0.75 * Math.sin(i * 47 + j * 21);
  }

  /** Cursor and camera see the waterline and the two triangles on top of each cliff. */
  visibleHeight(x: number, z: number) {
    const { min, cell } = this.grid;
    const fx = (x - min) / cell, fz = (z - min) / cell, i = Math.floor(fx), j = Math.floor(fz);
    const kind = this.kindAt(i, j);
    if (kind === 'cliff') {
      const u = fx - i, v = fz - j;
      const b = this.cliffCorner(i, j + 1), c = this.cliffCorner(i + 1, j);
      return u + v <= 1
        ? this.cliffCorner(i, j) * (1 - u - v) + b * v + c * u
        : this.cliffCorner(i + 1, j + 1) * (u + v - 1) + b * (1 - u) + c * (1 - v);
    }
    return this.height(x, z, true) + (kind === 'ford' || kind === 'deepWater' ? WATER_DEPTH : 0);
  }

  deckCorner(i: number, j: number) {
    return this.decks![j * (this.grid.columns + 1) + i];
  }
}

export function terrainRelief(map: MapDefinition) {
  if (!map.terrain) return undefined;
  let relief = cache.get(map);
  if (!relief) {
    relief = new TerrainRelief(map, terrainGrid(map)!);
    cache.set(map, relief);
  }
  return relief;
}

/** Feet touch the bed in a ford and the deck on a bridge. */
export function surfaceHeight(map: MapDefinition, x: number, z: number) {
  return terrainRelief(map)?.height(x, z, true) ?? 0;
}

/** Apply the local slope to an already composed world-space decal or disc, preserving its footprint. */
export function slopeMatrix(map: MapDefinition | undefined, matrix: THREE.Matrix4) {
  if (!map?.terrain) return;
  const m = matrix.elements, x = m[12], z = m[14], relief = terrainRelief(map)!;
  const dx = relief.height(x + 0.5, z, true) - relief.height(x - 0.5, z, true);
  const dz = relief.height(x, z + 0.5, true) - relief.height(x, z - 0.5, true);
  m[1] += dx * m[0] + dz * m[2];
  m[5] += dx * m[4] + dz * m[6];
}

/** Bend a private copy of a local XY ring/disc around the terrain, including wide structure footprints. */
export function drapeDisc(map: MapDefinition, mesh: THREE.Mesh, x: number, z: number, yaw: number) {
  if (!map.terrain) return;
  if (mesh.userData.drapeX === x && mesh.userData.drapeZ === z && mesh.userData.drapeYaw === yaw) return;
  mesh.userData.drapeX = x;
  mesh.userData.drapeZ = z;
  mesh.userData.drapeYaw = yaw;
  if (!mesh.userData.ownedGeometry) {
    mesh.geometry = mesh.geometry.clone();
    mesh.userData.ownedGeometry = true;
  }
  const relief = terrainRelief(map)!, center = relief.height(x, z, true);
  const cos = Math.cos(yaw), sin = Math.sin(yaw), position = mesh.geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const u = position.getX(i) * mesh.scale.x, v = -position.getY(i) * mesh.scale.y;
    const y = relief.height(x + u * cos + v * sin, z - u * sin + v * cos, true);
    position.setZ(i, (y - center) / mesh.scale.z);
  }
  position.needsUpdate = true;
  mesh.geometry.computeBoundingSphere();
}
