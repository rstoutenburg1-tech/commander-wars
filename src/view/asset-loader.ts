import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface RuntimeAssets {
  characters: Record<string, THREE.Group>;
  buildings: Record<string, THREE.Group>;
  gates: Record<string, THREE.Group>;
  nature: THREE.Group[];
  animations: THREE.AnimationClip[];
  teamUvRegions: Record<string, [number, number, number, number][]>;
  characterTeamMeshes: Record<string, string[]>;
  horse: THREE.Group;
  horseAnimations: THREE.AnimationClip[];
}

const load = (loader: GLTFLoader, url: string, name: string) => loader.loadAsync(`/${url}`).then(gltf => {
  if (!gltf.scene) throw new Error(`Runtime asset "${name}" loaded without a scene from ${url}`);
  return gltf;
}).catch(error => { throw new Error(`Failed to load runtime asset "${name}" from ${url}: ${String(error)}`); });
const sharedPropMaterials = new Map<string, THREE.Material>();
export async function preloadAssets(onProgress?: (done: number, total: number) => void): Promise<RuntimeAssets> {
  const manifest = await fetch('/models/manifest.json').then(async response => {
    if (!response.ok) throw new Error(`Failed to load runtime asset manifest: HTTP ${response.status}`);
    return response.json();
  });
  const loader = new GLTFLoader();
  const jobs: [string, string][] = [
    ...Object.entries(manifest.characters).filter(([key]) => key !== 'animations') as [string, string][],
    ...Object.entries(manifest.buildings) as [string, string][],
    ...Object.entries(manifest.gates) as [string, string][],
    ...manifest.nature.map((url: string) => [url, url] as [string, string]),
    ['animations', manifest.characters.animations],
    ['horse', manifest.horse],
  ];
  let done = 0;
  const loaded = new Map<string, Awaited<ReturnType<typeof load>>>();
  await Promise.all(jobs.map(async ([key, url]) => { loaded.set(key, await load(loader, url, key)); onProgress?.(++done, jobs.length); }));
  const required = (key: string) => { const asset = loaded.get(key); if (!asset?.scene) throw new Error(`Runtime asset "${key}" was not loaded`); return asset; };
  const clone = (key: string, skinned = false) => (skinned ? cloneSkinned(required(key).scene) : required(key).scene.clone(true)) as THREE.Group;
  return {
    characters: Object.fromEntries(Object.keys(manifest.characters).filter(k => k !== 'animations').map(k => [k, clone(k, true)])),
    buildings: Object.fromEntries(Object.keys(manifest.buildings).map(k => [k, clone(k)])),
    gates: Object.fromEntries(Object.keys(manifest.gates).map(k => [k, clone(k)])),
    nature: manifest.nature.map((url: string) => clone(url)),
    animations: required('animations').animations,
    teamUvRegions: manifest.teamUvRegions ?? {},
    characterTeamMeshes: manifest.characterTeamMeshes ?? {},
    horse: clone('horse', true),
    horseAnimations: required('horse').animations,
  };
}

export function cloneRuntimeModel(source: THREE.Group, teamColor: string, scale = 1, teamUvRegions?: [number, number, number, number][], teamMeshNames?: string[]) {
  if (!source) throw new Error('Cannot clone missing runtime model');
  const root = cloneSkinned(source) as THREE.Group;
  root.scale.setScalar(scale);
  root.traverse(object => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const originalMaterial = mesh.material as THREE.Material | THREE.Material[];
    const hasMaterialArray = Array.isArray(originalMaterial);
    const materials = (hasMaterialArray ? originalMaterial : [originalMaterial]).filter(Boolean) as THREE.Material[];
    const clonedMaterials = materials.map(material => {
      const sharedProp = teamMeshNames?.includes(object.name);
      const cacheKey = sharedProp ? `${object.name}:${teamColor}` : '';
      const cached = sharedProp ? sharedPropMaterials.get(cacheKey) : undefined;
      const clone: THREE.Material = cached ?? material.clone();
      if (sharedProp && !sharedPropMaterials.has(cacheKey)) { sharedPropMaterials.set(cacheKey, clone); clone.userData.sharedRuntimeMaterial = true; }
      if (!sharedProp) clone.userData.ownedRuntimeMaterial = true;
      if (teamUvRegions && teamUvRegions.length && 'onBeforeCompile' in clone) {
        const rgb = new THREE.Color(teamColor);
        const tests = teamUvRegions.map(([minU, minV, maxU, maxV]) => `(vMapUv.x >= ${minU} && vMapUv.x <= ${maxU} && vMapUv.y >= ${minV} && vMapUv.y <= ${maxV})`).join(' || ');
        const material = clone as THREE.MeshStandardMaterial;
        material.onBeforeCompile = shader => {
          shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>\nif (${tests}) diffuseColor.rgb = vec3(${rgb.r}, ${rgb.g}, ${rgb.b});`);
        };
        material.customProgramCacheKey = () => `team-regions:${teamColor}:${tests}`;
      } else if (sharedProp && 'color' in clone) (clone as THREE.MeshStandardMaterial).color.set(teamColor);
      return clone;
    });
    // Three interprets a material array as a multi-material geometry. Most
    // KayKit meshes have no groups, so assigning an array makes them render
    // nothing. Preserve the original material shape.
    mesh.material = (hasMaterialArray ? clonedMaterials : clonedMaterials[0]) as THREE.Material | THREE.Material[];
  });
  return root;
}

/** Merge only genuinely skinned character body parts. Rigid props remain on their source bones. */
export function mergeSkinnedMeshes(root: THREE.Group) {
  const meshes: THREE.SkinnedMesh[] = [];
  root.updateMatrixWorld(true);
  root.traverse(object => { if (object.visible && object instanceof THREE.SkinnedMesh) meshes.push(object); });
  if (meshes.length < 2) return root;
  const first = meshes[0], geometries = meshes.map(mesh => {
    const geometry = mesh.geometry.clone();
    const count = geometry.getAttribute('position').count;
    for (const name of ['position', 'normal', 'uv']) {
      const attribute = geometry.getAttribute(name);
      if (!attribute) continue;
      const values = new Float32Array(attribute.count * attribute.itemSize);
      for (let i = 0; i < attribute.count; i++) for (let j = 0; j < attribute.itemSize; j++) values[i * attribute.itemSize + j] = attribute.getComponent(i, j);
      geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, attribute.itemSize, attribute.normalized));
    }
    const existingIndices = geometry.getAttribute('skinIndex'), existingWeights = geometry.getAttribute('skinWeight');
    const indices = new Uint16Array(count * 4), weights = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      if (existingIndices) { indices[i * 4] = existingIndices.getX(i); indices[i * 4 + 1] = existingIndices.getY(i); indices[i * 4 + 2] = existingIndices.getZ(i); indices[i * 4 + 3] = existingIndices.getW(i); }
      if (existingWeights) { weights[i * 4] = existingWeights.getX(i); weights[i * 4 + 1] = existingWeights.getY(i); weights[i * 4 + 2] = existingWeights.getZ(i); weights[i * 4 + 3] = existingWeights.getW(i); }
    }
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
    return geometry;
  });
  const geometry = mergeGeometries(geometries, false);
  if (!geometry) return root;
  geometry.userData.ownedRuntimeGeometry = true;
  const firstMaterial = Array.isArray(first.material) ? first.material[0] : first.material;
  const merged = new THREE.SkinnedMesh(geometry, firstMaterial);
  merged.userData.ownedGeometry = true;
  merged.bind(first.skeleton, first.bindMatrix);
  merged.frustumCulled = true;
  const parent = first.parent ?? root;
  for (const mesh of meshes) { mesh.removeFromParent(); if (mesh !== first) { mesh.geometry.dispose(); } }
  parent.add(merged);
  return root;
}
