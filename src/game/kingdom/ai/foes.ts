import { boxCorners, distance, unitFootprint, type Point, type Unit, type World } from '../../core';
import { inMerchantZone } from '../../items';
import { hasUnitFlag, isArmyUnit, isSiegeEngine, isStructureUnit, isTroopDefinition, isWorkerKind } from '../../units';
import { isDefence, isGate, isTower, isWall, takesMen } from '../defences';
import { canHurt } from '../material';
import { pictureOf } from '../sight';
import { troopCap } from '../troops';
import { keepOf, type Think } from './act';

/** What the computer player knows of its enemies: only what `pictureOf` holds, read once a think. */

export interface Foes {
  /** Enemy troops and heroes in sight; those in a Tower are not among them. */
  soldiers: Unit[];
  /** Builders, Carts and Caravans in sight that can be hurt where they are. */
  workers: Unit[];
  /** Buildings in sight or remembered. */
  buildings: Unit[];
  /** How many men are seen on each Tower, gatehouse and wall piece that has any. */
  manned: ReadonlyMap<number, number>;
  seen: ReadonlySet<number>;
}

export function foesOf(t: Think): Foes {
  if (t.foes) return t.foes;
  const { w, p } = t, picture = pictureOf(w, p.id), manned = new Map<number, number>(), foes: Foes = { soldiers: [], workers: [], buildings: [], manned, seen: picture.seen };
  for (const u of picture.units) {
    const owner = w.players[u.team];
    if (!owner || owner.alliance === p.alliance || owner.eliminated) continue;
    if (isStructureUnit(u.kind)) foes.buildings.push(u);
    else if (isArmyUnit(u.kind)) { if (u.garrison === undefined) foes.soldiers.push(u); else manned.set(u.garrison, (manned.get(u.garrison) ?? 0) + 1); }
    else if (isWorkerKind(u.kind) && !inMerchantZone(u, w.map)) foes.workers.push(u);
  }
  return t.foes = foes;
}

/** Fighting strength against troops, in healthy footmen: by the root of health and damage, so that it adds up. Rams and Catapults hurt nobody on the ground. */
export function strength(w: World, units: readonly Unit[]): number {
  const man = w.balance.stats.footman, one = Math.sqrt(man.hp * man.damage / man.cooldown);
  return units.reduce((sum, u) => sum + Math.sqrt(Math.max(0, u.hp) * u.damage / (u.cooldown || 1)) / one * (isSiegeEngine(u.kind) ? w.balance.kingdom.ai.war.siegeWorth : 1), 0);
}
export const near = (units: readonly Unit[], at: Point, reach: number) => units.filter(u => distance(u, at) <= reach);
export const middleOf = (units: readonly Point[]): Point => ({ x: units.reduce((s, u) => s + u.x, 0) / units.length, z: units.reduce((s, u) => s + u.z, 0) / units.length });
/** The place most of them are at: their middle without those who lag far behind. */
export function bodyOf(units: readonly Unit[], reach: number): { at: Point; men: Unit[] } {
  const xs = units.map(u => u.x).sort((a, b) => a - b), zs = units.map(u => u.z).sort((a, b) => a - b), half = Math.floor(units.length / 2);
  const men = near(units, { x: xs[half], z: zs[half] }, reach);
  return men.length ? { at: middleOf(men), men } : { at: middleOf(units), men: [...units] };
}

export const startOf = (w: World, seat: number): Point => w.kingdom!.starts.find(s => s.site === w.map.territories[seat].site)!;
/** The seats it may attack. Who plays, where they started and who is out is told to everybody. */
export const enemySeats = (t: Think) => t.w.players.filter(p => p.controller !== 'closed' && !p.eliminated && p.alliance !== t.p.alliance).map(p => p.id);
/** How far on in the round of the seats this one is from its own. Every seat has another one next, so that a tie never makes one seat, by its number, everybody's enemy. */
export const roundTo = (t: Think, seat: number) => (seat - t.p.id + t.w.players.length) % t.w.players.length;
/** What is known of a seat's town, walls apart. */
export const townOf = (t: Think, seat: number) => foesOf(t).buildings.filter(u => u.team === seat && !isDefence(u));
/** The middle of a seat's town, where its Keep stands: at its start, as everybody knows. */
export const centreOf = (t: Think, seat: number): Point => startOf(t.w, seat);
/** Its Keep, once seen. */
export const keepOfSeat = (t: Think, seat: number) => foesOf(t).buildings.find(u => u.team === seat && hasUnitFlag(u.kind, 'keep'));
const gatesOf = (t: Think, seat: number) => foesOf(t).buildings.filter(u => u.team === seat && isGate(u));
/** A Gate of this seat is known to be forced open: the way in is there for everybody. */
export const forcedOpen = (t: Think, seat: number) => gatesOf(t, seat).some(u => u.forced);
/** The Gate that stands in the way into this town, the one nearest `from`; none when one is forced open already. */
export function shutGate(t: Think, seat: number, from: Point): Unit | undefined {
  if (forcedOpen(t, seat)) return undefined;
  return gatesOf(t, seat).sort((a, b) => distance(a, from) - distance(b, from) || a.id - b.id)[0];
}
/** How many men it knows to be on this building: those in sight, else those seen there when it was last looked at, for a while. */
export function menOn(t: Think, building: Unit): number {
  const { manned, seen } = foesOf(t), last = t.state.garrisons[building.id];
  if (seen.has(building.id)) return manned.get(building.id) ?? 0;
  return last && t.w.time - last.at <= t.w.balance.kingdom.ai.war.forget ? last.men : 0;
}
/** Whether it knows of men on this Gate or on a Tower beside it. */
export function guarded(t: Think, gate: Unit): boolean {
  const beside = t.w.balance.kingdom.ai.war.gateTower;
  return menOn(t, gate) > 0 || foesOf(t).buildings.some(u => u.team === gate.team && isTower(u) && distance(u, gate) <= beside && menOn(t, u) > 0);
}
export const walledIn = (t: Think, seat: number) => foesOf(t).buildings.some(u => u.team === seat && (isWall(u) || isGate(u)));
/**
 * What these men lack to open the ring known round a seat's town: nothing where there is none or one of them can open it. A Catapult
 * opens any ring; without one the way is a Gate, which some can hack (timber) and a Ram forces. With no Gate known only a Catapult will do.
 * A town with a Gate forced open is open.
 */
export function lacks(t: Think, seat: number, men: readonly Unit[]): 'ram' | 'artillery' | undefined {
  if (!walledIn(t, seat) || men.some(u => hasUnitFlag(u.kind, 'artillery'))) return undefined;
  if (forcedOpen(t, seat)) return undefined;
  const gates = gatesOf(t, seat);
  if (!gates.length) return 'artillery';
  return gates.some(gate => men.some(u => canHurt(t.w, u, gate))) ? undefined : 'ram';
}

/** Whether the straight way between two points goes through a known enemy wall or Gate. */
export function behindWall(t: Think, from: Point, to: Point): boolean {
  const length = distance(from, to);
  return foesOf(t).buildings.some(u => {
    if (!isWall(u) && !isGate(u) || u.forced) return false;
    const box = unitFootprint(u)!, reach = Math.max(box.halfWidth, box.halfDepth), yaw = box.yaw ?? 0;
    if (distance(u, from) + distance(u, to) > length + 2 * reach) return false;
    const [a, b, c, d] = boxCorners({ x: u.x, z: u.z, halfWidth: box.halfWidth, halfDepth: box.halfDepth, yaw }), ends = [middleOf([a, d]), middleOf([b, c])];
    const turn = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
    return turn(from, to, ends[0]) * turn(from, to, ends[1]) <= 0 && turn(ends[0], ends[1], from) * turn(ends[0], ends[1], to) <= 0;
  });
}

/** Remembers how strong each enemy was when last looked at; what was seen long ago counts for less and less. */
export function noteFoes(t: Think) {
  const { w, state } = t, { soldiers, buildings, manned, seen } = foesOf(t), fade = w.balance.kingdom.ai.war.forget;
  for (const u of buildings) if (takesMen(u) && seen.has(u.id)) {
    const men = manned.get(u.id) ?? 0;
    if (men) state.garrisons[u.id] = { men, at: w.time };
    else delete state.garrisons[u.id];
  }
  for (const seat of enemySeats(t)) {
    const now = strength(w, soldiers.filter(u => u.team === seat)), known = state.known[seat];
    // Late, a few men met on the way say nothing of the army at home; only a look at his Keep does.
    if (lateWar(t) && now < knownStrength(t, seat) && !buildings.some(u => u.team === seat && hasUnitFlag(u.kind, 'keep') && seen.has(u.id))) continue;
    if (now > 0 && now >= (known ? known.strength * Math.max(0, 1 - (w.time - known.at) / fade) : 0)) state.known[seat] = { strength: now, at: w.time };
  }
  // Workers lost lately: their followers get an escort.
  const alive = new Map(t.own.filter(u => u.producer !== undefined || u.market !== undefined).map(u => [u.id, u]));
  for (const key in state.haulers) {
    const last = state.haulers[key], u = alive.get(Number(key));
    if (!u && (t.own.some(b => b.id === last.from) && keepOf(t))) state.robbed = { at: w.time, from: last.from };
    if (!u) delete state.haulers[key];
  }
  for (const u of alive.values()) state.haulers[u.id] = { from: (u.producer ?? u.market)! };
}
export const knownStrength = (t: Think, seat: number): number => {
  const known = t.state.known[seat], fresh = known ? Math.max(0, 1 - (t.w.time - known.at) / t.w.balance.kingdom.ai.war.forget) : 0;
  // Late in the match one not looked at for long is taken to have a good army, by its own, and not nothing.
  return (known ? known.strength * fresh : 0) + (lateWar(t) ? (1 - fresh) * t.w.balance.kingdom.ai.war.assumed * Math.max(troopCap(t.w), strength(t.w, t.own.filter(u => isTroopDefinition(u.kind)))) : 0);
};
/** From here on it attacks with all it can have, and finishes whoever has lost his army. */
export const lateWar = (t: Think) => t.w.time >= t.w.balance.kingdom.ai.difficulty[t.p.difficulty].attack.late;
