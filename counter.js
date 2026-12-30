'use strict';

/* Running-total score sheet (dix-mille, fléchettes). Configured by window.GAME:
   storageKey, ranks (live standing shown on each player), target (winning score), targetChoices (optional list the
   players can pick from), defaultName, maxDigits, countdown.
   With rolls, the players may choose to enter a turn roll by roll (see below).
   With minTurn ({ low, from, high }), a turn scoring less than `low` (`high`
   once the player has `from` points) cannot be banked. With winnersStop, a
   player who has reached the target does not play again.
   With countdown, `target` is the starting score and each volley is taken
   off it: the first to land exactly on 0 wins, going below 0 is a bust. */

const GAME = {
  storageKey: 'dix-mille-state-v1',
  target: 10000,
  targetChoices: null,
  defaultName: 'Joueur',
  maxDigits: 6,
  countdown: false,
  maxVolley: 180,
  ranks: false,
  rolls: false,
  minTurn: null,
  winnersStop: false,
  ...window.GAME,
};
const CD = GAME.countdown;

/* Entry of a turn: its total in one go (default), or roll by roll: each roll
   is added to the turn, then ✓ banks their sum and ✗ scores 0. */
const ROLLS_KEY = 'dix-mille-rolls';
let rollsOn = false;
try { rollsOn = GAME.rolls && localStorage.getItem(ROLLS_KEY) === '1'; } catch (e) { /* ignore */ }

function setRollsOn(on) {
  rollsOn = on;
  try {
    if (on) localStorage.setItem(ROLLS_KEY, '1');
    else localStorage.removeItem(ROLLS_KEY);
  } catch (e) { /* ignore */ }
}

/* ---------- State ---------- */

function defaultState() {
  const players = defaultRosterPlayers().map((r) => ({
    id: r.id, name: r.name, color: r.color, score: CD ? GAME.target : 0, last: null,
  }));
  return {
    gameId: gameUid(),     // identifies the game in the global history
    finished: false,   // dix-mille: the game has ended (🏁 Fin, or last turns at 0)
    recordKept: false, // players changed after the end: the recorded game stays as it was played
    players,
    turnId: players[0].id,     // whose turn it is in the normal rotation
    selectedId: players[0].id, // player whose value is being typed
    mode: 'add',               // 'add' = ajouter au score, 'set' = corriger le score
    input: '',
    negative: false,
    rolls: {},                 // rolls of the turns under way, by player id
    target: GAME.target,
    history: [],
    redo: [],
    log: [],          // one entry per validation: { pid, v, kind: 'add' | 'set' }
  };
}

function loadState() {
  let s = loadJSON(GAME.storageKey);
  if (!s || !Array.isArray(s.players)) return defaultState();
  s = linkToRoster(s, (st) => st.players);
  return { ...defaultState(), ...s, input: '', negative: false, mode: 'add' };
}

let state = loadState();
let editing = false;

const target = () => (GAME.targetChoices ? state.target : GAME.target);
const startScore = () => (CD ? target() : 0);
const hasWon = (p) => (CD ? p.score === 0 : p.score >= target());
// Best score so far: the highest one, or the lowest remaining in countdown.
const leadScore = () => (CD ? Math.min(...state.players.map((p) => p.score)) : Math.max(...state.players.map((p) => p.score)));

// Live standing: players level on points share the same place (1, 1, 3).
const rankOf = (p) => 1 + state.players.filter((o) => (CD ? o.score < p.score : o.score > p.score)).length;

function save() {
  const { input, negative, ...rest } = state;
  saveJSON(GAME.storageKey, rest);
  pushToRoster(state.players);
  syncRecord();
}

// Keeps the global history in step: a finished game is recorded (and
// updated if corrected afterwards), an unfinished one is removed.
const isDone = () => (CD ? state.players.some((p) => p.score === 0) : state.finished);
function syncRecord() {
  if (state.recordKept) return;
  const done = isDone();
  if (!done || !state.players.length) { unrecordGame(state.gameId); return; }
  const prog = progress();
  const lead = leadScore();
  recordGame({
    gameId: state.gameId,
    game: GAME.game,
    lowWins: CD,
    target: target(),
    players: state.players.map((p) => ({
      id: p.id, name: p.name, color: p.color, score: p.score,
      turns: prog[p.id].pts.length, pts: prog[p.id].pts,
      ...(prog[p.id].dry ? { dry: prog[p.id].dry } : {}),
    })),
    winners: state.players.filter((p) => p.score === lead).map((p) => p.id),
  });
}

/* Each player's score after each of their turns (kept with the finished game
   to show its statistics again later) and their longest run of turns
   scoring nothing (a 0, or a bust at darts). */
function progress() {
  const out = Object.fromEntries(state.players.map((p) => [p.id, { pts: [], run: 0, dry: 0, score: startScore() }]));
  for (const e of state.log) {
    const s = out[e.pid];
    if (!s) continue;
    if (e.kind === 'set') {
      s.score = e.v;
      if (s.pts.length) s.pts[s.pts.length - 1] = e.v;
      continue;
    }
    if (CD) { if (!e.bust) s.score -= e.v; } else s.score += e.v;
    s.pts.push(s.score);
    s.run = e.bust || e.v === 0 ? s.run + 1 : 0;
    s.dry = Math.max(s.dry, s.run);
  }
  return out;
}

// Players come and go without a warning before the first turn and after the end.
const gameOver = () => state.recordKept || isDone();
const notStarted = () => !state.log.length && state.players.every((p) => p.score === startScore());

const byId = (id) => state.players.find((p) => p.id === id);
const rollsOf = (id) => state.rolls[id] || [];
const sum = (list) => list.reduce((a, b) => a + b, 0);
// The keypad is entering rolls (not a turn total, nor a corrected score).
const rolling = () => rollsOn && state.mode === 'add';
const indexOf = (id) => state.players.findIndex((p) => p.id === id);

function ensureIds() {
  if (!state.players.length) { state.turnId = state.selectedId = null; return; }
  if (!byId(state.turnId)) state.turnId = state.players[0].id;
  if (stopped(byId(state.turnId))) state.turnId = nextId(state.turnId);
  const sel = byId(state.selectedId);
  if (!sel || (state.mode === 'add' && stopped(sel))) state.selectedId = state.turnId;
}

// Has reached the target and does not play again.
const stopped = (p) => GAME.winnersStop && hasWon(p);

// Next player still playing (simply the next one when nobody is).
function nextId(id) {
  const n = state.players.length;
  const i = indexOf(id);
  for (let k = 1; k <= n; k++) {
    const p = state.players[(i + k) % n];
    if (!stopped(p)) return p.id;
  }
  return state.players[(i + 1) % n].id;
}

/* Why the player cannot bank a turn of `v` points, or null. A missed turn (0)
   always can, and so can a negative one, typed with ± to take points back. */
function turnProblem(p, v) {
  if (stopped(p)) return tx('Tout le monde est à {0} : touche 🏁 Fin', fmt(target()));
  if (!GAME.minTurn || v <= 0) return null;
  const { low, from, high } = GAME.minTurn;
  const min = p.score >= from ? high : low;
  if (v >= min) return null;
  return p.score > 0 ? tx('{0} points minimum pour valider', fmt(min)) : tx('{0} points minimum pour entrer', fmt(min));
}

function capture() {
  return {
    scores: state.players.map((p) => [p.id, p.score, p.last]),
    turnId: state.turnId,
    rolls: structuredClone(state.rolls),
  };
}

function restore(h) {
  for (const [id, score, last] of h.scores) {
    const p = byId(id);
    if (p) { p.score = score; p.last = last; }
  }
  state.turnId = h.turnId;
  state.rolls = h.rolls || {};
  ensureIds();
  state.selectedId = state.turnId;
  state.mode = 'add';
  clearInput();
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
  // Each history step matches the log entry its validation added.
  state.redo.push({ ...capture(), entry: state.log.pop() });
  if (state.redo.at(-1).entry?.end) state.finished = false; // that turn had ended the game
  restore(h);
  toast(tx('Annulé'));
}

function redo() {
  const h = state.redo.pop();
  if (!h) return;
  state.recordKept = false;
  state.history.push(capture());
  restore(h);
  if (h.entry) state.log.push(h.entry);
  if (h.entry?.end) state.finished = true;
  toast(tx('Rétabli'));
}

function clearInput() { state.input = ''; state.negative = false; }

function inputValue() {
  const v = parseInt(state.input || '0', 10);
  return state.negative ? -v : v;
}

/* ---------- Actions ---------- */

function press(k) {
  if (editing || !state.players.length) return;
  switch (k) {
    case 'back':
      sfx.key();
      if (state.input) state.input = state.input.slice(0, -1);
      else if (rolling()) dropRoll();
      else state.negative = false;
      break;
    case 'sign':
      sfx.key();
      state.negative = !state.negative;
      break;
    case 'roll':
      addRoll();
      break;
    case 'made':
    case 'miss':
      endTurn(k === 'made');
      break;
    case 'undo':
      if (rolling() && dropRoll()) { sfx.undo(); clearInput(); toast(tx('Lancer annulé')); break; }
      if (state.history.length) sfx.undo();
      undo();
      break;
    case 'ok':
      validate();
      break;
    default:
      if (/^\d+$/.test(k)) {
        sfx.key();
        let s = state.input + k;
        s = s.replace(/^0+(?=\d)/, '');
        if (s.length <= GAME.maxDigits) state.input = s;
      }
  }
  save();
  render();
}

// Moves the points being typed, if any, to the rolls of the turn.
function takeRoll() {
  const v = inputValue();
  if (!v) return false;
  state.rolls[state.selectedId] = [...rollsOf(state.selectedId), v];
  clearInput();
  return true;
}

function addRoll() {
  if (!rolling()) return;
  if (!takeRoll()) { clearInput(); toast(tx('Tape les points du lancer')); return; }
  state.redo = [];
  sfx.set();
}

// Removes the last roll of the turn; false if there was none.
function dropRoll() {
  const list = rollsOf(state.selectedId);
  if (!list.length) return false;
  if (list.length > 1) state.rolls[state.selectedId] = list.slice(0, -1);
  else delete state.rolls[state.selectedId];
  return true;
}

// The player stops and banks the turn (made), or loses all of it. The rolls
// are part of the snapshot: undoing brings them back, to choose again.
function endTurn(made) {
  const p = byId(state.selectedId);
  if (!p || !rolling()) return;
  const total = sum(rollsOf(p.id)) + inputValue();
  if (alreadyOver(p, made ? total : 0)) return;
  if (made && !total) { clearInput(); toast(tx('Tape les points du lancer, ou ✗ Raté')); return; }
  const problem = turnProblem(p, made ? total : 0);
  if (problem) { toast(problem, 2200); return; }
  takeRoll();
  scoreTurn(p, made ? total : 0);
  if (!made && total) toast(tx('{0} perd {1} points', p.name, fmt(total)));
  clearInput();
  scrollToSelected = true;
}

// Records a turn (dix-mille) and moves on to the next player.
function scoreTurn(p, v) {
  snapshot();
  delete state.rolls[p.id];
  const before = p.score;
  p.score += v;
  p.last = v;
  state.log.push({ pid: p.id, v, kind: 'add' });
  if (before < target() && p.score >= target()) { sfx.win(); toast(tx('{0} atteint {1} !', p.name, fmt(target())), 2500); }
  else if (v === 0) sfx.zero();
  else sfx.add();
  state.turnId = nextId(p.id);
  state.selectedId = state.turnId;
  if (!state.finished && lastTurnsPlayed()) {
    state.finished = true;
    state.log.at(-1).end = true; // undoing this turn reopens the game
    statsSoon();
  }
}

/* Dix-mille ends by itself once someone has reached the target and every
   player still playing has scored 0 since (or nobody is left to play). A
   player who scores keeps the game open: the hand may be carried on. */
function lastTurnsPlayed() {
  if (!GAME.winnersStop || !targetReached()) return false;
  const score = {};
  const missed = new Set(); // players whose latest turn since then is a 0
  for (const e of state.log) {
    const before = score[e.pid] || 0;
    score[e.pid] = e.kind === 'set' ? e.v : before + e.v;
    if (before < target() && score[e.pid] >= target()) missed.clear();
    else if (e.kind === 'add' && e.v === 0) missed.add(e.pid);
    else if (e.kind === 'add') missed.delete(e.pid);
  }
  return state.players.every((p) => stopped(p) || missed.has(p.id));
}

// The game has ended: one more 0 is not a turn, it shows the end again.
function alreadyOver(p, v) {
  if (!state.finished || !lastTurnsPlayed() || (v !== 0 && !stopped(p))) return false;
  clearInput();
  statsSoon(0);
  return true;
}

let statsTimer = 0;
function statsSoon(delay = 900) {
  clearTimeout(statsTimer);
  statsTimer = setTimeout(() => { if (state.finished) showStats(); }, delay);
}

function validate() {
  const p = byId(state.selectedId);
  if (!p) return;
  if (state.mode === 'set') {
    if (state.input === '') { toast(tx('Tape le nouveau score')); return; }
    snapshot();
    p.score = inputValue();
    state.log.push({ pid: p.id, v: p.score, kind: 'set' });
    p.last = null;
    state.mode = 'add';
    sfx.set();
    ensureIds(); // the player whose turn it was may have reached the target
    state.selectedId = state.turnId;
    toast(tx('Score de {0} corrigé', p.name));
  } else if (CD) {
    const v = Math.abs(inputValue());
    if (v > GAME.maxVolley) { toast(tx('{0} maximum par volée', GAME.maxVolley)); return; }
    snapshot();
    const left = p.score - v;
    if (left < 0) {
      // Bust: the volley does not count.
      p.last = 'bust';
      state.log.push({ pid: p.id, v, kind: 'add', bust: true });
      sfx.zero();
      toast(tx('{0} dépasse : volée annulée', p.name));
    } else {
      p.score = left;
      p.last = -v;
      state.log.push({ pid: p.id, v, kind: 'add' });
      if (left === 0) {
        sfx.win();
        toast(tx('🎯 {0} termine pile à 0 !', p.name), 3000);
        setTimeout(showStats, 900);
      } else if (v === 0) sfx.zero();
      else sfx.add();
    }
    state.turnId = nextId(p.id);
    state.selectedId = state.turnId;
  } else {
    if (alreadyOver(p, inputValue())) return;
    const problem = turnProblem(p, inputValue());
    if (problem) { toast(problem, 2200); return; }
    scoreTurn(p, inputValue());
  }
  clearInput();
  scrollToSelected = true;
}

// The first to pass the target may hand their turn to the next player, who
// can carry on: the players can end the game themselves (🏁 Fin button) once
// someone has reached the target, or let the last turns end it.
const targetReached = () => state.players.some(hasWon);

/* ---------- Statistics ---------- */

function showStats() {
  if (CD) { showCountdownStats(); return; }
  const T = target();
  const prog = progress();
  const per = state.players.map((p) => ({ p, turns: 0, sum: 0, best: null, zeros: 0, reachedAt: null, score: 0, points: [[0, 0]], dry: prog[p.id].dry }));
  const byPid = Object.fromEntries(per.map((x) => [x.p.id, x]));
  for (const e of state.log) {
    const s = byPid[e.pid];
    if (!s) continue;
    if (e.kind === 'set') {
      s.score = e.v;
      s.points[s.points.length - 1] = [s.turns, e.v];
    } else {
      s.turns++;
      s.score += e.v;
      s.sum += e.v;
      s.best = Math.max(s.best ?? e.v, e.v);
      if (e.v === 0) s.zeros++;
      s.points.push([s.turns, s.score]);
    }
    if (s.reachedAt == null && s.score >= T) s.reachedAt = s.turns;
  }
  const rounds = Math.max(0, ...per.map((x) => x.turns));
  const best = Math.max(...state.players.map((p) => p.score));
  const leaders = state.players.filter((p) => p.score === best).map((p) => p.name).join(tx(' et '));
  const over = state.players.some((p) => p.score >= T);
  const dash = '—';
  openStats({
    title: over ? tx('Fin de partie') : tx('Statistiques'),
    headline: tx('{0} {1} : {2} points · {3}', over ? '🏆' : '👑', leaders, fmt(best), nb(rounds, 'tour')),
    series: per.map((x) => ({ name: x.p.name, color: x.p.color, points: x.points })),
    chart: { target: T, xName: tx('tour'), xTitle: tx('Tour') },
    chartNote: state.log.length ? null : tx('La progression n’est enregistrée que pour les parties commencées après cette mise à jour.'),
    tables: [{
      title: tx('Résumé'),
      players: state.players,
      rows: [
        [tx('Score'), ...state.players.map((p) => fmt(p.score))],
        [tx('Tours joués'), ...per.map((x) => x.turns)],
        [tx('Tour du {0}', fmt(T)), ...per.map((x) => x.reachedAt ?? dash)],
        [tx('Moyenne par tour'), ...per.map((x) => (x.turns ? fmt(Math.round(x.sum / x.turns)) : dash))],
        [tx('Meilleur tour'), ...per.map((x) => (x.best != null ? fmt(x.best) : dash))],
        [tx('Tours à 0'), ...per.map((x) => (x.turns ? tx('{0} ({1} %)', x.zeros, Math.round((100 * x.zeros) / x.turns)) : dash))],
        [tx('Plus longue série à 0'), ...per.map((x) => (x.turns ? nb(x.dry, 'tour') : dash))],
      ],
    }],
    onNewGame: newGame,
  });
}

function showCountdownStats() {
  const start = startScore();
  const per = state.players.map((p) => ({ p, turns: 0, sum: 0, scored: 0, best: null, busts: 0, tons: 0, doneAt: null, score: start, points: [[0, start]] }));
  const byPid = Object.fromEntries(per.map((x) => [x.p.id, x]));
  for (const e of state.log) {
    const s = byPid[e.pid];
    if (!s) continue;
    if (e.kind === 'set') {
      s.score = e.v;
      s.points[s.points.length - 1] = [s.turns, e.v];
      continue;
    }
    s.turns++;
    if (e.bust) s.busts++;
    else {
      s.score -= e.v;
      s.sum += e.v;
      s.scored++;
      s.best = Math.max(s.best ?? e.v, e.v);
      if (e.v >= 100) s.tons++;
    }
    s.points.push([s.turns, s.score]);
    if (s.doneAt == null && s.score === 0) s.doneAt = s.turns;
  }
  const winners = state.players.filter(hasWon);
  const lead = leadScore();
  const leaders = state.players.filter((p) => p.score === lead).map((p) => p.name).join(tx(' et '));
  const dash = '—';
  const doneAt = winners.length ? byPid[winners[0].id].doneAt : null;
  openStats({
    title: winners.length ? tx('Fin de partie') : tx('Statistiques'),
    headline: winners.length
      ? tx('🎯 {0} termine{1}', winners.map((w) => w.name).join(tx(' et ')), doneAt ? tx(' en {0}', nb(doneAt, 'volée')) : '')
      : tx('👑 {0} : plus que {1}', leaders, fmt(lead)),
    series: per.map((x) => ({ name: x.p.name, color: x.p.color, points: x.points })),
    chart: { xName: tx('volée'), xTitle: tx('Volée'), yName: tx('Score restant') },
    tables: [{
      title: tx('Résumé'),
      players: state.players,
      rows: [
        [tx('Reste'), ...state.players.map((p) => fmt(p.score))],
        [tx('Volées'), ...per.map((x) => x.turns)],
        [tx('Moyenne par volée'), ...per.map((x) => (x.scored ? Math.round(x.sum / x.scored) : dash))],
        [tx('Meilleure volée'), ...per.map((x) => x.best ?? dash)],
        [tx('Volées de 100 et plus'), ...per.map((x) => x.tons)],
        [tx('Volées dépassées'), ...per.map((x) => x.busts)],
      ],
    }],
    onNewGame: newGame,
  });
}

function selectPlayer(id, mode) {
  if (mode === 'add' && stopped(byId(id))) {
    toast(tx('{0} est à {1} et ne rejoue pas', byId(id).name, fmt(target())), 2200);
    return;
  }
  if (state.selectedId !== id || state.mode !== mode) clearInput();
  state.selectedId = id;
  state.mode = mode;
  if (mode === 'add') state.turnId = id;
  save();
  render();
}

function toggleMode() {
  if (!state.selectedId) return;
  if (state.mode === 'set') {
    state.mode = 'add';
    state.selectedId = state.turnId;
  } else {
    state.mode = 'set';
  }
  clearInput();
  save();
  render();
}

function addPlayer(r, focus) {
  if (gameOver()) state.recordKept = true;
  state.players.push({ id: r.id, name: r.name, color: r.color, score: startScore(), last: null });
  ensureIds();
  save();
  render();
  if (focus) focusName(r.id);
}

function removePlayer(id) {
  if (gameOver()) state.recordKept = true;
  if (state.turnId === id && state.players.length > 1) state.turnId = nextId(id);
  state.players.splice(indexOf(id), 1);
  delete state.rolls[id];
  ensureIds();
  state.selectedId = state.turnId;
  save();
  render();
}

function newGame() {
  if (!confirm(CD ? tx('Remettre tout le monde à {0} ?', startScore()) : tx('Remettre tous les scores à 0 ?'))) return;
  for (const p of state.players) { p.score = startScore(); p.last = null; }
  state.gameId = gameUid();
  state.recordKept = false;
  state.finished = false;
  state.history = [];
  state.redo = [];
  state.log = [];
  state.rolls = {};
  state.turnId = state.selectedId = state.players[0]?.id ?? null;
  state.mode = 'add';
  clearInput();
  save();
  render();
  toast(tx('Nouvelle partie'));
}

function setEditing(on) {
  editing = on;
  leaveEditor();
  if (!on) {
    for (const p of state.players) p.name = p.name.trim() || tx(GAME.defaultName);
    state.mode = 'add';
    state.selectedId = state.turnId;
    clearInput();
    save();
  }
  render();
}

/* ---------- Rendering ---------- */

const listEl = $('#players');
const editLabel = $('#editBtn').textContent;
let scrollToSelected = true;

function render() {
  document.body.classList.toggle('editing', editing);
  $('#playPanel').hidden = editing;
  $('#editPanel').hidden = !editing;
  $('#editBtn').textContent = editing ? tx('Terminé') : editLabel;
  if (editing) {
    renderPlayerEditor(listEl, state.players, {
      onChange: save, onRemove: removePlayer, rerender: render,
      removeText: (p) => (notStarted() || gameOver() ? null : tx('Retirer {0} de cette partie ?', p.name)),
    });
    renderRosterPicker($('#rosterPicker'), state.players, (r) => addPlayer(r), () => addPlayer(newRosterPlayer(), true), () => {
      const g = newGuest();
      if (g) addPlayer(g);
    });
    renderTargetChoices();
    renderRollsChoice();
  } else {
    renderList();
  }
  renderEntry();
}

function renderTargetChoices() {
  const box = $('#targetChoices');
  if (!box || !GAME.targetChoices) return;
  box.textContent = '';
  for (const t of GAME.targetChoices) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (t === state.target ? ' on' : '');
    b.textContent = fmt(t);
    b.addEventListener('click', () => {
      state.target = t;
      // Countdown: a game not started yet begins from the new score.
      if (CD && !state.log.length) for (const p of state.players) p.score = t;
      save();
      renderTargetChoices();
    });
    box.append(b);
  }
}

function renderRollsChoice() {
  const box = $('#rollsChoice');
  if (!box) return;
  box.textContent = '';
  for (const [on, label] of [[false, tx('Total du tour')], [true, tx('Lancer par lancer')]]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (rollsOn === on ? ' on' : '');
    b.textContent = label;
    b.addEventListener('click', () => { setRollsOn(on); renderRollsChoice(); });
    box.append(b);
  }
}

function renderList() {
  listEl.textContent = '';
  if (!state.players.length) {
    const d = document.createElement('div');
    d.className = 'empty';
    d.textContent = tx('Personne pour l’instant : touche « {0} » pour commencer.', editLabel);
    listEl.append(d);
    return;
  }
  const best = leadScore();
  const someonePlayed = CD ? state.log.length > 0 : best > 0;
  for (const p of state.players) {
    const row = document.createElement('div');
    row.className = 'player';
    row.dataset.id = p.id;
    row.style.setProperty('--pc', p.color);
    row.append(makeHandle(row, listEl, (ids) => { sortByIds(state.players, ids); save(); render(); }));

    const selected = p.id === state.selectedId;
    row.classList.toggle('selected', selected);
    row.classList.toggle('turn', p.id === state.turnId);
    row.classList.toggle('setting', selected && state.mode === 'set');

    const dot = document.createElement('span');
    dot.className = 'dot';
    if (GAME.ranks) {
      dot.classList.add('rank');
      if (someonePlayed) {
        const r = rankOf(p);
        const sup = document.createElement('sup');
        sup.textContent = ordinalMark(r);
        dot.append(String(r), sup);
        dot.style.color = inkOn(p.color);
      }
    }
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = (p.score === best && someonePlayed ? '👑 ' : '') + p.name;

    const score = document.createElement('div');
    score.className = 'score' + (hasWon(p) ? ' win' : '');
    const total = document.createElement('span');
    total.className = 'total';
    total.textContent = fmt(p.score);
    const last = document.createElement('span');
    last.className = 'last';
    last.textContent = p.last == null ? ' ' : p.last === 'bust' ? tx('dépassé') : (p.last >= 0 ? '+' : '−') + fmt(Math.abs(p.last));
    score.append(total, last);
    score.addEventListener('click', (e) => { e.stopPropagation(); selectPlayer(p.id, 'set'); });

    const box = document.createElement('div');
    box.className = 'add-box';
    if (selected) {
      box.classList.add('caret');
      const digits = state.input ? fmt(parseInt(state.input, 10)) : '';
      if (state.mode === 'set') box.textContent = '= ' + (state.negative ? '−' : '') + digits;
      else box.textContent = (CD || state.negative ? '− ' : '+ ') + digits;
    } else {
      const pending = rollsOn ? sum(rollsOf(p.id)) : 0;
      box.textContent = pending ? `+ ${fmt(pending)}` : '+';
    }

    row.append(dot, name, score, box);
    row.addEventListener('click', () => selectPlayer(p.id, 'add'));
    listEl.append(row);
  }

  if (scrollToSelected) {
    scrollToSelected = false;
    const sel = listEl.querySelector('.player.selected');
    if (sel) sel.scrollIntoView({ block: 'nearest' });
  }
}

// Keys and line of the roll by roll entry: ± gives way to +, and Valider to
// ✗ Raté / ✓ Fait, so that the keypad keeps its shape and height.
function renderRolls(p) {
  if (!GAME.rolls) return;
  const on = rolling();
  for (const k of ['sign', 'ok']) $(`#keypad [data-k="${k}"]`).hidden = on;
  for (const k of ['roll', 'miss', 'made']) $(`#keypad [data-k="${k}"]`).hidden = !on;
  $('#rollsLine').hidden = !on || !p;
  if (!on || !p) return;
  const typed = inputValue();
  const list = [...rollsOf(p.id), ...(typed ? [typed] : [])];
  const box = $('#rollsList');
  box.classList.toggle('hint', !list.length);
  box.textContent = list.length ? list.map(fmt).join(' + ') : tx('Points du lancer, puis + pour relancer');
  $('#rollsSum').textContent = list.length > 1 ? `= ${fmt(sum(list))}` : '';
  box.scrollLeft = box.scrollWidth; // the latest rolls stay in view
}

function renderEntry() {
  const p = byId(state.selectedId);
  renderRolls(p);
  const modeBtn = $('#modeBtn');
  modeBtn.classList.toggle('on', state.mode === 'set');
  $('#redoBtn').hidden = !state.redo.length;
  $('#endStatsBtn').hidden = !targetReached();
  $('#endStatsBtn').textContent = CD || state.finished ? '📊 Stats' : tx('🏁 Fin');
  modeBtn.textContent = state.mode === 'set' ? tx('Retour') : tx('Corriger');
  if (!p) {
    $('#entryDot').style.background = '';
    $('#entryName').textContent = '';
    $('#entryCalc').textContent = tx('Ajoute des joueurs');
    return;
  }
  $('#entryDot').style.background = p.color;
  const v = inputValue() + (rolling() ? sum(rollsOf(p.id)) : 0);
  if (state.mode === 'set') {
    $('#entryName').textContent = tx('Corriger le score de {0}', p.name);
    $('#entryCalc').textContent = `${fmt(p.score)} → ${state.input === '' ? '…' : fmt(v)}`;
  } else {
    $('#entryName').textContent = p.name;
    if (CD) {
      const left = p.score - Math.abs(v);
      $('#entryCalc').textContent = `${fmt(p.score)} − ${fmt(Math.abs(v))} = ${left < 0 ? tx('dépassé') : fmt(left)}`;
      return;
    }
    const sign = v < 0 || state.negative ? '−' : '+';
    $('#entryCalc').textContent = `${fmt(p.score)} ${sign} ${fmt(Math.abs(v))} = ${fmt(p.score + v)}`;
  }
}

/* ---------- Wiring ---------- */

$('#keypad').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-k]');
  if (b) press(b.dataset.k);
});

$('#modeBtn').addEventListener('click', toggleMode);
$('#redoBtn').addEventListener('click', () => {
  if (!state.redo.length) return;
  sfx.redo();
  redo();
  save();
  render();
});
$('#editBtn').addEventListener('click', () => setEditing(!editing));
$('#doneBtn').addEventListener('click', () => setEditing(false));
$('#newGameBtn').addEventListener('click', newGame);
$('#statsBtn').addEventListener('click', showStats);
$('#endStatsBtn').addEventListener('click', () => {
  // Dix-mille: the players decide when the game is over.
  if (!CD && !state.finished) { state.finished = true; save(); render(); }
  showStats();
});

// Physical keyboard support (handy on desktop).
document.addEventListener('keydown', (e) => {
  if (editing || e.target.tagName === 'INPUT') return;
  if (/^[0-9]$/.test(e.key)) press(e.key);
  else if (e.key === 'Backspace') press('back');
  else if (e.key === 'Enter') press(rolling() ? 'made' : 'ok');
  else if (e.key === '-') press(rolling() ? 'miss' : 'sign');
  else if (e.key === '+' && rolling()) press('roll');
  else if ((e.ctrlKey || e.metaKey) && e.key === 'z') press('undo');
  else return;
  e.preventDefault();
});

ensureIds();
render();
initChrome();
