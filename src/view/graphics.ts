import { type Point } from '../game/core';
import { type Kind, type UnitModelType, unitDefinition, unitDefinitionWithFlag } from '../game/units';
import { type StructureId, STRUCTURES } from '../game/structures';
import { hasAbilityDefinition } from '../game/abilities';
import { teamHex } from './team-palette';

export type AssetChoice = { asset: string; procedural: boolean; scale?: number; props?: string[]; type?: UnitModelType };

export const GATE_ASSETS = { wall: 'wall', gate: 'gate' } as const;
export function characterPropNodes(kind: Kind): string[] {
  return [...(unitDefinition(kind).model.visibleProps ?? [])];
}

export function assetForKind(kind: Kind): AssetChoice {
  const model = unitDefinition(kind).model;
  return { asset: model.asset, procedural: false, scale: model.scale, props: [...(model.props ?? [])], type: model.type };
}
export function assetForStructure(structure: StructureId, level: number): AssetChoice {
  if (level === 0) return { asset: 'building_scaffolding', procedural: false };
  return { asset: STRUCTURES[structure].asset, procedural: false, props: level > 1 ? ['tier_flags', 'tier_towers'] : [] };
}
export function assetForKeep(level: number, claimedTerritory = false): AssetChoice {
  if (claimedTerritory) return { asset: 'building_tower_A', procedural: false, props: [...(level > 1 ? ['tier_flags'] : []), 'heraldic_banner'] };
  return { asset: unitDefinitionWithFlag('keep').model.asset, procedural: false, props: [...(level > 1 ? ['tier_flags', 'tier_towers'] : []), 'heraldic_banner'] };
}

/** Smooth noisy ground-speed samples without adding a per-frame allocation. */
export function smoothObservedSpeed(previousSpeed: number, observedSpeed: number, dt: number, timeConstant = 0.12): number {
  const previous = Number.isFinite(previousSpeed) ? Math.max(0, previousSpeed) : 0;
  const observed = Number.isFinite(observedSpeed) ? Math.max(0, observedSpeed) : previous;
  if (!Number.isFinite(dt) || dt <= 0) return previous;
  const alpha = timeConstant > 0 ? 1 - Math.exp(-dt / timeConstant) : 1;
  return previous + (observed - previous) * alpha;
}

/** Decide whether an animation mixer should advance, including its first pose. */
export function mixerStep(last: number | undefined, now: number, interval: number, maxDelta = 0.1): { update: boolean; delta: number; stamp: number } {
  if (last === undefined) return { update: true, delta: 0, stamp: now };
  const delta = Math.min(maxDelta, Math.max(0, now - last));
  const update = delta >= interval;
  return { update, delta, stamp: update ? now : last };
}

export const MIN_LOCOMOTION_TIME_SCALE = 0.1;
export const MAX_LOCOMOTION_TIME_SCALE = 3;
/** Match a clip's ground speed at timeScale 1, with guardrails for unusual samples. */
export function locomotionTimeScale(speed: number, referenceSpeed: number): number {
  const safeSpeed = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  const safeReference = Number.isFinite(referenceSpeed) && referenceSpeed > 0 ? referenceSpeed : 1;
  return Math.min(MAX_LOCOMOTION_TIME_SCALE, Math.max(MIN_LOCOMOTION_TIME_SCALE, safeSpeed / safeReference));
}

export type AnimationInput = { moving: boolean; attacking: boolean; attackKind?: string; hit: boolean; dead: boolean; combatStyle: 'melee' | 'ranged'; twoHanded?: boolean };
export type AnimationBlendState = 'idle' | 'walk' | 'run' | 'attack' | 'hit' | 'death';
export const ANIMATION_BLEND_SECONDS = 0.2;
export function animationBlendDuration(_from: AnimationBlendState, _to: AnimationBlendState): number { return ANIMATION_BLEND_SECONDS; }

export const MELEE_CLIP_CONTACT_TIMES = {
  // Measured from the GLB hand IK: the weapon hand reaches its forward strike at frame 20 of 32.
  '1H_Melee_Attack_Chop': { contactTime: 20 / 30, duration: 32 / 30 },
  // The 2H slice crosses the target at frame 12 of 33.
  '2H_Melee_Attack_Slice': { contactTime: 12 / 30, duration: 33 / 30 },
} as const;
export const MELEE_ANIMATION_FPS = 30;
export const MELEE_HIT_STOP_FRAMES = 2;
export const MELEE_HIT_STOP_SECONDS = MELEE_HIT_STOP_FRAMES / MELEE_ANIMATION_FPS;
export const MELEE_RECOVERY_CATCH_UP_FRAMES = 2;
export const MELEE_RECOVERY_CATCH_UP_SECONDS = MELEE_RECOVERY_CATCH_UP_FRAMES / MELEE_ANIMATION_FPS;

export type MeleeClip = keyof typeof MELEE_CLIP_CONTACT_TIMES;
export type MeleeAnimationTiming = {
  clip: MeleeClip;
  clipContactTime: number;
  clipDuration: number;
  hitFrame: number;
  attackDuration: number;
  recoveryEndTime: number;
  windupTimeScale: number;
  recoveryTimeScale: number;
};

/** Map the measured GLB contact onto this unit's unchanged simulation hit window. */
export function meleeAnimationTiming(kind: Kind): MeleeAnimationTiming {
  const { model } = unitDefinition(kind);
  const clip: MeleeClip = model.twoHanded ? '2H_Melee_Attack_Slice' : '1H_Melee_Attack_Chop';
  const clipData = MELEE_CLIP_CONTACT_TIMES[clip];
  const attackDuration = model.attackDuration ?? 0.36;
  const hitFrame = model.hitFrame ?? attackDuration * 0.5;
  const recoveryEndTime = attackDuration - 1 / MELEE_ANIMATION_FPS;
  return {
    clip,
    clipContactTime: clipData.contactTime,
    clipDuration: clipData.duration,
    hitFrame,
    attackDuration,
    recoveryEndTime,
    windupTimeScale: clipData.contactTime / hitFrame,
    recoveryTimeScale: (clipData.duration - clipData.contactTime) / (recoveryEndTime - hitFrame),
  };
}

/** Return the attack timeline after a visual-only hold and two-frame catch-up. */
export function meleeAttackTimeAt(elapsed: number, timing: MeleeAnimationTiming): number {
  const time = Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0;
  const sinceContact = time - timing.hitFrame;
  if (sinceContact <= 0) return time;
  if (sinceContact <= MELEE_HIT_STOP_SECONDS) return timing.hitFrame;
  if (sinceContact < MELEE_HIT_STOP_SECONDS + MELEE_RECOVERY_CATCH_UP_SECONDS) {
    return timing.hitFrame + (sinceContact - MELEE_HIT_STOP_SECONDS) * 2;
  }
  return time;
}

/** Sample the retimed clip while keeping its contact on hitFrame and recovery inside the window. */
export function meleeAnimationTimeAt(elapsed: number, timing: MeleeAnimationTiming): number {
  const attackTime = meleeAttackTimeAt(elapsed, timing);
  const sourceTime = attackTime <= timing.hitFrame
    ? attackTime * timing.windupTimeScale
    : timing.clipContactTime + (attackTime - timing.hitFrame) * timing.recoveryTimeScale;
  return Math.min(timing.clipDuration, sourceTime);
}

export const HIT_FEEDBACK_DURATION = 0.18;
export const KNOCKBACK_DURATION = 0.2;
export const KNOCKBACK_DISTANCE = 0.28;
export const MAX_CORPSES = 24;
export type Quality = 'low' | 'medium' | 'high';

/** A caller-supplied session quality takes precedence over the saved HUD preference. */
export function resolveInitialQuality(override: Quality | undefined, saved: Quality): Quality {
  return override ?? saved;
}

function decayProgress(elapsed: number, duration: number) {
  if (!Number.isFinite(elapsed) || !Number.isFinite(duration) || duration <= 0) return 1;
  return Math.max(0, Math.min(1, elapsed / duration));
}

/** A hit is brightest on impact, then eases away without a tail. */
export function hitFlashIntensity(elapsed: number, duration: number): number {
  const remaining = 1 - decayProgress(elapsed, duration);
  return remaining * remaining;
}

/** View-only displacement amount; the unit's simulated coordinates never change. */
export function knockbackOffset(elapsed: number, duration: number, distance: number): number {
  const remaining = 1 - decayProgress(elapsed, duration);
  return Math.max(0, Number.isFinite(distance) ? distance : 0) * remaining * remaining;
}

export function deathPresentation(kind: string, hasCharacterDeath: boolean, hasHorseDeath: boolean) {
  const flags = unitDefinition(kind).flags;
  return {
    character: hasCharacterDeath ? 'Death_A' as const : undefined,
    horse: flags.cavalry && hasHorseDeath ? 'Death' as const : undefined,
    toppleBoss: flags.boss === true && !hasCharacterDeath,
  };
}

export function corpseOverflowCount(current: number, limit = MAX_CORPSES): number {
  const count = Number.isFinite(current) ? Math.max(0, Math.floor(current)) : 0;
  const cap = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  return Math.max(0, count - cap);
}

export function animationClip(state: AnimationInput): string {
  if (state.dead) return 'Death_A';
  if (state.hit) return 'Hit_A';
  if (state.attacking) {
    if (state.attackKind === 'boss-warning') return 'Idle';
    if (state.attackKind === 'boss-smash' || state.twoHanded) return '2H_Melee_Attack_Slice';
    if (state.attackKind === 'spell' || hasAbilityDefinition(state.attackKind ?? '')) return 'Spellcast_Shoot';
    return ['ranged', 'arrow', 'shot'].includes(state.attackKind ?? '') || state.combatStyle === 'ranged' ? '1H_Ranged_Shoot' : '1H_Melee_Attack_Chop';
  }
  return state.moving ? 'Running_A' : 'Idle';
}

export type HorseAnimationInput = { moving: boolean; speed: number; attacking: boolean; hit: boolean; dead: boolean; attackStyle?: 'kick' | 'headbutt'; gait?: LocomotionGait };
/** Both the KayKit unit facing convention and Horse.gltf use +Z as forward. */
export const HORSE_MODEL_SCALE = 0.43;
export const HORSE_YAW_CORRECTION = 0;
export const HORSE_GAIT_THRESHOLD = 4;
export const HORSE_GAIT_HYSTERESIS = 0.4;
type LocomotionClipData = { referenceSpeed: number; duration: number };
// Contact speed is the foot/hoof's backward sweep while close to the ground divided by contact time.
// Character values are in native model units; horse values were measured at HORSE_MODEL_SCALE below.
const LOCOMOTION_CLIPS: Record<string, Record<string, LocomotionClipData>> = {
  character_barbarian: { Running_A: { referenceSpeed: 3.53, duration: 0.8 } },
  character_knight: { Running_A: { referenceSpeed: 3.53, duration: 0.8 } },
  character_rogue: { Running_A: { referenceSpeed: 3.53, duration: 0.8 } },
  character_rogue_hooded: { Running_A: { referenceSpeed: 3.53, duration: 0.8 } },
  horse: {
    Walk: { referenceSpeed: 1.1 / HORSE_MODEL_SCALE, duration: 1.1666666269302368 },
    Gallop: { referenceSpeed: 3.75 / HORSE_MODEL_SCALE, duration: 0.6000000238418579 },
  },
};
export function locomotionReferenceSpeed(asset: string, clip: string, scale = 1): number {
  const base = LOCOMOTION_CLIPS[asset]?.[clip]?.referenceSpeed;
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  return base === undefined ? safeScale : base * safeScale;
}
export function locomotionClipDuration(asset: string, clip: string): number {
  return LOCOMOTION_CLIPS[asset]?.[clip]?.duration ?? 0;
}
/** Radians of procedural gait phase per ground unit, equivalent to the clip at timeScale 1. */
export function locomotionCyclePhaseRate(referenceSpeed: number, clipDuration: number): number {
  return Number.isFinite(referenceSpeed) && referenceSpeed > 0 && Number.isFinite(clipDuration) && clipDuration > 0
    ? (Math.PI * 2) / (referenceSpeed * clipDuration)
    : 0;
}

export type LocomotionGait = 'walk' | 'run';
export function selectLocomotionGait(speed: number, previous: LocomotionGait, threshold: number, hysteresis: number): LocomotionGait {
  const safeSpeed = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  const safeThreshold = Number.isFinite(threshold) ? Math.max(0, threshold) : 0;
  const band = Number.isFinite(hysteresis) ? Math.max(0, hysteresis) : 0;
  if (previous === 'run') return safeSpeed < safeThreshold - band ? 'walk' : 'run';
  return safeSpeed >= safeThreshold ? 'run' : 'walk';
}

export function horseAnimationClip(state: HorseAnimationInput): string {
  if (state.dead) return 'Death';
  if (state.hit) return 'Idle_HitReact1';
  const gait = state.gait ?? selectLocomotionGait(state.speed, 'walk', HORSE_GAIT_THRESHOLD, HORSE_GAIT_HYSTERESIS);
  if (state.attacking) return state.attackStyle === 'kick' || state.attackStyle === 'headbutt' ? `Attack_${state.attackStyle === 'kick' ? 'Kick' : 'Headbutt'}` : gait === 'run' ? 'Attack_Kick' : 'Attack_Headbutt';
  if (state.moving) return gait === 'run' ? 'Gallop' : 'Walk';
  return 'Idle';
}

export const QUALITY = {
  low: { pixelRatio: 0.75, shadows: false, shadowMap: 0, particles: 0.55, decorDistance: 110, distantAnimationRate: 0.5, smokeCards: 16, post: { vignette: false, bloom: false } },
  medium: { pixelRatio: 1, shadows: true, shadowMap: 1024, particles: 1, decorDistance: 180, distantAnimationRate: 0.5, smokeCards: 32, post: { vignette: true, bloom: false } },
  high: { pixelRatio: 1.5, shadows: true, shadowMap: 2048, particles: 1.5, decorDistance: 280, distantAnimationRate: 1, smokeCards: 64, post: { vignette: true, bloom: true } },
} as const;

export type ShadowRole = 'unit' | 'structure' | 'environment' | 'ground' | 'other';
export interface ShadowPolicy { castShadow: boolean; receiveShadow: boolean }
/** Keep animated unit casters off Medium while retaining structure and tree shadows. */
export function shadowPolicyForQuality(quality: Quality, role: ShadowRole): ShadowPolicy {
  const enabled = quality !== 'low';
  return {
    castShadow: enabled && (role === 'structure' || role === 'environment' || (role === 'unit' && quality === 'high')),
    receiveShadow: enabled && role !== 'other',
  };
}

export const LARGE_BATTLE_UNIT_THRESHOLD = 40;
export const LARGE_BATTLE_GRADE_SECONDS = 2;
export const MATCH_START_EXPOSURE_SECONDS = 3;

/** Linear presentation-only exposure ramp from 90% to neutral over three seconds. */
export function matchStartExposure(elapsedSeconds: number): number {
  const elapsed = Number.isFinite(elapsedSeconds) ? Math.max(0, elapsedSeconds) : 0;
  return 0.9 + 0.1 * Math.min(1, elapsed / MATCH_START_EXPOSURE_SECONDS);
}

/** Hollow smoke fades from its match-start veil to a settled haze over three seconds. */
export function matchStartHazeOpacity(elapsedSeconds: number): number {
  const elapsed = Number.isFinite(elapsedSeconds) ? Math.max(0, elapsedSeconds) : 0;
  return 0.6 - 0.35 * Math.min(1, elapsed / MATCH_START_EXPOSURE_SECONDS);
}

/** Visual trigger only; this count never feeds back into simulation decisions. */
export function largeBattleActive(fightingUnitsOnScreen: number): boolean {
  return Number.isFinite(fightingUnitsOnScreen) && fightingUnitsOnScreen >= LARGE_BATTLE_UNIT_THRESHOLD;
}

/** Move the battle grade toward its target, taking at least two seconds to cross. */
export function advanceLargeBattleGrade(currentMix: number, fightingUnitsOnScreen: number, deltaSeconds: number, duration = LARGE_BATTLE_GRADE_SECONDS): number {
  const current = Number.isFinite(currentMix) ? Math.max(0, Math.min(1, currentMix)) : 0;
  if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0 || !Number.isFinite(duration) || duration <= 0) return current;
  const target = largeBattleActive(fightingUnitsOnScreen) ? 1 : 0;
  const step = Math.min(Math.abs(target - current), deltaSeconds / duration);
  return current + Math.sign(target - current) * step;
}

export interface GraphicsGrade {
  exposure: number;
  contrast: number;
  saturation: number;
}

/** The large-battle grade stays within the art-bible's 5% contrast/saturation limits. */
export function gradeState(largeBattleMix: number, exposure = 1): GraphicsGrade {
  const mix = Number.isFinite(largeBattleMix) ? Math.max(0, Math.min(1, largeBattleMix)) : 0;
  const safeExposure = Number.isFinite(exposure) ? Math.max(0, exposure) : 1;
  return { exposure: safeExposure, contrast: 1.03 + 0.02 * mix, saturation: 1 - 0.05 * mix };
}

export interface BenchArmyUnitPlacement extends Point {
  team: number;
  facing: number;
}
export interface BenchTroopPlacement extends BenchArmyUnitPlacement { kind: Kind }
export interface BenchArmyLayout {
  troops: BenchTroopPlacement[];
  heroes: BenchArmyUnitPlacement[];
}

/** Tests normalized device coordinates against the camera's six clip planes. */
export function cameraPointInFrustum(x: number, y: number, z: number): boolean {
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)
    && x >= -1 && x <= 1 && y >= -1 && y <= 1 && z >= -1 && z <= 1;
}

/** Follow the live army cluster for the fixed-zoom full-army benchmark. */
export function benchFightCentroid(points: readonly Point[], fallback: Point): Point {
  let x = 0, z = 0, count = 0;
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) continue;
    x += point.x; z += point.z; count++;
  }
  return count ? { x: x / count, z: z / count } : { x: fallback.x, z: fallback.z };
}

/** Return unique, finite smoke anchors that are on land, up to the requested pool budget. */
export function landSmokePositions(candidates: readonly Point[], isLand: (point: Point) => boolean, maxCount = Number.POSITIVE_INFINITY, clearanceRadius = 0): Point[] {
  const limit = Number.isFinite(maxCount) ? Math.max(0, Math.floor(maxCount)) : Number.POSITIVE_INFINITY;
  if (limit === 0) return [];
  const selected: Point[] = [];
  for (const point of candidates) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.z) || !isLand(point)) continue;
    const clearance = Number.isFinite(clearanceRadius) ? Math.max(0, clearanceRadius) : 0;
    let clearFootprint = true;
    for (let index = 0; clearance > 0 && index < 8; index++) {
      const angle = index * Math.PI / 4;
      if (!isLand({ x: point.x + Math.cos(angle) * clearance, z: point.z + Math.sin(angle) * clearance })) { clearFootprint = false; break; }
    }
    if (!clearFootprint) continue;
    if (selected.some(existing => Math.hypot(existing.x - point.x, existing.z - point.z) < 2)) continue;
    selected.push({ x: point.x, z: point.z });
    if (selected.length >= limit) break;
  }
  return selected;
}

export const KEY_LIGHT_ELEVATION_DEGREES = 33;
/** Southwest key position relative to its look-at point, at a low late-afternoon angle. */
export function lateAfternoonKeyPosition(focus: Point): { x: number; y: number; z: number } {
  const horizontalX = -55, horizontalZ = 35;
  const horizontalDistance = Math.hypot(horizontalX, horizontalZ);
  const elevation = KEY_LIGHT_ELEVATION_DEGREES * Math.PI / 180;
  return {
    x: focus.x + horizontalX,
    y: horizontalDistance * Math.tan(elevation),
    z: focus.z + horizontalZ,
  };
}

/** Deterministic worst-case troop layout for the view-only full-army benchmark. */
export function benchArmyFillPlan(teamIds: readonly number[], armyCap: number, troopKinds: readonly Kind[], center: Point): BenchArmyLayout {
  const cap = Number.isFinite(armyCap) ? Math.max(0, Math.floor(armyCap)) : 0;
  if (!teamIds.length || !cap || !troopKinds.length) return { troops: [], heroes: [] };
  const troops: BenchTroopPlacement[] = [], heroes: BenchArmyUnitPlacement[] = [];
  const columns = Math.min(10, cap), centerX = Number.isFinite(center.x) ? center.x : 0, centerZ = Number.isFinite(center.z) ? center.z : 0;
  teamIds.forEach((team, teamIndex) => {
    const angle = teamIndex / teamIds.length * Math.PI * 2;
    const radialX = Math.sin(angle), radialZ = Math.cos(angle), tangentX = Math.cos(angle), tangentZ = -Math.sin(angle);
    const facing = Math.atan2(-radialX, -radialZ);
    for (let slot = 0; slot < cap; slot++) {
      const rank = Math.floor(slot / columns), file = slot % columns;
      const radius = 5 + rank * 1.05, lateral = (file - (columns - 1) / 2) * 1.05;
      troops.push({ team, kind: troopKinds[slot % troopKinds.length], x: centerX + radialX * radius + tangentX * lateral,
        z: centerZ + radialZ * radius + tangentZ * lateral, facing });
    }
    const heroRadius = 8.7;
    heroes.push({ team, x: centerX + radialX * heroRadius, z: centerZ + radialZ * heroRadius, facing });
  });
  return { troops, heroes };
}

export type GraphicsQuality = keyof typeof QUALITY;
export interface CombatVfxCaps { embers: number; smokeCards: number; blood: number; sparks: number }
const COMBAT_VFX_CAPS: Record<GraphicsQuality, CombatVfxCaps> = {
  low: { embers: 100, smokeCards: 16, blood: 60, sparks: 60 },
  medium: { embers: 250, smokeCards: 32, blood: 150, sparks: 150 },
  high: { embers: 500, smokeCards: 64, blood: 300, sparks: 300 },
};
export function combatVfxCaps(quality: GraphicsQuality): CombatVfxCaps { return { ...COMBAT_VFX_CAPS[quality] }; }

export interface MusketSmokeCard { team: number; regiment: number; x: number; z: number; bornAt: number; count?: number }
export function musketSmokeGrowthScale(ageSeconds: number): number {
  const progress = Math.max(0, Math.min(1, Number.isFinite(ageSeconds) ? ageSeconds / 2 : 0));
  return 0.12 + progress * 1.38;
}
/** Keep at most four soft cards for each regiment and enforce the scene-wide Section 8 cap. */
export function mergeMusketSmokeCards(cards: readonly MusketSmokeCard[], now: number, cap: number, perRegiment = 4): MusketSmokeCard[] {
  const live = cards.filter(card => now >= card.bornAt && now - card.bornAt < 2)
    .sort((a, b) => a.bornAt - b.bornAt);
  const groups = new Map<string, MusketSmokeCard[]>();
  for (const card of live) {
    const key = `${card.team}:${card.regiment}`;
    const group = groups.get(key) ?? [];
    group.push(card);
    groups.set(key, group);
  }
  const merged: MusketSmokeCard[] = [];
  for (const group of groups.values()) {
    if (group.length <= perRegiment) { merged.push(...group); continue; }
    const keepCount = Math.max(0, perRegiment - 1), old = group.slice(0, group.length - keepCount);
    const total = old.reduce((sum, card) => sum + (card.count ?? 1), 0);
    const last = old[old.length - 1];
    merged.push({ team: last.team, regiment: last.regiment,
      x: old.reduce((sum, card) => sum + card.x * (card.count ?? 1), 0) / total,
      z: old.reduce((sum, card) => sum + card.z * (card.count ?? 1), 0) / total,
      bornAt: last.bornAt, count: total });
    merged.push(...group.slice(group.length - keepCount));
  }
  return merged.sort((a, b) => b.bornAt - a.bornAt).slice(0, Math.max(0, cap));
}

/** True when an impact comes from within the unit's forward 90-degree arc (+Z is angle zero). */
export function hitIsInsideFront90(victim: { x: number; z: number }, facing: number, attacker: { x: number; z: number }): boolean {
  const dx = attacker.x - victim.x, dz = attacker.z - victim.z;
  if (dx * dx + dz * dz < 1e-8 || !Number.isFinite(facing)) return false;
  return Math.cos(Math.atan2(dx, dz) - facing) >= Math.SQRT1_2;
}

export function teamColour(team: number): string { return teamHex(team); }
