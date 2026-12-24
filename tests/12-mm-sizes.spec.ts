import { test, expect, Page } from '@playwright/test';
import { waitForAppReady } from './helpers/app';
import { box, clickLabel, dragLabel, onLabel, openWith, printedImage, saved } from './helpers/label';

const D30 = { width: 40, height: 12, turned: true };
const field = (page: Page, name: string) => page.locator(`#prop-${name}`);
const notes = (page: Page) => page.locator('#props-size [data-size-notes]');

async function type(page: Page, name: string, value: string) {
  await field(page, name).fill(value);
  await field(page, name).press('Enter');
}

/** Values of several fields, by name */
const values = async (page: Page, ...names: string[]) =>
  Object.fromEntries(await Promise.all(names.map(async (n) => [n, await field(page, n).inputValue()])));

const text = (id: string, x: number, y: number, width: number, height: number, content: string) => ({
  id, type: 'text', zone: 0, x, y, width, height, rotation: 0, text: content, fontSize: 24, fontFamily: 'Inter, sans-serif',
  fontWeight: 'normal', align: 'left', verticalAlign: 'middle', color: 'black', background: 'transparent',
});

test.describe('Sizes in mm', () => {
  test('sizes and distances can be typed, with a comma or a dot', async ({ page }) => {
    await openWith(page, [box('a', 20, 20, 60, 40)], D30);
    await clickLabel(page, 5, 5, D30);
    expect(await values(page, 'width', 'height', 'left', 'top', 'right', 'bottom'))
      .toEqual({ width: '7.5', height: '5', left: '2.5', top: '2.5', right: '30', bottom: '4.5' });

    // The top left corner stays where it is
    await type(page, 'width', '12,5');
    expect(await values(page, 'width', 'left', 'right')).toEqual({ width: '12.5', left: '2.5', right: '25' });
    await type(page, 'height', '7.3 mm');
    expect(await values(page, 'height', 'top')).toEqual({ height: '7.3', top: '2.5' });

    // Distances move it without resizing
    await type(page, 'right', '2');
    expect(await values(page, 'width', 'left', 'right')).toEqual({ width: '12.5', left: '25.5', right: '2' });
    await type(page, 'bottom', '1');
    await type(page, 'left', '3');

    const [a] = (await saved(page)).elements;
    // 7.3 mm is 58.4 dots; the printer only has whole ones
    expect(a).toMatchObject({ x: 24, y: 96 - 8 - 58, width: 100, height: 58 });

    await field(page, 'width').fill('wide');
    await field(page, 'width').press('Enter');
    await expect(field(page, 'width')).toHaveValue('12.5');

    await page.click('#undo-btn');
    await expect(field(page, 'left')).toHaveValue('25.5');
  });

  test('several items take one size, and gaps can be typed', async ({ page }) => {
    const items = [box('a', 16, 16, 40, 40), box('b', 100, 20, 56, 40), box('c', 200, 24, 40, 40)];
    await openWith(page, items, D30);
    await clickLabel(page, 4, 5, D30);
    await expect(page.locator('#gap-fields')).toBeHidden();
    await page.keyboard.down('Shift');
    await clickLabel(page, 15, 5, D30);
    await clickLabel(page, 27, 5, D30);
    await page.keyboard.up('Shift');
    await expect(page.locator('#gap-fields')).toBeVisible();
    await expect(field(page, 'width')).toHaveValue('');
    await expect(field(page, 'width')).toHaveAttribute('placeholder', 'Mixed');

    await type(page, 'width', '6');
    await type(page, 'gap-x', '2.5');
    const { elements } = await saved(page);
    expect(elements.map((el: any) => [el.x, el.width])).toEqual([[16, 48], [84, 48], [152, 48]]);
    await expect(field(page, 'gap-x')).toHaveValue('2.5');
  });

  test('dragging snaps to 0.5 mm, shows the size, and Alt turns snapping off', async ({ page }) => {
    await openWith(page, [box('a', 20, 20, 60, 40)], D30);
    await dragLabel(page, [5, 5], [9.2, 5], D30, true);
    await expect(page.locator('#size-readout')).toBeVisible();
    await expect(page.locator('#size-readout-size')).toHaveText('7.5 × 5 mm');
    await expect(page.locator('#size-readout-edges')).toContainText('Left 6.5');
    await page.mouse.up();
    await expect(field(page, 'left')).toHaveValue('6.5');

    await page.keyboard.down('Alt');
    await dragLabel(page, [9, 5], [10.2, 5], D30);
    await page.keyboard.up('Alt');
    expect(Math.abs(Number(await field(page, 'left').inputValue()) - 7.7)).toBeLessThanOrEqual(0.15);

    // The switch does the same for good
    await page.keyboard.press('Escape');
    await page.locator('#layout-snap').uncheck();
    await dragLabel(page, [10, 5], [11.2, 5], D30);
    expect(Math.abs(Number(await field(page, 'left').inputValue()) - 8.9)).toBeLessThanOrEqual(0.2);
  });

  test('a click with a slight tremble does not move anything', async ({ page }) => {
    await openWith(page, [box('a', 21, 21, 60, 40)], D30);
    const at = await onLabel(page, 5, 5, D30);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 2, at.y + 1);
    await page.mouse.up();
    await expect(page.locator('#undo-btn')).toBeDisabled();
    expect((await saved(page)).elements[0]).toMatchObject({ x: 21, y: 21 });
  });

  test('arrow keys move 0.5 mm, Shift 1 mm, Alt one dot, and quick steps undo together', async ({ page }) => {
    await openWith(page, [box('a', 24, 24, 60, 40)], D30);
    await clickLabel(page, 6, 5, D30);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    await expect(field(page, 'left')).toHaveValue('5');
    await page.keyboard.press('Alt+ArrowRight');
    await expect(field(page, 'left')).toHaveValue('5.1');
    await page.click('#undo-btn');
    await expect(field(page, 'left')).toHaveValue('3');
  });

  test('warns about the safe margin and the label edge, and the margin can change', async ({ page }) => {
    await openWith(page, [box('a', 16, 16, 60, 40)], D30);
    await clickLabel(page, 5, 5, D30);
    await expect(notes(page)).toHaveText('');
    await type(page, 'left', '0.5');
    await expect(notes(page)).toContainText('Inside the 1 mm margin at the left');
    await type(page, 'top', '-1');
    await expect(notes(page)).toContainText('Goes past the top of the label');
    await type(page, 'top', '2');

    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.locator('#label-margin').fill('0');
    await page.locator('#label-margin').press('Enter');
    await clickLabel(page, 5, 4, D30);
    await expect(notes(page)).toHaveText('');
  });

  test('a locked item stays put, but typed numbers still move it', async ({ page }) => {
    await openWith(page, [box('a', 24, 24, 60, 40)], D30);
    await clickLabel(page, 6, 5, D30);
    await page.click('#lock-btn');
    await expect(page.locator('#lock-btn')).toHaveAttribute('aria-pressed', 'true');
    await dragLabel(page, [6, 5], [15, 5], D30);
    await page.keyboard.press('ArrowRight');
    await expect(field(page, 'left')).toHaveValue('3');
    await type(page, 'left', '10');
    await expect(field(page, 'left')).toHaveValue('10');
    await page.click('#lock-btn');
    await dragLabel(page, [13, 5], [15, 5], D30);
    await expect(field(page, 'left')).toHaveValue('12');
  });

  test('QR codes and barcodes offer the sizes that print sharply', async ({ page }) => {
    await openWith(page, [], { width: 40, height: 30 });
    for (const kind of ['qr', 'barcode']) {
      await page.click(`#add-${kind}`);
      await expect(notes(page)).toContainText(/Prints [\d.]+ mm wide/);
      const sharp = await field(page, 'width').inputValue();
      await type(page, 'width', String(Number(sharp) - 0.4));
      await expect(field(page, 'width')).toHaveValue(String(Math.round((Number(sharp) - 0.4) * 10) / 10));
      await expect(notes(page)).toContainText('Only some sizes print sharply');
      const fix = page.locator('#props-size [data-size-fix]').last();
      const offered = (await fix.textContent())!.match(/[\d.]+/)![0];
      await fix.click();
      await expect(field(page, 'width')).toHaveValue(offered);
      await expect(notes(page)).toContainText(`Prints ${offered} mm wide`);
      await expect(notes(page)).not.toContainText('Only some sizes');
    }
  });

  test('dragging a QR code jumps between sharp sizes', async ({ page }) => {
    const size = { width: 40, height: 30 };
    await openWith(page, [], size);
    await page.click('#add-qr');
    await type(page, 'left', '2');
    await type(page, 'top', '2');
    const side = Number(await field(page, 'width').inputValue());
    await dragLabel(page, [2 + side, 2 + side], [2 + side - 7, 2 + side - 7], size);
    const { width, height } = await values(page, 'width', 'height');
    expect(Number(width)).toBeLessThan(side - 3);
    expect(width).toBe(height);
    await expect(notes(page)).not.toContainText('Only some sizes');
  });

  test('letter height is the height that prints', async ({ page }) => {
    await openWith(page, [text('t', 16, 8, 200, 80, 'H')], { width: 40, height: 30 }, 'm110');
    await clickLabel(page, 10, 6, { width: 40, height: 30 });
    for (const mm of [3, 5.5]) {
      await type(page, 'font-size', String(mm));
      await expect(field(page, 'font-size')).toHaveValue(String(mm));
    }
    // Another font keeps the height
    await page.locator('#prop-font-family').selectOption({ index: 2 });
    await expect(field(page, 'font-size')).toHaveValue('5.5');
    await page.waitForTimeout(500);
    const { black } = await printedImage(page);
    expect(Math.abs(black.bottom - black.top + 1 - 44)).toBeLessThanOrEqual(1);
  });

  test('text that does not fit is reported, and only shrinks when asked', async ({ page }) => {
    await openWith(page, [text('t', 16, 16, 80, 40, 'Storage room')], D30);
    await clickLabel(page, 5, 4, D30);
    await type(page, 'font-size', '4');
    await expect(notes(page)).toContainText("doesn't fit");
    await expect(field(page, 'font-size')).toHaveValue('4');
    await page.click('[data-size-fix="shrink"]');
    await expect(notes(page)).not.toContainText("doesn't fit");
    expect(Number(await field(page, 'font-size').inputValue())).toBeLessThan(4);
  });

  test('lines and outlines print at the size shown', async ({ page }) => {
    const outline = { ...box('a', 40, 40, 80, 80), fill: 'none', stroke: 'black' };
    const size = { width: 40, height: 30 };
    await openWith(page, [outline], size, 'm110');
    await clickLabel(page, 10, 10, size);
    await type(page, 'stroke-width', '1');
    await type(page, 'width', '15');
    await type(page, 'height', '10');
    const { black } = await printedImage(page);
    expect([black.right - black.left + 1, black.bottom - black.top + 1]).toEqual([120, 80]);
  });

  test('a thin line can still be grabbed and moved', async ({ page }) => {
    const line = { ...box('l', 40, 48, 160, 2), shapeType: 'line', stroke: 'black' };
    await openWith(page, [line], D30);
    await clickLabel(page, 15, 6, D30);
    await expect(field(page, 'width')).toHaveValue('20');
    await dragLabel(page, [15, 6], [15, 9], D30);
    const [l] = (await saved(page)).elements;
    expect(l).toMatchObject({ x: 40, width: 160, height: 2 });
    expect(l.y).toBeGreaterThan(65);
  });

  for (const size of [{ width: 40, height: 12, turned: true }, { width: 14, height: 14 }]) {
    test(`new items fit inside the margin on ${size.width} × ${size.height} mm`, async ({ page }) => {
      await openWith(page, [], size);
      for (const kind of ['text', 'barcode', 'qr']) {
        await page.click(`#add-${kind}`);
        await page.waitForTimeout(200);
        if (kind === 'text') await page.keyboard.press('Escape');
        await expect(field(page, 'width')).toBeVisible();
        for (const side of ['left', 'right', 'top', 'bottom']) {
          expect(Number(await field(page, side).inputValue()), `${kind} ${side}`).toBeGreaterThanOrEqual(0);
        }
        await expect(notes(page)).not.toContainText(/margin at|Goes past/);
      }
    });
  }

  test('a new text box stays inside the margin while it grows', async ({ page }) => {
    await openWith(page, [], { width: 40, height: 30 });
    await page.click('#add-text');
    await page.waitForTimeout(200);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('A longer piece of text');
    await page.keyboard.press('Escape');
    expect(Number(await field(page, 'width').inputValue())).toBeGreaterThan(30);
    await expect(notes(page)).toHaveText('');
  });

  test('an older design is left exactly as it was', async ({ page }) => {
    const items = [
      { ...box('a', 21, 13, 61, 37), fill: 'none', stroke: 'black', strokeWidth: 3 },
      text('t', 100, 11, 93, 41, 'Old'),
    ];
    await openWith(page, items, D30);
    await clickLabel(page, 15, 4, D30);
    const { elements } = await saved(page);
    expect(elements).toEqual(items);
  });
});

test.describe('Label sizes and rulers', () => {
  test('a typed label size with decimals is kept in the menu and can be removed', async ({ page }) => {
    await openWith(page, [box('a', 16, 16, 60, 40)], { width: 40, height: 30 });
    await page.selectOption('#label-size', 'custom');
    await page.fill('#custom-width', '25.5');
    await page.fill('#custom-height', '12,5');
    await page.locator('#custom-height').blur();
    await expect(page.locator('#print-size')).toHaveText('25.5 × 12.5 mm');
    await saved(page);

    await page.reload({ waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await expect(page.locator('#print-size')).toHaveText('25.5 × 12.5 mm');
    await page.selectOption('#label-size', '40x30');
    await page.selectOption('#label-size', { label: '25.5 × 12.5 mm' });
    await expect(page.locator('#print-size')).toHaveText('25.5 × 12.5 mm');

    await page.click('#delete-label-size');
    await expect(page.locator('#label-size option', { hasText: '25.5' })).toHaveCount(0);
    await expect(page.locator('#print-size')).toHaveText('25.5 × 12.5 mm');
  });

  test('rulers can be hidden, and stay hidden', async ({ page }) => {
    await openWith(page, [], D30);
    await expect(page.locator('#ruler-x')).toBeVisible();
    await page.click('#rulers-btn');
    await expect(page.locator('#ruler-x')).toBeHidden();
    await page.reload({ waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await expect(page.locator('#ruler-x')).toBeHidden();
  });

  test('Real size asks for the screen once, then zooms to it', async ({ page }) => {
    await openWith(page, [], D30);
    await page.click('#real-size-btn');
    await expect(page.locator('#screen-size-dialog')).toBeVisible();
    await page.locator('#screen-size-slider').fill('6');
    await page.click('#screen-size-save');
    await expect(page.locator('#zoom-level')).toHaveText('75%'); // 6 px per mm, 8 dots per mm
    await page.click('#zoom-reset');
    await page.click('#real-size-btn');
    await expect(page.locator('#screen-size-dialog')).toBeHidden();
    await expect(page.locator('#zoom-level')).toHaveText('75%');
  });

  test('the screen can be matched with A4 paper, euro notes, coins or a ruler', async ({ page }) => {
    await openWith(page, [], D30);
    await page.locator('#label-settings [data-screen-size]').click();
    const object = page.locator('#screen-size-object');
    const outline = page.locator('#screen-size-outline');
    await expect(object).toHaveValue('a4');
    await page.locator('#screen-size-dialog .dialog').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    await page.locator('#screen-size-slider').fill('5');
    for (const [key, width, height] of [
      ['a4', 210, null], ['a5', 148.5, null], ['card', 85.6, 53.98], ['note5', 120, 62], ['note10', 127, 67],
      ['note20', 133, 72], ['note50', 140, 77], ['coin2', 25.75, 25.75], ['coin1', 23.25, 23.25], ['ruler10', 100, null], ['ruler5', 50, null],
    ] as const) {
      await object.selectOption(key);
      const drawn = (await outline.boundingBox())!;
      expect(Math.abs(drawn.width - width * 5), key).toBeLessThan(0.1);
      if (height) expect(Math.abs(drawn.height - height * 5), key).toBeLessThan(0.1);
      const frame = (await page.locator('.screen-size-frame').boundingBox())!;
      expect(drawn.width, key).toBeLessThanOrEqual(frame.width);
    }
    await object.selectOption('note20');
    await page.click('#screen-size-save');
    await page.reload({ waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await page.locator('#label-settings [data-screen-size]').click();
    await expect(object).toHaveValue('note20');
    expect(Number(await page.locator('#screen-size-slider').inputValue())).toBeCloseTo(5, 2);
  });

  test('things too wide for the window are not offered for matching the screen', async ({ page }) => {
    await openWith(page, [], D30);
    await page.setViewportSize({ width: 800, height: 700 });
    await page.locator('[data-screen-size]').first().evaluate((el: HTMLElement) => el.click());
    await expect(page.locator('#screen-size-object')).toHaveValue('a5');
    await expect(page.locator('#screen-size-object option[value="a4"]')).toBeDisabled();
    await page.locator('#screen-size-slider').press('End');
    await expect(page.locator('#screen-size-full')).toBeVisible();
    await page.locator('#screen-size-object').selectOption('coin2');
    await expect(page.locator('#screen-size-full')).toBeHidden();
  });

  test('Print ruler prints marks across the whole label and leaves the design alone', async ({ page }) => {
    await openWith(page, [box('a', 24, 24, 60, 40)], D30, 'd-series');
    await page.click('#connect-btn');
    await page.click('#serial-guide-continue');
    await expect(page.locator('#printer-info-btn')).toBeVisible();
    await page.evaluate(() => { (window as any).__written.length = 0; });
    await page.locator('#label-settings [data-print-ruler]').click();
    await expect(page.locator('.toast', { hasText: 'Ruler printed' })).toBeVisible({ timeout: 20_000 });
    expect(await page.evaluate(() => (window as any).__written.length)).toBeGreaterThan(12 * 320);
    expect((await saved(page)).elements).toHaveLength(1);
  });
});

test.describe('On a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('the same sizes with − and + buttons, and no rulers', async ({ page }) => {
    await openWith(page, [box('a', 24, 24, 60, 40)], D30);
    await expect(page.locator('#ruler-x')).toBeHidden();
    const at = await onLabel(page, 6, 5, D30);
    await page.touchscreen.tap(at.x, at.y);
    await page.touchscreen.tap(at.x, at.y);
    const sheet = page.locator('#mobile-props-panel');
    const width = sheet.locator('[data-mm="width"]');
    await expect(width).toHaveValue('7.5');
    await sheet.getByLabel('Width: more').click();
    await expect(width).toHaveValue('8');
    await sheet.getByLabel('Left: less').click();
    await expect(sheet.locator('[data-mm="left"]')).toHaveValue('2.5');
    await sheet.locator('[data-mm="top"]').fill('1,5');
    await sheet.locator('[data-mm="top"]').press('Enter');
    const [a] = (await saved(page)).elements;
    expect(a).toMatchObject({ x: 20, y: 12, width: 64, height: 40 });
  });

  test('selecting an item does not make the label jump away from the finger', async ({ page }) => {
    await openWith(page, [box('a', 24, 24, 60, 40)], D30);
    const before = await onLabel(page, 6, 5, D30);
    await page.touchscreen.tap(before.x, before.y);
    await expect(page.locator('#mobile-selection-row')).toBeVisible();
    expect(await onLabel(page, 6, 5, D30)).toEqual(before);
    const empty = await onLabel(page, 30, 8, D30);
    await page.touchscreen.tap(empty.x, empty.y);
    await expect(page.locator('#mobile-selection-row')).toBeHidden();
    expect((await saved(page)).elements[0]).toMatchObject({ x: 24, y: 24 });
  });
});
