'use strict';

/* End of a dix-mille game: once someone is at 10 000, the last turns at 0
   end it, in a mobile browser (Playwright).
   Run: node tests/fin.test.js   (needs the playwright package and Chromium)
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
    const ctx = await browser.newContext({ locale: 'fr-FR', viewport: { width: 412, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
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

    const over = () => pg.evaluate(() => state.finished);
    const recorded = () => pg.evaluate(() => loadHistory().map((g) => g.players.map((p) => p.turns)));
    const panel = '.stats-overlay';
    const two = async (rolls) => {
      await load([0, 0, 0], 'a', rolls);
      await pg.evaluate(() => { state.players.pop(); save(); render(); });
    };

    // Two players: Alice reaches 10 000, Bob misses, the game ends.
    await two(false);
    await play(9500); await play(9450);
    await play(1450);
    assert.strictEqual(await over(), false, 'Bob still has a turn');
    await shot('1-dernier-tour');
    await key('ok');
    assert.strictEqual(await over(), true);
    await pg.waitForSelector(panel);
    await shot('2-fin-de-partie');
    assert.deepStrictEqual(await recorded(), [[2, 2]]);
    // Back to the game: Valider shows the end again and counts no turn.
    for (let i = 0; i < 3; i++) {
      await pg.click(`${panel} >> text=Revenir à la partie`);
      await pg.waitForSelector(panel, { state: 'detached' });
      if (!i) await shot('3-retour-partie');
      if (i < 2) { await key('ok'); await pg.waitForSelector(panel); }
    }
    assert.strictEqual((await st())[2], 4);
    // Undo reopens the game, redo ends it again.
    await key('undo');
    assert.deepStrictEqual([await over(), await recorded()], [false, []]);
    await pg.click('#redoBtn');
    assert.deepStrictEqual([await over(), await recorded()], [true, [[2, 2]]]);
    await key('undo');
    // A turn that scores keeps it open; reaching 10 000 too leaves nobody.
    await play(500);
    assert.strictEqual(await over(), false);
    await play(500);
    assert.strictEqual(await over(), true);
    await pg.waitForSelector(panel);

    // Undone before the end shows up: nothing opens.
    await two(false);
    await play(10000); await key('ok'); await key('undo');
    await pg.waitForTimeout(1100);
    assert.strictEqual(await pg.$(panel), null);

    // Roll by roll: ✗ Raté ends it too.
    await two(true);
    await type(10000); await key('made');
    await type(300); await key('miss');
    assert.strictEqual(await over(), true);
    await pg.waitForSelector(panel);

    // Three players: everyone left gets a turn, zeros from before do not count.
    await load([0, 0, 0]);
    await key('ok'); await key('ok'); await key('ok');
    await play(10000);
    await key('ok');
    assert.strictEqual(await over(), false, 'Chloé has not played');
    await play(10500);
    assert.strictEqual(await over(), false, 'Bob may answer Chloé');
    await key('ok');
    assert.strictEqual(await over(), true);

    // A game where v56 kept counting turns: ↶ takes them back, it stays ended.
    await two(false);
    await play(10000);
    await pg.evaluate(() => {
      for (let i = 0; i < 5; i++) { snapshot(); state.log.push({ pid: 'b', v: 0, kind: 'add' }); }
      state.finished = true; save(); render();
    });
    await pg.setViewportSize({ width: 412, height: 430 });
    for (let i = 0; i < 4; i++) await key('undo');
    assert.deepStrictEqual([await over(), await recorded()], [true, [[1, 1]]]);
    await key('ok');
    await pg.waitForSelector(panel);
    await shot('4-petite-hauteur');
    assert.strictEqual((await st())[2], 2);
    await pg.setViewportSize({ width: 412, height: 780 });

    // Nobody at 10 000: zeros never end the game.
    await two(false);
    for (let i = 0; i < 6; i++) await key('ok');
    assert.strictEqual(await over(), false);

    assert.deepStrictEqual(errors, []);
    console.log('ok');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
