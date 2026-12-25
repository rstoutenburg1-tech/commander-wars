import { moveUnit, touchesFootprint, type Point, type Unit, type World } from '../core';
import { hasUnitFlag, isRangedTroopDefinition, isSiegeEngine, isStructureUnit, isWorkerKind, statsFor } from '../units';

interface Body { unit: Unit; radius: number; ranged: boolean; inertia: number; among: number; dx: number; dz: number; moved: number }

/** The most clearance a soldier asks of a Structure footprint. Routes on the 1 m grid pass the open cell beside a footprint, about half a metre from it, so asking a full body radius would pin a soldier walking its own route. */
const MAX_ROOM = Infinity;
/** True when a unit's room (its radius, up to MAX_ROOM) all round is clear of Structure and gate footprints; terrain is kept off by the walkability grid itself. */
export function hasRoom(w: World, p: Point, radius: number) {
  return !touchesFootprint(p, Math.min(radius, MAX_ROOM), w.map, w.structures, w.units);
}

/** Two workers of one side who are both walking go through each other: Carts meet head-on at every corner of a town. Standing ones keep apart. */
export const workersPass = (a: Unit, b: Unit) => a.order === 'move' && b.order === 'move' && a.team === b.team && isWorkerKind(a.kind) && isWorkerKind(b.kind);

const cellKey = (cx: number, cz: number) => (cx + 8192) * 16384 + (cz + 8192);

/**
 * Hard separation (#118): after every unit has moved, no two living units overlap by more than a small tolerance of
 * their collision radii. Every pair closer than the floor is pushed apart (the unit that is holding its ground gives
 * way last), several rounds per tick, over a spatial hash so the cost follows the number of near pairs and not the
 * square of the army. Each unit moves at most `separationMaxStep` per tick, a push never enters ground that is not
 * walkable and never crosses a closed gate, and every loop runs in unit order, so replays and prediction agree.
 * Ranged troops keep a looser spacing among themselves, so archers and musketeers stand in loose ranks.
 * Among men of one side one who stands with nothing to fight gives way to the others, a hero gives way last, and a walking hero (`own.passing`) is not touched at all (ADR 0015).
 * A siege engine (#151) is heavy: it gives way `holdInertia` times less than a soldier in the same state, so a soldier
 * walking head-on into a ram (pushes along the line between them have no sideways part) cannot shove it along for metres.
 */
export function separateUnits(w: World, units: readonly Unit[], holding: ReadonlySet<number>, own: { standing?: ReadonlySet<number>; passing?: ReadonlySet<number>; heroInertia?: number } = {}) {
  const tune = w.balance.tuning.steering;
  const bodies: Body[] = [];
  let largest = 0;
  for (const unit of units) {
    if (unit.hp <= 0 || unit.garrison !== undefined || isStructureUnit(unit.kind)) continue;
    const radius = statsFor(w, unit.kind).radius;
    largest = Math.max(largest, radius);
    const heavy = isSiegeEngine(unit.kind) ? tune.holdInertia : 1, held = holding.has(unit.id);
    bodies.push({ unit, radius, ranged: isRangedTroopDefinition(unit.kind), inertia: (held || unit.order === 'hold' ? tune.holdInertia : 1) * heavy,
      among: hasUnitFlag(unit.kind, 'hero') ? own.heroInertia ?? 1 : (held ? tune.holdInertia : own.standing?.has(unit.id) ? 1 / tune.holdInertia : 1) * heavy, dx: 0, dz: 0, moved: 0 });
  }
  if (bodies.length < 2) return;
  const cell = Math.max(0.5, largest * 2 * Math.max(1, tune.rangedSpacingFactor));
  for (let round = 0; round < tune.separationIterations; round++) {
    const cells = new Map<number, Body[]>();
    for (const body of bodies) {
      body.dx = 0; body.dz = 0;
      const key = cellKey(Math.floor(body.unit.x / cell), Math.floor(body.unit.z / cell)), list = cells.get(key);
      if (list) list.push(body); else cells.set(key, [body]);
    }
    let any = false;
    for (let index = 0; index < bodies.length; index++) {
      const a = bodies[index], cx = Math.floor(a.unit.x / cell), cz = Math.floor(a.unit.z / cell);
      for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) {
        const list = cells.get(cellKey(cx + ox, cz + oz));
        if (!list) continue;
        for (const b of list) {
          // Each pair once: only the body that comes later in unit order is paired with this one.
          if (b.unit.id <= a.unit.id) continue;
          const friends = a.unit.team === b.unit.team;
          if (friends && (own.passing?.has(a.unit.id) || own.passing?.has(b.unit.id) || workersPass(a.unit, b.unit))) continue;
          const dx = b.unit.x - a.unit.x, dz = b.unit.z - a.unit.z, d = Math.hypot(dx, dz);
          const factor = a.ranged && b.ranged ? tune.rangedSpacingFactor : tune.overlapFloor;
          const min = (a.radius + b.radius) * factor;
          if (d >= min) continue;
          let nx: number, nz: number;
          if (d > 1e-6) { nx = dx / d; nz = dz / d; } else { const angle = (a.unit.id * 1.618 + b.unit.id * 0.754) % (Math.PI * 2); nx = Math.cos(angle); nz = Math.sin(angle); }
          const overlap = min - d, shareA = friends ? b.among / (a.among + b.among) : b.inertia / (a.inertia + b.inertia);
          a.dx -= nx * overlap * shareA; a.dz -= nz * overlap * shareA;
          b.dx += nx * overlap * (1 - shareA); b.dz += nz * overlap * (1 - shareA);
          any = true;
        }
      }
    }
    if (!any) return;
    for (const body of bodies) {
      let { dx, dz } = body;
      let length = Math.hypot(dx, dz);
      if (length < 1e-9) continue;
      const allowed = Math.min(length, tune.separationMaxStep - body.moved);
      if (allowed <= 1e-9) continue;
      dx *= allowed / length; dz *= allowed / length; length = allowed;
      const unit = body.unit, before = { x: unit.x, z: unit.z };
      // A push goes through moveUnit like any step: it slides along a wall and never ends with the body in rock, a wall or a closed Gate.
      const end = moveUnit(w, unit, { x: before.x + dx, z: before.z + dz });
      body.moved += Math.hypot(end.x - before.x, end.z - before.z);
    }
  }
}
