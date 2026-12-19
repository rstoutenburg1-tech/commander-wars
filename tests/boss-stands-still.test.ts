import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, spawn, distance } from '../src/game/core';
import { stepCombat } from '../src/game/combat';

// Cut from the recording (#172, scripts/boss-movement-record.ts): the boss alone at its place stepped 0.04 m every tick (240 of 240 ticks) and went nowhere.
const dt = 0.05;

function bossAlone(offset = 0) {
  const w = createWorld(), boss = w.units.find(u => u.kind === 'boss')!;
  w.units = [boss]; w.aiEnabled = false;
  boss.x += offset;
  return { w, boss };
}

test('a boss at its place with no target does not move, tick after tick (#175)', () => {
  const { w, boss } = bossAlone();
  const start = { x: boss.x, z: boss.z };
  for (let i = 0; i < 240; i++) {
    const before = { x: boss.x, z: boss.z };
    stepCombat(w, dt);
    assert.ok(distance(boss, before) < 1e-4, `tick ${i} moved the boss ${distance(boss, before)} m`);
  }
  assert.ok(distance(boss, start) < 1e-4);
});

test('a boss off its place with no target walks back, never steps past it, and stops there (#175)', () => {
  for (const offset of [1.5, 8]) {
    const { w, boss } = bossAlone(offset);
    const place = w.map.boss;
    let arrived = -1, last = distance(boss, place);
    for (let i = 0; i < 400; i++) {
      const before = { x: boss.x, z: boss.z };
      stepCombat(w, dt);
      const d = distance(boss, place);
      if (arrived < 0) {
        assert.ok(d <= last + 1e-6, `offset ${offset} tick ${i}: stepped away from its place`);
        if (d < 0.05) arrived = i; // the rest radius of moveOnGrid
      } else assert.ok(distance(boss, before) < 1e-4, `offset ${offset} tick ${i}: moved after arriving`);
      last = d;
    }
    assert.ok(arrived >= 0, `offset ${offset}: arrived`);
  }
});

test('a boss still goes out to a target inside its circle (#175)', () => {
  const { w, boss } = bossAlone();
  const c = w.map.boss, foe = spawn(w, 0, 'footman', { x: c.x + 5, z: c.z });
  foe.hp = foe.maxHp = 1e9; foe.attackTimer = 1e9; foe.order = 'hold'; foe.speed = 0;
  w.units.push(foe); boss.order = 'attack'; boss.target = foe.id;
  for (let i = 0; i < 100; i++) stepCombat(w, dt);
  assert.ok(distance(boss, foe) - 0.5 < 6 && boss.x > c.x + 0.5, 'the boss walked toward its target');
});
