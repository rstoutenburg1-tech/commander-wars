// Assemble release/serv00/: exactly what goes into Serv00's public_nodejs folder.
//
//   release/serv00/
//   ├── app.js                 Passenger startup file (deploy/serv00/app.js)
//   ├── dist-server/server.mjs bundled multiplayer server (no node_modules needed)
//   └── dist/                  browser build served by the same process
//
// Run after `pnpm build`. Uses only Node built-ins so it works on Windows too.
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';

for (const required of ['dist/index.html', 'dist-server/server.mjs'])
  if (!existsSync(required)) throw new Error(`${required} is missing. Run \`pnpm build\` first.`);

const out = 'release/serv00';
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync('deploy/serv00/app.js', `${out}/app.js`);
cpSync('dist-server', `${out}/dist-server`, { recursive: true });
cpSync('dist', `${out}/dist`, { recursive: true });
console.log(`Serv00 release ready in ${out}/`);
