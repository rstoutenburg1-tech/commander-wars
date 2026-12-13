import * as THREE from 'three';
import type { GraphicsGrade, Quality } from './graphics';

const gradeFragment = `
  uniform sampler2D source;
  uniform float exposure;
  uniform float contrast;
  uniform float saturation;
  uniform float vignette;
  uniform float aspect;
  uniform float toScreen;
  varying vec2 vUv;
  vec3 aces(vec3 color) {
    return clamp((color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14), 0.0, 1.0);
  }
  vec3 linearToSrgb(vec3 color) {
    vec3 low = color * 12.92;
    vec3 high = 1.055 * pow(max(color, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
    return mix(low, high, step(vec3(0.0031308), color));
  }
  void main() {
    vec3 color = texture2D(source, vUv).rgb * exposure;
    color = max((color - 0.5) * contrast + 0.5, vec3(0.0));
    float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color = mix(vec3(luminance), color, saturation);
    color = aces(color);
    vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);
    float edge = smoothstep(0.25, 0.78, length(p));
    color *= 1.0 - edge * vignette;
    if (toScreen > 0.5) color = linearToSrgb(color);
    gl_FragColor = vec4(color, 1.0);
  }
`;

const passthroughVertex = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const extractFragment = `
  uniform sampler2D source;
  uniform float threshold;
  varying vec2 vUv;
  void main() {
    vec3 color = texture2D(source, vUv).rgb;
    float brightness = max(max(color.r, color.g), color.b);
    float contribution = max(brightness - threshold, 0.0) / max(brightness, 0.0001);
    gl_FragColor = vec4(color * contribution, 1.0);
  }
`;

const blurFragment = `
  uniform sampler2D source;
  uniform vec2 texel;
  uniform vec2 direction;
  varying vec2 vUv;
  void main() {
    vec2 stepUv = texel * direction;
    vec4 color = texture2D(source, vUv) * 0.227027;
    color += texture2D(source, vUv + stepUv * 1.384615) * 0.316216;
    color += texture2D(source, vUv - stepUv * 1.384615) * 0.316216;
    color += texture2D(source, vUv + stepUv * 3.230769) * 0.070270;
    color += texture2D(source, vUv - stepUv * 3.230769) * 0.070270;
    gl_FragColor = color;
  }
`;

const compositeFragment = `
  uniform sampler2D baseImage;
  uniform sampler2D bloomImage;
  uniform float exposure;
  uniform float contrast;
  uniform float saturation;
  uniform float aspect;
  uniform float vignette;
  uniform float bloomStrength;
  varying vec2 vUv;
  vec3 aces(vec3 color) {
    return clamp((color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14), 0.0, 1.0);
  }
  vec3 linearToSrgb(vec3 color) {
    vec3 low = color * 12.92;
    vec3 high = 1.055 * pow(max(color, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
    return mix(low, high, step(vec3(0.0031308), color));
  }
  void main() {
    vec3 color = (texture2D(baseImage, vUv).rgb + texture2D(bloomImage, vUv).rgb * bloomStrength) * exposure;
    color = max((color - 0.5) * contrast + 0.5, vec3(0.0));
    float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color = aces(mix(vec3(luminance), color, saturation));
    vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);
    float edge = smoothstep(0.25, 0.78, length(p));
    color *= 1.0 - edge * vignette;
    gl_FragColor = vec4(linearToSrgb(color), 1.0);
  }
`;

function renderTarget(width: number, height: number, depthBuffer = true) {
  return new THREE.WebGLRenderTarget(width, height, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    depthBuffer,
    stencilBuffer: false,
  });
}

function fullscreenMaterial(fragmentShader: string, uniforms: THREE.ShaderMaterialParameters['uniforms'] = {}) {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: passthroughVertex,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
}

/** Small project-owned post chain: grade at all tiers, vignette at Medium, bloom at High. */
export class BattlefieldPostProcessing {
  private readonly sceneTarget = renderTarget(1, 1);
  private readonly fullscreenScene = new THREE.Scene();
  private readonly fullscreenCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  private readonly fullscreenQuad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly gradeMaterial: THREE.ShaderMaterial;
  private readonly extractMaterial: THREE.ShaderMaterial;
  private readonly blurMaterial: THREE.ShaderMaterial;
  private readonly compositeMaterial: THREE.ShaderMaterial;
  private highTargets?: { bloom: THREE.WebGLRenderTarget; blur: THREE.WebGLRenderTarget };
  private width = 1;
  private height = 1;
  private pixelRatio = 1;
  private sceneTargetWidth = 1;
  private sceneTargetHeight = 1;
  private bloomTargetWidth = 1;
  private bloomTargetHeight = 1;
  private quality: Quality = 'medium';
  private lastDrawCalls = { scene: 0, grade: 0, bloomExtract: 0, bloomBlurHorizontal: 0, bloomBlurVertical: 0, composite: 0 };

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.Camera) {
    this.gradeMaterial = fullscreenMaterial(gradeFragment, {
      source: { value: null }, exposure: { value: 1 }, contrast: { value: 1 }, saturation: { value: 1 },
      vignette: { value: 0 }, aspect: { value: 1 }, toScreen: { value: 1 },
    });
    this.extractMaterial = fullscreenMaterial(extractFragment, { source: { value: null }, threshold: { value: 0.86 } });
    this.blurMaterial = fullscreenMaterial(blurFragment, {
      source: { value: null }, texel: { value: new THREE.Vector2(1, 1) }, direction: { value: new THREE.Vector2(1, 0) },
    });
    this.compositeMaterial = fullscreenMaterial(compositeFragment, {
      baseImage: { value: null }, bloomImage: { value: null }, exposure: { value: 1 }, contrast: { value: 1 }, saturation: { value: 1 },
      aspect: { value: 1 }, vignette: { value: 0.16 }, bloomStrength: { value: 0.24 },
    });
    this.fullscreenQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.gradeMaterial);
    this.fullscreenScene.add(this.fullscreenQuad);
    this.fullscreenCamera.position.z = 1;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1;
  }

  get drawCallsByPass() { return { ...this.lastDrawCalls }; }

  setGrade(grade: GraphicsGrade) {
    this.gradeMaterial.uniforms.exposure.value = grade.exposure;
    this.gradeMaterial.uniforms.contrast.value = grade.contrast;
    this.gradeMaterial.uniforms.saturation.value = grade.saturation;
    this.compositeMaterial.uniforms.exposure.value = grade.exposure;
    this.compositeMaterial.uniforms.contrast.value = grade.contrast;
    this.compositeMaterial.uniforms.saturation.value = grade.saturation;
  }

  setQuality(quality: Quality) {
    this.quality = quality;
    if (quality === 'high' && !this.highTargets) this.allocateHighTargets();
    else if (quality !== 'high' && this.highTargets) this.disposeHighTargets();
    this.gradeMaterial.uniforms.vignette.value = quality === 'low' ? 0 : 0.16;
  }

  setSize(width: number, height: number, pixelRatio: number) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.pixelRatio = Math.max(0.5, pixelRatio);
    const drawingWidth = Math.max(1, Math.round(this.width * this.pixelRatio));
    const drawingHeight = Math.max(1, Math.round(this.height * this.pixelRatio));
    const sceneWidth = this.quality === 'low' ? 1 : drawingWidth;
    const sceneHeight = this.quality === 'low' ? 1 : drawingHeight;
    if (sceneWidth !== this.sceneTargetWidth || sceneHeight !== this.sceneTargetHeight) {
      this.sceneTarget.setSize(sceneWidth, sceneHeight);
      this.sceneTargetWidth = sceneWidth; this.sceneTargetHeight = sceneHeight;
    }
    this.gradeMaterial.uniforms.aspect.value = this.width / this.height;
    this.compositeMaterial.uniforms.aspect.value = this.width / this.height;
    if (this.highTargets) {
      const halfWidth = Math.max(1, Math.floor(this.width / 2));
      const halfHeight = Math.max(1, Math.floor(this.height / 2));
      if (halfWidth !== this.bloomTargetWidth || halfHeight !== this.bloomTargetHeight) {
        this.highTargets.bloom.setSize(halfWidth, halfHeight);
        this.highTargets.blur.setSize(halfWidth, halfHeight);
        this.bloomTargetWidth = halfWidth; this.bloomTargetHeight = halfHeight;
        (this.blurMaterial.uniforms.texel.value as THREE.Vector2).set(1 / halfWidth, 1 / halfHeight);
      }
    }
  }

  render() {
    this.lastDrawCalls = { scene: 0, grade: 0, bloomExtract: 0, bloomBlurHorizontal: 0, bloomBlurVertical: 0, composite: 0 };
    if (this.quality === 'low') {
      // Low folds the exposure ramp into the renderer's ACES tonemapper and draws straight to screen.
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = this.gradeMaterial.uniforms.exposure.value as number;
      const before = this.renderer.info.render.calls;
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
      this.lastDrawCalls.scene = this.renderer.info.render.calls - before;
      return;
    }
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.setRenderTarget(this.sceneTarget);
    if (!this.renderer.autoClear) this.renderer.clear(true, true, true);
    const sceneStart = this.renderer.info.render.calls;
    this.renderer.render(this.scene, this.camera);
    this.lastDrawCalls.scene = this.renderer.info.render.calls - sceneStart;
    this.gradeMaterial.uniforms.source.value = this.sceneTarget.texture;

    if (this.quality === 'high' && this.highTargets) {
      this.renderHighQuality();
      return;
    }
    this.gradeMaterial.uniforms.toScreen.value = 1;
    this.renderFullscreen(this.gradeMaterial, null, 'grade');
  }

  private renderHighQuality() {
    const targets = this.highTargets!;
    this.extractMaterial.uniforms.source.value = this.sceneTarget.texture;
    this.renderFullscreen(this.extractMaterial, targets.bloom, 'bloomExtract');
    this.blurMaterial.uniforms.source.value = targets.bloom.texture;
    (this.blurMaterial.uniforms.direction.value as THREE.Vector2).set(1, 0);
    this.renderFullscreen(this.blurMaterial, targets.blur, 'bloomBlurHorizontal');
    this.blurMaterial.uniforms.source.value = targets.blur.texture;
    (this.blurMaterial.uniforms.direction.value as THREE.Vector2).set(0, 1);
    this.renderFullscreen(this.blurMaterial, targets.bloom, 'bloomBlurVertical');

    this.compositeMaterial.uniforms.baseImage.value = this.sceneTarget.texture;
    this.compositeMaterial.uniforms.bloomImage.value = targets.bloom.texture;
    this.renderFullscreen(this.compositeMaterial, null, 'composite');
  }

  private renderFullscreen(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null, pass: 'grade' | 'bloomExtract' | 'bloomBlurHorizontal' | 'bloomBlurVertical' | 'composite') {
    this.fullscreenQuad.material = material;
    this.renderer.setRenderTarget(target);
    if (!this.renderer.autoClear) this.renderer.clear(true, true, true);
    const before = this.renderer.info.render.calls;
    this.renderer.render(this.fullscreenScene, this.fullscreenCamera);
    this.lastDrawCalls[pass] = this.renderer.info.render.calls - before;
  }

  private allocateHighTargets() {
    const halfWidth = Math.max(1, Math.floor(this.width / 2));
    const halfHeight = Math.max(1, Math.floor(this.height / 2));
    this.bloomTargetWidth = halfWidth; this.bloomTargetHeight = halfHeight;
    this.highTargets = { bloom: renderTarget(halfWidth, halfHeight, false), blur: renderTarget(halfWidth, halfHeight, false) };
    (this.blurMaterial.uniforms.texel.value as THREE.Vector2).set(1 / halfWidth, 1 / halfHeight);
  }

  private disposeHighTargets() {
    this.highTargets?.bloom.dispose();
    this.highTargets?.blur.dispose();
    this.highTargets = undefined;
  }

  dispose() {
    this.sceneTarget.dispose();
    this.disposeHighTargets();
    this.fullscreenQuad.geometry.dispose();
    this.gradeMaterial.dispose();
    this.extractMaterial.dispose();
    this.blurMaterial.dispose();
    this.compositeMaterial.dispose();
  }
}
