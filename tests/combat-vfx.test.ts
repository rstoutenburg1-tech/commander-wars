import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import type { Effect, Unit, World } from '../src/game/core';
import { CartoonEffects, COMBAT_VFX_BATCH_COUNT, type EffectView } from '../src/view/cartoon-effects';
import { combatVfxCaps, hitIsInsideFront90, mergeMusketSmokeCards, musketSmokeGrowthScale } from '../src/view/graphics';

test('combat VFX caps match the Section 8 budgets at each quality tier', () => {
  assert.deepEqual(combatVfxCaps('low'), { embers: 100, smokeCards: 16, blood: 60, sparks: 60 });
  assert.deepEqual(combatVfxCaps('medium'), { embers: 250, smokeCards: 32, blood: 150, sparks: 150 });
  assert.deepEqual(combatVfxCaps('high'), { embers: 500, smokeCards: 64, blood: 300, sparks: 300 });
});

test('front-facing shield coverage includes the 90-degree arc and rejects flanks', () => {
  const footman = { x: 0, z: 0 };
  assert.equal(hitIsInsideFront90(footman, 0, { x: 0, z: 2 }), true);
  assert.equal(hitIsInsideFront90(footman, 0, { x: 1, z: 1 }), true);
  assert.equal(hitIsInsideFront90(footman, 0, { x: 2, z: 1 }), false);
  assert.equal(hitIsInsideFront90(footman, 0, { x: 0, z: -2 }), false);
});

test('musket smoke merges older shots into four cards per regiment', () => {
  const shots = Array.from({ length: 6 }, (_, index) => ({ team: 0, regiment: 2, x: index, z: 0, bornAt: 4 + index / 10 }));
  const cards = mergeMusketSmokeCards(shots, 4.6, 16);
  assert.equal(cards.length, 4);
  assert.deepEqual(cards.map(card => card.x), [5, 4, 3, 1]);
  assert.equal(cards[3].count, 3);
});

test('musket smoke enforces the scene-wide live card cap and expires after two seconds', () => {
  const shots = [
    { team: 0, regiment: 1, x: 0, z: 0, bornAt: 0 },
    { team: 1, regiment: 1, x: 1, z: 0, bornAt: 4 },
    { team: 2, regiment: 1, x: 2, z: 0, bornAt: 5 },
  ];
  assert.deepEqual(mergeMusketSmokeCards(shots, 5.5, 2).map(card => card.team), [2, 1]);
});

test('musket smoke grows from a small puff to 1.5 units over two seconds', () => {
  assert.equal(musketSmokeGrowthScale(0), 0.12);
  assert.ok(Math.abs(musketSmokeGrowthScale(1) - 0.81) < 1e-12);
  assert.equal(musketSmokeGrowthScale(2), 1.5);
});

test('effect draw objects stay fixed as activation effects increase', () => {
  const scene = new THREE.Scene(), renderer = new CartoonEffects(scene);
  const world = { time: 0, units: [] } as unknown as World;
  const camera = new THREE.PerspectiveCamera();
  const views = new Map<Effect, EffectView>();
  const effectMeshes = () => scene.children.filter((object): object is THREE.InstancedMesh => object instanceof THREE.InstancedMesh);
  const show = (count: number) => {
    views.clear();
    for (let index = 0; index < count; index++) {
      const effect: Effect = { x: index, z: 0, life: 0.8, duration: 1, radius: 4, color: '#65efa1', kind: 'wind' };
      views.set(effect, renderer.create(effect, world));
    }
    renderer.update(views, world, camera);
  };

  try {
    assert.equal(effectMeshes().length, COMBAT_VFX_BATCH_COUNT);
    show(1);
    const callsForOneActivation = effectMeshes().filter(mesh => mesh.count > 0).length;
    show(80);
    assert.equal(effectMeshes().length, COMBAT_VFX_BATCH_COUNT);
    assert.equal(effectMeshes().filter(mesh => mesh.count > 0).length, callsForOneActivation);
    assert.ok(effectMeshes().find(mesh => mesh.name === 'combat_vfx_sparks')!.count <= combatVfxCaps('medium').sparks);
  } finally {
    renderer.dispose();
  }
});

test('low quality stops spark instances at its live Section 8 cap', () => {
  const scene = new THREE.Scene(), renderer = new CartoonEffects(scene);
  renderer.setQuality('low');
  const world = { time: 0, units: [] } as unknown as World;
  const views = new Map<Effect, EffectView>();
  for (let index = 0; index < 20; index++) {
    const effect: Effect = { x: index, z: 0, life: 0.8, duration: 1, radius: 4, color: '#65efa1', kind: 'wind' };
    views.set(effect, renderer.create(effect, world));
  }
  renderer.update(views, world, new THREE.PerspectiveCamera());
  try {
    const sparks = scene.children.find((object): object is THREE.InstancedMesh => object instanceof THREE.InstancedMesh && object.name === 'combat_vfx_sparks');
    assert.equal(sparks?.count, 60);
  } finally {
    renderer.dispose();
  }
});

test('a musketeer volley renders no more than four smoke cards for its regiment', () => {
  const scene = new THREE.Scene(), renderer = new CartoonEffects(scene);
  const musketeer = { id: 7, team: 0, regiment: 2, kind: 'musketeer' } as Unit;
  const world = { time: 1, units: [musketeer] } as unknown as World;
  const views = new Map<Effect, EffectView>();
  for (let index = 0; index < 6; index++) {
    const effect: Effect = { x: index, z: 0, to: { x: 10, z: 1 }, life: 0.3, duration: 0.3, flightTime: 0.3,
      radius: 0.3, color: '#fff3b4', kind: 'shot', source: musketeer.id, projectileId: index + 1 };
    views.set(effect, renderer.create(effect, world));
  }
  renderer.update(views, world, new THREE.PerspectiveCamera());
  try {
    const smoke = scene.children.find((object): object is THREE.InstancedMesh => object instanceof THREE.InstancedMesh && object.name === 'combat_vfx_smoke');
    assert.equal(smoke?.count, 4);
  } finally {
    renderer.dispose();
  }
});

test('spent arrow bolts remain pooled and stop at their fixed cap', () => {
  const scene = new THREE.Scene(), renderer = new CartoonEffects(scene);
  const world = { time: 1, units: [] } as unknown as World;
  const views = new Map<Effect, EffectView>();
  for (let index = 0; index < 60; index++) {
    const flight: Effect = { x: 0, z: 0, to: { x: index + 1, z: 1 }, life: 0.5, duration: 0.5, flightTime: 0.5,
      radius: 0.3, color: '#fff3b4', kind: 'arrow', projectileId: index + 1 };
    const impact: Effect = { x: index + 1, z: 1, life: 0.18, duration: 0.18, radius: 0.65, color: '#fff3b4', kind: 'impact', projectileId: index + 1 };
    views.set(flight, renderer.create(flight, world));
    views.set(impact, renderer.create(impact, world));
  }
  renderer.update(views, world, new THREE.PerspectiveCamera());
  try {
    const bolts = scene.children.find((object): object is THREE.InstancedMesh => object instanceof THREE.InstancedMesh && object.name === 'combat_vfx_spent_bolts');
    assert.equal(bolts?.count, 48);
  } finally {
    renderer.dispose();
  }
});
