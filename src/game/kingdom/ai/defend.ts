import { boxDistance, distance, home, unitFootprint, type Point, type Unit } from '../../core';
import { hasUnitFlag, isRangedTroopDefinition, isSiegeEngine, isStructureUnit, isWorkerKind } from '../../units';
import { isFinished } from '../buildings';
import { isDefence, isGate, isTower, isWall, takesMen } from '../defences';
import { act, builders, freeBuilders, keepOf, type Think } from './act';
import { foesOf, knownStrength, lateWar, near, strength } from './foes';
import { armyHero, armyMen, freeHero, homeMen, orderMen } from './groups';

/** The computer player's defence: those at home go and meet what comes near anything of its own, no farther than a set way from the Keep, man its walls and
 * have its forced Gates repaired. */

/** The danger to something of its own that is nearest to something valuable: where, and how strong it is. */
export function findDanger(t: Think): { at: Point; strength: number; id: number; seat: number } | undefined {
  const { w, p } = t, rules = w.balance.kingdom.ai.defend, base = home(w, p.id).base, { soldiers } = foesOf(t);
  const about = near(soldiers, base, rules.reach);
  if (!about.length) return undefined;
  const mine = t.own.filter(u => u.hp > 0 && (isStructureUnit(u.kind) && !isWall(u) || isWorkerKind(u.kind)) && distance(u, base) <= rules.reach + rules.near);
  let worst: Unit | undefined, best = Infinity;
  for (const foe of about) for (const thing of mine) {
    const box = isStructureUnit(thing.kind) ? unitFootprint(thing) : undefined;
    const gap = box ? boxDistance(foe, { x: thing.x, z: thing.z, halfWidth: box.halfWidth, halfDepth: box.halfDepth, yaw: box.yaw ?? 0 }) : distance(foe, thing);
    if (gap > rules.near) continue;
    const value = hasUnitFlag(thing.kind, 'keep') ? rules.value.keep : isWorkerKind(thing.kind) ? rules.value.worker : isDefence(thing) ? rules.value.defence : rules.value.building;
    const score = (gap + rules.near / 2) / value;
    if (score < best) { best = score; worst = foe; }
  }
  if (!worst) return undefined;
  const party = near(soldiers, worst, rules.party);
  return { at: { x: worst.x, z: worst.z }, strength: strength(w, party), id: worst.id, seat: worst.team };
}

/** Whether the Keep itself is attacked by more than those at home can deal with: the only thing an army that is out comes back for. */
export function keepInDanger(t: Think): boolean {
  const { w } = t, rules = w.balance.kingdom.ai.defend, keep = keepOf(t);
  if (!keep) return false;
  const foe = strength(w, near(foesOf(t).soldiers, keep, rules.keepReach));
  return foe > rules.keepForce && foe > strength(w, homeMen(t)) * rules.keepOdds;
}

/** The troops at home, and an army still gathering, meet the danger; true while there is one they are after. */
export function stepDefence(t: Think): boolean {
  const { w, p, state } = t, rules = w.balance.kingdom.ai.defend, at = home(w, p.id), danger = findDanger(t);
  const men = [...homeMen(t).filter(u => !isSiegeEngine(u.kind)), ...state.war.phase === 'gather' ? armyMen(t) : []];
  const out = armyHero(t), hero = !out || state.war.phase === 'gather' ? freeHero(t) : undefined;
  if (!danger) {
    if (!state.danger || w.time - state.danger.at < rules.quiet) return !!state.danger;
    // Nobody is left to fight: home again, or after him, when it was an army and those at home are the stronger now.
    const { most, seat } = state.danger;
    if (most >= rules.army && !w.players[seat].eliminated && strength(w, homeMen(t)) >= most * rules.chaseOdds) {
      state.war.chase = { seat, until: w.time + (lateWar(t) ? rules.finishSeconds : rules.chaseSeconds) };
      // Much of what came he has no more at home.
      if (lateWar(t)) state.known[seat] = { strength: Math.max(0, knownStrength(t, seat) - most / 2), at: w.time };
    }
    delete state.danger;
    if (men.length || hero) orderMen(t, men, hero, 'move', at.rally);
    return false;
  }
  const own = strength(w, [...men, ...hero ? [hero] : []]), close = distance(danger.at, at.base) <= rules.stand;
  // Not out to what is too strong: they wait by the Keep, under its fire, until it comes there.
  const goal = own < danger.strength * rules.odds && !close ? at.rally : danger.at;
  const last = state.danger, moved = !last || distance(last.point, goal) > rules.moved || w.time - last.since > rules.again;
  state.danger = { id: danger.id, point: moved ? { x: goal.x, z: goal.z } : last!.point, at: w.time, since: moved ? w.time : last!.since, seat: danger.seat, most: Math.max(danger.strength, last?.most ?? 0) };
  if (moved && (men.length || hero)) orderMen(t, men, hero, 'advance', goal);
  return true;
}

/** Builders for a Gate of its own that has been forced open, once no enemy is near it. */
export function stepGateRepair(t: Think) {
  const { p } = t, rules = t.w.balance.kingdom.ai.defend;
  if (p.wood + p.gold + p.ore < 1) return;
  for (const gate of t.own) {
    if (gate.hp <= 0 || !gate.forced || near(foesOf(t).soldiers, gate, rules.near).length) continue;
    const at = builders(t).filter(u => u.job === gate.id).length;
    if (at >= rules.menders) continue;
    const builder = freeBuilders(t).filter(u => u.job !== gate.id).sort((a, b) => distance(a, gate) - distance(b, gate) || a.id - b.id)[0];
    if (builder) act(t, { type: 'work', ids: [builder.id], target: gate.id });
  }
}

/** Archers and musketeers for the walls, gatehouses and Towers first, then the stone wall beside a Gate: each walks to his and goes up when he is near. One man a think. */
export function stepTowerMen(t: Think) {
  const { w, state } = t, rules = w.balance.kingdom.ai.defend;
  const gates = t.own.filter(u => u.hp > 0 && isGate(u));
  const towers = t.own.filter(u => u.hp > 0 && takesMen(u) && isFinished(u) && (!isWall(u) || gates.some(gate => distance(u, gate) <= rules.besideGate)));
  if (!towers.length || state.danger) return;
  const inside = (tower: Unit) => t.own.filter(u => u.hp > 0 && u.garrison === tower.id).length, up = t.own.filter(u => u.hp > 0 && u.garrison !== undefined).length;
  if (up >= rules.towerMen) return;
  const shooters = homeMen(t).filter(u => isRangedTroopDefinition(u.kind));
  // Some stay on the ground.
  if (shooters.length <= rules.towerSpare) return;
  // Gatehouses and Towers before the wall; of each the emptiest first, then the one toward the Map's middle.
  const room = (u: Unit) => isWall(u) ? Math.min(rules.perTower, w.balance.kingdom.garrison.wallPlaces) : rules.perTower, rank = (u: Unit) => isTower(u) || isGate(u) ? 0 : 1;
  const tower = towers.filter(u => inside(u) < room(u)).sort((a, b) => rank(a) - rank(b) || inside(a) - inside(b) || distance(a, w.map.arena) - distance(b, w.map.arena) || a.id - b.id)[0];
  if (!tower) return;
  const man = [...shooters].sort((a, b) => distance(a, tower) - distance(b, tower) || a.id - b.id)[0], reach = w.balance.tuning.gates.garrisonDistance;
  if (distance(man, tower) <= reach) { act(t, { type: 'garrison', unit: man.id, tower: tower.id }); return; }
  const base = home(w, t.p.id).base, gap = distance(tower, base) || 1, inward = { x: tower.x + (base.x - tower.x) / gap * 7, z: tower.z + (base.z - tower.z) / gap * 7 };
  if (distance(man.goal, inward) > reach / 2) act(t, { type: 'order', ids: [man.id], order: 'move', point: inward });
}
