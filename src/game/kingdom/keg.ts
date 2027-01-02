import { kill } from '../combat';
import {
  TEAMS, allied, bodyFits, boxDistance, clearRoute, connectedOnGround, copyPoint, distance, enemies, localPlayer, rejoinRegiment,
  type ActionRefusal, type GroundBox, type Point, type Unit, type World,
} from '../core';
import { equipmentBonuses, inMerchantZone } from '../items';
import { leaveTower } from '../structures';
import { eliteSpec, hasUnitFlag, isSiegeEngine, isStructureUnit, isTroopDefinition, statsFor, unitDefinition } from '../units';
import { buildingBox } from './body';
import { isFinished } from './buildings';
import { isGate } from './defences';
import { orderTarget } from './knowledge';
import { tellSeat } from './notice';
import { revealAttacker } from './sight';
import { standPlace } from './work';

/**
 * The Powder keg (ADR 0016, "Powder keg"; GLOSSARY). A man of foot fetches it from a Gunsmith, carries it, and sets it at an enemy
 * Gate. The keg is on the man who has it (`Unit.keg`); numbers in Balance `kingdom.keg`.
 */

/** How long the blast shows, in seconds. Presentation only. */
const BLAST_DURATION = 0.9;
/** Metres a man who is setting a keg may be shoved beyond working reach before the setting stops. */
const SHOVED = 1;

/** Who may carry a keg: a troop on foot, not a rider or a siege engine. */
export const isFootTroop = (kind: string) => isTroopDefinition(kind) && !hasUnitFlag(kind, 'mounted') && !isSiegeEngine(kind);

const footOf = (w: World, team: number, regiment: number) => w.units.filter(u => u.team === team && u.hp > 0 && u.regiment === regiment && isFootTroop(u.kind));
const kegIn = (w: World, team: number, regiment: number) => w.units.find(u => u.team === team && u.hp > 0 && u.regiment === regiment && u.keg);
const gunsmiths = (w: World, team: number) => w.units.filter(u => u.team === team && u.hp > 0 && u.kind === 'gunsmith' && isFinished(u));
const nearest = <T extends Point>(to: Point, list: readonly T[]): T | undefined => [...list].sort((a, b) => distance(a, to) - distance(b, to))[0];

const refusal = (reason: string, message: string): ActionRefusal => ({ reason, message });
const NOT_KINGDOM = refusal('not-kingdom', 'Powder kegs are for Kingdom matches only');

/** Why the seat cannot pay for a keg; null when it can. */
export function kegCostRefusal(w: World, seat: number): ActionRefusal | null {
  const player = w.players[seat], { gold, wood, ore } = w.balance.kingdom.keg.price;
  return player.gold < gold || player.wood < wood || player.ore < ore ? refusal('cost', `Need ${gold} gold, ${wood} wood and ${ore} ore`) : null;
}

function assessBuy(w: World, seat: number, building: unknown, unit: unknown): { gunsmith: Unit; men: Unit[] } | ActionRefusal {
  if (!w.kingdom) return NOT_KINGDOM;
  const gunsmith = gunsmiths(w, seat).find(u => u.id === building);
  if (!gunsmith) return refusal('no-gunsmith', 'Powder kegs are bought at a finished Gunsmith of your own');
  const named = w.units.find(u => u.id === unit && u.team === seat && u.hp > 0 && isTroopDefinition(u.kind));
  if (!named) return refusal('no-foot-troops', 'Click one of your troops: his Regiment needs foot troops');
  if (kegIn(w, seat, named.regiment)) return refusal('has-keg', 'That Regiment has a Powder keg already');
  // One of them walks to the Gunsmith, so he must be on the ground.
  const men = footOf(w, seat, named.regiment).filter(u => u.garrison === undefined);
  if (!men.length) return refusal('no-foot-troops', 'That Regiment has no foot troops on the ground to carry a keg');
  return kegCostRefusal(w, seat) ?? { gunsmith, men };
}

export function buyKegRefusal(w: World, seat: number, building: unknown, unit: unknown): ActionRefusal | null {
  const found = assessBuy(w, seat, building, unit);
  return 'reason' in found ? found : null;
}

/** The price is taken at once, and the man of the Regiment nearest the Gunsmith goes for the keg. */
export function buyKeg(w: World, seat: number, building: number, unit: number): boolean {
  const found = assessBuy(w, seat, building, unit);
  if ('reason' in found) return false;
  const player = w.players[seat], { gold, wood, ore } = w.balance.kingdom.keg.price;
  player.gold -= gold; player.wood -= wood; player.ore -= ore;
  nearest(found.gunsmith, found.men)!.keg = 'fetching';
  return true;
}

function assessBlow(w: World, seat: number, regiment: unknown, gate: unknown): { carrier: Unit; gate: Unit } | ActionRefusal {
  if (!w.kingdom) return NOT_KINGDOM;
  const carrier = typeof regiment === 'number' ? kegIn(w, seat, regiment) : undefined;
  if (!carrier) return refusal('no-keg', 'That Regiment has no Powder keg');
  if (carrier.keg !== 'carried') return refusal('no-keg', 'The Powder keg has not been fetched from the Gunsmith yet');
  // Whatever the seat does not know of is answered alike.
  const target = orderTarget(w, seat, gate);
  if (!target) return refusal('not-seen', 'You have not seen that Gate');
  if (!isGate(target) || !enemies(w, seat, target.team)) return refusal('not-a-gate', 'A Powder keg is set at an enemy Gate');
  if (target.forced) return refusal('forced-open', 'That Gate is already forced open');
  return { carrier, gate: target };
}

export function blowGateRefusal(w: World, seat: number, regiment: unknown, gate: unknown): ActionRefusal | null {
  const found = assessBlow(w, seat, regiment, gate);
  return 'reason' in found ? found : null;
}

/** The Regiment's carrier takes the keg to the Gate. Any later order of his ends it. */
export function blowGate(w: World, seat: number, regiment: number, gate: number): boolean {
  const found = assessBlow(w, seat, regiment, gate);
  if ('reason' in found) return false;
  const { carrier } = found;
  delete carrier.kegSetting;
  carrier.kegTarget = found.gate.id;
  takeOnErrand(w, carrier);
  // Where he was bound says nothing about where the Gate is.
  carrier.goal = copyPoint(carrier);
  return true;
}

/** He leaves what he was doing, and the walk of his Regiment. */
function takeOnErrand(w: World, u: Unit) {
  if (u.garrison !== undefined) leaveTower(w, u);
  u.tactical = true; u.order = 'move'; u.target = undefined; u.autoTarget = undefined; u.autoTargetAnchor = undefined; u.reacquireAfter = undefined; u.commitment = undefined;
  delete u.spot; delete u.aim; delete u.breach; delete u.boarding; delete u.lastSeen; delete u.answered;
}

/** Walks him to a place in working reach of the building, `best` when a body fits there. */
function walkTo(w: World, u: Unit, box: GroundBox, others: readonly Point[], best?: Point) {
  takeOnErrand(w, u);
  const radius = statsFor(w, u.kind).radius;
  const usable = (at: Point) => bodyFits(at, radius, w.map, w.structures, w.units) && connectedOnGround(u, at, w.map, w.structures, w.units);
  if (boxDistance(u.goal, box) <= w.balance.kingdom.work.reach && usable(u.goal)) return;
  const place = best && usable(best) ? best : standPlace(w, u, box, others, true);
  if (place) { u.goal = copyPoint(place); clearRoute(u); } else u.goal = copyPoint(u);
}

/** In front of the middle of a Gate's doors, on the side he is on. */
function atDoors(w: World, u: Unit, box: GroundBox): Point {
  const x = Math.sin(box.yaw), z = Math.cos(box.yaw), side = (u.x - box.x) * x + (u.z - box.z) * z < 0 ? -1 : 1;
  const out = box.halfDepth + statsFor(w, u.kind).radius + w.balance.kingdom.work.standOff;
  return { x: box.x + x * side * out, z: box.z + z * side * out };
}

function fetch(w: World, u: Unit) {
  const smiths = gunsmiths(w, u.team), reach = w.balance.kingdom.work.reach;
  if (!smiths.length) {
    const player = w.players[u.team], { gold, wood, ore } = w.balance.kingdom.keg.price;
    player.gold += gold; player.wood += wood; player.ore += ore;
    delete u.keg;
    rejoinRegiment(w, u.team, new Set([u.id]));
    tellSeat(w, u.team, 'Your Gunsmith is gone before the Powder keg was fetched. It is paid back.');
    return;
  }
  const there = smiths.some(smith => boxDistance(u, buildingBox(w, smith)!) <= reach);
  if (there) {
    u.keg = 'carried';
    rejoinRegiment(w, u.team, new Set([u.id]));
    tellSeat(w, u.team, `Regiment ${u.regiment + 1} has its Powder keg.`);
    return;
  }
  // The one he is bound for already, else the nearest.
  const smith = smiths.find(s => boxDistance(u.goal, buildingBox(w, s)!) <= reach) ?? nearest(u, smiths)!;
  walkTo(w, u, buildingBox(w, smith)!, []);
}

/** The setting is over before the blast: the keg stays with him and he goes back to his Regiment. */
function giveUp(w: World, u: Unit) {
  delete u.kegTarget; delete u.kegSetting;
  rejoinRegiment(w, u.team, new Set([u.id]));
}

/** How long this man takes to set it: an elite man who throws is the quicker (ADR 0018). */
const setSeconds = (w: World, u: Unit) => w.balance.kingdom.keg.setSeconds * (u.elite && hasUnitFlag(u.kind, 'thrown') ? eliteSpec(w, u.kind)?.kegSetting ?? 1 : 1);

function set(w: World, u: Unit, dt: number) {
  const known = orderTarget(w, u.team, u.kegTarget);
  if (!known || known.forced) {
    if (known) tellSeat(w, u.team, 'The Gate is forced open already. Your man keeps the Powder keg.');
    giveUp(w, u);
    return;
  }
  const box = buildingBox(w, known)!, reach = w.balance.kingdom.work.reach;
  const gate = w.units.find(t => t.id === known.id && t.hp > 0);
  if (gate && boxDistance(u, box) <= reach + (u.kegSetting ? SHOVED : 0)) {
    u.facing = Math.atan2(gate.x - u.x, gate.z - u.z);
    u.order = 'move'; u.goal = copyPoint(u); clearRoute(u);
    if (!u.kegSetting) { u.kegSetting = { gate: gate.id, left: setSeconds(w, u) }; return; }
    u.kegSetting.left -= dt;
    if (u.kegSetting.left <= 1e-9) blast(w, u, gate);
    return;
  }
  delete u.kegSetting;
  const others = w.units.filter(o => o !== u && o.hp > 0 && o.kegTarget === u.kegTarget).map(o => o.goal);
  walkTo(w, u, box, others, atDoors(w, u, box));
}

/** The keg goes off where its carrier stands: the Gate, and everyone on the ground near it, friends too. Nothing else that is built, and nobody up on a wall. */
function blast(w: World, carrier: Unit, gate: Unit) {
  const rules = w.balance.kingdom.keg, at = copyPoint(carrier);
  delete carrier.keg;
  giveUp(w, carrier);
  w.effects.push({ x: at.x, z: at.z, radius: rules.radius, area: rules.radius, life: BLAST_DURATION, duration: BLAST_DURATION,
    color: TEAMS[carrier.team]?.color ?? '#ffc872', kind: 'keg', source: carrier.id, target: gate.id });
  const spared = (u: Unit) => inMerchantZone(u, w.map) || w.invulnerable && u.team === localPlayer(w);
  const caught = w.units.filter(u => u.hp > 0 && u.garrison === undefined && !isStructureUnit(u.kind) && distance(u, at) <= rules.radius && !spared(u));
  for (const victim of caught) {
    const friend = allied(w, carrier.team, victim.team);
    victim.hp -= rules.damage * (hasUnitFlag(victim.kind, 'hero') ? 1 - equipmentBonuses(w.players[victim.team], w.balance).mitigation : 1);
    if (!friend) { revealAttacker(w, carrier, victim); victim.struck = { by: carrier.id, at: w.time }; }
    if (victim.hp <= 0) kill(w, victim, carrier, friend);
  }
  // A timber Gate is forced by one; a stone Gate loses a share of its full health. One still being built comes down when that leaves it none.
  if (spared(gate)) return;
  gate.hp -= unitDefinition(gate.kind).material === 'timber' ? gate.hp : gate.maxHp * rules.stoneShare;
  gate.damagedAt = w.time;
  revealAttacker(w, carrier, gate);
  if (gate.hp <= 1e-6) kill(w, gate, carrier);
}

/** Once a step, before the Regiments walk: those who fetch a keg, and those who take one to a Gate and set it. */
export function stepKegs(w: World, dt: number) {
  // A client's picture is told where its men are.
  if (!w.kingdom || w.fogged) return;
  for (const u of w.units) {
    if (u.hp <= 0 || !u.keg) continue;
    if (u.keg === 'fetching') fetch(w, u);
    else if (u.kegTarget !== undefined) set(w, u, dt);
  }
}

/** Before the dead are cleared away: a keg whose man has fallen is at once with the nearest man of foot of his Regiment, who goes on to the Gate the dead man was sent to; with none left it is lost. An enemy never gets it. */
export function passKegs(w: World) {
  for (const u of w.units) {
    if (u.hp > 0 || !u.keg) continue;
    const heir = nearest(u, footOf(w, u.team, u.regiment).filter(man => !man.keg));
    if (heir) {
      heir.keg = u.keg;
      // He takes the dead man's errand on, and the seconds start again.
      if (u.keg === 'carried' && u.kegTarget !== undefined) { takeOnErrand(w, heir); heir.kegTarget = u.kegTarget; heir.goal = copyPoint(heir); }
    }
    else tellSeat(w, u.team, `The Powder keg is lost with the last foot soldier of Regiment ${u.regiment + 1}.`);
    delete u.keg; delete u.kegTarget; delete u.kegSetting;
  }
}
