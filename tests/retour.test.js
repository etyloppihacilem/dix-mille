'use strict';

/* The phone's back button closes the open window, in every game.
   Run: node tests/retour.test.js   (needs the playwright package and Chromium) */

const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    }).listen(0, '127.0.0.1', () => resolve(server));
  });
}

const PLAYERS = ['Alice', 'Bob', 'Chloé'].map((name, i) => ({ id: `p${i}`, name, color: ['#e53935', '#1e88e5', '#43a047'][i] }));
const HISTORY = [{ gameId: 'g', game: 'yams', players: PLAYERS.map((p, i) => ({ ...p, score: 200 - i })), winners: ['p0'], endedAt: Date.now() }];

(async () => {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const errors = [];

  // Opens the home page, then the game: going back once too often shows it.
  const open = async (game) => {
    const ctx = await browser.newContext({ locale: 'fr-FR', viewport: { width: 412, height: 780 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const pg = await ctx.newPage();
    pg.on('pageerror', (e) => errors.push(`${game}: ${e.message}`));
    pg.on('dialog', (d) => d.accept());
    await pg.addInitScript(([r, h]) => {
      if (localStorage.getItem('roster-v1')) return;
      localStorage.setItem('roster-v1', r);
      localStorage.setItem('history-v1', h);
    }, [JSON.stringify(PLAYERS), JSON.stringify(HISTORY)]);
    await pg.goto(`${base}/index.html`);
    await pg.goto(`${base}/${game}.html`);
    return pg;
  };
  const layers = (pg, n) => pg.waitForFunction((k) => openLayers().length === k && ((history.state && history.state.layer) || 0) === k, n, { timeout: 3000 });
  const back = (pg) => pg.evaluate(() => { history.back(); });
  const leaves = async (pg) => { await back(pg); await pg.waitForURL('**/index.html', { timeout: 3000 }); };
  const test = async (name, fn) => {
    try { await fn(); } catch (e) { e.message = `${name}: ${e.message}`; throw e; }
    console.log(`ok - ${name}`);
  };

  for (const game of ['dix-mille', 'flechettes', 'yams', 'scoppa', 'poker']) {
    await test(`${game}: statistics, then the players menu, then the page`, async () => {
      const pg = await open(game);
      await layers(pg, 0);
      await pg.tap('#editBtn');
      await layers(pg, 1);
      await pg.tap('#statsBtn');
      await layers(pg, 2);
      await back(pg);
      await layers(pg, 1);
      assert.equal(await pg.locator('.stats-overlay').count(), 0);
      assert(await pg.locator('#editPanel').isVisible());
      await back(pg);
      await layers(pg, 0);
      assert(await pg.locator('#playPanel').isVisible());
      await leaves(pg);
      await pg.context().close();
    });

    await test(`${game}: windows closed on screen need no extra press`, async () => {
      const pg = await open(game);
      for (let i = 0; i < 3; i++) {
        await pg.tap('#editBtn');
        await pg.tap('#statsBtn');
        await layers(pg, 2);
        await pg.tap('.stats-head .icon-btn');
        await layers(pg, 1);
        await pg.tap('#doneBtn');
        await pg.tap('#editBtn'); // at once, before the browser is done
        await pg.tap('#editBtn');
        await layers(pg, 0);
      }
      await leaves(pg);
      await pg.context().close();
    });
  }

  await test('scoppa: primiera calculator, redrawn at each card', async () => {
    const pg = await open('scoppa');
    await pg.locator('.calc-btn').first().tap();
    await layers(pg, 1);
    await pg.locator('.prim-card').first().tap();
    await pg.locator('.prim-card').nth(9).tap();
    await layers(pg, 1);
    await back(pg);
    await layers(pg, 0);
    await leaves(pg);
    await pg.context().close();
  });

  await test('poker: typed value cancelled, the menu stays open', async () => {
    const pg = await open('poker');
    await pg.tap('#editBtn');
    await pg.locator('.chip.other').first().tap();
    await layers(pg, 2);
    await back(pg);
    await layers(pg, 1);
    assert.equal(await pg.locator('.num-overlay').count(), 0);
    await pg.context().close();
  });

  await test('joueurs: QR code, players window, scanner, game statistics', async () => {
    const pg = await open('joueurs');
    await pg.tap('#managePill');
    await pg.locator('.player .mini-btn').nth(1).tap();
    await layers(pg, 2);
    await back(pg);
    await layers(pg, 1);
    assert(await pg.locator('#rosterOverlay').isVisible());
    await back(pg);
    await layers(pg, 0);
    await pg.tap('#scanBtn');
    await layers(pg, 1);
    await pg.waitForFunction(() => scan.stream);
    await back(pg);
    await layers(pg, 0);
    await pg.waitForFunction(() => !scan.stream);
    await pg.locator('.past-game summary').tap();
    await pg.locator('.past-game .wide-btn').first().tap();
    await layers(pg, 1);
    await back(pg);
    await layers(pg, 0);
    await leaves(pg);
    await pg.context().close();
  });

  await test('page reloaded with a window open', async () => {
    const pg = await open('joueurs');
    await pg.tap('#managePill');
    await layers(pg, 1);
    await pg.reload();
    await layers(pg, 0);
    await leaves(pg);
    await pg.context().close();
  });

  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
})().catch((e) => { console.error(e); process.exit(1); });
