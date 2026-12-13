import * as THREE from 'three';
import type { MapDefinition } from '../game/maps';
import { slopeMatrix, surfaceHeight } from './terrain-relief';
import type { Effect, Unit, World } from '../game/core';
import { abilityDefinition, hasAbilityDefinition } from '../game/abilities';
import { unitDefinition } from '../game/units';
import { combatVfxCaps, mergeMusketSmokeCards, musketSmokeGrowthScale, QUALITY, type GraphicsQuality, type MusketSmokeCard } from './graphics';

export const COMBAT_VFX_BATCH_COUNT = 7;
const MAX_RING_INSTANCES = 384;
const MAX_SLASH_INSTANCES = 192;
const MAX_PROJECTILES = 144;
const MAX_BOLT_TRAILS = 144;
const MAX_DUST_RECORDS = 128;
const SHIELD_SPARK_LIFETIME = 0.15;
const DUST_LIFETIME = 0.8;
const PROJECTILE_LIFETIME = 2;
const SPENT_BOLT_CAP: Record<GraphicsQuality, number> = { low: 24, medium: 48, high: 96 };

interface EffectBatch { mesh: THREE.InstancedMesh; alpha: THREE.InstancedBufferAttribute; capacity: number; }
interface ProjectileInfo { kind: 'arrow' | 'shot'; x: number; z: number; toX: number; toZ: number; bornAt: number; }
interface SpentBolt { x: number; z: number; facing: number; bornAt: number; }
interface DustPuff { x: number; z: number; bornAt: number; }
interface ShieldBurst { x: number; z: number; y: number; facing: number; bornAt: number; }

export interface EffectView { readonly kind: string; readonly style: string; readonly duration: number }

function createBatch(scene: THREE.Scene, name: string, geometry: THREE.BufferGeometry, capacity: number, softEdges = false): EffectBatch {
  const alpha = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
  geometry.setAttribute('instanceOpacity', alpha);
  const material = new THREE.MeshBasicMaterial({
    color: 0xffffff, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float instanceOpacity;\nvarying float vInstanceOpacity;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvInstanceOpacity = instanceOpacity;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vInstanceOpacity;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vInstanceOpacity;');
    if (softEdges) {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vVfxPosition;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvVfxPosition = position.xy;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vVfxPosition;')
        .replace('#include <color_fragment>', '#include <color_fragment>\nfloat vfxEdge = 1.0 - smoothstep(0.12, 0.5, length(vVfxPosition));\ndiffuseColor.a *= vfxEdge;');
    }
  };
  material.customProgramCacheKey = () => `commander-wars-instanced-vfx-alpha-v1-${softEdges ? 'soft' : 'solid'}`;
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.name = `combat_vfx_${name}`;
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  alpha.setUsage(THREE.DynamicDrawUsage);
  mesh.userData.pickable = false;
  scene.add(mesh);
  return { mesh, alpha, capacity };
}

/** Fixed instance buffers keep transient combat art to seven draw objects as events accumulate. */
export class CartoonEffects {
  private readonly rings: EffectBatch;
  private readonly slashes: EffectBatch;
  private readonly sparks: EffectBatch;
  private readonly projectiles: EffectBatch;
  private readonly trails: EffectBatch;
  private readonly smoke: EffectBatch;
  private readonly bolts: EffectBatch;
  private readonly batches: EffectBatch[];
  private readonly transform = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly destination = new THREE.Vector3();
  private readonly quaternion = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private readonly axis = new THREE.Vector3(0, 1, 0);
  private readonly direction = new THREE.Vector3();
  private readonly colour = new THREE.Color();
  private readonly cameraQuaternion = new THREE.Quaternion();
  private caps = combatVfxCaps('medium');
  private ringLimit = MAX_RING_INSTANCES;
  private slashLimit = MAX_SLASH_INSTANCES;
  private projectileLimit = 96;
  private boltLimit = SPENT_BOLT_CAP.medium;
  private smokeShots: MusketSmokeCard[] = [];
  private dustPuffs: DustPuff[] = [];
  private shieldBursts: ShieldBurst[] = [];
  private spentBolts: SpentBolt[] = [];
  private projectileInfo = new Map<number, ProjectileInfo>();

  constructor(scene: THREE.Scene, private readonly map?: MapDefinition) {
    this.rings = createBatch(scene, 'rings', new THREE.RingGeometry(0.84, 1, 28), Math.round(MAX_RING_INSTANCES * 1.5));
    this.slashes = createBatch(scene, 'slashes', new THREE.TorusGeometry(1, 0.045, 5, 20, Math.PI * 1.18), Math.round(MAX_SLASH_INSTANCES * 1.5));
    this.sparks = createBatch(scene, 'sparks', new THREE.OctahedronGeometry(0.22, 0), 300);
    this.projectiles = createBatch(scene, 'projectiles', new THREE.CylinderGeometry(0.022, 0.035, 1, 5), MAX_PROJECTILES);
    this.trails = createBatch(scene, 'trails', new THREE.CylinderGeometry(0.009, 0.018, 1, 4), MAX_BOLT_TRAILS);
    this.smoke = createBatch(scene, 'smoke', new THREE.PlaneGeometry(1, 1), 64, true);
    this.bolts = createBatch(scene, 'spent_bolts', new THREE.CylinderGeometry(0.018, 0.025, 0.9, 5), SPENT_BOLT_CAP.high);
    this.batches = [this.rings, this.slashes, this.sparks, this.projectiles, this.trails, this.smoke, this.bolts];
    this.rings.mesh.renderOrder = 1;
    this.slashes.mesh.renderOrder = 2;
    this.sparks.mesh.renderOrder = 2;
    this.projectiles.mesh.renderOrder = 2;
    this.trails.mesh.renderOrder = 2;
    this.smoke.mesh.renderOrder = 1;
    this.bolts.mesh.renderOrder = 0;
  }

  /** Shared instanced meshes, for draw-call telemetry. */
  get batchMeshes(): THREE.InstancedMesh[] { return this.batches.map(batch => batch.mesh); }

  setQuality(quality: GraphicsQuality) {
    this.caps = combatVfxCaps(quality);
    const qualityScale = QUALITY[quality].particles / QUALITY.high.particles;
    this.ringLimit = Math.round(this.rings.capacity * qualityScale);
    this.slashLimit = Math.round(this.slashes.capacity * qualityScale);
    this.projectileLimit = Math.round(96 * QUALITY[quality].particles);
    this.boltLimit = SPENT_BOLT_CAP[quality];
    if (this.spentBolts.length > this.boltLimit) this.spentBolts.splice(0, this.spentBolts.length - this.boltLimit);
  }

  create(e: Effect, w: World): EffectView {
    const kind = e.kind ?? (e.to ? 'arrow' : 'rally');
    const style = hasAbilityDefinition(kind) ? abilityDefinition(kind).effect.style : kind;
    if ((kind === 'arrow' || kind === 'shot') && e.projectileId !== undefined && e.to) {
      const source = e.source === undefined ? undefined : w.units.find(unit => unit.id === e.source);
      this.projectileInfo.set(e.projectileId, { kind, x: e.x, z: e.z, toX: e.to.x, toZ: e.to.z, bornAt: w.time });
      if (this.projectileInfo.size > MAX_PROJECTILES * 2) this.projectileInfo.delete(this.projectileInfo.keys().next().value!);
      if (kind === 'shot' && source && unitWeapon(source) === 'musket') {
        this.smokeShots.push({ team: source.team, regiment: source.regiment,
          x: e.x + Math.sin(source.facing) * 0.55, z: e.z + Math.cos(source.facing) * 0.55, bornAt: w.time });
      }
    }
    if (kind === 'impact' && e.projectileId !== undefined) {
      const projectile = this.projectileInfo.get(e.projectileId);
      if (projectile?.kind === 'arrow') {
        this.spentBolts.push({ x: e.x, z: e.z, facing: Math.atan2(projectile.toX - projectile.x, projectile.toZ - projectile.z), bornAt: w.time });
        if (this.spentBolts.length > this.boltLimit) this.spentBolts.splice(0, this.spentBolts.length - this.boltLimit);
      }
      this.projectileInfo.delete(e.projectileId);
    }
    return { kind, style, duration: e.duration ?? e.life };
  }

  private ground(x: number, z: number) { return this.map ? surfaceHeight(this.map, x, z) : 0; }

  emitShieldSparks(x: number, z: number, facing: number, time: number) {
    this.shieldBursts.push({ x, z, y: this.ground(x, z) + 0.98, facing, bornAt: time });
    if (this.shieldBursts.length > this.caps.sparks) this.shieldBursts.splice(0, this.shieldBursts.length - this.caps.sparks);
  }

  emitDust(x: number, z: number, time: number) {
    this.dustPuffs.push({ x, z, bornAt: time });
    if (this.dustPuffs.length > MAX_DUST_RECORDS) this.dustPuffs.shift();
  }

  update(views: ReadonlyMap<Effect, EffectView>, w: World, camera: THREE.Camera) {
    for (const batch of this.batches) batch.mesh.count = 0;
    let sparkCount = 0, projectileCount = 0, trailCount = 0, smokeCount = 0, boltCount = 0;
    const now = w.time;
    for (const [id, projectile] of this.projectileInfo) if (now - projectile.bornAt >= PROJECTILE_LIFETIME) this.projectileInfo.delete(id);
    this.shieldBursts = this.shieldBursts.filter(burst => now >= burst.bornAt && now - burst.bornAt < SHIELD_SPARK_LIFETIME);
    for (const burst of this.shieldBursts) {
      if (sparkCount >= this.caps.sparks) break;
      const age = clamp01((now - burst.bornAt) / SHIELD_SPARK_LIFETIME);
      sparkCount = this.writeShieldBurst(burst, age, sparkCount);
    }
    const effects = [...views.entries()].reverse();

    for (const [e, view] of effects) {
      const t = clamp01(1 - e.life / Math.max(view.duration, 0.001));
      const fade = Math.min(1, t * 8, (1 - t) * 4);
      const x = e.to?.x ?? e.x, z = e.to?.z ?? e.z;
      const fromHeight = this.ground(e.x, e.z) + (e.height ?? 0);
      const y = this.ground(x, z) + (e.toHeight ?? e.height ?? 0) + (e.to ? 0.95 : 0.14);
      if (view.kind === 'arrow' || view.kind === 'shot') {
        if (projectileCount < this.projectileLimit && e.to) {
          const flightTime = Math.max(0.001, e.flightTime ?? view.duration);
          const flight = Math.min(1, Math.max(0, (view.duration - e.life) / flightTime));
          const target = e.target === undefined ? undefined : w.units.find(unit => unit.id === e.target && unit.hp > 0);
          const toX = target?.x ?? e.to.x, toZ = target?.z ?? e.to.z;
          const toHeight = this.ground(toX, toZ) + (target ? target.garrison !== undefined ? 6.5 : 0 : e.toHeight ?? 0);
          this.position.set(e.x, fromHeight + 1.75, e.z);
          this.direction.set(toX - e.x, toHeight - fromHeight, toZ - e.z);
          const length = this.direction.length();
          if (length > 0.001) {
            this.direction.normalize();
            this.destination.set(toX, toHeight + 1.75, toZ);
            this.position.lerp(this.destination, flight);
            const arc = view.kind === 'arrow' ? Math.min(2.6, length * 0.12) : 0;
            if (arc) this.position.y += Math.sin(flight * Math.PI) * arc;
            this.direction.y += arc ? Math.cos(flight * Math.PI) * arc * Math.PI / length : 0;
            this.direction.normalize();
            this.quaternion.setFromUnitVectors(this.axis, this.direction);
            this.scale.set(1, 0.8, 1);
            if (this.add(this.projectiles, this.position, this.scale, this.quaternion, '#E8E2D4', fade)) projectileCount++;
            const trailLength = length * Math.min(0.1, flightTime * flight) / flightTime;
            if (trailLength > 0.01 && trailCount < this.projectileLimit) {
              this.destination.copy(this.position).addScaledVector(this.direction, -trailLength * 0.5);
              this.scale.set(1, trailLength, 1);
              if (this.add(this.trails, this.destination, this.scale, this.quaternion, '#E8E2D4', fade * 0.72)) trailCount++;
            }
            if (view.kind === 'shot' && view.duration - e.life < 0.08 && sparkCount < this.caps.sparks) {
              this.position.set(e.x, fromHeight + 1.75, e.z);
              this.scale.set(0.24, 0.42, 0.24);
              if (this.add(this.sparks, this.position, this.scale, this.identity(), '#FF7A1F', fade)) sparkCount++;
            }
          }
        }
        continue;
      }

      if (view.kind === 'boss-warning') {
        this.addRing(e.x, fromHeight + 0.1, e.z, e.radius, '#FF7A1F', 0.92, 0);
        this.addRing(e.x, fromHeight + 0.115, e.z, e.radius * (0.38 + t * 0.58), '#E8E2D4', 0.88, 0);
        continue;
      }

      if (e.to && view.kind === 'melee') {
        this.position.set((e.x + e.to.x) * 0.5, (fromHeight + this.ground(e.to.x, e.to.z) + (e.toHeight ?? 0)) * 0.5 + 1.45, (e.z + e.to.z) * 0.5);
        const dx = e.to.x - e.x, dz = e.to.z - e.z, length = Math.max(0.8, Math.hypot(dx, dz) * 0.55);
        this.euler.set(Math.PI / 2 - 0.25, 0, -Math.atan2(dx, dz) - 1.4 + t * 3.3);
        this.quaternion.setFromEuler(this.euler);
        this.scale.set(length, length, length);
        if (this.slashes.mesh.count < this.slashLimit) this.add(this.slashes, this.position, this.scale, this.quaternion, '#E8E2D4', fade);
      } else if (hasAbilityDefinition(view.kind)) {
        const tint = e.color || '#8E3FD9';
        const radius = Math.max(0.2, e.radius * (1 - Math.pow(1 - t, 3)));
        this.addRing(e.x, fromHeight + 0.09, e.z, radius, tint, fade * 0.72, t * 0.6);
        this.addRing(e.x, fromHeight + 0.105, e.z, radius * 0.78, '#E8E2D4', fade * 0.9, -t * 0.35);
      } else if (view.kind === 'impact' || view.kind === 'charge' || view.kind === 'boss-smash') {
        const base = view.kind === 'boss-smash' ? e.radius : Math.max(0.5, e.radius);
        this.addRing(e.x, fromHeight + 0.08, e.z, base * (0.25 + t * 0.9), '#E8E2D4', fade * 0.75, 0);
      }

      if (hasAbilityDefinition(view.kind)) {
        const burstCount = view.style === 'resolve' ? 10 : 8;
        sparkCount = this.writeBurst(x, y, z, t, fade, burstCount, e.color || '#E8E2D4', sparkCount, view.style);
      }
    }

    this.smokeShots = this.smokeShots.filter(card => now >= card.bornAt && now - card.bornAt < 2);
    this.dustPuffs = this.dustPuffs.filter(puff => now >= puff.bornAt && now - puff.bornAt < DUST_LIFETIME);
    const mergedSmoke = mergeMusketSmokeCards(this.smokeShots, now, this.caps.smokeCards);
    this.cameraQuaternion.copy(camera.quaternion);
    for (const card of mergedSmoke) {
      if (smokeCount >= this.caps.smokeCards) break;
      const age = clamp01((now - card.bornAt) / 2), size = musketSmokeGrowthScale(now - card.bornAt);
      this.position.set(card.x, this.ground(card.x, card.z) + 1.55 + age * 0.55, card.z);
      this.scale.set(size, size * 1.4, 1);
      this.add(this.smoke, this.position, this.scale, this.cameraQuaternion, '#5A6068', (1 - age) * 0.62);
      smokeCount++;
    }
    for (let index = this.dustPuffs.length - 1; index >= 0 && smokeCount < this.caps.smokeCards; index--) {
      const puff = this.dustPuffs[index];
      const age = clamp01((now - puff.bornAt) / DUST_LIFETIME), size = 0.25 + age * 0.65;
      this.position.set(puff.x, this.ground(puff.x, puff.z) + 0.28 + age * 0.22, puff.z);
      this.scale.set(size, size * 0.7, 1);
      this.add(this.smoke, this.position, this.scale, this.cameraQuaternion, '#5A6068', (1 - age) * 0.5);
      smokeCount++;
    }

    const limit = Math.min(this.boltLimit, this.bolts.capacity);
    const liveBolts = this.spentBolts.slice(-limit);
    for (const bolt of liveBolts) {
      if (boltCount >= limit) break;
      this.position.set(bolt.x, this.ground(bolt.x, bolt.z) + 0.055, bolt.z);
      this.euler.set(Math.PI / 2, 0, -bolt.facing);
      this.quaternion.setFromEuler(this.euler);
      this.scale.set(0.7, 0.72, 0.7);
      this.add(this.bolts, this.position, this.scale, this.quaternion, '#E8E2D4', 0.9);
      boltCount++;
    }
    for (const batch of this.batches) this.flush(batch);
  }

  dispose() {
    for (const batch of this.batches) {
      batch.mesh.removeFromParent();
      batch.mesh.geometry.dispose();
      (batch.mesh.material as THREE.Material).dispose();
    }
    this.smokeShots.length = 0; this.dustPuffs.length = 0; this.shieldBursts.length = 0; this.spentBolts.length = 0; this.projectileInfo.clear();
  }

  private writeBurst(x: number, y: number, z: number, t: number, fade: number, count: number, accent: string, written: number, style: string): number {
    const rising = style === 'heal' || style === 'resolve';
    const radius = 0.25 + t * (style === 'sweep' ? 1.8 : 1.3);
    for (let i = 0; i < count && written < this.caps.sparks; i++) {
      const angle = i / count * Math.PI * 2 + t * (style === 'heal' ? 3 : style === 'sweep' ? 2.4 : 0.35);
      const vertical = rising ? t * (style === 'resolve' ? 2 : 1.6) + Math.sin(angle) * 0.1 : Math.sin(t * Math.PI + i) * 0.18;
      this.position.set(x + Math.sin(angle) * radius, y + vertical, z + Math.cos(angle) * radius);
      const size = (0.075 + (i % 3) * 0.025) * (1 - t * 0.45);
      this.euler.set(t * 2 + i, -angle, t * 4);
      this.quaternion.setFromEuler(this.euler);
      this.scale.set(size, size * (1.5 + i % 2), size);
      if (this.add(this.sparks, this.position, this.scale, this.quaternion,
        i % 3 === 0 ? '#E8E2D4' : accent, fade)) written++;
    }
    return written;
  }

  private writeShieldBurst(burst: ShieldBurst, age: number, written: number): number {
    const facing = burst.facing, forwardX = Math.sin(facing), forwardZ = Math.cos(facing);
    for (let i = 0; i < 8 && written < this.caps.sparks; i++) {
      const side = (i - 3.5) / 3.5, spread = 0.18 + age * 0.55;
      this.position.set(burst.x + forwardX * 0.3 - forwardZ * side * spread,
        burst.y + age * (0.12 + (i % 3) * 0.08),
        burst.z + forwardZ * 0.3 + forwardX * side * spread);
      const size = 0.075 * (1 - age * 0.5);
      this.euler.set(0, 0, -side * 0.7);
      this.quaternion.setFromEuler(this.euler);
      this.scale.set(size, size * 1.8, size);
      this.add(this.sparks, this.position, this.scale, this.quaternion, '#E8E2D4', 1 - age);
      written++;
    }
    return written;
  }

  private addRing(x: number, y: number, z: number, radius: number, color: string, opacity: number, rotation: number) {
    if (this.rings.mesh.count >= this.ringLimit) return;
    this.position.set(x, y, z);
    this.euler.set(-Math.PI / 2, 0, rotation);
    this.quaternion.setFromEuler(this.euler);
    this.scale.set(radius, radius, radius);
    this.add(this.rings, this.position, this.scale, this.quaternion, color, opacity);
  }

  private add(batch: EffectBatch, position: THREE.Vector3, scale: THREE.Vector3, quaternion: THREE.Quaternion, color: string, opacity: number) {
    const index = batch.mesh.count;
    if (index >= batch.capacity || opacity <= 0) return false;
    this.transform.compose(position, quaternion, scale);
    if (batch === this.rings) slopeMatrix(this.map, this.transform);
    batch.mesh.setMatrixAt(index, this.transform);
    this.colour.set(color);
    batch.mesh.setColorAt(index, this.colour);
    batch.mesh.instanceColor?.setUsage(THREE.DynamicDrawUsage);
    batch.alpha.setX(index, Math.max(0, Math.min(1, opacity)));
    batch.mesh.count++;
    return true;
  }

  private flush(batch: EffectBatch) {
    if (!batch.mesh.count) return;
    batch.mesh.instanceMatrix.needsUpdate = true;
    if (batch.mesh.instanceColor) batch.mesh.instanceColor.needsUpdate = true;
    batch.alpha.needsUpdate = true;
  }

  private identity() { return this.quaternion.identity(); }
}

function clamp01(value: number) { return Math.max(0, Math.min(1, value)); }
function unitWeapon(unit: Unit) { return unitDefinition(unit.kind).model.weapon; }
