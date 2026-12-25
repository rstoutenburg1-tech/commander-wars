import { cardSlot, type CardContext, type World } from '../src/game/core';
import { previewAction } from '../src/game/kingdom';
import type { ServerMessage } from '../src/network/protocol';

/** What the server keeps for a Kingdom player's presses (ADR 0016): the second press of a slot that needs one, and the previews. */

export interface Armed { id: string; ids: string; until: number }
const idsOf = (ctx: CardContext) => [...ctx.ids].sort((a, b) => a - b).join(',');

/** The armed slot's id while its time runs and the selection is the one it was pressed for. */
export function stillArmed(armed: Armed | undefined, ctx: CardContext, now: number): string | undefined {
  return armed && now <= armed.until && armed.ids === idsOf(ctx) ? armed.id : undefined;
}

/** What to keep when this press is the first of two; undefined when the press acts now. */
export function needsSecondPress(w: World, seat: number, ctx: CardContext, id: string, now: number): Armed | undefined {
  const slot = cardSlot(w, seat, ctx, id);
  if (!slot || slot.reason || slot.command.type !== 'kingdom' || !slot.command.confirm || ctx.armed === id) return undefined;
  return { id, ids: idsOf(ctx), until: now + w.balance.kingdom.cards.confirmSeconds * 1000 };
}

export const PREVIEWS_PER_SECOND = 15;
interface Request { n: number; action: unknown }

/** One connection's previews: at most `PREVIEWS_PER_SECOND` answered, and of those that have to wait only the newest. */
export class PreviewQueue {
  private last = -Infinity;
  private waiting?: Request;

  offer(now: number, w: World, seat: number, request: Request): ServerMessage | undefined {
    this.waiting = request;
    return this.due(now, w, seat);
  }
  due(now: number, w: World, seat: number): ServerMessage | undefined {
    const request = this.waiting;
    if (!request || now - this.last < 1000 / PREVIEWS_PER_SECOND) return undefined;
    this.waiting = undefined; this.last = now;
    return { type: 'preview', n: request.n, ...previewAction(w, seat, request.action) };
  }
}
