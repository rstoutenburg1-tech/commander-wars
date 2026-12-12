import * as THREE from 'three';
import { rasterizeEmblem, type HeraldicBeast } from './heraldry';
import { BONE_TRIM, teamBeast, teamClothColor } from './team-palette';

const BANNER_WIDTH = 256;
const BANNER_HEIGHT = 176;
const SHIELD_SIZE = 128;
const bannerTextures = new Map<string, THREE.CanvasTexture | null>();
const shieldTextures = new Map<number, THREE.CanvasTexture | null>();
const bannerMaterials = new Map<string, THREE.MeshStandardMaterial>();
const shieldMaterials = new Map<number, THREE.MeshStandardMaterial>();
const bannerPoleGeometry = new THREE.CylinderGeometry(1, 1, 1, 8);
const bannerClothGeometry = new THREE.PlaneGeometry(1, 1);
const bannerFinialGeometry = new THREE.SphereGeometry(1, 8, 6);
const shieldDiscGeometry = new THREE.CircleGeometry(1, 32);
const woodMaterial = new THREE.MeshStandardMaterial({ color: '#3B2A20', roughness: 0.86 });
woodMaterial.userData.sharedRuntimeMaterial = true;

function ownerKey(team: number | null) { return team === null ? 'neutral' : `team-${team}`; }

function makeCanvas(width: number, height = width): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D context is unavailable for heraldry textures');
  return { canvas, context };
}

function createCoverageImage(beast: HeraldicBeast, size: number, variant: 'full' | 'minimap', color: string) {
  const { canvas, context } = makeCanvas(size), coverage = rasterizeEmblem(beast, size, variant);
  const image = context.createImageData(size, size);
  const [red, green, blue] = color.match(/[\da-f]{2}/gi)!.map(value => parseInt(value, 16));
  for (let i = 0; i < coverage.length; i++) {
    const offset = i * 4;
    image.data[offset] = red; image.data[offset + 1] = green; image.data[offset + 2] = blue;
    image.data[offset + 3] = Math.round(coverage[i] * 255);
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

function buildBannerTexture(team: number | null): THREE.CanvasTexture {
  const { canvas, context: ctx } = makeCanvas(BANNER_WIDTH, BANNER_HEIGHT);
  const cloth = teamClothColor(team), beast = team === null ? undefined : teamBeast(team);
  // The cut-out notch is part of the flag silhouette, leaving a transparent swallow-tail.
  const tailDepth = BANNER_WIDTH * 0.16, notchStart = BANNER_WIDTH - tailDepth;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(BANNER_WIDTH, 0); ctx.lineTo(BANNER_WIDTH, BANNER_HEIGHT * 0.35);
  ctx.lineTo(notchStart, BANNER_HEIGHT / 2); ctx.lineTo(BANNER_WIDTH, BANNER_HEIGHT * 0.65);
  ctx.lineTo(BANNER_WIDTH, BANNER_HEIGHT); ctx.lineTo(0, BANNER_HEIGHT); ctx.closePath();
  ctx.fillStyle = cloth; ctx.fill();
  ctx.strokeStyle = BONE_TRIM; ctx.lineWidth = BANNER_HEIGHT * 0.06; ctx.lineJoin = 'miter'; ctx.stroke();
  if (beast) {
    const emblemSize = BANNER_HEIGHT * 0.7;
    const emblem = createCoverageImage(beast, emblemSize, 'full', BONE_TRIM);
    ctx.drawImage(emblem, (notchStart - emblemSize) / 2, (BANNER_HEIGHT - emblemSize) / 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Owner-cached cloth textures; null uses neutral steel and carries no beast. */
export function bannerTexture(team: number | null): THREE.CanvasTexture | null {
  const key = ownerKey(team);
  if (bannerTextures.has(key)) return bannerTextures.get(key)!;
  const texture = typeof document === 'undefined' ? null : buildBannerTexture(team);
  bannerTextures.set(key, texture);
  return texture;
}

function buildShieldTexture(team: number): THREE.CanvasTexture {
  const { canvas, context: ctx } = makeCanvas(SHIELD_SIZE);
  ctx.fillStyle = teamClothColor(team); ctx.beginPath(); ctx.arc(64, 64, 62.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = BONE_TRIM; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(64, 64, 58, 0, Math.PI * 2); ctx.stroke();
  const emblemSize = SHIELD_SIZE * 0.7;
  const emblem = createCoverageImage(teamBeast(team), emblemSize, 'full', BONE_TRIM);
  ctx.drawImage(emblem, (SHIELD_SIZE - emblemSize) / 2, (SHIELD_SIZE - emblemSize) / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function shieldTexture(team: number): THREE.CanvasTexture | null {
  const key = Number.isInteger(team) && team >= 0 && team < 4 ? team : 0;
  if (shieldTextures.has(key)) return shieldTextures.get(key)!;
  const texture = typeof document === 'undefined' ? null : buildShieldTexture(key);
  shieldTextures.set(key, texture);
  return texture;
}

function bannerMaterial(team: number | null): THREE.MeshStandardMaterial {
  const key = ownerKey(team), cached = bannerMaterials.get(key);
  if (cached) return cached;
  const texture = bannerTexture(team);
  const material = new THREE.MeshStandardMaterial({ map: texture, color: texture ? '#FFFFFF' : teamClothColor(team), transparent: true, alphaTest: 0.48, side: THREE.DoubleSide, roughness: 0.82 });
  material.userData.sharedRuntimeMaterial = true;
  bannerMaterials.set(key, material);
  return material;
}

/** Creates a compact wood pole, swallow-tail cloth, and finial in local +Z-facing space. */
export function createHeraldicBanner(team: number | null, height = 1.8): THREE.Group {
  const h = Number.isFinite(height) ? Math.max(0.1, height) : 1.8;
  const group = new THREE.Group(); group.name = 'heraldic_banner'; group.userData.pickable = false;
  const pole = new THREE.Mesh(bannerPoleGeometry, woodMaterial);
  const poleHeight = 0.85 * h;
  pole.name = 'heraldic_banner_pole'; pole.scale.set(0.035 * h, poleHeight, 0.035 * h); pole.position.y = poleHeight / 2; group.add(pole);
  const cloth = new THREE.Mesh(bannerClothGeometry, bannerMaterial(team));
  const clothWidth = 0.8 * h, clothHeight = 0.55 * h, clothTop = 0.835 * h;
  cloth.name = 'heraldic_banner_cloth'; cloth.scale.set(clothWidth, clothHeight, 1); cloth.position.set(0.035 * h + clothWidth / 2, clothTop - clothHeight / 2, 0.045 * h); group.add(cloth);
  const finial = new THREE.Mesh(bannerFinialGeometry, woodMaterial);
  finial.name = 'heraldic_banner_finial'; finial.scale.setScalar(0.075 * h); finial.position.set(0, 0.925 * h, 0); group.add(finial);
  return group;
}

/** Swaps the cached owner material on a live territory banner. */
export function setHeraldicBannerOwner(banner: THREE.Object3D, team: number | null): void {
  const cloth = banner.getObjectByName('heraldic_banner_cloth');
  if (cloth instanceof THREE.Mesh) cloth.material = bannerMaterial(team);
}

function shieldMaterial(team: number): THREE.MeshStandardMaterial {
  const key = Number.isInteger(team) && team >= 0 && team < 4 ? team : 0;
  const cached = shieldMaterials.get(key);
  if (cached) return cached;
  const texture = shieldTexture(key);
  const material = new THREE.MeshStandardMaterial({ map: texture, color: texture ? '#FFFFFF' : teamClothColor(key), transparent: true, alphaTest: 0.08, side: THREE.DoubleSide, depthWrite: true, polygonOffset: true, polygonOffsetFactor: -1, roughness: 0.8 });
  material.userData.sharedRuntimeMaterial = true;
  shieldMaterials.set(key, material);
  return material;
}

/** Attaches a shared-geometry bone crest just above the visible shield's outer face. */
export function addShieldEmblem(root: THREE.Object3D, team: number): boolean {
  const shieldNames = new Set(['Round_Shield', 'Barbarian_Round_Shield']);
  let shield: THREE.Mesh | undefined;
  const visibleInRoot = (object: THREE.Object3D) => {
    for (let current: THREE.Object3D | null = object; current; current = current.parent) {
      if (!current.visible) return false;
      if (current === root) return true;
    }
    return false;
  };
  root.traverse(object => {
    if (!shield && object instanceof THREE.Mesh && shieldNames.has(object.name) && visibleInRoot(object)) shield = object;
  });
  if (!shield) return false;
  const mesh = shield;
  let bounds = mesh.geometry.boundingBox?.clone();
  if (!bounds) {
    const positions = mesh.geometry.getAttribute('position');
    if (!positions) return false;
    bounds = new THREE.Box3().setFromBufferAttribute(positions as THREE.BufferAttribute);
  }
  const size = bounds.getSize(new THREE.Vector3()), center = bounds.getCenter(new THREE.Vector3());
  const dimensions = [size.x, size.y, size.z], normalAxis = dimensions.indexOf(Math.min(...dimensions));
  const faceSize = Math.max(0.001, Math.min(...dimensions.filter((_, index) => index !== normalAxis)));
  const offset = Math.max(0.002, faceSize * 0.012);
  const emblem = new THREE.Mesh(shieldDiscGeometry, shieldMaterial(team));
  emblem.name = 'heraldic_shield_emblem'; emblem.userData.pickable = false;
  emblem.position.copy(center);
  if (normalAxis === 0) {
    emblem.position.x = bounds.max.x + offset; emblem.rotation.y = Math.PI / 2;
  } else if (normalAxis === 1) {
    emblem.position.y = bounds.max.y + offset; emblem.rotation.x = -Math.PI / 2;
  } else {
    emblem.position.z = bounds.max.z + offset;
  }
  emblem.scale.setScalar(faceSize * 0.475);
  mesh.add(emblem);
  return true;
}

function localVisualTopPoint(root: THREE.Object3D): THREE.Vector3 {
  root.updateWorldMatrix(true, true);
  const inverseRoot = root.matrixWorld.clone().invert();
  const point = new THREE.Vector3();
  const top = new THREE.Vector3();
  let highest = Number.NEGATIVE_INFINITY;
  let topX = 0, topZ = 0, topCount = 0;
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh) || !object.visible) return;
    const positions = object.geometry.getAttribute('position');
    if (!positions) return;
    const meshToRoot = inverseRoot.clone().multiply(object.matrixWorld);
    for (let index = 0; index < positions.count; index++) {
      point.fromBufferAttribute(positions as THREE.BufferAttribute, index).applyMatrix4(meshToRoot);
      if (point.y > highest + 1e-5) {
        highest = point.y; topX = point.x; topZ = point.z; topCount = 1;
      } else if (Math.abs(point.y - highest) <= 1e-5) {
        highest = Math.max(highest, point.y); topX += point.x; topZ += point.z; topCount++;
      }
    }
  });
  if (!Number.isFinite(highest)) top.set(0, 8, 0);
  else top.set(topX / topCount, highest, topZ / topCount);
  return top;
}

/** Seats the Keep pennant on its roofline, sinking its pole base slightly into the model. */
export function addKeepHeraldicBanner(root: THREE.Object3D, team: number): THREE.Group {
  const localTop = localVisualTopPoint(root);
  const worldScaleY = Math.max(0.001, root.getWorldScale(new THREE.Vector3()).y);
  const worldHeight = Math.min(7, Math.max(4.5, localTop.y * worldScaleY * 0.3));
  const height = worldHeight / worldScaleY;
  const banner = createHeraldicBanner(team, height);
  banner.position.set(localTop.x, localTop.y - height * 0.02, localTop.z);
  root.add(banner);
  return banner;
}
