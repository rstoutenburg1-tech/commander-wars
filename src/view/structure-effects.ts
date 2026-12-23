import * as THREE from 'three';
import type { MapDefinition } from '../game/maps';
import { surfaceHeight } from './terrain-relief';
import { cameraPointInFrustum, combatVfxCaps, type GraphicsQuality } from './graphics';
import {
  collapseDustFadeDuration,
  collapseDustOpacity,
  criticalSmokeCard,
  DENSE_SMOKE_WISPS,
  flameSlotPlacements,
  structureDamageStage,
  structureRubbleLayout,
  type RubblePiece,
  type RubbleTone,
  type StructureDamageStage,
} from './structure-damage';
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
  wallHeight?: number;
  wallThickness?: number;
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
  teamColor?: string;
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
  teamColor?: string;
  pieces: RubblePiece[];
}
interface Batch { mesh: THREE.InstancedMesh; capacity: number }

const MAX_RUBBLE_SITES = 32;
const MAX_SMOKE_CARDS = combatVfxCaps('high').smokeCards;
const MAX_EMBERS = combatVfxCaps('high').embers;
const MAX_FIRE_CARDS = 40;
const MAX_RUBBLE_PIECES = 24;

function fallbackPixelTexture(): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** Soft multi-wisp smoke card texture following battle-atmosphere's radial wisp pattern. */
function createSmokeCardTexture(): THREE.Texture {
  if (typeof document === 'undefined') return fallbackPixelTexture();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) return fallbackPixelTexture();
  const wisps: readonly [number, number, number, number][] = [
    [54, 58, 44, 0.85], [76, 48, 36, 0.72], [66, 78, 36, 0.7],
    [38, 76, 28, 0.52], [90, 72, 26, 0.48], [62, 34, 24, 0.44],
  ];
  for (const [x, y, radius, alpha] of wisps) {
    const gradient = context.createRadialGradient(x, y, 1, x, y, radius);
    gradient.addColorStop(0, `rgba(255,255,255,${alpha * 0.78})`);
    gradient.addColorStop(0.4, `rgba(255,255,255,${alpha * 0.52})`);
    gradient.addColorStop(0.75, `rgba(255,255,255,${alpha * 0.18})`);
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** Dense multi-wisp smoke card texture used only for critical-stage leaning smoke. */
function createDenseSmokeCardTexture(): THREE.Texture {
  if (typeof document === 'undefined') return fallbackPixelTexture();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) return fallbackPixelTexture();
  for (const [x, y, radius, alpha] of DENSE_SMOKE_WISPS) {
    const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, `rgba(255,255,255,${alpha})`);
    gradient.addColorStop(0.5, `rgba(255,255,255,${alpha * 0.75})`);
    gradient.addColorStop(0.8, `rgba(255,255,255,${alpha * 0.3})`);
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** Procedural teardrop flame card with a bright yellow-white core and Ember edge. */
function createFlameCardTexture(): THREE.Texture {
  if (typeof document === 'undefined') return fallbackPixelTexture();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) return fallbackPixelTexture();

  const halo = context.createRadialGradient(64, 82, 4, 64, 78, 56);
  halo.addColorStop(0, 'rgba(255, 136, 42, 0.62)');
  halo.addColorStop(0.45, 'rgba(224, 112, 42, 0.34)');
  halo.addColorStop(0.8, 'rgba(180, 62, 16, 0.08)');
  halo.addColorStop(1, 'rgba(180, 62, 16, 0)');
  context.fillStyle = halo;
  context.fillRect(0, 0, 128, 128);

  const body = context.createLinearGradient(64, 114, 64, 12);
  body.addColorStop(0, 'rgba(224, 112, 42, 0.92)');
  body.addColorStop(0.35, 'rgba(245, 130, 44, 0.85)');
  body.addColorStop(0.72, 'rgba(224, 112, 42, 0.45)');
  body.addColorStop(1, 'rgba(180, 56, 12, 0)');
  context.fillStyle = body;
  context.beginPath();
  context.moveTo(64, 114);
  context.bezierCurveTo(28, 112, 24, 76, 42, 50);
  context.bezierCurveTo(48, 40, 54, 24, 62, 12);
  context.bezierCurveTo(68, 26, 80, 40, 88, 56);
  context.bezierCurveTo(104, 80, 96, 112, 64, 114);
  context.fill();

  const tongue = context.createRadialGradient(54, 74, 2, 56, 66, 34);
  tongue.addColorStop(0, 'rgba(255, 200, 90, 0.82)');
  tongue.addColorStop(0.55, 'rgba(224, 112, 42, 0.42)');
  tongue.addColorStop(1, 'rgba(224, 112, 42, 0)');
  context.fillStyle = tongue;
  context.beginPath();
  context.moveTo(56, 108);
  context.bezierCurveTo(32, 98, 34, 68, 52, 34);
  context.bezierCurveTo(64, 54, 78, 76, 66, 106);
  context.fill();

  const core = context.createRadialGradient(64, 86, 2, 64, 76, 30);
  core.addColorStop(0, 'rgba(255, 252, 224, 1)');
  core.addColorStop(0.35, 'rgba(255, 224, 122, 0.88)');
  core.addColorStop(0.72, 'rgba(255, 146, 48, 0.36)');
  core.addColorStop(1, 'rgba(224, 112, 42, 0)');
  context.fillStyle = core;
  context.beginPath();
  context.moveTo(64, 106);
  context.bezierCurveTo(44, 102, 46, 76, 62, 46);
  context.bezierCurveTo(80, 74, 84, 102, 64, 106);
  context.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** Angular broken stone geometry with shared vertices perturbed together so it stays watertight. */
function makeRubbleStoneGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.DodecahedronGeometry(1, 0);
  const positions = geometry.getAttribute('position');
  const factors = new Map<string, number>();
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
    const key = `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
    let factor = factors.get(key);
    if (factor === undefined) {
      const hash = Math.abs(Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453) % 1;
      factor = 0.76 + hash * 0.24;
      factors.set(key, factor);
    }
    positions.setXYZ(i, x * factor, y * factor, z * factor);
  }
  positions.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

function createVfxBatch(
  scene: THREE.Scene,
  name: string,
  geometry: THREE.BufferGeometry,
  capacity: number,
  options: { map?: THREE.Texture; additive?: boolean } = {},
): Batch {
  const vertexCount = geometry.getAttribute('position').count;
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(vertexCount * 3).fill(1), 3));
  const alpha = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
  geometry.setAttribute('instanceOpacity', alpha);
  const material = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    map: options.map,
    vertexColors: true,
    transparent: true,
    blending: options.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float instanceOpacity;\nvarying float vInstanceOpacity;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvInstanceOpacity = instanceOpacity;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vInstanceOpacity;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vInstanceOpacity;');
  };
  material.customProgramCacheKey = () => 'cw-structure-vfx-v3-' + (options.additive ? 'add' : 'norm') + (options.map ? '-tex' : '');
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.name = 'pooled_structure_' + name;
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  alpha.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color('#ffffff'));
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.userData.pickable = false;
  scene.add(mesh);
  return { mesh, capacity };
}

function createRubbleBatch(scene: THREE.Scene, capacity: number): Batch {
  const geometry = makeRubbleStoneGeometry();
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.04,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.name = 'pooled_structure_rubble';
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color(W.ashStone));
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.userData.pickable = false;
  scene.add(mesh);
  return { mesh, capacity };
}

/** Structure VFX use bounded instanced pools sized from each model's measured bounds. */
export class StructureEffects {
  private readonly smokeTexture: THREE.Texture;
  private readonly thickSmokeTexture: THREE.Texture;
  private readonly flameTexture: THREE.Texture;
  private readonly smoke: Batch;
  private readonly thickSmoke: Batch;
  private readonly fire: Batch;
  private readonly embers: Batch;
  private readonly rubble: Batch;
  private readonly cameraFacing = new THREE.Object3D();
  private readonly solidDummy = new THREE.Object3D();
  private readonly smokeColor = new THREE.Color(W.smoke);
  private readonly darkSmokeColor = new THREE.Color('#5c5650');
  private readonly flameTint = new THREE.Color('#ffffff');
  private readonly emberColor = new THREE.Color('#E0702A');
  private readonly hotEmberColor = new THREE.Color('#FFD166');
  private readonly stoneColor = new THREE.Color('#A29D93');
  private readonly darkStoneColor = new THREE.Color('#7A766E');
  private readonly charredStoneColor = new THREE.Color('#3B3733');
  private readonly scratchColor = new THREE.Color();
  private readonly projected = new THREE.Vector3();
  private readonly collapseEvents: StructureCollapseEvent[] = [];
  private rubbleSites: RubbleSite[] = [];
  private smokeLimit = combatVfxCaps('medium').smokeCards;
  private emberLimit = combatVfxCaps('medium').embers;
  private fireLimit = 24;
  private quality: GraphicsQuality = 'medium';
  private currentCamera?: THREE.Camera;

  constructor(scene: THREE.Scene, private readonly map?: MapDefinition) {
    this.smokeTexture = createSmokeCardTexture();
    this.thickSmokeTexture = createDenseSmokeCardTexture();
    this.flameTexture = createFlameCardTexture();
    const flameGeometry = new THREE.PlaneGeometry(1, 1);
    flameGeometry.translate(0, 0.36, 0);
    this.smoke = createVfxBatch(scene, 'smoke', new THREE.PlaneGeometry(1, 1), MAX_SMOKE_CARDS, { map: this.smokeTexture });
    this.thickSmoke = createVfxBatch(scene, 'thick_smoke', new THREE.PlaneGeometry(1, 1), MAX_SMOKE_CARDS, { map: this.thickSmokeTexture });
    this.fire = createVfxBatch(scene, 'fire', flameGeometry, MAX_FIRE_CARDS, { map: this.flameTexture, additive: true });
    this.embers = createVfxBatch(scene, 'embers', new THREE.OctahedronGeometry(0.5, 0), MAX_EMBERS);
    this.rubble = createRubbleBatch(scene, MAX_RUBBLE_SITES * MAX_RUBBLE_PIECES);
    this.smoke.mesh.renderOrder = 1;
    this.thickSmoke.mesh.renderOrder = 1;
    this.fire.mesh.renderOrder = 2;
    this.embers.mesh.renderOrder = 3;
    this.rubble.mesh.renderOrder = 0;
  }

  get drawCallCount() {
    return Number(this.smoke.mesh.count > 0) + Number(this.thickSmoke.mesh.count > 0)
      + Number(this.fire.mesh.count > 0) + Number(this.embers.mesh.count > 0) + Number(this.rubble.mesh.count > 0);
  }
  get batchMeshes(): THREE.InstancedMesh[] {
    return [this.smoke.mesh, this.fire.mesh, this.embers.mesh, this.rubble.mesh, this.thickSmoke.mesh];
  }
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
    let smokeCount = 0, thickSmokeCount = 0, fireCount = 0, emberCount = 0;
    const activeCollapses: StructureCollapseEvent[] = [];
    for (const event of this.collapseEvents) {
      const age = now - event.startedAt;
      if (age < 0) { activeCollapses.push(event); continue; }
      if (age >= event.duration && !event.rubbleAdded) {
        event.rubbleAdded = true;
        this.addRubble({
          id: event.id, x: event.x, z: event.z, baseY: event.baseY, spanDrop: event.spanDrop,
          spanAxisX: event.spanAxisX, spanAxisZ: event.spanAxisZ, teamColor: event.teamColor,
          pieces: structureRubbleLayout(event.footprintWidth, event.spanDrop ? 'span' : 'mound'),
        });
      }
      const dustLifetime = event.duration + collapseDustFadeDuration(event.spanDrop);
      if (age >= dustLifetime) continue;
      activeCollapses.push(event);
      this.projected.set(event.x, event.baseY + (event.spanDrop ? 0.8 : event.height), event.z).project(camera);
      if (cameraPointInFrustum(this.projected.x, this.projected.y, this.projected.z)) {
        smokeCount = this.writeDustColumn(event, age, smokeCount);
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
      const axisLength = Math.hypot(target.spanAxisX ?? 1, target.spanAxisZ ?? 0) || 1;
      const axisX = (target.spanAxisX ?? 1) / axisLength;
      const axisZ = (target.spanAxisZ ?? 0) / axisLength;
      const smokeHeight = isGate ? (target.wallHeight ?? target.height) : target.height;
      const low = this.quality === 'low';
      const remainingSmoke = Math.max(0, this.smokeLimit - smokeCount - thickSmokeCount);
      if (stage === 'damaged') {
        const wantedCards = isGate ? (low ? 4 : 8) : (low ? 2 : 5);
        const cards = Math.min(wantedCards, remainingSmoke);
        for (let card = 0; card < cards; card++) {
          const phase = (now * 0.12 + target.id * 0.071 + card / wantedCards) % 1;
          const riseStart = smokeHeight * 0.78;
          const rise = riseStart + phase * (smokeHeight * 1.6 - riseStart);
          const lean = phase * smokeHeight * 0.12;
          const cluster = isGate ? (card < Math.ceil(wantedCards / 2) ? -0.26 : 0.26) * target.footprintWidth : 0;
          const along = isGate ? (phase - 0.5) * target.footprintWidth * 0.12 : (phase - 0.5) * target.footprintWidth * 0.13;
          const x = target.x + axisX * (cluster + along) + lean;
          const z = target.z + axisZ * (cluster + along);
          const width = smokeHeight * (low ? 0.14 : 0.18);
          const opacity = (low ? 0.34 : 0.46) * (1 - phase * 0.65);
          this.writeSmoke(this.smoke, smokeCount++, x, target.baseY + rise, z, width, width * 1.75, opacity, this.smokeColor, 0);
        }
      } else {
        const wantedCards = isGate ? (low ? 6 : 12) : (low ? 5 : 9);
        const cards = Math.min(wantedCards, remainingSmoke);
        const clusterCount = isGate ? (low ? 2 : 3) : 1;
        const perCluster = Math.max(1, Math.ceil(wantedCards / clusterCount));
        for (let card = 0; card < cards; card++) {
          const clusterIndex = card % clusterCount;
          const slotInCluster = Math.floor(card / clusterCount);
          const phase = isGate
            ? (now * 0.21 + target.id * 0.071 + clusterIndex * 0.17 + slotInCluster / perCluster) % 1
            : (now * 0.21 + target.id * 0.071 + card / wantedCards) % 1;
          const sample = criticalSmokeCard(phase, smokeHeight, low);
          const clusterOffset = isGate
            ? (clusterCount === 2 ? (clusterIndex === 0 ? -0.24 : 0.24) : (clusterIndex - 1) * 0.28) * target.footprintWidth
            : 0;
          const along = (Math.sin(card * 2.3 + phase * 4) * (isGate ? 0.03 : 0.06)) * target.footprintWidth;
          const x = target.x + axisX * (clusterOffset + along) + sample.lean * 0.92;
          const z = target.z + axisZ * (clusterOffset + along) + sample.lean * 0.39;
          const sizeScale = low ? 0.78 : 1;
          const width = (isGate ? Math.max(sample.width, smokeHeight * (0.48 + phase * 0.42)) : sample.width) * sizeScale;
          const cardHeight = (isGate ? width * 1.15 : sample.cardHeight) * sizeScale;
          const opacity = sample.opacity * (0.94 + 0.06 * Math.sin(now * 2.1 + card));
          const spin = (card % 2 ? 1 : -1) * (0.18 + phase * 0.35);
          this.writeSmoke(this.thickSmoke, thickSmokeCount++, x, target.baseY + sample.rise, z, width, cardHeight, opacity, this.darkSmokeColor, spin);
        }
        fireCount = this.writeFlames(target, now, fireCount, camera);
        emberCount = this.writeEmbers(target, now, emberCount);
      }
    }

    this.smoke.mesh.count = smokeCount;
    this.thickSmoke.mesh.count = thickSmokeCount;
    this.fire.mesh.count = fireCount;
    this.embers.mesh.count = emberCount;
    this.markBatchUpdated(this.smoke, true);
    this.markBatchUpdated(this.thickSmoke, true);
    this.markBatchUpdated(this.fire, true);
    this.markBatchUpdated(this.embers, true);
    this.writeRubble();
  }

  private writeDustColumn(event: StructureCollapseEvent, age: number, count: number) {
    const low = this.quality === 'low';
    const desiredLayers = event.spanDrop ? (low ? 6 : 10) : (low ? 7 : 12);
    const layers = Math.min(desiredLayers, Math.max(0, this.smokeLimit - count));
    if (layers <= 0) return count;
    const progress = Math.max(0, Math.min(1, age / event.duration));
    const baseOpacity = collapseDustOpacity(age, event.duration, event.spanDrop, low);
    if (baseOpacity <= 0) return count;
    const riseHeight = event.spanDrop ? Math.min(1.5, event.height * 0.25) : event.height * 2;
    const axisLength = Math.hypot(event.spanAxisX, event.spanAxisZ);
    const axisX = axisLength > 0.001 ? event.spanAxisX / axisLength : 1;
    const axisZ = axisLength > 0.001 ? event.spanAxisZ / axisLength : 0;
    const lowScale = low ? 0.74 : 1;
    for (let index = 0; index < layers && count < this.smokeLimit; index++) {
      const fraction = (index + 0.5) / layers;
      const rise = event.spanDrop
        ? Math.min(riseHeight, progress * riseHeight * (0.45 + fraction * 0.55))
        : 0.4 + progress * riseHeight * fraction;
      const spread = event.spanDrop ? (fraction - 0.5) * event.footprintWidth * 0.94 : ((index % 3) - 1) * event.footprintWidth * 0.14;
      const jitter = Math.sin(age * 2.1 + index * 2.7) * (event.spanDrop ? 0.25 : event.footprintWidth * 0.05);
      const x = event.x + axisX * (spread + jitter) + progress * (event.spanDrop ? 0.5 : event.footprintWidth * 0.08);
      const z = event.z + axisZ * (spread + jitter) + progress * 0.1;
      const width = event.spanDrop
        ? Math.max(1.2, event.footprintWidth / layers * 1.8) * lowScale
        : event.footprintWidth * (0.48 + 0.28 * fraction) * lowScale;
      const cardHeight = event.spanDrop ? 0.85 : Math.max(2.4, event.height * 0.46);
      const opacity = baseOpacity * (0.8 + 0.2 * (1 - fraction));
      const spin = (index % 2 ? 0.25 : -0.25) + Math.sin(age + index) * 0.15;
      this.writeSmoke(this.smoke, count++, x, event.baseY + Math.max(0.06, rise), z, width, cardHeight, opacity, this.smokeColor, spin);
    }
    return count;
  }

  private writeSmoke(
    batch: Batch,
    index: number,
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    opacity: number,
    color = this.smokeColor,
    spin = 0,
  ) {
    this.cameraFacing.position.set(x, y, z);
    this.cameraFacing.quaternion.copy(this.currentCamera!.quaternion);
    if (spin !== 0) this.cameraFacing.rotateZ(spin);
    this.cameraFacing.scale.set(width, height, 1);
    this.cameraFacing.updateMatrix();
    batch.mesh.setMatrixAt(index, this.cameraFacing.matrix);
    batch.mesh.setColorAt(index, color);
    (batch.mesh.geometry.getAttribute('instanceOpacity') as THREE.InstancedBufferAttribute).array[index] = opacity;
  }

  private writeFlames(target: StructureDamageAnchor, now: number, count: number, camera: THREE.Camera) {
    const isGate = target.spanAxisX !== undefined || target.spanAxisZ !== undefined;
    const low = this.quality === 'low';
    const limit = low ? 3 : this.quality === 'medium' ? 4 : 5;
    const flames = Math.min(limit, this.fireLimit - count);
    if (flames <= 0) return count;
    const slots = flameSlotPlacements(isGate, flames);
    const axisLength = Math.hypot(target.spanAxisX ?? 1, target.spanAxisZ ?? 0) || 1;
    const axisX = (target.spanAxisX ?? 1) / axisLength;
    const axisZ = (target.spanAxisZ ?? 0) / axisLength;
    const rawCamX = camera.position.x - target.x, rawCamZ = camera.position.z - target.z;
    const camLen = Math.hypot(rawCamX, rawCamZ);
    const camDirX = camLen > 1e-4 ? rawCamX / camLen : 0;
    const camDirZ = camLen > 1e-4 ? rawCamZ / camLen : 1;
    const perpX = camDirZ, perpZ = -camDirX;
    const wallNormalDot = -axisZ * camDirX + axisX * camDirZ;
    const wallNormalX = wallNormalDot >= 0 ? -axisZ : axisZ;
    const wallNormalZ = wallNormalDot >= 0 ? axisX : -axisX;
    const wallHeight = target.wallHeight ?? target.height;
    const wallThickness = target.wallThickness ?? Math.max(1.2, wallHeight * 0.35);
    const opacityAttr = this.fire.mesh.geometry.getAttribute('instanceOpacity') as THREE.InstancedBufferAttribute;

    for (let index = 0; index < slots.length; index++) {
      const slot = slots[index];
      const flickerA = 0.5 + 0.5 * Math.sin(now * 11.3 + index * 2.17 + target.id * 0.73);
      const flickerB = 0.5 + 0.5 * Math.cos(now * 15.7 + index * 1.61 + target.id * 0.41);
      const sway = 0.14 * Math.sin(now * 6.8 + index * 1.93 + target.id * 0.53);
      const flameRefHeight = isGate ? wallHeight : target.height;
      const width = flameRefHeight * slot.widthScale * (low ? 0.78 : 1) * (0.82 + 0.34 * flickerA);
      const height = flameRefHeight * slot.heightScale * (low ? 0.8 : 1) * (0.78 + 0.44 * flickerB);
      const posX = isGate
        ? target.x + axisX * (slot.along * target.footprintWidth) + wallNormalX * (slot.outward * wallThickness)
        : target.x + perpX * (slot.along * target.footprintWidth) + camDirX * (slot.outward * target.footprintWidth);
      const posZ = isGate
        ? target.z + axisZ * (slot.along * target.footprintWidth) + wallNormalZ * (slot.outward * wallThickness)
        : target.z + perpZ * (slot.along * target.footprintWidth) + camDirZ * (slot.outward * target.footprintWidth);
      this.cameraFacing.position.set(posX, target.baseY + flameRefHeight * slot.heightFrac, posZ);
      this.cameraFacing.quaternion.copy(camera.quaternion);
      this.cameraFacing.rotateZ(sway);
      this.cameraFacing.scale.set(width, height, 1);
      this.cameraFacing.updateMatrix();
      this.fire.mesh.setMatrixAt(count + index, this.cameraFacing.matrix);
      this.fire.mesh.setColorAt(count + index, this.flameTint);
      opacityAttr.array[count + index] = (low ? 0.72 : 0.85) + 0.15 * flickerA;
    }
    return count + slots.length;
  }

  private writeEmbers(target: StructureDamageAnchor, now: number, count: number) {
    const isGate = target.spanAxisX !== undefined || target.spanAxisZ !== undefined;
    const low = this.quality === 'low';
    const wanted = low ? 5 : this.quality === 'medium' ? 10 : 16;
    const available = Math.min(wanted, this.emberLimit - count);
    if (available <= 0) return count;
    const axisLength = Math.hypot(target.spanAxisX ?? 1, target.spanAxisZ ?? 0) || 1;
    const axisX = (target.spanAxisX ?? 1) / axisLength;
    const axisZ = (target.spanAxisZ ?? 0) / axisLength;
    const refHeight = isGate ? (target.wallHeight ?? target.height) : target.height;
    for (let index = 0; index < available; index++) {
      const phase = (now * 0.68 + target.id * 0.037 + index / available) % 1;
      const along = isGate ? ((index % 5) - 2) * 0.14 * target.footprintWidth : ((index % 5) - 2) * target.footprintWidth * 0.08;
      const side = ((index % 4) - 1.5) * (isGate ? 0.25 : target.footprintWidth * 0.09);
      const y = target.baseY + refHeight * (0.18 + phase * 1.25);
      const drift = phase * refHeight * 0.28;
      const size = (0.14 + (index % 4) * 0.045) * (1 - phase * 0.45);
      const color = index % 3 === 0 ? this.hotEmberColor : this.emberColor;
      this.writeSolid(
        this.embers,
        count++,
        target.x + axisX * (along + drift) - axisZ * side,
        y,
        target.z + axisZ * (along + drift) + axisX * side,
        size,
        size * (1.35 + phase * 0.35),
        (1 - phase) * 0.92,
        color,
      );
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

  private rubbleColorForPiece(tone: RubbleTone, teamColor: string | undefined, index: number): THREE.Color {
    const shade = 0.92 + (index % 4) * 0.05;
    if (tone === 'charred') return this.scratchColor.copy(this.charredStoneColor).multiplyScalar(shade);
    if (tone === 'darkStone') return this.scratchColor.copy(this.darkStoneColor).multiplyScalar(shade);
    if (tone === 'roof' && teamColor) {
      return this.scratchColor.set(teamColor).lerp(this.charredStoneColor, 0.32).multiplyScalar(shade);
    }
    return this.scratchColor.copy(this.stoneColor).multiplyScalar(shade);
  }

  private writeRubble() {
    let count = 0;
    for (const site of this.rubbleSites) {
      const axisLength = Math.hypot(site.spanAxisX, site.spanAxisZ) || 1;
      const axisX = site.spanAxisX / axisLength, axisZ = site.spanAxisZ / axisLength;
      const yawOffset = Math.atan2(-axisZ, axisX);
      for (let index = 0; index < site.pieces.length; index++) {
        if (count >= this.rubble.capacity) break;
        const piece = site.pieces[index];
        const worldX = site.x + piece.x * axisX - piece.z * axisZ;
        const worldZ = site.z + piece.x * axisZ + piece.z * axisX;
        const base = this.map?.terrain ? surfaceHeight(this.map, worldX, worldZ) : site.baseY;
        this.solidDummy.position.set(worldX, base + piece.y, worldZ);
        this.solidDummy.rotation.set(piece.tiltX, piece.rotation + yawOffset, piece.tiltZ);
        this.solidDummy.scale.set(piece.scaleX, piece.scaleY, piece.scaleZ);
        this.solidDummy.updateMatrix();
        this.rubble.mesh.setMatrixAt(count, this.solidDummy.matrix);
        this.rubble.mesh.setColorAt(count, this.rubbleColorForPiece(piece.tone, site.teamColor, index));
        count++;
      }
    }
    this.rubble.mesh.count = count;
    this.markBatchUpdated(this.rubble, false);
  }

  private markBatchUpdated(batch: Batch, hasOpacity: boolean) {
    batch.mesh.instanceMatrix.needsUpdate = true;
    if (batch.mesh.instanceColor) batch.mesh.instanceColor.needsUpdate = true;
    if (hasOpacity) (batch.mesh.geometry.getAttribute('instanceOpacity') as THREE.InstancedBufferAttribute).needsUpdate = true;
  }

  dispose() {
    for (const batch of [this.smoke, this.thickSmoke, this.fire, this.embers, this.rubble]) {
      batch.mesh.removeFromParent();
      batch.mesh.geometry.dispose();
      (batch.mesh.material as THREE.Material).dispose();
    }
    this.smokeTexture.dispose();
    this.thickSmokeTexture.dispose();
    this.flameTexture.dispose();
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
