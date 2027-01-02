import { TEAMS, type Resource, type Unit, type World } from '../core';
import { eliteSpec, hasUnitFlag, isStructureUnit, unitDefinition } from '../units';
import { isFinished, kingdomBuildings } from './buildings';
import { resourceMadeBy } from './goods';
import { tellSeat } from './notice';

/**
 * Plunder (ADR 0016): what the seat that struck the last blow takes from what it destroyed. `kill` calls this once for each Unit,
 * and only for an enemy of the attacker; demolished and cancelled buildings never come here. Shares are Balance `kingdom.plunder`.
 */

const RESOURCES = ['gold', 'wood', 'ore'] as const;
type Goods = Record<Resource, number>;
const nothing = (): Goods => ({ gold: 0, wood: 0, ore: 0 });
/** How long a client may show what was taken, in seconds. Presentation only. */
const SHOWN = 2;

/** What is taken for `victim`; a store and the Keep's share of the stock leave their owner here. A dead Cart keeps its load on it. */
function take(w: World, victim: Unit): Goods | undefined {
  const loot = nothing(), rules = w.balance.kingdom.plunder;
  if (victim.carrying) {
    loot[victim.carrying.resource] = Math.floor(victim.carrying.amount);
    return loot;
  }
  if (!isStructureUnit(victim.kind) || !isFinished(victim)) return undefined;
  if (hasUnitFlag(victim.kind, 'keep')) {
    const owner = w.players[victim.team];
    for (const resource of RESOURCES) {
      loot[resource] = Math.max(0, Math.floor(owner[resource] * rules.keepStock));
      owner[resource] -= loot[resource];
    }
    return loot;
  }
  const made = resourceMadeBy(victim.kind);
  if (made) {
    loot[made] = Math.floor((victim.store ?? 0) + 1e-6);
    victim.store = 0;
    return loot;
  }
  // Walls, Gates and Towers are no building of the list, and give nothing.
  const building = kingdomBuildings().find(entry => entry.kind === victim.kind);
  if (!building) return undefined;
  const { cost } = w.balance.kingdom.buildings[building.id as keyof World['balance']['kingdom']['buildings']];
  for (const resource of RESOURCES) loot[resource] = Math.floor(cost[resource] * rules.buildingCost);
  return loot;
}

export function plunder(w: World, victim: Unit, attacker: Unit) {
  const taker = w.players[attacker.team], owner = w.players[victim.team];
  if (!taker || !owner) return;
  const loot = take(w, victim);
  if (!loot || RESOURCES.every(resource => loot[resource] === 0)) return;
  // An elite light horseman who struck the last blow gets more out of it (ADR 0018). The owner loses no more than to anyone else.
  const share = attacker.elite && hasUnitFlag(attacker.kind, 'lightHorse') ? eliteSpec(w, attacker.kind)?.plunder ?? 1 : 1;
  const got = nothing(), taken = taker.plundered ??= nothing(), lost = owner.lostGoods ??= nothing();
  for (const resource of RESOURCES) {
    got[resource] = Math.floor(loot[resource] * share);
    taker[resource] += got[resource]; taken[resource] += got[resource]; lost[resource] += loot[resource];
  }
  const listOf = (goods: Goods) => RESOURCES.filter(resource => goods[resource] > 0).map(resource => `${goods[resource]} ${resource}`).join(', ');
  const name = unitDefinition(victim.kind).hud.name;
  tellSeat(w, taker.id, `Plundered ${listOf(got)} from ${/^[AEIOU]/.test(name) ? 'an' : 'a'} ${name}.`);
  tellSeat(w, owner.id, `Plundered from your ${name}: ${listOf(loot)}.`);
  w.effects.push({ x: victim.x, z: victim.z, radius: 1, life: SHOWN, duration: SHOWN, color: TEAMS[taker.id]?.color ?? '#ffc872', kind: 'plunder', seat: taker.id, from: owner.id, loot: got });
}
