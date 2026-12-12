import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { resolvePromptById, type ArtPrompt } from './prompts.ts';
import { appendLedgerRecord, assertSpendCap, nodeFs, type ArtFileSystem } from './spend.ts';

export interface ImageGenerationOptions {
  promptId: string;
  spend?: boolean;
  maxUsd?: number;
  model?: string;
  aspectRatio?: string;
  imageSize?: string;
}

export interface GeminiDependencies {
  cwd?: string;
  env?: { GEMINI_API_KEY?: string };
  fetch?: typeof fetch;
  now?: () => Date;
  files?: ArtFileSystem;
  resolvePrompt?: (id: string) => Promise<ArtPrompt>;
}

export type ImageGenerationResult =
  | { status: 'dry-run'; promptId: string; estimatedUsd: number }
  | { status: 'saved'; promptId: string; outputPath: string; interactionId: string; estimatedUsd: number };

const IMAGE_ESTIMATE_USD = 0.05;
const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const DEFAULT_MODEL = 'gemini-nano-banana-3';

export function normalizeImageSize(value: string | undefined): '1K' | '2K' | '4K' {
  const normalized = (value ?? '2K').toUpperCase();
  if (normalized !== '1K' && normalized !== '2K' && normalized !== '4K') throw new Error('--image-size must be 1K, 2K or 4K.');
  return normalized;
}

async function safeJson(response: Response): Promise<unknown> {
  try { return await response.json(); }
  catch { throw new Error('Gemini returned an invalid JSON response.'); }
}

function firstImageInteraction(response: unknown): { image: Uint8Array; id: string } {
  if (!response || typeof response !== 'object') throw new Error('Gemini returned an invalid interaction response.');
  const value = response as { id?: unknown; interaction_id?: unknown; steps?: unknown };
  const id = typeof value.id === 'string' ? value.id : typeof value.interaction_id === 'string' ? value.interaction_id : '';
  const steps = Array.isArray(value.steps) ? value.steps as Array<{ type?: string; content?: unknown }> : [];
  const output = steps.find(step => step.type === 'model_output');
  const content = output && Array.isArray(output.content) ? output.content as Array<{ type?: string; data?: unknown }> : [];
  const imageBlock = content.find(block => block.type === 'image' && typeof block.data === 'string');
  if (!id || !imageBlock || typeof imageBlock.data !== 'string') throw new Error('Gemini response is missing an interaction id or output image.');
  return { id, image: new Uint8Array(Buffer.from(imageBlock.data, 'base64')) };
}

async function readSession(files: ArtFileSystem, file: string): Promise<string | undefined> {
  try {
    const bytes = await files.readFile(file);
    const json = JSON.parse(Buffer.from(bytes).toString('utf8')) as { previous_interaction_id?: unknown };
    return typeof json.previous_interaction_id === 'string' ? json.previous_interaction_id : undefined;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

export async function runImageGeneration(
  options: ImageGenerationOptions,
  dependencies: GeminiDependencies = {},
): Promise<ImageGenerationResult> {
  const estimatedUsd = IMAGE_ESTIMATE_USD;
  assertSpendCap(options.spend ?? false, options.maxUsd, estimatedUsd);
  const imageSize = normalizeImageSize(options.imageSize);
  const resolvePrompt = dependencies.resolvePrompt ?? (id => resolvePromptById(id, { cwd: dependencies.cwd }));
  const prompt = await resolvePrompt(options.promptId);
  if (!options.spend) return { status: 'dry-run', promptId: options.promptId, estimatedUsd };

  const apiKey = (dependencies.env ?? process.env).GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY is not set. Set it in the environment before using --spend.');

  const cwd = dependencies.cwd ?? process.cwd();
  const files = dependencies.files ?? nodeFs;
  const rawDir = path.join(cwd, 'art-src', 'raw');
  const sessionName = prompt.id.startsWith('turnaround-') ? 'turnaround' : 'concept';
  const sessionFile = path.join(rawDir, `gemini-session-${sessionName}.json`);
  const previousInteractionId = await readSession(files, sessionFile);
  const model = options.model ?? DEFAULT_MODEL;
  const styleBlock = prompt.styleBlock?.replace(/\r?\nReply only with ["']Ready["'] to this message\.?\s*$/i, '');
  const input = !previousInteractionId && prompt.styleBlock
    ? `${styleBlock}\n\n${prompt.text}`
    : prompt.text;
  const body: Record<string, unknown> = {
    model,
    input,
    response_format: { type: 'image', mime_type: 'image/png', aspect_ratio: options.aspectRatio ?? '16:9', image_size: imageSize },
  };
  if (previousInteractionId) body.previous_interaction_id = previousInteractionId;
  const ledgerBase = { provider: 'gemini' as const, operation: 'image', entity: prompt.id, estimate: estimatedUsd };
  await appendLedgerRecord({ ...ledgerBase, status: 'submitted' }, { cwd, appendFile: files.appendFile, mkdir: files.mkdir });
  let response: Response;
  try {
    response = await (dependencies.fetch ?? fetch)(GEMINI_ENDPOINT, {
      method: 'POST',
      headers: { 'x-goog-api-key': apiKey, 'Api-Revision': '2026-05-20', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    await appendLedgerRecord({ ...ledgerBase, status: 'failed' }, { cwd, appendFile: files.appendFile, mkdir: files.mkdir });
    throw new Error('Gemini request could not be completed.');
  }
  if (!response.ok) {
    await appendLedgerRecord({ ...ledgerBase, status: 'failed' }, { cwd, appendFile: files.appendFile, mkdir: files.mkdir });
    throw new Error(`Gemini request failed with HTTP ${response.status}.`);
  }
  let generated: { image: Uint8Array; id: string };
  try { generated = firstImageInteraction(await safeJson(response)); }
  catch (error) {
    await appendLedgerRecord({ ...ledgerBase, status: 'bad_body' }, { cwd, appendFile: files.appendFile, mkdir: files.mkdir });
    throw error;
  }
  const timestamp = (dependencies.now ?? (() => new Date()))();
  const base = options.promptId.replace(/[^a-z0-9-]/gi, '-');
  const outputPath = path.join(rawDir, `${base}.png`);
  const metadataPath = path.join(rawDir, `${base}.json`);
  await appendLedgerRecord({ ...ledgerBase, status: 'success' }, { cwd, now: () => timestamp, appendFile: files.appendFile, mkdir: files.mkdir });
  await files.mkdir(rawDir, { recursive: true });
  await files.writeFile(outputPath, generated.image);
  await files.writeFile(metadataPath, JSON.stringify({ prompt_id: prompt.id, source: prompt.source, model, interaction_id: generated.id, previous_interaction_id: previousInteractionId ?? null, created_at: timestamp.toISOString(), estimate: estimatedUsd }, null, 2) + '\n');
  await files.writeFile(sessionFile, JSON.stringify({ previous_interaction_id: generated.id, updated_at: timestamp.toISOString() }, null, 2) + '\n');
  return { status: 'saved', promptId: prompt.id, outputPath, interactionId: generated.id, estimatedUsd };
}
