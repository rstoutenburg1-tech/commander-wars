import { clumpRadius } from '../combat';
import { allied, clearRoute, copyPoint, distance, nearestOnBox, projectWalkable, slotGround, type Breach, type Point, type Regiment, type Unit, type World } from '../core';
import { hasUnitFlag, isArmyUnit, isRangedTroopDefinition, isSiegeEngine, isStructureUnit, isTroopDefinition, statsFor, unitDefinition } from '../units';
import { isDefence, isGate } from './defences';
import { inView, knownPiece } from './knowledge';
import { canHurt, materialFactor } from './material';
import { tellSeat } from './notice';
import { regionAt, regionsBeside, sideGround, type Piece, type SideGround } from './side-ground';
import { BARRED, findWayIn, type WayIn } from './way-in';

/**
 * Breaking in (ADR 0016). Troops, or a hero, whose goal the walls shut off are one group for each goal and each side of the walls they stand on, whatever Regiment
 * they are in. Under an Advance or Attack the group picks one building in the way, the first on the cheapest way in (`way-in.ts`), and breaks it (`breachTarget`,
 * read by the combat step); those who cannot hurt it stand behind the others. With no way in, and under every other order, the group waits before what is in the
 * way. Nothing of the order changes: only each man's `goal`, every step, so that all go on when the way is open.
 */

/** Metres off the way out from a wall that a group's middle may be put nearer when the ground there is shut. */
const STEP_NEARER = 1.5;
/** Metres the place where a group stands must move for its men to be given new places. */
const MOVED = 2;
/** A piece narrower than the widest body needs is priced as if it were this much stronger: the hole would let few through. */
const NARROW = 4;

interface Group { team: number; side: SideGround; region: number; target?: Unit; to: Point; fight: boolean; tell: boolean; members: Unit[] }
interface Aim { target?: Unit; to: Point; fight: boolean; tell: boolean; key: string; reached: (region: number) => boolean }

const roundKey = (p: Point) => `${p.x.toFixed(1)},${p.z.toFixed(1)}`;
function aimAt(side: SideGround, target: Unit | undefined, to: Point, fight: boolean, tell: boolean, name = target ? `${target.id}` : roundKey(to)): Aim {
  const region = target && isStructureUnit(target.kind) ? undefined : regionAt(side, to);
  return { target, to, fight, tell, key: `${name}|${fight}`, reached: here => region === undefined ? regionsBeside(side, target!).has(here) : here === region };
}
/** Where a Regiment is really going. */
function regimentAim(side: SideGround, r: Regiment, target: Unit | undefined): Aim {
  const order = r.order, own = !!order && order.movement === r.movement;
  const fight = (r.movement === 'advance' || r.movement === 'attack') && !(order?.movement === 'move' || order?.stand);
  if (target) return aimAt(side, target, target, fight, true);
  if (r.movement === 'follow') return aimAt(side, undefined, r.goal, false, true, `follow${r.index}`);
  return aimAt(side, undefined, fight && own && order!.aim && distance(order!.goal, r.goal) <= 1 ? order!.aim : r.goal, fight, true);
}
function loneAim(side: SideGround, u: Unit, target: Unit | undefined): Aim | undefined {
  const fight = u.order === 'attack' || u.order === 'advance' && u.aim?.fight === true;
  if (target && fight) return aimAt(side, target, target, true, true);
  return u.aim && aimAt(side, undefined, u.aim, fight, true);
}

/** Metres of walk it is worth to break a building, for those who are to do it. */
function pricer(w: World, group: Group): (piece: Piece) => number {
  const { members, team, fight } = group, pitch = w.balance.tuning.combat.slotPitch, strength = new Map<string, { engines: number; blows: number[]; shots: number }>();
  let pace = Infinity, widest = 0;
  for (const u of members) { pace = Math.min(pace, u.speed || Infinity); widest = Math.max(widest, statsFor(w, u.kind).radius); }
  return ({ unit: whole, box, gate }) => {
    // Only what is seen or remembered is weighed, as it was seen. A building never seen counts as open ground: whoever walks up to it sees it.
    const unit = knownPiece(w, team, whole);
    if (!unit) return 0.01;
    if (allied(w, team, unit.team) || !fight) return BARRED * (gate && allied(w, team, unit.team) ? 0.5 : 1) + BARRED;
    let sum = strength.get(unit.kind);
    if (!sum) {
      strength.set(unit.kind, sum = { engines: 0, blows: [], shots: 0 });
      for (const u of members) {
        const ranged = isRangedTroopDefinition(u.kind) || hasUnitFlag(u.kind, 'artillery'), factor = materialFactor(w, u, unit);
        if (!factor) continue;
        const table = ranged ? w.balance.attackModifiers.normal : w.balance.attackModifiers.melee;
        const each = (hasUnitFlag(u.kind, 'hero') ? u.meleeDamage : u.damage) * (table[u.kind]?.[unit.kind] ?? 1) * factor / u.cooldown;
        if (isSiegeEngine(u.kind)) sum.engines += each; else if (ranged) sum.shots += each; else sum.blows.push(each);
      }
      sum.blows.sort((a, b) => b - a);
    }
    // No more can strike at once than stand side by side along it.
    const abreast = Math.max(1, Math.floor(2 * box.halfWidth / pitch)), each = sum.engines + sum.shots + sum.blows.slice(0, abreast).reduce((all, blow) => all + blow, 0);
    // With no way through, a Gate is still where they wait: a Ram may come.
    if (each <= 0) return (gate ? 1.5 : 2) * BARRED;
    const narrow = 2 * box.halfWidth < 2 * widest + 1.5 ? NARROW : 1;
    return Math.min(BARRED / 2, 2 + unit.hp / each * pace * narrow);
  };
}

/** Open ground for the group's middle: straight out from what is in the way, else back along the way it came. */
function standBefore(side: SideGround, way: WayIn, region: number, back: number): { stage: Point; out: Point } {
  const { mouth, approach, first } = way, near = nearestOnBox(mouth, first.box), gap = distance(mouth, near) || 1, out = { x: (mouth.x - near.x) / gap, z: (mouth.z - near.z) / gap };
  for (let off = back; off > 0; off -= STEP_NEARER) {
    const at = { x: near.x + out.x * off, z: near.z + out.z * off };
    if (regionAt(side, at) === region) return { stage: at, out };
  }
  return { stage: approach[Math.max(0, approach.length - 1 - Math.round(back))], out };
}

const message = (w: World, team: number, barred: Piece): string => {
  const { unit } = barred, name = unitDefinition(unit.kind).hud.name.toLowerCase();
  if (allied(w, team, unit.team)) return isGate(unit) ? 'Your troops wait at a locked Gate' : 'Your troops are shut in or out by your own walls and need a Gate';
  if (!isGate(unit)) return `They cannot get through the ${name} without a Catapult`;
  if (unitDefinition(unit.kind).material === 'stone') return `They cannot get through the ${name} without a Ram or a Catapult`;
  return `They cannot get through the ${name}: arrows and shot do nothing to it`;
};

/** Looks for the way in and says what the group does from now on; the piece it is on stays unless another is clearly better. */
function decide(w: World, group: Group, before: Breach | undefined, current: Unit | undefined): Breach {
  const { side, members, region, team, fight } = group, rules = w.balance.kingdom.siege, price = pricer(w, group), signature = side.grid.signature;
  const middle = { x: members.reduce((sum, u) => sum + u.x, 0) / members.length, z: members.reduce((sum, u) => sum + u.z, 0) / members.length };
  const lead = members.reduce((best, u) => distance(u, middle) < distance(best, middle) ? u : best);
  const way = findWayIn(side, lead, group.to, price), told = before?.told;
  if (!way) return { searched: w.time, signature, wait: true, beyond: 0, told };
  // The first thing in the way has never been seen: walk up to it and look.
  if (!way.barred && !knownPiece(w, team, way.first.unit)) return { searched: w.time, signature, wait: true, beyond: 0, told, mouth: way.mouth, ...standBefore(side, way, region, rules.standBack) };
  if (way.barred) {
    const own = allied(w, team, way.barred.unit.team);
    if (!told && group.tell && (fight || own)) tellSeat(w, team, message(w, team, way.barred));
    return { searched: w.time, signature, wait: true, beyond: 0, told: told || fight || own || undefined, mouth: way.mouth, ...standBefore(side, way, region, rules.standBack + clumpRadius(w, members)) };
  }
  if (current && before?.mouth && way.first.unit !== current) {
    const piece = side.ground.pieces.find(entry => entry.unit === current);
    if (piece && way.cost >= rules.betterWay * (distance(lead, before.mouth) + price(piece) + before.beyond)) return { ...before, searched: w.time, signature, goal: undefined };
  }
  return { searched: w.time, signature, piece: way.first.unit.id, beyond: way.beyond, told, mouth: way.mouth, ...standBefore(side, way, region, rules.standBack + Math.min(rules.standBack, clumpRadius(w, members))) };
}

/** This man's place round where the group stands. */
function placeFor(w: World, group: Group, u: Unit, breach: Breach, reach: number): Point {
  const { side, region } = group, at = (p: Point) => regionAt(side, p) === region;
  const spec = hasUnitFlag(u.kind, 'artillery') ? (w.balance.tuning.siege.artillery as Record<string, { minRange: number }>)[unitDefinition(u.kind).statsKey] : undefined;
  if (spec && breach.piece !== undefined) {
    // Artillery stands off far enough to fire.
    const away = distance(u, breach.mouth!);
    if (away > spec.minRange + 2) return slotGround(w, breach.stage!, u);
    for (let off = spec.minRange + 6; off > spec.minRange; off -= STEP_NEARER) { const p = { x: breach.mouth!.x + breach.out!.x * off, z: breach.mouth!.z + breach.out!.z * off }; if (at(p)) return slotGround(w, p, u); }
  }
  const spot = u.spot && !u.tactical ? u.spot : { x: u.aim?.dx ?? 0, z: u.aim?.dz ?? 0 }, length = Math.hypot(spot.x, spot.z), share = length > reach ? reach / length : 1;
  for (const part of [1, 0.5]) {
    const p = slotGround(w, { x: breach.stage!.x + spot.x * share * part, z: breach.stage!.z + spot.z * share * part }, u);
    if (at(p)) return p;
  }
  return copyPoint(breach.stage!);
}

/** Those who are shut out no longer go where they were ordered. */
function letGo(w: World, u: Unit, r: Regiment | undefined, freed: Set<Regiment>) {
  delete u.breach; clearRoute(u);
  if (!r) { if (u.aim) u.goal = slotGround(w, { x: u.aim.x + u.aim.dx, z: u.aim.z + u.aim.dz }, u); return; }
  const order = r.order;
  if (freed.has(r) || !order?.aim || r.movement !== 'advance' || order.movement !== 'advance' || distance(order.goal, r.goal) > 1) return;
  freed.add(r);
  // The goal was the nearest ground outside when the order was given.
  const goal = projectWalkable(order.aim, w.map, w.structures, w.units, u);
  if (distance(goal, r.goal) > 1) { r.goal = goal; order.goal = copyPoint(goal); }
}

/** Run between the Regiments' goals and the combat step, in a Kingdom match only. */
export function stepBreaches(w: World) {
  const walled = w.units.some(u => u.hp > 0 && isDefence(u)), byId = new Map<number, Unit>(), regiments = new Map<string, Regiment>(), aims = new Map<Regiment, Aim>(), groups = new Map<string, Group>(), freed = new Set<Regiment>();
  if (!walled && !w.units.some(u => u.breach)) return;
  for (const u of w.units) byId.set(u.id, u);
  for (const r of w.regiments) regiments.set(`${r.team}:${r.index}`, r);
  for (const u of w.units) {
    if (u.hp <= 0 || !isArmyUnit(u.kind) || u.garrison !== undefined || !w.players[u.team]) continue;
    const r = isTroopDefinition(u.kind) && !u.tactical ? regiments.get(`${u.team}:${u.regiment}`) : undefined;
    if (u.order === 'hold') { if (!r) delete u.breach; continue; }
    const side = sideGround(w, u.team), region = regionAt(side, u), named = byId.get(u.target ?? -1), target = named && named.hp > 0 && inView(w, u.team, named) ? named : undefined;
    let aim = r ? aims.get(r) : loneAim(side, u, target);
    if (r && !aim) aims.set(r, aim = regimentAim(side, r, target));
    if (!aim) continue;
    if (aim.reached(region)) {
      if (u.breach) letGo(w, u, r, freed);
      // Ordered at a building that is part of a wall: his place is on his own side of it.
      if (aim.target && isDefence(aim.target) && regionAt(side, u.goal) !== region) {
        const box = side.ground.pieces.find(piece => piece.unit === aim!.target)?.box, near = box ? nearestOnBox(u, box) : u, gap = distance(u, near) || 1, back = Math.min(gap, w.balance.kingdom.siege.standBack);
        u.goal = { x: near.x + (u.x - near.x) / gap * back, z: near.z + (u.z - near.z) / gap * back };
      }
      continue;
    }
    const key = `${u.team}|${region}|${aim.key}`, group = groups.get(key);
    if (group) group.members.push(u); else groups.set(key, { team: u.team, side, region, target: aim.target, to: aim.to, fight: aim.fight, tell: aim.tell, members: [u] });
  }
  if (!groups.size) return;
  const { searchSeconds, rethinkSeconds } = w.balance.kingdom.siege;
  /** One search a step, for the group that has waited longest. */
  let next: { group: Group; since: number; before?: Breach; current?: Unit } | undefined;
  for (const group of groups.values()) {
    const before = group.members.reduce<Breach | undefined>((best, u) => u.breach && (!best || u.breach.searched > best.searched) ? u.breach : best, undefined);
    const piece = byId.get(before?.piece ?? -1), current = group.fight && piece && piece.hp > 0 && group.members.some(u => canHurt(w, u, piece)) ? piece : undefined;
    const elapsed = before ? w.time - before.searched : Infinity, changed = !!before && (before.signature !== group.side.grid.signature || before.piece !== undefined && !current);
    if ((elapsed >= rethinkSeconds - 1e-9 || changed && elapsed >= searchSeconds - 1e-9) && (!next || (before?.searched ?? -1) < next.since)) next = { group, since: before?.searched ?? -1, before, current };
    if (before) apply(w, group, before);
  }
  if (next) apply(w, next.group, decide(w, next.group, next.before, next.current));
}

/** Gives every member the group's choice, and his place while he has nobody to fight. */
function apply(w: World, group: Group, breach: Breach) {
  let reach: number | undefined;
  for (const u of group.members) {
    const own = u.breach;
    if (own?.searched !== breach.searched || own.piece !== breach.piece) {
      const keeps = own?.goal && own.stage && breach.stage && distance(own.stage, breach.stage) <= MOVED;
      u.breach = { ...breach, goal: keeps ? own.goal : undefined };
      if (!breach.stage) delete u.breach.goal; else u.breach.goal ??= placeFor(w, group, u, breach, reach ??= clumpRadius(w, group.members));
    }
    if (u.breach!.goal) u.goal = copyPoint(u.breach!.goal);
  }
}

/** The building this unit is to break, while its group has chosen one. */
export function breachTarget(w: World, u: Unit, byId: ReadonlyMap<number, Unit>): Unit | undefined {
  if (u.breach?.piece === undefined || u.order !== 'advance' && u.order !== 'attack') return undefined;
  const piece = byId.get(u.breach.piece);
  return piece && piece.hp > 0 && canHurt(w, u, piece) && regionsBeside(sideGround(w, u.team), piece).has(regionAt(sideGround(w, u.team), u)) ? piece : undefined;
}
