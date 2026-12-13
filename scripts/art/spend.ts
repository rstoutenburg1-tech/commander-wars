import { appendFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

export type LedgerStatus = 'submitted' | 'success' | 'failed' | 'cancelled' | 'timeout' | 'bad_body';

export interface LedgerRecord {
  provider: 'gemini' | 'tripo';
  operation: string;
  entity: string;
  estimate: number;
  status: LedgerStatus;
  cost_amount?: number;
}

export interface ArtFileSystem {
  readFile: (file: string) => Promise<Uint8Array>;
  writeFile: (file: string, data: Uint8Array | string) => Promise<unknown>;
  appendFile: (file: string, data: string) => Promise<unknown>;
  mkdir: (directory: string, options?: { recursive?: boolean }) => Promise<unknown>;
  rm?: (file: string, options?: { force?: boolean; recursive?: boolean }) => Promise<unknown>;
  readdir?: (directory: string, options: { withFileTypes: true }) => Promise<Array<{ name: string; isDirectory: () => boolean; isFile: () => boolean }>>;
  stat?: (file: string) => Promise<{ size: number; isDirectory: () => boolean }>;
}

export const nodeFs: ArtFileSystem = { readFile, writeFile, appendFile, mkdir, readdir, stat, rm };

export async function appendLedgerRecord(
  record: LedgerRecord,
  dependencies: Partial<Pick<ArtFileSystem, 'appendFile' | 'mkdir'>> & { now?: () => Date; cwd?: string } = {},
): Promise<void> {
  const cwd = dependencies.cwd ?? process.cwd();
  const file = path.join(cwd, 'art-src', 'ledger.jsonl');
  await (dependencies.mkdir ?? mkdir)(path.dirname(file), { recursive: true });
  const row = { time: (dependencies.now ?? (() => new Date()))().toISOString(), ...record };
  await (dependencies.appendFile ?? appendFile)(file, `${JSON.stringify(row)}\n`);
}

export function assertSpendCap(spend: boolean, maxUsd: number | undefined, estimate: number, actualSpent = 0): void {
  if (!spend) return;
  if (!Number.isFinite(maxUsd) || maxUsd! <= 0) throw new Error('--spend requires a positive --max-usd <n> per-run cap.');
  const projected = actualSpent + estimate;
  if (projected > maxUsd!) {
    if (actualSpent > 0) throw new Error(`Actual spend $${actualSpent.toFixed(2)} plus next estimate $${estimate.toFixed(2)} exceeds the $${maxUsd!.toFixed(2)} cap.`);
    throw new Error(`Estimated cost $${estimate.toFixed(2)} exceeds the $${maxUsd!.toFixed(2)} cap.`);
  }
}
