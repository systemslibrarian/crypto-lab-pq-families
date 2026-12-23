import { renderQuantumResources } from './quantum-resources.ts';
import { renderProofWrapper } from './proof-wrapper.ts';
// ui.ts — builds and mounts the Post-Quantum Families interactive overview.
import {
	CLASSICAL_BASELINE,
	FAMILIES,
	GLOSSARY,
	HYBRID_OVERHEAD,
	MATURITY_LABEL,
	SECURITY_CATEGORIES,
	TIMELINE,
	TIMELINE_KIND_LABEL,
	formatBytes,
	type Family,
	type Scheme,
	type SecurityCategory,
	type TimelineKind,
} from './data.ts';
import {
	absorbSignature,
	bitAt,
	basisReductionLimit,
	determinant as latDeterminant,
	dot as latDot,
	differingBits,
	digestCoveredBy,
	digestMessage,
	emptyLeak,
	forgeFromLeak,
	forgeWorkBits,
	lagrangeGaussStepDetailed,
	lagrangeGaussTrace,
	lamportKeygen,
	lamportSign,
	lamportVerify,
	leakStats,
	log2Binom,
	norm as vecNorm,
	orthogonalityDefect,
	shortestVector as latShortestVector,
	type LamportKeypair,
	type LamportSignature,
	type LeakedKey,
	type Vec2,
} from './crypto.ts';

// URL hash routing — `#family=<id>&pins=<comma-list>` lets you deep-link
// to a specific family, persist pinned schemes, share the view, and survive
// a page refresh. We read/write the shared URLSearchParams so the two keys
// don't clobber each other.
function readHashParams(): URLSearchParams {
	const fragment = window.location.hash.replace(/^#/, '');
	// Preserve a direct section link when the family router writes its default.
	if (/^section-[a-z-]+$/.test(fragment)) return new URLSearchParams({ section: fragment });
	return new URLSearchParams(fragment);
}

function writeHashParams(params: URLSearchParams): void {
	const str = params.toString();
	const next = str ? `#${str}` : window.location.pathname + window.location.search;
	if (window.location.hash !== '#' + str && window.location.hash !== next) {
		history.replaceState(null, '', next);
	}
}

function readHashFamily(): string | undefined {
	const id = readHashParams().get('family');
	if (!id) return undefined;
	return FAMILIES.some((f) => f.id === id) ? id : undefined;
}

function writeHashFamily(id: string): void {
	const p = readHashParams();
	p.set('family', id);
	writeHashParams(p);
}

// --- Shared pinned-schemes state ----------------------------------------
// Pinned scheme names are the cross-section "selection" state. Every widget
// that cares (scheme cards' pin button, the pinned drawer, the size chart,
// the head-to-head table) reads through getPins() and listens for the
// 'pq-pins-changed' custom event so they stay in sync without coupling
// directly to each other.
const PIN_EVENT = 'pq-pins-changed';

/**
 * Resolve a raw `pins` parameter to catalog scheme names.
 *
 * The returned strings come from FAMILIES, never from the URL, so every
 * rendering caller interpolates a value this app defines. CodeQL reported the
 * drawer's `${name}` as js/xss (src/ui.ts) when it was URL-supplied; it cannot
 * see that the drawer's own `findSchemeByName(name)` check already filtered
 * unknown names, which is why that path was not injectable and why a browser
 * test cannot tell the two implementations apart. This function is exported so
 * the change HAS a guard: `src/ui.pins.test.ts` asserts the resolved set holds
 * catalog strings and drops everything else.
 */
export function resolvePins(raw: string): Set<string> {
	const requested = new Set(raw.split(','));
	return new Set(FAMILIES.flatMap((family) => family.schemes)
		.filter((scheme) => requested.has(scheme.name)).map((scheme) => scheme.name));
}

function getPins(): Set<string> {
	return resolvePins(readHashParams().get('pins') ?? '');
}

function setPins(pins: Set<string>): void {
	const p = readHashParams();
	if (pins.size > 0) p.set('pins', Array.from(pins).join(','));
	else p.delete('pins');
	writeHashParams(p);
	window.dispatchEvent(new CustomEvent(PIN_EVENT, { detail: { pins } }));
}

function togglePin(name: string): void {
	const pins = getPins();
	if (pins.has(name)) pins.delete(name);
	else pins.add(name);
	setPins(pins);
}

function findSchemeByName(name: string): { family: Family; scheme: Scheme } | undefined {
	for (const f of FAMILIES) {
		const s = f.schemes.find((x) => x.name === name);
		if (s) return { family: f, scheme: s };
	}
	return undefined;
}

function el<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	className?: string,
	html?: string,
): HTMLElementTagNameMap[K] {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (html !== undefined) node.innerHTML = html;
	return node;
}

// Wire a set of role="tab" buttons into a WAI-ARIA tablist: roving tabindex,
// aria-selected on the active tab, and Left/Right/Home/End keyboard navigation.
// Returns a `select(index)` callback so callers can drive the active tab
// from URL state, keyboard shortcuts, or programmatic navigation.
function wireTablist(
	tabs: HTMLButtonElement[],
	activate: (tab: HTMLButtonElement) => void,
	initialIndex = 0,
): (index: number) => void {
	function select(tab: HTMLButtonElement): void {
		tabs.forEach((t) => {
			const isActive = t === tab;
			t.classList.toggle('is-active', isActive);
			t.setAttribute('aria-selected', String(isActive));
			t.tabIndex = isActive ? 0 : -1;
		});
		activate(tab);
	}

	tabs.forEach((tab, i) => {
		tab.setAttribute('aria-selected', 'false');
		tab.tabIndex = -1;
		tab.addEventListener('click', () => select(tab));
		tab.addEventListener('keydown', (e: KeyboardEvent) => {
			const last = tabs.length - 1;
			let next = -1;
			if (e.key === 'ArrowRight') next = i === last ? 0 : i + 1;
			else if (e.key === 'ArrowLeft') next = i === 0 ? last : i - 1;
			else if (e.key === 'Home') next = 0;
			else if (e.key === 'End') next = last;
			if (next === -1) return;
			e.preventDefault();
			select(tabs[next]);
			tabs[next].focus();
		});
	});

	const start = Math.max(0, Math.min(initialIndex, tabs.length - 1));
	if (tabs.length) select(tabs[start]);

	return (index: number) => {
		const clamped = Math.max(0, Math.min(index, tabs.length - 1));
		select(tabs[clamped]);
	};
}

function wireRadioKeys(root: HTMLElement): void {
	root.addEventListener('keydown', (e) => {
		const radio = (e.target as HTMLElement).closest<HTMLButtonElement>('[role="radio"]');
		const group = radio?.closest<HTMLElement>('[role="radiogroup"]');
		if (!radio || !group) return;
		const radios = Array.from(group.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
		const current = radios.indexOf(radio);
		let next = -1;
		if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (current + 1) % radios.length;
		else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (current - 1 + radios.length) % radios.length;
		else if (e.key === 'Home') next = 0;
		else if (e.key === 'End') next = radios.length - 1;
		if (next < 0) return;
		e.preventDefault();
		radios[next].click();
	});
}

function maturityChip(m: Family['maturity'], brokenYear?: number): string {
	const tone =
		m === 'broken'
			? 'scenario-status--invalid'
			: m === 'research'
				? 'scenario-status--pending'
				: 'scenario-status--valid';
	const label =
		m === 'broken' && brokenYear ? `${MATURITY_LABEL[m]} · ${brokenYear}` : MATURITY_LABEL[m];
	return `<span class="maturity-chip ${tone}">${label}</span>`;
}

function securityChip(cat?: SecurityCategory): string {
	if (!cat) return '';
	const equiv =
		cat === 1
			? 'AES-128'
			: cat === 2
				? '256-bit hash collision'
				: cat === 3
					? 'AES-192'
					: cat === 4
						? '384-bit hash collision'
						: 'AES-256';
	return `<span class="sec-chip" title="NIST Category ${cat} — benchmark: ${equiv}">Cat ${cat} · ${equiv}</span>`;
}

function renderHero(): HTMLElement {
	const hero = el('header', 'cl-hero');
	hero.innerHTML = `
    <div class="cl-hero-main">
      <h1 class="cl-hero-title">PQ Families</h1>
      <p class="cl-hero-sub">Lattice \u00b7 Code \u00b7 Hash \u00b7 Multivariate \u00b7 Isogeny \u00b7 NIST PQC</p>
      <p class="cl-hero-desc">Compare the five post-quantum families side by side \u2014 their hard problems, key and signature sizes, NIST status, and the tradeoffs that decided which won standardisation.</p>
      <div class="hero-actions">
        <button id="copy-link" class="copy-link" type="button" aria-label="Copy link to this view" aria-describedby="copy-link-scope">Copy link</button>
        <button id="theme-toggle" class="theme-toggle" type="button" aria-label="Switch theme">\u{1F319}</button>
      </div>
      <p class="section-footnote" id="copy-link-scope">Links keep your selected family and pinned schemes. Handshake calculator settings start fresh.</p>
      <span id="copy-link-status" class="copy-link-status" role="status" aria-atomic="true"></span>
    </div>
    <aside class="cl-hero-why" aria-label="Why it matters">
      <span class="cl-hero-why-label">WHY IT MATTERS</span>
      <p class="cl-hero-why-text">Quantum computers already exist. Fault tolerance controls errors. Q-Day also requires enough capacity and speed to break a deployed public-key system at real key sizes. Shor\u2019s algorithm threatens RSA and elliptic-curve schemes such as ECDH and ECDSA on such a machine. NIST hedges with several post-quantum approaches. Rainbow and SIKE were broken, while other schemes in their families remain under study.</p>
    </aside>
  `;
	return hero;
}

// --- Section 1: family explorer -------------------------------------------
function renderExplorer(): HTMLElement {
	const section = el('section', 'lab-section');
	section.setAttribute('aria-labelledby', 'playground-heading');

	section.innerHTML = `
    <div class="section-heading-row">
      <div>
        <p class="section-kicker">Explore</p>
        <h2 id="playground-heading">The Five Families</h2>
        <p class="section-footnote">Select a family to see its hard problem, tradeoffs, and representative schemes. Family badges summarize progress in NIST’s post-quantum program. Individual scheme cards give their own status, including standards from other bodies. <span class="kbd-tip">Tip: press <kbd>1</kbd>\u2013<kbd>5</kbd> to jump between families.</span></p>
      </div>
    </div>
    <div class="family-tabs" role="tablist" aria-label="PQC families"></div>
    <div class="family-detail" id="family-detail" role="tabpanel" tabindex="0" aria-live="polite"></div>
    <div class="warning-banner" id="broken-banner" role="status" aria-live="polite" hidden>
      <span aria-hidden="true">\u26A0\uFE0F</span>
      <span id="broken-banner-text"></span>
    </div>
  `;

	const tabs = section.querySelector('.family-tabs') as HTMLElement;
	const detail = section.querySelector('.family-detail') as HTMLElement;
	const banner = section.querySelector('#broken-banner') as HTMLElement;
	const bannerText = section.querySelector('#broken-banner-text') as HTMLElement;

	function updatePinCards(): void {
		const pins = getPins();
		for (const button of detail.querySelectorAll<HTMLButtonElement>('[data-pin]')) {
			const pinned = pins.has(button.dataset.pin!);
			button.setAttribute('aria-pressed', String(pinned));
			button.classList.toggle('is-pinned', pinned);
			button.closest('.panel-card--scheme')?.classList.toggle('panel-card--pinned', pinned);
			button.firstElementChild!.textContent = pinned ? '📍' : '📌';
		}
	}

	function paint(family: Family): void {
		const schemeCards = family.schemes
			.map((s: Scheme) => {
				return `
        <div class="panel-card panel-card--scheme" data-scheme="${s.name}">
          <div class="panel-header">
            <h3>${s.name}</h3>
            <div class="chip-row">${maturityChip(s.maturity, s.brokenYear)}${securityChip(s.securityCategory)}</div>
          </div>
          <p class="panel-copy"><strong>${s.standard}</strong> \u00b7 ${s.kind}</p>
          <div class="math-summary-grid math-summary-grid--three">
            <div><p class="hero-metric-label">Public key</p><p class="mono-inline">${formatBytes(s.pubKey)}</p>${s.pubKeyNote ? `<p class="panel-bench">${s.pubKeyNote}</p>` : ''}</div>
            <div><p class="hero-metric-label">Secret key</p><p class="mono-inline">${formatBytes(s.secretKey)}</p></div>
            <div><p class="hero-metric-label">${s.outputLabel}</p><p class="mono-inline">${formatBytes(s.output)}</p>${s.outputNote ? `<p class="panel-bench">${s.outputNote}</p>` : ''}</div>
          </div>
          ${s.performance ? `<p class="panel-copy panel-perf"><strong>Performance:</strong> ${s.performance}</p>` : ''}
          ${s.cyclesNote ? `<p class="panel-bench"><span class="panel-bench-label">Cycles:</span> ${s.cyclesNote}</p>` : ''}
          <p class="panel-copy">${s.note}</p>
          ${s.name === 'SQIsign' ? `<p class="panel-copy"><strong>Non-standard research format:</strong> Dustin Ray (Anchorage Digital), <a href="https://github.com/anchorageoss/sqisign-rs/blob/7a4a01bb8108f4d0c0726112cc7d3eaef8053439/paper-dim4/main_standalone.pdf">Dimension-4 SQIsign at Round-3 Parameters: Sizes and Costs of the Compact Format</a> (IACR ePrint 2026/2221, September 2026), reports a 142-byte level-I signature versus 200 bytes in the specification, with an 84-byte public key. The format uses SQIsignHD’s dimension-4 response at the round-3 primes, which replaced the round-2 primes in September 2026 after attacks by Wesolowski and others. In the same code, verification took 120.3 megacycles versus 12.2 for dimension 2 (9.9 times as many). This preprint describes a format outside the NIST submission.</p>` : ''}
          <button type="button" class="pin-btn" data-pin="${s.name}" aria-label="Pin to compare ${s.name}">
            <span aria-hidden="true"></span>
            <span>Pin to compare</span>
          </button>
        </div>`;
			})
			.join('');

		const attacksHtml = family.attacks
			.map(
				(a) => `
        <li class="attack-item">
          <span class="attack-year mono-inline">${a.year}</span>
          <div class="attack-body">
            <p class="attack-name">${a.name}${a.venue ? ` <span class="attack-venue">\u2014 ${a.venue}</span>` : ''}</p>
            <p class="panel-copy attack-summary">${a.summary}</p>
          </div>
        </li>`,
			)
			.join('');

		const refsHtml = family.references
			.map((r) => {
				const venue = r.venue ? `<span class="ref-venue">${r.venue}</span>` : '';
				const title = r.url
					? `<a href="${r.url}" target="_blank" rel="noopener noreferrer">${r.title}</a>`
					: r.title;
				return `<li class="ref-item"><span class="ref-cite">${r.authors} \u00b7 ${r.year}</span><span class="ref-title">${title}</span>${venue}</li>`;
			})
			.join('');

		// Progressive disclosure: Overview is the default. Math / Attacks / Sources
		// each sit behind one sub-tab click, so first impression is summary +
		// schemes rather than a 1500-line wall.
		const overviewHtml = `
      <div class="family-headline">
        <div>
          <h3 class="family-name">${family.name} ${maturityChip(family.maturity)}</h3>
          <p class="panel-copy"><strong>Hard problem:</strong> ${family.hardProblem}</p>
          <p class="panel-copy">${family.basis}</p>
        </div>
        <div class="confidence-meter">
          <p class="hero-metric-label">Standardisation confidence</p>
          <div class="confidence-track"><div class="confidence-fill" style="width:0%"></div></div>
          <p class="mono-inline confidence-value">${family.confidence}/100</p>
          <details class="confidence-note">
            <summary>What is this score?</summary>
            <p>Heuristic blend of NIST standardisation status, length of unbroken cryptanalysis history, and implementation maturity. Not a measured quantity \u2014 directional only.</p>
          </details>
        </div>
      </div>

      <p class="panel-copy family-summary">${family.summary}</p>

      <div class="reuse-grid">
        <div class="panel-card">
          <h3>Strengths</h3>
          <ul class="trait-list trait-list--good">${family.strengths.map((s) => `<li>${s}</li>`).join('')}</ul>
        </div>
        <div class="panel-card">
          <h3>Weaknesses</h3>
          <ul class="trait-list trait-list--bad">${family.weaknesses.map((s) => `<li>${s}</li>`).join('')}</ul>
        </div>
      </div>

      <p class="section-kicker" style="margin-top:22px">Representative schemes</p>
      <p class="trust-badge">\u24d8 Sizes shown are representative parameter sets, not deployment values. Confirm against the relevant FIPS / specification before production use.</p>
      <div class="playground-grid">${schemeCards}</div>
    `;

		const mathHtml = `
      <div class="math-card">
        <p class="section-kicker">The hard problem, formally</p>
        <pre class="math-block">${family.mathProblem}</pre>
        ${family.reductionNote ? `<p class="panel-copy"><strong>Reduces from:</strong> ${family.reductionNote}</p>` : ''}
      </div>
    `;

		const attacksHtmlPanel = `
      <div class="panel-card">
        <h3>Notable cryptanalysis</h3>
        <p class="panel-copy">Dates are the year of the first peer-reviewed publication venue \u2014 not the ePrint/arXiv year and not the year a result was first announced. Where those differ (they often do by one to three years) the entry says so. Implementation-flaw disclosures with no venue are dated by disclosure and labelled. Research revisions are identified by their revision date.</p>
        <ol class="attack-list">${attacksHtml}</ol>
      </div>
    `;

		const refsHtmlPanel = `
      <div class="panel-card">
        <h3>Further reading</h3>
        <ul class="ref-list">${refsHtml}</ul>
      </div>
    `;

		const subviewId = (view: string): string => `family-${family.id}-${view}`;
		detail.innerHTML = `
      <div class="subview-tabs" role="tablist" aria-label="Family detail view">
        <button type="button" role="tab" id="${subviewId('overview')}-tab" aria-controls="${subviewId('overview')}-panel" class="subview-tab" data-view="overview">Overview</button>
        <button type="button" role="tab" id="${subviewId('math')}-tab" aria-controls="${subviewId('math')}-panel" class="subview-tab" data-view="math">Math</button>
        <button type="button" role="tab" id="${subviewId('attacks')}-tab" aria-controls="${subviewId('attacks')}-panel" class="subview-tab" data-view="attacks">Attacks</button>
        <button type="button" role="tab" id="${subviewId('sources')}-tab" aria-controls="${subviewId('sources')}-panel" class="subview-tab" data-view="sources">Sources</button>
      </div>
      <div class="subview-panel" id="${subviewId('overview')}-panel" role="tabpanel" tabindex="0" aria-labelledby="${subviewId('overview')}-tab" data-pane="overview">${overviewHtml}</div>
      <div class="subview-panel" id="${subviewId('math')}-panel" role="tabpanel" tabindex="0" aria-labelledby="${subviewId('math')}-tab" data-pane="math" hidden>${mathHtml}</div>
      <div class="subview-panel" id="${subviewId('attacks')}-panel" role="tabpanel" tabindex="0" aria-labelledby="${subviewId('attacks')}-tab" data-pane="attacks" hidden>${attacksHtmlPanel}</div>
      <div class="subview-panel" id="${subviewId('sources')}-panel" role="tabpanel" tabindex="0" aria-labelledby="${subviewId('sources')}-tab" data-pane="sources" hidden>${refsHtmlPanel}</div>
    `;

		updatePinCards();

		// Wire sub-tab switching (delegated since detail is rebuilt each family
		// switch, so adding once at outer scope wouldn't work).
		const subTabs = Array.from(detail.querySelectorAll<HTMLButtonElement>('.subview-tab'));
		const subPanels = Array.from(detail.querySelectorAll<HTMLElement>('.subview-panel'));
		wireTablist(subTabs, (tab) => {
			const view = tab.dataset.view!;
			subPanels.forEach((panel) => {
				panel.hidden = panel.dataset.pane !== view;
			});
		});

		// animate confidence bar
		requestAnimationFrame(() => {
			const fill = detail.querySelector('.confidence-fill') as HTMLElement;
			if (fill) fill.style.width = `${family.confidence}%`;
		});

		const brokenSchemes = family.schemes.filter((s) => s.maturity === 'broken');
		if (brokenSchemes.length > 0) {
			banner.hidden = false;
			bannerText.textContent = `${brokenSchemes.map((s) => s.name).join(' and ')} ${brokenSchemes.length === 1 ? 'was' : 'were'} broken in practice. ${family.name} research continues; do not deploy the broken scheme${brokenSchemes.length === 1 ? '' : 's'}.`;
		} else {
			banner.hidden = true;
		}
	}

	const tabButtons = FAMILIES.map((family, i) => {
		const btn = el('button', 'tab-button', `<span class="tab-index">${i + 1}</span>${family.name}`);
		btn.type = 'button';
		btn.id = `family-tab-${family.id}`;
		btn.setAttribute('role', 'tab');
		btn.setAttribute('aria-controls', 'family-detail');
		btn.setAttribute('aria-keyshortcuts', String(i + 1));
		btn.dataset.id = family.id;
		tabs.appendChild(btn);
		return btn;
	});

	const initialId = readHashFamily();
	const initialIndex = initialId ? FAMILIES.findIndex((f) => f.id === initialId) : 0;

	const selectByIndex = wireTablist(
		tabButtons,
		(btn) => {
			const family = FAMILIES.find((f) => f.id === btn.dataset.id)!;
			detail.setAttribute('aria-labelledby', btn.id);
			paint(family);
			writeHashFamily(family.id);
		},
		Math.max(0, initialIndex),
	);

	// Number-key shortcuts (1–5) to jump between families — only when no
	// editable element is focused, so we don't fight inputs in other sections.
	document.addEventListener('keydown', (e) => {
		if (e.altKey || e.ctrlKey || e.metaKey) return;
		const target = e.target as HTMLElement | null;
		if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.isContentEditable))
			return;
		const n = Number(e.key);
		if (!Number.isInteger(n) || n < 1 || n > FAMILIES.length) return;
		e.preventDefault();
		selectByIndex(n - 1);
		tabButtons[n - 1].focus();
	});

	// React to back/forward when the hash changes (e.g. via shared link).
	window.addEventListener('hashchange', () => {
		const id = readHashFamily();
		if (!id) return;
		const idx = FAMILIES.findIndex((f) => f.id === id);
		if (idx >= 0) selectByIndex(idx);
	});

	// Update the existing controls so focus and the selected subview survive.
	detail.addEventListener('click', (e) => {
		const button = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-pin]');
		if (button) togglePin(button.dataset.pin!);
	});
	window.addEventListener(PIN_EVENT, updatePinCards);

	return section;
}

// --- Section 2: size comparison with metric toggle ------------------------
type SizeMetric = 'pubKey' | 'secretKey' | 'output';

const METRIC_LABEL: Record<SizeMetric, string> = {
	pubKey: 'Public key',
	secretKey: 'Secret key',
	output: 'Ciphertext / Signature',
};

function renderSizeChart(): HTMLElement {
	const section = el('section', 'lab-section');

	const rows = FAMILIES.flatMap((f) =>
		f.schemes.map((s) => ({ family: f.name, fid: f.id, ...s })),
	);

	section.innerHTML = `
    <div class="section-heading-row">
      <div>
        <p class="section-kicker">Compare</p>
        <h2>Sizes Across Families</h2>
        <p class="section-footnote">
          Bars use a <strong>log\u2082 scale</strong> \u2014 a linear axis would crush every scheme
          except Classic McEliece into a sliver. Switch the metric to see how each
          family stacks up on different axes. An uncompressed P-256 point is 65 bytes.
          An RSA-3072 modulus alone is 384 bytes. Whole public-key encodings can include other fields.
        </p>
        <p class="trust-badge">\u24d8 Representative parameter sets \u2014 not deployment values. Confirm against the relevant FIPS / specification before production use.</p>
      </div>
      <div class="metric-toggle" role="tablist" aria-label="Size metric"></div>
    </div>
    <div class="size-chart" id="size-chart-panel" role="tabpanel" tabindex="0"></div>
  `;

	const toggleHost = section.querySelector('.metric-toggle') as HTMLElement;
	const chartHost = section.querySelector('.size-chart') as HTMLElement;
	const metricKeys: SizeMetric[] = ['pubKey', 'secretKey', 'output'];

	function paint(metric: SizeMetric): void {
		const values = rows.map((r) => Math.max(1, r[metric]));
		const logs = values.map((v) => Math.log2(v));
		const minLog = Math.min(...logs);
		const maxLog = Math.max(...logs);
		const span = maxLog - minLog || 1;

		const pins = getPins();
		chartHost.innerHTML = rows
			.map((r, i) => {
				const norm = (logs[i] - minLog) / span;
				const pct = 4 + norm * 96;
				const sublabel =
					metric === 'output' ? `${r.family} \u00b7 ${r.outputLabel}` : `${r.family} \u00b7 ${r.kind}`;
				const isPinned = pins.has(r.name);
				const encoding = metric === 'output' && r.outputNote ? ' · padded encoding'
					: metric === 'pubKey' && r.pubKeyNote ? ' · root and seed only' : '';
				return `
      <div class="size-row ${isPinned ? 'size-row--pinned' : ''}">
        <div class="size-label">
          <span class="size-name">${isPinned ? '<span aria-hidden="true" class="size-pin">\ud83d\udccd</span>' : ''}${r.name}</span>
          <span class="size-fam">${sublabel}${encoding}</span>
        </div>
        <div class="size-track">
          <div class="size-fill size-fill--${r.fid}" style="width:0%" data-target="${pct.toFixed(2)}"></div>
        </div>
        <span class="mono-inline size-value">${formatBytes(values[i])}</span>
      </div>`;
			})
			.join('');

		requestAnimationFrame(() => {
			chartHost.querySelectorAll<HTMLElement>('.size-fill').forEach((f, i) => {
				setTimeout(() => {
					f.style.width = `${f.dataset.target}%`;
				}, i * 35);
			});
		});
	}

	// Re-paint when pins change so the pin glyphs and accent rows stay accurate.
	let currentMetric: SizeMetric = 'pubKey';
	window.addEventListener(PIN_EVENT, () => paint(currentMetric));

	const toggleButtons = metricKeys.map((m) => {
		const btn = el('button', 'tab-button tab-button--sm', METRIC_LABEL[m]);
		btn.type = 'button';
		btn.id = `metric-tab-${m}`;
		btn.setAttribute('role', 'tab');
		btn.setAttribute('aria-controls', chartHost.id);
		btn.dataset.metric = m;
		toggleHost.appendChild(btn);
		return btn;
	});

	wireTablist(toggleButtons, (btn) => {
		currentMetric = btn.dataset.metric as SizeMetric;
		chartHost.setAttribute('aria-labelledby', btn.id);
		paint(currentMetric);
	});

	return section;
}

// --- Section: handshake calculator ----------------------------------------
type HsState = { kemName: string; sigName: string; hybrid: boolean; chainDepth: 0 | 1 | 2 };

const KEM_SCHEMES = FAMILIES.flatMap((f) =>
	f.schemes.filter((s) => s.kind === 'KEM').map((s) => ({ family: f, scheme: s })),
);
const SIG_SCHEMES = FAMILIES.flatMap((f) =>
	f.schemes.filter((s) => s.kind === 'Signature').map((s) => ({ family: f, scheme: s })),
);

// Where the break is actually demonstrated. This page can price a dead scheme's
// bytes, but it cannot run the cryptanalysis that killed it: a Rainbow key
// recovery or a Castryck–Decru run is not a browser-tab computation at real
// parameters. So a broken selection hands off to the sibling lab that does run
// the mathematics, instead of stopping at a warning banner. `attackName` is
// matched against the family's own attack list so the citation shown is the one
// this repo already carries, not a second copy that can drift from it.
const BREAK_LABS: Record<
	string,
	{ href: string; label: string; attackName: string; what: string }
> = {
	multivariate: {
		href: 'https://systemslibrarian.github.io/crypto-lab-multivariate/',
		label: 'crypto-lab-multivariate',
		attackName: 'Beullens: Rainbow key recovery',
		what: 'runs a real Unbalanced Oil-and-Vinegar signature over GF(256) in the browser — keygen, trapdoor inversion, verification — then walks the Beullens lineage that ended Rainbow: the intersection and rectangular MinRank attacks of Eurocrypt 2021, then the simple attack of Crypto 2022.',
	},
	isogeny: {
		href: 'https://systemslibrarian.github.io/crypto-lab-isogeny-gate/',
		label: 'crypto-lab-isogeny-gate',
		attackName: 'Castryck–Decru key recovery on SIDH/SIKE',
		what: 'runs a genuine commutative isogeny key exchange over GF(419) with exact BigInt arithmetic, and shows why the torsion-point images SIDH published are precisely what Castryck–Decru converted into key recovery, which took about an hour for the early SIKEp434 implementation.',
	},
};

// Raw cryptographic component lengths for the classical comparison:
//   client_key_share (kemPub) + server_key_share (kemOut)
// + server leaf cert pubkey + leaf cert signature
// + (chainDepth) × (intermediate cert pubkey + intermediate cert signature)
// + CertificateVerify (transcript signature)
//
// chainDepth must mirror what the PQC path accumulates, otherwise the
// classical-vs-PQC ratio gets distorted at depth > 0.
function classicalTotal(chainDepth = 0): number {
	const base =
		CLASSICAL_BASELINE.kemPub +
		CLASSICAL_BASELINE.kemOut +
		CLASSICAL_BASELINE.sigPub +
		2 * CLASSICAL_BASELINE.sigOut;
	const intermediates = chainDepth * (CLASSICAL_BASELINE.sigPub + CLASSICAL_BASELINE.sigOut);
	return base + intermediates;
}

function hybridTotal(chainDepth = 0): number {
	const base =
		HYBRID_OVERHEAD.kemPub +
		HYBRID_OVERHEAD.kemOut +
		HYBRID_OVERHEAD.sigPub +
		2 * HYBRID_OVERHEAD.sigOut;
	const intermediates = chainDepth * (HYBRID_OVERHEAD.sigPub + HYBRID_OVERHEAD.sigOut);
	return base + intermediates;
}

function renderHandshakeCalculator(): HTMLElement {
	const section = el('section', 'lab-section');

	section.innerHTML = `
    <div class="section-heading-row">
      <div>
        <p class="section-kicker">Try it</p>
        <h2 id="handshake-heading" tabindex="-1">Handshake Bytes</h2>
        <p class="section-footnote">
          Compare the raw key and signature sizes of your choices with an X25519 + ECDSA P-256 baseline. An encoded TLS handshake also carries certificates, extensions and framing.
        </p>
          <details class="inline-details"><summary>How the segments break down</summary>
            <p><em>Client key share</em> + <em>server key share</em> + <em>server cert public key</em> + <em>cert chain signature</em> + <em>transcript signature</em>. The chain-depth control adds intermediate certs (pk + sig each).</p>
            <p>For this estimate, the selected signature scheme supplies the sizes of all certificate public keys, all certificate signatures and the transcript signature. In TLS, an issuer signs each certificate in the chain. The endpoint signs the handshake transcript with the private key corresponding to its leaf certificate. The two roles can use different signature algorithms. See <a href="https://www.rfc-editor.org/rfc/rfc9846.html#section-4.5.2">RFC 9846 §4.5.2, CertificateVerify</a>.</p>
            <p>The classical model counts two 32-byte X25519 shares, a 64-byte P-256 public coordinate pair, and two 64-byte ECDSA scalar pairs. With no intermediate certificates, that is 256 raw bytes. Real TLS uses encoded keys and DER-encoded ECDSA signatures, whose lengths can vary.</p>
            <table class="hs-breakdown">
              <caption>Current component sizes in bytes</caption>
              <thead><tr><th scope="col">Component</th><th scope="col">Selected</th><th scope="col">Classical</th></tr></thead>
              <tbody id="hs-breakdown-rows"></tbody>
            </table>
          </details>
      </div>
    </div>

    <div class="hs-presets" role="group" aria-label="Preset combinations"></div>

    <div class="hs-controls">
      <div class="control-group">
        <p class="hero-metric-label">KEM</p>
        <div class="hs-chips" role="radiogroup" aria-label="Choose a KEM" data-group="kem"></div>
      </div>
      <div class="control-group">
        <p class="hero-metric-label">Signature</p>
        <div class="hs-chips" role="radiogroup" aria-label="Choose a signature" data-group="sig"></div>
      </div>
      <div class="hs-chain control-group">
        <p class="hero-metric-label">Cert chain (intermediates)</p>
        <div class="hs-chain-buttons" role="radiogroup" aria-label="Cert chain depth"></div>
      </div>
      <label class="hybrid-toggle">
        <input type="checkbox" id="hs-hybrid" />
        <span><strong>Hybrid hedge</strong> \u2014 add raw X25519 and ECDSA component sizes to this estimate</span>
      </label>
    </div>

    <div class="hs-stack" id="hs-stack"></div>

    <div class="hs-legend" aria-hidden="true">
      <span class="legend-dot legend-dot--kempk"></span><span>KEM public key</span>
      <span class="legend-dot legend-dot--kemct"></span><span>KEM ciphertext</span>
      <span class="legend-dot legend-dot--sigpk"></span><span>Leaf cert pk</span>
      <span class="legend-dot legend-dot--certsig"></span><span>Leaf cert sig</span>
      <span class="legend-dot legend-dot--chain"></span><span>Intermediate cert (pk + sig)</span>
      <span class="legend-dot legend-dot--verifysig"></span><span>Transcript signature</span>
      <span class="legend-dot legend-dot--hybrid"></span><span>Classical hybrid</span>
    </div>

    <p class="hs-note" id="hs-note" role="status"></p>
    <div class="hs-broken" id="hs-broken" role="region" aria-label="How the selected broken scheme fell" hidden></div>
  `;

	const state: HsState = {
		kemName: 'ML-KEM-768 (Kyber)',
		sigName: 'ML-DSA-65 (Dilithium)',
		hybrid: false,
		chainDepth: 0,
	};

	function renderChain(): void {
		const host = section.querySelector('.hs-chain-buttons') as HTMLElement;
		const opts: { d: 0 | 1 | 2; label: string }[] = [
			{ d: 0, label: '0' },
			{ d: 1, label: '1' },
			{ d: 2, label: '2' },
		];
		host.innerHTML = opts
			.map(
				(o) =>
					`<button type="button" role="radio" tabindex="${state.chainDepth === o.d ? 0 : -1}" aria-checked="${state.chainDepth === o.d}" class="hs-chain-btn ${state.chainDepth === o.d ? 'is-active' : ''}" data-depth="${o.d}">${o.label}</button>`,
			)
			.join('');
	}

	const presets: { id: string; label: string; kem: string; sig: string; hybrid: boolean; tone?: 'warn' }[] = [
		{ id: 'nist', label: 'NIST primaries', kem: 'ML-KEM-768 (Kyber)', sig: 'ML-DSA-65 (Dilithium)', hybrid: false },
		{
			id: 'hybrid',
			label: 'Hybrid migration',
			kem: 'ML-KEM-768 (Kyber)',
			sig: 'ML-DSA-65 (Dilithium)',
			hybrid: true,
		},
		{
			id: 'conservative',
			label: 'Code/hash diversity',
			kem: 'Classic McEliece 348864',
			sig: 'SLH-DSA-128f (SPHINCS+)',
			hybrid: false,
		},
		{ id: 'compact', label: 'Compact sigs', kem: 'ML-KEM-768 (Kyber)', sig: 'Falcon-512', hybrid: false },
		{ id: 'broken', label: 'Broken combo', kem: 'SIKEp434', sig: 'Rainbow (Ia)', hybrid: false, tone: 'warn' },
	];

	function renderPresets(): void {
		const host = section.querySelector('.hs-presets') as HTMLElement;
		host.innerHTML =
			`<span class="hs-preset-label">Preset:</span>` +
			presets
				.map(
					(p) =>
						`<button type="button" class="hs-preset ${p.tone === 'warn' ? 'is-warn' : ''}" data-preset="${p.id}">${p.label}</button>`,
				)
				.join('');
	}

	function chipMarkup(group: 'kem' | 'sig', name: string, schemeName: string, family: string, broken: boolean): string {
		const isActive = name === schemeName;
		return `<button type="button" role="radio" tabindex="${isActive ? 0 : -1}" class="hs-chip ${isActive ? 'is-active' : ''} ${broken ? 'is-broken' : ''}" aria-checked="${isActive}" data-group="${group}" data-name="${name}"><span class="hs-chip-name">${name}</span><span class="hs-chip-fam">${family}${broken ? ' \u00b7 broken' : ''}</span></button>`;
	}

	function renderChips(): void {
		const kemHost = section.querySelector('[data-group="kem"]') as HTMLElement;
		const sigHost = section.querySelector('[data-group="sig"]') as HTMLElement;
		kemHost.innerHTML = KEM_SCHEMES.map(({ family, scheme }) =>
			chipMarkup('kem', scheme.name, state.kemName, family.name, scheme.maturity === 'broken'),
		).join('');
		sigHost.innerHTML = SIG_SCHEMES.map(({ family, scheme }) =>
			chipMarkup('sig', scheme.name, state.sigName, family.name, scheme.maturity === 'broken'),
		).join('');
	}

	function findKem(name: string): { family: Family; scheme: Scheme } {
		return KEM_SCHEMES.find((s) => s.scheme.name === name)!;
	}
	function findSig(name: string): { family: Family; scheme: Scheme } {
		return SIG_SCHEMES.find((s) => s.scheme.name === name)!;
	}

	// Renders the "what actually broke this" hand-off. Empty (and hidden) unless
	// the current selection contains a broken scheme.
	function paintBrokenPanel(picks: { role: string; family: Family; scheme: Scheme }[]): void {
		const host = section.querySelector('#hs-broken') as HTMLElement;
		const dead = picks.filter((p) => p.scheme.maturity === 'broken');
		if (dead.length === 0) {
			host.hidden = true;
			host.innerHTML = '';
			return;
		}
		host.hidden = false;
		host.innerHTML =
			`<p class="hs-broken-head">These bytes are from a scheme that no longer exists as a security claim.</p>` +
			dead
				.map((p) => {
					const lab = BREAK_LABS[p.family.id];
					const attack = lab ? p.family.attacks.find((a) => a.name === lab.attackName) : undefined;
					const cite = attack
						? `<p class="hs-broken-attack"><strong>${attack.name}</strong>${attack.venue ? ` · ${attack.venue}` : ` · ${attack.year}`} — ${attack.summary}</p>`
						: '';
					const link = lab
						? `<p class="hs-broken-link">This calculator cannot run that attack. <a class="hs-broken-cta" href="${lab.href}" target="_blank" rel="noopener noreferrer" data-break-lab="${p.family.id}">Open ${lab.label}</a>, which ${lab.what}</p>`
						: '';
					return (
						`<div class="hs-broken-item">` +
						`<p class="hs-broken-title">${p.role}: <strong>${p.scheme.name}</strong> — ${p.family.name}, broken ${p.scheme.brokenYear ?? ''}</p>` +
						`<p class="hs-broken-note">${p.scheme.note}</p>` +
						cite +
						link +
						`</div>`
					);
				})
				.join('');
	}

	function paint(): void {
		const kemPick = findKem(state.kemName);
		const sigPick = findSig(state.sigName);
		const kem = kemPick.scheme;
		const sig = sigPick.scheme;

		const segments = [
			{ cls: 'kempk', label: 'KEM pk', bytes: kem.pubKey },
			{ cls: 'kemct', label: 'KEM ct', bytes: kem.output },
			{ cls: 'sigpk', label: 'Sig pk', bytes: sig.pubKey },
			{ cls: 'certsig', label: 'Cert sig', bytes: sig.output },
		];
		// Each intermediate CA contributes its own pk + chain signature.
		for (let i = 0; i < state.chainDepth; i++) {
			segments.push({ cls: 'chain', label: `Int ${i + 1}`, bytes: sig.pubKey + sig.output });
		}
		segments.push({ cls: 'verifysig', label: 'Verify sig', bytes: sig.output });
		if (state.hybrid) {
			segments.push({ cls: 'hybrid', label: 'Hybrid', bytes: hybridTotal(state.chainDepth) });
		}

		const pqcTotal = segments.reduce((sum, s) => sum + s.bytes, 0);
		const classical = classicalTotal(state.chainDepth);
		const scaleMax = Math.max(pqcTotal, classical);

		const pqcSegMarkup = segments
			.map((s) => {
				const pct = (s.bytes / scaleMax) * 100;
				const wideEnough = pct > 6;
				return `<div class="hs-seg hs-seg--${s.cls}" style="width:0%" data-target="${pct.toFixed(3)}" title="${s.label}: ${s.bytes.toLocaleString()} B">${wideEnough ? `<span class="hs-seg-label">${s.label}</span>` : ''}</div>`;
			})
			.join('');

		const classicalSegBytes = [
			{ cls: 'kempk', bytes: CLASSICAL_BASELINE.kemPub },
			{ cls: 'kemct', bytes: CLASSICAL_BASELINE.kemOut },
			{ cls: 'sigpk', bytes: CLASSICAL_BASELINE.sigPub },
			{ cls: 'certsig', bytes: CLASSICAL_BASELINE.sigOut },
		];
		// Same chain-depth model on the classical baseline so the ratio is honest.
		for (let i = 0; i < state.chainDepth; i++) {
			classicalSegBytes.push({
				cls: 'chain',
				bytes: CLASSICAL_BASELINE.sigPub + CLASSICAL_BASELINE.sigOut,
			});
		}
		classicalSegBytes.push({ cls: 'verifysig', bytes: CLASSICAL_BASELINE.sigOut });

		const componentLabels: Record<string, string> = {
			kempk: 'Client key share',
			kemct: 'Server key share',
			sigpk: 'Leaf certificate public key',
			certsig: 'Leaf certificate signature',
			verifysig: 'Transcript signature',
			hybrid: 'Added classical components',
		};
		const breakdown = section.querySelector('#hs-breakdown-rows')!;
		breakdown.innerHTML = segments.map((segment, i) => {
			const label = segment.cls === 'chain' ? `Intermediate certificate ${segment.label.slice(4)}` : componentLabels[segment.cls];
			return `<tr><th scope="row">${label}</th><td>${segment.bytes.toLocaleString()}</td><td>${(classicalSegBytes[i]?.bytes ?? 0).toLocaleString()}</td></tr>`;
		}).join('') + `<tr><th scope="row">Total</th><td>${pqcTotal.toLocaleString()}</td><td>${classical.toLocaleString()}</td></tr>`;

		const classicalSegMarkup = classicalSegBytes
			.map((s) => {
				const pct = (s.bytes / scaleMax) * 100;
				return `<div class="hs-seg hs-seg--${s.cls}" style="width:0%" data-target="${pct.toFixed(3)}"></div>`;
			})
			.join('');

		const stackHost = section.querySelector('#hs-stack') as HTMLElement;
		stackHost.innerHTML = `
      <div class="hs-row hs-row--pqc">
        <div class="hs-label">
          <span class="hs-label-name">Selected components</span>
          <span class="hs-label-detail">${kem.name} + ${sig.name}${state.hybrid ? ' + X25519/ECDSA' : ''}</span>
        </div>
        <div class="hs-track">${pqcSegMarkup}</div>
        <span class="mono-inline hs-total" title="Exact sum: ${pqcTotal.toLocaleString()} B">${formatBytes(pqcTotal)}</span>
      </div>
      <div class="hs-row hs-row--classical">
        <div class="hs-label">
          <span class="hs-label-name">Classical baseline</span>
          <span class="hs-label-detail">${CLASSICAL_BASELINE.name}</span>
        </div>
        <div class="hs-track">${classicalSegMarkup}</div>
        <span class="mono-inline hs-total">${formatBytes(classical)}</span>
      </div>
    `;

		requestAnimationFrame(() => {
			stackHost.querySelectorAll<HTMLElement>('.hs-seg').forEach((seg, i) => {
				setTimeout(() => {
					seg.style.width = `${seg.dataset.target}%`;
				}, i * 30);
			});
		});

		const ratio = pqcTotal / classical;
		const ratioText = ratio >= 100 ? ratio.toFixed(0) : ratio.toFixed(1);
		const noteHost = section.querySelector('#hs-note') as HTMLElement;
		const brokenWarn =
			kem.maturity === 'broken' || sig.maturity === 'broken'
				? `<strong class="hs-note-warn">\u26a0 One of these schemes is broken \u2014 shown for comparison only.</strong> `
				: '';
		const signatureEncoding = sig.outputNote
			? ` Each ${sig.name} signature is counted in its ${sig.output}-byte padded encoding. Compressed signatures vary in length.`
			: '';
		const publicKeyScope = sig.pubKeyNote ? ` ${sig.pubKeyNote}` : '';
		const hybridKem = kem.name === 'ML-KEM-768 (Kyber)'
			? ' <a href="https://www.rfc-editor.org/rfc/rfc10024.html#section-4">X25519MLKEM768</a> specifies this pair for key exchange. TLS negotiates its authentication algorithms separately.'
			: ' This combination is a size comparison. RFC 10024 assigns named TLS groups to specific key-exchange pairs.';
		const hybridScope = state.hybrid
			? ' This estimate adds both X25519 shares and the modeled ECDSA certificate and transcript components.' + hybridKem +
				' Preserving security when one component fails requires a robust combiner, authenticated binding and downgrade resistance.'
			: '';
		noteHost.innerHTML = `${brokenWarn}The selected cryptographic components total <strong>${pqcTotal.toLocaleString()} B</strong> \u2014 about <strong>${ratioText}\u00d7</strong> the classical baseline (<strong>${classical.toLocaleString()} B</strong>).${signatureEncoding}${publicKeyScope}${hybridScope}`;

		paintBrokenPanel([
			{ role: 'KEM', family: kemPick.family, scheme: kem },
			{ role: 'Signature', family: sigPick.family, scheme: sig },
		]);
	}

	renderPresets();
	renderChips();
	renderChain();
	paint();

	function applyConfig(kem: string, sig: string, hybrid: boolean): void {
		state.kemName = kem;
		state.sigName = sig;
		state.hybrid = hybrid;
		const hybridToggle = section.querySelector('#hs-hybrid') as HTMLInputElement | null;
		if (hybridToggle) hybridToggle.checked = hybrid;
		renderChips();
		paint();
	}

	section.addEventListener('click', (e) => {
		const target = e.target as HTMLElement;
		const preset = target.closest('.hs-preset') as HTMLButtonElement | null;
		if (preset) {
			const p = presets.find((x) => x.id === preset.dataset.preset);
			if (p) applyConfig(p.kem, p.sig, p.hybrid);
			return;
		}
		const chainBtn = target.closest('.hs-chain-btn') as HTMLButtonElement | null;
		if (chainBtn) {
			const depth = Number(chainBtn.dataset.depth) as 0 | 1 | 2;
			state.chainDepth = depth;
			renderChain();
			paint();
			section.querySelector<HTMLButtonElement>(`.hs-chain-btn[data-depth="${depth}"]`)?.focus();
			return;
		}
		const chip = target.closest('.hs-chip') as HTMLButtonElement | null;
		if (!chip) return;
		const group = chip.dataset.group as 'kem' | 'sig';
		const name = chip.dataset.name!;
		if (group === 'kem') state.kemName = name;
		else state.sigName = name;
		renderChips();
		paint();
		Array.from(section.querySelectorAll<HTMLButtonElement>(`.hs-chip[data-group="${group}"]`))
			.find((candidate) => candidate.dataset.name === name)?.focus();
	});

	wireRadioKeys(section);

	const hybridToggle = section.querySelector('#hs-hybrid') as HTMLInputElement;
	hybridToggle.addEventListener('change', () => {
		state.hybrid = hybridToggle.checked;
		paint();
	});

	// Move both the viewport and keyboard focus when the picker opens this calculator.
	const heading = section.querySelector<HTMLHeadingElement>('#handshake-heading')!;
	window.addEventListener('pq-handshake-set', (e) => {
		const detail = (e as CustomEvent<{ kem: string; sig: string; hybrid: boolean }>).detail;
		applyConfig(detail.kem, detail.sig, detail.hybrid);
		heading.focus({ preventScroll: true });
		const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		section.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'start' });
	});

	return section;
}

// --- Section: PQC timeline ------------------------------------------------
const TIMELINE_TONE: Record<TimelineKind, string> = {
	theory: 'tl-tone--theory',
	broken: 'tl-tone--broken',
	standard: 'tl-tone--standard',
	milestone: 'tl-tone--milestone',
};

function renderTimeline(): HTMLElement {
	const section = el('section', 'lab-section');

	const events = TIMELINE.map(
		(ev) => `
    <li class="tl-event ${TIMELINE_TONE[ev.kind]}">
      <span class="tl-year mono-inline">${ev.year}</span>
      <div class="tl-marker" aria-hidden="true"></div>
      <div class="tl-body">
        <p class="tl-title">${ev.title} <span class="tl-kind">${TIMELINE_KIND_LABEL[ev.kind]}</span></p>
        <p class="panel-copy tl-text">${ev.body}</p>
      </div>
    </li>`,
	).join('');

	section.innerHTML = `
    <div class="section-heading-row">
      <div>
        <p class="section-kicker">History</p>
        <h2>How We Got Here</h2>
        <p class="section-footnote">A timeline of post-quantum research, standards and setbacks, beginning with McEliece in 1978. Two of the five families had their flagship scheme broken in a single year (2022) \u2014 a reminder that "post-quantum" is a moving target, not a finish line.</p>
      </div>
    </div>
    <ol class="timeline-rail">${events}</ol>
  `;

	return section;
}

// --- Section 3: head-to-head table ----------------------------------------
function renderTable(): HTMLElement {
	const section = el('section', 'lab-section');

	function paint(): void {
		const pins = getPins();
		const body = FAMILIES.map((f) => {
			const familyPinned = f.schemes.some((s) => pins.has(s.name));
			return `
    <tr class="math-row ${familyPinned ? 'math-row--pinned' : ''}">
      <td><strong>${familyPinned ? '<span aria-hidden="true" class="size-pin">\ud83d\udccd</span>' : ''}${f.name}</strong></td>
      <td>${f.hardProblem}</td>
      <td>${f.schemes.some((s) => s.kind === 'KEM') ? 'KEM' : ''}${
				f.schemes.some((s) => s.kind === 'KEM') && f.schemes.some((s) => s.kind === 'Signature')
					? ' + '
					: ''
			}${f.schemes.some((s) => s.kind === 'Signature') ? 'Signature' : ''}</td>
      <td class="mono-cell">${formatBytes(Math.min(...f.schemes.map((s) => s.pubKey)))}\u2013${formatBytes(
				Math.max(...f.schemes.map((s) => s.pubKey)),
			)}</td>
      <td>${maturityChip(f.maturity, f.schemes.find((s) => s.brokenYear)?.brokenYear)}</td>
    </tr>`;
		}).join('');

		const tbody = section.querySelector('tbody');
		if (tbody) tbody.innerHTML = body;
	}

	section.innerHTML = `
    <div class="section-heading-row">
      <div>
        <p class="section-kicker">At a glance</p>
        <h2>Head to Head</h2>
        <p class="section-footnote">Every family on one row. Public-key range spans the schemes shown in the explorer above. Rows with a pin glyph contain a pinned scheme.</p>
      </div>
    </div>
    <!-- WCAG 2.1.1: this table is wider than its box at every viewport, so the
         wrapper is a scroll container with no focusable content of its own —
         unreachable from a keyboard until it is made a focus target. -->
    <div class="table-shell" role="region" tabindex="0" aria-label="Head-to-head comparison of the five families">
      <table class="math-table">
        <thead>
          <tr>
            <th>Family</th>
            <th>Hard problem</th>
            <th>Provides</th>
            <th>Public key range</th>
            <th>NIST progress</th>
          </tr>
        </thead>
        <tbody></tbody>
      </table>
    </div>
  `;
	paint();
	window.addEventListener(PIN_EVENT, paint);
	return section;
}

// --- Section: 2D lattice visualisation ------------------------------------
// SVG canvas with two draggable basis vectors. We render every integer
// combination a·b1 + b·b2 within a small box, then highlight the shortest
// non-zero vector. The point isn't to compute SVP in 2D (trivial) but to
// build the right *intuition* before the page asks the reader to take
// 256-dimensional Module-LWE seriously.
function renderLatticeViz(): HTMLElement {
	const section = el('section', 'lab-section');
	const W = 540;
	const H = 360;
	const cx = W / 2;
	const cy = H / 2;
	const RANGE = 10; // |a|, |b| ≤ RANGE for lattice points

	section.innerHTML = `
    <div class="section-heading-row">
      <div>
        <p class="section-kicker">See it</p>
        <h2>What "Short Vector" Means</h2>
        <p class="section-footnote">
          Drag <span class="lat-b1-name">b₁</span> and <span class="lat-b2-name">b₂</span> to reshape a full-rank 2D lattice. The highlighted vector is its shortest non-zero lattice point. The parallel preset forms a rank-one lattice, which this 2D reducer identifies and leaves unchanged. The picture illustrates lattice geometry. ML-KEM instead relies on the difficulty of Module Learning with Errors. Its public equations contain noise, and its secret vector has k polynomials with 256 scalar coefficients each (512, 768 or 1,024 coefficients). See <a href="https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.203.pdf">FIPS 203 §3.2 and Table 2</a>.
        </p>
      </div>
    </div>

    <p class="section-footnote" id="lat-keyboard-help">Focus either vector endpoint and use the arrow keys to move it by ¼ unit. Hold Shift to move by 1 unit.</p>
    <div class="lat-wrap">
      <svg class="lat-svg" viewBox="0 0 ${W} ${H}" role="group" aria-label="Interactive 2D lattice visualisation">
        <defs>
          <marker id="lat-arrow-1" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="var(--accent)" />
          </marker>
          <marker id="lat-arrow-2" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="var(--accent-2)" />
          </marker>
          <marker id="lat-arrow-s" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="var(--accent-3)" />
          </marker>
        </defs>
        <g class="lat-axes" stroke="var(--line)" stroke-width="1">
          <line x1="0" y1="${cy}" x2="${W}" y2="${cy}" />
          <line x1="${cx}" y1="0" x2="${cx}" y2="${H}" />
        </g>
        <g class="lat-points"></g>
        <polygon class="lat-fund" fill="rgba(11,127,171,0.10)" stroke="rgba(11,127,171,0.40)" stroke-dasharray="4 4" />
        <line class="lat-short" stroke="var(--accent-3)" stroke-width="3" marker-end="url(#lat-arrow-s)" />
        <line class="lat-b1" stroke="var(--accent)" stroke-width="3" marker-end="url(#lat-arrow-1)" />
        <line class="lat-b2" stroke="var(--accent-2)" stroke-width="3" marker-end="url(#lat-arrow-2)" />
        <circle class="lat-handle lat-handle--b1" r="9" fill="var(--accent)" tabindex="0" role="button" aria-label="Basis vector b1 endpoint" aria-describedby="lat-b1-value lat-keyboard-help" />
        <circle class="lat-handle lat-handle--b2" r="9" fill="var(--accent-2)" tabindex="0" role="button" aria-label="Basis vector b2 endpoint" aria-describedby="lat-b2-value lat-keyboard-help" />
      </svg>

      <div class="lat-readout">
        <div class="lat-line"><span class="legend-dot" style="background:var(--accent)"></span><span><strong>b₁</strong> = <span class="mono-inline lat-b1-text" id="lat-b1-value"></span></span></div>
        <div class="lat-line"><span class="legend-dot" style="background:var(--accent-2)"></span><span><strong>b₂</strong> = <span class="mono-inline lat-b2-text" id="lat-b2-value"></span></span></div>
        <div class="lat-line"><span class="legend-dot" style="background:var(--accent-3)"></span><span><strong>shortest</strong> = <span class="mono-inline lat-short-text" role="status" aria-label="Shortest vector" aria-atomic="true"></span></span></div>
        <div class="lat-line lat-line--meta">
          <span>‖b₁‖ · ‖b₂‖ = <span class="mono-inline lat-prod"></span></span>
          <span>Basis area |det| = <span class="mono-inline lat-det"></span></span>
          <span>orthogonality defect = <span class="mono-inline lat-defect"></span></span>
        </div>
        <div class="lat-verdict" id="lat-verdict"></div>
        <div class="lat-actions">
          <button type="button" class="hs-preset" data-lat-preset="orthogonal">Orthogonal basis</button>
          <button type="button" class="hs-preset" data-lat-preset="bad">Bad (long, skewed) basis</button>
          <button type="button" class="hs-preset" data-lat-preset="hex">Hexagonal lattice</button>
          <button type="button" class="hs-preset" data-lat-preset="degenerate">Parallel (rank-one lattice)</button>
          <button type="button" class="hs-preset" data-lat-preset="step">Lagrange–Gauss: one step</button>
          <button type="button" class="hs-preset" data-lat-preset="reduce-all">Run to fixed point</button>
        </div>
        <div class="lat-trace">
          <p class="hero-metric-label" id="lat-trace-title">Reduction trace</p>
          <ol class="lat-steps" id="lat-steps" aria-labelledby="lat-trace-title"></ol>
          <p class="lat-trace-empty" id="lat-trace-empty">No steps yet. Order the pair by length, then round the projection ⟨b₁,b₂⟩/⟨b₁,b₁⟩ to find how many copies of b₁ to subtract from b₂. When the projection has magnitude at most ½, choose μ = 0. At exactly ±½, subtracting would leave the length unchanged. At that fixed point, b₁ is a shortest vector in the full-rank 2D lattice.</p>
        </div>
        <p class="lat-note">Basis reduction can produce shorter, less skewed vectors for the same lattice. An orthogonality defect near 1 measures how close the vectors are to forming right angles. Some lattice cryptosystems use a secret short basis as a trapdoor. ML-KEM uses noisy module equations (Module Learning with Errors). This 2D demo shows basis reduction and how an integer change of basis preserves the lattice.</p>
      </div>
    </div>
  `;

	// Pixel-space state for the two basis vectors. Y in SVG grows downward, so
	// a "math y" of +1 corresponds to pixel offset of -SCALE.
	const SCALE = 30; // pixels per unit
	let b1 = { x: 3, y: 1 };
	let b2 = { x: 1, y: 2 };
	const svg = section.querySelector('.lat-svg') as SVGSVGElement;

	function toScreen(v: { x: number; y: number }): { x: number; y: number } {
		return { x: cx + v.x * SCALE, y: cy - v.y * SCALE };
	}

	// Geometry + reduction all delegate to ./crypto.ts (shared with the tests).
	// The shortest vector is solved exactly (Lagrange–Gauss), not searched over a
	// coefficient box: a skewed basis can put the winner well outside |a|,|b| ≤ 10,
	// and the caption promises "the shortest", not "the shortest we looked at".
	const norm = (v: Vec2): number => vecNorm(v);
	const shortestVec = (): { x: number; y: number; a: number; b: number } | null =>
		latShortestVector(b1, b2);
	const determinant = (): number => latDeterminant(b1, b2);

	// Reduction is shown as a sequence, not a result. Each entry below is the
	// swap flag and the μ that lagrangeGaussStepDetailed actually computed for
	// that iteration — the intermediate states are the lesson, so they are
	// printed rather than collapsed into a single "reduced" jump.
	let stepNo = 0;

	function describeStep(s: ReturnType<typeof lagrangeGaussStepDetailed>): string {
		stepNo++;
		if (s.degenerate) {
			const limit = basisReductionLimit(s.before.b1, s.before.b2);
			const reason = limit === 'rank-zero'
				? 'both generators are zero, so there is no nonzero vector'
				: limit === 'rank-one'
					? 'the integer span is a rank-one lattice, outside this full-rank 2D reducer'
					: 'the determinant is too small relative to the vector lengths for this numerical reduction';
			return `<strong>Step ${stepNo}</strong> · reduction stopped: ${reason}.`;
		}
		const order = s.swapped ? 'swap b₁ ↔ b₂ (‖b₂‖ was shorter)' : 'already ordered, ‖b₁‖ ≤ ‖b₂‖';
		if (s.done) {
			return `<strong>Step ${stepNo}</strong> · ${order} · μ = 0 → nothing left to subtract. <strong>Fixed point:</strong> the basis is Lagrange-reduced and b₁ is a shortest non-zero vector.`;
		}
		const subtractionTarget = s.swapped ? s.before.b1 : s.before.b2;
		const n1 = vecNorm(s.after.b1);
		const n2 = vecNorm(s.after.b2);
		return (
			`<strong>Step ${stepNo}</strong> · ${order} · μ = ${s.mu} · b₂ ← b₂ − ${s.mu}·b₁ ` +
			`· ‖b₂‖ ${vecNorm(subtractionTarget).toFixed(3)} → ${n2.toFixed(3)} ` +
			`· ‖b₁‖ ${n1.toFixed(3)} · defect ${orthogonalityDefect(s.after.b1, s.after.b2).toFixed(3)}`
		);
	}

	function logStep(html: string): void {
		const host = section.querySelector('#lat-steps') as HTMLElement;
		const empty = section.querySelector('#lat-trace-empty') as HTMLElement;
		const li = document.createElement('li');
		li.className = 'lat-step';
		li.innerHTML = html;
		host.appendChild(li);
		empty.hidden = true;
	}

	function clearTrace(): void {
		stepNo = 0;
		(section.querySelector('#lat-steps') as HTMLElement).innerHTML = '';
		(section.querySelector('#lat-trace-empty') as HTMLElement).hidden = false;
	}

	function reduceOneStep(): void {
		const s = lagrangeGaussStepDetailed(b1, b2);
		logStep(describeStep(s));
		b1 = s.after.b1;
		b2 = s.after.b2;
	}

	function reduceFully(): void {
		const steps = lagrangeGaussTrace(b1, b2);
		for (const s of steps) logStep(describeStep(s));
		const last = steps[steps.length - 1];
		if (last) {
			b1 = last.after.b1;
			b2 = last.after.b2;
		}
	}

	function format(v: { x: number; y: number }): string {
		return `(${v.x.toFixed(2)}, ${v.y.toFixed(2)})`;
	}

	function repaint(): void {
		const o = toScreen({ x: 0, y: 0 });
		const p1 = toScreen(b1);
		const p2 = toScreen(b2);
		const p12 = toScreen({ x: b1.x + b2.x, y: b1.y + b2.y });

		const setLine = (sel: string, end: { x: number; y: number }) => {
			const ln = svg.querySelector(sel) as SVGLineElement;
			ln.setAttribute('x1', String(o.x));
			ln.setAttribute('y1', String(o.y));
			ln.setAttribute('x2', String(end.x));
			ln.setAttribute('y2', String(end.y));
		};
		setLine('.lat-b1', p1);
		setLine('.lat-b2', p2);

		(svg.querySelector('.lat-handle--b1') as SVGCircleElement).setAttribute('cx', String(p1.x));
		(svg.querySelector('.lat-handle--b1') as SVGCircleElement).setAttribute('cy', String(p1.y));
		(svg.querySelector('.lat-handle--b2') as SVGCircleElement).setAttribute('cx', String(p2.x));
		(svg.querySelector('.lat-handle--b2') as SVGCircleElement).setAttribute('cy', String(p2.y));

		// fundamental parallelogram
		const fund = svg.querySelector('.lat-fund') as SVGPolygonElement;
		fund.setAttribute(
			'points',
			`${o.x},${o.y} ${p1.x},${p1.y} ${p12.x},${p12.y} ${p2.x},${p2.y}`,
		);

		// Shortest vector first: its coefficients set how far the dot grid has to
		// reach, so the highlighted arrow always lands on a drawn lattice point.
		const s = shortestVec();
		const dotRange = s
			? Math.min(60, Math.max(RANGE, Math.abs(s.a) + 1, Math.abs(s.b) + 1))
			: RANGE;

		// lattice points (excluding origin)
		const pointsHost = svg.querySelector('.lat-points') as SVGGElement;
		const dots: string[] = [];
		for (let a = -dotRange; a <= dotRange; a++) {
			for (let b = -dotRange; b <= dotRange; b++) {
				const vx = a * b1.x + b * b2.x;
				const vy = a * b1.y + b * b2.y;
				const px = cx + vx * SCALE;
				const py = cy - vy * SCALE;
				if (px < -10 || px > W + 10 || py < -10 || py > H + 10) continue;
				const isOrigin = a === 0 && b === 0;
				dots.push(
					`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${isOrigin ? 4 : 2.4}" fill="${isOrigin ? 'var(--ink-strong)' : 'var(--ink-soft)'}" opacity="${isOrigin ? '1' : '0.55'}" />`,
				);
			}
			if (dots.length > 2500) break;
		}
		pointsHost.innerHTML = dots.join('');

		// shortest vector — hidden entirely when the basis is degenerate, since
		// there is then no 2D lattice for it to be the shortest vector of.
		const shortLine = svg.querySelector('.lat-short') as SVGLineElement;
		if (s) {
			shortLine.style.display = '';
			setLine('.lat-short', toScreen(s));
		} else {
			shortLine.style.display = 'none';
		}

		// readouts
		(section.querySelector('.lat-b1-text') as HTMLElement).textContent = format(b1);
		(section.querySelector('.lat-b2-text') as HTMLElement).textContent = format(b2);
		const limit = basisReductionLimit(b1, b2);
		const limitLabels = {
			'rank-zero': 'Rank-zero lattice — both generators are zero',
			'rank-one': 'Rank-one lattice — outside this full-rank 2D reducer',
			'near-parallel': 'Nearly parallel — determinant too small for numerical reduction',
		};
		const shortestReadout = section.querySelector('.lat-short-text') as HTMLElement;
		const shortestText = s
			? `${s.a}·b₁ + ${s.b}·b₂ = (${s.x.toFixed(2)}, ${s.y.toFixed(2)}) · ‖·‖ = ${norm(s).toFixed(3)}`
			: limit === 'rank-zero'
				? 'No nonzero vector exists'
				: `Shortest vector not computed${limit ? `: ${limitLabels[limit]}` : ''}`;
		if (shortestReadout.textContent !== shortestText) shortestReadout.textContent = shortestText;
		(section.querySelector('.lat-prod') as HTMLElement).textContent = (norm(b1) * norm(b2)).toFixed(3);
		const det = determinant();
		(section.querySelector('.lat-det') as HTMLElement).textContent = det.toFixed(3);
		const defect = orthogonalityDefect(b1, b2);
		(section.querySelector('.lat-defect') as HTMLElement).textContent = det === 0
			? 'undefined (zero area)'
			: defect.toFixed(3);

		const verdict = section.querySelector('#lat-verdict') as HTMLElement;
		let label: string;
		let tone: string;
		if (limit) {
			label = limitLabels[limit];
			tone = 'lat-verdict--mid';
		} else if (defect > 50) {
			label = 'Near-singular — basis vectors are almost parallel';
			tone = 'lat-verdict--bad';
		} else if (defect > 4) {
			label = 'Bad basis — high orthogonality defect';
			tone = 'lat-verdict--bad';
		} else if (defect > 1.5) {
			label = 'Moderate defect — basis vectors are skewed';
			tone = 'lat-verdict--mid';
		} else if (latDot(b1, b2) !== 0) {
			label = 'Nonorthogonal basis — defect at most 1.5';
			tone = 'lat-verdict--good';
		} else {
			label = 'Orthogonal basis — defect is 1';
			tone = 'lat-verdict--good';
		}
		verdict.className = `lat-verdict ${tone}`;
		verdict.textContent = label;
	}

	function pointerToBasis(
		clientX: number,
		clientY: number,
	): { x: number; y: number } {
		const rect = svg.getBoundingClientRect();
		const sx = (W / rect.width) * (clientX - rect.left);
		const sy = (H / rect.height) * (clientY - rect.top);
		return { x: (sx - cx) / SCALE, y: -(sy - cy) / SCALE };
	}

	function startDrag(which: 'b1' | 'b2', e: PointerEvent): void {
		e.preventDefault();
		// Moving a basis vector by hand invalidates the printed trace — those
		// steps described a basis that no longer exists.
		clearTrace();
		const handle = e.currentTarget as Element;
		handle.setPointerCapture(e.pointerId);
		const move = (ev: PointerEvent) => {
			const next = pointerToBasis(ev.clientX, ev.clientY);
			// Clamp to a tasteful range
			next.x = Math.max(-RANGE, Math.min(RANGE, next.x));
			next.y = Math.max(-RANGE, Math.min(RANGE, next.y));
			if (which === 'b1') b1 = next;
			else b2 = next;
			repaint();
		};
		const up = (ev: PointerEvent) => {
			handle.releasePointerCapture(ev.pointerId);
			handle.removeEventListener('pointermove', move as EventListener);
			handle.removeEventListener('pointerup', up as EventListener);
		};
		handle.addEventListener('pointermove', move as EventListener);
		handle.addEventListener('pointerup', up as EventListener);
	}

	(svg.querySelector('.lat-handle--b1') as SVGCircleElement).addEventListener('pointerdown', (e) =>
		startDrag('b1', e as PointerEvent),
	);
	(svg.querySelector('.lat-handle--b2') as SVGCircleElement).addEventListener('pointerdown', (e) =>
		startDrag('b2', e as PointerEvent),
	);

	// Keyboard nudges for accessibility — focus a handle and use arrow keys.
	function keyboardNudge(which: 'b1' | 'b2', e: KeyboardEvent): void {
		const step = e.shiftKey ? 1 : 0.25;
		let dx = 0;
		let dy = 0;
		if (e.key === 'ArrowRight') dx = step;
		else if (e.key === 'ArrowLeft') dx = -step;
		else if (e.key === 'ArrowUp') dy = step;
		else if (e.key === 'ArrowDown') dy = -step;
		else return;
		e.preventDefault();
		clearTrace();
		const v = which === 'b1' ? b1 : b2;
		const next = {
			x: Math.max(-RANGE, Math.min(RANGE, v.x + dx)),
			y: Math.max(-RANGE, Math.min(RANGE, v.y + dy)),
		};
		if (which === 'b1') b1 = next;
		else b2 = next;
		repaint();
	}
	(svg.querySelector('.lat-handle--b1') as SVGCircleElement).addEventListener('keydown', (e) =>
		keyboardNudge('b1', e as KeyboardEvent),
	);
	(svg.querySelector('.lat-handle--b2') as SVGCircleElement).addEventListener('keydown', (e) =>
		keyboardNudge('b2', e as KeyboardEvent),
	);

	section.addEventListener('click', (e) => {
		const btn = (e.target as HTMLElement).closest('[data-lat-preset]') as HTMLButtonElement | null;
		if (!btn) return;
		switch (btn.dataset.latPreset) {
			case 'orthogonal':
				b1 = { x: 3, y: 0 };
				b2 = { x: 0, y: 2 };
				clearTrace();
				break;
			// A genuinely bad basis: long, skewed, defect ≈ 41 — but full rank.
			// The old values here (5,2) / (6,2.4) had determinant exactly 0, so
			// they spanned a line rather than a lattice, which is a different
			// (and separately shown) failure than "bad basis".
			case 'bad':
				b1 = { x: 5, y: 2 };
				b2 = { x: 7, y: 3 };
				clearTrace();
				break;
			case 'degenerate':
				b1 = { x: 5, y: 2 };
				b2 = { x: 6, y: 2.4 };
				clearTrace();
				break;
			case 'hex':
				b1 = { x: 2, y: 0 };
				b2 = { x: 1, y: Math.sqrt(3) };
				clearTrace();
				break;
			case 'step':
				reduceOneStep();
				break;
			case 'reduce-all':
				reduceFully();
				break;
		}
		repaint();
	});

	repaint();
	return section;
}

// --- Section: information-set-decoding (ISD) work calculator -------------
// Prange (1962) iterates a random information-set selection; each iteration
// captures the error support with probability C(n-k, t) / C(n, t), giving
// C(n, t) / C(n-k, t) trials as a leading search term, not gate cost.
//
// log₂ C(n, k) is computed directly so n in the thousands stays numerically
// stable — the implementation lives in ./crypto.ts (log2Binom) and is shared
// with the unit tests.
function renderISDCalc(): HTMLElement {
	const section = el('section', 'lab-section');

	const presets = [
		{ id: 'mc-348864', label: 'McEliece 348864 (Cat 1)', n: 3488, k: 2720, t: 64 },
		{ id: 'mc-460896', label: 'McEliece 460896 (Cat 3)', n: 4608, k: 3360, t: 96 },
		{ id: 'mc-6688128', label: 'McEliece 6688128 (Cat 5)', n: 6688, k: 5024, t: 128 },
	];

	const state = { n: 3488, k: 2720, t: 64 };

	section.innerHTML = `
    <div class="section-heading-row">
      <div>
        <p class="section-kicker">Calculate</p>
        <h2>ISD Search: Expected Prange Trials for Code Parameters</h2>
        <p class="section-footnote">
		  A random information set contains none of the t errors with probability C(n−k, t) / C(n, t), giving the leading expected-trial term <span class="mono-inline">C(n, t) / C(n−k, t)</span>. Slide n, k, t to explore the search term. This omits rank/success constants and per-trial computation; it does not assess a NIST category. Raw Prange does not model modern ISD or structural key-recovery attacks on masked Goppa codes. Weis (ePrint 2026/1984, preprint) estimates such an attack below generic ISD costs for the candidate sets under stated heuristics. This is a teaching tool, not an overall security estimate.
        </p>
      </div>
    </div>

    <div class="isd-presets">
      <span class="hs-preset-label">Preset:</span>
      ${presets.map((p) => `<button type="button" class="hs-preset" data-isd-preset="${p.id}">${p.label}</button>`).join('')}
    </div>

    <div class="isd-controls">
      <div class="isd-slider">
        <label for="isd-n" class="hero-metric-label">Code length n</label>
        <input type="range" id="isd-n" min="500" max="8192" step="1" />
        <span class="mono-inline isd-n-val" aria-hidden="true"></span>
      </div>
      <div class="isd-slider">
        <label for="isd-k" class="hero-metric-label">Dimension k</label>
        <input type="range" id="isd-k" min="200" max="8000" step="1" />
        <span class="mono-inline isd-k-val" aria-hidden="true"></span>
      </div>
      <div class="isd-slider">
        <label for="isd-t" class="hero-metric-label">Errors t</label>
        <input type="range" id="isd-t" min="1" max="200" step="1" />
        <span class="mono-inline isd-t-val" aria-hidden="true"></span>
      </div>
    </div>
    <p class="isd-adjustment" role="status" aria-atomic="true"></p>

    <div class="isd-result">
      <div class="rec-line">
        <span class="rec-line-label">log₂ expected Prange trials (leading search term)</span>
        <span class="rec-line-value mono-inline isd-bits"></span>
      </div>
      <div class="rec-line">
        <span class="rec-line-label">Idealized Grover query exponent</span>
        <span class="rec-line-value mono-inline isd-qbits"></span>
      </div>
      <div class="rec-line">
        <span class="rec-line-label">Probability the information set is error-free</span>
        <span class="rec-line-value mono-inline isd-prob"></span>
      </div>
      <div class="rec-line">
        <span class="rec-line-label">Expected trials (leading term)</span>
        <span class="rec-line-value mono-inline isd-trials"></span>
      </div>
      <div class="rec-line">
        <span class="rec-line-label">NIST security category</span>
        <span class="rec-line-value isd-cat"></span>
      </div>
    </div>

    <p class="isd-note">
      Prange (1962) is the textbook ISD — transparent, easy to verify against the binomial ratio,
      and a useful first estimate. Modern variants (May–Meurer–Thomae 2011, Becker–Joux–May–Meurer 2012,
      Both–May 2018) tighten the asymptotic exponent and shave bits at typical PQC parameters.
      NIST categories compare attack resources with symmetric benchmarks; a count of trials is not
      a count of classical or quantum gates. The idealized half-exponent counts Grover queries only:
      it excludes oracle construction, reversible elimination, rank/success constants, depth,
      logical and physical width, memory access and error correction. The slider explores n, k, t;
      it does not
		  reproduce the standardisation analyses bit-for-bit. Nor does it include
		  <a href="https://eprint.iacr.org/2026/1984" target="_blank" rel="noopener noreferrer">structural key recovery</a>:
		  the September 2026 preprint estimates lower costs under stated heuristics,
		  with a completed recovery only on a toy-sized key.
    </p>
  `;

	const nIn = section.querySelector('#isd-n') as HTMLInputElement;
	const kIn = section.querySelector('#isd-k') as HTMLInputElement;
	const tIn = section.querySelector('#isd-t') as HTMLInputElement;
	const adjustment = section.querySelector('.isd-adjustment')!;
	const formatExponent = (value: number): string => value.toFixed(value < 1 ? 3 : 1);

	function paint(): void {
		const nk = state.n - state.k;
		kIn.max = String(Math.min(8000, state.n - 1));
		tIn.max = String(Math.min(200, nk));
		nIn.value = String(state.n);
		kIn.value = String(state.k);
		tIn.value = String(state.t);
		(section.querySelector('.isd-n-val') as HTMLElement).textContent = String(state.n);
		(section.querySelector('.isd-k-val') as HTMLElement).textContent = String(state.k);
		(section.querySelector('.isd-t-val') as HTMLElement).textContent = String(state.t);
		const bits = log2Binom(state.n, state.t) - log2Binom(nk, state.t);
		const valid = state.k < state.n && state.t <= nk && Number.isFinite(bits);
		const bitsText = valid ? formatExponent(bits) : '— (invalid)';
		(section.querySelector('.isd-bits') as HTMLElement).textContent = bitsText;
		const groverExponent = formatExponent(bits / 2);
		(section.querySelector('.isd-qbits') as HTMLElement).textContent = valid
			? `≈ ${groverExponent} (queries ≈ 2^${groverExponent})`
			: '—';

		// For fewer than ten expected trials, use the percentage and trial count
		// directly so a rounded power of ten cannot imply certainty.
		const log10Trials = bits * Math.log10(2);
		const fewTrials = log10Trials < 1;
		const probability = fewTrials ? `${(100 * 2 ** -bits).toFixed(2)}%` : `1 in 10^${formatExponent(log10Trials)}`;
		const trials = fewTrials ? (2 ** bits).toLocaleString('en-US', { maximumFractionDigits: 3 })
			: `10^${formatExponent(log10Trials)}`;
		const probText = valid ? `≈ ${probability}` : '—';
		const trialsText = valid ? `≈ ${trials}` : '—';
		(section.querySelector('.isd-prob') as HTMLElement).textContent = probText;
		(section.querySelector('.isd-trials') as HTMLElement).textContent = trialsText;

		// An uncosted trial ratio cannot determine a gate-cost security category.
		const catEl = section.querySelector('.isd-cat') as HTMLElement;
		catEl.textContent = valid ? 'Category not assessed by this trial-count model' : '—';
		catEl.className = 'rec-line-value isd-cat';
	}

	function attach(input: HTMLInputElement, key: 'n' | 'k' | 't'): void {
		input.addEventListener('input', () => {
			state[key] = Math.max(1, Number(input.value));
			const messages: string[] = [];
			if (state.k >= state.n) {
				state.k = state.n - 1;
				messages.push(`Dimension k lowered to ${state.k} so k is less than n.`);
			}
			if (state.t > state.n - state.k) {
				state.t = state.n - state.k;
				messages.push(`Errors t lowered to ${state.t} to stay within n − k.`);
			}
			paint();
			adjustment.textContent = messages.join(' ');
		});
	}
	attach(nIn, 'n');
	attach(kIn, 'k');
	attach(tIn, 't');

	section.addEventListener('click', (e) => {
		const btn = (e.target as HTMLElement).closest('[data-isd-preset]') as HTMLButtonElement | null;
		if (!btn) return;
		const p = presets.find((x) => x.id === btn.dataset.isdPreset);
		if (!p) return;
		state.n = p.n;
		state.k = p.k;
		state.t = p.t;
		paint();
		adjustment.textContent = '';
	});

	paint();
	return section;
}

// --- Section: implementation status table ---------------------------------
function renderImplStatus(): HTMLElement {
	const section = el('section', 'lab-section');

	type CellState = 'ship' | 'exp' | 'planned' | 'none';
	const LIBS = ['liboqs', 'OpenSSL 4.1', 'BoringSSL', 'BouncyCastle', 'CIRCL', 'RustCrypto'];

	// Status approximate as of mid-2026; based on each project's published changelogs
	// and PQC-related releases. Footnote is explicit about this snapshot semantics.
	//
	// Standards reviewed 15 November 2026 — the OpenSSL column (index 1) only.
	// Every OpenSSL cell below is held to a line in OpenSSL's OWN documentation;
	// support reachable only through the third-party oqs-provider is not OpenSSL
	// support, so it does not earn a glyph here. The column is labelled with the
	// version checked because "3.x" spans releases that do not have these
	// algorithms at all: 4.1.0 and 4.0.3 are current and 3.5.9 is the LTS
	// (https://openssl-library.org/source/).
	//   ship  ML-KEM-768, ML-DSA-65, SLH-DSA-128f — the 4.1 default provider lists
	//         "ML-KEM-768, see EVP_KEM-ML-KEM-768(7)" under Asymmetric Key
	//         Encapsulation and "ML-DSA-65" / "SLH-DSA-SHA2-128f" under Asymmetric
	//         Signature (docs.openssl.org/4.1/man7/OSSL_PROVIDER-default). They
	//         arrived together in 3.5.0 [8 Apr 2025]: "Support for PQC algorithms
	//         (ML-KEM, ML-DSA and SLH-DSA)" (openssl-library.org/news/openssl-3.5-notes).
	//   exp   XMSS / LMS — 3.6.0 [1 Oct 2025] "Added LMS signature verification
	//         support as per SP 800-208", and EVP_SIGNATURE-LMS(7) says "LMS support
	//         is disabled by default at compile-time. To enable, specify the
	//         enable-lms build configuration option", which is what this glyph means.
	//         It is LMS only, verification only — the footnote says so, because one
	//         glyph on a row named for two schemes cannot. Splitting the row would
	//         need sourced values for five other libraries, so the disclosure
	//         carries it instead of a silently wrong mark.
	//   none  Falcon / FN-DSA, HQC, BIKE, Classic McEliece — absent from the 4.1
	//         default-provider algorithm list, which enumerates what that provider
	//         supports. Falcon was marked "experimental" here on oqs-provider's
	//         strength; OpenSSL's documentation does not mention it, so the mark is
	//         removed rather than kept on a third party's evidence.
	const rows: { scheme: string; cells: CellState[] }[] = [
		{ scheme: 'ML-KEM-768', cells: ['ship', 'ship', 'ship', 'ship', 'ship', 'ship'] },
		{ scheme: 'ML-DSA-65', cells: ['ship', 'ship', 'exp', 'ship', 'ship', 'exp'] },
		{ scheme: 'Falcon-512 (FN-DSA)', cells: ['ship', 'none', 'none', 'ship', 'none', 'planned'] },
		{ scheme: 'SLH-DSA-128f (SPHINCS+)', cells: ['ship', 'ship', 'none', 'ship', 'none', 'exp'] },
		{ scheme: 'HQC-128', cells: ['ship', 'none', 'none', 'exp', 'none', 'planned'] },
		{ scheme: 'Classic McEliece', cells: ['ship', 'none', 'none', 'exp', 'none', 'planned'] },
		{ scheme: 'BIKE', cells: ['ship', 'none', 'none', 'exp', 'none', 'none'] },
		{ scheme: 'XMSS / LMS (stateful)', cells: ['ship', 'exp', 'none', 'ship', 'none', 'ship'] },
	];

	const cellMarkup = (s: CellState) => {
		const cls =
			s === 'ship'
				? 'impl-ship'
				: s === 'exp'
					? 'impl-exp'
					: s === 'planned'
						? 'impl-planned'
						: 'impl-none';
		const label =
			s === 'ship' ? 'shipped' : s === 'exp' ? 'experimental' : s === 'planned' ? 'planned' : '—';
		const glyph = s === 'ship' ? '✓' : s === 'exp' ? '◔' : s === 'planned' ? '·' : '—';
		return `<td class="impl-cell"><span class="impl-glyph ${cls}" title="${label}">${glyph}</span></td>`;
	};

	const body = rows
		.map(
			(r) =>
				`<tr><td><strong>${r.scheme}</strong></td>${r.cells.map(cellMarkup).join('')}</tr>`,
		)
		.join('');

	section.innerHTML = `
    <div class="section-heading-row">
      <div>
        <p class="section-kicker">In practice</p>
        <h2>Where Each Scheme Actually Ships</h2>
        <p class="section-footnote">
          Approximate status as of mid-2026 — check each library's current changelog before
          depending on these. The OpenSSL column was checked against OpenSSL's own documentation
          on 15 November 2026; see the note below the table. <span class="impl-key"><span class="impl-glyph impl-ship">✓</span> shipped ·
          <span class="impl-glyph impl-exp">◔</span> experimental / behind a flag ·
          <span class="impl-glyph impl-planned">·</span> planned ·
          <span class="impl-glyph impl-none">—</span> not yet</span>
        </p>
      </div>
    </div>
    <!-- WCAG 2.1.1 — see the note on the head-to-head table. -->
    <div class="table-shell" role="region" tabindex="0" aria-label="Which libraries ship which scheme">
      <table class="math-table impl-table">
        <thead>
          <tr><th>Scheme</th>${LIBS.map((l) => `<th>${l}</th>`).join('')}</tr>
        </thead>
        <tbody>${body}</tbody>
      </table>
    </div>
    <p class="section-footnote impl-footnote">
      <strong>OpenSSL column reviewed 15 November 2026</strong> against OpenSSL's own release notes and
      man pages. OpenSSL 3.5.0 (8 April 2025) added ML-KEM, ML-DSA and SLH-DSA, and 3.6.0 (1 October 2025)
      &ldquo;Added LMS signature verification support as per SP 800-208&rdquo;; the OpenSSL 4.1 default provider
      lists all three plus LMS. It lists no Falcon / FN-DSA, HQC, BIKE, Classic McEliece or XMSS, so those cells
      read &ldquo;not yet&rdquo; — a scheme you can only reach through the third-party OQS provider is not OpenSSL
      support, and the Falcon mark that rested on it has been removed. The stateful row carries a half-truth no
      single glyph can: of XMSS and LMS, OpenSSL implements only LMS, only <em>verification</em>
      (&ldquo;The OpenSSL providers only support LMS signature verification&rdquo;), and only in a build configured
      with <code>enable-lms</code>, which is &ldquo;disabled by default at compile-time&rdquo;. BoringSSL added
      <a href="https://boringssl.googlesource.com/boringssl/+/7fb4d3da5082225c7180267e9daad291887ce982">X25519MLKEM768 for TLS on August 27, 2024</a>.
      <a href="https://new.chromium.org/Home/chromium-security/quarterly-updates/#q4-2024">Chrome 131</a>
      switched to hybrid ML-KEM after the earlier experimental X25519 and draft Kyber hybrid. liboqs and the OQS provider are the most complete reference. For Java/.NET,
      BouncyCastle has the broadest direct support. <a href="https://openquantumsafe.org" target="_blank" rel="noopener noreferrer">openquantumsafe.org</a>
      tracks current status with version numbers.
    </p>
  `;

	return section;
}

// --- Section: live Lamport one-time signature (real SubtleCrypto SHA-256) -
// Lamport (1979) is the simplest possible hash-based signature. Per bit of
// message digest, the signer reveals one of two pre-committed 32-byte secrets.
// Verifying = hashing each revealed secret and matching it against the public
// half. This entire section runs real SHA-256 in the browser — students can
// open devtools, set a breakpoint, inspect actual bytes.
//
// One-time only: signing two messages reveals both halves at every position
// where the digests differ, which is the whole point of XMSS/LMS/SPHINCS+
// wrapping a one-time signature — LM-OTS, WOTS+ — in a Merkle / hypertree.
//
// The Lamport keygen/sign/verify primitives and the bit-indexing helper live
// in ./crypto.ts and are shared verbatim with the unit tests — the demo below
// runs exactly the code the KATs cover.

function shortHex(bytes: Uint8Array, n = 4): string {
	let out = '';
	for (let i = 0; i < Math.min(n, bytes.length); i++) out += bytes[i].toString(16).padStart(2, '0');
	return out + (bytes.length > n ? '…' : '');
}

function renderLamportDemo(): HTMLElement {
	const section = el('section', 'lab-section');

	section.innerHTML = `
    <div class="section-heading-row">
      <div>
        <p class="section-kicker">Real crypto, live</p>
        <h2>One-Time Signatures in Your Browser</h2>
        <p class="section-footnote">
          Lamport (1979), a hash-based one-time signature, uses real SHA-256 here. The 256-cell grid shows which key halves the signatures actually revealed. Checking an edited message leaves that evidence in place. Generate a fresh Lamport key for each ordinary signature. SLH-DSA uses WOTS+ in its hypertree, and stateful XMSS and LMS track which leaves have been used.
        </p>
      </div>
    </div>

    <div class="lamport-controls">
      <button type="button" id="lamport-gen" class="lamport-btn lamport-btn--primary">Generate keypair</button>
      <label class="lamport-msg-wrap">
        <span class="hero-metric-label">Message</span>
        <input type="text" id="lamport-msg" value="Hello, post-quantum world!" maxlength="200" />
      </label>
      <button type="button" id="lamport-sign" class="lamport-btn" disabled>Sign</button>
      <button type="button" id="lamport-verify" class="lamport-btn" disabled>Verify</button>
      <button type="button" id="lamport-tamper" class="lamport-btn lamport-btn--warn" disabled>Tamper &amp; verify</button>
    </div>
    <p class="lamport-sub-copy" id="lamport-key-state" role="status">Generate a keypair to sign a message.</p>

    <div class="lamport-stats">
      <div class="rec-line"><span class="rec-line-label">Private key</span><span class="rec-line-value mono-inline" id="lamport-priv">— · click "Generate" to start</span></div>
      <div class="rec-line"><span class="rec-line-label">Public key</span><span class="rec-line-value mono-inline" id="lamport-pub">—</span></div>
      <div class="rec-line"><span class="rec-line-label">Message digest</span><span class="rec-line-value mono-inline" id="lamport-digest">—</span></div>
      <div class="rec-line"><span class="rec-line-label">Signature</span><span class="rec-line-value mono-inline" id="lamport-sig">—</span></div>
      <div class="rec-line"><span class="rec-line-label">Verify</span><span class="rec-line-value" id="lamport-result" role="status">—</span></div>
    </div>

    <p class="section-kicker" style="margin-top:18px">Per-bit reveal pattern (256 bits of SHA-256 digest)</p>
    <div class="lamport-grid" id="lamport-grid" role="img" aria-label="Per-bit reveal grid"></div>
    <p class="lamport-grid-summary" id="lamport-grid-summary" role="status" aria-live="polite">No signature yet — nothing revealed.</p>

    <div class="lamport-reuse" id="lamport-reuse">
      <h3 class="lamport-sub-h">Break the "one-time" rule</h3>
      <p class="lamport-sub-copy">
        Sign a <em>second</em> message with the same keypair. At every bit position where the two
        digests differ, the signer hands over both private halves — and from then on an attacker can
        answer either bit at that position. The counts below are read off the two digests this page
        just computed, not asserted.
      </p>
      <div class="lamport-controls">
        <label class="lamport-msg-wrap">
          <span class="hero-metric-label">Second message</span>
          <input type="text" id="lamport-msg2" value="Pay Mallory 1000000" maxlength="200" />
        </label>
        <button type="button" id="lamport-sign2" class="lamport-btn lamport-btn--warn" disabled>Sign a second message</button>
      </div>
      <div class="lamport-stats">
        <div class="rec-line"><span class="rec-line-label">Digest #2</span><span class="rec-line-value mono-inline" id="lamport-digest2">—</span></div>
        <div class="rec-line"><span class="rec-line-label">Positions leaking BOTH halves</span><span class="rec-line-value mono-inline" id="lamport-leak-both">—</span></div>
        <div class="rec-line"><span class="rec-line-label">Positions still one-sided</span><span class="rec-line-value mono-inline" id="lamport-leak-one">—</span></div>
        <div class="rec-line"><span class="rec-line-label">Forgery grind after this leak</span><span class="rec-line-value mono-inline" id="lamport-forge-work">—</span></div>
      </div>
      <p class="lamport-sub-copy" id="lamport-leak-note">
        The grid recolours after the second signature: outlined cells are the positions where the
        attacker now holds both preimages.
      </p>
    </div>

    <div class="lamport-forge" id="lamport-forge">
      <h3 class="lamport-sub-h">Now actually forge one — at a toy width</h3>
      <p class="lamport-sub-copy">
        At the full 256-bit width the grind above is out of reach, so the forgery below runs the
        <strong>same</strong> <code>lamportKeygen / lamportSign / lamportVerify</code> functions over a
        deliberately truncated digest — the first <span class="mono-inline" id="forge-width-label">12</span>
        bits of SHA-256 instead of all 256 (that is a <span class="mono-inline" id="forge-width-note">12</span>-bit
        instance — smaller than a lottery ticket). <strong>This is a toy scale, stated plainly:</strong> a real
        Lamport instance is never this narrow. Everything else is unchanged, and the acceptance verdict
        comes from the real verifier, not from the attack code.
      </p>
      <div class="lamport-controls" role="group" aria-label="Toy digest width">
        <span class="hs-preset-label">Digest width:</span>
        <button type="button" class="hs-preset is-active" data-forge-bits="12" aria-pressed="true">12 bits</button>
        <button type="button" class="hs-preset" data-forge-bits="16" aria-pressed="false">16 bits</button>
        <button type="button" class="hs-preset" data-forge-bits="20" aria-pressed="false">20 bits</button>
        <button type="button" id="lamport-forge-run" class="lamport-btn lamport-btn--primary">Run the key-reuse forgery</button>
      </div>
      <div class="lamport-stats">
        <div class="rec-line"><span class="rec-line-label">1 · Keypair</span><span class="rec-line-value mono-inline" id="forge-keygen">—</span></div>
        <div class="rec-line"><span class="rec-line-label">2 · Two signatures observed</span><span class="rec-line-value mono-inline" id="forge-observed">—</span></div>
        <div class="rec-line"><span class="rec-line-label">3 · Attacker's key material</span><span class="rec-line-value mono-inline" id="forge-leak">—</span></div>
        <div class="rec-line"><span class="rec-line-label">4 · Search for a covered message</span><span class="rec-line-value mono-inline" id="forge-search">—</span></div>
        <div class="rec-line"><span class="rec-line-label">5 · Real verifier on the forgery</span><span class="rec-line-value" id="forge-verdict">—</span></div>
        <div class="rec-line"><span class="rec-line-label">6 · Control: an uncovered message</span><span class="rec-line-value" id="forge-control">—</span></div>
      </div>
      <p class="lamport-sub-copy" id="forge-note">
        Step 6 is the check that keeps step 5 honest: the attacker picks a message the leak does
        <em>not</em> cover, fills the missing positions with the only halves they hold, and the same
        verifier rejects it.
      </p>
    </div>

    <p class="lamport-warn">
      <strong>One-time only.</strong> Stateful <a href="https://www.rfc-editor.org/rfc/rfc8391.html">XMSS</a>
      and <a href="https://www.rfc-editor.org/rfc/rfc8554.html#section-9.2">LMS</a> advance a leaf index.
      The signer must persist the updated index before returning a signature. A stale backup can reuse an index.
      Stateless <a href="https://doi.org/10.6028/NIST.FIPS.205">SLH-DSA</a> uses hash-derived addresses
      and a few-time FORS construction. Its security analysis accounts for repeated selections.
    </p>
  `;

	const grid = section.querySelector('#lamport-grid') as HTMLElement;
	for (let i = 0; i < 256; i++) {
		const cell = el('span', 'lc');
		cell.dataset.idx = String(i);
		grid.appendChild(cell);
	}

	let kp: LamportKeypair | null = null;
	let lastSig: LamportSignature | null = null;
	let lastSigMsg: string | null = null;
	// Attacker's view of the keypair, accumulated from whatever signatures this
	// page has published. Reset on every keygen — a fresh keypair leaks nothing.
	let leak: LeakedKey = emptyLeak(256);
	let digest1: Uint8Array | null = null;

	const genBtn = section.querySelector('#lamport-gen') as HTMLButtonElement;
	const signBtn = section.querySelector('#lamport-sign') as HTMLButtonElement;
	const verifyBtn = section.querySelector('#lamport-verify') as HTMLButtonElement;
	const tamperBtn = section.querySelector('#lamport-tamper') as HTMLButtonElement;
	const sign2Btn = section.querySelector('#lamport-sign2') as HTMLButtonElement;
	const msgIn = section.querySelector('#lamport-msg') as HTMLInputElement;
	const msg2In = section.querySelector('#lamport-msg2') as HTMLInputElement;
	const gridSummary = section.querySelector('#lamport-grid-summary') as HTMLElement;
	const keyState = section.querySelector('#lamport-key-state') as HTMLElement;
	const verifyResult = section.querySelector('#lamport-result') as HTMLElement;
	const leakNote = section.querySelector('#lamport-leak-note') as HTMLElement;
	const initialLeakNote = leakNote.textContent;

	function paintDigestGrid(digest: Uint8Array | null, sigPresent: boolean, animate = false): void {
		const cells = grid.querySelectorAll<HTMLElement>('.lc');
		const stats = leakStats(leak);
		for (let i = 0; i < 256; i++) {
			const cell = cells[i];
			if (!digest) {
				cell.className = 'lc';
				cell.style.transitionDelay = '';
				cell.removeAttribute('title');
				continue;
			}
			const bit = bitAt(digest, i);
			const both = leak[i][0] !== null && leak[i][1] !== null;
			// Staggered reveal: paint cells left-to-right, top-to-bottom over ~600 ms.
			cell.style.transitionDelay = animate ? `${i * 2}ms` : '';
			cell.className = `lc lc--bit${bit} ${sigPresent ? 'lc--revealed' : ''} ${both ? 'lc--both' : ''}`;
			cell.title = both
				? `bit ${i}: both halves leaked — attacker can sign 0 or 1 here`
				: `bit ${i}: ${bit}${sigPresent ? ' — secret #' + bit + ' revealed' : ''}`;
		}
		const label = !digest
			? 'No signature yet — nothing revealed.'
			: stats.both > 0
				? `${stats.both} of 256 positions leak both private halves (outlined); ${stats.one} still leak only one.`
				: `${stats.one} of 256 positions have exactly one private half revealed; no position leaks both.`;
		grid.setAttribute('aria-label', `Per-bit reveal grid. ${label}`);
		gridSummary.textContent = label;
	}

	function resetLeakReadouts(): void {
		for (const id of [
			'#lamport-digest2',
			'#lamport-leak-both',
			'#lamport-leak-one',
			'#lamport-forge-work',
		]) {
			(section.querySelector(id) as HTMLElement).textContent = '—';
		}
	}

	async function doGen(): Promise<void> {
		if (genBtn.disabled) return;
		const restoreFocus = document.activeElement === genBtn;
		genBtn.disabled = true;
		signBtn.disabled = true;
		verifyBtn.disabled = true;
		tamperBtn.disabled = true;
		sign2Btn.disabled = true;
		genBtn.textContent = 'Generating…';
		keyState.textContent = 'Generating a fresh keypair…';
		kp = null;
		lastSig = null;
		lastSigMsg = null;
		leak = emptyLeak(256);
		digest1 = null;
		resetLeakReadouts();
		leakNote.textContent = initialLeakNote;
		for (const id of ['#lamport-priv', '#lamport-pub', '#lamport-digest', '#lamport-sig']) {
			(section.querySelector(id) as HTMLElement).textContent = '—';
		}
		verifyResult.textContent = '—';
		verifyResult.className = 'rec-line-value';
		paintDigestGrid(null, false);
		const t0 = performance.now();
		try {
			kp = await lamportKeygen();
			const dt = performance.now() - t0;
			(section.querySelector('#lamport-priv') as HTMLElement).textContent =
				`16,384 B · pos[0][0] = 0x${shortHex(kp.priv[0][0])} · keygen ${dt.toFixed(0)} ms`;
			(section.querySelector('#lamport-pub') as HTMLElement).textContent =
				`16,384 B · pos[0][0] = SHA-256(secret) = 0x${shortHex(kp.pub[0][0])}`;
			keyState.textContent = 'Fresh key ready for one ordinary signature.';
			signBtn.disabled = false;
		} catch {
			keyState.textContent = 'Key generation could not finish. Try Generate keypair again.';
		} finally {
			genBtn.disabled = false;
			genBtn.textContent = 'Generate keypair';
			if (restoreFocus && document.activeElement === document.body) genBtn.focus({ preventScroll: true });
		}
	}

	async function doSign(): Promise<void> {
		if (!kp || lastSig || genBtn.disabled) return;
		const signHadFocus = document.activeElement === signBtn;
		signBtn.disabled = true;
		genBtn.disabled = true;
		const msg = msgIn.value;
		const t0 = performance.now();
		const signed = await lamportSign(kp, msg).catch(() => null);
		const continueFromSign = signHadFocus
			&& (document.activeElement === document.body || document.activeElement === signBtn);
		genBtn.disabled = false;
		if (!signed) {
			keyState.textContent = 'Signing failed. Generate a fresh keypair before trying again.';
			if (continueFromSign) genBtn.focus();
			return;
		}
		const { sig, digest } = signed;
		const dt = performance.now() - t0;
		lastSig = sig;
		lastSigMsg = msg;
		// Only a freshly generated key can enter the ordinary signing path.
		leak = absorbSignature(emptyLeak(256), digest, sig);
		digest1 = digest;
		resetLeakReadouts();
		sign2Btn.disabled = false;
		(section.querySelector('#lamport-digest') as HTMLElement).textContent =
			`SHA-256("${msg.length > 24 ? msg.slice(0, 24) + '…' : msg}") = 0x${shortHex(digest, 16)}`;
		(section.querySelector('#lamport-sig') as HTMLElement).textContent =
			`8,192 B · 256 revealed secrets · sign ${dt.toFixed(0)} ms`;
		(section.querySelector('#lamport-result') as HTMLElement).textContent = '—';
		(section.querySelector('#lamport-result') as HTMLElement).className = 'rec-line-value';
		paintDigestGrid(digest, true, true);
		verifyBtn.disabled = false;
		tamperBtn.disabled = false;
		keyState.textContent = 'This classroom key has signed once. Generate a fresh keypair to sign another message.';
		if (continueFromSign) verifyBtn.focus();
	}

	async function doVerify(msgOverride?: string): Promise<void> {
		if (!kp || !lastSig || genBtn.disabled) return;
		verifyBtn.disabled = true;
		tamperBtn.disabled = true;
		genBtn.disabled = true;
		// Verify against what the user is *looking at* — the text box. Falling
		// back to lastSigMsg would mask manual edits and report ✓ for a message
		// the user has since changed, which defeats the point of the demo. The
		// Tamper button still drives doVerify(tampered) explicitly.
		const msg = msgOverride ?? msgIn.value;
		const t0 = performance.now();
		verifyResult.textContent = 'Checking the displayed message…';
		verifyResult.className = 'rec-line-value';
		const verification = await lamportVerify(kp.pub, msg, lastSig).catch(() => null);
		genBtn.disabled = false;
		verifyBtn.disabled = false;
		tamperBtn.disabled = false;
		if (msg !== msgIn.value) return;
		if (!verification) {
			verifyResult.textContent = 'Verification could not finish. Try Verify again.';
			return;
		}
		const { ok, digest } = verification;
		const dt = performance.now() - t0;
		const edited = lastSigMsg !== null && msg !== lastSigMsg;
		verifyResult.textContent = ok
			? `✓ valid · 256 SHA-256 comparisons in ${dt.toFixed(0)} ms`
			: edited
				? `✗ INVALID · message edited since signing (digest 0x${shortHex(digest)} ≠ signing digest)`
				: `✗ INVALID · digest 0x${shortHex(digest)} ≠ signing digest`;
		verifyResult.className = `rec-line-value ${ok ? 'lamport-ok' : 'lamport-bad'}`;
	}

	async function doTamper(): Promise<void> {
		if (lastSigMsg === null) return;
		// Flip the last character of the *currently displayed* message — keeps
		// the box and the verifier in lockstep so the user can see the change.
		const orig = msgIn.value;
		const tampered = orig.length
			? orig.slice(0, -1) + String.fromCharCode(orig.charCodeAt(orig.length - 1) ^ 1)
			: 'x';
		msgIn.value = tampered;
		await doVerify(tampered);
	}

	// Sign a second message under the same key — the mistake the whole hash-based
	// signature literature is organised around avoiding. Every number reported
	// here is derived from the two digests actually computed in this call.
	async function doSignSecond(): Promise<void> {
		if (!kp || !digest1) return;
		sign2Btn.disabled = true;
		const msg2 = msg2In.value;
		const { sig: sig2, digest: d2 } = await lamportSign(kp, msg2);
		leak = absorbSignature(leak, d2, sig2);
		const differing = differingBits(digest1, d2, 256);
		const stats = leakStats(leak);
		const work = forgeWorkBits(leak);
		(section.querySelector('#lamport-digest2') as HTMLElement).textContent =
			`SHA-256("${msg2.length > 24 ? msg2.slice(0, 24) + '…' : msg2}") = 0x${shortHex(d2, 16)}`;
		(section.querySelector('#lamport-leak-both') as HTMLElement).textContent =
			`${stats.both} of 256 · digests differ at ${differing.length} positions`;
		(section.querySelector('#lamport-leak-one') as HTMLElement).textContent =
			`${stats.one} of 256 · attacker must match these exactly`;
		(section.querySelector('#lamport-forge-work') as HTMLElement).textContent =
			Number.isFinite(work)
				? `≈ 2^${work} SHA-256 evaluations (was 2^256 after one signature)`
				: 'impossible — some position leaks nothing';
		(section.querySelector('#lamport-leak-note') as HTMLElement).innerHTML =
			`Two signatures dropped the forgery grind from <strong>2<sup>256</sup></strong> to ` +
			`<strong>2<sup>${work}</sup></strong> hashes — a colossal loss, and still far out of reach ` +
			`of a browser tab. That is why the forgery below runs at a toy width: not because the ` +
			`attack is different, but because ${work} bits of grinding is not something you watch happen. ` +
			`Outlined cells in the grid are the ${stats.both} positions where both halves are now public.`;
		paintDigestGrid(d2, true, true);
		sign2Btn.disabled = false;
	}

	genBtn.addEventListener('click', () => void doGen());
	signBtn.addEventListener('click', () => void doSign());
	verifyBtn.addEventListener('click', () => void doVerify());
	tamperBtn.addEventListener('click', () => void doTamper());
	sign2Btn.addEventListener('click', () => void doSignSecond());
	msgIn.addEventListener('input', () => {
		if (!lastSig) return;
		verifyResult.textContent = 'Message edited. Verify it against the existing signature, or generate a fresh keypair.';
		verifyResult.className = 'rec-line-value';
	});

	// ---- toy-width forgery lab -------------------------------------------
	// Same primitives, narrower digest. The point is that nothing in the attack
	// is special-cased: the forged signature is handed to lamportVerify, the
	// identical function the 256-bit panel above calls, and the verdict printed
	// is whatever that function returns.
	let forgeBits = 12;
	const forgeRunBtn = section.querySelector('#lamport-forge-run') as HTMLButtonElement;
	const setText = (sel: string, text: string, cls?: string): void => {
		const node = section.querySelector(sel) as HTMLElement;
		node.textContent = text;
		if (cls !== undefined) node.className = `rec-line-value ${cls}`;
	};

	section.addEventListener('click', (e) => {
		const btn = (e.target as HTMLElement).closest('[data-forge-bits]') as HTMLButtonElement | null;
		if (!btn) return;
		forgeBits = Number(btn.dataset.forgeBits);
		section.querySelectorAll<HTMLElement>('[data-forge-bits]').forEach((b) => {
			const on = b === btn;
			b.classList.toggle('is-active', on);
			b.setAttribute('aria-pressed', String(on));
		});
		(section.querySelector('#forge-width-label') as HTMLElement).textContent = String(forgeBits);
		(section.querySelector('#forge-width-note') as HTMLElement).textContent = String(forgeBits);
	});

	async function runForgery(): Promise<void> {
		forgeRunBtn.disabled = true;
		forgeRunBtn.textContent = 'Running…';
		const w = forgeBits;
		setText('#forge-verdict', '—', '');
		setText('#forge-control', '—', '');

		const toyKp = await lamportKeygen(w);
		setText('#forge-keygen', `${w}-bit Lamport · ${2 * w} secrets of 32 B · pub = ${2 * w} SHA-256 commitments`);

		const m1 = 'invoice 0001 — pay Acme Ltd 250.00';
		const m2 = 'invoice 0002 — pay Acme Ltd 310.00';
		const s1 = await lamportSign(toyKp, m1);
		const s2 = await lamportSign(toyKp, m2);
		const differing = differingBits(s1.digest, s2.digest, w);
		setText(
			'#forge-observed',
			`"${m1}" and "${m2}" — truncated digests differ at ${differing.length} of ${w} positions`,
		);

		let toyLeak = absorbSignature(emptyLeak(w), s1.digest, s1.sig);
		toyLeak = absorbSignature(toyLeak, s2.digest, s2.sig);
		const stats = leakStats(toyLeak);
		const work = forgeWorkBits(toyLeak);
		setText(
			'#forge-leak',
			`both halves at ${stats.both} positions · one half at ${stats.one} · expected grind ≈ 2^${work} = ${Math.round(2 ** work).toLocaleString()} hashes`,
		);

		// Budget generously relative to the work this specific leak implies, and
		// report an exhausted budget as an exhausted budget.
		const budget = Math.min(300_000, Math.max(8192, 64 * 2 ** work));
		const t0 = performance.now();
		const forged = await forgeFromLeak(toyLeak, 'FORGED — pay Mallory 1000000.00 #', budget);
		const dt = performance.now() - t0;

		if (!forged.found) {
			setText(
				'#forge-search',
				`no covered message in ${forged.tries.toLocaleString()} candidates (${dt.toFixed(0)} ms) — budget exhausted`,
			);
			setText('#forge-verdict', '— no forgery produced, so nothing to verify', 'lamport-bad');
			setText('#forge-control', '—', '');
			forgeRunBtn.disabled = false;
			forgeRunBtn.textContent = 'Run the key-reuse forgery';
			return;
		}

		setText(
			'#forge-search',
			`hit after ${forged.tries.toLocaleString()} candidate hashes (${dt.toFixed(0)} ms): "${forged.message}"`,
		);

		const check = await lamportVerify(toyKp.pub, forged.message!, forged.sig!);
		setText(
			'#forge-verdict',
			check.ok
				? `✓ ACCEPTED — lamportVerify() returned true on a message the key holder never signed`
				: `✗ rejected — the forgery did not verify`,
			check.ok ? 'lamport-ok' : 'lamport-bad',
		);

		// Control / failure path: a message the leak does NOT cover. The attacker
		// substitutes the only half they hold at the uncovered positions; the real
		// verifier catches every one of them, because SHA-256(wrong secret) is not
		// the committed hash.
		let control: { msg: string; sig: LamportSignature; subs: number } | null = null;
		for (let n = 0; n < 5000 && !control; n++) {
			const msg = `CONTROL — uncovered candidate #${n}`;
			const digest = await digestMessage(msg);
			if (digestCoveredBy(toyLeak, digest)) continue;
			const sig: LamportSignature = [];
			let subs = 0;
			for (let i = 0; i < w; i++) {
				const want = bitAt(digest, i);
				const have = toyLeak[i][want];
				if (have) {
					sig.push(have);
				} else {
					subs++;
					sig.push(toyLeak[i][want === 0 ? 1 : 0] as Uint8Array);
				}
			}
			control = { msg, sig, subs };
		}

		if (!control) {
			setText('#forge-control', 'every candidate was covered — no uncovered control available', '');
		} else {
			const controlCheck = await lamportVerify(toyKp.pub, control.msg, control.sig);
			setText(
				'#forge-control',
				controlCheck.ok
					? `✓ accepted — unexpected; the control message was covered after all`
					: `✗ REJECTED — "${control.msg}" needed ${control.subs} half${control.subs === 1 ? '' : 's'} the attacker does not hold; the same verifier refuses it`,
				controlCheck.ok ? 'lamport-bad' : 'lamport-ok',
			);
		}

		forgeRunBtn.disabled = false;
		forgeRunBtn.textContent = 'Run the key-reuse forgery';
	}

	forgeRunBtn.addEventListener('click', () => void runForgery());

	return section;
}

// --- Section: stack recommender -------------------------------------------
type Need = 'both' | 'kem' | 'sig';
type Priority = 'primary' | 'diversity' | 'output' | 'pk';

interface Recommendation {
	kem?: string;
	sig?: string;
	hybrid: boolean;
	rationale: string;
	caveat?: string;
}

const NEEDS: { id: Need; label: string; description: string }[] = [
	{ id: 'both', label: 'Both', description: 'KEM + signature (TLS-style stack)' },
	{ id: 'kem', label: 'KEM only', description: 'Just key establishment' },
	{ id: 'sig', label: 'Signature only', description: 'Just digital signatures' },
];

const PRIORITIES: { id: Priority; label: string; description: string }[] = [
	{ id: 'primary', label: 'NIST primary', description: 'Default for most production systems' },
	{ id: 'diversity', label: 'Algorithmic diversity', description: 'Hedge against lattice problems being weakened' },
	{ id: 'output', label: 'Compact output', description: 'Compare ciphertext or signature sizes' },
	{ id: 'pk', label: 'Compact public key', description: 'Compare public-key sizes' },
];

// FIPS 205 §11, Table 2 specifies these sizes for both SHA2 and SHAKE.
const slhDsa128Tradeoff = 'The selected 128f profile targets faster signing and has 17,088-byte signatures. The smaller-signature 128s uses the same 32-byte public-key size and 7,856-byte signatures.';

const RECOMMENDATIONS: Record<string, Recommendation> = {
	'both:primary': {
		kem: 'ML-KEM-768 (Kyber)',
		sig: 'ML-DSA-65 (Dilithium)',
		hybrid: true,
		rationale: 'This example combines NIST’s lattice-based KEM and signature standards (FIPS 203 and 204). A protocol’s migration profile determines whether it uses a classical hybrid.',
	},
	'both:diversity': {
		kem: 'HQC-128',
		sig: 'SLH-DSA-128f (SPHINCS+)',
		hybrid: true,
		rationale: 'This comparison combines the code-based HQC candidate selected by NIST in 2025 with the hash-based SLH-DSA standard (FIPS 205). They use different assumptions from lattice-based schemes. HQC is still awaiting a published NIST standard.',
		caveat: slhDsa128Tradeoff,
	},
	'both:output': {
		kem: 'ML-KEM-768 (Kyber)',
		sig: 'Falcon-512',
		hybrid: false,
		rationale: 'Falcon-512 illustrates the smaller padded signature (about 666 bytes) among the choices in this calculator. It is paired here with ML-KEM-768 for comparison. FIPS 206 is still in development.',
		caveat: 'Falcon signing requires careful timing and physical-leakage hardening: ePrint 2026/2124 reports power-trace key recovery on PQClean/ARM Cortex-M4. This preprint is target-specific, not a generic break of Falcon.',
	},
	'both:pk': {
		kem: 'ML-KEM-768 (Kyber)',
		sig: 'SLH-DSA-128f (SPHINCS+)',
		hybrid: false,
		rationale: 'SLH-DSA-128f has a 32-byte public key and ML-KEM-768 has a 1,184-byte encapsulation key. These are the raw sizes before protocol encoding.',
		caveat: slhDsa128Tradeoff,
	},
	'kem:primary': {
		kem: 'ML-KEM-768 (Kyber)',
		hybrid: true,
		rationale: 'NIST’s primary KEM (FIPS 203). Lattice-based, fast, with kilobyte-scale keys.',
	},
	'kem:diversity': {
		kem: 'HQC-128',
		hybrid: true,
		rationale: 'HQC is a code-based KEM selected by NIST in 2025. It illustrates a different family from ML-KEM. Its NIST standard is still forthcoming.',
	},
	'kem:output': {
		kem: 'ML-KEM-768 (Kyber)',
		hybrid: true,
		rationale: 'ML-KEM-768 is the FIPS 203 example used in this calculator. It produces a 1,088-byte ciphertext before protocol overhead.',
		caveat: 'Classic McEliece 348864 has a 96-byte ciphertext and a 255 KiB public key. BSI advises against using it in new developments or when planning new cryptographic applications.',
	},
	'kem:pk': {
		kem: 'ML-KEM-768 (Kyber)',
		hybrid: true,
		rationale: 'ML-KEM-768 has a 1,184-byte encapsulation key. FIPS 203 also specifies ML-KEM-512 with an 800-byte key and a different security category.',
	},
	'sig:primary': {
		sig: 'ML-DSA-65 (Dilithium)',
		hybrid: true,
		rationale: 'NIST’s primary signature (FIPS 204). Lattice-based, fast verification, kilobyte-scale signatures.',
	},
	'sig:diversity': {
		sig: 'SLH-DSA-128f (SPHINCS+)',
		hybrid: true,
		rationale: 'Hash-based, stateless, minimal cryptographic assumptions. The conservative signature backup.',
		caveat: slhDsa128Tradeoff,
	},
	'sig:output': {
		sig: 'Falcon-512',
		hybrid: false,
		rationale: 'Falcon-512 illustrates compact signatures at about 666 bytes in the padded encoding. NIST selected Falcon for standardization. FIPS 206 is still in development.',
		caveat: 'If your application requires a published NIST standard today, compare ML-DSA and SLH-DSA.',
	},
	'sig:pk': {
		sig: 'SLH-DSA-128f (SPHINCS+)',
		hybrid: false,
		rationale: 'SLH-DSA-128f uses a 32-byte public key, the raw size for its FIPS 205 parameter set.',
		caveat: slhDsa128Tradeoff,
	},
};

function renderRecommender(): HTMLElement {
	const section = el('section', 'lab-section');

	section.innerHTML = `
    <div class="section-heading-row">
      <div>
        <p class="section-kicker">Pick a stack</p>
        <h2>What Should You Use?</h2>
        <p class="section-footnote">Two questions, one recommendation. Use it as a starting point, not a verdict — your protocol, threat model, and library support matter too.</p>
        <p class="section-footnote"><a href="https://csrc.nist.gov/projects/post-quantum-cryptography/post-quantum-cryptography-standardization">NIST status of selected algorithms</a> · <a href="https://www.bsi.bund.de/DE/Service-Navi/Presse/Alle-Meldungen-News/Meldungen/2026/Classic-McEliece_261001.html">BSI guidance on Classic McEliece</a></p>
      </div>
    </div>

    <div class="rec-grid">
      <div class="rec-question">
        <p class="hero-metric-label" id="rec-need-label">What do you need?</p>
        <div class="rec-chips" data-group="need" role="radiogroup" aria-labelledby="rec-need-label"></div>
      </div>
      <div class="rec-question">
        <p class="hero-metric-label" id="rec-priority-label">What matters most?</p>
        <div class="rec-chips" data-group="priority" role="radiogroup" aria-labelledby="rec-priority-label"></div>
      </div>
    </div>

    <div class="rec-result" id="rec-result"></div>
  `;

	const state: { need: Need; priority: Priority } = { need: 'both', priority: 'primary' };

	function chipFor<T extends string>(
		group: string,
		options: { id: T; label: string; description: string }[],
		current: T,
	): string {
		return options
			.map(
				(o) =>
					`<button type="button" role="radio" tabindex="${o.id === current ? 0 : -1}" aria-checked="${o.id === current}" class="rec-chip ${o.id === current ? 'is-active' : ''}" data-group="${group}" data-id="${o.id}"><span class="rec-chip-label">${o.label}</span><span class="rec-chip-desc">${o.description}</span></button>`,
			)
			.join('');
	}

	function paint(): void {
		(section.querySelector('[data-group="need"]') as HTMLElement).innerHTML = chipFor(
			'need',
			NEEDS,
			state.need,
		);
		(section.querySelector('[data-group="priority"]') as HTMLElement).innerHTML = chipFor(
			'priority',
			PRIORITIES,
			state.priority,
		);

		const key = `${state.need}:${state.priority}`;
		const r = RECOMMENDATIONS[key];
		const result = section.querySelector('#rec-result') as HTMLElement;

		const kemLine = r.kem ? `<div class="rec-line"><span class="rec-line-label">KEM</span><span class="rec-line-value">${r.kem}</span></div>` : '';
		const sigLine = r.sig ? `<div class="rec-line"><span class="rec-line-label">Signature</span><span class="rec-line-value">${r.sig}</span></div>` : '';
		const hybridLine = `<div class="rec-line"><span class="rec-line-label">Classical hybrid in example</span><span class="rec-line-value">${r.hybrid ? 'Included' : 'Off'}</span></div>`;
		const caveat = r.caveat ? `<p class="rec-caveat">⚠ ${r.caveat}</p>` : '';
		const tryButton =
			r.kem && r.sig
				? `<button type="button" class="rec-try" data-kem="${r.kem}" data-sig="${r.sig}" data-hybrid="${r.hybrid}">Try this combo in the calculator ↑</button>`
				: '';

		result.innerHTML = `
      <div class="rec-card">
        <p class="section-kicker">Recommendation</p>
        <div class="rec-lines">${kemLine}${sigLine}${hybridLine}</div>
        <p class="panel-copy rec-rationale">${r.rationale}</p>
        ${caveat}
        ${tryButton}
      </div>
    `;
	}

	paint();

	section.addEventListener('click', (e) => {
		const target = e.target as HTMLElement;
		const chip = target.closest('.rec-chip') as HTMLButtonElement | null;
		if (chip) {
			const group = chip.dataset.group!;
			const id = chip.dataset.id!;
			if (group === 'need') state.need = id as Need;
			else if (group === 'priority') state.priority = id as Priority;
			paint();
			section.querySelector<HTMLButtonElement>(`.rec-chip[data-group="${group}"][data-id="${id}"]`)?.focus();
			return;
		}
		const tryBtn = target.closest('.rec-try') as HTMLButtonElement | null;
		if (tryBtn) {
			window.dispatchEvent(
				new CustomEvent('pq-handshake-set', {
					detail: {
						kem: tryBtn.dataset.kem!,
						sig: tryBtn.dataset.sig!,
						hybrid: tryBtn.dataset.hybrid === 'true',
					},
				}),
			);
		}
	});
	wireRadioKeys(section);

	return section;
}

// --- Section 4: info tabs (educational deep-dive) -------------------------
function renderInfoTabs(): HTMLElement {
	const section = el('section', 'lab-section');

	// WCAG 1.4.10 — four columns of prose overflow the DOCUMENT at 380px
	// (516px of scrollWidth in a 380px viewport), so the table scrolls inside its
	// own container, and 2.1.1 then requires that container to be a focus target.
	const categoriesTable = `
		<div class="table-shell" role="region" tabindex="0" aria-label="NIST PQC security categories">
		<table class="math-table" style="min-width:0">
			<thead><tr><th>Cat</th><th>2016 reference estimate</th><th>Benchmark</th><th>Context</th></tr></thead>
			<tbody>${SECURITY_CATEGORIES.map(
				(c) =>
					`<tr><td><strong>${c.level}</strong></td><td class="mono-cell">${c.referenceEstimate}</td><td>${c.example}</td><td>${c.note}</td></tr>`,
			).join('')}</tbody>
		</table>
		</div>`;

	const panels: Record<string, string> = {
		Shor: `<p>Peter Shor\u2019s 1994 quantum algorithm factors integers and computes discrete logarithms in polynomial time. With a sufficiently capable fault-tolerant quantum computer, factoring threatens RSA and discrete logarithms threaten finite-field Diffie\u2013Hellman, ECDH and ECDSA. Isogeny-based schemes also use elliptic curves. They rely on different problems and require their own security analysis. <a href="https://csrc.nist.gov/pubs/ir/8547/final">NIST IR 8547</a> discusses the transition for affected algorithms.</p><p>Post-quantum families are chosen precisely because no efficient quantum algorithm is known for their underlying problems. <a href="https://arxiv.org/abs/quant-ph/9605043">Grover\u2019s algorithm</a> reduces the query count for idealized exhaustive key search and generic preimage search. Collision search is a different problem. Turning a query count into a resource estimate requires the cost of the search circuit and a depth budget.</p>${renderQuantumResources()}`,
		'Harvest now': `<p>Harvest now, decrypt later concerns traffic whose session keys depend on quantum-vulnerable key establishment, such as classical Diffie–Hellman. Someone can store the ciphertext and the public handshake today. A future quantum computer capable of breaking that exchange could use the recorded public handshake to reconstruct the session keys.</p><p>That risk makes migration urgent for data that must stay confidential for years. See <a href="https://csrc.nist.gov/pubs/ir/8547/final">NIST IR 8547</a> for the transition to post-quantum key establishment.</p>`,
		'Why lattices won': `<p>Lattice schemes hit the sweet spot: kilobyte-scale keys, fast operations, strong security reductions, and the rare ability to support KEMs, signatures, and homomorphic encryption from one foundation. NIST made ML-KEM and ML-DSA its primary standards for exactly this balance.</p><p>Code-based and hash-based families serve as conservative, algorithmically diverse backups. The multivariate finalist Rainbow and the isogeny fourth-round candidate SIKE were broken outright in 2022, underscoring why diversity matters.</p>`,
		Hybrids: `<p>A correctly constructed robust hybrid can preserve a specified security property when one component remains secure. Simply placing two algorithms together does not establish that guarantee. TLS deployments pairing X25519 with ML-KEM-768 are already widespread.</p><p>The argument depends on the combiner, authentication and downgrade protections. See the proof-wrapper dependency lesson below for a composition where changing only the signature is insufficient.</p>`,
		'NIST categories': `<p>NIST defines five security categories using symmetric attack benchmarks. The table separates each benchmark from the attack cost estimates in the <a href="https://csrc.nist.gov/CSRC/media/Projects/Post-Quantum-Cryptography/documents/call-for-proposals-final-dec-2016.pdf#page=17">December 2016 call, §4.A.5</a>.</p>${categoriesTable}<p style="margin-top:12px">The estimates in the AES rows use either classical gate counts or depth-limited quantum gate counts. <code>MAXDEPTH</code> caps the depth of a quantum circuit. The 2016 call considered values from 2^40 to 2^96. At 2^96 its quantum estimates evaluate to 2^74, 2^137 and 2^202 gates. These use a different metric from the classical estimates.</p><p style="margin-top:12px">Gate estimates can change with the cost model. The <a href="https://csrc.nist.gov/csrc/media/Projects/pqc-dig-sig/documents/call-for-proposals-dig-sig-sept-2022.pdf#page=17">2022 additional-signatures call</a> revised those AES quantum estimates. A security category is a benchmark comparison, and assessing it requires considering relevant classical and quantum attacks.</p>`,
	};

	const keys = Object.keys(panels);
	section.innerHTML = `
    <div class="section-heading-row">
      <div>
        <p class="section-kicker">Context</p>
        <h2>The Bigger Picture</h2>
      </div>
    </div>
    <div class="info-tabs" role="tablist" aria-label="Post-quantum context"></div>
    <div class="info-panels" id="info-panel" role="tabpanel" tabindex="0"></div>
  `;
	const tabRow = section.querySelector('.info-tabs') as HTMLElement;
	const panelHost = section.querySelector('.info-panels') as HTMLElement;

	const slug = (k: string) => `info-tab-${k.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

	const tabButtons = keys.map((k) => {
		const btn = el('button', 'tab-button', k);
		btn.type = 'button';
		btn.id = slug(k);
		btn.setAttribute('role', 'tab');
		btn.setAttribute('aria-controls', 'info-panel');
		btn.dataset.key = k;
		tabRow.appendChild(btn);
		return btn;
	});

	wireTablist(tabButtons, (btn) => {
		const key = btn.dataset.key!;
		panelHost.setAttribute('aria-labelledby', btn.id);
		panelHost.innerHTML = `<div class="info-panel">${panels[key]}</div>`;
	});

	return section;
}

// --- Section: glossary ----------------------------------------------------
function renderGlossary(): HTMLElement {
	const section = el('section', 'lab-section');

	const items = GLOSSARY.map(
		(g) => `
    <div class="glossary-item">
      <p class="glossary-term">${g.term}</p>
      <p class="panel-copy glossary-def">${g.def}</p>
    </div>`,
	).join('');

	section.innerHTML = `
    <div class="section-heading-row">
      <div>
        <p class="section-kicker">Glossary</p>
        <h2>Terms in One Line Each</h2>
        <p class="section-footnote">Quick reference for the jargon used elsewhere in the lab. The references inside each family panel point to the canonical sources.</p>
      </div>
    </div>
    <div class="glossary-grid">${items}</div>
  `;

	return section;
}

function renderFooter(): HTMLElement {
	const footer = el('footer', 'lab-section');
	const reviewed = '2026-10';
	footer.innerHTML = `
    <div class="footer-meta">
      <div class="footer-meta-item">
        <p class="hero-metric-label">Last reviewed</p>
        <p class="mono-inline">${reviewed}</p>
      </div>
      <div class="footer-meta-item">
        <p class="hero-metric-label">Data provenance</p>
        <p class="panel-copy">Parameter sizes drawn from NIST FIPS 203 / 204 / 205, the October 12, 2026 HQC specification, Falcon submission, and PQC round-4 specs. HQC cycles are from its 2026 optimized AVX2 benchmark on i7-11850H; other cycle counts are approximate reference-implementation figures. Implementation-status snapshot from each library's published changelog.</p>
      </div>
      <div class="footer-meta-item">
        <p class="hero-metric-label">Status</p>
        <p class="panel-copy">Educational use only. Figures are representative parameter sets \u2014 not deployment values. Use a vetted library (liboqs, BouncyCastle, .NET, BoringSSL) for production.</p>
      </div>
    </div>
    <p class="related-demos">Related demos:
      <a href="https://systemslibrarian.github.io/crypto-lab-kyber-vault/">crypto-lab-kyber-vault</a>,
      <a href="https://systemslibrarian.github.io/crypto-lab-dilithium-seal/">crypto-lab-dilithium-seal</a>,
      <a href="https://systemslibrarian.github.io/crypto-lab-sphincs-ledger/">crypto-lab-sphincs-ledger</a>,
      <a href="https://systemslibrarian.github.io/crypto-lab-mceliece-gate/">crypto-lab-mceliece-gate</a>,
      <a href="https://systemslibrarian.github.io/crypto-lab-hybrid-guide/">crypto-lab-hybrid-guide</a>
    </p>
    <p class="scripture">"So whether you eat or drink or whatever you do, do it all for the glory of God." \u2014 1 Corinthians 10:31</p>
  `;
	return footer;
}

// Audience modes give each reader a soft "priority view" of the page.
// "All" is the default. Each section declares which audiences it's primary
// for; non-primary sections fade slightly in focused modes, and primary
// sections get a subtle accent ribbon. Everything stays readable in every
// mode — this is reordering by emphasis, not by hiding.
type Audience = 'student' | 'engineer' | 'executive';

const SECTIONS: { id: string; label: string; render: () => HTMLElement; audience: Audience[] }[] = [
	{ id: 'section-families', label: 'Families', render: renderExplorer, audience: ['student', 'engineer', 'executive'] },
	{ id: 'section-recommend', label: 'Recommend', render: renderRecommender, audience: ['engineer', 'executive'] },
	{ id: 'section-handshake', label: 'Handshake', render: renderHandshakeCalculator, audience: ['engineer'] },
	{ id: 'section-lamport', label: 'Live sig', render: renderLamportDemo, audience: ['student'] },
	{ id: 'section-lattice', label: 'Lattice', render: renderLatticeViz, audience: ['student'] },
	{ id: 'section-isd', label: 'ISD bits', render: renderISDCalc, audience: ['student'] },
	{ id: 'section-sizes', label: 'Sizes', render: renderSizeChart, audience: ['engineer', 'executive'] },
	{ id: 'section-compare', label: 'Compare', render: renderTable, audience: ['engineer', 'executive'] },
	{ id: 'section-impl', label: 'Shipping', render: renderImplStatus, audience: ['engineer'] },
	{ id: 'section-timeline', label: 'Timeline', render: renderTimeline, audience: ['student', 'executive'] },
	{ id: 'section-context', label: 'Context', render: renderInfoTabs, audience: ['student'] },
	{ id: 'section-proof-wrapper', label: 'Proof wrappers', render: renderProofWrapper, audience: ['student', 'engineer', 'executive'] },
	{ id: 'section-glossary', label: 'Glossary', render: renderGlossary, audience: ['student'] },
	{ id: 'section-remember', label: 'Remember', render: renderRemember, audience: ['student', 'engineer', 'executive'] },
];

const AUDIENCE_STORAGE_KEY = 'pq-audience';

function readAudience(): 'all' | Audience {
	const v = localStorage.getItem(AUDIENCE_STORAGE_KEY);
	if (v === 'student' || v === 'engineer' || v === 'executive' || v === 'all') return v;
	return 'all';
}

function writeAudience(v: 'all' | Audience): void {
	localStorage.setItem(AUDIENCE_STORAGE_KEY, v);
	document.documentElement.setAttribute('data-audience', v);
	document.querySelectorAll<HTMLButtonElement>('[data-audience-btn]').forEach((b) => {
		const active = b.dataset.audienceBtn === v;
		b.classList.toggle('is-active', active);
		b.setAttribute('aria-pressed', String(active));
	});
}

export function mountApp(root: HTMLDivElement): void {
	const shell = el('div', 'page-shell');

	shell.append(renderHero());

	// WCAG 1.3.1 — everything between the hero and the footer is the page's
	// primary content, so it belongs in a main landmark.
	const mainRegion = el('main');
	mainRegion.append(renderStartHere(), renderPinnedDrawer(), renderStickyNav());

	for (const sec of SECTIONS) {
		const node = sec.render();
		node.id = sec.id;
		node.dataset.navLabel = sec.label;
		node.dataset.audience = sec.audience.join(' ');
		mainRegion.appendChild(node);
	}

	shell.appendChild(mainRegion);

	shell.appendChild(renderFooter());

	root.appendChild(shell);
	wireScrollReveals(shell);
	wireCopyLink(shell);
	wireStickyNav(shell);
	wireStartHereJumps(shell);
	wireAudience();
	const requestedSection = readHashParams().get('section');
	if (requestedSection && SECTIONS.some((section) => section.id === requestedSection)) {
		requestAnimationFrame(() => document.getElementById(requestedSection)?.scrollIntoView());
	}
}

function wireAudience(): void {
	writeAudience(readAudience());
	document.querySelectorAll<HTMLButtonElement>('[data-audience-btn]').forEach((btn) => {
		btn.addEventListener('click', () => {
			writeAudience(btn.dataset.audienceBtn as 'all' | Audience);
		});
	});
}

// Fade sections in as they scroll into view. Respects prefers-reduced-motion
// via CSS (the reveal styles short-circuit when the user prefers no motion).
function wireScrollReveals(shell: HTMLElement): void {
	const sections = Array.from(shell.querySelectorAll<HTMLElement>('.lab-section'));
	sections.forEach((s) => s.classList.add('reveal-pending'));
	const observer = new IntersectionObserver(
		(entries) => {
			entries.forEach((entry) => {
				if (entry.isIntersecting) {
					entry.target.classList.add('is-revealed');
					observer.unobserve(entry.target);
				}
			});
		},
		{ threshold: 0.08, rootMargin: '0px 0px -40px 0px' },
	);
	sections.forEach((s) => observer.observe(s));
}

function wireCopyLink(shell: HTMLElement): void {
	const button = shell.querySelector<HTMLButtonElement>('#copy-link');
	const status = shell.querySelector<HTMLElement>('#copy-link-status');
	if (!button || !status) return;
	const original = button.innerHTML;
	let busy = false;
	let resetTimer: ReturnType<typeof setTimeout> | undefined;

	const show = (text: string, label = text): void => {
		button.textContent = text;
		button.setAttribute('aria-label', label);
		status.textContent = label;
	};

	button.addEventListener('click', async () => {
		if (busy) return;
		const url = window.location.href;
		busy = true;
		clearTimeout(resetTimer);
		button.classList.remove('is-copied', 'is-failed');
		button.setAttribute('aria-disabled', 'true');
		show('Copying link');

		try {
			await navigator.clipboard.writeText(url);
			if (window.location.href === url) {
				show('Copied', 'Copied: the link to this view');
				button.classList.add('is-copied');
			} else {
				show('Earlier view copied');
			}
		} catch {
			show('Copy failed');
			button.classList.add('is-failed');
		} finally {
			busy = false;
			button.removeAttribute('aria-disabled');
		}

		resetTimer = setTimeout(() => {
			button.innerHTML = original;
			button.setAttribute('aria-label', 'Copy link to this view');
			button.classList.remove('is-copied', 'is-failed');
		}, 1600);
	});
}

// --- Pinned schemes drawer ------------------------------------------------
// Stays hidden until at least one scheme is pinned, then expands with chips +
// "clear all" + "apply to handshake calc" (the last only when pins include a
// usable KEM + Signature pair).
function renderPinnedDrawer(): HTMLElement {
	const drawer = el('div', 'pinned-drawer');
	drawer.setAttribute('aria-live', 'polite');

	function paint(): void {
		const pins = getPins();
		if (pins.size === 0) {
			drawer.hidden = true;
			drawer.innerHTML = '';
			return;
		}
		drawer.hidden = false;

		const items = Array.from(pins)
			.map((name) => {
				const found = findSchemeByName(name);
				if (!found) return '';
				return `
        <span class="pin-chip">
          <span class="pin-chip-fam">${found.family.name}</span>
          <span class="pin-chip-name">${name}</span>
          <button type="button" class="pin-chip-x" data-unpin="${name}" aria-label="Unpin ${name}"></button>
        </span>`;
			})
			.join('');

		// Find one KEM + one Signature to enable "Apply to handshake calc"
		let kemPin: string | undefined;
		let sigPin: string | undefined;
		for (const name of pins) {
			const f = findSchemeByName(name);
			if (!f) continue;
			if (f.scheme.kind === 'KEM' && !kemPin) kemPin = name;
			else if (f.scheme.kind === 'Signature' && !sigPin) sigPin = name;
		}
		const canApply = kemPin && sigPin;

		drawer.innerHTML = `
      <div class="pinned-drawer-inner">
        <p class="pinned-drawer-label">
          <span aria-hidden="true">📍</span>
          Pinned (${pins.size}) <span class="pinned-hint">— highlighted across the sizes chart and head-to-head table</span>
        </p>
        <div class="pinned-chips">${items}</div>
        <div class="pinned-actions">
          ${canApply ? `<button type="button" class="pin-apply" data-apply-kem="${kemPin}" data-apply-sig="${sigPin}">Apply to handshake calc ↓</button>` : ''}
          <button type="button" class="pin-clear">Clear all</button>
        </div>
      </div>
    `;
	}

	function focusExplorerTab(): void {
		document.querySelector<HTMLButtonElement>('.family-tabs [aria-selected="true"]')?.focus();
	}

	drawer.addEventListener('click', (e) => {
		const target = e.target as HTMLElement;
		const unpin = target.closest('[data-unpin]') as HTMLButtonElement | null;
		if (unpin) {
			const oldButtons = Array.from(drawer.querySelectorAll<HTMLButtonElement>('[data-unpin]'));
			const index = oldButtons.indexOf(unpin);
			togglePin(unpin.dataset.unpin!);
			const buttons = drawer.querySelectorAll<HTMLButtonElement>('[data-unpin]');
			if (buttons.length) buttons[Math.min(index, buttons.length - 1)].focus();
			else focusExplorerTab();
			return;
		}
		if (target.closest('.pin-clear')) {
			setPins(new Set());
			focusExplorerTab();
			return;
		}
		const apply = target.closest('[data-apply-kem]') as HTMLButtonElement | null;
		if (apply) {
			window.dispatchEvent(
				new CustomEvent('pq-handshake-set', {
					detail: {
						kem: apply.dataset.applyKem!,
						sig: apply.dataset.applySig!,
						hybrid: false,
					},
				}),
			);
		}
	});

	window.addEventListener(PIN_EVENT, paint);
	paint();
	return drawer;
}

// --- Start-here strip -----------------------------------------------------
function renderStartHere(): HTMLElement {
	const strip = el('nav', 'start-here', '');
	strip.setAttribute('aria-label', 'Quick start');
	strip.innerHTML = `
    <p class="start-eyebrow">Start here</p>
    <div class="start-grid">
      <a href="#section-families" class="start-card" data-jump="section-families">
        <span class="start-card-num">1</span>
        <span class="start-card-title">Compare the families</span>
        <span class="start-card-sub">Five families, side by side: math, sizes, attacks, references.</span>
      </a>
      <a href="#section-lamport" class="start-card start-card--accent" data-jump="section-lamport">
        <span class="start-card-num">2</span>
        <span class="start-card-title">See a signature run live</span>
        <span class="start-card-sub">Real SHA-256 Lamport keygen + sign + verify in your browser.</span>
      </a>
      <a href="#section-recommend" class="start-card" data-jump="section-recommend">
        <span class="start-card-num">3</span>
        <span class="start-card-title">Get a recommended stack</span>
        <span class="start-card-sub">Two questions → KEM + signature with rationale and a try-it button.</span>
      </a>
    </div>
  `;
	return strip;
}

function wireStartHereJumps(shell: HTMLElement): void {
	shell.querySelectorAll<HTMLAnchorElement>('[data-jump]').forEach((a) => {
		a.addEventListener('click', (e) => {
			const id = a.dataset.jump!;
			const target = document.getElementById(id);
			if (!target) return;
			e.preventDefault();
			target.scrollIntoView({ behavior: 'smooth', block: 'start' });
		});
	});
}

// --- Sticky section nav ---------------------------------------------------
function renderStickyNav(): HTMLElement {
	const nav = el('nav', 'sticky-nav', '');
	nav.setAttribute('aria-label', 'Section navigation');
	const audienceOptions: { id: 'all' | Audience; label: string; title: string }[] = [
		{ id: 'all', label: 'All', title: 'Show every section without emphasis' },
		{ id: 'student', label: 'Student', title: 'Highlight live demos, intuition, glossary' },
		{ id: 'engineer', label: 'Engineer', title: 'Highlight wire sizes, handshake, shipping status' },
		{ id: 'executive', label: 'Executive', title: 'Highlight recommendation, head-to-head, takeaways' },
	];
	nav.innerHTML = `
    <div class="sticky-nav-inner">
      <div class="audience-picker" role="group" aria-label="Audience focus">
        ${audienceOptions
					.map(
						(o) =>
							`<button type="button" class="audience-btn" data-audience-btn="${o.id}" title="${o.title}" aria-pressed="false">${o.label}</button>`,
					)
					.join('')}
      </div>
      <span class="sticky-nav-divider" aria-hidden="true"></span>
      ${SECTIONS.map(
				(s) =>
					`<a href="#${s.id}" data-nav="${s.id}" class="sticky-nav-link">${s.label}</a>`,
			).join('')}
    </div>
  `;
	return nav;
}

function wireStickyNav(shell: HTMLElement): void {
	const links = Array.from(shell.querySelectorAll<HTMLAnchorElement>('.sticky-nav-link'));
	if (links.length === 0) return;
	const byId = new Map(links.map((a) => [a.dataset.nav!, a]));

	links.forEach((a) => {
		a.addEventListener('click', (e) => {
			const target = document.getElementById(a.dataset.nav!);
			if (!target) return;
			e.preventDefault();
			target.scrollIntoView({ behavior: 'smooth', block: 'start' });
		});
	});

	// Light up the section that occupies the largest share of the viewport.
	const sections = Array.from(shell.querySelectorAll<HTMLElement>('.lab-section'));
	let activeId: string | null = null;
	function setActive(id: string | null): void {
		if (id === activeId) return;
		activeId = id;
		links.forEach((a) => a.classList.toggle('is-active', a.dataset.nav === id));
	}
	const observer = new IntersectionObserver(
		() => {
			// Find the section closest to the top of viewport that's at least partially visible
			let best: { id: string; dist: number } | null = null;
			for (const sec of sections) {
				const r = sec.getBoundingClientRect();
				if (r.bottom < 80 || r.top > window.innerHeight - 80) continue;
				const dist = Math.abs(r.top - 80);
				if (!best || dist < best.dist) best = { id: sec.id, dist };
			}
			setActive(best?.id ?? null);
			if (best && byId.has(best.id)) {
				const link = byId.get(best.id)!;
				// Keep the active link in view inside the horizontally scrollable rail
				// by scrolling THE RAIL, not by calling link.scrollIntoView().
				//
				// WCAG 2.4.1. scrollIntoView() moves the document's sequential focus
				// navigation starting point onto the element it scrolls to, and this
				// observer fires on mount — so on a freshly loaded page, before any
				// interaction, the first Tab landed in the middle of this nav rail
				// instead of on the skip link, which is the first focusable element in
				// the document and exists precisely to be reachable in one keystroke.
				// It also stole the starting point back on every scroll. Scrolling the
				// container has the same visual effect and no focus side effect.
				const rail = link.parentElement;
				if (rail) {
					const lr = link.getBoundingClientRect();
					const rr = rail.getBoundingClientRect();
					if (lr.left < rr.left + 8) {
						rail.scrollBy({ left: lr.left - rr.left - 12, behavior: 'smooth' });
					} else if (lr.right > rr.right - 8) {
						rail.scrollBy({ left: lr.right - rr.right + 12, behavior: 'smooth' });
					}
				}
			}
		},
		{ threshold: [0, 0.1, 0.25, 0.5, 0.75, 1], rootMargin: '-80px 0px -40% 0px' },
	);
	sections.forEach((s) => observer.observe(s));
}

// --- "Remember 4 things" closer -------------------------------------------
function renderRemember(): HTMLElement {
	const section = el('section', 'lab-section');
	section.innerHTML = `
    <div class="section-heading-row">
      <div>
        <p class="section-kicker">Land the arc</p>
        <h2>If You Remember Only Four Things</h2>
        <p class="section-footnote">The page is long. The takeaways aren't.</p>
      </div>
    </div>
    <ol class="remember-list">
      <li class="remember-item">
        <span class="remember-num">1</span>
        <div class="remember-body">
          <p class="remember-title">Lattices are the default production answer today.</p>
          <p class="panel-copy">ML-KEM and ML-DSA are NIST's primary KEM and signature (FIPS 203 / 204). Falcon-512 offers a compact 666-byte padded signature. Its standard (FIPS 206 / FN-DSA) is still in development. The size chart also includes research candidates, some with smaller signatures.</p>
        </div>
      </li>
      <li class="remember-item">
        <span class="remember-num">2</span>
        <div class="remember-body">
          <p class="remember-title">Code- and hash-based families are the diversity hedge.</p>
          <p class="panel-copy">HQC (NIST-selected 2025; FIPS forthcoming) and SLH-DSA / SPHINCS+ (FIPS 205) offer algorithmic diversity if a future cryptanalytic advance weakens lattice-based schemes.</p>
        </div>
      </li>
      <li class="remember-item">
        <span class="remember-num">3</span>
        <div class="remember-body">
          <p class="remember-title">Two individual candidates were broken in 2022.</p>
          <p class="panel-copy">Rainbow, a multivariate third-round finalist, fell to Beullens’s attack. SIKE, an isogeny fourth-round candidate, fell to Castryck–Decru. These results concern specific constructions. Other multivariate and isogeny designs require their own security evaluation.</p>
        </div>
      </li>
      <li class="remember-item">
        <span class="remember-num">4</span>
        <div class="remember-body">
          <p class="remember-title">Hybrid is the practical deployment posture, now.</p>
          <p class="panel-copy">A robust classical/PQC hybrid can hedge against a component failure, under its stated composition assumptions. Check the combiner, key binding and downgrade protections. Cloudflare and Google already ship X25519 + ML-KEM-768.</p>
        </div>
      </li>
    </ol>
  `;
	return section;
}
