import { existsSync } from 'node:fs';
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
/** Gold, wood and ore. */
export type Goods = [number, number, number];
/** Summed over the seats from the start of the match: what came in, and what went out by what it was spent on. A refund counts against its
 * spending; what the Caravans take away to sell is `sold`, what is plundered from a seat is `lost`. */
export interface Ledger { income: Goods; spend: Record<string, Goods> }

export interface KingdomResult extends KingdomJob {
  /** For each of STOCK_MINUTES, the ledger up to then (up to the end when the match was over before). */
  ledgers: Ledger[];
  /** For each of STOCK_MINUTES, the stocks of the seats still in the match then (none when the match was over). */
  stocks: SeatStock[][];
  /** Per seat the minute at which it first had Tier 3, and a finished Siege Workshop; null when never. */
  tier3: (number | null)[]; siege: (number | null)[];
  length: number;
}

const GOODS = ['gold', 'wood', 'ore'] as const;
/** What a change of stock was for, by the file of the rules that made it. */
const SPENT_IN: Record<string, string> = { 'build.ts': 'buildings', 'cards.ts': 'buildings', 'walls.ts': 'walls, Gates, Towers', 'gate-tower.ts': 'walls, Gates, Towers', 'tiers.ts': 'Tiers', 'goods.ts': 'Carts', 'work.ts': 'repairs', 'items.ts': 'merchant', 'trade.ts': 'sold', 'plunder.ts': 'lost' };

/** Watches every write of the three goods of every seat, and books it by the file of the rules it came from. */
export function watchStocks(w: World): Ledger[] {
  const ledgers: Ledger[] = w.players.map(() => ({ income: [0, 0, 0], spend: {} }));
  Error.stackTraceLimit = 6;
  for (const [seat, p] of w.players.entries()) {
    const ledger = ledgers[seat];
    const value = { gold: p.gold, wood: p.wood, ore: p.ore };
    let training: number[] = [];
    const book = (category: string, i: number, amount: number) => { (ledger.spend[category] ??= [0, 0, 0])[i] += amount; };
    GOODS.forEach((good, i) => Object.defineProperty(p, good, {
      enumerable: true, configurable: true, get: () => value[good],
      set(next: number) {
        const change = next - value[good];
        value[good] = next;
        const file = new Error().stack!.split('\n').slice(2).map(line => /([a-z-]+\.ts):\d+/.exec(line)?.[1]).find(Boolean)!;
        // The rules take or give the three of a recruit together, gold first: his kind is told by the price.
        if (file === 'training.ts') {
          training[i] = -change;
          if (i < 2) return;
          const price = training.map(Math.abs), prices = Object.entries(w.balance.kingdom.training);
          const kind = prices.find(([, entry]) => GOODS.every((g, j) => entry.cost[g] === price[j]))?.[0] ?? (!price[1] && !price[2] ? 'builder' : 'unknown');
          training.forEach((amount, j) => book(kind, j, amount));
          training = [];
          return;
        }
        if (!change) return;
        if (change > 0 && (file === 'goods.ts' || file === 'trade.ts' || file === 'plunder.ts')) ledger.income[i] += change;
        else book(SPENT_IN[file] ?? file, i, -change);
      },
    }));
  }
  return ledgers;
}

export function sumLedgers(ledgers: readonly Ledger[]): Ledger {
  const total: Ledger = { income: [0, 0, 0], spend: {} };
  for (const { income, spend } of ledgers) {
    income.forEach((n, g) => total.income[g] += n);
    for (const [category, amounts] of Object.entries(spend)) amounts.forEach((n, g) => (total.spend[category] ??= [0, 0, 0])[g] += n);
  }
  return total;
}

/** A Kingdom World of four Normal computer players on a Map. */
export function kingdomHarnessWorld(map: string, alliance: readonly number[], balance = 'default'): World {
  const settings = defaultSettings();
  settings.mode = 'kingdom'; settings.map = map; settings.balance = balance;
  settings.slots.forEach((slot, seat) => { slot.controller = 'ai'; slot.difficulty = 'normal'; slot.alliance = alliance[seat]; });
  const fixtures = process.env.CW_CLIENT_FIXTURES ?? path.resolve('..', 'commander-wars-unreal', 'Fixtures');
  if (map !== 'default') loadAuthoredMaps(path.join(fixtures, 'ServerMaps'), () => {});
  // The default Map has trees and rocks in the game too; without the client's fixtures it is played bare.
  const file = obstacleFile(map, fixtures), obstacles = map !== 'default' || existsSync(file) ? loadObstacleFile(map, file).file : undefined;
  return createWorld(settings, { obstacles });
}
const obstacleFile = (map: string, fixtures: string) => path.join(fixtures, 'Maps', `${map}.obstacles.json`);
/** Whether a match on this Map is played with its obstacles. */
export const hasObstacles = (map: string) => map !== 'default' || existsSync(obstacleFile(map, process.env.CW_CLIENT_FIXTURES ?? path.resolve('..', 'commander-wars-unreal', 'Fixtures')));

export function runKingdomMatch(job: KingdomJob): KingdomResult {
  const w = kingdomHarnessWorld(job.map, job.alliance);
  if (job.peace) for (const { attack, raid } of Object.values(w.balance.kingdom.ai.difficulty) as { attack: { first: number }; raid: { from: number } }[]) attack.first = raid.from = Infinity;
  const stocks: SeatStock[][] = STOCK_MINUTES.map(() => []), tier3: (number | null)[] = [null, null, null, null], siege: (number | null)[] = [null, null, null, null];
  let taken = 0;
  const books = watchStocks(w), ledgers: Ledger[] = [];
  for (let tick = 1; tick <= 20 * job.limitSeconds && w.winner === null; tick++) {
    step(w, 0.05);
    if (tick % 20) continue;
    const minute = tick / 1200;
    w.players.forEach((p, seat) => {
      if (p.tier >= 3) tier3[seat] ??= minute;
      if (siege[seat] === null && w.units.some(u => u.team === seat && u.hp > 0 && u.kind === 'siegeworkshop' && isFinished(u))) siege[seat] = minute;
    });
    if (taken < STOCK_MINUTES.length && minute >= STOCK_MINUTES[taken]) {
      ledgers[taken] = sumLedgers(books);
      stocks[taken++] = w.players.flatMap((p, seat) => p.eliminated ? [] : [{ seat, gold: Math.floor(p.gold), wood: Math.floor(p.wood), ore: Math.floor(p.ore) }]);
    }
  }
  for (let i = taken; i < STOCK_MINUTES.length; i++) ledgers[i] = sumLedgers(books);
  return { ...job, ledgers, stocks, tier3, siege, length: w.time };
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
    STOCK_MINUTES.forEach((minute, i) => {
      const income: Goods = [0, 0, 0], spend: Record<string, Goods> = {}, spent: Goods = [0, 0, 0];
      for (const { ledgers } of of) {
        ledgers[i].income.forEach((n, g) => income[g] += n);
        for (const [category, amounts] of Object.entries(ledgers[i].spend)) amounts.forEach((n, g) => (spend[category] ??= [0, 0, 0])[g] += n);
      }
      for (const [category, amounts] of Object.entries(spend)) if (category !== 'sold' && category !== 'lost') amounts.forEach((n, g) => spent[g] += n);
      const share = (goods: Goods) => goods.map(n => Math.round(100 * n / goods.reduce((a, b) => a + b, 0))).join('/');
      lines.push(`${map} first ${minute} minutes: income ${income.map(Math.round).join('/')} (${share(income)}%), spending ${spent.map(Math.round).join('/')} (${share(spent)}%)`);
      lines.push(`  by category: ${Object.entries(spend).map(([category, amounts]) => `${category} ${amounts.map(Math.round).join('/')}`).join('; ')}`);
    });
    return lines;
  }).join('\n');
}

if (parentPort && (workerData as { map?: string }).map) parentPort.postMessage(runKingdomMatch(workerData as KingdomJob));
