import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { loadAuthoredMaps } from '../../server/maps';
import { loadObstacleFile } from '../../server/obstacles';
import { createWorld, defaultSettings, step, type World } from '../../src/game/core';
import { isFinished } from '../../src/game/kingdom';

// The economy run of the Kingdom computer players (#260): four Normal seats, and what each has in stock at set minutes.
// Driven by `scripts/ai-harness.ts --kingdom`; not part of `pnpm test`.

/** The rules are deterministic, so the eight matches of a Map differ by who is allied: all against all, three pairings and four of three against one. */
export const KINGDOM_ALLIANCES: number[][] = [[0, 1, 2, 3], [0, 0, 1, 1], [0, 1, 1, 0], [0, 1, 0, 1], [0, 0, 0, 1], [0, 0, 1, 0], [0, 1, 0, 0], [1, 0, 0, 0]];
export const STOCK_MINUTES = [15, 30];

/** `peace`: nobody attacks or raids, so that the towns still stand at minute 30. */
export interface KingdomJob { map: string; alliance: number[]; limitSeconds: number; peace?: boolean }
export interface SeatStock { seat: number; gold: number; wood: number; ore: number }
export interface KingdomResult extends KingdomJob {
  /** For each of STOCK_MINUTES, the stocks of the seats still in the match then (none when the match was over). */
  stocks: SeatStock[][];
  /** Per seat the minute at which it first had Tier 3, and a finished Siege Workshop; null when never. */
  tier3: (number | null)[]; siege: (number | null)[];
  length: number;
}

export function runKingdomMatch(job: KingdomJob): KingdomResult {
  const settings = defaultSettings();
  settings.mode = 'kingdom'; settings.map = job.map;
  settings.slots.forEach((slot, seat) => { slot.controller = 'ai'; slot.difficulty = 'normal'; slot.alliance = job.alliance[seat]; });
  let obstacles;
  if (job.map !== 'default') {
    const fixtures = process.env.CW_CLIENT_FIXTURES ?? path.resolve('..', 'commander-wars-unreal', 'Fixtures');
    loadAuthoredMaps(path.join(fixtures, 'ServerMaps'), () => {});
    obstacles = loadObstacleFile(job.map, path.join(fixtures, 'Maps', `${job.map}.obstacles.json`)).file;
  }
  const w: World = createWorld(settings, { obstacles });
  if (job.peace) for (const { attack, raid } of Object.values(w.balance.kingdom.ai.difficulty) as { attack: { first: number }; raid: { from: number } }[]) attack.first = raid.from = Infinity;
  const stocks: SeatStock[][] = STOCK_MINUTES.map(() => []), tier3: (number | null)[] = [null, null, null, null], siege: (number | null)[] = [null, null, null, null];
  let taken = 0;
  for (let tick = 1; tick <= 20 * job.limitSeconds && w.winner === null; tick++) {
    step(w, 0.05);
    if (tick % 20) continue;
    const minute = tick / 1200;
    w.players.forEach((p, seat) => {
      if (p.tier >= 3) tier3[seat] ??= minute;
      if (siege[seat] === null && w.units.some(u => u.team === seat && u.hp > 0 && u.kind === 'siegeworkshop' && isFinished(u))) siege[seat] = minute;
    });
    if (taken < STOCK_MINUTES.length && minute >= STOCK_MINUTES[taken]) {
      stocks[taken++] = w.players.flatMap((p, seat) => p.eliminated ? [] : [{ seat, gold: Math.floor(p.gold), wood: Math.floor(p.wood), ore: Math.floor(p.ore) }]);
    }
  }
  return { ...job, stocks, tier3, siege, length: w.time };
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b), mid = sorted.length / 2;
  return sorted.length ? (sorted[Math.floor(mid - 0.5)] + sorted[Math.ceil(mid - 0.5)]) / 2 : NaN;
};

/** One line a Map and minute: the medians, and when Tier 3 and the Siege Workshop were reached. */
export function summariseKingdom(results: KingdomResult[]): string {
  return [...new Set(results.map(r => r.map))].flatMap(map => {
    const of = results.filter(r => r.map === map);
    const lines = STOCK_MINUTES.map((minute, i) => {
      const seats = of.flatMap(r => r.stocks[i]);
      return `${map} minute ${minute}: median gold ${median(seats.map(s => s.gold))}, wood ${median(seats.map(s => s.wood))}, ore ${median(seats.map(s => s.ore))} (${seats.length} seats)`;
    });
    for (const [name, key] of [['Tier 3', 'tier3'], ['Siege Workshop', 'siege']] as const) {
      const times = of.flatMap(r => r[key]).filter(t => t !== null);
      lines.push(`${map} ${name}: median ${median(times).toFixed(1)} min, ${Math.min(...times).toFixed(1)} to ${Math.max(...times).toFixed(1)} (${times.length} of ${of.length * 4} seats)`);
    }
    return lines;
  }).join('\n');
}

if (parentPort && (workerData as { map?: string }).map) parentPort.postMessage(runKingdomMatch(workerData as KingdomJob));
