'use strict';

/* Rules of each game, opened by the (?) button next to its name
   (#rulesBtn, whose data-rules names the game).
   A section has a title and lines and / or a table (first row: headings).
   Written in French; each text has its English line in en.js. */

const RULES = {
  'dix-mille': {
    title: 'Règles du dix-mille',
    sections: [
      {
        title: 'Points minimum',
        table: [
          ['Moment', 'Il faut'],
          ['Pour entrer', '250'],
          ['Pour valider, avant 5 000', '250'],
          ['Pour valider, à partir de 5 000', '500'],
        ],
      },
      {
        title: 'Valeur des dés',
        table: [
          ['Dé', 'Seul', '3 fois', '4 fois', '5 fois'],
          ['1', '100', '1 000', '2 000', '10 000'],
          ['2', '–', '200', '400', '2 000'],
          ['3', '–', '300', '600', '3 000'],
          ['4', '–', '400', '800', '4 000'],
          ['5', '50', '500', '1 000', '5 000'],
          ['6', '–', '600', '1 200', '6 000'],
        ],
        lines: ['4 dés identiques valent le double du brelan.', 'La suite de 5 dés vaut 1 500 points.'],
      },
      {
        title: 'Pendant la partie',
        lines: [
          'On est obligé de relancer quand tous les dés sont mis de côté.',
          'Si on est entré, on peut reprendre le score marqué par le joueur précédent.',
        ],
      },
      {
        title: 'À 10 000',
        lines: [
          'On peut reprendre le score de celui qui vient de dépasser 10 000, et la main peut être passée.',
          'Un joueur arrivé à 10 000 ne peut pas rejouer.',
        ],
      },
    ],
  },
  yams: {
    title: 'Règles du yams',
    sections: [
      {
        title: 'Déroulement',
        lines: [
          'À chaque tour, on remplit une case de sa colonne, ou on en barre une (0 point).',
          'La partie s’arrête quand la grille est pleine : le plus gros total gagne.',
        ],
      },
      {
        title: 'Haut de la feuille',
        lines: [
          'De l’as au 6 : le total des dés de cette valeur (trois 4 = 12).',
          'Bonus de 35 points à partir de 63 en haut.',
        ],
      },
      {
        title: 'Bas de la feuille',
        table: [
          ['Case', 'Points'],
          ['Brelan (3 dés identiques)', 'total des 5 dés'],
          ['Carré (4 dés identiques)', 'total des 5 dés'],
          ['Full (brelan + paire)', '25'],
          ['Petite suite (4 dés)', '30'],
          ['Grande suite (5 dés)', '40'],
          ['Yams (5 dés identiques)', '50'],
          ['Chance', 'total des 5 dés'],
        ],
      },
    ],
  },
  scoppa: {
    title: 'Règles de la scoppa',
    sections: [
      {
        title: 'Début de partie',
        table: [
          ['Joueurs', 'Équipes', 'Cartes', 'Donnes'],
          ['2', 'chacun pour soi', '3', '6'],
          ['3', 'chacun pour soi', '3', '4'],
          ['4', '2 équipes de 2', '3', '3'],
          ['6', '2 équipes de 3', '3', '2'],
        ],
        lines: [
          'Avec 40 cartes : 3 à chacun, puis 4 cartes visibles sur la table.',
          'Quand les mains sont vides, on redonne 3 cartes à chacun, sans en remettre sur la table.',
          'S’il y a 3 ou 4 rois sur la table au départ, on redistribue tout.',
          'En équipes, les partenaires ne sont pas côte à côte.',
          'À 2, l’adversaire du donneur commence. À plus de 2, c’est le joueur à droite du donneur, et on tourne vers la droite.',
          'Variante à 4, le scopone : 9 cartes à chacun et 4 sur la table, en une seule donne.',
        ],
      },
      {
        title: 'Points d’une manche',
        table: [
          ['Point', 'Pour qui', 'Vaut'],
          ['Carte', 'le plus de cartes', '1'],
          ['Denari', 'le plus de denari', '1'],
          ['Settebello', 'le 7 de denari', '1'],
          ['Primiera', 'la meilleure primiera', '1'],
          ['Scopa', 'chaque table vidée', '1'],
        ],
        lines: ['En cas d’égalité, personne ne marque le point.'],
      },
      {
        title: 'Primiera',
        lines: ['On additionne sa meilleure carte de chaque couleur. S’il manque une couleur, on ne peut pas la gagner.'],
        table: [
          ['Carte', 'Valeur'],
          ['7', '21'],
          ['6', '18'],
          ['1', '16'],
          ['5', '15'],
          ['4', '14'],
          ['3', '13'],
          ['2', '12'],
          ['Têtes', '10'],
        ],
      },
      {
        title: 'Fin de partie',
        lines: ['On joue en 11, 16, 21 ou 31 points (menu Équipes). L’équipe seule en tête à ce score ou au-delà gagne ; à égalité, on continue.'],
      },
    ],
  },
  flechettes: {
    title: 'Règles des fléchettes',
    sections: [
      {
        title: 'Déroulement',
        lines: [
          'Chacun part de 301, 501 ou 701 (menu Joueurs).',
          'Le total de chaque volée est retiré du score : 180 au maximum.',
        ],
      },
      {
        title: 'Pour finir',
        lines: [
          'Le premier à arriver exactement à 0 gagne.',
          'Une volée qui ferait passer sous 0 est annulée, et la main passe au joueur suivant.',
        ],
      },
    ],
  },
  poker: {
    title: 'Règles du poker',
    sections: [
      {
        title: 'Combinaisons, de la plus forte à la plus faible',
        table: [
          ['Combinaison', 'Cartes'],
          ['Quinte flush royale', '10 à l’as, même couleur'],
          ['Quinte flush', 'suite de même couleur'],
          ['Carré', '4 de même valeur'],
          ['Full', 'brelan + paire'],
          ['Couleur', '5 de même couleur'],
          ['Quinte', '5 qui se suivent'],
          ['Brelan', '3 de même valeur'],
          ['Double paire', '2 paires'],
          ['Paire', '2 de même valeur'],
          ['Carte haute', 'la plus forte'],
        ],
        lines: ['On garde les 5 meilleures cartes parmi ses 2 cartes et les 5 du tableau.'],
      },
      {
        title: 'Une main',
        lines: [
          'Les deux joueurs après le donneur (D) posent la petite et la grosse blinde. À deux, le donneur pose la petite.',
          'On mise avant le flop (3 cartes), puis après le flop, la turn (4ᵉ carte) et la river (5ᵉ carte).',
          'À son tour, on passe parole si personne n’a misé, ou on suit, relance, fait tapis ou se couche.',
          'Un tour de mises finit quand tous ceux encore en jeu ont parlé et misé autant (sauf ceux à tapis).',
          'À l’abattage, la meilleure main gagne le pot. À égalité, il est partagé.',
        ],
      },
      {
        title: 'Tapis et pots annexes',
        lines: [
          'Un joueur à tapis ne peut gagner de chaque adversaire que ce qu’il a lui-même misé.',
          'Le reste forme un pot annexe, pour ceux qui ont misé plus. Il est donné avant le pot principal.',
        ],
      },
    ],
  },
};

// A text of the rules in the language of the app ('1 000' is a number).
const ruleText = (text) => (/^\d{1,3}( \d{3})+$/.test(text) ? fmt(Number(text.replace(/ /g, ''))) : tx(text));

function rulesTable(rows) {
  const wrap = document.createElement('div');
  wrap.className = 'stats-table-wrap';
  const table = document.createElement('table');
  table.className = 'stats-table rules-table';
  rows.forEach((cells, i) => {
    const tr = document.createElement('tr');
    cells.forEach((text, j) => {
      const cell = document.createElement(i === 0 || j === 0 ? 'th' : 'td');
      if (cell.tagName === 'TH') cell.scope = i === 0 ? 'col' : 'row';
      cell.textContent = ruleText(text);
      tr.append(cell);
    });
    (i === 0 ? table.createTHead() : table.tBodies[0] || table.createTBody()).append(tr);
  });
  wrap.append(table);
  return wrap;
}

function openRules(rules) {
  closeStats();
  const overlay = document.createElement('div');
  overlay.className = 'stats-overlay';
  overlay.id = 'statsOverlay';
  const sheet = document.createElement('div');
  sheet.className = 'stats-sheet rules-sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', tx(rules.title));
  sheet.tabIndex = -1;

  const head = document.createElement('div');
  head.className = 'stats-head';
  const h = document.createElement('h2');
  h.textContent = tx(rules.title);
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'icon-btn';
  close.textContent = '✕';
  close.setAttribute('aria-label', tx('Fermer'));
  close.addEventListener('click', closeStats);
  head.append(h, close);
  sheet.append(head);

  for (const s of rules.sections) {
    const h3 = document.createElement('h3');
    h3.textContent = tx(s.title);
    sheet.append(h3);
    if (s.table) sheet.append(rulesTable(s.table));
    if (s.lines) {
      const ul = document.createElement('ul');
      ul.className = 'stats-list';
      for (const line of s.lines) {
        const li = document.createElement('li');
        li.textContent = ruleText(line);
        ul.append(li);
      }
      sheet.append(ul);
    }
  }

  // Keys typed while reading must not reach the keypad of the game.
  sheet.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
  overlay.append(sheet);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeStats(); });
  document.body.append(overlay);
  sheet.focus({ preventScroll: true });
}

{
  const btn = $('#rulesBtn');
  btn.addEventListener('click', () => openRules(RULES[btn.dataset.rules]));
}
