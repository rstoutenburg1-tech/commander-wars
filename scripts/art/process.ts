import { spawn as nodeSpawn } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { prune, simplify, weld } from '@gltf-transform/functions';
import { nodeFs, type ArtFileSystem } from './spend.ts';
import { getLodTargets, textureSizeBudget, type AssetClass, type LodLevel, type QualityTier } from './lod.ts';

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
  const edge = textureSizeBudget(options.tier);
  const tempFiles: string[] = [];
  const lodFiles = {} as Record<LodLevel, string>;
  await files.mkdir(tempDir, { recursive: true });
  await files.mkdir(stagingDir, { recursive: true });

  try {
    for (const level of LEVELS) {
      const document = await io.readBinary(Buffer.from(await files.readFile(inputPath)));
      await document.transform(weld(), prune());
      const before = triangleCount(document);
      const target = targets[level];
      if (before > target && before > 0) {
        await document.transform(simplify({ simplifier, ratio: target / before, error: 0.02 }));
      }
      const intermediate = path.join(tempDir, `${options.entity}_${level}.glb`);
      await files.writeFile(intermediate, await io.writeBinary(document));
      tempFiles.push(intermediate);
      const outputName = `${options.entity}_${level}.glb`;
      const output = path.join(stagingDir, outputName);
      const maskOutput = path.join(stagingDir, `${options.entity}_${level}_team_mask.png`);
      await (dependencies.spawn ?? runProcess)(blender, [
        '--background', '--python', path.join(cwd, 'scripts', 'art', 'blender-process.py'), '--',
        intermediate, output, maskOutput, String(edge), options.tier,
      ]);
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
