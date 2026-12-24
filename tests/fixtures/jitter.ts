import type { Unit } from '../../src/game/core';

/** One fight is chaotic: a step more or less changes it. A case that is judged by several set-ups moves the soldiers of each (but the first) up to 15 cm, the same way every time. */
export function jitter(sides: readonly (readonly Unit[])[], run: number) {
  let seed = run * 7919 + 13;
  const next = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return (seed / 2147483648 - 0.5) * 0.3; };
  if (run) for (const side of sides) for (const unit of side) { unit.x += next(); unit.z += next(); }
}
