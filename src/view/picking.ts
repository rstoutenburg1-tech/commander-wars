import * as THREE from 'three';
import type { MapDefinition } from '../game/maps';
import { terrainRelief } from './terrain-relief';

/** Search front to back through the elevation range, then bisect the first surface hit. */
export function pickGround(map: MapDefinition, ray: THREE.Ray, plane: THREE.Plane) {
  const relief = terrainRelief(map), point = new THREE.Vector3();
  if (!relief) return ray.intersectPlane(plane, point);
  const { origin, direction } = ray;
  if (direction.y >= 0) return null;
  let near = Math.max(0, (relief.maxHeight - origin.y) / direction.y);
  const end = (relief.minHeight - origin.y) / direction.y;
  const step = relief.grid.cell * 0.5 / Math.max(0.001, Math.hypot(direction.x, direction.z));
  const above = (t: number) => {
    ray.at(t, point);
    return point.y > relief.visibleHeight(point.x, point.z);
  };
  while (near < end) {
    let far = Math.min(end, near + step);
    if (far < end && above(far)) { near = far; continue; }
    for (let i = 0; i < 14; i++) {
      const mid = (near + far) / 2;
      if (above(mid)) near = mid;
      else far = mid;
    }
    return ray.at((near + far) / 2, point);
  }
  return null;
}

function appendMeshes(root: THREE.Object3D, target: THREE.Mesh[]) {
  if (root instanceof THREE.Mesh) target.push(root);
  for (const child of root.children) appendMeshes(child, target);
}

/** Cache candidate mesh references once; visibility and opt-outs are checked at pick time. */
export function collectMeshCandidates(root: THREE.Object3D, target: THREE.Mesh[]): THREE.Mesh[] {
  target.length = 0;
  appendMeshes(root, target);
  return target;
}

/** Reuse `target` for currently visible meshes not excluded by userData.pickable. */
export function collectVisiblePickableMeshes(candidates: readonly THREE.Mesh[], root: THREE.Object3D, target: THREE.Mesh[]): THREE.Mesh[] {
  target.length = 0;
  for (const mesh of candidates) {
    let current: THREE.Object3D | null = mesh, withinRoot = false;
    for (; current; current = current.parent) {
      if (!current.visible || current.userData.pickable === false) break;
      if (current === root) { withinRoot = true; break; }
    }
    if (withinRoot) target.push(mesh);
  }
  return target;
}
