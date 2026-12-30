'use strict';

/* Home page: offers to install the app, once per device, then from the
   settings. Same behaviour as QRprotec:
   - Chrome / Edge: one button opens the browser's own install window
     (beforeinstallprompt, waited for a few seconds);
   - another browser on a phone: the button reopens the page in Chrome or
     Safari, the ones that can install, on this same window (?install=1);
   - Safari, or no window from the browser: the steps to follow. */

// Per device: deliberately not in BACKUP_KEYS.
const INSTALL_KEY = 'install-offered';
const INSTALL_WAIT_MS = 5000;
const OPEN_IN = { android: 'Chrome', ios: 'Safari' };

const INSTALL_STEPS = {
  android: [
    tx('Touche le menu <b>⋮</b> en haut à droite.'),
    tx('Choisis <b>Installer l’application</b> (ou <b>Ajouter à l’écran d’accueil</b>).'),
    tx('Confirme avec <b>Installer</b>.'),
  ],
  ios: [
    tx('Touche <b>Partager</b> (carré avec une flèche vers le haut) ; si tu ne le vois pas, il est derrière le bouton <b>⋯</b>.'),
    tx('Fais défiler et choisis <b>Sur l’écran d’accueil</b>.'),
    tx('Touche <b>Ajouter</b>.'),
  ],
  desktop: [
    tx('Dans Chrome ou Edge, clique sur l’icône d’installation à droite de la barre d’adresse.'),
    tx('Confirme avec <b>Installer</b>.'),
    tx('Sur Mac avec Safari : menu <b>Fichier</b>, puis <b>Ajouter au Dock</b>.'),
  ],
};

function deviceKind() {
  const ua = navigator.userAgent;
  // Recent iPads present themselves as a Mac, but with a touch screen.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  return /Android/.test(ua) ? 'android' : 'desktop';
}

// Phone browsers that cannot install the app themselves.
function otherBrowser(kind) {
  const ua = navigator.userAgent;
  if (kind === 'android') return !/Chrome\//.test(ua) || /SamsungBrowser|EdgA|OPR\/|YaBrowser|Firefox|; wv\)/.test(ua);
  if (kind === 'ios') return /CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|FBAN|FBAV|Instagram|Line\//.test(ua);
  return false;
}

function openInUrl(kind) {
  const rest = `${location.host}${location.pathname}?install=1`;
  return kind === 'ios' ? `x-safari-https://${rest}` : `intent://${rest}#Intent;scheme=https;package=com.android.chrome;end`;
}

const installer = {
  prompt: null, // the browser's window, usable once
  overlay: null,
  waitUntil: 0,
  openFailed: false,
  // Firefox on a computer cannot install web apps.
  possible: window.isSecureContext && !isStandalone() &&
    !(deviceKind() === 'desktop' && /Firefox\//.test(navigator.userAgent)),
};

function closeInstall() {
  if (installer.overlay) installer.overlay.remove();
  installer.overlay = null;
}

function openInstall() {
  if (!installer.possible || installer.overlay) return;
  try { localStorage.setItem(INSTALL_KEY, '1'); } catch (e) { /* ignore */ }
  const overlay = document.createElement('div');
  overlay.className = 'stats-overlay';
  overlay.id = 'installOverlay';
  overlay.innerHTML = '<div class="stats-sheet install-sheet" role="dialog" aria-modal="true" aria-labelledby="installTitle"></div>';
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeInstall(); });
  installer.overlay = overlay;
  installer.openFailed = false;
  installer.waitUntil = Date.now() + INSTALL_WAIT_MS;
  setTimeout(renderInstall, INSTALL_WAIT_MS + 50);
  renderInstall();
  document.body.append(overlay);
}

function renderInstall() {
  if (!installer.overlay) return;
  const kind = deviceKind();
  const other = otherBrowser(kind);
  const reopen = other && !installer.openFailed;
  const waiting = !installer.prompt && !other && kind !== 'ios' && Date.now() < installer.waitUntil;
  const oneTap = !!installer.prompt || reopen || waiting;
  // Safari's app, and another browser, start empty: their storage is separate.
  const moves = (kind === 'ios' || other) && (loadJSON('roster-v1') || []).length > 0;

  const sheet = installer.overlay.firstElementChild;
  sheet.innerHTML = `
    <img class="install-icon" src="icons/icon-192.png" alt="" width="72" height="72">
    <h2 id="installTitle">${tx('Installe l’application')}</h2>
    <p>${kind === 'desktop' ? tx('Elle s’ouvre dans sa propre fenêtre, même sans réseau.')
      : tx('Son icône rejoint tes autres applis : les scores s’ouvrent en plein écran, même sans réseau.')}</p>
    ${oneTap ? '' : `<ol class="install-steps">${other ? `<li>${tx('Ouvre cette page dans <b>{0}</b>.', OPEN_IN[kind])}</li>` : ''}${INSTALL_STEPS[kind].map((s) => `<li>${s}</li>`).join('')}</ol>`}
    ${reopen ? `<p class="stats-note">${tx('L’installation se fait dans {0}.', OPEN_IN[kind])}</p>` : ''}
    ${moves ? `<p class="stats-note">${tx('Tes joueurs et tes parties restent dans ce navigateur. Pour les retrouver dans l’application : <b>Joueurs &amp; statistiques</b>, <b>Exporter</b> ici, puis <b>Importer</b> là-bas.')}</p>` : ''}
    <div class="stats-actions">
      ${oneTap ? `<button id="installGo" class="wide-btn primary" type="button"${waiting ? ' disabled' : ''}>${waiting ? tx('Préparation…') : tx('Installer l’application')}</button>` : ''}
      <button id="installLater" class="wide-btn${oneTap ? '' : ' primary'}" type="button">${oneTap ? tx('Plus tard') : tx('J’ai compris')}</button>
    </div>`;
  sheet.querySelector('#installLater').addEventListener('click', closeInstall);
  if (oneTap) sheet.querySelector('#installGo').addEventListener('click', reopen ? reopenElsewhere : startInstall);
}

function reopenElsewhere() {
  location.href = openInUrl(deviceKind());
  // Still here: the other browser is missing or refused, show the steps.
  setTimeout(() => {
    if (document.visibilityState !== 'visible') return;
    installer.openFailed = true;
    renderInstall();
  }, 2500);
}

async function startInstall() {
  const { prompt } = installer;
  if (!prompt) return;
  installer.prompt = null;
  try {
    await prompt.prompt();
    if ((await prompt.userChoice).outcome === 'accepted') { closeInstall(); return; }
  } catch (e) { /* refused by the browser: the steps instead */ }
  installer.waitUntil = 0;
  renderInstall();
}

window.addEventListener('beforeinstallprompt', (e) => {
  // Not two offers at once; otherwise the browser keeps its own.
  if (installer.overlay) e.preventDefault();
  installer.prompt = e;
  renderInstall();
});

window.addEventListener('appinstalled', () => {
  installer.possible = false;
  closeInstall();
  $('#installRow').hidden = true;
  toast(tx('Application installée'), 2500);
});

function initInstall() {
  $('#installRow').hidden = !installer.possible;
  $('#installBtn').addEventListener('click', openInstall);
  const asked = new URLSearchParams(location.search).has('install');
  if (asked) history.replaceState(history.state, '', location.pathname);
  let offered = true; // storage blocked: never insist
  try { offered = localStorage.getItem(INSTALL_KEY) === '1'; } catch (e) { /* ignore */ }
  if (asked || !offered) openInstall();
}
