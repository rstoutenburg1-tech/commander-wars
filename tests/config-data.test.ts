import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import test from 'node:test';
import { MAPS } from '../src/game/maps';
import { STRUCTURES, structureDefinition } from '../src/game/structures';
import { abilityDefinitions, skillDefinitions } from '../src/game/abilities';
import { CONSUMABLES, ITEMS } from '../src/game/items';
import { unitDefinitions } from '../src/game/units';
import { BALANCES } from '../src/game/balance';
import { targetPriorities } from '../src/game/combat';

const GAME_FEATURES = ['units', 'structures', 'abilities', 'items', 'maps', 'balance', 'combat', 'economy', 'ai', 'behaviour', 'core', 'kingdom'];
const allowed = (count: number, reason: string) => ({ count, reason });
const VIEW_UI_ID_ALLOWLIST: Record<string, Record<string, { count: number; reason: string }>> = {
  'src/view/cartoon-battlefield.ts': {
    bow: allowed(1, 'The model weapon enum is read from UnitDefinition.model.weapon.'),
    gate: allowed(1, 'The gate role flag selects the corresponding gate state.'),
    hero: allowed(1, 'The hero role flag controls its registry-defined animation.'),
    boss: allowed(7, 'Boss visual event and model labels, boss-smash battle scars and screen shake, are presentation identifiers, not unit-kind branches.'),
  },
  'src/view/cartoon-effects.ts': {
    rally: allowed(1, 'The fallback effect id names the built-in rally visual.'),
    boss: allowed(3, 'Boss warning and smash are visual event identifiers emitted by simulation.'),
  },
  'src/view/cartoon-map.ts': { boss: allowed(2, 'Reads the Map boss objective field to draw its arena and place its ruins.') },
  'src/view/cartoon-models.ts': {
    gate: allowed(1, 'Looks up the gate role definition to read its model variant.'),
    boss: allowed(1, 'The validation error explains misuse of the boss model factory.'),
  },
  'src/view/graphics.ts': {
    gate: allowed(1, 'The gate asset key selects the registry-defined gate variant.'),
    boss: allowed(2, 'Boss warning and smash are visual attack event identifiers.'),
  },
  'src/view/input.ts': {
    gate: allowed(6, 'Gate is a SelectionView, panel and command mode; role checks use unit flags.'),
    hero: allowed(7, 'Hero is a SelectionView and action mode; role checks use unit flags.'),
  },
  'src/view/pipeline-assets.ts': {
    footman: allowed(1, 'D5 kind→pipeline-asset table: names the staged pipeline entity per unit kind'),
    crossbowman: allowed(1, 'Not the unit kind: the name of the staged pipeline entity the archer is drawn with.'),
    musketeer: allowed(1, 'D5 kind→pipeline-asset table: names the staged pipeline entity per unit kind'),
    barracks: allowed(1, 'D3 StructureId→pipeline-entity table: names the staged pipeline entity for this structure.'),
    goldmine: allowed(1, 'D3 StructureId→pipeline-entity table: names the staged pipeline entity for this structure.'),
    forest: allowed(1, 'D3 StructureId→pipeline-entity table: names the staged pipeline entity for this structure.'),
    quarry: allowed(1, 'D3 StructureId→pipeline-entity table: names the staged pipeline entity for this structure.'),
    gate: allowed(1, 'D3 gate stage table: names the staged pipeline entity for each gate stage.'),
  },
  'src/ui/bottom-hud.ts': {
    hero: allowed(37, 'Hero role lookups, player-facing hero panel/action names and the hero-mini-hp DOM id; no kind branch.'),
    gate: allowed(22, 'Gate role lookups and the gate panel/action mode; no kind branch.'),
    base: allowed(5, 'DOM base-toolbar selectors and keep-selection labels, not a unit-kind check.'),
    sword: allowed(5, 'Merchant action/data keys and frozen item labels.'),
    armor: allowed(3, 'Merchant action/data keys and frozen item labels.'),
    boss: allowed(6, 'Boss objective panel/action and combat-event labels.'),
    mana: allowed(5, 'Mana bar DOM identifiers and frozen status text.'),
    healing: allowed(1, 'Frozen player-facing objective text for the quick-buy action.'),
    ultimate: allowed(2, 'The ability hotkey slot name and its player-facing progress label.'),
  },
  'src/ui/game-menu.ts': {
    gate: allowed(3, 'Frozen controls and help text describe gate interaction.'),
    hero: allowed(4, 'Frozen controls and help text describe hero selection.'),
    barracks: allowed(2, 'Frozen help text names the Barracks structure.'),
    forest: allowed(1, 'Frozen help text names the Forest structure.'),
    quarry: allowed(1, 'Frozen help text names the Quarry structure.'),
  },
  'src/ui/hero-panels.ts': {
    hero: allowed(9, 'Panel headings and static labels describe hero equipment and progression.'),
    armor: allowed(1, 'Equipment slot name from the item catalog.'),
    boots: allowed(1, 'Equipment slot name from the item catalog.'),
  },
  'src/ui/minimap.ts': {
    hero: allowed(1, 'The hero role flag selects marker sizing.'),
    boss: allowed(1, 'The boss role flag selects marker sizing.'),
    gate: allowed(1, 'The gate role flag selects marker sizing.'),
  },
  'src/ui/structure-display.ts': { gate: allowed(1, 'Names the gate site control in a Structure panel.') },
  'src/ui/territory-panels.ts': {
    gate: allowed(22, 'Gate panel headings, DOM ids and site actions are UI modes, not unit-kind checks.'),
    hero: allowed(3, 'Frozen panel copy names the hero as an eligible garrison unit.'),
    barracks: allowed(1, 'Frozen panel copy names the Barracks structure.'),
  },
};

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

function stringLiterals(source: string): { value: string; index: number }[] {
  const literals: { value: string; index: number }[] = [];
  const quoted = (start: number, quote: string) => {
    let value = '', cursor = start + 1;
    while (cursor < source.length) {
      if (source[cursor] === '\\') { value += source[cursor + 1] ?? ''; cursor += 2; continue; }
      if (source[cursor] === quote) return { value, end: cursor + 1 };
      value += source[cursor++];
    }
    return { value, end: cursor };
  };
  const template = (start: number): number => {
    let cursor = start + 1, segmentStart = cursor, value = '';
    const save = () => { literals.push({ value, index: segmentStart }); value = ''; };
    while (cursor < source.length) {
      if (source[cursor] === '\\') { value += source[cursor + 1] ?? ''; cursor += 2; continue; }
      if (source[cursor] === '`') { save(); return cursor + 1; }
      if (source[cursor] === '$' && source[cursor + 1] === '{') {
        save(); cursor += 2; segmentStart = cursor;
        let depth = 1;
        while (cursor < source.length && depth) {
          const char = source[cursor];
          if (char === '\'' || char === '"') {
            const nested = quoted(cursor, char);
            literals.push({ value: nested.value, index: cursor }); cursor = nested.end; continue;
          }
          if (char === '`') { cursor = template(cursor); segmentStart = cursor; continue; }
          if (char === '{') depth++;
          else if (char === '}') depth--;
          cursor++;
        }
        segmentStart = cursor; continue;
      }
      value += source[cursor++];
    }
    save(); return cursor;
  };
  for (let cursor = 0; cursor < source.length;) {
    if (source.startsWith('//', cursor)) { cursor = source.indexOf('\n', cursor) + 1; if (!cursor) break; continue; }
    if (source.startsWith('/*', cursor)) { const end = source.indexOf('*/', cursor + 2); cursor = end < 0 ? source.length : end + 2; continue; }
    const char = source[cursor];
    if (char === '\'' || char === '"') {
      const literal = quoted(cursor, char); literals.push({ value: literal.value, index: cursor }); cursor = literal.end; continue;
    }
    if (char === '`') { cursor = template(cursor); continue; }
    cursor++;
  }
  return literals;
}

test('registered Maps and Balances own gameplay data', () => {
  assert.ok(containsNumber(MAPS.default), 'the registered default Map owns numeric layout data');
  assert.ok(containsNumber(BALANCES.default), 'the registered default Balance owns gameplay rules');
});

test('target priorities keep their labels and order from unit registry data', () => {
  assert.deepEqual(Object.entries(targetPriorities()), [
    ['closest', 'Nearest'], ['hero', 'Heroes'], ['ranged', 'Ranged troops'], ['footman', 'Footmen'],
    ['archer', 'Archers'], ['musketeer', 'Musketeers'], ['knight', 'Knights'], ['pikeman', 'Pikemen'], ['swordsman', 'Swordsmen'], ['longbowman', 'Longbowmen'], ['crossbowman', 'Crossbowmen'], ['sharpshooter', 'Sharpshooters'], ['grenadier', 'Grenadiers'], ['lancer', 'Lancers'], ['hussar', 'Hussars'], ['ram', 'Rams'], ['catapult', 'Catapults'], ['base', 'Keeps'],
  ]);
});

test('legacy global ability projections and troop predicate aliases are absent', async () => {
  const files = await sourceFiles('src/game');
  const legacyExports: string[] = [];
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    if (/\bexport\s+(?:const|let|var)\s+(?:ABILITIES|SKILLS|SHOP_TOMES)\b/.test(source)
      || /\bexport\s+function\s+is(?:Ranged)?Troop\s*\(/.test(source)) legacyExports.push(relative('.', file));
  }
  assert.deepEqual(legacyExports, []);
});

test('game content uses feature folders with public index entry points and no config hub', async () => {
  assert.equal(existsSync('src/game/config.ts'), false, 'src/game/config.ts is a deleted compatibility hub');
  for (const feature of GAME_FEATURES) {
    assert.ok(existsSync(join('src/game', feature, 'index.ts')), `${feature}/index.ts exposes its public surface`);
  }

  const files = (await Promise.all(['src', 'tests', 'server'].map(sourceFiles))).flat();
  const deepImports: string[] = [];
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    for (const match of source.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)['"]([^'"]+)['"]/g)) {
      const specifier = match[1];
      if (!specifier.startsWith('.')) continue;
      const target = resolve(dirname(file), specifier);
      for (const feature of GAME_FEATURES) {
        const featureRoot = resolve('src/game', feature);
        const relTarget = relative(featureRoot, target).split(sep).join('/');
        if (relTarget.startsWith('../') || relTarget === '..' || resolve(target) === resolve(file)) continue;
        const importer = resolve(file);
        const relImporter = relative(featureRoot, importer);
        const importerIsInside = relImporter !== '..' && !relImporter.startsWith(`..${sep}`);
        if (importerIsInside) continue;
        if (relTarget === '' || relTarget === 'index' || relTarget === 'index.ts') continue;
        deepImports.push(`${relative('.', file)} -> ${specifier}`);
      }
    }
  }
  assert.deepEqual(deepImports, [], 'callers must import from a feature folder index.ts');
});

test('every feature and runtime entry point imports in a fresh process', async () => {
  const imports = [
    ...GAME_FEATURES.map(feature => `./src/game/${feature}/index.ts`),
    './server/index.ts',
  ];
  for (const specifier of imports) {
    const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `await import(${JSON.stringify(specifier)})`], {
      cwd: resolve('.'), encoding: 'utf8', timeout: 20_000,
    });
    assert.equal(result.status, 0, `${specifier} must import first in a fresh process\n${result.stderr || result.stdout}`);
  }

  const mainScript = [
    `import { createServer } from 'vite';`,
    `const makeElement = () => ({ classList: { toggle() {} }, setAttribute() {}, append() {}, set innerHTML(value) {} });`,
    `const root = { classList: { add() {}, remove() {} }, addEventListener() {}, removeEventListener() {}, replaceChildren() {}, querySelector() { return null; }, set innerHTML(value) {} };`,
    `globalThis.document = { querySelector() { return root; }, createElement() { return makeElement(); } };`,
    `globalThis.location = { search: '?setup=1', href: 'http://localhost/?setup=1', pathname: '/' };`,
    `globalThis.localStorage = { getItem() { return null; }, setItem() {} };`,
    `const vite = await createServer({ configFile: false, root: process.cwd(), server: { middlewareMode: true }, appType: 'custom' });`,
    `try { await vite.ssrLoadModule('/src/main.ts'); } finally { await vite.close(); }`,
  ].join('\n');
  const main = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', mainScript], {
    cwd: resolve('.'), encoding: 'utf8', timeout: 30_000,
  });
  assert.equal(main.status, 0, `src/main.ts must import with a fresh module graph\n${main.stderr || main.stdout}`);
});

test('compatibility re-exports and alias-only modules are absent', async () => {
  const files = (await Promise.all(['src', 'server'].map(sourceFiles))).flat();
  const reexports: string[] = [], aliasOnly: string[] = [];
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    const fileKey = relative('.', file).replaceAll('\\', '/');
    const isPublicIndex = fileKey.startsWith('src/game/') && fileKey.endsWith('/index.ts');
    if (!isPublicIndex && /\bexport\s+(?:type\s+)?(?:\*|\{[^}]+\})(?:\s+as\s+\w+)?\s+from\s*['"]/s.test(source)) reexports.push(fileKey);
    if (!isPublicIndex && /^(?:\s*export\s+(?:\*|(?:type\s+)?\{[^}]+\})\s+from\s+['"][^'\"]+['"]\s*;?\s*)+$/s.test(source)) aliasOnly.push(fileKey);
  }
  assert.deepEqual(reexports, [], 'only feature index.ts files may re-export public symbols');
  assert.deepEqual(aliasOnly, [], 'remove modules that only preserve an old import path');
});

test('view and UI content IDs are explicitly counted and branches use registry data', async () => {
  const unitIds = unitDefinitions().map(({ id }) => id);
  const structureIds = Object.keys(STRUCTURES);
  const contentIds = [...new Set([
    ...unitIds, ...structureIds, ...Object.keys(ITEMS), ...Object.keys(CONSUMABLES),
    ...skillDefinitions().map(({ id }) => id), ...abilityDefinitions().map(({ id }) => id),
  ])].sort((a, b) => b.length - a.length);
  const contentToken = new RegExp(`(^|[^\\w$])(${contentIds.join('|')})(?=$|[^\\w$])`, 'g');
  const unitAlternation = unitIds.join('|');
  const branchPatterns = [
    new RegExp(`(?:\\b[\\w$]*(?:\\.[\\w$]+)*\\.(?:kind|type)\\b|\\b(?:kind|modelType)\\b)\\s*(?:===|!==|==|!=)\\s*(['\"\x60])(?:${unitAlternation})\\1`, 'g'),
    new RegExp(`(['\"\x60])(?:${unitAlternation})\\1\\s*(?:===|!==|==|!=)\\s*(?:\\b[\\w$]*(?:\\.[\\w$]+)*\\.(?:kind|type)\\b|\\b(?:kind|modelType)\\b)`, 'g'),
    new RegExp(`\\[[^\\]\\r\\n]*(['\"\x60])(?:${unitAlternation})\\1[^\\]\\r\\n]*\\]\\s*\\.includes\\s*\\(\\s*(?:\\b[\\w$]*(?:\\.[\\w$]+)*\\.(?:kind|type)\\b|\\b(?:kind|modelType)\\b)\\s*\\)`, 'g'),
    new RegExp(`switch\\s*\\(\\s*(?:\\b[\\w$]*(?:\\.[\\w$]+)*\\.kind\\b|\\bkind\\b)\\s*\\)[\\s\\S]*?\\bcase\\s+(['\"\x60])(?:${unitAlternation})\\1`, 'g'),
    new RegExp(`(?:unitDefinition|unitHudInfo)\\s*\\(\\s*(['\"])(?:${unitAlternation})\\1`, 'g'),
  ];
  for (const sample of [
    `u.kind !== 'hero'`, `'hero' === unit.kind`, `['hero', 'gate'].includes(u.kind)`,
    `switch (kind) { case 'hero': break; }`, `modelSpec.type === 'gate'`, `unitDefinition('gate')`,
  ]) assert.ok(branchPatterns.some(pattern => new RegExp(pattern.source).test(sample)), `branch audit should reject ${sample}`);
  assert.ok(!new RegExp(branchPatterns[3].source).test(`switch (command.type) { case 'gate': break; }`), 'command modes are not unit-kind branches');
  const files = (await Promise.all(['src/view', 'src/ui'].map(sourceFiles))).flat();
  const actual = new Map<string, Map<string, { count: number; lines: number[] }>>();
  const branches: string[] = [];
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    const fileKey = relative('.', file).replaceAll('\\', '/');
    const fileIds = new Map<string, { count: number; lines: number[] }>();
    for (const literal of stringLiterals(source)) {
      for (const idMatch of literal.value.matchAll(contentToken)) {
        const id = idMatch[2], line = source.slice(0, literal.index).split(/\r?\n/).length;
        const item = fileIds.get(id) ?? { count: 0, lines: [] };
        item.count++; item.lines.push(line); fileIds.set(id, item);
      }
    }
    actual.set(fileKey, fileIds);
    for (const pattern of branchPatterns) for (const match of source.matchAll(pattern)) {
      const line = source.slice(0, match.index).split(/\r?\n/).length;
      branches.push(`${fileKey}:${line}: ${match[0]}`);
    }
  }
  const differences: string[] = [];
  for (const [file, ids] of actual) for (const [id, found] of ids) {
    const allowed = VIEW_UI_ID_ALLOWLIST[file]?.[id];
    if (!allowed) differences.push(`${file}: ${id} occurs ${found.count} time(s) on ${found.lines.join(', ')}`);
    else if (found.count !== allowed.count) differences.push(`${file}: ${id} expected ${allowed.count}, found ${found.count} on ${found.lines.join(', ')} — ${allowed.reason}`);
  }
  for (const [file, ids] of Object.entries(VIEW_UI_ID_ALLOWLIST)) for (const [id, allowed] of Object.entries(ids)) {
    const found = actual.get(file)?.get(id)?.count ?? 0;
    if (!found) differences.push(`${file}: ${id} is allow-listed ${allowed.count} time(s), found 0 — ${allowed.reason}`);
  }
  assert.deepEqual(branches, [], 'view/UI must not branch or call unit lookups with hard-coded unit IDs');
  assert.deepEqual(differences, [], 'unit, Structure, item, consumable and ability IDs need exact-count file-scoped reasons');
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
