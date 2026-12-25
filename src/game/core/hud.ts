import { resourceIncome } from '../economy';
import { defeatInfo, foodInfo, goodsInfo, tradeInfo, trainingInfo, troopCap, kingdomPages, kingdomUnitInfo, seatInfo, type DefeatInfo, type FoodInfo, type GoodsInfo, type KingdomUnitInfo, type LinePlacement, type Placement, type SeatInfo, type TradeInfo, type TrainingInfo } from '../kingdom';
import { STRUCTURES, structureName } from '../structures';
import { hasUnitFlag, maxMana, unitDefinition, type Kind } from '../units';
import { allied } from './match';
import { regimentMembers } from './selection';
import { cardKind, commandCard, type CardContext, type CardKind, type CommandSlot, type GridKey } from './command-card';
import { commandId } from './command-actions';
import { rallyPointsOf } from './rally';
import type { GateMode, World } from './types';

/**
 * Everything a view-only client needs to draw one player's HUD, computed by the rules from that player's
 * selection. Gold, wood, ore, xp and mana are already in the world snapshot (players[seat]); only what a
 * client could not derive without the rules is here: the card, the selection summary, income and the result.
 */
export interface HudSlot {
  key: GridKey;
  /** Stable command identifier: send it back in a `card` message. */
  id: string;
  label: string;
  /** Icon key: `ability:<id>`, `troop:<kind>` or `command:<type>`. */
  icon: string;
  /** Cost or state line shown under the label, exactly as the browser shows it. */
  detail?: string;
  enabled: boolean;
  /** Why the slot cannot run now. */
  reason?: string;
  active?: boolean;
  /** Abilities and support operations: seconds left and full length. */
  cooldown?: { remaining: number; total: number };
  tooltip: { title: string; body?: string };
  /** The command needs a ground point (and optionally an enemy unit id) in the `card` message. */
  needsPoint?: boolean;
  /** The command only opens a client-side window or card page; `card` does nothing for it. */
  clientOnly?: boolean;
  /** Kingdom: a Unit is clicked; its id is the `target` of the `card` message. */
  needsTarget?: boolean;
  /** Kingdom: the client shows a turned ghost and sends a `build` action with the selected builders' ids. */
  place?: Placement;
  /** Kingdom: the client lets a line be dragged and sends a `buildWall` action. */
  line?: LinePlacement;
}
export interface HudSelection {
  /** Heading for the selection panel. */
  title: string;
  unit?: { id: number; kind: Kind; name: string; hp: number; maxHp: number; mana?: number; maxMana?: number; level?: number } & GoodsInfo & TradeInfo & TrainingInfo & KingdomUnitInfo;
  counts?: { kind: Kind; name: string; count: number }[];
  /** `routing` (#150) is present, and true, only while that Regiment is routing: it ignores orders until it rallies. */
  regiments?: { index: number; name: string; size: number; cohesion: number; routing?: true }[];
  structure?: { id: number; structure: string; name: string; level: number; hp?: number; maxHp?: number };
  gate?: { site: number; name: string; mode: GateMode; open: boolean; tower: boolean; hp: number; maxHp: number };
}
export interface Hud extends DefeatInfo, Partial<SeatInfo> {
  /** `pages` (Kingdom, the builder card): further slot sets, each opened by the slot `page:<id>`. */
  card: { kind: CardKind; slots: HudSlot[]; pages?: { id: string; title: string; slots: HudSlot[] }[] };
  selection: HudSelection;
  /** Per-second income by resource; the stockpile is players[seat].gold/wood/ore in the snapshot. */
  resources: { income: { gold: number; wood: number; ore: number } };
  result: 'ongoing' | 'victory' | 'defeat';
  /** This seat's Rally Points (#152), present only when at least one is set. `source` is the Structure id, or the Keep's unit id with `keep: true`. */
  rallyPoints?: { source: number; keep: boolean; x: number; z: number }[];
  /** Kingdom only: the most troops this seat may have. */
  troopCap?: number;
  /** Kingdom: the seat's food in stock and the most it may be, and what is made and eaten in a minute now. */
  food?: FoodInfo;
}

/** A selection as received from a client: plain, possibly hostile data. */
export interface RawSelection { ids?: unknown; regiments?: unknown; gateSite?: unknown; territorySite?: unknown }
export interface StoredSelection { ids: number[]; regiments: number[]; gateSite?: number; territorySite?: number }
const MAX_IDS = 1024;
const ints = (value: unknown) => Array.isArray(value) ? [...new Set(value.filter((v): v is number => Number.isSafeInteger(v) && v >= 0))].slice(0, MAX_IDS) : [];
const site = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : undefined;

/** Shape-clean a raw selection without looking at the world. */
export function cleanSelection(raw: RawSelection): StoredSelection {
  return { ids: ints(raw.ids), regiments: ints(raw.regiments), gateSite: site(raw.gateSite), territorySite: site(raw.territorySite) };
}

/** Keep only what `team` owns: its living units and Structures, its Regiments, its gates and Territories. Unknown ids are dropped. */
export function ownSelection(w: World, team: number, selection: StoredSelection | undefined): CardContext {
  if (!selection) return { ids: new Set() };
  const owned = new Set<number>();
  for (const u of w.units) if (u.team === team && u.hp > 0) owned.add(u.id);
  for (const s of w.structures) if (s.team === team) owned.add(s.id);
  const ids = new Set(selection.ids.filter(id => owned.has(id)));
  const regiments = selection.regiments.filter(index => w.regiments.some(r => r.team === team && r.index === index));
  const gateSite = selection.gateSite !== undefined && w.gates.some(g => g.site === selection.gateSite && g.owner === team) ? selection.gateSite : undefined;
  const territorySite = selection.territorySite !== undefined && w.territories[selection.territorySite]?.owner === team ? selection.territorySite : undefined;
  return { ids, regiments, gateSite, territorySite };
}

const cooldownFor = (w: World, team: number, slot: CommandSlot): HudSlot['cooldown'] => {
  const p = w.players[team], c = slot.command;
  if (c.type === 'ability') return { remaining: Math.ceil(p.cooldowns[c.ability] ?? 0), total: w.balance.abilities[c.ability].cooldown };
  if (c.type === 'support') return { remaining: Math.max(0, Math.ceil(p.supportReady[c.support] - w.time)), total: w.balance.support[c.support].cooldown };
  return undefined;
};
const iconFor = (c: CommandSlot['command']) => c.type === 'ability' ? `ability:${c.ability}` : c.type === 'troop' ? `troop:${c.kind}` : `command:${c.type}`;

export function hudSlot(w: World, team: number, slot: CommandSlot): HudSlot {
  const out: HudSlot = { key: slot.key, id: commandId(slot.command), label: slot.label, icon: slot.icon ?? iconFor(slot.command), enabled: !slot.reason, tooltip: { title: slot.label } };
  if (slot.detail) out.detail = slot.detail;
  if (slot.reason) out.reason = slot.reason;
  if (slot.active) out.active = true;
  if (slot.description) out.tooltip.body = slot.description;
  const cooldown = cooldownFor(w, team, slot); if (cooldown) out.cooldown = cooldown;
  if (slot.command.type === 'move' || slot.command.type === 'attackMove') out.needsPoint = true;
  if (slot.command.type === 'panel' || slot.clientOnly) out.clientOnly = true;
  if (slot.needsPoint) out.needsPoint = true;
  if (slot.needsTarget) out.needsTarget = true;
  if (slot.place) out.place = slot.place;
  if (slot.line) out.line = slot.line;
  return out;
}

const hp = (n: number) => Math.max(0, Math.ceil(n));
function summarise(w: World, team: number, ctx: CardContext, kind: CardKind): HudSelection {
  const p = w.players[team];
  const units = w.units.filter(u => ctx.ids.has(u.id) && u.team === team && u.hp > 0);
  if (kind === 'gate' && !w.kingdom) {
    const g = w.gates.find(g => g.site === ctx.gateSite && g.owner === team), gate = g && w.units.find(u => u.id === g.id);
    return g ? { title: unitDefinition('gate').hud.name, gate: { site: g.site, name: unitDefinition('gate').hud.name, mode: g.mode, open: g.open, tower: g.tower, hp: hp(gate?.hp ?? 0), maxHp: hp(gate?.maxHp ?? 0) } } : { title: '' };
  }
  if (kind === 'structure') {
    const s = ctx.territorySite !== undefined && ctx.ids.size === 0 ? w.structures.find(s => s.site === ctx.territorySite && s.team === team) : w.structures.find(s => ctx.ids.has(s.id) && s.team === team);
    if (s) return { title: structureName(s.structure), structure: { id: s.id, structure: s.structure, name: STRUCTURES[s.structure].name, level: s.level } };
  }
  const regiments = [...new Set([...ctx.regiments ?? [], ...units.filter(u => u.garrison === undefined && !hasUnitFlag(u.kind, 'hero') && u.regiment !== undefined && unitDefinition(u.kind).category === 'troop').map(u => u.regiment)])].sort((a, b) => a - b)
    .flatMap(index => { const r = w.regiments.find(r => r.team === team && r.index === index); return r ? [{ index, name: `Regiment ${index + 1}`, size: regimentMembers(w, team, index).length, cohesion: Math.round(r.cohesion), ...r.routing ? { routing: true as const } : {} }] : []; });
  if (units.length === 1) {
    const u = units[0], definition = unitDefinition(u.kind), hero = hasUnitFlag(u.kind, 'hero'), keep = hasUnitFlag(u.kind, 'keep');
    const unit: NonNullable<HudSelection['unit']> = { id: u.id, kind: u.kind, name: definition.hud.name, hp: hp(u.hp), maxHp: hp(u.maxHp) };
    if (hero) { unit.mana = Math.floor(p.mana); unit.maxMana = Math.round(maxMana(p, w.balance)); unit.level = p.level; }
    if (keep) unit.level = p.tier;
    Object.assign(unit, goodsInfo(w, u), tradeInfo(w, u), trainingInfo(w, u), kingdomUnitInfo(w, u));
    return { title: definition.hud.name, unit, ...regiments.length ? { regiments } : {} };
  }
  if (units.length > 1) {
    const byKind = new Map<Kind, number>();
    for (const u of units) byKind.set(u.kind, (byKind.get(u.kind) ?? 0) + 1);
    return { title: `${units.length} units`, counts: [...byKind].map(([k, count]) => ({ kind: k, name: unitDefinition(k).hud.name, count })), ...regiments.length ? { regiments } : {} };
  }
  if (regiments.length) return { title: regiments.length === 1 ? regiments[0].name : `${regiments.length} regiments`, regiments };
  return { title: '' };
}

/** The HUD data for `team`'s current selection. `ctx` must already be filtered with `ownSelection`. */
export function buildHud(w: World, team: number, ctx: CardContext): Hud {
  const kind = cardKind(w, team, ctx), income = resourceIncome(w, w.players[team]);
  const round = (n: number) => Math.round(n * 1000) / 1000, rallyPoints = rallyPointsOf(w, team);
  const pages = w.kingdom ? kingdomPages(w, team, ctx).map(page => ({ ...page, slots: page.slots.map(slot => hudSlot(w, team, slot)) })) : [];
  return {
    card: { kind, slots: commandCard(w, team, ctx).map(slot => hudSlot(w, team, slot)), ...pages.length && { pages } },
    selection: summarise(w, team, ctx, kind),
    resources: { income: { gold: round(income.gold), wood: round(income.wood), ore: round(income.ore) } },
    result: w.winner === null ? 'ongoing' : w.winner >= 0 && allied(w, w.winner, team) ? 'victory' : 'defeat',
    ...rallyPoints.length ? { rallyPoints } : {},
    ...w.kingdom ? { troopCap: troopCap(w), ...foodInfo(w, team), ...seatInfo(w, team), ...defeatInfo(w, team) } : {},
  };
}
