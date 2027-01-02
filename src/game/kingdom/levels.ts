import type { ActionRefusal, Unit, World } from '../core';
import { isStructureUnit, unitDefinition } from '../units';
import { buildingDefinition, isFinished, kingdomBuildings, type BuildingDefinition } from './buildings';
import { tellSeat } from './notice';

/**
 * Building levels (ADR 0018): a building whose definition has `levels` is level 1 once built and is upgraded on its own, level N
 * needing Keep Tier N. Prices and times are Balance `kingdom.levels`. While it upgrades it trains nothing (training.ts).
 * Each such building type also has two Branches (Balance `kingdom.branches`), of which a seat takes one for the match: held while a
 * building of the type upgrades to level 2, fixed once one has reached it (`Player.branches`).
 */

const TEXT: Record<string, string> = {
  'not-kingdom': 'Kingdom matches only',
  'not-yours': 'That is not a building of yours',
  'no-levels': 'That building has no levels',
  unfinished: 'That building is not finished',
  busy: 'An upgrade is under way',
  'max-level': 'It is at the highest level',
  damaged: 'Repair it first',
  cost: 'Not enough resources',
  'not-upgrading': 'Nothing is being upgraded there',
  'needs-branch': 'Choose a Branch for this building type',
  'no-such-branch': 'That is not a Branch of this building',
  'other-branch': 'You have chosen the other Branch',
};
const refusal = (reason: string, message = TEXT[reason]): ActionRefusal => ({ reason, message });

const definitionOf = (building: Unit): BuildingDefinition | undefined => kingdomBuildings().find(entry => entry.kind === building.kind);
const ownBuilding = (w: World, seat: number, id: unknown) => w.units.find(u => u.id === id && u.team === seat && u.hp > 0 && isStructureUnit(u.kind));

/** The level of a building that has levels. */
export const buildingLevel = (building: Unit): number => building.level ?? 1;

/** The Branches of a building type, by id, with the kind each gives; none for a type without. */
export const branchesOf = (w: World, type: string): Readonly<Record<string, { kind: string }>> =>
  (w.balance.kingdom.branches as Record<string, Record<string, { kind: string }>>)[type] ?? {};

/** The seat's Branch of a building type, held or fixed; undefined while the choice is open. */
export function seatBranch(w: World, seat: number, type: string): { branch: string; fixed?: true } | undefined {
  const chosen = w.players[seat]?.branches?.[type];
  if (!chosen || chosen.fixed) return chosen;
  const { kind } = buildingDefinition(type)!;
  return w.units.some(u => u.team === seat && u.hp > 0 && u.kind === kind && u.upgrade?.to === 2) ? chosen : undefined;
}

/** Forgets a choice that nothing holds any longer. */
function releaseBranch(w: World, seat: number, type: string) {
  const player = w.players[seat];
  if (!player.branches?.[type] || seatBranch(w, seat, type)) return;
  delete player.branches[type];
  if (!Object.keys(player.branches).length) delete player.branches;
}

/** What the upgrade of this building to level `to` costs and takes; undefined when there is no such level. */
export function levelSpec(w: World, building: Unit, to: number) {
  const definition = definitionOf(building);
  if (!definition?.levels?.[to]) return undefined;
  const levels = w.balance.kingdom.levels[definition.id as keyof World['balance']['kingdom']['levels']];
  return levels[String(to) as keyof typeof levels];
}

/** A Branch named must be one of the type's and not the other one; the first upgrade of a type to level 2 must name one. Asked last. */
function branchRefusal(w: World, seat: number, type: string, to: number, branch: unknown): ActionRefusal | null {
  if (branch !== undefined && (typeof branch !== 'string' || !Object.hasOwn(branchesOf(w, type), branch))) return refusal('no-such-branch');
  const chosen = seatBranch(w, seat, type)?.branch;
  if (chosen) return branch !== undefined && branch !== chosen ? refusal('other-branch') : null;
  return to === 2 && branch === undefined && Object.keys(branchesOf(w, type)).length ? refusal('needs-branch') : null;
}

function assess(w: World, seat: number, id: unknown, branch: unknown): { building: Unit; to: number; type: string } | ActionRefusal {
  if (!w.kingdom) return refusal('not-kingdom');
  const building = ownBuilding(w, seat, id);
  if (!building) return refusal('not-yours');
  if (!definitionOf(building)?.levels) return refusal('no-levels');
  if (!isFinished(building)) return refusal('unfinished');
  if (building.upgrade) return refusal('busy');
  const to = buildingLevel(building) + 1, spec = levelSpec(w, building, to);
  if (!spec) return refusal('max-level');
  if (building.hp < building.maxHp) return refusal('damaged');
  const player = w.players[seat], { cost } = spec;
  if (player.tier < to) return refusal('needs-tier', `Needs a Tier ${to} Keep`);
  if (player.gold < cost.gold || player.wood < cost.wood || player.ore < cost.ore) return refusal('cost', `Need ${cost.gold} gold, ${cost.wood} wood and ${cost.ore} ore`);
  const type = definitionOf(building)!.id;
  return branchRefusal(w, seat, type, to, branch) ?? { building, to, type };
}

export function upgradeRefusal(w: World, seat: number, id: unknown, branch?: unknown): ActionRefusal | null {
  const found = assess(w, seat, id, branch);
  return 'reason' in found ? found : null;
}

/** Orders the next level, paid now; an upgrade to level 2 holds the seat's Branch of the type. */
export function startUpgrade(w: World, seat: number, id: unknown, branch?: unknown): boolean {
  const found = assess(w, seat, id, branch);
  if ('reason' in found) return false;
  const { cost, time } = levelSpec(w, found.building, found.to)!, player = w.players[seat];
  player.gold -= cost.gold; player.wood -= cost.wood; player.ore -= cost.ore;
  // Asked before the upgrade is under way, so that a choice nothing held any longer is written over.
  if (found.to === 2 && typeof branch === 'string' && !seatBranch(w, seat, found.type)) (player.branches ??= {})[found.type] = { branch };
  found.building.upgrade = { to: found.to, remaining: time, total: time };
  return true;
}

/** Takes back the upgrade under way, if any, with all that was paid for it. */
export function refundUpgrade(w: World, building: Unit) {
  // The Keep's Tier upgrade has no level spec.
  const spec = building.upgrade && levelSpec(w, building, building.upgrade.to);
  if (!spec) return;
  const { cost } = spec, player = w.players[building.team];
  player.gold += cost.gold; player.wood += cost.wood; player.ore += cost.ore;
  delete building.upgrade;
  releaseBranch(w, building.team, definitionOf(building)!.id);
}

function assessCancel(w: World, seat: number, id: unknown): Unit | ActionRefusal {
  if (!w.kingdom) return refusal('not-kingdom');
  const building = ownBuilding(w, seat, id);
  if (!building) return refusal('not-yours');
  // The Keep's Tier upgrade is not a level and cannot be taken back.
  return building.upgrade && definitionOf(building)?.levels ? building : refusal('not-upgrading');
}

export function cancelUpgradeRefusal(w: World, seat: number, id: unknown): ActionRefusal | null {
  const found = assessCancel(w, seat, id);
  return 'reason' in found ? found : null;
}

export function cancelUpgrade(w: World, seat: number, id: unknown): boolean {
  const found = assessCancel(w, seat, id);
  if ('reason' in found) return false;
  refundUpgrade(w, found);
  return true;
}

export function stepLevels(w: World, dt: number) {
  if (!w.kingdom) return;
  for (const building of w.units) {
    if (building.hp <= 0 || !isStructureUnit(building.kind) || !isFinished(building) || !definitionOf(building)?.levels) continue;
    // Level 1 from the step it is first found finished.
    building.level ??= 1;
    const job = building.upgrade;
    if (!job) continue;
    job.remaining -= dt;
    if (job.remaining > 1e-6) continue;
    delete building.upgrade;
    building.level = job.to;
    const chosen = w.players[building.team].branches?.[definitionOf(building)!.id];
    if (chosen) chosen.fixed = true;
    tellSeat(w, building.team, `Your ${unitDefinition(building.kind).hud.name} has reached level ${job.to}.`);
  }
  // A building destroyed while it upgraded holds no Branch.
  for (const player of w.players) for (const type of Object.keys(player.branches ?? {})) releaseBranch(w, player.id, type);
}
