import type { MatchSettings, Effect, GameAction, Hud } from '../game/core';
import type { Left, Preview } from '../game/kingdom';
import type { Patch, WorldSnapshot } from './delta';
/** Bump on any wire-incompatible change. Additive optional fields and new message types do not count: an older peer ignores the fields, and a server that predates a message type refuses it (the HUD messages were added this way). Every client sends it with create/join/resume; the server refuses a different or missing value. */
export const PROTOCOL_VERSION = 1;
export interface LobbyMember { id: string; seat: number; name: string; ready: boolean; connected: boolean }
export interface LobbyState {
  code: string; hostId: string; phase: 'lobby' | 'playing' | 'finished';
  settings: MatchSettings; members: LobbyMember[]; revision: number;
}
export type ClientMessage =
  | { type: 'create'; version: number; name: string; settings?: MatchSettings }
  | { type: 'join'; version: number; code: string; name: string }
  | { type: 'resume'; version: number; code: string; token: string }
  | { type: 'configure'; settings: MatchSettings }
  | { type: 'team'; alliance: number }
  | { type: 'ready'; ready: boolean }
  | { type: 'start' }
  | { type: 'action'; action: GameAction; sequence: number }
  | { type: 'ping'; sent: number }
  /** The player's current selection, for the server to build their HUD. Unknown or foreign ids are dropped. */
  | { type: 'selection'; ids: number[]; regiments?: number[]; gateSite?: number; territorySite?: number }
  /** Run a command card slot by its `hud.card.slots[].id`. Same sequence counter and actionResult as `action`. */
  | { type: 'card'; id: string; sequence: number; point?: { x: number; z: number }; target?: number; shift?: boolean }
  /**
   * Kingdom: what a `build` or `buildWall` action would do, changing nothing. Answered to the sender alone with `preview` and the same
   * `n`. At most 15 are answered a second for each connection; of those waiting only the newest is.
   */
  | { type: 'preview'; n: number; action: GameAction }
  /** Ask for a full snapshot after receiving a delta we cannot apply. */
  | { type: 'resync' }
  | { type: 'leave' };
export type ServerMessage =
  | { type: 'welcome'; id: string; token: string; seat: number; lobby: LobbyState }
  | { type: 'lobby'; lobby: LobbyState }
  /**
   * Kingdom (fog of war): the three world messages may carry `left`, what has gone from this seat's picture since the last one, and why.
   * In a `start` or `snapshot`, which replace the World, an id held before that is neither in the world nor in `left` is `hidden`.
   */
  | { type: 'start'; world: WorldSnapshot; seat: number; ack?: number; hud?: Hud; left?: Left[] }
  | { type: 'snapshot'; world: WorldSnapshot; ack?: number; seq?: number; hud?: Hud; left?: Left[] }
  /** Changes since snapshot `base`. Effects created since then arrive once in fx. `hud` is present only when it changed since the last one sent; keep the previous. */
  | { type: 'delta'; seq: number; base: number; ack?: number; hud?: Hud; patch: Patch; fx: Effect[]; left?: Left[] }
  | { type: 'actionResult'; sequence: number; accepted: boolean }
  /** `boxes` are where the building or the wall pieces would stand after snapping. */
  | ({ type: 'preview'; n: number } & Preview)
  | { type: 'pong'; sent: number }
  | { type: 'error'; message: string; code?: string; reason?: string; at?: { x: number; z: number }; clientVersion?: number | null; serverVersion?: number }
  | { type: 'left' };
