import { localPlayer, notify, type World } from '../core';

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
