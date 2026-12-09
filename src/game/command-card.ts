import { ABILITIES, FORMATIONS, GATES, OUTPOSTS, RULES, SKILLS, SUPPORT, TARGET_PRIORITIES, TROOP_COSTS, TROOP_ROLES, UPGRADES, isTroop, troopKinds, type Ability, type Building, type OutpostBuilding, type Support, type TroopKind } from './config';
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

/** Pop-up windows the HUD can open; the command card opens some of them. */
export type PanelId = 'hero' | 'items' | 'merchant' | 'workshop' | 'production' | 'regiment' | 'gate' | 'outpost' | 'territories' | 'objectives';

export type Command =
  | { type: 'move' } | { type: 'stop' } | { type: 'hold' } | { type: 'attackMove' }
  | { type: 'formation'; formation: Formation } | { type: 'retreat' }
  | { type: 'escort' } | { type: 'engagement'; value: Engagement } | { type: 'priority'; value: Priority } | { type: 'rejoin' }
  | { type: 'ability'; ability: Ability } | { type: 'panel'; panel: PanelId }
  | { type: 'upgrade'; building: Building } | { type: 'troop'; kind: TroopKind } | { type: 'support'; support: Support }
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

const FORMATION_TIPS: Record<Formation, string> = {
  line: 'Balanced formation at full speed.',
  wall: 'Slow, tight shield wall that blocks about half of frontal damage.',
  wedge: 'Fast, loose wedge for charging and flanking.',
};
const UPGRADE_TIPS: Record<Building, string> = {
  base: 'Advance the keep: opens technology, raises the hero level cap by 10 and adds 8% to troop stats.',
  barracks: 'Barracks 2 unlocks archers and musketeers; Barracks 3 unlocks knights.',
  crafting: 'Higher workshop levels unlock better recipes and siege ammunition.',
  goldmine: 'Develop the mine for more gold per second.',
  forest: 'Develop the forest for more wood per second.',
  quarry: 'Develop the quarry for more ore per second.',
};
const SUPPORT_TIPS: Record<Support, string> = {
  resupply: 'With the hero at least 22 units from enemies, heal the hero and troops within 18 units by 20% and restore 20 cohesion.',
  siege: 'Archers and musketeers deal 150% damage to gates and keeps for 35 seconds.',
};
const OUTPOST_TIPS: Record<OutpostBuilding, string> = {
  barracks: 'Raises extra paid waves here using your home barracks roster.',
  goldmine: '+4 gold per second.',
  forest: '+1.2 wood per second.',
  quarry: '+0.9 ore per second.',
};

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
      ...(['line', 'wall', 'wedge'] as Formation[]).map((f, i) => slot((['a', 's', 'd'] as const)[i], { type: 'formation', formation: f }, FORMATIONS[f].name, { active: formation === f, reason: noRegiment, description: FORMATION_TIPS[f] })),
      slot('f', { type: 'retreat' }, 'Retreat', { description: 'Fall back toward your keep without stopping to fight.' }),
      slot('z', { type: 'escort' }, 'Escort hero', { reason: hero ? undefined : 'Hero is down', description: 'The selected regiments follow and guard the hero until they get their own order.' }),
      slot('x', { type: 'engagement', value: nextEngagement(engagement ?? 'charge') }, 'Engagement', { detail: engagement ? ENGAGEMENT_NAMES[engagement] : regiments.length ? 'Mixed' : undefined, reason: noRegiment, description: 'Cycle how far the regiment chases enemies: Aggressive, Defensive or Charge.' }),
      slot('c', { type: 'priority', value: nextPriority(priority ?? 'base') }, 'Target priority', { detail: priority ? TARGET_PRIORITIES[priority] : regiments.length ? 'Mixed' : undefined, reason: noRegiment, description: 'Cycle which enemies the regiment attacks first.' }),
      slot('v', { type: 'rejoin' }, 'Rejoin', { reason: detached ? undefined : 'No detached soldiers selected', description: "Send detached soldiers back to their regiment's formation." }),
    ];
  }
  if (kind === 'hero') {
    const learned = learnedAbilities(p), normal = learned.filter(a => a !== 'ultimate');
    const abilityReason = (a: Ability) => !hero ? 'Hero is down' : w.paused ? 'Paused' : p.cooldowns[a] > 0 ? `Ready in ${Math.ceil(p.cooldowns[a])}s` : p.mana < ABILITIES[a].cost ? `Needs ${ABILITIES[a].cost} mana` : undefined;
    const ability = (key: GridKey, a: Ability) => slot(key, { type: 'ability', ability: a }, ABILITIES[a].name, { detail: `${ABILITIES[a].cost} mana`, reason: abilityReason(a), description: `${SKILLS[a].description} ${ABILITIES[a].cooldown}s cooldown.` });
    const slots = orderRow();
    (['a', 's', 'd', 'f', 'z', 'x'] as const).forEach((key, i) => { if (normal[i]) slots.push(ability(key, normal[i])); });
    if (learned.includes('ultimate')) slots.push(ability('c', 'ultimate'));
    slots.push(slot('v', { type: 'panel', panel: 'hero' }, 'Hero menu', { detail: 'Skills & items', description: 'Open skills, training, combat style and escort settings.' }));
    return slots;
  }
  if (kind === 'building') {
    const s = w.structures.find(s => ctx.ids.has(s.id))!, level = buildingLevel(p, s.building), next = UPGRADES[s.building][level + 1];
    const slots = [slot('q', { type: 'upgrade', building: s.building }, next ? `${level ? 'Upgrade' : 'Develop'} ${buildingNames[s.building]}` : 'Maximum level', { detail: next ? `${priceText(next.cost)} · ${next.time}s` : undefined, reason: upgradeReason(p, s.building) ?? undefined, description: UPGRADE_TIPS[s.building] })];
    if (s.building === 'barracks') {
      const full = Object.values(p.production.counts).reduce((a, b) => a + b, 0) >= RULES.maxCycleUnits;
      troopKinds.forEach((k, i) => slots.push(slot((['a', 's', 'd', 'f'] as const)[i], { type: 'troop', kind: k }, `${k[0].toUpperCase()}${k.slice(1)}`, {
        detail: `${p.production.counts[k]} per wave`, reason: !unlocked(p, k) ? `Requires Barracks ${k === 'knight' ? 3 : 2}` : full ? 'Wave is full' : undefined,
        description: `Add one ${k} to every wave (${priceText(TROOP_COSTS[k])} each). ${TROOP_ROLES[k]} Shift or right-click removes one.`,
      })));
      slots.push(slot('v', { type: 'panel', panel: 'production' }, 'Production', { detail: 'Waves & budget', description: 'Set the wave interval, gold reserve and which regiment new troops join.' }));
    }
    if (s.building === 'crafting') {
      (Object.keys(SUPPORT) as Support[]).forEach((id, i) => slots.push(slot((['a', 's'] as const)[i], { type: 'support', support: id }, SUPPORT[id].name, { detail: priceText(SUPPORT[id].cost), reason: supportReason(w, team, id) ?? undefined, description: `${SUPPORT_TIPS[id]} ${SUPPORT[id].cooldown}s cooldown.` })));
      slots.push(slot('v', { type: 'panel', panel: 'workshop' }, 'Recipes', { detail: 'Craft gear', description: 'Open workshop recipes and army supplies.' }));
    }
    return slots;
  }
  if (kind === 'outpost') {
    const s = w.structures.find(s => ctx.ids.has(s.id))!, t = w.territories[s.site];
    return [...(Object.keys(OUTPOSTS) as OutpostBuilding[]).slice(0, 4).map((b, i) => slot((['a', 's', 'd', 'f'] as const)[i], { type: 'outpost', building: b, site: s.site }, `Build ${buildingNames[b]}`, {
      detail: t.buildings[b] ? 'Built' : priceText(OUTPOSTS[b].cost), reason: outpostReason(w, s.site, b, team) ?? undefined, description: `${OUTPOST_TIPS[b]} Takes ${OUTPOSTS[b].time}s.`,
    })), slot('v', { type: 'panel', panel: 'outpost' }, 'Territory', { detail: 'Manage', description: 'See construction and choose the regiment for local waves.' })];
  }
  if (kind === 'gate') {
    const site = ctx.gateSite!, g = w.gates.find(g => g.site === site && g.owner === team);
    if (!g) return [];
    const standing = w.units.some(u => u.id === g.id && u.hp > 0);
    return [
      slot('q', { type: 'gate', action: 'toggle', site }, g.open ? 'Close gate' : 'Open gate', { detail: `${GATES.toggleGold} gold`, reason: !standing ? 'Gate is breached' : p.gold < GATES.toggleGold ? `Needs ${GATES.toggleGold} gold` : undefined, description: 'Closed gates stop all ground troops and attacks across the approach.' }),
      slot('w', { type: 'gate', action: 'repair', site }, 'Rebuild gate', { detail: priceText(GATES.repair), reason: standing ? 'Gate is standing' : !afford(p, GATES.repair) ? 'Not enough resources' : undefined, description: 'Rebuild a breached gate to seal the approach again.' }),
      slot('e', { type: 'gate', action: 'tower', site }, 'Build tower', { detail: priceText(GATES.tower), reason: towerReason(w, site, team) ?? undefined, description: `${GATES.capacity} slots for archers, musketeers or the hero: +${GATES.rangeBonus} range, +25% ranged damage and 35% protection. Takes ${GATES.towerTime}s.` }),
      slot('v', { type: 'panel', panel: 'gate' }, 'Garrison', { detail: 'Tower slots', description: "Station or dismount units on this gate's tower. Right-clicking the gate with ranged troops also stations them." }),
    ];
  }
  return [];
}
