import { TEAMS, distance, enemies, type PendingProjectileHit, type Unit, type World } from '../core';
import { unitDefinition } from '../units';
import { canHurt, shotStopped, stationHeight, targetGap } from '../kingdom';
import { damageUnit, ordinaryAttackModifier } from './combat';

export type ProjectileKind = 'arrow' | 'shot' | 'stone' | 'grenade';

export const PROJECTILE_IMPACT_DURATION = 0.18;

/** Flight of a troop's shot. An artillery `stone` (#151) flies for a time that grows with the range: see `siegeShotTiming`. */
export function projectileTiming(kind: ProjectileKind) {
  const flightTime = kind === 'arrow' ? 0.5 : kind === 'stone' ? 1 : 0.3;
  return { flightTime, duration: flightTime };
}

/** A thrown area hit (the Grenadier, ADR 0018): the radius it hurts and how it flies. */
export interface ThrownSpec { area: number; flightTime: number; flightTimePerMetre: number; arcHeightPerMetre: number; launchHeight: number }

/** The Balance numbers of a kind that throws (by its statsKey), or undefined for anything else. */
export function thrownSpec(w: Pick<World, 'balance'>, kind: string): ThrownSpec | undefined {
  const definition = unitDefinition(kind);
  if (!definition.flags.thrown) return undefined;
  return (w.balance.tuning.siege.thrown as Record<string, ThrownSpec>)[definition.statsKey];
}

/**
 * Throws at where `target` stands now. `strength` is the damage before each victim's attack modifier. The `grenade` effect carries what a view
 * needs to draw the arc: launch point and height, impact point, flight time, apex and area.
 */
export function launchThrown(w: World, thrower: Unit, target: Unit, strength: number) {
  const spec = thrownSpec(w, thrower.kind);
  if (!spec) return;
  const impact = { x: target.x, z: target.z }, range = distance(thrower, impact), flightTime = spec.flightTime + range * spec.flightTimePerMetre;
  const projectileId = w.nextProjectileId++;
  const { commitment: _commitment, ...attacker } = thrower;
  w.projectileHits.push({ projectileId, attacker: structuredClone(attacker), target: target.id, remaining: flightTime, damage: strength, area: { ...impact, radius: spec.area } });
  w.effects.push({ x: thrower.x, z: thrower.z, to: impact, color: TEAMS[thrower.team]?.color ?? '#ffc872', life: flightTime, duration: flightTime, flightTime, projectileId, radius: 0.3,
    kind: 'grenade', source: thrower.id, target: target.id, height: stationHeight(w, thrower) + spec.launchHeight, toHeight: stationHeight(w, target), arc: range * spec.arcHeightPerMetre, area: spec.area });
}

/**
 * A thrown hit lands: every enemy whose body reaches into the area is hit, each with its own attack modifier. Friends are not hurt. No wall,
 * Tower or shut Gate between the place it lands and a man lets it through to him. A man of a Garrison is spared his ordinary cover (`damageUnit`).
 */
export function resolveThrownImpact(w: World, hit: PendingProjectileHit) {
  const area = hit.area!, attacker = hit.attacker;
  const victims = w.units.filter(u => u.hp > 0 && enemies(w, attacker.team, u.team) && targetGap(w, area, u) <= area.radius && canHurt(w, attacker, u) && !shotStopped(w, attacker, u, area));
  // A Garrison first, so that a building felled by the same hit does not put its men in the way of it.
  victims.sort((a, b) => Number(b.garrison !== undefined) - Number(a.garrison !== undefined));
  for (const victim of victims) if (victim.hp > 0) damageUnit(w, victim, attacker, hit.damage * ordinaryAttackModifier(w, attacker, victim));
  w.effects.push({ x: area.x, z: area.z, height: 0, life: PROJECTILE_IMPACT_DURATION, duration: PROJECTILE_IMPACT_DURATION, radius: area.radius, area: area.radius,
    color: TEAMS[attacker.team]?.color ?? '#ffc872', kind: 'impact', projectileId: hit.projectileId, source: attacker.id, target: hit.target });
}
