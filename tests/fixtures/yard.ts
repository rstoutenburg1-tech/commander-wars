import { createWorld, defaultSettings, type Point, type World } from '../../src/game/core';
import { BALANCES } from '../../src/game/balance';
import { kingdomFence, MAPS, registerMap, type MapDefinition, type MerchantYard, type Obstacle, type ObstacleFile } from '../../src/game/maps';
import { lit } from './lit';

/** A yard in one quarter of a crossroads, as the owner drew it: a gate on each road, and a path that goes round the building. */
export const POST: Point = { x: 16, z: -15 };
export const YARD: MerchantYard = {
  outline: [{ x: 4, z: -28 }, { x: 34, z: -28 }, { x: 34, z: -4 }, { x: 4, z: -4 }],
  gates: [{ x: 4, z: -22 }, { x: 12, z: -4 }],
  path: [{ x: 4, z: -22 }, { x: 20, z: -22 }, { x: 23.5, z: -19 }, { x: 23.5, z: -12 }, { x: 20, z: -8.5 }, { x: 13, z: -7.5 }, { x: 12, z: -4 }],
  sellingSpot: { x: 23.5, z: -15.5 },
};
export const yardMap = (): MapDefinition => ({ ...structuredClone(MAPS.default), kingdomMerchant: POST, kingdomYard: YARD });
export const FENCE: Obstacle[] = kingdomFence(yardMap(), BALANCES.default.kingdom.trade);
export const yardFile = (name: string): ObstacleFile => ({ version: 1, map: name, obstacles: [{ id: 'trading-post', shape: 'box', x: MAPS.default.merchant.x, z: MAPS.default.merchant.z, hx: 4, hz: 3, yaw: 0 }, ...FENCE] });
let count = 0;
/** Runs a Kingdom match on the default Map with the yard. */
export function withYard(use: (w: World, name: string) => void, map = yardMap()) {
  const name = `yard-${count++}`, off = registerMap(name, map);
  try { use(lit(createWorld({ ...defaultSettings(), mode: 'kingdom', map: name }, { obstacles: yardFile(name) })), name); } finally { off(); }
}
