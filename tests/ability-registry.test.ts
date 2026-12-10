import assert from 'node:assert/strict';
import test from 'node:test';
import { registerAbilityDefinition } from '../src/game/ability-registry';
import { registerAbilityHook } from '../src/game/ability-hooks';
import { cast } from '../src/game/abilities';
import { registerBalance, BALANCES } from '../src/game/balance';
import { activeAura, auraRingData } from '../src/game/aura';
import { ABILITIES, SHOP_TOMES, SKILLS } from '../src/game/config';
import { commandCard } from '../src/game/command-card';
import { skillReason, trainSkill } from '../src/game/skills';
import { damageUnit, stepCombat } from '../src/game/combat';
import { defaultSettings } from '../src/game/match';
import { createWorld, spawn } from '../src/game/world';
import { refreshStats } from '../src/game/hero';
import { applyAction } from '../src/game/actions';

function castFixture(id: keyof typeof ABILITIES, rank: number) {
  const w = createWorld();
  w.aiEnabled = false;
  w.units = [];
  w.nextId = 1;
  w.effects = [];
  w.players[0].alliance = 0;
  for (let team = 1; team < 4; team++) w.players[team].alliance = 1;
  const p = w.players[0];
  p.skills[id] = rank;
  p.mana = 120;
  const hero = spawn(w, 0, 'hero', { x: 10, z: 10 });
  const ally = spawn(w, 0, 'footman', { x: 12, z: 10 });
  const enemy = spawn(w, 2, 'footman', { x: 13, z: 10 });
  hero.hp = 500;
  ally.hp = 100;
  enemy.hp = 1000;
  for (const regiment of w.regiments) regiment.cohesion = 25;
  const enemyHp = enemy.hp;
  assert.equal(cast(w, 0, id), true);
  return {
    w, p, hero, ally, enemy,
    result: {
      heroHp: hero.hp, allyHp: ally.hp, cohesion: w.regiments.find(r => r.team === 0 && r.index === 0)!.cohesion,
      damage: enemyHp - enemy.hp, mana: p.mana, cooldown: p.cooldowns[id],
      rallyUntil: p.auraTimers.rally, warcryUntil: p.auraTimers.warcry, standfastUntil: p.auraTimers.standfast,
      effect: w.effects[0],
    },
  };
}

test('rank-one and maximum-rank ability casts preserve exact outcomes', () => {
  const expected: Record<string, { rank1: unknown; max: unknown }> = {
    rally: {
      rank1: { heroHp: 500, allyHp: 100, cohesion: 55, damage: 0, mana: 75, cooldown: 24, rallyUntil: 10, warcryUntil: 0, standfastUntil: 0, effect: { x: 10, z: 10, life: 1.3, duration: 1.3, radius: 16, color: '#ffdf65', kind: 'rally', source: 1, height: 0 } },
      max: { heroHp: 500, allyHp: 100, cohesion: 75, damage: 0, mana: 75, cooldown: 24, rallyUntil: 10, warcryUntil: 0, standfastUntil: 0, effect: { x: 10, z: 10, life: 1.3, duration: 1.3, radius: 16, color: '#ffdf65', kind: 'rally', source: 1, height: 0 } },
    },
    wind: {
      rank1: { heroHp: 950, allyHp: 100, cohesion: 25, damage: 0, mana: 80, cooldown: 22, rallyUntil: 0, warcryUntil: 0, standfastUntil: 0, effect: { x: 10, z: 10, life: 1.3, duration: 1.3, radius: 3, color: '#65efa1', kind: 'wind', source: 1, height: 0 } },
      max: { heroHp: 1310, allyHp: 100, cohesion: 25, damage: 0, mana: 80, cooldown: 22, rallyUntil: 0, warcryUntil: 0, standfastUntil: 0, effect: { x: 10, z: 10, life: 1.3, duration: 1.3, radius: 3, color: '#65efa1', kind: 'wind', source: 1, height: 0 } },
    },
    cleave: {
      rank1: { heroHp: 500, allyHp: 100, cohesion: 25, damage: 263.25, mana: 85, cooldown: 18, rallyUntil: 0, warcryUntil: 0, standfastUntil: 0, effect: { x: 10, z: 10, life: 0.9, duration: 0.9, radius: 6, color: '#ffbc65', kind: 'cleave', source: 1, height: 0 } },
      max: { heroHp: 500, allyHp: 100, cohesion: 25, damage: 473.8499999999999, mana: 85, cooldown: 18, rallyUntil: 0, warcryUntil: 0, standfastUntil: 0, effect: { x: 10, z: 10, life: 0.9, duration: 0.9, radius: 6, color: '#ffbc65', kind: 'cleave', source: 1, height: 0 } },
    },
    warcry: {
      rank1: { heroHp: 500, allyHp: 100, cohesion: 25, damage: 0, mana: 75, cooldown: 32, rallyUntil: 0, warcryUntil: 12, standfastUntil: 0, effect: { x: 10, z: 10, life: 1.3, duration: 1.3, radius: 16, color: '#fb7759', kind: 'warcry', source: 1, height: 0 } },
      max: { heroHp: 500, allyHp: 100, cohesion: 25, damage: 0, mana: 75, cooldown: 32, rallyUntil: 0, warcryUntil: 12, standfastUntil: 0, effect: { x: 10, z: 10, life: 1.3, duration: 1.3, radius: 16, color: '#fb7759', kind: 'warcry', source: 1, height: 0 } },
    },
    standfast: {
      rank1: { heroHp: 500, allyHp: 100, cohesion: 25, damage: 0, mana: 75, cooldown: 32, rallyUntil: 0, warcryUntil: 0, standfastUntil: 12, effect: { x: 10, z: 10, life: 1.3, duration: 1.3, radius: 16, color: '#72cdff', kind: 'standfast', source: 1, height: 0 } },
      max: { heroHp: 500, allyHp: 100, cohesion: 25, damage: 0, mana: 75, cooldown: 32, rallyUntil: 0, warcryUntil: 0, standfastUntil: 12, effect: { x: 10, z: 10, life: 1.3, duration: 1.3, radius: 16, color: '#72cdff', kind: 'standfast', source: 1, height: 0 } },
    },
    ultimate: {
      rank1: { heroHp: 1220, allyHp: 160, cohesion: 100, damage: 0, mana: 30, cooldown: 90, rallyUntil: 0, warcryUntil: 0, standfastUntil: 0, effect: { x: 10, z: 10, life: 1.3, duration: 1.3, radius: 20, color: '#cc9eff', kind: 'ultimate', source: 1, height: 0 } },
      max: { heroHp: 1220, allyHp: 160, cohesion: 100, damage: 0, mana: 30, cooldown: 90, rallyUntil: 0, warcryUntil: 0, standfastUntil: 0, effect: { x: 10, z: 10, life: 1.3, duration: 1.3, radius: 20, color: '#cc9eff', kind: 'ultimate', source: 1, height: 0 } },
    },
  };
  for (const id of Object.keys(ABILITIES) as (keyof typeof ABILITIES)[]) {
    const maximum = createWorld().balance.skills[id].max;
    assert.deepEqual(castFixture(id, 1).result, expected[id].rank1, `${id} rank 1`);
    assert.deepEqual(castFixture(id, maximum).result, expected[id].max, `${id} rank ${maximum}`);
  }
});

test('War Cry and Stand Fast preserve exact rank-scaled damage in combat hooks', () => {
  const dealt = (ability: 'warcry' | 'standfast', rank: number) => {
    const w = createWorld();
    w.aiEnabled = false; w.units = []; w.nextId = 1; w.effects = [];
    w.players[0].alliance = 0;
    for (let team = 1; team < 4; team++) w.players[team].alliance = 1;
    const p = w.players[0]; p.skills[ability] = rank; p.mana = 120;
    const hero = spawn(w, 0, 'hero', { x: 10, z: 10 });
    const sourceTeam = ability === 'warcry' ? 0 : 2, targetTeam = ability === 'warcry' ? 2 : 0;
    const attacker = spawn(w, sourceTeam, 'footman', { x: 11, z: 10 });
    const target = spawn(w, targetTeam, 'footman', { x: 12, z: 10 });
    w.regiments.find(regiment => regiment.team === targetTeam && regiment.index === 0)!.cohesion = 0;
    attacker.order = 'attack'; attacker.target = target.id; attacker.attackTimer = 0;
    target.attackTimer = 100; hero.attackTimer = 100;
    w.players[2].autoTracking = false;
    const before = target.hp;
    assert.equal(cast(w, 0, ability), true);
    stepCombat(w, 0.05);
    return before - target.hp;
  };
  assert.equal(dealt('warcry', 1), 16.900000000000006);
  assert.equal(dealt('warcry', 3), 19.5);
  assert.equal(dealt('standfast', 1), 9.75);
  assert.equal(dealt('standfast', 3), 8.449999999999989);
});

test('skill training reasons and command-card ability slots keep their exact text and hotkeys', () => {
  const w = createWorld(), p = w.players[0];
  assert.equal(skillReason(p, 'discipline', w.balance), 'Requires level 5');
  p.level = 5;
  assert.equal(skillReason(p, 'discipline', w.balance), 'Requires Rally 1');
  p.skills.rally = 1;
  p.highestLevel = 5;
  assert.equal(skillReason(p, 'discipline', w.balance), null);
  p.level = 1;
  p.abilityOrder = ['rally'];
  assert.equal(skillReason(p, 'wind', w.balance), 'Next ability slot at level 5');
  p.level = 12;
  p.abilityOrder = ['rally', 'wind', 'cleave'];
  assert.equal(skillReason(p, 'warcry', w.balance), 'Requires Tier 2');
  p.tier = 2;
  assert.equal(skillReason(p, 'warcry', w.balance), 'Requires Martial Training 2');
  p.highestLevel = 12;
  assert.equal(skillReason(p, 'warcry', w.balance), 'Requires Martial Training 2');
  p.skills.martial = 2;
  assert.equal(skillReason(p, 'warcry', w.balance), 'All 3 normal ability slots are filled');
  p.skills.rally = w.balance.skills.rally.max;
  assert.equal(skillReason(p, 'rally', w.balance), 'Maximum rank');
  p.skills.rally = 1;
  p.highestLevel = 1;
  p.abilityOrder = [];
  p.level = 4;
  assert.equal(skillReason(p, 'rally', w.balance), 'Earn another skill point through leveling');
  p.eliminated = true;
  assert.equal(skillReason(p, 'rally', w.balance), 'Keep destroyed');
  p.eliminated = false;

  const hero = w.units.find(unit => unit.team === 0 && unit.kind === 'hero')!;
  p.abilityOrder = ['cleave', 'rally', 'wind'];
  p.skills.ultimate = 1;
  const slots = commandCard(w, 0, { ids: new Set([hero.id]) });
  assert.deepEqual(slots.filter(slot => slot.command.type === 'ability').map(slot => [slot.key, slot.command.type === 'ability' ? slot.command.ability : '', slot.label, slot.description]), [
    ['a', 'cleave', 'Sweeping Strike', 'Unlock a melee area attack. Each rank increases damage. 18s cooldown.'],
    ['s', 'rally', 'Rally', 'Unlock troop speed and cohesion burst. Each rank improves speed and restores 5 cohesion. 24s cooldown.'],
    ['d', 'wind', 'Second Wind', 'Unlock commander healing: 25% HP plus 5% per additional rank. 22s cooldown.'],
    ['c', 'ultimate', "Commander's Resolve", 'Restore 40% hero HP, 25% nearby troop HP and full cohesion. 90s cooldown.'],
  ]);
});

test('a registered ability definition, hook and fixture Balance need no per-ability call-site edits', () => {
  const fixtureBalance = structuredClone(BALANCES.default);
  Object.assign(fixtureBalance.abilities, {
    fixture: { cost: 7, cooldown: 11, radius: 9, heal: 15, hpMultiplier: 1.1 },
    'fixture-aura': { cost: 5, cooldown: 13, radius: 12, duration: 18, damageTakenFactor: 0.5 },
  });
  Object.assign(fixtureBalance.skills, { fixture: { max: 1, level: 1, tier: 1 }, 'fixture-aura': { max: 1, level: 1, tier: 1 } });
  Object.assign(fixtureBalance.shopTomes, { 'fixture-aura': { buy: 25 } });
  const unregisterBalance = registerBalance('ability-registry-fixture', fixtureBalance);
  const unregisterDefinition = registerAbilityDefinition({
    id: 'fixture', name: 'Fixture Mend', branch: 'Endurance', active: true,
    description: 'Restores {amount:balance.abilities.fixture.heal} health.',
    hotkey: { slot: 'normal' },
    effect: { color: '#abcdef', duration: 0.7, radiusSource: 'balance.abilities.fixture.radius', style: 'burst' },
  });
  const unregisterAuraDefinition = registerAbilityDefinition({
    id: 'fixture-aura', name: 'Fixture Ward', branch: 'Endurance', active: true,
    description: 'Fixture ward.', hotkey: { slot: 'normal' },
    effect: { color: '#abc123', duration: 0.8, radiusSource: 'balance.abilities.fixture-aura.radius', style: 'defense' },
    shopTome: { name: 'Fixture Ward tome', description: 'Grants Fixture Ward.' },
    auraChannels: ['damageTaken'], auraVisual: { ringColor: '#89abcd', emblem: { style: 'shield', color: '#789abc' } },
  });
  const unregisterHook = registerAbilityHook('onCast', 'fixture', ({ world, hero }) => {
    hero.hp = Math.min(hero.maxHp, hero.hp + world.balance.abilities.fixture.heal);
  });
  const unregisterStatHook = registerAbilityHook('statRefresh', 'fixture', (world, _player, _unit, isHero) =>
    isHero ? { hpMultiplier: world.balance.abilities.fixture.hpMultiplier } : undefined);
  const unregisterAuraCastHook = registerAbilityHook('onCast', 'fixture-aura', ({ world, player }) => {
    player.auraTimers['fixture-aura'] = world.time + world.balance.abilities['fixture-aura'].duration;
  });
  const unregisterAuraDamageHook = registerAbilityHook('damageModifier', 'fixture-aura', (world, victim) =>
    activeAura(world, victim, 'fixture-aura') ? world.balance.abilities['fixture-aura'].damageTakenFactor : undefined);
  try {
    const w = createWorld({ ...defaultSettings(), balance: 'ability-registry-fixture' });
    const p = w.players[0], hero = w.units.find(unit => unit.team === 0 && unit.kind === 'hero')!;
    w.aiEnabled = false;
    w.players[0].alliance = w.players[1].alliance = 0;
    w.players[2].alliance = w.players[3].alliance = 1;
    p.highestLevel = 1;
    assert.equal(Object.hasOwn(SKILLS.fixture, 'description'), false);
    hero.hp = hero.maxHp - 20;
    assert.equal(trainSkill(w, 0, 'fixture'), true);
    p.skills.resilience = 1;
    refreshStats(w, 0);
    assert.ok(Math.abs(hero.maxHp - 2178) < 1e-9, 'fixture and Resilience stat refresh hooks multiply in definition order');
    assert.deepEqual(commandCard(w, 0, { ids: new Set([hero.id]) }).find(slot => slot.command.type === 'ability' && slot.command.ability === 'fixture'), {
      key: 'a', command: { type: 'ability', ability: 'fixture' }, label: 'Fixture Mend', detail: '7 mana',
      reason: undefined, description: 'Restores 15 health. 11s cooldown.',
    });
    hero.hp = hero.maxHp - 20;
    assert.equal(cast(w, 0, 'fixture'), true);
    assert.equal(hero.hp, hero.maxHp - 5);
    assert.equal(p.mana, 113);
    assert.equal(p.cooldowns.fixture, 11);
    assert.deepEqual(w.effects[0], { x: hero.x, z: hero.z, life: 0.7, duration: 0.7, radius: 9, color: '#abcdef', kind: 'fixture', source: hero.id, height: 0 });

    hero.x = w.map.merchant.x; hero.z = w.map.merchant.z; p.gold = 100;
    assert.equal(SHOP_TOMES['fixture-aura']?.name, 'Fixture Ward tome');
    assert.equal(applyAction(w, 0, { type: 'consumable', item: 'fixture-aura' }), true);
    assert.deepEqual(commandCard(w, 0, { ids: new Set([hero.id]) }).find(slot => slot.command.type === 'ability' && slot.command.ability === 'fixture-aura')?.label, 'Fixture Ward');
    hero.x = 20; hero.z = 20;
    assert.equal(cast(w, 0, 'fixture-aura'), true);
    assert.equal(p.auraTimers['fixture-aura'], 18);
    assert.deepEqual(w.effects[1], { x: 20, z: 20, life: 0.8, duration: 0.8, radius: 12, color: '#abc123', kind: 'fixture-aura', source: hero.id, height: 0 });
    assert.deepEqual(auraRingData(w, 0).find(ring => ring.id === 'fixture-aura'), {
      id: 'fixture-aura', radius: 12, until: 18, ringColor: '#89abcd', emblem: { style: 'shield', color: '#789abc' },
    });
    const victim = w.units.find(unit => unit.team === 1 && unit.kind === 'footman')!;
    const attacker = w.units.find(unit => unit.team === 2 && unit.kind === 'footman')!;
    Object.assign(victim, { x: 21, z: 20 }); Object.assign(attacker, { x: 22, z: 20 });
    w.regiments.find(regiment => regiment.team === victim.team && regiment.index === victim.regiment)!.cohesion = 0;
    const hp = victim.hp;
    damageUnit(w, victim, attacker, 100);
    assert.equal(hp - victim.hp, 50);
  } finally {
    unregisterAuraDamageHook();
    unregisterAuraCastHook();
    unregisterStatHook();
    unregisterHook();
    unregisterAuraDefinition();
    unregisterDefinition();
    unregisterBalance();
  }
  assert.equal(ABILITIES.fixture, undefined);
  assert.equal(ABILITIES['fixture-aura'], undefined);
  assert.equal(SHOP_TOMES['fixture-aura'], undefined);
});
