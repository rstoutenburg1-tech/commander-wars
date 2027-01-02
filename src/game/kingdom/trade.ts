import { bodyFits, connectedOnGround, distance, enemies, localPlayer, spawn, type ActionRefusal, type Point, type TradeGood, type Unit, type World } from '../core';
import { inSafeArea, safeAreaGap } from '../maps';
import { hasUnitFlag, statsFor, unitDefinitionWithFlag, type Kind } from '../units';
import { isFinished, kingdomBuildings } from './buildings';
import { beside, besideBuilding, stand, walkTo, type Destination } from './goods';
import { tellSeat } from './notice';
import { noteRemoved } from './sight';
import { outOfYard, toSellingSpot } from './yard-way';

/**
 * The Market and its Caravans (ADR 0016). A finished Market has a Caravan that loads goods from the seat's stock, sells them at the
 * merchant and brings the gold home; the farther the Market, the more the merchant pays. `carrying` holds what is aboard both ways:
 * the goods outward, the gold homeward. Caravans walk as Carts do (goods.ts) and stand beside the merchant's building while they sell,
 * in his safe area, where nothing can be damaged; on a Map that gives him a yard they follow its path (yard-way.ts).
 */

const TEXT: Record<string, string> = {
  'not-kingdom': 'Trade is for Kingdom matches only',
  invalid: 'Trade needs a Market and wood, ore or off',
  'not-yours': 'That is not a building of yours',
  'cannot-trade': 'That building does not trade',
  unfinished: 'That building is not finished',
};
const refusal = (reason: string): ActionRefusal => ({ reason, message: TEXT[reason] });
const DEFAULT_SELL: TradeGood = 'wood';

let kinds: Set<string> | undefined;
export const isMarket = (unit: Unit) => (kinds ??= new Set(kingdomBuildings().flatMap(building => building.trades ? [building.kind as string] : []))).has(unit.kind);

function assess(w: World, seat: number, id: unknown, sell: unknown): Unit | ActionRefusal {
  if (!w.kingdom) return refusal('not-kingdom');
  if (!Number.isSafeInteger(id) || sell !== 'wood' && sell !== 'ore' && sell !== 'off') return refusal('invalid');
  const building = w.units.find(u => u.id === id && u.team === seat && u.hp > 0);
  if (!building) return refusal('not-yours');
  if (!isMarket(building)) return refusal('cannot-trade');
  return isFinished(building) ? building : refusal('unfinished');
}

export function tradeRefusal(w: World, seat: number, id: unknown, sell: unknown): ActionRefusal | null {
  const found = assess(w, seat, id, sell);
  return 'reason' in found ? found : null;
}

/** What the own Market sells from its next loading on; what is aboard a Caravan stays. */
export function setTrade(w: World, seat: number, id: unknown, sell: unknown): boolean {
  const found = assess(w, seat, id, sell);
  if ('reason' in found) return false;
  found.trade = { sell: sell as TradeGood };
  return true;
}

/** The gold the merchant pays for one load from this Market: more the farther the Market is from his rim, up to the cap. */
export function tradeGold(w: World, market: Point, sell: 'wood' | 'ore'): number {
  const rules = w.balance.kingdom.trade, merchant = w.map.merchant;
  const away = Math.min(rules.cap, safeAreaGap(merchant, market));
  return Math.max(0, Math.round(rules.load * rules.worth[sell] * (rules.base + away / rules.per)));
}

export interface TradeInfo {
  /** A finished Market: what it sells, the load, the gold a load of each earns from here, and its living Caravans. */
  trade?: { sell: TradeGood; load: number; gold: { wood: number; ore: number }; caravans: number };
  /** An outward Caravan: the gold its load will earn. */
  bargain?: number;
}
/** What the HUD says about a selected Market or Caravan besides `carrying` (`goodsInfo`); nothing for any other Unit. */
export function tradeInfo(w: World, unit: Unit): TradeInfo {
  if (!w.kingdom) return {};
  if (unit.bargain !== undefined) return { bargain: unit.bargain };
  if (!isMarket(unit) || !isFinished(unit)) return {};
  return { trade: { sell: unit.trade?.sell ?? DEFAULT_SELL, load: w.balance.kingdom.trade.load, gold: { wood: tradeGold(w, unit, 'wood'), ore: tradeGold(w, unit, 'ore') },
    caravans: w.units.filter(u => u.hp > 0 && u.market === unit.id).length } };
}

/** A place beside the merchant's building, on the side the Caravan comes from: a ring round it that leaves the hero's place (shop.ts) free. */
function besideMerchant(w: World, caravan: Unit): Destination {
  const merchant = w.map.merchant, radius = statsFor(w, caravan.kind).radius, ring = w.balance.kingdom.trade.beside;
  return {
    face: merchant,
    // On the ring, or at the place it was given farther out where that is shut.
    arrived: p => distance(p, merchant) <= ring + 0.5 || distance(p, merchant) < merchant.radius - radius && distance(p, caravan.goal) < 0.5,
    place: others => {
      const from = Math.atan2(caravan.z - merchant.z, caravan.x - merchant.x);
      let shared: Point | undefined;
      // Round both ways from the side it comes from.
      for (const away of [ring, ring + 2, ring + 4]) {
        const step = (2 * radius + 0.6) / away;
        for (let i = 0; i * step <= Math.PI * 2; i++) {
          const angle = from + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * step;
          const at = { x: merchant.x + Math.cos(angle) * away, z: merchant.z + Math.sin(angle) * away };
          if (!bodyFits(at, radius, w.map, w.structures, w.units) || !connectedOnGround(caravan, at, w.map, w.structures, w.units)) continue;
          if (others.every(other => distance(other, at) >= 2 * radius + 0.2)) return at;
          shared ??= at;
        }
      }
      return shared;
    },
  };
}

/** The Caravans a Market lacks: the first a moment after it is finished, a lost one after the Balance delay. */
function muster(w: World, market: Unit, have: number) {
  const rules = w.balance.kingdom.trade;
  if (!market.cartsDue) market.cartsDue = Array.from({ length: rules.caravans }, (_, i) => w.time + (i + 1) * rules.stagger);
  else for (let lacking = rules.caravans - have - market.cartsDue.length; lacking > 0; lacking--) market.cartsDue.push(w.time + rules.replaceSeconds);
  while (market.cartsDue.length && market.cartsDue[0] <= w.time + 1e-9) {
    market.cartsDue.shift();
    const kind = unitDefinitionWithFlag('caravan').id as Kind;
    const caravan = spawn(w, market.team, kind, beside(w, market, statsFor(w, kind).radius), -1);
    caravan.market = market.id; caravan.haul = 'returning';
  }
}

/** A Caravan with no more to do is gone: no killer, no experience, nothing said. */
function retire(w: World, caravan: Unit) { caravan.hp = 0; noteRemoved(w, caravan); }

/** It waits where it is for something to change. */
function wait(caravan: Unit) {
  caravan.haul = 'waiting'; delete caravan.haulUntil;
  if (caravan.order !== 'hold') stand(caravan);
}

/** At the Market with nothing aboard: the seat's stock pays a load, or the Caravan waits for one. */
function load(w: World, caravan: Unit, market: Unit) {
  const rules = w.balance.kingdom.trade, sell = market.trade!.sell, player = w.players[caravan.team];
  if (sell === 'off') { caravan.haul = 'waiting'; return; }
  if (player[sell] < rules.load - 1e-6) {
    if (!caravan.toldShort) tellSeat(w, caravan.team, `Your Caravan is waiting for ${sell} to sell.`);
    caravan.toldShort = true; caravan.haul = 'waiting';
    return;
  }
  player[sell] = Math.max(0, player[sell] - rules.load);
  delete caravan.toldShort;
  caravan.carrying = { resource: sell, amount: rules.load };
  caravan.bargain = tradeGold(w, market, sell);
  caravan.haul = 'loading'; caravan.haulUntil = w.time + rules.loadSeconds;
}

/** One step of one Caravan's run. `homes` are its seat's finished Keep and Markets. */
function run(w: World, caravan: Unit, market: Unit | undefined, homes: readonly Unit[], workers: readonly Unit[]) {
  const rules = w.balance.kingdom.trade, goods = w.balance.kingdom.goods, aboard = caravan.carrying, { yard } = w.map.merchant;
  if (!aboard) {
    if (!market) { retire(w, caravan); return; }
    if (!walkTo(w, caravan, besideBuilding(w, caravan, market), workers)) { if (!caravan.cartRun?.blocked) caravan.haul = 'returning'; return; }
    load(w, caravan, market);
    return;
  }
  if (aboard.resource !== 'gold') {
    if (caravan.haul === 'loading' && market && w.time < caravan.haulUntil! - 1e-9) return;
    // A Caravan jostled while it sells goes on selling as long as it is in the zone.
    if (!(caravan.haul === 'selling' && inSafeArea(w.map.merchant, caravan))) {
      if (!(yard ? toSellingSpot(w, yard, caravan, market ?? homes[0] ?? caravan, workers) : walkTo(w, caravan, besideMerchant(w, caravan), workers))) { delete caravan.haulUntil; if (!caravan.cartRun?.blocked) caravan.haul = 'toMerchant'; return; }
      if (caravan.haul !== 'selling') { caravan.haul = 'selling'; caravan.haulUntil = w.time + rules.sellSeconds; return; }
    }
    if (w.time < caravan.haulUntil! - 1e-9) return;
    caravan.carrying = { resource: 'gold', amount: caravan.bargain ?? 0 };
    delete caravan.bargain; delete caravan.haulUntil;
    // With its Market gone while it was on the way out, the gold goes to the Keep.
    const keep = homes.find(u => hasUnitFlag(u.kind, 'keep'));
    if (!market && keep) caravan.bringTo = keep.id;
    caravan.haul = market ? 'returning' : 'toKeep';
    return;
  }
  // Home: its own Market, else the building chosen for it, else the nearer of the Keep and another Market.
  let to = market ?? homes.find(u => u.id === caravan.bringTo);
  if (!to) {
    to = [...homes].sort((a, b) => distance(caravan, a) - distance(caravan, b) || a.id - b.id)[0];
    if (!to) { delete caravan.bringTo; if (!yard || outOfYard(w, yard, caravan, undefined, workers)) wait(caravan); return; }
    caravan.bringTo = to.id;
  }
  if (yard && !outOfYard(w, yard, caravan, to, workers)) { caravan.haul = hasUnitFlag(to.kind, 'keep') ? 'toKeep' : 'returning'; return; }
  if (!walkTo(w, caravan, besideBuilding(w, caravan, to), workers)) {
    delete caravan.haulUntil;
    if (!caravan.cartRun?.blocked) caravan.haul = hasUnitFlag(to.kind, 'keep') ? 'toKeep' : 'returning';
    return;
  }
  if (caravan.haul !== 'unloading') { caravan.haul = 'unloading'; caravan.haulUntil = w.time + goods.unloadSeconds; return; }
  if (w.time < caravan.haulUntil! - 1e-9) return;
  const player = w.players[caravan.team];
  player.gold += aboard.amount;
  if (!player.caravanHome) tellSeat(w, caravan.team, `Your first Caravan has returned with ${aboard.amount} gold.`);
  player.caravanHome = true;
  delete caravan.carrying; delete caravan.haulUntil; delete caravan.bringTo;
  if (market) caravan.haul = 'returning'; else retire(w, caravan);
}

export function stepTrade(w: World) {
  const markets = new Map<number, Unit>(), homes: Unit[][] = [], workers: Unit[] = [], caravans: Unit[] = [], fleet = new Map<number, number>();
  for (const u of w.units) {
    // A client's picture knows nothing of an enemy's trade, and makes none up.
    if (u.hp <= 0 || w.fogged && enemies(w, localPlayer(w), u.team)) continue;
    if (hasUnitFlag(u.kind, 'caravan')) { caravans.push(u); workers.push(u); if (u.market !== undefined) fleet.set(u.market, (fleet.get(u.market) ?? 0) + 1); }
    else if (hasUnitFlag(u.kind, 'cart') || hasUnitFlag(u.kind, 'builder')) workers.push(u);
    else if (!isFinished(u)) continue;
    else if (isMarket(u)) { u.trade ??= { sell: DEFAULT_SELL }; markets.set(u.id, u); (homes[u.team] ??= []).push(u); }
    else if (hasUnitFlag(u.kind, 'keep')) (homes[u.team] ??= []).push(u);
  }
  for (const market of markets.values()) muster(w, market, fleet.get(market.id) ?? 0);
  for (const caravan of caravans) run(w, caravan, markets.get(caravan.market!), homes[caravan.team] ?? [], workers);
}
