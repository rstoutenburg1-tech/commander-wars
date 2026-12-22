// Contact sheet of icons at 64 and 128 px on a mid-grey ground. Usage: node preview-icons.mjs <iconsDir> <out.png> <prefix,prefix,...>
import { createRequire } from 'node:module';
import { readdirSync } from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const base = path.resolve('node_modules/.pnpm');
const sharp = require(path.join(base, readdirSync(base).find(n => n.startsWith('sharp@')), 'node_modules', 'sharp'));
const [dir, out, prefixes] = process.argv.slice(2);
const files = readdirSync(dir).filter(f => f.endsWith('.png') && prefixes.split(',').some(p => f.startsWith(p)));
const per = 8, cellW = 140;
const rowsN = Math.ceil(files.length / per);
const comps = [];
for (let i = 0; i < files.length; i++) {
  const x = (i % per) * cellW + 4, y = Math.floor(i / per) * 200 + 4;
  const p = path.join(dir, files[i]);
  comps.push({ input: await sharp(p).resize(128, 128).toBuffer(), left: x, top: y });
  comps.push({ input: await sharp(p).resize(64, 64).toBuffer(), left: x, top: y + 132 });
  comps.push({ input: await sharp(p).resize(32, 32).toBuffer(), left: x + 70, top: y + 132 });
}
await sharp({ create: { width: per * cellW, height: rowsN * 200, channels: 3, background: '#555' } }).composite(comps).png().toFile(out);
console.log(files.length + ' icons');
