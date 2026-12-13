import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  collapseDustFadeDuration,
  collapseDustOpacity,
  criticalSmokeCard,
  DENSE_SMOKE_WISPS,
  denseSmokeMeanAlpha,
  flameSlotPlacements,
  screenShakeOffset,
  structureDamageStage,
  structureRubbleLayout,
  type ScreenShakeEvent,
} from '../src/view/structure-damage';
import { StructureEffects } from '../src/view/structure-effects';
import { combatVfxCaps } from '../src/view/graphics';

test('structure damage follows the HP bands in the art bible', () => {
  assert.equal(structureDamageStage(1), 'intact');
  assert.equal(structureDamageStage(0.67), 'intact');
  assert.equal(structureDamageStage(0.66), 'damaged');
  assert.equal(structureDamageStage(0.34), 'damaged');
  assert.equal(structureDamageStage(0.33), 'critical');
  assert.equal(structureDamageStage(0.01), 'critical');
  assert.equal(structureDamageStage(0), 'destroyed');
});

test('structure damage clamps out-of-range and non-finite HP fractions', () => {
  assert.equal(structureDamageStage(1.5), 'intact');
  assert.equal(structureDamageStage(-0.2), 'destroyed');
  assert.equal(structureDamageStage(Number.NaN), 'intact');
});

test('screen shake begins at its event amplitude and decays smoothly to zero', () => {
  const event: ScreenShakeEvent = { amplitude: 0.15, duration: 0.25, startedAt: 4 };
  const magnitude = (offset: { x: number; z: number }) => Math.hypot(offset.x, offset.z);
  assert.ok(Math.abs(magnitude(screenShakeOffset([event], 4)) - 0.15) < 1e-9);
  const half = magnitude(screenShakeOffset([event], 4.125));
  assert.ok(half > 0 && half < 0.15);
  assert.deepEqual(screenShakeOffset([event], 4.25), { x: 0, z: 0 });
});

test('overlapping screen shakes never exceed the largest active envelope', () => {
  const events: ScreenShakeEvent[] = [
    { amplitude: 0.15, duration: 0.25, startedAt: 8 },
    { amplitude: 0.3, duration: 0.6, startedAt: 8 },
  ];
  const offset = screenShakeOffset(events, 8.18);
  assert.ok(Math.hypot(offset.x, offset.z) <= 0.3 + 1e-9);
  assert.deepEqual(screenShakeOffset(events, 8.61), { x: 0, z: 0 });
});

test('Keep rubble forms a broad stone mound within its footprint', () => {
  const footprint = 10;
  const mound = structureRubbleLayout(footprint, 'mound');
  const width = Math.max(...mound.map(piece => piece.x + piece.scaleX)) - Math.min(...mound.map(piece => piece.x - piece.scaleX));
  const corePieces = mound.filter(piece => piece.scaleX >= footprint * 0.08);
  const coreWidth = Math.max(...corePieces.map(piece => piece.x + piece.scaleX)) - Math.min(...corePieces.map(piece => piece.x - piece.scaleX));
  const height = Math.max(...mound.map(piece => piece.y + piece.scaleY));
  assert.ok(coreWidth >= footprint * 0.78, `main rubble covers ${coreWidth} of its ${footprint}-unit footprint`);
  assert.ok(width >= footprint * 0.9 && width <= footprint, `outer stones reach ${width} within ${footprint}-unit footprint`);
  assert.ok(height >= 1.5 && height <= 2.5, `mound peaks at ${height} units`);
});

test('Gate rubble spans the opening while its highest stone stays below 0.3 units', () => {
  const spanWidth = 26;
  const span = structureRubbleLayout(spanWidth, 'span');
  const width = Math.max(...span.map(piece => piece.x + piece.scaleX)) - Math.min(...span.map(piece => piece.x - piece.scaleX));
  const maxTop = Math.max(...span.map(piece => piece.y + piece.scaleY));
  assert.ok(width >= spanWidth, `rubble spans ${width} across the ${spanWidth}-unit opening`);
  assert.ok(maxTop < 0.3, `rubble top is ${maxTop} units`);
});

test('a restored structure removes its collapse dust and persistent rubble', () => {
  const effects = new StructureEffects(new THREE.Scene());
  try {
    effects.startCollapse({ id: 17, x: 0, z: 0, height: 8, footprintWidth: 10, baseY: 0.24, startedAt: 0, duration: 1,
      spanDrop: true, spanAxisX: 1, spanAxisZ: 0 });
    effects.update([], 1, new THREE.PerspectiveCamera());
    assert.equal(effects.rubbleSiteCount, 1);
    effects.removeStructure(17);
    effects.update([], 1.1, new THREE.PerspectiveCamera());
    assert.equal(effects.rubbleSiteCount, 0);
  } finally {
    effects.dispose();
  }
});

test('Keep rubble mixes big blocks, small stones and varied tones in a low profile', () => {
  const mound = structureRubbleLayout(10, 'mound');
  assert.ok(mound.length >= 18, `expected varied rubble pile, got ${mound.length} pieces`);
  const widths = mound.map(piece => piece.scaleX);
  assert.ok(Math.max(...widths) >= Math.min(...widths) * 2.5, 'rubble varies between big blocks and small stones');
  const tones = new Set(mound.map(piece => piece.tone));
  assert.ok(tones.has('stone') && tones.has('darkStone') && tones.has('charred') && tones.has('roof'));
  const greyCount = mound.filter(piece => piece.tone === 'stone' || piece.tone === 'darkStone').length;
  const charredCount = mound.filter(piece => piece.tone === 'charred').length;
  const roofCount = mound.filter(piece => piece.tone === 'roof').length;
  assert.ok(greyCount / mound.length >= 0.65, `grey stone share ${greyCount / mound.length}`);
  assert.ok(charredCount / mound.length <= 0.2, `charred share ${charredCount / mound.length}`);
  assert.ok(roofCount / mound.length <= 0.1, `roof share ${roofCount / mound.length}`);
  const tops = mound.map(piece => piece.y + piece.scaleY);
  const averageTop = tops.reduce((sum, top) => sum + top, 0) / tops.length;
  assert.ok(averageTop < 1.3, `low profile average top ${averageTop} avoids a uniform dome`);
});

test('Gate rubble includes varied stone sizes and charred/roof tones below 0.3 units', () => {
  const span = structureRubbleLayout(26, 'span');
  assert.ok(span.length >= 14);
  const tones = new Set(span.map(piece => piece.tone));
  assert.ok(tones.has('darkStone') && tones.has('charred') && tones.has('roof'));
  assert.ok(Math.max(...span.map(piece => piece.scaleX)) > Math.min(...span.map(piece => piece.scaleX)) * 1.5);
});

test('critical smoke rises to twice structure height, leans ~25° downwind, widens and fades', () => {
  const height = 9;
  const nearSource = criticalSmokeCard(0.05, height);
  const mid = criticalSmokeCard(0.5, height);
  const nearTop = criticalSmokeCard(0.95, height);
  assert.ok(nearSource.opacity >= 0.9 && nearSource.opacity <= 0.99, `source opacity ${nearSource.opacity}`);
  assert.ok(nearTop.opacity >= 0.3 && nearTop.opacity <= 0.42, `top opacity ${nearTop.opacity}`);
  assert.ok(nearTop.opacity < nearSource.opacity * 0.45, 'smoke fades with height');
  const lowSource = criticalSmokeCard(0.05, height, true);
  const lowTop = criticalSmokeCard(0.95, height, true);
  assert.ok(lowSource.opacity >= 0.75 && lowSource.opacity <= 0.85, `low source opacity ${lowSource.opacity}`);
  assert.ok(lowTop.opacity >= 0.26 && lowTop.opacity <= 0.34, `low top opacity ${lowTop.opacity}`);
  assert.ok(nearTop.rise >= height * 1.85 && nearTop.rise <= height * 2.15, `top rise ${nearTop.rise}`);
  assert.ok(nearTop.width > nearSource.width * 1.6, 'plume widens as it rises');
  const leanAngleDeg = Math.atan2(nearTop.lean - nearSource.lean, nearTop.rise - nearSource.rise) * 180 / Math.PI;
  assert.ok(leanAngleDeg >= 20 && leanAngleDeg <= 30, `lean angle ${leanAngleDeg}°`);
  assert.ok(mid.rise > nearSource.rise && mid.rise < nearTop.rise);
});

test('Keep collapse dust stays dense during the 3 s sink and thins over ~2 s afterward', () => {
  assert.equal(collapseDustFadeDuration(false), 2);
  assert.ok(collapseDustFadeDuration(true) > 0 && collapseDustFadeDuration(true) <= 1);
  const start = collapseDustOpacity(0, 3, false, false);
  const duringSink = collapseDustOpacity(1.5, 3, false, false);
  const endOfSink = collapseDustOpacity(3, 3, false, false);
  const postOneSec = collapseDustOpacity(4, 3, false, false);
  const finished = collapseDustOpacity(5, 3, false, false);
  assert.ok(start >= 0.9 && start <= 1, `start dust opacity ${start}`);
  assert.ok(duringSink >= 0.7 && endOfSink >= 0.7, `sink dust stays >= 0.7 (${duringSink}, ${endOfSink})`);
  assert.ok(postOneSec > 0 && postOneSec < endOfSink * 0.6);
  assert.equal(finished, 0);
  const lowStart = collapseDustOpacity(0, 3, false, true);
  assert.ok(lowStart >= 0.75 && lowStart <= 0.85 && lowStart < start, `low quality dust ${lowStart}`);
});

test('critical flame slots cover foundation, wall and roof zones', () => {
  const keepSlots = flameSlotPlacements(false, 5);
  assert.equal(keepSlots.length, 5);
  const zones = new Set(keepSlots.map(slot => slot.zone));
  assert.ok(zones.has('foundation') && zones.has('wall') && zones.has('roof'));
  const gateSlots = flameSlotPlacements(true, 5);
  assert.equal(gateSlots.length, 5);
  assert.ok(Math.max(...gateSlots.map(slot => slot.along)) > 0.2);
  assert.ok(Math.min(...gateSlots.map(slot => slot.along)) < -0.2);
  assert.ok(gateSlots.some(slot => slot.zone === 'roof' && slot.heightFrac >= 0.85));
  assert.ok(gateSlots.some(slot => slot.zone === 'wall' && slot.outward >= 0.55 && slot.outward <= 0.65));
  for (const slot of gateSlots) {
    assert.ok(slot.heightScale >= 0.5 && slot.heightScale <= 0.72, `gate flame heightScale ${slot.heightScale}`);
  }
});

test('StructureEffects uses additive flames, lit rubble and §8 particle caps', () => {
  const effects = new StructureEffects(new THREE.Scene());
  try {
    const [smokeMesh, fireMesh, emberMesh, rubbleMesh, thickSmokeMesh] = effects.batchMeshes;
    assert.ok(thickSmokeMesh, 'StructureEffects exposes a dedicated thickSmoke batch');
    assert.equal(thickSmokeMesh.name, 'pooled_structure_thick_smoke');
    const smokeMaterial = smokeMesh.material as THREE.MeshBasicMaterial;
    const thickSmokeMaterial = thickSmokeMesh.material as THREE.MeshBasicMaterial;
    const fireMaterial = fireMesh.material as THREE.MeshBasicMaterial;
    const rubbleMaterial = rubbleMesh.material as THREE.MeshStandardMaterial;
    assert.equal(thickSmokeMaterial.blending, smokeMaterial.blending);
    assert.equal(thickSmokeMaterial.depthWrite, smokeMaterial.depthWrite);
    assert.equal(thickSmokeMaterial.toneMapped, smokeMaterial.toneMapped);
    assert.equal(thickSmokeMesh.renderOrder, smokeMesh.renderOrder);
    assert.notEqual(thickSmokeMaterial.map, smokeMaterial.map);
    assert.equal(fireMaterial.blending, THREE.AdditiveBlending);
    assert.equal(fireMaterial.depthWrite, false);
    assert.equal(fireMaterial.toneMapped, false);
    assert.ok(rubbleMaterial.isMeshStandardMaterial);
    assert.equal(rubbleMaterial.depthWrite, true);

    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
    camera.position.set(0, 35, 40);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();

    const criticalKeep = { id: 1, x: 0, z: 0, height: 9, footprintWidth: 10, baseY: 0.24, hpFraction: 0.2 };
    effects.setQuality('medium');
    effects.update([criticalKeep], 1.2, camera);
    assert.equal(smokeMesh.count, 0, 'critical Keep smoke uses the thickSmoke batch, not the soft smoke batch');
    assert.ok(thickSmokeMesh.count >= 8 && thickSmokeMesh.count <= 10, `critical Keep uses ${thickSmokeMesh.count} thick smoke cards`);
    assert.ok(fireMesh.count >= 3 && fireMesh.count <= 5, `critical Keep uses ${fireMesh.count} flames`);
    assert.ok(emberMesh.count > 0 && emberMesh.count <= combatVfxCaps('medium').embers);
    const smokeTint = new THREE.Color();
    thickSmokeMesh.getColorAt(0, smokeTint);
    assert.equal(smokeTint.getHexString(), new THREE.Color('#5c5650').getHexString());

    effects.setQuality('low');
    effects.update([criticalKeep], 1.2, camera);
    assert.equal(smokeMesh.count, 0);
    assert.ok(thickSmokeMesh.count < 8 && thickSmokeMesh.count <= combatVfxCaps('low').smokeCards);
    assert.ok(emberMesh.count <= combatVfxCaps('low').embers);

    const criticalGate = {
      id: 3, x: 0, z: 0, height: 8.5, wallHeight: 4.4, wallThickness: 1.8, footprintWidth: 26,
      baseY: 0.24, hpFraction: 0.2, spanAxisX: 1, spanAxisZ: 0,
    };
    effects.setQuality('medium');
    effects.update([criticalGate], 1.2, camera);
    assert.equal(smokeMesh.count, 0);
    assert.ok(thickSmokeMesh.count >= 9 && thickSmokeMesh.count <= combatVfxCaps('medium').smokeCards, `critical Gate smoke ${thickSmokeMesh.count}`);
    assert.ok(fireMesh.count >= 4 && fireMesh.count <= 5, `critical Gate flames ${fireMesh.count}`);
    const dummyMatrix = new THREE.Matrix4();
    const flamePos = new THREE.Vector3();
    let maxFlameZ = -Infinity;
    for (let index = 0; index < fireMesh.count; index++) {
      fireMesh.getMatrixAt(index, dummyMatrix);
      flamePos.setFromMatrixPosition(dummyMatrix);
      maxFlameZ = Math.max(maxFlameZ, flamePos.z);
    }
    assert.ok(maxFlameZ >= criticalGate.wallThickness * 0.55, `gate face flames sit in front of wall (${maxFlameZ})`);

    effects.startCollapse({ id: 2, x: 0, z: 0, height: 9, footprintWidth: 10, baseY: 0.24, startedAt: 2, duration: 3,
      spanDrop: false, spanAxisX: 1, spanAxisZ: 0, teamColor: '#F2B630' });
    effects.update([], 5.1, camera);
    assert.equal(effects.rubbleSiteCount, 1);
    assert.ok(rubbleMesh.count >= 18);
  } finally {
    effects.dispose();
  }
});

test('dense critical smoke texture wisps yield ~0.42 mean alpha', () => {
  assert.deepEqual(DENSE_SMOKE_WISPS, [
    [64, 64, 58, 1],
    [48, 56, 40, 1],
    [80, 54, 38, 1],
    [60, 82, 36, 1],
    [86, 80, 30, 0.9],
    [40, 80, 30, 0.9],
  ]);
  const meanAlpha = denseSmokeMeanAlpha();
  assert.ok(meanAlpha >= 0.39 && meanAlpha <= 0.45, `dense smoke mean alpha ${meanAlpha}`);
});

test('thin, thick and collapse dust smoke share the §8 smoke-card cap', () => {
  const effects = new StructureEffects(new THREE.Scene());
  try {
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
    camera.position.set(0, 35, 40);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();

    const [smokeMesh, , , , thickSmokeMesh] = effects.batchMeshes;

    // Damaged structure draws from the soft smoke batch, leaving thickSmoke empty.
    const damagedKeep = { id: 10, x: -4, z: 0, height: 9, footprintWidth: 10, baseY: 0.24, hpFraction: 0.5 };
    effects.setQuality('high');
    effects.update([damagedKeep], 1.0, camera);
    assert.ok(smokeMesh.count > 0, 'damaged Keep uses soft smoke batch');
    assert.equal(thickSmokeMesh.count, 0, 'damaged Keep does not emit thick smoke');

    // High quality with two critical Keeps plus an active Keep collapse shares the 64-card cap.
    const criticalKeepA = { id: 11, x: -6, z: 0, height: 9, footprintWidth: 10, baseY: 0.24, hpFraction: 0.2 };
    const criticalKeepB = { id: 12, x: 6, z: 0, height: 9, footprintWidth: 10, baseY: 0.24, hpFraction: 0.25 };
    effects.startCollapse({
      id: 13, x: 0, z: 0, height: 9, footprintWidth: 10, baseY: 0.24,
      startedAt: 1.0, duration: 3.0, spanDrop: false, spanAxisX: 1, spanAxisZ: 0,
    });
    effects.update([criticalKeepA, criticalKeepB, damagedKeep], 2.0, camera);
    const highCap = combatVfxCaps('high').smokeCards;
    assert.ok(smokeMesh.count > 0, 'collapse dust and damaged smoke use soft batch');
    assert.ok(thickSmokeMesh.count > 0, 'critical Keeps use thick batch');
    assert.ok(smokeMesh.count + thickSmokeMesh.count <= highCap, `combined ${smokeMesh.count + thickSmokeMesh.count} <= ${highCap}`);

    // Saturating High quality with many critical structures still respects the combined cap.
    const manyTargets = [
      damagedKeep,
      criticalKeepA,
      criticalKeepB,
      ...Array.from({ length: 5 }, (_, index) => ({
        id: 20 + index, x: (index - 2) * 4, z: 2, height: 8.5, wallHeight: 4.4, wallThickness: 1.8,
        footprintWidth: 26, baseY: 0.24, hpFraction: 0.15, spanAxisX: 1, spanAxisZ: 0,
      })),
    ];
    effects.update(manyTargets, 2.1, camera);
    assert.equal(smokeMesh.count + thickSmokeMesh.count, highCap, 'combined smoke cards clamp cleanly at High cap');

    // Low quality shares the 16-card cap across collapse dust + critical + damaged smoke.
    effects.setQuality('low');
    effects.update([criticalKeepA, criticalKeepB, damagedKeep], 2.2, camera);
    const lowCap = combatVfxCaps('low').smokeCards;
    assert.ok(smokeMesh.count > 0 && thickSmokeMesh.count > 0);
    assert.equal(smokeMesh.count + thickSmokeMesh.count, lowCap, 'combined smoke cards clamp cleanly at Low cap');
  } finally {
    effects.dispose();
  }
});


