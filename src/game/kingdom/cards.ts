import { skillDescription, type ItemBonuses } from '../balance';
import { ITEMS, consumablePrice, itemPrice, tomePrice, type ConsumableId, type ItemId } from '../items';
import { shopTomeDefinitions, type ShopTomeId } from '../abilities';
import { merchantSpot } from './shop';
import {
  GRID_KEYS, actionRefusal, distance, unitFootprint, type ActionRefusal, type CardContext, type CardKind, type CardInvocation, type CommandSlot,
  type GameAction, type GridKey, type TradeGood, type Unit, type World,
} from '../core';
import { hasUnitFlag, heroBonuses, isBuilderKind, isStructureUnit, isTroopDefinition, isWorkerKind, unitDefinition, type Kind } from '../units';
import { buildingDefinition, isFinished, kingdomBuildings, type BuildingDefinition } from './buildings';
import { buildingPrice, buildersFor } from './build';
import { defenceDefinition, isGate, isTower, isWall, takesMen, type Material } from './defences';
import { canGarrison } from '../structures';
import { summonable } from '../combat';
import { withKnownUnits } from './knowledge';
import { NEEDS } from './tiers';
import { isMarket, tradeInfo } from './trade';
import { isFootTroop, kegCostRefusal } from './keg';
import { shareLeft } from './trees';
import { fleetOf, resourceMadeBy } from './goods';
import { branchesOf, buildingLevel, levelSpec, seatBranch, upgradeRefusal } from './levels';
import { branchKind, musterRegimentOf, trainingPrice } from './training';
import { freePlaces, isIdle, maxWorkers, workersOf } from './workers';

/**
 * What a player of Kingdom mode can press (ADR 0016): the command cards of builders, buildings, defences and sites, and the Escort
 * slot of troops and the hero. A slot holds no rule: its reason is what `actionRefusal` says of the action it would send.
 */

/** How the client places a building from a `place` slot: it shows a turned ghost and sends `build`. */
export interface Placement { building: string; material?: Material; halfWidth: number; halfDepth: number; snap?: 'deposit' | 'wall'; resource?: string }
/** A `line` slot: the client lets a line be dragged and sends `buildWall`. */
export interface LinePlacement { material: Material; pieceLength: number }

/** The data of a Kingdom slot's command. */
export interface KingdomCommand {
  type: 'kingdom';
  id: string;
  /** What a plain press sends. */
  actions?: GameAction[];
  /** With a ground `point`: the building placed there (square to the Map), by the listed builders. */
  build?: { building: string; material?: Material; ids: number[] };
  /** With a ground `point`: the Rally Point of each of these buildings. */
  rally?: number[];
  /** With a `target`: these builders work on it, or these troops escort it. */
  work?: number[];
  escort?: { ids: number[]; regiments: number[] };
  /** With a `target`: these archers and musketeers man it. */
  man?: number[];
  /** With a `target`, one of the seat's troops: his Regiment escorts the Caravan of this Market. */
  convoy?: number;
  /** With a `target`, one of the seat's troops: his Regiment gets a Powder keg from this Gunsmith. */
  keg?: number;
  /** With a `target`, an enemy Gate: these Regiments, which carry kegs, blow it open. */
  blow?: number[];
  /** Acts only on a second press (`CardContext.armed`). */
  confirm?: true;
}

export interface CardPage { id: string; title: string; slots: CommandSlot[] }

/** The actions a press of a Kingdom slot sends; empty when it needs a point or a target that was not given. */
export function kingdomPressActions(command: KingdomCommand, invocation: CardInvocation): GameAction[] {
  const { point, target } = invocation;
  if (command.build) return point ? [{ type: 'build', point, ...command.build }] : [];
  if (command.rally) return point ? command.rally.map(source => ({ type: 'rallyPoint', source, point })) : [];
  if (command.work) return target !== undefined ? [{ type: 'work', ids: command.work, target }] : [];
  if (command.escort) return target !== undefined ? [{ type: 'order', order: 'follow', ...command.escort, target }] : [];
  if (command.man) return target !== undefined ? command.man.map(unit => ({ type: 'garrison', unit, tower: target })) : [];
  if (command.convoy !== undefined) return target !== undefined ? [{ type: 'order', order: 'follow', ids: [target], target: command.convoy }] : [];
  if (command.keg !== undefined) return target !== undefined ? [{ type: 'buyKeg', building: command.keg, unit: target }] : [];
  if (command.blow) return target !== undefined ? command.blow.map(regiment => ({ type: 'blowGate', regiment, gate: target })) : [];
  return command.actions ?? [];
}

/** The selected own living Units, in the order the player's client named them. */
function selected(w: World, team: number, ctx: CardContext): Unit[] {
  const own = new Map(w.units.filter(u => u.team === team && u.hp > 0).map(u => [u.id, u]));
  return [...ctx.ids].flatMap(id => own.get(id) ?? []);
}

const definitionOfKind = (kind: string) => kingdomBuildings().find(entry => entry.kind === kind);

/** The card kind one building is selected as. */
function buildingKind(unit: Unit): CardKind {
  if (!isFinished(unit)) return 'site';
  if (hasUnitFlag(unit.kind, 'keep')) return 'keep';
  if (isWall(unit)) return 'wall';
  if (isGate(unit)) return 'gate';
  if (isTower(unit)) return 'tower';
  const definition = definitionOfKind(unit.kind);
  return definition ? `building:${definition.id}` : 'none';
}

/** A mixed selection shows the first of: hero, troops, builder, building (the first selected), Cart or Caravan. */
export function kingdomCardKind(w: World, team: number, ctx: CardContext): CardKind {
  if (!w.players[team] || w.players[team].eliminated) return 'none';
  const units = selected(w, team, ctx);
  if (units.some(u => hasUnitFlag(u.kind, 'hero'))) return 'hero';
  if (units.some(u => isTroopDefinition(u.kind)) || ctx.regiments?.length) return 'troops';
  if (units.some(u => isBuilderKind(u.kind))) return 'builder';
  const building = units.find(u => isStructureUnit(u.kind));
  if (building) return buildingKind(building);
  return units.some(u => isWorkerKind(u.kind)) ? 'worker' : 'none';
}

type Extra = Partial<CommandSlot>;
const make = (key: GridKey, command: KingdomCommand, label: string, icon: string, extra: Extra = {}): CommandSlot => ({ key, command, label, icon, ...extra });
const refused = (refusal: ActionRefusal | null | undefined): Extra => refusal ? { reason: refusal.message, refusal } : {};
const reasonFor = (w: World, team: number, action: GameAction): Extra => refused(actionRefusal(w, team, action));

interface Price { gold: number; wood: number; ore: number }
const priceText = (c: Price) => `${c.gold}g / ${c.wood}w / ${c.ore}o`;
/** Far off every Map: a `build` there passes every check of the seat and its stock and is then refused `off-map`. */
const NOWHERE = { x: 1e9, z: 1e9 };

/** Why `building` cannot be placed anywhere now; null when only the place can still be wrong. */
function anywhereRefusal(w: World, team: number, building: string, material?: Material): ActionRefusal | null {
  const found = actionRefusal(w, team, { type: 'build', building, point: NOWHERE, material });
  return found?.reason === 'off-map' ? null : found;
}

/** The same for a wall line, whose price goes by its length: the shortest one must be affordable. */
function lineRefusal(w: World, team: number, material: Material): ActionRefusal | null {
  const found = actionRefusal(w, team, { type: 'buildWall', from: NOWHERE, to: { x: NOWHERE.x + w.balance.kingdom.walls.pieceLength, z: NOWHERE.z }, material });
  if (found && found.reason !== 'off-map') return found;
  const { price } = w.balance.kingdom.walls[material], least = w.balance.kingdom.walls.minLength, player = w.players[team];
  const cost = { gold: price.gold * least, wood: price.wood * least, ore: price.ore * least };
  return player.gold < cost.gold || player.wood < cost.wood || player.ore < cost.ore
    ? { reason: 'cost', message: `Need ${Math.ceil(cost.gold)} gold, ${Math.ceil(cost.wood)} wood and ${Math.ceil(cost.ore)} ore` } : null;
}

const nameOf = (kind: string) => unitDefinition(kind).hud.name;
const roleOf = (kind: string) => unitDefinition(kind).hud.kingdomRole ?? unitDefinition(kind).hud.role;

/** What a building needs, in words, for its tooltip and the selection panel. */
export function buildingNeeds(definition: BuildingDefinition): string[] {
  const out: string[] = [];
  if (!definition.unique) out.push('a finished Keep');
  if (definition.needs) out.push(`a finished ${nameOf(buildingDefinition(definition.needs)!.kind)}`);
  if (definition.tier) out.push(`a Tier ${definition.tier} Keep`);
  if (definition.woods) out.push('trees near it');
  if (definition.deposit) out.push(`a free ${definition.deposit === 'ore' ? 'ore' : 'gold'} Deposit`);
  return out;
}

function buildingSlot(w: World, team: number, key: GridKey, definition: BuildingDefinition, builders: number[]): CommandSlot {
  const price = buildingPrice(w, team, definition), cost = { ...price, wood: Math.floor(price.wood) };
  const needs = buildingNeeds(definition), footprint = unitDefinition(definition.kind).footprint!;
  const place: Placement = { building: definition.id, halfWidth: footprint.halfWidth, halfDepth: footprint.halfDepth, ...definition.deposit && { snap: 'deposit' as const, resource: definition.deposit } };
  const description = [roleOf(definition.kind), `Needs ${needs.join(', ')}.`, definition.limit ? `At most ${definition.limit}.` : ''].filter(Boolean).join(' ');
  return make(key, { type: 'kingdom', id: `build:${definition.id}`, build: { building: definition.id, ids: builders } }, nameOf(definition.kind), `building:${definition.id}`,
    { detail: priceText(cost), description, place, ...refused(anywhereRefusal(w, team, definition.id)) });
}

function defenceSlot(w: World, team: number, key: GridKey, role: 'wall' | 'gate' | 'tower', material: Material, builders: number[]): CommandSlot {
  const rules = w.balance.kingdom, kind = defenceDefinition(role, material)!.kind, id = `build:${role}:${material}`;
  const needs = material === 'stone' ? `Needs a finished Keep of Tier ${rules.walls.stoneTier}.` : 'Needs a finished Keep.';
  const command: KingdomCommand = { type: 'kingdom', id, ...role === 'wall' ? {} : { build: { building: role, material, ids: builders } } };
  const extra: Extra = { description: `${roleOf(kind)} ${needs}` };
  if (role === 'wall') {
    Object.assign(extra, { detail: `${priceText(rules.walls[material].price)} per m`, line: { material, pieceLength: rules.walls.pieceLength }, ...refused(lineRefusal(w, team, material)) });
  } else {
    const gate = role === 'gate', half = (gate ? rules.gates.width : rules.towers.size) / 2;
    Object.assign(extra, {
      detail: priceText((gate ? rules.gates : rules.towers)[material].cost),
      place: { building: role, material, halfWidth: half, halfDepth: gate ? rules.walls.thickness / 2 : half, snap: 'wall' as const },
      ...refused(anywhereRefusal(w, team, role, material)),
    });
  }
  return make(key, command, nameOf(kind), `building:${role}:${material}`, extra);
}

const PAGES: { id: string; key: GridKey; title: string; description: string; buildings: string[] }[] = [
  { id: 'economy', key: 'a', title: 'Economy', description: 'Food, goods and trade.', buildings: ['farm', 'lumbermill', 'goldmine', 'quarry', 'market'] },
  { id: 'military', key: 's', title: 'Military', description: 'Buildings that train troops, and the Workshop.', buildings: ['barracks', 'archeryrange', 'gunsmith', 'stables', 'siegeworkshop', 'workshop'] },
];
const DEFENCES = { id: 'defences', key: 'd' as GridKey, title: 'Defences', description: 'Walls, Gates and Towers.' };

function builderCard(w: World, team: number, ctx: CardContext): CommandSlot[] {
  const builders = selected(w, team, ctx).filter(u => isBuilderKind(u.kind)).map(u => u.id);
  const page = (entry: { id: string; key: GridKey; title: string; description: string }): CommandSlot =>
    openPage(entry.key, entry.id, entry.title, `page:${entry.id}`, entry.description);
  return [
    { key: 'q', command: { type: 'move' }, label: 'Move', description: 'Click the ground to walk there. He drops his job.' },
    { key: 'w', command: { type: 'stop' }, label: 'Stop', description: 'Halt where he stands. He drops his job.' },
    make('e', { type: 'kingdom', id: 'repair', work: builders }, 'Repair or help build', 'command:work', { needsTarget: true, description: 'Click a building of your own or an ally\'s: an unfinished one is built, a damaged one repaired, and a mine, quarry, mill or Farm of your own is worked at.' }),
    ...[...PAGES, DEFENCES].map(page),
  ];
}

const PERCENT = (n: number) => `${Math.round(n * 100)}%`;
/** Whole numbers, and a tenth for the small ones: what gear adds to a Kingdom hero is a share of the Classic amount. */
const rounded = (n: number) => n < 10 ? Math.round(n * 10) / 10 : Math.round(n);
const BONUS_TEXT: [keyof ItemBonuses, (n: number) => string][] = [
  ['melee', n => `+${rounded(n)} melee damage`], ['ranged', n => `+${rounded(n)} ranged damage`], ['range', n => `+${n} m range`], ['hp', n => `+${rounded(n)} health`],
  ['mitigation', n => `${PERCENT(n)} less damage taken`], ['speed', n => `+${PERCENT(n)} speed`], ['mana', n => `+${n} mana`],
  ['manaRegen', n => `+${n} mana a second`], ['hpRegen', n => `+${rounded(n)} health a second`],
];
/** What an item adds to this World's hero. */
const bonusText = (w: World, item: ItemId) => {
  const bonuses: ItemBonuses = heroBonuses(w, w.balance.items[item].bonuses);
  return BONUS_TEXT.flatMap(([key, text]) => bonuses[key] ? [text(bonuses[key])] : []).join(', ');
};

/** The icons of gear: ones the client has for what the gear helps with. */
const GEAR_ICONS = { melee: 'ability:martial', ranged: 'troop:archer', armor: 'ability:resilience', boots: 'ability:wind', charm: 'resource:mana' } as const;

const SHOP_PAGES: { id: string; key: GridKey; title: string; icon: string; description: string }[] = [
  { id: 'weapons', key: 'a', title: 'Weapons', icon: GEAR_ICONS.melee, description: 'Swords and bows for your hero.' },
  { id: 'armour', key: 's', title: 'Armour and boots', icon: GEAR_ICONS.armor, description: 'What keeps your hero alive, and what makes him quicker.' },
  { id: 'charms', key: 'd', title: 'Charms and tomes', icon: GEAR_ICONS.charm, description: 'Mana charms, and tomes that teach your hero an ability.' },
  { id: 'sell', key: 'f', title: 'Sell', icon: 'resource:gold', description: 'Sell gear you own.' },
];
const WARES: Record<string, ItemId[]> = {
  weapons: ['sword', 'captainblade', 'kingsblade', 'bow', 'dragonbow'],
  armour: ['armor', 'runicarmor', 'bulwark', 'boots'],
  charms: ['amulet', 'archmage'],
};

const openPage = (key: GridKey, id: string, title: string, icon: string, description: string): CommandSlot =>
  make(key, { type: 'kingdom', id: `page:${id}` }, title, icon, { description, clientOnly: true });

/** A slot that trades with the merchant: its reason is the rules' own for its action. */
function tradeSlot(w: World, team: number, key: GridKey, id: string, action: GameAction, label: string, icon: string, extra: Extra): CommandSlot {
  return make(key, { type: 'kingdom', id, actions: [action] }, label, icon, { ...extra, ...reasonFor(w, team, action) });
}

function gearSlot(w: World, team: number, key: GridKey, item: ItemId): CommandSlot {
  const { slot } = ITEMS[item];
  return tradeSlot(w, team, key, `buy:${item}`, { type: 'buy', item }, ITEMS[item].name, GEAR_ICONS[slot],
    { detail: `${itemPrice(w, item)} gold`, description: `${bonusText(w, item)} for your hero. Put on at once if the ${slot} slot is empty or holds something cheaper.` });
}

function drinkSlot(w: World, team: number, key: GridKey, item: ConsumableId): CommandSlot {
  const healing = item === 'healing';
  return tradeSlot(w, team, key, `consumable:${item}`, { type: 'consumable', item }, healing ? 'Healing draught' : 'Mana draught', healing ? 'support:resupply' : 'resource:mana', {
    detail: `${consumablePrice(item, w.balance)} gold`,
    description: `Drunk at once: gives your hero back ${PERCENT(healing ? w.balance.potion.heal : w.balance.tuning.items.manaPotionRestoreFraction)} of his ${healing ? 'health' : 'mana'}.`,
  });
}

function tomeSlot(w: World, team: number, key: GridKey, item: ShopTomeId, name: string): CommandSlot {
  return tradeSlot(w, team, key, `consumable:${item}`, { type: 'consumable', item }, name, `ability:${item}`,
    { detail: `${tomePrice(w, item)} gold`, description: `Teaches the ability at once, for good, without a skill point. ${skillDescription(item, w.balance)}` });
}

/** The merchant page of the hero's card and its pages: they can be read anywhere and traded with only at the merchant. */
function merchantPages(w: World, team: number, ctx: CardContext): CardPage[] {
  const hero = selected(w, team, ctx).find(u => hasUnitFlag(u.kind, 'hero'))!, p = w.players[team];
  const go: GameAction = { type: 'order', order: 'move', ids: [hero.id], point: merchantSpot(w, team, hero) };
  const front: CommandSlot[] = [
    make('q', { type: 'kingdom', id: 'merchant:go', actions: [go] }, 'Go to the merchant', 'command:move', { description: 'Your hero walks to the merchant. Nobody can be hurt on his ground.' }),
    drinkSlot(w, team, 'w', 'healing'),
    drinkSlot(w, team, 'e', 'mana'),
    ...SHOP_PAGES.map(page => openPage(page.key, page.id, page.title, page.icon, page.description)),
  ];
  const tomes = shopTomeDefinitions();
  return [
    { id: 'merchant', title: 'Merchant', slots: front },
    ...SHOP_PAGES.map(({ id, title }) => {
      const wares = WARES[id]?.map((item, i) => gearSlot(w, team, GRID_KEYS[i], item));
      const slots = id === 'charms' ? [...wares!, ...tomes.map((tome, i) => tomeSlot(w, team, GRID_KEYS[wares!.length + i], tome.id as ShopTomeId, tome.shopTome.name))]
        // Twelve cells, the last for Back: there are eleven pieces of gear.
        : wares ?? (Object.keys(ITEMS) as ItemId[]).filter(item => p.items[item]).map((item, i) =>
          tradeSlot(w, team, GRID_KEYS[i], `sell:${item}`, { type: 'sell', item }, `Sell ${ITEMS[item].name}`, GEAR_ICONS[ITEMS[item].slot],
            { detail: `${w.balance.items[item].sell} gold`, description: `${bonusText(w, item)}. The merchant buys it back.`, ...p.equipment[ITEMS[item].slot] === item && { active: true } }));
      return { id, title, slots };
    }),
  ];
}

/** The keys the two Summon slots take, the first that is free for each. */
const SUMMON_KEYS = ['z', 'x', 'f', 'd', 's', 'a', 'c'] as const;
const SUMMON = 'walk without fighting to where your hero stands now, then fight what is there and stay. They do not follow him.';
/** The Regiments with living troops, for the Summon Regiment page. */
const regimentsWithTroops = (w: World, team: number) => w.regiments.filter(r => r.team === team && w.units.some(u => u.team === team && u.hp > 0 && u.regiment === r.index && isTroopDefinition(u.kind)));

/** The hero's card with Summon all and the slot that opens the Summon Regiment page. */
function withSummon(w: World, team: number, slots: CommandSlot[]): CommandSlot[] {
  const free = () => SUMMON_KEYS.find(k => !slots.some(slot => slot.key === k));
  const all = free();
  if (all) slots = [...slots, make(all, { type: 'kingdom', id: 'summon:all', actions: [{ type: 'summon' }] }, 'Summon all', 'command:summon', {
    description: `All your Regiments ${SUMMON} Garrisons and Caravan escorts stay.`, ...reasonFor(w, team, { type: 'summon' }),
  })];
  const one = free();
  // Open while any Regiment has troops: a Caravan escort can be called by name.
  if (one) slots = [...slots, { ...openPage(one, 'summon', 'Summon Regiment', 'command:regiment', 'Choose one Regiment to call to your hero.'),
    ...regimentsWithTroops(w, team).length ? {} : refused({ reason: 'no-troops', message: 'You have no troops to summon' }) }];
  return slots;
}

function summonPage(w: World, team: number): CardPage {
  return { id: 'summon', title: 'Summon Regiment', slots: regimentsWithTroops(w, team).map(r => {
    const count = summonable(w, team, r.index).length;
    return make(GRID_KEYS[r.index], { type: 'kingdom', id: `summon:${r.index}`, actions: [{ type: 'summon', regiment: r.index }] }, `Regiment ${r.index + 1}`, 'command:regiment',
      { detail: `${count} troops`, description: `They ${SUMMON}`, ...reasonFor(w, team, { type: 'summon', regiment: r.index }) });
  }) };
}

/** The building pages of the builder card (every building is on one of them, once), or the merchant and Summon pages of the hero's. */
export function kingdomPages(w: World, team: number, ctx: CardContext): CardPage[] {
  const kind = kingdomCardKind(w, team, ctx);
  if (kind === 'hero') return [...merchantPages(w, team, ctx), summonPage(w, team)];
  return kind === 'builder' ? withKnownUnits(w, team, () => builderPages(w, team, ctx)) : [];
}
function builderPages(w: World, team: number, ctx: CardContext): CardPage[] {
  const builders = selected(w, team, ctx).filter(u => isBuilderKind(u.kind)).map(u => u.id);
  const defences = (['wall', 'gate', 'tower'] as const).flatMap(role => (['timber', 'stone'] as const).map(material => [role, material] as const));
  return [
    ...PAGES.map(({ id, title, buildings }) => ({ id, title, slots: buildings.map((building, i) => buildingSlot(w, team, GRID_KEYS[i], buildingDefinition(building)!, builders)) })),
    // Timber on the top row, stone below it.
    { id: DEFENCES.id, title: DEFENCES.title, slots: defences.map(([role, material], i) => defenceSlot(w, team, GRID_KEYS[material === 'timber' ? i / 2 : 4 + (i - 1) / 2], role, material, builders)) },
  ];
}

function demolishSlot(w: World, team: number, ctx: CardContext, buildings: Unit[]): CommandSlot {
  const armed = ctx.armed === 'demolish';
  return make('v', { type: 'kingdom', id: 'demolish', confirm: true, actions: buildings.map(b => ({ type: 'demolish', id: b.id })) },
    armed ? 'Press again to demolish' : 'Demolish', 'command:demolish', {
      description: `Take ${buildings.length > 1 ? 'them' : 'it'} down at once. Nothing is paid back but what it had queued${buildings.some(b => b.level !== undefined && b.upgrade) ? ' and the upgrade under way' : ''}. Press twice within ${w.balance.kingdom.cards.confirmSeconds} seconds.`,
      ...armed && { active: true }, ...reasonFor(w, team, { type: 'demolish', id: buildings[0].id }),
    });
}

const rallySlot = (key: GridKey, buildings: Unit[]): CommandSlot => make(key, { type: 'kingdom', id: 'rallyPoint', rally: buildings.map(b => b.id) }, 'Rally Point', 'command:rallyPoint',
  { needsPoint: true, description: `Click where new recruits shall go.${buildings.some(b => hasUnitFlag(b.kind, 'keep')) ? ' On a mine, quarry, mill or Farm of your own new builders go to work there.' : ''} Click the building itself to clear it.` });

/** The building of these whose queue is shortest (`sign` 1) or longest (-1); a finished one, the lowest id on a tie. */
const byQueue = (buildings: Unit[], sign: 1 | -1) => [...buildings].sort((a, b) => sign * ((a.queue?.length ?? 0) - (b.queue?.length ?? 0)) || a.id - b.id)[0];

/** How a card names a Branch (ADR 0018), says its role and, for level 3, the trait of its elite men. A Branch's id is its kind's. */
const BRANCH_TEXT: Record<string, { name: string; role: string; trait: string }> = {
  pikeman: { name: 'Pikeman', role: 'Long reach; stops a charge from any side; the answer to horsemen. Weak to arrows.', trait: 'The second row strikes over the first.' },
  swordsman: { name: 'Swordsman', role: 'Big shield: half damage from arrows and shot from the front; beats other foot; hacks timber Gates faster.', trait: 'Under Hold the shield covers all sides.' },
  longbowman: { name: 'Longbowman', role: "Half again the archer's reach; the best Garrison.", trait: 'Fire arrows: double damage to Rams and Catapults.' },
  crossbowman: { name: 'Crossbowman', role: 'Slow, heavy bolt; strong against knights and heroes.', trait: 'Pavise: half damage from arrows and shot.' },
  sharpshooter: { name: 'Sharpshooter', role: 'Very long reach, slow reload, one hard shot.', trait: 'Shots at a Garrison ignore its cover.' },
  grenadier: { name: 'Grenadier', role: 'Short throw, small area; strong against massed foot and buildings.', trait: 'Sets a Powder keg in half the time.' },
  lancer: { name: 'Lancer', role: 'Heavier and slower knight with a harder charge.', trait: 'Only Pikemen can brace against his charge.' },
  hussar: { name: 'Hussar', role: 'Fast, cheap, light; double damage to Carts, Caravans, Builders, Catapults and archers.', trait: 'Half again the plunder.' },
};
export const branchName = (branch: string): string => BRANCH_TEXT[branch]?.name ?? branch;
/** The trait of an elite man of this Branch's kind, as the HUD says it. */
export const eliteTrait = (branch: string): string => BRANCH_TEXT[branch]?.trait ?? '';

/**
 * Upgrade and, while one runs, Cancel upgrade, one building a press. Upgrade goes to one that can be upgraded now, else one that is
 * not upgrading, the lowest level first. While the seat's Branch of the type is open, the upgrade to level 2 is two slots, one for
 * each Branch.
 */
function levelSlots(w: World, team: number, buildings: Unit[], definition: BuildingDefinition): CommandSlot[] {
  // A building that lacks only the choice of a Branch can be upgraded now.
  const rank = (b: Unit) => { const why = upgradeRefusal(w, team, b.id)?.reason; return !why || why === 'needs-branch' ? 0 : b.upgrade ? 2 : 1; };
  const to = [...buildings].sort((a, b) => rank(a) - rank(b) || buildingLevel(a) - buildingLevel(b) || a.id - b.id)[0];
  const next = buildingLevel(to) + 1, spec = levelSpec(w, to, next);
  const chosen = seatBranch(w, team, definition.id)?.branch, branches = Object.entries(branchesOf(w, definition.id));
  const detail = spec && `${priceText(spec.cost)} · ${spec.time}s`, needs = `Needs a Tier ${next} Keep.`, idle = 'It trains nothing while it upgrades.';
  const action: GameAction = { type: 'upgradeBuilding', building: to.id };
  const slots = spec && next === 2 && !chosen && branches.length
    ? branches.map(([branch, { kind }], i) => {
      const choice: GameAction = { ...action, branch };
      return make((['s', 'd'] as const)[i], { type: 'kingdom', id: `upgradeBuilding:${branch}`, actions: [choice] }, `Upgrade: ${branchName(branch)}`, `troop:${kind}`, {
        detail, description: [BRANCH_TEXT[branch]?.role, `Elite at level 3: ${eliteTrait(branch)}`, needs, idle, 'The choice holds for the whole match.'].filter(Boolean).join(' '), ...reasonFor(w, team, choice),
      });
    })
    : [make('s', { type: 'kingdom', id: 'upgradeBuilding', actions: [action] }, spec ? `Upgrade to level ${next}` : 'Maximum level', 'command:upgradeBuilding', {
      ...spec && { detail, description: `${needs} Gives: ${!chosen ? definition.levels![next] : next === 2 ? branchName(chosen) : `elite ${branchName(chosen)}. ${eliteTrait(chosen).replace(/\.$/, '')}`}. ${idle}` },
      ...reasonFor(w, team, action),
    })];
  // The one with the most time left, which loses the least.
  const running = buildings.filter(b => b.upgrade).sort((a, b) => b.upgrade!.remaining - a.upgrade!.remaining || a.id - b.id)[0];
  if (running) {
    const action: GameAction = { type: 'cancelUpgrade', building: running.id };
    slots.push(make('f', { type: 'kingdom', id: 'cancelUpgrade', actions: [action] }, 'Cancel upgrade', 'command:cancelUpgrade', {
      detail: `${priceText(levelSpec(w, running, running.upgrade!.to)!.cost)} back`, description: 'Stop the upgrade, at full price back.', ...reasonFor(w, team, action),
    }));
  }
  return slots;
}

/** Where a recruit is ordered: the shortest queue among those that are not upgrading and have room, else the shortest of all. */
function trainingAt(w: World, buildings: Unit[]) {
  const open = buildings.filter(b => !b.upgrade && (b.queue?.length ?? 0) < w.balance.kingdom.troops.queue);
  return byQueue(open.length ? open : buildings, 1);
}

function trainSlot(w: World, team: number, key: GridKey, buildings: Unit[], kind: Kind): CommandSlot {
  const to = trainingAt(w, buildings), price = trainingPrice(w, team, kind);
  const action: GameAction = { type: 'train', building: to.id, kind };
  return make(key, { type: 'kingdom', id: `train:${kind}`, actions: [action] }, `Train ${nameOf(kind)}`, `troop:${kind}`,
    { detail: `${priceText({ ...price, gold: Math.floor(price.gold) })} · ${w.balance.kingdom.training[kind as 'footman'].time}s`, description: roleOf(kind).replace(/\{bonus:\w+\}/g, 'extra'), ...reasonFor(w, team, action) });
}

function keepCard(w: World, team: number, ctx: CardContext, keeps: Unit[]): CommandSlot[] {
  const tier = w.players[team].tier, next = w.balance.kingdom.tiers[(tier + 1) as unknown as keyof World['balance']['kingdom']['tiers']];
  const need = NEEDS[tier + 1];
  const needs = !need ? '' : 'building' in need ? ` Needs a finished ${nameOf(buildingDefinition(need.building)!.kind)}.` : ` Needs ${need.count} finished Tier ${need.ofTier} buildings.`;
  return [
    { key: 'q', command: { type: 'upgradeKeep' }, label: next ? 'Upgrade Keep' : 'Maximum level', ...next && { detail: `${priceText(next.cost)} · ${next.time}s` },
      description: `Advance the keep: opens technology, raises the hero level cap by ${w.balance.tuning.hero.levelsPerTier} and adds ${Math.round(w.balance.tuning.hero.unitStatsPerTier * 100)}% to troop stats.${needs}`,
      ...reasonFor(w, team, { type: 'upgradeKeep' }) },
    trainSlot(w, team, 'w', keeps, 'builder' as Kind),
    rallySlot('e', keeps),
    demolishSlot(w, team, ctx, keeps),
  ];
}

const SELL: [GridKey, TradeGood, string][] = [['q', 'wood', 'Sell wood'], ['w', 'ore', 'Sell ore'], ['e', 'off', 'Stop selling']];

/** The workers of a mine, quarry, mill or Farm: one is called from those who are idle, or let go to stand idle beside it. */
function workerSlots(w: World, team: number, producers: Unit[]): CommandSlot[] {
  const max = maxWorkers(w), to = producers.find(p => freePlaces(w, p) > 0) ?? producers[0];
  const idle = w.units.filter(u => u.team === team && u.hp > 0 && isBuilderKind(u.kind) && isIdle(w, u)).sort((a, b) => distance(a, to) - distance(b, to) || a.id - b.id)[0];
  const call: GameAction | undefined = idle && { type: 'work', ids: [idle.id], target: to.id };
  const workers = producers.map(p => workersOf(w, p)), all = workers.flat();
  // Whoever is still on his way goes first, then the last to have been trained.
  const last = [...all].sort((a, b) => Number(!!a.working) - Number(!!b.working) || b.id - a.id)[0];
  const send: GameAction | undefined = last && { type: 'order', ids: [last.id], order: 'hold' };
  const detail = `${all.length} of ${max * producers.length} workers`;
  const full = freePlaces(w, to) ? undefined : { reason: 'full', message: `${producers.length > 1 ? 'They have' : `That ${nameOf(to.kind)} has`} all ${producers.length > 1 ? 'their' : 'its'} workers` };
  return [
    make('q', { type: 'kingdom', id: 'callWorker', actions: call ? [call] : [] }, 'Call a worker', 'command:work', { detail,
      description: `Send the nearest idle builder to work here. It makes ${resourceMadeBy(to.kind) ?? 'food'} only for those at work, up to ${max}.`,
      ...full ? refused(full) : call ? reasonFor(w, team, call) : refused({ reason: 'no-builder', message: 'No builder is idle' }) }),
    make('w', { type: 'kingdom', id: 'sendWorker', actions: send ? [send] : [] }, 'Send a worker away', 'command:dismount', { detail,
      description: 'One of the workers stops and stands idle.', ...send ? reasonFor(w, team, send) : refused({ reason: 'no-workers', message: 'Nobody works here' }) }),
  ];
}

const CONVOY = 'They go with it on every trip, wait with it at home, and go on with the next one if it is lost.';
/** The Market's own card: troops are not selected with it, so the client asks for one of them. */
function convoySlot(w: World, team: number, market: Unit): CommandSlot {
  const troops = w.units.some(u => u.team === team && u.hp > 0 && isTroopDefinition(u.kind));
  return make('r', { type: 'kingdom', id: 'escortCaravan', convoy: market.id }, 'Escort this Caravan', 'command:escort', {
    needsTarget: true, description: `Click one of your troops: his Regiment guards the Caravan. ${CONVOY}`,
    ...troops ? reasonFor(w, team, { type: 'order', order: 'follow', ids: [], target: market.id }) : refused({ reason: 'no-troops', message: 'You have no troops' }),
  });
}

/** The Gunsmith's Powder keg: the client asks for one of the seat's troops. */
function kegSlot(w: World, team: number, gunsmith: Unit): CommandSlot {
  const { price, setSeconds } = w.balance.kingdom.keg;
  const troops = w.units.some(u => u.team === team && u.hp > 0 && isFootTroop(u.kind));
  return make('w', { type: 'kingdom', id: 'powderKeg', keg: gunsmith.id }, 'Powder keg', 'command:powderKeg', {
    detail: priceText(price), needsTarget: true,
    description: `Click one of your foot troops: one man of his Regiment fetches a keg here, and can then set it at an enemy Gate in ${setSeconds} seconds.`,
    ...refused(troops ? kegCostRefusal(w, team) : { reason: 'no-foot-troops', message: 'You have no foot troops' }),
  });
}

/** One more Cart, for the one of these producers whose store is fullest and that may still have one. */
function hireSlot(w: World, team: number, producers: Unit[]): CommandSlot {
  const rules = w.balance.kingdom.goods, open = producers.filter(p => fleetOf(w, p) < rules.cartLimit);
  const to = [...open.length ? open : producers].sort((a, b) => (b.store ?? 0) - (a.store ?? 0) || a.id - b.id)[0];
  const action: GameAction = { type: 'hireCart', building: to.id };
  return make('e', { type: 'kingdom', id: 'hireCart', actions: [action] }, 'Hire a Cart', 'command:hireCart', {
    detail: `${priceText(rules.cartPrice)} · ${fleetOf(w, to)} of ${rules.cartLimit}`,
    description: `One more Cart, which takes ${rules.load} ${resourceMadeBy(to.kind)} at a time to the Keep. When the store is full work stops: the farther the Keep, the more Carts it takes.`,
    ...reasonFor(w, team, action),
  });
}

function buildingCard(w: World, team: number, ctx: CardContext, definition: BuildingDefinition, buildings: Unit[]): CommandSlot[] {
  const demolish = demolishSlot(w, team, ctx, buildings), first = buildings[0];
  if (definition.trains) {
    const last = byQueue(buildings, -1), index = Math.max(0, (last.queue?.length ?? 0) - 1);
    const cancel: GameAction = { type: 'cancelTrain', building: last.id, index };
    const regiment = musterRegimentOf(first)!, next = (regiment + 1) % w.balance.rules.regimentCount;
    // The Branch's kind is ordered where the level for it is, if one of those selected has it.
    const kind = branchKind(w, team, definition.id), able = buildings.filter(b => buildingLevel(b) >= 2);
    return [
      ...definition.trains.map((entry, i) => trainSlot(w, team, GRID_KEYS[i], buildings, entry.kind)),
      ...kind ? [trainSlot(w, team, 'z', able.length ? able : buildings, kind)] : [],
      make('e', { type: 'kingdom', id: 'cancelTrain', actions: [cancel] }, 'Cancel last', 'command:cancelTrain', { description: 'Take the last recruit out of the queue, at full price back.', ...reasonFor(w, team, cancel) }),
      rallySlot('r', buildings),
      ...definition.id === 'gunsmith' ? [kegSlot(w, team, first)] : [],
      make('a', { type: 'kingdom', id: 'regiment', actions: buildings.map(b => ({ type: 'buildingRegiment', id: b.id, index: next })) }, 'Regiment', 'command:regiment',
        { detail: `Regiment ${regiment + 1}`, description: 'Cycle which Regiment the recruits join.', ...reasonFor(w, team, { type: 'buildingRegiment', id: first.id, index: next }) }),
      ...definition.levels ? levelSlots(w, team, buildings, definition) : [],
      demolish,
    ];
  }
  if (definition.workplace) return [...workerSlots(w, team, buildings), ...definition.makes ? [hireSlot(w, team, buildings)] : [], demolish];
  if (definition.trades) {
    const trade = tradeInfo(w, first).trade!;
    return [
      ...SELL.map(([key, sell, label]) => make(key, { type: 'kingdom', id: `trade:${sell}`, actions: buildings.map(b => ({ type: 'trade', building: b.id, sell })) }, label, `command:trade:${sell}`, {
        ...sell !== 'off' && { detail: `${trade.gold[sell]} gold a load` },
        description: sell === 'off' ? 'The Caravan loads nothing more.' : `The Caravan takes ${trade.load} ${sell} at a time to the merchant and brings the gold home. A farther Market earns more.`,
        ...buildings.every(b => (tradeInfo(w, b).trade?.sell) === sell) && { active: true }, ...reasonFor(w, team, { type: 'trade', building: first.id, sell }),
      })),
      convoySlot(w, team, first),
      demolish,
    ];
  }
  if (definition.id === 'workshop') return [
    { key: 'q', command: { type: 'panel', panel: 'workshop' }, label: 'Recipes', detail: 'Craft gear', description: 'Open workshop recipes and army supplies.' },
    demolish,
  ];
  return [demolish];
}

function siteCard(w: World, team: number, sites: Unit[]): CommandSlot[] {
  const paid = { gold: 0, wood: 0, ore: 0 };
  for (const site of sites) {
    const left = shareLeft(site.build!);
    paid.gold += site.build!.paid.gold * left; paid.wood += site.build!.paid.wood * left; paid.ore += site.build!.paid.ore * left;
  }
  const site = sites[0], free = buildersFor(w, team, undefined, u => distance(u, site)).map(u => u.id);
  const call: GameAction = { type: 'work', ids: free, target: site.id, called: true };
  return [
    make('q', { type: 'kingdom', id: 'cancelBuild', actions: sites.map(s => ({ type: 'cancelBuild', id: s.id })) }, 'Cancel', 'command:cancelBuild',
      { detail: `${priceText({ gold: Math.floor(paid.gold), wood: Math.floor(paid.wood), ore: Math.floor(paid.ore) })} back`, description: 'Take the unfinished building away. The share not built is paid back.', ...reasonFor(w, team, { type: 'cancelBuild', id: site.id }) }),
    make('w', { type: 'kingdom', id: 'callBuilder', actions: free.length ? [call] : [] }, 'Call a builder', 'command:work',
      { description: 'Send the nearest free builder here, or with none free the nearest worker, who goes back afterwards.', ...free.length ? reasonFor(w, team, call) : refused({ reason: 'no-builder', message: 'No builder is free' }) }),
  ];
}

function wallCard(w: World, team: number, ctx: CardContext, pieces: Unit[]): CommandSlot[] {
  const piece = pieces[0], material = unitDefinition(piece.kind).material as Material;
  const replace = (key: GridKey, role: 'gate' | 'tower'): CommandSlot => {
    const kind = defenceDefinition(role, material)!.kind, rules = w.balance.kingdom;
    const action: GameAction = { type: 'build', building: role, material, point: { x: piece.x, z: piece.z }, yaw: unitFootprint(piece)!.yaw };
    return make(key, { type: 'kingdom', id: `replace:${role}`, actions: [action] }, `${nameOf(kind)} here`, `building:${role}:${material}`,
      { detail: priceText((role === 'gate' ? rules.gates : rules.towers)[material].cost), description: `Build a ${nameOf(kind)} on this wall. ${roleOf(kind)}`, ...reasonFor(w, team, action) });
  };
  const stone = pieces.filter(takesMen);
  return [{ ...demolishSlot(w, team, ctx, pieces), key: 'q' }, replace('w', 'gate'), replace('e', 'tower'), ...stone.length ? [letOutSlot(w, team, 'r', stone)] : []];
}

const MODES = [
  ['q', 'lock', 'locked', 'Lock', 'Shut for everyone, your own troops too.'],
  ['w', 'holdOpen', 'heldOpen', 'Hold open', 'Stays open for anyone, enemies included.'],
  ['e', 'auto', 'auto', 'Auto', 'Opens for your troops, workers, hero and allies as they come to it, and shuts behind them.'],
] as const;

/** Those on these walls, Towers or gatehouses come down. */
function letOutSlot(w: World, team: number, key: GridKey, buildings: Unit[]): CommandSlot {
  const ids = new Set(buildings.map(b => b.id)), men = w.units.filter(u => u.team === team && u.hp > 0 && u.garrison !== undefined && ids.has(u.garrison)), name = isGate(buildings[0]) ? 'gatehouse' : isWall(buildings[0]) ? 'wall' : 'Tower';
  return make(key, { type: 'kingdom', id: 'letOut', actions: men.map(u => ({ type: 'dismount', unit: u.id })) }, 'Let the men out', 'command:dismount',
    { detail: `${men.length} inside`, description: `Those on the ${name} come down on its inner side.`, ...men.length ? {} : refused({ reason: 'empty', message: `Nobody is on this ${name}` }) });
}

function gateCard(w: World, team: number, ctx: CardContext, gates: Unit[]): CommandSlot[] {
  // The reason shown is that of a Gate whose doors can be set, when one of them has.
  const records = gates.flatMap(gate => w.gates.find(g => g.id === gate.id) ?? []), asked = gates.find(g => !g.forced) ?? gates[0];
  return [
    ...MODES.map(([key, action, mode, label, description]) => make(key, { type: 'kingdom', id: `gate:${action}`, actions: gates.map(g => ({ type: 'gate', action, gate: g.id })) }, label, `command:gate:${action}`,
      { description, ...records.every(g => g.mode === mode) && { active: true }, ...reasonFor(w, team, { type: 'gate', action, gate: asked.id }) })),
    letOutSlot(w, team, 'r', gates),
    demolishSlot(w, team, ctx, gates),
  ];
}

function towerCard(w: World, team: number, ctx: CardContext, towers: Unit[]): CommandSlot[] {
  return [letOutSlot(w, team, 'q', towers), demolishSlot(w, team, ctx, towers)];
}

/** The card of every Kingdom selection but troops and the hero (`kingdomEscort`). */
export function kingdomSlots(w: World, team: number, ctx: CardContext, kind: CardKind): CommandSlot[] {
  return withKnownUnits(w, team, () => slotsOf(w, team, ctx, kind));
}
function slotsOf(w: World, team: number, ctx: CardContext, kind: CardKind): CommandSlot[] {
  if (kind === 'builder') return builderCard(w, team, ctx);
  if (kind === 'none' || kind === 'worker') return [];
  const buildings = selected(w, team, ctx).filter(u => isStructureUnit(u.kind) && buildingKind(u) === kind);
  if (!buildings.length) return [];
  if (kind === 'site') return siteCard(w, team, buildings);
  if (kind === 'keep') return keepCard(w, team, ctx, buildings);
  if (kind === 'wall') return wallCard(w, team, ctx, buildings);
  if (kind === 'gate') return gateCard(w, team, ctx, buildings);
  if (kind === 'tower') return towerCard(w, team, ctx, buildings);
  return buildingCard(w, team, ctx, definitionOfKind(buildings[0].kind)!, buildings);
}

/** The keys the Escort slot takes, the first that is free: `a` on the troop card, where the hero's card has it from the end. */
const ESCORT_KEYS = { troops: ['a'], hero: ['x', 'z', 'f', 'd', 's', 'a', 'c'] } as const;

/** The keys the Merchant slot takes, the first that is free: not `x`, which is Escort's, and `z` and `c` late, where the client puts its own. */
const MERCHANT_KEYS = ['f', 'd', 's', 'a', 'z', 'c', 'x'] as const;
function withMerchant(slots: CommandSlot[]): CommandSlot[] {
  const key = MERCHANT_KEYS.find(k => !slots.some(slot => slot.key === k));
  return key ? [...slots, openPage(key, 'merchant', 'Merchant', 'resource:gold', 'Weapons, armour, boots, charms, potions and tomes; sell gear.')] : slots;
}

/** The keys the Man the Tower slot takes, the first that is free. */
const MAN_KEYS = ['s', 'd', 'f', 'a', 'z', 'c', 'x'] as const;
/** The card with Man the Tower on it while archers or musketeers on the ground are selected and a key is free. */
function withMan(w: World, team: number, units: readonly Unit[], slots: CommandSlot[]): CommandSlot[] {
  const men = units.filter(u => canGarrison(u) && u.garrison === undefined).map(u => u.id), key = MAN_KEYS.find(k => !slots.some(slot => slot.key === k));
  if (!men.length || !key) return slots;
  const places = w.units.filter(u => u.team === team && u.hp > 0 && !u.build && takesMen(u)), label = places.some(isWall) ? 'Man the wall' : 'Man the Tower';
  const { towers, garrison } = w.balance.kingdom;
  return [...slots, make(key, { type: 'kingdom', id: 'man', man: men }, label, 'command:garrison', {
    needsTarget: true, description: `Click a stone wall, Tower or gatehouse of your own: the selected archers and musketeers go up, at most ${garrison.wallPlaces} on a wall piece and ${towers.capacity} on the others.`,
    ...places.length ? {} : refused({ reason: 'no-tower', message: 'You have no finished stone wall, Tower or gatehouse' }),
  })];
}

/** The keys the Blow open a Gate slot takes, the first that is free. */
const BLOW_KEYS = ['d', 'f', 'z', 'a', 's', 'c', 'x'] as const;
/** The card with Blow open a Gate on it while a selected Regiment carries a Powder keg and a key is free. */
function withBlow(w: World, team: number, regiments: readonly number[], slots: CommandSlot[]): CommandSlot[] {
  const carrying = [...new Set(w.units.filter(u => u.team === team && u.hp > 0 && u.keg === 'carried' && regiments.includes(u.regiment)).map(u => u.regiment))];
  const key = BLOW_KEYS.find(k => !slots.some(slot => slot.key === k));
  if (!carrying.length || !key) return slots;
  return [...slots, make(key, { type: 'kingdom', id: 'blowGate', blow: carrying }, 'Blow open a Gate', 'command:blowGate', {
    needsTarget: true, description: `Click an enemy Gate: the man with the Powder keg takes it there and needs ${w.balance.kingdom.keg.setSeconds} seconds to set it. The blast hurts everyone near, your own too.`,
  })];
}

/** The troop and hero cards with the Escort slot and, for shooters, Man the Tower; the hero's with Summon and the Merchant too. A classic card is returned as it is. */
export function kingdomEscort(w: World, team: number, ctx: CardContext, kind: 'troops' | 'hero', card: CommandSlot[]): CommandSlot[] {
  if (!w.kingdom) return card;
  const units = selected(w, team, ctx), troops = units.filter(u => isTroopDefinition(u.kind) && u.garrison === undefined);
  const regiments = [...new Set([...ctx.regiments ?? [], ...troops.map(u => u.regiment)])];
  const called = kind === 'hero' ? withSummon(w, team, card) : card;
  // With troops selected and one key left, Escort has it: the merchant stays on the card of the hero alone.
  const lastKey = !!regiments.length && ESCORT_KEYS.hero.filter(k => !called.some(slot => slot.key === k)).length === 1;
  const slots = kind === 'hero' && !lastKey ? withMerchant(called) : called;
  const key = ESCORT_KEYS[kind].find(k => !slots.some(slot => slot.key === k));
  // The hero's card has it only while there are troops to send.
  const held = [...new Set([...ctx.regiments ?? [], ...units.filter(u => isTroopDefinition(u.kind)).map(u => u.regiment)])];
  const finish = (card: CommandSlot[]) => withBlow(w, team, held, withMan(w, team, units, card));
  if (!key || kind === 'hero' && !regiments.length) return finish(slots);
  // With a Market selected beside the troops there is nothing left to click.
  const market = units.find(u => isMarket(u) && isFinished(u));
  if (market && regiments.length) {
    const action: GameAction = { type: 'order', order: 'follow', ids: troops.map(u => u.id), regiments, target: market.id };
    return finish([...slots, make(key, { type: 'kingdom', id: 'escortCaravan', actions: [action] }, 'Escort this Caravan', 'command:escort', { description: `The selected regiments guard this Market's Caravan. ${CONVOY}`, ...reasonFor(w, team, action) })]);
  }
  const ids = units.map(u => u.id), escort = make(key, { type: 'kingdom', id: 'guard', escort: { ids, regiments } }, 'Escort', 'command:escort', {
    needsTarget: true, description: 'Click a Cart, Caravan, Market or builder of your own or an ally\'s: the selected regiments guard it, for a Market its Caravan.',
    ...regiments.length ? {} : refused({ reason: 'no-troops', message: 'Select troops first' }),
  });
  return finish([...slots, escort]);
}
