import { boxCells, distance, footprintCutsOff, unitFootprint, walkGrid, type GroundBox, type Point, type Unit, type WalkGrid, type World } from '../core';

/** How many cells round a new building another way is looked for, before the whole Map is. */
const ROUNDS = [12, 48];

/**
 * Whether a building here would cut any of `targets` off, by the buildings a seat knows of (`known`): the same answer as `footprintCutsOff`,
 * which needs the whole walk grid of those buildings. Nearly always the open cells round the building still reach each other close by,
 * and then nothing can be cut off; only the ground round the building is needed to see that. `grid`: gets the walk grid of `known`.
 */
export function closesIn(w: World, box: GroundBox, targets: readonly Point[], known: readonly Unit[], grid?: () => WalkGrid): boolean {
  return !ROUNDS.some(round => openRound(w, box, known, round)) && footprintCutsOff(box, targets, w.map, w.structures, known, grid?.());
}

function openRound(w: World, box: GroundBox, known: readonly Unit[], round: number): boolean {
  if (w.structures.length) return false;
  const grid = walkGrid(w.map, w.structures, w.units), { columns, rows, ground } = grid, reach = Math.hypot(box.halfWidth, box.halfDepth) + round * 1.5 + 2;
  const shut = new Set<number>(), lost = new Set<number>();
  for (const unit of known) {
    const footprint = unit.hp > 0 ? unitFootprint(unit) : undefined;
    if (!footprint || distance(unit, box) > reach + Math.hypot(footprint.halfWidth, footprint.halfDepth)) continue;
    // A Gate with an opening is two posts: left to the whole test.
    if (unit.opening) return false;
    boxCells(grid, { x: unit.x, z: unit.z, halfWidth: footprint.halfWidth, halfDepth: footprint.halfDepth, yaw: footprint.yaw ?? 0 }, index => { shut.add(index); });
  }
  const open = (index: number) => !!ground[index] && !shut.has(index);
  let left = columns, right = 0, top = rows, bottom = 0;
  boxCells(grid, box, index => {
    if (!open(index)) return;
    const x = index % columns, z = (index - x) / columns;
    lost.add(index);
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, z); bottom = Math.max(bottom, z);
  });
  left = Math.max(0, left - round); right = Math.min(columns - 1, right + round); top = Math.max(0, top - round); bottom = Math.min(rows - 1, bottom + round);
  const beside = (index: number) => {
    const x = index % columns, z = (index - x) / columns, out: number[] = [];
    if (x > left) out.push(index - 1);
    if (x < right) out.push(index + 1);
    if (z > top) out.push(index - columns);
    if (z < bottom) out.push(index + columns);
    return out.filter(next => open(next) && !lost.has(next));
  };
  const ring = new Set<number>();
  for (const index of lost) for (const next of beside(index)) ring.add(next);
  if (!ring.size) return true;
  const first: number = ring.values().next().value!, seen = new Set([first]), queue = [first];
  let found = 1;
  for (let head = 0; head < queue.length && found < ring.size; head++) for (const next of beside(queue[head])) {
    if (seen.has(next)) continue;
    seen.add(next); queue.push(next);
    if (ring.has(next)) found++;
  }
  return found === ring.size;
}
