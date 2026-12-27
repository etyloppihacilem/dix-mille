'use strict';

/* Dix-mille, turns entered roll by roll, in a mobile browser (Playwright).
   Run: node tests/addition.test.js   (needs the playwright package and Chromium)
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
  { id: 'c', name: 'Maximilienne', color: '#1e88e5' },
];

(async () => {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const pg = await ctx.newPage();
    const errors = [];
    pg.on('pageerror', (e) => errors.push(e.message));
    const shot = async (name) => {
      if (!process.env.SHOTS) return;
      await pg.waitForFunction(() => !document.querySelector('#toast.show'));
      await pg.waitForTimeout(250);
      await pg.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
    };
    const key = (k) => pg.click(`#keypad [data-k="${k}"]`);
    const type = async (v) => { for (const d of String(v)) await key(d); };
    const roll = async (v) => { await type(v); await key('roll'); };
    const st = () => pg.evaluate(() => ({ scores: state.players.map((p) => p.score), turn: state.turnId, rolls: state.rolls, log: state.log.map((e) => e.v) }));
    const text = (sel) => pg.$eval(sel, (e) => e.textContent.replace(/\s/g, ' ').trim());
    const keys = () => pg.$$eval('#keypad button', (els) => els.filter((e) => e.offsetParent).map((e) => e.dataset.k));

    await pg.goto(`${base}/dix-mille.html`);
    await pg.evaluate((players) => {
      localStorage.clear();
      localStorage.setItem('roster-v1', JSON.stringify(players));
      // A game saved by an earlier version, without rolls.
      localStorage.setItem('dix-mille-state-v1', JSON.stringify({ gameId: 'test', players: players.map((p) => ({ ...p, score: 1000, last: null })), turnId: 'a', selectedId: 'a' }));
    }, PLAYERS);
    await pg.reload();

    // Off by default: the keypad is the usual one.
    const usual = ['1', '2', '3', 'back', '4', '5', '6', 'sign', '7', '8', '9', 'undo', '00', '0', 'ok'];
    assert.deepStrictEqual(await keys(), usual);
    assert.strictEqual(await pg.isVisible('#rollsLine'), false);
    const height = () => pg.$eval('#keypad', (e) => e.offsetHeight);
    const usualHeight = await height();

    await pg.click('#editBtn');
    await pg.click('#rollsChoice .chip:nth-child(2)');
    await shot('1-reglage');
    await pg.click('#doneBtn');
    assert.deepStrictEqual(await keys(), ['1', '2', '3', 'back', '4', '5', '6', 'roll', '7', '8', '9', 'undo', '00', '0', 'miss', 'made']);
    assert.strictEqual(await height(), usualHeight);

    // Nothing rolled: neither + nor ✓ records anything.
    await key('roll');
    await key('made');
    assert.deepStrictEqual((await st()).log, []);

    // Rolls add up; what is being typed counts as the last one.
    await roll(100);
    await roll(50);
    await type(200);
    assert.strictEqual(await text('#rollsList'), '100 + 50 + 200');
    assert.strictEqual(await text('#rollsSum'), '= 350');
    assert.strictEqual(await text('#entryCalc'), '1 000 + 350 = 1 350');
    await shot('2-lancers');
    await key('made');
    assert.deepStrictEqual(await st(), { scores: [1350, 1000, 1000], turn: 'b', rolls: {}, log: [350] });

    // Missed: the whole turn is worth 0. Undo brings the rolls back.
    await roll(300);
    await roll(400);
    await key('miss');
    assert.deepStrictEqual(await st(), { scores: [1350, 1000, 1000], turn: 'c', rolls: {}, log: [350, 0] });
    await key('undo');
    assert.deepStrictEqual(await st(), { scores: [1350, 1000, 1000], turn: 'b', rolls: { b: [300, 400] }, log: [350] });
    await pg.click('#redoBtn');
    assert.deepStrictEqual(await st(), { scores: [1350, 1000, 1000], turn: 'c', rolls: {}, log: [350, 0] });
    await key('undo');

    // ↶ and ⌫ take back the last roll; the turn survives a reload.
    await key('undo');
    assert.deepStrictEqual((await st()).rolls, { b: [300] });
    await roll(150);
    assert.strictEqual(await pg.isVisible('#redoBtn'), false, 'a new roll drops the redo');
    await roll(600);
    await key('back');
    await pg.reload();
    assert.deepStrictEqual((await st()).rolls, { b: [300, 150] });

    // Another player touched, then a score corrected: the rolls stay with Bob.
    await pg.click('.player[data-id="a"] .name');
    assert.strictEqual(await text('.player[data-id="b"] .add-box'), '+ 450');
    await pg.click('.player[data-id="c"] .score');
    assert.deepStrictEqual(await keys(), usual, 'correcting uses the usual keys');
    await type(2000);
    await key('ok');
    await pg.click('.player[data-id="b"] .name');
    await key('made');
    assert.deepStrictEqual((await st()).scores, [1350, 1450, 2000]);

    // Usual rolls in one tap each, after the one being typed.
    const quick = (v) => pg.click(`#quickRolls .chip:text-is("${v}")`);
    await quick(100);
    await quick(50);
    await type(350);
    await quick(1000);
    assert.deepStrictEqual((await st()).rolls, { c: [100, 50, 350, 1000] });
    for (let i = 0; i < 4; i++) await key('undo');
    assert.deepStrictEqual((await st()).rolls, {});

    // Missed on the first throw, and physical keyboard.
    await key('miss');
    assert.strictEqual((await st()).turn, 'a');
    for (const k of ['5', '0', '+', '1', '0', '0', 'Enter']) await pg.keyboard.press(k);
    assert.deepStrictEqual((await st()).scores, [1500, 1450, 2000]);

    // Long turn: the last roll stays in view and everything fits.
    for (let i = 0; i < 12; i++) await roll(1000 + i * 50);
    await pg.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    for (const [width, h] of [[412, 780], [412, 430], [320, 568]]) {
      await pg.setViewportSize({ width, height: h });
      await pg.waitForTimeout(200);
      await pg.evaluate(() => render());
      await shot(`3-nuit-${width}x${h}`);
      const fit = await pg.evaluate(() => {
        const l = document.querySelector('#rollsList');
        return {
          pad: document.querySelector('#keypad').getBoundingClientRect().bottom <= innerHeight,
          wide: document.documentElement.scrollWidth <= innerWidth,
          last: l.scrollLeft + l.clientWidth >= l.scrollWidth - 1,
          sum: document.querySelector('#rollsSum').getBoundingClientRect().right <= innerWidth,
          keys: [...document.querySelectorAll('#keypad button, #quickRolls button')].every((b) => b.scrollWidth <= b.clientWidth),
          list: document.querySelector('#players').clientHeight >= 50,
        };
      });
      assert.deepStrictEqual(fit, { pad: true, wide: true, last: true, sum: true, keys: true, list: true }, `${width}x${h}`);
    }
    await pg.click('#editBtn');
    await shot('4-reglage-320');
    assert.ok(await pg.$eval('#doneBtn', (e) => e.getBoundingClientRect().bottom <= innerHeight));

    // Back to turn totals; computer keypad.
    await pg.click('#rollsChoice .chip:nth-child(1)');
    await pg.evaluate(() => setKeypadLayout('computer'));
    await pg.click('#doneBtn');
    assert.deepStrictEqual(await keys(), ['7', '8', '9', 'back', '4', '5', '6', 'sign', '1', '2', '3', 'undo', '00', '0', 'ok']);
    await type(500);
    await key('ok');
    assert.deepStrictEqual(await st(), { scores: [1500, 1950, 2000], turn: 'c', rolls: {}, log: [350, 2000, 450, 0, 150, 500] });

    assert.deepStrictEqual(errors, []);
    console.log('ok');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
