import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { loadPuppeteer, resolveChrome, resolvePuppeteerCore } from './browser-runtime.mjs';

const puppeteerPath = resolvePuppeteerCore();
const chromePath = resolveChrome();

if (!puppeteerPath || !chromePath) {
  test('F10 menu and panel layout at supported viewport sizes', { skip: `SKIP: ${!puppeteerPath ? 'puppeteer-core was not found in the project or global npm root' : `Chrome was not found${process.env.CHROME_PATH ? ` at CHROME_PATH=${process.env.CHROME_PATH}` : ' at the standard Windows path'}`}` }, () => {});
} else {
  const puppeteer = await loadPuppeteer(puppeteerPath);
  const baseUrl = process.env.CW_BROWSER_BASE_URL ?? 'http://127.0.0.1:4173';
  async function enterMatch(page) {
    await page.waitForSelector('[data-setup="solo"]', { timeout: 15000 });
    await page.click('[data-setup="solo"]');
    await page.waitForSelector('[data-setup="play"]', { timeout: 10000 });
    await page.click('[data-setup="play"]');
    await page.waitForSelector('#battlefield canvas', { timeout: 60000 });
    await page.waitForFunction(() => !!window.__cw, { timeout: 10000 });
    await page.evaluate(() => { window.__cw.world.aiEnabled = false; });
  }

  async function startMatch(page) {
    await page.goto(`${baseUrl}/?testhooks`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await enterMatch(page);
  }

  async function assertNoOldTeal(page) {
    const found = await page.evaluate(() => {
      const roots = ['#game-menu', '#panel-window'].map(selector => document.querySelector(selector)).filter(Boolean);
      const elements = [...new Set(roots.flatMap(root => [root, ...root.querySelectorAll('*')]))];
      const colors = ['rgb(85, 183, 189)', 'rgb(55, 135, 142)', 'rgb(39, 154, 165)', 'rgb(59, 145, 153)', 'rgb(65, 151, 156)', 'rgb(98, 181, 187)', 'rgb(55, 139, 148)', 'rgb(127, 214, 220)', 'rgb(59, 151, 158)'];
      return elements.flatMap(element => {
        const style = getComputedStyle(element);
        const values = {
          background: `${style.backgroundColor} ${style.backgroundImage}`.toLowerCase(),
          border: style.borderColor.toLowerCase(),
          outline: style.outlineColor.toLowerCase(),
          accent: style.accentColor.toLowerCase(),
        };
        return Object.entries(values).some(([, value]) => colors.some(color => value.includes(color)))
          ? [{ element: element.id || element.className || element.tagName, values }]
          : [];
      });
    });
    assert.deepEqual(found, [], `menu and panel surfaces avoid the previous teal palette: ${JSON.stringify(found)}`);
  }

  async function assertInsideViewport(page, selector) {
    const layout = await page.$eval(selector, element => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    });
    assert.ok(layout.left >= -1 && layout.top >= -1 && layout.right <= (await page.evaluate(() => innerWidth)) + 1
      && layout.bottom <= (await page.evaluate(() => innerHeight)) + 1, `${selector} stays inside the viewport: ${JSON.stringify(layout)}`);
  }

  for (const viewport of [{ width: 1366, height: 768 }, { width: 2560, height: 1440 }]) {
    describe(`F10 menu and panel layout at ${viewport.width}x${viewport.height}`, { concurrency: false }, () => {
      let browser;
      let page;
      const pageErrors = [];

      before(async () => {
        browser = await puppeteer.launch({ executablePath: chromePath, args: ['--use-angle=d3d11', '--enable-gpu'], headless: 'new' });
        page = await browser.newPage();
        page.on('pageerror', error => pageErrors.push(error.message));
        await page.setViewport({ ...viewport, deviceScaleFactor: 1 });
        await startMatch(page);
      });

      after(async () => { await browser?.close(); });

      test('menu interactions and hero, territory, and regiment panels remain usable', async () => {
        await page.keyboard.press('F10');
        await page.waitForSelector('#game-menu:not([hidden]) .menu-card');
        await assertInsideViewport(page, '#game-menu .menu-card');
        assert.match(await page.$eval('#battlefield', field => getComputedStyle(field).filter), /brightness\(0\.4\).*saturate\(0\.4\)/);
        assert.equal(await page.$eval('#game-menu .menu-card-inner', panel => panel.classList.contains('theme-steel')), true);
        assert.equal(await page.$eval('#game-menu .menu-leather-header', panel => panel.classList.contains('theme-leather') && panel.textContent.trim() === ''), true);
        assert.equal(await page.$eval('#game-menu .menu-header-jewel', jewel => getComputedStyle(jewel).backgroundColor), 'rgb(63, 169, 245)');
        assert.ok(await page.$('.controls-table'), 'Controls tab renders its table');

        await page.click('[data-menu-tab="tips"]');
        assert.ok(await page.$('.tips'), 'Tips tab renders the list');
        await page.click('[data-menu-tab="graphics"]');
        assert.equal(await page.$$eval('[data-quality]', buttons => buttons.length), 3, 'Graphics tab renders all quality options');
        await page.click('[data-quality="high"]');
        assert.match(await page.$eval('#battlefield', field => getComputedStyle(field).filter), /blur\(2px\)/, 'high quality adds the menu blur');
        await page.click('[data-quality="low"]');
        assert.equal(await page.$eval('[data-quality="low"]', button => button.getAttribute('aria-pressed')), 'true');
        assert.equal(await page.evaluate(() => localStorage.getItem('commander-wars.quality')), 'low');
        assert.equal(await page.evaluate(() => window.__cw.view.quality), 'low', 'the selected quality is applied to the battlefield');
        const initialDamageNumbers = await page.$eval('[data-damage-numbers]', checkbox => checkbox.checked);
        await page.click('[data-damage-numbers]');
        assert.equal(await page.evaluate(() => localStorage.getItem('commander-wars.damage-numbers')), initialDamageNumbers ? '0' : '1');
        assert.equal(await page.$eval('[data-damage-numbers]', checkbox => checkbox.checked), !initialDamageNumbers);

        await page.keyboard.press('F10');
        assert.equal(await page.$eval('#game-menu', menu => menu.hidden), true, 'F10 closes the menu');
        await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
        await enterMatch(page);
        await page.keyboard.press('F10');
        await page.click('[data-menu-tab="graphics"]');
        assert.equal(await page.$eval('[data-quality="low"]', button => button.getAttribute('aria-pressed')), 'true', 'quality selection survives a reload');
        assert.equal(await page.evaluate(() => window.__cw.view.quality), 'low', 'the persisted quality is applied to the new battlefield');
        assert.equal(await page.$eval('[data-damage-numbers]', checkbox => checkbox.checked), !initialDamageNumbers, 'damage-number selection survives a reload');

        await page.click('[data-menu-tab="match"]');
        assert.ok(await page.$('#scores'), 'Match tab renders scores');
        assert.ok(await page.$('#log'), 'Match tab renders the battle log');
        await page.click('[data-menu="pause"]');
        assert.equal(await page.evaluate(() => window.__cw.world.paused), true, 'Pause pauses the practice match');
        assert.equal(await page.$eval('[data-menu="pause"]', button => button.textContent), 'Resume');
        await page.click('[data-menu="pause"]');
        assert.equal(await page.evaluate(() => window.__cw.world.paused), false, 'Resume unpauses the practice match');

        await page.click('[data-menu="leave"]');
        assert.equal(await page.$eval('[data-menu="leave"]', button => button.textContent), 'Really leave? Click again');
        assert.ok(await page.$('#battlefield canvas'), 'the first Leave click only asks for confirmation');
        await assertNoOldTeal(page);
        await page.keyboard.press('Escape');
        assert.equal(await page.$eval('#game-menu', menu => menu.hidden), true, 'Escape closes the menu');
        assert.equal(await page.$eval('#battlefield', field => getComputedStyle(field).filter), 'none', 'closing the menu restores the battlefield grade');

        await page.keyboard.press('F10');
        await page.mouse.click(4, 4);
        assert.equal(await page.$eval('#game-menu', menu => menu.hidden), true, 'clicking the backdrop closes the menu');
        await page.keyboard.press('F10');
        await page.click('[data-menu="close"]');
        assert.equal(await page.$eval('#game-menu', menu => menu.hidden), true, 'Return to game closes the menu');

        for (const panel of ['hero', 'territories', 'regiment']) {
          await page.evaluate(panelId => {
            window.__cw.input.panel = panelId;
            window.__cw.input.onChange();
          }, panel);
          await page.waitForFunction(() => !document.querySelector('#panel-window').hidden);
          await assertInsideViewport(page, '#panel-window');
          const layout = await page.$eval('#panel-window', windowElement => {
            const body = windowElement.querySelector('#panel-body');
            const header = windowElement.querySelector('header');
            const windowRect = windowElement.getBoundingClientRect();
            const headerRect = header.getBoundingClientRect();
            const bodyRect = body.getBoundingClientRect();
            const style = getComputedStyle(body);
            const bodyHasOverflow = body.scrollHeight > body.clientHeight + 1;
            return {
              overflowY: style.overflowY,
              headerInside: headerRect.left >= windowRect.left - 1 && headerRect.top >= windowRect.top - 1
                && headerRect.right <= windowRect.right + 1 && headerRect.bottom <= windowRect.bottom + 1,
              bodyInside: bodyRect.left >= windowRect.left - 1 && bodyRect.top >= windowRect.top - 1
                && bodyRect.right <= windowRect.right + 1 && bodyRect.bottom <= windowRect.bottom + 1,
              bodyScrollsOverflow: !bodyHasOverflow || ['auto', 'scroll'].includes(style.overflowY),
            };
          });
          assert.equal(layout.headerInside, true, `${panel} panel header stays inside the window frame`);
          assert.equal(layout.bodyInside, true, `${panel} panel body stays inside the window frame`);
          assert.equal(layout.bodyScrollsOverflow, true, `${panel} panel body scrolls long content instead of spilling`);
          await assertNoOldTeal(page);
        }
        await page.click('[data-close-panel]');
        assert.equal(await page.$eval('#panel-window', panelWindow => panelWindow.hidden), true, 'the panel close button still closes the window');

        assert.deepEqual(pageErrors, []);
      });
    });
  }
}
