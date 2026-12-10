import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/game/world';
import { MAPS } from '../src/game/maps';
const MAP = MAPS.default;
import { supportReason, useSupport } from '../src/game/support';
import { homeStructure } from '../src/game/structures';
test('an enemy keep prevents field resupply even without defending troops', () => {
  const w = createWorld(), p = w.players[0], h = w.units.find(u => u.team === 0 && u.kind === 'hero')!, keep = w.units.find(u => u.team === 1 && u.kind === 'base')!;
  w.units = [h, keep]; homeStructure(w, 0, 'crafting')!.level = 1; p.gold = p.wood = p.ore = 1000;
  Object.assign(h, { x: MAP.territories[1].base.x + 12, z: MAP.territories[1].base.z, hp: 500 });
  assert.match(supportReason(w, 0, 'resupply')!, /Withdraw/); assert.equal(useSupport(w, 0, 'resupply'), false);
  assert.equal(p.gold, 1000); h.x = MAP.territories[1].base.x + 23;
  assert.equal(useSupport(w, 0, 'resupply'), true);
});
