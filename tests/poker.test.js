'use strict';

/* Poker bank tests, in a mobile browser (Playwright).
   Run: node tests/poker.test.js   (needs the playwright package and Chromium)
   Each case plays a hand through the keypad and checks the pots, the side
   pot banner and the messages. */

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

const ROSTER = [
  { id: 'a', name: 'Alice', color: '#e53935' },
  { id: 'b', name: 'Bob', color: '#1e88e5' },
  { id: 'c', name: 'Chloé', color: '#43a047' },
  { id: 'd', name: 'David', color: '#8e24aa' },
];

/* A table: `players` ids seated in order (Alice deals the first hand),
   `blinds` e.g. '1/2', `stacks` to give someone fewer chips. */
async function table(browser, base, { players = ['a', 'b', 'c'], blinds = null, stacks = {}, value = null } = {}) {
  const ctx = await browser.newContext({ locale: 'fr-FR', viewport: { width: 412, height: 780 }, isMobile: true, hasTouch: true });
  const pg = await ctx.newPage();
  const errors = [];
  pg.on('pageerror', (e) => errors.push(e.message));
  const dialogs = [];
  pg.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
  await pg.goto(`${base}/poker.html`);
  await pg.evaluate((r) => { localStorage.clear(); localStorage.setItem('roster-v1', JSON.stringify(r)); }, ROSTER);
  await pg.reload();
  await pg.click('#editBtn');
  for (const id of players.slice(2)) await pg.click(`.roster-chip:has-text("${ROSTER.find((r) => r.id === id).name}")`);
  if (blinds) await pg.click(`#blindChoices .chip:has-text("${blinds}")`);
  if (value) await pg.click(`#valueChoices .chip:has-text("${value}")`);
  if (Object.keys(stacks).length) {
    // Fewer chips for some players, as if they had bought less.
    await pg.click('#doneBtn');
    await pg.evaluate((st) => {
      const s = JSON.parse(localStorage.getItem('poker-state-v1'));
      for (const p of s.players) if (st[p.id] != null) { p.stack = st[p.id] - p.bet; p.bought = st[p.id]; }
      s.log = s.log.map((e) => (e.k === 'buy' && st[e.pid] != null ? { ...e, v: st[e.pid] } : e));
      localStorage.setItem('poker-state-v1', JSON.stringify(s));
    }, stacks);
    await pg.reload();
  } else {
    await pg.click('#doneBtn');
  }
  await pg.evaluate(() => {
    window.toasts = [];
    const show = window.toast;
    window.toast = (m, ms) => { window.toasts.push(m); return show(m, ms); };
  });
  const t = {
    pg, errors, dialogs,
    keys: async (s) => { for (const c of s) await pg.click(`#keypad [data-k="${c}"]`); },
    ok: () => pg.click('#okBtn'),
    fold: () => pg.click('#keypad [data-k="fold"]'),
    allin: () => pg.click('#keypad [data-k="allin"]'),
    undo: () => pg.click('#keypad [data-k="undo"]'),
    redo: () => pg.click('#redoBtn'),
    tap: (id) => pg.click(`.player[data-id="${id}"]`),
    state: () => pg.evaluate(() => JSON.parse(localStorage.getItem('poker-state-v1'))),
    pots: () => pg.evaluate(() => computePots().map((x) => [x.amount, x.eligible.join('')])),
    banner: () => pg.evaluate(() => (document.getElementById('sidePots').hidden ? null : document.getElementById('sidePots').textContent)),
    sideToasts: async () => {
      await pg.waitForTimeout(1300); // the side pot notice comes a little later
      return pg.evaluate(() => window.toasts.filter((m) => /pot annexe/i.test(m) && !/abattage/i.test(m)));
    },
    total: () => pg.evaluate(() => { const s = JSON.parse(localStorage.getItem('poker-state-v1')); return s.players.reduce((n, p) => n + p.stack, 0) + s.pot; }),
    close: () => ctx.close(),
  };
  return t;
}

const cases = [];
const caseOpts = new Map();
const test = (name, fn, opts) => { cases.push([name, fn]); caseOpts.set(name, opts); };

// --- No player all in: never a side pot ---

test('blindes, tout le monde suit : pas de pot annexe', async (t) => {
  // D a, PB b, GB c, parole à d
  await t.ok(); await t.ok(); await t.ok(); // d, a, b suivent
  assert.deepStrictEqual(await t.pots(), [[8, 'abcd']]);
  assert.strictEqual(await t.banner(), null);
  assert.deepStrictEqual(await t.sideToasts(), []);
}, { players: ['a', 'b', 'c', 'd'], blinds: '1/2' });

test('relance pas encore suivie : pas de pot annexe', async (t) => {
  // parole à b : b mise 10, c relance à 30, a suit 30, b n'a pas encore parlé
  await t.keys('10'); await t.ok();
  await t.keys('30'); await t.ok();
  await t.ok();
  assert.strictEqual((await t.pots()).length, 1);
  assert.strictEqual(await t.banner(), null);
  assert.deepStrictEqual(await t.sideToasts(), []);
  await t.ok(); // b suit
  assert.deepStrictEqual(await t.pots(), [[90, 'abc']]);
});

test('joueurs couchés avec des mises différentes : un seul pot', async (t) => {
  // parole à b : b 10, c 30, d se couche... (4 joueurs) d 0, a suit 30, b se couche à 10
  await t.keys('10'); await t.ok();
  await t.keys('30'); await t.ok();
  await t.fold();
  await t.ok();
  await t.fold();
  assert.deepStrictEqual(await t.pots(), [[70, 'ac']]);
  assert.strictEqual(await t.banner(), null);
  assert.deepStrictEqual(await t.sideToasts(), []);
}, { players: ['a', 'b', 'c', 'd'] });

test('mise non suivie (les autres se couchent) : pas de pot annexe', async (t) => {
  await t.keys('20'); await t.ok(); // b
  await t.fold(); await t.fold();   // c, a
  assert.strictEqual(await t.banner(), null);
  assert.deepStrictEqual(await t.sideToasts(), []);
  await t.ok(); // le pot revient à b
  assert.strictEqual(await t.total(), 150);
});

test('recave pendant la main : pas de pot annexe', async (t) => {
  await t.keys('10'); await t.ok(); // b
  await t.pg.click('#buyBtn'); await t.tap('a'); await t.ok(); // Alice achète une cave
  await t.ok(); await t.ok(); // c, a suivent
  assert.strictEqual((await t.pots()).length, 1);
  assert.strictEqual(await t.banner(), null);
});

test('annuler / rétablir une relance : pas de pot annexe', async (t) => {
  await t.keys('10'); await t.ok();
  await t.keys('30'); await t.ok();
  await t.ok();
  await t.undo(); await t.undo(); await t.redo(); await t.redo();
  assert.strictEqual(await t.banner(), null);
  assert.deepStrictEqual(await t.sideToasts(), []);
});

// --- A player really all in for less: side pot ---

test('tapis court suivi par deux joueurs : pot principal + annexe', async (t) => {
  await t.keys('40'); await t.ok(); // b
  await t.allin(); await t.ok();     // c tapis 20
  assert.strictEqual(await t.banner(), null, 'personne n’a encore suivi au-delà du tapis');
  await t.ok();                      // a suit 40
  assert.deepStrictEqual(await t.pots(), [[60, 'abc'], [40, 'ab']]);
  assert.match(await t.banner(), /1Annexe · Alice ou Bob40.*2Principal · tout le monde60/);
  assert.match((await t.sideToasts()).join(), /Chloé \(tapis 20\)/);
}, { stacks: { c: 20 } });

test('tapis court sous les blindes : il ne gagne que sa mise', async (t) => {
  // D a, PB b (1), GB c (2, tapis 2), parole à a
  await t.keys('10'); await t.ok(); // a relance à 10
  await t.ok();                      // b suit
  assert.deepStrictEqual(await t.pots(), [[6, 'abc'], [16, 'ab']]);
  assert.match(await t.banner(), /Chloé ne peut gagner que sa mise/);
}, { blinds: '1/2', stacks: { c: 2 } });

test('tapis plus gros que les autres : le surplus revient', async (t) => {
  await t.allin(); await t.ok();    // b tapis 50
  await t.allin(); await t.ok();    // c tapis 20
  await t.fold();                   // a
  const s = await t.state();
  assert.strictEqual(s.mode, 'win', 'abattage');
  assert.deepStrictEqual(await t.pots(), [[40, 'bc'], [30, 'b']]);
  await t.tap('c'); await t.ok();
  const end = await t.state();
  assert.deepStrictEqual(end.players.map((p) => p.stack), [50, 30, 40]);
}, { stacks: { c: 20 } });

test('trois pots : les annexes d’abord, le principal en dernier', async (t) => {
  // D a, parole à b
  await t.keys('100'); await t.ok();  // b mise 100
  await t.allin(); await t.ok();      // c tapis 50
  await t.allin(); await t.ok();      // d tapis 20
  await t.ok();                       // a suit 100
  const s = await t.state();
  assert.strictEqual(s.mode, 'win', 'abattage');
  assert.deepStrictEqual(await t.pots(), [[80, 'abcd'], [90, 'abc'], [100, 'ab']]);
  assert.match(await t.pg.textContent('#entryName'), /Qui gagne l’annexe 2 \?/);
  assert.match(await t.pg.textContent('.side-pot.cur'), /Annexe 2 · Alice ou Bob100/);
  await t.tap('c');                   // pas dans l’annexe 2
  assert.deepStrictEqual((await t.state()).winners, []);
  await t.tap('b'); await t.ok();     // annexe 2 → Bob
  assert.match(await t.pg.textContent('.side-pot.done'), /gagné par Bob/);
  assert.match(await t.pg.textContent('.side-pot.cur'), /Annexe 1 · Alice, Bob ou Chloé90/);
  await t.tap('c'); await t.ok();     // annexe 1 → Chloé
  assert.match(await t.pg.textContent('.side-pot.cur'), /Principal · tout le monde80/);
  assert.match(await t.pg.textContent('#entryName'), /Qui gagne le principal \?/);
  await t.tap('d'); await t.ok();     // principal → David
  const end = await t.state();
  assert.deepStrictEqual(end.players.map((p) => p.stack), [0, 100, 90, 80]);
  assert.strictEqual(end.pot, 0);
  assert.strictEqual(end.hand, 2);
}, { players: ['a', 'b', 'c', 'd'], stacks: { a: 100, b: 100, c: 50, d: 20 } });

test('terminer la partie : chacun récupère sa blinde', async (t) => {
  await t.pg.click('#editBtn');
  await t.pg.click('#endBtn');
  const s = await t.state();
  assert.strictEqual(s.pot, 0);
  assert.deepStrictEqual(s.players.map((p) => p.stack), [s.buyin, s.buyin, s.buyin]);
  assert.ok(s.finished);
  assert.ok(!t.dialogs.length, 'pas de confirmation');
}, { blinds: '1/2' });

test('terminer en pleine main : confirmation, puis chacun récupère sa mise', async (t) => {
  await t.keys('10'); await t.ok();   // a relance à 10
  await t.pg.click('#editBtn');
  await t.pg.click('#endBtn');
  const s = await t.state();
  assert.strictEqual(s.pot, 0);
  assert.deepStrictEqual(s.players.map((p) => p.stack), [s.buyin, s.buyin, s.buyin]);
  assert.match(t.dialogs.join(), /chacun récupère sa mise/);
}, { blinds: '1/2' });

test('banque : achat d’une cave, de 2 caves et en euros', async (t) => {
  await t.pg.click('#buyBtn'); await t.tap('b'); await t.ok();               // 1 cave
  await t.pg.click('#buyBtn'); await t.tap('c');
  await t.pg.click('#bankQuick .chip:has-text("2 caves")'); await t.ok();   // 2 caves
  await t.pg.click('#buyBtn'); await t.tap('a');
  await t.pg.click('#bankQuick .chip:has-text("Taper en €")');
  await t.keys('3'); await t.ok();                                          // 3 € à 0,10 €
  const s = await t.state();
  assert.deepStrictEqual(s.players.map((p) => p.bought), [80, 100, 150]);
  assert.strictEqual(s.mode, 'bet');
  assert.strictEqual(await t.total(), 330);
}, { value: '0,10' });

(async () => {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  let failed = 0;
  for (const [name, fn] of cases) {
    const t = await table(browser, base, caseOpts.get(name));
    try {
      await fn(t);
      assert.deepStrictEqual(t.errors, []);
      console.log(`✓ ${name}`);
    } catch (e) {
      failed++;
      console.log(`✗ ${name}\n  ${e.message}`);
    }
    await t.close();
  }
  await browser.close();
  server.close();
  console.log(failed ? `${failed} échec(s) sur ${cases.length}` : `${cases.length} tests OK`);
  process.exit(failed ? 1 : 0);
})();
