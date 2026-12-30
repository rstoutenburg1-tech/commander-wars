import { allied, boxCells, boxCorners, boxDistance, distance, gridShutting, nearestOnBox, openCellNear, walkGrid, walkOn, NAVIGATION_CELL_SIZE, type Gate, type GroundBox, type Point, type Unit, type WalkGrid, type World } from '../core';
import { isRangedTroopDefinition, isStructureUnit, isWorkerKind } from '../units';
import { sideOfGate } from '../structures';
import { buildingBox, targetGap } from './body';
import { isDefence } from './defences';

/**
 * The ground as one side can walk it (ADR 0016). The walk grid is everybody's: a Gate's opening is ground in it. Here the openings that are shut to a side are
 * shut, and each part of the ground they close off is a component of its own, so "can he get there" is one look. Worked out when the walk grid or a Gate's mode
 * changes, not every step. A Gate in Auto counts as shut to an enemy even in the moments it stands open.
 */
export interface Piece { unit: Unit; box: GroundBox; gate?: Gate; defence: boolean }
interface Split { walkable: Uint8Array; component: Int32Array; pockets: Map<number, number[]>; gates: { piece: Piece; cells: number[]; regions: (number | undefined)[] }[] }
/** `walls` marks the cells of wall pieces, Gates and Towers; undefined where there are none. */
interface Ground { grid: WalkGrid; pieces: Piece[]; head: Int32Array; next: number[]; owner: number[]; walls?: Uint8Array; split?: Split; sides: Map<number, SideGround> }
export interface SideGround {
  grid: WalkGrid; ground: Ground;
  key: string; step: number | undefined; time: number;
  /** Cells whose square touches a footprint belong to the ground on the side a man stands: remembered by cell. */
  near: Map<number, number>;
  beside: Map<number, Set<number>>;
}

const grounds = new WeakMap<World, Ground>();
const cellOf = ({ min, columns, rows }: WalkGrid, p: Point) =>
  Math.min(rows - 1, Math.max(0, Math.floor((p.z - min) / NAVIGATION_CELL_SIZE))) * columns + Math.min(columns - 1, Math.max(0, Math.floor((p.x - min) / NAVIGATION_CELL_SIZE)));
export const cellMiddle = ({ min, columns }: WalkGrid, index: number): Point => ({ x: min + (index % columns + 0.5) * NAVIGATION_CELL_SIZE, z: min + (Math.floor(index / columns) + 0.5) * NAVIGATION_CELL_SIZE });

function groundOf(w: World): Ground {
  const grid = walkGrid(w.map, w.structures, w.units), known = grounds.get(w);
  if (known?.grid === grid) return known;
  const pieces: Piece[] = [], head = new Int32Array(grid.columns * grid.rows), next = [0], owner = [0];
  let walls: Uint8Array | undefined;
  for (const unit of w.units) {
    if (unit.hp <= 0 || !isStructureUnit(unit.kind)) continue;
    const box = buildingBox(w, unit);
    if (!box) continue;
    const defence = isDefence(unit), index = pieces.push({ unit, box, gate: w.gates.find(g => g.id === unit.id), defence }) - 1;
    const marks = defence ? walls ??= new Uint8Array(head.length) : undefined;
    boxCells(grid, box, cell => { next.push(head[cell]); owner.push(index); head[cell] = next.length - 1; if (marks) marks[cell] = 1; });
  }
  const made: Ground = { grid, pieces, head, next, owner, walls, sides: new Map() };
  grounds.set(w, made);
  return made;
}
/** Calls `visit` for every building whose footprint shuts this cell. */
export function eachOwner(ground: Ground, cell: number, visit: (piece: Piece, index: number) => void) {
  for (let link = ground.head[cell]; link; link = ground.next[link]) visit(ground.pieces[ground.owner[link]], ground.owner[link]);
}

/** First number of the parts Gates close off, far above any component's. */
const FIRST_POCKET = 1 << 24;
/**
 * The ground with every Gate's opening shut. The two sides of a Gate are flooded in turn, a cell each: the one that runs out first is closed off, and where they
 * meet the Gate closes nothing. So a Gate costs about as much as the smaller of its two sides.
 */
function splitAtGates(ground: Ground): Split {
  const { grid } = ground, { columns } = grid, walkable = grid.walkable.slice(), component = grid.component.slice(), pockets = new Map<number, number[]>();
  const gates = ground.pieces.filter(piece => piece.gate && piece.unit.opening && !piece.unit.build).map(piece => {
    const cells: number[] = [];
    boxCells(grid, piece.box, cell => { if (grid.walkable[cell]) cells.push(cell); });
    return { piece, cells, regions: [] as (number | undefined)[], seeds: [] as (number | undefined)[] };
  });
  for (const { cells } of gates) for (const cell of cells) { walkable[cell] = 0; component[cell] = -1; }
  const seen = new Int32Array(gates.length ? walkable.length : 0);
  gates.forEach(({ piece: { box }, seeds }, g) => {
    const normal = { x: Math.sin(box.yaw), z: Math.cos(box.yaw) };
    for (const side of [1, -1]) {
      let seed: number | undefined;
      for (let out = box.halfDepth + 0.5; seed === undefined && out <= 5; out += 0.5) { const cell = cellOf(grid, { x: box.x + normal.x * out * side, z: box.z + normal.z * out * side }); if (walkable[cell]) seed = cell; }
      seeds.push(seed);
    }
    const [a, b] = seeds;
    if (a === undefined || b === undefined || a === b || component[a] !== component[b]) return;
    const floods = [[a], [b]], marks = [2 * g + 1, 2 * g + 2], heads = [0, 0];
    seen[a] = marks[0]; seen[b] = marks[1];
    for (let side = 0; ; side = 1 - side) {
      const flood = floods[side];
      if (heads[side] === flood.length) {
        const id = FIRST_POCKET + g;
        for (const cell of flood) component[cell] = id;
        pockets.set(id, flood);
        return;
      }
      const cell = flood[heads[side]++], x = cell % columns;
      for (const [other, inside] of [[cell - 1, x > 0], [cell + 1, x < columns - 1], [cell - columns, cell >= columns], [cell + columns, cell < walkable.length - columns]] as const) {
        if (!inside || !walkable[other] || seen[other] === marks[side]) continue;
        if (seen[other] === marks[1 - side]) return;
        seen[other] = marks[side]; flood.push(other);
      }
    }
  });
  // A later Gate can split the region of an earlier one's seed, so the regions are read when all are done. Pocket lists may then hold cells of a newer pocket.
  return { walkable, component, pockets, gates: gates.map(({ piece, cells, seeds }) => ({ piece, cells, regions: seeds.map(seed => seed === undefined ? undefined : component[seed]) })) };
}

/** A forced Gate is shut to nobody. */
const shutTo = (w: World, team: number, { unit, gate }: Piece) => !unit.forced && (allied(w, team, gate!.owner) ? gate!.mode === 'locked' : gate!.mode !== 'heldOpen');

/** The ground as `team` can walk it. */
export function sideGround(w: World, team: number): SideGround {
  const ground = groundOf(w), alliance = w.players[team]?.alliance ?? -1 - team, known = ground.sides.get(alliance);
  if (known && known.step === w.step && known.time === w.time) return known;
  let shut = '';
  for (const piece of ground.pieces) if (piece.gate && piece.unit.opening && !piece.unit.build && shutTo(w, team, piece)) shut += `,${piece.unit.id}`;
  if (known?.key === shut) { known.step = w.step; known.time = w.time; return known; }
  let grid = ground.grid;
  if (shut) {
    const split = ground.split ??= splitAtGates(ground), open = split.gates.filter(({ piece }) => !shutTo(w, team, piece));
    let { walkable, component } = split;
    if (open.length) {
      walkable = walkable.slice(); component = component.slice();
      // What an open Gate joins is one region again; a pocket takes the number of what it opens to.
      const root = new Map<number, number>(), find = (id: number): number => { const up = root.get(id); return up === undefined ? id : find(up); };
      for (const { regions: [a, b] } of open) if (a !== undefined && b !== undefined) { const x = find(a), y = find(b); if (x !== y) root.set(Math.max(x, y), Math.min(x, y)); }
      for (const [id, cells] of split.pockets) for (const cell of cells) if (split.component[cell] === id) component[cell] = find(id);
      for (const { cells, regions: [a, b] } of open) for (const cell of cells) { walkable[cell] = 1; component[cell] = find(a ?? b ?? grid.component[cell]); }
    }
    grid = gridShutting(grid, split.gates.filter(entry => !open.includes(entry)).map(({ piece }) => piece.box), walkable, component, `${grid.signature}|shut${shut}`);
  }
  const made: SideGround = { grid, ground, key: shut, step: w.step, time: w.time, near: new Map(), beside: new Map() };
  ground.sides.set(alliance, made);
  return made;
}

/** The parameters at which the segment a-b enters and leaves the box, or undefined when it misses it. */
function crosses(a: Point, b: Point, box: GroundBox, ends = SKIN): boolean {
  const sin = Math.sin(box.yaw), cos = Math.cos(box.yaw), across = (p: Point) => (p.x - box.x) * cos - (p.z - box.z) * sin, along = (p: Point) => (p.x - box.x) * sin + (p.z - box.z) * cos;
  let from = 0, to = 1;
  for (const [start, end, half] of [[across(a), across(b), box.halfWidth - ends], [along(a), along(b), box.halfDepth - SKIN]]) {
    const run = end - start;
    if (Math.abs(run) < 1e-9) { if (Math.abs(start) > half) return false; continue; }
    const s = (-half - start) / run, t = (half - start) / run;
    from = Math.max(from, Math.min(s, t)); to = Math.min(to, Math.max(s, t));
    if (from > to) return false;
  }
  return true;
}
/** A line that only grazes a face does not go through it. */
const SKIN = 0.02;
/** Two pieces of a line meet at their ends: for a shot they reach a little into each other, or one aimed exactly at the joint would slip through. */
const NO_CRACK = -0.02;
/** True when the segment goes through this building; for a finished Gate, through a post, or through its opening while that is shut (`gateShut`). */
function goesThrough(a: Point, b: Point, { unit, box, gate }: Piece, gateShut: boolean, ends = SKIN) {
  if (!gate || !unit.opening || unit.build) return crosses(a, b, box, ends);
  if (gateShut) {
    const from = sideOfGate(gate, a), to = sideOfGate(gate, b);
    if (from >= 0 !== to >= 0) { const t = from / (from - to), at = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }; if (distance(at, unit) <= box.halfWidth) return true; }
  }
  const half = (box.halfWidth - unit.opening) / 2, out = unit.opening + half;
  return [-1, 1].some(side => crosses(a, b, { ...box, halfWidth: half, x: box.x + side * out * Math.cos(box.yaw), z: box.z - side * out * Math.sin(box.yaw) }, ends));
}
/** The buildings whose cells the segment passes over. */
function along(ground: Ground, a: Point, b: Point): Set<Piece> {
  const found = new Set<Piece>(), count = Math.max(1, Math.ceil(distance(a, b) / 0.4));
  for (let i = 0; i <= count; i++) eachOwner(ground, cellOf(ground.grid, { x: a.x + (b.x - a.x) * i / count, z: a.z + (b.z - a.z) * i / count }), piece => found.add(piece));
  return found;
}

/** How far round a man whose own cell is shut an open one is looked for, in cells. */
const LOOK = 4;
/** The number of the region p is in for this side; equal numbers can be walked between. */
export function regionAt(side: SideGround, p: Point): number {
  const { grid, ground } = side, cell = cellOf(grid, p);
  if (grid.component[cell] >= 0) return grid.component[cell];
  let gate: Piece | undefined;
  if (ground.grid.walkable[cell]) eachOwner(ground, cell, piece => { if (piece.gate) gate = piece; });
  // In a shut opening: the ground on his side of its plane.
  if (gate) {
    const { box } = gate, at = sideOfGate(gate.gate!, p), sign = at >= 0 ? 1 : -1, out = box.halfDepth + 1.3 - Math.abs(at);
    if (out > 0.05) return regionAt(side, { x: p.x + Math.sin(gate.gate!.facing) * out * sign, z: p.z + Math.cos(gate.gate!.facing) * out * sign });
  }
  const known = side.near.get(cell);
  if (known !== undefined) return known;
  const x = cell % grid.columns, z = Math.floor(cell / grid.columns), open: { index: number; at: Point; gap: number }[] = [];
  for (let j = Math.max(0, z - LOOK); j <= Math.min(grid.rows - 1, z + LOOK); j++) for (let i = Math.max(0, x - LOOK); i <= Math.min(grid.columns - 1, x + LOOK); i++) {
    const index = j * grid.columns + i;
    if (grid.component[index] < 0) continue;
    const at = cellMiddle(grid, index); open.push({ index, at, gap: distance(at, p) });
  }
  open.sort((a, b) => a.gap - b.gap || a.index - b.index);
  const clear = open.find(({ at }) => ![...along(ground, p, at)].some(piece => boxDistance(p, piece.box) > 0 && goesThrough(p, at, piece, !piece.unit.forced))) ?? open[0];
  const region = grid.component[clear?.index ?? openCellNear(grid, p)];
  side.near.set(cell, region);
  return region;
}
/** True when `team` can walk from a to b as things stand. */
export function sameGround(w: World, team: number, a: Point, b: Point) {
  const side = sideGround(w, team), region = regionAt(side, a);
  return region >= 0 && region === regionAt(side, b);
}
/** The regions a building can be walked up to from. */
export function regionsBeside(side: SideGround, building: Unit): ReadonlySet<number> {
  let found = side.beside.get(building.id);
  if (!found) {
    side.beside.set(building.id, found = new Set());
    const piece = side.ground.pieces.find(entry => entry.unit === building), regions = found;
    if (piece) boxCells(side.grid, { ...piece.box, halfWidth: piece.box.halfWidth + 1, halfDepth: piece.box.halfDepth + 1 }, cell => { if (side.grid.component[cell] >= 0) regions.add(side.grid.component[cell]); });
  }
  return found;
}

/** Metres along a building at which a blow is tried when its nearest point is behind the end of a neighbour. */
const ALONG = [0, 0.8, 1.6] as const;
/** True when a wall, Tower or shut Gate stands between a man and what he would strike: no blow goes through it (ADR 0016). */
export function blowStopped(w: World, from: Point, target: Unit, ends = SKIN): boolean {
  if (!w.kingdom) return false;
  const ground = groundOf(w);
  if (!ground.walls) return false;
  const box = buildingBox(w, target), stopped = (to: Point) => lineStopped(ground, from, to, target, ends);
  if (!box) return stopped(target);
  const near = nearestOnBox(from, box), away = distance(near, box) || 1;
  return ALONG.every(step => stopped(step === 0 ? near : nearestOnBox({ x: near.x + (box.x - near.x) / away * Math.min(step, away) + (from.x - near.x), z: near.z + (box.z - near.z) / away * Math.min(step, away) + (from.z - near.z) }, box)));
}

/** Whether a wall, Tower or shut Gate other than `target` stands on the line. It costs a look at each cell the line passes; only cells of defences are looked into. */
function lineStopped(ground: Ground, a: Point, b: Point, target: Unit, ends: number): boolean {
  const { grid, walls } = ground, count = Math.max(1, Math.ceil(distance(a, b) / 0.4)), dx = (b.x - a.x) / count, dz = (b.z - a.z) / count;
  let last = -1, tried: Piece | undefined;
  for (let i = 0; i <= count; i++) {
    const cell = cellOf(grid, { x: a.x + dx * i, z: a.z + dz * i });
    if (cell === last || !walls![last = cell]) continue;
    for (let link = ground.head[cell]; link; link = ground.next[link]) {
      const piece = ground.pieces[ground.owner[link]];
      if (piece === tried || !piece.defence || piece.unit === target || piece.unit.hp <= 0) continue;
      if (goesThrough(a, b, piece, !piece.gate?.open, ends)) return true;
      tried = piece;
    }
  }
  return false;
}
/**
 * True when an archer or musketeer has no line of fire (ADR 0016): a wall piece, a Tower or a shut Gate stands between him, standing at `from`, and what he would
 * shoot. A man on a Tower shoots over them all and is shot at over them all. The Keep's bowmen stand on its roof and a catapult throws in an arc: no wall stops either.
 */
export function shotStopped(w: World, shooter: Unit, target: Unit, from: Point = shooter): boolean {
  return !!w.kingdom && shooter.garrison === undefined && target.garrison === undefined && isRangedTroopDefinition(shooter.kind) && blowStopped(w, from, target, NO_CRACK);
}
/** A team that is nobody's ally: every Gate that is not held open is shut to it. */
const NOBODY = 1000;
/** Whether the only way from a to b leads through a Gate that opens for this side: he would let the enemy in by going out. */
export const throughOwnGate = (w: World, team: number, a: Point, b: Point) => !!w.kingdom && w.gates.length > 0 && !sameGround(w, NOBODY, a, b) && sameGround(w, team, a, b);

/**
 * Whether `unit` can get at `target`: walk up to it, or strike or shoot it from ground he can reach. Neither blows nor shots go through walls (`blowStopped`,
 * `shotStopped`). `range` is his reach to the target's edge.
 */
export function canGetAt(w: World, unit: Unit, target: Unit, range: number, melee: boolean): boolean {
  const side = sideGround(w, unit.team), region = regionAt(side, unit), box = buildingBox(w, target);
  if (box ? regionsBeside(side, target).has(region) : target.garrison === undefined && regionAt(side, target) === region) return true;
  const gap = targetGap(w, unit, target);
  if (gap <= range) return !(melee ? blowStopped(w, unit, target) : shotStopped(w, unit, target));
  if (melee || unit.speed <= 0 || unit.garrison !== undefined) return false;
  const to = box ? nearestOnBox(unit, box) : target, length = distance(unit, to), share = Math.min(1, (gap - range + 0.2) / (length || 1));
  const at = { x: unit.x + (to.x - unit.x) * share, z: unit.z + (to.z - unit.z) * share };
  return side.grid.component[cellOf(side.grid, at)] === region && !shotStopped(w, unit, target, at);
}
/** Whether any of these troops has something to fight in this enemy, from where it stands: it can be walked to, or is in a shooter's range and line of fire. */
export const inTheirReach = (w: World, troops: readonly Unit[], enemy: Unit, shoots: (u: Unit) => boolean) => !w.kingdom || troops.length > 0 && sameGround(w, troops[0].team, troops[0], enemy) || troops.some(u => shoots(u) && targetGap(w, u, enemy) <= u.range && !shotStopped(w, u, enemy));

/** Metres ahead a man looks for the corner of a building in his way, and the room he leaves it beside his own width. */
const CORNER_AHEAD = 2.5, CORNER_ROOM = 0.15;
/**
 * Ways are lines without width, so one can pass the end of a wall nearer than a body can, and he would press against it for good. Where to walk instead for now: the
 * nearest corner ahead passed at his own width. Undefined when nothing is that near his line.
 */
export function cornerPassed(w: World, u: Point, toward: Point, radius: number): Point | undefined {
  if (!w.kingdom) return undefined;
  const ground = groundOf(w), { grid } = ground, length = distance(u, toward), reach = Math.min(length, CORNER_AHEAD), room = radius + CORNER_ROOM;
  if (length < 0.1) return undefined;
  const fx = (toward.x - u.x) / length, fz = (toward.z - u.z) / length, near = new Set<Piece>(), across = Math.ceil(reach + room), cell = cellOf(grid, u), x = cell % grid.columns, z = Math.floor(cell / grid.columns);
  for (let j = Math.max(0, z - across); j <= Math.min(grid.rows - 1, z + across); j++) for (let i = Math.max(0, x - across); i <= Math.min(grid.columns - 1, x + across); i++) if (ground.head[j * grid.columns + i]) eachOwner(ground, j * grid.columns + i, piece => { if (!piece.gate) near.add(piece); });
  let low = -Infinity, high = Infinity, ahead = Infinity;
  for (const { box } of near) for (const corner of boxCorners(box)) {
    const dx = corner.x - u.x, dz = corner.z - u.z, along = dx * fx + dz * fz, side = dx * fz - dz * fx;
    if (along < 0 || along > reach || Math.abs(side) >= room) continue;
    if (side > 0) high = Math.min(high, side - room); else low = Math.max(low, side + room);
    ahead = Math.min(ahead, along);
  }
  if (ahead === Infinity) return undefined;
  const side = low > high ? (low + high) / 2 : low > 0 ? low : high;
  return { x: u.x + fx * ahead + fz * side, z: u.z + fz * ahead - fx * side };
}

/** Until the next call the ground queries of this step are answered for this unit's side; with none, for everybody. Workers keep to everybody's grid. */
export function walkAs(w: World, unit?: Unit) {
  if (w.kingdom) walkOn(w.structures, unit && !isWorkerKind(unit.kind) && w.players[unit.team] ? sideGround(w, unit.team).grid : undefined);
}
