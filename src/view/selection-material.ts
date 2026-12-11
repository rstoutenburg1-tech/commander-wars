import * as THREE from 'three';
import { ORDER_MARKER_COLORS } from './order-marker';

const SELECTION_COLOR = new THREE.Color('#3d6b45');
const ORDER_FLASH_COLOR = new THREE.Color(ORDER_MARKER_COLORS.targetFlash);
const HIT_FLASH_COLOR = new THREE.Color('#fff1c8');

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

/** Temporarily tint a targeted unit while preserving its selection and base emissive colors. */
export function setOrderTargetFlash(root: THREE.Group, selected: boolean, intensity: number, hitIntensity = 0, cachedMaterials?: readonly THREE.MeshStandardMaterial[]): boolean {
  const flash = Math.max(0, Math.min(1, intensity));
  const hit = Math.max(0, Math.min(1, hitIntensity));
  if (root.userData.orderFlashIntensity === flash && root.userData.orderFlashSelected === selected && root.userData.hitFlashIntensity === hit) return false;
  root.userData.orderFlashIntensity = flash;
  root.userData.orderFlashSelected = selected;
  root.userData.hitFlashIntensity = hit;
  const apply = (material: THREE.MeshStandardMaterial) => {
    if (material.userData.sharedRuntimeMaterial) return;
    setSelectionEmissive(material, selected);
    if (hit > 0) { material.emissive.copy(HIT_FLASH_COLOR); material.emissiveIntensity = 0.8 + hit * 0.9; }
    else if (flash > 0) { material.emissive.copy(ORDER_FLASH_COLOR); material.emissiveIntensity = 0.8 + flash * 0.7; }
  };
  if (cachedMaterials) for (const material of cachedMaterials) apply(material);
  else root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = object.material;
    if (Array.isArray(materials)) { for (const material of materials) if (material instanceof THREE.MeshStandardMaterial) apply(material); }
    else if (materials instanceof THREE.MeshStandardMaterial) apply(materials);
  });
  return true;
}
