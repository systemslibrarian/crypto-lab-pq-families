import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('the FIPS glossary identifies the standard and its source submission', async ({ page }) => {
  await page.goto('.');
  const glossary = page.locator('#section-glossary');
  const entry = glossary.locator('.glossary-item').filter({ hasText: 'NIST PQC rounds & FIPS 203/204/205' });
  await expect(entry).toContainText('FIPS 203 specifies ML-KEM, derived from CRYSTALS-Kyber');
  await expect(entry).toContainText('FIPS 204 specifies ML-DSA, derived from CRYSTALS-Dilithium');
  await expect(entry).toContainText('FIPS 205 specifies SLH-DSA, derived from SPHINCS+');
  await expect(entry).toContainText('Use the FIPS specification for interoperability');
  const scan = await new AxeBuilder({ page }).include('#section-glossary')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(scan.violations).toEqual([]);
});
