import { spawn as nodeSpawn } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { compactPrimitive, dedup, getBounds, prune, resample, simplify, weld } from '@gltf-transform/functions';
import clipData from './data/clips.json' with { type: 'json' };
import targetHeights from './data/target-heights.json' with { type: 'json' };
import { nodeFs, type ArtFileSystem } from './spend.ts';
import { getLodTargets, textureSizeForClassLod, type AssetClass, type LodLevel, type QualityTier } from './lod.ts';

export interface ProcessOptions {
  entity: string;
  class: AssetClass;
  tier: QualityTier;
  inputPath?: string;
  stagingDir?: string;
  blender?: string;
  attackClip?: string;
}

export interface ProcessDependencies {
  cwd?: string;
  files?: ArtFileSystem;
  now?: () => Date;
  spawn?: (command: string, args: string[]) => Promise<void>;
  io?: NodeIO;
  simplifier?: unknown;
}

export interface ProcessResult { stagingDir: string; lodFiles: Record<LodLevel, string> }

const LEVELS: LodLevel[] = ['lod0', 'lod1', 'lod2'];
const BIPED_CLASSES = new Set<AssetClass>(['troop', 'hero', 'knight']);
const SIMPLIFICATION_ERROR_BOUNDS = [0.02, 0.05, 0.1, 0.25, 0.5, 1] as const;
const POSITION_WELD_ERROR_BOUNDS = [0.02, 0.1, 0.5, 1, 2, 5] as const;
const ALLOWED_CLIPS = new Set(clipData.allowedClips);
const TRIPO_PRESET_TO_CLIP = clipData.tripoPresetToClip as Record<string, string>;

export function mapTripoClipName(name: string): string {
  if (ALLOWED_CLIPS.has(name)) return name;
  const clip = TRIPO_PRESET_TO_CLIP[`preset:${name}`];
  if (!clip) throw new Error(`Unknown animation name "${name}" in Tripo GLB; expected an allowed game clip or a mapped Tripo preset.`);
  return clip;
}

export function makeTranslationInPlace(
  keyframes: ArrayLike<number>,
  restPose: readonly [number, number, number],
  interpolation = 'LINEAR',
): Float32Array<ArrayBuffer> {
  if (keyframes.length % 3 !== 0) throw new Error('Root translation animation data must contain VEC3 values.');
  if (interpolation === 'CUBICSPLINE' && keyframes.length % 9 !== 0) {
    throw new Error('Cubic-spline translation animation data must contain tangent/value/tangent VEC3 triplets.');
  }
  const output = new Float32Array(keyframes.length);
  for (let index = 0; index < keyframes.length; index += 3) {
    const vector = index / 3;
    const isKeyframe = interpolation !== 'CUBICSPLINE' || vector % 3 === 1;
    output[index] = isKeyframe ? restPose[0] : 0;
    output[index + 1] = keyframes[index + 1];
    output[index + 2] = isKeyframe ? restPose[2] : 0;
  }
  return output;
}

function prepareAnimations(document: Awaited<ReturnType<NodeIO['read']>>): void {
  const hips = document.getRoot().listSkins().flatMap(skin => skin.listJoints())
    .find(node => /(?:^|:)hips$/i.test(node.getName() ?? ''));
  for (const animation of document.getRoot().listAnimations()) {
    const currentName = animation.getName();
    if (!currentName) throw new Error('Unknown animation name "<unnamed>" in Tripo GLB; expected an allowed game clip or a mapped Tripo preset.');
    animation.setName(mapTripoClipName(currentName));
    for (const channel of animation.listChannels()) {
      const target = channel.getTargetNode();
      if (channel.getTargetPath() !== 'translation' || target !== hips || !hips) continue;
      const sampler = channel.getSampler();
      const output = sampler?.getOutput();
      if (!output?.getArray()) throw new Error(`Animation "${animation.getName()}" has no Hips translation keyframes.`);
      output.setArray(makeTranslationInPlace(output.getArray()!, hips.getTranslation(), sampler?.getInterpolation()));
    }
  }
}

function runProcess(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = nodeSpawn(command, args, { stdio: 'inherit', windowsHide: true });
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(new Error(`Blender exited with code ${String(code)}.`)));
  });
}

export async function loadSimplifier(cwd: string): Promise<unknown> {
  let resolutionError: unknown;
  try {
    const resolved = import.meta.resolve('meshoptimizer');
    const module = await import(resolved) as { MeshoptSimplifier?: { ready?: Promise<unknown> } };
    if (!module.MeshoptSimplifier) throw new Error('MeshoptSimplifier export is missing.');
    await module.MeshoptSimplifier.ready;
    return module.MeshoptSimplifier;
  } catch (error) { resolutionError = error; }

  try {
    const packageStore = path.join(cwd, 'node_modules', '.pnpm');
    const entries = await nodeFs.readdir!(packageStore, { withFileTypes: true });
    const matches = entries.filter(entry => entry.isDirectory() && /^meshoptimizer@\d/.test(entry.name));
    matches.sort((left, right) => right.name.localeCompare(left.name, undefined, { numeric: true }));
    const newest = matches[0];
    if (!newest) throw new Error('No meshoptimizer package directory was found.');
    const entry = path.join(packageStore, newest.name, 'node_modules', 'meshoptimizer', 'index.module.js');
    const module = await import(pathToFileURL(entry).href) as { MeshoptSimplifier?: { ready?: Promise<unknown> } };
    if (!module.MeshoptSimplifier) throw new Error('MeshoptSimplifier export is missing.');
    await module.MeshoptSimplifier.ready;
    return module.MeshoptSimplifier;
  } catch {
    throw new Error(`LOD simplification requires meshoptimizer. Normal module resolution failed (${resolutionError instanceof Error ? resolutionError.message : 'unavailable'}) and no usable package was found under node_modules/.pnpm/. Declare meshoptimizer as a devDependency.`);
  }
}

function triangleCount(document: Awaited<ReturnType<NodeIO['read']>>): number {
  let count = 0;
  for (const mesh of document.getRoot().listMeshes()) for (const primitive of mesh.listPrimitives()) {
    const vertices = primitive.getIndices()?.getCount() ?? primitive.getAttribute('POSITION')?.getCount() ?? 0;
    const mode = primitive.getMode();
    if (mode === 4) count += Math.floor(vertices / 3);
    else if (mode === 5 || mode === 6) count += Math.max(0, vertices - 2);
  }
  return count;
}

async function simplifyToBudget(
  inputBytes: Uint8Array,
  io: NodeIO,
  simplifier: unknown,
  target: number,
  level: LodLevel,
): Promise<Awaited<ReturnType<NodeIO['read']>>> {
  const document = await io.readBinary(Buffer.from(inputBytes));
  await document.transform(weld(), prune());
  let currentCount = triangleCount(document);
  if (currentCount <= target) return document;
  for (const error of SIMPLIFICATION_ERROR_BOUNDS) {
    await document.transform(simplify({ simplifier, ratio: target / currentCount, error }));
    currentCount = triangleCount(document);
    if (currentCount <= target) return document;
  }
  const welded = await simplifyWithPositionWeld(inputBytes, io, simplifier, target);
  const weldedCount = triangleCount(welded);
  if (weldedCount <= target) return welded;
  throw new Error(`Could not simplify ${level.toUpperCase()} to the ${target}-triangle target; it remains at ${weldedCount} after ${SIMPLIFICATION_ERROR_BOUNDS.length + POSITION_WELD_ERROR_BOUNDS.length} bounded attempts (maximum error 5, including position-weld fallback).`);
}

function positionWeldKey(position: number[], skin: Array<{ values: ArrayLike<number>; size: number }>, vertex: number): string {
  const parts = [...position];
  for (const attribute of skin) for (let component = 0; component < attribute.size; component++) {
    parts.push(attribute.values[vertex * attribute.size + component]);
  }
  return parts.join(',');
}

async function simplifyWithPositionWeld(
  inputBytes: Uint8Array,
  io: NodeIO,
  simplifier: unknown,
  target: number,
): Promise<Awaited<ReturnType<NodeIO['read']>>> {
  const document = await io.readBinary(Buffer.from(inputBytes));
  await document.transform(weld(), prune());
  const root = document.getRoot();
  const buffer = root.listBuffers()[0] ?? document.createBuffer();
  const trianglesBefore = triangleCount(document);
  const api = simplifier as {
    ready?: Promise<unknown>;
    simplify?: (indices: Uint32Array, positions: Float32Array, stride: number, targetIndexCount: number, error: number) => [Uint32Array, number];
  };
  if (!api.simplify) throw new Error('LOD simplifier does not expose the Meshopt simplify function required by the position-weld fallback.');
  await api.ready;

  for (const mesh of root.listMeshes()) for (const primitive of mesh.listPrimitives()) {
    if (primitive.getMode() !== 4) continue;
    const positionAccessor = primitive.getAttribute('POSITION');
    const sourcePositionArray = positionAccessor?.getArray();
    if (!positionAccessor || !(sourcePositionArray instanceof Float32Array)) continue;
    const count = positionAccessor.getCount();
    const sourceIndices = primitive.getIndices()?.getArray();
    if (!sourceIndices) continue;
    const skinAttributes = primitive.listSemantics()
      .filter(semantic => /^(?:JOINTS|WEIGHTS)_\d+$/.test(semantic))
      .map(semantic => primitive.getAttribute(semantic)!)
      .flatMap(attribute => {
        const values = attribute.getArray();
        return values ? [{ values, size: attribute.getElementSize() }] : [];
      });
    const canonicalByKey = new Map<string, number>();
    const canonicalToOriginal: number[] = [];
    const canonicalPositions = new Float32Array(count * 3);
    const originalToCanonical = new Uint32Array(count);
    for (let vertex = 0; vertex < count; vertex++) {
      const position = [sourcePositionArray[vertex * 3], sourcePositionArray[vertex * 3 + 1], sourcePositionArray[vertex * 3 + 2]];
      const key = positionWeldKey(position, skinAttributes, vertex);
      let canonical = canonicalByKey.get(key);
      if (canonical === undefined) {
        canonical = canonicalToOriginal.length;
        canonicalByKey.set(key, canonical);
        canonicalToOriginal.push(vertex);
        canonicalPositions.set(position, canonical * 3);
      }
      originalToCanonical[vertex] = canonical;
    }
    const originalIndexArray = sourceIndices as Uint16Array | Uint32Array;
    const canonicalIndices = new Uint32Array(originalIndexArray.length);
    for (let index = 0; index < originalIndexArray.length; index++) canonicalIndices[index] = originalToCanonical[originalIndexArray[index]];
    const ratio = target / Math.max(1, trianglesBefore);
    const targetIndexCount = Math.floor((ratio * canonicalIndices.length) / 3) * 3;
    let simplified = canonicalIndices;
    for (const error of POSITION_WELD_ERROR_BOUNDS) {
      const [result] = api.simplify(canonicalIndices, canonicalPositions.subarray(0, canonicalToOriginal.length * 3), 3, targetIndexCount, error);
      simplified = Uint32Array.from(result);
      if (simplified.length / 3 <= target) break;
    }
    const mapped = new Uint32Array(simplified.length);
    for (let index = 0; index < simplified.length; index++) {
      const original = canonicalToOriginal[simplified[index]];
      if (original === undefined) throw new Error('LOD position-weld fallback returned an invalid vertex index.');
      mapped[index] = original;
    }
    const newIndices = document.createAccessor(`${mesh.getName() ?? 'mesh'}_position_weld_indices`)
      .setType('SCALAR').setArray(mapped).setBuffer(buffer);
    primitive.setIndices(newIndices);
    compactPrimitive(primitive);
  }
  return document;
}

function normalizeModel(document: Awaited<ReturnType<NodeIO['read']>>, assetClass: AssetClass): void {
  if (assetClass === 'prop') return;
  const root = document.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  if (!scene) throw new Error('The Tripo GLB has no scene to normalize.');
  const bounds = getBounds(scene);
  const sourceHeight = bounds.max[1] - bounds.min[1];
  if (!Number.isFinite(sourceHeight) || sourceHeight <= 0) throw new Error('The Tripo GLB has no measurable vertical extent.');
  const targetHeight = (targetHeights as Partial<Record<AssetClass, number>>)[assetClass];
  const scale = targetHeight ? targetHeight / sourceHeight : 1;

  let yaw = 0;
  if (BIPED_CLASSES.has(assetClass) && root.listSkins().length) {
    const joints = root.listSkins().flatMap(skin => skin.listJoints());
    const hips = joints.find(node => node.getName() === 'mixamorig:Hips');
    const leftArm = joints.find(node => node.getName() === 'mixamorig:LeftArm');
    if (!hips || !leftArm) throw new Error(`${assetClass} rig needs mixamorig:Hips and mixamorig:LeftArm to set +Z forward.`);
    const hipsPosition = hips.getWorldTranslation();
    const armPosition = leftArm.getWorldTranslation();
    const dx = armPosition[0] - hipsPosition[0];
    const dz = armPosition[2] - hipsPosition[2];
    if (Math.hypot(dx, dz) < 1e-6) throw new Error(`${assetClass} rig has no horizontal offset between Hips and LeftArm.`);
    yaw = Math.atan2(dz, dx);
  }

  if (Math.abs(scale - 1) < 1e-9 && Math.abs(yaw) < 1e-9) return;
  const wrapper = document.createNode(`${assetClass}_normalized`)
    .setScale([scale, scale, scale])
    .setRotation([0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]);
  for (const child of [...scene.listChildren()]) wrapper.addChild(child);
  scene.addChild(wrapper);
}

export async function processAsset(options: ProcessOptions, dependencies: ProcessDependencies = {}): Promise<ProcessResult> {
  const cwd = dependencies.cwd ?? process.cwd();
  const files = dependencies.files ?? nodeFs;
  const now = dependencies.now ?? (() => new Date());
  const inputPath = path.resolve(cwd, options.inputPath ?? path.join('art-src', 'raw', options.entity, `${options.entity}.glb`));
  const stagingDir = path.resolve(cwd, options.stagingDir ?? path.join('art-src', 'staging', options.entity));
  const tempDir = path.join(stagingDir, '.pre-blender');
  const blender = options.blender ?? process.env.BLENDER_EXECUTABLE ?? 'blender';
  const io = dependencies.io ?? new NodeIO();
  const simplifier = dependencies.simplifier ?? await loadSimplifier(cwd);
  const targets = getLodTargets(options.class, options.tier);
  const tempFiles: string[] = [];
  const lodFiles = {} as Record<LodLevel, string>;
  const inputBytes = await files.readFile(inputPath);
  const sourceDocument = await io.readBinary(Buffer.from(inputBytes));
  if (options.class !== 'prop') prepareAnimations(sourceDocument);
  const preparedInputBytes = await io.writeBinary(sourceDocument);
  await files.mkdir(tempDir, { recursive: true });
  await files.mkdir(stagingDir, { recursive: true });

  try {
    for (const level of LEVELS) {
      const target = targets[level];
      const document = await simplifyToBudget(preparedInputBytes, io, simplifier, target, level);
      const intermediate = path.join(tempDir, `${options.entity}_${level}.glb`);
      await files.writeFile(intermediate, await io.writeBinary(document));
      tempFiles.push(intermediate);
      const outputName = `${options.entity}_${level}.glb`;
      const output = path.join(stagingDir, outputName);
      const maskOutput = path.join(stagingDir, `${options.entity}_${level}_team_mask.png`);
      await (dependencies.spawn ?? runProcess)(blender, [
        '--background', '--python', path.join(cwd, 'scripts', 'art', 'blender-process.py'), '--',
        intermediate, output, maskOutput, String(textureSizeForClassLod(options.class, options.tier, level)), options.tier,
      ]);
      const processed = await io.readBinary(Buffer.from(await files.readFile(output)));
      if (level === 'lod0') {
        if (options.class !== 'prop') {
          prepareAnimations(processed);
          if (processed.getRoot().listAnimations().length) {
            await processed.transform(resample({ tolerance: 1e-4 }), dedup(), prune());
          }
        }
      } else if (processed.getRoot().listAnimations().length) {
        for (const animation of processed.getRoot().listAnimations()) {
          for (const channel of animation.listChannels()) channel.dispose();
          for (const sampler of animation.listSamplers()) sampler.dispose();
          animation.dispose();
        }
        await processed.transform(prune());
      }
      for (const material of processed.getRoot().listMaterials()) {
        const metallicFactor = options.class === 'prop'
          ? Math.min(material.getMetallicFactor(), 0.3)
          : 0;
        material.setMetallicFactor(metallicFactor);
      }
      normalizeModel(processed, options.class);
      await files.writeFile(output, await io.writeBinary(processed));
      lodFiles[level] = outputName;
    }
    await files.writeFile(path.join(stagingDir, 'asset.json'), JSON.stringify({
      entity: options.entity, class: options.class, tier: options.tier,
      attackClip: options.attackClip,
      lodFiles, maskFiles: Object.fromEntries(LEVELS.map(level => [level, `${options.entity}_${level}_team_mask.png`])),
      processed_at: now().toISOString(),
    }, null, 2) + '\n');
    return { stagingDir, lodFiles };
  } finally {
    for (const file of tempFiles) await files.rm?.(file, { force: true });
    await files.rm?.(tempDir, { recursive: true, force: true });
  }
}
