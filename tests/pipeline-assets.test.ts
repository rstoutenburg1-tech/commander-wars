import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as THREE from 'three';
import { createWorld, spawn } from '../src/game/core';
import {
  PIPELINE_ASSET_FOR_KIND,
  PIPELINE_LOD_DISTANCES,
  parsePipelineAttachments,
  pipelineAssetForKind,
  pipelineAttachmentTransform,
  pipelineClipAliases,
  pipelineLodIndex,
  pipelineTeamMaskShaderSnippet,
  resolvePipelineAttachments,
} from '../src/view/pipeline-assets.ts';
import type { PipelineAsset, RuntimeAssets } from '../src/view/asset-loader.ts';
import { PipelineBodyLod, createAssetTroop } from '../src/view/cartoon-models.ts';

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

test('parsePipelineAttachments validates schema and drops invalid entries without throwing', () => {
  assert.deepEqual(parsePipelineAttachments(null), {});
  assert.deepEqual(parsePipelineAttachments('bad'), {});
  assert.deepEqual(parsePipelineAttachments({ version: 2, attachments: {} }), {});
  assert.deepEqual(parsePipelineAttachments({ version: 1, attachments: [] }), {});

  const parsed = parsePipelineAttachments({
    version: 1,
    attachments: {
      footman: [
        { prop: 'arming_sword', bone: 'mixamorig:RightHand', position: [0, 0.09, 0.03], rotationDeg: [0, 0, -90], length: 0.95 },
        { prop: '../bad', bone: 'mixamorig:RightHand', position: [0, 0, 0], rotationDeg: [0, 0, 0], length: 1 },
        { prop: 'shield_round', bone: '   ', position: [0, 0, 0], rotationDeg: [0, 0, 0], length: 1 },
        { prop: 'shield_round', bone: 'mixamorig:LeftForeArm', position: [0, NaN, 0], rotationDeg: [0, 0, 0], length: 1 },
        { prop: 'shield_round', bone: 'mixamorig:LeftForeArm', position: [0, 0], rotationDeg: [0, 0, 0], length: 1 },
        { prop: 'shield_round', bone: 'mixamorig:LeftForeArm', position: [0, 0, 0], rotationDeg: [0, 0, Infinity], length: 1 },
        { prop: 'shield_round', bone: 'mixamorig:LeftForeArm', position: [0, 0, 0], rotationDeg: [0, 0, 0], length: 0 },
        'not-an-object',
      ],
      'invalid/entity': [
        { prop: 'arming_sword', bone: 'mixamorig:RightHand', position: [0, 0, 0], rotationDeg: [0, 0, 0], length: 1 },
      ],
      empty_entity: 'not-an-array',
    },
  });

  assert.deepEqual(parsed, {
    footman: [
      { prop: 'arming_sword', bone: 'mixamorig:RightHand', position: [0, 0.09, 0.03], rotationDeg: [0, 0, -90], length: 0.95 },
    ],
  });
});

test('committed public/models/pipeline/attachments.json parses cleanly', () => {
  const raw = JSON.parse(readFileSync(path.resolve('public', 'models', 'pipeline', 'attachments.json'), 'utf8'));
  const parsed = parsePipelineAttachments(raw);
  assert.equal(parsed.footman?.length, 2);
  assert.deepEqual(parsed.footman?.map(item => item.prop), ['arming_sword', 'shield_round']);
});

test('resolvePipelineAttachments matches loaded props and silently skips missing props', () => {
  const sword = { entity: 'arming_sword' } as PipelineAsset;
  const resolved = resolvePipelineAttachments('footman', {
    pipeline: { arming_sword: sword },
    pipelineAttachments: {
      footman: [
        { prop: 'arming_sword', bone: 'mixamorig:RightHand', position: [0, 0.09, 0.03], rotationDeg: [0, 0, -90], length: 0.95 },
        { prop: 'shield_round', bone: 'mixamorig:LeftForeArm', position: [0.06, 0.12, 0], rotationDeg: [0, 0, 0], length: 0.95 },
      ],
    },
  });
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].prop, sword);
  assert.equal(resolved[0].attachment.prop, 'arming_sword');
  assert.deepEqual(resolvePipelineAttachments('footman', {}), []);
});

test('pipelineAttachmentTransform converts world metres and Euler degrees into bone local space', () => {
  const transform = pipelineAttachmentTransform(
    { position: [0, 0.09, 0.03], rotationDeg: [0, 0, -90], length: 0.95 },
    [0.33, 2.0, 0.276],
    0.02,
  );
  assert.ok(transform);
  assert.ok(Math.abs(transform.position[0] - 0) < 1e-9);
  assert.ok(Math.abs(transform.position[1] - 4.5) < 1e-9);
  assert.ok(Math.abs(transform.position[2] - 1.5) < 1e-9);
  assert.ok(Math.abs(transform.rotationRad[0] - 0) < 1e-9);
  assert.ok(Math.abs(transform.rotationRad[1] - 0) < 1e-9);
  assert.ok(Math.abs(transform.rotationRad[2] - -Math.PI / 2) < 1e-9);
  // 0.95 / 2.0 / 0.02 = 23.75
  assert.ok(Math.abs(transform.scale - 23.75) < 1e-9);

  assert.equal(pipelineAttachmentTransform({ position: [0, 0, 0], rotationDeg: [0, 0, 0], length: 1 }, [0, 0, 0], 1), undefined);
  assert.equal(pipelineAttachmentTransform({ position: [0, 0, 0], rotationDeg: [0, 0, 0], length: 1 }, [1, 1, 1], 0), undefined);
  assert.equal(pipelineAttachmentTransform({ position: [0, 0, 0], rotationDeg: [0, 0, 0], length: 0 }, [1, 1, 1], 1), undefined);
});

function syntheticCharacterPipelineAsset(entity: string, armatureScale: number): PipelineAsset {
  const makeLod = (): THREE.Group => {
    const group = new THREE.Group();
    const armature = new THREE.Group();
    armature.name = 'Armature';
    armature.scale.setScalar(armatureScale);
    const hips = new THREE.Bone();
    hips.name = 'mixamorigHips';
    const rightHand = new THREE.Bone();
    rightHand.name = 'mixamorigRightHand';
    rightHand.position.set(0, 1 / armatureScale, 0);
    const leftForeArm = new THREE.Bone();
    leftForeArm.name = 'mixamorigLeftForeArm';
    leftForeArm.position.set(0.3 / armatureScale, 1.2 / armatureScale, 0);
    hips.add(rightHand, leftForeArm);
    armature.add(hips);
    group.add(armature);

    const geometry = new THREE.BoxGeometry(0.6, 2.0, 0.4);
    const vertexCount = geometry.attributes.position.count;
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(vertexCount * 4), 4));
    const weights = new Float32Array(vertexCount * 4);
    for (let i = 0; i < vertexCount; i++) weights[i * 4] = 1;
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
    group.add(mesh);
    group.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton([hips, rightHand, leftForeArm]));
    return group;
  };
  return {
    entity,
    attackClip: '1H_Melee_Attack_Chop',
    lods: [makeLod(), makeLod(), makeLod()],
    masks: [new THREE.Texture(), new THREE.Texture(), new THREE.Texture()],
    animations: [],
  };
}

function syntheticPropPipelineAsset(entity: string, extent: [number, number, number]): { asset: PipelineAsset; materials: THREE.MeshStandardMaterial[] } {
  const materials: THREE.MeshStandardMaterial[] = [];
  const makeLod = (): THREE.Group => {
    const group = new THREE.Group();
    const material = new THREE.MeshStandardMaterial();
    materials.push(material);
    group.add(new THREE.Mesh(new THREE.BoxGeometry(...extent), material));
    return group;
  };
  return {
    asset: {
      entity,
      lods: [makeLod(), makeLod(), makeLod()],
      masks: [new THREE.Texture(), new THREE.Texture(), new THREE.Texture()],
      animations: [],
    },
    materials,
  };
}

test('createAssetTroop attaches prop LODs to sanitized bones with scaled offsets, cloned tinted materials, and body-only grounding', () => {
  const world = createWorld();
  const footmanUnit = spawn(world, 0, 'footman', { x: 0, z: 0 });
  const footmanAsset = syntheticCharacterPipelineAsset('footman', 0.02);
  const { asset: swordAsset, materials: swordSourceMaterials } = syntheticPropPipelineAsset('arming_sword', [0.33, 1.0, 0.276]);
  const { asset: shieldAsset } = syntheticPropPipelineAsset('shield_round', [0.327, 0.998, 1.0]);

  const assets: RuntimeAssets = {
    characters: {},
    buildings: {},
    gates: {},
    nature: [],
    animations: [],
    teamUvRegions: {},
    characterTeamMeshes: {},
    horse: new THREE.Group(),
    horseAnimations: [],
    pipeline: {
      footman: footmanAsset,
      arming_sword: swordAsset,
      shield_round: shieldAsset,
    },
    pipelineAttachments: {
      footman: [
        { prop: 'arming_sword', bone: 'mixamorig:RightHand', position: [0, 0.09, 0.03], rotationDeg: [0, 0, -90], length: 0.95 },
        { prop: 'shield_round', bone: 'mixamorig:LeftForeArm', position: [0.06, 0.12, 0], rotationDeg: [0, 0, 0], length: 0.95 },
        { prop: 'missing_prop', bone: 'mixamorig:RightHand', position: [0, 0, 0], rotationDeg: [0, 0, 0], length: 1 },
        { prop: 'arming_sword', bone: 'mixamorig:MissingBone', position: [0, 0, 0], rotationDeg: [0, 0, 0], length: 1 },
      ],
    },
  };

  const rig = createAssetTroop(assets, footmanUnit);
  // BoxGeometry(0.6, 2.0, 0.4) centered at 0 has min.y = -1.0, so grounding lifts root.position.y to +1.0
  // regardless of attached sword/shield bounds.
  assert.ok(Math.abs(rig.root.position.y - 1.0) < 1e-6);

  rig.root.updateMatrixWorld(true);
  const rightHand = rig.root.getObjectByName('mixamorigRightHand') as THREE.Bone;
  const leftForeArm = rig.root.getObjectByName('mixamorigLeftForeArm') as THREE.Bone;
  assert.ok(rightHand && leftForeArm);
  assert.equal(rightHand.children.length, 1);
  assert.equal(leftForeArm.children.length, 1);

  const swordLod = rightHand.children[0] as THREE.LOD;
  assert.ok(swordLod instanceof THREE.LOD);
  assert.deepEqual(swordLod.levels.map(level => level.distance), [...PIPELINE_LOD_DISTANCES]);

  const worldScale = new THREE.Vector3();
  swordLod.getWorldScale(worldScale);
  assert.ok(Math.abs(worldScale.x - 0.95) < 1e-6);
  assert.ok(Math.abs(worldScale.y - 0.95) < 1e-6);
  assert.ok(Math.abs(worldScale.z - 0.95) < 1e-6);

  const boneWorldPos = new THREE.Vector3();
  const swordWorldPos = new THREE.Vector3();
  rightHand.getWorldPosition(boneWorldPos);
  swordLod.getWorldPosition(swordWorldPos);
  assert.ok(Math.abs((swordWorldPos.y - boneWorldPos.y) - 0.09) < 1e-6);
  assert.ok(Math.abs((swordWorldPos.z - boneWorldPos.z) - 0.03) < 1e-6);

  let propMeshCount = 0;
  let propSkinnedCount = 0;
  for (const [index, level] of swordLod.levels.entries()) {
    level.object.traverse(object => {
      if (object instanceof THREE.SkinnedMesh) propSkinnedCount++;
      if (object instanceof THREE.Mesh) {
        propMeshCount++;
        const material = object.material as THREE.MeshStandardMaterial;
        assert.notEqual(material, swordSourceMaterials[index]);
        assert.equal(material.userData.ownedRuntimeMaterial, true);
        assert.match(material.customProgramCacheKey(), /pipeline-team-mask-v1/);
      }
    });
  }
  assert.equal(propMeshCount, 3);
  assert.equal(propSkinnedCount, 0);

  const bodyLod = rig.root.children.find((child): child is PipelineBodyLod => child instanceof PipelineBodyLod);
  assert.ok(bodyLod);
  assert.equal(bodyLod.autoUpdate, true);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
  camera.position.set(0, rig.root.position.y, 80);
  camera.updateMatrixWorld(true);
  rig.root.updateMatrixWorld(true);
  bodyLod.update(camera);

  const skinnedMeshes: THREE.SkinnedMesh[] = [];
  rig.root.traverse(object => {
    if (object instanceof THREE.SkinnedMesh) skinnedMeshes.push(object);
  });
  assert.equal(skinnedMeshes.length, 3);
  assert.deepEqual(skinnedMeshes.map(mesh => mesh.visible), [false, true, false]);

  const shieldLod = leftForeArm.children[0] as THREE.LOD;
  for (const propLod of [swordLod, shieldLod]) {
    propLod.update(camera);
    for (let node: THREE.Object3D | null = propLod; node; node = node.parent) {
      assert.equal(node.visible, true);
      if (node === rig.root) break;
    }
  }
});
