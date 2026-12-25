# Phomymo User Manual

A guide to designing and printing labels with the Phomymo label designer. This is the manual for an independent fork of [Phomymo by transcriptionstream](https://github.com/transcriptionstream/phomymo).

## Table of Contents

1. [Getting Started](#getting-started)
2. [Adding Elements](#adding-elements)
3. [Element Properties](#element-properties)
4. [Templates and Batch Printing](#templates-and-batch-printing)
5. [Print Settings](#print-settings)
6. [Custom Printer Definitions](#custom-printer-definitions)

---

## Getting Started

Open [alioun.github.io/phomymo](https://alioun.github.io/phomymo/) in Chrome, Edge or another Chromium-based browser, or in Firefox 151 or newer on a computer. The app also works in Chrome on Android. Printing from iOS is not supported.

![App loaded](screenshots/01-getting-started/01-app-loaded.png)

### The Interface

The interface has three main areas:

- **Toolbar** (top) - Buttons to add elements, undo/redo, arrange layers, save/load, and export
- **Canvas** (center) - Your label design area with zoom controls
- **Properties Panel** (right) - Edit the selected element's properties

![Interface overview](screenshots/01-getting-started/02-interface-overview.png)

### Connecting a Printer

1. Click **Connect** in the top toolbar
2. Select your Phomemo printer from the Bluetooth device picker
3. The app auto-detects your printer model and configures the correct settings

#### In Firefox

1. Turn the printer on and pair it in your computer's Bluetooth settings
2. Click **Connect**, then **Choose port**, and allow serial port access when Firefox asks
3. Choose the printer's port (on Windows, the D30 is listed as **JL_SPP**)
4. Choose your printer model

Firefox forgets the printer when the page is reloaded or closed, and then asks for the port again. As long as the tab stays open, Phomymo reconnects by itself when you print.

Windows also lists unused ports called "Bluetooth Peripheral Device". Phomymo tells you when you've picked one of those. To remove them, open **Settings > Bluetooth & devices > Devices > More Bluetooth settings > COM Ports** and remove the ones marked **Incoming**, unless another program or device uses them.

You can also use **USB** for PM-241 shipping label printers by switching the connection type dropdown.

---

## Adding Elements

Use the toolbar buttons to add elements to your label. Each element appears on the canvas and can be dragged, resized, and rotated.

### Text

Click **Text** to add a text element. It starts in inline edit mode - type your text and click outside to finish.

![Text element added](screenshots/02-adding-elements/01-text-element-added.png)

### Barcodes

Click **Barcode** to add a barcode. The default format is Code 128 - change it in the properties panel.

![Barcode added](screenshots/02-adding-elements/02-barcode-element-added.png)

### QR Codes

Click **QR** to add a QR code. Enter any text or URL in the properties panel.

![QR code added](screenshots/02-adding-elements/03-qr-element-added.png)

### Shapes

Click **Shape** to open the shape menu, then pick from rectangle, ellipse, triangle, or line.

![Shape dropdown](screenshots/02-adding-elements/04-shape-dropdown.png)

![Rectangle added](screenshots/02-adding-elements/05-rectangle-element-added.png)

### Images

Click **Image** to import a picture from your device. Images can be scaled, cropped, and dithered for thermal printing.

![Image added](screenshots/02-adding-elements/06-image-element-added.png)

### Multiple Elements

You can add as many elements as you need. Use the layer buttons (Raise/Lower) to control which elements appear on top.

![All elements](screenshots/02-adding-elements/07-all-elements-on-canvas.png)

---

## Element Properties

Click any element on the canvas to select it. The properties panel on the right updates to show that element's settings.

### Text Properties

Text elements have the most options: font family, size, bold/italic/underline, text color, background color, horizontal and vertical alignment, word wrap, and auto-scale.

![Text properties panel](screenshots/03-element-properties/01-text-properties-panel.png)

Change the text content in the textarea and adjust styling with the buttons and inputs below.

![Text modified](screenshots/03-element-properties/02-text-properties-modified.png)

### Barcode Properties

Set the barcode data and format (Code 128, EAN-13, UPC-A, or Code 39). You can toggle the text display below the barcode.

![Barcode properties](screenshots/03-element-properties/03-barcode-properties-panel.png)

![Barcode modified](screenshots/03-element-properties/04-barcode-properties-modified.png)

### QR Code Properties

Enter the data to encode. The QR code auto-sizes based on content length.

![QR properties](screenshots/03-element-properties/05-qr-properties-panel.png)

![QR modified](screenshots/03-element-properties/06-qr-properties-modified.png)

### Advanced QR codes

Pick a content type (Text, URL, Wi-Fi, Contact, Email, Phone, SMS, Place, Event) and fill in the form; the encoded payload is shown below it and can be edited directly (**Raw** hides the form). For contacts, MeCard makes a much smaller code than vCard, which matters on narrow labels. Under **Appearance** you can set error correction, module and eye styles, the quiet zone, invert, and a center logo (adding one raises error correction to H). Keep **Snap to printer dots** on: every module then prints as a whole number of dots. The info strip shows the version, the module size in mm and dots, and a rating: under 2 dots per module won't scan, 2 is risky, 3 is usually fine, and 4 or more is reliable. `{{Field}}` and `[[expression]]` placeholders work in every form field.

### Shape Properties

Choose the shape type, fill style (solid, dithered grayscale, or none), stroke color, line thickness, and rounded corners (rectangles only).

![Shape properties](screenshots/03-element-properties/07-shape-properties-panel.png)

![Shape modified](screenshots/03-element-properties/08-shape-properties-modified.png)

### Position and Size

All sizes are in millimeters. With something selected, the top of the properties panel shows its **Width** and **Height**, and its distance to the **Left**, **Right**, **Top** and **Bottom** edge of the label. Type a number (decimals are fine, like 7.5) and press Enter. A new width or height keeps the top left corner in place; a new distance moves the item without resizing it. Printers have 8 dots per millimeter, so sizes print to the nearest dot.

- **Snapping** - Dragging snaps to every 0.5 mm, to the safe margin, and to other items. Hold Alt to place things freely.
- **Scrolling** - Scroll over any size field to change it by 0.5 mm. Hold Shift for 1 mm, or Alt for one printer dot.
- **Fill label** - Makes the selected item as big as fits inside the safe margin. Text also gets the biggest letters that fit, pictures keep their proportions, and QR codes and barcodes get the largest size that prints sharply.
- **Biggest text for box** - Keeps the text's box as it is and gives it the biggest letters that fit.
- **Safe margin** - The dashed line is 1 mm from the edge. You can change it, or set it to 0, when nothing is selected. Items that cross it show a warning but still print.
- **Text size** - This is the height of a capital letter.
- **QR codes and barcodes** - Only some sizes print sharply. The panel shows the size that will print and offers the nearest sharp ones.
- **Several items** - Select them to give them the same width or height, or to set the gap between them.
- **Lock** - Keeps an item from being dragged or nudged. Typed numbers still work.
- **Real size** - Shows the label as big as it prints. The first time, you match an outline on screen to something with a known size: an A4 sheet, a bank card, a euro note or coin, or a ruler. Bigger things give a more exact result.
- **Print ruler** - Prints millimeter marks on one label, so you can check sizes against a real ruler.

![Position properties](screenshots/03-element-properties/09-position-properties.png)

---

## Templates and Batch Printing

Templates let you print multiple labels with different data - like name badges, product labels, or address labels.

### Creating Template Fields

Use `{{FieldName}}` syntax in any text, barcode, or QR code element. For example, type `{{Name}} - ${{Price}}` in a text element.

When template fields are detected, a purple **Template** button appears in the toolbar.

![Template field in text](screenshots/04-templates-batch/01-template-field-in-text.png)

### Template Panel

Click the template button to open the template panel, which shows your detected fields and data management options.

![Template panel](screenshots/04-templates-batch/02-template-panel-open.png)

### Importing Data

Click **Manage Data** to open the data dialog. You can import a CSV file or manually add rows.

![Empty data dialog](screenshots/04-templates-batch/03-template-data-dialog-empty.png)

Click **Import CSV** and select your file. The CSV headers should match your field names (e.g., `Name,Price`).

![CSV imported](screenshots/04-templates-batch/04-csv-data-imported.png)

### Previewing Labels

Click **Preview** to see all your labels rendered with the data. Click any thumbnail to see it full-size.

![Preview grid](screenshots/04-templates-batch/05-preview-grid.png)

### Batch Printing

Click **Print All** to print every label in sequence. A progress indicator shows the current label being printed. You can cancel at any time.

---

## Print Settings

Click the **gear icon** in the toolbar to open print settings.

![Print settings dialog](screenshots/05-print-settings/01-print-settings-dialog.png)

### Choosing a Printer Model

The **Printer Model** dropdown lists all supported printers. The default is **Auto-detect**, which identifies your printer from its Bluetooth name.

![Printer dropdown](screenshots/05-print-settings/02-printer-model-dropdown.png)

If auto-detection doesn't work (e.g., your printer broadcasts a serial number instead of a model name), select your model manually.

![Printer selected](screenshots/05-print-settings/03-printer-selected.png)

### Print Density

The density slider controls how dark the print is (1 = light, 8 = dark). Some printers may not respond to this setting.

![Density adjusted](screenshots/05-print-settings/04-density-adjusted.png)

### Other Settings

- **Copies** - Number of copies to print
- **Feed After Print** - How much blank space to feed after the label

Click **Save** to apply your settings. They persist across sessions.

![Settings saved](screenshots/05-print-settings/05-settings-saved.png)

---

## Custom Printer Definitions

If your printer isn't in the built-in list, or if you need to tweak settings for your specific hardware, you can create custom printer definitions.

### Opening the Manager

In Print Settings, click **Manage Printers** to open the printer definitions manager.

![Printer definitions list](screenshots/06-custom-printers/01-printer-defs-list.png)

### Adding a New Printer

Click **Add New Printer** to open the editor form.

![New printer form](screenshots/06-custom-printers/02-new-printer-form.png)

Fill in the fields:

- **ID** - Unique identifier (lowercase, no spaces)
- **Display Name** - What appears in the dropdown
- **Group** - Dropdown group label
- **Protocol** - The print protocol your printer uses (M-series, M02, M110, D-series, P12/Tape, or TSPL)
- **Width (bytes)** - Print head width (each byte = 8 pixels = ~1mm at 203 DPI)
- **DPI** - 203 (standard) or 300 (high-res)
- **Alignment** - How the label is positioned on the print head
- **Auto-detect Patterns** - BLE device name prefixes for automatic recognition

![Filled form](screenshots/06-custom-printers/03-new-printer-filled.png)

After saving, your custom printer appears in the list with a **custom** badge and in all printer dropdowns.

![Custom in list](screenshots/06-custom-printers/04-custom-printer-in-list.png)

### Editing Built-in Printers

Click **Edit** on any built-in printer to override its settings. Modified built-ins show a **modified** badge.

![Editing built-in](screenshots/06-custom-printers/05-editing-builtin.png)

![Modified badge](screenshots/06-custom-printers/06-modified-builtin-in-list.png)

### Deleting and Resetting

- **Delete** - Removes custom printers you created
- **Reset** - Reverts a modified built-in printer back to its original settings

![After delete](screenshots/06-custom-printers/07-after-delete.png)

![After reset](screenshots/06-custom-printers/08-after-reset.png)

All custom and modified printer definitions are saved in your browser's localStorage and persist across sessions.
