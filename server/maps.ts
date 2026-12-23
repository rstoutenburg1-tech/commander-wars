import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { formatProblem, importAuthoredMap, registerAuthoredMap } from '../src/game/maps';

/** Environment variable naming a directory of authored Map files (`--maps-dir` wins over it). */
export const MAPS_DIR_ENV = 'CW_MAPS_DIR';
/** An authored Map file in the directory is `<name>.map.json` (what Publish Map writes, ADR 0012). Other files, such as `<name>.obstacles.json`, are not Maps. */
export const MAP_FILE_SUFFIX = '.map.json';

export interface LoadedMaps {
  /** Names of the Maps registered, in file order. */
  accepted: string[];
  /** File names refused or unreadable, each with its reason lines. */
  refused: { file: string; reasons: string[] }[];
  /** Removes every Map this call registered. */
  unregister(): void;
}

/**
 * Registers the authored Maps of a directory beside the coded ones (ADR 0012, #164): each `*.map.json` file goes through the same
 * import as `pnpm map:import`. An accepted Map is registered; a refused file is reported and skipped, and the server starts anyway.
 * Log lines: `Map <name> loaded from <file> (<n> warnings)` (then one `  - WARNING: ...` line each), or
 * `Map file <file> refused; skipped:` followed by one `  - REFUSED: ...` line per reason.
 */
export function loadAuthoredMaps(directory: string, log: (line: string) => void = line => console.log(line)): LoadedMaps {
  const result: LoadedMaps = { accepted: [], refused: [], unregister: () => { for (const undo of undos.splice(0)) undo(); } };
  const undos: (() => void)[] = [];
  const refuse = (file: string, reasons: string[]) => {
    result.refused.push({ file, reasons });
    log(`Map file ${file} refused; skipped:`);
    for (const reason of reasons) log(`  - REFUSED: ${reason}`);
  };
  let files: string[];
  try { files = readdirSync(directory).filter(name => name.endsWith(MAP_FILE_SUFFIX)).sort(); }
  catch (error) { log(`Maps directory ${directory} cannot be read: ${error instanceof Error ? error.message : String(error)}`); return result; }
  for (const file of files) {
    let value: unknown;
    try { value = JSON.parse(readFileSync(path.join(directory, file), 'utf8')); }
    catch (error) { refuse(file, [`cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`]); continue; }
    const imported = importAuthoredMap(value);
    if (!imported.ok || !imported.map || !imported.name) { refuse(file, imported.refusals.map(formatProblem)); continue; }
    try { undos.push(registerAuthoredMap(imported.name, imported.map)); }
    catch (error) { refuse(file, [error instanceof Error ? error.message : String(error)]); continue; }
    result.accepted.push(imported.name);
    log(`Map ${imported.name} loaded from ${file} (${imported.warnings.length} warning${imported.warnings.length === 1 ? '' : 's'})`);
    for (const warning of imported.warnings) log(`  - WARNING: ${formatProblem(warning)}`);
  }
  if (!files.length) log(`Maps directory ${directory} has no ${MAP_FILE_SUFFIX} files`);
  return result;
}
