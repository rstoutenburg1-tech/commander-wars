import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { checkObstacles, MAPS, parseObstacleFile, type ObstacleFile, type ObstacleProblem } from '../src/game/maps';

/** Environment variable naming a directory of `<map>.obstacles.json` files. It wins over the repo's `maps/` directory. */
export const OBSTACLES_DIR_ENV = 'CW_OBSTACLES_DIR';
/** The repo's own obstacle files: `maps/<name>.obstacles.json` at the repo root. */
export const REPO_OBSTACLES_DIR = fileURLToPath(new URL('../maps/', import.meta.url));

export function obstacleFileName(mapName: string) { return `${mapName}.obstacles.json`; }

/** The file to read for a Map: `<dir>/<name>.obstacles.json` in the first directory that has it (override first, then the repo). */
export function findObstacleFile(mapName: string, directories: readonly (string | undefined)[]): string | undefined {
  if (!/^[\w.-]+$/.test(mapName) || mapName.includes('..')) return undefined;
  for (const directory of directories) {
    if (!directory) continue;
    const file = path.join(directory, obstacleFileName(mapName));
    if (existsSync(file)) return file;
  }
  return undefined;
}

export interface ObstacleLoad { file?: ObstacleFile; source?: string; problems: ObstacleProblem[] }

/** Reads and checks one obstacle file for a Map. `file` is set only when it is present, well formed and passes checkObstacles. A missing path is no obstacles and no problems. */
export function loadObstacleFile(mapName: string, source: string | undefined): ObstacleLoad {
  const map = MAPS[mapName];
  if (!source || !map) return { problems: [] };
  let value: unknown;
  try { value = JSON.parse(readFileSync(source, 'utf8')); }
  catch (error) { return { source, problems: [{ message: `Cannot read ${source}: ${error instanceof Error ? error.message : String(error)}` }] }; }
  const parsed = parseObstacleFile(value, mapName);
  if (!parsed.file) return { source, problems: parsed.problems };
  const check = checkObstacles(map, parsed.file);
  return check.ok ? { file: parsed.file, source, problems: [] } : { source, problems: check.problems };
}

/** Where a server looks for obstacle files: the override directory (option or CW_OBSTACLES_DIR) first, then the repo. */
export function obstacleDirectories(override?: string, repoDirectory: string | undefined = REPO_OBSTACLES_DIR) { return [override, repoDirectory]; }

/**
 * Obstacles for a new match: the checked file or undefined. A refused file is logged (one line per problem) and the
 * match starts without obstacles.
 */
export function obstaclesForMatch(mapName: string, override: string | undefined, repoDirectory: string | undefined, log: (line: string) => void = line => console.warn(line)): ObstacleFile | undefined {
  const load = loadObstacleFile(mapName, findObstacleFile(mapName, obstacleDirectories(override, repoDirectory)));
  if (load.problems.length) {
    log(`Obstacles file ${load.source} refused; the match starts without obstacles:`);
    for (const problem of load.problems) log(`  - ${problem.message}`);
  }
  return load.file;
}
