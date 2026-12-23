import * as THREE from 'three';
import type { MapDefinition } from '../game/maps';
import { surfaceHeight } from './terrain-relief';
import { combatVfxCaps } from './graphics';
import { bloodSprayCount, FRESH_BLOOD, OLD_BLOOD, type RemainsTier } from './remains';

const MAX_BLOOD_PARTICLES = 300;
const LIFETIME = 0.45;
const GRAVITY = 5.2;

interface Droplet { x: number; y: number; z: number; vx: number; vy: number; vz: number; born: number; size: number }

/** Short-lived hit spray in one tier-capped instanced pool (3/6/10 per hit; §8 blood cap). */
export class BloodSpray {
  readonly mesh: THREE.InstancedMesh;
  private readonly droplets: Droplet[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly fresh = new THREE.Color(FRESH_BLOOD);
  private readonly old = new THREE.Color(OLD_BLOOD);
  private readonly color = new THREE.Color();
  private tier: RemainsTier = 'medium';
  private cap = combatVfxCaps('medium').blood;
  private serial = 0;

  constructor(private readonly map?: MapDefinition) {
    const material = new THREE.MeshBasicMaterial({ color: '#ffffff', depthWrite: false });
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 6, 4), material, MAX_BLOOD_PARTICLES);
    this.mesh.name = 'blood_spray_particles';
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, this.fresh);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false; this.mesh.receiveShadow = false;
    this.mesh.userData.pickable = false;
    this.mesh.renderOrder = 2;
  }

  get live() { return this.droplets.length; }

  setQuality(tier: RemainsTier) {
    this.tier = tier;
    this.cap = Math.min(MAX_BLOOD_PARTICLES, combatVfxCaps(tier).blood);
    if (this.droplets.length > this.cap) this.droplets.splice(0, this.droplets.length - this.cap);
  }

  /** Spray away from the attacker along (directionX, directionZ), from chest height `height`. */
  spawn(x: number, z: number, time: number, directionX: number, directionZ: number, height = 1.1) {
    const length = Math.hypot(directionX, directionZ) || 1;
    const baseAngle = Math.atan2(directionX / length, directionZ / length);
    const count = bloodSprayCount(this.tier);
    for (let index = 0; index < count; index++) {
      const seed = ++this.serial, random = Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1;
      const spread = count === 1 ? 0 : (index / (count - 1) - 0.5) * Math.PI / 3;
      const angle = baseAngle + spread + (random - 0.5) * 0.12, speed = 1.2 + random * 1.1;
      if (this.droplets.length >= this.cap) this.droplets.shift();
      this.droplets.push({ x, y: height, z, vx: Math.sin(angle) * speed, vy: 1.1 + random * 1.45, vz: Math.cos(angle) * speed, born: time, size: 0.08 + random * 0.05 });
    }
  }

  update(time: number) {
    for (let index = this.droplets.length - 1; index >= 0; index--) {
      const age = time - this.droplets[index].born;
      if (age >= LIFETIME || age < 0) this.droplets.splice(index, 1);
    }
    this.mesh.count = this.droplets.length;
    for (let index = 0; index < this.droplets.length; index++) {
      const drop = this.droplets[index], age = time - drop.born, life = age / LIFETIME, remaining = 1 - life;
      const x = drop.x + drop.vx * age, z = drop.z + drop.vz * age;
      const floor = this.map ? surfaceHeight(this.map, x, z) : 0;
      this.dummy.position.set(x, Math.max(floor + 0.3, drop.y + drop.vy * age - GRAVITY * age * age / 2), z);
      const size = drop.size * (0.35 + 0.65 * remaining);
      this.dummy.scale.set(size * 0.8, size * 1.7, size * 0.8);
      this.dummy.rotation.set(0, Math.atan2(drop.vx, drop.vz), -Math.atan2(drop.vy - GRAVITY * age, Math.hypot(drop.vx, drop.vz)));
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(index, this.dummy.matrix);
      this.mesh.setColorAt(index, this.color.copy(this.fresh).lerp(this.old, life * 0.6));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.droplets.length = 0;
    this.mesh.count = 0;
  }
}
