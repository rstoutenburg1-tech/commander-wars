import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorld } from '../src/game/world';
import { BALANCES } from '../src/game/balance';
import { kill } from '../src/game/combat';
import { captureTerritory } from '../src/game/territories';
import { Input } from '../src/view/input';
import type { PickTarget } from '../src/view/cartoon-battlefield';
import { claimedKeepOwners } from '../src/view/cartoon-battlefield';

function inputFor(w: ReturnType<typeof createWorld>, team: number, target: PickTarget | (() => PickTarget), camera?: { zoom: number; center: { x: number; z: number } }): Input {
  w.localPlayer = team;
  const input = Object.create(Input.prototype) as Input;
  Object.assign(input, {
    w, selected: new Set<number>(), regiments: new Set<number>(), activeRegiment: null,
    selectionView: 'selection', selectedTerritorySite: null, targeting: null,
    view: {
      pickTarget: () => typeof target === 'function' ? target() : target,
      screen: (unit: { x: number; z: number }) => ({ x: unit.x, y: unit.z }),
      setZoom(zoom: number) { if (camera) camera.zoom = zoom; },
      center(point: { x: number; z: number }) { if (camera) camera.center = { ...point }; },
      canvas: { parentElement: { classList: { toggle() {} } } },
    },
    onChange() {},
  });
  return input;
}

const clickSelect = (input: Input, shift = false) =>
  (input as unknown as { clickSelect(x: number, y: number, shift: boolean, ctrl: boolean): void }).clickSelect(0, 0, shift, false);

test('clicking the Keep selects the same Unit and Keep card as the Keep quick-select', () => {
  const w = createWorld(), keep = w.units.find(unit => unit.team === 0 && unit.kind === 'base')!;
  const clicked = inputFor(w, 0, { id: keep.id }), quickSelect = inputFor(w, 0, {});
  clickSelect(clicked);
  quickSelect.selectKeep();
  assert.deepEqual(clicked.selected, quickSelect.selected);
  assert.deepEqual(clicked.card().map(({ key, label, command }) => ({ key, label, command })),
    quickSelect.card().map(({ key, label, command }) => ({ key, label, command })));
});

test('clicking an enemy-owned claimed Keep clears the current selection', () => {
  const w = createWorld(), enemyHero = w.units.find(unit => unit.team === 0 && unit.kind === 'hero')!;
  kill(w, w.units.find(unit => unit.team === 1 && unit.kind === 'base')!, enemyHero);
  const friendlyHero = w.units.find(unit => unit.team === 1 && unit.kind === 'hero')!;
  const input = inputFor(w, 1, { territorySite: 1 }); input.selected.add(friendlyHero.id);
  clickSelect(input);
  assert.equal(input.selected.size, 0);
  assert.equal(input.selectedTerritorySite, null);
});

test('clicking your claimed Keep does not move or zoom the camera', () => {
  const w = createWorld(); captureTerritory(w, 1, 0);
  const camera = { zoom: 42, center: { x: 12, z: -8 } }, input = inputFor(w, 0, { territorySite: 1 }, camera);
  clickSelect(input);
  assert.deepEqual(camera, { zoom: 42, center: { x: 12, z: -8 } });
  assert.equal(input.selectedTerritorySite, 1);
});

test('clicking your claimed Keep clears the pending soldier double-click', () => {
  const w = createWorld(); captureTerritory(w, 1, 0);
  const footman = w.units.find(unit => unit.team === 0 && unit.kind === 'footman')!;
  let target: PickTarget = { id: footman.id };
  const input = inputFor(w, 0, () => target);
  clickSelect(input);
  target = { territorySite: 1 }; clickSelect(input);
  target = { id: footman.id }; clickSelect(input);
  assert.equal(input.activeRegiment, null);
  assert.equal(input.selected.has(footman.id), true);
});

test('shift-clicking and shift-boxing troops drop the selected Keep', () => {
  const w = createWorld(), keep = w.units.find(unit => unit.team === 0 && unit.kind === 'base')!;
  const footman = w.units.find(unit => unit.team === 0 && unit.kind === 'footman')!;
  const clicked = inputFor(w, 0, { id: footman.id }); clicked.selected.add(keep.id);
  clickSelect(clicked, true);
  assert.equal(clicked.selected.has(keep.id), false);
  assert.equal(clicked.selected.has(footman.id), true);

  const boxed = inputFor(w, 0, {}); w.units = [keep, footman]; boxed.selected.add(keep.id);
  (boxed as unknown as { boxSelect(a: { x: number; y: number }, b: { x: number; y: number }, shift: boolean): void })
    .boxSelect({ x: footman.x - 1, y: footman.z - 1 }, { x: footman.x + 1, y: footman.z + 1 }, true);
  assert.equal(boxed.selected.has(keep.id), false);
  assert.equal(boxed.selected.has(footman.id), true);

  captureTerritory(w, 1, 0);
  const captured = inputFor(w, 0, {}); captured.selectTerritory(1);
  (captured as unknown as { boxSelect(a: { x: number; y: number }, b: { x: number; y: number }, shift: boolean): void })
    .boxSelect({ x: footman.x - 1, y: footman.z - 1 }, { x: footman.x + 1, y: footman.z + 1 }, true);
  assert.equal(captured.selectedTerritorySite, null);
});

test('claimed Keep visuals are removed when their capturer is eliminated', () => {
  const w = createWorld(); captureTerritory(w, 1, 0);
  assert.deepEqual([...claimedKeepOwners(w)], [[1, 0]]);
  w.players[0].eliminated = true;
  assert.deepEqual([...claimedKeepOwners(w)], []);
});

test('Territory profiles encode construction and production differences as values', () => {
  const { home, captured } = BALANCES.default.territoryRules;
  assert.deepEqual(home.structureCommands, ['production', 'support', 'workshop']);
  assert.deepEqual(captured.structureCommands, []);
  assert.deepEqual(home.playerAggregates, ['structureLevels', 'structureIncome']);
  assert.deepEqual(captured.playerAggregates, []);
  assert.deepEqual(home.constructionLocks, ['sameStructure', 'sameTerritoryKind']);
  assert.deepEqual(captured.constructionLocks, ['sameSite']);
  assert.deepEqual(home.constructionTargets, ['keep']);
  assert.deepEqual(captured.constructionTargets, []);
  assert.equal(home.productionTimer, 'player');
  assert.equal(captured.productionTimer, 'structure');
  assert.equal(home.productionRegiment, 'player');
  assert.equal(captured.productionRegiment, 'territory');
  assert.equal(home.productionPositions, 'territory');
  assert.equal(captured.productionPositions, 'site');
  assert.equal(home.rosterIndexStride, 1);
  assert.equal(captured.rosterIndexStride, 0);
  assert.equal(home.productionStatus, 'aggregate');
  assert.equal(captured.productionStatus, 'unchanged');
  assert.equal(home.failureNotifications, 'seatZero');
  assert.equal(captured.failureNotifications, 'silent');
  assert.equal(home.incomeOrder, 'beforeRecruitment');
  assert.equal(captured.incomeOrder, 'afterRecruitment');
});
