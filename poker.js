'use strict';

/* Poker bank: chips all worth the same, the app only keeps the accounts.
   Each player buys chips from the bank (cave, then recaves), bets them into
   the pot, and the pot goes to the winner(s) of the hand. At the end, each
   one's balance is their stack minus what they bought, and the bank says
   who pays whom. No cards, no rules: the players decide. */

const STORAGE_KEY = 'poker-state-v1';
const BUYIN_CHOICES = [10, 20, 25, 50, 100, 200];
// Value of one chip in cents (0 = chips only).
const VALUE_CHOICES = [0, 1, 5, 10, 50, 100];
const MAX_DIGITS = 5;
// Small and big blinds posted at the start of each hand ([0, 0] = none).
const BLIND_CHOICES = [[0, 0], [1, 2], [2, 4], [5, 10], [10, 20]];

/* ---------- State ---------- */

const newSeat = (r, buyin) => ({ id: r.id, name: r.name, color: r.color, stack: buyin, bought: buyin, rebuys: 0, bet: 0, folded: false, last: null });

function defaultState() {
  const buyin = 50;
  const players = defaultRosterPlayers().map((r) => newSeat(r, buyin));
  return {
    gameId: gameUid(),
    finished: false,
    recordKept: false, // players changed after the end: the recorded game stays as it was played
    players,
    buyin,            // chips of a cave
    chipValue: 0,     // cents per chip
    paid: {},         // reimbursements already made at the end, by key
    pot: 0,
    hand: 1,
    dealerId: players[0]?.id ?? null,
    turnId: players[1]?.id ?? players[0]?.id ?? null,
    selectedId: players[1]?.id ?? players[0]?.id ?? null,
    mode: 'bet',      // 'bet' = mises, 'win' = choisir qui remporte le pot
    winners: [],
    acted: [],        // players who spoke since the last raise of the betting round
    street: 0,        // 0 avant le flop, 1 flop, 2 turn, 3 river, 4 abattage
    blinds: [0, 0],   // petite et grosse blinde
    potIdx: 0,        // pots of the hand already handed out (side pots first, main pot last)
    potWon: [],       // winners' ids of each pot already handed out, in that order
    sbId: null,       // who posted them this hand
    bbId: null,
    input: '',
    history: [],
    redo: [],
    log: [],          // { k: 'buy' | 'bet' | 'check' | 'fold' | 'win', pid, v, gains }
  };
}

function loadState() {
  let s = loadJSON(STORAGE_KEY);
  if (!s || !Array.isArray(s.players)) return defaultState();
  s = linkToRoster(s, (st) => st.players);
  return { ...defaultState(), ...s, input: '', mode: s.mode === 'win' ? 'win' : 'bet', bankUnit: 'chips' };
}

let state = loadState();
let editing = false;

const byId = (id) => state.players.find((p) => p.id === id);
const indexOf = (id) => state.players.findIndex((p) => p.id === id);
const maxBet = () => Math.max(0, ...state.players.map((p) => p.bet));
const toCall = (p) => Math.max(0, Math.min(maxBet() - p.bet, p.stack));
const inHand = (p) => !p.folded && (p.stack > 0 || p.bet > 0);
const canAct = (p) => !p.folded && p.stack > 0;
const net = (p) => p.stack - p.bought;
const inputValue = () => parseInt(state.input || '0', 10);

function money(chips) {
  if (!state.chipValue) return '';
  return (chips * state.chipValue / 100).toLocaleString(LOCALE, { style: 'currency', currency: 'EUR' });
}
const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n));

function save() {
  const { input, ...rest } = state;
  saveJSON(STORAGE_KEY, rest);
  pushToRoster(state.players);
  syncRecord();
}

/* Each player's balance after each hand (kept with the finished game for
   its progression chart). A hand ends when its pot has been handed out. */
function progress() {
  const bought = {}, stack = {}, pts = {}, played = {};
  for (const p of state.players) { bought[p.id] = 0; stack[p.id] = 0; pts[p.id] = []; played[p.id] = false; }
  const known = (id) => id in bought;
  for (const e of state.log) {
    if (e.k === 'buy' && known(e.pid)) { bought[e.pid] += e.v; stack[e.pid] += e.v; }
    else if (e.k === 'bet' && known(e.pid)) { stack[e.pid] -= e.v; played[e.pid] = true; }
    else if (e.k === 'win') {
      for (const [id, v] of Object.entries(e.gains)) if (known(id)) stack[id] += v;
      if (e.end) {
        for (const p of state.players) pts[p.id].push(stack[p.id] - bought[p.id]);
      }
    }
  }
  return { pts, played };
}

// Hands handed out so far (the pot of each was given away).
const handsPlayed = () => state.log.filter((e) => e.k === 'win' && e.end).length;

function syncRecord() {
  if (state.recordKept) return;
  if (!state.finished || !state.players.length) { unrecordGame(state.gameId); return; }
  const { pts } = progress();
  const best = Math.max(...state.players.map(net));
  // Biggest pot won in one hand: chips taken from the others (own bet and
  // uncalled chips given back not counted).
  const bestPot = {};
  let inHand = {}, gained = {};
  for (const e of state.log) {
    if (e.k === 'bet') inHand[e.pid] = (inHand[e.pid] || 0) + e.v;
    if (e.k !== 'win') continue;
    for (const [id, v] of Object.entries(e.gains)) gained[id] = (gained[id] || 0) + v;
    if (!e.end) continue;
    for (const [id, v] of Object.entries(gained)) {
      const won = v - (inHand[id] || 0);
      if (won > 0) bestPot[id] = Math.max(bestPot[id] || 0, won);
    }
    inHand = {}; gained = {};
  }
  recordGame({
    gameId: state.gameId,
    game: 'poker',
    players: state.players.map((p) => ({
      id: p.id, name: p.name, color: p.color, score: net(p),
      turns: pts[p.id].length, pts: pts[p.id], bought: p.bought,
      ...(p.rebuys ? { rebuys: p.rebuys } : {}),
      ...(bestPot[p.id] ? { bestPot: bestPot[p.id] } : {}),
    })),
    winners: state.players.filter((p) => net(p) === best).map((p) => p.id),
    ...(state.chipValue ? { chipValue: state.chipValue } : {}),
    ...(Object.keys(state.paid || {}).length ? { paid: state.paid } : {}),
  });
}

/* ---------- Turns ---------- */

// Next player after `id` who can still bet (not folded, chips left).
function nextActive(id) {
  const n = state.players.length;
  const i = indexOf(id);
  for (let k = 1; k <= n; k++) {
    const p = state.players[(i + k) % n];
    if (canAct(p)) return p.id;
  }
  return id;
}

function nextWithChips(id) {
  const n = state.players.length;
  const i = indexOf(id);
  for (let k = 1; k <= n; k++) {
    const p = state.players[(i + k) % n];
    if (p.stack > 0) return p.id;
  }
  return state.players[(i + 1) % n].id;
}

function ensureIds() {
  if (!state.players.length) { state.turnId = state.selectedId = state.dealerId = null; return; }
  if (!byId(state.dealerId)) state.dealerId = state.players[0].id;
  if (!byId(state.turnId)) state.turnId = nextActive(state.dealerId);
  if (!byId(state.selectedId)) state.selectedId = state.turnId;
  state.winners = state.winners.filter(byId);
}

/* ---------- Undo ---------- */

function capture() {
  return JSON.stringify({
    players: state.players.map(({ id, stack, bought, rebuys, bet, folded, last, allin }) => ({ id, stack, bought, rebuys, bet, folded, last, allin: !!allin })),
    pot: state.pot, hand: state.hand, dealerId: state.dealerId, turnId: state.turnId, acted: state.acted, street: state.street, sbId: state.sbId, bbId: state.bbId, logLen: state.log.length, potIdx: state.potIdx, potWon: state.potWon || [],
  });
}

function restore(json) {
  const h = JSON.parse(json);
  for (const q of h.players) {
    const p = byId(q.id);
    if (p) Object.assign(p, q);
  }
  state.pot = h.pot;
  state.hand = h.hand;
  state.dealerId = h.dealerId;
  state.turnId = h.turnId;
  state.acted = h.acted || [];
  state.street = h.street || 0;
  state.sbId = h.sbId ?? null;
  state.potIdx = h.potIdx || 0;
  state.potWon = h.potWon || [];
  state.bbId = h.bbId ?? null;
  ensureIds();
  state.selectedId = state.turnId;
  // Back at the showdown: straight to choosing the winner.
  state.mode = state.street >= 4 && state.pot ? 'win' : 'bet';
  state.winners = [];
  state.input = '';
}

// Every action saves the state before it and adds exactly one log entry.
function act(entry) {
  state.history.push(capture());
  if (state.history.length > 300) state.history.shift();
  state.recordKept = false;
  state.redo = [];
  return () => state.log.push(entry);
}

function undo() {
  const h = state.history.pop();
  if (!h) { toast(tx('Rien à annuler')); return; }
  state.recordKept = false;
  sfx.undo();
  const len = JSON.parse(h).logLen ?? state.log.length - 1;
  state.redo.push({ s: capture(), entries: state.log.slice(len) });
  state.log.length = len;
  restore(h);
  toast(tx('Annulé'));
}

function redo() {
  const h = state.redo.pop();
  if (!h) return;
  state.recordKept = false;
  sfx.redo();
  state.history.push(capture());
  restore(h.s);
  if (h.entries) state.log.push(...h.entries);
  else if (h.entry) state.log.push(h.entry);
  toast(tx('Rétabli'));
}

/* ---------- Actions ---------- */

function press(k) {
  if (editing || !state.players.length) return;
  switch (k) {
    case 'back':
      sfx.key();
      state.input = state.input.slice(0, -1);
      break;
    case 'undo':
      undo();
      break;
    case 'ok':
      if (state.mode === 'win') awardPot(); else if (state.mode === 'bank') bankBuy(); else bet();
      break;
    case 'fold':
      fold();
      break;
    case 'allin': {
      const p = byId(state.selectedId);
      if (state.mode !== 'bet' || !p || !p.stack) break;
      sfx.key();
      state.input = String(p.stack);
      break;
    }
    default:
      if (/^\d$/.test(k) && state.mode !== 'win') {
        sfx.key();
        const s = (state.input + k).replace(/^0+(?=\d)/, '');
        if (s.length <= MAX_DIGITS) state.input = s;
      }
  }
  save();
  render();
}

// Typed amount goes from the player's stack to the pot; nothing typed =
// follow the highest bet of the hand (or check when there is none).
function bet() {
  const p = byId(state.selectedId);
  if (!p) return;
  if (p.folded) { toast(tx('{0} est couché', p.name)); return; }
  const v = state.input === '' ? toCall(p) : inputValue();
  if (v > p.stack) { toast(tx('{0} n’a que {1}', p.name, nb(p.stack, 'jeton'))); return; }
  const raise = p.bet + v > maxBet();
  const potsBefore = contested().length;
  if (v === 0) {
    act({ k: 'check', pid: p.id })();
    p.last = 'parole';
    sfx.key();
  } else {
    const done = act({ k: 'bet', pid: p.id, v });
    p.stack -= v;
    if (p.stack === 0) p.allin = true;
    p.bet += v;
    state.pot += v;
    p.last = p.stack === 0 ? 'tapis' : `mise ${fmt(p.bet)}`;
    done();
    sfx.add();
    if (p.stack === 0) toast(tx('{0} fait tapis !', p.name));
  }
  // After act(), so that undoing restores who had spoken before.
  if (raise) state.acted = [p.id];
  else if (!state.acted.includes(p.id)) state.acted.push(p.id);
  sidePotNotice(potsBefore);
  state.input = '';
  state.turnId = nextActive(p.id);
  state.selectedId = state.turnId;
  closeRoundIfEven();
  scrollToSelected = true;
}

// Two short beeps (and a buzz on phones) when a betting round is over.
// Three beeps before the showdown.
function evenBeep(showdown) {
  tones(showdown
    ? [[1320, 0, 0.09], [1320, 0.15, 0.09], [1760, 0.3, 0.2]]
    : [[1320, 0, 0.09], [1320, 0.15, 0.14]], 0.7);
  try { if (soundOn && navigator.vibrate) navigator.vibrate(showdown ? [60, 60, 60, 60, 200] : [60, 60, 60]); } catch (e) { /* ignore */ }
}

// Betting rounds of a hand: before the flop, then after each new card.
const STREETS = [tx('Avant le flop'), 'Flop', 'Turn', 'River'];
const NEXT_CARD = [tx('Flop : retourne 3 cartes'), tx('Turn : retourne la 4ᵉ carte'), tx('River : retourne la 5ᵉ carte')];

/* The betting round is over once every player still able to bet has spoken
   since the last raise and put in as much as the highest bet (players all
   in with less stay in for what they could put). Beeps, and the next round
   starts left of the dealer. */
function closeRoundIfEven() {
  const live = state.players.filter(inHand);
  if (live.length < 2 || !state.pot) return;
  const top = maxBet();
  const toAct = live.filter((p) => p.stack > 0);
  if (!toAct.every((p) => state.acted.includes(p.id) && p.bet === top)) return;
  state.acted = [];
  // Nobody (or a single player) can bet any more: the remaining cards are
  // turned without betting, straight to the showdown.
  const showdown = state.street >= 3 || toAct.length < 2;
  evenBeep(showdown);
  if (showdown) {
    const side = contested().length - 1;
    toast((state.street < 3 ? tx('Mises égales · on retourne tout : abattage !') : tx('Mises égales · abattage : on montre !'))
      + (side > 0 ? ` · ${nb(side, 'pot annexe')}` : ''), 3000);
    if (side > 0) setTimeout(() => toast(tx('Pot par pot : d’abord {0}, le pot principal en dernier', side > 1 ? tx('les pots annexes') : tx('le pot annexe')), 3400), 3100);
    state.street = 4;
    state.mode = 'win';
    state.winners = [];
    return;
  }
  toast(tx('Mises égales · {0}', NEXT_CARD[state.street]), 3000);
  state.street++;
  state.turnId = nextActive(state.dealerId);
  state.selectedId = state.turnId;
}

function fold() {
  const p = byId(state.selectedId);
  if (state.mode !== 'bet' || !p || p.folded) return;
  act({ k: 'fold', pid: p.id })();
  p.folded = true;
  p.last = 'couché';
  sfx.zero();
  state.input = '';
  const left = state.players.filter(inHand);
  if (left.length === 1 && state.pot > 0) {
    // Everybody else folded: the pot is theirs, one tap to confirm.
    state.mode = 'win';
    state.winners = [left[0].id];
    state.selectedId = left[0].id;
    toast(tx('{0} remporte le pot ?', left[0].name), 2200);
  } else {
    state.turnId = nextActive(p.id);
    state.selectedId = state.turnId;
    closeRoundIfEven();
  }
  scrollToSelected = true;
}

/* ---------- Bank ---------- */

// The bank sells chips: tap who buys, then a quick amount (caves) or a
// number typed on the keypad, in chips or, with a chip value, in euros.
function toggleBank() {
  if (state.mode === 'bank') {
    state.mode = 'bet';
    state.selectedId = state.turnId;
  } else {
    state.mode = 'bank';
    state.winners = [];
  }
  state.bankUnit = 'chips';
  state.input = '';
  save();
  render();
}

// Chips bought with what is typed (nothing typed: one cave).
function bankChips() {
  if (state.input === '') return state.buyin;
  if (state.bankUnit === 'eur' && state.chipValue) return Math.floor((inputValue() * 100) / state.chipValue);
  return inputValue();
}

function bankBuy() {
  const p = byId(state.selectedId);
  if (!p) return;
  const v = bankChips();
  if (!v) { toast(state.bankUnit === 'eur' ? tx('Pas assez pour un jeton') : tx('Tape un nombre de jetons')); return; }
  const done = act({ k: 'buy', pid: p.id, v });
  p.stack += v;
  p.bought += v;
  p.rebuys++;
  if (p.allin && p.stack > 0 && !p.bet) p.allin = false;
  p.last = `achat +${fmt(v)}`;
  done();
  sfx.set();
  toast(tx('🏦 {0} achète {1}{2}', p.name, nb(v, 'jeton'), state.chipValue ? ` · ${money(v)}` : ''), 2400);
  state.input = '';
  state.mode = 'bet';
  state.bankUnit = 'chips';
  state.selectedId = state.turnId;
}

function renderBankQuick() {
  const box = $('#bankQuick');
  box.hidden = state.mode !== 'bank';
  if (box.hidden) return;
  box.textContent = '';
  const chip = (label, on, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (on ? ' on' : '');
    b.textContent = label;
    b.addEventListener('click', () => { sfx.key(); fn(); save(); render(); });
    box.append(b);
  };
  const caves = [[0.5, tx('½ cave')], [1, tx('1 cave')], [2, tx('2 caves')], [3, tx('3 caves')]];
  for (const [k, label] of caves) {
    const v = Math.round(state.buyin * k);
    if (!v) continue;
    const typed = state.bankUnit === 'chips' && state.input === String(v);
    chip(`${label} · ${fmt(v)}`, typed || (k === 1 && state.input === ''), () => { state.bankUnit = 'chips'; state.input = k === 1 ? '' : String(v); });
  }
  if (state.chipValue) {
    chip(state.bankUnit === 'eur' ? tx('Taper en jetons') : tx('Taper en €'), false, () => {
      state.bankUnit = state.bankUnit === 'eur' ? 'chips' : 'eur';
      state.input = '';
    });
  }
}

/* Pots of the hand, built from what each player put in (p.bet): a player
   all in can only win from each opponent as much as they put in
   themselves. Each level of bet of a player still in the hand closes a pot
   that only the players who reached it can win: the main pot, then side
   pots. Chips of folded players stay in the pots they reached. A pot only
   one player can win is the part of a bet nobody called: it goes back to
   that player. */
// All in during this hand (stack 0 when betting; older saves: stack 0).
const isAllIn = (p) => !p.folded && p.bet > 0 && (p.allin || p.stack === 0);

function computePots() {
  const live = state.players.filter((p) => !p.folded);
  // Only a player all in caps a pot. A player who simply has not called a
  // bet yet does not: they will call or fold.
  const top = Math.max(0, ...live.map((p) => p.bet));
  const levels = [...new Set([...live.filter(isAllIn).map((p) => p.bet), top].filter((b) => b > 0))].sort((a, b) => a - b);
  const out = [];
  let prev = 0;
  for (const level of levels) {
    const amount = state.players.reduce((t, p) => t + Math.max(0, Math.min(p.bet, level) - prev), 0);
    const eligible = live.filter((p) => p.bet >= level).map((p) => p.id);
    const last = out[out.length - 1];
    if (last && last.eligible.join() === eligible.join()) last.amount += amount;
    else if (amount) out.push({ amount, eligible });
    prev = level;
  }
  // Folded players' chips above the highest bet still in play.
  const extra = state.players.reduce((t, p) => t + Math.max(0, p.bet - prev), 0);
  if (extra && out.length) out[out.length - 1].amount += extra;
  const total = out.reduce((t, x) => t + x.amount, 0);
  if (!out.length || (!state.potIdx && total !== state.pot)) {
    // No bet to split (or an older game): one pot for everybody still in.
    return state.pot ? [{ amount: state.pot, eligible: live.map((p) => p.id) }] : [];
  }
  return out;
}

// Pots several players are fighting for (the main pot and the side pots).
const contested = () => computePots().filter((x) => x.eligible.length > 1);

const potLabel = (i) => (i === 0 ? tx('Pot principal') : contested().length > 2 ? tx('Pot annexe {0}', i) : tx('Pot annexe'));
const potShort = (i) => (i === 0 ? tx('Principal') : contested().length > 2 ? tx('Annexe {0}', i) : tx('Annexe'));

/* Order in which the pots are handed out, as indexes of computePots(): the
   side pots first, from the one with the fewest players, the main pot last.
   Pots only one player can win (bets nobody called) are not in it: they go
   back to their owner with the first pot. */
function potOrder(pots) {
  const order = pots.map((_, i) => i).filter((i) => pots[i].eligible.length > 1).reverse();
  return order.length || !pots.length ? order : [0];
}

// Who can still win a pot: « tout le monde » when nobody still in is left out.
function contenders(pot) {
  if (pot.eligible.length === state.players.filter((p) => !p.folded).length) return tx('tout le monde');
  return pot.eligible.map((id) => byId(id)?.name).filter(Boolean).join(', ').replace(/, ([^,]*)$/, tx(' ou $1'));
}

// Reminder of the rule, when a side pot appears.
function sidePotNotice(before) {
  const pots = contested();
  if (pots.length <= before || pots.length < 2) return;
  const capped = state.players.filter((p) => isAllIn(p) && p.bet < maxBet());
  const who = capped.length ? capped.map((p) => tx('{0} (tapis {1})', p.name, fmt(p.bet))).join(', ') : tx('Un joueur à tapis');
  setTimeout(() => toast(tx('Pot annexe : {0} ne peut gagner que sa mise de chaque joueur', who), 4200), 1200);
}

/* Gives the current pot (side pots first, the main pot last) to the chosen
   winners, shared equally; odd chips go to the first winners after the
   dealer. Once the pot is empty, the hand is over and the next one starts. */
function awardPot() {
  if (!state.pot) { toast(tx('Le pot est vide')); return; }
  const pots = computePots();
  const order = potOrder(pots);
  const live = state.players.filter((p) => !p.folded);
  const lone = live.length === 1;
  const idx = order[state.potIdx];
  const pot = pots[idx] || { amount: state.pot, eligible: live.map((p) => p.id) };
  const chosen = state.winners.map(byId).filter((w) => w && (lone || pot.eligible.includes(w.id)));
  if (!chosen.length) { toast(tx('Touche le ou les gagnants')); return; }
  const d = indexOf(state.dealerId), n = state.players.length;
  chosen.sort((x, y) => ((indexOf(x.id) - d - 1 + n) % n) - ((indexOf(y.id) - d - 1 + n) % n));
  const gains = {};
  const give = (id, v) => { gains[id] = (gains[id] || 0) + v; };
  // Everybody else folded: every pot is theirs.
  let amount = lone ? state.pot : pot.amount;
  const share = Math.floor(amount / chosen.length);
  let rest = amount - share * chosen.length;
  for (const w of chosen) { give(w.id, share + (rest > 0 ? 1 : 0)); rest--; }
  // Bets nobody called go back to their owner, with the first pot.
  const returned = [];
  if (!lone && state.potIdx === 0) {
    pots.forEach((x, i) => {
      if (order.includes(i) || x.eligible.length !== 1) return;
      give(x.eligible[0], x.amount);
      returned.push([byId(x.eligible[0]), x.amount]);
      amount += x.amount;
    });
  }
  const next = lone ? order.length : state.potIdx + 1;
  const end = next >= order.length || amount >= state.pot;
  const done = act({ k: 'win', gains, end });
  for (const [id, v] of Object.entries(gains)) { const w = byId(id); w.stack += v; w.last = `gagne +${fmt(v)}`; }
  state.pot -= amount;
  state.potIdx = next;
  state.potWon = [...(state.potWon || []), chosen.map((w) => w.id)];
  done();
  sfx.win();
  const label = order.length > 1 && !lone ? tx('{0} : ', potLabel(idx)) : '';
  const won = (w) => gains[w.id] - returned.filter(([r]) => r === w).reduce((t, [, v]) => t + v, 0);
  toast(label + (chosen.length > 1
    ? tx('partagé, {0}', chosen.map((w) => `${w.name} +${fmt(won(w))}`).join(', '))
    : tx('{0} remporte {1}', chosen[0].name, nb(won(chosen[0]), 'jeton')))
    + returned.map(([w, v]) => tx(' · {0} récupère {1}', w.name, nb(v, 'non suivi', 'non suivis'))).join(''), 3200);
  state.input = '';
  state.winners = [];
  if (end) newHand();
  else {
    state.mode = 'win';
    const np = pots[order[next]];
    setTimeout(() => toast(tx('Ensuite : {0} ({1}), pour {2}', potLabel(order[next]), nb(np.amount, 'jeton'), contenders(np)), 3600), 1800);
  }
}

const names = (ids) => ids.map((id) => byId(id)?.name).filter(Boolean).join(', ').replace(/, ([^,]*)$/, tx(' et $1'));

function newHand() {
  for (const p of state.players) {
    p.bet = 0;
    p.allin = false;
    p.folded = false;
    if (p.last && !p.last.startsWith('gagne')) p.last = null;
  }
  state.hand++;
  state.mode = 'bet';
  state.dealerId = nextWithChips(state.dealerId);
  startHand();
  const broke = state.players.filter((p) => p.stack === 0);
  if (broke.length) setTimeout(() => toast(tx('{0} : plus de jetons, recave ?', broke.map((p) => p.name).join(', ')), 2600), 2500);
}

/* Start of a hand: the blinds are posted left of the dealer (heads-up, the
   dealer posts the small one), skipping players without chips, and the
   first to speak is the one after the big blind (heads-up: the dealer).
   Without blinds, the player after the dealer starts. After the flop,
   closeRoundIfEven() gives the word to the first player after the dealer. */
function startHand() {
  state.acted = [];
  state.potIdx = 0;
  state.potWon = [];
  state.street = 0;
  state.sbId = state.bbId = null;
  const [sb, bb] = state.blinds || [0, 0];
  const seated = state.players.filter((p) => p.stack > 0);
  if (bb && seated.length >= 2) {
    const dealer = byId(state.dealerId);
    const sbId = seated.length === 2 && dealer && dealer.stack > 0 ? dealer.id : nextWithChips(state.dealerId);
    const bbId = nextWithChips(sbId);
    const post = (id, v, label) => {
      const p = byId(id);
      const a = Math.min(v, p.stack);
      p.stack -= a;
      if (p.stack === 0) p.allin = true;
      p.bet += a;
      state.pot += a;
      p.last = label;
      state.log.push({ k: 'bet', pid: id, v: a, blind: true });
    };
    post(sbId, sb, 'petite blinde');
    post(bbId, bb, 'grosse blinde');
    state.sbId = sbId;
    state.bbId = bbId;
    state.turnId = nextActive(bbId);
  } else {
    state.turnId = state.players.length ? nextActive(state.dealerId) : null;
  }
  state.selectedId = state.turnId;
}

// A hand nobody has bet in yet (blinds not posted either).
const handUntouched = () => state.street === 0 && !state.pot && state.players.every((p) => !p.bet && !p.folded);

function togglePotMode() {
  if (state.mode === 'win') {
    state.mode = 'bet';
    state.winners = [];
    state.selectedId = state.turnId;
  } else {
    if (!state.pot) { toast(tx('Le pot est vide')); return; }
    state.mode = 'win';
    state.winners = [];
  }
  state.input = '';
  save();
  render();
}

const currentPot = () => { const pots = computePots(); return pots[potOrder(pots)[state.potIdx]] || null; };

function tapPlayer(id) {
  const p = byId(id);
  if (state.mode === 'win') {
    const pot = currentPot();
    if (pot && !pot.eligible.includes(id) && state.players.filter((q) => !q.folded).length > 1) {
      toast(p.folded ? tx('{0} est couché', p.name) : tx('{0} n’a pas misé assez pour ce pot', p.name));
      return;
    }
    state.winners = state.winners.includes(id) ? state.winners.filter((w) => w !== id) : [...state.winners, id];
    state.selectedId = id;
  } else if (state.mode === 'bank') {
    state.selectedId = id;
  } else {
    if (state.selectedId !== id) state.input = '';
    state.selectedId = id;
    if (canAct(p)) state.turnId = id;
  }
  save();
  render();
}

/* ---------- Accounts ---------- */

function showAccounts() {
  const players = state.players;
  const { pts } = progress();
  const issued = players.reduce((t, p) => t + p.bought, 0);
  const onTable = players.reduce((t, p) => t + p.stack, 0);
  const best = Math.max(...players.map(net));
  const leaders = players.filter((p) => net(p) === best).map((p) => p.name).join(tx(' et '));
  const rows = [
    [tx('Tapis|pile'), ...players.map((p) => fmt(p.stack))],
    [tx('Jetons achetés'), ...players.map((p) => fmt(p.bought))],
    [tx('Recaves'), ...players.map((p) => p.rebuys)],
    [tx('Bilan'), ...players.map((p) => signed(net(p)))],
  ];
  if (state.chipValue) rows.push([tx('Bilan en €'), ...players.map((p) => (net(p) < 0 ? '−' : net(p) > 0 ? '+' : '') + money(Math.abs(net(p))))]);
  const bank = [
    tx('Jetons sortis de la banque : {0}{1}', fmt(issued), state.chipValue ? ` (${money(issued)})` : ''),
    tx('Sur la table : {0} en tapis{1}', fmt(onTable), state.pot ? tx(' + {0} au pot', fmt(state.pot)) : ''),
    tx('Mains jouées : {0}', handsPlayed()),
  ];
  if (state.pot) bank.push(tx('⚠ Le pot n’est pas encore distribué : il ne compte dans aucun bilan.'));
  openStats({
    title: state.finished ? tx('Fin de partie · comptes') : tx('Comptes de la banque'),
    headline: best > 0 ? tx('{0} {1} : {2} jetons{3}', state.finished ? '🏆' : '👑', leaders, signed(best), state.chipValue ? ` (${money(best)})` : '') : tx('Personne n’est encore gagnant'),
    series: players.map((p) => ({ name: p.name, color: p.color, points: [[0, 0], ...pts[p.id].map((v, i) => [i + 1, v])] })),
    chart: { xName: tx('main'), xTitle: tx('Main'), yName: tx('Bilan en jetons') },
    chartNote: tx('La courbe des bilans apparaît après la première main distribuée.'),
    blocks: [{
      title: tx('Remboursements'),
      el: settlementView({
        balances: players.map((p) => ({ p, v: net(p) })),
        chipValue: state.chipValue,
        paid: state.paid,
        onPaid: (paid) => { state.paid = paid; save(); },
        title: tx('Poker du {0}', new Date().toLocaleDateString(LOCALE, { day: 'numeric', month: 'long' })),
      }),
    }],
    tables: [{ title: tx('Bilan'), players, rows }],
    lists: [{ title: tx('Banque'), items: state.chipValue ? bank : [...bank, tx('Pour voir les montants en euros, choisis la valeur d’un jeton dans le menu Joueurs.')] }],
    onNewGame: newGame,
  });
}

/* A hand nobody has handed out yet is called off: everybody gets back what
   they put in (blinds included). Logged as gains so the balances add up. */
function refundHand() {
  const gains = {};
  for (const p of state.players) if (p.bet) gains[p.id] = p.bet;
  const done = act({ k: 'win', gains, end: false, refund: true });
  for (const p of state.players) {
    p.stack += p.bet;
    p.bet = 0;
    p.allin = false;
    if (p.last && !p.last.startsWith('gagne')) p.last = null;
  }
  state.pot = 0;
  state.acted = [];
  state.mode = 'bet';
  state.winners = [];
  done();
}

function endGame() {
  const bets = state.players.reduce((t, p) => t + p.bet, 0);
  if (state.pot && !state.potIdx && bets === state.pot) {
    // Only the blinds of the next hand in the pot: back to their owners
    // without asking. A hand under way: ask first.
    const since = state.log.slice(state.log.map((e) => e.k === 'win' && e.end).lastIndexOf(true) + 1);
    const blindsOnly = since.every((e) => e.k === 'buy' || (e.k === 'bet' && e.blind));
    if (!blindsOnly && !confirm(tx('La main en cours n’est pas finie : chacun récupère sa mise ({0} au pot). Terminer quand même ?', nb(state.pot, 'jeton')))) return;
    refundHand();
    if (blindsOnly) toast(tx('Chacun récupère sa blinde'), 2400);
  } else if (state.pot && !confirm(tx('Il reste {0} au pot, qui ne compteront pour personne. Terminer quand même ?', nb(state.pot, 'jeton')))) return;
  state.finished = true;
  save();
  sfx.win();
  setEditing(false);
  showAccounts();
}

/* ---------- Players & game ---------- */

// Changing who plays cannot be undone: the undo steps before it are dropped.
function forgetUndo() { state.history = []; state.redo = []; }

function addPlayer(r, focus) {
  if (byId(r.id)) return;
  if (gameOver()) state.recordKept = true;
  const seat = newSeat(r, state.buyin);
  seat.folded = state.pot > 0; // joins at the next hand
  state.players.push(seat);
  state.log.push({ k: 'buy', pid: r.id, v: state.buyin });
  forgetUndo();
  ensureIds();
  save();
  render();
  if (focus) focusName(r.id);
}

// Players leave without a warning before the first bet and after the end.
const gameOver = () => state.recordKept || state.finished;
const notStarted = () => state.log.every((e) => e.k === 'buy' || (e.k === 'bet' && e.blind));

// Takes back the blinds of a game not started yet: leaving the players menu
// posts them again, for the players then seated.
function takeBackBlinds() {
  for (const p of state.players) {
    p.stack += p.bet;
    Object.assign(p, { bet: 0, folded: false, allin: false, last: null });
  }
  state.log = state.log.filter((e) => e.k === 'buy');
  state.pot = 0;
  state.sbId = state.bbId = null;
  state.mode = 'bet';
  state.winners = [];
}

function removePlayer(id) {
  if (gameOver()) state.recordKept = true;
  else if (notStarted()) takeBackBlinds();
  if (state.players.length > 1) {
    if (state.turnId === id) state.turnId = nextActive(id);
    if (state.dealerId === id) state.dealerId = nextWithChips(id);
  }
  state.players.splice(indexOf(id), 1);
  forgetUndo();
  ensureIds();
  state.selectedId = state.turnId;
  save();
  render();
}

function newGame() {
  if (!confirm(tx('Nouvelle partie : tout le monde repart avec {0} ?', nb(state.buyin, 'jeton')))) return;
  state.gameId = gameUid();
  state.recordKept = false;
  state.finished = false;
  state.pot = 0;
  state.hand = 1;
  state.paid = {};
  state.acted = [];
  state.street = 0;
  state.history = [];
  state.redo = [];
  state.log = [];
  for (const p of state.players) {
    Object.assign(p, { stack: state.buyin, bought: state.buyin, rebuys: 0, bet: 0, folded: false, last: null });
    state.log.push({ k: 'buy', pid: p.id, v: state.buyin });
  }
  state.dealerId = state.players[0]?.id ?? null;
  state.mode = 'bet';
  state.winners = [];
  state.input = '';
  startHand();
  save();
  render();
  toast(tx('Nouvelle partie'));
}

// A game not started yet: changing the cave gives everyone the new amount.
const untouched = () => state.log.every((e) => e.k === 'buy') && state.players.every((p) => p.rebuys === 0);

function setBuyin(v) {
  state.buyin = v;
  if (untouched()) {
    state.log = [];
    for (const p of state.players) {
      p.stack = p.bought = v;
      state.log.push({ k: 'buy', pid: p.id, v });
    }
  }
  save();
  render();
}

function setEditing(on) {
  editing = on;
  leaveEditor();
  if (!on) {
    for (const p of state.players) p.name = p.name.trim() || tx('Joueur');
    if (state.blinds?.[1] && handUntouched() && !state.finished) {
      act(null);
      startHand();
    }
    state.selectedId = state.mode === 'win' ? state.selectedId : state.turnId;
    state.input = '';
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
  document.body.classList.toggle('pot-mode', state.mode === 'win');
  document.body.classList.toggle('bank-mode', state.mode === 'bank');
  $('#playPanel').hidden = editing;
  $('#editPanel').hidden = !editing;
  $('#editBtn').textContent = editing ? tx('Terminé') : editLabel;
  if (editing) {
    renderPlayerEditor(listEl, state.players, {
      onChange: save, onRemove: removePlayer, rerender: render,
      removeText: (p) => (notStarted() || gameOver() ? null : tx('Retirer {0} de cette partie ? Ses {1} sortent du jeu.', p.name, nb(p.stack, 'jeton'))),
    });
    renderRosterPicker($('#rosterPicker'), state.players, (r) => addPlayer(r), () => addPlayer(newRosterPlayer(), true), () => {
      const g = newGuest();
      if (g) addPlayer(g);
    });
    renderChoices($('#buyinChoices'), BUYIN_CHOICES, state.buyin, fmt, setBuyin, async () => {
      const v = await askNumber({ title: tx('Cave de départ'), unit: tx('jetons'), value: state.buyin, max: 99999 });
      if (v) setBuyin(Math.round(v));
    });
    renderChoices($('#blindChoices'), BLIND_CHOICES.map((b) => b.join('/')), (state.blinds || [0, 0]).join('/'),
      (b) => (b === '0/0' ? tx('aucune') : b), (b) => { state.blinds = b.split('/').map(Number); save(); render(); });
    renderChoices($('#valueChoices'), VALUE_CHOICES, state.chipValue, (c) => (c ? (c / 100).toLocaleString(LOCALE, { style: 'currency', currency: 'EUR' }) : tx('rien')), (c) => { state.chipValue = c; save(); render(); }, async () => {
      const v = await askNumber({ title: tx('Valeur d’un jeton'), unit: '€', decimals: 2, value: state.chipValue / 100, max: 1000 });
      if (v != null) { state.chipValue = Math.round(v * 100); save(); render(); }
    });
    $('#endBtn').textContent = state.finished ? tx('🏁 Partie terminée') : tx('🏁 Terminer la partie');
    $('#endBtn').disabled = state.finished;
  } else {
    renderList();
  }
  renderEntry();
}

function renderChoices(box, values, current, label, onPick, onOther) {
  box.textContent = '';
  // A typed value that is not one of the choices shows as its own chip.
  const shown = onOther && !values.includes(current) ? [...values, current] : values;
  for (const v of shown) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (v === current ? ' on' : '');
    b.textContent = label(v);
    b.addEventListener('click', () => onPick(v));
    box.append(b);
  }
  if (onOther) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip other';
    b.textContent = tx('Autre…');
    b.addEventListener('click', onOther);
    box.append(b);
  }
}

/* A number typed on a keypad like the game's (phone or computer layout),
   in a sheet over the page. Resolves to the number, or null if cancelled. */
function askNumber({ title, unit = '', decimals = 0, value = null, max = 99999 }) {
  return new Promise((resolve) => {
    let text = '';
    const overlay = document.createElement('div');
    overlay.className = 'stats-overlay num-overlay';
    const sheet = document.createElement('div');
    sheet.className = 'stats-sheet num-sheet';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-label', title);
    const h = document.createElement('h2');
    h.textContent = title;
    const display = document.createElement('div');
    display.className = 'num-display';
    const hint = document.createElement('div');
    hint.className = 'stats-note';
    hint.textContent = value ? tx('Actuellement : {0} {1}', value.toLocaleString(LOCALE, { maximumFractionDigits: decimals }), unit) : '';
    const pad = document.createElement('div');
    pad.className = 'keypad';
    const keys = ['1', '2', '3', 'back', '4', '5', '6', decimals ? ',' : 'clear', '7', '8', '9', '0', 'cancel', 'ok'];
    const labels = { back: '⌫', clear: 'C', cancel: tx('Annuler|fermer'), ok: tx('Valider'), ',': DECIMAL };
    for (const k of keys) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.k = k;
      b.textContent = labels[k] || k;
      if (['back', 'clear', ',', 'cancel'].includes(k)) b.className = 'fn';
      if (k === 'cancel') b.classList.add('span2', 'word');
      if (k === 'ok') b.className = 'ok';
      pad.append(b);
    }
    sheet.append(pad);
    applyKeypadLayout(sheet);
    sheet.prepend(h, display, hint);
    const num = () => (text === '' ? null : parseFloat(text.replace(',', '.')));
    const show = () => {
      display.textContent = `${text.replace(',', DECIMAL) || '0'} ${unit}`;
      display.classList.toggle('empty', !text);
    };
    const finish = (v) => {
      overlay.remove();
      document.removeEventListener('keydown', onKey, true);
      resolve(v);
    };
    const key = (k) => {
      if (k === 'cancel') return finish(null);
      if (k === 'ok') {
        const v = num();
        if (v == null || v <= 0) { toast(tx('Tape une valeur')); return; }
        if (v > max) { toast(tx('{0} au maximum', fmt(max))); return; }
        return finish(v);
      }
      sfx.key();
      if (k === 'back') text = text.slice(0, -1);
      else if (k === 'clear') text = '';
      else if (k === ',') { if (!text.includes(',')) text = (text || '0') + ','; }
      else {
        const [, dec] = text.split(',');
        if (dec != null && dec.length >= decimals) return;
        if (text.replace(',', '').length >= 7) return;
        text = text === '0' ? k : text + k;
      }
      show();
    };
    pad.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-k]');
      if (b) key(b.dataset.k);
    });
    const onKey = (e) => {
      if (/^[0-9]$/.test(e.key)) key(e.key);
      else if (e.key === ',' || e.key === '.') { if (decimals) key(','); }
      else if (e.key === 'Backspace') key('back');
      else if (e.key === 'Enter') key('ok');
      else if (e.key === 'Escape') key('cancel');
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener('keydown', onKey, true);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) finish(null); });
    overlay.append(sheet);
    document.body.append(overlay);
    show();
  });
}

/* What a player did last is saved in French ('mise 20', 'gagne +35'…), the
   way it always was: translated when shown. */
function lastText(last) {
  const word = (last || '').match(/^[^\d+]*/)[0].trim();
  return word && tx(word) + last.slice(word.length);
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
  const win = state.mode === 'win';
  const potNow = win ? currentPot() : null;
  // Chips in the pot still count as theirs until the hand is handed out.
  const shown = (p) => net(p) + p.bet;
  const top = Math.max(...state.players.map(shown));
  for (const p of state.players) {
    const row = document.createElement('div');
    row.className = 'player poker-row';
    row.dataset.id = p.id;
    row.style.setProperty('--pc', p.color);
    row.append(makeHandle(row, listEl, (ids) => { sortByIds(state.players, ids); save(); render(); }));

    const selected = win ? state.winners.includes(p.id) : p.id === state.selectedId;
    const outOfPot = win && potNow && state.players.some((q) => q !== p && !q.folded) && !potNow.eligible.includes(p.id);
    row.classList.toggle('out-of-pot', !!outOfPot);
    row.classList.toggle('selected', selected);
    row.classList.toggle('turn', !win && p.id === state.turnId);
    row.classList.toggle('folded', p.folded);

    const dot = document.createElement('span');
    dot.className = 'dot';
    const name = document.createElement('div');
    name.className = 'name';
    const nameText = document.createElement('span');
    nameText.className = 'pname';
    nameText.textContent = (top > 0 && shown(p) === top ? '👑 ' : '') + p.name;
    name.append(nameText);
    if (p.id === state.dealerId) {
      const d = document.createElement('span');
      d.className = 'dealer';
      d.textContent = 'D';
      d.title = tx('Donneur');
      name.append(d);
    }
    for (const [id, label, title] of [[state.sbId, tx('PB'), tx('Petite blinde')], [state.bbId, tx('GB'), tx('Grosse blinde')]]) {
      if (p.id !== id || state.street > 0) continue;
      const bl = document.createElement('span');
      bl.className = 'dealer blind';
      bl.textContent = label;
      bl.title = title;
      name.append(bl);
    }
    const sub = document.createElement('span');
    sub.className = 'sub';
    const n = shown(p);
    sub.textContent = `${signed(n)}${p.rebuys ? ` · ${nb(p.rebuys, 'recave')}` : ''}`;
    sub.classList.toggle('pos', n > 0);
    sub.classList.toggle('neg', n < 0);
    name.append(sub);

    const score = document.createElement('div');
    score.className = 'score';
    const total = document.createElement('span');
    total.className = 'total';
    total.textContent = fmt(p.stack);
    const last = document.createElement('span');
    last.className = 'last';
    last.textContent = p.folded ? tx('couché') : outOfPot ? tx('hors de ce pot') : p.bet ? (p.stack ? tx('mise {0}', fmt(p.bet)) : tx('tapis {0}', fmt(p.bet))) : lastText(p.last) || ' ';
    score.append(total, last);

    const box = document.createElement('div');
    box.className = 'add-box';
    if (win) {
      box.textContent = selected ? '🏆' : '';
    } else if (p.id === state.selectedId) {
      box.classList.add('caret');
      box.textContent = state.mode === 'bank' ? `🏦 ${fmt(bankChips())}` : state.input ? fmt(inputValue()) : '';
    } else {
      box.textContent = '';
    }

    row.append(dot, name, score, box);
    row.addEventListener('click', () => tapPlayer(p.id));
    listEl.append(row);
  }

  if (scrollToSelected) {
    scrollToSelected = false;
    const sel = listEl.querySelector('.player.selected');
    if (sel) sel.scrollIntoView({ block: 'nearest' });
  }
}

/* The pots of the hand, above the keypad, while there are side pots: one
   line each, in the order they are handed out, with what is in it and who
   can win it. At the showdown, the pot being handed out is framed and the
   ones already given show their winners. */
function renderSidePots() {
  const box = $('#sidePots');
  const all = state.players.length ? computePots() : [];
  const order = potOrder(all);
  box.hidden = order.length < 2;
  if (box.hidden) return;
  const win = state.mode === 'win';
  box.textContent = '';
  order.forEach((idx, k) => {
    const pot = all[idx];
    const done = k < state.potIdx;
    const cur = win && k === state.potIdx;
    const row = document.createElement('div');
    row.className = `side-pot${done ? ' done' : ''}${cur ? ' cur' : ''}`;
    const step = document.createElement('span');
    step.className = 'side-pot-step';
    step.textContent = done ? '✓' : cur ? '▶' : String(k + 1);
    const text = document.createElement('span');
    text.className = 'side-pot-text';
    const name = document.createElement('b');
    name.textContent = potShort(idx);
    const who = (state.potWon || [])[k];
    text.append(name, done && who ? tx(' · gagné par {0}', names(who)) : ` · ${contenders(pot)}`);
    const amount = document.createElement('span');
    amount.className = 'side-pot-amount';
    amount.textContent = fmt(pot.amount);
    row.append(step, text, amount);
    box.append(row);
  });
  // While betting, the rule behind the side pots.
  const capped = state.players.filter((p) => isAllIn(p) && p.bet < maxBet());
  if (win || !capped.length) return;
  const rule = document.createElement('div');
  rule.className = 'side-pots-rule';
  const who = names(capped.map((p) => p.id));
  rule.textContent = capped.length > 1 ? tx('{0} ne peuvent gagner que leur mise de chaque joueur.', who) : tx('{0} ne peut gagner que sa mise de chaque joueur.', who);
  box.append(rule);
}

function renderEntry() {
  renderSidePots();
  const p = byId(state.selectedId);
  const ok = $('#okBtn');
  const potBtn = $('#potBtn');
  $('#redoBtn').hidden = !state.redo.length;
  potBtn.classList.toggle('on', state.mode === 'win');
  potBtn.textContent = state.mode === 'win' ? tx('Retour') : `🏆 ${fmt(state.pot)}`;
  potBtn.disabled = state.mode === 'bank' || (state.mode !== 'win' && !state.pot);
  const buyBtn = $('#buyBtn');
  buyBtn.disabled = !p || state.mode === 'win';
  buyBtn.classList.toggle('on', state.mode === 'bank');
  buyBtn.textContent = state.mode === 'bank' ? tx('Retour') : tx('🏦 Banque');
  for (const k of ['fold', 'allin']) $(`#keypad [data-k="${k}"]`).disabled = state.mode !== 'bet' || !p || p.folded;
  renderBankQuick();
  if (!p) {
    $('#entryDot').style.background = '';
    $('#entryName').textContent = tx('Main {0}', state.hand);
    $('#entryCalc').textContent = tx('Ajoute des joueurs');
    ok.textContent = tx('Valider');
    return;
  }
  const v = inputValue();
  if (state.mode === 'win') {
    const chosen = state.winners.map(byId).filter(Boolean);
    $('#entryDot').style.background = chosen.length === 1 ? chosen[0].color : 'var(--win)';
    const pots = computePots();
    const lone = state.players.filter((q) => !q.folded).length === 1;
    const order = potOrder(pots);
    const idx = order[state.potIdx];
    const pot = lone ? null : pots[idx];
    const several = order.length > 1;
    const label = pot && several ? potShort(idx) : tx('Pot');
    const amount = pot ? pot.amount : state.pot;
    $('#entryName').textContent = chosen.length
      ? tx('{0} pour {1}{2}', label, chosen.map((w) => w.name).join(tx(' et ')), chosen.length > 1 ? tx(' (partagé)') : '')
      : pot && several ? idx === 0 ? tx('Qui gagne le principal ?') : tx('Qui gagne l’{0} ?', label.toLowerCase()) : tx('Pot : touche le ou les gagnants');
    $('#entryCalc').textContent = nb(amount, 'jeton');
    ok.textContent = tx('Donner {0}', fmt(amount));
    return;
  }
  $('#entryDot').style.background = p.color;
  if (state.mode === 'bank') {
    const chips = bankChips();
    $('#entryName').textContent = tx('🏦 Banque · {0} achète (déjà {1})', p.name, fmt(p.bought));
    $('#entryCalc').textContent = state.bankUnit === 'eur' && state.input
      ? `${fmt(v)} € → ${nb(chips, 'jeton')}`
      : `${nb(chips, 'jeton')}${state.chipValue ? ` = ${money(chips)}` : ''}`;
    ok.textContent = tx('Acheter {0}', fmt(chips));
    return;
  }
  const call = toCall(p);
  const head = tx('Main {0} · {1} · {2}', state.hand, STREETS[state.street] || tx('Abattage'), p.name);
  if (p.folded) {
    $('#entryName').textContent = head;
    $('#entryCalc').textContent = tx('Couché · pot {0}', fmt(state.pot));
    ok.textContent = tx('Couché|état');
    return;
  }
  $('#entryName').textContent = `${head} · ${call ? tx('{0} pour suivre', fmt(call)) : tx('parole possible')}`;
  if (state.input) {
    $('#entryCalc').textContent = `${fmt(p.stack)} − ${fmt(v)} = ${v > p.stack ? tx('pas assez') : fmt(p.stack - v)}`;
    ok.textContent = v === p.stack ? tx('Tapis {0}', fmt(v)) : tx('Miser {0}', fmt(v));
  } else {
    // With side pots, the pots are listed just above.
    $('#entryCalc').textContent = contested().length > 1 ? tx('Tapis {0}|pile', fmt(p.stack)) : tx('Tapis {0} · pot {1}', fmt(p.stack), fmt(state.pot));
    ok.textContent = call ? (call === p.stack ? tx('Tapis {0}', fmt(call)) : tx('Suivre {0}', fmt(call))) : tx('Parole');
  }
}

/* ---------- Wiring ---------- */

$('#keypad').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-k]');
  if (b && !b.disabled) press(b.dataset.k);
});
$('#redoBtn').addEventListener('click', () => { redo(); save(); render(); });
$('#buyBtn').addEventListener('click', toggleBank);
$('#potBtn').addEventListener('click', togglePotMode);
$('#editBtn').addEventListener('click', () => setEditing(!editing));
$('#doneBtn').addEventListener('click', () => setEditing(false));
$('#newGameBtn').addEventListener('click', newGame);
$('#statsBtn').addEventListener('click', showAccounts);
$('#endBtn').addEventListener('click', endGame);

// Physical keyboard support (handy on desktop).
document.addEventListener('keydown', (e) => {
  if (editing || e.target.tagName === 'INPUT') return;
  if (/^[0-9]$/.test(e.key)) press(e.key);
  else if (e.key === 'Backspace') press('back');
  else if (e.key === 'Enter') press('ok');
  else if ((e.ctrlKey || e.metaKey) && e.key === 'z') press('undo');
  else return;
  e.preventDefault();
});

// A new game's initial caves are logged so the balances can be replayed.
if (!state.log.length) for (const p of state.players) state.log.push({ k: 'buy', pid: p.id, v: p.bought });
ensureIds();
render();
initChrome();
