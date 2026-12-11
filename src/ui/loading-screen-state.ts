export interface LoadingProgressPart {
  weight: number;
  progress: number;
  failed?: boolean;
}

/** Combines independent load phases into a rounded, monotonic percentage. */
export function aggregateLoadingProgress(parts: readonly LoadingProgressPart[], previousPercent = 0): number {
  const previous = Math.max(0, Math.min(100, Number.isFinite(previousPercent) ? previousPercent : 0));
  const weighted = parts.reduce((sum, part) => {
    if (!Number.isFinite(part.weight) || part.weight <= 0) return sum;
    const fraction = part.failed ? 1 : Math.max(0, Math.min(1, Number.isFinite(part.progress) ? part.progress : 0));
    return { value: sum.value + fraction * part.weight, weight: sum.weight + part.weight };
  }, { value: 0, weight: 0 });
  if (!weighted.weight) return previous;
  return Math.max(previous, Math.min(100, Math.round(weighted.value / weighted.weight * 100)));
}

export function nextLoadingTipIndex(currentIndex: number, tipCount: number): number {
  if (!Number.isInteger(tipCount) || tipCount <= 1) return 0;
  const current = Number.isFinite(currentIndex) ? Math.trunc(currentIndex) : 0;
  const normalized = ((current % tipCount) + tipCount) % tipCount;
  return (normalized + 1) % tipCount;
}
