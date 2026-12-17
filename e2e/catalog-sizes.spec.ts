import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('the Classic McEliece public key uses binary units', async ({ page }) => {
  await page.goto('.');
  await page.locator('#family-tab-code').click();
  const card = page.locator('#family-detail .panel-card--scheme[data-scheme="Classic McEliece 348864"]');
  await expect(card).toContainText('255 KiB');
});

test('the classical baseline counts raw components separately from TLS encoding', async ({ page }) => {
  await page.goto('.');
  const calculator = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Handshake Bytes', exact: true }) });
  await calculator.getByText('How the segments break down').click();
  await expect(calculator).toContainText('256 raw bytes');
  await expect(calculator).toContainText('DER-encoded ECDSA signatures');
  await calculator.locator('.hs-chain-buttons').getByRole('radio').first().click();
  await expect(calculator.locator('#hs-note')).toContainText('256 B');
});
test('handshake estimates label the selected encoding and the named TLS group', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto('.');
  const calculator = page.locator('#section-handshake');
  const status = calculator.getByRole('status');

  await calculator.getByRole('button', { name: 'Compact sigs' }).press('Enter');
  await expect(status).toContainText('4,501 B');
  await expect(status).toContainText('666-byte padded encoding');
  await calculator.getByRole('radiogroup', { name: 'Cert chain depth' })
    .getByRole('radio', { name: '0', exact: true }).press('ArrowRight');
  await expect(status).toContainText('6,064 B');

  await calculator.getByRole('radio', { name: /XMSS/ }).click();
  await expect(status).toContainText('64-byte XMSS key');
  await expect(status).toContainText('68 bytes');
  await expect(status).not.toContainText('padded encoding');

  await calculator.getByRole('button', { name: 'Hybrid migration' }).press('Enter');
  await expect(status.getByRole('link', { name: 'X25519MLKEM768' })).toBeVisible();
  await calculator.getByRole('radio', { name: /HQC-128/ }).click();
  await expect(status).toContainText('This combination is a size comparison.');
  await expect(status.getByRole('link', { name: 'X25519MLKEM768' })).toHaveCount(0);
  await expect(status).not.toContainText('68 bytes');
  await expect(calculator.getByRole('checkbox', { name: /Hybrid hedge/ })).toBeChecked();
  const scan = await new AxeBuilder({ page }).include('#section-handshake')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(scan.violations).toEqual([]);
});
