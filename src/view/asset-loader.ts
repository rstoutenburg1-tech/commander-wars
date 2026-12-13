import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  parsePipelineAttachments,
  parsePipelineClipTimings,
  type PipelineAttachment,
  type PipelineClipTiming,
} from './pipeline-assets';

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
  pipeline?: Record<string, PipelineAsset>;
  pipelineAttachments?: Record<string, PipelineAttachment[]>;
  pipelineClipTimings?: Record<string, Record<string, PipelineClipTiming>>;
}

export interface PipelineAsset {
  entity: string;
  attackClip?: string;
  lods: [THREE.Group, THREE.Group, THREE.Group];
  masks?: [THREE.Texture, THREE.Texture, THREE.Texture];
  animations: THREE.AnimationClip[];
}

export interface RuntimeAssetProgress {
  done: number;
  total: number;
  fraction: number;
  loadedBytes: number;
  totalBytes: number;
  failed: number;
}

const emptyProgress = (): RuntimeAssetProgress => ({ done: 0, total: 0, fraction: 0, loadedBytes: 0, totalBytes: 0, failed: 0 });
const resourceKey = (url: string) => typeof location === 'undefined' ? url : new URL(url, location.href).href;
const resourceSize = (url: string) => {
  if (typeof performance === 'undefined' || typeof location === 'undefined') return 0;
  try {
    const href = new URL(url, location.href).href;
    const entry = performance.getEntriesByName(href, 'resource').at(-1) as PerformanceResourceTiming | undefined;
    return entry?.encodedBodySize || entry?.decodedBodySize || entry?.transferSize || 0;
  } catch { return 0; }
};

const load = (loader: GLTFLoader, url: string, name: string, onProgress: (event: ProgressEvent<EventTarget>) => void) => loader.loadAsync(`/${url}`, onProgress).then(gltf => {
  if (!gltf.scene) throw new Error(`Runtime asset "${name}" loaded without a scene from ${url}`);
  return gltf;
}).catch(error => { throw new Error(`Failed to load runtime asset "${name}" from ${url}: ${String(error)}`); });
const sharedPropMaterials = new Map<string, THREE.Material>();
export async function preloadAssets(onProgress?: (progress: RuntimeAssetProgress) => void): Promise<RuntimeAssets | undefined> {
  let manifestLoaded = false;
  let manifestBytes = 0;
  let managerLoaded = 0;
  let managerTotal = 0;
  let jobCount = 0;
  const failures = new Set<string>();
  let bestFraction = 0;
  const activeRoots = new Map<string, { fraction: number; loaded: number; total: number }>();
  const knownBytes = new Map<string, number>();
  const manager = new THREE.LoadingManager();
  const report = (complete = false) => {
    const total = 1 + Math.max(jobCount, managerTotal);
    const active = [...activeRoots.values()];
    const activeProgress = active.reduce((sum, file) => sum + Math.min(0.8, file.fraction * 0.8), 0);
    const done = complete ? total : (manifestLoaded ? 1 : 0) + managerLoaded;
    const raw = complete ? 1 : total ? Math.min(0.98, (done + activeProgress) / total) : 0;
    bestFraction = Math.max(bestFraction, raw);
    const loadedBytes = manifestBytes + [...knownBytes.values()].reduce((sum, size) => sum + size, 0)
      + active.reduce((sum, file) => sum + file.loaded, 0);
    const totalBytes = [...knownBytes.values()].reduce((sum, size) => sum + size, 0)
      + active.reduce((sum, file) => sum + file.total, 0);
    onProgress?.({ done: Math.min(done, total), total, fraction: bestFraction, loadedBytes, totalBytes, failed: failures.size });
  };
  manager.onProgress = (url, loaded, total) => {
    managerLoaded = loaded; managerTotal = total;
    const key = resourceKey(url), root = activeRoots.get(key);
    if (root) activeRoots.delete(key);
    const size = resourceSize(url) || root?.loaded || 0;
    if (size) knownBytes.set(key, size);
    report();
  };
  manager.onError = url => { failures.add(url); report(); };

  const trackedText = async (url: string, allowMissing = false): Promise<string | undefined> => {
    const requestUrl = `/${url}`;
    manager.itemStart(requestUrl);
    try {
      const response = await fetch(requestUrl);
      if (allowMissing && response.status === 404) {
        manager.itemEnd(requestUrl);
        return undefined;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const value = await response.text();
      knownBytes.set(resourceKey(requestUrl), new TextEncoder().encode(value).byteLength);
      if (allowMissing && !value.trimStart().startsWith('{')) {
        manager.itemEnd(requestUrl);
        return undefined;
      }
      manager.itemEnd(requestUrl);
      report();
      return value;
    } catch (error) {
      manager.itemError(requestUrl);
      manager.itemEnd(requestUrl);
      throw error;
    }
  };

  try {
    onProgress?.(emptyProgress());
    const response = await fetch('/models/manifest.json');
    if (!response.ok) throw new Error(`Failed to load runtime asset manifest: HTTP ${response.status}`);
    const text = await response.text();
    manifestBytes = new TextEncoder().encode(text).byteLength;
    const manifest = JSON.parse(text);
    manifestLoaded = true;
    const jobs: [string, string][] = [
      ...Object.entries(manifest.characters).filter(([key]) => key !== 'animations') as [string, string][],
      ...Object.entries(manifest.buildings) as [string, string][],
      ...Object.entries(manifest.gates) as [string, string][],
      ...manifest.nature.map((url: string) => [url, url] as [string, string]),
      ['animations', manifest.characters.animations],
      ['horse', manifest.horse],
    ];
    jobCount = jobs.length;
    report();
    const loader = new GLTFLoader(manager);
    const textureLoader = new THREE.TextureLoader(manager);
    const loaded = new Map<string, Awaited<ReturnType<typeof load>>>();
    const outcomes = await Promise.allSettled(jobs.map(async ([key, url]) => {
      const progress = (event: ProgressEvent<EventTarget>) => {
        const total = event.lengthComputable ? event.total : 0;
        const key = resourceKey(`/${url}`), previous = activeRoots.get(key);
        activeRoots.set(key, {
          fraction: total ? event.loaded / total : 0,
          loaded: Math.max(previous?.loaded ?? 0, event.loaded),
          total: Math.max(previous?.total ?? 0, total),
        });
        report();
      };
      loaded.set(key, await load(loader, url, key, progress));
    }));
    const rejected = outcomes.filter((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected');
    for (let index = 0; index < rejected.length; index++) failures.add(`asset-${index}`);
    const clone = (key: string, skinned = false) => {
      const asset = loaded.get(key);
      if (!asset?.scene) return undefined;
      return (skinned ? cloneSkinned(asset.scene) : asset.scene.clone(true)) as THREE.Group;
    };
    const cloneRecord = (keys: string[], skinned = false) => Object.fromEntries(keys.flatMap(key => {
      const model = clone(key, skinned);
      return model ? [[key, model]] : [];
    }));
    const pipeline: Record<string, PipelineAsset> = {};
    const pipelineAttachments: Record<string, PipelineAttachment[]> = {};
    const pipelineClipTimings: Record<string, Record<string, PipelineClipTiming>> = {};
    const assets: RuntimeAssets = {
      characters: cloneRecord(Object.keys(manifest.characters).filter(k => k !== 'animations'), true),
      buildings: cloneRecord(Object.keys(manifest.buildings)),
      gates: cloneRecord(Object.keys(manifest.gates)),
      nature: manifest.nature.map((url: string) => clone(url)).filter((model: THREE.Group | undefined): model is THREE.Group => !!model),
      animations: loaded.get('animations')?.animations ?? [],
      teamUvRegions: manifest.teamUvRegions ?? {},
      characterTeamMeshes: manifest.characterTeamMeshes ?? {},
      horse: clone('horse', true) ?? new THREE.Group(),
      horseAnimations: loaded.get('horse')?.animations ?? [],
      pipeline,
      pipelineAttachments,
      pipelineClipTimings,
    };

    try {
      const [pipelineManifestText, attachmentsText, clipTimingText] = await Promise.all([
        trackedText('models/pipeline/manifest.json', true),
        trackedText('models/pipeline/attachments.json', true).catch(() => undefined),
        trackedText('models/pipeline/clip-timing.json', true).catch(() => undefined),
      ]);
      if (attachmentsText) {
        try {
          Object.assign(pipelineAttachments, parsePipelineAttachments(JSON.parse(attachmentsText)));
        } catch {
          // Malformed attachments JSON leaves pipelineAttachments empty without breaking pipeline assets.
        }
      }
      if (clipTimingText) {
        try {
          Object.assign(pipelineClipTimings, parsePipelineClipTimings(JSON.parse(clipTimingText)));
        } catch {
          // Malformed clip-timing JSON leaves clips unretimed without breaking pipeline assets.
        }
      }
      if (pipelineManifestText) {
        const pipelineManifest = JSON.parse(pipelineManifestText) as { assets?: Record<string, string> };
        const entries = Object.entries(pipelineManifest.assets ?? {});
        const progressFor = (url: string) => (event: ProgressEvent<EventTarget>) => {
          const total = event.lengthComputable ? event.total : 0;
          const key = resourceKey(`/${url}`), previous = activeRoots.get(key);
          activeRoots.set(key, {
            fraction: total ? event.loaded / total : 0,
            loaded: Math.max(previous?.loaded ?? 0, event.loaded),
            total: Math.max(previous?.total ?? 0, total),
          });
          report();
        };
        const hasSkinnedMesh = (scene: THREE.Object3D): boolean => {
          let found = false;
          scene.traverse(object => { if (object instanceof THREE.SkinnedMesh) found = true; });
          return found;
        };
        const loadPipelineAsset = async ([entity, assetPath]: [string, string]): Promise<PipelineAsset> => {
          if (!/^[a-z0-9][a-z0-9_-]*$/i.test(entity) || !assetPath || assetPath.startsWith('/') || assetPath.includes('\\') || assetPath.split('/').includes('..')) {
            throw new Error(`Invalid pipeline manifest entry for "${entity}".`);
          }
          const metadataText = await trackedText(assetPath);
          if (!metadataText) throw new Error(`Pipeline asset "${entity}" has no metadata.`);
          const metadata = JSON.parse(metadataText) as {
            entity?: string; class?: string; attackClip?: string;
            lodFiles?: Partial<Record<'lod0' | 'lod1' | 'lod2', string>>;
            maskFiles?: Partial<Record<'lod0' | 'lod1' | 'lod2', string>>;
          };
          if (metadata.entity !== entity) throw new Error(`Pipeline metadata entity does not match manifest key "${entity}".`);
          const basePath = assetPath.slice(0, assetPath.lastIndexOf('/'));
          const levels = ['lod0', 'lod1', 'lod2'] as const;
          const fileFor = (record: 'lodFiles' | 'maskFiles', level: typeof levels[number]) => {
            const file = metadata[record]?.[level];
            if (!file || file.includes('/') || file.includes('\\') || file === '.' || file === '..') {
              throw new Error(`Pipeline asset "${entity}" has an invalid ${record}.${level} filename.`);
            }
            return `${basePath}/${file}`;
          };
          const lodUrls = levels.map(level => fileFor('lodFiles', level));
          const maskOptional = metadata.class === 'ruin' || metadata.class === 'prop';
          const hasAllMaskFiles = Boolean(metadata.maskFiles && levels.every(level => metadata.maskFiles?.[level]));
          const maskUrls = metadata.maskFiles && (!maskOptional || hasAllMaskFiles)
            ? levels.map(level => fileFor('maskFiles', level))
            : undefined;
          const gltfs = await Promise.all(lodUrls.map((url, index) => load(loader, url, `${entity}-${levels[index]}`, progressFor(url))));
          let masks: [THREE.Texture, THREE.Texture, THREE.Texture] | undefined;
          if (maskUrls) {
            const maskResults = await Promise.allSettled(maskUrls.map(url => textureLoader.loadAsync(`/${url}`, progressFor(url))));
            const rejectedMask = maskResults.find((result): result is PromiseRejectedResult => result.status === 'rejected');
            if (rejectedMask) {
              for (const result of maskResults) if (result.status === 'fulfilled') result.value.dispose();
              if (!maskOptional) throw rejectedMask.reason;
            } else {
              masks = maskResults.map(result => {
                const texture = (result as PromiseFulfilledResult<THREE.Texture>).value;
                texture.flipY = false;
                texture.colorSpace = THREE.NoColorSpace;
                texture.needsUpdate = true;
                return texture;
              }) as [THREE.Texture, THREE.Texture, THREE.Texture];
            }
          }
          return {
            entity,
            attackClip: metadata.attackClip,
            lods: gltfs.map(gltf => gltf.scene) as [THREE.Group, THREE.Group, THREE.Group],
            masks,
            animations: hasSkinnedMesh(gltfs[0].scene) ? gltfs[0].animations : [],
          };
        };
        const pipelineOutcomes = await Promise.allSettled(entries.map(loadPipelineAsset));
        pipelineOutcomes.forEach((outcome, index) => {
          if (outcome.status === 'fulfilled') pipeline[outcome.value.entity] = outcome.value;
          else failures.add(`pipeline-${entries[index][0]}`);
        });
      }
    } catch {
      // Pipeline assets are optional; a broken manifest or entry leaves its kinds on KayKit.
      failures.add('pipeline-manifest');
    }
    report(true);
    return assets;
  } catch {
    failures.add('manifest');
    report(true);
    return undefined;
  }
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
