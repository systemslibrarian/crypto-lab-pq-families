import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/*
 * Falcon Punch research note. Expected strings come from the source:
 * https://eprint.iacr.org/2026/3095 (received 2026-11-28; Billaud, Viandon,
 * Cler) — EM fault injection, STM32F446, pqm4 FN-DSA, invalid signatures
 * accepted, same pattern in other FN-DSA implementations, countermeasure;
 * §5.1 threat model — physical access.
 */
const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..');
const STANDARDIZED = /(FN-DSA|Falcon|ML-DSA|ML-KEM|AES|X25519|P-256|P-384)/;
const NEGATED = /\bnot (?:a |an )?(?:mathematical |general )?(?:break|broken)\b/gi;

function breakWordingNearPrimitive(text: string): string[] {
  const cleaned = text.replace(NEGATED, 'NEGATED');
  const hits: string[] = [];
  for (const m of cleaned.matchAll(/\b(broken|break|breaks|insecure)\b/gi)) {
    const window = cleaned.slice(Math.max(0, m.index! - 80), m.index! + 80);
    if (STANDARDIZED.test(window)) hits.push(window);
  }
  return hits;
}
const normalise = (s: string) => s.replace(/\s+/g, ' ').trim();

async function punchText(page: Page) {
  await page.goto('./#family=lattice');
  const item = page.locator('.attack-item', { hasText: 'ePrint 2026/3095' });
  await expect(item).toHaveCount(1);
  return normalise(String(await item.evaluate((el) => el.textContent)));
}

test('(a) attack entry and reference cite ePrint 2026/3095 with the official link', async ({ page }) => {
  const t = await punchText(page);
  expect(t).toContain('ePrint 2026/3095');
  expect(t).toContain('Billaud, Viandon and Cler');
  const ref = page.locator('.ref-item', { hasText: 'Falcon Punch' });
  await expect(ref).toHaveCount(1);
  await expect(ref.locator('a')).toHaveAttribute('href', 'https://eprint.iacr.org/2026/3095');
});

test('(b) carries the date and classification', async ({ page }) => {
  const t = await punchText(page);
  expect(t).toContain('November 28');
  expect(t).toContain('preprint, demonstrated under a physical fault model');
});

test('(c) states the verification-side, physical-access scope', async ({ page }) => {
  const t = await punchText(page);
  for (const s of ['signature verification', 'STM32F446', 'pqm4', 'invalid signatures accepted', 'other FN-DSA implementations', 'countermeasure', 'distinct from the signing-side', 'physical access', 'not a mathematical break of FN-DSA', 'does not reproduce']) {
    expect(t).toContain(s);
  }
});

test('(d) no break/insecure wording next to a standardized primitive', async ({ page }) => {
  expect(breakWordingNearPrimitive(await punchText(page))).toEqual([]);
});

test('(e) lab outputs are unchanged apart from the new entry', async ({ page }) => {
  const baseline = JSON.parse(readFileSync(join(here, 'claims-baseline.json'), 'utf8'));
  await page.goto('./#family=lattice');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(800);
  const visible = String(await page.evaluate(`document.querySelectorAll('.attack-item, .ref-item').forEach((li) => { if (li.textContent.includes('2026/3095')) li.remove(); }), document.body.innerText`));
  const all = String(await page.evaluate(`document.body.textContent`));
  const sha = (s: string) => createHash('sha256').update(normalise(s)).digest('hex');
  expect(sha(visible)).toBe(baseline.sha256);
  expect(sha(all)).toBe(baseline.textContentSha256);
});

test('(f) README carries the same citation', () => {
  const readme = readFileSync(join(repoRoot, 'README.md'), 'utf8');
  const line = readme.split('\n').find((l) => l.includes('ePrint 2026/3095'))!;
  expect(line).toContain('](https://eprint.iacr.org/2026/3095)');
  expect(line).toContain('preprint · demonstrated under a physical fault model');
  expect(line).toContain('physical access');
  expect(breakWordingNearPrimitive(line)).toEqual([]);
  expect(readme).not.toMatch(/opencryptology\.org|utm_/);
});
