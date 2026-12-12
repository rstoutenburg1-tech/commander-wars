import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { loadPuppeteer, resolveChrome, resolvePuppeteerCore } from './browser-runtime.mjs';

const puppeteerPath = resolvePuppeteerCore();
const chromePath = resolveChrome();

if (!puppeteerPath || !chromePath) {
  test('title screen browser checks', { skip: `SKIP: ${!puppeteerPath ? 'puppeteer-core was not found in the project or global npm root' : `Chrome was not found${process.env.CHROME_PATH ? ` at CHROME_PATH=${process.env.CHROME_PATH}` : ' at the standard Windows path'}`}` }, () => {});
} else {
  const puppeteer = await loadPuppeteer(puppeteerPath);
  const baseUrl = process.env.CW_BROWSER_BASE_URL ?? 'http://127.0.0.1:4173';

  for (const viewport of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }, { width: 2560, height: 1440 }]) {
    describe(`title screen at ${viewport.width}x${viewport.height}`, { concurrency: false }, () => {
      let browser;
      let page;

      before(async () => {
        browser = await puppeteer.launch({ executablePath: chromePath, args: ['--use-angle=d3d11', '--enable-gpu'], headless: 'new' });
        page = await browser.newPage();
        await page.setViewport({ ...viewport, deviceScaleFactor: 1 });
      });

      after(async () => { await browser?.close(); });

      test('renders the steel frame, title wordmark and accessible setup hooks', async () => {
        await page.goto(`${baseUrl}/?testhooks`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.waitForSelector('.setup-screen--home .setup-card', { timeout: 10000 });
        await page.waitForFunction(() => {
          const image = document.querySelector('.setup-backdrop > img');
          return image?.complete && image.naturalWidth > 0;
        }, { timeout: 15000 });

        const result = await page.evaluate(() => {
          const card = document.querySelector('.setup-card');
          const rect = card.getBoundingClientRect();
          const wordmark = card.querySelector('#setup-title');
          const banners = window.__titleBackdropTest?.bannerScreenBounds ?? [];
          return {
            fittings: card.querySelectorAll('.theme-frame__fitting').length,
            steelTitle: !!card.querySelector('.theme-steel #setup-title'),
            wordmarkFits: wordmark.scrollWidth <= wordmark.clientWidth,
            titleLeatherTextSafe: !!card.querySelector('.setup-leather-header') && card.querySelector('.setup-leather-header').textContent.trim() === '' && !card.querySelector('.setup-leather-header').contains(card.querySelector('#setup-title')),
            liveOrFallbackBackdrop: !!document.querySelector('.setup-backdrop-live') && document.querySelector('.setup-backdrop > img').naturalWidth > 0,
            drawCalls: window.__titleBackdropTest?.drawCalls ?? 0,
            bannersInClearLane: banners.length === 4 && banners.every(banner => banner.left >= rect.right && banner.right <= innerWidth),
            solo: !!document.querySelector('[data-setup="solo"]'),
            host: !!document.querySelector('[data-setup="host"]'),
            join: !!document.querySelector('[data-setup="join"]'),
            name: !!document.querySelector('#setup-name'),
            code: !!document.querySelector('#setup-code'),
            server: !!document.querySelector('#setup-server'),
            withinViewport: rect.left >= 0 && rect.right <= innerWidth && rect.width > 0 && rect.height > 0,
          };
        });
        assert.equal(result.fittings, 4);
        assert.equal(result.steelTitle, true);
        assert.equal(result.wordmarkFits, true, 'title wordmark has no horizontal overflow');
        assert.equal(result.titleLeatherTextSafe, true);
        assert.equal(result.liveOrFallbackBackdrop, true);
        assert.ok(result.drawCalls > 0 && result.drawCalls <= 60, `title scene uses at most 60 draw calls (got ${result.drawCalls})`);
        assert.equal(result.bannersInClearLane, true, 'four banners stay to the right of the menu panel and inside the viewport');
        assert.equal(result.solo && result.host && result.join && result.name && result.code && result.server, true);
        assert.equal(result.withinViewport, true);

        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'setup-name');
        assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none', 'keyboard focus is visible');
      });

      test('Solo still starts a match and releases the title WebGL canvas', async () => {
        await page.goto(`${baseUrl}/?testhooks`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.waitForFunction(() => window.__titleBackdropTest?.lifecycleState === 'running' && window.__titleBackdropTest.renderedFrames > 0, { timeout: 60000 });
        assert.equal(await page.$eval('[data-title-backdrop-host] canvas[data-title-backdrop-canvas]', canvas => canvas instanceof HTMLCanvasElement), true);
        await page.click('[data-setup="solo"]');
        await page.waitForSelector('[data-setup="play"]', { timeout: 10000 });
        await page.evaluate(() => {
          window.__loadingTransitionTrace = { shown: false, themed: false, progress100: false, removed: false, removedAfterRender: false };
          const trace = window.__loadingTransitionTrace;
          const isLoadingScreen = node => node instanceof Element && node.matches('.loading-screen');
          const observer = new MutationObserver(records => {
            for (const record of records) {
              for (const node of record.addedNodes) if (isLoadingScreen(node)) {
                trace.shown = true;
                trace.themed = !!node.querySelector('.loading-card-body.theme-steel')
                  && !!node.querySelector('.loading-leather-header.theme-leather')
                  && node.querySelector('.loading-leather-header').textContent.trim() === '';
              }
              if (record.type === 'attributes' && record.target.matches?.('#loading-progress') && record.target.dataset.progress === '100') trace.progress100 = true;
              for (const node of record.removedNodes) if (isLoadingScreen(node) && node.dataset.ready === 'true') {
                trace.removed = true;
                trace.removedAfterRender = !!document.querySelector('#battlefield canvas[data-first-rendered-frame="true"]');
              }
            }
          });
          observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-progress'] });
        });
        await page.click('[data-setup="play"]');
        await page.waitForSelector('#battlefield canvas', { timeout: 60000 });
        await page.waitForFunction(() => window.__loadingTransitionTrace?.removed, { timeout: 60000 });
        const loading = await page.evaluate(() => window.__loadingTransitionTrace);
        assert.deepEqual(loading, { shown: true, themed: true, progress100: true, removed: true, removedAfterRender: true });
        assert.equal(await page.$('[data-title-backdrop-host]'), null, 'the title backdrop container is removed');
        assert.equal(await page.$('canvas[data-title-backdrop-canvas]'), null, 'the title WebGL canvas is removed');
        const webglCanvases = await page.$$eval('canvas', canvases => canvases
          .filter(canvas => !!(canvas.getContext('webgl2') || canvas.getContext('webgl')))
          .map(canvas => canvas.closest('#battlefield') ? '#battlefield canvas' : 'unexpected WebGL canvas'));
        assert.deepEqual(webglCanvases, ['#battlefield canvas'], 'the match battlefield is the only remaining WebGL canvas');

        const disposed = await page.evaluate(() => ({ state: window.__titleBackdropTest.lifecycleState, frames: window.__titleBackdropTest.renderedFrames }));
        assert.equal(disposed.state, 'disposed');
        const framesAfterDispose = disposed.frames;
        await new Promise(resolve => setTimeout(resolve, 250));
        assert.equal(await page.evaluate(() => window.__titleBackdropTest.renderedFrames), framesAfterDispose, 'the title render loop stays stopped');
      });

      test('Host and Join keep their existing actions and Enter submits the code field', async () => {
        await page.goto(`${baseUrl}/?testhooks`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.evaluate(() => {
          const server = document.querySelector('#setup-server');
          server.value = 'ws://127.0.0.1:1';
          server.dispatchEvent(new Event('change', { bubbles: true }));
        });
        await page.click('[data-setup="host"]');
        await page.waitForFunction(() => {
          const button = document.querySelector('[data-setup="host"]');
          return button && !button.disabled;
        }, { timeout: 10000 });

        await page.click('[data-setup="join"]');
        assert.match(await page.$eval('.setup-error', element => element.textContent), /Enter a lobby code/);
        await page.$eval('#setup-code', field => { field.value = 'abc123'; });
        await page.focus('#setup-code');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => document.querySelector('[data-setup="join"]')?.disabled || !!document.querySelector('.setup-error')?.textContent, { timeout: 10000 });
        assert.equal(await page.$eval('#setup-code', field => field.value), 'ABC123');
      });
    });
  }
}
