import type { ActionRefusal, Unit, World } from '../core';
import { hasUnitFlag, refreshStats, unitDefinition } from '../units';
import { buildingDefinition, isFinished, kingdomBuildings } from './buildings';
import { tellSeat } from './notice';

/**
 * Keep Tiers and the Workshop (ADR 0016). The Tier belongs to the Keep: it is upgraded there, needs no builder, and is Tier 1
 * again when the Keep falls. Prices and times are Balance `kingdom.tiers`.
 */

/** What must stand finished for each Tier: a building, or so many buildings that need a lower Tier. */
export const NEEDS: Record<number, { building: string } | { ofTier: number; count: number }> = { 2: { building: 'barracks' }, 3: { ofTier: 2, count: 2 } };

const TEXT: Record<string, string> = {
  'not-kingdom': 'Kingdom matches only',
  'needs-keep': 'Finish your Keep first',
  'max-tier': 'Your Keep is at the highest Tier',
  busy: 'An upgrade is under way',
  cost: 'Not enough resources',
};
const refusal = (reason: string, message = TEXT[reason]): ActionRefusal => ({ reason, message });

const stands = (w: World, seat: number) => w.units.filter(u => u.team === seat && u.hp > 0 && isFinished(u));
const keepOf = (w: World, seat: number) => w.units.find(u => u.team === seat && u.hp > 0 && isFinished(u) && hasUnitFlag(u.kind, 'keep'));
const specOf = (w: World, tier: number) => w.balance.kingdom.tiers[tier as unknown as keyof World['balance']['kingdom']['tiers']];

function assess(w: World, seat: number): { keep: Unit; to: number } | ActionRefusal {
  if (!w.kingdom) return refusal('not-kingdom');
  const keep = keepOf(w, seat);
  if (!keep) return refusal('needs-keep');
  const player = w.players[seat], to = player.tier + 1, spec = specOf(w, to);
  if (!spec) return refusal('max-tier');
  if (keep.upgrade) return refusal('busy');
  const needs = NEEDS[to];
  if (needs && 'building' in needs) {
    const kind = buildingDefinition(needs.building)!.kind;
    if (!stands(w, seat).some(u => u.kind === kind)) return refusal(`needs-${needs.building}`, `Needs a finished ${unitDefinition(kind).hud.name}`);
  } else if (needs) {
    const kinds = new Set<string>(kingdomBuildings().filter(b => b.tier === needs.ofTier).map(b => b.kind));
    if (stands(w, seat).filter(u => kinds.has(u.kind)).length < needs.count) return refusal('needs-more-buildings', `Needs ${needs.count} finished Tier ${needs.ofTier} buildings`);
  }
  const { cost } = spec;
  if (player.gold < cost.gold || player.wood < cost.wood || player.ore < cost.ore) return refusal('cost', `Need ${cost.gold} gold, ${cost.wood} wood and ${cost.ore} ore`);
  return { keep, to };
}

export function tierRefusal(w: World, seat: number): ActionRefusal | null {
  const found = assess(w, seat);
  return 'reason' in found ? found : null;
}

export function startTierUpgrade(w: World, seat: number): boolean {
  const found = assess(w, seat);
  if ('reason' in found) return false;
  const { cost, time } = specOf(w, found.to), player = w.players[seat];
  player.gold -= cost.gold; player.wood -= cost.wood; player.ore -= cost.ore;
  found.keep.upgrade = { to: found.to, remaining: time, total: time };
  return true;
}

export function stepTiers(w: World, dt: number) {
  if (!w.kingdom) return;
  for (const player of w.players) {
    const keep = keepOf(w, player.id);
    if (!keep) {
      // The Keep has fallen: its upgrade went with it. Health keeps its share of the maximum, so nobody dies or gains by it.
      if (player.tier > 1) { player.tier = 1; refreshStats(w, player.id); }
      continue;
    }
    const job = keep.upgrade;
    if (!job) continue;
    job.remaining -= dt;
    if (job.remaining > 1e-6) continue;
    delete keep.upgrade;
    player.tier = job.to; player.xp += player.bankedXP; player.bankedXP = 0;
    refreshStats(w, player.id);
    tellSeat(w, player.id, `Your Keep has reached Tier ${job.to}.`);
  }
}

/** What a classic Workshop level is in Kingdom: none without a finished Workshop, else the seat's Tier. */
export function workshopLevel(w: World, seat: number): number {
  const kind = buildingDefinition('workshop')!.kind;
  return stands(w, seat).some(u => u.kind === kind) ? w.players[seat].tier : 0;
}
/** The classic Barracks level, for what only shows it: none without a finished Barracks, else the seat's Tier. */
export function barracksLevel(w: World, seat: number): number {
  const kind = buildingDefinition('barracks')!.kind;
  return stands(w, seat).some(u => u.kind === kind) ? w.players[seat].tier : 0;
}
