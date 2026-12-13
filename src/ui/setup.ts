import { TEAMS, type MatchSettings, type MatchSlot, type World } from '../game/core';
import { NetworkClient, type LobbyView } from '../network/client';
import { beastEmblemSvg } from '../view/heraldry';
import { TEAM_PALETTE, teamHex } from '../view/team-palette';

interface SetupOptions {
  root: HTMLElement;
  onSolo: (settings: MatchSettings) => void;
  onMatch: (world: World, client: NetworkClient) => void;
}
function seatName(index: number) { return TEAMS[index].name; }
const escape = (value: unknown) => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
function savedName() { try { return localStorage.getItem('commander-wars-player-name') ?? 'Commander'; } catch { return 'Commander'; } }
function defaultSettings(solo: boolean, name: string): MatchSettings {
  return { slots: TEAMS.map((team, i) => ({ controller: i === 0 || !solo && i === 1 ? 'human' : 'ai', alliance: i, difficulty: 'normal', name: i === 0 ? name : `${team.name} commander` })) };
}
function cloneSettings(settings: MatchSettings): MatchSettings { return { ...settings, slots: settings.slots.map(slot => ({ ...slot })) }; }

/** A small setup screen shared by practice games and public multiplayer lobbies. */
export class SetupScreen {
  private mode: 'home' | 'solo' | 'lobby' = 'home';
  private name = savedName();
  private solo = defaultSettings(true, this.name);
  private client?: NetworkClient;
  private lobby?: LobbyView;
  private error = '';
  private status = '';
  private busy = false;
  private server = '';
  private joinCode = (new URLSearchParams(location.search).get('room') ?? new URLSearchParams(location.search).get('lobby'))?.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) ?? '';
  private active = true;
  private backdrop = document.createElement('div');
  private screen = document.createElement('div');
  private click = (event: Event) => this.onClick(event);
  private change = (event: Event) => this.onChange(event);
  private keydown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && (event.target as HTMLElement).id === 'setup-code') {
      event.preventDefault(); this.options.root.querySelector<HTMLButtonElement>('[data-setup="join"]')?.click();
    }
  };

  constructor(private options: SetupOptions) {
    this.server = new URLSearchParams(location.search).get('server') ?? '';
    options.root.classList.add('setup-active');
    this.backdrop.className = 'setup-backdrop';
    this.backdrop.setAttribute('aria-hidden', 'true');
    const fallback = document.createElement('img');
    fallback.src = '/title/dusk-fallback.svg'; fallback.alt = ''; fallback.decoding = 'async';
    const live = document.createElement('div'); live.className = 'setup-backdrop-live'; live.setAttribute('data-title-backdrop-host', 'true');
    this.backdrop.append(fallback, live);
    this.screen.className = 'setup-screen';
    options.root.replaceChildren(this.backdrop, this.screen);
    options.root.addEventListener('click', this.click);
    options.root.addEventListener('change', this.change);
    options.root.addEventListener('keydown', this.keydown);
    this.render();
  }

  destroy() {
    this.active = false;
    this.options.root.removeEventListener('click', this.click);
    this.options.root.removeEventListener('change', this.change);
    this.options.root.removeEventListener('keydown', this.keydown);
    this.options.root.classList.remove('setup-active');
  }

  private readIdentity() {
    const field = this.options.root.querySelector<HTMLInputElement>('#setup-name');
    if (field) this.name = field.value.trim().slice(0, 24) || 'Commander';
    const endpoint = this.options.root.querySelector<HTMLInputElement>('#setup-server');
    if (endpoint) this.server = endpoint.value.trim();
    const code = this.options.root.querySelector<HTMLInputElement>('#setup-code');
    if (code) this.joinCode = code.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    try { localStorage.setItem('commander-wars-player-name', this.name); } catch { /* The current name still works. */ }
  }

  private async onClick(event: Event) {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-setup]');
    if (!button || button.disabled) return;
    this.readIdentity();
    const action = button.dataset.setup;
    this.error = '';
    if (action === 'solo') { this.mode = 'solo'; this.solo.slots[0].name = this.name; this.render(); }
    else if (action === 'play') { this.destroy(); this.options.onSolo(cloneSettings(this.solo)); }
    else if (action === 'host' || action === 'join') {
      if (action === 'join' && !this.joinCode) { this.error = 'Enter a lobby code to join your friends.'; this.render(); return; }
      this.connect(action);
    } else if (action === 'resume') {
      const session = NetworkClient.savedSession();
      if (session) { this.server = session.url; this.joinCode = session.code; this.connect('resume', session.token); }
    } else if (action === 'back' || action === 'leave') {
      this.client?.disconnect(); this.client = undefined; this.lobby = undefined;
      this.mode = 'home'; this.busy = false; this.status = ''; this.render();
    } else if (action === 'ffa' || action === '2v2') {
      const settings = cloneSettings(this.mode === 'solo' ? this.solo : this.lobby!.settings);
      settings.slots.forEach((slot, i) => slot.alliance = action === 'ffa' ? i : i < 2 ? 0 : 1);
      if (this.mode === 'solo') { this.solo = settings; this.render(); }
      else this.configure(settings);
    } else if (action === 'ready') {
      const self = this.lobby?.members.find(member => member.seat === this.client?.seat);
      this.client?.ready(!self?.ready);
    } else if (action === 'start') this.client?.start();
    else if (action === 'reconnect') this.client?.reconnect();
    else if (action === 'copy' || action === 'share') {
      const text = action === 'copy' ? this.lobby!.code : this.shareUrl();
      try { await navigator.clipboard.writeText(text); this.status = action === 'copy' ? 'Lobby code copied.' : 'Invite link copied.'; }
      catch { this.status = `Copy ${action === 'copy' ? 'the code above' : 'the invite link below'} to invite a friend.`; }
      this.render();
    }
  }

  private onChange(event: Event) {
    const field = event.target as HTMLSelectElement;
    if (field.id === 'setup-name' || field.id === 'setup-server' || field.id === 'setup-code') { this.readIdentity(); return; }
    if (field.dataset.slot === undefined || !field.dataset.field) return;
    const index = Number(field.dataset.slot), key = field.dataset.field as keyof MatchSlot;
    const source = this.mode === 'solo' ? this.solo : this.lobby?.settings;
    if (!source || index < 0 || index > 3) return;
    const settings = cloneSettings(source);
    const slot = settings.slots[index];
    if (key === 'alliance') slot.alliance = Number(field.value);
    else if (key === 'controller') slot.controller = field.value as MatchSlot['controller'];
    else if (key === 'difficulty') slot.difficulty = field.value as MatchSlot['difficulty'];
    if (this.mode === 'solo') { this.solo = settings; this.render(); }
    else if (this.lobby?.hostId === this.client?.id) this.configure(settings);
    else if (key === 'alliance') this.client?.chooseTeam(slot.alliance);
  }

  private configure(settings: MatchSettings) {
    if (!this.lobby || !this.client) return;
    // Preserve rapid successive edits while the server acknowledges each change.
    this.lobby.settings = settings;
    this.lobby.members = this.lobby.members.map(member => ({ ...member, ready: member.id === this.lobby!.hostId }));
    this.client.updateSettings(settings); this.render();
  }

  private connect(mode: 'host' | 'join' | 'resume', token?: string) {
    this.client?.disconnect();
    this.busy = true; this.status = 'Connecting to the lobby server…'; this.render();
    this.client = new NetworkClient({
      onLobby: lobby => { this.lobby = lobby; this.mode = 'lobby'; this.busy = false; this.error = ''; this.render(); },
      onStatus: (_state, message) => { this.status = message; this.busy = this.client?.status === 'connecting'; this.render(); },
      onError: message => { this.error = message; this.busy = false; this.render(); },
      onMatch: (world, client) => { this.destroy(); this.options.onMatch(world, client); },
    });
    this.client.connect({ mode, name: this.name, code: this.joinCode, settings: defaultSettings(false, this.name), url: this.server || undefined, token });
  }

  private shareUrl() {
    const url = new URL(location.href); url.search = ''; url.hash = '';
    url.searchParams.set('room', this.lobby!.code);
    if (this.server) url.searchParams.set('server', this.server);
    return url.toString();
  }

  private slots(settings: MatchSettings, solo = false) {
    const host = solo || this.lobby?.hostId === this.client?.id;
    const online = solo || this.client?.status === 'connected';
    const hostSeat = this.lobby?.members.find(member => member.id === this.lobby?.hostId)?.seat;
    return settings.slots.map((slot, i) => {
      const member = this.lobby?.members.find(member => member.seat === i);
      const self = !solo && this.client?.seat === i;
      const occupied = !!member;
      const controlDisabled = !online || !host || i === (solo ? 0 : hostSeat) || occupied;
      const teamDisabled = !online || !host && !self;
      const teamName = seatName(i);
      const who = solo && i === 0 ? `${this.name} · You` : slot.controller === 'ai' ? slot.name : slot.controller === 'closed' ? 'Empty section' : member ? `${member.name}${self ? ' · You' : ''}` : 'Waiting for a player';
      const connection = slot.controller === 'ai' ? `${slot.difficulty} AI` : slot.controller === 'closed' ? 'Excluded from the match' : solo ? 'Ready' : member ? `${member.connected ? member.ready ? 'Ready' : 'Not ready' : 'Disconnected'}` : 'Share the lobby code';
      const teamClass = `team-${teamName.toLowerCase()}`;
      const heraldry = TEAM_PALETTE[i];
      return `<article class="setup-seat theme-steel ${teamClass} seat-${i}"><div class="seat-heading"><span class="theme-pill setup-team-pill ${teamClass}"><span class="theme-team-marker" aria-hidden="true"></span><span class="setup-team-emblem" role="img" aria-label="${teamName} ${heraldry.beast}" data-beast="${heraldry.beast}" data-team-color="${teamHex(i)}">${beastEmblemSvg(heraldry.beast)}</span>${escape(teamName)}</span><span class="seat-readiness theme-pill ${member?.ready || solo || slot.controller === 'ai' ? 'is-ready' : ''}">${escape(connection)}</span></div><p class="seat-name">${escape(who)}</p><div class="setup-seat-fields"><label class="theme-field"><span class="theme-label">Player</span><select class="theme-input" data-slot="${i}" data-field="controller" aria-label="${teamName} player type" ${controlDisabled ? 'disabled' : ''}>${['human', 'ai', 'closed'].map(value => `<option value="${value}" ${slot.controller === value ? 'selected' : ''} ${solo && i !== 0 && value === 'human' ? 'disabled' : ''}>${value === 'human' ? 'Human' : value === 'ai' ? 'AI' : 'Closed'}</option>`).join('')}</select></label><label class="theme-field"><span class="theme-label">Team</span><select class="theme-input" data-slot="${i}" data-field="alliance" aria-label="${teamName} team" ${teamDisabled || slot.controller === 'closed' ? 'disabled' : ''}>${TEAMS.map((team, index) => `<option value="${index}" ${slot.alliance === index ? 'selected' : ''}>${escape(team.name)}</option>`).join('')}</select></label><label class="theme-field"><span class="theme-label">AI difficulty</span><select class="theme-input" data-slot="${i}" data-field="difficulty" aria-label="${teamName} AI difficulty" ${!online || !host || slot.controller !== 'ai' ? 'disabled' : ''}>${['easy', 'normal', 'hard'].map(level => `<option value="${level}" ${slot.difficulty === level ? 'selected' : ''}>${level[0].toUpperCase()}${level.slice(1)}</option>`).join('')}</select></label></div></article>`;
    }).join('');
  }

  private startReason(settings: MatchSettings) {
    const active = settings.slots.filter(slot => slot.controller !== 'closed');
    if (active.length < 2) return 'Open at least two sections.';
    if (new Set(active.map(slot => slot.alliance)).size < 2) return 'Choose at least two opposing teams.';
    if (this.mode === 'solo') return '';
    for (let i = 0; i < settings.slots.length; i++) {
      if (settings.slots[i].controller !== 'human') continue;
      const member = this.lobby?.members.find(member => member.seat === i);
      if (!member) return `Waiting for a player in the ${seatName(i).toLowerCase()} section. Set it to AI or closed to start without them.`;
      if (!member.connected) return `Waiting for ${member.name} to reconnect.`;
      if (!member.ready) return `${member.name} must click Ready.`;
    }
    return '';
  }

  private render() {
    if (!this.active) return;
    const home = this.mode === 'home';
    let content = '';
    if (home) content = `<div class="setup-titleplate theme-steel theme-chamfer"><h1 id="setup-title">Commander Wars</h1></div><p class="setup-lead">Defend your keep, field an army and defeat the opposing teams.</p><label class="setup-name theme-field" for="setup-name"><span class="theme-label">Your name</span><input class="theme-input" id="setup-name" maxlength="24" autocomplete="nickname" value="${escape(this.name)}"></label><div class="setup-home-actions"><button class="theme-button theme-button--primary" data-setup="solo" ${this.busy ? 'disabled' : ''}><strong>Play against AI</strong><small>Choose teams and difficulty</small></button><button class="theme-button" data-setup="host" ${this.busy ? 'disabled' : ''}><strong>Host a lobby</strong><small>Invite friends with a lobby code</small></button></div><fieldset class="setup-join theme-divider"><legend>Join a friend's lobby</legend><div><input class="theme-input theme-input--code" id="setup-code" aria-label="Lobby code" maxlength="8" placeholder="Lobby code" autocomplete="off" value="${escape(this.joinCode)}"><button class="theme-button theme-button--quiet" data-setup="join" ${this.busy ? 'disabled' : ''}><strong>Join</strong></button></div></fieldset>${NetworkClient.savedSession() ? '<button class="setup-resume theme-button theme-button--quiet" data-setup="resume"><strong>Reconnect to your last lobby or match</strong></button>' : ''}<details class="setup-server"><summary>Connection settings</summary><label class="theme-field" for="setup-server"><span class="theme-label">Server address</span><input class="theme-input" id="setup-server" type="url" placeholder="Use this website's server" value="${escape(this.server)}"></label><p>Leave blank to use this website. Use a custom server only when your host provides its address.</p></details>`;
    else {
      const solo = this.mode === 'solo', settings = solo ? this.solo : this.lobby!.settings;
      const host = solo || this.lobby?.hostId === this.client?.id;
      const self = this.lobby?.members.find(member => member.seat === this.client?.seat);
      const reason = this.startReason(settings);
      const online = solo || this.client?.status === 'connected';
      content = `<div class="setup-topline"><button class="theme-button theme-button--quiet" data-setup="${solo ? 'back' : 'leave'}"><strong>${solo ? 'Back' : 'Leave lobby'}</strong></button><h1 class="theme-steel theme-chamfer">${solo ? 'Game setup' : 'Your lobby'}</h1></div>${!solo ? `<div class="setup-invite theme-steel"><div class="setup-lobby-code"><small>Lobby code</small><strong id="lobby-code">${escape(this.lobby!.code)}</strong></div><div class="setup-invite-buttons"><button class="theme-button theme-button--quiet" data-setup="copy"><strong>Copy code</strong></button><button class="theme-button theme-button--quiet" data-setup="share"><strong>Copy invite link</strong></button></div></div><label class="setup-invite-link" for="setup-share-url"><span class="theme-label">Invite link</span><input class="theme-input setup-share-url" id="setup-share-url" aria-label="Invite link" readonly value="${escape(this.shareUrl())}"></label>` : ''}<p class="setup-lead">Players on the same team fight together. Closed sections sit out.</p><div class="setup-presets"><span class="theme-label">Teams</span><button class="theme-button theme-button--quiet" data-setup="ffa" ${host && online ? '' : 'disabled'}><strong>Free for all</strong></button><button class="theme-button theme-button--quiet" data-setup="2v2" ${host && online ? '' : 'disabled'}><strong>2 vs 2</strong></button></div><div class="setup-seats">${this.slots(settings, solo)}</div><p class="setup-difficulty-note theme-pill">Easy AI builds and attacks more slowly. Hard AI acts earlier and adapts faster. Every player uses the same combat and resource rules.</p><div class="setup-launch">${solo ? `<button class="theme-button theme-button--primary" data-setup="play" ${reason ? 'disabled' : ''}><strong>Start game</strong><small>Enter the battlefield</small></button>` : `<button class="theme-button theme-button--quiet ${self?.ready ? 'active' : ''}" data-setup="ready" ${online ? '' : 'disabled'}><strong>${self?.ready ? 'Ready ✓ · Unready' : 'Ready'}</strong></button>${host ? `<button class="theme-button theme-button--primary" data-setup="start" ${reason || !online ? 'disabled' : ''}><strong>Start match</strong><small>Begin when every commander is ready</small></button>` : '<span class="theme-pill">The host starts the match when everyone is ready.</span>'}`}<p class="theme-pill" id="setup-start-reason">${escape(reason || (solo ? 'Ready to play.' : 'All commanders are ready.'))}</p></div>`;
    }
    this.screen.classList.toggle('setup-screen--home', home);
    this.screen.classList.toggle('setup-screen--sub', !home);
    this.screen.innerHTML = `<section class="setup-card theme-frame"><span class="theme-frame__fitting theme-frame__fitting--tl" aria-hidden="true"></span><span class="theme-frame__fitting theme-frame__fitting--tr" aria-hidden="true"></span><span class="theme-frame__fitting theme-frame__fitting--bl" aria-hidden="true"></span><span class="theme-frame__fitting theme-frame__fitting--br" aria-hidden="true"></span><img class="setup-crest" src="/crest.svg" width="76" height="76" alt=""><div class="setup-leather-header theme-leather" aria-hidden="true"><span class="setup-header-jewel"></span></div><div class="setup-card-body theme-steel">${content}<div class="setup-feedback" aria-live="polite"><p class="setup-status">${escape(this.status)}</p><p class="setup-error" role="alert">${escape(this.error)}</p>${this.client?.status === 'disconnected' ? '<button class="theme-button theme-button--quiet" data-setup="reconnect"><strong>Reconnect</strong></button>' : ''}</div></div></section>`;
  }
}
