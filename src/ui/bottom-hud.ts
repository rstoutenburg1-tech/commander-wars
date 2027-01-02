import { ITEMS, consumablePrice, inMerchantZone, isConsumableId, quickBuyConsumable, atMerchant, craftReason, trainingReason, type ConsumableId, type ItemId, type ItemSlot, type Training } from '../game/items';
import { PLAYER_TIER_TITLES, TEAMS, spawn, localPlayer, allied, type PanelId, type World, type Engagement, type Order, type Unit } from '../game/core';
import { abilityRank, isShopTomeId, shopTomeDefinition, skillDefinition, skillDefinitions, skillPoints, skillReason, activeSlots, type SkillId } from '../game/abilities';
import { priorityOptions, targetPriorities, type Priority } from '../game/combat';
import { isTroopDefinition, trainableTroopKinds, maxMana, refreshStats, xpRequired, hasUnitFlag, isBuilderKind, isCommandable, unitDefinition, unitDefinitionWithFlag, unitHudInfo, type TroopKind } from '../game/units';
import { troopCap } from '../game/kingdom';
import { cycleCost, costText, productionBurn, resourceIncome, unlocked, unlockRequirement, supportReason, type Support } from '../game/economy';
import { troopRoleDescription, type Balance } from '../game/balance';
import { hasTerritoryPanel, playerStructureRoleLevel, selectedStructure, gatePosition, STRUCTURES, type StructureId } from '../game/structures';
import type { Input } from '../view/input';
import type { Battlefield } from '../view/cartoon-battlefield';
import { TEAM_BEASTS, teamHex } from '../view/team-palette';
import { healthBarColor } from '../view/hud-palette';
import { resolveInitialQuality, type Quality } from '../view/graphics';
import { heroProgressionPanel, equipmentPanel, merchantPanel, workshopPanel } from './hero-panels';
import { gatePanel, territoriesPanel, territoryPanel, updateGatePanel, updateTerritoryPanel } from './territory-panels';
import { CommandCardView } from './command-card';
import { Minimap } from './minimap';
import { Tooltip, escapeHtml } from './tooltip';
import { structureSelectionHudState } from './structure-display';
import { GameMenu, savedDamageNumbers, savedQuality, savedScreenShake } from './game-menu';

const setText = (id: string, value: string) => { const e = document.getElementById(id); if (e && e.textContent !== value) e.textContent = value; };
const setBar = (id: string, value: number, max: number) => {
  const e = document.getElementById(id);
  if (!e) return;
  const fraction = max ? value / max : 0;
  e.style.width = `${Math.max(0, Math.min(100, fraction * 100)).toFixed(1)}%`;
  if (id === 'info-hp-fill' || id === 'hero-mini-hp') e.style.setProperty('--health-color', healthBarColor(fraction));
};
const pct = (value: number, max: number) => `${Math.max(0, Math.min(100, max ? value / max * 100 : 0)).toFixed(0)}%`;

const unitName = (kind: string) => unitHudInfo(kind).name;
const unitNoun = (kind: string) => unitDefinition(kind).hud.noun ?? kind;
const unitPlural = (kind: string) => unitDefinition(kind).hud.plural ?? `${unitName(kind).toLowerCase()}s`;
const PANEL_TITLES: Record<PanelId, string> = {
  hero: 'Hero · skills & training', items: 'Hero · equipment', merchant: 'Merchant', workshop: 'Workshop', production: 'Barracks · production',
  regiment: 'Regiment settings', gate: 'Gate & tower', territory: 'Captured territory', territories: 'Captured bases', objectives: 'Central objectives',
};
/** Quick-select buttons beside the command card. */
function baseButtons() { return [
  { attr: 'data-select-keep', glyph: unitDefinitionWithFlag('keep').hud.portrait, tip: 'Keep (K): upgrades and technology' },
  ...Object.values(STRUCTURES).map(definition => ({ attr: `data-select="${definition.id}"`, glyph: definition.quickSelectGlyph, tip: definition.quickSelectTip })),
  { attr: 'data-action="gate"', glyph: unitDefinitionWithFlag('gate').hud.portrait, tip: 'Your gate and tower' },
  { attr: 'data-panel="territories"', glyph: '⚐', tip: 'Captured bases' },
  { attr: 'data-panel="merchant"', glyph: '⚖', tip: 'Merchant: buy, sell and tomes' },
  { attr: 'data-panel="objectives"', glyph: '☗', tip: 'Central objectives: Iron Golem and trade' },
]; }

/** The markup the HUD fills in. The battlefield canvas goes into #battlefield. */
export function hudMarkup(online: boolean, balance: Balance) {
  const regimentCount = balance.rules.regimentCount;
  return `
    <header id="top-strip" class="theme-steel">
      <div class="brand"><strong>COMMANDER WARS</strong><span id="network-status">${online ? 'Online match' : 'Practice match'}</span></div>
      <div class="resources" aria-label="Resources">
        <span class="res gold" data-tip="Gold: troops, upgrades and gear"><i>●</i><b id="res-gold"></b><small id="rate-gold"></small></span>
        <span class="res wood" data-tip="Wood: buildings and gear"><i>♣</i><b id="res-wood"></b><small id="rate-wood"></small></span>
        <span class="res ore" data-tip="Ore: advanced troops, upgrades and gear"><i>▲</i><b id="res-ore"></b><small id="rate-ore"></small></span>
        <span class="res supply" data-tip="Army supply: living troops / army cap. Waves skip troops above the cap."><i>⚔</i><b id="res-supply"></b></span>
      </div>
      <div class="top-right"><span id="time" data-tip="Match time"></span><button type="button" id="menu-button" class="theme-button theme-button--quiet" data-tip="Controls, tips, graphics, pause and leave (F10)">Menu <kbd>F10</kbd></button></div>
    </header>
    <main id="battlefield">
      <div id="paused-banner" class="theme-timber" hidden>Paused <button type="button" id="resume">Resume</button></div>
      <div id="network-notice" class="theme-timber" hidden role="status"><span></span><button id="reconnect" hidden>Reconnect</button></div>
      <section id="panel-window" class="theme-frame" hidden role="dialog" aria-labelledby="panel-title"><span class="theme-frame__fitting theme-frame__fitting--tl" aria-hidden="true"></span><span class="theme-frame__fitting theme-frame__fitting--tr" aria-hidden="true"></span><span class="theme-frame__fitting theme-frame__fitting--bl" aria-hidden="true"></span><span class="theme-frame__fitting theme-frame__fitting--br" aria-hidden="true"></span><header class="theme-timber"><h2 id="panel-title"></h2><button type="button" data-close-panel aria-label="Close window">✕</button></header><div id="panel-body" class="theme-timber"></div></section>
      <div id="group-bar" role="toolbar" aria-label="Hero and regiments">
        <button type="button" data-action="hero" class="group-hero" data-tip="Select the hero (Tab) · press twice to center the camera"><span>${unitDefinitionWithFlag('hero').hud.portrait}</span><i class="mini-hp"><b id="hero-mini-hp"></b></i></button>
        ${Array.from({ length: regimentCount }, (_, i) => `<button type="button" data-regiment="${i}"><kbd>${i + 1}</kbd><span></span></button>`).join('')}
        <button type="button" data-action="army" data-tip="Select the whole army (0)"><kbd>0</kbd><span>All</span></button>
      </div>
      <div id="outcome" class="theme-stone" hidden></div>
    </main>
    <footer id="bottom-bar" class="theme-steel">
      <div id="minimap-slot"></div>
      <section id="info-panel" class="theme-steel" aria-live="polite">
        <header class="hud-leather-header theme-leather"><span id="team-jewel" class="hud-team-jewel" role="img"></span></header>
        <div id="info-content" class="info-content"></div>
      </section>
      <div id="base-buttons" role="toolbar" aria-label="Base buildings">${baseButtons().map(b => `<button type="button" ${b.attr} data-tip="${b.tip}">${b.glyph}</button>`).join('')}</div>
      <div id="card-slot"></div>
    </footer>`;
}

/**
 * Warcraft III–style HUD: resource strip on top; minimap, selection info and command
 * card along the bottom; pop-up windows for large panels; the F10 menu.
 */
export class HUD {
  private get team() { return localPlayer(this.w); }
  speed = 1; editingRegiment = 0;
  readonly card: CommandCardView; readonly minimap: Minimap; readonly menu: GameMenu; readonly tooltip: Tooltip;
  private infoKey = ''; private panelKey = ''; private wasTrading = false;
  private territorySite: number | null = null;
  private leave: () => void;
  private showcaseMode = false;

  constructor(private w: World, private input: Input, private view: Battlefield, opts: { online: boolean; leave: () => void; showcase?: boolean; quality?: Quality }) {
    const app = document.querySelector<HTMLElement>('#app')!;
    this.leave = opts.leave;
    this.showcaseMode = !!opts.showcase;
    const alliance = w.players[this.team]?.alliance ?? this.team;
    const jewel = document.querySelector<HTMLElement>('#team-jewel');
    if (jewel) {
      jewel.style.setProperty('--team-color', teamHex(alliance));
      jewel.setAttribute('aria-label', `${TEAMS[alliance]?.name ?? 'Team'} · ${TEAM_BEASTS[alliance as 0 | 1 | 2 | 3] ?? TEAM_BEASTS[0]} crest`);
    }
    document.querySelector<HTMLElement>('#group-bar')?.style.setProperty('--team-color', teamHex(alliance));
    this.tooltip = new Tooltip(app);
    this.card = new CommandCardView(document.querySelector('#card-slot')!, input, this.tooltip);
    this.minimap = new Minimap(document.querySelector('#minimap-slot')!, w, view, point => input.orderSelection('move', point));
    let damageNumbersEnabled = savedDamageNumbers();
    view.setDamageNumbersEnabled(damageNumbersEnabled);
    let screenShakeEnabled = savedScreenShake();
    view.setScreenShakeEnabled(screenShakeEnabled);
    view.setQuality(resolveInitialQuality(opts.quality, savedQuality()));
    this.menu = new GameMenu(app, document.querySelector('#battlefield')!, {
      balance: w.balance,
      teamColor: teamHex(alliance),
      canPause: !opts.online,
      isPaused: () => w.paused,
      togglePause: () => { if (!w.networked && w.winner === null) input.dispatch({ type: 'pause' }); },
      leave: opts.leave,
      setQuality: q => view.setQuality(q),
      damageNumbersEnabled: () => damageNumbersEnabled,
      setDamageNumbersEnabled: enabled => { damageNumbersEnabled = enabled; view.setDamageNumbersEnabled(enabled); },
      screenShakeEnabled: () => screenShakeEnabled,
      setScreenShakeEnabled: enabled => { screenShakeEnabled = enabled; view.setScreenShakeEnabled(enabled); },
      renderMatch: body => this.matchInfo(body),
    });
    document.querySelector('#menu-button')!.addEventListener('click', () => this.menu.show());
    document.querySelector('#resume')!.addEventListener('click', () => { if (w.paused && !w.networked) input.dispatch({ type: 'pause' }); });
    app.addEventListener('click', e => this.click((e.target as HTMLElement).closest('button'), e));
    app.addEventListener('change', e => this.change(e.target as HTMLInputElement));
    this.update();
  }

  // ── Clicks and form fields ────────────────────────────────────────────────
  private openPanel(panel: PanelId | null) { this.input.panel = panel; }
  private click(b: HTMLButtonElement | null, e: MouseEvent) {
    if (!b || b.closest('#command-card')) return;
    const w = this.w, input = this.input;
    if (b.hasAttribute('data-close-panel')) this.openPanel(null);
    if (b.dataset.unit) { const id = Number(b.dataset.unit); input.selectUnit(id, e.shiftKey); }
    if (b.hasAttribute('data-select-keep')) input.selectKeep();
    if (b.dataset.select) input.selectStructure(b.dataset.select as StructureId);
    if (b.dataset.gateSite !== undefined) { input.selectGate(Number(b.dataset.gateSite)); this.openPanel('gate'); }
    if (b.dataset.gateMode !== undefined) input.dispatch({ type: 'gate', action: b.dataset.gateMode as 'lock' | 'holdOpen' | 'auto', site: Number(b.dataset.gateSiteMode) });
    if (b.dataset.gateRepair !== undefined) { input.dispatch({ type: 'gate', action: 'repair', site: Number(b.dataset.gateRepair) }); input.selectGate(Number(b.dataset.gateRepair)); }
    if (b.dataset.gateTower !== undefined) input.dispatch({ type: 'gate', action: 'tower', site: Number(b.dataset.gateTower) });
    if (b.dataset.mount) input.dispatch({ type: 'garrison', site: input.activeGateSite, unit: Number(b.dataset.mount) });
    if (b.dataset.dismount) input.dispatch({ type: 'dismount', unit: Number(b.dataset.dismount) });
    if (b.dataset.territory !== undefined) { input.selectTerritory(Number(b.dataset.territory)); this.territorySite = Number(b.dataset.territory); this.openPanel('territory'); }
    if (b.dataset.structureSite) input.dispatch({ type: 'upgradeStructure', id: Number(b.dataset.structureSite) });
    if (b.dataset.panel) { const panel = b.dataset.panel as PanelId; this.openPanel(input.panel === panel && b.closest('#base-buttons, #info-panel') ? null : panel); }
    if (b.dataset.skill) input.dispatch({ type: 'skill', skill: b.dataset.skill as SkillId });
    if (b.dataset.training) input.dispatch({ type: 'training', training: b.dataset.training as Training });
    if (b.dataset.escortLayout) input.dispatch({ type: 'heroSetting', field: 'escortLayout', value: b.dataset.escortLayout });
    if (b.dataset.equip) input.dispatch({ type: 'equip', item: b.dataset.equip as ItemId });
    if (b.dataset.unequip) input.dispatch({ type: 'unequip', slot: b.dataset.unequip as ItemSlot });
    if (b.dataset.buyItem) input.dispatch({ type: 'buy', item: b.dataset.buyItem as ItemId });
    if (b.dataset.sellItem) input.dispatch({ type: 'sell', item: b.dataset.sellItem as ItemId });
    const consumable = b.dataset.consumable;
    if (consumable && (isConsumableId(consumable) || isShopTomeId(consumable))) input.dispatch({ type: 'consumable', item: consumable });
    if (b.dataset.troop) input.dispatch({ type: 'roster', kind: b.dataset.troop as TroopKind, delta: 1 });
    if (b.dataset.minus) input.dispatch({ type: 'roster', kind: b.dataset.minus as TroopKind, delta: -1 });
    if (b.dataset.craft) input.dispatch({ type: 'craft', item: b.dataset.craft as ItemId });
    if (b.dataset.support) input.dispatch({ type: 'support', support: b.dataset.support as Support });
    if (b.dataset.trade) input.dispatch(b.dataset.trade === 'buy' ? { type: 'consumable', item: quickBuyConsumable() } : { type: 'sell', item: b.dataset.trade === 'sell-sword' ? 'sword' : 'armor' });
    if (b.dataset.regiment !== undefined) {
      const index = Number(b.dataset.regiment);
      this.editingRegiment = index; input.selectRegiment(index, e.shiftKey);
    }
    const action = b.dataset.action;
    if (action === 'hero') input.selectHero();
    if (action === 'army') input.selectArmy();
    if (action === 'gather') input.escortHero(true);
    if (action === 'stop-escorts') input.holdHeroEscorts();
    if (action === 'gate') input.selectGate();
    if (action === 'travel-gate') { const h = w.units.find(u => u.team === this.team && hasUnitFlag(u.kind, 'hero') && u.hp > 0); if (h) input.dispatchOrder({ type: 'order', ids: [h.id], order: 'move', point: gatePosition(input.activeGateSite, w.map) }); }
    if (action === 'travel-merchant') { input.selectHero(); input.orderSelection('move', w.map.merchant); this.openPanel('merchant'); }
    if (action === 'assign') input.assignRegiment(this.editingRegiment);
    if (action === 'boss') { const boss = w.units.find(u => hasUnitFlag(u.kind, 'boss')); if (boss) input.orderSelection('attack', boss, boss.id); }
    if (b.dataset.debug) this.debug(b.dataset.debug);
    this.update();
  }
  private change(field: HTMLInputElement) {
    if (!field.id) return;
    const w = this.w, input = this.input, s = selectedStructure(w, input.selected, input.selectedTerritorySite);
    const r = w.regiments.find(r => r.team === this.team && r.index === this.editingRegiment)!;
    if (field.id === 'hero-priority') input.dispatch({ type: 'heroSetting', field: 'heroPriority', value: field.value });
    if (field.id === 'auto-tracking') input.dispatch({ type: 'heroSetting', field: 'autoTracking', value: field.checked });
    const site = this.territorySite ?? s?.site;
    if (field.id === 'territory-regiment' && site !== undefined && hasTerritoryPanel(w, site)) input.dispatch({ type: 'territoryRegiment', site, index: Number(field.value) });
    if (field.id === 'interval') input.dispatch({ type: 'production', field: 'interval', value: Number(field.value) });
    if (field.id === 'reserve') input.dispatch({ type: 'production', field: 'reserve', value: Math.max(0, Math.min(w.balance.rules.maxProductionReserve, Number(field.value) || 0)) });
    if (field.id === 'spawn-regiment') input.dispatch({ type: 'production', field: 'regiment', value: Number(field.value) });
    if (field.id === 'engagement') input.dispatch({ type: 'regimentSetting', indices: [r.index], field: 'engagement', value: field.value as Engagement });
    if (field.id === 'priority') input.dispatch({ type: 'regimentSetting', indices: [r.index], field: 'priority', value: field.value as Priority });
    if (field.id === 'movement') input.dispatchOrder({ type: 'order', ids: [], regiments: [r.index], order: field.value as Order, point: { ...r.goal }, target: field.value === 'attack' ? r.target : undefined });
    if (field.id === 'edit-regiment') this.editingRegiment = Number(field.value);
    if (field.id === 'speed' && !w.networked) this.speed = Number(field.value);
    if (field.tagName === 'SELECT') field.blur();
    this.update();
  }
  private debug(action: string) {
    const p = this.w.players[this.team]; if (this.w.networked || p.eliminated) return;
    if (action === 'resources') { p.gold += 1500; p.wood += 500; p.ore += 500; } if (action === 'xp') p.xp += 2000;
    if (action === 'tier') { p.tier = Math.min(4, p.tier + 1); for (const s of this.w.structures.filter(s => s.site === this.team)) { const definition = STRUCTURES[s.structure]; if (definition.debugTierLevel) s.level = Math.min(definition.debugTierLevel.max, p.tier + definition.debugTierLevel.tierOffset); else if (definition.debugLevel !== undefined) s.level = definition.debugLevel; } p.xp += p.bankedXP; p.bankedXP = 0; refreshStats(this.w, this.team); }
    if (action === 'ai') this.w.aiEnabled = !this.w.aiEnabled; if (action === 'invulnerable') this.w.invulnerable = !this.w.invulnerable;
    if (action === 'roster') for (const [i, kind] of trainableTroopKinds().entries()) spawn(this.w, this.team, kind, { ...this.w.map.territories[this.team].debugSpawns[i] });
  }
  private field(id: string, value: string | number) { const f = document.getElementById(id) as HTMLInputElement | null; if (f && document.activeElement !== f && f.value !== String(value)) f.value = String(value); }

  // ── Info panel (center of the bottom bar) ────────────────────────────────
  private selection() {
    const w = this.w, input = this.input, s = selectedStructure(w, input.selected, input.selectedTerritorySite);
    const units = w.units.filter(u => input.selected.has(u.id) && u.hp > 0 && u.team === this.team && (isCommandable(u.kind) || hasUnitFlag(u.kind, 'keep')));
    return { s, units };
  }
  private infoKeyFor() {
    const { s, units } = this.selection(), input = this.input;
    if (input.selectionView === 'gate') return `gate-${input.activeGateSite}`;
    if (s) return `structure-${s.id}-${this.w.territories[s.site].kind}`;
    if (units.length === 1) return `unit-${units[0].id}`;
    if (units.length) return `group-${units.map(u => u.id).join(',')}`;
    if (input.activeRegiment !== null) return `empty-${input.activeRegiment}`;
    return 'none';
  }
  private renderInfo(key: string) {
    this.infoKey = key;
    const w = this.w, { s, units } = this.selection(), root = document.querySelector('#info-content')!;
    const portrait = (glyph: string, cls: string) => `<div class="portrait ${cls}"><span>${glyph}</span></div>`;
    const bar = (id: string, cls: string) => `<div class="bar ${cls}"><b id="${id}-fill"></b><span id="${id}"></span></div>`;
    let html = '';
    if (key.startsWith('gate-')) {
      html = `${portrait(unitDefinitionWithFlag('gate').hud.portrait, 'kind-gate')}<div class="info-main"><h2>Gate · ${TEAMS[this.input.activeGateSite].name} approach</h2>${bar('info-hp', 'hp')}<p id="info-stats"></p><p id="info-extra"></p><div class="info-actions"><button type="button" data-panel="gate">Garrison & tower</button><button type="button" data-action="travel-gate">Send hero here</button></div></div>`;
    } else if (s) {
      const display = structureSelectionHudState(w, s);
      html = `${portrait(display.portrait, display.portraitClass)}<div class="info-main"><h2 id="info-name"></h2><div class="progress" id="info-progress-wrap" hidden><b id="info-progress-fill"></b><span id="info-progress"></span></div><p id="info-stats"></p><p id="info-extra"></p>${display.actions ? `<div class="info-actions">${display.actions}</div>` : ''}</div>`;
    } else if (units.length === 1) {
      const u = units[0], hero = hasUnitFlag(u.kind, 'hero');
      const keep = hasUnitFlag(u.kind, 'keep');
      html = `${portrait(unitDefinition(u.kind).hud.portrait, `kind-${u.kind}`)}<div class="info-main"><h2 id="info-name"></h2>${keep ? '<div class="progress" id="info-progress-wrap" hidden><b id="info-progress-fill"></b><span id="info-progress"></span></div>' : bar('info-hp', 'hp')}${hero ? bar('info-mana', 'mana') + bar('info-xp', 'xp') : ''}<p id="info-stats"></p><p id="info-extra"></p><div class="info-actions">${hero
        ? '<button type="button" data-panel="hero">Skills & training</button><button type="button" data-panel="items">Equipment</button><button type="button" data-panel="merchant">Merchant</button>' + (w.kingdom ? '' : '<button type="button" data-action="gather" data-tip="Every regiment escorts the hero">Gather army</button>')
        : keep ? '<button type="button" data-panel="hero">Hero skills</button><button type="button" data-panel="territories">Captured bases</button>' : isBuilderKind(u.kind) ? '' : '<button type="button" data-panel="regiment">Regiment settings</button>'}</div></div>`;
    } else if (units.length) {
      html = `<div class="info-main group"><h2 id="info-name"></h2><p id="info-stats"></p><div class="troop-list">${units.slice(0, 40).map(u => `<button type="button" class="unit-tile kind-${u.kind}" data-unit="${u.id}" data-tip="${unitName(u.kind)}${isBuilderKind(u.kind) ? '' : ` · regiment ${u.regiment + 1}`}${u.tactical ? ' (detached)' : ''} · click to select only this one, Shift-click to drop it"><span>${unitDefinition(u.kind).hud.portrait}</span><i><b data-hp="${u.id}"></b></i></button>`).join('')}${units.length > 40 ? `<span class="more">+${units.length - 40}</span>` : ''}</div><div class="info-actions"><button type="button" data-panel="regiment">Regiment settings</button>${w.kingdom ? '' : '<button type="button" data-action="gather" data-tip="Every regiment escorts the hero">Gather army</button>'}</div></div>`;
    } else if (key.startsWith('empty-')) {
      const n = this.input.activeRegiment! + 1;
      html = `<div class="info-main"><h2>Regiment ${n} is empty</h2><p>Select troops (0 selects the whole army), then press Ctrl+${n} to move them into this regiment.</p></div>`;
    } else {
      html = `${portrait(unitDefinitionWithFlag('keep').hud.portrait, `kind-${unitDefinitionWithFlag('keep').id}`)}<div class="info-main"><h2 id="info-name"></h2><p id="info-stats"></p><p id="info-extra"></p><div class="info-actions"><button type="button" data-action="hero">Select hero <kbd>Tab</kbd></button><button type="button" data-action="army">Select army <kbd>0</kbd></button><button type="button" data-panel="objectives">Central objectives</button></div></div>`;
    }
    root.innerHTML = html;
  }
  private updateInfo() {
    const w = this.w, p = w.players[this.team], input = this.input, { s, units } = this.selection();
    const key = this.infoKeyFor(); if (key !== this.infoKey) this.renderInfo(key);
    const hpBar = (u: Unit) => { setBar('info-hp-fill', u.hp, u.maxHp); setText('info-hp', `${Math.ceil(u.hp)} / ${Math.ceil(u.maxHp)}`); };
    if (key.startsWith('gate-')) {
      const g = w.gates.find(g => g.site === input.activeGateSite && g.owner === this.team), unit = g && w.units.find(u => u.id === g.id && u.hp > 0);
      if (unit) hpBar(unit); else { setBar('info-hp-fill', 0, 1); setText('info-hp', 'Breached'); }
      setText('info-stats', !g ? 'No longer yours' : unit ? `${g.open ? 'Open' : 'Closed'} · closed gates stop ground troops` : 'Breached · the approach is open');
      setText('info-extra', !g ? '' : g.tower ? `Tower ready · ${g.garrison.length} / ${w.balance.gates.capacity} stationed` : g.towerRemaining > 0 ? `Tower construction · ${Math.ceil(g.towerRemaining)}s` : 'No tower yet');
    } else if (s) {
      const display = structureSelectionHudState(w, s), wrap = document.getElementById('info-progress-wrap');
      setText('info-name', display.title); setText('info-stats', display.stats); setText('info-extra', display.extra);
      if (wrap) { wrap.hidden = !display.progress; if (display.progress) { setBar('info-progress-fill', display.progress.total - display.progress.remaining, display.progress.total); setText('info-progress', `Upgrading · ${Math.ceil(display.progress.remaining)}s`); } }
    } else if (units.length === 1) {
      const u = units[0];
      if (hasUnitFlag(u.kind, 'keep')) {
        const wrap = document.getElementById('info-progress-wrap');
        if (wrap) { wrap.hidden = !p.keepUpgrade; if (p.keepUpgrade) { setBar('info-progress-fill', p.keepUpgrade.total - p.keepUpgrade.remaining, p.keepUpgrade.total); setText('info-progress', `Upgrading · ${Math.ceil(p.keepUpgrade.remaining)}s`); } }
        setText('info-name', `Keep · Level ${p.tier}`);
        setText('info-stats', `${PLAYER_TIER_TITLES[p.tier - 1]} · Tier ${p.tier} · hero level cap ${p.tier * w.balance.tuning.hero.levelsPerTier}`);
        setText('info-extra', `Each tier adds ${Math.round(w.balance.tuning.hero.unitStatsPerTier * 100)}% to troop stats and ${Math.round(w.balance.tuning.hero.baseHpPerTier * 100)}% to keep stats.`);
      } else if (hasUnitFlag(u.kind, 'hero')) {
        hpBar(u);
        setText('info-name', `${p.name} · ${PLAYER_TIER_TITLES[p.tier - 1]} · Level ${p.level}`);
        setBar('info-mana-fill', p.mana, maxMana(p, w.balance)); setText('info-mana', `${Math.floor(p.mana)} / ${maxMana(p, w.balance)} mana`);
        const capped = p.level === p.tier * w.balance.tuning.hero.levelsPerTier; setBar('info-xp-fill', capped ? 1 : p.xp, capped ? 1 : xpRequired(p.level, w.balance)); setText('info-xp', capped ? `Level cap · upgrade the keep${p.bankedXP ? ` · ${Math.floor(p.bankedXP)} XP banked` : ''}` : `${Math.floor(p.xp)} / ${xpRequired(p.level, w.balance)} XP`);
        setText('info-stats', `Melee ${Math.round(u.meleeDamage)} · Speed ${u.speed.toFixed(1)} · Close combat`);
        const points = skillPoints(p); setText('info-extra', points ? `${points} unspent skill point${points === 1 ? '' : 's'} · open Skills & training` : 'Abilities are on the command card.');
      } else if (isBuilderKind(u.kind)) {
        hpBar(u);
        setText('info-name', unitName(u.kind));
        setText('info-stats', `Speed ${u.speed.toFixed(1)}`); setText('info-extra', unitDefinition(u.kind).hud.role);
      } else {
        hpBar(u);
        const r = w.regiments.find(r => r.team === this.team && r.index === u.regiment);
        setText('info-name', `${unitName(u.kind)} · Regiment ${u.regiment + 1}${u.tactical ? ' (detached)' : ''}`);
        setText('info-stats', `Damage ${Math.round(u.damage)} · Range ${u.range} · Speed ${u.speed.toFixed(1)}${u.garrison !== undefined ? ' · on a gate tower' : ''}`);
        setText('info-extra', r ? `${w.kingdom ? '' : `Cohesion ${Math.round(r.cohesion)}% · `}${r.engagement} · targets ${targetPriorities()[r.priority].toLowerCase()}` : troopRoleDescription(u.kind as TroopKind, w.balance) ?? '');
        this.editingRegiment = u.regiment;
      }
    } else if (units.length) {
      const counts = new Map<string, number>(); for (const u of units) counts.set(u.kind, (counts.get(u.kind) ?? 0) + 1);
      const regiments = [...new Set(units.filter(u => isTroopDefinition(u.kind)).map(u => u.regiment))].sort((a, b) => a - b);
      setText('info-name', `${units.length} selected · ${[...counts].map(([k, n]) => `${n} ${n === 1 ? unitName(k).toLowerCase() : unitPlural(k)}`).join(', ')}`);
      const r = regiments.length === 1 ? w.regiments.find(r => r.team === this.team && r.index === regiments[0]) : undefined;
      setText('info-stats', r ? `Regiment ${r.index + 1}${w.kingdom ? '' : ` · Cohesion ${Math.round(r.cohesion)}%`} · ${r.engagement}` : regiments.length ? `Regiments ${regiments.map(i => i + 1).join(', ')}` : '');
      if (regiments.length === 1) this.editingRegiment = regiments[0];
      document.querySelectorAll<HTMLElement>('#info-panel [data-hp]').forEach(b => {
        const u = units.find(u => u.id === Number(b.dataset.hp));
        if (u) { b.style.width = pct(u.hp, u.maxHp); b.style.setProperty('--health-color', healthBarColor(u.hp / u.maxHp)); }
      });
    } else if (key === 'none') {
      const hero = w.units.find(u => u.team === this.team && hasUnitFlag(u.kind, 'hero') && u.hp > 0);
      setText('info-name', `${p.name} · ${PLAYER_TIER_TITLES[p.tier - 1]}`);
      setText('info-stats', `Hero level ${p.level}${hero ? '' : ` · respawns in ${Math.ceil(p.respawn)}s`} · Barracks ${playerStructureRoleLevel(w, this.team, 'producesTroops')} · Workshop ${playerStructureRoleLevel(w, this.team, 'workshop')}`);
      setText('info-extra', p.production.interval ? `${p.production.status} · next wave in ${Math.ceil(p.production.timer)}s` : 'Troop production paused');
    }
  }

  // ── Pop-up windows ───────────────────────────────────────────────────────
  private panelKeyFor(panel: PanelId) {
    const w = this.w, p = w.players[this.team];
    if (panel === 'items' || panel === 'merchant') return `${panel}${JSON.stringify([p.items, p.equipment])}`;
    if (panel === 'gate') return `gate${this.input.activeGateSite}:${JSON.stringify(w.gates.map(g => [g.id, g.owner]))}`;
    if (panel === 'territories') return `territories${JSON.stringify(w.territories.map(t => [t.owner, t.kind]))}`;
    if (panel === 'territory') return `territory${this.territorySiteNow()}`;
    if (panel === 'regiment') return `regiment${this.editingRegiment}`;
    return panel;
  }
  private territorySiteNow() {
    const s = selectedStructure(this.w, this.input.selected, this.input.selectedTerritorySite);
    if (s && hasTerritoryPanel(this.w, s.site)) this.territorySite = s.site;
    return this.territorySite;
  }
  private renderPanel(panel: PanelId) {
    const w = this.w, p = w.players[this.team];
    const regimentOptions = (id: string) => `<select id="${id}">${Array.from({ length: w.balance.rules.regimentCount }, (_, i) => `<option value="${i}">Regiment ${i + 1}</option>`).join('')}</select>`;
    let html = '';
    if (panel === 'hero') html = `<h2>Hero command</h2>${w.kingdom ? '' : '<div class="buttons"><button data-action="gather">Gather army</button><button data-action="stop-escorts">Stop hero & escorts</button></div><p id="escort-status"></p><h3>Escort layout</h3><div class="buttons"><button data-escort-layout="ring">Ring</button><button data-escort-layout="vanguard">Vanguard</button><button data-escort-layout="rearguard">Rear guard</button></div>'}<label>Hero target priority<select id="hero-priority">${priorityOptions(!!w.kingdom).map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}</select></label><label>Automatic engagement<input id="auto-tracking" type="checkbox"></label><p>${w.kingdom ? 'Off: your hero and troops do not go after enemies. Standing, holding or guarding, they strike only what is within weapon reach, or answer a striker close by. Attack-move still fights on the way.' : 'Off: your hero and troops do not pick enemies by themselves.'}</p>${heroProgressionPanel(w.balance, !!w.kingdom)}`;
    else if (panel === 'items') html = equipmentPanel(p, w.balance);
    else if (panel === 'merchant') html = merchantPanel(p, w.balance);
    else if (panel === 'workshop') html = workshopPanel(w.balance);
    else if (panel === 'production') {
      const rangedTroops = trainableTroopKinds().filter(kind => unitDefinition(kind).flags.rangedTroop);
      const [firstRanged, ...otherRanged] = rangedTroops;
      const rangedStructureDamage = firstRanged ? `${unitPlural(firstRanged)[0].toUpperCase()}${unitPlural(firstRanged).slice(1)} deal ${Math.round((w.balance.attackModifiers.normal[firstRanged]?.base ?? 1) * 100)}%${otherRanged.map(kind => ` and ${unitPlural(kind)} ${Math.round((w.balance.attackModifiers.normal[kind]?.base ?? 1) * 100)}%`).join('')} normal damage to keeps and gates` : '';
      html = `<p id="production-cost"></p><p id="production-budget"></p><p id="production-status"></p><h2>Wave composition</h2><div class="troop-cards">${trainableTroopKinds().map(k => `<div class="troop-card"><strong>${unitNoun(k)}</strong><div class="buttons"><button data-minus="${k}" aria-label="Remove ${unitNoun(k)} from wave">−</button><span id="count-${k}"></span><button data-troop="${k}" aria-label="Add ${unitNoun(k)} to wave">+</button></div><small id="unlock-${k}"></small></div>`).join('')}</div><label>Wave interval <select id="interval">${w.balance.productionIntervals.filter(n => n > 0).map(n => `<option value="${n}">${n} seconds</option>`).join('')}<option value="0">Paused</option></select></label><label>Gold reserve <input id="reserve" type="number" min="0" max="${w.balance.rules.maxProductionReserve}" step="25"></label><label>New troops join ${regimentOptions('spawn-regiment')}</label><details><summary>Unit counters & siege</summary>${trainableTroopKinds().map(k => `<p><strong>${unitNoun(k)}</strong>: ${troopRoleDescription(k, w.balance)}</p>`).join('')}<p>${rangedStructureDamage}. Workshop ${w.balance.support.siege.tier} siege ammunition raises their structure damage to ${Math.round(w.balance.attackModifiers.siege * 100)}% for ${w.balance.support.siege.duration} seconds.</p></details>`;
    }
    else if (panel === 'regiment') html = `<label>Regiment ${regimentOptions('edit-regiment')}</label><p id="regiment-status"></p><button data-action="assign">Move selected troops into this regiment</button><label>Movement <select id="movement"><option value="hold">Hold</option><option value="follow">Follow commander</option><option value="advance">Advance</option><option value="move">Move</option><option value="retreat">Retreat</option><option value="attack">Attack target</option></select></label><label>Engagement <select id="engagement"><option value="aggressive">Aggressive</option><option value="defensive">Defensive</option><option value="charge">Charge</option></select></label><label>Priority <select id="priority">${priorityOptions(!!w.kingdom).map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}</select></label><p>Formation, engagement and priority are also on the command card. Ctrl+1–9 moves the selection into a regiment.</p>`;
    else if (panel === 'gate') html = gatePanel(w, this.input.activeGateSite);
    else if (panel === 'territory') { const site = this.territorySiteNow(); html = site === null ? territoriesPanel(w) : territoryPanel(w, site); }
    else if (panel === 'territories') html = territoriesPanel(w);
    else if (panel === 'objectives') html = `<h2>Iron Golem</h2><p id="boss-status"></p><button data-action="boss">Attack the golem with the selection</button><p>The golem guards the central arena and pays gold and ore to whoever defeats it.</p><h2>Trader's Haven</h2><p id="merchant-status"></p><div class="buttons"><button data-trade="buy">Buy healing · ${w.balance.potion.buy} gold</button><button data-trade="sell-sword">Sell sword · ${w.balance.items.sword.sell} gold</button><button data-trade="sell-armor">Sell armor · ${w.balance.items.armor.sell} gold</button></div><button data-panel="merchant">Open the merchant</button>`;
    document.querySelector('#panel-title')!.textContent = panel === 'regiment' ? `Regiment ${this.editingRegiment + 1} settings` : PANEL_TITLES[panel];
    document.querySelector('#panel-body')!.innerHTML = html;
    document.querySelector('#panel-body')!.scrollTop = 0;
  }
  private updatePanel() {
    const w = this.w, p = w.players[this.team], panel = this.input.panel, win = document.querySelector<HTMLElement>('#panel-window')!;
    win.hidden = !panel;
    if (!panel) { this.panelKey = ''; return; }
    const key = this.panelKeyFor(panel); if (key !== this.panelKey) { this.panelKey = key; this.renderPanel(panel); }
    const hero = w.units.find(u => u.team === this.team && hasUnitFlag(u.kind, 'hero') && u.hp > 0), trading = atMerchant(w);
    if (panel === 'gate') updateGatePanel(w, this.input.activeGateSite);
    if (panel === 'territory' && this.territorySite !== null) updateTerritoryPanel(w, this.territorySite);
    if (panel === 'hero' || panel === 'items') {
      setText('hero-progress', `${PLAYER_TIER_TITLES[p.tier - 1]} · Level ${p.level} / ${p.tier * w.balance.tuning.hero.levelsPerTier} · ${Math.floor(p.xp)} / ${xpRequired(p.level, w.balance)} XP${p.bankedXP ? ` · ${Math.floor(p.bankedXP)} banked` : ''}`);
      const bar = document.querySelector<HTMLProgressElement>('#xp-bar'); if (bar) { bar.max = xpRequired(p.level, w.balance); bar.value = p.level === p.tier * w.balance.tuning.hero.levelsPerTier ? bar.max : p.xp; }
      setText('hero-details', hero ? `HP ${Math.ceil(hero.hp)} / ${Math.ceil(hero.maxHp)} · Melee ${Math.round(hero.meleeDamage)} · Speed ${hero.speed.toFixed(1)} · Mana ${Math.floor(p.mana)} / ${maxMana(p, w.balance)}` : `Respawn in ${Math.ceil(p.respawn)}s`);
      const ultimate = skillDefinitions().find(definition => definition.hotkey?.slot === 'ultimate');
      setText('skill-points', `${skillPoints(p)} unspent skill points · ${p.abilityOrder.length} / ${activeSlots(p.level, w.balance)} normal ability slots · ultimate at level ${ultimate ? w.balance.skills[ultimate.id].level : ''}`);
      document.querySelectorAll<HTMLButtonElement>('[data-skill]').forEach(b => { const id = b.dataset.skill as SkillId, reason = skillReason(p, id, w.balance), definition = skillDefinition(id); b.textContent = `${definition.name} ${definition.active ? abilityRank(p, id) : p.skills[id]} / ${w.balance.skills[id].max} · + rank`; b.disabled = !!reason; setText(`skill-reason-${id}`, reason ?? 'Spend 1 skill point'); });
      document.querySelectorAll<HTMLButtonElement>('[data-training]').forEach(b => { const kind = b.dataset.training as Training, next = p.training[kind] + 1; b.textContent = `${kind} ${p.training[kind]} / ${w.balance.tuning.items.maxTrainingRank} · ${w.balance.tuning.items.trainingGoldPerRank * next}g / ${w.balance.tuning.items.trainingOrePerRank * next}o`; b.disabled = !!trainingReason(p, kind, w.balance); setText(`training-${kind}`, trainingReason(p, kind, w.balance) ?? 'Train now'); });
      document.querySelectorAll<HTMLButtonElement>('[data-escort-layout]').forEach(b => b.classList.toggle('active', b.dataset.escortLayout === p.escortLayout));
      const escorts = w.regiments.filter(r => r.team === this.team && r.movement === 'follow' && w.units.some(u => u.hp > 0 && u.team === this.team && u.regiment === r.index && isTroopDefinition(u.kind) && u.garrison === undefined && !u.tactical));
      setText('escort-status', `${escorts.length} regiment${escorts.length === 1 ? '' : 's'} following · Hold (E) on the hero also stops escorts`);
      this.field('hero-priority', p.heroPriority);
      for (const [id, value] of [['auto-tracking', p.autoTracking]] as const) { const f = document.querySelector<HTMLInputElement>(`#${id}`); if (f) f.checked = value; }
    }
    if (panel === 'production') {
      for (const kind of trainableTroopKinds()) {
        const full = Object.values(p.production.counts).reduce((a, b) => a + b, 0) >= w.balance.rules.maxCycleUnits, locked = !unlocked(w, this.team, kind);
        const plus = document.querySelector<HTMLButtonElement>(`[data-troop="${kind}"]`); if (plus) plus.disabled = locked || full;
        const minus = document.querySelector<HTMLButtonElement>(`[data-minus="${kind}"]`); if (minus) minus.disabled = !p.production.counts[kind];
        setText(`count-${kind}`, `${p.production.counts[kind]} per wave`);
        setText(`unlock-${kind}`, locked ? unlockRequirement(w, kind) : `${costText(w.balance.troopCosts[kind], true)} each`);
      }
      const burn = productionBurn(w, p), income = resourceIncome(w, p), perMinute = { gold: income.gold * 60, wood: income.wood * 60, ore: income.ore * 60 };
      setText('production-cost', `Wave: ${costText(cycleCost(w, p))} · Planned burn: ${costText(burn)}/min · Income: ${costText(perMinute)}/min (all bases)`);
      const deficits = (['gold', 'wood', 'ore'] as const).filter(resource => burn[resource] > perMinute[resource] + 0.01);
      setText('production-budget', deficits.length ? `Stockpile draining: ${deficits.join(', ')}. Slow waves, change composition or improve extraction.` : 'Income covers this roster. Extra resources can fund gear, supplies and construction.');
      setText('production-status', p.production.interval ? `${p.production.status} · next wave in ${Math.ceil(p.production.timer)}s` : 'Production paused');
      this.field('interval', p.production.interval); this.field('reserve', p.production.reserve); this.field('spawn-regiment', p.production.regiment);
    }
    if (panel === 'regiment') {
      const r = w.regiments.find(r => r.team === this.team && r.index === this.editingRegiment)!;
      const count = w.units.filter(u => u.team === this.team && u.hp > 0 && isTroopDefinition(u.kind) && u.regiment === r.index).length;
      setText('regiment-status', `${count} troops${w.kingdom ? '' : ` · Cohesion ${Math.round(r.cohesion)}%`}`);
      this.field('edit-regiment', r.index); for (const k of ['movement', 'engagement', 'priority'] as const) this.field(k, r[k]);
      const title = `Regiment ${r.index + 1} settings`; setText('panel-title', title);
    }
    setText('items-status', p.craft ? `Crafting ${ITEMS[p.craft.item].name} · ${Math.ceil(p.craft.remaining)}s` : 'Ready to craft. Equipment slots prevent duplicate bonuses.');
    document.querySelectorAll<HTMLButtonElement>('#panel-body [data-craft]').forEach(b => { const id = b.dataset.craft as ItemId; b.disabled = !!craftReason(w, this.team, id); setText(`craft-reason-${id}`, craftReason(w, this.team, id) ?? 'Ready'); });
    document.querySelectorAll<HTMLButtonElement>('#panel-body [data-support]').forEach(b => { const id = b.dataset.support as Support; b.disabled = !!supportReason(w, this.team, id); setText(`support-reason-${id}`, supportReason(w, this.team, id) ?? 'Ready'); });
    setText('siege-status', p.siegeUntil > w.time ? `Siege ammunition active · ${Math.ceil(p.siegeUntil - w.time)}s left` : 'Siege ammunition inactive');
    document.querySelectorAll<HTMLButtonElement>('[data-buy-item]').forEach(b => { const id = b.dataset.buyItem as ItemId; b.disabled = !trading || !!p.items[id] || p.gold < w.balance.items[id].buy; });
    document.querySelectorAll<HTMLButtonElement>('[data-sell-item]').forEach(b => { const id = b.dataset.sellItem as ItemId; b.disabled = !trading || !p.items[id] || w.merchantGold < w.balance.items[id].sell; });
    document.querySelectorAll<HTMLButtonElement>('[data-consumable]').forEach(b => { const id = b.dataset.consumable!, tome = isShopTomeId(id) ? shopTomeDefinition(id) : undefined, cost = tome ? w.balance.shopTomes[id as keyof typeof w.balance.shopTomes].buy : consumablePrice(id as ConsumableId, w.balance); b.disabled = !trading || p.gold < cost || !!tome && abilityRank(p, id) > 0; });
    setText('merchant-status', hero && inMerchantZone(hero, w.map) ? 'Commander in trading range' : 'Move the hero into the merchant circle to trade');
    document.querySelectorAll<HTMLButtonElement>('[data-trade]').forEach(b => { b.disabled = !hero || !inMerchantZone(hero, w.map) || (b.dataset.trade === 'buy' ? p.gold < w.balance.potion.buy : b.dataset.trade === 'sell-sword' ? !p.items.sword || w.merchantGold < w.balance.items.sword.sell : !p.items.armor || w.merchantGold < w.balance.items.armor.sell); });
    const boss = w.units.find(u => hasUnitFlag(u.kind, 'boss')); setText('boss-status', boss ? `${unitName(boss.kind)} · ${Math.ceil(boss.hp)} HP · contestable arena` : 'Iron Golem defeated');
  }

  // ── Match tab of the F10 menu ────────────────────────────────────────────
  private matchInfo(body: HTMLElement) {
    const w = this.w;
    if (!body.firstChild) body.innerHTML = `<h2>Players</h2><div id="scores"></div><h2>Battle log</h2><div id="log"></div>${w.networked ? '' : `<h2>Developer controls</h2><div class="buttons">${['resources', 'xp', 'tier', 'roster', 'ai', 'invulnerable'].map(x => `<button type="button" data-debug="${x}">${x === 'resources' ? '+ resources' : x === 'xp' ? '+ XP' : x}</button>`).join('')}</div><label>Simulation speed <select id="speed"><option>1</option><option>2</option><option>4</option></select></label>`}`;
    const scores = w.players.map(p => `<p>${TEAMS[p.id].name} · ${escapeHtml(p.name)} · Team ${p.alliance + 1}${p.id === this.team ? ' · You' : allied(w, this.team, p.id) ? ' · Ally' : ''}: ${p.controller === 'closed' ? 'closed' : p.eliminated ? 'eliminated' : `Tier ${p.tier} · Lv ${p.level}`}</p>`).join('');
    const scoreNode = body.querySelector('#scores')!; if (scoreNode.innerHTML !== scores) scoreNode.innerHTML = scores;
    const log = w.events.map(e => `<p>${escapeHtml(e)}</p>`).join('') || '<p>Nothing yet.</p>';
    const logNode = body.querySelector('#log')!; if (logNode.innerHTML !== log) logNode.innerHTML = log;
    this.field('speed', this.speed);
  }

  // ── Every UI tick ────────────────────────────────────────────────────────
  update() {
    const w = this.w, p = w.players[this.team], input = this.input;
    const trading = atMerchant(w);
    if (trading && !this.wasTrading) input.panel = 'merchant'; this.wasTrading = trading;
    if (input.activeRegiment !== null) this.editingRegiment = input.activeRegiment;
    for (const id of input.selected) if (!w.units.some(u => u.id === id && u.hp > 0) && !w.structures.some(s => s.id === id && !p.eliminated)) input.selected.delete(id);

    // Top strip
    const income = resourceIncome(w, p);
    setText('res-gold', String(Math.floor(p.gold))); setText('res-wood', String(Math.floor(p.wood))); setText('res-ore', String(Math.floor(p.ore)));
    setText('rate-gold', `+${Math.round(income.gold * 60)}/m`); setText('rate-wood', `+${Math.round(income.wood * 60)}/m`); setText('rate-ore', `+${Math.round(income.ore * 60)}/m`);
    const supply = w.units.filter(u => u.team === this.team && u.hp > 0 && isTroopDefinition(u.kind)).length;
    const cap = troopCap(w);
    setText('res-supply', `${supply} / ${cap}`); document.querySelector('.res.supply')?.classList.toggle('capped', supply >= cap);
    setText('time', `${Math.floor(w.time / 60)}:${String(Math.floor(w.time % 60)).padStart(2, '0')}`);
    (document.querySelector('#paused-banner') as HTMLElement).hidden = this.showcaseMode || !w.paused || w.networked || w.winner !== null;

    // Hero and regiment buttons
    const hero = w.units.find(u => u.team === this.team && hasUnitFlag(u.kind, 'hero') && u.hp > 0);
    setBar('hero-mini-hp', hero?.hp ?? 0, hero?.maxHp ?? 1);
    const heroButton = document.querySelector<HTMLElement>('.group-hero')!;
    heroButton.classList.toggle('down', !hero); heroButton.classList.toggle('active', !!hero && input.selected.has(hero.id));
    heroButton.dataset.tip = hero ? 'Select the hero (Tab) · press twice to center the camera' : `Hero respawns in ${Math.ceil(p.respawn)}s`;
    document.querySelectorAll<HTMLButtonElement>('#group-bar [data-regiment]').forEach(b => {
      const index = Number(b.dataset.regiment), troops = w.units.filter(u => u.team === this.team && u.hp > 0 && isTroopDefinition(u.kind) && u.garrison === undefined && u.regiment === index);
      const span = b.querySelector('span')!; const count = String(troops.length); if (span.textContent !== count) span.textContent = count;
      b.dataset.tip = `Regiment ${index + 1}: ${troops.length} troops · ${index + 1} selects, twice centers · Shift+${index + 1} adds · Ctrl+${index + 1} assigns the selection`;
      b.classList.toggle('empty', !troops.length);
      b.classList.toggle('active', input.activeRegiment === index || troops.length > 0 && troops.every(u => input.selected.has(u.id)));
    });
    const s = selectedStructure(w, input.selected, input.selectedTerritorySite), keepSelected = w.units.some(u => input.selected.has(u.id) && u.team === this.team && hasUnitFlag(u.kind, 'keep'));
    document.querySelector<HTMLButtonElement>('#base-buttons [data-select-keep]')?.classList.toggle('active', keepSelected);
    document.querySelectorAll<HTMLButtonElement>('#base-buttons [data-select]').forEach(b => b.classList.toggle('active', s?.site === this.team && s.structure === b.dataset.select));
    document.querySelectorAll<HTMLButtonElement>('#base-buttons [data-panel]').forEach(b => b.classList.toggle('active', input.panel === b.dataset.panel));

    this.updateInfo();
    this.updatePanel();
    this.card.update(); this.minimap.update(); this.menu.update();

    if (w.winner !== null) {
      const outcome = document.querySelector<HTMLElement>('#outcome')!; outcome.hidden = false;
      if (!outcome.innerHTML) { outcome.innerHTML = `<h1>${w.winner >= 0 && allied(w, w.winner, this.team) ? 'Victory' : 'Defeat'}</h1><button id="restart">New match</button>`; document.querySelector('#restart')!.addEventListener('click', () => this.leave()); }
    }
  }
}
