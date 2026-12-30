'use strict';

/* Removing a player asks for confirmation only while a game is under way,
   and never touches a finished game already in the statistics.
   Run: node tests/retrait.test.js   (needs the playwright package and Chromium)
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

const PLAYERS = ['Alice', 'Bob', 'Chloé', 'David'].map((name, i) => ({ id: `p${i}`, name, color: ['#e53935', '#1e88e5', '#43a047', '#8e24aa'][i] }));

// Run in the page: bring the game to "under way" or "finished" (Alice wins).
const PLAY = {
  'dix-mille': { on: () => { press('500'); press('ok'); }, end: () => { press('10000'); press('ok'); $('#endStatsBtn').click(); } },
  flechettes: { on: () => { press('60'); press('ok'); }, end: () => { state.players[0].score = 60; selectPlayer(state.players[0].id, 'add'); press('60'); press('ok'); } },
  yams: {
    on: () => { selectCell(state.players[0].id, PLAY_ROWS[0].key); commit(3); },
    end: () => state.players.forEach((p, i) => { for (const r of PLAY_ROWS) { selectCell(p.id, r.key); commit(i ? 0 : 5); } }),
  },
  scoppa: {
    on: () => change(() => { state.manches.push({ points: {}, scopes: { [state.players[0].id]: 2 } }); }),
    end: () => { change(() => { state.manches.push({ points: {}, scopes: { [state.players[0].id]: 40 } }); }); showStats(); },
  },
  poker: { on: () => { press('5'); press('ok'); }, end: () => { setEditing(true); endGame(); } },
};

(async () => {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const errors = [];

  const open = async (game) => {
    const ctx = await browser.newContext({ locale: 'fr-FR', viewport: { width: 412, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const pg = await ctx.newPage();
    pg.setDefaultTimeout(5000);
    pg.on('pageerror', (e) => errors.push(`${game}: ${e.message}`));
    pg.dialogs = [];
    pg.on('dialog', (d) => { pg.dialogs.push(d.message()); d.accept(); });
    await pg.addInitScript((r) => { if (!localStorage.getItem('roster-v1')) localStorage.setItem('roster-v1', r); }, JSON.stringify(PLAYERS));
    await pg.goto(`${base}/${game}.html`);
    await pg.tap('#editBtn');
    const count = () => pg.evaluate(() => state.players.length);
    // Three players (or teams) to begin with.
    while (await count() < 3) await pg.tap(game === 'scoppa' ? '.roster-new:has-text("Équipe")' : '.roster-chip');
    if (game === 'scoppa') await pg.locator('.team-edit').nth(2).locator('.roster-chip:has-text("Chloé")').tap();
    return pg;
  };
  const names = (pg) => pg.evaluate(() => state.players.map((p) => p.name));
  const remove = async (pg, name) => {
    pg.dialogs.length = 0;
    await pg.tap(`.del-btn[aria-label$="${name}"]`);
    assert.ok(!(await names(pg)).includes(name), `${name} retiré`);
    return pg.dialogs.length;
  };
  const past = (pg) => pg.evaluate(() => JSON.stringify(loadHistory()));
  const shot = async (pg, name) => {
    if (!process.env.SHOTS) return;
    await pg.waitForFunction(() => !document.querySelector('#toast.show'));
    await pg.waitForTimeout(400);
    await pg.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
  };
  const test = async (name, fn) => {
    try { await fn(); } catch (e) { e.message = `${name}: ${e.message}`; throw e; }
    console.log(`ok - ${name}`);
  };

  try {
    for (const game of Object.keys(PLAY)) {
      await test(`${game} : pas commencée, aucun avertissement`, async () => {
        const pg = await open(game);
        assert.strictEqual(await remove(pg, 'Bob'), 0);
        await shot(pg, `${game}-pas-commencee`);
      });
      await test(`${game} : en cours, avertissement`, async () => {
        const pg = await open(game);
        await pg.tap('#doneBtn');
        await pg.evaluate(PLAY[game].on);
        await pg.tap('#editBtn');
        assert.strictEqual(await remove(pg, 'Bob'), 1);
      });
      await test(`${game} : terminée, aucun avertissement et statistiques intactes`, async () => {
        const pg = await open(game);
        await pg.tap('#doneBtn');
        await pg.evaluate(PLAY[game].end);
        await pg.waitForSelector('.stats-overlay');
        await pg.evaluate(() => { document.querySelectorAll('.stats-overlay').forEach((o) => o.click()); });
        await pg.waitForFunction(() => !document.querySelector('.stats-overlay'));
        const before = await past(pg);
        assert.strictEqual(JSON.parse(before).length, 1);
        assert.strictEqual(JSON.parse(before)[0].players.length, 3);
        if (!(await pg.locator('#editPanel').isVisible())) await pg.tap('#editBtn');
        assert.strictEqual(await remove(pg, 'Alice'), 0, 'le gagnant');
        assert.strictEqual(await remove(pg, 'Bob'), 0, 'puis un autre');
        await shot(pg, `${game}-terminee`);
        await pg.tap('#doneBtn');
        await pg.reload();
        assert.strictEqual(await past(pg), before);
        // The next game is a normal one again.
        await pg.evaluate(() => newGame());
        assert.strictEqual(await past(pg), before);
        assert.strictEqual(await pg.evaluate(() => gameOver() || !notStarted()), false);
      });
    }

    await test('poker : les blindes déjà posées sont reprises puis reposées', async () => {
      const pg = await open('poker');
      await pg.tap('.roster-chip:has-text("David")');
      await pg.tap('#blindChoices .chip:has-text("1/2")');
      await pg.tap('#doneBtn');
      assert.strictEqual(await pg.evaluate(() => state.pot), 3);
      await pg.tap('#editBtn');
      assert.strictEqual(await remove(pg, 'Bob'), 0);
      await pg.tap('#doneBtn');
      assert.deepStrictEqual(await pg.evaluate(() => [state.pot, state.players.map((p) => p.stack + p.bet), byId(state.sbId).name, byId(state.bbId).name]),
        [3, [50, 50, 50], 'Chloé', 'David']);
    });

    assert.deepStrictEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
