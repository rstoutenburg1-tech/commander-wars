import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { PROXY_LAYER, ProxyInstancer } from '../src/view/proxy-instancer.ts';

function makeBoxMesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  position: [number, number, number] = [0, 0, 0],
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  return mesh;
}

function assertMatrixClose(actual: THREE.Matrix4, expected: THREE.Matrix4, epsilon = 1e-6): void {
  for (let i = 0; i < 16; i++) {
    assert.ok(
      Math.abs(actual.elements[i] - expected.elements[i]) <= epsilon,
      `matrix element [${i}] mismatch: expected ${expected.elements[i]}, got ${actual.elements[i]}`,
    );
  }
}

test('ProxyInstancer batches shared geometry+material, sets PROXY_LAYER, and copies world matrices', () => {
  const scene = new THREE.Scene();
  const createdBatches: THREE.InstancedMesh[] = [];
  const instancer = new ProxyInstancer(scene, { onBatchCreated: mesh => createdBatches.push(mesh) });
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
  camera.position.set(0, 10, 20);
  camera.updateMatrixWorld(true);

  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff' });
  const parentA = new THREE.Group();
  parentA.position.set(2, 0, 3);
  const meshA = makeBoxMesh(geometry, material, [0, 1, 0]);
  parentA.add(meshA);

  const meshB = makeBoxMesh(geometry, material, [-4, 0.5, 1]);
  meshB.rotation.y = Math.PI / 4;
  scene.add(parentA, meshB);

  assert.equal(instancer.adopt(meshA), true);
  assert.equal(instancer.adopt(meshB), true);
  assert.equal(meshA.layers.isEnabled(PROXY_LAYER), true);
  assert.equal(meshA.layers.isEnabled(0), false);
  assert.equal(meshB.layers.isEnabled(PROXY_LAYER), true);
  assert.equal(meshB.layers.isEnabled(0), false);

  scene.updateMatrixWorld(true);
  instancer.sync(camera);

  const proxyGroup = scene.getObjectByName('instanced_unit_proxies');
  assert.ok(proxyGroup instanceof THREE.Group);
  assert.equal(createdBatches.length, 1);
  assert.equal(proxyGroup.children.length, 1);

  const batch = createdBatches[0];
  assert.equal(batch.count, 2);
  assert.equal(batch.visible, true);
  assert.equal(batch.frustumCulled, false);
  assert.equal(batch.castShadow, false);
  assert.equal(batch.receiveShadow, false);
  assert.equal(batch.userData.pickable, false);
  assert.equal(batch.matrixAutoUpdate, false);

  const raycaster = new THREE.Raycaster(new THREE.Vector3(2, 1, 5), new THREE.Vector3(0, 0, -1));
  assert.deepEqual(raycaster.intersectObject(batch), []);

  const matrix = new THREE.Matrix4();
  batch.getMatrixAt(0, matrix);
  assertMatrixClose(matrix, meshA.matrixWorld);
  batch.getMatrixAt(1, matrix);
  assertMatrixClose(matrix, meshB.matrixWorld);

  assert.deepEqual(instancer.stats(), { batches: 1, instances: 2, adopted: 2 });
  instancer.dispose();
});

test('ProxyInstancer rejects skinned meshes, multi-material meshes, and morph targets', () => {
  const scene = new THREE.Scene();
  const instancer = new ProxyInstancer(scene);
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial();

  const skinned = new THREE.SkinnedMesh(geometry, material);
  assert.equal(instancer.adopt(skinned), false);
  assert.equal(skinned.layers.isEnabled(0), true);
  assert.equal(skinned.layers.isEnabled(PROXY_LAYER), false);

  const multiMaterial = new THREE.Mesh(geometry, [material, material]);
  assert.equal(instancer.adopt(multiMaterial), false);
  assert.equal(multiMaterial.layers.isEnabled(0), true);

  const morphGeometry = new THREE.BoxGeometry(1, 1, 1);
  morphGeometry.morphAttributes.position = [geometry.getAttribute('position') as THREE.BufferAttribute];
  const morphMesh = new THREE.Mesh(morphGeometry, material);
  assert.equal(instancer.adopt(morphMesh), false);
  assert.equal(morphMesh.layers.isEnabled(0), true);

  assert.deepEqual(instancer.stats(), { batches: 0, instances: 0, adopted: 0 });
  instancer.dispose();
});

test('ProxyInstancer skips hidden ancestors and hides empty batches', () => {
  const scene = new THREE.Scene();
  const batches: THREE.InstancedMesh[] = [];
  const instancer = new ProxyInstancer(scene, { onBatchCreated: mesh => batches.push(mesh) });
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld(true);

  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const groupA = new THREE.Group();
  const groupB = new THREE.Group();
  const meshA = makeBoxMesh(geometry, material, [1, 0, 0]);
  const meshB = makeBoxMesh(geometry, material, [2, 0, 0]);
  groupA.add(meshA);
  groupB.add(meshB);
  scene.add(groupA, groupB);

  instancer.adopt(meshA);
  instancer.adopt(meshB);

  groupA.visible = false;
  scene.updateMatrixWorld(true);
  instancer.sync(camera);

  assert.equal(batches[0].count, 1);
  assert.equal(batches[0].visible, true);
  const m = new THREE.Matrix4();
  batches[0].getMatrixAt(0, m);
  assert.deepEqual(Array.from(m.elements), Array.from(meshB.matrixWorld.elements));

  groupB.visible = false;
  instancer.sync(camera);
  assert.equal(batches[0].count, 0);
  assert.equal(batches[0].visible, false);
  assert.deepEqual(instancer.stats(), { batches: 1, instances: 0, adopted: 2 });

  groupA.visible = true;
  groupB.visible = true;
  instancer.sync(camera);
  assert.equal(batches[0].count, 2);
  assert.equal(batches[0].visible, true);

  instancer.dispose();
});

test('ProxyInstancer updates LOD ancestors and instances only the active LOD level', () => {
  const scene = new THREE.Scene();
  const batches: THREE.InstancedMesh[] = [];
  const instancer = new ProxyInstancer(scene, { onBatchCreated: mesh => batches.push(mesh) });
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);

  const lod = new THREE.LOD();
  lod.autoUpdate = true;
  const nearGeo = new THREE.BoxGeometry(1, 1, 1);
  const farGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  const sharedMat = new THREE.MeshStandardMaterial();
  const nearMesh = new THREE.Mesh(nearGeo, sharedMat);
  const farMesh = new THREE.Mesh(farGeo, sharedMat);
  const nearLevel = new THREE.Group();
  const farLevel = new THREE.Group();
  nearLevel.add(nearMesh);
  farLevel.add(farMesh);
  lod.addLevel(nearLevel, 0);
  lod.addLevel(farLevel, 50);
  scene.add(lod);

  instancer.adopt(nearMesh);
  instancer.adopt(farMesh);

  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld(true);
  scene.updateMatrixWorld(true);
  instancer.sync(camera);

  assert.equal(batches.length, 2);
  const nearBatch = batches.find(b => b.geometry === nearGeo)!;
  const farBatch = batches.find(b => b.geometry === farGeo)!;
  assert.equal(nearBatch.count, 1);
  assert.equal(nearBatch.visible, true);
  assert.equal(farBatch.count, 0);
  assert.equal(farBatch.visible, false);

  camera.position.set(0, 0, 80);
  camera.updateMatrixWorld(true);
  instancer.sync(camera);

  assert.equal(nearBatch.count, 0);
  assert.equal(nearBatch.visible, false);
  assert.equal(farBatch.count, 1);
  assert.equal(farBatch.visible, true);

  instancer.dispose();
});

test('ProxyInstancer writes proxyColor to instanceColor and re-reads mutations every sync', () => {
  const scene = new THREE.Scene();
  const batches: THREE.InstancedMesh[] = [];
  const instancer = new ProxyInstancer(scene, { onBatchCreated: mesh => batches.push(mesh) });
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld(true);

  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const tinted = new THREE.Mesh(geometry, material);
  tinted.userData.proxyColor = new THREE.Color('#ff0000');
  const plain = new THREE.Mesh(geometry, material);
  scene.add(tinted, plain);

  instancer.adopt(tinted);
  instancer.adopt(plain);
  scene.updateMatrixWorld(true);
  instancer.sync(camera);

  const readColor = new THREE.Color();
  const red = new THREE.Color('#ff0000');
  const white = new THREE.Color('#ffffff');
  batches[0].getColorAt(0, readColor);
  assert.ok(Math.abs(readColor.r - red.r) < 1e-5 && Math.abs(readColor.g - red.g) < 1e-5 && Math.abs(readColor.b - red.b) < 1e-5);
  batches[0].getColorAt(1, readColor);
  assert.ok(Math.abs(readColor.r - white.r) < 1e-5 && Math.abs(readColor.g - white.g) < 1e-5 && Math.abs(readColor.b - white.b) < 1e-5);

  (tinted.userData.proxyColor as THREE.Color).set('#00ff00');
  instancer.sync(camera);
  const green = new THREE.Color('#00ff00');
  batches[0].getColorAt(0, readColor);
  assert.ok(Math.abs(readColor.r - green.r) < 1e-5 && Math.abs(readColor.g - green.g) < 1e-5 && Math.abs(readColor.b - green.b) < 1e-5);

  instancer.dispose();
});

test('ProxyInstancer forgets detached roots and release restores layer and clones tinted materials', () => {
  const scene = new THREE.Scene();
  const batches: THREE.InstancedMesh[] = [];
  const instancer = new ProxyInstancer(scene, { onBatchCreated: mesh => batches.push(mesh) });
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld(true);

  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const sharedTintedMat = new THREE.MeshStandardMaterial({ color: '#ffffff' });
  sharedTintedMat.userData.sharedRuntimeMaterial = true;
  const onBeforeCompile: THREE.Material['onBeforeCompile'] = () => {};
  const customProgramCacheKey = () => 'custom-shared-key-v1';
  sharedTintedMat.onBeforeCompile = onBeforeCompile;
  sharedTintedMat.customProgramCacheKey = customProgramCacheKey;

  const sharedUntintedMat = new THREE.MeshStandardMaterial({ color: '#cccccc' });
  sharedUntintedMat.userData.sharedRuntimeMaterial = true;

  const root = new THREE.Group();
  const tintedMesh = new THREE.Mesh(geometry, sharedTintedMat);
  tintedMesh.userData.proxyColor = new THREE.Color('#3FA9F5');
  const untintedMesh = new THREE.Mesh(geometry, sharedUntintedMat);
  const detachedMesh = new THREE.Mesh(geometry, sharedUntintedMat);
  const detachedRoot = new THREE.Group();
  detachedRoot.add(detachedMesh);
  root.add(tintedMesh, untintedMesh);
  scene.add(root, detachedRoot);

  instancer.adopt(tintedMesh);
  instancer.adopt(untintedMesh);
  instancer.adopt(detachedMesh);
  scene.updateMatrixWorld(true);
  instancer.sync(camera);
  assert.equal(instancer.stats().adopted, 3);

  detachedRoot.removeFromParent();
  instancer.sync(camera);
  assert.equal(instancer.stats().adopted, 2);
  assert.equal(instancer.stats().instances, 2);

  instancer.releaseAll(root);
  assert.equal(instancer.stats().adopted, 0);
  assert.equal(tintedMesh.layers.isEnabled(0), true);
  assert.equal(tintedMesh.layers.isEnabled(PROXY_LAYER), false);
  assert.equal(untintedMesh.layers.isEnabled(0), true);
  assert.equal(untintedMesh.layers.isEnabled(PROXY_LAYER), false);

  assert.equal(untintedMesh.material, sharedUntintedMat);
  assert.notEqual(tintedMesh.material, sharedTintedMat);
  const releasedMaterial = tintedMesh.material as THREE.MeshStandardMaterial;
  assert.equal(releasedMaterial.onBeforeCompile, onBeforeCompile);
  assert.equal(releasedMaterial.customProgramCacheKey, customProgramCacheKey);
  assert.equal(releasedMaterial.userData.ownedRuntimeMaterial, true);
  assert.equal(releasedMaterial.userData.sharedRuntimeMaterial, false);
  const expectedColor = new THREE.Color('#ffffff').multiply(new THREE.Color('#3FA9F5'));
  assert.ok(Math.abs(releasedMaterial.color.r - expectedColor.r) < 1e-5);
  assert.ok(Math.abs(releasedMaterial.color.g - expectedColor.g) < 1e-5);
  assert.ok(Math.abs(releasedMaterial.color.b - expectedColor.b) < 1e-5);

  instancer.sync(camera);
  assert.equal(instancer.stats().instances, 0);
  for (const batch of batches) assert.equal(batch.visible, false);

  instancer.dispose();
});

test('ProxyInstancer grows batch capacity past 64 and preserves instances', () => {
  const scene = new THREE.Scene();
  const created: THREE.InstancedMesh[] = [];
  const instancer = new ProxyInstancer(scene, { onBatchCreated: mesh => created.push(mesh) });
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
  camera.position.set(0, 0, 50);
  camera.updateMatrixWorld(true);

  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const meshes: THREE.Mesh[] = [];
  for (let i = 0; i < 70; i++) {
    const mesh = makeBoxMesh(geometry, material, [i, 0, 0]);
    mesh.userData.proxyColor = new THREE.Color().setRGB(i / 70, 0.5, 0.25);
    meshes.push(mesh);
    scene.add(mesh);
    instancer.adopt(mesh);
  }

  scene.updateMatrixWorld(true);
  instancer.sync(camera);

  const proxyGroup = scene.getObjectByName('instanced_unit_proxies') as THREE.Group;
  assert.equal(proxyGroup.children.length, 1);
  assert.equal(created.length, 2);
  const activeBatch = proxyGroup.children[0] as THREE.InstancedMesh;
  assert.equal(activeBatch.count, 70);
  assert.equal(activeBatch.visible, true);
  assert.deepEqual(instancer.stats(), { batches: 1, instances: 70, adopted: 70 });

  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  for (let i = 0; i < 70; i++) {
    activeBatch.getMatrixAt(i, matrix);
    assert.deepEqual(Array.from(matrix.elements), Array.from(meshes[i].matrixWorld.elements));
    activeBatch.getColorAt(i, color);
    const expected = meshes[i].userData.proxyColor as THREE.Color;
    assert.ok(Math.abs(color.r - expected.r) < 1e-5);
  }

  instancer.dispose();
});

test('ProxyInstancer chains scene.onBeforeRender and restores it on dispose without disposing shared assets', () => {
  const scene = new THREE.Scene();
  let previousCalls = 0;
  const previousHook: THREE.Object3D['onBeforeRender'] = () => { previousCalls++; };
  scene.onBeforeRender = previousHook;

  const instancer = new ProxyInstancer(scene);
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  let geometryDisposed = false;
  let materialDisposed = false;
  geometry.addEventListener('dispose', () => { geometryDisposed = true; });
  material.addEventListener('dispose', () => { materialDisposed = true; });

  const mesh = makeBoxMesh(geometry, material, [3, 0, 0]);
  scene.add(mesh);
  instancer.adopt(mesh);
  scene.updateMatrixWorld(true);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld(true);

  (scene.onBeforeRender as (...args: unknown[]) => void)(null, scene, camera, null);
  assert.equal(previousCalls, 1);
  assert.equal(instancer.stats().instances, 1);

  instancer.dispose();
  assert.equal(scene.onBeforeRender, previousHook);
  assert.equal(scene.getObjectByName('instanced_unit_proxies'), undefined);
  assert.equal(geometryDisposed, false);
  assert.equal(materialDisposed, false);
});
