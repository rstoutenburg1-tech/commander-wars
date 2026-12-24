import type { Point } from '../../src/game/core';

/** How the men of a test stand when it begins. Only a start: the rules know no formation (ADR 0015). */
export type Start = 'broad' | 'close' | 'deep' | 'loose';
export const STARTS: readonly Start[] = ['broad', 'close', 'deep', 'loose'];
const ROWS = { broad: { files: 8, room: 1.9 }, close: { files: 6, room: 1.55 }, deep: { files: 3, room: 1.7 } };
/** The places of `count` men, the front of them at the origin, looking along `facing`. `loose` is men strewn about, the same way every time. */
export function startPlaces(start: Start, count: number, facing = 0): Point[] {
  return Array.from({ length: count }, (_, i) => {
    let side: number, back: number;
    if (start === 'loose') { const reach = 1.35 * Math.sqrt(i + 0.5), angle = i * 2.399963; side = Math.sin(angle) * reach; back = -1.35 * Math.sqrt(count) + Math.cos(angle) * reach; }
    else { const { files, room } = ROWS[start], across = Math.min(files, count); side = (i % across - (across - 1) / 2) * room; back = -Math.floor(i / across) * room; }
    return { x: side * Math.cos(facing) + back * Math.sin(facing), z: -side * Math.sin(facing) + back * Math.cos(facing) };
  });
}
