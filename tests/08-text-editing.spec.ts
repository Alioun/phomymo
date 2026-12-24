import { test, expect, Page } from '@playwright/test';
import { waitForAppReady, dismissInfoDialog } from './helpers/app';

/** Read the text of every element from the Elements (layers) list */
async function layerLabels(page: Page): Promise<string[]> {
  await page.click('#elements-btn');
  const labels = await page.locator('#elements-list .element-list-item .truncate').allTextContents();
  await page.click('#elements-btn');
  return labels.map(s => s.trim());
}

test.describe('Text editing in the inspector', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await dismissInfoDialog(page);
  });

  test('select all + type replaces the text exactly', async ({ page }) => {
    await page.click('#add-text');
    // Do not wait or press Escape: the inline editor opens right after adding
    const field = page.locator('#prop-text-content');
    await field.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Flour');
    // Let any deferred blur/commit handlers run
    await page.waitForTimeout(500);

    await expect(field).toHaveValue('Flour');
    expect(await layerLabels(page)).toEqual(['Flour']);
  });

  test('typing a {{Name}} field from scratch keeps every keystroke', async ({ page }) => {
    await page.click('#add-text');
    const field = page.locator('#prop-text-content');
    await field.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('{{Name}}');
    await page.waitForTimeout(500);

    await expect(field).toHaveValue('{{Name}}');
    await expect(field).toBeFocused();
    expect(await layerLabels(page)).toEqual(['{{Name}}']);
  });

  test('focused numeric field is not rewritten while typing', async ({ page }) => {
    await page.click('#add-text');
    await page.waitForTimeout(200);
    await page.keyboard.press('Escape');
    const size = page.locator('#prop-font-size');
    await size.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('3.');
    await page.waitForTimeout(150);
    await page.keyboard.type('6');
    await expect(size).toHaveValue('3.6');
  });
});
