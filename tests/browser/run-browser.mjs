import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { resolveChrome, resolvePuppeteerCore } from './browser-runtime.mjs';

const puppeteer = resolvePuppeteerCore();
const chrome = resolveChrome();
if (!puppeteer || !chrome) {
  console.log(`SKIP: ${!puppeteer ? 'puppeteer-core was not found in the project or global npm root' : `Chrome was not found${process.env.CHROME_PATH ? ` at CHROME_PATH=${process.env.CHROME_PATH}` : ' at the standard Windows path'}`}. Install/locate it and rerun pnpm test:browser.`);
  process.exit(0);
}

function packageCommand(args, options = {}) {
  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath && /\.(?:c?js|mjs)$/i.test(npmExecPath)) return { command: process.execPath, args: [npmExecPath, ...args], ...options };
  if (npmExecPath) return { command: npmExecPath, args, ...options };
  const command = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
  return { command, args, shell: process.platform === 'win32', ...options };
}

const buildCommand = packageCommand(['run', 'build'], { stdio: 'inherit', windowsHide: true });
const build = spawnSync(buildCommand.command, buildCommand.args, buildCommand);
if (build.status !== 0) process.exit(build.status ?? 1);

const portProbe = createServer();
await new Promise((resolve, reject) => {
  portProbe.once('error', reject);
  portProbe.listen(0, '127.0.0.1', resolve);
});
const { port } = portProbe.address();
await new Promise(resolve => portProbe.close(resolve));

const localRequire = createRequire(import.meta.url);
const vitePackageJson = localRequire.resolve('vite/package.json');
const vitePackage = JSON.parse(readFileSync(vitePackageJson, 'utf8'));
const viteBin = typeof vitePackage.bin === 'string' ? vitePackage.bin : vitePackage.bin?.vite;
if (!viteBin) throw new Error('Could not find the Vite CLI path in vite/package.json');
const viteCli = resolve(dirname(vitePackageJson), viteBin);
const preview = spawn(process.execPath, [viteCli, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
  stdio: 'inherit',
  windowsHide: true,
});
try {
  const baseUrl = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt++) {
    if (preview.exitCode !== null) throw new Error(`Vite preview exited with status ${preview.exitCode}`);
    try {
      const response = await fetch(baseUrl);
      if (response.ok) { ready = true; break; }
    } catch {
      // Preview is still starting.
    }
    await delay(250);
  }
  if (!ready) throw new Error('Vite preview did not become ready within 20 seconds');

  const tests = spawnSync(process.execPath, ['--test', 'tests/browser/title.browser.mjs', 'tests/browser/selection.browser.mjs', 'tests/browser/damage-numbers.browser.mjs'], {
    stdio: 'inherit',
    windowsHide: true,
    env: { ...process.env, CW_BROWSER_BASE_URL: baseUrl },
  });
  process.exitCode = tests.status ?? 1;
} finally {
  preview.kill();
}
