import path from 'node:path';
import clipData from './data/clips.json' with { type: 'json' };
import { appendLedgerRecord, assertSpendCap, nodeFs, type ArtFileSystem, type LedgerStatus } from './spend.ts';
import type { TurnaroundView } from './png.ts';

export interface TripoOptions {
  entity: string;
  spend?: boolean;
  maxUsd?: number;
  class?: string;
  tier?: 'low' | 'medium' | 'high';
  attackClip?: string;
  model?: string;
  singleImage?: string;
  rig?: boolean;
  animations?: string[];
  faceLimit?: number;
  smartLowPoly?: boolean;
}

export interface TripoDependencies {
  cwd?: string;
  env?: { TRIPO_API_KEY?: string };
  fetch?: typeof fetch;
  files?: ArtFileSystem;
  now?: () => Date;
  sleep?: (milliseconds: number) => Promise<void>;
  baseUrl?: string;
  pollIntervalMs?: number;
  maxPolls?: number;
  maxRetries?: number;
}

type TripoRuntimeDependencies = Required<Pick<TripoDependencies, 'fetch' | 'sleep' | 'now'>> & TripoDependencies;

export type TripoResult =
  | { status: 'dry-run'; entity: string; estimatedUsd: number }
  | { status: 'saved'; entity: string; outputPath: string; taskIds: string[]; estimatedUsd: number };

const DEFAULT_BASE_URL = 'https://openapi.tripo3d.ai/v3';
const DEFAULT_MODEL = 'v3.1-20260211';
const MODEL_ESTIMATE = 0.30;
const RIG_ESTIMATE = 0.25;
const RETARGET_PER_CLIP_ESTIMATE = 0.10;
const VIEWS: TurnaroundView[] = ['front', 'left', 'back', 'right'];

class TripoOutcomeError extends Error {
  constructor(message: string, readonly status: LedgerStatus, readonly costAmount?: number) {
    super(message);
  }
}

function retryDelay(value: string | null, now: Date): number {
  if (!value) return 2000;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? 2000 : Math.max(0, timestamp - now.getTime());
}

async function request(url: string, init: RequestInit, dependencies: TripoRuntimeDependencies): Promise<Response> {
  const maxRetries = dependencies.maxRetries ?? 5;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let response: Response;
    try { response = await dependencies.fetch(url, init); }
    catch { throw new TripoOutcomeError('Tripo request could not be completed.', 'failed'); }
    if (response.status !== 429) return response;
    if (attempt === maxRetries) throw new TripoOutcomeError('Tripo request exceeded retry limit after HTTP 429.', 'failed');
    await dependencies.sleep(retryDelay(response.headers.get('retry-after'), dependencies.now()));
  }
  throw new TripoOutcomeError('Tripo request failed after retries.', 'failed');
}

async function safeJson(response: Response): Promise<unknown> {
  try { return await response.json(); }
  catch { throw new TripoOutcomeError('Tripo returned an invalid JSON response.', 'bad_body'); }
}

async function jsonRequest(url: string, init: RequestInit, dependencies: TripoRuntimeDependencies): Promise<Record<string, unknown>> {
  const response = await request(url, init, dependencies);
  if (!response.ok) throw new TripoOutcomeError(`Tripo request failed with HTTP ${response.status}.`, 'failed');
  const payload = await safeJson(response) as { code?: unknown; data?: unknown };
  if (payload.code !== 0 || !payload.data || typeof payload.data !== 'object') throw new TripoOutcomeError('Tripo returned an invalid or unsuccessful response.', 'bad_body');
  return payload.data as Record<string, unknown>;
}

function taskId(data: Record<string, unknown>): string {
  if (typeof data.task_id !== 'string' || !data.task_id) throw new TripoOutcomeError('Tripo response is missing a task id.', 'bad_body');
  return data.task_id;
}

function actualCost(data: Record<string, unknown>): number | undefined {
  return typeof data.cost_amount === 'number' && Number.isFinite(data.cost_amount) ? data.cost_amount : undefined;
}

function taskModelUrl(data: Record<string, unknown>): string {
  const output = data.output as { model_url?: unknown } | undefined;
  if (!output || typeof output.model_url !== 'string') throw new TripoOutcomeError('Tripo task completed without a model download URL.', 'bad_body', actualCost(data));
  return output.model_url;
}

function mapAnimationPresets(animations: string[]): Array<{ preset: string; clip: string }> {
  const presetMap = clipData.tripoPresetToClip as Record<string, string>;
  return animations.map(preset => {
    const clip = presetMap[preset];
    if (!clip && /death/i.test(preset)) throw new Error('Tripo has no death preset; use preset:fall as the stand-in Death_A until D1 brings Mixamo clips.');
    if (!clip) throw new Error(`Unknown Tripo animation preset "${preset}".`);
    return { preset, clip };
  });
}

async function pollTask(id: string, base: string, headers: HeadersInit, dependencies: TripoRuntimeDependencies): Promise<Record<string, unknown>> {
  const maxPolls = dependencies.maxPolls ?? 900;
  for (let poll = 0; poll < maxPolls; poll++) {
    const data = await jsonRequest(`${base}/tasks/${encodeURIComponent(id)}`, { method: 'GET', headers }, dependencies);
    const status = data.status;
    if (status === 'success') return data;
    if (status === 'failed' || status === 'cancelled') {
      const message = typeof data.message === 'string' ? `: ${data.message}` : '';
      throw new TripoOutcomeError(`Tripo task ${id} ${status}${message}.`, status, actualCost(data));
    }
    if (status !== 'queued' && status !== 'running') throw new TripoOutcomeError(`Tripo task ${id} returned an unknown status.`, 'bad_body', actualCost(data));
    await dependencies.sleep(dependencies.pollIntervalMs ?? 2000);
  }
  throw new TripoOutcomeError(`Tripo task ${id} did not finish within the polling limit.`, 'timeout');
}

async function uploadView(
  file: string,
  viewName: string,
  base: string,
  authHeaders: HeadersInit,
  files: ArtFileSystem,
  dependencies: TripoRuntimeDependencies,
): Promise<string> {
  const bytes = await files.readFile(file);
  if (bytes.byteLength > 20 * 1024 * 1024) throw new Error(`Tripo view ${viewName} exceeds the 20 MB upload limit.`);
  const form = new FormData();
  form.append('file', new Blob([Buffer.from(bytes)], { type: 'image/png' }), `${viewName}.png`);
  const response = await request(`${base}/files`, { method: 'POST', headers: authHeaders, body: form }, dependencies);
  if (!response.ok) throw new Error(`Tripo upload failed with HTTP ${response.status}.`);
  const payload = await safeJson(response) as { code?: unknown; data?: { file_token?: unknown } };
  if (payload.code !== 0 || typeof payload.data?.file_token !== 'string') throw new TripoOutcomeError('Tripo upload response is missing a file token.', 'bad_body');
  return payload.data.file_token;
}

interface PaidTaskOptions {
  operation: string;
  estimate: number;
  url: string;
  init: RequestInit;
}

async function runPaidTask(
  task: PaidTaskOptions,
  context: { entity: string; cwd: string; files: ArtFileSystem; maxUsd?: number; actualSpent: number },
  base: string,
  headers: HeadersInit,
  dependencies: TripoRuntimeDependencies,
): Promise<{ id: string; modelUrl: string; actualCost?: number }> {
  assertSpendCap(true, context.maxUsd, task.estimate, context.actualSpent);
  const ledgerBase = { provider: 'tripo' as const, operation: task.operation, entity: context.entity, estimate: task.estimate };
  await appendLedgerRecord({ ...ledgerBase, status: 'submitted' }, { cwd: context.cwd, appendFile: context.files.appendFile, mkdir: context.files.mkdir, now: dependencies.now });
  try {
    const taskData = await jsonRequest(task.url, task.init, dependencies);
    const id = taskId(taskData);
    const completed = await pollTask(id, base, headers, dependencies);
    const modelUrl = taskModelUrl(completed);
    const costAmount = actualCost(completed);
    await appendLedgerRecord({ ...ledgerBase, status: 'success', ...(costAmount === undefined ? {} : { cost_amount: costAmount }) }, {
      cwd: context.cwd, appendFile: context.files.appendFile, mkdir: context.files.mkdir, now: dependencies.now,
    });
    return { id, modelUrl, ...(costAmount === undefined ? {} : { actualCost: costAmount }) };
  } catch (error) {
    const outcome = error instanceof TripoOutcomeError ? error : new TripoOutcomeError('Tripo paid task failed.', 'failed');
    await appendLedgerRecord({ ...ledgerBase, status: outcome.status, ...(outcome.costAmount === undefined ? {} : { cost_amount: outcome.costAmount }) }, {
      cwd: context.cwd, appendFile: context.files.appendFile, mkdir: context.files.mkdir, now: dependencies.now,
    });
    throw error;
  }
}

export async function runTripoModel(options: TripoOptions, dependencies: TripoDependencies = {}): Promise<TripoResult> {
  const animations = options.animations ?? [];
  if (animations.length && !options.rig) throw new Error('Retargeting presets requires --rig.');
  if (animations.length > 5) throw new Error('Tripo accepts at most five retarget presets per task.');
  const mappedClips = mapAnimationPresets(animations);
  const modelOperation = options.singleImage ? 'image-to-model' : 'multiview-to-model';
  const estimatedUsd = MODEL_ESTIMATE + (options.rig ? RIG_ESTIMATE : 0) + animations.length * RETARGET_PER_CLIP_ESTIMATE;
  assertSpendCap(options.spend ?? false, options.maxUsd, options.spend ? MODEL_ESTIMATE : estimatedUsd);
  if (!options.spend) return { status: 'dry-run', entity: options.entity, estimatedUsd };

  const apiKey = (dependencies.env ?? process.env).TRIPO_API_KEY;
  if (!apiKey) throw new Error('TRIPO_API_KEY is not set. Set it in the environment before using --spend.');
  const cwd = dependencies.cwd ?? process.cwd();
  const files = dependencies.files ?? nodeFs;
  const now = dependencies.now ?? (() => new Date());
  const runtimeDependencies: TripoRuntimeDependencies = {
    ...dependencies,
    fetch: dependencies.fetch ?? fetch,
    sleep: dependencies.sleep ?? (milliseconds => new Promise<void>(resolve => setTimeout(resolve, milliseconds))),
    now,
  };
  const base = (dependencies.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '');
  const headers = { Authorization: `Bearer ${apiKey}` };
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const model = options.model ?? DEFAULT_MODEL;
  const inputTokens: Array<Record<string, string>> = [];
  let singleInput: string | undefined;
  if (options.singleImage) {
    singleInput = await uploadView(options.singleImage, path.basename(options.singleImage), base, headers, files, runtimeDependencies);
  } else {
    const viewsDir = path.join(cwd, 'art-src', 'raw', options.entity, 'views');
    for (const view of VIEWS) inputTokens.push({ [view]: await uploadView(path.join(viewsDir, `${view}.png`), view, base, headers, files, runtimeDependencies) });
  }

  const generationUrl = `${base}/generation/${singleInput ? 'image-to-model' : 'multiview-to-model'}`;
  const generationBody: Record<string, unknown> = {
    ...(singleInput ? { input: singleInput } : { inputs: inputTokens }),
    model, texture: true, pbr: true, texture_quality: 'detailed',
  };
  if (options.faceLimit !== undefined) generationBody.face_limit = options.faceLimit;
  if (options.smartLowPoly !== undefined) generationBody.smart_low_poly = options.smartLowPoly;
  const context = { entity: options.entity, cwd, files, maxUsd: options.maxUsd, actualSpent: 0 };
  const taskIds: string[] = [];
  const generation = await runPaidTask({
    operation: modelOperation, estimate: MODEL_ESTIMATE, url: generationUrl,
    init: { method: 'POST', headers: jsonHeaders, body: JSON.stringify(generationBody) },
  }, context, base, headers, runtimeDependencies);
  taskIds.push(generation.id);
  context.actualSpent += generation.actualCost ?? 0;
  let finalModelUrl = generation.modelUrl;

  if (options.rig) {
    let rigCheck: Record<string, unknown>;
    try {
      const checkTask = await jsonRequest(`${base}/animations/rig-check`, {
        method: 'POST', headers: jsonHeaders, body: JSON.stringify({ input: generation.id }),
      }, runtimeDependencies);
      rigCheck = await pollTask(taskId(checkTask), base, headers, runtimeDependencies);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'request failed';
      throw new Error(`Tripo rig-check failed: ${message}`);
    }
    const output = rigCheck.output;
    if (!output || typeof output !== 'object' || typeof (output as Record<string, unknown>).riggable !== 'boolean') {
      throw new Error('Tripo rig-check returned an unrecognised result; output.riggable must be a boolean.');
    }
    if ((output as Record<string, unknown>).riggable !== true) throw new Error('Tripo rig-check says the model is not riggable.');

    const rig = await runPaidTask({
      operation: 'rig', estimate: RIG_ESTIMATE, url: `${base}/animations/rig`,
      init: { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ original_model_task_id: generation.id, model: 'v3.0-20260909', rig_type: 'biped', spec: 'mixamo', out_format: 'glb' }) },
    }, context, base, headers, runtimeDependencies);
    taskIds.push(rig.id);
    context.actualSpent += rig.actualCost ?? 0;
    finalModelUrl = rig.modelUrl;

    if (animations.length) {
      const retarget = await runPaidTask({
        operation: 'retarget', estimate: animations.length * RETARGET_PER_CLIP_ESTIMATE, url: `${base}/animations/retarget`,
        init: { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ input: rig.id, animations: mappedClips.map(item => item.preset), animate_in_place: true, out_format: 'glb' }) },
      }, context, base, headers, runtimeDependencies);
      taskIds.push(retarget.id);
      context.actualSpent += retarget.actualCost ?? 0;
      finalModelUrl = retarget.modelUrl;
    }
  }

  const download = await request(finalModelUrl, { method: 'GET' }, runtimeDependencies);
  if (!download.ok) throw new Error(`Tripo model download failed with HTTP ${download.status}.`);
  const outputDir = path.join(cwd, 'art-src', 'raw', options.entity);
  const outputPath = path.join(outputDir, `${options.entity}.glb`);
  const timestamp = now();
  await files.mkdir(outputDir, { recursive: true });
  await files.writeFile(outputPath, new Uint8Array(await download.arrayBuffer()));
  await files.writeFile(path.join(outputDir, 'model.json'), JSON.stringify({
    entity: options.entity, ...(options.class ? { class: options.class } : {}), ...(options.tier ? { tier: options.tier } : {}),
    ...(options.attackClip ? { attackClip: options.attackClip } : {}), model,
    task_ids: taskIds, clips: mappedClips.map(item => item.clip),
    teamMaskExpected: true, created_at: timestamp.toISOString(),
  }, null, 2) + '\n');
  return { status: 'saved', entity: options.entity, outputPath, taskIds, estimatedUsd };
}

export interface TripoRetargetOnlyOptions {
  entity: string;
  spend?: boolean;
  maxUsd?: number;
  animations?: string[];
}

export async function runTripoRetargetOnly(
  options: TripoRetargetOnlyOptions,
  dependencies: TripoDependencies = {},
): Promise<TripoResult> {
  const animations = options.animations ?? [];
  if (!animations.length) throw new Error('--retarget-only requires --animations <preset,...>.');
  if (animations.length > 5) throw new Error('Tripo accepts at most five retarget presets per task.');
  const mappedClips = mapAnimationPresets(animations);
  const estimatedUsd = animations.length * RETARGET_PER_CLIP_ESTIMATE;
  assertSpendCap(options.spend ?? false, options.maxUsd, estimatedUsd);
  if (!options.spend) return { status: 'dry-run', entity: options.entity, estimatedUsd };

  const apiKey = (dependencies.env ?? process.env).TRIPO_API_KEY;
  if (!apiKey) throw new Error('TRIPO_API_KEY is not set. Set it in the environment before using --spend.');
  const cwd = dependencies.cwd ?? process.cwd();
  const files = dependencies.files ?? nodeFs;
  const now = dependencies.now ?? (() => new Date());
  const outputDir = path.join(cwd, 'art-src', 'raw', options.entity);
  const metadataPath = path.join(outputDir, 'model.json');
  let metadata: Record<string, unknown>;
  try { metadata = JSON.parse(Buffer.from(await files.readFile(metadataPath)).toString('utf8')) as Record<string, unknown>; }
  catch { throw new Error(`Could not read saved Tripo metadata for ${options.entity}; rerun art:model with --rig first.`); }
  const taskIds = Array.isArray(metadata.task_ids) ? metadata.task_ids : [];
  const rigTaskId = taskIds[1];
  if (typeof rigTaskId !== 'string' || !rigTaskId) throw new Error(`Saved Tripo metadata for ${options.entity} has no rig task id; rerun art:model with --rig first.`);

  const runtimeDependencies: TripoRuntimeDependencies = {
    ...dependencies,
    fetch: dependencies.fetch ?? fetch,
    sleep: dependencies.sleep ?? (milliseconds => new Promise<void>(resolve => setTimeout(resolve, milliseconds))),
    now,
  };
  const base = (dependencies.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '');
  const headers = { Authorization: `Bearer ${apiKey}` };
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json' };
  const context = { entity: options.entity, cwd, files, maxUsd: options.maxUsd, actualSpent: 0 };
  let retarget: { id: string; modelUrl: string };
  try {
    retarget = await runPaidTask({
      operation: 'retarget', estimate: estimatedUsd, url: `${base}/animations/retarget`,
      init: { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ input: rigTaskId, animations, animate_in_place: true, out_format: 'glb' }) },
    }, context, base, headers, runtimeDependencies);
  } catch (error) {
    if (error instanceof Error && /HTTP (?:404|410)/i.test(error.message)) {
      throw new Error('The saved Tripo rig task is unavailable or expired; Tripo outputs expire after about 7 days. Regenerate and rig the model, then retarget it.');
    }
    throw error;
  }

  const download = await request(retarget.modelUrl, { method: 'GET' }, runtimeDependencies);
  if (!download.ok) throw new Error(`Tripo model download failed with HTTP ${download.status}.`);
  const outputPath = path.join(outputDir, `${options.entity}.glb`);
  await files.writeFile(outputPath, new Uint8Array(await download.arrayBuffer()));
  const priorClips = Array.isArray(metadata.clips) ? metadata.clips.filter((clip): clip is string => typeof clip === 'string') : [];
  const priorTaskIds = taskIds.filter((id): id is string => typeof id === 'string');
  await files.writeFile(metadataPath, JSON.stringify({
    ...metadata,
    task_ids: [...priorTaskIds, retarget.id],
    clips: [...new Set([...priorClips, ...mappedClips.map(item => item.clip)])],
    updated_at: now().toISOString(),
  }, null, 2) + '\n');
  return { status: 'saved', entity: options.entity, outputPath, taskIds: [...priorTaskIds, retarget.id], estimatedUsd };
}
