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

export const ORDER_MARKER_DURATION = 0.6;
export const ORDER_TARGET_FLASH_DURATION = 0.4;

/** Phase 10 owns the final palette; keeping it here keeps marker colors easy to change. */
export const ORDER_MARKER_COLORS = {
  move: '#c8ff7a',
  attack: '#ff9a6a',
  targetFlash: '#fff0b0',
} as const;

/** Map terrain is flat today; keep all ground-height sampling behind this seam. */
export function sampleGroundHeight(_point: Point): number {
  return 0;
}

export function orderMarkerColor(order: Order): string | undefined {
  if (order === 'move' || order === 'retreat') return ORDER_MARKER_COLORS.move;
  if (order === 'attack' || order === 'advance') return ORDER_MARKER_COLORS.attack;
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
  return {
    progress,
    scale: 2.4 - progress * 1.5,
    opacity: 1 - progress,
    color: orderMarkerColor(marker.order)!,
  };
}

export function targetFlashIntensity(state: OrderMarkerState, unitId: number): number {
  const flash = state.targetFlashes.find(entry => entry.unitId === unitId);
  return flash ? Math.max(0, 1 - flash.age / ORDER_TARGET_FLASH_DURATION) : 0;
}
