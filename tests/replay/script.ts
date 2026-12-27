import assert from 'node:assert/strict';
import { applyAction, type GameAction, defaultSettings, step, createWorld, spawn, type World } from '../../src/game/core';
import { MAPS } from '../../src/game/maps';
const MAP = MAPS.default;
import { gatePosition, homeStructure } from '../../src/game/structures';

const STEP = 0.05;
// The boss stands in the middle of the river loop, so the single scripted army crosses its ford before the fight: the boss falls
// at about 162 s (#120), later than when the river lay by the Gates, and the scenario runs to 190 s.
const DURATION = 190;

type ScheduledAction = { at: number; seat: number; action: GameAction };

function replaySnapshot(world: World) {
  const snapshot = structuredClone(world) as Omit<World, 'balance'> & { balance?: World['balance'] };
  delete snapshot.balance;
  if (snapshot.settings) { delete snapshot.settings.balance; delete snapshot.settings.map; }
  delete (snapshot as { map?: unknown }).map;
  // A Gate's geometry comes from the Map, which is not part of the baseline (tests/gate-geometry.test.ts pins it).
  for (const gate of snapshot.gates as Partial<World['gates'][number]>[]) { delete gate.x; delete gate.z; delete gate.facing; delete gate.openingHalf; delete gate.lineHalf; delete gate.passageHalf; }
  for (const player of snapshot.players as unknown as (Record<string, unknown> & { auraTimers: Record<string, number> })[]) {
    player.rallyUntil = player.auraTimers.rally ?? 0;
    player.warcryUntil = player.auraTimers.warcry ?? 0;
    player.standfastUntil = player.auraTimers.standfast ?? 0;
    delete player.auraTimers;
  }
  return snapshot;
}
function makeWorld(multiplayer: boolean) {
  const settings = defaultSettings();
  settings.slots[0].controller = 'human';
  settings.slots[0].alliance = 0;
  if (multiplayer) {
    settings.slots[1].controller = 'human';
    settings.slots[1].alliance = 0;
    settings.slots[2].controller = 'ai';
    settings.slots[2].alliance = 1;
    settings.slots[3].controller = 'ai';
    settings.slots[3].alliance = 1;
  } else {
    settings.slots[1].controller = 'ai';
    settings.slots[1].alliance = 1;
    settings.slots[2].controller = 'ai';
    settings.slots[2].alliance = 2;
    settings.slots[3].controller = 'ai';
    settings.slots[3].alliance = 3;
  }

  const world = createWorld(settings);
  const humanSeats = multiplayer ? [0, 1] : [0];
  const targets = new Map<number, number>();
  const duelTargets = new Map<number, number>();

  // The scripted armies are small and a new hero is weak (#244): the boss starts hurt, so that the replay has his death in it.
  world.units.find(unit => unit.kind === 'boss')!.hp = 3_000;
  for (const seat of humanSeats) {
    // These are match fixture resources and XP, equivalent to a prepared replay
    // scenario. All subsequent gameplay changes use player actions and ticks.
    Object.assign(world.players[seat], { gold: 20_000, wood: 10_000, ore: 10_000, xp: 100_000 });
    world.players[seat].autoTracking = false;
    const archer = spawn(world, seat, 'archer', gatePosition(seat, MAP));
    archer.regiment = 8;
    archer.tactical = true;
    archer.goal = { x: archer.x, z: archer.z };
    const targetSite = multiplayer ? (seat === 0 ? 2 : 3) : 1;
    const target = world.units.find(unit => unit.team === targetSite && unit.kind === 'base')!;
    target.hp = 1;
    targets.set(seat, target.id);
    const hero = world.units.find(unit => unit.team === seat && unit.kind === 'hero')!;
    hero.x = target.x + Math.sign(MAP.territories[seat].base.x - target.x || 1) * (world.balance.stats.base.radius + 0.5);
    hero.z = target.z;
    hero.goal = { x: hero.x, z: hero.z };
    hero.order = 'hold';
    const duel = spawn(world, targetSite, 'footman', { x: hero.x + 2, z: hero.z });
    duel.hp = 1;
    duelTargets.set(seat, duel.id);
    // Keep the approach clear so the replay can exercise the keep and captured
    // territory systems instead of spending its full duration breaching a gate.
    const enemyGate = world.gates.find(gate => gate.site === targetSite)!;
    enemyGate.mode = 'heldOpen'; enemyGate.open = true;
  }

  return { world, humanSeats, targets, duelTargets };
}

function makeScript(world: World, seats: number[], targets: Map<number, number>, duelTargets: Map<number, number>): ScheduledAction[] {
  const actions: ScheduledAction[] = [];
  const add = (at: number, seat: number, action: GameAction) => actions.push({ at, seat, action });

  for (const seat of seats) {
    const troops = world.units.filter(unit => unit.team === seat && unit.kind === 'footman');
    const boss = world.units.find(unit => unit.kind === 'boss')!;
    const archer = world.units.find(unit => unit.team === seat && unit.kind === 'archer')!;
    const hero = world.units.find(unit => unit.team === seat && unit.kind === 'hero')!;
    const target = targets.get(seat)!;
    const duel = world.units.find(unit => unit.id === duelTargets.get(seat))!;
    const ownSite = seat;

    add(0, seat, { type: 'production', field: 'interval', value: 10 });
    add(0, seat, { type: 'production', field: 'reserve', value: 0 });
    add(0, seat, { type: 'production', field: 'regiment', value: 1 });
    add(0, seat, { type: 'roster', kind: 'archer', delta: 1 });
    add(0, seat, { type: 'assign', ids: [troops[0].id], index: 1 });
    add(0, seat, { type: 'regimentSetting', indices: [0, 1], field: 'engagement', value: 'charge' });
    add(0, seat, { type: 'order', ids: [troops[1].id], order: 'move', point: { x: MAP.boss.x - 8, z: MAP.boss.z } });
    add(0, seat, { type: 'order', ids: [troops[2].id, troops[3].id], regiments: [0], order: 'advance', point: MAP.boss });
    add(0, seat, { type: 'order', ids: [hero.id], order: 'attack', point: { x: duel.x, z: duel.z }, target: duel.id });
    const keep = world.units.find(unit => unit.id === target)!;
    if (seat === 0) add(1, seat, { type: 'order', ids: [hero.id], order: 'attack', point: { x: keep.x, z: keep.z }, target });
    add(40, seat, { type: 'order', ids: [hero.id], order: 'attack', point: MAP.boss, target: boss.id });

    // The human gate opens again after a paid close; tower completion and a
    // generated archer make this a real garrison/dismount action sequence.
    add(0, seat, { type: 'gate', site: ownSite, action: 'lock' });
    add(1, seat, { type: 'gate', site: ownSite, action: 'auto' });
    add(2, seat, { type: 'gate', site: ownSite, action: 'tower' });

    for (const structure of ['forest', 'quarry', 'crafting', 'barracks'] as const) {
      const site = homeStructure(world, seat, structure)!;
      add(0, seat, { type: 'upgradeStructure', id: site.id });
    }
    add(16, seat, { type: 'upgradeKeep' });
    add(18, seat, { type: 'craft', item: 'sword' });
    add(24, seat, { type: 'equip', item: 'sword' });
    add(25, seat, { type: 'craft', item: 'armor' });
    add(30, seat, { type: 'order', ids: [troops[0].id], order: 'hold' });
    add(34, seat, { type: 'garrison', unit: archer.id, site: ownSite });
    add(39, seat, { type: 'dismount', unit: archer.id });
    add(40, seat, { type: 'order', ids: [troops[0].id], order: 'move', point: MAP.boss });

    add(70, seat, { type: 'training', training: 'warfare' });
    add(70, seat, { type: 'skill', skill: 'rally' });
    add(70, seat, { type: 'skill', skill: 'cleave' });
    add(70, seat, { type: 'skill', skill: 'wind' });
    add(70, seat, { type: 'skill', skill: 'discipline' });
    add(70, seat, { type: 'skill', skill: 'martial' });
    add(70, seat, { type: 'skill', skill: 'resilience' });
    add(70, seat, { type: 'skill', skill: 'ultimate' });
    add(72, seat, { type: 'ability', ability: 'rally' });
    add(88, seat, { type: 'ability', ability: 'cleave' });
    add(104, seat, { type: 'ability', ability: 'wind' });
    add(136, seat, { type: 'ability', ability: 'ultimate' });

    // Construct only for seat 0 so the multi-human scenario retains an AI
    // opponent for the full replay after the first keep is captured.
    if (seat === 0) {
      const mine = world.structures.find(s => s.site === keep.team && s.structure === 'goldmine')!;
      add(2, seat, { type: 'upgradeStructure', id: mine.id });
    }
  }

  return actions.sort((a, b) => a.at - b.at || a.seat - b.seat);
}

function actionTime(seconds: number) {
  return Math.round(seconds / STEP);
}

function runDoctrineProbes() {
  const settings = defaultSettings();
  settings.slots[0].controller = 'human'; settings.slots[0].alliance = 0;
  settings.slots[1].controller = 'human'; settings.slots[1].alliance = 1;
  settings.slots[2].controller = 'closed'; settings.slots[3].controller = 'closed';
  const world = createWorld(settings);
  world.aiEnabled = false;
  for (const seat of [0, 1]) {
    const hero = world.units.find(unit => unit.team === seat && unit.kind === 'hero')!;
    hero.x = MAP.territories[seat].base.x; hero.z = MAP.territories[seat].base.z; hero.goal = { x: hero.x, z: hero.z }; hero.order = 'hold';
  }
  const aggressive = spawn(world, 0, 'footman', { x: -40, z: -40 }, 0);
  const aggressiveTarget = spawn(world, 1, 'footman', { x: -40 + 13 + world.balance.stats.footman.radius + 0.2, z: -40 }, 0);
  const charge = spawn(world, 0, 'knight', { x: 30, z: -40 }, 1);
  const chargeTarget = spawn(world, 1, 'footman', { x: 30 + 18 + world.balance.stats.footman.radius + 0.2, z: -40 }, 1);
  const defensive = spawn(world, 1, 'footman', { x: -40, z: 35 }, 2);
  const defensiveTarget = spawn(world, 0, 'footman', { x: -40 + 7 + world.balance.stats.footman.radius + 0.2, z: 35 }, 2);
  assert.equal(applyAction(world, 0, { type: 'regimentSetting', indices: [1], field: 'engagement', value: 'charge' }), true);
  assert.equal(applyAction(world, 1, { type: 'regimentSetting', indices: [2], field: 'engagement', value: 'defensive' }), true);
  assert.equal(applyAction(world, 0, { type: 'heroSetting', field: 'autoTracking', value: true }), true);
  assert.equal(applyAction(world, 1, { type: 'heroSetting', field: 'autoTracking', value: true }), true);
  for (const [seat, unit] of [[0, aggressive], [0, charge], [1, defensive]] as const) {
    assert.equal(applyAction(world, seat, { type: 'order', ids: [unit.id], order: 'advance', point: { x: unit.x, z: unit.z } }), true);
  }
  world.time = 0;
  step(world, STEP);
  return {
    aggressiveAggro: Number(aggressive.autoTarget === aggressiveTarget.id),
    chargeAggro: Number(charge.autoTarget === chargeTarget.id),
    defensiveAggro: Number(defensive.autoTarget === defensiveTarget.id),
  };
}

export function runReplay(multiplayer: boolean) {
  const { world, humanSeats, targets, duelTargets } = makeWorld(multiplayer);
  const actions = makeScript(world, humanSeats, targets, duelTargets);
  const checkpoints = new Set<number>();
  let next = 0;

  for (let tick = 0; tick < actionTime(DURATION); tick++) {
    while (next < actions.length && actionTime(actions[next].at) === tick) {
      const scheduled = actions[next++];
      const accepted = applyAction(world, scheduled.seat, scheduled.action);
      assert.equal(accepted, true,
        `replay action rejected at t=${scheduled.at}s, seat ${scheduled.seat}: ${JSON.stringify(scheduled.action)}`);
    }

    world.time = tick * STEP;
    // At fixed 20 Hz, all simulation systems (including AI) advance through
    // the same public simulation entry point used by the game loop.
    step(world, STEP);

    const frame = tick + 1;
    const seconds = [30, 90, 150, 170].find(checkpoint => actionTime(checkpoint) === frame);
    if (seconds !== undefined) {
      for (const seat of humanSeats) {
        const targetSite = multiplayer ? (seat === 0 ? 2 : 3) : 1;
        if (seconds === 30) {
          assert.ok(world.units.some(unit => unit.team === seat && unit.kind === 'archer' && unit.regiment === 1),
            `seat ${seat} trained an archer into regiment 1 by t=30s`);
        }
        if (seconds === 90) {
          assert.ok(!world.units.some(unit => unit.id === duelTargets.get(seat)), `seat ${seat} killed its staged opponent by t=90s`);
        }
        if (seconds === 30 && seat === 0) {
          assert.equal(world.territories[targetSite].owner, seat, `seat ${seat} captured territory ${targetSite} by t=30s`);
          assert.equal(world.structures.find(s => s.site === targetSite && s.structure === 'goldmine')?.level, 1, `seat ${seat} completed a captured gold mine by t=30s`);
        }
      }
      if (seconds === 170) assert.ok(!world.units.some(unit => unit.kind === 'boss'), 'the scripted armies defeated the boss by t=170s');
      checkpoints.add(seconds);
    }
  }

  assert.deepEqual([...checkpoints], [30, 90, 150, 170]);
  return replaySnapshot(world);
}

export function runCombatReplay() {
  const settings = defaultSettings();
  settings.slots[0].controller = 'human'; settings.slots[0].alliance = 0;
  settings.slots[1].controller = 'human'; settings.slots[1].alliance = 1;
  settings.slots[2].controller = 'closed'; settings.slots[3].controller = 'closed';
  const world = createWorld(settings);
  world.aiEnabled = false;
  // Heroes with the health of grown ones, so that their fight goes on through every suit of armour (#244).
  world.balance.stats.hero.hp = 1_800;
  world.units = world.units.filter(unit => unit.team < 2 && (unit.kind === 'base' || unit.kind === 'gate' || unit.kind === 'hero'));
  world.effects = [];

  for (const seat of [0, 1]) {
    const p = world.players[seat];
    Object.assign(p, { gold: 20_000, wood: 10_000, ore: 10_000, tier: 2, level: 20, highestLevel: 20, xp: 0, autoTracking: false });
    homeStructure(world, seat, 'crafting')!.level = 2;
    p.production.interval = 0;
    const hero = world.units.find(unit => unit.team === seat && unit.kind === 'hero')!;
    Object.assign(hero, { x: MAP.merchant.x, z: MAP.merchant.z, hp: seat === 0 ? 150 : 1_800, maxHp: 1_800, order: 'hold', goal: { x: MAP.merchant.x, z: MAP.merchant.z } });
  }
  const azure = world.players[0];
  azure.items.amulet = true;
  azure.items.archmage = true;
  azure.equipment.charm = 'archmage';
  azure.skills.rally = 2;
  azure.skills.warcry = 2;
  azure.skills.standfast = 2;
  azure.skills.wind = 1;
  azure.training.command = 1;
  azure.abilityOrder = ['rally', 'wind'];
  azure.mana = 260;
  const crimson = world.players[1];
  crimson.items.armor = true;
  crimson.items.runicarmor = true;
  crimson.items.bulwark = true;
  crimson.equipment.armor = 'bulwark';

  const addFighter = (team: 0 | 1, kind: 'footman' | 'archer' | 'musketeer' | 'knight', regiment: number, x: number, z: number) => {
    const unit = spawn(world, team, kind, { x, z }, regiment);
    unit.tactical = true; unit.order = 'hold'; unit.goal = { x, z };
    return unit;
  };

  // The pairs are kept in separate pockets so each modifier has a known target.
  const wallFootman = addFighter(0, 'footman', 1, 10, 45);
  const wallAngleFootman = addFighter(0, 'footman', 1, 10, 49);
  const wallKnight = addFighter(1, 'knight', 1, 21, 47.5);
  const wallKnightReserve = addFighter(1, 'knight', 1, 23, 50);
  const wallAngle = MAP.territories[0].facingDegrees * Math.PI / 180 - Math.acos(0.455);
  const wallBraceProbe = addFighter(1, 'knight', 4, wallAngleFootman.x + Math.sin(wallAngle) * 2.75, wallAngleFootman.z + Math.cos(wallAngle) * 2.75);
  wallBraceProbe.travel = 9;
  const chargeKnight = addFighter(0, 'knight', 2, 20, 62);
  const chargeArcher = addFighter(1, 'archer', 2, 10, 62);
  const lineChargeKnight = addFighter(0, 'knight', 7, 100, 88);
  const lineChargeTarget = addFighter(1, 'footman', 7, 100, 100);
  const lineArcher = addFighter(0, 'archer', 0, -10, 55);
  addFighter(0, 'archer', 0, -8, 60);
  const lineFootman = addFighter(1, 'footman', 0, -12, 55);
  const duelMusketeer = addFighter(0, 'musketeer', 3, 10, 40);
  const duelFootman = addFighter(0, 'footman', 4, 0, 38);
  const enemyMusketeer = addFighter(1, 'musketeer', 3, 0, 36);
  const knightMusketeer = addFighter(0, 'knight', 7, 10, 36);
  const attackKnight = addFighter(0, 'footman', 8, 24, 55);
  const auraProbeArcher = addFighter(0, 'archer', 8, 0, 46.35);
  const auraProbeFootman = addFighter(1, 'footman', 8, 0, 46.95);
  const wedgeReserveA = addFighter(0, 'archer', 5, 30, 80);
  addFighter(0, 'archer', 5, 34, 80);
  const isolatedArcher = addFighter(1, 'archer', 8, 52, 70);
  const isolatedKnightVsArcher = addFighter(0, 'knight', 4, 50, 70);
  const isolatedMusketeer = addFighter(1, 'musketeer', 8, 72, 70);
  const isolatedKnightVsMusketeer = addFighter(0, 'knight', 4, 70, 70);
  const isolatedKnight = addFighter(0, 'knight', 4, 92, 70);
  const isolatedMusketeerVsKnight = addFighter(1, 'musketeer', 8, 90, 70);
  const rallyRunner = addFighter(0, 'footman', 8, -10, 30);
  const retreatRunner = addFighter(1, 'footman', 8, 40, -20);
  const commandAuraArcher = addFighter(0, 'archer', 3, 0, 48.5);
  const commandAuraFootman = addFighter(1, 'footman', 3, 0, 50.5);
  world.regiments.find(regiment => regiment.team === 0 && regiment.index === 8)!.anchor = { x: 0, z: 40 };

  const gate = world.units.find(unit => unit.id === world.gates.find(value => value.site === 0)!.id)!;
  const garrisonArcher = addFighter(0, 'archer', 6, gate.x, gate.z);
  // Reach is measured to a building's edge, and the gate (2 -> 5 m) and Keep (4 -> 11 m) grew at metre scale (#86):
  // each offset from their centre grows by the radius it gained, so every unit keeps its original distance to the edge.
  const gateGrowth = world.balance.stats.gate.radius - 2, keepGrowth = world.balance.stats.base.radius - 4;
  const siegeGate = world.units.find(unit => unit.id === world.gates.find(value => value.site === 1)!.id)!;
  const siegeKeep = world.units.find(unit => unit.team === 1 && unit.kind === 'base')!;
  const garrisonMusketeer = addFighter(1, 'musketeer', 4, gate.x + 12 + gateGrowth, gate.z);
  const siegeGateArcher = addFighter(0, 'archer', 6, siegeGate.x + 0.44, siegeGate.z + 11.44 + gateGrowth);
  const siegeKeepMusketeer = addFighter(0, 'musketeer', 6, siegeKeep.x + 16.5 + keepGrowth, siegeKeep.z);
  world.regiments.find(regiment => regiment.team === 0 && regiment.index === 1)!.cohesion = 50;
  const hero0 = world.units.find(unit => unit.team === 0 && unit.kind === 'hero')!;
  const hero1 = world.units.find(unit => unit.team === 1 && unit.kind === 'hero')!;
  // The scenario times the heroes' walk from the merchant to the pocket they fight in. The merchant sits 2.5 times as
  // far from the arena centre at metre scale (#86), so the heroes start where it used to be (still inside the arena).
  for (const hero of [hero0, hero1]) {
    hero.x = MAP.merchant.x / 2.5; hero.z = MAP.merchant.z / 2.5; hero.goal = { x: hero.x, z: hero.z };
  }

  const actions: ScheduledAction[] = [];
  const add = (at: number, seat: number, action: GameAction) => actions.push({ at, seat, action });
  for (const seat of [0, 1]) {
  }
  add(0, 0, { type: 'regimentSetting', indices: [2], field: 'engagement', value: 'charge' });
  add(0, 0, { type: 'regimentSetting', indices: [7], field: 'engagement', value: 'charge' });
  add(0, 1, { type: 'regimentSetting', indices: [1], field: 'engagement', value: 'charge' });
  add(0, 1, { type: 'regimentSetting', indices: [4], field: 'engagement', value: 'charge' });
  add(0, 1, { type: 'regimentSetting', indices: [0], field: 'engagement', value: 'defensive' });
  add(0, 1, { type: 'regimentSetting', indices: [6], field: 'engagement', value: 'defensive' });
  add(0, 1, { type: 'regimentSetting', indices: [2], field: 'engagement', value: 'charge' });
  add(0, 0, { type: 'gate', site: 0, action: 'tower' });
  add(0, 0, { type: 'order', ids: [hero0.id], order: 'move', point: { x: 0, z: 30 } });
  add(0, 1, { type: 'order', ids: [hero1.id], order: 'move', point: { x: 2, z: 30 } });
  add(0, 1, { type: 'order', ids: [], regiments: [1], order: 'move', point: { x: 12.5, z: 45.8 } });
  add(0, 0, { type: 'order', ids: [chargeKnight.id], order: 'move', point: { x: 11.5, z: 62 } });
  add(0, 0, { type: 'order', ids: [knightMusketeer.id], order: 'move', point: { x: 1.5, z: 36 } });
  add(0, 0, { type: 'order', ids: [], regiments: [0], order: 'move', point: { x: -20, z: 55 } });
  add(0, 0, { type: 'order', ids: [attackKnight.id], order: 'move', point: { x: 18, z: 55 } });
  add(0, 0, { type: 'order', ids: [], regiments: [5], order: 'move', point: { x: 20, z: 80 } });
  add(20, 0, { type: 'order', ids: [isolatedKnightVsArcher.id], order: 'attack', point: { x: isolatedArcher.x, z: isolatedArcher.z }, target: isolatedArcher.id });
  add(20, 0, { type: 'order', ids: [isolatedKnightVsMusketeer.id], order: 'attack', point: { x: isolatedMusketeer.x, z: isolatedMusketeer.z }, target: isolatedMusketeer.id });
  add(20, 1, { type: 'order', ids: [isolatedMusketeerVsKnight.id], order: 'attack', point: { x: isolatedKnight.x, z: isolatedKnight.z }, target: isolatedKnight.id });

  add(20, 0, { type: 'support', support: 'siege' });
  add(20, 0, { type: 'ability', ability: 'rally' });
  add(20, 0, { type: 'ability', ability: 'warcry' });
  add(20, 0, { type: 'ability', ability: 'standfast' });
  add(20, 0, { type: 'ability', ability: 'wind' });
  add(20, 0, { type: 'order', ids: [hero0.id], order: 'hold' });
  add(18, 1, { type: 'order', ids: [hero1.id], order: 'attack', point: { x: hero0.x, z: hero0.z }, target: hero0.id });
  add(20, 0, { type: 'order', ids: [auraProbeArcher.id], order: 'attack', point: { x: auraProbeFootman.x, z: auraProbeFootman.z }, target: auraProbeFootman.id });
  add(20, 1, { type: 'order', ids: [auraProbeFootman.id], order: 'attack', point: { x: auraProbeArcher.x, z: auraProbeArcher.z }, target: auraProbeArcher.id });
  add(20, 0, { type: 'order', ids: [rallyRunner.id], order: 'move', point: { x: -30, z: 30 } });
  add(20, 0, { type: 'order', ids: [lineChargeKnight.id], order: 'attack', point: { x: lineChargeTarget.x, z: lineChargeTarget.z }, target: lineChargeTarget.id });
  add(20, 0, { type: 'order', ids: [commandAuraArcher.id], order: 'attack', point: { x: commandAuraFootman.x, z: commandAuraFootman.z }, target: commandAuraFootman.id });
  add(20, 1, { type: 'order', ids: [commandAuraFootman.id], order: 'attack', point: { x: commandAuraArcher.x, z: commandAuraArcher.z }, target: commandAuraArcher.id });
  add(40, 1, { type: 'order', ids: [retreatRunner.id], order: 'retreat' });
  add(21, 1, { type: 'equip', item: 'runicarmor' });
  add(23, 1, { type: 'equip', item: 'armor' });
  const duels: [number, number][] = [
    [attackKnight.id, wallKnight.id], [wallKnight.id, wallFootman.id], [wallBraceProbe.id, wallAngleFootman.id],
    [chargeKnight.id, chargeArcher.id], [chargeArcher.id, chargeKnight.id],
    [lineArcher.id, lineFootman.id], [lineFootman.id, lineArcher.id],
    [duelMusketeer.id, hero1.id], [enemyMusketeer.id, duelFootman.id], [duelFootman.id, enemyMusketeer.id],
    [knightMusketeer.id, enemyMusketeer.id],
    [siegeGateArcher.id, world.units.find(unit => unit.id === world.gates.find(value => value.site === 1)!.id)!.id],
    [siegeKeepMusketeer.id, world.units.find(unit => unit.team === 1 && unit.kind === 'base')!.id],
  ];
  // The reserve knight stays where the wall's march left it (a regiment closes ranks round whoever is left in it when its neighbour is detached, #132).
  add(20, 1, { type: 'order', ids: [wallKnightReserve.id], order: 'hold' });
  // The footman that duels the wall knight starts a second early: the knight marches away with its wall and, since #140, every soldier near it fights on its own, so the old timing left the footman a step short at 25 s.
  add(19, 0, { type: 'order', ids: [attackKnight.id], order: 'attack', point: { x: wallKnight.x, z: wallKnight.z }, target: wallKnight.id });
  for (const [attacker, target] of duels) {
    const unit = world.units.find(value => value.id === attacker)!;
    const victim = world.units.find(value => value.id === target)!;
    add(20, unit.team, { type: 'order', ids: [attacker], order: 'attack', point: { x: victim.x, z: victim.z }, target });
  }
  add(31, 0, { type: 'garrison', unit: garrisonArcher.id, site: 0 });
  add(33, 1, { type: 'order', ids: [garrisonMusketeer.id], order: 'attack', point: { x: garrisonArcher.x, z: garrisonArcher.z }, target: garrisonArcher.id });
  actions.sort((a, b) => a.at - b.at || a.seat - b.seat);

  const checkpoints: number[] = [];
  const combatSnapshot: { at: Record<string, number>; hp: Record<string, number> } = { at: {}, hp: {} };
  let movementSnapshot: Record<string, number> = {};
  let rallyMovementSnapshot: Record<string, number> = {};
  let retreatMovementSnapshot: Record<string, number> = {};
  const doctrineBoundarySnapshot = runDoctrineProbes();
  let sawWedgeCharge = false;
  let sawLineCharge = false;
  let sawAurasDuringCombat = false;
  const chargeSources = new Set<number | undefined>();
  let chargeEffectSnapshot: Record<string, number> = {};
  let projectileHeightSnapshot: Record<string, number> = {};
  const heroArmorSnapshot: { at: Record<string, number>; hp: Record<string, number> } = { at: {}, hp: {} };
  let abilitySnapshot: Record<string, number> = {};
  let auraRadiusSnapshot: Record<string, number> = {};
  let garrisonSnapshot: Record<string, number> = {};
  let currentArmor = crimson.equipment.armor;
  let previousHeroHp = hero1.hp;
  let next = 0;
  for (let tick = 0; tick < actionTime(60); tick++) {
    if (tick === actionTime(20)) {
      world.regiments.find(regiment => regiment.team === 0 && regiment.index === 1)!.cohesion = 50;
      // #150: at 20 its duels broke it (a Regiment at zero cohesion routs) and its knights ran from the fights this replay pins.
      world.regiments.find(regiment => regiment.team === 0 && regiment.index === 4)!.cohesion = 60;
      world.regiments.find(regiment => regiment.team === 0 && regiment.index === 8)!.cohesion = 20;
    }
    while (next < actions.length && actionTime(actions[next].at) === tick) {
      const scheduled = actions[next++];
      assert.equal(applyAction(world, scheduled.seat, scheduled.action), true,
        `combat replay action rejected at t=${scheduled.at}s, seat ${scheduled.seat}: ${JSON.stringify(scheduled.action)}; state=${JSON.stringify({ gate: scheduled.action.type === 'garrison' || scheduled.action.type === 'gate' ? world.gates.find(g => g.site === scheduled.action.site) : undefined, unit: scheduled.action.type === 'garrison' ? world.units.find(u => u.id === scheduled.action.unit) : undefined })}`);
    }
    if (tick === actionTime(20)) {
      const regiment = world.regiments.find(value => value.team === 0 && value.index === 8)!;
      abilitySnapshot = {
        mana: world.players[0].mana,
        rallyUntil: world.players[0].auraTimers.rally,
        rallyCooldown: world.players[0].cooldowns.rally,
        rallyCohesion: regiment.cohesion,
        warcryUntil: world.players[0].auraTimers.warcry,
        warcryCooldown: world.players[0].cooldowns.warcry,
        standfastUntil: world.players[0].auraTimers.standfast,
        standfastCooldown: world.players[0].cooldowns.standfast,
        windCooldown: world.players[0].cooldowns.wind,
      };
    }
    if (crimson.equipment.armor !== currentArmor) {
      currentArmor = crimson.equipment.armor;
      previousHeroHp = hero1.hp;
    }
    world.time = tick * STEP;
    step(world, STEP);
    if (hero1.hp < previousHeroHp && currentArmor && heroArmorSnapshot.hp[currentArmor] === undefined) {
      heroArmorSnapshot.at[currentArmor] = world.time;
      heroArmorSnapshot.hp[currentArmor] = hero1.hp;
    }
    previousHeroHp = hero1.hp;
    if (tick === actionTime(20)) auraRadiusSnapshot = {


      archerAttackTimer: auraProbeArcher.attackTimer,
      rallyAttackTimer: duelFootman.attackTimer,
      archerHp: auraProbeArcher.hp,
      footmanHp: auraProbeFootman.hp,
    };
    const observeFirstDamage = (name: string, unit: World['units'][number]) => {
      if (combatSnapshot.hp[name] === undefined && unit.hp < unit.maxHp) {
        combatSnapshot.at[name] = world.time;
        combatSnapshot.hp[name] = unit.hp;
      }
    };
    observeFirstDamage('footmanVsKnight', wallKnight);
    // #227: the footman's named knight is just out of reach, so it strikes the second knight, which is in reach.
    observeFirstDamage('footmanVsKnight', wallKnightReserve);
    // Without its wall (ADR 0015) the third knight stands in reach on the footman's way.
    observeFirstDamage('footmanVsKnight', wallBraceProbe);
    observeFirstDamage('wallFrontalDamage', wallFootman);
    observeFirstDamage('wallAngleDamage', wallAngleFootman);
    observeFirstDamage('knightChargeVsArcher', chargeArcher);
    observeFirstDamage('lineChargeDamage', lineChargeTarget);
    observeFirstDamage('musketeerVsHero', hero1);
    observeFirstDamage('musketeerVsFootman', duelFootman);
    observeFirstDamage('archerVsFootman', lineFootman);
    observeFirstDamage('knightVsArcher', isolatedArcher);
    observeFirstDamage('knightVsMusketeer', isolatedMusketeer);
    observeFirstDamage('musketeerVsKnight', isolatedKnight);
    observeFirstDamage('commandAura', commandAuraFootman);
    sawAurasDuringCombat ||= world.players[0].auraTimers.rally > world.time && world.players[0].auraTimers.warcry > world.time && world.players[0].auraTimers.standfast > world.time;
    for (const effect of world.effects.filter(effect => effect.kind === 'charge')) {
      chargeSources.add(effect.source);
      if (chargeEffectSnapshot.radius === undefined) chargeEffectSnapshot = { radius: effect.radius, life: effect.life, duration: effect.duration };
    }
    const garrisonProjectile = world.effects.find(effect => (effect.toHeight ?? 0) > 0);
    if (garrisonProjectile && projectileHeightSnapshot.toHeight === undefined) {
      projectileHeightSnapshot = { height: garrisonProjectile.height ?? 0, toHeight: garrisonProjectile.toHeight ?? 0 };
    }
    sawWedgeCharge ||= chargeSources.has(chargeKnight.id);
    sawLineCharge ||= chargeSources.has(knightMusketeer.id) || chargeSources.has(lineChargeKnight.id);
    if (tick + 1 === actionTime(1)) movementSnapshot = { lineX: lineArcher.x, wallX: wallKnight.x, wedgeX: wedgeReserveA.x };
    if (tick + 1 === actionTime(21)) rallyMovementSnapshot = { runnerX: rallyRunner.x };
    if (tick + 1 === actionTime(41)) retreatMovementSnapshot = { runnerX: retreatRunner.x };
    const at = tick + 1;
    if ([25, 30, 40, 60].some(second => actionTime(second) === at)) {
      const second = [25, 30, 40, 60].find(value => actionTime(value) === at)!;
      checkpoints.push(second);
      if (second === 25) {
        assert.ok(sawAurasDuringCombat, 'Rally, War Cry and Stand Fast were active during the troop engagement');
        assert.ok(sawWedgeCharge, 'a charging knight struck an archer with the charge');
        assert.ok(sawLineCharge, 'a charging knight struck a musketeer or a footman with the charge');
        assert.deepEqual(Object.keys(combatSnapshot.hp).sort(), [
          'archerVsFootman', 'commandAura', 'footmanVsKnight', 'knightChargeVsArcher', 'knightVsArcher',
          'knightVsMusketeer', 'lineChargeDamage', 'musketeerVsFootman', 'musketeerVsHero', 'musketeerVsKnight', 'wallAngleDamage', 'wallFrontalDamage',
        ], 'each required troop matchup registered combat damage');
      }
      if (second === 30) {
        assert.ok(!world.units.some(unit => unit.id === hero0.id), 'opposing heroes fought to a hero death');
        // Since #181 the hero's death shakes only Regiments within `cohesion.heroDeathRadius` of where it fell: regiment 6 stands at its base, far from the arena, and keeps its cohesion.
        assert.equal(world.regiments.find(regiment => regiment.team === 0 && regiment.index === 6)!.cohesion, 100, 'a hero death far away left the regiment alone');
        assert.ok(wallFootman.hp < wallFootman.maxHp, 'a frontal attacker engaged the footman');
      }
      if (second === 60) assert.ok(world.regiments.find(regiment => regiment.team === 0 && regiment.index === 1)!.cohesion < 100,
        'a troop casualty reduced its regiment cohesion');
      if (second === 40) {
        assert.ok(world.units.some(unit => unit.id === garrisonArcher.id && unit.garrison !== undefined && unit.hp < unit.maxHp), 'a garrisoned archer took mitigated attack damage');
        assert.ok(world.gates.find(value => value.site === 0)!.tower, 'the gate tower was completed before garrisoning');
        assert.ok(world.units.find(unit => unit.kind === 'base' && unit.team === 1)!.hp < world.units.find(unit => unit.kind === 'base' && unit.team === 1)!.maxHp, 'siege ammunition damaged the Keep');
        const enemyGate = world.units.find(unit => unit.id === world.gates.find(value => value.site === 1)!.id)!;
        assert.ok(enemyGate.hp < enemyGate.maxHp, 'siege ammunition damaged a gate');
        assert.ok(projectileHeightSnapshot.toHeight > 0, 'a tower projectile recorded its elevated target height');
        garrisonSnapshot = { at: second, hp: garrisonArcher.hp };
      }
    }
  }
  assert.ok(!world.units.some(unit => unit.id === wallFootman.id), 'footmen and knights fought through a troop death');
  assert.ok(!world.units.some(unit => unit.id === chargeArcher.id), 'archers fought to a troop death');
  assert.ok(!world.units.some(unit => unit.id === isolatedMusketeer.id), 'musketeers fought to a troop death');
  assert.ok(!world.units.some(unit => unit.id === isolatedKnight.id), 'knights fought to a troop death');
  assert.deepEqual(checkpoints, [25, 30, 40, 60]);
  assert.deepEqual(Object.keys(heroArmorSnapshot.hp).sort(), ['armor', 'bulwark', 'runicarmor'], 'each armor tier reduced hero damage in combat');
  assert.ok(garrisonSnapshot.hp < garrisonArcher.maxHp, 'garrison mitigation has a recorded combat result');
  return { abilitySnapshot, auraRadiusSnapshot, combatSnapshot, movementSnapshot, rallyMovementSnapshot, retreatMovementSnapshot, doctrineBoundarySnapshot, chargeEffectSnapshot, projectileHeightSnapshot, garrisonSnapshot, heroArmorSnapshot, final: replaySnapshot(world) };
}


