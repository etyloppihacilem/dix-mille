'use strict';

/* Dix-mille live standing tests, in a mobile browser (Playwright).
   Run: node tests/dix-mille.test.js   (needs the playwright package and Chromium)
   SHOTS=<folder> also saves screenshots there. */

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

const PLAYERS = [
  { id: 'a', name: 'Alice', color: '#e53935' },
  { id: 'b', name: 'Bob', color: '#fdd835' },
  { id: 'c', name: 'Chloé', color: '#1e88e5' },
  { id: 'd', name: 'Maximilienne', color: '#000000' },
];

(async () => {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ locale: 'fr-FR', viewport: { width: 412, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const pg = await ctx.newPage();
    const errors = [];
    pg.on('pageerror', (e) => errors.push(e.message));
    const shot = async (name) => { if (process.env.SHOTS) await pg.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) }); };
    const load = async (game, key, start) => {
      await pg.goto(`${base}/${game}.html`);
      await pg.evaluate(([players, k, score]) => {
        localStorage.clear();
        localStorage.setItem('roster-v1', JSON.stringify(players));
        localStorage.setItem(k, JSON.stringify({ gameId: 'test', players: players.map((p) => ({ ...p, score, last: null })), turnId: 'a', selectedId: 'a' }));
      }, [PLAYERS, key, start]);
      await pg.reload();
    };
    const play = async (v) => {
      for (const d of String(v)) await pg.click(`#keypad [data-k="${d}"]`);
      await pg.click('#keypad [data-k="ok"]');
    };
    const ranks = () => pg.$$eval('.player .dot', (els) => els.map((e) => e.textContent));
    const crowns = () => pg.$$eval('.player .name', (els) => els.map((e) => e.textContent.includes('👑')));

    await load('dix-mille', 'dix-mille-state-v1', 0);
    assert.deepStrictEqual(await ranks(), ['', '', '', ''], 'nothing before the first points');
    await play(500);
    assert.deepStrictEqual(await ranks(), ['1er', '2e', '2e', '2e']);
    await play(1200);
    await play(500);
    await play(3050);
    assert.deepStrictEqual(await ranks(), ['3e', '2e', '3e', '1er'], 'level players share a place');
    assert.deepStrictEqual(await crowns(), [false, false, false, true]);
    assert.deepStrictEqual(await pg.$$eval('.player', (els) => els.map((e) => e.dataset.id)), ['a', 'b', 'c', 'd'], 'turn order kept');
    await shot('1-classement-jour');

    await play(2550);
    assert.deepStrictEqual(await ranks(), ['1er', '3e', '4e', '1er'], 'two leaders');
    assert.deepStrictEqual(await crowns(), [true, false, false, true]);
    await pg.click('#keypad [data-k="undo"]');
    assert.deepStrictEqual(await ranks(), ['3e', '2e', '3e', '1er'], 'undo');
    await pg.click('.player[data-id="c"] .score');
    await play(10400);
    assert.deepStrictEqual(await ranks(), ['4e', '3e', '1er', '2e'], 'corrected score');

    await pg.waitForFunction(() => !document.querySelector('#toast.show'));
    await pg.waitForTimeout(300);

    // Everything fits, narrow phone and visible keyboard included.
    await pg.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    for (const [width, height] of [[412, 780], [412, 430], [320, 568]]) {
      await pg.setViewportSize({ width, height });
      await pg.waitForTimeout(200);
      await shot(`nuit-${width}x${height}`);
      const fit = await pg.evaluate(() => ({
        wide: document.querySelector('#players').scrollWidth <= document.querySelector('#players').clientWidth,
        pad: document.querySelector('#keypad').getBoundingClientRect().bottom <= innerHeight,
        rank: [...document.querySelectorAll('.dot.rank')].every((d) => d.scrollWidth <= d.clientWidth),
      }));
      assert.deepStrictEqual(fit, { wide: true, pad: true, rank: true }, `${width}x${height}`);
    }

    // Darts share this score sheet and keep plain dots.
    await load('flechettes', JSON.parse(await pg.evaluate(async () => {
      const html = await (await fetch('flechettes.html')).text();
      return JSON.stringify(html.match(/storageKey: '([^']+)'/)[1]);
    })), 501);
    await play(60);
    assert.deepStrictEqual(await ranks(), ['', '', '', '']);

    assert.deepStrictEqual(errors, []);
    console.log('ok');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
