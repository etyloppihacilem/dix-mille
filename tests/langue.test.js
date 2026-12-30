'use strict';

/* English version: nothing left in French, the choice of the language, and
   texts that fit on a phone.
   Run: node tests/langue.test.js   (SHOTS=<dir> saves screenshots) */

const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const PAGES = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
const SCRIPTS = fs.readdirSync(ROOT).filter((f) => f.endsWith('.js') && f !== 'en.js');

// Words that only a text left in French has.
const FRENCH = /[àâéèêëîïôùûçœ«»]|(^|[^\p{L}])(le|la|les|de|des|du|et|un|une|pour|sur|dans|au|aux|est|joueurs?|partie|touche|tour|manche|mise|jetons?|volée|score de|valider|annuler|fermer|retour)(?![\p{L}])/iu;
const NOT_FRENCH = ['Français', '7 de denari'];

/* Every French text of the code has its English line in en.js. */
function missingTexts() {
  const EN = vm.runInNewContext(`${read('en.js')};EN`);
  const RULES = vm.runInNewContext(`${read('regles.js').split('// A text of the rules')[0]};RULES`);
  const texts = new Map();
  const add = (text, from) => { if (/\p{L}/u.test(text)) texts.set(text, from); };
  const plain = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const inCode = (code, from) => {
    for (const m of code.matchAll(/\btx\('((?:[^'\\]|\\.)*)'/g)) add(m[1].replace(/\\(.)/g, '$1'), from);
    for (const m of code.matchAll(/\bnb\((?:[^()']|\([^()]*\))*, '([^']*)'/g)) add(m[1], from);
  };
  for (const f of SCRIPTS) inCode(read(f).replace(/\/\*[\s\S]*?\*\//g, ''), f);
  for (const f of PAGES) {
    const html = read(f);
    inCode(html, f);
    const body = html.slice(html.indexOf('<body')).replace(/<script[\s\S]*?<\/script>|<!--[\s\S]*?-->/g, '');
    for (const m of body.matchAll(/>([^<]+)</g)) add(plain(m[1]), f);
    for (const m of body.matchAll(/ (?:title|aria-label|placeholder)="([^"]*)"/g)) add(plain(m[1]), f);
    add(plain(html.match(/<title>(.*)<\/title>/)[1]), f);
  }
  for (const r of Object.values(RULES)) {
    add(r.title, 'regles.js');
    for (const s of r.sections) [s.title, ...(s.lines || []), ...(s.table || []).flat()].forEach((t) => add(t, 'regles.js'));
  }
  return [...texts].filter(([t]) => !(t in EN)).map(([t, from]) => `${from}: ${t}`);
}

(async () => {
  const server = http.createServer((req, res) => {
    const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const errors = [];
  let failed = 0;
  const test = async (name, fn) => {
    try { await fn(); console.log(`ok - ${name}`); } catch (e) { failed += 1; console.log(`FAIL - ${name}: ${e.message}`); }
  };

  const open = async (locale, { width = 412, height = 780, scheme = 'light' } = {}) => {
    const ctx = await browser.newContext({ locale, viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: scheme, serviceWorkers: 'block' });
    // Every text shown, even for a moment (messages), goes to `seen`.
    await ctx.addInitScript(() => {
      localStorage.setItem('install-offered', '1');
      window.seen = new Set();
      const note = (n) => {
        if (n.nodeType === 3) { if (n.parentNode && !/^(SCRIPT|STYLE|TITLE)$/.test(n.parentNode.nodeName)) window.seen.add(n.data.trim()); return; }
        if (n.nodeType !== 1) return;
        for (const a of ['title', 'aria-label', 'placeholder']) if (n.hasAttribute(a)) window.seen.add(n.getAttribute(a));
        n.childNodes.forEach(note);
      };
      window.noteAll = () => note(document.body);
      document.addEventListener('DOMContentLoaded', () => {
        window.noteAll();
        new MutationObserver((list) => list.forEach((m) => (m.type === 'childList' ? m.addedNodes.forEach(note) : note(m.target))))
          .observe(document.body, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['title', 'aria-label', 'placeholder'] });
      });
    });
    const pg = await ctx.newPage();
    pg.dialogs = [];
    pg.on('dialog', (d) => { pg.dialogs.push(d.message()); d.accept(d.type() === 'prompt' ? 'Zoe' : undefined); });
    pg.on('pageerror', (e) => errors.push(e.message));
    return pg;
  };
  const shot = async (pg, name) => { if (process.env.SHOTS) await pg.screenshot({ path: path.join(process.env.SHOTS, name) }); };
  const go = (pg, page) => pg.goto(`${base}/${page}.html`);
  const h1 = (pg) => pg.locator('h1').textContent();

  // No French on the page, nor in the messages and questions it has shown.
  const allEnglish = async (pg, at) => {
    const texts = [...await pg.evaluate(() => { window.noteAll(); const t = [...window.seen, document.title]; window.seen.clear(); return t; }), ...pg.dialogs.splice(0)];
    const left = texts.filter((t) => FRENCH.test(NOT_FRENCH.reduce((s, w) => s.replace(w, ''), t)));
    assert(!left.length, `${at}: left in French: ${JSON.stringify(left)}`);
  };
  // Buttons not cut, page not wider than the screen.
  const fits = async (pg, at) => {
    const bad = await pg.evaluate(() => {
      const shown = (e) => e.offsetParent && !e.closest('.chips');
      const cut = [...document.querySelectorAll('button, h1, .player .last, .pt-label')].filter((e) => shown(e) && e.scrollWidth > e.clientWidth + 1).map((e) => `cut: ${e.textContent}`);
      const out = [...document.querySelectorAll('button')].filter((e) => shown(e) && !e.closest('.grid-wrap, .stats-table-wrap') && e.getBoundingClientRect().right > innerWidth + 1).map((e) => `off screen: ${e.textContent}`);
      const pad = document.querySelector('#playPanel');
      if (pad && pad.offsetParent && pad.getBoundingClientRect().bottom > innerHeight + 1) out.push('panel under the screen');
      return [...cut, ...out];
    });
    assert(!bad.length, `${at}: ${JSON.stringify(bad)}`);
  };

  await test('every text has its translation in en.js', () => {
    assert.deepEqual(missingTexts(), []);
  });

  await test('language of the phone by default, English for the others', async () => {
    for (const [locale, lang, title] of [['fr-FR', 'fr', 'Feuilles de score'], ['fr-CA', 'fr', 'Feuilles de score'], ['en-US', 'en', 'Score sheets'], ['en-GB', 'en', 'Score sheets'], ['de-DE', 'en', 'Score sheets']]) {
      const pg = await open(locale);
      await go(pg, 'index');
      assert.equal(await h1(pg), title, locale);
      assert.equal(await pg.evaluate(() => document.documentElement.lang), lang);
      assert.equal(await pg.locator('#langChoice .on').textContent(), lang === 'fr' ? 'Automatique' : 'Automatic');
      const manifest = await pg.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json());
      assert.equal(manifest.name, title);
      await pg.context().close();
    }
  });

  await test('language chosen in the settings, kept on every page', async () => {
    const pg = await open('fr-FR');
    await go(pg, 'index');
    await pg.locator('#langChoice').scrollIntoViewIfNeeded();
    await shot(pg, 'reglage-fr.png');
    await Promise.all([pg.waitForEvent('load'), pg.tap('#langChoice >> text=English')]);
    assert.equal(await h1(pg), 'Score sheets');
    assert.equal(await pg.locator('#langChoice .on').textContent(), 'English');
    const box = await pg.locator('#langChoice').boundingBox();
    assert(box.y >= 0 && box.y + box.height <= 780, 'the setting is no longer in view');
    await shot(pg, 'reglage-en.png');
    await go(pg, 'flechettes');
    assert.equal(await h1(pg), 'Darts');
    await go(pg, 'index');
    await Promise.all([pg.waitForEvent('load'), pg.tap('#langChoice >> text=Automatic')]);
    assert.equal(await h1(pg), 'Feuilles de score');
    assert.equal(await pg.evaluate(() => localStorage.getItem('lang')), null);
    await pg.context().close();
  });

  await test('a poker game saved in one language is shown in the other', async () => {
    const pg = await open('fr-FR');
    await go(pg, 'poker');
    await pg.evaluate(() => { press('1'); press('0'); press('ok'); press('ok'); });
    await pg.evaluate(() => { togglePotMode(); tapPlayer(state.players[0].id); press('ok'); });
    assert.match(await pg.locator('.player .last').first().textContent(), /^gagne \+/);
    await pg.evaluate(() => localStorage.setItem('lang', 'en'));
    await pg.reload();
    assert.match(await pg.locator('.player .last').first().textContent(), /^wins \+/);
    await pg.context().close();
  });

  // Side by side: each has its own storage.
  await Promise.all([[412, 780, 'light'], [412, 430, 'light'], [360, 640, 'dark']].map(async ([width, height, scheme]) => {
    await test(`all in English, ${width}x${height} ${scheme}`, async () => {
      const pg = await open('en-GB', { width, height, scheme });
      const tag = `${width}x${height}`;
      const check = async (name) => { await fits(pg, name); await shot(pg, `${name}-${tag}.png`); await allEnglish(pg, name); };
      const keys = (...list) => pg.evaluate((l) => l.forEach((k) => press(k)), list);
      const close = () => pg.evaluate(() => closeStats());
      const rules = async (game) => { await pg.tap('#rulesBtn'); await check(`${game}-rules`); await close(); };
      const editor = async (game) => {
        await pg.tap('#editBtn');
        await check(`${game}-players`);
        await pg.tap('#doneBtn');
      };

      await go(pg, 'index');
      await pg.locator('.more-settings summary').tap();
      await pg.tap('#groupsChoice >> text=On');
      await check('home');

      // 10,000: messages, both entries, end of the game.
      await go(pg, 'dix-mille');
      await editor('dix-mille');
      await keys('undo', '1', '0', '0', 'ok', 'back', 'back', 'back', '2', '5', '0', 'ok');
      await check('dix-mille');
      await pg.tap('#modeBtn');
      await check('dix-mille-edit');
      await pg.tap('#modeBtn');
      await keys('undo');
      await pg.tap('#redoBtn');
      await pg.evaluate(() => { setRollsOn(true); render(); });
      await check('dix-mille-rolls');
      await keys('roll', 'made', '5', '0', '0', 'roll', 'undo', '5', '0', '0', 'roll', '1', '0', '0', 'miss');
      await pg.evaluate(() => { setRollsOn(false); render(); });
      await keys('1', '0', '0', '0', '0', 'ok', 'ok');
      await pg.waitForSelector('#statsOverlay');
      await check('dix-mille-stats');
      await close();
      await pg.evaluate(() => { selectPlayer(state.players.find(hasWon).id, 'add'); });
      await rules('dix-mille');

      // Darts.
      await go(pg, 'flechettes');
      await editor('flechettes');
      await keys('1', '9', '0', 'ok', 'back', 'back', 'back', '1', '8', '0', 'ok', '1', '0', '0', 'ok', '1', '8', '0', 'ok', 'ok', '1', '8', '0', 'ok', 'ok');
      await check('flechettes');
      await pg.tap('#modeBtn');
      await pg.tap('#modeBtn');
      await keys('1', '4', '1', 'ok');
      await pg.waitForSelector('#statsOverlay');
      await check('flechettes-stats');
      await close();
      await rules('flechettes');

      // Yahtzee: every kind of box, then a full sheet.
      await go(pg, 'yams');
      await editor('yams');
      await check('yams');
      for (const row of ['1', 'brelan', 'full', 'chance']) {
        await pg.evaluate((r) => selectCell(state.players[0].id, r), row);
        await check(`yams-${row}`);
        await pg.evaluate(() => typeKey('ok'));
        await pg.evaluate((r) => selectCell(state.players[0].id, r), row);
      }
      await pg.evaluate(() => {
        for (const p of state.players) for (const r of PLAY_ROWS) { state.sel = { pid: p.id, row: r.key }; commit(r.fixed ?? 12); }
      });
      await pg.waitForSelector('#statsOverlay');
      await check('yams-stats');
      await close();
      await check('yams-end');
      await rules('yams');

      // Scopa.
      await go(pg, 'scoppa');
      await editor('scoppa');
      await pg.tap('#validateBtn');
      await pg.locator('.pt-btn').first().tap();
      await check('scoppa');
      await pg.locator('.calc-btn').tap();
      await check('scoppa-primiera');
      await close();
      await pg.evaluate(() => { addScope(state.players[0].id, 22); validateManche(); });
      await pg.waitForSelector('#statsOverlay');
      await check('scoppa-stats');
      await close();
      await pg.locator('.past-btn').first().tap();
      await check('scoppa-edit');
      await rules('scoppa');

      // Poker: a side pot, the showdown, the bank, the accounts.
      await go(pg, 'poker');
      await pg.evaluate(() => { const p = newRosterPlayer(); addPlayer(p); state.players[1].stack = 20; state.chipValue = 10; state.blinds = [1, 2]; setEditing(true); });
      await check('poker-players');
      await pg.locator('#buyinChoices .other').tap();
      await check('poker-number');
      await pg.locator('.num-sheet [data-k=cancel]').tap();
      await pg.tap('#doneBtn');
      await check('poker');
      await pg.tap('#buyBtn');
      await check('poker-bank');
      await keys('ok');
      await keys('3', '0', 'ok', 'allin', 'ok');
      await check('poker-side-pot');
      for (let i = 0; i < 8 && await pg.evaluate(() => state.mode !== 'win'); i++) await keys('ok');
      await check('poker-showdown');
      for (let i = 0; i < 3 && await pg.evaluate(() => state.mode === 'win'); i++) {
        await pg.evaluate(() => { tapPlayer(currentPot().eligible[0]); });
        await check(`poker-winner-${i}`);
        await keys('ok');
      }
      await keys('fold');
      await pg.evaluate(() => endGame());
      await check('poker-accounts');
      await close();
      await rules('poker');

      // A game entered by hand.
      await go(pg, 'autre');
      await check('autre');
      await pg.fill('#title', 'Uno');
      await pg.tap('#mode >> text=On points');
      for (const input of await pg.locator('.score-input').all()) await input.fill('12');
      await check('autre-points');
      await pg.tap('#saveBtn');
      await check('autre-saved');

      // Players and statistics over all of these games.
      await go(pg, 'joueurs');
      await check('joueurs');
      for (const p of ['Month', 'Year', '7 days']) await pg.tap(`.period-tabs >> text=${p}`);
      for (const d of await pg.locator('.past-game').all()) {
        await d.evaluate((e) => { e.open = true; });
        await d.locator('.btn-row button').first().evaluate((b) => b.click());
        await check('joueurs-game');
        await close();
      }
      await pg.tap('#managePill');
      await check('joueurs-manage');
      await pg.locator('#groupTabs >> text=+ Group').tap();
      await check('joueurs-group');
      await pg.locator('#groupTabs .chip').first().tap();
      await pg.tap('#mergeBtn');
      await pg.locator('.merge-sheet .chip').first().tap();
      await pg.locator('.merge-sheet .chip').nth(1).tap();
      await check('joueurs-merge');
      await close();
      await pg.evaluate(() => closeRoster());
      await pg.evaluate(() => showQr(roster, true));
      await check('joueurs-qr');
      await close();
      await pg.evaluate(() => {
        const b = backupData();
        const other = JSON.parse(JSON.stringify(b).replace(/Player/g, 'Friend'));
        for (const p of JSON.parse(b.data[ROSTER_KEY])) other.data = JSON.parse(JSON.stringify(other.data).split(p.id).join(`x${p.id}`));
        openBackupChoice(other, 'x');
      });
      await check('joueurs-backup');
      await pg.locator('#statsOverlay .wide-btn.primary').tap();
      await check('joueurs-receive');
      await pg.context().close();
    });
  }));

  await test('no error in the pages', () => assert.deepEqual(errors, []));
  await browser.close();
  server.close();
  process.exit(failed ? 1 : 0);
})();
