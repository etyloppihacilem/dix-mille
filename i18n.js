'use strict';

/* Language of the app: French, in which it is written, or English.
   Loaded first (after en.js), before the page shows anything.
   - tx('Texte {0}', value): the French text is the key of its translation
     in en.js. Two meanings of one French word: tx('Tapis|pile'), whose part
     after the | is never shown.
   - nb(3, 'partie'): a number and its noun, in the singular.
   - the texts written in the HTML pages are translated in place, below.
   What is saved on the phone never depends on the language, except the names
   given to new players and teams. */

const LANG_KEY = 'lang';

// 'auto' follows the phone; 'fr' / 'en' force the language on every page.
function langChoice() {
  try {
    const l = localStorage.getItem(LANG_KEY);
    return l === 'fr' || l === 'en' ? l : 'auto';
  } catch (e) { return 'auto'; }
}

// The first of the phone's languages that the app speaks, else English.
const phoneLang = () => (navigator.languages || [navigator.language])
  .map((l) => String(l).slice(0, 2).toLowerCase())
  .find((l) => l === 'fr' || l === 'en') || 'en';

const currentLang = () => (langChoice() === 'auto' ? phoneLang() : langChoice());

function setLangChoice(choice) {
  try {
    if (choice === 'auto') localStorage.removeItem(LANG_KEY);
    else localStorage.setItem(LANG_KEY, choice);
  } catch (e) { /* ignore */ }
}

const LANG = currentLang();
// Numbers and dates: in English, the phone's own variant (12/30 or 30/12).
const LOCALE = LANG === 'fr' ? 'fr-FR' : (navigator.languages || []).find((l) => /^en-/i.test(l)) || 'en-GB';
const DECIMAL = LANG === 'fr' ? ',' : '.';

function tx(text, ...values) {
  const found = LANG === 'en' ? EN[text] : null;
  return (found ?? text.replace(/\|[^|]*$/, '')).replace(/\{(\d)\}/g, (m, i) => values[i] ?? '');
}

/* `n` followed by a noun given in the singular. French plural: an s to each
   word, unless `many` is given. English: an s to the translation, unless
   en.js gives both forms ('match|matches'). */
function nb(n, one, many) {
  const abs = Math.abs(n);
  let word;
  if (LANG === 'en') {
    const [single, several] = (EN[one] ?? one).split('|');
    word = abs === 1 ? single : several ?? `${single}s`;
  } else word = abs > 1 ? many ?? one.split(' ').map((w) => `${w}s`).join(' ') : one;
  return `${n.toLocaleString(LOCALE)} ${word}`;
}

// What follows the number of a place: 1er, 2e… or 1st, 2nd, 3rd, 4th…
function ordinalMark(n) {
  if (LANG === 'fr') return n === 1 ? 'er' : 'e';
  if (n % 100 >= 11 && n % 100 <= 13) return 'th';
  return ['th', 'st', 'nd', 'rd'][n % 10] || 'th';
}

/* ---------- Texts written in the pages ---------- */

document.documentElement.lang = LANG;
if (LANG === 'en') {
  // Keys of en.js have plain single spaces.
  const swap = (text) => EN[text.replace(/\s+/g, ' ').trim()];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (/^(SCRIPT|STYLE)$/.test(node.parentNode.nodeName)) continue;
    const english = swap(node.data);
    if (english) node.data = english;
  }
  for (const attr of ['title', 'aria-label', 'placeholder']) {
    document.querySelectorAll(`[${attr}]`).forEach((e) => {
      const english = swap(e.getAttribute(attr));
      if (english) e.setAttribute(attr, english);
    });
  }
  document.title = swap(document.title) || document.title;
  // Name of the app once installed (same app: only the texts differ).
  document.querySelectorAll('meta[name=apple-mobile-web-app-title]').forEach((m) => { m.content = swap(m.content) || m.content; });
  document.querySelectorAll('link[rel=manifest]').forEach((l) => { l.href = 'manifest-en.webmanifest'; });
}

// A page kept in memory while the language was changed.
window.addEventListener('pageshow', (e) => { if (e.persisted && currentLang() !== LANG) location.reload(); });
