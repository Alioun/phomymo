import { test, expect, Page } from '@playwright/test';
import { waitForAppReady } from './helpers/app';
import { box, openWith, printedImage, saved } from './helpers/label';

const size = (page: Page) => page.locator('#print-size');
const plain = (elements: any[]) => elements.map(({ x, y, width, height }) => ({ x, y, width, height }));

test.describe('Label orientation', () => {
  test('a long narrow label opens horizontal, and the choice is remembered', async ({ page }) => {
    await openWith(page, [], { width: 40, height: 30 });
    await page.selectOption('#label-size', '12x40');
    await expect(size(page)).toHaveText('40 × 12 mm');

    await page.click('#rotate-label');
    await expect(size(page)).toHaveText('12 × 40 mm');
    await expect(page.locator('#label-size')).toHaveValue('12x40');

    await page.selectOption('#label-size', '40x30');
    await page.selectOption('#label-size', '12x40');
    await expect(size(page)).toHaveText('12 × 40 mm');

    await page.keyboard.press('Escape');
    await page.locator('#label-size').blur();
    await page.keyboard.press('r');
    await expect(size(page)).toHaveText('40 × 12 mm');
  });

  test('items stay on the label, and rotating back or undoing restores the layout', async ({ page }) => {
    // A wide item on the left and a square one on the right
    const items = [box('a', 8, 20, 200, 50), box('b', 230, 8, 80, 80)];
    await openWith(page, items, { width: 40, height: 12, turned: true });

    await page.click('#rotate-label');
    const upright = await saved(page);
    expect(upright.labelSize).toMatchObject({ width: 12, height: 40 });
    for (const el of upright.elements) {
      expect(el.x).toBeGreaterThanOrEqual(0);
      expect(el.y).toBeGreaterThanOrEqual(0);
      expect(el.x + el.width).toBeLessThanOrEqual(96);
      expect(el.y + el.height).toBeLessThanOrEqual(320);
    }
    const [a, b] = upright.elements;
    expect(a.y + a.height).toBeLessThanOrEqual(b.y); // side by side became stacked

    await page.click('#rotate-label');
    const back = await saved(page);
    expect(back.labelSize).toMatchObject({ width: 40, height: 12, turned: true });
    expect(plain(back.elements)).toEqual(plain(items));

    await page.keyboard.press('ControlOrMeta+z');
    await expect(size(page)).toHaveText('12 × 40 mm');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(size(page)).toHaveText('40 × 12 mm');
    expect(plain((await saved(page)).elements)).toEqual(plain(items));
    await page.keyboard.press('ControlOrMeta+y');
    await expect(size(page)).toHaveText('12 × 40 mm');
    expect(plain((await saved(page)).elements)).toEqual(plain(upright.elements));
  });

  test('the orientation survives a reload', async ({ page }) => {
    await openWith(page, [box('a', 10, 10, 60, 40)], { width: 40, height: 30 });
    await page.click('#rotate-label');
    await expect(size(page)).toHaveText('30 × 40 mm');
    await saved(page);
    await page.reload({ waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await expect(size(page)).toHaveText('30 × 40 mm');
    await expect(page.locator('#label-size')).toHaveValue('40x30');
  });

  test('a custom size turns too, and round or square labels do not', async ({ page }) => {
    await openWith(page, [], { width: 40, height: 30 });
    await page.selectOption('#label-size', 'custom');
    await page.fill('#custom-height', '150');
    await page.locator('#custom-height').blur();
    await page.click('#rotate-label');
    await expect(size(page)).toHaveText('150 × 40 mm');
    await expect(page.locator('#custom-width')).toHaveValue('150');
    await page.fill('#custom-width', '160');
    await page.locator('#custom-width').blur();
    await expect(page.locator('#custom-size-error')).toBeHidden();
    await expect(size(page)).toHaveText('160 × 40 mm');

    await page.selectOption('#label-size', '30mm Round');
    await expect(page.locator('#rotate-label')).toBeDisabled();
  });

  test('choosing the D30 keeps a horizontal label horizontal', async ({ page }) => {
    const items = [box('a', 200, 10, 60, 40)];
    await openWith(page, items, { width: 40, height: 12, turned: true });
    await page.click('#info-btn');
    const d30 = await page.locator('#welcome-printer option', { hasText: 'D30' }).first().getAttribute('value');
    await page.selectOption('#welcome-printer', d30!);
    await page.click('#info-get-started');
    await expect(size(page)).toHaveText('40 × 12 mm');
    await expect(page.locator('#label-size')).toHaveValue('40x12');
    const after = await saved(page);
    expect(after.labelSize.turned).toBeFalsy();
    expect(plain(after.elements)).toEqual(plain(items));
  });

  test('a label turned upright still prints along the D30 roll', async ({ page }) => {
    // Top left of an upright 12 × 40 mm label
    await openWith(page, [box('a', 0, 0, 24, 48)], { width: 12, height: 40, turned: true }, 'd-series');
    const image = await printedImage(page);
    expect([image.widthBytes, image.rows]).toEqual([12, 320]);
    expect(image.black).toEqual({ left: 0, right: 23, top: 0, bottom: 47 });
  });

  test('a horizontal label prints along the roll on an M-series printer', async ({ page, context }) => {
    test.setTimeout(60_000); // prints twice
    // Top left when lying down is top right on the roll
    await openWith(page, [box('a', 0, 0, 48, 24)], { width: 40, height: 12, turned: true }, 'm110');
    const lying = await printedImage(page);

    const other = await context.newPage();
    await other.addInitScript(() => localStorage.clear());
    await openWith(other, [box('a', 72, 0, 24, 48)], { width: 12, height: 40 }, 'm110');
    const upright = await printedImage(other);
    expect(lying.black.right).toBeGreaterThan(0);
    expect(lying).toEqual(upright);
  });
});
