import * as THREE from 'three';
import { walkableOnMap, type Point, type World } from '../game/core';
import { surfaceHeight } from './terrain-relief';
import type { MapDefinition } from '../game/maps';
import { hasUnitFlag, isArmyUnit, isBossKind } from '../game/units';
import { cameraPointInFrustum, landSmokePositions, matchStartHazeOpacity, QUALITY, type Quality } from './graphics';

interface SmokeSource extends Point { y: number }
interface FightAnchor extends Point { count: number }

function smokeCardTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d')!;
  const wisps = [
    [48, 58, 42, 0.35], [78, 48, 34, 0.27], [68, 78, 31, 0.25],
    [36, 80, 24, 0.19], [90, 74, 25, 0.17],
  ];
  for (const [x, y, radius, alpha] of wisps) {
    const gradient = context.createRadialGradient(x, y, 1, x, y, radius);
    gradient.addColorStop(0, `rgba(255,255,255,${alpha * 0.42})`);
    gradient.addColorStop(0.35, `rgba(255,255,255,${alpha * 0.25})`);
    gradient.addColorStop(0.76, `rgba(255,255,255,${alpha * 0.07})`);
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function hollowPositions(map: MapDefinition): Point[] {
  const ravines = map.ravines
    .filter(points => points.length > 0)
    .map(points => points[Math.floor(points.length / 2)]);
  const baseApproaches = map.lanes.map(lane => ({
    x: lane.from.x + (lane.to.x - lane.from.x) * 0.24,
    z: lane.from.z + (lane.to.z - lane.from.z) * 0.24,
  }));
  return [...ravines, ...baseApproaches];
}

function fightingAnchors(world: World, map: MapDefinition, camera: THREE.Camera, projected: THREE.Vector3): FightAnchor[] {
  const cells = new Map<string, { x: number; z: number; count: number }>();
  for (const unit of world.units) {
    if (unit.hp <= 0 || !(isArmyUnit(unit.kind) || isBossKind(unit.kind))) continue;
    if (unit.target === undefined && unit.autoTarget === undefined && unit.attackTimer <= 0 && unit.order !== 'attack') continue;
    const cellX = Math.floor(unit.x / 14), cellZ = Math.floor(unit.z / 14), key = `${cellX},${cellZ}`;
    const cell = cells.get(key) ?? { x: 0, z: 0, count: 0 };
    cell.x += unit.x; cell.z += unit.z; cell.count++;
    cells.set(key, cell);
  }
  const candidates = [...cells.values()]
    .filter(cell => cell.count >= 2)
    .map(cell => ({ x: cell.x / cell.count, z: cell.z / cell.count, count: cell.count }))
    .sort((a, b) => b.count - a.count);
  return candidates.filter(anchor => {
    if (!landSmokePositions([anchor], point => walkableOnMap(point, map), 1, 5).length) return false;
    projected.set(anchor.x, surfaceHeight(map, anchor.x, anchor.z) + 2, anchor.z).project(camera);
    return cameraPointInFrustum(projected.x, projected.y, projected.z);
  });
}

/** One pooled card mesh for ground haze, battle columns and structure chimneys. */
export class BattleAtmosphere {
  private readonly maxCapacity = QUALITY.high.smokeCards;
  private readonly smokeMesh: THREE.InstancedMesh;
  private readonly tintAttribute: THREE.InstancedBufferAttribute;
  private readonly instanceParams: THREE.InstancedBufferAttribute;
  private readonly dummy = new THREE.Object3D();
  private readonly projected = new THREE.Vector3();
  private readonly fogQuaternion = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  private readonly billboardQuaternion = new THREE.Quaternion();
  private readonly leanQuaternion = new THREE.Quaternion();
  private readonly leanAxis = new THREE.Vector3(0, 0, 1);
  private readonly floorSmoke = new THREE.Color('#625b53');
  private readonly quietSmoke = new THREE.Color('#6d655d');
  private readonly battleSmoke = new THREE.Color('#995b3c');
  private readonly smokeColor = new THREE.Color();
  private readonly hollows: Point[];
  private cardLimit: number = QUALITY.medium.smokeCards;

  constructor(scene: THREE.Scene, private readonly map: MapDefinition) {
    this.hollows = landSmokePositions(hollowPositions(map), point => walkableOnMap(point, map), 6, 5.3);
    const geometry = new THREE.PlaneGeometry(1, 1);
    this.tintAttribute = new THREE.InstancedBufferAttribute(new Float32Array(this.maxCapacity * 4), 4);
    this.instanceParams = new THREE.InstancedBufferAttribute(new Float32Array(this.maxCapacity * 4), 4);
    geometry.setAttribute('instanceTint', this.tintAttribute);
    geometry.setAttribute('instanceParams', this.instanceParams);
    const material = new THREE.ShaderMaterial({
      uniforms: { smokeMap: { value: smokeCardTexture() } },
      vertexShader: `
        #include <common>
        attribute vec4 instanceTint;
        attribute vec4 instanceParams;
        varying vec2 vUv;
        varying vec4 vTint;
        varying vec4 vParams;
        void main() {
          vUv = uv;
          vTint = instanceTint;
          vParams = instanceParams;
          vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform sampler2D smokeMap;
        varying vec2 vUv;
        varying vec4 vTint;
        varying vec4 vParams;
        void main() {
          vec4 smoke = texture2D(smokeMap, vUv);
          float opacity = smoke.a * vParams.x;
          if (opacity < 0.003) discard;
          gl_FragColor = vec4(vTint.rgb, opacity);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.smokeMesh = new THREE.InstancedMesh(geometry, material, this.maxCapacity);
    this.smokeMesh.name = 'pooled_battle_smoke_cards';
    this.smokeMesh.frustumCulled = false;
    this.smokeMesh.castShadow = false;
    this.smokeMesh.receiveShadow = false;
    this.smokeMesh.count = 0;
    scene.add(this.smokeMesh);
  }

  get drawCallCount() { return this.smokeMesh.count > 0 ? 1 : 0; }

  setQuality(quality: Quality) {
    this.cardLimit = QUALITY[quality].smokeCards;
  }

  update(world: World, camera: THREE.Camera, elapsedSeconds: number, largeBattleMix: number, fightingUnitsOnScreen: number) {
    let cardIndex = 0;
    const max = this.cardLimit;
    const hazeOpacity = matchStartHazeOpacity(elapsedSeconds);
    const battleAnchors = fightingAnchors(world, this.map, camera, this.projected);
    const battleStrength = Math.min(1, Math.max(0, fightingUnitsOnScreen / 40));
    this.smokeColor.copy(this.quietSmoke).lerp(this.battleSmoke, largeBattleMix);

    // A couple of soft, tall, leaning columns mark the active melee itself.
    const columnLimit = this.cardLimit >= 64 ? 4 : this.cardLimit >= 32 ? 3 : 2;
    for (const anchor of battleAnchors.slice(0, columnLimit)) {
      if (cardIndex + 1 >= max) break;
      const phase = elapsedSeconds * 0.24 + anchor.x * 0.03 + anchor.z * 0.02;
      const lean = 0.12 + largeBattleMix * 0.3;
      const height = 5.5 + largeBattleMix * 2.5;
      const alpha = (0.12 + largeBattleMix * 0.055) * Math.max(0.35, battleStrength);
      for (let segment = 0; segment < 2; segment++) {
        const y = surfaceHeight(this.map, anchor.x, anchor.z) + 2.8 + segment * 2.1 + (phase % 1) * 1.2;
        const offset = segment * 0.42;
        this.setCard(cardIndex++, camera, anchor.x + Math.sin(phase + offset) * lean * (segment + 1), y,
          anchor.z + Math.cos(phase + offset) * lean * (segment + 1), 1.35 + segment * 0.55,
          height / 2.2, this.billboardRotation(camera, lean), this.smokeColor, alpha * (segment === 0 ? 1 : 0.68));
      }
    }

    // Owned structures get thin, vertical chimney wisps, ranked by camera distance.
    const chimneys: SmokeSource[] = [];
    for (const structure of world.structures) {
      if (world.players[structure.team]?.eliminated || !walkableOnMap(structure, this.map)) continue;
      const base = surfaceHeight(this.map, structure.x, structure.z);
      this.projected.set(structure.x, base + 5.4, structure.z).project(camera);
      if (!cameraPointInFrustum(this.projected.x, this.projected.y, this.projected.z)) continue;
      chimneys.push({ x: structure.x, z: structure.z, y: base + 4.7 });
    }
    for (const unit of world.units) {
      if (unit.hp <= 0 || !hasUnitFlag(unit.kind, 'keep') || world.players[unit.team]?.eliminated) continue;
      if (!walkableOnMap(unit, this.map)) continue;
      const base = surfaceHeight(this.map, unit.x, unit.z);
      this.projected.set(unit.x, base + 7.4, unit.z).project(camera);
      if (!cameraPointInFrustum(this.projected.x, this.projected.y, this.projected.z)) continue;
      chimneys.push({ x: unit.x, z: unit.z, y: base + 6.6 });
    }
    chimneys.sort((a, b) => this.cameraDistance(a, camera) - this.cameraDistance(b, camera));
    for (const source of chimneys) {
      if (cardIndex >= max) break;
      const phase = (elapsedSeconds * 0.22 + source.x * 0.021 + source.z * 0.017) % 1;
      this.setCard(cardIndex++, camera, source.x + Math.sin(phase) * 0.08, source.y + phase * 1.7, source.z,
        0.38, 1.75, this.billboardRotation(camera, 0), this.quietSmoke, 0.15);
    }

    // Low haze follows land-based fights, then settles at land hollows along base approaches.
    for (const anchor of battleAnchors.slice(0, Math.min(4, max - cardIndex))) {
      if (cardIndex >= max) break;
      this.setCard(cardIndex++, camera, anchor.x, surfaceHeight(this.map, anchor.x, anchor.z) + 0.34, anchor.z, 8.5, 4.8, this.fogQuaternion,
        this.floorSmoke, hazeOpacity * (0.18 + battleStrength * 0.08));
    }
    for (const hollow of this.hollows) {
      if (cardIndex >= max) break;
      const base = surfaceHeight(this.map, hollow.x, hollow.z);
      this.projected.set(hollow.x, base + 0.5, hollow.z).project(camera);
      if (!cameraPointInFrustum(this.projected.x, this.projected.y, this.projected.z)) continue;
      this.setCard(cardIndex++, camera, hollow.x, base + 0.31, hollow.z, 9.5, 4.2, this.fogQuaternion,
        this.floorSmoke, hazeOpacity * 0.16);
    }

    this.smokeMesh.count = cardIndex;
    this.smokeMesh.instanceMatrix.needsUpdate = true;
    this.tintAttribute.needsUpdate = true;
    this.instanceParams.needsUpdate = true;
  }

  private cameraDistance(source: SmokeSource, camera: THREE.Camera) {
    return this.projected.set(source.x, source.y, source.z).distanceTo(camera.position);
  }

  private billboardRotation(camera: THREE.Camera, lean: number) {
    this.billboardQuaternion.copy(camera.quaternion);
    if (lean) this.billboardQuaternion.multiply(this.leanQuaternion.setFromAxisAngle(this.leanAxis, lean));
    return this.billboardQuaternion;
  }

  private setCard(index: number, _camera: THREE.Camera, x: number, y: number, z: number, width: number, height: number,
    quaternion: THREE.Quaternion, color: THREE.Color, opacity: number) {
    this.dummy.position.set(x, y, z);
    this.dummy.quaternion.copy(quaternion);
    this.dummy.scale.set(width, height, 1);
    this.dummy.updateMatrix();
    this.smokeMesh.setMatrixAt(index, this.dummy.matrix);
    const tintOffset = index * 4;
    this.tintAttribute.array[tintOffset] = color.r;
    this.tintAttribute.array[tintOffset + 1] = color.g;
    this.tintAttribute.array[tintOffset + 2] = color.b;
    this.tintAttribute.array[tintOffset + 3] = 1;
    const paramsOffset = index * 4;
    this.instanceParams.array[paramsOffset] = opacity;
    this.instanceParams.array[paramsOffset + 1] = 0;
    this.instanceParams.array[paramsOffset + 2] = 0;
    this.instanceParams.array[paramsOffset + 3] = 0;
  }

  dispose() {
    this.smokeMesh.removeFromParent();
    this.smokeMesh.geometry.dispose();
    const material = this.smokeMesh.material as THREE.ShaderMaterial;
    (material.uniforms.smokeMap.value as THREE.Texture).dispose();
    material.dispose();
  }
}
