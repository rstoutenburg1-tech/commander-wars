export const ASSET_CLASSES = ['troop', 'hero', 'knight', 'golem', 'structure', 'keep', 'prop', 'ruin'] as const;
export type AssetClass = typeof ASSET_CLASSES[number];
export type QualityTier = 'low' | 'medium' | 'high';
export type LodLevel = 'lod0' | 'lod1' | 'lod2';

const LOD0_BUDGETS: Record<AssetClass, Record<QualityTier, number>> = {
  troop: { low: 1500, medium: 3000, high: 5000 },
  hero: { low: 4000, medium: 6000, high: 10000 },
  knight: { low: 3000, medium: 5000, high: 8000 },
  golem: { low: 5000, medium: 8000, high: 12000 },
  structure: { low: 2000, medium: 4000, high: 8000 },
  keep: { low: 4000, medium: 8000, high: 15000 },
  prop: { low: 500, medium: 1000, high: 1500 },
  ruin: { low: 2000, medium: 4000, high: 8000 },
};

const TIER_RATIOS: Record<QualityTier, [number, number]> = {
  // The Low LOD1 value uses the exact 800 / 1500 troop reference in §8.
  low: [800 / 1500, 0.20],
  medium: [0.40, 400 / 3000],
  high: [0.40, 0.12],
};

export function lod0Budget(assetClass: AssetClass, tier: QualityTier): number {
  const budgets = LOD0_BUDGETS[assetClass];
  return budgets[tier];
}

function floorToFifty(value: number): number {
  return Math.floor((value + 1e-9) / 50) * 50;
}

export function getLodTargets(assetClass: AssetClass, tier: QualityTier): Record<LodLevel, number> {
  const lod0 = lod0Budget(assetClass, tier);
  const [lod1Ratio, lod2Ratio] = TIER_RATIOS[tier];
  return { lod0, lod1: floorToFifty(lod0 * lod1Ratio), lod2: floorToFifty(lod0 * lod2Ratio) };
}

export function textureSizeBudget(tier: QualityTier): number {
  return tier === 'low' ? 512 : 1024;
}

export function textureSizeForLod(tier: QualityTier, level: LodLevel): number {
  const divisor = level === 'lod0' ? 1 : level === 'lod1' ? 2 : 4;
  return Math.max(128, textureSizeBudget(tier) / divisor);
}

export function textureSizeForClassLod(assetClass: AssetClass, tier: QualityTier, level: LodLevel): number {
  const characterEdge = textureSizeForLod(tier, level);
  return assetClass === 'prop' ? Math.max(128, characterEdge / 2) : characterEdge;
}
