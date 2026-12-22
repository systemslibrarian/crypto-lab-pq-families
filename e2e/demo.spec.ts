import AxeBuilder from '@axe-core/playwright';
import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

/**
 * Functional gate for the live exhibits.
 *
 * The a11y suite proves the page is reachable; this one proves the page is
 * telling the truth. Every assertion below reads a value the browser computed
 * during the run — the Lamport verdicts come from lamportVerify, the leak
 * counts from the two digests SHA-256 just produced, the ISD trial estimates from the
 * binomial ratio, the reduction trace from lagrangeGaussStepDetailed. Failure
 * paths are asserted alongside success paths, because an exhibit that can only
 * show success is not showing anything.
 */

async function gotoLab(page: Page): Promise<void> {
  await page.goto('.');
  await expect(page.locator('#app')).toBeVisible();
}

test('the family statuses and HQC wire sizes match the visible scheme details', async ({ page }) => {
  await gotoLab(page);
  await page.locator('#family-tab-code').click();
  await expect(page.locator('#family-detail .family-name')).toContainText('Selected');
  const hqc = page.locator('#family-detail .panel-card--scheme[data-scheme="HQC-128"]');
  await expect(hqc).toContainText('2,241 B encapsulation key, 32 B compressed decapsulation key');
  await expect(hqc).toContainText('4,433 B ciphertext');
  await page.locator('.subview-tab[data-view="sources"]').click();
  await expect(page.locator('.ref-item a[href="https://pqc-hqc.org/doc/hqc_specifications_2026_10_12.pdf"]')).toBeVisible();

  await page.locator('#family-tab-multivariate').click();
  await expect(page.locator('#family-detail .family-name')).toContainText('Research');
  await expect(page.locator('#broken-banner-text')).toContainText('Rainbow (Ia) was broken');
  await page.locator('#family-tab-isogeny').click();
  await expect(page.locator('#family-detail .family-name')).toContainText('Research');
  await expect(page.locator('#broken-banner-text')).toContainText('SIKEp434 was broken');

  await page.locator('.hs-chip[data-group="kem"][data-name="HQC-128"]').click();
  await expect(page.locator('.hs-row--pqc .hs-seg--kempk')).toHaveAttribute('title', 'KEM pk: 2,241 B');
  await expect(page.locator('.hs-row--pqc .hs-seg--kemct')).toHaveAttribute('title', 'KEM ct: 4,433 B');
  await expect(page.locator('.hs-row--pqc .hs-total')).toHaveAttribute('title', 'Exact sum: 15,244 B');
});

test.describe('Lamport one-time signature', () => {
  test('ordinary Lamport keyboard signing moves focus to the available next action', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 850 });
    await gotoLab(page);
    const generate = page.getByRole('button', { name: 'Generate keypair', exact: true });
    const sign = page.getByRole('button', { name: 'Sign', exact: true });
    const verify = page.getByRole('button', { name: 'Verify', exact: true });
    await generate.press('Enter');
    await expect(sign).toBeEnabled();
    await sign.press('Enter');
    await expect(verify).toBeFocused();
    await expect(sign).toBeDisabled();
    await expect(page.locator('#lamport-sig')).toContainText('8,192 B');
    await page.keyboard.press('Enter');
    await expect(page.locator('#lamport-result')).toContainText('✓ valid');
    const { violations } = await new AxeBuilder({ page }).include('.lamport-controls')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations).toEqual([]);
  });

  test('ordinary Lamport signing respects focus the learner moves while signing', async ({ page }) => {
    await gotoLab(page);
    await page.getByRole('button', { name: 'Generate keypair', exact: true }).press('Enter');
    const sign = page.getByRole('button', { name: 'Sign', exact: true });
    const message = page.getByRole('textbox', { name: 'Message', exact: true });
    await expect(sign).toBeEnabled();
    await page.evaluate(() => {
      const digest = crypto.subtle.digest.bind(crypto.subtle);
      crypto.subtle.digest = async (algorithm, data) => {
        crypto.subtle.digest = digest;
        await new Promise<void>(resolve =>
          window.addEventListener('finish-classroom-sign', () => resolve(), { once: true }));
        return digest(algorithm, data);
      };
    });
    await sign.press('Enter');
    await expect(sign).toBeDisabled();
    await message.focus();
    await page.evaluate(() => window.dispatchEvent(new Event('finish-classroom-sign')));
    await expect(page.getByRole('button', { name: 'Verify', exact: true })).toBeEnabled();
    await expect(message).toBeFocused();
  });

  test('a real signature verifies and a tampered message does not', async ({ page }) => {
    await gotoLab(page);

    await page.locator('#lamport-gen').click();
    await expect(page.locator('#lamport-priv')).toContainText('16,384 B');

    await page.locator('#lamport-msg').fill('claim-complete test message');
    await page.locator('#lamport-sign').click();
    await expect(page.locator('#lamport-digest')).toContainText('SHA-256(');
    await expect(page.locator('#lamport-sig')).toContainText('256 revealed secrets');

    await page.locator('#lamport-verify').click();
    await expect(page.locator('#lamport-result')).toContainText('✓ valid');
    await expect(page.locator('#lamport-result')).toHaveClass(/lamport-ok/);

    // Failure path: one flipped bit in the message and the same verifier refuses.
    await page.locator('#lamport-tamper').click();
    await expect(page.locator('#lamport-result')).toContainText('✗ INVALID');
    await expect(page.locator('#lamport-result')).toHaveClass(/lamport-bad/);
    await expect(page.locator('#lamport-msg')).not.toHaveValue('claim-complete test message');
  });

  test('the grid summary tracks what has actually been revealed', async ({ page }) => {
    await gotoLab(page);
    await expect(page.locator('#lamport-grid-summary')).toContainText('No signature yet');

    await page.locator('#lamport-gen').click();
    await page.locator('#lamport-sign').click();
    await expect(page.locator('#lamport-grid-summary')).toContainText(
      '256 positions have exactly one private half revealed',
    );
    await expect(page.locator('#lamport-grid-summary')).toContainText('no position leaks both');
  });

  test('ordinary Lamport verification leaves the signed disclosure grid intact', async ({ page }) => {
    await gotoLab(page);
    const signed = 'Library notice';
    const edited = 'Library hours';
    const grid = page.locator('#lamport-grid');
    const sign = page.locator('#lamport-sign');
    const verify = page.locator('#lamport-verify');
    const result = page.locator('#lamport-result');
    const message = page.getByRole('textbox', { name: 'Message', exact: true });
    const bits = Array.from(createHash('sha256').update(signed).digest(), byte =>
      byte.toString(2).padStart(8, '0')).join('');
    const cellTitles = () => grid.locator('.lc').evaluateAll(cells => cells.map(cell => cell.getAttribute('title')));
    const expected = Array.from(bits, (bit, i) => `bit ${i}: ${bit} — secret #${bit} revealed`);

    await message.fill(signed);
    await page.locator('#lamport-gen').click();
    await sign.click();
    await expect(page.locator('#lamport-grid-summary')).toContainText('256 positions have exactly one private half revealed');
    expect(await cellTitles()).toEqual(expected);

    await message.fill(edited);
    await verify.click();
    await expect(result).toContainText('INVALID');
    expect(await cellTitles()).toEqual(expected);
    await message.fill(signed);
    await verify.click();
    await expect(result).toContainText('✓ valid');
    expect(await cellTitles()).toEqual(expected);

    await page.locator('#lamport-gen').click();
    await expect(page.locator('#lamport-grid-summary')).toContainText('No signature yet');
    expect(await cellTitles()).toEqual(Array(256).fill(null));
    const scan = await new AxeBuilder({ page }).include('#lamport-grid')
      .include('.lamport-controls').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(scan.violations).toEqual([]);
  });

  test('a second signature leaks both halves at exactly the differing bits', async ({ page }) => {
    await gotoLab(page);
    await page.locator('#lamport-gen').click();
    await page.locator('#lamport-sign').click();

    await expect(page.locator('#lamport-sign2')).toBeEnabled();
    await page.locator('#lamport-sign2').click();

    const both = page.locator('#lamport-leak-both');
    await expect(both).toContainText('of 256');

    // The two counts the page prints must agree with each other, and with the
    // 256-bit total. Nothing here is a fixed expected number: the digests are
    // whatever SHA-256 produced for these two messages.
    const bothText = (await both.textContent()) ?? '';
    const m = bothText.match(/^(\d+) of 256 · digests differ at (\d+) positions$/);
    expect(m, `unexpected leak readout: ${bothText}`).not.toBeNull();
    const bothCount = Number(m![1]);
    const diffCount = Number(m![2]);
    expect(bothCount).toBe(diffCount);
    // Two independent SHA-256 digests agree on a given bit with probability 1/2;
    // a run with 0 or 256 differing bits would mean the leak logic is not looking
    // at the digests at all.
    expect(bothCount).toBeGreaterThan(60);
    expect(bothCount).toBeLessThan(196);

    const oneText = (await page.locator('#lamport-leak-one').textContent()) ?? '';
    const oneCount = Number((oneText.match(/^(\d+) of 256/) ?? [])[1]);
    expect(bothCount + oneCount).toBe(256);

    // The advertised grind must be 2^(one-sided positions), computed, not stated.
    await expect(page.locator('#lamport-forge-work')).toContainText(`≈ 2^${oneCount}`);
    await expect(page.locator('#lamport-grid-summary')).toContainText(
      `${bothCount} of 256 positions leak both private halves`,
    );
  });

  test('regenerating the keypair wipes the attacker view', async ({ page }) => {
    await gotoLab(page);
    await page.locator('#lamport-gen').click();
    await page.locator('#lamport-sign').click();
    await page.locator('#lamport-sign2').click();
    await expect(page.locator('#lamport-leak-both')).toContainText('of 256');

    await page.locator('#lamport-gen').click();
    await expect(page.locator('#lamport-leak-both')).toHaveText('—');
    await expect(page.locator('#lamport-forge-work')).toHaveText('—');
    await expect(page.locator('#lamport-sign2')).toBeDisabled();
  });
});

test.describe('toy-width key-reuse forgery', () => {
  test('the real verifier accepts the forgery and rejects the control', async ({ page }) => {
    await gotoLab(page);

    await page.locator('#lamport-forge-run').click();

    const verdict = page.locator('#forge-verdict');
    await expect(verdict).toContainText('✓ ACCEPTED', { timeout: 30_000 });
    await expect(verdict).toContainText('lamportVerify() returned true');
    await expect(verdict).toHaveClass(/lamport-ok/);

    // The search must report a real candidate count and a real forged message.
    await expect(page.locator('#forge-search')).toContainText('candidate hashes');
    await expect(page.locator('#forge-search')).toContainText('FORGED — pay Mallory');

    // Failure path: a message the leak does not cover is rejected by the same
    // verifier that just accepted the forgery.
    const control = page.locator('#forge-control');
    await expect(control).toContainText('✗ REJECTED');
    await expect(control).toHaveClass(/lamport-ok/); // green: the control failing is the good outcome

    // The leak line must be internally consistent: both + one = width.
    const leakText = (await page.locator('#forge-leak').textContent()) ?? '';
    const lm = leakText.match(/both halves at (\d+) positions · one half at (\d+)/);
    expect(lm, `unexpected forge leak readout: ${leakText}`).not.toBeNull();
    expect(Number(lm![1]) + Number(lm![2])).toBe(12);
    await expect(page.locator('#forge-keygen')).toContainText('12-bit Lamport · 24 secrets');
  });

  test('switching the toy width changes the instance that is actually run', async ({ page }) => {
    await gotoLab(page);

    await page.locator('[data-forge-bits="16"]').click();
    await expect(page.locator('[data-forge-bits="16"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-forge-bits="12"]')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#forge-width-label')).toHaveText('16');

    await page.locator('#lamport-forge-run').click();
    await expect(page.locator('#forge-keygen')).toContainText('16-bit Lamport · 32 secrets', {
      timeout: 30_000,
    });
    await expect(page.locator('#forge-verdict')).toContainText('✓ ACCEPTED', { timeout: 30_000 });

    const leakText = (await page.locator('#forge-leak').textContent()) ?? '';
    const lm = leakText.match(/both halves at (\d+) positions · one half at (\d+)/);
    expect(lm).not.toBeNull();
    expect(Number(lm![1]) + Number(lm![2])).toBe(16);
  });
});

test.describe('Lagrange–Gauss reduction trace', () => {
  test('a bad basis reduces over visible steps and stops at the fixed point', async ({ page }) => {
    await gotoLab(page);

    await page.locator('[data-lat-preset="bad"]').click();
    await expect(page.locator('#lat-steps li')).toHaveCount(0);
    const defectBefore = Number(await page.locator('.lat-defect').textContent());
    expect(defectBefore).toBeGreaterThan(4);
    expect(Number.isFinite(defectBefore)).toBe(true); // full rank: a real lattice
    await expect(page.locator('#lat-verdict')).toHaveText('Bad basis — high orthogonality defect');
    await expect(page.locator('.lat-note')).toContainText('Some lattice cryptosystems use a secret short basis');
    await expect(page.locator('.lat-note')).toContainText('ML-KEM uses noisy module equations');
    const determinantBefore = await page.locator('.lat-det').textContent();
    const lengthBefore = (await page.locator('.lat-short-text').textContent())?.split('‖·‖ = ')[1];

    // One click = one step, and the step says what it did.
    await page.locator('[data-lat-preset="step"]').click();
    await expect(page.locator('#lat-steps li')).toHaveCount(1);
    await expect(page.locator('#lat-steps li').first()).toContainText('Step 1');
    await expect(page.locator('#lat-steps li').first()).toContainText('μ =');

    // Run to the fixed point: more steps, and the last one says so.
    await page.locator('[data-lat-preset="reduce-all"]').click();
    const steps = page.locator('#lat-steps li');
    const count = await steps.count();
    expect(count).toBeGreaterThan(1);
    await expect(steps.nth(count - 1)).toContainText('Fixed point');
    await expect(steps.nth(count - 1)).toContainText('μ = 0');

    // The intermediate steps are real work, not decoration.
    for (let i = 0; i < count - 1; i++) {
      await expect(steps.nth(i)).toContainText('b₂ ← b₂ −');
      await expect(steps.nth(i)).not.toContainText('Fixed point');
    }

    const defectAfter = Number(await page.locator('.lat-defect').textContent());
    expect(defectAfter).toBeLessThan(defectBefore);
    await expect(page.locator('.lat-det')).toHaveText(determinantBefore ?? '');
    await expect(page.locator('.lat-short-text')).toContainText(`‖·‖ = ${lengthBefore}`);
    await expect(page.locator('#lat-verdict')).toContainText('basis');
  });

  test('an already-reduced basis reaches the fixed point in one step', async ({ page }) => {
    await gotoLab(page);
    await page.locator('[data-lat-preset="orthogonal"]').click();
    await page.locator('[data-lat-preset="reduce-all"]').click();
    await expect(page.locator('#lat-steps li')).toHaveCount(1);
    await expect(page.locator('#lat-steps li').first()).toContainText('Fixed point');
  });

  test('a parallel pair is reported as a rank-one lattice outside the 2D reducer', async ({ page }) => {
    await gotoLab(page);
    await page.locator('[data-lat-preset="degenerate"]').click();
    await expect(page.locator('.lat-short-text')).toContainText(/rank-one lattice/i);
    await expect(page.locator('.lat-det')).toHaveText('0.000');
    await expect(page.locator('.lat-defect')).toHaveText('undefined (zero area)');
    await expect(page.locator('#lat-verdict')).toContainText('Rank-one lattice');

    await page.locator('[data-lat-preset="reduce-all"]').click();
    const steps = page.locator('#lat-steps li');
    const count = await steps.count();
    expect(count).toBeGreaterThan(0);
    const last = steps.nth(count - 1);
    await expect(last).toContainText('integer span is a rank-one lattice');
    // It must NOT claim a fixed point with a shortest vector — the whole bug.
    await expect(last).not.toContainText('Fixed point');
    await expect(page.locator('#lat-steps li')).not.toContainText(
      'b₁ is a shortest non-zero vector',
    );
  });

  test('a small nonzero dot product is reported as nonorthogonal', async ({ page }) => {
    await gotoLab(page);
    await page.locator('[data-lat-preset="orthogonal"]').click();
    await expect(page.locator('.lat-defect')).toHaveText('1.000');
    await page.locator('.lat-handle--b2').press('ArrowRight');
    await expect(page.locator('.lat-b2-text')).toHaveText('(0.25, 2.00)');
    await expect(page.locator('.lat-defect')).toHaveText('1.008');
    await expect(page.locator('#lat-verdict')).toContainText('Nonorthogonal basis');
  });

  test('zero generators give only the origin and no shortest vector', async ({ page }) => {
    await gotoLab(page);
    await page.locator('[data-lat-preset="orthogonal"]').click();
    const b1 = page.locator('.lat-handle--b1');
    const b2 = page.locator('.lat-handle--b2');
    for (let i = 0; i < 3; i++) await b1.press('Shift+ArrowLeft');
    await expect(page.locator('#lat-verdict')).toContainText('Rank-one lattice');
    for (let i = 0; i < 2; i++) await b2.press('Shift+ArrowDown');
    await expect(page.locator('.lat-b1-text')).toHaveText('(0.00, 0.00)');
    await expect(page.locator('.lat-b2-text')).toHaveText('(0.00, 0.00)');
    await expect(page.locator('#lat-verdict')).toContainText('Rank-zero lattice');
    await expect(page.locator('.lat-defect')).toHaveText('undefined (zero area)');
    await expect(page.locator('.lat-short-text')).toHaveText('No nonzero vector exists');
    await expect(page.locator('.lat-short')).toBeHidden();
    await page.locator('[data-lat-preset="reduce-all"]').click();
    const steps = page.locator('#lat-steps');
    await expect(steps).toContainText('both generators are zero');
    await expect(steps).not.toContainText('Fixed point');
    const scan = await new AxeBuilder({ page }).include('#section-lattice')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(scan.violations).toEqual([]);
  });

  test('choosing a new basis discards the trace it no longer describes', async ({ page }) => {
    await gotoLab(page);
    await page.locator('[data-lat-preset="bad"]').click();
    await page.locator('[data-lat-preset="reduce-all"]').click();
    expect(await page.locator('#lat-steps li').count()).toBeGreaterThan(0);
    await page.locator('[data-lat-preset="hex"]').click();
    await expect(page.locator('#lat-steps li')).toHaveCount(0);
    await expect(page.locator('#lat-trace-empty')).toBeVisible();
  });
});

test.describe('ISD work calculator', () => {
  test('each McEliece preset preserves its trial exponent without assigning a category', async ({ page }) => {
    await gotoLab(page);

    // Presets keep their trial exponents, but none supplies a gate-cost category.
    await page.locator('[data-isd-preset="mc-348864"]').click();
    await expect(page.locator('.isd-bits')).toHaveText('142.8');
    await expect(page.locator('.isd-qbits')).toHaveText('≈ 71.4 (queries ≈ 2^71.4)');
    await expect(page.locator('.isd-cat')).toHaveText('Category not assessed by this trial-count model');
    await expect(page.locator('.isd-cat')).toHaveClass('rec-line-value isd-cat');

    await page.locator('[data-isd-preset="mc-460896"]').click();
    await expect(page.locator('.isd-bits')).toHaveText('184.9');
    await expect(page.locator('.isd-cat')).toHaveText('Category not assessed by this trial-count model');
    await expect(page.locator('.isd-cat')).toHaveClass('rec-line-value isd-cat');

    await page.locator('[data-isd-preset="mc-6688128"]').click();
    await expect(page.locator('.isd-bits')).toHaveText('262.4');
    await expect(page.locator('.isd-cat')).toHaveText('Category not assessed by this trial-count model');
    await expect(page.locator('.isd-cat')).toHaveClass('rec-line-value isd-cat');
  });

  test('lower trial counts still do not assign a security category', async ({ page }) => {
    await gotoLab(page);
    await page.locator('[data-isd-preset="mc-348864"]').click();
    await page.locator('#isd-t').fill('10');
    await expect(page.locator('.isd-bits')).toHaveText('21.9');
    await expect(page.locator('.isd-cat')).toHaveText('Category not assessed by this trial-count model');
    await expect(page.locator('.isd-cat')).toHaveClass('rec-line-value isd-cat');
  });
});

test.describe('broken-scheme hand-off', () => {
  test('the broken preset explains the break and links to the lab that runs it', async ({
    page,
  }) => {
    await gotoLab(page);

    const panel = page.locator('#hs-broken');
    await expect(panel).toBeHidden();

    await page.locator('[data-preset="broken"]').click();
    await expect(panel).toBeVisible();

    // Both halves of the combo are dead, and each names its own cryptanalysis.
    await expect(panel).toContainText('SIKEp434');
    await expect(panel).toContainText('Rainbow (Ia)');
    await expect(panel).toContainText('Castryck–Decru key recovery on SIDH/SIKE');
    await expect(panel).toContainText('Beullens: Rainbow key recovery');

    // And each hands off to the sibling lab that actually demonstrates it.
    await expect(panel.locator('[data-break-lab="isogeny"]')).toHaveAttribute(
      'href',
      'https://systemslibrarian.github.io/crypto-lab-isogeny-gate/',
    );
    await expect(panel.locator('[data-break-lab="multivariate"]')).toHaveAttribute(
      'href',
      'https://systemslibrarian.github.io/crypto-lab-multivariate/',
    );

    // Selecting a live scheme retires the panel again.
    await page.locator('[data-preset="nist"]').click();
    await expect(panel).toBeHidden();
  });
});
