import assert from 'node:assert/strict';
import test from 'node:test';
import { command, commandRegiment, createWorld, distance, routeOnMap, spawn, step, walkable, type Point, type Unit, type World } from '../src/game/core';
import { cloneMap, gateOpeningHalf, gateWallStrips, GATE_BODY_HALF_WIDTH, GATE_WALL_THICKNESS, MAPS, MIN_GATE_OPENING, validateMap } from '../src/game/maps';
import { blockingGate, gateInTheWay, gateSide, gatePosition, moveWithGates } from '../src/game/structures';
import { formationSlot } from '../src/game/combat';

const MAP = MAPS.default;
const SITES = [0, 1, 2, 3];
const STRIPS = gateWallStrips(MAP);

function inside(p: Point, polygon: readonly Point[]) {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) hit = !hit;
  }
  return hit;
}
const inStrip = (p: Point) => STRIPS.some(strip => inside(p, strip));
/** Well inside a wall: within 0.8 m of a wall line and 0.25 m or more along it from its inner end. A step may graze a strip's corner by a few centimetres (the grid samples paths every half metre); it never passes through. */
const DEEP = MAP.fortifications!.flatMap(f => f.gateWall);
function deepInWall(p: Point) {
  return DEEP.some(line => {
    const a = line[0], b = line[line.length - 1], length = distance(a, b), dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
    const along = (p.x - a.x) * dx + (p.z - a.z) * dz, across = Math.abs(-(p.x - a.x) * dz + (p.z - a.z) * dx);
    return along >= 0.25 && along <= length && across <= 0.8;
  });
}
/** A point in the frame of a Territory's gate: `u` along the lane towards the base, `v` across it (the wall runs along v). */
function frame(site: number) {
  const gate = MAP.gates[site], base = MAP.territories[site].base, length = Math.hypot(base.x - gate.x, base.z - gate.z);
  const along = { x: (base.x - gate.x) / length, z: (base.z - gate.z) / length }, across = { x: -along.z, z: along.x };
  return (u: number, v: number): Point => ({ x: gate.x + along.x * u + across.x * v, z: gate.z + along.z * u + across.z * v });
}
const planeOffset = (site: number, p: Point) => Math.abs(distance(p, gatePosition(site, MAP)) ** 2 - gateSide(site, p, MAP) ** 2) ** 0.5;

/** A World with only the given units' gate (alive and closed, or destroyed), no AI and nothing else. */
function quietWorld(site: number, gate: 'closed' | 'open' | 'destroyed') {
  const world = createWorld();
  world.aiEnabled = false;
  for (const player of world.players) player.production.interval = 0;
  const g = world.gates.find(entry => entry.site === site)!, gateUnit = world.units.find(unit => unit.id === g.id)!;
  world.units = gate === 'destroyed' ? [] : [gateUnit];
  world.structures = [];
  for (const other of world.gates) { other.mode = 'heldOpen'; other.open = true; }
  g.mode = gate === 'open' ? 'heldOpen' : 'locked'; g.open = gate === 'open';
  return { world, g, gateUnit };
}
/** Steps the world, calling `each` after every tick. */
function run(world: World, seconds: number, each?: () => boolean | void) {
  for (let tick = 0; tick < seconds * 20; tick++) { step(world, 0.05); if (each?.()) return tick / 20; }
  return undefined;
}

test('the gate wall is blocked ground along its whole line, ends in rock, and leaves only the opening', () => {
  for (const f of MAP.fortifications!) {
    const at = frame(f.territory);
    for (const sign of [1, -1]) {
      for (let v = GATE_BODY_HALF_WIDTH + 0.3; v <= 36; v += 0.5) {
        for (const u of [-0.9, 0, 0.9]) assert.equal(walkable(at(u, sign * v), MAP, [], []), false, `Territory ${f.territory} wall at u=${u} v=${sign * v}`);
      }
      // The opening and the ground either side of the wall's thickness stay open.
      for (let v = 0; v <= GATE_BODY_HALF_WIDTH - 0.3; v += 0.5) assert.equal(walkable(at(0, sign * v), MAP, [], []), true, `opening at ${sign * v}`);
      for (const v of [10, 20, 28]) for (const u of [-GATE_WALL_THICKNESS / 2 - 0.6, GATE_WALL_THICKNESS / 2 + 0.6]) assert.equal(walkable(at(u, sign * v), MAP, [], []), true, `bank at u=${u} v=${sign * v}`);
    }
    assert.ok(Math.abs(gateOpeningHalf(MAP, f.territory)! - GATE_BODY_HALF_WIDTH) < 0.05);
  }
});

test('the four gate wall strips are exact turns of one another', () => {
  assert.equal(STRIPS.length, 8);
  // fortifications are listed per Territory; strips follow that order, two per Territory. Territory 3 turns into 0, 0 into 1, 1 into 2.
  const turn = (p: Point) => ({ x: -p.z, z: p.x });
  const per = (site: number) => STRIPS.slice(site * 2, site * 2 + 2);
  for (const [from, to] of [[3, 0], [0, 1], [1, 2]]) assert.deepEqual(per(from).map(strip => strip.map(turn)), per(to));
});

for (const site of SITES) {
  for (const bank of [1, -1]) {
    test(`Territory ${site}: with the gate destroyed a unit from the ${bank > 0 ? 'left' : 'right'} bridge landing reaches the base through the opening and never touches the wall`, () => {
      const { world } = quietWorld(site, 'destroyed'), at = frame(site);
      const unit = spawn(world, site, 'footman', at(-6, bank * 23), 0), goal = MAP.territories[site].regimentAnchor;
      command(world, new Set([unit.id]), 'move', goal);
      let crossed: number | undefined, previousSide = gateSide(site, unit, MAP);
      const arrived = run(world, 90, () => {
        assert.equal(inStrip(unit), false, `unit inside the wall at (${unit.x.toFixed(2)}, ${unit.z.toFixed(2)})`);
        const side = gateSide(site, unit, MAP);
        if (previousSide * side < 0) crossed = Math.sqrt(Math.max(0, distance(unit, gatePosition(site, MAP)) ** 2 - side ** 2));
        previousSide = side;
        return distance(unit, goal) < 1.5;
      });
      assert.notEqual(arrived, undefined, `did not reach the base (at ${unit.x.toFixed(1)}, ${unit.z.toFixed(1)})`);
      assert.notEqual(crossed, undefined, 'never crossed the gate line');
      assert.ok(crossed! <= GATE_BODY_HALF_WIDTH + 0.5, `crossed the gate line ${crossed!.toFixed(2)} m from the gate centre, outside the opening`);
    });
  }
}

test('a straight-line move across the wall is routed through the opening, and a single step across it is refused', () => {
  for (const site of SITES) {
    const at = frame(site);
    for (const v of [-25, -12, 12, 25]) {
      const from = at(-6, v), to = at(6, v), route = routeOnMap(from, to, MAP);
      let crossing: number | undefined;
      for (let i = 0; i + 1 < route.length; i++) for (let k = 0; k <= 40; k++) {
        const p = { x: route[i].x + (route[i + 1].x - route[i].x) * k / 40, z: route[i].z + (route[i + 1].z - route[i].z) * k / 40 };
        assert.equal(inStrip(p), false, `route of Territory ${site} at v=${v} passes through the wall at (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`);
        if (k > 0 && gateSide(site, p, MAP) * gateSide(site, route[i], MAP) < 0) crossing = planeOffset(site, p);
      }
      assert.ok(crossing !== undefined && crossing <= GATE_BODY_HALF_WIDTH + 0.5, `route crosses the gate line at ${crossing}`);
      // One long step straight across never lands on the far side.
      const { world } = quietWorld(site, 'destroyed'), mover = spawn(world, site, 'footman', from, 0), before = { ...from };
      moveWithGates(world, mover, to, 12);
      assert.ok(gateSide(site, mover, MAP) < 0 && !inStrip(mover) || distance(mover, before) > 0, 'unit stepped through the wall');
      assert.ok(gateSide(site, mover, MAP) < 0, 'a 12 m step across the wall landed on the far side');
    }
  }
});

test('no step of any direction and length passes through a wall strip, diagonals included', () => {
  for (const site of SITES) {
    const at = frame(site), { world } = quietWorld(site, 'destroyed'), unit = spawn(world, site, 'footman', at(0, 10), 0);
    let tried = 0;
    for (const v of [-30, -20, -9, -6, 6, 9, 20, 30]) for (let angle = 0; angle < 360; angle += 7.5) for (const length of [0.5, 1, 1.5, 2, 3, 5]) {
      const a = at((Math.round(angle / 7.5) % 2 ? 1 : -1) * (1.3 + (Math.round(angle / 7.5) % 3) * 0.5), v);
      if (!walkable(a, MAP, [], [])) continue;
      unit.x = a.x; unit.z = a.z; unit.navigationRoute = undefined;
      const start = { x: unit.x, z: unit.z };
      const target = { x: a.x + Math.cos(angle * Math.PI / 180) * length, z: a.z + Math.sin(angle * Math.PI / 180) * length };
      moveWithGates(world, unit, target, length);
      tried++;
      if (Math.abs(v) > GATE_BODY_HALF_WIDTH + 1) assert.ok(gateSide(site, unit, MAP) * gateSide(site, start, MAP) > 0, `step ${angle} deg ${length} m from v=${v} went to the far side of the wall`);
      assert.equal(inStrip(unit), false, `step ${angle} deg ${length} m from v=${v} ended in the wall`);
      for (let k = 1; k <= 20; k++) assert.equal(deepInWall({ x: start.x + (unit.x - start.x) * k / 20, z: start.z + (unit.z - start.z) * k / 20 }), false, `step ${angle} deg ${length} m from v=${v}: path from (${start.x.toFixed(2)}, ${start.z.toFixed(2)}) to (${unit.x.toFixed(2)}, ${unit.z.toFixed(2)}) crosses the wall`);
    }
    assert.ok(tried > 500);
  }
});

for (const site of SITES) {
  test(`Territory ${site}: with the gate closed nothing crosses the gate line anywhere, friend or foe, any troop kind`, () => {
    const { world, gateUnit } = quietWorld(site, 'closed'), at = frame(site), units: Unit[] = [];
    const hp = gateUnit.hp;
    for (const v of [-27, -22, -14, -7, -3, 0, 3, 7, 14, 22, 27]) {
      const team = v % 2 === 0 ? site : (site + 1) % 4, kind = (['footman', 'knight', 'archer', 'hero'] as const)[Math.abs(v) % 4];
      const unit = spawn(world, team, kind, at(-8, v), 0);
      units.push(unit);
      command(world, new Set([unit.id]), 'move', at(12, v));
    }
    run(world, 60, () => {
      for (const unit of units) {
        assert.ok(gateSide(site, unit, MAP) <= 0.05, `unit ${unit.id} crossed the closed gate line`);
        assert.equal(inStrip(unit), false);
      }
    });
    assert.equal(gateUnit.hp, hp, 'moving units never attack the gate');
  });
}

test('a regiment of forty in line formation gets through the open gate from the lane centre and from either side of the lane, in bounded time, none stuck', t => {
  const times: string[] = [];
  for (const site of SITES) for (const v of [0, 15, -15]) {
    const { world } = quietWorld(site, 'open'), at = frame(site), count = 40;
    const facing = Math.atan2(MAP.territories[site].base.x - MAP.gates[site].x, MAP.territories[site].base.z - MAP.gates[site].z);
    const troops = Array.from({ length: count }, (_, index) => {
      const slot = formationSlot('line', index, count, facing, world.balance), centre = at(-45, v);
      return spawn(world, site, 'footman', { x: centre.x + slot.x, z: centre.z + slot.z }, 0);
    });
    commandRegiment(world, site, 0, 'move', MAP.territories[site].regimentAnchor);
    const slots = troops.map(unit => ({ ...unit.goal }));
    const done = run(world, 120, () => {
      for (const unit of troops) assert.equal(inStrip(unit), false, `a soldier stands in the wall of Territory ${site}`);
      return troops.every(unit => gateSide(site, unit, MAP) > 0) && troops.every((unit, i) => distance(unit, unit.goal) < 1.5 && distance(unit.goal, slots[i]) < 40);
    });
    assert.notEqual(done, undefined, `Territory ${site} regiment (lane offset ${v}) not through in 120 s: ${troops.filter(unit => gateSide(site, unit, MAP) <= 0 || distance(unit, unit.goal) >= 1.5).length} still out, stuck ${troops.filter(unit => (unit.navigationStuck?.ticks ?? 0) > 20).length}`);
    assert.ok(done! < 100, `took ${done}s`);
    times.push(`T${site} v=${v}: ${done}s`);
  }
  t.diagnostic(`seconds for the whole regiment to pass and reform: ${times.join("; ")}`);
});

test('the closed gate still seals the opening, and its line of sight still spans the whole gate line', () => {
  const { world, g } = quietWorld(3, 'closed'), at = frame(3);
  assert.equal(blockingGate(world, at(-3, 0), at(3, 0))?.id, g.id);
  assert.equal(blockingGate(world, at(-3, 4.5), at(3, 4.5))?.id, g.id);
  assert.equal(blockingGate(world, at(-3, 11), at(3, 11)), undefined, 'the wall, not the gate, stops a step at 11 m');
  assert.equal(gateInTheWay(world, at(-3, 11), at(3, 11))?.id, g.id, 'but an arrow still cannot cross a closed gate line');
  g.mode = 'heldOpen'; g.open = true;
  assert.equal(blockingGate(world, at(-3, 0), at(3, 0)), undefined);
  assert.equal(gateInTheWay(world, at(-3, 11), at(3, 11)), undefined);
});

test('the opening is wide enough: a bridge, the widest soldier and the stated minimum', () => {
  const world = createWorld(), widest = Math.max(...(['hero', 'footman', 'archer', 'musketeer', 'knight'] as const).map(kind => world.balance.stats[kind].radius));
  assert.equal(GATE_BODY_HALF_WIDTH, world.balance.stats.gate.radius);
  assert.ok(MIN_GATE_OPENING >= 4 * widest, 'room for two of the widest soldiers abreast with space between');
  assert.ok(MIN_GATE_OPENING >= Math.max(...MAP.terrain!.bridges!.map(bridge => 'path' in bridge ? bridge.width : 0)), 'no narrower than a bridge, which regiments already cross');
  for (const f of MAP.fortifications!) assert.ok(distance(f.gateWall[0][0], f.gateWall[1][0]) >= MIN_GATE_OPENING);
});

test('validateMap rejects a walkable gap between a wall and the Gate, a wall that stops short of rock, and a too narrow opening', () => {
  assert.deepEqual(validateMap(MAP), []);
  const at = frame(1);
  const inner = cloneMap(MAP);
  inner.fortifications![1].gateWall[0][0] = at(0, 8);
  assert.match(validateMap(inner).join('\n'), /Gate wall 0 of Territory 1 starts 8 m from the Gate's centre, leaving a walkable gap of 3 m between the wall and the Gate's body/);
  const other = cloneMap(MAP);
  other.fortifications![1].gateWall[1][0] = at(0, -9);
  assert.match(validateMap(other).join('\n'), /Gate wall 1 of Territory 1 starts 9 m from the Gate's centre, leaving a walkable gap of 4 m/);
  // Outer end: on the lane's edge, short of the rock.
  const outer = cloneMap(MAP);
  const line = outer.fortifications![1].gateWall[0];
  line[line.length - 1] = at(0, 31.5);
  assert.match(validateMap(outer).join('\n'), /Gate wall 0 of Territory 1 ends at \([-\d.]+, [-\d.]+\), less than 1\.5 m inside rock: a walkable gap at its end/);
  const open = cloneMap(MAP);
  open.fortifications![1].gateWall[1][open.fortifications![1].gateWall[1].length - 1] = at(0, -25);
  assert.match(validateMap(open).join('\n'), /Gate wall 1 of Territory 1 ends at .*, which is not on a cliff/);
  const narrow = cloneMap(MAP);
  narrow.fortifications![1].gateWall[0][0] = at(0, 3);
  narrow.fortifications![1].gateWall[1][0] = at(0, -3);
  assert.match(validateMap(narrow).join('\n'), /Gate of Territory 1 has an opening 6 m wide, narrower than the 8 m a regiment needs to pass/);
  const off = cloneMap(MAP);
  off.fortifications![2].gateWall[0] = [{ x: 150, z: -120 }, { x: 120, z: -150 }];
  assert.match(validateMap(off).join('\n'), /Gate wall 0 of Territory 2 starts at \(150, -120\), which is not on the gate line/);
});
