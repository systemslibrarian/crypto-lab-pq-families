import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createHash } from 'node:crypto';

test.beforeEach(async ({ page }) => {
  await page.goto('.');
});

test('UOV medians, NIST category 4, and HQC selection status match their sources', async ({ page }) => {
  await page.locator('#family-tab-multivariate').click();
  const rainbow = page.locator('[data-scheme="Rainbow (Ia)"]');
  await expect(rainbow).toContainText('Round 3 finalist');
  await expect(rainbow).toContainText('SL 1 parameters from the second-round submission');
  const uov = page.locator('[data-scheme="UOV (uov-Ip)"]');
  await expect(uov).toContainText('3,275,886');
  await expect(uov).toContainText('117,422');
  await expect(uov).toContainText('74,252');
  await expect(uov).toContainText('Skylake Xeon E3-1275 v5');
  await expect(uov).toContainText('100 key generations, 1,000 signing runs and 1,000 verification runs');
  await page.locator('#family-tab-lattice').click();
  const mlkem = page.locator('[data-scheme="ML-KEM-768 (Kyber)"]');
  await expect(mlkem).toContainText('Historical Kyber-768 benchmark');
  await expect(mlkem).toContainText('Kyber-768 AVX2');
  await expect(mlkem).toContainText('FIPS 203 performance depends on the ML-KEM implementation and hardware');

  await page.locator('#info-tab-nist-categories').click();
  const category4 = page.getByRole('row').filter({ has: page.getByRole('cell', { name: '4', exact: true }) });
  const categories = page.locator('#info-panel');
  await expect(categories.getByRole('columnheader', { name: '2016 reference estimate' })).toBeVisible();
  await expect(categories).toContainText('Gate estimates can change with the cost model.');
  await expect(categories.getByRole('link', { name: /2022 additional-signatures call/ })).toBeVisible();
  await expect(category4).toContainText('2^210 classical gates');
  await expect(category4).toContainText('SHA3-384');
  await expect(category4).toContainText('Collision search on a 384-bit hash');
  await expect(category4).toContainText('The category still calls for evaluating quantum attacks.');
  await page.setViewportSize({ width: 390, height: 844 });
  const scan = await new AxeBuilder({ page }).include('#info-panel').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(scan.violations).toEqual([]);

  const hqc = page.locator('.tl-event').filter({ hasText: 'HQC selected for standardization' });
  await expect(hqc.locator('.tl-kind')).toHaveText('Milestone');
  await expect(hqc).toContainText('chooses HQC');
  await page.locator('#family-tab-code').click();
  await expect(page.getByText('Family badges summarize progress in NIST’s post-quantum program.', { exact: false })).toBeVisible();
  const code = page.locator('#family-detail');
  await expect(code.getByRole('heading', { name: 'Code-based Selected' })).toBeVisible();
  await expect(code.locator('[data-scheme="Classic McEliece 348864"]')).toContainText('ISO/IEC 18033-2 Amendment 2');
  await expect(code.locator('[data-scheme="HQC-128"]')).toContainText('NIST-selected 2025');
  await expect(page.getByRole('columnheader', { name: 'NIST progress' })).toBeVisible();
  const sike = page.locator('.tl-event').filter({ hasText: 'SIKE broken' });
  await expect(sike).toContainText('SIKEp434 implementation took about one hour');
  await expect(sike).toContainText('about twenty hours for SIKEp751');
});

test('family summaries, timeline, and recommendations scope their claims', async ({ page }) => {
  await expect(page.locator('#family-detail')).toContainText('believed hard at their selected parameters');
  await page.locator('#family-tab-multivariate').click();
  await expect(page.locator('#family-detail')).toContainText('an average of 53 hours on a laptop for the second-round SL I parameters');
  const rainbow = page.locator('.tl-event').filter({ hasText: 'Rainbow broken on a laptop' });
  await expect(rainbow).toContainText('second-round Rainbow SL I parameters');
  await expect(rainbow).toContainText('Third-round costs were projected separately');
  await expect(page.locator('.panel-copy').filter({ hasText: "ML-KEM and ML-DSA are NIST's primary" }))
    .toContainText('The size chart also includes research candidates, some with smaller signatures.');
});

test('the glossary distinguishes the original NTRU and Falcon polynomial moduli', async ({ page }) => {
  const entry = page.locator('#section-glossary .glossary-item')
    .filter({ has: page.getByText('NTRU', { exact: true }) });
  await expect(entry).toContainText('uses cyclic multiplication with xN − 1, so xN = 1');
  await expect(entry).toContainText('uses xn + 1, so xn = −1');
  await expect(entry.getByRole('link', { name: 'original NTRU encryption scheme' }))
    .toHaveAttribute('href', 'https://www.ntru.org/f/hps98.pdf#page=2');
  await expect(entry.getByRole('link', { name: 'Falcon signature scheme' }))
    .toHaveAttribute('href', 'https://falcon-sign.info/falcon.pdf#page=22');
  const kem = page.locator('#section-glossary .glossary-item')
    .filter({ hasText: 'KEM (Key Encapsulation Mechanism)' });
  await expect(kem).toContainText('uses its private decapsulation key and that ciphertext');
  await expect(kem).toContainText('can combine a KEM secret with an ephemeral Diffie–Hellman secret');
  const scan = await new AxeBuilder({ page }).include('#section-glossary')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(scan.violations).toEqual([]);
});

test('the size chart exposes its metric and labels the padded Falcon output', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const tabs = page.getByRole('tablist', { name: 'Size metric' });
  const key = tabs.getByRole('tab', { name: 'Public key', exact: true });
  await key.focus();
  await page.keyboard.press('End');
  const output = tabs.getByRole('tab', { name: 'Ciphertext / Signature' });
  await expect(output).toBeFocused();
  await expect(output).toHaveAttribute('aria-controls', 'size-chart-panel');
  const chart = page.getByRole('tabpanel', { name: 'Ciphertext / Signature' });
  const falcon = chart.locator('.size-row').filter({ hasText: 'Falcon-512' });
  await expect(falcon).toContainText('666 B');
  await expect(falcon).toContainText('padded encoding');
  await expect(chart.locator('.size-row').filter({ hasText: 'ML-KEM-768' })).not.toContainText('padded encoding');
  await expect(chart.locator('xpath=ancestor::section[1]')).toHaveCSS('opacity', '1');
  const audit = await new AxeBuilder({ page }).include('#size-chart-panel').include('.metric-toggle')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(audit.violations).toEqual([]);
  await output.press('Home');
  await expect(key).toBeFocused();
  const keys = page.getByRole('tabpanel', { name: 'Public key', exact: true });
  await expect(keys.locator('.size-row').filter({ hasText: 'Falcon-512' })).toContainText('897 B');
  await expect(keys).not.toContainText('padded encoding');
});

test('lattice keyboard movement distinguishes 45-degree and orthogonal bases', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const panel = page.locator('#section-lattice');
  await panel.locator('[data-lat-preset="orthogonal"]').click();
  const endpoint = panel.getByRole('button', { name: 'Basis vector b2 endpoint' });
  await expect(panel.locator('#lat-verdict')).toHaveText('Orthogonal basis — defect is 1');
  await endpoint.press('ArrowRight');
  await expect(panel.locator('.lat-b2-text')).toHaveText('(0.25, 2.00)');
  await expect(panel.locator('.lat-defect')).toHaveText('1.008');

  await panel.locator('[data-lat-preset="orthogonal"]').click();
  await endpoint.press('Shift+ArrowRight');
  await endpoint.press('Shift+ArrowRight');
  await expect(endpoint).toBeFocused();
  await expect(panel.locator('.lat-b2-text')).toHaveText('(2.00, 2.00)');
  await expect(panel.locator('.lat-defect')).toHaveText(Math.SQRT2.toFixed(3));
  await expect(panel.locator('#lat-verdict')).toHaveText('Nonorthogonal basis — defect at most 1.5');
  await expect(endpoint).toHaveAccessibleDescription(/arrow keys.*¼ unit.*Shift.*1 unit/);

  const scan = await new AxeBuilder({ page }).include('#section-lattice')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(scan.violations).toEqual([]);
});

test('lattice endpoints describe their current coordinates and announce the changed result', async ({ page }) => {
  const panel = page.locator('#section-lattice');
  await panel.getByRole('button', { name: 'Orthogonal basis' }).press('Enter');
  const first = panel.getByRole('button', { name: 'Basis vector b1 endpoint' });
  const second = panel.getByRole('button', { name: 'Basis vector b2 endpoint' });
  const result = panel.getByRole('status');
  await expect(first).toHaveAccessibleDescription(/\(3\.00, 0\.00\).*arrow keys/);
  await expect(second).toHaveAccessibleDescription(/\(0\.00, 2\.00\).*arrow keys/);
  await expect(result).toContainText('‖·‖ = 2.000');
  await second.press('Shift+ArrowDown');
  await expect(second).toBeFocused();
  await expect(second).toHaveAccessibleDescription(/\(0\.00, 1\.00\).*arrow keys/);
  await expect(result).toContainText('‖·‖ = 1.000');
  await second.press('Shift+ArrowDown');
  await expect(second).toHaveAccessibleDescription(/\(0\.00, 0\.00\).*arrow keys/);
  await expect(result).toContainText('Rank-one lattice');
  await expect(result).not.toContainText('‖·‖');
});

test('lattice reduction names the length of the vector it subtracts from after a swap', async ({ page }) => {
  const panel = page.locator('#section-lattice');
  await panel.locator('[data-lat-preset="orthogonal"]').click();
  const endpoint = panel.getByRole('button', { name: 'Basis vector b2 endpoint' });
  await endpoint.press('Shift+ArrowRight');
  await endpoint.press('Shift+ArrowRight');
  await panel.locator('[data-lat-preset="step"]').click();

  const step = panel.locator('#lat-steps li');
  await expect(step).toContainText('swap b₁ ↔ b₂');
  await expect(step).toContainText('μ = 1');
  await expect(step).toContainText('‖b₂‖ 3.000 → 2.236');
  await expect(panel.locator('.lat-b2-text')).toHaveText('(1.00, -2.00)');

  await endpoint.press('ArrowRight');
  await expect(step).toHaveCount(0);
});

test('the hexagonal lattice starts at a reduction fixed point', async ({ page }) => {
  const panel = page.locator('#section-lattice');
  await panel.getByRole('button', { name: 'Hexagonal lattice' }).click();
  await expect(panel.locator('.lat-short-text')).toContainText('‖·‖ = 2.000');
  await panel.getByRole('button', { name: 'Run to fixed point' }).click();

  const trace = panel.locator('#lat-steps li');
  await expect(trace).toHaveCount(1);
  await expect(trace).toContainText('μ = 0');
  await expect(trace).toContainText('Fixed point');
  await expect(panel.locator('.lat-b1-text')).toHaveText('(2.00, 0.00)');
  await expect(panel.locator('.lat-b2-text')).toHaveText('(1.00, 1.73)');
  await expect(panel.locator('.lat-det')).toHaveText('3.464');
});

test('an unsupported rank-one pair keeps both generator labels when reduction stops', async ({ page }) => {
  await page.goto('.#section-lattice');
  const section = page.locator('#section-lattice');
  await section.locator('[data-lat-preset="orthogonal"]').click();
  const second = section.locator('.lat-handle--b2');
  await second.press('Shift+ArrowDown');
  await second.press('Shift+ArrowDown');
  await expect(section.locator('.lat-b1-text')).toHaveText('(3.00, 0.00)');
  await expect(section.locator('.lat-b2-text')).toHaveText('(0.00, 0.00)');
  await section.getByRole('button', { name: 'Run to fixed point' }).press('Enter');
  await expect(section.locator('#lat-steps')).toContainText('reduction stopped: the integer span is a rank-one lattice');
  await expect(section.locator('#lat-steps')).not.toContainText(/swap|Fixed point|already ordered/);
  await expect(section.locator('.lat-b1-text')).toHaveText('(3.00, 0.00)');
  await expect(section.locator('.lat-b2-text')).toHaveText('(0.00, 0.00)');
});

test('the hash family separates the listed signatures from key establishment', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('#family-tab-hash').press('Enter');
  const panel = page.locator('#family-detail');
  await expect(panel).toContainText('The hash-based schemes shown here (SLH-DSA, LMS and XMSS) are digital signatures.');
  await expect(panel).toContainText('need a separate key-establishment mechanism');
  const scan = await new AxeBuilder({ page }).include('#family-detail')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(scan.violations).toEqual([]);
});

test('ordinary Lamport signing consumes the classroom key', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('.#section-lamport');
  const panel = page.locator('#section-lamport');
  const generate = panel.getByRole('button', { name: 'Generate keypair' });
  const sign = panel.getByRole('button', { name: 'Sign', exact: true });
  const verify = panel.getByRole('button', { name: 'Verify', exact: true });
  const input = panel.getByRole('textbox', { name: 'Message', exact: true });
  const verdict = panel.locator('#lamport-result');
  const message = 'Reading room notice é';
  const expected = createHash('sha256').update(message, 'utf8').digest('hex').slice(0, 32);

  await expect(sign).toBeDisabled();
  await generate.click();
  await input.fill(message);
  await sign.click();
  await expect(panel.locator('#lamport-digest')).toContainText(expected);
  await expect(sign).toBeDisabled();
  await expect(panel.locator('#lamport-key-state')).toContainText('Generate a fresh keypair');
  await verify.click();
  await expect(verdict).toContainText('✓ valid');

  await page.evaluate(() => {
    const original = crypto.subtle.digest.bind(crypto.subtle);
    const ready = new Promise<void>(resolve => window.addEventListener('finish-classroom-verification', () => resolve(), { once: true }));
    crypto.subtle.digest = async (algorithm, data) => {
      await ready;
      return original(algorithm, data);
    };
  });
  await verify.click();
  await expect(verdict).toContainText('Checking the displayed message');
  await input.fill(`${message}!`);
  await page.evaluate(() => window.dispatchEvent(new Event('finish-classroom-verification')));
  await expect(verify).toBeEnabled();
  await expect(verdict).toContainText('Message edited');
  await expect(verdict).not.toHaveClass(/lamport-ok/);
  await expect(sign).toBeDisabled();
  await verify.click();
  await expect(verdict).toContainText('INVALID');
  await generate.click();
  await expect(sign).toBeEnabled();
  await expect(verify).toBeDisabled();
  await expect(verdict).toHaveText('—');

  await expect(panel.locator('.lamport-warn')).toContainText('A stale backup can reuse an index');
  await expect(panel.locator('.lamport-warn')).toContainText('accounts for repeated selections');
  const scan = await new AxeBuilder({ page }).include('#section-lamport')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(scan.violations).toEqual([]);
});

test('ordinary Lamport key generation clears old evidence and allows retry after WebCrypto fails', async ({ page }) => {
  const panel = page.locator('#section-lamport');
  const generate = panel.getByRole('button', { name: 'Generate keypair' });
  const sign = panel.getByRole('button', { name: 'Sign', exact: true });
  const verify = panel.getByRole('button', { name: 'Verify', exact: true });
  const verdict = panel.locator('#lamport-result');
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));

  await generate.click();
  await sign.click();
  await verify.click();
  await expect(verdict).toContainText('✓ valid');
  await page.evaluate(() => {
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    const ready = new Promise<void>(resolve => window.addEventListener('finish-keygen-check', () => resolve(), { once: true }));
    crypto.subtle.digest = async () => {
      await ready;
      throw new DOMException('Classroom key generation failed', 'OperationError');
    };
    window.addEventListener('restore-keygen-check', () => { crypto.subtle.digest = digest; }, { once: true });
  });

  await generate.press('Enter');
  await expect(verdict).toHaveText('—');
  await expect(panel.locator('#lamport-grid-summary')).toContainText('No signature yet');
  await page.evaluate(() => window.dispatchEvent(new Event('finish-keygen-check')));
  await expect(panel.locator('#lamport-key-state')).toContainText('Key generation could not finish');
  await expect(generate).toBeEnabled();
  await expect(generate).toBeFocused();
  await expect(sign).toBeDisabled();
  await expect(verify).toBeDisabled();
  expect(errors).toEqual([]);

  await page.evaluate(() => window.dispatchEvent(new Event('restore-keygen-check')));
  await generate.press('Enter');
  await expect(panel.locator('#lamport-key-state')).toContainText('Fresh key ready');
  await expect(sign).toBeEnabled();
  await expect(verify).toBeDisabled();
  await expect(verdict).toHaveText('—');
});

test('nested family tabs expose relationships and support roving arrow navigation', async ({ page }) => {
  const overview = page.locator('.subview-tab[data-view="overview"]');
  await overview.focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('#family-lattice-overview-panel')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(overview).toBeFocused();

  const initialScroll = await page.evaluate(() => window.scrollY);
  await page.keyboard.press('ArrowDown');
  await expect(overview).toBeFocused();
  await expect(overview).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(initialScroll);
  await page.keyboard.press('ArrowUp');
  await expect(overview).toBeFocused();
  await expect(overview).toHaveAttribute('aria-selected', 'true');

  await page.keyboard.press('ArrowRight');

  const math = page.locator('.subview-tab[data-view="math"]');
  await expect(math).toBeFocused();
  await expect(math).toHaveAttribute('aria-selected', 'true');
  await expect(math).toHaveAttribute('tabindex', '0');
  const panelId = await math.getAttribute('aria-controls');
  expect(panelId).toBeTruthy();
  await expect(page.locator(`#${panelId}`)).toBeVisible();
  const mathPanel = page.locator(`#${panelId}`);
  await expect(mathPanel).toHaveAttribute('aria-labelledby', await math.getAttribute('id') ?? '');
  await page.keyboard.press('Tab');
  await expect(mathPanel).toBeFocused();
  await expect(page.locator('#family-lattice-overview-panel')).toBeHidden();
});

test('handshake radio groups move selection and retain focus through rerender', async ({ page }) => {
  const kemGroup = page.getByRole('radiogroup', { name: 'Choose a KEM' });
  const selected = kemGroup.getByRole('radio', { checked: true });
  await selected.focus();
  await selected.press('ArrowRight');

  const next = kemGroup.getByRole('radio', { checked: true });
  await expect(next).toBeFocused();
  await expect(next).toHaveAttribute('tabindex', '0');
  await expect(kemGroup.getByRole('radio', { checked: false }).first()).toHaveAttribute('tabindex', '-1');

  const chain = page.getByRole('radiogroup', { name: 'Cert chain depth' });
  await chain.getByRole('radio', { checked: true }).focus();
  await chain.getByRole('radio', { checked: true }).press('End');
  await expect(chain.getByRole('radio', { name: '2', checked: true })).toBeFocused();
});

test('pinning a scheme restores focus to the updated pin control', async ({ page }) => {
  const pin = page.locator('.pin-btn').first();
  await pin.focus();
  await pin.press('Enter');
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  await expect(pin).toBeFocused();
});

test('removing drawer pins keeps the active family view and keyboard position', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.locator('.pin-btn').nth(0).press('Enter');
  await page.locator('.pin-btn').nth(1).press('Enter');
  const math = page.getByRole('tab', { name: 'Math', exact: true });
  await math.press('Enter');
  const unpins = page.locator('.pinned-drawer [data-unpin]');
  await unpins.first().press('Enter');

  await expect(math).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel', { name: 'Math', exact: true })).toBeVisible();
  await expect(unpins).toHaveCount(1);
  await expect(unpins.first()).toBeFocused();

  await unpins.first().press('Enter');
  await expect(page.locator('.pinned-drawer')).toBeHidden();
  await expect(page.locator('.family-tabs [aria-selected="true"]')).toBeFocused();
  await expect(math).toHaveAttribute('aria-selected', 'true');

  await page.getByRole('tab', { name: 'Overview', exact: true }).press('Enter');
  await page.locator('.pin-btn').first().press('Enter');
  await page.getByRole('button', { name: 'Clear all', exact: true }).press('Enter');
  await expect(page.locator('.pinned-drawer')).toBeHidden();
  await expect(page.locator('.family-tabs [aria-selected="true"]')).toBeFocused();
});

test('the stack picker keeps keyboard position and separates compact examples from deployment status', async ({ page }) => {
  const need = page.getByRole('radiogroup', { name: 'What do you need?' });
  const priority = page.getByRole('radiogroup', { name: 'What matters most?' });
  const result = page.locator('#rec-result');
  const onlyKem = need.getByRole('radio', { name: /^KEM only/ });
  const compact = priority.getByRole('radio', { name: /^Compact output/ });

  await need.getByRole('radio', { checked: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(onlyKem).toBeFocused();
  await expect(onlyKem).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Tab');
  await expect(priority.getByRole('radio', { checked: true })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(compact).toBeFocused();
  await expect(compact).toHaveAttribute('aria-checked', 'true');
  await expect(result.locator('.rec-line-value').first()).toHaveText('ML-KEM-768 (Kyber)');
  await expect(result).toContainText('1,088-byte ciphertext');
  await expect(result).toContainText('BSI advises against using it in new developments');

  await page.keyboard.press('Shift+Tab');
  await expect(onlyKem).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(need.getByRole('radio', { name: /^Signature only/ })).toBeFocused();
  await expect(result).toContainText('FIPS 206 is still in development');
  await page.keyboard.press('ArrowRight');
  await expect(need.getByRole('radio', { name: /^Both/ })).toBeFocused();

  await page.locator('#family-tab-code').click();
  await expect(page.locator('[data-scheme="Classic McEliece 348864"]')).toContainText('ISO/IEC 18033-2 Amendment 2');
});

test('the stack picker distinguishes the selected SLH-DSA parameter set from the family', async ({ page }) => {
  const picker = page.locator('#section-recommend');
  const need = picker.getByRole('radiogroup', { name: 'What do you need?' });
  const priority = picker.getByRole('radiogroup', { name: 'What matters most?' });
  const result = picker.locator('#rec-result');

  await expect(need.getByRole('radio', { name: /^KEM only/ })).toContainText('Just key establishment');

  for (const role of [/^Both/, /^Signature only/]) {
    await need.getByRole('radio', { name: role }).click();
    for (const preference of [/^Algorithmic diversity/, /^Compact public key/]) {
      const option = priority.getByRole('radio', { name: preference });
      await option.press('Space');
      await expect(option).toBeFocused();
      await expect(result).toContainText('SLH-DSA-128f (SPHINCS+)');
      await expect(result.locator('.rec-caveat')).toContainText('17,088-byte signatures');
      await expect(result.locator('.rec-caveat')).toContainText('128s uses the same 32-byte public-key size and 7,856-byte signatures');
    }
  }
});

test('the stack picker moves keyboard focus into the calculator with the chosen components', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const picker = page.locator('#section-recommend');
  const calculator = page.locator('#section-handshake');
  await picker.getByRole('button', { name: /Try this combo in the calculator/ }).press('Enter');
  await expect(calculator.getByRole('radio', { name: /ML-KEM-768/, checked: true })).toBeVisible();
  await expect(calculator.getByRole('radio', { name: /ML-DSA-65/, checked: true })).toBeVisible();
  await expect(calculator.getByRole('checkbox', { name: /Hybrid hedge/ })).toBeChecked();
  // FIPS 203 Table 3, FIPS 204 Table 2, two signatures, and the 256-byte raw classical model.
  await expect(calculator.locator('.hs-row--pqc .hs-total')).toHaveAttribute('title', 'Exact sum: 11,098 B');
  await expect(calculator.getByRole('heading', { name: 'Handshake Bytes' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(calculator.getByText('How the segments break down', { exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(calculator.getByRole('button', { name: 'NIST primaries' })).toBeFocused();
  const scan = await new AxeBuilder({ page }).include('#section-handshake')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(scan.violations).toEqual([]);
});

test('Prange sliders expose the exact inputs used by the calculation', async ({ page }) => {
  const n = page.locator('#isd-n');
  const k = page.locator('#isd-k');
  const t = page.locator('#isd-t');
  const bits = page.locator('.isd-bits');
  const status = page.locator('.isd-adjustment');

  await page.locator('[data-isd-preset="mc-348864"]').click();
  await expect(n).toHaveValue('3488');
  await expect(k).toHaveValue('2720');
  await expect(t).toHaveValue('64');
  await expect(bits).toHaveText('142.8');

  await n.press('Home');
  await expect(n).toBeFocused();
  await expect(n).toHaveAccessibleName('Code length n');
  await expect(k).toHaveAccessibleName('Dimension k');
  await expect(t).toHaveAccessibleName('Errors t');
  await expect(status).toHaveAttribute('role', 'status');
  await expect(status).toContainText('Dimension k lowered to 499 so k is less than n.');
  await expect(status).toContainText('Errors t lowered to 1 to stay within n − k.');
  await expect(n).toHaveValue('500');
  await expect(k).toHaveValue('499');
  await expect(t).toHaveValue('1');
  await expect(page.locator('.isd-n-val')).toHaveText('500');
  await expect(page.locator('.isd-k-val')).toHaveText('499');
  await expect(page.locator('.isd-t-val')).toHaveText('1');
  await expect(bits).toHaveText(Math.log2(500).toFixed(1));
  const audit = await new AxeBuilder({ page }).include('.isd-controls').include('.isd-adjustment')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(audit.violations).toEqual([]);
  await page.locator('[data-isd-preset="mc-348864"]').press('Enter');
  await expect(status).toBeEmpty();
});


test('Prange displays probabilities near one without rounding them to certainty', async ({ page }) => {
  await page.getByRole('slider', { name: 'Code length n' }).press('End');
  await page.getByRole('slider', { name: 'Dimension k' }).press('Home');
  await page.getByRole('slider', { name: 'Errors t' }).press('Home');

  // With one error, exactly n − k of its n possible positions avoid the information set.
  await expect(page.locator('.isd-prob')).toHaveText('≈ 97.56%');
  await expect(page.locator('.isd-trials')).toHaveText('≈ 1.025');
  await expect(page.locator('.isd-bits')).toHaveText('0.036');
  await expect(page.locator('.isd-qbits')).toHaveText('≈ 0.018 (queries ≈ 2^0.018)');
  await expect(page.locator('.isd-cat')).toHaveText('Category not assessed by this trial-count model');
});

test('the stack picker and takeaway distinguish status from family security', async ({ page }) => {
  const result = page.locator('#rec-result');
  await page.getByRole('radio', { name: /Algorithmic diversity/ }).click();
  await expect(result).toContainText('HQC is still awaiting a published NIST standard');
  await expect(result).toContainText('SLH-DSA standard (FIPS 205)');
  await page.getByRole('radio', { name: /KEM only/ }).click();
  await expect(result).toContainText('Its NIST standard is still forthcoming');
  await expect(result).not.toContainText('SLH-DSA');
  const remember = page.locator('#section-remember');
  await expect(remember).toContainText('Two individual candidates were broken in 2022');
  await expect(remember).toContainText('Other multivariate and isogeny designs require their own security evaluation.');
});

test('harvest-now context identifies the affected key establishment', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const context = page.getByRole('tablist', { name: 'Post-quantum context' });
  await context.getByRole('tab', { name: 'Harvest now' }).press('Enter');
  const panel = page.getByRole('tabpanel', { name: 'Harvest now' });
  await expect(panel).toContainText('quantum-vulnerable key establishment');
  await expect(panel).toContainText('recorded public handshake');
  await expect(panel.getByRole('link', { name: 'NIST IR 8547' })).toBeVisible();
  await expect(panel).not.toContainText('Any data that must stay secret');
  const scan = await new AxeBuilder({ page }).include('#info-panel')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(scan.violations).toEqual([]);
});

test('Shor context identifies the affected assumptions', async ({ page }) => {
  await expect(page.locator('.cl-hero-why-text')).toContainText('such as ECDH and ECDSA');
  await expect(page.locator('.tl-event').filter({ hasText: 'Shor’s algorithm' }))
    .toContainText('finite-field or elliptic-curve discrete logarithms');
  const context = page.getByRole('tablist', { name: 'Post-quantum context' });
  await context.getByRole('tab', { name: 'Harvest now' }).press('Enter');
  await context.getByRole('tab', { name: 'Shor' }).press('Enter');
  const panel = page.getByRole('tabpanel', { name: 'Shor' });
  await expect(panel).toContainText('factoring threatens RSA');
  await expect(panel).toContainText('Isogeny-based schemes also use elliptic curves. They rely on different problems');
  await expect(panel.getByRole('link', { name: 'NIST IR 8547' })).toBeVisible();
  await expect(page.locator('.glossary-item').filter({ hasText: 'Shor’s algorithm' }))
    .toContainText('finite-field or elliptic-curve discrete logarithms');
});

test('the keyboard handshake breakdown exposes exact current component sizes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 790 });
  const calc = page.locator('#section-handshake');
  await calc.getByText('How the segments break down', { exact: true }).press('Enter');
  await expect(calc).toContainText('the selected signature scheme supplies the sizes of all certificate public keys, all certificate signatures and the transcript signature');
  await expect(calc).toContainText('The two roles can use different signature algorithms.');
  await expect(calc.getByRole('link', { name: 'RFC 9846 §4.5.2, CertificateVerify' }))
    .toHaveAttribute('href', 'https://www.rfc-editor.org/rfc/rfc9846.html#section-4.5.2');
  const table = calc.getByRole('table', { name: 'Current component sizes in bytes' });
  const row = (label: string) => table.getByRole('row').filter({
    has: page.getByRole('rowheader', { name: label, exact: true }),
  });
  await expect(row('Client key share').getByRole('cell')).toHaveText(['1,184', '32']);
  await expect(row('Server key share').getByRole('cell')).toHaveText(['1,088', '32']);
  await expect(row('Leaf certificate public key').getByRole('cell')).toHaveText(['1,952', '64']);
  await expect(row('Total').getByRole('cell')).toHaveText(['10,842', '256']);
  await expect(calc.getByRole('status')).toContainText('10,842 B');

  const depth = calc.getByRole('radiogroup', { name: 'Cert chain depth' });
  await depth.getByRole('radio', { name: '0' }).press('ArrowRight');
  await expect(row('Intermediate certificate 1').getByRole('cell')).toHaveText(['5,261', '128']);
  await expect(row('Total').getByRole('cell')).toHaveText(['16,103', '384']);
  await calc.getByRole('checkbox', { name: /Hybrid hedge/ }).press('Space');
  await expect(row('Added classical components').getByRole('cell')).toHaveText(['384', '0']);
  await expect(row('Total').getByRole('cell')).toHaveText(['16,487', '384']);
  await expect(calc.getByRole('status')).toContainText('16,487 B');
  await expect(calc.getByRole('status')).toContainText('TLS negotiates its authentication algorithms separately.');
  await expect(calc.getByRole('link', { name: 'X25519MLKEM768' })).toHaveAttribute('href',
    'https://www.rfc-editor.org/rfc/rfc10024.html#section-4');
  const tableFits = await table.evaluate((element) => element.getBoundingClientRect().right <= window.innerWidth);
  expect(tableFits).toBe(true);
  const scan = await new AxeBuilder({ page }).include('#section-handshake')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(scan.violations).toEqual([]);
});

test('shipping history distinguishes draft hybrid Kyber from standardized ML-KEM', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  const shipping = page.locator('#section-impl');
  await expect(shipping.getByRole('link', { name: 'X25519MLKEM768 for TLS on August 27, 2024' }))
    .toHaveAttribute('href', /7fb4d3da5082225c7180267e9daad291887ce982$/);
  await expect(shipping.getByRole('link', { name: 'Chrome 131' })).toBeVisible();
  await expect(shipping).toContainText('earlier experimental X25519 and draft Kyber hybrid');
  const scan = await new AxeBuilder({ page }).include('#section-impl')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(scan.violations).toEqual([]);
});

test('hash search costs and SLH-DSA parameter sizes have distinct scopes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#family-tab-hash').click();
  await page.getByRole('tab', { name: 'Math', exact: true }).click();
  const math = page.getByRole('tabpanel', { name: 'Math', exact: true }).locator('.math-block');
  await expect(math).toBeVisible();
  await expect(math).toContainText('ideal b-bit hash output');
  await expect(math).toContainText('Signature security depends on the construction');
  await expect(math).toContainText('SLH-DSA-128f in NIST Category 1 with n = 16 bytes and a separate 34-byte message digest');
  const scan = await new AxeBuilder({ page }).include('.math-block')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(scan.violations).toEqual([]);
});
