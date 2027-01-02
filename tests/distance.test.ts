import test from 'node:test';
import assert from 'node:assert/strict';
import { hypot } from '../src/game/core/math';

test('the hypot the rules use gives Math.hypot, bit for bit', () => {
  let seed = 1;
  const next = () => { seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9 >>> 0; return (seed ^ seed >>> 13) / 2 ** 32 % 1; };
  const wrong: number[][] = [];
  const check = (x: number, z: number) => { if (!Object.is(hypot(x, z), Math.hypot(x, z))) wrong.push([x, z]); };
  const edges = [0, -0, 1, -1, 1e-320, 1e-160, 1e160, 1e308, Infinity, -Infinity, NaN];
  for (const x of edges) for (const z of edges) check(x, z);
  for (let i = 0; i < 300_000; i++) {
    const scale = 10 ** (next() * 10 - 5), x = (next() - 0.5) * scale, z = (next() - 0.5) * (i % 3 ? scale : 600);
    check(x, z); check(Math.round(x * 4) / 4, Math.round(z * 4) / 4);
  }
  assert.deepEqual(wrong.slice(0, 5), []);
});
