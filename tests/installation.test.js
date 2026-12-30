'use strict';

/* Offer to install the app on the home page, by browser.
   Run: node tests/installation.test.js   (SHOTS=<dir> saves screenshots) */

const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const UA = {
  chrome: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36',
  safari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
  iosChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0 Mobile/15E148 Safari/604.1',
};

(async () => {
  const server = http.createServer((req, res) => {
    const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const errors = [];

  const open = async (ua, { height = 780, width = 412, scheme = 'light', installed = false, roster = false, query = '' } = {}) => {
    const ctx = await browser.newContext({ locale: 'fr-FR', viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: UA[ua], colorScheme: scheme, serviceWorkers: 'block' });
    const pg = await ctx.newPage();
    pg.on('pageerror', (e) => errors.push(e.message));
    await pg.addInitScript(([inApp, players]) => {
      if (players) localStorage.setItem('roster-v1', '[{"id":"p0","name":"Alice","color":"#e53935"}]');
      if (!inApp) return;
      const real = window.matchMedia.bind(window);
      window.matchMedia = (q) => (/standalone/.test(q) ? { matches: true } : real(q));
    }, [installed, roster]);
    await pg.goto(`${base}/index.html${query}`);
    return pg;
  };
  const shot = async (pg, name) => { if (process.env.SHOTS) await pg.screenshot({ path: path.join(process.env.SHOTS, name) }); };
  const offered = (pg) => pg.locator('#installOverlay').count();
  // The browser's install window, answered with `outcome`.
  const fire = (pg, outcome) => pg.evaluate((o) => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    e.prompt = async () => { window.prompted = (window.prompted || 0) + 1; };
    e.userChoice = Promise.resolve({ outcome: o });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  }, outcome);
  const visible = async (pg) => { // the last button is reachable and nothing sticks out sideways
    await pg.locator('#installLater').scrollIntoViewIfNeeded();
    const b = await pg.locator('#installLater').boundingBox();
    const v = pg.viewportSize();
    assert(b.y >= 0 && b.y + b.height <= v.height, 'button out of the screen');
    assert(await pg.evaluate(() => { const s = document.querySelector('.install-sheet'); return s.scrollWidth <= s.clientWidth; }));
  };
  const test = async (name, fn) => {
    try { await fn(); } catch (e) { e.message = `${name}: ${e.message}`; throw e; }
    console.log(`ok - ${name}`);
  };

  await test('Chrome Android: one tap installs, then nothing is offered', async () => {
    const pg = await open('chrome');
    assert(await pg.locator('#installGo').isDisabled());
    assert.equal(await fire(pg, 'accepted'), true);
    await visible(pg);
    await shot(pg, '1-android.png');
    await pg.tap('#installGo');
    await pg.waitForFunction(() => window.prompted === 1 && !document.querySelector('#installOverlay'));
    await pg.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
    assert(!(await pg.locator('#installRow').isVisible()));
    await pg.context().close();
  });

  await test('offered once, back button closes it, settings reopen it', async () => {
    const pg = await open('chrome');
    await pg.waitForFunction(() => history.state && history.state.layer === 1);
    await pg.evaluate(() => { history.back(); });
    await pg.waitForFunction(() => !document.querySelector('#installOverlay'));
    await pg.reload();
    assert.equal(await offered(pg), 0);
    assert.equal(await fire(pg, 'dismissed'), false);
    await pg.locator('#installBtn').scrollIntoViewIfNeeded();
    await shot(pg, '2-reglages.png');
    await pg.tap('#installBtn');
    await pg.tap('#installGo');
    await pg.waitForSelector('.install-steps');
    await pg.tap('#installLater');
    assert.equal(await offered(pg), 0);
    await pg.context().close();
  });

  await test('Chrome without its window: the steps after the wait', async () => {
    const pg = await open('chrome', { height: 430 });
    await pg.waitForSelector('.install-steps', { timeout: 7000 });
    await visible(pg);
    await shot(pg, '5-petite-hauteur.png');
    await pg.context().close();
  });

  await test('iPhone Safari: the steps at once', async () => {
    const pg = await open('safari', { width: 390, height: 664, scheme: 'dark', roster: true });
    assert.equal(await pg.locator('.install-steps li').count(), 3);
    assert(/Exporter/.test(await pg.locator('.install-sheet').innerText()));
    await visible(pg);
    await shot(pg, '3-iphone-nuit.png');
    await pg.context().close();
  });

  await test('another browser: reopened in Chrome or Safari', async () => {
    const samsung = await open('samsung');
    assert.match(await samsung.evaluate(() => openInUrl(deviceKind())), /^intent:\/\/127.*index\.html\?install=1#Intent;scheme=https;package=com\.android\.chrome;end$/);
    await shot(samsung, '4-autre-navigateur.png');
    await samsung.tap('#installGo'); // no Chrome to open here
    await samsung.waitForSelector('.install-steps', { timeout: 5000 });
    await visible(samsung);
    await samsung.context().close();
    const ios = await open('iosChrome');
    assert.match(await ios.evaluate(() => openInUrl(deviceKind())), /^x-safari-https:\/\/127/);
    await ios.context().close();
  });

  await test('?install=1 offers again and leaves the address', async () => {
    const pg = await open('chrome');
    await pg.tap('#installLater');
    await pg.goto(`${base}/index.html?install=1`);
    assert.equal(await offered(pg), 1);
    assert(!pg.url().includes('install=1'));
    await pg.context().close();
  });

  await test('installed app: nothing offered', async () => {
    for (const height of [780, 430]) {
      const pg = await open('chrome', { installed: true, height, query: '?install=1' });
      assert.equal(await offered(pg), 0);
      assert(!(await pg.locator('#installRow').isVisible()));
      if (height === 780) await shot(pg, '6-installee.png');
      await pg.context().close();
    }
  });

  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
})().catch((e) => { console.error(e); process.exit(1); });
