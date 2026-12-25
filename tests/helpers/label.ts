import { expect, Page } from '@playwright/test';
import { waitForAppReady, dismissInfoDialog } from './app';

export type Size = { width: number; height: number; turned?: boolean };

export const box = (id: string, x: number, y: number, width: number, height: number) => ({
  id, type: 'shape', zone: 0, x, y, width, height, rotation: 0,
  shapeType: 'rectangle', fill: 'black', stroke: 'none', strokeWidth: 2, cornerRadius: 0,
});

/** Open the app with a label already on the canvas */
export async function openWith(page: Page, elements: object[], labelSize: Size, printerModel?: string) {
  await fakeSerial(page);
  await page.addInitScript(({ elements, labelSize, printerModel }) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('phomymo_info_seen', 'true');
    localStorage.setItem('phomymo_autosave', JSON.stringify({ v: 1, savedAt: Date.now(), elements, labelSize }));
    if (printerModel) localStorage.setItem('phomymo_print_settings', JSON.stringify({ printerModel, density: 6, feed: 32 }));
  }, { elements, labelSize, printerModel });
  await page.goto('/', { waitUntil: 'networkidle' });
  await waitForAppReady(page);
  await dismissInfoDialog(page);
}

/** What autosave holds once it has caught up */
export async function saved(page: Page) {
  await page.waitForTimeout(1200);
  return page.evaluate(() => JSON.parse(localStorage.getItem('phomymo_autosave')!));
}

/** Print through a fake serial printer and return the image part of what was sent */
export async function printedImage(page: Page) {
  await page.click('#connect-btn');
  await page.click('#serial-guide-continue');
  await expect(page.locator('#printer-info-btn')).toBeVisible();
  await page.evaluate(() => { (window as any).__written.length = 0; });
  await page.click('#print-btn');
  await expect(page.locator('.toast', { hasText: /Printed|first label is out/ })).toBeVisible({ timeout: 20_000 });
  return page.evaluate(() => {
    const bytes: number[] = (window as any).__written;
    const at = bytes.findIndex((_, i) => bytes[i] === 0x1d && bytes[i + 1] === 0x76 && bytes[i + 2] === 0x30);
    const widthBytes = bytes[at + 4] + bytes[at + 5] * 256;
    const rows = bytes[at + 6] + bytes[at + 7] * 256;
    const data = bytes.slice(at + 8, at + 8 + widthBytes * rows);
    let left = Infinity, right = -1, top = Infinity, bottom = -1;
    data.forEach((byte, i) => {
      for (let bit = 0; bit < 8; bit++) {
        if (!((byte >> (7 - bit)) & 1)) continue;
        const x = (i % widthBytes) * 8 + bit;
        const y = Math.floor(i / widthBytes);
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
    });
    return { widthBytes, rows, black: { left, right, top, bottom }, data: data.join(',') };
  });
}

export async function fakeSerial(page: Page) {
  await page.addInitScript(() => {
    delete (Navigator.prototype as any).bluetooth;
    delete (Navigator.prototype as any).usb;
    delete (Navigator.prototype as any).serial;
    const written: number[] = (window as any).__written = [];
    const port: any = {
      getInfo: () => ({}),
      async open() {
        let replies: ReadableStreamDefaultController<Uint8Array>;
        port.readable = new ReadableStream({ start(c) { replies = c; } });
        port.writable = new WritableStream({
          write(chunk: Uint8Array) {
            for (const b of chunk) written.push(b);
            if (chunk.length === 3 && chunk[0] === 0x1f && chunk[2] === 0x08) replies.enqueue(new Uint8Array([0x1a, 0x04, 0x58]));
          },
        });
      },
      async close() {},
    };
    Object.defineProperty(navigator, 'serial', {
      value: { getPorts: async () => [], requestPort: async () => port },
    });
  });
}

/** Screen position of a point on the label, in mm from its top left corner */
export async function onLabel(page: Page, x: number, y: number, size: Size) {
  const canvas = (await page.locator('#preview-canvas').boundingBox())!;
  const zoom = parseFloat((await page.locator('#zoom-level').textContent())!) / 100;
  return {
    x: canvas.x + canvas.width / 2 + (x - size.width / 2) * 8 * zoom,
    y: canvas.y + canvas.height / 2 + (y - size.height / 2) * 8 * zoom,
  };
}

/** Click a point on the label, given in mm */
export async function clickLabel(page: Page, x: number, y: number, size: Size) {
  const at = await onLabel(page, x, y, size);
  await page.mouse.click(at.x, at.y);
}

/** Drag from one point on the label to another, in mm. Stays pressed when `hold` is set. */
export async function dragLabel(page: Page, from: [number, number], to: [number, number], size: Size, hold = false) {
  const a = await onLabel(page, ...from, size);
  const b = await onLabel(page, ...to, size);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 3 });
  await page.mouse.move(b.x, b.y, { steps: 3 });
  if (!hold) await page.mouse.up();
}
