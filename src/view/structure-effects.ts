import * as THREE from 'three';
import { cameraPointInFrustum, combatVfxCaps, type GraphicsQuality } from './graphics';
import { structureDamageStage, structureRubbleLayout, type RubblePiece, type StructureDamageStage } from './structure-damage';
import { WORLD_PALETTE as W } from './terrain-palette';

export interface StructureDamageAnchor {
  id: number;
  x: number;
  z: number;
  height: number;
  footprintWidth: number;
  baseY: number;
  hpFraction: number;
  spanAxisX?: number;
  spanAxisZ?: number;
}

export interface StructureCollapseEvent {
  id: number;
  x: number;
  z: number;
  height: number;
  footprintWidth: number;
  baseY: number;
  startedAt: number;
  duration: number;
  spanDrop: boolean;
  spanAxisX: number;
  spanAxisZ: number;
  rubbleAdded?: boolean;
}

interface RubbleSite {
  id: number;
  x: number;
  z: number;
  baseY: number;
  spanDrop: boolean;
  spanAxisX: number;
  spanAxisZ: number;
  pieces: RubblePiece[];
}
interface Batch { mesh: THREE.InstancedMesh; capacity: number }

const MAX_RUBBLE_SITES = 32;
const MAX_SMOKE_CARDS = combatVfxCaps('high').smokeCards;
const MAX_EMBERS = combatVfxCaps('high').embers;
const MAX_FIRE_CARDS = 40;
const MAX_RUBBLE_PIECES = 13;

function createBatch(scene: THREE.Scene, name: string, geometry: THREE.BufferGeometry, capacity: number, softEdges = false): Batch {
  const vertexCount = geometry.getAttribute('position').count;
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(vertexCount * 3).fill(1), 3));
  const alpha = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
  geometry.setAttribute('instanceOpacity', alpha);
  const material = new THREE.MeshBasicMaterial({
    color: 0xffffff, vertexColors: true, transparent: true, depthWrite: false,
    side: THREE.DoubleSide, toneMapped: false,
  });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float instanceOpacity;\nvarying float vInstanceOpacity;\nvarying vec2 vDustPosition;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvInstanceOpacity = instanceOpacity;' + (softEdges ? '\nvDustPosition = position.xy;' : ''));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vInstanceOpacity;\nvarying vec2 vDustPosition;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vInstanceOpacity;' + (softEdges ? '\nfloat dustEdge = 1.0 - smoothstep(0.08, 0.5, length(vDustPosition));\ndiffuseColor.a *= dustEdge;' : ''));
  };
  material.customProgramCacheKey = () => 'cw-structure-vfx-v2-' + (softEdges ? 'soft' : 'solid');
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.name = 'pooled_structure_' + name;
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  alpha.setUsage(THREE.DynamicDrawUsage);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.userData.pickable = false;
  scene.add(mesh);
  return { mesh, capacity };
}

function makeFlameGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.48, 0);
  shape.bezierCurveTo(-0.58, 0.22, -0.26, 0.58, 0, 1);
  shape.bezierCurveTo(0.15, 0.68, 0.55, 0.3, 0.48, 0);
  shape.bezierCurveTo(0.3, -0.08, -0.3, -0.08, -0.48, 0);
  return new THREE.ShapeGeometry(shape, 5);
}

/** Structure VFX use bounded instanced pools sized from each model's measured bounds. */
export class StructureEffects {
  private readonly smoke: Batch;
  private readonly fire: Batch;
  private readonly embers: Batch;
  private readonly rubble: Batch;
  private readonly cameraFacing = new THREE.Object3D();
  private readonly solidDummy = new THREE.Object3D();
  private readonly smokeColor = new THREE.Color(W.smoke);
  private readonly darkSmokeColor = new THREE.Color('#686F72');
  private readonly emberColor = new THREE.Color('#FF7A1F');
  private readonly stoneColor = new THREE.Color(W.ashStone);
  private readonly shadedStoneColor = new THREE.Color(W.stoneShade);
  private readonly projected = new THREE.Vector3();
  private readonly collapseEvents: StructureCollapseEvent[] = [];
  private rubbleSites: RubbleSite[] = [];
  private smokeLimit = combatVfxCaps('medium').smokeCards;
  private emberLimit = combatVfxCaps('medium').embers;
  private fireLimit = 24;
  private quality: GraphicsQuality = 'medium';

  constructor(scene: THREE.Scene) {
    this.smoke = createBatch(scene, 'smoke', new THREE.PlaneGeometry(1, 1), MAX_SMOKE_CARDS, true);
    this.fire = createBatch(scene, 'fire', makeFlameGeometry(), MAX_FIRE_CARDS);
    this.embers = createBatch(scene, 'embers', new THREE.OctahedronGeometry(0.5, 0), MAX_EMBERS);
    this.rubble = createBatch(scene, 'rubble', new THREE.DodecahedronGeometry(1, 0), MAX_RUBBLE_SITES * MAX_RUBBLE_PIECES);
    this.smoke.mesh.renderOrder = 1;
    this.fire.mesh.renderOrder = 2;
    this.embers.mesh.renderOrder = 3;
    this.rubble.mesh.renderOrder = 0;
  }

  get drawCallCount() {
    return Number(this.smoke.mesh.count > 0) + Number(this.fire.mesh.count > 0)
      + Number(this.embers.mesh.count > 0) + Number(this.rubble.mesh.count > 0);
  }
  get batchMeshes(): THREE.InstancedMesh[] { return [this.smoke.mesh, this.fire.mesh, this.embers.mesh, this.rubble.mesh]; }
  get rubbleSiteCount() { return this.rubbleSites.length; }

  setQuality(quality: GraphicsQuality) {
    this.quality = quality;
    const caps = combatVfxCaps(quality);
    this.smokeLimit = caps.smokeCards;
    this.emberLimit = caps.embers;
    this.fireLimit = quality === 'low' ? 12 : quality === 'medium' ? 24 : MAX_FIRE_CARDS;
  }

  startCollapse(event: StructureCollapseEvent) {
    this.collapseEvents.push({ ...event });
    if (this.collapseEvents.length > MAX_RUBBLE_SITES) this.collapseEvents.shift();
  }

  /** Remove all visual state for a structure being rebuilt at the same site. */
  removeStructure(id: number) {
    for (let index = this.collapseEvents.length - 1; index >= 0; index--) {
      if (this.collapseEvents[index].id === id) this.collapseEvents.splice(index, 1);
    }
    this.rubbleSites = this.rubbleSites.filter(site => site.id !== id);
  }

  update(targets: readonly StructureDamageAnchor[], now: number, camera: THREE.Camera) {
    this.currentCamera = camera;
    let smokeCount = 0, fireCount = 0, emberCount = 0;
    const activeCollapses: StructureCollapseEvent[] = [];
    for (const event of this.collapseEvents) {
      const age = now - event.startedAt;
      if (age < 0) { activeCollapses.push(event); continue; }
      if (age >= event.duration && !event.rubbleAdded) {
        event.rubbleAdded = true;
        this.addRubble({
          id: event.id, x: event.x, z: event.z, baseY: event.baseY, spanDrop: event.spanDrop,
          spanAxisX: event.spanAxisX, spanAxisZ: event.spanAxisZ,
          pieces: structureRubbleLayout(event.footprintWidth, event.spanDrop ? 'span' : 'mound'),
        });
      }
      const dustLifetime = event.duration + (event.spanDrop ? 0.4 : 1.1);
      if (age >= dustLifetime) continue;
      activeCollapses.push(event);
      this.projected.set(event.x, event.baseY + (event.spanDrop ? 0.8 : event.height), event.z).project(camera);
      if (cameraPointInFrustum(this.projected.x, this.projected.y, this.projected.z)) {
        smokeCount = this.writeDustColumn(event, age, smokeCount, camera);
      }
    }
    this.collapseEvents.splice(0, this.collapseEvents.length, ...activeCollapses);

    const smokeTargets = targets
      .map(target => ({ target, stage: structureDamageStage(target.hpFraction) }))
      .filter(item => item.stage !== 'intact' && item.stage !== 'destroyed')
      .sort((a, b) => a.stage === b.stage ? a.target.id - b.target.id : a.stage === 'critical' ? -1 : 1);
    for (const { target, stage } of smokeTargets) {
      this.projected.set(target.x, target.baseY + target.height * 0.8, target.z).project(camera);
      if (!cameraPointInFrustum(this.projected.x, this.projected.y, this.projected.z)) continue;
      const isGate = target.spanAxisX !== undefined || target.spanAxisZ !== undefined;
      const low = this.quality === 'low';
      const wantedCards = stage === 'damaged' ? (isGate ? (low ? 4 : 8) : (low ? 2 : 5))
        : (isGate ? (low ? 5 : 10) : (low ? 4 : 9));
      const cards = Math.min(wantedCards, this.smokeLimit - smokeCount);
      for (let card = 0; card < cards; card++) {
        const phase = (now * (stage === 'critical' ? 0.19 : 0.12) + target.id * 0.071 + card / wantedCards) % 1;
        const riseTop = stage === 'critical' ? target.height * 2 : target.height * 1.6;
        const riseStart = target.height * 0.78;
        const rise = riseStart + phase * Math.max(0, riseTop - riseStart);
        const lean = stage === 'critical' ? phase * target.height * 0.48 : phase * target.height * 0.12;
        const cluster = isGate ? (card < Math.ceil(wantedCards / 2) ? -0.29 : 0.29) * target.footprintWidth : 0;
        const along = isGate ? (phase - 0.5) * target.footprintWidth * 0.16 : (phase - 0.5) * target.footprintWidth * 0.13;
        const axisX = target.spanAxisX ?? 1, axisZ = target.spanAxisZ ?? 0;
        const x = target.x + axisX * (cluster + along) + lean;
        const z = target.z + axisZ * (cluster + along);
        const thin = stage === 'damaged';
        const width = target.height * (thin ? (low ? 0.1 : 0.14) : (low ? 0.12 + phase * 0.05 : 0.2 + phase * 0.1));
        const opacity = low ? (thin ? 0.28 : 0.39) : (thin ? 0.4 : 0.5);
        this.writeSmoke(smokeCount++, x, target.baseY + rise, z, width, width * (thin ? 1.8 : 2.1), opacity * (0.88 + 0.12 * Math.sin(now * 1.7 + card)), thin ? this.smokeColor : this.darkSmokeColor);
      }
      if (stage === 'critical') {
        fireCount = this.writeFlames(target, now, fireCount, camera);
        emberCount = this.writeEmbers(target, now, emberCount);
      }
    }

    this.smoke.mesh.count = smokeCount;
    this.fire.mesh.count = fireCount;
    this.embers.mesh.count = emberCount;
    this.markBatchUpdated(this.smoke);
    this.markBatchUpdated(this.fire);
    this.markBatchUpdated(this.embers);
    this.writeRubble();
  }

  private writeDustColumn(event: StructureCollapseEvent, age: number, count: number, camera: THREE.Camera) {
    const desiredLayers = this.quality === 'low' ? 6 : 10;
    const layers = Math.min(desiredLayers, this.smokeLimit - count);
    if (layers <= 0) return count;
    const progress = Math.max(0, Math.min(1, age / event.duration));
    const postCollapse = Math.max(0, age - event.duration);
    const fade = age <= event.duration ? 1 : Math.max(0, 1 - postCollapse / (event.spanDrop ? 0.4 : 1.1));
    const riseHeight = event.spanDrop ? Math.min(1.5, event.height * 0.25) : event.height * 2;
    const axisX = Math.hypot(event.spanAxisX, event.spanAxisZ) > 0.001 ? event.spanAxisX : 1;
    const axisZ = Math.hypot(event.spanAxisX, event.spanAxisZ) > 0.001 ? event.spanAxisZ : 0;
    for (let index = 0; index < layers && count < this.smokeLimit; index++) {
      const fraction = (index + 1) / layers;
      const rise = event.spanDrop ? Math.min(riseHeight, progress * riseHeight * (0.45 + fraction * 0.55))
        : progress * riseHeight * fraction;
      const spread = event.spanDrop ? (fraction - 0.5) * event.footprintWidth * 0.94 : 0;
      const jitter = Math.sin(age * 2.1 + index * 2.7) * (event.spanDrop ? 0.25 : event.footprintWidth * 0.035);
      const x = event.x + axisX * (spread + jitter) + progress * (event.spanDrop ? 0.5 : event.footprintWidth * 0.11);
      const z = event.z + axisZ * (spread + jitter) + progress * 0.1;
      const lowScale = this.quality === 'low' ? 0.72 : 1;
      const width = event.spanDrop ? Math.max(1, event.footprintWidth / layers * 1.6) * lowScale : event.footprintWidth * 0.6 * lowScale;
      const cardHeight = event.spanDrop ? 0.65 : Math.max(2, event.height * 0.34);
      const opacity = (event.spanDrop ? 0.27 : 0.42) * lowScale * fade * (0.65 + 0.35 * (1 - fraction));
      this.writeSmoke(count++, x, event.baseY + Math.max(0.06, rise), z, width, cardHeight, opacity);
    }
    return count;
  }

  private writeSmoke(index: number, x: number, y: number, z: number, width: number, height: number, opacity: number, color = this.smokeColor) {
    this.cameraFacing.position.set(x, y, z);
    this.cameraFacing.quaternion.copy(this.currentCamera!.quaternion);
    this.cameraFacing.scale.set(width, height, 1);
    this.cameraFacing.updateMatrix();
    this.smoke.mesh.setMatrixAt(index, this.cameraFacing.matrix);
    this.smoke.mesh.setColorAt(index, color);
    (this.smoke.mesh.geometry.getAttribute('instanceOpacity') as THREE.InstancedBufferAttribute).array[index] = opacity;
  }

  private currentCamera?: THREE.Camera;

  private writeFlames(target: StructureDamageAnchor, now: number, count: number, camera: THREE.Camera) {
    const isGate = target.spanAxisX !== undefined || target.spanAxisZ !== undefined;
    const limit = this.quality === 'low' ? 3 : this.quality === 'medium' ? 4 : 5;
    const flames = Math.min(limit, this.fireLimit - count);
    const axisX = target.spanAxisX ?? 1, axisZ = target.spanAxisZ ?? 0;
    const positions = this.flameOffsets(isGate, flames);
    for (let index = 0; index < flames; index++) {
      const phase = (now * (4.6 + index * 0.23) + target.id * 0.31 + index * 0.41) % 1;
      const point = positions[index];
      const width = target.height * (this.quality === 'low' ? 0.075 : 0.1) * (0.82 + phase * 0.35);
      const height = target.height * (this.quality === 'low' ? 0.13 : 0.18) * (0.8 + phase * 0.45);
      const along = point.along * target.footprintWidth;
      this.cameraFacing.position.set(target.x + axisX * along, target.baseY + target.height * point.height, target.z + axisZ * along);
      this.cameraFacing.quaternion.copy(camera.quaternion);
      this.cameraFacing.scale.set(width, height, 1);
      this.cameraFacing.updateMatrix();
      this.fire.mesh.setMatrixAt(count + index, this.cameraFacing.matrix);
      this.fire.mesh.setColorAt(count + index, this.emberColor);
      (this.fire.mesh.geometry.getAttribute('instanceOpacity') as THREE.InstancedBufferAttribute).array[count + index] = 0.84 + 0.16 * Math.sin(phase * Math.PI);
    }
    return count + flames;
  }

  private flameOffsets(isGate: boolean, count: number) {
    const result: { along: number; height: number }[] = [];
    if (count <= 0) return result;
    const levels = [0.2, 0.54, 0.86, 0.39, 0.72];
    for (let index = 0; index < count; index++) {
      const along = isGate ? (index - (count - 1) / 2) * 0.22 : ((index % 3) - 1) * 0.16;
      result.push({ along: isGate ? along : along * 1.5, height: levels[index % levels.length] });
    }
    return result;
  }

  private writeEmbers(target: StructureDamageAnchor, now: number, count: number) {
    const isGate = target.spanAxisX !== undefined || target.spanAxisZ !== undefined;
    const low = this.quality === 'low';
    const wanted = low ? 4 : this.quality === 'medium' ? 8 : 12;
    const available = Math.min(wanted, this.emberLimit - count);
    const axisX = target.spanAxisX ?? 1, axisZ = target.spanAxisZ ?? 0;
    for (let index = 0; index < available; index++) {
      const phase = (now * 0.62 + target.id * 0.037 + index / available) % 1;
      const along = isGate ? ((index % 5) - 2) * 0.12 * target.footprintWidth : ((index % 3) - 1) * target.footprintWidth * 0.035;
      const side = ((index % 4) - 1.5) * 0.16;
      const y = target.baseY + target.height * (0.25 + phase * 0.72);
      const drift = phase * target.height * 0.05;
      const size = 0.15 + (index % 4) * 0.05;
      this.writeSolid(this.embers, count++, target.x + axisX * (along + drift) - axisZ * side, y,
        target.z + axisZ * (along + drift) + axisX * side, size, size * (1.3 + phase * 0.4), (1 - phase) * 0.88, this.emberColor);
    }
    return count;
  }

  private writeSolid(batch: Batch, index: number, x: number, y: number, z: number, width: number, height: number, opacity: number, color: THREE.Color) {
    this.solidDummy.position.set(x, y, z);
    this.solidDummy.rotation.set(0, index * 0.47, index * 0.19);
    this.solidDummy.scale.set(width, height, width);
    this.solidDummy.updateMatrix();
    batch.mesh.setMatrixAt(index, this.solidDummy.matrix);
    batch.mesh.setColorAt(index, color);
    (batch.mesh.geometry.getAttribute('instanceOpacity') as THREE.InstancedBufferAttribute).array[index] = opacity;
  }

  private addRubble(site: RubbleSite) {
    this.rubbleSites = this.rubbleSites.filter(existing => existing.id !== site.id);
    this.rubbleSites.push(site);
    if (this.rubbleSites.length > MAX_RUBBLE_SITES) this.rubbleSites.shift();
  }

  private writeRubble() {
    let count = 0;
    const opacity = this.rubble.mesh.geometry.getAttribute('instanceOpacity') as THREE.InstancedBufferAttribute;
    for (const site of this.rubbleSites) {
      const axisLength = Math.hypot(site.spanAxisX, site.spanAxisZ) || 1;
      const axisX = site.spanAxisX / axisLength, axisZ = site.spanAxisZ / axisLength;
      for (const piece of site.pieces) {
        const worldX = site.x + piece.x * axisX - piece.z * axisZ;
        const worldZ = site.z + piece.x * axisZ + piece.z * axisX;
        this.solidDummy.position.set(worldX, site.baseY + piece.y, worldZ);
        this.solidDummy.rotation.set(0.08 * Math.sin(piece.rotation), piece.rotation + Math.atan2(-axisZ, axisX), 0.06 * Math.cos(piece.rotation));
        this.solidDummy.scale.set(piece.scaleX, piece.scaleY, piece.scaleZ);
        this.solidDummy.updateMatrix();
        this.rubble.mesh.setMatrixAt(count, this.solidDummy.matrix);
        this.rubble.mesh.setColorAt(count, count % 3 === 0 ? this.shadedStoneColor : this.stoneColor);
        opacity.array[count] = 1;
        count++;
      }
    }
    this.rubble.mesh.count = count;
    this.markBatchUpdated(this.rubble);
  }

  private markBatchUpdated(batch: Batch) {
    batch.mesh.instanceMatrix.needsUpdate = true;
    if (batch.mesh.instanceColor) batch.mesh.instanceColor.needsUpdate = true;
    (batch.mesh.geometry.getAttribute('instanceOpacity') as THREE.InstancedBufferAttribute).needsUpdate = true;
  }

  dispose() {
    for (const batch of [this.smoke, this.fire, this.embers, this.rubble]) {
      batch.mesh.removeFromParent();
      batch.mesh.geometry.dispose();
      (batch.mesh.material as THREE.Material).dispose();
    }
    this.collapseEvents.length = 0;
    this.rubbleSites.length = 0;
  }
}

/** Baseline colors are model-local clones; recomputing from them avoids cumulative darkening. */
const originalColors = new WeakMap<THREE.Material, THREE.Color>();
export function setStructureDamageTint(root: THREE.Object3D, stage: StructureDamageStage) {
  const multiplier = stage === 'damaged' ? 0.72 : stage === 'critical' ? 0.52 : 1;
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      const color = 'color' in material ? (material as THREE.Material & { color: THREE.Color }).color : undefined;
      if (!color) continue;
      let original = originalColors.get(material);
      if (!original) { original = color.clone(); originalColors.set(material, original); }
      color.copy(original).multiplyScalar(multiplier);
    }
  });
}
