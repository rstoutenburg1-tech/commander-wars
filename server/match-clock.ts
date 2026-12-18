/**
 * The pure time-keeping of a room's match loop. The loop owes the simulation `gameSpeed * wall time / step length`
 * steps; the timer only says when to look at the clock, so an irregular timer (Windows fires a 50 ms interval every
 * 63.7 ms) no longer changes the match rate. Nothing here knows about worlds or sockets.
 */

/** Most steps one firing may run. Debt beyond it is dropped (and counted) so a slow step slows the match instead of freezing it. */
export const MAX_STEPS_PER_FIRING = 4;
/** Timer interval in ms. Measured on Windows (Node 26): setInterval(10) and setInterval(5) both fire every 16 ms (the 15.6 ms timer resolution), 16 ms fires every 31 ms, 50 ms every 64 ms. A 16 ms look at a 50 ms step runs at most one step per firing at Game Speed 1 and 2, and snapshots are 48 or 64 ms apart. */
export const TICK_FIRING_MS = 10;
/** Wall time between two CW_SERVER_TICK lines. */
export const TICK_REPORT_MS = 30_000;

export interface StepAllowance { steps: number; dropped: number }

export class MatchClock {
  private last: number;
  /** Fractional steps owed (always below one after a call). */
  credit = 0;
  constructor(now: number, private stepMs: number) { this.last = now; }
  /** Steps owed since the previous call. `running` false (everyone offline) or speed 0 books no debt at all. */
  advance(now: number, speed: number, running: boolean): StepAllowance {
    const elapsed = Math.max(0, now - this.last); this.last = now;
    if (!running || speed <= 0) return { steps: 0, dropped: 0 };
    this.credit += speed * elapsed / this.stepMs;
    const steps = Math.min(Math.floor(this.credit + 1e-9), MAX_STEPS_PER_FIRING);
    this.credit -= steps;
    const dropped = Math.floor(this.credit + 1e-9);
    this.credit -= dropped;
    if (this.credit < 0) this.credit = 0;
    return { steps, dropped };
  }
}

/** Step timing for the CW_SERVER_TICK line; `take` returns the window's numbers and starts a new window. */
export class TickStats {
  steps = 0; dropped = 0; totalMs = 0; maxMs = 0;
  windowStart: number;
  constructor(readonly matchStart: number) { this.windowStart = matchStart; }
  record(ms: number) { this.steps++; this.totalMs += ms; if (ms > this.maxMs) this.maxMs = ms; }
  line(room: string, now: number, matchTime: number, units: number) {
    const mean = this.steps ? this.totalMs / this.steps : 0;
    const text = `CW_SERVER_TICK room=${room} steps=${this.steps} mean_ms=${mean.toFixed(3)} max_ms=${this.maxMs.toFixed(3)} dropped=${this.dropped} match_s=${matchTime.toFixed(2)} wall_s=${((now - this.matchStart) / 1000).toFixed(2)} units=${units}`;
    this.steps = 0; this.dropped = 0; this.totalMs = 0; this.maxMs = 0; this.windowStart = now;
    return text;
  }
}
