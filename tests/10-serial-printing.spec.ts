import { test, expect, Page } from '@playwright/test';
import { waitForAppReady, dismissInfoDialog } from './helpers/app';

type Options = { serial?: boolean; failOpen?: boolean; silentPorts?: number };

/** Pretend to be a browser without Web Bluetooth and WebUSB, optionally with a serial printer */
async function fakeBrowser(page: Page, { serial = true, failOpen = false, silentPorts = 0 }: Options = {}) {
  await page.addInitScript(({ serial, failOpen, silentPorts }) => {
    delete (Navigator.prototype as any).bluetooth;
    delete (Navigator.prototype as any).usb;
    delete (Navigator.prototype as any).serial;
    if (!serial) return;

    const log = { written: [] as number[], requests: [] as any[], opens: 0, closed: 0, unplug: () => {} };
    (window as any).__serial = log;
    let replies: ReadableStreamDefaultController<Uint8Array>;
    const port: any = {
      readable: null,
      writable: null,
      getInfo: () => ({ bluetoothServiceClassId: '00001101-0000-1000-8000-00805f9b34fb' }),
      async open() {
        log.opens++;
        if (failOpen) throw new DOMException('Failed to open serial port', 'NetworkError');
        port.readable = new ReadableStream({ start(c) { replies = c; } });
        port.writable = new WritableStream({
          write(chunk: Uint8Array) {
            // Like the unused ports of Windows: opens, then never takes a byte
            if (log.requests.length <= silentPorts) return new Promise(() => {});
            log.written.push(...chunk);
            if (chunk[0] === 0x1f && chunk[2] === 0x08) replies.enqueue(new Uint8Array([0x1a, 0x04, 0x1a]));
            // Firmware query: answer with battery 26% (0x1A, same as a reply header),
            // paper and firmware in a single read
            if (chunk[0] === 0x1f && chunk[2] === 0x07) {
              replies.enqueue(new Uint8Array([0x1a, 0x04, 0x1a, 0x1a, 0x06, 0x89, 0x1a, 0x07, 1, 2, 3]));
            }
          },
        });
      },
      async close() { log.closed++; },
    };
    log.unplug = () => replies.error(new DOMException('Device lost', 'NetworkError'));
    Object.defineProperty(navigator, 'serial', {
      value: {
        getPorts: async () => [],
        requestPort: async (options: any) => {
          if (!navigator.userActivation?.isActive) throw new DOMException('No user activation', 'SecurityError');
          log.requests.push(options);
          (window as any).__hintDuringChoice = !document.querySelector('#port-hint')!.classList.contains('hidden');
          return port;
        },
      },
    });
  }, { serial, failOpen, silentPorts });
}

async function open(page: Page) {
  await page.goto('/', { waitUntil: 'networkidle' });
  await waitForAppReady(page);
}

const written = (page: Page) => page.evaluate(() =>
  (window as any).__serial.written.map((b: number) => b.toString(16).padStart(2, '0')).join(' '));

async function connectD30(page: Page) {
  await page.click('#connect-btn');
  await page.click('#serial-guide-continue');
  await expect(page.locator('#printer-model-prompt')).toBeVisible();
  const d30 = await page.locator('#prompt-model-select option', { hasText: 'D30' }).first().getAttribute('value');
  await page.selectOption('#prompt-model-select', d30!);
  await page.click('#prompt-model-confirm');
}

test.describe('Printing without Web Bluetooth', () => {
  test('connects and prints over the Bluetooth serial port', async ({ page }) => {
    await fakeBrowser(page);
    await open(page);
    await dismissInfoDialog(page);
    await expect(page.locator('#compat-dialog')).toBeHidden();

    await page.click('#add-text');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await connectD30(page);

    expect(await page.evaluate(() => (window as any).__serial.requests)).toEqual(
      [/Linux/.test(await page.evaluate(() => navigator.userAgent)) ? {} : { filters: [{ bluetoothServiceClassId: 0x1101 }] }]);
    await expect(page.locator('#printer-info-summary')).toContainText('26%');
    await expect.poll(() => written(page)).toContain('1f 11 09'); // the last status question

    await page.click('#print-btn');
    await expect(page.locator('.toast', { hasText: /Printed|first label is out/ })).toBeVisible({ timeout: 20_000 });
    const bytes = await written(page);
    expect(bytes).toContain('1f 11 0a'); // die-cut labels
    expect(bytes).toContain('1b 40 1d 76 30 00'); // D-series raster header
    expect(bytes.endsWith('1b 64 00')).toBe(true);
  });

  test('status queries never land inside a label being printed', async ({ page }) => {
    await fakeBrowser(page);
    await open(page);
    await dismissInfoDialog(page);
    await connectD30(page);
    await page.click('#print-btn');
    await expect(page.locator('.toast', { hasText: /Printed|first label is out/ })).toBeVisible({ timeout: 20_000 });
    // The label is blank, so any set bit in the image came from somewhere else
    const stray = await page.evaluate(() => {
      const b: number[] = (window as any).__serial.written;
      const at = b.findIndex((_, i) => b[i] === 0x1d && b[i + 1] === 0x76 && b[i + 2] === 0x30);
      const length = (b[at + 4] + b[at + 5] * 256) * (b[at + 6] + b[at + 7] * 256);
      return b.slice(at + 8, at + 8 + length).filter(Boolean);
    });
    expect(stray).toEqual([]);
  });

  test('pressing Print first waits for the printer model', async ({ page }) => {
    await fakeBrowser(page);
    await open(page);
    await dismissInfoDialog(page);
    await page.click('#print-btn');
    await page.click('#serial-guide-continue');
    await expect(page.locator('#printer-model-prompt')).toBeVisible();
    await page.waitForTimeout(500);
    expect(await written(page)).not.toContain('1d 76 30');
  });

  test('the guide can be cancelled, and is skipped after a first connection', async ({ page }) => {
    await fakeBrowser(page);
    await open(page);
    await dismissInfoDialog(page);
    await page.click('#connect-btn');
    await expect(page.locator('#serial-guide')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#serial-guide')).toBeHidden();
    expect(await page.evaluate(() => (window as any).__serial.requests.length)).toBe(0);

    await connectD30(page);
    await page.reload({ waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await page.click('#connect-btn');
    await expect(page.locator('#printer-info-btn')).toBeVisible();
    await expect(page.locator('#serial-guide')).toBeHidden();
  });

  test('a printer that is off gives a clear message and another try', async ({ page }) => {
    await fakeBrowser(page, { failOpen: true });
    await open(page);
    await dismissInfoDialog(page);
    await page.click('#connect-btn');
    await page.click('#serial-guide-continue');
    const toast = page.locator('.toast-error', { hasText: "Make sure it's on" });
    await expect(toast).toBeVisible();
    expect(await page.evaluate(() => (window as any).__serial.opens)).toBe(2);
    await toast.locator('.toast-action').click();
    await expect(page.locator('#serial-guide')).toBeVisible();
  });

  test('notices a port without a printer, and lets you choose again', async ({ page }) => {
    await fakeBrowser(page, { silentPorts: 1 });
    await open(page);
    await dismissInfoDialog(page);
    await page.click('#connect-btn');
    await page.click('#serial-guide-continue');
    await expect(page.locator('#wrong-port')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#printer-info-btn')).toBeHidden();
    await expect(page.locator('#printer-model-prompt')).toBeHidden();
    await expect(page.locator('body')).toContainText("Couldn't find a printer on that port.");
    await page.click('#wrong-port-again');
    await page.click('#serial-guide-continue');
    await expect(page.locator('#printer-model-prompt')).toBeVisible({ timeout: 10_000 });
    expect(await page.evaluate(() => (window as any).__serial.requests.length)).toBe(2);
  });

  test('a port that does not answer can still be used', async ({ page }) => {
    await fakeBrowser(page, { silentPorts: 1 });
    await open(page);
    await dismissInfoDialog(page);
    await page.click('#connect-btn');
    await page.click('#serial-guide-continue');
    await page.click('#wrong-port-use', { timeout: 10_000 });
    await expect(page.locator('#printer-model-prompt')).toBeVisible();
    expect(await page.evaluate(() => (window as any).__serial.requests.length)).toBe(1);
  });

  test('points out the right port while the browser asks, every time', async ({ page }) => {
    await fakeBrowser(page);
    await open(page);
    await dismissInfoDialog(page);
    await connectD30(page);
    await expect(page.locator('#printer-info-btn')).toBeVisible();
    await page.reload({ waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await page.click('#connect-btn');
    await expect(page.locator('#printer-info-btn')).toBeVisible();
    expect(await page.evaluate(() => (window as any).__hintDuringChoice)).toBe(true);
    await expect(page.locator('#port-hint')).toBeHidden();
  });

  test('says so when the printer goes away, and disconnects cleanly', async ({ page }) => {
    await fakeBrowser(page);
    await open(page);
    await dismissInfoDialog(page);
    await connectD30(page);
    await page.evaluate(() => (window as any).__serial.unplug());
    await expect(page.locator('.toast', { hasText: 'Printer disconnected' })).toBeVisible();
    await expect(page.locator('#connect-btn')).toBeVisible();

    await page.click('#connect-btn');
    await page.click('#printer-info-btn');
    await page.click('#printer-info-disconnect');
    await expect(page.locator('#connect-btn')).toBeVisible();
    expect(await page.evaluate(() => (window as any).__serial.closed)).toBe(2);
  });

  test('a browser that cannot print says so once', async ({ page }) => {
    await fakeBrowser(page, { serial: false });
    await open(page);
    await expect(page.locator('#compat-dialog')).toBeVisible();
    await expect(page.locator('#compat-text')).toContainText('Firefox 151');
    await page.click('#compat-close');
    await dismissInfoDialog(page);

    await page.reload({ waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await expect(page.locator('#compat-dialog')).toBeHidden();
    await page.click('#connect-btn');
    await expect(page.locator('#compat-dialog')).toBeVisible();
  });
});

test('credits the original project without its branding or donation links', async ({ page }) => {
  await open(page);
  await expect(page.locator('#info-dialog')).toContainText('An independent fork of Phomymo by transcriptionstream');
  for (const file of ['', 'app.js', 'docs/manual.html']) {
    const text = await (await page.request.get(file || './')).text();
    expect(text).not.toMatch(/affordable ?magic|stripe\.com|donate/i);
  }
});
