import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { getBounds } from '@gltf-transform/functions';
import clipData from './data/clips.json' with { type: 'json' };
import heightBounds from './data/height-bounds.json' with { type: 'json' };
import teamMaskMinimumCoverage from './data/team-mask-minimum-coverage.json' with { type: 'json' };
import skeletonData from './data/skeleton-mixamo.json' with { type: 'json' };
import { getLodTargets, textureSizeForClassLod, type AssetClass, type LodLevel, type QualityTier } from './lod.ts';
import { nodeFs, type ArtFileSystem } from './spend.ts';
import { whitePixelCoverage } from './png.ts';

export interface LodFacts {
  triangles: number;
  textureEdges: number[];
  hasNormalMap: boolean;
  hasTeamMask: boolean;
  clips: string[];
  horizontalRootTranslationClips: string[];
  boneNames: string[];
  bounds?: { x: number; y: number; z: number };
  meshCount?: number;
  skinnedMeshCount?: number;
  skinCount?: number;
  boneWorldPositions?: Record<string, { x: number; y: number; z: number }>;
  teamMaskCoverage?: number;
}

export interface AssetFacts {
  entity: string;
  class: AssetClass;
  tier: QualityTier;
  totalBytes: number;
  lods: Partial<Record<LodLevel, LodFacts>>;
  requiredClips?: string[];
  attackClip?: string;
}

export interface CheckReport { ok: boolean; errors: string[]; warnings: string[] }

const LEVELS: LodLevel[] = ['lod0', 'lod1', 'lod2'];
const CHARACTER_CLASSES = new Set<AssetClass>(['troop', 'hero', 'knight', 'golem']);
const BIPED_CLASSES = new Set<AssetClass>(['troop', 'hero', 'knight']);
const MASK_CLASSES = new Set<AssetClass>(['troop', 'hero', 'knight', 'golem', 'structure', 'keep']);
const TEAM_MASK_MINIMUM_COVERAGE = teamMaskMinimumCoverage as Record<AssetClass, number>;
const UPRIGHT_CLASSES = new Set<AssetClass>(['troop', 'hero', 'knight', 'golem']);
const REQUIRED_BY_CLASS = clipData.requiredByClass as Record<string, string[]>;
const OPTIONAL_BY_CLASS = clipData.optionalByClass as Record<string, string[]>;
const ALLOWED_CLIPS = new Set(clipData.allowedClips);
const EXPECTED_SKELETON = new Set(skeletonData.bones);
// Processed characters are normalized to meters; allow at most 1 cm of X/Z error.
const ROOT_HORIZONTAL_TOLERANCE_METERS = 0.01;

export function checkAssetFacts(facts: AssetFacts): CheckReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  let targets: ReturnType<typeof getLodTargets>;
  try { targets = getLodTargets(facts.class, facts.tier); }
  catch (error) { errors.push(error instanceof Error ? error.message : 'Asset class has no LOD budget.'); return { ok: false, errors, warnings }; }

  if (!Number.isFinite(facts.totalBytes) || facts.totalBytes > 30_000_000) errors.push(`Staged download size ${facts.totalBytes} bytes exceeds the 30 MB total budget.`);
  const coverageMinimum = /_(?:damaged|critical)$/.test(facts.entity) ? 0 : TEAM_MASK_MINIMUM_COVERAGE[facts.class];
  const bounds = facts.lods.lod0?.bounds;
  const classHeight = (heightBounds as Record<AssetClass, { min: number; max: number }>)[facts.class];
  if (!bounds || ![bounds.x, bounds.y, bounds.z].every(Number.isFinite)) {
    errors.push('LOD0 world-space bounds could not be measured from the GLB.');
  } else {
    if (bounds.y < classHeight.min || bounds.y > classHeight.max) {
      errors.push(`LOD0 world-space height ${bounds.y.toFixed(2)} m is outside the ${facts.class} range ${classHeight.min}–${classHeight.max} m.`);
    }
    if (UPRIGHT_CLASSES.has(facts.class) && bounds.y < bounds.x && bounds.y < bounds.z) {
      errors.push(`LOD0 Y extent ${bounds.y.toFixed(2)} m is smaller than both X (${bounds.x.toFixed(2)} m) and Z (${bounds.z.toFixed(2)} m); the ${facts.class} may be lying down or use the wrong up axis.`);
    }
  }

  for (const level of LEVELS) {
    const lod = facts.lods[level];
    if (!lod) { errors.push(`Missing required ${level.toUpperCase()} model.`); continue; }
    if (lod.triangles > targets[level]) errors.push(`${level.toUpperCase()} triangle count ${lod.triangles} exceeds the ${facts.class}/${facts.tier} budget of ${targets[level]}.`);
    const textureLimit = textureSizeForClassLod(facts.class, facts.tier, level);
    for (const edge of lod.textureEdges) if (edge > textureLimit) errors.push(`${level.toUpperCase()} texture longest edge ${edge}px exceeds the ${facts.tier} limit of ${textureLimit}px.`);
    if (lod.hasNormalMap && facts.tier !== 'high') errors.push(`${level.toUpperCase()} normal map is not allowed on the ${facts.tier} tier.`);
    if (MASK_CLASSES.has(facts.class) && !lod.hasTeamMask) errors.push(`Team-colour mask is missing from ${facts.class} ${level.toUpperCase()}.`);
    if (MASK_CLASSES.has(facts.class) && coverageMinimum > 0 && (!Number.isFinite(lod.teamMaskCoverage) || lod.teamMaskCoverage! < coverageMinimum)) {
      errors.push(`${level.toUpperCase()} team-colour mask coverage ${Number.isFinite(lod.teamMaskCoverage) ? `${(lod.teamMaskCoverage! * 100).toFixed(2)}%` : 'could not be measured'} is below the required ${coverageMinimum * 100}%.`);
    }
    if (CHARACTER_CLASSES.has(facts.class) && (lod.meshCount !== 1 || lod.skinnedMeshCount !== 1)) {
      errors.push(`${facts.class} ${level.toUpperCase()} must contain exactly one skinned mesh and no extra meshes (found ${lod.skinnedMeshCount ?? 0} skinned of ${lod.meshCount ?? 0} total).`);
    }
    if (CHARACTER_CLASSES.has(facts.class) && level !== 'lod0') {
      if ((lod.skinCount ?? 0) < 1) errors.push(`${facts.class} ${level.toUpperCase()} must contain a skin for rebinding to LOD0 bones.`);
      const lod0 = facts.lods.lod0;
      if (lod0) {
        const lod0Joints = new Set(lod0.boneNames);
        const extraJoints = lod.boneNames.filter(name => !lod0Joints.has(name));
        if (extraJoints.length) errors.push(`${facts.class} ${level.toUpperCase()} joint names must be a subset of LOD0 (unexpected: ${extraJoints.join(', ')}).`);
        if (lod.clips.length > 0) {
          const lowerClips = new Set(lod.clips), lod0Clips = new Set(lod0.clips);
          if (lowerClips.size !== lod0Clips.size || [...lowerClips].some(clip => !lod0Clips.has(clip))) {
            errors.push(`${facts.class} ${level.toUpperCase()} animation clips must be empty or match LOD0.`);
          }
        }
      }
    }
    if (facts.class === 'prop') {
      if (lod.meshCount !== 1 || lod.skinnedMeshCount !== 0 || (lod.skinCount ?? 0) !== 0) {
        errors.push(`prop ${level.toUpperCase()} must contain exactly one static mesh and zero skins (found ${lod.meshCount ?? 0} meshes, ${lod.skinnedMeshCount ?? 0} skinned, ${lod.skinCount ?? 0} skins).`);
      }
      if (lod.clips.length > 0) {
        errors.push(`prop ${level.toUpperCase()} must have zero animations (found ${lod.clips.length}: ${lod.clips.join(', ')}).`);
      }
    }
    if (BIPED_CLASSES.has(facts.class)) {
      const hips = lod.boneWorldPositions?.['mixamorig:Hips'];
      const leftArm = lod.boneWorldPositions?.['mixamorig:LeftArm'];
      if (!hips || !leftArm) errors.push(`${facts.class} ${level.toUpperCase()} is missing Hips or LeftArm world positions for facing validation.`);
      else if (leftArm.x <= hips.x) errors.push(`${facts.class} ${level.toUpperCase()} LeftArm must be at positive X relative to Hips for +Z forward.`);
      if (lod.bounds && lod.bounds.x <= lod.bounds.z) errors.push(`${facts.class} ${level.toUpperCase()} must face +Z with X extent greater than Z (X=${lod.bounds.x.toFixed(2)}, Z=${lod.bounds.z.toFixed(2)}).`);
      else if (!lod.bounds) errors.push(`${facts.class} ${level.toUpperCase()} has no measured bounds for facing validation.`);
    }
    if (level === 'lod0') {
      for (const clip of lod.clips) if (!ALLOWED_CLIPS.has(clip)) errors.push(`Unknown clip name "${clip}" in LOD0.`);
      for (const clip of lod.horizontalRootTranslationClips) {
        errors.push(`Horizontal root/Hips translation in LOD0 clip "${clip}" exceeds the ${ROOT_HORIZONTAL_TOLERANCE_METERS} m rest-pose or clip-range tolerance; X and Z must stay in place (vertical Y motion is allowed).`);
      }
    }
    if (facts.class === 'troop' && level === 'lod0') {
      const actual = new Set(lod.boneNames);
      const missing = [...EXPECTED_SKELETON].filter(name => !actual.has(name));
      const extra = [...actual].filter(name => !EXPECTED_SKELETON.has(name));
      if (missing.length || extra.length) errors.push(`Foot troop skeleton in ${level.toUpperCase()} does not match the Tripo Mixamo list (missing: ${missing.join(', ') || 'none'}; extra: ${extra.join(', ') || 'none'}).`);
    }
  }

  const lod0 = facts.lods.lod0;
  if (lod0) {
    if (facts.class === 'troop' && !facts.attackClip) errors.push('Foot troop asset metadata is missing required attackClip.');
    const required = [
      ...(facts.requiredClips ?? REQUIRED_BY_CLASS[facts.class] ?? []),
      ...(facts.attackClip ? [facts.attackClip] : []),
    ];
    for (const clip of required) if (!lod0.clips.includes(clip)) errors.push(`Missing required clip "${clip}" in LOD0 for ${facts.class}.`);
    for (const clip of OPTIONAL_BY_CLASS[facts.class] ?? []) {
      if (!lod0.clips.includes(clip)) warnings.push(`Optional clip "${clip}" is missing for ${facts.class}.`);
    }
  }
  return { ok: errors.length === 0, errors, warnings };
}

function imageSize(image: Uint8Array, mimeType: string): [number, number] | undefined {
  const bytes = Buffer.from(image);
  if (mimeType === 'image/png' && bytes.length >= 24) return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  if (mimeType === 'image/ktx2' && bytes.length >= 28) return [bytes.readUInt32LE(20), bytes.readUInt32LE(24)];
  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
    for (let i = 2; i + 9 < bytes.length;) {
      if (bytes[i] !== 0xff) { i++; continue; }
      const marker = bytes[i + 1];
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || marker >= 0xd0 && marker <= 0xd7) { i += 2; continue; }
      const length = bytes.readUInt16BE(i + 2);
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) return [bytes.readUInt16BE(i + 7), bytes.readUInt16BE(i + 5)];
      i += 2 + length;
    }
  }
  return undefined;
}

export async function inspectGlb(bytes: Uint8Array, io: NodeIO, measureBounds = false): Promise<LodFacts> {
  const document = await io.readBinary(Buffer.from(bytes));
  const root = document.getRoot();
  let triangles = 0;
  for (const mesh of root.listMeshes()) for (const primitive of mesh.listPrimitives()) {
    const count = primitive.getIndices()?.getCount() ?? primitive.getAttribute('POSITION')?.getCount() ?? 0;
    const mode = primitive.getMode();
    if (mode === 4) triangles += Math.floor(count / 3);
    else if (mode === 5 || mode === 6) triangles += Math.max(0, count - 2);
  }
  const textureEdges: number[] = [];
  const textureNames: string[] = [];
  for (const texture of root.listTextures()) {
    const image = texture.getImage();
    if (!image) continue;
    const size = imageSize(image, texture.getMimeType());
    textureEdges.push(size ? Math.max(...size) : Number.POSITIVE_INFINITY);
    textureNames.push(`${texture.getName() ?? ''} ${texture.getURI() ?? ''}`.toLowerCase());
  }
  const hasNormalMap = root.listMaterials().some(material => Boolean(material.getNormalTexture()));
  const jointSet = new Set(root.listSkins().flatMap(skin => skin.listJoints()));
  const meshNodes = root.listNodes().filter(node => node.getMesh());
  const skinnedMeshCount = meshNodes.filter(node => node.getSkin()).length;
  const boneWorldPositions = Object.fromEntries([...jointSet].flatMap(node => {
    const name = node.getName();
    if (!name) return [];
    const [x, y, z] = node.getWorldTranslation();
    return [[name, { x, y, z }]];
  }));
  const rootJoints = new Set([...jointSet].filter(joint => {
    const name = joint.getName() ?? '';
    return /(?:^|:)hips$/i.test(name) || !joint.getParentNode() || !jointSet.has(joint.getParentNode()!);
  }));
  const horizontalRootTranslationClips: string[] = [];
  const clips: string[] = [];
  for (const animation of root.listAnimations()) {
    const name = animation.getName() ?? '<unnamed>';
    clips.push(name);
    const hasHorizontalRootMotion = animation.listChannels().some(channel => {
      const target = channel.getTargetNode();
      const sampler = channel.getSampler();
      const output = sampler?.getOutput()?.getArray();
      if (channel.getTargetPath() !== 'translation' || !target || !rootJoints.has(target) || !output) return false;
      const [restX, , restZ] = target.getTranslation();
      const parentScale = target.getParentNode()?.getWorldScale() ?? [1, 1, 1];
      const cubicSpline = sampler?.getInterpolation() === 'CUBICSPLINE';
      let minX = Number.POSITIVE_INFINITY, maxX = Number.NEGATIVE_INFINITY;
      let minZ = Number.POSITIVE_INFINITY, maxZ = Number.NEGATIVE_INFINITY;
      for (let index = 0; index + 2 < output.length; index += 3) {
        const keyframe = !cubicSpline || Math.floor(index / 3) % 3 === 1;
        if (!keyframe) continue;
        minX = Math.min(minX, output[index]); maxX = Math.max(maxX, output[index]);
        minZ = Math.min(minZ, output[index + 2]); maxZ = Math.max(maxZ, output[index + 2]);
      }
      const scaleX = Math.abs(parentScale[0]), scaleZ = Math.abs(parentScale[2]);
      return (maxX - minX) * scaleX > ROOT_HORIZONTAL_TOLERANCE_METERS
        || (maxZ - minZ) * scaleZ > ROOT_HORIZONTAL_TOLERANCE_METERS
        || Math.max(Math.abs(minX - restX), Math.abs(maxX - restX)) * scaleX > ROOT_HORIZONTAL_TOLERANCE_METERS
        || Math.max(Math.abs(minZ - restZ), Math.abs(maxZ - restZ)) * scaleZ > ROOT_HORIZONTAL_TOLERANCE_METERS;
    });
    if (hasHorizontalRootMotion) horizontalRootTranslationClips.push(name);
  }
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  const worldBounds = measureBounds && scene ? getBounds(scene) : undefined;
  const extents = worldBounds ? {
    x: worldBounds.max[0] - worldBounds.min[0],
    y: worldBounds.max[1] - worldBounds.min[1],
    z: worldBounds.max[2] - worldBounds.min[2],
  } : undefined;
  return {
    triangles, textureEdges, hasNormalMap,
    hasTeamMask: textureNames.some(name => /team[-_ ]?(?:colour|color)?[-_ ]?mask|team[-_ ]?mask/.test(name)),
    clips, horizontalRootTranslationClips,
    boneNames: [...jointSet].map(node => node.getName() ?? ''),
    meshCount: meshNodes.length, skinnedMeshCount, skinCount: root.listSkins().length, boneWorldPositions,
    ...(extents ? { bounds: extents } : {}),
  };
}

export interface CheckerFileSystem extends ArtFileSystem {
  readdir: (directory: string, options: { withFileTypes: true }) => Promise<Array<{ name: string; isDirectory: () => boolean; isFile: () => boolean }>>;
  stat: (file: string) => Promise<{ size: number; isDirectory: () => boolean }>;
}

const checkerNodeFs = nodeFs as CheckerFileSystem;

async function allFiles(directory: string, fs: Pick<CheckerFileSystem, 'readdir'>): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) found.push(...await allFiles(full, fs));
    else if (entry.isFile()) found.push(full);
  }
  return found;
}

export async function sumStagedBytes(stagingRoot: string, fs: Pick<CheckerFileSystem, 'readdir' | 'stat'>): Promise<number> {
  const files = await allFiles(stagingRoot, fs);
  const sizes = await Promise.all(files.map(async file => (await fs.stat(file)).size));
  return sizes.reduce((sum, size) => sum + size, 0);
}

export async function checkStagedAsset(assetPath: string, dependencies: { files?: CheckerFileSystem; io?: NodeIO; stagingRoot?: string } = {}): Promise<CheckReport> {
  const fs = dependencies.files ?? checkerNodeFs;
  const resolved = path.resolve(assetPath);
  const info = await fs.stat(resolved);
  const directory = info.isDirectory() ? resolved : path.dirname(resolved);
  const stagingRoot = dependencies.stagingRoot ?? (() => {
    const parts = directory.split(path.sep);
    const stagingIndex = parts.map(part => part.toLowerCase()).lastIndexOf('staging');
    return stagingIndex >= 0 ? parts.slice(0, stagingIndex + 1).join(path.sep) : path.dirname(directory);
  })();
  const metadataPath = path.join(directory, 'asset.json');
  const metadata = JSON.parse(Buffer.from(await fs.readFile(metadataPath)).toString('utf8')) as {
    entity: string; class: AssetClass; tier: QualityTier; requiredClips?: string[]; attackClip?: string;
    lodFiles?: Partial<Record<LodLevel, string>>; maskFiles?: Partial<Record<LodLevel, string>>;
  };
  const lodFiles = metadata.lodFiles ?? Object.fromEntries(LEVELS.map(level => [level, `${level}.glb`])) as Record<LodLevel, string>;
  const io = dependencies.io ?? new NodeIO();
  const lods: AssetFacts['lods'] = {};
  for (const level of LEVELS) {
    const file = lodFiles[level];
    if (!file) continue;
    const facts = await inspectGlb(await fs.readFile(path.resolve(directory, file)), io, true);
    const maskFile = metadata.maskFiles?.[level];
    if (maskFile) {
      try {
        const maskPath = path.resolve(directory, maskFile);
        const mask = await fs.readFile(maskPath);
        if (mask.byteLength >= 24 && Buffer.from(mask).subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
          facts.teamMaskCoverage = whitePixelCoverage(mask);
          facts.hasTeamMask = true;
        }
      }
      catch { /* The normal validation below reports the missing team mask. */ }
    }
    lods[level] = facts;
  }
  const totalBytes = await sumStagedBytes(stagingRoot, fs);
  return checkAssetFacts({
    entity: metadata.entity, class: metadata.class, tier: metadata.tier, totalBytes, lods,
    requiredClips: metadata.requiredClips, attackClip: metadata.attackClip,
  });
}
