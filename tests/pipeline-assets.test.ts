import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as THREE from 'three';
import { createWorld, spawn } from '../src/game/core';
import { STRUCTURES, type StructureId } from '../src/game/structures';
import {
  PIPELINE_ASSET_FOR_KIND,
  PIPELINE_ASSET_FOR_STRUCTURE,
  gateFitWidth,
  PIPELINE_GATE_OPEN_ASSET,
  PIPELINE_GATE_STAGES,
  PIPELINE_KEEP_STAGES,
  PIPELINE_LOD_DISTANCES,
  PIPELINE_SCAFFOLDING_ASSET,
  parsePipelineAttachments,
  parsePipelineClipTimings,
  pipelineAssetForKind,
  pipelineAssetForStructure,
  pipelineAttachmentTransform,
  pipelineClipAliases,
  pipelineKeepFitWidth,
  pipelineLodIndex,
  pipelineStaticFitTransform,
  pipelineStructureFitWidth,
  pipelineTeamMaskShaderSnippet,
  resolvePipelineAttachments,
  retimePipelineClip,
  trimAnimationClip,
  warpAnimationClip,
} from '../src/view/pipeline-assets.ts';
import type { PipelineAsset, RuntimeAssets } from '../src/view/asset-loader.ts';
import {
  PIPELINE_RIDER_OFFSET,
  PIPELINE_RIDER_POSE,
  PipelineBodyLod,
  createAssetTroop,
  createCavalry,
  createPipelineGate,
  createPipelineKeep,
  createPipelineStatic,
  createPipelineStructure,
  poseCavalryRider,
  setPipelineStructureStage,
} from '../src/view/cartoon-models.ts';
import { meleeAnimationTiming } from '../src/view/graphics.ts';
import { NEUTRAL_STEEL, TEAM_HEXES, teamClothColor, teamHex } from '../src/view/team-palette.ts';

test('only configured kinds resolve pipeline assets and missing assets fall back', () => {
  assert.deepEqual(PIPELINE_ASSET_FOR_KIND, {
    footman: 'footman',
    archer: 'crossbowman',
    musketeer: 'musketeer',
    hero: 'warlord',
    knight: 'knight_rider',
  });
  const footmanAsset = { entity: 'footman' } as PipelineAsset;
  const crossbowmanAsset = { entity: 'crossbowman' } as PipelineAsset;
  const musketeerAsset = { entity: 'musketeer' } as PipelineAsset;
  const warlordAsset = { entity: 'warlord' } as PipelineAsset;
  const knightRiderAsset = { entity: 'knight_rider' } as PipelineAsset;
  const assets = {
    pipeline: {
      footman: footmanAsset,
      crossbowman: crossbowmanAsset,
      musketeer: musketeerAsset,
      warlord: warlordAsset,
      knight_rider: knightRiderAsset,
    },
  } as Pick<RuntimeAssets, 'pipeline'>;
  assert.equal(pipelineAssetForKind('footman', assets), footmanAsset);
  assert.equal(pipelineAssetForKind('archer', assets), crossbowmanAsset);
  assert.equal(pipelineAssetForKind('musketeer', assets), musketeerAsset);
  assert.equal(pipelineAssetForKind('hero', assets), warlordAsset);
  assert.equal(pipelineAssetForKind('knight', assets), knightRiderAsset);
  assert.equal(pipelineAssetForKind('boss', assets), undefined);
  assert.equal(pipelineAssetForKind('footman', { pipeline: {} }), undefined);
  assert.equal(pipelineAssetForKind('archer', { pipeline: {} }), undefined);
  assert.equal(pipelineAssetForKind('knight', { pipeline: {} }), undefined);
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
  const swordMaterialsByLod: THREE.Material[] = [];
  for (const [index, level] of swordLod.levels.entries()) {
    level.object.traverse(object => {
      if (object instanceof THREE.SkinnedMesh) propSkinnedCount++;
      if (object instanceof THREE.Mesh) {
        propMeshCount++;
        const material = object.material as THREE.MeshStandardMaterial;
        assert.notEqual(material, swordSourceMaterials[index]);
        assert.equal(material.userData.sharedRuntimeMaterial, true);
        assert.notEqual(material.userData.ownedRuntimeMaterial, true);
        assert.equal(object.userData.instanceProxy, true);
        assert.match(material.customProgramCacheKey(), /pipeline-team-mask-v1/);
        swordMaterialsByLod[index] = material;
      }
    });
  }
  assert.equal(propMeshCount, 3);
  assert.equal(propSkinnedCount, 0);

  const sameTeamFootman = spawn(world, 0, 'footman', { x: 2, z: 0 });
  const otherTeamFootman = spawn(world, 1, 'footman', { x: 4, z: 0 });
  const sameTeamRig = createAssetTroop(assets, sameTeamFootman);
  const otherTeamRig = createAssetTroop(assets, otherTeamFootman);
  const sameTeamSwordLod = sameTeamRig.root.getObjectByName('mixamorigRightHand')!.children[0] as THREE.LOD;
  const otherTeamSwordLod = otherTeamRig.root.getObjectByName('mixamorigRightHand')!.children[0] as THREE.LOD;
  for (const [index, level] of sameTeamSwordLod.levels.entries()) {
    level.object.traverse(object => {
      if (object instanceof THREE.Mesh) assert.equal(object.material, swordMaterialsByLod[index]);
    });
  }
  for (const [index, level] of otherTeamSwordLod.levels.entries()) {
    level.object.traverse(object => {
      if (object instanceof THREE.Mesh) assert.notEqual(object.material, swordMaterialsByLod[index]);
    });
  }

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
  const expectedCloth = new THREE.Color(teamClothColor(footmanUnit.team));
  for (const [index, mesh] of skinnedMeshes.entries()) {
    assert.equal(mesh.userData.instanceProxy, true);
    assert.equal(mesh.userData.proxyBatchKey, `footman|lod${index}`);
    assert.ok(mesh.userData.proxyTeamCloth instanceof THREE.Color);
    assert.equal(mesh.userData.proxyTeamCloth.getHexString(), expectedCloth.getHexString());
    assert.equal(mesh.userData.proxyLod, bodyLod);
  }

  const shieldLod = leftForeArm.children[0] as THREE.LOD;
  for (const propLod of [swordLod, shieldLod]) {
    propLod.update(camera);
    for (let node: THREE.Object3D | null = propLod; node; node = node.parent) {
      assert.equal(node.visible, true);
      if (node === rig.root) break;
    }
  }
});

test('parsePipelineClipTimings validates schema and rejects malformed entries without throwing', () => {
  assert.deepEqual(parsePipelineClipTimings(null), {});
  assert.deepEqual(parsePipelineClipTimings('bad'), {});
  assert.deepEqual(parsePipelineClipTimings({ version: 2, clips: {} }), {});
  assert.deepEqual(parsePipelineClipTimings({ version: 1, clips: [] }), {});

  const parsed = parsePipelineClipTimings({
    version: 1,
    clips: {
      footman: {
        '1H_Melee_Attack_Chop': { start: 0.75, contact: 2.125, end: 3.5 },
        bad_negative_start: { start: -0.1, end: 1.0 },
        bad_end_le_start: { start: 1.5, end: 1.5 },
        bad_end_lt_start: { start: 2.0, end: 1.0 },
        bad_nan: { start: 0, end: NaN },
        bad_contact_at_start: { start: 0.5, contact: 0.5, end: 2.0 },
        bad_contact_at_end: { start: 0.5, contact: 2.0, end: 2.0 },
        bad_contact_outside: { start: 0.5, contact: 2.5, end: 2.0 },
        bad_contact_type: { start: 0.5, contact: null, end: 2.0 },
        '   ': { start: 0, end: 1 },
        not_an_object: 'nope',
      },
      crossbowman: {
        '1H_Ranged_Shoot': { start: 0, end: 1.6 },
      },
      '../bad': {
        Idle: { start: 0, end: 1 },
      },
      empty_entity: [],
    },
  });

  assert.deepEqual(parsed, {
    footman: {
      '1H_Melee_Attack_Chop': { start: 0.75, contact: 2.125, end: 3.5 },
    },
    crossbowman: {
      '1H_Ranged_Shoot': { start: 0, end: 1.6 },
    },
  });
});

test('committed public/models/pipeline/clip-timing.json parses cleanly', () => {
  const raw = JSON.parse(readFileSync(path.resolve('public', 'models', 'pipeline', 'clip-timing.json'), 'utf8'));
  const parsed = parsePipelineClipTimings(raw);
  assert.deepEqual(parsed.footman?.['1H_Melee_Attack_Chop'], { start: 0.75, contact: 2.125, end: 3.5 });
  assert.deepEqual(parsed.warlord?.['1H_Melee_Attack_Chop'], { start: 0.75, contact: 2.125, end: 3.5 });
  assert.deepEqual(parsed.knight_rider?.['1H_Melee_Attack_Chop'], { start: 0.75, contact: 2.125, end: 3.5 });
  assert.deepEqual(parsed.crossbowman?.['1H_Ranged_Shoot'], { start: 0, end: 1.6 });
  assert.deepEqual(parsed.musketeer?.['1H_Ranged_Shoot'], { start: 0, end: 1.6 });
});

test('trimAnimationClip drops outside keys, interpolates boundary poses, and shifts start to 0', () => {
  const q0 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0);
  const q1 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  const q2 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
  const posTrack = new THREE.VectorKeyframeTrack(
    'bone.position',
    [0, 1, 2, 3],
    [0, 0, 0, 10, 0, 0, 20, 0, 0, 30, 0, 0],
  );
  const rotTrack = new THREE.QuaternionKeyframeTrack(
    'bone.quaternion',
    [0, 1, 2],
    [q0.x, q0.y, q0.z, q0.w, q1.x, q1.y, q1.z, q1.w, q2.x, q2.y, q2.z, q2.w],
  );
  const clip = new THREE.AnimationClip('TestAttack', 3, [posTrack, rotTrack]);

  const trimmed = trimAnimationClip(clip, 0.5, 2.5);
  assert.equal(trimmed.name, 'TestAttack');
  assert.ok(Math.abs(trimmed.duration - 2.0) < 1e-6);

  const trimmedPos = trimmed.tracks[0];
  assert.deepEqual(Array.from(trimmedPos.times), [0, 0.5, 1.5, 2.0]);
  assert.deepEqual(Array.from(trimmedPos.values), [
    5, 0, 0,
    10, 0, 0,
    20, 0, 0,
    25, 0, 0,
  ]);

  const trimmedRot = trimmed.tracks[1];
  assert.deepEqual(Array.from(trimmedRot.times), [0, 0.5, 1.5, 2.0]);
  const expectedStartQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 4);
  const actualStartQ = new THREE.Quaternion(
    trimmedRot.values[0],
    trimmedRot.values[1],
    trimmedRot.values[2],
    trimmedRot.values[3],
  );
  assert.ok(Math.abs(actualStartQ.dot(expectedStartQ)) > 0.99999);
  const actualEndQ = new THREE.Quaternion(
    trimmedRot.values[12],
    trimmedRot.values[13],
    trimmedRot.values[14],
    trimmedRot.values[15],
  );
  assert.ok(Math.abs(actualEndQ.dot(q2)) > 0.99999);

  // Source clip remains unmutated.
  assert.deepEqual(Array.from(posTrack.times), [0, 1, 2, 3]);
  assert.equal(clip.duration, 3);
});

test('warpAnimationClip applies a piecewise-linear time map around contact', () => {
  // Keys straddle sourceContact (1.5): evaluate at targetContact must still equal source pose at 1.5.
  const posTrack = new THREE.VectorKeyframeTrack(
    'bone.position',
    [0, 1, 2, 3],
    [0, 0, 0, 10, 0, 0, 20, 0, 0, 30, 0, 0],
  );
  const clip = new THREE.AnimationClip('1H_Melee_Attack_Chop', 3, [posTrack]);
  const warped = warpAnimationClip(clip, 1.5, 0.6, 1.8);

  assert.ok(Math.abs(warped.duration - 1.8) < 1e-6);
  const warpedPos = warped.tracks[0];
  const expectedTimes = [0, 0.4, 0.6, 1.0, 1.8];
  assert.equal(warpedPos.times.length, expectedTimes.length);
  for (let i = 0; i < expectedTimes.length; i++) {
    assert.ok(Math.abs(warpedPos.times[i] - expectedTimes[i]) < 1e-6, `time[${i}]=${warpedPos.times[i]}`);
  }
  const interpolant = warpedPos.createInterpolant();
  const poseAtContact = interpolant.evaluate(0.6);
  assert.ok(Math.abs(poseAtContact[0] - 15) < 1e-5);
  const poseAtEnd = interpolant.evaluate(1.8);
  assert.ok(Math.abs(poseAtEnd[0] - 30) < 1e-5);
});

test('retimePipelineClip trims, optionally warps, and caches shared clips per (entity, clip, target timing)', () => {
  const sourceClip = new THREE.AnimationClip('1H_Melee_Attack_Chop', 3.5, [
    new THREE.VectorKeyframeTrack('bone.position', [0, 0.75, 2.125, 3.5], [0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0]),
  ]);
  const timing = { start: 0.75, contact: 2.125, end: 3.5 };
  const target1H = { contactTime: 20 / 30, duration: 32 / 30 };
  const target2H = { contactTime: 12 / 30, duration: 33 / 30 };

  assert.equal(retimePipelineClip('footman', sourceClip, undefined, target1H), sourceClip);

  const trimmedOnly = retimePipelineClip('footman', sourceClip, { start: 0.75, end: 3.5 }, target1H);
  assert.ok(Math.abs(trimmedOnly.duration - 2.75) < 1e-6);

  const warped1 = retimePipelineClip('footman', sourceClip, timing, target1H);
  const warped2 = retimePipelineClip('footman', sourceClip, timing, target1H);
  const warpedKnight = retimePipelineClip('knight_rider', sourceClip, timing, target2H);
  assert.equal(warped1, warped2);
  assert.notEqual(warped1, warpedKnight);
  assert.ok(Math.abs(warped1.duration - target1H.duration) < 1e-6);
  assert.ok(Math.abs(warpedKnight.duration - target2H.duration) < 1e-6);
  const contactSample = warpedKnight.tracks[0].createInterpolant().evaluate(target2H.contactTime);
  assert.ok(Math.abs(contactSample[0] - 2) < 1e-5);
});

function syntheticCharacterWithClip(entity: string, attackClipName: string, clipDuration = 3.5): PipelineAsset {
  const base = syntheticCharacterPipelineAsset(entity, 0.02);
  const hips = base.lods[0].getObjectByName('mixamorigHips') as THREE.Bone;
  const leftUpLeg = new THREE.Bone();
  leftUpLeg.name = 'mixamorigLeftUpLeg';
  const leftLeg = new THREE.Bone();
  leftLeg.name = 'mixamorigLeftLeg';
  const rightUpLeg = new THREE.Bone();
  rightUpLeg.name = 'mixamorigRightUpLeg';
  const rightLeg = new THREE.Bone();
  rightLeg.name = 'mixamorigRightLeg';
  leftUpLeg.add(leftLeg);
  rightUpLeg.add(rightLeg);
  hips.add(leftUpLeg, rightUpLeg);

  const makeClip = (name: string, duration: number) => new THREE.AnimationClip(name, duration, [
    new THREE.VectorKeyframeTrack('mixamorigHips.position', [0, duration / 2, duration], [0, 0, 0, 0, 1, 0, 0, 0, 0]),
  ]);

  return {
    ...base,
    attackClip: attackClipName,
    animations: [
      makeClip('Idle', 1.0),
      makeClip('Running_A', 0.8),
      makeClip('Hit_A', 0.5),
      makeClip('Death_A', 1.0),
      makeClip(attackClipName, clipDuration),
    ],
  };
}

function syntheticHorseAsset(): THREE.Group {
  const horse = new THREE.Group();
  const back = new THREE.Bone();
  back.name = 'Torso3';
  back.position.y = 1.3;
  horse.add(back);
  const geometry = new THREE.BoxGeometry(1.8, 1.4, 4.8);
  geometry.translate(0, 0.7, 0);
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
  const weights = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) weights[i * 4] = 1;
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
  mesh.bind(new THREE.Skeleton([back]));
  horse.add(mesh);
  return horse;
}

test('createAssetTroop applies clip retiming per kind, shares cached clips, and preserves hero ranged aliases', () => {
  const world = createWorld();
  const footman1 = spawn(world, 0, 'footman', { x: 0, z: 0 });
  const footman2 = spawn(world, 0, 'footman', { x: 2, z: 0 });
  const archer = spawn(world, 0, 'archer', { x: 4, z: 0 });
  const musketeer = spawn(world, 0, 'musketeer', { x: 6, z: 0 });
  const hero = spawn(world, 0, 'hero', { x: 8, z: 0 });

  const assets: RuntimeAssets = {
    characters: {},
    buildings: {},
    gates: {},
    nature: [],
    animations: [],
    teamUvRegions: {},
    characterTeamMeshes: {},
    horse: syntheticHorseAsset(),
    horseAnimations: [],
    pipeline: {
      footman: syntheticCharacterWithClip('footman', '1H_Melee_Attack_Chop', 3.5),
      crossbowman: syntheticCharacterWithClip('crossbowman', '1H_Ranged_Shoot', 2.4),
      musketeer: syntheticCharacterWithClip('musketeer', '1H_Ranged_Shoot', 2.4),
      warlord: syntheticCharacterWithClip('warlord', '1H_Melee_Attack_Chop', 3.5),
    },
    pipelineClipTimings: {
      footman: { '1H_Melee_Attack_Chop': { start: 0.75, contact: 2.125, end: 3.5 } },
      warlord: { '1H_Melee_Attack_Chop': { start: 0.75, contact: 2.125, end: 3.5 } },
      crossbowman: { '1H_Ranged_Shoot': { start: 0, end: 1.6 } },
      musketeer: { '1H_Ranged_Shoot': { start: 0, end: 1.6 } },
    },
  };

  const footmanRig1 = createAssetTroop(assets, footman1);
  const footmanRig2 = createAssetTroop(assets, footman2);
  const footmanTiming = meleeAnimationTiming('footman');
  const footmanClip1 = footmanRig1.actions?.get('1H_Melee_Attack_Chop')?.getClip();
  const footmanClip2 = footmanRig2.actions?.get('1H_Melee_Attack_Chop')?.getClip();
  assert.ok(footmanClip1);
  assert.equal(footmanClip1, footmanClip2);
  assert.ok(Math.abs(footmanClip1.duration - footmanTiming.clipDuration) < 1e-6);

  const archerRig = createAssetTroop(assets, archer);
  const musketeerRig = createAssetTroop(assets, musketeer);
  assert.ok(Math.abs(archerRig.actions!.get('1H_Ranged_Shoot')!.getClip().duration - 1.6) < 1e-6);
  assert.ok(Math.abs(musketeerRig.actions!.get('1H_Ranged_Shoot')!.getClip().duration - 1.6) < 1e-6);

  const heroRig = createAssetTroop(assets, hero);
  const heroTiming = meleeAnimationTiming('hero');
  const heroMeleeAction = heroRig.actions?.get('1H_Melee_Attack_Chop');
  assert.ok(heroMeleeAction);
  assert.ok(Math.abs(heroMeleeAction.getClip().duration - heroTiming.clipDuration) < 1e-6);
  assert.equal(heroRig.actions?.get('1H_Ranged_Shoot'), heroMeleeAction);
  assert.equal(heroRig.actions?.get('Spellcast_Shoot'), heroMeleeAction);

  // Missing clip timings leave clips unretimed without breaking troop creation.
  const unretimedAssets: RuntimeAssets = { ...assets, pipelineClipTimings: undefined };
  const unretimedFootman = createAssetTroop(unretimedAssets, footman1);
  assert.ok(Math.abs(unretimedFootman.actions!.get('1H_Melee_Attack_Chop')!.getClip().duration - 3.5) < 1e-6);
});

test('createCavalry uses knight_rider with 2H retiming, aliases 2H_Melee_Attack_Slice, and seats Mixamo legs', () => {
  const world = createWorld();
  const knight = spawn(world, 0, 'knight', { x: 0, z: 0 });
  const assets: RuntimeAssets = {
    characters: {},
    buildings: {},
    gates: {},
    nature: [],
    animations: [],
    teamUvRegions: {},
    characterTeamMeshes: {},
    horse: syntheticHorseAsset(),
    horseAnimations: [],
    pipeline: {
      knight_rider: syntheticCharacterWithClip('knight_rider', '1H_Melee_Attack_Chop', 3.5),
    },
    pipelineClipTimings: {
      knight_rider: { '1H_Melee_Attack_Chop': { start: 0.75, contact: 2.125, end: 3.5 } },
    },
  };

  const rig = createCavalry(assets, knight);
  assert.ok(rig.rider);
  assert.ok(rig.horse);
  const horseMeshes: THREE.SkinnedMesh[] = [];
  rig.horse.traverse(object => {
    if (object instanceof THREE.SkinnedMesh) horseMeshes.push(object);
  });
  assert.ok(horseMeshes.length > 0);
  for (const mesh of horseMeshes) {
    assert.equal(mesh.userData.instanceProxy, true);
    assert.equal(mesh.userData.proxyBatchKey, `horse|${mesh.name}`);
    assert.equal(mesh.userData.proxyTeamCloth, undefined);
  }
  const blanket = rig.root.getObjectByName('team_saddle_blanket') as THREE.Mesh | undefined;
  assert.ok(blanket instanceof THREE.Mesh);
  assert.equal(blanket.userData.instanceProxy, true);
  assert.ok(blanket.userData.proxyColor instanceof THREE.Color);
  assert.equal(blanket.userData.proxyColor.getHexString(), new THREE.Color(teamHex(knight.team)).getHexString());
  assert.equal((blanket.material as THREE.Material).userData.sharedRuntimeMaterial, true);
  assert.deepEqual(
    [rig.rider.position.x, rig.rider.position.y, rig.rider.position.z],
    [...PIPELINE_RIDER_OFFSET],
  );
  const twoHandedTiming = meleeAnimationTiming('knight');
  const sliceAction = rig.actions?.get('2H_Melee_Attack_Slice');
  assert.ok(sliceAction);
  assert.equal(sliceAction, rig.actions?.get('1H_Melee_Attack_Chop'));
  assert.ok(Math.abs(sliceAction.getClip().duration - twoHandedTiming.clipDuration) < 1e-6);

  const leftUp = rig.rider.getObjectByName('mixamorigLeftUpLeg')!;
  const rightUp = rig.rider.getObjectByName('mixamorigRightUpLeg')!;
  const leftLow = rig.rider.getObjectByName('mixamorigLeftLeg')!;
  const rightLow = rig.rider.getObjectByName('mixamorigRightLeg')!;
  assert.deepEqual([leftUp.rotation.x, leftUp.rotation.y, leftUp.rotation.z], [...PIPELINE_RIDER_POSE.upperLeg]);
  assert.deepEqual([rightUp.rotation.x, rightUp.rotation.y, rightUp.rotation.z], [...PIPELINE_RIDER_POSE.upperLeg]);
  assert.deepEqual([leftLow.rotation.x, leftLow.rotation.y, leftLow.rotation.z], [...PIPELINE_RIDER_POSE.lowerLeg]);
  assert.deepEqual([rightLow.rotation.x, rightLow.rotation.y, rightLow.rotation.z], [...PIPELINE_RIDER_POSE.lowerLeg]);

  // Verify poseCavalryRider works on both KayKit and Mixamo rigs.
  const kaykitRig = new THREE.Group();
  for (const name of ['upperlegl', 'upperlegr', 'lowerlegl', 'lowerlegr']) {
    const bone = new THREE.Bone();
    bone.name = name;
    kaykitRig.add(bone);
  }
  poseCavalryRider(kaykitRig);
  assert.equal(kaykitRig.getObjectByName('upperlegl')!.rotation.x, -1.15);
  assert.equal(kaykitRig.getObjectByName('lowerlegr')!.rotation.x, 1.55);
});

function syntheticStaticAsset(
  entity: string,
  size: [number, number, number],
  offset: [number, number, number] = [0, 0, 0],
  withMasks = true,
): PipelineAsset {
  const makeLod = (label: string) => {
    const group = new THREE.Group();
    const geometry = new THREE.BoxGeometry(size[0], size[1], size[2]);
    const material = new THREE.MeshStandardMaterial({ color: '#cccccc' });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `${entity}_${label}`;
    mesh.position.set(offset[0], offset[1] + size[1] / 2, offset[2]);
    group.add(mesh);
    return group;
  };
  return {
    entity,
    lods: [makeLod('lod0'), makeLod('lod1'), makeLod('lod2')],
    masks: withMasks ? [new THREE.Texture(), new THREE.Texture(), new THREE.Texture()] : undefined,
    animations: [],
  };
}

test('pipeline gates attach tower upgrades outside open and closed gate stages', () => {
  const towerStub = new THREE.Group();
  towerStub.name = 'gate_tower_stub';
  towerStub.add(new THREE.Mesh(new THREE.BoxGeometry(2, 4, 2), new THREE.MeshStandardMaterial()));
  const assets = {
    buildings: { building_tower_A: towerStub },
    teamUvRegions: {},
    pipeline: {
      [PIPELINE_GATE_STAGES.intact]: syntheticStaticAsset('gate', [2, 4, 6]),
      [PIPELINE_GATE_STAGES.damaged]: syntheticStaticAsset('gate_damaged', [2, 3, 3]),
      [PIPELINE_GATE_OPEN_ASSET]: syntheticStaticAsset('gate_open', [2, 4, 6]),
    },
  } as RuntimeAssets;

  for (const open of [false, true]) for (const tower of [false, true]) {
    const gate = createPipelineGate(assets, open, 0, tower);
    const towerChildren = gate.children.filter(child => child.name === 'gate_tower_stub');
    assert.equal(towerChildren.length, tower ? 2 : 0, `open=${open}, tower=${tower}`);
    assert.deepEqual(towerChildren.map(child => child.position.x).sort((a, b) => a - b), tower ? [-8, 8] : []);
    assert.equal(gate.userData.open, open);
    assert.equal(gate.userData.tower, tower);
    assert.ok(towerChildren.every(child => child.parent === gate), 'tower models are root children');
    if (!open && tower) {
      setPipelineStructureStage(gate, 'damaged');
      assert.ok(towerChildren.every(child => child.visible), 'damage-stage switching must not hide towers');
    }
  }
});

test('pipelineStaticFitTransform computes uniform scale and long-axis rotation from raw bounds', () => {
  const wide = pipelineStaticFitTransform({ x: 4, z: 2 }, { width: 8 });
  assert.equal(wide.scale, 2);
  assert.equal(wide.rotationY, 0);

  const deepNoAlign = pipelineStaticFitTransform({ x: 2, z: 5 }, { width: 10 });
  assert.equal(deepNoAlign.scale, 2);
  assert.equal(deepNoAlign.rotationY, 0);

  const deepAligned = pipelineStaticFitTransform({ x: 2, z: 5 }, { width: 10, alignLongAxisToX: true });
  assert.equal(deepAligned.scale, 2);
  assert.equal(deepAligned.rotationY, Math.PI / 2);

  const alreadyXAligned = pipelineStaticFitTransform({ x: 5, z: 2 }, { width: 10, alignLongAxisToX: true });
  assert.equal(alreadyXAligned.scale, 2);
  assert.equal(alreadyXAligned.rotationY, 0);

  const degenerate = pipelineStaticFitTransform({ x: 0, z: 0 }, { width: 10, alignLongAxisToX: true });
  assert.deepEqual(degenerate, { scale: 1, rotationY: 0 });
});

test('structure asset mapping and fit widths match registry footprints and Keep fallback', () => {
  assert.deepEqual(PIPELINE_ASSET_FOR_STRUCTURE, {
    barracks: 'barracks',
    crafting: 'workshop',
    goldmine: 'goldmine',
    forest: 'forest',
    quarry: 'quarry',
  });
  assert.equal(PIPELINE_SCAFFOLDING_ASSET, 'scaffolding');
  const lane = createWorld().map.lanes[0];
  assert.equal(gateFitWidth(lane), lane.width + 2);

  for (const id of Object.keys(STRUCTURES) as StructureId[]) {
    const { halfWidth, halfDepth } = STRUCTURES[id].footprint;
    assert.equal(pipelineStructureFitWidth(id), 2 * Math.max(halfWidth, halfDepth));
  }

  assert.equal(pipelineKeepFitWidth(undefined), 11);
  assert.equal(pipelineKeepFitWidth({ x: 0, z: 0 }), 11);
  assert.equal(pipelineKeepFitWidth({ x: 2.2, z: 2.4 }), 2.4 * 4.5);

  const scaffoldingAsset = syntheticStaticAsset('scaffolding', [2, 2, 2]);
  const workshopAsset = syntheticStaticAsset('workshop', [2, 2, 2]);
  const assets = { pipeline: { scaffolding: scaffoldingAsset, workshop: workshopAsset } } as Pick<RuntimeAssets, 'pipeline'>;
  assert.equal(pipelineAssetForStructure('crafting', 0, assets), scaffoldingAsset);
  assert.equal(pipelineAssetForStructure('crafting', 1, assets), workshopAsset);
  assert.equal(pipelineAssetForStructure('barracks', 1, assets), undefined);
});

test('createPipelineStatic builds a grounded THREE.LOD with owned materials and optional team masks', () => {
  const maskedAsset = syntheticStaticAsset('barracks', [2, 3, 4], [0, -1.5, 0], true);
  const group = createPipelineStatic(maskedAsset, 1, { width: 8, alignLongAxisToX: true });
  const lod = group.children.find((child): child is THREE.LOD => child instanceof THREE.LOD);
  assert.ok(lod, 'returns a Group holding a THREE.LOD');
  assert.deepEqual(lod.levels.map(level => level.distance), [...PIPELINE_LOD_DISTANCES]);

  const bounds = new THREE.Box3().setFromObject(group);
  const size = bounds.getSize(new THREE.Vector3());
  assert.ok(Math.abs(bounds.min.y) < 1e-5, `expected grounded min.y=0, got ${bounds.min.y}`);
  assert.ok(Math.abs(size.x - 8) < 1e-5, `expected long axis aligned to X width 8, got ${size.x}`);
  assert.ok(Math.abs(size.z - 4) < 1e-5, `expected shorter Z extent 4, got ${size.z}`);

  const teamColorsSeen = new Set<string>();
  group.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const mat = object.material as THREE.MeshStandardMaterial;
    assert.equal(mat.userData.ownedRuntimeMaterial, true);
    assert.ok(mat.customProgramCacheKey().includes('pipeline-team-mask-v1'));
    const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: '', fragmentShader: '#include <common>\n#include <map_fragment>' };
    mat.onBeforeCompile(shader as never, {} as never);
    teamColorsSeen.add((shader.uniforms.uTeamCloth.value as THREE.Color).getHexString());
  });
  assert.deepEqual([...teamColorsSeen], [new THREE.Color(TEAM_HEXES[1]).getHexString()]);

  // Neutral (-1 or null) resolves to steel without masking errors when masks are absent.
  for (const neutralTeam of [-1, null] as const) {
    const neutralGroup = createPipelineStatic(maskedAsset, neutralTeam, { width: 8 });
    neutralGroup.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const mat = object.material as THREE.MeshStandardMaterial;
      const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: '', fragmentShader: '#include <common>\n#include <map_fragment>' };
      mat.onBeforeCompile(shader as never, {} as never);
      assert.equal((shader.uniforms.uTeamCloth.value as THREE.Color).getHexString(), new THREE.Color(NEUTRAL_STEEL).getHexString());
    });
  }

  const unmaskedRuin = syntheticStaticAsset('ruin_tower', [3, 6, 2], [0, 0.7, 0], false);
  const ruinGroup = createPipelineStatic(unmaskedRuin, null, { width: 4.5 });
  const ruinBounds = new THREE.Box3().setFromObject(ruinGroup);
  assert.ok(Math.abs(ruinBounds.min.y) < 1e-5);
  ruinGroup.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const mat = object.material as THREE.MeshStandardMaterial;
    assert.equal(mat.userData.ownedRuntimeMaterial, true);
    assert.equal(mat.customProgramCacheKey().includes('pipeline-team-mask-v1'), false);
  });
});

test('Keep and Gate stage models select stages, fall back toward intact, and share intact fit', () => {
  const kaykitCastle = new THREE.Group();
  kaykitCastle.add(new THREE.Mesh(new THREE.BoxGeometry(2.5, 3, 2.0), new THREE.MeshStandardMaterial()));

  const fullAssets: RuntimeAssets = {
    characters: {},
    buildings: { building_castle: kaykitCastle },
    gates: {},
    nature: [],
    animations: [],
    teamUvRegions: {},
    characterTeamMeshes: {},
    horse: new THREE.Group(),
    horseAnimations: [],
    pipeline: {
      [PIPELINE_KEEP_STAGES.intact]: syntheticStaticAsset('keep', [4, 10, 4]),
      [PIPELINE_KEEP_STAGES.damaged]: syntheticStaticAsset('keep_damaged', [2, 8, 2]),
      [PIPELINE_KEEP_STAGES.critical]: syntheticStaticAsset('keep_critical', [1, 5, 1]),
      [PIPELINE_GATE_STAGES.intact]: syntheticStaticAsset('gate', [2, 4, 6]),
      [PIPELINE_GATE_STAGES.damaged]: syntheticStaticAsset('gate_damaged', [2, 3, 3]),
      [PIPELINE_GATE_OPEN_ASSET]: syntheticStaticAsset('gate_open', [2, 4, 6]),
    },
  };

  const keep = createPipelineKeep(fullAssets, 0, 2);
  assert.equal(keep.children.length, 3);
  const [keepIntact, keepDamaged, keepCritical] = keep.children;
  const fittedLod = (stage: THREE.Object3D) => {
    const lod = stage.children.find((child): child is THREE.LOD => child instanceof THREE.LOD);
    assert.ok(lod);
    return lod;
  };
  // Intact width = 2.5 * 4.5 = 11.25 from KayKit castle bounds; damaged/critical share intact scale (11.25 / 4 = 2.8125).
  assert.ok(Math.abs(new THREE.Box3().setFromObject(fittedLod(keepIntact)).getSize(new THREE.Vector3()).x - 11.25) < 1e-4);
  assert.ok(Math.abs(new THREE.Box3().setFromObject(fittedLod(keepDamaged)).getSize(new THREE.Vector3()).x - 2 * (11.25 / 4)) < 1e-4);
  assert.ok(Math.abs(new THREE.Box3().setFromObject(fittedLod(keepCritical)).getSize(new THREE.Vector3()).x - 1 * (11.25 / 4)) < 1e-4);
  const keepBounds = new THREE.Box3().setFromObject(fittedLod(keepIntact)), keepSize = keepBounds.getSize(new THREE.Vector3());
  assert.ok(Math.abs(keepSize.y - 28.125) < 1e-4, 'the Keep health and collapse height can use its fitted model bounds');
  assert.ok(Math.abs(Math.max(1, keepSize.x, keepSize.z) - 11.25) < 1e-4, 'the Keep footprint width follows the fitted model bounds');
  assert.equal(keepIntact.getObjectByName('heraldic_banner'), undefined);
  assert.ok(keepDamaged.getObjectByName('heraldic_banner'));
  assert.ok(keepCritical.getObjectByName('heraldic_banner'));
  // No heraldic_banner, tier_flags, or tier_towers on pipeline Keep.
  assert.equal(keepIntact.getObjectByName('heraldic_banner_cloth'), undefined);
  assert.equal(keepIntact.visible, true);
  assert.equal(keepDamaged.visible, false);
  assert.equal(keepCritical.visible, false);

  setPipelineStructureStage(keep, 'damaged');
  assert.deepEqual([keepIntact.visible, keepDamaged.visible, keepCritical.visible], [false, true, false]);
  setPipelineStructureStage(keep, 'critical');
  assert.deepEqual([keepIntact.visible, keepDamaged.visible, keepCritical.visible], [false, false, true]);
  setPipelineStructureStage(keep, 'destroyed');
  assert.deepEqual([keepIntact.visible, keepDamaged.visible, keepCritical.visible], [false, false, true]);
  setPipelineStructureStage(keep, 'intact');
  assert.deepEqual([keepIntact.visible, keepDamaged.visible, keepCritical.visible], [true, false, false]);

  // Closed gate with missing gate_critical falls back to gate_damaged for critical & destroyed, and shares intact scale & 90° rotation.
  const closedGate = createPipelineGate(fullAssets, false, 0, true);
  assert.equal(closedGate.children.length, 2);
  const [gateIntact, gateDamaged] = closedGate.children;
  assert.equal(gateIntact.userData.structureSpan, true);
  assert.equal(gateDamaged.userData.structureSpan, true);
  assert.equal(gateIntact.getObjectByName('heraldic_banner'), undefined);
  assert.ok(gateDamaged.getObjectByName('heraldic_banner'));
  const gateSpanBounds = new THREE.Box3();
  gateSpanBounds.expandByObject(fittedLod(gateIntact));
  gateSpanBounds.expandByObject(fittedLod(gateDamaged));
  const gateSpanSize = gateSpanBounds.getSize(new THREE.Vector3());
  assert.ok(Math.abs(gateSpanSize.x - 26) < 1e-4, 'span collapse uses the 26-unit fitted gate width');
  assert.ok(Math.abs(gateSpanSize.y - 26 * 4 / 6) < 1e-4, 'gate wall height comes from its structureSpan child bounds');
  assert.ok(Math.abs(gateSpanSize.z - 26 * 2 / 6) < 1e-4, 'gate wall thickness comes from its structureSpan child bounds');
  assert.ok(Math.abs(new THREE.Box3().setFromObject(gateIntact).getSize(new THREE.Vector3()).x - 26) < 1e-4);
  // gate_damaged has raw X=2, Z=3; with intact's rotationY=PI/2 and scale=26/6, its X extent is 3*(26/6)=13, not stretched to 26.
  assert.ok(Math.abs(new THREE.Box3().setFromObject(gateDamaged).getSize(new THREE.Vector3()).x - 13) < 1e-4);
  setPipelineStructureStage(closedGate, 'critical');
  assert.deepEqual([gateIntact.visible, gateDamaged.visible], [false, true]);
  setPipelineStructureStage(closedGate, 'destroyed');
  assert.deepEqual([gateIntact.visible, gateDamaged.visible], [false, true]);

  // Open gate uses gate_open, marks its root child as structureSpan, and ignores stage changes.
  const openGate = createPipelineGate(fullAssets, true, 0, true);
  assert.equal(openGate.children.length, 1);
  assert.equal(openGate.children[0].userData.structureSpan, true);
  setPipelineStructureStage(openGate, 'critical');
  assert.equal(openGate.children[0].visible, true);

  // Structure site level 0 uses scaffolding; level 2 keeps tier_flags above roof and skips tier_towers.
  fullAssets.pipeline!.scaffolding = syntheticStaticAsset('scaffolding', [3, 2, 3]);
  fullAssets.pipeline!.barracks = syntheticStaticAsset('barracks', [4, 5, 2]);
  const scaffoldSite = createPipelineStructure(fullAssets, 'barracks', 0, 0);
  assert.ok(Math.abs(new THREE.Box3().setFromObject(scaffoldSite).getSize(new THREE.Vector3()).x - 2 * Math.max(STRUCTURES.barracks.footprint.halfWidth, STRUCTURES.barracks.footprint.halfDepth)) < 1e-4);
  const upgradedBarracks = createPipelineStructure(fullAssets, 'barracks', 2, 0);
  const tierFlags = upgradedBarracks.children.filter(child => child.userData.tierFlag === true);
  const tierTowers = upgradedBarracks.children.filter(child => child.userData.tierTower === true);
  assert.equal(tierFlags.length, 2);
  assert.equal(tierTowers.length, 0);
  assert.ok(tierFlags.every(flag => flag.position.y >= 9.9));
});

