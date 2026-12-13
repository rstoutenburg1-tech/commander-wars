import type { MatchSettings, Effect, GameAction } from '../game/core';
import type { Patch, WorldSnapshot } from './delta';
/** Bump on any wire-incompatible change. Every client sends it with create/join/resume; the server refuses a different or missing value. */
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
  /** Ask for a full snapshot after receiving a delta we cannot apply. */
  | { type: 'resync' }
  | { type: 'leave' };
export type ServerMessage =
  | { type: 'welcome'; id: string; token: string; seat: number; lobby: LobbyState }
  | { type: 'lobby'; lobby: LobbyState }
  | { type: 'start'; world: WorldSnapshot; seat: number; ack?: number }
  | { type: 'snapshot'; world: WorldSnapshot; ack?: number; seq?: number }
  /** Changes since snapshot `base`. Effects created since then arrive once in fx. */
  | { type: 'delta'; seq: number; base: number; ack?: number; patch: Patch; fx: Effect[] }
  | { type: 'actionResult'; sequence: number; accepted: boolean }
  | { type: 'pong'; sent: number }
  | { type: 'error'; message: string; code?: string; clientVersion?: number | null; serverVersion?: number }
  | { type: 'left' };
