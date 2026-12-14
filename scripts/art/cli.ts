import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkStagedAsset } from './checker.ts';
import { normalizeImageSize, runImageGeneration } from './gemini.ts';
import { renderBasePlanToFile } from './base-plan.ts';
import { splitTurnaroundSheet } from './png.ts';
import { processAsset } from './process.ts';
import { runTripoModel, runTripoRetargetOnly } from './tripo.ts';
import { ASSET_CLASSES, type AssetClass, type QualityTier } from './lod.ts';
import { stageAsset, type StageDependencies } from './stage.ts';

interface ParsedArgs { positionals: string[]; flags: Map<string, string | true>; repeated: Map<string, string[]> }

function parseArgs(values: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags = new Map<string, string | true>();
  const repeated = new Map<string, string[]>();
  const record = (name: string, value: string) => repeated.set(name, [...(repeated.get(name) ?? []), value]);
  for (let index = 0; index < values.length; index++) {
    const value = values[index];
    if (!value.startsWith('--')) { positionals.push(value); continue; }
    const [name, inlineValue] = value.slice(2).split('=', 2);
    if (inlineValue !== undefined) { flags.set(name, inlineValue); record(name, inlineValue); }
    else if (values[index + 1] && !values[index + 1].startsWith('--')) { const next = values[++index]; flags.set(name, next); record(name, next); }
    else flags.set(name, true);
  }
  return { positionals, flags, repeated };
}

function flagString(args: ParsedArgs, name: string): string | undefined {
  const value = args.flags.get(name);
  return typeof value === 'string' ? value : undefined;
}

function requiredPosition(args: ParsedArgs, name: string): string {
  const value = args.positionals[0];
  if (!value) throw new Error(`Usage requires ${name}.`);
  return value;
}

function requireTier(value: string | undefined): QualityTier {
  if (value === 'low' || value === 'medium' || value === 'high') return value;
  throw new Error('Pass --tier low|medium|high.');
}

function requireClass(value: string | undefined): AssetClass {
  if (value && (ASSET_CLASSES as readonly string[]).includes(value)) return value as AssetClass;
  throw new Error(`Pass --class ${ASSET_CLASSES.join('|')}.`);
}

function optionalClass(args: ParsedArgs): AssetClass | undefined {
  if (!args.flags.has('class')) return undefined;
  return requireClass(flagString(args, 'class'));
}

function optionalTier(args: ParsedArgs): QualityTier | undefined {
  if (!args.flags.has('tier')) return undefined;
  return requireTier(flagString(args, 'tier'));
}

function imageSize(args: ParsedArgs): '1K' | '2K' | '4K' | undefined {
  if (!args.flags.has('image-size')) return undefined;
  const value = flagString(args, 'image-size');
  if (value === undefined) throw new Error('--image-size must be 1K, 2K or 4K.');
  return normalizeImageSize(value);
}

function optionalBoolean(args: ParsedArgs, name: string): boolean | undefined {
  if (!args.flags.has(name)) return undefined;
  const value = args.flags.get(name);
  if (value === true) return true;
  if (value?.toLowerCase() === 'true') return true;
  if (value?.toLowerCase() === 'false') return false;
  throw new Error(`--${name} must be true or false.`);
}

function optionalNumber(args: ParsedArgs, name: string): number | undefined {
  if (!args.flags.has(name)) return undefined;
  const value = flagString(args, name);
  if (value === undefined || !Number.isFinite(Number(value))) throw new Error(`--${name} requires a numeric value.`);
  return Number(value);
}

export async function runArtCommand(command: string, values: string[], dependencies?: StageDependencies): Promise<void> {
  const args = parseArgs(values);
  if (command === 'image') {
    const promptId = requiredPosition(args, '<prompt-id>');
    let references: string[] | undefined;
    if (args.flags.has('reference')) {
      references = (args.repeated.get('reference') ?? []).flatMap(value => value.split(',')).map(value => value.trim()).filter(Boolean);
      if (!references.length) throw new Error('--reference requires at least one image file.');
    }
    if (args.flags.has('name') && flagString(args, 'name') === undefined) throw new Error('--name requires an output name.');
    const result = await runImageGeneration({
      promptId,
      spend: args.flags.has('spend'),
      maxUsd: Number(flagString(args, 'max-usd')),
      model: flagString(args, 'model'),
      aspectRatio: flagString(args, 'aspect-ratio'),
      imageSize: imageSize(args),
      references,
      name: flagString(args, 'name'),
      newChat: args.flags.has('new-chat'),
    });
    console.log(result.status === 'dry-run'
      ? `Dry run: ${result.promptId}, estimated $${result.estimatedUsd.toFixed(2)}. Add --spend --max-usd <n> to call Gemini.`
      : `Saved ${result.outputPath} (interaction ${result.interactionId}).`);
    return;
  }
  if (command === 'plan') {
    const mapName = requiredPosition(args, '<mapName>');
    const territory = optionalNumber(args, 'territory');
    if (territory === undefined) throw new Error('Pass --territory <n>.');
    const size = optionalNumber(args, 'size');
    const result = await renderBasePlanToFile({ mapName, territory, out: flagString(args, 'out'), size });
    console.log(`Wrote ${result.outputPath} and ${result.legendPath}.`);
    return;
  }
  if (command === 'views') {
    const sheet = requiredPosition(args, '<sheet>');
    const result = await splitTurnaroundSheet(sheet);
    console.log(`Split ${sheet} into ${Object.values(result.files).join(', ')}.`);
    return;
  }
  if (command === 'model') {
    const entity = requiredPosition(args, '<entity>');
    const animations = flagString(args, 'animations')?.split(',').map(value => value.trim()).filter(Boolean);
    const assetClass = optionalClass(args);
    const tier = optionalTier(args);
    const spend = args.flags.has('spend');
    const maxUsd = Number(flagString(args, 'max-usd'));
    const result = args.flags.has('retarget-only')
      ? await runTripoRetargetOnly({ entity, spend, maxUsd, animations })
      : await runTripoModel({
        entity, spend, maxUsd,
        class: assetClass, tier,
        attackClip: flagString(args, 'attack-clip'),
        model: flagString(args, 'model'), singleImage: flagString(args, 'single-image'),
        rig: args.flags.has('rig'), animations,
        faceLimit: optionalNumber(args, 'face-limit'),
        smartLowPoly: optionalBoolean(args, 'smart-low-poly'),
      });
    console.log(result.status === 'dry-run'
      ? `Dry run: ${entity}, estimated $${result.estimatedUsd.toFixed(2)}. Add --spend --max-usd <n> to call Tripo.`
      : `Saved ${result.outputPath}.`);
    return;
  }
  if (command === 'process') {
    const entity = requiredPosition(args, '<entity>');
    const metadataPath = path.join(process.cwd(), 'art-src', 'raw', entity, 'model.json');
    let metadata: { class?: string; tier?: string; attackClip?: string } = {};
    try { metadata = JSON.parse(await readFile(metadataPath, 'utf8')) as typeof metadata; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    const assetClass = requireClass(flagString(args, 'class') ?? metadata.class);
    const tier = requireTier(flagString(args, 'tier') ?? metadata.tier);
    const result = await processAsset({ entity, class: assetClass, tier, inputPath: flagString(args, 'input'), blender: flagString(args, 'blender'), attackClip: flagString(args, 'attack-clip') ?? metadata.attackClip });
    console.log(`Processed ${entity} into ${result.stagingDir}.`);
    return;
  }
  if (command === 'check') {
    const assetPath = requiredPosition(args, '<path>');
    const report = await checkStagedAsset(assetPath);
    for (const warning of report.warnings) console.warn(`WARN ${warning}`);
    for (const error of report.errors) console.error(`ERROR ${error}`);
    if (!report.ok) process.exitCode = 1;
    else console.log(`Asset checks passed with ${report.warnings.length} warning(s).`);
    return;
  }
  if (command === 'stage') {
    const entity = requiredPosition(args, '<entity>');
    const result = await stageAsset(entity, dependencies);
    console.log(`Staged ${entity} to ${result.outputDirectory}.`);
    return;
  }
  throw new Error('Command must be image, plan, views, model, process, check or stage.');
}

const invokedFile = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedFile === path.resolve(fileURLToPath(import.meta.url))) {
  runArtCommand(process.argv[2] ?? '', process.argv.slice(3)).catch(error => {
    console.error(error instanceof Error ? error.message : 'Art pipeline command failed.');
    process.exitCode = 1;
  });
}
