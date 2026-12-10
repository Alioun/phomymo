import { test, expect, Page } from '@playwright/test';
import { waitForAppReady, dismissInfoDialog } from './helpers/app';

async function elementCount(page: Page): Promise<number> {
  await page.click('#elements-btn');
  const n = await page.locator('#elements-list .element-list-item').count();
  await page.click('#elements-btn');
  return n;
}

test.describe('Autosave, save dialog and inline errors', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await dismissInfoDialog(page);
  });

  test('the label survives a reload, and "Start new" clears it', async ({ page }) => {
    await page.click('#add-text');
    await page.keyboard.press('Escape');
    await page.click('#add-qr');
    await page.keyboard.press('Escape');
    // Autosave is debounced
    await page.waitForTimeout(1000);

    await page.reload({ waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await dismissInfoDialog(page);

    const toast = page.locator('.toast', { hasText: 'Restored your last label' });
    await expect(toast).toBeVisible();
    expect(await elementCount(page)).toBe(2);

    await toast.locator('.toast-action').click();
    expect(await elementCount(page)).toBe(0);
  });

  test('Ctrl+S opens Save, and an empty name shows an inline error', async ({ page }) => {
    await page.click('#add-text');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    await page.keyboard.press('ControlOrMeta+s');
    await expect(page.locator('#save-dialog')).toBeVisible();
    await expect(page.locator('#save-name')).toBeFocused();

    await page.fill('#save-name', '   ');
    await page.click('#save-confirm');
    await expect(page.locator('#save-name-error')).toBeVisible();
    await expect(page.locator('#save-name')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#save-dialog')).toBeVisible();

    await page.fill('#save-name', 'Pantry jar');
    await expect(page.locator('#save-name-error')).toBeHidden();
    await page.click('#save-confirm');
    await expect(page.locator('#save-dialog')).toBeHidden();
    await expect(page.locator('.toast', { hasText: 'Saved “Pantry jar”' })).toBeVisible();
  });

  test('an out-of-range custom size shows an inline error and is not applied', async ({ page }) => {
    await page.selectOption('#label-size', 'custom');
    await page.fill('#custom-width', '500');
    await page.locator('#custom-width').blur();
    await expect(page.locator('#custom-size-error')).toBeVisible();
    await expect(page.locator('#custom-size-error')).toContainText('Width must be 10–100 mm');
    await expect(page.locator('#custom-width')).toHaveAttribute('aria-invalid', 'true');

    await page.fill('#custom-width', '40');
    await page.locator('#custom-width').blur();
    await expect(page.locator('#custom-size-error')).toBeHidden();
  });
});
