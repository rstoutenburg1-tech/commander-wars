import { applyAction, step, type GameAction, type Unit, type World } from '../game/core';

interface Pose { x: number; z: number; facing: number; garrison?: number }
const MAX_LEAD_TICKS = 8;
/** Corrections larger than this are real teleports (respawn, towers) and snap instead of sliding. */
const SNAP_DISTANCE = 4;
/** Seconds for a prediction correction to shrink to ~37%. */
const CORRECTION_TIME = 0.12;

/**
 * A World to run ahead of `authoritative`: its own copy of everything a step changes. The Map and the Balance, most of a World's size, are shared: nothing ever writes to them (#229).
 */
export function predictionCopy(authoritative: World): World {
  const { map, balance, ...state } = authoritative;
  return { ...structuredClone(state), map, balance };
}

/**
 * Presentation-only prediction of the local player's own units.
 *
 * The simulation is deterministic, so the client runs a private copy of the
 * authoritative world slightly ahead of the server (by the round trip), with
 * this player's unconfirmed orders applied. Own units are drawn from it, so a
 * move order shows motion on the next frame instead of after a round trip.
 * Nothing here feeds back into game state: costs, damage and outcomes remain
 * the server's. Small disagreements are blended out instead of snapping.
 */
export class MovementPredictor {
  world?: World;
  private previous = new Map<number, Pose>();
  private offsets = new Map<number, { x: number; z: number }>();
  private accumulator = 0;
  private lastFrame?: number;

  reset() { this.world = undefined; this.previous.clear(); this.offsets.clear(); this.accumulator = 0; this.lastFrame = undefined; }

  /** Restart from a fresh authoritative world plus unconfirmed actions, run `leadSeconds` ahead. */
  rebase(authoritative: World, seat: number, pending: readonly GameAction[], leadSeconds: number) {
    const shown = this.world ? this.poses() : undefined;
    const next = predictionCopy(authoritative);
    next.localPlayer = seat; next.networked = true;
    for (const action of pending) applyAction(next, seat, action);
    const tick = next.balance.rules.tick;
    const lead = Math.max(0, Math.min(MAX_LEAD_TICKS, Math.round(leadSeconds / tick)));
    for (let i = 0; i < lead; i++) step(next, tick);
    this.world = next; this.previous.clear(); this.accumulator = 0;
    // Keep what the player sees continuous: the jump becomes an offset that fades out.
    if (shown) for (const unit of this.own()) {
      const before = shown.get(unit.id); if (!before || before.garrison !== unit.garrison) { this.offsets.delete(unit.id); continue; }
      const x = before.x - unit.x, z = before.z - unit.z;
      if (Math.hypot(x, z) > SNAP_DISTANCE) this.offsets.delete(unit.id); else this.offsets.set(unit.id, { x, z });
    }
  }

  /** A newly issued local order takes effect immediately in the prediction. */
  apply(seat: number, action: GameAction) { if (this.world) applyAction(this.world, seat, action); }

  /** Advance in real time with fixed simulation ticks. */
  advance(now: number) {
    const elapsed = this.lastFrame === undefined ? 0 : Math.max(0, Math.min(0.25, (now - this.lastFrame) / 1000));
    this.lastFrame = now;
    if (!this.world) return;
    this.accumulator += elapsed;
    const tick = this.world.balance.rules.tick;
    while (this.accumulator >= tick) {
      this.previous = new Map(this.own().map(unit => [unit.id, { x: unit.x, z: unit.z, facing: unit.facing, garrison: unit.garrison }]));
      step(this.world, tick); this.accumulator -= tick;
    }
    const decay = Math.exp(-elapsed / CORRECTION_TIME);
    for (const [id, offset] of this.offsets) {
      offset.x *= decay; offset.z *= decay;
      if (Math.hypot(offset.x, offset.z) < 0.01) this.offsets.delete(id);
    }
  }

  /** Current displayed pose of each own unit: interpolated between ticks plus the fading correction. */
  poses() {
    const alpha = Math.min(1, this.accumulator / (this.world?.balance.rules.tick ?? 1)), result = new Map<number, Pose>();
    for (const unit of this.own()) {
      const before = this.previous.get(unit.id), offset = this.offsets.get(unit.id) ?? { x: 0, z: 0 };
      if (!before || before.garrison !== unit.garrison) { result.set(unit.id, { x: unit.x + offset.x, z: unit.z + offset.z, facing: unit.facing, garrison: unit.garrison }); continue; }
      const turn = Math.atan2(Math.sin(unit.facing - before.facing), Math.cos(unit.facing - before.facing));
      result.set(unit.id, {
        x: before.x + (unit.x - before.x) * alpha + offset.x, z: before.z + (unit.z - before.z) * alpha + offset.z,
        facing: before.facing + turn * alpha, garrison: unit.garrison,
      });
    }
    return result;
  }

  /** Replace own units' positions in a rendered world with predicted ones. */
  overlay(rendered: World): World {
    if (!this.world) return rendered;
    const poses = this.poses();
    const units = rendered.units.map((unit: Unit) => {
      const pose = poses.get(unit.id);
      return pose && pose.garrison === unit.garrison ? { ...unit, x: pose.x, z: pose.z, facing: pose.facing } : unit;
    });
    return { ...rendered, units };
  }

  private own() {
    const w = this.world!, seat = w.localPlayer ?? 0;
    return w.units.filter(unit => unit.team === seat && unit.hp > 0 && unit.speed > 0);
  }
}
