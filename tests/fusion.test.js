'use strict';

/* Merging players: on this phone, and while receiving QR codes or a backup.
   Run: node tests/fusion.test.js   (needs the playwright package and Chromium)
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

const COLORS = ['#e53935', '#1e88e5', '#43a047', '#8e24aa', '#fb8c00', '#00897b'];
const NAMES = { p0: 'Alice', p1: 'Bob', p10: 'Alicia', p2: 'Chloé', p3: 'David', p4: 'Emma', old: 'Al' };
const player = (id) => ({ id, name: NAMES[id], color: COLORS[Object.keys(NAMES).indexOf(id) % 6] });
const ROSTER = ['p0', 'p1', 'p10', 'p2', 'p3', 'p4'].map((id) => ({ ...player(id), ...(id === 'p10' ? { guest: true } : {}) }));
const game = (gameId, ids, i, more = {}) => ({
  gameId, game: ['dix-mille', 'yams'][i % 2], winners: [ids[0]], endedAt: Date.now() - (60 - i) * 3600e3,
  players: ids.map((id, n) => ({ ...player(id), score: 10000 - n * 700, turns: 12, pts: [1000, 10000 - n * 700] })), ...more,
});
// Al was deleted from the list: only known from the history.
const HISTORY = [
  game('g0', ['p0', 'p1'], 0), game('g1', ['p1', 'p0', 'p2'], 1), game('g2', ['p10', 'p1'], 2),
  game('g3', ['p10', 'p2'], 3, { game: 'poker', paid: { 'p2>p10:700': true } }), game('g4', ['old', 'p3'], 4), game('g5', ['p1', 'p3'], 5),
];
const GROUPS = [{ id: 'fam', name: 'Famille', members: ['p0', 'p10', 'p2'] }];
const yams = (cells, ids) => ({ gameId: 'live', recordKept: false, players: ids.map(player), cells, turnId: ids[0], history: [], redo: [], log: [] });

(async () => {
  const server = await serve();
  const browser = await chromium.launch();
  const base = `http://127.0.0.1:${server.address().port}`;
  const errors = [];
  const open = async ({ file = 'joueurs.html', roster = ROSTER, history = HISTORY, extra = {}, scheme = 'light' } = {}) => {
    const ctx = await browser.newContext({ locale: 'fr-FR', viewport: { width: 412, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: scheme, serviceWorkers: 'block' });
    const pg = await ctx.newPage();
    pg.dialogs = [];
    pg.on('pageerror', (e) => errors.push(`${file}: ${e.message}`));
    pg.on('dialog', (d) => { pg.dialogs.push(d.message()); d.accept(); });
    await pg.addInitScript((data) => {
      if (localStorage.getItem('roster-v1')) return;
      for (const [k, v] of Object.entries(data)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    }, { 'roster-v1': roster, 'history-v1': history, ...extra });
    await pg.goto(`${base}/${file}`);
    return pg;
  };
  const shot = async (pg, name) => { if (process.env.SHOTS) await pg.screenshot({ path: path.join(process.env.SHOTS, name) }); };
  const test = async (name, fn) => { await fn(); console.log(`ok - ${name}`); };
  const store = (pg, key) => pg.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
  const chip = (pg, name, box = '.merge-sheet .chips:not(.merge-names)') => pg.locator(`${box} .chip`, { hasText: new RegExp(`^${name}\\d*$`) });
  const button = (pg, text) => pg.locator('#statsOverlay .wide-btn', { hasText: text });
  const openMerge = async (pg) => { await pg.tap('#managePill'); await pg.tap('#mergeBtn'); };
  const visible = async (pg, locator, height) => {
    const b = await locator.boundingBox();
    assert(b && b.x >= 0 && b.x + b.width <= 412 && b.y >= 0 && b.y + b.height <= height + 1, `hors de l'écran : ${JSON.stringify(b)}`);
  };
  const receive = (pg, bundle) => pg.evaluate((b) => openReceive(readBundle(b)), bundle);

  await test('merge: games, wins, group, payments and guest mark', async () => {
    const pg = await open({ extra: { 'groups-v1': GROUPS, 'groups-on': '1' } });
    await pg.tap('#managePill');
    await visible(pg, pg.locator('#mergeBtn'), 780);
    await shot(pg, '1-gerer.png');
    await pg.tap('#mergeBtn');
    assert(await button(pg, 'Fusionner').isDisabled());
    await chip(pg, 'Alice').tap();
    await chip(pg, 'Alicia').tap();
    await chip(pg, 'Al').tap(); // deleted player
    await shot(pg, '2-fusion.png');
    assert((await pg.locator('.merge-result').innerText()).startsWith('Alice aura 5 parties.'));
    await visible(pg, button(pg, 'Fusionner'), 780);
    await chip(pg, 'Alicia', '.merge-names').tap();
    await button(pg, 'Fusionner').tap();
    const roster = await store(pg, 'roster-v1');
    assert.equal(roster.length, 5);
    const kept = roster.find((p) => p.name === 'Alicia');
    assert(!kept.guest && !roster.some((p) => p.name === 'Alice'));
    const h = await store(pg, 'history-v1');
    assert.equal(h.filter((g) => g.players.some((p) => p.id === kept.id)).length, 5);
    assert.equal(h.filter((g) => g.winners.includes(kept.id)).length, 4);
    assert.equal(h.filter((g) => g.players.some((p) => p.id === 'p1')).length, 4, 'p1 is not p10');
    assert.deepEqual(h[3].paid, { [`p2>${kept.id}:700`]: true });
    assert.deepEqual((await store(pg, 'groups-v1'))[0].members, [kept.id, 'p2']);
    assert.equal(pg.dialogs.length, 1);
    await pg.tap('#rosterClose');
    assert((await pg.locator('#globalStats table').first().innerText()).includes('Alicia'));
    await pg.context().close();
  });

  await test('refused when they played together, finished or in progress', async () => {
    const pg = await open({ scheme: 'dark', extra: { 'yams-state-v1': yams({ p3: { brelan: 20 } }, ['p3', 'p4']) } });
    await openMerge(pg);
    await chip(pg, 'Alice').tap();
    await chip(pg, 'Bob').tap();
    assert(/ont joué ensemble \(2 parties : Dix-mille, Yams\)/.test(await pg.locator('.merge-result').innerText()));
    assert(await button(pg, 'Fusionner').isDisabled());
    await shot(pg, '3-refus.png');
    await chip(pg, 'Alice').tap();
    await chip(pg, 'Bob').tap();
    await chip(pg, 'David').tap();
    await chip(pg, 'Emma').tap();
    assert(/Yams \(en cours\)/.test(await pg.locator('.merge-result').innerText()));
    await pg.setViewportSize({ width: 412, height: 430 });
    await visible(pg, button(pg, 'Fusionner'), 430);
    await shot(pg, '6-petite-hauteur.png');
    // The phone's back button closes this window only.
    await pg.evaluate(() => { history.back(); });
    await pg.waitForFunction(() => !document.querySelector('#statsOverlay'), null, { timeout: 3000 });
    assert(await pg.locator('#rosterOverlay').isVisible());
    await pg.context().close();
  });

  await test('games in progress survive: every game opens with one seat', async () => {
    for (const file of ['yams', 'dix-mille', 'flechettes', 'poker', 'scoppa', 'autre']) {
      // Not started, both seated (the default for the first two players).
      const roster = [player('p0'), player('p10'), player('p1')];
      const pg = await open({ file: `${file}.html`, roster, history: [] });
      await pg.evaluate(() => { if (typeof saveDraft === 'function') saveDraft(); else save(); });
      await pg.goto(`${base}/joueurs.html`);
      await openMerge(pg);
      await chip(pg, 'Alice').tap();
      await chip(pg, 'Alicia').tap();
      await button(pg, 'Fusionner').tap();
      await pg.goto(`${base}/${file}.html`);
      const ids = await pg.evaluate(() => (typeof draft !== 'undefined' ? draft.players : state.players.flatMap((p) => p.members || [p.id])));
      assert.deepEqual(ids, ['p0'], file);
      assert.deepEqual((await store(pg, 'roster-v1')).map((p) => p.id), ['p0', 'p1'], file);
      await pg.context().close();
    }
    // Started: the merged player keeps their sheet, whichever id was seated.
    for (const seated of ['p0', 'p10']) {
      const pg = await open({ history: [], extra: { 'yams-state-v1': { ...yams({ [seated]: { brelan: 20 } }, [seated, 'p1']), log: [{ pid: seated === 'p0' ? 'p10' : 'p0', row: 'yams', value: 50 }, { pid: seated, row: 'brelan', value: 20 }] } } });
      await openMerge(pg);
      await chip(pg, 'Alice').tap();
      await chip(pg, 'Alicia').tap();
      await button(pg, 'Fusionner').tap();
      await pg.goto(`${base}/yams.html`);
      const s = await pg.evaluate(() => ({ ids: state.players.map((p) => p.id), name: state.players[0].name, v: cell('p0', 'brelan'), logged: state.log.filter((e) => e.pid === 'p0').length }));
      assert.deepEqual(s, { ids: ['p0', 'p1'], name: 'Alice', v: 20, logged: 1 });
      await pg.context().close();
    }
  });

  await test('receiving: choose who is who, kept for the next time', async () => {
    const from = await open({
      roster: [{ id: 'x1', name: 'Lili', color: '#8e24aa' }, { id: 'x2', name: 'bob', color: '#fb8c00' }, { id: 'x3', name: 'Zoé', color: '#43a047' }],
      history: [game('h0', ['p0', 'p1'], 0), game('h1', ['p0', 'p1'], 1)].map((g, i) => ({
        ...g, winners: ['x1'],
        players: [{ id: 'x1', name: 'Lili', color: '#8e24aa', score: 9 }, { id: 'x2', name: 'bob', color: '#fb8c00', score: 5 }, ...(i ? [{ id: 'x4', name: 'Papy', color: '#1e88e5', score: 3 }] : [])],
      })),
    });
    const bundle = await from.evaluate(() => buildBundle(roster.map((p) => p.id), true).bundle);
    const pg = await open();
    await receive(pg, bundle);
    assert.equal(await pg.locator('.match-row').count(), 4);
    const pick = (name) => pg.locator('.match-row', { has: pg.locator('.match-name', { hasText: name }) }).locator('select');
    assert.equal(await pick('bob').inputValue(), 'p1', 'namesake proposed');
    // Both cannot be Bob: they played together.
    await pick('Lili').selectOption('p1');
    await button(pg, 'Recevoir').tap();
    assert(/Lili et bob ont joué ensemble/.test(await pg.locator('.merge-result.bad').innerText()));
    await pick('Lili').selectOption('p0');
    await pick('Papy').selectOption('p3');
    await shot(pg, '4-reception.png');
    await pg.setViewportSize({ width: 412, height: 430 });
    await visible(pg, button(pg, 'Recevoir'), 430);
    await pg.setViewportSize({ width: 412, height: 780 });
    await button(pg, 'Recevoir').tap();
    const names = (await store(pg, 'roster-v1')).map((p) => p.name);
    assert.deepEqual(names, ['Alice', 'bob', 'Alicia', 'Chloé', 'David', 'Emma', 'Zoé']);
    let h = await store(pg, 'history-v1');
    assert.deepEqual(h.at(-1).players.map((p) => p.name), ['Alice', 'bob', 'David']);
    assert.deepEqual(h.at(-1).winners, ['p0']);
    // Again with one more game: nothing to ask, nobody comes back or is renamed.
    const next = await from.evaluate(() => { const g = loadHistory(); g.push({ ...g[1], gameId: 'h2' }); saveHistory(g); return buildBundle(roster.map((p) => p.id), true).bundle; });
    await receive(pg, next);
    assert.equal(await pg.locator('.match-row').count(), 0);
    await button(pg, 'Recevoir').tap();
    assert.deepEqual((await store(pg, 'roster-v1')).map((p) => p.name), names);
    h = await store(pg, 'history-v1');
    assert.equal(h.length, HISTORY.length + 3);
    assert.deepEqual(h.at(-1).players.map((p) => p.id), h.at(-2).players.map((p) => p.id));
    await from.context().close();
    await pg.context().close();
  });

  await test('a merged player does not come back with a synchronisation', async () => {
    const pg = await open();
    const bundle = await pg.evaluate(() => buildBundle(roster.map((p) => p.id), true).bundle);
    await pg.evaluate(() => mergePlayers(['p0', 'p10'], 'p0'));
    await receive(pg, bundle);
    assert.equal(await pg.locator('.match-row').count(), 0);
    await button(pg, 'Recevoir').tap();
    assert.deepEqual((await store(pg, 'roster-v1')).map((p) => p.name), ['Alice', 'Bob', 'Chloé', 'David', 'Emma']);
    assert.equal((await store(pg, 'history-v1')).length, HISTORY.length);
    await pg.context().close();
  });

  await test('backup file: added with a match, or replacing everything', async () => {
    const from = await open({ roster: [{ id: 'x1', name: 'Lili', color: '#8e24aa' }, player('p1')], history: [{ ...game('h0', ['p0', 'p1'], 0), winners: ['x1'], players: [{ id: 'x1', name: 'Lili', color: '#8e24aa', score: 9, pts: [4, 9] }, { ...player('p1'), score: 5 }] }] });
    const buffer = Buffer.from(JSON.stringify(await from.evaluate(() => backupData())));
    const file = { name: 'sauvegarde.json', mimeType: 'application/json', buffer };
    const pg = await open();
    await pg.setInputFiles('#importFile', file);
    await button(pg, 'Ajouter').waitFor();
    await shot(pg, '5-sauvegarde.png');
    await button(pg, 'Ajouter').tap();
    await pg.locator('.match-row select').selectOption('p0');
    await button(pg, 'Recevoir').tap();
    const h = await store(pg, 'history-v1');
    assert.equal(h.length, HISTORY.length + 1);
    assert.deepEqual([h.at(-1).winners, h.at(-1).players[0].name, h.at(-1).players[0].pts], [['p0'], 'Alice', [4, 9]]);
    assert.equal((await store(pg, 'roster-v1')).length, ROSTER.length);
    await pg.setInputFiles('#importFile', file);
    await Promise.all([pg.waitForEvent('load'), button(pg, 'Tout remplacer').tap()]);
    assert.deepEqual((await store(pg, 'roster-v1')).map((p) => p.name), ['Lili', 'Bob']);
    await from.context().close();
    await pg.context().close();
  });

  await test('a game open in another tab takes the merge into account', async () => {
    const pg = await open({ history: [] });
    const other = await pg.context().newPage();
    await other.goto(`${base}/yams.html`);
    await other.evaluate(() => { state.players = [{ ...rosterById('p10') }, { ...rosterById('p1') }]; ensureIds(); state.cells = { p10: { brelan: 20 } }; save(); });
    await Promise.all([other.waitForEvent('load'), pg.evaluate(() => mergePlayers(['p0', 'p10'], 'p0'))]);
    assert.equal(await other.evaluate(() => cell('p0', 'brelan')), 20);
    await pg.context().close();
  });

  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
})().catch((e) => { console.error(e); process.exit(1); });
