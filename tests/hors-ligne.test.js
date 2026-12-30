'use strict';

/* Opening the app without network: every page comes from the service worker.
   Run: node tests/hors-ligne.test.js   (SHOTS=<dir> saves screenshots) */

const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const ROOT = process.env.APP_ROOT || path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm' };
const PAGES = ['', 'index.html', 'dix-mille.html', 'yams.html', 'scoppa.html', 'flechettes.html', 'poker.html', 'joueurs.html', 'autre.html'];

(async () => {
  // ok: normal; down: connection cut; hang: connected but nothing comes (weak
  // signal); error: a 503 page (captive wifi, site down).
  let mode = 'ok';
  let release = null; // number of a pretend next version
  const server = http.createServer((req, res) => {
    if (mode === 'down') { req.socket.destroy(); return; }
    if (mode === 'hang') return;
    if (mode === 'error') { res.writeHead(503, { 'Content-Type': 'text/html' }); res.end('<h1>503</h1>'); return; }
    let file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (file.endsWith(path.sep)) file += 'index.html';
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
    let body = fs.readFileSync(file);
    if (release && /(sw|common)\.js$/.test(file)) {
      body = String(body).replace(/scores-v\d+/, `scores-v${release}`).replace(/APP_VERSION = \d+/, `APP_VERSION = ${release}`);
    }
    // Same browser cache as GitHub Pages: 10 minutes.
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' });
    res.end(body);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const errors = [];

  // One visit with network, on the home page only.
  const visit = async () => {
    mode = 'ok'; release = null;
    const ctx = await browser.newContext({ locale: 'fr-FR', viewport: { width: 412, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx.addInitScript(() => { try { localStorage.setItem('install-offered', '1'); } catch (e) { /* browser error page */ } });
    const pg = await ctx.newPage();
    pg.setDefaultTimeout(8000);
    pg.on('pageerror', (e) => errors.push(e.message));
    const cdp = await ctx.newCDPSession(pg);
    await pg.goto(base);
    await pg.waitForFunction(() => navigator.serviceWorker.controller);
    await cdp.send('Network.clearBrowserCache'); // only the app's own cache counts
    return pg;
  };
  const shot = async (pg, name) => { if (process.env.SHOTS) await pg.screenshot({ path: path.join(process.env.SHOTS, name) }); };
  let failed = 0;
  const test = async (name, fn) => {
    try { await fn(); console.log(`ok - ${name}`); } catch (e) { failed += 1; console.log(`FAIL - ${name}: ${e.stack}`); }
  };

  for (const m of ['down', 'hang', 'error']) {
    await test(`every page opens, network ${m}`, async () => {
      const pg = await visit();
      mode = m;
      for (const p of PAGES) {
        const t = Date.now();
        await pg.goto(base + p);
        assert(await pg.evaluate(() => typeof APP_VERSION === 'number' && document.styleSheets.length > 0
          && [...document.styleSheets].every((s) => s.cssRules.length > 0)), `${p} incomplete`);
        assert(await pg.locator('h1').first().isVisible(), `${p} empty`);
        assert(Date.now() - t < 3000, `${p} slow`);
      }
      await pg.context().close();
    });
  }

  // Real application window (--app), and the whole browser closed in between.
  await test('installed app: closed, opened offline, a turn scored, closed, opened again', async () => {
    for (const height of [780, 430]) {
      const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'scores-'));
      const launch = async (page) => {
        const ctx = await chromium.launchPersistentContext(profile, { locale: 'fr-FR', channel: 'chromium', args: [`--app=${base}${page}`], viewport: { width: 412, height }, deviceScaleFactor: 2, hasTouch: true }); // isMobile would lose the app window
        const pg = ctx.pages()[0] || await ctx.waitForEvent('page');
        pg.setDefaultTimeout(8000);
        await pg.waitForFunction(() => typeof APP_VERSION === 'number');
        assert(await pg.evaluate(() => matchMedia('(display-mode: standalone)').matches), 'not an app window');
        return pg;
      };
      mode = 'ok'; release = null;
      let pg = await launch('');
      await pg.waitForFunction(() => navigator.serviceWorker.controller);
      await pg.evaluate(() => {
        const players = [['a', 'Alice', '#e53935'], ['b', 'Bob', '#1e88e5']].map(([id, name, color]) => ({ id, name, color }));
        localStorage.setItem('install-offered', '1');
        localStorage.setItem('roster-v1', JSON.stringify(players));
        localStorage.setItem('dix-mille-state-v1', JSON.stringify({ gameId: 'test', players: players.map((p) => ({ ...p, score: 0, last: null })), turnId: 'a', selectedId: 'a' }));
      });
      await pg.context().close();

      mode = 'down';
      pg = await launch('');
      await pg.waitForFunction(() => /sans réseau/.test(document.querySelector('#appVersion').textContent));
      if (height === 780) {
        await shot(pg, '1-accueil-sans-reseau.png');
        await pg.locator('#appVersion').scrollIntoViewIfNeeded();
        await shot(pg, '2-version.png');
        await pg.evaluate(() => scrollTo(0, 0));
      }
      await pg.tap('a[href="dix-mille.html"]');
      await pg.waitForURL(/dix-mille/);
      const pad = await pg.locator('#keypad').boundingBox();
      assert(pad.y + pad.height <= height, 'keypad out of the screen');
      for (const k of ['5', '00', 'ok']) await pg.tap(`#keypad [data-k="${k}"]`);
      await shot(pg, height === 780 ? '3-dix-mille-sans-reseau.png' : '4-petite-hauteur.png');
      await pg.context().close();

      pg = await launch('dix-mille.html');
      assert.match(await pg.locator('.player').first().innerText(), /500/);
      await pg.context().close();
      fs.rmSync(profile, { recursive: true, force: true });
    }
  });

  await test('links with ?… or an unknown address open offline', async () => {
    const pg = await visit();
    mode = 'down';
    await pg.goto(`${base}index.html?install=1`);
    assert(await pg.locator('.game-card').first().isVisible());
    await pg.goto(`${base}inconnu.html`);
    assert(await pg.locator('.game-card').first().isVisible());
    await pg.context().close();
  });

  await test('QR decoder available offline', async () => {
    const pg = await visit();
    mode = 'down';
    assert(await pg.evaluate(() => fetch('vendor/zxing-reader-3.1.6.wasm').then((r) => r.ok, () => false)));
    await pg.context().close();
  });

  await test('new version: shown on the home page by itself, complete, then offline', async () => {
    const pg = await visit();
    release = 999;
    await pg.goto(base); // files of the old version are still in the browser cache
    await pg.waitForFunction(() => APP_VERSION === 999);
    mode = 'down';
    await pg.goto(`${base}poker.html`);
    assert.equal(await pg.evaluate(() => APP_VERSION), 999);
    assert.deepEqual(await pg.evaluate(() => caches.keys()), ['scores-v999']);
    await pg.context().close();
  });

  await test('new version during a game: the page is not reloaded', async () => {
    const pg = await visit();
    await pg.goto(`${base}dix-mille.html`);
    release = 999;
    await pg.evaluate(async () => {
      window.stillHere = true;
      const changed = new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r));
      await (await navigator.serviceWorker.ready).update();
      await changed;
    });
    await pg.waitForTimeout(500);
    assert(await pg.evaluate(() => window.stillHere === true));
    await pg.context().close();
  });

  await test('every file of the app is in the cache list', async () => {
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const files = ['', 'icons/', 'vendor/'].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).map((f) => d + f))
      .filter((f) => /\.(html|js|css|wasm|png|webmanifest)$/.test(f) && f !== 'sw.js');
    assert.deepEqual(files.filter((f) => !sw.includes(`'${f}'`)), []);
  });

  if (errors.length) { failed += 1; console.log('page errors', errors); }
  await browser.close();
  server.closeAllConnections();
  server.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
