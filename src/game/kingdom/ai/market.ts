import type { TradeGood } from '../../core';
import { isFinished, kingdomBuildings } from '../buildings';
import { act, type Think } from './act';

/** What its Markets sell: the good it has too much of, never below the reserve or what the list is saving for, and else nothing. */
export function stepMarkets(t: Think) {
  const { w, p, state } = t, rules = w.balance.kingdom.ai.trade, kinds = kingdomBuildings().filter(b => b.trades).map(b => b.kind);
  const over = (good: 'wood' | 'ore') => p[good] - w.balance.kingdom.trade.load - Math.max(rules.reserve[good], state.saving[good]);
  const wood = over('wood') * w.balance.kingdom.trade.worth.wood, ore = over('ore') * w.balance.kingdom.trade.worth.ore;
  const sell: TradeGood = Math.max(wood, ore) < 0 ? 'off' : ore >= wood ? 'ore' : 'wood';
  for (const market of t.own) {
    if (market.hp <= 0 || !isFinished(market) || !kinds.includes(market.kind) || (market.trade?.sell ?? 'wood') === sell) continue;
    act(t, { type: 'trade', building: market.id, sell });
  }
}
