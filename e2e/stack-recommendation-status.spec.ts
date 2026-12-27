import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('the stack picker announces the selected classical component without moving focus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('.');
  const picker = page.locator('#section-recommend');
  const status = picker.getByRole('status');
  const result = picker.locator('#rec-result');
  const both = picker.getByRole('radio', { name: /^Both/ });
  const kem = picker.getByRole('radio', { name: /^KEM only/ });
  const signature = picker.getByRole('radio', { name: /^Signature only/ });
  const compact = picker.getByRole('radio', { name: /^Compact output/ });

  await expect(status).toBeEmpty();
  await expect(result).toContainText('X25519 key agreement and ECDSA P-256 signature');
  await both.press('ArrowRight');
  await expect(kem).toBeFocused();
  await expect(status).toContainText('ML-KEM-768');
  await expect(status).toContainText('X25519 key agreement');
  await expect(status).not.toContainText('ECDSA');
  await expect(result).toContainText('X25519 key agreement');
  await expect(result).not.toContainText('ECDSA');

  await kem.press('ArrowRight');
  await expect(signature).toBeFocused();
  await expect(status).toContainText('ML-DSA-65');
  await expect(status).toContainText('ECDSA P-256 signature');
  await expect(status).not.toContainText('X25519');
  await expect(result).toContainText('ECDSA P-256 signature');
  await expect(result).not.toContainText('X25519');

  await compact.press('Enter');
  await expect(compact).toBeFocused();
  await expect(status).toContainText('Falcon-512');
  await expect(status).toContainText('No classical component');
  await expect(result).toContainText('No classical component');
  const scan = await new AxeBuilder({ page }).include('#section-recommend')
    .withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  expect(scan.violations).toEqual([]);
});
