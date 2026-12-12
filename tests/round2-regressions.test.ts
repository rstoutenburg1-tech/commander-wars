import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/game/core';
import { kill } from '../src/game/combat';
import { resourceIncome, startStructureUpgrade, stepEconomy, stepTerritory } from '../src/game/economy';
import { stepAI } from '../src/game/ai';
import { homeStructure } from '../src/game/structures';
import { HUD } from '../src/ui/bottom-hud';

test('an active home Structure construction blocks every new AI upgrade', () => {
  const w = createWorld(), p = w.players[2];
  p.tier = 1;
  Object.assign(p, { gold: 10_000, wood: 10_000, ore: 10_000, aiTimer: 0 });
  for (const site of w.structures.filter(site => site.team === p.id)) site.level = 3;
  const barracks = homeStructure(w, p.id, 'barracks')!;
  barracks.level = 2;
  barracks.construction = { to: 3, remaining: 20, total: 20 };
  w.time = 100_000;

  stepAI(w, 0.05);

  assert.equal(p.keepUpgrade, undefined);
  assert.equal(w.structures.filter(site => site.team === p.id && site.construction).length, 1);
});

test('home recruitment precedes captured Territory income without stepping a Territory twice', () => {
  const setup = () => {
    const w = createWorld(), p = w.players[0];
    const hero = w.units.find(unit => unit.team === 0 && unit.kind === 'hero')!;
    const enemyKeep = w.units.find(unit => unit.team === 1 && unit.kind === 'base')!;
    kill(w, enemyKeep, hero);
    w.structures.find(site => site.site === 1 && site.structure === 'goldmine')!.level = 1;
    Object.assign(p, { gold: 11 });
    p.production.counts = { footman: 1, archer: 0, musketeer: 0, knight: 0 };
    p.production.interval = 60;
    p.production.timer = 0;
    p.production.reserve = 0;
    return { w, p, footmen: w.units.filter(unit => unit.team === 0 && unit.kind === 'footman').length };
  };
  const { w, p, footmen } = setup();
  assert.equal(p.eliminated, false);
  assert.equal(w.players[1].eliminated, true);
  assert.equal(w.territories[0].kind, 'home');
  assert.equal(w.territories[1].kind, 'captured');

  stepEconomy(w, 1);

  assert.equal(w.units.filter(unit => unit.team === 0 && unit.kind === 'footman').length, footmen);
  assert.equal(p.gold, 19, '11 starting gold + 4 home income + 4 captured income; the 15-gold home wave check fails');
  assert.deepEqual(resourceIncome(w, p), { gold: 8, wood: 0, ore: 0 });

  const reversed = setup();
  stepTerritory(reversed.w, 1, 1);
  stepTerritory(reversed.w, 0, 1);
  assert.equal(reversed.w.units.filter(unit => unit.team === 0 && unit.kind === 'footman').length, reversed.footmen + 1);
  assert.equal(reversed.p.gold, 3, 'captured income first lets home recruitment spend 16 gold from 19');
});

test('captured Structure failures do not add notifications', () => {
  const w = createWorld(), p = w.players[0];
  const hero = w.units.find(unit => unit.team === 0 && unit.kind === 'hero')!;
  const enemyKeep = w.units.find(unit => unit.team === 1 && unit.kind === 'base')!;
  kill(w, enemyKeep, hero);
  const mine = w.structures.find(site => site.site === 1 && site.structure === 'goldmine')!;
  p.gold = p.wood = p.ore = 0;
  const events = [...w.events];
  assert.equal(startStructureUpgrade(w, 0, mine.id), false);
  assert.deepEqual(w.events, events, 'unaffordable captured builds were silent before Structure Sites');
  p.gold = 1000; p.wood = 1000; p.ore = 1000;
  assert.equal(startStructureUpgrade(w, 0, mine.id), true);
  const afterBuild = [...w.events];
  assert.equal(startStructureUpgrade(w, 0, mine.id), false);
  assert.deepEqual(w.events, afterBuild, 'captured construction conflicts were also silent');
});

test('failed Structure upgrades report the legacy failure to seat zero', () => {
  const w = createWorld(), p = w.players[0], barracks = homeStructure(w, 0, 'barracks')!;
  p.eliminated = true;
  assert.equal(startStructureUpgrade(w, 0, barracks.id), false);
  assert.equal(w.events[0], 'Base destroyed');

  p.eliminated = false;
  p.gold = p.wood = p.ore = 0;
  assert.equal(startStructureUpgrade(w, 0, barracks.id), false);
  assert.match(w.events[0], /^Need \d+ gold \/ \d+ wood \/ \d+ ore$/);
});

test('selecting the Keep retains its Hero skills action and upgrade progress', () => {
  const w = createWorld(), keep = w.units.find(unit => unit.team === 0 && unit.kind === 'base')!;
  w.players[0].keepUpgrade = { to: 2, remaining: 20, total: 45 };
  const panel = { innerHTML: '<header class="hud-leather-header"></header><div id="info-content"></div>' };
  const infoContent = { innerHTML: '' };
  const elements = new Map<string, { textContent: string; hidden: boolean; style: { width: string } }>();
  const oldDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    querySelector: (selector: string) => selector === '#info-panel' ? panel : selector === '#info-content' ? infoContent : null,
    getElementById: (id: string) => {
      if (!elements.has(id)) elements.set(id, { textContent: '', hidden: true, style: { width: '' } });
      return elements.get(id)!;
    },
  } });
  try {
    const hud = Object.create(HUD.prototype) as HUD;
    Object.assign(hud, { w, input: { selected: new Set([keep.id]), selectionView: 'selection', activeRegiment: null }, infoKey: '' });
    (hud as unknown as { updateInfo(): void }).updateInfo();
    assert.match(infoContent.innerHTML, /Hero skills/);
    assert.match(infoContent.innerHTML, /Captured bases/);
    assert.doesNotMatch(infoContent.innerHTML, /id="info-hp"/);
    assert.equal(elements.get('info-progress-wrap')?.hidden, false);
    assert.equal(elements.get('info-progress')?.textContent, 'Upgrading · 20s');
  } finally {
    if (oldDocument) Object.defineProperty(globalThis, 'document', oldDocument);
    else delete (globalThis as { document?: Document }).document;
  }
});
