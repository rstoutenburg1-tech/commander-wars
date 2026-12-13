import { trainableTroopKinds } from '../game/units';
import { troopRoleDescription, type Balance } from '../game/balance';
import type { Quality } from '../view/cartoon-battlefield';

export type MenuTab = 'controls' | 'tips' | 'graphics' | 'match';
const TABS: [MenuTab, string][] = [['controls', 'Controls'], ['tips', 'Tips'], ['graphics', 'Graphics'], ['match', 'Match']];

const QUALITY_KEY = 'commander-wars.quality';
const HINT_KEY = 'commander-wars.f10-hint-dismissed';
export const DAMAGE_NUMBERS_KEY = 'commander-wars.damage-numbers';
export const SCREEN_SHAKE_KEY = 'commander-wars.screen-shake';

export type DamageNumbersStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function readDamageNumbersPreference(storage: Pick<DamageNumbersStorage, 'getItem'> | undefined): boolean {
  try { return storage?.getItem(DAMAGE_NUMBERS_KEY) === '1'; } catch { return false; }
}

export function saveDamageNumbersPreference(enabled: boolean, storage: Pick<DamageNumbersStorage, 'setItem'> | undefined = browserStorage()): void {
  try { storage?.setItem(DAMAGE_NUMBERS_KEY, enabled ? '1' : '0'); } catch { /* The current match setting still works. */ }
}

function browserStorage(): DamageNumbersStorage | undefined {
  try { return localStorage; } catch { return undefined; }
}

export function savedDamageNumbers(): boolean {
  return readDamageNumbersPreference(browserStorage());
}

export function readScreenShakePreference(storage: Pick<DamageNumbersStorage, 'getItem'> | undefined): boolean {
  try { return storage?.getItem(SCREEN_SHAKE_KEY) !== '0'; } catch { return true; }
}

export function saveScreenShakePreference(enabled: boolean, storage: Pick<DamageNumbersStorage, 'setItem'> | undefined = browserStorage()): void {
  try { storage?.setItem(SCREEN_SHAKE_KEY, enabled ? '1' : '0'); } catch { /* The current match setting still works. */ }
}

export function savedScreenShake(): boolean {
  return readScreenShakePreference(browserStorage());
}

export function savedQuality(): Quality {
  const q = localStorage.getItem(QUALITY_KEY);
  return q === 'low' || q === 'medium' || q === 'high' ? q : 'medium';
}

const CONTROLS: [string, string][] = [
  ['Left-click', 'Select a soldier, building or gate'],
  ['Double-click', "Select the soldier's whole regiment"],
  ['Drag', 'Box-select soldiers · Shift adds to the selection'],
  ['Ctrl + click', 'Select every soldier of that type on screen'],
  ['Right-click', 'Move, attack an enemy, or station ranged troops on your gate tower'],
  ['Q W E R', 'Move · Stop · Hold · Attack-move (the same for every selection)'],
  ['A S D F · Z X C V', 'The rest of the command card: formations, abilities, training, upgrades'],
  ['Shift + command', 'Keep the command active (e.g. several moves) · remove a troop from a wave'],
  ['Tab', 'Select the hero · press twice to center the camera'],
  ['1 – 9', 'Select a regiment · press twice to center the camera'],
  ['Shift + 1 – 9', 'Add a regiment to the selection'],
  ['Ctrl + 1 – 9', 'Move the selected troops into that regiment'],
  ['0', 'Select the whole army'],
  ['K · B', 'Select the keep · the barracks'],
  ['Space', 'Center the camera on the selection'],
  ['Arrows · screen edge · middle-drag', 'Move the camera'],
  ['Mouse wheel · + −', 'Zoom'],
  ['Minimap', 'Click or drag to look there · right-click to move the selection there'],
  ['Esc', 'Cancel targeting · close a window · clear the selection'],
  ['F10', 'Open or close this menu'],
];

export function gameplayTips(balance: Balance) {
  return [
    'Win by destroying every opposing keep with your team. Destroying a keep also captures its territory.',
    'Ordered soldiers leave their regiment formation until you give the whole regiment an order or press Rejoin (V).',
    'The barracks raises a wave of troops on a timer. Choose the wave on its command card and watch the budget in Production (V).',
    'Develop the gold mine, forest and quarry early: everything else is paid for from their income.',
    'Keep ranged troops behind infantry. Shield walls block frontal charges, so send knights around the flank.',
    ...trainableTroopKinds().map(k => `${k[0].toUpperCase()}${k.slice(1)}: ${troopRoleDescription(k, balance)}`),
    `Archers deal ${Math.round(balance.attackModifiers.normal.archer.base * 100)}% and musketeers ${Math.round(balance.attackModifiers.normal.musketeer.base * 100)}% damage to keeps and gates. Siege ammunition from the workshop raises that to ${Math.round(balance.attackModifiers.siege * 100)}% for ${balance.support.siege.duration} seconds.`,
    `Closed gates stop ground troops. A gate tower holds ${balance.gates.capacity} archers, musketeers or the hero with +${balance.gates.rangeBonus} range and ${Math.round(balance.gates.mitigation * 100)}% protection.`,
    'The merchant in the center trades only while your living hero stands in its circle. The Iron Golem in the arena drops gold and ore.',
    'Escorting regiments follow the hero. Holding the hero (E) also stops its escorts.',
  ];
}

export interface GameMenuHooks {
  balance: Balance;
  teamColor: string;
  /** Practice matches only. */
  canPause: boolean;
  isPaused(): boolean;
  togglePause(): void;
  leave(): void;
  setQuality(q: Quality): void;
  damageNumbersEnabled(): boolean;
  setDamageNumbersEnabled(enabled: boolean): void;
  screenShakeEnabled(): boolean;
  setScreenShakeEnabled(enabled: boolean): void;
  /** Fill the Match tab (scores, log, developer controls). */
  renderMatch(body: HTMLElement): void;
  /** Called as the menu opens or closes. */
  onToggle?(open: boolean): void;
}

/** The F10 menu: controls, tips, graphics quality, match info, pause and leave. */
export class GameMenu {
  readonly root = document.createElement('div');
  readonly hint = document.createElement('div');
  private body: HTMLElement;
  private tab: MenuTab = 'controls';
  private confirmLeave = false;

  constructor(parent: HTMLElement, hintParent: HTMLElement, private hooks: GameMenuHooks) {
    this.root.id = 'game-menu'; this.root.hidden = true;
    this.root.dataset.graphicsQuality = savedQuality();
    this.root.setAttribute('role', 'dialog'); this.root.setAttribute('aria-modal', 'true'); this.root.setAttribute('aria-label', 'Game menu');
    this.root.innerHTML = `<div class="menu-card theme-frame"><span class="theme-frame__fitting theme-frame__fitting--tl" aria-hidden="true"></span><span class="theme-frame__fitting theme-frame__fitting--tr" aria-hidden="true"></span><span class="theme-frame__fitting theme-frame__fitting--bl" aria-hidden="true"></span><span class="theme-frame__fitting theme-frame__fitting--br" aria-hidden="true"></span><div class="menu-card-inner theme-steel"><div class="menu-leather-header theme-leather" aria-hidden="true"><span class="menu-header-jewel"></span></div><header><strong>Menu</strong><nav>${TABS.map(([id, label]) => `<button type="button" data-menu-tab="${id}">${label}</button>`).join('')}</nav></header><section class="menu-body"></section><footer>${hooks.canPause ? '<button type="button" data-menu="pause"></button>' : ''}<button type="button" data-menu="leave">Leave match</button><button type="button" data-menu="close" class="primary">Return to game <kbd>F10</kbd></button></footer></div></div>`;
    this.root.querySelector<HTMLElement>('.menu-header-jewel')!.style.backgroundColor = hooks.teamColor;
    this.body = this.root.querySelector('.menu-body')!;
    parent.append(this.root);
    this.root.addEventListener('click', e => {
      if (e.target === this.root) { this.close(); return; }
      const b = (e.target as Element).closest<HTMLElement>('[data-menu],[data-menu-tab],[data-quality],[data-damage-numbers],[data-screen-shake]'); if (!b) return;
      if (b.dataset.menuTab) { this.tab = b.dataset.menuTab as MenuTab; this.render(); }
      if (b.dataset.quality) { localStorage.setItem(QUALITY_KEY, b.dataset.quality); this.root.dataset.graphicsQuality = b.dataset.quality; hooks.setQuality(b.dataset.quality as Quality); this.render(); }
      if (b.dataset.damageNumbers !== undefined) {
        const enabled = (b as HTMLInputElement).checked;
        saveDamageNumbersPreference(enabled);
        hooks.setDamageNumbersEnabled(enabled);
        this.update();
      }
      if (b.dataset.screenShake !== undefined) {
        const enabled = (b as HTMLInputElement).checked;
        saveScreenShakePreference(enabled);
        hooks.setScreenShakeEnabled(enabled);
        this.update();
      }
      if (b.dataset.menu === 'close') this.close();
      if (b.dataset.menu === 'pause') { hooks.togglePause(); this.update(); }
      if (b.dataset.menu === 'leave') { if (this.confirmLeave) hooks.leave(); else { this.confirmLeave = true; this.update(); } }
    });
    // Capture phase, so the menu sees F10 and Esc before battlefield hotkeys, and swallows them while open.
    window.addEventListener('keydown', e => {
      if (e.key === 'F10') { e.preventDefault(); e.stopPropagation(); this.toggle(); return; }
      if (this.root.hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); this.close(); }
      e.stopPropagation();
    }, true);

    this.hint.id = 'f10-hint'; this.hint.setAttribute('role', 'status');
    this.hint.innerHTML = '<span>Press <kbd>F10</kbd> for controls, tips and the menu</span><button type="button" aria-label="Dismiss hint">✕</button>';
    this.hint.hidden = localStorage.getItem(HINT_KEY) === '1';
    this.hint.querySelector('button')!.addEventListener('click', () => this.dismissHint());
    hintParent.append(this.hint);
  }

  get open() { return !this.root.hidden; }
  toggle() { if (this.open) this.close(); else this.show(); }
  show(tab?: MenuTab) {
    if (tab) this.tab = tab;
    this.root.hidden = false; this.confirmLeave = false; this.dismissHint();
    this.render(); this.hooks.onToggle?.(true);
    this.root.querySelector<HTMLButtonElement>('[data-menu="close"]')!.focus();
  }
  close() { if (!this.open) return; this.root.hidden = true; this.hooks.onToggle?.(false); }
  private dismissHint() { this.hint.hidden = true; localStorage.setItem(HINT_KEY, '1'); }

  private render() {
    this.root.querySelectorAll<HTMLElement>('[data-menu-tab]').forEach(b => b.classList.toggle('active', b.dataset.menuTab === this.tab));
    const quality = savedQuality();
    this.body.innerHTML = this.tab === 'controls' ? `<table class="controls-table">${CONTROLS.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>`
      : this.tab === 'tips' ? `<ul class="tips">${gameplayTips(this.hooks.balance).map(t => `<li>${t}</li>`).join('')}</ul>`
      : this.tab === 'graphics' ? `<h2>Graphics quality</h2><div class="quality-options">${(['low', 'medium', 'high'] as const).map(q => `<button type="button" data-quality="${q}" class="${q === quality ? 'active' : ''}" aria-pressed="${q === quality}"><strong>${q[0].toUpperCase()}${q.slice(1)}</strong><small>${q === 'low' ? '0.75× resolution, blob shadows and fewer particles' : q === 'medium' ? '1× resolution, 1024px sun shadows' : 'Up to 1.5× resolution, 2048px shadows and full detail'}</small></button>`).join('')}</div><label class="damage-numbers-option"><input type="checkbox" data-damage-numbers aria-label="Damage numbers"><span><strong>Damage numbers</strong><small>Show damage above units. Saved on this computer.</small></span></label><label class="damage-numbers-option"><input type="checkbox" data-screen-shake aria-label="Screen shake"><span><strong>Screen shake</strong><small>Show impact shake for major collapses. Saved on this computer.</small></span></label><p>Credits: <a href="/models/asset-credits.md" target="_blank" rel="noreferrer">KayKit + Quaternius CC0 asset credits</a></p>`
      : '<div id="menu-match"></div>';
    if (this.tab === 'match') this.hooks.renderMatch(this.body.querySelector('#menu-match')!);
    this.update();
  }
  /** Refresh live parts: pause label, leave confirmation, match tab. */
  update() {
    if (!this.open) return;
    const pause = this.root.querySelector<HTMLButtonElement>('[data-menu="pause"]');
    if (pause) pause.textContent = this.hooks.isPaused() ? 'Resume' : 'Pause';
    const leave = this.root.querySelector<HTMLButtonElement>('[data-menu="leave"]')!;
    leave.textContent = this.confirmLeave ? 'Really leave? Click again' : 'Leave match'; leave.classList.toggle('danger', this.confirmLeave);
    const damageNumbers = this.body.querySelector<HTMLInputElement>('[data-damage-numbers]');
    if (damageNumbers) damageNumbers.checked = this.hooks.damageNumbersEnabled();
    const screenShake = this.body.querySelector<HTMLInputElement>('[data-screen-shake]');
    if (screenShake) screenShake.checked = this.hooks.screenShakeEnabled();
    const match = this.body.querySelector<HTMLElement>('#menu-match'); if (match) this.hooks.renderMatch(match);
  }
}
