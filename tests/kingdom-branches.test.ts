import assert from 'node:assert/strict';
import test from 'node:test';
import {
  actionRefusal, applyAction, buildHud, cardActions, commandCard, commandId, ownSelection, step,
  type CardContext, type GameAction, type Unit, type World,
} from '../src/game/core';
import { seatBranch, stepSight } from '../src/game/kingdom';
import { SnapshotDecoder } from '../src/network/delta';
import { SeatEncoder, seatSnapshot } from '../src/network/seat-snapshot';
import { lit } from './fixtures/lit';
import { kingdom, own, put, rich, stand } from './fixtures/kingdom-base';

// Kingdom mode (ADR 0018): a seat takes one Branch of two for each troop building type, for the match.

const run = (w: World, seconds: number) => { for (let i = 0; i < Math.round(seconds / 0.05); i++) step(w, 0.05); };
const up = (building: Unit, branch?: string): GameAction => ({ type: 'upgradeBuilding', building: building.id, ...branch !== undefined && { branch } });
const cancel = (building: Unit): GameAction => ({ type: 'cancelUpgrade', building: building.id });
const train = (building: Unit, kind: string): GameAction => ({ type: 'train', building: building.id, kind });
const two = (w: World) => w.balance.kingdom.levels.barracks['2'].time + 0.1;
function doAction(w: World, action: GameAction, seat = 0) {
  assert.equal(applyAction(w, seat, action), true, `${action.type}: ${actionRefusal(w, seat, action)?.reason}`);
}
function refused(w: World, action: GameAction, code: string, message?: string) {
  const before = JSON.stringify([w.players, w.units]);
  assert.equal(applyAction(w, 0, action), false, JSON.stringify(action));
  assert.equal(actionRefusal(w, 0, action)?.reason, code, JSON.stringify(action));
  if (message) assert.equal(actionRefusal(w, 0, action)?.message, message);
  assert.equal(JSON.stringify([w.players, w.units]), before, 'a refused action changed the World');
}
/** A rich Tier 3 Kingdom World with `count` finished Barracks. */
function base(count = 2) {
  const w = lit(kingdom()); rich(w);
  const buildings = Array.from({ length: count }, () => put(w, 'barracks'));
  step(w, 0.05);
  return { w, buildings };
}
/** The same, with the pikeman Branch giving the knight in place of its own kind. */
function armed(count = 2) {
  const made = base(count);
  made.w.balance = structuredClone(made.w.balance);
  made.w.balance.kingdom.branches.barracks.pikeman.kind = 'knight';
  return made;
}
const ctxOf = (...units: Unit[]): CardContext => ({ ids: new Set(units.map(u => u.id)) });
const card = (w: World, ...units: Unit[]) => commandCard(w, 0, ctxOf(...units));
const slot = (w: World, id: string, ...units: Unit[]) => card(w, ...units).find(s => commandId(s.command) === id);
const info = (w: World, u: Unit) => buildHud(w, 0, ownSelection(w, 0, { ids: [u.id], regiments: [] })).selection.unit!;

test('Balance names two Branches for each troop building type', () => {
  assert.deepEqual(kingdom().balance.kingdom.branches, {
    barracks: { pikeman: { kind: 'pikeman' }, swordsman: { kind: 'swordsman' } },
    archeryrange: { longbowman: { kind: 'longbowman' }, crossbowman: { kind: 'crossbowman' } },
    gunsmith: { sharpshooter: { kind: 'sharpshooter' }, grenadier: { kind: 'grenadier' } },
    stables: { lancer: { kind: 'lancer' }, hussar: { kind: 'hussar' } },
  });
});

test('the first upgrade of a type to level 2 must name one of its two Branches', () => {
  const { w, buildings: [barracks] } = base(1);
  refused(w, up(barracks), 'needs-branch', 'Choose a Branch for this building type');
  refused(w, up(barracks, 'lancer'), 'no-such-branch', 'That is not a Branch of this building');
  refused(w, up(barracks, 'toString'), 'no-such-branch');
  refused(w, { type: 'upgradeBuilding', building: barracks.id, branch: 3 } as unknown as GameAction, 'no-such-branch');
  assert.equal(seatBranch(w, 0, 'barracks'), undefined);
  doAction(w, up(barracks, 'swordsman'));
  assert.deepEqual(w.players[0].branches, { barracks: { branch: 'swordsman' } });
  assert.equal(seatBranch(w, 0, 'archeryrange'), undefined, 'each type chooses for itself');
});

test('held while one upgrades: a second takes it without a choice; the other Branch is refused', () => {
  const { w, buildings: [first, second] } = base();
  doAction(w, up(first, 'pikeman'));
  refused(w, up(second, 'swordsman'), 'other-branch', 'You have chosen the other Branch');
  doAction(w, up(second));
  doAction(w, cancel(first));
  assert.deepEqual(w.players[0].branches, { barracks: { branch: 'pikeman' } }, 'the second still holds it');
  doAction(w, up(first, 'pikeman'));
});

test('every upgrade ended unfinished, however it ends, opens the choice again', () => {
  const ends: ((w: World, b: Unit) => void)[] = [
    (w, b) => doAction(w, cancel(b)),
    (w, b) => doAction(w, { type: 'demolish', id: b.id }),
    (w, b) => { b.hp = 0; step(w, 0.05); },
  ];
  for (const [i, end] of ends.entries()) {
    const { w, buildings: [first, second, third] } = base(3);
    doAction(w, up(first, 'pikeman'));
    doAction(w, up(second));
    end(w, first);
    assert.equal(seatBranch(w, 0, 'barracks')?.branch, 'pikeman', `end ${i}`);
    end(w, second);
    assert.equal(w.players[0].branches, undefined, `end ${i}`);
    refused(w, up(third), 'needs-branch');
    doAction(w, up(third, 'swordsman'));
  }
});

test('destroyed, the choice is open at once, before any step', () => {
  const { w, buildings: [first, second] } = base();
  doAction(w, up(first, 'pikeman'));
  first.hp = 0;
  assert.equal(seatBranch(w, 0, 'barracks'), undefined);
  doAction(w, up(second, 'swordsman'));
  assert.deepEqual(w.players[0].branches, { barracks: { branch: 'swordsman' } });
});

test('fixed once one reaches level 2: no cancel, demolish, destruction or rebuilding opens it again', () => {
  const { w, buildings: [first, second] } = base();
  doAction(w, up(first, 'pikeman'));
  doAction(w, up(second));
  run(w, 10);
  doAction(w, cancel(second));
  run(w, two(w));
  assert.deepEqual(w.players[0].branches, { barracks: { branch: 'pikeman', fixed: true } });
  refused(w, up(second, 'swordsman'), 'other-branch');
  doAction(w, up(second));
  doAction(w, cancel(second));
  doAction(w, up(first));
  doAction(w, cancel(first));
  doAction(w, { type: 'demolish', id: first.id });
  second.hp = 0;
  run(w, 0.1);
  assert.equal(own(w, 'barracks').length, 0);
  assert.deepEqual(w.players[0].branches, { barracks: { branch: 'pikeman', fixed: true } }, 'kept with no building of the type');
  const again = put(w, 'barracks');
  run(w, 0.05);
  assert.equal(again.level, 1);
  refused(w, up(again, 'swordsman'), 'other-branch');
  doAction(w, up(again));
  run(w, two(w));
  assert.equal(again.level, 2);
});

test('a later building pays for its own levels, and level 3 needs no choice', () => {
  const { w, buildings: [first, second] } = base();
  doAction(w, up(first, 'pikeman'));
  run(w, two(w));
  const before = w.players[0].wood;
  doAction(w, up(second));
  assert.equal(w.players[0].wood, before - w.balance.kingdom.levels.barracks['2'].cost.wood);
  refused(w, up(first, 'swordsman'), 'other-branch');
  doAction(w, up(first, 'pikeman'));
  assert.equal(first.upgrade!.to, 3);
});

test('a Branch whose kind has no unit definition: no Train slot, and train is refused as any unknown kind', () => {
  const w = lit(kingdom()); rich(w);
  w.balance = structuredClone(w.balance);
  w.balance.kingdom.branches.stables.lancer.kind = 'nobody';
  put(w, 'farm');
  const stables = put(w, 'stables');
  step(w, 0.05);
  doAction(w, up(stables, 'lancer'));
  run(w, w.balance.kingdom.levels.stables['2'].time + 0.1);
  refused(w, train(stables, 'nobody'), 'cannot-train', 'That is not trained there');
  assert.deepEqual(card(w, stables).map(s => commandId(s.command)).filter(id => id.startsWith('train:')), ['train:knight']);
  run(w, 1);
});

test('the Branch kind is trained only at level 2 or more, by the seat whose Branch it is; the basic troop always', () => {
  const { w, buildings: [first, second] } = armed();
  put(w, 'farm'); put(w, 'farm');
  refused(w, train(first, 'knight'), 'no-branch', 'Choose this Branch by upgrading to level 2 first');
  doAction(w, up(first, 'pikeman'));
  refused(w, train(first, 'knight'), 'needs-level', 'Upgrade this building to level 2 first');
  run(w, two(w));
  doAction(w, train(first, 'knight'));
  doAction(w, train(first, 'footman'));
  doAction(w, train(second, 'footman'));
  refused(w, train(second, 'knight'), 'needs-level');
  doAction(w, up(first));
  run(w, w.balance.kingdom.levels.barracks['3'].time + 0.1);
  assert.equal(first.level, 3);
  assert.deepEqual(first.queue?.[0], 'knight', 'what was queued goes on');
  const footmen = own(w, 'footman').length;
  run(w, w.balance.kingdom.training.knight.time + w.balance.kingdom.training.footman.time + 1);
  assert.equal(own(w, 'knight').length, 1);
  assert.ok(own(w, 'footman').length > footmen);
});

test('the other Branch kind is refused', () => {
  const { w, buildings: [barracks] } = armed(1);
  doAction(w, up(barracks, 'swordsman'));
  run(w, two(w));
  refused(w, train(barracks, 'knight'), 'other-branch', 'You have chosen the other Branch');
  assert.equal(slot(w, 'train:knight', barracks), undefined);
});

test('the card: two Upgrade slots while the choice is open, one once it is held or fixed', () => {
  const { w, buildings: [first, second] } = armed();
  const { cost, time } = w.balance.kingdom.levels.barracks['2'];
  const open = card(w, first).filter(s => commandId(s.command).startsWith('upgradeBuilding'));
  assert.deepEqual(open.map(s => [s.key, commandId(s.command), s.icon, s.label, s.detail]), [
    ['s', 'upgradeBuilding:pikeman', 'troop:knight', 'Upgrade: Pikeman', `${cost.gold}g / ${cost.wood}w / ${cost.ore}o · ${time}s`],
    ['d', 'upgradeBuilding:swordsman', 'troop:swordsman', 'Upgrade: Swordsman', `${cost.gold}g / ${cost.wood}w / ${cost.ore}o · ${time}s`],
  ]);
  assert.equal(open[0].description, 'Long reach; stops a charge from any side; the answer to horsemen. Weak to arrows. Elite at level 3: The second row strikes over the first. Needs a Tier 2 Keep. It trains nothing while it upgrades. The choice holds for the whole match.');
  assert.ok(open.every(s => !s.reason));
  assert.deepEqual(cardActions(w, 0, ctxOf(first, second), 'upgradeBuilding:swordsman'), [up(first, 'swordsman')]);
  assert.equal(slot(w, 'train:knight', first), undefined);

  doAction(w, up(first, 'pikeman'));
  const held = slot(w, 'upgradeBuilding', second)!;
  assert.deepEqual([held.key, held.icon, held.label], ['s', 'command:upgradeBuilding', 'Upgrade to level 2']);
  assert.equal(held.description, 'Needs a Tier 2 Keep. Gives: Pikeman. It trains nothing while it upgrades.');
  assert.equal(slot(w, 'upgradeBuilding:pikeman', second), undefined);
  assert.deepEqual(cardActions(w, 0, ctxOf(first, second), 'upgradeBuilding'), [up(second)]);
  const waiting = slot(w, 'train:knight', first)!;
  assert.deepEqual([waiting.key, waiting.icon, waiting.reason], ['z', 'troop:knight', 'Upgrade this building to level 2 first']);

  run(w, two(w));
  assert.match(slot(w, 'upgradeBuilding', first)!.description!, /Gives: elite Pikeman\. The second row strikes over the first\./);
  assert.match(slot(w, 'upgradeBuilding', second)!.description!, /Gives: Pikeman\./);
  // Recruits go to a building that can train them, not to the shortest queue of all.
  doAction(w, train(first, 'footman'));
  assert.deepEqual(cardActions(w, 0, ctxOf(second, first), 'train:knight'), [train(first, 'knight')]);
  for (const units of [[first], [second], [first, second]]) {
    const keys = card(w, ...units).map(s => s.key);
    assert.equal(new Set(keys).size, keys.length, 'unique keys');
  }
});

test('every troop building card keeps its keys apart, open and chosen', () => {
  for (const [id, needs, first] of [['barracks', undefined, 'pikeman'], ['archeryrange', 'lumbermill', 'longbowman'], ['gunsmith', 'quarry', 'sharpshooter'], ['stables', 'farm', 'lancer']] as const) {
    const w = lit(kingdom()); rich(w);
    if (needs) put(w, needs);
    const building = put(w, id);
    step(w, 0.05);
    w.balance = structuredClone(w.balance);
    (w.balance.kingdom.branches as unknown as Record<string, Record<string, { kind: string }>>)[id][first].kind = 'catapult';
    const unique = () => { const keys = card(w, building).map(s => s.key); assert.equal(new Set(keys).size, keys.length, `${id}: ${keys}`); };
    unique();
    doAction(w, up(building, first));
    unique();
    assert.equal(slot(w, 'train:catapult', building)?.key, 'z', id);
  }
});

test('the HUD says the selected building type Branch', () => {
  const { w, buildings: [first, second] } = base();
  assert.equal(info(w, first).branch, undefined);
  doAction(w, up(first, 'swordsman'));
  assert.deepEqual(info(w, second).branch, { id: 'swordsman', name: 'Swordsman' });
  run(w, two(w));
  assert.deepEqual(info(w, second).branch, { id: 'swordsman', name: 'Swordsman', fixed: true });
});

test('on the wire a seat and its ally are sent the Branches; an enemy is not, held or fixed', () => {
  const w = kingdom(); rich(w);
  w.players[1].alliance = w.players[0].alliance;
  const barracks = put(w, 'barracks');
  step(w, 0.05);
  stand(w, 'footman', barracks.x, barracks.z + 20, 2);
  stepSight(w);
  const seats = [0, 1, 2].map(seat => ({ seat, encoder: new SeatEncoder(seat), decoder: new SnapshotDecoder(), texts: [] as string[], first: true }));
  const send = () => {
    for (const s of seats) {
      const message = s.encoder.next(w);
      if (s.first) { const full = message.full(); s.texts.push(full); s.decoder.full(JSON.parse(full), message.seq); s.first = false; continue; }
      const delta = message.delta()!; s.texts.push(delta, message.full());
      const { base: from, patch, fx } = JSON.parse(delta);
      assert.ok(s.decoder.delta(message.seq, from, patch, fx));
    }
  };
  const check = (expected: unknown) => {
    for (const s of seats.slice(0, 2)) {
      assert.deepEqual(s.decoder.world!.players[0].branches, expected, `seat ${s.seat}`);
      assert.deepEqual(seatSnapshot(w, s.seat).players[0].branches, expected);
    }
    assert.equal(seats[2].decoder.world!.players[0].branches, undefined);
    assert.equal(seatSnapshot(w, 2).players[0].branches, undefined);
    assert.ok(seats[2].decoder.world!.units.some(u => u.id === barracks.id), 'the enemy sees the building');
    assert.ok(seats[2].texts.every(text => !/branches|swordsman|pikeman/i.test(text)));
    for (const s of seats) s.texts.length = 0;
  };
  send();
  check(undefined);
  doAction(w, up(barracks, 'swordsman'));
  send();
  check({ barracks: { branch: 'swordsman' } });
  assert.deepEqual(seats[2].decoder.world!.units.find(u => u.id === barracks.id)!.upgrade?.to, 2);
  doAction(w, cancel(barracks));
  send();
  check(undefined);
  doAction(w, up(barracks, 'pikeman'));
  run(w, two(w));
  send();
  check({ barracks: { branch: 'pikeman', fixed: true } });
  for (const slot of buildHud(w, 2, ownSelection(w, 2, { ids: [barracks.id], regiments: [] })).card.slots) assert.doesNotMatch(JSON.stringify(slot), /pikeman/i);
});
