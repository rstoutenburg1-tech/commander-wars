import type { MapDefinition } from '../game/maps';
import { terrainRelief } from './terrain-relief';
import type { Order, Point } from '../game/core';

export interface OrderMarkerCommand {
  order: Order;
  point: Point;
  targetId?: number;
}

export interface OrderMarker {
  id: number;
  order: Order;
  point: Point;
  age: number;
}

export interface OrderMarkerState {
  nextId: number;
  markers: readonly OrderMarker[];
  targetFlashes: readonly TargetFlash[];
}

export interface TargetFlash {
  unitId: number;
  age: number;
}

export type OrderMarkerShape = 'ring' | 'target';

export const ORDER_MARKER_DURATION = 0.6;
/** Keeps markers above raised plaza and road surfaces, whose flat tops reach about y=0.27. */
export const ORDER_MARKER_LIFT = 0.32;
export const ORDER_TARGET_FLASH_DURATION = 0.42; // --dur-long: 420ms.
const ORDER_MARKER_EASE_OUT_POWER = 5;
const ORDER_MARKER_START_RADIUS = 2.4;
const ORDER_MARKER_END_RADIUS = 0.9;
const ORDER_MARKER_FADE_START = 0.45;

/** Phase 10 owns the final palette; keeping it here keeps marker colors easy to change. */
export const ORDER_MARKER_COLORS = {
  // --color-brass-hi: oklch(92% 0.11 92), converted to sRGB for three.js.
  move: '#ffe38d',
  // --color-error-on-dark: oklch(72% 0.16 27), converted to sRGB for three.js.
  attack: '#f9786c',
  // Warm target highlight uses the same --color-brass-hi token as the move marker.
  targetFlash: '#ffe38d',
} as const;

export function sampleGroundHeight(point: Point, map?: MapDefinition): number {
  return map ? terrainRelief(map)?.visibleHeight(point.x, point.z) ?? 0 : 0;
}

export function orderMarkerColor(order: Order): string | undefined {
  if (order === 'move' || order === 'retreat') return ORDER_MARKER_COLORS.move;
  if (order === 'attack' || order === 'advance') return ORDER_MARKER_COLORS.attack;
  return undefined;
}

export function orderMarkerShape(order: Order): OrderMarkerShape | undefined {
  if (order === 'move' || order === 'retreat') return 'ring';
  if (order === 'attack' || order === 'advance') return 'target';
  return undefined;
}

export function createOrderMarkerState(): OrderMarkerState {
  return { nextId: 1, markers: [], targetFlashes: [] };
}

/** Record the one click-point marker emitted for an accepted user command. */
export function recordOrderCommand(state: OrderMarkerState, command: OrderMarkerCommand | undefined, accepted: boolean): OrderMarkerState {
  if (!accepted || !command || !orderMarkerColor(command.order)) return state;
  const targetFlashes = command.order === 'attack' && command.targetId !== undefined
    ? [...state.targetFlashes.filter(flash => flash.unitId !== command.targetId), { unitId: command.targetId, age: 0 }]
    : state.targetFlashes;
  return { ...state, nextId: state.nextId + 1, markers: [...state.markers, { id: state.nextId, order: command.order, point: { ...command.point }, age: 0 }], targetFlashes };
}

export function advanceOrderMarkerState(state: OrderMarkerState, deltaSeconds: number): OrderMarkerState {
  const delta = Math.max(0, Number.isFinite(deltaSeconds) ? deltaSeconds : 0);
  return {
    ...state,
    markers: state.markers.map(marker => ({ ...marker, age: marker.age + delta })).filter(marker => marker.age < ORDER_MARKER_DURATION),
    targetFlashes: state.targetFlashes.map(flash => ({ ...flash, age: flash.age + delta })).filter(flash => flash.age < ORDER_TARGET_FLASH_DURATION),
  };
}

export function orderMarkerVisual(marker: OrderMarker) {
  const progress = Math.max(0, Math.min(1, marker.age / ORDER_MARKER_DURATION));
  const easedProgress = 1 - Math.pow(1 - progress, ORDER_MARKER_EASE_OUT_POWER);
  const fadeProgress = Math.max(0, (progress - ORDER_MARKER_FADE_START) / (1 - ORDER_MARKER_FADE_START));
  return {
    progress,
    scale: ORDER_MARKER_START_RADIUS - easedProgress * (ORDER_MARKER_START_RADIUS - ORDER_MARKER_END_RADIUS),
    opacity: 1 - fadeProgress,
    color: orderMarkerColor(marker.order)!,
    shape: orderMarkerShape(marker.order)!,
  };
}

export function targetFlashIntensity(state: OrderMarkerState, unitId: number): number {
  const flash = state.targetFlashes.find(entry => entry.unitId === unitId);
  return flash ? Math.max(0, 1 - flash.age / ORDER_TARGET_FLASH_DURATION) : 0;
}
