import * as THREE from 'three';

/** Freeze fixed scene transforms while preserving subtrees marked dynamic. */
export function freezeStaticObject(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const isDynamic = (object: THREE.Object3D) => {
    for (let current: THREE.Object3D | null = object; current; current = current.parent) if (current.userData.dynamic) return true;
    return false;
  };
  root.traverse(object => { if (!isDynamic(object)) { object.updateMatrix(); object.matrixAutoUpdate = false; } });
  root.updateMatrixWorld(true);
  root.traverse(object => { if (!isDynamic(object)) object.matrixWorldAutoUpdate = false; });
}
