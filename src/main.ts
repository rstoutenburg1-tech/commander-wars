import './style.css';
import { createWorld, localPlayer, projectWalkable, spawn, step, walkable, type MatchSettings, type Point, type Unit, type World } from './game/core';
import { hasUnitFlag, isStructureUnit, isTroopDefinition, trainableTroopKinds, unitDefinitions, type Kind } from './game/units';
import { Battlefield, type Quality } from './view/cartoon-battlefield';
import { preloadAssets, type RuntimeAssets, type RuntimeAssetProgress } from './view/asset-loader';
import { Input } from './view/input';
import { HUD, hudMarkup } from './ui/bottom-hud';
import { SetupScreen } from './ui/setup';
import { TitleBackdrop } from './ui/title-backdrop';
import { savedQuality } from './ui/game-menu';
import { benchArmyFillPlan, benchFightCentroid } from './view/graphics';
import { LoadingScreen } from './ui/loading-screen';
import type { NetworkClient } from './network/client';

const app = document.querySelector<HTMLDivElement>('#app')!;
const query = new URLSearchParams(location.search);
let setup: SetupScreen | undefined;
let titleBackdrop: TitleBackdrop | undefined;
let runtimeAssets: Promise<RuntimeAssets | undefined> | undefined;
const runtimeAssetListeners = new Set<(progress: RuntimeAssetProgress) => void>();
let latestRuntimeProgress: RuntimeAssetProgress = { done: 0, total: 0, fraction: 0, loadedBytes: 0, totalBytes: 0, failed: 0 };

function publishRuntimeAssetProgress(progress: RuntimeAssetProgress) {
  latestRuntimeProgress = progress;
  for (const listener of runtimeAssetListeners) listener(progress);
}

function loadRuntimeAssets(onProgress?: (progress: RuntimeAssetProgress) => void) {
  if (onProgress) { runtimeAssetListeners.add(onProgress); onProgress(latestRuntimeProgress); }
  if (!runtimeAssets) runtimeAssets = new Promise(resolve => {
    let settled = false;
    const finish = (assets: RuntimeAssets | undefined, stalled = false) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      if (stalled) publishRuntimeAssetProgress({ ...latestRuntimeProgress, done: latestRuntimeProgress.total || 1, total: latestRuntimeProgress.total || 1, fraction: 1, failed: latestRuntimeProgress.failed || 1 });
      else if (latestRuntimeProgress.fraction < 1) publishRuntimeAssetProgress({ ...latestRuntimeProgress, done: latestRuntimeProgress.total, fraction: 1 });
      resolve(assets);
    };
    const timeout = window.setTimeout(() => finish(undefined, true), 15000);
    void preloadAssets(progress => { if (!settled) publishRuntimeAssetProgress(progress); }).then(assets => finish(assets), () => finish(undefined, true));
  });
  return runtimeAssets;
}
declare global {
  interface Window {
    __bench?: {
      fps: number; frameMs: { p50: number; p95: number }; quality: string; drawCalls: number; triangles: number;
      units: number; armyUnits: number; bosses: number; livingUnits: number;
      unitsOnScreen: number; // Minimum frustum count across the measured window.
      unitsOnScreenAverage: number; unitsOnScreenMaximum: number; unitsOnScreenAtEnd: number;
      drawCallsByPass: { scene: number; shadow: number; grade: number; bloomExtract: number; bloomBlurHorizontal: number; bloomBlurVertical: number; composite: number };
      drawCallsByCategory: { world: number; terrain: number; decor: number; units: number; structures: number; effects: number; other: number; unclassified: number; atmosphere: number };
      remains: { corpses: number; stains: number; sprays: number };
    };
    __titleBackdropTest?: TitleBackdrop;
    __cw?: {
      world: World;
      input: Input;
      view: Battlefield;
      step: typeof step;
      spawnTestFootmen?: (count: number, position: { x: number; z: number }, regiment?: number, spacing?: number) => number[];
      navigation?: {
        walkable: (point: { x: number; z: number }) => boolean;
        projectWalkable: (point: { x: number; z: number }) => { x: number; z: number };
      };
    };
  }
}

function benchTroops(w: World) { return w.units.filter(unit => unit.hp > 0 && isTroopDefinition(unit.kind)); }
function benchArmyUnits(w: World) { return w.units.filter(unit => unit.hp > 0 && (isTroopDefinition(unit.kind) || hasUnitFlag(unit.kind, 'hero'))); }
function benchBossUnits(w: World) { return w.units.filter(unit => unit.hp > 0 && hasUnitFlag(unit.kind, 'boss')); }
function benchCluster(w: World) {
  const cells = new Map<string, World['units']>();
  for (const unit of benchTroops(w)) {
    const key = `${Math.floor(unit.x / 28)},${Math.floor(unit.z / 28)}`;
    const cell = cells.get(key) ?? []; cell.push(unit); cells.set(key, cell);
  }
  const mixed = (units: World['units']) => new Set(units.map(unit => unit.team)).size > 1 ? 1 : 0;
  const units = [...cells.values()].sort((a, b) => mixed(b) - mixed(a) || b.length - a.length)[0] ?? [];
  return units.length ? { x: units.reduce((sum, unit) => sum + unit.x, 0) / units.length, z: units.reduce((sum, unit) => sum + unit.z, 0) / units.length } : { x: 0, z: 0 };
}

function fillBenchArmies(w: World) {
  const center = w.map.boss;
  const layout = benchArmyFillPlan(w.players.filter(player => !player.eliminated).map(player => player.id), w.balance.rules.armyCap, trainableTroopKinds(), center);
  w.units = w.units.filter(unit => !isTroopDefinition(unit.kind));
  const regimentCount = w.balance.rules.regimentCount;
  const teamSlots = new Map<number, number>();
  for (const placement of layout.troops) {
    const slot = teamSlots.get(placement.team) ?? 0;
    teamSlots.set(placement.team, slot + 1);
    const unit = spawn(w, placement.team, placement.kind, { x: placement.x, z: placement.z }, slot % regimentCount);
    unit.facing = placement.facing;
    unit.order = 'advance'; unit.goal = { x: center.x, z: center.z }; unit.tactical = true;
  }
  for (const placement of layout.heroes) {
    const hero = w.units.find(unit => unit.team === placement.team && hasUnitFlag(unit.kind, 'hero'));
    if (!hero) continue;
    hero.x = placement.x; hero.z = placement.z; hero.facing = placement.facing;
    hero.order = 'advance'; hero.goal = { x: center.x, z: center.z }; hero.tactical = true;
  }
}

function keepBenchArmiesInArena(w: World, actors: { unit: Unit; spawn: Point }[]) {
  const liveIds = new Set(w.units.map(unit => unit.id));
  for (const actor of actors) {
    let unit = actor.unit;
    const origin = actor.spawn;
    const outOfArena = Math.hypot(unit.x - w.map.boss.x, unit.z - w.map.boss.z) > 18;
    if (unit.hp > 0 && liveIds.has(unit.id) && !outOfArena) continue;
    if (unit.hp <= 0 && isTroopDefinition(unit.kind)) {
      // A fallen troop stays dead so the view shows its body; a fresh recruit replaces it.
      unit = actor.unit = spawn(w, unit.team, unit.kind, { ...origin }, unit.regiment);
      liveIds.add(unit.id);
    } else if (liveIds.has(unit.id)) { w.units.splice(w.units.findIndex(candidate => candidate.id === unit.id), 1); liveIds.delete(unit.id); }
    unit.x = origin.x; unit.z = origin.z; unit.hp = unit.maxHp;
    unit.order = 'advance'; unit.goal = { x: w.map.boss.x, z: w.map.boss.z }; unit.tactical = true;
    unit.target = undefined; unit.autoTarget = undefined; unit.autoTargetAnchor = undefined; unit.reacquireAfter = undefined;
    unit.navigationStuck = undefined; unit.navigationRoute = undefined; unit.marchProgress = undefined; unit.movementGroup = undefined;
    unit.attackTimer = 0; unit.travel = 0;
    if (!liveIds.has(unit.id)) { w.units.push(unit); liveIds.add(unit.id); }
  }
}

function createShowcaseWorld() {
  const w = createWorld();
  w.units = w.units.filter(unit => isStructureUnit(unit.kind) || hasUnitFlag(unit.kind, 'boss'));
  const boss = w.units.find(unit => hasUnitFlag(unit.kind, 'boss')); if (boss) { boss.x = 16; boss.z = 8; }
  const kinds = [...trainableTroopKinds(), ...unitDefinitions().filter(definition => definition.category === 'hero').map(definition => definition.id)];
  for (let team = 0; team < 4; team++) for (let column = 0; column < kinds.length; column++) {
    const unit = spawn(w, team, kinds[column] as Kind, { x: (column - 2) * 4, z: -4 + team * 4 });
    unit.facing = Math.PI;
  }
  w.paused = true; w.aiEnabled = false; w.localPlayer = 0; w.winner = null;
  return w;
}

async function startGame(w: World, client?: NetworkClient) {
  titleBackdrop?.dispose(); titleBackdrop = undefined;
  setup?.destroy();
  const loading = new LoadingScreen(w.balance, w.players[localPlayer(w)]?.alliance ?? 0);
  app.replaceChildren(loading.root);
  const loadingProgress = (progress: RuntimeAssetProgress) => loading.setAssetProgress(progress);
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  const assets = await loadRuntimeAssets(loadingProgress);
  runtimeAssetListeners.delete(loadingProgress);
  loading.finishAssetLoad();
  app.innerHTML = hudMarkup(!!client, w.balance);
  app.append(loading.root);
  const view = new Battlefield(document.querySelector('#battlefield')!, assets, w.map);
  const fullArmyBench = query.get('armies') === 'full';
  const benchArmyAtStart = benchArmyUnits(w).length;
  const benchArmyFixture = fullArmyBench ? benchArmyUnits(w).map(unit => ({ unit, spawn: { x: unit.x, z: unit.z } })) : [];
  const benchBossesAtStart = benchBossUnits(w).length;
  const requestedQuality = query.get('quality');
  const benchQuality = requestedQuality === 'low' || requestedQuality === 'medium' || requestedQuality === 'high' ? requestedQuality : savedQuality();
  if (query.has('showcase')) { view.setShowcase(true); view.setZoom(30); view.center({ x: 4, z: 4 }); }
  else if (fullArmyBench) { view.setZoom(84); view.center(w.map.boss); }
  else view.center(query.has('bench') ? benchCluster(w) : w.map.territories[localPlayer(w)].base);
  const input = new Input(w, view, client ? action => client.sendAction(action) : undefined);
  const leave = () => { client?.disconnect(); location.assign(location.pathname + '?setup=1'); };
  const hud = new HUD(w, input, view, { online: !!client, leave, showcase: query.has('showcase'), quality: query.has('bench') ? benchQuality : undefined });
  input.onChange = () => hud.update();
  // Browser selection tests opt in explicitly; normal game pages expose no test state.
  if (query.has('testhooks')) {
    const spawnTestFootmen = (count: number, position: { x: number; z: number }, regiment = 1, spacing = 3) => {
      if (!Number.isInteger(count) || count < 1 || count > 40 || !Number.isFinite(spacing) || spacing <= 0) throw new RangeError('Invalid browser test footman fixture');
      const group = w.regiments.find(candidate => candidate.team === localPlayer(w) && candidate.index === regiment);
      if (!group) throw new RangeError(`Unknown browser test regiment ${regiment}`);
      group.movement = 'hold'; group.anchor = { ...position }; group.goal = { ...position }; group.target = undefined;
      return Array.from({ length: count }, (_, index) => spawn(w, localPlayer(w), 'footman', {
        x: position.x + index % 4 * spacing,
        z: position.z + Math.floor(index / 4) * spacing,
      }, regiment).id);
    };
    window.__cw = {
      world: w, input, view, step, spawnTestFootmen,
      navigation: {
        walkable: point => walkable(point, w.map, w.structures, w.units),
        projectWalkable: point => projectWalkable(point, w.map, w.structures, w.units),
      },
    };
  }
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
  let last = performance.now(), accumulator = 0, uiTime = 0, benchFollowTimer = 0, firstMatchFrame = true;
  const benchFrames: number[] = [];
  let benchUnitsOnScreenMinimum = Number.POSITIVE_INFINITY, benchUnitsOnScreenMaximum = 0, benchUnitsOnScreenTotal = 0, benchUnitsOnScreenSamples = 0;
  let benchStart = performance.now();
  let benchReported = false;
  const benchReadout = query.has('bench') ? Object.assign(document.createElement('div'), { className: 'bench-readout', textContent: 'Benchmark warming up…' }) : undefined;
  if (benchReadout) document.body.append(benchReadout);
  function frame(now: number) {
    const frameTimeMs = now - last;
    const elapsed = Math.min(frameTimeMs / 1000, 0.1); last = now;
    if (!client) {
      if (query.has('showcase')) w.time += elapsed;
      if (!w.paused && w.winner === null) accumulator += elapsed * hud.speed;
      while (accumulator >= w.balance.rules.tick) {
        step(w, w.balance.rules.tick);
        if (fullArmyBench) keepBenchArmiesInArena(w, benchArmyFixture);
        accumulator -= w.balance.rules.tick;
      }
      if (query.has('bench')) w.winner = null;
    }
    if (query.has('bench') && !fullArmyBench && (benchFollowTimer += elapsed) >= 0.5) { benchFollowTimer = 0; view.center(benchCluster(w)); }
    input.update(); view.pan(elapsed);
    if (fullArmyBench) view.center(benchFightCentroid(benchArmyUnits(w), w.map.boss));
    view.render(client?.renderWorld(now) ?? w, input.selected, input.hoverTarget, input.selectedTerritorySite);
    if (firstMatchFrame) {
      firstMatchFrame = false;
      view.canvas.dataset.firstRenderedFrame = 'true';
      loading.complete();
      requestAnimationFrame(() => loading.destroy());
    }
    if (query.has('bench') && !benchReported) {
      benchFrames.push(frameTimeMs);
      const visibleUnits = w.units.filter(unit => unit.hp > 0 && (isTroopDefinition(unit.kind) || hasUnitFlag(unit.kind, 'hero') || hasUnitFlag(unit.kind, 'boss')));
      const visibleCount = visibleUnits.filter(unit => view.isInCameraFrustum(unit)).length;
      benchUnitsOnScreenMinimum = Math.min(benchUnitsOnScreenMinimum, visibleCount);
      benchUnitsOnScreenMaximum = Math.max(benchUnitsOnScreenMaximum, visibleCount);
      benchUnitsOnScreenTotal += visibleCount; benchUnitsOnScreenSamples++;
      if (now - benchStart >= 20000) {
        benchReported = true;
        const sorted = [...benchFrames].sort((a, b) => a - b), p = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
        const armyUnits = benchArmyUnits(w);
        window.__bench = {
          fps: 1000 / (benchFrames.reduce((a, b) => a + b, 0) / Math.max(benchFrames.length, 1)),
          frameMs: { p50: p(.5), p95: p(.95) }, quality: benchQuality,
          drawCalls: view.renderer.info.render.calls, triangles: view.renderer.info.render.triangles,
          units: benchArmyAtStart + benchBossesAtStart, armyUnits: benchArmyAtStart, bosses: benchBossesAtStart,
          livingUnits: armyUnits.length + benchBossUnits(w).length,
          unitsOnScreen: Number.isFinite(benchUnitsOnScreenMinimum) ? benchUnitsOnScreenMinimum : 0,
          unitsOnScreenAverage: benchUnitsOnScreenSamples ? benchUnitsOnScreenTotal / benchUnitsOnScreenSamples : 0,
          unitsOnScreenMaximum: benchUnitsOnScreenMaximum, unitsOnScreenAtEnd: visibleCount,
          drawCallsByPass: view.drawCallsByPass, drawCallsByCategory: view.drawCallsByCategory,
          remains: view.remainsCounts,
        };
        if (benchReadout) benchReadout.dataset.quality = benchQuality;
        if (benchReadout) benchReadout.textContent = `${benchQuality} · ${benchReadout.textContent}`;
        if (benchReadout) benchReadout.textContent = `Bench · ${window.__bench.fps.toFixed(1)} fps · p50 ${p(.5).toFixed(1)}ms · p95 ${p(.95).toFixed(1)}ms · ${window.__bench.livingUnits}/${window.__bench.units} alive/start · ${window.__bench.unitsOnScreen} min in view · ${window.__bench.drawCalls} calls`;
      }
    }
    if ((uiTime += elapsed) > 0.15) { uiTime = 0; hud.update(); refreshConnection?.(); }
    requestAnimationFrame(frame);
  }
  loading.setPreparingProgress(0.8);
  requestAnimationFrame(frame);
}

// Existing developer smoke pages can start practice directly; normal play uses setup.
if (query.has('bench')) {
  const benchWorld = createWorld();
  for (const player of benchWorld.players) player.controller = 'ai';
  if (benchWorld.settings) for (const slot of benchWorld.settings.slots) slot.controller = 'ai';
  if (query.get('armies') === 'full') {
    fillBenchArmies(benchWorld);
    benchWorld.aiEnabled = false;
    console.info(`[bench] full-army layout: ${benchArmyUnits(benchWorld).length} living army units`);
  } else {
    const maxBenchTime = 25 * 60;
    let bestTroops = 0;
    while (benchWorld.time < maxBenchTime && benchWorld.players.every(player => !player.eliminated)) {
      step(benchWorld, benchWorld.balance.rules.tick);
      bestTroops = Math.max(bestTroops, benchTroops(benchWorld).length);
      if (benchTroops(benchWorld).length >= 120) break;
    }
    console.info(`[bench] prepared at ${benchWorld.time.toFixed(1)}s with ${benchTroops(benchWorld).length} living troops (best ${bestTroops}); teams alive: ${benchWorld.players.filter(player => !player.eliminated).length}/4`);
  }
  benchWorld.localPlayer = benchWorld.players.find(player => !player.eliminated)?.id ?? 0;
  benchWorld.winner = null;
  startGame(benchWorld);
} else if (query.has('showcase')) startGame(createShowcaseWorld());
else if (query.has('debug') && !query.has('setup') && !query.has('room') && !query.has('lobby')) startGame(createWorld());
else {
  setup = new SetupScreen({ root: app, onSolo: (settings: MatchSettings) => startGame(createWorld(settings)), onMatch: startGame });
  const requestedQuality = query.get('quality');
  let titleQuality: Quality = requestedQuality === 'low' || requestedQuality === 'medium' || requestedQuality === 'high' ? requestedQuality : 'medium';
  if (!query.has('quality')) { try { titleQuality = savedQuality(); } catch { /* Default to a safe balanced preview when storage is unavailable. */ } }
  const canvasHost = app.querySelector<HTMLElement>('.setup-backdrop-live');
  if (canvasHost) {
    titleBackdrop = new TitleBackdrop({ canvasHost, quality: titleQuality });
    if (query.has('testhooks')) window.__titleBackdropTest = titleBackdrop;
  }
}
