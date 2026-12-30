'use strict';

/* Yams score sheet: one column per player, one row per combination. */

const STORAGE_KEY = 'yams-state-v1';
const BONUS_THRESHOLD = 63;
const BONUS = 35;
const FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

// face: upper section row; fixed: combination worth a fixed amount;
// calc: computed total, not editable.
const ROWS = [
  ...FACES.map((glyph, i) => ({ key: String(i + 1), label: i === 0 ? tx('As') : String(i + 1), die: glyph, face: i + 1 })),
  { key: 'upper', label: tx('Total haut'), calc: true },
  { key: 'bonus', label: `Bonus (${BONUS_THRESHOLD})`, calc: true },
  { key: 'brelan', label: tx('Brelan'), hint: tx('total des 5 dés'), combo: 3 },
  { key: 'carre', label: tx('Carré'), hint: tx('total des 5 dés'), combo: 4 },
  { key: 'full', label: tx('Full'), fixed: 25 },
  { key: 'petite', label: tx('Petite suite'), fixed: 30 },
  { key: 'grande', label: tx('Grande suite'), fixed: 40 },
  { key: 'yams', label: tx('Yams'), fixed: 50 },
  { key: 'chance', label: tx('Chance'), hint: tx('total des dés'), typed: { min: 5, max: 30 } },
  { key: 'lower', label: tx('Total bas'), calc: true },
  { key: 'total', label: tx('Total'), calc: true },
];
const PLAY_ROWS = ROWS.filter((r) => !r.calc);
const rowByKey = (k) => ROWS.find((r) => r.key === k);

/* ---------- State ---------- */

function defaultState() {
  const players = defaultRosterPlayers().map(({ id, name, color }) => ({ id, name, color }));
  return {
    gameId: gameUid(), // identifies the game in the global history
    recordKept: false, // players changed after the end: the recorded game stays as it was played
    players,
    cells: {},     // { playerId: { rowKey: points } }
    turnId: players[0].id,
    sel: null,     // { pid, row } cell being filled
    history: [],
    redo: [],
    log: [],       // one entry per filled box: { pid, row, value, fill }
  };
}

function loadState() {
  let s = loadJSON(STORAGE_KEY);
  if (!s || !Array.isArray(s.players)) return defaultState();
  s = linkToRoster(s, (st) => st.players);
  return { ...defaultState(), ...s, sel: null };
}

let state = loadState();
let editing = false;
let typed = ''; // digits typed on the keypad for a `typed` row
let pick = [];  // faces picked for a `combo` row: [combination, other dice…]

function save() {
  const { sel, ...rest } = state;
  saveJSON(STORAGE_KEY, rest);
  pushToRoster(state.players);
  syncRecord();
}

// A full grid is recorded in the global history; an incomplete one is not.
const isDone = () => state.players.length > 0 && state.players.every((p) => isComplete(p.id));
function syncRecord() {
  if (state.recordKept) return;
  const done = isDone();
  if (!done) { unrecordGame(state.gameId); return; }
  const best = Math.max(...state.players.map((p) => totals(p.id).total));
  const prog = yamsProgress();
  recordGame({
    gameId: state.gameId,
    game: 'yams',
    // Kept to show the game again later: the total after each turn and
    // the full sheet (boxes in the order of YAMS_BOXES).
    players: state.players.map((p) => ({
      id: p.id, name: p.name, color: p.color, score: totals(p.id).total, turns: PLAY_ROWS.length,
      pts: prog[p.id].points.slice(1).map(([, t]) => t),
      cells: PLAY_ROWS.map((r) => cell(p.id, r.key)),
    })),
    winners: state.players.filter((p) => totals(p.id).total === best).map((p) => p.id),
  });
}

// Players come and go without a warning before the first box and after the end.
const gameOver = () => state.recordKept || isDone();
const notStarted = () => state.players.every((p) => PLAY_ROWS.every((r) => cell(p.id, r.key) == null));

const byId = (id) => state.players.find((p) => p.id === id);
const indexOf = (id) => state.players.findIndex((p) => p.id === id);
const cell = (pid, row, cells = state.cells) => cells[pid]?.[row] ?? null;

function ensureIds() {
  if (!state.players.length) { state.turnId = null; state.sel = null; return; }
  if (!byId(state.turnId)) state.turnId = state.players[0].id;
  if (state.sel && !byId(state.sel.pid)) state.sel = null;
}

function nextId(id) {
  return state.players[(indexOf(id) + 1) % state.players.length].id;
}

/* ---------- Totals ---------- */

function sum(pid, rows, cells) {
  return rows.reduce((t, r) => t + (cell(pid, r.key, cells) ?? 0), 0);
}

function totals(pid, cells = state.cells) {
  const upperRows = ROWS.filter((r) => r.face);
  const upper = sum(pid, upperRows, cells);
  const upperDone = upperRows.every((r) => cell(pid, r.key, cells) != null);
  const bonus = upper >= BONUS_THRESHOLD ? BONUS : 0;
  const lower = sum(pid, ROWS.filter((r) => !r.face && !r.calc), cells);
  return { upper, upperDone, bonus, lower, total: upper + bonus + lower };
}

const isComplete = (pid) => PLAY_ROWS.every((r) => cell(pid, r.key) != null);

/* ---------- History ---------- */

function capture() {
  return { cells: JSON.parse(JSON.stringify(state.cells)), turnId: state.turnId };
}

function restore(h) {
  state.cells = h.cells;
  state.turnId = h.turnId;
  state.sel = null;
  ensureIds();
}

function snapshot() {
  state.history.push(capture());
  if (state.history.length > 300) state.history.shift();
  state.recordKept = false;
  state.redo = [];
}

function undo() {
  const h = state.history.pop();
  if (!h) { toast(tx('Rien à annuler')); return; }
  state.recordKept = false;
  sfx.undo();
  // Each history step matches the log entry its commit added.
  state.redo.push({ ...capture(), entry: state.log.pop() });
  restore(h);
  toast(tx('Annulé'));
}

function redo() {
  const h = state.redo.pop();
  if (!h) return;
  state.recordKept = false;
  sfx.redo();
  state.history.push(capture());
  restore(h);
  if (h.entry) state.log.push(h.entry);
  toast(tx('Rétabli'));
}

/* ---------- Statistics ---------- */

// Replays the log to rebuild each player's total after each of their turns.
function yamsProgress() {
  const cells = {};
  const series = Object.fromEntries(state.players.map((p) => [p.id, { turns: 0, points: [[0, 0]] }]));
  for (const e of state.log) {
    const s = series[e.pid];
    if (!s) continue;
    cells[e.pid] = cells[e.pid] || {};
    if (e.value == null) delete cells[e.pid][e.row];
    else cells[e.pid][e.row] = e.value;
    const t = totals(e.pid, cells).total;
    if (e.fill) { s.turns++; s.points.push([s.turns, t]); }
    else s.points[s.points.length - 1] = [s.turns, t];
  }
  return series;
}

function showStats() {
  const series = yamsProgress();

  const all = state.players.map((p) => ({ p, t: totals(p.id) }));
  const best = Math.max(...all.map((x) => x.t.total));
  const leaders = all.filter((x) => x.t.total === best).map((x) => x.p.name).join(tx(' et '));
  const done = state.players.every((p) => isComplete(p.id));
  const filled = (pid) => PLAY_ROWS.filter((r) => cell(pid, r.key) != null).length;
  const crossed = (pid) => PLAY_ROWS.filter((r) => cell(pid, r.key) === 0).length;
  const yams = (pid) => (cell(pid, 'yams') == null ? '—' : cell(pid, 'yams') > 0 ? '✓' : '✗');
  const lowerRows = PLAY_ROWS.filter((r) => !r.face);
  const made = (pid) => lowerRows.filter((r) => cell(pid, r.key) > 0).length;

  openStats({
    title: done ? tx('Fin de partie') : tx('Statistiques'),
    headline: tx('{0} {1} : {2} points', done ? '🏆' : '👑', leaders, fmt(best)),
    series: state.players.map((p) => ({ name: p.name, color: p.color, points: series[p.id].points })),
    chart: { xName: tx('tour'), xTitle: tx('Tour') },
    chartNote: state.log.length ? null : tx('La progression n’est enregistrée que pour les parties commencées après cette mise à jour.'),
    tables: [{
      title: tx('Résumé'),
      players: state.players,
      rows: [
        [tx('Total'), ...all.map((x) => fmt(x.t.total))],
        [tx('Haut'), ...all.map((x) => x.t.upper)],
        [`Bonus (${BONUS_THRESHOLD})`, ...all.map((x) => (x.t.bonus ? `+${x.t.bonus}` : x.t.upperDone ? '✗' : `−${BONUS_THRESHOLD - x.t.upper}`))],
        [tx('Bas'), ...all.map((x) => x.t.lower)],
        [tx('Combinaisons réussies'), ...all.map((x) => `${made(x.p.id)} / ${lowerRows.length}`)],
        [tx('Yams'), ...all.map((x) => yams(x.p.id))],
        [tx('Cases barrées'), ...all.map((x) => crossed(x.p.id))],
        [tx('Cases remplies'), ...all.map((x) => `${filled(x.p.id)} / ${PLAY_ROWS.length}`)],
      ],
    }],
    onNewGame: newGame,
  });
}

/* ---------- Actions ---------- */

function selectCell(pid, row) {
  if (editing) return;
  const same = state.sel && state.sel.pid === pid && state.sel.row === row;
  state.sel = same ? null : { pid, row };
  typed = '';
  pick = [];
  render();
}

function setTurn(pid) {
  if (editing || state.turnId === pid) return;
  sfx.key();
  state.turnId = pid;
  state.sel = null;
  save();
  render();
}

// Writes `value` (null clears the cell) into the selected cell.
function commit(value) {
  if (!state.sel) { toast(tx('Touche d’abord une case')); return; }
  const { pid, row } = state.sel;
  const wasEmpty = cell(pid, row) == null;
  const wasDone = state.players.every((p) => isComplete(p.id));
  snapshot();
  state.cells[pid] = state.cells[pid] || {};
  if (value == null) delete state.cells[pid][row];
  else state.cells[pid][row] = value;
  state.log.push({ pid, row, value, fill: wasEmpty && value != null });
  if (wasEmpty && value != null) {
    // A new box filled: that player's turn is over.
    state.turnId = nextId(pid);
    if (value === 0) sfx.zero(); else sfx.add();
  } else {
    sfx.set();
  }
  state.sel = null;
  typed = '';
  pick = [];

  if (!wasDone && state.players.every((p) => isComplete(p.id))) {
    const best = Math.max(...state.players.map((p) => totals(p.id).total));
    const winners = state.players.filter((p) => totals(p.id).total === best).map((p) => p.name);
    sfx.win();
    toast(tx('🏆 {0} : {1}', winners.join(tx(' et ')), fmt(best)), 4000);
    setTimeout(showStats, 900);
  }
  save();
  render();
}

function addPlayer(r, focus) {
  if (gameOver()) state.recordKept = true;
  state.players.push({ id: r.id, name: r.name, color: r.color });
  ensureIds();
  save();
  render();
  if (focus) focusName(r.id);
}

function removePlayer(id) {
  if (gameOver()) state.recordKept = true;
  if (state.turnId === id && state.players.length > 1) state.turnId = nextId(id);
  state.players.splice(indexOf(id), 1);
  delete state.cells[id];
  ensureIds();
  save();
  render();
}

function newGame() {
  if (!confirm(tx('Effacer toutes les feuilles de score ?'))) return;
  state.cells = {};
  state.gameId = gameUid();
  state.recordKept = false;
  state.log = [];
  state.history = [];
  state.redo = [];
  state.sel = null;
  state.turnId = state.players[0]?.id ?? null;
  save();
  render();
  toast(tx('Nouvelle partie'));
}

function setEditing(on) {
  editing = on;
  leaveEditor();
  state.sel = null;
  if (!on) {
    for (const p of state.players) p.name = p.name.trim() || tx('Joueur');
    save();
  }
  render();
}

/* ---------- Rendering ---------- */

const gridEl = $('#grid');
const listEl = $('#players');

function render() {
  document.body.classList.toggle('editing', editing);
  $('#playPanel').hidden = editing;
  $('#editPanel').hidden = !editing;
  gridEl.hidden = editing;
  listEl.hidden = !editing;
  $('#editBtn').textContent = editing ? tx('Terminé') : tx('Joueurs');
  if (editing) {
    renderPlayerEditor(listEl, state.players, {
      onChange: save, onRemove: removePlayer, rerender: render,
      removeText: (p) => (notStarted() || gameOver() ? null : tx('Retirer {0} de cette partie ? Sa feuille sera effacée.', p.name)),
    });
    renderRosterPicker($('#rosterPicker'), state.players, (r) => addPlayer(r), () => addPlayer(newRosterPlayer(), true), () => {
      const g = newGuest();
      if (g) addPlayer(g);
    });
  }
  else renderGrid();
  renderEntry();
}

function renderGrid() {
  gridEl.textContent = '';
  if (!state.players.length) {
    const d = document.createElement('div');
    d.className = 'empty';
    d.textContent = tx('Personne pour l’instant : touche « Joueurs » pour commencer.');
    gridEl.append(d);
    return;
  }
  const all = Object.fromEntries(state.players.map((p) => [p.id, totals(p.id)]));
  const best = Math.max(...state.players.map((p) => all[p.id].total));

  const table = document.createElement('table');
  table.className = 'sheet';
  const head = table.createTHead().insertRow();
  head.append(document.createElement('th'));
  for (const p of state.players) {
    const th = document.createElement('th');
    th.className = 'pcol' + (p.id === state.turnId ? ' turn' : '');
    th.style.setProperty('--pc', p.color);
    th.textContent = (best > 0 && all[p.id].total === best ? '👑 ' : '') + p.name;
    th.addEventListener('click', () => setTurn(p.id));
    head.append(th);
  }

  const body = table.createTBody();
  let stripe = 0; // zebra striping, restarted after each total
  for (const r of ROWS) {
    const tr = body.insertRow();
    tr.className = r.calc ? 'calc' : '';
    if (r.calc) stripe = 0;
    else if (stripe++ % 2) tr.classList.add('alt');
    if (r.key === 'total') tr.classList.add('grand');
    if (r.key === 'brelan' || r.key === 'upper') tr.classList.add('sep');
    const label = document.createElement('th');
    if (r.die) {
      const die = document.createElement('span');
      die.className = 'die';
      die.textContent = r.die;
      label.append(die, ' ');
    }
    label.append(r.label);
    tr.append(label);
    for (const p of state.players) {
      const td = tr.insertCell();
      td.style.setProperty('--pc', p.color);
      if (p.id === state.turnId) td.classList.add('turn');
      const t = all[p.id];
      if (r.calc) {
        if (r.key === 'bonus') {
          if (t.bonus) td.textContent = t.bonus;
          else if (t.upperDone) td.textContent = '0';
          else { td.textContent = `−${BONUS_THRESHOLD - t.upper}`; td.classList.add('hint'); }
        } else {
          td.textContent = fmt(t[r.key]);
        }
        continue;
      }
      const v = cell(p.id, r.key);
      const selected = state.sel && state.sel.pid === p.id && state.sel.row === r.key;
      td.className += ' box' + (v === 0 ? ' crossed' : '') + (selected ? ' selected' : '');
      td.textContent = selected && typed ? typed : v == null ? '' : v === 0 ? '✗' : v;
      td.addEventListener('click', () => selectCell(p.id, r.key));
    }
  }
  gridEl.append(table);

  const sel = gridEl.querySelector('td.selected') || gridEl.querySelector('th.turn');
  if (sel) sel.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

// Every way to score the row: { main, sub, value }.
function quickValues(r) {
  if (r.face) {
    // How many dice show the face.
    return [1, 2, 3, 4, 5].map((n) => ({ main: nb(n, 'dé'), sub: `= ${n * r.face}`, value: n * r.face }));
  }
  if (r.fixed) return [{ main: String(r.fixed), value: r.fixed }];
  return [];
}

// Brelan / carré: the combination counts `combo` times, plus the other dice.
const comboLevels = (r) => 1 + 5 - r.combo;
const comboDone = (r) => pick.filter(Boolean).length === comboLevels(r);
const comboValue = (r) => r.combo * pick[0] + pick.slice(1).reduce((t, v) => t + v, 0);

function pickFace(level, face) {
  sfx.key();
  pick[level] = pick[level] === face ? undefined : face;
  render();
}

function renderCombo(box, r) {
  box.className = 'combo-pad';
  for (let level = 0; level < comboLevels(r); level++) {
    const row = document.createElement('div');
    row.className = 'combo-row';
    row.append(Object.assign(document.createElement('span'), {
      className: 'combo-label',
      textContent: level === 0 ? tx('{0} de', r.label) : tx('Autre dé'),
    }));
    FACES.forEach((glyph, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'combo-die' + (pick[level] === i + 1 ? ' on' : '') + (level === 0 ? ' main' : '');
      b.textContent = glyph;
      b.setAttribute('aria-label', tx('{0} : {1}', level === 0 ? r.label : tx('Autre dé'), i + 1));
      b.addEventListener('click', () => pickFace(level, i + 1));
      row.append(b);
    });
    box.append(row);
  }
  const ok = document.createElement('button');
  ok.type = 'button';
  ok.className = 'wide-btn primary combo-ok';
  ok.disabled = !comboDone(r);
  ok.textContent = comboDone(r) ? tx('Valider · {0} pts', comboValue(r)) : tx('Choisis les dés');
  ok.addEventListener('click', () => { if (comboDone(r)) commit(comboValue(r)); });
  box.append(ok);
}

function comboText(r) {
  const parts = [pick[0] ? `${r.combo}×${pick[0]}` : `${r.combo}×?`];
  for (let i = 1; i < comboLevels(r); i++) parts.push(pick[i] ?? '?');
  return parts.join(' + ') + (comboDone(r) ? ` = ${comboValue(r)}` : '');
}

function typeKey(k) {
  const r = state.sel && rowByKey(state.sel.row);
  if (!r || !r.typed) return;
  if (k === 'ok') {
    const n = parseInt(typed, 10);
    if (typed === '') { toast(tx('Tape le total des dés')); return; }
    if (n < r.typed.min || n > r.typed.max) { toast(tx('Entre {0} et {1}', r.typed.min, r.typed.max)); return; }
    commit(n);
    return;
  }
  sfx.key();
  if (k === 'back') typed = typed.slice(0, -1);
  else if (typed.length < 2) typed = (typed + k).replace(/^0+/, '');
  render();
}

function askValue() {
  const v = prompt(tx('Nombre de points :'));
  if (v == null || v.trim() === '') return;
  const n = parseInt(v, 10);
  if (Number.isNaN(n) || n < 0) { toast(tx('Valeur invalide')); return; }
  commit(n);
}

function renderEntry() {
  const quick = $('#quick');
  const actions = $('#quickActions');
  quick.textContent = '';
  actions.textContent = '';
  $('#redoBtn').hidden = !state.redo.length;
  $('#undoBtn').hidden = !state.history.length;
  $('#playPanel').classList.toggle('choosing', !!state.sel);

  if (!state.players.length) {
    $('#entryDot').style.background = '';
    $('#entryName').textContent = '';
    $('#entryCalc').textContent = tx('Ajoute des joueurs');
    return;
  }
  $('#endStatsBtn').hidden = true;
  if (!state.sel) {
    const p = byId(state.turnId);
    if (state.players.every((pl) => isComplete(pl.id))) {
      const best = Math.max(...state.players.map((pl) => totals(pl.id).total));
      const winners = state.players.filter((pl) => totals(pl.id).total === best);
      $('#entryDot').style.background = winners[0].color;
      $('#entryName').textContent = tx('Partie terminée');
      $('#endStatsBtn').hidden = false;
      $('#entryCalc').textContent = tx('🏆 {0} : {1}', winners.map((w) => w.name).join(tx(' et ')), fmt(best));
      return;
    }
    $('#entryDot').style.background = p.color;
    $('#entryName').textContent = tx('Au tour de {0}', p.name);
    $('#entryCalc').textContent = tx('Touche une case');
    return;
  }

  const p = byId(state.sel.pid);
  const r = rowByKey(state.sel.row);
  const current = cell(p.id, r.key);
  $('#entryDot').style.background = p.color;
  $('#entryName').textContent = `${p.name} · ${r.label}${r.hint ? ` (${r.hint})` : ''}`;
  $('#entryCalc').textContent = r.combo && pick.some(Boolean) ? comboText(r)
    : typed ? `${typed} pts`
    : current == null ? (r.typed ? tx('Tape le total') : tx('Choisis les points'))
    : tx('Actuel : {0}', current === 0 ? '✗' : current);

  const chip = (box, text, onClick, cls = '') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip ' + cls;
    b.textContent = text;
    b.addEventListener('click', onClick);
    box.append(b);
  };
  chip(actions, tx('✗ Barrer'), () => commit(0), 'cross' + (current === 0 ? ' on' : ''));
  if (!r.typed) chip(actions, tx('Autre…'), askValue, 'clear');
  if (current != null) chip(actions, tx('Vider'), () => commit(null), 'clear');
  chip(actions, tx('Fermer'), () => { state.sel = null; pick = []; render(); }, 'clear');
  if (r.typed) {
    quick.className = 'keypad yams-pad';
    for (const k of [...keypadRows().flat(), 'back', '0', 'ok']) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = k === 'back' ? '⌫' : k === 'ok' ? '✓' : k;
      if (k === 'back') { b.className = 'fn'; b.setAttribute('aria-label', tx('Effacer')); }
      if (k === 'ok') { b.className = 'ok'; b.setAttribute('aria-label', tx('Valider')); }
      b.addEventListener('click', () => typeKey(k));
      quick.append(b);
    }
    return;
  }
  if (r.combo) { renderCombo(quick, r); return; }
  quick.className = 'quick-values' + (r.face ? ' wide' : '');
  for (const q of quickValues(r)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (q.sub ? ' two-line' : '') + (q.value === current ? ' on' : '');
    b.append(Object.assign(document.createElement('span'), { className: q.die ? 'chip-die' : 'chip-main', textContent: q.main }));
    if (q.sub) b.append(Object.assign(document.createElement('span'), { className: 'chip-sub', textContent: q.sub }));
    b.addEventListener('click', () => commit(q.value));
    quick.append(b);
  }
}

/* ---------- Wiring ---------- */

$('#undoBtn').addEventListener('click', () => { undo(); save(); render(); });
$('#redoBtn').addEventListener('click', () => { redo(); save(); render(); });
$('#editBtn').addEventListener('click', () => setEditing(!editing));
$('#doneBtn').addEventListener('click', () => setEditing(false));
$('#newGameBtn').addEventListener('click', newGame);
$('#statsBtn').addEventListener('click', showStats);
$('#endStatsBtn').addEventListener('click', showStats);

document.addEventListener('keydown', (e) => {
  if (editing || e.target.tagName === 'INPUT') return;
  if (/^[0-9]$/.test(e.key)) typeKey(e.key);
  else if (e.key === 'Backspace') typeKey('back');
  else if (e.key === 'Enter') typeKey('ok');
  else if (e.key === 'Escape') { state.sel = null; typed = ''; render(); }
  else if ((e.ctrlKey || e.metaKey) && e.key === 'z') { undo(); save(); render(); }
  else return;
  e.preventDefault();
});

ensureIds();
render();
initChrome();
