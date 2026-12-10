import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { BALANCES, registerBalance, type Balance } from '../src/game/balance';
import { homeStructure } from '../src/game/structures';
import { ordinaryAttackModifier } from '../src/game/combat';
import { defaultSettings, validateSettings } from '../src/game/match';
import { createWorld, spawn } from '../src/game/world';
import { step } from '../src/game/simulation';
import { hudMarkup } from '../src/ui/bottom-hud';
import { itemDescription, troopRoleDescription } from '../src/game/balance-text';

const defaultSnapshot = JSON.parse(await readFile(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'balance-default.json'), 'utf8'));

function numericValues(value: unknown): unknown {
  if (typeof value === 'number') return value;
  if (Array.isArray(value)) return value.map(numericValues).filter(numeric => numeric !== undefined);
  if (!value || typeof value !== 'object') return undefined;
  return Object.fromEntries(Object.entries(value).flatMap(([key, child]) => {
    const numeric = numericValues(child);
    return numeric === undefined || numeric && typeof numeric === 'object' && !Array.isArray(numeric) && Object.keys(numeric).length === 0
      ? [] : [[key, numeric]];
  }));
}

test('the default Balance retains every numeric value captured before the move', () => {
  const world = createWorld();
  assert.deepEqual(numericValues(world.balance), defaultSnapshot);
  assert.equal(Object.isFrozen(BALANCES.default), true);
  assert.equal(Object.isFrozen(BALANCES.default.stats.footman), true);
  assert.equal(validateSettings({ slots: defaultSettings().slots }).balance, 'default', 'settings from old clients resolve to the default Balance');
  assert.throws(() => validateSettings({ ...defaultSettings(), balance: 'missing' }), /Unknown match Balance/);
});

test('a short match applies fixture cost, damage modifiers and income against default', t => {
  const fixture = structuredClone(BALANCES.default) as Balance;
  fixture.stats.footman.damage = 100;
  fixture.troopCosts.footman.gold = 50;
  fixture.attackModifiers.normal.footman.knight = 2;
  fixture.attackModifiers.melee.footman.knight = 2;
  fixture.rules.incomeRates.gold[1] = 20;
  const unregister = registerBalance('fixture', fixture);
  t.after(unregister);
  assert.equal(Object.isFrozen(BALANCES.fixture.stats.footman), true, 'registered entries are frozen deeply');

  const settings = defaultSettings(); settings.balance = 'fixture';
  const worlds = [createWorld(), createWorld(settings)];
  for (const world of worlds) {
    world.aiEnabled = false; world.regiments = []; world.units = [];
    for (const player of world.players) { homeStructure(world, player.id, 'goldmine')!.level = player.id === 1 ? 1 : 0; player.gold = player.id === 0 ? 33 : 0; player.production.interval = player.id === 0 ? 1 : 0; player.production.timer = 1; player.production.counts = { footman: 1, archer: 0, musketeer: 0, knight: 0 }; player.production.reserve = 0; }
    const attacker = spawn(world, 0, 'footman', { x: 20, z: 20 });
    const defender = spawn(world, 1, 'knight', { x: 21.5, z: 20 });
    world.units = [attacker, defender];
    world.players[1].autoTracking = false;
    attacker.target = defender.id; attacker.order = 'attack'; defender.attackTimer = 100;
  }
  const [normal, tuned] = worlds;
  assert.notEqual(tuned.balance, BALANCES.fixture, 'each world owns a mutable balance copy');
  assert.deepEqual(tuned.balance, BALANCES.fixture);
  assert.equal(ordinaryAttackModifier(tuned, tuned.units[0], tuned.units[1]), 2);
  for (let i = 0; i < 60; i++) { step(normal, 0.05); step(tuned, 0.05); }
  assert.ok(tuned.units[1].hp < normal.units[1].hp, 'the tuned damage and modifier change combat outcome');
  assert.ok(normal.units.filter(u => u.team === 0 && u.kind === 'footman').length > tuned.units.filter(u => u.team === 0 && u.kind === 'footman').length, 'the increased footman cost changes recruitment');
  assert.ok(tuned.players[1].gold > normal.players[1].gold, 'the changed goldmine income changes the economy');
  tuned.balance.stats.footman.damage = 99;
  assert.equal(BALANCES.fixture.stats.footman.damage, 100, 'world-local tuning cannot mutate the registry entry');
});

test('HUD regiment controls use the selected Balance count', () => {
  const fixture = structuredClone(BALANCES.default) as Balance;
  fixture.rules.regimentCount = 3;
  const markup = hudMarkup(false, fixture);
  assert.equal([...markup.matchAll(/data-regiment="\d+"/g)].length, 3);
});

test('item and troop descriptions use the selected Balance values', () => {
  const fixture = structuredClone(BALANCES.default) as Balance;
  fixture.items.sword.bonuses.melee = 99;
  fixture.attackModifiers.normal.footman.knight = 1.75;
  assert.match(itemDescription('sword', fixture), /\+99 melee damage/);
  assert.match(troopRoleDescription('footman', fixture), /\+75% damage to knights/);
});
