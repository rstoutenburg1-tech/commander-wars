import { BALANCES } from '../../src/game/balance';
import { COHESION_CAUSES, createWorld, defaultSettings, enableCohesionLedger, step, type CohesionCause, type CohesionEntry, type World } from '../../src/game/core';

// The Cohesion report (#177): a seeded four-seat AI match run with the debug ledger, and for every rout the ledger entries that
// led to it. "Seeded" means an alliance layout, as in ai-fights.ts: the rules are deterministic.

/**
 * What counts as "within the stated ranges": the Balance numbers #181 added (`cohesion.heroDeathRadius`, `cohesion.hitRange`). The rules
 * no longer charge a fall from beyond them, so after #181 the report should list none.
 * - A hero's death shakes Regiments within `heroDeath` metres of where the hero fell; further away it is beyond range.
 * - A flank or rear hit counts when the attacker stood within `hit` metres of the struck troop (the quiet radius, `routing.quietRadius`,
 *   the distance at which the rules already call an enemy near); fire from further off is beyond range.
 * - A boss smash costs a Regiment one loss per blow; the second and later entries of the same Regiment at the same instant are beyond it.
 * Casualties and charges are always in range: they happen to the troops of the Regiment itself.
 */
export const REPORT_RANGES = { heroDeath: BALANCES.default.cohesion.heroDeathRadius, hit: BALANCES.default.cohesion.hitRange };
/** Seconds of ledger before a break that the report lists. */
export const REPORT_WINDOW = 30;

export interface RoutReport {
  regiment: string; breakTime: number;
  /** The ledger entries of the window before the break, up to and including the break itself. */
  entries: CohesionEntry[];
  /** Cohesion lost per cause in the window. */
  lost: Partial<Record<CohesionCause, number>>;
  /** The cause of the last fall before the break. */
  lastCause: CohesionCause | undefined;
  /** Fall entries of the window that came from beyond the stated ranges. */
  beyondRange: CohesionEntry[];
  /** Every fall in the window came from beyond the stated ranges (and there was at least one). */
  onlyBeyondRange: boolean;
}

/** True when a fall entry came from beyond the stated ranges. `earlier` holds the bossSmash entries already seen at this instant. */
export function beyondRange(entry: CohesionEntry, seenSmashAt: Set<number>): boolean {
  switch (entry.cause) {
    case 'heroDeath': return (entry.note?.distance ?? 0) > REPORT_RANGES.heroDeath;
    case 'flankHit': case 'rearHit': return (entry.note?.distance ?? 0) > REPORT_RANGES.hit;
    case 'bossSmash': { const extra = seenSmashAt.has(entry.time); seenSmashAt.add(entry.time); return extra; }
    default: return false;
  }
}

/** Every rout in `ledger`, in time order, with the window of entries that led to it. */
export function routReports(ledger: ReadonlyMap<string, readonly CohesionEntry[]>): RoutReport[] {
  const reports: RoutReport[] = [];
  for (const [regiment, entries] of ledger) {
    let routing = false;
    entries.forEach((entry, index) => {
      if (entry.cause === 'rally') { routing = false; return; }
      if (entry.cause !== 'rout' || routing) return;
      routing = true;
      const window = entries.slice(0, index + 1).filter(e => e.time >= entry.time - REPORT_WINDOW);
      const lost: RoutReport['lost'] = {}, beyond: CohesionEntry[] = [], smashes = new Set<number>();
      let falls = 0, lastCause: CohesionCause | undefined;
      for (const e of window) {
        if (e.delta >= 0 || e.cause === 'rout') continue;
        falls++; lastCause = e.cause;
        lost[e.cause] = (lost[e.cause] ?? 0) - e.delta;
        if (beyondRange(e, smashes)) beyond.push(e);
      }
      reports.push({ regiment, breakTime: entry.time, entries: window, lost, lastCause, beyondRange: beyond, onlyBeyondRange: falls > 0 && beyond.length === falls });
    });
  }
  return reports.sort((a, b) => a.breakTime - b.breakTime);
}

export interface LedgerFight { world: World; routs: RoutReport[]; seconds: number }

/** An all-AI match of four seats in the given alliance layout, run with the ledger on for up to `seconds`. `onTick` sees the World after every step. */
export function runLedgerFight(alliance: number[], seconds: number, onTick?: (w: World) => void, dt = 0.05): LedgerFight {
  const settings = defaultSettings();
  settings.slots.forEach((slot, index) => { slot.controller = 'ai'; slot.difficulty = 'normal'; slot.alliance = alliance[index]; });
  const world = createWorld(settings);
  enableCohesionLedger(world);
  for (let tick = 0; tick < seconds / dt && world.winner === null; tick++) { step(world, dt); onTick?.(world); }
  return { world, routs: routReports(world.cohesionLedger!), seconds: world.time };
}

const f = (n: number) => n.toFixed(1);
/** The report as Markdown: a summary by cause, then every rout with its entries. */
export function formatReport(runs: { layout: string; fight: LedgerFight }[]): string {
  const out: string[] = ['# Cohesion report (#177)', '',
    `Seeded four-seat AI matches run with the Cohesion ledger on. Window before a break: ${REPORT_WINDOW} s. Ranges judged by (Balance, #181): hero death within ${REPORT_RANGES.heroDeath} m of the Regiment, flank and rear hits from an attacker within ${REPORT_RANGES.hit} m, one boss-smash loss per Regiment per blow.`, ''];
  const total: Partial<Record<CohesionCause, number>> = {}, decisive: Partial<Record<CohesionCause, number>> = {};
  let routs = 0, only = 0;
  for (const { fight } of runs) for (const r of fight.routs) {
    routs++; if (r.onlyBeyondRange) only++;
    for (const cause of COHESION_CAUSES) if (r.lost[cause]) total[cause] = (total[cause] ?? 0) + r.lost[cause]!;
    if (r.lastCause) decisive[r.lastCause] = (decisive[r.lastCause] ?? 0) + 1;
  }
  out.push(`## Summary`, '', `${routs} routs in ${runs.length} matches; ${only} of them with every fall in their window from beyond the stated ranges.`, '',
    '| Cause | Cohesion lost before routs | Routs it finished |', '|---|---|---|');
  for (const cause of COHESION_CAUSES) if (total[cause] || decisive[cause]) out.push(`| ${cause} | ${f(total[cause] ?? 0)} | ${decisive[cause] ?? 0} |`);
  for (const { layout, fight } of runs) {
    out.push('', `## Layout ${layout} (${f(fight.seconds)} s played, ${fight.routs.length} routs)`);
    for (const r of fight.routs) {
      out.push('', `### Regiment ${r.regiment} breaks at ${f(r.breakTime)} s${r.onlyBeyondRange ? ' (ALL CAUSES BEYOND RANGE)' : ''}`, '',
        `Lost in the window: ${Object.entries(r.lost).map(([cause, n]) => `${cause} ${f(n!)}`).join(', ') || 'nothing'}. Beyond range: ${r.beyondRange.length}.`, '');
      for (const e of r.entries) out.push(`- ${f(e.time)} s ${e.cause} ${e.delta >= 0 ? '+' : ''}${f(e.delta)} (${f(e.before)} -> ${f(e.after)})${e.note?.distance !== undefined ? `, from ${f(e.note.distance)} m` : ''}${r.beyondRange.includes(e) ? ' BEYOND RANGE' : ''}`);
    }
  }
  return out.join('\n') + '\n';
}
