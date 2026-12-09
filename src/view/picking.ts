import * as THREE from 'three';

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
