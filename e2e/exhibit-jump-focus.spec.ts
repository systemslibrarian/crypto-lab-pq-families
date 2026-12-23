import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('keyboard exhibit jumps move focus to the lesson without overwriting share settings', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./#family=lattice&pins=ML-KEM-768');
  const originalHash = new URL(page.url()).hash;
  const glossary = page.getByRole('navigation', { name: 'Exhibits' }).getByRole('link', { name: 'Glossary', exact: true });
  await glossary.press('Enter');
  const glossaryHeading = page.locator('#section-glossary h2').first();
  await expect(glossaryHeading).toBeFocused();
  await expect(glossaryHeading).toBeInViewport();
  expect(new URL(page.url()).hash).toBe(originalHash);
  await page.getByRole('navigation', { name: 'Quick start' }).getByRole('link', { name: /Compare the families/ }).press('Enter');
  const familiesHeading = page.locator('#section-families h2').first();
  await expect(familiesHeading).toBeFocused();
  await expect(familiesHeading).toBeInViewport();
  expect(new URL(page.url()).hash).toBe(originalHash);
  const scan = await new AxeBuilder({ page }).include('.exhibit-strip').include('.start-here')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(scan.violations).toEqual([]);
});
