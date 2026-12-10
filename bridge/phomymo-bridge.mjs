#!/usr/bin/env node
/**
 * Phomymo Bluetooth bridge
 *
 * Lets Phomymo print from browsers without Web Bluetooth (Firefox, Safari,
 * Brave...). It does two things on 127.0.0.1 only:
 *
 *   1. Serves the Phomymo web app (../src/web) so you can open
 *      http://localhost:8787 in any browser.
 *   2. Exposes a small JSON-over-WebSocket protocol at /bridge that the page's
 *      Web Bluetooth shim (src/web/bridge-bluetooth.js) uses to scan, connect,
 *      write and receive notifications via the operating system's Bluetooth
 *      stack (noble: WinRT on Windows, CoreBluetooth on macOS, HCI on Linux).
 *
 * Only pages from an allowlist of origins may open the WebSocket - otherwise
 * any website you visit could drive your Bluetooth devices.
 *
 * Protocol (one JSON object per WebSocket message):
 *   page -> bridge   { id, op, ...params }
 *   bridge -> page   { id, ok: true, result } | { id, ok: false, error: { name, message } }
 *   bridge -> page   { event, ... }   (unsolicited: device, notify, disconnected, adapterState)
 * UUIDs are always full 128-bit lowercase strings; binary data is base64.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
const VERSION = PKG.version;
const PROTOCOL_VERSION = 1;
const DEFAULT_PORT = 8787;
const WEB_ROOT = path.resolve(__dirname, '..', 'src', 'web');
const DEFAULT_REMOTE_ORIGINS = [
  'https://phomymo.affordablemagic.net',
  'https://alioun.github.io',
];

// =============================================================================
// CLI
// =============================================================================

const HELP = `Phomymo Bluetooth bridge ${VERSION}

Usage: node phomymo-bridge.mjs [options]

Options:
  --port <n>            Port to listen on (default ${DEFAULT_PORT}, loopback only)
  --allow-origin <url>  Also allow this web page origin to use the bridge
                        (repeatable, e.g. --allow-origin https://example.com)
  --mock                Simulate a Phomemo D30 instead of using real Bluetooth
  --open                Open the app in your default browser after starting
  --verbose             Log every bridge request
  --version             Print the version and exit
  -h, --help            Show this help
`;

function parseArgs(argv) {
  const opts = { port: DEFAULT_PORT, allowOrigins: [], mock: false, open: false, verbose: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const [flag, inline] = arg.startsWith('--') && arg.includes('=') ? arg.split(/=(.*)/s, 2) : [arg, undefined];
    const takeValue = () => {
      if (inline !== undefined) return inline;
      const v = argv[++i];
      if (v === undefined) fail(`${flag} needs a value`);
      return v;
    };
    switch (flag) {
      case '--port': {
        const n = Number(takeValue());
        if (!Number.isInteger(n) || n < 1 || n > 65535) fail('--port must be a number between 1 and 65535');
        opts.port = n;
        break;
      }
      case '--allow-origin': {
        const raw = takeValue();
        let origin;
        try {
          origin = new URL(raw).origin;
        } catch {
          fail(`--allow-origin: "${raw}" is not a valid URL (expected e.g. https://example.com)`);
        }
        if (origin === 'null') fail(`--allow-origin: "${raw}" has no usable origin`);
        opts.allowOrigins.push(origin);
        break;
      }
      case '--mock': opts.mock = true; break;
      case '--open': opts.open = true; break;
      case '--verbose': case '-v': opts.verbose = true; break;
      case '--version': console.log(VERSION); process.exit(0); break;
      case '--help': case '-h': console.log(HELP); process.exit(0); break;
      default: fail(`Unknown option: ${arg}\n\n${HELP}`);
    }
  }
  return opts;
}

function fail(message) {
  console.error(`phomymo-bridge: ${message}`);
  process.exit(2);
}

const opts = parseArgs(process.argv.slice(2));
const PORT = opts.port;

const ALLOWED_ORIGINS = new Set([
  `http://localhost:${PORT}`,
  `http://127.0.0.1:${PORT}`,
  `http://[::1]:${PORT}`,
  ...DEFAULT_REMOTE_ORIGINS,
  ...opts.allowOrigins,
]);
const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`, `[::1]:${PORT}`]);

const log = (...args) => console.log(`[${new Date().toLocaleTimeString()}]`, ...args);
const debug = (...args) => { if (opts.verbose) log(...args); };

// =============================================================================
// Helpers
// =============================================================================

const BASE_UUID_TAIL = '-0000-1000-8000-00805f9b34fb';

/** Normalize a UUID (noble short/undashed form, or a number) to full 128-bit lowercase. */
function normalizeUuid(uuid) {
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

function bridgeError(name, message) {
  const err = new Error(message);
  err.name = name;
  return err;
}

function withTimeout(promise, ms, what) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(bridgeError('NetworkError', `${what} timed out after ${ms / 1000}s`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

const hex = (buf, max = 16) => {
  const bytes = Array.from(buf.subarray(0, max), (b) => b.toString(16).padStart(2, '0')).join(' ');
  return buf.length > max ? `${bytes} ...` : bytes;
};

function propsObject(list) {
  const set = new Set(list || []);
  return {
    broadcast: set.has('broadcast'),
    read: set.has('read'),
    writeWithoutResponse: set.has('writeWithoutResponse'),
    write: set.has('write'),
    notify: set.has('notify'),
    indicate: set.has('indicate'),
    authenticatedSignedWrites: set.has('authenticatedSignedWrites'),
    reliableWrite: set.has('reliableWrite'),
    writableAuxiliaries: set.has('writableAuxiliaries'),
  };
}

// =============================================================================
// Bluetooth backends
//
// Both backends expose the same surface and emit:
//   'stateChange' (state), 'discover' ({ id, name, rssi, serviceUuids }),
//   'disconnect' (id), 'notify' (id, serviceUuid, charUuid, Buffer)
// =============================================================================

async function createNobleBackend() {
  let noble;
  try {
    ({ default: noble } = await import('@stoprocent/noble'));
  } catch (e) {
    console.error('\nCould not load the Bluetooth library (@stoprocent/noble).');
    console.error(`  ${e.message}`);
    console.error('\nDid you run "npm install" in the bridge folder? To try the bridge without');
    console.error('Bluetooth hardware, start it with --mock.\n');
    process.exit(1);
  }

  const backend = new EventEmitter();
  const peripherals = new Map(); // id -> noble Peripheral
  const gatt = new Map(); // id -> Map(serviceUuid -> { service, chars: Map(charUuid -> characteristic) })
  const dataHandlers = new Map(); // characteristic -> handler
  let scanning = false;

  backend.name = 'noble';
  Object.defineProperty(backend, 'state', { get: () => noble.state });

  noble.on('stateChange', (state) => {
    backend.emit('stateChange', state);
    // A powered-off adapter stops scans; resume when it comes back
    if (state === 'poweredOn' && scanning) {
      noble.startScanningAsync([], true).catch((e) => log('Could not resume scanning:', e.message));
    }
  });

  noble.on('discover', (p) => {
    peripherals.set(p.id, p);
    backend.emit('discover', {
      id: p.id,
      name: p.advertisement?.localName || null,
      rssi: typeof p.rssi === 'number' ? p.rssi : null,
      serviceUuids: (p.advertisement?.serviceUuids || []).map(normalizeUuid),
    });
  });

  function requirePoweredOn() {
    if (noble.state !== 'poweredOn') {
      throw bridgeError('InvalidStateError', `Bluetooth adapter is ${noble.state} - turn Bluetooth on and try again`);
    }
  }

  backend.startScan = async () => {
    scanning = true;
    if (noble.state !== 'poweredOn') {
      // Wait briefly for the adapter on first use; the scan resumes on stateChange anyway
      try { await noble.waitForPoweredOnAsync(3000); } catch { /* reported below */ }
    }
    requirePoweredOn();
    await noble.startScanningAsync([], true);
  };

  backend.stopScan = async () => {
    scanning = false;
    try { await noble.stopScanningAsync(); } catch { /* not scanning */ }
  };

  async function findPeripheral(id, timeoutMs = 8000) {
    if (peripherals.has(id)) return peripherals.get(id);
    // Unknown id (e.g. the bridge restarted): scan briefly for it
    requirePoweredOn();
    log(`Device ${id} not seen yet, scanning for it...`);
    const wasScanning = scanning;
    await noble.startScanningAsync([], true);
    try {
      return await new Promise((resolve, reject) => {
        const onDiscover = (p) => {
          if (p.id === id) { cleanup(); resolve(p); }
        };
        const timer = setTimeout(() => {
          cleanup();
          reject(bridgeError('NotFoundError', 'Printer not found - make sure it is switched on and nearby'));
        }, timeoutMs);
        const cleanup = () => { clearTimeout(timer); noble.removeListener('discover', onDiscover); };
        noble.on('discover', onDiscover);
      });
    } finally {
      if (!wasScanning && !scanning) await noble.stopScanningAsync().catch(() => {});
    }
  }

  function requireConnected(id) {
    const p = peripherals.get(id);
    if (!p || p.state !== 'connected') throw bridgeError('NetworkError', 'GATT Server is disconnected');
    return p;
  }

  function findChar(id, serviceUuid, charUuid) {
    requireConnected(id);
    const services = gatt.get(id);
    if (!services) throw bridgeError('InvalidStateError', 'Services not discovered yet');
    const svc = services.get(normalizeUuid(serviceUuid));
    if (!svc) throw bridgeError('NotFoundError', `No service ${serviceUuid}`);
    const chr = svc.chars.get(normalizeUuid(charUuid));
    if (!chr) throw bridgeError('NotFoundError', `No characteristic ${charUuid}`);
    return { chr, svcUuid: normalizeUuid(serviceUuid), chrUuid: normalizeUuid(charUuid) };
  }

  backend.connect = async (id) => {
    const p = await findPeripheral(id);
    if (!p._phomymoDisconnectHooked) {
      p._phomymoDisconnectHooked = true;
      p.on('disconnect', () => {
        const services = gatt.get(id);
        if (services) {
          for (const { chars } of services.values()) {
            for (const chr of chars.values()) {
              const h = dataHandlers.get(chr);
              if (h) { chr.removeListener('data', h); dataHandlers.delete(chr); }
            }
          }
        }
        gatt.delete(id);
        backend.emit('disconnect', id);
      });
    }
    if (p.state !== 'connected') {
      try {
        await withTimeout(p.connectAsync(), 20000, 'Connecting');
      } catch (e) {
        try { p.cancelConnect(); } catch { /* ignore */ }
        throw e.name === 'Error' ? bridgeError('NetworkError', `Connection failed: ${e.message}`) : e;
      }
    }
    return { id: p.id, name: p.advertisement?.localName || null };
  };

  backend.disconnect = async (id) => {
    const p = peripherals.get(id);
    if (p && p.state !== 'disconnected') await withTimeout(p.disconnectAsync(), 5000, 'Disconnecting').catch(() => {});
  };

  backend.discover = async (id) => {
    const p = requireConnected(id);
    const { services } = await withTimeout(p.discoverAllServicesAndCharacteristicsAsync(), 20000, 'Service discovery');
    const map = new Map();
    for (const s of services) {
      const chars = new Map();
      for (const c of s.characteristics || []) chars.set(normalizeUuid(c.uuid), c);
      map.set(normalizeUuid(s.uuid), { service: s, chars });
    }
    gatt.set(id, map);
    return [...map.entries()].map(([uuid, { chars }]) => ({
      uuid,
      characteristics: [...chars.entries()].map(([cuuid, c]) => ({ uuid: cuuid, properties: propsObject(c.properties) })),
    }));
  };

  backend.write = async (id, serviceUuid, charUuid, data, withResponse) => {
    const { chr } = findChar(id, serviceUuid, charUuid);
    await withTimeout(chr.writeAsync(data, !withResponse), 10000, 'Write');
  };

  backend.read = async (id, serviceUuid, charUuid) => {
    const { chr } = findChar(id, serviceUuid, charUuid);
    return withTimeout(chr.readAsync(), 10000, 'Read');
  };

  backend.subscribe = async (id, serviceUuid, charUuid) => {
    const { chr, svcUuid, chrUuid } = findChar(id, serviceUuid, charUuid);
    if (!dataHandlers.has(chr)) {
      const handler = (data, isNotification) => {
        if (isNotification === false) return; // result of a read, not a notification
        backend.emit('notify', id, svcUuid, chrUuid, data);
      };
      dataHandlers.set(chr, handler);
      chr.on('data', handler);
    }
    await withTimeout(chr.subscribeAsync(), 10000, 'Enabling notifications');
  };

  backend.unsubscribe = async (id, serviceUuid, charUuid) => {
    const { chr } = findChar(id, serviceUuid, charUuid);
    const h = dataHandlers.get(chr);
    if (h) { chr.removeListener('data', h); dataHandlers.delete(chr); }
    await withTimeout(chr.unsubscribeAsync(), 10000, 'Disabling notifications');
  };

  backend.shutdown = async () => {
    await backend.stopScan();
    for (const p of peripherals.values()) {
      if (p.state === 'connected' || p.state === 'connecting') {
        await withTimeout(p.disconnectAsync(), 2000, 'Disconnecting').catch(() => {});
      }
    }
    try { noble.stop(); } catch { /* ignore */ }
  };

  return backend;
}

/**
 * Simulated Bluetooth: a "D30" label printer plus two unrelated devices.
 * Accepts writes, answers 1F 11 xx status queries the way a real printer
 * does, and logs every print job's byte count.
 */
function createMockBackend() {
  const backend = new EventEmitter();
  backend.name = 'mock';
  backend.state = 'poweredOn';

  const FF = (short) => normalizeUuid(short);
  const devices = [
    {
      id: 'mock-d30-0001', name: 'D30', rssi: -56, appearAfter: 500,
      services: { [FF('ff00')]: {
        [FF('ff01')]: ['read', 'write'],
        [FF('ff02')]: ['write', 'writeWithoutResponse'],
        [FF('ff03')]: ['notify'],
      } },
    },
    { id: 'mock-tv-0002', name: 'Living Room TV', rssi: -78, appearAfter: 900, services: {} },
    { id: 'mock-anon-0003', name: null, rssi: -88, appearAfter: 1300, services: {} },
  ];
  const byId = new Map(devices.map((d) => [d.id, d]));
  const connected = new Set();
  const subscribed = new Set(); // `${id}|${char}`
  const job = { bytes: 0, writes: 0, timer: null, first: null };
  let totalBytes = 0;
  let scanTimer = null;
  let scanStart = 0;

  const delay = (ms) => new Promise((r) => setTimeout(r, ms));

  backend.startScan = async () => {
    if (scanTimer) return;
    scanStart = Date.now();
    const tick = () => {
      for (const d of devices) {
        if (Date.now() - scanStart < d.appearAfter) continue;
        const jitter = Math.round((Math.random() - 0.5) * 8);
        backend.emit('discover', { id: d.id, name: d.name, rssi: d.rssi + jitter, serviceUuids: [] });
      }
    };
    scanTimer = setInterval(tick, 400);
  };

  backend.stopScan = async () => {
    clearInterval(scanTimer);
    scanTimer = null;
  };

  function device(id) {
    const d = byId.get(id);
    if (!d) throw bridgeError('NotFoundError', `Unknown device ${id}`);
    return d;
  }

  function requireConnected(id) {
    const d = device(id);
    if (!connected.has(id)) throw bridgeError('NetworkError', 'GATT Server is disconnected');
    return d;
  }

  backend.connect = async (id) => {
    const d = device(id);
    if (!d.services[FF('ff00')]) throw bridgeError('NetworkError', `${d.name || id} refused the connection (not a printer)`);
    await delay(250);
    connected.add(id);
    log(`[mock] ${d.name} connected`);
    return { id, name: d.name };
  };

  backend.disconnect = async (id) => {
    if (!connected.delete(id)) return;
    for (const key of subscribed) if (key.startsWith(`${id}|`)) subscribed.delete(key);
    log(`[mock] ${device(id).name} disconnected`);
    setTimeout(() => backend.emit('disconnect', id), 10);
  };

  backend.discover = async (id) => {
    const d = requireConnected(id);
    await delay(50);
    return Object.entries(d.services).map(([uuid, chars]) => ({
      uuid,
      characteristics: Object.entries(chars).map(([cuuid, props]) => ({ uuid: cuuid, properties: propsObject(props) })),
    }));
  };

  function notify(id, bytes) {
    if (!subscribed.has(`${id}|${FF('ff03')}`)) return;
    setTimeout(() => backend.emit('notify', id, FF('ff00'), FF('ff03'), Buffer.from(bytes)), 15);
  }

  const QUERY_REPLIES = {
    0x08: { what: 'battery', reply: [0x1a, 0x04, 80] },
    0x11: { what: 'paper', reply: [0x1a, 0x06, 0x89] },
    0x07: { what: 'firmware', reply: [0x1a, 0x07, 1, 0, 7] },
    0x09: { what: 'serial', reply: [0x1a, 0x08, ...Buffer.from('MOCKD30-0001')] },
    0x12: { what: 'cover', reply: [0x1a, 0x05, 0x99] },
  };

  backend.write = async (id, serviceUuid, charUuid, data) => {
    const d = requireConnected(id);
    if (normalizeUuid(charUuid) !== FF('ff02')) {
      throw bridgeError('NotSupportedError', `Characteristic ${charUuid} is not writable`);
    }
    totalBytes += data.length;

    // A lone 3-byte 1F 11 xx write is a status query (or a setting such as media type)
    if (data.length === 3 && data[0] === 0x1f && data[1] === 0x11) {
      const q = QUERY_REPLIES[data[2]];
      if (q) {
        log(`[mock] ${d.name} <- ${q.what} query (${hex(data)}), replying ${hex(Buffer.from(q.reply))}`);
        notify(id, q.reply);
        return;
      }
    }

    // Everything else is treated as part of a print job; report it once writes go quiet
    if (job.writes === 0) job.first = Buffer.from(data);
    job.bytes += data.length;
    job.writes += 1;
    clearTimeout(job.timer);
    job.timer = setTimeout(() => {
      log(`[mock] ${d.name} received print job: ${job.bytes} bytes in ${job.writes} writes (starts ${hex(job.first, 12)}); total so far ${totalBytes} bytes`);
      if (job.bytes > 64) notify(id, [0x1a, 0x0f, 0x0c]); // "page complete"
      job.bytes = 0;
      job.writes = 0;
      job.first = null;
    }, 600);
    await delay(1);
  };

  backend.read = async (id) => {
    requireConnected(id);
    return Buffer.from([0x00]);
  };

  backend.subscribe = async (id, serviceUuid, charUuid) => {
    requireConnected(id);
    if (normalizeUuid(charUuid) !== FF('ff03')) {
      throw bridgeError('NotSupportedError', `Characteristic ${charUuid} does not support notifications`);
    }
    subscribed.add(`${id}|${normalizeUuid(charUuid)}`);
  };

  backend.unsubscribe = async (id, serviceUuid, charUuid) => {
    subscribed.delete(`${id}|${normalizeUuid(charUuid)}`);
  };

  backend.shutdown = async () => {
    await backend.stopScan();
    for (const id of [...connected]) await backend.disconnect(id);
  };

  return backend;
}

// =============================================================================
// Sessions (one per WebSocket / browser tab)
// =============================================================================

const sessions = new Set();
const deviceOwners = new Map(); // deviceId -> session
const deviceQueues = new Map(); // deviceId -> Promise (serializes GATT ops per device)
let backend;

function scanningSessions() {
  return [...sessions].filter((s) => s.scanning);
}

async function updateScanState() {
  const wanted = scanningSessions().length > 0;
  if (wanted) await backend.startScan();
  else await backend.stopScan();
}

function queueForDevice(deviceId, fn) {
  const prev = deviceQueues.get(deviceId) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  deviceQueues.set(deviceId, next);
  return next;
}

function matchesPrefixes(name, prefixes) {
  if (!prefixes || prefixes.length === 0) return true;
  return !!name && prefixes.some((p) => name.startsWith(p));
}

class Session {
  constructor(ws, origin) {
    this.ws = ws;
    this.origin = origin;
    this.scanning = false;
    this.namePrefixes = null;
    this.lastSent = new Map(); // deviceId -> { at, name }
    this.devices = new Set();
  }

  send(msg) {
    if (this.ws.readyState === 1) this.ws.send(JSON.stringify(msg));
  }

  async handle(raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return this.send({ id: null, ok: false, error: { name: 'SyntaxError', message: 'Invalid JSON' } });
    }
    const { id, op } = msg || {};
    debug(`<- ${op}`, msg.deviceId || '', msg.characteristic ? normalizeUuid(msg.characteristic).slice(0, 8) : '');
    try {
      const result = await this.dispatch(op, msg);
      this.send({ id, ok: true, result: result ?? null });
    } catch (e) {
      const name = e.name && e.name !== 'Error' ? e.name : 'NetworkError';
      debug(`!! ${op} failed: ${e.message}`);
      this.send({ id, ok: false, error: { name, message: e.message || String(e) } });
    }
  }

  requireOwned(deviceId) {
    if (typeof deviceId !== 'string' || !deviceId) throw bridgeError('TypeError', 'deviceId is required');
    if (deviceOwners.get(deviceId) !== this) throw bridgeError('NetworkError', 'GATT Server is disconnected');
  }

  async dispatch(op, msg) {
    switch (op) {
      case 'hello':
        return {
          name: 'phomymo-bridge',
          version: VERSION,
          protocol: PROTOCOL_VERSION,
          platform: process.platform,
          backend: backend.name,
          mock: backend.name === 'mock',
          adapterState: backend.state,
        };

      case 'scan': {
        this.namePrefixes = Array.isArray(msg.namePrefixes) ? msg.namePrefixes.map(String) : null;
        this.lastSent.clear();
        this.scanning = true;
        try {
          await updateScanState();
        } catch (e) {
          this.scanning = false;
          throw e;
        }
        log(`Scanning for devices (${this.origin})`);
        return { adapterState: backend.state };
      }

      case 'stopScan':
        this.scanning = false;
        await updateScanState();
        return null;

      case 'connect': {
        const { deviceId } = msg;
        if (typeof deviceId !== 'string' || !deviceId) throw bridgeError('TypeError', 'deviceId is required');
        const prevOwner = deviceOwners.get(deviceId);
        if (prevOwner && prevOwner !== this) {
          log(`Device ${deviceId} taken over by another page`);
          prevOwner.devices.delete(deviceId);
          prevOwner.send({ event: 'disconnected', deviceId });
        }
        const info = await queueForDevice(deviceId, () => backend.connect(deviceId));
        deviceOwners.set(deviceId, this);
        this.devices.add(deviceId);
        log(`Connected to ${info.name || deviceId}`);
        return info;
      }

      case 'disconnect': {
        const { deviceId } = msg;
        if (deviceOwners.get(deviceId) !== this) return null;
        await queueForDevice(deviceId, () => backend.disconnect(deviceId));
        return null;
      }

      case 'discover':
        this.requireOwned(msg.deviceId);
        return { services: await queueForDevice(msg.deviceId, () => backend.discover(msg.deviceId)) };

      case 'write': {
        this.requireOwned(msg.deviceId);
        if (typeof msg.data !== 'string') throw bridgeError('TypeError', 'data (base64) is required');
        const data = Buffer.from(msg.data, 'base64');
        await queueForDevice(msg.deviceId, () =>
          backend.write(msg.deviceId, msg.service, msg.characteristic, data, !!msg.withResponse));
        debug(`   wrote ${data.length} bytes`);
        return null;
      }

      case 'read': {
        this.requireOwned(msg.deviceId);
        const data = await queueForDevice(msg.deviceId, () =>
          backend.read(msg.deviceId, msg.service, msg.characteristic));
        return { data: Buffer.from(data).toString('base64') };
      }

      case 'subscribe':
        this.requireOwned(msg.deviceId);
        await queueForDevice(msg.deviceId, () => backend.subscribe(msg.deviceId, msg.service, msg.characteristic));
        return null;

      case 'unsubscribe':
        this.requireOwned(msg.deviceId);
        await queueForDevice(msg.deviceId, () => backend.unsubscribe(msg.deviceId, msg.service, msg.characteristic));
        return null;

      default:
        throw bridgeError('NotSupportedError', `Unknown op: ${op}`);
    }
  }

  async close() {
    sessions.delete(this);
    if (this.scanning) {
      this.scanning = false;
      await updateScanState().catch(() => {});
    }
    for (const deviceId of this.devices) {
      if (deviceOwners.get(deviceId) === this) {
        deviceOwners.delete(deviceId);
        log(`Page closed - disconnecting ${deviceId}`);
        await queueForDevice(deviceId, () => backend.disconnect(deviceId)).catch(() => {});
      }
    }
    this.devices.clear();
  }
}

function wireBackendEvents() {
  backend.on('discover', (dev) => {
    const now = Date.now();
    for (const s of scanningSessions()) {
      if (!matchesPrefixes(dev.name, s.namePrefixes)) continue;
      const last = s.lastSent.get(dev.id);
      // Throttle RSSI updates, but always forward a newly learned name
      if (last && last.name === dev.name && now - last.at < 1000) continue;
      s.lastSent.set(dev.id, { at: now, name: dev.name });
      s.send({ event: 'device', device: dev });
    }
  });

  backend.on('notify', (deviceId, service, characteristic, data) => {
    const owner = deviceOwners.get(deviceId);
    debug(`-> notify ${deviceId}: ${hex(data)}`);
    owner?.send({ event: 'notify', deviceId, service, characteristic, data: Buffer.from(data).toString('base64') });
  });

  backend.on('disconnect', (deviceId) => {
    const owner = deviceOwners.get(deviceId);
    deviceOwners.delete(deviceId);
    if (owner) {
      owner.devices.delete(deviceId);
      owner.send({ event: 'disconnected', deviceId });
      log(`Device ${deviceId} disconnected`);
    }
  });

  backend.on('stateChange', (state) => {
    log(`Bluetooth adapter: ${state}`);
    for (const s of sessions) s.send({ event: 'adapterState', state });
  });
}

// =============================================================================
// HTTP: static app + WebSocket upgrade
// =============================================================================

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

function sendText(res, status, text) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
  res.end(text);
}

function serveStatic(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return sendText(res, 405, 'Method Not Allowed');
  }
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    return sendText(res, 400, 'Bad Request');
  }
  if (pathname.includes('\0')) return sendText(res, 400, 'Bad Request');

  let filePath = path.resolve(WEB_ROOT, `.${path.posix.normalize(pathname)}`);
  // Never serve anything outside the web root
  if (filePath !== WEB_ROOT && !filePath.startsWith(WEB_ROOT + path.sep)) return sendText(res, 403, 'Forbidden');

  fs.stat(filePath, (err, stat) => {
    if (!err && stat.isDirectory()) {
      if (!pathname.endsWith('/')) {
        res.writeHead(301, { Location: `${pathname}/` });
        return res.end();
      }
      filePath = path.join(filePath, 'index.html');
    }
    fs.stat(filePath, (err2, stat2) => {
      if (err2 || !stat2.isFile()) return sendText(res, 404, 'Not Found');
      const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': stat2.size,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(filePath).pipe(res);
    });
  });
}

function rejectUpgrade(socket, status, reason) {
  socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Type: text/plain\r\nContent-Length: ${reason.length}\r\n\r\n${reason}`);
  socket.destroy();
}

async function main() {
  const { WebSocketServer } = await import('ws').catch((e) => {
    console.error(`\nCould not load the "ws" package: ${e.message}\nRun "npm install" in the bridge folder first.\n`);
    process.exit(1);
  });

  backend = opts.mock ? createMockBackend() : await createNobleBackend();
  wireBackendEvents();

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });

  wss.on('connection', (ws, req) => {
    const origin = req.headers.origin;
    const session = new Session(ws, origin);
    sessions.add(session);
    debug(`Page connected (${origin})`);
    ws.on('message', (data) => session.handle(data.toString()));
    ws.on('close', () => {
      debug(`Page disconnected (${origin})`);
      session.close();
    });
    ws.on('error', () => {});
  });

  const onUpgrade = (req, socket, head) => {
    let pathname;
    try { pathname = new URL(req.url, 'http://localhost').pathname; } catch { pathname = ''; }
    if (pathname !== '/bridge') return rejectUpgrade(socket, 404, 'Not Found');

    const host = (req.headers.host || '').toLowerCase();
    if (!ALLOWED_HOSTS.has(host)) {
      log(`Rejected bridge connection with unexpected Host "${host}"`);
      return rejectUpgrade(socket, 403, 'Forbidden');
    }
    const origin = req.headers.origin;
    if (!origin || !ALLOWED_ORIGINS.has(origin)) {
      log(`Rejected bridge connection from origin ${origin || '(none)'} - if this is your own copy of Phomymo, restart with --allow-origin ${origin || '<url>'}`);
      return rejectUpgrade(socket, 403, 'Forbidden');
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  };

  // Listen on IPv4 and (when available) IPv6 loopback, never on other interfaces
  const servers = [];
  const listen = (host) => new Promise((resolve, reject) => {
    const server = http.createServer(serveStatic);
    server.on('upgrade', onUpgrade);
    server.once('error', reject);
    server.listen(PORT, host, () => {
      server.removeListener('error', reject);
      servers.push(server);
      resolve(server);
    });
  });

  try {
    await listen('127.0.0.1');
  } catch (e) {
    if (e.code === 'EADDRINUSE') {
      console.error(`\nPort ${PORT} is already in use - is the bridge already running?`);
      console.error(`Use --port <n> to pick another port.\n`);
    } else {
      console.error(`\nCould not start the server: ${e.message}\n`);
    }
    process.exit(1);
  }
  await listen('::1').catch(() => { /* IPv6 loopback unavailable - IPv4 is enough */ });

  const appUrl = `http://localhost:${PORT}`;
  const line = '-'.repeat(60);
  console.log(line);
  console.log(` Phomymo Bluetooth bridge ${VERSION}`);
  console.log(line);
  console.log(` Open the app:     ${appUrl}   (works in Firefox)`);
  console.log(` Bridge endpoint:  ws://127.0.0.1:${PORT}/bridge`);
  console.log(` Mode:             ${backend.name === 'mock'
    ? 'MOCK - simulated D30 printer, no real Bluetooth'
    : `real Bluetooth (${process.platform}, ${os.release()})`}`);
  console.log(' Allowed origins:');
  for (const o of ALLOWED_ORIGINS) console.log(`   ${o}`);
  if (!fs.existsSync(path.join(WEB_ROOT, 'index.html'))) {
    console.log(` Note: web app not found at ${WEB_ROOT}; only the bridge endpoint is available.`);
  }
  console.log(line);
  console.log(' Keep this window open while printing. Press Ctrl+C to stop.');
  console.log(line);

  if (backend.name !== 'mock') {
    // Reading state initializes the OS Bluetooth binding
    log(`Bluetooth adapter: ${backend.state}`);
  }

  if (opts.open) openBrowser(appUrl);

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) process.exit(1);
    shuttingDown = true;
    log('Shutting down...');
    for (const s of sessions) s.ws.close(1001, 'Bridge shutting down');
    await withTimeout(backend.shutdown(), 4000, 'Shutdown').catch(() => {});
    for (const server of servers) server.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
    : process.platform === 'darwin' ? ['open', [url]]
    : ['xdg-open', [url]];
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => log(`Could not open a browser - open ${url} yourself`));
    child.unref();
  } catch {
    log(`Could not open a browser - open ${url} yourself`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
