export type ProjectileKind = 'arrow' | 'shot';

export const PROJECTILE_IMPACT_DURATION = 0.18;

export function projectileTiming(kind: ProjectileKind) {
  const flightTime = kind === 'arrow' ? 0.5 : 0.3;
  return { flightTime, duration: flightTime };
}
