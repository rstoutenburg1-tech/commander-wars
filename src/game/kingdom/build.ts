import {
  allied, boxDistance, boxOnBlockedGround, boxSamples, boxCorners, boxOverlapsPolygon, clearRoute, distance, enemies, footprintReachable, walkGrid, hasBody, placeUnit, spawn, unitFootprint, bodyFits,
  type ActionRefusal, type GroundBox, type Point, type Unit, type WalkGrid, type World,
} from '../core';
import { terrainHeightAt } from '../maps';
import { hasUnitFlag, isBuilderKind, statsFor, unitDefinition } from '../units';
import { buildingDefinition, isFinished, type BuildingDefinition } from './buildings';
import { closesIn } from './closes-in';
import type { KingdomDeposit } from './layout';
import { isJoiner, joinerRefusal, startJoiner } from './gate-tower';
import { isDefence } from './defences';
import { groundInSight, knownUnits } from './knowledge';
import { beginPlan, cancelPlan } from './plan';
import { removeBuilding } from './demolish';
import { jobOf, sendTo } from './work';
import { bareMap, groundMayFit, nearTrees, shareLeft, siteWork, treesAround, treesKnown, treesToFell, type Tree } from './trees';
import type { Shape } from './preview';

/** Placing and cancelling Kingdom buildings (ADR 0016). `buildRefusal` only reads the World. */

const TEXT: Record<string, string> = {
  'not-kingdom': 'Buildings are placed in Kingdom matches only',
  invalid: 'Building needs a building, a ground point and an angle',
  'unknown-building': 'There is no such building',
  'no-builder': 'You have no builder left',
  'have-keep': 'You already have a Keep',
  limit: 'You have as many of those as you may',
  'needs-keep': 'Finish your Keep first',
  'needs-tier': 'Upgrade your Keep first',
  cost: 'Not enough resources',
  'off-map': 'That is off the Map',
  'needs-deposit': 'Place it on a Deposit',
  'deposit-taken': 'That Deposit is taken',
  'needs-woods': 'Place it near trees',
  blocked: 'Rocks or cliffs are in the way',
  uneven: 'The ground is too uneven',
  'units-in-the-way': 'Enemies are in the way',
  'closes-in': 'That would close off part of the Map',
  'too-short': 'A wall must be at least 2 m long',
  'too-long': 'A wall may be at most 120 m long',
  'not-yours': 'That is not a building of yours',
  keep: 'The Keep cannot be demolished',
  unfinished: 'Cancel a building that is not finished',
};
const refusal = (reason: string, message = TEXT[reason]): ActionRefusal => ({ reason, message });
const IN_THE_WAY = { building: 'A building is in the way', rock: TEXT.blocked, merchant: 'Too close to the merchant', deposit: 'A Deposit is in the way' };
/** The `blocked` refusal that says what is in the way, and where. */
export const inTheWay = (what: keyof typeof IN_THE_WAY, at?: Point): ActionRefusal => kingdomRefusal('blocked', IN_THE_WAY[what], at && { x: Math.round(at.x * 1000) / 1000, z: Math.round(at.z * 1000) / 1000 });
/** A refusal of a Kingdom building action; `at` is where the trouble is. */
export function kingdomRefusal(reason: string, message?: string, at?: Point): ActionRefusal {
  return at ? { ...refusal(reason, message), at } : refusal(reason, message);
}

/** The listed own builders, else the one who is free and nearest by `gap`; only when none is free the nearest with a post. */
export function buildersFor(w: World, seat: number, ids: readonly number[] | undefined, gap: (builder: Unit) => number): Unit[] {
  const builders = living(w, seat).filter(u => isBuilderKind(u.kind)), listed = builders.filter(u => ids?.includes(u.id));
  return listed.length ? listed : builders.filter(u => !jobOf(w, u) && !u.plan).sort((a, b) => Number(a.post !== undefined) - Number(b.post !== undefined) || gap(a) - gap(b) || a.id - b.id).slice(0, 1);
}

/** The builders sent to look at a plan's ground: as for a site, else whoever is nearest, so that an unseen place is never answered differently. */
export function lookersFor(w: World, seat: number, ids: readonly number[] | undefined, at: Point): Unit[] {
  const found = buildersFor(w, seat, ids, u => distance(u, at));
  return found.length ? found : living(w, seat).filter(u => isBuilderKind(u.kind)).sort((a, b) => Number(!!a.plan) - Number(!!b.plan) || distance(a, at) - distance(b, at) || a.id - b.id).slice(0, 1);
}

/**
 * What a building costs `seat` now.
 * With no Lumber Mill, standing, being built or planned, no wood comes in, so the wood of one is what the seat has, up to the price.
 */
export function buildingPrice(w: World, seat: number, definition: BuildingDefinition): { gold: number; wood: number; ore: number } {
  const cost = w.balance.kingdom.buildings[definition.id as keyof World['balance']['kingdom']['buildings']].cost, own = living(w, seat);
  const lost = definition.makes === 'wood' && !own.some(u => u.kind === definition.kind || u.plan && !u.plan.from && u.plan.building === definition.id);
  return { gold: cost.gold, wood: lost ? Math.min(cost.wood, Math.max(0, w.players[seat].wood)) : cost.wood, ore: cost.ore };
}

/** `unseen`: nothing the seat knows stands against it, but it has not all the ground in sight. */
interface Site { unseen: boolean; definition: BuildingDefinition; box: GroundBox; deposit?: KingdomDeposit; price: { gold: number; wood: number; ore: number } }

/** Room left round the merchant's zone, in which nothing can be damaged, for builders and attackers to stand. */
const MERCHANT_ROOM = 2;
const living = (w: World, seat: number) => w.units.filter(u => u.team === seat && u.hp > 0);
const stands = (w: World, seat: number, kind: string) => living(w, seat).some(u => u.kind === kind && isFinished(u));
const boxOf = (u: Unit): GroundBox => { const footprint = unitFootprint(u)!; return { x: u.x, z: u.z, halfWidth: footprint.halfWidth, halfDepth: footprint.halfDepth, yaw: footprint.yaw ?? 0 }; };

const TURN = Math.PI / 12;
/**
 * A mine cannot be moved off its Deposit, only turned, so it takes the nearest angle to the asked one (in steps of 15 degrees) at which
 * the ground is free of blocked ground and known buildings. With no such angle it stays as asked and is refused for its reason.
 */
function turnToFit(w: World, seat: number, box: GroundBox, deposit: KingdomDeposit): number {
  const rules = w.balance.kingdom.placement, known = knownUnits(w, seat).filter(u => u.hp > 0 && unitFootprint(u));
  const places = w.kingdom!.deposits.filter(place => place.id !== deposit.id);
  for (let i = 0; i < 24; i++) {
    const yaw = box.yaw + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * TURN, at = { ...box, yaw };
    const wider = (by: number) => ({ ...at, halfWidth: at.halfWidth + by, halfDepth: at.halfDepth + by });
    if (boxOnBlockedGround(wider(rules.margin), w.map) || places.some(place => boxDistance(place, at) === 0)) continue;
    if (!known.some(u => boxOverlapsPolygon(wider(isDefence(u) ? rules.margin : rules.lane), boxCorners(boxOf(u))))) return yaw;
  }
  return box.yaw;
}

/** Where and for how much the building would be placed, or why it cannot be. The first thing a player would want to know comes first. */
function assess(w: World, seat: number, id: unknown, rawPoint: unknown, rawYaw: unknown, shape?: Shape): Site | ActionRefusal {
  if (!w.kingdom) return refusal('not-kingdom');
  const p = rawPoint as { x?: unknown; z?: unknown } | undefined, yaw = rawYaw ?? 0;
  if (typeof id !== 'string' || !p || typeof p !== 'object' || !Number.isFinite(p.x) || !Number.isFinite(p.z) || typeof yaw !== 'number' || !Number.isFinite(yaw)) return refusal('invalid');
  const definition = buildingDefinition(id);
  if (!definition) return refusal('unknown-building');
  const player = w.players[seat], balance = w.balance.kingdom, rules = balance.placement;
  if (!living(w, seat).some(u => isBuilderKind(u.kind))) return refusal('no-builder');
  // Every seat starts with its one Keep and is out when it falls.
  if (definition.unique) return refusal('have-keep');
  if (!living(w, seat).some(u => hasUnitFlag(u.kind, 'keep') && isFinished(u))) return refusal('needs-keep');
  const needed = definition.needs ? buildingDefinition(definition.needs)! : undefined;
  if (needed && !stands(w, seat, needed.kind)) return refusal(`needs-${needed.id}`, `Needs a finished ${unitDefinition(needed.kind).hud.name}`);
  if (definition.limit && living(w, seat).filter(u => u.kind === definition.kind).length >= definition.limit)
    return refusal('limit', `You may have at most ${definition.limit} ${unitDefinition(definition.kind).hud.name}s`);
  if (definition.tier && player.tier < definition.tier) return refusal('needs-tier', `Needs a Tier ${definition.tier} Keep`);
  const price = buildingPrice(w, seat, definition);
  if (player.gold < price.gold || player.wood < price.wood || player.ore < price.ore) return refusal('cost', `Need ${price.gold} gold, ${price.wood} wood and ${price.ore} ore`);

  const footprint = unitDefinition(definition.kind).footprint!;
  const box: GroundBox = { x: p.x as number, z: p.z as number, halfWidth: footprint.halfWidth, halfDepth: footprint.halfDepth, yaw };
  if (Math.abs(box.x) > w.map.size.half || Math.abs(box.z) > w.map.size.half) return refusal('off-map');
  let deposit: KingdomDeposit | undefined;
  if (definition.deposit) {
    const near = w.kingdom.deposits.filter(d => d.resource === definition.deposit && distance(d, box) <= rules.depositSnap).sort((a, b) => distance(a, box) - distance(b, box));
    if (!near.length) return refusal('needs-deposit');
    const taken = knownUnits(w, seat);
    deposit = near.find(d => !taken.some(u => u.hp > 0 && u.deposit === d.id));
    if (!deposit) return refusal('deposit-taken');
    box.x = deposit.x; box.z = deposit.z;
    box.yaw = turnToFit(w, seat, box, deposit);
  }
  // A mill on known trees helps itself to the nearest pose that fits.
  const pose = definition.woods && treesKnown(w) ? millPose(w, seat, definition, box) : box;
  const placed = 'reason' in pose ? box : pose;
  if (shape) Object.assign(shape, { boxes: [{ ...placed, kind: definition.kind }], price });
  const why = 'reason' in pose ? pose : siteRefusal(w, seat, definition, placed, deposit);
  if (why) return why;
  return { unseen: !groundInSight(w, seat, placed, rules.margin), definition, box: placed, deposit, price };
}

/** Why the ground of `box` will not do for this building, or null. */
function siteRefusal(w: World, seat: number, definition: BuildingDefinition, box: GroundBox, deposit?: KingdomDeposit, seen: Seen = {}): ActionRefusal | null {
  const rules = w.balance.kingdom.placement;
  if (boxCorners(box).some(c => Math.abs(c.x) > w.map.size.half || Math.abs(c.z) > w.map.size.half)) return refusal('off-map');
  if (!nearTrees(w, seat, definition, box)) return refusal('needs-woods');

  // Kingdom, fog of war: everything read of other Units is what the seat knows, so that no answer tells of anything hidden.
  const known = knownUnits(w, seat);
  const merchant = w.map.merchant;
  if (boxDistance(merchant, box) < merchant.radius + MERCHANT_ROOM) return inTheWay('merchant', merchant);
  // No building covers a Deposit, but for the mine or quarry on its own.
  const covered = w.kingdom!.deposits.find(place => place.id !== deposit?.id && boxDistance(place, box) === 0);
  if (covered) return inTheWay('deposit', covered);

  const grown = { ...box, halfWidth: box.halfWidth + rules.margin, halfDepth: box.halfDepth + rules.margin };
  // Between two buildings there is a lane in which two Carts can pass; walls and what stands in them may come closer.
  const lane = { ...box, halfWidth: box.halfWidth + rules.lane, halfDepth: box.halfDepth + rules.lane };
  const other = known.find(u => u.hp > 0 && unitFootprint(u) && boxOverlapsPolygon(isDefence(u) ? grown : lane, boxCorners(boxOf(u))));
  if (other) return inTheWay('building', other);
  // The trees it stands on are felled.
  if (!seen.clear && boxOnBlockedGround(grown, bareMap(w))) return inTheWay('rock');
  if (w.map.terrain?.heights) {
    let low = Infinity, high = -Infinity;
    for (const at of boxSamples(box, 1)) { const height = terrainHeightAt(w.map, at.x, at.z); low = Math.min(low, height); high = Math.max(high, height); }
    if (high - low > rules.unevenLimit) return refusal('uneven');
  }
  if (known.some(u => hasBody(u) && enemies(w, seat, u.team) && boxDistance(u, box) < statsFor(w, u.kind).radius)) return refusal('units-in-the-way');
  const { starts, deposits, woods } = w.kingdom!;
  const targets = [...starts, ...deposits, ...woods, ...living(w, seat).filter(u => isBuilderKind(u.kind))];
  // The whole grid of what the seat knows is worked out only when the ground close by does not tell.
  const grid = () => seen.grid ??= walkGrid(w.map, w.structures, known);
  if (closesIn(w, box, targets, known, grid)) return refusal('closes-in');
  const felled = treesToFell(w, seat, [box])[0];
  // A mill among trees may stand in a clearing nobody gets to, whether it fells any or not.
  return felled.length || definition.woods && treesKnown(w) ? outOfReach(w, box, felled, grid) : null;
}

/** Why a building among trees that go, `felled`, would be one that nobody could get to, or null. */
export const outOfReach = (w: World, box: GroundBox, felled: readonly Tree[], grid: () => WalkGrid): ActionRefusal | null =>
  !footprintReachable(box, felled, bareMap(w), grid()) ? refusal('closes-in', 'Nobody could get to it there') : null;

/** Why the ground at `box` will not do for a building of this kind, whatever it costs and whatever else it needs, or null. */
export const groundRefusal = (w: World, seat: number, definition: BuildingDefinition, box: GroundBox): ActionRefusal | null => siteRefusal(w, seat, definition, box);

/** What one answer need not work out twice: the walk grid, and that the ground of the box has been tested. */
interface Seen { grid?: WalkGrid; clear?: boolean }

/** Positions round the asked one, nearest first, a metre apart. */
function around(reach: number): Point[] {
  const out: Point[] = [];
  for (let x = -Math.floor(reach); x <= reach; x++) for (let z = -Math.floor(reach); z <= reach; z++) if (Math.hypot(x, z) <= reach) out.push({ x, z });
  return out.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z) || a.x - b.x || a.z - b.z);
}
/** The angles tried, the asked one first; a square looks the same a quarter on. */
const TURNS = [0, 1, -1, 2, -2, 3];
/** At most so many poses that pass the quick look are put to the full tests, so that a preview stays quick. */
const MILL_TRIES = 4;

/**
 * Where a mill asked for at `asked` stands: there if it fits, else the nearest pose within `millSnap` that does, at any angle in
 * steps of 15 degrees. With none, the reason the asked pose is refused.
 */
function millPose(w: World, seat: number, definition: BuildingDefinition, asked: GroundBox): GroundBox | ActionRefusal {
  const seen: Seen = {}, first = siteRefusal(w, seat, definition, asked, undefined, seen);
  if (!first) return asked;
  seen.clear = true;
  const rules = w.balance.kingdom.placement, diagonal = Math.hypot(asked.halfWidth, asked.halfDepth);
  const near = treesAround(w, asked, rules.millSnap + rules.treesReach + diagonal);
  const woods = w.map.source === 'authored' ? [] : w.kingdom!.woods.filter(place => distance(place, asked) <= rules.millSnap + rules.woodsReach + diagonal);
  if (near.length < rules.treesNeeded && !woods.length) return first;
  const turns = asked.halfWidth === asked.halfDepth ? TURNS : [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6];
  const known = knownUnits(w, seat), merchant = w.map.merchant;
  const others = known.filter(u => u.hp > 0 && unitFootprint(u) && distance(u, asked) < 60).map(u => ({ corners: boxCorners(boxOf(u)), room: isDefence(u) ? rules.margin : rules.lane }));
  const foes = known.filter(u => hasBody(u) && enemies(w, seat, u.team) && distance(u, asked) < 40);
  let tries = MILL_TRIES;
  for (const offset of around(rules.millSnap)) {
    const at = { x: asked.x + offset.x, z: asked.z + offset.z };
    // No pose here has trees enough when the circle round them all has not.
    let count = 0;
    for (const tree of near) if (distance(tree, at) <= rules.treesReach + diagonal && ++count >= rules.treesNeeded) break;
    if (count < rules.treesNeeded && !woods.some(place => distance(place, at) <= rules.woodsReach + diagonal)) continue;
    for (const turn of turns) {
      if (!turn && !offset.x && !offset.z) continue;
      const box = { ...asked, ...at, yaw: asked.yaw + turn * TURN };
      const wider = (by: number) => ({ ...box, halfWidth: box.halfWidth + by, halfDepth: box.halfDepth + by });
      if (boxDistance(merchant, box) < merchant.radius + MERCHANT_ROOM || w.kingdom!.deposits.some(place => boxDistance(place, box) === 0)) continue;
      if (others.some(o => boxOverlapsPolygon(wider(o.room), o.corners)) || !groundMayFit(w, box) || foes.some(u => boxDistance(u, box) < statsFor(w, u.kind).radius)) continue;
      // The raster looks a metre apart; the true test of the ground is asked before a try is spent.
      if (boxOnBlockedGround(wider(rules.margin), bareMap(w))) continue;
      if (!siteRefusal(w, seat, definition, box, undefined, seen)) return box;
      if (!--tries) return first;
    }
  }
  return first;
}

/** Why this building cannot be placed here by `seat`, or null when it can, at once or once its ground has been looked at. */
export function buildRefusal(w: World, seat: number, buildingId: unknown, point: unknown, yaw?: unknown, material?: unknown, shape?: Shape): ActionRefusal | null {
  if (isJoiner(buildingId)) return joinerRefusal(w, seat, buildingId, point, yaw, material, shape);
  const found = assess(w, seat, buildingId, point, yaw, shape);
  if (shape && !('reason' in found)) shape.unseen = found.unseen;
  return 'reason' in found ? found : null;
}

/**
 * Places the building as an unfinished site and takes its price. A mine or quarry goes onto its Deposit's point, turned to fit. The seat's and
 * its allies' bodies inside are put on free ground, and the listed builders (else the nearest free one) get it as their job.
 * On ground not all in sight it is planned instead (plan.ts) and nothing is taken; `looked` is the plan being carried out.
 */
export function startBuild(w: World, seat: number, buildingId: string, point: Point, yaw?: number, ids?: readonly number[], material?: unknown, looked?: boolean): boolean {
  if (isJoiner(buildingId)) return startJoiner(w, seat, buildingId, point, yaw, material, ids, looked);
  const found = assess(w, seat, buildingId, point, yaw);
  if ('reason' in found) return false;
  const { definition, box, deposit, price } = found, balance = w.balance.kingdom, player = w.players[seat];
  if (found.unseen && !looked) {
    beginPlan(w, lookersFor(w, seat, ids, box), { building: definition.id, point: { x: box.x, z: box.z }, yaw: box.yaw }, ids);
    return true;
  }
  player.gold -= price.gold; player.wood -= price.wood; player.ore -= price.ore;
  const [trees] = treesToFell(w, seat, [box]);
  const inside = w.units.filter(u => hasBody(u) && boxDistance(u, box) < statsFor(w, u.kind).radius);
  const building = spawn(w, seat, definition.kind, { x: box.x, z: box.z }, -1);
  building.footprint = { halfWidth: box.halfWidth, halfDepth: box.halfDepth, yaw: box.yaw };
  building.facing = box.yaw;
  building.build = { done: 0, ...siteWork(w, balance.buildings[definition.id as keyof typeof balance.buildings].work, trees), paid: price };
  if (deposit) building.deposit = deposit.id;
  if (definition.regiment !== undefined) building.musterRegiment = definition.regiment;
  building.hp = building.maxHp * balance.unfinishedHealth;
  for (const unit of inside) {
    placeUnit(w, unit, unit);
    clearRoute(unit); unit.commitment = undefined;
    if (!bodyFits(unit.goal, statsFor(w, unit.kind).radius, w.map, w.structures, w.units)) unit.goal = { x: unit.x, z: unit.z };
  }
  for (const worker of buildersFor(w, seat, ids, u => distance(u, building))) sendTo(worker, building, ids, looked);
  return true;
}

/** `cancelBuild` has one coded reason: the match is not a Kingdom one. */
export const cancelRefusal = (w: World): ActionRefusal | null => w.kingdom ? null : refusal('not-kingdom');

/** Removes the seat's own unfinished building and pays back the price times the share not built. Naming a builder ends his plan. */
export function cancelBuild(w: World, seat: number, id: number): boolean {
  if (!w.kingdom) return false;
  const building = w.units.find(u => u.id === id && u.team === seat && u.hp > 0 && u.build);
  if (!building) return cancelPlan(w, seat, id);
  const { paid } = building.build!, player = w.players[seat], left = shareLeft(building.build!);
  player.gold += paid.gold * left; player.wood += paid.wood * left; player.ore += paid.ore * left;
  removeBuilding(w, building);
  return true;
}
