import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { exportMap } from '../src/game/core';

// Usage: pnpm map:export [name] [--out <dir>]
const args = process.argv.slice(2);
let name = 'default', out = 'dist/maps';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') out = args[++i] ?? out;
  else if (args[i].startsWith('--out=')) out = args[i].slice(6);
  else name = args[i];
}
const file = path.join(out, `${name}.map.json`);
await mkdir(out, { recursive: true });
await writeFile(file, JSON.stringify(exportMap(name)) + '\n');
console.log(`wrote ${file}`);
