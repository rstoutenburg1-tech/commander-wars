import {
  beginNavigationTick, bodyFits, boxDistance, boxOnBlockedGround, command, connectedOnGround, distance, endNavigationTick, home, roundBox, spawn,
  type ActionRefusal, type ConstructionJob, type GroundBox, type Point, type Unit, type World,
} from '../core';
import { hasUnitDefinition, isBuilderKind, isStructureUnit, isTroopDefinition, makeElite, statsFor, unitDefinition, type Kind } from '../units';
import { buildingBox } from './body';
import { isFinished, kingdomBuildings, type BuildingDefinition } from './buildings';
import { tooHungry } from './food';
import { branchesOf, buildingLevel, refundUpgrade, seatBranch } from './levels';
import { tellSeat } from './notice';
import { troopCap } from './troops';
import { recruitToWork } from './workers';

/**
 * Training (ADR 0016): a player queues troops and builders by hand in each building and pays when ordering. A building trains one
 * at a time; a finished recruit steps out beside it and walks to the Rally Point. `trainRefusal` only reads the World.
 */

/** The most one order may ask for. */
const PER_ORDER = 5;
/** Extra metres out, after the first ring round a building, that a recruit's place is looked for. */
const OUT = [0, 2, 4];

const TEXT: Record<string, string> = {
  'not-kingdom': 'Training is for Kingdom matches only',
  invalid: 'Training needs a building, a kind and a count from 1 to 5',
  'not-yours': 'That is not a building of yours',
  unfinished: 'That building is not finished',
  'cannot-train': 'That is not trained there',
  'needs-tier': 'Upgrade your Keep first',
  cap: 'You have as many troops as you may',
  hungry: 'Your people are hungry: put builders to work on a Farm',
  'queue-full': 'The queue is full',
  cost: 'Not enough resources',
  'no-branch': 'Choose this Branch by upgrading to level 2 first',
  'other-branch': 'You have chosen the other Branch',
  'needs-level': 'Upgrade this building to level 2 first',
  'not-queued': 'There is nothing at that place in the queue',
};
const refusal = (reason: string, message = TEXT[reason]): ActionRefusal => ({ reason, message });

let byKind: Map<string, BuildingDefinition> | undefined;
const definitionOf = (building: Unit) => (byKind ??= new Map(kingdomBuildings().map(entry => [entry.kind as string, entry]))).get(building.kind);
const priceOf = (w: World, kind: Kind) => w.balance.kingdom.training[kind as keyof World['balance']['kingdom']['training']];
const living = (w: World, seat: number) => w.units.filter(u => u.team === seat && u.hp > 0);
interface Price { gold: number; wood: number; ore: number }
const queued = (w: World, seat: number, counts: (kind: string) => boolean) => living(w, seat).reduce((sum, u) => sum + (u.queue?.filter(counts).length ?? 0), 0);

/** True when a Branch of this building type gives `kind` and the kind can be trained: it is defined and has a price. */
const isBranchKind = (w: World, type: string, kind: string): kind is Kind =>
  Object.values(branchesOf(w, type)).some(branch => branch.kind === kind) && hasUnitDefinition(kind) && !!priceOf(w, kind as Kind);

/**
 * True when a man of `kind` who steps out of this building now is elite (ADR 0018): a Branch's kind, in a building of its type at
 * level 3. What was queued before the upgrade steps out after it, and so is elite too.
 */
export function trainsElite(w: World, building: Unit, kind: string): boolean {
  const definition = definitionOf(building);
  return !!definition && buildingLevel(building) >= 3 && isBranchKind(w, definition.id, kind);
}

/** The kind the seat's Branch of this building type gives, once it can be trained; undefined before. */
export function branchKind(w: World, seat: number, type: string): Kind | undefined {
  const chosen = seatBranch(w, seat, type), kind = chosen && branchesOf(w, type)[chosen.branch]?.kind;
  return kind && isBranchKind(w, type, kind) ? kind : undefined;
}

/** Why the seat cannot train a Branch's kind in this building; null when it can. */
function branchKindRefusal(w: World, seat: number, building: Unit, type: string, kind: Kind): ActionRefusal | null {
  const chosen = seatBranch(w, seat, type);
  if (!chosen) return refusal('no-branch');
  if (branchesOf(w, type)[chosen.branch]?.kind !== kind) return refusal('other-branch');
  return buildingLevel(building) < 2 ? refusal('needs-level') : null;
}

/**
 * What the next one of this kind costs `seat`. With no builder, living or queued, nothing is made and none can be paid for later, so the
 * gold of one is what the seat has, up to the price.
 */
export function trainingPrice(w: World, seat: number, kind: Kind): Price {
  const { cost } = priceOf(w, kind), last = isBuilderKind(kind) && !living(w, seat).some(u => isBuilderKind(u.kind)) && !queued(w, seat, isBuilderKind);
  return { gold: last ? Math.min(cost.gold, Math.max(0, w.players[seat].gold)) : cost.gold, wood: cost.wood, ore: cost.ore };
}
/** The price of `count` ordered together: only the first can be cheaper. */
function priceFor(w: World, seat: number, kind: Kind, count: number): Price {
  const next = trainingPrice(w, seat, kind), { cost } = priceOf(w, kind), more = count - 1;
  return { gold: next.gold + cost.gold * more, wood: next.wood + cost.wood * more, ore: next.ore + cost.ore * more };
}

/** The Regiment a troop building's recruits join; undefined for every other building. */
export const musterRegimentOf = (building: Unit): number | undefined => building.musterRegiment ?? definitionOf(building)?.regiment;

const ownBuilding = (w: World, seat: number, id: unknown) => w.units.find(u => u.id === id && u.team === seat && u.hp > 0 && isStructureUnit(u.kind));

function assess(w: World, seat: number, id: unknown, kind: unknown, count: unknown): { building: Unit; kind: Kind; count: number } | ActionRefusal {
  if (!w.kingdom) return refusal('not-kingdom');
  if (!Number.isSafeInteger(id) || typeof kind !== 'string' || !Number.isInteger(count) || (count as number) < 1 || (count as number) > PER_ORDER) return refusal('invalid');
  const n = count as number, building = ownBuilding(w, seat, id);
  if (!building) return refusal('not-yours');
  if (!isFinished(building)) return refusal('unfinished');
  const definition = definitionOf(building), basic = definition?.trains?.find(trained => trained.kind === kind);
  const entry: { kind: Kind; tier?: number } | undefined = basic ?? (definition && isBranchKind(w, definition.id, kind) ? { kind } : undefined);
  if (!entry) return refusal('cannot-train');
  const locked = basic ? null : branchKindRefusal(w, seat, building, definition!.id, entry.kind);
  if (locked) return locked;
  const player = w.players[seat];
  if (entry.tier && player.tier < entry.tier) return refusal('needs-tier', `Needs a Tier ${entry.tier} Keep`);
  if (isBuilderKind(entry.kind)) {
    const most = w.balance.kingdom.troops.builders;
    if (living(w, seat).filter(u => isBuilderKind(u.kind)).length + queued(w, seat, isBuilderKind) + n > most) return refusal('cap', `You may have ${most} builders`);
  } else if (living(w, seat).filter(u => isTroopDefinition(u.kind)).length + queued(w, seat, isTroopDefinition) + n > troopCap(w)) return refusal('cap');
  if (tooHungry(w, seat, entry.kind)) return refusal('hungry');
  if ((building.queue?.length ?? 0) + n > w.balance.kingdom.troops.queue) return refusal('queue-full');
  const cost = priceFor(w, seat, entry.kind, n);
  if (player.gold < cost.gold || player.wood < cost.wood || player.ore < cost.ore) return refusal('cost', `Need ${Math.ceil(cost.gold)} gold, ${cost.wood} wood and ${cost.ore} ore`);
  return { building, kind: entry.kind, count: n };
}

export function trainRefusal(w: World, seat: number, id: unknown, kind: unknown, count: unknown = 1): ActionRefusal | null {
  const found = assess(w, seat, id, kind, count);
  return 'reason' in found ? found : null;
}

const begin = (w: World, building: Unit) => { building.training = { done: 0, total: w.balance.kingdom.training[building.queue![0] as 'footman'].time }; };

/** All or nothing: `count` of `kind` join the building's queue, paid for now. */
export function train(w: World, seat: number, id: unknown, kind: unknown, count: unknown = 1): boolean {
  const found = assess(w, seat, id, kind, count);
  if ('reason' in found) return false;
  const { building } = found, next = trainingPrice(w, seat, found.kind), cost = priceFor(w, seat, found.kind, found.count), player = w.players[seat];
  // Only a seat with no builder queued pays less, and a Keep queues nothing else, so it is the first of the queue.
  if (next.gold < priceOf(w, found.kind).cost.gold) building.cutPrice = next.gold;
  player.gold -= cost.gold; player.wood -= cost.wood; player.ore -= cost.ore;
  const empty = !building.queue?.length;
  building.queue = [...building.queue ?? [], ...Array<Kind>(found.count).fill(found.kind)];
  if (empty) begin(w, building);
  return true;
}

function assessCancel(w: World, seat: number, id: unknown, index: unknown): { building: Unit; index: number } | ActionRefusal {
  if (!w.kingdom) return refusal('not-kingdom');
  const building = ownBuilding(w, seat, id);
  if (!building) return refusal('not-yours');
  if (!Number.isInteger(index) || (index as number) < 0 || (index as number) >= (building.queue?.length ?? 0)) return refusal('not-queued');
  return { building, index: index as number };
}

export function cancelTrainRefusal(w: World, seat: number, id: unknown, index: unknown): ActionRefusal | null {
  const found = assessCancel(w, seat, id, index);
  return 'reason' in found ? found : null;
}

/** `paid`: the gold, when it was less than the price. */
function payBack(w: World, seat: number, kind: Kind, paid?: number) {
  const { cost } = priceOf(w, kind), player = w.players[seat];
  player.gold += paid ?? cost.gold; player.wood += cost.wood; player.ore += cost.ore;
}

/** Drops the first of the queue or a later one; the next begins anew. */
function drop(w: World, building: Unit, index: number) {
  building.queue!.splice(index, 1);
  if (index === 0) { delete building.roomWait; delete building.training; delete building.cutPrice; }
  if (!building.queue!.length) delete building.queue;
  else if (index === 0) begin(w, building);
}

/** Takes one out of the queue, with all that was paid for it back, also the one in work. */
export function cancelTrain(w: World, seat: number, id: unknown, index: unknown): boolean {
  const found = assessCancel(w, seat, id, index);
  if ('reason' in found) return false;
  payBack(w, seat, found.building.queue![found.index], found.index === 0 ? found.building.cutPrice : undefined);
  drop(w, found.building, found.index);
  return true;
}

/** A building taken down by its owner pays back its whole queue and an upgrade under way. One that is destroyed pays nothing: both go with it. */
export function refundQueue(w: World, building: Unit) {
  refundUpgrade(w, building);
  building.queue?.forEach((kind, i) => payBack(w, building.team, kind, i ? undefined : building.cutPrice));
  delete building.queue; delete building.cutPrice; delete building.training; delete building.roomWait;
}

function assessRegiment(w: World, seat: number, id: unknown, index: unknown): { building: Unit; index: number } | ActionRefusal {
  if (!w.kingdom) return refusal('not-kingdom');
  const building = ownBuilding(w, seat, id);
  if (!building) return refusal('not-yours');
  if (definitionOf(building)?.regiment === undefined) return refusal('cannot-train', 'No troops are trained there');
  if (!Number.isInteger(index) || (index as number) < 0 || (index as number) >= w.balance.rules.regimentCount) return refusal('invalid', 'There is no such Regiment');
  return { building, index: index as number };
}

export function buildingRegimentRefusal(w: World, seat: number, id: unknown, index: unknown): ActionRefusal | null {
  const found = assessRegiment(w, seat, id, index);
  return 'reason' in found ? found : null;
}

export function setBuildingRegiment(w: World, seat: number, id: unknown, index: unknown): boolean {
  const found = assessRegiment(w, seat, id, index);
  if ('reason' in found) return false;
  found.building.musterRegiment = found.index;
  return true;
}

/** True when nothing solid lies between the building and `at`: a wall beside the building keeps its recruits on the building's side. */
export function ownSide(w: World, building: Unit, box: GroundBox, at: Point): boolean {
  const others = w.units.flatMap(u => u !== building && u.hp > 0 ? [buildingBox(w, u) ?? []].flat() : []);
  const count = Math.ceil(distance(box, at) / 0.2);
  for (let i = 1; i < count; i++) {
    const p = { x: box.x + (at.x - box.x) * i / count, z: box.z + (at.z - box.z) * i / count };
    if (boxDistance(p, box) === 0) continue;
    if (others.some(other => boxDistance(p, other) === 0) || boxOnBlockedGround({ x: p.x, z: p.z, halfWidth: 0.05, halfDepth: 0.05, yaw: 0 }, w.map)) return false;
  }
  return true;
}

/** Free ground beside a building for a recruit, on the side toward `toward`; undefined while there is none. */
export function exitPoint(w: World, building: Unit, radius: number, toward: Point): Point | undefined {
  const box = buildingBox(w, building)!;
  for (const out of OUT) {
    const round = roundBox(box, radius + w.balance.kingdom.work.standOff + out), spots: Point[] = [];
    for (let s = 0; s < round.length; s += radius) spots.push(round.at(s));
    spots.sort((a, b) => distance(a, toward) - distance(b, toward));
    const open = spots.filter(at => bodyFits(at, radius, w.map, w.structures, w.units) && ownSide(w, building, box, at));
    if (!open.length) continue;
    const clear = open.filter(at => w.units.every(u => u.hp <= 0 || u === building || isStructureUnit(u.kind) || distance(u, at) >= radius + statsFor(w, u.kind).radius));
    return clear.find(at => connectedOnGround(toward, at, w.map, w.structures, w.units)) ?? clear[0] ?? open[0];
  }
  return undefined;
}

/** A place at or near `point` that no other body of the seat stands on or is walking to: recruits come one by one and must not all be sent to one spot. */
function freePlace(w: World, seat: number, point: Point, radius: number, self: Unit): Point {
  const others = living(w, seat).filter(u => u !== self && !isStructureUnit(u.kind));
  const free = (at: Point) => bodyFits(at, radius, w.map, w.structures, w.units) &&
    others.every(u => distance(u.goal, at) >= radius + statsFor(w, u.kind).radius + 0.1);
  if (free(point)) return point;
  for (let ring = 2 * radius + 0.2; ring <= 16; ring += 2 * radius + 0.2) {
    const count = Math.floor(Math.PI * 2 * ring / (2 * radius + 0.2));
    for (let i = 0; i < count; i++) {
      const angle = i / count * Math.PI * 2, at = { x: point.x + Math.cos(angle) * ring, z: point.z + Math.sin(angle) * ring };
      if (free(at) && connectedOnGround(point, at, w.map, w.structures, w.units)) return at;
    }
  }
  return point;
}

/**
 * The finished recruit steps out and is sent off, as a classic recruit is (#180): one of a Regiment with soldiers is sent on his
 * own, so that the Regiment's order stands.
 */
function release(w: World, building: Unit, kind: Kind): boolean {
  const seat = building.team, player = w.players[seat], rally = building.rally ?? player.rally, radius = statsFor(w, kind).radius;
  const at = exitPoint(w, building, radius, rally ?? home(w, seat).heroSpawn);
  if (!at) return false;
  const troop = isTroopDefinition(kind), index = troop ? musterRegimentOf(building)! : -1;
  const unit = spawn(w, seat, kind, at, index), ids = new Set([unit.id]);
  if (trainsElite(w, building, kind)) makeElite(w, unit);
  if (isBuilderKind(kind) && recruitToWork(w, unit)) return true;
  command(w, ids, 'move', freePlace(w, seat, rally ?? home(w, seat).rally, radius, unit), undefined, [], seat);
  return true;
}

function roomFor(w: World, seat: number, kind: Kind): boolean {
  if (isBuilderKind(kind)) return living(w, seat).filter(u => isBuilderKind(u.kind)).length < w.balance.kingdom.troops.builders;
  return living(w, seat).filter(u => isTroopDefinition(u.kind)).length < troopCap(w);
}

export function stepTraining(w: World, dt: number) {
  if (!w.kingdom) return;
  for (const building of w.units.filter(u => u.queue && u.hp > 0 && isFinished(u))) {
    // While it upgrades to the next level it trains nothing (ADR 0018).
    if (building.upgrade && definitionOf(building)?.levels) continue;
    const kind = building.queue![0], job = building.training!;
    // One already begun is finished; the next waits until there is food again.
    if (job.done === 0 && tooHungry(w, building.team, kind)) continue;
    job.done = Math.min(job.total, job.done + dt);
    if (job.done < job.total - 1e-6) continue;
    if (!roomFor(w, building.team, kind)) {
      // Told once for as long as any recruit of the seat waits.
      if (!building.roomWait && !w.units.some(u => u.team === building.team && u.hp > 0 && u.roomWait)) tellSeat(w, building.team, `A ${unitDefinition(kind).hud.name} is ready and waiting for room.`);
      building.roomWait = true;
      continue;
    }
    delete building.roomWait;
    // The walk grid is taken once for all the places tried, not once for each.
    beginNavigationTick(w.map, w.structures, w.units);
    let out: boolean;
    try { out = release(w, building, kind); } finally { endNavigationTick(w.structures); }
    if (out) drop(w, building, 0);
  }
}

export interface TrainingInfo {
  /** The queue, the one in work first; `done` of `total` seconds is the first's. `waiting`: it is finished and there is no room. */
  training?: { queue: { kind: Kind; name: string }[]; done: number; total: number; waiting?: true };
  /** The Regiment (0 based) recruits of this troop building join. */
  joinsRegiment?: number;
  /** Where this building's recruits go: its own Rally Point, for the Keep the seat's. */
  rally?: Point;
  /** The Keep's Tier upgrade, or the building's next level, under way. */
  upgrade?: ConstructionJob;
}
/** What the HUD says about a selected Kingdom building; nothing for any other Unit. */
export function trainingInfo(w: World, unit: Unit): TrainingInfo {
  const definition = w.kingdom && definitionOf(unit);
  if (!definition || !definition.trains) return {};
  const out: TrainingInfo = {}, rally = definition.unique ? w.players[unit.team].rally : unit.rally, regiment = musterRegimentOf(unit);
  if (unit.queue) out.training = { queue: unit.queue.map(kind => ({ kind, name: unitDefinition(kind).hud.name })), ...unit.training!, ...unit.roomWait ? { waiting: true as const } : {} };
  if (regiment !== undefined) out.joinsRegiment = regiment;
  if (rally) out.rally = { x: rally.x, z: rally.z };
  if (unit.upgrade) out.upgrade = { ...unit.upgrade };
  return out;
}

/** True when a finished building of the seat could train this kind now, whatever it costs. */
export const kingdomTrains = (w: World, seat: number, kind: string) => living(w, seat).some(u => {
  const definition = isFinished(u) ? definitionOf(u) : undefined;
  if (!definition) return false;
  return !!definition.trains?.some(entry => entry.kind === kind && (w.players[seat]?.tier ?? 0) >= (entry.tier ?? 1)) ||
    buildingLevel(u) >= 2 && branchKind(w, seat, definition.id) === kind;
});
