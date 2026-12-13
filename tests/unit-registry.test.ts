import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BALANCES, registerBalance } from '../src/game/balance';
import { commandCard, createWorld, spawn, defaultSettings, command, applyAction } from '../src/game/core';
import { stepCombat } from '../src/game/combat';
import { isRangedTroopDefinition, isTroopDefinition, trainableTroopKinds, troopKinds, type TroopKind, registerUnitDefinition, unitDefinition, unitHudInfo } from '../src/game/units';
import { stepEconomy } from '../src/game/economy';
import { createAssetTroop } from '../src/view/cartoon-models';
import { assetForKind } from '../src/view/graphics';
import { Battlefield } from '../src/view/cartoon-battlefield';
import { ProxyInstancer } from '../src/view/proxy-instancer';
import { HUD } from '../src/ui/bottom-hud';

function renderProductionPanel(world: ReturnType<typeof createWorld>) {
  const title = { textContent: '' }, body = { innerHTML: '', scrollTop: 0 };
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { querySelector: (selector: string) => selector === '#panel-title' ? title : selector === '#panel-body' ? body : null } });
  try {
    const hud = Object.create(HUD.prototype) as HUD;
    Object.assign(hud, { w: world, input: { activeGateSite: 0 }, territorySite: null });
    (hud as unknown as { renderPanel(panel: string): void }).renderPanel('production');
    return body.innerHTML;
  } finally {
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else delete (globalThis as { document?: Document }).document;
  }
}

test('a registered troop can be trained, ordered, fight, render, and appear in unit HUD and command card', () => {
  const kind = 'squire';
  const originalKinds = troopKinds();
  assert.equal(Object.isFrozen(originalKinds), true);
  const unregisterUnit = registerUnitDefinition({
    id: kind,
    category: 'troop',
    statsKey: 'squire_stats',
    trainable: true,
    attack: { style: 'melee' },
    model: { type: 'character', asset: 'character_squire', scale: 1, props: [] },
    hud: { name: 'Squire', noun: 'squire', plural: 'squires', portrait: '♙', role: 'A reliable new recruit.' },
    flags: { rangedTroop: false, canGarrison: false, mounted: false, frontline: true },
  });
  const nonTrainable = registerUnitDefinition({
    id: 'watchman', category: 'troop', statsKey: 'watchman_stats', trainable: false,
    attack: { style: 'melee' }, model: { type: 'character', asset: 'character_watchman', props: [] },
    hud: { name: 'Watchman', noun: 'watchman', portrait: 'W', role: 'A non-trainable guard.' },
    flags: { rangedTroop: false, canGarrison: false },
  });
  const registeredKinds = troopKinds();
  assert.equal(Object.isFrozen(registeredKinds), true);
  assert.equal(originalKinds.includes(kind as TroopKind), false, 'existing snapshots are stable');
  assert.equal(registeredKinds.includes(kind as TroopKind), true);
  assert.equal(trainableTroopKinds().includes(kind as TroopKind), true);
  assert.equal(trainableTroopKinds().includes('watchman' as TroopKind), false);
  assert.throws(() => (registeredKinds as TroopKind[]).push('hacker' as TroopKind), TypeError);
  const fixture = structuredClone(BALANCES.default);
  Object.assign(fixture.stats, { squire_stats: { hp: 250, damage: 20, range: 2, speed: 2, cooldown: 1, cost: 12, xp: 12, radius: 0.6 } });
  Object.assign(fixture.troopCosts, { [kind]: { gold: 12, wood: 0, ore: 0 } });
  const unregisterBalance = registerBalance('unit-registry-fixture', fixture);
  try {
    const world = createWorld({ ...defaultSettings(), balance: 'unit-registry-fixture' });
    const player = world.players[0];
    assert.equal(applyAction(world, 0, { type: 'roster', kind, delta: 1 }), true);
    assert.equal(player.production.counts[kind as TroopKind], 1);
    player.production.timer = 0;
    const before = world.units.filter(unit => unit.team === 0 && unit.kind === kind).length;
    stepEconomy(world, 0.05);
    const trained = world.units.find(unit => unit.team === 0 && unit.kind === kind);
    assert.equal(world.units.filter(unit => unit.team === 0 && unit.kind === kind).length, before + 1);
    assert.ok(trained);
    assert.equal(isTroopDefinition(kind), true);
    assert.equal(isRangedTroopDefinition(kind), false);

    const enemy = spawn(world, 1, 'footman', { x: trained.x, z: trained.z + 1 });
    command(world, new Set([trained.id]), 'attack', undefined, enemy.id, [], 0);
    assert.equal(trained.order, 'attack');
    for (let i = 0; i < 80; i++) stepCombat(world, 0.05);
    assert.ok(enemy.hp < enemy.maxHp, 'the registered troop should damage its target');

    assert.deepEqual(troopKinds().includes(kind as TroopKind), true);
    assert.equal(unitDefinition(kind).statsKey, 'squire_stats');
    assert.deepEqual(unitHudInfo(kind), { name: 'Squire', portrait: '♙', role: 'A reliable new recruit.' });
    assert.equal(assetForKind(kind as never).asset, 'character_squire');
    const source = new THREE.Group();
    const runtimeAssets = { characters: { character_squire: source }, characterTeamMeshes: {}, animations: [] } as never;
    const rig = createAssetTroop(runtimeAssets, trained);
    assert.ok(rig.root instanceof THREE.Group);
    const scene = new THREE.Scene();
    const battlefield = Object.create(Battlefield.prototype) as unknown as {
      createUnit(unit: typeof trained, world: typeof world): { root: THREE.Group };
    };
    Object.assign(battlefield, {
      assets: runtimeAssets, quality: 'medium', scene,
      proxies: new ProxyInstancer(scene),
      healthBarFillMaterial: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
      teamDiscGeometry: new THREE.CircleGeometry(1, 16), teamDiscMaterials: [new THREE.MeshBasicMaterial()],
      ringGeometry: new THREE.RingGeometry(0.85, 1, 32),
      art: { box: new THREE.BoxGeometry(1, 1, 1), basic: () => new THREE.MeshBasicMaterial() },
    });
    assert.ok(battlefield.createUnit(trained, world).root instanceof THREE.Group, 'battlefield dispatch accepts the added definition');

    const barracks = world.structures.find(structure => structure.structure === 'barracks' && structure.team === 0)!;
    const slots = commandCard(world, 0, { ids: new Set([barracks.id]) });
    const troopSlot = slots.find(slot => slot.command.type === 'troop' && slot.command.kind === kind);
    assert.ok(troopSlot, 'the barracks card should offer the registered troop');
    assert.equal(troopSlot.label, 'Squire');
    assert.match(troopSlot.description!, /A reliable new recruit/);
    assert.equal(slots.some(slot => slot.command.type === 'troop' && slot.command.kind === 'watchman'), false);
    const production = renderProductionPanel(world);
    assert.match(production, /<button data-troop="squire"/);
    assert.match(production, /<strong>squire<\/strong>/);
    assert.match(production, /aria-label="Add squire to wave"/);
    assert.doesNotMatch(production, /watchman/);
  } finally {
    unregisterBalance();
    nonTrainable();
    unregisterUnit();
  }
  assert.equal(BALANCES['unit-registry-fixture'], undefined, 'unregistering should remove the fixture Balance');
  assert.equal(troopKinds().includes(kind as TroopKind), false, 'unregistering should remove the added troop from runtime lists');
  assert.equal(troopKinds().includes('watchman' as TroopKind), false);
  assert.throws(() => unitDefinition(kind), /Unknown unit definition/);
});
