import { parentPort, workerData } from 'node:worker_threads';
import { BALANCES, registerBalance, type Balance } from '../../src/game/balance';
import type { Kind } from '../../src/game/units';
import { chargeRecord, record, SET_UPS } from './foot-fights';
import { CONTACT } from './shooter-fights';

// The worker of the kinds harness (#290): one match-up of ADR 0018's kinds at equal price over twelve set-ups, on the fights of `foot-fights`.
// Driven by scripts/kinds-harness.ts (not part of `pnpm test`). The rules hold no random number and the set-ups are fixed, so a run repeats exactly.

/**
 * `duel`: both advance on each other, horsemen under the Charge doctrine. `contact`: the same from a few metres apart.
 * `held`: `first` holds, looking at `second`, who charge his front.
 */
export interface KindsJob { mode: 'duel' | 'contact' | 'held'; first: Kind; second: Kind; elites: [boolean, boolean]; overrides?: Record<string, number> }
export interface Score { first: number; second: number; neither: number }

/** Sets one number of a Balance by dotted path (`stats.pikeman.damage`, `attackModifiers.melee.footman.lancer`). Throws on a path that names no number. */
export function applyOverride(balance: Balance, path: string, value: number): void {
  const parts = path.split('.'), last = parts.pop()!;
  let node = balance as unknown as Record<string, unknown>;
  for (const part of parts) {
    node = node?.[part] as Record<string, unknown>;
    if (!node || typeof node !== 'object') throw new Error(`Unknown override ${path}`);
  }
  // A kind that has none of its own yet may be given a `chargeMultiplier`.
  if (typeof node[last] !== 'number' && !(parts[0] === 'stats' && last === 'chargeMultiplier')) throw new Error(`Unknown override ${path}`);
  node[last] = value;
}

/** The name of the Balance a run plays with, registered once per thread: the default Balance with the overrides applied. */
export function ensureKindsBalance(overrides: Record<string, number> = {}): string {
  const keys = Object.keys(overrides).sort();
  if (!keys.length) return 'default';
  const name = `kinds:${keys.map(k => `${k}=${overrides[k]}`).join(':')}`;
  if (!Object.hasOwn(BALANCES, name)) {
    const copy = structuredClone(BALANCES.default) as Balance;
    for (const key of keys) applyOverride(copy, key, overrides[key]);
    registerBalance(name, copy);
  }
  return name;
}

export function runKindsJob({ mode, first, second, elites, overrides }: KindsJob): Score {
  const balance = ensureKindsBalance(overrides);
  return mode === 'held' ? chargeRecord(first, 0, second, elites, balance) : record(first, second, mode === 'contact' ? CONTACT : SET_UPS, elites, balance);
}

// As a worker thread: one job a message, until it is terminated.
if (parentPort && workerData === 'kinds') parentPort.on('message', (job: KindsJob) => parentPort!.postMessage(runKindsJob(job)));
