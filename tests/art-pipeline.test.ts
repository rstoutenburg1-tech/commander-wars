import assert from 'node:assert/strict';
import path from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';
import test from 'node:test';
import { Document, NodeIO } from '@gltf-transform/core';
import { runImageGeneration } from '../scripts/art/gemini.ts';
import { renderBasePlan, renderBasePlanToFile } from '../scripts/art/base-plan.ts';
import { appendLedgerRecord, type ArtFileSystem } from '../scripts/art/spend.ts';
import { splitFourColumnPng, splitTurnaroundSheet, whitePixelCoverage } from '../scripts/art/png.ts';
import { runTripoModel, runTripoRetargetOnly } from '../scripts/art/tripo.ts';
import { ASSET_CLASSES, getLodTargets, textureSizeForClassLod, textureSizeForLod } from '../scripts/art/lod.ts';
import { checkAssetFacts, checkStagedAsset, inspectGlb, type AssetFacts, type LodFacts } from '../scripts/art/checker.ts';
import clipData from '../scripts/art/data/clips.json' with { type: 'json' };
import heightBounds from '../scripts/art/data/height-bounds.json' with { type: 'json' };
import skeletonData from '../scripts/art/data/skeleton-mixamo.json' with { type: 'json' };
import targetHeights from '../scripts/art/data/target-heights.json' with { type: 'json' };
import { loadSimplifier, makeTranslationInPlace, mapTripoClipName, processAsset } from '../scripts/art/process.ts';
import { runArtCommand } from '../scripts/art/cli.ts';
import { type StageDependencies } from '../scripts/art/stage.ts';
import { resolvePromptById } from '../scripts/art/prompts.ts';

function assertNumbersClose(actual: number[], expected: number[], tolerance = 1e-6): void {
  assert.equal(actual.length, expected.length);
  for (let index = 0; index < expected.length; index++) {
    assert.ok(Math.abs(actual[index] - expected[index]) <= tolerance, `value ${index}: expected ${expected[index]}, got ${actual[index]}`);
  }
}

test('prompt ids resolve named turnaround and concept prompts from the prompt documents', async () => {
  const footman = await resolvePromptById('turnaround-footman');
  assert.match(footman.text, /late-medieval infantry footman/);
  assert.equal(footman.source, 'turnaround-prompts.md');

  const battlefield = await resolvePromptById('concept-battlefield-from-the-rts-camera');
  assert.match(battlefield.text, /real-time strategy game/);
  assert.equal(battlefield.source, 'concept-prompts.md');
});

test('pipeline data exposes the Mixamo skeleton, clip allowlist, required classes and Tripo clip mappings', () => {
  assert.equal(skeletonData.bones.length, 65);
  assert.ok(skeletonData.bones.includes('mixamorig:LeftHandThumb4'));
  assert.ok(skeletonData.bones.includes('mixamorig:RightHandThumb4'));
  assert.equal(skeletonData.bones.includes('mixamorig:LeftEye'), false);
  assert.equal(skeletonData.bones.includes('mixamorig:RightEye'), false);
  assert.ok(clipData.allowedClips.includes('Death'));
  assert.deepEqual(clipData.requiredByClass.troop, ['Idle', 'Running_A', 'Hit_A', 'Death_A']);
  assert.deepEqual(clipData.tripoPresetToClip, {
    'preset:idle': 'Idle',
    'preset:walk': 'Walk',
    'preset:run': 'Running_A',
    'preset:slash': '1H_Melee_Attack_Chop',
    'preset:shoot': '1H_Ranged_Shoot',
    'preset:hurt': 'Hit_A',
    'preset:turn': 'Turn_Pivot',
    'preset:fall': 'Death_A',
  });
  assert.equal('preset:death' in clipData.tripoPresetToClip, false);
  assert.deepEqual(Object.keys(clipData.requiredByClass).sort(), ['golem', 'hero', 'keep', 'knight', 'ruin', 'structure', 'troop']);
  assert.deepEqual(Object.keys(clipData.optionalByClass).sort(), ['golem', 'hero', 'keep', 'knight', 'ruin', 'structure', 'troop']);
  assert.equal(clipData.requiredByClass.knight.includes('Walk'), false);
  assert.equal(clipData.requiredByClass.golem.includes('Stomp_Walk'), false);
  for (const assetClass of Object.keys(clipData.requiredByClass) as Array<keyof typeof clipData.requiredByClass>) {
    for (const clip of clipData.requiredByClass[assetClass]) assert.equal(clipData.optionalClips.includes(clip), false, `${assetClass}/${clip} must not make a §10 clip required`);
  }
});

test('processing maps Tripo animation names to game clips and rejects unknown names', () => {
  assert.equal(mapTripoClipName('idle'), 'Idle');
  assert.equal(mapTripoClipName('run'), 'Running_A');
  assert.equal(mapTripoClipName('slash'), '1H_Melee_Attack_Chop');
  assert.equal(mapTripoClipName('hurt'), 'Hit_A');
  assert.equal(mapTripoClipName('fall'), 'Death_A');
  assert.equal(mapTripoClipName('Idle'), 'Idle');
  assert.throws(() => mapTripoClipName('mystery'), /unknown.*animation.*name.*mystery/i);
});

test('in-place translation keeps vertical keyframe motion and fixes horizontal bind-pose coordinates', () => {
  const result = makeTranslationInPlace(new Float32Array([
    0.5, 0.4, -0.3,
    0.5, 0.7, -0.3,
    0.5, 0.9, -0.3,
  ]), [0.03, 0.5, -0.02]);
  assertNumbersClose([...result], [0.03, 0.4, -0.02, 0.03, 0.7, -0.02, 0.03, 0.9, -0.02]);

  const cubic = makeTranslationInPlace(new Float32Array([1, 2, 3, 0.5, 0.6, -0.5, 4, 5, 6]), [0.03, 0.5, -0.02], 'CUBICSPLINE');
  assertNumbersClose([...cubic], [0, 2, 0, 0.03, 0.6, -0.02, 0, 5, 0]);
});

test('image generation is a dry run by default and makes no network call', async () => {
  let networkCalls = 0;
  const result = await runImageGeneration({ promptId: 'turnaround-footman' }, {
    fetch: async () => { networkCalls++; throw new Error('unexpected network call'); },
  });
  assert.equal(result.status, 'dry-run');
  assert.equal(result.estimatedUsd, 0.05);
  assert.equal(networkCalls, 0);
});

test('image generation refuses an estimate above the per-run cap before calling the provider', async () => {
  let networkCalls = 0;
  await assert.rejects(
    runImageGeneration({ promptId: 'turnaround-footman', spend: true, maxUsd: 0.04 }, {
      env: { GEMINI_API_KEY: 'secret-test-value' },
      fetch: async () => { networkCalls++; throw new Error('unexpected network call'); },
    }),
    /estimate.*exceeds.*cap/i,
  );
  assert.equal(networkCalls, 0);
});

test('paid calls append submitted ledger rows with the defined fields and no provider secrets', async () => {
  const written: string[] = [];
  await appendLedgerRecord({
    provider: 'gemini', operation: 'image', entity: 'turnaround-footman', estimate: 0.05, status: 'submitted',
  }, {
    appendFile: async (_path, data) => { written.push(String(data)); },
    mkdir: async () => undefined,
    now: () => new Date('2026-12-12T12:00:00.000Z'),
  });
  assert.deepEqual(JSON.parse(written[0]), {
    time: '2026-12-12T12:00:00.000Z',
    provider: 'gemini', operation: 'image', entity: 'turnaround-footman', estimate: 0.05, status: 'submitted',
  });
  assert.equal(written[0].endsWith('\n'), true);
});

function memoryFiles(): ArtFileSystem & { data: Map<string, Uint8Array | string>; ledger: string[] } {
  const data = new Map<string, Uint8Array | string>();
  const ledger: string[] = [];
  return {
    data, ledger,
    readFile: async file => {
      const value = data.get(file);
      if (value === undefined) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
      return typeof value === 'string' ? Buffer.from(value) : value;
    },
    writeFile: async (file, value) => { data.set(file, value); },
    appendFile: async (_file, value) => { ledger.push(value); },
    mkdir: async () => undefined,
    rm: async file => { data.delete(file); },
  };
}

test('stage command checks the staged asset, copies its runtime files and updates the pipeline manifest', async () => {
  const files = memoryFiles();
  const cwd = path.resolve('virtual-stage');
  const entityDir = path.join(cwd, 'art-src', 'staging', 'footman');
  const metadata = {
    entity: 'footman', class: 'troop', tier: 'medium', attackClip: '1H_Melee_Attack_Chop',
    lodFiles: { lod0: 'footman_lod0.glb', lod1: 'footman_lod1.glb', lod2: 'footman_lod2.glb' },
    maskFiles: { lod0: 'footman_lod0_team_mask.png', lod1: 'footman_lod1_team_mask.png', lod2: 'footman_lod2_team_mask.png' },
  };
  files.data.set(path.join(entityDir, 'asset.json'), JSON.stringify(metadata));
  for (const [index, file] of [...Object.values(metadata.lodFiles), ...Object.values(metadata.maskFiles)].entries()) {
    files.data.set(path.join(entityDir, file), Buffer.from(`runtime-${index}`));
  }
  const manifestPath = path.join(cwd, 'public', 'models', 'pipeline', 'manifest.json');
  files.data.set(manifestPath, JSON.stringify({ version: 1, assets: { archer: 'models/pipeline/archer/asset.json' } }));
  const checks: string[] = [];
  const dependencies: StageDependencies = {
    cwd, files,
    check: async directory => { checks.push(directory); return { ok: true, errors: [], warnings: [] }; },
  };

  await runArtCommand('stage', ['footman'], dependencies);

  assert.deepEqual(checks, [entityDir]);
  const outputDir = path.join(cwd, 'public', 'models', 'pipeline', 'footman');
  assert.equal(String(files.data.get(path.join(outputDir, 'asset.json'))), JSON.stringify(metadata));
  const copiedFiles = [...Object.values(metadata.lodFiles), ...Object.values(metadata.maskFiles)];
  for (let index = 0; index < copiedFiles.length; index++) {
    const copied = files.data.get(path.join(outputDir, copiedFiles[index]));
    assert.ok(copied);
    assert.equal(Buffer.from(copied).toString(), `runtime-${index}`);
  }
  assert.deepEqual(JSON.parse(String(files.data.get(manifestPath))), {
    version: 1,
    assets: { archer: 'models/pipeline/archer/asset.json', footman: 'models/pipeline/footman/asset.json' },
  });
});
test('stage command refuses an asset rejected by the checker before writing runtime files', async () => {
  const files = memoryFiles();
  const cwd = path.resolve('virtual-rejected-stage');
  const manifestPath = path.join(cwd, 'public', 'models', 'pipeline', 'manifest.json');
  const dependencies: StageDependencies = {
    cwd, files,
    check: async () => ({ ok: false, errors: ['missing LOD2'], warnings: [] }),
  };
  await assert.rejects(runArtCommand('stage', ['footman'], dependencies), /missing LOD2/);
  assert.equal(files.data.has(manifestPath), false);
  assert.equal([...files.data.keys()].some(file => file.includes(`${path.sep}public${path.sep}models${path.sep}pipeline${path.sep}footman${path.sep}`)), false);
});

test('missing Gemini key fails with a clear message that does not disclose key text', async () => {
  const hiddenValue = 'must-never-appear-in-errors';
  await assert.rejects(
    runImageGeneration({ promptId: 'turnaround-footman', spend: true, maxUsd: 1 }, {
      env: {}, fetch: async () => { throw new Error(hiddenValue); },
    }),
    error => {
      assert.match(String(error), /GEMINI_API_KEY is not set/);
      assert.equal(String(error).includes(hiddenValue), false);
      return true;
    },
  );
});

test('Gemini requests use the key header, parse the generated image and chain interaction ids', async () => {
  const files = memoryFiles();
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  let call = 0;
  const fetchMock: typeof fetch = async (input, init) => {
    requests.push({ url: String(input), init });
    call++;
    const id = `interaction-${call}`;
    return new Response(JSON.stringify({
      id,
      steps: [{ type: 'model_output', content: [{ type: 'text', text: 'done' }, { type: 'image', mime_type: 'image/png', data: Buffer.from(`png-${call}`).toString('base64') }] }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const common = {
    spend: true, maxUsd: 0.2,
  } as const;
  await runImageGeneration({ ...common, promptId: 'turnaround-footman' }, {
    cwd: 'virtual', env: { GEMINI_API_KEY: 'secret-test-key' }, fetch: fetchMock, files,
    resolvePrompt: id => resolvePromptById(id),
  });
  await runImageGeneration({ ...common, promptId: 'turnaround-archer-crossbowman' }, {
    cwd: 'virtual', env: { GEMINI_API_KEY: 'secret-test-key' }, fetch: fetchMock, files,
    resolvePrompt: id => resolvePromptById(id),
  });

  const firstBody = JSON.parse(String(requests[0].init?.body));
  const secondBody = JSON.parse(String(requests[1].init?.body));
  assert.equal(requests[0].url, 'https://generativelanguage.googleapis.com/v1beta/interactions');
  assert.equal(new Headers(requests[0].init?.headers).get('x-goog-api-key'), 'secret-test-key');
  assert.equal(requests[0].url.includes('secret-test-key'), false);
  assert.equal(firstBody.model, 'gemini-nano-banana-3');
  assert.equal(firstBody.response_format.image_size, '2K');
  assert.match(firstBody.input, /For this whole chat/);
  assert.equal(secondBody.previous_interaction_id, 'interaction-1');
  assert.doesNotMatch(secondBody.input, /For this whole chat/);
  assert.equal(Buffer.from(files.data.get(path.join('virtual', 'art-src', 'raw', 'turnaround-footman.png')) as Uint8Array).toString(), 'png-1');
  assert.equal(JSON.parse(String(files.data.get(path.join('virtual', 'art-src', 'raw', 'turnaround-footman.json')))).interaction_id, 'interaction-1');
  assert.equal(String(files.data.get(path.join('virtual', 'art-src', 'raw', 'turnaround-footman.json'))).includes('secret-test-key'), false);
  assert.equal(JSON.parse(String(files.data.get(path.join('virtual', 'art-src', 'raw', 'gemini-session-turnaround.json')))).previous_interaction_id, 'interaction-2');
  assert.deepEqual(files.ledger.map(line => JSON.parse(line).status), ['submitted', 'success', 'submitted', 'success']);
});

test('Gemini 200 responses without an image leave submitted and bad-body ledger rows', async () => {
  const files = memoryFiles();
  await assert.rejects(runImageGeneration({ promptId: 'turnaround-footman', spend: true, maxUsd: 1 }, {
    cwd: 'virtual', env: { GEMINI_API_KEY: 'secret-test-key' }, files,
    fetch: async () => new Response(JSON.stringify({ id: 'accepted', steps: [] }), { status: 200 }),
    resolvePrompt: id => resolvePromptById(id),
  }), /missing an interaction id or output image/i);
  assert.deepEqual(files.ledger.map(line => {
    const row = JSON.parse(line);
    return [row.status, row.cost_amount];
  }), [['submitted', undefined], ['bad_body', undefined]]);
});

test('Gemini JSON parse failures use a fixed error and never echo response text', async () => {
  const files = memoryFiles();
  const privateBody = 'provider body that must not escape';
  await assert.rejects(runImageGeneration({ promptId: 'turnaround-footman', spend: true, maxUsd: 1 }, {
    cwd: 'virtual', env: { GEMINI_API_KEY: 'secret-test-key' }, files,
    resolvePrompt: id => resolvePromptById(id),
    fetch: async () => new Response(privateBody, { status: 200 }),
  }), error => {
    assert.equal(String(error), 'Error: Gemini returned an invalid JSON response.');
    assert.equal(String(error).includes(privateBody), false);
    return true;
  });
  assert.deepEqual(files.ledger.map(line => JSON.parse(line).status), ['submitted', 'bad_body']);
});

test('Gemini normalizes image size to uppercase and rejects unsupported sizes', async () => {
  const files = memoryFiles();
  let body: Record<string, unknown> | undefined;
  await runImageGeneration({ promptId: 'turnaround-footman', spend: true, maxUsd: 1, imageSize: '1k' as '1K' }, {
    cwd: 'virtual', env: { GEMINI_API_KEY: 'secret-test-key' }, files,
    resolvePrompt: id => resolvePromptById(id),
    fetch: async (_input, init) => {
      body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ id: 'ok', steps: [{ type: 'model_output', content: [{ type: 'image', data: 'eA==' }] }] }), { status: 200 });
    },
  });
  assert.equal((body?.response_format as { image_size: string }).image_size, '1K');
  await assert.rejects(runImageGeneration({ promptId: 'turnaround-footman', imageSize: '8K' as '2K' }, {
    resolvePrompt: id => resolvePromptById(id),
  }), /image-size.*1K.*2K.*4K/i);
});

function pngChunk(type: string, data: Uint8Array): Buffer {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const crcInput = Buffer.concat([name, Buffer.from(data)]);
  let crc = 0xffffffff;
  for (const byte of crcInput) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  const checksum = Buffer.alloc(4); checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([length, name, Buffer.from(data), checksum]);
}

function makeFourColumnPng(runs: Array<[number, number]> = [[10, 110], [130, 189], [214, 313], [338, 397]]): Buffer {
  const width = 400, height = 80;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = 6;
  const raw = Buffer.alloc((1 + width * 4) * height);
  const background = [240, 240, 240, 255];
  const colours = [[220, 20, 20, 255], [20, 180, 20, 255], [20, 20, 220, 255], [220, 190, 20, 255]];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const run = runs.findIndex(([start, end]) => x >= start && x <= end && !(runIndexIsGap(y, x, start, end)));
    Buffer.from(run < 0 ? background : colours[run]).copy(raw, y * (width * 4 + 1) + 1 + x * 4);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header), pngChunk('IDAT', deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function makeMaskPng(whitePixels: number, width = 10, height = 10): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  const raw = Buffer.alloc((1 + width * 4) * height);
  for (let index = 0; index < width * height; index++) {
    const value = index < whitePixels ? 255 : 0;
    raw.set([value, value, value, 255], Math.floor(index / width) * (width * 4 + 1) + 1 + (index % width) * 4);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header), pngChunk('IDAT', deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

test('team mask coverage counts white pixels instead of accepting a nonempty PNG', () => {
  assert.equal(whitePixelCoverage(makeMaskPng(12)), 0.12);
  assert.equal(whitePixelCoverage(makeMaskPng(0)), 0);
});

function runIndexIsGap(y: number, x: number, start: number, end: number): boolean {
  return start === 10 && y > 10 && y < 70 && x >= 55 && x < 63;
}

function decodedPixelAt(png: Uint8Array, x: number, y: number): number[] {
  const bytes = Buffer.from(png);
  const chunks: Buffer[] = [];
  let offset = 8, width = 0, height = 0, bitDepth = 0, colourType = 0;
  while (offset < bytes.length) {
    const size = bytes.readUInt32BE(offset), kind = bytes.toString('ascii', offset + 4, offset + 8);
    const data = bytes.subarray(offset + 8, offset + 8 + size);
    if (kind === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); bitDepth = data[8]; colourType = data[9]; }
    if (kind === 'IDAT') chunks.push(data);
    offset += size + 12;
  }
  assert.equal(bitDepth, 8); assert.equal(colourType, 6);
  const raw = inflateSync(Buffer.concat(chunks));
  return [...raw.subarray(y * (width * 4 + 1) + 1 + x * 4, y * (width * 4 + 1) + 1 + x * 4 + 4)];
}

test('turnaround sheets find figure runs across quarter boundaries and centre them on equal canvases', () => {
  const views = splitFourColumnPng(makeFourColumnPng());
  assert.deepEqual(Object.keys(views), ['front', 'left', 'back', 'right']);
  assert.deepEqual(Object.values(views).map(png => [Buffer.from(png).readUInt32BE(16), Buffer.from(png).readUInt32BE(20)]), [[181, 80], [181, 80], [181, 80], [181, 80]]);
  assert.deepEqual(Object.values(views).map(png => decodedPixelAt(png, Math.floor(Buffer.from(png).readUInt32BE(16) / 2), 5)), [
    [220, 20, 20, 255], [20, 180, 20, 255], [20, 20, 220, 255], [220, 190, 20, 255],
  ]);
  assert.deepEqual(decodedPixelAt(views.front, 0, 40), [240, 240, 240, 255]);
  assert.throws(() => splitFourColumnPng(makeFourColumnPng([[10, 110], [130, 189], [214, 313]])), /exactly 4 figure runs.*found 3/i);
});

test('art:views writes the four images below art-src/raw using the sheet name as the entity', async () => {
  const files = memoryFiles();
  const sourcePath = path.resolve('virtual', 'turnaround-footman.png');
  files.data.set(sourcePath, makeFourColumnPng());
  const result = await splitTurnaroundSheet('turnaround-footman.png', { cwd: 'virtual', files });
  assert.equal(result.entity, 'footman');
  assert.deepEqual(Object.keys(result.files), ['front', 'left', 'back', 'right']);
  assert.deepEqual(Object.keys(result.files).map(view => path.basename(result.files[view as keyof typeof result.files])), ['front.png', 'left.png', 'back.png', 'right.png']);
  assert.equal(files.data.size, 5);
});

test('Tripo uploads four views, creates and polls a model, honours Retry-After, and downloads the GLB', async () => {
  const files = memoryFiles();
  const requestLog: Array<{ url: string; method: string; headers: Headers; body?: BodyInit | null }> = [];
  const sleeps: number[] = [];
  let uploadNumber = 0;
  let pollNumber = 0;
  const fetchMock: typeof fetch = async (input, init = {}) => {
    const url = String(input);
    const method = init.method ?? 'GET';
    const headers = new Headers(init.headers);
    requestLog.push({ url, method, headers, body: init.body });
    if (url.endsWith('/v3/files')) {
      uploadNumber++;
      if (uploadNumber === 1) return new Response('{}', { status: 429, headers: { 'Retry-After': '1' } });
      return new Response(JSON.stringify({ code: 0, data: { file_token: `view-${uploadNumber}` } }), { status: 200 });
    }
    if (url.endsWith('/v3/generation/multiview-to-model')) {
      return new Response(JSON.stringify({ code: 0, data: { task_id: 'model-task' } }), { status: 200 });
    }
    if (url.endsWith('/v3/tasks/model-task')) {
      pollNumber++;
      if (pollNumber === 1) return new Response(JSON.stringify({ code: 0, data: { status: 'queued' } }), { status: 200 });
      if (pollNumber === 2) return new Response('{}', { status: 429, headers: { 'Retry-After': '1' } });
      if (pollNumber === 3) return new Response(JSON.stringify({ code: 0, data: { status: 'success', output: { model_url: 'https://cdn.example/model.glb' }, cost_amount: 0.23 } }), { status: 200 });
    }
    if (url === 'https://cdn.example/model.glb') return new Response(Buffer.from('glb-bytes'), { status: 200 });
    throw new Error(`unexpected request: ${method} ${url}`);
  };
  const root = path.join('virtual', 'art-src', 'raw', 'footman', 'views');
  for (const view of ['front', 'left', 'back', 'right']) files.data.set(path.join(root, `${view}.png`), Buffer.from(`${view}-png`));

  const result = await runTripoModel({ entity: 'footman', spend: true, maxUsd: 1 }, {
    cwd: 'virtual', env: { TRIPO_API_KEY: 'secret-tripo-key' }, files, fetch: fetchMock,
    sleep: async milliseconds => { sleeps.push(milliseconds); }, now: () => new Date('2026-12-12T13:00:00.000Z'),
  });

  assert.equal(result.status, 'saved');
  assert.equal(uploadNumber, 5, 'one upload was retried after the 429 response');
  assert.equal(pollNumber, 3);
  assert.deepEqual(sleeps, [1000, 2000, 1000]);
  const modelRequest = requestLog.find(request => request.url.endsWith('/v3/generation/multiview-to-model'))!;
  const modelBody = JSON.parse(String(modelRequest.body));
  assert.deepEqual(modelBody.inputs, [{ front: 'view-2' }, { left: 'view-3' }, { back: 'view-4' }, { right: 'view-5' }]);
  assert.equal(modelBody.model, 'v3.1-20260211');
  assert.equal(requestLog.every(request => !request.url.includes('secret-tripo-key')), true);
  assert.equal(requestLog[0].headers.get('authorization'), 'Bearer secret-tripo-key');
  assert.equal(Buffer.from(files.data.get(path.join('virtual', 'art-src', 'raw', 'footman', 'footman.glb')) as Uint8Array).toString(), 'glb-bytes');
  const ledger = files.ledger.map(line => JSON.parse(line));
  assert.deepEqual(ledger.map(row => [row.provider, row.operation, row.entity, row.estimate, row.cost_amount]), [
    ['tripo', 'multiview-to-model', 'footman', 0.30, undefined],
    ['tripo', 'multiview-to-model', 'footman', 0.30, 0.23],
  ]);
  assert.deepEqual(ledger.map(row => row.status), ['submitted', 'success']);
  assert.equal((JSON.parse(String(modelRequest.body)) as Record<string, unknown>).face_limit, undefined);
  assert.equal((JSON.parse(String(modelRequest.body)) as Record<string, unknown>).smart_low_poly, undefined);
});

test('Tripo dry run makes no request and failed task status leaves submitted and failed ledger rows', async () => {
  let networkCalls = 0;
  const preview = await runTripoModel({ entity: 'footman' }, { fetch: async () => { networkCalls++; throw new Error('unexpected'); } });
  assert.equal(preview.status, 'dry-run');
  assert.equal(preview.estimatedUsd, 0.30);
  assert.equal(networkCalls, 0);
  await assert.rejects(runTripoModel({ entity: 'footman', spend: true, maxUsd: 0.29 }, {
    fetch: async () => { networkCalls++; throw new Error('unexpected'); },
  }), /estimate.*\$0\.30.*\$0\.29/i);
  assert.equal(networkCalls, 0);
  const files = memoryFiles();
  const viewsDir = path.join('virtual', 'art-src', 'raw', 'footman', 'views');
  for (const view of ['front', 'left', 'back', 'right']) files.data.set(path.join(viewsDir, `${view}.png`), Buffer.from('view'));
  await assert.rejects(
    runTripoModel({ entity: 'footman', spend: true, maxUsd: 1 }, {
      cwd: 'virtual', env: { TRIPO_API_KEY: 'hidden' }, files,
      fetch: async input => String(input).endsWith('/v3/files')
        ? new Response(JSON.stringify({ code: 0, data: { file_token: 'token' } }), { status: 200 })
        : String(input).endsWith('/multiview-to-model')
          ? new Response(JSON.stringify({ code: 0, data: { task_id: 'failed-task' } }), { status: 200 })
          : new Response(JSON.stringify({ code: 0, data: { status: 'failed', message: 'provider failure details', cost_amount: 0.08 } }), { status: 200 }),
      sleep: async () => undefined,
    }),
    /Tripo task failed-task failed/,
  );
  assert.deepEqual(files.ledger.map(line => {
    const row = JSON.parse(line);
    return [row.status, row.cost_amount];
  }), [['submitted', undefined], ['failed', 0.08]]);
});

test('Tripo paid task JSON parse failures log bad-body and do not echo response text', async () => {
  const files = memoryFiles();
  const viewsDir = path.join('virtual', 'art-src', 'raw', 'footman', 'views');
  for (const view of ['front', 'left', 'back', 'right']) files.data.set(path.join(viewsDir, `${view}.png`), Buffer.from('view'));
  const privateBody = 'response contains a private key-like string';
  await assert.rejects(runTripoModel({ entity: 'footman', spend: true, maxUsd: 1 }, {
    cwd: 'virtual', env: { TRIPO_API_KEY: 'secret-test-key' }, files,
    fetch: async input => String(input).endsWith('/files')
      ? new Response(JSON.stringify({ code: 0, data: { file_token: 'token' } }), { status: 200 })
      : new Response(privateBody, { status: 200 }),
    sleep: async () => undefined,
  }), error => {
    assert.equal(String(error), 'Error: Tripo returned an invalid JSON response.');
    assert.equal(String(error).includes(privateBody), false);
    return true;
  });
  assert.deepEqual(files.ledger.map(line => JSON.parse(line).status), ['submitted', 'bad_body']);
});

test('Tripo polls the free rig-check task and stops before paid rigging when output.riggable is false', async () => {
  const files = memoryFiles();
  const urls: string[] = [];
  const bodies = new Map<string, string>();
  let upload = 0;
  const viewsDir = path.join('virtual', 'art-src', 'raw', 'footman', 'views');
  for (const view of ['front', 'left', 'back', 'right']) files.data.set(path.join(viewsDir, `${view}.png`), Buffer.from('view'));
  await assert.rejects(runTripoModel({ entity: 'footman', spend: true, maxUsd: 1, rig: true }, {
    cwd: 'virtual', env: { TRIPO_API_KEY: 'secret-test-key' }, files,
    fetch: async (input, init = {}) => {
      const url = String(input); urls.push(url);
      if (url.endsWith('/rig-check')) bodies.set('rig-check', String(init.body));
      if (url.endsWith('/files')) return new Response(JSON.stringify({ code: 0, data: { file_token: `v${++upload}` } }));
      if (url.endsWith('/multiview-to-model')) return new Response(JSON.stringify({ code: 0, data: { task_id: 'model' } }));
      if (url.endsWith('/tasks/model')) return new Response(JSON.stringify({ code: 0, data: { status: 'success', output: { model_url: 'https://cdn.example/model.glb' }, cost_amount: 0.2 } }));
      if (url.endsWith('/rig-check')) return new Response(JSON.stringify({ code: 0, data: { task_id: 'check' } }));
      if (url.endsWith('/tasks/check')) return new Response(JSON.stringify({ code: 0, data: { status: 'success', output: { riggable: false } } }));
      throw new Error(`unexpected ${url}`);
    }, sleep: async () => undefined,
  }), /rig-check.*not riggable/i);
  assert.equal(bodies.get('rig-check'), JSON.stringify({ input: 'model' }));
  assert.ok(urls.some(url => url.endsWith('/tasks/check')));
  assert.equal(urls.some(url => url.endsWith('/animations/rig')), false);
  assert.deepEqual(files.ledger.map(line => JSON.parse(line).status), ['submitted', 'success']);
});

test('Tripo stops before paid rigging when the free rig-check endpoint errors', async () => {
  const files = memoryFiles();
  let uploads = 0;
  const urls: string[] = [];
  const viewsDir = path.join('virtual', 'art-src', 'raw', 'footman', 'views');
  for (const view of ['front', 'left', 'back', 'right']) files.data.set(path.join(viewsDir, `${view}.png`), Buffer.from('view'));
  await assert.rejects(runTripoModel({ entity: 'footman', spend: true, maxUsd: 1, rig: true }, {
    cwd: 'virtual', env: { TRIPO_API_KEY: 'secret-test-key' }, files,
    fetch: async input => {
      const url = String(input); urls.push(url);
      if (url.endsWith('/files')) return new Response(JSON.stringify({ code: 0, data: { file_token: `v${++uploads}` } }));
      if (url.endsWith('/multiview-to-model')) return new Response(JSON.stringify({ code: 0, data: { task_id: 'model' } }));
      if (url.endsWith('/tasks/model')) return new Response(JSON.stringify({ code: 0, data: { status: 'success', output: { model_url: 'https://cdn.example/model.glb' }, cost_amount: 0.2 } }));
      if (url.endsWith('/rig-check')) return new Response('provider body not shown', { status: 503 });
      throw new Error(`unexpected ${url}`);
    }, sleep: async () => undefined,
  }), /rig-check.*HTTP 503/i);
  assert.equal(urls.some(url => url.endsWith('/animations/rig')), false);
  assert.deepEqual(files.ledger.map(line => JSON.parse(line).status), ['submitted', 'success']);
});

test('Tripo rejects an unrecognised rig-check task result before paid rigging', async () => {
  const files = memoryFiles();
  const urls: string[] = [];
  let upload = 0;
  const viewsDir = path.join('virtual', 'art-src', 'raw', 'footman', 'views');
  for (const view of ['front', 'left', 'back', 'right']) files.data.set(path.join(viewsDir, `${view}.png`), Buffer.from('view'));
  await assert.rejects(runTripoModel({ entity: 'footman', spend: true, maxUsd: 1, rig: true }, {
    cwd: 'virtual', env: { TRIPO_API_KEY: 'secret-test-key' }, files,
    fetch: async input => {
      const url = String(input); urls.push(url);
      if (url.endsWith('/files')) return new Response(JSON.stringify({ code: 0, data: { file_token: `v${++upload}` } }));
      if (url.endsWith('/multiview-to-model')) return new Response(JSON.stringify({ code: 0, data: { task_id: 'model' } }));
      if (url.endsWith('/tasks/model')) return new Response(JSON.stringify({ code: 0, data: { status: 'success', output: { model_url: 'https://cdn.example/model.glb' } } }));
      if (url.endsWith('/rig-check')) return new Response(JSON.stringify({ code: 0, data: { task_id: 'check' } }));
      if (url.endsWith('/tasks/check')) return new Response(JSON.stringify({ code: 0, data: { status: 'success', output: { riggable: 'true' } } }));
      throw new Error(`unexpected ${url}`);
    }, sleep: async () => undefined,
  }), /unrecognised.*output\.riggable.*boolean/i);
  assert.equal(urls.some(url => url.endsWith('/animations/rig')), false);
});

test('Tripo uses upper-range estimates and refuses a later paid step using actual accumulated cost', async () => {
  const files = memoryFiles();
  let uploads = 0;
  const urls: string[] = [];
  const viewsDir = path.join('virtual', 'art-src', 'raw', 'footman', 'views');
  for (const view of ['front', 'left', 'back', 'right']) files.data.set(path.join(viewsDir, `${view}.png`), Buffer.from('view'));
  await assert.rejects(runTripoModel({ entity: 'footman', spend: true, maxUsd: 0.55, rig: true }, {
    cwd: 'virtual', env: { TRIPO_API_KEY: 'secret-test-key' }, files,
    fetch: async input => {
      const url = String(input); urls.push(url);
      if (url.endsWith('/files')) return new Response(JSON.stringify({ code: 0, data: { file_token: `v${++uploads}` } }));
      if (url.endsWith('/multiview-to-model')) return new Response(JSON.stringify({ code: 0, data: { task_id: 'model' } }));
      if (url.endsWith('/tasks/model')) return new Response(JSON.stringify({ code: 0, data: { status: 'success', output: { model_url: 'https://cdn.example/model.glb' }, cost_amount: 0.32 } }));
      if (url.endsWith('/rig-check')) return new Response(JSON.stringify({ code: 0, data: { task_id: 'check' } }));
      if (url.endsWith('/tasks/check')) return new Response(JSON.stringify({ code: 0, data: { status: 'success', output: { riggable: true } } }));
      throw new Error(`unexpected ${url}`);
    }, sleep: async () => undefined,
  }), /actual.*\$0\.32.*next estimate.*\$0\.25.*\$0\.55 cap/i);
  assert.equal(urls.some(url => url.endsWith('/animations/rig')), false);
  assert.deepEqual(files.ledger.map(line => JSON.parse(line).estimate), [0.30, 0.30]);
  assert.deepEqual(files.ledger.map(line => JSON.parse(line).status), ['submitted', 'success']);
});

test('Tripo checks the key before upload and retargets Mixamo clips in place when requested', async () => {
  let networkCalls = 0;
  await assert.rejects(runTripoModel({ entity: 'footman', spend: true, maxUsd: 1 }, {
    env: {}, fetch: async () => { networkCalls++; throw new Error('unexpected'); },
  }), error => /TRIPO_API_KEY is not set/.test(String(error)) && !String(error).includes('hidden-secret'));
  assert.equal(networkCalls, 0);

  const files = memoryFiles();
  const calls: Array<{ url: string; body?: BodyInit | null }> = [];
  let upload = 0;
  const fetchMock: typeof fetch = async (input, init = {}) => {
    const url = String(input); calls.push({ url, body: init.body });
    if (url.endsWith('/files')) return new Response(JSON.stringify({ code: 0, data: { file_token: `v${++upload}` } }));
    if (url.endsWith('/multiview-to-model')) return new Response(JSON.stringify({ code: 0, data: { task_id: 'model' } }));
    if (url.endsWith('/tasks/model')) return new Response(JSON.stringify({ code: 0, data: { status: 'success', output: { model_url: 'https://cdn.example/model.glb' }, cost_amount: 0.24 } }));
    if (url.endsWith('/rig-check')) return new Response(JSON.stringify({ code: 0, data: { task_id: 'check' } }));
    if (url.endsWith('/tasks/check')) return new Response(JSON.stringify({ code: 0, data: { status: 'success', output: { riggable: true } } }));
    if (url.endsWith('/animations/rig')) return new Response(JSON.stringify({ code: 0, data: { task_id: 'rig' } }));
    if (url.endsWith('/tasks/rig')) return new Response(JSON.stringify({ code: 0, data: { status: 'success', output: { model_url: 'https://cdn.example/rig.glb' }, cost_amount: 0.25 } }));
    if (url.endsWith('/animations/retarget')) return new Response(JSON.stringify({ code: 0, data: { task_id: 'retarget' } }));
    if (url.endsWith('/tasks/retarget')) return new Response(JSON.stringify({ code: 0, data: { status: 'success', output: { model_url: 'https://cdn.example/animated.glb' }, cost_amount: 0.2 } }));
    if (url.startsWith('https://cdn.example/')) return new Response(Buffer.from('final-glb'));
    throw new Error(`unexpected URL ${url}`);
  };
  const viewDirectory = path.join('virtual', 'art-src', 'raw', 'footman', 'views');
  for (const view of ['front', 'left', 'back', 'right']) files.data.set(path.join(viewDirectory, `${view}.png`), Buffer.from('view'));
  await runTripoModel({ entity: 'footman', spend: true, maxUsd: 1, rig: true, animations: ['preset:walk', 'preset:slash'], faceLimit: 12000, smartLowPoly: false }, {
    cwd: 'virtual', env: { TRIPO_API_KEY: 'secret-test-key' }, files, fetch: fetchMock,
    sleep: async () => undefined,
  });
  const retarget = JSON.parse(String(calls.find(call => call.url.endsWith('/animations/retarget'))!.body));
  assert.deepEqual(retarget, { input: 'rig', animations: ['preset:walk', 'preset:slash'], animate_in_place: true, out_format: 'glb' });
  const metadata = JSON.parse(String(files.data.get(path.join('virtual', 'art-src', 'raw', 'footman', 'model.json'))));
  assert.deepEqual(metadata.clips, ['Walk', '1H_Melee_Attack_Chop']);
  assert.equal(String(files.data.get(path.join('virtual', 'art-src', 'raw', 'footman', 'model.json'))).includes('secret-test-key'), false);
  assert.deepEqual(files.ledger.map(line => JSON.parse(line).operation), [
    'multiview-to-model', 'multiview-to-model', 'rig', 'rig', 'retarget', 'retarget',
  ]);
  const generationBody = JSON.parse(String(calls.find(call => call.url.endsWith('/multiview-to-model'))!.body)) as Record<string, unknown>;
  assert.equal(generationBody.face_limit, 12000);
  assert.equal(generationBody.smart_low_poly, false);
});

test('Tripo retarget-only reads the saved rig task, appends clips, and records its paid task', async () => {
  const files = memoryFiles();
  const rawDir = path.join('virtual', 'art-src', 'raw', 'footman');
  const metadataPath = path.join(rawDir, 'model.json');
  files.data.set(metadataPath, JSON.stringify({ entity: 'footman', task_ids: ['model-task', 'rig-task'], clips: ['Idle'] }));
  const calls: Array<{ url: string; method: string; body?: BodyInit | null }> = [];
  const fetchMock: typeof fetch = async (input, init = {}) => {
    const url = String(input); calls.push({ url, method: init.method ?? 'GET', body: init.body });
    if (url.endsWith('/animations/retarget')) return new Response(JSON.stringify({ code: 0, data: { task_id: 'retarget-task' } }));
    if (url.endsWith('/tasks/retarget-task')) return new Response(JSON.stringify({ code: 0, data: { status: 'success', output: { model_url: 'https://cdn.example/retargeted.glb' }, cost_amount: 0.18 } }));
    if (url === 'https://cdn.example/retargeted.glb') return new Response(Buffer.from('animated-glb'));
    throw new Error(`unexpected ${url}`);
  };
  const result = await runTripoRetargetOnly({ entity: 'footman', spend: true, maxUsd: 1, animations: ['preset:walk', 'preset:slash'] }, {
    cwd: 'virtual', env: { TRIPO_API_KEY: 'secret-test-key' }, files, fetch: fetchMock, sleep: async () => undefined,
  });
  assert.equal(result.status, 'saved');
  assert.deepEqual(calls.map(call => call.url), [
    'https://openapi.tripo3d.ai/v3/animations/retarget',
    'https://openapi.tripo3d.ai/v3/tasks/retarget-task',
    'https://cdn.example/retargeted.glb',
  ]);
  assert.deepEqual(JSON.parse(String(calls[0].body)), {
    input: 'rig-task', animations: ['preset:walk', 'preset:slash'], animate_in_place: true, out_format: 'glb',
  });
  const metadata = JSON.parse(String(files.data.get(metadataPath)));
  assert.deepEqual(metadata.task_ids, ['model-task', 'rig-task', 'retarget-task']);
  assert.deepEqual(metadata.clips, ['Idle', 'Walk', '1H_Melee_Attack_Chop']);
  assert.equal(Buffer.from(files.data.get(path.join(rawDir, 'footman.glb')) as Uint8Array).toString(), 'animated-glb');
  assert.deepEqual(files.ledger.map(line => {
    const row = JSON.parse(line); return [row.status, row.operation, row.estimate, row.cost_amount];
  }), [['submitted', 'retarget', 0.2, undefined], ['success', 'retarget', 0.2, 0.18]]);
});

test('Tripo retarget-only explains when a saved task has expired', async () => {
  const files = memoryFiles();
  const metadataPath = path.join('virtual', 'art-src', 'raw', 'footman', 'model.json');
  files.data.set(metadataPath, JSON.stringify({ entity: 'footman', task_ids: ['model-task', 'expired-rig-task'], clips: [] }));
  await assert.rejects(runTripoRetargetOnly({ entity: 'footman', spend: true, maxUsd: 1, animations: ['preset:walk'] }, {
    cwd: 'virtual', env: { TRIPO_API_KEY: 'secret-test-key' }, files,
    fetch: async () => new Response('provider body is hidden', { status: 404 }), sleep: async () => undefined,
  }), /rig task.*unavailable.*expired.*7 days/i);
  assert.deepEqual(files.ledger.map(line => JSON.parse(line).status), ['submitted', 'failed']);
});

test('Tripo points a death request at the preset:fall stand-in until D1 brings Mixamo clips', async () => {
  await assert.rejects(runTripoModel({ entity: 'footman', rig: true, animations: ['preset:death'] }), /no death preset.*preset:fall.*Death_A.*D1.*Mixamo/i);
});

test('LOD targets use the class and tier triangle budgets and reproduce troop reference values', () => {
  assert.deepEqual(getLodTargets('troop', 'low'), { lod0: 1500, lod1: 800, lod2: 300 });
  assert.deepEqual(getLodTargets('troop', 'medium'), { lod0: 3000, lod1: 1200, lod2: 400 });
  assert.deepEqual(getLodTargets('troop', 'high'), { lod0: 5000, lod1: 2000, lod2: 600 });
  assert.deepEqual(getLodTargets('keep', 'medium'), { lod0: 8000, lod1: 3200, lod2: 1050 });
});

test('texture edge budgets shrink by LOD while respecting the 128px minimum', () => {
  const levels = ['lod0', 'lod1', 'lod2'] as const;
  assert.deepEqual(levels.map(level => textureSizeForLod('low', level)), [512, 256, 128]);
  assert.deepEqual(levels.map(level => textureSizeForLod('medium', level)), [1024, 512, 256]);
  assert.deepEqual(levels.map(level => textureSizeForLod('high', level)), [1024, 512, 256]);
});

test('art:process writes all three LODs and delegates texture and mask processing to injected Blender spawn', async () => {
  const document = new Document();
  const buffer = document.createBuffer();
  const side = 32;
  const positionValues = new Float32Array(side * side * 3);
  const triangleIndices: number[] = [];
  for (let z = 0; z < side; z++) for (let x = 0; x < side; x++) positionValues.set([x / side, Math.sin(x * 0.2) * Math.cos(z * 0.2) * 0.03, z / side], (z * side + x) * 3);
  for (let z = 0; z < side - 1; z++) for (let x = 0; x < side - 1; x++) {
    const a = z * side + x, b = a + 1, c = a + side, d = c + 1;
    triangleIndices.push(a, c, b, b, c, d);
  }
  const positions = document.createAccessor('positions').setType('VEC3').setArray(positionValues).setBuffer(buffer);
  const indices = document.createAccessor('indices').setType('SCALAR').setArray(new Uint32Array(triangleIndices)).setBuffer(buffer);
  const metallicMaterial = document.createMaterial('synthetic-metal').setMetallicFactor(1).setRoughnessFactor(0.42);
  const primitive = document.createPrimitive().setAttribute('POSITION', positions).setIndices(indices).setMaterial(metallicMaterial);
  const mesh = document.createMesh('triangle').addPrimitive(primitive);
  const scene = document.createScene('scene').addChild(document.createNode('unit').setMesh(mesh));
  document.getRoot().setDefaultScene(scene);
  const sourceGlb = await new NodeIO().writeBinary(document);
  const measured = await inspectGlb(sourceGlb, new NodeIO(), true);
  assert.ok(measured.bounds);
  assert.ok(measured.bounds.y < measured.bounds.x && measured.bounds.y < measured.bounds.z, 'GLB bounds expose the source mesh lying in XZ');
  const files = memoryFiles();
  const inputPath = path.resolve(process.cwd(), 'source.glb');
  files.data.set(inputPath, sourceGlb);
  const blenderCalls: string[][] = [];
  const simplificationErrors: number[] = [];
  const syntheticSimplifier = {
    ready: Promise.resolve(),
    simplify(indices: Uint32Array, _positions: Float32Array, _dimensions: number, targetCount: number, error: number) {
      simplificationErrors.push(error);
      const requestedCount = error < 0.1 ? Math.ceil(targetCount * 1.5 / 3) * 3 : targetCount;
      const outputCount = Math.min(indices.length, requestedCount);
      return [indices.slice(0, outputCount), error] as const;
    },
  };
  const result = await processAsset({ entity: 'footman', class: 'troop', tier: 'low', inputPath: 'source.glb' }, {
    cwd: process.cwd(), files, now: () => new Date('2026-12-12T14:00:00.000Z'),
    simplifier: syntheticSimplifier,
    spawn: async (_command, args) => {
      blenderCalls.push(args);
      const separator = args.indexOf('--');
      const intermediate = args[separator + 1], output = args[separator + 2], mask = args[separator + 3];
      assert.equal(args[separator + 4], ['512', '256', '128'][blenderCalls.length - 1]);
      files.data.set(output, files.data.get(intermediate) as Uint8Array);
      files.data.set(mask, Buffer.from('mask-png'));
    },
  });
  assert.equal(blenderCalls.length, 3);
  assert.deepEqual(Object.keys(result.lodFiles), ['lod0', 'lod1', 'lod2']);
  assert.equal(files.data.has(path.join(result.stagingDir, 'footman_lod0_team_mask.png')), true);
  const metadata = JSON.parse(String(files.data.get(path.join(result.stagingDir, 'asset.json'))));
  assert.equal('unitScale' in metadata, false);
  assert.equal('upAxis' in metadata, false);
  assert.equal(files.data.has(path.join(result.stagingDir, '.pre-blender', 'footman_lod0.glb')), false);
  const lodTriangles: number[] = [];
  for (const level of ['lod0', 'lod1', 'lod2'] as const) {
    const glb = Buffer.from(files.data.get(path.join(result.stagingDir, result.lodFiles[level])) as Uint8Array);
    const parsed = await new NodeIO().readBinary(glb);
    assert.equal(parsed.getRoot().listMaterials()[0].getMetallicFactor(), 0, `${level} troop materials should be non-metallic`);
    assert.equal(parsed.getRoot().listMaterials()[0].getRoughnessFactor(), 0.42, `${level} should preserve roughness`);
    const count = parsed.getRoot().listMeshes().flatMap(mesh => mesh.listPrimitives()).reduce((sum, item) => sum + Math.floor((item.getIndices()?.getCount() ?? item.getAttribute('POSITION')?.getCount() ?? 0) / 3), 0);
    lodTriangles.push(count);
  }
  assert.ok(lodTriangles[0] <= 1500 && lodTriangles[1] <= 800 && lodTriangles[2] <= 300, `LOD triangle counts: ${lodTriangles.join('/')}`);
  assert.ok(lodTriangles[0] > lodTriangles[1] && lodTriangles[1] > lodTriangles[2]);
  assert.ok(simplificationErrors.includes(0.1), `expected a looser error retry, got ${simplificationErrors.join(', ')}`);

  const failedAttempts: number[] = [];
  await assert.rejects(processAsset({ entity: 'footman', class: 'troop', tier: 'low', inputPath: 'source.glb' }, {
    cwd: process.cwd(), files,
    simplifier: {
      ready: Promise.resolve(),
      simplify(indices: Uint32Array, _positions: Float32Array, _dimensions: number, _targetCount: number, error: number) {
        failedAttempts.push(error);
        return [indices, error] as const;
      },
    },
    spawn: async () => { throw new Error('Blender must not run when simplification fails.'); },
  }), /Could not simplify LOD0.*after 12 bounded attempts/i);
  assert.equal(failedAttempts.length, 12);
});

test('art:process scales a rigged biped to its game target height and rotates left arm toward +X', async () => {
  const document = new Document();
  const buffer = document.createBuffer();
  const vertices = [
    -0.1, 0, -0.3, 0.1, 0, -0.3, 0.1, 0, 0.3, -0.1, 0, 0.3,
    -0.1, 1, -0.3, 0.1, 1, -0.3, 0.1, 1, 0.3, -0.1, 1, 0.3,
  ];
  const faces = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
  const positions = document.createAccessor('positions').setType('VEC3').setArray(new Float32Array(vertices)).setBuffer(buffer);
  const joints = document.createAccessor('joints').setType('VEC4').setArray(new Uint16Array(8 * 4)).setBuffer(buffer);
  const weightsArray = new Float32Array(8 * 4);
  for (let index = 0; index < 8; index++) weightsArray[index * 4] = 1;
  const weights = document.createAccessor('weights').setType('VEC4').setArray(weightsArray).setBuffer(buffer);
  const indices = document.createAccessor('indices').setType('SCALAR').setArray(new Uint16Array(faces)).setBuffer(buffer);
  const primitive = document.createPrimitive().setAttribute('POSITION', positions).setAttribute('JOINTS_0', joints).setAttribute('WEIGHTS_0', weights).setIndices(indices);
  const mesh = document.createMesh('body').addPrimitive(primitive);
  const skeleton = document.createNode('Armature');
  const hips = document.createNode('mixamorig:Hips').setTranslation([0, 0.5, 0]);
  const leftArm = document.createNode('mixamorig:LeftArm').setTranslation([0, 0.25, -0.25]);
  hips.addChild(leftArm); skeleton.addChild(hips);
  const skin = document.createSkin('skin').setSkeleton(skeleton).addJoint(hips).addJoint(leftArm);
  const skinnedMesh = document.createNode('skinned-body').setMesh(mesh).setSkin(skin);
  const animationTimes = document.createAccessor('animation-times').setType('SCALAR').setArray(new Float32Array([0, 0.5, 1, 1.5, 2])).setBuffer(buffer);
  const runTranslation = document.createAccessor('run-translation').setType('VEC3')
    .setArray(new Float32Array([0.5, 0.5, -0.3, 0.5, 0.55, -0.3, 0.5, 0.6, -0.3, 0.5, 0.65, -0.3, 0.5, 0.7, -0.3])).setBuffer(buffer);
  const runAnimation = document.createAnimation('run');
  const runSampler = document.createAnimationSampler().setInput(animationTimes).setOutput(runTranslation);
  runAnimation.addSampler(runSampler).addChannel(document.createAnimationChannel()
    .setSampler(runSampler).setTargetNode(hips).setTargetPath('translation'));
  const scene = document.createScene('scene').addChild(skeleton).addChild(skinnedMesh);
  document.getRoot().setDefaultScene(scene);
  const inputGlb = await new NodeIO().writeBinary(document);
  const files = memoryFiles();
  files.data.set(path.resolve('source.glb'), inputGlb);
  const result = await processAsset({ entity: 'footman', class: 'troop', tier: 'medium', inputPath: 'source.glb' }, {
    cwd: process.cwd(), files,
    spawn: async (_command, args) => {
      const separator = args.indexOf('--');
      const intermediateBytes = files.data.get(args[separator + 1]) as Uint8Array;
      const intermediateDocument = await new NodeIO().readBinary(Buffer.from(intermediateBytes));
      assert.deepEqual(intermediateDocument.getRoot().listAnimations().map(animation => animation.getName()), ['Running_A']);
      const translationValues = intermediateDocument.getRoot().listAnimations()[0].listChannels()[0].getSampler()?.getOutput()?.getArray();
      assertNumbersClose([...translationValues!], [0, 0.5, 0, 0, 0.55, 0, 0, 0.6, 0, 0, 0.65, 0, 0, 0.7, 0]);
      const intermediateFacts = await inspectGlb(intermediateBytes, new NodeIO(), true);
      assert.ok(intermediateFacts.bounds);
      assert.ok(Math.abs(intermediateFacts.bounds.y - 1) < 0.01, `normalization should follow Blender; intermediate height ${intermediateFacts.bounds.y}`);
      assert.ok(intermediateFacts.bounds.z > intermediateFacts.bounds.x, 'the Tripo input should reach Blender in its original facing');
      files.data.set(args[separator + 2], files.data.get(args[separator + 1]) as Uint8Array);
      files.data.set(args[separator + 3], Buffer.from('mask'));
    },
  });
  const lod0 = Buffer.from(files.data.get(path.join(result.stagingDir, result.lodFiles.lod0)) as Uint8Array);
  const measured = await inspectGlb(lod0, new NodeIO(), true);
  assert.ok(measured.bounds);
  assert.deepEqual(measured.clips, ['Running_A']);
  assert.deepEqual(measured.horizontalRootTranslationClips, []);
  const optimizedDocument = await new NodeIO().readBinary(lod0);
  const optimizedSampler = optimizedDocument.getRoot().listAnimations()[0].listChannels()[0].getSampler()!;
  const optimizedTimes = [...optimizedSampler.getInput()!.getArray()!];
  const optimizedValues = [...optimizedSampler.getOutput()!.getArray()!];
  assert.ok(optimizedTimes.length < 5, `expected redundant linear keys to be removed, got ${optimizedTimes.length}`);
  const sampleY = (time: number) => {
    const right = optimizedTimes.findIndex(key => key >= time);
    if (right <= 0) return optimizedValues[Math.max(0, right) * 3 + 1];
    const left = right - 1, fraction = (time - optimizedTimes[left]) / (optimizedTimes[right] - optimizedTimes[left]);
    return optimizedValues[left * 3 + 1] * (1 - fraction) + optimizedValues[right * 3 + 1] * fraction;
  };
  for (const time of [0, 0.25, 0.75, 1, 1.75, 2]) assert.ok(Math.abs(sampleY(time) - (0.5 + time * 0.1)) < 1e-5);
  const lod0JointNames = new Set(optimizedDocument.getRoot().listSkins().flatMap(skin => skin.listJoints().map(joint => joint.getName())));
  for (const level of ['lod1', 'lod2'] as const) {
    const lowerLod = await new NodeIO().readBinary(Buffer.from(files.data.get(path.join(result.stagingDir, result.lodFiles[level])) as Uint8Array));
    const lowerRoot = lowerLod.getRoot();
    assert.deepEqual(lowerRoot.listAnimations(), [], `${level} should omit animation data`);
    for (const accessor of lowerRoot.listAccessors()) {
      const parents = accessor.listParents();
      assert.ok(
        parents.some(parent => parent.propertyType === 'Primitive' || parent.propertyType === 'Skin'),
        `${level} accessor ${accessor.getName()} should be referenced by retained mesh or skin data`,
      );
    }
    const lowerSkins = lowerRoot.listSkins();
    assert.ok(lowerSkins.length > 0, `${level} must keep its skin`);
    assert.ok(lowerSkins.flatMap(skin => skin.listJoints()).every(joint => lod0JointNames.has(joint.getName())), `${level} joints must be a subset of LOD0 joints`);
  }
  assert.ok(Math.abs(measured.bounds.y - 2.373) < 0.01, `normalized height ${measured.bounds.y}`);
  assert.ok(measured.bounds.x > measured.bounds.z, `expected +X-facing body bounds, got X=${measured.bounds.x}, Z=${measured.bounds.z}`);
});

test('loadSimplifier resolves the declared meshoptimizer package', async () => {
  const simplifier = await loadSimplifier(process.cwd()) as { ready?: Promise<unknown> };
  assert.ok(simplifier);
});

function validLodFacts(): Record<'lod0' | 'lod1' | 'lod2', LodFacts> {
  return {
    lod0: { triangles: 1, textureEdges: [256], hasNormalMap: false, hasTeamMask: true, teamMaskCoverage: 0.05, meshCount: 1, skinnedMeshCount: 1, skinCount: 1, boneWorldPositions: { 'mixamorig:Hips': { x: 0, y: 0.5, z: 0 }, 'mixamorig:LeftArm': { x: 0.2, y: 0.8, z: 0 } }, clips: [...clipData.allowedClips], horizontalRootTranslationClips: [], boneNames: [...skeletonData.bones], bounds: { x: 0.7, y: 1.8, z: 0.4 } },
    lod1: { triangles: 1, textureEdges: [128], hasNormalMap: false, hasTeamMask: true, teamMaskCoverage: 0.05, meshCount: 1, skinnedMeshCount: 1, skinCount: 1, boneWorldPositions: { 'mixamorig:Hips': { x: 0, y: 0.5, z: 0 }, 'mixamorig:LeftArm': { x: 0.2, y: 0.8, z: 0 } }, clips: [...clipData.allowedClips], horizontalRootTranslationClips: [], boneNames: [...skeletonData.bones], bounds: { x: 0.7, y: 1.8, z: 0.4 } },
    lod2: { triangles: 1, textureEdges: [128], hasNormalMap: false, hasTeamMask: true, teamMaskCoverage: 0.05, meshCount: 1, skinnedMeshCount: 1, skinCount: 1, boneWorldPositions: { 'mixamorig:Hips': { x: 0, y: 0.5, z: 0 }, 'mixamorig:LeftArm': { x: 0.2, y: 0.8, z: 0 } }, clips: [...clipData.allowedClips], horizontalRootTranslationClips: [], boneNames: [...skeletonData.bones], bounds: { x: 0.7, y: 1.8, z: 0.4 } },
  };
}

function validAssetFacts(overrides: Partial<AssetFacts> = {}): AssetFacts {
  return {
    entity: 'footman', class: 'troop', tier: 'low', totalBytes: 1024,
    requiredClips: ['Idle', 'Running_A', 'Hit_A', 'Death_A'], attackClip: '1H_Melee_Attack_Chop',
    lods: validLodFacts(),
    ...overrides,
  };
}

async function hipsTranslationGlb(name: string, xValues: number[], yValues: number[]): Promise<Uint8Array> {
  const document = new Document();
  const buffer = document.createBuffer();
  const times = document.createAccessor('times').setType('SCALAR').setArray(new Float32Array([0, 1, 2])).setBuffer(buffer);
  const translations = new Float32Array(xValues.flatMap((x, index) => [x, yValues[index], -0.02]));
  const output = document.createAccessor('translations').setType('VEC3').setArray(translations).setBuffer(buffer);
  const hips = document.createNode('mixamorig:Hips').setTranslation([0.03, 0.5, -0.02]);
  const armature = document.createNode('Armature').addChild(hips);
  const skin = document.createSkin('skin').setSkeleton(armature).addJoint(hips);
  const position = document.createAccessor('position').setType('VEC3').setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])).setBuffer(buffer);
  const joints = document.createAccessor('joints').setType('VEC4').setArray(new Uint16Array(12)).setBuffer(buffer);
  const weights = document.createAccessor('weights').setType('VEC4').setArray(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0])).setBuffer(buffer);
  const indices = document.createAccessor('indices').setType('SCALAR').setArray(new Uint16Array([0, 1, 2])).setBuffer(buffer);
  const primitive = document.createPrimitive().setAttribute('POSITION', position).setAttribute('JOINTS_0', joints).setAttribute('WEIGHTS_0', weights).setIndices(indices);
  const mesh = document.createMesh('body').addPrimitive(primitive);
  const skinnedMesh = document.createNode('skinned-body').setMesh(mesh).setSkin(skin);
  const animation = document.createAnimation(name);
  const sampler = document.createAnimationSampler().setInput(times).setOutput(output);
  const channel = document.createAnimationChannel().setSampler(sampler).setTargetNode(hips).setTargetPath('translation');
  animation.addSampler(sampler).addChannel(channel);
  document.getRoot().setDefaultScene(document.createScene('scene').addChild(armature).addChild(skinnedMesh));
  return new NodeIO().writeBinary(document);
}

test('checker enforces all class budgets at every tier and for all three LODs', () => {
  const classes = ['troop', 'hero', 'knight', 'golem', 'structure', 'keep', 'ruin'] as const;
  const tiers = ['low', 'medium', 'high'] as const;
  for (const assetClass of classes) for (const tier of tiers) {
    const targets = getLodTargets(assetClass, tier);
    const lods = validLodFacts();
    lods.lod0.bounds = { x: 0.7, y: assetClass === 'golem' ? 2.5 : assetClass === 'knight' ? 2.0 : 1.8, z: 0.4 };
    lods.lod0.triangles = targets.lod0;
    lods.lod1.triangles = targets.lod1;
    lods.lod2.triangles = targets.lod2;
    const report = checkAssetFacts(validAssetFacts({ class: assetClass, tier, lods }));
    assert.deepEqual(report.errors, [], `${assetClass}/${tier} at budget should pass`);
    for (const level of ['lod0', 'lod1', 'lod2'] as const) {
      const overBudget = structuredClone(lods);
      overBudget[level].triangles++;
      assert.match(checkAssetFacts(validAssetFacts({ class: assetClass, tier, lods: overBudget })).errors.join('\n'), new RegExp(`${level}.*budget`, 'i'));
    }
  }
});

test('checker rejects oversized textures and disallowed normal maps by tier', () => {
  const lods = validLodFacts();
  lods.lod0.textureEdges = [513];
  assert.match(checkAssetFacts(validAssetFacts({ lods })).errors.join('\n'), /texture.*513.*512/i);
  lods.lod0.textureEdges = [512]; lods.lod1.textureEdges = [257];
  assert.match(checkAssetFacts(validAssetFacts({ lods })).errors.join('\n'), /LOD1.*257.*256/i);
  lods.lod0.textureEdges = [512]; lods.lod1.textureEdges = [256]; lods.lod0.hasNormalMap = true;
  assert.match(checkAssetFacts(validAssetFacts({ lods })).errors.join('\n'), /normal map.*low/i);
});

test('checker rejects unknown clips and missing required clips', () => {
  const unknown = validLodFacts(); unknown.lod0.clips.push('Unapproved_Clip');
  assert.match(checkAssetFacts(validAssetFacts({ lods: unknown })).errors.join('\n'), /unknown clip.*Unapproved_Clip/i);
  const missing = validLodFacts(); missing.lod0.clips = missing.lod0.clips.filter(clip => clip !== 'Death_A');
  assert.match(checkAssetFacts(validAssetFacts({ lods: missing })).errors.join('\n'), /missing required clip.*Death_A/i);
});

test('checker reports missing optional clips as warnings', () => {
  const lods = validLodFacts(); lods.lod0.clips = lods.lod0.clips.filter(clip => clip !== 'Walk');
  lods.lod1.clips = [...lods.lod0.clips];
  lods.lod2.clips = [...lods.lod0.clips];
  const report = checkAssetFacts(validAssetFacts({ lods }));
  assert.deepEqual(report.errors, []);
  assert.match(report.warnings.join('\n'), /optional clip.*Walk/i);
});

test('checker treats a foot troop attack clip as required whenever metadata omits attackClip', () => {
  const facts = validAssetFacts({ requiredClips: ['Idle', 'Running_A', 'Hit_A', 'Death_A'], attackClip: undefined });
  const report = checkAssetFacts(facts);
  assert.match(report.errors.join('\n'), /missing required attackClip/i);
});

test('checker measures LOD0 Y height against per-class bounds and catches lying-down characters', () => {
  const withBounds = (bounds: { x: number; y: number; z: number }) => {
    const lods = validLodFacts(); lods.lod0.bounds = bounds;
    return checkAssetFacts(validAssetFacts({ lods }));
  };
  assert.deepEqual(withBounds({ x: 0.7, y: 1.8, z: 0.4 }).errors, []);
  assert.match(withBounds({ x: 0.7, y: 0.8, z: 0.4 }).errors.join('\n'), /height.*0\.8.*troop/i);
  assert.match(withBounds({ x: 2.0, y: 1.8, z: 2.1 }).errors.join('\n'), /lying down|Y extent.*smaller/i);
  const heroLods = validLodFacts(); heroLods.lod0.bounds = { x: 0.9, y: 3.183, z: 0.7 };
  assert.deepEqual(checkAssetFacts(validAssetFacts({ class: 'hero', lods: heroLods })).errors, [], 'the current hero render scale must fit the accepted hero height range');
});

test('checker sums every asset below the staging root for the first-load 30 MB budget', async () => {
  const files = memoryFiles();
  const stagingRoot = path.resolve('virtual', 'art-src', 'staging');
  const entityDir = path.join(stagingRoot, 'footman');
  const siblingDir = path.join(stagingRoot, 'other-unit');
  const document = new Document();
  const buffer = document.createBuffer();
  const positions = document.createAccessor('positions').setType('VEC3').setArray(new Float32Array([0, 0, 0, 0.5, 1.8, 0, 0, 1.8, 0.3])).setBuffer(buffer);
  const primitive = document.createPrimitive().setAttribute('POSITION', positions);
  const mesh = document.createMesh('body').addPrimitive(primitive);
  document.getRoot().setDefaultScene(document.createScene('scene').addChild(document.createNode('body').setMesh(mesh)));
  const glb = await new NodeIO().writeBinary(document);
  files.data.set(path.join(entityDir, 'asset.json'), JSON.stringify({
    entity: 'footman', class: 'troop', tier: 'low', attackClip: '1H_Melee_Attack_Chop',
    lodFiles: { lod0: 'lod0.glb', lod1: 'lod1.glb', lod2: 'lod2.glb' },
  }));
  for (const level of ['lod0', 'lod1', 'lod2']) files.data.set(path.join(entityDir, `${level}.glb`), glb);
  files.data.set(path.join(siblingDir, 'large.bin'), Buffer.alloc(30_000_001));
  const checkerFiles = Object.assign(files, {
    readdir: async (directory: string, _options: { withFileTypes: true }) => {
      const prefix = `${directory}${path.sep}`;
      const entries = new Map<string, boolean>();
      for (const file of files.data.keys()) {
        if (!file.startsWith(prefix)) continue;
        const relative = file.slice(prefix.length);
        const [name, ...rest] = relative.split(path.sep);
        entries.set(name, rest.length > 0);
      }
      return [...entries].map(([name, directoryEntry]) => ({
        name,
        isDirectory: () => directoryEntry,
        isFile: () => !directoryEntry,
      }));
    },
    stat: async (file: string) => {
      const exact = files.data.get(file);
      const isDirectory = [...files.data.keys()].some(existing => existing.startsWith(`${file}${path.sep}`));
      return { isDirectory: () => isDirectory, size: exact === undefined ? 0 : typeof exact === 'string' ? Buffer.byteLength(exact) : exact.byteLength };
    },
  });
  const report = await checkStagedAsset(entityDir, { files: checkerFiles });
  assert.match(report.errors.join('\n'), /staged download size 300\d+ bytes exceeds the 30 MB total budget/i);
});

test('CLI validates model classes and tiers and image sizes using shared values', async () => {
  await assert.rejects(runArtCommand('model', ['footman', '--class', 'horse']), /--class.*troop.*keep/i);
  await assert.rejects(runArtCommand('model', ['footman', '--tier', 'premium']), /--tier.*low.*medium.*high/i);
  await assert.rejects(runArtCommand('model', ['footman', '--retarget-only', '--class', 'horse']), /--class.*troop.*keep/i);
  await assert.rejects(runArtCommand('model', ['footman', '--retarget-only', '--tier', 'premium']), /--tier.*low.*medium.*high/i);
  await assert.rejects(runArtCommand('image', ['turnaround-footman', '--image-size', '8K']), /image-size.*1K.*2K.*4K/i);
});

test('CLI routes retarget-only to a dry-run without a paid call by default', async () => {
  const originalLog = console.log;
  let output = '';
  try {
    console.log = (...values: unknown[]) => { output = values.join(' '); };
    await runArtCommand('model', ['footman', '--retarget-only', '--animations', 'preset:walk,preset:slash']);
  } finally { console.log = originalLog; }
  assert.match(output, /Dry run: footman, estimated \$0\.20/);
});

test('checker allows Hips Y bob but rejects horizontal Hips translation', async () => {
  const io = new NodeIO();
  const vertical = await inspectGlb(await hipsTranslationGlb('Idle', [0.03, 0.03, 0.03], [0.5, 0.53, 0.49]), io);
  assert.deepEqual(vertical.horizontalRootTranslationClips, []);
  const verticalLods = validLodFacts(); verticalLods.lod0.horizontalRootTranslationClips = vertical.horizontalRootTranslationClips;
  assert.deepEqual(checkAssetFacts(validAssetFacts({ lods: verticalLods })).errors, []);

  const horizontal = await inspectGlb(await hipsTranslationGlb('Running_A', [0.03, 0.08, 0.03], [0.5, 0.5, 0.5]), io);
  assert.deepEqual(horizontal.horizontalRootTranslationClips, ['Running_A']);
  const horizontalLods = validLodFacts(); horizontalLods.lod0.horizontalRootTranslationClips = horizontal.horizontalRootTranslationClips;
  assert.match(checkAssetFacts(validAssetFacts({ lods: horizontalLods })).errors.join('\n'), /horizontal.*translation.*Running_A/i);

  const horizontalRange = await inspectGlb(await hipsTranslationGlb('Running_A', [0.022, 0.038, 0.022], [0.5, 0.5, 0.5]), io);
  assert.deepEqual(horizontalRange.horizontalRootTranslationClips, ['Running_A'], 'a horizontal range above 0.01 m fails even when each offset from rest is smaller');
});

test('checker rejects Mixamo skeleton name mismatches', () => {
  const wrongSkeleton = validLodFacts(); wrongSkeleton.lod0.boneNames.pop();
  assert.match(checkAssetFacts(validAssetFacts({ lods: wrongSkeleton })).errors.join('\n'), /skeleton.*mixamo/i);
});

test('checker requires one skinned mesh per character LOD and rejects orientation errors', () => {
  const extraMesh = validLodFacts(); extraMesh.lod1.meshCount = 2;
  assert.match(checkAssetFacts(validAssetFacts({ lods: extraMesh })).errors.join('\n'), /exactly one skinned mesh and no extra meshes/i);
  const unskinned = validLodFacts(); unskinned.lod2.skinnedMeshCount = 0;
  assert.match(checkAssetFacts(validAssetFacts({ lods: unskinned })).errors.join('\n'), /exactly one skinned mesh and no extra meshes/i);
  const wrongArm = validLodFacts(); wrongArm.lod0.boneWorldPositions!['mixamorig:LeftArm'].x = -0.1;
  assert.match(checkAssetFacts(validAssetFacts({ lods: wrongArm })).errors.join('\n'), /LeftArm.*positive X|LeftArm.*\+X/i);
  const wrongWidth = validLodFacts(); wrongWidth.lod0.bounds = { x: 0.3, y: 1.8, z: 0.6 };
  assert.match(checkAssetFacts(validAssetFacts({ lods: wrongWidth })).errors.join('\n'), /X extent.*greater than Z|X.*Z.*facing/i);
});

test('checker permits stripped lower-LOD clips and requires lower-LOD joints to be a subset of LOD0', () => {
  const stripped = validLodFacts();
  stripped.lod1.clips = [];
  stripped.lod2.clips = [];
  stripped.lod1.horizontalRootTranslationClips = ['Running_A'];
  stripped.lod1.boneNames = stripped.lod1.boneNames.filter(name => name !== 'mixamorig:LeftHandIndex4');
  const strippedReport = checkAssetFacts(validAssetFacts({ lods: stripped }));
  assert.deepEqual(strippedReport.errors, []);
  assert.deepEqual(strippedReport.warnings, []);

  const mismatchedClips = validLodFacts(); mismatchedClips.lod1.clips = ['Unapproved_Clip'];
  assert.match(checkAssetFacts(validAssetFacts({ lods: mismatchedClips })).errors.join('\n'), /LOD1.*clips.*empty or match LOD0/i);

  const missingSkin = validLodFacts(); missingSkin.lod2.skinCount = 0;
  assert.match(checkAssetFacts(validAssetFacts({ lods: missingSkin })).errors.join('\n'), /LOD2.*must contain a skin/i);

  const extraJoint = validLodFacts(); extraJoint.lod2.boneNames.push('unexpectedJoint');
  assert.match(checkAssetFacts(validAssetFacts({ lods: extraJoint })).errors.join('\n'), /LOD2.*joint names.*subset of LOD0/i);
});

test('checker applies per-class team-mask minimums and exempts damage-stage coverage only', () => {
  for (const assetClass of ['troop', 'hero', 'knight', 'golem'] as const) {
    const lods = validLodFacts(); lods.lod0.teamMaskCoverage = 0.009;
    assert.match(checkAssetFacts(validAssetFacts({ class: assetClass, lods })).errors.join('\n'), /mask coverage.*1%/i);
  }
  for (const assetClass of ['structure', 'keep'] as const) {
    const justOverMinimum = validLodFacts(); justOverMinimum.lod0.teamMaskCoverage = 0.005;
    assert.doesNotMatch(checkAssetFacts(validAssetFacts({ class: assetClass, lods: justOverMinimum })).errors.join('\n'), /team.colou?r mask coverage/i);
    const belowMinimum = validLodFacts(); belowMinimum.lod0.teamMaskCoverage = 0.0009;
    assert.match(checkAssetFacts(validAssetFacts({ class: assetClass, lods: belowMinimum })).errors.join('\n'), /mask coverage.*0\.1%/i);
  }

  const damaged = validLodFacts(); damaged.lod0.teamMaskCoverage = 0;
  assert.doesNotMatch(checkAssetFacts(validAssetFacts({ class: 'structure', entity: 'barracks_damaged', lods: damaged })).errors.join('\n'), /team.colou?r mask coverage/i);
});

test('checker requires a team mask and rejects a staged total above 30 MB', () => {
  const missingMask = validLodFacts(); missingMask.lod1.hasTeamMask = false;
  assert.match(checkAssetFacts(validAssetFacts({ lods: missingMask })).errors.join('\n'), /team.colou?r mask.*lod1/i);
  const damagedMissingMask = validLodFacts(); damagedMissingMask.lod2.hasTeamMask = false;
  assert.match(checkAssetFacts(validAssetFacts({ class: 'structure', entity: 'barracks_critical', lods: damagedMissingMask })).errors.join('\n'), /team.colou?r mask.*lod2/i);
  assert.match(checkAssetFacts(validAssetFacts({ totalBytes: 30_000_001 })).errors.join('\n'), /30 ?MB/i);
});

test('prop LOD triangle budgets and half-edge texture budgets enforce prop limits', () => {
  assert.deepEqual(getLodTargets('prop', 'low'), { lod0: 500, lod1: 250, lod2: 100 });
  assert.deepEqual(getLodTargets('prop', 'medium'), { lod0: 1000, lod1: 400, lod2: 100 });
  assert.deepEqual(getLodTargets('prop', 'high'), { lod0: 1500, lod1: 600, lod2: 150 });

  const levels = ['lod0', 'lod1', 'lod2'] as const;
  assert.deepEqual(levels.map(level => textureSizeForClassLod('prop', 'low', level)), [256, 128, 128]);
  assert.deepEqual(levels.map(level => textureSizeForClassLod('prop', 'medium', level)), [512, 256, 128]);
  assert.deepEqual(levels.map(level => textureSizeForClassLod('prop', 'high', level)), [512, 256, 128]);
  assert.deepEqual(levels.map(level => textureSizeForClassLod('troop', 'medium', level)), [1024, 512, 256]);
});

function propLodFacts(overrides: Partial<LodFacts> = {}): LodFacts {
  return {
    triangles: 400,
    textureEdges: [256],
    hasNormalMap: false,
    hasTeamMask: false,
    clips: [],
    horizontalRootTranslationClips: [],
    boneNames: [],
    bounds: { x: 0.327, y: 0.998, z: 1.0 },
    meshCount: 1,
    skinnedMeshCount: 0,
    skinCount: 0,
    ...overrides,
  };
}

function validPropFacts(overrides: Partial<AssetFacts> = {}): AssetFacts {
  return {
    entity: 'shield_round',
    class: 'prop',
    tier: 'medium',
    totalBytes: 1024,
    lods: {
      lod0: propLodFacts({ textureEdges: [512] }),
      lod1: propLodFacts({ triangles: 300, textureEdges: [256] }),
      lod2: propLodFacts({ triangles: 100, textureEdges: [128] }),
    },
    ...overrides,
  };
}

test('checker validates prop mesh, skin, animation, height bounds, texture edge, and allows missing team mask', () => {
  assert.deepEqual(checkAssetFacts(validPropFacts()).errors, []);

  const twoMeshes = validPropFacts();
  twoMeshes.lods.lod0 = propLodFacts({ meshCount: 2 });
  assert.match(checkAssetFacts(twoMeshes).errors.join('\n'), /exactly one.*mesh/i);

  const skinned = validPropFacts();
  skinned.lods.lod1 = propLodFacts({ skinnedMeshCount: 1, skinCount: 1 });
  assert.match(checkAssetFacts(skinned).errors.join('\n'), /zero skins|static mesh/i);

  const animated = validPropFacts();
  animated.lods.lod2 = propLodFacts({ clips: ['Idle'] });
  assert.match(checkAssetFacts(animated).errors.join('\n'), /zero animations/i);

  const tooShort = validPropFacts();
  tooShort.lods.lod0 = propLodFacts({ bounds: { x: 0.2, y: 0.04, z: 0.2 } });
  assert.match(checkAssetFacts(tooShort).errors.join('\n'), /0\.05.*3/);

  const tooTall = validPropFacts();
  tooTall.lods.lod0 = propLodFacts({ bounds: { x: 0.2, y: 3.1, z: 0.2 } });
  assert.match(checkAssetFacts(tooTall).errors.join('\n'), /0\.05.*3/);

  const oversizedTexture = validPropFacts();
  oversizedTexture.lods.lod0 = propLodFacts({ textureEdges: [513] });
  assert.match(checkAssetFacts(oversizedTexture).errors.join('\n'), /513.*512/);
});

test('inspectGlb records skinCount and checker rejects a GLB prop carrying an unused skin', async () => {
  const document = new Document();
  const buffer = document.createBuffer();
  const positions = document.createAccessor('pos').setType('VEC3').setArray(new Float32Array([0, 0, 0, 0.3, 0, 0, 0, 1, 0])).setBuffer(buffer);
  const indices = document.createAccessor('idx').setType('SCALAR').setArray(new Uint16Array([0, 1, 2])).setBuffer(buffer);
  const mesh = document.createMesh('prop').addPrimitive(document.createPrimitive().setAttribute('POSITION', positions).setIndices(indices));
  const joint = document.createNode('joint');
  const skin = document.createSkin('unused-skin').addJoint(joint);
  document.getRoot().setDefaultScene(document.createScene('scene').addChild(document.createNode('prop').setMesh(mesh)).addChild(joint));
  void skin;
  const glb = await new NodeIO().writeBinary(document);
  const facts = await inspectGlb(glb, new NodeIO(), true);
  assert.equal(facts.skinCount, 1);
  const withSkin = validPropFacts();
  withSkin.lods.lod0 = facts;
  assert.match(checkAssetFacts(withSkin).errors.join('\n'), /zero skins|static mesh/i);
});

test('art:process processes a static prop without rescaling, rotating, or requiring Hips/animations and uses half-size textures', async () => {
  const document = new Document();
  const buffer = document.createBuffer();
  const vertices = new Float32Array([
    -0.165, 0, -0.138, 0.165, 0, -0.138, 0.165, 0, 0.138, -0.165, 0, 0.138,
    -0.165, 1.0, -0.138, 0.165, 1.0, -0.138, 0.165, 1.0, 0.138, -0.165, 1.0, 0.138,
  ]);
  const faces = new Uint16Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);
  const positions = document.createAccessor('pos').setType('VEC3').setArray(vertices).setBuffer(buffer);
  const indices = document.createAccessor('idx').setType('SCALAR').setArray(faces).setBuffer(buffer);
  const metallicMaterial = document.createMaterial('synthetic-metal').setMetallicFactor(1).setRoughnessFactor(0.42);
  const mesh = document.createMesh('sword').addPrimitive(document.createPrimitive().setAttribute('POSITION', positions).setIndices(indices).setMaterial(metallicMaterial));
  document.getRoot().setDefaultScene(document.createScene('scene').addChild(document.createNode('arming_sword').setMesh(mesh)));
  const inputGlb = await new NodeIO().writeBinary(document);

  const files = memoryFiles();
  files.data.set(path.resolve('arming_sword.glb'), inputGlb);
  const textureEdgesPassed: string[] = [];
  const result = await processAsset({ entity: 'arming_sword', class: 'prop', tier: 'medium', inputPath: 'arming_sword.glb' }, {
    cwd: process.cwd(),
    files,
    now: () => new Date('2026-12-13T00:00:00.000Z'),
    spawn: async (_command, args) => {
      const separator = args.indexOf('--');
      textureEdgesPassed.push(args[separator + 4]);
      files.data.set(args[separator + 2], files.data.get(args[separator + 1]) as Uint8Array);
      files.data.set(args[separator + 3], Buffer.from('black-mask-png'));
    },
  });

  assert.deepEqual(textureEdgesPassed, ['512', '256', '128']);
  const metadata = JSON.parse(String(files.data.get(path.join(result.stagingDir, 'asset.json'))));
  assert.equal(metadata.class, 'prop');
  assert.equal('attackClip' in metadata, false);
  const lod0 = Buffer.from(files.data.get(path.join(result.stagingDir, result.lodFiles.lod0)) as Uint8Array);
  const measured = await inspectGlb(lod0, new NodeIO(), true);
  assert.ok(measured.bounds);
  assertNumbersClose([measured.bounds.x, measured.bounds.y, measured.bounds.z], [0.33, 1.0, 0.276], 1e-4);
  assert.equal(measured.skinnedMeshCount, 0);
  assert.deepEqual(measured.clips, []);
  for (const level of ['lod0', 'lod1', 'lod2'] as const) {
    const output = await new NodeIO().readBinary(Buffer.from(files.data.get(path.join(result.stagingDir, result.lodFiles[level])) as Uint8Array));
    const material = output.getRoot().listMaterials()[0];
    assert.equal(material.getMetallicFactor(), 0.3, `${level} prop metallic factor should be capped at 0.3`);
    assert.equal(material.getRoughnessFactor(), 0.42, `${level} should preserve roughness`);
  }
});

function solidPng(width: number, height: number, r: number, g: number, b: number): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[i] = c >>> 0;
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    let crc = 0xffffffff;
    for (const byte of body) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4); sum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1);
    for (let x = 0; x < width; x++) {
      const p = row + 1 + x * 4;
      raw[p] = r; raw[p + 1] = g; raw[p + 2] = b; raw[p + 3] = 255;
    }
  }
  return Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

test('stage command checks and stages a prop asset.json including an all-black team mask', async () => {
  const document = new Document();
  const buffer = document.createBuffer();
  const positions = document.createAccessor('pos').setType('VEC3').setArray(new Float32Array([0, 0, 0, 0.3, 0, 0, 0, 1.0, 0])).setBuffer(buffer);
  const indices = document.createAccessor('idx').setType('SCALAR').setArray(new Uint16Array([0, 1, 2])).setBuffer(buffer);
  const mesh = document.createMesh('sword').addPrimitive(document.createPrimitive().setAttribute('POSITION', positions).setIndices(indices));
  document.getRoot().setDefaultScene(document.createScene('scene').addChild(document.createNode('arming_sword').setMesh(mesh)));
  const propGlb = await new NodeIO().writeBinary(document);
  const blackMask = solidPng(4, 4, 0, 0, 0);

  const files = memoryFiles();
  const cwd = path.resolve('virtual-prop-stage');
  const stagingDir = path.join(cwd, 'art-src', 'staging', 'arming_sword');
  const metadata = {
    entity: 'arming_sword',
    class: 'prop',
    tier: 'medium',
    lodFiles: { lod0: 'arming_sword_lod0.glb', lod1: 'arming_sword_lod1.glb', lod2: 'arming_sword_lod2.glb' },
    maskFiles: { lod0: 'arming_sword_lod0_team_mask.png', lod1: 'arming_sword_lod1_team_mask.png', lod2: 'arming_sword_lod2_team_mask.png' },
  };
  files.data.set(path.join(stagingDir, 'asset.json'), JSON.stringify(metadata));
  for (const file of Object.values(metadata.lodFiles)) files.data.set(path.join(stagingDir, file), propGlb);
  for (const file of Object.values(metadata.maskFiles)) files.data.set(path.join(stagingDir, file), blackMask);

  const checkerFiles = Object.assign(files, {
    readdir: async (directory: string, _options: { withFileTypes: true }) => {
      const prefix = `${directory}${path.sep}`;
      const entries = new Map<string, boolean>();
      for (const file of files.data.keys()) {
        if (!file.startsWith(prefix)) continue;
        const [name, ...rest] = file.slice(prefix.length).split(path.sep);
        entries.set(name, rest.length > 0);
      }
      return [...entries].map(([name, isDir]) => ({ name, isDirectory: () => isDir, isFile: () => !isDir }));
    },
    stat: async (file: string) => {
      const exact = files.data.get(file);
      const isDir = [...files.data.keys()].some(existing => existing.startsWith(`${file}${path.sep}`));
      return { isDirectory: () => isDir, size: exact === undefined ? 0 : typeof exact === 'string' ? Buffer.byteLength(exact) : exact.byteLength };
    },
  });

  const manifestPath = path.join(cwd, 'public', 'models', 'pipeline', 'manifest.json');
  files.data.set(manifestPath, JSON.stringify({ version: 1, assets: { footman: 'models/pipeline/footman/asset.json' } }));

  await runArtCommand('stage', ['arming_sword'], {
    cwd,
    files,
    check: directory => checkStagedAsset(directory, { files: checkerFiles }),
  });

  const outputDir = path.join(cwd, 'public', 'models', 'pipeline', 'arming_sword');
  assert.equal(String(files.data.get(path.join(outputDir, 'asset.json'))), JSON.stringify(metadata));
  assert.deepEqual(JSON.parse(String(files.data.get(manifestPath))), {
    version: 1,
    assets: {
      footman: 'models/pipeline/footman/asset.json',
      arming_sword: 'models/pipeline/arming_sword/asset.json',
    },
  });
});

test('ruin asset class uses structure LOD budgets, 6 m target height, 1-40 m bounds, and needs no team mask', async () => {
  assert.ok(ASSET_CLASSES.includes('ruin'));
  for (const tier of ['low', 'medium', 'high'] as const) {
    assert.deepEqual(getLodTargets('ruin', tier), getLodTargets('structure', tier));
    for (const level of ['lod0', 'lod1', 'lod2'] as const) {
      assert.equal(textureSizeForClassLod('ruin', tier, level), textureSizeForClassLod('structure', tier, level));
    }
  }
  assert.equal(targetHeights.ruin, 6);
  assert.deepEqual(heightBounds.ruin, { min: 1, max: 40 });
  assert.deepEqual(clipData.requiredByClass.ruin, []);
  assert.deepEqual(clipData.optionalByClass.ruin, []);

  const ruinLod = (triangles: number, edge: number, y = 6): LodFacts => ({
    triangles,
    textureEdges: [edge],
    hasNormalMap: false,
    hasTeamMask: false,
    clips: [],
    horizontalRootTranslationClips: [],
    boneNames: [],
    bounds: { x: 4, y, z: 3 },
    meshCount: 1,
    skinnedMeshCount: 0,
    skinCount: 0,
  });
  const ruinFacts: AssetFacts = {
    entity: 'ruin_tower',
    class: 'ruin',
    tier: 'medium',
    totalBytes: 2048,
    lods: {
      lod0: ruinLod(4000, 1024, 6),
      lod1: ruinLod(1600, 512, 6),
      lod2: ruinLod(500, 256, 6),
    },
  };
  assert.deepEqual(checkAssetFacts(ruinFacts).errors, []);

  const tooShort = structuredClone(ruinFacts);
  tooShort.lods.lod0 = ruinLod(4000, 1024, 0.9);
  assert.match(checkAssetFacts(tooShort).errors.join('\n'), /height.*outside.*ruin.*1.*40/i);

  const tooTall = structuredClone(ruinFacts);
  tooTall.lods.lod0 = ruinLod(4000, 1024, 41);
  assert.match(checkAssetFacts(tooTall).errors.join('\n'), /height.*outside.*ruin.*1.*40/i);

  const document = new Document();
  const buffer = document.createBuffer();
  const positions = document.createAccessor('pos').setType('VEC3').setArray(new Float32Array([0, 0, 0, 4, 0, 0, 0, 6, 0])).setBuffer(buffer);
  const indices = document.createAccessor('idx').setType('SCALAR').setArray(new Uint16Array([0, 1, 2])).setBuffer(buffer);
  const mesh = document.createMesh('ruin').addPrimitive(document.createPrimitive().setAttribute('POSITION', positions).setIndices(indices));
  document.getRoot().setDefaultScene(document.createScene('scene').addChild(document.createNode('ruin_tower').setMesh(mesh)));
  const ruinGlb = await new NodeIO().writeBinary(document);

  const files = memoryFiles();
  const cwd = path.resolve('virtual-ruin-stage');
  const stagingDir = path.join(cwd, 'art-src', 'staging', 'ruin_tower');
  const metadata = {
    entity: 'ruin_tower',
    class: 'ruin',
    tier: 'medium',
    lodFiles: { lod0: 'ruin_tower_lod0.glb', lod1: 'ruin_tower_lod1.glb', lod2: 'ruin_tower_lod2.glb' },
  };
  files.data.set(path.join(stagingDir, 'asset.json'), JSON.stringify(metadata));
  for (const file of Object.values(metadata.lodFiles)) files.data.set(path.join(stagingDir, file), ruinGlb);

  const checkerFiles = Object.assign(files, {
    readdir: async (directory: string, _options: { withFileTypes: true }) => {
      const prefix = `${directory}${path.sep}`;
      const entries = new Map<string, boolean>();
      for (const file of files.data.keys()) {
        if (!file.startsWith(prefix)) continue;
        const [name, ...rest] = file.slice(prefix.length).split(path.sep);
        entries.set(name, rest.length > 0);
      }
      return [...entries].map(([name, isDir]) => ({ name, isDirectory: () => isDir, isFile: () => !isDir }));
    },
    stat: async (file: string) => {
      const exact = files.data.get(file);
      const isDir = [...files.data.keys()].some(existing => existing.startsWith(`${file}${path.sep}`));
      return { isDirectory: () => isDir, size: exact === undefined ? 0 : typeof exact === 'string' ? Buffer.byteLength(exact) : exact.byteLength };
    },
  });

  const manifestPath = path.join(cwd, 'public', 'models', 'pipeline', 'manifest.json');
  files.data.set(manifestPath, JSON.stringify({ version: 1, assets: {} }));

  await runArtCommand('stage', ['ruin_tower'], {
    cwd,
    files,
    check: directory => checkStagedAsset(directory, { files: checkerFiles }),
  });

  const outputDir = path.join(cwd, 'public', 'models', 'pipeline', 'ruin_tower');
  assert.equal(String(files.data.get(path.join(outputDir, 'asset.json'))), JSON.stringify(metadata));
  assert.deepEqual(JSON.parse(String(files.data.get(manifestPath))), {
    version: 1,
    assets: { ruin_tower: 'models/pipeline/ruin_tower/asset.json' },
  });
});


// ---- reference images and base plan ----

const REF_PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('ref-png')]);
const REF_JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('ref-jpg')]);

function referenceHarness(refs: Record<string, Buffer> = {}) {
  const files = memoryFiles();
  for (const [name, bytes] of Object.entries(refs)) files.data.set(path.resolve('virtual', name), bytes);
  const requests: Array<Record<string, unknown>> = [];
  let call = 0;
  const fetchMock: typeof fetch = async (_input, init) => {
    requests.push(JSON.parse(String(init?.body)));
    call++;
    return new Response(JSON.stringify({ id: `i-${call}`, steps: [{ type: 'model_output', content: [{ type: 'image', data: 'eA==' }] }] }), { status: 200 });
  };
  const deps = { cwd: 'virtual', resolvePrompt: (id: string) => resolvePromptById(id), env: { GEMINI_API_KEY: 'k' }, fetch: fetchMock, files, now: () => new Date('2026-01-01T00:00:00Z') };
  return { files, requests, deps };
}

test('reference images: 0 references keep the plain text input, 1 and 3 send image parts first and the text last', async () => {
  const none = referenceHarness();
  await runImageGeneration({ promptId: 'concept-battlefield-from-the-rts-camera', spend: true, maxUsd: 1 }, none.deps);
  assert.equal(typeof none.requests[0].input, 'string');
  assert.equal('references' in JSON.parse(String(none.files.data.get(path.join('virtual', 'art-src', 'raw', 'concept-battlefield-from-the-rts-camera.json')))), false);

  const one = referenceHarness({ 'a.png': REF_PNG });
  await runImageGeneration({ promptId: 'concept-battlefield-from-the-rts-camera', spend: true, maxUsd: 1, references: ['a.png'] }, one.deps);
  const oneInput = one.requests[0].input as Array<{ type: string; mime_type?: string; data?: string; text?: string }>;
  assert.equal(oneInput.length, 2);
  assert.deepEqual(oneInput[0], { type: 'image', mime_type: 'image/png', data: REF_PNG.toString('base64') });
  assert.equal(oneInput[1].type, 'text');
  assert.equal(oneInput[1].text, none.requests[0].input);

  const three = referenceHarness({ 'a.png': REF_PNG, 'b.jpg': REF_JPG, 'c.png': REF_PNG });
  await runImageGeneration({ promptId: 'concept-battlefield-from-the-rts-camera', spend: true, maxUsd: 1, references: ['b.jpg', 'a.png', 'c.png'] }, three.deps);
  const threeInput = three.requests[0].input as Array<{ type: string; mime_type?: string }>;
  assert.deepEqual(threeInput.map(part => part.type), ['image', 'image', 'image', 'text']);
  assert.deepEqual(threeInput.slice(0, 3).map(part => part.mime_type), ['image/jpeg', 'image/png', 'image/png']);
  const metadata = String(three.files.data.get(path.join('virtual', 'art-src', 'raw', 'concept-battlefield-from-the-rts-camera.json')));
  assert.deepEqual(JSON.parse(metadata).references, ['b.jpg', 'a.png', 'c.png']);
  assert.equal(metadata.includes('"k"'), false);
});

test('reference images are validated in a dry run without any network call', async () => {
  const harness = referenceHarness({ 'good.png': REF_PNG, 'bad.gif': Buffer.from('GIF89a') });
  const run = (references: string[]) => runImageGeneration({ promptId: 'concept-battlefield-from-the-rts-camera', references }, harness.deps);
  await assert.rejects(run(['good.png', 'missing.png']), /not found: missing\.png/);
  await assert.rejects(run(['bad.gif']), /not a PNG or JPEG: bad\.gif/);
  assert.equal((await run(['good.png'])).status, 'dry-run');
  assert.equal(harness.requests.length, 0);
});

test('at most six reference images are accepted', async () => {
  const names = ['1', '2', '3', '4', '5', '6', '7'].map(n => `${n}.png`);
  const harness = referenceHarness(Object.fromEntries(names.map(name => [name, REF_PNG])));
  await assert.rejects(runImageGeneration({ promptId: 'concept-battlefield-from-the-rts-camera', references: names }, harness.deps), /At most 6 reference images/);
  assert.equal((await runImageGeneration({ promptId: 'concept-battlefield-from-the-rts-camera', references: names.slice(0, 6) }, harness.deps)).status, 'dry-run');
});

test('--name writes to a different output name and --new-chat skips the previous interaction id', async () => {
  const harness = referenceHarness();
  const base = { promptId: 'concept-battlefield-from-the-rts-camera', spend: true, maxUsd: 1 } as const;
  await runImageGeneration(base, harness.deps);
  await runImageGeneration({ ...base, name: 'footman-two' }, harness.deps);
  await runImageGeneration({ ...base, name: 'footman-three', newChat: true }, harness.deps);
  assert.equal(harness.requests[1].previous_interaction_id, 'i-1');
  assert.equal('previous_interaction_id' in harness.requests[2], false);
  const raw = path.join('virtual', 'art-src', 'raw');
  for (const name of ['concept-battlefield-from-the-rts-camera', 'footman-two', 'footman-three']) {
    assert.ok(harness.files.data.has(path.join(raw, `${name}.png`)) && harness.files.data.has(path.join(raw, `${name}.json`)), name);
  }
  assert.equal(JSON.parse(String(harness.files.data.get(path.join(raw, 'gemini-session-concept.json')))).previous_interaction_id, 'i-3');
});

test('CLI accepts --reference repeated and comma separated, and still validates in a dry run', async () => {
  const originalLog = console.log;
  const lines: string[] = [];
  console.log = (line?: unknown) => { lines.push(String(line)); };
  try {
    await assert.rejects(runArtCommand('image', ['concept-battlefield-from-the-rts-camera', '--reference', 'nope-a.png,nope-b.png']), /not found: nope-a\.png/);
    await assert.rejects(runArtCommand('image', ['concept-battlefield-from-the-rts-camera', '--reference', 'tests/art-pipeline.test.ts', '--reference', 'nope-b.png']), /not a PNG or JPEG: tests\/art-pipeline\.test\.ts/);
    await assert.rejects(runArtCommand('image', ['concept-battlefield-from-the-rts-camera', '--reference=a.png', '--reference', 'b.png,c.png,d.png', '--reference', 'e.png,f.png,g.png']), /At most 6/);
  } finally { console.log = originalLog; }
  assert.deepEqual(lines, []);
});

function decodePlan(png: Uint8Array): { width: number; pixels: Buffer } {
  const source = Buffer.from(png);
  const width = source.readUInt32BE(16), height = source.readUInt32BE(20);
  const compressed: Buffer[] = [];
  for (let offset = 8; offset < source.length;) {
    const size = source.readUInt32BE(offset), type = source.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') compressed.push(source.subarray(offset + 8, offset + 8 + size));
    offset += 12 + size;
  }
  const raw = inflateSync(Buffer.concat(compressed));
  const pixels = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) raw.copy(pixels, y * width * 4, y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1));
  return { width, pixels };
}

test('art:plan draws the default Map territory 0 to scale with flat colours at known world points', async () => {
  const plan = renderBasePlan('default', 0, 1024);
  const { width, pixels } = decodePlan(plan.png);
  const { region, metresPerPixel } = plan.legend;
  assert.equal(width, 1024);
  const at = (x: number, z: number) => {
    const px = Math.floor((x - region.minX) / metresPerPixel), py = Math.floor((z - region.minZ) / metresPerPixel);
    const o = (py * width + px) * 4;
    return `#${[0, 1, 2].map(i => pixels[o + i].toString(16).padStart(2, '0')).join('')}`;
  };
  const hex = (meaning: string) => plan.legend.colours.find(entry => entry.meaning === meaning)!.hex;
  assert.equal(at(-240, 240), hex('Keep footprint'));
  assert.equal(at(-202.5, 240), hex('Structure Site footprint: barracks'));
  assert.equal(at(-240, 225), hex('walkable ground'));
  assert.equal(at(-300, 150), hex('unwalkable ground'));
  assert.equal(at(-150, 150), hex('walkable ground'));
  assert.equal(at(-153.6, 153.6), hex(plan.legend.colours.at(-1)!.meaning));
  assert.equal(new Set(plan.legend.colours.map(entry => entry.hex)).size, plan.legend.colours.length);
  assert.deepEqual(plan.legend.orientation.right, '+x');
  assert.deepEqual(plan.legend.orientation.down, '+z');
  assert.ok(plan.legend.region.minX <= -305 && plan.legend.region.maxX >= -125 && plan.legend.region.maxZ >= 305);
  const again = renderBasePlan('default', 0, 1024);
  assert.ok(Buffer.from(plan.png).equals(Buffer.from(again.png)));
  assert.equal(JSON.stringify(plan.legend), JSON.stringify(again.legend));
});

test('art:plan writes the PNG and its legend and rejects unknown Maps and territories', async () => {
  const files = memoryFiles();
  const result = await renderBasePlanToFile({ mapName: 'default', territory: 0, size: 64 }, { cwd: 'virtual', files });
  assert.equal(result.outputPath, path.resolve('virtual', 'art-src', 'raw', 'plan-default-t0.png'));
  assert.ok(files.data.has(result.outputPath));
  assert.equal(JSON.parse(String(files.data.get(result.legendPath))).metresPerPixel > 0, true);
  assert.throws(() => renderBasePlan('nope', 0, 64), /Unknown Map/);
  assert.throws(() => renderBasePlan('default', 9, 64), /no territory 9/);
});
