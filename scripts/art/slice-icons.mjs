// Slice a generated icon sheet (grid of cells) into one PNG per icon id.
// Usage: node scripts/art/slice-icons.mjs --sheet <png> --cols 4 --rows 4 --ids a,b,-,c --out <dir> [--size 256] [--key magenta] [--inset 6]
// "-" in --ids skips a cell. Gutters (light lines between cells) are detected; if the count is wrong the sheet is split evenly.
import { createRequire } from 'node:module';
import { readdirSync, mkdirSync } from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
function loadSharp() {
  try { return require('sharp'); } catch { /* pnpm layout */ }
  const base = path.resolve('node_modules/.pnpm');
  const dir = readdirSync(base).find(n => n.startsWith('sharp@'));
  return require(path.join(base, dir, 'node_modules', 'sharp'));
}
const sharp = loadSharp();
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1]]] : a), []));
const rects = args.rects ? args.rects.split(';').map(r => r.split(',').map(Number)) : null; // cx,cy,side per id (sheets that ignore the grid)
const cols = Number(args.cols ?? 1), rows = Number(args.rows ?? 1), size = Number(args.size ?? 256), inset = Number(args.inset ?? 6);
const ids = args.ids.split(',');
mkdirSync(args.out, { recursive: true });
const { data, info } = await sharp(args.sheet).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height;
const px = (x, y, c) => data[(y * W + x) * 3 + c];
const light = (x, y) => Math.min(px(x, y, 0), px(x, y, 1), px(x, y, 2)) > 200;
function runs(len, isGutter) {
  const out = []; let start = -1;
  for (let i = 0; i <= len; i++) {
    const g = i === len ? true : isGutter(i);
    if (!g && start < 0) start = i;
    if (g && start >= 0) { if (i - start > len / 20) out.push([start, i]); start = -1; }
  }
  return out;
}
const dark = (x, y) => Math.max(px(x, y, 0), px(x, y, 1), px(x, y, 2)) < Number(args.dark ?? 17);
const colG = x => { let n = 0; for (let y = 0; y < H; y += 4) if (light(x, y)) n++; return n > (H / 4) * 0.9; };
const rowG = y => { let n = 0; for (let x = 0; x < W; x += 4) if (light(x, y)) n++; return n > (W / 4) * 0.9; };
let cr = [], rr = [];
const evenUsed = [];
if (!rects) {
cr = runs(W, colG); rr = runs(H, rowG);
if (cr.length !== cols || rr.length !== rows) {
  const colD = x => { let n = 0; for (let y = 0; y < H; y += 4) if (dark(x, y)) n++; return n > (H / 4) * 0.92; };
  const rowD = y => { let n = 0; for (let x = 0; x < W; x += 4) if (dark(x, y)) n++; return n > (W / 4) * 0.92; };
  const c2 = runs(W, colD), r2 = runs(H, rowD);
  if (c2.length === cols && r2.length === rows) { cr = c2; rr = r2; }
}
const even = (len, n) => Array.from({ length: n }, (_, i) => [Math.round(i * len / n), Math.round((i + 1) * len / n)]);
if (cr.length !== cols) { cr = even(W, cols); evenUsed.push('cols'); }
if (rr.length !== rows) { rr = even(H, rows); evenUsed.push('rows'); }
}
if (!rects) console.log(`${path.basename(args.sheet)} ${W}x${H} cells ${cols}x${rows}${evenUsed.length ? ' (even split: ' + evenUsed + ')' : ' (gutters detected)'}`);
const nCells = rects ? rects.length : rows * cols;
for (let k = 0; k < nCells; k++) {
  const id = ids[k];
  if (!id || id === '-') continue;
  let side, left, top;
  if (rects) { const [cx, cy, sd] = rects[k]; side = sd; left = Math.round(cx - sd / 2); top = Math.round(cy - sd / 2); }
  else {
    const [x0, x1] = cr[k % cols], [y0, y1] = rr[Math.floor(k / cols)];
    side = Math.min(x1 - x0, y1 - y0) - inset * 2;
    left = Math.round((x0 + x1) / 2 - side / 2); top = Math.round((y0 + y1) / 2 - side / 2);
  }
  let img = sharp(args.sheet).removeAlpha().extract({ left, top, width: side, height: side });
  if (args.key === 'magenta') {
    const raw = await img.ensureAlpha().raw().toBuffer();
    for (let i = 0; i < raw.length; i += 4) {
      const R = raw[i], G = raw[i + 1], B = raw[i + 2];
      const m = Math.min(R, B) - G; // magenta-ness
      const a = Math.max(0, Math.min(1, 1 - (m - 40) / 90));
      raw[i + 3] = Math.round(a * 255);
      if (a < 1) { const cap = G + 20; if (R > cap) raw[i] = cap; if (B > cap) raw[i + 2] = cap; } // despill
    }
    img = sharp(raw, { raw: { width: side, height: side, channels: 4 } });
  }
  await img.resize(size, size, { kernel: 'lanczos3' }).png().toFile(path.join(args.out, id + '.png'));
  console.log('  ' + id);
}
