import type { Point } from '../core';
import type { MapFortification } from './maps';
import { rotate, swap } from './default-terrain';

const round2 = (value: number) => Math.round(value * 100) / 100;
const BASE = { x: 240, z: 240, half: 65 };
const LANE_WIDTH = 60;
const GATE = { x: 153.6, z: 153.6 };
/** Half the Gate's body, across the lane. */
const GATE_HALF_BODY = 5;
/** Where a gate wall ends, across the lane from its centre line: inside the bluff, which starts at 31 m. */
const GATE_WALL_REACH = 36;

/**
 * Fortification lines of the default Map (the gate walls also block movement, ADR 0004). Built once for the (+,+) corner, Territory 3, with the
 * lane running along the diagonal x = z; the other Territories are exact turns of it, so the four are identical up to
 * rotation. Territory 3 turns into 0, 0 into 1 and 1 into 2.
 */
export function buildDefaultFortifications(): MapFortification[] {
  const edge = BASE.x - BASE.half, far = BASE.x + BASE.half;
  // The lane crosses the base's inner corner; its 60 m width cuts each inner edge at 30 * sqrt(2) along it.
  const mouth = round2(edge + LANE_WIDTH / 2 * Math.SQRT2);
  const gapEnd: Point[] = [{ x: mouth, z: edge }, { x: edge, z: mouth }];
  const baseWall: Point[] = [gapEnd[0], { x: far, z: edge }, { x: far, z: far }, { x: edge, z: far }, gapEnd[1]];
  const baseTowers: Point[] = [...baseWall];
  // Each gate wall leaves an end of the Gate's body and crosses the lane to the foot of its bluff (the +v side first).
  const bodyEnd = (reach: number): Point => ({ x: round2(GATE.x + reach / Math.SQRT2), z: round2(GATE.z - reach / Math.SQRT2) });
  const side: Point[] = [bodyEnd(GATE_HALF_BODY), bodyEnd(GATE_WALL_REACH)];
  const gateWall: Point[][] = [side, side.map(swap)];
  const out: MapFortification[] = [];
  let turn = { baseWall, baseTowers, gateWall };
  for (const territory of [3, 0, 1, 2]) {
    out[territory] = { territory, ...turn };
    turn = { baseWall: turn.baseWall.map(rotate), baseTowers: turn.baseTowers.map(rotate), gateWall: turn.gateWall.map(line => line.map(rotate)) };
  }
  return out;
}
