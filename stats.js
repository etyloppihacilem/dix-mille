'use strict';

/* End-of-game statistics: a progression line chart (hand-written SVG, no
   library) and summary tables, shown in a full-screen sheet. */

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}) {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

// Pure black would vanish on the dark surface: draw it with the text color.
const markColor = (c) => (/^#0{3}(0{3})?$/i.test(c) ? 'var(--text)' : c);

function niceStep(range, count) {
  const raw = Math.max(range, 1) / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
}

const compact = (n) => (Math.abs(n) >= 1000 ? tx('{0} k', fmt(Math.round(n / 100) / 10)) : fmt(n));

// Value of a series at turn x: its last point at or before x.
function valueAt(points, x) {
  let v = null;
  for (const [px, py] of points) if (px <= x) v = py;
  return v;
}

/* series: [{ name, color, points: [[x, y], …] }] (x = turn number, from 0)
   opts: { target, xName } */
function lineChart(series, opts = {}) {
  const W = 340, H = 210;
  const m = { l: 38, r: 10, t: 14, b: 26 };
  const all = series.flatMap((s) => s.points);
  const xMax = Math.max(1, ...all.map((p) => p[0]));
  const yMaxData = Math.max(0, ...all.map((p) => p[1]), opts.target ?? 0);
  const yMinData = Math.min(0, ...all.map((p) => p[1]));
  // Counts (wins…) get whole-number ticks.
  const yStep = opts.integer ? Math.max(1, Math.ceil(niceStep(yMaxData - yMinData, 4))) : niceStep(yMaxData - yMinData, 4);
  const yMin = Math.floor(yMinData / yStep) * yStep;
  const yMax = Math.ceil(yMaxData / yStep) * yStep || yStep;
  const X = (x) => m.l + (x / xMax) * (W - m.l - m.r);
  const Y = (y) => H - m.b - ((y - yMin) / (yMax - yMin)) * (H - m.t - m.b);

  const wrap = document.createElement('div');
  wrap.className = 'chart';
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': opts.label || tx('Progression des scores') });
  wrap.append(svg);

  // Grid and y ticks.
  for (let y = yMin; y <= yMax + 1e-9; y += yStep) {
    svg.append(svgEl('line', { x1: m.l, x2: W - m.r, y1: Y(y), y2: Y(y), class: 'grid' }));
    const t = svgEl('text', { x: m.l - 6, y: Y(y) + 3.5, class: 'tick', 'text-anchor': 'end' });
    t.textContent = compact(y);
    svg.append(t);
  }
  // X ticks: whole turns.
  const xStep = Math.max(1, Math.ceil(niceStep(xMax, 6)));
  for (let x = 0; x <= xMax; x += xStep) {
    const t = svgEl('text', { x: X(x), y: H - m.b + 15, class: 'tick', 'text-anchor': 'middle' });
    t.textContent = x;
    svg.append(t);
  }

  if (opts.target) {
    svg.append(svgEl('line', { x1: m.l, x2: W - m.r, y1: Y(opts.target), y2: Y(opts.target), class: 'target' }));
    const t = svgEl('text', { x: m.l + 4, y: Y(opts.target) - 4, class: 'tick target-label', 'text-anchor': 'start' });
    t.textContent = opts.targetLabel ?? tx('objectif {0}', fmt(opts.target));
    svg.append(t);
  }

  for (const s of series) {
    const c = markColor(s.color);
    if (s.points.length > 1) {
      const d = s.points.map(([x, y], i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join('');
      svg.append(svgEl('path', { d, class: 'line', style: `stroke: ${c}` }));
    }
    const [lx, ly] = s.points[s.points.length - 1] || [0, 0];
    svg.append(svgEl('circle', { cx: X(lx), cy: Y(ly), r: 4, class: 'dot', style: `fill: ${c}` }));
  }

  // Hover / touch: crosshair on the nearest turn and a tooltip with every value.
  const rule = svgEl('line', { y1: m.t, y2: H - m.b, class: 'rule', visibility: 'hidden' });
  const marks = series.map((s) => svgEl('circle', { r: 4.5, class: 'dot', style: `fill: ${markColor(s.color)}`, visibility: 'hidden' }));
  svg.append(rule, ...marks);
  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  tip.hidden = true;
  wrap.append(tip);

  const show = (clientX) => {
    const r = svg.getBoundingClientRect();
    const vx = ((clientX - r.left) / r.width) * W;
    const x = Math.max(0, Math.min(xMax, Math.round(((vx - m.l) / (W - m.l - m.r)) * xMax)));
    rule.setAttribute('x1', X(x));
    rule.setAttribute('x2', X(x));
    rule.setAttribute('visibility', 'visible');
    const rows = [];
    series.forEach((s, i) => {
      const v = valueAt(s.points, x);
      if (v == null) { marks[i].setAttribute('visibility', 'hidden'); return; }
      marks[i].setAttribute('cx', X(x));
      marks[i].setAttribute('cy', Y(v));
      marks[i].setAttribute('visibility', 'visible');
      rows.push([s, v]);
    });
    rows.sort((a, b) => b[1] - a[1]);
    tip.textContent = '';
    const head = document.createElement('div');
    head.className = 'chart-tip-head';
    head.textContent = `${opts.xTitle || tx('Tour')} ${x}`;
    tip.append(head);
    for (const [s, v] of rows) {
      const row = document.createElement('div');
      row.className = 'chart-tip-row';
      const key = document.createElement('span');
      key.className = 'key';
      key.style.background = markColor(s.color);
      const name = document.createElement('span');
      name.textContent = s.name;
      const val = document.createElement('strong');
      val.textContent = (opts.format || fmt)(v);
      row.append(key, name, val);
      tip.append(row);
    }
    tip.hidden = false;
    const px = (X(x) / W) * r.width;
    const left = px > r.width / 2 ? px - tip.offsetWidth - 10 : px + 10;
    tip.style.left = `${Math.max(0, left)}px`;
  };
  const hide = () => {
    rule.setAttribute('visibility', 'hidden');
    marks.forEach((d) => d.setAttribute('visibility', 'hidden'));
    tip.hidden = true;
  };
  svg.addEventListener('pointerdown', (e) => show(e.clientX));
  svg.addEventListener('pointermove', (e) => show(e.clientX));
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
  return wrap;
}

/* Horizontal bars, each labelled with its value at the tip.
   items: [{ label, value, color? }] */
function barList(items, opts = {}) {
  const box = document.createElement('div');
  box.className = 'bars';
  const max = Math.max(1, ...items.map((i) => i.value));
  for (const it of items) {
    const row = document.createElement('div');
    row.className = 'bar-row';
    const label = document.createElement('span');
    label.className = 'bar-label';
    label.textContent = it.label;
    const track = document.createElement('span');
    track.className = 'bar-track';
    const fill = document.createElement('span');
    fill.className = 'bar-fill';
    fill.style.width = `${(100 * it.value) / max}%`;
    fill.style.background = markColor(it.color || 'var(--accent)');
    track.append(fill);
    const value = document.createElement('span');
    value.className = 'bar-value';
    value.textContent = (opts.format || fmt)(it.value);
    row.append(label, track, value);
    box.append(row);
  }
  return box;
}

/* Vertical columns over time; tapping one shows its detail.
   items: [{ label, value, title }] — only some labels are printed. */
function columnChart(items) {
  const box = document.createElement('div');
  box.className = 'columns chart';
  const max = Math.max(1, ...items.map((i) => i.value));
  const plot = document.createElement('div');
  plot.className = 'columns-plot';
  const axis = document.createElement('div');
  axis.className = 'columns-axis';
  const every = Math.ceil(items.length / 6);
  items.forEach((it, i) => {
    const col = document.createElement('button');
    col.type = 'button';
    col.className = 'column';
    col.setAttribute('aria-label', it.title);
    const bar = document.createElement('span');
    bar.style.height = `${(100 * it.value) / max}%`;
    col.append(bar);
    col.addEventListener('click', () => toast(it.title, 2000));
    plot.append(col);
    const tick = document.createElement('span');
    tick.textContent = i % every === 0 ? it.label : '';
    axis.append(tick);
  });
  const top = document.createElement('span');
  top.className = 'columns-max';
  top.textContent = max;
  box.append(top, plot, axis);
  return box;
}

function legend(series) {
  const box = document.createElement('div');
  box.className = 'legend';
  for (const s of series) {
    const item = document.createElement('span');
    item.className = 'legend-item';
    const key = document.createElement('span');
    key.className = 'key';
    key.style.background = markColor(s.color);
    item.append(key, s.name);
    box.append(item);
  }
  return box;
}

/* table: { title, players: [{ name, color }], rows: [[label, ...values]] } */
function statsTable(table) {
  const wrap = document.createElement('div');
  wrap.className = 'stats-table-wrap';
  const t = document.createElement('table');
  t.className = 'stats-table';
  const head = t.createTHead().insertRow();
  head.append(document.createElement('th'));
  for (const p of table.players) {
    const th = document.createElement('th');
    th.style.setProperty('--pc', markColor(p.color));
    th.textContent = p.name;
    head.append(th);
  }
  const body = t.createTBody();
  for (const [label, ...values] of table.rows) {
    const tr = body.insertRow();
    const th = document.createElement('th');
    th.textContent = label;
    tr.append(th);
    for (const v of values) tr.insertCell().textContent = v;
  }
  wrap.append(t);
  return wrap;
}

/* ---------- Reimbursements (poker), like Tricount ---------- */

// Fewest payments settling everybody's balance: the biggest debtor pays the
// biggest creditor, and so on. balances: [{ p, v }] (v > 0: is owed money).
function settleDebts(balances) {
  const debtors = balances.filter((b) => b.v < 0).map((b) => ({ p: b.p, v: -b.v }));
  const creditors = balances.filter((b) => b.v > 0).map((b) => ({ p: b.p, v: b.v }));
  const out = [];
  while (debtors.length && creditors.length) {
    debtors.sort((a, b) => b.v - a.v);
    creditors.sort((a, b) => b.v - a.v);
    const d = debtors[0], c = creditors[0];
    const v = Math.min(d.v, c.v);
    out.push({ from: d.p, to: c.p, v, key: `${d.p.id}>${c.p.id}:${v}` });
    d.v -= v; c.v -= v;
    if (!d.v) debtors.shift();
    if (!c.v) creditors.shift();
  }
  return out;
}

const euros = (cents) => (cents / 100).toLocaleString(LOCALE, { style: 'currency', currency: 'EUR' });

/* Balances and reimbursements of a poker game, as in Tricount: a bar per
   player, then who pays whom, each payment ticked once done, and a summary
   to share. opts: { balances: [{ p, v }] in chips, chipValue (cents),
   paid: { key: true }, onPaid(paid), title } */
function settlementView(opts) {
  const box = document.createElement('div');
  box.className = 'settle';
  const amount = (chips) => (opts.chipValue ? euros(chips * opts.chipValue) : nb(chips, 'jeton'));
  const sign = (v) => (v > 0 ? '+' : v < 0 ? '−' : '');
  const paid = { ...(opts.paid || {}) };
  const max = Math.max(1, ...opts.balances.map((b) => Math.abs(b.v)));

  const bars = document.createElement('div');
  bars.className = 'settle-bars';
  for (const b of [...opts.balances].sort((x, y) => y.v - x.v)) {
    const row = document.createElement('div');
    row.className = 'settle-bar' + (b.v > 0 ? ' pos' : b.v < 0 ? ' neg' : '');
    row.style.setProperty('--pc', markColor(b.p.color));
    const name = document.createElement('span');
    name.className = 'settle-name';
    name.textContent = b.p.name;
    const track = document.createElement('span');
    track.className = 'settle-track';
    const fill = document.createElement('span');
    fill.className = 'settle-fill';
    fill.style.width = `${(50 * Math.abs(b.v)) / max}%`;
    track.append(fill);
    const val = document.createElement('span');
    val.className = 'settle-val';
    val.textContent = sign(b.v) + amount(Math.abs(b.v));
    row.append(name, track, val);
    bars.append(row);
  }
  box.append(bars);

  const list = document.createElement('div');
  list.className = 'settle-list';
  const debts = settleDebts(opts.balances);
  const status = document.createElement('p');
  status.className = 'stats-note';
  const update = () => {
    const left = debts.filter((d) => !paid[d.key]).length;
    status.textContent = !debts.length ? tx('Personne ne doit rien : tout le monde repart à l’équilibre.')
      : left ? tx('{0} à faire sur {1} · touche-en un une fois réglé.', nb(left, 'remboursement'), debts.length)
        : tx('Tout est remboursé 🎉');
  };
  for (const d of debts) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'settle-pay' + (paid[d.key] ? ' done' : '');
    const who = document.createElement('span');
    who.className = 'settle-who';
    const from = document.createElement('strong');
    from.textContent = d.from.name;
    const to = document.createElement('strong');
    to.textContent = d.to.name;
    who.append(from, tx(' doit à '), to);
    const val = document.createElement('span');
    val.className = 'settle-amount';
    val.textContent = amount(d.v);
    const tick = document.createElement('span');
    tick.className = 'settle-tick';
    tick.textContent = '✓';
    row.append(who, val, tick);
    row.addEventListener('click', () => {
      if (paid[d.key]) delete paid[d.key]; else paid[d.key] = true;
      row.classList.toggle('done', !!paid[d.key]);
      update();
      if (opts.onPaid) opts.onPaid({ ...paid });
    });
    list.append(row);
  }
  update();
  box.append(list, status);

  const text = () => [
    opts.title || tx('Poker'),
    ...(opts.chipValue ? [tx('1 jeton = {0}', euros(opts.chipValue))] : []),
    '',
    tx('Soldes :'),
    ...[...opts.balances].sort((x, y) => y.v - x.v).map((b) => tx('• {0} : {1}{2}', b.p.name, sign(b.v), amount(Math.abs(b.v)))),
    '',
    debts.length ? tx('Remboursements :') : tx('Personne ne doit rien.'),
    ...debts.map((d) => tx('• {0} → {1} : {2}{3}', d.from.name, d.to.name, amount(d.v), paid[d.key] ? ' ✓' : '')),
  ].join('\n');
  const share = document.createElement('button');
  share.type = 'button';
  share.className = 'wide-btn settle-share';
  share.textContent = tx('📤 Partager le récap');
  share.addEventListener('click', async () => {
    const t = text();
    try {
      if (navigator.share) { await navigator.share({ title: opts.title || tx('Poker'), text: t }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(t); toast(tx('Récap copié')); } catch (e) { toast(tx('Copie impossible')); }
  });
  box.append(share);
  return box;
}

/* opts: { title, headline, series, chart: { target, xName, xTitle },
           chartNote, tables: [...], lists: [{ title, items }], onNewGame } */
function openStats(opts) {
  closeStats();
  const overlay = document.createElement('div');
  overlay.className = 'stats-overlay';
  overlay.id = 'statsOverlay';
  const sheet = document.createElement('div');
  sheet.className = 'stats-sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', opts.title);

  const head = document.createElement('div');
  head.className = 'stats-head';
  const h = document.createElement('h2');
  h.textContent = opts.title;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'icon-btn';
  close.textContent = '✕';
  close.setAttribute('aria-label', tx('Fermer'));
  close.addEventListener('click', closeStats);
  head.append(h, close);
  sheet.append(head);

  if (opts.headline) {
    const p = document.createElement('p');
    p.className = 'stats-headline';
    p.textContent = opts.headline;
    sheet.append(p);
  }

  const section = (title) => {
    const h3 = document.createElement('h3');
    h3.textContent = title;
    sheet.append(h3);
  };

  // Blocks shown first (poker: reimbursements).
  for (const block of opts.blocks || []) {
    section(block.title);
    sheet.append(block.el);
  }

  section(tx('Progression'));
  if (opts.series && opts.series.some((s) => s.points.length > 1)) {
    if (opts.series.length > 1) sheet.append(legend(opts.series));
    sheet.append(lineChart(opts.series, opts.chart));
    const hint = document.createElement('p');
    hint.className = 'stats-note';
    const unit = opts.chart?.xName || tx('tour');
    hint.textContent = tx('{0} à chaque {1} (axe horizontal) · touche le graphique pour le détail.', opts.chart?.yName || tx('Score cumulé'), unit);
    sheet.append(hint);
  } else {
    const p = document.createElement('p');
    p.className = 'stats-note';
    p.textContent = opts.chartNote || tx('Pas encore assez de tours pour tracer la progression.');
    sheet.append(p);
  }

  for (const table of opts.tables || []) {
    section(table.title);
    sheet.append(statsTable(table));
  }

  // Free lines under a title (poker: who pays whom).
  for (const list of opts.lists || []) {
    section(list.title);
    const ul = document.createElement('ul');
    ul.className = 'stats-list';
    for (const item of list.items) {
      const li = document.createElement('li');
      li.textContent = item;
      ul.append(li);
    }
    sheet.append(ul);
  }

  const actions = document.createElement('div');
  actions.className = 'stats-actions';
  if (opts.onNewGame) {
    const ng = document.createElement('button');
    ng.type = 'button';
    ng.className = 'wide-btn danger';
    ng.textContent = tx('Nouvelle partie');
    ng.addEventListener('click', () => { closeStats(); opts.onNewGame(); });
    actions.append(ng);
  }
  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'wide-btn primary';
  back.textContent = opts.closeLabel || tx('Revenir à la partie');
  back.addEventListener('click', closeStats);
  actions.append(back);
  sheet.append(actions);

  overlay.append(sheet);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeStats(); });
  document.body.append(overlay);
}

function closeStats() {
  const o = document.getElementById('statsOverlay');
  if (o) o.remove();
}

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeStats(); });
