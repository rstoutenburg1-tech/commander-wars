import * as THREE from 'three';
import type { Quality } from '../view/cartoon-battlefield';
import { QUALITY } from '../view/graphics';
import { computeTitleBannerLayout, titleBannerClothColor, titleBannerIdentity, type TitleBannerBounds } from '../view/title-art';
import { beastEmblemPaths } from '../view/heraldry';
import { chooseTitleBackdrop, titleBackdropOrbitAngle, transitionBackdropLifecycle, type TitleBackdropLifecycle } from './title-backdrop-state';

interface TitleBackdropOptions {
  canvasHost: HTMLElement;
  quality: Quality;
}

interface BannerCloth {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  basePositions: Float32Array;
  phase: number;
  width: number;
}

function webglAvailable() {
  return typeof WebGLRenderingContext !== 'undefined' || typeof WebGL2RenderingContext !== 'undefined';
}

function seeded(index: number, offset = 0) {
  const value = Math.sin((index + 1) * 127.1 + offset * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

function canvasTexture(canvas: HTMLCanvasElement) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

function drawBeast(ctx: CanvasRenderingContext2D, beast: ReturnType<typeof titleBannerIdentity>['beast'], cx: number, cy: number, size: number) {
  const drawing = beastEmblemPaths(beast);
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 100, size / 100);
  ctx.fillStyle = '#E8E2D4';
  ctx.strokeStyle = '#1A1B1D';
  ctx.lineWidth = 2.3;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const silhouette = new Path2D(drawing.silhouette);
  ctx.fill(silhouette); ctx.stroke(silhouette);
  ctx.fillStyle = '#16181B';
  for (const path of drawing.details) ctx.fill(new Path2D(path));
  ctx.restore();
}

function createBannerAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 416;
  const ctx = canvas.getContext('2d')!;
  for (let team = 0; team < 4; team++) {
    const { beast } = titleBannerIdentity(team);
    const x = team * 256;
    ctx.fillStyle = titleBannerClothColor(team); ctx.fillRect(x, 0, 256, 416);
    const shade = ctx.createLinearGradient(x, 0, x + 256, 0);
    shade.addColorStop(0, 'rgb(0 0 0 / 48%)'); shade.addColorStop(0.38, 'rgb(255 255 255 / 5%)'); shade.addColorStop(1, 'rgb(0 0 0 / 42%)');
    ctx.fillStyle = shade; ctx.fillRect(x, 0, 256, 416);
    ctx.fillStyle = 'rgb(16 15 14 / 26%)'; ctx.fillRect(x, 0, 256, 416);
    ctx.shadowColor = 'rgb(255 174 88 / 85%)'; ctx.shadowBlur = 18;
    ctx.strokeStyle = '#F4AC63'; ctx.lineWidth = 8; ctx.strokeRect(x + 5, 5, 246, 406);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#E8E2D4'; ctx.lineWidth = 3; ctx.strokeRect(x + 12, 12, 232, 392);
    ctx.fillStyle = 'rgb(22 24 27 / 62%)'; ctx.fillRect(x + 17, 23, 4, 370); ctx.fillRect(x + 235, 23, 4, 370);
    ctx.globalAlpha = 0.13; ctx.fillStyle = '#16181B';
    for (let stripe = 0; stripe < 5; stripe++) ctx.fillRect(x + 36 + stripe * 43, 26, 2, 328);
    ctx.globalAlpha = 1;
    drawBeast(ctx, beast, x + 128, 205, 202);
  }
  return canvasTexture(canvas);
}

function createSkyTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1600; canvas.height = 900;
  const ctx = canvas.getContext('2d')!;
  const sky = ctx.createLinearGradient(0, 0, 0, 900);
  sky.addColorStop(0, '#202B35'); sky.addColorStop(0.24, '#30343C'); sky.addColorStop(0.43, '#665159');
  sky.addColorStop(0.58, '#A66750'); sky.addColorStop(0.7, '#D1854C'); sky.addColorStop(0.78, '#E8A34E');
  sky.addColorStop(0.88, '#80503D'); sky.addColorStop(1, '#352A2A');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, 1600, 900);
  // Low 2700K glow sits behind the ridge, keeping the upper third calm for the wordmark.
  const sun = ctx.createRadialGradient(1310, 625, 4, 1310, 625, 520);
  sun.addColorStop(0, 'rgb(255 183 79 / 88%)'); sun.addColorStop(0.2, 'rgb(249 151 67 / 62%)');
  sun.addColorStop(0.48, 'rgb(221 111 58 / 32%)'); sun.addColorStop(1, 'rgb(205 99 54 / 0%)');
  ctx.fillStyle = sun; ctx.fillRect(480, 100, 1120, 800);
  const haze = ctx.createLinearGradient(0, 510, 0, 790);
  haze.addColorStop(0, 'rgb(218 145 111 / 0%)'); haze.addColorStop(0.45, 'rgb(230 157 113 / 14%)'); haze.addColorStop(1, 'rgb(241 169 101 / 0%)');
  ctx.fillStyle = haze; ctx.fillRect(0, 510, 1600, 280);
  return canvasTexture(canvas);
}

function createSmokeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  for (let i = 0; i < 11; i++) {
    const x = 25 + i * 48, y = 105 + Math.sin(i * 2.1) * 24;
    const radius = 88 + (i % 3) * 22;
    const cloud = ctx.createRadialGradient(x, y, 5, x, y, radius);
    cloud.addColorStop(0, 'rgb(226 193 164 / 36%)'); cloud.addColorStop(0.34, 'rgb(185 160 146 / 32%)');
    cloud.addColorStop(0.65, 'rgb(111 111 112 / 24%)'); cloud.addColorStop(1, 'rgb(67 69 72 / 0%)');
    ctx.fillStyle = cloud; ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < 8; i++) {
    const x = 52 + i * 63, y = 178 + Math.sin(i * 1.4) * 15;
    const glow = ctx.createRadialGradient(x, y, 2, x, y, 62);
    glow.addColorStop(0, 'rgb(255 166 81 / 24%)'); glow.addColorStop(1, 'rgb(255 166 81 / 0%)');
    ctx.fillStyle = glow; ctx.fillRect(x - 62, y - 62, 124, 124);
  }
  return canvasTexture(canvas);
}

function createTerrainGeometry(points: readonly [number, number][]) {
  const shape = new THREE.Shape();
  shape.moveTo(-52, -15); shape.lineTo(-52, points[0][1]); shape.lineTo(points[0][0], points[0][1]);
  for (const [x, y] of points.slice(1)) shape.lineTo(x, y);
  shape.lineTo(52, points[points.length - 1][1]); shape.lineTo(52, -15); shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

const NEAR_RIDGE_PROFILE: readonly [number, number][] = [
  [-52, -5.3], [-45, -4.1], [-38, -4.8], [-32, -3.6], [-25, -4.3], [-19, -3.2], [-12, -4.1],
  [-6, -3.5], [0, -4.5], [7, -3.3], [13, -4.1], [20, -3.1], [27, -4.5], [34, -3.7], [41, -4.9], [52, -4.2],
];

const FAR_RIDGE_PROFILE: readonly [number, number][] = [
  [-52, -3.9], [-43, -2.5], [-35, -3.3], [-28, -1.4], [-20, -2.8], [-12, -1.7], [-5, -3.1],
  [3, -1.8], [12, -3], [20, -1.3], [29, -2.7], [37, -2], [45, -3.2], [52, -2.9],
];

function ridgeHeightAt(x: number) {
  for (let index = 1; index < NEAR_RIDGE_PROFILE.length; index++) {
    const [rightX, rightY] = NEAR_RIDGE_PROFILE[index];
    const [leftX, leftY] = NEAR_RIDGE_PROFILE[index - 1];
    if (x <= rightX) return leftY + (rightY - leftY) * ((x - leftX) / (rightX - leftX));
  }
  return NEAR_RIDGE_PROFILE[NEAR_RIDGE_PROFILE.length - 1][1];
}

/** Owns the title-only dusk scene, ember field, visibility pause and teardown. */
export class TitleBackdrop {
  private state: TitleBackdropLifecycle = 'idle';
  private renderer?: THREE.WebGLRenderer;
  private camera?: THREE.OrthographicCamera;
  private scene = new THREE.Scene();
  private frame?: number;
  private elapsed = 0;
  private lastFrame = 0;
  private frameCount = 0;
  private renderedCalls = 0;
  private backdrop: HTMLElement;
  private readonly resources = new Set<{ dispose(): void }>();
  private readonly bannerCloths: BannerCloth[] = [];
  private readonly bannerRoots: THREE.Group[] = [];
  private poleMesh?: THREE.InstancedMesh;
  private finialMesh?: THREE.InstancedMesh;
  private smokeMesh?: THREE.InstancedMesh;
  private skyPlane?: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private emberMaterial?: THREE.ShaderMaterial;
  private smokeSeeds: { x: number; y: number; phase: number; scale: number }[] = [];
  private bannerBounds: TitleBannerBounds[] = [];
  private onVisibilityChange = () => this.syncVisibility();
  private onResize = () => this.resize();

  constructor(private options: TitleBackdropOptions) {
    this.backdrop = options.canvasHost.closest<HTMLElement>('.setup-backdrop')!;
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    if (chooseTitleBackdrop(webglAvailable()) === 'live') this.initialize();
    else this.stopListening();
  }

  get lifecycleState() { return this.state; }
  get renderedFrames() { return this.frameCount; }
  get drawCalls() { return this.renderedCalls; }
  get bannerScreenBounds() {
    const offset = this.options.canvasHost.getBoundingClientRect().left;
    return this.bannerBounds.map(({ left, right }) => ({ left: left + offset, right: right + offset }));
  }

  dispose() {
    this.state = transitionBackdropLifecycle(this.state, 'dispose');
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
    this.stopListening();
    this.backdrop.classList.remove('has-live-backdrop');
    for (const resource of this.resources) resource.dispose();
    this.resources.clear();
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.forceContextLoss();
      this.renderer.domElement.remove();
    }
    this.renderer = undefined;
    this.scene.clear();
  }

  private own<T extends { dispose(): void }>(resource: T): T {
    this.resources.add(resource);
    return resource;
  }

  private initialize() {
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: this.options.quality !== 'low', alpha: false, powerPreference: 'low-power' });
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.08;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY[this.options.quality].pixelRatio));
      this.renderer.domElement.dataset.titleBackdropCanvas = 'true';
      this.options.canvasHost.append(this.renderer.domElement);
      this.camera = new THREE.OrthographicCamera(-18, 18, 10, -10, 0.1, 100);
      this.camera.position.set(0, 0, 30);
      this.camera.lookAt(0, 0, 0);
      this.createScene();
      window.addEventListener('resize', this.onResize);
      this.resize();
      this.backdrop.classList.add('has-live-backdrop');
      this.state = transitionBackdropLifecycle(this.state, 'start');
      this.lastFrame = performance.now();
      this.draw();
      this.syncVisibility();
      this.schedule();
    } catch {
      this.dispose();
    }
  }

  private createScene() {
    const sky = this.own(createSkyTexture());
    const skyGeometry = this.own(new THREE.PlaneGeometry(100, 45));
    const skyMaterial = this.own(new THREE.MeshBasicMaterial({ map: sky, depthWrite: false }));
    const skyPlane = new THREE.Mesh(skyGeometry, skyMaterial);
    skyPlane.position.set(0, 0, -15);
    this.skyPlane = skyPlane;
    this.scene.add(skyPlane);

    this.scene.add(new THREE.HemisphereLight(0xf5bd89, 0x302620, 0.92));
    const duskKey = new THREE.DirectionalLight(0xffb56d, 3.6);
    duskKey.position.set(5, 1, 8); duskKey.target.position.set(6, -4, 0);
    this.scene.add(duskKey, duskKey.target);
    const horizonRim = new THREE.PointLight(0xff9a4d, 68, 48, 1.5);
    horizonRim.position.set(6, -2.3, -1.8); this.scene.add(horizonRim);

    const farMaterial = this.own(new THREE.MeshStandardMaterial({ color: 0x302b2c, roughness: 1, metalness: 0 }));
    const nearMaterial = this.own(new THREE.MeshStandardMaterial({ color: 0x171719, roughness: 1, metalness: 0 }));
    const farRidge = new THREE.Mesh(this.own(createTerrainGeometry(FAR_RIDGE_PROFILE)), farMaterial); farRidge.position.z = -1.2; this.scene.add(farRidge);
    const nearRidge = new THREE.Mesh(this.own(createTerrainGeometry(NEAR_RIDGE_PROFILE)), nearMaterial); nearRidge.position.z = 1.0; this.scene.add(nearRidge);
    const rimPoints = NEAR_RIDGE_PROFILE.map(([x, y]) => new THREE.Vector3(x, y + 0.07, 1.08));
    const rimCurve = new THREE.CatmullRomCurve3(rimPoints);
    const rim = new THREE.Mesh(this.own(new THREE.TubeGeometry(rimCurve, 64, 0.055, 5, false)), this.own(new THREE.MeshBasicMaterial({ color: 0xffa65f, transparent: true, opacity: 0.95, toneMapped: false })));
    this.scene.add(rim);

    this.createSmoke();
    this.createBanners();
    this.createEmbers();
  }

  private createSmoke() {
    const texture = this.own(createSmokeTexture());
    const material = this.own(new THREE.MeshBasicMaterial({ map: texture, color: 0xf0c3a0, transparent: true, opacity: 0.88, depthWrite: false, side: THREE.DoubleSide }));
    const geometry = this.own(new THREE.PlaneGeometry(6.8, 3.1));
    this.smokeSeeds = Array.from({ length: 11 }, (_, index) => ({
      x: -17 + index * 4.1,
      y: -2.05 + Math.sin(index * 2.4) * 0.68,
      phase: index * 0.67,
      scale: 0.9 + seeded(index, 2) * 0.65,
    }));
    this.smokeMesh = new THREE.InstancedMesh(geometry, material, this.smokeSeeds.length);
    this.smokeMesh.renderOrder = 2;
    this.smokeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.smokeMesh);
  }

  private createBanners() {
    const atlas = this.own(createBannerAtlas());
    // The atlas carries its own dark cloth shading and ember-lit trim; skip the warm key and ACES grade here so team hues stay true.
    const clothMaterial = this.own(new THREE.MeshBasicMaterial({ map: atlas, toneMapped: false, side: THREE.DoubleSide }));
    const poleMaterial = this.own(new THREE.MeshStandardMaterial({ color: 0x343638, metalness: 0.64, roughness: 0.48 }));
    const finialMaterial = this.own(new THREE.MeshStandardMaterial({ color: 0xa87748, metalness: 0.72, roughness: 0.35 }));
    const poleGeometry = this.own(new THREE.CylinderGeometry(0.05, 0.075, 5.8, 7));
    const finialGeometry = this.own(new THREE.SphereGeometry(0.13, 8, 6));
    this.poleMesh = new THREE.InstancedMesh(poleGeometry, poleMaterial, 4);
    this.finialMesh = new THREE.InstancedMesh(finialGeometry, finialMaterial, 4);
    this.poleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.finialMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.poleMesh, this.finialMesh);

    const width = 2.45, height = 4.8;
    for (let team = 0; team < 4; team++) {
      const geometry = this.own(new THREE.PlaneGeometry(width, height, 12, 14));
      const uv = geometry.getAttribute('uv');
      for (let vertex = 0; vertex < uv.count; vertex++) uv.setX(vertex, (team + uv.getX(vertex)) / 4);
      uv.needsUpdate = true;
      const position = geometry.getAttribute('position');
      const basePositions = new Float32Array(position.array.length); basePositions.set(position.array);
      const mesh = new THREE.Mesh(geometry, clothMaterial);
      mesh.position.set(width / 2, 2.95, 0.13);
      mesh.renderOrder = 5;
      const root = new THREE.Group(); root.add(mesh); this.scene.add(root);
      this.bannerRoots.push(root);
      this.bannerCloths.push({ mesh, basePositions, phase: team * 0.9, width });
    }
  }

  private createEmbers() {
    const count = Math.min(500, Math.round(260 * QUALITY[this.options.quality].particles));
    const geometry = this.own(new THREE.BufferGeometry());
    const positions = new Float32Array(count * 3);
    const speeds = new Float32Array(count), phases = new Float32Array(count), drifts = new Float32Array(count), sizes = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const x = (seeded(i, 0) + seeded(i, 7) + seeded(i, 8) - 1.5) * 14;
      const seed = { x, y: Math.pow(seeded(i, 1), 1.55) * 8.2, z: 1.8 + seeded(i, 2) * 1.4,
        speed: 0.5 + seeded(i, 3) * 1.05, phase: seeded(i, 4) * 8.5, drift: 0.16 + seeded(i, 5) * 0.62, size: 2.8 + seeded(i, 6) * 4.8 };
      positions.set([seed.x, seed.y, seed.z], i * 3);
      speeds[i] = seed.speed; phases[i] = seed.phase; drifts[i] = seed.drift; sizes[i] = seed.size;
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('aDrift', new THREE.BufferAttribute(drifts, 1));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    const material = this.own(new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uSunX: { value: 11.38 } },
      vertexShader: `
        attribute float aSpeed;
        attribute float aPhase;
        attribute float aDrift;
        attribute float aSize;
        uniform float uTime;
        uniform float uSunX;
        varying float vGlow;
        void main() {
          vec3 point = position;
          float rise = mod(uTime * aSpeed, 9.8);
          point.y = mod(position.y + rise, 9.8) - 9.5;
          point.x += uSunX;
          point.x += sin(uTime * 0.46 + aPhase) * aDrift;
          vec4 viewPosition = modelViewMatrix * vec4(point, 1.0);
          gl_Position = projectionMatrix * viewPosition;
          gl_PointSize = aSize * (0.76 + 0.24 * sin(uTime * 2.1 + aPhase));
          vGlow = 0.7 + 0.3 * abs(sin(uTime * 1.4 + aPhase));
        }
      `,
      fragmentShader: `
        varying float vGlow;
        void main() {
          float radius = length(gl_PointCoord - vec2(0.5));
          float alpha = (1.0 - smoothstep(0.08, 0.5, radius)) * vGlow;
          gl_FragColor = vec4(1.0, 0.52, 0.16, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }));
    this.emberMaterial = material;
    const points = new THREE.Points(geometry, material);
    points.renderOrder = 4;
    this.scene.add(points);
  }

  private resize() {
    if (!this.renderer || !this.camera) return;
    const width = Math.max(1, this.options.canvasHost.clientWidth || window.innerWidth);
    const height = Math.max(1, this.options.canvasHost.clientHeight || window.innerHeight);
    const aspect = width / height;
    const viewHeight = 20;
    const viewWidth = viewHeight * aspect;
    this.camera.left = -viewWidth / 2; this.camera.right = viewWidth / 2;
    this.camera.top = viewHeight / 2; this.camera.bottom = -viewHeight / 2;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.skyPlane?.scale.set(viewWidth / 100, viewHeight / 45, 1);
    if (this.emberMaterial) this.emberMaterial.uniforms.uSunX.value = viewWidth * 0.32;
    const hostRect = this.options.canvasHost.getBoundingClientRect();
    const panel = this.backdrop.querySelector<HTMLElement>('.setup-screen--home .setup-card');
    const panelRight = panel ? panel.getBoundingClientRect().right - hostRect.left : width * 0.4;
    this.bannerBounds = computeTitleBannerLayout(width, height, panelRight);
    const pixelsPerUnit = height / 20;
    const matrix = new THREE.Matrix4(), quaternion = new THREE.Quaternion(), position = new THREE.Vector3(), size = new THREE.Vector3();
    for (let i = 0; i < 4; i++) {
      const layout = this.bannerBounds[i];
      const x = (layout.center - width / 2) / pixelsPerUnit;
      const scale = layout.scale;
      const ground = ridgeHeightAt(x) + 0.1;
      const depth = 2.15 + i * 0.22;
      const rootX = x - 2.45 * scale / 2;
      this.bannerRoots[i].position.set(rootX, ground, depth);
      this.bannerRoots[i].scale.setScalar(scale);
      position.set(rootX, ground + 2.9 * scale, depth - 0.1); size.set(scale, scale, scale);
      matrix.compose(position, quaternion, size); this.poleMesh?.setMatrixAt(i, matrix);
      position.set(rootX, ground + 5.95 * scale, depth - 0.1); size.setScalar(scale * 0.85);
      matrix.compose(position, quaternion, size); this.finialMesh?.setMatrixAt(i, matrix);
    }
    if (this.poleMesh) this.poleMesh.instanceMatrix.needsUpdate = true;
    if (this.finialMesh) this.finialMesh.instanceMatrix.needsUpdate = true;
  }

  private updateCloth() {
    for (const cloth of this.bannerCloths) {
      const position = cloth.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let vertex = 0; vertex < position.count; vertex++) {
        const offset = vertex * 3;
        const x = cloth.basePositions[offset], y = cloth.basePositions[offset + 1];
        const edge = Math.max(0, Math.min(1, (x + cloth.width / 2) / cloth.width));
        const phase = this.elapsed * 0.68 + cloth.phase + y * 0.75 + x * 0.8;
        position.setXYZ(vertex, x + Math.sin(phase) * 0.18 * edge, y, Math.cos(phase * 0.76) * 0.12 * edge);
      }
      position.needsUpdate = true;
      cloth.mesh.geometry.computeVertexNormals();
    }
  }

  private updateSmoke() {
    if (!this.smokeMesh) return;
    const matrix = new THREE.Matrix4(), quaternion = new THREE.Quaternion(), scale = new THREE.Vector3();
    const position = new THREE.Vector3();
    for (let i = 0; i < this.smokeSeeds.length; i++) {
      const smoke = this.smokeSeeds[i];
      const x = smoke.x + Math.sin(this.elapsed * 0.12 + smoke.phase) * 0.65;
      const y = smoke.y + Math.sin(this.elapsed * 0.18 + smoke.phase) * 0.12;
      position.set(x, y, -0.2 + i * 0.025);
      scale.set(smoke.scale, smoke.scale, 1);
      matrix.compose(position, quaternion, scale);
      this.smokeMesh.setMatrixAt(i, matrix);
    }
    this.smokeMesh.instanceMatrix.needsUpdate = true;
  }

  private draw() {
    if (!this.renderer || !this.camera) return;
    this.updateCloth();
    this.updateSmoke();
    if (this.emberMaterial) this.emberMaterial.uniforms.uTime.value = this.elapsed;
    this.renderer.render(this.scene, this.camera);
    this.renderedCalls = this.renderer.info.render.calls;
    this.frameCount++;
  }

  private stopListening() {
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('resize', this.onResize);
  }

  private syncVisibility() {
    if (this.state === 'idle' || this.state === 'disposed') return;
    if (document.hidden) {
      this.state = transitionBackdropLifecycle(this.state, 'pause');
      if (this.frame !== undefined) cancelAnimationFrame(this.frame);
      this.frame = undefined;
    } else if (this.state === 'paused') {
      this.state = transitionBackdropLifecycle(this.state, 'resume');
      this.lastFrame = performance.now();
      this.schedule();
    }
  }

  private schedule() {
    if (this.state !== 'running' || this.frame !== undefined) return;
    this.frame = requestAnimationFrame(this.renderFrame);
  }

  private renderFrame = (now: number) => {
    this.frame = undefined;
    if (this.state !== 'running' || !this.renderer) return;
    this.elapsed += Math.max(0, Math.min(0.1, (now - this.lastFrame) / 1000));
    this.lastFrame = now;
    // A very small camera arc keeps the composition alive without moving the title safe area.
    if (this.camera) {
      this.camera.position.x = titleBackdropOrbitAngle(this.elapsed) * 0.6;
      this.camera.lookAt(0, 0, 0);
    }
    try { this.draw(); this.schedule(); }
    catch { this.dispose(); }
  };
}
