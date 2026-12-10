/**
 * Advanced QR code generation for Phomymo
 *
 * Pure module (no DOM access except drawing onto canvases handed in through
 * `env`). It covers:
 *   - payload builders/parsers for common content types (Wi-Fi, contacts, ...)
 *   - encoding options (ECC, version, mask, quiet zone)
 *   - styled rendering (module style, finder-eye style, invert, center logo)
 *   - pixel snapping so every module is a whole number of printer dots
 *   - print-oriented info (version, module size in dots/mm, scannability)
 *
 * The QR matrix comes from node-qrcode's browser build (`QRCode.create`),
 * loaded globally from the CDN. Tests can pass the npm `qrcode` module instead.
 */

// =============================================================================
// CAPACITY TABLES (ISO/IEC 18004, same tables node-qrcode uses)
// =============================================================================

// Total codewords per version (index = version, 1..40)
const TOTAL_CODEWORDS = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346, 404, 466, 532, 581, 655, 733, 815, 901, 991, 1085, 1156, 1258, 1364, 1474, 1588, 1706, 1828, 1921, 2051, 2185, 2323, 2465, 2611, 2761, 2876, 3034, 3196, 3362, 3532, 3706];

// Error correction codewords per version, 4 entries per version: L, M, Q, H
const EC_CODEWORDS = [7, 10, 13, 17, 10, 16, 22, 28, 15, 26, 36, 44, 20, 36, 52, 64, 26, 48, 72, 88, 36, 64, 96, 112, 40, 72, 108, 130, 48, 88, 132, 156, 60, 110, 160, 192, 72, 130, 192, 224, 80, 150, 224, 264, 96, 176, 260, 308, 104, 198, 288, 352, 120, 216, 320, 384, 132, 240, 360, 432, 144, 280, 408, 480, 168, 308, 448, 532, 180, 338, 504, 588, 196, 364, 546, 650, 224, 416, 600, 700, 224, 442, 644, 750, 252, 476, 690, 816, 270, 504, 750, 900, 300, 560, 810, 960, 312, 588, 870, 1050, 336, 644, 952, 1110, 360, 700, 1020, 1200, 390, 728, 1050, 1260, 420, 784, 1140, 1350, 450, 812, 1200, 1440, 480, 868, 1290, 1530, 510, 924, 1350, 1620, 540, 980, 1440, 1710, 570, 1036, 1530, 1800, 570, 1064, 1590, 1890, 600, 1120, 1680, 1980, 630, 1204, 1770, 2100, 660, 1260, 1860, 2220, 720, 1316, 1950, 2310, 750, 1372, 2040, 2430];

export const ECC_LEVELS = ['L', 'M', 'Q', 'H'];
const ECC_INDEX = { L: 0, M: 1, Q: 2, H: 3 };

/** Approximate share of codewords each ECC level can restore */
export const ECC_RECOVERY = { L: 7, M: 15, Q: 25, H: 30 };

/** Number of modules per side for a version */
export function versionSize(version) {
  return version * 4 + 17;
}

/** Data codewords available for a version/ECC combination */
export function getDataCodewords(version, ecc) {
  if (version < 1 || version > 40) throw new Error('Invalid QR version');
  const idx = ECC_INDEX[ecc];
  if (idx === undefined) throw new Error('Invalid ECC level');
  return TOTAL_CODEWORDS[version] - EC_CODEWORDS[(version - 1) * 4 + idx];
}

/** Data capacity in bits (all segments, including mode/length headers) */
export function getCapacityBits(version, ecc) {
  return getDataCodewords(version, ecc) * 8;
}

/** Capacity in bytes for a single byte-mode segment (what UTF-8 text uses) */
export function getByteCapacity(version, ecc) {
  const ccBits = version < 10 ? 8 : 16;
  return Math.floor((getCapacityBits(version, ecc) - 4 - ccBits) / 8);
}

/** UTF-8 length of a string */
export function utf8Length(str) {
  return new TextEncoder().encode(String(str ?? '')).length;
}

// =============================================================================
// TEMPLATE-SAFE ESCAPING
// =============================================================================

// {{Field}} template placeholders and [[expr]] instant expressions are
// substituted into qrData at print time, so builders must leave them intact.
const TOKEN_SPLIT_RE = /(\{\{[^{}]+\}\}|\[\[[^\[\]]+\]\])/;
const TOKEN_START_RE = /^(\{\{[^{}]+\}\}|\[\[[^\[\]]+\]\])/;

/** Apply `fn` to the parts of `str` that are not template tokens */
export function mapOutsideTokens(str, fn) {
  return String(str ?? '')
    .split(TOKEN_SPLIT_RE)
    .map((part, i) => (i % 2 === 1 ? part : fn(part)))
    .join('');
}

/** True if a string contains a {{Field}} or [[expr]] token */
export function hasTemplateTokens(str) {
  return TOKEN_SPLIT_RE.test(String(str ?? ''));
}

/** Escape for WIFI: and MECARD: payloads (\ ; , : " are reserved) */
export function escapeWifi(str) {
  return mapOutsideTokens(str, s => s.replace(/([\\;,:"])/g, '\\$1'));
}

export const escapeMecard = escapeWifi;

/** Escape a vCard 3.0 / iCalendar TEXT value */
export function escapeVText(str) {
  return mapOutsideTokens(str, s => s
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n'));
}

/** URL-encode for mailto query parameters, keeping template tokens readable */
export function encodeUriPart(str) {
  return mapOutsideTokens(str, s => encodeURIComponent(s));
}

function unescapeBackslash(str) {
  return str.replace(/\\(.)/g, '$1');
}

function unescapeVText(str) {
  return str.replace(/\\([\\;,nN])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));
}

/** Split on a separator character that is not backslash-escaped */
function splitUnescaped(str, sep) {
  const parts = [];
  let current = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '\\' && i + 1 < str.length) {
      current += ch + str[i + 1];
      i++;
    } else if (ch === sep) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
}

function safeDecodeURIComponent(str) {
  try {
    return decodeURIComponent(str);
  } catch {
    return str;
  }
}

const trim = v => String(v ?? '').trim();

// =============================================================================
// CONTENT TYPES
// =============================================================================

/**
 * Content types with their form fields. `kind` drives the UI:
 * text | textarea | select | checkbox | datetime | email | tel.
 * `main` fields are shown in the compact mobile panel; `half` fields pair up in two columns.
 */
export const QR_CONTENT_TYPES = [
  {
    id: 'text', label: 'Text',
    fields: [{ key: 'text', label: 'Text', kind: 'textarea', placeholder: 'Any text', main: true }],
  },
  {
    id: 'url', label: 'URL',
    fields: [{ key: 'url', label: 'URL', kind: 'text', placeholder: 'example.com', main: true }],
  },
  {
    id: 'wifi', label: 'Wi-Fi',
    fields: [
      { key: 'ssid', label: 'Network name (SSID)', kind: 'text', main: true },
      { key: 'password', label: 'Password', kind: 'text', main: true },
      { key: 'encryption', label: 'Security', kind: 'select', options: [['WPA', 'WPA/WPA2/WPA3'], ['WEP', 'WEP'], ['nopass', 'None (open)']] },
      { key: 'hidden', label: 'Hidden network', kind: 'checkbox' },
    ],
  },
  {
    id: 'contact', label: 'Contact',
    fields: [
      { key: 'format', label: 'Format', kind: 'select', options: [['mecard', 'MeCard (smaller code)'], ['vcard', 'vCard 3.0']] },
      { key: 'firstName', label: 'First name', kind: 'text', main: true, half: true },
      { key: 'lastName', label: 'Last name', kind: 'text', main: true, half: true },
      { key: 'phone', label: 'Phone', kind: 'tel', main: true },
      { key: 'email', label: 'Email', kind: 'email', main: true },
      { key: 'org', label: 'Organization', kind: 'text' },
      { key: 'title', label: 'Job title (vCard only)', kind: 'text' },
      { key: 'url', label: 'Website', kind: 'text' },
      { key: 'address', label: 'Address', kind: 'text' },
      { key: 'note', label: 'Note', kind: 'text' },
    ],
  },
  {
    id: 'email', label: 'Email',
    fields: [
      { key: 'to', label: 'To', kind: 'email', placeholder: 'name@example.com', main: true },
      { key: 'subject', label: 'Subject', kind: 'text', main: true },
      { key: 'body', label: 'Body', kind: 'textarea' },
    ],
  },
  {
    id: 'phone', label: 'Phone',
    fields: [{ key: 'phone', label: 'Phone number', kind: 'tel', placeholder: '+1 555 123 4567', main: true }],
  },
  {
    id: 'sms', label: 'SMS',
    fields: [
      { key: 'phone', label: 'Phone number', kind: 'tel', main: true },
      { key: 'message', label: 'Message', kind: 'textarea', main: true },
    ],
  },
  {
    id: 'geo', label: 'Place',
    fields: [
      { key: 'lat', label: 'Latitude', kind: 'text', placeholder: '48.8584', main: true, half: true },
      { key: 'lng', label: 'Longitude', kind: 'text', placeholder: '2.2945', main: true, half: true },
    ],
  },
  {
    id: 'event', label: 'Event',
    fields: [
      { key: 'title', label: 'Title', kind: 'text', main: true },
      { key: 'start', label: 'Start', kind: 'datetime', placeholder: 'YYYY-MM-DD HH:MM', main: true },
      { key: 'end', label: 'End', kind: 'datetime', placeholder: 'YYYY-MM-DD HH:MM', main: true },
      { key: 'allDay', label: 'All-day (dates only)', kind: 'checkbox' },
      { key: 'location', label: 'Location', kind: 'text' },
    ],
  },
];

const CONTENT_TYPE_MAP = Object.fromEntries(QR_CONTENT_TYPES.map(t => [t.id, t]));

export function getContentType(id) {
  return CONTENT_TYPE_MAP[id] || CONTENT_TYPE_MAP.text;
}

/** Default field values for a content type */
export function defaultFields(type) {
  const fields = {};
  for (const f of getContentType(type).fields) {
    if (f.kind === 'checkbox') fields[f.key] = false;
    else if (f.kind === 'select') fields[f.key] = f.options[0][0];
    else fields[f.key] = '';
  }
  return fields;
}

// ---- builders ---------------------------------------------------------------

const HAS_SCHEME_RE = /^[a-z][a-z0-9+.-]*:\/\//i;
const OPAQUE_SCHEME_RE = /^(mailto|tel|sms|smsto|geo|data|urn|wifi|market|bitcoin|matmsg|mecard):/i;

function buildUrl(f) {
  const url = trim(f.url);
  if (!url) return '';
  if (HAS_SCHEME_RE.test(url) || OPAQUE_SCHEME_RE.test(url) || TOKEN_START_RE.test(url)) return url;
  return `https://${url}`;
}

function buildWifi(f) {
  const enc = ['WPA', 'WEP', 'nopass'].includes(f.encryption) ? f.encryption : 'WPA';
  let out = `WIFI:T:${enc};S:${escapeWifi(f.ssid ?? '')};`;
  if (enc !== 'nopass') out += `P:${escapeWifi(f.password ?? '')};`;
  if (f.hidden) out += 'H:true;';
  return out + ';';
}

function buildMecard(f) {
  const first = trim(f.firstName);
  const last = trim(f.lastName);
  const name = last && first ? `${escapeMecard(last)},${escapeMecard(first)}` : escapeMecard(last || first);
  let out = `MECARD:N:${name};`;
  const add = (key, value) => {
    const v = trim(value);
    if (v) out += `${key}:${escapeMecard(v)};`;
  };
  add('ORG', f.org);
  add('TEL', f.phone);
  add('EMAIL', f.email);
  add('URL', f.url);
  add('ADR', f.address);
  add('NOTE', f.note);
  return out + ';';
}

const CRLF = '\r\n';

function buildVcard(f) {
  const first = trim(f.firstName);
  const last = trim(f.lastName);
  const lines = ['BEGIN:VCARD', 'VERSION:3.0'];
  lines.push(`N:${escapeVText(last)};${escapeVText(first)};;;`);
  lines.push(`FN:${escapeVText([first, last].filter(Boolean).join(' '))}`);
  const add = (prop, value) => {
    const v = trim(value);
    if (v) lines.push(`${prop}:${escapeVText(v)}`);
  };
  add('ORG', f.org);
  add('TITLE', f.title);
  add('TEL;TYPE=CELL', f.phone);
  add('EMAIL', f.email);
  add('URL', f.url);
  const adr = trim(f.address);
  if (adr) lines.push(`ADR:;;${escapeVText(adr)};;;;`);
  add('NOTE', f.note);
  lines.push('END:VCARD');
  return lines.join(CRLF);
}

function buildContact(f) {
  return f.format === 'vcard' ? buildVcard(f) : buildMecard(f);
}

function buildEmail(f) {
  const to = trim(f.to);
  const params = [];
  if (trim(f.subject)) params.push(`subject=${encodeUriPart(trim(f.subject))}`);
  if (String(f.body ?? '').trim()) params.push(`body=${encodeUriPart(String(f.body).replace(/\r?\n/g, '\r\n'))}`);
  return `mailto:${to}${params.length ? '?' + params.join('&') : ''}`;
}

function cleanPhone(value) {
  return mapOutsideTokens(trim(value), s => s.replace(/\s+/g, ''));
}

function buildPhone(f) {
  return `tel:${cleanPhone(f.phone)}`;
}

function buildSms(f) {
  const msg = String(f.message ?? '');
  return `SMSTO:${cleanPhone(f.phone)}${msg ? ':' + msg : ''}`;
}

function buildGeo(f) {
  return `geo:${trim(f.lat)},${trim(f.lng)}`;
}

/**
 * Convert a datetime-local / date input value to iCalendar form.
 * 'YYYY-MM-DDTHH:MM[:SS]' -> 'YYYYMMDDTHHMMSS', 'YYYY-MM-DD' -> 'YYYYMMDD'.
 * Template tokens and already-formatted values pass through untouched.
 */
export function toICalDate(value, dateOnly = false) {
  const v = trim(value);
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!m) return v;
  const date = `${m[1]}${m[2]}${m[3]}`;
  if (dateOnly || m[4] === undefined) return date;
  return `${date}T${m[4]}${m[5]}${m[6] || '00'}`;
}

/** Inverse of toICalDate, for repopulating form inputs */
export function fromICalDate(value) {
  const v = trim(value);
  let m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}${m[6] !== '00' ? ':' + m[6] : ''}`;
  m = v.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return v;
}

function buildEvent(f) {
  const allDay = !!f.allDay;
  const lines = ['BEGIN:VEVENT'];
  lines.push(`SUMMARY:${escapeVText(trim(f.title))}`);
  const dt = (prop, value) => {
    const v = trim(value);
    if (!v) return;
    const ical = toICalDate(v, allDay);
    // A date without a time is a DATE value (RFC 5545), even if all-day is off
    lines.push(allDay || /^\d{8}$/.test(ical) ? `${prop};VALUE=DATE:${ical}` : `${prop}:${ical}`);
  };
  dt('DTSTART', f.start);
  dt('DTEND', f.end);
  if (trim(f.location)) lines.push(`LOCATION:${escapeVText(trim(f.location))}`);
  lines.push('END:VEVENT');
  return lines.join(CRLF);
}

const BUILDERS = {
  text: f => String(f.text ?? ''),
  url: buildUrl,
  wifi: buildWifi,
  contact: buildContact,
  email: buildEmail,
  phone: buildPhone,
  sms: buildSms,
  geo: buildGeo,
  event: buildEvent,
};

/**
 * Build the QR payload string for a content type.
 * @param {string} type - Content type id
 * @param {Object} fields - Field values
 * @returns {string}
 */
export function buildPayload(type, fields = {}) {
  const builder = BUILDERS[type] || BUILDERS.text;
  return builder({ ...defaultFields(type), ...fields });
}

// ---- parsers (best effort; used to repopulate forms) ------------------------

function parseKeyValueRecord(body) {
  // "K:V;K:V;;" with backslash escapes. Returns [[key, rawValue], ...]
  return splitUnescaped(body, ';')
    .filter(p => p.length)
    .map(p => {
      const idx = splitUnescaped(p, ':')[0].length;
      return [p.slice(0, idx).toUpperCase(), p.slice(idx + 1)];
    });
}

function parseWifi(raw) {
  const fields = { ...defaultFields('wifi') };
  for (const [k, v] of parseKeyValueRecord(raw.slice(5))) {
    if (k === 'T') fields.encryption = v === 'WEP' ? 'WEP' : (v === 'nopass' || v === '' ? 'nopass' : 'WPA');
    else if (k === 'S') fields.ssid = unescapeBackslash(v);
    else if (k === 'P') fields.password = unescapeBackslash(v);
    else if (k === 'H') fields.hidden = v.toLowerCase() === 'true';
  }
  return fields;
}

function parseMecard(raw) {
  const fields = { ...defaultFields('contact'), format: 'mecard' };
  for (const [k, v] of parseKeyValueRecord(raw.slice(7))) {
    if (k === 'N') {
      const parts = splitUnescaped(v, ',').map(unescapeBackslash);
      if (parts.length > 1) {
        fields.lastName = parts[0];
        fields.firstName = parts.slice(1).join(',');
      } else {
        fields.lastName = parts[0];
      }
    } else {
      const map = { ORG: 'org', TEL: 'phone', EMAIL: 'email', URL: 'url', ADR: 'address', NOTE: 'note' };
      if (map[k]) fields[map[k]] = unescapeBackslash(v);
    }
  }
  return fields;
}

function parseVcard(raw) {
  const fields = { ...defaultFields('contact'), format: 'vcard' };
  for (const line of raw.split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const prop = line.slice(0, idx).split(';')[0].toUpperCase();
    const value = line.slice(idx + 1);
    switch (prop) {
      case 'N': {
        const parts = splitUnescaped(value, ';').map(unescapeVText);
        fields.lastName = parts[0] || '';
        fields.firstName = parts[1] || '';
        break;
      }
      case 'ORG': fields.org = unescapeVText(value); break;
      case 'TITLE': fields.title = unescapeVText(value); break;
      case 'TEL': fields.phone = unescapeVText(value); break;
      case 'EMAIL': fields.email = unescapeVText(value); break;
      case 'URL': fields.url = unescapeVText(value); break;
      case 'ADR': fields.address = unescapeVText(splitUnescaped(value, ';')[2] || ''); break;
      case 'NOTE': fields.note = unescapeVText(value); break;
    }
  }
  return fields;
}

function parseEmail(raw) {
  const fields = defaultFields('email');
  const rest = raw.slice(7);
  const q = rest.indexOf('?');
  fields.to = q < 0 ? rest : rest.slice(0, q);
  if (q >= 0) {
    for (const pair of rest.slice(q + 1).split('&')) {
      const eq = pair.indexOf('=');
      const key = (eq < 0 ? pair : pair.slice(0, eq)).toLowerCase();
      const value = eq < 0 ? '' : safeDecodeURIComponent(pair.slice(eq + 1));
      if (key === 'subject') fields.subject = value;
      if (key === 'body') fields.body = value.replace(/\r\n/g, '\n');
    }
  }
  return fields;
}

function parseEvent(raw) {
  const fields = defaultFields('event');
  for (const line of raw.split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const head = line.slice(0, idx).toUpperCase();
    const prop = head.split(';')[0];
    const value = line.slice(idx + 1);
    if (prop === 'SUMMARY') fields.title = unescapeVText(value);
    else if (prop === 'LOCATION') fields.location = unescapeVText(value);
    else if (prop === 'DTSTART' || prop === 'DTEND') {
      if (head.includes('VALUE=DATE')) fields.allDay = true;
      fields[prop === 'DTSTART' ? 'start' : 'end'] = fromICalDate(value);
    }
  }
  return fields;
}

function detectContent(raw) {
  if (/^WIFI:/i.test(raw)) return { type: 'wifi', fields: parseWifi(raw) };
  if (/^MECARD:/i.test(raw)) return { type: 'contact', fields: parseMecard(raw) };
  if (/^BEGIN:VCARD/i.test(raw)) return { type: 'contact', fields: parseVcard(raw) };
  if (/^BEGIN:VEVENT/i.test(raw)) return { type: 'event', fields: parseEvent(raw) };
  if (/^mailto:/i.test(raw)) return { type: 'email', fields: parseEmail(raw) };
  if (/^tel:/i.test(raw)) return { type: 'phone', fields: { phone: raw.slice(4) } };
  if (/^SMSTO:/i.test(raw)) {
    const rest = raw.slice(6);
    const idx = rest.indexOf(':');
    return { type: 'sms', fields: { phone: idx < 0 ? rest : rest.slice(0, idx), message: idx < 0 ? '' : rest.slice(idx + 1) } };
  }
  if (/^geo:/i.test(raw)) {
    const [lat = '', lng = ''] = raw.slice(4).split(',');
    return { type: 'geo', fields: { lat, lng } };
  }
  if (/^https?:\/\/\S+$/i.test(raw)) return { type: 'url', fields: { url: raw } };
  return null;
}

/**
 * Infer content type and fields from a raw payload.
 * Only returns a structured type when rebuilding yields the exact same
 * payload, so populating a form never silently changes existing data.
 * @param {string} raw
 * @returns {{type: string, fields: Object}}
 */
export function parsePayload(raw) {
  const str = String(raw ?? '');
  const detected = detectContent(str);
  if (detected && buildPayload(detected.type, detected.fields) === str) {
    return detected;
  }
  return { type: 'text', fields: { text: str } };
}

// =============================================================================
// OPTIONS
// =============================================================================

export const MODULE_STYLES = [
  ['square', 'Square'],
  ['dots', 'Dots'],
  ['rounded', 'Rounded'],
  ['vbars', 'Vertical bars'],
  ['hbars', 'Horizontal bars'],
];

export const EYE_STYLES = [
  ['square', 'Square'],
  ['rounded', 'Rounded'],
  ['circle', 'Circle'],
];

export const QR_LIMITS = {
  MIN_QUIET_ZONE: 0,
  MAX_QUIET_ZONE: 8,
  RECOMMENDED_QUIET_ZONE: 4,
  MIN_LOGO_SIZE: 10,
  MAX_LOGO_SIZE: 30,
  MAX_LOGO_TEXT: 6,
};

/** Defaults for newly created QR elements */
export const QR_DEFAULT_OPTIONS = Object.freeze({
  ecc: 'M',
  minVersion: 0,      // 0 = auto (smallest version that fits)
  mask: -1,           // -1 = auto (best penalty score)
  quietZone: 1,       // modules; matches the old rendering (margin: 1)
  moduleStyle: 'square',
  eyeStyle: 'square',
  invert: false,
  snap: true,         // integer printer dots per module
  logo: null,         // { type: 'image', data: dataURL } | { type: 'text', text }
  logoSize: 20,       // % of the code width
  logoAutoEcc: true,  // force ECC H while a logo is present
});

/**
 * Options used for elements saved before advanced QR support (no qrOptions):
 * identical to the old renderer (ECC M, margin 1, stretched to fill).
 */
export const QR_LEGACY_OPTIONS = Object.freeze({ ...QR_DEFAULT_OPTIONS, snap: false });

const clampInt = (v, min, max, fallback) => {
  const n = parseInt(v, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
};

/**
 * Normalize/validate a qrOptions object. Missing object -> legacy options.
 * @param {Object|null|undefined} opts
 * @returns {Object}
 */
export function normalizeQROptions(opts) {
  if (!opts || typeof opts !== 'object') return { ...QR_LEGACY_OPTIONS };
  const d = QR_DEFAULT_OPTIONS;
  const out = {
    ecc: ECC_LEVELS.includes(opts.ecc) ? opts.ecc : d.ecc,
    minVersion: clampInt(opts.minVersion, 0, 40, d.minVersion),
    mask: clampInt(opts.mask, -1, 7, d.mask),
    quietZone: clampInt(opts.quietZone, QR_LIMITS.MIN_QUIET_ZONE, QR_LIMITS.MAX_QUIET_ZONE, d.quietZone),
    moduleStyle: MODULE_STYLES.some(([id]) => id === opts.moduleStyle) ? opts.moduleStyle : d.moduleStyle,
    eyeStyle: EYE_STYLES.some(([id]) => id === opts.eyeStyle) ? opts.eyeStyle : d.eyeStyle,
    invert: !!opts.invert,
    snap: opts.snap === undefined ? d.snap : !!opts.snap,
    logo: null,
    logoSize: clampInt(opts.logoSize, QR_LIMITS.MIN_LOGO_SIZE, QR_LIMITS.MAX_LOGO_SIZE, d.logoSize),
    logoAutoEcc: opts.logoAutoEcc === undefined ? d.logoAutoEcc : !!opts.logoAutoEcc,
  };
  const logo = opts.logo;
  if (logo && logo.type === 'image' && typeof logo.data === 'string' && /^data:image\//.test(logo.data)) {
    out.logo = { type: 'image', data: logo.data };
  } else if (logo && logo.type === 'text' && trim(logo.text)) {
    out.logo = { type: 'text', text: trim(logo.text).slice(0, QR_LIMITS.MAX_LOGO_TEXT) };
  }
  return out;
}

/** ECC level actually used for encoding */
export function effectiveEcc(opts) {
  return opts.logo && opts.logoAutoEcc ? 'H' : opts.ecc;
}

/** Small stable hash (FNV-1a) for cache keys */
export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** Compact cache key for normalized options (logo data is hashed) */
export function qrOptionsKey(opts) {
  const o = normalizeQROptions(opts);
  const logo = o.logo ? (o.logo.type === 'image' ? `img:${hashString(o.logo.data)}` : `txt:${o.logo.text}`) : '-';
  return [o.ecc, o.minVersion, o.mask, o.quietZone, o.moduleStyle, o.eyeStyle, o.invert ? 1 : 0, o.snap ? 1 : 0, logo, o.logoSize, o.logoAutoEcc ? 1 : 0].join('|');
}

// =============================================================================
// MATRIX
// =============================================================================

function getQRLib(lib) {
  const l = lib || globalThis.QRCode;
  if (!l || typeof l.create !== 'function') throw new Error('QR code library not loaded');
  return l;
}

/**
 * Encode a payload into a QR symbol.
 * @returns {{size, isDark(r,c), version, ecc, mask, segments}}
 */
export function createMatrix(payload, options, lib) {
  const opts = normalizeQROptions(options);
  const QR = getQRLib(lib);
  const ecc = effectiveEcc(opts);
  const base = { errorCorrectionLevel: ecc };
  if (opts.mask >= 0) base.maskPattern = opts.mask;
  let qr = QR.create(payload, base);
  if (opts.minVersion > qr.version) {
    qr = QR.create(payload, { ...base, version: opts.minVersion });
  }
  const size = qr.modules.size;
  const data = qr.modules.data;
  return {
    size,
    isDark: (r, c) => !!data[r * size + c],
    version: qr.version,
    ecc,
    mask: qr.maskPattern,
    segments: qr.segments || [],
  };
}

function ccBitsFor(mode, version) {
  const idx = version < 10 ? 0 : version < 27 ? 1 : 2;
  if (mode && Array.isArray(mode.ccBits)) return mode.ccBits[idx];
  return [8, 16, 16][idx];
}

/** Bits used by the encoded segments (mode + length headers + data) */
export function usedDataBits(matrix) {
  let bits = 0;
  for (const seg of matrix.segments) {
    const len = typeof seg.getBitsLength === 'function' ? seg.getBitsLength() : 8 * utf8Length(seg.data);
    bits += 4 + ccBitsFor(seg.mode, matrix.version) + len;
  }
  return bits;
}

/** True if (r,c) is inside one of the three 7x7 finder patterns */
export function isFinderModule(r, c, size) {
  return (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7);
}

/**
 * Centers of the 5x5 alignment patterns for a version (ISO 18004 Annex E,
 * same algorithm as node-qrcode's alignment-pattern.js)
 * @returns {Array<[number, number]>} [row, col] pairs
 */
export function alignmentPatternCenters(version) {
  if (version === 1) return [];
  const posCount = Math.floor(version / 7) + 2;
  const size = versionSize(version);
  const intervals = size === 145 ? 26 : Math.ceil((size - 13) / (2 * posCount - 2)) * 2;
  const coords = [size - 7];
  for (let i = 1; i < posCount - 1; i++) coords[i] = coords[i - 1] - intervals;
  coords.push(6);
  coords.reverse();
  const centers = [];
  const last = coords.length - 1;
  for (let i = 0; i < coords.length; i++) {
    for (let j = 0; j < coords.length; j++) {
      // Skip the three positions that overlap finder patterns
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
      centers.push([coords[i], coords[j]]);
    }
  }
  return centers;
}

/**
 * Module range cleared for a center logo, or null.
 * Always odd-sized so it is centered on the (odd-sized) symbol.
 */
export function logoArea(size, logoSizePct) {
  let n = Math.round(size * logoSizePct / 100);
  if (n % 2 === 0) n += 1;
  n = Math.max(3, Math.min(n, size - 16));
  if (n < 3) return null;
  const start = (size - n) / 2;
  return { start, end: start + n, count: n };
}

// =============================================================================
// LAYOUT (pixel snapping)
// =============================================================================

/**
 * Compute how the symbol maps to pixels.
 * Snapped: each module is an integer number of pixels (printer dots at
 * 203 DPI), the code is centered in the available square.
 * Unsnapped: node-qrcode's toCanvas() semantics (stretched to fill), which is
 * exactly how QR codes rendered before advanced options existed.
 * @param {number} moduleCount - modules per side (without quiet zone)
 * @param {number} quietZone - quiet zone in modules
 * @param {number} available - available square size in pixels
 * @param {boolean} snap
 */
export function computeLayout(moduleCount, quietZone, available, snap = true) {
  const total = moduleCount + 2 * quietZone;
  if (snap) {
    const m = Math.floor(available / total);
    if (m >= 1) {
      return {
        snapped: true,
        totalModules: total,
        moduleSize: m,
        canvasSize: m * total,
        unusedPx: available - m * total,
      };
    }
  }
  // Legacy (node-qrcode getOptions/getScale/getImageWidth)
  const width = available >= 21 ? available : undefined;
  const scale = width && width >= total ? width / total : 4;
  return {
    snapped: false,
    totalModules: total,
    moduleSize: scale,                       // in canvas pixels
    displayModuleSize: available / total,    // after stretching to the element
    canvasSize: Math.floor(total * scale),
    unusedPx: 0,
  };
}

// =============================================================================
// SCANNABILITY
// =============================================================================

export const SCANNABILITY_HELP =
  'Thermal printers burn each dot slightly larger than its grid cell, so very small ' +
  'modules blur together. At 203 DPI one dot is 0.125 mm. ' +
  'Under 2 dots/module (<0.25 mm) a phone camera cannot resolve the code. ' +
  '2 dots is risky (hold the phone very close, good light). ' +
  '3 dots usually works. 4+ dots (≥0.5 mm) scans reliably. ' +
  'Dots/bars styles shrink the black area, so they need one extra dot. ' +
  'To get bigger modules: enlarge the code, shorten the payload (MeCard instead of vCard, short URLs), ' +
  'lower the ECC level, or reduce the quiet zone.';

/**
 * Rate how likely a printed code is to scan.
 * @param {number} moduleDots - module size in printer dots (may be fractional)
 * @param {Object} [opts]
 * @param {string} [opts.moduleStyle]
 * @param {boolean} [opts.snapped]
 * @returns {{level: 'bad'|'risky'|'fair'|'good', label: string, detail: string}}
 */
export function rateScannability(moduleDots, { moduleStyle = 'square', snapped = true } = {}) {
  const styled = moduleStyle !== 'square';
  const effective = moduleDots - (styled ? 1 : 0);
  let level;
  if (moduleDots < 2 || effective < 1.5) level = 'bad';
  else if (effective < 3) level = 'risky';
  else if (effective < 4) level = 'fair';
  else level = 'good';
  const labels = { bad: 'Too small', risky: 'Hard to scan', fair: 'OK', good: 'Good' };
  const d = Number.isInteger(moduleDots) ? String(moduleDots) : moduleDots.toFixed(1);
  const details = {
    bad: `${d} dot${moduleDots === 1 ? '' : 's'} per module: too small, modules merge when printed.`,
    risky: `${d} dots per module: scanning needs a close, steady phone and good light.`,
    fair: `${d} dots per module: most phones scan this.`,
    good: `${d} dots per module: should scan reliably.`,
  };
  let detail = details[level];
  if (styled) detail += ' Styled modules (dots/bars/rounded) are rated one dot lower.';
  if (!snapped && Math.abs(moduleDots - Math.round(moduleDots)) > 0.01) {
    detail += ' Pixel snap is off, so modules have uneven widths.';
  }
  return { level, label: labels[level], detail };
}

/**
 * Largest version whose modules still get `targetDots` dots at this size.
 */
export function maxVersionForDots(available, quietZone, targetDots = 4) {
  const maxModules = Math.floor(available / targetDots) - 2 * quietZone;
  const v = Math.floor((maxModules - 17) / 4);
  return Math.max(0, Math.min(40, v));
}

/**
 * Analyze a payload/options/size combination for the info strip.
 * @param {string} payload
 * @param {Object} options - qrOptions (normalized internally)
 * @param {Object} ctx
 * @param {number} ctx.available - available square in design pixels (8 px/mm)
 * @param {number} [ctx.pxPerMm=8]
 * @param {number} [ctx.dpi=203] - printer DPI (design grid is always 203)
 * @param {Object} [ctx.lib] - QR library override (tests)
 */
export function analyzeQR(payload, options, { available, pxPerMm = 8, dpi = 203, lib } = {}) {
  const opts = normalizeQROptions(options);
  const ecc = effectiveEcc(opts);
  const payloadBytes = utf8Length(payload);
  const maxBytes = getByteCapacity(40, ecc);
  const base = {
    ok: false,
    ecc,
    eccAuto: ecc !== opts.ecc,
    payloadBytes,
    maxBytes,
    hints: [],
  };
  if (!payload) {
    return { ...base, error: 'Nothing to encode' };
  }
  let matrix;
  try {
    matrix = createMatrix(payload, opts, lib);
  } catch (e) {
    const tooBig = /too big|cannot contain/i.test(String(e && e.message));
    return {
      ...base,
      error: tooBig
        ? `Too much data for ECC ${ecc}: ${payloadBytes} bytes (max ~${maxBytes})`
        : String(e && e.message || e),
    };
  }

  const layout = computeLayout(matrix.size, opts.quietZone, available, opts.snap);
  const moduleDots = layout.snapped ? layout.moduleSize : layout.displayModuleSize;
  const rating = rateScannability(moduleDots, { moduleStyle: opts.moduleStyle, snapped: layout.snapped });
  const usedBits = usedDataBits(matrix);
  const capacityBits = getCapacityBits(matrix.version, ecc);

  // Most actionable hints first (the UI shows the first few)
  const hints = [];
  if (opts.logo && ecc !== 'H') {
    hints.push('A logo destroys modules: use ECC H (or enable auto) so the code still scans.');
  }
  if (opts.snap && !layout.snapped) {
    hints.push('Too small to snap: less than 1 dot per module.');
  }
  // Size that scans: the next whole dot, and at least the "OK" rating
  // (3 dots, or 4 for styled modules that are rated one dot lower)
  let fixMm = null;
  if (rating.level === 'bad' || rating.level === 'risky') {
    const okDots = opts.moduleStyle !== 'square' ? 4 : 3;
    const targetDots = Math.max(okDots, layout.snapped ? layout.moduleSize + 1 : Math.ceil(moduleDots) + 1);
    fixMm = (targetDots * layout.totalModules) / pxPerMm;
  }
  if (rating.level !== 'good') {
    if (fixMm !== null) {
      hints.push(`Make the code ${fixMm.toFixed(1)} mm wide so phones can read it.`);
    } else if (layout.snapped) {
      const nextDots = layout.moduleSize + 1;
      const needMm = (nextDots * layout.totalModules) / pxPerMm;
      hints.push(`Make the code ${needMm.toFixed(1)} mm wide so phones can read it.`);
    }
    const v = maxVersionForDots(available, opts.quietZone, 4);
    if (v >= 1) {
      hints.push(`For 4-dot modules at this size keep the code at version ≤ ${v} (≤ ${getByteCapacity(v, ecc)} bytes at ECC ${ecc}).`);
    } else {
      hints.push('This label is too small for this much data. Shorten the content or use a bigger label.');
    }
  }
  if (opts.quietZone < QR_LIMITS.RECOMMENDED_QUIET_ZONE) {
    hints.push(`Margin is ${opts.quietZone} (4 recommended). Fine at a label edge; keep text and shapes away from the code.`);
  }
  if (opts.invert) {
    hints.push('Inverted codes scan on most phones, but some older scanner apps cannot read them.');
  }
  if (dpi && dpi !== 203) {
    hints.push(`This printer is ${dpi} DPI; the label is resampled from the 203 DPI design grid, so module edges may not stay crisp.`);
  }

  return {
    ...base,
    ok: true,
    version: matrix.version,
    size: matrix.size,
    mask: matrix.mask,
    usedBits,
    capacityBits,
    capacityBytes: getByteCapacity(matrix.version, ecc),
    fillPct: Math.round((usedBits / capacityBits) * 100),
    layout,
    moduleDots,
    moduleMm: moduleDots / pxPerMm,
    printDots: dpi ? moduleDots * dpi / 203 : moduleDots,
    codeMm: (layout.snapped ? layout.canvasSize : available) / pxPerMm,
    rating,
    hints,
    fixMm,
  };
}

// =============================================================================
// RENDERING
// =============================================================================

function roundedRectPath(ctx, x, y, w, h, radii) {
  const [tl, tr, br, bl] = radii;
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  if (tr) ctx.arcTo(x + w, y, x + w, y + tr, tr);
  else ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - br);
  if (br) ctx.arcTo(x + w, y + h, x + w - br, y + h, br);
  else ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + bl, y + h);
  if (bl) ctx.arcTo(x, y + h, x, y + h - bl, bl);
  else ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + tl);
  if (tl) ctx.arcTo(x, y, x + tl, y, tl);
  else ctx.lineTo(x, y);
  ctx.closePath();
}

/**
 * Draw a finder (n = 7) or alignment (n = 5) pattern: an n x n ring one module
 * thick around an (n-4) x (n-4) center, in the chosen eye style.
 * These are always drawn as solid shapes (never dots/bars): scanners locate
 * and sample the code through them, so breaking them up hurts decoding.
 */
function drawEye(ctx, x, y, m, style, n = 7) {
  const half = n / 2;
  const cx = x + half * m;
  const cy = y + half * m;
  const inner = n - 2;
  const core = n - 4;

  ctx.beginPath();
  if (style === 'circle') {
    ctx.arc(cx, cy, half * m, 0, Math.PI * 2);
    ctx.moveTo(cx + (inner / 2) * m, cy);
    ctx.arc(cx, cy, (inner / 2) * m, 0, Math.PI * 2, true);
  } else if (style === 'rounded') {
    const ro = (n / 4) * m;
    const ri = (n / 6.4) * m;
    roundedRectPath(ctx, x, y, n * m, n * m, [ro, ro, ro, ro]);
    roundedRectPath(ctx, x + m, y + m, inner * m, inner * m, [ri, ri, ri, ri]);
  } else {
    ctx.rect(x, y, n * m, n * m);
    ctx.rect(x + m, y + m, inner * m, inner * m);
  }
  ctx.fill('evenodd');

  ctx.beginPath();
  if (style === 'circle') {
    ctx.arc(cx, cy, (core / 2) * m, 0, Math.PI * 2);
  } else if (style === 'rounded' && core > 1) {
    const rc = (core / 3.75) * m;
    roundedRectPath(ctx, x + 2 * m, y + 2 * m, core * m, core * m, [rc, rc, rc, rc]);
  } else {
    ctx.rect(x + 2 * m, y + 2 * m, core * m, core * m);
  }
  ctx.fill();
}

/**
 * Draw the data modules (finders excluded) with a given style.
 * @param {Function} dark - (r,c) => boolean, already excludes finders/logo
 */
function drawModules(ctx, size, dark, origin, m, style) {
  ctx.beginPath();
  if (style === 'dots') {
    const r = m * 0.46;
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        if (!dark(row, col)) continue;
        const cx = origin + (col + 0.5) * m;
        const cy = origin + (row + 0.5) * m;
        ctx.moveTo(cx + r, cy);
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
      }
    }
  } else if (style === 'rounded') {
    const r = m * 0.5;
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        if (!dark(row, col)) continue;
        const up = dark(row - 1, col);
        const down = dark(row + 1, col);
        const left = dark(row, col - 1);
        const right = dark(row, col + 1);
        roundedRectPath(ctx, origin + col * m, origin + row * m, m, m, [
          !up && !left ? r : 0,
          !up && !right ? r : 0,
          !down && !right ? r : 0,
          !down && !left ? r : 0,
        ]);
      }
    }
  } else if (style === 'vbars' || style === 'hbars') {
    const vertical = style === 'vbars';
    const inset = m * 0.1;
    const w = m - 2 * inset;
    const radius = w / 2;
    for (let a = 0; a < size; a++) {
      let b = 0;
      while (b < size) {
        const isD = vertical ? dark(b, a) : dark(a, b);
        if (!isD) { b++; continue; }
        let end = b;
        while (end + 1 < size && (vertical ? dark(end + 1, a) : dark(a, end + 1))) end++;
        const len = (end - b + 1) * m;
        if (vertical) {
          roundedRectPath(ctx, origin + a * m + inset, origin + b * m, w, len, [radius, radius, radius, radius]);
        } else {
          roundedRectPath(ctx, origin + b * m, origin + a * m + inset, len, w, [radius, radius, radius, radius]);
        }
        b = end + 1;
      }
    }
  } else {
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        if (dark(row, col)) ctx.rect(origin + col * m, origin + row * m, m, m);
      }
    }
  }
  ctx.fill();
}

/**
 * Legacy pixel loop: identical output to node-qrcode's qrToImageData()
 * (margin = quiet zone, fractional scale). Used for unsnapped square codes so
 * designs saved before advanced options render pixel-for-pixel the same.
 */
function legacyPixels(imageData, matrix, quietZone, scale, dark, fg, bg) {
  const { size } = matrix;
  const px = imageData.data;
  const imgWidth = imageData.width;
  const margin = quietZone * scale;
  for (let i = 0; i < imgWidth; i++) {
    for (let j = 0; j < imgWidth; j++) {
      let on = false;
      if (i >= margin && j >= margin && i < imgWidth - margin && j < imgWidth - margin) {
        const r = Math.floor((i - margin) / scale);
        const c = Math.floor((j - margin) / scale);
        on = r < size && c < size && dark(r, c);
      }
      const v = on ? fg : bg;
      const k = (i * imgWidth + j) * 4;
      px[k] = px[k + 1] = px[k + 2] = v;
      px[k + 3] = 255;
    }
  }
}

function drawLogo(ctx, logo, x, y, w, fgColor, bgColor, getImage) {
  // Paper-colored box with a small inset for the logo
  ctx.fillStyle = logo.type === 'text' ? bgColor : '#ffffff';
  ctx.fillRect(x, y, w, w);
  const pad = Math.max(1, w * 0.08);
  const inner = w - 2 * pad;
  if (logo.type === 'image') {
    const img = getImage ? getImage(logo.data) : null;
    if (!img) return false;
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) return false;
    const s = Math.min(inner / iw, inner / ih);
    const dw = iw * s;
    const dh = ih * s;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, x + (w - dw) / 2, y + (w - dh) / 2, dw, dh);
    return true;
  }
  // Text badge
  const text = logo.text;
  let fontSize = inner * (text.length <= 2 ? 0.8 : 0.6);
  ctx.font = `bold ${fontSize}px Inter, Arial, sans-serif`;
  const measured = ctx.measureText(text).width;
  if (measured > inner) {
    fontSize *= inner / measured;
    ctx.font = `bold ${fontSize}px Inter, Arial, sans-serif`;
  }
  ctx.fillStyle = fgColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + w / 2, y + w / 2 + fontSize * 0.05);
  return true;
}

/** Force every pixel to pure black or white (alpha blended over white) */
export function binarize(imageData, threshold = 128) {
  const px = imageData.data;
  for (let k = 0; k < px.length; k += 4) {
    const a = px[k + 3] / 255;
    const gray = (0.299 * px[k] + 0.587 * px[k + 1] + 0.114 * px[k + 2]) * a + 255 * (1 - a);
    const v = gray < threshold ? 0 : 255;
    px[k] = px[k + 1] = px[k + 2] = v;
    px[k + 3] = 255;
  }
  return imageData;
}

/**
 * Render a QR code to a new canvas.
 * Output is strictly black/white so it thresholds identically at print time.
 * @param {string} payload
 * @param {Object} options - qrOptions (normalized internally)
 * @param {number} available - available square size in pixels (printer dots)
 * @param {Object} env
 * @param {Function} env.createCanvas - (w, h) => canvas
 * @param {Function} [env.getImage] - (dataUrl) => loaded image or null
 * @param {Object} [env.lib] - QR library override
 * @returns {{canvas, layout, matrix, pending: boolean}}
 *   pending = a logo image was not decoded yet (don't cache the result)
 */
export function renderQRCode(payload, options, available, env) {
  const opts = normalizeQROptions(options);
  const matrix = createMatrix(payload, opts, env.lib);
  const { size } = matrix;
  const layout = computeLayout(size, opts.quietZone, available, opts.snap);
  const m = layout.moduleSize;
  const canvas = env.createCanvas(layout.canvasSize, layout.canvasSize);
  const ctx = canvas.getContext('2d');
  const fg = opts.invert ? 255 : 0;
  const bg = opts.invert ? 0 : 255;
  const fgColor = opts.invert ? '#ffffff' : '#000000';
  const bgColor = opts.invert ? '#000000' : '#ffffff';

  const logo = opts.logo ? logoArea(size, opts.logoSize) : null;
  const inLogo = (r, c) => logo && r >= logo.start && r < logo.end && c >= logo.start && c < logo.end;
  const inBounds = (r, c) => r >= 0 && c >= 0 && r < size && c < size;

  const legacySquare = opts.moduleStyle === 'square' && opts.eyeStyle === 'square' && !layout.snapped;
  const origin = opts.quietZone * m;

  if (legacySquare) {
    const img = ctx.createImageData(layout.canvasSize, layout.canvasSize);
    legacyPixels(img, matrix, opts.quietZone, m, (r, c) => matrix.isDark(r, c) && !inLogo(r, c), fg, bg);
    ctx.putImageData(img, 0, 0);
  } else {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, layout.canvasSize, layout.canvasSize);
    ctx.fillStyle = fgColor;
    // Alignment patterns are drawn solid like the finders (unless a logo
    // covers them; then their remaining modules are drawn as data)
    const aligns = alignmentPatternCenters(matrix.version).filter(([ar, ac]) =>
      !(logo && ar + 2 >= logo.start && ar - 2 < logo.end && ac + 2 >= logo.start && ac - 2 < logo.end));
    const inAlign = (r, c) => aligns.some(([ar, ac]) => Math.abs(r - ar) <= 2 && Math.abs(c - ac) <= 2);
    const dataDark = (r, c) => inBounds(r, c) && !isFinderModule(r, c, size) && !inLogo(r, c) &&
      !inAlign(r, c) && matrix.isDark(r, c);
    drawModules(ctx, size, dataDark, origin, m, opts.moduleStyle);
    ctx.fillStyle = fgColor;
    for (const [r, c] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
      drawEye(ctx, origin + c * m, origin + r * m, m, opts.eyeStyle, 7);
    }
    for (const [r, c] of aligns) {
      drawEye(ctx, origin + (c - 2) * m, origin + (r - 2) * m, m, opts.eyeStyle, 5);
    }
  }

  let pending = false;
  if (logo) {
    const lx = origin + logo.start * m;
    const ok = drawLogo(ctx, opts.logo, lx, lx, logo.count * m, fgColor, bgColor, env.getImage);
    if (!ok && opts.logo.type === 'image') pending = true;
  }

  // Pure black/white output: anti-aliased edges of styled shapes and logos
  // are thresholded here, once, at the final pixel grid.
  const data = ctx.getImageData(0, 0, layout.canvasSize, layout.canvasSize);
  ctx.putImageData(binarize(data), 0, 0);

  return { canvas, layout, matrix, pending };
}
