/**
 * Web Bluetooth shim backed by the local Phomymo bridge
 *
 * Browsers without Web Bluetooth (Firefox, Safari, Brave by default) can
 * still print by running bridge/phomymo-bridge.mjs, which talks to the
 * operating system's Bluetooth stack and exposes it over a WebSocket on
 * 127.0.0.1. BridgeBluetooth implements the subset of `navigator.bluetooth`
 * that ble.js uses, so the BLE transport logic runs unchanged on top of it.
 *
 * Since there is no browser-provided device chooser, requestDevice() shows
 * a self-contained in-app picker.
 */

const DEFAULT_PORT = 8787;
const BASE_UUID_TAIL = '-0000-1000-8000-00805f9b34fb';
const PROBE_TIMEOUT_MS = 1500;

const REQUEST_TIMEOUTS = {
  connect: 30000,
  discover: 30000,
  default: 15000,
};

/**
 * Normalize a Web Bluetooth UUID (number alias like 0xff00, short or full
 * string) to the canonical full 128-bit lowercase form.
 */
export function normalizeUuid(uuid) {
  if (typeof uuid === 'number') return `${uuid.toString(16).padStart(8, '0')}${BASE_UUID_TAIL}`;
  const raw = String(uuid).trim().toLowerCase().replace(/^0x/, '');
  const hex = raw.replace(/-/g, '');
  if (/^[0-9a-f]{4}$/.test(hex)) return `0000${hex}${BASE_UUID_TAIL}`;
  if (/^[0-9a-f]{8}$/.test(hex)) return `${hex}${BASE_UUID_TAIL}`;
  if (/^[0-9a-f]{32}$/.test(hex)) {
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return raw;
}

function domError(name, message) {
  try {
    return new DOMException(message, name);
  } catch {
    const err = new Error(message);
    err.name = name;
    return err;
  }
}

function toBytes(data) {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  throw new TypeError('Value must be an ArrayBuffer or ArrayBufferView');
}

function bytesToBase64(bytes) {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function base64ToDataView(b64) {
  const binary = atob(b64 || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  // Fresh buffer: callers read `value.buffer` directly
  return new DataView(bytes.buffer);
}

function isLoopbackHost(hostname) {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1';
}

/**
 * Open a WebSocket to `url`, say hello, and resolve with { ws, info }.
 * Rejects on error, close or timeout.
 */
function openBridgeSocket(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    let ws;
    try {
      ws = new WebSocket(url);
    } catch (e) {
      reject(e);
      return;
    }
    let settled = false;
    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ws.removeEventListener('open', onOpen);
      ws.removeEventListener('message', onMessage);
      ws.removeEventListener('error', onFail);
      ws.removeEventListener('close', onFail);
      if (err) {
        try { ws.close(); } catch { /* ignore */ }
        reject(err);
      } else {
        resolve(value);
      }
    };
    const timer = setTimeout(() => finish(domError('NetworkError', 'Bridge did not answer in time')), timeoutMs);
    const onOpen = () => ws.send(JSON.stringify({ id: 0, op: 'hello' }));
    const onMessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id === 0 && msg.ok && msg.result?.name === 'phomymo-bridge') finish(null, { ws, info: msg.result });
      else if (msg.id === 0) finish(domError('NetworkError', 'Not a Phomymo bridge'));
    };
    const onFail = () => finish(domError('NetworkError', 'Could not reach the Phomymo bridge'));
    ws.addEventListener('open', onOpen);
    ws.addEventListener('message', onMessage);
    ws.addEventListener('error', onFail);
    ws.addEventListener('close', onFail);
  });
}

// =============================================================================
// Web Bluetooth object model
// =============================================================================

class BridgeCharacteristic extends EventTarget {
  constructor(service, uuid, properties) {
    super();
    this.service = service;
    this.uuid = uuid;
    this.properties = Object.freeze({
      broadcast: false,
      read: false,
      writeWithoutResponse: false,
      write: false,
      notify: false,
      indicate: false,
      authenticatedSignedWrites: false,
      reliableWrite: false,
      writableAuxiliaries: false,
      ...properties,
    });
    this.value = null;
  }

  get _target() {
    const device = this.service.device;
    return { deviceId: device.id, service: this.service.uuid, characteristic: this.uuid };
  }

  _bridge() {
    const device = this.service.device;
    if (!device.gatt.connected) {
      throw domError('NetworkError', 'GATT Server is disconnected. Cannot perform GATT operations.');
    }
    return device._bluetooth;
  }

  async _write(data, withResponse) {
    const bytes = toBytes(data);
    await this._bridge()._request('write', { ...this._target, data: bytesToBase64(bytes), withResponse });
  }

  writeValue(data) { return this._write(data, true); }
  writeValueWithResponse(data) { return this._write(data, true); }
  writeValueWithoutResponse(data) { return this._write(data, false); }

  async readValue() {
    const result = await this._bridge()._request('read', this._target);
    this.value = base64ToDataView(result?.data);
    return this.value;
  }

  async startNotifications() {
    await this._bridge()._request('subscribe', this._target);
    return this;
  }

  async stopNotifications() {
    await this._bridge()._request('unsubscribe', this._target);
    return this;
  }

  _handleNotify(b64) {
    this.value = base64ToDataView(b64);
    this.dispatchEvent(new Event('characteristicvaluechanged', { bubbles: false }));
  }
}

class BridgeService {
  constructor(device, uuid, characteristics) {
    this.device = device;
    this.uuid = uuid;
    this.isPrimary = true;
    this._characteristics = new Map();
    for (const c of characteristics || []) {
      const cuuid = normalizeUuid(c.uuid);
      this._characteristics.set(cuuid, new BridgeCharacteristic(this, cuuid, c.properties));
    }
  }

  async getCharacteristic(uuid) {
    const key = normalizeUuid(uuid);
    const chr = this._characteristics.get(key);
    if (!chr) throw domError('NotFoundError', `No Characteristics matching UUID ${key} found in Service with UUID ${this.uuid}.`);
    return chr;
  }

  async getCharacteristics(uuid) {
    if (uuid === undefined) return [...this._characteristics.values()];
    return [await this.getCharacteristic(uuid)];
  }
}

class BridgeGATTServer {
  constructor(device) {
    this.device = device;
    this.connected = false;
    this._services = new Map();
  }

  async connect() {
    const bt = this.device._bluetooth;
    await bt._ensureOpen();
    await bt._request('connect', { deviceId: this.device.id });
    try {
      const { services } = await bt._request('discover', { deviceId: this.device.id });
      this._services = new Map();
      for (const s of services || []) {
        const uuid = normalizeUuid(s.uuid);
        this._services.set(uuid, new BridgeService(this.device, uuid, s.characteristics));
      }
    } catch (e) {
      bt._request('disconnect', { deviceId: this.device.id }).catch(() => {});
      throw e;
    }
    this.connected = true;
    return this;
  }

  disconnect() {
    if (!this.connected) return;
    this.device._bluetooth._request('disconnect', { deviceId: this.device.id }).catch(() => {});
    this.device._markDisconnected();
  }

  async getPrimaryService(uuid) {
    if (!this.connected) throw domError('NetworkError', 'GATT Server is disconnected. Cannot retrieve services.');
    const key = normalizeUuid(uuid);
    const svc = this._services.get(key);
    if (!svc) throw domError('NotFoundError', `No Services matching UUID ${key} found in Device.`);
    return svc;
  }

  async getPrimaryServices(uuid) {
    if (!this.connected) throw domError('NetworkError', 'GATT Server is disconnected. Cannot retrieve services.');
    if (uuid === undefined) return [...this._services.values()];
    return [await this.getPrimaryService(uuid)];
  }
}

class BridgeDevice extends EventTarget {
  constructor(bluetooth, id, name) {
    super();
    this._bluetooth = bluetooth;
    this.id = id;
    this.name = name || undefined;
    this.gatt = new BridgeGATTServer(this);
  }

  _markDisconnected() {
    if (!this.gatt.connected) return;
    this.gatt.connected = false;
    // Like Chrome, deliver the event asynchronously
    setTimeout(() => this.dispatchEvent(new Event('gattserverdisconnected')), 0);
  }

  _findCharacteristic(serviceUuid, charUuid) {
    const svc = this.gatt._services.get(normalizeUuid(serviceUuid));
    return svc?._characteristics.get(normalizeUuid(charUuid)) || null;
  }
}

// =============================================================================
// navigator.bluetooth replacement
// =============================================================================

export class BridgeBluetooth extends EventTarget {
  /**
   * @param {string} url - Bridge WebSocket URL, e.g. ws://127.0.0.1:8787/bridge
   * @param {Object} [info] - hello response from a successful probe
   */
  constructor(url, info = null) {
    super();
    this.url = url;
    this.info = info;
    this.adapterState = info?.adapterState || 'unknown';
    this._ws = null;
    this._opening = null;
    this._nextId = 1;
    this._pending = new Map();
    this._devices = new Map();
    this._scanListener = null;
  }

  /** WebSocket URLs to try, most likely first. */
  static candidateUrls() {
    const urls = [];
    const loc = globalThis.location;
    // When the page is served by the bridge itself, use the same origin
    if (loc && /^https?:$/.test(loc.protocol) && isLoopbackHost(loc.hostname)) {
      urls.push(`${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}/bridge`);
    }
    const fallback = `ws://127.0.0.1:${DEFAULT_PORT}/bridge`;
    if (!urls.includes(fallback)) urls.push(fallback);
    return urls;
  }

  /**
   * Find a running bridge.
   * @param {string} [url] - Only try this URL (default: candidateUrls())
   * @param {number} [timeoutMs] - Per-attempt timeout
   * @returns {Promise<{url: string, info: Object}|null>} null when none is reachable
   */
  static async probe(url, timeoutMs = PROBE_TIMEOUT_MS) {
    const urls = url ? [url] : BridgeBluetooth.candidateUrls();
    for (const candidate of urls) {
      try {
        const { ws, info } = await openBridgeSocket(candidate, timeoutMs);
        ws.close();
        return { url: candidate, info };
      } catch {
        // try the next candidate
      }
    }
    return null;
  }

  get isOpen() {
    return this._ws?.readyState === WebSocket.OPEN;
  }

  async _ensureOpen() {
    if (this.isOpen) return;
    if (!this._opening) {
      this._opening = openBridgeSocket(this.url, 3000)
        .then(({ ws, info }) => {
          this.info = info;
          this.adapterState = info.adapterState;
          this._attach(ws);
        })
        .catch(() => {
          throw domError('NetworkError', 'The Phomymo bridge is not running. Start it and try again.');
        })
        .finally(() => { this._opening = null; });
    }
    await this._opening;
  }

  _attach(ws) {
    this._ws = ws;
    ws.addEventListener('message', (ev) => this._onMessage(ev));
    ws.addEventListener('close', () => {
      if (this._ws !== ws) return;
      this._ws = null;
      const err = domError('NetworkError', 'Lost connection to the Phomymo bridge.');
      for (const { reject, timer } of this._pending.values()) {
        clearTimeout(timer);
        reject(err);
      }
      this._pending.clear();
      for (const device of this._devices.values()) device._markDisconnected();
      if (this._scanListener) this._scanListener({ type: 'error', error: err });
      this.dispatchEvent(new Event('bridgeclosed'));
    });
  }

  async _request(op, params = {}) {
    await this._ensureOpen();
    const id = this._nextId++;
    const timeoutMs = REQUEST_TIMEOUTS[op] || REQUEST_TIMEOUTS.default;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._pending.delete(id);
        reject(domError('NetworkError', `Bridge request "${op}" timed out`));
      }, timeoutMs);
      this._pending.set(id, { resolve, reject, timer });
      this._ws.send(JSON.stringify({ id, op, ...params }));
    });
  }

  _onMessage(ev) {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }

    if (msg.event) {
      switch (msg.event) {
        case 'device':
          this._scanListener?.({ type: 'device', device: msg.device });
          break;
        case 'notify': {
          const chr = this._devices.get(msg.deviceId)?._findCharacteristic(msg.service, msg.characteristic);
          chr?._handleNotify(msg.data);
          break;
        }
        case 'disconnected':
          this._devices.get(msg.deviceId)?._markDisconnected();
          break;
        case 'adapterState':
          this.adapterState = msg.state;
          this._scanListener?.({ type: 'adapterState', state: msg.state });
          this.dispatchEvent(new Event('availabilitychanged'));
          break;
      }
      return;
    }

    const pending = this._pending.get(msg.id);
    if (!pending) return;
    this._pending.delete(msg.id);
    clearTimeout(pending.timer);
    if (msg.ok) pending.resolve(msg.result);
    else pending.reject(domError(msg.error?.name || 'NetworkError', msg.error?.message || 'Bridge request failed'));
  }

  _getOrCreateDevice(id, name) {
    let device = this._devices.get(id);
    if (!device) {
      device = new BridgeDevice(this, id, name);
      this._devices.set(id, device);
    } else if (name && !device.name) {
      device.name = name;
    }
    return device;
  }

  /** Start scanning; `listener` receives {type:'device'|'adapterState'|'error', ...}. */
  async _startScan(listener) {
    this._scanListener = listener;
    return this._request('scan', {});
  }

  async _stopScan() {
    this._scanListener = null;
    if (this.isOpen) await this._request('stopScan').catch(() => {});
  }

  async getAvailability() {
    try {
      await this._ensureOpen();
      return this.adapterState === 'poweredOn';
    } catch {
      return false;
    }
  }

  /** Devices picked earlier in this page session. */
  async getDevices() {
    return [...this._devices.values()];
  }

  /**
   * Show the in-app device picker and resolve with the chosen device.
   * Rejects with NotFoundError when the user cancels, like Chrome.
   */
  async requestDevice(options = {}) {
    const filters = options.filters;
    const acceptAll = !!options.acceptAllDevices;
    if (acceptAll && filters) throw new TypeError("Cannot set both 'filters' and 'acceptAllDevices'.");
    if (!acceptAll && (!Array.isArray(filters) || filters.length === 0)) {
      throw new TypeError("Either 'filters' should be present or 'acceptAllDevices' should be true, but not both.");
    }
    await this._ensureOpen();
    const picked = await showDevicePicker(this, { filters: filters || [], acceptAllDevices: acceptAll });
    return this._getOrCreateDevice(picked.id, picked.name);
  }
}

// =============================================================================
// In-app device picker
// =============================================================================

function matchesFilter(device, filter) {
  if (filter.name !== undefined && device.name !== filter.name) return false;
  if (filter.namePrefix !== undefined && !(device.name || '').startsWith(filter.namePrefix)) return false;
  if (Array.isArray(filter.services) && filter.services.length) {
    const advertised = new Set((device.serviceUuids || []).map(normalizeUuid));
    if (!filter.services.every((s) => advertised.has(normalizeUuid(s)))) return false;
  }
  return filter.name !== undefined || filter.namePrefix !== undefined || !!filter.services?.length;
}

function signalLevel(rssi) {
  if (typeof rssi !== 'number') return 0;
  if (rssi >= -60) return 4;
  if (rssi >= -70) return 3;
  if (rssi >= -80) return 2;
  return 1;
}

const SIGNAL_LABELS = ['Unknown signal', 'Weak signal', 'Fair signal', 'Good signal', 'Excellent signal'];

const FOCUS_RING = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:ring-offset-2';

let pickerSeq = 0;

function showDevicePicker(bluetooth, { filters, acceptAllDevices }) {
  return new Promise((resolve, reject) => {
    const uid = `phomymo-picker-${++pickerSeq}`;
    const previouslyFocused = document.activeElement;
    const devices = new Map(); // id -> { id, name, rssi, serviceUuids, el }
    let showAll = acceptAllDevices;
    let selectedId = null;
    let closed = false;
    let hintTimer = null;
    let adapterProblem = null;
    let scanError = null;

    const overlay = document.createElement('div');
    overlay.className = 'fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-gray-900/50 backdrop-blur-sm';
    overlay.setAttribute('data-phomymo-device-picker', '');
    overlay.innerHTML = `
      <div role="dialog" aria-modal="true" aria-labelledby="${uid}-title" aria-describedby="${uid}-desc"
           class="bg-white rounded-xl shadow-2xl w-full max-w-md flex flex-col max-h-[85vh] overflow-hidden">
        <div class="px-5 pt-5 pb-3 flex items-start justify-between gap-4">
          <div class="min-w-0">
            <h2 id="${uid}-title" class="text-base font-semibold text-gray-900">Connect a printer</h2>
            <p id="${uid}-desc" class="text-sm text-gray-500 mt-0.5">Choose your printer. If it's missing, switch it on and keep it close.</p>
          </div>
          <button type="button" data-action="close" aria-label="Cancel"
                  class="-m-1 p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 ${FOCUS_RING}">
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
          </button>
        </div>
        <div class="px-5 pb-2 flex items-center justify-between gap-3 text-xs text-gray-500">
          <p class="flex items-center gap-2 min-w-0" role="status" aria-live="polite">
            <span data-role="spinner" class="w-3 h-3 flex-shrink-0 rounded-full border-2 border-gray-300 border-t-gray-700 animate-spin" aria-hidden="true"></span>
            <span data-role="status" class="truncate">Looking for printers…</span>
          </p>
          <label class="flex items-center gap-2 flex-shrink-0 cursor-pointer select-none text-gray-600">
            <input type="checkbox" data-role="show-all" class="w-4 h-4 rounded border-gray-300 text-gray-900 ${FOCUS_RING}">
            Show all devices
          </label>
        </div>
        <div class="px-3 pb-3 overflow-y-auto" style="min-height: 12rem">
          <ul role="listbox" aria-labelledby="${uid}-title" data-role="list" class="space-y-1"></ul>
          <div data-role="empty" class="px-4 py-8 text-center">
            <p data-role="empty-title" class="text-sm font-medium text-gray-700">Searching nearby…</p>
            <p data-role="empty-hint" class="text-xs text-gray-500 mt-1 hidden"></p>
          </div>
        </div>
        <div class="px-5 py-3 bg-gray-50 border-t border-gray-100 flex items-center justify-between gap-3">
          <p class="text-xs text-gray-400 truncate">via Phomymo bridge</p>
          <div class="flex items-center gap-2 flex-shrink-0">
            <button type="button" data-action="cancel"
                    class="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 ${FOCUS_RING}">Cancel</button>
            <button type="button" data-action="connect" disabled
                    class="px-4 py-2 text-sm font-medium text-white bg-gray-900 rounded-lg hover:bg-gray-800 disabled:opacity-40 disabled:cursor-not-allowed ${FOCUS_RING}">Connect</button>
          </div>
        </div>
      </div>`;

    const $ = (sel) => overlay.querySelector(sel);
    const dialog = $('[role="dialog"]');
    const list = $('[data-role="list"]');
    const statusEl = $('[data-role="status"]');
    const spinner = $('[data-role="spinner"]');
    const emptyEl = $('[data-role="empty"]');
    const emptyTitle = $('[data-role="empty-title"]');
    const emptyHint = $('[data-role="empty-hint"]');
    const showAllBox = $('[data-role="show-all"]');
    const connectBtn = $('[data-action="connect"]');
    showAllBox.checked = showAll;

    const isVisible = (d) => showAll || filters.some((f) => matchesFilter(d, f));
    const visibleDevices = () => [...devices.values()].filter(isVisible);

    function renderSignal(el, rssi) {
      const level = signalLevel(rssi);
      const label = typeof rssi === 'number' ? `${SIGNAL_LABELS[level]} (${rssi} dBm)` : SIGNAL_LABELS[0];
      const bars = el.querySelector('[data-role="signal"]');
      bars.setAttribute('title', label);
      bars.querySelectorAll('span').forEach((bar, i) => {
        bar.style.opacity = i < level ? '1' : '0.2';
      });
      el.querySelector('[data-role="signal-label"]').textContent = SIGNAL_LABELS[level];
    }

    function createRow(d) {
      const li = document.createElement('li');
      li.id = `${uid}-opt-${devices.size}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      li.tabIndex = -1;
      li.className = `flex items-center gap-3 px-3 py-2.5 rounded-lg cursor-pointer text-gray-900 hover:bg-gray-100 ${FOCUS_RING} focus-visible:ring-offset-0`;
      li.innerHTML = `
        <svg class="w-5 h-5 flex-shrink-0 opacity-60" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"/></svg>
        <span class="flex-1 min-w-0">
          <span data-role="name" class="block text-sm font-medium truncate"></span>
          <span data-role="id" class="block text-xs opacity-60 font-mono truncate"></span>
        </span>
        <span data-role="signal" class="flex items-end gap-0.5 h-4 flex-shrink-0" aria-hidden="true">
          <span class="w-1 rounded-sm bg-current" style="height:25%"></span>
          <span class="w-1 rounded-sm bg-current" style="height:50%"></span>
          <span class="w-1 rounded-sm bg-current" style="height:75%"></span>
          <span class="w-1 rounded-sm bg-current" style="height:100%"></span>
        </span>
        <span data-role="signal-label" class="sr-only"></span>`;
      li.addEventListener('click', () => select(d.id, true));
      li.addEventListener('dblclick', () => { select(d.id, true); choose(); });
      return li;
    }

    function updateRow(d) {
      // Device names come from radio advertisements: always set as text
      d.el.querySelector('[data-role="name"]').textContent = d.name || 'Unnamed device';
      d.el.querySelector('[data-role="id"]').textContent = d.id;
      renderSignal(d.el, d.rssi);
      d.el.classList.toggle('hidden', !isVisible(d));
    }

    function select(id, focus) {
      selectedId = id;
      for (const d of devices.values()) {
        const on = d.id === id;
        d.el.setAttribute('aria-selected', String(on));
        d.el.tabIndex = on ? 0 : -1;
        d.el.classList.toggle('bg-gray-900', on);
        d.el.classList.toggle('text-white', on);
        d.el.classList.toggle('hover:bg-gray-100', !on);
        d.el.classList.toggle('text-gray-900', !on);
      }
      if (id) list.setAttribute('aria-activedescendant', devices.get(id).el.id);
      else list.removeAttribute('aria-activedescendant');
      if (focus && id) devices.get(id).el.focus();
      connectBtn.disabled = !id;
    }

    function refresh() {
      const visible = visibleDevices();
      if (selectedId && !visible.some((d) => d.id === selectedId)) select(null);
      // Keep one row tabbable even before a selection is made
      if (!selectedId) visible.forEach((d, i) => { d.el.tabIndex = i === 0 ? 0 : -1; });

      const hidden = devices.size - visible.length;
      const hiddenText = hidden > 0 && !showAll ? ` · ${hidden} other device${hidden === 1 ? '' : 's'} hidden` : '';
      if (adapterProblem || scanError) {
        spinner.classList.add('hidden');
        statusEl.textContent = adapterProblem ? 'Bluetooth unavailable' : 'Scan stopped';
      } else {
        spinner.classList.remove('hidden');
        const noun = showAll ? 'device' : 'printer';
        statusEl.textContent = visible.length
          ? `Scanning… ${visible.length} ${noun}${visible.length === 1 ? '' : 's'} found${hiddenText}`
          : `Scanning…${hiddenText}`;
      }

      emptyEl.classList.toggle('hidden', visible.length > 0);
      if (adapterProblem) {
        emptyTitle.textContent = adapterProblem;
        emptyHint.textContent = 'The list fills in automatically once Bluetooth is on.';
        emptyHint.classList.remove('hidden');
      } else if (scanError) {
        emptyTitle.textContent = 'Could not scan for devices';
        emptyHint.textContent = scanError;
        emptyHint.classList.remove('hidden');
      }
    }

    function adapterMessage(state) {
      switch (state) {
        case 'poweredOn': return null;
        case 'poweredOff': return 'Bluetooth is turned off on this computer.';
        case 'unauthorized': return 'The bridge is not allowed to use Bluetooth. Check your system privacy settings.';
        case 'unsupported': return 'No Bluetooth adapter was found on this computer.';
        default: return 'Waiting for the Bluetooth adapter…';
      }
    }

    async function startScan() {
      scanError = null;
      try {
        await bluetooth._startScan(onScanEvent);
        adapterProblem = null;
      } catch (e) {
        if (closed) return;
        if (e.name === 'InvalidStateError') adapterProblem = adapterMessage(bluetooth.adapterState) || e.message;
        else scanError = e.message;
        // Keep listening so we can restart when the adapter powers on
        bluetooth._scanListener = onScanEvent;
      }
      refresh();
    }

    function onScanEvent(ev) {
      if (closed) return;
      if (ev.type === 'device') {
        const info = ev.device;
        let d = devices.get(info.id);
        if (!d) {
          d = { id: info.id, name: info.name, rssi: info.rssi, serviceUuids: info.serviceUuids || [] };
          d.el = createRow(d);
          devices.set(d.id, d);
          list.appendChild(d.el);
        } else {
          if (info.name) d.name = info.name;
          if (typeof info.rssi === 'number') d.rssi = info.rssi;
          if (info.serviceUuids?.length) d.serviceUuids = info.serviceUuids;
        }
        updateRow(d);
        refresh();
      } else if (ev.type === 'adapterState') {
        if (ev.state === 'poweredOn' && (adapterProblem || scanError)) startScan();
        else if (ev.state !== 'poweredOn') {
          adapterProblem = adapterMessage(ev.state);
          refresh();
        }
      } else if (ev.type === 'error') {
        scanError = ev.error?.message || 'Lost connection to the bridge.';
        refresh();
      }
    }

    function close() {
      if (closed) return false;
      closed = true;
      clearTimeout(hintTimer);
      document.removeEventListener('keydown', onKeyDown, true);
      bluetooth._stopScan();
      overlay.remove();
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') previouslyFocused.focus();
      return true;
    }

    function cancel() {
      if (close()) reject(domError('NotFoundError', 'User cancelled the requestDevice() chooser.'));
    }

    function choose() {
      const d = selectedId && devices.get(selectedId);
      if (!d || !isVisible(d)) return;
      if (close()) resolve({ id: d.id, name: d.name });
    }

    function moveSelection(delta) {
      const visible = visibleDevices();
      if (!visible.length) return;
      let idx = visible.findIndex((d) => d.id === selectedId);
      if (delta === 'first') idx = 0;
      else if (delta === 'last') idx = visible.length - 1;
      else idx = idx < 0 ? 0 : Math.min(visible.length - 1, Math.max(0, idx + delta));
      select(visible[idx].id, true);
    }

    function onKeyDown(e) {
      if (closed) return;
      // The picker is modal: keep app-wide shortcuts (Delete, arrows, Ctrl+Z...) from firing
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
        return;
      }
      if (e.key === 'Tab') {
        // Keep focus inside the dialog
        const focusables = [...dialog.querySelectorAll('button:not([disabled]), input, [role="option"][tabindex="0"]')]
          .filter((el) => el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
          e.preventDefault();
          first.focus();
        }
        return;
      }
      if (!list.contains(document.activeElement)) return;
      const keys = { ArrowDown: 1, ArrowUp: -1, Home: 'first', End: 'last' };
      if (e.key in keys) {
        e.preventDefault();
        moveSelection(keys[e.key]);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const d = [...devices.values()].find((x) => x.el === document.activeElement);
        if (d) select(d.id, true);
        if (e.key === 'Enter') choose();
      }
    }

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) cancel();
      const action = e.target.closest('[data-action]')?.getAttribute('data-action');
      if (action === 'close' || action === 'cancel') cancel();
      else if (action === 'connect') choose();
    });
    showAllBox.addEventListener('change', () => {
      showAll = showAllBox.checked;
      for (const d of devices.values()) updateRow(d);
      refresh();
    });
    document.addEventListener('keydown', onKeyDown, true);

    document.body.appendChild(overlay);
    // Focus the dialog itself; Tab then walks its controls
    dialog.tabIndex = -1;
    dialog.classList.add('focus:outline-none');
    dialog.focus({ preventScroll: true });

    hintTimer = setTimeout(() => {
      if (closed || visibleDevices().length || adapterProblem || scanError) return;
      emptyTitle.textContent = 'No printers found yet';
      emptyHint.textContent = 'Make sure the printer is switched on and not connected to the Phomemo phone app. You can also try “Show all devices”.';
      emptyHint.classList.remove('hidden');
    }, 8000);

    refresh();
    startScan();
  });
}
