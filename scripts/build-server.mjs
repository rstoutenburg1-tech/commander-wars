// Bundle the multiplayer server (server/main.ts + shared game code + ws) into a
// single plain-JavaScript file, dist-server/server.mjs.
//
// Why: running TypeScript through `tsx` in production starts a launcher
// process and an esbuild helper next to the game (~125 MB of extra RAM, 3 extra
// processes). The bundle runs with plain `node` and needs no node_modules, so
// it fits small hosts such as Serv00 (512 MB RAM, 15 processes).
import { build } from 'esbuild';

await build({
  entryPoints: ['server/main.ts'],
  outfile: 'dist-server/server.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  minify: false,
  sourcemap: false,
  legalComments: 'eof',
  // ws loads these optional native speed-ups inside try/catch; leave them out.
  external: ['bufferutil', 'utf-8-validate'],
  // ws is CommonJS and calls require() for Node built-ins; give the ESM bundle
  // a real require so those calls work.
  banner: { js: "import { createRequire as __cwCreateRequire } from 'node:module'; const require = __cwCreateRequire(import.meta.url);" },
  logLevel: 'info',
});
