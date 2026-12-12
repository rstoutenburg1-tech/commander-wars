import assert from 'node:assert/strict';
import path from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';
import test from 'node:test';
import { Document, NodeIO } from '@gltf-transform/core';
import { runImageGeneration } from '../scripts/art/gemini.ts';
import { appendLedgerRecord, type ArtFileSystem } from '../scripts/art/spend.ts';
import { splitFourColumnPng, splitTurnaroundSheet } from '../scripts/art/png.ts';
import { runTripoModel } from '../scripts/art/tripo.ts';
import { getLodTargets } from '../scripts/art/lod.ts';
import { checkAssetFacts, checkStagedAsset, inspectGlb, type AssetFacts, type LodFacts } from '../scripts/art/checker.ts';
import clipData from '../scripts/art/data/clips.json' with { type: 'json' };
import skeletonData from '../scripts/art/data/skeleton-mixamo.json' with { type: 'json' };
import { loadSimplifier, processAsset } from '../scripts/art/process.ts';
import { runArtCommand } from '../scripts/art/cli.ts';
import { resolvePromptById } from '../scripts/art/prompts.ts';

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
  assert.ok(clipData.allowedClips.includes('Death'));
  assert.deepEqual(clipData.requiredByClass.troop, ['Idle', 'Running_A', 'Hit_A', 'Death_A']);
  assert.equal(clipData.tripoPresetToClip.horse_death, 'Death');
  assert.deepEqual(Object.keys(clipData.requiredByClass).sort(), ['golem', 'hero', 'keep', 'knight', 'structure', 'troop']);
  assert.deepEqual(Object.keys(clipData.optionalByClass).sort(), ['golem', 'hero', 'keep', 'knight', 'structure', 'troop']);
  assert.equal(clipData.requiredByClass.knight.includes('Walk'), false);
  assert.equal(clipData.requiredByClass.golem.includes('Stomp_Walk'), false);
  for (const assetClass of Object.keys(clipData.requiredByClass) as Array<keyof typeof clipData.requiredByClass>) {
    for (const clip of clipData.requiredByClass[assetClass]) assert.equal(clipData.optionalClips.includes(clip), false, `${assetClass}/${clip} must not make a §10 clip required`);
  }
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

function makeFourColumnPng(): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(8, 0); header.writeUInt32BE(1, 4);
  header[8] = 8; header[9] = 6;
  const row = Buffer.alloc(1 + 8 * 4);
  const colours = [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [255, 255, 0, 255]];
  for (let x = 0; x < 8; x++) Buffer.from(colours[Math.floor(x / 2)]).copy(row, 1 + x * 4);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header), pngChunk('IDAT', deflateSync(row)), pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function decodedFirstPixel(png: Uint8Array): number[] {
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
  assert.deepEqual([width, height, bitDepth, colourType], [2, 1, 8, 6]);
  return [...inflateSync(Buffer.concat(chunks)).subarray(1, 5)];
}

test('four-column turnaround sheets split to aligned front, left, back and right PNGs', () => {
  const views = splitFourColumnPng(makeFourColumnPng());
  assert.deepEqual(Object.keys(views), ['front', 'left', 'back', 'right']);
  assert.deepEqual(Object.values(views).map(decodedFirstPixel), [
    [255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [255, 255, 0, 255],
  ]);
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

test('Tripo stops before paid rigging when free rig-check says the model is not riggable', async () => {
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
      if (url.endsWith('/tasks/model')) return new Response(JSON.stringify({ code: 0, data: { status: 'success', output: { model_url: 'https://cdn.example/model.glb' }, cost_amount: 0.2 } }));
      if (url.endsWith('/rig-check')) return new Response(JSON.stringify({ code: 0, data: { status: 'success', is_riggable: false, reason: 'not riggable' } }));
      throw new Error(`unexpected ${url}`);
    }, sleep: async () => undefined,
  }), /rig-check.*not riggable/i);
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
      if (url.endsWith('/rig-check')) return new Response(JSON.stringify({ code: 0, data: { status: 'success', is_riggable: true } }));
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
    if (url.endsWith('/rig-check')) return new Response(JSON.stringify({ code: 0, data: { status: 'success' } }));
    if (url.endsWith('/animations/rig')) return new Response(JSON.stringify({ code: 0, data: { task_id: 'rig' } }));
    if (url.endsWith('/tasks/rig')) return new Response(JSON.stringify({ code: 0, data: { status: 'success', output: { model_url: 'https://cdn.example/rig.glb' }, cost_amount: 0.25 } }));
    if (url.endsWith('/animations/retarget')) return new Response(JSON.stringify({ code: 0, data: { task_id: 'retarget' } }));
    if (url.endsWith('/tasks/retarget')) return new Response(JSON.stringify({ code: 0, data: { status: 'success', output: { model_url: 'https://cdn.example/animated.glb' }, cost_amount: 0.2 } }));
    if (url.startsWith('https://cdn.example/')) return new Response(Buffer.from('final-glb'));
    throw new Error(`unexpected URL ${url}`);
  };
  const viewDirectory = path.join('virtual', 'art-src', 'raw', 'footman', 'views');
  for (const view of ['front', 'left', 'back', 'right']) files.data.set(path.join(viewDirectory, `${view}.png`), Buffer.from('view'));
  await runTripoModel({ entity: 'footman', spend: true, maxUsd: 1, rig: true, animations: ['walk', 'melee_attack_chop'], faceLimit: 12000, smartLowPoly: false }, {
    cwd: 'virtual', env: { TRIPO_API_KEY: 'secret-test-key' }, files, fetch: fetchMock,
    sleep: async () => undefined,
  });
  const retarget = JSON.parse(String(calls.find(call => call.url.endsWith('/animations/retarget'))!.body));
  assert.deepEqual(retarget, { input: 'rig', animations: ['walk', 'melee_attack_chop'], animate_in_place: true, out_format: 'glb' });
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

test('LOD targets use the class and tier triangle budgets and reproduce troop reference values', () => {
  assert.deepEqual(getLodTargets('troop', 'low'), { lod0: 1500, lod1: 800, lod2: 300 });
  assert.deepEqual(getLodTargets('troop', 'medium'), { lod0: 3000, lod1: 1200, lod2: 400 });
  assert.deepEqual(getLodTargets('troop', 'high'), { lod0: 5000, lod1: 2000, lod2: 600 });
  assert.deepEqual(getLodTargets('keep', 'medium'), { lod0: 8000, lod1: 3200, lod2: 1050 });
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
  const primitive = document.createPrimitive().setAttribute('POSITION', positions).setIndices(indices);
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
  const result = await processAsset({ entity: 'footman', class: 'troop', tier: 'low', inputPath: 'source.glb' }, {
    cwd: process.cwd(), files, now: () => new Date('2026-12-12T14:00:00.000Z'),
    spawn: async (_command, args) => {
      blenderCalls.push(args);
      const separator = args.indexOf('--');
      const intermediate = args[separator + 1], output = args[separator + 2], mask = args[separator + 3];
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
    const count = parsed.getRoot().listMeshes().flatMap(mesh => mesh.listPrimitives()).reduce((sum, item) => sum + Math.floor((item.getIndices()?.getCount() ?? item.getAttribute('POSITION')?.getCount() ?? 0) / 3), 0);
    lodTriangles.push(count);
  }
  assert.ok(lodTriangles[0] <= 1500 && lodTriangles[1] <= 800 && lodTriangles[2] <= 300, `LOD triangle counts: ${lodTriangles.join('/')}`);
  assert.ok(lodTriangles[0] > lodTriangles[1] && lodTriangles[1] > lodTriangles[2]);
});

test('meshoptimizer fallback resolves from the installed package store and fails clearly when absent', async () => {
  const simplifier = await loadSimplifier(process.cwd()) as { ready?: Promise<unknown> };
  assert.ok(simplifier);
  await assert.rejects(loadSimplifier(path.join(process.cwd(), 'missing-dependencies')), /meshoptimizer.*devDependency/i);
});

function validLodFacts(): Record<'lod0' | 'lod1' | 'lod2', LodFacts> {
  return {
    lod0: { triangles: 1, textureEdges: [256], hasNormalMap: false, hasTeamMask: true, clips: [...clipData.allowedClips], rootTranslationClips: [], boneNames: [...skeletonData.bones], bounds: { x: 0.7, y: 1.8, z: 0.4 } },
    lod1: { triangles: 1, textureEdges: [256], hasNormalMap: false, hasTeamMask: true, clips: [...clipData.allowedClips], rootTranslationClips: [], boneNames: [...skeletonData.bones] },
    lod2: { triangles: 1, textureEdges: [256], hasNormalMap: false, hasTeamMask: true, clips: [...clipData.allowedClips], rootTranslationClips: [], boneNames: [...skeletonData.bones] },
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

test('checker enforces all six class budgets at every tier and for all three LODs', () => {
  const classes = ['troop', 'hero', 'knight', 'golem', 'structure', 'keep'] as const;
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
  lods.lod0.textureEdges = [512]; lods.lod0.hasNormalMap = true;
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
  await assert.rejects(runArtCommand('image', ['turnaround-footman', '--image-size', '8K']), /image-size.*1K.*2K.*4K/i);
});

test('checker rejects root translation and Mixamo skeleton name mismatches', () => {
  const translated = validLodFacts(); translated.lod0.rootTranslationClips = ['Running_A'];
  assert.match(checkAssetFacts(validAssetFacts({ lods: translated })).errors.join('\n'), /root translation.*Running_A/i);
  const wrongSkeleton = validLodFacts(); wrongSkeleton.lod0.boneNames.pop();
  assert.match(checkAssetFacts(validAssetFacts({ lods: wrongSkeleton })).errors.join('\n'), /skeleton.*mixamo/i);
});

test('checker requires a team mask and rejects a staged total above 30 MB', () => {
  const missingMask = validLodFacts(); missingMask.lod1.hasTeamMask = false;
  assert.match(checkAssetFacts(validAssetFacts({ lods: missingMask })).errors.join('\n'), /team.colou?r mask.*lod1/i);
  assert.match(checkAssetFacts(validAssetFacts({ totalBytes: 30_000_001 })).errors.join('\n'), /30 ?MB/i);
});

