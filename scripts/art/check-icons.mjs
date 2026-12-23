// Every id in icons.json (plus the fallback) must have icons/<id>.png at the right size; no PNG may be unreferenced.
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
const [json, dir, sharpDir] = process.argv.slice(2);
const sharp = createRequire(import.meta.url)(sharpDir);
const t = JSON.parse(readFileSync(json, 'utf8'));
const ids = new Set([...Object.values(t.icons), t.fallback]);
const files = new Set(readdirSync(dir).filter(f => f.endsWith('.png')).map(f => f.slice(0, -4)));
let bad = 0;
for (const id of ids) {
  if (!files.has(id)) { console.log('MISSING', id); bad++; continue; }
  const m = await sharp(path.join(dir, id + '.png')).metadata();
  const want = id.startsWith('unit_') ? 512 : 256;
  if (m.width !== want || m.height !== want) { console.log('BAD SIZE', id, m.width + 'x' + m.height); bad++; }
}
for (const f of files) if (!ids.has(f)) { console.log('UNREFERENCED', f); bad++; }
console.log(`${ids.size} ids, ${files.size} files, ${bad} problems`);
process.exit(bad ? 1 : 0);
