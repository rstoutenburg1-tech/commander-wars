import { readFileSync } from 'node:fs';
import { checkObstacles, MAPS, parseObstacleFile } from '../src/game/maps';

// Usage: pnpm obstacles:check <map> <file>
// Exits 0 when the file can be used with the Map, 1 with the offending obstacle ids on stdout (and the reasons on stderr), 2 on bad usage.
const [mapName, file] = process.argv.slice(2);
if (!mapName || !file || process.argv.length > 4) { console.error('Usage: pnpm obstacles:check <map> <file>'); process.exit(2); }
const map = Object.hasOwn(MAPS, mapName) ? MAPS[mapName] : undefined;
if (!map) { console.error(`Unknown Map: ${mapName}`); process.exit(2); }
let value: unknown;
try { value = JSON.parse(readFileSync(file, 'utf8')); } catch (error) { console.error(`Cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`); process.exit(1); }
const parsed = parseObstacleFile(value, mapName);
const problems = parsed.file ? checkObstacles(map, parsed.file).problems : parsed.problems;
if (problems.length === 0) { console.log(`${file}: ${parsed.file!.obstacles.length} obstacles OK for Map ${mapName}`); process.exit(0); }
for (const problem of problems) console.error(problem.message);
const ids = [...new Set(problems.flatMap(problem => problem.id ? [problem.id] : []))].sort();
console.log(ids.length ? `offending: ${ids.join(' ')}` : 'offending: (the file as a whole)');
process.exit(1);
