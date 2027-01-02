import { parentPort, workerData } from 'node:worker_threads';
import { BALANCES, registerBalance, type Balance } from '../../src/game/balance';
import { step } from '../../src/game/core';
import { isTroopDefinition } from '../../src/game/units';
import { applyOverride } from './kinds-harness';
import { kingdomHarnessWorld, watchStocks, type Goods, type Ledger } from './kingdom-stocks';

// The worker of the Kingdom harness (#258, #288): one whole match of four Normal computer players, reported per seat at set minutes.
// Driven by scripts/kingdom-harness.ts (not part of `pnpm test`). The rules hold no random number, so a run repeats exactly.

export const MINUTES = [10, 15, 20, 30, 45];

/** `rotate`: seat `s` plays AI profile `s + rotate` (modulo the number of profiles). A real match always plays `rotate` 0. */
export interface MatchJob { map: string; alliance: number[]; rotate: number; limitSeconds: number; overrides: Record<string, number> }
export interface Sample {
  stock: Goods;
  /** From the start of the match. */
  ledger: Ledger;
  troops: number;
  /** What the troops standing now cost to train. */
  army: Goods;
  tier: number;
  out: boolean;
}
export interface SeatResult {
  profile: number;
  /** One for each of MINUTES that the match reached. */
  samples: Sample[];
  /** From the start to the end of the match, or to the minute the seat was out. */
  ledger: Ledger;
  tier2: number | null; tier3: number | null;
  /** The minute it was out, if it was. */
  outAt: number | null;
  /** At the end: gold, wood and ore of what its troops and finished buildings cost. */
  strength: number;
}
export interface MatchResult extends MatchJob { length: number; ended: boolean; seats: SeatResult[]; wallSeconds: number }

const GOODS = ['gold', 'wood', 'ore'] as const;
type Priced = Record<string, { cost: Record<typeof GOODS[number], number> }>;

/** The Balance of one job: the overrides, and the AI profiles moved `rotate` seats on. */
function jobBalance({ overrides, rotate }: MatchJob): string {
  const keys = Object.keys(overrides).sort();
  if (!keys.length && !rotate) return 'default';
  const name = `kingdom-harness:${rotate}:${keys.map(k => `${k}=${overrides[k]}`).join(':')}`;
  if (!Object.hasOwn(BALANCES, name)) {
    const copy = structuredClone(BALANCES.default) as Balance;
    for (const key of keys) applyOverride(copy, key, overrides[key]);
    const profiles = copy.kingdom.ai.profiles as unknown as unknown[];
    profiles.push(...profiles.splice(0, rotate % profiles.length));
    registerBalance(name, copy);
  }
  return name;
}

export function runMatch(job: MatchJob): MatchResult {
  const started = Date.now();
  const w = kingdomHarnessWorld(job.map, job.alliance, jobBalance(job)), books = watchStocks(w);
  const training = w.balance.kingdom.training as unknown as Priced, buildings = w.balance.kingdom.buildings as unknown as Priced;
  const seats: SeatResult[] = w.players.map((_, seat) => ({ profile: (seat + job.rotate) % w.balance.kingdom.ai.profiles.length, samples: [], ledger: books[seat], tier2: null, tier3: null, outAt: null, strength: 0 }));
  const troopsOf = (seat: number) => w.units.filter(u => u.team === seat && u.hp > 0 && isTroopDefinition(u.kind));
  const armyOf = (seat: number) => troopsOf(seat).reduce((sum, u): Goods => GOODS.map((g, i) => sum[i] + (training[u.kind]?.cost[g] ?? 0)) as Goods, [0, 0, 0] as Goods);
  let taken = 0;
  for (let tick = 1; tick <= 20 * job.limitSeconds && w.winner === null; tick++) {
    step(w, 0.05);
    if (tick % 20) continue;
    const minute = tick / 1200;
    w.players.forEach((p, seat) => {
      if (p.tier >= 2) seats[seat].tier2 ??= minute;
      if (p.tier >= 3) seats[seat].tier3 ??= minute;
      if (p.eliminated && seats[seat].outAt === null) { seats[seat].outAt = minute; seats[seat].ledger = structuredClone(books[seat]); }
    });
    if (taken < MINUTES.length && minute >= MINUTES[taken]) {
      taken++;
      w.players.forEach((p, seat) => seats[seat].samples.push({
        stock: [Math.floor(p.gold), Math.floor(p.wood), Math.floor(p.ore)], ledger: structuredClone(books[seat]),
        troops: troopsOf(seat).length, army: armyOf(seat), tier: p.tier, out: !!p.eliminated,
      }));
    }
  }
  seats.forEach((result, seat) => {
    if (w.players[seat].eliminated) return;
    result.strength = armyOf(seat).reduce((a, b) => a + b, 0) + w.units.filter(u => u.team === seat && u.hp > 0 && !u.build)
      .reduce((sum, u) => sum + GOODS.reduce((price, g) => price + (buildings[u.kind === 'base' ? 'keep' : u.kind]?.cost[g] ?? 0), 0), 0);
  });
  return { ...job, length: w.time / 60, ended: w.winner !== null, seats, wallSeconds: (Date.now() - started) / 1000 };
}

// As a worker thread: one job a message, until it is terminated.
if (parentPort && workerData === 'kingdom') parentPort.on('message', (job: MatchJob) => parentPort!.postMessage(runMatch(job)));
