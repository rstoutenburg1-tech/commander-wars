import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, spawn, applyAction, groupDestinations, orderGroups, planOrderRequest, unitsInRect, cardKind, commandCard, GRID_KEYS, nextEngagement, nextPriority } from '../src/game/core';
import { selectedStructure, captureTerritory, type StructureId } from '../src/game/structures';
import { grantLevelPoints, trainSkill } from '../src/game/abilities';
import { structureHudState, structureSelectionHudState, territoryHudState } from '../src/ui/structure-display';
import { territoryPanel } from '../src/ui/territory-panels';

const footmen = (w: ReturnType<typeof createWorld>) => w.units.filter(u => u.team === 0 && u.kind === 'footman');

test('a selection splits into whole regiments and loose individuals', () => {
  const w = createWorld(), troops = footmen(w), hero = w.units.find(u => u.team === 0 && u.kind === 'hero')!;
  const whole = orderGroups(w, 0, new Set(troops.map(u => u.id)));
  assert.deepEqual(whole.map(g => g.regiment), [0]);
  const partial = orderGroups(w, 0, new Set([troops[0].id, troops[1].id, hero.id]));
  assert.equal(partial.length, 1); assert.equal(partial[0].regiment, undefined);
  assert.deepEqual(new Set(partial[0].ids), new Set([troops[0].id, troops[1].id, hero.id]));
  // An empty regiment chosen by number still receives the order.
  const empty = orderGroups(w, 0, new Set(), [4]);
  assert.deepEqual(empty.map(g => [g.regiment, g.ids.length]), [[4, 0]]);
});

test('group destinations keep relative spacing, capped for distant groups', () => {
  const a = { ids: [1], center: { x: -5, z: 0 } }, b = { ids: [2], center: { x: 5, z: 0 } };
  assert.deepEqual(groupDestinations([a], { x: 30, z: 30 }), [{ x: 30, z: 30 }]);
  assert.deepEqual(groupDestinations([a, b], { x: 30, z: 30 }), [{ x: 25, z: 30 }, { x: 35, z: 30 }]);
  const far = groupDestinations([{ ids: [1], center: { x: -100, z: 0 } }, { ids: [2], center: { x: 100, z: 0 } }], { x: 0, z: 0 }, 20);
  assert.deepEqual(far, [{ x: -20, z: 0 }, { x: 20, z: 0 }]);
});

test('ten consecutive group move plans keep their markers at the click points', () => {
  const w = createWorld(), troops = footmen(w);
  const firstInSecond = spawn(w, 0, 'archer', { x: -45, z: 75 }, 1);
  const secondInSecond = spawn(w, 0, 'archer', { x: -43, z: 75 }, 1);
  const loose = spawn(w, 0, 'archer', { x: -35, z: 70 }, 2);
  spawn(w, 0, 'archer', { x: -33, z: 70 }, 2);
  const ids = new Set([...troops.map(u => u.id), firstInSecond.id, secondInSecond.id, loose.id]);
  const groups = orderGroups(w, 0, ids);
  assert.deepEqual(groups.map(group => group.regiment), [0, 1, undefined]);

  for (let command = 0; command < 10; command++) {
    const clickPoint = { x: 24 + command * 3, z: -18 - command * 2 };
    const plan = planOrderRequest({ order: 'move', clickPoint, groups, ids: [...ids], regiments: [] });
    assert.deepEqual(plan.marker, { order: 'move', point: clickPoint });
    assert.equal(plan.actions.length, 3);
    assert.equal(new Set(plan.actions.map(action => `${action.point!.x},${action.point!.z}`)).size, 3, 'group destinations should remain spread');
    assert.notDeepEqual(plan.marker.point, plan.actions.at(-1)!.point, 'the marker must not take the last group destination');
  }

  const oneRegiment = orderGroups(w, 0, new Set(troops.map(u => u.id)));
  const clickPoint = { x: 24, z: -18 };
  const singlePlan = planOrderRequest({ order: 'move', clickPoint, groups: oneRegiment, ids: troops.map(u => u.id), regiments: [] });
  assert.equal(singlePlan.actions.length, 1);
  assert.deepEqual(singlePlan.actions[0].point, clickPoint);
  assert.deepEqual(singlePlan.marker, { order: 'move', point: clickPoint });

  const actionPoint = { x: -96, z: 96 };
  const targeted = planOrderRequest({ order: 'attack', clickPoint, actionPoint, target: 91, groups, ids: [...ids], regiments: [] });
  assert.equal(targeted.actions.length, 1);
  assert.deepEqual(targeted.actions[0].point, actionPoint);
  assert.deepEqual(targeted.actions[0].target, 91);
  assert.deepEqual(targeted.marker, { order: 'attack', point: clickPoint });
});

test('ordered individuals detach and rejoin by command or a whole-regiment order', () => {
  const w = createWorld(), troops = footmen(w), r = w.regiments.find(r => r.team === 0 && r.index === 0)!;
  assert.ok(applyAction(w, 0, { type: 'order', ids: [troops[0].id], order: 'move', point: { x: -60, z: 60 } }));
  assert.equal(troops[0].tactical, true); assert.equal(troops[1].tactical, false);
  assert.ok(applyAction(w, 0, { type: 'rejoin', ids: [troops[0].id] }));
  assert.equal(troops[0].tactical, false); assert.equal(troops[0].order, r.movement);
  assert.equal(applyAction(w, 0, { type: 'rejoin', ids: [troops[0].id] }), false, 'nothing left to rejoin');
  applyAction(w, 0, { type: 'order', ids: [troops[0].id], order: 'move', point: { x: -60, z: 60 } });
  applyAction(w, 0, { type: 'order', ids: [], regiments: [0], order: 'hold' });
  assert.ok(troops.every(u => !u.tactical && u.order === 'hold'));
});

test('rejoin cannot touch another player\'s soldiers', () => {
  const w = createWorld(), enemy = w.units.find(u => u.team === 1 && u.kind === 'footman')!;
  enemy.tactical = true;
  assert.equal(applyAction(w, 0, { type: 'rejoin', ids: [enemy.id] }), false);
  assert.equal(enemy.tactical, true);
});

test('troop command card uses the fixed QWER / ASDF / ZXCV layout', () => {
  const w = createWorld(), troops = footmen(w), ids = new Set(troops.map(u => u.id));
  assert.equal(cardKind(w, 0, { ids }), 'troops');
  const card = commandCard(w, 0, { ids });
  assert.deepEqual(card.map(s => s.key), [...GRID_KEYS]);
  assert.deepEqual(card.map(s => s.command.type), ['move', 'stop', 'hold', 'attackMove', 'formation', 'formation', 'formation', 'formation', 'escort', 'engagement', 'priority', 'retreat']);
  assert.deepEqual(card.filter(s => s.command.type === 'formation').map(s => s.command.type === 'formation' && s.command.formation), ['line', 'wall', 'wedge', 'column']);
  assert.equal(card.find(s => s.key === 'a')!.active, true, 'regiments start in line');
  // The twelve-key grid has one slot for both: Rejoin takes over from Retreat while detached troops are selected.
  assert.equal(card.find(s => s.key === 'v')!.command.type, 'retreat');
  troops[0].tactical = true;
  assert.equal(commandCard(w, 0, { ids }).find(s => s.key === 'v')!.command.type, 'rejoin');
  assert.equal(commandCard(w, 0, { ids }).find(s => s.key === 'v')!.reason, undefined);
  const engagement = card.find(s => s.key === 'x')!.command;
  assert.deepEqual(engagement, { type: 'engagement', value: nextEngagement('aggressive') });
  assert.equal(nextEngagement('charge'), 'aggressive'); assert.equal(nextPriority('base'), 'closest');
  // An empty regiment selected by number still shows troop commands.
  assert.equal(cardKind(w, 0, { ids: new Set(), regiments: [5] }), 'troops');
});

test('hero card fills ability slots in learned order with the ultimate on C', () => {
  const w = createWorld(), p = w.players[0], hero = w.units.find(u => u.team === 0 && u.kind === 'hero')!;
  const ids = new Set([hero.id]);
  assert.equal(cardKind(w, 0, { ids }), 'hero');
  assert.deepEqual(commandCard(w, 0, { ids }).map(s => s.key), ['q', 'w', 'e', 'r', 'v']);
  p.level = 20; p.tier = 2; grantLevelPoints(p);
  trainSkill(w, 0, 'cleave'); trainSkill(w, 0, 'rally'); trainSkill(w, 0, 'ultimate');
  const card = commandCard(w, 0, { ids });
  const abilities = card.filter(s => s.command.type === 'ability').map(s => [s.key, (s.command as { ability: string }).ability]);
  assert.deepEqual(abilities, [['a', 'cleave'], ['s', 'rally'], ['c', 'ultimate']]);
  p.mana = 0;
  assert.match(commandCard(w, 0, { ids }).find(s => s.key === 'a')!.reason!, /mana/);
  // Hero plus troops shows the troop card; hero abilities need the hero alone.
  assert.equal(cardKind(w, 0, { ids: new Set([hero.id, footmen(w)[0].id]) }), 'troops');
});

test('home Structures, captured Territories and gates expose their actions', () => {
  const w = createWorld(), p = w.players[0];
  const barracks = w.structures.find(s => s.team === 0 && s.structure === 'barracks')!;
  const card = commandCard(w, 0, { ids: new Set([barracks.id]) });
  assert.equal(card[0].command.type, 'upgradeStructure');
  assert.equal(card[0].label, 'Upgrade Barracks');
  assert.equal(card[0].detail, '180g / 40w / 30o · 15s');
  const homeMine = w.structures.find(s => s.site === 0 && s.structure === 'goldmine')!;
  assert.deepEqual(structureHudState(w, homeMine), {
    title: 'Gold Mine · Level 1', stats: '4 gold per second',
    extra: 'Upgrades keep producing at the old rate until complete.', progress: '',
  });
  assert.equal(commandCard(w, 0, { ids: new Set([homeMine.id]) })[0].detail, '250g / 40w / 30o · 15s');
  const knight = card.find(s => s.command.type === 'troop' && s.command.kind === 'knight')!;
  assert.equal(knight.key, 'f'); assert.match(knight.reason!, /Barracks 3/);
  assert.equal(card.find(s => s.key === 'a')!.reason, undefined, 'footmen are always available');
  const keep = w.units.find(u => u.team === 0 && u.kind === 'base')!;
  assert.equal(cardKind(w, 0, { ids: new Set([keep.id]) }), 'keep');
  assert.equal(commandCard(w, 0, { ids: new Set([keep.id]) })[0].label, 'Upgrade Keep');
  const gate = commandCard(w, 0, { ids: new Set(), gateSite: 0 });
  assert.deepEqual(gate.map(s => s.key), ['q', 'w', 'e', 'a', 's', 'v']);
  assert.deepEqual(gate[5].command, { type: 'panel', panel: 'gate' });
  assert.equal(gate[3].reason, 'Gate is standing');
  assert.equal(gate[0].reason, undefined); assert.equal(gate[2].reason, 'Already on auto');
  p.gold = 0; assert.equal(commandCard(w, 0, { ids: new Set(), gateSite: 0 })[0].reason, undefined, 'gate modes cost nothing');
  // Enemy structures never produce a card.
  const enemyKeep = w.units.find(u => u.team === 1 && u.kind === 'base')!;
  assert.equal(cardKind(w, 0, { ids: new Set([enemyKeep.id]) }), 'none');
  captureTerritory(w, 1, 0);
  assert.deepEqual(territoryHudState(w, 1), { stats: 'Buildings: none yet', extra: 'Use the command card to build here.' });
  assert.ok(territoryPanel(w, 1).includes('<p>Gold mine: +4 gold/s · Forest: +1.2 wood/s · Quarry: +0.9 ore/s. Barracks raises additional paid waves using the home barracks roster, interval, unlocks, reserve and shared 40-troop cap.</p>'));
  const capturedBarracks = w.structures.find(s => s.site === 1 && s.structure === 'barracks')!;
  assert.deepEqual(
    (({ title, stats, extra, portraitClass }: ReturnType<typeof structureSelectionHudState>) => ({ title, stats, extra, portraitClass }))(structureSelectionHudState(w, capturedBarracks)),
    { title: `${w.players[1].name} territory · captured`, stats: 'Buildings: none yet', extra: 'Use the command card to build here.', portraitClass: 'kind-outpost' },
  );
  const capturedCard = commandCard(w, 0, { ids: new Set([capturedBarracks.id]) });
  assert.equal(cardKind(w, 0, { ids: new Set([capturedBarracks.id]) }), 'structure');
  assert.deepEqual(capturedCard.map(slot => slot.label), ['Build Barracks', 'Build Gold Mine', 'Build Forest', 'Build Quarry', 'Territory']);
  assert.equal(capturedCard[0].detail, '350g / 80w / 60o');
  assert.deepEqual(capturedCard.at(-1)!.command, { type: 'panel', panel: 'territory' });
  assert.equal(selectedStructure(w, new Set(), 1)?.site, 1);
  assert.deepEqual(commandCard(w, 0, { ids: new Set(), territorySite: 1 }).map(slot => slot.label), ['Build Barracks', 'Build Gold Mine', 'Build Forest', 'Build Quarry', 'Territory']);
});

test('screen-rectangle selection picks own soldiers and filters by type', () => {
  const w = createWorld();
  spawn(w, 0, 'archer', { x: 1, z: 1 });
  const screen = (u: { x: number; z: number }) => ({ x: u.x, y: u.z });
  const everywhere = { left: -1e3, top: -1e3, right: 1e3, bottom: 1e3 };
  const all = unitsInRect(w.units, 0, everywhere, screen);
  assert.ok(all.every(u => u.team === 0 && u.kind !== 'base' && u.kind !== 'gate'));
  assert.ok(all.some(u => u.kind === 'hero'));
  assert.deepEqual(unitsInRect(w.units, 0, everywhere, screen, 'archer').map(u => u.kind), ['archer']);
  assert.deepEqual(unitsInRect(w.units, 0, { left: 0, top: 0, right: 2, bottom: 2 }, screen).map(u => u.kind), ['archer']);
});

test('Ctrl-click kind selection excludes dead, enemy, other-kind and off-screen units', () => {
  const w = createWorld(), own = footmen(w);
  const visible = [own[0], own[1]];
  const dead = own[2]; dead.hp = 0;
  const enemy = w.units.find(u => u.team === 1 && u.kind === 'footman')!;
  const archer = spawn(w, 0, 'archer', { x: 4, z: 4 });
  const offscreen = spawn(w, 0, 'footman', { x: 40, z: 40 });
  const screen = (u: { id: number }) => {
    if (u.id === visible[0].id) return { x: 20, y: 20 };
    if (u.id === visible[1].id) return { x: 80, y: 80 };
    if (u.id === enemy.id || u.id === archer.id) return { x: 40, y: 40 };
    if (u.id === offscreen.id) return { x: 140, y: 140 };
    return { x: 200, y: 200 };
  };

  assert.deepEqual(unitsInRect(w.units, 0, { left: 0, top: 0, right: 100, bottom: 100 }, screen, 'footman').map(u => u.id), visible.map(u => u.id));
});

test('every command card button has a tooltip description', () => {
  const w = createWorld(), hero = w.units.find(u => u.team === 0 && u.kind === 'hero')!;
  const ids = (kind: StructureId) => new Set([w.structures.find(s => s.team === 0 && s.structure === kind)!.id]);
  const cards = [
    commandCard(w, 0, { ids: new Set(footmen(w).map(u => u.id)) }),
    commandCard(w, 0, { ids: new Set([hero.id]) }),
    commandCard(w, 0, { ids: new Set([w.units.find(u => u.team === 0 && u.kind === 'base')!.id]) }), commandCard(w, 0, { ids: ids('barracks') }),
    commandCard(w, 0, { ids: ids('crafting') }), commandCard(w, 0, { ids: ids('goldmine') }),
    commandCard(w, 0, { ids: new Set(), gateSite: 0 }),
  ];
  for (const slot of cards.flat()) assert.ok(slot.description && slot.description.length > 10, `${slot.label} needs a description`);
  assert.deepEqual(commandCard(w, 0, { ids: ids('barracks') }).find(s => s.key === 'v')!.command, { type: 'panel', panel: 'production' });
  assert.deepEqual(commandCard(w, 0, { ids: ids('crafting') }).find(s => s.key === 'v')!.command, { type: 'panel', panel: 'workshop' });
});
