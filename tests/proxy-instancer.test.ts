import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { PipelineBodyLod } from '../src/view/cartoon-models.ts';
import { pipelineTeamMaskShaderSnippet } from '../src/view/pipeline-assets.ts';
import { PROXY_LAYER, ProxyInstancer, writeSkinnedInstance } from '../src/view/proxy-instancer.ts';
import { CORPSE_FRAGMENT, prepareCorpseMaterials } from '../src/view/corpse-materials.ts';
import { corpseDarkeningAmount, corpseOpacity } from '../src/view/remains.ts';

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

function findSkinnedBatch(batches: THREE.InstancedMesh[], sourceGeometry: THREE.BufferGeometry): THREE.InstancedMesh | undefined {
  const position = sourceGeometry.getAttribute('position');
  return batches.find(b => b.geometry !== sourceGeometry && b.geometry.getAttribute('position') === position);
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

function makeSkinnedGeometry(boneCount = 2): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(1, 2, 1);
  const count = geometry.getAttribute('position').count;
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    skinIndices[i * 4] = 0;
    skinIndices[i * 4 + 1] = boneCount > 1 ? 1 : 0;
    skinWeights[i * 4] = 0.75;
    skinWeights[i * 4 + 1] = 0.25;
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  return geometry;
}

function makeSkinnedRig(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  boneCount = 2,
  batchKey?: string,
): { root: THREE.Group; mesh: THREE.SkinnedMesh; bones: THREE.Bone[] } {
  const root = new THREE.Group();
  const bones: THREE.Bone[] = [];
  for (let i = 0; i < boneCount; i++) {
    const bone = new THREE.Bone();
    bone.name = `bone_${i}`;
    bone.position.y = i;
    if (i === 0) root.add(bone);
    else bones[i - 1].add(bone);
    bones.push(bone);
  }
  const mesh = new THREE.SkinnedMesh(geometry, material);
  root.add(mesh);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  mesh.bind(skeleton, new THREE.Matrix4().makeTranslation(0, 0.5, 0));
  if (batchKey !== undefined) mesh.userData.proxyBatchKey = batchKey;
  return { root, mesh, bones };
}

function compileFakeShader(material: THREE.Material) {
  const shader = {
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
  } as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

function compileFakeDepthShader(material: THREE.Material) {
  const shader = {
    vertexShader: THREE.ShaderLib.depth.vertexShader,
    fragmentShader: THREE.ShaderLib.depth.fragmentShader,
    uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.depth.uniforms),
  } as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

test('rigid props share a batch across teams, keeping mask colour and corpse tint per slot', () => {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const batches: THREE.InstancedMesh[] = [];
  const proxies = new ProxyInstancer(scene, { onBatchCreated: mesh => batches.push(mesh) });
  const geometry = new THREE.BoxGeometry();
  function prop(geo: THREE.BufferGeometry, team: string) {
    const material = new THREE.MeshStandardMaterial();
    material.userData.sharedRuntimeMaterial = true;
    material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uTeamCloth;')
        .replace('#include <map_fragment>', pipelineTeamMaskShaderSnippet());
    };
    const mesh = new THREE.Mesh(geo, material);
    mesh.userData.instanceProxy = true;
    mesh.userData.proxyTeamCloth = new THREE.Color(team);
    scene.add(mesh);
    proxies.adopt(mesh);
    return mesh;
  }
  const red = prop(geometry, '#ff0000'), blue = prop(geometry, '#0000ff');
  prop(new THREE.BoxGeometry(), '#ff0000');
  const source = red.material;
  const appearance = { darkening: 0.5, opacity: 1 };
  assert.deepEqual(prepareCorpseMaterials(red, mesh => proxies.markCorpse(mesh, appearance)), []);
  assert.equal(red.material, source);
  assert.equal(source.userData.corpseUniforms, undefined);
  proxies.sync(camera);
  assert.equal(batches.length, 2);
  const batch = batches[0];
  assert.equal(batch.count, 2);
  assert.equal(geometry.getAttribute('proxyCorpse'), undefined);
  const cloth = batch.geometry.getAttribute('proxyTeamCloth');
  assert.deepEqual(Array.from(cloth.array.slice(0, 6)), [1, 0, 0, 0, 0, 1]);
  const state = batch.geometry.getAttribute('proxyCorpse');
  assert.deepEqual(Array.from(state.array.slice(0, 4)), [0.5, 1, 0, 1]);
  const shader = compileFakeShader(batch.material as THREE.Material);
  assert.match(shader.fragmentShader, /#define uTeamCloth vProxyTeamCloth/);
  assert.ok(shader.fragmentShader.includes(CORPSE_FRAGMENT));
  appearance.opacity = 0.25;
  proxies.sync(camera);
  assert.equal(batch.count, 1);
  assert.equal(state.getX(0), 0, 'the living unit takes the vacated slot without its tint');
  assert.equal(cloth.getZ(0), 1);
  assert.equal(batches[2].geometry.getAttribute('proxyCorpse').getY(0), 0.25);
  assert.equal(blue.material.transparent, false);
  proxies.dispose();
});

test('skinned corpses stay opaque through the sink, then share one fade batch with current bones', () => {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const batches: THREE.InstancedMesh[] = [];
  const proxies = new ProxyInstancer(scene, { onBatchCreated: mesh => batches.push(mesh) });
  const geo = makeSkinnedGeometry();
  const rigs = Array.from({ length: 3 }, () => makeSkinnedRig(geo, new THREE.MeshStandardMaterial(), 2, 'body'));
  for (const rig of rigs) { scene.add(rig.root); proxies.adopt(rig.mesh); }
  const first = { darkening: corpseDarkeningAmount(4), opacity: corpseOpacity(1) };
  const second = { darkening: corpseDarkeningAmount(2.5), opacity: 1 };
  proxies.markCorpse(rigs[0].mesh, first);
  proxies.markCorpse(rigs[1].mesh, second);
  scene.updateMatrixWorld(true);
  proxies.sync(camera);
  assert.equal(batches.length, 1);
  const opaque = batches[0];
  assert.equal(opaque.count, 3);
  const data = opaque.geometry.getAttribute('proxyCorpse');
  assert.deepEqual(Array.from(data.array.slice(0, 6)), [1, 1, 0.5, 1, 0, 1]);
  first.opacity = corpseOpacity(1.25);
  second.opacity = corpseOpacity(1.125);
  rigs[0].bones[1].rotation.x = 1.2;
  scene.updateMatrixWorld(true);
  proxies.sync(camera);
  assert.equal(batches.length, 2);
  const fade = batches[1];
  assert.equal(opaque.count, 1);
  assert.equal(data.getX(0), 0);
  assert.equal((opaque.material as THREE.Material).depthWrite, true);
  assert.equal(fade.count, 2);
  const material = fade.material as THREE.Material;
  assert.equal(material.transparent, true);
  assert.equal(material.depthWrite, false);
  assert.deepEqual(Array.from(fade.geometry.getAttribute('proxyCorpse').array.slice(0, 4)), [1, 0.5, 0.5, second.opacity]);
  const shader = compileFakeShader(material);
  assert.ok(shader.fragmentShader.includes(CORPSE_FRAGMENT));
  assert.match(shader.fragmentShader, /diffuseColor.a \*= vProxyCorpse.y/);
  const bones = shader.uniforms.proxyBoneTexture.value.image.data as Float32Array;
  assert.deepEqual(bones.slice(0, 32), rigs[0].mesh.skeleton.boneMatrices);
  scene.remove(rigs[0].root, rigs[1].root);
  proxies.sync(camera);
  assert.equal(fade.visible, false);
  assert.equal(proxies.stats().adopted, 1);
  proxies.dispose();
});

test('ProxyInstancer computes a missing skinned bounding sphere on adoption and preserves an existing sphere', () => {
  const scene = new THREE.Scene();
  const instancer = new ProxyInstancer(scene);

  const expectedRig = makeSkinnedRig(makeSkinnedGeometry(2), new THREE.MeshStandardMaterial(), 2, 'footman|lod0');
  expectedRig.mesh.computeBoundingSphere();
  const expectedRadius = expectedRig.mesh.boundingSphere!.radius;

  const rig = makeSkinnedRig(makeSkinnedGeometry(2), new THREE.MeshStandardMaterial(), 2, 'footman|lod0');
  scene.add(rig.root);
  assert.equal(rig.mesh.boundingSphere, null);
  assert.equal(instancer.adopt(rig.mesh), true);
  assert.ok(rig.mesh.boundingSphere);
  assert.equal(rig.mesh.boundingSphere.radius, expectedRadius);

  const existingRig = makeSkinnedRig(makeSkinnedGeometry(2), new THREE.MeshStandardMaterial(), 2, 'footman|lod0');
  const existingSphere = new THREE.Sphere(new THREE.Vector3(1, 2, 3), 0.4);
  existingRig.mesh.boundingSphere = existingSphere;
  scene.add(existingRig.root);
  assert.equal(instancer.adopt(existingRig.mesh), true);
  assert.equal(existingRig.mesh.boundingSphere, existingSphere);

  instancer.dispose();
});

test('ProxyInstancer adopts skinned meshes only with proxyBatchKey + skinIndex/skinWeight and batches clones', () => {
  const scene = new THREE.Scene();
  const batches: THREE.InstancedMesh[] = [];
  const instancer = new ProxyInstancer(scene, { onBatchCreated: mesh => batches.push(mesh) });
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
  camera.position.set(0, 0, 15);
  camera.updateMatrixWorld(true);

  const sharedGeo = makeSkinnedGeometry(2);
  const noSkinGeo = new THREE.BoxGeometry(1, 1, 1);

  const missingKey = makeSkinnedRig(sharedGeo, new THREE.MeshStandardMaterial(), 2);
  assert.equal(instancer.adopt(missingKey.mesh), false);
  assert.equal(missingKey.mesh.layers.isEnabled(0), true);

  const emptyKey = makeSkinnedRig(sharedGeo, new THREE.MeshStandardMaterial(), 2, '');
  assert.equal(instancer.adopt(emptyKey.mesh), false);

  const basicMat = makeSkinnedRig(sharedGeo, new THREE.MeshBasicMaterial(), 2, 'footman|lod0');
  assert.equal(instancer.adopt(basicMat.mesh), false);

  const multiMat = makeSkinnedRig(
    sharedGeo,
    [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()] as unknown as THREE.Material,
    2,
    'footman|lod0',
  );
  assert.equal(instancer.adopt(multiMat.mesh), false);

  const noSkinAttrs = makeSkinnedRig(noSkinGeo, new THREE.MeshStandardMaterial(), 2, 'footman|lod0');
  assert.equal(instancer.adopt(noSkinAttrs.mesh), false);

  const morphGeo = makeSkinnedGeometry(2);
  morphGeo.morphAttributes.position = [morphGeo.getAttribute('position') as THREE.BufferAttribute];
  const morphRig = makeSkinnedRig(morphGeo, new THREE.MeshStandardMaterial(), 2, 'footman|lod0');
  assert.equal(instancer.adopt(morphRig.mesh), false);

  const unitA = makeSkinnedRig(sharedGeo, new THREE.MeshStandardMaterial(), 2, 'footman|lod0');
  const unitB = makeSkinnedRig(sharedGeo, new THREE.MeshStandardMaterial(), 2, 'footman|lod0');
  unitA.root.position.set(2, 0, 0);
  unitB.root.position.set(-3, 0, 1);
  scene.add(unitA.root, unitB.root);

  assert.equal(instancer.adopt(unitA.mesh), true);
  assert.equal(instancer.adopt(unitB.mesh), true);
  assert.equal(unitA.mesh.layers.isEnabled(PROXY_LAYER), true);
  assert.equal(unitA.mesh.layers.isEnabled(0), false);
  assert.equal(unitB.mesh.layers.isEnabled(PROXY_LAYER), true);
  assert.equal(unitB.mesh.layers.isEnabled(0), false);

  scene.updateMatrixWorld(true);
  instancer.sync(camera);

  assert.equal(batches.length, 1);
  assert.equal(batches[0].count, 2);
  assert.equal(batches[0].visible, true);
  assert.equal(batches[0].instanceColor, null);
  assert.deepEqual(instancer.stats(), { batches: 1, instances: 2, adopted: 2 });

  instancer.dispose();
});

test('ProxyInstancer writes bone rows, matrixWorld * bindMatrixInverse, proxyTeamCloth, and proxyEmissive', () => {
  const scene = new THREE.Scene();
  const batches: THREE.InstancedMesh[] = [];
  const instancer = new ProxyInstancer(scene, { onBatchCreated: mesh => batches.push(mesh) });
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
  camera.position.set(0, 0, 15);
  camera.updateMatrixWorld(true);

  const geo = makeSkinnedGeometry(2);
  const matA = new THREE.MeshStandardMaterial({ color: '#ffffff' });
  matA.emissive.set('#3d6b45');
  matA.emissiveIntensity = 0.22;
  const matB = new THREE.MeshStandardMaterial({ color: '#ffffff' });
  matB.emissive.set('#ff8800');
  matB.emissiveIntensity = 0.5;

  const rigA = makeSkinnedRig(geo, matA, 2, 'footman|lod0');
  rigA.root.position.set(4, 1, -2);
  rigA.root.rotation.y = 0.35;
  rigA.bones[1].rotation.z = 0.4;
  rigA.mesh.userData.proxyTeamCloth = new THREE.Color('#3FA9F5');

  const rigB = makeSkinnedRig(geo, matB, 2, 'footman|lod0');
  rigB.root.position.set(-2, 0, 3);
  rigB.bones[0].position.x = 0.25;
  rigB.bones[1].rotation.x = -0.6;

  scene.add(rigA.root, rigB.root);
  instancer.adopt(rigA.mesh);
  instancer.adopt(rigB.mesh);

  scene.updateMatrixWorld(true);
  instancer.sync(camera);

  const batch = batches[0];
  const variant = batch.material as THREE.MeshStandardMaterial;
  assert.equal(variant.userData.sharedRuntimeMaterial, true);
  assert.equal(variant.emissive.getHex(), 0x000000);
  assert.equal(variant.emissiveIntensity, 1);

  const shader = compileFakeShader(variant);
  const boneTex = shader.uniforms.proxyBoneTexture.value as THREE.DataTexture;
  assert.ok(boneTex instanceof THREE.DataTexture);
  assert.equal(boneTex.image.width, 8);
  assert.equal(boneTex.image.height, 64);
  const boneData = boneTex.image.data as Float32Array;
  const rowStride = 2 * 16;
  for (let i = 0; i < rowStride; i++) {
    assert.ok(Math.abs(boneData[i] - rigA.mesh.skeleton.boneMatrices[i]) <= 1e-6);
    assert.ok(Math.abs(boneData[rowStride + i] - rigB.mesh.skeleton.boneMatrices[i]) <= 1e-6);
  }

  const actualMatrix = new THREE.Matrix4();
  const expectedA = new THREE.Matrix4().multiplyMatrices(rigA.mesh.matrixWorld, rigA.mesh.bindMatrixInverse);
  const expectedB = new THREE.Matrix4().multiplyMatrices(rigB.mesh.matrixWorld, rigB.mesh.bindMatrixInverse);
  batch.getMatrixAt(0, actualMatrix);
  assertMatrixClose(actualMatrix, expectedA, 1e-6);
  batch.getMatrixAt(1, actualMatrix);
  assertMatrixClose(actualMatrix, expectedB, 1e-6);

  const teamClothAttr = batch.geometry.getAttribute('proxyTeamCloth') as THREE.InstancedBufferAttribute;
  const emissiveAttr = batch.geometry.getAttribute('proxyEmissive') as THREE.InstancedBufferAttribute;
  const clothA = rigA.mesh.userData.proxyTeamCloth as THREE.Color;
  assert.ok(Math.abs(teamClothAttr.getX(0) - clothA.r) <= 1e-6);
  assert.ok(Math.abs(teamClothAttr.getY(0) - clothA.g) <= 1e-6);
  assert.ok(Math.abs(teamClothAttr.getZ(0) - clothA.b) <= 1e-6);
  assert.ok(Math.abs(teamClothAttr.getX(1) - 1) <= 1e-6);
  assert.ok(Math.abs(teamClothAttr.getY(1) - 1) <= 1e-6);
  assert.ok(Math.abs(teamClothAttr.getZ(1) - 1) <= 1e-6);

  assert.ok(Math.abs(emissiveAttr.getX(0) - matA.emissive.r * matA.emissiveIntensity) <= 1e-6);
  assert.ok(Math.abs(emissiveAttr.getY(0) - matA.emissive.g * matA.emissiveIntensity) <= 1e-6);
  assert.ok(Math.abs(emissiveAttr.getZ(0) - matA.emissive.b * matA.emissiveIntensity) <= 1e-6);
  assert.ok(Math.abs(emissiveAttr.getX(1) - matB.emissive.r * matB.emissiveIntensity) <= 1e-6);
  assert.ok(Math.abs(emissiveAttr.getY(1) - matB.emissive.g * matB.emissiveIntensity) <= 1e-6);
  assert.ok(Math.abs(emissiveAttr.getZ(1) - matB.emissive.b * matB.emissiveIntensity) <= 1e-6);

  // Direct pure-helper check without WebGL.
  const directTarget = {
    mesh: new THREE.InstancedMesh(geo, matA, 2),
    boneCount: 2,
    boneData: new Float32Array(2 * rowStride),
    teamClothAttr: new THREE.InstancedBufferAttribute(new Float32Array(6), 3),
    emissiveAttr: new THREE.InstancedBufferAttribute(new Float32Array(6), 3),
  };
  writeSkinnedInstance(directTarget, 1, rigA.mesh, new THREE.Matrix4());
  directTarget.mesh.getMatrixAt(1, actualMatrix);
  assertMatrixClose(actualMatrix, expectedA, 1e-6);
  for (let i = 0; i < rowStride; i++) {
    assert.ok(Math.abs(directTarget.boneData[rowStride + i] - rigA.mesh.skeleton.boneMatrices[i]) <= 1e-6);
  }
  assert.ok(Math.abs(directTarget.teamClothAttr.getX(1) - clothA.r) <= 1e-6);
  assert.ok(Math.abs(directTarget.emissiveAttr.getX(1) - matA.emissive.r * matA.emissiveIntensity) <= 1e-6);

  instancer.dispose();
});

test('ProxyInstancer updates proxyLod before checking visibility for skinned meshes', () => {
  const scene = new THREE.Scene();
  const batches: THREE.InstancedMesh[] = [];
  const instancer = new ProxyInstancer(scene, { onBatchCreated: mesh => batches.push(mesh) });
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);

  const geo0 = makeSkinnedGeometry(2);
  const geo1 = makeSkinnedGeometry(2);
  const geo2 = makeSkinnedGeometry(2);
  const rig0 = makeSkinnedRig(geo0, new THREE.MeshStandardMaterial(), 2, 'footman|lod0');
  const rig1 = makeSkinnedRig(geo1, new THREE.MeshStandardMaterial(), 2, 'footman|lod1');
  const rig2 = makeSkinnedRig(geo2, new THREE.MeshStandardMaterial(), 2, 'footman|lod2');
  const bodyLod = new PipelineBodyLod([rig0.mesh, rig1.mesh, rig2.mesh]);
  for (const mesh of [rig0.mesh, rig1.mesh, rig2.mesh]) mesh.userData.proxyLod = bodyLod;

  const unitRoot = new THREE.Group();
  unitRoot.add(bodyLod, rig0.root, rig1.root, rig2.root);
  scene.add(unitRoot);

  instancer.adopt(rig0.mesh);
  instancer.adopt(rig1.mesh);
  instancer.adopt(rig2.mesh);

  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld(true);
  scene.updateMatrixWorld(true);
  instancer.sync(camera);

  const b0 = findSkinnedBatch(batches, geo0)!;
  const b1 = findSkinnedBatch(batches, geo1)!;
  const b2 = findSkinnedBatch(batches, geo2)!;
  assert.equal(b0.count, 1);
  assert.equal(b1.count, 0);
  assert.equal(b2.count, 0);

  camera.position.set(0, 0, 80);
  camera.updateMatrixWorld(true);
  instancer.sync(camera);
  assert.equal(b0.count, 0);
  assert.equal(b1.count, 1);
  assert.equal(b2.count, 0);

  instancer.dispose();
});

test('ProxyInstancer toggles skinned instancing via setSkinnedEnabled and releases without mutating material', () => {
  const scene = new THREE.Scene();
  const batches: THREE.InstancedMesh[] = [];
  const instancer = new ProxyInstancer(scene, { onBatchCreated: mesh => batches.push(mesh) });
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld(true);

  const geo = makeSkinnedGeometry(2);
  const ownedMat = new THREE.MeshStandardMaterial({ color: '#ffffff' });
  const rig = makeSkinnedRig(geo, ownedMat, 2, 'horse|Horse');
  scene.add(rig.root);

  instancer.adopt(rig.mesh);
  scene.updateMatrixWorld(true);
  instancer.sync(camera);
  assert.equal(rig.mesh.layers.isEnabled(PROXY_LAYER), true);
  assert.equal(instancer.stats().instances, 1);

  instancer.setSkinnedEnabled(false);
  assert.equal(rig.mesh.layers.isEnabled(0), true);
  assert.equal(rig.mesh.layers.isEnabled(PROXY_LAYER), false);
  instancer.sync(camera);
  assert.equal(instancer.stats().instances, 0);
  assert.equal(batches[0].visible, false);

  const lateRig = makeSkinnedRig(geo, new THREE.MeshStandardMaterial(), 2, 'horse|Horse');
  scene.add(lateRig.root);
  instancer.adopt(lateRig.mesh);
  assert.equal(lateRig.mesh.layers.isEnabled(0), true);
  assert.equal(lateRig.mesh.layers.isEnabled(PROXY_LAYER), false);

  instancer.setSkinnedEnabled(true);
  assert.equal(rig.mesh.layers.isEnabled(PROXY_LAYER), true);
  assert.equal(lateRig.mesh.layers.isEnabled(PROXY_LAYER), true);
  scene.updateMatrixWorld(true);
  instancer.sync(camera);
  assert.equal(instancer.stats().instances, 2);

  instancer.release(rig.mesh);
  assert.equal(rig.mesh.layers.isEnabled(0), true);
  assert.equal(rig.mesh.layers.isEnabled(PROXY_LAYER), false);
  assert.equal(rig.mesh.material, ownedMat);
  instancer.sync(camera);
  assert.equal(instancer.stats().instances, 1);

  instancer.dispose();
});

test('ProxyInstancer grows skinned batch capacity past 64 and preserves bone rows', () => {
  const scene = new THREE.Scene();
  const created: THREE.InstancedMesh[] = [];
  const instancer = new ProxyInstancer(scene, { onBatchCreated: mesh => created.push(mesh) });
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
  camera.position.set(0, 0, 50);
  camera.updateMatrixWorld(true);

  const geo = makeSkinnedGeometry(2);
  const rigs: ReturnType<typeof makeSkinnedRig>[] = [];
  for (let i = 0; i < 70; i++) {
    const mat = new THREE.MeshStandardMaterial({ color: '#ffffff' });
    mat.emissive.setRGB(i / 70, 0.1, 0.2);
    const rig = makeSkinnedRig(geo, mat, 2, 'footman|lod0');
    rig.root.position.set(i, 0, 0);
    rig.bones[1].rotation.z = (i + 1) * 0.02;
    rig.mesh.userData.proxyTeamCloth = new THREE.Color().setRGB(0.2, i / 70, 0.8);
    rigs.push(rig);
    scene.add(rig.root);
    instancer.adopt(rig.mesh);
    instancer.markCorpse(rig.mesh, { darkening: i / 128, opacity: 1 });
  }

  scene.updateMatrixWorld(true);
  instancer.sync(camera);

  assert.equal(created.length, 2);
  const activeBatch = created[1];
  assert.equal(activeBatch.count, 70);
  assert.equal(activeBatch.visible, true);

  const shader = compileFakeShader(activeBatch.material as THREE.MeshStandardMaterial);
  const boneTex = shader.uniforms.proxyBoneTexture.value as THREE.DataTexture;
  assert.equal(boneTex.image.height, 128);
  const boneData = boneTex.image.data as Float32Array;
  const rowStride = 2 * 16;
  const matrix = new THREE.Matrix4();
  const expected = new THREE.Matrix4();

  for (let i = 0; i < 70; i++) {
    activeBatch.getMatrixAt(i, matrix);
    assert.equal(activeBatch.geometry.getAttribute('proxyCorpse').getX(i), i / 128);
    expected.multiplyMatrices(rigs[i].mesh.matrixWorld, rigs[i].mesh.bindMatrixInverse);
    assertMatrixClose(matrix, expected, 1e-6);
    for (let j = 0; j < rowStride; j++) {
      assert.ok(Math.abs(boneData[i * rowStride + j] - rigs[i].mesh.skeleton.boneMatrices[j]) <= 1e-6);
    }
  }

  instancer.dispose();
});

test('ProxyInstancer patches skinned variant shader for team mask and plain materials', () => {
  const scene = new THREE.Scene();
  const batches: THREE.InstancedMesh[] = [];
  const instancer = new ProxyInstancer(scene, { onBatchCreated: mesh => batches.push(mesh) });
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
  camera.updateMatrixWorld(true);

  const maskedGeo = makeSkinnedGeometry(2);
  const maskedMat = new THREE.MeshStandardMaterial({ color: '#ffffff' });
  const maskTex = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1);
  maskedMat.onBeforeCompile = shader => {
    shader.uniforms.uTeamMask = { value: maskTex };
    shader.uniforms.uTeamCloth = { value: new THREE.Color('#3FA9F5') };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uTeamMask;\nuniform vec3 uTeamCloth;')
      .replace('#include <map_fragment>', pipelineTeamMaskShaderSnippet());
  };
  maskedMat.customProgramCacheKey = () => 'pipeline-team-mask-v1';

  const maskedRig = makeSkinnedRig(maskedGeo, maskedMat, 2, 'footman|lod0');
  const plainGeo = makeSkinnedGeometry(2);
  const plainRig = makeSkinnedRig(plainGeo, new THREE.MeshStandardMaterial({ color: '#ffffff' }), 2, 'horse|Horse');
  scene.add(maskedRig.root, plainRig.root);

  instancer.adopt(maskedRig.mesh);
  instancer.adopt(plainRig.mesh);
  scene.updateMatrixWorld(true);
  instancer.sync(camera);

  const maskedBatch = findSkinnedBatch(batches, maskedGeo)!;
  const maskedVariant = maskedBatch.material as THREE.MeshStandardMaterial;
  assert.match(maskedVariant.customProgramCacheKey(), /pipeline-team-mask-v1\|proxy-skinned-v1/);

  const maskedShader = compileFakeShader(maskedVariant);
  assert.match(maskedShader.vertexShader, /proxyBone\(/);
  assert.match(maskedShader.vertexShader, /gl_InstanceID/);
  assert.match(maskedShader.vertexShader, /transformed = \(proxySkin \* vec4\(transformed, 1\.0\)\)\.xyz;/);
  assert.match(maskedShader.fragmentShader, /#define uTeamCloth vProxyTeamCloth/);
  assert.doesNotMatch(maskedShader.fragmentShader, /uniform vec3 uTeamCloth;/);
  assert.match(maskedShader.fragmentShader, /totalEmissiveRadiance \+= vProxyEmissive;/);

  const plainBatch = findSkinnedBatch(batches, plainGeo)!;
  const plainVariant = plainBatch.material as THREE.MeshStandardMaterial;
  assert.match(plainVariant.customProgramCacheKey(), /proxy-skinned-v1/);

  const plainShader = compileFakeShader(plainVariant);
  assert.match(plainShader.vertexShader, /proxyBone\(/);
  assert.match(plainShader.vertexShader, /gl_InstanceID/);
  assert.doesNotMatch(plainShader.fragmentShader, /uTeamCloth/);
  assert.match(plainShader.fragmentShader, /totalEmissiveRadiance \+= vProxyEmissive;/);

  instancer.dispose();
  maskTex.dispose();
});

test('ProxyInstancer skinned batches provide a customDepthMaterial sharing bone/bind uniforms', () => {
  const scene = new THREE.Scene();
  const batches: THREE.InstancedMesh[] = [];
  const instancer = new ProxyInstancer(scene, { onBatchCreated: mesh => batches.push(mesh) });
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
  camera.updateMatrixWorld(true);

  const proxyGroup = scene.getObjectByName('instanced_unit_proxies') as THREE.Group;
  assert.equal(proxyGroup.userData.proxyInstancerGroup, true);

  const geo = makeSkinnedGeometry(2);
  const rig = makeSkinnedRig(geo, new THREE.MeshStandardMaterial({ color: '#ffffff' }), 2, 'footman|lod0');
  scene.add(rig.root);
  instancer.adopt(rig.mesh);
  scene.updateMatrixWorld(true);
  instancer.sync(camera);

  assert.equal(batches.length, 1);
  const batch = batches[0];
  const depthMaterial = batch.customDepthMaterial as THREE.MeshDepthMaterial;
  assert.ok(depthMaterial instanceof THREE.MeshDepthMaterial);
  assert.equal(depthMaterial.depthPacking, THREE.RGBADepthPacking);
  assert.match(depthMaterial.customProgramCacheKey(), /proxy-skinned-depth-v1/);

  const depthShader = compileFakeDepthShader(depthMaterial);
  assert.match(depthShader.vertexShader, /proxyBone\(/);
  assert.match(depthShader.vertexShader, /transformed = \(proxySkin/);
  assert.equal(depthShader.vertexShader.match(/\bmat4 proxySkin\b/g)?.length ?? 0, 1);
  assert.equal(depthShader.fragmentShader, THREE.ShaderLib.depth.fragmentShader);

  const colorShader = compileFakeShader(batch.material as THREE.MeshStandardMaterial);
  assert.equal(depthShader.uniforms.proxyBoneTexture, colorShader.uniforms.proxyBoneTexture);
  assert.equal(depthShader.uniforms.proxyBindMatrix, colorShader.uniforms.proxyBindMatrix);

  let depthDisposed = false;
  depthMaterial.addEventListener('dispose', () => { depthDisposed = true; });
  instancer.dispose();
  assert.equal(depthDisposed, true);
});

test('ProxyInstancer setSkinnedShadows toggles existing, future, and grown skinned batches while keeping rigid false', () => {
  const scene = new THREE.Scene();
  const created: THREE.InstancedMesh[] = [];
  const instancer = new ProxyInstancer(scene, { onBatchCreated: mesh => created.push(mesh) });
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
  camera.position.set(0, 0, 50);
  camera.updateMatrixWorld(true);

  const rigidMesh = makeBoxMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
  scene.add(rigidMesh);
  instancer.adopt(rigidMesh);

  const skinnedGeoA = makeSkinnedGeometry(2);
  const rigA = makeSkinnedRig(skinnedGeoA, new THREE.MeshStandardMaterial(), 2, 'footman|lod0');
  scene.add(rigA.root);
  instancer.adopt(rigA.mesh);

  scene.updateMatrixWorld(true);
  instancer.sync(camera);

  const rigidBatch = created.find(b => b.geometry === rigidMesh.geometry)!;
  const skinnedBatchA = findSkinnedBatch(created, skinnedGeoA)!;
  assert.equal(rigidBatch.castShadow, false);
  assert.equal(rigidBatch.receiveShadow, false);
  assert.equal(skinnedBatchA.castShadow, false);
  assert.equal(skinnedBatchA.receiveShadow, false);

  instancer.setSkinnedShadows(true);
  assert.equal(skinnedBatchA.castShadow, true);
  assert.equal(skinnedBatchA.receiveShadow, true);
  assert.equal(rigidBatch.castShadow, false);
  assert.equal(rigidBatch.receiveShadow, false);

  const skinnedGeoB = makeSkinnedGeometry(2);
  const rigB = makeSkinnedRig(skinnedGeoB, new THREE.MeshStandardMaterial(), 2, 'horse|Horse');
  scene.add(rigB.root);
  instancer.adopt(rigB.mesh);
  const skinnedBatchB = findSkinnedBatch(created, skinnedGeoB)!;
  assert.equal(skinnedBatchB.castShadow, true);
  assert.equal(skinnedBatchB.receiveShadow, true);

  const oldDepthMaterial = skinnedBatchA.customDepthMaterial as THREE.Material;
  let oldDepthDisposed = false;
  oldDepthMaterial.addEventListener('dispose', () => { oldDepthDisposed = true; });

  for (let i = 0; i < 65; i++) {
    const extraRig = makeSkinnedRig(skinnedGeoA, new THREE.MeshStandardMaterial(), 2, 'footman|lod0');
    scene.add(extraRig.root);
    instancer.adopt(extraRig.mesh);
  }
  scene.updateMatrixWorld(true);
  instancer.sync(camera);

  assert.equal(oldDepthDisposed, true);
  const grownSkinnedBatchA = created.filter(
    b => b.geometry !== skinnedGeoA && b.geometry.getAttribute('position') === skinnedGeoA.getAttribute('position'),
  ).at(-1)!;
  assert.notEqual(grownSkinnedBatchA, skinnedBatchA);
  assert.equal(grownSkinnedBatchA.castShadow, true);
  assert.equal(grownSkinnedBatchA.receiveShadow, true);
  assert.ok(grownSkinnedBatchA.customDepthMaterial instanceof THREE.MeshDepthMaterial);
  assert.notEqual(grownSkinnedBatchA.customDepthMaterial, oldDepthMaterial);
  assert.match(grownSkinnedBatchA.customDepthMaterial.customProgramCacheKey(), /proxy-skinned-depth-v1/);

  const grownDepthShader = compileFakeDepthShader(grownSkinnedBatchA.customDepthMaterial);
  const grownColorShader = compileFakeShader(grownSkinnedBatchA.material as THREE.MeshStandardMaterial);
  assert.equal(grownDepthShader.uniforms.proxyBoneTexture, grownColorShader.uniforms.proxyBoneTexture);
  assert.equal((grownDepthShader.uniforms.proxyBoneTexture.value as THREE.DataTexture).image.height, 128);

  instancer.setSkinnedShadows(false);
  assert.equal(grownSkinnedBatchA.castShadow, false);
  assert.equal(grownSkinnedBatchA.receiveShadow, false);
  assert.equal(skinnedBatchB.castShadow, false);
  assert.equal(skinnedBatchB.receiveShadow, false);
  assert.equal(rigidBatch.castShadow, false);
  assert.equal(rigidBatch.receiveShadow, false);

  instancer.dispose();
});

test('ProxyInstancer skinned batches use an isolated BufferGeometry view and never mutate or dispose source geometry', () => {
  const scene = new THREE.Scene();
  const created: THREE.InstancedMesh[] = [];
  const instancer = new ProxyInstancer(scene, { onBatchCreated: mesh => created.push(mesh) });
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
  camera.position.set(0, 0, 50);
  camera.updateMatrixWorld(true);

  const sourceGeo = makeSkinnedGeometry(2);
  sourceGeo.addGroup(0, 6, 0);
  sourceGeo.setDrawRange(0, 12);
  sourceGeo.computeBoundingSphere();
  let sourceDisposed = false;
  sourceGeo.addEventListener('dispose', () => { sourceDisposed = true; });

  for (let i = 0; i < 70; i++) {
    const rig = makeSkinnedRig(sourceGeo, new THREE.MeshStandardMaterial(), 2, 'footman|lod0');
    scene.add(rig.root);
    instancer.adopt(rig.mesh);
  }

  assert.equal(sourceGeo.getAttribute('proxyTeamCloth'), undefined);
  assert.equal(sourceGeo.getAttribute('proxyEmissive'), undefined);

  const initialBatch = created[0];
  const viewGeo = initialBatch.geometry;
  assert.notEqual(viewGeo, sourceGeo);
  assert.equal(viewGeo.getIndex(), sourceGeo.getIndex());
  assert.equal(viewGeo.getAttribute('position'), sourceGeo.getAttribute('position'));
  assert.equal(viewGeo.getAttribute('normal'), sourceGeo.getAttribute('normal'));
  assert.equal(viewGeo.getAttribute('skinIndex'), sourceGeo.getAttribute('skinIndex'));
  assert.equal(viewGeo.getAttribute('skinWeight'), sourceGeo.getAttribute('skinWeight'));
  assert.deepEqual(viewGeo.groups, sourceGeo.groups);
  assert.deepEqual(viewGeo.drawRange, sourceGeo.drawRange);
  assert.ok(viewGeo.boundingSphere && sourceGeo.boundingSphere);
  assert.equal(viewGeo.boundingSphere.radius, sourceGeo.boundingSphere.radius);
  assert.ok(viewGeo.getAttribute('proxyTeamCloth'));
  assert.ok(viewGeo.getAttribute('proxyEmissive'));

  let viewDisposed = false;
  viewGeo.addEventListener('dispose', () => { viewDisposed = true; });

  scene.updateMatrixWorld(true);
  instancer.sync(camera);

  assert.equal(created.length, 2);
  const grownBatch = created[1];
  assert.notEqual(grownBatch.geometry, sourceGeo);
  assert.equal(grownBatch.geometry.getAttribute('position'), sourceGeo.getAttribute('position'));
  assert.equal(sourceGeo.getAttribute('proxyTeamCloth'), undefined);
  assert.equal(sourceGeo.getAttribute('proxyEmissive'), undefined);

  instancer.dispose();
  assert.equal(sourceDisposed, false);
  assert.equal(viewDisposed, false);
  assert.equal(sourceGeo.getAttribute('proxyTeamCloth'), undefined);
  assert.equal(sourceGeo.getAttribute('proxyEmissive'), undefined);
});


