import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import * as THREE from 'three';
import { createWorld, defaultSettings, type Point, type World } from '../src/game/core';
import { cloneMap, MAPS, registerMap, type MapDefinition } from '../src/game/maps';
import { STRUCTURES } from '../src/game/structures';
import { hasUnitFlag, unitDefinitionWithFlag } from '../src/game/units';
import { Minimap } from '../src/ui/minimap';
import { viewDimensions } from '../src/view/camera-orbit';
import { CartoonArt } from '../src/view/cartoon-art';
import { Battlefield } from '../src/view/cartoon-battlefield';
import { createCartoonMap } from '../src/view/cartoon-map';
import { QUALITY } from '../src/view/graphics';
import { GroundDecals } from '../src/view/ground-decals';
import { gateFitWidth } from '../src/view/pipeline-assets';

// Move each base and its contents together so Structure clearances and troop spacing stay in metres.
function smallMap() {
  const map = cloneMap({ ...MAPS.default, terrain: undefined, fortifications: undefined });
  map.size.half = 125;
  map.arena.half = 18;
  map.boss.radius = 6;
  map.merchant = { x: -12, z: 0, radius: 4 };
  map.labels.boss = { x: 0, z: 9 };
  map.labels.merchant = { x: -12, z: 4 };
  map.dressing = [];
  map.minimap.arena = { x: -18, z: -18, width: 18, height: 18 };
  for (const t of map.territories) {
    const sx = Math.sign(t.base.x), sz = Math.sign(t.base.z);
    const dx = sx * 72 - t.base.x, dz = sz * 72 - t.base.z;
    for (const p of [t.base, t.regimentAnchor, t.heroSpawn, t.troopSpawn, t.rally, t.retreat,
      ...t.startingTroops, ...t.productionSpawns, ...t.debugSpawns, ...t.flagPositions,
      ...t.structures, ...t.structures.flatMap(s => s.barracksSpawns ?? []), map.labels.villages[t.site]]) {
      p.x += dx; p.z += dz;
    }
    t.base.half = 53;
    Object.assign(map.minimap.territoryRects[t.site], { xOffset: -53, zOffset: -53, width: 53, height: 53 });
    map.lanes[t.site].from = { x: t.base.x, z: t.base.z };
    map.lanes[t.site].width = 24;
    Object.assign(map.gates[t.site], { x: sx * 23, z: sz * 23 });
  }
  return map;
}

function registeredWorld(t: TestContext, name: string, map: MapDefinition) {
  t.after(registerMap(name, map));
  return createWorld({ ...defaultSettings(), map: name });
}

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
  assert.deepEqual(viewDimensions(smallMap()), {
    span: 250, minZoom: 25, initialZoom: 60, maxZoom: 110, maxZoomScale: 1, labelZoom: 100,
    near: 1, far: 1000, minShadowHalf: 45, distantAnimation: 150,
  });
  const map = smallMap();
  for (const [half, zoomScale] of [[100, 1], [125, 1], [312.5, 2.5], [625, 5]]) {
    map.size.half = half;
    const d = viewDimensions(map);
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
    quality: 'medium', orderMarkerMeshes: new Map(), proxies: { adopt() {} },
    healthBarFillMaterial: new THREE.MeshBasicMaterial(),
    makeLabel(_text: string, width: number) {
      const label = new THREE.Sprite();
      label.scale.set(width, width * 72 / 512, 1);
      return label;
    },
  });
  const shadow = (root: THREE.Group) => root.getObjectByName('shadow_disc')!.scale.toArray();
  const checkLabel = ({ model, label }: { model: THREE.Group; label: THREE.Sprite }, width: number) => {
    assert.equal(label.scale.x, width);
    const roof = new THREE.Box3().setFromObject(model).max.y;
    assert.ok(label.getWorldPosition(new THREE.Vector3()).y - label.scale.y / 2 >= roof - 1e-6);
  };
  const sites = world.structures.filter(s => s.site === 0).map(s => {
    const site = view['createStructure'](s, 1);
    const { halfWidth, halfDepth } = STRUCTURES[s.structure].footprint;
    assert.deepEqual(shadow(site.root), [halfWidth, halfDepth, 1]);
    checkLabel(site, 2 * halfWidth);
    assert.equal(site.ring.scale.x, Math.hypot(halfWidth, halfDepth));
    return site.ring.scale.x;
  });
  assert.ok(sites.length > 0);
  const claimed = view['createClaimedKeep'](world, 0, 0);
  const keep = view['createUnit'](world.units.find(u => hasUnitFlag(u.kind, 'keep'))!, world);
  const keepDefinition = unitDefinitionWithFlag('keep');
  const radius = world.balance.stats[keepDefinition.statsKey].radius;
  checkLabel(claimed, 2 * radius);
  assert.deepEqual(shadow(claimed.root), [radius, radius, 1]);
  assert.deepEqual(shadow(keep.root), shadow(claimed.root));
  assert.equal(keep.ring.scale.x, radius * (keepDefinition.model.ringScale ?? 1.55));
  assert.equal(keep.ring.scale.x, claimed.ring.scale.x);
  const gate = world.gates[0];
  const wall = view['createUnit'](world.units.find(u => u.id === gate.id)!, world, gate);
  const gateDefinition = unitDefinitionWithFlag('gate');
  const gateRadius = world.balance.stats[gateDefinition.statsKey].radius;
  assert.equal(wall.ring.scale.x, gateRadius * (gateDefinition.model.ringScale ?? 1.55));
  assert.deepEqual(shadow(wall.root), [gateFitWidth(world.map.lanes[gate.site]) / 2, gateRadius, 1]);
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
      rings: [...sites, claimed.ring.scale.x, wall.ring.scale.x],
      bloodPlane: [size.x, size.y],
    };
  } finally {
    decals.dispose();
  }
}

test('water covers the same relative horizon and both terrain materials use the selected Map', () => {
  for (const map of [smallMap(), MAPS.default]) {
    const half = map.size.half, extent = 385 * (half / 125);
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

function checkPanAndMinimap(t: TestContext, world: World, view: Battlefield) {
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
  assert.deepEqual(orders, [{ x: 0.75 * half, z: -0.5 * half }]);
}

test('Map coverage scales while troops, sites and decals retain their world sizes', async t => {
  const small = registeredWorld(t, 'view-small', smallMap());
  const wide = cloneMap({ ...MAPS.default, terrain: undefined, fortifications: undefined });
  wide.size.half *= 2;
  const worlds = [small, createWorld(), registeredWorld(t, 'view-double', wide)];
  const visuals = groundVisuals(small);
  assert.equal(visuals.markerRadii[0], 2.4);
  assert.deepEqual(visuals.bloodPlane, [1, 1]);
  for (const world of worlds) await t.test(`${2 * world.map.size.half} m across`, sub => {
    const view = cameraView(world.map), scale = world.map.size.half / 125;
    assert.deepEqual(groundVisuals(world), visuals);
    assert.equal(view.zoom, 60);
    assert.equal(view.camera.near, 1);
    assert.equal(view.camera.far, 1000 * scale);
    view.setZoom(0);
    assert.equal(view.zoom, 25);
    view.setZoom(Infinity);
    assert.equal(view.zoom, 110 * scale);
    checkPanAndMinimap(sub, world, view);
  });
});
