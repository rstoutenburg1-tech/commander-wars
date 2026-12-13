import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createWorld, defaultSettings, type Point, type World } from '../src/game/core';
import { cloneMap, MAPS, registerMap, type MapDefinition } from '../src/game/maps';
import { Minimap } from '../src/ui/minimap';
import { viewDimensions } from '../src/view/camera-orbit';
import { CartoonArt } from '../src/view/cartoon-art';
import { Battlefield } from '../src/view/cartoon-battlefield';
import { createCartoonMap } from '../src/view/cartoon-map';
import { QUALITY } from '../src/view/graphics';
import { GroundDecals } from '../src/view/ground-decals';
import { gateFitWidth } from '../src/view/pipeline-assets';

// Exercise the actual pan, zoom and ray methods without creating a WebGL renderer.
function cameraView(map: MapDefinition): Battlefield {
  const dimensions = viewDimensions(map);
  return Object.assign(Object.create(Battlefield.prototype), {
    mapDefinition: map, dimensions, zoom: dimensions.initialZoom, orbitAngle: 0,
    focus: new THREE.Vector3(), keys: new Set(), edge: { x: 0, y: 0 },
    camera: new THREE.PerspectiveCamera(40, 1, dimensions.near, dimensions.far),
    viewport: { left: 0, top: 0, width: 400, height: 400, right: 400, bottom: 400 },
    ray: new THREE.Raycaster(), rayNdc: new THREE.Vector2(), plane: new THREE.Plane(new THREE.Vector3(0, 1, 0)),
  });
}

test('close framing stays fixed and visibility follows the maximum zoom', () => {
  assert.deepEqual(viewDimensions(MAPS.default), {
    span: 250, minZoom: 25, initialZoom: 60, maxZoom: 110, maxZoomScale: 1, labelZoom: 100,
    near: 1, far: 1000, minShadowHalf: 45, distantAnimation: 150,
  });
  const map = cloneMap(MAPS.default);
  for (const scale of [0.75, 1, 2]) {
    map.size.half = MAPS.default.size.half * scale;
    const d = viewDimensions(map), zoomScale = Math.max(1, scale);
    assert.equal(d.maxZoom, 110 * zoomScale);
    assert.equal(d.minShadowHalf, 45);
    assert.equal(d.labelZoom, 100);
    assert.equal(d.distantAnimation, 150 * zoomScale);
    assert.deepEqual(Object.values(QUALITY).map(q => q.decorDistance * d.maxZoomScale),
      [110, 180, 280].map(distance => distance * zoomScale));
  }
});

function groundVisuals(world: World) {
  const view = cameraView(world.map);
  const scene = new THREE.Scene();
  Object.assign(view, {
    scene, art: new CartoonArt(), ringGeometry: new THREE.RingGeometry(0.85, 1, 32),
    quality: 'medium', orderMarkerMeshes: new Map(), makeLabel: () => new THREE.Sprite(),
  });
  const site = view['createStructure'](world.structures[0], 1);
  const claimed = view['createClaimedKeep'](0, 0);
  const marker = { id: 1, order: 'move' as const, age: 0, point: { x: 0, z: 0 } };
  view.setOrderMarkerState({ nextId: 2, markers: [marker], targetFlashes: [] });
  const markerRadii = [0, 0.3, 0.6].map(age => {
    marker.age = age;
    view['syncOrderMarkers']();
    return scene.getObjectByName('order_marker')!.scale.x;
  });
  const decals = new GroundDecals(1, new THREE.Texture());
  try {
    decals.mesh.geometry.computeBoundingBox();
    const size = decals.mesh.geometry.boundingBox!.getSize(new THREE.Vector3());
    return {
      markerRadii,
      rings: [site.ring.scale.x, claimed.ring.scale.x],
      shadows: [site, claimed].map(v => v.root.getObjectByName('shadow_disc')!.scale.toArray()),
      bloodPlane: [size.x, size.y],
    };
  } finally {
    decals.dispose();
  }
}

test('water covers the same relative horizon and both terrain materials use the selected Map', () => {
  for (const [half, extent] of [[125, 385], [250, 770]]) {
    const map = cloneMap(MAPS.default);
    map.size.half = half;
    const art = new CartoonArt(), scene = createCartoonMap(art, map);
    try {
      const water = scene.getObjectByName('terrain-water-sheen') as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      const land = scene.getObjectByName('terrain-ground-splat') as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      for (const mesh of [water, land]) assert.equal(mesh.material.userData.terrainUniforms.uHalf.value, half);
      water.geometry.computeBoundingBox();
      const { min, max } = water.geometry.boundingBox!;
      assert.deepEqual([min.x, min.z, max.x, max.z], [-extent, -extent, extent, extent]);
    } finally {
      art.disposeObject(scene);
    }
  }
});

test('a double-width Map supports corner pans, picking and minimap round trips', t => {
  const map = cloneMap(MAPS.default);
  map.size.half *= 2;
  map.lanes[0].width *= 2;
  t.after(registerMap('double-width', map));
  const world = createWorld({ ...defaultSettings(), map: 'double-width' });
  const view = cameraView(world.map);
  const defaultWorld = createWorld(), defaultView = cameraView(defaultWorld.map);
  assert.equal(gateFitWidth(world.map.lanes[0]), 50);
  const visuals = groundVisuals(defaultWorld);
  assert.equal(visuals.markerRadii[0], 2.4);
  assert.deepEqual(visuals.rings, [5.3, 5.3]);
  assert.deepEqual(visuals.shadows, [[5.3, 4.5, 1], [5.3, 4.5, 1]]);
  assert.deepEqual(visuals.bloodPlane, [1, 1]);
  assert.deepEqual(groundVisuals(world), visuals);
  assert.equal(view.zoom, defaultView.zoom);
  assert.equal(view.camera.near, defaultView.camera.near);
  assert.equal(view.camera.far, 2 * defaultView.camera.far);
  view.setZoom(0); defaultView.setZoom(0);
  assert.equal(view.zoom, defaultView.zoom);
  view.setZoom(Infinity); defaultView.setZoom(Infinity);
  assert.equal(view.zoom, 2 * defaultView.zoom);

  const half = world.map.size.half;
  const corners = [{ x: -half, z: -half }, { x: half, z: -half }, { x: half, z: half }, { x: -half, z: half }];
  for (const { x, z } of corners) {
    view.keys.clear();
    view.keys.add(x < 0 ? 'arrowleft' : 'arrowright');
    view.edge.y = Math.sign(z);
    view.pan(10);
    assert.deepEqual(view.focus.toArray(), [x, 0, z]);
    const picked = view.ground(x < 0 ? 0 : 400, z < 0 ? 0 : 400);
    assert.deepEqual(picked, { x, z });
  }
  for (let step = 0; step < 3; step++) view.dragPan(400, 0, 0, 400);
  assert.deepEqual(view.focus.toArray(), [half, 0, -half]);

  // Draw a known footprint, then click through the real handlers at a different CSS size and offset.
  const path: number[][] = [];
  const context = {
    beginPath() { path.length = 0; },
    moveTo(x: number, y: number) { path.push([x, y]); },
    lineTo(x: number, y: number) { path.push([x, y]); },
    closePath() {}, stroke() {}, fill() {}, fillRect() {}, arc() {},
  };
  let pointerDown!: (event: Partial<PointerEvent>) => void;
  const canvas = {
    width: 0, height: 0, setAttribute() {}, setPointerCapture() {},
    getContext: () => context,
    getBoundingClientRect: () => ({ left: 30, top: 45, width: 320, height: 320 }),
    addEventListener(name: string, callback: typeof pointerDown) { if (name === 'pointerdown') pointerDown = callback; },
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => canvas } });
  world.units = []; world.structures = [];
  view.footprint = () => corners;
  const orders: Point[] = [];
  new Minimap({ append() {} } as never, world, view, point => orders.push(point)).update();
  assert.deepEqual(path, [[0, 0], [canvas.width, 0], [canvas.width, canvas.height], [0, canvas.height]]);
  for (const [i, [x, y]] of path.entries()) {
    pointerDown({ button: 0, clientX: 30 + x * 2, clientY: 45 + y * 2 });
    assert.deepEqual(view.focus.toArray(), [corners[i].x, 0, corners[i].z]);
  }
  pointerDown({ button: 2, clientX: 30 + 280, clientY: 45 + 80 });
  assert.deepEqual(orders, [{ x: 187.5, z: -125 }]);
});
