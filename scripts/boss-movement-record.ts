import { createWorld, spawn } from '../src/game/core';
import { stepCombat } from '../src/game/combat';

// Records the Iron Golem's movement tick by tick (#172): where the rules put it, with and without an enemy, and whether a step is pulled back by the circle.
// Usage: pnpm exec tsx scripts/boss-movement-record.ts [seconds]   (prints one summary per scenario and BOSS_TICK lines)
const seconds = Number(process.argv[2] ?? 12), dt = 0.05, ticks = Math.round(seconds / dt);
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

function run(name: string, setup: (w: ReturnType<typeof createWorld>, boss: any) => void) {
  const w = createWorld(), boss = w.units.find(u => u.kind === 'boss')!, centre = w.map.boss;
  w.units = [boss]; w.aiEnabled = false;
  setup(w, boss);
  let moved = 0, still = 0, reversals = 0, path = 0, lastDir: number | undefined, maxStep = 0, speedSum = 0, targetTicks = 0, atRim = 0;
  const start = { x: boss.x, z: boss.z };
  const radius = centre.radius - 2.5;
  console.log(`\n== ${name}: boss speed ${boss.speed} m/s, circle radius ${centre.radius}, rim for its body ${radius}, start (${boss.x.toFixed(2)}, ${boss.z.toFixed(2)})`);
  for (let i = 0; i < ticks; i++) {
    const before = { x: boss.x, z: boss.z };
    stepCombat(w, dt);
    const step = dist(boss, before);
    if (i < 3 || i % 100 === 0) console.log(`BOSS_TICK ${name} t=${(i * dt).toFixed(2)} pos=(${boss.x.toFixed(3)},${boss.z.toFixed(3)}) step=${step.toFixed(4)} stepSpeed=${(step / dt).toFixed(2)} facing=${boss.facing.toFixed(3)} target=${boss.target ?? boss.autoTarget ?? -1} fromCentre=${dist(boss, centre).toFixed(2)}`);
    if (step < 1e-4) still++; else {
      moved++; path += step; maxStep = Math.max(maxStep, step);
      const dir = Math.atan2(boss.x - before.x, boss.z - before.z);
      if (lastDir !== undefined) { let a = Math.abs(dir - lastDir); if (a > Math.PI) a = 2 * Math.PI - a; if (a > 2.5) reversals++; }
      lastDir = dir;
    }
    if (boss.target !== undefined || boss.autoTarget !== undefined) targetTicks++;
    if (dist(boss, centre) >= radius - 0.01) atRim++;
    speedSum += step / dt;
  }
  const net = dist(boss, start);
  console.log(`SUMMARY ${name}: ${ticks} ticks, moved ${moved}, still ${still}, path ${path.toFixed(2)} m, net ${net.toFixed(2)} m, mean step speed ${(speedSum / ticks).toFixed(2)} m/s, max step ${maxStep.toFixed(3)} m, direction reversals (> 143 deg) ${reversals}, ticks with a target ${targetTicks}, ticks at the rim ${atRim}, final (${boss.x.toFixed(2)}, ${boss.z.toFixed(2)})`);
}

run('alone-at-centre', () => {});
run('alone-1.5m-off', (_w, boss) => { boss.x += 1.5; });
run('alone-8m-off', (_w, boss) => { boss.x += 8; });
for (const [label, angle, reach] of [['enemy-at-rim', 0, -0.3], ['enemy-1m-inside-rim', 0.8, -1], ['enemy-5m-from-centre', 2.0, 'near']] as const) {
  run(label, (w, boss) => {
    const c = w.map.boss, r = reach === 'near' ? 5 : c.radius + (reach as number);
    const foe = spawn(w, 0, 'footman', { x: c.x + Math.cos(angle) * r, z: c.z + Math.sin(angle) * r });
    foe.hp = foe.maxHp = 1e9; foe.attackTimer = 1e9; foe.order = 'hold'; foe.speed = 0;
    w.units.push(foe);
    boss.order = 'attack'; boss.target = foe.id;
  });
}
