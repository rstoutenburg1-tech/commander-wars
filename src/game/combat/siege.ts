import { TEAMS, distance, enemies, type PendingProjectileHit, type Point, type Unit, type World } from '../core';
import { hasUnitFlag, isStructureUnit, isTroopDefinition, statsFor, unitDefinition } from '../units';
import { sideOfGate } from '../structures';
import { isTower, onGround, stationHeight, targetGap } from '../kingdom';
import { damageUnit, ordinaryAttackModifier } from './combat';

/**
 * Siege engines (#151, ADR 0011): the ram and the catapult. They are troops (trained in waves, ordered with their Regiment)
 * with role flags: `siege` on both, `ram` and `artillery` for what each does. This file holds their rules; the combat step
 * asks it whether a siege engine may target or strike, and hands it artillery shots to launch and resolve.
 *
 * - A ram seeks only Structures (the Keep and gates), strikes them from reach and does nearly nothing to soldiers. It strikes
 *   a gate only while no defender stands at the gate's passage on the ram's side (Balance `tuning.siege.ramPassageClearRadius`).
 * - In Kingdom a ram strikes gates only and is slower (Balance `kingdom.ram`, and its `timbergate` and `stonegate` modifiers).
 * - Artillery fires an arcing shot that lands where its target stood at launch, after a flight that grows with the range, and
 *   hits every enemy whose body reaches into the area there. It cannot fire inside its minimum range, and hits a gate with a
 *   tower harder. It targets only what the existing rules let anyone target: a closed gate hides what lies behind its line.
 * - A Kingdom Catapult (Balance `kingdom.catapult`) sets up before it throws and packs up before it moves (`stepSetUp`), throws
 *   slower and harder, never aims at a troop, hero or worker on the ground, and does them a share of what a stone did before. Men on a
 *   Tower or gatehouse take a share of the stone too (`garrisonShare`), so that the first leaves a full Garrison alive.
 */

/** How long the dust of a siege impact shows, in seconds. Presentation only. */
export const SIEGE_IMPACT_DURATION = 0.6;

export interface ArtillerySpec { minRange: number; area: number; flightTime: number; flightTimePerMetre: number; arcHeightPerMetre: number; launchHeight: number; towerMultiplier: number }

/** The Balance numbers of an artillery kind (by its statsKey), or undefined for anything else. */
export function artillerySpec(w: Pick<World, 'balance'>, kind: string): ArtillerySpec | undefined {
  const definition = unitDefinition(kind);
  if (!definition.flags.artillery) return undefined;
  return (w.balance.tuning.siege.artillery as Record<string, ArtillerySpec>)[definition.statsKey];
}

/** Flight of an artillery shot over `range` metres: its time in the air and the apex of its arc. */
export function siegeShotTiming(spec: ArtillerySpec, range: number) {
  return { flightTime: spec.flightTime + range * spec.flightTimePerMetre, arc: range * spec.arcHeightPerMetre };
}

// Looked up when called: this file and `kingdom/` import each other, and which is loaded first depends on who asks.
const gap: typeof targetGap = (w, from, to) => targetGap(w, from, to);

/** Whether a siege engine may take `target` as its target at all: a ram only Structures (in Kingdom only Gates), artillery nothing inside its minimum range (in Kingdom no troop, hero or worker on the ground). True for anything that is not a siege engine. */
export function siegeTargetable(w: World, engine: Unit, target: Unit) {
  const flags = unitDefinition(engine.kind).flags;
  if (flags.ram) return w.kingdom ? hasUnitFlag(target.kind, 'gate') : isStructureUnit(target.kind);
  if (flags.artillery) return !(w.kingdom && onGround(target)) && gap(w, engine, target) >= (artillerySpec(w, engine.kind)?.minRange ?? 0);
  return true;
}

/** The first enemy soldier or hero standing at a gate's passage on the ram's side of the gate line, if any. Defenders behind the closed gate do not count: the door is between them and the ram. */
export function defenderAtPassage(w: World, ram: Unit, gate: Unit): Unit | undefined {
  return defendersAtPassage(w, ram, gate)[0];
}
function defendersAtPassage(w: World, ram: Unit, gate: Unit): Unit[] {
  const entry = w.gates.find(g => g.id === gate.id);
  if (!entry) return [];
  const radius = w.balance.tuning.siege.ramPassageClearRadius, side = sideOfGate(entry, ram);
  return w.units.filter(u => u.hp > 0 && u.garrison === undefined && (isTroopDefinition(u.kind) || hasUnitFlag(u.kind, 'hero')) && enemies(w, ram.team, u.team)
    && distance(u, gate) <= radius && sideOfGate(entry, u) * side > 0);
}
/**
 * The defenders that keep a ram from its gate this tick, each with the teams of the rams it blocks. The ram's side takes them
 * as preferred targets (like a target priority), so an escort clears the passage instead of hacking at the gate beside them.
 * Only rams within `ramPassageClearRadius` of reach of the gate they are after count.
 */
export function ramBlockers(w: World): Map<number, number[]> {
  const blockers = new Map<number, number[]>(), radius = w.balance.tuning.siege.ramPassageClearRadius;
  for (const ram of w.units) {
    if (ram.hp <= 0 || ram.garrison !== undefined || !hasUnitFlag(ram.kind, 'ram')) continue;
    const gate = w.units.find(u => u.id === (ram.target ?? ram.autoTarget) && u.hp > 0 && !u.forced && hasUnitFlag(u.kind, 'gate'));
    if (!gate || gap(w, ram, gate) > ram.range + radius) continue;
    for (const defender of defendersAtPassage(w, ram, gate)) {
      const teams = blockers.get(defender.id);
      if (!teams) blockers.set(defender.id, [ram.team]); else if (!teams.includes(ram.team)) teams.push(ram.team);
    }
  }
  return blockers;
}

/** Whether a siege engine in reach of `enemy` may strike now: a ram not while a defender holds the gate's passage, artillery not inside its minimum range. */
export function siegeMayStrike(w: World, engine: Unit, enemy: Unit) {
  const flags = unitDefinition(engine.kind).flags;
  if (flags.ram && hasUnitFlag(enemy.kind, 'gate')) return !defenderAtPassage(w, engine, enemy);
  if (flags.artillery) return gap(w, engine, enemy) >= (artillerySpec(w, engine.kind)?.minRange ?? 0);
  return true;
}

/** Whether a Kingdom Catapult is to go somewhere: under a Move or a retreat away from its goal, after a target out of reach (never on Hold), or with nothing to aim at and a way to walk. */
export function wantsToMove(w: World, u: Unit, target: Unit | undefined, reach: number) {
  if (u.order === 'hold') return false;
  const away = distance(u, u.goal) > w.balance.tuning.regiments.movingDestinationThreshold, short = !!target && gap(w, u, target) > reach + 1e-6;
  if (u.order === 'move' || u.order === 'retreat') return away || short;
  return target ? short : away;
}

/**
 * One step of a Kingdom Catapult's setting up and packing up, given the enemy it has chosen. `stay`: it neither moves nor throws this step;
 * `walk`: it is packed and goes its way; `throw`: it is set up and its target is in reach.
 */
export function stepSetUp(w: World, u: Unit, target: Unit | undefined, reach: number, dt: number): 'stay' | 'walk' | 'throw' {
  const rules = w.balance.kingdom.catapult, moving = wantsToMove(w, u, target, reach), aiming = !moving && !!target && gap(w, u, target) <= reach + 1e-6;
  const start = (state: 'setting-up' | 'packing-up', seconds: number) => { u.setUp = state; u.setUpLeft = seconds; return 'stay' as const; };
  if (u.setUp === undefined) return aiming ? start('setting-up', rules.setUp) : 'walk';
  if (u.setUp !== 'packing-up' && moving) return start('packing-up', rules.packUp);
  if (u.setUp !== 'set-up') {
    u.setUpLeft! -= dt;
    if (u.setUpLeft! > 1e-9) return 'stay';
    delete u.setUpLeft;
    if (u.setUp === 'packing-up') { delete u.setUp; return 'stay'; }
    u.setUp = 'set-up';
  }
  return aiming ? 'throw' : 'stay';
}

/**
 * Launches an artillery shot at where `target` stands now. `strength` is the shot's damage before each victim's attack
 * modifier. The `stone` effect carries what a view needs to draw the arc: launch point and height, impact point, flight
 * time, apex and area.
 */
export function launchSiegeShot(w: World, engine: Unit, target: Unit, strength: number) {
  const spec = artillerySpec(w, engine.kind);
  if (!spec) return;
  const impact = { x: target.x, z: target.z }, { flightTime, arc } = siegeShotTiming(spec, distance(engine, impact));
  const projectileId = w.nextProjectileId++;
  w.projectileHits.push({ projectileId, attacker: structuredClone(engine), target: target.id, remaining: flightTime, damage: strength, area: { ...impact, radius: spec.area } });
  w.effects.push({ x: engine.x, z: engine.z, to: impact, color: TEAMS[engine.team]?.color ?? '#ffc872', life: flightTime, duration: flightTime, flightTime, projectileId, radius: 0.5,
    kind: 'stone', source: engine.id, target: target.id, height: spec.launchHeight, toHeight: stationHeight(w, target), arc, area: spec.area });
}

/** The extra a shot does to a gate that has a tower (and to the men in it), from the shooter's artillery numbers. */
function towerFactor(w: World, attacker: Unit, victim: Unit) {
  const spec = artillerySpec(w, attacker.kind);
  if (!spec) return 1;
  const gate = hasUnitFlag(victim.kind, 'gate') ? w.gates.find(g => g.id === victim.id) : victim.garrison !== undefined ? w.gates.find(g => g.id === victim.garrison) : undefined;
  // A Kingdom Tower, or a man on one or on a gatehouse (ADR 0016).
  const tower = w.kingdom && (isTower(victim) || victim.garrison !== undefined);
  return gate?.tower || tower ? spec.towerMultiplier : 1;
}

/** An artillery shot lands: every enemy whose body reaches into the area is hit, each with its own attack modifier. */
export function resolveSiegeImpact(w: World, hit: PendingProjectileHit) {
  const area = hit.area!, attacker = hit.attacker;
  const victims = w.units.filter(u => u.hp > 0 && enemies(w, attacker.team, u.team) && gap(w, area, u) <= area.radius);
  // Kingdom: those on the ground take a share of what a stone did before it was made slower and heavier (`statsFor`).
  const share = w.kingdom ? w.balance.kingdom.catapult.groundShare * w.balance.stats[unitDefinition(attacker.kind).statsKey].damage / statsFor(w, attacker.kind).damage : 1;
  // Kingdom: a Garrison is hit before what it stands on, so that a Tower felled by the same stone does not put its men out of the stone's way.
  if (w.kingdom) victims.sort((a, b) => Number(b.garrison !== undefined) - Number(a.garrison !== undefined));
  const garrisonShare = w.kingdom ? w.balance.kingdom.catapult.garrisonShare : 1;
  for (const victim of victims) if (victim.hp > 0) damageUnit(w, victim, attacker, hit.damage * ordinaryAttackModifier(w, attacker, victim) * towerFactor(w, attacker, victim) * (onGround(victim) ? share : victim.garrison !== undefined ? garrisonShare : 1));
  w.effects.push({ x: area.x, z: area.z, height: 0, life: SIEGE_IMPACT_DURATION, duration: SIEGE_IMPACT_DURATION, radius: area.radius, area: area.radius,
    color: TEAMS[attacker.team]?.color ?? '#ffc872', kind: 'impact', projectileId: hit.projectileId, source: attacker.id, target: hit.target });
}
