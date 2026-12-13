import path from 'node:path';
import { checkStagedAsset, type CheckReport } from './checker.ts';
import { nodeFs, type ArtFileSystem } from './spend.ts';

const LODS = ['lod0', 'lod1', 'lod2'] as const;

interface StagedMetadata {
  entity: string;
  lodFiles: Record<(typeof LODS)[number], string>;
  maskFiles?: Partial<Record<(typeof LODS)[number], string>>;
}

export interface StageDependencies {
  cwd?: string;
  files?: Pick<ArtFileSystem, 'readFile' | 'writeFile' | 'mkdir'>;
  check?: (stagingDirectory: string) => Promise<CheckReport>;
}

function safeEntity(entity: string): void {
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(entity)) throw new Error(`Invalid pipeline entity "${entity}".`);
}

function metadataFile(metadata: StagedMetadata, record: 'lodFiles' | 'maskFiles', lod: (typeof LODS)[number]): string {
  const file = metadata[record]?.[lod];
  if (!file || path.basename(file) !== file || file === '.' || file === '..') {
    throw new Error(`Asset metadata has an invalid ${record}.${lod} filename.`);
  }
  return file;
}

function missingFile(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

export async function stageAsset(entity: string, dependencies: StageDependencies = {}) {
  safeEntity(entity);
  const cwd = dependencies.cwd ?? process.cwd();
  const files = dependencies.files ?? nodeFs;
  const stagingDirectory = path.join(cwd, 'art-src', 'staging', entity);
  const check = dependencies.check ?? (directory => checkStagedAsset(directory));
  const report = await check(stagingDirectory);
  if (!report.ok) throw new Error(`Cannot stage ${entity}; art:check failed: ${report.errors.join(' ')}`);

  const metadataPath = path.join(stagingDirectory, 'asset.json');
  const metadataBytes = await files.readFile(metadataPath);
  const metadata = JSON.parse(Buffer.from(metadataBytes).toString('utf8')) as StagedMetadata;
  if (metadata.entity !== entity) throw new Error(`Asset metadata entity "${metadata.entity}" does not match "${entity}".`);

  const outputDirectory = path.join(cwd, 'public', 'models', 'pipeline', entity);
  const runtimeFiles = [
    ['asset.json', metadataBytes] as const,
    ...LODS.map(lod => metadataFile(metadata, 'lodFiles', lod)),
    ...LODS.flatMap(lod => metadata.maskFiles?.[lod] ? [metadataFile(metadata, 'maskFiles', lod)] : []),
  ];
  const outputFiles = await Promise.all(runtimeFiles.map(async entry => {
    const [file, contents] = typeof entry === 'string'
      ? [entry, await files.readFile(path.join(stagingDirectory, entry))] as const
      : entry;
    return [file, contents] as const;
  }));

  const manifestPath = path.join(cwd, 'public', 'models', 'pipeline', 'manifest.json');
  let existingAssets: Record<string, string> = {};
  try {
    const existing = JSON.parse(Buffer.from(await files.readFile(manifestPath)).toString('utf8')) as { assets?: unknown };
    if (!existing.assets || typeof existing.assets !== 'object' || Array.isArray(existing.assets)) {
      throw new Error('Pipeline manifest must contain an assets object.');
    }
    existingAssets = existing.assets as Record<string, string>;
  } catch (error) {
    if (!missingFile(error)) throw error;
  }
  await files.mkdir(outputDirectory, { recursive: true });
  for (const [file, contents] of outputFiles) await files.writeFile(path.join(outputDirectory, file), contents);
  await files.mkdir(path.dirname(manifestPath), { recursive: true });
  await files.writeFile(manifestPath, `${JSON.stringify({
    version: 1,
    assets: { ...existingAssets, [entity]: `models/pipeline/${entity}/asset.json` },
  }, null, 2)}\n`);
  return { entity, outputDirectory, manifestPath };
}

