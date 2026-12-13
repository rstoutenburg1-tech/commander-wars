import * as THREE from 'three';

/** Blood, deaths and remains timeline (art bible §10, caps from §8). Presentation only. */
export type RemainsTier = 'low' | 'medium' | 'high';

export const FRESH_BLOOD = '#7A1A16';
export const OLD_BLOOD = '#33251F';
export const CORPSE_DARKEN_START = 1;
export const CORPSE_DARKEN_END = 4;
export const CORPSE_SINK_START = 20;
export const CORPSE_SINK_DURATION = 1.5;
/** A fallen KayKit body is about half a unit tall; sink it fully below the ground plane. */
export const CORPSE_SINK_DISTANCE = 0.6;
/** Only the last part of the sink fades, so the body is under the ground before it goes. */
export const CORPSE_FADE_DURATION = 0.5;
export const DEATH_POOL_GROW = 2;
export const DEATH_POOL_DARKEN = 4;
export const DECAL_RETIRE_DURATION = 1.5;
export const DEATH_TURN_DURATION = 0.25;

const TIER_CAPS: Record<RemainsTier, { spray: number; decals: number; corpses: number }> = {
  low: { spray: 3, decals: 60, corpses: 16 },
  medium: { spray: 6, decals: 150, corpses: 32 },
  high: { spray: 10, decals: 300, corpses: 64 },
};

function progress(elapsed: number, duration: number) {
  if (!Number.isFinite(elapsed) || !Number.isFinite(duration) || duration <= 0) return 1;
  return Math.max(0, Math.min(1, elapsed / duration));
}
function smooth(t: number) { return t * t * (3 - 2 * t); }

export function bloodSprayCount(tier: RemainsTier): number { return TIER_CAPS[tier].spray; }
export function groundStainCap(tier: RemainsTier): number { return TIER_CAPS[tier].decals; }
export function corpseCap(tier: RemainsTier): number { return TIER_CAPS[tier].corpses; }

/** 0 until one second after death, then linear to 1 at four seconds. */
export function corpseDarkeningAmount(elapsed: number): number {
  return progress(elapsed - CORPSE_DARKEN_START, CORPSE_DARKEN_END - CORPSE_DARKEN_START);
}

/** Depth below the corpse's resting height, `sinkElapsed` seconds after its sink began. */
export function corpseSinkOffset(sinkElapsed: number): number {
  return smooth(progress(sinkElapsed, CORPSE_SINK_DURATION)) * CORPSE_SINK_DISTANCE;
}

/** Opacity during the sink; 1 until the final half second, 0 when the sink ends. */
export function corpseOpacity(sinkElapsed: number): number {
  return 1 - smooth(progress(sinkElapsed - (CORPSE_SINK_DURATION - CORPSE_FADE_DURATION), CORPSE_FADE_DURATION));
}

/** Pools start as a small soft splash and reach full size two seconds after death. */
export function deathPoolScale(elapsed: number): number {
  return 0.08 + 0.92 * smooth(progress(elapsed, DEATH_POOL_GROW));
}

/** Fresh blood darkens to Old Blood by four seconds. */
export function deathPoolColor(elapsed: number, target = new THREE.Color()): THREE.Color {
  return target.set(FRESH_BLOOD).lerp(new THREE.Color(OLD_BLOOD), progress(elapsed, DEATH_POOL_DARKEN));
}

/** A stain retired over the cap shrinks away instead of vanishing. */
export function retiringStainScale(retireElapsed: number): number {
  return 1 - smooth(progress(retireElapsed, DECAL_RETIRE_DURATION));
}

/**
 * Index of the stain to retire when one more is added, or -1 while under the cap.
 * `createdAt` lists only stains that are not already retiring.
 */
export function stainToRetire(createdAt: readonly number[], cap: number): number {
  const limit = Number.isFinite(cap) ? Math.max(0, Math.floor(cap)) : 0;
  if (createdAt.length < limit) return -1;
  let oldest = -1, oldestTime = Number.POSITIVE_INFINITY;
  createdAt.forEach((time, index) => { if (time < oldestTime) { oldestTime = time; oldest = index; } });
  return oldest;
}

/** How many of the oldest bodies must start sinking early so `count` stays under `cap`. */
export function corpsesToSinkEarly(standingBodies: number, cap: number): number {
  const count = Number.isFinite(standingBodies) ? Math.max(0, Math.floor(standingBodies)) : 0;
  const limit = Number.isFinite(cap) ? Math.max(0, Math.floor(cap)) : 0;
  return Math.max(0, count - limit);
}

/**
 * Root yaw for a corpse whose death clip falls backward: the body faces back toward the
 * blow, so it falls along the hit direction, varied by at most ±30°.
 * Facing convention: yaw θ points along (sin θ, cos θ).
 */
export function deathYaw(hitX: number, hitZ: number, fallbackYaw: number, variation = 0): number {
  const spread = Number.isFinite(variation) ? Math.max(-Math.PI / 6, Math.min(Math.PI / 6, variation)) : 0;
  if (!Number.isFinite(hitX) || !Number.isFinite(hitZ) || Math.hypot(hitX, hitZ) < 1e-3) return fallbackYaw;
  return Math.atan2(-hitX, -hitZ) + spread;
}

/** Deterministic per-unit variation in [-30°, 30°]. */
export function deathVariation(id: number): number {
  const x = Math.sin(id * 12.9898) * 43758.5453;
  return ((x - Math.floor(x)) * 2 - 1) * Math.PI / 6;
}

/** Shortest-path yaw interpolation. */
export function lerpYaw(from: number, to: number, t: number): number {
  const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + delta * Math.max(0, Math.min(1, t));
}
