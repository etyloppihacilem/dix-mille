'use strict';

/* Renaming a player with the on-screen keyboard up, in every game that has
   the player editor (Playwright).
   Run: node tests/renommage.test.js   (needs the playwright package and Chromium)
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

const ROSTER = ['Alice', 'Bob', 'Chloé', 'David', 'Emma', 'Farid', 'Gaëlle', 'Hugo']
  .map((name, i) => ({ id: `p${i}`, name, color: ['#e53935', '#1e88e5', '#43a047', '#8e24aa'][i % 4] }));

// iOS (and Chrome on Android) keep the page at full height behind the
// keyboard: only the visual viewport shrinks, and may be panned.
const fakeViewport = () => {
  const vv = new EventTarget();
  Object.assign(vv, { height: innerHeight, width: innerWidth, offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1 });
  Object.defineProperty(window, 'visualViewport', { value: vv });
};

(async () => {
  const server = await serve();
  const browser = await chromium.launch();
  const errors = [];
  try {
    for (const game of ['dix-mille', 'flechettes', 'yams', 'poker']) {
      for (const mode of ['ios', 'ios-pan', 'resized']) {
        const ios = mode !== 'resized';
        const size = ios ? { width: 393, height: 852 } : { width: 412, height: 780 };
        const ctx = await browser.newContext({ locale: 'fr-FR', viewport: size, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
        const pg = await ctx.newPage();
        pg.on('pageerror', (e) => errors.push(e.message));
        pg.on('dialog', (d) => d.accept());
        await pg.addInitScript((r) => { if (!localStorage.getItem('roster-v1')) localStorage.setItem('roster-v1', r); }, JSON.stringify(ROSTER));
        if (ios) await pg.addInitScript(fakeViewport);
        await pg.goto(`http://127.0.0.1:${server.address().port}/${game}.html`);
        // Fill the game from the player picker.
        if (!await pg.locator('#editPanel').isVisible()) await pg.tap('#editBtn');
        for (const p of ROSTER) {
          if (await pg.locator(`.player[data-id="${p.id}"]`).count()) continue;
          await pg.locator('#rosterPicker button', { hasText: p.name }).first().click();
        }
        const pan = mode === 'ios-pan' ? 150 : 0;
        const kbd = ios ? 366 : 430;
        const keyboard = async (up) => {
          if (ios) {
            await pg.evaluate(([h, top]) => {
              Object.assign(visualViewport, { height: h, offsetTop: top, pageTop: top });
              visualViewport.dispatchEvent(new Event('resize'));
            }, up ? [kbd, pan] : [size.height, 0]);
          } else await pg.setViewportSize({ width: size.width, height: up ? kbd : size.height });
          await pg.waitForTimeout(80);
        };
        const visible = async (sel) => {
          const b = await pg.locator(sel).boundingBox();
          assert(b && b.y >= pan - 1 && b.y + b.height <= pan + kbd + 1, `${game} ${mode} ${sel} hors de la zone visible : ${JSON.stringify(b)}`);
        };
        const shot = async (name) => {
          if (process.env.SHOTS) await pg.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`), clip: { x: 0, y: pan, width: size.width, height: kbd } });
        };

        for (const id of ['p0', 'p7']) {
          const input = `.player[data-id="${id}"] .name-input`;
          await pg.locator(input).focus();
          await keyboard(true);
          await visible(input);
          await visible('#editBtn');
          const list = await pg.locator('#players').boundingBox();
          assert(list.height > 200, `${game} ${mode} : liste de ${list.height}px`);
          await pg.fill(input, `Nouveau ${id}`);
          await shot(`${game}-${mode}-${id}`);
          if (id === 'p0') {
            // Losing the focus alone must not move the layout under the finger.
            await pg.evaluate(() => document.activeElement.blur());
            assert(!await pg.locator('#editPanel').isVisible());
          }
          await keyboard(false);
          assert.equal(await pg.inputValue(input), `Nouveau ${id}`);
          if (id === 'p0') assert(await pg.locator('#editPanel').isVisible(), 'le panneau revient sans le clavier');
        }
        // From one name to the next with the keyboard still up.
        await pg.locator('.player[data-id="p0"] .name-input').focus();
        await keyboard(true);
        await pg.locator('.player[data-id="p5"] .name-input').focus();
        await visible('.player[data-id="p5"] .name-input');
        // "Terminé" works while typing, and the new names are kept.
        await pg.tap('#editBtn');
        await keyboard(false);
        assert(await pg.locator('#playPanel').isVisible());
        assert((await pg.locator('body').innerText()).includes('Nouveau p0'));
        await ctx.close();
        console.log(`ok - ${game} ${mode}`);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
