import type { Point, Unit, World } from '../core';
import { unitDefinition, type Kind } from '../units';

/**
 * The defences of Kingdom mode (ADR 0016): wall pieces, Gates and Towers, one Unit kind for each role and material. The material and the
 * role flags are on the Unit definition; numbers are in Balance `kingdom` (`walls`, `gates`, `towers`) and health in `stats`.
 */
export type Material = 'timber' | 'stone';
export type DefenceRole = 'wall' | 'gate' | 'tower';
export interface DefenceDefinition { id: DefenceRole; kind: Kind }

const data: readonly DefenceDefinition[] = [
  { id: 'wall', kind: 'timberwall' }, { id: 'wall', kind: 'stonewall' },
  { id: 'gate', kind: 'timbergate' }, { id: 'gate', kind: 'stonegate' },
  { id: 'tower', kind: 'timbertower' }, { id: 'tower', kind: 'stonetower' },
];

export const defenceDefinitions = () => data;
export const isDefenceRole = (id: unknown): id is DefenceRole => data.some(entry => entry.id === id);
export const defenceDefinition = (id: DefenceRole, material: unknown) => data.find(entry => entry.id === id && unitDefinition(entry.kind).material === material);
export const isWall = (u: { kind: string }) => unitDefinition(u.kind).flags.wall === true;
export const isGate = (u: { kind: string }) => unitDefinition(u.kind).flags.gate === true;
export const isTower = (u: { kind: string }) => unitDefinition(u.kind).flags.tower === true;
/** What archers and musketeers can stand on: a Tower, a gatehouse or a stone wall piece, not a timber one. */
export const takesMen = (u: { kind: string }) => isTower(u) || isGate(u) || isWall(u) && unitDefinition(u.kind).material === 'stone';
export const isDefence = (u: { kind: string }) => isWall(u) || isGate(u) || isTower(u);

/** What a full repair of this defence costs and how long it takes; a wall piece costs its length's share of the price per metre. */
export function defenceRepairPrice(w: World, building: Unit) {
  const definition = unitDefinition(building.kind), material = definition.material, rules = w.balance.kingdom, share = rules.work.repairCost;
  if (!material || !isDefence(building)) return undefined;
  if (definition.flags.wall) {
    const { price, work } = rules.walls[material], metres = 2 * building.footprint!.halfWidth;
    return { gold: price.gold * metres * share, wood: price.wood * metres * share, ore: price.ore * metres * share, work };
  }
  const { cost, work } = (definition.flags.gate ? rules.gates : rules.towers)[material];
  return { gold: cost.gold * share, wood: cost.wood * share, ore: cost.ore * share, work };
}

/** Three decimals, as the wire has them, so that a client's walk grid is the server's. */
export const round3 = (n: number) => Math.round(n * 1000) / 1000 + 0;
export const roundPoint = (p: Point): Point => ({ x: round3(p.x), z: round3(p.z) });
