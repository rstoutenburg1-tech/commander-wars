import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const localRequire = createRequire(join(here, 'noop.js'));

export function resolvePuppeteerCore() {
  try {
    return localRequire.resolve('puppeteer-core');
  } catch {
    // The browser sweep can use a global install without adding project dependencies.
  }

  let globalRoot;
  try {
    if (process.platform === 'win32') {
      const npmCli = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
      if (existsSync(npmCli)) globalRoot = execFileSync(process.execPath, [npmCli, 'root', '-g'], { encoding: 'utf8', windowsHide: true }).trim();
      else globalRoot = execFileSync('npm.cmd', ['root', '-g'], { encoding: 'utf8', windowsHide: true, shell: true }).trim();
    } else globalRoot = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim();
  } catch {
    return undefined;
  }
  try {
    return createRequire(join(globalRoot, 'noop.js')).resolve('puppeteer-core');
  } catch {
    return undefined;
  }
}

export function resolveChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    process.platform === 'win32' ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' : undefined,
  ].filter(Boolean).map(path => resolve(path));
  return candidates.find(existsSync);
}

export async function loadPuppeteer(path) {
  const imported = await import(pathToFileURL(path).href);
  return imported.default ?? imported;
}
