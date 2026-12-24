import { localPlayer, notify, type World } from '../core';

/** The first line of a Kingdom match's events. */
export const KINGDOM_WELCOME = 'Your hero and builder are ready.';

/**
 * Tells one seat something in plain words. `Player.notices` keeps the seat's last five. `World.events` goes to every client, so
 * the message is also put there only when nobody but its owner reads that list: the local seat of a match that is not networked,
 * or the one human of a networked match.
 */
export function tellSeat(w: World, seat: number, message: string) {
  const player = w.players[seat];
  if (!player) return;
  player.notices = [message, ...player.notices ?? []].slice(0, 5);
  if (player.controller !== 'human') return;
  if (w.networked ? w.players.filter(p => p.controller === 'human').length === 1 : seat === localPlayer(w)) notify(w, message);
}

/**
 * A message for some seats. A classic match puts it into `World.events` as before; in Kingdom that list never leaves the server
 * (ADR 0016, fog of war), so each of the seats is told for itself.
 */
export function announceTo(w: World, seats: readonly number[], message: string) {
  if (!w.kingdom) notify(w, message);
  else for (const seat of new Set(seats)) tellSeat(w, seat, message);
}
/** A message everybody may read. */
export const announce = (w: World, message: string) => announceTo(w, w.players.map(p => p.id), message);
