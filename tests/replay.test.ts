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
  const actualJson = serialize(actual);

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
  const changes = diffPaths(expectedActual, JSON.parse(actualJson));
  assert.equal(changes.length, 0, `Replay baseline mismatch (${changes.length} shown):\n${changes.join('\n')}`);
});
