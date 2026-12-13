import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WORLD_GRADE_BALANCE, WORLD_PALETTE as W } from './terrain-palette';

export const PALETTE: Record<string, string> = {
  stone: W.ashStone, stoneShade: W.stoneShade, darkStone: W.darkOlive, wood: W.timber, woodDark: W.darkTimber,
  iron: W.neutralSteel, steel: W.ashStone, gold: W.bronze, skin: '#c29b78', grass: W.mossOlive, grassLight: W.scrubOlive,
  leaf: W.darkOlive, leafLight: W.scrubOlive, dirt: W.wetLoam, sand: W.dryOchre, ink: '#343638',
};

export interface BakedColorRange { mesh: THREE.Mesh; start: number; count: number }

/** Shared primitives and materials keep the miniature army inexpensive to draw. */
export class CartoonArt {
  readonly box = new THREE.BoxGeometry(1, 1, 1);
  readonly softBox: THREE.ExtrudeGeometry;
  readonly ball = new THREE.SphereGeometry(1, 10, 7);
  readonly rock = new THREE.IcosahedronGeometry(1, 0);
  readonly cylinder = new THREE.CylinderGeometry(1, 1, 1, 10);
  readonly cone = new THREE.ConeGeometry(1, 1, 8);
  readonly ring = new THREE.TorusGeometry(1, 0.065, 5, 28);
  readonly bow = new THREE.TorusGeometry(0.65, 0.055, 5, 10, Math.PI);
  readonly disc = new THREE.CircleGeometry(1, 20);
  readonly roof: THREE.BufferGeometry;
  private materials = new Map<string, THREE.Material>();
  private vertexMaterial = new THREE.MeshPhongMaterial({ color: '#ffffff', vertexColors: true, flatShading: true, shininess: 14 });
  private worldVertexMaterial = new THREE.MeshPhongMaterial({
    color: new THREE.Color().setRGB(...WORLD_GRADE_BALANCE), vertexColors: true, flatShading: true, shininess: 14,
  });

  constructor() {
    const s = new THREE.Shape(), r = 0.09;
    s.moveTo(-0.5 + r, -0.5); s.lineTo(0.5 - r, -0.5); s.quadraticCurveTo(0.5, -0.5, 0.5, -0.5 + r);
    s.lineTo(0.5, 0.5 - r); s.quadraticCurveTo(0.5, 0.5, 0.5 - r, 0.5);
    s.lineTo(-0.5 + r, 0.5); s.quadraticCurveTo(-0.5, 0.5, -0.5, 0.5 - r);
    s.lineTo(-0.5, -0.5 + r); s.quadraticCurveTo(-0.5, -0.5, -0.5 + r, -0.5);
    this.softBox = new THREE.ExtrudeGeometry(s, { depth: 0.84, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 1, steps: 1, curveSegments: 2 });
    this.softBox.translate(0, 0, -0.42); this.softBox.clearGroups();
    const profile = new THREE.Shape(); profile.moveTo(-0.5, -0.5); profile.lineTo(0, 0.5); profile.lineTo(0.5, -0.5); profile.closePath();
    this.roof = new THREE.ExtrudeGeometry(profile, { depth: 1, bevelEnabled: false, steps: 1 });
    this.roof.translate(0, 0, -0.5); this.roof.clearGroups();
  }

  material(color: string) {
    if (!this.materials.has(color)) this.materials.set(color, new THREE.MeshPhongMaterial({ color, flatShading: true, shininess: 14 }));
    return this.materials.get(color)!;
  }
  basic(color: string, opacity = 1) {
    const key = `basic:${color}:${opacity}`;
    if (!this.materials.has(key)) this.materials.set(key, new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity === 1, side: THREE.DoubleSide }));
    return this.materials.get(key)!;
  }
  shape(parent: THREE.Object3D, geometry: THREE.BufferGeometry, color: string, p: number[], s: number[], rotation?: number[]) {
    const mesh = new THREE.Mesh(geometry, this.material(color));
    mesh.position.set(p[0], p[1], p[2]); mesh.scale.set(s[0], s[1], s[2]);
    if (rotation) mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
    parent.add(mesh); return mesh;
  }
  block(parent: THREE.Object3D, color: string, p: number[], s: number[], rotation?: number[]) { return this.shape(parent, this.softBox, color, p, s, rotation); }
  group(parent: THREE.Object3D, x = 0, y = 0, z = 0) { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; }
  shadow(parent: THREE.Object3D, rx: number, rz = rx) {
    const mesh = new THREE.Mesh(this.disc, this.basic(W.smoke, 0.22));
    mesh.userData.pickable = false; mesh.name = 'shadow_disc';
    mesh.rotation.x = -Math.PI / 2; mesh.position.y = 0.11; mesh.scale.set(rx, rz, 1); parent.add(mesh); return mesh;
  }
  beam(parent: THREE.Object3D, color: string, from: number[], to: number[], radius: number) {
    const a = new THREE.Vector3(...from as [number, number, number]), b = new THREE.Vector3(...to as [number, number, number]);
    const mesh = this.shape(parent, this.cylinder, color, a.clone().add(b).multiplyScalar(0.5).toArray(), [radius, a.distanceTo(b), radius]);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize()); return mesh;
  }
  flag(parent: THREE.Object3D, color: string, x: number, y: number, z: number, height = 2) {
    this.shape(parent, this.cylinder, PALETTE.woodDark, [x, y + height / 2, z], [0.09, height, 0.09]);
    this.block(parent, color, [x + 0.45, y + height - 0.3, z], [0.85, 0.6, 0.09]);
    this.shape(parent, this.ball, PALETTE.gold, [x, y + height + 0.06, z], [0.15, 0.15, 0.15]);
  }
  tree(parent: THREE.Object3D, x: number, z: number, size = 1, seed = 0) {
    this.shadowAt(parent, x, z, size * 1.5);
    this.shape(parent, this.cylinder, PALETTE.wood, [x, size * 1.5, z], [size * 0.35, size * 3, size * 0.35]);
    this.shape(parent, this.cone, PALETTE.leaf, [x, size * 3.25, z], [size * 2.25, size * 4.25, size * 2.25]);
    this.shape(parent, this.cone, PALETTE.leafLight, [x, size * 4.45, z], [size * 1.55, size * 3.15, size * 1.55], [0, seed, 0]);
    this.shape(parent, this.cone, PALETTE.leaf, [x, size * 5.4, z], [size * 0.88, size * 2, size * 0.88]);
  }
  shadowAt(parent: THREE.Object3D, x: number, z: number, radius: number) { const s = this.shadow(parent, radius, radius * 0.75); s.position.x = x; s.position.z = z; }
  rockAt(parent: THREE.Object3D, x: number, z: number, size: number, color = PALETTE.darkStone, seed = 0) {
    return this.shape(parent, this.rock, color, [x, size * 0.5, z], [size, size * 0.85, size * 0.8], [0.15, seed, 0.2]);
  }

  /** Bake only static pieces, leaving animated groups and their pivots intact. */
  bake(group: THREE.Group, options: { world?: boolean } = {}): Map<string, BakedColorRange[]> {
    group.updateMatrixWorld(true);
    const inverse = group.matrixWorld.clone().invert();
    const byMaterial = new Map<THREE.Material, { geometry: THREE.BufferGeometry; colorTag?: string }[]>();
    const colorRanges = new Map<string, BakedColorRange[]>();
    const meshes: THREE.Mesh[] = [];
    group.traverse(o => { if (o instanceof THREE.Mesh && !Array.isArray(o.material)) {
      for (let p = o.parent; p && p !== group; p = p.parent) if (p.userData.keepRig) return;
      const geom = o.geometry.clone().applyMatrix4(inverse.clone().multiply(o.matrixWorld));
      // All primitives need the same vertex attributes before merging.
      geom.deleteAttribute('uv');
      let material = o.material;
      if (material instanceof THREE.MeshPhongMaterial && !material.transparent) {
        if (!geom.getAttribute('color')) {
          const colors = new Float32Array(geom.getAttribute('position').count * 3), color = material.color;
          for (let i = 0; i < colors.length; i += 3) { colors[i] = color.r; colors[i + 1] = color.g; colors[i + 2] = color.b; }
          geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        }
        material = options.world ? this.worldVertexMaterial : this.vertexMaterial;
      }
      if (geom.index) { const plain = geom.toNonIndexed(); geom.dispose(); byMaterial.set(material, [...(byMaterial.get(material) ?? []), { geometry: plain, colorTag: o.userData.bakedColorTag }]); }
      else byMaterial.set(material, [...(byMaterial.get(material) ?? []), { geometry: geom, colorTag: o.userData.bakedColorTag }]);
      meshes.push(o);
    } });
    for (const mesh of meshes) { mesh.removeFromParent(); if (mesh.userData.ownedGeometry) mesh.geometry.dispose(); }
    for (const [material, parts] of byMaterial) {
      const partRanges = parts.map(part => ({
        colorTag: part.colorTag,
        count: part.geometry.getAttribute('position').count,
      }));
      const merged = mergeGeometries(parts.map(part => part.geometry), false);
      for (const { geometry } of parts) geometry.dispose();
      if (merged) {
        const mesh = new THREE.Mesh(merged, material); mesh.userData.ownedGeometry = true; group.add(mesh);
        let start = 0;
        for (const part of partRanges) {
          if (part.colorTag) colorRanges.set(part.colorTag, [...(colorRanges.get(part.colorTag) ?? []), { mesh, start, count: part.count }]);
          start += part.count;
        }
      }
    }
    return colorRanges;
  }
  disposeObject(object: THREE.Object3D) {
    const ownedTextures = new Set<THREE.Texture>();
    object.traverse(o => {
      if (o instanceof THREE.Mesh && o.userData.ownedGeometry) o.geometry.dispose();
      if (o instanceof THREE.Mesh) for (const material of Array.isArray(o.material) ? o.material : [o.material]) {
        if (material.userData.ownedRuntimeMaterial && !material.userData.sharedRuntimeMaterial) {
          for (const texture of material.userData.ownedTextures ?? []) if (texture instanceof THREE.Texture) ownedTextures.add(texture);
          material.dispose();
        }
      }
      if (o instanceof THREE.Sprite) { o.material.map?.dispose(); o.material.dispose(); }
    });
    for (const texture of ownedTextures) texture.dispose();
  }
}
