import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { WebSocket } from 'ws';
import {
  actionRefusal, applyAction, buildHud, cardActions, cardKind, cardSlot, commandCard, commandId, createWorld, defaultSettings, GRID_KEYS, home, hudSlot,
  step, type CardContext, type CommandSlot, type GameAction, type Hud, type HudSlot, type Point, type Unit, type World,
} from '../src/game/core';
import { abilityDefinitions } from '../src/game/abilities';
import { kingdomBuildings, kingdomPages, previewAction } from '../src/game/kingdom';
import { PROTOCOL_VERSION, type ServerMessage } from '../src/network/protocol';
import { RoomManager, type Room } from '../server/rooms';
import { lit } from './fixtures/lit';
import { kingdom, nearFor, own, put, rich, spot, stand, startOf } from './fixtures/kingdom-base';

// Kingdom mode (ADR 0016): command cards, HUD data, and the round trip over the server.

const ctxOf = (units: (Unit | number)[], extra: Partial<CardContext> = {}): CardContext => ({ ids: new Set(units.map(u => typeof u === 'number' ? u : u.id)), ...extra });
const card = (w: World, ctx: CardContext) => commandCard(w, 0, ctx);
const pagesOf = (w: World, ctx: CardContext) => kingdomPages(w, 0, ctx);
const everySlot = (w: World, ctx: CardContext) => [...card(w, ctx), ...pagesOf(w, ctx).flatMap(page => page.slots)];
const slotOf = (w: World, ctx: CardContext, id: string) => cardSlot(w, 0, ctx, id)!;
const summary = (slots: CommandSlot[]) => slots.map(slot => `${slot.key}:${commandId(slot.command)}`);
const lines = (w: World) => Array.from({ length: 40 }, (_, i) => {
  const at = { x: startOf(w).x + 20 + i % 8 * 5, z: startOf(w).z - 30 + Math.floor(i / 8) * 12 };
  return { from: at, to: { x: at.x + 6, z: at.z } };
});

/** A base with one of each thing a card is for. */
function base() {
  const w = lit(kingdom()); rich(w);
  const keep = put(w, 'keep');
  const builders = () => own(w, 'builder');
  return { w, keep, builder: builders()[0] };
}

test('card kinds: stable for each selection, hero before troops before builder before building', () => {
  const { w, keep, builder } = base();
  const farm = put(w, 'farm'), barracks = put(w, 'barracks'), market = put(w, 'market');
  const hero = own(w, 'hero')[0], at = startOf(w);
  const footman = stand(w, 'footman', at.x + 30, at.z + 30), cart = stand(w, 'cart', at.x + 34, at.z + 30);
  const wall = stand(w, 'timberwall', at.x + 60, at.z), gate = stand(w, 'timbergate', at.x + 60, at.z + 20), tower = stand(w, 'timbertower', at.x + 60, at.z + 40);
  for (const u of [wall, gate, tower]) u.footprint = { halfWidth: u === tower ? 2.5 : 4, halfDepth: u === tower ? 2.5 : 0.75, yaw: 0 };
  const site = stand(w, 'farm', at.x + 60, at.z + 60); site.build = { done: 1, need: 20, paid: { gold: 0, wood: 60, ore: 0 } };
  const kind = (...units: Unit[]) => cardKind(w, 0, ctxOf(units));
  assert.deepEqual([kind(keep), kind(farm), kind(barracks), kind(market), kind(wall), kind(gate), kind(tower), kind(site), kind(cart), kind(builder), kind(hero), kind(footman)],
    ['keep', 'building:farm', 'building:barracks', 'building:market', 'wall', 'gate', 'tower', 'site', 'worker', 'builder', 'hero', 'troops']);
  assert.equal(kind(farm, builder, footman, hero), 'hero');
  assert.equal(kind(farm, builder, footman), 'troops');
  assert.equal(kind(cart, farm, builder), 'builder');
  assert.equal(kind(cart, barracks, farm), 'building:barracks', 'the first selected building');
  assert.equal(cardKind(w, 0, ctxOf([], { regiments: [0] })), 'troops');
  assert.deepEqual(card(w, ctxOf([cart])), []);
  assert.deepEqual(summary(card(w, ctxOf([keep]))), ['q:upgradeKeep', 'w:train:builder', 'e:rallyPoint', 'v:demolish']);
  assert.deepEqual(summary(card(w, ctxOf([barracks]))), ['q:train:footman', 'e:cancelTrain', 'r:rallyPoint', 'a:regiment', 's:upgradeBuilding:pikeman', 'd:upgradeBuilding:swordsman', 'v:demolish']);
  assert.deepEqual(summary(card(w, ctxOf([put(w, 'siegeworkshop')]))), ['q:train:ram', 'w:train:catapult', 'e:cancelTrain', 'r:rallyPoint', 'a:regiment', 'v:demolish']);
  assert.deepEqual(summary(card(w, ctxOf([market]))), ['q:trade:wood', 'w:trade:ore', 'e:trade:off', 'r:escortCaravan', 'v:demolish']);
  assert.deepEqual(summary(card(w, ctxOf([put(w, 'workshop')]))), ['q:panel:workshop', 'v:demolish']);
  assert.deepEqual(summary(card(w, ctxOf([farm]))), ['q:callWorker', 'w:sendWorker', 'v:demolish']);
  assert.deepEqual(summary(card(w, ctxOf([site]))), ['q:cancelBuild', 'w:callBuilder']);
  assert.deepEqual(summary(card(w, ctxOf([wall]))), ['q:demolish', 'w:replace:gate', 'e:replace:tower']);
  assert.deepEqual(summary(card(w, ctxOf([tower]))), ['q:letOut', 'v:demolish']);
  w.gates.push({ id: gate.id, site: -1, owner: 0, mode: 'auto', open: false, tower: false, towerRemaining: 0, garrison: [], x: gate.x, z: gate.z, facing: 0, openingHalf: 3, lineHalf: 4, passageHalf: 3 });
  assert.deepEqual(summary(card(w, ctxOf([gate]))), ['q:gate:lock', 'w:gate:holdOpen', 'e:gate:auto', 'r:letOut', 'v:demolish']);
  assert.equal(slotOf(w, ctxOf([gate]), 'gate:auto').active, true);
  // Every slot has what the client draws.
  for (const units of [[keep], [farm], [barracks], [market], [builder], [site], [wall], [gate], [tower]]) for (const slot of everySlot(w, ctxOf(units))) {
    const sent = hudSlot(w, 0, slot);
    assert.ok(sent.icon && sent.tooltip.title && sent.tooltip.body, `${sent.id} has an icon, a title and a body`);
    assert.ok(!/\{bonus|undefined|NaN/.test(JSON.stringify(sent)), JSON.stringify(sent));
  }
});

test('the builder card: orders and three pages that hold every building once', () => {
  const fresh = kingdom(), builder = own(fresh, 'builder')[0], ctx = ctxOf([builder]);
  assert.deepEqual(summary(card(fresh, ctx)), ['q:move', 'w:stop', 'e:repair', 'a:page:economy', 's:page:military', 'd:page:defences']);
  const pages = pagesOf(fresh, ctx);
  assert.deepEqual(pages.map(page => page.id), ['economy', 'military', 'defences']);
  const ids = pages.flatMap(page => page.slots.map(slot => commandId(slot.command)));
  const wanted = [...kingdomBuildings().filter(b => !b.unique).map(b => `build:${b.id}`), ...['wall', 'gate', 'tower'].flatMap(role => [`build:${role}:timber`, `build:${role}:stone`])];
  assert.deepEqual([...ids].sort(), wanted.sort(), 'each once, and no Keep: every seat starts with its own');
  for (const slots of [card(fresh, ctx), ...pages.map(page => page.slots)]) {
    assert.ok(slots.length <= 12);
    assert.equal(new Set(slots.map(slot => slot.key)).size, slots.length, 'unique keys');
    assert.ok(slots.every(slot => (GRID_KEYS as readonly string[]).includes(slot.key)));
  }
  const farm = slotOf(fresh, ctx, 'build:farm'), wall = slotOf(fresh, ctx, 'build:wall:timber');
  assert.equal(farm.detail, '0g / 60w / 0o');
  assert.equal(farm.reason, undefined);
  assert.match(farm.description!, /Needs a finished Keep\./);
  assert.equal(wall.detail, '0g / 2w / 0o per m');
  assert.equal(wall.reason, undefined);
  assert.deepEqual(wall.line, { material: 'timber', pieceLength: 8 });
  assert.deepEqual(slotOf(fresh, ctx, 'build:goldmine').place, { building: 'goldmine', halfWidth: 10, halfDepth: 11.875, snap: 'deposit', resource: 'gold' });
  assert.deepEqual(slotOf(fresh, ctx, 'build:gate:stone').place, { building: 'gate', material: 'stone', halfWidth: 4, halfDepth: 0.75, snap: 'wall' });
});

/** Presses a slot as the client would, on a copy of the World: enabled ones are accepted, disabled ones refused as they say. */
function press(w: World, ctx: CardContext, slot: CommandSlot, at: { point: Point; target: number }) {
  const id = commandId(slot.command), copy = structuredClone(w), armed = { ...ctx, armed: id };
  const command = slot.command.type === 'kingdom' ? slot.command : undefined;
  let actions: GameAction[];
  if (slot.line) {
    const line = lines(copy).find(l => slot.reason || actionRefusal(copy, 0, { type: 'buildWall', ...l, material: slot.line!.material }) === null)!;
    // A line of the shortest length for a disabled slot, whose reason names the price of that one.
    actions = [{ type: 'buildWall', ...line, ...slot.reason && { to: { x: line.from.x + copy.balance.kingdom.walls.minLength, z: line.from.z } }, material: slot.line.material }];
  } else if (slot.place) {
    const point = slot.reason ? nearFor(copy, slot.place.building) : spot(copy, slot.place.building, nearFor(copy, slot.place.building), 0, slot.place.material);
    actions = slot.reason ? command!.build ? [{ type: 'build', point, ...command!.build }] : [] : cardActions(copy, 0, armed, id, { point });
  } else if (slot.reason) actions = command?.actions ?? (command?.rally || command?.work ? [] : slot.command.type === 'upgradeKeep' ? [{ type: 'upgradeKeep' }] : []);
  else actions = cardActions(copy, 0, armed, id, { point: at.point, target: at.target });
  if (slot.reason) {
    assert.deepEqual(cardActions(copy, 0, armed, id, { point: at.point, target: at.target }), [], `${id} is disabled`);
    for (const action of actions) {
      assert.equal(applyAction(copy, 0, action), false, `${id} disabled but accepted`);
      assert.equal(actionRefusal(copy, 0, action)?.message, slot.reason, id);
    }
    return 'refused';
  }
  assert.ok(actions.length, `${id} enabled and sends nothing`);
  for (const action of actions) assert.equal(applyAction(copy, 0, action), true, `${id}: ${JSON.stringify(action)} ${actionRefusal(copy, 0, action)?.message}`);
  return 'accepted';
}

test('every enabled slot is accepted by the rules, every disabled one refused with the reason shown', () => {
  const seen = { accepted: 0, refused: 0 };
  const check = (w: World, units: Unit[], at: { point: Point; target: number }, regiments?: number[]) => {
    const ctx = ctxOf(units, { regiments });
    for (const slot of everySlot(w, ctx)) if (!slot.clientOnly && slot.command.type !== 'panel' && !(slot.needsTarget && !at.target)) seen[press(w, ctx, slot, at)]++;
  };
  const fresh = lit(kingdom());
  check(fresh, [own(fresh, 'builder')[0]], { point: home(fresh, 0).rally, target: 0 });

  const { w, keep, builder } = base();
  const farm = put(w, 'farm'), barracks = put(w, 'barracks'), market = put(w, 'market'), at = startOf(w);
  const site = stand(w, 'farm', at.x + 60, at.z + 60); site.build = { done: 1, need: 20, paid: { gold: 0, wood: 60, ore: 0 } };
  applyAction(w, 0, { type: 'buildWall', from: { x: at.x + 30, z: at.z - 40 }, to: { x: at.x + 38, z: at.z - 40 } });
  const wall = own(w, 'timberwall')[0];
  assert.ok(wall, 'a wall to work on');
  const finished = () => { delete wall.build; wall.hp = wall.maxHp; for (const u of own(w, 'builder')) delete u.job; };
  finished();
  farm.hp = farm.maxHp / 2;
  const target = { point: home(w, 0).rally, target: farm.id };
  for (const units of [[keep], [barracks], [market], [site], [wall], [farm], [builder]]) check(w, units, units[0] === builder ? target : { point: home(w, 0).rally, target: farm.id });
  // Poor, low and with nobody free: the reasons.
  rich(w, 1); for (const p of w.players) p.gold = p.wood = p.ore = 0;
  for (const u of own(w, 'builder')) u.job = farm.id;
  for (const units of [[keep], [barracks], [market], [site], [wall], [builder]]) check(w, units, target);
  assert.equal(slotOf(w, ctxOf([site]), 'callBuilder').reason, 'No builder is free');
  assert.equal(slotOf(w, ctxOf([keep]), 'demolish').reason, 'The Keep cannot be demolished');
  assert.ok(seen.accepted > 40 && seen.refused > 20, JSON.stringify(seen));
});

test('troops and the hero have Escort beside what they had', () => {
  const { w } = base(), at = startOf(w);
  const footmen = [0, 1, 2].map(i => stand(w, 'footman', at.x + 20 + i * 2, at.z + 25)), cart = stand(w, 'cart', at.x + 40, at.z + 25), ctx = ctxOf(footmen);
  assert.deepEqual(summary(card(w, ctx)).filter(s => /escort|guard/.test(s)), ['a:guard'], 'nobody follows the hero (ADR 0017)');
  const guard = slotOf(w, ctx, 'guard');
  assert.equal(guard.needsTarget, true);
  const actions = cardActions(w, 0, ctx, 'guard', { target: cart.id });
  assert.deepEqual(actions.map(a => a.type), ['order']);
  assert.equal(applyAction(w, 0, actions[0]), true);
  assert.equal(w.regiments.find(r => r.team === 0 && r.index === 0)!.target, cart.id);
  const hero = own(w, 'hero')[0];
  assert.ok(!cardSlot(w, 0, ctxOf([hero]), 'guard'), 'nothing to send');
  assert.equal(slotOf(w, ctxOf([hero, ...footmen]), 'guard').needsTarget, true);
  // A classic card has no such slot.
  const classic = createWorld(), troops = classic.units.filter(u => u.team === 0 && u.kind === 'footman');
  assert.ok(!commandCard(classic, 0, ctxOf(troops)).some(slot => commandId(slot.command) === 'guard'));
});

test('Man the Tower is on the card while archers or musketeers are selected, and sends them to a Tower or a gatehouse', () => {
  const { w } = base(), at = startOf(w), hero = own(w, 'hero')[0], archers = [0, 1].map(i => stand(w, 'archer', at.x + 20 + i * 2, at.z + 25)), footman = stand(w, 'footman', at.x + 26, at.z + 25);
  const all = [...archers, footman];
  assert.equal(slotOf(w, ctxOf(all), 'man').reason, 'You have no finished stone wall, Tower or gatehouse');
  applyAction(w, 0, { type: 'build', building: 'gate', point: { x: at.x + 30, z: at.z - 40 } });
  const gate = own(w, 'timbergate')[0];
  assert.ok(slotOf(w, ctxOf(all), 'man').reason, 'not while it is built');
  delete gate.build; gate.hp = gate.maxHp;
  const tower = stand(w, 'timbertower', at.x + 60, at.z + 40); tower.footprint = { halfWidth: 2.5, halfDepth: 2.5, yaw: 0 };
  assert.ok(summary(card(w, ctxOf(all))).includes('s:man'));
  const slot = slotOf(w, ctxOf(all), 'man');
  assert.ok(!slot.reason && slot.needsTarget && slot.label === 'Man the Tower' && hudSlot(w, 0, slot).icon === 'command:garrison');
  assert.ok(!cardSlot(w, 0, ctxOf([footman]), 'man'), 'no footmen');
  assert.ok(cardSlot(w, 0, ctxOf([hero, ...archers]), 'man'), 'beside the hero too');
  for (const building of [gate, tower]) {
    const actions = cardActions(w, 0, ctxOf(all), 'man', { target: building.id });
    assert.deepEqual(actions, archers.map(u => ({ type: 'garrison', unit: u.id, tower: building.id })));
    for (const action of actions) { assert.equal(actionRefusal(w, 0, action), null); assert.equal(applyAction(w, 0, action), true); }
  }
  // On the gatehouse he is no man to send, and its card lets him out.
  Object.assign(archers[0], { garrison: gate.id });
  assert.deepEqual(cardActions(w, 0, ctxOf(all), 'man', { target: tower.id }).length, 1);
  assert.deepEqual(cardActions(w, 0, ctxOf([gate]), 'letOut'), [{ type: 'dismount', unit: archers[0].id }]);
});

test('a full hero card keeps Escort: with troops selected the merchant gives it the last key', () => {
  const { w } = base(), at = startOf(w), hero = own(w, 'hero')[0], footman = stand(w, 'footman', at.x + 20, at.z + 25);
  const all = abilityDefinitions(), normal = all.filter(a => a.hotkey.slot === 'normal').slice(0, w.balance.tuning.skills.maxActiveAbilities), ultimate = all.find(a => a.hotkey.slot === 'ultimate')!;
  w.players[0].abilityOrder = normal.map(a => a.id);
  w.players[0].skills[ultimate.id as keyof World['players'][number]['skills']] = 1;
  const together = summary(card(w, ctxOf([hero, footman])));
  assert.equal(together.length, 12);
  assert.ok(together.includes('z:summon:all') && together.includes('x:page:summon') && together.includes('f:guard') && !together.some(s => s.endsWith('page:merchant')), together.join(' '));
  assert.ok(summary(card(w, ctxOf([hero]))).some(s => s.endsWith('page:merchant')), 'alone he has the merchant');
});

test('demolish takes a second press', () => {
  const { w } = base(), farm = put(w, 'farm'), ctx = ctxOf([farm]);
  assert.equal(slotOf(w, ctx, 'demolish').label, 'Demolish');
  assert.deepEqual(cardActions(w, 0, ctx, 'demolish'), [], 'the first press sends nothing');
  const armed = { ...ctx, armed: 'demolish' };
  assert.equal(slotOf(w, armed, 'demolish').label, 'Press again to demolish');
  assert.equal(slotOf(w, armed, 'demolish').active, true);
  assert.deepEqual(cardActions(w, 0, armed, 'demolish'), [{ type: 'demolish', id: farm.id }]);
});

test('several of a kind: training goes to the shortest queue, cancel takes from the longest', () => {
  const { w } = base(), first = put(w, 'barracks'), second = put(w, 'barracks');
  for (let i = 0; i < 3; i++) put(w, 'farm');
  const ctx = ctxOf([first, second]), trainOne = () => { for (const a of cardActions(w, 0, ctx, 'train:footman')) assert.equal(applyAction(w, 0, a), true); };
  trainOne(); trainOne(); trainOne();
  assert.deepEqual([first.queue!.length, second.queue!.length], [2, 1]);
  assert.deepEqual(cardActions(w, 0, ctx, 'cancelTrain'), [{ type: 'cancelTrain', building: first.id, index: 1 }]);
  assert.deepEqual(cardActions(w, 0, ctx, 'regiment').map(a => a.type), ['buildingRegiment', 'buildingRegiment']);
  assert.equal(cardActions(w, 0, ctx, 'rallyPoint', { point: startOf(w) }).length, 2);
});

test('an enemy\'s or an unseen Unit in the selection gives nothing', () => {
  const w = kingdom(), theirs = own(w, 'builder', 1)[0];
  const hud = buildHud(w, 0, { ids: new Set([theirs.id, 99999]) });
  assert.equal(hud.card.kind, 'none');
  assert.deepEqual(hud.card.slots, []);
  assert.equal(hud.card.pages, undefined);
  assert.equal(hud.selection.title, '');
});

test('the HUD data: builders, troops, a builder\'s job and a building\'s state', () => {
  const { w, keep, builder } = base(), at = startOf(w);
  let hud = buildHud(w, 0, ctxOf([builder]));
  assert.deepEqual(hud.builders, { total: 1, idle: 1, limit: 30, idleIds: [builder.id] });
  assert.deepEqual(hud.troops, { have: 0, cap: hud.troopCap });
  assert.equal(hud.selection.unit!.job, undefined);
  const id = w.nextId;
  assert.equal(applyAction(w, 0, { type: 'build', building: 'farm', point: spot(w, 'farm', at), ids: [builder.id] }), true);
  const farm = w.units.find(u => u.id === id)!;
  hud = buildHud(w, 0, ctxOf([builder]));
  assert.deepEqual(hud.selection.unit!.job, { id, name: 'Farm', task: 'build' });
  assert.deepEqual(hud.builders!.idleIds, []);
  assert.deepEqual(buildHud(w, 0, ctxOf([farm])).selection.unit!.building, { state: 'building', needs: ['a finished Keep'], workers: 1 });
  for (let i = 0; i < 2000 && !builder.working; i++) step(w, 0.05);
  const working = buildHud(w, 0, ctxOf([farm])).selection.unit!.building!;
  assert.ok(working.secondsLeft! > 0 && working.secondsLeft! <= 20, JSON.stringify(working));
  assert.deepEqual(buildHud(w, 0, ctxOf([keep])).selection.unit!.building, { state: 'ready', needs: [], workers: 0 });
});

class FakeSocket extends EventEmitter {
  readyState: number = WebSocket.OPEN; bufferedAmount = 0; readonly received: ServerMessage[] = [];
  send(text: string) { this.received.push(JSON.parse(text)); }
  close() { this.readyState = WebSocket.CLOSED; }
}

test('over the server: a builder\'s card, a preview, a build and its site, then training in the Barracks', () => {
  let wall = 0;
  const manager = new RoomManager({ clock: () => wall }), host = new FakeSocket();
  manager.attach(host as unknown as WebSocket);
  const send = (message: object) => host.emit('message', Buffer.from(JSON.stringify(message)), false);
  try {
    const settings = { ...defaultSettings(), mode: 'kingdom' as const };
    settings.slots[2].controller = 'closed'; settings.slots[3].controller = 'closed';
    send({ type: 'create', version: PROTOCOL_VERSION, name: 'Host', settings });
    send({ type: 'start' });
    const room: Room = [...manager.rooms.values()][0], w = room.world!;
    clearInterval(room.tickTimer); w.aiEnabled = false;
    lit(w); rich(w, 1);
    const tick = (ms = 50) => { wall += ms; manager['tickRoom'](room); };
    const hud = (): Hud => ([...host.received].reverse().find(m => 'hud' in m && m.hud) as { hud: Hud }).hud;
    const last = <T extends ServerMessage['type']>(type: T) => [...host.received].reverse().find(m => m.type === type) as Extract<ServerMessage, { type: T }>;
    const select = (...units: Unit[]) => { send({ type: 'selection', ids: units.map(u => u.id) }); tick(); };
    let sequence = 0;
    const press = (id: string, extra: object = {}) => { send({ type: 'card', id, sequence: ++sequence, ...extra }); tick(); return last('actionResult').accepted; };
    const builder = own(w, 'builder')[0];
    select(builder);
    assert.equal(hud().card.kind, 'builder');
    const slot = (id: string): HudSlot => [...hud().card.slots, ...(hud().card.pages ?? []).flatMap(p => p.slots)].find(s => s.id === id)!;
    assert.equal(slot('build:keep'), undefined);
    assert.equal(slot('build:farm').enabled, true);
    assert.equal(slot('build:farm').place!.building, 'farm');
    assert.equal(slot('page:economy').clientOnly, true);
    send({ type: 'action', action: { type: 'build', building: 'keep', point: { x: 60, z: 60 } }, sequence: ++sequence }); tick();
    assert.deepEqual([last('error').code, last('error').reason, last('error').message], ['action-refused', 'have-keep', 'You already have a Keep']);
    const point = spot(w, 'barracks'), action = { type: 'build', building: 'barracks', point, ids: [builder.id] };
    wall += 100;
    send({ type: 'preview', n: 7, action });
    const preview = last('preview');
    assert.deepEqual([preview.n, preview.ok, preview.price, preview.boxes.length, preview.boxes[0].kind], [7, true, w.balance.kingdom.buildings.barracks.cost, 1, 'barracks']);
    assert.equal(own(w, 'barracks').length, 0, 'a preview builds nothing');
    send({ type: 'action', action, sequence: ++sequence }); tick();
    assert.equal(last('actionResult').accepted, true);
    const keep = own(w, 'base')[0], barracks = own(w, 'barracks')[0];
    select(barracks);
    assert.equal(hud().card.kind, 'site');
    assert.equal(hud().selection.unit!.building!.state, 'building');
    delete barracks.build; barracks.hp = barracks.maxHp;
    select(); select(barracks);
    assert.equal(hud().card.kind, 'building:barracks');
    assert.equal(press('train:footman'), true);
    assert.deepEqual(barracks.queue, ['footman']);
    // Demolish: the second press, and not after its time.
    const farm = put(w, 'farm');
    select(farm);
    assert.equal(press('demolish'), true);
    assert.equal(slot('demolish').label, 'Press again to demolish');
    tick(3100);
    w.players[0].gold += 1; tick();
    assert.equal(slot('demolish').label, 'Demolish');
    assert.equal(press('demolish'), true);
    assert.ok(w.units.includes(farm), 'armed again, not taken down');
    select(barracks); select(farm);
    assert.equal(press('demolish'), true);
    assert.equal(press('demolish'), true);
    assert.ok(!w.units.includes(farm));
    // A refused Kingdom action says why and, where it can, where.
    send({ type: 'action', action: { type: 'gate', action: 'lock', gate: barracks.id }, sequence: ++sequence });
    assert.deepEqual([last('error').reason, last('error').message], ['not-yours', 'That is not a Gate of yours']);
    send({ type: 'action', action: { type: 'buildWall', from: keep, to: { x: keep.x + 10, z: keep.z } }, sequence: ++sequence });
    assert.equal(last('error').code, 'action-refused');
    assert.ok(last('error').at, 'where');
  } finally { manager.close(); }
});

test('a Kingdom disabled slot carries the reason code', () => {
  const w = kingdom(), ctx = ctxOf([own(w, 'builder')[0]]);
  assert.deepEqual(slotOf(w, ctx, 'build:market').refusal, { reason: 'needs-tier', message: 'Needs a Tier 2 Keep' });
});

test('a builder on his way to look at unseen ground has a job, is not idle, and his id cancels it', () => {
  const w = kingdom(); rich(w); step(w, 0.05);
  put(w, 'keep'); step(w, 0.05);
  const builder = own(w, 'builder')[0], at = startOf(w);
  let point: { x: number; z: number } | undefined;
  for (let ring = 60; ring < 200 && !point; ring += 10) for (let i = 0; i < 24 && !point; i++) {
    const p = { x: at.x + ring * Math.cos(i * Math.PI / 12), z: at.z + ring * Math.sin(i * Math.PI / 12) };
    if (previewAction(w, 0, { type: 'build', building: 'farm', point: p }).unseen) point = p;
  }
  assert.ok(point, 'some ground is out of sight');
  assert.equal(applyAction(w, 0, { type: 'build', building: 'farm', point, ids: [builder.id] }), true);
  const hud = buildHud(w, 0, ctxOf([builder]));
  assert.deepEqual(hud.selection.unit!.job, { id: builder.id, name: 'Farm', task: 'look' });
  assert.deepEqual(hud.builders!.idleIds, []);
  assert.equal(actionRefusal(w, 0, { type: 'cancelBuild', id: builder.id }), null);
  assert.equal(applyAction(w, 0, { type: 'cancelBuild', id: builder.id }), true);
  assert.equal(builder.plan, undefined);
  assert.equal(actionRefusal(w, 0, { type: 'cancelBuild', id: builder.id })!.reason, 'not-building');
});
