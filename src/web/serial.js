/**
 * Bluetooth printing over Web Serial, for browsers without Web Bluetooth
 * (Firefox 151 and later).
 *
 * Phomemo printers also offer the classic Bluetooth Serial Port Profile. Once
 * a printer is paired in the operating system it gets a serial port, and the
 * same printer commands work over that port. Nothing has to be installed.
 */

import { BLETransport } from './ble.js?v=109';

// Bluetooth SIG id of the Serial Port Profile
const SERIAL_PORT_PROFILE = 0x1101;
const OPEN_ATTEMPTS = 2; // a sleeping printer often misses the first call
const WRITE_TIMEOUT_MS = 10000;
const FRAME_GAP_MS = 40;
const CLOSE_TIMEOUT_MS = 1500;
const BATTERY_QUERY = [0x1f, 0x11, 0x08];
const ANSWER_ATTEMPTS = 4;
const ANSWER_WAIT_MS = 800;

// Status replies (1A, type, ...) that always carry exactly one value byte
const FIXED_REPLIES = new Set([0x03, 0x04, 0x05, 0x06, 0x09, 0x0b, 0x0c, 0x0f, 0x17]);

/** Stands in for the BLE notify characteristic, so ble.js can parse replies unchanged */
class SerialReplies extends EventTarget {
  value = null;

  emit(bytes) {
    this.value = new DataView(Uint8Array.from(bytes).buffer);
    this.dispatchEvent(new Event('characteristicvaluechanged'));
  }
}

/**
 * Split a run of bytes into status replies. A serial port has no message
 * boundaries, so several replies can arrive in one read.
 * @param {number[]} bytes
 * @returns {number[][]}
 */
export function splitReplies(bytes) {
  const replies = [];
  let i = 0;
  while (i < bytes.length) {
    let end;
    if (bytes[i] === 0x1a && FIXED_REPLIES.has(bytes[i + 1])) {
      end = i + 3;
    } else {
      end = bytes.indexOf(0x1a, i + 1);
      if (end === -1) end = bytes.length;
    }
    replies.push(bytes.slice(i, end));
    i = end;
  }
  return replies;
}

let sharedInstance = null;

const waitAtMost = (promise, ms) => Promise.race([promise, new Promise((resolve) => { setTimeout(resolve, ms); })]);

/** The chosen port opened, but nothing on it talks like a Phomemo printer */
export class NoAnswerError extends Error {
  name = 'NoAnswerError';
}

export class SerialTransport extends BLETransport {
  constructor() {
    super();
    this.port = null;
    this._answered = new WeakSet(); // ports a printer has answered on
    this._silent = null;            // the last port nothing answered on
    this._writer = null;
    this._reader = null;
    this._readLoop = null;
    this._buffer = [];
    this._flushTimer = null;
  }

  static getShared() {
    if (!sharedInstance) sharedInstance = new SerialTransport();
    return sharedInstance;
  }

  static isAvailable() {
    return 'serial' in navigator;
  }

  /** The port allowed on an earlier visit, when there is exactly one */
  static async knownPort() {
    const ports = await navigator.serial.getPorts();
    const bluetooth = ports.filter((p) => p !== sharedInstance?._silent).filter((p) => p.getInfo().bluetoothServiceClassId !== undefined);
    const usable = bluetooth.length ? bluetooth : ports.filter((p) => p !== sharedInstance?._silent);
    return usable.length === 1 ? usable[0] : null;
  }

  /**
   * @param {Object} [options]
   * @param {boolean} [options.choosePort] - Show the browser's port list even if a port is already allowed
   * @param {boolean} [options.showAllDevices] - Also list ports that aren't Bluetooth
   * @param {boolean} [options.useSilent] - Use the port nothing answered on after all
   * @param {(open: boolean) => void} [options.onChooser] - Called around the browser's port list
   */
  async connect({ choosePort = false, showAllDevices = false, useSilent = false, onChooser } = {}) {
    if (this.isConnected()) return true;

    if (useSilent && this._silent) {
      const silent = this._silent;
      this._silent = null;
      this._answered.add(silent);
      await this._open(silent);
      return true;
    }

    let port = choosePort || showAllDevices ? null : (this.port || await SerialTransport.knownPort());
    if (!port) {
      // Linux doesn't say which ports are Bluetooth, so don't filter there
      const filter = !showAllDevices && !/Linux/i.test(navigator.userAgent);
      onChooser?.(true);
      try {
        port = await navigator.serial.requestPort(
          filter ? { filters: [{ bluetoothServiceClassId: SERIAL_PORT_PROFILE }] } : {});
      } finally {
        onChooser?.(false);
      }
    }

    await this._open(port);
    if (await this._printerAnswers()) {
      this._answered.add(port);
      this._silent = null;
      return true;
    }

    // Windows also lists ports that lead nowhere. They open fine and swallow every label.
    await this.disconnect();
    if (this._answered.has(port)) {
      throw new Error("Couldn't connect to the printer: it doesn't answer. Turn it off and on, then press Connect again.");
    }
    this._silent = port;
    this.port = null;
    throw new NoAnswerError("Couldn't find a printer on that port.");
  }

  /** Ask for the battery level, which every Phomemo printer answers and which prints nothing */
  async _printerAnswers() {
    const replies = this.notifyChar;
    let answered = false;
    let onAnswer;
    const answer = new Promise((resolve) => {
      onAnswer = () => {
        if (replies.value.getUint8(0) !== 0x1a) return;
        answered = true;
        resolve();
      };
    });
    replies.addEventListener('characteristicvaluechanged', onAnswer);
    let sending = false;
    for (let i = 0; i < ANSWER_ATTEMPTS && !answered && this.isConnected(); i++) {
      // A port that leads nowhere may never finish the first write
      if (!sending) {
        sending = true;
        this._writer.write(new Uint8Array(BATTERY_QUERY)).then(() => { sending = false; }, () => {});
      }
      await waitAtMost(answer, ANSWER_WAIT_MS);
    }
    replies.removeEventListener('characteristicvaluechanged', onAnswer);
    return answered;
  }

  async _open(port) {
    for (let attempt = 1; ; attempt++) {
      try {
        // Bluetooth ignores the speed, but the API needs one
        await port.open({ baudRate: 115200, bufferSize: 4096 });
        break;
      } catch (e) {
        console.warn(`Opening the serial port failed (attempt ${attempt}):`, e.message);
        if (attempt >= OPEN_ATTEMPTS) {
          this.port = null;
          throw new Error("Couldn't connect to the printer. Make sure it's on, nearby and not connected to your phone, and that you chose its port.");
        }
        await this.delay(500);
      }
    }

    this.port = port;
    this._writer = port.writable.getWriter();
    this._writer.closed.catch(() => this._lost(port));
    this.notifyChar = new SerialReplies();
    this.notifyChar.addEventListener('characteristicvaluechanged', (e) => this.handleNotification(e));
    this.connected = true;
    this._readLoop = this._read(port);
    console.log('Connected over a serial port');
  }

  async _read(port) {
    try {
      this._reader = port.readable.getReader();
      for (;;) {
        const { value, done } = await this._reader.read();
        if (done) break;
        this._buffer.push(...value);
        clearTimeout(this._flushTimer);
        this._flushTimer = setTimeout(() => this._flush(), FRAME_GAP_MS);
      }
    } catch (e) {
      console.warn('Reading from the serial port stopped:', e.message);
    }
    try { this._reader?.releaseLock(); } catch { /* already released */ }
    // Ending without disconnect() means the printer went away
    this._lost(port);
  }

  _flush() {
    const bytes = this._buffer;
    this._buffer = [];
    for (const reply of splitReplies(bytes)) this.notifyChar?.emit(reply);
  }

  /** The printer dropped the link: clean up and tell the app once */
  _lost(port) {
    if (!this.connected || this.port !== port) return;
    this._release();
    port.close().catch(() => {});
    this.onDisconnect?.();
  }

  _release() {
    this.connected = false;
    clearTimeout(this._flushTimer);
    this._buffer = [];
    try { this._writer?.releaseLock(); } catch { /* already released */ }
    this._writer = null;
    this.notifyChar = null;
  }

  async disconnect() {
    const { port, _reader: reader, _readLoop: readLoop } = this;
    if (!this.connected) return;
    this._release();
    const close = async () => {
      await reader?.cancel();
      await readLoop;
      await port.close();
    };
    // Closing waits for unfinished writes, and those can hang on a dead port
    await waitAtMost(close().catch((e) => console.warn('Closing the serial port failed:', e.message)), CLOSE_TIMEOUT_MS);
  }

  isConnected() {
    return this.connected && this._writer !== null;
  }

  /** Serial ports don't carry the printer's name */
  getDeviceName() {
    return 'Printer';
  }

  async send(data) {
    if (!this.isConnected()) throw new Error('Not connected');
    const port = this.port;
    let timer;
    try {
      await Promise.race([
        this._writer.write(new Uint8Array(data)),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('The printer stopped responding')), WRITE_TIMEOUT_MS);
        }),
      ]);
    } catch (e) {
      this._lost(port);
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
}
