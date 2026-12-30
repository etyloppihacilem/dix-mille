'use strict';

/* Groups of players: invisible until turned on, then used by the games, the
   statistics and the synchronisation.
   Run: node tests/groupes.test.js   (needs the playwright package and Chromium)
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
// Zoé and Yann are guests.
const ROSTER = ['Alice', 'Bob', 'Chloé', 'David', 'Emma', 'Farid', 'Zoé', 'Yann']
  .map((name, i) => ({ id: `p${i}`, name, color: COLORS[i % COLORS.length], ...(i > 5 ? { guest: true } : {}) }));
const game = (i, ids) => ({
  gameId: `g${i}`, game: ['dix-mille', 'yams'][i % 2], winners: [`p${ids[0]}`], endedAt: Date.now() - (60 - i) * 3600e3,
  players: ids.map((k, n) => ({ ...ROSTER[k], score: 10000 - n * 700, turns: 12 })),
});
// Alice, Bob, Chloé: the family; Alice, David, Emma: the friends.
const HISTORY = [[0, 1, 2], [1, 0, 6], [0, 3, 4], [3, 0, 4], [6, 3, 7], [2, 1], [0, 6]].map((ids, i) => game(i, ids));
const GROUPS = [{ id: 'fam', name: 'Famille', members: ['p0', 'p1', 'p2'] }, { id: 'ami', name: 'Amis', members: ['p0', 'p3', 'p4'] }];
const PAGES = ['index', 'joueurs', 'dix-mille', 'flechettes', 'yams', 'scoppa', 'poker', 'autre'];

(async () => {
  const server = await serve();
  const browser = await chromium.launch();
  const base = `http://127.0.0.1:${server.address().port}`;
  const errors = [];
  const open = async (file, { groups, on = !!groups, scheme = 'light', empty = false } = {}) => {
    const ctx = await browser.newContext({ locale: 'fr-FR', viewport: { width: 412, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: scheme, serviceWorkers: 'block' });
    const pg = await ctx.newPage();
    pg.answer = 'Voisins';
    pg.on('pageerror', (e) => errors.push(`${file}: ${e.message}`));
    pg.on('dialog', (d) => d.accept(d.type() === 'prompt' ? pg.answer : undefined));
    await pg.addInitScript(([r, h, g, isOn, none]) => {
      localStorage.setItem('install-offered', '1'); // see installation.test.js
      if (none || localStorage.getItem('roster-v1')) return;
      localStorage.setItem('roster-v1', r);
      localStorage.setItem('history-v1', h);
      if (g) localStorage.setItem('groups-v1', g);
      if (isOn) localStorage.setItem('groups-on', '1');
    }, [JSON.stringify(ROSTER), JSON.stringify(HISTORY), groups && JSON.stringify(groups), on, empty]);
    await pg.goto(`${base}/${file}`);
    return pg;
  };
  const edit = async (pg) => { if (!await pg.locator('#editPanel').isVisible()) await pg.tap('#editBtn'); };
  const shot = async (pg, name) => { if (process.env.SHOTS) await pg.screenshot({ path: path.join(process.env.SHOTS, name) }); };
  const chip = (pg, box, text) => pg.locator(`${box} button`, { hasText: text }).first();
  const inside = async (pg, sel, limit) => {
    const b = await pg.locator(sel).boundingBox();
    assert(b && b.x >= 0 && b.x + b.width <= 412 && b.y >= 0 && b.y + b.height <= limit + 1, `${sel} hors de l'écran : ${JSON.stringify(b)}`);
  };
  // The app follows a new screen height on its next frame: measuring before
  // that finds the window where it was.
  const resize = async (pg, height) => {
    await pg.setViewportSize({ width: 412, height });
    await pg.waitForFunction((h) => document.documentElement.style.getPropertyValue('--app-height') === `${h}px`, height, { timeout: 2000 });
  };
  const noSideScroll = async (pg, what) => assert(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.body.scrollWidth <= innerWidth), `${what} déborde`);
  const test = async (name, fn) => { await fn(); console.log(`ok - ${name}`); };

  await test('off: no page mentions groups, even with groups kept', async () => {
    for (const groups of [undefined, GROUPS]) {
      for (const p of PAGES) {
        const pg = await open(`${p}.html`, { groups, on: false });
        if (await pg.locator('#editBtn').count()) await edit(pg);
        if (p === 'joueurs') await pg.tap('#managePill');
        const text = await pg.locator('body').innerText();
        assert(!/groupe|famille/i.test(text), `${p} : ${text.match(/.*(groupe|famille).*/i)}`);
        await pg.context().close();
      }
    }
  });

  await test('guests: old marks still hold, out of the statistics, turned on and off', async () => {
    const pg = await open('joueurs.html');
    const stats = () => pg.locator('#globalStats').innerText();
    const ranked = async () => (await pg.locator('#globalStats table').first().innerText());
    assert((await stats()).includes('7 parties'));
    assert(!/Zoé|Yann/.test(await ranked()));
    await shot(pg, '0-stats.png');
    await pg.tap('#managePill');
    await shot(pg, '8-gerer.png');
    await chip(pg, '.player[data-id="p6"] .roster-extra', 'Invité').tap();
    await pg.tap('#rosterClose');
    assert(/Zoé/.test(await ranked()) && !/Yann/.test(await ranked()));
    // A guest in a group is not ranked there either.
    await pg.evaluate(() => {
      setGroupsOn(true);
      saveGroups([{ id: 'g', name: 'G', members: ['p0', 'p1', 'p7'] }]);
      localStorage.setItem('joueurs-group', 'g');
      renderStats();
    });
    assert(!/Yann|Zoé/.test(await ranked()) && /Bob/.test(await ranked()));
    // Sent to another phone, guests stay guests.
    const got = await pg.evaluate(() => {
      const { bundle } = buildBundle(roster.map((p) => p.id), true);
      localStorage.clear();
      roster = [];
      importBundle(bundle);
      return roster.filter((p) => p.guest).map((p) => p.name);
    });
    assert.deepEqual(got, ['Yann']);
    await pg.context().close();
  });

  await test('guests added from a game', async () => {
    for (const p of ['dix-mille', 'flechettes', 'yams', 'poker', 'scoppa', 'autre']) {
      const pg = await open(`${p}.html`, { groups: GROUPS });
      if (p !== 'autre') await edit(pg);
      pg.answer = 'Tonton';
      await pg.locator('button', { hasText: '+ Invité' }).tap();
      assert.deepEqual(await pg.evaluate(() => { const r = roster.at(-1); return [r.name, r.guest]; }), ['Tonton', true], p);
      assert((await pg.locator('body').innerText()).includes('Tonton') || await pg.evaluate(() => state.players.at(-1).name === 'Tonton'));
      await noSideScroll(pg, p);
      await shot(pg, `9-${p}.png`);
      await pg.context().close();
    }
  });

  await test('turn on, make a group, add and delete', async () => {
    const pg = await open('index.html');
    await pg.tap('.more-settings summary');
    await chip(pg, '#groupsChoice', /^Activés/).tap();
    await pg.locator('#groupsLink').scrollIntoViewIfNeeded();
    await noSideScroll(pg, 'accueil');
    await shot(pg, '1-reglage.png');
    await pg.tap('#groupsLink');
    await pg.waitForSelector('#rosterOverlay:not([hidden])');
    pg.answer = 'Famille';
    await chip(pg, '#groupTabs', '+ Groupe').tap();
    for (const n of ['Alice', 'Bob', 'Chloé']) await chip(pg, '#groupView', n).tap();
    await chip(pg, '#groupView', 'Bob').tap();
    pg.answer = 'Papi';
    await pg.tap('#newPlayerBtn');
    const names = () => pg.evaluate(() => loadGroups().map((g) => [g.name, ...g.members.map((id) => rosterById(id).name)]));
    assert.deepEqual(await names(), [['Famille', 'Alice', 'Chloé', 'Papi']]);
    await shot(pg, '2-groupe.png');
    await inside(pg, '#delGroupBtn', 780);
    // Renaming, with the keyboard up.
    await pg.tap('.group-name');
    await resize(pg, 430);
    await pg.fill('.group-name', 'Cousins');
    for (const s of ['.group-name', '#rosterClose', '#newPlayerBtn']) await inside(pg, s, 430);
    assert((await pg.locator('#groupTabs').innerText()).includes('Cousins'));
    await shot(pg, '3-clavier.png');
    await resize(pg, 780);
    // A player removed from the roster leaves the groups.
    await chip(pg, '#groupTabs', 'Tous').tap();
    await pg.locator('.player[data-id="p0"] .del-btn').tap();
    assert.deepEqual(await names(), [['Cousins', 'Chloé', 'Papi']]);
    await chip(pg, '#groupTabs', 'Cousins').tap();
    await pg.tap('#delGroupBtn');
    assert.deepEqual(await names(), []);
    assert(await pg.locator('#players').isVisible());
    assert.equal(await pg.evaluate(() => roster.length), 8);
    await pg.context().close();
  });

  await test('games: filter, whole group, choice shared between games', async () => {
    for (const p of ['dix-mille', 'flechettes', 'yams', 'poker']) {
      const pg = await open(`${p}.html`, { groups: GROUPS });
      await edit(pg);
      await chip(pg, '#rosterPicker', 'Amis').tap();
      const offered = await pg.locator('#rosterPicker .roster-chip').allInnerTexts();
      assert.deepEqual(offered, ['David', 'Emma'], p);
      await noSideScroll(pg, p);
      await shot(pg, `4-${p}.png`);
      await chip(pg, '#rosterPicker', '+ Tout le groupe').tap();
      assert.deepEqual((await pg.evaluate(() => state.players.map((x) => x.name))).slice(-2), ['David', 'Emma']);
      await chip(pg, '#rosterPicker', 'Sans groupe').tap();
      assert.deepEqual(await pg.locator('#rosterPicker .roster-chip').allInnerTexts(), ['Farid', 'Zoé', 'Yann']);
      await pg.reload();
      await edit(pg);
      assert.equal(await pg.locator('#rosterPicker .chip-row .on').innerText(), 'Sans groupe');
      await pg.context().close();
    }
  });

  await test('scoppa and other game: chosen players stay shown', async () => {
    const a = await open('autre.html', { groups: GROUPS });
    await chip(a, '#who', 'Zoé').tap();
    await chip(a, '#who', 'Famille').tap();
    assert.deepEqual((await a.locator('#who .roster-chip').allInnerTexts()).sort(), ['Alice', 'Bob', 'Chloé', 'Zoé']);
    await noSideScroll(a, 'autre');
    await shot(a, '5-autre.png');
    await a.goto(`${base}/scoppa.html`);
    await edit(a);
    assert.equal(await a.locator('.chip-row .on').innerText(), 'Famille');
    a.answer = 'Nina';
    await a.locator('button', { hasText: '+ Nouveau joueur' }).tap();
    assert(await a.locator('.roster-chip', { hasText: 'Nina' }).count() > 0);
    await noSideScroll(a, 'scoppa');
    await shot(a, '6-scoppa.png');
    await a.context().close();
  });

  await test('statistics of a group: two members at least, members only', async () => {
    const pg = await open('joueurs.html', { groups: GROUPS, scheme: 'dark' });
    await chip(pg, '#globalStats', 'Famille').tap();
    const stats = await pg.locator('#globalStats').innerText();
    assert(stats.includes('3 parties'), stats.slice(0, 300));
    const table = await pg.locator('#globalStats table').first().innerText();
    assert(/Alice/.test(table) && /Bob/.test(table) && !/Zoé|David/.test(table), table);
    await noSideScroll(pg, 'stats');
    await shot(pg, '7-classement.png');
    await chip(pg, '#globalStats', 'Tout le monde').tap();
    assert((await pg.locator('#globalStats').innerText()).includes('7 parties'));
    await pg.context().close();
  });

  await test('synchronisation: groups follow, hidden there until turned on', async () => {
    const from = await open('joueurs.html', { groups: GROUPS });
    const bundle = await from.evaluate(() => buildBundle(roster.map((p) => p.id), true).bundle);
    assert.equal(await from.evaluate(() => 'r' in buildBundle(['p0']).bundle), false);
    const to = await open('joueurs.html', { empty: true });
    const got = await to.evaluate((b) => {
      newRosterPlayer('alice'); // same person, another id
      saveGroups([{ id: 'x', name: 'famille', members: [roster[0].id] }]);
      const r = importBundle(JSON.parse(JSON.stringify(b)));
      importBundle(b);
      return { games: r.games, on: groupsOn(), groups: loadGroups().map((g) => [g.name, ...g.members]) };
    }, bundle);
    assert.deepEqual(got, { games: 7, on: false, groups: [['famille', 'p0', 'p1', 'p2'], ['Amis', 'p0', 'p3', 'p4']] });
    // Backup and restore.
    assert(await from.evaluate(() => { const b = backupData(); localStorage.clear(); restoreBackup(b); return groupsOn() && loadGroups().length === 2; }));
    await from.context().close();
    await to.context().close();
  });

  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
})().catch((e) => { console.error(e); process.exit(1); });
