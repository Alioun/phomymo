import { test, expect, Page } from '@playwright/test';
import { box, openWith, saved, clickLabel } from './helpers/label';

const D30 = { width: 40, height: 12, turned: true };
const text = (value: string, extra = {}) => ({
  id: 't', type: 'text', zone: 0, x: 40, y: 24, width: 120, height: 48, rotation: 0,
  text: value, fontSize: 16, fontFamily: 'Arial, sans-serif', align: 'center', verticalAlign: 'middle', color: 'black', ...extra,
});
const first = async (page: Page) => (await saved(page)).elements[0];

async function scrollOver(page: Page, selector: string, notches: number, key?: string) {
  await page.waitForTimeout(300); // a new scroll, not the rest of the last one
  await page.locator(selector).hover();
  if (key) await page.keyboard.down(key);
  for (let i = 0; i < Math.abs(notches); i++) await page.mouse.wheel(0, notches > 0 ? -100 : 100);
  await page.waitForTimeout(80);
  if (key) await page.keyboard.up(key);
}

test.describe('Scrolling over size fields', () => {
  test('changes sizes by 0.5 mm, 1 mm with Shift and one dot with Alt, and undoes in one go', async ({ page }) => {
    await openWith(page, [box('a', 24, 24, 80, 40)], D30);
    await clickLabel(page, 5, 5, D30);
    const width = page.locator('#prop-width');
    await expect(width).toHaveValue('10');
    await scrollOver(page, '#prop-width', 3);
    await expect(width).toHaveValue('11.5');
    await scrollOver(page, '#prop-width', -1);
    await expect(width).toHaveValue('11');
    await page.keyboard.press('Control+z');
    await expect(width).toHaveValue('10');
    await scrollOver(page, '#prop-width', 2, 'Shift');
    await expect(width).toHaveValue('12');
    await scrollOver(page, '#prop-left', -1, 'Alt');
    await expect(page.locator('#prop-left')).toHaveValue('2.9');
    expect((await first(page)).x).toBe(23);
  });

  test('works for letters, the margin, the label size and the rotation', async ({ page }) => {
    await openWith(page, [text('Hi')], D30);
    await scrollOver(page, '#label-margin', 2);
    await expect(page.locator('#label-margin')).toHaveValue('2');
    await clickLabel(page, 12, 6, D30);
    await page.fill('#prop-font-size', '3');
    await page.keyboard.press('Enter');
    await scrollOver(page, '#prop-font-size', 2);
    await expect(page.locator('#prop-font-size')).toHaveValue('4');
    await scrollOver(page, '#prop-rotation', 2);
    await expect(page.locator('#prop-rotation')).toHaveValue('30');
    await page.selectOption('#label-size', 'custom');
    await scrollOver(page, '#custom-width', 2);
    await expect(page.locator('#custom-width')).toHaveValue('41');
    await expect(page.locator('#print-size')).toContainText('41');
  });

  test('a panel being scrolled past a field does not change it', async ({ page }) => {
    await openWith(page, [box('a', 24, 24, 80, 40)], D30);
    await clickLabel(page, 5, 5, D30);
    await page.locator('#props-size-title').hover();
    await page.mouse.wheel(0, 100);
    const at = (await page.locator('#prop-width').boundingBox())!;
    await page.mouse.move(at.x + 5, at.y + 5);
    await page.mouse.wheel(0, 100);
    await page.waitForTimeout(100);
    await expect(page.locator('#prop-width')).toHaveValue('10');
  });
});

test.describe('As big as possible', () => {
  test('Fill label makes text as big as the margin allows', async ({ page }) => {
    await openWith(page, [text('Hi')], D30);
    await clickLabel(page, 12, 6, D30);
    await page.click('#props-size [data-maximize="label"]');
    const el = await first(page);
    expect(el).toMatchObject({ x: 8, y: 8, width: 304, height: 80 });
    expect(el.fontSize).toBeGreaterThan(75);
    expect(el.fontSize).toBeLessThanOrEqual(80.5);
    await expect(page.locator('[data-size-notes] .size-note-warn')).toHaveCount(0);
    await page.keyboard.press('Control+z');
    expect(await first(page)).toMatchObject({ x: 40, y: 24, width: 120, height: 48, fontSize: 16 });
  });

  test('Biggest text for box grows or shrinks the letters and leaves the box', async ({ page }) => {
    await openWith(page, [text('Hello world')], D30);
    await clickLabel(page, 12, 6, D30);
    await page.click('#props-size [data-maximize="box"]');
    const big = await first(page);
    expect(big).toMatchObject({ x: 40, y: 24, width: 120, height: 48 });
    expect(big.fontSize).toBeGreaterThan(16);
    // One step more and it wouldn't fit
    await expect(page.locator('[data-size-notes]', { hasText: "doesn't fit" })).toHaveCount(0);
    await page.fill('#prop-font-size', String(Number(await page.inputValue('#prop-font-size')) + 0.1));
    await page.keyboard.press('Enter');
    await expect(page.locator('#props-size [data-size-notes]')).toContainText("doesn't fit");
    await page.click('#props-size [data-maximize="box"]');
    expect((await first(page)).fontSize).toBeCloseTo(big.fontSize, 3);
  });

  test('QR codes, turned text, shapes and round labels stay inside the margin', async ({ page }) => {
    await openWith(page, [box('a', 100, 24, 40, 40)], D30);
    await clickLabel(page, 15, 5, D30);
    await expect(page.locator('#props-size [data-maximize="box"]')).toBeHidden();
    await page.click('#props-size [data-maximize="label"]');
    expect(await first(page)).toMatchObject({ x: 8, y: 8, width: 304, height: 80 });
    await page.keyboard.press('Delete');

    await page.click('#add-qr');
    await page.click('#props-size [data-maximize="label"]');
    await expect(page.locator('#props-size .size-note-warn')).toHaveCount(0);
    await expect(page.locator('#props-size [data-size-notes]')).not.toContainText('Only some sizes');
    const qr = await first(page);
    expect(qr.width).toBe(qr.height);
    expect(qr.width).toBeGreaterThan(50);
    expect(qr.width).toBeLessThanOrEqual(96);
  });

  for (const [name, size, rotation] of [['upright text', D30, 90], ['tilted text', D30, 30], ['a round label', { width: 14, height: 14, round: true }, 0]] as const) {
    test(`Fill label works for ${name}`, async ({ page }) => {
      await openWith(page, [text('Hi', { x: size.width * 4 - 30, y: size.height * 4 - 20, width: 60, height: 40, rotation })], size);
      await clickLabel(page, size.width / 2, size.height / 2, size);
      await page.click('#props-size [data-maximize="label"]');
      await expect(page.locator('#props-size .size-note-warn')).toHaveCount(0);
      const el = await first(page);
      expect(el.fontSize).toBeGreaterThan(24);
      expect(Math.abs(el.x + el.width / 2 - size.width * 4)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(el.y + el.height / 2 - size.height * 4)).toBeLessThanOrEqual(0.5);
    });
  }

  test('works right after typing a new text', async ({ page }) => {
    await openWith(page, [box('a', 8, 8, 8, 8)], D30);
    await page.click('#add-text');
    await page.waitForTimeout(200);
    await page.keyboard.type('USB-C');
    await page.click('#props-size [data-maximize="label"]');
    expect((await saved(page)).elements[1]).toMatchObject({ text: 'USB-C', x: 8, y: 8, width: 304, height: 80 });
  });
});

test('the darkness test is only offered to printers that can print it', async ({ page }) => {
  await openWith(page, [], D30, 'd-series');
  await page.click('#print-settings-btn');
  await expect(page.locator('#print-density-test')).toBeHidden();
  await page.selectOption('#printer-model', 'm110');
  await expect(page.locator('#print-density-test')).toBeVisible();
});
