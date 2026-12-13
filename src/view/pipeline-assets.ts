import type { Kind } from '../game/units';
import type { PipelineAsset, RuntimeAssets } from './asset-loader';

export const PIPELINE_ASSET_FOR_KIND: Partial<Record<Kind, string>> = {
  footman: 'footman',
};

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
