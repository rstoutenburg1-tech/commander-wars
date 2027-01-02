import { priorityOptions, selectedRegiments, targetPriorities, type Priority } from '../combat';
import { SUPPORT, keepUpgradeReason, structureUpgradeReason, structureUpgradeSpec, supportReason, unlocked, unlockRequirement, type Support } from '../economy';
import { hasUnitFlag, isTroopDefinition, trainableTroopKinds, unitDefinition } from '../units';
import { abilityDefinition, learnedAbilities, type Ability } from '../abilities';
import { skillDescription, troopRoleDescription } from '../balance';
import type { Engagement, World } from './types';
import { kingdomCardKind, kingdomEscort, kingdomSlots, type KingdomCommand, type LinePlacement, type Placement } from '../kingdom';
import type { ActionRefusal } from './rally';
import { hasTerritoryPanel, STRUCTURES, structureName, territoryStructures, towerReason, type StructureId } from '../structures';

/** The 4×3 command grid, addressed by key position: QWER / ASDF / ZXCV. */
export const GRID_KEYS = ['q', 'w', 'e', 'r', 'a', 's', 'd', 'f', 'z', 'x', 'c', 'v'] as const;
export type GridKey = typeof GRID_KEYS[number];

/** Pop-up windows the HUD can open; the command card opens some of them. */
export type PanelId = 'hero' | 'items' | 'merchant' | 'workshop' | 'production' | 'regiment' | 'gate' | 'territory' | 'territories' | 'objectives';

export type Command =
  | { type: 'move' } | { type: 'stop' } | { type: 'hold' } | { type: 'attackMove' }
  | { type: 'retreat' }
  | { type: 'escort' } | { type: 'engagement'; value: Engagement } | { type: 'priority'; value: Priority } | { type: 'rejoin' }
  | { type: 'ability'; ability: Ability } | { type: 'panel'; panel: PanelId }
  | { type: 'upgradeStructure'; id: number } | { type: 'upgradeKeep' } | { type: 'troop'; kind: string } | { type: 'support'; support: Support }
  | { type: 'gate'; action: 'lock' | 'holdOpen' | 'auto' | 'repair' | 'tower'; site: number }
  | { type: 'territoryRegiment'; site: number; index: number }
  | KingdomCommand;

export interface CommandSlot {
  key: GridKey; command: Command; label: string;
  /** Short state or cost shown under the label, e.g. "3 per wave" or "180g / 40w / 30o". */
  detail?: string;
  /** One or two sentences for the tooltip. */
  description?: string;
  /** Why the command can't run right now; absent when it can. */
  reason?: string;
  active?: boolean;
  /** Kingdom (ADR 0016): the icon key where the command's type does not say it, the reason's code, and what a press needs. */
  icon?: string;
  refusal?: ActionRefusal;
  needsPoint?: boolean;
  needsTarget?: boolean;
  place?: Placement;
  line?: LinePlacement;
  clientOnly?: boolean;
}

/** Kingdom adds `builder`, `building:<building id>`, `wall`, `tower`, `site` and `worker`: the client keeps a slot order for each. */
export type CardKind = 'none' | 'troops' | 'hero' | 'structure' | 'keep' | 'gate' | 'builder' | `building:${string}` | 'wall' | 'tower' | 'site' | 'worker';
/** `armed`: the id of the slot that has been pressed once and acts on a second press. */
export interface CardContext { ids: ReadonlySet<number>; regiments?: readonly number[]; gateSite?: number; territorySite?: number; armed?: string }

const ENGAGEMENTS: Engagement[] = ['aggressive', 'defensive', 'charge'];
const ENGAGEMENT_NAMES: Record<Engagement, string> = { aggressive: 'Aggressive', defensive: 'Defensive', charge: 'Charge' };
export const nextEngagement = (e: Engagement) => ENGAGEMENTS[(ENGAGEMENTS.indexOf(e) + 1) % ENGAGEMENTS.length];
export const nextPriority = (p: Priority, kingdom = false) => { const all = priorityOptions(kingdom).map(([id]) => id); return all[(all.indexOf(p) + 1) % all.length]; };

function upgradeTip(structure: StructureId, balance: World['balance']) {
  return (STRUCTURES[structure].upgradeTip ?? '').replace('{musketeerBarracksTier}', String(balance.tuning.economy.musketeerBarracksTier))
    .replace('{knightBarracksTier}', String(balance.tuning.economy.knightBarracksTier));
}
function supportTip(support: Support, balance: World['balance']) {
  if (support === 'resupply') return `With the hero at least ${balance.tuning.support.enemyDistance} units from enemies, heal the hero and troops within ${balance.support.resupply.radius} units by ${Math.round(balance.support.resupply.heal * 100)}% and restore ${balance.support.resupply.cohesion} cohesion.`;
  return `Archers and musketeers deal ${Math.round(balance.attackModifiers.siege * 100)}% damage to gates and keeps for ${balance.support.siege.duration} seconds.`;
}
function territoryStructureTip(structure: StructureId, balance: World['balance']) {
  const definition = STRUCTURES[structure];
  if (!definition.income) return definition.capturedTerritoryTip ?? '';
  return `+${balance.rules.incomeRates[definition.income][1]} ${definition.income} per second.`;
}

export function cardKind(w: World, team: number, ctx: CardContext): CardKind {
  if (w.kingdom) return kingdomCardKind(w, team, ctx);
  if (ctx.gateSite !== undefined) return 'gate';
  if (ctx.territorySite !== undefined && hasTerritoryPanel(w, ctx.territorySite) && w.territories[ctx.territorySite].owner === team && !w.players[team].eliminated) return 'structure';
  const units = w.units.filter(u => ctx.ids.has(u.id) && u.team === team && u.hp > 0);
  if (units.some(u => isTroopDefinition(u.kind)) || !units.length && ctx.regiments?.length) return 'troops';
  if (units.some(u => hasUnitFlag(u.kind, 'hero'))) return 'hero';
  if (units.some(u => hasUnitFlag(u.kind, 'keep'))) return 'keep';
  if (ctx.ids.size === 1) {
    const s = w.structures.find(s => ctx.ids.has(s.id) && s.team === team);
    if (s && !w.players[team].eliminated) return 'structure';
  }
  return 'none';
}

const slot = (key: GridKey, command: Command, label: string, extra: Partial<CommandSlot> = {}): CommandSlot => ({ key, command, label, ...extra });
const priceText = (c: { gold: number; wood: number; ore: number }) => `${c.gold}g / ${c.wood}w / ${c.ore}o`;
const afford = (p: World['players'][number], c: { gold: number; wood: number; ore: number }) => p.gold >= c.gold && p.wood >= c.wood && p.ore >= c.ore;

function orderRow(kingdom: boolean): CommandSlot[] {
  return [
    slot('q', { type: 'move' }, 'Move', { description: 'Click the ground to move there. Hold Shift to keep giving move orders.' }),
    slot('w', { type: 'stop' }, 'Stop', { description: 'Halt where they stand. They still fight enemies that come close.' }),
    slot('e', { type: 'hold' }, 'Hold', { description: `Stand ground and fight only within weapon range.${kingdom ? '' : ' Holding the hero also stops its escorts.'}` }),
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
    const engagement = same(r => r.engagement), priority = same(r => r.priority);
    const detached = w.units.some(u => ctx.ids.has(u.id) && u.team === team && u.hp > 0 && isTroopDefinition(u.kind) && u.tactical && u.garrison === undefined);
    const noRegiment = regiments.length ? undefined : 'Select troops first';
    return kingdomEscort(w, team, ctx, 'troops', [
      ...orderRow(!!w.kingdom),
      // Kingdom: nobody follows the hero (ADR 0017); he calls with Summon.
      ...w.kingdom ? [] : [slot('z', { type: 'escort' }, 'Escort hero', { reason: hero ? undefined : 'Hero is down', description: 'The selected regiments follow and guard the hero until they get their own order.' })],
      slot('x', { type: 'engagement', value: nextEngagement(engagement ?? 'charge') }, 'Engagement', { detail: engagement ? ENGAGEMENT_NAMES[engagement] : regiments.length ? 'Mixed' : undefined, reason: noRegiment, description: 'Cycle how far the regiment chases enemies: Aggressive, Defensive or Charge.' }),
      slot('c', { type: 'priority', value: nextPriority(priority ?? 'base', !!w.kingdom) }, 'Target priority', { detail: priority ? targetPriorities()[priority] : regiments.length ? 'Mixed' : undefined, reason: noRegiment, description: 'Cycle which enemies the regiment attacks first.' }),
      // The grid has twelve keys: Retreat gives way to Rejoin while detached soldiers are selected.
      detached ? slot('v', { type: 'rejoin' }, 'Rejoin', { description: "Send detached soldiers back to their regiment." })
        : slot('v', { type: 'retreat' }, 'Retreat', { description: 'Fall back toward your keep without stopping to fight.' }),
    ]);
  }
  if (kind === 'hero') {
    const learned = learnedAbilities(p), normal = learned.filter(a => abilityDefinition(a).hotkey.slot === 'normal');
    const abilityReason = (a: Ability) => !hero ? 'Hero is down' : w.paused ? 'Paused' : p.cooldowns[a] > 0 ? `Ready in ${Math.ceil(p.cooldowns[a])}s` : p.mana < w.balance.abilities[a].cost ? `Needs ${w.balance.abilities[a].cost} mana` : undefined;
    const ability = (key: GridKey, a: Ability) => slot(key, { type: 'ability', ability: a }, abilityDefinition(a).name, { detail: `${w.balance.abilities[a].cost} mana`, reason: abilityReason(a), description: `${skillDescription(a, w.balance, !!w.kingdom)} ${w.balance.abilities[a].cooldown}s cooldown.` });
    const slots = orderRow(!!w.kingdom);
    (['a', 's', 'd', 'f', 'z', 'x'] as const).forEach((key, i) => { if (normal[i]) slots.push(ability(key, normal[i])); });
    const ultimate = learned.find(a => abilityDefinition(a).hotkey.slot === 'ultimate');
    if (ultimate) slots.push(ability('c', ultimate));
    slots.push(slot('v', { type: 'panel', panel: 'hero' }, 'Hero menu', { detail: 'Skills & items', description: `Open skills, training, combat style${w.kingdom ? '' : ' and escort settings'}.` }));
    return kingdomEscort(w, team, ctx, 'hero', slots);
  }
  if (w.kingdom) return kingdomSlots(w, team, ctx, kind);
  if (kind === 'keep') {
    const next = w.balance.keepUpgrades[p.tier + 1];
    return [slot('q', { type: 'upgradeKeep' }, next ? 'Upgrade Keep' : 'Maximum level', { detail: next ? `${priceText(next.cost)} · ${next.time}s` : undefined, reason: keepUpgradeReason(w, team) ?? undefined, description: `Advance the keep: opens technology, raises the hero level cap by ${w.balance.tuning.hero.levelsPerTier} and adds ${Math.round(w.balance.tuning.hero.unitStatsPerTier * 100)}% to troop stats.` })];
  }
  if (kind === 'structure') {
    const s = (ctx.territorySite === undefined ? undefined : territoryStructures(w, ctx.territorySite)[0])
      ?? w.structures.find(s => ctx.ids.has(s.id) && s.team === team);
    if (!s) return [];
    const rules = w.balance.territoryRules[w.territories[s.site].kind];
    const sites = territoryStructures(w, s.site);
    const targets = Object.entries(rules.structureCardRows).flatMap(([key, target]) => {
      const selected = target === 'selected';
      const site = selected ? s : sites.find(candidate => candidate.structure === target);
      return site ? [{ key: key as GridKey, operation: selected ? 'upgrade' as const : 'build' as const, site }] : [];
    });
    const slots = targets.map(({ key, operation, site }) => {
      const definition = STRUCTURES[site.structure], spec = structureUpgradeSpec(w, site);
      const label = operation === 'build' ? `Build ${structureName(site.structure)}`
        : spec ? `${site.level ? 'Upgrade' : 'Develop'} ${structureName(site.structure)}` : 'Maximum level';
      const detail = operation === 'build' ? site.level ? 'Built' : spec ? priceText(spec.cost) : undefined
        : spec ? `${priceText(spec.cost)} · ${spec.time}s` : undefined;
      const description = operation === 'build'
        ? `${territoryStructureTip(site.structure, w.balance)} Takes ${spec?.time ?? 0}s.`
        : upgradeTip(site.structure, w.balance);
      return slot(key, { type: 'upgradeStructure', id: site.id }, label, {
        detail, reason: structureUpgradeReason(w, site, team) ?? undefined, description,
      });
    });
    if (rules.territoryPanel) {
      slots.push(slot('v', { type: 'panel', panel: 'territory' }, rules.territoryPanel.label, {
        detail: rules.territoryPanel.detail, description: rules.territoryPanel.description,
      }));
    }
    const definition = STRUCTURES[s.structure];
    if (rules.structureCommands.includes('production') && definition.producesTroops) {
      const full = Object.values(p.production.counts).reduce((a, b) => a + b, 0) >= w.balance.rules.maxCycleUnits;
      const troopKeys: GridKey[] = ['a', 's', 'd', 'f', 'z', 'x', 'c'];
      trainableTroopKinds().forEach((k, i) => {
        const definition = unitDefinition(k);
        slots.push(slot(troopKeys[i] ?? 'v', { type: 'troop', kind: k }, definition.hud.name, {
          detail: `${p.production.counts[k] ?? 0} per wave`, reason: !unlocked(w, team, k) ? unlockRequirement(w, k) : full ? 'Wave is full' : undefined,
          description: `Add one ${definition.hud.noun ?? k} to every wave (${priceText(w.balance.troopCosts[k])} each). ${troopRoleDescription(k, w.balance)} Shift or right-click removes one.`,
        }));
      });
      if (definition.command?.productionPanel) slots.push(slot('v', { type: 'panel', panel: definition.command.productionPanel }, 'Production', { detail: 'Waves & budget', description: 'Set the wave interval, gold reserve and which regiment new troops join.' }));
    }
    if (rules.structureCommands.includes('support') && definition.command?.supplies) {
      (Object.keys(SUPPORT) as Support[]).forEach((id, i) => slots.push(slot((['a', 's'] as const)[i], { type: 'support', support: id }, SUPPORT[id].name, { detail: priceText(w.balance.support[id].cost), reason: supportReason(w, team, id) ?? undefined, description: `${supportTip(id, w.balance)} ${w.balance.support[id].cooldown}s cooldown.` })));
    }
    if (rules.structureCommands.includes('workshop') && definition.command?.workshopPanel) {
      slots.push(slot('v', { type: 'panel', panel: 'workshop' }, 'Recipes', { detail: 'Craft gear', description: 'Open workshop recipes and army supplies.' }));
    }
    return slots;
  }
  if (kind === 'gate') {
    const site = ctx.gateSite!, g = w.gates.find(g => g.site === site && g.owner === team);
    if (!g) return [];
    const standing = w.units.some(u => u.id === g.id && u.hp > 0);
    return [
      slot('q', { type: 'gate', action: 'lock', site }, 'Lock', { detail: g.mode === 'locked' ? 'Active' : 'Free', reason: !standing ? 'Gate is breached' : g.mode === 'locked' ? 'Already locked' : undefined, description: 'Shut for everyone, your own troops too. Enemies and friends both stay out.' }),
      slot('w', { type: 'gate', action: 'holdOpen', site }, 'Hold open', { detail: g.mode === 'heldOpen' ? 'Active' : 'Free', reason: !standing ? 'Gate is breached' : g.mode === 'heldOpen' ? 'Already held open' : undefined, description: 'Stays open for anyone, enemies included.' }),
      slot('e', { type: 'gate', action: 'auto', site }, 'Auto', { detail: g.mode === 'auto' ? 'Active' : 'Free', reason: !standing ? 'Gate is breached' : g.mode === 'auto' ? 'Already on auto' : undefined, description: 'Opens for your troops, hero and allies as they come to it, and shuts when the way is clear of them.' }),
      slot('a', { type: 'gate', action: 'repair', site }, 'Rebuild gate', { detail: priceText(w.balance.gates.repair), reason: standing ? 'Gate is standing' : !afford(p, w.balance.gates.repair) ? 'Not enough resources' : undefined, description: 'Rebuild a breached gate to seal the approach again.' }),
      slot('s', { type: 'gate', action: 'tower', site }, 'Build tower', { detail: priceText(w.balance.gates.tower), reason: towerReason(w, site, team) ?? undefined, description: `${w.balance.gates.capacity} slots for archers or musketeers: +${w.balance.gates.rangeBonus} range, +${Math.round(w.balance.gates.damageBonus * 100)}% ranged damage and ${Math.round(w.balance.gates.mitigation * 100)}% protection. Takes ${w.balance.gates.towerTime}s.` }),
      slot('v', { type: 'panel', panel: 'gate' }, 'Garrison', { detail: 'Tower slots', description: "Station or dismount units on this gate's tower. Right-clicking the gate with ranged troops also stations them." }),
    ];
  }
  return [];
}
