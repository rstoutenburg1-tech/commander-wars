import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { loadPuppeteer, resolveChrome, resolvePuppeteerCore } from './browser-runtime.mjs';

const puppeteerPath = resolvePuppeteerCore();
const chromePath = resolveChrome();

if (!puppeteerPath || !chromePath) {
  test('screen shake option persists and gates camera motion', { skip: `SKIP: ${!puppeteerPath ? 'puppeteer-core was not found in the project or global npm root' : `Chrome was not found${process.env.CHROME_PATH ? ` at CHROME_PATH=${process.env.CHROME_PATH}` : ' at the standard Windows path'}`}` }, () => {});
} else {
  const puppeteer = await loadPuppeteer(puppeteerPath);
  const baseUrl = process.env.CW_BROWSER_BASE_URL ?? 'http://127.0.0.1:4173';
  let browser;
  let page;
  const pageErrors = [];

  async function startMatch(initial = false) {
    if (initial) await page.goto(`${baseUrl}/?testhooks`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('[data-setup="solo"]', { timeout: 15000 });
    await page.click('[data-setup="solo"]');
    await page.waitForSelector('[data-setup="play"]', { timeout: 10000 });
    await page.click('[data-setup="play"]');
    await page.waitForSelector('#battlefield canvas', { timeout: 60000 });
    await page.waitForFunction(() => !!window.__cw, { timeout: 10000 });
    await page.evaluate(() => { window.__cw.world.aiEnabled = false; window.__cw.world.paused = true; });
  }

  async function openGraphics() {
    await page.keyboard.press('F10');
    await page.click('[data-menu-tab="graphics"]');
  }

  async function sampleSmashCameraOffset() {
    return page.evaluate(async () => {
      const { world, view } = window.__cw;
      world.paused = true;
      const point = { x: view.focus.x, z: view.focus.z };
      const baseline = { x: view.camera.position.x, y: view.camera.position.y, z: view.camera.position.z };
      const originalRender = view.renderer.render;
      let observedMagnitude = 0;
      let sceneFrames = 0;
      view.renderer.render = function (scene, camera) {
        // Only the scene pass uses the view camera; post-processing passes use their own fullscreen camera.
        if (camera === view.camera) {
          sceneFrames++;
          const magnitude = Math.hypot(camera.position.x - baseline.x, camera.position.z - baseline.z);
          observedMagnitude = Math.max(observedMagnitude, magnitude);
        }
        return originalRender.call(this, scene, camera);
      };
      world.effects.push({ ...point, radius: 3, life: 0.65, duration: 0.65, color: '#ffe083', kind: 'boss-smash' });
      // Wait for rendered frames rather than wall time: a loaded headless GPU can miss a fixed window.
      const deadline = performance.now() + 3000;
      while (sceneFrames < 4 && performance.now() < deadline) await new Promise(resolve => requestAnimationFrame(resolve));
      view.renderer.render = originalRender;
      const restoredMagnitude = Math.hypot(view.camera.position.x - baseline.x, view.camera.position.z - baseline.z);
      return { observedMagnitude, restoredMagnitude };
    });
  }

  before(async () => {
    browser = await puppeteer.launch({ executablePath: chromePath, args: ['--use-angle=d3d11', '--enable-gpu'], headless: 'new' });
    page = await browser.newPage();
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.setViewport({ width: 1366, height: 768, deviceScaleFactor: 1 });
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.evaluate(() => localStorage.removeItem('commander-wars.screen-shake'));
    await startMatch(true);
  });

  after(async () => { await browser?.close(); });

  test('F10 option defaults on, persists off after reload and suppresses smash shake', async () => {
    assert.equal(await page.evaluate(() => localStorage.getItem('commander-wars.screen-shake')), null);
    await openGraphics();
    assert.equal(await page.$eval('[data-screen-shake]', checkbox => checkbox.checked), true, 'screen shake defaults on');
    await page.keyboard.press('F10');
    const enabled = await sampleSmashCameraOffset();
    assert.ok(enabled.observedMagnitude > 0.01, `visible smash should offset the render camera, saw ${enabled.observedMagnitude}`);
    assert.ok(enabled.restoredMagnitude < 1e-8, 'the camera returns to its unshaken position after rendering');

    await openGraphics();
    await page.click('[data-screen-shake]');
    assert.equal(await page.evaluate(() => localStorage.getItem('commander-wars.screen-shake')), '0');
    assert.equal(await page.$eval('[data-screen-shake]', checkbox => checkbox.checked), false);

    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
    await startMatch();
    await openGraphics();
    assert.equal(await page.$eval('[data-screen-shake]', checkbox => checkbox.checked), false, 'the saved setting is restored in the F10 menu');
    await page.keyboard.press('F10');
    const disabled = await sampleSmashCameraOffset();
    assert.ok(disabled.observedMagnitude < 1e-8, `disabled shake must not offset the render camera, saw ${disabled.observedMagnitude}`);
    assert.ok(disabled.restoredMagnitude < 1e-8, 'the unshaken camera remains at its baseline position');
    assert.deepEqual(pageErrors, []);
  });
}

