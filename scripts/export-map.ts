import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { exportMap } from '../src/game/core';
import { MAPS } from '../src/game/maps';
import { findObstacleFile, loadObstacleFile, obstacleDirectories, OBSTACLES_DIR_ENV } from '../server/obstacles';

// Usage: pnpm map:export [name] [--out <dir>] [--obstacles <file>]
// The obstacle file is baked into the walkability grids: --obstacles <file>, else <CW_OBSTACLES_DIR>/<name>.obstacles.json, else maps/<name>.obstacles.json in the repo when present.
const args = process.argv.slice(2);
let name = 'default', out = 'dist/maps', obstacles: string | undefined;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') out = args[++i] ?? out;
  else if (args[i].startsWith('--out=')) out = args[i].slice(6);
  else if (args[i] === '--obstacles') obstacles = args[++i];
  else if (args[i].startsWith('--obstacles=')) obstacles = args[i].slice(12);
  else name = args[i];
}
const source = obstacles ?? (Object.hasOwn(MAPS, name) ? findObstacleFile(name, obstacleDirectories(process.env[OBSTACLES_DIR_ENV])) : undefined);
const load = loadObstacleFile(name, source);
if (load.problems.length) {
  console.error(`Obstacles file ${load.source} refused:`);
  for (const problem of load.problems) console.error(`  - ${problem.message}`);
  process.exit(1);
}
const file = path.join(out, `${name}.map.json`);
await mkdir(out, { recursive: true });
await writeFile(file, JSON.stringify(exportMap(name, load.file)) + '\n');
console.log(`wrote ${file}${load.file ? ` (with ${load.file.obstacles.length} obstacles from ${load.source})` : ''}`);
