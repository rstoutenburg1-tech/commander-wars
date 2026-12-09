import './style.css';
import { createWorld } from './game/world';
import { step } from './game/simulation';
import { MAP, RULES } from './game/config';
import { localPlayer, type MatchSettings } from './game/match';
import type { World } from './game/types';
import { Battlefield } from './view/battlefield';
import { Input } from './view/input';
import { HUD, hudMarkup } from './ui/hud';
import { SetupScreen } from './ui/setup';
import type { NetworkClient } from './network/client';

const app = document.querySelector<HTMLDivElement>('#app')!;
const query = new URLSearchParams(location.search);
let setup: SetupScreen | undefined;

function startGame(w: World, client?: NetworkClient) {
  setup?.destroy();
  app.innerHTML = hudMarkup(!!client);
  const view = new Battlefield(document.querySelector('#battlefield')!);
  view.center(MAP.bases[localPlayer(w)]);
  const input = new Input(w, view, client ? action => client.sendAction(action) : undefined);
  const leave = () => { client?.disconnect(); location.assign(location.pathname + '?setup=1'); };
  const hud = new HUD(w, input, view, { online: !!client, leave });
  input.onChange = () => hud.update();
  let refreshConnection: (() => void) | undefined;
  if (client) {
    const connection = document.querySelector<HTMLElement>('#network-status')!;
    const notice = document.querySelector<HTMLElement>('#network-notice')!;
    const noticeText = notice.querySelector('span')!;
    const reconnect = notice.querySelector<HTMLButtonElement>('#reconnect')!;
    refreshConnection = () => {
      const timing = client.latencyMs === undefined ? '' : ` · ${Math.round(client.latencyMs)} ms`;
      connection.textContent = `${client.code} · Team ${w.players[localPlayer(w)].alliance + 1} · ${client.status === 'connected' ? `Online${timing}` : client.status}`;
      connection.classList.toggle('pending', client.pendingCount > 0); connection.dataset.pending = client.pendingCount ? `${client.pendingCount} pending` : '';
      connection.classList.toggle('slow', (client.latencyMs ?? 0) > 180);
      connection.dataset.tip = `Ping to the server${client.pendingCount ? ` · ${client.pendingCount} command${client.pendingCount === 1 ? '' : 's'} waiting for the server` : ''}`;
    };
    reconnect.addEventListener('click', () => client.reconnect());
    const status = (state: string, message: string) => {
      refreshConnection!();
      notice.hidden = state === 'connected';
      noticeText.textContent = message; reconnect.hidden = state !== 'disconnected';
    };
    client.onStatus(status);
    client.onMessage(message => {
      if (message.type === 'error') { notice.hidden = false; noticeText.textContent = message.message; setTimeout(() => { if (client.status === 'connected') notice.hidden = true; }, 3500); }
    });
    status(client.status, client.lastError);
  }
  if (query.has('debug')) Object.assign(window, { commanderWars: { world: w, input, view, step, hud, client } });
  let last = performance.now(), accumulator = 0, uiTime = 0;
  function frame(now: number) {
    const elapsed = Math.min((now - last) / 1000, 0.1); last = now;
    if (!client) {
      if (!w.paused && w.winner === null) accumulator += elapsed * hud.speed;
      while (accumulator >= RULES.tick) { step(w, RULES.tick); accumulator -= RULES.tick; }
    }
    input.update(); view.pan(elapsed); view.render(client?.renderWorld(now) ?? w, input.selected, input.hoverTarget);
    if ((uiTime += elapsed) > 0.15) { uiTime = 0; hud.update(); refreshConnection?.(); }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// Existing developer smoke pages can start practice directly; normal play uses setup.
if (query.has('debug') && !query.has('setup') && !query.has('room') && !query.has('lobby')) startGame(createWorld());
else setup = new SetupScreen({ root: app, onSolo: (settings: MatchSettings) => startGame(createWorld(settings)), onMatch: startGame });
