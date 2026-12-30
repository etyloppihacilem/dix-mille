'use strict';

/* Sending players with their finished games from one phone to another by QR
   codes, without duplicating a game already known.

   Bundle (before compression), every repeated string stored once:
     { v: 2,
       p: [[id, name, 'rrggbb', guest 0|1], …],   players met in the games
       m: [index in p, …],                         players being shared
       k: ['yams', 'autre:Tarot', …],              kinds of games
       s: ['Alice & Chloé', …],                    scoppa team names
       g: [[gameId, kind, minutes since 1970, flags,
            [[player, score, turns, team or -1, longest run of 0], …], [winner, …], target, cents per chip], …],
       r: [[group id, name, [index in p, …]], …] }  groups, global synchronisation only
   (trailing entries left out when empty).
   flags: 1 = lowest score wins, 2 = single winner, 4 = points (other games).
   The turn-by-turn progression and the yams sheet stay on the phone that
   played the game, to keep the QR codes few.
   The JSON is deflated, base64url-encoded and cut into frames
     FDS2|transfer|index|count|z|data
   (z = 1 when deflated) shown one after the other as QR codes. */

const FRAME_PREFIX = 'FDS2|';
const FRAME_SIZE = 480; // characters of data per QR code: dense enough, still easy to read on a screen

/* ---------- Building a bundle ---------- */

// The shared players and their games; with `everything`, every game of the
// history (global synchronisation), whoever played it.
function buildBundle(sharedIds, everything = false) {
  const shared = new Set(sharedIds);
  const games = loadHistory().filter((g) => everything || g.players.some((p) => shared.has(p.id)));
  const p = [], pIdx = new Map();
  const k = [], kIdx = new Map();
  const s = [], sIdx = new Map();
  const idx = (list, map, key, value) => {
    if (!map.has(key)) { map.set(key, list.length); list.push(value); }
    return map.get(key);
  };
  const player = (q) => {
    const r = rosterById(q.id);
    const name = r ? r.name : q.name;
    const color = (r ? r.color : q.color) || '#888888';
    const guest = r ? !!r.guest : !!q.guest;
    return idx(p, pIdx, q.id, [q.id, name, color.replace('#', ''), guest ? 1 : 0]);
  };
  for (const id of sharedIds) player({ id });
  const g = games.map((game) => {
    const flags = (game.lowWins ? 1 : 0) | (game.mode === 'winner' ? 2 : 0) | (game.mode === 'points' ? 4 : 0);
    const entries = game.players.map((q) => {
      const e = [player(q), q.score];
      const team = q.team ? idx(s, sIdx, q.team, q.team) : -1;
      if (q.turns || team >= 0 || q.dry) e.push(q.turns || 0);
      if (team >= 0 || q.dry) e.push(team);
      if (q.dry) e.push(q.dry);
      return e;
    });
    const winners = game.winners.map((id) => pIdx.get(id)).filter((i) => i != null);
    const row = [game.gameId, idx(k, kIdx, gameKey(game), gameKey(game)), Math.round(game.endedAt / 60000), flags, entries, winners];
    if (game.target || game.chipValue) row.push(game.target || 0);
    if (game.chipValue) row.push(game.chipValue);
    return row;
  });
  const bundle = { v: 2, p, m: sharedIds.map((id) => pIdx.get(id)), k, s, g };
  const groups = everything ? activeGroups() : [];
  if (groups.length) bundle.r = groups.map((x) => [x.id, x.name, x.members.map((id) => pIdx.get(id)).filter((i) => i != null)]);
  return { bundle, games: games.length };
}

/* ---------- Bytes, compression, frames ---------- */

const toBase64Url = (bytes) => {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromBase64Url = (text) => {
  const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

async function pipeBytes(bytes, stream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

// QR code texts carrying the bundle.
async function bundleFrames(bundle) {
  let bytes = new TextEncoder().encode(JSON.stringify(bundle));
  let z = 0;
  if (window.CompressionStream) {
    try { bytes = await pipeBytes(bytes, new CompressionStream('deflate-raw')); z = 1; } catch (e) { /* sent as is */ }
  }
  const data = toBase64Url(bytes);
  const count = Math.max(1, Math.ceil(data.length / FRAME_SIZE));
  const transfer = Math.random().toString(36).slice(2, 6);
  return Array.from({ length: count }, (_, i) => `${FRAME_PREFIX}${transfer}|${i}|${count}|${z}|${data.slice(i * FRAME_SIZE, (i + 1) * FRAME_SIZE)}`);
}

function parseFrame(text) {
  if (!text || !text.startsWith(FRAME_PREFIX)) return null;
  const [, transfer, i, count, z, data] = text.split('|');
  const index = Number(i), total = Number(count);
  if (!transfer || !Number.isInteger(index) || !Number.isInteger(total) || index < 0 || index >= total || data == null) return null;
  return { transfer, index, total, z: z === '1', data };
}

// Collects frames read in any order; `complete()` once they all arrived.
function frameCollector() {
  let transfer = null, parts = [], z = false;
  return {
    add(frame) {
      if (frame.transfer !== transfer) { transfer = frame.transfer; parts = new Array(frame.total).fill(null); z = frame.z; }
      parts[frame.index] = frame.data;
    },
    received: () => parts.filter((x) => x != null).length,
    total: () => parts.length,
    complete: () => parts.length > 0 && parts.every((x) => x != null),
    async bundle() {
      let bytes = fromBase64Url(parts.join(''));
      if (z) {
        if (!window.DecompressionStream) throw new Error(tx('Navigateur trop ancien pour lire cet envoi'));
        bytes = await pipeBytes(bytes, new DecompressionStream('deflate-raw'));
      }
      const bundle = JSON.parse(new TextDecoder().decode(bytes));
      if (!bundle || bundle.v !== 2 || !Array.isArray(bundle.p) || !Array.isArray(bundle.g)) throw new Error(tx('Envoi illisible'));
      return bundle;
    },
  };
}

/* ---------- Reading a bundle ---------- */

/* What is received from another phone, from QR codes or from a backup file:
     { players: [{ id, name, color, guest }],  everybody met in the games
       shared: [ids],                          those joining the list of players
       games: [records of the history],
       groups: [{ id, name, members }] } */

function readBundle(bundle) {
  const players = bundle.p.map(([id, name, color, guest]) => ({ id, name: String(name).slice(0, 20), color: `#${color}`, ...(guest ? { guest: true } : {}) }));
  const games = bundle.g.map(([gameId, kind, minutes, flags, entries, winners, target, chipValue]) => {
    const key = bundle.k[kind] || '';
    const rec = {
      gameId,
      game: key.startsWith('autre:') ? 'autre' : key,
      endedAt: minutes * 60000,
      players: entries.map(([pi, score, turns, team, dry]) => ({
        ...players[pi], score,
        ...(turns ? { turns } : {}),
        ...(team != null && team >= 0 ? { team: bundle.s[team] } : {}),
        ...(dry ? { dry } : {}),
      })),
      winners: winners.map((pi) => players[pi].id),
    };
    if (key.startsWith('autre:')) rec.title = key.slice(6);
    if (target) rec.target = target;
    if (chipValue) rec.chipValue = chipValue;
    if (flags & 1) rec.lowWins = true;
    if (flags & 2) rec.mode = 'winner';
    if (flags & 4) rec.mode = 'points';
    return rec;
  });
  return {
    players,
    shared: bundle.m.map((i) => players[i]).filter(Boolean).map((p) => p.id),
    games,
    groups: (bundle.r || []).map(([id, name, members]) => ({ id, name: String(name).slice(0, 20), members: members.map((i) => players[i].id) })),
  };
}

// The players, finished games and groups of a backup file.
function readBackup(backup) {
  const get = (key) => {
    try { const v = JSON.parse(backup.data[key]); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  };
  const list = get(ROSTER_KEY).filter((p) => p && p.id && p.name);
  const games = get(HISTORY_KEY).filter((g) => g && g.gameId && Array.isArray(g.players) && Array.isArray(g.winners));
  const players = new Map(list.map((p) => [p.id, p]));
  for (const g of games) for (const p of g.players) if (!players.has(p.id)) players.set(p.id, p);
  return {
    players: [...players.values()].map(({ id, name, color, guest }) => ({ id, name, color, ...(guest ? { guest: true } : {}) })),
    shared: list.map((p) => p.id),
    games,
    groups: get(GROUPS_KEY),
  };
}

// Games not already in the history.
function freshGames(received) {
  const known = new Set(loadHistory().map((g) => g.gameId));
  return received.games.filter((g) => !known.has(g.gameId));
}

const importBundle = (bundle, choices) => importReceived(readBundle(bundle), choices);

/* Imports the shared players (as profiles, see receiveProfiles) and every
   game not already known. The other players of those games are matched the
   same way with this phone's players (`choices`, else by name), otherwise
   kept in the games under their own name. */
function importReceived(received, choices = {}) {
  const shared = new Set(received.shared);
  const profiles = receiveProfiles(received.players.filter((p) => shared.has(p.id)), choices);
  const past = new Set(loadHistory().flatMap((g) => g.players.map((p) => p.id)));
  const local = new Map(); // received id -> id here
  for (const p of received.players) {
    let id = aliasOf(p.id);
    // Already in the history under their own name: they keep it.
    if (!shared.has(p.id) && !rosterById(id) && (p.id in choices || !past.has(id))) {
      const same = twinOf(p, choices);
      if (same) {
        // Chosen by hand: remembered for the next time.
        if (p.id in choices) remapPlayerId(p.id, same.id);
        id = same.id;
      }
    }
    local.set(p.id, id);
  }

  const history = loadHistory();
  const fresh = freshGames(received);
  for (const g of fresh) {
    // Two players of a same game never become one.
    const ids = new Map();
    for (const { id } of g.players) {
      const here = local.get(id) || id;
      ids.set(id, [...ids.values()].includes(here) ? id : here);
    }
    const rec = {
      ...g,
      players: g.players.map((p) => {
        const r = rosterById(ids.get(p.id));
        const { guest, ...rest } = p;
        return { ...rest, id: ids.get(p.id), ...(r ? { name: r.name, color: r.color } : {}), ...((r ? r.guest : guest) ? { guest: true } : {}) };
      }),
      winners: g.winners.map((id) => ids.get(id) || id),
    };
    if (g.paid) {
      // Reimbursements are kept under "from>to:amount".
      rec.paid = Object.fromEntries(Object.entries(g.paid).map(([key, v]) => {
        const [from, rest] = key.split('>');
        const [to, amount] = (rest || '').split(':');
        return [`${ids.get(from) || from}>${ids.get(to) || to}:${amount}`, v];
      }));
    }
    history.push(rec);
  }
  saveHistory(history);
  if (received.groups.length) {
    receiveGroups(received.groups.map((g) => ({ ...g, members: [...new Set(g.members.map((id) => local.get(id) || id))] })));
  }
  return { ...profiles, games: fresh.length, already: received.games.length - fresh.length };
}

/* Merges the groups of another phone: same id or same name, same group, with
   the members of both. They stay hidden here as long as groups are off. */
function receiveGroups(received) {
  const groups = loadGroups();
  for (const r of received) {
    const known = groups.find((g) => g.id === r.id) || groups.find((g) => sameName(g.name, r.name));
    if (known) known.members = [...new Set([...known.members, ...r.members])];
    else groups.push(r);
  }
  saveGroups(groups);
}
