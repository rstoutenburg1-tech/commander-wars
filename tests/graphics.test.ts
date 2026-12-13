import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { type Kind, unitDefinitions } from '../src/game/units';
import { TEAMS, walkableOnMap } from '../src/game/core';
import type { StructureId } from '../src/game/structures';
import { cloneRuntimeModel, mergeSkinnedMeshes } from '../src/view/asset-loader';
import { freezeStaticObject } from '../src/view/static-scene';
import { setOrderTargetFlash, setSelectionEmissive, setSelectionLift } from '../src/view/selection-material';
import { createAssetBuilding, createAssetGate, createAssetTroop, createBoss, createCavalry } from '../src/view/cartoon-models';
import { collectMeshCandidates, collectVisiblePickableMeshes } from '../src/view/picking';
import { MAPS } from '../src/game/maps';
import { teamHex } from '../src/view/team-palette';
import { advanceLargeBattleGrade, animationBlendDuration, animationClip, assetForKeep, assetForKind, assetForStructure, benchArmyFillPlan, benchFightCentroid, cameraPointInFrustum, characterPropNodes, GATE_ASSETS, gradeState, HORSE_MODEL_SCALE, HORSE_YAW_CORRECTION, horseAnimationClip, landSmokePositions, largeBattleActive, lateAfternoonKeyPosition, locomotionCyclePhaseRate, locomotionReferenceSpeed, locomotionTimeScale, matchStartExposure, matchStartHazeOpacity, meleeAnimationTimeAt, meleeAnimationTiming, meleeAttackTimeAt, mixerStep, QUALITY, resolveInitialQuality, selectLocomotionGait, shadowPolicyForQuality, smoothObservedSpeed, teamColour } from '../src/view/graphics';

test('mixer step advances the first frame at zero delta and stamps the current time', () => {
  assert.deepEqual(mixerStep(undefined, 2.5, 1 / 60), { update: true, delta: 0, stamp: 2.5 });
});

test('mixer step advances by elapsed time after the interval', () => {
  assert.deepEqual(mixerStep(1, 1.0625, 0.05), { update: true, delta: 0.0625, stamp: 1.0625 });
});

test('mixer step retains its timestamp when the interval has not elapsed', () => {
  assert.deepEqual(mixerStep(1, 1.015625, 0.02), { update: false, delta: 0.015625, stamp: 1 });
});

test('mixer step clamps elapsed deltas to the maximum', () => {
  assert.deepEqual(mixerStep(1, 1.5, 1 / 60), { update: true, delta: 0.1, stamp: 1.5 });
});

test('mixer step advances through a sequence that starts without a timestamp', () => {
  let last: number | undefined;
  const steps = [0, 0.01, 0.02, 0.03].map(now => {
    const step = mixerStep(last, now, 0.015);
    last = step.stamp;
    return step;
  });

  assert.deepEqual(steps.map(step => step.update), [true, false, true, false]);
  assert.equal(steps.filter(step => step.update).length, 2);
  assert.equal(last, 0.02);
});

test('every gameplay kind has an explicit runtime asset mapping', () => {
  const kinds: Kind[] = ['hero', 'footman', 'archer', 'musketeer', 'knight', 'base', 'boss', 'gate'];
  for (const kind of kinds) assert.ok(assetForKind(kind), `missing mapping for ${kind}`);
  for (const kind of kinds) assert.equal(assetForKind(kind).procedural, false, `${kind} still uses a procedural model`);
  assert.equal(assetForKind('boss').asset, 'character_knight');
  assert.deepEqual(assetForKind('boss').props, ['2h_sword']);
  assert.deepEqual(characterPropNodes('boss'), []);
  assert.equal(assetForKind('footman').procedural, false);
});

test('character prop maps for rendering and asset builds come from the unit registry', () => {
  const buildScript = readFileSync(path.resolve('scripts/build-assets.mjs'), 'utf8');
  assert.match(buildScript, /UNIT_DEFINITION_DATA/);
  assert.doesNotMatch(buildScript, /character-props\.json/);
  assert.equal(existsSync(path.resolve('src/view/character-props.json')), false);
  for (const definition of unitDefinitions().filter(definition => definition.model.type === 'character')) {
    assert.deepEqual(characterPropNodes(definition.id as Kind), definition.model.visibleProps ?? []);
  }
});

test('every gameplay building and tier has an explicit model choice', () => {
  const buildings: StructureId[] = ['barracks', 'crafting', 'goldmine', 'forest', 'quarry'];
  for (const building of buildings) for (const level of [0, 1, 2, 3]) {
    assert.ok(assetForStructure(building, level), `missing mapping for ${building}/${level}`);
  }
  assert.equal(assetForKeep(1).asset, 'building_castle');
  assert.equal(assetForStructure('crafting', 1).asset, 'building_blacksmith');
});

test('tier props stay close to level-one footprints on every building type', () => {
  const kinds: StructureId[] = ['barracks', 'crafting', 'goldmine', 'forest', 'quarry'];
  const buildings: Record<string, THREE.Group> = {};
  const model = (width: number, height: number, depth: number) => {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), new THREE.MeshStandardMaterial()));
    return group;
  };
  for (const kind of kinds) for (const level of [1, 2, 3]) buildings[assetForStructure(kind, level).asset] = model(2, 4, 2);
  buildings.building_tower_A = model(1, 4, 1);
  const assets = { buildings, teamUvRegions: {} } as never;

  for (const kind of kinds) {
    const scale = 4.4;
    const sizeAt = (level: number) => {
      const choice = assetForStructure(kind, level);
      const visual = createAssetBuilding(assets, choice.asset, 0, scale, choice.props);
      return new THREE.Box3().setFromObject(visual).getSize(new THREE.Vector3()).multiplyScalar(1 / scale);
    };
    const levelOne = sizeAt(1);
    for (const level of [2, 3]) {
      const upgraded = sizeAt(level);
      assert.ok(upgraded.x <= levelOne.x + 0.75, `${kind} level ${level} footprint width grew from ${levelOne.x} to ${upgraded.x}`);
      assert.ok(upgraded.z <= levelOne.z + 0.75, `${kind} level ${level} footprint depth grew from ${levelOne.z} to ${upgraded.z}`);
      assert.ok(upgraded.y <= levelOne.y + 1.5, `${kind} level ${level} footprint height grew from ${levelOne.y} to ${upgraded.y}`);
    }
  }
});

test('level-three tier flags rest on measured building or tower roofs', () => {
  const kinds: StructureId[] = ['barracks', 'crafting', 'goldmine', 'forest', 'quarry'];
  const heights: Record<StructureId, number> = { barracks: 1.6, crafting: 1, goldmine: 1.1, forest: 2.2, quarry: 1.8 };
  const model = (height: number, width = 2, depth = 2) => {
    const group = new THREE.Group(), geometry = new THREE.BoxGeometry(width, height, depth);
    geometry.translate(0, height / 2, 0);
    group.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()));
    return group;
  };
  const buildings: Record<string, THREE.Group> = {};
  for (const kind of kinds) buildings[assetForStructure(kind, 3).asset] = model(heights[kind]);
  buildings.building_tower_A = model(6, 1.2, 1.2);
  const assets = { buildings, teamUvRegions: {} } as never;
  const flagHeight = 0.9;

  const verify = (kind: StructureId | 'base', claimedTerritory = false) => {
    const choice = kind === 'base' ? assetForKeep(3, claimedTerritory) : assetForStructure(kind, 3), scale = kind === 'base' ? 4.5 : 4.4;
    const visual = createAssetBuilding(assets, choice.asset, 0, scale, choice.props);
    visual.updateMatrixWorld(true);
    const flags: THREE.Object3D[] = [], towers: THREE.Object3D[] = [];
    visual.traverse(object => {
      if (object.userData.tierFlag === true) flags.push(object);
      else if (object.userData.tierTower === true) towers.push(object);
    });
    assert.equal(flags.length, 2, `${kind}: expected one flag for each side`);
    assert.equal(towers.length, choice.props?.includes('tier_towers') ? 2 : 0, `${kind}: unexpected tier tower count`);

    const supportTops = towers.length
      ? towers.map(tower => new THREE.Box3().setFromObject(tower).max.y / scale)
      : [choice.asset === 'building_tower_A' ? 6 : kind === 'base' ? 6 : heights[kind]];
    for (const flag of flags) {
      const supportIndex = towers.length
        ? towers.reduce((best, tower, index) => Math.abs(tower.position.x - flag.position.x) < Math.abs(towers[best].position.x - flag.position.x) ? index : best, 0)
        : 0;
      const flagBottom = flag.position.y;
      assert.ok(Math.abs(flagBottom - supportTops[supportIndex]) <= 0.05, `${kind}: flag bottom ${flagBottom} does not meet support top ${supportTops[supportIndex]}`);
      if (towers.length) assert.ok(Math.abs(towers[supportIndex].position.x - flag.position.x) <= 0.05, `${kind}: flag is not over its tower`);
    }
    // A Keep also flies its heraldic banner on top (art bible §3); measure tier flags without it.
    const keepBanners = visual.children.filter(child => child.name === 'heraldic_banner' && child.userData.tierFlag !== true);
    assert.equal(keepBanners.length, kind === 'base' ? 1 : 0, `${kind}: Keep banner count`);
    for (const banner of keepBanners) banner.visible = false;
    const footprint = new THREE.Box3();
    visual.traverseVisible(object => { if (object instanceof THREE.Mesh) footprint.expandByObject(object); });
    const footprintHeight = footprint.getSize(new THREE.Vector3()).y / scale;
    assert.ok(footprintHeight <= Math.max(...supportTops) + flagHeight + 0.05, `${kind}: flag extends beyond its support`);
    for (const banner of keepBanners) assert.ok(banner.position.y >= Math.max(...supportTops) * 0.95, `${kind}: Keep banner sits on the roof`);
  };

  for (const kind of kinds) verify(kind);
  verify('base', true);
});

test('a claimed Keep uses the level-zero ruined tower visual without tier flags', () => {
  const choice = assetForKeep(0, true);
  assert.equal(choice.asset, 'building_tower_A');
  assert.deepEqual(choice.props, ['heraldic_banner']);
});

test('tier flag roof measurement leaves the shared asset matrices and geometry untouched', () => {
  const source = new THREE.Group(), geometry = new THREE.BoxGeometry(2, 1.1, 2);
  geometry.translate(0, 0.55, 0);
  source.position.y = 3;
  source.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()));
  const matrix = [...source.matrix.elements], matrixWorld = [...source.matrixWorld.elements];
  const assets = { buildings: { building_mine: source }, teamUvRegions: {} } as never;
  const visual = createAssetBuilding(assets, 'building_mine', 0, 4.4, ['tier_flags']);
  const flags: THREE.Object3D[] = [];
  visual.traverse(object => { if (object.userData.tierFlag === true) flags.push(object); });
  assert.equal(flags.length, 2);
  assert.ok(flags.every(flag => Math.abs(flag.position.y - 1.1) < 0.05), 'banner pole bottoms should use the cloned roof height in unscaled local space');
  assert.deepEqual(source.matrix.elements, matrix);
  assert.deepEqual(source.matrixWorld.elements, matrixWorld);
  assert.equal(geometry.boundingBox, null, 'measuring the clone must not cache bounds on shared geometry');
});

test('Structure, Keep and gate picks stop at their visible footprint', () => {
  const buildings: Record<string, THREE.Group> = {};
  const model = (width: number, height: number, depth: number) => {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), new THREE.MeshStandardMaterial()));
    return group;
  };
  const kinds: StructureId[] = ['barracks', 'crafting', 'goldmine', 'forest', 'quarry'];
  for (const kind of kinds) buildings[assetForStructure(kind, 1).asset] = model(1.8, 4, 1.5);
  buildings[assetForKeep(3).asset] = model(1.8, 4, 1.5);
  buildings.building_tower_A = model(1, 3, 1);
  const openGateAsset = new THREE.Group();
  for (const x of [-0.7, 0.7]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.1, 1), new THREE.MeshStandardMaterial()); post.position.x = x; openGateAsset.add(post); }
  const assets = { buildings, gates: { wall: model(2, 1.1, 1), gate: openGateAsset }, teamUvRegions: {} } as never;
  const verticalRay = (x: number, z: number) => new THREE.Ray(new THREE.Vector3(x, 100, z), new THREE.Vector3(0, -1, 0));
  const checkFootprint = (name: string, visual: THREE.Group, shadowRadius: { x: number; z: number }, outsideAxis: 'x' | 'z', surfaceX = 0) => {
    const root = new THREE.Group(); root.position.set(7, 0.24, -4); root.add(visual);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 24), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    shadow.name = 'shadow_disc'; shadow.userData.pickable = false; shadow.rotation.x = -Math.PI / 2; shadow.scale.set(shadowRadius.x, shadowRadius.z, 1); root.add(shadow);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 24), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); ring.userData.pickable = false;
    ring.name = 'selection_ring'; root.add(ring);
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(visual);
    const outside = outsideAxis === 'x'
      ? { x: bounds.max.x + 0.1, z: -3.95 }
      : { x: 7.05, z: bounds.max.z + 0.1 };
    const outsideRay = verticalRay(outside.x, outside.z);
    assert.ok(new THREE.Raycaster(outsideRay.origin, outsideRay.direction).intersectObject(shadow, false).length > 0, `${name}: outside point ${outside.x},${outside.z} should lie on shadow centered at ${root.position.x},${root.position.z}`);
    const candidates = collectMeshCandidates(root, []), meshes = collectVisiblePickableMeshes(candidates, root, []);
    assert.equal(new THREE.Raycaster(outsideRay.origin, outsideRay.direction).intersectObjects(meshes, false).length, 0, `${name}: shadow must not extend the hit area`);
    assert.ok(meshes.length > 0, `${name}: visible model mesh should be pickable`);
    assert.equal(meshes.includes(shadow), false, `${name}: shadow must not be pickable`);
    assert.equal(meshes.includes(ring), false, `${name}: Selection Ring must not be pickable`);
    const surface = visual.localToWorld(new THREE.Vector3(surfaceX, 0, 0));
    const centerRay = verticalRay(surface.x, surface.z);
    assert.ok(new THREE.Raycaster(centerRay.origin, centerRay.direction).intersectObjects(meshes, false).length > 0, `${name}: visible model should be pickable`);
  };

  for (const kind of kinds) {
    const choice = assetForStructure(kind, 1);
    checkFootprint(kind, createAssetBuilding(assets, choice.asset, 0, 4.4, choice.props), { x: 5.3, z: 4.5 }, 'x');
  }
  checkFootprint('gate', createAssetGate(assets, true, 0, true), { x: 13, z: 2.2 }, 'z', 8);

  const keepChoice = assetForKeep(3), keep = createAssetBuilding(assets, keepChoice.asset, 0, 4.5, keepChoice.props);
  const keepRoot = new THREE.Group(); keepRoot.position.set(7, 0.24, -4); keepRoot.add(keep); keepRoot.updateMatrixWorld(true);
  const keepMeshes = collectVisiblePickableMeshes(collectMeshCandidates(keep, []), keepRoot, []);
  const keepGapRay = verticalRay(11.5, -0.8), keepTowerRay = verticalRay(10.25, -4);
  assert.equal(new THREE.Raycaster(keepGapRay.origin, keepGapRay.direction).intersectObjects(keepMeshes, false).length, 0, 'tiered Keep bounds must not fill the empty space beside its towers');
  assert.ok(new THREE.Raycaster(keepTowerRay.origin, keepTowerRay.direction).intersectObjects(keepMeshes, false).length > 0, 'tiered Keep towers should remain pickable');

  const openGate = createAssetGate(assets, true, 0, true), gateRoot = new THREE.Group(); gateRoot.position.set(7, 0.24, -4); gateRoot.add(openGate); gateRoot.updateMatrixWorld(true);
  const gateCandidates = collectMeshCandidates(openGate, []), gateMeshes = collectVisiblePickableMeshes(gateCandidates, gateRoot, []);
  const passageRay = verticalRay(7, -4), towerRay = verticalRay(15, -4);
  assert.equal(new THREE.Raycaster(passageRay.origin, passageRay.direction).intersectObjects(gateMeshes, false).length, 0, 'the open gate passage should remain clear');
  assert.ok(new THREE.Raycaster(towerRay.origin, towerRay.direction).intersectObjects(gateMeshes, false).length > 0, 'the visible gate tower should be pickable');
});

test('troop mesh picking respects opt-outs and current visibility while keeping team discs pickable', () => {
  const model = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshBasicMaterial());
  const decal = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.01), new THREE.MeshBasicMaterial()); decal.name = 'team_decal';
  const teamDisc = new THREE.Mesh(new THREE.CircleGeometry(1), new THREE.MeshBasicMaterial()); teamDisc.name = 'team_disc';
  const bar = new THREE.Group(); bar.userData.pickable = false; bar.add(new THREE.Mesh(new THREE.BoxGeometry(2, 0.2, 0.1), new THREE.MeshBasicMaterial()));
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1), new THREE.MeshBasicMaterial()); ring.userData.pickable = false;
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1), new THREE.MeshBasicMaterial()); shadow.userData.pickable = false;
  model.add(body, decal, teamDisc, bar, ring, shadow);
  const candidates = collectMeshCandidates(model, []), pickable = collectVisiblePickableMeshes(candidates, model, []);
  assert.deepEqual(pickable, [body, decal, teamDisc]);
  body.visible = false;
  assert.deepEqual(collectVisiblePickableMeshes(candidates, model, []), [decal, teamDisc]);
});

test('animation state selection prioritizes death, hit, attack, movement, then idle', () => {
  assert.equal(animationClip({ moving: true, attacking: true, attackKind: 'melee', hit: true, dead: true, combatStyle: 'melee' }), 'Death_A');
  assert.equal(animationClip({ moving: false, attacking: false, attackKind: 'melee', hit: true, dead: false, combatStyle: 'melee' }), 'Hit_A');
  assert.equal(animationClip({ moving: false, attacking: true, attackKind: 'ranged', hit: false, dead: false, combatStyle: 'ranged' }), '1H_Ranged_Shoot');
  assert.equal(animationClip({ moving: false, attacking: true, attackKind: 'arrow', hit: false, dead: false, combatStyle: 'melee' }), '1H_Ranged_Shoot');
  assert.equal(animationClip({ moving: false, attacking: true, attackKind: 'shot', hit: false, dead: false, combatStyle: 'melee' }), '1H_Ranged_Shoot');
  assert.equal(animationClip({ moving: false, attacking: true, attackKind: 'warcry', hit: false, dead: false, combatStyle: 'melee' }), 'Spellcast_Shoot');
  assert.equal(animationClip({ moving: false, attacking: true, attackKind: 'spell', hit: false, dead: false, combatStyle: 'melee' }), 'Spellcast_Shoot');
  assert.equal(animationClip({ moving: false, attacking: true, attackKind: 'boss-warning', hit: false, dead: false, combatStyle: 'melee', twoHanded: true }), 'Idle');
  assert.equal(animationClip({ moving: false, attacking: true, attackKind: 'boss-smash', hit: false, dead: false, combatStyle: 'melee' }), '2H_Melee_Attack_Slice');
  assert.equal(animationClip({ moving: false, attacking: true, attackKind: 'melee', hit: false, dead: false, combatStyle: 'melee', twoHanded: true }), '2H_Melee_Attack_Slice');
  assert.equal(animationClip({ moving: true, attacking: false, attackKind: undefined, hit: false, dead: false, combatStyle: 'melee' }), 'Running_A');
  assert.equal(animationClip({ moving: false, attacking: false, attackKind: undefined, hit: false, dead: false, combatStyle: 'melee' }), 'Idle');
});

test('melee clips contact on the footman, knight, hero, and Golem hit frames and recover within their windows', () => {
  const cases = [
    { kind: 'footman' as const, clip: '1H_Melee_Attack_Chop', contact: 20 / 30, hitFrame: 0.2, duration: 0.4 },
    { kind: 'knight' as const, clip: '2H_Melee_Attack_Slice', contact: 12 / 30, hitFrame: 0.2, duration: 0.4 },
    { kind: 'hero' as const, clip: '1H_Melee_Attack_Chop', contact: 20 / 30, hitFrame: 0.2, duration: 0.4 },
    { kind: 'boss' as const, clip: '2H_Melee_Attack_Slice', contact: 12 / 30, hitFrame: 0.3, duration: 0.6 },
  ];

  for (const expected of cases) {
    const timing = meleeAnimationTiming(expected.kind);
    assert.equal(timing.clip, expected.clip, expected.kind);
    assert.equal(timing.clipContactTime, expected.contact, expected.kind);
    assert.equal(timing.hitFrame, expected.hitFrame, expected.kind);
    assert.equal(timing.attackDuration, expected.duration, expected.kind);
    assert.ok(Math.abs(meleeAnimationTimeAt(timing.hitFrame, timing) - expected.contact) < 1e-9, `${expected.kind} contact must align with hitFrame`);
    assert.ok(timing.recoveryEndTime < timing.attackDuration, `${expected.kind} recovery must finish before blending back`);
    assert.ok(Math.abs(meleeAnimationTimeAt(timing.recoveryEndTime, timing) - timing.clipDuration) < 1e-9, `${expected.kind} follow-through must complete`);
  }
});

test('melee hit-stop holds contact for two frames and catches up over the next two', () => {
  const timing = meleeAnimationTiming('footman');
  const contact = timing.hitFrame;
  const frame = 1 / 30;
  const pose = timing.clipContactTime;
  assert.equal(meleeAnimationTimeAt(contact, timing), pose);
  assert.equal(meleeAttackTimeAt(contact + frame, timing), contact);
  assert.equal(meleeAttackTimeAt(contact + 2 * frame, timing), contact);
  assert.ok(Math.abs(meleeAttackTimeAt(contact + 3 * frame, timing) - (contact + 2 * frame)) < 1e-9);
  assert.ok(Math.abs(meleeAttackTimeAt(contact + 4 * frame, timing) - (contact + 4 * frame)) < 1e-9);
  assert.equal(meleeAnimationTimeAt(contact + frame, timing), pose);
  assert.equal(meleeAnimationTimeAt(contact + 2 * frame, timing), pose);
  assert.ok(meleeAnimationTimeAt(contact + 3 * frame, timing) > pose);
  assert.ok(Math.abs(meleeAnimationTimeAt(contact + 4 * frame, timing) - (pose + timing.recoveryTimeScale * 4 * frame)) < 1e-9);
});

test('horse animation selection follows cavalry state and speed', () => {
  assert.equal(horseAnimationClip({ moving: false, speed: 0, attacking: false, hit: false, dead: false }), 'Idle');
  assert.equal(horseAnimationClip({ moving: true, speed: 3, attacking: false, hit: false, dead: false }), 'Walk');
  assert.equal(horseAnimationClip({ moving: true, speed: 5, attacking: false, hit: false, dead: false }), 'Gallop');
  assert.equal(horseAnimationClip({ moving: false, speed: 3, attacking: true, hit: false, dead: false }), 'Attack_Headbutt');
  assert.equal(horseAnimationClip({ moving: false, speed: 5, attacking: true, hit: false, dead: false }), 'Attack_Kick');
  assert.equal(horseAnimationClip({ moving: false, speed: 0, attacking: false, hit: true, dead: false }), 'Idle_HitReact1');
  assert.equal(horseAnimationClip({ moving: false, speed: 0, attacking: false, hit: false, dead: true }), 'Death');
});

test('observed movement speed smoothing damps a noisy speed series', () => {
  let smoothed = 0;
  smoothed = smoothObservedSpeed(smoothed, 4, 0.05);
  assert.ok(smoothed > 1 && smoothed < 2, `first sample should be damped, got ${smoothed}`);
  const beforeSpike = smoothed;
  smoothed = smoothObservedSpeed(smoothed, 0, 0.05);
  assert.ok(smoothed > 0 && smoothed < beforeSpike, `a zero-speed sample should decay gradually, got ${smoothed}`);
  const afterDrop = smoothed;
  smoothed = smoothObservedSpeed(smoothed, 4, 0.05);
  assert.ok(smoothed > afterDrop && smoothed < 3, `a noisy spike should not jump straight to the raw speed, got ${smoothed}`);
});

test('locomotion playback rate matches ground speed and stays within its safe range', () => {
  for (const speed of [1.765, 3.53, 7.06]) {
    const timeScale = locomotionTimeScale(speed, 3.53);
    assert.ok(Math.abs(timeScale * 3.53 - speed) < 1e-12, `clip foot speed should equal ground speed ${speed}`);
  }
  assert.equal(locomotionTimeScale(0.01, 3.53), 0.1);
  assert.equal(locomotionTimeScale(30, 3.53), 3);
});

test('locomotion gait selection uses hysteresis around its speed threshold', () => {
  let gait = selectLocomotionGait(4.79, 'walk', 4.8, 0.4);
  assert.equal(gait, 'walk');
  gait = selectLocomotionGait(4.81, gait, 4.8, 0.4);
  assert.equal(gait, 'run');
  gait = selectLocomotionGait(4.79, gait, 4.8, 0.4);
  assert.equal(gait, 'run', 'small fluctuations at the threshold should not switch gait');
  gait = selectLocomotionGait(4.39, gait, 4.8, 0.4);
  assert.equal(gait, 'walk');
});

test('animation state transitions all receive a visible crossfade duration', () => {
  const states = ['idle', 'walk', 'run', 'attack', 'hit', 'death'] as const;
  for (const from of states) for (const to of states) if (from !== to) {
    const duration = animationBlendDuration(from, to);
    assert.ok(duration >= 0.15 && duration <= 0.25, `${from} to ${to} used ${duration}s`);
  }
});

test('locomotion reference speeds follow character scale and measured horse gaits', () => {
  assert.ok(Math.abs(locomotionReferenceSpeed('character_barbarian', 'Running_A', 1.35) - 4.7655) < 1e-12);
  assert.equal(locomotionReferenceSpeed('character_knight', 'Running_A', 1), 3.53);
  assert.ok(Math.abs(locomotionReferenceSpeed('character_knight', 'Running_A', 1.08) - 3.8124) < 1e-12);
  assert.ok(Math.abs(locomotionReferenceSpeed('character_knight', 'Running_A', 3) - 10.59) < 1e-12);
  assert.ok(Math.abs(locomotionReferenceSpeed('horse', 'Walk', HORSE_MODEL_SCALE) - 1.1) < 1e-12);
  assert.ok(Math.abs(locomotionReferenceSpeed('horse', 'Gallop', HORSE_MODEL_SCALE) - 3.75) < 1e-12);
  assert.ok(Math.abs(locomotionCyclePhaseRate(3.53, 0.8) - 2.225) < 0.001, 'procedural cycles should advance at the same rate as the clip at reference speed');
});

test('horse presentation scale and yaw align its forward axis with KayKit units', () => {
  assert.ok(HORSE_MODEL_SCALE > 0.4 && HORSE_MODEL_SCALE < 0.5);
  const horseForward = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), HORSE_YAW_CORRECTION);
  const kaykitForward = new THREE.Vector3(0, 0, 1);
  assert.ok(horseForward.dot(kaykitForward) > 0.99, `horse forward ${horseForward.toArray()} is not KayKit +Z`);
});

test('quality table encodes the three requested rendering budgets', () => {
  assert.equal(QUALITY.low.pixelRatio, 0.75);
  assert.equal(QUALITY.low.shadows, false);
  assert.equal(QUALITY.medium.pixelRatio, 1);
  assert.equal(QUALITY.medium.shadows, true);
  assert.equal(QUALITY.medium.shadowMap, 1024);
  assert.equal(QUALITY.high.shadowMap, 2048);
  assert.ok(QUALITY.high.pixelRatio <= 1.5);
  assert.equal(QUALITY.low.smokeCards, 16);
  assert.equal(QUALITY.medium.smokeCards, 32);
  assert.equal(QUALITY.high.smokeCards, 64);
  assert.deepEqual(QUALITY.low.post, { vignette: false, bloom: false });
  assert.deepEqual(QUALITY.medium.post, { vignette: true, bloom: false });
  assert.deepEqual(QUALITY.high.post, { vignette: true, bloom: true });
});

test('cast-shadow policy keeps unit shadows High-only and reserves Medium shadows for environment', () => {
  assert.deepEqual(shadowPolicyForQuality('low', 'unit'), { castShadow: false, receiveShadow: false });
  assert.deepEqual(shadowPolicyForQuality('medium', 'unit'), { castShadow: false, receiveShadow: true });
  assert.deepEqual(shadowPolicyForQuality('high', 'unit'), { castShadow: true, receiveShadow: true });
  assert.deepEqual(shadowPolicyForQuality('medium', 'structure'), { castShadow: true, receiveShadow: true });
  assert.deepEqual(shadowPolicyForQuality('medium', 'environment'), { castShadow: true, receiveShadow: true });
  assert.deepEqual(shadowPolicyForQuality('medium', 'ground'), { castShadow: false, receiveShadow: true });
  assert.deepEqual(shadowPolicyForQuality('medium', 'other'), { castShadow: false, receiveShadow: false });
});

test('match exposure ramps from ten percent under to neutral over three seconds', () => {
  assert.equal(matchStartExposure(0), 0.9);
  assert.ok(Math.abs(matchStartExposure(1.5) - 0.95) < 1e-12);
  assert.equal(matchStartExposure(3), 1);
  assert.equal(matchStartExposure(30), 1);
  assert.equal(matchStartExposure(-1), 0.9);
  assert.equal(matchStartHazeOpacity(0), 0.6);
  assert.ok(Math.abs(matchStartHazeOpacity(1.5) - 0.425) < 1e-12);
  assert.equal(matchStartHazeOpacity(3), 0.25);
});

test('large-battle grade uses the 40-fighting-unit threshold and eases both ways', () => {
  assert.equal(largeBattleActive(39), false);
  assert.equal(largeBattleActive(40), true);
  assert.equal(largeBattleActive(80), true);
  assert.equal(advanceLargeBattleGrade(0, 40, 1), 0.5);
  assert.equal(advanceLargeBattleGrade(0.5, 39, 1), 0);
  assert.deepEqual(gradeState(0), { exposure: 1, contrast: 1.03, saturation: 1 });
  assert.deepEqual(gradeState(1), { exposure: 1, contrast: 1.05, saturation: 0.95 });
});

test('full-army bench layout fills each team cap with all troop kinds around one arena', () => {
  const center = { x: 12, z: -8 };
  const layout = benchArmyFillPlan([0, 1, 2, 3], 40, ['footman', 'archer', 'musketeer', 'knight'], center);
  assert.equal(layout.troops.length, 160);
  assert.equal(layout.heroes.length, 4);
  for (const team of [0, 1, 2, 3]) {
    const troops = layout.troops.filter(unit => unit.team === team);
    assert.equal(troops.length, 40);
    for (const kind of ['footman', 'archer', 'musketeer', 'knight']) {
      assert.equal(troops.filter(unit => unit.kind === kind).length, 10);
    }
    assert.equal(layout.heroes.filter(hero => hero.team === team).length, 1);
  }
  for (const unit of [...layout.troops, ...layout.heroes]) {
    assert.ok(Math.hypot(unit.x - center.x, unit.z - center.z) < 10, 'every army should fit in the central camera view');
    assert.ok(Number.isFinite(unit.facing));
  }
});

test('full-army bench camera follows the fight centroid and ignores invalid positions', () => {
  assert.deepEqual(benchFightCentroid([{ x: -4, z: 2 }, { x: 8, z: 6 }, { x: Number.NaN, z: 3 }], { x: 20, z: 30 }), { x: 2, z: 4 });
  assert.deepEqual(benchFightCentroid([], { x: 20, z: 30 }), { x: 20, z: 30 });
});

test('full-army bench zoom frames the arena and its reset radius at 1920 by 1080', () => {
  const center = { x: 12, z: -8 }, zoom = 84, tilt = 55 * Math.PI / 180;
  const camera = new THREE.PerspectiveCamera(40, 1920 / 1080, 1, 1000);
  const distance = zoom / (2 * Math.tan(20 * Math.PI / 180));
  camera.position.set(center.x, distance * Math.sin(tilt), center.z + distance * Math.cos(tilt));
  camera.lookAt(new THREE.Vector3(center.x, 0, center.z)); camera.updateMatrixWorld();
  const points = Array.from({ length: 8 }, (_, index) => ({
    x: center.x + Math.cos(index * Math.PI / 4) * 18,
    z: center.z + Math.sin(index * Math.PI / 4) * 18,
  }));
  for (const point of points) {
    const projected = new THREE.Vector3(point.x, 1, point.z).project(camera);
    assert.ok(cameraPointInFrustum(projected.x, projected.y, projected.z), `point at ${point.x.toFixed(1)},${point.z.toFixed(1)} should remain in view`);
  }
});

test('explicit session quality overrides the saved quality selected by the HUD', () => {
  assert.equal(resolveInitialQuality('high', 'low'), 'high');
  assert.equal(resolveInitialQuality(undefined, 'medium'), 'medium');
});

test('camera-frustum helper excludes projected points behind the camera and beyond any clip plane', () => {
  assert.equal(cameraPointInFrustum(0, 0, 0), true);
  assert.equal(cameraPointInFrustum(-1, 1, -1), true);
  assert.equal(cameraPointInFrustum(1.01, 0, 0), false);
  assert.equal(cameraPointInFrustum(0, -1.01, 0), false);
  assert.equal(cameraPointInFrustum(0, 0, 1.01), false);
  assert.equal(cameraPointInFrustum(0, 0, Number.NaN), false);
});

test('late-afternoon key position has a 30 to 35 degree south-west elevation', () => {
  const focus = { x: 12, z: -8 };
  const light = lateAfternoonKeyPosition(focus);
  assert.ok(light.x < focus.x, 'key should come from the west');
  assert.ok(light.z > focus.z, 'key should come from the south');
  const elevation = Math.atan2(light.y, Math.hypot(light.x - focus.x, light.z - focus.z)) * 180 / Math.PI;
  assert.ok(elevation >= 30 && elevation <= 35, `expected a low sun, got ${elevation.toFixed(1)} degrees`);
});

test('land smoke selection rejects water positions, removes duplicates, and honors its cap', () => {
  const candidates = [{ x: 0, z: 0 }, { x: 0.4, z: 0.3 }, { x: 8, z: 0 }, { x: 16, z: 0 }];
  const land = landSmokePositions(candidates, point => point.x !== 8, 2);
  assert.deepEqual(land, [{ x: 0, z: 0 }, { x: 16, z: 0 }]);
  assert.deepEqual(landSmokePositions([{ x: 8, z: 0 }, { x: 7, z: 0 }], point => point.x < 10, 2, 2), [{ x: 7, z: 0 }]);
});

test('team recolour uses the view palette', () => {
  TEAMS.forEach((_, index) => assert.equal(teamColour(index), teamHex(index)));
});

test('generated manifest points only at existing runtime files and credits cover used packs', () => {
  const manifest = JSON.parse(readFileSync(path.join(process.cwd(), 'public/models/manifest.json'), 'utf8')) as Record<string, unknown>;
  const paths: string[] = [];
  const collect = (value: unknown) => { if (typeof value === 'string' && value.startsWith('models/')) paths.push(value); else if (Array.isArray(value)) value.forEach(collect); else if (value && typeof value === 'object') Object.values(value).forEach(collect); };
  collect(manifest);
  for (const file of paths) assert.equal(existsSync(path.join(process.cwd(), 'public', file)), true, file);
  const credits = readFileSync(path.join(process.cwd(), 'docs/asset-credits.md'), 'utf8');
  assert.match(credits, /Character Pack/);
  assert.match(credits, /Medieval Hexagon Pack/);
  assert.match(credits, /CC0 1\.0/);
  assert.match(credits, /Quaternius/);
});

test('view asset lookups are keys in the generated manifest', () => {
  const manifest = JSON.parse(readFileSync(path.join(process.cwd(), 'public/models/manifest.json'), 'utf8')) as {
    characters: Record<string, string>; buildings: Record<string, string>; gates: Record<string, string>;
  };
  for (const kind of ['hero', 'footman', 'archer', 'musketeer', 'knight'] as Kind[]) {
    const key = assetForKind(kind).asset;
    assert.ok(manifest.characters[key], `missing character manifest key ${key} for ${kind}`);
  }
  for (const building of ['barracks', 'crafting', 'goldmine', 'forest', 'quarry'] as StructureId[]) {
    for (const level of [0, 1, 2, 3]) {
      const key = assetForStructure(building, level).asset;
      assert.ok(manifest.buildings[key], `missing building manifest key ${key} for ${building}/${level}`);
    }
  }
  assert.ok(manifest.buildings[assetForKeep(1).asset], 'missing Keep asset mapping');
  assert.ok(manifest.gates[GATE_ASSETS.wall]);
  assert.ok(manifest.gates[GATE_ASSETS.gate]);
});

test('generated animation samplers have valid value counts and all mapped clips exist', () => {
  const bytes = readFileSync(path.join(process.cwd(), 'public/models/characters/animations.glb'));
  const jsonLength = bytes.readUInt32LE(12);
  const gltf = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8').trim()) as {
    animations: { name?: string; channels: { sampler: number }[]; samplers: { input: number; output: number; interpolation?: string }[] }[];
    accessors: { count: number }[];
  };
  const names = new Set(gltf.animations.map(animation => animation.name));
  for (const animation of gltf.animations) for (const channel of animation.channels) {
    const sampler = animation.samplers[channel.sampler];
    const input = gltf.accessors[sampler.input].count, output = gltf.accessors[sampler.output].count;
    assert.equal(output, input * (sampler.interpolation === 'CUBICSPLINE' ? 3 : 1), `${animation.name} sampler count`);
  }
  for (const clip of ['Idle', 'Running_A', '1H_Melee_Attack_Chop', '2H_Melee_Attack_Chop', '2H_Melee_Attack_Slice', '1H_Ranged_Shoot', 'Death_A', 'Hit_A', 'Spellcast_Shoot']) assert.ok(names.has(clip), clip);
});

test('runtime model cloning and skinned merging preserve valid material shapes', () => {
  const source = new THREE.Group();
  source.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
  const bone = new THREE.Bone();
  const skeleton = new THREE.Skeleton([bone]);
  for (let i = 0; i < 2; i++) {
    const skinned = new THREE.SkinnedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
    skinned.add(bone.clone());
    skinned.bind(skeleton);
    source.add(skinned);
  }
  const cloned = cloneRuntimeModel(source, '#ff0000');
  mergeSkinnedMeshes(cloned);
  const meshes: THREE.Mesh[] = [];
  cloned.traverse(object => { if (object instanceof THREE.Mesh) meshes.push(object); });
  assert.equal(meshes.filter(mesh => mesh instanceof THREE.SkinnedMesh).length, 1);
  for (const mesh of meshes) assert.equal(Array.isArray(mesh.material), false);
});

test('freezing a building preserves dynamic health-bar transforms', () => {
  const building = new THREE.Group(), bar = new THREE.Group(), fill = new THREE.Mesh(new THREE.BoxGeometry(1, 0.1, 0.1), new THREE.MeshBasicMaterial());
  bar.userData.dynamic = true; bar.position.y = 4; bar.add(fill); building.add(bar); freezeStaticObject(building);
  const before = fill.matrixWorld.clone(); fill.scale.x = 0.5; bar.updateMatrixWorld(true);
  assert.notDeepEqual(fill.matrixWorld.elements, before.elements);
});

test('selection lift restores the exact base emissive after repeated toggles', () => {
  const material = new THREE.MeshStandardMaterial({ color: '#78909c', emissive: '#102030', emissiveIntensity: 0.07 });
  const originalColor = material.emissive.getHex(), originalIntensity = material.emissiveIntensity;
  setSelectionEmissive(material, true); setSelectionEmissive(material, false); setSelectionEmissive(material, true); setSelectionEmissive(material, false);
  assert.equal(material.emissive.getHex(), originalColor); assert.equal(material.emissiveIntensity, originalIntensity);
});

test('hit flash composes with target flash and selection lift, then restores the base emissive', () => {
  const root = new THREE.Group(), material = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#101820', emissiveIntensity: 0.1 });
  root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material));
  const baseColor = material.emissive.getHex(), baseIntensity = material.emissiveIntensity;

  setSelectionLift(root, true);
  setOrderTargetFlash(root, true, 0, 1);
  assert.equal(material.emissive.getHex(), new THREE.Color('#fff1c8').getHex(), 'the hit pulse overrides the selected emissive briefly');
  setOrderTargetFlash(root, true, 0.5, 0);
  const targetColor = material.emissive.getHex();
  assert.notEqual(targetColor, baseColor, 'the target flash reappears after the hit pulse');
  setOrderTargetFlash(root, true, 0, 0);
  assert.equal(material.emissive.getHex(), new THREE.Color('#3d6b45').getHex(), 'selection lift remains active');
  setSelectionLift(root, false);
  assert.equal(material.emissive.getHex(), baseColor);
  assert.equal(material.emissiveIntensity, baseIntensity);
});

test('selection lift does not add meshes and is a no-op when the state is unchanged', () => {
  const source = new THREE.Group(), bone = new THREE.Bone(); bone.name = 'root'; source.add(bone);
  const skeleton = new THREE.Skeleton([bone]), geometry = new THREE.BoxGeometry(1, 1, 1); geometry.translate(0, 0.5, 0);
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(Array.from({ length: count }, () => [1, 0, 0, 0]).flat()), 4));
  const body = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial()); body.bind(skeleton); bone.add(body);
  const rig = createAssetTroop({ characters: { character_knight: source }, buildings: {}, gates: {}, nature: [], animations: [], teamUvRegions: {}, characterTeamMeshes: {} } as never, { kind: 'footman', team: 0 } as never).root;
  let meshCount = 0; rig.traverse(object => { if (object instanceof THREE.Mesh) meshCount++; });
  assert.equal(setSelectionLift(rig, false), true);
  assert.equal(setSelectionLift(rig, false), false);
  assert.equal(setSelectionLift(rig, true), true);
  assert.equal(setSelectionLift(rig, true), false);
  assert.equal(setSelectionLift(rig, false), true);
  let finalMeshCount = 0; rig.traverse(object => { if (object instanceof THREE.Mesh) finalMeshCount++; });
  assert.equal(finalMeshCount, meshCount);
});

test('boss helmet stays non-emissive while the dedicated visor owns the glow', () => {
  const source = new THREE.Group(), rootBone = new THREE.Bone(), head = new THREE.Bone();
  rootBone.name = 'root'; head.name = 'head'; rootBone.add(head); source.add(rootBone);
  const skeleton = new THREE.Skeleton([rootBone, head]);
  const geometry = new THREE.BoxGeometry(0.8, 2, 0.5); geometry.translate(0, 1, 0);
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(Array.from({ length: count }, () => [1, 0, 0, 0]).flat()), 4));
  const body = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial()); body.bind(skeleton); rootBone.add(body);
  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.4, 0.7), new THREE.MeshStandardMaterial({ color: '#223344', emissive: '#ff7a18', emissiveIntensity: 3 })); helmet.name = 'Knight_Helmet'; head.add(helmet);
  const assets = { characters: { character_knight: source }, buildings: {}, gates: {}, nature: [], animations: [], teamUvRegions: {}, characterTeamMeshes: {} } as never;
  const rig = createBoss(assets, { kind: 'boss', team: 0 } as never);
  const resultHelmet = rig.root.getObjectByName('Knight_Helmet') as THREE.Mesh;
  const resultMaterial = resultHelmet.material as THREE.MeshStandardMaterial;
  assert.equal(resultMaterial.emissive.getHex(), 0); assert.equal(resultMaterial.emissiveIntensity, 0);
  assert.ok(rig.root.getObjectByName('boss_orange_visor'));
});

test('GLTF dressing points are kept off walkable terrain', () => {
  for (const { x, z } of MAPS.default.dressing.filter(point => !walkableOnMap(point, MAPS.default))) assert.equal(walkableOnMap({ x, z }, MAPS.default), false, `dressing point ${x},${z} is walkable`);
});

test('static map label positions stay attached to their intended landmarks', () => {
  assert.deepEqual(MAPS.default.labels.merchant, { x: -85, z: -13 });
  assert.deepEqual(MAPS.default.labels.boss, { x: 0, z: 57.5 });
  assert.deepEqual(MAPS.default.labels.villages[3], { x: 240, z: 267.5 });
});

test('generated character GLBs retain the props selected by each unit mapping', () => {
  const manifest = JSON.parse(readFileSync(path.join(process.cwd(), 'public/models/manifest.json'), 'utf8')) as { characters: Record<string, string> };
  const jsonFor = (kind: Kind) => {
    const bytes = readFileSync(path.join(process.cwd(), 'public', manifest.characters[assetForKind(kind).asset]));
    const length = bytes.readUInt32LE(12);
    return JSON.parse(bytes.subarray(20, 20 + length).toString('utf8').trim()) as { nodes?: { name?: string }[] };
  };
  const expected: [Kind, string[]][] = [
    ['footman', ['1H_Sword', 'Round_Shield', 'Knight_Helmet']],
    ['archer', ['1H_Crossbow', 'Rogue_Head_Hooded']],
    ['musketeer', ['Rogue_Cape']],
    ['hero', ['1H_Axe', 'Barbarian_Cape', 'Barbarian_Hat']],
    ['knight', ['2H_Sword', 'Knight_Cape', 'Knight_Helmet']],
  ];
  for (const [kind, names] of expected) {
    const nodes = new Set((jsonFor(kind).nodes ?? []).map(node => node.name));
    for (const name of names) assert.ok(nodes.has(name), `${kind} is missing ${name}`);
  }
  assert.ok(assetForKind('musketeer').props?.includes('procedural_musket'));
});

test('constructed character rigs keep visible props on bones and ground the body', () => {
  const kinds: Kind[] = ['footman', 'archer', 'musketeer', 'hero', 'knight'];
  const source = (names: string[]) => {
    const root = new THREE.Group(), hip = new THREE.Bone(), head = new THREE.Bone(), hand = new THREE.Bone(), handLeft = new THREE.Bone();
    hip.name = 'root'; head.name = 'head'; hand.name = 'handr'; handLeft.name = 'handl'; head.position.y = 2.1; hand.position.set(0.4, 1.3, 0); handLeft.position.set(-0.4, 1.3, 0); root.add(hip); hip.add(head, hand, handLeft);
    const skeleton = new THREE.Skeleton([hip, head, hand, handLeft]);
    const bodyGeometry = new THREE.BoxGeometry(0.8, 2.78, 0.5); bodyGeometry.translate(0, 1, 0);
    const vertexCount = bodyGeometry.getAttribute('position').count;
    bodyGeometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(vertexCount * 4), 4));
    bodyGeometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(Array.from({ length: vertexCount }, () => [1, 0, 0, 0]).flat()), 4));
    const body = new THREE.SkinnedMesh(bodyGeometry, new THREE.MeshStandardMaterial()); body.bind(skeleton); hip.add(body);
    for (const name of names) { const prop = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), new THREE.MeshStandardMaterial()); prop.name = name; (name.includes('Helmet') || name.includes('Hat') || name.includes('Hood') ? head : name.includes('Sword') || name.includes('Crossbow') ? hand : handLeft).add(prop); }
    return root;
  };
  const assets = { characters: {} as Record<string, THREE.Group>, buildings: {}, gates: {}, nature: [], animations: [], teamUvRegions: {}, characterTeamMeshes: {} } as never;
  const mappings: [Kind, string, string[]][] = [
    ['footman', 'character_knight', ['1H_Sword', 'Round_Shield', 'Knight_Helmet']],
    ['archer', 'character_rogue_hooded', ['1H_Crossbow', 'Rogue_Head_Hooded']],
    ['musketeer', 'character_rogue', ['Rogue_Cape']],
    ['hero', 'character_barbarian', ['1H_Axe', 'Barbarian_Cape', 'Barbarian_Hat']],
    ['knight', 'character_knight', ['2H_Sword', 'Knight_Cape', 'Knight_Helmet']],
  ];
  const sourceNames = new Map<string, Set<string>>();
  for (const [, asset, names] of mappings) sourceNames.set(asset, new Set([...(sourceNames.get(asset) ?? []), ...names]));
  for (const [asset, names] of sourceNames) assets.characters[asset] = source([...names]);
  for (const [kind, asset, names] of mappings) {
    const unit = { kind, team: 0 } as never;
    const rig = createAssetTroop(assets, unit);
    rig.root.updateMatrixWorld(true);
    const propName = kind === 'musketeer' ? 'procedural_musket' : names.find(name => /Sword|Crossbow|Axe/.test(name)) ?? names.find(name => /Helmet|Hat|Hood/.test(name))!;
    const prop = rig.root.getObjectByName(propName);
    assert.ok(prop, `${kind} rig is missing expected prop ${propName}`);
    let ancestor = prop.parent, hasBone = false; while (ancestor) { hasBone ||= ancestor instanceof THREE.Bone; ancestor = ancestor.parent; }
    assert.equal(prop.visible, true); assert.equal(hasBone, true, `${kind} prop lost its bone parent`);
    const propBox = new THREE.Box3().setFromObject(prop), body = rig.root.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh;
    const bodyBox = new THREE.Box3().setFromObject(body);
    assert.ok(propBox.min.y > (bodyBox.min.y + bodyBox.max.y) / 2, `${kind} prop is not above body mid-height`);
    assert.ok(Math.abs(bodyBox.min.y) < 0.03, `${kind} body is not grounded: ${bodyBox.min.y}`);
  }
});

test('cavalry keeps a visible seated rider on the horse back', () => {
  const riderRoot = new THREE.Group(), hip = new THREE.Bone(), head = new THREE.Bone(), hand = new THREE.Bone();
  hip.name = 'hips'; head.name = 'head'; hand.name = 'handr'; hip.add(head, hand); riderRoot.add(hip);
  const riderSkeleton = new THREE.Skeleton([hip, head, hand]);
  const riderGeometry = new THREE.BoxGeometry(0.8, 2.78, 0.5); riderGeometry.translate(0, 1, 0);
  const riderVertices = riderGeometry.getAttribute('position').count;
  riderGeometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(riderVertices * 4), 4));
  riderGeometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(Array.from({ length: riderVertices }, () => [1, 0, 0, 0]).flat()), 4));
  const riderBody = new THREE.SkinnedMesh(riderGeometry, new THREE.MeshStandardMaterial()); riderBody.bind(riderSkeleton); hip.add(riderBody);
  const horse = new THREE.Group(), back = new THREE.Bone(), horseHead = new THREE.Bone(); back.name = 'Torso3'; back.position.y = 1.3; horseHead.name = 'Head'; horseHead.position.z = 4.8; horse.add(back, horseHead);
  const horseSkeleton = new THREE.Skeleton([back]);
  const horseGeometry = new THREE.BoxGeometry(1.8, 1.4, 4.8); horseGeometry.translate(0, 0.7, 0);
  const horseVertices = horseGeometry.getAttribute('position').count;
  horseGeometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(horseVertices * 4), 4));
  horseGeometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(Array.from({ length: horseVertices }, () => [1, 0, 0, 0]).flat()), 4));
  const horseBody = new THREE.SkinnedMesh(horseGeometry, new THREE.MeshStandardMaterial()); horseBody.bind(horseSkeleton); horse.add(horseBody);
  const assets = { characters: { character_knight: riderRoot }, buildings: {}, gates: {}, nature: [], animations: [], teamUvRegions: {}, characterTeamMeshes: {}, horse, horseAnimations: [] } as never;
  const rig = createCavalry(assets, { kind: 'knight', team: 0 } as never);
  rig.root.updateMatrixWorld(true);
  const footman = createAssetTroop(assets, { kind: 'footman', team: 0 } as never);
  footman.root.updateMatrixWorld(true);
  const horseHeadPosition = rig.root.getObjectByName('Head')!.getWorldPosition(new THREE.Vector3());
  const horseForward = horseHeadPosition.sub(rig.root.getWorldPosition(new THREE.Vector3())).setY(0).normalize();
  const footmanForward = new THREE.Vector3(0, 0, 1).applyQuaternion(footman.root.quaternion).setY(0).normalize();
  assert.ok(horseForward.dot(footmanForward) > 0.99, `horse and footman face different directions: ${horseForward.toArray()} vs ${footmanForward.toArray()}`);
  const mountedBody = rig.root.getObjectByName('rider_mount')?.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh | undefined;
  assert.ok(mountedBody, 'cavalry rider body is missing');
  assert.equal(mountedBody.visible, true);
  const riderBox = new THREE.Box3().setFromObject(mountedBody), horseBox = new THREE.Box3().setFromObject(horseBody);
  const hips = rig.rider?.getObjectByName('hips') ?? rig.rider?.getObjectByName('root');
  assert.ok(hips, 'cavalry rider hips bone is missing');
  const hipsPosition = hips.getWorldPosition(new THREE.Vector3()), backPosition = rig.horseBack!.getWorldPosition(new THREE.Vector3());
  assert.ok(Math.abs(hipsPosition.y - backPosition.y) <= 0.3, `rider hips are not seated on the horse back: ${hipsPosition.y} vs ${backPosition.y}`);
  assert.ok(riderBox.max.y >= horseBox.max.y + 0.8, 'rider does not rise sufficiently above the horse body');
  assert.ok(Math.abs((riderBox.min.x + riderBox.max.x) / 2 - (horseBox.min.x + horseBox.max.x) / 2) < 0.3, 'rider is not centred over the horse');
  const blanket = rig.root.getObjectByName('team_saddle_blanket'); assert.ok(blanket, 'cavalry blanket is missing');
  const blanketSize = new THREE.Box3().setFromObject(blanket).getSize(new THREE.Vector3()), horseSize = horseBox.getSize(new THREE.Vector3());
  assert.ok(blanketSize.x * blanketSize.z < horseSize.x * horseSize.z, 'saddle blanket footprint is not smaller than the horse');
});
