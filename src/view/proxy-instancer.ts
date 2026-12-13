import * as THREE from 'three';

export const PROXY_LAYER = 31;

const INITIAL_BATCH_CAPACITY = 64;
const WHITE = new THREE.Color('#ffffff');
const NOOP_RAYCAST: THREE.Object3D['raycast'] = () => {};

interface ProxyBatch {
  key: string;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  capacity: number;
  count: number;
  mesh: THREE.InstancedMesh;
}

export interface ProxyInstancerOptions {
  onBatchCreated?: (mesh: THREE.InstancedMesh) => void;
}

export interface ProxyInstancerStats {
  batches: number;
  instances: number;
  adopted: number;
}

function hasMorphTargets(mesh: THREE.Mesh): boolean {
  if (Array.isArray(mesh.morphTargetInfluences) && mesh.morphTargetInfluences.length > 0) return true;
  const morphAttributes = mesh.geometry?.morphAttributes;
  if (!morphAttributes) return false;
  for (const attrs of Object.values(morphAttributes)) {
    if (Array.isArray(attrs) && attrs.length > 0) return true;
  }
  return false;
}

/**
 * Renders adopted rigid per-unit meshes through shared THREE.InstancedMesh batches.
 * Sync runs on scene.onBeforeRender after scene.updateMatrixWorld() so bone-parented
 * attachments stay current with this frame's animation poses.
 */
export class ProxyInstancer {
  private readonly scene: THREE.Scene;
  private readonly group = new THREE.Group();
  private readonly onBatchCreated?: (mesh: THREE.InstancedMesh) => void;
  private readonly previousOnBeforeRender: THREE.Object3D['onBeforeRender'];
  private readonly installedOnBeforeRender: THREE.Object3D['onBeforeRender'];
  private readonly batches = new Map<string, ProxyBatch>();
  private readonly adopted = new Map<THREE.Mesh, ProxyBatch>();
  private readonly updatedLods = new Set<THREE.LOD>();
  private readonly staleMeshes: THREE.Mesh[] = [];
  private totalInstances = 0;

  constructor(scene: THREE.Scene, options?: ProxyInstancerOptions) {
    this.scene = scene;
    this.onBatchCreated = options?.onBatchCreated;
    this.group.name = 'instanced_unit_proxies';
    this.group.matrixAutoUpdate = false;
    this.scene.add(this.group);

    this.previousOnBeforeRender = scene.onBeforeRender;
    this.installedOnBeforeRender = (renderer, renderedScene, camera, geometry, material, group) => {
      this.previousOnBeforeRender.call(scene, renderer, renderedScene, camera, geometry, material, group);
      if (camera) this.sync(camera);
    };
    scene.onBeforeRender = this.installedOnBeforeRender;
  }

  adopt(mesh: THREE.Mesh): boolean {
    if (!(mesh instanceof THREE.Mesh) || mesh instanceof THREE.SkinnedMesh || (mesh as { isSkinnedMesh?: boolean }).isSkinnedMesh) {
      return false;
    }
    if (!mesh.material || Array.isArray(mesh.material)) return false;
    if (hasMorphTargets(mesh)) return false;

    const key = `${mesh.geometry.uuid}|${mesh.material.uuid}`;
    const existingBatch = this.adopted.get(mesh);
    if (existingBatch) {
      if (existingBatch.key === key) {
        mesh.layers.set(PROXY_LAYER);
        return true;
      }
    }

    let batch = this.batches.get(key);
    if (!batch) {
      batch = {
        key,
        geometry: mesh.geometry,
        material: mesh.material,
        capacity: INITIAL_BATCH_CAPACITY,
        count: 0,
        mesh: this.createBatchMesh(mesh.geometry, mesh.material, INITIAL_BATCH_CAPACITY),
      };
      this.batches.set(key, batch);
    }

    mesh.layers.set(PROXY_LAYER);
    this.adopted.set(mesh, batch);
    return true;
  }

  release(mesh: THREE.Mesh) {
    if (!this.adopted.delete(mesh)) return;
    mesh.layers.set(0);
    const proxyColor = mesh.userData.proxyColor;
    if (proxyColor instanceof THREE.Color && !Array.isArray(mesh.material) && mesh.material) {
      const shared = mesh.material;
      const cloned = shared.clone();
      cloned.onBeforeCompile = shared.onBeforeCompile;
      cloned.customProgramCacheKey = shared.customProgramCacheKey;
      if ('color' in cloned && cloned.color instanceof THREE.Color) {
        cloned.color.multiply(proxyColor);
      }
      cloned.userData = {
        ...shared.userData,
        ownedRuntimeMaterial: true,
        sharedRuntimeMaterial: false,
      };
      mesh.material = cloned;
    }
  }

  releaseAll(root: THREE.Object3D) {
    root.traverse(object => {
      if (object instanceof THREE.Mesh && this.adopted.has(object)) {
        this.release(object);
      }
    });
  }

  sync(camera: THREE.Camera) {
    if (camera.parent === null && camera.matrixWorldAutoUpdate) {
      camera.updateMatrixWorld();
    }

    for (const batch of this.batches.values()) {
      batch.count = 0;
    }
    this.updatedLods.clear();
    this.staleMeshes.length = 0;

    for (const [mesh, batch] of this.adopted) {
      let reachesScene = false;
      for (let node: THREE.Object3D | null = mesh; node; node = node.parent) {
        if (node === this.scene) {
          reachesScene = true;
          break;
        }
        const lod = node as THREE.LOD;
        if (lod.isLOD && lod.autoUpdate && !this.updatedLods.has(lod)) {
          this.updatedLods.add(lod);
          lod.update(camera);
        }
      }
      if (!reachesScene) {
        this.staleMeshes.push(mesh);
        continue;
      }

      let visible = true;
      for (let node: THREE.Object3D | null = mesh; node; node = node.parent) {
        if (!node.visible) {
          visible = false;
          break;
        }
        if (node === this.scene) break;
      }
      if (!visible) continue;

      const slot = batch.count;
      if (slot >= batch.capacity) {
        this.growBatch(batch);
      }
      batch.mesh.setMatrixAt(slot, mesh.matrixWorld);
      const proxyColor = mesh.userData.proxyColor;
      batch.mesh.setColorAt(slot, proxyColor instanceof THREE.Color ? proxyColor : WHITE);
      batch.count = slot + 1;
    }

    for (let i = 0; i < this.staleMeshes.length; i++) {
      this.adopted.delete(this.staleMeshes[i]);
    }
    this.staleMeshes.length = 0;
    this.updatedLods.clear();

    let instances = 0;
    for (const batch of this.batches.values()) {
      const count = batch.count;
      batch.mesh.count = count;
      batch.mesh.visible = count > 0;
      if (count > 0) {
        batch.mesh.instanceMatrix.needsUpdate = true;
        if (batch.mesh.instanceColor) batch.mesh.instanceColor.needsUpdate = true;
      }
      instances += count;
    }
    this.totalInstances = instances;
  }

  stats(): ProxyInstancerStats {
    return {
      batches: this.batches.size,
      instances: this.totalInstances,
      adopted: this.adopted.size,
    };
  }

  dispose() {
    if (this.scene.onBeforeRender === this.installedOnBeforeRender) {
      this.scene.onBeforeRender = this.previousOnBeforeRender;
    }
    for (const batch of this.batches.values()) {
      this.group.remove(batch.mesh);
      batch.mesh.dispose();
    }
    this.batches.clear();
    this.adopted.clear();
    this.updatedLods.clear();
    this.staleMeshes.length = 0;
    this.totalInstances = 0;
    this.group.removeFromParent();
  }

  private createBatchMesh(geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number): THREE.InstancedMesh {
    const instanced = new THREE.InstancedMesh(geometry, material, capacity);
    instanced.count = 0;
    instanced.visible = false;
    instanced.frustumCulled = false;
    instanced.castShadow = false;
    instanced.receiveShadow = false;
    instanced.userData.pickable = false;
    instanced.raycast = NOOP_RAYCAST;
    instanced.matrixAutoUpdate = false;
    instanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const colors = new Float32Array(capacity * 3);
    colors.fill(1);
    instanced.instanceColor = new THREE.InstancedBufferAttribute(colors, 3);
    instanced.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.group.add(instanced);
    this.onBatchCreated?.(instanced);
    return instanced;
  }

  private growBatch(batch: ProxyBatch) {
    const newCapacity = batch.capacity * 2;
    const oldMesh = batch.mesh;
    const newMesh = this.createBatchMesh(batch.geometry, batch.material, newCapacity);
    (newMesh.instanceMatrix.array as Float32Array).set(
      (oldMesh.instanceMatrix.array as Float32Array).subarray(0, batch.count * 16),
    );
    if (oldMesh.instanceColor && newMesh.instanceColor) {
      (newMesh.instanceColor.array as Float32Array).set(
        (oldMesh.instanceColor.array as Float32Array).subarray(0, batch.count * 3),
      );
    }
    this.group.remove(oldMesh);
    oldMesh.dispose();
    batch.mesh = newMesh;
    batch.capacity = newCapacity;
  }
}
