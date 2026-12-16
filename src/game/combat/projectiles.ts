export type ProjectileKind = 'arrow' | 'shot' | 'stone';

export const PROJECTILE_IMPACT_DURATION = 0.18;

/** Flight of a troop's shot. An artillery `stone` (#151) flies for a time that grows with the range: see `siegeShotTiming`. */
export function projectileTiming(kind: ProjectileKind) {
  const flightTime = kind === 'arrow' ? 0.5 : kind === 'stone' ? 1 : 0.3;
  return { flightTime, duration: flightTime };
}
