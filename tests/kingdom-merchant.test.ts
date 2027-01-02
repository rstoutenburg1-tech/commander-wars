import assert from 'node:assert/strict';
import test from 'node:test';
import {
  actionRefusal, applyAction, cardActions, cardSlot, commandCard, commandId, createWorld, step, type CardContext, type GameAction, type Unit, type World,
} from '../src/game/core';
import { kingdomPages, merchantSpot } from '../src/game/kingdom';
import { inMerchantZone, itemPrice } from '../src/game/items';
import { lit } from './fixtures/lit';
import { kingdom, own, put, rich } from './fixtures/kingdom-base';

// Kingdom mode (ADR 0016): the merchant on the hero's card.

const ctxOf = (units: Unit[]): CardContext => ({ ids: new Set(units.map(u => u.id)) });
const set = () => {
  const w = lit(kingdom()), hero = own(w, 'hero')[0];
  w.aiEnabled = false;
  return { w, hero, ctx: ctxOf([hero]), p: w.players[0] };
};
const slotOf = (w: World, ctx: CardContext, id: string) => cardSlot(w, 0, ctx, id)!;
const pageSlots = (w: World, ctx: CardContext, id: string) => kingdomPages(w, 0, ctx).find(page => page.id === id)!.slots;
const arrive = (w: World, hero: Unit) => { const at = merchantSpot(w, 0, hero); hero.x = at.x; hero.z = at.z; hero.goal = { ...at }; };
const press = (w: World, ctx: CardContext, id: string) => {
  const actions = cardActions(w, 0, ctx, id);
  assert.ok(actions.length, id);
  for (const action of actions) assert.equal(applyAction(w, 0, action), true, `${id}: ${actionRefusal(w, 0, action)?.message}`);
};

test('the merchant is on the hero\'s card in Kingdom only, and its pages fit beside Back', () => {
  const { w, ctx } = set();
  assert.equal(slotOf(w, ctx, 'page:merchant').clientOnly, true);
  const pages = kingdomPages(w, 0, ctx);
  // The hero's card has the Summon page too (#267).
  assert.deepEqual(pages.map(page => page.id), ['merchant', 'weapons', 'armour', 'charms', 'sell', 'summon']);
  assert.deepEqual(pageSlots(w, ctx, 'merchant').map(s => commandId(s.command)),
    ['merchant:go', 'consumable:healing', 'consumable:mana', 'page:weapons', 'page:armour', 'page:charms', 'page:sell']);
  w.players[0].items = Object.fromEntries(Object.keys(w.balance.items).map(id => [id, true]));
  assert.equal(pageSlots(w, ctx, 'sell').length, 11);
  for (const slots of [commandCard(w, 0, ctx), ...kingdomPages(w, 0, ctx).map(page => page.slots)]) {
    assert.ok(slots.length <= 12);
    assert.equal(new Set(slots.map(s => s.key)).size, slots.length, 'unique keys');
  }
  for (const page of kingdomPages(w, 0, ctx)) assert.ok(page.slots.every(s => s.key !== 'v'), 'Back keeps the last cell');

  const classic = createWorld(), hero = classic.units.find(u => u.team === 0 && u.kind === 'hero')!;
  assert.ok(!commandCard(classic, 0, ctxOf([hero])).some(s => commandId(s.command) === 'page:merchant'));
  assert.equal(actionRefusal(classic, 0, { type: 'buy', item: 'sword' }), null);
  assert.equal(itemPrice(classic, 'sword'), 220);
});

test('nothing is bought or sold outside the merchant\'s zone, and "Go to the merchant" walks the hero into it', () => {
  const { w, hero, ctx, p } = set();
  rich(w); p.items.sword = true;
  const actions: GameAction[] = [{ type: 'buy', item: 'bow' }, { type: 'sell', item: 'sword' }, { type: 'consumable', item: 'healing' }, { type: 'consumable', item: 'warcry' }];
  for (const action of actions) {
    assert.equal(applyAction(w, 0, action), false, action.type);
    assert.equal(actionRefusal(w, 0, action)!.reason, 'not-at-merchant', action.type);
  }
  for (const [page, id] of [['weapons', 'buy:bow'], ['sell', 'sell:sword'], ['merchant', 'consumable:mana']]) {
    assert.equal(pageSlots(w, ctx, page).find(s => commandId(s.command) === id)!.reason, 'Bring your hero to the merchant');
    assert.deepEqual(cardActions(w, 0, ctx, id), []);
  }
  press(w, ctx, 'merchant:go');
  for (let i = 0; i < 4000 && !(inMerchantZone(hero, w.map) && Math.hypot(hero.goal.x - hero.x, hero.goal.z - hero.z) < 1); i++) step(w, 0.05);
  assert.ok(inMerchantZone(hero, w.map), `${hero.x}, ${hero.z}`);
  const off = Math.hypot(hero.x - w.map.merchant.x, hero.z - w.map.merchant.z);
  assert.ok(off > 6, `beside the middle, not on it: ${off}`);
  assert.equal(actionRefusal(w, 0, { type: 'buy', item: 'bow' }), null);
});

test('buying through the card pays the Kingdom price, and dearer gear is put on at once', () => {
  const { w, hero, ctx, p } = set();
  arrive(w, hero);
  p.gold = 439;
  assert.equal(slotOf(w, ctx, 'buy:sword').reason, 'Not enough gold');
  assert.equal(slotOf(w, ctx, 'buy:sword').detail, '440 gold');
  // What it adds to a Kingdom hero, not the Classic 40, 800 and 2 of the Balance (#244).
  assert.match(slotOf(w, ctx, 'buy:sword').description!, /^\+30 melee damage for/);
  assert.match(slotOf(w, ctx, 'buy:runicarmor').description!, /^\+333 health, 25% less damage taken, \+0\.8 health a second for/);
  assert.equal(applyAction(w, 0, { type: 'buy', item: 'sword' }), false);
  p.gold = 10000;
  const melee = hero.damage, merchant = w.merchantGold;
  press(w, ctx, 'buy:sword');
  assert.deepEqual([p.gold, w.merchantGold - merchant, p.equipment.melee], [10000 - 440, 440, 'sword']);
  assert.ok(hero.damage >= melee);
  assert.equal(slotOf(w, ctx, 'buy:sword').reason, 'Already owned');
  press(w, ctx, 'buy:kingsblade');
  assert.equal(p.equipment.melee, 'kingsblade');
  press(w, ctx, 'buy:captainblade');
  assert.equal(p.equipment.melee, 'kingsblade', 'a cheaper one stays in the bag');
});

test('potions and tomes', () => {
  const { w, hero, ctx, p } = set();
  arrive(w, hero); p.gold = 10000;
  hero.hp = 1; p.mana = 0;
  press(w, ctx, 'consumable:healing'); press(w, ctx, 'consumable:mana');
  assert.ok(hero.hp > 1 && p.mana > 0);
  assert.equal(p.gold, 10000 - 90 - 120);
  press(w, ctx, 'consumable:warcry');
  assert.equal(p.gold, 10000 - 210 - 3200);
  assert.equal(slotOf(w, ctx, 'consumable:warcry').reason, 'Already learned');
});

test('selling pays the classic value, takes the gear off, and needs the merchant\'s gold', () => {
  const { w, hero, ctx, p } = set();
  arrive(w, hero); p.gold = 1000;
  press(w, ctx, 'buy:sword');
  w.merchantGold = 99;
  assert.equal(slotOf(w, ctx, 'sell:sword').reason, 'The merchant cannot afford it');
  assert.equal(applyAction(w, 0, { type: 'sell', item: 'sword' }), false);
  w.merchantGold = 100;
  press(w, ctx, 'sell:sword');
  assert.deepEqual([p.gold, p.items.sword, p.equipment.melee], [660, false, undefined]);
  assert.equal(actionRefusal(w, 0, { type: 'sell', item: 'sword' })!.reason, 'not-owned');
  hero.hp = 0;
  assert.equal(actionRefusal(w, 0, { type: 'buy', item: 'bow' })!.reason, 'hero-down');
});

test('a computer player with gold to spare sends its idle hero for gear, buys it and calls him home', () => {
  const w = lit(kingdom()), seat = w.players.find(p => p.controller === 'ai')!.id, p = w.players[seat];
  put(w, 'keep', 0, seat);
  w.aiEnabled = true;
  p.gold = 3000;
  const hero = own(w, 'hero', seat)[0];
  let bought = false;
  for (let i = 0; i < 6000 && !bought; i++) { step(w, 0.05); p.gold = Math.max(p.gold, bought ? 0 : 3000); bought = Object.values(p.items).some(Boolean); }
  assert.ok(bought, `bought nothing; hero at ${hero.x}, ${hero.z}`);
  assert.ok(inMerchantZone(hero, w.map));
  for (let i = 0; i < 4000 && inMerchantZone(hero, w.map); i++) { p.gold = 0; step(w, 0.05); }
  assert.ok(!inMerchantZone(hero, w.map), 'on his way home');
});
