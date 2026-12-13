import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { loadPuppeteer, resolveChrome, resolvePuppeteerCore } from './browser-runtime.mjs';

const puppeteerPath = resolvePuppeteerCore();
const chromePath = resolveChrome();

if (!puppeteerPath || !chromePath) {
  test('setup and lobby browser checks', { skip: `SKIP: ${!puppeteerPath ? 'puppeteer-core was not found in the project or global npm root' : `Chrome was not found${process.env.CHROME_PATH ? ` at CHROME_PATH=${process.env.CHROME_PATH}` : ' at the standard Windows path'}`}` }, () => {});
} else {
  const puppeteer = await loadPuppeteer(puppeteerPath);
  const baseUrl = process.env.CW_BROWSER_BASE_URL ?? 'http://127.0.0.1:4173';
  const serverUrl = process.env.CW_BROWSER_SERVER_URL;
  const teams = ['Azure', 'Crimson', 'Amber', 'Violet'];

  for (const viewport of [{ width: 1366, height: 768 }, { width: 2560, height: 1440 }]) {
    describe(`solo setup at ${viewport.width}x${viewport.height}`, { concurrency: false }, () => {
      let browser;
      let page;

      before(async () => {
        browser = await puppeteer.launch({ executablePath: chromePath, args: ['--use-angle=d3d11', '--enable-gpu'], headless: 'new' });
        page = await browser.newPage();
        await page.setViewport({ ...viewport, deviceScaleFactor: 1 });
      });

      after(async () => { await browser?.close(); });

      test('shows themed seats with glossary team names and AI commanders', async () => {
        await page.goto(`${baseUrl}/?testhooks`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.click('[data-setup="solo"]');
        await page.waitForSelector('[data-setup="play"]', { timeout: 10000 });

        const result = await page.evaluate(() => {
          const card = document.querySelector('.setup-card');
          const seats = [...document.querySelectorAll('.setup-seat')];
          return {
            frame: card?.classList.contains('theme-frame'),
            fittings: card?.querySelectorAll('.theme-frame__fitting').length,
            names: seats.map(seat => seat.querySelector('.setup-team-pill')?.textContent.trim()),
            classes: seats.map(seat => [...seat.classList]),
            emblems: seats.map(seat => {
              const emblem = seat.querySelector('.setup-team-emblem');
              return { beast: emblem?.dataset.beast, color: emblem?.dataset.teamColor, label: emblem?.getAttribute('aria-label') };
            }),
            aiNames: seats.slice(1).map(seat => seat.querySelector('.seat-name')?.textContent.trim()),
            selectsThemed: seats.every(seat => [...seat.querySelectorAll('select')].every(select => select.classList.contains('theme-input'))),
            teamOptions: [...seats[0].querySelector('[data-field="alliance"]').options].map(option => option.textContent.trim()),
            noLegacyTeamNames: !/\b(Blue|Red|Green|Purple)\b/.test(document.querySelector('.setup-screen').textContent),
            cardWithinViewport: (() => {
              const rect = card.getBoundingClientRect();
              return rect.left >= 0 && rect.right <= innerWidth && rect.width > 0;
            })(),
          };
        });

        assert.equal(result.frame, true);
        assert.equal(result.fittings, 4);
        assert.deepEqual(result.names, teams);
        assert.deepEqual(result.emblems.map(({ beast, color }) => [beast, color]), [
          ['hawk', '#3FA9F5'], ['wolf', '#D7263D'], ['lion', '#F2B630'], ['stag', '#8E3FD9'],
        ]);
        assert.deepEqual(result.emblems.map(({ label }) => label), ['Azure hawk', 'Crimson wolf', 'Amber lion', 'Violet stag']);
        assert.deepEqual(result.aiNames, teams.slice(1).map(name => `${name} commander`));
        assert.deepEqual(result.teamOptions, teams);
        assert.equal(result.classes.every(classes => classes.includes('theme-steel')), true);
        assert.equal(result.classes.every(classes => classes.some(name => name.startsWith('team-'))), true);
        assert.equal(result.selectsThemed, true);
        assert.equal(result.noLegacyTeamNames, true);
        assert.equal(result.cardWithinViewport, true);
      });

      test('hosts a themed lobby with an invite link, ready control, and start reason', { skip: !serverUrl && 'browser runner did not start the lobby server' }, async () => {
        await page.goto(`${baseUrl}/?testhooks&server=${encodeURIComponent(serverUrl)}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.click('[data-setup="host"]');
        await page.waitForSelector('#lobby-code', { timeout: 15000 });
        await page.waitForFunction(() => document.querySelector('#setup-start-reason')?.textContent.trim(), { timeout: 10000 });

        const lobby = await page.evaluate(() => {
          const code = document.querySelector('#lobby-code')?.textContent.trim();
          const invite = document.querySelector('#setup-share-url');
          const inviteUrl = invite?.value;
          const seats = [...document.querySelectorAll('.setup-seat')];
          return {
            code,
            inviteUrl,
            inviteRoom: inviteUrl ? new URL(inviteUrl).searchParams.get('room') : null,
            seatNames: seats.map(seat => seat.querySelector('.setup-team-pill')?.textContent.trim()),
            seatClasses: seats.map(seat => [...seat.classList]),
            emblems: seats.map(seat => {
              const emblem = seat.querySelector('.setup-team-emblem');
              return { beast: emblem?.dataset.beast, color: emblem?.dataset.teamColor };
            }),
            ready: !!document.querySelector('[data-setup="ready"]'),
            start: !!document.querySelector('[data-setup="start"]'),
            startReason: document.querySelector('#setup-start-reason')?.textContent.trim(),
            startDisabled: document.querySelector('[data-setup="start"]')?.disabled,
            shareButton: !!document.querySelector('[data-setup="share"]'),
          };
        });
        assert.ok(lobby.code);
        assert.equal(lobby.inviteRoom, lobby.code);
        assert.deepEqual(lobby.seatNames, teams);
        assert.deepEqual(lobby.emblems, [
          { beast: 'hawk', color: '#3FA9F5' }, { beast: 'wolf', color: '#D7263D' },
          { beast: 'lion', color: '#F2B630' }, { beast: 'stag', color: '#8E3FD9' },
        ]);
        assert.equal(lobby.seatClasses[0].includes('team-azure'), true);
        assert.equal(lobby.seatClasses[1].includes('team-crimson'), true);
        assert.equal(lobby.ready && lobby.start && lobby.shareButton, true);
        assert.ok(lobby.startReason);
        assert.equal(lobby.startDisabled, true);

        await page.browserContext().overridePermissions(new URL(baseUrl).origin, ['clipboard-read', 'clipboard-write']);
        await page.click('[data-setup="share"]');
        await page.waitForFunction(() => /Invite link copied|Copy the invite link below/.test(document.querySelector('.setup-status')?.textContent ?? ''), { timeout: 5000 });
      });
    });
  }
}
