# Phomymo

A free, browser-based label designer for Phomemo thermal printers. No drivers needed - connects via Bluetooth or USB.

**Try it now: https://alioun.github.io/phomymo/**

> This is an independent fork of [Phomymo by transcriptionstream](https://github.com/transcriptionstream/phomymo). It adds Firefox printing, a redesigned interface and advanced QR codes. It isn't affiliated with the original project or with Phomemo.

<p>
  <img src="screenshot.png" alt="Phomymo Label Designer" width="600" />
  <img src="screenshot-mobile.png" alt="Mobile UI" width="200" />
</p>

## Quick Start

1. Open https://alioun.github.io/phomymo/ in Chrome (or any Chromium-based browser). In Firefox 151 or newer, [pair the printer first](#firefox).
2. Click **Connect** to pair with your printer via Bluetooth (or **USB** for PM-241)
3. Design your label and click **Print**

To run locally (Web Bluetooth requires HTTPS or localhost):

```bash
cd src/web
python3 -m http.server 8080
# Open http://localhost:8080 in Chrome
```

**Requires:** Chrome, Edge, or another Chromium-based browser, or [Firefox 151 or newer](#firefox) on a computer. Android Chrome is supported with full touch UI; iOS is not supported. PM-241 printers require USB (WebUSB, Chromium only).

## Firefox

Firefox has no Web Bluetooth, but since version 151 it can use serial ports, and Phomemo printers such as the D30 offer one over Bluetooth. There is nothing to install:

1. Turn the printer on and pair it in your computer's Bluetooth settings.
2. Click **Connect** in Phomymo and allow serial port access when Firefox asks.
3. Choose the printer's port. On Windows, the D30 is listed as **JL_SPP**.
4. Choose your printer model. Firefox can't read it from the printer.

Firefox forgets the printer when the page is reloaded or closed, and then asks for the port again. As long as the tab stays open, Phomymo reconnects by itself when you print.

Windows also lists unused ports called "Bluetooth Peripheral Device". Phomymo tells you when you've picked one of those. To remove them, open **Settings > Bluetooth & devices > Devices > More Bluetooth settings > COM Ports** and remove the ones marked **Incoming**, unless another program or device uses them.

If the port doesn't connect, make sure the printer is awake and not connected to your phone. Shift+click **Connect** lists every serial port, not only Bluetooth ones. On Linux, a Bluetooth printer only gets a serial port after `rfcomm bind`.

Safari, older Firefox versions and Firefox for Android can design and export labels but not print. For those, and for printers without a serial port, there is an optional [local helper](bridge/README.md).

## Features

**Interface** - A redesigned desktop layout: an insert rail on the left, a properties inspector on the right, and a toolbar with history, arrange and align tools. Light, dark and system themes (toggle in the header). Escape closes dialogs, and the keyboard button lists every shortcut.

**Design Elements** - Text (multiple fonts including local system fonts, sizes, styles, alignment, background colors), images with scale/aspect lock, barcodes (Code128, EAN-13, UPC-A, Code39), advanced QR codes, and shapes (rectangle, ellipse, triangle, line) with solid, dithered grayscale, and stroke fills.

**Sizes in mm** - Everything is measured in millimeters. Type an item's width, height and distance to each label edge, the height of its capital letters, line thickness, or the gap between several items. Dragging snaps to 0.5 mm, to the safe margin, and to other items (hold Alt to turn that off) and shows the size as you go. Rulers run along the label, a dashed safe margin warns about items too close to the edge, and a lock keeps finished items in place. QR codes and barcodes offer the sizes that print sharply. **Real size** shows the label as big as it prints, and **Print ruler** prints a test label to check against a real ruler.

**Advanced QR Codes** - Content forms for text, URL, Wi-Fi, contacts (vCard 3.0 or compact MeCard), email, phone, SMS, map location, and calendar events, plus a raw payload editor. Error correction L/M/Q/H, minimum version, mask, and quiet zone settings. Module styles (square, dots, rounded, bars), finder-eye styles, invert, and a center logo (image or text badge; ECC is raised to H automatically). Pixel snapping makes every module a whole number of printer dots, and a live info strip shows version, module size in mm, and a scannability rating, so you can check that small codes (e.g. 12 mm on a D30) will scan.

**Editing** - Drag to move, corner/edge resize handles, rotation. Multi-select (Shift+click), grouping (Ctrl/Cmd+G), undo/redo, keyboard nudge, layer ordering, clipboard image paste (Ctrl/Cmd+V). Align tools line elements up to the safe margin or the label's center, or to each other when several are selected.

**Label Sizes** - Preset sizes for each printer type, round labels, and custom dimensions with decimals, which are kept in the menu until you delete them. Auto-switches based on connected printer. Multi-label rolls with clone or individual zone modes.

**Templates & Batch Printing** - Variable fields with `{{FieldName}}` syntax, CSV import, preview grid, and batch printing with progress tracking.

**Instant Expressions** - Dynamic values at print time using `[[expression]]` syntax: `[[date]]`, `[[time]]`, `[[datetime]]`, or custom formats like `[[date|MM/DD/YYYY]]`. Works in text, barcodes, and QR codes.

**Print Preview** - Toggle dither preview to see exact thermal print output before printing.

**Export** - Save/load designs to browser storage, export/import as JSON, export to PDF or PNG.

**Mobile** - Full-featured touch UI with pinch-to-zoom, two-finger pan, slide-up property panels, and complete feature parity with desktop.

**Printer Status** - Live battery level, paper status, firmware version, and serial number with auto-query on connect.

## Supported Printers

| Model | Width | Notes |
|-------|-------|-------|
| P12 / P12 Pro | 12mm | Continuous tape label maker |
| A30 | 12-15mm | Continuous tape, faster print speed |
| M02 / M02S / M02X | 48mm (384px) | Mini pocket printers, continuous paper |
| M02 Pro | 53mm (626px) | 300 DPI high-resolution mini printer |
| M03 | 53mm (432px) | Mini sticker printer |
| T02 | 48mm (384px) | Mini sticker printer |
| M04S / M04AS | 53/80/110mm | 300 DPI multi-width printer (select paper size in settings) |
| M110 / M120 | 48mm (384px) | Narrow label makers |
| M200 / M250 | 75mm (608px) | Mid-size labels |
| M220 / M221 | 72mm (576px) | Wide labels |
| M260 | 72mm (576px) | Wide label maker |
| D30 / D35 / D50 / D110 | 12-15mm | Smart mini label makers (rotated protocol) |
| Q30 / Q30S | 12-15mm | Similar to D30 |
| PM-241 / PM-241-BT | 102mm (4") | Shipping labels, USB only (TSPL protocol) |
| D520 | variable | Shipping label printer, various sizes, over BLE (TSPL protocol) |

The app auto-detects your printer model from the Bluetooth device name and configures the correct protocol, print width, DPI, and label presets. If auto-detection fails, you can manually select your model in Print Settings, or the app will prompt you on first connection.

D-series printers print labels rotated 90° - the app handles this automatically. PM-241 printers use Bluetooth Classic (not BLE), so use the USB connection instead.

## Custom Printer Definitions

You can add, edit, and override printer definitions through **Print Settings > Manage Printers**. This lets you:

- **Add new printers** not yet in the built-in list with your own protocol, width, DPI, and alignment settings
- **Override built-in printers** to adjust settings like alignment or width for your specific hardware
- **Set auto-detect patterns** so your custom definitions are recognized automatically by BLE device name

Custom definitions are saved in your browser's localStorage and take priority over built-ins. Modified built-in printers can be reset to defaults at any time.

Built-in definitions are loaded from `printers.json` at startup.

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Ctrl/Cmd + Z` | Undo |
| `Ctrl/Cmd + Shift + Z` | Redo |
| `Ctrl/Cmd + D` | Duplicate selected |
| `Ctrl/Cmd + G` | Group selected |
| `Ctrl/Cmd + Shift + G` | Ungroup |
| `Ctrl/Cmd + V` | Paste image from clipboard |
| `Delete / Backspace` | Delete selected |
| `Arrow keys` | Move by 0.5 mm |
| `Shift + Arrow keys` | Move by 1 mm |
| `Alt + Arrow keys` | Move by one printer dot |
| `Alt` while dragging | Turn snapping off |
| `Shift + Click` | Add to selection |
| R | Rotate the label (horizontal or vertical) |

## Connection Tips

When the Bluetooth device picker appears, select the device showing a **signal strength indicator**. Devices listed without signal strength may be cached/ghost entries that won't connect properly.

## USB on Linux

On Linux, the kernel's generic USB printer driver (`usblp`) auto-binds to thermal printers when they're plugged in and claims the printer interface. WebUSB then can't claim the same interface and you'll see:

```
Failed to execute 'claimInterface' on 'USBDevice': Unable to claim interface.
```

You need to release the device from `usblp`. Pick one:

**Quick test (non-persistent):** unload the module without unplugging the printer.

```bash
sudo modprobe -r usblp
```

Click Connect again. `usblp` will rebind on the next replug or reboot.

**Persistent (blacklist):** prevents `usblp` from ever loading. Simple, but **breaks CUPS / `lp` printing for all USB printers** on this machine.

```bash
echo 'blacklist usblp' | sudo tee /etc/modprobe.d/blacklist-usblp.conf
sudo modprobe -r usblp
```

**Persistent (per-device, recommended if you also use CUPS):** detach `usblp` only from the Phomemo. Get the printer's vendor/product ID with `lsusb`, then create `/etc/udev/rules.d/70-phomemo-webusb.rules`:

```
# Replace XXXX:YYYY with your IDs from `lsusb`
SUBSYSTEM=="usb", ATTR{idVendor}=="XXXX", ATTR{idProduct}=="YYYY", MODE="0660", TAG+="uaccess"
ACTION=="add", SUBSYSTEM=="usb", ATTR{idVendor}=="XXXX", ATTR{idProduct}=="YYYY", \
  RUN+="/bin/sh -c 'echo -n %k:1.0 > /sys/bus/usb/drivers/usblp/unbind 2>/dev/null || true'"
```

Reload and replug:

```bash
sudo udevadm control --reload-rules
```

### Printer model not auto-detected on USB

Many Phomemo printers report a generic name like "USB Composite Device" over USB rather than a recognizable model string. When this happens, the app will prompt you to pick the model on first connection and remember your choice for next time. You can also set it manually in Print Settings → Printer Model.

## Project Structure

```
phomymo/
├── src/
│   └── web/
│       ├── index.html     # Main UI
│       ├── ui.js          # Theme toggle, menu state, Escape handling
│       ├── theme.css      # App shell and component styles
│       ├── palette.css    # Light/dark color tokens
│       ├── tailwind.config.js # Maps Tailwind colors to the tokens
│       ├── app.js         # Application logic
│       ├── canvas.js      # Canvas rendering & dithering
│       ├── elements.js    # Element management
│       ├── handles.js     # Selection handles
│       ├── storage.js     # localStorage persistence
│       ├── templates.js   # Variable substitution & CSV
│       ├── ble.js         # Web Bluetooth transport
│       ├── serial.js      # Bluetooth printing over Web Serial (Firefox)
│       ├── bridge-bluetooth.js # Web Bluetooth shim + device picker for the bridge
│       ├── usb.js         # WebUSB transport
│       ├── printer.js     # Print protocols
│       ├── printers.json  # Built-in printer definitions
│       ├── constants.js   # Shared constants
│       └── utils/
│           ├── bindings.js   # Event binding helpers
│           ├── errors.js     # Error handling
│           └── validation.js # Input validation
├── bridge/
│   └── phomymo-bridge.mjs # Optional Bluetooth helper for older browsers
└── README.md
```

## Acknowledgments

Protocol research and inspiration:

- [vivier/phomemo-tools](https://github.com/vivier/phomemo-tools) - CUPS driver with reverse-engineered protocol
- [yaddran/thermal-print](https://github.com/yaddran/thermal-print) - Printer status query commands
- [ooki1jp](https://github.com/vivier/phomemo-tools/issues/27#issuecomment-3850158579) - M04AS/M04S protocol reverse-engineering

Libraries: [JsBarcode](https://github.com/lindell/JsBarcode), [node-qrcode](https://github.com/soldair/node-qrcode), [jsPDF](https://github.com/parallax/jsPDF)

## License

MIT License, as stated by the [original project](https://github.com/transcriptionstream/phomymo).
