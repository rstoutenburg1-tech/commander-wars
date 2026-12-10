import type { World, Structure } from '../game/types';
import { structureName, territoryStructures } from '../game/structures';
import { STRUCTURES } from '../game/structure-registry';
import { costText, cycleCost } from '../game/economy';
import { unitDefinition, trainableTroopKinds } from '../game/unit-registry';
import { ITEMS, TEAMS } from '../game/config';

const troopName = (kind: string) => unitDefinition(kind).hud.name;
const troopPlural = (kind: string) => unitDefinition(kind).hud.plural ?? `${troopName(kind).toLowerCase()}s`;

export function structureHudState(w: World, s: Structure) {
  const p = w.players[s.team], level = s.level;
  const title = `${structureName(s.structure)} · ${level ? `Level ${level}` : 'Undeveloped site'}`;
  const progress = s.construction ? `Upgrading · ${Math.ceil(s.construction.remaining)}s` : '';
  const definition = STRUCTURES[s.structure];
  if (definition.producesTroops) {
    const wave = trainableTroopKinds().filter(kind => p.production.counts[kind]).map(kind => `${p.production.counts[kind]} ${p.production.counts[kind] === 1 ? troopName(kind).toLowerCase() : troopPlural(kind)}`).join(', ') || 'empty';
    return { title, stats: `Wave: ${wave} · ${costText(cycleCost(w, p))}`, extra: p.production.interval ? `${p.production.status} · next wave in ${Math.ceil(p.production.timer)}s` : 'Production paused', progress };
  }
  if (definition.command?.workshopPanel) return {
    title, stats: p.craft ? `Crafting ${ITEMS[p.craft.item].name} · ${Math.ceil(p.craft.remaining)}s` : 'Ready to craft',
    extra: p.siegeUntil > w.time ? `Siege ammunition active · ${Math.ceil(p.siegeUntil - w.time)}s left` : 'Army supplies are on the command card.', progress,
  };
  const resource = definition.income;
  const rate = resource ? w.balance.rules.incomeRates[resource][level] ?? 0 : 0;
  return { title, stats: `${rate} ${resource ?? ''} per second`, extra: 'Upgrades keep producing at the old rate until complete.', progress };
}

export function territoryHudState(w: World, site: number) {
  const selection = w.balance.territoryRules[w.territories[site].kind].territoryPanel?.selection;
  if (!selection) return { stats: '', extra: '' };
  const sites = territoryStructures(w, site), active = sites.filter(s => s.level > 0);
  const producer = active.find(s => STRUCTURES[s.structure].producesTroops), job = sites.find(s => s.construction);
  return {
    stats: `${selection.statsPrefix}${active.map(s => structureName(s.structure)).join(', ') || selection.emptyStats}${producer ? selection.nextWave.replace('{seconds}', String(Math.ceil(producer.spawnTimer ?? 0))) : ''}`,
    extra: job?.construction
      ? selection.construction.replace('{building}', structureName(job.structure)).replace('{seconds}', String(Math.ceil(job.construction.remaining)))
      : selection.idleExtra,
  };
}

export function structureSelectionHudState(w: World, s: Structure) {
  const profile = w.balance.territoryRules[w.territories[s.site].kind], panel = profile.territoryPanel;
  const definition = STRUCTURES[s.structure], display = structureHudState(w, s);
  const territory = panel ? territoryHudState(w, s.site) : undefined;
  const actions = [
    definition.command?.productionPanel ? '<button type="button" data-panel="production">Production settings</button>' : '',
    definition.command?.workshopPanel ? '<button type="button" data-panel="workshop">Recipes & supplies</button>' : '',
    definition.command?.heroEquipment ? '<button type="button" data-panel="items">Hero equipment</button>' : '',
  ].join('');
  return {
    title: panel ? panel.selection.title.replace('{team}', TEAMS[s.site].name) : display.title,
    stats: territory?.stats ?? display.stats, extra: territory?.extra ?? display.extra,
    portrait: panel ? unitDefinition('base').hud.portrait : definition.quickSelectGlyph,
    portraitClass: panel?.selection.portraitClass ?? `kind-${s.structure}`,
    progress: panel ? undefined : s.construction,
    actions: panel
      ? `<button type="button" data-panel="territory">${panel.selection.manageLabel}</button><button type="button" data-gate-site="${s.site}">${panel.selection.capturedGateLabel}</button>`
      : actions,
  };
}
