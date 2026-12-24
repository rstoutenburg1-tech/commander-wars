import * as THREE from 'three';
import { TEAMS, clamp, walkableOnMap, type Effect, type Point, type Unit, type World, type Structure, type Gate } from '../game/core';
import { mapLane, type MapDefinition } from '../game/maps';
import { CartoonArt } from './cartoon-art';
import { createAssetBuilding, createAssetGate, createAssetTroop, createBoss, createCavalry, createPipelineGate, createPipelineKeep, createPipelineStructure, poseCavalryRider, setPipelineStructureStage, syncCavalryMount, type UnitRig } from './cartoon-models';
import { type RuntimeAssets } from './asset-loader';
import { advanceLargeBattleGrade, animationBlendDuration, type AnimationBlendState, animationClip, assetForKeep, assetForKind, assetForStructure, cameraPointInFrustum, deathPresentation, gradeState, HIT_FEEDBACK_DURATION, hitFlashIntensity, hitIsInsideFront90, HORSE_GAIT_HYSTERESIS, HORSE_GAIT_THRESHOLD, HORSE_MODEL_SCALE, horseAnimationClip, KNOCKBACK_DISTANCE, KNOCKBACK_DURATION, knockbackOffset, lateAfternoonKeyPosition, locomotionClipDuration, locomotionCyclePhaseRate, type LocomotionGait, locomotionReferenceSpeed, locomotionTimeScale, matchStartExposure, meleeAnimationTimeAt, meleeAnimationTiming, type MeleeAnimationTiming, meleeAttackTimeAt, mixerStep, QUALITY, selectLocomotionGait, shadowPolicyForQuality, type ShadowRole, smoothObservedSpeed, teamColour } from './graphics';
import { BattleAtmosphere } from './battle-atmosphere';
import { applyHeightHaze } from './height-haze';
import { BattlefieldPostProcessing } from './post-processing';
import { teamClothColor, teamHex } from './team-palette';
import { createCartoonMap, type CartoonMapScene } from './cartoon-map';
import { battleScarCap, capBattleScars, WORLD_PALETTE as W, type ScarQuality } from './terrain-palette';
import { CartoonEffects, type EffectView } from './cartoon-effects';
import { freezeStaticObject } from './static-scene';
import { setOrderTargetFlash, setSelectionLift } from './selection-material';
import { drapeDisc, slopeMatrix, surfaceHeight, terrainRelief } from './terrain-relief';
import { collectMeshCandidates, collectVisiblePickableMeshes, pickGround } from './picking';
import { hasUnitFlag, isArmyUnit, isBossKind, unitDefinition, unitDefinitionWithFlag, type UnitModelType } from '../game/units';
import { auraRingData, type AuraRingData } from '../game/abilities';
import { STRUCTURES, hasTerritoryPanel } from '../game/structures';
import { PIPELINE_GATE_OPEN_ASSET, PIPELINE_GATE_STAGES, PIPELINE_KEEP_STAGES, gateFitWidth, pipelineAssetForStructure } from './pipeline-assets';
import { createOrderMarkerState, ORDER_MARKER_LIFT, orderMarkerVisual, sampleGroundHeight, targetFlashIntensity, type OrderMarkerState } from './order-marker';
import { advanceDamageNumbers, createDamageNumberState, DAMAGE_NUMBER_DURATION, DAMAGE_NUMBER_LIMIT, DAMAGE_NUMBER_RISE, observeDamage, setDamageNumbersEnabled as setDamageNumberStateEnabled, type DamageNumberState } from './damage-numbers';
import { viewDimensions, orbitCameraPosition } from './camera-orbit';
import { GroundDecals } from './ground-decals';
import { BloodSpray } from './blood-spray';
import { type CorpseAppearance, prepareCorpseMaterials, setCorpseDarkening, setCorpseOpacity } from './corpse-materials';
import { CORPSE_SINK_DURATION, CORPSE_SINK_START, corpseCap, corpseDarkeningAmount, corpseOpacity, corpseSinkOffset, corpsesToSinkEarly, DEATH_TURN_DURATION, deathVariation, deathYaw, groundStainCap, lerpYaw } from './remains';
import { collapseProgress, screenShakeOffset, structureDamageStage, type ScreenShakeEvent } from './structure-damage';
import { setStructureDamageTint, StructureEffects, type StructureDamageAnchor } from './structure-effects';
import { PROXY_LAYER, ProxyInstancer } from './proxy-instancer';

/** Flat Maps retain their original raised islands. Terrain meshes use the authored datum. */
export function modelHeight(map: MapDefinition, x: number, z: number, garrison = false) {
  if (!map.terrain) return garrison ? 6.76 : 0.24;
  return surfaceHeight(map, x, z) + (garrison ? 6.5 : 0);
}

interface UnitView {
  root: THREE.Group; model: THREE.Group; shadow?: THREE.Mesh; pickCandidates: THREE.Mesh[]; ring: THREE.Mesh; bar: THREE.Group; fill: THREE.Mesh; rig?: UnitRig; state: string; kind: string; label?: THREE.Sprite;
  structureHeight?: number; structureFootprintWidth?: number; structureWallHeight?: number; structureWallThickness?: number; structureSite?: number;
  lastX: number; lastZ: number; lastTimer: number; lastHp: number; lastAnimTime: number; walkPhase: number; lastBossFootfall: number; movingUntil: number; attackStarted: number; attackUntil: number; hitUntil: number; hitStarted: number; knockbackX: number; knockbackZ: number; feedbackMaterials: THREE.MeshStandardMaterial[]; smoothedSpeed: number; gait: LocomotionGait; attackKind?: string;
  lastUnit?: Unit; aura?: THREE.Group; buffAuras?: { id: string; ring: THREE.Mesh; emblem: THREE.Group }[];
}
type DrawCallCategory = 'world' | 'terrain' | 'decor' | 'units' | 'structures' | 'effects' | 'other';
type DrawCallCategoryCounts = Record<DrawCallCategory, number> & { unclassified: number };
const TEAM_DISC_CAPACITY = 256;
const DEFAULT_UNIT_RING_SCALE = 1.55;
const IMPACT_SCAR_RADIUS = 1.15;
interface BattleScarMark { x: number; z: number; radius: number; rotation: number; color: string }
interface StructureView { root: THREE.Group; model: THREE.Group; pickCandidates: THREE.Mesh[]; ring: THREE.Mesh; level: number; team: number; label: THREE.Sprite }
interface DeathView { root: THREE.Group; rootY: number; start: number; sinkAt: number; remains: boolean; yawFrom: number; yawTo: number; appearance: CorpseAppearance; lastMixerUpdate: number; ring: THREE.Material; aura: THREE.Material[]; corpseMaterials: THREE.Material[]; mixer?: THREE.AnimationMixer; horseMixer?: THREE.AnimationMixer; toppleBoss: boolean; unitId?: number; structureSite?: number; collapseMode?: 'sink' | 'span-drop'; collapseStart?: number; collapseDuration?: number; collapseHeight?: number; collapseSpanDistance?: number; collapseSpans?: THREE.Object3D[]; collapseComplete?: boolean }
/** Unit position and the direction of the blow, away from the attacker. */
function unitHitDirection(w: World, unit: Unit) {
  let source: Unit | undefined;
  for (let i = w.effects.length - 1; i >= 0 && !source; i--) {
    const effect = w.effects[i];
    if (effect.target === unit.id && effect.source !== undefined && (effect.kind === 'melee' || effect.kind === 'impact' || effect.kind === 'charge' || effect.kind === 'arrow' || effect.kind === 'shot'))
      source = w.units.find(candidate => candidate.id === effect.source);
  }
  let x = source ? unit.x - source.x : -Math.sin(unit.facing), z = source ? unit.z - source.z : -Math.cos(unit.facing);
  const length = Math.hypot(x, z);
  if (length > 0.001) { x /= length; z /= length; } else { x = -Math.sin(unit.facing); z = -Math.cos(unit.facing); }
  return { x, z, source };
}
type AuraEmblemStyle = AuraRingData['emblem']['style'];
function createOrderTargetTickGeometry() {
  const positions: number[] = [];
  const indices: number[] = [];
  const addArm = (startX: number, startY: number, endX: number, endY: number) => {
    const dx = endX - startX, dy = endY - startY;
    const length = Math.hypot(dx, dy) || 1;
    const halfWidth = 0.025;
    const px = -dy / length * halfWidth, py = dx / length * halfWidth;
    const first = positions.length / 3;
    positions.push(startX + px, startY + py, 0, startX - px, startY - py, 0,
      endX + px, endY + py, 0, endX - px, endY - py, 0);
    indices.push(first, first + 1, first + 2, first + 1, first + 3, first + 2);
  };
  for (let index = 0; index < 4; index++) {
    const angle = index * Math.PI / 2;
    const radialX = Math.cos(angle), radialY = Math.sin(angle);
    const tangentX = -radialY, tangentY = radialX;
    const tipX = radialX * 0.52, tipY = radialY * 0.52;
    for (const side of [-1, 1]) {
      addArm(radialX * 0.8 + tangentX * side * 0.13, radialY * 0.8 + tangentY * side * 0.13, tipX, tipY);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
const AURA_EMBLEM_BUILDERS: Record<AuraEmblemStyle, (art: CartoonArt, group: THREE.Group, color: string) => void> = {
  flag: (art, group, color) => art.flag(group, color, -0.2, 0, 0, 0.8),
  chevrons: (art, group, color) => {
    for (const x of [-0.23, 0.23]) art.block(group, color, [x, 0, 0], [0.53, 0.14, 0.11], [0, 0, x > 0 ? -0.6 : 0.6]);
  },
  shield: (art, group, color) => {
    art.block(group, color, [0, 0, 0], [0.7, 0.9, 0.16]);
    art.block(group, '#e8f2d6', [0, 0, 0.12], [0.18, 0.68, 0.05]);
  },
};
const AURA_EMBLEM_OFFSETS = [{ x: -1.2, y: 3.8 }, { x: 0, y: 4.3 }, { x: 1.2, y: 3.9 }];

function animationBlendState(clip: string): AnimationBlendState {
  switch (clip) {
    case 'Idle': return 'idle';
    case 'Walk': return 'walk';
    case 'Running_A': case 'Gallop': return 'run';
    case 'Hit_A': case 'Idle_HitReact1': return 'hit';
    case 'Death_A': case 'Death': return 'death';
    default: return 'attack';
  }
}

function blendClip(actions: Map<string, THREE.AnimationAction>, fromClip: string | undefined, toClip: string, duration: number, oneShot = false): boolean {
  const next = actions.get(toClip);
  if (!next) return false;
  const alreadyRunning = next.isRunning();
  const previous = fromClip ? actions.get(fromClip) : undefined;
  if (!alreadyRunning) {
    next.reset();
    const fromState = fromClip ? animationBlendState(fromClip) : 'idle';
    const toState = animationBlendState(toClip);
    const oldDuration = previous?.getClip().duration ?? 0;
    const newDuration = next.getClip().duration;
    if ((fromState === 'walk' || fromState === 'run') && (toState === 'walk' || toState === 'run') && oldDuration > 0 && newDuration > 0) {
      next.time = (previous!.time / oldDuration) * newDuration;
    }
  }
  if (oneShot) { next.setLoop(THREE.LoopOnce, 1); next.clampWhenFinished = true; }
  next.fadeIn(duration).play();
  if (previous && previous !== next) previous.fadeOut(duration);
  return true;
}

export type PickTarget = { id?: number; territorySite?: number };

export function claimedKeepOwners(w: World) {
  return new Map(w.territories
    .filter(t => hasTerritoryPanel(w, t.site) && t.owner !== null && !w.players[t.owner].eliminated)
    .map(t => [t.site, t.owner!]));
}

export type Quality = 'low' | 'medium' | 'high';
export class Battlefield {
  readonly renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  readonly scene = new THREE.Scene();
  private proxies = new ProxyInstancer(this.scene, { onBatchCreated: mesh => this.trackDrawCalls(mesh, 'units') });
  private healthBarFillMaterial = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  /** WC3-style view: fixed 55° tilt, no rotation, zoom moves the camera along its view ray. */
  readonly camera: THREE.PerspectiveCamera;
  private readonly dimensions: ReturnType<typeof viewDimensions>;
  static readonly TILT = 55 * Math.PI / 180;
  readonly canvas = this.renderer.domElement;
  readonly focus = new THREE.Vector3();
  readonly keys = new Set<string>();
  /** Screen-edge pan direction in screen axes, set by the input layer (-1, 0 or 1 each). */
  readonly edge = { x: 0, y: 0 };
  /** Height in world units of the view slice through the focus point. */
  zoom: number;
  private ray = new THREE.Raycaster();
  private rayNdc = new THREE.Vector2();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private views = new Map<number, UnitView>();
  private structures = new Map<number, StructureView>();
  private claimedKeeps = new Map<number, StructureView>();
  private pickScratch: THREE.Mesh[] = [];
  private pickHits: THREE.Intersection[] = [];
  private effects = new Map<Effect, EffectView>();
  private orderMarkerState: OrderMarkerState = createOrderMarkerState();
  private orderMarkerMeshes = new Map<number, { group: THREE.Group; material: THREE.MeshBasicMaterial }>();
  private damageNumberState: DamageNumberState = createDamageNumberState();
  private damageNumberLayer: HTMLDivElement;
  private damageNumberElements: HTMLSpanElement[] = [];
  private damageNumberIds = new Int32Array(DAMAGE_NUMBER_LIMIT);
  private damageNumberVisibleSlots = new Uint8Array(DAMAGE_NUMBER_LIMIT);
  private damageNumberAnimations: (Animation | undefined)[] = new Array(DAMAGE_NUMBER_LIMIT);
  private damageNumberX = new Float32Array(DAMAGE_NUMBER_LIMIT);
  private damageNumberY = new Float32Array(DAMAGE_NUMBER_LIMIT);
  private damageProjectionPoint = new THREE.Vector3();
  private damageVisibilityPoint = new THREE.Vector3();
  private projectedUnitPoint = new THREE.Vector3();
  private sceneDrawCallCounts: DrawCallCategoryCounts = { world: 0, terrain: 0, decor: 0, units: 0, structures: 0, effects: 0, other: 0, unclassified: 0 };
  private shadowDrawCallCounts: DrawCallCategoryCounts = { world: 0, terrain: 0, decor: 0, units: 0, structures: 0, effects: 0, other: 0, unclassified: 0 };
  private captureSceneDrawCalls = false;
  private deaths: DeathView[] = [];
  private screenShakeEvents: ScreenShakeEvent[] = [];
  private screenShakeEnabled = true;
  private readonly renderCameraPosition = new THREE.Vector3();
  private readonly structureEffects: StructureEffects;
  private groundDecals: GroundDecals;
  private bloodSpray: BloodSpray;
  private lastWorldTime = 0;
  private art = new CartoonArt();
  private effectArt: CartoonEffects;
  private atmosphere: BattleAtmosphere;
  private postProcessing: BattlefieldPostProcessing;
  private ringGeometry = new THREE.RingGeometry(0.85, 1, 32);
  private orderTargetTickGeometry = createOrderTargetTickGeometry();
  private teamDiscGeometry = new THREE.CircleGeometry(1, 16);
  private teamDiscMaterial = new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true, transparent: true, opacity: 0.82, depthWrite: false });
  private teamDiscPool = new THREE.InstancedMesh(this.teamDiscGeometry, this.teamDiscMaterial, TEAM_DISC_CAPACITY);
  private teamDiscDummy = new THREE.Object3D();
  private teamDiscColor = new THREE.Color();
  private inverseRotation = new THREE.Quaternion();
  private battleScars: BattleScarMark[] = [];
  private scarSerial = 0;
  private battleScarsDirty = false;
  private scarDummy = new THREE.Object3D();
  private scarPool = new THREE.InstancedMesh(
    new THREE.CircleGeometry(1, 12),
    new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true, transparent: true, opacity: 0.58, depthWrite: false, side: THREE.DoubleSide }),
    battleScarCap('high'),
  );
  private quality: Quality = 'medium';
  private decorFrame = 0;
  private gltfDecor?: THREE.Group;
  private mapVisual?: CartoonMapScene;
  private showcase = false;
  private viewport = { left: 0, top: 0, right: 0, bottom: 0, width: 1, height: 1 };
  private frustum = new THREE.Frustum();
  private frustumMatrix = new THREE.Matrix4();
  private visibilityPoint = new THREE.Vector3();
  private lastRendererSize = { width: -1, height: -1, pixelRatio: -1 };
  private resizeObserver?: ResizeObserver;
  private orbitAngle = 0;
  private presentationSeconds = 0;
  private lastPresentationTime = 0;
  private largeBattleMix = 0;
  private disposed = false;
  private onScroll = () => this.refreshViewport();

  constructor(private container: HTMLElement, private assets: RuntimeAssets | undefined, private mapDefinition: MapDefinition) {
    this.structureEffects = new StructureEffects(this.scene, mapDefinition);
    this.groundDecals = new GroundDecals(groundStainCap('medium'), undefined, mapDefinition);
    this.bloodSpray = new BloodSpray(mapDefinition);
    this.effectArt = new CartoonEffects(this.scene, mapDefinition);
    const dimensions = viewDimensions(mapDefinition);
    this.dimensions = dimensions;
    this.zoom = dimensions.initialZoom;
    this.camera = new THREE.PerspectiveCamera(40, 1, dimensions.near, dimensions.far);
    this.healthBarFillMaterial.userData.sharedRuntimeMaterial = true;
    this.ray.layers.enable(PROXY_LAYER);
    this.focus.set(this.mapDefinition.territories[0].base.x, 0, this.mapDefinition.territories[0].base.z);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.setClearColor('#827466');
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.info.autoReset = false;
    this.scene.add(new THREE.HemisphereLight('#8A94A0', '#4A4038', 1.0));
    const sun = new THREE.DirectionalLight('#FFC489', 2.1);
    sun.shadow.camera.near = dimensions.near / 2;
    sun.shadow.camera.far = dimensions.far / 2;
    sun.castShadow = true; this.sun = sun; this.scene.add(sun);
    this.teamDiscPool.name = 'pooled_team_discs';
    this.teamDiscPool.count = 0;
    this.teamDiscPool.frustumCulled = false;
    this.teamDiscPool.castShadow = false;
    this.teamDiscPool.receiveShadow = false;
    this.teamDiscPool.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.teamDiscPool);
    this.trackDrawCalls(this.teamDiscPool, 'units');
    this.scarPool.name = 'pooled_battle_scars'; this.scarPool.count = 0; this.scarPool.frustumCulled = false;
    this.scarPool.castShadow = false; this.scarPool.receiveShadow = false;
    this.scarPool.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scarPool.userData.drawCallCategory = 'terrain';
    this.scene.add(this.scarPool); this.trackDrawCalls(this.scarPool, 'terrain');
    this.postProcessing = new BattlefieldPostProcessing(this.renderer, this.scene, this.camera);
    this.atmosphere = new BattleAtmosphere(this.scene, this.mapDefinition);
    for (const mesh of this.effectArt.batchMeshes) this.trackDrawCalls(mesh, 'effects');
    for (const mesh of this.structureEffects.batchMeshes) this.trackDrawCalls(mesh, 'effects');
    this.scene.add(this.groundDecals.mesh, this.bloodSpray.mesh);
    this.trackDrawCalls(this.groundDecals.mesh, 'effects'); this.trackDrawCalls(this.bloodSpray.mesh, 'effects');
    this.lastPresentationTime = performance.now() / 1000;
    container.append(this.canvas);
    this.damageNumberLayer = document.createElement('div');
    this.damageNumberLayer.id = 'damage-number-layer';
    this.damageNumberLayer.setAttribute('aria-hidden', 'true');
    for (let index = 0; index < DAMAGE_NUMBER_LIMIT; index++) {
      const element = document.createElement('span');
      element.className = 'damage-number'; element.hidden = true;
      this.damageNumberElements.push(element); this.damageNumberLayer.append(element);
    }
    container.append(this.damageNumberLayer);
    const map = createCartoonMap(this.art, this.mapDefinition, this.assets); this.mapVisual = map; this.gltfDecor = map.userData.gltfDecor; this.scene.add(map); this.trackDrawCalls(map, 'world'); applyHeightHaze(map); this.freezeStatic(map);
    this.label('TRADER’S HAVEN', this.mapDefinition.labels.merchant.x, this.mapDefinition.labels.merchant.z, 1, 12);
    this.label('IRON GOLEM ARENA', this.mapDefinition.labels.boss.x, this.mapDefinition.labels.boss.z, 0.8, 14);
    this.mapDefinition.labels.villages.forEach((position, i) => this.label(`${TEAMS[i].name.toUpperCase()} VILLAGE`, position.x, position.z, 0.7, 12, teamHex(i)));
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    window.addEventListener('scroll', this.onScroll, { passive: true });
    this.resize();
  }
  private makeLabel(text: string, width = 8, color = '#fff2cd') {
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 72;
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#273a46d9'; c.beginPath(); c.roundRect(3, 3, 506, 66, 15); c.fill();
    c.strokeStyle = '#d9b778'; c.lineWidth = 3; c.stroke();
    c.font = 'bold 30px Trebuchet MS, system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = color; c.fillText(text, 256, 38, 474);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true, toneMapped: false }));
    sprite.scale.set(width, width * 72 / 512, 1); return sprite;
  }
  private label(text: string, x: number, z: number, y: number, width: number, color?: string) {
    const sprite = this.makeLabel(text, width, color); sprite.position.set(x, y + surfaceHeight(this.mapDefinition, x, z), z); sprite.updateMatrix(); sprite.matrixAutoUpdate = false; this.scene.add(sprite); this.trackDrawCalls(sprite, 'world'); sprite.updateMatrixWorld(true); sprite.matrixWorldAutoUpdate = false;
  }
  resize() {
    if (this.disposed) return;
    const { width, height } = this.container.getBoundingClientRect();
    const pixelRatio = this.renderer.getPixelRatio();
    if (width !== this.lastRendererSize.width || height !== this.lastRendererSize.height || pixelRatio !== this.lastRendererSize.pixelRatio) {
      this.renderer.setSize(width, height);
      this.postProcessing.setSize(width, height, pixelRatio);
      this.lastRendererSize = { width, height, pixelRatio };
    }
    this.refreshViewport();
    this.camera.aspect = width / Math.max(height, 1);
    this.camera.updateProjectionMatrix(); this.updateCamera();
  }
  private refreshViewport() { const rect = this.canvas.getBoundingClientRect(); this.viewport = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width || 1, height: rect.height || 1 }; }
  getViewportRect() { return this.viewport; }
  /** Live remains counts for the bench readout and browser checks. */
  get remainsCounts() { return { corpses: this.deaths.filter(death => death.remains).length, stains: this.groundDecals.active, sprays: this.bloodSpray.live }; }
  private freezeStatic(root: THREE.Object3D) {
    freezeStaticObject(root);
  }
  private trackDrawCalls(root: THREE.Object3D, category: DrawCallCategory) {
    root.traverse(object => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.Sprite || object instanceof THREE.Line || object instanceof THREE.Points)) return;
      let objectCategory = category;
      for (let parent: THREE.Object3D | null = object; parent; parent = parent.parent) {
        const taggedCategory = parent.userData.drawCallCategory;
        if (taggedCategory === 'terrain' || taggedCategory === 'decor') { objectCategory = taggedCategory; break; }
      }
      const previous = object.onBeforeRender;
      object.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
        previous.call(object, renderer, scene, camera, geometry, material, group);
        if (this.captureSceneDrawCalls) this.sceneDrawCallCounts[objectCategory]++;
      };
      const previousShadow = object.onBeforeShadow;
      object.onBeforeShadow = (renderer, shadowedObject, camera, shadowCamera, geometry, material, group) => {
        previousShadow.call(object, renderer, shadowedObject, camera, shadowCamera, geometry, material, group);
        if (this.captureSceneDrawCalls) this.shadowDrawCallCounts[objectCategory]++;
      };
    });
  }
  get drawCallsByPass() {
    const passes = this.postProcessing.drawCallsByPass;
    const shadow = Object.values(this.shadowDrawCallCounts).reduce((sum, count) => sum + count, 0);
    return { ...passes, scene: Math.max(0, passes.scene - shadow), shadow };
  }
  get drawCallsByCategory() {
    const counts = { ...this.sceneDrawCallCounts, atmosphere: this.atmosphere.drawCallCount };
    const tracked = Object.values(counts).reduce((sum, count) => sum + count, 0);
    const shadow = Object.values(this.shadowDrawCallCounts).reduce((sum, count) => sum + count, 0);
    counts.unclassified += Math.max(0, this.postProcessing.drawCallsByPass.scene - shadow - tracked);
    return counts;
  }
  get proxyInstances() { return this.proxies.stats(); }
  isInCameraFrustum(point: Point) {
    const shown = 'id' in point && typeof point.id === 'number' ? this.views.get(point.id)?.root.position : undefined;
    const x = shown?.x ?? point.x, z = shown?.z ?? point.z;
    const base = this.mapDefinition.terrain ? shown?.y ?? surfaceHeight(this.mapDefinition, x, z) : 0;
    const projected = this.projectedUnitPoint.set(x, 1 + base, z).project(this.camera);
    return cameraPointInFrustum(projected.x, projected.y, projected.z);
  }
  /** Graphics quality controls resolution, shadows, pooled smoke cards, and post effects. */
  setQuality(quality: Quality) {
    this.quality = quality;
    this.mapVisual?.setLowDetail(quality === 'low');
    const settings = QUALITY[quality];
    this.effectArt.setQuality(quality);
    this.structureEffects.setQuality(quality);
    this.trimBattleScars(quality);
    this.groundDecals.setCap(groundStainCap(quality), this.lastWorldTime);
    this.bloodSpray.setQuality(quality);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, settings.pixelRatio));
    this.postProcessing.setQuality(quality);
    this.atmosphere.setQuality(quality);
    this.renderer.shadowMap.enabled = settings.shadows;
    this.renderer.shadowMap.type = quality === 'medium' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.scene.traverse(object => {
      if (object instanceof THREE.DirectionalLight && object === this.sun) {
        object.castShadow = settings.shadows;
        const size = settings.shadowMap || 512;
        if (object.shadow.mapSize.x !== size) { object.shadow.map?.dispose(); object.shadow.map = null; }
        object.shadow.mapSize.set(size, size);
      }
      if (object instanceof THREE.Mesh) for (const material of Array.isArray(object.material) ? object.material : [object.material]) material.needsUpdate = true;
    });
    this.scene.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      for (let ancestor: THREE.Object3D | null = object; ancestor; ancestor = ancestor.parent) {
        if (ancestor.userData.proxyInstancerGroup === true) return;
      }
      let parent: THREE.Object3D | null = object;
      while (parent && parent.userData.shadowClass === undefined && parent.userData.shadowGroup === undefined) parent = parent.parent;
      const shadowClass = parent?.userData.shadowClass, shadowGroup = parent?.userData.shadowGroup;
      const role: ShadowRole = shadowClass === 'unit' ? 'unit' : shadowClass === 'building' ? 'structure'
        : shadowGroup === 'environment' ? 'environment' : shadowGroup === 'ground' ? 'ground' : 'other';
      const policy = shadowPolicyForQuality(quality, role);
      const skinnedCaster = role !== 'unit' || object instanceof THREE.SkinnedMesh;
      object.castShadow = policy.castShadow && skinnedCaster;
      object.receiveShadow = policy.receiveShadow && skinnedCaster;
    });
    const unitPolicy = shadowPolicyForQuality(quality, 'unit');
    this.proxies.setSkinnedShadows(unitPolicy.castShadow);
    this.updateShadowCamera();
    this.resize();
  }
  setZoom(zoom: number) { this.zoom = clamp(zoom, this.dimensions.minZoom, this.dimensions.maxZoom); this.updateCamera(); }
  setOrbit(angle: number) { this.orbitAngle = Number.isFinite(angle) ? angle : 0; this.updateCamera(); }
  setShowcase(enabled: boolean) { this.showcase = enabled; }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.resizeObserver?.disconnect(); this.resizeObserver = undefined;
    window.removeEventListener('scroll', this.onScroll);
    for (const animation of this.damageNumberAnimations) animation?.cancel();
    this.damageNumberLayer.remove();
    this.canvas.remove();
    for (const death of this.deaths) this.disposeDeath(death);
    this.proxies.dispose();
    this.healthBarFillMaterial.dispose();
    this.atmosphere.dispose();
    this.postProcessing.dispose();
    this.effectArt.dispose();
    this.structureEffects.dispose();
    this.groundDecals.dispose(); this.bloodSpray.dispose();
    if (this.mapVisual) this.art.disposeObject(this.mapVisual);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.scene.clear();
    this.views.clear(); this.structures.clear(); this.claimedKeeps.clear(); this.effects.clear(); this.deaths.length = 0; this.orderMarkerMeshes.clear();
  }
  setDamageNumbersEnabled(enabled: boolean) {
    setDamageNumberStateEnabled(this.damageNumberState, enabled);
    if (!enabled) for (let index = 0; index < this.damageNumberElements.length; index++) {
      this.damageNumberElements[index].hidden = true;
      this.damageNumberAnimations[index]?.cancel();
      this.damageNumberAnimations[index] = undefined;
    }
  }
  setScreenShakeEnabled(enabled: boolean) {
    this.screenShakeEnabled = enabled;
    if (!enabled) this.screenShakeEvents.length = 0;
  }
  private addScreenShake(amplitude: number, duration: number) {
    if (!this.screenShakeEnabled) return;
    this.screenShakeEvents = this.screenShakeEvents.filter(event => this.presentationSeconds - event.startedAt < event.duration);
    this.screenShakeEvents.push({ amplitude, duration, startedAt: this.presentationSeconds });
    if (this.screenShakeEvents.length > 32) this.screenShakeEvents.shift();
  }
  private renderDamageNumbers() {
    const numbers = this.damageNumberState.numbers, viewport = this.viewport;
    this.damageNumberVisibleSlots.fill(0);
    for (let index = 0; index < numbers.length; index++) {
      const number = numbers[index], slot = (number.id - 1) % DAMAGE_NUMBER_LIMIT, element = this.damageNumberElements[slot];
      this.damageProjectionPoint.set(number.x, number.height, number.z).project(this.camera);
      if (this.damageProjectionPoint.z < -1 || this.damageProjectionPoint.z > 1 || this.damageProjectionPoint.x < -1 || this.damageProjectionPoint.x > 1 || this.damageProjectionPoint.y < -1 || this.damageProjectionPoint.y > 1) {
        element.hidden = true;
        continue;
      }
      let x = Math.round((this.damageProjectionPoint.x + 1) * viewport.width / 2);
      let y = Math.round((1 - this.damageProjectionPoint.y) * viewport.height / 2);
      const largeViewport = viewport.width >= 2200 && viewport.height >= 1250;
      const collisionWidth = largeViewport ? 78 : 58;
      const collisionHeight = largeViewport ? 35 : 28;
      for (let attempt = 0; attempt < numbers.length; attempt++) {
        let overlaps = false;
        for (let other = 0; other < this.damageNumberVisibleSlots.length; other++) {
          if (!this.damageNumberVisibleSlots[other]) continue;
          if (Math.abs(x - this.damageNumberX[other]) < collisionWidth && Math.abs(y - this.damageNumberY[other]) < collisionHeight) { overlaps = true; break; }
        }
        if (!overlaps) break;
        if (y > 18) y -= collisionHeight;
        else {
          const direction = attempt % 2 === 0 ? -1 : 1;
          const distance = Math.ceil((attempt + 1) / 2) * collisionWidth;
          x = Math.max(18, Math.min(viewport.width - 18, x + direction * distance));
        }
      }
      this.damageNumberVisibleSlots[slot] = 1;
      element.hidden = false;
      if (this.damageNumberIds[slot] !== number.id) {
        this.damageNumberIds[slot] = number.id;
        element.textContent = String(number.amount);
        element.style.color = number.color;
        element.style.setProperty('--float-distance', `${largeViewport ? 48 : DAMAGE_NUMBER_RISE}px`);
        this.damageNumberAnimations[slot]?.cancel();
        this.damageNumberAnimations[slot] = element.animate([
          { opacity: 1, transform: 'translate(-50%, -100%)' },
          { opacity: 0, transform: 'translate(-50%, calc(-100% - var(--float-distance)))' },
        ], { duration: DAMAGE_NUMBER_DURATION * 1000, easing: 'linear', fill: 'both' });
      }
      if (this.damageNumberX[slot] !== x) { this.damageNumberX[slot] = x; element.style.left = `${x}px`; }
      if (this.damageNumberY[slot] !== y) { this.damageNumberY[slot] = y; element.style.top = `${y}px`; }
    }
    for (let index = 0; index < this.damageNumberElements.length; index++) if (!this.damageNumberVisibleSlots[index]) this.damageNumberElements[index].hidden = true;
  }
  private updateCamera() {
    const distance = this.zoom / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));
    const position = orbitCameraPosition(this.focus, distance, Battlefield.TILT, this.orbitAngle);
    const { x, z } = this.focus;
    const y = surfaceHeight(this.mapDefinition, x, z);
    const clearance = (terrainRelief(this.mapDefinition)?.visibleHeight(position.x, position.z) ?? 0) + 2 * this.camera.near;
    this.camera.position.set(position.x, Math.max(position.y + y, clearance), position.z);
    this.camera.lookAt(x, y, z); this.camera.updateMatrixWorld(); this.updateShadowCamera();
  }
  private sun!: THREE.DirectionalLight;
  private updateShadowCamera() {
    if (!this.sun) return;
    const half = Math.max(this.dimensions.minShadowHalf, this.zoom * 0.72), mapSize = QUALITY[this.quality].shadowMap || 512;
    const texel = (half * 2) / mapSize;
    const x = Math.round(this.focus.x / texel) * texel, z = Math.round(this.focus.z / texel) * texel;
    const key = lateAfternoonKeyPosition({ x, z }, this.dimensions.span);
    const y = surfaceHeight(this.mapDefinition, x, z);
    this.sun.position.set(key.x, key.y + y, key.z); this.sun.target.position.set(x, y, z); this.sun.target.updateMatrixWorld();
    this.sun.shadow.camera.left = -half; this.sun.shadow.camera.right = half; this.sun.shadow.camera.top = half; this.sun.shadow.camera.bottom = -half;
    this.sun.shadow.camera.updateProjectionMatrix();
  }
  pan(dt: number) {
    const step = dt * this.zoom * 0.9;
    const x = Number(this.keys.has('arrowright')) - Number(this.keys.has('arrowleft')) + this.edge.x;
    const z = Number(this.keys.has('arrowdown')) - Number(this.keys.has('arrowup')) + this.edge.y;
    this.moveFocus(this.focus.x + Math.sign(x) * step, this.focus.z + Math.sign(z) * step);
  }
  /** Ground corners of the visible area (top-left, top-right, bottom-right, bottom-left), for the minimap. */
  footprint(): Point[] {
    const r = this.viewport;
    return [[r.left, r.top], [r.right, r.top], [r.right, r.bottom], [r.left, r.bottom]]
      .map(([x, y]) => { this.setRay(x, y); const p = pickGround(this.mapDefinition, this.ray.ray, this.plane); return p ? { x: p.x, z: p.z } : { x: this.focus.x, z: this.focus.z }; });
  }
  private moveFocus(x: number, z: number) {
    const { half } = this.mapDefinition.size;
    this.focus.set(clamp(x, -half, half), 0, clamp(z, -half, half));
    this.updateCamera();
  }
  center(p: Point) { this.moveFocus(p.x, p.z); }
  dragPan(fromX: number, fromY: number, toX: number, toY: number) {
    this.setRay(fromX, fromY);
    const from = pickGround(this.mapDefinition, this.ray.ray, this.plane);
    this.setRay(toX, toY);
    const to = pickGround(this.mapDefinition, this.ray.ray, this.plane);
    if (!from || !to) return;
    this.moveFocus(this.focus.x + from.x - to.x, this.focus.z + from.z - to.z);
  }
  ground(clientX: number, clientY: number): Point | null {
    this.setRay(clientX, clientY);
    const point = pickGround(this.mapDefinition, this.ray.ray, this.plane);
    return point ? { x: clamp(point.x, -this.mapDefinition.size.half, this.mapDefinition.size.half), z: clamp(point.z, -this.mapDefinition.size.half, this.mapDefinition.size.half) } : null;
  }
  private setRay(x: number, y: number) {
    const r = this.viewport;
    this.rayNdc.set((x - r.left) / r.width * 2 - 1, -(y - r.top) / r.height * 2 + 1);
    this.ray.setFromCamera(this.rayNdc, this.camera);
  }
  pick(x: number, y: number): number | undefined { return this.pickTarget(x, y).id; }
  pickTarget(x: number, y: number): PickTarget {
    this.setRay(x, y);
    const picked: PickTarget = {};
    let nearest = Infinity;
    for (const [id, v] of this.views) {
      const distance = this.pickDistance(v.root, v.pickCandidates);
      if (distance !== undefined && distance < nearest) { picked.id = id; delete picked.territorySite; nearest = distance; }
    }
    for (const [id, v] of this.structures) {
      const distance = this.pickDistance(v.root, v.pickCandidates);
      if (distance !== undefined && distance < nearest) { picked.id = id; delete picked.territorySite; nearest = distance; }
    }
    for (const [site, v] of this.claimedKeeps) {
      const distance = this.pickDistance(v.root, v.pickCandidates);
      if (distance !== undefined && distance < nearest) { picked.territorySite = site; delete picked.id; nearest = distance; }
    }
    return picked;
  }
  private pickDistance(root: THREE.Object3D, candidates: THREE.Mesh[]) {
    collectVisiblePickableMeshes(candidates, root, this.pickScratch);
    this.pickHits.length = 0;
    this.ray.intersectObjects(this.pickScratch, false, this.pickHits);
    return this.pickHits[0]?.distance;
  }
  screen(p: Point) {
    // Selection and cursor targeting must match the interpolated on-screen unit.
    const shown = 'id' in p && typeof p.id === 'number' ? this.views.get(p.id)?.root.position : undefined;
    const x = shown?.x ?? p.x, z = shown?.z ?? p.z;
    const relief = terrainRelief(this.mapDefinition);
    const y = !relief ? 1 : 'id' in p ? (shown?.y ?? relief.height(x, z, true)) + 1 : relief.visibleHeight(x, z);
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    const r = this.viewport;
    return { x: r.left + (v.x + 1) * r.width / 2, y: r.top + (1 - v.y) * r.height / 2 };
  }
  private selectionRing(radius: number, map = this.mapDefinition) {
    const ring = new THREE.Mesh(this.ringGeometry, new THREE.MeshBasicMaterial({ color: '#c8ff7a', side: THREE.DoubleSide, transparent: true, opacity: 0.95, depthWrite: false }));
    ring.userData.pickable = false; ring.name = 'selection_ring'; ring.renderOrder = 10;
    ring.rotation.x = -Math.PI / 2; ring.position.y = map.terrain ? 0.22 : 0.17; ring.scale.setScalar(radius); return ring;
  }
  setOrderMarkerState(state: OrderMarkerState) {
    this.orderMarkerState = state;
  }
  private syncOrderMarkers() {
    for (const marker of this.orderMarkerState.markers) {
      const visual = orderMarkerVisual(marker);
      let view = this.orderMarkerMeshes.get(marker.id);
      if (!view) {
        const material = new THREE.MeshBasicMaterial({ color: visual.color, side: THREE.DoubleSide, transparent: true, opacity: visual.opacity, depthTest: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, toneMapped: false });
        const group = new THREE.Group();
        const ring = new THREE.Mesh(this.ringGeometry, material);
        ring.name = 'order_marker_ring'; ring.renderOrder = 20;
        group.add(ring);
        if (visual.shape === 'target') {
          const ticks = new THREE.Mesh(this.orderTargetTickGeometry, material);
          ticks.name = 'order_marker_target_ticks'; ticks.renderOrder = 20;
          group.add(ticks);
        }
        group.name = 'order_marker'; group.userData.pickable = false; group.rotation.x = -Math.PI / 2;
        this.scene.add(group); this.trackDrawCalls(group, 'other'); view = { group, material }; this.orderMarkerMeshes.set(marker.id, view);
      }
      view.group.position.set(marker.point.x, sampleGroundHeight(marker.point, this.mapDefinition) + ORDER_MARKER_LIFT, marker.point.z);
      view.group.scale.setScalar(visual.scale);
      if (this.mapDefinition.terrain) {
        view.group.matrixAutoUpdate = false;
        view.group.updateMatrix();
        slopeMatrix(this.mapDefinition, view.group.matrix);
      }
      view.material.opacity = visual.opacity;
    }
    for (const [id, view] of this.orderMarkerMeshes) {
      if (this.orderMarkerState.markers.some(marker => marker.id === id)) continue;
      this.scene.remove(view.group); view.material.dispose(); this.orderMarkerMeshes.delete(id);
    }
  }
  private setSelectionLift(root: THREE.Group, selected: boolean) {
    setSelectionLift(root, selected);
  }
  private disposeDeath(death: DeathView) {
    this.scene.remove(death.root);
    death.mixer?.stopAllAction(); if (death.mixer) death.mixer.uncacheRoot(death.mixer.getRoot());
    death.horseMixer?.stopAllAction(); if (death.horseMixer) death.horseMixer.uncacheRoot(death.horseMixer.getRoot());
    this.art.disposeObject(death.root); death.ring.dispose(); death.aura.forEach(material => material.dispose());
  }
  private unitState(u: Unit, w: World, gate?: Gate) {
    const definition = unitDefinition(u.kind);
    return definition.flags.gate ? `${u.team}:${gate?.open}:${gate?.tower}` : definition.flags.keep ? `${u.team}:${w.players[u.team].tier}` : u.kind;
  }
  private createUnit(u: Unit, w: World, gate?: Gate): UnitView {
    const definition = unitDefinition(u.kind), modelSpec = definition.model;
    const root = new THREE.Group(); root.userData.id = u.id;
    const modelBuilders: Record<UnitModelType, () => { model: THREE.Group; rig?: UnitRig }> = {
      character: () => { const rig = definition.flags.boss ? createBoss(this.assets!, u) : definition.flags.mounted ? createCavalry(this.assets!, u) : createAssetTroop(this.assets!, u); return { model: rig.root, rig }; },
      keep: () => {
        const tier = w.players[u.team].tier;
        if (this.assets?.pipeline?.[PIPELINE_KEEP_STAGES.intact]) return { model: createPipelineKeep(this.assets, u.team, tier) };
        const choice = assetForKeep(tier);
        return { model: createAssetBuilding(this.assets!, choice.asset, u.team, 4.5, choice.props) };
      },
      building: () => ({ model: createAssetBuilding(this.assets!, modelSpec.asset, u.team, 4.4) }),
      gate: () => {
        const asset = gate!.open ? PIPELINE_GATE_OPEN_ASSET : PIPELINE_GATE_STAGES.intact;
        if (this.assets?.pipeline?.[asset]) return { model: createPipelineGate(this.assets, gate!.open, u.team, gate!.tower) };
        return { model: createAssetGate(this.assets!, gate!.open, u.team, gate!.tower) };
      },
    };
    const { model, rig } = modelBuilders[modelSpec.type]();
    // Stretch the complete gate (including its towers and pick meshes) along the wall only.
    const gateWidth = gate ? gateFitWidth(mapLane(w.map, gate.site)) : undefined;
    if (gateWidth !== undefined) model.scale.x *= gateWidth / (2 * modelSpec.shadowRadius!);
    root.add(model); model.updateMatrixWorld(true);
    model.userData.shadowClass = modelSpec.type === 'character' ? 'unit' : 'building';
    root.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const role: ShadowRole = modelSpec.type === 'character' ? 'unit' : 'structure';
      const policy = shadowPolicyForQuality(this.quality, role), skinnedCaster = role !== 'unit' || object instanceof THREE.SkinnedMesh;
      object.castShadow = policy.castShadow && skinnedCaster;
      object.receiveShadow = policy.receiveShadow && skinnedCaster;
    });
    root.traverse(object => { if (object instanceof THREE.Mesh) object.frustumCulled = true; });
    const radius = w.balance.stats[definition.statsKey].radius;
    const shadowBuilders: Record<UnitModelType, () => void> = {
      character: () => {
        if (modelSpec.shadowRadius !== undefined) this.art.shadow(root, modelSpec.shadowRadius);
      },
      keep: () => this.art.shadow(root, radius),
      building: () => this.art.shadow(root, radius),
      gate: () => this.art.shadow(root, gateWidth! / 2, radius),
    };
    shadowBuilders[modelSpec.type]();
    const ring = this.selectionRing(radius * (modelSpec.ringScale ?? DEFAULT_UNIT_RING_SCALE), w.map); root.add(ring);
    const modelBounds = new THREE.Box3().setFromObject(model);
    const modelSize = modelBounds.getSize(new THREE.Vector3());
    const wallBounds = new THREE.Box3();
    model.traverse(object => { if (object.userData.structureSpan === true) wallBounds.expandByObject(object); });
    const wallSize = wallBounds.isEmpty() ? undefined : wallBounds.getSize(new THREE.Vector3());
    const bar = new THREE.Group(); bar.userData.dynamic = true; bar.userData.pickable = false; bar.name = 'health_bar'; bar.position.y = Number.isFinite(modelBounds.max.y) ? modelBounds.max.y + 0.35 : 3;
    const width = modelSpec.healthBarWidth ?? 1.75;
    const back = new THREE.Mesh(this.art.box, this.art.basic('#2d3b42')); back.scale.set(width + 0.13, 0.27, 0.04); bar.add(back);
    const fill = new THREE.Mesh(this.art.box, this.healthBarFillMaterial);
    fill.scale.set(width, 0.17, 0.05); fill.position.z = 0.035; fill.userData.width = width; fill.userData.proxyColor = new THREE.Color('#9bdc58'); bar.add(fill); root.add(bar);
    const label = undefined;
    let aura: THREE.Group | undefined, buffAuras: UnitView['buffAuras'];
    if (definition.flags.hero) {
      aura = this.art.group(root);
      buffAuras = auraRingData(w, u.team).map((visual, i) => {
        const ring = new THREE.Mesh(this.art.ring, new THREE.MeshBasicMaterial({ color: visual.ringColor, transparent: true, opacity: 0.48, depthWrite: false }));
        ring.rotation.x = -Math.PI / 2; ring.position.y = 0.13 + i * 0.03; ring.scale.setScalar(visual.radius); aura!.add(ring);
        const offset = AURA_EMBLEM_OFFSETS[i] ?? { x: Math.cos(i * 2.1) * 1.2, y: 3.8 + i % 2 * 0.45 };
        const emblem = this.art.group(aura!, offset.x, offset.y, 0);
        AURA_EMBLEM_BUILDERS[visual.emblem.style](this.art, emblem, visual.emblem.color);
        this.art.bake(emblem);
        return { id: visual.id, ring, emblem };
      });
    }
    applyHeightHaze(root);
    this.proxies.adopt(back);
    this.proxies.adopt(fill);
    const teamCloth = new THREE.Color(teamClothColor(u.team));
    root.traverse(object => {
      if (!(object instanceof THREE.Mesh) || object.userData.instanceProxy !== true) return;
      // Rigid pipeline attachments use the same mask palette as the body.
      // Saddle blankets already tint the whole mesh with proxyColor.
      if (!(object instanceof THREE.SkinnedMesh) && !object.userData.proxyColor && object.material instanceof THREE.MeshStandardMaterial) {
        object.userData.proxyTeamCloth = teamCloth;
      }
      this.proxies.adopt(object);
    });
    const shadow = root.getObjectByName('shadow_disc') as THREE.Mesh | undefined;
    if (w.map.terrain) {
      root.position.set(u.x, modelHeight(w.map, u.x, u.z, u.garrison !== undefined), u.z);
      if (modelSpec.type !== 'character') {
        const yaw = modelSpec.rotateWithFacing ? u.facing : 0;
        if (shadow) drapeDisc(w.map, shadow, u.x, u.z, yaw);
        drapeDisc(w.map, ring, u.x, u.z, yaw);
      }
    }
    this.scene.add(root); this.trackDrawCalls(root, modelSpec.type === 'character' ? 'units' : 'structures');
    const pickCandidates = collectMeshCandidates(root, []);
    const feedbackMaterials: THREE.MeshStandardMaterial[] = [], seenMaterials = new Set<THREE.MeshStandardMaterial>();
    root.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) if (material instanceof THREE.MeshStandardMaterial && !material.userData.sharedRuntimeMaterial && !seenMaterials.has(material)) {
        seenMaterials.add(material); feedbackMaterials.push(material);
      }
    });
    return { root, model, shadow, pickCandidates, ring, bar, fill, rig, state: this.unitState(u, w, gate), kind: u.kind, structureHeight: Math.max(1, modelSize.y), structureFootprintWidth: Math.max(1, modelSize.x, modelSize.z), structureWallHeight: wallSize ? Math.max(1, wallSize.y) : undefined, structureWallThickness: wallSize ? Math.max(1, wallSize.z) : undefined, structureSite: gate?.site, lastX: u.x, lastZ: u.z, lastTimer: u.attackTimer, lastHp: u.hp,
      lastAnimTime: w.time, walkPhase: u.id * 1.6, lastBossFootfall: Math.floor(u.id * 1.6 / Math.PI), movingUntil: 0, attackStarted: Number.NEGATIVE_INFINITY, attackUntil: 0, hitUntil: 0, hitStarted: Number.NEGATIVE_INFINITY, knockbackX: 0, knockbackZ: 0,
      feedbackMaterials, smoothedSpeed: 0, gait: 'walk', aura, buffAuras, label };
  }
  private updateTeamDiscPool(world: World) {
    let count = 0;
    for (const unit of world.units) {
      if (unit.hp <= 0) continue;
      const model = unitDefinition(unit.kind).model;
      if (model.type !== 'character' || model.shadowRadius !== undefined) continue;
      const view = this.views.get(unit.id);
      if (!view?.root.visible || count >= TEAM_DISC_CAPACITY) continue;
      this.teamDiscDummy.position.set(view.root.position.x, view.root.position.y + (this.mapDefinition.terrain ? 0.19 : 0.11), view.root.position.z);
      this.teamDiscDummy.rotation.set(-Math.PI / 2, 0, 0);
      this.teamDiscDummy.scale.setScalar(model.discScale ?? 0.8);
      this.teamDiscDummy.updateMatrix();
      slopeMatrix(this.mapDefinition, this.teamDiscDummy.matrix);
      this.teamDiscPool.setMatrixAt(count, this.teamDiscDummy.matrix);
      this.teamDiscPool.setColorAt(count, this.teamDiscColor.set(teamHex(unit.team)));
      count++;
    }
    this.teamDiscPool.count = count;
    this.teamDiscPool.visible = count > 0;
    this.teamDiscPool.instanceMatrix.needsUpdate = true;
    if (this.teamDiscPool.instanceColor) this.teamDiscPool.instanceColor.needsUpdate = true;
  }
  private structureLabel(model: THREE.Group, text: string, width: number, minHeight: number) {
    const label = this.makeLabel(text, width);
    // Measure the fitted model before attaching it to the site, so the height is local to the site.
    const top = new THREE.Box3().setFromObject(model).max.y;
    label.position.y = Math.max(minHeight, top + label.scale.y / 2);
    return label;
  }
  private createStructure(s: Structure, level: number): StructureView {
    const root = new THREE.Group(); root.userData.id = s.id; root.position.set(s.x, modelHeight(this.mapDefinition, s.x, s.z), s.z);
    const definition = STRUCTURES[s.structure];
    const { halfWidth, halfDepth } = definition.footprint;
    const shadow = this.art.shadow(root, halfWidth, halfDepth);
    const pipelineAsset = this.assets ? pipelineAssetForStructure(s.structure, level, this.assets) : undefined;
    let model: THREE.Group;
    if (pipelineAsset) model = createPipelineStructure(this.assets, s.structure, level, s.team);
    else {
      const choice = assetForStructure(s.structure, level);
      model = createAssetBuilding(this.assets!, choice.asset, s.team, 4.4, choice.props);
    }
    const label = this.structureLabel(model, `${definition.label}${level ? ` ${'I'.repeat(level)}` : ' · BUILD'}`, 2 * halfWidth, definition.labelHeight);
    model.userData.shadowClass = 'building'; root.add(model);
    model.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const policy = shadowPolicyForQuality(this.quality, 'structure');
      object.castShadow = policy.castShadow; object.receiveShadow = policy.receiveShadow;
    });
    root.traverse(object => { if (object instanceof THREE.Mesh) object.frustumCulled = true; });
    const ring = this.selectionRing(Math.hypot(halfWidth, halfDepth));
    drapeDisc(this.mapDefinition, shadow, root.position.x, root.position.z, 0);
    drapeDisc(this.mapDefinition, ring, root.position.x, root.position.z, 0);
    root.add(ring, label);
    applyHeightHaze(root);
    this.scene.add(root); this.trackDrawCalls(root, 'structures'); this.freezeStatic(root);
    const pickCandidates = collectMeshCandidates(model, []);
    return { root, model, pickCandidates, ring, level, team: s.team, label };
  }
  private createClaimedKeep(w: World, site: number, team: number): StructureView {
    const root = new THREE.Group(), position = this.mapDefinition.territories[site].base;
    root.position.set(position.x, modelHeight(this.mapDefinition, position.x, position.z), position.z);
    const definition = unitDefinitionWithFlag('keep'), hud = definition.hud;
    const radius = w.balance.stats[definition.statsKey].radius;
    const shadow = this.art.shadow(root, radius);
    const choice = assetForKeep(0, true), model = createAssetBuilding(this.assets!, choice.asset, team, 4.4, choice.props);
    const label = this.structureLabel(model, hud.claimedTerritoryLabel ?? 'CLAIMED OUTPOST', 2 * radius, hud.claimedTerritoryLabelHeight ?? 0);
    model.userData.shadowClass = 'building'; root.add(model);
    model.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const policy = shadowPolicyForQuality(this.quality, 'structure');
      object.castShadow = policy.castShadow; object.receiveShadow = policy.receiveShadow;
    });
    root.traverse(object => { if (object instanceof THREE.Mesh) object.frustumCulled = true; });
    const ring = this.selectionRing(radius * (definition.model.ringScale ?? DEFAULT_UNIT_RING_SCALE));
    drapeDisc(this.mapDefinition, shadow, root.position.x, root.position.z, 0);
    drapeDisc(this.mapDefinition, ring, root.position.x, root.position.z, 0);
    root.add(ring, label);
    applyHeightHaze(root);
    this.scene.add(root); this.trackDrawCalls(root, 'structures'); this.freezeStatic(root);
    return { root, model, pickCandidates: collectMeshCandidates(model, []), ring, level: 0, team, label };
  }
  private animateUnit(v: UnitView, u: Unit, w: World) {
    const definition = unitDefinition(u.kind), modelSpec = definition.model;
    const traveled = Math.hypot(u.x - v.lastX, u.z - v.lastZ);
    const animationDt = Math.max(w.time - v.lastAnimTime, 1 / 60), observedSpeed = traveled / animationDt; v.lastAnimTime = w.time;
    v.smoothedSpeed = smoothObservedSpeed(v.smoothedSpeed, observedSpeed, animationDt);
    v.gait = selectLocomotionGait(v.smoothedSpeed, v.gait, HORSE_GAIT_THRESHOLD, HORSE_GAIT_HYSTERESIS);
    if (traveled > 0.001) v.movingUntil = w.time + 0.12;
    const showcasePhase = this.showcase ? Math.floor(w.time / 3) % 5 : -1;
    const moving = showcasePhase >= 0 ? showcasePhase === 1 : w.time < v.movingUntil;
    if (definition.flags.boss && moving) {
      const footfall = Math.floor(v.walkPhase / Math.PI);
      if (footfall !== v.lastBossFootfall) { this.effectArt.emitDust(u.x, u.z, w.time); v.lastBossFootfall = footfall; }
    }
    const runReferenceSpeed = locomotionReferenceSpeed(modelSpec.asset, 'Running_A', modelSpec.scale ?? 1);
    const runDuration = locomotionClipDuration(modelSpec.asset, 'Running_A');
    v.walkPhase += traveled * locomotionCyclePhaseRate(runReferenceSpeed, runDuration);
    if (u.attackTimer > v.lastTimer + 0.1) { v.attackStarted = w.time; v.attackUntil = w.time + (modelSpec.attackDuration ?? 0.36); }
    if (u.hp < v.lastHp - 0.01) {
      v.hitStarted = w.time; v.hitUntil = w.time + HIT_FEEDBACK_DURATION;
      const { x: dx, z: dz, source } = unitHitDirection(w, u);
      v.knockbackX = dx; v.knockbackZ = dz;
      if (definition.flags.frontline && source && hitIsInsideFront90(u, u.facing, source)) this.effectArt.emitShieldSparks(u.x, u.z, u.facing, w.time);
      else this.bloodSpray.spawn(u.x, u.z, w.time, dx, dz, surfaceHeight(this.mapDefinition, u.x, u.z) + (definition.flags.boss ? 2.4 : 1.1));
      this.effectArt.emitDust(u.x, u.z, w.time);
    }
    v.lastX = u.x; v.lastZ = u.z; v.lastTimer = u.attackTimer; v.lastHp = u.hp;
    const rig = v.rig;
    if (!rig) return;
    const phase = v.walkPhase, showcaseDead = showcasePhase === 4, showcaseHit = showcasePhase === 3, showcaseAttacking = showcasePhase === 2;
    const attack = showcasePhase >= 0 ? (showcaseAttacking ? 1 : 0) : Math.max(0, (v.attackUntil - w.time) / (modelSpec.attackDuration ?? 0.36));
    const hit = showcasePhase >= 0 ? showcaseHit : w.time < v.hitUntil;
    const selectedClip = animationClip({ moving, attacking: attack > 0, attackKind: v.attackKind, hit, dead: showcaseDead, twoHanded: modelSpec.twoHanded === true, combatStyle: definition.attack.style === 'ranged' ? 'ranged' : 'melee' });
    const meleeTiming: MeleeAnimationTiming | undefined = attack > 0 && (selectedClip === '1H_Melee_Attack_Chop' || selectedClip === '2H_Melee_Attack_Slice') ? meleeAnimationTiming(u.kind) : undefined;
    const attackElapsed = showcasePhase >= 0 ? w.time - Math.floor(w.time / 3) * 3 : w.time - v.attackStarted;
    v.root.userData.animationClip = selectedClip;
    const distance = v.root.position.distanceTo(this.camera.position);
    if (rig.mixer && rig.actions) {
      if (rig.activeClip !== selectedClip) {
        if (blendClip(rig.actions, rig.activeClip, selectedClip, animationBlendDuration(animationBlendState(rig.activeClip ?? 'Idle'), animationBlendState(selectedClip)), showcaseDead || meleeTiming !== undefined)) rig.activeClip = selectedClip;
      }
      if (meleeTiming && rig.activeClip === selectedClip) {
        const action = rig.actions.get(selectedClip);
        if (action) { action.setEffectiveTimeScale(0); action.time = meleeAnimationTimeAt(attackElapsed, meleeTiming); }
      }
      if (selectedClip === 'Running_A') rig.actions.get(selectedClip)?.setEffectiveTimeScale(locomotionTimeScale(v.smoothedSpeed, runReferenceSpeed));
      const interval = distance > this.dimensions.distantAnimation ? (1 / 60) / QUALITY[this.quality].distantAnimationRate : 1 / 60;
      const step = mixerStep(v.root.userData.lastMixerUpdate, w.time, interval);
      if (step.update) { rig.mixer.update(step.delta); if (rig.rider) poseCavalryRider(rig.rider); }
      v.root.userData.lastMixerUpdate = step.stamp;
    }
    if (rig.horseMixer && rig.horseActions) {
      let horseAdvanced = false;
      const horseClip = horseAnimationClip({ moving, speed: v.smoothedSpeed, gait: v.gait, attackStyle: attack > 0 ? (u.id % 2 ? 'kick' : 'headbutt') : undefined, attacking: attack > 0, hit, dead: showcaseDead });
      if (rig.horseActiveClip !== horseClip) {
        if (blendClip(rig.horseActions, rig.horseActiveClip, horseClip, animationBlendDuration(animationBlendState(rig.horseActiveClip ?? 'Idle'), animationBlendState(horseClip)), showcaseDead)) rig.horseActiveClip = horseClip;
      }
      if (horseClip === 'Walk' || horseClip === 'Gallop') rig.horseActions.get(horseClip)?.setEffectiveTimeScale(locomotionTimeScale(v.smoothedSpeed, locomotionReferenceSpeed('horse', horseClip, HORSE_MODEL_SCALE)));
      const horseInterval = distance > this.dimensions.distantAnimation ? (1 / 60) / QUALITY[this.quality].distantAnimationRate : 1 / 60;
      const horseStep = mixerStep(v.root.userData.lastHorseMixerUpdate, w.time, horseInterval);
      if (horseStep.update) { rig.horseMixer.update(horseStep.delta); horseAdvanced = true; }
      v.root.userData.lastHorseMixerUpdate = horseStep.stamp;
      if (horseAdvanced) syncCavalryMount(rig);
    }
    const strike = meleeTiming
      ? Math.sin((meleeAttackTimeAt(attackElapsed, meleeTiming) / meleeTiming.attackDuration) * Math.PI)
      : attack > 0 ? Math.sin((1 - attack) * Math.PI) : 0;
    rig.body.position.y = moving ? Math.abs(Math.sin(phase)) * (modelSpec.bodyBob ?? 0.13) : Math.sin(w.time * 2 + u.id) * 0.023;
    rig.body.rotation.z = hit ? Math.sin(w.time * 50) * 0.06 : 0;
    rig.head.rotation.y = !moving && !attack ? Math.sin(w.time * 0.9 + u.id) * 0.045 : 0;
    for (let i = 0; i < rig.legs.length; i++) rig.legs[i].rotation.x = moving ? Math.sin(phase + (i % 3 ? Math.PI : 0)) * (modelSpec.legSwing ?? 0.58) : 0;
    if (rig.cloak) rig.cloak.rotation.x = moving ? -0.18 + Math.sin(phase * 0.75) * 0.1 : Math.sin(w.time * 2.2 + u.id) * 0.035;
    const heroRanged = false; // the hero has no ranged attack (#130)
    if (rig.sword) rig.sword.visible = !heroRanged;
    if (definition.flags.hero && rig.bow) rig.bow.visible = heroRanged;
    if (modelSpec.weapon === 'bow' || heroRanged) {
      rig.leftArm.rotation.set(-1.15 - strike * 0.2, -0.13, -0.07);
      rig.rightArm.rotation.set(-0.6 - strike * 0.65, strike * -0.55, 0.12);
    } else if (modelSpec.weapon === 'musket') {
      rig.rightArm.rotation.set(-1.15 + strike * 0.25, 0.04, 0);
      rig.leftArm.rotation.set(-1.15 + strike * 0.1, -0.32, 0);
      rig.body.position.z = -strike * 0.09;
    } else {
      rig.body.position.z = strike * (modelSpec.strikeLunge ?? 0.12);
      rig.rightArm.rotation.set(attack ? -0.5 - strike * 1.9 : moving ? Math.sin(phase + Math.PI) * 0.28 : -0.1, attack ? 0.3 - strike * 0.9 : 0, attack ? -strike * 0.2 : 0);
      rig.leftArm.rotation.set(definition.flags.boss && attack ? -strike * (modelSpec.bossArmStrike ?? 1.8) : moving ? Math.sin(phase) * 0.23 : -0.08, 0, 0);
    }
    if (v.buffAuras) {
      const timers = w.players[u.team].auraTimers;
      v.buffAuras.forEach(({ id, ring, emblem }, i) => {
        ring.visible = (timers[id] ?? 0) > w.time; (ring.material as THREE.MeshBasicMaterial).opacity = 0.35 + Math.sin(w.time * 3 + i) * 0.1;
        emblem.visible = ring.visible; emblem.rotation.y = Math.sin(w.time * 1.5 + i) * 0.15;
      });
      v.aura!.rotation.y = -u.facing;
    }
    if (modelSpec.type === 'character') {
      const displacement = knockbackOffset(w.time - v.hitStarted, KNOCKBACK_DURATION, KNOCKBACK_DISTANCE);
      v.root.position.x = u.x + v.knockbackX * displacement;
      v.root.position.z = u.z + v.knockbackZ * displacement;
    }
  }
  private addBattleScar(effect: Effect) {
    if (effect.kind !== 'impact' && effect.kind !== 'melee' && effect.kind !== 'charge' && effect.kind !== 'boss-smash') return;
    if (!walkableOnMap({ x: effect.x, z: effect.z }, this.mapDefinition)) return;
    const serial = this.scarSerial++;
    const radius = effect.kind === 'boss-smash' ? effect.radius * 0.34 : effect.kind === 'charge' ? effect.radius * 0.6 : IMPACT_SCAR_RADIUS;
    this.battleScars = capBattleScars([...this.battleScars, {
      x: effect.x, z: effect.z, radius, rotation: serial * 1.73,
      color: effect.kind === 'boss-smash' ? W.wetLoam : W.roadRut,
    }], this.quality);
    this.battleScarsDirty = true;
  }
  private trimBattleScars(quality: ScarQuality) {
    this.battleScars = capBattleScars(this.battleScars, quality);
    this.syncBattleScarInstances();
  }
  private syncBattleScarInstances() {
    this.scarPool.count = this.battleScars.length;
    this.battleScars.forEach((scar, index) => {
      this.scarDummy.position.set(scar.x, surfaceHeight(this.mapDefinition, scar.x, scar.z) + 0.29, scar.z);
      this.scarDummy.rotation.set(-Math.PI / 2, 0, scar.rotation);
      this.scarDummy.scale.set(scar.radius, scar.radius * 0.68, 1);
      this.scarDummy.updateMatrix();
      slopeMatrix(this.mapDefinition, this.scarDummy.matrix);
      this.scarPool.setMatrixAt(index, this.scarDummy.matrix);
      this.scarPool.setColorAt(index, new THREE.Color(scar.color));
    });
    this.scarPool.instanceMatrix.needsUpdate = true;
    if (this.scarPool.instanceColor) this.scarPool.instanceColor.needsUpdate = true;
    this.battleScarsDirty = false;
  }
  render(w: World, selected: ReadonlySet<number>, cursorTarget?: number, selectedTerritorySite?: number | null) {
    if (this.disposed) return;
    const presentationNow = performance.now() / 1000;
    const presentationDelta = clamp(presentationNow - this.lastPresentationTime, 0, 0.1);
    this.lastPresentationTime = presentationNow;
    this.presentationSeconds += presentationDelta;
    this.screenShakeEvents = this.screenShakeEvents.filter(event => this.presentationSeconds - event.startedAt < event.duration);
    this.mapVisual?.syncTerritoryBanners(w.territories);
    this.camera.updateMatrixWorld();
    this.frustumMatrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse); this.frustum.setFromProjectionMatrix(this.frustumMatrix);
    const damageNow = performance.now() / 1000;
    advanceDamageNumbers(this.damageNumberState, damageNow);
    const viewerTeam = w.localPlayer ?? 0;
    const viewerAlliance = w.players[viewerTeam]?.alliance;
    let fightingUnitsOnScreen = 0;
    for (const u of w.units) {
      const baseY = modelHeight(this.mapDefinition, u.x, u.z, u.garrison !== undefined);
      this.damageVisibilityPoint.set(u.x, this.mapDefinition.terrain ? baseY + 1 : 1, u.z).project(this.camera);
      const visible = cameraPointInFrustum(this.damageVisibilityPoint.x, this.damageVisibilityPoint.y, this.damageVisibilityPoint.z);
      const armyUnit = isArmyUnit(u.kind) || isBossKind(u.kind);
      const fighting = u.target !== undefined || u.autoTarget !== undefined || u.attackTimer > 0 || u.order === 'attack';
      if (u.hp > 0 && armyUnit && fighting && visible) fightingUnitsOnScreen++;
      const view = this.views.get(u.id);
      const height = (this.mapDefinition.terrain ? baseY : view?.root.position.y ?? 0.24) + (view?.bar.position.y ?? 3) + 0.65;
      const relation = viewerAlliance === undefined ? (u.team === viewerTeam ? 'friendly' : 'enemy') : w.players[u.team]?.alliance === viewerAlliance ? 'friendly' : 'enemy';
      observeDamage(this.damageNumberState, u.id, u.hp, u.x, u.z, height, relation, visible, damageNow);
    }
    this.largeBattleMix = advanceLargeBattleGrade(this.largeBattleMix, fightingUnitsOnScreen, presentationDelta);
    this.postProcessing.setGrade(gradeState(this.largeBattleMix, matchStartExposure(this.presentationSeconds)));
    this.atmosphere.update(w, this.camera, this.presentationSeconds, this.largeBattleMix, fightingUnitsOnScreen);
    if (++this.decorFrame % 8 === 0) {
      const decorDistance = QUALITY[this.quality].decorDistance * this.dimensions.maxZoomScale;
      if (this.gltfDecor) for (const child of this.gltfDecor.children) child.visible = child.position.distanceTo(this.focus) <= decorDistance;
    }
    const structures = new Map(w.structures.map(s => [s.id, s]));
    for (const [id, b] of this.structures) {
      const s = structures.get(id);
      if (!s || w.players[s.team].eliminated || b.team !== s.team || b.level !== s.level) {
        this.scene.remove(b.root); this.art.disposeObject(b.root); (b.ring.material as THREE.Material).dispose(); this.structures.delete(id);
      }
    }
    for (const s of w.structures) {
      if (w.players[s.team].eliminated) continue;
      let b = this.structures.get(s.id); if (!b) { b = this.createStructure(s, s.level); this.structures.set(s.id, b); }
      b.ring.visible = selected.has(s.id) || s.id === cursorTarget;
      this.setSelectionLift(b.root, selected.has(s.id));
      b.label.visible = this.zoom < this.dimensions.labelZoom || b.ring.visible;
    }
    const claimed = claimedKeepOwners(w);
    for (const [site, view] of this.claimedKeeps) if (!claimed.has(site) || claimed.get(site) !== view.team) {
      this.scene.remove(view.root); this.art.disposeObject(view.root); (view.ring.material as THREE.Material).dispose(); this.claimedKeeps.delete(site);
    }
    for (const [site, team] of claimed) {
      let view = this.claimedKeeps.get(site);
      if (!view) { view = this.createClaimedKeep(w, site, team); this.claimedKeeps.set(site, view); }
      view.ring.visible = selectedTerritorySite === site;
      this.setSelectionLift(view.root, selectedTerritorySite === site);
      view.label.visible = this.zoom < this.dimensions.labelZoom || view.ring.visible;
    }
    const living = w.units.filter(u => u.hp > 0);
    const ids = new Set(living.map(u => u.id));
    for (const [id, v] of this.views) if (!ids.has(id)) {
      const deadUnit = w.units.find(unit => unit.id === id) ?? v.lastUnit;
      const flags = deadUnit ? unitDefinition(deadUnit.kind).flags : undefined;
      const gateSite = deadUnit && flags?.gate ? w.gates.find(gate => gate.id === deadUnit.id)?.site ?? v.structureSite : undefined;
      const remains = v.rig !== undefined, yawFrom = v.root.rotation.y;
      const collapseMode = flags?.keep ? 'sink' : flags?.gate ? 'span-drop' : undefined;
      const collapseDuration = flags?.keep ? 3 : flags?.gate ? 1.5 : undefined;
      const collapseHeight = collapseMode ? Math.max(1, v.structureHeight ?? v.bar.position.y - 0.35) : undefined;
      const collapseSpans: THREE.Object3D[] = [];
      let collapseSpanDistance = 3;
      let yawTo = yawFrom;
      if (deadUnit && remains) {
        v.root.position.x = deadUnit.x; v.root.position.z = deadUnit.z;
        v.root.position.y = modelHeight(this.mapDefinition, deadUnit.x, deadUnit.z, deadUnit.garrison !== undefined);
        if (this.mapDefinition.terrain) {
          v.root.visible = true; v.root.matrixAutoUpdate = true; v.root.matrixWorldAutoUpdate = true;
        }
        const hit = unitHitDirection(w, deadUnit);
        yawTo = hit.source ? deathYaw(hit.x, hit.z, deadUnit.facing, deathVariation(deadUnit.id)) : deadUnit.facing;
        if (deadUnit.garrison === undefined) this.groundDecals.add(deadUnit.x, deadUnit.z, w.time, deadUnit.id);
        this.bloodSpray.spawn(deadUnit.x, deadUnit.z, w.time, hit.x, hit.z, v.root.position.y + (unitDefinition(v.kind).flags.boss ? 2.2 : 0.9));
      } else if (deadUnit) {
        v.root.position.x = deadUnit.x; v.root.position.z = deadUnit.z;
        if (collapseMode) {
          v.root.matrixAutoUpdate = true; v.root.matrixWorldAutoUpdate = true;
          if (collapseMode === 'sink') v.root.traverse(object => { object.matrixWorldAutoUpdate = true; });
          v.root.position.y = modelHeight(this.mapDefinition, deadUnit.x, deadUnit.z); v.root.updateMatrix();
          if (collapseMode === 'span-drop') v.root.traverse(object => {
            if (object.userData.structureSpan !== true) return;
            object.traverse(part => { part.matrixWorldAutoUpdate = true; });
            object.matrixAutoUpdate = true;
            collapseSpans.push(object);
            const bounds = new THREE.Box3().setFromObject(object);
            collapseSpanDistance = Math.max(collapseSpanDistance, bounds.getSize(new THREE.Vector3()).y + 0.4);
          });
          const definition = unitDefinition(deadUnit.kind);
          const visible = this.isInCameraFrustum(deadUnit);
          this.structureEffects.startCollapse({ id: deadUnit.id, x: deadUnit.x, z: deadUnit.z, height: collapseHeight!,
            footprintWidth: v.structureFootprintWidth ?? 1, baseY: v.root.position.y,
            startedAt: this.presentationSeconds, duration: collapseDuration!, spanDrop: !!definition.flags.gate,
            spanAxisX: Math.cos(v.root.rotation.y), spanAxisZ: -Math.sin(v.root.rotation.y),
            teamColor: teamColour(deadUnit.team) });
          if (visible && (definition.flags.keep || definition.flags.gate)) this.addScreenShake(0.3, 0.6);
        }
      }
      const death = deathPresentation(v.kind, !!v.rig?.actions?.has('Death_A'), !!v.rig?.horseActions?.has('Death'));
      if (death.character && v.rig?.actions) {
        blendClip(v.rig.actions, v.rig.activeClip, death.character, animationBlendDuration(animationBlendState(v.rig.activeClip ?? 'Idle'), 'death'), true); v.rig.activeClip = death.character; v.rig.mixer?.update(0);
      } else v.rig?.mixer?.stopAllAction();
      if (death.horse && v.rig?.horseActions) {
        blendClip(v.rig.horseActions, v.rig.horseActiveClip, death.horse, animationBlendDuration(animationBlendState(v.rig.horseActiveClip ?? 'Idle'), 'death'), true); v.rig.horseActiveClip = death.horse; v.rig.horseMixer?.update(0);
      } else v.rig?.horseMixer?.stopAllAction();
      v.ring.visible = false; v.bar.visible = false; if (v.aura) v.aura.visible = false;
      const appearance = { darkening: 0, opacity: 1 };
      const corpseMaterials = prepareCorpseMaterials(v.root, mesh => this.proxies.markCorpse(mesh, appearance));
      const corpse: DeathView = { root: v.root, rootY: v.root.position.y, start: w.time, sinkAt: w.time + (remains ? CORPSE_SINK_START : 0), remains, yawFrom, yawTo, appearance, lastMixerUpdate: w.time,
        ring: v.ring.material as THREE.Material,
        aura: v.buffAuras?.map(a => a.ring.material as THREE.Material) ?? [], corpseMaterials, mixer: v.rig?.mixer, horseMixer: v.rig?.horseMixer, toppleBoss: death.toppleBoss,
        unitId: id, structureSite: gateSite, collapseMode, collapseStart: collapseMode ? this.presentationSeconds : undefined, collapseDuration, collapseHeight, collapseSpanDistance, collapseSpans };
      const standing = remains ? this.deaths.filter(d => d.remains && d.sinkAt > w.time) : [];
      for (let count = corpsesToSinkEarly(standing.length + 1, corpseCap(this.quality)), index = 0; count > 0 && index < standing.length; count--, index++) standing[index].sinkAt = w.time;
      this.deaths.push(corpse); this.views.delete(id);
    }
    for (let i = this.deaths.length - 1; i >= 0; i--) {
      const d = this.deaths[i];
      if (d.collapseMode) {
        if (d.collapseComplete) continue;
        const elapsed = Math.max(0, this.presentationSeconds - (d.collapseStart ?? this.presentationSeconds));
        const progress = collapseProgress(elapsed, d.collapseDuration ?? 0);
        if (d.collapseMode === 'sink') {
          d.root.position.y = d.rootY - ((d.collapseHeight ?? 4.5) + 0.5) * progress;
          d.root.updateMatrix(); d.root.updateMatrixWorld(true);
        } else {
          for (const span of d.collapseSpans ?? []) {
            span.position.y = -(d.collapseSpanDistance ?? Math.max(3, (d.collapseHeight ?? 4.5) * 0.7)) * progress;
            span.updateMatrix(); span.updateMatrixWorld(true);
          }
        }
        if (elapsed >= (d.collapseDuration ?? Number.POSITIVE_INFINITY)) {
          if (d.collapseMode === 'sink') { this.disposeDeath(d); this.deaths.splice(i, 1); }
          else {
            for (const span of d.collapseSpans ?? []) { span.removeFromParent(); this.art.disposeObject(span); }
            d.collapseSpans = []; d.collapseComplete = true;
          }
        }
        continue;
      }
      const elapsed = Math.max(0, w.time - d.start), topple = d.toppleBoss ? clamp(elapsed / 0.8, 0, 1) : 0;
      if (d.toppleBoss) d.root.rotation.z = topple * 1.25;
      if (elapsed <= DEATH_TURN_DURATION + 0.05) d.root.rotation.y = lerpYaw(d.yawFrom, d.yawTo, elapsed / DEATH_TURN_DURATION);
      const distance = d.root.position.distanceTo(this.camera.position), interval = distance > this.dimensions.distantAnimation ? (1 / 60) / QUALITY[this.quality].distantAnimationRate : 1 / 60;
      const mixerDelta = clamp(w.time - d.lastMixerUpdate, 0, 0.1);
      if (mixerDelta >= interval) { d.mixer?.update(mixerDelta); d.horseMixer?.update(mixerDelta); d.lastMixerUpdate = w.time; }
      const darkening = corpseDarkeningAmount(elapsed);
      if (d.remains && darkening !== d.appearance.darkening) {
        d.appearance.darkening = darkening;
        setCorpseDarkening(d.corpseMaterials, darkening);
      }
      const sinkElapsed = w.time - d.sinkAt;
      if (sinkElapsed > 0) {
        d.root.position.y = d.rootY - corpseSinkOffset(sinkElapsed);
        d.appearance.opacity = corpseOpacity(sinkElapsed);
        setCorpseOpacity(d.corpseMaterials, d.appearance.opacity);
      }
      if (sinkElapsed >= CORPSE_SINK_DURATION) { this.disposeDeath(d); this.deaths.splice(i, 1); }
    }
    const structureDamage: StructureDamageAnchor[] = [];
    for (const u of living) {
      let v = this.views.get(u.id);
      const gate = hasUnitFlag(u.kind, 'gate') ? w.gates.find(g => g.id === u.id) : undefined;
      if (unitDefinition(u.kind).flags.gate && gate) {
        for (let index = this.deaths.length - 1; index >= 0; index--) {
          const death = this.deaths[index];
          if (death.collapseMode && death.structureSite === gate.site) {
            this.disposeDeath(death);
            this.deaths.splice(index, 1);
            if (death.unitId !== undefined) this.structureEffects.removeStructure(death.unitId);
          }
        }
      }
      if (v && v.state !== this.unitState(u, w, gate)) {
        this.scene.remove(v.root); this.art.disposeObject(v.root); (v.ring.material as THREE.Material).dispose(); v.buffAuras?.forEach(a => (a.ring.material as THREE.Material).dispose()); this.views.delete(u.id); v = undefined;
      }
      if (!v) { v = this.createUnit(u, w, gate); this.views.set(u.id, v); }
      const baseY = modelHeight(this.mapDefinition, u.x, u.z, u.garrison !== undefined);
      this.visibilityPoint.set(u.x, this.mapDefinition.terrain ? baseY + 1 : 1, u.z);
      const modelSpec = unitDefinition(u.kind).model, modelType = modelSpec.type, staticUnit = modelType !== 'character';
      const visible = staticUnit || this.frustum.planes.every(plane => plane.distanceToPoint(this.visibilityPoint) >= -18);
      if (staticUnit) {
        if (!v.root.userData.staticTransform) { v.root.position.set(u.x, baseY, u.z); if (modelSpec.rotateWithFacing) v.root.rotation.y = u.facing; this.freezeStatic(v.root); v.root.userData.staticTransform = true; }
      } else if (visible) {
        v.root.visible = true; v.root.matrixAutoUpdate = true; v.root.matrixWorldAutoUpdate = true; v.root.position.set(u.x, baseY, u.z); v.root.rotation.y = u.facing; v.root.updateMatrix();
      } else {
        v.root.visible = false; v.root.matrixAutoUpdate = false; v.root.matrixWorldAutoUpdate = false;
      }
      if (!visible && !staticUnit) continue;
      v.ring.visible = selected.has(u.id) || u.id === cursorTarget;
      this.setSelectionLift(v.root, selected.has(u.id));
      (v.ring.material as THREE.MeshBasicMaterial).color.set(u.id === cursorTarget ? '#ff9a6a' : '#c8ff7a');
      this.inverseRotation.copy(v.root.quaternion).invert();
      v.bar.quaternion.copy(this.inverseRotation.multiply(this.camera.quaternion));
      const ratio = clamp(u.hp / u.maxHp, 0, 1);
      const flags = unitDefinition(u.kind).flags;
      if (flags.keep || flags.gate) {
        const stage = structureDamageStage(ratio);
        setStructureDamageTint(v.model, stage);
        setPipelineStructureStage(v.model, stage);
        structureDamage.push({ id: u.id, x: u.x, z: u.z, height: v.structureHeight ?? 4.5,
          footprintWidth: v.structureFootprintWidth ?? 1, baseY: v.root.position.y, hpFraction: ratio,
          ...(flags.gate ? { spanAxisX: Math.cos(v.root.rotation.y), spanAxisZ: -Math.sin(v.root.rotation.y), wallHeight: v.structureWallHeight, wallThickness: v.structureWallThickness } : {}) });
      }
      v.fill.scale.x = v.fill.userData.width * ratio;
      v.fill.position.x = -v.fill.userData.width * (1 - ratio) / 2;
      v.bar.updateMatrixWorld(true);
      v.bar.visible = selected.has(u.id) || u.id === cursorTarget || ratio < 0.995 || hasUnitFlag(u.kind, 'hero') || hasUnitFlag(u.kind, 'boss') || hasUnitFlag(u.kind, 'keep');
      (v.fill.userData.proxyColor as THREE.Color).set(w.time < v.hitUntil ? '#fff5d0' : ratio < 0.25 ? '#f47d5c' : ratio < 0.55 ? '#f7c861' : '#9bdc58');
      v.lastUnit = u; this.animateUnit(v, u, w);
      if (!staticUnit && this.mapDefinition.terrain) {
        const { x, z } = v.root.position;
        if (x !== u.x || z !== u.z) v.root.position.y = modelHeight(this.mapDefinition, x, z, u.garrison !== undefined);
        if (v.shadow) drapeDisc(this.mapDefinition, v.shadow, x, z, u.facing);
        if (v.ring.visible) drapeDisc(this.mapDefinition, v.ring, x, z, u.facing);
        if (v.buffAuras) for (const aura of v.buffAuras) if (aura.ring.visible) drapeDisc(this.mapDefinition, aura.ring, x, z, 0);
      }
      setOrderTargetFlash(v.root, selected.has(u.id), targetFlashIntensity(this.orderMarkerState, u.id),
        hitFlashIntensity(w.time - v.hitStarted, HIT_FEEDBACK_DURATION), v.feedbackMaterials);
    }
    this.structureEffects.update(structureDamage, this.presentationSeconds, this.camera);
    this.updateTeamDiscPool(w);
    const liveEffects = new Set(w.effects);
    for (const [e] of this.effects) if (!liveEffects.has(e)) this.effects.delete(e);
    for (const e of w.effects) {
      let v = this.effects.get(e);
      if (!v) {
        this.addBattleScar(e);
        v = this.effectArt.create(e, w); this.effects.set(e, v);
        if (e.kind === 'boss-smash' && this.isInCameraFrustum(e)) this.addScreenShake(0.15, 0.25);
        if (e.source !== undefined && e.kind !== 'impact') {
          const source = this.views.get(e.source);
          if (source) {
            const sourceUnit = w.units.find(u => u.id === e.source);
            const sourceDefinition = sourceUnit && unitDefinition(sourceUnit.kind);
            const smashTiming = e.kind === 'boss-smash' && sourceUnit ? meleeAnimationTiming(sourceUnit.kind) : undefined;
            source.attackStarted = smashTiming ? w.time - smashTiming.hitFrame : w.time;
            source.attackUntil = smashTiming
              ? w.time + smashTiming.recoveryEndTime - smashTiming.hitFrame
              : w.time + (e.kind === 'boss-warning' ? 1 : sourceDefinition?.model.attackDuration ?? 0.36);
            source.attackKind = e.kind;
          }
        }
      }
    }
    this.effectArt.update(this.effects, w, this.camera);
    if (this.battleScarsDirty) this.syncBattleScarInstances();
    this.lastWorldTime = w.time;
    this.groundDecals.update(w.time);
    this.bloodSpray.update(w.time);
    this.syncOrderMarkers();
    this.renderDamageNumbers();
    for (const category of Object.keys(this.sceneDrawCallCounts) as DrawCallCategory[]) {
      this.sceneDrawCallCounts[category] = 0; this.shadowDrawCallCounts[category] = 0;
    }
    this.renderer.info.reset();
    this.captureSceneDrawCalls = true;
    const shake = this.screenShakeEnabled ? screenShakeOffset(this.screenShakeEvents, this.presentationSeconds) : { x: 0, z: 0 };
    const shaken = shake.x !== 0 || shake.z !== 0;
    if (shaken) {
      this.renderCameraPosition.copy(this.camera.position);
      this.camera.position.x += shake.x; this.camera.position.z += shake.z;
      this.camera.updateMatrixWorld();
    }
    try { this.postProcessing.render(); }
    finally {
      this.captureSceneDrawCalls = false;
      if (shaken) { this.camera.position.copy(this.renderCameraPosition); this.camera.updateMatrixWorld(); }
    }
  }
}
