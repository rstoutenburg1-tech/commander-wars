import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorld, defaultSettings, distance, step } from '../src/game/core';
import { structureRingForTests } from '../src/game/combat';

// #212: scan of a seeded four-seat AI match for soldiers stuck at a Gate or a Keep. Off by default (a scan is 900 s of play a layout):
// CW_STUCK_SCAN=0011,0110 pnpm exec tsx --test tests/stuck-scan.test.ts. A soldier is stuck when its target is a Gate or Keep, it was dealt a place
// on ring 0, and it neither moves nor strikes for more than 20 s. One dealt ring 1 or deeper is a queue waiter, which is reported and is not stuck.
const layouts = (process.env.CW_STUCK_SCAN ?? '').split(',').filter(Boolean);
for (const layout of layouts) test(`no soldier stuck at a Gate or Keep in layout ${layout}`, () => {
  const alliance = layout.split('').map(Number), settings = defaultSettings();
  settings.slots.forEach((slot, i) => { slot.controller = 'ai'; slot.difficulty = 'normal'; slot.alliance = alliance[i]; });
  const w = createWorld(settings);
  const prev = new Map<number, { x: number; z: number }>(), idle = new Map<number, number>(), idleRing0 = new Map<number, number>(), struck = new Map<number, number>();
  const stuck = new Map<number, string>(), waiting = new Set<number>();
  for (let tick = 0; tick < 20 * 900 && w.winner === null; tick++) {
    step(w, 0.05);
    for (const u of w.units) {
      if (u.hp <= 0 || (u.kind !== 'footman' && u.kind !== 'knight')) continue;
      const target = u.autoTarget === undefined ? undefined : w.units.find(x => x.id === u.autoTarget);
      const hit = u.attackTimer > (struck.get(u.id) ?? 0) + 1e-6; struck.set(u.id, u.attackTimer);
      const last = prev.get(u.id), moved = !last || Math.hypot(u.x - last.x, u.z - last.z) > 0.02; prev.set(u.id, { x: u.x, z: u.z });
      if (!target || (target.kind !== 'gate' && target.kind !== 'base') || hit || moved) { idle.set(u.id, 0); idleRing0.set(u.id, 0); continue; }
      const seconds = (idle.get(u.id) ?? 0) + 0.05; idle.set(u.id, seconds);
      const ring0 = structureRingForTests.get(u.id)?.ring === 0, onRing0 = ring0 ? (idleRing0.get(u.id) ?? 0) + 0.05 : 0; idleRing0.set(u.id, onRing0);
      if (onRing0 > 20 && !stuck.has(u.id)) stuck.set(u.id, `soldier ${u.id} (team ${u.team}) at ${w.time.toFixed(0)} s, ${target.kind} ${target.id}, ${distance(u, target).toFixed(1)} m from it`);
      if (seconds > 20 && !ring0) waiting.add(u.id);
    }
  }
  console.log(`STUCK_SCAN ${layout}: stuck ${stuck.size}, queue waiters ${[...waiting].filter(id => !stuck.has(id)).length}${stuck.size ? ' (' + [...stuck.values()].slice(0, 6).join('; ') + ')' : ''}`);
  assert.equal(stuck.size, 0, `stuck soldiers: ${[...stuck.values()].join('; ')}`);
});
