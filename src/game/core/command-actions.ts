import { selectedRegiments } from '../combat';
import { hasUnitFlag, isTroopDefinition } from '../units';
import { enemies } from './match';
import { kingdomPages, kingdomPressActions, orderTarget } from '../kingdom';
import { orderGroups, planOrderRequest, regimentMembers } from './selection';
import { commandCard, type CardContext, type Command, type CommandSlot } from './command-card';
import type { GameAction } from './actions';
import type { Order, Point, World } from './types';

/**
 * Stable identifier of a command card slot, for a client that has no World. Engagement and priority
 * cycle on every use, so their id omits the value: the server resolves the slot's current command.
 */
export function commandId(command: Command): string {
  switch (command.type) {
    case 'ability': return `ability:${command.ability}`;
    case 'panel': return `panel:${command.panel}`;
    case 'upgradeStructure': return `upgradeStructure:${command.id}`;
    case 'troop': return `troop:${command.kind}`;
    case 'support': return `support:${command.support}`;
    case 'gate': return `gate:${command.action}:${command.site}`;
    case 'territoryRegiment': return `territoryRegiment:${command.site}:${command.index}`;
    case 'kingdom': return command.id;
    default: return command.type;
  }
}

export interface CardInvocation { point?: Point; target?: number; shift?: boolean }

/**
 * The actions the browser sends when the player runs `command` with this selection (view/input.ts `run`).
 * Empty when the command is client-only (panels) or needs a point that was not given.
 */
export function commandActions(w: World, team: number, ctx: CardContext, command: Command, invocation: CardInvocation = {}): GameAction[] {
  if (w.winner !== null) return [];
  // The browser refreshes its selection before ordering: drop dead or foreign ids, add whole selected regiments.
  const selected = new Set([...ctx.ids].filter(id => w.units.some(u => u.id === id && u.team === team && u.hp > 0) || w.structures.some(s => s.id === id && s.team === team)));
  const regiments = [...ctx.regiments ?? []];
  for (const index of regiments) for (const u of regimentMembers(w, team, index)) selected.add(u.id);
  const order = (kind: Order, point?: Point, target?: number, markerPoint?: Point): GameAction[] =>
    planOrderRequest({ order: kind, clickPoint: markerPoint ?? point, actionPoint: point, target, groups: orderGroups(w, team, selected, regiments), ids: [...selected], regiments }).actions;
  const regimentIndices = () => [...new Set([...regiments, ...selectedRegiments(w, selected, regiments.length === 1 ? regiments[0] : null, team).map(r => r.index)])];
  const hero = w.units.some(u => u.team === team && hasUnitFlag(u.kind, 'hero') && u.hp > 0);
  switch (command.type) {
    case 'move': return invocation.point ? order('move', invocation.point) : [];
    case 'attackMove': {
      if (!invocation.point) return [];
      const named = w.kingdom ? orderTarget(w, team, invocation.target) : w.units.find(u => u.id === invocation.target && u.hp > 0);
      const enemy = named && enemies(w, team, named.team) ? named : undefined;
      return enemy ? order('attack', invocation.point, enemy.id, invocation.point) : order('advance', invocation.point);
    }
    case 'stop': return orderGroups(w, team, selected, regiments).map(g => ({ type: 'order', ids: g.ids, order: 'advance', point: g.center, regiments: g.regiment === undefined ? [] : [g.regiment] }));
    case 'hold': {
      const heroSelected = w.units.some(u => selected.has(u.id) && u.team === team && hasUnitFlag(u.kind, 'hero'));
      return [...order('hold'), ...heroSelected && !w.kingdom ? [{ type: 'stopEscorts' } as const] : []];
    }
    case 'retreat': return order('retreat');
    case 'escort': {
      if (!hero) return [];
      const troops = w.units.filter(u => selected.has(u.id) && u.team === team && u.hp > 0 && isTroopDefinition(u.kind) && u.garrison === undefined);
      if (!troops.length && !regiments.length) return [{ type: 'escort', ids: [...selected], all: true }];
      return [{ type: 'escort', ids: [...selected], regiments: [...new Set([...regiments, ...troops.map(u => u.regiment)])] }];
    }
    case 'engagement': case 'priority': { const indices = regimentIndices(); return indices.length ? [{ type: 'regimentSetting', indices, field: command.type, value: command.value } as GameAction] : []; }
    case 'rejoin': return [{ type: 'rejoin', ids: [...ctx.ids] }];
    case 'ability': return [{ type: 'ability', ability: command.ability }];
    case 'panel': return [];
    case 'upgradeStructure': return [{ type: 'upgradeStructure', id: command.id }];
    case 'upgradeKeep': return [{ type: 'upgradeKeep' }];
    case 'troop': return [{ type: 'roster', kind: command.kind, delta: invocation.shift ? -1 : 1 }];
    case 'support': return [{ type: 'support', support: command.support }];
    case 'gate': return [{ type: 'gate', action: command.action, site: command.site }];
    case 'territoryRegiment': return [{ type: 'territoryRegiment', site: command.site, index: command.index }];
    case 'kingdom': return kingdomPressActions(command, invocation);
  }
}

/** The slot with this id on the live card or, in Kingdom, on one of its pages. */
export function cardSlot(w: World, team: number, ctx: CardContext, id: string): CommandSlot | undefined {
  const match = (slot: CommandSlot) => commandId(slot.command) === id;
  return commandCard(w, team, ctx).find(match) ?? (w.kingdom ? kingdomPages(w, team, ctx).flatMap(page => page.slots).find(match) : undefined);
}

/** Resolve a slot id against the live command card and return its actions; empty if the slot is absent or unavailable (as a browser click would do nothing). */
export function cardActions(w: World, team: number, ctx: CardContext, id: string, invocation: CardInvocation = {}): GameAction[] {
  const slot = cardSlot(w, team, ctx, id);
  if (!slot || slot.reason || slot.command.type === 'kingdom' && slot.command.confirm && ctx.armed !== id) return [];
  return commandActions(w, team, ctx, slot.command, invocation);
}
