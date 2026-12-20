import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Exercise the ordinary Family Explorer and Handshake Bytes on the production
// bundle without starting the unrelated lattice and ISD calculators.
async function isolateLesson(page: import('@playwright/test').Page): Promise<void> {
  await page.route('**/assets/*.js', async (route) => {
    const response = await route.fetch();
    let script = await response.text();
    for (const id of ['section-lattice', 'section-isd']) {
      const section = new RegExp(`(id:\x60${id}\x60,label:\x60[^\x60]+\x60,render:)([$\\w]+)(,audience:)`, 'g');
      expect(Array.from(script.matchAll(section))).toHaveLength(1);
      script = script.replace(section, '$1()=>document.createElement(`section`)$3');
    }
    await route.fulfill({ response, body: script });
  });
}

for (const width of [320, 1280]) {
  test(`share scope matches the restored family, pins and calculator at ${width}px`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 900 });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await isolateLesson(page);
    await page.goto('./#family=lattice');
    const copy = page.locator('#copy-link');
    await page.getByRole('button', { name: 'Pin to compare ML-KEM-768 (Kyber)' }).press('Enter');
    const chain = page.getByRole('radiogroup', { name: 'Cert chain depth' });
    await chain.getByRole('radio', { name: '0' }).press('End');
    await expect(chain.getByRole('radio', { name: '2', checked: true })).toBeFocused();
    const hybrid = page.getByRole('checkbox', { name: /Hybrid hedge/ });
    await hybrid.check();
    await copy.press('Enter');
    await expect(copy).toHaveText('Copied');
    await expect(copy).toBeFocused();
    const url = await page.evaluate(() => navigator.clipboard.readText());
    const settings = new URLSearchParams(new URL(url).hash.slice(1));
    expect(settings.get('family')).toBe('lattice');
    expect(settings.get('pins')).toContain('ML-KEM-768');
    expect(url).toBe(page.url());
    await page.reload();
    await expect(page.getByRole('button', { name: 'Pin to compare ML-KEM-768 (Kyber)' })).toHaveAttribute('aria-pressed', 'true');
    await expect(chain.getByRole('radio', { name: '0', checked: true })).toBeVisible();
    await expect(hybrid).not.toBeChecked();
    await expect(copy).toHaveAccessibleDescription(/selected family and pinned schemes.*Handshake calculator settings start fresh/);
    await expect(page.getByText('Links keep your selected family and pinned schemes. Handshake calculator settings start fresh.')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const scan = await new AxeBuilder({ page }).include('.hero-actions').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
    expect(scan.violations).toEqual([]);
  });
}
