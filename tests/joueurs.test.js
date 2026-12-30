'use strict';

/* Players window and scroll of the statistics page, in a mobile browser.
   Run: node tests/joueurs.test.js   (needs the playwright package and Chromium)
   SHOTS=dir also saves screenshots. */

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

const NAMES = ['Alice', 'Bob', 'Chloé', 'David', 'Emma', 'Farid', 'Gaëlle', 'Hugo', 'Inès', 'Jules', 'Karim', 'Léa'];
const COLORS = ['#e53935', '#1e88e5', '#43a047', '#8e24aa', '#fb8c00', '#00897b'];
const ROSTER = NAMES.map((name, i) => ({ id: `p${i}`, name, color: COLORS[i % COLORS.length] }));
const HISTORY = Array.from({ length: 60 }, (_, i) => {
  const players = [0, 1, 2, 3].map((k) => ({ ...ROSTER[(i + k) % 5], score: 10000 - k * 700 - i * 10, turns: 12 }));
  return { gameId: `g${i}`, game: ['dix-mille', 'yams', 'flechettes'][i % 3], players, winners: [players[0].id], endedAt: Date.now() - (60 - i) * 20 * 3600e3 };
});

(async () => {
  const server = await serve();
  const browser = await chromium.launch();
  const url = `http://127.0.0.1:${server.address().port}/joueurs.html`;
  const errors = [];
  const open = async ({ height = 780, init, scheme = 'light' } = {}) => {
    const ctx = await browser.newContext({ locale: 'fr-FR', viewport: { width: 412, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: scheme, serviceWorkers: 'block' });
    const pg = await ctx.newPage();
    pg.on('pageerror', (e) => errors.push(e.message));
    pg.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'Zoé' : undefined));
    await pg.addInitScript(([r, h]) => {
      if (localStorage.getItem('roster-v1')) return;
      localStorage.setItem('roster-v1', r);
      localStorage.setItem('history-v1', h);
    }, [JSON.stringify(ROSTER), JSON.stringify(HISTORY)]);
    if (init) await pg.addInitScript(init);
    await pg.goto(url);
    return pg;
  };
  const shot = async (pg, name) => { if (process.env.SHOTS) await pg.screenshot({ path: path.join(process.env.SHOTS, name) }); };
  const top = (pg) => pg.evaluate(() => Math.round(document.body.scrollTop));
  const settle = (pg) => pg.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const near = (a, b, msg) => assert(Math.abs(a - b) <= 2, `${msg}: ${a} != ${b}`);
  const inside = async (pg, sel, limit) => {
    const b = await pg.locator(sel).boundingBox();
    assert(b.y >= 0 && b.y + b.height <= limit + 1, `${sel} hors de l'écran : ${JSON.stringify(b)}`);
  };
  const row = (id) => `.player[data-id="${id}"]`;
  const test = async (name, fn) => { await fn(); console.log(`ok - ${name}`); };

  await test('the page keeps its place while players are edited', async () => {
    const pg = await open();
    await shot(pg, '1-page.png');
    await pg.locator('#manageBtn').scrollIntoViewIfNeeded();
    const y = await top(pg);
    const button = async () => Math.round((await pg.locator('#manageBtn').boundingBox()).y);
    const by = await button();
    assert(y > 1000);
    await pg.tap('#manageBtn');
    await shot(pg, '2-fenetre.png');
    await inside(pg, '#rosterClose', 780);
    await inside(pg, '#newPlayerBtn', 780);
    await pg.fill(`${row('p0')} .name-input`, 'Alicia');
    await pg.tap(`${row('p1')} .roster-extra .mini-btn`);
    near(await top(pg), y, 'scroll while editing');
    await pg.tap('#rosterClose');
    assert(await pg.locator('#rosterOverlay').isHidden());
    await settle(pg);
    near(await button(), by, 'button after closing');
    const stats = await pg.locator('#globalStats').innerText();
    assert(stats.includes('Alicia') && !stats.includes('Alice'));
    await pg.context().close();
  });

  await test('the list of the window keeps its place too', async () => {
    const pg = await open();
    await pg.tap('#managePill');
    const list = () => pg.evaluate(() => Math.round(document.querySelector('#players').scrollTop));
    await pg.evaluate(() => { document.querySelector('#players').scrollTop = 1e4; });
    const y = await list();
    assert(y > 0);
    await pg.tap(`${row('p10')} .roster-extra .mini-btn`);
    near(await list(), y, 'guest');
    await pg.tap(`${row('p11')} button.dot`);
    await pg.waitForSelector('.palette');
    const [pal, box] = [await pg.locator('.palette').boundingBox(), await pg.locator('#players').boundingBox()];
    assert(pal.y + pal.height <= box.y + box.height + 1, 'palette visible');
    await shot(pg, '3-couleurs.png');
    await pg.tap('.palette button:nth-child(4)');
    assert.equal(await pg.evaluate(() => rosterById('p11').color), '#43a047');
    await pg.context().close();
  });

  await test('add, remove, reorder, QR above the window, one Échap at a time', async () => {
    const pg = await open();
    await pg.tap('#managePill');
    // Drag the first player below the second one.
    const a = await pg.locator(`${row('p0')} .handle`).boundingBox();
    const b = await pg.locator(`${row('p1')} .handle`).boundingBox();
    await pg.mouse.move(a.x + 10, a.y + 20);
    await pg.mouse.down();
    await pg.mouse.move(b.x + 10, b.y + b.height - 4, { steps: 5 });
    await pg.mouse.up();
    assert.deepEqual(await pg.evaluate(() => roster.slice(0, 2).map((p) => p.id)), ['p1', 'p0']);
    await pg.tap('#newGuestBtn');
    assert.equal(await pg.evaluate(() => roster.at(-1).name), 'Zoé');
    await pg.tap('#newPlayerBtn');
    assert.equal(await pg.evaluate(() => document.activeElement.value), await pg.evaluate(() => roster.at(-1).name));
    await pg.locator('.player').last().locator('.del-btn').tap();
    assert.equal(await pg.evaluate(() => roster.length), 13);
    await pg.locator(`${row('p1')} .mini-btn`).last().tap();
    await pg.waitForSelector('.qr-box svg');
    await pg.keyboard.press('Escape');
    assert.equal(await pg.locator('#statsOverlay').count(), 0);
    assert(await pg.locator('#rosterOverlay').isVisible());
    await pg.keyboard.press('Escape');
    assert(await pg.locator('#rosterOverlay').isHidden());
    await pg.context().close();
  });

  await test('removing a game keeps the page and the unfolded games', async () => {
    const pg = await open();
    await pg.tap('.more-btn');
    const game = pg.locator('.past-game').nth(30);
    await game.locator('summary').tap();
    await game.locator('.danger').scrollIntoViewIfNeeded();
    const y = await top(pg);
    await game.locator('.danger').tap();
    await settle(pg);
    near(await top(pg), y, 'scroll after removal');
    assert.equal(await pg.locator('.past-game').count(), 40);
    await pg.context().close();
  });

  await test('name visible with the keyboard, page resized (412x430)', async () => {
    const pg = await open({ scheme: 'dark' });
    await pg.tap('#managePill');
    await pg.tap(`${row('p8')} .name-input`);
    await pg.setViewportSize({ width: 412, height: 430 });
    await pg.waitForTimeout(100);
    await inside(pg, `${row('p8')} .name-input`, 430);
    await inside(pg, '#rosterClose', 430);
    await inside(pg, '#newPlayerBtn', 430);
    await shot(pg, '4-clavier.png');
    await pg.context().close();
  });

  // Chrome on Android leaves the page at full height behind the keyboard and
  // only shrinks (and pans) the visual viewport.
  await test('name visible with the keyboard over the page', async () => {
    const pg = await open({
      init: () => {
        const vv = new EventTarget();
        Object.assign(vv, { height: innerHeight, width: innerWidth, offsetTop: 0, offsetLeft: 0, scale: 1 });
        Object.defineProperty(window, 'visualViewport', { value: vv });
      },
    });
    await pg.tap('#managePill');
    await pg.tap(`${row('p8')} .name-input`);
    await pg.evaluate(() => { Object.assign(visualViewport, { height: 430, offsetTop: 120 }); visualViewport.dispatchEvent(new Event('resize')); });
    for (const sel of [`${row('p8')} .name-input`, '#rosterClose', '#newPlayerBtn']) {
      const b = await pg.locator(sel).boundingBox();
      assert(b.y >= 120 && b.y + b.height <= 551, `${sel} hors de la zone visible : ${JSON.stringify(b)}`);
    }
    await pg.context().close();
  });

  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
})().catch((e) => { console.error(e); process.exit(1); });
