import type { ActionRefusal } from './rally';
import type { World } from './types';

/**
 * Game Speed (#152): how many simulation steps the server runs per tick of its clock, in a match with exactly one
 * human seat. The simulation itself is untouched (every step is the same fixed tick), so a match is deterministic at
 * any speed; only the wall-clock rate changes. 0 pauses the clock; orders are still accepted and apply on resume.
 */
export const GAME_SPEEDS: readonly number[] = [0, 0.5, 1, 2];
export const gameSpeed = (w: World) => w.gameSpeed ?? 1;

/** Seats played by a person, from the match settings (a disconnected human whose seat the AI took over still counts). */
function humanSeats(w: World) {
  return w.settings ? w.settings.slots.filter(slot => slot.controller === 'human').length : w.players.filter(p => p.controller === 'human').length;
}

/** Why `gameSpeed` with this value is refused, or null when it would be accepted. */
export function gameSpeedRefusal(w: World, speed: unknown): ActionRefusal | null {
  if (typeof speed !== 'number' || !GAME_SPEEDS.includes(speed)) return { reason: 'invalid-speed', message: 'Game speed must be 0, 0.5, 1 or 2' };
  if (humanSeats(w) !== 1) return { reason: 'multiplayer', message: 'Game speed can only be changed in a match with one human player' };
  return null;
}
export function setGameSpeed(w: World, speed: unknown): boolean {
  if (gameSpeedRefusal(w, speed)) return false;
  w.gameSpeed = speed as number;
  return true;
}
