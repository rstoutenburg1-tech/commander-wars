import assert from 'node:assert/strict';
import test from 'node:test';
import { PIPELINE_ASSET_FOR_KIND, pipelineAssetForKind, pipelineClipAliases, pipelineLodIndex, pipelineTeamMaskShaderSnippet } from '../src/view/pipeline-assets.ts';
import type { PipelineAsset, RuntimeAssets } from '../src/view/asset-loader.ts';

test('only configured kinds resolve pipeline assets and missing assets fall back', () => {
  assert.deepEqual(PIPELINE_ASSET_FOR_KIND, { footman: 'footman' });
  const asset = { entity: 'footman' } as PipelineAsset;
  const assets = { pipeline: { footman: asset } } as Pick<RuntimeAssets, 'pipeline'>;
  assert.equal(pipelineAssetForKind('footman', assets), asset);
  assert.equal(pipelineAssetForKind('archer', assets), undefined);
  assert.equal(pipelineAssetForKind('footman', { pipeline: {} }), undefined);
});

test('runtime assets without a pipeline field resolve to undefined', () => {
  assert.equal(pipelineAssetForKind('footman', {}), undefined);
});

test('pipeline LOD thresholds select the nearest authored detail level', () => {
  assert.deepEqual([0, 59.9, 60, 114.9, 115, Infinity, NaN].map(pipelineLodIndex), [0, 0, 1, 1, 2, 2, 0]);
});

test('missing pipeline clips alias to locomotion and attack clips while absent death stays unavailable', () => {
  const aliases = pipelineClipAliases(['Idle', 'Running_A', '1H_Melee_Attack_Chop'], '1H_Melee_Attack_Chop');
  assert.deepEqual(aliases, {
    '2H_Melee_Attack_Slice': '1H_Melee_Attack_Chop',
    '1H_Ranged_Shoot': '1H_Melee_Attack_Chop',
    Spellcast_Shoot: '1H_Melee_Attack_Chop',
    Hit_A: 'Idle',
  });
  assert.equal('Death_A' in aliases, false);
  assert.deepEqual(pipelineClipAliases(['Idle'], 'missing-attack'), {
    Running_A: 'Idle',
    '1H_Melee_Attack_Chop': 'Idle',
    '2H_Melee_Attack_Slice': 'Idle',
    '1H_Ranged_Shoot': 'Idle',
    Spellcast_Shoot: 'Idle',
    Hit_A: 'Idle',
  });
});

test('team-mask shader snippet samples the mask after base colour and uses Rec.709 cloth shading', () => {
  const snippet = pipelineTeamMaskShaderSnippet();
  assert.ok(snippet.indexOf('#include <map_fragment>') < snippet.indexOf('texture2D(uTeamMask, vMapUv)'));
  assert.match(snippet, /dot\(diffuseColor\.rgb, vec3\(0\.2126, 0\.7152, 0\.0722\)\)/);
  assert.match(snippet, /mix\(diffuseColor\.rgb, uTeamCloth \* \(0\.25 \+ 1\.5 \* teamClothLuma\), clamp\(teamMask, 0\.0, 1\.0\)\)/);
});
