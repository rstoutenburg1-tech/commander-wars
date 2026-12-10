import { FORMATIONS, OUTPOSTS, SUPPORT, TARGET_PRIORITIES, isTroop, trainableTroopKinds, type Ability, type Building, type OutpostBuilding, type Support } from './config';
import { abilityDefinition } from './ability-registry';
import { skillDescription, troopRoleDescription } from './balance-text';
import type { Engagement, Formation, Priority, World } from './types';
import { buildingLevel, unlocked, upgradeReason } from './economy';
import { buildingNames } from './structures';
import { towerReason } from './gates';
import { outpostReason } from './outposts';
import { supportReason } from './support';
import { learnedAbilities } from './hotkeys';
import { selectedRegiments } from './formations';
import { hasUnitFlag, unitDefinition } from './unit-registry';

/** The 4×3 command grid, addressed by key position: QWER / ASDF / ZXCV. */
export const GRID_KEYS = ['q', 'w', 'e', 'r', 'a', 's', 'd', 'f', 'z', 'x', 'c', 'v'] as const;
export type GridKey = typeof GRID_KEYS[number];

/** Pop-up windows the HUD can open; the command card opens some of them. */
export type PanelId = 'hero' | 'items' | 'merchant' | 'workshop' | 'production' | 'regiment' | 'gate' | 'outpost' | 'territories' | 'objectives';

export type Command =
  | { type: 'move' } | { type: 'stop' } | { type: 'hold' } | { type: 'attackMove' }
  | { type: 'formation'; formation: Formation } | { type: 'retreat' }
  | { type: 'escort' } | { type: 'engagement'; value: Engagement } | { type: 'priority'; value: Priority } | { type: 'rejoin' }
  | { type: 'ability'; ability: Ability } | { type: 'panel'; panel: PanelId }
  | { type: 'upgrade'; building: Building } | { type: 'troop'; kind: string } | { type: 'support'; support: Support }
  | { type: 'gate'; action: 'toggle' | 'repair' | 'tower'; site: number }
  | { type: 'outpost'; building: OutpostBuilding; site: number };

export interface CommandSlot {
  key: GridKey; command: Command; label: string;
  /** Short state or cost shown under the label, e.g. "3 per wave" or "180g / 40w / 30o". */
  detail?: string;
  /** One or two sentences for the tooltip. */
  description?: string;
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

const formationTip = (formation: Formation, balance: World['balance']) => formation === 'wall'
  ? `Slow, tight shield wall that blocks ${Math.round(balance.formations.wall.frontalReduction * 100)}% of frontal damage.`
  : formation === 'line' ? 'Balanced formation at full speed.' : 'Fast, loose wedge for charging and flanking.';
function upgradeTip(building: Building, balance: World['balance']) {
  if (building === 'base') return `Advance the keep: opens technology, raises the hero level cap by ${balance.tuning.hero.levelsPerTier} and adds ${Math.round(balance.tuning.hero.unitStatsPerTier * 100)}% to troop stats.`;
  if (building === 'barracks') return `Barracks ${balance.tuning.economy.musketeerBarracksTier} unlocks archers and musketeers; Barracks ${balance.tuning.economy.knightBarracksTier} unlocks knights.`;
  if (building === 'crafting') return 'Higher workshop levels unlock better recipes and siege ammunition.';
  if (building === 'goldmine') return 'Develop the mine for more gold per second.';
  if (building === 'forest') return 'Develop the forest for more wood per second.';
  return 'Develop the quarry for more ore per second.';
}
function supportTip(support: Support, balance: World['balance']) {
  if (support === 'resupply') return `With the hero at least ${balance.tuning.support.enemyDistance} units from enemies, heal the hero and troops within ${balance.support.resupply.radius} units by ${Math.round(balance.support.resupply.heal * 100)}% and restore ${balance.support.resupply.cohesion} cohesion.`;
  return `Archers and musketeers deal ${Math.round(balance.attackModifiers.siege * 100)}% damage to gates and keeps for ${balance.support.siege.duration} seconds.`;
}
function outpostTip(building: OutpostBuilding, balance: World['balance']) {
  if (building === 'barracks') return 'Raises extra paid waves here using your home barracks roster.';
  const resource = building === 'goldmine' ? 'goldmine' : building;
  const label = building === 'goldmine' ? 'gold' : building === 'forest' ? 'wood' : 'ore';
  return `+${balance.rules.incomeRates[resource][1]} ${label} per second.`;
}

export function cardKind(w: World, team: number, ctx: CardContext): CardKind {
  if (ctx.gateSite !== undefined) return 'gate';
  const units = w.units.filter(u => ctx.ids.has(u.id) && u.team === team && u.hp > 0);
  if (units.some(u => isTroop(u.kind)) || !units.length && ctx.regiments?.length) return 'troops';
  if (units.some(u => hasUnitFlag(u.kind, 'hero'))) return 'hero';
  if (ctx.ids.size === 1) {
    const s = w.structures.find(s => ctx.ids.has(s.id) && s.team === team);
    if (s && !w.players[team].eliminated) return w.territories[s.site].captured ? 'outpost' : 'building';
  }
  return 'none';
}

const slot = (key: GridKey, command: Command, label: string, extra: Partial<CommandSlot> = {}): CommandSlot => ({ key, command, label, ...extra });
const priceText = (c: { gold: number; wood: number; ore: number }) => `${c.gold}g / ${c.wood}w / ${c.ore}o`;
const afford = (p: World['players'][number], c: { gold: number; wood: number; ore: number }) => p.gold >= c.gold && p.wood >= c.wood && p.ore >= c.ore;

function orderRow(): CommandSlot[] {
  return [
    slot('q', { type: 'move' }, 'Move', { description: 'Click the ground to move there. Hold Shift to keep giving move orders.' }),
    slot('w', { type: 'stop' }, 'Stop', { description: 'Halt where they stand. They still fight enemies that come close.' }),
    slot('e', { type: 'hold' }, 'Hold', { description: 'Stand ground and fight only within weapon range. Holding the hero also stops its escorts.' }),
    slot('r', { type: 'attackMove' }, 'Attack-move', { description: 'Click the ground to advance and fight anything on the way, or click an enemy to attack it.' }),
  ];
}

/** Commands for the current selection; at most one per grid key. */
export function commandCard(w: World, team: number, ctx: CardContext): CommandSlot[] {
  const p = w.players[team], kind = cardKind(w, team, ctx);
  const hero = w.units.find(u => u.team === team && hasUnitFlag(u.kind, 'hero') && u.hp > 0);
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
      ...(['line', 'wall', 'wedge'] as Formation[]).map((f, i) => slot((['a', 's', 'd'] as const)[i], { type: 'formation', formation: f }, FORMATIONS[f].name, { active: formation === f, reason: noRegiment, description: formationTip(f, w.balance) })),
      slot('f', { type: 'retreat' }, 'Retreat', { description: 'Fall back toward your keep without stopping to fight.' }),
      slot('z', { type: 'escort' }, 'Escort hero', { reason: hero ? undefined : 'Hero is down', description: 'The selected regiments follow and guard the hero until they get their own order.' }),
      slot('x', { type: 'engagement', value: nextEngagement(engagement ?? 'charge') }, 'Engagement', { detail: engagement ? ENGAGEMENT_NAMES[engagement] : regiments.length ? 'Mixed' : undefined, reason: noRegiment, description: 'Cycle how far the regiment chases enemies: Aggressive, Defensive or Charge.' }),
      slot('c', { type: 'priority', value: nextPriority(priority ?? 'base') }, 'Target priority', { detail: priority ? TARGET_PRIORITIES[priority] : regiments.length ? 'Mixed' : undefined, reason: noRegiment, description: 'Cycle which enemies the regiment attacks first.' }),
      slot('v', { type: 'rejoin' }, 'Rejoin', { reason: detached ? undefined : 'No detached soldiers selected', description: "Send detached soldiers back to their regiment's formation." }),
    ];
  }
  if (kind === 'hero') {
    const learned = learnedAbilities(p), normal = learned.filter(a => abilityDefinition(a).hotkey.slot === 'normal');
    const abilityReason = (a: Ability) => !hero ? 'Hero is down' : w.paused ? 'Paused' : p.cooldowns[a] > 0 ? `Ready in ${Math.ceil(p.cooldowns[a])}s` : p.mana < w.balance.abilities[a].cost ? `Needs ${w.balance.abilities[a].cost} mana` : undefined;
    const ability = (key: GridKey, a: Ability) => slot(key, { type: 'ability', ability: a }, abilityDefinition(a).name, { detail: `${w.balance.abilities[a].cost} mana`, reason: abilityReason(a), description: `${skillDescription(a, w.balance)} ${w.balance.abilities[a].cooldown}s cooldown.` });
    const slots = orderRow();
    (['a', 's', 'd', 'f', 'z', 'x'] as const).forEach((key, i) => { if (normal[i]) slots.push(ability(key, normal[i])); });
    const ultimate = learned.find(a => abilityDefinition(a).hotkey.slot === 'ultimate');
    if (ultimate) slots.push(ability('c', ultimate));
    slots.push(slot('v', { type: 'panel', panel: 'hero' }, 'Hero menu', { detail: 'Skills & items', description: 'Open skills, training, combat style and escort settings.' }));
    return slots;
  }
  if (kind === 'building') {
    const s = w.structures.find(s => ctx.ids.has(s.id))!, level = buildingLevel(p, s.building), next = w.balance.upgrades[s.building][level + 1];
    const slots = [slot('q', { type: 'upgrade', building: s.building }, next ? `${level ? 'Upgrade' : 'Develop'} ${buildingNames[s.building]}` : 'Maximum level', { detail: next ? `${priceText(next.cost)} · ${next.time}s` : undefined, reason: upgradeReason(p, s.building, w.balance) ?? undefined, description: upgradeTip(s.building, w.balance) })];
    if (s.building === 'barracks') {
      const full = Object.values(p.production.counts).reduce((a, b) => a + b, 0) >= w.balance.rules.maxCycleUnits;
      const troopKeys: GridKey[] = ['a', 's', 'd', 'f', 'z', 'x', 'c'];
      trainableTroopKinds().forEach((k, i) => {
        const definition = unitDefinition(k), required = definition.unlock ? w.balance.tuning.economy[definition.unlock] : undefined;
        slots.push(slot(troopKeys[i] ?? 'v', { type: 'troop', kind: k }, definition.hud.name, {
          detail: `${p.production.counts[k] ?? 0} per wave`, reason: !unlocked(p, k, w.balance) ? `Requires Barracks ${required}` : full ? 'Wave is full' : undefined,
          description: `Add one ${definition.hud.noun ?? k} to every wave (${priceText(w.balance.troopCosts[k])} each). ${troopRoleDescription(k, w.balance)} Shift or right-click removes one.`,
        }));
      });
      slots.push(slot('v', { type: 'panel', panel: 'production' }, 'Production', { detail: 'Waves & budget', description: 'Set the wave interval, gold reserve and which regiment new troops join.' }));
    }
    if (s.building === 'crafting') {
      (Object.keys(SUPPORT) as Support[]).forEach((id, i) => slots.push(slot((['a', 's'] as const)[i], { type: 'support', support: id }, SUPPORT[id].name, { detail: priceText(w.balance.support[id].cost), reason: supportReason(w, team, id) ?? undefined, description: `${supportTip(id, w.balance)} ${w.balance.support[id].cooldown}s cooldown.` })));
      slots.push(slot('v', { type: 'panel', panel: 'workshop' }, 'Recipes', { detail: 'Craft gear', description: 'Open workshop recipes and army supplies.' }));
    }
    return slots;
  }
  if (kind === 'outpost') {
    const s = w.structures.find(s => ctx.ids.has(s.id))!, t = w.territories[s.site];
    return [...(Object.keys(OUTPOSTS) as OutpostBuilding[]).slice(0, 4).map((b, i) => slot((['a', 's', 'd', 'f'] as const)[i], { type: 'outpost', building: b, site: s.site }, `Build ${buildingNames[b]}`, {
      detail: t.buildings[b] ? 'Built' : priceText(w.balance.outposts[b].cost), reason: outpostReason(w, s.site, b, team) ?? undefined, description: `${outpostTip(b, w.balance)} Takes ${w.balance.outposts[b].time}s.`,
    })), slot('v', { type: 'panel', panel: 'outpost' }, 'Territory', { detail: 'Manage', description: 'See construction and choose the regiment for local waves.' })];
  }
  if (kind === 'gate') {
    const site = ctx.gateSite!, g = w.gates.find(g => g.site === site && g.owner === team);
    if (!g) return [];
    const standing = w.units.some(u => u.id === g.id && u.hp > 0);
    return [
      slot('q', { type: 'gate', action: 'toggle', site }, g.open ? 'Close gate' : 'Open gate', { detail: `${w.balance.gates.toggleGold} gold`, reason: !standing ? 'Gate is breached' : p.gold < w.balance.gates.toggleGold ? `Needs ${w.balance.gates.toggleGold} gold` : undefined, description: 'Closed gates stop all ground troops and attacks across the approach.' }),
      slot('w', { type: 'gate', action: 'repair', site }, 'Rebuild gate', { detail: priceText(w.balance.gates.repair), reason: standing ? 'Gate is standing' : !afford(p, w.balance.gates.repair) ? 'Not enough resources' : undefined, description: 'Rebuild a breached gate to seal the approach again.' }),
      slot('e', { type: 'gate', action: 'tower', site }, 'Build tower', { detail: priceText(w.balance.gates.tower), reason: towerReason(w, site, team) ?? undefined, description: `${w.balance.gates.capacity} slots for archers, musketeers or the hero: +${w.balance.gates.rangeBonus} range, +${Math.round(w.balance.gates.damageBonus * 100)}% ranged damage and ${Math.round(w.balance.gates.mitigation * 100)}% protection. Takes ${w.balance.gates.towerTime}s.` }),
      slot('v', { type: 'panel', panel: 'gate' }, 'Garrison', { detail: 'Tower slots', description: "Station or dismount units on this gate's tower. Right-clicking the gate with ranged troops also stations them." }),
    ];
  }
  return [];
}
