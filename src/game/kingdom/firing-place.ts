import { bodyFits, boxDistance, distance, roundBox, type Point, type Unit, type World } from '../core';
import { statsFor } from '../units';
import { buildingBox } from './body';
import { sameGround, shotStopped } from './side-ground';

/** Metres off a building, beside his own width, at which a shooter who has to go round it stands, and metres between the places tried. */
const OFF = 0.75, APART = 2;

/**
 * Where a shooter goes who is to shoot at a building and whose line a wall stops (ADR 0016): the nearest place beside it, on ground he can walk to, with a line of
 * fire. Its nearest edge may be right behind the wall he stands at. The place he is on his way to already is kept as long as it is good, or he would turn back when the wall
 * is no longer in his line. Undefined when his way is simply to the building.
 */
export function firingPlace(w: World, u: Unit, target: Unit, range: number): Point | undefined {
  const box = buildingBox(w, target);
  if (!box) return undefined;
  const radius = statsFor(w, u.kind).radius, off = radius + OFF, held = u.navigationRoute?.target;
  const good = (p: Point) => bodyFits(p, radius, w.map, w.structures, w.units) && sameGround(w, u.team, u, p) && !shotStopped(w, u, target, p);
  if (held && Math.abs(boxDistance(held, box) - off) < 0.05 && good(held)) return held;
  if (boxDistance(u, box) > range || !shotStopped(w, u, target)) return undefined;
  const round = roundBox(box, off), count = Math.ceil(round.length / APART);
  return Array.from({ length: count }, (_, i) => round.at(i / count * round.length)).sort((a, b) => distance(a, u) - distance(b, u)).find(good);
}
