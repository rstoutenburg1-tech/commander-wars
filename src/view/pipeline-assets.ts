import * as THREE from 'three';
import type { MapLane } from '../game/maps';
import type { Kind } from '../game/units';
import { STRUCTURES, type StructureId } from '../game/structures';
import type { PipelineAsset, RuntimeAssets } from './asset-loader';

export const PIPELINE_ASSET_FOR_KIND: Partial<Record<Kind, string>> = {
  footman: 'footman',
  archer: 'crossbowman',
  musketeer: 'musketeer',
  hero: 'warlord',
  knight: 'knight_rider',
};

export const PIPELINE_ASSET_FOR_STRUCTURE: Record<StructureId, string> = {
  barracks: 'barracks',
  crafting: 'workshop',
  goldmine: 'goldmine',
  forest: 'forest',
  quarry: 'quarry',
};

export const PIPELINE_SCAFFOLDING_ASSET = 'scaffolding';
export const PIPELINE_KEEP_STAGES = { intact: 'keep', damaged: 'keep_damaged', critical: 'keep_critical' } as const;
export const PIPELINE_GATE_STAGES = { intact: 'gate', damaged: 'gate_damaged', critical: 'gate_critical' } as const;
export const PIPELINE_GATE_OPEN_ASSET = 'gate_open';
/** The wall overlaps each bank by one world unit. */
export function gateFitWidth(lane: MapLane) { return lane.width + 2; }
export const PIPELINE_RUIN_TOWER_ASSET = 'ruin_tower';
export const PIPELINE_RUIN_WALL_ASSET = 'ruin_wall';

export interface PipelineStaticFit {
  width: number;
  alignLongAxisToX?: boolean;
}

export interface PipelineStaticFitTransform {
  scale: number;
  rotationY: number;
}

export function pipelineStaticFitTransform(
  bounds: { x: number; z: number },
  fit: PipelineStaticFit,
): PipelineStaticFitTransform {
  const extentX = Number.isFinite(bounds.x) ? Math.max(0, bounds.x) : 0;
  const extentZ = Number.isFinite(bounds.z) ? Math.max(0, bounds.z) : 0;
  const maxHorizontal = Math.max(extentX, extentZ);
  const scale = maxHorizontal > 0 && Number.isFinite(fit.width) && fit.width > 0
    ? fit.width / maxHorizontal
    : 1;
  const rotationY = fit.alignLongAxisToX && extentZ > extentX ? Math.PI / 2 : 0;
  return { scale, rotationY };
}

export function pipelineStructureFitWidth(structure: StructureId): number {
  const { halfWidth, halfDepth } = STRUCTURES[structure].footprint;
  return 2 * Math.max(halfWidth, halfDepth);
}

export function pipelineKeepFitWidth(kaykitSize?: { x: number; z: number }): number {
  if (!kaykitSize) return 11;
  const horizontal = Math.max(kaykitSize.x, kaykitSize.z);
  return Number.isFinite(horizontal) && horizontal > 0 ? horizontal * 4.5 : 11;
}

export function pipelineAssetForStructure(
  structure: StructureId,
  level: number,
  assets: Pick<RuntimeAssets, 'pipeline'>,
): PipelineAsset | undefined {
  const entity = level === 0 ? PIPELINE_SCAFFOLDING_ASSET : PIPELINE_ASSET_FOR_STRUCTURE[structure];
  return entity ? assets.pipeline?.[entity] : undefined;
}

// 40° camera distance is zoom / (2·tan(20°)) ≈ zoom × 1.374.
export const PIPELINE_LOD_DISTANCES = [0, 60, 115] as const;

const SELECTABLE_PIPELINE_CLIPS = [
  'Idle', 'Running_A', '1H_Melee_Attack_Chop', '2H_Melee_Attack_Slice',
  '1H_Ranged_Shoot', 'Spellcast_Shoot', 'Hit_A', 'Death_A',
] as const;
type SelectablePipelineClip = typeof SELECTABLE_PIPELINE_CLIPS[number];

export function pipelineLodIndex(distance: number): 0 | 1 | 2 {
  if (Number.isNaN(distance) || distance < PIPELINE_LOD_DISTANCES[1]) return 0;
  return distance < PIPELINE_LOD_DISTANCES[2] ? 1 : 2;
}

export function pipelineClipAliases(available: string[], attackClip?: string): Partial<Record<SelectablePipelineClip, string>> {
  const present = new Set(available);
  const fallback = present.has('Idle') ? 'Idle' : available[0];
  const attack = attackClip && present.has(attackClip) ? attackClip : fallback;
  const aliases: Partial<Record<SelectablePipelineClip, string>> = {};
  for (const clip of SELECTABLE_PIPELINE_CLIPS) {
    if (present.has(clip) || clip === 'Death_A') continue;
    const target = clip === 'Idle' ? fallback
      : clip === 'Running_A' || clip === 'Hit_A' ? fallback
        : attack ?? fallback;
    if (target) aliases[clip] = target;
  }
  return aliases;
}

export function pipelineTeamMaskShaderSnippet(): string {
  return `#include <map_fragment>
float teamMask = texture2D(uTeamMask, vMapUv).r;
float teamClothLuma = clamp(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
diffuseColor.rgb = mix(diffuseColor.rgb, uTeamCloth * (0.25 + 1.5 * teamClothLuma), clamp(teamMask, 0.0, 1.0));`;
}

export interface PipelineAttachment {
  prop: string;
  bone: string;
  position: [number, number, number];
  rotationDeg: [number, number, number];
  length: number;
}

export interface PipelineAttachmentTransform {
  position: [number, number, number];
  rotationRad: [number, number, number];
  scale: number;
}

const PIPELINE_ENTITY_PATTERN = /^[a-z0-9][a-z0-9_-]*$/i;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asVec3(value: unknown): [number, number, number] | undefined {
  if (!Array.isArray(value) || value.length !== 3) return undefined;
  if (typeof value[0] !== 'number' || typeof value[1] !== 'number' || typeof value[2] !== 'number') return undefined;
  if (!Number.isFinite(value[0]) || !Number.isFinite(value[1]) || !Number.isFinite(value[2])) return undefined;
  return [value[0], value[1], value[2]];
}

export function parsePipelineAttachments(raw: unknown): Record<string, PipelineAttachment[]> {
  if (!isPlainRecord(raw) || raw.version !== 1 || !isPlainRecord(raw.attachments)) return {};
  const parsed: Record<string, PipelineAttachment[]> = {};
  for (const [entity, entries] of Object.entries(raw.attachments)) {
    if (!PIPELINE_ENTITY_PATTERN.test(entity) || !Array.isArray(entries)) continue;
    const valid: PipelineAttachment[] = [];
    for (const entry of entries) {
      if (!isPlainRecord(entry)) continue;
      if (typeof entry.prop !== 'string' || !PIPELINE_ENTITY_PATTERN.test(entry.prop)) continue;
      if (typeof entry.bone !== 'string' || entry.bone.trim().length === 0) continue;
      const position = asVec3(entry.position);
      const rotationDeg = asVec3(entry.rotationDeg);
      if (!position || !rotationDeg) continue;
      if (typeof entry.length !== 'number' || !Number.isFinite(entry.length) || entry.length <= 0) continue;
      valid.push({ prop: entry.prop, bone: entry.bone, position, rotationDeg, length: entry.length });
    }
    if (valid.length > 0) parsed[entity] = valid;
  }
  return parsed;
}

export function resolvePipelineAttachments(
  entity: string,
  assets: Pick<RuntimeAssets, 'pipeline' | 'pipelineAttachments'>,
): Array<{ attachment: PipelineAttachment; prop: PipelineAsset }> {
  const entries = assets.pipelineAttachments?.[entity];
  if (!entries?.length || !assets.pipeline) return [];
  const resolved: Array<{ attachment: PipelineAttachment; prop: PipelineAsset }> = [];
  for (const attachment of entries) {
    const prop = assets.pipeline[attachment.prop];
    if (prop) resolved.push({ attachment, prop });
  }
  return resolved;
}

export function pipelineAttachmentTransform(
  attachment: Pick<PipelineAttachment, 'position' | 'rotationDeg' | 'length'>,
  propRawExtent: readonly [number, number, number],
  boneWorldScale: number,
): PipelineAttachmentTransform | undefined {
  const longestEdge = Math.max(propRawExtent[0], propRawExtent[1], propRawExtent[2]);
  if (!Number.isFinite(longestEdge) || longestEdge <= 0) return undefined;
  if (!Number.isFinite(boneWorldScale) || boneWorldScale <= 0) return undefined;
  if (!Number.isFinite(attachment.length) || attachment.length <= 0) return undefined;
  const degToRad = Math.PI / 180;
  return {
    position: [
      attachment.position[0] / boneWorldScale,
      attachment.position[1] / boneWorldScale,
      attachment.position[2] / boneWorldScale,
    ],
    rotationRad: [
      attachment.rotationDeg[0] * degToRad,
      attachment.rotationDeg[1] * degToRad,
      attachment.rotationDeg[2] * degToRad,
    ],
    scale: attachment.length / longestEdge / boneWorldScale,
  };
}

export function pipelineAssetForKind(kind: Kind, assets: Pick<RuntimeAssets, 'pipeline'>): PipelineAsset | undefined {
  const entity = PIPELINE_ASSET_FOR_KIND[kind];
  return entity ? assets.pipeline?.[entity] : undefined;
}

export interface PipelineClipTiming {
  start: number;
  end: number;
  contact?: number;
}

export interface PipelineTargetTiming {
  contactTime: number;
  duration: number;
}

export function parsePipelineClipTimings(raw: unknown): Record<string, Record<string, PipelineClipTiming>> {
  if (!isPlainRecord(raw) || raw.version !== 1 || !isPlainRecord(raw.clips)) return {};
  const parsed: Record<string, Record<string, PipelineClipTiming>> = {};
  for (const [entity, clips] of Object.entries(raw.clips)) {
    if (!PIPELINE_ENTITY_PATTERN.test(entity) || !isPlainRecord(clips)) continue;
    const validClips: Record<string, PipelineClipTiming> = {};
    for (const [clipName, entry] of Object.entries(clips)) {
      if (clipName.trim().length === 0 || !isPlainRecord(entry)) continue;
      if (typeof entry.start !== 'number' || !Number.isFinite(entry.start) || entry.start < 0) continue;
      if (typeof entry.end !== 'number' || !Number.isFinite(entry.end) || entry.end <= entry.start) continue;
      if (entry.contact !== undefined) {
        if (
          typeof entry.contact !== 'number' ||
          !Number.isFinite(entry.contact) ||
          entry.contact <= entry.start ||
          entry.contact >= entry.end
        ) {
          continue;
        }
        validClips[clipName] = { start: entry.start, end: entry.end, contact: entry.contact };
      } else {
        validClips[clipName] = { start: entry.start, end: entry.end };
      }
    }
    if (Object.keys(validClips).length > 0) parsed[entity] = validClips;
  }
  return parsed;
}

const CLIP_TIME_EPSILON = 1e-6;

const KNOWN_INTERPOLATIONS = new Set<THREE.InterpolationModes>([
  THREE.InterpolateDiscrete,
  THREE.InterpolateLinear,
  THREE.InterpolateSmooth,
]);

interface TrackSampling {
  interpolant: THREE.Interpolant;
  values: ArrayLike<number>;
  valueSize: number;
  isCubicSpline: boolean;
}

function prepareTrackSampling(track: THREE.KeyframeTrack): TrackSampling {
  const rawValueSize = track.getValueSize();
  const interpolation = track.getInterpolation();
  const isCubicSpline =
    rawValueSize >= 3 &&
    rawValueSize % 3 === 0 &&
    (!KNOWN_INTERPOLATIONS.has(interpolation) ||
      (track instanceof THREE.VectorKeyframeTrack && rawValueSize === 9) ||
      (track instanceof THREE.QuaternionKeyframeTrack && rawValueSize === 12));

  if (isCubicSpline) {
    const keySize = rawValueSize / 3;
    const keyCount = track.times.length;
    const keyValues = new Float32Array(keyCount * keySize);
    for (let i = 0; i < keyCount; i++) {
      const srcOffset = i * rawValueSize + keySize;
      const dstOffset = i * keySize;
      for (let j = 0; j < keySize; j++) {
        keyValues[dstOffset + j] = track.values[srcOffset + j];
      }
    }
    const resultBuffer = new Float32Array(keySize);
    const interpolant = track instanceof THREE.QuaternionKeyframeTrack
      ? new THREE.QuaternionLinearInterpolant(track.times, keyValues, keySize, resultBuffer)
      : new THREE.LinearInterpolant(track.times, keyValues, keySize, resultBuffer);
    return { interpolant, values: keyValues, valueSize: keySize, isCubicSpline: true };
  }

  const resultBuffer = new Float32Array(rawValueSize);
  let interpolant: THREE.Interpolant;
  if (interpolation === THREE.InterpolateDiscrete) {
    interpolant = new THREE.DiscreteInterpolant(track.times, track.values, rawValueSize, resultBuffer);
  } else if (track instanceof THREE.QuaternionKeyframeTrack) {
    interpolant = new THREE.QuaternionLinearInterpolant(track.times, track.values, rawValueSize, resultBuffer);
  } else if (interpolation === THREE.InterpolateSmooth) {
    interpolant = new THREE.CubicInterpolant(track.times, track.values, rawValueSize, resultBuffer);
  } else {
    interpolant = new THREE.LinearInterpolant(track.times, track.values, rawValueSize, resultBuffer);
  }
  return { interpolant, values: track.values, valueSize: rawValueSize, isCubicSpline: false };
}

function cloneTrackWithSamples(
  track: THREE.KeyframeTrack,
  times: number[],
  values: number[],
  resetToLinear = false,
): THREE.KeyframeTrack {
  const cloned = track.clone();
  cloned.times = new Float32Array(times);
  cloned.values = new Float32Array(values);
  if (resetToLinear) cloned.setInterpolation(THREE.InterpolateLinear);
  return cloned;
}

export function trimAnimationClip(clip: THREE.AnimationClip, start: number, end: number): THREE.AnimationClip {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return clip;
  const duration = end - start;
  const trimmedTracks = clip.tracks.map(track => {
    const rawValueSize = track.getValueSize();
    if (track.times.length === 0 || !(rawValueSize > 0)) return cloneTrackWithSamples(track, [], []);

    const { interpolant, values: sourceValues, valueSize, isCubicSpline } = prepareTrackSampling(track);
    const times: number[] = [];
    const values: number[] = [];
    const pushSample = (time: number, sample: ArrayLike<number>) => {
      times.push(time);
      for (let i = 0; i < valueSize; i++) values.push(sample[i]);
    };

    pushSample(0, interpolant.evaluate(start));
    for (let i = 0; i < track.times.length; i++) {
      const t = track.times[i];
      if (t > start + CLIP_TIME_EPSILON && t < end - CLIP_TIME_EPSILON) {
        times.push(t - start);
        const offset = i * valueSize;
        for (let j = 0; j < valueSize; j++) values.push(sourceValues[offset + j]);
      }
    }
    pushSample(duration, interpolant.evaluate(end));
    return cloneTrackWithSamples(track, times, values, isCubicSpline);
  });
  return new THREE.AnimationClip(clip.name, duration, trimmedTracks, clip.blendMode);
}

export function warpAnimationClip(
  clip: THREE.AnimationClip,
  sourceContact: number,
  targetContact: number,
  targetDuration: number,
  sourceDuration = clip.duration,
): THREE.AnimationClip {
  if (
    !Number.isFinite(sourceContact) ||
    !Number.isFinite(sourceDuration) ||
    !Number.isFinite(targetContact) ||
    !Number.isFinite(targetDuration) ||
    sourceContact <= 0 ||
    sourceContact >= sourceDuration ||
    targetContact <= 0 ||
    targetContact >= targetDuration
  ) {
    return clip;
  }

  const warpTime = (t: number): number => {
    if (t <= 0) return 0;
    if (t <= sourceContact) return (t / sourceContact) * targetContact;
    if (t < sourceDuration) {
      return targetContact + ((t - sourceContact) / (sourceDuration - sourceContact)) * (targetDuration - targetContact);
    }
    return targetDuration;
  };

  const warpedTracks = clip.tracks.map(track => {
    const rawValueSize = track.getValueSize();
    if (track.times.length === 0 || !(rawValueSize > 0)) return cloneTrackWithSamples(track, [], []);

    const { interpolant, values: sourceValues, valueSize, isCubicSpline } = prepareTrackSampling(track);
    const times: number[] = [];
    const values: number[] = [];
    let insertedContact = false;

    for (let i = 0; i < track.times.length; i++) {
      const t = track.times[i];
      if (!insertedContact && t >= sourceContact - CLIP_TIME_EPSILON) {
        if (Math.abs(t - sourceContact) <= CLIP_TIME_EPSILON) {
          times.push(targetContact);
          const offset = i * valueSize;
          for (let j = 0; j < valueSize; j++) values.push(sourceValues[offset + j]);
          insertedContact = true;
          continue;
        }
        const contactSample = interpolant.evaluate(sourceContact);
        times.push(targetContact);
        for (let j = 0; j < valueSize; j++) values.push(contactSample[j]);
        insertedContact = true;
      }
      times.push(warpTime(t));
      const offset = i * valueSize;
      for (let j = 0; j < valueSize; j++) values.push(sourceValues[offset + j]);
    }

    if (!insertedContact) {
      const contactSample = interpolant.evaluate(sourceContact);
      times.push(targetContact);
      for (let j = 0; j < valueSize; j++) values.push(contactSample[j]);
    }

    return cloneTrackWithSamples(track, times, values, isCubicSpline);
  });

  return new THREE.AnimationClip(clip.name, targetDuration, warpedTracks, clip.blendMode);
}

const retimedClipCache = new WeakMap<THREE.AnimationClip, Map<string, THREE.AnimationClip>>();

export function retimePipelineClip(
  entity: string,
  clip: THREE.AnimationClip,
  timing: PipelineClipTiming | undefined,
  target?: PipelineTargetTiming,
): THREE.AnimationClip {
  if (!timing) return clip;
  const shouldWarp = timing.contact !== undefined && target !== undefined;
  const cacheKey = `${entity}|${clip.name}|${timing.start}|${timing.end}|${timing.contact ?? ''}|${shouldWarp ? `${target.contactTime}|${target.duration}` : ''}`;
  let byTiming = retimedClipCache.get(clip);
  const cached = byTiming?.get(cacheKey);
  if (cached) return cached;

  let retimed = trimAnimationClip(clip, timing.start, timing.end);
  if (shouldWarp && timing.contact !== undefined) {
    retimed = warpAnimationClip(retimed, timing.contact - timing.start, target.contactTime, target.duration, timing.end - timing.start);
  }
  if (!byTiming) {
    byTiming = new Map();
    retimedClipCache.set(clip, byTiming);
  }
  byTiming.set(cacheKey, retimed);
  return retimed;
}
