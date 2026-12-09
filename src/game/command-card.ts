import { ABILITIES, FORMATIONS, GATES, OUTPOSTS, RULES, SUPPORT, TARGET_PRIORITIES, UPGRADES, isTroop, troopKinds, type Ability, type Building, type OutpostBuilding, type Support, type TroopKind } from './config';
import type { Engagement, Formation, Priority, World } from './types';
import { buildingLevel, unlocked, upgradeReason } from './economy';
import { buildingNames } from './structures';
import { towerReason } from './gates';
import { outpostReason } from './outposts';
import { supportReason } from './support';
import { learnedAbilities } from './hotkeys';
import { selectedRegiments } from './formations';

/** The 4×3 command grid, addressed by key position: QWER / ASDF / ZXCV. */
export const GRID_KEYS = ['q', 'w', 'e', 'r', 'a', 's', 'd', 'f', 'z', 'x', 'c', 'v'] as const;
export type GridKey = typeof GRID_KEYS[number];

export type Command =
  | { type: 'move' } | { type: 'stop' } | { type: 'hold' } | { type: 'attackMove' }
  | { type: 'formation'; formation: Formation } | { type: 'retreat' }
  | { type: 'escort' } | { type: 'engagement'; value: Engagement } | { type: 'priority'; value: Priority } | { type: 'rejoin' }
  | { type: 'ability'; ability: Ability } | { type: 'heroMenu' }
  | { type: 'upgrade'; building: Building } | { type: 'troop'; kind: TroopKind } | { type: 'support'; support: Support }
  | { type: 'gate'; action: 'toggle' | 'repair' | 'tower'; site: number }
  | { type: 'outpost'; building: OutpostBuilding; site: number };

export interface CommandSlot {
  key: GridKey; command: Command; label: string;
  /** Short state shown under the label, e.g. "3 per wave" or "Aggressive". */
  detail?: string;
  /** Why the command can't run right now; absent when it can. */
  reason?: string;
  active?: boolean;
}

export type CardKind = 'none' | 'troops' | 'hero' | 'building' | 'outpost' | 'gate';
export interface CardContext { ids: ReadonlySet<number>; regiments?: readonly number[]; gateSite?: number }

const ENGAGEMENTS: Engagement[] = ['aggressive', 'defensive', 'charge'];
const ENGAGEMENT_NAMES: Record<Engagement, string> = { aggressive: 'Aggressive', defensive: 'Defensive', charge: 'Charge' };
export const nextEngagement = (e: Engagement) => ENGAGEMENTS[(ENGAGEMENTS.indexOf(e) + 1) % ENGAGEMENTS.length];
export const nextPriority = (p: Priority) => { const all = Object.keys(TARGET_PRIORITIES) as Priority[]; return all[(all.indexOf(p) + 1) % all.length]; };

export function cardKind(w: World, team: number, ctx: CardContext): CardKind {
  if (ctx.gateSite !== undefined) return 'gate';
  const units = w.units.filter(u => ctx.ids.has(u.id) && u.team === team && u.hp > 0);
  if (units.some(u => isTroop(u.kind)) || !units.length && ctx.regiments?.length) return 'troops';
  if (units.some(u => u.kind === 'hero')) return 'hero';
  if (ctx.ids.size === 1) {
    const s = w.structures.find(s => ctx.ids.has(s.id) && s.team === team);
    if (s && !w.players[team].eliminated) return w.territories[s.site].captured ? 'outpost' : 'building';
  }
  return 'none';
}

const slot = (key: GridKey, command: Command, label: string, extra: Partial<CommandSlot> = {}): CommandSlot => ({ key, command, label, ...extra });
const cost = (c: { gold: number; wood: number; ore: number }) => `${c.gold}g / ${c.wood}w / ${c.ore}o`;
const afford = (p: World['players'][number], c: { gold: number; wood: number; ore: number }) => p.gold >= c.gold && p.wood >= c.wood && p.ore >= c.ore;

function orderRow(): CommandSlot[] {
  return [slot('q', { type: 'move' }, 'Move'), slot('w', { type: 'stop' }, 'Stop'), slot('e', { type: 'hold' }, 'Hold'), slot('r', { type: 'attackMove' }, 'Attack-move')];
}

/** Commands for the current selection; at most one per grid key. */
export function commandCard(w: World, team: number, ctx: CardContext): CommandSlot[] {
  const p = w.players[team], kind = cardKind(w, team, ctx);
  const hero = w.units.find(u => u.team === team && u.kind === 'hero' && u.hp > 0);
  if (kind === 'troops') {
    const groups = selectedRegiments(w, new Set(ctx.ids), ctx.regiments?.length === 1 ? ctx.regiments[0] : null, team);
    const indices = new Set([...groups.map(r => r.index), ...ctx.regiments ?? []]);
    const regiments = w.regiments.filter(r => r.team === team && indices.has(r.index));
    const same = <T>(get: (r: typeof regiments[number]) => T) => regiments.length && regiments.every(r => get(r) === get(regiments[0])) ? get(regiments[0]) : undefined;
    const formation = same(r => r.formation), engagement = same(r => r.engagement), priority = same(r => r.priority);
    const detached = w.units.some(u => ctx.ids.has(u.id) && u.team === team && u.hp > 0 && isTroop(u.kind) && u.tactical && u.garrison === undefined);
    const noRegiment = regiments.length ? undefined : 'Select troops first';
    return [
      ...orderRow(),
      ...(['line', 'wall', 'wedge'] as Formation[]).map((f, i) => slot((['a', 's', 'd'] as const)[i], { type: 'formation', formation: f }, FORMATIONS[f].name, { active: formation === f, reason: noRegiment })),
      slot('f', { type: 'retreat' }, 'Retreat'),
      slot('z', { type: 'escort' }, 'Escort hero', { reason: hero ? undefined : 'Hero is down' }),
      slot('x', { type: 'engagement', value: nextEngagement(engagement ?? 'charge') }, 'Engagement', { detail: engagement ? ENGAGEMENT_NAMES[engagement] : regiments.length ? 'Mixed' : undefined, reason: noRegiment }),
      slot('c', { type: 'priority', value: nextPriority(priority ?? 'base') }, 'Target priority', { detail: priority ? TARGET_PRIORITIES[priority] : regiments.length ? 'Mixed' : undefined, reason: noRegiment }),
      slot('v', { type: 'rejoin' }, 'Rejoin', { reason: detached ? undefined : 'No detached soldiers selected' }),
    ];
  }
  if (kind === 'hero') {
    const learned = learnedAbilities(p), normal = learned.filter(a => a !== 'ultimate');
    const abilityReason = (a: Ability) => !hero ? 'Hero is down' : w.paused ? 'Paused' : p.cooldowns[a] > 0 ? `Ready in ${Math.ceil(p.cooldowns[a])}s` : p.mana < ABILITIES[a].cost ? `Needs ${ABILITIES[a].cost} mana` : undefined;
    const ability = (key: GridKey, a: Ability) => slot(key, { type: 'ability', ability: a }, ABILITIES[a].name, { detail: `${ABILITIES[a].cost} mana`, reason: abilityReason(a) });
    const slots = orderRow();
    (['a', 's', 'd', 'f', 'z', 'x'] as const).forEach((key, i) => { if (normal[i]) slots.push(ability(key, normal[i])); });
    if (learned.includes('ultimate')) slots.push(ability('c', 'ultimate'));
    slots.push(slot('v', { type: 'heroMenu' }, 'Hero menu', { detail: 'Skills & items' }));
    return slots;
  }
  if (kind === 'building') {
    const s = w.structures.find(s => ctx.ids.has(s.id))!, level = buildingLevel(p, s.building), next = UPGRADES[s.building][level + 1];
    const slots = [slot('q', { type: 'upgrade', building: s.building }, next ? `${level ? 'Upgrade' : 'Develop'} ${buildingNames[s.building]}` : 'Maximum level', { detail: next ? `${cost(next.cost)} · ${next.time}s` : undefined, reason: upgradeReason(p, s.building) ?? undefined })];
    if (s.building === 'barracks') {
      const full = Object.values(p.production.counts).reduce((a, b) => a + b, 0) >= RULES.maxCycleUnits;
      troopKinds.forEach((k, i) => slots.push(slot((['a', 's', 'd', 'f'] as const)[i], { type: 'troop', kind: k }, `+ ${k[0].toUpperCase()}${k.slice(1)}`, {
        detail: `${p.production.counts[k]} per wave`, reason: !unlocked(p, k) ? `Requires Barracks ${k === 'knight' ? 3 : 2}` : full ? 'Wave is full' : undefined,
      })));
    }
    if (s.building === 'crafting') (Object.keys(SUPPORT) as Support[]).forEach((id, i) => slots.push(slot((['a', 's'] as const)[i], { type: 'support', support: id }, SUPPORT[id].name, { detail: cost(SUPPORT[id].cost), reason: supportReason(w, team, id) ?? undefined })));
    return slots;
  }
  if (kind === 'outpost') {
    const s = w.structures.find(s => ctx.ids.has(s.id))!, t = w.territories[s.site];
    return (Object.keys(OUTPOSTS) as OutpostBuilding[]).slice(0, 4).map((b, i) => slot((['a', 's', 'd', 'f'] as const)[i], { type: 'outpost', building: b, site: s.site }, `Build ${buildingNames[b]}`, {
      detail: t.buildings[b] ? 'Built' : cost(OUTPOSTS[b].cost), reason: outpostReason(w, s.site, b, team) ?? undefined,
    }));
  }
  if (kind === 'gate') {
    const site = ctx.gateSite!, g = w.gates.find(g => g.site === site && g.owner === team);
    if (!g) return [];
    const standing = w.units.some(u => u.id === g.id && u.hp > 0);
    return [
      slot('q', { type: 'gate', action: 'toggle', site }, g.open ? 'Close gate' : 'Open gate', { detail: `${GATES.toggleGold} gold`, reason: !standing ? 'Gate is breached' : p.gold < GATES.toggleGold ? `Needs ${GATES.toggleGold} gold` : undefined }),
      slot('w', { type: 'gate', action: 'repair', site }, 'Rebuild gate', { detail: cost(GATES.repair), reason: standing ? 'Gate is standing' : !afford(p, GATES.repair) ? 'Not enough resources' : undefined }),
      slot('e', { type: 'gate', action: 'tower', site }, 'Build tower', { detail: cost(GATES.tower), reason: towerReason(w, site, team) ?? undefined }),
    ];
  }
  return [];
}
