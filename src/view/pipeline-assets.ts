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

export function pipelineAssetForKind(kind: Kind, assets: Pick<RuntimeAssets, 'pipeline'>): PipelineAsset | undefined {
  const entity = PIPELINE_ASSET_FOR_KIND[kind];
  return entity ? assets.pipeline?.[entity] : undefined;
}
