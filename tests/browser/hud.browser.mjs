import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { loadPuppeteer, resolveChrome, resolvePuppeteerCore } from './browser-runtime.mjs';

const puppeteerPath = resolvePuppeteerCore();
const chromePath = resolveChrome();

if (!puppeteerPath || !chromePath) {
  test('HUD layout at supported viewport sizes', { skip: `SKIP: ${!puppeteerPath ? 'puppeteer-core was not found in the project or global npm root' : `Chrome was not found${process.env.CHROME_PATH ? ` at CHROME_PATH=${process.env.CHROME_PATH}` : ' at the standard Windows path'}`}` }, () => {});
} else {
  const puppeteer = await loadPuppeteer(puppeteerPath);
  const baseUrl = process.env.CW_BROWSER_BASE_URL ?? 'http://127.0.0.1:4173';

  for (const viewport of [{ width: 1366, height: 768 }, { width: 2560, height: 1440 }]) {
    describe(`HUD layout at ${viewport.width}x${viewport.height}`, { concurrency: false }, () => {
      let browser;
      let page;

      before(async () => {
        browser = await puppeteer.launch({
          executablePath: chromePath,
          args: ['--use-angle=d3d11', '--enable-gpu'],
          headless: 'new',
        });
        page = await browser.newPage();
        await page.setViewport({ ...viewport, deviceScaleFactor: 1 });
        await page.goto(`${baseUrl}/?testhooks`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.waitForSelector('[data-setup="solo"]', { timeout: 15000 });
        await page.click('[data-setup="solo"]');
        await page.waitForSelector('[data-setup="play"]', { timeout: 10000 });
        await page.click('[data-setup="play"]');
        await page.waitForSelector('#battlefield canvas', { timeout: 60000 });
        await page.waitForFunction(() => !!window.__cw, { timeout: 10000 });
        await page.click('#group-bar .group-hero');
        await page.waitForSelector('#info-panel .bar.hp', { timeout: 10000 });
      });

      after(async () => {
        await browser?.close();
      });

      test('HUD surfaces fit, hero details are unclipped, and tooltips stay on screen', async () => {
        const surfaces = ['#top-strip', '#bottom-bar', '#minimap', '#info-panel', '#command-card', '#base-buttons', '#group-bar'];
        const layout = await page.evaluate(selectors => {
          const surfaces = selectors.map(selector => {
            const element = document.querySelector(selector);
            if (!element) return { selector, missing: true };
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            return {
              selector,
              visible: !element.hidden && style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0,
              inside: rect.left >= -1 && rect.top >= -1 && rect.right <= innerWidth + 1 && rect.bottom <= innerHeight + 1,
              rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
            };
          });
          const panel = document.querySelector('#info-panel');
          const panelRect = panel.getBoundingClientRect();
          const textColumn = panel.querySelector('.info-main');
          const textColumnRect = textColumn.getBoundingClientRect();
          const textElements = [...textColumn.children].filter(element => !element.matches('.info-actions')).map(element => {
            const rect = element.getBoundingClientRect();
            return {
              tag: element.tagName,
              text: element.textContent.trim(),
              notClipped: element.scrollHeight <= element.clientHeight + 1,
              inside: rect.top >= panelRect.top - 1 && rect.bottom <= panelRect.bottom + 1
                && rect.left >= textColumnRect.left - 1 && rect.right <= textColumnRect.right + 1,
            };
          });
          const group = document.querySelector('#group-bar').getBoundingClientRect();
          const bottom = document.querySelector('#bottom-bar').getBoundingClientRect();
          const hotkeys = [...document.querySelectorAll('#command-card button')].map(button => {
            const key = button.querySelector('kbd');
            const rect = key?.getBoundingClientRect();
            const style = key ? getComputedStyle(key) : null;
            return {
              key: key?.textContent.trim() ?? '',
              visible: !!key && style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0
                && rect.width > 0 && rect.height > 0,
            };
          });
          const commandIcons = [...document.querySelectorAll('#command-card button:not(.empty)')].map(button => {
            const icon = button.querySelector('.icon');
            const rect = icon?.getBoundingClientRect();
            const style = icon ? getComputedStyle(icon) : null;
            return {
              glyph: icon?.textContent.trim() ?? '',
              visible: !!icon && style.display !== 'none' && style.visibility !== 'hidden'
                && rect.width > 0 && rect.height > 0,
            };
          });
          return {
            surfaces,
            panelNotClipped: panel.scrollHeight <= panel.clientHeight + 1,
            textElements,
            groupAboveBottom: group.bottom <= bottom.top + 1,
            bottomHeightRatio: bottom.height / innerHeight,
            hotkeys,
            commandIcons,
          };
        }, surfaces);

        for (const surface of layout.surfaces) {
          assert.equal(surface.missing, undefined, `${surface.selector} exists`);
          assert.equal(surface.visible, true, `${surface.selector} is visible`);
          assert.equal(surface.inside, true, `${surface.selector} stays inside the viewport: ${JSON.stringify(surface.rect)}`);
        }
        assert.equal(layout.panelNotClipped, true, '#info-panel has no clipped vertical content');
        assert.ok(layout.textElements.length > 0, 'the selected hero exposes info text');
        for (const element of layout.textElements) {
          assert.equal(element.notClipped, true, `info text is not clipped: ${element.tag} ${element.text}`);
          assert.equal(element.inside, true, `info text stays inside its column and panel: ${element.tag} ${element.text}`);
        }
        assert.equal(layout.groupAboveBottom, true, '#group-bar does not overlap #bottom-bar');
        assert.ok(layout.bottomHeightRatio <= 0.22, `#bottom-bar stays within 22% of the viewport height (${(layout.bottomHeightRatio * 100).toFixed(1)}%)`);
        assert.deepEqual(layout.hotkeys.map(({ key }) => key), ['Q', 'W', 'E', 'R', 'A', 'S', 'D', 'F', 'Z', 'X', 'C', 'V'], 'the command card shows all twelve grid hotkeys');
        assert.ok(layout.hotkeys.every(({ visible }) => visible), 'every command slot keeps its hotkey letter visible');
        assert.ok(layout.commandIcons.length > 0 && layout.commandIcons.every(({ glyph, visible }) => glyph && visible), 'occupied command slots show a centered icon glyph');

        const button = await page.$('#command-card button:not(.empty)');
        assert.ok(button, 'the selected hero has a command-card button');
        await button.hover();
        await page.waitForFunction(() => {
          const tooltip = document.querySelector('#tooltip');
          return tooltip && !tooltip.hidden;
        }, { timeout: 3000 });
        const tooltipInside = await page.$eval('#tooltip', element => {
          const rect = element.getBoundingClientRect();
          return rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight;
        });
        assert.equal(tooltipInside, true, '#tooltip stays inside the viewport');

        const oldTeal = await page.evaluate(() => {
          const roots = ['#top-strip', '#bottom-bar', '#group-bar', '#f10-hint', '#paused-banner', '#outcome', '#network-notice', '#tooltip']
            .map(selector => document.querySelector(selector)).filter(Boolean);
          const elements = [...new Set(roots.flatMap(root => [root, ...root.querySelectorAll('*')]))];
          const colors = ['#55b7bd', '#37878e', 'rgb(85, 183, 189)', 'rgb(55, 135, 142)'];
          return elements.flatMap(element => {
            const style = getComputedStyle(element);
            const backgrounds = `${style.backgroundColor} ${style.backgroundImage} ${style.background}`.toLowerCase();
            return colors.some(color => backgrounds.includes(color))
              ? [{ element: element.id || element.className || element.tagName, background: backgrounds }]
              : [];
          });
        });
        assert.deepEqual(oldTeal, [], 'no HUD element uses the former teal active colors');
      });
    });
  }
}
