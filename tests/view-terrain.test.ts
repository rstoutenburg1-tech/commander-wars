import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createWorld, type Effect } from '../src/game/core';
import { MAPS, terrainGrid, terrainHeightAt, terrainKindAt, TERRAIN_KINDS } from '../src/game/maps';
import { hasUnitFlag } from '../src/game/units';
import { CartoonArt } from '../src/view/cartoon-art';
import { Battlefield, modelHeight } from '../src/view/cartoon-battlefield';
import { CartoonEffects } from '../src/view/cartoon-effects';
import { createCartoonMap } from '../src/view/cartoon-map';
import { viewDimensions } from '../src/view/camera-orbit';
import { DECAL_PLANE_Y, GroundDecals } from '../src/view/ground-decals';
import { surfaceHeight, terrainRelief, WATER_DEPTH } from '../src/view/terrain-relief';
import { drawMinimapTerrain } from '../src/view/terrain-minimap';
import { reliefGeometry, riverGeometry } from '../src/view/terrain-mesh';

const map = MAPS.default;
const close = (actual: number, expected: number, tolerance = 1e-5) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected}`);

test('relief reuses the rules raster and matches bilinear heights, including edges and sub-cell points', () => {
  const field = terrainRelief(map)!;
  assert.equal(field, terrainRelief(map));
  assert.equal(field.grid, terrainGrid(map));
  const geometry = reliefGeometry(field), vertices = geometry.getAttribute('position');
  assert.equal(vertices.count, (field.grid.columns + 1) ** 2);
  assert.ok(geometry.index!.array instanceof Uint16Array);
  for (let i = 0; i < vertices.count; i++) {
    close(vertices.getY(i), terrainHeightAt(map, vertices.getX(i), vertices.getZ(i)));
  }
  for (let n = 0; n < 8192; n++) {
    const x = (n * 13.617 % 670) - 335, z = (n * 39.13 % 670) - 335;
    assert.equal(field.height(x, z), terrainHeightAt(map, x, z));
  }
  geometry.dispose();
});

/** Worst gap between the true height and the Low index range, over the given sample vertices. */
function lowRangeError(geometry: THREE.BufferGeometry, columns: number, include: (i: number, j: number) => boolean) {
  const position = geometry.getAttribute('position'), index = geometry.index!.array, full = 250 * 250 * 6;
  const stride = columns + 1;
  let worst = 0, seen = 0;
  for (let n = full; n < index.length; n += 3) {
    const [a, b, c] = [index[n], index[n + 1], index[n + 2]];
    const ax = position.getX(a), az = position.getZ(a), bx = position.getX(b), bz = position.getZ(b), cx = position.getX(c), cz = position.getZ(c);
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    const ia = [a % stride, Math.floor(a / stride)], ib = [b % stride, Math.floor(b / stride)], ic = [c % stride, Math.floor(c / stride)];
    for (let j = Math.min(ia[1], ib[1], ic[1]); j <= Math.max(ia[1], ib[1], ic[1]); j++) {
      for (let i = Math.min(ia[0], ib[0], ic[0]); i <= Math.max(ia[0], ib[0], ic[0]); i++) {
        const v = j * stride + i, x = position.getX(v), z = position.getZ(v);
        const wa = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det, wb = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det, wc = 1 - wa - wb;
        if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6 || !include(i, j)) continue;
        worst = Math.max(worst, Math.abs(wa * position.getY(a) + wb * position.getY(b) + wc * position.getY(c) - position.getY(v)));
        seen++;
      }
    }
  }
  return { worst, seen };
}

test('the Low ground mesh is built on the default Map and stays within 10 cm on walkable ground', () => {
  const field = terrainRelief(map)!, geometry = reliefGeometry(field), { columns } = field.grid;
  assert.ok(geometry.index!.count > 250 * 250 * 6, 'a Low index range exists');
  assert.ok(geometry.index!.count - 250 * 250 * 6 < 250 * 250 * 6 / 2, 'and it is mostly coarse');
  const walkableAround = (i: number, j: number) => [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]
    .some(([u, v]) => !['cliff', 'deepWater'].includes(field.kindAt(u, v)));
  const { worst, seen } = lowRangeError(geometry, columns, walkableAround);
  assert.ok(seen > 10000);
  assert.ok(worst <= 0.10001, `Low mesh deviates by ${worst} m on walkable ground`);
  geometry.dispose();
});

test('a step on walkable ground keeps full resolution in the Low range instead of a coarse error', () => {
  const grid = { columns: 250, rows: 250, min: -125, cell: 1, kinds: new Uint8Array(250 * 250) };
  const make = (height: (x: number, z: number) => number) =>
    reliefGeometry({ grid, height } as unknown as Parameters<typeof reliefGeometry>[0]);
  const flat = make(() => 0), stepped = make((x, z) => x > 0.5 && x < 1.5 && z < 40 ? 3 : 0);
  assert.equal(flat.index!.count, 250 * 250 * 6 + 125 * 125 * 6, 'flat ground is all coarse');
  assert.ok(stepped.index!.count > flat.index!.count, 'the step blocks keep their full cells');
  assert.equal(lowRangeError(stepped, 250, () => true).worst <= 0.10001, true);
  flat.dispose(); stepped.dispose();
});

test('water triangles cover exactly the wet cells, with separate shallow and deep masks', () => {
  const field = terrainRelief(map)!, river = riverGeometry(field)!;
  const positions = river.getAttribute('position'), uv = river.getAttribute('uv');
  const indices = river.index!.array, covered = new Set<number>();
  const { cell, columns, kinds, min } = field.grid;
  for (let n = 0; n < indices.length; n += 3) {
    const a = indices[n], b = indices[n + 1], c = indices[n + 2];
    const x = (positions.getX(a) + positions.getX(b) + positions.getX(c)) / 3;
    const z = (positions.getZ(a) + positions.getZ(b) + positions.getZ(c)) / 3;
    const kind = terrainKindAt(map, x, z);
    assert.ok(kind === 'deepWater' || kind === 'ford');
    covered.add(Math.floor((z - min) / cell) * columns + Math.floor((x - min) / cell));
    for (const i of [a, b, c]) {
      assert.equal(uv.getY(i), Number(kind === 'ford'));
      close(positions.getY(i), terrainHeightAt(map, positions.getX(i), positions.getZ(i)) + WATER_DEPTH);
    }
  }
  assert.equal(covered.size, kinds.filter(k => ['deepWater', 'ford'].includes(TERRAIN_KINDS[k])).length);
  river.dispose();
});

test('the cached minimap layer paints just the four feature masks at world coordinates', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  const colors = new Map<string, string>();
  let draws = 0, fills = 0;
  const raster = {
    fillStyle: '',
    fillRect(x: number, z: number) {
      const kind = terrainKindAt(map, (x + 0.5) * 625 / 160 - 312.5, (z + 0.5) * 625 / 160 - 312.5);
      assert.notEqual(kind, 'open');
      if (colors.has(kind)) assert.equal(this.fillStyle, colors.get(kind));
      colors.set(kind, this.fillStyle);
      fills++;
    },
  };
  const layer = { getContext: () => raster };
  const context = { drawImage(image: unknown) { assert.equal(image, layer); draws++; } } as unknown as CanvasRenderingContext2D;
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => layer } });
  drawMinimapTerrain(context, map, 160);
  assert.equal(new Set(colors.values()).size, 3, 'cliff, deep water and ford (the default Map has no bridges)');
  const count = fills;
  drawMinimapTerrain(context, map, 160);
  drawMinimapTerrain(context, { ...map, terrain: undefined }, 160);
  assert.equal(draws, 2);
  assert.equal(fills, count);
});

function headlessView() {
  const dimensions = viewDimensions(map);
  const view: Battlefield = Object.assign(Object.create(Battlefield.prototype), {
    mapDefinition: map, dimensions, zoom: 60, orbitAngle: 0,
    camera: new THREE.PerspectiveCamera(40, 16 / 9, dimensions.near, dimensions.far),
    focus: new THREE.Vector3(), ray: new THREE.Raycaster(), rayNdc: new THREE.Vector2(),
    plane: new THREE.Plane(new THREE.Vector3(0, 1, 0)),
    viewport: { left: 12, top: 18, width: 1280, height: 720, right: 1292, bottom: 738 },
    scene: new THREE.Scene(), art: new CartoonArt(), quality: 'low',
    views: new Map(), ringGeometry: new THREE.RingGeometry(0.85, 1, 32),
    healthBarFillMaterial: new THREE.MeshBasicMaterial(), proxies: { adopt() {} },
    makeLabel() { return new THREE.Sprite(); },
  });
  return view;
}

test('a bridge carries the visible deck, troop, blood, and picking at the same height', () => {
  const world = createWorld(), view = headlessView();
  const soldier = world.units.find(u => !hasUnitFlag(u.kind, 'hero') && !hasUnitFlag(u.kind, 'gate') && !hasUnitFlag(u.kind, 'keep'))!;
  const art = new CartoonArt(), scene = createCartoonMap(art, map);
  const decals = new GroundDecals(10, new THREE.Texture(), map);
  try {
    const ground = (scene.getObjectByName('terrain-ground-splat') as THREE.Mesh).geometry;
    scene.setLowDetail(true);
    // Steep blocks keep their full cells inside the Low range, so it holds more than the all-coarse count.
    assert.ok(ground.drawRange.start > 0 && ground.drawRange.count >= 125 * 125 * 6 && ground.drawRange.count < 250 * 250 * 6);
    scene.setLowDetail(false);
    assert.deepEqual(ground.drawRange, { start: 0, count: 250 * 250 * 6 });
    const ray = new THREE.Raycaster(), matrix = new THREE.Matrix4();
    scene.updateMatrixWorld(true);
    let index = 0;
    for (const bridge of map.terrain!.bridges!) {
      assert.ok('path' in bridge);
      const [a, b] = bridge.path;
      const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
      assert.equal(terrainKindAt(map, x, z), 'bridge');
      const y = surfaceHeight(map, x, z);
      assert.ok(y > terrainHeightAt(map, x, z) + WATER_DEPTH);
      ray.set(new THREE.Vector3(x, y + 5, z), new THREE.Vector3(0, -1, 0));
      close(ray.intersectObject(scene)[0].point.y, y, 0.05);
      const unit = view['createUnit']({ ...soldier, x, z }, world);
      close(unit.root.position.y, y);
      decals.add(x, z, 0, index);
      decals.update(1);
      decals.mesh.getMatrixAt(index++, matrix);
      close(matrix.elements[13], y + DECAL_PLANE_Y);
      view.center({ x, z });
      const picked = view.ground(652, 378)!;
      close(picked.x, x, 0.25); close(picked.z, z, 0.25);
    }
  } finally {
    decals.dispose();
    art.disposeObject(scene);
  }
});

test('Structure, Keep, gate and troop roots use the local height and feet wade at the ford bed', () => {
  const world = createWorld(), view = headlessView();
  for (const s of world.structures) {
    const b = view['createStructure'](s, 1);
    close(b.root.position.y, terrainHeightAt(map, s.x, s.z));
    const ring = b.ring.geometry.getAttribute('position');
    b.root.updateMatrixWorld(true);
    for (let i = 0; i < ring.count; i++) {
      const p = new THREE.Vector3().fromBufferAttribute(ring, i).applyMatrix4(b.ring.matrixWorld);
      close(p.y, terrainHeightAt(map, p.x, p.z) + b.ring.position.y);
    }
  }
  for (const u of world.units.filter(u => u.team === 0)) {
    const v = view['createUnit'](u, world, world.gates.find(g => g.id === u.id));
    close(v.root.position.y, terrainHeightAt(map, u.x, u.z));
  }
  for (const u of [140, 170, 196, 207, 230, 260, 280]) {
    const x = u / Math.SQRT2;
    close(modelHeight(map, x, x), terrainHeightAt(map, x, x));
  }
});

test('projecting known hillside points and picking through the real camera agrees within 25 cm', () => {
  const view = headlessView();
  for (const zoom of [25, 60, 275]) for (const angle of [0, 1.7, 3.5]) {
    view.setZoom(zoom); view.setOrbit(angle);
    view.center({ x: 234, z: 15 });
    const camera = view.camera;
    assert.ok(camera.position.y > terrainHeightAt(map, camera.position.x, camera.position.z) + camera.near);
    for (const [x, z] of [[226, 11], [234, 15], [240, 21], [232, 9]]) {
      const ndc = new THREE.Vector3(x, terrainHeightAt(map, x, z), z).project(camera);
      const picked = view.ground(12 + (ndc.x + 1) * 640, 18 + (1 - ndc.y) * 360)!;
      assert.ok(Math.hypot(picked.x - x, picked.z - z) < 0.25);
      const unitPoint = { x, z, id: 1 };
      const screen = view.screen(unitPoint);
      const unit = new THREE.Vector3(x, terrainHeightAt(map, x, z) + 1, z).project(camera);
      close(screen.x, 12 + (unit.x + 1) * 640); close(screen.y, 18 + (1 - unit.y) * 360);
    }
  }
});

test('projectile interpolation includes both elevations and tower lift', () => {
  const world = createWorld(), scene = new THREE.Scene(), effects = new CartoonEffects(scene, map);
  const shot: Effect = { kind: 'shot', x: 0, z: 0, to: { x: 80, z: 30 }, height: 6.5,
    duration: 1, life: 0.75, flightTime: 1, radius: 0.1, color: '#ffffff' };
  const batch = scene.getObjectByName('combat_vfx_projectiles') as THREE.InstancedMesh;
  const matrix = new THREE.Matrix4();
  effects.update(new Map([[shot, effects.create(shot, world)]]), world, new THREE.Camera());
  batch.getMatrixAt(0, matrix);
  close(matrix.elements[13], 1.75 + 0.75 * (terrainHeightAt(map, 0, 0) + 6.5) + 0.25 * terrainHeightAt(map, 80, 30));
  effects.dispose();
});

test('removing Terrain preserves the original raised island geometry and horizon', () => {
  const flat = { ...map, terrain: undefined };
  assert.equal(terrainRelief(flat), undefined);
  assert.equal(modelHeight(flat, 90, 10), 0.24);
  assert.equal(modelHeight(flat, 90, 10, true), 6.76);
  const art = new CartoonArt(), scene = createCartoonMap(art, flat);
  try {
    const land = (scene.getObjectByName('terrain-ground-splat') as THREE.Mesh).geometry;
    const sea = (scene.getObjectByName('terrain-water-sheen') as THREE.Mesh).geometry;
    assert.deepEqual([land.attributes.position.count, land.index!.count], [3753, 20184]);
    assert.deepEqual([sea.attributes.position.count, sea.index!.count], [4, 6]);
    close(sea.attributes.position.getY(0), -2.235);
    const heights = new Set<number>();
    for (let i = 0; i < land.attributes.position.count; i++) heights.add(Math.round(land.attributes.position.getY(i) * 1000));
    assert.deepEqual([...heights], [101, 121, 141]);
  } finally { art.disposeObject(scene); }
});
