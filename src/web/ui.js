/**
 * UI chrome helpers that don't need app state:
 * - light / dark / system theme switching
 * - aria-expanded on menu buttons (drives the "open" styling of rail flyouts)
 * - Escape closes whichever dialog is on top, even ones app.js doesn't track
 */

const THEME_KEY = 'phomymo-theme';
const ORDER = ['system', 'light', 'dark'];
const LABEL = { system: 'Theme: match system', light: 'Theme: light', dark: 'Theme: dark' };
const media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function readPref() {
  try { return localStorage.getItem(THEME_KEY) || 'system'; } catch { return 'system'; }
}

function applyTheme(pref) {
  const root = document.documentElement;
  const dark = pref === 'dark' || (pref === 'system' && !!media?.matches);
  const changed = root.classList.contains('dark') !== dark || root.dataset.themePref !== pref;
  root.classList.toggle('dark', dark);
  root.dataset.themePref = pref;
  const btn = document.getElementById('theme-toggle');
  if (btn) btn.dataset.tip = LABEL[pref];
  const mobileLabel = document.getElementById('mobile-theme-label');
  if (mobileLabel) mobileLabel.textContent = { system: 'System', light: 'Light', dark: 'Dark' }[pref];
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#1e1e22' : '#ffffff');
  if (changed) window.dispatchEvent(new CustomEvent('phomymo:themechange', { detail: { pref, dark } }));
}

function initTheme() {
  applyTheme(readPref());
  const cycle = () => {
    const next = ORDER[(ORDER.indexOf(readPref()) + 1) % ORDER.length];
    try { localStorage.setItem(THEME_KEY, next); } catch { /* private mode: session-only */ }
    applyTheme(next);
  };
  document.getElementById('theme-toggle')?.addEventListener('click', cycle);
  document.getElementById('mobile-theme-btn')?.addEventListener('click', cycle);
  media?.addEventListener?.('change', () => {
    if (readPref() === 'system') applyTheme('system');
  });
}

/** Keep aria-expanded in sync with the menu each button opens. */
function initMenus() {
  const pairs = [
    ['add-shape-btn', 'shape-dropdown'],
    ['elements-btn', 'elements-dropdown'],
    ['export-btn', 'export-dropdown'],
  ];
  for (const [btnId, menuId] of pairs) {
    const btn = document.getElementById(btnId);
    const menu = document.getElementById(menuId);
    if (!btn || !menu) continue;
    const sync = () => btn.setAttribute('aria-expanded', String(!menu.classList.contains('hidden')));
    sync();
    new MutationObserver(sync).observe(menu, { attributes: true, attributeFilter: ['class'] });
  }
}

/**
 * Escape closes the top-most visible overlay that has a recognizable close
 * or cancel button. app.js handles a few dialogs itself; this covers the rest
 * (print settings, previews, template data, multi-label, printer manager...).
 */
function initEscapeToClose() {
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    const open = [...document.querySelectorAll('body > .fixed.inset-0:not(.hidden)')]
      .filter(el => el.offsetParent !== null || getComputedStyle(el).display !== 'none');
    const top = open.sort((a, b) => zIndexOf(b) - zIndexOf(a))[0];
    if (!top) return;
    const close = top.querySelector(
      '[id$="-close"], [id$="-cancel"], [id$="-close-btn"], [id$="-cancel-btn"], button[aria-label="Close"]'
    );
    if (close) {
      close.click();
      e.preventDefault();
    }
  });
}

function zIndexOf(el) {
  const z = parseInt(getComputedStyle(el).zIndex, 10);
  return Number.isFinite(z) ? z : 0;
}

initTheme();
initMenus();
initEscapeToClose();
