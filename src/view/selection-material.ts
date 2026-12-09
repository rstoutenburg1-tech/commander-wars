import * as THREE from 'three';

const SELECTION_COLOR = new THREE.Color('#3d6b45');

/** Apply the selection lift without modifying the material's saved base state. */
export function setSelectionEmissive(material: THREE.Material, selected: boolean) {
  if (!(material instanceof THREE.MeshStandardMaterial) || material.userData.sharedRuntimeMaterial) return;
  const base = material.userData.baseEmissive ??= { color: material.emissive.getHex(), intensity: material.emissiveIntensity };
  if (selected) { material.emissive.copy(SELECTION_COLOR); material.emissiveIntensity = 0.22; }
  else { material.emissive.setHex(base.color); material.emissiveIntensity = base.intensity; }
}

/** Returns false without traversing when the root is already in this state. */
export function setSelectionLift(root: THREE.Group, selected: boolean): boolean {
  if (root.userData.selectionLift === selected) return false;
  root.userData.selectionLift = selected;
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) setSelectionEmissive(material, selected);
  });
  return true;
}
