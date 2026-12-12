import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MAPS } from '../src/game/maps';
import { CartoonArt } from '../src/view/cartoon-art';
import { battleScarCap, capBattleScars, hueDegrees, laneRutSegments, planWildGroundPatches, saturation, value, WORLD_GRADE_BALANCE, WORLD_PALETTE } from '../src/view/terrain-palette';

test('world palette stays muted and visible after the warm grade', () => {
  assert.deepEqual(WORLD_GRADE_BALANCE, [1.0, 1.22, 1.8]);
  assert.equal(WORLD_PALETTE.laneOchre, '#B3AD87');
  assert.equal(WORLD_PALETTE.laneRut, '#949A91');
  assert.equal(WORLD_PALETTE.dryStraw, '#A39A78');
  assert.equal(WORLD_PALETTE.water, '#65797C');
  assert.equal(WORLD_PALETTE.siltBank, '#7A7A70');
  assert.equal(WORLD_PALETTE.grassOlive, '#6D7859');
  assert.equal(WORLD_PALETTE.grassDark, '#626856');
  assert.equal(WORLD_PALETTE.grassScrub, '#858A6A');
  for (const [name, hex] of Object.entries(WORLD_PALETTE)) {
    assert.ok(saturation(hex) < 0.4, `${name} ${hex} is too saturated`);
    if (name !== 'oldBlood') {
      assert.ok(value(hex) >= 0.4, `${name} ${hex} is too close to black`);
      assert.ok(value(hex) <= 0.82, `${name} ${hex} is too bright for the muted world`);
    }
  }
  assert.ok(value(WORLD_PALETTE.fieldLoam) >= 0.55, 'loam stays mid-value after low-sun shading');
  assert.ok(saturation(WORLD_PALETTE.fieldLoam) < 0.1, 'loam remains neutral grey-brown under the warm key');
  assert.ok(value(WORLD_PALETTE.dryOchre) >= value(WORLD_PALETTE.fieldLoam) + 0.1, 'roads stay clearly lighter than the loam');
  assert.ok(value(WORLD_PALETTE.roadRut) < value(WORLD_PALETTE.dryOchre) && value(WORLD_PALETTE.roadRut) > value(WORLD_PALETTE.dryOchre) - 0.08, 'ruts stay only slightly darker than the lane');
  assert.ok(value(WORLD_PALETTE.mossOlive) >= 0.48 && value(WORLD_PALETTE.mossOlive) < value(WORLD_PALETTE.fieldLoam) - 0.04, 'wild ground stays visible, green, and cooler than walkable ground');
  assert.ok(value(WORLD_PALETTE.darkOlive) >= 0.48 && value(WORLD_PALETTE.darkOlive) < value(WORLD_PALETTE.mossOlive), 'woods stay dark olive without collapsing toward black');
  assert.ok(value(WORLD_PALETTE.water) > 0.4 && value(WORLD_PALETTE.water) < value(WORLD_PALETTE.fieldLoam) - 0.04, 'water is visible and value-separated from the loam');
  assert.ok(value(WORLD_PALETTE.shallowWater) > value(WORLD_PALETTE.water) + 0.15, 'the silt shoreline reads lighter than the deep water');
  assert.ok(value(WORLD_PALETTE.waterSheen) > value(WORLD_PALETTE.water) + 0.1, 'sky glints remain visible on the water surface');
  assert.ok(hueDegrees(WORLD_PALETTE.mossOlive) >= 90 && hueDegrees(WORLD_PALETTE.mossOlive) <= 130, 'the warm grade needs a greener albedo so moss still reads olive-green');
  assert.ok(hueDegrees(WORLD_PALETTE.darkOlive) >= 90 && hueDegrees(WORLD_PALETTE.darkOlive) <= 130, 'tree canopies stay in the cool green range');
  assert.ok(hueDegrees(WORLD_PALETTE.grassOlive) < hueDegrees(WORLD_PALETTE.mossOlive), 'walkable olive grass is warmer than the moss skirt');
  assert.ok(hueDegrees(WORLD_PALETTE.grassDark) < hueDegrees(WORLD_PALETTE.darkOlive), 'walkable dark grass is warmer than the tree olive');
  assert.ok(hueDegrees(WORLD_PALETTE.grassScrub) < hueDegrees(WORLD_PALETTE.scrubOlive), 'walkable scrub is warmer than the tree scrub');
  assert.ok(hueDegrees(WORLD_PALETTE.water) >= 185 && hueDegrees(WORLD_PALETTE.water) <= 225, 'water stays in a cool, muted slate range');
  assert.ok(hueDegrees(WORLD_PALETTE.water) > hueDegrees(WORLD_PALETTE.mossOlive) + 60, 'water remains cooler than every land surface');
});

test('wild ground patches cover 40–60% of eligible non-lane ground', () => {
  const { arena, lanes, boss, merchant } = MAPS.default;
  const plan = planWildGroundPatches(
    { x: arena.x, z: arena.z, width: arena.half * 2, depth: arena.half * 2 },
    lanes,
    [
      { x: boss.x, z: boss.z, radius: boss.radius + 4 },
      { x: merchant.x, z: merchant.z, radius: merchant.radius + 4 },
    ],
  );
  assert.ok(plan.eligibleCells >= 8, 'the open arena should contain enough non-lane cells for broad variation');
  const greenCoverage = plan.grassArea / plan.eligibleArea;
  assert.ok(greenCoverage >= 0.4 && greenCoverage <= 0.6, `olive patches cover ${(greenCoverage * 100).toFixed(1)}%`);
  assert.ok(plan.patches.some(patch => patch.kind === 'hollow'), 'some ground stays darker in shallow hollows');
  assert.ok(plan.patches.some(patch => patch.kind === 'scrub'), 'some olive patches use scrub variation');
});

test('baked terrain keeps vertex colours enabled in one merged mesh', () => {
  const art = new CartoonArt(), group = new THREE.Group(), geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 0, 1], 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute([0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1], 3));
  geometry.setIndex([0, 1, 2]);
  group.add(new THREE.Mesh(geometry, art.material(WORLD_PALETTE.fieldLoam)));
  art.bake(group);
  assert.equal(group.children.length, 1, 'vertex-coloured terrain stays in one baked mesh');
  const baked = group.children[0] as THREE.Mesh;
  assert.ok(baked.material instanceof THREE.MeshPhongMaterial);
  assert.equal(baked.material.vertexColors, true, 'the baked terrain material samples per-vertex colours');
  const retainedColors = Array.from(baked.geometry.getAttribute('color').array);
  const expectedColors = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
  assert.ok(retainedColors.every((color, index) => Math.abs(color - expectedColors[index]) < 1e-6), 'the patch colours survive geometry merging');
  geometry.dispose();
  art.disposeObject(group);
});

test('world bakes multiply perceived vertex colours by the grade balance', () => {
  const art = new CartoonArt(), group = new THREE.Group(), geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 0, 1], 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  geometry.setIndex([0, 1, 2]);
  group.add(new THREE.Mesh(geometry, art.material(WORLD_PALETTE.laneOchre)));
  art.bake(group, { world: true });
  const baked = group.children[0] as THREE.Mesh, material = baked.material as THREE.MeshPhongMaterial;
  assert.ok(material.color.equals(new THREE.Color().setRGB(...WORLD_GRADE_BALANCE)));
  assert.equal(material.vertexColors, true);
  geometry.dispose();
  art.disposeObject(group);
});

test('lane rut marks follow Map lanes but break into irregular tracks', () => {
  const lane = MAPS.default.lanes[0];
  const segments = laneRutSegments(lane);
  const laneLength = Math.hypot(lane.to.x - lane.from.x, lane.to.z - lane.from.z);
  assert.ok(segments.length > 12, 'ruts should be short patches, not two full-lane rails');
  assert.deepEqual(new Set(segments.map(segment => segment.track)), new Set([-1, 1]));
  assert.ok(segments.every(segment => Math.hypot(segment.to.x - segment.from.x, segment.to.z - segment.from.z) < laneLength * 0.12));
  assert.ok(segments.every(segment => segment.width >= 0.45 && segment.width <= 1.1));
  assert.ok(new Set(segments.map(segment => segment.width)).size > 3, 'rut widths should vary');
});

test('battle scars retain the newest decals within each quality tier cap', () => {
  const scars = Array.from({ length: 301 }, (_, id) => ({ id }));
  assert.equal(battleScarCap('low'), 60);
  assert.equal(battleScarCap('medium'), 150);
  assert.equal(battleScarCap('high'), 300);
  for (const quality of ['low', 'medium', 'high'] as const) {
    const retained = capBattleScars(scars, quality);
    assert.equal(retained.length, battleScarCap(quality));
    assert.equal(retained.at(-1)?.id, 300, 'the newest scar should remain');
    assert.equal(retained[0].id, 301 - battleScarCap(quality));
  }
});
