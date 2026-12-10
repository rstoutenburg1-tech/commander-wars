import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import * as config from '../src/game/config';
import { MAPS } from '../src/game/maps';
import { STRUCTURES, structureDefinition } from '../src/game/structure-registry';

function containsNumber(value: unknown): boolean {
  if (typeof value === 'number') return true;
  if (Array.isArray(value)) return value.some(containsNumber);
  if (value !== null && typeof value === 'object') return Object.values(value).some(containsNumber);
  return false;
}

async function sourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  return (await Promise.all(entries.map(entry => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : entry.name.endsWith('.ts') ? [path] : [];
  }))).flat();
}

test('gameplay configuration contains no map layout numbers', () => {
  const numericExports = Object.entries(config).filter(([, value]) => containsNumber(value)).map(([name]) => name);
  assert.deepEqual(numericExports, []);
  assert.ok(containsNumber(MAPS.default), 'the registered default Map owns numeric layout data');
});

test('Structure names and gameplay roles live in the Structure registry', async () => {
  assert.deepEqual(Object.values(STRUCTURES).map(({ id, name }) => [id, name]), [
    ['barracks', 'Barracks'], ['crafting', 'Workshop'], ['goldmine', 'Gold Mine'], ['forest', 'Forest'], ['quarry', 'Quarry'],
  ]);
  assert.ok(Object.values(STRUCTURES).some(definition => definition.income === 'gold'));
  assert.ok(Object.values(STRUCTURES).some(definition => definition.producesTroops));
  assert.ok(Object.values(STRUCTURES).some(definition => definition.command?.workshopPanel));
  assert.ok(Object.isFrozen(STRUCTURES) && Object.isFrozen(STRUCTURES.barracks.command));
  assert.throws(() => structureDefinition('unknown'), /Unknown Structure/);
  const configSource = await readFile('src/game/config.ts', 'utf8');
  assert.doesNotMatch(configSource, /\b(?:Barracks|Workshop|Gold Mine|Forest|Quarry)\b/);
  assert.equal('BUILDINGS' in config, false);
  assert.equal('OUTPOSTS' in config, false);
});

test('game, view, HUD and server code do not read the removed global MAP constant', async () => {
  const files = (await Promise.all(['src/game', 'src/view', 'src/ui', 'server'].map(sourceFiles))).flat();
  const references = (await Promise.all(files.filter(path => !path.endsWith(`${join('game', 'maps.ts')}`)).map(async path => {
    const source = await readFile(path, 'utf8');
    return /\bMAP\s*\.|\bMAP\s*[,}]/.test(source) ? path : undefined;
  }))).filter((path): path is string => path !== undefined);
  assert.deepEqual(references, []);
});

test('game code keeps layout-scale multipliers in Map data', async () => {
  const files = await sourceFiles('src/game');
  const coordinate = String.raw`(?:\b(?:base|b)\s*\.\s*[xz]|\b(?:[\w$]+\.)*map(?:Definition)?(?:\.[\w$]+|\[[^\]]+\])*\s*\.\s*[xz])`;
  const literal = String.raw`(?:\d+(?:\.\d*)?|\.\d+)`;
  const scaledCoordinates = new RegExp(String.raw`(?:${coordinate}\s*\*\s*${literal}|${literal}\s*\*\s*${coordinate})`);
  assert.match('const spawnX = world.map.territories[site].base.x * 0.82;', scaledCoordinates, 'the audit detects scaled Map coordinates');
  const matches = (await Promise.all(files.map(async path => ({ path, source: await readFile(path, 'utf8') }))))
    .filter(({ path, source }) => !path.endsWith(`${join('game', 'maps.ts')}`) && scaledCoordinates.test(source))
    .map(({ path }) => path);
  assert.deepEqual(matches, []);
});
