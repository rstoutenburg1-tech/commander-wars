import { distance, type Point } from '../core';

/**
 * Who walks to which place to swing from (ADR 0014 amendment 5). One flood over a fine grid round a fight, started from every free place at once and going
 * between the bodies as they stand, tells each soldier which place is the shortest real walk for him and the way to it. It is run once for a Regiment on its beat
 * and shared by its soldiers. Nothing here is random or remembered.
 */

/** Metres of a grid cell, and cells along a ground tile (ground is asked for a whole tile first, and for its cells only where the tile is not wholly open). */
const CELL = 0.25, TILE = 4;
/** Cost of a step to a side and to a corner; a cost unit is `CELL / SIDE` metres. */
const SIDE = 5, CORNER = 7, UNITS = SIDE / CELL;
/** The longest walk looked for, the most ground a flood covers from side to side, and the metres round its men and places it may use, in metres. */
const LONGEST = 45, WIDEST = 90, MARGIN = 5;
/** Bodies stand against one another: a walk may start from any cell this near its man that no other body covers. */
const START = 0.6;
const NONE = 0x7fffffff;

export interface Walker { x: number; z: number; id: number }
/** A free place to swing from at an enemy; `bias` is the metres of walk it is worth going further for (`-Infinity`: no longer to be had). */
export interface Seat { point: Point; enemy: number; bias: number }
export interface Walk { walker: number; seat: number; points: Point[] }

const shut = new Uint8Array((WIDEST / CELL) ** 2), covers = new Int32Array(shut.length), ground = new Uint8Array(shut.length), leads = new Uint8Array(shut.length), tiles = new Uint8Array((WIDEST / CELL / TILE + 1) ** 2);
const cost = new Int32Array(shut.length), parent = new Int32Array(shut.length), label = new Int32Array(shut.length), foe = new Int32Array(shut.length), again = new Int32Array(shut.length);

// The flood's lists, as chains through typed arrays that are kept from call to call (arrays of arrays were most of a deal's time). An entry is a cell and the entry after it.
let entries = 0, entryCell = new Int32Array(1 << 18), entryNext = new Int32Array(1 << 18);
/** The last cell put in at each cost, taken first. */
let buckets = new Int32Array(1 << 12);
function entry(k: number) {
  if (entries === entryCell.length) {
    const cells = new Int32Array(entries * 2), nexts = new Int32Array(entries * 2);
    cells.set(entryCell); nexts.set(entryNext); entryCell = cells; entryNext = nexts;
  }
  entryCell[entries] = k;
  return entries++;
}

/**
 * Deals `seats` to `walkers`, the shortest walk first; a walker with no way to any free place gets none. `bodies` are all the bodies in the way (a walker is one of them, by id) with the distance
 * a walker's centre keeps from theirs, `apart` the least distance between two places dealt, `open` whether a walker's body, grown by `more` metres, stands wholly on open ground, and `accept` whether this walker may have this place.
 */
export function dealWalks(walkers: readonly Walker[], seats: readonly Seat[], bodies: readonly (Walker & { keep: number })[], apart: number, open: (p: Point, more: number) => boolean, given: (seat: number) => void, accept: (walker: number, seat: number) => boolean): Walk[] {
  (globalThis as any).cap?.([...arguments]);
  if (!walkers.length || !seats.length) return [];
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const p of [...walkers, ...seats.map(seat => seat.point)]) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
  const x0 = Math.floor(Math.max(minX - MARGIN, (minX + maxX - WIDEST) / 2)), z0 = Math.floor(Math.max(minZ - MARGIN, (minZ + maxZ - WIDEST) / 2));
  const columns = Math.min(WIDEST - 1, Math.ceil(maxX + MARGIN - x0)) / CELL, rows = Math.min(WIDEST - 1, Math.ceil(maxZ + MARGIN - z0)) / CELL, size = columns * rows;
  const cellOf = (p: Point) => { const i = Math.floor((p.x - x0) / CELL), j = Math.floor((p.z - z0) / CELL); return i < 1 || j < 1 || i >= columns - 1 || j >= rows - 1 ? -1 : j * columns + i; };
  const pointOf = (k: number) => ({ x: x0 + (k % columns + 0.5) * CELL, z: z0 + (Math.floor(k / columns) + 0.5) * CELL });
  /** Every cell of the grid (its edge left out) whose centre is less than `reach` from a point. */
  const around = (p: Point, reach: number, visit: (k: number) => void) => {
    const left = Math.max(1, Math.ceil((p.x - reach - x0) / CELL - 0.5)), right = Math.min(columns - 2, Math.floor((p.x + reach - x0) / CELL - 0.5));
    const top = Math.max(1, Math.ceil((p.z - reach - z0) / CELL - 0.5)), bottom = Math.min(rows - 2, Math.floor((p.z + reach - z0) / CELL - 0.5));
    for (let j = top; j <= bottom; j++) for (let i = left; i <= right; i++) {
      const dx = x0 + (i + 0.5) * CELL - p.x, dz = z0 + (j + 0.5) * CELL - p.z;
      if (dx * dx + dz * dz < reach * reach) visit(j * columns + i);
    }
  };
  shut.fill(0, 0, size); ground.fill(0, 0, size); tiles.fill(0);
  // The edge is never entered, so a step needs no bounds test.
  for (let i = 0; i < columns; i++) shut[i] = shut[size - 1 - i] = 9;
  for (let j = 0; j < rows; j++) shut[j * columns] = shut[(j + 1) * columns - 1] = 9;
  for (const body of bodies) around(body, body.keep, k => { shut[k]++; covers[k] = body.id; });
  const tileColumns = Math.ceil(columns / TILE);
  const standable = (k: number) => {
    if (ground[k]) return ground[k] === 1;
    const i = k % columns, j = Math.floor(k / columns), ti = Math.floor(i / TILE), tj = Math.floor(j / TILE), tile = tj * tileColumns + ti;
    if (!tiles[tile]) tiles[tile] = open({ x: x0 + (ti + 0.5) * TILE * CELL, z: z0 + (tj + 0.5) * TILE * CELL }, TILE * CELL * Math.SQRT1_2) ? 1 : 2;
    ground[k] = tiles[tile] === 1 || open(pointOf(k), 0) ? 1 : 2;
    return ground[k] === 1;
  };
  // The cells a man steps out by: open ones reached from where he stands over cells only his own body covers.
  const exits = new Map<number, number[]>();
  walkers.forEach((walker, index) => {
    const seen = new Set<number>(), queue: number[] = [];
    const own = (k: number) => shut[k] === 0 || shut[k] === 1 && covers[k] === walker.id;
    around(walker, START, k => { if (own(k)) { seen.add(k); queue.push(k); } });
    for (let head = 0; head < queue.length; head++) {
      const k = queue[head];
      if (shut[k] === 0) { const list = exits.get(k); if (list) list.push(index); else exits.set(k, [index]); continue; }
      for (const next of [k - 1, k + 1, k - columns, k + columns]) if (!seen.has(next) && own(next)) { seen.add(next); queue.push(next); }
    }
  });
  const waiting = new Set<number>();
  leads.fill(0, 0, size);
  for (const [k, list] of exits) { leads[k] = 1; for (const index of list) waiting.add(index); }
  const taken = new Set<number>(), walks: Walk[] = [];
  const steps = Int32Array.of(-1, 1, -columns, columns, -columns - 1, -columns + 1, columns - 1, columns + 1);
  const inSight = (a: Point, b: Point) => {
    const count = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (CELL / 2));
    for (let i = 1; i < count; i++) { const k = cellOf({ x: a.x + (b.x - a.x) * i / count, z: a.z + (b.z - a.z) * i / count }); if (k < 0 || shut[k] || !standable(k)) return false; }
    return true;
  };
  /** The corners of a way over cells to a place, the place itself left out. */
  const corners = (cells: readonly number[], seat: number) => {
    const way = [...cells.slice(0, -1).map(pointOf), seats[seat].point], points = [way[0]];
    for (let at = 0; at < way.length - 1;) {
      let next = at + 1;
      while (next + 1 < way.length && inSight(way[at], way[next + 1])) next++;
      points.push(way[next]); at = next;
    }
    points.pop();
    return points;
  };
  const dealt: { walker: number; seat: number; cells: number[] }[] = [];
  const highest = Math.max(...seats.map(seat => seat.bias));
  /** The highest cost looked at; a cell that costs more is marked and never gone on from. */
  const last = Math.max(-1, Math.floor((LONGEST + highest) * UNITS));
  if (last >= buckets.length) buckets = new Int32Array(last * 2);
  buckets.fill(-1, 0, last + 1);
  entries = 0;
  // The enemies by number, the places at each and the cells flooded from them, in the order they were reached.
  const numbers = new Map<number, number>(), inSeats: number[][] = [], first: number[] = [], final: number[] = [];
  const enemyAt = seats.map((seat, index) => { let n = numbers.get(seat.enemy); if (n === undefined) { numbers.set(seat.enemy, n = inSeats.length); inSeats.push([]); first.push(-1); final.push(-1); } inSeats[n].push(index); return n; });
  cost.fill(NONE, 0, size);
  const put = (k: number, at: number, from: number, seat: number) => {
    const enemy = enemyAt[seat];
    // One already flooded from this enemy is in his list, where it was first reached.
    if (cost[k] === NONE || foe[k] !== enemy) {
      const e = entry(k);
      entryNext[e] = -1; foe[k] = enemy;
      if (first[enemy] < 0) first[enemy] = e; else entryNext[final[enemy]] = e;
      final[enemy] = e;
    }
    cost[k] = at; parent[k] = from; label[k] = seat;
    if (at <= last) { const e = entry(k); entryNext[e] = buckets[at]; buckets[at] = e; }
  };
  /** The free places at an enemy as sources; returns the lowest cost put in. */
  const sources = (enemy: number) => {
    let lowest = NONE;
    for (const index of inSeats[enemy]) {
      const k = taken.has(index) || seats[index].bias === -Infinity ? -1 : cellOf(seats[index].point), start = Math.round((highest - seats[index].bias) * UNITS);
      if (k >= 0 && start < cost[k]) { put(k, start, -1, index); lowest = Math.min(lowest, start); }
    }
    return lowest;
  };
  for (let enemy = 0; enemy < inSeats.length; enemy++) sources(enemy);
  for (let at = 0; at <= last && waiting.size; at++) {
    while (buckets[at] >= 0) {
      const top = buckets[at], k = entryCell[top];
      buckets[at] = entryNext[top];
      if (cost[k] !== at) continue;
      const seat = label[k], man = leads[k] ? exits.get(k)!.find(index => waiting.has(index) && accept(index, seat)) : undefined;
      if (man === undefined) {
        for (let n = 0; n < 8; n++) {
          const next = k + steps[n], price = at + (n < 4 ? SIDE : CORNER);
          if (cost[next] > price && !shut[next] && (ground[next] === 1 || standable(next))) put(next, price, k, seat);
        }
        continue;
      }
      const cells = [k];
      for (let on = k; parent[on] >= 0; on = parent[on]) cells.push(parent[on]);
      dealt.push({ walker: man, seat, cells });
      waiting.delete(man);
      given(seat);
      // With nobody left to deal to, the flood is not made good.
      if (!waiting.size) break;
      // Only the ground flooded from the places this changes is flooded again, from its rim and from the places left.
      const changed = new Uint8Array(inSeats.length), order = [enemyAt[seat]];
      let cleared = 0;
      changed[enemyAt[seat]] = 1;
      seats.forEach((other, index) => { if (!taken.has(index) && distance(other.point, seats[seat].point) < apart) { taken.add(index); if (!changed[enemyAt[index]]) { changed[enemyAt[index]] = 1; order.push(enemyAt[index]); } } });
      for (const enemy of order) {
        for (let e = first[enemy]; e >= 0; e = entryNext[e]) { const cell = entryCell[e]; if (cost[cell] !== NONE && foe[cell] === enemy) { cost[cell] = NONE; again[cleared++] = cell; } }
        first[enemy] = final[enemy] = -1;
      }
      // A way that led through a cleared cell is cleared with it, whoever it led to, or two cells could each come to be reached from the other.
      for (let head = 0; head < cleared; head++) for (let n = 0, from = again[head]; n < 8; n++) {
        const cell = from + steps[n];
        if (cost[cell] !== NONE && parent[cell] === from) { cost[cell] = NONE; again[cleared++] = cell; }
      }
      let lowest = NONE;
      for (let enemy = 0; enemy < inSeats.length; enemy++) lowest = Math.min(lowest, sources(enemy));
      for (let i = 0; i < cleared; i++) for (let n = 0, cell = again[i]; n < 8; n++) {
        const from = cell + steps[n];
        if (cost[from] === NONE || changed[foe[from]]) continue;
        const price = cost[from] + (n < 4 ? SIDE : CORNER);
        if (cost[cell] <= price) continue;
        put(cell, price, from, label[from]);
        lowest = Math.min(lowest, cost[cell]);
      }
      if (lowest < at) { at = lowest - 1; break; }
    }
  }
  /** Every cell on or beside a way, with how far along it that is. */
  const wayOf = (cells: readonly number[]) => {
    const on = new Map<number, number>(), mark = (near: number, at: number) => { if (!on.has(near)) on.set(near, at); };
    cells.forEach((k, at) => { mark(k, at); mark(k - 1, at); mark(k + 1, at); mark(k - columns, at); mark(k + columns, at); });
    return on;
  };
  // Two whose ways meet: the one who is there first goes on to the further place and leaves the nearer to the other, or he would stand in the other's way. It is as far to walk.
  for (let i = 0; i < dealt.length; i++) for (let j = i + 1, on = wayOf(dealt[i].cells); j < dealt.length; j++) {
    const a = dealt[i], b = dealt[j];
    const inB = b.cells.findIndex(k => on.has(k));
    if (inB < 0) continue;
    const inA = on.get(b.cells[inB])!, restA = a.cells.length - inA, restB = b.cells.length - inB;
    if ((inA < inB) !== (restA < restB) || inA === inB) continue;
    const toA = a.cells.slice(inA), toB = b.cells.slice(inB), seat = a.seat;
    a.cells = [...a.cells.slice(0, inA), ...toB]; b.cells = [...b.cells.slice(0, inB), ...toA]; a.seat = b.seat; b.seat = seat;
    on = wayOf(a.cells);
  }
  for (const { walker, seat, cells } of dealt) walks.push({ walker, seat, points: corners(cells, seat) });
  return walks;
}
