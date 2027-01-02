import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { bodyOverlapsBlockedGround, bodyRadius, connectedOnMap, createWorld, defaultSettings, exportMap, step, walkableGround, type World } from '../src/game/core';
import { formatProblem, gateLineWidth, importAuthoredMap, MAPS, registerAuthoredMap, terrainKindAt, type ImportResult } from '../src/game/maps';
import { isStructureUnit } from '../src/game/units';

// #163: importing an authored Map (ADR 0012). A file in; a Map or a list of refusals and warnings out.
const HALF = 312.5, CELL = 2.5, COLUMNS = Math.ceil(HALF * 2 / CELL), STRIDE = COLUMNS + 1;
type File = ReturnType<typeof authoredFile>;
const corner = (x: number, z: number) => Math.round((z + HALF) / CELL) * STRIDE + Math.round((x + HALF) / CELL);

/** A flat authored Map: the default Map's bases, Sites, Gates, boss and merchant on level ground with no water and no lanes. */
function authoredFile(name = 'authored-test') {
  const source = JSON.parse(JSON.stringify(MAPS.default));
  return {
    formatVersion: 2, source: 'authored', name,
    map: {
      size: { half: HALF }, boss: source.boss, merchant: source.merchant,
      gates: source.gates.map((gate: object) => ({ ...gate, lineWidth: 60 })),
      territories: source.territories,
      terrain: { cell: CELL, heights: new Array<number>(STRIDE * STRIDE).fill(0), waterSurface: new Array<number | null>(STRIDE * STRIDE).fill(null), fords: [], bridges: [] },
    } as Record<string, any>,
  };
}
const heights = (file: File) => file.map.terrain.heights as number[];
const water = (file: File) => file.map.terrain.waterSurface as (number | null)[];
/** Makes a square patch (centre x, z; half edge in metres) of rough, steep ground: rows of corners alternate between 0 and `height`. */
function raise(file: File, x: number, z: number, half: number, height: number) {
  for (let dz = -half, j = 0; dz <= half; dz += CELL, j++) for (let dx = -half; dx <= half; dx += CELL) heights(file)[corner(x + dx, z + dz)] = j % 2 ? height : 0;
}
function flood(file: File, x: number, z: number, half: number, surface: number) {
  for (let dz = -half; dz <= half; dz += CELL) for (let dx = -half; dx <= half; dx += CELL) water(file)[corner(x + dx, z + dz)] = surface;
}
const text = (result: ImportResult, list: 'refusals' | 'warnings' = 'refusals') => result[list].map(formatProblem).join('\n');
function accepted(file: File, name = file.name) {
  const result = importAuthoredMap(file);
  assert.ok(result.ok, text(result));
  const off = registerAuthoredMap(name, result.map!);
  return { result, data: exportMap(name), off };
}

test('a flat Map is accepted: no refusals, no lanes, every cell open and walkable', () => {
  const { result, data, off } = accepted(authoredFile());
  try {
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(result.map!.lanes, []);
    assert.equal(data.formatVersion, 2);
    assert.equal(data.source, 'authored');
    assert.ok(data.terrain.kinds.every(row => /^0+$/.test(row)));
    assert.ok(data.terrain.walkableGround.every(row => /^1+$/.test(row)));
  } finally { off(); }
});

test('a hill steeper than the slope limit is accepted and blocked; a gentle one is not', () => {
  const file = authoredFile();
  raise(file, 100, 0, 5, 10);      // 10 m over 2.5 m: far past 35 degrees
  for (let dz = -10; dz <= 10; dz += CELL) for (let dx = -10; dx <= 10; dx += CELL) heights(file)[corner(-100 + dx, dz)] = (dx + 10) * 0.02;
  const { data, off } = accepted(file);
  try {
    const map = MAPS['authored-test'];
    assert.equal(terrainKindAt(map, 103, 3), 'cliff');
    assert.equal(walkableGround({ x: 103, z: 3 }, map), false);
    assert.equal(data.terrain.walkableGround[Math.floor(3 + HALF)][Math.floor(103 + HALF)], '0');
    assert.equal(terrainKindAt(map, -100, 0), 'open');
    assert.equal(walkableGround({ x: -100, z: 0 }, map), true);
  } finally { off(); }
});

test('a Map carries its own slope limit', () => {
  const file = authoredFile();
  for (let z = -10; z <= 10; z += CELL) for (let x = 40; x <= 60; x += CELL) heights(file)[corner(x, z)] = (x - 40) * 0.5; // about 26.6 degrees
  (file.map.terrain as any).limits = { maxSlopeDegrees: 20 };
  const { off } = accepted(file);
  try { assert.equal(terrainKindAt(MAPS['authored-test'], 50, 0), 'cliff'); } finally { off(); }
  const loose = authoredFile();
  for (let z = -10; z <= 10; z += CELL) for (let x = 40; x <= 60; x += CELL) heights(loose)[corner(x, z)] = (x - 40) * 0.5;
  const again = accepted(loose);
  try { assert.equal(terrainKindAt(MAPS['authored-test'], 50, 0), 'open'); } finally { again.off(); }
});

test('water deeper than the depth limit is blocked, shallow water is not, and a ford or bridge through it is walkable', () => {
  const file = authoredFile();
  flood(file, 100, 100, 10, 2);     // 2 m deep
  flood(file, -100, 100, 10, 0.3);  // ankle deep
  flood(file, 100, -100, 10, 2);
  flood(file, -100, -100, 10, 2);
  (file.map.terrain as any).fords = [{ path: [{ x: 100, z: -112 }, { x: 100, z: -88 }], width: 8 }];
  (file.map.terrain as any).bridges = [{ path: [{ x: -112, z: -100 }, { x: -88, z: -100 }], width: 8 }];
  const { off } = accepted(file);
  try {
    const map = MAPS['authored-test'];
    assert.equal(terrainKindAt(map, 105, 105), 'deepWater');
    assert.equal(walkableGround({ x: 105, z: 105 }, map), false);
    assert.equal(terrainKindAt(map, -105, 105), 'open');
    assert.equal(terrainKindAt(map, 100, -100), 'ford');
    assert.equal(walkableGround({ x: 100, z: -100 }, map), true);
    assert.equal(terrainKindAt(map, -100, -100), 'bridge');
    assert.equal(walkableGround({ x: -100, z: -100 }, map), true);
    assert.equal(walkableGround({ x: 100, z: -90 + 30 }, map), true);
  } finally { off(); }
});

test('a Structure Site, Keep, Gate or spawn on blocked ground is refused, named, with its cells', () => {
  const cases: [string, (file: File) => [number, number], RegExp][] = [
    ['Structure Site', file => { const s = file.map.territories[0].structures[2]; return [s.x, s.z]; }, /Structure Site 2 \(goldmine\) of Territory 0 at \(-147, 228\) is on a cliff/],
    ['Keep', file => [file.map.territories[1].base.x, file.map.territories[1].base.z], /Keep of Territory 1 at \(-240, -240\) is on a cliff/],
    ['Gate', file => [file.map.gates[2].x, file.map.gates[2].z], /Gate of Territory 2 at \(153\.6, -153\.6\) is on a cliff/],
    ['hero spawn', file => [file.map.territories[3].heroSpawn.x, file.map.territories[3].heroSpawn.z], /Hero spawn of Territory 3 at \(220\.8, 220\.8\) is on a cliff/],
  ];
  for (const [what, where, pattern] of cases) {
    const file = authoredFile(), [x, z] = where(file);
    raise(file, x, z, 6, 12);
    const result = importAuthoredMap(file);
    assert.equal(result.ok, false, what);
    assert.match(text(result), pattern, what);
    const problem = result.refusals.find(entry => pattern.test(entry.message))!;
    assert.ok(problem.cells.length > 0, `${what} lists its cells`);
    assert.match(formatProblem(problem), /Terrain cells \(\d+, \d+\)/);
  }
  const file = authoredFile();
  flood(file, -147, 228, 6, 3);
  assert.match(text(importAuthoredMap(file)), /Structure Site 2 \(goldmine\) of Territory 0 .* is on deep water/);
});

test('a base that cannot reach another base or the Map centre is refused', () => {
  const file = authoredFile();
  for (let x = -HALF; x <= HALF; x += CELL) heights(file)[corner(x, 100)] = 10; // a ridge across the whole Map
  const result = importAuthoredMap(file);
  assert.equal(result.ok, false);
  const message = text(result);
  assert.match(message, /The base of Territory 0 at \(-240, 240\) cannot reach the base of Territory 1 at \(-240, -240\)/);
  assert.match(message, /The base of Territory 0 at \(-240, 240\) cannot reach the Map centre/);
  assert.doesNotMatch(message, /Territory 0 .* cannot reach the base of Territory 3/);
  assert.ok(result.refusals.every(problem => problem.cells.length > 0));
});

test('an asymmetric Map is accepted, and the checks a coded Map refuses are warnings', () => {
  const file = authoredFile();
  file.map.territories[1].structures[1].x += 9;          // not a mirror of the others
  file.map.territories[2].structures.pop();              // a Territory with a Site fewer
  flood(file, -140, 140, 4, 3);                          // deep water within 30 m of the Gate of Territory 0
  (file.map.terrain as any).bridges = [{ path: [{ x: 60, z: 200 }, { x: 80, z: 200 }], width: 3 }];
  const result = importAuthoredMap(file);
  assert.ok(result.ok, text(result));
  assert.deepEqual(result.refusals, []);
  assert.match(text(result, 'warnings'), /Water at .* from the Gate of Territory 0/);
  assert.match(text(result, 'warnings'), /bridge 0 .* 3 m wide, narrower than the 8 m/);
});

test('a file of an unknown format version, or not authored, is refused with a clear message', () => {
  for (const version of [1, 3, 99]) {
    const result = importAuthoredMap({ ...authoredFile(), formatVersion: version });
    assert.equal(result.ok, false);
    assert.match(text(result), new RegExp(`format version ${version} is not known: this reader reads version 2`));
  }
  assert.match(text(importAuthoredMap({ ...authoredFile(), formatVersion: undefined })), /format version null is not known/);
  assert.match(text(importAuthoredMap({ ...authoredFile(), source: 'coded' })), /only an authored Map/);
  assert.match(text(importAuthoredMap('nonsense')), /not a Map file/);
});

test('names are protected, rasters must match the Map, and missing markers are named', () => {
  assert.match(text(importAuthoredMap(authoredFile('default'))), /Map name 'default' is taken/);
  assert.match(text(importAuthoredMap(authoredFile('x'), name => name === 'x')), /Map name 'x' is taken/);
  const short = authoredFile(); short.map.terrain.heights = [0, 0];
  assert.match(text(importAuthoredMap(short)), /map\.terrain\.heights has 2 entries; a Map of half 312\.5 m and cell 2\.5 m needs 63001/);
  const missing = authoredFile(); delete missing.map.territories[2].retreat; missing.map.gates.splice(1, 1);
  const message = text(importAuthoredMap(missing));
  assert.match(message, /Territory 2 has no retreat point/);
  assert.match(message, /Territory 1 has no Gate/);
  const shapes = authoredFile(); (shapes.map.terrain as any).cliffs = [{ polygon: [] }, 1];
  assert.match(text(importAuthoredMap(shapes)), /map\.terrain\.cliffs is not allowed/);
});

test('an authored Map has no lanes: the gate line width comes from the Gate and no rules code needs a lane', () => {
  const file = authoredFile();
  file.map.gates[0].lineWidth = 44;
  delete file.map.gates[1].lineWidth;
  const { result, off } = accepted(file);
  try {
    assert.equal(gateLineWidth(result.map!, 0), 44);
    assert.equal(gateLineWidth(result.map!, 1), 60);
    const settings = defaultSettings();
    settings.map = 'authored-test';
    const world = createWorld(settings);
    assert.equal(world.map.lanes.length, 0);
    for (let i = 0; i < 40; i++) step(world, 0.05);
    assert.equal(gateLineWidth(MAPS.default, 0), 60, 'the coded Map still takes it from its lane');
  } finally { off(); }
});

test('an all-AI match on an authored Map keeps every unit on solid ground and every base reaches every other', () => {
  const file = authoredFile();
  raise(file, 0, 120, 8, 10); raise(file, 0, -120, 8, 10); flood(file, 120, 0, 8, 2);
  const { off } = accepted(file);
  try {
    const settings = defaultSettings();
    settings.map = 'authored-test';
    settings.slots.forEach(slot => { slot.controller = 'ai'; });
    const world: World = createWorld(settings);
    let bad = 0, samples = 0;
    for (let tick = 0; tick < 20 * 90 && world.winner === null; tick++) {
      step(world, 0.05);
      if (tick % 4) continue;
      for (const unit of world.units) {
        if (unit.hp <= 0 || isStructureUnit(unit.kind) || unit.kind === 'boss' || unit.garrison !== undefined) continue;
        samples++;
        if (bodyOverlapsBlockedGround(world, unit, bodyRadius(world, unit))) bad++;
      }
    }
    assert.ok(samples > 100, `only ${samples} samples`);
    assert.equal(bad, 0, `${bad} of ${samples} unit samples on blocked ground`);
    for (const a of world.map.territories) for (const b of world.map.territories) assert.ok(connectedOnMap(a.base, b.base, world.map), `base ${a.site} to ${b.site}`);
  } finally { off(); }
});

test('kingdomMerchant and kingdomFenceOpenings survive import and export; without them the Map is as it was', () => {
  const plain = accepted(authoredFile());
  plain.off();
  assert.ok(!('kingdomMerchant' in plain.result.map!) && !('kingdomFenceOpenings' in plain.result.map!));
  const file = authoredFile(), openings = [{ x: -1, z: 0 }, { x: -16, z: 15 }, { x: -31.5, z: 0.5 }];
  Object.assign(file.map, { kingdomMerchant: { x: -16, z: 0 }, kingdomFenceOpenings: openings });
  const { data, off } = accepted(file);
  off();
  const written = JSON.parse(JSON.stringify(data)), again = accepted(written);
  again.off();
  for (const map of [written.map, again.result.map!]) assert.deepEqual([map.kingdomMerchant, map.kingdomFenceOpenings, map.merchant], [{ x: -16, z: 0 }, openings, MAPS.default.merchant]);
});

test('a trading post nobody can trade at, or openings that are none, are refused', () => {
  const at = { x: -16, z: 0 }, ring = [{ x: -1, z: 0 }, { x: -16, z: 15 }];
  const cases: [string, object, RegExp, ((file: File) => void)?][] = [
    ['no opening', { kingdomFenceOpenings: [] }, /kingdomFenceOpenings is empty/],
    ['not on the rim', { kingdomFenceOpenings: [ring[0], { x: -16, z: 25 }] }, /Fence opening 1 at \(-16, 25\) is 25 m from the Kingdom trading post at \(-16, 0\), not on the rim/],
    ['overlapping', { kingdomFenceOpenings: [ring[0], ring[1], { x: -1.5, z: 4 }] }, /Fence openings 0 at \(-1, 0\) and 2 at \(-1\.5, 4\) overlap/],
    ['not a list', { kingdomFenceOpenings: { x: 1, z: 1 } }, /map\.kingdomFenceOpenings must be a list of points/],
    ['not a point', { kingdomMerchant: { x: 3 } }, /map\.kingdomMerchant needs x and z/],
    ['post in a rock', {}, /Kingdom merchant at \(-16, 0\) is on a cliff/, file => raise(file, -16, 0, 5, 10)],
    ['opening in a rock', { kingdomFenceOpenings: [ring[0]] }, /A Caravan from the base of Territory 0 .* cannot reach the Kingdom trading post at \(-16, 0\) through an opening of its fence/, file => raise(file, 0, 0, 5, 10)],
  ];
  for (const [what, fields, pattern, change] of cases) {
    const file = authoredFile();
    file.map.boss = { ...file.map.boss, x: 60, z: 60 };
    Object.assign(file.map, { kingdomMerchant: at }, fields);
    change?.(file);
    const result = importAuthoredMap(file);
    assert.equal(result.ok, false, what);
    assert.match(text(result), pattern, what);
  }
  // Shut in on one side only: with another opening the same rock is no matter.
  const file = authoredFile();
  file.map.boss = { ...file.map.boss, x: 60, z: 60 };
  Object.assign(file.map, { kingdomMerchant: at, kingdomFenceOpenings: ring });
  raise(file, 0, 0, 5, 10);
  accepted(file).off();
});

test('the import command exits 0 when usable, non-zero when refused, and prints the derived walk grid', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cw-import-'));
  const run = (file: object, ...extra: string[]) => {
    const input = path.join(dir, 'in.json');
    writeFileSync(input, JSON.stringify(file));
    return spawnSync(process.execPath, ['--import', 'tsx', 'scripts/import-map.ts', input, '--out', dir, ...extra], { encoding: 'utf8' });
  };
  const good = authoredFile('command-test');
  raise(good, 100, 0, 5, 10);
  const grid = path.join(dir, 'grid.json');
  const ok = run(good, '--grid', grid);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  const written = JSON.parse(readFileSync(path.join(dir, 'command-test.map.json'), 'utf8'));
  assert.equal(written.formatVersion, 2);
  assert.equal(written.source, 'authored');
  const overlay = JSON.parse(readFileSync(grid, 'utf8'));
  assert.equal(overlay.walkRows, 625);
  assert.equal(overlay.walkableGround[Math.floor(3 + HALF)][Math.floor(103 + HALF)], '0');
  assert.equal(overlay.walkableGround[0][0], '1');
  // The written file is itself importable: the server loads it again.
  const again = run(JSON.parse(readFileSync(path.join(dir, 'command-test.map.json'), 'utf8')));
  assert.equal(again.status, 0, again.stdout + again.stderr);
  const stdout = run(good, '--grid', '-');
  assert.equal(JSON.parse(stdout.stdout).name, 'command-test');
  const bad = authoredFile('command-bad');
  raise(bad, -147, 228, 6, 12);
  const refused = run(bad);
  assert.notEqual(refused.status, 0);
  assert.match(refused.stdout, /REFUSED: Structure Site 2 \(goldmine\) of Territory 0 at \(-147, 228\) is on a cliff/);
  assert.notEqual(run({ ...authoredFile(), formatVersion: 7 }).status, 0);
});

/** A closed base wall (and its towers) round a square about a point, as a fortification of Territory 0. */
function walledIn(file: File, x: number, z: number, half: number) {
  const at = (dx: number, dz: number) => ({ x: x + dx * half, z: z + dz * half });
  const line = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1), at(-1, -1)];
  file.map.fortifications = [{ territory: 0, baseWall: line, baseTowers: line.slice(0, 4), gateWall: [] }];
}

test('the walk cells under a base wall of an authored Map are blocked, with no warning that it crosses walkable ground (#216)', () => {
  const file = authoredFile();
  file.map.fortifications = [{ territory: 0, baseWall: [{ x: -100, z: 40 }, { x: -60, z: 40 }], baseTowers: [{ x: -100, z: 40 }], gateWall: [] }];
  const { result, data, off } = accepted(file);
  try {
    assert.deepEqual(result.warnings.filter(warning => /walkable ground/.test(warning.message)), []);
    const open = (x: number, z: number) => data.terrain.walkableGround[Math.floor(z + HALF)][Math.floor(x + HALF)] === '1';
    // Territory 0's base is at z = 240: away from it is toward smaller z.
    for (let x = -97; x <= -61; x++) {
      for (const z of [37, 38, 39]) assert.equal(open(x, z), false, `under the wall at ${x}, ${z}`);
      assert.equal(open(x, 41), true, `behind the wall at ${x}`);
      assert.equal(open(x, 35), true, `past the wall at ${x}`);
    }
    assert.equal(open(-100, 41), false, 'under the tower');
  } finally { off(); }
});

test('a Site or a spawn cut off by a wall is refused with its name and cells (#216)', () => {
  const goldmine = MAPS.default.territories[0].structures.findIndex(site => site.structure === 'goldmine'), site = MAPS.default.territories[0].structures[goldmine];
  const cut = authoredFile();
  walledIn(cut, site.x, site.z, 14);
  const result = importAuthoredMap(cut);
  assert.equal(result.ok, false);
  assert.match(text(result), new RegExp(`Structure Site ${goldmine} \\(goldmine\\) of Territory 0 .*cannot reach its own Keep.*Terrain cells \\(`));
  const spawn = authoredFile();
  walledIn(spawn, -190, 190, 18);   // Round the muster point and the spawns beside it.
  assert.match(text(importAuthoredMap(spawn)), /Muster point of Territory 0 at .*cannot reach its own Keep.*Terrain cells \(/);
});
