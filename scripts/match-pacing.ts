// Pacing harness: AI-vs-AI matches on the default Map. Usage: tsx scripts/match-pacing.ts [maxSeconds]
// The rules are deterministic, so "seeds" are difficulty mixes and alliance layouts.
import { createWorld, defaultSettings, step, type World } from '../src/game/core';
import { terrainBlocksAt } from '../src/game/maps';

export const SCENARIOS: Record<string, { difficulty: ('easy' | 'normal' | 'hard')[]; alliance?: number[]; closed?: number[] }> = {
  'normal x4': { difficulty: ['normal', 'normal', 'normal', 'normal'] },
  'mix e/n/h/n': { difficulty: ['easy', 'normal', 'hard', 'normal'] },
  'mix h/n/n/e': { difficulty: ['hard', 'normal', 'normal', 'easy'] },
  'normal 2v2': { difficulty: ['normal', 'normal', 'normal', 'normal'], alliance: [0, 1, 0, 1] },
  'normal 2v2 adj': { difficulty: ['normal', 'normal', 'normal', 'normal'], alliance: [0, 0, 1, 1] },
  'normal 2v2 mir': { difficulty: ['normal', 'normal', 'normal', 'normal'], alliance: [0, 1, 1, 0] },
  // Strength ordering: duels across the Map, then the same duel with the seats swapped.
  'duel easy-normal': { difficulty: ['easy', 'normal', 'normal', 'normal'], closed: [1, 3] },
  'duel normal-easy': { difficulty: ['normal', 'normal', 'easy', 'normal'], closed: [1, 3] },
  'duel normal-hard': { difficulty: ['normal', 'normal', 'hard', 'normal'], closed: [1, 3] },
  'duel hard-normal': { difficulty: ['hard', 'normal', 'normal', 'normal'], closed: [1, 3] },
  'duel easy-hard': { difficulty: ['easy', 'normal', 'hard', 'normal'], closed: [1, 3] },
  'duel hard-easy': { difficulty: ['hard', 'normal', 'easy', 'normal'], closed: [1, 3] },
};

export function runMatch(name: string, maxSeconds = 1800, trace = false) {
  const sc = SCENARIOS[name], settings = defaultSettings();
  settings.slots.forEach((slot, i) => { slot.controller = 'ai'; slot.difficulty = sc.difficulty[i]; if (sc.alliance) slot.alliance = sc.alliance[i]; if (sc.closed?.includes(i)) slot.controller = 'closed'; });
  const world: World = createWorld(settings);
  // PATCH='{"aiDifficulties.normal.baseAssault":220}' overrides Balance numbers for a sweep without editing the file.
  for (const [path, value] of Object.entries(JSON.parse(process.env.PATCH ?? '{}'))) {
    const keys = path.split('.'); let target: any = keys[0] === 'players' ? world : world.balance; for (const key of keys.slice(0, -1)) target = target[key]; target[keys[keys.length - 1]] = value;
  }
  const alive = (w: World) => new Set(w.units.filter(u => u.hp > 0 && !['base', 'gate', 'boss'].includes(u.kind)).map(u => u.id));
  let seen = alive(world), firstDeath = -1, firstCapture = -1, blocked = 0, captures = 0, nTicks = 0;
  const elim: Record<number, number> = {}, ownerBefore = world.territories.map(t => t.owner);
  const idleAtRiver: number[] = [];
  for (let tick = 0; tick < 20 * maxSeconds && world.winner === null; tick++) {
    step(world, 0.05);
    if (trace && tick % 1200 === 0) {
      const rows = world.players.filter(p => !p.eliminated).map(p => {
        const army = world.units.filter(u => u.hp > 0 && u.team === p.id && !['base', 'gate', 'boss', 'hero'].includes(u.kind)), b = world.map.territories[p.id].base;
        const d = army.length ? army.reduce((a, u) => a + Math.hypot(u.x - b.x, u.z - b.z), 0) / army.length : 0;
        const keep = world.units.find(u => u.team === p.id && u.kind === 'base');
        return `P${p.id}:${p.aiState[0]} n=${army.length} d=${d.toFixed(0)} g=${p.gold.toFixed(0)} T${p.tier} keep=${keep ? keep.hp.toFixed(0) : '-'}`;
      });
      console.log(`  t=${world.time.toFixed(0)} ${rows.join(' | ')}`);
    }
    if (tick % 10 === 0) {
      const now = alive(world);
      if (firstDeath < 0) for (const id of seen) if (!now.has(id)) { firstDeath = world.time; break; }
      for (const id of now) seen.add(id);
      for (const u of world.units) if (u.hp > 0 && u.kind !== 'base' && u.kind !== 'gate' && terrainBlocksAt(world.map, u.x, u.z)) blocked++;
      world.territories.forEach((t, i) => { if (t.kind !== 'home' && t.owner !== null && ownerBefore[i] !== t.owner) { captures++; if (firstCapture < 0) firstCapture = world.time; } ownerBefore[i] = t.owner; });
      world.players.forEach(p => { if (p.eliminated && elim[p.id] === undefined) elim[p.id] = world.time; });
      nTicks++;
    }
  }
  return { name, winner: world.winner, time: world.time, firstDeath, firstCapture, captures, blocked, elim, idleAtRiver, territories: world.territories.map(t => `${t.kind}:${t.owner}`).join(' ') };
}

if (process.argv[1]?.endsWith('match-pacing.ts')) {
  const max = Number(process.argv[2] ?? 1800), only = process.argv[3], trace = process.argv[4] === 'trace';
  for (const name of Object.keys(SCENARIOS).filter(n => !only || n === only)) {
    const r = runMatch(name, max, trace), f = (n: number) => n < 0 ? '-' : n.toFixed(0);
    console.log(`${name.padEnd(14)} winner=${r.winner} t=${f(r.time)} firstDeath=${f(r.firstDeath)} firstCapture=${f(r.firstCapture)} captures=${r.captures} blocked=${r.blocked} elim=${JSON.stringify(Object.fromEntries(Object.entries(r.elim).map(([k, v]) => [k, +v.toFixed(0)])))}`);
  }
}
