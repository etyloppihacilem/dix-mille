'use strict';

/* Rules of each game, behind the (?) button, in a mobile browser (Playwright).
   Run: node tests/regles.test.js   (needs the playwright package and Chromium)
   SHOTS=<folder> also saves screenshots there. */

const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const GAMES = ['dix-mille', 'yams', 'scoppa', 'flechettes', 'poker'];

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

(async () => {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    // Installed on Android, keyboard up, narrow phone; day and night.
    for (const [width, height, theme] of [[412, 780, 'light'], [412, 780, 'dark'], [412, 430, 'light'], [360, 640, 'light']]) {
      const ctx = await browser.newContext({ locale: 'fr-FR', viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      await ctx.addInitScript((t) => localStorage.setItem('theme', t), theme);
      const pg = await ctx.newPage();
      const errors = [];
      pg.on('pageerror', (e) => errors.push(e.message));
      for (const game of GAMES) {
        const at = `${game} ${width}x${height}`;
        const shot = async (name) => { if (process.env.SHOTS) await pg.screenshot({ path: path.join(process.env.SHOTS, `${game}-${width}x${height}-${theme}-${name}.png`) }); };
        await pg.goto(`${base}/${game}.html`);
        const bar = await pg.evaluate(() => {
          const h1 = document.querySelector('.topbar h1');
          const last = document.querySelector('.topbar-actions').getBoundingClientRect();
          const title = document.querySelector('.title').getBoundingClientRect();
          const btn = document.querySelector('#rulesBtn').getBoundingClientRect();
          return { cut: h1.scrollWidth - h1.clientWidth, right: last.right, gap: last.left - btn.right, inTitle: title.right - btn.right };
        });
        await shot('barre');
        assert(bar.cut <= 0, `${at}: name cut by ${bar.cut}px`);
        assert(bar.right <= width && bar.gap >= 0 && bar.inTitle >= 0, `${at}: top bar overflows ${JSON.stringify(bar)}`);

        const saved = () => pg.evaluate(() => JSON.stringify(state));
        const before = await saved();
        await pg.tap('#rulesBtn');
        const sheet = await pg.evaluate(() => {
          const s = document.querySelector('.rules-sheet');
          const r = s.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, wide: s.scrollWidth - s.clientWidth, tables: [...s.querySelectorAll('.stats-table-wrap')].map((t) => t.scrollWidth - t.clientWidth) };
        });
        assert(sheet.top >= 0 && sheet.bottom <= height + 1, `${at}: window off screen`);
        assert(sheet.wide <= 0 && sheet.tables.every((x) => x <= 0), `${at}: scrolls sideways`);
        await shot('regles');
        // The last line can be reached.
        const end = await pg.evaluate(() => {
          const s = document.querySelector('.rules-sheet');
          s.scrollTop = s.scrollHeight;
          return s.lastElementChild.getBoundingClientRect().bottom;
        });
        assert(end <= height, `${at}: end of the rules hidden`);
        await shot('regles-fin');

        await pg.keyboard.press('5');
        await pg.keyboard.press('Enter');
        assert.equal(await saved(), before, `${at}: keys reach the game`);
        // Back button, cross, backdrop.
        await pg.waitForFunction(() => history.state && history.state.layer === 1);
        await pg.evaluate(() => { history.back(); });
        await pg.waitForSelector('.rules-sheet', { state: 'detached' });
        assert(pg.url().endsWith(`${game}.html`));
        await pg.tap('#rulesBtn');
        await pg.tap('.rules-sheet .icon-btn');
        assert.equal(await pg.locator('.rules-sheet').count(), 0);
        await pg.tap('#rulesBtn');
        await pg.touchscreen.tap(width / 2, 5);
        assert.equal(await pg.locator('.rules-sheet').count(), 0);
        assert.equal(await saved(), before, `${at}: reading changes nothing`);
      }
      assert.deepEqual(errors, []);
      await ctx.close();
      console.log(`ok - ${width}x${height} ${theme}`);
    }
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
