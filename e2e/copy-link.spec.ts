import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

for (const width of [1440, 1280, 1024, 768, 390, 320]) {
  test(`Copy Link does not cover hero text at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('./#family=lattice');
    await page.evaluate(() => document.fonts.ready);
    const copy = page.locator('#copy-link');
    await expect(copy).toBeVisible();

    const layout = await copy.evaluate((button) => {
      const action = button.getBoundingClientRect();
      const overlapping = [...document.querySelectorAll(
        '.cl-hero-title, .cl-hero-sub, .cl-hero-desc, .cl-hero-why-label, .cl-hero-why-text',
      )].filter((text) => {
        const r = text.getBoundingClientRect();
        return Math.min(action.right, r.right) - Math.max(action.left, r.left) > 1 &&
          Math.min(action.bottom, r.bottom) - Math.max(action.top, r.top) > 1;
      }).map((text) => text.className);
      return {
        overlapping,
        insideViewport: action.left >= 0 && action.right <= window.innerWidth,
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      };
    });
    expect(layout.overlapping, 'the control must not obscure learner-facing text').toEqual([]);
    expect(layout.insideViewport).toBe(true);
    expect(layout.overflow).toBe(false);
  });
}

test('Copy Link keeps the current family deep link and supports keyboard activation', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('./#family=lattice');
  const copy = page.locator('#copy-link');
  const status = page.locator('#copy-link-status[role="status"]');
  await expect(status).toBeEmpty();
  await copy.focus();
  await page.keyboard.press('Enter');
  await expect(copy).toContainText('Copied');
  await expect(status).toHaveText('Copied: the link to this view');
  await expect(copy).toBeFocused();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());

  await page.locator('#family-tab-code').click();
  await expect(page).toHaveURL(/family=code/);
  await copy.click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
  await expect(copy).toContainText('Copy link');
});

test('clipboard denial shows failure and restores the usable control', async ({ page }) => {
  await page.goto('./#family=lattice');
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: async () => { throw new DOMException('Clipboard denied', 'NotAllowedError'); },
    });
  });
  const copy = page.locator('#copy-link');
  await copy.click();
  await expect(copy).toContainText('Copy failed');
  const status = page.locator('#copy-link-status[role="status"]');
  await expect(status).toHaveText('Copy failed');
  await expect(copy).not.toHaveClass(/is-copied/);
  await expect(copy).toContainText('Copy link');
  await expect(status).toHaveText('Copy failed');
  await expect(copy).toBeEnabled();
});

test('a pending copy identifies the original view after a family change', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto('./#family=lattice');
  await page.evaluate(() => {
    const state = window as Window & { requests: { url: string, complete: () => void }[] };
    state.requests = [];
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: (url: string) => new Promise<void>(complete => state.requests.push({ url, complete })),
    });
  });
  const copy = page.locator('#copy-link');
  await copy.press('Enter');
  await expect(copy).toHaveAccessibleName('Copying link');
  await page.locator('#family-tab-code').click();
  await copy.press('Enter');
  const pending = await page.evaluate(() => {
    const state = window as Window & { requests: { url: string, complete: () => void }[] };
    const urls = state.requests.map(request => request.url);
    state.requests[0].complete();
    return urls;
  });
  expect(pending).toHaveLength(1);
  expect(pending[0]).toMatch(/family=lattice/);
  await expect(copy).toHaveAccessibleName('Earlier view copied');
  await expect(page.locator('#copy-link-status[role="status"]')).toHaveText('Earlier view copied');
  await expect(copy).not.toHaveClass(/is-copied/);
  await expect(copy).toBeFocused();
  const scan = await new AxeBuilder({ page }).include('#copy-link')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(scan.violations).toEqual([]);
  await copy.press('Enter');
  const current = await page.evaluate(() => {
    const state = window as Window & { requests: { url: string, complete: () => void }[] };
    state.requests[1].complete();
    return state.requests[1].url;
  });
  expect(current).toBe(page.url());
  await expect(copy).toHaveAccessibleName('Copied: the link to this view');
});
