/** Presentation helpers for structure damage, collapse timing and camera shake. */
export type StructureDamageStage = 'intact' | 'damaged' | 'critical' | 'destroyed';

export interface ScreenShakeEvent {
  amplitude: number;
  duration: number;
  startedAt: number;
}

export interface ScreenShakeOffset { x: number; z: number }

export interface RubblePiece {
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  rotation: number;
}

/** HP bands use the inclusive integer boundaries from art bible §10. */
export function structureDamageStage(hpFraction: number): StructureDamageStage {
  const fraction = Number.isFinite(hpFraction) ? Math.max(0, Math.min(1, hpFraction)) : 1;
  if (fraction >= 0.67) return 'intact';
  if (fraction >= 0.34) return 'damaged';
  return fraction > 0 ? 'critical' : 'destroyed';
}

/** A normalized sink or span-drop timeline with no overshoot. */
export function collapseProgress(elapsed: number, duration: number): number {
  if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
  if (!Number.isFinite(duration) || duration <= 0) return 1;
  const t = Math.max(0, Math.min(1, elapsed / duration));
  return t * t * (3 - 2 * t);
}

/** Deterministic local rubble layout, shared by rendering and its footprint/height checks. */
export function structureRubbleLayout(footprintWidth: number, shape: 'mound' | 'span'): RubblePiece[] {
  const width = Number.isFinite(footprintWidth) ? Math.max(1, footprintWidth) : 1;
  if (shape === 'span') {
    const count = 11, spacing = width / (count - 1);
    return Array.from({ length: count }, (_, index) => {
      const scaleY = 0.14 + (index % 3) * 0.02;
      return {
        x: -width / 2 + index * spacing, y: scaleY * 0.4, z: index % 2 ? 0.12 : -0.12,
        scaleX: spacing * 0.57, scaleY, scaleZ: 0.34 + (index % 2) * 0.12, rotation: index * 0.31,
      };
    });
  }
  return Array.from({ length: 13 }, (_, index) => {
    if (index === 0) return { x: 0, y: 0.72, z: 0, scaleX: width * 0.16, scaleY: 1.5, scaleZ: width * 0.15, rotation: 0.2 };
    const angle = (index - 1) * Math.PI * 2 / 12;
    const scaleY = 0.72 + ((index * 3) % 5) * 0.13;
    return {
      x: Math.cos(angle) * width * 0.21, y: scaleY * 0.48, z: Math.sin(angle) * width * 0.21,
      scaleX: width * 0.17, scaleY, scaleZ: width * 0.15, rotation: angle + index * 0.11,
    };
  });
}

function shakeEnvelope(event: ScreenShakeEvent, now: number): { age: number; amplitude: number } | undefined {
  if (!Number.isFinite(event.startedAt) || !Number.isFinite(now) || !Number.isFinite(event.duration) || event.duration <= 0
    || !Number.isFinite(event.amplitude) || event.amplitude <= 0) return undefined;
  const age = now - event.startedAt;
  if (age < 0 || age >= event.duration) return undefined;
  const remaining = 1 - age / event.duration;
  const smoothRemaining = remaining * remaining * (3 - 2 * remaining);
  return { age, amplitude: event.amplitude * smoothRemaining };
}

/**
 * Sum overlapping shake waves, then constrain the result to the strongest
 * currently active envelope. Each source eases to zero with zero end velocity.
 */
export function screenShakeOffset(events: readonly ScreenShakeEvent[], now: number): ScreenShakeOffset {
  let x = 0, z = 0, limit = 0;
  for (const event of events) {
    const envelope = shakeEnvelope(event, now);
    if (!envelope) continue;
    const phase = event.startedAt * 0.17;
    x += envelope.amplitude * Math.sin(envelope.age * 48 + phase);
    z += envelope.amplitude * Math.cos(envelope.age * 43 + phase * 0.73);
    limit = Math.max(limit, envelope.amplitude);
  }
  const magnitude = Math.hypot(x, z);
  if (magnitude > limit && magnitude > 0) { const scale = limit / magnitude; x *= scale; z *= scale; }
  return { x, z };
}

