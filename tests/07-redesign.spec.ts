import { test, expect } from '@playwright/test';
import { waitForAppReady, dismissInfoDialog } from './helpers/app';

test.describe('Redesigned shell', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' });
    await waitForAppReady(page);
    await dismissInfoDialog(page);
  });

  test('theme toggle cycles system → light → dark and persists', async ({ page }) => {
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme-pref', 'system');

    await page.click('#theme-toggle');
    await expect(html).toHaveAttribute('data-theme-pref', 'light');
    await expect(html).not.toHaveClass(/\bdark\b/);

    await page.click('#theme-toggle');
    await expect(html).toHaveAttribute('data-theme-pref', 'dark');
    await expect(html).toHaveClass(/\bdark\b/);

    await page.reload({ waitUntil: 'networkidle' });
    await expect(html).toHaveClass(/\bdark\b/);
    // Palette variables actually flip (Tailwind colors resolve to them)
    const surface = await page.evaluate(() =>
      getComputedStyle(document.querySelector('.app-header')!).backgroundColor);
    expect(surface).not.toBe('rgb(255, 255, 255)');
  });

  test('align tools are disabled until something is selected', async ({ page }) => {
    await expect(page.locator('.align-tool').first()).toBeDisabled();
    await page.click('#add-barcode');
    await page.waitForTimeout(200);
    await expect(page.locator('.align-tool').first()).toBeEnabled();
  });

  test('single element aligns to the label edges and center', async ({ page }) => {
    await page.click('#add-barcode');
    await page.waitForTimeout(300);

    await page.click('.align-tool[data-dir="left"]');
    await expect(page.locator('#prop-left')).toHaveValue('1'); // the safe margin

    await page.click('.align-tool[data-dir="top"]');
    await expect(page.locator('#prop-top')).toHaveValue('1');

    const w = Number(await page.locator('#prop-width').inputValue());
    await page.click('.align-tool[data-dir="right"]');
    await expect(page.locator('#prop-right')).toHaveValue('1');
    const xRight = await page.locator('#prop-left').inputValue();
    expect(w).toBeGreaterThan(0);

    await page.click('.align-tool[data-dir="hcenter"]');
    const left = Number(await page.locator('#prop-left').inputValue());
    const right = Number(await page.locator('#prop-right').inputValue());
    expect(Math.abs(left - right)).toBeLessThanOrEqual(0.2);

    // Undo restores the previous position
    await page.click('#undo-btn');
    await expect(page.locator('#prop-left')).toHaveValue(xRight);
  });

  test('Escape closes print settings', async ({ page }) => {
    await page.click('#print-settings-btn');
    await expect(page.locator('#print-settings-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#print-settings-dialog')).toBeHidden();
  });

  test('shape flyout reports its open state', async ({ page }) => {
    const btn = page.locator('#add-shape-btn');
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
    await btn.click();
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
    await page.click('.shape-option[data-shape="ellipse"]');
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#props-shape')).toBeVisible();
  });
});
