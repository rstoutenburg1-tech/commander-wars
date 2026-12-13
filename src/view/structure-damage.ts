/** Presentation helpers for structure damage, collapse timing and camera shake. */
export type StructureDamageStage = 'intact' | 'damaged' | 'critical' | 'destroyed';
export type RubbleTone = 'stone' | 'darkStone' | 'charred' | 'roof';
export type FlameZone = 'foundation' | 'wall' | 'roof';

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
  tiltX: number;
  tiltZ: number;
  tone: RubbleTone;
}

export interface CriticalSmokeSample {
  rise: number;
  lean: number;
  width: number;
  cardHeight: number;
  opacity: number;
}

export interface FlameSlotPlacement {
  zone: FlameZone;
  along: number;
  outward: number;
  heightFrac: number;
  widthScale: number;
  heightScale: number;
}

const CRITICAL_SMOKE_LEAN_TAN = Math.tan(25 * Math.PI / 180);

export const DENSE_SMOKE_WISPS: readonly [number, number, number, number][] = [
  [64, 64, 58, 1],
  [48, 56, 40, 1],
  [80, 54, 38, 1],
  [60, 82, 36, 1],
  [86, 80, 30, 0.9],
  [40, 80, 30, 0.9],
];

/** Compute the 128×128 composite mean alpha of the critical smoke wisp stack. */
export function denseSmokeMeanAlpha(wisps: readonly [number, number, number, number][] = DENSE_SMOKE_WISPS): number {
  const size = 128;
  let total = 0;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let alpha = 0;
      for (const [wx, wy, radius, peak] of wisps) {
        const dist = Math.hypot(px + 0.5 - wx, py + 0.5 - wy);
        if (dist >= radius) continue;
        const t = dist / radius;
        const stop = t <= 0.5
          ? 1 - 0.25 * (t / 0.5)
          : t <= 0.8
            ? 0.75 - 0.45 * ((t - 0.5) / 0.3)
            : 0.3 * (1 - (t - 0.8) / 0.2);
        const wispAlpha = peak * stop;
        alpha = alpha + wispAlpha * (1 - alpha);
      }
      total += alpha;
    }
  }
  return total / (size * size);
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

/** Critical smoke rises to ~2× structure height, leans ~25° downwind, widens and fades. */
export function criticalSmokeCard(phase: number, height: number, lowQuality = false): CriticalSmokeSample {
  const t = Number.isFinite(phase) ? Math.max(0, Math.min(1, phase)) : 0;
  const safeHeight = Number.isFinite(height) ? Math.max(1, height) : 1;
  const riseStart = safeHeight * 0.62;
  const riseEnd = safeHeight * 2.02;
  const rise = riseStart + t * (riseEnd - riseStart);
  const lean = (rise - riseStart) * CRITICAL_SMOKE_LEAN_TAN;
  const width = safeHeight * (0.32 + t * 0.42);
  const cardHeight = width * 1.15;
  const baseOpacity = 0.34 + 0.64 * Math.pow(1 - t, 1.15);
  const opacity = lowQuality ? baseOpacity * 0.84 : baseOpacity;
  return { rise, lean, width, cardHeight, opacity };
}

/** Collapse dust lingers and thins out after the structure finishes sinking. */
export function collapseDustFadeDuration(spanDrop: boolean): number {
  return spanDrop ? 0.8 : 2.0;
}

/** Collapse dust opacity stays dense during the sink and fades smoothly afterward. */
export function collapseDustOpacity(age: number, duration: number, spanDrop: boolean, lowQuality: boolean): number {
  if (!Number.isFinite(age) || age < 0 || !Number.isFinite(duration) || duration <= 0) return 0;
  const fadeDuration = collapseDustFadeDuration(spanDrop);
  if (age >= duration + fadeDuration) return 0;
  const peak = spanDrop ? (lowQuality ? 0.68 : 0.82) : (lowQuality ? 0.8 : 0.95);
  const sinkEnd = peak * 0.82;
  if (age <= duration) return peak - (peak - sinkEnd) * (age / duration);
  return sinkEnd * Math.max(0, 1 - (age - duration) / fadeDuration);
}

const KEEP_FLAME_SLOTS: readonly FlameSlotPlacement[] = [
  { zone: 'foundation', along: -0.18, outward: 0.44, heightFrac: 0.12, widthScale: 0.24, heightScale: 0.36 },
  { zone: 'wall', along: 0.22, outward: 0.40, heightFrac: 0.42, widthScale: 0.20, heightScale: 0.32 },
  { zone: 'roof', along: -0.06, outward: 0.18, heightFrac: 0.72, widthScale: 0.24, heightScale: 0.38 },
  { zone: 'wall', along: -0.27, outward: 0.38, heightFrac: 0.34, widthScale: 0.18, heightScale: 0.28 },
  { zone: 'roof', along: 0.18, outward: -0.04, heightFrac: 0.78, widthScale: 0.22, heightScale: 0.35 },
];

const GATE_FLAME_SLOTS: readonly FlameSlotPlacement[] = [
  { zone: 'roof', along: -0.28, outward: 0.25, heightFrac: 0.92, widthScale: 0.44, heightScale: 0.64 },
  { zone: 'wall', along: 0.04, outward: 0.60, heightFrac: 0.46, widthScale: 0.42, heightScale: 0.60 },
  { zone: 'roof', along: 0.28, outward: 0.25, heightFrac: 0.94, widthScale: 0.46, heightScale: 0.68 },
  { zone: 'wall', along: -0.16, outward: 0.60, heightFrac: 0.38, widthScale: 0.38, heightScale: 0.54 },
  { zone: 'wall', along: 0.18, outward: 0.60, heightFrac: 0.56, widthScale: 0.40, heightScale: 0.58 },
];

/** Select 3–5 flame anchor spots across foundation, wall breaches and roofline. */
export function flameSlotPlacements(isGate: boolean, count: number): FlameSlotPlacement[] {
  const limit = Number.isFinite(count) ? Math.max(0, Math.min(5, Math.floor(count))) : 0;
  return (isGate ? GATE_FLAME_SLOTS : KEEP_FLAME_SLOTS).slice(0, limit).map(slot => ({ ...slot }));
}

const MOUND_BLOCKS: readonly {
  rx: number; rz: number; sx: number; sy: number; sz: number; rot: number; tx: number; tz: number; tone: RubbleTone;
}[] = [
  // Big broken masonry blocks spread across the main Keep footprint (max top ~1.73)
  { rx: -0.15, rz: 0.08, sx: 0.145, sy: 1.06, sz: 0.125, rot: 0.38, tx: 0.12, tz: -0.08, tone: 'stone' },
  { rx: 0.16, rz: -0.07, sx: 0.14, sy: 1.20, sz: 0.12, rot: 1.15, tx: -0.14, tz: 0.1, tone: 'darkStone' },
  { rx: -0.03, rz: -0.18, sx: 0.15, sy: 0.92, sz: 0.115, rot: 2.05, tx: 0.09, tz: 0.14, tone: 'stone' },
  { rx: 0.05, rz: 0.19, sx: 0.135, sy: 0.98, sz: 0.115, rot: 2.84, tx: -0.1, tz: -0.12, tone: 'darkStone' },
  // Medium slabs covering ~0.8× footprint width with mostly stone greys
  { rx: -0.32, rz: -0.1, sx: 0.105, sy: 0.64, sz: 0.09, rot: 0.72, tx: 0.22, tz: 0.15, tone: 'darkStone' },
  { rx: 0.31, rz: 0.12, sx: 0.1, sy: 0.7, sz: 0.085, rot: 1.88, tx: -0.18, tz: 0.2, tone: 'stone' },
  { rx: -0.2, rz: 0.29, sx: 0.105, sy: 0.46, sz: 0.075, rot: 2.52, tx: 0.28, tz: -0.16, tone: 'roof' },
  { rx: 0.22, rz: -0.27, sx: 0.095, sy: 0.58, sz: 0.08, rot: 0.44, tx: -0.24, tz: -0.2, tone: 'charred' },
  { rx: 0.01, rz: 0.01, sx: 0.11, sy: 0.76, sz: 0.095, rot: 1.42, tx: 0.16, tz: 0.22, tone: 'charred' },
  { rx: -0.33, rz: 0.19, sx: 0.085, sy: 0.5, sz: 0.075, rot: 2.95, tx: -0.15, tz: 0.26, tone: 'stone' },
  { rx: 0.34, rz: -0.15, sx: 0.09, sy: 0.44, sz: 0.07, rot: 1.04, tx: 0.31, tz: 0.11, tone: 'roof' },
  { rx: -0.11, rz: -0.34, sx: 0.095, sy: 0.54, sz: 0.08, rot: 2.21, tx: -0.2, tz: -0.14, tone: 'darkStone' },
  // Scattered stones and shards reaching out to the footprint edge
  { rx: -0.44, rz: 0.03, sx: 0.052, sy: 0.3, sz: 0.045, rot: 0.52, tx: 0.3, tz: 0.18, tone: 'darkStone' },
  { rx: 0.44, rz: -0.04, sx: 0.05, sy: 0.28, sz: 0.042, rot: 1.71, tx: -0.28, tz: -0.22, tone: 'stone' },
  { rx: -0.37, rz: -0.28, sx: 0.048, sy: 0.26, sz: 0.042, rot: 2.34, tx: 0.24, tz: -0.3, tone: 'charred' },
  { rx: 0.36, rz: 0.27, sx: 0.054, sy: 0.32, sz: 0.046, rot: 0.91, tx: -0.34, tz: 0.12, tone: 'stone' },
  { rx: -0.08, rz: 0.42, sx: 0.046, sy: 0.24, sz: 0.04, rot: 2.75, tx: 0.18, tz: 0.29, tone: 'stone' },
  { rx: 0.11, rz: -0.43, sx: 0.045, sy: 0.22, sz: 0.038, rot: 1.28, tx: -0.22, tz: 0.25, tone: 'darkStone' },
  { rx: -0.35, rz: 0.33, sx: 0.042, sy: 0.21, sz: 0.036, rot: 0.17, tx: 0.36, tz: -0.14, tone: 'charred' },
  { rx: 0.34, rz: -0.34, sx: 0.044, sy: 0.23, sz: 0.036, rot: 2.08, tx: -0.16, tz: -0.33, tone: 'darkStone' },
  { rx: -0.22, rz: -0.39, sx: 0.04, sy: 0.2, sz: 0.035, rot: 1.56, tx: 0.27, tz: 0.21, tone: 'stone' },
  { rx: 0.23, rz: 0.38, sx: 0.042, sy: 0.22, sz: 0.035, rot: 2.63, tx: -0.29, tz: 0.19, tone: 'darkStone' },
  { rx: -0.41, rz: -0.15, sx: 0.038, sy: 0.19, sz: 0.034, rot: 0.88, tx: 0.21, tz: -0.26, tone: 'stone' },
  { rx: 0.4, rz: 0.14, sx: 0.04, sy: 0.2, sz: 0.034, rot: 2.47, tx: -0.25, tz: 0.24, tone: 'darkStone' },
];

/** Deterministic local rubble layout, shared by rendering and its footprint/height checks. */
export function structureRubbleLayout(footprintWidth: number, shape: 'mound' | 'span'): RubblePiece[] {
  const width = Number.isFinite(footprintWidth) ? Math.max(1, footprintWidth) : 1;
  if (shape === 'span') {
    const count = 18, spacing = width / (count - 1);
    const tones: readonly RubbleTone[] = [
      'darkStone', 'stone', 'charred', 'darkStone', 'stone', 'stone',
      'darkStone', 'stone', 'roof', 'darkStone', 'charred', 'stone',
      'darkStone', 'stone', 'stone', 'charred', 'darkStone', 'stone',
    ];
    return Array.from({ length: count }, (_, index) => {
      const large = index % 3 === 0 || index === count - 1;
      const scaleY = large ? 0.14 + (index % 2) * 0.025 : 0.085 + (index % 3) * 0.015;
      const scaleX = large ? spacing * 0.66 : spacing * 0.28 + (index % 2) * 0.08;
      const scaleZ = large ? 0.42 + (index % 2) * 0.14 : 0.22 + (index % 3) * 0.05;
      const staggerZ = ((index % 5) - 2) * 0.14;
      return {
        x: -width / 2 + index * spacing,
        y: scaleY * 0.42,
        z: staggerZ,
        scaleX,
        scaleY,
        scaleZ,
        rotation: index * 0.67 + 0.18,
        tiltX: ((index % 3) - 1) * 0.16,
        tiltZ: (((index + 1) % 3) - 1) * 0.14,
        tone: tones[index % tones.length],
      };
    });
  }
  return MOUND_BLOCKS.map(block => ({
    x: block.rx * width,
    y: block.sy * 0.44,
    z: block.rz * width,
    scaleX: block.sx * width,
    scaleY: block.sy,
    scaleZ: block.sz * width,
    rotation: block.rot,
    tiltX: block.tx,
    tiltZ: block.tz,
    tone: block.tone,
  }));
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
