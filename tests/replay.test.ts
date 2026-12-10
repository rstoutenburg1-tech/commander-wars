import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { runCombatReplay, runReplay } from './replay/script.ts';

const baselinePath = join(dirname(fileURLToPath(import.meta.url)), 'replay', 'baseline.json');

function canonical(value: unknown): unknown {
  if (typeof value === 'number') {
    const rounded = Math.round(value * 1_000_000) / 1_000_000;
    return Object.is(rounded, -0) ? 0 : rounded;
  }
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().flatMap(key => {
      const child = (value as Record<string, unknown>)[key];
      return child === undefined ? [] : [[key, canonical(child)]];
    }));
  }
  return value;
}

function serialize(value: unknown) {
  return `${JSON.stringify(canonical(value), null, 2)}\n`;
}

/** Project old and current snapshots to the same per-Structure-Site state. */
function projectReplay(value: unknown): unknown {
  const snapshot = structuredClone(value) as any;
  // Replay results are scenario maps; project each stored/live world equally.
  if (!Array.isArray(snapshot?.players)) {
    return Object.fromEntries(Object.entries(snapshot).map(([key, world]) => [key, projectReplay(world)]));
  }
  const legacy = snapshot.structures?.some((structure: Record<string, unknown>) => 'building' in structure) ?? false;
  const playerBySite = new Map<number, any>(snapshot.players.map((player: any) => [player.id, structuredClone(player)]));
  const territoryBySite = new Map<number, any>(snapshot.territories.map((territory: any) => [territory.site, territory]));

  for (const player of snapshot.players) {
    if (player.auraTimers) {
      player.rallyUntil = player.auraTimers.rally ?? 0;
      player.warcryUntil = player.auraTimers.warcry ?? 0;
      player.standfastUntil = player.auraTimers.standfast ?? 0;
      delete player.auraTimers;
    }
    if (legacy && !player.eliminated) {
      const keepJob = player.upgrades?.find((job: any) => job.building === 'base');
      if (keepJob) {
        const { building: _building, ...job } = keepJob;
        player.keepUpgrade = job;
      }
    }
    for (const field of ['barracks', 'crafting', 'goldmine', 'forest', 'quarry', 'upgrades']) delete player[field];
    if (player.eliminated) delete player.keepUpgrade;
  }

  snapshot.structures = snapshot.structures.flatMap((entry: any) => {
    const oldEntry = entry.building !== undefined;
    const structure = oldEntry ? entry.building : entry.structure;
    if (structure === 'base') return [];
    const territory = territoryBySite.get(entry.site), player = playerBySite.get(entry.site);
    let level = entry.level, construction = entry.construction, spawnTimer = entry.spawnTimer;
    if (oldEntry) {
      if ((territory.kind ?? (territory.captured ? 'captured' : 'home')) === 'captured') {
        level = territory.buildings?.[structure] ?? 0;
        const territoryJob = territory.construction;
        construction = territoryJob?.building === structure
          ? { to: 1, remaining: territoryJob.remaining, total: territoryJob.total }
          : undefined;
        spawnTimer = structure === 'barracks' ? territory.spawnTimer : undefined;
      } else {
        level = player?.eliminated ? undefined : player?.[structure] ?? 0;
        const job = player?.eliminated ? undefined : player?.upgrades?.find((candidate: any) => candidate.building === structure);
        construction = job ? { to: job.to, remaining: job.remaining, total: job.total } : undefined;
        spawnTimer = undefined;
      }
    }
    const projected = { ...entry, structure, level, ...(construction ? { construction } : {}), ...(spawnTimer !== undefined ? { spawnTimer } : {}) };
    const territoryKind = territory.kind ?? (territory.captured ? 'captured' : 'home');
    const eliminatedHome = territoryKind === 'home' && entry.site === entry.team && player?.eliminated;
    if (eliminatedHome) { delete projected.level; delete projected.construction; }
    delete projected.building; delete projected.siteIndex;
    if (!construction) delete projected.construction;
    if (structure !== 'barracks' || (territory.kind ?? (territory.captured ? 'captured' : 'home')) !== 'captured') delete projected.spawnTimer;
    return [projected];
  });

  for (const territory of snapshot.territories) {
    territory.kind = territory.kind ?? (territory.captured ? 'captured' : 'home');
    delete territory.captured;
    delete territory.buildings; delete territory.construction; delete territory.spawnTimer;
  }
  snapshot.units = snapshot.units.flatMap((unit: any) => {
    delete unit.site;
    return unit.kind === 'base' && unit.hp <= 0 ? [] : [unit];
  });
  delete snapshot.balance;
  if (snapshot.settings) { delete snapshot.settings.balance; delete snapshot.settings.map; }
  delete snapshot.map;
  return snapshot;
}

function format(value: unknown) {
  const text = JSON.stringify(value);
  return text.length > 120 ? `${text.slice(0, 117)}...` : text;
}

function diffPaths(expected: unknown, actual: unknown, path = ''): string[] {
  if (Object.is(expected, actual)) return [];
  if (Array.isArray(expected) && Array.isArray(actual)) {
    const changes: string[] = [];
    const length = Math.max(expected.length, actual.length);
    for (let index = 0; index < length; index++) {
      const childPath = `${path}[${index}]`;
      if (index >= expected.length) changes.push(`${childPath}: <missing> → ${format(actual[index])}`);
      else if (index >= actual.length) changes.push(`${childPath}: ${format(expected[index])} → <missing>`);
      else changes.push(...diffPaths(expected[index], actual[index], childPath));
      if (changes.length >= 40) break;
    }
    if (expected.length !== actual.length && changes.length < 40) changes.push(`${path || '<root>'}.length: ${expected.length} → ${actual.length}`);
    return changes;
  }
  if (expected && actual && typeof expected === 'object' && typeof actual === 'object') {
    const left = expected as Record<string, unknown>, right = actual as Record<string, unknown>;
    const changes: string[] = [];
    for (const key of [...new Set([...Object.keys(left), ...Object.keys(right)])].sort()) {
      const childPath = path ? `${path}.${key}` : key;
      if (!(key in left)) changes.push(`${childPath}: <missing> → ${format(right[key])}`);
      else if (!(key in right)) changes.push(`${childPath}: ${format(left[key])} → <missing>`);
      else changes.push(...diffPaths(left[key], right[key], childPath));
      if (changes.length >= 40) break;
    }
    return changes;
  }
  return [`${path || '<root>'}: ${format(expected)} → ${format(actual)}`];
}

test('scripted solo, multiplayer and troop-combat matches match the deterministic replay baseline', async () => {
  const combatOnly = process.env.REPLAY_COMBAT_ONLY === '1';
  const actual = combatOnly ? { combatRegressions: runCombatReplay() } : {
    soloVsAI: runReplay(false),
    multiplayer: runReplay(true),
    combatRegressions: runCombatReplay(),
  };
  const actualJson = serialize(projectReplay(actual));

  if (process.env.UPDATE_REPLAY === '1') {
    assert.equal(combatOnly, false, 'record the complete replay baseline, not the combat-only audit subset');
    await writeFile(baselinePath, actualJson, 'utf8');
    return;
  }

  let expected: unknown;
  try {
    expected = JSON.parse(await readFile(baselinePath, 'utf8'));
  } catch (error) {
    assert.fail(`Replay baseline is unavailable (${String(error)}). Record it intentionally with UPDATE_REPLAY=1 pnpm test.`);
  }

  const expectedActual = combatOnly
    ? { combatRegressions: (expected as Record<string, unknown>)?.combatRegressions }
    : expected;
  const changes = diffPaths(projectReplay(expectedActual), JSON.parse(actualJson));
  assert.equal(changes.length, 0, `Replay baseline mismatch (${changes.length} shown):\n${changes.join('\n')}`);
});
