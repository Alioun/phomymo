/**
 * UI chrome helpers that don't need app state:
 * - light / dark / system theme switching
 * - menus: aria-expanded/aria-controls, one open at a time, arrow keys,
 *   Escape and Tab close and hand focus back to the trigger
 * - modal dialogs (`body > .fixed.inset-0`): role/aria-modal, background
 *   made inert, focus moved in on open and restored on close, Tab wraps
 * - mobile slide-in panels: inert while closed, focus moved in on open
 * - Escape closes whichever dialog is on top, even ones app.js doesn't track
 *
 * Everything works off classes app.js already toggles (`hidden`,
 * `menu-open`, `props-open`), observed with one MutationObserver, so app.js
 * never has to call in here.
 */

const THEME_KEY = 'phomymo-theme';
const ORDER = ['system', 'light', 'dark'];
const NAME = { system: 'System', light: 'Light', dark: 'Dark' };
const TIP = { system: 'Theme: match system', light: 'Theme: light', dark: 'Theme: dark' };
const media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

const FOCUSABLE = [
  'a[href]', 'area[href]', 'button:not([disabled])', 'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])', 'textarea:not([disabled])', 'summary', 'iframe',
  '[contenteditable]:not([contenteditable="false"])', '[tabindex]:not([tabindex="-1"])',
].join(',');

/* ------------------------------------------------------------------------ */
/* Theme                                                                     */
/* ------------------------------------------------------------------------ */

function readPref() {
  try { return localStorage.getItem(THEME_KEY) || 'system'; } catch { return 'system'; }
}

function applyTheme(pref) {
  const root = document.documentElement;
  const dark = pref === 'dark' || (pref === 'system' && !!media?.matches);
  const changed = root.classList.contains('dark') !== dark || root.dataset.themePref !== pref;
  root.classList.toggle('dark', dark);
  root.dataset.themePref = pref;
  const label = `Theme: ${NAME[pref]}, click to change`;
  const btn = document.getElementById('theme-toggle');
  if (btn) {
    btn.dataset.tip = TIP[pref];
    btn.setAttribute('aria-label', label);
  }
  const mobileBtn = document.getElementById('mobile-theme-btn');
  if (mobileBtn) mobileBtn.setAttribute('aria-label', label);
  const mobileLabel = document.getElementById('mobile-theme-label');
  if (mobileLabel) mobileLabel.textContent = NAME[pref];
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

/* ------------------------------------------------------------------------ */
/* Shared helpers                                                            */
/* ------------------------------------------------------------------------ */

function isShown(el) {
  if (!el || !el.isConnected || el.classList.contains('hidden')) return false;
  const cs = getComputedStyle(el);
  return cs.display !== 'none' && cs.visibility !== 'hidden';
}

function focusables(root) {
  return [...root.querySelectorAll(FOCUSABLE)].filter(el =>
    !el.closest('[inert]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden');
}

function canFocus(el) {
  return !!el && el.isConnected && el !== document.body && typeof el.focus === 'function'
    && !el.closest('[inert]') && el.getClientRects().length > 0;
}

/** Focus without scrolling the page, and without throwing on detached nodes. */
function focusEl(el) {
  try { el.focus({ preventScroll: true }); } catch { /* ignore */ }
}

let uid = 0;
function ensureId(el, prefix) {
  if (!el.id) el.id = `${prefix}-${++uid}`;
  return el.id;
}

/* ------------------------------------------------------------------------ */
/* Menus                                                                     */
/* ------------------------------------------------------------------------ */

const MENU_SELECTOR = '.menu, [id^="field-dropdown-"], [id^="expr-dropdown-"]';
const MENU_TRIGGERS = {
  'shape-dropdown': 'add-shape-btn',
  'elements-dropdown': 'elements-btn',
  'export-dropdown': 'export-btn',
};
const menuOpen = new WeakMap(); // menu -> last seen open state

function triggerFor(menu) {
  const id = menu.id || '';
  let triggerId = MENU_TRIGGERS[id];
  if (!triggerId && id.startsWith('field-dropdown-')) triggerId = `insert-field-${id.slice(15)}`;
  if (!triggerId && id.startsWith('expr-dropdown-')) triggerId = `insert-expr-${id.slice(14)}`;
  if (triggerId) return document.getElementById(triggerId);
  // fallback: the button right before the menu inside the same wrapper
  const prev = menu.previousElementSibling;
  return prev?.matches('button') ? prev : null;
}

function menuItems(menu) {
  return focusables(menu).filter(el => !el.matches('textarea'));
}

function closeMenu(menu) {
  menu.classList.add('hidden');
}

function openMenus() {
  return [...document.querySelectorAll(MENU_SELECTOR)].filter(m => !m.classList.contains('hidden'));
}

function syncMenus() {
  for (const menu of document.querySelectorAll(MENU_SELECTOR)) {
    const trigger = triggerFor(menu);
    const open = !menu.classList.contains('hidden');
    const was = menuOpen.get(menu) ?? false;
    if (trigger) {
      trigger.setAttribute('aria-controls', ensureId(menu, 'menu'));
      if (!trigger.hasAttribute('aria-haspopup')) trigger.setAttribute('aria-haspopup', menu.matches('[role="menu"]') ? 'menu' : 'true');
      trigger.setAttribute('aria-expanded', String(open));
    }
    if (open === was) continue;
    menuOpen.set(menu, open);
    if (open) {
      // one menu at a time
      for (const other of openMenus()) if (other !== menu && !other.contains(menu)) closeMenu(other);
      // focus the first item unless the app already moved focus inside
      if (!menu.contains(document.activeElement)) {
        const first = menuItems(menu)[0];
        if (first) focusEl(first);
      }
    } else if (menu.contains(document.activeElement) && canFocus(trigger)) {
      // closed while focus was inside (item chosen, Escape): back to the trigger
      focusEl(trigger);
    }
  }
}

function initMenus() {
  syncMenus();

  // Escape closes the innermost open menu before anything else sees the key.
  window.addEventListener('keydown', (e) => {
    const menus = openMenus();
    if (!menus.length) return;
    const active = document.activeElement;
    const current = menus.find(m => m.contains(active))
      || menus.find(m => triggerFor(m) === active)
      || menus[menus.length - 1];
    const trigger = triggerFor(current);

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeMenu(current);
      if (canFocus(trigger)) focusEl(trigger);
      return;
    }

    if (!current.contains(active) && active !== trigger) return;

    if (e.key === 'Tab') {
      // Let Tab continue from the trigger, so focus lands on the next control.
      if (current.contains(active) && canFocus(trigger)) focusEl(trigger);
      closeMenu(current);
      return;
    }

    const items = menuItems(current);
    if (!items.length) return;
    const inText = active?.matches?.('input[type="text"], input:not([type]), input[type="search"]');
    const i = items.indexOf(active);
    let next = null;
    if (e.key === 'ArrowDown') next = items[i < 0 ? 0 : (i + 1) % items.length];
    else if (e.key === 'ArrowUp') next = items[i <= 0 ? items.length - 1 : i - 1];
    else if (e.key === 'Home' && !inText) next = items[0];
    else if (e.key === 'End' && !inText) next = items[items.length - 1];
    if (next) {
      e.preventDefault();
      e.stopPropagation();
      focusEl(next);
    }
  }, true);
}

/* ------------------------------------------------------------------------ */
/* Modal dialogs and mobile panels                                           */
/* ------------------------------------------------------------------------ */

let lastOutsideFocus = null;   // last focused element outside any open layer
const openers = new WeakMap(); // layer -> element to restore focus to
let modalStack = [];           // open overlays, bottom → top
let inerted = new Set();       // body children this module made inert

function overlays() {
  return [...document.querySelectorAll('body > .fixed.inset-0')];
}

/** The element that acts as the dialog for an overlay. */
function panelOf(overlay) {
  if (overlay.id === 'mobile-menu-overlay') return document.getElementById('mobile-menu-panel');
  return [...overlay.children].find(c => !c.matches('.absolute.inset-0')) || overlay.firstElementChild;
}

function isOverlayOpen(overlay) {
  if (overlay.id === 'mobile-menu-overlay') {
    return !!document.getElementById('mobile-menu-panel')?.classList.contains('menu-open') && isShown(overlay);
  }
  return isShown(overlay);
}

function zIndexOf(el) {
  const z = parseInt(getComputedStyle(el).zIndex, 10);
  return Number.isFinite(z) ? z : 0;
}

function decoratePanel(overlay) {
  const panel = panelOf(overlay);
  if (!panel) return;
  if (!panel.hasAttribute('role')) panel.setAttribute('role', 'dialog');
  if (!panel.hasAttribute('aria-modal')) panel.setAttribute('aria-modal', 'true');
  if (!panel.hasAttribute('aria-labelledby') && !panel.hasAttribute('aria-label')) {
    const heading = panel.querySelector('h1, h2, h3, .dialog-title');
    if (heading) panel.setAttribute('aria-labelledby', ensureId(heading, 'dialog-title'));
  }
}

function focusInto(container) {
  const auto = container.querySelector('[autofocus]');
  if (auto && canFocus(auto)) { focusEl(auto); return; }
  const first = focusables(container)[0];
  if (first) { focusEl(first); return; }
  if (!container.hasAttribute('tabindex')) container.setAttribute('tabindex', '-1');
  focusEl(container);
}

function mobileProps() { return document.getElementById('mobile-props-panel'); }

/** Make everything outside the top overlay inert; keep closed sheets inert. */
function syncInert() {
  const top = modalStack[modalStack.length - 1] || null;
  const want = new Set();
  if (top) {
    for (const child of document.body.children) {
      if (child === top || child.id === 'toast-container' || /^(SCRIPT|STYLE|LINK|TEMPLATE)$/.test(child.tagName)) continue;
      want.add(child);
    }
  }
  for (const el of inerted) {
    if (!want.has(el)) el.inert = false;
  }
  for (const el of want) {
    if (!el.inert) el.inert = true;
  }
  inerted = want;

  // Bottom sheet: unreachable while it's slid away
  const sheet = mobileProps();
  if (sheet && !want.has(sheet)) sheet.inert = !sheet.classList.contains('props-open');
}

function syncModals() {
  overlays().forEach(decoratePanel);
  const open = overlays()
    .filter(isOverlayOpen)
    .map((el, i) => ({ el, i, z: zIndexOf(el) }))
    .sort((a, b) => (a.z - b.z) || (a.i - b.i))
    .map(o => o.el);

  const opened = open.filter(el => !modalStack.includes(el));
  const closed = modalStack.filter(el => !open.includes(el));
  const prevTop = modalStack[modalStack.length - 1];
  modalStack = open;

  for (const el of opened) {
    const active = document.activeElement;
    const opener = active && active !== document.body && !el.contains(active) ? active : lastOutsideFocus;
    // a dialog opened from inside another dialog returns there
    openers.set(el, prevTop && prevTop.contains(active) ? active : opener);
  }

  syncInert();

  const top = open[open.length - 1] || null;
  const active = document.activeElement;
  const lostFocus = !active || active === document.body;

  // Where focus goes back to when a dialog closes: its opener, if that is
  // still reachable (inside the dialog now on top, or anywhere if none is).
  let restore = null;
  for (const el of closed) {
    if (!lostFocus && !el.contains(active)) continue;
    const back = openers.get(el);
    if (canFocus(back) && (!top || top.contains(back))) restore = back;
  }

  if (top) {
    if (!top.contains(active)) {
      if (restore) focusEl(restore); else focusInto(panelOf(top) || top);
    }
  } else if (restore) {
    focusEl(restore);
  }
}

/* Mobile bottom sheet (#mobile-props-panel): not modal, but focus follows it */
let sheetWasOpen = false;
let sheetOpener = null;
function syncSheet() {
  const sheet = mobileProps();
  if (!sheet) return;
  const open = sheet.classList.contains('props-open');
  if (open === sheetWasOpen) return;
  sheetWasOpen = open;
  if (open) {
    sheetOpener = document.activeElement !== document.body ? document.activeElement : null;
    sheet.inert = false;
    // wait for the content app.js renders into the sheet in the same task
    queueMicrotask(() => {
      if (!sheet.contains(document.activeElement)) {
        const close = document.getElementById('mobile-props-close');
        if (canFocus(close)) focusEl(close); else focusInto(sheet);
      }
    });
  } else {
    const hadFocus = sheet.contains(document.activeElement);
    sheet.inert = true;
    if (hadFocus && canFocus(sheetOpener)) focusEl(sheetOpener);
  }
}

function trapTab(e) {
  if (e.key !== 'Tab' || e.defaultPrevented) return;
  const top = modalStack[modalStack.length - 1];
  if (!top) return;
  const items = focusables(panelOf(top) || top);
  if (!items.length) { e.preventDefault(); return; }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (!top.contains(active)) { e.preventDefault(); focusEl(first); return; }
  if (e.shiftKey && active === first) { e.preventDefault(); focusEl(last); }
  else if (!e.shiftKey && active === last) { e.preventDefault(); focusEl(first); }
}

function initModalFocus() {
  document.addEventListener('focusin', (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    // (an overlay may have opened in this same task, before syncModals ran)
    const layer = t.closest('body > .fixed.inset-0, #mobile-props-panel');
    if (!layer) lastOutsideFocus = t;
  });
  document.addEventListener('keydown', trapTab, true);
  syncModals();
  syncSheet();
  const sheet = mobileProps();
  if (sheet && !sheet.classList.contains('props-open')) sheet.inert = true;
}

/* ------------------------------------------------------------------------ */
/* Escape closes the top dialog                                              */
/* ------------------------------------------------------------------------ */

/**
 * Escape closes the top-most visible overlay that has a recognizable close
 * or cancel button. Runs in the capture phase and calls preventDefault when
 * it acts, so app.js's own Escape handling (deselect) can skip the key.
 */
function initEscapeToClose() {
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    const open = overlays().filter(isOverlayOpen)
      .map((el, i) => ({ el, i, z: zIndexOf(el) }))
      .sort((a, b) => (b.z - a.z) || (b.i - a.i));
    const top = open[0]?.el;
    if (top) {
      const close = top.querySelector(
        '[id$="-close"], [id$="-cancel"], [id$="-close-btn"], [id$="-cancel-btn"], [id$="-skip"], button[aria-label="Close"]'
      );
      if (close) {
        close.click();
        e.preventDefault();
      }
      return;
    }
    const sheet = mobileProps();
    if (sheet?.classList.contains('props-open')) {
      document.getElementById('mobile-props-close')?.click();
      e.preventDefault();
    }
  }, true);
}

/* ------------------------------------------------------------------------ */
/* One observer drives menus, dialogs and the sheet                          */
/* ------------------------------------------------------------------------ */

function initObserver() {
  let queued = false;
  const run = () => {
    queued = false;
    syncMenus();
    syncModals();
    syncSheet();
  };
  const isRelevant = (node) => node instanceof Element && (
    node.matches(MENU_SELECTOR) || node.parentElement === document.body
    || node.id === 'mobile-menu-panel' || node.id === 'mobile-props-panel');
  new MutationObserver((records) => {
    if (queued) return;
    for (const r of records) {
      if (r.type === 'attributes' ? isRelevant(r.target)
        : r.target === document.body || [...r.addedNodes].some(n => n instanceof Element && n.matches?.(MENU_SELECTOR))) {
        queued = true;
        queueMicrotask(run);
        return;
      }
    }
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] });
}

initTheme();
initMenus();
initModalFocus();
initEscapeToClose();
initObserver();
