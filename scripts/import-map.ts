import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { exportMap } from '../src/game/core';
import { formatProblem, importAuthoredMap, registerAuthoredMap } from '../src/game/maps';
import { loadObstacleFile } from '../server/obstacles';

// Usage: pnpm map:import <file> [--out <dir>] [--obstacles <file>] [--grid <file|->]
// Reads an authored Map file (ADR 0012), derives its Terrain kinds and walk grid, checks it, and writes the Map the server can load to
// <out>/<name>.map.json (default dist/maps). Prints one list of refusals (REFUSED) and warnings (WARNING). Exits 0 when the Map is usable and 1 when refused.
// --grid <file> writes the derived walk grid for the editor overlay as JSON ({ name, origin, walkCell, walkColumns, walkRows, walkableGround }); `--grid -` prints it to stdout (the list then goes to stderr).
const args = process.argv.slice(2);
let input: string | undefined, out = 'dist/maps', obstacles: string | undefined, grid: string | undefined;
for (let i = 0; i < args.length; i++) {
  const [flag, inline] = args[i].startsWith('--') ? args[i].split(/=(.*)/s, 2) : [args[i], undefined];
  const value = () => inline ?? args[++i];
  if (flag === '--out') out = value() ?? out;
  else if (flag === '--obstacles') obstacles = value();
  else if (flag === '--grid') grid = value();
  else if (flag.startsWith('--')) { console.error(`Unknown option ${flag}`); process.exit(2); }
  else input = args[i];
}
if (!input) { console.error('Usage: pnpm map:import <file> [--out <dir>] [--obstacles <file>] [--grid <file|->]'); process.exit(2); }
const log = grid === '-' ? console.error : console.log;

let value: unknown;
try { value = JSON.parse(await readFile(input, 'utf8')); }
catch (error) { console.error(`REFUSED: cannot read ${input}: ${error instanceof Error ? error.message : String(error)}`); process.exit(1); }

const result = importAuthoredMap(value);
for (const problem of result.refusals) log(`REFUSED: ${formatProblem(problem)}`);
for (const problem of result.warnings) log(`WARNING: ${formatProblem(problem)}`);
if (!result.ok || !result.map || !result.name) { log(`Map ${result.name ?? input} refused (${result.refusals.length} refusal${result.refusals.length === 1 ? '' : 's'}, ${result.warnings.length} warning${result.warnings.length === 1 ? '' : 's'})`); process.exit(1); }

registerAuthoredMap(result.name, result.map);
const load = loadObstacleFile(result.name, obstacles);
if (load.problems.length) {
  for (const problem of load.problems) log(`REFUSED: obstacles ${load.source}: ${problem.message}`);
  log(`Map ${result.name} refused (obstacles)`);
  process.exit(1);
}
const data = exportMap(result.name, load.file);
const file = path.join(out, `${result.name}.map.json`);
await mkdir(out, { recursive: true });
await writeFile(file, JSON.stringify(data) + '\n');
if (grid) {
  const { origin, walkCell, walkColumns, walkRows } = data.terrain.grid;
  const text = JSON.stringify({ name: result.name, origin, walkCell, walkColumns, walkRows, walkableGround: data.terrain.walkableGround }) + '\n';
  if (grid === '-') process.stdout.write(text); else await writeFile(grid, text);
}
log(`wrote ${file}${load.file ? ` (with ${load.file.obstacles.length} obstacles from ${load.source})` : ''}: usable, ${result.warnings.length} warning${result.warnings.length === 1 ? '' : 's'}`);
