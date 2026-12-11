import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { loadPuppeteer, resolveChrome, resolvePuppeteerCore } from './browser-runtime.mjs';

const puppeteerPath = resolvePuppeteerCore();
const chromePath = resolveChrome();

if (!puppeteerPath || !chromePath) {
  test('damage numbers browser check', { skip: `SKIP: ${!puppeteerPath ? 'puppeteer-core was not found in the project or global npm root' : `Chrome was not found${process.env.CHROME_PATH ? ` at CHROME_PATH=${process.env.CHROME_PATH}` : ' at the standard Windows path'}`}` }, () => {});
} else {
  const puppeteer = await loadPuppeteer(puppeteerPath);
  const baseUrl = process.env.CW_BROWSER_BASE_URL ?? 'http://127.0.0.1:4173';

  async function startMatch(page, initial = false) {
    if (initial) await page.goto(`${baseUrl}/?testhooks`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('[data-setup="solo"]', { timeout: 15000 });
    await page.click('[data-setup="solo"]');
    await page.waitForSelector('[data-setup="play"]', { timeout: 10000 });
    await page.click('[data-setup="play"]');
    await page.waitForSelector('#battlefield canvas', { timeout: 60000 });
    return page.evaluate(() => {
      const { world, view, spawnTestFootmen } = window.__cw;
      world.aiEnabled = false; world.paused = true;
      const id = spawnTestFootmen(1, { x: -79, z: 72 }, 1)[0];
      const unit = world.units.find(candidate => candidate.id === id);
      view.center({ x: unit.x, z: unit.z });
      return id;
    });
  }

  async function openGraphics(page) {
    await page.keyboard.press('F10');
    await page.click('[data-menu-tab="graphics"]');
  }

  async function damageUnit(page, id, amount) {
    await page.evaluate(({ unitId, damage }) => {
      const unit = window.__cw.world.units.find(candidate => candidate.id === unitId);
      if (!unit || unit.hp <= damage) throw new Error('Damage number test unit is unavailable');
      unit.hp -= damage;
    }, { unitId: id, damage: amount });
  }

  for (const viewport of [{ width: 1366, height: 768 }, { width: 2560, height: 1440 }]) {
    describe(`damage numbers at ${viewport.width}x${viewport.height}`, { concurrency: false }, () => {
      let browser;
      let page;
      let unitId;
      const pageErrors = [];

      before(async () => {
        browser = await puppeteer.launch({ executablePath: chromePath, args: ['--use-angle=d3d11', '--enable-gpu'], headless: 'new' });
        page = await browser.newPage();
        page.on('pageerror', error => pageErrors.push(error.message));
        await page.setViewport({ ...viewport, deviceScaleFactor: 1 });
        unitId = await startMatch(page, true);
        await new Promise(resolve => setTimeout(resolve, 150));
      });

      after(async () => { await browser?.close(); });

      test('F10 option persists and gates visible floating numbers', async () => {
        assert.ok(unitId, 'the test hook spawned a footman');
        const offByDefault = await page.evaluate(() => localStorage.getItem('commander-wars.damage-numbers'));
        assert.equal(offByDefault, null);

        await damageUnit(page, unitId, 8);
        await new Promise(resolve => setTimeout(resolve, 350));
        assert.equal(await page.$$eval('.damage-number:not([hidden])', elements => elements.length), 0, 'damage stays hidden while the option is off');

        await openGraphics(page);
        assert.equal(await page.$eval('[data-damage-numbers]', checkbox => checkbox.checked), false);
        await page.click('[data-damage-numbers]');
        assert.equal(await page.evaluate(() => localStorage.getItem('commander-wars.damage-numbers')), '1');

        await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
        unitId = await startMatch(page);
        await openGraphics(page);
        assert.equal(await page.$eval('[data-damage-numbers]', checkbox => checkbox.checked), true, 'the saved option is restored in the F10 menu');
        await page.keyboard.press('F10');
        await new Promise(resolve => setTimeout(resolve, 150));
        await damageUnit(page, unitId, 11);
        await page.waitForFunction(() => document.querySelector('.damage-number:not([hidden])')?.textContent === '11', { timeout: 3000 });

        const rendered = await page.$eval('.damage-number:not([hidden])', element => {
          const rect = element.getBoundingClientRect();
          return {
            text: element.textContent,
            fontSize: getComputedStyle(element).fontSize,
            inBattlefield: rect.right > 0 && rect.left < innerWidth && rect.bottom > 0 && rect.top < innerHeight,
          };
        });
        assert.equal(rendered.text, '11');
        assert.equal(rendered.fontSize, viewport.width >= 2200 ? '24px' : '18px');
        assert.equal(rendered.inBattlefield, true);

        await openGraphics(page);
        await page.click('[data-damage-numbers]');
        assert.equal(await page.evaluate(() => localStorage.getItem('commander-wars.damage-numbers')), '0');
        await page.keyboard.press('F10');
        await damageUnit(page, unitId, 6);
        await new Promise(resolve => setTimeout(resolve, 350));
        assert.equal(await page.$$eval('.damage-number:not([hidden])', elements => elements.length), 0, 'turning the option off removes and suppresses numbers');
        assert.deepEqual(pageErrors, []);
      });
    });
  }
}
