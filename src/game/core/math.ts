import type { Point } from './types';
export const copyPoint = (point: Point): Point => ({ x: point.x, z: point.z });
/**
 * `Math.hypot(dx, dz)`, bit for bit (tests/distance.test.ts), by the same sum V8 does, which the compiler can put into its caller: the call
 * itself was one of the dearest things in a step.
 */
export function hypot(dx: number, dz: number) {
  const x = Math.abs(dx), z = Math.abs(dz), max = x > z ? x : z;
  if (!(x + z < Infinity)) return Math.hypot(dx, dz);
  if (max === 0) return 0;
  const a = x / max, b = z / max;
  return Math.sqrt(a * a + b * b) * max;
}
export const distance = (a: Point, b: Point) => hypot(a.x - b.x, a.z - b.z);
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
export function moveToward(a: Point, b: Point, amount: number) {
  const d = distance(a, b);
  if (d < 0.01) return;
  const t = Math.min(1, amount / d);
  a.x += (b.x - a.x) * t; a.z += (b.z - a.z) * t;
}
