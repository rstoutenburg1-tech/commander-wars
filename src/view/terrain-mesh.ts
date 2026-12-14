import * as THREE from 'three';
import { TERRAIN_KINDS, type MapDefinition } from '../game/maps';
import type { CartoonArt } from './cartoon-art';
import { WORLD_PALETTE as W } from './terrain-palette';
import { surfaceHeight, terrainRelief, WATER_DEPTH, type TerrainRelief } from './terrain-relief';

/** The full 250 x 250 cell Map fits a single unsigned-short index buffer, even on Low. */
export function reliefGeometry(relief: TerrainRelief) {
  const { columns, rows, min, cell } = relief.grid;
  const positions = new Float32Array((columns + 1) * (rows + 1) * 3);
  const indices: number[] = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) {
    const a = j * (columns + 1) + i, b = a + columns + 1;
    const x = Math.min(-min, min + i * cell), z = Math.min(-min, min + j * cell);
    positions[3 * a] = x;
    positions[3 * a + 1] = relief.height(x, z);
    positions[3 * a + 2] = z;
    if (i < columns && j < rows) indices.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const fullCount = indices.length;
  // A second index range uses every other corner on Low. A 2 x 2 cell block may use two coarse
  // triangles only if no skipped sample deviates by more than 10 cm, and so does every block edge
  // (a crack against a neighbour is at most 10 cm). A block that fails, such as steep rock or a
  // bluff, keeps its four full-resolution cells inside the coarse range: error stays within
  // tolerance everywhere, and steep ground nobody walks on cannot disable the coarse mesh.
  const stride = columns + 1;
  const error = (a: number, b: number) => Math.abs(positions[3 * ((a + b) / 2) + 1]
    - (positions[3 * a + 1] + positions[3 * b + 1]) / 2);
  if (columns >= 128 && columns % 2 === 0) {
    for (let j = 0; j < rows; j += 2) for (let i = 0; i < columns; i += 2) {
      const a = j * stride + i, b = a + 2 * stride, c = a + 2, d = b + 2;
      const ad = error(a, d), bc = error(b, c);
      if (Math.max(error(a, b), error(a, c), error(c, d), error(b, d), Math.min(ad, bc)) > 0.10001) {
        for (const cell of [a, a + 1, a + stride, a + stride + 1]) {
          indices.push(cell, cell + stride, cell + 1, cell + stride, cell + stride + 1, cell + 1);
        }
      } else if (ad < bc) indices.push(a, b, d, a, d, c);
      else indices.push(a, b, c, b, d, c);
    }
  }
  geometry.setIndex(indices);
  geometry.setDrawRange(0, fullCount);
  geometry.computeVertexNormals();
  return geometry;
}

/** Share corners inside each material region, but split at fords for a hard, readable boundary. */
export function riverGeometry(relief: TerrainRelief) {
  const { columns, min, cell, kinds } = relief.grid;
  const positions: number[] = [], indices: number[] = [], uv: number[] = [];
  const vertices = new Map<number, number>();
  function vertex(i: number, j: number, shallow: boolean) {
    const key = (j * (columns + 1) + i) * 2 + Number(shallow);
    const existing = vertices.get(key);
    if (existing !== undefined) return existing;
    const id = positions.length / 3;
    vertices.set(key, id);
    const x = Math.min(-min, min + i * cell), z = Math.min(-min, min + j * cell);
    positions.push(x, relief.height(x, z) + WATER_DEPTH, z);
    // Water uses world-space detail. UVs carry the river and ford masks instead.
    uv.push(1, Number(shallow));
    return id;
  }
  for (let n = 0; n < kinds.length; n++) {
    const kind = TERRAIN_KINDS[kinds[n]];
    if (kind !== 'deepWater' && kind !== 'ford') continue;
    const i = n % columns, j = Math.floor(n / columns), shallow = kind === 'ford';
    const a = vertex(i, j, shallow), b = vertex(i, j + 1, shallow);
    const c = vertex(i + 1, j, shallow), d = vertex(i + 1, j + 1, shallow);
    indices.push(a, b, c, b, d, c);
  }
  if (!indices.length) return;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Drape the baked pavers, walls and props once, before freezing their transforms. */
export function drapeBaked(group: THREE.Group, relief: TerrainRelief) {
  for (const mesh of group.children) {
    if (!(mesh instanceof THREE.Mesh)) continue;
    const positions = mesh.geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      positions.setY(i, positions.getY(i) + relief.height(positions.getX(i), positions.getZ(i)));
    }
    mesh.geometry.computeBoundingSphere();
  }
}

/** Build exposed walls only. Adjacent cells share the same uneven crest. */
export function addTerrainFeatures(art: CartoonArt, group: THREE.Group, map: MapDefinition, relief: TerrainRelief) {
  const { columns, min, cell, kinds } = relief.grid;
  const faces: number[] = [], colors: number[] = [];
  const stone = new THREE.Color('#77848a'), face = new THREE.Color('#515a62');
  const timber = new THREE.Color(W.dryOchre), bark = new THREE.Color(W.darkTimber);
  const support = new THREE.Color('#544d41');
  function quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color: THREE.Color) {
    for (const p of [a, b, d, b, c, d]) {
      faces.push(p.x, p.y, p.z);
      colors.push(color.r, color.g, color.b);
    }
  }

  for (let n = 0; n < kinds.length; n++) {
    const kind = TERRAIN_KINDS[kinds[n]];
    if (kind !== 'cliff' && kind !== 'bridge') continue;
    const i = n % columns, j = Math.floor(n / columns), cliff = kind === 'cliff';
    const bottom: THREE.Vector3[] = [], top: THREE.Vector3[] = [];
    for (const [u, v] of [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]]) {
      const x = Math.min(-min, min + u * cell), z = Math.min(-min, min + v * cell);
      const h = relief.height(x, z);
      bottom.push(new THREE.Vector3(x, h - 0.04, z));
      top.push(new THREE.Vector3(x, cliff ? relief.cliffCorner(u, v) : relief.deckCorner(u, v), z));
    }
    quad(top[0], top[1], top[2], top[3], cliff ? stone : support);
    const neighbors = [relief.kindAt(i - 1, j), relief.kindAt(i, j + 1), relief.kindAt(i + 1, j), relief.kindAt(i, j - 1)];
    for (let k = 0; k < 4; k++) if (neighbors[k] !== kind) {
      const next = (k + 1) % 4;
      quad(top[k], bottom[k], bottom[next], top[next], cliff ? face : bark);
    }
  }
  // Close the coast down to the outer sea, even where hills meet the Map boundary.
  for (let side = 0; side < 4; side++) {
    const corner = (t: number) => {
      const v = Math.min(-min, min + t * cell);
      const x = [min, v, -min, -v][side], z = [v, -min, -v, min][side];
      return new THREE.Vector3(x, relief.height(x, z), z);
    };
    for (let i = 0; i < columns; i++) {
      const a = corner(i), b = corner(i + 1);
      quad(a, a.clone().setY(relief.minHeight - 2.4), b.clone().setY(relief.minHeight - 2.4), b, face);
    }
  }
  for (const bridge of map.terrain?.bridges ?? []) {
    if (!('path' in bridge)) continue;
    for (let k = 1; k < bridge.path.length; k++) {
      const a = bridge.path[k - 1], b = bridge.path[k], dx = b.x - a.x, dz = b.z - a.z;
      const length = Math.hypot(dx, dz);
      if (!length) continue;
      const steps = Math.ceil(length / 4);
      const yaw = Math.atan2(dx, dz);
      for (const side of [-1, 1]) {
        const offset = side * Math.max(0, bridge.width / 2 - 0.4);
        let previous: THREE.Vector3 | undefined;
        for (let s = 0; s <= steps; s++) {
          const x = a.x + dx * s / steps, z = a.z + dz * s / steps;
          const px = x + offset * dz / length, pz = z - offset * dx / length;
          const y = surfaceHeight(map, x, z);
          art.shape(group, art.box, W.darkTimber, [px, y + 0.15, pz], [0.36, 1.65, 0.36]);
          const point = new THREE.Vector3(px, y + 0.8, pz);
          if (previous) {
            const center = previous.clone().lerp(point, 0.5);
            const rail = art.shape(group, art.box, W.timber, center.toArray(), [0.24, 0.24, previous.distanceTo(point)]);
            rail.rotation.set(-Math.atan2(point.y - previous.y, length / steps), yaw, 0, 'YXZ');
          }
          previous = point;
        }
      }
      // Continuous straight board edges over the darker cell-shaped abutment.
      const boards = Math.ceil(length / 1.35);
      const edge = (t: number, side: number) => {
        const x = a.x + dx * t, z = a.z + dz * t, offset = side * bridge.width / 2;
        return new THREE.Vector3(x + offset * dz / length, surfaceHeight(map, x, z) + 0.025, z - offset * dx / length);
      };
      for (let s = 0; s < boards; s++) {
        const start = s / boards, end = (s + 0.94) / boards;
        quad(edge(start, -1), edge(end, -1), edge(end, 1), edge(start, 1), timber);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(faces, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  art.shape(group, geometry, W.ashStone, [0, 0, 0], [1, 1, 1]).userData.ownedGeometry = true;
}
