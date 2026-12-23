import * as THREE from 'three';
import type { MapDefinition } from '../game/maps';
import { slopeMatrix, surfaceHeight } from './terrain-relief';
import { deathPoolColor, deathPoolScale, DECAL_RETIRE_DURATION, retiringStainScale, stainToRetire } from './remains';

const MAX_STAINS = 300;
/** Retiring stains need room while they shrink away above the cap. */
const RETIRE_HEADROOM = 64;
/** Ground sits at y=0.24, pavers reach 0.275 and battle scars lie at 0.29; blood sits on top. */
export const DECAL_PLANE_Y = 0.30;

interface Stain { key: number; x: number; z: number; createdAt: number; retireAt?: number; rotation: number; width: number; depth: number }

function bloodStainTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D context is required to draw blood decals');
  context.translate(64, 64); context.rotate(-0.18); context.scale(1, 0.76);
  const edge = context.createRadialGradient(0, 0, 5, 0, 0, 61);
  edge.addColorStop(0, 'rgba(255,255,255,1)');
  edge.addColorStop(0.55, 'rgba(255,255,255,0.9)');
  edge.addColorStop(0.85, 'rgba(255,255,255,0.55)');
  edge.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = edge;
  context.beginPath();
  context.moveTo(-58, -4); context.bezierCurveTo(-48, -35, -14, -54, 9, -47);
  context.bezierCurveTo(28, -57, 54, -32, 53, -8); context.bezierCurveTo(61, 12, 37, 42, 15, 46);
  context.bezierCurveTo(-4, 59, -42, 42, -52, 21); context.bezierCurveTo(-61, 13, -62, 3, -58, -4);
  context.fill();
  for (const [x, y, radius, alpha] of [[-41, -31, 6, 0.7], [43, 17, 4, 0.6], [-28, 43, 3, 0.5], [20, -49, 3, 0.45]] as const) {
    context.beginPath(); context.fillStyle = `rgba(255,255,255,${alpha})`; context.arc(x, y, radius, 0, Math.PI * 2); context.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Death pools that become persistent ground stains, in one instanced draw call.
 * Over the tier cap the oldest stain shrinks away over 1.5 s; none ever pops.
 */
export class GroundDecals {
  readonly mesh: THREE.InstancedMesh;
  private readonly texture: THREE.Texture;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly dummy = new THREE.Object3D();
  private readonly flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly color = new THREE.Color();
  private readonly stains: Stain[] = [];
  private cap: number;

  constructor(cap: number, texture: THREE.Texture = bloodStainTexture(), private readonly map?: MapDefinition) {
    this.cap = Math.max(0, Math.min(MAX_STAINS, Math.floor(cap)));
    this.texture = texture;
    this.material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), this.material, MAX_STAINS + RETIRE_HEADROOM);
    this.mesh.name = 'blood_ground_stains';
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, this.color.set('#ffffff'));
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false; this.mesh.receiveShadow = false;
    this.mesh.userData.pickable = false;
    this.mesh.renderOrder = 1;
  }

  /** Stains that are not shrinking away. */
  get active() { return this.stains.filter(stain => stain.retireAt === undefined).length; }
  get total() { return this.stains.length; }

  setCap(cap: number, now: number) {
    this.cap = Math.max(0, Math.min(MAX_STAINS, Math.floor(cap)));
    while (this.retireOldest(now)) { /* retire until under the cap */ }
  }

  private retireOldest(now: number, adding = 0) {
    const live = this.stains.filter(stain => stain.retireAt === undefined);
    if (live.length + adding <= this.cap) return false;
    const index = stainToRetire(live.map(stain => stain.createdAt), Math.max(0, this.cap - adding + 1));
    if (index < 0) return false;
    live[index].retireAt = now;
    return true;
  }

  add(x: number, z: number, now: number, key: number) {
    if (this.cap === 0) return false;
    this.retireOldest(now, 1);
    if (this.stains.length >= MAX_STAINS + RETIRE_HEADROOM) {
      // Headroom exhausted: drop the retiring stain that has shrunk the most.
      let worst = -1;
      this.stains.forEach((stain, index) => { if (stain.retireAt !== undefined && (worst < 0 || stain.retireAt < this.stains[worst].retireAt!)) worst = index; });
      this.stains.splice(worst < 0 ? 0 : worst, 1);
    }
    const angle = Math.sin(key * 12.9898 + x * 0.17 + z * 0.071) * Math.PI;
    this.stains.push({ key, x, z, createdAt: now, rotation: angle,
      width: 2.3 + (Math.sin(key * 78.233 + x) * 0.5 + 0.5) * 0.3, depth: 1.7 + (Math.cos(key * 39.425 + z) * 0.5 + 0.5) * 0.3 });
    return true;
  }

  update(now: number) {
    for (let index = this.stains.length - 1; index >= 0; index--) {
      const retireAt = this.stains[index].retireAt;
      if (retireAt !== undefined && now - retireAt >= DECAL_RETIRE_DURATION) this.stains.splice(index, 1);
    }
    this.mesh.count = this.stains.length;
    for (let index = 0; index < this.stains.length; index++) {
      const stain = this.stains[index], age = Math.max(0, now - stain.createdAt);
      const scale = deathPoolScale(age) * (stain.retireAt === undefined ? 1 : retiringStainScale(now - stain.retireAt));
      this.dummy.position.set(stain.x, DECAL_PLANE_Y + (this.map ? surfaceHeight(this.map, stain.x, stain.z) : 0), stain.z);
      this.dummy.quaternion.setFromAxisAngle(this.up, stain.rotation).multiply(this.flat);
      this.dummy.scale.set(stain.width * scale, stain.depth * scale, 1);
      this.dummy.updateMatrix();
      slopeMatrix(this.map, this.dummy.matrix);
      this.mesh.setMatrixAt(index, this.dummy.matrix);
      this.mesh.setColorAt(index, deathPoolColor(age, this.color));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
    this.stains.length = 0;
    this.mesh.count = 0;
  }
}
