# Phomymo Bluetooth bridge

**You probably don't need this.** Firefox 151 and newer can print without it: see the main README. The bridge is an optional fallback for browsers with neither Web Bluetooth nor Web Serial (Safari, older Firefox), and for printers that don't show up as a serial port.
 The bridge is a small Node.js program that runs on your computer and does the Bluetooth part for the page. Phomymo then works the same as it does in Chrome.

## Start it

You need [Node.js](https://nodejs.org) 18 or newer. From the Phomymo folder:

```bash
cd bridge && npm install && npm start
```

Then open **http://localhost:8787** in Firefox and click **Connect**. Keep the terminal window open while you print.

Once dependencies are installed, `node bridge/phomymo-bridge.mjs` from the Phomymo folder starts it too.

In browsers without Web Serial, the hosted app at https://alioun.github.io/phomymo/ also finds a running bridge. Opening http://localhost:8787 is still the simplest option, because that page always uses the bridge and matches its version.

## Options

| Option | What it does |
|--------|--------------|
| `--port <n>` | Listen on another port (default `8787`). The page looks for the bridge on its own origin first, then on `127.0.0.1:8787`. |
| `--allow-origin <url>` | Let another site use the bridge, e.g. your own copy of Phomymo. Repeatable. |
| `--mock` | Simulate a Phomemo D30 instead of using real Bluetooth. Useful for trying things out or for testing. |
| `--open` | Open the app in your default browser after starting. |
| `--verbose` | Log every request. |

## Security

- The bridge listens on the loopback interface only (`127.0.0.1` / `::1`), so other machines on your network can't reach it.
- A page can only open the Bluetooth WebSocket if its origin is allowed. The defaults are `http://localhost:<port>`, `http://127.0.0.1:<port>` and `https://alioun.github.io`. Any other website you visit is refused, and so are requests with no `Origin` header. The bridge also checks the `Host` header, which guards against DNS rebinding.
- When a page closes, the bridge stops that page's scans and disconnects its printers.

## Platform notes

The bridge uses [`@stoprocent/noble`](https://github.com/stoprocent/noble), which ships prebuilt native bindings:

- **Windows 10/11**: uses the built-in WinRT Bluetooth stack. No drivers needed.
- **macOS**: uses CoreBluetooth. The first time it runs, allow your terminal app to use Bluetooth (System Settings → Privacy & Security → Bluetooth).
- **Linux**: uses BlueZ over HCI. Either run with `sudo`, or grant Node raw-socket access once: `sudo setcap cap_net_raw+eip "$(readlink -f "$(which node)")"`.

Don't pair the printer in your OS Bluetooth settings, and close the Phomemo phone app. Most printers accept only one connection at a time.

## Protocol

The bridge and page exchange one JSON object per WebSocket message on `/bridge`:

- Request (page → bridge): `{ "id": 1, "op": "write", ... }`
- Response: `{ "id": 1, "ok": true, "result": ... }` or `{ "id": 1, "ok": false, "error": { "name", "message" } }`
- Event (bridge → page, unsolicited): `{ "event": "notify", ... }`

UUIDs are always full 128-bit lowercase strings (`0000ff02-0000-1000-8000-00805f9b34fb`). Binary data is base64.

| Op | Params | Result |
|----|--------|--------|
| `hello` | | `{ name, version, protocol, platform, backend, mock, adapterState }` |
| `scan` | `namePrefixes?` | starts streaming `device` events |
| `stopScan` | | |
| `connect` | `deviceId` | `{ id, name }` |
| `disconnect` | `deviceId` | |
| `discover` | `deviceId` | `{ services: [{ uuid, characteristics: [{ uuid, properties }] }] }` |
| `write` | `deviceId, service, characteristic, data, withResponse` | |
| `read` | `deviceId, service, characteristic` | `{ data }` |
| `subscribe` / `unsubscribe` | `deviceId, service, characteristic` | |

Events:

| Event | Fields |
|-------|--------|
| `device` | `device: { id, name, rssi, serviceUuids }` |
| `notify` | `deviceId, service, characteristic, data` |
| `disconnected` | `deviceId` |
| `adapterState` | `state` (`poweredOn`, `poweredOff`, `unauthorized`, ...) |

On the page side, `src/web/bridge-bluetooth.js` wraps this protocol in a `navigator.bluetooth`-compatible object, including an in-app device picker, so `ble.js` runs unchanged.
