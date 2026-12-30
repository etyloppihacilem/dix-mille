'use strict';

/* Players shared by every game, and the history of finished games used for
   the global statistics. Each game keeps its own copy of {id, name, color}
   for its players, kept in sync with this roster by id. A guest player
   ({guest: true}) plays like the others but stays out of the global stats. */

const ROSTER_KEY = 'roster-v1';
const HISTORY_KEY = 'history-v1';
const GROUPS_KEY = 'groups-v1';
const GROUP_FILTER_KEY = 'group-filter';
const ALIASES_KEY = 'aliases-v1'; // merged players: { old id: id of the player they became }

const GAMES = {
  'dix-mille': { name: tx('Dix-mille'), icon: '⚄', color: '#1b5e3b' },
  yams: { name: tx('Yams'), icon: '⚅', color: '#1e63b5' },
  scoppa: { name: tx('Scoppa'), icon: '♠', color: '#b3261e' },
  flechettes: { name: tx('Fléchettes'), icon: '◎', color: '#6a1b9a' },
  poker: { name: tx('Poker'), icon: '♣', color: '#00695c' },
};

// Games played outside the app and entered by hand are recorded as
// { game: 'autre', title, mode: 'winner' | 'points' }.
const gameKey = (g) => (g.game === 'autre' ? `autre:${g.title}` : g.game);
function gameInfo(g) {
  if (g.game === 'autre') return { name: g.title, icon: (g.title || '?').charAt(0).toUpperCase(), color: '#546e7a' };
  return GAMES[g.game] || { name: g.game, icon: '•', color: '#888' };
}

// Boxes of a yams sheet, in the order a finished game keeps them (yams.js PLAY_ROWS).
const YAMS_BOXES = [tx('As'), '2', '3', '4', '5', '6', tx('Brelan'), tx('Carré'), tx('Full'), tx('Petite suite'), tx('Grande suite'), tx('Yams'), tx('Chance')];

let roster = loadJSON(ROSTER_KEY) || [];

const saveRoster = () => saveJSON(ROSTER_KEY, roster);
const rosterById = (id) => roster.find((p) => p.id === id);
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

function newRosterPlayer(name, guest = false) {
  let n = roster.length + 1;
  while (!name && roster.some((p) => sameName(p.name, tx('Joueur {0}', n)))) n++;
  const p = { id: uid(), name: name || tx('Joueur {0}', n), color: freeColor(roster) };
  if (guest) p.guest = true;
  roster.push(p);
  saveRoster();
  return p;
}

// The first `count` regular players (created if needed), for a new game.
function defaultRosterPlayers(count = 2) {
  while (roster.filter((p) => !p.guest).length < count) newRosterPlayer();
  return roster.filter((p) => !p.guest).slice(0, count);
}

function newGuest() {
  const name = prompt(tx('Nom de l’invité (il ne compte pas dans les statistiques globales) :'));
  return name && name.trim() ? newRosterPlayer(name.trim().slice(0, 20), true) : null;
}

/* ---------- Groups ---------- */

/* Optional groups of players: [{ id, name, members: [player ids] }]. A player
   can be in several groups or in none. Read from the storage each time, since
   receiving a player can rewrite ids there. */
const loadGroups = () => loadJSON(GROUPS_KEY) || [];
const saveGroups = (groups) => saveJSON(GROUPS_KEY, groups);
// The groups to show: none while the feature is off.
const activeGroups = () => (groupsOn() ? loadGroups() : []);

function newGroup(name) {
  const g = { id: uid(), name, members: [] };
  saveGroups([...loadGroups(), g]);
  return g;
}

// Applies `change` to a group and saves it.
function updateGroup(id, change) {
  const groups = loadGroups();
  const g = groups.find((x) => x.id === id);
  if (!g) return;
  change(g);
  saveGroups(groups);
}

function toggleGroupMember(id, pid) {
  updateGroup(id, (g) => {
    g.members = g.members.includes(pid) ? g.members.filter((m) => m !== pid) : [...g.members, pid];
  });
}

const removeGroup = (id) => saveGroups(loadGroups().filter((g) => g.id !== id));

// Takes a deleted player out of every group.
function leaveGroups(pid) {
  if (!loadGroups().length) return;
  saveGroups(loadGroups().map((g) => ({ ...g, members: g.members.filter((m) => m !== pid) })));
}

const inNoGroup = (p) => !activeGroups().some((g) => g.members.includes(p.id));

// Players offered in the games: 'all', 'none' (without a group) or a group id.
function groupFilter() {
  let f = null;
  try { f = localStorage.getItem(GROUP_FILTER_KEY); } catch (e) { /* ignore */ }
  const groups = activeGroups();
  if (groups.some((g) => g.id === f)) return f;
  return f === 'none' && groups.length && roster.some(inNoGroup) ? 'none' : 'all';
}

function setGroupFilter(f) {
  try { localStorage.setItem(GROUP_FILTER_KEY, f); } catch (e) { /* ignore */ }
}

// The players matching the filter.
function filteredRoster() {
  const f = groupFilter();
  if (f === 'all') return roster;
  if (f === 'none') return roster.filter(inNoGroup);
  const { members } = activeGroups().find((g) => g.id === f);
  return roster.filter((p) => members.includes(p.id));
}

// A scrolling row of chips, one selected: options are [key, label].
function chipRow(options, current, onPick) {
  const row = document.createElement('div');
  row.className = 'chips chip-row';
  for (const [key, label] of options) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (key === current ? ' on' : '');
    b.textContent = label;
    b.addEventListener('click', () => onPick(key));
    row.append(b);
  }
  return row;
}

// Keeps the selected chip in view, once the row is in the page. Only the row
// moves: scrollIntoView would also bring the whole page back up to it.
function showSelectedChip(row) {
  const on = row.querySelector('.on');
  if (on) row.scrollLeft = on.offsetLeft - row.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
}

// Adds the group filter to `box`, only when there are groups.
function appendGroupFilter(box, onChange) {
  const groups = activeGroups();
  if (!groups.length) return;
  const options = [['all', tx('Tous')], ...groups.map((g) => [g.id, g.name])];
  if (roster.some(inNoGroup)) options.push(['none', tx('Sans groupe')]);
  const row = chipRow(options, groupFilter(), (f) => { setGroupFilter(f); onChange(); });
  box.append(row);
  showSelectedChip(row);
}

/* Links a game's saved players to the roster: a player already in the roster
   (same id) takes its name and color; one with the name of a roster player
   becomes that player (its id is replaced everywhere in the saved state);
   any other joins the roster. Returns the (possibly rewritten) state. */
function linkToRoster(state, playersOf) {
  const remaps = [];
  for (const p of playersOf(state)) {
    if (rosterById(p.id)) continue;
    const twin = roster.find((r) => sameName(r.name, p.name));
    if (twin && !playersOf(state).some((o) => o.id === twin.id)) remaps.push([p.id, twin.id]);
    else roster.push({ id: p.id, name: p.name, color: p.color });
  }
  saveRoster();
  if (remaps.length) {
    let json = JSON.stringify(state);
    for (const [from, to] of remaps) json = json.split(from).join(to);
    state = JSON.parse(json);
  }
  for (const p of playersOf(state)) {
    const r = rosterById(p.id);
    if (r) { p.name = r.name; p.color = r.color; }
  }
  return state;
}

// Copies names and colors edited inside a game back to the roster.
function pushToRoster(players) {
  let changed = false;
  for (const p of players) {
    const r = rosterById(p.id);
    if (r && (r.name !== p.name || r.color !== p.color)) {
      r.name = p.name.trim() ? p.name : r.name;
      r.color = p.color;
      changed = true;
    }
  }
  if (changed) saveRoster();
}

/* Chips of the roster players not yet in the game, to add them in one tap,
   after the group filter if there are groups, and followed by buttons
   creating a new player or a guest. */
function renderRosterPicker(box, inGame, onPick, onNew, onGuest) {
  box.textContent = '';
  appendGroupFilter(box, () => renderRosterPicker(box, inGame, onPick, onNew, onGuest));
  const ids = new Set(inGame.map((p) => p.id));
  const others = filteredRoster().filter((p) => !ids.has(p.id));
  if (others.length) {
    const label = document.createElement('span');
    label.className = 'picker-label';
    label.textContent = tx('Ajouter :');
    box.append(label);
  }
  for (const p of others) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip roster-chip' + (p.guest ? ' guest' : '');
    b.style.setProperty('--pc', p.color);
    b.textContent = p.name;
    b.addEventListener('click', () => onPick(p));
    box.append(b);
  }
  if (others.length > 1 && !['all', 'none'].includes(groupFilter())) {
    const all = document.createElement('button');
    all.type = 'button';
    all.className = 'chip roster-new';
    all.textContent = tx('+ Tout le groupe');
    all.addEventListener('click', () => others.forEach((p) => onPick(p)));
    box.append(all);
  }
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'chip roster-new';
  add.textContent = tx('+ Nouveau joueur');
  add.addEventListener('click', onNew);
  const guest = document.createElement('button');
  guest.type = 'button';
  guest.className = 'chip roster-new';
  guest.textContent = tx('+ Invité');
  guest.addEventListener('click', onGuest);
  box.append(add, guest);
}

/* ---------- History of finished games ---------- */

const loadHistory = () => loadJSON(HISTORY_KEY) || [];
const saveHistory = (h) => saveJSON(HISTORY_KEY, h);

/* rec: { gameId, game, players: [{ id, name, color, score, turns }],
          winners: [ids], lowWins } — inserted or updated by gameId. */
function recordGame(rec) {
  const h = loadHistory();
  const i = h.findIndex((r) => r.gameId === rec.gameId);
  const endedAt = i >= 0 ? h[i].endedAt : Date.now();
  // Guests are remembered as such, even if they leave the roster later.
  const players = rec.players.map((p) => (rosterById(p.id)?.guest ? { ...p, guest: true } : p));
  const full = { ...rec, players, endedAt };
  if (i >= 0) {
    if (JSON.stringify(h[i]) === JSON.stringify(full)) return;
    h[i] = full;
  } else h.push(full);
  saveHistory(h);
}

function unrecordGame(gameId) {
  const h = loadHistory();
  const next = h.filter((r) => r.gameId !== gameId);
  if (next.length !== h.length) saveHistory(next);
}

/* ---------- Backup ---------- */

// Everything the app keeps on this phone.
const BACKUP_KEYS = [
  ROSTER_KEY, HISTORY_KEY, GROUPS_KEY, GROUPS_ON_KEY, GROUP_FILTER_KEY, ALIASES_KEY, 'joueurs-group',
  'dix-mille-state-v1', 'yams-state-v1', 'scoppa-state-v1', 'flechettes-state-v1', 'poker-state-v1',
  'dix-mille-sound', 'dix-mille-wake', 'dix-mille-rolls', 'joueurs-period', 'joueurs-game', 'keypad-layout', 'theme', 'lang', 'autre-draft-v1',
];
const BACKUP_APP = 'feuilles-de-score';

function backupData() {
  const data = {};
  for (const k of BACKUP_KEYS) {
    try {
      const v = localStorage.getItem(k);
      if (v != null) data[k] = v;
    } catch (e) { /* ignore */ }
  }
  return { app: BACKUP_APP, version: 1, exportedAt: new Date().toISOString(), data };
}

// Replaces everything by the backup; returns false if the file is not one.
function restoreBackup(backup) {
  if (!backup || backup.app !== BACKUP_APP || typeof backup.data !== 'object') return false;
  for (const k of BACKUP_KEYS) {
    try {
      if (typeof backup.data[k] === 'string') localStorage.setItem(k, backup.data[k]);
      else localStorage.removeItem(k);
    } catch (e) { /* ignore */ }
  }
  return true;
}

/* ---------- Sharing players between phones (QR code) ---------- */

const PROFILE_PREFIX = 'FDS1:';

// Text of the QR code carrying these players.
function encodeProfiles(players) {
  return PROFILE_PREFIX + JSON.stringify(players.map((p) => ({ i: p.id, n: p.name, c: p.color, ...(p.guest ? { g: 1 } : {}) })));
}

// Players read from a QR code, or null if it is not one of ours.
function decodeProfiles(text) {
  if (!text || !text.startsWith(PROFILE_PREFIX)) return null;
  try {
    const list = JSON.parse(text.slice(PROFILE_PREFIX.length));
    if (!Array.isArray(list)) return null;
    const ok = list.filter((p) => p && typeof p.i === 'string' && typeof p.n === 'string' && /^#[0-9a-f]{6}$/i.test(p.c));
    return ok.map((p) => ({ id: p.i, name: p.n.slice(0, 20), color: p.c, ...(p.g ? { guest: true } : {}) }));
  } catch (e) {
    return null;
  }
}

/* Adds players received from another phone. A player already known by id is
   updated. Otherwise `choices` may tell who they are here ({ received id:
   local id, or null for somebody new }); without a choice, a local player
   with the same name is the same person. For a namesake, the local id is
   replaced by the received one, so both phones now share it; a player known
   here under another name keeps it, and the received id becomes an alias.
   Returns a summary for the user. */
function receiveProfiles(players, choices = {}) {
  const added = [], updated = [], merged = [];
  for (const p of players) {
    if (rosterById(aliasOf(p.id))) {
      const known = rosterById(p.id);
      // Merged here into another player: keeps the name chosen then.
      if (known) {
        Object.assign(known, { name: p.name, color: p.color });
        if (p.guest) known.guest = true; else delete known.guest;
      }
      updated.push(p.name);
      continue;
    }
    const same = twinOf(p, choices);
    if (same) {
      if (!p.guest) delete same.guest;
      saveRoster();
      if (sameName(same.name, p.name)) {
        remapPlayerId(same.id, p.id);
        Object.assign(rosterById(p.id), { name: p.name, color: p.color });
      } else remapPlayerId(p.id, same.id);
      merged.push(p.name);
      continue;
    }
    roster.push({ ...p, id: aliasOf(p.id) });
    added.push(p.name);
  }
  saveRoster();
  return { added, updated, merged };
}

// The local player that a received, unknown one is: the one chosen, or by
// default a namesake (unless they played against each other).
function twinOf(p, choices = {}) {
  if (p.id in choices) return choices[p.id] == null ? undefined : rosterById(aliasOf(choices[p.id]));
  return roster.find((r) => sameName(r.name, p.name) && !gamesTogether(r.id, p.id).length);
}

/* ---------- Merging players ---------- */

const loadAliases = () => loadJSON(ALIASES_KEY) || {};
const aliasesText = () => { try { return localStorage.getItem(ALIASES_KEY); } catch (e) { return null; } };

// Current id of a player who may have been merged into another one.
const aliasOf = (id) => (rosterById(id) ? id : loadAliases()[id] || id);

// A page kept in memory while players were merged still holds the old ids,
// and would write them back.
let aliasesSeen = aliasesText();
const reloadIfMerged = () => { if (aliasesText() !== aliasesSeen) location.reload(); };
window.addEventListener('pageshow', (e) => { if (e.persisted) reloadIfMerged(); });
window.addEventListener('storage', (e) => { if (e.key === ALIASES_KEY) reloadIfMerged(); });

// Replaces an id in a text, as a whole word.
function replaceId(text, from, to) {
  const word = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`(^|[^A-Za-z0-9])${word}(?![A-Za-z0-9])`, 'g'), (m, before) => before + to);
}

// The games in progress, and whether something has been played in them.
const SAVED_GAMES = {
  'dix-mille-state-v1': { game: 'dix-mille', started: (s) => (s.log || []).length || s.players.some((p) => p.last != null) },
  'flechettes-state-v1': { game: 'flechettes', started: (s) => (s.log || []).length || s.players.some((p) => p.last != null) },
  'yams-state-v1': { game: 'yams', started: (s) => Object.values(s.cells || {}).some((c) => Object.keys(c).length) },
  'scoppa-state-v1': {
    game: 'scoppa',
    started: (s) => (s.manches || []).length || Object.values((s.current && s.current.points) || {}).some(Boolean) || Object.values((s.current && s.current.scopes) || {}).some(Boolean),
  },
  'poker-state-v1': { game: 'poker', started: (s) => (s.log || []).some((e) => e.k !== 'buy') },
};
const seatedIds = (s) => s.players.flatMap((p) => p.members || [p.id]);
const loadSavedGames = () => Object.entries(SAVED_GAMES)
  .map(([key, kind]) => ({ key, ...kind, state: loadJSON(key) }))
  .filter(({ state }) => state && Array.isArray(state.players));

// Names of the games two players played together, finished or in progress:
// they are then two different people and cannot be merged.
function gamesTogether(a, b) {
  const both = (ids) => ids.includes(a) && ids.includes(b);
  const past = loadHistory().filter((g) => both(g.players.map((p) => p.id)));
  const ids = new Set(past.map((g) => g.gameId));
  const now = loadSavedGames().filter(({ state, started }) => both(seatedIds(state)) && started(state) && !ids.has(state.gameId));
  return [...past.map((g) => gameInfo(g).name), ...now.map(({ game }) => tx('{0} (en cours)', GAMES[game].name))];
}

/* Before `from` becomes `to`: a saved game mentioning both must not mix them
   up. Both seated in a game not started: only one seat stays. One of them
   seated and the other gone during the game: what the latter played is left
   aside, under an id nobody has. */
function untangleSavedGames(from, to) {
  for (const { key, state } of loadSavedGames()) {
    const text = JSON.stringify(state);
    const ids = seatedIds(state);
    if (ids.includes(from) && ids.includes(to)) {
      if (state.players.some((p) => p.members)) for (const t of state.players) t.members = (t.members || []).filter((id) => id !== from);
      else state.players = state.players.filter((p) => p.id !== from);
      if (state.cells) delete state.cells[from];
      if (state.log) state.log = state.log.filter((e) => e.pid !== from);
      state.history = [];
      state.redo = [];
      saveJSON(key, state);
    } else if (ids.includes(to)) saveJSON(key, JSON.parse(replaceId(text, from, uid())));
    else if (ids.includes(from)) saveJSON(key, JSON.parse(replaceId(text, to, uid())));
  }
  const draft = loadJSON('autre-draft-v1');
  if (draft && Array.isArray(draft.players) && draft.players.includes(from) && draft.players.includes(to)) {
    draft.players = draft.players.filter((id) => id !== from);
    if (draft.scores) delete draft.scores[from];
    saveJSON('autre-draft-v1', draft);
  }
}

// Replaces a player id everywhere on this phone (games in progress, history,
// groups), and remembers it for what other phones will still send.
function remapPlayerId(from, to) {
  if (from === to) return;
  untangleSavedGames(from, to);
  for (const k of BACKUP_KEYS) {
    if (k === ALIASES_KEY) continue;
    try {
      const v = localStorage.getItem(k);
      if (v && v.includes(from)) localStorage.setItem(k, replaceId(v, from, to));
    } catch (e) { /* ignore */ }
  }
  if (loadGroups().length) saveGroups(loadGroups().map((g) => ({ ...g, members: [...new Set(g.members)] })));
  const aliases = loadAliases();
  for (const k of Object.keys(aliases)) if (aliases[k] === from) aliases[k] = to;
  aliases[from] = to;
  delete aliases[to];
  saveJSON(ALIASES_KEY, aliases);
  aliasesSeen = aliasesText();
  roster = loadJSON(ROSTER_KEY) || [];
}

// Everybody who can be merged: the roster, then the players only met in the
// finished games (deleted, or received with somebody else's games).
function knownPlayers() {
  const all = new Map(roster.map((p) => [p.id, { id: p.id, name: p.name, color: p.color, guest: !!p.guest, games: 0 }]));
  for (const g of loadHistory()) {
    for (const p of g.players) {
      if (!all.has(p.id)) all.set(p.id, { id: p.id, name: p.name, color: p.color, guest: !!p.guest, games: 0 });
      all.get(p.id).games++;
    }
  }
  return [...all.values()];
}

/* Makes a single player of several ones, with the name and color of `lookId`.
   They stay a guest only if they all were. */
function mergePlayers(ids, lookId) {
  const picked = knownPlayers().filter((p) => ids.includes(p.id));
  const look = picked.find((p) => p.id === lookId);
  const to = rosterById(lookId) ? lookId : (picked.find((p) => rosterById(p.id)) || look).id;
  let kept = rosterById(to);
  if (!kept) { kept = { id: to }; roster.push(kept); }
  Object.assign(kept, { name: look.name, color: look.color });
  if (picked.every((p) => p.guest)) kept.guest = true; else delete kept.guest;
  roster = roster.filter((p) => p.id === to || !ids.includes(p.id));
  saveRoster();
  for (const p of picked) remapPlayerId(p.id, to);
  return rosterById(to);
}
