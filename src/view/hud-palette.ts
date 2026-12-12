/** Health fill thresholds from the UI palette in the art bible. */
export function healthBarColor(healthFraction: number): string {
  const fraction = Number.isFinite(healthFraction) ? Math.max(0, Math.min(1, healthFraction)) : 1;
  if (fraction <= 0.25) return '#C8402E';
  if (fraction <= 0.5) return '#E0A030';
  return '#7BC24F';
}
