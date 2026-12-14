// Bundles the rules server into one self-contained file: dist/server/server.mjs (run with `node`).
// esbuild is not a direct dependency; it is the one Vite already installs, resolved through Vite.
import { createRequire } from 'node:module';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist', 'server');
const viteRequire = createRequire(createRequire(path.join(root, 'package.json')).resolve('vite'));
const esbuild = viteRequire('esbuild');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const result = await esbuild.build({
  entryPoints: [path.join(root, 'server', 'index.ts')],
  outfile: path.join(out, 'server.mjs'),
  bundle: true, platform: 'node', format: 'esm', target: 'node22', minify: false, legalComments: 'none', logLevel: 'warning',
  // Some bundled CommonJS packages call require(); give them one in an ES module.
  banner: { js: "import { createRequire as __cwCreateRequire } from 'node:module'; const require = __cwCreateRequire(import.meta.url);" },
  metafile: true,
});
const bytes = Object.values(result.metafile.outputs).reduce((sum, o) => sum + o.bytes, 0);
await writeFile(path.join(out, 'README.txt'), 'Commander Wars local rules server bundle.\nRun: node server.mjs --local --port 0 --parent-pid <pid>\nSee docs/local-server.md in the commander-wars repo.\n');
console.log(`Wrote ${path.relative(root, path.join(out, 'server.mjs'))} (${bytes} bytes)`);
