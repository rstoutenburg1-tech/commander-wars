import assert from 'node:assert/strict';
import { applyAction, createWorld, defaultSettings, spawn, step, walkable, type Point, type World } from '../../src/game/core';
import { unitDefinition, type Kind } from '../../src/game/units';
import { SET_UPS, type SetUp } from './foot-fights';
import { lit } from './lit';

/** What the fights of the shooter kinds (ADR 0018) need besides `foot-fights`. */

/** Twelve set-ups that begin with the two fronts a few metres apart: the men have reached each other. */
export const CONTACT: readonly SetUp[] = SET_UPS.map((setUp, i) => ({ ...setUp, gap: [3, 6, 9][Math.floor(i / 2) % 3], aside: 0 }));

/** Open ground for a Tower with 44 m to every side, the same for every fight. */
let site: Point | undefined;
function openGround(w: World): Point {
  for (let r = 0; r < 220 && !site; r += 4) for (let i = 0; i < 24 && !site; i++) {
    const c = { x: 60 + r * Math.cos(i / 24 * Math.PI * 2), z: 60 + r * Math.sin(i / 24 * Math.PI * 2) };
    if (Array.from({ length: 23 * 23 }, (_, k) => ({ x: (k % 23) * 4 - 44, z: Math.floor(k / 23) * 4 - 44 })).every(o => Math.hypot(o.x, o.z) > 44 || walkable({ x: c.x + o.x, z: c.z + o.z }, w.map, w.structures, w.units))) site = c;
  }
  assert.ok(site, 'open ground for a Tower');
  return site;
}

/** As `kingdom-towers`: four of a kind on a stone Tower against twenty on the ground sent to it from `far` metres at `angle`; true when the twenty are dead and a man on the Tower lives. */
function holds(kind: Kind, far: number, angle: number): boolean {
  const w = lit(createWorld({ ...defaultSettings(), mode: 'kingdom' }));
  for (const p of w.players) { p.tier = 1; p.controller = 'human'; }
  for (const u of w.units) if (u.kind === 'hero') { u.hp = 0; w.players[u.team].respawn = 0; }
  const c = openGround(w), tower = spawn(w, 0, 'stonetower', c, -1);
  tower.footprint = { ...unitDefinition('stonetower').footprint!, yaw: 0 };
  const up = Array.from({ length: 4 }, (_, i) => spawn(w, 0, kind, { x: c.x + i * 1.5 - 2, z: c.z + 6 }, 1));
  for (const u of up) assert.equal(applyAction(w, 0, { type: 'garrison', unit: u.id, tower: tower.id }), true);
  const sin = Math.sin(angle), cos = Math.cos(angle);
  const foes = Array.from({ length: 20 }, (_, i) => {
    const out = far + Math.floor(i / 5) * 1.5, side = (i % 5 - 2) * 1.5;
    const u = spawn(w, 1, kind, { x: c.x + sin * out + cos * side, z: c.z + cos * out - sin * side }, 1); u.goal = { x: u.x, z: u.z }; return u;
  });
  assert.equal(applyAction(w, 1, { type: 'order', ids: foes.map(u => u.id), order: 'advance', point: { x: c.x + sin * 3, z: c.z + cos * 3 }, regiments: [1] }), true);
  for (let i = 0; i < 20 * 120 && up.some(u => u.hp > 0) && foes.some(u => u.hp > 0); i++) step(w, 0.05);
  return up.some(u => u.hp > 0) && foes.every(u => u.hp <= 0);
}

/** How many of twelve set-ups the Tower's four win. */
export const garrisonWins = (kind: Kind) => Array.from({ length: 12 }, (_, i) => holds(kind, [12, 18, 26, 36][i % 4], i / 12 * Math.PI * 2 + 0.13)).filter(Boolean).length;
