import { openCellNear, type Point, type WalkGrid } from '../core';
import { cellMiddle, eachOwner, regionAt, type Piece, type SideGround } from './side-ground';

/**
 * The cheapest way to a point that is shut off, through the buildings in the way (ADR 0016): the walk in metres, and each building at a price in metres. One
 * search over the walk grid. It starts from whichever end is closed in, so that it covers little more than what the walls enclose.
 */
export interface WayIn {
  cost: number;
  /** The first building on the way, open ground in front of it, and the way there from the start. */
  first: Piece; mouth: Point; approach: Point[];
  /** What lies behind the first building, in the same metres. */
  beyond: number;
  /** The first building on the way that has no price: there is no way in without it. */
  barred?: Piece;
}
/** Metres a building costs that cannot be broken: far more than any walk, so that it is on the way only when nothing else is, and the way still says where. */
export const BARRED = 4000;
/** Most cells one search may take up; the way is then looked for again later, from nearer by. */
const MOST_CELLS = 200000;
const DIAGONAL = Math.SQRT2;

interface Scratch { cost: Float64Array; from: Int32Array; stamp: Uint32Array; closed: Uint32Array; run: number }
const scratches = new Map<number, Scratch>();
let heapKeys = new Float64Array(4096), heapCells = new Int32Array(4096), heapSize = 0;
function push(cell: number, key: number) {
  if (heapSize === heapCells.length) { const keys = new Float64Array(heapSize * 2), cells = new Int32Array(heapSize * 2); keys.set(heapKeys); cells.set(heapCells); heapKeys = keys; heapCells = cells; }
  let at = heapSize++;
  while (at > 0) { const up = (at - 1) >> 1; if (heapKeys[up] <= key) break; heapKeys[at] = heapKeys[up]; heapCells[at] = heapCells[up]; at = up; }
  heapKeys[at] = key; heapCells[at] = cell;
}
function pop() {
  const first = heapCells[0], key = heapKeys[--heapSize], cell = heapCells[heapSize];
  let at = 0;
  for (let child = 1; child < heapSize; child = at * 2 + 1) {
    if (child + 1 < heapSize && heapKeys[child + 1] < heapKeys[child]) child++;
    if (heapKeys[child] >= key) break;
    heapKeys[at] = heapKeys[child]; heapCells[at] = heapCells[child]; at = child;
  }
  heapKeys[at] = key; heapCells[at] = cell;
  return first;
}

/** Undefined when only the Map itself is in the way. */
export function findWayIn(side: SideGround, from: Point, to: Point, price: (piece: Piece) => number): WayIn | undefined {
  const { grid, ground } = side, { walkable, columns, rows } = grid, open = grid.ground;
  const cellIn = (p: Point) => openCellNear(grid, p, regionAt(side, p)), start = cellIn(from), goal = cellIn(to);
  if (start === goal) return undefined;
  const backward = !(grid.component[goal] === grid.mainComponent && grid.component[start] !== grid.mainComponent), source = backward ? goal : start, sink = backward ? start : goal;
  let scratch = scratches.get(walkable.length);
  if (!scratch) scratches.set(walkable.length, scratch = { cost: new Float64Array(walkable.length), from: new Int32Array(walkable.length), stamp: new Uint32Array(walkable.length), closed: new Uint32Array(walkable.length), run: 0 });
  const { cost, from: came, stamp, closed } = scratch, run = ++scratch.run;
  const prices = new Map<number, number>(), priceOf = (index: number) => { let p = prices.get(index); if (p === undefined) prices.set(index, p = price(ground.pieces[index])); return p; };
  /** What it costs to go into a shut cell from the one before: each building in it that was not already gone into. */
  const enter = (cell: number, before: number) => {
    let sum = 0, any = false;
    eachOwner(ground, cell, (_piece, index) => {
      any = true;
      let inside = false;
      if (!walkable[before]) eachOwner(ground, before, (_other, other) => { if (other === index) inside = true; });
      if (!inside) sum += priceOf(index);
    });
    return any && open[cell] ? sum : Infinity;
  };
  const sinkX = sink % columns, sinkZ = Math.floor(sink / columns);
  const left = (x: number, z: number) => { const dx = Math.abs(x - sinkX), dz = Math.abs(z - sinkZ); return Math.max(dx, dz) + (DIAGONAL - 1) * Math.min(dx, dz); };
  heapSize = 0;
  cost[source] = 0; stamp[source] = run; came[source] = -1; push(source, 0);
  let taken = 0;
  while (heapSize) {
    const cell = pop();
    if (closed[cell] === run) continue;
    closed[cell] = run;
    if (cell === sink) break;
    if (++taken > MOST_CELLS) return undefined;
    const x = cell % columns, z = (cell - x) / columns, free = walkable[cell] === 1, spent = cost[cell];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz || x + dx < 0 || x + dx >= columns || z + dz < 0 || z + dz >= rows) continue;
      const next = cell + dz * columns + dx;
      if (closed[next] === run) continue;
      let step = dx && dz ? DIAGONAL : 1;
      // Into, through and out of a building it goes straight.
      if (dx && dz && !(free && walkable[next] && walkable[cell + dx] && walkable[cell + dz * columns])) continue;
      if (!walkable[next]) step += enter(next, cell);
      const total = spent + step;
      if (total === Infinity || stamp[next] === run && total >= cost[next]) continue;
      cost[next] = total; stamp[next] = run; came[next] = cell; push(next, total + left(x + dx, z + dz));
    }
  }
  if (closed[sink] !== run) return undefined;
  const way: number[] = [];
  for (let cell = sink; cell !== -1; cell = came[cell]) way.push(cell);
  if (!backward) way.reverse();
  const at = way.findIndex(cell => !walkable[cell]);
  if (at < 1) return undefined;
  let first = -1, barred: Piece | undefined, walked = 0;
  eachOwner(ground, way[at], (_piece, index) => { if (first < 0 || priceOf(index) < priceOf(first)) first = index; });
  for (let i = at; i < way.length && !barred; i++) if (!walkable[way[i]]) eachOwner(ground, way[i], (piece, index) => { if (priceOf(index) >= BARRED) barred ??= piece; });
  for (let i = 1; i < at; i++) { const step = Math.abs(way[i] - way[i - 1]); walked += step === 1 || step === columns ? 1 : DIAGONAL; }
  const middle = (cell: number) => cellMiddle(grid as WalkGrid, cell);
  return { cost: cost[sink], first: ground.pieces[first], mouth: middle(way[at - 1]), approach: way.slice(0, at).map(middle), beyond: cost[sink] - walked - priceOf(first), barred };
}
