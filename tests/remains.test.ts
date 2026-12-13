import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { bloodSprayCount, corpseCap, corpseDarkeningAmount, corpseOpacity, corpseSinkOffset, corpsesToSinkEarly, CORPSE_SINK_DISTANCE, deathPoolColor, deathPoolScale, deathVariation, deathYaw, FRESH_BLOOD, groundStainCap, lerpYaw, OLD_BLOOD, retiringStainScale, stainToRetire } from '../src/view/remains';
import { corpseColor, prepareCorpseMaterials, setCorpseDarkening, setCorpseOpacity } from '../src/view/corpse-materials';
import { combatVfxCaps } from '../src/view/graphics';

test('hit spray is 3/6/10 droplets by tier, under the §8 blood cap', () => {
  assert.deepEqual(['low', 'medium', 'high'].map(tier => bloodSprayCount(tier as 'low')), [3, 6, 10]);
  for (const tier of ['low', 'medium', 'high'] as const) assert.ok(bloodSprayCount(tier) <= combatVfxCaps(tier).blood);
});

test('death pool grows over 2 s and reaches Old Blood by 4 s', () => {
  assert.ok(deathPoolScale(0) > 0 && deathPoolScale(0) < 0.2);
  assert.ok(deathPoolScale(1) < 1);
  assert.equal(deathPoolScale(2), 1);
  assert.equal(`#${deathPoolColor(0).getHexString()}`, FRESH_BLOOD.toLowerCase());
  assert.equal(`#${deathPoolColor(4).getHexString()}`, OLD_BLOOD.toLowerCase());
  assert.equal(`#${deathPoolColor(30).getHexString()}`, OLD_BLOOD.toLowerCase());
});

test('bodies darken from 1 s to 4 s after death', () => {
  assert.equal(corpseDarkeningAmount(0), 0);
  assert.equal(corpseDarkeningAmount(1), 0);
  assert.equal(corpseDarkeningAmount(2.5), 0.5);
  assert.equal(corpseDarkeningAmount(4), 1);
  assert.equal(corpseDarkeningAmount(25), 1);
});

test('darkened team cloth keeps 15% saturation; bodies reach Old Blood value', () => {
  const cloth = corpseColor(new THREE.Color('#3FA9F5'), 1);
  const hsl = cloth.getHSL({ h: 0, s: 0, l: 0 });
  const oldBlood = new THREE.Color(OLD_BLOOD);
  const luma = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  assert.ok(Math.abs(luma(cloth) - luma(oldBlood)) < 0.002, 'cloth ends at Old Blood luminance');
  assert.ok(hsl.s < new THREE.Color('#3FA9F5').getHSL({ h: 0, s: 0, l: 0 }).s * 0.5, `cloth saturation ${hsl.s} drops`);
  const grey = corpseColor(new THREE.Color(0.5, 0.5, 0.5), 1);
  assert.equal(grey.getHexString(), oldBlood.getHexString(), 'neutral materials become Old Blood exactly');
  assert.equal(corpseColor(new THREE.Color('#3FA9F5'), 0).getHexString(), new THREE.Color('#3FA9F5').getHexString());
});

test('bodies sink over 1.5 s and only fade once they are under the ground', () => {
  assert.equal(corpseSinkOffset(0), 0);
  assert.equal(corpseSinkOffset(1.5), CORPSE_SINK_DISTANCE);
  assert.ok(corpseSinkOffset(0.75) > 0 && corpseSinkOffset(0.75) < CORPSE_SINK_DISTANCE);
  assert.equal(corpseOpacity(0), 1);
  assert.equal(corpseOpacity(0.9), 1);
  assert.ok(corpseOpacity(1.25) > 0 && corpseOpacity(1.25) < 1);
  assert.equal(corpseOpacity(1.5), 0);
  assert.ok(corpseSinkOffset(1.0) > CORPSE_SINK_DISTANCE * 0.7, 'mostly sunk before the fade starts');
});

test('stain caps are 60/150/300 and the oldest stain retires first, shrinking without a pop', () => {
  assert.deepEqual(['low', 'medium', 'high'].map(tier => groundStainCap(tier as 'low')), [60, 150, 300]);
  assert.equal(stainToRetire([3, 1, 2], 4), -1);
  assert.equal(stainToRetire([3, 1, 2], 3), 1);
  assert.equal(stainToRetire([], 0), -1);
  assert.equal(retiringStainScale(0), 1);
  assert.ok(retiringStainScale(0.75) > 0 && retiringStainScale(0.75) < 1);
  assert.equal(retiringStainScale(1.5), 0);
});

test('bodies over the tier cap start their sink early instead of vanishing', () => {
  assert.deepEqual(['low', 'medium', 'high'].map(tier => corpseCap(tier as 'low')), [16, 32, 64]);
  assert.equal(corpsesToSinkEarly(10, 16), 0);
  assert.equal(corpsesToSinkEarly(17, 16), 1);
  assert.equal(corpsesToSinkEarly(40, 32), 8);
});

test('deaths fall along the hit direction within ±30°', () => {
  // The death clip falls backward, so the body faces back toward the attacker.
  const yaw = deathYaw(0, 1, 0);
  assert.ok(Math.abs(Math.sin(yaw) - 0) < 1e-9 && Math.abs(Math.cos(yaw) + 1) < 1e-9);
  assert.equal(deathYaw(1, 0, 0, 10), Math.atan2(-1, 0) + Math.PI / 6);
  assert.equal(deathYaw(0, 0, 0.7), 0.7, 'no direction keeps the current facing');
  for (let id = 1; id < 200; id++) assert.ok(Math.abs(deathVariation(id)) <= Math.PI / 6 + 1e-12);
  assert.ok(Math.abs(lerpYaw(3, -3, 1) - (3 + (2 * Math.PI - 6))) < 1e-9, 'turns the short way');
});

test('corpse materials are private: shared team props are cloned, living materials untouched', () => {
  const shared = new THREE.MeshStandardMaterial({ color: '#3FA9F5' }); shared.userData.sharedRuntimeMaterial = true;
  const owned = new THREE.MeshStandardMaterial({ color: '#888888' }); owned.userData.ownedRuntimeMaterial = true;
  const root = new THREE.Group(), cloth = new THREE.Mesh(new THREE.BoxGeometry(), shared), body = new THREE.Mesh(new THREE.BoxGeometry(), owned);
  root.add(cloth, body);
  const living = new THREE.Mesh(new THREE.BoxGeometry(), shared);
  const materials = prepareCorpseMaterials(root);
  assert.equal(materials.length, 2);
  assert.notEqual(cloth.material, shared, 'shared cloth is cloned for the corpse');
  assert.equal(living.material, shared);
  assert.equal(shared.userData.corpseUniforms, undefined, 'living material gets no corpse tint');
  assert.equal(body.material, owned, 'per-unit material is patched in place');
  setCorpseDarkening(materials, 0.4);
  for (const material of materials) assert.equal(material.userData.corpseUniforms.amount.value, 0.4);
});

test('mixed rigs patch only unbatched meshes, even when they share a material with a proxy', () => {
  const root = new THREE.Group();
  const shared = new THREE.MeshStandardMaterial();
  shared.userData.sharedRuntimeMaterial = true;
  const proxy = new THREE.Mesh(new THREE.BoxGeometry(), shared);
  const fallback = new THREE.Mesh(proxy.geometry, shared);
  root.add(proxy, fallback);
  const materials = prepareCorpseMaterials(root, mesh => mesh === proxy);
  assert.deepEqual(materials, [fallback.material]);
  setCorpseDarkening(materials, corpseDarkeningAmount(4));
  setCorpseOpacity(materials, corpseOpacity(1.25));
  assert.equal(fallback.material.userData.corpseUniforms.amount.value, 1);
  assert.equal(fallback.material.opacity, 0.5);
  assert.equal(fallback.material.depthWrite, false);
  assert.equal(proxy.material, shared);
  assert.equal(shared.userData.corpseUniforms, undefined);
  assert.equal(shared.transparent, false);
  assert.equal(shared.opacity, 1);
});
