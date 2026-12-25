/**
 * Phomymo Label Designer Application
 * Multi-element label editor with drag, resize, and rotate
 * v116
 */

import { CanvasRenderer } from './canvas.js?v=120';
import { sizeOnRoll, labelSizeKey, canTurn, turnSize, liesDownByDefault, turnLayout } from './orientation.js?v=1';
import { BLETransport, detectBluetoothBridge, hasNativeBluetooth } from './ble.js?v=109';
import { SerialTransport } from './serial.js?v=3';
import { USBTransport } from './usb.js?v=102';
import { print, printDensityTest, isDSeriesPrinter, isP12Printer, isA30Printer, isTapePrinter, isPM241Printer, isTSPLPrinter, isRotatedPrinter, getPrinterWidthBytes, getPrinterDpi, getPrinterAlignment, getPrinterDescription, isDeviceRecognized, getMatchedPattern, loadPrinterDefinitions, getAllPrinterDefinitions, getPrinterDefinition, getCustomPrinterDefinitions, saveCustomPrinterDefinition, deleteCustomPrinterDefinition, isBuiltinPrinter, resetBuiltinPrinter, getAvailableProtocols, getAvailableLabelPresets, getDetectedDefinition } from './printer.js?v=130';
import {
  createTextElement,
  createImageElement,
  createBarcodeElement,
  createQRElement,
  createShapeElement,
  updateElement,
  deleteElement,
  duplicateElement,
  bringToFront,
  sendToBack,
  getElementAtPoint,
  getElementBounds,
  MIN_SIZES,
  groupElements,
  ungroupElements,
  getGroupMembers,
  getElementGroupId,
  getMultiElementBounds,
  moveElements,
  rotateElements,
  // Multi-label zone functions
  getElementsInZone,
  cloneElementsToZone,
  cloneElementsToAllZones,
  collapseToSingleZone,
  hasElementsInHigherZones,
  removeElementsInHigherZones,
} from './elements.js?v=104';
import {
  HandleType,
  getHandleAtPoint,
  getCursorForHandle,
  calculateResize,
  resizeAround,
  calculateRotation,
  snapRotation,
  getGroupHandleAtPoint,
  calculateGroupResize,
  calculateGroupRotation,
} from './handles.js?v=101';
import {
  DOTS_PER_MM,
  GRID_DOTS,
  toDots,
  parseMm,
  formatMm,
  snapMove,
  snapEdge,
  edgeProblems,
  safeArea,
  sharpSizes,
  nearestSharpSize,
  currentGap,
  spaceOut,
  rulerMarks,
  largestAreas,
} from './measure.js?v=2';
import { drawRulers } from './rulers.js?v=2';
import {
  saveDesign,
  loadDesign,
  listDesigns,
  deleteDesign,
} from './storage.js?v=101';
import {
  extractFields,
  hasTemplateFields,
  substituteFields,
  substituteFieldsByZone,
  parseCSV,
  createEmptyRecord,
  hasExpressions,
  evaluateExpressions,
} from './templates.js?v=101';
import {
  ZOOM,
  TEXT,
  IMAGE,
  LABEL,
  MULTI_LABEL,
  PRINT,
  HISTORY,
  TOUCH,
  STORAGE_KEYS,
  M_SERIES_LABEL_SIZES,
  M_SERIES_ROUND_LABELS,
  D_SERIES_LABEL_SIZES,
  D_SERIES_CONTINUOUS_SIZES,
  D_SERIES_ROUND_LABELS,
  TAPE_LABEL_SIZES,
  PM241_LABEL_SIZES,
} from './constants.js';
import {
  bindCheckbox,
  bindToggleButton,
  bindButtonGroup,
  bindSelect,
  bindSlider,
  bindAlignButtons,
  createBindingContext,
} from './utils/bindings.js?v=100';
import {
  configureErrorHandlers,
  safeAsync,
  trySafe,
  safeJsonParse,
  safeJsonStringify,
  safeStorageGet,
  safeStorageSet,
  showError,
  logError,
  ErrorLevel,
  ErrorCodes,
  getErrorMessage,
} from './utils/errors.js?v=100';
import {
  validateImageScale,
  validateWidth,
  validateHeight,
  validateLabelWidth,
  validateLabelHeight,
  validateCopies,
  validateRotation,
  validateStrokeWidth,
  validateCornerRadius,
  validateBarcodeData,
  validateQRData,
  validateTextContent,
  validateDesignName,
  validateImageFile,
  validateCSVFile,
  validateJSONFile,
  validatePosition,
  validateQRContent,
} from './utils/validation.js?v=3';
import {
  QR_CONTENT_TYPES,
  getContentType,
  defaultFields,
  buildPayload,
  parsePayload,
  normalizeQROptions,
  qrOptionsKey,
  analyzeQR,
  hasTemplateTokens,
  SCANNABILITY_HELP,
} from './qr.js?v=3';

// DOM helpers
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

/**
 * Write a form field's value from state - unless the user is typing in it.
 * Rewriting the focused field moves the caret, drops the selection and
 * replaces a half-typed value with its clamped/rounded form (e.g. font size
 * "3" on the way to "36" becomes "6"). The field resyncs on the next
 * update after it loses focus.
 * @param {string|HTMLElement} target - selector or element
 * @param {*} value
 */
function setFieldValue(target, value) {
  const el = typeof target === 'string' ? $(target) : target;
  if (!el) return;
  const typing = el === document.activeElement &&
    (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(checkbox|radio|range|button)$/.test(el.type)));
  if (typing) return;
  el.value = value;
}

/**
 * aria-checked for a segmented option. Only touches role="radio" options,
 * so plain buttons don't get a stray attribute.
 */
function setAriaChecked(btn, on) {
  if (btn?.getAttribute('role') === 'radio') btn.setAttribute('aria-checked', String(!!on));
}

/**
 * Write a button's visible text without destroying its icon: uses its
 * .btn-label span when present, else its last text node, else textContent.
 */
function setButtonLabel(btn, text) {
  if (!btn) return;
  const label = btn.querySelector('.btn-label');
  if (label) { label.textContent = text; return; }
  if (btn.querySelector('svg')) {
    const textNode = [...btn.childNodes].reverse().find(n => n.nodeType === 3 && n.textContent.trim());
    if (textNode) { textNode.textContent = text; return; }
    const span = document.createElement('span');
    span.className = 'btn-label';
    span.textContent = text;
    btn.appendChild(span);
    return;
  }
  btn.textContent = text;
}

/** A button's current visible text (see setButtonLabel) */
function getButtonLabel(btn) {
  if (!btn) return '';
  const label = btn.querySelector('.btn-label');
  if (label) return label.textContent;
  if (btn.querySelector('svg')) {
    const textNode = [...btn.childNodes].reverse().find(n => n.nodeType === 3 && n.textContent.trim());
    return textNode ? textNode.textContent.trim() : '';
  }
  return btn.textContent.trim();
}

// Default to M-series sizes (imported from constants.js)
let LABEL_SIZES = { ...M_SERIES_LABEL_SIZES, ...M_SERIES_ROUND_LABELS };

// App state
const state = {
  connectionType: 'ble',
  labelSize: { width: 40, height: 30 },
  tapeWidth: 12,  // Tape width in mm for tape printers (P12/A30), default 12mm
  elements: [],
  selectedIds: [],  // Array of selected element IDs (supports multi-select)
  transport: null,
  renderer: null,
  canPrint: true,   // Set to false if browser doesn't support Bluetooth/USB
  printInProgress: false,  // Guards against overlapping print jobs
  currentDesignName: null,  // Name of the currently loaded design
  // Drag state
  isDragging: false,
  dragType: null, // 'move', 'resize', 'rotate'
  dragHandle: null,
  dragStartX: 0,
  dragStartY: 0,
  dragStartElements: null,  // Array of elements being dragged
  dragStartBounds: null,    // Group bounds at drag start
  dragStartAngle: 0,        // For group rotation
  dragMoved: false,         // Pointer has moved far enough to count as a drag
  // Zoom state
  zoom: 1,
  // Measuring preferences. screen: physical pixels per mm, once calibrated with screenObject
  layout: { margin: 1, rulers: true, snap: true, screen: null, screenObject: null },
  // Dither preview mode (shows how images will look when printed)
  ditherPreview: false,
  // Print settings
  printSettings: {
    density: 6,       // 1-8 (darkness)
    copies: 1,        // Number of copies
    feed: 32,         // Feed after print in dots (8 dots = 1mm)
    printerModel: 'auto',  // 'auto', 'narrow-48', 'mini-54', 'wide-72', 'mid-76', 'wide-81', 'd-series'
  },
  // Template state
  templateFields: [],     // Detected field names from elements
  templateData: [],       // Array of data records for batch printing
  selectedRecords: [],    // Indices of selected records for printing
  currentPreviewIndex: 0, // Current label index in full preview
  // Inline text editing state
  editingTextId: null,    // ID of text element being inline-edited
  // Undo/Redo history
  history: [],            // Array of previous element states
  historyIndex: -1,       // Current position in history (-1 = no history)
  // Alignment guides (populated during drag)
  alignmentGuides: [],    // Array of { type: 'h'|'v', pos: number, label?: string }
  // Clipboard for copy/paste
  clipboard: [],          // Array of copied elements
  // Local fonts from system
  localFonts: [],         // Array of { family, fullName, style }
  localFontsEnabled: false, // Whether local fonts have been loaded
  // Multi-label roll configuration
  multiLabel: {
    enabled: false,
    labelWidth: 10,       // Individual label width in mm
    labelHeight: 20,      // Individual label height in mm
    labelsAcross: 4,      // Number of labels across
    gapMm: 2,             // Gap between labels in mm
    cloneMode: true,      // true = all zones identical, false = design individually
  },
  activeZone: 0,          // Currently selected zone for editing (0-based)
  // Pointer/touch state
  pointer: {
    pointers: new Map(),        // Track active pointers by pointerId
    longPressTimer: null,       // Timer for long-press detection
    longPressTriggered: false,  // Whether long-press was triggered
    longPressTarget: null,      // Element under long-press
    isPinching: false,          // Whether pinch gesture is active
    pinchStartDistance: 0,      // Initial distance between two fingers
    pinchStartZoom: 1,          // Zoom level when pinch started
    lastTapTime: 0,             // Timestamp of last tap (for double-tap detection)
    lastTapPos: { x: 0, y: 0 }, // Position of last tap
    usingTouch: false,          // Flag to prevent pointer/touch event conflicts
    // Two-finger gesture state
    isPanning: false,           // Whether two-finger pan is active
    panStartMidpoint: null,     // Starting midpoint of two fingers
    panStartOffset: { x: 0, y: 0 }, // Pan offset when gesture started
    gestureMode: null,          // null, 'zoom', or 'pan'
    lastDistance: 0,            // Last distance between fingers
    lastMidpoint: null,         // Last midpoint position
  },
  // Canvas pan offset (for viewing when zoomed in)
  panOffset: { x: 0, y: 0 },
  // Mobile UI state
  mobile: {
    isMobile: false,            // Whether viewport is mobile (<768px)
    menuOpen: false,            // Whether hamburger menu is open
    propsOpen: false,           // Whether properties panel is open
  },
};

// Note: HISTORY.MAX_SIZE and STORAGE_KEYS are imported from constants.js

/**
 * Get saved device-to-model mappings from localStorage
 * @returns {Object} Map of deviceName -> printerModel
 */
function getDeviceMappings() {
  const saved = safeStorageGet(STORAGE_KEYS.DEVICE_MAPPING);
  return safeJsonParse(saved, {});
}

/**
 * Save a device-to-model mapping
 * @param {string} deviceName - BLE device name
 * @param {string} printerModel - Selected printer model
 */
function saveDeviceMapping(deviceName, printerModel) {
  if (!deviceName) return;
  const mappings = getDeviceMappings();
  mappings[deviceName] = printerModel;
  safeStorageSet(STORAGE_KEYS.DEVICE_MAPPING, safeJsonStringify(mappings));
}

/**
 * Get saved model for a device
 * @param {string} deviceName - BLE device name
 * @returns {string|null} Saved printer model or null
 */
function getSavedDeviceModel(deviceName) {
  if (!deviceName) return null;
  const mappings = getDeviceMappings();
  return mappings[deviceName] || null;
}

let statusRevertTimer = null;

/**
 * Update the status bar (ambient state). Errors fall back to "Ready" after
 * 8s so a stale failure isn't mistaken for the current state.
 * @param {string} message
 * @param {{error?: boolean}} [opts]
 */
function setStatus(message, { error = false } = {}) {
  const el = $('#status-message');
  if (!el) return;
  el.textContent = message;
  clearTimeout(statusRevertTimer);
  if (error) {
    statusRevertTimer = setTimeout(() => {
      if (el.textContent === message) el.textContent = 'Ready';
    }, 8000);
  }
}

/** Report a failure: error toast, raw detail stays in the console */
function reportError(message, err) {
  if (err) console.error(err);
  showToast(message, 'error');
}

/**
 * Check if Local Font Access API is available
 */
function isLocalFontAccessAvailable() {
  return 'queryLocalFonts' in window;
}

/**
 * Load locally installed system fonts using Local Font Access API
 * Requires user permission (Chrome/Edge 103+)
 */
async function loadLocalFonts() {
  if (!isLocalFontAccessAvailable()) {
    console.log('Local Font Access API not available');
    showToast("This browser can't list your system fonts. Try Chrome or Edge on a computer.", 'info');
    return false;
  }

  try {
    setStatus('Requesting font access…');
    const fonts = await window.queryLocalFonts();

    // Deduplicate by family name, keep unique families
    const familyMap = new Map();
    for (const font of fonts) {
      if (!familyMap.has(font.family)) {
        familyMap.set(font.family, font);
      }
    }

    state.localFonts = Array.from(familyMap.values())
      .sort((a, b) => a.family.localeCompare(b.family));
    state.localFontsEnabled = true;

    // Persist preference
    localStorage.setItem(STORAGE_KEYS.LOCAL_FONTS_ENABLED, 'true');

    // Update all font dropdowns
    updateFontDropdowns();

    setStatus(`Loaded ${state.localFonts.length} system fonts`);
    console.log(`Loaded ${state.localFonts.length} local fonts`);
    return true;
  } catch (err) {
    console.error('Failed to load local fonts:', err);
    if (err.name === 'NotAllowedError') {
      showToast('Font access was blocked. Allow “Fonts” for this site in your browser settings.', 'error');
    } else {
      showToast("Couldn't load your system fonts. Try again.", 'error');
    }
    return false;
  }
}

/**
 * Update all font dropdowns with local fonts
 */
function updateFontDropdowns() {
  const dropdown = $('#prop-font-family');
  if (!dropdown) return;

  // Remove existing "System Fonts" optgroup if present
  const existing = dropdown.querySelector('optgroup[label="System Fonts"]');
  if (existing) existing.remove();

  // Add new optgroup with local fonts
  if (state.localFonts.length > 0) {
    const optgroup = document.createElement('optgroup');
    optgroup.label = 'System Fonts';

    for (const font of state.localFonts) {
      const option = document.createElement('option');
      option.value = font.family;
      option.textContent = font.family;
      option.style.fontFamily = font.family;
      optgroup.appendChild(option);
    }

    dropdown.appendChild(optgroup);
  }

  // Hide "Add System Fonts" button
  const btn = $('#add-system-fonts-btn');
  if (btn) btn.classList.add('hidden');
}

/**
 * Initialize local fonts UI - show button if API available, auto-load if previously enabled
 */
async function initLocalFonts() {
  const btn = $('#add-system-fonts-btn');
  if (!btn) return;

  if (!isLocalFontAccessAvailable()) {
    // API not available, keep button hidden
    return;
  }

  // Check if user previously enabled local fonts
  const wasEnabled = localStorage.getItem(STORAGE_KEYS.LOCAL_FONTS_ENABLED) === 'true';

  if (wasEnabled) {
    // Auto-load fonts (permission should be remembered)
    await loadLocalFonts();
  } else {
    // Show the button so user can opt-in
    btn.classList.remove('hidden');
  }
}

/**
 * Detect dither mode from elements
 * Uses first image element's dither setting, or 'auto' if none
 * @param {Array} elements - Array of label elements
 * @returns {string} Dither mode ('auto', 'none', 'threshold', 'floyd-steinberg', 'atkinson', 'ordered')
 */
function getDitherMode(elements) {
  for (const el of elements) {
    if (el.type === 'image' && el.dither) {
      return el.dither;
    }
  }
  return 'auto';
}

// Which way the label was turned when each history snapshot was taken
const snapshotSizes = new WeakMap();

/** Copy the current elements for the undo history */
function snapshotElements() {
  const snapshot = JSON.parse(JSON.stringify(state.elements));
  snapshotSizes.set(snapshot, state.labelSize);
  return snapshot;
}

/** Put a history snapshot back, turning the label back too if it was rotated since */
function restoreSnapshot(snapshot) {
  state.elements = JSON.parse(JSON.stringify(snapshot));
  const size = snapshotSizes.get(snapshot);
  if (size && !state.multiLabel.enabled
      && !!size.turned !== !!state.labelSize.turned
      && labelSizeKey(size) === labelSizeKey(state.labelSize)) {
    showTurned(turnSize(state.labelSize));
  }
}

/**
 * Save current state to history (call before modifications)
 */
function saveHistory() {
  lastStep = null;
  // Deep clone current elements
  const snapshot = snapshotElements();

  // If we're not at the end of history, truncate future states
  if (state.historyIndex < state.history.length - 1) {
    state.history = state.history.slice(0, state.historyIndex + 1);
  }

  // Add new state
  state.history.push(snapshot);

  // Limit history size
  if (state.history.length > HISTORY.MAX_SIZE) {
    state.history.shift();
  } else {
    state.historyIndex++;
  }

  updateUndoRedoButtons();
}

let lastStep = null; // { key, time } of the latest small step
const STEP_PAUSE_MS = 1000;

/** Save history once for a quick run of small steps, so one undo takes them all back */
function saveStepHistory(key) {
  const now = Date.now();
  const sameRun = lastStep?.key === key && now - lastStep.time < STEP_PAUSE_MS;
  if (!sameRun) saveHistory();
  lastStep = { key, time: now };
}

// Track input values for change detection on blur
const _inputHistoryTracking = new WeakMap();

/**
 * Set up an input element to save history only if value changed
 * @param {string} selector - CSS selector for the input
 * @param {Function} getElementValue - Function to get the current element's value for comparison
 */
function trackInputForHistory(selector, getElementValue) {
  attachHistoryTracking($(selector));
}

/**
 * Same as trackInputForHistory, for an element reference (used for inputs
 * generated at runtime, e.g. the QR content form)
 * @param {HTMLElement} el
 */
function attachHistoryTracking(el) {
  if (!el) return;

  el.addEventListener('focus', () => {
    if (!state.selectedIds[0]) return;
    // Store snapshot of current state when focus begins
    const snapshot = snapshotElements();
    _inputHistoryTracking.set(el, { snapshot, elementId: state.selectedIds[0] });
  });

  el.addEventListener('blur', () => {
    const tracking = _inputHistoryTracking.get(el);
    if (!tracking) return;

    // Compare current state to snapshot - only save if different
    const currentState = JSON.stringify(state.elements);
    const snapshotState = JSON.stringify(tracking.snapshot);

    if (currentState !== snapshotState) {
      // Value changed - push the old state to history
      if (state.historyIndex < state.history.length - 1) {
        state.history = state.history.slice(0, state.historyIndex + 1);
      }
      state.history.push(tracking.snapshot);
      if (state.history.length > HISTORY.MAX_SIZE) {
        state.history.shift();
      } else {
        state.historyIndex++;
      }
      updateUndoRedoButtons();
    }

    _inputHistoryTracking.delete(el);
  });
}

/**
 * Undo last action
 */
function undo() {
  if (state.historyIndex < 0) return;
  lastStep = null;

  // Save current state if we're at the end (so we can redo back to it)
  if (state.historyIndex === state.history.length - 1) {
    const current = snapshotElements();
    state.history.push(current);
  }

  // Restore previous state
  restoreSnapshot(state.history[state.historyIndex]);
  refreshLetterHeights();
  state.historyIndex--;

  // Clear selection if selected elements no longer exist
  state.selectedIds = state.selectedIds.filter(id =>
    state.elements.some(el => el.id === id)
  );

  state.renderer.clearCache();
  render();
  updatePropertiesPanel();
  updateToolbarState();
  updateUndoRedoButtons();
  detectTemplateFields();
  setStatus('Undo');
}

/**
 * Redo last undone action
 */
function redo() {
  if (state.historyIndex >= state.history.length - 2) return;

  state.historyIndex++;
  const nextState = state.history[state.historyIndex + 1];
  if (!nextState) return; // Safety check
  restoreSnapshot(nextState);
  refreshLetterHeights();

  // Clear selection if selected elements no longer exist
  state.selectedIds = state.selectedIds.filter(id =>
    state.elements.some(el => el.id === id)
  );

  state.renderer.clearCache();
  render();
  updatePropertiesPanel();
  updateToolbarState();
  updateUndoRedoButtons();
  detectTemplateFields();
  setStatus('Redo');
}

/**
 * Update undo/redo button states
 */
function updateUndoRedoButtons() {
  const undoBtn = $('#undo-btn');
  const redoBtn = $('#redo-btn');
  if (undoBtn) undoBtn.disabled = state.historyIndex < 0;
  if (redoBtn) redoBtn.disabled = state.historyIndex >= state.history.length - 2;
}

/**
 * Reset history (call when loading a new design)
 */
function resetHistory() {
  state.history = [];
  state.historyIndex = -1;
  updateUndoRedoButtons();
}

const TOAST_DURATION = { error: 5000, default: 2500 };

/**
 * Show a toast notification (outcomes and errors; ambient state goes to the
 * status bar). Styled by the .toast classes in theme.css.
 * @param {string} message - Message to display
 * @param {'success'|'error'|'info'|'warning'} [type='info']
 * @param {number} [duration] - ms; defaults to 5s for errors, 2.5s otherwise
 * @param {{label: string, onClick: Function}} [action] - optional inline action
 * @returns {{dismiss: Function}}
 */
function showToast(message, type = 'info', duration, action) {
  const container = $('#toast-container');
  if (!container) {
    setStatus(message);
    return { dismiss() {} };
  }
  if (!['success', 'error', 'warning', 'info'].includes(type)) type = 'info';
  const ms = duration ?? (action ? 6000 : (TOAST_DURATION[type] ?? TOAST_DURATION.default));

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.style.pointerEvents = 'auto';
  // Errors interrupt; everything else is announced politely by the container
  if (type === 'error') toast.setAttribute('role', 'alert');

  const text = document.createElement('span');
  text.className = 'toast-message';
  text.textContent = message;
  toast.appendChild(text);

  let removed = false;
  let timer = null;
  const dismiss = () => {
    if (removed) return;
    removed = true;
    clearTimeout(timer);
    toast.classList.add('toast-leaving');
    let gone = false;
    const remove = () => { if (!gone) { gone = true; toast.remove(); } };
    toast.addEventListener('animationend', remove, { once: true });
    setTimeout(remove, 400); // no animation (reduced motion / CSS not loaded)
  };

  if (action?.label && typeof action.onClick === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      dismiss();
      action.onClick();
    });
    toast.appendChild(btn);
  }

  // Hover / focus pauses the countdown so a toast can be read or acted on
  let remaining = ms;
  let startedAt = 0;
  const start = () => {
    if (removed) return;
    startedAt = Date.now();
    clearTimeout(timer);
    timer = setTimeout(dismiss, remaining);
  };
  const pause = () => {
    clearTimeout(timer);
    remaining = Math.max(800, remaining - (Date.now() - startedAt));
  };
  toast.addEventListener('mouseenter', pause);
  toast.addEventListener('mouseleave', start);
  toast.addEventListener('focusin', pause);
  toast.addEventListener('focusout', start);

  container.appendChild(toast);
  // Keep the stack short: drop the oldest beyond three
  const live = [...container.querySelectorAll('.toast:not(.toast-leaving)')];
  if (live.length > 3) live.slice(0, live.length - 3).forEach(t => t._dismiss?.());
  toast._dismiss = dismiss;
  start();
  return { dismiss };
}

/**
 * Print progress state
 */
let printProgressCancelled = false;

/**
 * Show print progress modal
 */
function showPrintProgress(title, total) {
  printProgressCancelled = false;
  const modal = $('#print-progress-modal');
  $('#progress-title').textContent = title;
  $('#progress-subtitle').textContent = 'Getting the printer ready…';
  setProgressBar(0);
  $('#progress-detail').textContent = `0 of ${total}`;
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

/** Set the batch progress bar width and its ARIA value */
function setProgressBar(percent) {
  const bar = $('#progress-bar');
  if (!bar) return;
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  bar.style.width = `${p}%`;
  const meter = bar.closest('[role="progressbar"]') || bar;
  meter.setAttribute('aria-valuenow', String(p));
}

/**
 * Update print progress
 * @param {number} current - 1-based item being printed
 * @param {number} total
 * @param {string} [sublabel]
 * @param {number} [itemProgress=0] - 0-100 progress within the current item
 */
function updatePrintProgress(current, total, sublabel = '', itemProgress = 0) {
  const fraction = total > 0 ? ((current - 1) + itemProgress / 100) / total : 0;
  setProgressBar(fraction * 100);
  $('#progress-detail').textContent = `${current} of ${total}`;
  $('#progress-subtitle').textContent = sublabel || `Printing label ${current}…`;
}

/**
 * Hide print progress modal
 */
function hidePrintProgress() {
  const modal = $('#print-progress-modal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

/**
 * Check if print was cancelled
 */
function isPrintCancelled() {
  return printProgressCancelled;
}

/**
 * Update connection status indicator
 */
function updateConnectionStatus(connected) {
  const dot = $('#status-dot');
  const dotStandalone = $('#status-dot-standalone');
  const printerInfoBtn = $('#printer-info-btn');
  const ditherPreviewBtn = $('#dither-preview-btn');
  const connectBtn = $('#connect-btn');
  const connType = $('#conn-type');
  const mobileDot = $('#mobile-status-dot');
  const mobileConnectBtn = $('#mobile-connect-btn');
  const mobileDisconnectBtn = $('#mobile-disconnect-btn');

  dot.classList.toggle('bg-green-500', connected);
  dot.classList.toggle('bg-gray-400', !connected);

  // Update mobile status dot
  if (mobileDot) {
    mobileDot.classList.toggle('bg-green-500', connected);
    mobileDot.classList.toggle('bg-gray-400', !connected);
  }

  // Hide/show desktop connect button and connection type selector
  if (connectBtn) {
    connectBtn.classList.toggle('hidden', connected);
  }
  if (connType) {
    connType.classList.toggle('hidden', connected);
    // On small screens conn-type is already hidden, so only toggle for larger screens
    if (!connected) {
      connType.classList.add('hidden', 'sm:block');
    }
  }

  // Hide/show mobile connect button
  if (mobileConnectBtn) {
    mobileConnectBtn.classList.toggle('hidden', connected);
  }
  if (mobileDisconnectBtn) {
    mobileDisconnectBtn.classList.toggle('hidden', !connected);
  }

  // Show/hide printer info button vs standalone dot
  if (connected) {
    printerInfoBtn.classList.remove('hidden');
    dotStandalone.classList.add('hidden');
    // When printer info button is visible, it has rounded-l-lg, so dither preview shouldn't
    ditherPreviewBtn.classList.remove('rounded-l-lg');
  } else {
    printerInfoBtn.classList.add('hidden');
    dotStandalone.classList.remove('hidden');
    // When printer info button is hidden, dither preview needs rounded-l-lg
    ditherPreviewBtn.classList.add('rounded-l-lg');
    // Hide popup if open
    $('#printer-info-popup').classList.add('hidden');
  }
}

/**
 * Update printer info UI with current data
 */
function updatePrinterInfoUI(deviceName, printerModel) {
  const effectiveModel = printerModel || state.printSettings.printerModel;
  const isDSeries = isDSeriesPrinter(deviceName, effectiveModel);
  const isP12 = isP12Printer(deviceName, effectiveModel);
  const width = getPrinterWidthBytes(deviceName, effectiveModel);

  // Update device info
  $('#pi-device-name').textContent = deviceName || '--';
  $('#pi-model').textContent = getMatchedPattern(deviceName) || effectiveModel || 'Unknown';
  // P12 uses M-series protocol but prints rotated like D-series
  $('#pi-protocol').textContent = isP12 ? 'P12 (rotated, M-series)' : isDSeries ? 'D-series (rotated)' : 'M-series (ESC/POS)';
  $('#pi-width').textContent = isDSeries ? 'Variable' : `${width * 8}px (${Math.round(width * 8 / 8)}mm)`;

  // Update summary in button
  const battery = state.transport?.printerInfo?.battery;
  const summaryParts = [];
  if (getMatchedPattern(deviceName)) {
    summaryParts.push(getMatchedPattern(deviceName));
  }
  if (battery !== null && battery !== undefined) {
    summaryParts.push(`${battery}%`);
  }
  $('#printer-info-summary').textContent = summaryParts.length ? summaryParts.join(' | ') : deviceName?.substring(0, 8) || '--';
}

/**
 * Update the mobile label name display
 */
function updateMobileLabelName() {
  const mobileLabelName = $('#mobile-label-name');
  if (mobileLabelName) {
    mobileLabelName.textContent = state.currentDesignName || 'Untitled Label';
  }
}

/**
 * Update printer info popup with live data from printer queries
 */
function updatePrinterInfoFromQuery(field, value, allInfo) {
  switch (field) {
    case 'battery':
      $('#pi-battery-text').textContent = value !== null ? `${value}%` : '--';
      // Update icon color based on level
      const icon = $('#pi-battery-icon');
      if (value !== null) {
        if (value <= 10) icon.classList.replace('text-gray-400', 'text-red-500');
        else if (value <= 30) icon.classList.replace('text-gray-400', 'text-yellow-500');
        else icon.classList.replace('text-gray-400', 'text-green-500');
      }
      // Update summary
      const deviceName = state.transport?.getDeviceName?.() || '';
      updatePrinterInfoUI(deviceName, state.printSettings.printerModel);
      break;
    case 'paper':
      // Use icon prefix for accessibility (not just color)
      $('#pi-paper').textContent = value === 'ok' ? '✓ OK' : (value === 'out' ? '⚠ Out!' : '--');
      if (value === 'out') {
        $('#pi-paper').classList.add('text-red-600', 'font-semibold');
      } else {
        $('#pi-paper').classList.remove('text-red-600', 'font-semibold');
      }
      break;
    case 'firmware':
      $('#pi-firmware').textContent = value || '--';
      break;
    case 'serial':
      $('#pi-serial').textContent = value || '--';
      break;
  }
}

/**
 * Update label size dropdown options based on connected printer type
 * @param {string} deviceName - BLE device name (optional)
 * @param {string} model - Printer model override (optional)
 */
/**
 * Label size presets for a printer (same lists the label size menu shows)
 * @returns {{rectSizes: object, roundSizes: object, continuousSizes: object, defaultKey: string, isTape: boolean, isDSeries: boolean}}
 */
function getLabelSizePresets(deviceName = '', model = 'auto') {
  const isTape = isTapePrinter(deviceName, model);
  const isDSeries = isDSeriesPrinter(deviceName, model);
  const isPM241 = isPM241Printer(deviceName, model);
  let rectSizes, roundSizes, defaultKey;
  if (isTape) {
    rectSizes = Object.fromEntries(
      Object.entries(TAPE_LABEL_SIZES).filter(([, size]) => size.tapeWidth === state.tapeWidth)
    );
    roundSizes = {};
    defaultKey = `40x${state.tapeWidth}`;
  } else if (isDSeries) {
    rectSizes = D_SERIES_LABEL_SIZES;
    roundSizes = D_SERIES_ROUND_LABELS;
    defaultKey = '40x12';
  } else if (isPM241) {
    rectSizes = PM241_LABEL_SIZES;
    roundSizes = {};
    defaultKey = '102x152';
  } else {
    rectSizes = M_SERIES_LABEL_SIZES;
    roundSizes = M_SERIES_ROUND_LABELS;
    defaultKey = '40x30';
  }
  const continuousSizes = isDSeries ? D_SERIES_CONTINUOUS_SIZES : {};
  return { rectSizes, roundSizes, continuousSizes, defaultKey, isTape, isDSeries };
}

function updateLabelSizeDropdown(deviceName = '', model = 'auto') {
  const select = $('#label-size');
  const currentValue = select.value;
  const currentSize = state.labelSize;

  // Determine printer type and appropriate sizes
  const isTape = isTapePrinter(deviceName, model);
  const isDSeries = isDSeriesPrinter(deviceName, model);
  const isPM241 = isPM241Printer(deviceName, model);

  // Show/hide tape width selector
  updateTapeWidthVisibility(isTape);
  // Show "Continuous" checkbox in Custom row only for D-series
  updateCustomContinuousVisibility(isDSeries);

  let rectSizes, roundSizes, defaultKey;
  if (isTape) {
    // Tape printers (P12/A30) - filter by selected tape width
    rectSizes = Object.fromEntries(
      Object.entries(TAPE_LABEL_SIZES).filter(([key, size]) => size.tapeWidth === state.tapeWidth)
    );
    roundSizes = {}; // No round labels for tape printers
    defaultKey = `40x${state.tapeWidth}`;
  } else if (isDSeries) {
    // D-series uses fixed narrow label sizes + continuous tape options
    rectSizes = D_SERIES_LABEL_SIZES;
    roundSizes = D_SERIES_ROUND_LABELS;
    defaultKey = '40x12';
  } else if (isPM241) {
    // PM-241 shipping label sizes (4-inch width)
    rectSizes = PM241_LABEL_SIZES;
    roundSizes = {}; // No round labels for shipping printer
    defaultKey = '102x152'; // 4x6" default
  } else {
    // Standard M-series label sizes
    rectSizes = M_SERIES_LABEL_SIZES;
    roundSizes = M_SERIES_ROUND_LABELS;
    defaultKey = '40x30';
  }

  const continuousSizes = isDSeries ? D_SERIES_CONTINUOUS_SIZES : {};
  LABEL_SIZES = { ...rectSizes, ...roundSizes, ...continuousSizes };

  // Clear existing options (except custom)
  while (select.options.length > 0) {
    select.remove(0);
  }

  // Add rectangular label options
  for (const [key, size] of Object.entries(rectSizes)) {
    const option = document.createElement('option');
    option.value = key;
    option.textContent = `${size.width} × ${size.height} mm`;
    select.appendChild(option);
  }

  // Add separator and round label options if available
  if (Object.keys(roundSizes).length > 0) {
    const separator = document.createElement('option');
    separator.disabled = true;
    separator.textContent = '── Round Labels ──';
    select.appendChild(separator);

    for (const [key, size] of Object.entries(roundSizes)) {
      const option = document.createElement('option');
      option.value = key;
      option.textContent = key; // e.g., "20mm Round"
      select.appendChild(option);
    }
  }

  // Add continuous tape options for D-series
  if (Object.keys(continuousSizes).length > 0) {
    const separator = document.createElement('option');
    separator.disabled = true;
    separator.textContent = '── Continuous Tape ──';
    select.appendChild(separator);

    for (const [key, size] of Object.entries(continuousSizes)) {
      const option = document.createElement('option');
      option.value = key;
      option.textContent = `${size.width} × ${size.height} mm, continuous`;
      select.appendChild(option);
    }
  }

  // Add custom option
  const customOption = document.createElement('option');
  customOption.value = 'custom';
  customOption.textContent = 'Custom…';
  select.appendChild(customOption);

  // Add multi-label option
  const multiLabelOption = document.createElement('option');
  multiLabelOption.value = 'multi-label';
  multiLabelOption.textContent = 'Several labels across…';
  select.appendChild(multiLabelOption);

  refreshSavedSizes();

  // Try to restore current size or pick a sensible default
  const currentKey = labelSizeKey(currentSize);
  // Printers disagree on which side is the width: 12 × 40 on one is 40 × 12 on another
  const swappedKey = canTurn(currentSize) ? labelSizeKey({ ...currentSize, turned: !currentSize.turned }) : null;
  if (currentValue === 'multi-label') {
    // Keep multi-label mode if already in it
    select.value = 'multi-label';
  } else if (LABEL_SIZES[currentKey]) {
    select.value = currentKey;
    $('#custom-size').classList.add('hidden');
  } else if (LABEL_SIZES[swappedKey]) {
    select.value = swappedKey;
    $('#custom-size').classList.add('hidden');
    if (state.elements.length > 0) {
      // Same label, same view: only how it sits on the roll changes
      const { turned, ...size } = currentSize;
      state.labelSize = turned ? size : { ...size, turned: true };
      applyLabelSize();
    } else {
      state.labelSize = presetLabelSize(swappedKey);
      applyLabelSize();
      zoomToFitIfNeeded();
      render();
    }
  } else if (currentValue === 'custom') {
    select.value = 'custom';
    $('#custom-size').classList.remove('hidden');
  } else {
    // Pick default based on printer type
    select.value = defaultKey;
    state.labelSize = presetLabelSize(defaultKey);
    applyLabelSize();
    state.renderer.clearCache();
    // Auto zoom-to-fit if label is too large at 100% zoom
    zoomToFitIfNeeded();
    render();
    $('#custom-size').classList.add('hidden');
  }

  // Also update mobile dropdown
  updateMobileLabelSizeDropdown(deviceName, model);
  refreshSavedSizes();
  mobileSelectFollowsDesktop();
}

const mobileSelectFollowsDesktop = () => {
  const mobileSelect = $('#mobile-label-size');
  if (mobileSelect) mobileSelect.value = $('#label-size').value;
};

/**
 * Update mobile label size dropdown to match desktop
 * @param {string} deviceName - BLE device name (optional)
 * @param {string} model - Printer model override (optional)
 */
function updateMobileLabelSizeDropdown(deviceName = '', model = 'auto') {
  const mobileSelect = $('#mobile-label-size');
  const desktopSelect = $('#label-size');
  if (!mobileSelect) return;

  // Determine printer type and appropriate sizes
  const isTape = isTapePrinter(deviceName, model);
  const isDSeries = isDSeriesPrinter(deviceName, model);
  const isPM241 = isPM241Printer(deviceName, model);

  let rectSizes, roundSizes;
  if (isTape) {
    // Tape printers - filter by selected tape width
    rectSizes = Object.fromEntries(
      Object.entries(TAPE_LABEL_SIZES).filter(([key, size]) => size.tapeWidth === state.tapeWidth)
    );
    roundSizes = {};
  } else if (isDSeries) {
    rectSizes = D_SERIES_LABEL_SIZES;
    roundSizes = D_SERIES_ROUND_LABELS;
  } else if (isPM241) {
    rectSizes = PM241_LABEL_SIZES;
    roundSizes = {};
  } else {
    rectSizes = M_SERIES_LABEL_SIZES;
    roundSizes = M_SERIES_ROUND_LABELS;
  }

  const continuousSizes = isDSeries ? D_SERIES_CONTINUOUS_SIZES : {};

  // Clear and rebuild mobile dropdown
  while (mobileSelect.options.length > 0) {
    mobileSelect.remove(0);
  }

  // Add rectangular labels
  for (const [key, size] of Object.entries(rectSizes)) {
    const option = document.createElement('option');
    option.value = key;
    option.textContent = `${size.width} × ${size.height} mm`;
    mobileSelect.appendChild(option);
  }

  // Add round labels
  if (Object.keys(roundSizes).length > 0) {
    const separator = document.createElement('option');
    separator.disabled = true;
    separator.textContent = '── Round ──';
    mobileSelect.appendChild(separator);

    for (const [key, size] of Object.entries(roundSizes)) {
      const option = document.createElement('option');
      option.value = key;
      option.textContent = key;
      mobileSelect.appendChild(option);
    }
  }

  // Add continuous tape options for D-series
  if (Object.keys(continuousSizes).length > 0) {
    const separator = document.createElement('option');
    separator.disabled = true;
    separator.textContent = '── Continuous ──';
    mobileSelect.appendChild(separator);

    for (const [key, size] of Object.entries(continuousSizes)) {
      const option = document.createElement('option');
      option.value = key;
      option.textContent = `${size.width} × ${size.height} mm, continuous`;
      mobileSelect.appendChild(option);
    }
  }

  // Add custom option
  const customOption = document.createElement('option');
  customOption.value = 'custom';
  customOption.textContent = 'Custom…';
  mobileSelect.appendChild(customOption);

  // Add multi-label option
  const multiLabelOption = document.createElement('option');
  multiLabelOption.value = 'multi-label';
  multiLabelOption.textContent = 'Several labels across…';
  mobileSelect.appendChild(multiLabelOption);

  // Sync with desktop selection
  mobileSelect.value = desktopSelect.value;
}

/**
 * Check if the currently connected printer is a continuous tape printer (P12/A30)
 * or a D-series with a continuous tape label selected
 * @returns {boolean} True if continuous tape mode is active
 */
function isContinuousTapePrinter() {
  const deviceName = state.transport?.getDeviceName?.() || '';
  const printerModel = state.printSettings.printerModel;
  if (isTapePrinter(deviceName, printerModel)) return true;
  // D-series with continuous label selected
  return !!(state.labelSize && state.labelSize.continuous);
}

/**
 * Show or hide the label length adjust buttons based on printer type
 * Only shown for tape printers (P12/A30)
 */
function updateLengthAdjustButtons() {
  const show = isContinuousTapePrinter();
  $('#label-length-adjust')?.classList.toggle('hidden', !show);
  $('#mobile-label-length-adjust')?.classList.toggle('hidden', !show);
}

/**
 * Show or hide the tape width selector based on printer type
 * @param {boolean} show - Whether to show the tape width selector
 */
function updateTapeWidthVisibility(show) {
  $('#tape-width-selector')?.classList.toggle('hidden', !show);
  $('#mobile-tape-width-selector')?.classList.toggle('hidden', !show);
}

/**
 * Show or hide the "Continuous" checkbox in the Custom size row.
 * Only meaningful for D-series (M-series has no continuous mode; P12/A30 are
 * always continuous and use a different UI).
 * @param {boolean} show - Whether to show the continuous checkbox
 */
function updateCustomContinuousVisibility(show) {
  $('#custom-continuous-wrap')?.classList.toggle('hidden', !show);
  $('#mobile-custom-continuous-wrap')?.classList.toggle('hidden', !show);
  if (!show) {
    if ($('#custom-continuous')) $('#custom-continuous').checked = false;
    if ($('#mobile-custom-continuous')) $('#mobile-custom-continuous').checked = false;
  }
}

/**
 * Handle tape width change from dropdown
 * @param {number} width - New tape width in mm
 */
function setTapeWidth(width) {
  state.tapeWidth = width;

  // Sync both dropdowns
  const desktopSelect = $('#tape-width');
  const mobileSelect = $('#mobile-tape-width');
  if (desktopSelect) desktopSelect.value = width;
  if (mobileSelect) mobileSelect.value = width;

  // Save tape width preference for this device
  saveTapeWidthForDevice();

  // Refresh label size options to match new tape width
  const deviceName = state.transport?.getDeviceName?.() || '';
  const printerModel = state.printSettings.printerModel;
  updateLabelSizeDropdown(deviceName, printerModel);
}

/**
 * Save tape width preference for the current device
 */
function saveTapeWidthForDevice() {
  const deviceName = state.transport?.getDeviceName?.();
  if (!deviceName) return;

  try {
    const stored = localStorage.getItem(STORAGE_KEYS.DEVICE_MAPPING) || '{}';
    const mapping = JSON.parse(stored);

    if (!mapping[deviceName]) {
      mapping[deviceName] = {};
    }
    mapping[deviceName].tapeWidth = state.tapeWidth;

    localStorage.setItem(STORAGE_KEYS.DEVICE_MAPPING, JSON.stringify(mapping));
  } catch (e) {
    console.warn('Failed to save tape width preference:', e);
  }
}

/**
 * Load tape width preference for a device
 * @param {string} deviceName - Device name
 * @returns {number} Tape width in mm (default 12)
 */
function loadTapeWidthForDevice(deviceName) {
  try {
    const stored = localStorage.getItem(STORAGE_KEYS.DEVICE_MAPPING) || '{}';
    const mapping = JSON.parse(stored);
    return mapping[deviceName]?.tapeWidth || 12;
  } catch (e) {
    return 12;
  }
}

/**
 * Adjust the label length by a delta (for continuous tape printers)
 * @param {number} delta - Amount to adjust in mm (positive or negative)
 */
function adjustLabelLength(delta) {
  const onRoll = sizeOnRoll(state.labelSize);
  const currentWidth = onRoll.width;
  const tapeHeight = onRoll.height || 12;
  const newWidth = Math.max(10, Math.min(100, currentWidth + delta));

  if (newWidth !== currentWidth) {
    // Update to custom size, preserve continuous flag and tape height
    const size = { width: newWidth, height: tapeHeight, continuous: state.labelSize.continuous || false };
    state.labelSize = state.labelSize.turned ? turnSize(size) : size;
    $('#label-size').value = 'custom';
    $('#custom-size').classList.remove('hidden');
    syncCustomSizeInputs();

    // Update canvas
    applyLabelSize();
    state.renderer.clearCache();
    render();

    // Sync mobile
    $('#mobile-label-size').value = 'custom';
    $('#mobile-custom-size')?.classList.remove('hidden');
  }
}

// =============================================================================
// LABEL ORIENTATION
// =============================================================================

const ORIENTATION_KEY = 'phomymo_label_orientation';

function readOrientations() {
  try {
    return JSON.parse(localStorage.getItem(ORIENTATION_KEY)) || {};
  } catch (e) {
    return {};
  }
}

/**
 * A preset, shown the way it was last used, or lying down if it's long and
 * narrow. A label that already has content isn't flipped under it.
 */
function presetLabelSize(key) {
  const current = state.labelSize;
  if (key === labelSizeKey(current)) return current;
  const { saved, ...size } = LABEL_SIZES[key];
  if (!canTurn(size)) return size;
  const turned = liesDownByDefault(size) && state.elements.length > 0 && canTurn(current)
    ? current.width > current.height
    : readOrientations()[key] ?? liesDownByDefault(size);
  return turned ? turnSize(size) : size;
}

/** Push state.labelSize to the canvas and everything that shows the size */
function applyLabelSize() {
  const { width, height, round, turned } = state.labelSize;
  state.renderer.turned = !!turned;
  state.renderer.setDimensions(width, height, state.zoom, round || false);
  updatePrintSize();
}

/** Show the current size in the custom W/H boxes */
function syncCustomSizeInputs() {
  const { width, height } = state.labelSize;
  for (const prefix of ['#custom', '#mobile-custom']) {
    const w = $(`${prefix}-width`);
    const h = $(`${prefix}-height`);
    if (!w || !h) continue;
    w.value = width;
    h.value = height;
  }
}

/** Point the label size menu at the current size (a preset, or custom) */
function syncLabelSizeMenu() {
  const key = labelSizeKey(state.labelSize);
  const isPreset = !!LABEL_SIZES[key];
  $('#label-size').value = isPreset ? key : 'custom';
  $('#custom-size').classList.toggle('hidden', isPreset);
  if (!isPreset) syncCustomSizeInputs();
  syncDeleteSizeButtons();
}

/** Switch to the same label shown the other way round */
function showTurned(size) {
  state.labelSize = size;
  applyLabelSize();
  if ($('#label-size').value === 'custom') syncCustomSizeInputs();
  syncMobileLabelSize();
  zoomToFit();
}

// The layout before the last rotation, so rotating straight back restores it exactly
let lastRotation = null;

/** Switch the label between horizontal and vertical */
function rotateLabel() {
  if (state.multiLabel.enabled || !canTurn(state.labelSize)) return;
  const size = turnSize(state.labelSize);
  const before = snapshotElements();
  if (before.length > 0) saveHistory();

  const undoesLast = lastRotation
    && lastRotation.size === state.labelSize
    && lastRotation.after === JSON.stringify(before);
  const to = { width: toDots(size.width), height: toDots(size.height) };
  state.elements = undoesLast ? lastRotation.before : turnLayout(state.elements, to);
  lastRotation = { size, before, after: JSON.stringify(state.elements) };

  const key = labelSizeKey(size);
  if (LABEL_SIZES[key]) {
    safeStorageSet(ORIENTATION_KEY, safeJsonStringify({ ...readOrientations(), [key]: !!size.turned }));
  }

  state.renderer.clearCache();
  showTurned(size);
  updatePropertiesPanel();
  setStatus(`Label is now ${size.width} × ${size.height} mm`);
}

/**
 * Update print size display
 */
function updatePrintSize() {
  const { width, height, round } = state.labelSize;
  if (round) {
    $('#print-size').textContent = `${width}mm round`;
  } else {
    $('#print-size').textContent = `${width} × ${height} mm`;
  }
  const rotateBtn = $('#rotate-label');
  if (rotateBtn) rotateBtn.disabled = state.multiLabel.enabled || !canTurn(state.labelSize);
}

/**
 * Update zoom level display and re-render at new resolution
 */
function updateZoom() {
  $('#zoom-level').textContent = `${Math.round(state.zoom * 100)}%`;
  // Set zoom on renderer for high-resolution rendering (prevents pixelation)
  state.renderer.setZoom(state.zoom);
  render();
}

/**
 * Zoom in
 */
function zoomIn() {
  state.zoom = Math.min(state.zoom + ZOOM.STEP, ZOOM.MAX);
  updateZoom();
}

/**
 * Zoom out
 */
function zoomOut() {
  state.zoom = Math.max(state.zoom - ZOOM.STEP, ZOOM.MIN);
  updateZoom();
}

/**
 * "Fit" button: fit the label to the stage
 */
function zoomReset() {
  zoomToFit();
}

const FIT = { PADDING: 96, PADDING_MOBILE: 20, MAX_ZOOM: 3, LONG_TAPE_RATIO: 4, LONG_TAPE_MIN_ZOOM: 0.5 };

/**
 * Zoom so the whole label fits the stage with breathing room (96px a side
 * on desktop), up to 300%. Very long tapes (aspect > 4) fit their short
 * side instead (at least 50%) and the stage scrolls along the length.
 */
function zoomToFit() {
  const stage = $('#canvas-container')?.parentElement;
  if (!stage || !state.renderer) return;

  const dims = state.renderer.getDimensions();
  if (!dims.width || !dims.height) return;

  const pad = state.mobile?.isMobile ? FIT.PADDING_MOBILE : FIT.PADDING;
  const availW = Math.max(stage.clientWidth - pad * 2, stage.clientWidth * 0.5, 40);
  const availH = Math.max(stage.clientHeight - pad * 2, stage.clientHeight * 0.5, 40);

  const long = Math.max(dims.width, dims.height);
  const short = Math.min(dims.width, dims.height);
  let fit;
  if (long / short > FIT.LONG_TAPE_RATIO) {
    const shortAvail = dims.width >= dims.height ? availH : availW;
    fit = Math.max(FIT.LONG_TAPE_MIN_ZOOM, shortAvail / short);
  } else {
    fit = Math.min(availW / dims.width, availH / dims.height);
  }

  // Tidy value (floor to 5%) within the allowed range
  fit = Math.floor(fit * 20) / 20;
  fit = Math.max(ZOOM.MIN, Math.min(FIT.MAX_ZOOM, ZOOM.MAX, fit));

  state.zoom = fit;
  updateZoom();
  resetPanOffset();
  centerStageScroll(stage);
}

/** Center the stage's scroll position on the label */
function centerStageScroll(stage) {
  if (!stage) return;
  const center = () => {
    stage.scrollLeft = Math.max(0, (stage.scrollWidth - stage.clientWidth) / 2);
    stage.scrollTop = Math.max(0, (stage.scrollHeight - stage.clientHeight) / 2);
  };
  center();
  // Run again once the resized canvas has been laid out
  requestAnimationFrame(center);
}

/** Fit the label to the stage (on load, label size changes and "Fit") */
function fitLabelToStage() {
  zoomToFit();
}

/**
 * Called when the label size changes: always fit (kept for existing callers)
 */
function zoomToFitIfNeeded() {
  zoomToFit();
}

// =============================================================================
// AUTOSAVE
// =============================================================================

const AUTOSAVE_KEY = 'phomymo_autosave';
const AUTOSAVE_DELAY_MS = 600;
const AUTOSAVE_MAX_IMAGE_CHARS = 2 * 1024 * 1024; // ~2MB data URL
let autosaveTimer = null;
let autosaveReady = false; // false until the restore check on load has run

/** Queue a save of the working label (debounced) */
function scheduleAutosave() {
  if (!autosaveReady) return;
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(writeAutosave, AUTOSAVE_DELAY_MS);
}

/** Write the working label to localStorage now */
function writeAutosave() {
  clearTimeout(autosaveTimer);
  const snapshot = {
    v: 1,
    savedAt: Date.now(),
    elements: state.elements,
    labelSize: state.labelSize,
    templateData: state.templateData,
    multiLabel: state.multiLabel,
    currentDesignName: state.currentDesignName,
  };
  const write = (data) => localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(data));
  try {
    write(snapshot);
  } catch (e) {
    // Most likely the storage quota: retry without the biggest images
    try {
      const elements = state.elements.filter(el =>
        !(el.type === 'image' && (el.imageData?.length || 0) > AUTOSAVE_MAX_IMAGE_CHARS));
      write({ ...snapshot, elements, droppedImages: state.elements.length - elements.length });
    } catch (e2) {
      console.warn('Autosave skipped:', e2?.message || e2);
    }
  }
}

/** Read the last autosave, or null */
function readAutosave() {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.elements)) return null;
    return data;
  } catch (e) {
    console.warn('Ignoring unreadable autosave:', e?.message || e);
    return null;
  }
}

/** Clear the canvas to an empty label of the current size */
function startNewLabel() {
  saveHistory();
  state.elements = [];
  state.selectedIds = [];
  state.templateData = [];
  state.selectedRecords = [];
  state.currentDesignName = null;
  if (state.multiLabel.enabled) exitMultiLabelMode();
  state.renderer.clearCache();
  resetHistory();
  updateMobileLabelName();
  updateToolbarState();
  updatePropertiesPanel();
  detectTemplateFields();
  updateTemplateDataTable();
  render();
  setStatus('Ready');
  writeAutosave();
}

/**
 * On load: bring back the last working label, with a "Start new" escape.
 * Must run after the renderer exists and before autosave is enabled.
 */
function restoreAutosave() {
  const data = readAutosave();
  autosaveReady = true;
  if (!data) return false;
  const hasContent = data.elements.length > 0 || (data.templateData?.length || 0) > 0;
  if (!hasContent) return false;
  try {
    applyDesignData(data, data.currentDesignName || null);
    setStatus(data.currentDesignName ? `Design: ${data.currentDesignName}` : 'Ready');
    const note = data.droppedImages
      ? `Restored your last label (${data.droppedImages} large image${data.droppedImages === 1 ? ' was' : 's were'} too big to keep)`
      : 'Restored your last label';
    showToast(note, 'info', 8000, { label: 'Start new', onClick: startNewLabel });
    return true;
  } catch (e) {
    console.error('Autosave restore failed:', e);
    return false;
  }
}

/**
 * Turn the 1-bit print preview on/off: renderer, both toggle buttons
 * (classes + aria-pressed), the #preview-chip stage badge and the status.
 * @param {boolean} on
 */
function setPrintPreview(on) {
  state.ditherPreview = !!on;
  state.renderer.setDitherPreview(state.ditherPreview);
  for (const btn of [$('#dither-preview-btn'), $('#mobile-dither-preview-btn')]) {
    if (!btn) continue;
    btn.classList.toggle('bg-blue-500', state.ditherPreview);
    btn.classList.toggle('text-white', state.ditherPreview);
    btn.classList.toggle('bg-gray-100', !state.ditherPreview);
    btn.classList.toggle('text-gray-700', !state.ditherPreview);
    btn.setAttribute('aria-pressed', String(state.ditherPreview));
  }
  $('#preview-chip')?.classList.toggle('hidden', !state.ditherPreview);
  setStatus(state.ditherPreview ? 'Showing exactly what the printer will print' : 'Back to design view');
  render();
}

/**
 * Render the canvas
 */
function render() {
  // In print preview mode, evaluate expressions so users see actual values
  const elementsToRender = state.ditherPreview
    ? evaluateExpressions(state.elements)
    : state.elements;
  state.renderer.margin = marginDots();
  state.renderer.marginCrossed = state.renderer.margin > 0
    && state.elements.some((el) => labelProblems(el).crossing.length + labelProblems(el).outside.length > 0);
  state.renderer.renderAll(elementsToRender, state.selectedIds, state.alignmentGuides);
  scheduleRulers();
  // Every content change ends in a render: autosave rides on it (debounced)
  scheduleAutosave();
}

/**
 * Detect template fields from current elements
 */
function detectTemplateFields() {
  const previousFields = [...state.templateFields];
  state.templateFields = extractFields(state.elements);

  // If fields changed significantly, clear template data
  const fieldsChanged = previousFields.length !== state.templateFields.length ||
    !previousFields.every(f => state.templateFields.includes(f));

  if (fieldsChanged && state.templateData.length > 0) {
    // Fields changed - keep data but user may need to re-map
    console.log('Template fields changed:', state.templateFields);
  }

  updateTemplateIndicator();
}

/**
 * Update template mode indicator in UI
 */
function updateTemplateIndicator() {
  const fieldCount = $('#template-field-count');
  const fieldTags = $('#template-field-tags');
  const dataCount = $('#template-data-count');
  const printCount = $('#template-print-count');
  const toolbarBtn = $('#template-toolbar-btn');
  const toolbarDivider = $('#template-toolbar-divider');
  const toolbarLabel = $('#template-toolbar-label');
  const templatePanel = $('#template-panel');

  const hasFields = state.templateFields.length > 0;

  if (hasFields) {
    fieldCount.textContent = state.templateFields.length;

    // Show field tags
    fieldTags.innerHTML = state.templateFields.map(f =>
      `<span class="px-2 py-1 bg-purple-100 text-purple-700 rounded-full font-medium">{{${escapeHtml(f)}}}</span>`
    ).join('');

    // Show toolbar button
    toolbarBtn.classList.remove('hidden');
    toolbarDivider.classList.remove('hidden');

    // Update toolbar label with record count
    if (state.templateData.length > 0) {
      const n = state.templateData.length;
      toolbarLabel.textContent = `Data · ${n} row${n === 1 ? '' : 's'}`;
    } else {
      toolbarLabel.textContent = 'Template';
    }
  } else {
    fieldTags.innerHTML = '<span class="text-gray-500">Type {{Name}} in any text, barcode or QR to add a field.</span>';

    // Hide toolbar button and template panel
    toolbarBtn.classList.add('hidden');
    toolbarDivider.classList.add('hidden');
    templatePanel.classList.add('hidden');
  }

  // Update data count
  dataCount.textContent = state.templateData.length;
  printCount.textContent = state.templateData.length;

  // Update mobile template UI
  const mobileStatus = $('#mobile-template-status');
  const mobileFields = $('#mobile-template-fields');
  const mobileFieldTags = $('#mobile-template-field-tags');
  const mobileDataCount = $('#mobile-template-data-count');
  const mobilePrintCount = $('#mobile-template-print-count');

  if (mobileStatus) {
    if (hasFields) {
      mobileStatus.textContent = `${state.templateFields.length} field${state.templateFields.length > 1 ? 's' : ''}`;
      mobileStatus.classList.remove('hidden');
      mobileFields?.classList.remove('hidden');
      if (mobileFieldTags) {
        mobileFieldTags.innerHTML = state.templateFields.map(f =>
          `<span class="px-2 py-0.5 bg-purple-100 text-purple-700 rounded-full text-xs font-medium">{{${escapeHtml(f)}}}</span>`
        ).join('');
      }
    } else {
      mobileStatus.classList.add('hidden');
      mobileFields?.classList.add('hidden');
    }
  }
  if (mobileDataCount) mobileDataCount.textContent = state.templateData.length;
  if (mobilePrintCount) mobilePrintCount.textContent = state.templateData.length;

  // Update field dropdowns for insert field buttons
  updateFieldDropdowns();
  updateTemplateButtonsState();
  scheduleAutosave();
}

/**
 * Print/preview/clear only make sense with rows of data: disable them
 * (desktop and mobile) when there are none.
 */
function updateTemplateButtonsState() {
  const noRows = state.templateData.length === 0;
  ['#template-quick-print', '#template-print-btn', '#template-preview-btn', '#template-clear-all',
   '#template-quick-preview', '#mobile-template-print', '#mobile-template-preview', '#preview-print-selected'].forEach(sel => {
    const btn = $(sel);
    if (btn) btn.disabled = noRows;
  });
}

/**
 * Toggle template panel visibility
 */
function toggleTemplatePanel() {
  const templatePanel = $('#template-panel');
  templatePanel.classList.toggle('hidden');
}

/**
 * Escape HTML for safe insertion
 */
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str ?? '';
  // Also safe inside quoted attributes
  return div.innerHTML.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Update field dropdowns for insert field buttons
 */
function updateFieldDropdowns() {
  const types = ['text', 'barcode', 'qr'];

  for (const type of types) {
    const fieldList = $(`#field-list-${type}`);
    if (!fieldList) continue;

    if (state.templateFields.length > 0) {
      fieldList.innerHTML = state.templateFields.map(f =>
        `<button class="field-option w-full text-left px-3 py-1.5 text-sm hover:bg-purple-50 text-gray-700" data-field="${escapeHtml(f)}" data-type="${type}">{{${escapeHtml(f)}}}</button>`
      ).join('');
    } else {
      fieldList.innerHTML = '<div class="px-3 py-2 text-xs text-gray-400 italic">No fields yet</div>';
    }
  }
}

/**
 * Insert a field placeholder into an input
 */
function insertFieldIntoInput(type, fieldName) {
  let inputEl;
  let propKey;

  switch (type) {
    case 'text':
      inputEl = $('#prop-text-content');
      propKey = 'text';
      break;
    case 'barcode':
      inputEl = $('#prop-barcode-data');
      propKey = 'barcodeData';
      break;
    case 'qr':
      // Insert into the last focused QR form field (e.g. Wi-Fi password),
      // falling back to the raw payload box
      inputEl = getQRFieldInsertTarget();
      propKey = 'qrData';
      break;
  }

  if (!inputEl) return;

  const fieldPlaceholder = `{{${fieldName}}}`;
  const start = inputEl.selectionStart || 0;
  const end = inputEl.selectionEnd || 0;
  const value = inputEl.value;

  // Insert at cursor position
  const newValue = value.substring(0, start) + fieldPlaceholder + value.substring(end);
  inputEl.value = newValue;

  // Update the element
  const element = getSelected();
  if (element && type === 'qr') {
    // Route through the field's own input handler so qrData is rebuilt
    saveHistory();
    inputEl.dispatchEvent(new Event('input', { bubbles: true }));
  } else if (element) {
    modifyElement(element.id, { [propKey]: newValue });
  }

  // Move cursor after inserted field
  const newCursorPos = start + fieldPlaceholder.length;
  inputEl.setSelectionRange(newCursorPos, newCursorPos);
  inputEl.focus();

  // Close dropdown
  $(`#field-dropdown-${type}`).classList.add('hidden');
}

/**
 * Create a new field and insert it
 */
function createAndInsertField(type, fieldName) {
  if (!fieldName.trim()) return;

  // Clean field name (remove invalid characters)
  const cleanName = fieldName.trim().replace(/[{}]/g, '');
  if (!cleanName) return;

  insertFieldIntoInput(type, cleanName);
}

/**
 * Toggle field dropdown visibility
 */
function toggleFieldDropdown(type) {
  const dropdown = $(`#field-dropdown-${type}`);
  const isHidden = dropdown.classList.contains('hidden');

  // Close all dropdowns first
  $$('[id^="field-dropdown-"]').forEach(d => d.classList.add('hidden'));

  if (isHidden) {
    dropdown.classList.remove('hidden');
    // Focus the new field input
    $(`#new-field-${type}`).value = '';
    $(`#new-field-${type}`).focus();
  }
}

/**
 * Add a template data record
 */
function addTemplateRecord(record = null) {
  if (!record) {
    record = createEmptyRecord(state.templateFields);
  }
  state.templateData.push(record);
  state.selectedRecords.push(state.templateData.length - 1);
  updateTemplateDataTable();
}

/**
 * Update a template data record
 */
function updateTemplateRecord(index, field, value) {
  if (index >= 0 && index < state.templateData.length) {
    state.templateData[index][field] = value;
    scheduleAutosave();
  }
}

/**
 * Delete a template data record
 */
function deleteTemplateRecord(index) {
  if (index >= 0 && index < state.templateData.length) {
    state.templateData.splice(index, 1);
    // Update selected records indices
    state.selectedRecords = state.selectedRecords
      .filter(i => i !== index)
      .map(i => i > index ? i - 1 : i);
    updateTemplateDataTable();
  }
}

/**
 * Clear all template data
 */
function clearTemplateData() {
  state.templateData = [];
  state.selectedRecords = [];
  updateTemplateDataTable();
}

/**
 * Toggle record selection for printing
 */
function toggleRecordSelection(index) {
  const idx = state.selectedRecords.indexOf(index);
  if (idx >= 0) {
    state.selectedRecords.splice(idx, 1);
  } else {
    state.selectedRecords.push(index);
    state.selectedRecords.sort((a, b) => a - b);
  }
  updateTemplateDataTable();
}

/**
 * Select all records for printing
 */
function selectAllRecords() {
  state.selectedRecords = state.templateData.map((_, i) => i);
  updateTemplateDataTable();
}

/**
 * Deselect all records
 */
function deselectAllRecords() {
  state.selectedRecords = [];
  updateTemplateDataTable();
}

/**
 * Update the template data table in the dialog
 */
function updateTemplateDataTable() {
  const tableBody = $('#template-data-body');
  const emptyState = $('#template-data-empty');
  const tableHeader = $('#template-data-header');
  const recordCount = $('#template-record-count');

  if (state.templateData.length === 0) {
    emptyState.classList.remove('hidden');
    tableHeader.classList.add('hidden');
    tableBody.innerHTML = '';
    recordCount.textContent = '0 rows';
    updateTemplateIndicator();
    return;
  }

  emptyState.classList.add('hidden');
  tableHeader.classList.remove('hidden');

  // Build header
  tableHeader.innerHTML = `
    <th class="px-2 py-1 text-left text-xs font-medium text-gray-500 w-8">
      <input type="checkbox" id="template-select-all" class="rounded"
        ${state.selectedRecords.length === state.templateData.length ? 'checked' : ''}>
    </th>
    <th class="px-2 py-1 text-left text-xs font-medium text-gray-500 w-8">#</th>
    ${state.templateFields.map(f => `
      <th class="px-2 py-1 text-left text-xs font-medium text-gray-500">${escapeHtml(f)}</th>
    `).join('')}
    <th class="px-2 py-1 text-right text-xs font-medium text-gray-500 w-16">Actions</th>
  `;

  // Build rows
  tableBody.innerHTML = state.templateData.map((record, idx) => `
    <tr class="border-t border-gray-100 hover:bg-gray-50" data-index="${idx}">
      <td class="px-2 py-1">
        <input type="checkbox" class="template-row-select rounded"
          data-index="${idx}" ${state.selectedRecords.includes(idx) ? 'checked' : ''}>
      </td>
      <td class="px-2 py-1 text-xs text-gray-400">${idx + 1}</td>
      ${state.templateFields.map(f => `
        <td class="px-2 py-1">
          <input type="text" class="template-field-input w-full text-base border-0 bg-transparent p-0 focus:ring-1 focus:ring-blue-500 rounded"
            data-index="${idx}" data-field="${escapeHtml(f)}" value="${escapeHtml(record[f] || '')}">
        </td>
      `).join('')}
      <td class="px-2 py-1 text-right">
        <button class="template-delete-row text-red-500 hover:text-red-700 text-xs" data-index="${idx}">Delete</button>
      </td>
    </tr>
  `).join('');

  recordCount.textContent = `${state.templateData.length} row${state.templateData.length !== 1 ? 's' : ''}`;

  // Bind event handlers
  bindTemplateTableEvents();

  // Update properties panel indicator
  updateTemplateIndicator();
}

/**
 * Bind event handlers for template data table
 */
function bindTemplateTableEvents() {
  // Select all checkbox
  const selectAll = $('#template-select-all');
  if (selectAll) {
    selectAll.addEventListener('change', (e) => {
      if (e.target.checked) {
        selectAllRecords();
      } else {
        deselectAllRecords();
      }
    });
  }

  // Row checkboxes
  $$('.template-row-select').forEach(cb => {
    cb.addEventListener('change', (e) => {
      toggleRecordSelection(parseInt(e.target.dataset.index));
    });
  });

  // Field inputs
  $$('.template-field-input').forEach(input => {
    input.addEventListener('change', (e) => {
      updateTemplateRecord(
        parseInt(e.target.dataset.index),
        e.target.dataset.field,
        e.target.value
      );
    });
  });

  // Delete buttons
  $$('.template-delete-row').forEach(btn => {
    btn.addEventListener('click', (e) => {
      deleteTemplateRecord(parseInt(e.target.dataset.index));
    });
  });
}

/**
 * Handle CSV file import with validation
 * @param {File} file - CSV file to import
 */
function handleCSVFileImport(file) {
  // Validate file at function boundary
  const validation = validateCSVFile(file);
  if (!validation.valid) {
    showToast(validation.error, 'error');
    return;
  }

  const reader = new FileReader();
  reader.onload = (evt) => {
    importCSVData(evt.target.result);
  };
  reader.onerror = () => {
    reportError("Couldn't read that CSV file. Try saving it again as CSV (UTF-8).", reader.error);
  };
  reader.readAsText(file);
}

/**
 * Import CSV data
 */
function importCSVData(csvString) {
  const result = parseCSV(csvString);

  if (result.errors.length > 0) {
    console.warn('CSV parse warnings:', result.errors);
  }

  if (result.records.length === 0) {
    showToast('That CSV has no rows. The first line should be column names, then one line per label.', 'warning', 6000);
    return;
  }

  // Fields with no matching column (exact or case-insensitive)
  const csvColumns = Object.keys(result.records[0] || {});
  const lowerColumns = csvColumns.map(c => c.toLowerCase());
  const unmatched = state.templateFields.filter(f => !lowerColumns.includes(f.toLowerCase()));

  // Map CSV columns to template fields
  const mappedRecords = result.records.map(csvRecord => {
    const record = createEmptyRecord(state.templateFields);
    for (const field of state.templateFields) {
      // Try exact match first, then case-insensitive
      if (csvRecord.hasOwnProperty(field)) {
        record[field] = csvRecord[field];
      } else {
        const lowerField = field.toLowerCase();
        const matchingKey = Object.keys(csvRecord).find(k => k.toLowerCase() === lowerField);
        if (matchingKey) {
          record[field] = csvRecord[matchingKey];
        }
      }
    }
    return record;
  });

  state.templateData = mappedRecords;
  state.selectedRecords = mappedRecords.map((_, i) => i);
  updateTemplateDataTable();
  const n = mappedRecords.length;
  const imported = `Imported ${n} row${n === 1 ? '' : 's'}.`;
  if (unmatched.length > 0) {
    const missing = unmatched.map(f => `{{${f}}}`).join(', ');
    showToast(`${imported} No column for ${missing}. Your CSV has: ${csvColumns.join(', ')}.`, 'warning', 9000);
  } else {
    showToast(imported, 'success');
  }
}

/**
 * Show template data dialog
 */
function showTemplateDataDialog() {
  $('#template-fields-list').textContent = state.templateFields.join(', ');
  updateTemplateDataTable();
  $('#template-data-dialog').classList.remove('hidden');
}

/**
 * Hide template data dialog
 */
function hideTemplateDataDialog() {
  $('#template-data-dialog').classList.add('hidden');
}

/**
 * Show preview dialog with label thumbnails
 */
function showPreviewDialog() {
  if (state.templateData.length === 0) {
    showToast('Add at least one row of data to preview labels.', 'warning');
    return;
  }

  const grid = $('#preview-grid');
  const recordsToPreview = state.selectedRecords.length > 0
    ? state.selectedRecords
    : state.templateData.map((_, i) => i);

  // Generate thumbnails
  grid.innerHTML = recordsToPreview.map(idx => {
    const record = state.templateData[idx];
    const firstField = state.templateFields[0];
    const label = record[firstField] || `Record ${idx + 1}`;

    return `
      <div class="preview-thumbnail cursor-pointer hover:ring-2 hover:ring-blue-500 rounded-lg p-2 bg-gray-50"
           data-index="${idx}">
        <canvas class="preview-canvas bg-paper shadow rounded w-full" data-index="${idx}"></canvas>
        <div class="text-xs text-gray-600 mt-1 truncate text-center">${escapeHtml(label)}</div>
        <div class="text-xs text-gray-400 text-center">#${idx + 1}</div>
      </div>
    `;
  }).join('');

  // Render previews
  requestAnimationFrame(() => {
    $$('.preview-canvas').forEach(canvas => {
      const idx = parseInt(canvas.dataset.index);
      renderPreviewThumbnail(canvas, idx);
    });
  });

  // Bind click handlers for full preview
  $$('.preview-thumbnail').forEach(thumb => {
    thumb.addEventListener('click', () => {
      showFullPreview(parseInt(thumb.dataset.index));
    });
  });

  $('#preview-count').textContent = `${recordsToPreview.length} label${recordsToPreview.length !== 1 ? 's' : ''}`;
  $('#preview-dialog').classList.remove('hidden');
}

/**
 * Hide preview dialog
 */
function hidePreviewDialog() {
  $('#preview-dialog').classList.add('hidden');
}

/**
 * Render a preview thumbnail
 */
function renderPreviewThumbnail(canvas, recordIndex) {
  const record = state.templateData[recordIndex];
  if (!record) return;

  // Substitute fields and evaluate expressions
  const substitutedElements = substituteFields(state.elements, record);
  const mergedElements = evaluateExpressions(substitutedElements);

  // Create a temporary renderer at smaller scale
  const scale = 0.5;
  const dims = state.renderer.getDimensions();
  canvas.width = dims.width * scale;
  canvas.height = dims.height * scale;

  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, dims.width, dims.height);

  // Render elements (simplified - reuse main renderer logic)
  state.renderer.renderAllToContext(ctx, mergedElements, []);
}

/**
 * Show full-size preview of a single label
 */
function showFullPreview(recordIndex) {
  state.currentPreviewIndex = recordIndex;

  const record = state.templateData[recordIndex];
  const substitutedElements = substituteFields(state.elements, record);
  const mergedElements = evaluateExpressions(substitutedElements);

  // Render to full preview canvas
  const canvas = $('#full-preview-canvas');
  const dims = state.renderer.getDimensions();
  canvas.width = dims.width;
  canvas.height = dims.height;

  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, dims.width, dims.height);
  state.renderer.renderAllToContext(ctx, mergedElements, []);

  // Update label info
  const firstField = state.templateFields[0];
  const label = record[firstField] || `Record ${recordIndex + 1}`;
  $('#full-preview-title').textContent = `Label ${recordIndex + 1}: ${label}`;

  // Update include checkbox
  $('#full-preview-include').checked = state.selectedRecords.includes(recordIndex);

  $('#full-preview-dialog').classList.remove('hidden');
}

/**
 * Hide full preview dialog
 */
function hideFullPreview() {
  $('#full-preview-dialog').classList.add('hidden');
}

/**
 * Navigate to previous/next preview
 */
function navigatePreview(direction) {
  const indices = state.selectedRecords.length > 0
    ? state.selectedRecords
    : state.templateData.map((_, i) => i);

  const currentPos = indices.indexOf(state.currentPreviewIndex);
  let newPos = currentPos + direction;

  if (newPos < 0) newPos = indices.length - 1;
  if (newPos >= indices.length) newPos = 0;

  showFullPreview(indices[newPos]);
}

/**
 * Print batch of labels
 */
async function handleBatchPrint() {
  const recordsToPrint = state.selectedRecords.length > 0
    ? state.selectedRecords
    : state.templateData.map((_, i) => i);

  if (recordsToPrint.length === 0) {
    showToast('No rows selected. Tick the rows you want to print.', 'warning');
    return;
  }

  if (!tryBeginPrint()) return;

  const { density, feed, printerModel } = state.printSettings;
  const batchButtons = ['#template-print-btn', '#template-quick-print', '#preview-print-selected', '#mobile-template-print']
    .map(sel => $(sel)).filter(Boolean);
  let printedRows = 0;

  // Calculate total prints based on multi-label mode
  const isMultiLabel = state.multiLabel.enabled;
  const cloneMode = state.multiLabel.cloneMode;
  const labelsAcross = state.multiLabel.labelsAcross;

  // In multi-label mode with clone mode OFF, records fill zones sequentially
  // So N records with M zones = ceil(N/M) rows to print
  const totalRecords = recordsToPrint.length;
  const totalRows = isMultiLabel && !cloneMode
    ? Math.ceil(totalRecords / labelsAcross)
    : totalRecords;

  try {
    batchButtons.forEach(b => { b.disabled = true; });

    // Ensure connected
    if (!state.transport || !state.transport.isConnected()) {
      const dataDialogWasOpen = !$('#template-data-dialog')?.classList.contains('hidden');
      hideTemplateDataDialog();
      if (!(await ensureConnected())) {
        setStatus('Printer not connected. Press Connect, choose your printer, then print again.', { error: true });
        return;
      }
      if (dataDialogWasOpen) showTemplateDataDialog();
    }

    // Show progress modal
    const labelText = isMultiLabel && !cloneMode
      ? `Printing ${totalRows} row${totalRows !== 1 ? 's' : ''} (${totalRecords} labels)`
      : `Printing ${totalRecords} label${totalRecords !== 1 ? 's' : ''}`;
    showPrintProgress(labelText, totalRows);

    for (let rowIndex = 0; rowIndex < totalRows; rowIndex++) {
      // Check for cancellation
      if (isPrintCancelled()) {
        showToast(`Stopped after ${rowIndex} of ${totalRows}.`, 'warning');
        break;
      }

      let substitutedElements;

      if (isMultiLabel && !cloneMode) {
        // Clone mode OFF: Different record per zone
        // Get records for this row (up to labelsAcross records)
        const startIdx = rowIndex * labelsAcross;
        const rowRecords = [];
        for (let z = 0; z < labelsAcross; z++) {
          const recordIdx = startIdx + z;
          if (recordIdx < recordsToPrint.length) {
            rowRecords[z] = state.templateData[recordsToPrint[recordIdx]];
          }
          // If no more records, zone will be empty (no substitution)
        }
        substitutedElements = substituteFieldsByZone(state.elements, rowRecords, labelsAcross);

        updatePrintProgress(rowIndex + 1, totalRows, `Printing row ${rowIndex + 1}…`);
      } else {
        // Clone mode ON or single-label: Same data for all zones
        const recordIndex = recordsToPrint[rowIndex];
        const record = state.templateData[recordIndex];
        substitutedElements = substituteFields(state.elements, record);

        updatePrintProgress(rowIndex + 1, totalRows, `Printing label ${rowIndex + 1}…`);
      }

      // Evaluate instant expressions (date/time, etc.)
      const mergedElements = evaluateExpressions(substitutedElements);

      // Render to raster (use raw format for rotated printers like D-series and P12)
      const deviceName = state.transport.getDeviceName?.() || '';
      const printerWidth = getPrinterWidthBytes(deviceName, printerModel);
      const printerAlignment = getPrinterAlignment(deviceName, printerModel);
      // Force threshold mode for TSPL printers (shipping labels need crisp barcodes)
      let ditherMode = getDitherMode(mergedElements);
      if (ditherMode === 'auto' && isTSPLPrinter(deviceName, printerModel)) {
        ditherMode = 'threshold';
      }
      const rasterData = isRotatedPrinter(deviceName, printerModel)
        ? state.renderer.getRasterDataRaw(mergedElements, ditherMode)
        : state.renderer.getRasterData(mergedElements, printerWidth, 203, ditherMode, printerAlignment);

      // Print
      await print(state.transport, rasterData, {
        isBLE: state.connectionType === 'ble',
        deviceName,
        printerModel,
        density,
        feed,
        continuous: !!(state.labelSize?.continuous),
        onProgress: (progress) => {
          updatePrintProgress(rowIndex + 1, totalRows, `Sending… ${progress}%`, progress);
        },
      });
      printedRows++;

      // Delay between prints
      if (rowIndex < totalRows - 1 && !isPrintCancelled()) {
        updatePrintProgress(rowIndex + 1, totalRows, 'Next label…', 100);
        await new Promise(r => setTimeout(r, 500));
      }
    }

    if (!isPrintCancelled()) {
      setStatus('Ready');
      if (isMultiLabel && !cloneMode) {
        showToast(`Printed ${totalRows} row${totalRows !== 1 ? 's' : ''} (${totalRecords} labels)`, 'success');
      } else {
        announcePrinted(totalRecords);
      }
    }

  } catch (error) {
    logError(error, 'handleBatchPrint');
    const detail = error?.message || 'Unknown error';
    const msg = printedRows > 0
      ? `Printing stopped after ${printedRows} of ${totalRows}. ${detail}`
      : `Print failed. ${detail}`;
    setStatus(msg, { error: true });
    showToast(msg, 'error');
  } finally {
    hidePrintProgress();
    endPrint();
    updateTemplateButtonsState();
  }
}

/**
 * Print single label from preview
 */
async function handlePrintSinglePreview() {
  const recordIndex = state.currentPreviewIndex;
  const record = state.templateData[recordIndex];

  if (!record) {
    showToast('Add at least one row of data to preview labels.', 'warning');
    return;
  }

  if (!tryBeginPrint()) return;

  const btn = $('#full-preview-print');
  const originalText = getButtonLabel(btn);
  const { density, feed, printerModel } = state.printSettings;

  try {
    btn.disabled = true;
    setButtonLabel(btn, 'Printing…');

    // Ensure connected
    if (!state.transport || !state.transport.isConnected()) {
      hideFullPreview();
      if (!(await ensureConnected())) {
        setStatus('Printer not connected. Press Connect, choose your printer, then print again.', { error: true });
        return;
      }
    }

    // Substitute fields and evaluate expressions
    const substitutedElements = substituteFields(state.elements, record);
    const mergedElements = evaluateExpressions(substitutedElements);

    // Render to raster (use raw format for rotated printers like D-series and P12)
    const deviceName = state.transport.getDeviceName?.() || '';
    const printerWidth = getPrinterWidthBytes(deviceName, printerModel);
    const printerAlignment = getPrinterAlignment(deviceName, printerModel);
    // Force threshold mode for TSPL printers (shipping labels need crisp barcodes)
    let ditherMode = getDitherMode(mergedElements);
    if (ditherMode === 'auto' && isTSPLPrinter(deviceName, printerModel)) {
      ditherMode = 'threshold';
    }
    const rasterData = isRotatedPrinter(deviceName, printerModel)
      ? state.renderer.getRasterDataRaw(mergedElements, ditherMode)
      : state.renderer.getRasterData(mergedElements, printerWidth, 203, ditherMode, printerAlignment);

    // Print
    await print(state.transport, rasterData, {
      isBLE: state.connectionType === 'ble',
      deviceName,
      printerModel,
      density,
      feed,
      continuous: !!(state.labelSize?.continuous),
      onProgress: (progress) => {
        setButtonLabel(btn, `Printing… ${progress}%`);
      },
    });

    setStatus('Ready');
    announcePrinted(1);

  } catch (error) {
    logError(error, 'handlePrintSinglePreview');
    const msg = `Print failed. ${error?.message || 'Unknown error'}`;
    setStatus(msg, { error: true });
    showToast(msg, 'error');
  } finally {
    setButtonLabel(btn, originalText);
    btn.disabled = false;
    endPrint();
  }
}

/**
 * Get selected elements
 */
function getSelectedElements() {
  return state.elements.filter(e => state.selectedIds.includes(e.id));
}

/**
 * Get single selected element (for properties panel - only when one selected)
 */
function getSelected() {
  if (state.selectedIds.length === 1) {
    return state.elements.find(e => e.id === state.selectedIds[0]);
  }
  return null;
}

/**
 * Select an element (replaces current selection)
 * If element is part of a group, select entire group
 */
function selectElement(id, addToSelection = false) {
  const element = state.elements.find(e => e.id === id);
  if (!element) return;

  // If element is in a group, get all group members
  let idsToSelect = [id];
  if (element.groupId) {
    const groupMembers = getGroupMembers(state.elements, element.groupId);
    idsToSelect = groupMembers.map(e => e.id);
  }

  if (addToSelection) {
    // Add to existing selection (Shift+click)
    const newIds = new Set([...state.selectedIds, ...idsToSelect]);
    state.selectedIds = Array.from(newIds);
  } else {
    // Replace selection
    state.selectedIds = idsToSelect;
  }

  updateToolbarState();
  updatePropertiesPanel();
  render();
}

/**
 * Toggle element selection (for Shift+click)
 */
function toggleElementSelection(id) {
  const element = state.elements.find(e => e.id === id);
  if (!element) return;

  // If element is in a group, toggle entire group
  let idsToToggle = [id];
  if (element.groupId) {
    const groupMembers = getGroupMembers(state.elements, element.groupId);
    idsToToggle = groupMembers.map(e => e.id);
  }

  const isSelected = state.selectedIds.includes(id);
  if (isSelected) {
    // Remove from selection
    state.selectedIds = state.selectedIds.filter(sid => !idsToToggle.includes(sid));
  } else {
    // Add to selection
    const newIds = new Set([...state.selectedIds, ...idsToToggle]);
    state.selectedIds = Array.from(newIds);
  }

  updateToolbarState();
  updatePropertiesPanel();
  render();
}

/**
 * Deselect all elements
 */
function deselect() {
  state.selectedIds = [];
  updateToolbarState();
  updatePropertiesPanel();
  render();
}

/**
 * Update element and re-render
 */
function modifyElement(id, changes) {
  changes = keepLetterHeight(state.elements.find((el) => el.id === id), changes);
  state.elements = updateElement(state.elements, id, changes);

  // Only clear cache if content or size changed (not just position/rotation)
  const contentKeys = ['width', 'height', 'text', 'fontSize', 'fontFamily', 'fontWeight', 'fontStyle', 'textDecoration', 'background', 'noWrap', 'clipOverflow', 'autoScale', 'verticalAlign', 'imageData', 'barcodeData', 'barcodeFormat', 'qrData', 'qrContent', 'qrOptions', 'brightness', 'contrast', 'dither', 'showText', 'textFontSize', 'textBold'];
  const needsCacheClear = Object.keys(changes).some(key => contentKeys.includes(key));
  if (needsCacheClear) {
    state.renderer.clearCache(id);
  }

  // Detect template fields if text/barcode/qr data changed
  const templateKeys = ['text', 'barcodeData', 'qrData'];
  if (Object.keys(changes).some(key => templateKeys.includes(key))) {
    detectTemplateFields();
  }

  // Auto-clone after property changes
  autoCloneIfEnabled();

  render();
  updatePropertiesPanel();
}

/**
 * Start inline editing of a text element
 * Shows a textarea overlay positioned over the element
 */
function startInlineEdit(elementId) {
  const element = state.elements.find(e => e.id === elementId);
  if (!element || element.type !== 'text') return;

  // Save history before editing starts (for undo)
  saveHistory();

  // Save current text for potential cancel
  state.editingTextId = elementId;
  state.editingOriginalText = element.text;

  positionInlineEditor(element);

  // Set content and show
  const editor = $('#inline-text-editor');
  editor.value = element.text || '';
  editor.classList.remove('hidden');
  editor.focus();
  editor.select();
}

/** Lay the inline editor exactly over its text element */
function positionInlineEditor(element) {
  const editor = $('#inline-text-editor');
  const canvas = $('#preview-canvas');
  const canvasRect = canvas.getBoundingClientRect();
  const zoom = state.renderer.zoom;

  // Canvas CSS size is scaled by zoom, so scale element coordinates too
  const baseLabelOffsetX = state.renderer.baseLabelOffsetX;
  const baseLabelOffsetY = state.renderer.baseLabelOffsetY;
  const left = canvasRect.left + (baseLabelOffsetX + element.x) * zoom;
  const top = canvasRect.top + (baseLabelOffsetY + element.y) * zoom;
  const width = element.width * zoom;
  const height = element.height * zoom;

  // Apply styles to match the element (scaled by zoom)
  Object.assign(editor.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`,
    transform: `rotate(${element.rotation || 0}deg)`,
    transformOrigin: 'top left',
    fontFamily: element.fontFamily || 'Inter, sans-serif',
    fontSize: `${(element.fontSize || 24) * zoom}px`,
    fontWeight: element.fontWeight || 'normal',
    fontStyle: element.fontStyle || 'normal',
    textAlign: element.align || 'left',
    color: element.color === 'white' ? '#fff' : '#000',
    lineHeight: '1.2',
  });
}

/**
 * Stop inline editing
 * @param {boolean} save - Whether to save changes (false = cancel/revert)
 */
function stopInlineEdit(save = true) {
  if (!state.editingTextId) return;

  const editor = $('#inline-text-editor');

  if (save) {
    // Nothing to write: the editor's input listener already committed every
    // keystroke. Writing editor.value here would clobber edits made elsewhere
    // (e.g. in the inspector) after the editor lost focus - the editor's value
    // is stale by then.
  } else {
    // Revert to original text
    modifyElement(state.editingTextId, { text: state.editingOriginalText });
  }

  editor.classList.add('hidden');
  state.editingTextId = null;
  state.editingOriginalText = null;
  state.growingTextId = null;
  syncSizeNotes();
}

/**
 * Update toolbar button states
 */
function updateToolbarState() {
  const hasSelection = state.selectedIds.length > 0;
  const hasMultipleSelected = state.selectedIds.length > 1;
  const selectedElements = getSelectedElements();

  // Check if selection contains any grouped elements
  const hasGroupedElements = selectedElements.some(e => e.groupId);
  // Check if all selected elements are in the same group
  const groupIds = new Set(selectedElements.map(e => e.groupId).filter(Boolean));
  const canUngroup = groupIds.size === 1 && hasGroupedElements;

  $('#duplicate-btn').disabled = !hasSelection;
  $('#delete-btn').disabled = !hasSelection;
  $('#bring-front').disabled = !hasSelection;
  $('#send-back').disabled = !hasSelection;

  // Group button: enabled when 2+ ungrouped elements selected
  const groupBtn = $('#group-btn');
  if (groupBtn) {
    groupBtn.disabled = !hasMultipleSelected || hasGroupedElements;
  }

  // Ungroup button: enabled when a group is selected
  const ungroupBtn = $('#ungroup-btn');
  if (ungroupBtn) {
    ungroupBtn.disabled = !canUngroup;
  }

  // Align tools: one item aligns to the label, several align to each other
  $$('.align-tool').forEach(btn => { btn.disabled = !hasSelection; });
}

const ELEMENT_TYPE_NAMES = { text: 'Text', image: 'Image', barcode: 'Barcode', qr: 'QR code', shape: 'Shape' };
let emptyPropsMarkup = null;

/**
 * Update the inspector header (title + short description of the selection)
 */
function updateInspectorHeader(element, selectedCount) {
  const title = $('#props-title');
  const subtitle = $('#props-subtitle');
  if (!title || !subtitle) return;
  if (element) {
    title.textContent = ELEMENT_TYPE_NAMES[element.type] || 'Properties';
    subtitle.textContent = getElementLabel(element);
  } else if (selectedCount > 1) {
    title.textContent = 'Selection';
    subtitle.textContent = `${selectedCount} elements`;
  } else {
    title.textContent = 'Properties';
    subtitle.textContent = '';
  }
}

// =============================================================================
// SIZES AND DISTANCES IN MM
// =============================================================================

const LAYOUT_KEY = 'phomymo_layout';

function saveLayoutSettings() {
  safeStorageSet(LAYOUT_KEY, safeJsonStringify(state.layout));
}

/** Read the saved margin, ruler and snapping preferences */
function loadLayoutSettings() {
  const saved = safeJsonParse(safeStorageGet(LAYOUT_KEY), null) || {};
  const { margin, rulers, snap, screen, screenObject } = saved;
  if (Number.isFinite(margin)) state.layout.margin = Math.max(0, Math.min(MAX_MARGIN_MM, margin));
  if (typeof rulers === 'boolean') state.layout.rulers = rulers;
  if (typeof snap === 'boolean') state.layout.snap = snap;
  if (Number.isFinite(screen) && screen > 0) state.layout.screen = screen;
  if (Object.hasOwn(SCREEN_OBJECTS, screenObject)) state.layout.screenObject = screenObject;
}

const MAX_MARGIN_MM = 20;
const MAX_SIZE_MM = 400;

const labelArea = () => state.renderer.getSingleLabelDimensions();
const marginDots = () => toDots(state.layout.margin);
const isRoundLabel = () => !!state.labelSize.round && !state.multiLabel.enabled;

/** Turned by exactly 90° or 270°, so its width is seen as its height */
const isQuarterTurned = (el) => Math.abs((el.rotation || 0) % 180) === 90;

/** Width and height as they appear on the label */
const seenSize = (el) => (isQuarterTurned(el)
  ? { width: el.height, height: el.width }
  : { width: el.width, height: el.height });

let codeGeometryCache = new Map();

/**
 * Smallest sizes of a QR code or barcode, in dots at one dot per square or bar.
 * `unit` is the whole code, `ink` the part without the white border.
 * @returns {?{unit: number, ink: number, sharp: boolean}} null if it can't be encoded
 */
function codeGeometry(el) {
  const isQR = el.type === 'qr';
  const row = state.templateData[0];
  const key = [el.type, isQR ? el.qrData : el.barcodeData, isQR ? qrOptionsKey(normalizeQROptions(el.qrOptions)) : el.barcodeFormat,
    row ? JSON.stringify(row) : ''].join('|');
  if (codeGeometryCache.has(key)) return codeGeometryCache.get(key);

  let geometry = null;
  if (isQR) {
    const info = getQRInfo(el);
    if (info.ok) {
      geometry = { unit: info.layout.totalModules, ink: info.size, sharp: normalizeQROptions(el.qrOptions).snap };
    }
  } else {
    const filled = row ? substituteFields([el], row)[0] : el;
    const modules = state.renderer.barcodeModules(evaluateExpressions([filled])[0].barcodeData, el.barcodeFormat);
    if (modules) geometry = { unit: modules, ink: modules, sharp: true };
  }
  if (codeGeometryCache.size > 50) codeGeometryCache = new Map();
  codeGeometryCache.set(key, geometry);
  return geometry;
}

const isCode = (el) => el.type === 'qr' || el.type === 'barcode';
const codeSize = (el) => Math.round(el.type === 'qr' ? Math.min(el.width, el.height) : el.width);

/** Bounds of what actually prints: a code's white border doesn't count */
function inkBounds(el) {
  const code = isCode(el) && codeGeometry(el);
  if (!code) return getElementBounds(el);
  const perModule = codeSize(el) / code.unit;
  const ink = (code.sharp ? Math.floor(perModule) : perModule) * code.ink;
  if (!ink) return getElementBounds(el);
  const width = ink;
  const height = el.type === 'qr' ? ink : el.height;
  return getElementBounds({
    ...el, width, height, x: el.x + (el.width - width) / 2, y: el.y + (el.height - height) / 2,
  });
}

const labelProblems = (el) => edgeProblems(inkBounds(el), labelArea(), marginDots(), isRoundLabel());

// ---------------------------------------------------------------------------
// Changing elements
// ---------------------------------------------------------------------------

/**
 * Change elements in place. The phone settings sheet keeps a reference to the
 * element it was opened for, so replacing the object would leave it stale.
 * @param {Map<string, object>} changesById
 */
function applyChanges(changesById) {
  for (const el of state.elements) {
    const changes = changesById.get(el.id);
    if (!changes) continue;
    Object.assign(el, changes);
    if (Object.keys(changes).some((key) => key !== 'x' && key !== 'y' && key !== 'rotation')) {
      state.renderer.clearCache(el.id);
    }
  }
  autoCloneIfEnabled();
  render();
  updatePropertiesPanel();
}

/**
 * What to set so an element gets a new size. Shapes resized here print at
 * exactly that size (outline inside), and a line's height is its thickness.
 */
function sizeChanges(el, width, height) {
  if (el.type !== 'shape') return { width, height };
  if (el.shapeType !== 'line') return { width, height, exactSize: true };
  const thickness = height === el.height && !el.exactSize ? (el.strokeWidth || 2) : height;
  return { width, height: thickness, strokeWidth: thickness, exactSize: true };
}

const imageRatio = (el) => (el.naturalWidth && el.naturalHeight ? el.naturalWidth / el.naturalHeight : el.width / el.height);
const keepsRatio = (el) => el.type === 'image' && el.lockAspectRatio !== false;

/** Give an element a typed width or height; its top left corner stays put */
function typedSizeChanges(el, key, dots) {
  const smallest = el.type === 'shape' ? 1 : DOTS_PER_MM;
  const size = Math.max(smallest, Math.min(toDots(MAX_SIZE_MM), dots));
  const own = isQuarterTurned(el) ? (key === 'width' ? 'height' : 'width') : key;
  let { width, height } = el;
  if (own === 'width') width = size; else height = size;
  if (el.type === 'qr') {
    width = height = size;
  } else if (keepsRatio(el)) {
    if (own === 'width') height = Math.max(1, Math.round(size / imageRatio(el)));
    else width = Math.max(1, Math.round(size * imageRatio(el)));
  }
  const changes = sizeChanges(el, width, height);
  const before = getElementBounds(el);
  const after = getElementBounds({ ...el, ...changes });
  return { ...changes, x: el.x + before.x - after.x, y: el.y + before.y - after.y };
}

const letterRatio = (el) => state.renderer.capitalRatio(el);
const codeTextRatio = (el) => state.renderer.capitalRatio({ fontFamily: 'monospace', fontWeight: el.textBold ? 'bold' : 'normal' });
const letterDots = (el) => (el.fontSize || 24) * letterRatio(el);

/** Font size for a letter height, remembered so it can be corrected once the font has loaded */
function letterChanges(el, mm) {
  const fontSize = (mm * DOTS_PER_MM) / letterRatio(el);
  return { fontSize, letter: { mm, fontSize } };
}

/** Another font, or bold/italic, keeps the letters the same height */
function keepLetterHeight(el, changes) {
  if (el?.type !== 'text' || 'fontSize' in changes) return changes;
  if (!['fontFamily', 'fontWeight', 'fontStyle'].some((key) => key in changes)) return changes;
  const mm = el.letter?.fontSize === el.fontSize ? el.letter.mm : letterDots(el) / DOTS_PER_MM;
  return { ...changes, ...letterChanges({ ...el, ...changes }, mm) };
}

/** Fonts load late, and letter heights measured before that used a stand-in */
function refreshLetterHeights() {
  let changed = false;
  for (const el of state.elements) {
    if (el.type !== 'text' || !el.letter || el.letter.fontSize !== el.fontSize) continue;
    const next = letterChanges(el, el.letter.mm);
    if (Math.abs(next.fontSize - el.fontSize) < 0.01) continue;
    Object.assign(el, next);
    changed = true;
  }
  return changed;
}

/** Selected items, with each group counted as one (unless only one group is selected) */
function selectedUnits() {
  const selected = getSelectedElements();
  const units = new Map();
  for (const el of selected) {
    const key = el.groupId || el.id;
    units.set(key, [...(units.get(key) || []), el]);
  }
  return units.size > 1 ? [...units.values()] : selected.map((el) => [el]);
}

const GAP_AXIS = { gapX: 'x', gapY: 'y' };

/** Exact value of a measurement in dots; null when the selected items differ */
function measuredDots(key) {
  const selected = getSelectedElements();
  if (key === 'margin') return marginDots();
  if (!selected.length) return null;
  const [el] = selected;
  if (key === 'width' || key === 'height') {
    const sizes = selected.map((item) => seenSize(item)[key]);
    return sizes.every((size) => Math.abs(size - sizes[0]) < 0.5) ? sizes[0] : null;
  }
  if (GAP_AXIS[key]) {
    const gap = currentGap(selectedUnits().map(getMultiElementBounds), GAP_AXIS[key]);
    return gap !== null && gap > -0.5 ? gap : null;
  }
  if (selected.length === 1) {
    if (key === 'letter') return letterDots(el);
    if (key === 'stroke') return el.strokeWidth || 2;
    if (key === 'radius') return el.cornerRadius || 0;
    if (key === 'codeText') return (el.textFontSize || 12) * codeTextRatio(el);
  }
  const bounds = getMultiElementBounds(selected);
  const area = labelArea();
  return {
    left: bounds.x,
    top: bounds.y,
    right: area.width - bounds.x - bounds.width,
    bottom: area.height - bounds.y - bounds.height,
  }[key] ?? null;
}

/** What a field shows: the number that was typed, as long as it still holds */
function shownMeasure(key) {
  if (key === 'margin') return formatMm(state.layout.margin, 3);
  const dots = measuredDots(key);
  if (dots === null) return '';
  const typed = getSelectedElements().map((el) => el.typed?.[key]);
  if (typed.every((mm) => mm != null && mm === typed[0]) && toDots(typed[0]) === Math.round(dots)) return formatMm(typed[0], 3);
  return formatMm(dots / DOTS_PER_MM, key === 'stroke' || key === 'radius' ? 2 : 1);
}

/** Changes that make a measurement of the selection `mm` */
function measureChanges(key, mm, selected) {
  const dots = toDots(mm);
  const changes = new Map();
  const move = (els, dx, dy) => els.forEach((el) => changes.set(el.id, { x: el.x + dx, y: el.y + dy }));
  const bounds = getMultiElementBounds(selected);
  const area = labelArea();
  const [el] = selected;

  switch (key) {
    case 'width':
    case 'height':
      selected.forEach((item) => changes.set(item.id, typedSizeChanges(item, key, dots)));
      break;
    case 'left': move(selected, dots - bounds.x, 0); break;
    case 'top': move(selected, 0, dots - bounds.y); break;
    case 'right': move(selected, area.width - dots - bounds.width - bounds.x, 0); break;
    case 'bottom': move(selected, 0, area.height - dots - bounds.height - bounds.y); break;
    case 'gapX':
    case 'gapY': {
      const units = selectedUnits();
      const moves = spaceOut(units.map(getMultiElementBounds), dots, GAP_AXIS[key]);
      units.forEach((els, i) => (key === 'gapX' ? move(els, moves[i], 0) : move(els, 0, moves[i])));
      break;
    }
    case 'letter':
      changes.set(el.id, letterChanges(el, Math.max(0.5, Math.min(100, mm))));
      break;
    case 'stroke': {
      const strokeWidth = Math.max(1, Math.min(toDots(20), dots));
      changes.set(el.id, el.shapeType === 'line'
        ? { strokeWidth, height: strokeWidth, y: Math.round(el.y + (el.height - strokeWidth) / 2), exactSize: true }
        : { strokeWidth, exactSize: true });
      break;
    }
    case 'radius':
      changes.set(el.id, { cornerRadius: Math.max(0, Math.min(toDots(100), dots)) });
      break;
    case 'codeText':
      changes.set(el.id, { textFontSize: (Math.max(0.5, Math.min(50, mm)) * DOTS_PER_MM) / codeTextRatio(el) });
      break;
  }
  return changes;
}

/**
 * Set a measurement of the selection (or the label margin)
 * @param {boolean} [options.step] - one of several quick steps: they undo together
 * @param {boolean} [options.remember] - show this exact number while it still holds
 */
function setMeasure(key, mm, { step = false, remember = true } = {}) {
  if (key === 'margin') {
    state.layout.margin = Math.max(0, Math.min(MAX_MARGIN_MM, mm));
    saveLayoutSettings();
    render();
    syncSizePanel();
    return;
  }
  const selected = getSelectedElements();
  if (!selected.length) return;
  const changes = measureChanges(key, mm, selected);
  const oneAnswer = selected.length === 1 || key === 'width' || key === 'height';
  for (const el of selected) {
    const { [key]: _old, ...typed } = el.typed || {};
    changes.set(el.id, { ...changes.get(el.id), typed: remember && oneAnswer ? { ...typed, [key]: mm } : typed });
  }
  if (step) saveStepHistory(key); else saveHistory();
  applyChanges(changes);
}

/** Dots per press of an arrow key: 0.5 mm, 1 mm with Shift, one dot with Alt */
const stepDots = (e) => (e.altKey ? 1 : e.shiftKey ? 8 : 4);

function stepMeasure(key, dots) {
  const now = measuredDots(key);
  if (now === null) return;
  const typed = parseMm(shownMeasure(key));
  // Step from the number on screen, unless a single dot is wanted
  const single = Math.abs(dots) % GRID_DOTS !== 0;
  const mm = (single || typed === null ? now / DOTS_PER_MM : typed) + dots / DOTS_PER_MM;
  setMeasure(key, Math.round(mm * 1000) / 1000, { step: true, remember: !single });
}

// ---------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------

/** Refresh every mm field, leaving one that is being typed in alone */
function syncMeasureFields() {
  $$('[data-mm]').forEach((input) => {
    if (input.dataset.dirty && input === document.activeElement) return;
    const value = shownMeasure(input.dataset.mm);
    if (input.value !== value) input.value = value;
    if (input.dataset.mm !== 'margin') input.placeholder = value === '' ? 'Mixed' : '';
  });
}

/** Apply what was typed in a mm field */
function commitMeasureField(input) {
  if (!input.dataset.dirty) return;
  delete input.dataset.dirty;
  const mm = parseMm(input.value);
  if (mm === null) {
    if (input.value.trim() !== '') showToast('Type a size in mm, like 7.5', 'warning');
  } else if (input.value.trim() !== shownMeasure(input.dataset.mm)) {
    const limit = MAX_SIZE_MM;
    setMeasure(input.dataset.mm, Math.max(-limit, Math.min(limit, mm)));
  }
  syncMeasureFields();
}

/** One set of listeners for all mm fields, including those the phone sheet adds later */
function initMeasureFields() {
  const field = (e) => e.target.closest?.('[data-mm]');
  document.addEventListener('input', (e) => { const f = field(e); if (f) f.dataset.dirty = '1'; });
  document.addEventListener('change', (e) => { const f = field(e); if (f) commitMeasureField(f); });
  document.addEventListener('focusin', (e) => field(e)?.select());
  document.addEventListener('focusout', (e) => { const f = field(e); if (f) commitMeasureField(f); });
  document.addEventListener('keydown', (e) => {
    const input = field(e);
    if (!input) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      commitMeasureField(input);
      input.select();
    } else if (e.key === 'Escape') {
      // Only drops what was typed; the item stays selected
      e.preventDefault();
      e.stopPropagation();
      delete input.dataset.dirty;
      syncMeasureFields();
      input.blur();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      commitMeasureField(input);
      stepMeasure(input.dataset.mm, e.key === 'ArrowUp' ? stepDots(e) : -stepDots(e));
    }
  }, true);
  document.addEventListener('click', (e) => {
    const stepper = e.target.closest?.('[data-mm-step]');
    if (stepper) stepMeasure(stepper.dataset.mmFor, Number(stepper.dataset.mmStep));
    if (e.target.closest?.('[data-lock-toggle]')) toggleLock();
    const max = e.target.closest?.('[data-maximize]');
    if (max) maximize(max.dataset.maximize);
    const fix = e.target.closest?.('[data-size-fix]');
    if (fix) applySizeFix(fix.dataset.sizeFix);
  });
}

// ---------------------------------------------------------------------------
// Scrolling over a size field
// ---------------------------------------------------------------------------

const LABEL_SIZE_FIELDS = '#custom-width, #custom-height, #mobile-custom-width, #mobile-custom-height';
const WHEEL_NOTCH_PX = 40;   // small trackpad movements add up to this
const SCROLL_PAUSE_MS = 250; // a panel still being scrolled past a field must not change it
const SAME_FIELD_MS = 1500;  // a warning can push the field away from under a still pointer

function initWheelFields() {
  let scrolledAt = -Infinity;
  let turned = 0;
  let last = null;

  document.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) return; // zoom
    const still = last?.input.isConnected && e.timeStamp - last.time < SAME_FIELD_MS
      && e.clientX === last.x && e.clientY === last.y;
    const input = still ? last.input : e.target.closest?.(`[data-mm], input[type="number"], ${LABEL_SIZE_FIELDS}`);
    if (!input || input.disabled || input.readOnly || e.timeStamp - scrolledAt < SCROLL_PAUSE_MS) {
      scrolledAt = e.timeStamp;
      return;
    }
    e.preventDefault();

    // Shift turns the wheel sideways in some browsers; Firefox may count in lines
    const px = (e.deltaY || e.deltaX) * (e.deltaMode ? WHEEL_NOTCH_PX : 1);
    if (!px) return;
    if (last?.input !== input || e.timeStamp - last.time > SCROLL_PAUSE_MS || Math.sign(turned) !== Math.sign(px)) turned = 0;
    last = { input, time: e.timeStamp, x: e.clientX, y: e.clientY };
    turned += px;
    if (Math.abs(turned) < WHEEL_NOTCH_PX) return;
    turned = 0;
    stepField(input, px < 0 ? 1 : -1, e);
  }, { passive: false });
}

/** One step up or down in a number field, as if it had been typed */
function stepField(input, direction, e) {
  if (input.dataset.mm) {
    commitMeasureField(input);
    stepMeasure(input.dataset.mm, direction * stepDots(e));
    return;
  }
  const labelSize = input.matches(LABEL_SIZE_FIELDS);
  const now = parseMm(input.value);
  if (now === null) return;
  const step = labelSize ? (e.altKey ? 0.1 : e.shiftKey ? 1 : 0.5) : (Number(input.step) || 1) * (e.shiftKey ? 10 : 1);
  let next = now + direction * step;
  if (labelSize) next = Math.max(LABEL.MIN_WIDTH, next);
  if (input.min !== '') next = Math.max(Number(input.min), next);
  if (input.max !== '') next = Math.min(Number(input.max), next);
  next = String(Math.round(next * 100) / 100);
  if (next === input.value) return;

  // These fields save their undo step, or a new label size, when they lose the focus
  input.focus({ preventScroll: true });
  input.value = next;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  if (labelSize && input.getAttribute('aria-invalid') === 'true') {
    input.value = String(now);
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

// ---------------------------------------------------------------------------
// As big as possible
// ---------------------------------------------------------------------------

/** Height of the biggest capital letters, in steps of 0.1 mm, that keep a text inside its box */
function biggestLetters(el) {
  const ratio = letterRatio(el);
  const fits = (tenths) => state.renderer.measureTextBox(el, (tenths / 10) * DOTS_PER_MM / ratio).fits;
  let tenths = Math.floor((el.height * ratio * 10) / DOTS_PER_MM);
  while (tenths > 5 && !fits(tenths)) tenths--;
  return Math.max(5, tenths) / 10;
}

/** Biggest letters for a text's box. Template text is fitted for every label instead. */
const biggestTextChanges = (el) => (hasTemplateTokens(el.text || '')
  ? { autoScale: true }
  : { autoScale: false, ...letterChanges(el, biggestLetters(el)) });

/** Largest QR code or barcode that prints sharply. A QR code's white border may use the margin. */
function largestCode(el, room, area) {
  const code = codeGeometry(el);
  if (el.type === 'barcode') {
    const steps = code ? Math.floor(room.width / code.unit) : 0;
    return { width: steps ? steps * code.unit : room.width, height: room.height };
  }
  const side = Math.min(room.width, room.height);
  if (!code) return { width: side, height: side };
  let scale = Math.min(side / code.ink, Math.min(area.width, area.height) / code.unit);
  if (code.sharp && scale >= 1) scale = Math.floor(scale);
  const size = Math.floor(scale * code.unit);
  return { width: size, height: size };
}

/** Size that makes an element fill `room`, both as the element itself sees them */
function sizeToFill(el, room, area) {
  if (isCode(el)) return largestCode(el, room, area);
  if (el.type === 'shape' && el.shapeType === 'line') return { width: room.width, height: el.height };
  if (!keepsRatio(el)) return room;
  const width = Math.min(room.width, room.height * imageRatio(el));
  return { width: Math.max(1, Math.floor(width)), height: Math.max(1, Math.floor(width / imageRatio(el))) };
}

/** Changes that make an element as big as the label's margin allows, in the middle of the label */
function fillLabelChanges(el) {
  const area = labelArea();
  const flip = (size) => (isQuarterTurned(el) ? { width: size.height, height: size.width } : size);
  const tilted = (el.rotation || 0) % 90 !== 0;
  let best = null;
  for (const room of largestAreas(area, marginDots(), isRoundLabel())) {
    let size;
    if (tilted) {
      // Keep its proportions, and make its corners reach the margin
      const bounds = getElementBounds(el);
      const scale = Math.min(room.width / bounds.width, room.height / bounds.height);
      size = { width: Math.max(1, Math.floor(el.width * scale)), height: Math.max(1, Math.floor(el.height * scale)) };
    } else {
      size = sizeToFill(el, flip(room), flip(area));
    }
    const changes = sizeChanges(el, size.width, size.height);
    if (el.type === 'text') Object.assign(changes, biggestTextChanges({ ...el, ...changes }));
    const score = (changes.fontSize || 0) * 1e6 + size.width * size.height;
    if (!best || score > best.score) best = { score, changes };
  }
  const { changes } = best;
  changes.x = Math.round((area.width - changes.width) / 2);
  changes.y = Math.round((area.height - changes.height) / 2);
  return changes;
}

/** @param {'label'|'box'} what - fill the label, or fit a text's letters to its own box */
function maximize(what) {
  const el = getSelected();
  if (!el) return;
  if (what === 'box' && el.type !== 'text') return;
  const changes = what === 'box' ? biggestTextChanges(el) : fillLabelChanges(el);
  saveHistory();
  applyChanges(new Map([[el.id, { ...changes, typed: {} }]]));
  const letters = changes.fontSize ? `Letters are now ${formatMm(letterDots(el) / DOTS_PER_MM)} mm high` : '';
  setStatus(letters || (what === 'box' ? 'Text now fits its box on every label' : 'As big as the label allows'));
}

const SIDE_NAMES = { left: 'left', top: 'top', right: 'right', bottom: 'bottom', edge: 'edge' };
const listSides = (sides) => sides.map((s) => SIDE_NAMES[s]).join(' and ');

/** Things worth knowing about the selection's size, with one-click fixes */
function sizeNotes() {
  const selected = getSelectedElements();
  const notes = [];
  const mm = (dots) => formatMm(dots / DOTS_PER_MM);

  if (selected.length === 1) {
    const [el] = selected;
    const code = isCode(el) && codeGeometry(el);
    if (code?.sharp) {
      const area = labelArea();
      const max = el.type === 'qr' ? Math.min(area.width, area.height) : isQuarterTurned(el) ? area.height : area.width;
      const { printed, exact, choices } = sharpSizes(code.unit, codeSize(el), max);
      const border = el.type === 'qr' && code.ink < code.unit
        ? `, or ${mm((printed / code.unit) * code.ink)} mm without its white border` : '';
      notes.push({
        text: !printed
          ? `Too small to print. It needs at least ${mm(code.unit)} mm.`
          : `Prints ${mm(printed)} mm wide${border}.${exact ? '' : ' Only some sizes print sharply.'}`,
        warn: !printed,
        fixes: choices.map((size) => ({ label: `Make it ${mm(size)} mm`, fix: `size:${size}` })),
      });
    }
    if (el.type === 'text' && !el.autoScale && el.text && !hasTemplateTokens(el.text)
      && !state.editingTextId && !state.renderer.measureTextBox(el).fits) {
      notes.push({ text: "The text doesn't fit in its box.", warn: true, fixes: [{ label: 'Shrink to fit', fix: 'shrink' }] });
    }
    const { outside, crossing } = labelProblems(el);
    if (outside.length) notes.push({ text: `Goes past the ${listSides(outside)} of the label, so part won't print.`, warn: true });
    else if (crossing.length) notes.push({ text: `Inside the ${formatMm(state.layout.margin, 3)} mm margin at the ${listSides(crossing)}.`, warn: true });
  }
  return notes;
}

function syncSizeNotes() {
  const html = sizeNotes().map(({ text, warn, fixes = [] }) => `
    <div class="size-note${warn ? ' size-note-warn' : ''}">
      <p>${escapeHtml(text)}</p>
      ${fixes.length ? `<div class="size-note-fixes">${fixes.map((f) =>
    `<button type="button" class="btn btn-outline btn-sm" data-size-fix="${f.fix}">${escapeHtml(f.label)}</button>`).join('')}</div>` : ''}
    </div>`).join('');
  $$('[data-size-notes]').forEach((box) => {
    // Rewriting it for nothing would take the focus off its buttons
    if (box.dataset.html === html) return;
    box.dataset.html = html;
    box.innerHTML = html;
  });
}

function applySizeFix(fix) {
  const el = getSelected();
  if (!el) return;
  if (fix === 'shrink') {
    const fontSize = state.renderer.fittingFontSize(el);
    const mm = Math.floor((fontSize * letterRatio(el) * 10) / DOTS_PER_MM) / 10;
    setMeasure('letter', Math.max(0.5, mm));
    setStatus(`Letters are now ${formatMm(mm)} mm high`);
    return;
  }
  const size = Number(fix.split(':')[1]);
  const width = size;
  const height = el.type === 'qr' ? size : el.height;
  saveHistory();
  // Grow or shrink around the middle, whole dots only
  applyChanges(new Map([[el.id, {
    width, height,
    x: Math.round(el.x + (el.width - width) / 2),
    y: Math.round(el.y + (el.height - height) / 2),
  }]]));
}

/** Size fields, notes and label settings beside the canvas */
function syncSizePanel() {
  const selected = getSelectedElements();
  $('#props-size').classList.toggle('hidden', !selected.length);
  $('#label-settings').classList.toggle('hidden', selected.length > 0);
  $('#gap-fields').classList.toggle('hidden', selected.length < 2);
  $$('[data-maximize]').forEach((btn) => btn.classList.toggle('hidden',
    selected.length !== 1 || (btn.dataset.maximize === 'box' && selected[0].type !== 'text')));
  const locked = selected.length > 0 && selected.every((el) => el.locked);
  $$('[data-lock-toggle]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(locked));
    const label = btn.querySelector('.btn-label');
    if (label) label.textContent = locked ? 'Locked' : 'Lock';
  });
  syncMeasureFields();
  syncSizeNotes();

  $$('[data-layout-toggle]').forEach((control) => {
    const on = state.layout[control.dataset.layoutToggle];
    if (control.type === 'checkbox') control.checked = on;
    else control.setAttribute('aria-pressed', String(on));
  });
}

function toggleLock() {
  const selected = getSelectedElements();
  if (!selected.length) return;
  const locked = !selected.every((el) => el.locked);
  saveHistory();
  applyChanges(new Map(selected.map((el) => [el.id, { locked }])));
  setStatus(locked ? 'Locked in place. Typed numbers still move it.' : 'Unlocked');
}

// ---------------------------------------------------------------------------
// Rulers, size readout, real size
// ---------------------------------------------------------------------------

let rulerFrame = null;

function scheduleRulers() {
  if (rulerFrame) return;
  rulerFrame = requestAnimationFrame(() => {
    rulerFrame = null;
    const on = state.layout.rulers && !state.mobile.isMobile;
    $('.canvas-stage').classList.toggle('has-rulers', on);
    if (!on) return;
    const { canvas, zoom, baseLabelOffsetX, baseLabelOffsetY } = state.renderer;
    const rect = canvas.getBoundingClientRect();
    const zone = zoneOffset(state.activeZone);
    drawRulers({ x: $('#ruler-x'), y: $('#ruler-y') }, {
      left: rect.left + (baseLabelOffsetX + zone.x) * zoom,
      top: rect.top + (baseLabelOffsetY + zone.y) * zoom,
      zoom,
      ...labelArea(),
      selected: getMultiElementBounds(getSelectedElements()),
    });
  });
}

let readoutTimer = null;

/** Size and edge distances next to the selection, while it moves */
function showReadout({ linger = 0, angle = null } = {}) {
  const box = $('#size-readout');
  const selected = getSelectedElements();
  const bounds = getMultiElementBounds(selected);
  if (!box || !bounds) return;
  clearTimeout(readoutTimer);

  const edge = (key) => formatMm(measuredDots(key) / DOTS_PER_MM);
  const size = selected.length === 1 ? seenSize(selected[0]) : bounds;
  $('#size-readout-size').textContent = angle !== null
    ? `${Math.round(angle)}°`
    : `${formatMm(size.width / DOTS_PER_MM)} × ${formatMm(size.height / DOTS_PER_MM)} mm`;
  $('#size-readout-edges').textContent = `Left ${edge('left')} · Right ${edge('right')} · Top ${edge('top')} · Bottom ${edge('bottom')}`;
  box.classList.remove('hidden');

  const { canvas, zoom, baseLabelOffsetX, baseLabelOffsetY } = state.renderer;
  const rect = canvas.getBoundingClientRect();
  const stage = $('.canvas-stage').getBoundingClientRect();
  const zone = zoneOffset(selected[0].zone);
  const centre = rect.left - stage.left + (baseLabelOffsetX + zone.x + bounds.x + bounds.width / 2) * zoom;
  const top = rect.top - stage.top + (baseLabelOffsetY + zone.y + bounds.y) * zoom;
  const below = top + bounds.height * zoom + 14;
  const space = 8;
  const y = below + box.offsetHeight + space <= stage.height ? below : top - box.offsetHeight - 40;
  box.style.left = `${Math.max(space, Math.min(stage.width - box.offsetWidth - space, centre - box.offsetWidth / 2))}px`;
  box.style.top = `${Math.max(space, y)}px`;
  if (linger) readoutTimer = setTimeout(hideReadout, linger);
}

function hideReadout() {
  clearTimeout(readoutTimer);
  $('#size-readout')?.classList.add('hidden');
}

/**
 * Everyday things with a fixed size, to hold against the screen (mm).
 * `strip`: only the lower part is drawn, the rest reaches past the top of the window.
 */
const SCREEN_OBJECTS = {
  a4: { name: 'A4 sheet', width: 210, height: 297, strip: true, how: 'Hold an A4 sheet upright against the screen, with its short edge on the bottom line. Move the slider until the outline is exactly as wide as the sheet.' },
  a5: { name: 'A4 sheet, folded in half', width: 148.5, height: 210, strip: true, how: 'Fold an A4 sheet in half, short edge to short edge. Hold it upright against the screen, with its short edge on the bottom line. Move the slider until the outline is exactly as wide as the folded sheet.' },
  card: { name: 'Bank or ID card', width: 85.6, height: 53.98, round: 3.18, how: 'Hold a bank card, ID card or driving licence flat against the screen, over the outline. Move the slider until the outline is exactly as high as the card.' },
  note5: { name: '€5 note', width: 120, height: 62 },
  note10: { name: '€10 note', width: 127, height: 67 },
  note20: { name: '€20 note', width: 133, height: 72 },
  note50: { name: '€50 note', width: 140, height: 77 },
  coin2: { name: '€2 coin', width: 25.75, height: 25.75, round: 13 },
  coin1: { name: '€1 coin', width: 23.25, height: 23.25, round: 12 },
  ruler10: { name: 'Ruler, 10 cm', width: 100, height: 12, ruler: true },
  ruler5: { name: 'Ruler, 5 cm', width: 50, height: 12, ruler: true },
};
const STRIP_HEIGHT = 120;
const MAX_SCREEN_PX_PER_MM = 9;
const DEFAULT_SCREEN_PX_PER_MM = 96 / 25.4;

/** CSS pixels in a real millimetre on this screen, at the current browser zoom */
const screenPxPerMm = () => state.layout.screen && state.layout.screen / window.devicePixelRatio;

/** Show the label as big as it really is */
function zoomToRealSize() {
  const pxPerMm = screenPxPerMm();
  if (!pxPerMm) {
    openScreenSizeDialog();
    return;
  }
  state.zoom = Math.max(ZOOM.MIN, Math.min(ZOOM.MAX, pxPerMm / DOTS_PER_MM));
  updateZoom();
  resetPanOffset();
  centerStageScroll($('#canvas-container').parentElement);
  setStatus('Label shown at its real size');
}

let outlineScale = DEFAULT_SCREEN_PX_PER_MM; // CSS px per mm the outline is drawn at

const screenObject = () => SCREEN_OBJECTS[$('#screen-size-object').value];

function drawScreenOutline() {
  const slider = $('#screen-size-slider');
  const { width, height, strip, round } = screenObject();
  const outline = $('#screen-size-outline');
  outline.style.width = `${width * outlineScale}px`;
  outline.style.height = `${strip ? STRIP_HEIGHT : height * outlineScale}px`;
  outline.style.borderRadius = `${(round || 0) * outlineScale}px`;
  slider.setAttribute('aria-valuetext', `${formatMm(outlineScale * 25.4)} pixels per inch`);
  const full = Number(slider.max) < MAX_SCREEN_PX_PER_MM && outlineScale >= Number(slider.max) - 0.01;
  $('#screen-size-full').classList.toggle('hidden', !full);
}

/** Fit the dialog and the slider's range to the chosen thing */
function layoutScreenObject() {
  const object = screenObject();
  const { name, width, how, strip, ruler } = object;
  const dialog = $('#screen-size-dialog .dialog');
  // Room for sharp screens too, so the dialog keeps its width while the slider moves
  dialog.style.width = `${Math.max(480, width * 7 + 42)}px`;
  $('#screen-size-help').textContent = `${how || (ruler
    ? `Hold a ruler against the screen, along the bottom line. Move the slider until the outline is exactly ${width / 10} cm long.`
    : `Hold the ${name.split(' ')[1]} flat against the screen, over the outline. Move the slider until both are exactly the same size.`)} You only do this once per screen.`;

  const outline = $('#screen-size-outline');
  outline.classList.toggle('is-strip', !!strip);
  outline.classList.toggle('is-ruler', !!ruler);
  outline.textContent = ruler ? `${width / 10} cm` : name;

  // A card is matched by its height, so its sides may be cut off on a phone
  const widest = object === SCREEN_OBJECTS.card ? MAX_SCREEN_PX_PER_MM : $('.screen-size-frame').clientWidth / width;
  const slider = $('#screen-size-slider');
  slider.max = Math.min(MAX_SCREEN_PX_PER_MM, widest);
  outlineScale = Math.min(outlineScale, Number(slider.max));
  slider.value = outlineScale;
  drawScreenOutline();
}

/** Things too wide for this window can't be chosen */
function fillScreenObjects() {
  const select = $('#screen-size-object');
  const room = Math.min(window.innerWidth, document.documentElement.clientWidth) - 74;
  const fits = ({ width }) => width * outlineScale <= room;
  for (const option of select.options) {
    const object = SCREEN_OBJECTS[option.value];
    const usable = option.value === 'card' || fits(object);
    option.disabled = !usable;
    option.textContent = usable ? object.name : `${object.name} (needs a wider window)`;
  }
  const wanted = [state.layout.screenObject, 'a4', 'a5', 'card'];
  select.value = wanted.find((key) => key && !select.querySelector(`option[value="${key}"]`)?.disabled);
}

function openScreenSizeDialog() {
  outlineScale = screenPxPerMm() || DEFAULT_SCREEN_PX_PER_MM * (state.mobile.isMobile ? 1.6 : 1);
  fillScreenObjects();
  $('#screen-size-dialog').classList.remove('hidden');
  layoutScreenObject();
}

const closeScreenSizeDialog = () => $('#screen-size-dialog').classList.add('hidden');

function saveScreenSize() {
  state.layout.screen = outlineScale * window.devicePixelRatio;
  state.layout.screenObject = $('#screen-size-object').value;
  saveLayoutSettings();
  closeScreenSizeDialog();
  zoomToRealSize();
}

// ---------------------------------------------------------------------------
// Test label
// ---------------------------------------------------------------------------

/** Items that draw a ruler over the current label */
function rulerElements() {
  const { ticks, numbers } = rulerMarks(labelArea(), isRoundLabel());
  const box = { width: 32, height: 20 };
  return [
    ...ticks.map((tick) => createShapeElement('rectangle', tick)),
    ...numbers.map(({ x, y, text }) => createTextElement(text, {
      ...box, x: x - box.width / 2, y: y - box.height / 2, fontSize: 16, fontWeight: 'bold', align: 'center',
    })),
  ];
}

/** Print a ruler on one label, to check sizes with a real one */
async function printRuler() {
  if (!tryBeginPrint()) return;
  $('#print-settings-dialog').classList.add('hidden');
  const buttons = $$('[data-print-ruler]');
  buttons.forEach((btn) => { btn.disabled = true; });
  try {
    if (!(await ensureConnected())) {
      setStatus('Printer not connected. Press Connect, choose your printer, then print again.', { error: true });
      return;
    }
    setStatus('Printing a ruler…');
    const { density, feed } = state.printSettings;
    await print(state.transport, rasterForPrinter(rulerElements()), {
      isBLE: state.connectionType === 'ble',
      deviceName: state.transport.getDeviceName?.() || '',
      printerModel: state.printSettings.printerModel,
      density,
      feed,
      continuous: !!state.labelSize?.continuous,
      onProgress: (progress) => setStatus(`Printing a ruler… ${progress}%`),
    });
    setStatus('Ready');
    showToast('Ruler printed. Hold a real ruler against it: the marks are 1 mm apart, and longer every 5 and 10 mm.', 'success', 9000);
  } catch (error) {
    logError(error, 'printRuler');
    const msg = `Ruler print failed. ${error?.message || 'Unknown error'}`;
    setStatus(msg, { error: true });
    showToast(msg, 'error');
  } finally {
    buttons.forEach((btn) => { btn.disabled = false; });
    endPrint();
  }
}

/** Buttons and switches that belong to measuring */
function initMeasuring() {
  initPortHelp();
  initMeasureFields();
  initWheelFields();
  $$('[data-print-ruler]').forEach((btn) => btn.addEventListener('click', () => {
    if (state.mobile.menuOpen) closeMobileMenu();
    printRuler();
  }));
  $$('[data-layout-toggle]').forEach((control) => {
    control.addEventListener(control.type === 'checkbox' ? 'change' : 'click', () => {
      const key = control.dataset.layoutToggle;
      state.layout[key] = control.type === 'checkbox' ? control.checked : !state.layout[key];
      saveLayoutSettings();
      syncSizePanel();
      scheduleRulers();
    });
  });
  $$('[data-real-size]').forEach((btn) => btn.addEventListener('click', () => {
    if (state.mobile.menuOpen) closeMobileMenu();
    zoomToRealSize();
  }));
  $$('[data-screen-size]').forEach((btn) => btn.addEventListener('click', () => {
    if (state.mobile.menuOpen) closeMobileMenu();
    openScreenSizeDialog();
  }));
  $('#screen-size-slider').addEventListener('input', (e) => {
    outlineScale = Number(e.target.value);
    drawScreenOutline();
  });
  $('#screen-size-object').addEventListener('change', layoutScreenObject);
  window.addEventListener('resize', () => {
    if (!$('#screen-size-dialog').classList.contains('hidden')) layoutScreenObject();
  });
  $('#screen-size-save').addEventListener('click', saveScreenSize);
  $('#screen-size-cancel').addEventListener('click', closeScreenSizeDialog);

  $('.stage-scroll').addEventListener('scroll', scheduleRulers, { passive: true });
  new ResizeObserver(scheduleRulers).observe($('.canvas-stage'));
  document.fonts?.addEventListener?.('loadingdone', () => {
    refreshLetterHeights();
    state.renderer.clearCache();
    render();
    updatePropertiesPanel();
  });
}

// ---------------------------------------------------------------------------
// Label sizes the user typed in
// ---------------------------------------------------------------------------

const SAVED_SIZES_KEY = 'phomymo_label_sizes';
const MAX_SAVED_SIZES = 20;
let customSizeEdited = false; // typed since it was last remembered
let lastSavedSizeKey = null;  // replaced while the same size is still being worked out

function readSavedSizes() {
  const saved = safeJsonParse(safeStorageGet(SAVED_SIZES_KEY), []);
  return Array.isArray(saved) ? saved.filter((s) => s?.width > 0 && s?.height > 0) : [];
}

const savedSizeEntries = () => Object.fromEntries(readSavedSizes().map((size) => [labelSizeKey(size), size]));

/** Rebuild the "Your sizes" part of both label size menus */
function refreshSavedSizes() {
  const saved = savedSizeEntries();
  for (const [key, size] of Object.entries(LABEL_SIZES)) if (size.saved) delete LABEL_SIZES[key];
  const own = Object.entries(saved).filter(([key]) => !LABEL_SIZES[key]);
  for (const [key, size] of own) LABEL_SIZES[key] = { ...size, saved: true };

  for (const select of [$('#label-size'), $('#mobile-label-size')]) {
    if (!select) continue;
    const { value } = select;
    select.querySelectorAll('[data-saved]').forEach((option) => option.remove());
    const before = select.querySelector('option[value="custom"]');
    const add = (text, optionValue) => {
      const option = document.createElement('option');
      option.dataset.saved = '';
      option.textContent = text;
      if (optionValue) option.value = optionValue; else option.disabled = true;
      select.insertBefore(option, before);
    };
    if (own.length) add('── Your sizes ──');
    for (const [key, size] of own) {
      add(size.round ? `${size.width} mm round` : `${size.width} × ${size.height} mm${size.continuous ? ', continuous' : ''}`, key);
    }
    select.value = value;
  }
  syncDeleteSizeButtons();
}

function syncDeleteSizeButtons() {
  const saved = !!LABEL_SIZES[$('#label-size').value]?.saved;
  $$('[data-delete-size]').forEach((btn) => btn.classList.toggle('hidden', !saved));
}

/** Keep a typed label size for next time */
function rememberCustomSize() {
  if (!customSizeEdited || $('#label-size').value !== 'custom') return;
  customSizeEdited = false;
  const { width, height, round, continuous } = sizeOnRoll(state.labelSize);
  const size = { width, height, ...(round && { round }), ...(continuous && { continuous }) };
  const key = labelSizeKey(size);
  const others = readSavedSizes().filter((s) => ![key, lastSavedSizeKey].includes(labelSizeKey(s)));
  const isPreset = LABEL_SIZES[key] && !LABEL_SIZES[key].saved;
  lastSavedSizeKey = isPreset ? null : key;
  safeStorageSet(SAVED_SIZES_KEY, safeJsonStringify(isPreset ? others : [...others, size].slice(-MAX_SAVED_SIZES)));
  refreshSavedSizes();
}

function deleteSavedSize() {
  const key = $('#label-size').value;
  if (!LABEL_SIZES[key]?.saved) return;
  safeStorageSet(SAVED_SIZES_KEY, safeJsonStringify(readSavedSizes().filter((s) => labelSizeKey(s) !== key)));
  // The label itself keeps this size
  $('#label-size').value = 'custom';
  refreshSavedSizes();
  syncLabelSizeMenu();
  syncMobileLabelSize();
  setStatus('Size removed from the list');
}

function initSavedSizes() {
  refreshSavedSizes();
  $$('[data-delete-size]').forEach((btn) => btn.addEventListener('click', deleteSavedSize));
  for (const selector of ['#custom-size', '#mobile-custom-size']) {
    $(selector)?.addEventListener('focusout', (e) => {
      if (!e.currentTarget.contains(e.relatedTarget)) rememberCustomSize();
    });
  }
}

// =============================================================================
// QR CODE PANEL (advanced QR: content types, appearance, print info)
// =============================================================================

// Outline icons (24x24) for the content type picker
const QR_TYPE_ICONS = {
  text: 'M4 6h16M4 12h16M4 18h7',
  url: 'M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1',
  wifi: 'M8.111 16.404a5.5 5.5 0 017.778 0M12 20h.01m-7.08-7.071c3.904-3.905 10.236-3.905 14.141 0M1.394 9.393c5.857-5.857 15.355-5.857 21.213 0',
  contact: 'M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z',
  email: 'M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z',
  phone: 'M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z',
  sms: 'M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z',
  geo: 'M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0zM15 11a3 3 0 11-6 0 3 3 0 016 0z',
  event: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z',
};

const QR_BADGE_CLASSES = {
  good: 'bg-green-100 text-green-700',
  fair: 'bg-yellow-100 text-yellow-800',
  risky: 'bg-orange-100 text-orange-700',
  bad: 'bg-red-100 text-red-700',
  error: 'bg-red-100 text-red-700',
  none: 'bg-gray-200 text-gray-600',
};

// Panel UI state (not saved with the design)
const qrPanel = {
  elementId: null,          // element the content form was built for
  type: null,               // content type the form was built for
  rawMode: false,           // power-user mode: hide the form, edit payload directly
  lastInput: null,          // last focused QR text field (target for {{Field}} insertion)
  fieldMemory: new Map(),   // elementId -> { [type]: fields }, restores fields when switching back
};

/**
 * Structured content for a QR element. qrData is the source of truth: if the
 * stored qrContent no longer builds the same payload (or is missing, as in
 * designs saved before advanced QR), the content is re-inferred from qrData.
 */
function getQRContent(el) {
  const data = el.qrData || '';
  if (el.qrContent && el.qrContent.type) {
    const content = validateQRContent(el.qrContent).sanitized;
    if (content && buildPayload(content.type, content.fields) === data) return content;
  }
  return parsePayload(data);
}

/** Short element-list label, e.g. "Wi-Fi: HomeNet" or "QR: https://exa" */
function getQRSummaryLabel(el) {
  const { type, fields } = getQRContent(el);
  const f = fields || {};
  const main = {
    wifi: f.ssid,
    contact: [f.firstName, f.lastName].filter(Boolean).join(' '),
    email: f.to,
    phone: f.phone,
    sms: f.phone,
    geo: f.lat && f.lng ? `${f.lat},${f.lng}` : '',
    event: f.title,
  }[type];
  if (main) return `${getContentType(type).label}: ${main.substring(0, 15)}`;
  return `QR: ${el.qrData.substring(0, 15)}`;
}

function rememberQRFields(elementId, content) {
  const memory = qrPanel.fieldMemory.get(elementId) || {};
  memory[content.type] = { ...content.fields };
  qrPanel.fieldMemory.set(elementId, memory);
}

/**
 * Content to use when the user switches a QR element to another type.
 * Restores fields typed earlier for that type; switching to Text keeps the
 * current payload so nothing is lost.
 */
function contentForQRTypeSwitch(el, type) {
  const current = getQRContent(el);
  rememberQRFields(el.id, current);
  const remembered = qrPanel.fieldMemory.get(el.id)?.[type];
  if (remembered) return { type, fields: { ...remembered } };
  const fields = defaultFields(type);
  if (type === 'text') fields.text = el.qrData || '';
  if (type === 'url' && current.type === 'text' && /^\S+\.\S+$/.test(current.fields.text || '')) {
    fields.url = current.fields.text;
  }
  return { type, fields };
}

/** Printer DPI for the info strip (203 unless a 300 DPI model is selected) */
function getQRPrinterDpi() {
  try {
    return getPrinterDpi(state.transport?.getDeviceName?.() || '', state.printSettings.printerModel) || 203;
  } catch {
    return 203;
  }
}

/** Payload used for size info: substitutes the first CSV row and [[expressions]] */
function getQRInfoPayload(el) {
  let data = el.qrData || '';
  let note = null;
  if (hasTemplateTokens(data)) {
    let preview = { ...el };
    if (state.templateData.length > 0) {
      preview = substituteFields([preview], state.templateData[0])[0];
      note = 'Sizes use the first data row; other rows may need a bigger code.';
    } else {
      note = 'Contains {{fields}}/[[expressions]]: sizes use the placeholder text, real data may be longer.';
    }
    preview = evaluateExpressions([preview])[0];
    data = preview.qrData || '';
  }
  return { data, note };
}

/**
 * Analyze a QR element for display (version, module size, scannability)
 */
function getQRInfo(el) {
  const { data, note } = getQRInfoPayload(el);
  const info = analyzeQR(data, el.qrOptions, {
    available: Math.min(el.width, el.height),
    pxPerMm: 8,
    dpi: getQRPrinterDpi(),
  });
  if (note) info.hints = [note, ...(info.hints || [])];
  return info;
}

function formatQRInfoSummary(info) {
  return `v${info.version} · ${info.size}×${info.size} · ${info.moduleMm.toFixed(2)} mm squares`;
}

function formatQRInfoDetail(info) {
  const eccLabel = `${info.ecc}${info.eccAuto ? ' (auto for logo)' : ''}`;
  return `${info.payloadBytes} B · ${info.fillPct}% of v${info.version} capacity · ECC ${eccLabel} · ${info.codeMm.toFixed(1)} mm wide`;
}

/**
 * Fill the type picker and version select (once, at startup)
 */
function initQRPanel() {
  const picker = $('#qr-type-picker');
  if (picker) {
    picker.innerHTML = QR_CONTENT_TYPES.map(t => `
      <button type="button" role="radio" aria-checked="false" data-qr-type="${t.id}" title="${t.label}"
        class="qr-type-btn flex items-center gap-1 px-1.5 py-1 text-[11px] text-gray-600 border border-gray-200 rounded hover:bg-gray-50 min-w-0">
        <svg class="w-3 h-3 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="${QR_TYPE_ICONS[t.id] || QR_TYPE_ICONS.text}"/></svg>
        <span class="truncate">${t.label}</span>
      </button>`).join('');
  }
  const versionSelect = $('#qr-min-version');
  if (versionSelect && versionSelect.options.length <= 1) {
    for (let v = 1; v <= 40; v++) {
      const opt = document.createElement('option');
      opt.value = String(v);
      opt.textContent = `≥ ${v} (${v * 4 + 17}²)`;
      versionSelect.appendChild(opt);
    }
  }
}

/**
 * Build the type-specific form for the desktop panel
 */
function buildQRForm(content) {
  const form = $('#qr-content-form');
  if (!form) return;
  if (qrPanel.lastInput && form.contains(qrPanel.lastInput)) qrPanel.lastInput = null;

  const typeDef = getContentType(content.type);
  // Plain text has no form: the payload box below is the text field
  if (typeDef.id === 'text') {
    form.innerHTML = '';
    return;
  }

  const inputClass = 'w-full px-2 py-1 text-sm border border-gray-200 rounded focus:outline-none focus:ring-1 focus:ring-blue-400';
  const labelClass = 'text-[10px] text-gray-400 uppercase tracking-wide';
  const fieldHtml = (def) => {
    const id = `qr-field-${def.key}`;
    const placeholder = def.placeholder ? ` placeholder="${escapeHtml(def.placeholder)}"` : '';
    switch (def.kind) {
      case 'checkbox':
        return `<label class="flex items-center gap-1.5 cursor-pointer text-[11px] text-gray-600">
          <input type="checkbox" id="${id}" data-qr-field="${def.key}" class="w-3 h-3 rounded border-gray-300">${escapeHtml(def.label)}</label>`;
      case 'select':
        return `<div><label for="${id}" class="${labelClass}">${escapeHtml(def.label)}</label>
          <select id="${id}" data-qr-field="${def.key}" class="w-full px-1.5 py-1 text-xs border border-gray-200 rounded focus:outline-none focus:ring-1 focus:ring-blue-400">
          ${def.options.map(([v, l]) => `<option value="${escapeHtml(v)}">${escapeHtml(l)}</option>`).join('')}</select></div>`;
      case 'textarea':
        return `<div><label for="${id}" class="${labelClass}">${escapeHtml(def.label)}</label>
          <textarea id="${id}" data-qr-field="${def.key}" rows="2" class="${inputClass} resize-y"${placeholder}></textarea></div>`;
      default: {
        const inputType = def.kind === 'email' ? 'email' : def.kind === 'tel' ? 'tel' : 'text';
        return `<div class="min-w-0"><label for="${id}" class="${labelClass}">${escapeHtml(def.label)}</label>
          <input type="${inputType}" id="${id}" data-qr-field="${def.key}" class="${inputClass}" autocomplete="off" spellcheck="false"${placeholder}></div>`;
      }
    }
  };

  // Pair consecutive `half` fields into two-column rows
  let html = '';
  const defs = typeDef.fields;
  for (let i = 0; i < defs.length; i++) {
    if (defs[i].half && defs[i + 1]?.half) {
      html += `<div class="grid grid-cols-2 gap-2">${fieldHtml(defs[i])}${fieldHtml(defs[i + 1])}</div>`;
      i++;
    } else {
      html += fieldHtml(defs[i]);
    }
  }
  form.innerHTML = html;

  // Undo support for typed fields (snapshot on focus, commit on blur)
  form.querySelectorAll('input:not([type="checkbox"]), textarea').forEach(attachHistoryTracking);
}

/** Copy field values into the form, skipping the field being edited */
function syncQRFormValues(content) {
  const form = $('#qr-content-form');
  if (!form) return;
  form.querySelectorAll('[data-qr-field]').forEach(input => {
    const value = content.fields[input.dataset.qrField];
    if (input.type === 'checkbox') {
      input.checked = !!value;
    } else if (document.activeElement !== input) {
      input.value = value ?? '';
    }
  });
}

/**
 * Refresh the whole QR panel from an element (called by updatePropertiesPanel)
 */
function updateQRPanel(element) {
  const dataInput = $('#prop-qr-data');
  const editingRaw = document.activeElement === dataInput;
  const content = getQRContent(element);

  // Don't swap the form while the raw payload is being typed (layout would
  // jump under the cursor); it is refreshed on blur.
  if (!editingRaw) {
    if (qrPanel.elementId !== element.id || qrPanel.type !== content.type) {
      buildQRForm(content);
      qrPanel.elementId = element.id;
      qrPanel.type = content.type;
    }
    syncQRFormValues(content);
    $$('.qr-type-btn').forEach(btn => {
      const active = btn.dataset.qrType === content.type;
      btn.setAttribute('aria-checked', String(active));
      btn.classList.toggle('bg-blue-50', active);
      btn.classList.toggle('border-blue-400', active);
      btn.classList.toggle('text-blue-700', active);
      btn.classList.toggle('text-gray-600', !active);
    });
  }

  if (!editingRaw) dataInput.value = element.qrData || '';
  const isText = content.type === 'text';
  $('#qr-data-label').textContent = isText ? 'Text' : 'Encoded text';
  dataInput.rows = qrPanel.rawMode ? 5 : (isText ? 3 : 2);
  $('#qr-type-picker').classList.toggle('hidden', qrPanel.rawMode);
  $('#qr-content-form').classList.toggle('hidden', qrPanel.rawMode || isText);
  const rawBtn = $('#qr-raw-toggle');
  rawBtn.setAttribute('aria-pressed', String(qrPanel.rawMode));
  rawBtn.classList.toggle('bg-gray-200', qrPanel.rawMode);
  rawBtn.textContent = qrPanel.rawMode ? 'Form' : 'Raw';
  rawBtn.title = qrPanel.rawMode
    ? 'Back to the form for the selected content type'
    : 'Raw mode: hide the form and edit the encoded payload directly';

  // Appearance controls (legacy elements show their legacy settings)
  const opts = normalizeQROptions(element.qrOptions);
  const eccForcedByLogo = !!opts.logo && opts.logoAutoEcc && opts.ecc !== 'H';
  $$('.qr-ecc-btn').forEach(btn => {
    const active = btn.dataset.ecc === opts.ecc;
    btn.setAttribute('aria-checked', String(active));
    btn.classList.toggle('bg-gray-200', active);
    btn.classList.toggle('font-semibold', active);
    // While a logo forces H, outline H as the level actually used
    const forced = eccForcedByLogo && btn.dataset.ecc === 'H';
    btn.classList.toggle('ring-1', forced);
    btn.classList.toggle('ring-inset', forced);
    btn.classList.toggle('ring-blue-400', forced);
    btn.classList.toggle('text-blue-700', forced);
  });
  setFieldValue('#qr-module-style', opts.moduleStyle);
  setFieldValue('#qr-eye-style', opts.eyeStyle);
  setFieldValue('#qr-quiet-zone', opts.quietZone);
  setFieldValue('#qr-min-version', String(opts.minVersion));
  setFieldValue('#qr-mask', String(opts.mask));
  $('#qr-snap').checked = opts.snap;
  $('#qr-invert').checked = opts.invert;
  const logoType = opts.logo ? opts.logo.type : 'none';
  $$('.qr-logo-btn').forEach(btn => {
    const active = btn.dataset.logo === logoType;
    btn.setAttribute('aria-checked', String(active));
    btn.classList.toggle('bg-gray-200', active);
    btn.classList.toggle('font-semibold', active);
  });
  $('#qr-logo-options').classList.toggle('hidden', !opts.logo);
  $('#qr-logo-text').classList.toggle('hidden', logoType !== 'text');
  if (logoType === 'text' && document.activeElement !== $('#qr-logo-text')) {
    setFieldValue('#qr-logo-text', opts.logo.text);
  }
  setFieldValue('#qr-logo-size', opts.logoSize);
  $('#qr-logo-size-value').textContent = `${opts.logoSize}%`;
  $('#qr-logo-auto-ecc').checked = opts.logoAutoEcc;

  updateQRInfoStrip(element);
}

function updateQRInfoStrip(element) {
  const info = getQRInfo(element);
  const summary = $('#qr-info-summary');
  const badge = $('#qr-info-badge');
  const detail = $('#qr-info-detail');
  const hints = $('#qr-info-hints');

  const setBadge = (level, label, title) => {
    badge.className = `flex-shrink-0 px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-help ${QR_BADGE_CLASSES[level]}`;
    badge.textContent = label;
    badge.title = title;
    badge.setAttribute('aria-label', `Scannability: ${label}. ${title}`);
  };

  // "Make it scannable" only when there's a size that fixes it
  const fixBtn = $('#qr-fix-size');
  if (fixBtn) {
    const level = info.ok ? info.rating?.level : null;
    const show = (level === 'bad' || level === 'risky') && Number.isFinite(info.fixMm);
    fixBtn.classList.toggle('hidden', !show);
    if (show) fixBtn.title = `Resize the code to ${info.fixMm.toFixed(1)} mm (as large as the label allows)`;
  }

  if (!info.ok) {
    summary.textContent = info.error || 'Cannot encode';
    summary.classList.add('text-red-600');
    setBadge(info.error === 'Nothing to encode' ? 'none' : 'error', info.error === 'Nothing to encode' ? 'Empty' : 'Error', info.error || '');
    detail.textContent = info.payloadBytes ? `${info.payloadBytes} B · ECC ${info.ecc} holds at most ~${info.maxBytes} B` : '';
    hints.innerHTML = '';
    return;
  }

  summary.classList.remove('text-red-600');
  summary.textContent = formatQRInfoSummary(info);
  summary.title = summary.textContent;
  setBadge(info.rating.level, info.rating.label, `${info.rating.detail}\n\n${SCANNABILITY_HELP}`);
  detail.textContent = formatQRInfoDetail(info);
  hints.innerHTML = info.hints.slice(0, 4).map(h => `<li>${escapeHtml(h)}</li>`).join('');
}

/** Target input for {{Field}} insertion in the QR panel */
function getQRFieldInsertTarget() {
  const last = qrPanel.lastInput;
  if (last && last.isConnected && !last.closest('.hidden') && last.type !== 'checkbox') return last;
  return $('#prop-qr-data');
}

/** Apply new structured content to the selected QR element */
function applyQRContent(element, content) {
  const qrData = buildPayload(content.type, content.fields);
  rememberQRFields(element.id, content);
  const result = validateQRData(qrData);
  if (!result.valid && qrData.length > 0) showToast(result.error, 'error');
  modifyElement(element.id, { qrContent: content, qrData });
}

/** Merge option changes into the selected QR element's qrOptions */
function applyQROptions(changes, { history = true } = {}) {
  const element = getSelected();
  if (!element || element.type !== 'qr') return;
  if (history) saveHistory();
  const opts = normalizeQROptions({ ...normalizeQROptions(element.qrOptions), ...changes });
  modifyElement(element.id, { qrOptions: opts });
}

/**
 * Read a logo image file, downscale it (keeps saved designs small) and
 * return a PNG data URL
 */
function readQRLogoFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image'));
      img.onload = () => {
        const max = 256;
        const scale = Math.min(1, max / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const w = Math.max(1, Math.round((img.naturalWidth || max) * scale));
        const h = Math.max(1, Math.round((img.naturalHeight || max) * scale));
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(c.toDataURL('image/png'));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Wire up the desktop QR panel (called once from init)
 */
/**
 * "Make it scannable": grow the selected QR code to the size its hint asks
 * for, clamped to the label, keeping it centered where it was.
 */
function fixSelectedQRSize() {
  const el = getSelected();
  if (!el || el.type !== 'qr') return;
  const info = getQRInfo(el);
  if (!info.ok || !Number.isFinite(info.fixMm)) return;
  const dims = state.renderer.getSingleLabelDimensions();
  const maxSize = Math.floor(Math.min(dims.width, dims.height));
  const want = toDots(info.fixMm);
  const size = Math.max(16, Math.min(want, maxSize));
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  const x = Math.max(0, Math.min(dims.width - size, Math.round(cx - size / 2)));
  const y = Math.max(0, Math.min(dims.height - size, Math.round(cy - size / 2)));
  saveHistory();
  modifyElement(el.id, { width: size, height: size, x, y });
  const after = getQRInfo(getSelected());
  if (size < want && after.ok && (after.rating.level === 'bad' || after.rating.level === 'risky')) {
    showToast('This label is too small for this much data. Shorten the content or use a bigger label.', 'warning', 7000);
  } else {
    showToast(`QR code resized to ${(size / 8).toFixed(1)} mm`, 'success');
  }
}

const QR_ADVANCED_KEY = 'phomymo_qr_adv';

/** Remember whether the QR "Advanced" disclosure is open */
function initQRAdvancedDisclosure() {
  const details = $('#qr-advanced');
  if (!details || details.tagName !== 'DETAILS') return;
  if (safeStorageGet(QR_ADVANCED_KEY) === '1') details.open = true;
  details.addEventListener('toggle', () => {
    safeStorageSet(QR_ADVANCED_KEY, details.open ? '1' : '0');
  });
}

function setupQRPanelHandlers() {
  initQRPanel();
  initQRAdvancedDisclosure();
  $('#qr-fix-size')?.addEventListener('click', fixSelectedQRSize);

  // Content type picker
  $('#qr-type-picker').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-qr-type]');
    const element = getSelected();
    if (!btn || !element || element.type !== 'qr') return;
    if (getQRContent(element).type === btn.dataset.qrType) return;
    saveHistory();
    applyQRContent(element, contentForQRTypeSwitch(element, btn.dataset.qrType));
    // Focus the first field of the new form
    $('#qr-content-form [data-qr-field]:not([type="checkbox"])')?.focus();
  });

  // Type-specific fields: typed values update live (history via focus/blur)
  const form = $('#qr-content-form');
  const onFieldChange = (e, isDiscrete) => {
    const input = e.target.closest('[data-qr-field]');
    const element = getSelected();
    if (!input || !element || element.type !== 'qr') return;
    const current = getQRContent(element);
    const key = input.dataset.qrField;
    const fields = { ...current.fields, [key]: input.type === 'checkbox' ? input.checked : input.value };
    // All-day events only carry dates
    if (current.type === 'event' && key === 'allDay' && input.checked) {
      for (const k of ['start', 'end']) {
        const m = String(fields[k] || '').match(/^(\d{4}-\d{2}-\d{2})[T ]/);
        if (m) fields[k] = m[1];
      }
    }
    if (isDiscrete) saveHistory();
    applyQRContent(element, { type: current.type, fields });
  };
  form.addEventListener('input', (e) => {
    if (e.target.matches('select, input[type="checkbox"]')) return;
    onFieldChange(e, false);
  });
  form.addEventListener('change', (e) => {
    if (e.target.matches('select, input[type="checkbox"]')) onFieldChange(e, true);
  });

  // Remember the last focused text field for {{Field}} insertion
  $('#props-qr').addEventListener('focusin', (e) => {
    const t = e.target;
    if (t.id === 'prop-qr-data' || (t.matches('[data-qr-field]') && t.type !== 'checkbox' && t.tagName !== 'SELECT')) {
      qrPanel.lastInput = t;
    }
  });

  // Raw mode toggle
  $('#qr-raw-toggle').addEventListener('click', () => {
    qrPanel.rawMode = !qrPanel.rawMode;
    const element = getSelected();
    if (element && element.type === 'qr') updateQRPanel(element);
    if (qrPanel.rawMode) $('#prop-qr-data').focus();
  });

  // Raw payload: re-infer the structured content after editing
  $('#prop-qr-data').addEventListener('blur', () => {
    const element = getSelected();
    if (element && element.type === 'qr') updateQRPanel(element);
  });

  // Appearance
  $('#qr-ecc').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ecc]');
    if (btn) applyQROptions({ ecc: btn.dataset.ecc });
  });
  $('#qr-module-style').addEventListener('change', (e) => applyQROptions({ moduleStyle: e.target.value }));
  $('#qr-eye-style').addEventListener('change', (e) => applyQROptions({ eyeStyle: e.target.value }));
  $('#qr-min-version').addEventListener('change', (e) => applyQROptions({ minVersion: parseInt(e.target.value, 10) }));
  $('#qr-mask').addEventListener('change', (e) => applyQROptions({ mask: parseInt(e.target.value, 10) }));
  $('#qr-snap').addEventListener('change', (e) => applyQROptions({ snap: e.target.checked }));
  $('#qr-invert').addEventListener('change', (e) => applyQROptions({ invert: e.target.checked }));
  $('#qr-logo-auto-ecc').addEventListener('change', (e) => applyQROptions({ logoAutoEcc: e.target.checked }));

  trackInputForHistory('#qr-quiet-zone');
  $('#qr-quiet-zone').addEventListener('input', (e) => {
    if (e.target.value === '') return;
    applyQROptions({ quietZone: parseInt(e.target.value, 10) }, { history: false });
  });

  trackInputForHistory('#qr-logo-size');
  $('#qr-logo-size').addEventListener('input', (e) => {
    $('#qr-logo-size-value').textContent = `${e.target.value}%`;
    applyQROptions({ logoSize: parseInt(e.target.value, 10) }, { history: false });
  });

  trackInputForHistory('#qr-logo-text');
  $('#qr-logo-text').addEventListener('input', (e) => {
    if (!e.target.value.trim()) return; // keep the last badge until text is typed
    applyQROptions({ logo: { type: 'text', text: e.target.value } }, { history: false });
  });

  $$('.qr-logo-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const element = getSelected();
      if (!element || element.type !== 'qr') return;
      const current = normalizeQROptions(element.qrOptions).logo;
      if (btn.dataset.logo === 'none') {
        if (current) applyQROptions({ logo: null });
      } else if (btn.dataset.logo === 'text') {
        if (current?.type !== 'text') applyQROptions({ logo: { type: 'text', text: 'QR' } });
        $('#qr-logo-text').focus();
        $('#qr-logo-text').select();
      } else {
        $('#qr-logo-file').click();
      }
    });
  });

  $('#qr-logo-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const check = validateImageFile(file, 5);
    if (!check.valid || file.type === 'application/pdf') {
      showToast(check.error || 'Use an image file for the logo.', 'error');
      return;
    }
    try {
      const data = await readQRLogoFile(file);
      applyQROptions({ logo: { type: 'image', data } });
      setStatus(normalizeQROptions(getSelected()?.qrOptions).logoAutoEcc ? 'QR logo added (ECC raised to H)' : 'QR logo added');
    } catch (err) {
      reportError(err.message || "Couldn't use that image as a logo.", err);
    }
  });
}

/**
 * Update properties panel for selected element
 */
function updatePropertiesPanel() {
  const element = getSelected();
  const selectedCount = state.selectedIds.length;
  const empty = $('#props-empty');
  if (emptyPropsMarkup === null) emptyPropsMarkup = empty.innerHTML;
  updateInspectorHeader(element, selectedCount);
  syncSizePanel();

  // Handle multi-selection or no selection
  if (!element) {
    if (selectedCount > 1) {
      // Multiple elements selected
      empty.innerHTML = `
        <p class="inspector-empty-title">${selectedCount} elements selected</p>
        <p class="inspector-empty-text">Drag to move them together, use the align tools in the toolbar, or press <kbd>Ctrl</kbd> <kbd>G</kbd> to group.</p>`;
    } else {
      empty.innerHTML = emptyPropsMarkup;
    }
    empty.classList.remove('hidden');
    $('#props-content').classList.add('hidden');
    updateMobileUI();
    return;
  }

  empty.classList.add('hidden');
  $('#props-content').classList.remove('hidden');

  // Update common properties
  setFieldValue('#prop-rotation', Math.round(element.rotation || 0));

  // Update layer number (1-indexed for display, position in array determines z-order)
  const layerIndex = state.elements.findIndex(el => el.id === element.id);
  $('#prop-layer').textContent = layerIndex + 1;
  $('#prop-layer-total').textContent = state.elements.length;

  // Hide all type-specific panels
  $('#props-text').classList.add('hidden');
  $('#props-image').classList.add('hidden');
  $('#props-barcode').classList.add('hidden');
  $('#props-qr').classList.add('hidden');
  $('#props-shape').classList.add('hidden');

  // Show and populate type-specific panel
  switch (element.type) {
    case 'text':
      $('#props-text').classList.remove('hidden');
      setFieldValue('#prop-text-content', element.text || '');
      setFieldValue('#prop-font-family', element.fontFamily || 'Inter, sans-serif');
      $('#prop-no-wrap').checked = element.noWrap || false;
      $('#prop-clip-overflow').checked = element.clipOverflow || false;
      $('#prop-auto-scale').checked = element.autoScale || false;
      // Update horizontal alignment buttons
      $$('.align-btn').forEach(btn => {
        btn.classList.toggle('bg-gray-100', btn.dataset.align === element.align);
        setAriaChecked(btn, btn.dataset.align === (element.align || 'left'));
      });
      // Update vertical alignment buttons
      const vAlign = element.verticalAlign || 'middle';
      $$('.valign-btn').forEach(btn => {
        btn.classList.toggle('bg-gray-100', btn.dataset.valign === vAlign);
        setAriaChecked(btn, btn.dataset.valign === vAlign);
      });
      // Update style buttons
      $('#style-bold').classList.toggle('bg-gray-200', element.fontWeight === 'bold');
      $('#style-italic').classList.toggle('bg-gray-200', element.fontStyle === 'italic');
      $('#style-underline').classList.toggle('bg-gray-200', element.textDecoration === 'underline');
      $('#style-bold')?.setAttribute('aria-pressed', String(element.fontWeight === 'bold'));
      $('#style-italic')?.setAttribute('aria-pressed', String(element.fontStyle === 'italic'));
      $('#style-underline')?.setAttribute('aria-pressed', String(element.textDecoration === 'underline'));
      // Update text color buttons
      const colorValue = element.color || 'black';
      $$('.color-btn').forEach(btn => {
        btn.classList.toggle('bg-gray-100', btn.dataset.color === colorValue);
        btn.classList.toggle('ring-2', btn.dataset.color === colorValue);
        btn.classList.toggle('ring-blue-400', btn.dataset.color === colorValue);
        setAriaChecked(btn, btn.dataset.color === colorValue);
      });
      // Update background buttons
      const bgValue = element.background || 'transparent';
      $$('.bg-btn').forEach(btn => {
        btn.classList.toggle('bg-gray-100', btn.dataset.bg === bgValue);
        btn.classList.toggle('ring-2', btn.dataset.bg === bgValue);
        btn.classList.toggle('ring-blue-400', btn.dataset.bg === bgValue);
        setAriaChecked(btn, btn.dataset.bg === bgValue);
      });
      break;

    case 'image':
      $('#props-image').classList.remove('hidden');
      // Calculate current scale based on natural size
      const scaleW = (element.width / element.naturalWidth) * 100;
      const scaleH = (element.height / element.naturalHeight) * 100;
      const currentScale = Math.round(Math.max(scaleW, scaleH));
      setFieldValue('#prop-image-scale', currentScale);
      setFieldValue('#prop-image-scale-input', currentScale);
      $('#prop-image-lock-ratio').checked = element.lockAspectRatio !== false;
      setFieldValue('#prop-image-dither', element.dither || 'floyd-steinberg');
      setFieldValue('#prop-image-brightness', element.brightness || 0);
      setFieldValue('#prop-image-brightness-input', element.brightness || 0);
      setFieldValue('#prop-image-contrast', element.contrast || 0);
      setFieldValue('#prop-image-contrast-input', element.contrast || 0);
      break;

    case 'barcode':
      $('#props-barcode').classList.remove('hidden');
      setFieldValue('#prop-barcode-data', element.barcodeData || '');
      showBarcodeValidation($('#prop-barcode-data'), element.barcodeFormat || 'CODE128');
      setFieldValue('#prop-barcode-format', element.barcodeFormat || 'CODE128');
      $('#prop-barcode-showtext').checked = element.showText !== false;
      $('#prop-barcode-bold').checked = element.textBold || false;
      $('#barcode-text-options')?.classList.toggle('hidden', element.showText === false);
      break;

    case 'qr':
      $('#props-qr').classList.remove('hidden');
      updateQRPanel(element);
      break;

    case 'shape':
      $('#props-shape').classList.remove('hidden');
      setFieldValue('#prop-shape-type', element.shapeType || 'rectangle');
      // Show/hide corner radius based on shape type
      const showCornerRadius = element.shapeType === 'rectangle';
      $('#prop-corner-radius-group').classList.toggle('hidden', !showCornerRadius);
      // Update fill dropdown (map legacy values to new ones)
      let fillValue = element.fill || 'black';
      if (fillValue === 'dither-light') fillValue = 'dither-25';
      if (fillValue === 'dither-medium') fillValue = 'dither-50';
      if (fillValue === 'dither-dark') fillValue = 'dither-75';
      setFieldValue('#shape-fill', fillValue);
      // Update stroke buttons
      const strokeValue = element.stroke || 'none';
      $$('.stroke-btn').forEach(btn => {
        btn.classList.toggle('bg-gray-100', btn.dataset.stroke === strokeValue);
        btn.classList.toggle('ring-2', btn.dataset.stroke === strokeValue);
        btn.classList.toggle('ring-blue-400', btn.dataset.stroke === strokeValue);
        setAriaChecked(btn, btn.dataset.stroke === strokeValue);
      });
      break;
  }

  // Update mobile UI when selection changes
  updateMobileUI();
}

/**
 * Handle label size change
 */
function handleLabelSizeChange() {
  customSizeEdited = false;
  lastSavedSizeKey = null;
  const select = $('#label-size');
  const value = select.value;

  if (value === 'multi-label') {
    // Show multi-label configuration modal
    $('#custom-size').classList.add('hidden');
    showMultiLabelModal();
    return;
  }

  // Leave multi-label mode first: it resets the size
  if (state.multiLabel.enabled) {
    exitMultiLabelMode();
    select.value = value;
  }

  if (value === 'custom') {
    $('#custom-size').classList.remove('hidden');
    // Reset round checkbox to unchecked when switching to custom
    $('#custom-round').checked = false;
    if ($('#custom-continuous')) $('#custom-continuous').checked = false;
    $('#custom-height').disabled = false;
    $('#custom-size-x').classList.remove('hidden');
    $('#custom-height').classList.remove('hidden');
    // Start from the current size
    const onRoll = sizeOnRoll(state.labelSize);
    const size = {
      width: validateLabelWidth(onRoll.width),
      height: validateLabelHeight(onRoll.height),
      round: false,
      continuous: false,
    };
    state.labelSize = state.labelSize.turned ? turnSize(size) : size;
    syncCustomSizeInputs();
    checkCustomSizeInputs($('#custom-width'), $('#custom-height'), false);
  } else {
    $('#custom-size').classList.add('hidden');
    if (LABEL_SIZES[value]) state.labelSize = presetLabelSize(value);
  }
  syncDeleteSizeButtons();

  applyLabelSize();
  updateLengthAdjustButtons();

  // Auto zoom-to-fit if label is too large at 100% zoom
  zoomToFitIfNeeded();

  render();
}

/**
 * Range check for the custom W/H inputs. Shows #custom-size-error and
 * returns false when a value is out of range (the label is left unchanged).
 */
function checkCustomSizeInputs(widthInput, heightInput, isRound) {
  const errorId = 'custom-size-error';
  // The long side can go either way round, depending on how the label is turned
  const turned = !isRound && state.labelSize.turned;
  const checks = [[widthInput, 'Width', LABEL.MIN_WIDTH, turned ? LABEL.MAX_HEIGHT : LABEL.MAX_WIDTH]];
  if (!isRound) checks.push([heightInput, 'Height', LABEL.MIN_HEIGHT, turned ? LABEL.MAX_WIDTH : LABEL.MAX_HEIGHT]);
  for (const [input, name, min, max] of checks) {
    if (!input) continue;
    const v = parseMm(input.value);
    if (v === null || v < min || v > max) {
      const message = `${isRound ? 'Diameter' : name} must be ${min}–${max} mm`;
      const errEl = document.getElementById(errorId);
      if (errEl) {
        errEl.textContent = message;
        errEl.classList.remove('hidden');
      }
      // The desktop error line isn't visible in the mobile layout
      if (state.mobile?.isMobile) showToast(message, 'error');
      [widthInput, heightInput].forEach(i => i?.removeAttribute('aria-invalid'));
      input.setAttribute('aria-invalid', 'true');
      return false;
    }
  }
  document.getElementById(errorId)?.classList.add('hidden');
  [widthInput, heightInput].forEach(i => i?.removeAttribute('aria-invalid'));
  return true;
}

/**
 * Handle custom size input
 */
function handleCustomSizeChange() {
  if (!checkCustomSizeInputs($('#custom-width'), $('#custom-height'), $('#custom-round').checked)) return;
  const isRound = $('#custom-round').checked;
  const turned = !isRound && !!state.labelSize.turned;
  const isContinuous = !isRound && !!$('#custom-continuous')?.checked;
  customSizeEdited = true;
  const w = (turned ? validateLabelHeight : validateLabelWidth)($('#custom-width').value);
  const h = isRound ? w : (turned ? validateLabelWidth : validateLabelHeight)($('#custom-height').value);

  // Sync height input when round is checked
  if (isRound) {
    $('#custom-height').value = w;
    $('#custom-height').disabled = true;
    $('#custom-size-x').classList.add('hidden');
    $('#custom-height').classList.add('hidden');
  } else {
    $('#custom-height').disabled = false;
    $('#custom-size-x').classList.remove('hidden');
    $('#custom-height').classList.remove('hidden');
  }

  state.labelSize = { width: w, height: h, round: isRound, continuous: isContinuous, ...(turned && { turned }) };
  applyLabelSize();
  updateLengthAdjustButtons();

  // Auto zoom-to-fit if label is too large at 100% zoom
  zoomToFitIfNeeded();

  render();

  // Sync to mobile custom inputs
  if ($('#mobile-custom-width')) $('#mobile-custom-width').value = w;
  if ($('#mobile-custom-height')) $('#mobile-custom-height').value = h;
  if ($('#mobile-custom-round')) $('#mobile-custom-round').checked = isRound;
  if ($('#mobile-custom-continuous')) $('#mobile-custom-continuous').checked = isContinuous;
}

// =============================================================================
// MULTI-LABEL FUNCTIONS
// =============================================================================

/**
 * Show multi-label configuration modal
 */
function showMultiLabelModal() {
  const modal = $('#multi-label-modal');

  // Populate with current values if already in multi-label mode
  if (state.multiLabel.enabled) {
    $('#multi-label-width').value = state.multiLabel.labelWidth;
    $('#multi-label-height').value = state.multiLabel.labelHeight;
    $('#multi-label-count').value = state.multiLabel.labelsAcross;
    $('#multi-label-gap').value = state.multiLabel.gapMm;
    $('#multi-label-clone-mode').checked = state.multiLabel.cloneMode;
  }

  updateMultiLabelPreview();
  loadMultiLabelPresets();
  modal.classList.remove('hidden');
}

/**
 * Hide multi-label modal
 */
function hideMultiLabelModal() {
  $('#multi-label-modal').classList.add('hidden');

  // Reset label size dropdown if not applied
  if (!state.multiLabel.enabled) {
    syncLabelSizeMenu();
    syncMobileLabelSize();
  }
}

/**
 * Update multi-label total width preview
 */
function updateMultiLabelPreview() {
  const width = parseFloat($('#multi-label-width').value) || 10;
  const count = parseInt($('#multi-label-count').value) || 1;
  const gap = parseFloat($('#multi-label-gap').value) || 0;

  const totalWidth = (width * count) + (gap * (count - 1));
  $('#multi-label-total-width').textContent = `${totalWidth.toFixed(1)}mm`;
}

/**
 * Apply multi-label configuration
 */
function applyMultiLabelConfig() {
  const labelWidth = Math.max(5, Math.min(50, parseFloat($('#multi-label-width').value) || 10));
  const labelHeight = Math.max(5, Math.min(100, parseFloat($('#multi-label-height').value) || 20));
  const labelsAcross = Math.max(1, Math.min(8, parseInt($('#multi-label-count').value) || 4));
  const gapMm = Math.max(0, Math.min(10, parseFloat($('#multi-label-gap').value) || 2));
  const cloneMode = $('#multi-label-clone-mode').checked;

  // Update state
  state.multiLabel = {
    enabled: true,
    labelWidth: labelWidth,
    labelHeight: labelHeight,
    labelsAcross: labelsAcross,
    gapMm: gapMm,
    cloneMode: cloneMode,
  };
  state.activeZone = 0;

  // Update renderer
  state.renderer.setMultiLabelDimensions(labelWidth, labelHeight, labelsAcross, gapMm);
  state.renderer.setActiveZone(0);

  // Update label size for single label operations
  state.labelSize = { width: labelWidth, height: labelHeight };

  // Show zone toolbar
  updateZoneToolbar();
  $('#zone-toolbar').classList.remove('hidden');

  // Update dropdown to show multi-label is active
  $('#label-size').value = 'multi-label';

  hideMultiLabelModal();
  updatePrintSize();
  render();
  fitLabelToStage();
  scheduleAutosave();

  showToast(`${labelsAcross} labels across, each ${labelWidth} × ${labelHeight} mm`, 'success');
}

/**
 * Exit multi-label mode
 */
function exitMultiLabelMode() {
  // Collapse all elements to zone 0
  state.elements = collapseToSingleZone(state.elements);

  state.multiLabel = {
    enabled: false,
    labelWidth: 10,
    labelHeight: 20,
    labelsAcross: 4,
    gapMm: 2,
    cloneMode: true,
  };
  state.activeZone = 0;

  // Disable multi-label in renderer
  state.renderer.disableMultiLabel();

  // Hide zone toolbar
  $('#zone-toolbar').classList.add('hidden');

  // Reset to default label size
  $('#label-size').value = '40x30';
  state.labelSize = { width: 40, height: 30, round: false };
  applyLabelSize();
  render();
  fitLabelToStage();
  scheduleAutosave();
}

/**
 * Update zone toolbar with current configuration
 */
function updateZoneToolbar() {
  const { labelWidth, labelHeight, labelsAcross, cloneMode } = state.multiLabel;

  // Update config summary
  $('#zone-config-summary').textContent = `${labelsAcross} labels across, each ${labelWidth} × ${labelHeight} mm`;

  // Update clone mode checkbox
  $('#zone-clone-mode').checked = cloneMode;

  // Create zone buttons
  const container = $('#zone-buttons');
  container.innerHTML = '';

  for (let i = 0; i < labelsAcross; i++) {
    const btn = document.createElement('button');
    btn.className = `px-2 py-0.5 text-xs font-medium rounded transition-colors ${
      i === state.activeZone
        ? 'bg-blue-600 text-white'
        : 'bg-white text-blue-700 border border-blue-300 hover:bg-blue-100'
    }`;
    btn.textContent = `${i + 1}`;
    btn.addEventListener('click', () => setActiveZone(i));
    container.appendChild(btn);
  }
}

/**
 * Set active zone for editing
 */
function setActiveZone(zone) {
  state.activeZone = zone;
  state.renderer.setActiveZone(zone);
  updateZoneToolbar();
  render();
}

/**
 * Clone current zone elements to all other zones
 */
function cloneToAllZones() {
  if (!state.multiLabel.enabled) return;

  saveHistory();
  state.elements = cloneElementsToAllZones(
    state.elements,
    state.activeZone,
    state.multiLabel.labelsAcross
  );
  render();
  showToast('Copied to all labels', 'success');
}

/**
 * Auto-clone elements if clone mode is enabled
 * Called after element additions/modifications
 */
function autoCloneIfEnabled() {
  if (!state.multiLabel.enabled || !state.multiLabel.cloneMode) return;

  // Clone elements from active zone to all other zones (silently)
  state.elements = cloneElementsToAllZones(
    state.elements,
    state.activeZone,
    state.multiLabel.labelsAcross
  );
}

/**
 * Load multi-label presets from localStorage
 */
function loadMultiLabelPresets() {
  const presets = safeJsonParse(safeStorageGet(STORAGE_KEYS.MULTI_LABEL_PRESETS), {});
  const select = $('#multi-label-preset');

  // Clear existing options (except first)
  while (select.options.length > 1) {
    select.remove(1);
  }

  // Add preset options
  for (const name of Object.keys(presets)) {
    const option = document.createElement('option');
    option.value = name;
    option.textContent = name;
    select.appendChild(option);
  }
}

/**
 * Save current multi-label config as a preset
 */
function saveMultiLabelPreset() {
  const name = prompt('Enter preset name:');
  if (!name || !name.trim()) return;

  const presets = safeJsonParse(safeStorageGet(STORAGE_KEYS.MULTI_LABEL_PRESETS), {});

  presets[name.trim()] = {
    labelWidth: parseFloat($('#multi-label-width').value) || 10,
    labelHeight: parseFloat($('#multi-label-height').value) || 20,
    labelsAcross: parseInt($('#multi-label-count').value) || 4,
    gapMm: parseFloat($('#multi-label-gap').value) || 2,
  };

  safeStorageSet(STORAGE_KEYS.MULTI_LABEL_PRESETS, safeJsonStringify(presets));
  loadMultiLabelPresets();
  showToast(`Preset "${name.trim()}" saved`, 'success');
}

/**
 * Load a multi-label preset
 */
function loadMultiLabelPreset(name) {
  const presets = safeJsonParse(safeStorageGet(STORAGE_KEYS.MULTI_LABEL_PRESETS), {});
  const preset = presets[name];

  if (preset) {
    $('#multi-label-width').value = preset.labelWidth;
    $('#multi-label-height').value = preset.labelHeight;
    $('#multi-label-count').value = preset.labelsAcross;
    $('#multi-label-gap').value = preset.gapMm;
    updateMultiLabelPreview();

    // Show delete button
    $('#multi-label-delete-preset').classList.remove('hidden');
  }
}

/**
 * Delete current multi-label preset
 */
function deleteMultiLabelPreset() {
  const select = $('#multi-label-preset');
  const name = select.value;

  if (!name) return;

  if (!confirm(`Delete preset "${name}"?`)) return;

  const presets = safeJsonParse(safeStorageGet(STORAGE_KEYS.MULTI_LABEL_PRESETS), {});
  delete presets[name];
  safeStorageSet(STORAGE_KEYS.MULTI_LABEL_PRESETS, safeJsonStringify(presets));

  loadMultiLabelPresets();
  select.value = '';
  $('#multi-label-delete-preset').classList.add('hidden');
  showToast(`Preset "${name}" deleted`, 'success');
}

/**
 * Get mouse position relative to label (accounting for zoom and label offset)
 */
function getCanvasPos(e) {
  const rect = state.renderer.canvas.getBoundingClientRect();
  const zoom = state.renderer.zoom;

  // Convert mouse position from screen coordinates to base label coordinates
  // rect is now scaled by zoom, so divide by zoom to get base coordinates
  const baseLabelOffsetX = state.renderer.baseLabelOffsetX;
  const baseLabelOffsetY = state.renderer.baseLabelOffsetY;

  return {
    x: (e.clientX - rect.left) / zoom - baseLabelOffsetX,
    y: (e.clientY - rect.top) / zoom - baseLabelOffsetY,
  };
}

/**
 * Convert canvas position to zone-relative position
 * Returns { zoneIndex, x, y } where x,y are relative to the zone
 */
function getZoneRelativePos(canvasX, canvasY) {
  if (!state.multiLabel.enabled) {
    return { zoneIndex: 0, x: canvasX, y: canvasY };
  }

  const zoneIndex = state.renderer.getZoneAtPoint(canvasX, canvasY);
  if (zoneIndex === null) {
    // Clicked in gap or outside zones
    return { zoneIndex: null, x: canvasX, y: canvasY };
  }

  const zone = state.renderer.multiLabel.zones[zoneIndex];
  return {
    zoneIndex,
    x: canvasX - zone.x,
    y: canvasY - zone.y,
  };
}

/**
 * Convert zone-relative position to canvas position
 */
function getCanvasPosFromZone(zoneIndex, zoneX, zoneY) {
  if (!state.multiLabel.enabled || zoneIndex === 0) {
    return { x: zoneX, y: zoneY };
  }

  const zone = state.renderer.multiLabel.zones[zoneIndex];
  return {
    x: zone.x + zoneX,
    y: zone.y + zoneY,
  };
}

/**
 * Get element at point, accounting for multi-label zones
 */
function getElementAtCanvasPoint(canvasX, canvasY) {
  if (!state.multiLabel.enabled) {
    return getElementAtPoint(canvasX, canvasY, state.elements);
  }

  // In multi-label mode, check elements in the clicked zone
  const { zoneIndex, x, y } = getZoneRelativePos(canvasX, canvasY);
  if (zoneIndex === null) return null;

  // Filter to elements in this zone and check hit
  const zoneElements = state.elements.filter(el => (el.zone || 0) === zoneIndex);
  return getElementAtPoint(x, y, zoneElements);
}

/** Where a label starts on the canvas (0,0 unless there are several across) */
function zoneOffset(zoneIndex = 0) {
  const zone = state.multiLabel.enabled ? state.renderer.multiLabel.zones[zoneIndex] : null;
  return zone ? { x: zone.x, y: zone.y } : { x: 0, y: 0 };
}

/** What dragged elements can snap to: everything else on the same label */
function snapContext(dragged) {
  const ids = new Set(dragged.map((el) => el.id));
  const zone = dragged[0].zone || 0;
  return {
    area: labelArea(),
    margin: marginDots(),
    others: state.elements.filter((el) => !ids.has(el.id) && (el.zone || 0) === zone).map(getElementBounds),
    reach: Math.min(GRID_DOTS, SNAP_REACH_PX / state.zoom),
  };
}

const SNAP_REACH_PX = 6;
const DRAG_START_PX = 3;

/**
 * Get element with canvas-adjusted position for multi-label mode
 */
function getElementWithCanvasPos(element) {
  if (!state.multiLabel.enabled || !element) return element;

  const zoneIndex = element.zone || 0;
  const zone = state.renderer.multiLabel.zones[zoneIndex];
  if (!zone) return element;

  return {
    ...element,
    x: element.x + zone.x,
    y: element.y + zone.y,
  };
}

/**
 * Get bounds with canvas-adjusted position for multi-label mode
 */
function getBoundsWithCanvasPos(bounds, zoneIndex) {
  if (!state.multiLabel.enabled || !bounds) return bounds;

  const zone = state.renderer.multiLabel.zones[zoneIndex];
  if (!zone) return bounds;

  return {
    ...bounds,
    x: bounds.x + zone.x,
    y: bounds.y + zone.y,
    cx: bounds.cx + zone.x,
    cy: bounds.cy + zone.y,
  };
}

// =============================================================================
// POINTER EVENT HANDLERS (Touch + Mouse unified)
// =============================================================================

/**
 * Calculate distance between two pointers (for pinch gesture)
 */
function getPointerDistance(pointers) {
  const pts = Array.from(pointers.values());
  if (pts.length < 2) return 0;
  // Use clientX/clientY for screen-space distance (works for both pointer and touch)
  const dx = (pts[1].clientX || pts[1].x) - (pts[0].clientX || pts[0].x);
  const dy = (pts[1].clientY || pts[1].y) - (pts[0].clientY || pts[0].y);
  return Math.hypot(dx, dy);
}

/**
 * Get the midpoint between two pointers (for pinch gesture)
 */
function getPointerMidpoint(pointers) {
  const pts = Array.from(pointers.values());
  if (pts.length < 2) return { x: 0, y: 0 };
  // Use clientX/clientY for screen-space position (works for both pointer and touch)
  const x0 = pts[0].clientX ?? pts[0].x;
  const y0 = pts[0].clientY ?? pts[0].y;
  const x1 = pts[1].clientX ?? pts[1].x;
  const y1 = pts[1].clientY ?? pts[1].y;
  return {
    x: (x0 + x1) / 2,
    y: (y0 + y1) / 2,
  };
}

/**
 * Start long-press timer
 */
function startLongPressTimer(element, pos) {
  cancelLongPress();
  state.pointer.longPressTarget = element;
  state.pointer.longPressTriggered = false;
  state.pointer.longPressTimer = setTimeout(() => {
    state.pointer.longPressTriggered = true;
    endDrag();
    handleLongPress(element, pos);
  }, TOUCH.LONG_PRESS_DURATION_MS);
}

/**
 * Cancel long-press timer
 */
function cancelLongPress() {
  if (state.pointer.longPressTimer) {
    clearTimeout(state.pointer.longPressTimer);
    state.pointer.longPressTimer = null;
  }
  state.pointer.longPressTarget = null;
}

/**
 * Handle long-press gesture
 * - On text element: trigger inline editing
 * - On other elements: open properties panel (mobile)
 */
function handleLongPress(element, pos) {
  if (!element) {
    // Long-press on empty area - no action
    return;
  }

  if (element.type === 'text') {
    // Start inline editing for text elements
    startInlineEdit(element.id);
  } else {
    // For other elements, ensure it's selected and show properties panel on mobile
    selectElement(element.id);
    // On mobile, the properties panel toggle is handled by the props-toggle button
    // but we can show it automatically on long-press
    const propsPanel = $('#props-panel');
    if (propsPanel && window.innerWidth < 768) {
      propsPanel.classList.remove('hidden');
    }
  }
}

/**
 * Check for double-tap gesture
 * Returns true if this is a double-tap
 */
function checkDoubleTap(pos) {
  const now = Date.now();
  const timeDelta = now - state.pointer.lastTapTime;
  const dx = pos.x - state.pointer.lastTapPos.x;
  const dy = pos.y - state.pointer.lastTapPos.y;
  const distance = Math.hypot(dx, dy);

  // Update last tap info
  state.pointer.lastTapTime = now;
  state.pointer.lastTapPos = { x: pos.x, y: pos.y };

  // Check if this qualifies as a double-tap
  return timeDelta < TOUCH.DOUBLE_TAP_DELAY_MS && distance < TOUCH.LONG_PRESS_MOVE_TOLERANCE;
}

/**
 * Start two-finger gesture
 */
function startPinchGesture() {
  state.pointer.isPinching = true;
  state.pointer.isPanning = true;
  state.pointer.gestureMode = null;  // Will be set on first significant movement
  state.pointer.pinchStartDistance = getPointerDistance(state.pointer.pointers);
  state.pointer.pinchStartZoom = state.zoom;
  state.pointer.lastDistance = state.pointer.pinchStartDistance;
  state.pointer.panStartMidpoint = getPointerMidpoint(state.pointer.pointers);
  state.pointer.lastMidpoint = { ...state.pointer.panStartMidpoint };
  state.pointer.panStartOffset = { ...state.panOffset };
}

/**
 * Handle two-finger move - zoom OR pan based on movement type
 */
function handlePinchMove() {
  const currentDistance = getPointerDistance(state.pointer.pointers);
  const currentMidpoint = getPointerMidpoint(state.pointer.pointers);

  // Calculate how much distance changed vs how much midpoint moved
  const distanceChange = Math.abs(currentDistance - state.pointer.lastDistance);
  const midpointDelta = Math.hypot(
    currentMidpoint.x - state.pointer.lastMidpoint.x,
    currentMidpoint.y - state.pointer.lastMidpoint.y
  );

  // Determine gesture type if not yet locked
  if (!state.pointer.gestureMode) {
    // Need some minimum movement to decide
    if (distanceChange > 5 || midpointDelta > 5) {
      // If distance is changing more than midpoint is moving, it's a zoom
      // If midpoint is moving more than distance is changing, it's a pan
      if (distanceChange > midpointDelta * 1.5) {
        state.pointer.gestureMode = 'zoom';
      } else if (midpointDelta > distanceChange * 1.5) {
        state.pointer.gestureMode = 'pan';
      }
    }
  }

  // Handle zoom (pinch)
  if (state.pointer.gestureMode === 'zoom' || !state.pointer.gestureMode) {
    if (state.pointer.gestureMode === 'zoom' && state.pointer.pinchStartDistance >= 10) {
      const scale = currentDistance / state.pointer.pinchStartDistance;
      let newZoom = state.pointer.pinchStartZoom * scale;

      newZoom = Math.max(ZOOM.MIN, Math.min(ZOOM.MAX, newZoom));
      newZoom = Math.round(newZoom * 20) / 20;

      if (newZoom !== state.zoom) {
        state.zoom = newZoom;
        updateZoom();
      }
    }
  }

  // Handle pan (two-finger drag)
  if (state.pointer.gestureMode === 'pan') {
    const deltaX = currentMidpoint.x - state.pointer.panStartMidpoint.x;
    const deltaY = currentMidpoint.y - state.pointer.panStartMidpoint.y;

    state.panOffset.x = state.pointer.panStartOffset.x + deltaX;
    state.panOffset.y = state.pointer.panStartOffset.y + deltaY;

    applyPanOffset();
  }

  // Update last values for next frame
  state.pointer.lastDistance = currentDistance;
  state.pointer.lastMidpoint = { ...currentMidpoint };
}

/**
 * End two-finger gesture
 */
function endPinchGesture() {
  state.pointer.isPinching = false;
  state.pointer.isPanning = false;
  state.pointer.gestureMode = null;
  state.pointer.pinchStartDistance = 0;
  state.pointer.pinchStartZoom = 1;
  state.pointer.panStartMidpoint = null;
  state.pointer.lastDistance = 0;
  state.pointer.lastMidpoint = null;
}

/**
 * Apply pan offset to canvas container via CSS transform
 */
function applyPanOffset() {
  const container = $('#canvas-container');
  if (container) {
    container.style.transform = `translate(${state.panOffset.x}px, ${state.panOffset.y}px)`;
  }
  scheduleRulers();
}

/**
 * Reset pan offset to center
 */
function resetPanOffset() {
  state.panOffset = { x: 0, y: 0 };
  applyPanOffset();
}

/** The selection's handles, or null. Locked items have none. */
function handleAt(pos, isTouch) {
  const selected = getSelectedElements();
  if (!selected.length || selected.some((el) => el.locked)) return null;
  if (selected.length > 1 || selected[0].groupId) {
    const bounds = getBoundsWithCanvasPos(getMultiElementBounds(selected), selected[0].zone || 0);
    const handle = getGroupHandleAtPoint(pos.x, pos.y, bounds, isTouch);
    return handle && { handle, group: true, bounds };
  }
  const handle = getHandleAtPoint(pos.x, pos.y, getElementWithCanvasPos(selected[0]), isTouch);
  return handle && { handle, group: false };
}

/** Get ready to drag. Nothing changes until the pointer has really moved. */
function startDrag(type, pos, handle = null) {
  const selected = getSelectedElements();
  state.isDragging = true;
  state.dragMoved = false;
  state.dragType = type;
  state.dragHandle = handle;
  state.dragStartX = pos.x;
  state.dragStartY = pos.y;
  state.dragStartElements = selected.map((el) => ({ ...el }));
  state.dragStartBounds = getMultiElementBounds(selected);
}

/**
 * Press on the canvas: grab a handle, select and grab an element, or deselect
 * @param {{x, y}} pos - canvas position in dots
 * @param {?object} clicked - element under the pointer
 */
function pressCanvas(pos, clicked, { isTouch, shiftKey }) {
  const grabbed = handleAt(pos, isTouch);
  if (grabbed) {
    cancelLongPress();
    const { handle, group, bounds } = grabbed;
    const rotate = handle === HandleType.ROTATE;
    startDrag(`${group ? 'group-' : ''}${rotate ? 'rotate' : 'resize'}`, pos, rotate ? null : handle);
    if (group && rotate) {
      state.dragStartAngle = (Math.atan2(pos.y - bounds.cy, pos.x - bounds.cx) * 180) / Math.PI + 90;
    }
    return;
  }

  if (!clicked) {
    deselect();
    return;
  }
  if (shiftKey) toggleElementSelection(clicked.id);
  else if (!state.selectedIds.includes(clicked.id)) selectElement(clicked.id);

  const selected = getSelectedElements();
  if (selected.length && !selected.some((el) => el.locked)) startDrag('move', pos);
}

/** Follow the pointer with whatever was grabbed */
function dragTo(pos, { shiftKey, altKey }) {
  const dx = pos.x - state.dragStartX;
  const dy = pos.y - state.dragStartY;
  if (!state.dragMoved) {
    if (Math.hypot(dx, dy) * state.zoom < DRAG_START_PX) return;
    state.dragMoved = true;
    cancelLongPress();
    saveHistory();
  }

  // Alt turns snapping off; positions are still whole printer dots
  const free = altKey || !state.layout.snap;
  const drag = {
    move: dragMove,
    resize: dragResize,
    'group-resize': dragGroupResize,
    rotate: dragRotate,
    'group-rotate': dragGroupRotate,
  }[state.dragType];
  const { changes, guides = [], angle = null } = drag({ pos, dx, dy, shiftKey, free });

  const zone = zoneOffset(state.dragStartElements[0].zone);
  state.alignmentGuides = guides.map((g) => ({ ...g, pos: g.pos + (g.type === 'v' ? zone.x : zone.y) }));
  applyChanges(changes);
  showReadout({ angle });
}

function dragMove({ dx, dy, free }) {
  const start = state.dragStartBounds;
  let moveX = Math.round(start.x + dx) - start.x;
  let moveY = Math.round(start.y + dy) - start.y;
  let guides = [];
  if (!free) {
    const snapped = snapMove({ ...start, x: start.x + dx, y: start.y + dy }, snapContext(state.dragStartElements));
    moveX = dx + snapped.dx;
    moveY = dy + snapped.dy;
    guides = snapped.guides;
  }
  return {
    changes: new Map(state.dragStartElements.map((el) => [el.id, { x: el.x + moveX, y: el.y + moveY }])),
    guides,
  };
}

function dragResize({ dx, dy, shiftKey, free }) {
  const el = state.dragStartElements[0];
  const handle = state.dragHandle;
  const horizontal = /[ew]/.test(handle);
  const vertical = /[ns]/.test(handle);
  const code = isCode(el) ? codeGeometry(el) : null;
  const sharp = !free && code?.sharp;
  const keepRatio = el.type === 'qr' || (keepsRatio(el) ? !shiftKey : shiftKey);
  const raw = calculateResize(el, handle, dx, dy, keepRatio);
  let { width, height } = raw;
  const guides = [];

  // Snap the edge being dragged, or the length itself if the item is at an angle
  const snapWidth = () => {
    if (free) return Math.round(width);
    if (el.rotation) return Math.round(width / GRID_DOTS) * GRID_DOTS;
    const west = handle.includes('w');
    const snapped = snapEdge(west ? raw.x : raw.x + raw.width, 'x', snapContext([el]));
    guides.push(...snapped.guides);
    return west ? raw.x + raw.width - snapped.pos : snapped.pos - raw.x;
  };
  const snapHeight = () => {
    if (free) return Math.round(height);
    if (el.rotation) return Math.round(height / GRID_DOTS) * GRID_DOTS;
    const north = handle.includes('n');
    const snapped = snapEdge(north ? raw.y : raw.y + raw.height, 'y', snapContext([el]));
    guides.push(...snapped.guides);
    return north ? raw.y + raw.height - snapped.pos : snapped.pos - raw.y;
  };

  if (el.type === 'qr') {
    const side = horizontal ? width : height;
    width = height = sharp ? nearestSharpSize(code.unit, side) : Math.round(horizontal ? snapWidth() : snapHeight());
  } else if (keepRatio) {
    const ratio = raw.width / raw.height;
    if (horizontal && (!vertical || Math.abs(dx) >= Math.abs(dy))) {
      width = snapWidth();
      height = Math.round(width / ratio);
    } else {
      height = snapHeight();
      width = Math.round(height * ratio);
    }
  } else {
    if (horizontal) width = sharp ? nearestSharpSize(code.unit, width) : snapWidth();
    if (vertical) height = snapHeight();
  }

  const min = MIN_SIZES[el.type];
  if (keepRatio && el.type !== 'qr') {
    const grow = Math.max(1, min.width / Math.max(1, width), min.height / Math.max(1, height));
    width = Math.round(Math.max(1, width) * grow);
    height = Math.round(Math.max(1, height) * grow);
  }
  const changes = sizeChanges(el, Math.max(min.width, width), Math.max(min.height, height));
  const place = resizeAround(el, handle, changes.width, changes.height);
  if (!el.rotation) {
    place.x = Math.round(place.x);
    place.y = Math.round(place.y);
  }
  return { changes: new Map([[el.id, { ...changes, ...place }]]), guides };
}

function dragGroupResize({ dx, dy, shiftKey, free }) {
  const start = state.dragStartBounds;
  const handle = state.dragHandle;
  const { newBounds: box } = calculateGroupResize(start, handle, dx, dy, shiftKey);
  // The side opposite the handle stays where it was
  const west = handle.includes('w');
  const north = handle.includes('n');
  let right = west ? start.x + start.width : start.x + box.width;
  let bottom = north ? start.y + start.height : start.y + box.height;
  let left = right - box.width;
  let top = bottom - box.height;
  const guides = [];
  if (!free && !shiftKey) {
    const context = snapContext(state.dragStartElements);
    if (/[ew]/.test(handle)) {
      const snapped = snapEdge(west ? left : right, 'x', context);
      if (west) left = snapped.pos; else right = snapped.pos;
      guides.push(...snapped.guides);
    }
    if (/[ns]/.test(handle)) {
      const snapped = snapEdge(north ? top : bottom, 'y', context);
      if (north) top = snapped.pos; else bottom = snapped.pos;
      guides.push(...snapped.guides);
    }
  }
  const scaleX = Math.max(1, right - left) / start.width;
  const scaleY = Math.max(1, bottom - top) / start.height;

  const changes = new Map(state.dragStartElements.map((el) => {
    const min = MIN_SIZES[el.type];
    let width = el.width * scaleX;
    let height = el.height * scaleY;
    if (el.type === 'qr' || keepsRatio(el)) {
      const scale = Math.min(scaleX, scaleY);
      width = el.width * scale;
      height = el.height * scale;
    }
    const size = sizeChanges(el, Math.max(min.width, Math.round(width)),
      el.type === 'shape' && el.shapeType === 'line' ? el.height : Math.max(min.height, Math.round(height)));
    const cx = left + (el.x + el.width / 2 - start.x) * scaleX;
    const cy = top + (el.y + el.height / 2 - start.y) * scaleY;
    return [el.id, { ...size, x: Math.round(cx - size.width / 2), y: Math.round(cy - size.height / 2) }];
  }));
  return { changes, guides };
}

function dragRotate({ pos, shiftKey }) {
  const el = state.dragStartElements[0];
  const angle = calculateRotation(getElementWithCanvasPos(el), pos.x, pos.y);
  const rotation = shiftKey ? angle : snapRotation(angle);
  return { changes: new Map([[el.id, { rotation }]]), angle: rotation };
}

function dragGroupRotate({ pos, shiftKey }) {
  const start = state.dragStartBounds;
  const bounds = getBoundsWithCanvasPos(start, state.dragStartElements[0].zone || 0);
  const pointer = (Math.atan2(pos.y - bounds.cy, pos.x - bounds.cx) * 180) / Math.PI + 90;
  const turned = pointer - state.dragStartAngle;
  const angle = shiftKey ? turned : snapRotation(turned);
  const ids = state.dragStartElements.map((el) => el.id);
  const rotated = rotateElements(state.dragStartElements, ids, angle, { x: start.cx, y: start.cy });
  return {
    changes: new Map(rotated.map(({ id, x, y, rotation }) => [id, { x, y, rotation }])),
    angle: ((angle % 360) + 360) % 360,
  };
}

/** Let go. Returns whether anything was dragged. */
function endDrag() {
  const moved = state.isDragging && state.dragMoved;
  state.isDragging = false;
  state.dragMoved = false;
  state.dragType = null;
  state.dragHandle = null;
  state.dragStartElements = null;
  state.dragStartBounds = null;
  state.dragStartAngle = 0;
  state.alignmentGuides = [];
  if (moved) {
    hideReadout();
    render();
    if (state.mobile.propsOpen) populateMobileProps();
  }
  return moved;
}

/** Shared start of a mouse, pen or finger press. Returns the canvas position, or null if it was used up. */
function beginPress(point) {
  const pos = getCanvasPos(point);

  // Clicking on the canvas closes the inline editor
  if (state.editingTextId) {
    stopInlineEdit(true);
    return null;
  }
  // A number still being typed belongs to the item that is selected now
  document.activeElement?.closest?.('input, textarea, select')?.blur();
  hideReadout();

  if (state.multiLabel.enabled) {
    const { zoneIndex } = getZoneRelativePos(pos.x, pos.y);
    if (zoneIndex !== null && zoneIndex !== state.activeZone) setActiveZone(zoneIndex);
  }
  return pos;
}

/**
 * Handle canvas pointer down (unified touch/mouse)
 */
function handleCanvasPointerDown(e) {
  // Skip if touch events are handling this (prevents double-handling on iOS)
  if (state.pointer.usingTouch && e.pointerType === 'touch') return;

  // Prevent default to stop iOS Safari from scrolling/zooming
  e.preventDefault();
  const isTouch = e.pointerType === 'touch';

  // Capture pointer for reliable tracking on iOS Safari
  if (isTouch) state.renderer.canvas.setPointerCapture(e.pointerId);

  // Track this pointer (raw coordinates for pinch)
  state.pointer.pointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
  if (state.pointer.pointers.size === 2) {
    cancelLongPress();
    startPinchGesture();
    return;
  }
  if (state.pointer.pointers.size > 2) return;

  const pos = beginPress(e);
  if (!pos) return;
  const clicked = getElementAtCanvasPoint(pos.x, pos.y);
  if (isTouch) startLongPressTimer(clicked, pos);
  pressCanvas(pos, clicked, { isTouch, shiftKey: e.shiftKey });
}

/**
 * Handle canvas pointer move (unified touch/mouse)
 */
function handleCanvasPointerMove(e) {
  if (state.pointer.usingTouch && e.pointerType === 'touch') return;

  // Prevent default to stop iOS Safari from scrolling
  if (e.pointerType === 'touch') e.preventDefault();

  if (state.pointer.pointers.has(e.pointerId)) {
    state.pointer.pointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
  }
  if (state.pointer.isPinching && state.pointer.pointers.size === 2) {
    handlePinchMove();
    return;
  }

  const pos = getCanvasPos(e);
  if (state.isDragging) {
    dragTo(pos, e);
    return;
  }

  // Update cursor based on what's under pointer (only for mouse)
  if (e.pointerType === 'touch') return;
  const { canvas } = state.renderer;
  const grabbed = handleAt(pos, false);
  if (grabbed) {
    canvas.style.cursor = getCursorForHandle(grabbed.handle, grabbed.group ? 0 : getSelected().rotation);
    return;
  }
  const hovered = getElementAtCanvasPoint(pos.x, pos.y);
  canvas.style.cursor = !hovered ? 'crosshair' : hovered.locked ? 'default' : 'move';
}

/**
 * Handle canvas pointer up (unified touch/mouse)
 */
function handleCanvasPointerUp(e) {
  if (state.pointer.usingTouch && e.pointerType === 'touch') return;

  const pos = getCanvasPos(e);
  cancelLongPress();
  state.pointer.pointers.delete(e.pointerId);
  if (state.pointer.isPinching && state.pointer.pointers.size < 2) endPinchGesture();

  // Check for double-tap on touch (for inline text editing)
  if (!endDrag() && e.pointerType === 'touch' && checkDoubleTap(pos)) {
    const element = getElementAtCanvasPoint(pos.x, pos.y);
    if (element?.type === 'text') startInlineEdit(element.id);
  }
}

/**
 * Handle canvas pointer cancel (touch interrupted)
 */
function handleCanvasPointerCancel(e) {
  cancelLongPress();
  state.pointer.pointers.delete(e.pointerId);
  if (state.pointer.isPinching && state.pointer.pointers.size < 2) endPinchGesture();
  endDrag();
}

// =============================================================================
// TOUCH EVENT HANDLERS (iOS Safari fallback)
// =============================================================================

/**
 * Handle touch start (iOS Safari fallback)
 */
function handleCanvasTouchStart(e) {
  e.preventDefault();

  // Mark that we're using touch events (prevents pointer event double-handling)
  state.pointer.usingTouch = true;

  // Store raw positions for pinch calculation
  for (const touch of e.changedTouches) {
    state.pointer.pointers.set(touch.identifier, { clientX: touch.clientX, clientY: touch.clientY });
  }
  if (e.touches.length === 2) {
    cancelLongPress();
    startPinchGesture();
    return;
  }
  if (e.touches.length > 2) return;

  const pos = beginPress(e.touches[0]);
  if (!pos) return;
  const clicked = getElementAtCanvasPoint(pos.x, pos.y);
  if (clicked) startLongPressTimer(clicked, pos);
  pressCanvas(pos, clicked, { isTouch: true, shiftKey: false });
}

/**
 * Handle touch move (iOS Safari fallback)
 */
function handleCanvasTouchMove(e) {
  e.preventDefault();

  for (const touch of e.touches) {
    state.pointer.pointers.set(touch.identifier, { clientX: touch.clientX, clientY: touch.clientY });
  }
  if (state.pointer.isPinching && e.touches.length === 2) {
    handlePinchMove();
    return;
  }
  if (state.isDragging && e.touches.length === 1) {
    dragTo(getCanvasPos(e.touches[0]), { shiftKey: false, altKey: false });
  }
}

/**
 * Handle touch end (iOS Safari fallback)
 */
function handleCanvasTouchEnd(e) {
  e.preventDefault();

  const pos = e.changedTouches.length > 0 ? getCanvasPos(e.changedTouches[0]) : { x: 0, y: 0 };
  cancelLongPress();
  for (const touch of e.changedTouches) state.pointer.pointers.delete(touch.identifier);
  if (state.pointer.isPinching && e.touches.length < 2) endPinchGesture();

  if (endDrag() || e.touches.length > 0 || !checkDoubleTap(pos)) return;
  const element = getElementAtCanvasPoint(pos.x, pos.y);
  if (!element) return;
  if (state.mobile.isMobile) {
    // On mobile, open properties panel for any element type
    selectElement(element.id);
    openMobileProps();
  } else if (element.type === 'text') {
    startInlineEdit(element.id);
  }
}

/**
 * Handle touch cancel (iOS Safari fallback)
 */
function handleCanvasTouchCancel(e) {
  e.preventDefault();
  cancelLongPress();
  for (const touch of e.changedTouches) state.pointer.pointers.delete(touch.identifier);
  if (state.pointer.isPinching) endPinchGesture();
  endDrag();
}

/** Centre a new element on the label, on whole dots */
function centred(width, height) {
  const area = labelArea();
  return { x: Math.round((area.width - width) / 2), y: Math.round((area.height - height) / 2), width, height };
}

/** Space inside the margin */
const roomForNew = () => safeArea(labelArea(), marginDots(), isRoundLabel());

/** Put a new element on the label and select it */
function placeNewElement(element, status) {
  avoidExactOverlap(element);
  state.elements.push(element);
  autoCloneIfEnabled();
  selectElement(element.id);
  setStatus(status);
}

const NEW_LETTER_MM = 3;
const NEW_BARCODE_MM = 8;

/** Make a text box just big enough for its text, up to the margin */
function hugText(el) {
  const room = roomForNew();
  const oneLine = state.renderer.measureTextBox({ ...el, noWrap: true });
  const width = Math.min(room.width, Math.ceil(oneLine.width) + 1);
  const { height } = state.renderer.measureTextBox({ ...el, width });
  return { width, height: Math.min(room.height, Math.ceil(height) + 1) };
}

/**
 * Add a new text element
 */
function addTextElement() {
  saveHistory();
  const element = createTextElement('New Text', { zone: state.activeZone });
  // A label lower than the usual letters gets smaller ones
  const mm = Math.min(NEW_LETTER_MM, Math.max(0.5, (roomForNew().height * 0.7) / DOTS_PER_MM));
  Object.assign(element, letterChanges(element, mm), { typed: { letter: mm } });
  Object.assign(element, centred(...Object.values(hugText(element))));
  placeNewElement(element, 'Text added');

  // Start inline editing immediately so user can type; the box grows along
  setTimeout(() => {
    startInlineEdit(element.id);
    state.growingTextId = element.id;
  }, 50);
}

/** While a new text is first typed, keep its box around the text */
function growNewTextBox() {
  const el = state.elements.find((item) => item.id === state.growingTextId);
  if (!el || el.id !== state.editingTextId || !el.text) return;
  const { width, height } = hugText(el);
  const area = labelArea();
  const inside = (centre, size, max) => {
    const edge = Math.min(marginDots(), Math.max(0, Math.floor((max - size) / 2)));
    return Math.max(edge, Math.min(max - edge - size, Math.round(centre - size / 2)));
  };
  applyChanges(new Map([[el.id, {
    width, height,
    x: inside(el.x + el.width / 2, width, area.width),
    y: inside(el.y + el.height / 2, height, area.height),
  }]]));
  positionInlineEditor(el);
}

/**
 * A new element dropped exactly on top of an existing one is invisible as
 * "new": nudge it 2 mm right and down (staying inside the margin) until it
 * sits apart.
 * @param {object} element - mutated in place
 */
function avoidExactOverlap(element) {
  const area = labelArea();
  const zone = element.zone ?? 0;
  const taken = (x, y) => state.elements.some(el =>
    (el.zone ?? 0) === zone && Math.round(el.x) === Math.round(x) && Math.round(el.y) === Math.round(y));
  const maxX = Math.max(element.x, area.width - marginDots() - element.width);
  const maxY = Math.max(element.y, area.height - marginDots() - element.height);
  for (let i = 0; i < 12 && taken(element.x, element.y); i++) {
    const nx = Math.min(maxX, element.x + 16);
    const ny = Math.min(maxY, element.y + 16);
    if (nx === element.x && ny === element.y) break; // pinned at the edge
    element.x = nx;
    element.y = ny;
  }
}

/**
 * Add a new image element
 */
async function addImageElement(file) {
  // Validate file at function boundary
  const validation = validateImageFile(file);
  if (!validation.valid) {
    showToast(validation.error, 'error');
    return;
  }

  try {
    const isPDF = file.type === 'application/pdf';
    const { dataUrl, width, height } = isPDF
      ? await state.renderer.loadPDFFile(file)
      : await state.renderer.loadImageFile(file);

    // Native size if it fits inside the margin, otherwise scaled down to fit
    const room = roomForNew();
    const scale = Math.min(room.width / width, room.height / height, 1);
    const element = createImageElement(dataUrl, {
      ...centred(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))),
      naturalWidth: width,
      naturalHeight: height,
      zone: state.activeZone,
    });

    saveHistory();
    placeNewElement(element, scale < 1
      ? `Image scaled to ${Math.round(scale * 100)}%`
      : (isPDF ? 'PDF imported as image' : 'Image added'));
  } catch (e) {
    logError(e, 'addImageElement');
    showToast(file.type === 'application/pdf'
      ? "Couldn't read that PDF. Try exporting the page as PNG instead."
      : "Couldn't read that image. Try a PNG or JPG.", 'error');
  }
}

/**
 * Add a new barcode element
 */
function addBarcodeElement() {
  saveHistory();
  const room = roomForNew();
  const element = createBarcodeElement('123456789012', { zone: state.activeZone });
  // Bars two dots wide scan well; one dot is the least that prints
  const { unit } = codeGeometry(element);
  const width = [2, 1].map((dots) => dots * unit).find((w) => w <= room.width) || room.width;
  Object.assign(element, centred(width, Math.min(room.height, toDots(NEW_BARCODE_MM))));
  placeNewElement(element, 'Barcode added');
}

/**
 * Add a new QR element
 */
function addQRElement() {
  saveHistory();
  const area = labelArea();
  const room = roomForNew();
  const element = createQRElement('https://example.com', { zone: state.activeZone });
  // The largest sharp size whose black part is inside the margin
  const { unit, ink } = codeGeometry(element);
  const perModule = Math.max(1, Math.min(
    Math.floor(Math.min(room.width, room.height) / ink),
    Math.floor(Math.min(area.width, area.height) / unit),
  ));
  Object.assign(element, centred(perModule * unit, perModule * unit));
  placeNewElement(element, 'QR code added');
}

/**
 * Add shape element
 */
function addShapeElement(shapeType = 'rectangle') {
  saveHistory();
  const room = roomForNew();
  const isLine = shapeType === 'line';
  const thickness = 4; // 0.5 mm
  const element = createShapeElement(shapeType, {
    ...centred(Math.min(room.width, isLine ? 96 : 80), isLine ? thickness : Math.min(room.height, 56)),
    strokeWidth: isLine ? thickness : 2,
    zone: state.activeZone,
  });
  element.exactSize = true;
  placeNewElement(element, `${shapeType.charAt(0).toUpperCase() + shapeType.slice(1)} added`);
}

/**
 * Show printer model selection prompt for unrecognized devices
 * @param {string} deviceName - The connected device name
 */
function showPrinterModelPrompt(deviceName) {
  const dialog = $('#printer-model-prompt');
  if (!dialog) return;

  const select = $('#prompt-model-select');
  const confirmBtn = $('#prompt-model-confirm');

  // Reset state
  select.value = '';
  confirmBtn.disabled = true;
  $('#prompt-model-desc').textContent = state.transport instanceof SerialTransport
    ? "This browser can't read the model from the printer, so choose it here."
    : `We don't recognise ${deviceName}`;

  // Store device name for confirm handler
  dialog._deviceName = deviceName;

  // Show dialog
  dialog.classList.remove('hidden');
}

// Wire up model prompt listeners on page load
function initPrinterModelPrompt() {
  const dialog = $('#printer-model-prompt');
  if (!dialog) return;

  const select = $('#prompt-model-select');
  const confirmBtn = $('#prompt-model-confirm');

  select.addEventListener('change', () => {
    confirmBtn.disabled = !select.value;
  });

  confirmBtn.addEventListener('click', () => {
    const model = select.value;
    const deviceName = dialog._deviceName || '';
    if (!model) return;

    // Save the mapping for this device
    if (deviceName) saveDeviceMapping(deviceName, model);

    // Update current print settings
    state.printSettings.printerModel = model;

    // Update status
    const modelDesc = getPrinterDescription(deviceName, model);
    setStatus(`Connected: ${deviceName} (${modelDesc})`);

    // Initialize tape width for tape printers
    if (isTapePrinter(deviceName, model)) {
      const savedTapeWidth = loadTapeWidthForDevice(deviceName);
      const defaultWidth = isA30Printer(deviceName, model) ? 15 : 12;
      state.tapeWidth = savedTapeWidth || defaultWidth;
      $('#tape-width').value = state.tapeWidth;
      $('#mobile-tape-width').value = state.tapeWidth;
    }

    // Update label sizes based on printer type
    updateLabelSizeDropdown(deviceName, model);
    updateLengthAdjustButtons();

    // Close dialog
    dialog.classList.add('hidden');
  });
}

/**
 * Handle connect button click
 * @param {MouseEvent} event - Click event (shift+click shows all devices)
 */
async function handleConnect(event) {
  const useSilent = event?.useSilent ?? false;
  // The optional bridge may have been started or stopped since the page loaded
  if (state.connectionType === 'ble' && shouldProbeBridge()) {
    await detectBluetoothBridge({ force: true });
    refreshPrintSupport();
  }

  // This connection can't work here → say which browsers do
  if (!state.canPrint || (state.connectionType === 'ble' && !bluetoothRoute())) {
    showCompatibilityDialog();
    return;
  }

  const isBLE = state.connectionType === 'ble';
  const viaSerial = isBLE && bluetoothRoute() === 'serial';
  const choosePort = event?.choosePort ?? false;

  // Shift+Click bypasses device filter to show all Bluetooth devices
  const showAllDevices = event?.shiftKey ?? false;
  if (showAllDevices) {
    console.log('Shift+Click detected: will show all Bluetooth devices');
  }

  // The browser's port list is cryptic, so explain it until a first connection has worked
  if (viaSerial && !useSilent && !safeStorageGet(STORAGE_SERIAL_OK)
      && (choosePort || showAllDevices || !(await SerialTransport.knownPort()))) {
    if (!(await showSerialGuide())) return;
  }

  const btn = $('#connect-btn');
  const originalText = getButtonLabel(btn) || 'Connect';

  try {
    state.connecting = true;
    btn.disabled = true;
    setButtonLabel(btn, 'Connecting…');
    setStatus(viaSerial
      ? 'Connecting to your printer. This can take a few seconds.'
      : showAllDevices
      ? 'Choose your printer in the browser pop-up (showing all devices).'
      : 'Choose your printer in the browser pop-up. Not listed? Turn it on and close the Phomemo phone app.');

    if (isBLE) {
      state.transport = viaSerial ? SerialTransport.getShared() : BLETransport.getShared();
    } else {
      if (!USBTransport.isAvailable()) {
        throw new Error('USB is not supported');
      }
      state.transport = USBTransport.getShared();
    }

    await state.transport.connect({ showAllDevices, choosePort, useSilent, onChooser: showPortHint });

    if (!state.transport.isConnected()) {
      throw new Error('Connection failed');
    }

    updateConnectionStatus(true);
    setButtonLabel(btn, originalText);
    watchForDisconnect(state.transport);
    if (viaSerial) safeStorageSet(STORAGE_SERIAL_OK, 'true');

    // Check device recognition and handle accordingly
    const deviceName = state.transport.getDeviceName?.() || '';
    const recognized = isDeviceRecognized(deviceName);
    const savedModel = getSavedDeviceModel(deviceName);
    const printerModel = state.printSettings.printerModel;

    // Determine effective model: auto-detect for recognized devices, else saved mapping > print settings
    let effectiveModel = printerModel;
    if (recognized) {
      // Device is recognized - use auto-detection (ignore saved model which may be outdated)
      effectiveModel = 'auto';
      state.printSettings.printerModel = 'auto';
      $('#printer-model').value = 'auto';  // Update dropdown to match
    } else if (savedModel && printerModel === 'auto') {
      // Unrecognized device with saved mapping - use saved model
      state.printSettings.printerModel = savedModel;
      effectiveModel = savedModel;
    }

    // Show detected/configured model in status
    const modelDesc = getPrinterDescription(deviceName, effectiveModel);
    if (recognized || savedModel || printerModel !== 'auto') {
      setStatus(`Connected: ${deviceName} (${modelDesc})`);
    } else {
      // Device not recognized and no saved preference - prompt user
      setStatus(`Connected to ${deviceName}. Choose its model so labels print at the right size.`);
      showPrinterModelPrompt(deviceName);
    }

    // Initialize tape width for tape printers
    if (isTapePrinter(deviceName, effectiveModel)) {
      const savedTapeWidth = loadTapeWidthForDevice(deviceName);
      const defaultWidth = isA30Printer(deviceName, effectiveModel) ? 15 : 12;
      state.tapeWidth = savedTapeWidth || defaultWidth;
      $('#tape-width').value = state.tapeWidth;
      $('#mobile-tape-width').value = state.tapeWidth;
    }

    // Update label sizes based on printer type
    updateLabelSizeDropdown(deviceName, effectiveModel);
    updateLengthAdjustButtons();

    // Update printer info UI
    updatePrinterInfoUI(deviceName, effectiveModel);

    // Set up printer info callback and query status (BLE only)
    if (isBLE && state.transport.onPrinterInfo !== undefined) {
      state.transport.onPrinterInfo = updatePrinterInfoFromQuery;

      // Query printer info after a short delay
      setTimeout(async () => {
        try {
          await state.transport.queryAll();
        } catch (e) {
          console.warn('Failed to query printer info:', e.message);
        }
      }, 500);
    }

  } catch (error) {
    logError(error, 'handleConnect');
    const message = friendlyConnectError(error);
    setStatus(message, { error: true });
    if (error.name === 'NoAnswerError') {
      setButtonLabel(btn, originalText);
      updateConnectionStatus(false);
      showWrongPortDialog();
      return;
    }
    // A dismissed chooser is a choice, not a failure: no error toast
    if (viaSerial && !isChooserCancel(error)) {
      showToast(message, 'error', 12000, {
        label: 'Choose port',
        onClick: () => handleConnect({ choosePort: true }),
      });
    } else {
      showToast(message, isChooserCancel(error) ? 'info' : 'error');
    }
    setButtonLabel(btn, originalText);
    updateConnectionStatus(false);
  } finally {
    state.connecting = false;
    btn.disabled = false;
  }
}

/** True when a NotFoundError means the user closed the device chooser */
function isChooserCancel(error) {
  return error?.name === 'NotFoundError' && /cancel|chooser|no (device|port) selected/i.test(error.message || '');
}

/**
 * Plain-language text for a connection error. The raw error is logged by
 * the caller (logError) for debugging.
 * @param {Error} error
 * @returns {string}
 */
function friendlyConnectError(error) {
  const msg = error?.message || '';
  switch (error?.name) {
    case 'NotFoundError':
      if (isChooserCancel(error)) return 'No printer selected.';
      return "That device doesn't look like a Phomemo printer. Choose one named like D30, M110 or P12.";
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Bluetooth access was blocked. Allow Bluetooth for this site in your browser settings, then try again.';
    case 'NetworkError':
      // The bridge already words its own failures ("The Phomymo bridge is not running...")
      if (/bridge/i.test(msg)) return msg;
      return "Couldn't reach the printer. Make sure it's on, nearby and not connected to your phone, then try again.";
    case 'InvalidStateError':
      return 'Bluetooth is off or busy. Turn Bluetooth on, then try again.';
    case 'NotSupportedError':
      return "This browser can't talk to the printer. Use Chrome or Edge on a computer or Android phone.";
    default:
      break;
  }
  if (/^Bluetooth (is )?not supported$/i.test(msg)) return "This browser doesn't support Bluetooth. Use Chrome or Edge, or switch to USB.";
  if (/^USB is not supported$/i.test(msg)) return "This browser doesn't support USB printing. Use Chrome or Edge, or switch to Bluetooth.";
  if (/^(Couldn't connect|Couldn't find a printer|That device doesn't look)/.test(msg)) return msg; // already plain (ble.js)
  return "Couldn't connect to the printer. Turn it off and on, then press Connect again.";
}

/**
 * Show when the printer drops the link on its own (sleep, out of range,
 * power off). User-initiated disconnects clear the hook first.
 * @param {object} transport
 */
function watchForDisconnect(transport) {
  if (!transport || !('onDisconnect' in transport)) return;
  transport.onDisconnect = () => {
    // Ignore a stale transport (e.g. the user switched BLE/USB) and link
    // drops while a connection is still being set up (retries handle those)
    if (state.transport && state.transport !== transport) return;
    if (state.connecting) return;
    updateConnectionStatus(false);
    setStatus('Printer disconnected');
    showToast("Printer disconnected. It may have gone to sleep. Press Connect to reconnect.", 'warning', 6000);
  };
}

/** Disconnect on purpose: no "printer disconnected" warning */
async function disconnectPrinter() {
  const transport = state.transport;
  if (transport) {
    transport.onDisconnect = null;
    try {
      await transport.disconnect();
    } catch (e) {
      console.warn('Disconnect error:', e.message);
    }
    state.transport = null;
  }
  updateConnectionStatus(false);
  setStatus('Disconnected');
}

/**
 * Claim the single print slot. Returns false if a print is already in
 * progress so a second click cannot start an overlapping job.
 */
function tryBeginPrint() {
  if (state.printInProgress) {
    showToast('Already printing. Wait for it to finish.', 'info');
    return false;
  }
  state.printInProgress = true;
  return true;
}

function endPrint() {
  state.printInProgress = false;
}

/** Idle text for #print-btn: shows the copy count so it is never hidden */
function getPrintButtonIdleLabel() {
  const n = state.printSettings.copies || 1;
  return n > 1 ? `Print ${n}` : 'Print';
}

let printButtonDoneTimer = null;

/**
 * Drive #print-btn's progress/success states (styled by .btn-print).
 * @param {'idle'|'printing'|'done'} mode
 * @param {number} [percent] - 0-100 while printing
 */
function setPrintButtonState(mode, percent = 0) {
  const btn = $('#print-btn');
  if (!btn) return;
  clearTimeout(printButtonDoneTimer);
  if (mode === 'printing') {
    const p = Math.max(0, Math.min(100, Math.round(percent)));
    btn.dataset.state = 'printing';
    btn.style.setProperty('--p', `${p}%`);
    btn.setAttribute('aria-busy', 'true');
    setButtonLabel(btn, `Printing… ${p}%`);
  } else if (mode === 'done') {
    btn.dataset.state = 'done';
    btn.style.removeProperty('--p');
    btn.removeAttribute('aria-busy');
    setButtonLabel(btn, 'Printed');
    printButtonDoneTimer = setTimeout(() => setPrintButtonState('idle'), 1200);
  } else {
    delete btn.dataset.state;
    btn.style.removeProperty('--p');
    btn.removeAttribute('aria-busy');
    setButtonLabel(btn, getPrintButtonIdleLabel());
  }
}

/**
 * Toast after a successful print. The very first print ever gets a one-time
 * note about where designs live.
 * @param {number} count - labels printed
 */
function announcePrinted(count) {
  if (!safeStorageGet(STORAGE_FIRST_PRINT)) {
    safeStorageSet(STORAGE_FIRST_PRINT, '1');
    showToast('Your first label is out. Saved designs stay in this browser; use Export for a file you can keep.', 'success', 7000);
    return;
  }
  showToast(count === 1 ? 'Printed 1 label' : `Printed ${count} labels`, 'success');
}

const STORAGE_FIRST_PRINT = 'phomymo_first_print_done';
const STORAGE_SERIAL_OK = 'phomymo_serial_ok';
const STORAGE_COMPAT_SEEN = 'phomymo_compat_seen';

/**
 * Make sure a printer is connected, connecting first if needed.
 * handleConnect reports its own failures, so callers just stop on false.
 * @returns {Promise<boolean>}
 */
async function ensureConnected() {
  if (state.transport?.isConnected()) return true;
  setStatus('Connecting…');
  await handleConnect();
  // Printing before the model is known would use the wrong commands
  if (!$('#printer-model-prompt').classList.contains('hidden')) {
    setStatus('Choose your printer model, then press Print.');
    return false;
  }
  return !!state.transport?.isConnected();
}

/** Render elements in the form the connected printer needs */
function rasterForPrinter(elements) {
  const { printerModel } = state.printSettings;
  const deviceName = state.transport.getDeviceName?.() || '';
  // Force threshold mode for TSPL printers (shipping labels need crisp barcodes)
  // Auto-detection can incorrectly choose dithering due to anti-aliased edges
  let ditherMode = getDitherMode(elements);
  if (ditherMode === 'auto' && isTSPLPrinter(deviceName, printerModel)) {
    ditherMode = 'threshold';
    console.log('TSPL printer: forcing threshold mode for crisp barcodes');
  }
  // Rotated printers like the D-series and P12 use the raw format
  if (isRotatedPrinter(deviceName, printerModel)) return state.renderer.getRasterDataRaw(elements, ditherMode);
  return state.renderer.getRasterData(
    elements,
    getPrinterWidthBytes(deviceName, printerModel),
    getPrinterDpi(deviceName, printerModel),
    ditherMode,
    getPrinterAlignment(deviceName, printerModel),
  );
}

/**
 * Handle print button click
 */
async function handlePrint() {
  if (!tryBeginPrint()) return;
  rememberCustomSize();

  const btn = $('#print-btn');
  const { density, copies, feed, printerModel } = state.printSettings;
  let printed = 0;

  try {
    btn.disabled = true;

    if (!(await ensureConnected())) {
      setStatus('Printer not connected. Press Connect, choose your printer, then print again.', { error: true });
      return;
    }

    setPrintButtonState('printing', 0);

    // Substitute template fields if template data is loaded
    const elements = state.templateData.length > 0
      ? substituteFields(state.elements, state.templateData[0])
      : state.elements;

    // Evaluate instant expressions (date/time, etc.)
    const elementsToRender = evaluateExpressions(elements);

    const deviceName = state.transport.getDeviceName?.() || '';
    const rasterData = rasterForPrinter(elementsToRender);

    // Print multiple copies if requested
    for (let copy = 1; copy <= copies; copy++) {
      const copyText = copies > 1 ? ` (${copy}/${copies})` : '';
      setStatus(`Printing${copyText}…`);

      await print(state.transport, rasterData, {
        isBLE: state.connectionType === 'ble',
        deviceName,
        printerModel,
        density,
        feed,
        continuous: !!(state.labelSize?.continuous),
        onProgress: (progress) => {
          // Overall progress across copies
          setPrintButtonState('printing', ((copy - 1) + progress / 100) / copies * 100);
          setStatus(`Printing${copyText}… ${progress}%`);
        },
      });
      printed++;

      // Small delay between copies
      if (copy < copies) {
        await new Promise(r => setTimeout(r, 500));
      }
    }

    setStatus('Ready');
    setPrintButtonState('done');
    announcePrinted(printed);

  } catch (error) {
    logError(error, 'handlePrint');
    setPrintButtonState('idle');
    const detail = error?.message || 'Unknown error';
    const msg = printed > 0
      ? `Printing stopped after ${printed} of ${copies}. ${detail}`
      : `Print failed. ${detail}`;
    setStatus(msg, { error: true });
    showToast(msg, 'error');
  } finally {
    btn.disabled = false;
    if (btn.dataset.state === 'printing') setPrintButtonState('idle');
    endPrint();
  }
}

/**
 * Show info dialog
 */
function showInfoDialog() {
  populateWelcomeSetup();
  $('#info-dialog').classList.remove('hidden');
}

/**
 * Fill the welcome dialog's printer + label size pickers.
 * Printers mirror #printer-model; sizes are that printer's presets.
 */
function populateWelcomeSetup() {
  const printerSel = $('#welcome-printer');
  const sizeSel = $('#welcome-size');
  const source = $('#printer-model');
  if (!printerSel || !sizeSel || !source) return;

  const current = state.printSettings.printerModel || source.value || 'auto';
  printerSel.innerHTML = source.innerHTML;
  printerSel.value = current;
  if (printerSel.selectedIndex < 0) printerSel.value = 'auto';
  fillWelcomeSizes();
}

/** Fill #welcome-size from the printer chosen in #welcome-printer */
function fillWelcomeSizes() {
  const printerSel = $('#welcome-printer');
  const sizeSel = $('#welcome-size');
  if (!printerSel || !sizeSel) return;
  const deviceName = state.transport?.getDeviceName?.() || '';
  const { rectSizes, roundSizes, continuousSizes, defaultKey } = getLabelSizePresets(deviceName, printerSel.value || 'auto');
  const previous = sizeSel.value;
  sizeSel.innerHTML = '';
  const addGroup = (label, sizes, fmt) => {
    const keys = Object.keys(sizes);
    if (!keys.length) return;
    const parent = label ? document.createElement('optgroup') : sizeSel;
    if (label) parent.label = label;
    for (const key of keys) {
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = fmt(key, sizes[key]);
      parent.appendChild(opt);
    }
    if (label) sizeSel.appendChild(parent);
  };
  addGroup('', rectSizes, (k, sz) => `${sz.width} × ${sz.height} mm`);
  addGroup('Round', roundSizes, (k) => k);
  addGroup('Continuous', continuousSizes, (k, sz) => `${sz.width} × ${sz.height} mm, continuous`);

  const currentKey = labelSizeKey(state.labelSize);
  const has = (k) => [...sizeSel.options].some(o => o.value === k);
  sizeSel.value = has(previous) ? previous : has(currentKey) ? currentKey : defaultKey;
}

/**
 * "Start designing": apply the chosen printer (saved like the print
 * settings dialog does) and label size, then close.
 */
function applyWelcomeSetup() {
  const printerSel = $('#welcome-printer');
  const sizeSel = $('#welcome-size');
  if (printerSel && sizeSel && printerSel.options.length) {
    const model = printerSel.value || 'auto';
    state.printSettings.printerModel = model;
    const printerModelSelect = $('#printer-model');
    if (printerModelSelect) printerModelSelect.value = model;
    const { copies: _sessionCopies, ...persisted } = state.printSettings;
    safeStorageSet('phomymo_print_settings', safeJsonStringify(persisted));

    const deviceName = state.transport?.getDeviceName?.() || '';
    updateLabelSizeDropdown(deviceName, model);
    updateLengthAdjustButtons();

    const sizeKey = sizeSel.value;
    const labelSelect = $('#label-size');
    if (sizeKey && labelSelect && [...labelSelect.options].some(o => o.value === sizeKey)) {
      labelSelect.value = sizeKey;
      handleLabelSizeChange();
      syncMobileLabelSize();
    }
  }
  hideInfoDialog();
}

/**
 * Hide info dialog and mark as seen
 */
function hideInfoDialog() {
  $('#info-dialog').classList.add('hidden');
  safeStorageSet('phomymo_info_seen', 'true');
}

/**
 * Check if info dialog should show on first visit
 */
function shouldShowInfoOnLoad() {
  return !safeStorageGet('phomymo_info_seen');
}

/**
 * Show save dialog
 */
function showSaveDialog() {
  const input = $('#save-name');
  $('#save-dialog').classList.remove('hidden');
  input.value = state.currentDesignName || '';
  clearFieldError(input, 'save-name-error');
  updateSaveNameState();
  input.focus();
  input.select();
}

/**
 * Show an inline error under a field (p.field-error#errorId). Creates the
 * <p> if the markup doesn't have it yet.
 * @param {HTMLElement} input
 * @param {string} errorId
 * @param {string} message
 */
function showFieldError(input, errorId, message) {
  if (!input) return;
  let el = document.getElementById(errorId);
  if (!el) {
    el = document.createElement('p');
    el.id = errorId;
    el.className = 'field-error hidden';
    el.setAttribute('role', 'alert');
    input.insertAdjacentElement('afterend', el);
  }
  el.textContent = message;
  el.classList.remove('hidden');
  input.setAttribute('aria-invalid', 'true');
  const described = new Set((input.getAttribute('aria-describedby') || '').split(/s+/).filter(Boolean));
  described.add(errorId);
  input.setAttribute('aria-describedby', [...described].join(' '));
}

/** Clear an inline field error set by showFieldError */
function clearFieldError(input, errorId) {
  const el = document.getElementById(errorId);
  if (el) {
    el.textContent = '';
    el.classList.add('hidden');
  }
  input?.removeAttribute('aria-invalid');
}

/**
 * Validate barcode data for a format and show the reason under the field
 * (not only a red border). Empty is allowed while typing.
 * @param {HTMLInputElement} input
 * @param {string} format
 */
function showBarcodeValidation(input, format) {
  if (!input) return;
  const result = validateBarcodeData(input.value, format);
  // {{Field}} / [[expr]] are filled at print time: can't be checked yet
  const invalid = !result.valid && input.value.length > 0 && !hasTemplateTokens(input.value);
  input.classList.toggle('border-red-300', invalid);
  if (invalid) showFieldError(input, 'barcode-data-error', result.error);
  else clearFieldError(input, 'barcode-data-error');
}

/**
 * Save dialog: note when the name would replace an existing design and
 * relabel the button "Replace".
 */
function updateSaveNameState() {
  const input = $('#save-name');
  const btn = $('#save-confirm');
  if (!input || !btn) return;
  const name = input.value.trim();
  const exists = !!name && listDesigns().some(d => d.name === name);
  let note = $('#save-name-note');
  if (exists) {
    if (!note) {
      note = document.createElement('p');
      note.id = 'save-name-note';
      note.className = 'text-xs text-gray-600 mt-1';
      note.setAttribute('aria-live', 'polite');
      const anchor = document.getElementById('save-name-error') || input;
      anchor.insertAdjacentElement('afterend', note);
    }
    note.textContent = `A design named “${name}” is already saved. Saving replaces it.`;
    note.classList.remove('hidden');
  } else if (note) {
    note.classList.add('hidden');
    note.textContent = '';
  }
  setButtonLabel(btn, exists ? 'Replace' : 'Save');
}

/**
 * Hide save dialog
 */
function hideSaveDialog() {
  $('#save-dialog').classList.add('hidden');
}

/**
 * Save current design
 */
function handleSave() {
  const input = $('#save-name');
  const nameValidation = validateDesignName(input.value);
  if (!nameValidation.valid) {
    const raw = (input.value || '').trim();
    const message = !raw
      ? 'Give your design a name.'
      : raw.length > 100
        ? `Keep the name under 100 characters (it's ${raw.length}).`
        : 'Names can’t contain < > : " / \\ | ? or *.';
    showFieldError(input, 'save-name-error', message);
    input.focus();
    return;
  }
  clearFieldError(input, 'save-name-error');
  const name = nameValidation.sanitized;

  try {
    const designData = {
      elements: state.elements,
      labelSize: state.labelSize,
    };

    // Include template data if present
    if (state.templateFields.length > 0) {
      designData.isTemplate = true;
      designData.templateFields = state.templateFields;
    }
    if (state.templateData.length > 0) {
      designData.templateData = state.templateData;
    }

    // Include multi-label config if enabled
    if (state.multiLabel.enabled) {
      designData.multiLabel = { ...state.multiLabel };
    }

    saveDesign(name, designData);
    hideSaveDialog();

    // Update current design name and mobile display
    state.currentDesignName = name;
    updateMobileLabelName();

    const templateInfo = state.templateData.length > 0
      ? ` with ${state.templateData.length} row${state.templateData.length === 1 ? '' : 's'} of data`
      : '';
    showToast(`Saved “${name}”${templateInfo}`, 'success');
    setStatus(`Design: ${name}`);
    scheduleAutosave();
  } catch (e) {
    reportError(e.message || "Couldn't save the design.", e);
  }
}

/**
 * Show load dialog
 */
function showLoadDialog() {
  const designs = listDesigns();
  const listEl = $('#design-list');

  if (designs.length === 0) {
    listEl.innerHTML = '<div class="text-sm text-gray-500 text-center py-8 px-4">Nothing saved yet. Designs you save appear here; they stay in this browser only.</div>';
  } else {
    listEl.innerHTML = designs.map(d => {
      // Build info badges
      const badges = [];
      if (d.hasImages) {
        badges.push('<span class="px-1.5 py-0.5 text-xs bg-blue-100 text-blue-700 rounded">🖼️</span>');
      }
      if (d.isTemplate) {
        badges.push('<span class="px-1.5 py-0.5 text-xs bg-purple-100 text-purple-700 rounded">Template</span>');
      }
      if (d.templateDataCount > 0) {
        badges.push(`<span class="px-1.5 py-0.5 text-xs bg-green-100 text-green-700 rounded">${d.templateDataCount} row${d.templateDataCount === 1 ? '' : 's'}</span>`);
      }
      if (d.isMultiLabel) {
        badges.push(`<span class="px-1.5 py-0.5 text-xs bg-orange-100 text-orange-700 rounded">${d.multiLabel?.labelsAcross ?? ''} across</span>`);
      }

      const badgeHtml = badges.length > 0 ? `<div class="flex gap-1 mt-1">${badges.join('')}</div>` : '';

      return `
        <div class="design-item flex items-center justify-between p-3 hover:bg-gray-50 rounded-lg cursor-pointer border border-gray-100 mb-2" data-name="${escapeHtml(d.name)}" role="button" tabindex="0">
          <div class="flex-1 min-w-0">
            <div class="font-medium text-sm text-gray-900 truncate">${escapeHtml(d.name)}</div>
            <div class="text-xs text-gray-500">${d.labelSize ? `${d.labelSize.width} × ${d.labelSize.height} mm · ` : ''}${d.elementCount} element${d.elementCount === 1 ? '' : 's'}</div>
            ${badgeHtml}
          </div>
          <button class="delete-design text-red-500 hover:text-red-700 text-xs px-2 py-1 ml-2" data-name="${escapeHtml(d.name)}" aria-label="Delete ${escapeHtml(d.name)}">Delete</button>
        </div>
      `;
    }).join('');

    // Bind click handlers
    listEl.querySelectorAll('.design-item').forEach(item => {
      item.addEventListener('click', (e) => {
        if (e.target.classList.contains('delete-design')) {
          e.stopPropagation();
          const name = e.target.dataset.name;
          if (confirm(`Delete “${name}”? This can't be undone.`)) {
            deleteDesign(name);
            showLoadDialog(); // Refresh list
            showToast(`Deleted “${name}”`, 'info');
          }
          return;
        }
        handleLoad(item.dataset.name);
      });
      item.addEventListener('keydown', (e) => {
        if (e.target !== item) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleLoad(item.dataset.name);
        }
      });
    });
  }

  $('#load-dialog').classList.remove('hidden');
}

/**
 * Hide load dialog
 */
function hideLoadDialog() {
  $('#load-dialog').classList.add('hidden');
}

/**
 * Export current design to file
 */
function handleExport() {
  if (state.elements.length === 0) {
    showToast('Add something to the label first.', 'info');
    return;
  }

  // Build export data
  const exportData = {
    name: 'Untitled Design',
    version: 3, // Version 3 includes multi-label support
    elements: state.elements,
    labelSize: state.labelSize,
    exportedAt: new Date().toISOString(),
  };

  // Include template data if present
  if (state.templateFields.length > 0) {
    exportData.isTemplate = true;
    exportData.templateFields = state.templateFields;
  }
  if (state.templateData.length > 0) {
    exportData.templateData = state.templateData;
  }

  // Include multi-label config if enabled
  if (state.multiLabel.enabled) {
    exportData.multiLabel = { ...state.multiLabel };
  }

  // Create and download file
  const jsonString = JSON.stringify(exportData, null, 2);
  const blob = new Blob([jsonString], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = `phomymo-design-${Date.now()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  showToast('Exported. Keep the .json file to open this design anywhere.', 'success');
}

/**
 * Export current design to PDF
 */
function handleExportPDF() {
  if (state.elements.length === 0) {
    showToast('Add something to the label first.', 'info');
    return;
  }

  // Evaluate expressions (date/time substitutions)
  const elementsToRender = evaluateExpressions(state.elements);

  // Render to temporary canvas at high DPI for quality
  const scale = 4; // 4x scale for 300 DPI quality
  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = state.renderer.labelWidth * scale;
  tempCanvas.height = state.renderer.labelHeight * scale;
  const tempCtx = tempCanvas.getContext('2d');

  // Scale context and fill white background
  tempCtx.scale(scale, scale);
  tempCtx.fillStyle = 'white';
  tempCtx.fillRect(0, 0, state.renderer.labelWidth, state.renderer.labelHeight);

  // Render elements (reuse existing render logic)
  state.renderer.renderAllToContext(tempCtx, elementsToRender, []);

  // Get label dimensions in mm
  const widthMm = state.labelSize.width;
  const heightMm = state.labelSize.height;

  // Create PDF with exact label dimensions
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({
    orientation: widthMm > heightMm ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [widthMm, heightMm]
  });

  // Add canvas as image to PDF
  const imgData = tempCanvas.toDataURL('image/png');
  pdf.addImage(imgData, 'PNG', 0, 0, widthMm, heightMm);

  // Download PDF
  const filename = state.currentDesignName
    ? `${state.currentDesignName}.pdf`
    : `label-${Date.now()}.pdf`;
  pdf.save(filename);

  showToast('PDF exported', 'success');
}

/**
 * Export current design to PNG
 */
function handleExportPNG() {
  if (state.elements.length === 0) {
    showToast('Add something to the label first.', 'info');
    return;
  }

  const elementsToRender = evaluateExpressions(state.elements);

  // Render at 4x scale for quality
  const scale = 4;
  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = state.renderer.labelWidth * scale;
  tempCanvas.height = state.renderer.labelHeight * scale;
  const tempCtx = tempCanvas.getContext('2d');

  tempCtx.scale(scale, scale);
  tempCtx.fillStyle = 'white';
  tempCtx.fillRect(0, 0, state.renderer.labelWidth, state.renderer.labelHeight);
  state.renderer.renderAllToContext(tempCtx, elementsToRender, []);

  // Download as PNG
  tempCanvas.toBlob((blob) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = state.currentDesignName
      ? `${state.currentDesignName}.png`
      : `label-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('PNG exported', 'success');
  }, 'image/png');
}

/**
 * Import design from file
 */
function handleImportFile(file) {
  // Validate file at function boundary
  const validation = validateJSONFile(file);
  if (!validation.valid) {
    showToast(validation.error, 'error');
    return;
  }

  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const data = JSON.parse(e.target.result);

      // Validate the data
      if (!data.elements || !Array.isArray(data.elements)) {
        throw new Error('Invalid design file: missing elements');
      }

      // Load the design
      state.elements = data.elements;

      // Load label size if present
      if (data.labelSize) {
        state.labelSize = data.labelSize;
        syncLabelSizeMenu();
      }

      // Load template data if present
      if (data.templateData && Array.isArray(data.templateData)) {
        state.templateData = data.templateData;
        state.selectedRecords = data.templateData.map((_, i) => i); // Select all by default
      }

      // Clear selection and update renderer
      state.selectedIds = [];
      applyLabelSize();
      state.renderer.clearCache();
      resetHistory();
      updateToolbarState();
      updatePropertiesPanel();

      // Detect template fields from elements
      detectTemplateFields();

      render();
      fitLabelToStage();
      hideLoadDialog();

      const name = data.name || 'Imported design';
      state.currentDesignName = name;
      updateMobileLabelName();
      setStatus(`Opened “${name}”`);
      showToast(`Opened “${name}”`, 'success');
      scheduleAutosave();
    } catch (err) {
      logError(err, 'importDesign');
      showToast(`Couldn't open that file. Use a .json exported from Phomymo. (${err.message})`, 'error', 7000);
    }
  };
  reader.readAsText(file);
}

/**
 * Update elements list dropdown
 */
function updateElementsList() {
  const container = $('#elements-list');

  if (state.elements.length === 0) {
    container.innerHTML = '<div class="px-3 py-2 text-gray-500 text-center">Nothing on the label yet</div>';
    return;
  }

  // Build list HTML - elements in z-order (bottom to top)
  const html = state.elements.map((el, index) => {
    const isSelected = state.selectedIds.includes(el.id);
    const icon = getElementIcon(el.type);
    const label = getElementLabel(el);
    const layerNum = index + 1;

    return `
      <button type="button" class="element-list-item layer-row w-full px-3 py-1.5 text-left hover:bg-gray-100 flex items-center gap-2 ${isSelected ? 'bg-blue-50 text-blue-700' : ''}"
              data-element-id="${el.id}"${isSelected ? ' aria-current="true"' : ''} title="${escapeHtml(getElementFullLabel(el))}">
        <span class="text-gray-500 text-xs w-4">${layerNum}</span>
        ${icon}
        <span class="flex-1 truncate layer-row-text">${escapeHtml(label)}</span>
        ${el.groupId ? '<span class="text-xs text-gray-400">G</span>' : ''}
      </button>
    `;
  }).reverse().join(''); // Reverse to show top layer first

  container.innerHTML = html;

  // Add click handlers
  container.querySelectorAll('.element-list-item').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.elementId;
      selectElement(id);
      $('#elements-dropdown').classList.add('hidden');
    });
  });
}

/**
 * Get icon SVG for element type
 */
function getElementIcon(type) {
  const icons = {
    text: '<svg class="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h8m-8 6h16"/></svg>',
    image: '<svg class="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>',
    barcode: '<svg class="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h2M4 12h2m10 0h2"/></svg>',
    qr: '<svg class="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h2M4 12h2m10 0h2"/></svg>',
    shape: '<svg class="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 5a1 1 0 011-1h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5z"/></svg>',
  };
  return icons[type] || icons.shape;
}

/** Untruncated row label (for the row's tooltip) */
function getElementFullLabel(el) {
  if (el.type === 'text') return el.text?.replace(/\s+/g, ' ').trim() || 'Text';
  if (el.type === 'barcode') return el.barcodeData ? `Barcode: ${el.barcodeData}` : 'Barcode';
  return getElementLabel(el);
}

/**
 * Get label for element
 */
function getElementLabel(el) {
  switch (el.type) {
    case 'text': {
      // One line: newlines would break the row layout
      const t = (el.text || '').replace(/\s+/g, ' ').trim();
      return t ? (t.length > 24 ? t.substring(0, 24) + '…' : t) : 'Text';
    }
    case 'image':
      return 'Image';
    case 'barcode':
      return el.barcodeData ? `Barcode: ${el.barcodeData.substring(0, 10)}` : 'Barcode';
    case 'qr':
      return el.qrData ? getQRSummaryLabel(el) : 'QR Code';
    case 'shape':
      const shapeNames = { rectangle: 'Rectangle', ellipse: 'Ellipse', triangle: 'Triangle', line: 'Line' };
      return shapeNames[el.shapeType] || 'Shape';
    default:
      return 'Element';
  }
}

/**
 * Load a design
 */
function handleLoad(name) {
  const design = loadDesign(name);
  if (!design) {
    showToast('That design is no longer saved in this browser.', 'error');
    return;
  }
  applyDesignData(design, name);
  hideLoadDialog();

  // Show status with template info
  const templateInfo = state.templateData.length > 0
    ? ` · ${state.templateData.length} row${state.templateData.length === 1 ? '' : 's'} of data`
    : '';
  const multiLabelInfo = state.multiLabel.enabled
    ? ` · ${state.multiLabel.labelsAcross} across`
    : '';
  setStatus(`Design: ${name}${templateInfo}${multiLabelInfo}`);
  showToast(`Opened “${name}”`, 'success');
  fitLabelToStage();
  scheduleAutosave();
}

/**
 * Replace the current label with a design object (saved design or autosave)
 * @param {object} design - { elements, labelSize, templateData?, multiLabel? }
 * @param {string|null} name - design name to show, or null for untitled
 */
function applyDesignData(design, name) {
  state.elements = Array.isArray(design.elements) ? design.elements : [];
  state.labelSize = design.labelSize || { width: 40, height: 30 };
  state.selectedIds = [];

  // Restore template data if present
  state.templateData = design.templateData || [];
  state.selectedRecords = state.templateData.map((_, i) => i); // Select all by default

  // Restore multi-label config if present
  if (design.multiLabel && design.multiLabel.enabled) {
    state.multiLabel = { ...design.multiLabel };
    state.activeZone = 0;

    // Update label size dropdown to show multi-label
    const select = $('#label-size');
    select.value = 'multi-label';
    $('#custom-size').classList.add('hidden');

    // Apply multi-label dimensions
    state.renderer.setMultiLabelDimensions(
      state.multiLabel.labelWidth,
      state.multiLabel.labelHeight,
      state.multiLabel.labelsAcross,
      state.multiLabel.gapMm
    );
    state.renderer.setActiveZone(state.activeZone);
    updateZoneToolbar();
  } else {
    // Reset multi-label state
    state.multiLabel = {
      enabled: false,
      labelWidth: 10,
      labelHeight: 20,
      labelsAcross: 4,
      gapMm: 2,
      cloneMode: true,
    };
    state.activeZone = 0;
    state.renderer.disableMultiLabel();
    $('#zone-toolbar').classList.add('hidden');

    // Update label size dropdown
    syncLabelSizeMenu();
    applyLabelSize();
  }

  state.renderer.clearCache();
  refreshLetterHeights();
  resetHistory();
  updatePrintSize();
  updateToolbarState();
  updatePropertiesPanel();

  // Detect template fields from loaded elements
  detectTemplateFields();

  // Set current design name and update mobile display
  state.currentDesignName = name || null;
  updateMobileLabelName();

  render();
}

/**
 * Targets that own their keys: Delete/arrows/Ctrl+C etc. must not reach the
 * canvas shortcuts while one of these has focus.
 * @param {Element|null} el
 */
function isKeyboardOwningTarget(el) {
  if (!el || !el.closest) return false;
  return !!el.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="radiogroup"], [role="menu"], [role="listbox"]');
}

/** True while a modal overlay (dialog, bridge picker) is showing */
function isModalOpen() {
  const visible = (el) => {
    if (!el || el.classList.contains('hidden')) return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.pointerEvents !== 'none' && el.getClientRects().length > 0;
  };
  return [...document.querySelectorAll('body > .fixed.inset-0')].some(visible);
}

/**
 * Close the topmost dialog that app.js manages directly.
 * @returns {boolean} true if one was closed
 */
function closeTopTrackedDialog() {
  const open = (id) => $(id) && !$(id).classList.contains('hidden');
  if (open('#shortcuts-modal')) { hideShortcutsModal(); return true; }
  if (open('#save-dialog')) { hideSaveDialog(); return true; }
  if (open('#load-dialog')) { hideLoadDialog(); return true; }
  if (open('#info-dialog')) { hideInfoDialog(); return true; }
  return false;
}

/**
 * Handle keyboard shortcuts
 */
function handleKeyDown(e) {
  // Skip all shortcuts when inline text editing is active
  if (state.editingTextId) {
    return;
  }

  const mod = e.ctrlKey || e.metaKey;

  // Ctrl/Cmd + S: save (works from fields too - it's what people expect)
  if (mod && !e.shiftKey && !e.altKey && (e.key === 's' || e.key === 'S')) {
    e.preventDefault();
    if (!isModalOpen()) showSaveDialog();
    return;
  }

  // Editing shortcuts belong to the field / dialog / menu that has focus
  if (isModalOpen()) {
    // Legacy dialogs app.js tracks (ui.js closes the rest)
    if (e.key === 'Escape' && !e.defaultPrevented) closeTopTrackedDialog();
    return;
  }
  const target = e.target instanceof Element ? e.target : document.activeElement;
  if (isKeyboardOwningTarget(target)) {
    // Escape still leaves a field and deselects (unless a menu consumed it)
    if (e.key === 'Escape' && !e.defaultPrevented && !target.closest('[role="menu"]')) {
      target.blur?.();
      deselect();
    }
    return;
  }

  // Undo: Ctrl/Cmd + Z
  if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
    if (document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
      e.preventDefault();
      undo();
      return;
    }
  }

  // Redo: Ctrl/Cmd + Shift + Z or Ctrl/Cmd + Y
  if ((e.ctrlKey || e.metaKey) && (e.key === 'Z' || e.key === 'y')) {
    if (document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
      e.preventDefault();
      redo();
      return;
    }
  }

  // R: turn the label
  if (!mod && !e.altKey && !e.repeat && (e.key === 'r' || e.key === 'R')) {
    e.preventDefault();
    rotateLabel();
    return;
  }

  const selectedElements = getSelectedElements();
  const hasSelection = selectedElements.length > 0;

  // Delete key - delete all selected elements
  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (hasSelection && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
      e.preventDefault();
      saveHistory();
      const count = selectedElements.length;
      // Delete all selected elements and clear their cache
      state.selectedIds.forEach(id => {
        state.renderer.clearCache(id);
        state.elements = deleteElement(state.elements, id);
      });
      autoCloneIfEnabled();
      deselect();
      setStatus(count > 1 ? `${count} elements deleted` : 'Element deleted');
    }
  }

  // Arrow keys for nudging - move all selected elements
  if (hasSelection && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
    if (document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
      e.preventDefault();
      if (selectedElements.some((el) => el.locked)) {
        setStatus('Locked. Unlock it to move it.');
        return;
      }
      const step = stepDots(e);
      let dx = 0, dy = 0;
      switch (e.key) {
        case 'ArrowUp': dy = -step; break;
        case 'ArrowDown': dy = step; break;
        case 'ArrowLeft': dx = -step; break;
        case 'ArrowRight': dx = step; break;
      }
      saveStepHistory('nudge');
      applyChanges(new Map(selectedElements.map((el) => [el.id, { x: el.x + dx, y: el.y + dy }])));
      showReadout({ linger: 1500 });
    }
  }

  // Escape to deselect or close modals
  if (e.key === 'Escape' && !e.defaultPrevented) {
    if (!closeTopTrackedDialog()) deselect();
  }

  // Ctrl/Cmd + D to duplicate
  if ((e.ctrlKey || e.metaKey) && e.key === 'd' && hasSelection) {
    e.preventDefault();
    saveHistory();
    // Duplicate all selected elements
    const newIds = [];
    selectedElements.forEach(el => {
      state.elements = duplicateElement(state.elements, el.id);
      newIds.push(state.elements[state.elements.length - 1].id);
    });
    autoCloneIfEnabled();
    state.selectedIds = newIds;
    updateToolbarState();
    render();
    setStatus(selectedElements.length > 1 ? `${selectedElements.length} elements duplicated` : 'Element duplicated');
  }

  // Ctrl/Cmd + G to group
  if ((e.ctrlKey || e.metaKey) && e.key === 'g' && !e.shiftKey && selectedElements.length > 1) {
    e.preventDefault();
    handleGroup();
  }

  // Ctrl/Cmd + Shift + G to ungroup
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'G') {
    e.preventDefault();
    handleUngroup();
  }

  // Ctrl/Cmd + C to copy
  if ((e.ctrlKey || e.metaKey) && e.key === 'c' && hasSelection) {
    if (document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
      e.preventDefault();
      copyElements();
    }
  }

  // Ctrl/Cmd + V to paste — try clipboard image first, fall back to element paste
  if ((e.ctrlKey || e.metaKey) && e.key === 'v' && clipboardReadIsPermissionBased) {
    if (document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
      e.preventDefault();
      handlePaste();
    }
  }

  // ? to show keyboard shortcuts
  if (e.key === '?' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
    showShortcutsModal();
  }
}

const ALIGN_LABELS = {
  left: 'left', right: 'right', hcenter: 'horizontal centers',
  top: 'top', bottom: 'bottom', vcenter: 'vertical centers',
};

/**
 * Align the selection.
 * One element (or one group) aligns to its label - or its zone on a
 * multi-label roll. Several align to the selection's bounding box.
 * Groups always move as a unit, and rotated elements use their visual bounds.
 * @param {'left'|'hcenter'|'right'|'top'|'vcenter'|'bottom'} dir
 */
function alignSelection(dir) {
  const selected = getSelectedElements();
  if (!selected.length || !ALIGN_LABELS[dir]) return;

  const units = new Map();
  for (const el of selected) {
    const key = el.groupId || el.id;
    if (!units.has(key)) units.set(key, []);
    units.get(key).push(el);
  }
  const unitBounds = [...units.values()].map(els => ({ els, b: getMultiElementBounds(els) }));

  let ref;
  const toLabel = unitBounds.length === 1;
  if (toLabel) {
    // Element coordinates are zone-relative in multi-label mode
    const zone = state.multiLabel.enabled ? state.renderer.multiLabel.zones[selected[0].zone || 0] : null;
    const dims = state.renderer.getDimensions();
    const { width, height } = zone || dims;
    // Keep the safe margin, unless the label is too small to have one
    const margin = Math.min(marginDots(), width / 2, height / 2);
    ref = { x: margin, y: margin, width: width - 2 * margin, height: height - 2 * margin };
  } else {
    ref = getMultiElementBounds(selected);
  }

  if (selected.every((el) => el.locked)) {
    setStatus('Locked. Unlock it to move it.');
    return;
  }

  const moves = [];
  for (const { els, b } of unitBounds) {
    if (els.some((el) => el.locked)) continue;
    let dx = 0, dy = 0;
    switch (dir) {
      case 'left': dx = ref.x - b.x; break;
      case 'right': dx = ref.x + ref.width - (b.x + b.width); break;
      case 'hcenter': dx = ref.x + ref.width / 2 - (b.x + b.width / 2); break;
      case 'top': dy = ref.y - b.y; break;
      case 'bottom': dy = ref.y + ref.height - (b.y + b.height); break;
      case 'vcenter': dy = ref.y + ref.height / 2 - (b.y + b.height / 2); break;
    }
    dx = Math.round(dx);
    dy = Math.round(dy);
    if (dx || dy) moves.push({ ids: els.map(e => e.id), dx, dy });
  }

  if (!moves.length) {
    setStatus(`Already aligned ${ALIGN_LABELS[dir]}`);
    return;
  }

  saveHistory();
  for (const { ids, dx, dy } of moves) {
    state.elements = moveElements(state.elements, ids, dx, dy);
  }
  autoCloneIfEnabled();
  updatePropertiesPanel();
  render();
  setStatus(`Aligned ${ALIGN_LABELS[dir]}${toLabel ? ' to label' : ''}`);
}

/**
 * Group selected elements
 */
function handleGroup() {
  const selectedElements = getSelectedElements();
  if (selectedElements.length < 2) {
    showToast('Select at least 2 elements to group', 'warning');
    return;
  }

  // Check if any are already grouped
  if (selectedElements.some(e => e.groupId)) {
    showToast('Cannot group elements that are already grouped', 'warning');
    return;
  }

  saveHistory();
  const result = groupElements(state.elements, state.selectedIds);
  state.elements = result.elements;
  render();
  updateToolbarState();
  showToast('Elements grouped', 'success');
}

/**
 * Ungroup selected elements
 */
function handleUngroup() {
  const selectedElements = getSelectedElements();
  const groupIds = new Set(selectedElements.map(e => e.groupId).filter(Boolean));

  if (groupIds.size === 0) {
    showToast('No groups to ungroup', 'warning');
    return;
  }

  saveHistory();
  // Ungroup all selected groups
  groupIds.forEach(groupId => {
    state.elements = ungroupElements(state.elements, groupId);
  });

  render();
  updateToolbarState();
  showToast('Elements ungrouped', 'success');
}

/**
 * Copy selected elements to clipboard
 */
function copyElements() {
  const selectedElements = getSelectedElements();
  if (selectedElements.length === 0) return;

  // Deep clone the elements
  state.clipboard = JSON.parse(JSON.stringify(selectedElements));
  showToast(`${selectedElements.length} element${selectedElements.length > 1 ? 's' : ''} copied`, 'success');
}

// Chromium gates navigator.clipboard.read() behind a 'clipboard-read' permission.
// Firefox and Safari instead show a per-call "Paste" prompt (the promise stays
// pending until it is clicked), so there Ctrl+V is handled through the native
// paste event instead - see handlePasteEvent().
let clipboardReadIsPermissionBased = false;
navigator.permissions?.query({ name: 'clipboard-read' })
  .then(() => { clipboardReadIsPermissionBased = true; })
  .catch(() => { /* permission name unsupported: Firefox/Safari */ });

/**
 * Native paste event (Firefox/Safari): paste a clipboard image, else copied elements
 */
function handlePasteEvent(e) {
  if (clipboardReadIsPermissionBased || state.editingTextId) return;
  const target = e.target;
  if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
  e.preventDefault();
  const image = Array.from(e.clipboardData?.files || []).find(f => f.type.startsWith('image/'));
  if (image) addImageElement(image);
  else pasteElements();
}

/**
 * Handle paste — try reading image from system clipboard, fall back to element paste
 */
async function handlePaste() {
  if (navigator.clipboard?.read) {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imageType = item.types.find(t => t.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const file = new File([blob], 'pasted-image.png', { type: imageType });
          addImageElement(file);
          return;
        }
      }
    } catch (err) {
      // Clipboard API not available or permission denied
    }
  }
  pasteElements();
}

/**
 * Paste elements from clipboard
 */
function pasteElements() {
  if (state.clipboard.length === 0) {
    showToast('Nothing to paste', 'warning');
    return;
  }

  saveHistory();

  // Offset pasted elements by 10px and set to active zone
  const newElements = state.clipboard.map(el => {
    const clone = JSON.parse(JSON.stringify(el));
    clone.id = 'el_' + Date.now().toString(36) + Math.random().toString(36).substr(2, 9);
    clone.x += 10;
    clone.y += 10;
    clone.zone = state.activeZone; // Paste to active zone
    // Clear group id on paste
    delete clone.groupId;
    return clone;
  });

  state.elements.push(...newElements);
  autoCloneIfEnabled();
  state.selectedIds = newElements.map(el => el.id);

  render();
  updatePropertiesPanel();
  updateToolbarState();
  showToast(`${newElements.length} element${newElements.length > 1 ? 's' : ''} pasted`, 'success');
}

/**
 * Show keyboard shortcuts modal
 */
function showShortcutsModal() {
  $('#shortcuts-modal').classList.remove('hidden');
}

/**
 * Hide keyboard shortcuts modal
 */
function hideShortcutsModal() {
  $('#shortcuts-modal').classList.add('hidden');
}

/**
 * Disable options in a connection-type <select> whose underlying transport
 * (Web Bluetooth / WebUSB) isn't exposed by this browser.
 * @param {HTMLSelectElement|null} selectEl
 */
function disableUnsupportedConnOptions(selectEl) {
  if (!selectEl) return;
  const hasBluetooth = bluetoothRoute() !== null;
  const hasUsb = 'usb' in navigator;
  for (const opt of selectEl.options) {
    if (opt.value === 'ble') {
      opt.disabled = !hasBluetooth;
      opt.title = hasBluetooth ? '' : 'Bluetooth printing isn\'t supported in this browser';
    } else if (opt.value === 'usb' && !hasUsb) {
      opt.disabled = true;
      opt.title = 'USB printing isn\'t supported in this browser';
    }
  }
}

/**
 * How this browser reaches a Bluetooth printer:
 * - 'native': Web Bluetooth (Chrome, Edge)
 * - 'bridge': the optional local Phomymo bridge, when it's running
 * - 'serial': the printer's Bluetooth serial port (Firefox 151+)
 * - null: it can't
 */
function bluetoothRoute() {
  if (hasNativeBluetooth()) return 'native';
  if (BLETransport.usesBridge()) return 'bridge';
  if (SerialTransport.isAvailable()) return 'serial';
  return null;
}

/**
 * Whether to look for the optional bridge. Browsers with Web Serial don't need
 * it, so there it's only used when the page itself is opened from the bridge.
 */
function shouldProbeBridge() {
  if (hasNativeBluetooth() || !window.isSecureContext) return false;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  return local || !SerialTransport.isAvailable();
}

/** Work out what can print here and update the connection options to match */
function refreshPrintSupport() {
  state.canPrint = window.isSecureContext && (bluetoothRoute() !== null || 'usb' in navigator);
  disableUnsupportedConnOptions($('#conn-type'));
  disableUnsupportedConnOptions($('#mobile-conn-type'));
}

/**
 * Check browser compatibility on load. A browser that can't print gets one
 * short notice on the first visit; after that, only when Connect is pressed.
 */
async function checkCompatibility() {
  refreshPrintSupport();
  if (shouldProbeBridge()) {
    await detectBluetoothBridge();
    refreshPrintSupport();
  }
  if (!state.canPrint && !safeStorageGet(STORAGE_COMPAT_SEEN)) showCompatibilityDialog();
}

/** Say which browsers can print, and what still works in this one */
function showCompatibilityDialog() {
  $('#compat-text').textContent = window.isSecureContext
    ? 'To print, use Firefox 151 or newer, Chrome or Edge on a computer, or Chrome on Android.'
    : 'Printing only works when this page is opened over HTTPS.';
  openModal('#compat-dialog', ['#compat-close'], () => {
    safeStorageSet(STORAGE_COMPAT_SEEN, 'true');
  });
}

/**
 * Explain the browser's serial port list before it opens.
 * @returns {Promise<boolean>} true to go on and choose a port
 */
function showSerialGuide() {
  return new Promise((resolve) => {
    openModal('#serial-guide', ['#serial-guide-continue', '#serial-guide-cancel'],
      (button) => resolve(button === '#serial-guide-continue'));
  });
}

/** While the browser's port list is open: which entry is the printer */
function showPortHint(open) {
  $('#port-hint').classList.toggle('hidden', !open);
}

/** The chosen port isn't a printer: let the user pick another one */
function showWrongPortDialog() {
  openModal('#wrong-port', ['#wrong-port-again', '#wrong-port-use', '#wrong-port-cancel'], (button) => {
    if (button === '#wrong-port-again') handleConnect({ choosePort: true });
    if (button === '#wrong-port-use') handleConnect({ useSilent: true });
  });
}

/** Port names and the tip for a shorter list only hold on Windows */
function initPortHelp() {
  const windows = /Windows/i.test(navigator.userAgent);
  $$('[data-port-help]').forEach((el) => el.classList.toggle('hidden', (el.dataset.portHelp === 'windows') !== windows));
}

/**
 * Show a dialog until one of its buttons, Escape or the backdrop closes it.
 * @param {string} selector - The overlay
 * @param {string[]} buttons - Buttons that close it
 * @param {(button: string|null) => void} onClose - Gets the button used, or null when dismissed
 */
function openModal(selector, buttons, onClose) {
  const overlay = $(selector);
  if (!overlay.classList.contains('hidden')) return;
  const listeners = new AbortController();
  const close = (button) => {
    listeners.abort();
    overlay.classList.add('hidden');
    onClose(button);
  };
  for (const button of buttons) {
    $(button).addEventListener('click', () => close(button), { signal: listeners.signal });
  }
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(null); }, { signal: listeners.signal });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    close(null);
  }, { signal: listeners.signal, capture: true });
  overlay.classList.remove('hidden');
}

// =============================================================================
// MOBILE UI FUNCTIONS
// =============================================================================

/**
 * Check if viewport is mobile (< 768px)
 */
const MOBILE_QUERY = '(max-width: 767px), (pointer: coarse) and (max-height: 500px)';

/** Mobile layout: narrow screens, and phones in landscape */
function isMobileViewport() {
  return window.matchMedia(MOBILE_QUERY).matches;
}

/**
 * Handle viewport changes (resize, orientation)
 */
function handleViewportChange() {
  const wasMobile = state.mobile.isMobile;
  state.mobile.isMobile = isMobileViewport();

  if (wasMobile !== state.mobile.isMobile) {
    // Close mobile props panel when switching modes
    closeMobileProps();
    updateMobileUI();
    requestAnimationFrame(() => fitLabelToStage());
  }
}

/**
 * Initialize mobile UI event handlers
 */
function initMobileUI() {
  // Menu toggle
  $('#mobile-menu-btn')?.addEventListener('click', openMobileMenu);
  $('#mobile-menu-close')?.addEventListener('click', closeMobileMenu);
  $('#mobile-menu-backdrop')?.addEventListener('click', closeMobileMenu);

  // Mobile menu actions
  $('#mobile-save-btn')?.addEventListener('click', () => {
    closeMobileMenu();
    showSaveDialog();
  });
  $('#mobile-load-btn')?.addEventListener('click', () => {
    closeMobileMenu();
    showLoadDialog();
  });
  $('#mobile-export-json-btn')?.addEventListener('click', () => {
    closeMobileMenu();
    handleExport();
  });
  $('#mobile-export-pdf-btn')?.addEventListener('click', () => {
    closeMobileMenu();
    handleExportPDF();
  });
  $('#mobile-export-png-btn')?.addEventListener('click', () => {
    closeMobileMenu();
    handleExportPNG();
  });
  $('#mobile-undo-btn')?.addEventListener('click', () => undo());
  $('#mobile-redo-btn')?.addEventListener('click', () => redo());
  $('#mobile-print-settings-btn')?.addEventListener('click', () => {
    closeMobileMenu();
    $('#print-settings-dialog')?.classList.remove('hidden');
    $('#print-settings-dialog')?.classList.add('flex');
  });
  $('#mobile-info-btn')?.addEventListener('click', () => {
    closeMobileMenu();
    showInfoDialog();
  });
  $('#mobile-print-btn')?.addEventListener('click', handlePrint);

  // Mobile dither preview toggle
  $('#mobile-dither-preview-btn')?.addEventListener('click', () => setPrintPreview(!state.ditherPreview));

  // Mobile template buttons
  $('#mobile-template-manage')?.addEventListener('click', () => {
    closeMobileMenu();
    showTemplateDataDialog();
  });
  $('#mobile-template-preview')?.addEventListener('click', () => {
    closeMobileMenu();
    showPreviewDialog();
  });
  $('#mobile-template-print')?.addEventListener('click', () => {
    closeMobileMenu();
    handleBatchPrint();
  });

  // Sync mobile label size selector with desktop
  const mobileLabelSize = $('#mobile-label-size');
  const desktopLabelSize = $('#label-size');
  if (mobileLabelSize && desktopLabelSize) {
    mobileLabelSize.value = desktopLabelSize.value;
    mobileLabelSize.addEventListener('change', (e) => {
      const value = e.target.value;
      desktopLabelSize.value = value;

      // Show/hide mobile custom size inputs
      const mobileCustomSize = $('#mobile-custom-size');
      if (value === 'custom') {
        mobileCustomSize?.classList.remove('hidden');
        handleLabelSizeChange();
        // Sync values from desktop
        $('#mobile-custom-width').value = $('#custom-width').value || '';
        $('#mobile-custom-height').value = $('#custom-height').value || '';
        $('#mobile-custom-round').checked = $('#custom-round').checked || false;
        if ($('#mobile-custom-continuous')) {
          $('#mobile-custom-continuous').checked = $('#custom-continuous')?.checked || false;
        }
        updateMobileCustomSizeVisibility();
      } else {
        mobileCustomSize?.classList.add('hidden');
        handleLabelSizeChange();
        if (value !== 'multi-label') {
          closeMobileMenu();
        }
      }
    });
  }

  // Mobile custom size input handlers
  const mobileCustomWidth = $('#mobile-custom-width');
  const mobileCustomHeight = $('#mobile-custom-height');
  const mobileCustomRound = $('#mobile-custom-round');

  function updateMobileCustomSizeVisibility() {
    const isRound = $('#mobile-custom-round')?.checked;
    const heightInput = $('#mobile-custom-height');
    if (isRound) {
      heightInput?.classList.add('hidden');
      heightInput.previousElementSibling?.classList.add('hidden'); // hide 'x'
    } else {
      heightInput?.classList.remove('hidden');
      heightInput.previousElementSibling?.classList.remove('hidden');
    }
  }

  function syncMobileCustomToDesktop() {
    const w = $('#mobile-custom-width')?.value;
    const h = $('#mobile-custom-height')?.value;
    const isRound = $('#mobile-custom-round')?.checked;
    const isContinuous = !!$('#mobile-custom-continuous')?.checked;

    // Sync to desktop inputs
    if ($('#custom-width')) $('#custom-width').value = w;
    if ($('#custom-height')) $('#custom-height').value = isRound ? w : h;
    if ($('#custom-round')) $('#custom-round').checked = isRound;
    if ($('#custom-continuous')) $('#custom-continuous').checked = isContinuous;

    // Trigger the desktop handler
    handleCustomSizeChange();
  }

  // Helper to reset iOS zoom after input blur
  function resetMobileZoom() {
    // Force viewport reset by temporarily scrolling
    window.scrollTo(0, 0);
    // Also blur any active element to ensure keyboard dismisses
    if (document.activeElement && document.activeElement.blur) {
      document.activeElement.blur();
    }
  }

  mobileCustomWidth?.addEventListener('change', syncMobileCustomToDesktop);
  mobileCustomHeight?.addEventListener('change', syncMobileCustomToDesktop);
  mobileCustomWidth?.addEventListener('blur', resetMobileZoom);
  mobileCustomHeight?.addEventListener('blur', resetMobileZoom);
  mobileCustomRound?.addEventListener('change', () => {
    updateMobileCustomSizeVisibility();
    // If round is checked, sync width to height
    if ($('#mobile-custom-round')?.checked) {
      $('#mobile-custom-height').value = $('#mobile-custom-width').value;
    }
    syncMobileCustomToDesktop();
  });
  $('#mobile-custom-continuous')?.addEventListener('change', syncMobileCustomToDesktop);

  // Sync mobile connection type
  const mobileConnType = $('#mobile-conn-type');
  const desktopConnType = $('#conn-type');
  if (mobileConnType && desktopConnType) {
    disableUnsupportedConnOptions(mobileConnType);
    mobileConnType.value = desktopConnType.value;
    mobileConnType.addEventListener('change', (e) => {
      desktopConnType.value = e.target.value;
      state.connectionType = e.target.value;
    });
  }

  // Mobile connect button
  $('#mobile-connect-btn')?.addEventListener('click', (e) => {
    closeMobileMenu();
    handleConnect(e);
  });

  // Mobile disconnect button
  $('#mobile-disconnect-btn')?.addEventListener('click', async () => {
    closeMobileMenu();
    await disconnectPrinter();
  });

  // Fixed toolbar - add element buttons
  $('#mobile-add-text')?.addEventListener('click', () => addTextElement());
  $('#mobile-add-image')?.addEventListener('click', () => $('#image-file-input').click());
  $('#mobile-add-rect')?.addEventListener('click', () => addShapeElement('rectangle'));
  $('#mobile-add-ellipse')?.addEventListener('click', () => addShapeElement('ellipse'));
  $('#mobile-add-line')?.addEventListener('click', () => addShapeElement('line'));
  $('#mobile-add-barcode')?.addEventListener('click', () => addBarcodeElement());
  $('#mobile-add-qr')?.addEventListener('click', () => addQRElement());

  // Edit button - open properties panel
  $('#mobile-edit-btn')?.addEventListener('click', openMobileProps);
  $('#mobile-props-close')?.addEventListener('click', closeMobileProps);

  // Selection actions
  $('#mobile-duplicate-btn')?.addEventListener('click', () => {
    const selected = getSelected();
    if (selected) {
      saveHistory();
      state.elements = duplicateElement(state.elements, selected.id);
      autoCloneIfEnabled();
      selectElement(state.elements[state.elements.length - 1].id);
      setStatus('Element duplicated');
    }
  });

  $('#mobile-delete-btn')?.addEventListener('click', () => {
    if (state.selectedIds.length > 0) {
      saveHistory();
      state.selectedIds.forEach(id => {
        state.renderer.clearCache(id);
        state.elements = deleteElement(state.elements, id);
      });
      autoCloneIfEnabled();
      deselect();
      setStatus('Element deleted');
    }
  });

  $('#mobile-raise-btn')?.addEventListener('click', () => {
    const selected = getSelected();
    if (selected) {
      saveHistory();
      state.elements = bringToFront(state.elements, selected.id);
      render();
      setStatus('Element raised');
    }
  });

  $('#mobile-lower-btn')?.addEventListener('click', () => {
    const selected = getSelected();
    if (selected) {
      saveHistory();
      state.elements = sendToBack(state.elements, selected.id);
      render();
      setStatus('Element lowered');
    }
  });

  // Viewport change listener
  window.matchMedia(MOBILE_QUERY).addEventListener('change', handleViewportChange);
  handleViewportChange(); // Initial check
}

/**
 * Open mobile menu
 */
function openMobileMenu() {
  const overlay = $('#mobile-menu-overlay');
  const panel = $('#mobile-menu-panel');
  if (!overlay || !panel) return;

  overlay.classList.remove('mobile-hidden');
  requestAnimationFrame(() => {
    panel.classList.add('menu-open');
  });
  state.mobile.menuOpen = true;
  $('#mobile-menu-btn')?.setAttribute('aria-expanded', 'true');
}

/**
 * Close mobile menu
 */
function closeMobileMenu() {
  const overlay = $('#mobile-menu-overlay');
  const panel = $('#mobile-menu-panel');
  if (!overlay || !panel) return;

  panel.classList.remove('menu-open');
  setTimeout(() => overlay.classList.add('mobile-hidden'), 300);
  state.mobile.menuOpen = false;
  $('#mobile-menu-btn')?.setAttribute('aria-expanded', 'false');
}

/**
 * Open mobile properties panel
 */
function openMobileProps() {
  const panel = $('#mobile-props-panel');
  if (!panel) return;

  populateMobileProps();
  panel.classList.add('props-open');
  state.mobile.propsOpen = true;
}

/**
 * Close mobile properties panel
 */
function closeMobileProps() {
  const panel = $('#mobile-props-panel');
  if (!panel) return;

  panel.classList.remove('props-open');
  state.mobile.propsOpen = false;
}

/** A mm field with − and + buttons for the phone sheet */
function mobileStepper(key, label, step = 0.5) {
  const button = (by, sign, word) =>
    `<button type="button" data-mm-step="${by * DOTS_PER_MM}" data-mm-for="${key}" aria-label="${label}: ${word}">${sign}</button>`;
  return `
    <div class="flex-1 min-w-0">
      <div class="prop-label">${label}</div>
      <div class="mm-stepper">
        ${button(-step, '−', 'less')}
        <input type="text" inputmode="decimal" autocomplete="off" data-mm="${key}" aria-label="${label} in mm">
        ${button(step, '+', 'more')}
      </div>
    </div>`;
}

/** Size, edge distances and lock for the phone sheet. Null for several elements. */
function mobileSizeSection(selected) {
  const row = (...fields) => `<div class="prop-group"><div class="prop-row">${fields.join('')}</div></div>`;
  return `
    <div class="mobile-sizes">
      <div class="flex items-center justify-between mb-3">
        <div class="section-title">Size and distance to edges, in mm</div>
        <button type="button" class="btn btn-outline" data-lock-toggle aria-pressed="false">
          <svg class="w-4 h-4" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
          <span class="btn-label">Lock</span>
        </button>
      </div>
      ${row(mobileStepper('width', 'Width'), mobileStepper('height', 'Height'))}
      <div class="flex flex-wrap gap-2 mb-3">
        <button type="button" class="btn btn-outline hidden" data-maximize="label">Fill label</button>
        <button type="button" class="btn btn-outline hidden" data-maximize="box">Biggest text for box</button>
      </div>
      ${row(mobileStepper('left', 'Left'), mobileStepper('right', 'Right'))}
      ${row(mobileStepper('top', 'Top'), mobileStepper('bottom', 'Bottom'))}
      ${selected ? '' : row(mobileStepper('gapX', 'Gap across'), mobileStepper('gapY', 'Gap down'))}
      <div data-size-notes></div>
      ${selected ? `
      <div class="prop-group">
        <label for="mobile-prop-rotation" class="prop-label block">Rotation, in degrees</label>
        <input type="number" id="mobile-prop-rotation" class="prop-input" value="${Math.round(selected.rotation || 0)}" min="0" max="360">
      </div>` : ''}
    </div>`;
}

/**
 * Populate mobile properties panel based on selected element
 */
function populateMobileProps() {
  const content = $('#mobile-props-content');
  const title = $('#mobile-props-title');
  if (!content || !title) return;

  const selected = getSelected();
  if (!selected) {
    const several = state.selectedIds.length > 1;
    content.innerHTML = several
      ? `<div class="space-y-4">${mobileSizeSection(null)}</div>`
      : '<p class="text-gray-500 text-center py-4">No element selected</p>';
    title.textContent = several ? `${state.selectedIds.length} elements` : 'Properties';
    syncSizePanel();
    return;
  }

  // Set title based on element type
  const typeNames = {
    text: 'Text',
    image: 'Image',
    shape: selected.shapeType ? selected.shapeType.charAt(0).toUpperCase() + selected.shapeType.slice(1) : 'Shape',
    barcode: 'Barcode',
    qr: 'QR Code',
  };
  title.textContent = typeNames[selected.type] || 'Properties';

  // Generate properties form
  let html = '<div class="space-y-4">';

  // Helper to generate field dropdown HTML
  const fieldDropdownHtml = (inputId) => {
    const existingFields = state.templateFields || [];
    const fieldOptions = existingFields.map(f =>
      `<button class="w-full px-3 py-2 text-left text-sm hover:bg-purple-50 active:bg-purple-100" data-insert-field="${f}" data-target="${inputId}">{{${escapeHtml(f)}}}</button>`
    ).join('');
    return `
      <div class="mobile-field-dropdown hidden absolute right-0 top-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg z-[80] min-w-[160px] overflow-hidden">
        ${fieldOptions}
        <div class="border-t border-gray-100 p-2">
          <input type="text" class="mobile-new-field-input w-full px-2 py-1.5 text-base border border-gray-200 rounded" placeholder="New field name..." data-target="${inputId}">
        </div>
      </div>
    `;
  };

  // Type-specific properties FIRST (content is most important on mobile)
  if (selected.type === 'text') {
    const fontFamily = selected.fontFamily || 'Inter, sans-serif';
    const vAlign = selected.verticalAlign || 'middle';
    const textColor = selected.color || 'black';
    const bgColor = selected.background || 'transparent';
    html += `
      <div class="prop-group">
        <div class="flex items-center justify-between mb-1">
          <div class="prop-label mb-0">Text Content</div>
          <div class="relative">
            <button class="mobile-field-btn text-xs text-purple-600 font-medium flex items-center gap-0.5 px-2 py-1 rounded hover:bg-purple-50 active:bg-purple-100">
              <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
              {{Field}}
            </button>
            ${fieldDropdownHtml('mobile-prop-text')}
          </div>
        </div>
        <textarea id="mobile-prop-text" class="prop-input" rows="2">${escapeHtml(selected.text || '')}</textarea>
      </div>
      <div class="prop-group">
        <div class="prop-row">
          <div class="flex-1">
            <div class="prop-label">Font</div>
            <select id="mobile-prop-fontFamily" class="prop-input">
              <optgroup label="Sans-Serif">
                <option value="Inter, sans-serif" ${fontFamily === 'Inter, sans-serif' ? 'selected' : ''}>Inter</option>
                <option value="Roboto, sans-serif" ${fontFamily === 'Roboto, sans-serif' ? 'selected' : ''}>Roboto</option>
                <option value="Open Sans, sans-serif" ${fontFamily === 'Open Sans, sans-serif' ? 'selected' : ''}>Open Sans</option>
                <option value="Arial, sans-serif" ${fontFamily === 'Arial, sans-serif' ? 'selected' : ''}>Arial</option>
              </optgroup>
              <optgroup label="Serif">
                <option value="Georgia, serif" ${fontFamily === 'Georgia, serif' ? 'selected' : ''}>Georgia</option>
                <option value="Times New Roman, serif" ${fontFamily === 'Times New Roman, serif' ? 'selected' : ''}>Times New Roman</option>
              </optgroup>
              <optgroup label="Monospace">
                <option value="Roboto Mono, monospace" ${fontFamily === 'Roboto Mono, monospace' ? 'selected' : ''}>Roboto Mono</option>
                <option value="Courier New, monospace" ${fontFamily === 'Courier New, monospace' ? 'selected' : ''}>Courier New</option>
              </optgroup>
              ${state.localFonts.length > 0 ? `
              <optgroup label="System Fonts">
                ${state.localFonts.map(f => `<option value="${f.family}" ${fontFamily === f.family ? 'selected' : ''}>${f.family}</option>`).join('')}
              </optgroup>
              ` : ''}
            </select>
            ${!state.localFontsEnabled && isLocalFontAccessAvailable() ? `
            <button id="mobile-add-system-fonts-btn" class="w-full mt-1 py-1 text-xs text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded">+ Add System Fonts</button>
            ` : ''}
          </div>
        </div>
      </div>
      <div class="prop-group">
        <div class="prop-row">${mobileStepper('letter', 'Letter height, mm')}</div>
      </div>
      <div class="prop-group">
        <div class="prop-label">Horizontal Align</div>
        <div class="flex gap-2">
          <button class="flex-1 py-2.5 border rounded ${(selected.align || 'left') === 'left' ? 'bg-blue-100 border-blue-400' : 'border-gray-300 bg-gray-50'}" data-align="left">Left</button>
          <button class="flex-1 py-2.5 border rounded ${selected.align === 'center' ? 'bg-blue-100 border-blue-400' : 'border-gray-300 bg-gray-50'}" data-align="center">Center</button>
          <button class="flex-1 py-2.5 border rounded ${selected.align === 'right' ? 'bg-blue-100 border-blue-400' : 'border-gray-300 bg-gray-50'}" data-align="right">Right</button>
        </div>
      </div>
      <div class="prop-group">
        <div class="prop-label">Vertical Align</div>
        <div class="flex gap-2">
          <button class="flex-1 py-2.5 border rounded ${vAlign === 'top' ? 'bg-blue-100 border-blue-400' : 'border-gray-300 bg-gray-50'}" data-valign="top">Top</button>
          <button class="flex-1 py-2.5 border rounded ${vAlign === 'middle' ? 'bg-blue-100 border-blue-400' : 'border-gray-300 bg-gray-50'}" data-valign="middle">Middle</button>
          <button class="flex-1 py-2.5 border rounded ${vAlign === 'bottom' ? 'bg-blue-100 border-blue-400' : 'border-gray-300 bg-gray-50'}" data-valign="bottom">Bottom</button>
        </div>
      </div>
      <div class="prop-group">
        <div class="prop-label">Style</div>
        <div class="flex gap-2">
          <button id="mobile-prop-bold" class="flex-1 py-2.5 border rounded font-bold ${selected.fontWeight === 'bold' ? 'bg-blue-100 border-blue-400' : 'border-gray-300 bg-gray-50'}">B</button>
          <button id="mobile-prop-italic" class="flex-1 py-2.5 border rounded italic ${selected.fontStyle === 'italic' ? 'bg-blue-100 border-blue-400' : 'border-gray-300 bg-gray-50'}">I</button>
          <button id="mobile-prop-underline" class="flex-1 py-2.5 border rounded underline ${selected.textDecoration === 'underline' ? 'bg-blue-100 border-blue-400' : 'border-gray-300 bg-gray-50'}">U</button>
        </div>
      </div>
      <div class="prop-group">
        <div class="prop-row">
          <div class="flex-1">
            <div class="prop-label">Text Color</div>
            <div class="flex gap-2">
              <button class="flex-1 py-2.5 border rounded flex items-center justify-center gap-1 ${textColor === 'black' ? 'bg-blue-100 border-blue-400' : 'border-gray-300 bg-gray-50'}" data-color="black">
                <span class="w-4 h-4 bg-black rounded"></span> Black
              </button>
              <button class="flex-1 py-2.5 border rounded flex items-center justify-center gap-1 ${textColor === 'white' ? 'bg-blue-100 border-blue-400' : 'border-gray-300 bg-gray-50'}" data-color="white">
                <span class="w-4 h-4 bg-white border border-gray-300 rounded"></span> White
              </button>
            </div>
          </div>
        </div>
      </div>
      <div class="prop-group">
        <div class="prop-label">Background</div>
        <div class="flex gap-2">
          <button class="flex-1 py-2.5 border rounded text-sm ${bgColor === 'transparent' ? 'bg-blue-100 border-blue-400' : 'border-gray-300 bg-gray-50'}" data-bg="transparent">None</button>
          <button class="flex-1 py-2.5 border rounded flex items-center justify-center gap-1 ${bgColor === 'black' ? 'bg-blue-100 border-blue-400' : 'border-gray-300 bg-gray-50'}" data-bg="black">
            <span class="w-4 h-4 bg-black rounded"></span>
          </button>
          <button class="flex-1 py-2.5 border rounded flex items-center justify-center gap-1 ${bgColor === 'white' ? 'bg-blue-100 border-blue-400' : 'border-gray-300 bg-gray-50'}" data-bg="white">
            <span class="w-4 h-4 bg-white border border-gray-300 rounded"></span>
          </button>
        </div>
      </div>
      <div class="prop-group">
        <div class="prop-label">Text Options</div>
        <div class="flex flex-wrap gap-x-4 gap-y-2">
          <label class="flex items-center gap-2">
            <input type="checkbox" id="mobile-prop-noWrap" class="w-5 h-5" ${selected.noWrap ? 'checked' : ''}>
            <span class="text-sm">No wrap</span>
          </label>
          <label class="flex items-center gap-2">
            <input type="checkbox" id="mobile-prop-clipOverflow" class="w-5 h-5" ${selected.clipOverflow ? 'checked' : ''}>
            <span class="text-sm">Clip</span>
          </label>
          <label class="flex items-center gap-2">
            <input type="checkbox" id="mobile-prop-autoScale" class="w-5 h-5" ${selected.autoScale ? 'checked' : ''}>
            <span class="text-sm">Auto-fit</span>
          </label>
        </div>
      </div>
    `;
  } else if (selected.type === 'barcode') {
    html += `
      <div class="prop-group">
        <div class="flex items-center justify-between mb-1">
          <div class="prop-label mb-0">Barcode Value</div>
          <div class="relative">
            <button class="mobile-field-btn text-xs text-purple-600 font-medium flex items-center gap-0.5 px-2 py-1 rounded hover:bg-purple-50 active:bg-purple-100">
              <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
              {{Field}}
            </button>
            ${fieldDropdownHtml('mobile-prop-value')}
          </div>
        </div>
        <input type="text" id="mobile-prop-value" class="prop-input" value="${escapeHtml(selected.value || selected.barcodeData || '')}">
      </div>
      <div class="prop-group">
        <div class="prop-label">Format</div>
        <select id="mobile-prop-format" class="prop-input">
          <option value="CODE128" ${(selected.format || selected.barcodeFormat) === 'CODE128' ? 'selected' : ''}>Code 128</option>
          <option value="EAN13" ${(selected.format || selected.barcodeFormat) === 'EAN13' ? 'selected' : ''}>EAN-13</option>
          <option value="UPC" ${(selected.format || selected.barcodeFormat) === 'UPC' ? 'selected' : ''}>UPC</option>
          <option value="CODE39" ${(selected.format || selected.barcodeFormat) === 'CODE39' ? 'selected' : ''}>Code 39</option>
        </select>
      </div>
      <div class="prop-group">
        <label class="flex items-center gap-2 py-1">
          <input type="checkbox" id="mobile-prop-showText" class="w-5 h-5" ${selected.showText !== false ? 'checked' : ''}>
          <span class="text-sm">Show text below barcode</span>
        </label>
      </div>
      <div class="prop-group ${selected.showText === false ? 'hidden' : ''}" id="mobile-barcode-text-options">
        <div class="prop-label">Text Style</div>
        <div class="flex items-center gap-3">
          ${mobileStepper('codeText', 'Letter height, mm', 0.25)}
          <label class="flex items-center gap-2">
            <input type="checkbox" id="mobile-prop-textBold" class="w-5 h-5" ${selected.textBold ? 'checked' : ''}>
            <span class="text-sm font-bold">B</span>
          </label>
        </div>
      </div>
    `;
  } else if (selected.type === 'qr') {
    const qrContent = getQRContent(selected);
    const qrTypeDef = getContentType(qrContent.type);
    const qrOpts = normalizeQROptions(selected.qrOptions);
    // Main fields only (plus selects/checkboxes that change the payload format);
    // values are filled in by wireUpMobilePropHandlers to avoid HTML escaping issues
    const qrFieldsHtml = qrContent.type === 'text' ? '' : qrTypeDef.fields
      .filter(def => def.main || def.kind === 'select' || def.kind === 'checkbox')
      .map(def => {
        if (def.kind === 'checkbox') {
          return `<div class="prop-group"><label class="flex items-center gap-2 py-1">
            <input type="checkbox" class="w-5 h-5" data-mobile-qr-field="${def.key}">
            <span class="text-sm">${escapeHtml(def.label)}</span></label></div>`;
        }
        if (def.kind === 'select') {
          return `<div class="prop-group"><div class="prop-label">${escapeHtml(def.label)}</div>
            <select class="prop-input" data-mobile-qr-field="${def.key}">
              ${def.options.map(([v, l]) => `<option value="${escapeHtml(v)}">${escapeHtml(l)}</option>`).join('')}
            </select></div>`;
        }
        const inputType = def.kind === 'email' ? 'email' : def.kind === 'tel' ? 'tel' : 'text';
        const tag = def.kind === 'textarea'
          ? `<textarea class="prop-input" rows="2" data-mobile-qr-field="${def.key}"></textarea>`
          : `<input type="${inputType}" class="prop-input" autocomplete="off" data-mobile-qr-field="${def.key}"${def.placeholder ? ` placeholder="${escapeHtml(def.placeholder)}"` : ''}>`;
        return `<div class="prop-group"><div class="prop-label">${escapeHtml(def.label)}</div>${tag}</div>`;
      }).join('');
    html += `
      <div class="prop-group">
        <div class="prop-label">Content Type</div>
        <select id="mobile-qr-type" class="prop-input">
          ${QR_CONTENT_TYPES.map(t => `<option value="${t.id}" ${t.id === qrContent.type ? 'selected' : ''}>${escapeHtml(t.label)}</option>`).join('')}
        </select>
      </div>
      ${qrFieldsHtml}
      <div class="prop-group">
        <div class="flex items-center justify-between mb-1">
          <div class="prop-label mb-0">${qrContent.type === 'text' ? 'QR Content' : 'Encoded text'}</div>
          <div class="relative">
            <button class="mobile-field-btn text-xs text-purple-600 font-medium flex items-center gap-0.5 px-2 py-1 rounded hover:bg-purple-50 active:bg-purple-100">
              <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
              {{Field}}
            </button>
            ${fieldDropdownHtml('mobile-prop-value')}
          </div>
        </div>
        <textarea id="mobile-prop-value" class="prop-input font-mono text-sm" rows="3" spellcheck="false">${escapeHtml(selected.qrData || '')}</textarea>
      </div>
      <div class="prop-group">
        <div class="prop-row">
          <div class="flex-1">
            <label class="text-xs text-gray-500">Error correction</label>
            <select id="mobile-qr-ecc" class="prop-input">
              ${[['L', 'L (7%)'], ['M', 'M (15%)'], ['Q', 'Q (25%)'], ['H', 'H (30%)']].map(([v, l]) => `<option value="${v}" ${qrOpts.ecc === v ? 'selected' : ''}>${l}</option>`).join('')}
            </select>
          </div>
          <div class="flex-1">
            <label class="text-xs text-gray-500">Module style</label>
            <select id="mobile-qr-style" class="prop-input">
              ${[['square', 'Square'], ['dots', 'Dots'], ['rounded', 'Rounded'], ['vbars', 'Vertical bars'], ['hbars', 'Horizontal bars']].map(([v, l]) => `<option value="${v}" ${qrOpts.moduleStyle === v ? 'selected' : ''}>${l}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>
      <div class="prop-group">
        <div id="mobile-qr-info" class="rounded border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600" aria-live="polite"></div>
      </div>
    `;
  } else if (selected.type === 'shape') {
    const shapeType = selected.shapeType || 'rectangle';
    let fillValue = selected.fill || 'black';
    const strokeValue = selected.stroke || 'black';
    html += `
      <div class="prop-group">
        <div class="prop-label">Shape Type</div>
        <select id="mobile-prop-shapeType" class="prop-input">
          <option value="rectangle" ${shapeType === 'rectangle' ? 'selected' : ''}>Rectangle</option>
          <option value="ellipse" ${shapeType === 'ellipse' ? 'selected' : ''}>Ellipse</option>
          <option value="triangle" ${shapeType === 'triangle' ? 'selected' : ''}>Triangle</option>
          <option value="line" ${shapeType === 'line' ? 'selected' : ''}>Line</option>
        </select>
      </div>
      <div class="prop-group">
        <div class="prop-label">Fill</div>
        <select id="mobile-prop-fill" class="prop-input">
          <option value="none" ${fillValue === 'none' ? 'selected' : ''}>None (Outline only)</option>
          <option value="white" ${fillValue === 'white' ? 'selected' : ''}>White (0%)</option>
          <option value="dither-25" ${fillValue === 'dither-25' ? 'selected' : ''}>25% Gray</option>
          <option value="dither-50" ${fillValue === 'dither-50' ? 'selected' : ''}>50% Gray</option>
          <option value="dither-75" ${fillValue === 'dither-75' ? 'selected' : ''}>75% Gray</option>
          <option value="black" ${fillValue === 'black' ? 'selected' : ''}>Black (100%)</option>
        </select>
      </div>
      <div class="prop-group">
        <div class="prop-label">Stroke</div>
        <div class="flex gap-2">
          <button class="flex-1 py-2.5 border rounded ${strokeValue === 'none' ? 'bg-blue-100 border-blue-400' : 'border-gray-300 bg-gray-50'}" data-stroke="none">None</button>
          <button class="flex-1 py-2.5 border rounded flex items-center justify-center gap-1 ${strokeValue === 'black' ? 'bg-blue-100 border-blue-400' : 'border-gray-300 bg-gray-50'}" data-stroke="black">
            <span class="w-4 h-4 bg-black rounded"></span> Black
          </button>
          <button class="flex-1 py-2.5 border rounded flex items-center justify-center gap-1 ${strokeValue === 'white' ? 'bg-blue-100 border-blue-400' : 'border-gray-300 bg-gray-50'}" data-stroke="white">
            <span class="w-4 h-4 bg-white border border-gray-300 rounded"></span> White
          </button>
        </div>
      </div>
      <div class="prop-group">
        <div class="prop-row">${mobileStepper('stroke', 'Line thickness, mm', 0.125)}</div>
      </div>
      ${shapeType === 'rectangle' ? `
      <div class="prop-group">
        <div class="prop-row">${mobileStepper('radius', 'Rounded corners, mm')}</div>
      </div>
      ` : ''}
    `;
  } else if (selected.type === 'image') {
    const scaleW = selected.naturalWidth ? (selected.width / selected.naturalWidth) * 100 : 100;
    const scaleH = selected.naturalHeight ? (selected.height / selected.naturalHeight) * 100 : 100;
    const currentScale = Math.round(Math.max(scaleW, scaleH));
    html += `
      <div class="prop-group">
        <div class="prop-label">Scale: ${currentScale}%</div>
        <input type="range" id="mobile-prop-scale" class="w-full" min="10" max="200" value="${currentScale}">
      </div>
      <div class="prop-group">
        <label class="flex items-center gap-2 py-1">
          <input type="checkbox" id="mobile-prop-lockRatio" class="w-5 h-5" ${selected.lockAspectRatio !== false ? 'checked' : ''}>
          <span class="text-sm">Lock aspect ratio</span>
        </label>
      </div>
      <div class="prop-group">
        <div class="prop-label">Dithering</div>
        <select id="mobile-prop-dither" class="prop-input">
          <option value="none" ${selected.dither === 'none' ? 'selected' : ''}>None (Threshold)</option>
          <option value="ordered" ${selected.dither === 'ordered' ? 'selected' : ''}>Ordered (Bayer)</option>
          <option value="atkinson" ${selected.dither === 'atkinson' ? 'selected' : ''}>Atkinson</option>
          <option value="floyd-steinberg" ${(selected.dither === 'floyd-steinberg' || !selected.dither) ? 'selected' : ''}>Floyd-Steinberg</option>
        </select>
      </div>
      <div class="prop-group">
        <div class="prop-label">Brightness</div>
        <input type="range" id="mobile-prop-brightness" class="w-full" min="-100" max="100" value="${selected.brightness || 0}">
      </div>
      <div class="prop-group">
        <div class="prop-label">Contrast</div>
        <input type="range" id="mobile-prop-contrast" class="w-full" min="-100" max="100" value="${selected.contrast || 0}">
      </div>
    `;
  }

  html += mobileSizeSection(selected);

  html += '</div>';
  content.innerHTML = html;

  // Sizes come first, or right after the text or code itself
  const sizes = content.querySelector('.mobile-sizes');
  const main = content.querySelector('#mobile-prop-text, #mobile-prop-value')?.closest('.prop-group');
  const valueIsSecondary = selected.type === 'qr' && getQRContent(selected).type !== 'text';
  if (valueIsSecondary) main.before(sizes);
  else if (main) main.after(sizes);
  else content.firstElementChild.prepend(sizes);

  // Wire up event handlers
  wireUpMobilePropHandlers(selected);
  syncSizePanel();
}

/**
 * Mobile QR info line (version, module size, scannability)
 */
function updateMobileQRInfo(element) {
  const box = $('#mobile-qr-info');
  if (!box) return;
  const info = getQRInfo(element);
  if (!info.ok) {
    box.innerHTML = `<span class="text-red-600">${escapeHtml(info.error || 'Cannot encode')}</span>`;
    return;
  }
  box.innerHTML = `
    <div class="flex items-center justify-between gap-2">
      <span class="truncate">${escapeHtml(formatQRInfoSummary(info))}</span>
      <span class="flex-shrink-0 px-1.5 py-0.5 rounded font-semibold ${QR_BADGE_CLASSES[info.rating.level]}">${escapeHtml(info.rating.label)}</span>
    </div>
    <div class="text-gray-500 mt-1">${escapeHtml(info.rating.detail)}</div>`;
}

/**
 * Mobile QR handlers: content type, main fields, ECC and module style
 */
function wireUpMobileQRHandlers(element) {
  const content = getQRContent(element);

  // Fill field values (set here rather than in HTML to avoid escaping issues)
  $$('[data-mobile-qr-field]').forEach(input => {
    const value = content.fields[input.dataset.mobileQrField];
    if (input.type === 'checkbox') input.checked = !!value;
    else input.value = value ?? '';
  });

  const commit = (newContent) => {
    element.qrContent = newContent;
    element.qrData = buildPayload(newContent.type, newContent.fields);
    element.value = element.qrData;
    rememberQRFields(element.id, newContent);
    const payloadBox = $('#mobile-prop-value');
    if (payloadBox) payloadBox.value = element.qrData;
    state.renderer.clearCache(element.id);
    autoCloneIfEnabled();
    render();
    detectTemplateFields();
    updateMobileQRInfo(element);
  };

  $('#mobile-qr-type')?.addEventListener('change', (e) => {
    saveHistory();
    commit(contentForQRTypeSwitch(element, e.target.value));
    updatePropertiesPanel();
    populateMobileProps(); // new field set
  });

  $$('[data-mobile-qr-field]').forEach(input => {
    const key = input.dataset.mobileQrField;
    const isDiscrete = input.type === 'checkbox' || input.tagName === 'SELECT';
    if (isDiscrete) {
      input.addEventListener('change', () => {
        saveHistory();
        const current = getQRContent(element);
        commit({ type: current.type, fields: { ...current.fields, [key]: input.type === 'checkbox' ? input.checked : input.value } });
        updatePropertiesPanel();
      });
    } else {
      attachHistoryTracking(input);
      input.addEventListener('input', () => {
        const current = getQRContent(element);
        commit({ type: current.type, fields: { ...current.fields, [key]: input.value } });
      });
      input.addEventListener('blur', () => updatePropertiesPanel());
    }
  });

  const setOption = (changes) => {
    saveHistory();
    element.qrOptions = normalizeQROptions({ ...normalizeQROptions(element.qrOptions), ...changes });
    state.renderer.clearCache(element.id);
    autoCloneIfEnabled();
    render();
    updatePropertiesPanel();
    updateMobileQRInfo(element);
  };
  $('#mobile-qr-ecc')?.addEventListener('change', (e) => setOption({ ecc: e.target.value }));
  $('#mobile-qr-style')?.addEventListener('change', (e) => setOption({ moduleStyle: e.target.value }));

  updateMobileQRInfo(element);
}

/**
 * Wire up event handlers for mobile properties
 */
function wireUpMobilePropHandlers(element) {
  // Full update - saves history and syncs desktop panel (use for discrete changes)
  const updateProp = (prop, value) => {
    saveHistory();
    Object.assign(element, keepLetterHeight(element, { [prop]: value }));
    state.renderer.clearCache(element.id);
    autoCloneIfEnabled();
    render();
    updatePropertiesPanel();
  };

  // Live update - no history save, no panel sync (use for continuous input like typing)
  const updatePropLive = (prop, value) => {
    element[prop] = value;
    state.renderer.clearCache(element.id);
    autoCloneIfEnabled();
    render();
  };

  // Save history on blur for live inputs (captures the final value)
  const saveOnBlur = (prop) => (e) => {
    saveHistory();
    updatePropertiesPanel(); // Sync desktop panel on blur
  };

  // Sizes and distances are handled by initMeasureFields
  $('#mobile-prop-rotation')?.addEventListener('change', (e) => updateProp('rotation', validateRotation(e.target.value)));

  // Text properties - use live update for typing, save history on blur
  const textInput = $('#mobile-prop-text');
  if (textInput) {
    textInput.addEventListener('input', (e) => {
      updatePropLive('text', e.target.value);
      detectTemplateFields(); // Detect {{fields}} as user types
    });
    textInput.addEventListener('blur', saveOnBlur('text'));
  }
  $('#mobile-prop-fontFamily')?.addEventListener('change', (e) => updateProp('fontFamily', e.target.value));

  // Mobile add system fonts button
  $('#mobile-add-system-fonts-btn')?.addEventListener('click', async () => {
    await loadLocalFonts();
    populateMobileProps(); // Refresh to show new fonts
  });

  // Horizontal alignment
  $$('[data-align]').forEach(btn => {
    btn.addEventListener('click', () => {
      updateProp('align', btn.dataset.align);
      populateMobileProps();
    });
  });

  // Vertical alignment
  $$('[data-valign]').forEach(btn => {
    btn.addEventListener('click', () => {
      updateProp('verticalAlign', btn.dataset.valign);
      populateMobileProps();
    });
  });

  // Text style buttons
  $('#mobile-prop-bold')?.addEventListener('click', () => {
    updateProp('fontWeight', element.fontWeight === 'bold' ? 'normal' : 'bold');
    populateMobileProps();
  });
  $('#mobile-prop-italic')?.addEventListener('click', () => {
    updateProp('fontStyle', element.fontStyle === 'italic' ? 'normal' : 'italic');
    populateMobileProps();
  });
  $('#mobile-prop-underline')?.addEventListener('click', () => {
    updateProp('textDecoration', element.textDecoration === 'underline' ? 'none' : 'underline');
    populateMobileProps();
  });

  // Text color buttons
  $$('[data-color]').forEach(btn => {
    btn.addEventListener('click', () => {
      updateProp('color', btn.dataset.color);
      populateMobileProps();
    });
  });

  // Background buttons
  $$('[data-bg]').forEach(btn => {
    btn.addEventListener('click', () => {
      updateProp('background', btn.dataset.bg);
      populateMobileProps();
    });
  });

  // Text options checkboxes (wrap/clip/fit)
  $('#mobile-prop-noWrap')?.addEventListener('change', (e) => updateProp('noWrap', e.target.checked));
  $('#mobile-prop-clipOverflow')?.addEventListener('change', (e) => updateProp('clipOverflow', e.target.checked));
  $('#mobile-prop-autoScale')?.addEventListener('change', (e) => updateProp('autoScale', e.target.checked));

  // Barcode/QR properties - use live update for typing
  const valueInput = $('#mobile-prop-value');
  if (valueInput) {
    // Update both value and legacy property names
    valueInput.addEventListener('input', (e) => {
      if (element.type === 'qr') {
        // Set before the live render so the canvas shows the new payload
        element.qrData = e.target.value;
        element.qrContent = parsePayload(e.target.value);
      }
      updatePropLive('value', e.target.value);
      if (element.type === 'barcode') element.barcodeData = e.target.value;
      if (element.type === 'qr') updateMobileQRInfo(element);
      detectTemplateFields(); // Detect {{fields}} as user types
    });
    valueInput.addEventListener('blur', saveOnBlur('value'));
    if (element.type === 'qr') {
      // Payload may now match a different content type: rebuild the form
      valueInput.addEventListener('change', () => {
        if (getQRContent(element).type !== $('#mobile-qr-type')?.value) populateMobileProps();
      });
    }
  }

  if (element.type === 'qr') wireUpMobileQRHandlers(element);
  $('#mobile-prop-format')?.addEventListener('change', (e) => {
    updateProp('format', e.target.value);
    element.barcodeFormat = e.target.value; // Also update legacy property
  });
  $('#mobile-prop-showText')?.addEventListener('change', (e) => {
    updateProp('showText', e.target.checked);
    // Show/hide text options
    const textOptions = $('#mobile-barcode-text-options');
    if (textOptions) {
      textOptions.classList.toggle('hidden', !e.target.checked);
    }
  });
  $('#mobile-prop-textBold')?.addEventListener('change', (e) => updateProp('textBold', e.target.checked));

  // Mobile field insertion buttons
  $$('.mobile-field-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const dropdown = btn.parentElement.querySelector('.mobile-field-dropdown');
      // Close any other open dropdowns
      $$('.mobile-field-dropdown').forEach(d => {
        if (d !== dropdown) d.classList.add('hidden');
      });
      dropdown?.classList.toggle('hidden');
    });
  });

  // Helper to insert field text and update element property
  const insertFieldText = (target, fieldText, targetId) => {
    const start = target.selectionStart || target.value.length;
    const end = target.selectionEnd || target.value.length;
    target.value = target.value.slice(0, start) + fieldText + target.value.slice(end);
    target.focus();
    target.selectionStart = target.selectionEnd = start + fieldText.length;

    // Directly update the element property based on target ID
    if (targetId === 'mobile-prop-text' && element.type === 'text') {
      element.text = target.value;
      state.renderer.clearCache(element.id);
      render();
    } else if (targetId === 'mobile-prop-value') {
      element.value = target.value;
      if (element.type === 'barcode') element.barcodeData = target.value;
      if (element.type === 'qr') element.qrData = target.value;
      state.renderer.clearCache(element.id);
      render();
    }

    // Detect template fields
    detectTemplateFields();
  };

  // Insert existing field
  $$('[data-insert-field]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const fieldName = btn.dataset.insertField;
      const targetId = btn.dataset.target;
      const target = $(`#${targetId}`);
      if (target) {
        insertFieldText(target, `{{${fieldName}}}`, targetId);
      }
      btn.closest('.mobile-field-dropdown')?.classList.add('hidden');
    });
  });

  // Add new field from input
  $$('.mobile-new-field-input').forEach(input => {
    let isInserting = false; // Prevent double insertion from Enter + change events

    // Helper to insert the field
    const insertNewField = () => {
      if (isInserting) return; // Prevent double execution
      if (!input.value.trim()) return;

      isInserting = true;
      const fieldName = input.value.trim();
      const targetId = input.dataset.target;
      const target = $(`#${targetId}`);
      if (target) {
        insertFieldText(target, `{{${fieldName}}}`, targetId);
      }
      input.value = '';
      input.closest('.mobile-field-dropdown')?.classList.add('hidden');

      // Reset flag after a short delay to allow for next insertion
      setTimeout(() => { isInserting = false; }, 100);
    };

    // Enter key (desktop + some mobile keyboards)
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        insertNewField();
      }
    });

    // Change event (mobile Done/checkmark button)
    input.addEventListener('change', insertNewField);
  });

  // Shape properties
  $('#mobile-prop-shapeType')?.addEventListener('change', (e) => {
    updateProp('shapeType', e.target.value);
    populateMobileProps(); // Refresh to show/hide corner radius
  });
  $('#mobile-prop-fill')?.addEventListener('change', (e) => updateProp('fill', e.target.value));

  // Stroke buttons
  $$('[data-stroke]').forEach(btn => {
    btn.addEventListener('click', () => {
      updateProp('stroke', btn.dataset.stroke);
      populateMobileProps();
    });
  });

  // Image properties - use live update for sliders
  const scaleInput = $('#mobile-prop-scale');
  if (scaleInput && element.naturalWidth && element.naturalHeight) {
    scaleInput.addEventListener('input', (e) => {
      const scale = parseInt(e.target.value) / 100;
      const lockRatio = element.lockAspectRatio !== false;
      if (lockRatio) {
        element.width = element.naturalWidth * scale;
        element.height = element.naturalHeight * scale;
      } else {
        element.width = element.naturalWidth * scale;
      }
      state.renderer.clearCache(element.id);
      autoCloneIfEnabled();
      render();
    });
    scaleInput.addEventListener('change', saveOnBlur('width'));
  }
  $('#mobile-prop-lockRatio')?.addEventListener('change', (e) => updateProp('lockAspectRatio', e.target.checked));

  const brightnessInput = $('#mobile-prop-brightness');
  if (brightnessInput) {
    brightnessInput.addEventListener('input', (e) => updatePropLive('brightness', parseInt(e.target.value)));
    brightnessInput.addEventListener('change', saveOnBlur('brightness'));
  }
  const contrastInput = $('#mobile-prop-contrast');
  if (contrastInput) {
    contrastInput.addEventListener('input', (e) => updatePropLive('contrast', parseInt(e.target.value)));
    contrastInput.addEventListener('change', saveOnBlur('contrast'));
  }
  $('#mobile-prop-dither')?.addEventListener('change', (e) => updateProp('dither', e.target.value));
}

/**
 * Update mobile UI state (selection actions, properties sync)
 */
function updateMobileUI() {
  if (!state.mobile.isMobile) return;

  // Show/hide selection actions row
  const selectionRow = $('#mobile-selection-row');
  if (selectionRow) {
    selectionRow.classList.toggle('hidden', state.selectedIds.length === 0);
  }

  // Sync undo/redo button states
  const undoBtn = $('#mobile-undo-btn');
  const redoBtn = $('#mobile-redo-btn');
  if (undoBtn) undoBtn.disabled = state.historyIndex < 0;
  if (redoBtn) redoBtn.disabled = state.historyIndex >= state.history.length - 1;

  // Sync mobile label size selector with desktop
  syncMobileLabelSize();

  // Note: Don't auto-rebuild mobile props panel here - it causes keyboard dismissal during typing
}

/**
 * Sync mobile label size selector and custom inputs with desktop state
 */
function syncMobileLabelSize() {
  const mobileLabelSize = $('#mobile-label-size');
  const desktopLabelSize = $('#label-size');
  const mobileCustomSize = $('#mobile-custom-size');

  if (!mobileLabelSize || !desktopLabelSize) return;

  // Sync selector value
  mobileLabelSize.value = desktopLabelSize.value;

  // Show/hide custom inputs
  if (desktopLabelSize.value === 'custom') {
    mobileCustomSize?.classList.remove('hidden');
    // Sync custom values
    const mobileW = $('#mobile-custom-width');
    const mobileH = $('#mobile-custom-height');
    const mobileRound = $('#mobile-custom-round');
    const mobileContinuous = $('#mobile-custom-continuous');
    if (mobileW) mobileW.value = $('#custom-width')?.value || '';
    if (mobileH) mobileH.value = $('#custom-height')?.value || '';
    if (mobileRound) mobileRound.checked = $('#custom-round')?.checked || false;
    if (mobileContinuous) mobileContinuous.checked = $('#custom-continuous')?.checked || false;
    // Update visibility based on round
    const isRound = mobileRound?.checked;
    if (mobileH) {
      mobileH.classList.toggle('hidden', isRound);
      mobileH.previousElementSibling?.classList.toggle('hidden', isRound);
    }
  } else {
    mobileCustomSize?.classList.add('hidden');
  }
}

// =============================================================================
// PRINTER DEFINITIONS UI
// =============================================================================

/**
 * Populate the printer model dropdown from loaded definitions
 */
function populatePrinterModelDropdown() {
  const defs = getAllPrinterDefinitions();
  // Group by group name
  const groups = {};
  for (const def of defs) {
    const group = def.group || 'Other';
    if (!groups[group]) groups[group] = [];
    groups[group].push(def);
  }

  // Populate both the print settings dropdown and the model prompt dropdown
  const selects = [
    { el: $('#printer-model'), keepFirst: true },
    { el: $('#prompt-model-select'), keepFirst: true },
  ];

  for (const { el: select, keepFirst } of selects) {
    if (!select) continue;
    const currentValue = select.value;

    // Clear all options except the first
    while (select.options.length > (keepFirst ? 1 : 0)) {
      select.remove(keepFirst ? 1 : 0);
    }
    // Remove any optgroups
    select.querySelectorAll('optgroup').forEach(g => g.remove());

    for (const [groupName, printers] of Object.entries(groups)) {
      const optgroup = document.createElement('optgroup');
      optgroup.label = groupName;
      for (const def of printers) {
        const opt = document.createElement('option');
        opt.value = def.id;
        const widthMm = def.widthBytes ? Math.round(def.widthBytes * 8 / 8) : null;
        const dpiNote = def.dpi === 300 ? ', 300 DPI' : '';
        opt.textContent = def.name + (widthMm ? ` (${widthMm}mm${dpiNote})` : '') + (!def.builtin ? ' *' : '');
        optgroup.appendChild(opt);
      }
      select.appendChild(optgroup);
    }

    // Restore selection
    select.value = currentValue;
    // If saved value is no longer valid, fall back
    if (!select.value || select.selectedIndex === -1) {
      select.selectedIndex = 0;
    }
  }
}

/**
 * Initialize the Printer Definitions Manager dialog
 */
function initPrinterDefsManager() {
  const dialog = $('#printer-defs-dialog');
  const list = $('#printer-defs-list');
  const editor = $('#printer-def-editor');
  const editorTitle = $('#printer-def-editor-title');
  if (!dialog || !list || !editor) return;

  let editingId = null; // null = new, string = editing existing

  // Populate protocol and label preset dropdowns in editor
  const protocolSelect = $('#pdef-protocol');
  const labelPresetsSelect = $('#pdef-label-presets');
  if (protocolSelect) {
    protocolSelect.innerHTML = '';
    for (const p of getAvailableProtocols()) {
      const opt = document.createElement('option');
      opt.value = p.value;
      opt.textContent = p.label;
      protocolSelect.appendChild(opt);
    }
  }
  if (labelPresetsSelect) {
    labelPresetsSelect.innerHTML = '';
    for (const p of getAvailableLabelPresets()) {
      const opt = document.createElement('option');
      opt.value = p.value;
      opt.textContent = p.label;
      labelPresetsSelect.appendChild(opt);
    }
  }

  // Width info helper
  const widthInput = $('#pdef-width');
  const widthInfo = $('#pdef-width-info');
  if (widthInput && widthInfo) {
    widthInput.addEventListener('input', () => {
      const bytes = parseInt(widthInput.value);
      if (bytes > 0) {
        const px = bytes * 8;
        const mm = bytes; // 8px/mm at 203 DPI ~ 1 byte/mm
        widthInfo.textContent = `= ${px}px = ~${mm}mm`;
      } else {
        widthInfo.textContent = '';
      }
    });
  }

  // Tape toggle
  const tapeSelect = $('#pdef-tape');
  const tapeOptions = $('#pdef-tape-options');
  if (tapeSelect && tapeOptions) {
    tapeSelect.addEventListener('change', () => {
      tapeOptions.classList.toggle('hidden', tapeSelect.value !== 'true');
    });
  }

  function renderList() {
    list.innerHTML = '';
    const defs = getAllPrinterDefinitions();
    const customs = getCustomPrinterDefinitions();
    const customIds = new Set(customs.map(d => d.id));

    for (const def of defs) {
      const row = document.createElement('div');
      row.className = 'flex items-center justify-between px-3 py-2 hover:bg-gray-50 cursor-pointer';

      const isCustomized = customIds.has(def.id) && isBuiltinPrinter(def.id);
      const isUserCreated = !isBuiltinPrinter(def.id);
      const badge = isUserCreated ? '<span class="ml-1 text-xs bg-blue-100 text-blue-700 px-1 rounded">custom</span>'
        : isCustomized ? '<span class="ml-1 text-xs bg-amber-100 text-amber-700 px-1 rounded">modified</span>'
        : '';

      row.innerHTML = `
        <div class="flex-1 min-w-0">
          <div class="text-sm font-medium text-gray-800 truncate">${def.name}${badge}</div>
          <div class="text-xs text-gray-400 truncate">${def.description || def.protocol}</div>
        </div>
        <div class="flex gap-1 ml-2 shrink-0">
          <button class="pdef-edit-btn text-xs px-2 py-1 text-blue-600 hover:bg-blue-50 rounded" data-id="${def.id}">Edit</button>
          ${isUserCreated ? `<button class="pdef-delete-btn text-xs px-2 py-1 text-red-600 hover:bg-red-50 rounded" data-id="${def.id}">Delete</button>` : ''}
          ${isCustomized ? `<button class="pdef-reset-btn text-xs px-2 py-1 text-amber-600 hover:bg-amber-50 rounded" data-id="${def.id}">Reset</button>` : ''}
        </div>
      `;
      list.appendChild(row);
    }

    // Bind edit buttons
    list.querySelectorAll('.pdef-edit-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openEditor(btn.dataset.id);
      });
    });

    // Bind delete buttons
    list.querySelectorAll('.pdef-delete-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (confirm(`Delete custom printer "${btn.dataset.id}"?`)) {
          deleteCustomPrinterDefinition(btn.dataset.id);
          renderList();
          populatePrinterModelDropdown();
        }
      });
    });

    // Bind reset buttons
    list.querySelectorAll('.pdef-reset-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (confirm(`Reset "${btn.dataset.id}" to built-in defaults?`)) {
          resetBuiltinPrinter(btn.dataset.id);
          renderList();
          populatePrinterModelDropdown();
        }
      });
    });
  }

  function openEditor(id) {
    editingId = id || null;
    editor.classList.remove('hidden');

    const def = id ? getPrinterDefinition(id) : null;
    editorTitle.textContent = def ? `Edit: ${def.name}` : 'New printer';

    const idInput = $('#pdef-id');
    idInput.value = def?.id || '';
    idInput.disabled = !!id; // Can't change id of existing definition

    $('#pdef-name').value = def?.name || '';
    $('#pdef-group').value = def?.group || 'Custom Printers';
    $('#pdef-description').value = def?.description || '';
    protocolSelect.value = def?.protocol || 'm-series';
    $('#pdef-dpi').value = def?.dpi || 203;
    $('#pdef-width').value = def?.widthBytes ?? '';
    widthInput.dispatchEvent(new Event('input')); // Update info text
    $('#pdef-alignment').value = def?.alignment || 'center';
    $('#pdef-rotated').value = def?.rotated ? 'true' : 'false';
    labelPresetsSelect.value = def?.labelPresets || 'm-series';
    tapeSelect.value = def?.tape ? 'true' : 'false';
    tapeOptions.classList.toggle('hidden', !def?.tape);
    $('#pdef-tape-widths').value = def?.tapeWidths ? def.tapeWidths.join(', ') : '';
    $('#pdef-default-tape-width').value = def?.defaultTapeWidth || '';
    $('#pdef-patterns').value = def?.namePatterns ? def.namePatterns.join(', ') : '';
  }

  function closeEditor() {
    editor.classList.add('hidden');
    editingId = null;
  }

  function saveEditor() {
    const id = $('#pdef-id').value.trim().toLowerCase().replace(/[^a-z0-9\-]/g, '-');
    const name = $('#pdef-name').value.trim();

    if (!id) { alert('ID is required'); return; }
    if (!name) { alert('Name is required'); return; }

    // Check for id collision when creating new
    if (!editingId && getPrinterDefinition(id)) {
      alert(`A printer with ID "${id}" already exists. Choose a different ID or edit the existing one.`);
      return;
    }

    const tapeWidthsRaw = $('#pdef-tape-widths').value.trim();
    const tapeWidths = tapeWidthsRaw ? tapeWidthsRaw.split(',').map(s => parseInt(s.trim())).filter(n => !isNaN(n) && n > 0) : null;

    const patternsRaw = $('#pdef-patterns').value.trim();
    const patterns = patternsRaw ? patternsRaw.split(',').map(s => s.trim()).filter(Boolean) : [];

    const widthVal = $('#pdef-width').value.trim();

    const def = {
      id: editingId || id,
      name,
      group: $('#pdef-group').value.trim() || 'Custom Printers',
      description: $('#pdef-description').value.trim(),
      protocol: protocolSelect.value,
      widthBytes: widthVal === '' ? null : parseInt(widthVal),
      dpi: parseInt($('#pdef-dpi').value),
      alignment: $('#pdef-alignment').value,
      rotated: $('#pdef-rotated').value === 'true',
      tape: tapeSelect.value === 'true',
      tapeWidths: tapeSelect.value === 'true' ? tapeWidths : null,
      defaultTapeWidth: tapeSelect.value === 'true' ? (parseInt($('#pdef-default-tape-width').value) || null) : null,
      namePatterns: patterns,
      labelPresets: labelPresetsSelect.value,
      builtin: false,
    };

    saveCustomPrinterDefinition(def);
    closeEditor();
    renderList();
    populatePrinterModelDropdown();
  }

  // Open manager
  $('#manage-printers-btn')?.addEventListener('click', () => {
    renderList();
    closeEditor();
    dialog.classList.remove('hidden');
  });

  // Close manager
  $('#printer-defs-close')?.addEventListener('click', () => {
    dialog.classList.add('hidden');
  });

  // Close on backdrop click
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.classList.add('hidden');
  });

  // Add new
  $('#printer-def-add')?.addEventListener('click', () => openEditor(null));

  // Cancel editor
  $('#printer-def-cancel')?.addEventListener('click', closeEditor);

  // Save editor
  $('#printer-def-save')?.addEventListener('click', saveEditor);
}

/**
 * Initialize the application
 */
function init() {
  checkCompatibility();

  // Configure error handlers
  configureErrorHandlers({
    setStatus: (message) => setStatus(message, { error: true }),
    showToast: (message, type = 'error') => showToast(message, type),
  });

  // Initialize local fonts (show button or auto-load if previously enabled)
  initLocalFonts();

  // Load printer definitions (built-in + custom) then populate dropdown
  loadPrinterDefinitions().then(() => {
    populatePrinterModelDropdown();
    initPrinterDefsManager();
    // Restore saved printer model selection
    const savedPrintSettings = safeStorageGet('phomymo_print_settings');
    if (savedPrintSettings) {
      const settings = safeJsonParse(savedPrintSettings, null);
      if (settings && settings.printerModel) {
        $('#printer-model').value = settings.printerModel;
        // Offer the saved printer's label sizes from the start (keeps the current size when it's in the list)
        if (settings.printerModel !== 'auto' && !state.transport?.isConnected?.()) {
          updateLabelSizeDropdown('', settings.printerModel);
          updateLengthAdjustButtons();
        }
      }
    }
    // The welcome dialog may already be open: give it the full printer list
    if (!$('#info-dialog')?.classList.contains('hidden')) populateWelcomeSetup();
  });

  // Create canvas renderer
  const canvas = $('#preview-canvas');
  state.renderer = new CanvasRenderer(canvas);
  loadLayoutSettings();
  applyLabelSize();
  // Re-render when async content (barcodes, QR codes) finishes loading
  // Use requestAnimationFrame to batch multiple async loads
  let asyncRenderPending = false;
  state.renderer.onAsyncLoad = () => {
    if (!asyncRenderPending) {
      asyncRenderPending = true;
      requestAnimationFrame(() => {
        asyncRenderPending = false;
        render();
      });
    }
  };
  updatePrintSize();

  // Label size
  initSavedSizes();
  initMeasuring();
  $('#label-size').addEventListener('change', handleLabelSizeChange);
  $('#custom-width').addEventListener('change', handleCustomSizeChange);
  $('#custom-height').addEventListener('change', handleCustomSizeChange);
  $('#custom-round').addEventListener('change', handleCustomSizeChange);
  $('#custom-continuous')?.addEventListener('change', handleCustomSizeChange);

  // P12/A30 label length adjust buttons
  $('#length-plus')?.addEventListener('click', () => adjustLabelLength(5));
  $('#length-minus')?.addEventListener('click', () => adjustLabelLength(-5));
  $('#mobile-length-plus')?.addEventListener('click', () => adjustLabelLength(5));
  $('#mobile-length-minus')?.addEventListener('click', () => adjustLabelLength(-5));

  // Tape width selector (for P12/A30 tape printers)
  $('#tape-width')?.addEventListener('change', (e) => {
    setTapeWidth(parseInt(e.target.value, 10));
  });
  $('#mobile-tape-width')?.addEventListener('change', (e) => {
    setTapeWidth(parseInt(e.target.value, 10));
  });

  // Connection type — disable options whose underlying transport is missing
  const connType = $('#conn-type');
  disableUnsupportedConnOptions(connType);
  // If default ('ble') isn't supported, fall back to USB when available
  if (!bluetoothRoute() && 'usb' in navigator) {
    state.connectionType = 'usb';
    if (connType) connType.value = 'usb';
  }
  connType.addEventListener('change', (e) => {
    state.connectionType = e.target.value;
    const btn = $('#connect-btn');
    setButtonLabel(btn, 'Connect');
    btn.classList.remove('bg-green-100', 'text-green-800', 'border-green-300');
    btn.classList.add('bg-white', 'hover:bg-gray-50');
    updateConnectionStatus(false);
    // Reset to M-series sizes when disconnecting/changing connection
    updateLabelSizeDropdown('', 'auto');
    updateLengthAdjustButtons();
  });

  // Info dialog
  $('#info-btn').addEventListener('click', showInfoDialog);
  $('#info-close').addEventListener('click', hideInfoDialog);
  $('#info-get-started')?.addEventListener('click', applyWelcomeSetup);
  $('#info-skip')?.addEventListener('click', hideInfoDialog);
  $('#welcome-printer')?.addEventListener('change', fillWelcomeSizes);
  $('#info-dialog').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) hideInfoDialog();
  });

  // Keyboard shortcuts modal
  $('#shortcuts-close').addEventListener('click', hideShortcutsModal);
  $('#shortcuts-modal').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) hideShortcutsModal();
  });

  // Multi-label modal
  $('#multi-label-close').addEventListener('click', hideMultiLabelModal);
  $('#multi-label-modal').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) hideMultiLabelModal();
  });
  $('#multi-label-apply').addEventListener('click', applyMultiLabelConfig);
  $('#multi-label-save-preset').addEventListener('click', saveMultiLabelPreset);
  $('#multi-label-delete-preset').addEventListener('click', deleteMultiLabelPreset);
  $('#multi-label-preset').addEventListener('change', (e) => {
    if (e.target.value) {
      loadMultiLabelPreset(e.target.value);
    } else {
      $('#multi-label-delete-preset').classList.add('hidden');
    }
  });

  // Multi-label input updates
  $('#multi-label-width').addEventListener('input', updateMultiLabelPreview);
  $('#multi-label-height').addEventListener('input', updateMultiLabelPreview);
  $('#multi-label-count').addEventListener('input', updateMultiLabelPreview);
  $('#multi-label-gap').addEventListener('input', updateMultiLabelPreview);

  // Zone toolbar controls
  $('#clone-to-all-btn').addEventListener('click', cloneToAllZones);
  $('#zone-clone-mode').addEventListener('change', (e) => {
    state.multiLabel.cloneMode = e.target.checked;
  });
  $('#exit-multi-label-btn').addEventListener('click', exitMultiLabelMode);

  // Connect and print
  $('#connect-btn').addEventListener('click', handleConnect);
  $('#print-btn').addEventListener('click', handlePrint);

  // Printer info popup
  const printerInfoPopup = $('#printer-info-popup');
  const printerInfoBtn = $('#printer-info-btn');

  printerInfoBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = printerInfoPopup.classList.contains('hidden');
    if (isHidden) {
      // Position popup below the button
      const rect = printerInfoBtn.getBoundingClientRect();
      printerInfoPopup.style.top = `${rect.bottom + 8}px`;
      printerInfoPopup.style.right = `${window.innerWidth - rect.right}px`;
      printerInfoPopup.classList.remove('hidden');
    } else {
      printerInfoPopup.classList.add('hidden');
    }
  });

  $('#printer-info-refresh').addEventListener('click', async () => {
    if (state.transport?.isConnected() && state.transport.queryAll) {
      try {
        setStatus('Checking printer…');
        await state.transport.queryAll();
        setStatus('Printer info updated');
      } catch (e) {
        console.warn('Failed to query printer:', e.message);
        setStatus("Couldn't read printer status. Try again.", { error: true });
        showToast("Couldn't read printer status. Try again.", 'error');
      }
    }
  });

  $('#printer-info-disconnect').addEventListener('click', async () => {
    printerInfoPopup.classList.add('hidden');
    await disconnectPrinter();
  });

  // Close popup when clicking outside
  document.addEventListener('click', (e) => {
    if (!printerInfoPopup.contains(e.target) && !printerInfoBtn.contains(e.target)) {
      printerInfoPopup.classList.add('hidden');
    }
  });

  // Print settings dialog
  const printSettingsDialog = $('#print-settings-dialog');
  const densitySlider = $('#print-density');
  const densityValue = $('#print-density-value');
  const copiesInput = $('#print-copies');
  const feedSelect = $('#print-feed');
  const printerModelSelect = $('#printer-model');

  // Load saved print settings from localStorage
  const savedPrintSettings = safeStorageGet('phomymo_print_settings');
  if (savedPrintSettings) {
    const settings = safeJsonParse(savedPrintSettings, null);
    if (settings) {
      // Migrate old printerModel values to new format
      if (settings.printerModel === 'narrow') {
        settings.printerModel = 'narrow-48';
      } else if (settings.printerModel === 'wide') {
        settings.printerModel = 'wide-72';
      }
      // Copies are per job: never restored (older versions saved them)
      delete settings.copies;
      state.printSettings = { ...state.printSettings, ...settings, copies: 1 };
      densitySlider.value = state.printSettings.density;
      densityValue.textContent = state.printSettings.density;
      copiesInput.value = state.printSettings.copies;
      feedSelect.value = state.printSettings.feed;
      printerModelSelect.value = state.printSettings.printerModel || 'auto';
    }
  }

  // Dither preview toggle (shows exact print output for all elements)
  $('#dither-preview-btn')?.addEventListener('click', () => setPrintPreview(!state.ditherPreview));

  $('#print-settings-btn').addEventListener('click', () => {
    // Update dialog with current values
    densitySlider.value = state.printSettings.density;
    densityValue.textContent = state.printSettings.density;
    copiesInput.value = state.printSettings.copies;
    feedSelect.value = state.printSettings.feed;
    printerModelSelect.value = state.printSettings.printerModel || 'auto';
    printSettingsDialog.classList.remove('hidden');
  });

  $('#print-settings-close').addEventListener('click', () => {
    printSettingsDialog.classList.add('hidden');
  });

  densitySlider.addEventListener('input', (e) => {
    densityValue.textContent = e.target.value;
  });

  $('#print-settings-reset').addEventListener('click', () => {
    state.printSettings = { density: 6, copies: 1, feed: 32, printerModel: 'auto' };
    setPrintButtonState('idle');
    densitySlider.value = 6;
    densityValue.textContent = '6';
    copiesInput.value = 1;
    feedSelect.value = 32;
    printerModelSelect.value = 'auto';
  });

  $('#print-settings-save').addEventListener('click', () => {
    state.printSettings.density = parseInt(densitySlider.value);
    state.printSettings.copies = Math.max(PRINT.MIN_COPIES, Math.min(PRINT.MAX_COPIES, parseInt(copiesInput.value) || PRINT.DEFAULT_COPIES));
    state.printSettings.feed = parseInt(feedSelect.value);
    state.printSettings.printerModel = printerModelSelect.value;

    // Save to localStorage (copies stay per-session so a big run isn't repeated by surprise)
    const { copies: _sessionCopies, ...persisted } = state.printSettings;
    safeStorageSet('phomymo_print_settings', safeJsonStringify(persisted));
    setPrintButtonState('idle');

    // Update UI based on printer model (for P12 length buttons and label sizes)
    const deviceName = state.transport?.getDeviceName?.() || '';
    updateLabelSizeDropdown(deviceName, state.printSettings.printerModel);
    updateLengthAdjustButtons();

    printSettingsDialog.classList.add('hidden');
    showToast(state.printSettings.copies > 1
      ? `Print settings saved. Print makes ${state.printSettings.copies} copies.`
      : 'Print settings saved', 'success');
  });

  // Close dialog on backdrop click
  printSettingsDialog.addEventListener('click', (e) => {
    if (e.target === printSettingsDialog) {
      printSettingsDialog.classList.add('hidden');
    }
  });

  // The test uses commands of the wide printers. Tape and shipping label printers
  // ignore them, and a D30 prints every darkness the same.
  const hasDarknessTest = (model) => {
    const name = state.transport?.getDeviceName?.() || '';
    return ![isDSeriesPrinter, isP12Printer, isTSPLPrinter].some((is) => is(name, model));
  };
  const syncDarknessTest = () => $('#print-density-test').classList.toggle('hidden', !hasDarknessTest($('#printer-model').value));
  $('#printer-model').addEventListener('change', syncDarknessTest);
  new MutationObserver(syncDarknessTest).observe(printSettingsDialog, { attributes: true, attributeFilter: ['class'] });

  // Density test button
  $('#print-density-test').addEventListener('click', async () => {
    if (!tryBeginPrint()) return;

    const btn = $('#print-density-test');
    const originalText = getButtonLabel(btn);

    try {
      // Ensure connected
      if (!state.transport || !state.transport.isConnected()) {
        printSettingsDialog.classList.add('hidden');
        if (!(await ensureConnected())) {
          setStatus('Printer not connected. Press Connect, choose your printer, then print again.', { error: true });
          return;
        }
      }

      if (!hasDarknessTest(state.printSettings.printerModel)) {
        syncDarknessTest();
        setStatus('Ready');
        showToast("This printer can't print the darkness test, so nothing was sent.", 'warning', 7000);
        return;
      }

      btn.disabled = true;
      setButtonLabel(btn, 'Printing test…');
      printSettingsDialog.classList.add('hidden');
      setStatus('Printing 8 test strips…');

      await printDensityTest(
        state.transport,
        state.connectionType === 'ble',
        (progress) => setStatus(`Printing 8 test strips… ${progress}%`)
      );

      setStatus('Ready');
      showToast('Test sent to the printer. Pick the lightest strip that is solid black and set Darkness to that number.', 'success', 9000);
    } catch (error) {
      logError(error, 'densityTest');
      const msg = `Test print failed. ${error?.message || 'Unknown error'}`;
      setStatus(msg, { error: true });
      showToast(msg, 'error');
    } finally {
      btn.disabled = false;
      setButtonLabel(btn, originalText);
      endPrint();
    }
  });

  // Add element buttons
  $('#add-text').addEventListener('click', addTextElement);
  $('#add-image').addEventListener('click', () => $('#image-file-input').click());
  $('#image-file-input').addEventListener('change', (e) => {
    if (e.target.files[0]) {
      addImageElement(e.target.files[0]);  // Validation inside function
      e.target.value = '';
    }
  });
  $('#add-barcode').addEventListener('click', addBarcodeElement);
  $('#add-qr').addEventListener('click', addQRElement);

  // Shape dropdown toggle
  $('#add-shape-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    $('#shape-dropdown').classList.toggle('hidden');
  });

  // Shape options
  $$('.shape-option').forEach(btn => {
    btn.addEventListener('click', () => {
      const shapeType = btn.dataset.shape;
      addShapeElement(shapeType);
      $('#shape-dropdown').classList.add('hidden');
    });
  });

  // Close shape dropdown when clicking outside
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#add-shape-btn') && !e.target.closest('#shape-dropdown')) {
      $('#shape-dropdown').classList.add('hidden');
    }
  });

  // Element actions
  $('#duplicate-btn').addEventListener('click', () => {
    const selected = getSelected();
    if (selected) {
      saveHistory();
      state.elements = duplicateElement(state.elements, selected.id);
      autoCloneIfEnabled();
      selectElement(state.elements[state.elements.length - 1].id);
      setStatus('Element duplicated');
    }
  });

  $('#delete-btn').addEventListener('click', () => {
    const selected = getSelected();
    if (selected) {
      saveHistory();
      state.renderer.clearCache(selected.id);
      state.elements = deleteElement(state.elements, selected.id);
      autoCloneIfEnabled();
      deselect();
      setStatus('Element deleted');
    }
  });

  // Undo/Redo buttons
  $('#undo-btn').addEventListener('click', undo);
  $('#redo-btn').addEventListener('click', redo);

  $('#bring-front').addEventListener('click', () => {
    if (state.selectedIds.length > 0) {
      saveHistory();
      // Bring all selected elements to front (in order)
      state.selectedIds.forEach(id => {
        state.elements = bringToFront(state.elements, id);
      });
      render();
    }
  });

  $('#send-back').addEventListener('click', () => {
    if (state.selectedIds.length > 0) {
      saveHistory();
      // Send all selected elements to back (in reverse order)
      [...state.selectedIds].reverse().forEach(id => {
        state.elements = sendToBack(state.elements, id);
      });
      render();
    }
  });

  // Group/Ungroup
  $('#group-btn').addEventListener('click', handleGroup);
  $('#ungroup-btn').addEventListener('click', handleUngroup);

  // Save/Load
  $('#save-btn').addEventListener('click', showSaveDialog);
  $('#save-cancel').addEventListener('click', hideSaveDialog);
  $('#save-confirm').addEventListener('click', handleSave);
  $('#save-name').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleSave();
  });
  $('#save-name').addEventListener('input', () => {
    clearFieldError($('#save-name'), 'save-name-error');
    updateSaveNameState();
  });

  $('#load-btn').addEventListener('click', showLoadDialog);
  $('#load-cancel').addEventListener('click', hideLoadDialog);

  // Import from file
  $('#import-file-btn').addEventListener('click', () => $('#import-file-input').click());
  $('#import-file-input').addEventListener('change', (e) => {
    if (e.target.files[0]) {
      handleImportFile(e.target.files[0]);  // Validation inside function
      e.target.value = '';
    }
  });

  // Export dropdown toggle
  $('#export-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    $('#elements-dropdown').classList.add('hidden'); // Close other dropdown
    $('#export-dropdown').classList.toggle('hidden');
  });

  // Export options
  $('#export-json-btn').addEventListener('click', () => {
    $('#export-dropdown').classList.add('hidden');
    handleExport(); // existing JSON export
  });

  $('#export-pdf-btn').addEventListener('click', () => {
    $('#export-dropdown').classList.add('hidden');
    handleExportPDF();
  });

  $('#export-png-btn').addEventListener('click', () => {
    $('#export-dropdown').classList.add('hidden');
    handleExportPNG();
  });

  // Print progress cancel button
  $('#progress-cancel').addEventListener('click', () => {
    printProgressCancelled = true;
    $('#progress-subtitle').textContent = 'Stopping…';
  });

  // Elements dropdown
  // Align tools and shortcuts button (redesigned toolbar)
  $$('.align-tool').forEach(btn => btn.addEventListener('click', () => alignSelection(btn.dataset.dir)));
  $('#shortcuts-btn')?.addEventListener('click', showShortcutsModal);
  // Canvas overflow colors are themed; repaint when the theme flips
  window.addEventListener('phomymo:themechange', () => render());

  $('#elements-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    $('#export-dropdown').classList.add('hidden'); // Close other dropdown
    updateElementsList();
    $('#elements-dropdown').classList.toggle('hidden');
  });

  // Close dropdowns when clicking outside
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#elements-btn') && !e.target.closest('#elements-dropdown')) {
      $('#elements-dropdown').classList.add('hidden');
    }
    if (!e.target.closest('#export-btn') && !e.target.closest('#export-dropdown')) {
      $('#export-dropdown').classList.add('hidden');
    }
  });

  // Zoom controls
  $('#zoom-in').addEventListener('click', zoomIn);
  $('#zoom-out').addEventListener('click', zoomOut);
  $('#zoom-reset').addEventListener('click', zoomReset);
  $('#rotate-label').addEventListener('click', rotateLabel);

  // Mobile properties panel toggle
  const propsPanel = $('#props-panel');
  const propsBackdrop = $('#props-backdrop');
  const propsToggle = $('#props-toggle');
  const propsClose = $('#props-close');

  function openPropsPanel() {
    propsPanel.classList.add('panel-open');
    propsBackdrop.classList.add('backdrop-visible');
  }

  function closePropsPanel() {
    propsPanel.classList.remove('panel-open');
    propsBackdrop.classList.remove('backdrop-visible');
  }

  if (propsToggle) {
    propsToggle.addEventListener('click', openPropsPanel);
  }
  if (propsClose) {
    propsClose.addEventListener('click', closePropsPanel);
  }
  if (propsBackdrop) {
    propsBackdrop.addEventListener('click', closePropsPanel);
  }

  // Properties panel - sizes and distances share one set of listeners (initMeasuring)
  $('#prop-rotation').addEventListener('change', (e) => {
    const el = getSelected();
    if (!el) return;
    saveHistory();
    modifyElement(el.id, { rotation: validateRotation(e.target.value) });
  });

  // Properties panel - text
  // Track input changes for history (saves on blur only if value changed)
  trackInputForHistory('#prop-text-content');
  $('#prop-text-content').addEventListener('input', (e) => {
    const id = state.selectedIds[0];
    if (id) modifyElement(id, { text: e.target.value });
  });
  trackInputForHistory('#prop-font-family');
  $('#prop-font-family').addEventListener('change', (e) => {
    const id = state.selectedIds[0];
    if (id) modifyElement(id, { fontFamily: e.target.value });
  });

  // Local fonts button
  $('#add-system-fonts-btn')?.addEventListener('click', async () => {
    await loadLocalFonts();
  });
  $$('.align-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = state.selectedIds[0];
      if (id) {
        modifyElement(id, { align: btn.dataset.align });
        $$('.align-btn').forEach(b => {
          b.classList.toggle('bg-gray-100', b === btn);
          setAriaChecked(b, b === btn);
        });
      }
    });
  });

  // Vertical alignment buttons
  $$('.valign-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = state.selectedIds[0];
      if (id) {
        modifyElement(id, { verticalAlign: btn.dataset.valign });
        $$('.valign-btn').forEach(b => {
          b.classList.toggle('bg-gray-100', b === btn);
          setAriaChecked(b, b === btn);
        });
      }
    });
  });

  // Create binding context for property panel controls
  const bindCtx = createBindingContext(state, getSelected, modifyElement);

  // === TEXT ELEMENT BINDINGS ===
  // Checkboxes
  bindCheckbox('#prop-no-wrap', 'noWrap', 'text', bindCtx);
  bindCheckbox('#prop-clip-overflow', 'clipOverflow', 'text', bindCtx);
  bindCheckbox('#prop-auto-scale', 'autoScale', 'text', bindCtx);

  // Font style toggle buttons
  bindToggleButton('#style-bold', 'fontWeight', 'text', bindCtx);
  bindToggleButton('#style-italic', 'fontStyle', 'text', bindCtx);
  bindToggleButton('#style-underline', 'textDecoration', 'text', bindCtx);

  // Button groups
  bindButtonGroup('.bg-btn', 'background', 'bg', 'text', bindCtx);
  bindButtonGroup('.color-btn', 'color', 'color', 'text', bindCtx);

  // === SHAPE ELEMENT BINDINGS ===
  // Shape type dropdown (with special handling for corner radius visibility)
  bindSelect('#prop-shape-type', 'shapeType', 'shape', bindCtx, (value) => {
    $('#prop-corner-radius-group').classList.toggle('hidden', value !== 'rectangle');
  });

  // Shape fill and stroke
  bindSelect('#shape-fill', 'fill', 'shape', bindCtx);
  bindButtonGroup('.stroke-btn', 'stroke', 'stroke', 'shape', bindCtx);

  // Properties panel - image
  $('#prop-replace-image').addEventListener('click', () => $('#prop-image-input').click());
  $('#prop-image-input').addEventListener('change', async (e) => {
    const id = state.selectedIds[0];
    const file = e.target.files[0];
    if (file && id) {
      // Validate file
      const validation = validateImageFile(file);
      if (!validation.valid) {
        showToast(validation.error, 'error');
        e.target.value = '';
        return;
      }
      try {
        const { dataUrl } = await state.renderer.loadImageFile(file);
        modifyElement(id, { imageData: dataUrl });
        setStatus('Image replaced');
      } catch (err) {
        logError(err, 'replaceImage');
        showToast("Couldn't read that image. Try a PNG or JPG.", 'error');
      }
      e.target.value = '';
    }
  });

  // Image scale slider
  const applyImageScale = (scalePercent) => {
    const element = getSelected();
    if (element && element.type === 'image') {
      const scale = scalePercent / 100;
      const newWidth = element.naturalWidth * scale;
      const newHeight = element.naturalHeight * scale;
      // Keep centered on current center point
      const cx = element.x + element.width / 2;
      const cy = element.y + element.height / 2;
      modifyElement(element.id, {
        width: newWidth,
        height: newHeight,
        x: cx - newWidth / 2,
        y: cy - newHeight / 2,
      });
    }
  };

  // Track slider: save snapshot on mousedown, push to history on mouseup if changed
  let sliderSnapshot = null;
  $('#prop-image-scale').addEventListener('mousedown', () => {
    if (state.selectedIds[0]) {
      sliderSnapshot = snapshotElements();
    }
  });
  $('#prop-image-scale').addEventListener('input', (e) => {
    const scale = parseInt(e.target.value);
    $('#prop-image-scale-input').value = scale;
    applyImageScale(scale);
  });
  $('#prop-image-scale').addEventListener('mouseup', () => {
    if (sliderSnapshot) {
      const currentState = JSON.stringify(state.elements);
      if (currentState !== JSON.stringify(sliderSnapshot)) {
        // Push old state to history
        if (state.historyIndex < state.history.length - 1) {
          state.history = state.history.slice(0, state.historyIndex + 1);
        }
        state.history.push(sliderSnapshot);
        if (state.history.length > HISTORY.MAX_SIZE) {
          state.history.shift();
        } else {
          state.historyIndex++;
        }
        updateUndoRedoButtons();
      }
      sliderSnapshot = null;
    }
  });

  trackInputForHistory('#prop-image-scale-input');
  $('#prop-image-scale-input').addEventListener('change', (e) => {
    const scale = Math.max(IMAGE.MIN_SCALE, Math.min(IMAGE.MAX_SCALE, parseInt(e.target.value) || IMAGE.DEFAULT_SCALE));
    $('#prop-image-scale').value = scale;
    $('#prop-image-scale-input').value = scale;
    applyImageScale(scale);
  });

  // Lock aspect ratio checkbox
  $('#prop-image-lock-ratio').addEventListener('change', (e) => {
    const element = getSelected();
    if (element && element.type === 'image') {
      saveHistory();
      modifyElement(element.id, { lockAspectRatio: e.target.checked });
    }
  });

  // Reset image to native size
  $('#prop-image-reset').addEventListener('click', () => {
    const element = getSelected();
    if (element && element.type === 'image') {
      saveHistory();
      const cx = element.x + element.width / 2;
      const cy = element.y + element.height / 2;
      modifyElement(element.id, {
        width: element.naturalWidth,
        height: element.naturalHeight,
        x: cx - element.naturalWidth / 2,
        y: cy - element.naturalHeight / 2,
      });
      setStatus('Image reset to native size');
    }
  });

  // Dithering select
  $('#prop-image-dither').addEventListener('change', (e) => {
    const element = getSelected();
    if (element && element.type === 'image') {
      saveHistory();
      modifyElement(element.id, { dither: e.target.value });
    }
  });

  // Brightness slider
  let brightnessSnapshot = null;
  $('#prop-image-brightness').addEventListener('mousedown', () => {
    if (state.selectedIds[0]) {
      brightnessSnapshot = snapshotElements();
    }
  });
  $('#prop-image-brightness').addEventListener('input', (e) => {
    const value = parseInt(e.target.value);
    $('#prop-image-brightness-input').value = value;
    const element = getSelected();
    if (element && element.type === 'image') {
      modifyElement(element.id, { brightness: value });
    }
  });
  $('#prop-image-brightness').addEventListener('mouseup', () => {
    if (brightnessSnapshot) {
      const currentState = JSON.stringify(state.elements);
      if (currentState !== JSON.stringify(brightnessSnapshot)) {
        if (state.historyIndex < state.history.length - 1) {
          state.history = state.history.slice(0, state.historyIndex + 1);
        }
        state.history.push(brightnessSnapshot);
        if (state.history.length > HISTORY.MAX_SIZE) {
          state.history.shift();
        } else {
          state.historyIndex++;
        }
        updateUndoRedoButtons();
      }
      brightnessSnapshot = null;
    }
  });
  trackInputForHistory('#prop-image-brightness-input');
  $('#prop-image-brightness-input').addEventListener('change', (e) => {
    const value = Math.max(-100, Math.min(100, parseInt(e.target.value) || 0));
    $('#prop-image-brightness').value = value;
    $('#prop-image-brightness-input').value = value;
    const element = getSelected();
    if (element && element.type === 'image') {
      modifyElement(element.id, { brightness: value });
    }
  });

  // Contrast slider
  let contrastSnapshot = null;
  $('#prop-image-contrast').addEventListener('mousedown', () => {
    if (state.selectedIds[0]) {
      contrastSnapshot = snapshotElements();
    }
  });
  $('#prop-image-contrast').addEventListener('input', (e) => {
    const value = parseInt(e.target.value);
    $('#prop-image-contrast-input').value = value;
    const element = getSelected();
    if (element && element.type === 'image') {
      modifyElement(element.id, { contrast: value });
    }
  });
  $('#prop-image-contrast').addEventListener('mouseup', () => {
    if (contrastSnapshot) {
      const currentState = JSON.stringify(state.elements);
      if (currentState !== JSON.stringify(contrastSnapshot)) {
        if (state.historyIndex < state.history.length - 1) {
          state.history = state.history.slice(0, state.historyIndex + 1);
        }
        state.history.push(contrastSnapshot);
        if (state.history.length > HISTORY.MAX_SIZE) {
          state.history.shift();
        } else {
          state.historyIndex++;
        }
        updateUndoRedoButtons();
      }
      contrastSnapshot = null;
    }
  });
  trackInputForHistory('#prop-image-contrast-input');
  $('#prop-image-contrast-input').addEventListener('change', (e) => {
    const value = Math.max(-100, Math.min(100, parseInt(e.target.value) || 0));
    $('#prop-image-contrast').value = value;
    $('#prop-image-contrast-input').value = value;
    const element = getSelected();
    if (element && element.type === 'image') {
      modifyElement(element.id, { contrast: value });
    }
  });

  // Properties panel - barcode
  trackInputForHistory('#prop-barcode-data');
  $('#prop-barcode-data').addEventListener('input', (e) => {
    const id = state.selectedIds[0];
    if (!id) return;
    const selected = state.elements.find(el => el.id === id);
    const format = selected?.barcodeFormat || 'CODE128';
    showBarcodeValidation(e.target, format);
    modifyElement(id, { barcodeData: e.target.value });
  });
  trackInputForHistory('#prop-barcode-format');
  $('#prop-barcode-format').addEventListener('change', (e) => {
    const id = state.selectedIds[0];
    if (!id) return;
    modifyElement(id, { barcodeFormat: e.target.value });
    // Re-validate data with new format
    showBarcodeValidation($('#prop-barcode-data'), e.target.value);
  });

  // Show text checkbox
  $('#prop-barcode-showtext').addEventListener('change', (e) => {
    const element = getSelected();
    if (element && element.type === 'barcode') {
      saveHistory();
      modifyElement(element.id, { showText: e.target.checked });
      // Show/hide text options
      $('#barcode-text-options')?.classList.toggle('hidden', !e.target.checked);
    }
  });

  // Barcode text font size

  // Barcode text bold
  $('#prop-barcode-bold').addEventListener('change', (e) => {
    const element = getSelected();
    if (element && element.type === 'barcode') {
      saveHistory();
      modifyElement(element.id, { textBold: e.target.checked });
    }
  });

  // Properties panel - QR
  trackInputForHistory('#prop-qr-data');
  $('#prop-qr-data').addEventListener('input', (e) => {
    const id = state.selectedIds[0];
    if (!id) return;
    const result = validateQRData(e.target.value);
    const invalid = !result.valid && e.target.value.length > 0;
    e.target.classList.toggle('border-red-300', invalid);
    if (invalid) showFieldError(e.target, 'qr-data-error', result.error);
    else clearFieldError(e.target, 'qr-data-error');
    // Raw payload edit: keep the structured content in sync (falls back to
    // plain text when the payload doesn't match a known format exactly)
    modifyElement(id, { qrData: e.target.value, qrContent: parsePayload(e.target.value) });
  });
  setupQRPanelHandlers();


  // Canvas pointer events (for mouse and non-iOS touch)
  canvas.addEventListener('pointerdown', handleCanvasPointerDown, { passive: false });
  canvas.addEventListener('pointermove', handleCanvasPointerMove, { passive: false });
  canvas.addEventListener('pointerup', handleCanvasPointerUp);
  canvas.addEventListener('pointercancel', handleCanvasPointerCancel);
  canvas.addEventListener('pointerleave', handleCanvasPointerUp);

  // Touch events as fallback for iOS Safari (which has quirky Pointer Events)
  canvas.addEventListener('touchstart', handleCanvasTouchStart, { passive: false });
  canvas.addEventListener('touchmove', handleCanvasTouchMove, { passive: false });
  canvas.addEventListener('touchend', handleCanvasTouchEnd, { passive: false });
  canvas.addEventListener('touchcancel', handleCanvasTouchCancel, { passive: false });

  // Native double-click for inline text editing (mouse only)
  canvas.addEventListener('dblclick', (e) => {
    const pos = getCanvasPos(e);
    const clickedElement = getElementAtCanvasPoint(pos.x, pos.y);
    if (clickedElement?.type === 'text') {
      e.preventDefault();
      e.stopPropagation();
      startInlineEdit(clickedElement.id);
    }
  });

  // Inline text editor events
  const inlineEditor = $('#inline-text-editor');

  // Real-time sync as user types
  inlineEditor.addEventListener('input', (e) => {
    if (state.editingTextId) {
      modifyElement(state.editingTextId, { text: e.target.value });
      growNewTextBox();
    }
  });

  // Handle Escape to cancel, Enter for single-line exit
  inlineEditor.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      stopInlineEdit(false); // Cancel - revert to original
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      const element = state.elements.find(el => el.id === state.editingTextId);
      if (element?.noWrap) {
        e.preventDefault();
        stopInlineEdit(true); // Save and exit for single-line text
      }
    }
  });

  // Blur saves and exits (with delay to prevent immediate close)
  inlineEditor.addEventListener('blur', () => {
    const editingId = state.editingTextId;
    setTimeout(() => {
      // Only end the session that lost focus (a new one may have started)
      if (state.editingTextId && state.editingTextId === editingId &&
          document.activeElement !== inlineEditor) {
        stopInlineEdit(true);
      }
    }, 150);
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', handleKeyDown);
  document.addEventListener('paste', handlePasteEvent);

  // Template toolbar button - toggle template panel
  $('#template-toolbar-btn').addEventListener('click', toggleTemplatePanel);

  // Template panel close button
  $('#template-panel-close').addEventListener('click', () => {
    $('#template-panel').classList.add('hidden');
  });

  // Template panel: Manage Data button opens the dialog
  $('#template-manage-data').addEventListener('click', showTemplateDataDialog);

  // Template data dialog close
  $('#template-data-close').addEventListener('click', hideTemplateDataDialog);
  $('#template-data-dialog').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) hideTemplateDataDialog();
  });

  // Template quick actions (properties panel)
  $('#template-quick-preview').addEventListener('click', showPreviewDialog);
  $('#template-quick-print').addEventListener('click', handleBatchPrint);

  // Template data actions
  $('#template-import-csv').addEventListener('click', () => $('#template-csv-input').click());
  $('#template-csv-input').addEventListener('change', (e) => {
    if (e.target.files[0]) {
      handleCSVFileImport(e.target.files[0]);  // Validation inside function
      e.target.value = '';
    }
  });
  $('#template-add-row').addEventListener('click', () => addTemplateRecord());
  $('#template-clear-all').addEventListener('click', () => {
    if (confirm('Clear all template data?')) {
      clearTemplateData();
    }
  });

  // Template preview
  $('#template-preview-btn').addEventListener('click', () => {
    hideTemplateDataDialog();
    showPreviewDialog();
  });
  $('#template-print-btn').addEventListener('click', handleBatchPrint);

  // Insert field buttons
  ['text', 'barcode', 'qr'].forEach(type => {
    // Toggle dropdown on button click
    $(`#insert-field-${type}`).addEventListener('click', (e) => {
      e.stopPropagation();
      toggleFieldDropdown(type);
    });

    // Handle new field input (Enter key)
    $(`#new-field-${type}`).addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        createAndInsertField(type, e.target.value);
      }
    });

    // Handle clicking on existing field options (delegated)
    $(`#field-list-${type}`).addEventListener('click', (e) => {
      const fieldOption = e.target.closest('.field-option');
      if (fieldOption) {
        const fieldName = fieldOption.dataset.field;
        insertFieldIntoInput(type, fieldName);
      }
    });
  });

  // Close dropdowns when clicking outside
  document.addEventListener('click', (e) => {
    if (!e.target.closest('[id^="field-dropdown-"]') && !e.target.closest('[id^="insert-field-"]')) {
      $$('[id^="field-dropdown-"]').forEach(d => d.classList.add('hidden'));
    }
  });

  // Expression insertion dropdown (date/time)
  $('#insert-expr-text')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const dropdown = $('#expr-dropdown-text');
    // Close field dropdowns
    $$('[id^="field-dropdown-"]').forEach(d => d.classList.add('hidden'));
    dropdown.classList.toggle('hidden');
  });

  // Handle expression option clicks
  $$('#expr-dropdown-text .expr-option').forEach(btn => {
    btn.addEventListener('click', () => {
      const expr = btn.dataset.expr;
      const textarea = $('#prop-text-content');
      if (textarea && expr) {
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const text = textarea.value;
        textarea.value = text.substring(0, start) + expr + text.substring(end);
        textarea.setSelectionRange(start + expr.length, start + expr.length);
        textarea.focus();
        // Trigger change event to update element
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
      }
      $('#expr-dropdown-text').classList.add('hidden');
    });
  });

  // Close expression dropdown when clicking outside
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#expr-dropdown-text') && !e.target.closest('#insert-expr-text')) {
      $('#expr-dropdown-text')?.classList.add('hidden');
    }
  });

  // Close mobile field dropdowns when clicking outside
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.mobile-field-btn') && !e.target.closest('.mobile-field-dropdown')) {
      $$('.mobile-field-dropdown').forEach(d => d.classList.add('hidden'));
    }
  });

  // Preview dialog
  $('#preview-close').addEventListener('click', hidePreviewDialog);
  $('#preview-dialog').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) hidePreviewDialog();
  });
  $('#preview-print-selected').addEventListener('click', () => {
    hidePreviewDialog();
    handleBatchPrint();
  });

  // Full preview dialog
  $('#full-preview-close').addEventListener('click', hideFullPreview);
  $('#full-preview-dialog').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) hideFullPreview();
  });
  $('#full-preview-prev').addEventListener('click', () => navigatePreview(-1));
  $('#full-preview-next').addEventListener('click', () => navigatePreview(1));
  $('#full-preview-include').addEventListener('change', (e) => {
    const idx = state.currentPreviewIndex;
    if (e.target.checked) {
      if (!state.selectedRecords.includes(idx)) {
        state.selectedRecords.push(idx);
        state.selectedRecords.sort((a, b) => a - b);
      }
    } else {
      state.selectedRecords = state.selectedRecords.filter(i => i !== idx);
    }
  });
  $('#full-preview-print').addEventListener('click', handlePrintSinglePreview);

  // Initial render
  render();

  // Detect template fields on load
  detectTemplateFields();

  // Bring back the last working label (enables autosave from here on)
  restoreAutosave();
  // Fit once layout has settled (fonts/panels can shift the stage size)
  requestAnimationFrame(() => fitLabelToStage());

  // Show info dialog on first visit
  if (shouldShowInfoOnLoad()) {
    showInfoDialog();
  }

  // Initialize mobile UI
  initMobileUI();

  // Initialize printer model prompt listeners
  initPrinterModelPrompt();

  // Cleanup on page unload
  window.addEventListener('beforeunload', () => {
    // Destroy renderer to clean up caches
    if (state.renderer) {
      state.renderer.destroy();
    }
    // Disconnect transport if connected
    if (state.transport && state.transport.connected) {
      state.transport.disconnect();
    }
  });

  console.log('Phomymo Label Designer initialized');
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', init);
