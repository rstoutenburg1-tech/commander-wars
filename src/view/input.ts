import type { World, Unit, Formation, Order, Point } from '../game/types';
import { isTroop } from '../game/config';
import { applyAction, type GameAction } from '../game/actions';
import { localPlayer, enemies } from '../game/match';
import { commandCard, GRID_KEYS, type Command, type CommandSlot, type GridKey, type PanelId } from '../game/command-card';
import { orderGroups, planOrderRequest, regimentMembers, unitsInRect } from '../game/selection';
import { selectedRegiments } from '../game/formations';
import { canGarrison, gatePosition } from '../game/gates';
import { distance } from '../game/math';
import type { Battlefield } from './battlefield';
import { hasUnitFlag, isArmyUnit } from '../game/unit-registry';
import { structureIdsForRole, type StructureId } from '../game/structure-registry';
import { hasTerritoryPanel } from '../game/structures';

/** A command waiting for a left-click on the battlefield. */
export type Targeting = 'move' | 'attackMove';
/** What the info panel and command card describe: a Unit or Structure selection, or a gate (gates are not units you own). */
export type SelectionView = 'selection' | 'gate';

const DOUBLE_CLICK_MS = 350;
const EDGE_PX = 8;
type OrderAction = Extract<GameAction, { type: 'order' }>;
const ORDER_MARKERS: Partial<Record<Order, { label: string; attack: boolean }>> = {
  move: { label: 'Move', attack: false },
  attack: { label: 'Attack', attack: true },
  advance: { label: 'Attack-move', attack: true },
  retreat: { label: 'Retreat', attack: false },
};

/**
 * Warcraft III–style mouse and keyboard controls.
 * Left-click selects, right-click is the smart order, the QWER/ASDF/ZXCV grid
 * runs the selection's commands, and number keys select regiments.
 */
export class Input {
  readonly selected = new Set<number>();
  /** Regiments selected as a whole (number keys, double-click), so later recruits join the selection. */
  private regiments = new Set<number>();
  targeting: Targeting | null = null;
  activeRegiment: number | null = null;
  selectionView: SelectionView = 'selection';
  /** The pop-up window that is open, if any. */
  panel: PanelId | null = null;
  activeGateSite = 0;
  selectedTerritorySite: number | null = null;
  /** Enemy under the mouse, highlighted while targeting. */
  hoverTarget?: number;
  /** Fires after any change the command card should show at once. */
  onChange: () => void = () => {};
  private pointer?: { x: number; y: number };
  private start?: { x: number; y: number };
  private panStart?: { pointerId: number; x: number; y: number };
  private lastClick?: { id: number; time: number };
  private lastNumber?: { key: string; time: number };
  private box = document.createElement('div');
  private orderMarker = document.createElement('div');
  private orderFeedback?: { point: Point; until: number };
  private get team() { return localPlayer(this.w); }

  constructor(private w: World, private view: Battlefield, private sender?: (action: GameAction) => unknown) {
    this.activeGateSite = this.team;
    this.box.className = 'selection-box'; document.body.append(this.box);
    this.orderMarker.className = 'order-feedback'; this.orderMarker.hidden = true; view.canvas.parentElement!.append(this.orderMarker);
    const hero = w.units.find(u => u.team === this.team && hasUnitFlag(u.kind, 'hero')); if (hero) this.selected.add(hero.id);
    const canvas = view.canvas;
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('pointerdown', e => {
      if (this.panStart) { e.preventDefault(); return; }
      canvas.setPointerCapture(e.pointerId);
      if (e.button === 1) {
        e.preventDefault(); this.start = undefined; this.box.style.display = 'none';
        this.panStart = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
        canvas.style.cursor = 'grabbing'; return;
      }
      if (e.button === 0) {
        if (this.targeting) { this.fireTargeting(e.clientX, e.clientY, e.shiftKey); return; }
        this.start = { x: e.clientX, y: e.clientY };
      }
      if (e.button === 2) {
        if (this.targeting) { this.setTargeting(null); return; }
        this.smartOrder(e.clientX, e.clientY);
      }
    });
    window.addEventListener('pointermove', e => { this.pointer = { x: e.clientX, y: e.clientY }; });
    canvas.addEventListener('pointermove', e => {
      if (this.panStart) {
        if (e.pointerId !== this.panStart.pointerId) return;
        e.preventDefault();
        if (!(e.buttons & 4)) { this.endPan(); return; }
        view.dragPan(this.panStart.x, this.panStart.y, e.clientX, e.clientY);
        this.panStart.x = e.clientX; this.panStart.y = e.clientY; return;
      }
      if (!this.start) return;
      Object.assign(this.box.style, { display: 'block', left: `${Math.min(e.clientX, this.start.x)}px`, top: `${Math.min(e.clientY, this.start.y)}px`,
        width: `${Math.abs(e.clientX - this.start.x)}px`, height: `${Math.abs(e.clientY - this.start.y)}px` });
    });
    canvas.addEventListener('pointerup', e => {
      if (this.panStart) { e.preventDefault(); if (e.pointerId === this.panStart.pointerId && !(e.buttons & 4)) this.endPan(); return; }
      if (e.button !== 0 || !this.start) return;
      const start = this.start; this.start = undefined; this.box.style.display = 'none';
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) this.boxSelect(start, { x: e.clientX, y: e.clientY }, e.shiftKey);
      else this.clickSelect(e.clientX, e.clientY, e.shiftKey, e.ctrlKey);
      this.onChange();
    });
    canvas.addEventListener('auxclick', e => { if (e.button === 1) e.preventDefault(); });
    const cancelDrag = () => { this.endPan(); this.start = undefined; this.box.style.display = 'none'; };
    canvas.addEventListener('pointercancel', cancelDrag);
    canvas.addEventListener('lostpointercapture', cancelDrag);
    canvas.addEventListener('wheel', e => { e.preventDefault(); view.setZoom(view.zoom * Math.exp(e.deltaY * 0.0012)); }, { passive: false });
    window.addEventListener('keydown', e => this.keydown(e));
    window.addEventListener('keyup', e => view.keys.delete(e.key.toLowerCase()));
    document.addEventListener('focusin', e => { if ((e.target as HTMLElement).matches('input,select,textarea')) view.keys.clear(); });
    document.documentElement.addEventListener('mouseleave', () => { this.pointer = undefined; });
    window.addEventListener('blur', () => { view.keys.clear(); this.pointer = undefined; if (!w.networked) w.paused = true; cancelDrag(); });
  }

  dispatch(action: GameAction) {
    return this.sender ? !!this.sender(action) : applyAction(this.w, this.team, action);
  }

  dispatchOrder(action: OrderAction, markerPoint = action.point) {
    const accepted = this.dispatch(action);
    if (accepted && markerPoint) this.showOrderMarker(action.order, markerPoint);
    return accepted;
  }

  private showOrderMarker(order: Order, point: Point) {
    const marker = ORDER_MARKERS[order];
    if (!marker) return;
    this.orderFeedback = { point: { ...point }, until: performance.now() + 750 };
    this.orderMarker.textContent = marker.label;
    this.orderMarker.classList.toggle('attack', marker.attack);
    this.placeMarker();
  }

  // ── Keyboard ────────────────────────────────────────────────────────────
  private keydown(e: KeyboardEvent) {
    const target = e.target as HTMLElement;
    if (target.matches('input:not([type="checkbox"]),select,textarea') || target.isContentEditable) {
      if (e.key === 'Escape') { target.blur(); e.preventDefault(); } return;
    }
    if (e.altKey || e.metaKey) return;
    const k = e.key.toLowerCase(), view = this.view;
    if (/^[1-9]$/.test(k) || /^Digit[1-9]$/.test(e.code)) {
      const digit = /^[1-9]$/.test(k) ? k : e.code.slice(5);
      e.preventDefault(); if (e.repeat) return;
      const index = Number(digit) - 1;
      if (e.ctrlKey) { this.assignRegiment(index); return; }
      const again = this.lastNumber?.key === digit && performance.now() - this.lastNumber.time < DOUBLE_CLICK_MS;
      this.lastNumber = { key: digit, time: performance.now() };
      this.selectRegiment(index, e.shiftKey);
      if (again) this.focusSelection();
      this.onChange(); return;
    }
    if (e.ctrlKey) return;
    if (k.startsWith('arrow')) { e.preventDefault(); view.keys.add(k); return; }
    if (['tab', ' ', 'f1', '+', '=', '-'].includes(k) || k === 'pause') e.preventDefault();
    if (e.repeat) return;
    if (GRID_KEYS.includes(k as GridKey)) { e.preventDefault(); this.pressGrid(k as GridKey, e.shiftKey); return; }
    if (k === 'tab' || k === 'f1') {
      const again = this.lastNumber?.key === 'hero' && performance.now() - this.lastNumber.time < DOUBLE_CLICK_MS;
      this.lastNumber = { key: 'hero', time: performance.now() };
      this.selectHero(); if (again) this.focusSelection();
    }
    if (k === ' ') this.focusSelection();
    if (k === '0') this.selectArmy();
    if (k === 'b') this.selectStructure(structureIdsForRole('producesTroops')[0]);
    if (k === 'k') this.selectKeep();
    if (['+', '=', '-'].includes(k)) view.setZoom(view.zoom * (k === '-' ? 1.2 : 1 / 1.2));
    if (k === 'pause' && !this.w.networked && this.w.winner === null) this.dispatch({ type: 'pause' });
    if (k === 'escape') {
      if (this.targeting) this.setTargeting(null);
      else if (this.panel) this.panel = null;
      else this.clearSelection();
    }
    this.onChange();
  }

  // ── Command card ────────────────────────────────────────────────────────
  card(): CommandSlot[] {
    return commandCard(this.w, this.team, { ids: this.selected, regiments: [...this.regiments], gateSite: this.selectionView === 'gate' ? this.activeGateSite : undefined, territorySite: this.selectedTerritorySite ?? undefined });
  }
  /** Run the command in grid position `key`, if the selection has one and it is available. */
  pressGrid(key: GridKey, shift = false) {
    const slot = this.card().find(s => s.key === key);
    if (slot && !slot.reason) this.run(slot.command, shift);
    this.onChange();
  }
  run(command: Command, shift = false) {
    if (this.w.winner !== null) return;
    switch (command.type) {
      case 'move': case 'attackMove': this.setTargeting(command.type); break;
      case 'stop': this.stopSelection(); break;
      case 'hold': this.holdSelection(); break;
      case 'retreat': this.orderSelection('retreat'); break;
      case 'formation': this.setFormation(command.formation); break;
      case 'escort': this.escortHero(); break;
      case 'engagement': case 'priority': {
        const indices = this.selectedRegimentIndices();
        if (indices.length) this.dispatch({ type: 'regimentSetting', indices, field: command.type, value: command.value });
        break;
      }
      case 'rejoin': this.dispatch({ type: 'rejoin', ids: [...this.selected] }); break;
      case 'ability': this.dispatch({ type: 'ability', ability: command.ability }); break;
      case 'panel': this.panel = command.panel; break;
      case 'upgradeStructure': this.dispatch({ type: 'upgradeStructure', id: command.id }); break;
      case 'upgradeKeep': this.dispatch({ type: 'upgradeKeep' }); break;
      case 'troop': this.dispatch({ type: 'roster', kind: command.kind, delta: shift ? -1 : 1 }); break;
      case 'support': this.dispatch({ type: 'support', support: command.support }); break;
      case 'gate': this.dispatch({ type: 'gate', action: command.action, site: command.site }); if (command.action === 'repair') this.selectGate(command.site, false); break;
      case 'territoryRegiment': this.dispatch({ type: 'territoryRegiment', site: command.site, index: command.index }); break;
    }
  }
  setTargeting(mode: Targeting | null) {
    this.targeting = mode && this.hasCommandableUnits() ? mode : null;
    this.view.canvas.parentElement!.classList.toggle('targeting', !!this.targeting);
    this.onChange();
  }
  private hasCommandableUnits() {
    return this.regiments.size > 0 || this.w.units.some(u => this.selected.has(u.id) && u.team === this.team && u.hp > 0 && isArmyUnit(u.kind));
  }
  private fireTargeting(x: number, y: number, keep: boolean) {
    const point = this.view.ground(x, y); if (!point) return;
    const enemy = this.enemyAt(x, y);
    if (this.targeting === 'attackMove') { if (enemy) this.orderSelection('attack', enemy, enemy.id, point); else this.orderSelection('advance', point); }
    else this.orderSelection('move', point);
    if (!keep) this.setTargeting(null);
  }

  // ── Orders ──────────────────────────────────────────────────────────────
  private enemyAt(x: number, y: number): Unit | undefined {
    const id = this.view.pick(x, y);
    return this.w.units.find(u => u.id === id && u.hp > 0 && enemies(this.w, this.team, u.team));
  }
  /** Right-click: attack an enemy, station at an own gate tower, or move. */
  private smartOrder(x: number, y: number) {
    if (this.w.paused || this.w.winner !== null) return;
    const point = this.view.ground(x, y), id = this.view.pick(x, y);
    const enemy = this.w.units.find(u => u.id === id && u.hp > 0 && enemies(this.w, this.team, u.team));
    if (enemy) { this.orderSelection('attack', enemy, enemy.id, point ?? enemy); return; }
    const gate = this.w.gates.find(g => g.id === id && g.owner === this.team);
    if (gate?.tower && this.garrisonAt(gate.site)) return;
    if (point) this.orderSelection('move', point);
  }
  /** Station selected archers, musketeers or the hero on a gate tower, sending far ones toward it. */
  private garrisonAt(site: number) {
    const units = this.w.units.filter(u => this.selected.has(u.id) && u.team === this.team && u.hp > 0 && canGarrison(u) && u.garrison === undefined);
    if (!units.length) return false;
    const gate = gatePosition(site, this.w.map), far: number[] = [];
    for (const u of units) if (distance(u, gate) > 14 || !this.dispatch({ type: 'garrison', site, unit: u.id })) far.push(u.id);
    if (far.length) this.dispatchOrder({ type: 'order', ids: far, order: 'move', point: gate });
    return true;
  }
  orderSelection(order: Order, point?: Point, target?: number, markerPoint?: Point) {
    this.refreshSelection();
    const groups = orderGroups(this.w, this.team, this.selected, this.regiments);
    if (!groups.length) return;
    const plan = planOrderRequest({ order, clickPoint: markerPoint ?? point, actionPoint: point, target, groups,
      ids: [...this.selected], regiments: [...this.regiments] });
    let accepted = false;
    for (const action of plan.actions) if (this.dispatch(action)) accepted = true;
    if (accepted && plan.marker) this.showOrderMarker(plan.marker.order, plan.marker.point);
  }
  /** Stop: each group halts where it is but still fights anything that comes close. */
  stopSelection() {
    this.refreshSelection();
    for (const g of orderGroups(this.w, this.team, this.selected, this.regiments))
      this.dispatchOrder({ type: 'order', ids: g.ids, order: 'advance', point: g.center, regiments: g.regiment === undefined ? [] : [g.regiment] });
  }
  /** Hold: stand ground, engaging only within weapon range. Holding the hero also halts its escorts. */
  holdSelection() {
    const heroSelected = this.w.units.some(u => this.selected.has(u.id) && u.team === this.team && hasUnitFlag(u.kind, 'hero'));
    this.orderSelection('hold');
    if (heroSelected) this.dispatch({ type: 'stopEscorts' });
  }
  escortHero(all = false) {
    if (!this.w.units.some(u => u.team === this.team && hasUnitFlag(u.kind, 'hero') && u.hp > 0)) return;
    this.refreshSelection();
    const troops = this.w.units.filter(u => this.selected.has(u.id) && u.team === this.team && isTroop(u.kind) && u.garrison === undefined);
    if (all || !troops.length && !this.regiments.size) { this.dispatch({ type: 'escort', ids: [...this.selected], all: true }); return; }
    const indices = new Set([...this.regiments, ...troops.map(u => u.regiment)]);
    this.dispatch({ type: 'escort', ids: [...this.selected], regiments: [...indices] });
  }
  holdHeroEscorts() { this.dispatch({ type: 'stopEscorts' }); }
  setFormation(formation: Formation) {
    this.refreshSelection();
    this.dispatch({ type: 'formation', ids: [...this.selected], formation, regiments: this.selectedRegimentIndices() });
  }
  private selectedRegimentIndices() {
    return [...new Set([...this.regiments, ...selectedRegiments(this.w, this.selected, this.activeRegiment, this.team).map(r => r.index)])];
  }

  // ── Selection ───────────────────────────────────────────────────────────
  private clickSelect(x: number, y: number, shift: boolean, ctrl: boolean) {
    const target = this.view.pickTarget(x, y), id = target.id, w = this.w;
    if (target.territorySite !== undefined) {
      this.lastClick = undefined;
      if (!shift) {
        if (w.territories[target.territorySite]?.owner === this.team) this.selectTerritory(target.territorySite, false);
        else { this.resetSelection(); this.selectionView = 'selection'; }
      }
      return;
    }
    const unit = w.units.find(u => u.id === id && u.team === this.team && u.hp > 0);
    const structure = w.structures.find(s => s.id === id && s.team === this.team);
    const gate = w.gates.find(g => g.id === id && g.owner === this.team);
    const soldier = unit && isArmyUnit(unit.kind) ? unit : undefined;
    const now = performance.now(), doubled = !!soldier && this.lastClick?.id === soldier.id && now - this.lastClick.time < DOUBLE_CLICK_MS;
    this.lastClick = soldier ? { id: soldier.id, time: now } : undefined;
    if (soldier && ctrl) {
      // Ctrl+click: every own soldier of that type on screen.
      const r = this.view.getViewportRect();
      if (!shift) this.resetSelection();
      for (const u of unitsInRect(w.units, this.team, r, u => this.view.screen(u), soldier.kind)) this.selected.add(u.id);
      this.selectionView = 'selection'; return;
    }
    if (soldier && doubled && isTroop(soldier.kind)) { this.selectRegiment(soldier.regiment, shift); return; }
    if (shift && soldier) {
      // Shift+click toggles soldiers in and out of the current group.
      this.regiments.clear(); this.activeRegiment = null;
      if (this.selected.has(soldier.id)) this.selected.delete(soldier.id); else this.selected.add(soldier.id);
      this.dropStructureSelection();
      this.selectionView = 'selection'; return;
    }
    if (shift && !soldier) return;
    if (unit && hasUnitFlag(unit.kind, 'keep')) { this.selectKeep(); return; }
    this.resetSelection();
    if (gate) { if (unit) this.selected.add(gate.id); this.activeGateSite = gate.site; this.selectionView = 'gate'; return; }
    if (soldier) { this.selected.add(soldier.id); this.selectionView = 'selection'; return; }
    if (structure && !w.players[this.team].eliminated) this.selected.add(structure.id);
    this.selectionView = 'selection';
  }
  private boxSelect(a: { x: number; y: number }, b: { x: number; y: number }, shift: boolean) {
    const rect = { left: Math.min(a.x, b.x), right: Math.max(a.x, b.x), top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y) };
    // view.screen projects each unit where it is drawn, including online prediction.
    const units = unitsInRect(this.w.units, this.team, rect, u => this.view.screen(u));
    if (!shift) this.resetSelection();
    else { this.regiments.clear(); this.activeRegiment = null; this.dropStructureSelection(); }
    for (const u of units) this.selected.add(u.id);
    const only = this.w.units.filter(u => this.selected.has(u.id));
    this.selectionView = 'selection';
  }
  private dropStructureSelection() {
    for (const s of this.w.structures) this.selected.delete(s.id);
    for (const u of this.w.units) if (hasUnitFlag(u.kind, 'keep')) this.selected.delete(u.id);
    this.selectedTerritorySite = null;
  }
  private resetSelection() { this.selected.clear(); this.regiments.clear(); this.activeRegiment = null; this.selectedTerritorySite = null; }
  clearSelection() { this.resetSelection(); this.setTargeting(null); this.selectionView = 'selection'; }
  /** Troop-list portrait click: select just that unit, or with Shift drop it from the group. */
  selectUnit(id: number, remove = false) {
    if (remove) { this.regiments.clear(); this.activeRegiment = null; this.selected.delete(id); }
    else { this.resetSelection(); this.selected.add(id); }
    this.selectionView = 'selection'; this.onChange();
  }
  /** Keep regiment selections current (new recruits, deaths) every frame. */
  private refreshSelection() {
    const w = this.w;
    for (const id of this.selected) {
      if (!w.units.some(u => u.id === id && u.team === this.team && u.hp > 0) && !w.structures.some(s => s.id === id && s.team === this.team)) this.selected.delete(id);
    }
    for (const index of this.regiments) for (const u of regimentMembers(w, this.team, index)) this.selected.add(u.id);
  }
  selectHero() {
    this.resetSelection(); this.setTargeting(null); this.selectionView = 'selection';
    const u = this.w.units.find(u => u.team === this.team && hasUnitFlag(u.kind, 'hero') && u.hp > 0); if (u) this.selected.add(u.id);
  }
  selectKeep() {
    this.resetSelection(); this.setTargeting(null); this.selectionView = 'selection';
    const keep = this.w.units.find(u => u.team === this.team && hasUnitFlag(u.kind, 'keep') && u.hp > 0);
    if (keep && !this.w.players[this.team].eliminated) this.selected.add(keep.id);
  }
  selectStructure(structure: StructureId) {
    this.resetSelection(); this.setTargeting(null); this.selectionView = 'selection';
    const s = this.w.structures.find(s => s.team === this.team && s.site === this.team && s.structure === structure);
    if (s && !this.w.players[this.team].eliminated) this.selected.add(s.id);
  }
  selectGate(site = this.team, focus = true) {
    const g = this.w.gates.find(g => g.site === site && g.owner === this.team); if (!g) return;
    this.resetSelection(); this.setTargeting(null); this.selectionView = 'gate'; this.activeGateSite = site;
    if (this.w.units.some(u => u.id === g.id && u.hp > 0)) this.selected.add(g.id);
    if (focus) this.focus(gatePosition(site, this.w.map), 45);
  }
  selectTerritory(site: number, focus = true) {
    const t = this.w.territories[site], keep = this.w.map.territories[site]?.base;
    if (!t || !hasTerritoryPanel(this.w, site) || t.owner !== this.team || !this.w.structures.some(s => s.site === site && s.team === this.team) || !keep) return;
    this.resetSelection(); this.selectedTerritorySite = site; this.setTargeting(null); this.selectionView = 'selection';
    if (focus) this.focus(keep, 65);
  }
  selectArmy() {
    this.resetSelection(); this.selectionView = 'selection';
    for (let i = 0; i < this.w.balance.rules.regimentCount; i++) this.regiments.add(i);
    this.refreshSelection();
  }
  selectRegiment(index: number, add = false) {
    if (index < 0 || index >= this.w.balance.rules.regimentCount) return;
    this.selectionView = 'selection';
    if (!add) this.resetSelection();
    this.dropStructureSelection();
    this.activeRegiment = index; this.regiments.add(index); this.refreshSelection();
  }
  assignRegiment(index: number) {
    if (index < 0 || index >= this.w.balance.rules.regimentCount) return;
    const troops = this.w.units.filter(u => this.selected.has(u.id) && u.team === this.team && isTroop(u.kind) && u.garrison === undefined);
    if (!troops.length) return;
    this.dispatch({ type: 'assign', ids: troops.map(u => u.id), index });
    this.regiments.clear(); this.regiments.add(index); this.activeRegiment = index;
  }

  // ── Camera ──────────────────────────────────────────────────────────────
  private focus(point: Point, zoom: number) { this.view.setZoom(zoom); this.view.center(point); }
  focusSelection() {
    if (this.selectedTerritorySite !== null) { this.view.center(this.w.map.territories[this.selectedTerritorySite].base); return; }
    const units = this.w.units.filter(u => this.selected.has(u.id) && u.hp > 0);
    const site = this.w.structures.find(s => this.selected.has(s.id));
    const point = units.length ? { x: units.reduce((sum, u) => sum + u.x, 0) / units.length, z: units.reduce((sum, u) => sum + u.z, 0) / units.length } : site ?? this.w.units.find(u => u.team === this.team && hasUnitFlag(u.kind, 'hero'));
    if (point) this.view.center(point);
  }
  private endPan() {
    const pan = this.panStart; this.panStart = undefined; this.view.canvas.style.cursor = '';
    if (pan && this.view.canvas.hasPointerCapture(pan.pointerId)) this.view.canvas.releasePointerCapture(pan.pointerId);
  }
  private placeMarker() {
    if (!this.orderFeedback) return;
    const point = this.view.screen(this.orderFeedback.point), box = this.view.getViewportRect();
    this.orderMarker.style.left = `${point.x - box.left}px`; this.orderMarker.style.top = `${point.y - box.top}px`;
  }

  /** Per-frame upkeep: selection, edge panning, hover highlight and order marker. */
  update() {
    this.refreshSelection();
    if (this.targeting && !this.hasCommandableUnits()) this.setTargeting(null);
    // Edge panning uses the window edges, as in Warcraft III, so the HUD bars don't block it.
    const r = this.view.getViewportRect(), p = this.pointer, edge = this.view.edge;
    const pan = !!p && !this.panStart && !this.start && document.hasFocus();
    edge.x = pan ? Number(p!.x >= innerWidth - EDGE_PX) - Number(p!.x <= EDGE_PX) : 0;
    edge.y = pan ? Number(p!.y >= innerHeight - EDGE_PX) - Number(p!.y <= EDGE_PX) : 0;
    const inside = !!p && p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;
    this.hoverTarget = inside && this.targeting === 'attackMove' ? this.enemyAt(p!.x, p!.y)?.id : undefined;
    const feedback = this.orderFeedback;
    this.orderMarker.hidden = !feedback || performance.now() >= feedback.until;
    if (!this.orderMarker.hidden) this.placeMarker();
  }
}
