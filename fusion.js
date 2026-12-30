'use strict';

/* Windows of the players page that make one player of several: merging
   players of this phone, and telling who the players received from another
   phone (QR codes, backup file) are here. */

// A sheet with a scrolling content between its title and its buttons.
function listSheet(title) {
  const body = sheet(title);
  body.classList.add('roster-sheet', 'merge-sheet');
  body.parentElement.classList.add('roster-overlay');
  return body;
}

function wideButton(text, cls, onClick) {
  const b = el('button', `wide-btn ${cls}`, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function playerChip(p, on, onClick) {
  const b = el('button', 'chip roster-chip' + (on ? ' on' : '') + (p.guest ? ' guest' : ''), p.name);
  b.type = 'button';
  b.style.setProperty('--pc', p.color);
  b.setAttribute('aria-pressed', on);
  b.addEventListener('click', onClick);
  return b;
}

/* ---------- Merging players of this phone ---------- */

function openMerge() {
  leaveEditor();
  const all = knownPlayers().sort((a, b) => a.name.localeCompare(b.name, LANG));
  const body = listSheet(tx('Fusionner des doublons'));
  const list = el('div', 'roster-list');
  const result = el('p', 'merge-result');
  result.setAttribute('role', 'status');
  let picked = []; // in the order they were tapped
  let look = null; // the one whose name and color stay
  const go = wideButton(tx('Fusionner'), 'primary', () => {
    const others = picked.filter((p) => p !== look).map((p) => p.name).join(', ');
    if (!confirm(tx('Fusionner {0} avec {1} ? On ne pourra plus les séparer.', others, look.name))) return;
    const kept = mergePlayers(picked.map((p) => p.id), look.id);
    closeStats();
    renderRoster();
    toast(tx('{0} : fiches fusionnées', kept.name), 2500);
  });
  const row = el('div', 'btn-row');
  row.append(go);
  body.append(el('p', 'stats-note', tx('Touche les fiches qui désignent la même personne : elles n’en feront plus qu’une, avec toutes leurs parties.')), list, result, row);

  // Two of the picked players who played together, or null.
  const clash = () => {
    for (const a of picked) {
      for (const b of picked.slice(picked.indexOf(a) + 1)) {
        const games = gamesTogether(a.id, b.id);
        if (games.length) return { a, b, games };
      }
    }
    return null;
  };

  const draw = () => {
    const top = list.scrollTop;
    list.textContent = '';
    const chips = el('div', 'chips');
    for (const p of all) {
      const b = playerChip(p, picked.includes(p), () => {
        picked = picked.includes(p) ? picked.filter((x) => x !== p) : [...picked, p];
        if (!picked.includes(look)) look = picked[0] || null;
        draw();
      });
      b.append(el('span', 'count', String(p.games)));
      b.setAttribute('aria-label', `${p.name}, ${nb(p.games, 'partie')}`);
      chips.append(b);
    }
    list.append(chips);
    const bad = clash();
    const ready = picked.length > 1 && !bad;
    if (ready) {
      const names = el('div', 'chips merge-names');
      for (const p of picked) names.append(playerChip(p, p === look, () => { look = p; draw(); }));
      list.append(el('h3', '', tx('Nom et couleur à garder')), names);
    }
    result.classList.toggle('bad', !!bad);
    if (bad) {
      result.textContent = tx('{0} et {1} ont joué ensemble ({2} : {3}) : impossible de les fusionner.', bad.a.name, bad.b.name, nb(bad.games.length, 'partie'), [...new Set(bad.games)].join(', '));
    } else if (ready) {
      const guests = picked.filter((p) => p.guest).length;
      result.textContent = tx('{0} aura {1}.', look.name, nb(picked.reduce((n, p) => n + p.games, 0), 'partie'))
        + (guests === picked.length ? tx(' Toujours invité.') : guests ? tx(' Les parties jouées comme invité compteront dans les statistiques.') : '');
    } else {
      result.textContent = picked.length ? tx('Touche au moins une autre fiche.') : tx('Le chiffre est le nombre de parties terminées.');
    }
    go.disabled = !ready;
    list.scrollTop = top;
  };
  draw();
}

/* ---------- Receiving players and games ---------- */

// Asks who each unknown player is here, then imports (see importReceived).
function openReceive(received) {
  const body = listSheet(tx('Recevoir'));
  const shared = new Set(received.shared);
  const fresh = freshGames(received);
  const past = new Set(loadHistory().flatMap((g) => g.players.map((p) => p.id)));
  const here = (p) => rosterById(aliasOf(p.id));
  const met = (id) => fresh.filter((g) => g.players.some((p) => p.id === id));
  // Those of the games not shared themselves are asked only if they bring a
  // new game and are not already in the history under their own name.
  const unknown = received.players.filter((p) => !here(p) && (shared.has(p.id) || (met(p.id).length && !past.has(p.id))));
  const known = received.players.filter((p) => here(p) && shared.has(p.id));

  const already = received.games.length - fresh.length;
  body.append(el('p', 'merge-result', tx('{0} et {1}', nb(shared.size, 'joueur'), fresh.length ? nb(fresh.length, 'nouvelle partie') : tx('aucune nouvelle partie'))
    + (already ? ` (${nb(already, 'déjà enregistrée, ignorée', 'déjà enregistrées, ignorées')})` : '')));
  if (known.length) body.append(el('p', 'stats-note', tx('Déjà ici : {0}.', known.map((p) => here(p).name).join(', '))));

  const list = el('div', 'roster-list');
  const selects = new Map();
  if (unknown.length) body.append(el('p', 'stats-note', tx('Qui est-ce sur ce téléphone ? Si la personne y est déjà sous un autre nom, choisis-la : ses parties seront réunies.')));
  for (const p of unknown) {
    const row = el('div', 'match-row');
    row.style.setProperty('--pc', p.color);
    const name = el('label', 'match-name', p.name);
    const n = met(p.id).length;
    name.append(el('small', '', shared.has(p.id) ? nb(n, 'nouvelle partie') : tx('croisé dans {0}', nb(n, 'partie'))));
    const select = el('select');
    select.id = `match-${selects.size}`;
    name.htmlFor = select.id;
    select.append(new Option(shared.has(p.id) ? tx('Nouveau joueur') : tx('Personne de ma liste'), ''));
    // Somebody met in the same game is somebody else.
    const others = new Set(met(p.id).flatMap((g) => g.players.filter((q) => q.id !== p.id).map((q) => aliasOf(q.id))));
    for (const r of [...roster].sort((a, b) => a.name.localeCompare(b.name, LANG))) {
      if (others.has(r.id) || gamesTogether(r.id, p.id).length) continue;
      select.append(new Option(tx('C’est {0}', r.name), r.id));
      if (sameName(r.name, p.name) && !select.value) select.value = r.id;
    }
    selects.set(p.id, select);
    row.append(el('span', 'match-dot'), name, select);
    list.append(row);
  }
  body.append(list);

  const error = el('p', 'merge-result bad');
  error.setAttribute('role', 'alert');
  error.hidden = true;
  list.addEventListener('change', () => { error.hidden = true; });
  const row = el('div', 'btn-row');
  row.append(wideButton(tx('Annuler|fermer'), '', closeStats), wideButton(tx('Recevoir'), 'primary', () => {
    const choices = Object.fromEntries([...selects].map(([id, s]) => [id, s.value || null]));
    // The same person cannot have two seats in a game.
    const nameOf = (id) => received.players.find((p) => p.id === id).name;
    for (const g of fresh) {
      const seen = new Map();
      for (const { id } of g.players) {
        const to = choices[id];
        if (to && seen.has(to)) {
          error.textContent = tx('{0} et {1} ont joué ensemble : ils ne peuvent pas être tous les deux {2}.', nameOf(seen.get(to)), nameOf(id), rosterById(to).name);
          error.hidden = false;
          return;
        }
        if (to) seen.set(to, id);
      }
    }
    const r = importReceived(received, choices);
    closeStats();
    const parts = [];
    if (r.added.length) parts.push(nb(r.added.length, 'joueur ajouté'));
    if (r.merged.length) parts.push(nb(r.merged.length, 'fusionné'));
    parts.push(nb(r.games, 'partie importée'));
    toast(parts.join(', '), 3000);
    renderRoster();
    renderStats();
  }));
  body.append(error, row);
}

// A backup file can be added to what is here, or replace it.
function openBackupChoice(backup, date) {
  const body = sheet(tx('Importer une sauvegarde'));
  const received = readBackup(backup);
  body.append(el('p', 'stats-headline', tx('Sauvegarde du {0}', date)),
    el('p', 'stats-note', `${nb(received.shared.length, 'joueur')}, ${nb(received.games.length, 'partie terminée')}.`));
  const box = el('div', 'stats-actions');
  box.append(
    wideButton(tx('Ajouter à ce téléphone'), 'primary', () => openReceive(received)),
    el('p', 'stats-note', tx('Garde tout ce qui est ici et y ajoute les joueurs et les parties terminées du fichier, sans doublon. Ses parties en cours et ses réglages ne sont pas repris.')),
    wideButton(tx('Tout remplacer…'), 'danger', () => {
      if (!confirm(tx('Remplacer toutes les données de ce téléphone (joueurs, parties en cours, historique) par la sauvegarde du {0} ?', date))) return;
      restoreBackup(backup);
      location.reload();
    }),
  );
  body.append(box);
}
