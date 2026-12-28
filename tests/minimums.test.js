'use strict';

/* Dix-mille rules applied to the entry of a turn: minimums, and players at
   10 000 who do not play again, in a mobile browser (Playwright).
   Run: node tests/minimums.test.js   (needs the playwright package and Chromium)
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

const PLAYERS = ['Alice', 'Bob', 'Chloé'].map((name, i) => ({ id: 'abc'[i], name, color: ['#e53935', '#fdd835', '#1e88e5'][i] }));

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
      await pg.waitForTimeout(250);
      await pg.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
    };
    const load = async (scores, turn = 'a', rolls = false, game = 'dix-mille') => {
      await pg.goto(`${base}/${game}.html`);
      await pg.evaluate(([players, points, turnId, on, g]) => {
        localStorage.clear();
        if (on) localStorage.setItem('dix-mille-rolls', '1');
        localStorage.setItem('roster-v1', JSON.stringify(players));
        localStorage.setItem(`${g}-state-v1`, JSON.stringify({ gameId: 'test', players: players.map((p, i) => ({ ...p, score: points[i], last: null })), turnId, selectedId: turnId }));
      }, [PLAYERS, scores, turn, rolls, game]);
      await pg.reload();
    };
    const key = (k) => pg.click(`#keypad [data-k="${k}"]`);
    const type = async (v) => { for (const d of String(v)) await key(d); };
    const play = async (v) => { await type(v); await key('ok'); };
    const clear = async () => { while (await pg.evaluate(() => state.input)) await key('back'); };
    const st = () => pg.evaluate(() => [state.players.map((p) => p.score), state.turnId, state.log.length]);
    const toastText = () => pg.$eval('#toast', (e) => e.textContent.replace(/\s/g, ' '));

    // Entering, then below 5 000: 250. What was typed stays, to be fixed.
    await load([0, 4950, 5000]);
    await play(200);
    assert.deepStrictEqual(await st(), [[0, 4950, 5000], 'a', 0]);
    assert.strictEqual(await toastText(), '250 points minimum pour entrer');
    await shot('1-minimum-entree');
    await clear();
    await play(250);
    await play(200);
    assert.strictEqual(await toastText(), '250 points minimum pour valider');
    await clear();
    await play(250);
    assert.deepStrictEqual(await st(), [[250, 5200, 5000], 'c', 2]);
    // From 5 000 exactly: 500.
    await play(450);
    assert.strictEqual(await toastText(), '500 points minimum pour valider');
    await shot('2-minimum-500');
    await clear();
    await play(500);
    assert.deepStrictEqual(await st(), [[250, 5200, 5500], 'a', 3]);
    // Missed turn, and points taken back with ±.
    await key('ok');
    await type(300);
    await key('sign');
    await key('ok');
    assert.deepStrictEqual(await st(), [[250, 4900, 5500], 'c', 5]);
    // A corrected score is free.
    await pg.click('.player[data-id="a"] .score');
    await play(50);
    assert.deepStrictEqual((await st())[0], [50, 4900, 5500]);

    // Roll by roll: refused without losing the rolls.
    await load([0, 0, 0], 'a', true);
    await type(100); await key('roll'); await type(100);
    await key('made');
    assert.deepStrictEqual(await st(), [[0, 0, 0], 'a', 0]);
    await key('roll'); await type(50); await key('made');
    assert.deepStrictEqual(await st(), [[250, 0, 0], 'b', 1]);
    await type(100); await key('miss');
    assert.deepStrictEqual(await st(), [[250, 0, 0], 'c', 2]);

    // At 10 000, skipped from then on, and cannot be picked; undo gives the hand back.
    await load([9500, 9000, 3000]);
    await play(500);
    await play(500);
    await play(500);
    assert.deepStrictEqual(await st(), [[10000, 9500, 3500], 'b', 3], 'Alice is skipped');
    await pg.click('.player[data-id="a"] .name');
    assert.strictEqual(await toastText(), 'Alice est à 10 000 et ne rejoue pas');
    assert.strictEqual((await st())[1], 'b');
    await shot('3-ne-rejoue-pas');
    await key('undo'); await key('undo'); await key('undo');
    assert.deepStrictEqual(await st(), [[9500, 9000, 3000], 'a', 0]);
    // Corrected up to 10 000 during one's own turn, then back below.
    await pg.click('.player[data-id="a"] .score');
    await play(10000);
    assert.strictEqual((await st())[1], 'b');
    await pg.click('.player[data-id="a"] .score');
    await play(9000);
    await pg.click('.player[data-id="a"] .name');
    assert.strictEqual((await st())[1], 'a');

    // The last one still playing keeps the hand; then nobody plays.
    await load([10000, 9000, 10500], 'a');
    assert.strictEqual((await st())[1], 'b', 'saved game: the turn moves on');
    await key('ok');
    assert.strictEqual((await st())[1], 'b');
    await play(1000);
    await play(1000);
    assert.deepStrictEqual(await st(), [[10000, 10000, 10500], 'c', 2]);
    assert.strictEqual(await toastText(), 'Tout le monde est à 10 000 : touche 🏁 Fin');
    assert(await pg.isVisible('#endStatsBtn'));
    // The only one still playing leaves the game.
    await load([10000, 9000, 3000], 'b');
    await pg.click('#editBtn');
    pg.once('dialog', (d) => d.accept());
    await pg.click('.player[data-id="b"] .del-btn');
    await pg.click('#doneBtn');
    assert.strictEqual((await st())[1], 'c');

    // Darts: no minimum.
    await load([501, 501, 501], 'a', false, 'flechettes');
    await play(20);
    assert.deepStrictEqual(await st(), [[481, 501, 501], 'b', 1]);

    assert.deepStrictEqual(errors, []);
    console.log('ok');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
