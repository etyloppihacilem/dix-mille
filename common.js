'use strict';

/* Shared helpers for every score sheet: sound, wake lock, fullscreen,
   toast and the player editor (name, color, order). */

// Shown on the home page, to check that a phone runs the latest version
// (bumped with the service worker cache name).
const APP_VERSION = 60;

const COLORS = [
  '#e53935', '#fb8c00', '#fdd835', '#43a047', '#00897b',
  '#1e88e5', '#3949ab', '#8e24aa', '#d81b60', '#6d4c41',
  '#546e7a', '#000000',
];

const $ = (sel) => document.querySelector(sel);
const fmt = (n) => n.toLocaleString(LOCALE);
const uid = () => Math.random().toString(36).slice(2, 10);
// Identifier of a finished game, unique across phones (12 base-36 characters,
// about 62 random bits): the same game read twice from another phone is
// recognised and not duplicated.
function gameUid() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => (b % 36).toString(36)).join('');
}

function loadJSON(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
}

function saveJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* ignore */ }
}

function freeColor(players) {
  const used = new Set(players.map((p) => p.color));
  return COLORS.find((c) => !used.has(c)) || COLORS[players.length % COLORS.length];
}

// Black or white, whichever reads best on a player's color (#rrggbb).
function inkOn(color) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(color.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000' : '#fff';
}

/* ---------- Toast ---------- */

let toastTimer = null;
function toast(msg, ms = 1400) {
  const t = $('#toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

/* ---------- Sound effects ---------- */

let audioCtx = null;
let audioOut = null;
let soundOn = true;
try { soundOn = localStorage.getItem('dix-mille-sound') !== '0'; } catch (e) { /* ignore */ }

// Plays a sequence of soft notes: [frequency, start offset (s), duration (s)].
function tones(notes, volume = 0.8, type = 'sine') {
  if (!soundOn) return;
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      // Limiter so overlapping notes stay loud without clipping.
      audioOut = audioCtx.createDynamicsCompressor();
      audioOut.threshold.value = -3;
      audioOut.knee.value = 0;
      audioOut.ratio.value = 20;
      audioOut.attack.value = 0.001;
      audioOut.release.value = 0.05;
      audioOut.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;
    for (const [freq, at, dur] of notes) {
      const t = now + at;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(volume, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(audioOut);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }
  } catch (e) { /* no audio available */ }
}

const sfx = {
  key: () => tones([[1400, 0, 0.03]], 0.3, 'triangle'),
  add: () => tones([[660, 0, 0.09], [880, 0.07, 0.14]]),
  zero: () => tones([[392, 0, 0.1], [330, 0.08, 0.16]], 0.75),
  set: () => tones([[587, 0, 0.14]], 0.75),
  redo: () => tones([[587, 0, 0.08], [880, 0.06, 0.12]], 0.65),
  undo: () => tones([[880, 0, 0.08], [587, 0.06, 0.12]], 0.65),
  win: () => tones([[523, 0, 0.12], [659, 0.09, 0.12], [784, 0.18, 0.12], [1047, 0.27, 0.3]], 0.8),
};

function initSoundBtn() {
  const btn = $('#soundBtn');
  if (!btn) return;
  const update = () => {
    btn.classList.toggle('off', !soundOn);
    btn.title = soundOn ? tx('Couper le son') : tx('Activer le son');
  };
  btn.addEventListener('click', () => {
    soundOn = !soundOn;
    try { localStorage.setItem('dix-mille-sound', soundOn ? '1' : '0'); } catch (e) { /* ignore */ }
    update();
    if (soundOn) sfx.add();
  });
  update();
}

/* ---------- Screen wake lock ---------- */

let wakeLock = null;
let wantWake = true;
try { wantWake = localStorage.getItem('dix-mille-wake') !== '0'; } catch (e) { /* ignore */ }

async function requestWake() {
  if (!wantWake || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return updateWakeBtn();
  if (wakeLock) return updateWakeBtn();
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; updateWakeBtn(); });
  } catch (e) {
    wakeLock = null;
  }
  updateWakeBtn();
}

function updateWakeBtn() {
  const btn = $('#wakeBtn');
  if (!btn) return;
  if (!('wakeLock' in navigator)) {
    btn.hidden = true;
    return;
  }
  btn.classList.toggle('on', !!wakeLock);
  btn.title = wakeLock ? tx('Écran maintenu allumé') : tx('Mise en veille autorisée');
}

function initWakeLock() {
  const btn = $('#wakeBtn');
  if (btn) {
    btn.addEventListener('click', async () => {
      wantWake = !wantWake;
      try { localStorage.setItem('dix-mille-wake', wantWake ? '1' : '0'); } catch (e) { /* ignore */ }
      if (wantWake) {
        await requestWake();
        toast(wakeLock ? tx('Écran maintenu allumé') : tx('Impossible de bloquer la veille'));
      } else {
        if (wakeLock) await wakeLock.release();
        wakeLock = null;
        updateWakeBtn();
        toast(tx('Mise en veille autorisée'));
      }
    });
  }
  document.addEventListener('visibilitychange', requestWake);
  // Some browsers only grant the lock after a user gesture.
  document.addEventListener('pointerdown', () => { if (wantWake && !wakeLock) requestWake(); }, { passive: true });
  requestWake();
}

/* ---------- Fullscreen ---------- */

const docRoot = document.documentElement;
const fsSupported = !!(docRoot.requestFullscreen || docRoot.webkitRequestFullscreen);
const isStandalone = () => matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches ||
  navigator.standalone === true;
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;

function initFullscreen() {
  const btn = $('#fsBtn');
  if (!btn) return;
  const update = () => {
    // Already running as an installed app without the API: nothing to offer.
    btn.hidden = !fsSupported && isStandalone();
    btn.classList.toggle('on', !!fsElement());
    btn.title = fsElement() ? tx('Quitter le plein écran') : tx('Plein écran');
  };
  btn.addEventListener('click', async () => {
    if (!fsSupported) {
      // iPhone Safari has no Fullscreen API: installing on the home screen is the way.
      toast(tx('Partager ⎙ puis « Sur l’écran d’accueil »'), 4000);
      return;
    }
    try {
      if (fsElement()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else await (docRoot.requestFullscreen || docRoot.webkitRequestFullscreen).call(docRoot, { navigationUI: 'hide' });
    } catch (e) {
      toast(tx('Plein écran indisponible'));
    }
  });
  document.addEventListener('fullscreenchange', update);
  document.addEventListener('webkitfullscreenchange', update);
  update();
}

/* ---------- Drag to reorder ---------- */

// Drags `row` (a child of `listEl` matching `.player`) with the pointer that
// started on its handle; `onDone(ids)` receives the new order of data-id.
function startDragSort(e, row, listEl, onDone) {
  e.preventDefault();
  e.stopPropagation();
  const handle = e.currentTarget;
  handle.setPointerCapture(e.pointerId);
  listEl.querySelectorAll('.palette').forEach((el) => el.remove());
  row.classList.add('dragging');
  let lastY = e.clientY;

  const place = (y) => {
    const rows = [...listEl.querySelectorAll('.player:not(.dragging)')];
    let before = null;
    for (const r of rows) {
      const rect = r.getBoundingClientRect();
      if (y < rect.top + rect.height / 2) { before = r; break; }
    }
    if (before === row.nextSibling) return;
    // Move the siblings rather than the dragged row itself: detaching the
    // row would make it lose the pointer capture.
    const toMove = [];
    if (before && (before.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING)) {
      for (let s = before; s !== row; s = s.nextSibling) toMove.push(s);
      const anchor = row.nextSibling;
      for (const m of toMove) listEl.insertBefore(m, anchor);
    } else {
      for (let s = row.nextSibling; s && s !== before; s = s.nextSibling) toMove.push(s);
      for (const m of toMove) listEl.insertBefore(m, row);
    }
  };

  const autoScroll = () => {
    const rect = listEl.getBoundingClientRect();
    const edge = 40;
    let d = 0;
    if (lastY < rect.top + edge) d = -8;
    else if (lastY > rect.bottom - edge) d = 8;
    if (d) { listEl.scrollTop += d; place(lastY); }
  };
  const scrollTimer = setInterval(autoScroll, 16);

  const move = (ev) => { lastY = ev.clientY; place(lastY); };
  const end = () => {
    clearInterval(scrollTimer);
    handle.removeEventListener('pointermove', move);
    handle.removeEventListener('pointerup', end);
    handle.removeEventListener('pointercancel', end);
    row.classList.remove('dragging');
    onDone([...listEl.querySelectorAll('.player')].map((r) => r.dataset.id));
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
}

function sortByIds(players, ids) {
  players.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
}

function makeHandle(row, listEl, onDone) {
  const handle = document.createElement('div');
  handle.className = 'handle';
  handle.textContent = '⋮⋮';
  handle.setAttribute('aria-label', tx('Déplacer'));
  handle.addEventListener('pointerdown', (e) => startDragSort(e, row, listEl, onDone));
  handle.addEventListener('click', (e) => e.stopPropagation());
  return handle;
}

/* ---------- Player editor ---------- */

// Renders editable rows (handle, color, name, delete) for `players` into
// `listEl`. `opts.onChange()` persists, `opts.onRemove(id)` deletes,
// `opts.rerender()` redraws the whole page after a reorder,
// `opts.removeText(p)` words the confirmation of a removal (null: removed
// without asking), `opts.extra(p)`
// returns an element added before the delete button.
let paletteFor = null;
function renderPlayerEditor(listEl, players, opts) {
  const top = listEl.scrollTop; // redrawing must not move the list
  listEl.textContent = '';
  const redraw = () => renderPlayerEditor(listEl, players, opts);
  for (const p of players) {
    const row = document.createElement('div');
    row.className = 'player';
    row.dataset.id = p.id;
    row.style.setProperty('--pc', p.color);
    row.append(makeHandle(row, listEl, (ids) => {
      paletteFor = null;
      sortByIds(players, ids);
      opts.onChange();
      opts.rerender();
    }));

    const dot = document.createElement('button');
    dot.className = 'dot';
    dot.type = 'button';
    dot.setAttribute('aria-label', tx('Couleur|teinte'));
    dot.addEventListener('click', () => {
      paletteFor = paletteFor === p.id ? null : p.id;
      redraw();
    });
    const name = document.createElement('input');
    name.className = 'name-input';
    name.value = p.name;
    name.maxLength = 20;
    name.enterKeyHint = 'done';
    name.autocomplete = 'off';
    name.addEventListener('input', () => { p.name = name.value; opts.onChange(); });
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });
    const del = document.createElement('button');
    del.className = 'del-btn';
    del.type = 'button';
    del.textContent = '✕';
    del.setAttribute('aria-label', tx('Retirer {0}', p.name));
    del.addEventListener('click', () => {
      const ask = opts.removeText ? opts.removeText(p) : tx('Supprimer {0} ?', p.name);
      if (!ask || confirm(ask)) opts.onRemove(p.id);
    });
    row.append(dot, name, ...(opts.extra ? [opts.extra(p)] : []), del);
    listEl.append(row);

    if (paletteFor === p.id) {
      const pal = document.createElement('div');
      pal.className = 'palette';
      for (const c of COLORS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.style.background = c;
        b.setAttribute('aria-label', c);
        if (c === p.color) b.classList.add('current');
        b.addEventListener('click', () => {
          p.color = c;
          paletteFor = null;
          opts.onChange();
          redraw();
        });
        pal.append(b);
      }
      listEl.append(pal);
    }
  }
  listEl.scrollTop = top;
  const pal = listEl.querySelector('.palette');
  if (pal) pal.scrollIntoView({ block: 'nearest' });
}

function focusName(id) {
  const input = document.querySelector(`.player[data-id="${id}"] .name-input`);
  if (input) { input.focus(); input.select(); }
}

function leaveEditor() {
  paletteFor = null;
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
}

/* ---------- Visible height ---------- */

// Installed on recent Android, Chrome draws the app edge to edge and 100dvh
// can be taller than what is actually shown, hiding the bottom of the
// keypad behind the navigation bar. The page is sized to the smallest
// height the browser reports instead.
const restHeights = {}; // height without the keyboard, by width (portrait / landscape)
function fitAppHeight() {
  const vv = window.visualViewport;
  const sizes = [window.innerHeight, document.documentElement.clientHeight];
  if (vv) sizes.push(vv.height);
  const h = Math.min(...sizes.filter((x) => x > 0));
  const style = document.documentElement.style;
  if (Number.isFinite(h)) style.setProperty('--app-height', `${Math.round(h)}px`);
  // Shift of the visible part, when the keyboard makes the browser pan the
  // page: from the window (fixed elements) and from the document (the body).
  style.setProperty('--app-top', `${vv ? Math.round(vv.offsetTop) : 0}px`);
  style.setProperty('--page-top', `${vv ? Math.max(0, Math.round(vv.pageTop || 0)) : 0}px`);

  // On-screen keyboard: a text field has the focus and the height dropped.
  // It stays "up" until the height is back, not just until the field loses
  // the focus: moving the layout then would make the tap miss its button.
  const width = window.innerWidth;
  const typing = !!document.activeElement && document.activeElement.matches('input');
  const wasUp = document.body.classList.contains('kbd-up');
  if (!typing && !wasUp) restHeights[width] = h;
  const shrunk = Math.max(restHeights[width] || 0, ...sizes) - h > 120;
  document.body.classList.toggle('kbd-up', shrunk && (typing || wasUp));
}

// The list of players gets shorter with the keyboard: keep the name being
// typed in view.
function keepNameVisible() {
  const input = document.activeElement;
  if (input && input.matches('#players .name-input')) input.scrollIntoView({ block: 'nearest' });
}
function onViewportResize() {
  fitAppHeight();
  keepNameVisible();
}
fitAppHeight();
window.addEventListener('resize', onViewportResize);
window.addEventListener('orientationchange', () => setTimeout(onViewportResize, 300));
window.addEventListener('pageshow', fitAppHeight);
document.addEventListener('focusin', onViewportResize);
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', onViewportResize);
  window.visualViewport.addEventListener('scroll', fitAppHeight);
}

/* ---------- Page setup ---------- */

/* ---------- Day / night ---------- */

// 'auto' follows the phone; 'light' / 'dark' force it on every page. The
// <head> of each page applies the stored choice before the first paint.
const THEME_KEY = 'theme';
const THEME_BG = { light: '#f3f1ea', dark: '#121412' };
function themeChoice() {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return t === 'light' || t === 'dark' ? t : 'auto';
  } catch (e) { return 'auto'; }
}

function setThemeChoice(theme) {
  try {
    if (theme === 'auto') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, theme);
  } catch (e) { /* ignore */ }
  applyTheme();
}

// Sets data-theme on <html> and the browser bar color to match.
function applyTheme() {
  const t = themeChoice();
  const root = document.documentElement;
  if (t === 'auto') delete root.dataset.theme;
  else root.dataset.theme = t;
  document.querySelectorAll('meta[name=theme-color]').forEach((m) => {
    if (!m.dataset.media) m.dataset.media = m.media;
    m.media = t === 'auto' ? m.dataset.media : 'all';
    m.content = THEME_BG[t === 'auto' ? (/dark/.test(m.dataset.media) ? 'dark' : 'light') : t];
  });
}

/* ---------- Groups of players ---------- */

// Off by default: nothing in the app then mentions groups (see roster.js).
// Turning them off hides the groups without erasing them.
const GROUPS_ON_KEY = 'groups-on';
function groupsOn() {
  try { return localStorage.getItem(GROUPS_ON_KEY) === '1'; } catch (e) { return false; }
}

function setGroupsOn(on) {
  try {
    if (on) localStorage.setItem(GROUPS_ON_KEY, '1');
    else localStorage.removeItem(GROUPS_ON_KEY);
  } catch (e) { /* ignore */ }
}

/* ---------- Keypad layout ---------- */

// 'phone': 1 2 3 on the top row; 'computer': 7 8 9 on top, like a numpad.
const KEYPAD_KEY = 'keypad-layout';
function keypadLayout() {
  try { return localStorage.getItem(KEYPAD_KEY) === 'computer' ? 'computer' : 'phone'; } catch (e) { return 'phone'; }
}

function setKeypadLayout(layout) {
  try { localStorage.setItem(KEYPAD_KEY, layout); } catch (e) { /* ignore */ }
  applyKeypadLayout();
}

// Digit keys row by row, top to bottom, for the chosen layout.
function keypadRows() {
  const rows = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9']];
  return keypadLayout() === 'computer' ? rows.reverse() : rows;
}

/* Relabels the digit keys of the keypads written in the pages (written in
   phone order): the key in a given place shows the digit of the layout. */
function applyKeypadLayout(root = document) {
  const order = keypadRows().flat();
  root.querySelectorAll('.keypad').forEach((pad) => {
    const keys = [...pad.querySelectorAll('button[data-k]')].filter((b) => /^[1-9]$/.test(b.dataset.slot || b.dataset.k));
    keys.forEach((b) => {
      if (!b.dataset.slot) b.dataset.slot = b.dataset.k; // its place, in phone order
      const digit = order[Number(b.dataset.slot) - 1];
      b.dataset.k = digit;
      b.textContent = digit;
    });
  });
}

/* ---------- Back button ---------- */

// What the phone's back button closes, bottom to top: the players / settings
// mode of a game, then the windows over the page. Every window is a
// .stats-overlay that closes when its backdrop is tapped.
const openLayers = () => [
  ...(document.body.classList.contains('editing') ? [$('#editBtn')] : []),
  ...document.querySelectorAll('.stats-overlay:not([hidden])'),
];

/* Each open layer has its own history entry ({ layer: n }), so that going
   back closes the top one instead of leaving the page. A layer closed on
   screen takes its entry back, so that no extra press is needed later. */
function initBackButton() {
  // Removing entries ourselves, until the next popstate (and nothing is done
  // before the page has loaded).
  let leaving = true;
  const depth = () => (history.state && history.state.layer) || 0;
  const sync = () => {
    if (leaving) return;
    const open = openLayers().length;
    for (let n = depth() + 1; n <= open; n++) history.pushState({ layer: n }, '');
    if (depth() > open) {
      leaving = true;
      history.go(open - depth());
    }
  };
  window.addEventListener('popstate', () => {
    if (!leaving) openLayers().slice(depth()).reverse().forEach((layer) => layer.click());
    leaving = false;
    sync();
  });
  const watch = new MutationObserver(sync);
  watch.observe(document.body, { childList: true, attributeFilter: ['class'] });
  document.querySelectorAll('.stats-overlay').forEach((o) => watch.observe(o, { attributeFilter: ['hidden'] }));
  // Page reloaded, or come back to, on the entry of a closed window.
  window.addEventListener('pageshow', () => { leaving = false; sync(); });
}

function initChrome() {
  applyTheme();
  initBackButton();
  applyKeypadLayout();
  initSoundBtn();
  initWakeLock();
  initFullscreen();
  // Avoid the double-tap zoom on keypads.
  document.querySelectorAll('.keypad').forEach((k) => k.addEventListener('dblclick', (e) => e.preventDefault()));
  if ('serviceWorker' in navigator) {
    // New version just downloaded: the home page shows it at once. A game is
    // never reloaded under the player's fingers, its next opening is up to date.
    if (navigator.serviceWorker.controller && document.body.classList.contains('home')) {
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!document.querySelector('.stats-overlay:not([hidden])')) location.reload();
      });
    }
    // Installed: ask the browser not to clear the app and its scores when the
    // phone runs out of space.
    if (isStandalone() && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
}
