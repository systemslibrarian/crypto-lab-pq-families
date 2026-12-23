// data.ts — Post-Quantum Cryptography family comparison corpus.
// Status reflects published FIPS 203/204/205, HQC selection, and additional-signature Round 3,
// which opened on 14 May 2026 when NIST advanced nine candidates (NIST IR 8610);
// HQC sizes use the October 12, 2026 HQC team specification, not a draft FIPS 207.
// Sizes describe representative parameter sets in exact bytes where the cited specification provides them.

export type Maturity = 'standardized' | 'selected' | 'research' | 'broken';

// NIST PQC security categories (NIST PQC Call for Proposals, §4.A.5).
// Category 1 ≈ AES-128 exhaustive key search, 3 ≈ AES-192, 5 ≈ AES-256;
// 2 / 4 use 256-bit / 384-bit hash collision benchmarks. The original
// call's reference estimates use SHA3 for the collision counts.
export type SecurityCategory = 1 | 2 | 3 | 4 | 5;

export interface Scheme {
	name: string;
	standard: string; // FIPS / draft / status label
	kind: 'KEM' | 'Signature';
	pubKey: number; // bytes
	pubKeyNote?: string; // scope when a count excludes fields in the specified key encoding
	secretKey: number; // bytes
	output: number; // ciphertext (KEM) or signature (Sig) bytes
	outputLabel: 'ciphertext' | 'signature';
	/**
	 * Set ONLY where `output` is not a fixed length. Falcon is the one such
	 * scheme here: its signatures are variable-length, so `output` carries the
	 * PADDED constant the spec tables quote and this records the raw range.
	 * Every other scheme's output size is exact, leaves this undefined, and
	 * renders bare — the asymmetry is what tells the two apart.
	 */
	outputNote?: string;
	maturity: Maturity;
	note: string;
	brokenYear?: number; // year the scheme was broken, when applicable
	securityCategory?: SecurityCategory;
	performance?: string; // brief qualitative speed note
	cyclesNote?: string; // approximate CPU cycle counts (Skylake / ref impl); for orders-of-magnitude only
}

export interface Attack {
	/**
	 * Use the first peer-reviewed venue year when available. For a preprint or
	 * disclosure without a venue, use its posting year and mark its status in
	 * `venue` and `summary`.
	 */
	year: number;
	name: string;
	venue?: string;
	summary: string;
}

export interface Reference {
	authors: string;
	year: number;
	title: string;
	venue?: string;
	url?: string;
}

export interface Family {
	id: string;
	name: string;
	hardProblem: string;
	basis: string;
	maturity: Maturity;
	confidence: number; // 0–100 subjective standardisation/confidence score for the bar chart
	summary: string;
	strengths: string[];
	weaknesses: string[];
	schemes: Scheme[];
	mathProblem: string; // formal-ish statement of the underlying hard problem
	reductionNote?: string; // what the problem reduces from, or its hardness pedigree
	attacks: Attack[];
	references: Reference[];
}

export const FAMILIES: Family[] = [
	{
		id: 'lattice',
		name: 'Lattice-based',
		hardProblem: 'Module-LWE / Module-SIS',
		basis: 'Finding short vectors in high-dimensional lattices',
		maturity: 'standardized',
		confidence: 95,
		summary:
			'The standardized schemes use lattice problems believed hard at their selected parameters, including against quantum attackers. These schemes offer fast operations and moderate key sizes. Both of NIST\u2019s primary picks \u2014 ML-KEM and ML-DSA \u2014 are lattice schemes.',
		strengths: [
			'Balanced key, ciphertext, and signature sizes',
			'Very fast key generation, encapsulation, and signing',
			'Versatile \u2014 supports KEMs, signatures, and fully homomorphic encryption',
			'Strong, well-studied worst-case-to-average-case security reductions',
		],
		weaknesses: [
			'Larger keys than classical ECC (kilobytes, not dozens of bytes)',
			'Implementation pitfalls: timing (KyberSlash), physical power leakage during ML-KEM keygen and Falcon signing, and fault attacks; target and leakage model matter',
			'Security relies on relatively young structured-lattice assumptions',
		],
		schemes: [
			{
				name: 'ML-KEM-768 (Kyber)',
				standard: 'FIPS 203',
				kind: 'KEM',
				pubKey: 1184,
				secretKey: 2400,
				output: 1088,
				outputLabel: 'ciphertext',
				maturity: 'standardized',
				securityCategory: 3,
				performance: 'Historical Kyber-768 benchmark. FIPS 203 performance depends on the ML-KEM implementation and hardware.',
				cyclesNote: 'Kyber-768 AVX2: keygen ≈ 53k · encap ≈ 68k · decap ≈ 53k cycles (Haswell Core-i7 4770K)',
				note: 'NIST primary KEM. Built on Module-LWE over R_q = Z_q[x]/(x^256 + 1) with q = 3329, dimension k = 3.',
			},
			{
				name: 'ML-DSA-65 (Dilithium)',
				standard: 'FIPS 204',
				kind: 'Signature',
				pubKey: 1952,
				secretKey: 4032,
				output: 3309,
				outputLabel: 'signature',
				maturity: 'standardized',
				securityCategory: 3,
				performance: 'Sub-millisecond signing and verification on commodity CPUs.',
				cyclesNote: 'keygen ≈ 0.3M · sign ≈ 1.0M · verify ≈ 0.3M cycles (AVX2 ref, Skylake)',
				note: 'NIST primary signature. Fiat–Shamir with aborts; relies on Module-LWE + Module-SIS.',
			},
			{
				name: 'Falcon-512',
				// NOT "draft": no draft of FIPS 206 has been published. NIST's PQC
				// project page lists FN-DSA as "in development", and FIPS 206 does not
				// appear in the CSRC FIPS publications list, which holds 203/204/205 as
				// final (2024-08-13). Saying "draft" implies a document a reader could
				// go and read.
				// https://csrc.nist.gov/projects/post-quantum-cryptography/post-quantum-cryptography-standardization
				// Verified against CSRC 2026-09-29.
				standard: 'FIPS 206 (in development, FN-DSA)',
				kind: 'Signature',
				pubKey: 897,
				secretKey: 1281,
				output: 666,
				outputLabel: 'signature',
				outputNote: 'padded; raw is variable and ran 647–664 B over 20,000 signatures (@noble/post-quantum 0.7.1), never reaching 666',
				maturity: 'selected',
				securityCategory: 1,
				performance: 'Verification fast; signing dominated by constant-time Gaussian sampling over NTRU lattices.',
				cyclesNote: 'keygen ≈ 20M · sign ≈ 0.7M · verify ≈ 90k cycles (ref impl, Skylake)',
				note: 'Hash-and-sign via GPV; compact signatures, but difficult to harden. A 2026 preprint (ePrint 2026/2124) reports power-trace key recovery against PQClean Falcon signing on ARM Cortex-M4; this is an implementation attack under physical observation, not a break of the lattice problem.',
			},
		],
		mathProblem:
			'R_q = Z_q[x] / (x^n + 1), with q a small prime and n a power of two.\n\nModule-LWE: Given (A, b = A·s + e) with A ∈ R_q^(k×ℓ) uniform, secret s ∈ R_q^ℓ and small noise e ∈ R_q^k, recover s. The decision variant asks whether (A, b) is uniform or LWE-distributed.\n\nModule-SIS: Given A ∈ R_q^(k×ℓ), find a non-zero z ∈ R_q^ℓ with A·z = 0 and ‖z‖ ≤ β.',
		reductionNote:
			'Module-LWE admits a worst-case → average-case reduction from approximate shortest-vector problems (GapSVP, SIVP) on module lattices (Langlois–Stehlé, Albrecht et al.). Adopting *module* structure trades a stronger assumption for substantially better efficiency than plain LWE.',
		attacks: [
			{
				year: 2026,
				name: 'Falcon single-trace key-expansion leakage',
				venue: 'ePrint 2025/2159, revised 16 November 2026; accepted to TCHES 2027',
				summary: 'Li, Ma, Dou and Guo report complete key recovery from one power trace on PQClean Falcon-512 sign_dyn on ARM Cortex-M4 at -O0, -Os and -O3. In their separate optimized assembly experiment, ten traces recovered 53 of 100 test keys. The leakage occurs during secret-key expansion, before Gaussian sampling. These measured results require physical power observation of the evaluated implementations; they do not establish a mathematical break of Falcon or FN-DSA, or a vulnerability in this browser build. This lab does not reproduce the hardware attack.',
			},
			{
				year: 2026,
				name: 'Keyber: faulted ML-KEM key generation',
				venue: 'ePrint 2026/2766 (November 4; preprint, physical-fault attack)',
				summary: 'Kumar et al. report end-to-end ML-KEM-512 secret-key recovery on ARM Cortex-M4 after one physical overclock fault during key generation and subsequent decapsulation queries using the faulty public key. Other parameter sets are analyzed, but the physical demonstration is for 512. This is conditional on device fault access and a decapsulation oracle, not a public-key-only break of Module-LWE.',
			},
			{
				year: 2026,
				name: 'Falcon Punch: faulted FN-DSA signature verification',
				venue: 'ePrint 2026/3095 (November 28; preprint, demonstrated under a physical fault model)',
				summary: 'Billaud, Viandon and Cler report an electromagnetic fault-injection attack on FN-DSA signature verification: on an STM32F446 running the FN-DSA implementation from pqm4, faulting one overflow-guard branch got invalid signatures accepted. They report the same vulnerable pattern in other FN-DSA implementations and propose a countermeasure. This is a fault on verification, distinct from the signing-side Falcon leakage above, and requires physical access to the device; it is not a mathematical break of FN-DSA, and this browser lab does not reproduce it.',
			},
			{
				year: 2026,
				name: 'Refined MSIS security estimates (revision 16 October 2026)',
				venue: 'ePrint 2026/607; revision of TCHES 2026 research',
				summary: 'Zhang, Zhou and Qu refine lattice-reduction cost estimates for Dilithium, reporting 3.65–6.09 bits below their conservative Core-SVP baseline. This is model-dependent extrapolation supported by lattice experiments, not demonstrated production-key recovery. It does not revise FIPS 204 categories, and the difference must not be subtracted from unrelated historical estimates.',
			},
			{
				year: 1982,
				name: 'LLL basis reduction (Lenstra–Lenstra–Lovász)',
				summary: 'Polynomial-time reduction yielding short-ish lattice vectors. Foundation under every modern lattice attack.',
			},
			{
				year: 1991,
				name: 'BKZ block-Korkine–Zolotarev (Schnorr–Euchner)',
				venue: 'FCT 1991',
				summary: 'Block-wise refinement of LLL; with sieving improvements (Chen–Nguyen, Becker–Ducas–Gama–Laarhoven) this is the cost model used to set parameters. First published at FCT 1991; the expanded journal version is Mathematical Programming 66 (1994), which is why the algorithm is often cited as 1994.',
			},
			{
				year: 2023,
				name: 'KyberSlash',
				venue: 'Coordinated disclosure 2023; published as IACR TCHES 2025(2):209–234',
				summary: 'Constant-time bug in Kyber’s ciphertext compression leaked secret bits through cycle counts. Patched in all major implementations within months of disclosure.',
			},
			{
				year: 2024,
				name: 'Dual-attack re-examination',
				summary: 'Active debate around concrete BKZ + dual-attack cost; conservative parameter sets (ML-KEM-768/1024) retain comfortable margin.',
			},
		],
		references: [
			{
				authors: 'Li, Ma, Dou, Guo',
				year: 2025,
				title: 'One Fell Swoop: A Single-Trace Key-Recovery Attack on the Falcon Signing Algorithm (revised 16 November 2026)',
				venue: 'ePrint 2025/2159; accepted to TCHES 2027',
				url: 'https://eprint.iacr.org/2025/2159',
			},
			{
				authors: 'Kumar, Ram, Kundu, Saha',
				year: 2026,
				title: 'Keyber: Recovering the Signal by Amplifying the Noise in ML-KEM (November 4; preprint)',
				venue: 'Cryptology ePrint Archive 2026/2766',
				url: 'https://eprint.iacr.org/2026/2766',
			},
			{
				authors: 'Billaud, Viandon, Cler',
				year: 2026,
				title: 'Falcon Punch: A Practical Electromagnetic Fault Attack on Falcon Signature Verification (November 28; preprint)',
				venue: 'Cryptology ePrint Archive 2026/3095',
				url: 'https://eprint.iacr.org/2026/3095',
			},
			{
				authors: 'Zhang, Zhou, Qu',
				year: 2026,
				title: 'Refined Approx-SVP Rank Reduction Conditions and Adaptive Lattice Reduction for MSIS Security Estimation (revision 16 October 2026)',
				venue: 'ePrint 2026/607; revision of TCHES 2026 research',
				url: 'https://eprint.iacr.org/2026/607',
			},
			{
				authors: 'Regev',
				year: 2005,
				title: 'On lattices, learning with errors, random linear codes, and cryptography',
				venue: 'STOC 2005 / JACM 2009',
			},
			{
				authors: 'Lyubashevsky, Peikert, Regev',
				year: 2010,
				title: 'On ideal lattices and learning with errors over rings',
				venue: 'Eurocrypt 2010',
			},
			{
				authors: 'Bos et al.',
				year: 2018,
				title: 'CRYSTALS-Kyber: A CCA-secure module-lattice-based KEM',
				venue: 'EuroS&P 2018',
				url: 'https://pq-crystals.org/kyber/',
			},
			{
				authors: 'NIST',
				year: 2024,
				title: 'FIPS 203 — Module-Lattice-Based Key-Encapsulation Mechanism Standard',
				url: 'https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.203.pdf',
			},
			{
				authors: 'NIST',
				year: 2024,
				title: 'FIPS 204 — Module-Lattice-Based Digital Signature Standard',
				url: 'https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.204.pdf',
			},
		],
	},
	{
		id: 'code',
		name: 'Code-based',
		hardProblem: 'Syndrome decoding of linear codes',
		basis: 'Decoding a random-looking linear error-correcting code',
		maturity: 'selected',
		confidence: 80,
		summary:
			'The oldest post-quantum family, dating to McEliece in 1978. No production-size Classic McEliece key recovery has been demonstrated, but a 2026 preprint estimates a cheaper structural attack under stated heuristics. Its public keys are enormous. NIST selected HQC in 2025 as a code-based KEM backup to lattice-based ML-KEM; its FIPS standard is still forthcoming.',
		strengths: [
			'Distinct code-based assumption; no practical production-parameter break demonstrated',
			'Fast encapsulation and decapsulation',
			'Algorithmic diversity: a hedge if lattices are ever broken',
		],
		weaknesses: [
			'Classic McEliece public keys are hundreds of kilobytes to over a megabyte',
			'BSI (October 1, 2026) advises against Classic McEliece for new developments or planned applications; no practical attack on its recommended parameter sets is currently established',
			'2026 preprint estimates structural key recovery below generic ISD costs for Classic McEliece under heuristic and memory-model assumptions',
			'HQC and BIKE are younger and less battle-tested than McEliece',
			'Side-channel surface (timing in decoding) is comparatively under-studied',
		],
		schemes: [
			{
				name: 'Classic McEliece 348864',
				standard: 'ISO/IEC 18033-2 Amendment 2. NIST did not select it.',
				kind: 'KEM',
				pubKey: 261120,
				secretKey: 6492,
				output: 96,
				outputLabel: 'ciphertext',
				maturity: 'standardized',
				securityCategory: 1,
				performance: 'Encap and decap are fast; key generation is far slower — tens of milliseconds at the cycle count below, not seconds (computing a Goppa-code support).',
				cyclesNote: 'keygen ≈ 150M · encap ≈ 50k · decap ≈ 150k cycles (ref impl, Skylake)',
				note: 'Niederreiter-style KEM over a binary Goppa code. Huge public key, tiny ciphertext; structural estimates are below generic ISD work factors, without a practical production-key recovery.',
			},
			{
				name: 'HQC-128',
				standard: 'NIST-selected 2025',
				kind: 'KEM',
				pubKey: 2241,
				secretKey: 32,
				output: 4433,
				outputLabel: 'ciphertext',
				maturity: 'selected',
				securityCategory: 1,
				performance: 'Microsecond-class operations; needs constant-time rejection-sampling care.',
				cyclesNote: 'keygen ≈ 75k · encap ≈ 152k · decap ≈ 375k cycles (2026 spec, optimized AVX2 on i7-11850H)',
				note: 'October 12, 2026 HQC specification, Table 9 (HQC-1): 2,241 B encapsulation key, 32 B compressed decapsulation key (now the default; expansion may be cached), and 4,433 B ciphertext. Selected by NIST; its FIPS standard is still forthcoming.',
			},
			{
				name: 'BIKE L1',
				standard: 'Round 4',
				kind: 'KEM',
				pubKey: 1541,
				secretKey: 5223,
				output: 1573,
				outputLabel: 'ciphertext',
				maturity: 'research',
				securityCategory: 1,
				performance: 'Fast encap; decap has non-zero decoding-failure rate (DFR) that must be driven low.',
				cyclesNote: 'keygen ≈ 600k · encap ≈ 250k · decap ≈ 5M cycles (ref impl, Skylake)',
				note: 'Quasi-cyclic MDPC codes; small keys but careful DFR analysis is required.',
			},
		],
		mathProblem:
			'Syndrome Decoding Problem (SDP): Given a parity-check matrix H ∈ F_2^(r × n), a syndrome s ∈ F_2^r and a weight bound t ≥ 0, find e ∈ F_2^n with weight(e) ≤ t and H·e^T = s.\n\nDecision-SDP is NP-complete for general codes (Berlekamp–McEliece–Tilborg, 1978). Worst-case hardness does not prove that masked Goppa public keys are random or exclude structural attacks; a 2026 preprint gives a distinguisher and estimated key recovery.',
		reductionNote:
			'McEliece transforms a Goppa-code matrix via secret permutation and invertible mixing so the public matrix looks random. Generic ISD estimates address decoding; structural attacks may exploit hidden Goppa properties despite that appearance. Weis (ePrint 2026/1984, preprint) estimates key recovery below generic ISD costs for candidate parameters, under stated heuristics.',
		attacks: [
			{
				year: 1962,
				name: 'Prange information-set decoding (ISD)',
				summary: 'Original combinatorial decoding algorithm for random linear codes; the baseline against which all modern code-based parameters are measured.',
			},
			{
				year: 2011,
				name: 'May–Meurer–Thomae ISD',
				summary: 'Representation-based ISD with the best classical asymptotic complexity; refined by Becker–Joux–May–Meurer (2012) and Both–May (2018).',
			},
			{
				year: 2016,
				name: 'Guo–Johansson–Stankovski DFR attack',
				summary: 'Exploited decoding-failure correlations in QC-MDPC; drove BIKE to switch to CCA-secure variants with constant-time decoders.',
			},
			{
				year: 2023,
				name: 'HQC timing-leak fixes',
				summary: 'Side-channel against the rejection-sampling step; patched in NIST-submission reference code.',
			},
			{
				year: 2026,
				name: 'Weis / GIJS (Ghoshal-Ishai-Jain-Sun) structural attack on Classic McEliece',
				venue: 'ePrint 2026/1984 (preprint; version 0.5; revised October 6)',
				summary: 'Per-run estimates across five candidate sets: 2^89–2^98 bit operations without memory charges, 2^107–2^117 with square-root charges for addressed memory, or 2^117–2^128 with the Classic McEliece security guide’s whole-memory accounting. One recovery method needs 100–1,400 runs; the GIJS-based method needs one run. Four heuristic assumptions at production scale; completed recovery on a toy key only, not a practical production break.',
			},
		],
		references: [
			{ authors: 'BSI', year: 2026, title: 'Classic McEliece deployment guidance (October 1): avoid new applications; not an ISO withdrawal', url: 'https://www.bsi.bund.de/DE/Service-Navi/Presse/Alle-Meldungen-News/Meldungen/2026/Classic-McEliece_261001.html' },
			{
				authors: 'McEliece',
				year: 1978,
				title: 'A public-key cryptosystem based on algebraic coding theory',
				venue: 'JPL DSN Progress Report 44',
			},
			{
				authors: 'Niederreiter',
				year: 1986,
				title: 'Knapsack-type cryptosystems and algebraic coding theory',
				venue: 'Problems of Control and Information Theory',
			},
			{
				authors: 'Misoczki, Tillich, Sendrier, Barreto',
				year: 2013,
				title: 'MDPC-McEliece: New McEliece variants from moderate density parity-check codes',
				venue: 'ISIT 2013',
			},
			{
				authors: 'Aguilar-Melchor et al.',
				year: 2017,
				title: 'Hamming Quasi-Cyclic (HQC)',
				venue: 'NIST PQC submission',
				url: 'https://pqc-hqc.org',
			},
			{
				authors: 'HQC team',
				year: 2026,
				title: 'Hamming Quasi-Cyclic (HQC) specifications, October 12, Table 9',
				url: 'https://pqc-hqc.org/doc/hqc_specifications_2026_10_12.pdf',
			},
			{
				authors: 'NIST',
				year: 2025,
				title: 'Selected algorithms: HQC (2025), FIPS coming soon',
				url: 'https://csrc.nist.gov/projects/post-quantum-cryptography/post-quantum-cryptography-standardization/selected-algorithms',
			},
			{
				authors: 'Classic McEliece team',
				year: 2017,
				title: 'Classic McEliece — submission specification',
				url: 'https://classic.mceliece.org',
			},
			{
				authors: 'Stephen A. Weis',
				year: 2026,
				title: 'Improving GIJS Key Recovery for Classic McEliece (preprint)',
				venue: 'IACR ePrint 2026/1984; version 0.5; revised October 6, 2026',
				url: 'https://eprint.iacr.org/2026/1984',
			},
			{
				authors: 'Ashrujit Ghoshal, Yuval Ishai, Aayush Jain, Nuozhou Sun',
				year: 2026,
				title: 'Quasipolynomial Cryptanalysis of the McEliece Cryptosystem (preprint)',
				venue: 'IACR ePrint 2026/1630; revised August 27, 2026',
				url: 'https://eprint.iacr.org/2026/1630',
			},
		],
	},
	{
		id: 'hash',
		name: 'Hash-based',
		hardProblem: 'Collision/preimage resistance of a hash function',
		basis: 'The security of an underlying hash like SHA-256 or SHAKE',
		maturity: 'standardized',
		confidence: 90,
		summary:
			'The hash-based schemes shown here (SLH-DSA, LMS and XMSS) are digital signatures. Their security arguments rely on hash-function properties. Implementations must protect secret values against leakage. SLH-DSA is stateless. LMS and XMSS require careful tracking of which signing state has been used.',
		strengths: [
			'Conservative mathematical assumptions based on hash-function properties',
			'Extremely well-understood and quantum-resistant security basis',
			'Stateless variant (SLH-DSA) avoids catastrophic state-reuse risk',
		],
		weaknesses: [
			'These signature schemes need a separate key-establishment mechanism in protocols that encrypt traffic',
			'Large signatures (8\u201350 KB) and slow signing for SLH-DSA',
			'Stateful schemes (LMS/XMSS) fail catastrophically if state is reused',
			'Hash-based proofs do not establish resistance to implementation leakage, including power analysis',
		],
		schemes: [
			{
				name: 'SLH-DSA-128f (SPHINCS+)',
				standard: 'FIPS 205',
				kind: 'Signature',
				pubKey: 32,
				secretKey: 64,
				output: 17088,
				outputLabel: 'signature',
				maturity: 'standardized',
				securityCategory: 1,
				performance: 'Stateless. The fast (f) variant signs in milliseconds; signing dominates verification. Small parameter sets exist for size-vs-speed tradeoffs (s-variants).',
				cyclesNote: 'keygen ≈ 0.7M · sign ≈ 250M · verify ≈ 12M cycles (ref impl, Skylake)',
				note: 'Hypertree of WOTS+ one-time signatures with FORS few-time leaves; security reduces to second-preimage resistance and pseudorandomness of a hash family.',
			},
			{
				name: 'XMSS (SHA-256/10)',
				standard: 'RFC 8391',
				kind: 'Signature',
				pubKey: 64,
				pubKeyNote: 'The 64-byte XMSS key counts the root and seed. RFC 8391 adds a 4-byte parameter-set identifier, giving 68 bytes.',
				secretKey: 132,
				output: 2500,
				outputLabel: 'signature',
				maturity: 'standardized',
				securityCategory: 1,
				performance: 'Stateful: each signature consumes one leaf of a Merkle tree; signing fast but state-tracking must be atomic and durable.',
				cyclesNote: 'keygen ≈ 50k · sign ≈ 5k · verify ≈ 3k cycles per leaf (ref impl, Skylake)',
				note: 'Merkle-tree of WOTS+ one-time signatures. Catastrophic forgery if state is ever reused (e.g. backup restore, VM clone).',
			},
		],
		mathProblem:
			'Let H: {0,1}^* → {0,1}^b be a cryptographic hash function. A hash-based signature proof can rely on one or more of these properties:\n\n  • Preimage resistance: given y = H(x), find x.\n  • Second-preimage resistance: given x, find x′ ≠ x with H(x) = H(x′).\n  • Collision resistance (for some variants): find x ≠ x′ with H(x) = H(x′).\n\nFor an ideal b-bit hash output, generic classical search takes about 2^b queries for a preimage and 2^(b/2) for a collision. Quantum query counts are about 2^(b/2) for Grover preimage search and 2^(b/3) for BHT collision search. Signature security depends on the construction, the property used and the parameter set. FIPS 205 Table 2 places SLH-DSA-128f in NIST Category 1 with n = 16 bytes and a separate 34-byte message digest.',
		reductionNote:
			'Security proofs rely on hash-function properties rather than algebraic hardness assumptions. These mathematical guarantees do not establish resistance to implementation leakage. The tradeoffs include signature size and (for stateless variants) signing time.',
		attacks: [
			{
				year: 1979,
				name: 'Lamport one-time signatures',
				summary: 'Demonstrated that one-way functions alone suffice for signatures; not an attack but the foundation that every hash-based scheme refines.',
			},
			{
				year: 1989,
				name: 'Merkle authentication trees',
				summary: 'Reuse a one-time public key by hashing many keys into a single root; the structural ancestor of XMSS, LMS, and SPHINCS+.',
			},
			{
				year: 2002,
				name: 'Wagner generalised birthday',
				summary: 'k-list birthday attack against FORS-like few-time signatures; SPHINCS+ FORS parameters are sized to absorb it.',
			},
			{
				year: 2016,
				name: 'WOTS+ multi-target analysis',
				venue: 'PKC 2016 (preprint ePrint 2015/1256)',
				summary: 'Tight multi-user / multi-target bounds (Hülsing–Rijneveld–Song) that shaped SPHINCS+ parameter choices.',
			},
			{
				year: 2026,
				name: 'SLH-DSA-SHAKE power analysis',
				summary: 'Carrera Rodriguez et al., ePrint 2026/2584 (received 21 October; approved 24 October 2026), preprint; attack-model-conditional. Non-profiled correlation power analysis recovers a full secret seed in SLH-DSA-SHAKE experiments on a 32-bit microcontroller, enabling forgery. The attack requires physical power measurements; it is not a mathematical break of SLH-DSA or SHAKE and does not establish vulnerability of SHA-2 browser implementations. This comparison does not reproduce the experiment.',
			},
			{
				year: 2026,
				name: 'SLH-DSA-SHA-2 power analysis',
				venue: 'ePrint 2026/2753 (revised November 20; preprint, physical power analysis)',
				summary: 'Chang et al., revised 20 November 2026: preprint; attack-model-conditional physical power analysis on STM32F303 Cortex-M4. The baseline reports conditional stage-wise recovery with preceding secrets supplied correctly. The revision also chains recovered values: WOTS+ compression-round CPA recovers the full seed in all nine seed–signature cases per parameter set (three seeds, three signatures each). Measurements use individual PRF calls, not continuous signing traces; call identification and segmentation remain unvalidated. This is not a mathematical break of SLH-DSA or SHA-2, and this browser comparison does not reproduce the experiment.',
			},
		],
		references: [
			{
				authors: 'Lamport',
				year: 1979,
				title: 'Constructing digital signatures from a one-way function',
				venue: 'SRI International Technical Report CSL-98',
			},
			{
				authors: 'Merkle',
				year: 1989,
				title: 'A certified digital signature',
				venue: 'Crypto 1989',
			},
			{
				authors: 'Hülsing, Rijneveld, Song',
				year: 2016,
				title: 'Mitigating multi-target attacks in hash-based signatures',
				venue: 'PKC 2016; preprint ePrint 2015/1256',
				url: 'https://eprint.iacr.org/2015/1256',
			},
			{
				authors: 'Bernstein et al.',
				year: 2019,
				title: 'SPHINCS+ — stateless hash-based signatures',
				url: 'https://sphincs.org',
			},
			{
				authors: 'NIST',
				year: 2024,
				title: 'FIPS 205 — Stateless Hash-Based Digital Signature Standard',
				url: 'https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.205.pdf',
			},
			{
				authors: 'IETF',
				year: 2018,
				title: 'RFC 8391 — XMSS: eXtended Merkle Signature Scheme',
				url: 'https://datatracker.ietf.org/doc/html/rfc8391',
			},
			{
				authors: 'IETF',
				year: 2019,
				title: 'RFC 8554 — Leighton-Micali Hash-Based Signatures (LMS)',
				url: 'https://datatracker.ietf.org/doc/html/rfc8554',
			},
			{
				authors: 'Carrera Rodriguez, Zahreddine, Monthieu, Vasselle and Liardet',
				year: 2026,
				title: 'SHAKEing SLH-DSA with Non-profiled SCAs',
				venue: 'ePrint 2026/2584; preprint, received 21 October and approved 24 October 2026',
				url: 'https://eprint.iacr.org/2026/2584',
			},
			{
				authors: 'Chang, Lee, Min and Han',
				year: 2026,
				title: 'Correlation Power Analysis on SHA-2-Based SLH-DSA',
				venue: 'ePrint 2026/2753; preprint, published 4 November, revised 20 November 2026',
				url: 'https://eprint.iacr.org/2026/2753',
			},
		],
	},
	{
		id: 'multivariate',
		name: 'Multivariate',
		hardProblem: 'Solving systems of multivariate quadratic equations (MQ)',
		basis: 'The NP-hardness of solving nonlinear equation systems over finite fields',
		maturity: 'research',
		confidence: 25,
		summary:
			'A historically important signature family. Rainbow was a NIST finalist. In 2022, Beullens reported key recovery in an average of 53 hours on a laptop for the second-round SL I parameters. Other multivariate signatures require separate analysis. UOV and other multivariate proposals advanced to Round 3 of NIST\u2019s additional-signatures process on 14 May 2026 (NIST IR 8610) and remain research candidates there, not final standards.',
		strengths: [
			'Very short signatures and fast verification',
			'Conceptually simple finite-field arithmetic',
			'Historically influential \u2014 drove much PQC research',
		],
		weaknesses: [
			'Rainbow second-round SL I: 53 hours for key recovery on a laptop in 2022',
			'Trapdoor constructions repeatedly fall to structural attacks',
			'Large public keys relative to the short signatures',
		],
		schemes: [
			{
				name: 'Rainbow (Ia)',
				standard: 'Round 3 finalist \u2014 BROKEN',
				kind: 'Signature',
				pubKey: 161600,
				secretKey: 103648,
				output: 66,
				outputLabel: 'signature',
				maturity: 'broken',
				brokenYear: 2022,
				securityCategory: 1,
				performance: 'Verification very fast; signing fast. Broken \u2014 not deployable. Shown here for cryptanalytic history.',
				cyclesNote: 'keygen \u2248 30M \u00b7 sign \u2248 50k \u00b7 verify \u2248 30k cycles (pre-break ref impl, Skylake)',
				note: 'Layered Oil-and-Vinegar trapdoor. Beullens\u2019s 2022 simple attack averaged about 53 laptop hours for SL 1 parameters from the second-round submission. The Round 3 finalist label on this row describes the scheme\u2019s selection history.',
			},
			{
				name: 'UOV (uov-Ip)',
				standard: 'Additional-signature Round 3 sizes',
				kind: 'Signature',
				pubKey: 321300,
				secretKey: 278087,
				output: 135,
				outputLabel: 'signature',
				maturity: 'research',
				securityCategory: 1,
				performance: 'Very fast signing and verification; key generation also fast. Bandwidth dominated by the public key.',
				cyclesNote: 'keygen 3,275,886 \u00b7 sign 117,422 \u00b7 verify 74,252 median cycles (uov-Ip-classic AVX2, Skylake Xeon E3-1275 v5; 100 key generations, 1,000 signing runs and 1,000 verification runs)',
				note: 'Unbalanced Oil-and-Vinegar (Kipnis\u2013Patarin\u2013Goubin, 1999) \u2014 one of several multivariate proposals still in NIST\u2019s additional-signature Round 3, which it entered on 14 May 2026 (NIST IR 8610). These are the uov-Ip sizes from the Round-3 specification (version 3.0, 30 August 2026) Table 1: (119, 45) over F256, a 321,300 B expanded public key, a 278,087 B expanded secret key and a 135 B signature. Round 2 (version 2.0, February 2025) had (112, 44) with 278,432 / 237,896 / 128 B.',
			},
		],
		mathProblem:
			'MQ problem: Given m quadratic polynomials p_1, \u2026, p_m \u2208 F_q[x_1, \u2026, x_n], find x \u2208 F_q^n with p_i(x) = 0 for all i. The decision version is NP-complete over GF(2).\n\nMultivariate signatures expose a public map P = T \u2218 F_central \u2218 S, with secret linear maps S, T hiding a trapdoor F_central that the signer can invert. Security therefore depends on BOTH MQ-hardness AND the trapdoor remaining indistinguishable from a random MQ system.',
		reductionNote:
			'No worst-case reduction is known: hardness arguments are concrete, and history shows the trapdoor \u2014 not MQ itself \u2014 is what gets broken (HFE, SFLASH, Rainbow). UOV has survived 26+ years of analysis but at the cost of huge public keys.',
		attacks: [
			{
				year: 1995,
				name: 'Patarin: cryptanalysis of Matsumoto\u2013Imai (C*)',
				summary: 'Linearisation attack that ended the first multivariate proposal; motivated the HFE and Oil-and-Vinegar families.',
			},
			{
				year: 1999,
				name: 'Kipnis\u2013Shamir on HFE',
				summary: 'MinRank-based key recovery using the "MinRank" framework that has since become the dominant tool against multivariate trapdoors.',
			},
			{
				year: 2007,
				name: 'Dubois\u2013Fouque\u2013Stern\u2013Shamir: SFLASH break',
				summary: 'Demonstrated that even a NESSIE-recommended signature could fall to differential cryptanalysis of the central map.',
			},
			{
				year: 2022,
				name: 'Beullens: Rainbow key recovery',
				summary: 'The \u201csimple attack\u201d of ePrint 2022/214 recovers Rainbow Ia (SL 1, second-round) keys in about 53 hours \u2014 one weekend \u2014 on a single laptop; Beullens\u2019s rectangular MinRank attack is his earlier 2021 result. Ended the Rainbow finalist.',
			},
			{
				year: 2026,
				name: 'Li–Tao: extended Schur–Macaulay attacks',
				venue: 'ePrint 2026/2444; preprint revised 16 November 2026',
				summary: 'Lower attack-cost estimates for selected additional Round-3 MAYO parameter sets rely on conjectural Hilbert-series and structured-rank predictions. This is not demonstrated production-key recovery, and the estimates do not establish the security of historical Round-2 sets or tiny teaching keys. This browser does not execute the attack. See the Schur–Macaulay paper in Sources.',
			},
			{
				year: 2026,
				name: 'Li–Tao: divided-power wedge attacks on UOV',
				venue: 'ePrint 2026/2272; preprint revised 14 November 2026',
				summary: 'Conditional structural-attack estimates for selected Round-3 UOV parameters depend on conjectural Hilbert-series predictions, supported by small-instance experiments. This is not demonstrated production-key recovery. The paper’s parameter sets are not established here to be this uov-Ip comparison row’s: do not transfer its estimates to that row. This browser does not execute the attack. See Li and Tao in Sources.',
			},
		],
		references: [
			{
				authors: 'Peigen Li, Siyong Tao',
				year: 2026,
				title: 'Extending the Schur–Macaulay Framework for UOV Attacks via Truncated Polynomial Algebras',
				venue: 'ePrint 2026/2444; preprint revised 16 November 2026',
				url: 'https://eprint.iacr.org/2026/2444',
			},
			{
				authors: 'Peigen Li, Siyong Tao',
				year: 2026,
				title: 'Attacking UOV-based Signatures over divided power algebras',
				venue: 'ePrint 2026/2272; preprint revised 14 November 2026',
				url: 'https://eprint.iacr.org/2026/2272',
			},
			{
				authors: 'Patarin',
				year: 1997,
				title: 'The Oil-and-Vinegar signature scheme',
				venue: 'Dagstuhl 1997',
			},
			{
				authors: 'Kipnis, Patarin, Goubin',
				year: 1999,
				title: 'Unbalanced Oil and Vinegar signature schemes',
				venue: 'Eurocrypt 1999',
			},
			{
				authors: 'Ding, Schmidt',
				year: 2005,
				title: 'Rainbow, a new multivariable polynomial signature scheme',
				venue: 'ACNS 2005',
			},
			{
				authors: 'Beullens',
				year: 2022,
				title: 'Breaking Rainbow takes a weekend on a laptop',
				venue: 'Crypto 2022',
			},
			{
				authors: 'NIST',
				year: 2023,
				title: 'PQC additional digital signatures (on-ramp) call',
				url: 'https://csrc.nist.gov/Projects/pqc-dig-sig',
			},
			{
				authors: 'NIST',
				year: 2026,
				title: 'Round 3 additional signatures: UOV and other multivariate candidates',
				url: 'https://csrc.nist.gov/projects/pqc-dig-sig/round-3-additional-signatures',
			},
			{
				authors: 'NIST',
				year: 2026,
				title: 'NIST IR 8610 \u2014 Status Report on the Second Round of the Additional Digital Signature Schemes',
				venue: 'May 2026 \u2014 names the nine candidates advanced to Round 3 on 14 May 2026',
				url: 'https://doi.org/10.6028/NIST.IR.8610',
			},
			{
				authors: 'Beullens, Chen, Ding, Gong, Kannwischer, Patarin, Peng, Schmidt, Shih, Tao, Yang',
				year: 2026,
				title: 'UOV: Unbalanced Oil and Vinegar, specification version 3.0',
				venue: 'Additional-signature Round 3 submission, 30 August 2026 \u2014 Table 1 is the source of the uov-Ip sizes above',
				url: 'https://csrc.nist.gov/csrc/media/Projects/pqc-dig-sig/documents/UOV_Specification_R3.pdf',
			},
		],
	},
	{
		id: 'isogeny',
		name: 'Isogeny-based',
		hardProblem: 'Finding isogenies between supersingular elliptic curves',
		basis: 'Walking the isogeny graph between supersingular curves',
		maturity: 'research',
		confidence: 20,
		summary:
			'Once prized for small keys, the leading isogeny KEM SIKE was decisively broken in 2022 by the Castryck\u2013Decru attack, with an early reported time of about one hour for SIKEp434. Other parameter sets took different amounts of time. That result did not break every isogeny construction: SQIsign advanced to Round 3 of NIST\u2019s additional-signatures process on 14 May 2026 (NIST IR 8610) and remains a research candidate there, while this family has no NIST KEM candidate.',
		strengths: [
			'Compact keys and signatures in some schemes, including SQIsign',
			'Elegant connection to classical elliptic-curve theory',
			'SQIsign offers very compact signatures and remains under study',
		],
		weaknesses: [
			'SIKE was broken in 2022 (Castryck\u2013Decru, early SIKEp434 key recovery in about one hour)',
			'Slow operations compared with lattice schemes',
			'No isogeny KEM has been standardised; confidence is rebuilding slowly',
		],
		schemes: [
			{
				name: 'SIKEp434',
				standard: 'Round 4 \u2014 BROKEN',
				kind: 'KEM',
				pubKey: 330,
				secretKey: 374,
				output: 346,
				outputLabel: 'ciphertext',
				maturity: 'broken',
				brokenYear: 2022,
				securityCategory: 1,
				performance: 'Slow keygen / encap / decap (\u2248 tens of ms). Broken \u2014 not deployable. Shown here for historical comparison.',
				cyclesNote: 'keygen \u2248 6M \u00b7 encap \u2248 10M \u00b7 decap \u2248 10M cycles (pre-break ref impl, Skylake)',
				note: 'SIDH-based KEM whose auxiliary torsion-point exposure enabled the Castryck\u2013Decru classical key recovery in 2022.',
			},
			{
				name: 'SQIsign',
				standard: 'Additional-signature Round 3 candidate',
				kind: 'Signature',
				pubKey: 83,
				secretKey: 270,
				output: 200,
				outputLabel: 'signature',
				maturity: 'research',
				securityCategory: 1,
				// Specification version 3.0 (1 September 2026), \u00a71.1 and Table 13. The row
				// previously printed 'keygen \u2248 1B \u00b7 sign \u2248 2B \u00b7 verify \u2248 50M cycles (early ref impl,
				// Skylake)' and 'signing \u2248 seconds', neither of which is in any current
				// specification. These are the spec's own figures, on its own platform, not
				// converted or rescaled: it reports cycles in Table 13 and the milliseconds
				// itself in \u00a71.1. (Its \u00a71.3 '103.0 Mcycles / 5.1 Mcycles' describes the
				// round-2 version against round 1 \u2014 history, not the current build.)
				performance: 'The specification measures NIST level I at \u201cabout 27.6 ms for signing and 3.6 ms for verification on an Intel Core i7-13700K\u201d (version 3.0, \u00a71.1). Verification is the simpler and significantly faster side.',
				cyclesNote: 'keygen 32.2 \u00b7 sign 93.9 \u00b7 verify 12.1 (\u00d710\u2076 CPU cycles at NIST-I \u2014 specification v3.0 Table 13, assembly-optimized build for Intel Broadwell or later, Intel Core i7-13700K, median of 1,000 runs)',
				note: 'Identification protocol turned signature via Fiat\u2013Shamir; relies on the Deuring correspondence between supersingular curves and quaternion orders. NIST advanced it to Round 3 of the additional-signatures process on 14 May 2026 (NIST IR 8610); the sizes and timings above are from its Round-3 submission, specification version 3.0 (1 September 2026).',
			},
		],
		mathProblem:
			'Let E_1, E_2 be supersingular elliptic curves over F_{p^2} of equal order. The plain supersingular isogeny problem asks to construct an isogeny \u03c6: E_1 \u2192 E_2, for example as a path of small-degree isogenies. Prescribing a particular degree is an additional restriction.\n\nSIDH/SIKE used a structured variant: recover \u03c6 given E_1, E_2 AND the images \u03c6(P), \u03c6(Q) on a torsion basis (P, Q) of E_1. Those auxiliary torsion images were exactly what Castryck\u2013Decru exploited via Kani\u2019s theorem on isogenies of products of abelian surfaces.',
		reductionNote:
			'Delfs–Galbraith describes classical full-graph meet-in-the-middle at Õ(p^(1/2)) and a special F_p case at Õ(p^(1/4)). With n = log₂(p), these are Õ(2^(n/2)) and Õ(2^(n/4)): exponential in input bit length, not subexponential. The p^(1/4) bound must not be applied to arbitrary supersingular F_(p²) endpoints.\n\nSeparately, Childs–Jao–Soukharev gives a GRH-conditioned subexponential quantum algorithm for ordinary horizontally isogenous curves using a class-group action/hidden-shift reduction. Commutative class-group variants such as CSIDH are distinct from unrestricted supersingular path finding; their bounds do not transfer automatically. These are the cited papers’ scopes, not a survey of every current algorithm.',
		attacks: [
			{
				year: 2026,
				name: 'Smoothness bounds for the endomorphism-ring algorithm',
				venue: 'ePrint 2026/2677; preprint, approved 31 October 2026 (received 29 October)',
				summary: 'Ouyang, Wei and Xu report smoothness bounds that remove the heuristic from Wesolowski’s asymptotic p^(1/3+o(1)) endomorphism-ring algorithm. This is a theoretical result in a preprint, not demonstrated production SQIsign key recovery. It does not remove the separate memory, overhead and parallelization assumptions in concrete cost estimates, or make this comparison an implementation of the algorithm.',
			},
			{
				year: 2026,
				name: 'Concrete costs of newer isogeny-path algorithms',
				venue: 'ePrint 2026/1821; preprint, revised 30 October 2026',
				summary: "The 30 October 2026 revision of Maher Mamah’s preprint (ePrint 2026/1821) revises concrete cost estimates for the newer isogeny-path algorithm. In the practical memory ranges studied, its expected advantage is concentrated at NIST Level I; substantial parallelization can change that comparison. These are heuristic estimates conditional on memory and parallelization assumptions, not demonstrated production SQIsign key recovery. This comparison does not execute the research attack or change SQIsign’s candidate status.",
			},
			{
				year: 2026,
				name: 'Targeted faults in deterministic CSIDH variants',
				venue: 'ePrint 2026/2542; preprint, approved 20 October 2026 (received 19 October)',
				summary: 'Deterministic execution can make the same secret-dependent step easier to target repeatedly. Banegas, Dimitrova and Trimoska study fault attacks on deterministic CSIDH variants and OSIDH-LD. They recover full OSIDH-LD keys in software fault simulation and separately demonstrate a targeted instruction skip on ChipWhisperer-Lite hardware. This is not complete hardware key recovery or a public-key-only mathematical break of CSIDH. The result requires targeted fault injection and output observations; it is distinct from the SIDH/SIKE mathematical break. This lab does not implement the attacked variants or reproduce the fault experiment.',
			},
			{
				year: 2026,
				name: 'SQIsign signing leakage and ideal reconstruction',
				venue: 'ePrint 2026/2508; preprint, published 17 October 2026 (received 16 October)',
				summary: 'Kim et al. report key recovery from leaked intermediate values in Round-3 SQIsign signing, including partial leakage. This attack-model-conditional result concerns implementation leakage, not a public-key-only mathematical break of SQIsign or a break of CSIDH. This lab does not implement SQIsign or reproduce the reported power analysis.',
			},
			{
				year: 2016,
				name: 'Delfs\u2013Galbraith supersingular path finding',
				venue: 'Designs, Codes and Cryptography 78 (2016)',
				summary: 'The cited paper distinguishes full-graph search Õ(p^(1/2)) from its special F_p algorithm Õ(p^(1/4)); both are exponential in log₂(p). Circulated as arXiv:1310.7789 (2013); the peer-reviewed version is the 2016 journal article. No current-best-algorithm survey is claimed.',
			},
			{
				year: 2016,
				name: 'GPST adaptive attack on SIDH (Galbraith\u2013Petit\u2013Shani\u2013Ti)',
				venue: 'Asiacrypt 2016',
				summary: 'Adaptive attack recovering a static SIDH key from malformed torsion points \u2014 the first strong hint that the auxiliary points were dangerous. Petit\u2019s torsion-point attacks on unbalanced SIDH parameters followed at Asiacrypt 2017.',
			},
			{
				year: 2023,
				name: 'Castryck\u2013Decru key recovery on SIDH/SIKE',
				venue: 'Eurocrypt 2023',
				summary: 'The early SIKEp434 implementation took about one hour. The SIKE team reported about twenty hours for SIKEp751 and noted that later versions were faster. The result was disclosed in 2022 and published at EUROCRYPT 2023.',
			},
			{
				year: 2013,
				name: 'Kuperberg collimation against class-group actions',
				venue: 'TQC 2013',
				summary: 'Sub-exponential quantum attack model that drives CSIDH parameter sizes well above the original proposal. Posted to arXiv in 2011 and published at TQC 2013.',
			},
		],
		references: [
			{
				authors: 'Yi Ouyang, Wei Wei, Zheng Xu',
				year: 2026,
				title: 'Smoothness of Shortest Isogenies to Frobenius Conjugates',
				venue: 'ePrint 2026/2677; preprint, approved 31 October 2026',
				url: 'https://eprint.iacr.org/2026/2677',
			},
			{
				authors: 'Maher Mamah',
				year: 2026,
				title: 'Complexity Analysis and Security Implications of the New Isogeny-Path Algorithm',
				venue: 'ePrint 2026/1821; preprint, revised 30 October 2026',
				url: 'https://eprint.iacr.org/2026/1821',
			},
			{
				authors: 'Gustavo Banegas, Nia Dimitrova, Monika Trimoska',
				year: 2026,
				title: 'From if to Oops: Turning a conditional into a key-recovery oracle',
				venue: 'ePrint 2026/2542; preprint, approved 20 October 2026 (received 19 October)',
				url: 'https://eprint.iacr.org/2026/2542',
			},
			{
				authors: 'Won Kim, Jaeho Jeon, JeongHwan Lee, Suseong Lee, Young-Sik Kim, Changmin Lee',
				year: 2026,
				title: 'Power Analysis on SQIsign via Ideal Reconstruction from Quaternion Leakages',
				venue: 'ePrint 2026/2508; preprint, published 17 October 2026 (received 16 October)',
				url: 'https://eprint.iacr.org/2026/2508',
			},
			{
				authors: 'Delfs, Galbraith',
				year: 2016,
				title: 'Computing isogenies between supersingular elliptic curves over F_p',
				venue: 'Designs, Codes and Cryptography 78 (2016); preprint 2013',
				url: 'https://arxiv.org/abs/1310.7789v1',
			},
			{
				authors: 'Childs, Jao, Soukharev',
				year: 2014,
				title: 'Constructing elliptic curve isogenies in quantum subexponential time',
				venue: 'Journal of Mathematical Cryptology 8(1)',
				url: 'https://arxiv.org/abs/1012.4019v3',
			},
			{
				authors: 'Jao, De Feo',
				year: 2011,
				title: 'Towards quantum-resistant cryptosystems from supersingular elliptic curve isogenies',
				venue: 'PQCrypto 2011',
			},
			{
				authors: 'Castryck, Lange, Martindale, Panny, Renes',
				year: 2018,
				title: 'CSIDH: An efficient post-quantum commutative group action',
				venue: 'Asiacrypt 2018',
			},
			{
				authors: 'Castryck, Decru',
				year: 2023,
				title: 'An efficient key recovery attack on SIDH',
				venue: 'Eurocrypt 2023',
			},
			{
				authors: 'De Feo et al.',
				year: 2020,
				title: 'SQIsign \u2014 compact post-quantum signatures from quaternions and isogenies',
				url: 'https://sqisign.org',
			},
			{
				authors: 'NIST',
				year: 2026,
				title: 'Round 3 additional signatures: SQIsign',
				url: 'https://csrc.nist.gov/projects/pqc-dig-sig/round-3-additional-signatures',
			},
			{
				authors: 'NIST',
				year: 2026,
				title: 'NIST IR 8610 \u2014 Status Report on the Second Round of the Additional Digital Signature Schemes',
				venue: 'May 2026 \u2014 names the nine candidates advanced to Round 3 on 14 May 2026',
				url: 'https://doi.org/10.6028/NIST.IR.8610',
			},
			{
				authors: 'Aardal, Adj, Aranha, Basso, Borin, Canales Mart\u00ednez, Ch\u00e1vez-Saab, Corte-Real Santos, Dartois, De Feo, Duparc, Espitau et al.',
				year: 2026,
				title: 'SQIsign: algorithm specifications and supporting documentation, version 3.0',
				venue: 'Additional-signature Round 3 submission, 1 September 2026 \u2014 the source of the sizes and timings above',
				url: 'https://sqisign.org/spec/sqisign-20260901.pdf',
			},
		],
	},
];

export const MATURITY_LABEL: Record<Maturity, string> = {
	standardized: 'Standardized',
	selected: 'Selected',
	research: 'Research',
	broken: 'Broken',
};

export function formatBytes(n: number): string {
	if (n >= 1024) {
		const kib = n / 1024;
		return `${kib >= 100 ? kib.toFixed(0) : kib.toFixed(1)} KiB`;
	}
	return `${n} B`;
}

// --- Timeline ---------------------------------------------------------------
export type TimelineKind = 'theory' | 'broken' | 'standard' | 'milestone';

export interface TimelineEvent {
	year: number;
	title: string;
	kind: TimelineKind;
	body: string;
}

export const TIMELINE: TimelineEvent[] = [
	{
		year: 1978,
		title: 'McEliece cryptosystem',
		kind: 'theory',
		body: 'Robert McEliece proposes the first code-based encryption scheme. Decades of study have not produced a practical production break, though security estimates continue to change.',
	},
	{
		year: 1994,
		title: 'Shor’s algorithm',
		kind: 'milestone',
		body: 'Peter Shor publishes a polynomial-time quantum algorithm for integer factoring and discrete logs. These algorithms threaten RSA and schemes based on finite-field or elliptic-curve discrete logarithms, given a sufficiently capable fault-tolerant quantum computer.',
	},
	{
		year: 1996,
		title: 'Grover’s algorithm',
		kind: 'milestone',
		body: 'Grover gives a quadratic query speedup for unstructured search, such as idealized exhaustive key search or a generic preimage search. Different attack goals have different costs.',
	},
	{
		year: 2005,
		title: 'Learning With Errors (Regev)',
		kind: 'theory',
		body: 'Oded Regev introduces LWE, with reductions from worst-case lattice problems. This becomes the bedrock of modern lattice cryptography — Kyber, Dilithium, and FHE all descend from it.',
	},
	{
		year: 2016,
		title: 'NIST PQC competition opens',
		kind: 'milestone',
		body: 'NIST issues its call for post-quantum proposals. 82 candidates are submitted; the six-year selection process will define the standardised PQC portfolio.',
	},
	{
		year: 2022,
		title: 'SIKE broken',
		kind: 'broken',
		body: 'Castryck and Decru disclose classical key recovery against SIKE. The early SIKEp434 implementation took about one hour, compared with about twenty hours for SIKEp751.',
	},
	{
		year: 2022,
		title: 'Rainbow broken on a laptop',
		kind: 'broken',
		body: 'Ward Beullens reports key recovery in an average of 53 hours on a laptop for the second-round Rainbow SL I parameters. Third-round costs were projected separately. NIST did not select Rainbow.',
	},
	{
		year: 2024,
		title: 'FIPS 203 / 204 / 205 published',
		kind: 'standard',
		body: 'NIST publishes ML-KEM for key establishment (FIPS 203), plus ML-DSA and SLH-DSA for digital signatures (FIPS 204 and 205). ML-DSA is lattice-based and SLH-DSA is stateless and hash-based.',
	},
	{
		year: 2025,
		title: 'HQC selected for standardization',
		kind: 'milestone',
		body: 'On March 11, 2025, NIST chooses HQC for standardization as a code-based alternative to ML-KEM. This milestone is a selection. An HQC standard is still in development.',
	},
	{
		year: 2026,
		title: 'Structural estimates for Classic McEliece',
		kind: 'milestone',
		body: 'Weis (IACR ePrint 2026/1984, preprint) estimates key recovery below generic decoding costs under stated heuristics. A toy key is recovered; no practical production-key break is demonstrated.',
	},
];

export const TIMELINE_KIND_LABEL: Record<TimelineKind, string> = {
	theory: 'Theory',
	broken: 'Broken',
	standard: 'Standard',
	milestone: 'Milestone',
};

// --- Classical baseline for the handshake calculator -----------------------
// X25519 (ephemeral DH) + ECDSA P-256 (cert pubkey + cert sig + transcript sig).
// In TLS 1.3 the bytes-on-wire for the handshake key-exchange + auth are roughly:
//   client_key_share (KEM pubkey) + server_key_share (KEM ct)
//   + server cert pubkey + cert chain sig + transcript signature
// For an ephemeral DH like X25519 the "KEM" pubkey and "ciphertext" are both 32 B.
export interface ClassicalBaseline {
	name: string;
	kemPub: number;
	kemOut: number;
	sigPub: number;
	sigOut: number;
}

export const CLASSICAL_BASELINE: ClassicalBaseline = {
	name: 'X25519 + ECDSA P-256',
	kemPub: 32,
	kemOut: 32,
	sigPub: 64,
	sigOut: 64,
};

// Hybrid hedge: classical X25519 KEM shares + ECDSA P-256 cert pubkey & sigs
// added alongside the PQC scheme. This is the recipe used in current TLS hybrid drafts.
export const HYBRID_OVERHEAD: ClassicalBaseline = CLASSICAL_BASELINE;

// --- NIST PQC security categories ------------------------------------------
// Reference attack estimates from NIST's December 2016 Call for Proposals,
// §4.A.5. The category is defined by its symmetric benchmark. The numeric
// estimates depend on the attack and execution model, including MAXDEPTH.
export interface SecurityCategoryDescriptor {
	level: SecurityCategory;
	referenceEstimate: string;
	example: string; // representative classical primitive
	note: string;
}

export const SECURITY_CATEGORIES: SecurityCategoryDescriptor[] = [
	{
		level: 1,
		referenceEstimate: '2^143 classical gates or 2^170/MAXDEPTH quantum gates',
		example: 'Exhaustive key search of AES-128',
		note: 'AES-128 key-search benchmark. Representative designs target this level. Deployment profiles may require a higher category.',
	},
	{
		level: 2,
		referenceEstimate: '2^146 classical gates (SHA3-256 estimate)',
		example: 'Collision search on a 256-bit hash',
		note: 'The reference table lists a classical estimate. The category still calls for evaluating quantum attacks.',
	},
	{
		level: 3,
		referenceEstimate: '2^207 classical gates or 2^233/MAXDEPTH quantum gates',
		example: 'Exhaustive key search of AES-192',
		note: 'ML-KEM-768 and ML-DSA-65 target this category. Select parameters according to the applicable protocol and policy.',
	},
	{
		level: 4,
		referenceEstimate: '2^210 classical gates (SHA3-384 estimate)',
		example: 'Collision search on a 384-bit hash',
		note: 'The reference table lists a classical estimate. The category still calls for evaluating quantum attacks.',
	},
	{
		level: 5,
		referenceEstimate: '2^272 classical gates or 2^298/MAXDEPTH quantum gates',
		example: 'Exhaustive key search of AES-256',
		note: 'Conservative top-tier parameters (ML-KEM-1024, ML-DSA-87, SLH-DSA-256s).',
	},
];

// --- Glossary --------------------------------------------------------------
// Short, cite-able definitions for the jargon that appears throughout the lab.
// Grouped here so the UI can render them as a single section without duplication.
export interface GlossaryEntry {
	term: string;
	def: string;
}

export const GLOSSARY: GlossaryEntry[] = [
	{
		term: 'KEM (Key Encapsulation Mechanism)',
		def: 'The sender uses an encapsulation key to produce a shared secret and a ciphertext. In an honest exchange, the receiver uses its private decapsulation key and that ciphertext to derive the same secret. TLS 1.3 hybrid key exchange groups can combine a KEM secret with an ephemeral Diffie–Hellman secret.',
	},
	{
		term: 'IND-CCA2',
		def: 'Indistinguishability under adaptive chosen-ciphertext attack — the standard security notion for a KEM. ML-KEM and HQC achieve IND-CCA2 via the Fujisaki–Okamoto / HHK transforms applied to an IND-CPA core.',
	},
	{
		term: 'Lattice (and SVP)',
		def: 'A lattice L ⊂ ℝ^n is the set of integer linear combinations of a basis B. The shortest-vector problem (SVP) asks for the non-zero vector of minimum Euclidean length in L; it is NP-hard in the worst case.',
	},
	{
		term: 'LWE / Module-LWE',
		def: 'Learning With Errors: distinguishing (A, As + e) from uniform, where A is a uniform matrix, s a secret vector, and e small noise. Module-LWE replaces vectors with elements of R_q = ℤ_q[x] / (x^n + 1) for efficiency.',
	},
	{
		term: 'NTRU',
		def: 'The <a href="https://www.ntru.org/f/hps98.pdf#page=2">original NTRU encryption scheme</a> by Hoffstein, Pipher and Silverman uses cyclic multiplication with x<sup>N</sup> − 1, so x<sup>N</sup> = 1. The related <a href="https://falcon-sign.info/falcon.pdf#page=22">Falcon signature scheme</a> uses x<sup>n</sup> + 1, so x<sup>n</sup> = −1. Falcon’s public key is h = g/f in that polynomial ring modulo q.',
	},
	{
		term: 'Goppa code / MDPC',
		def: 'Goppa codes are an algebraic family with very efficient bounded-distance decoding; the basis of Classic McEliece. MDPC (Moderate-Density Parity-Check) codes are sparser and underpin BIKE.',
	},
	{
		term: 'Syndrome decoding',
		def: 'Given parity-check matrix H and syndrome s, find low-weight e with He^T = s. NP-complete for general linear codes (Berlekamp–McEliece–Tilborg, 1978).',
	},
	{
		term: 'MQ problem',
		def: 'Solve a system of m quadratic polynomials in n variables over a finite field. NP-complete; the basis of multivariate cryptography.',
	},
	{
		term: 'Isogeny / supersingular curve',
		def: 'An isogeny is a non-zero morphism φ: E_1 → E_2 between elliptic curves that respects the group law. "Supersingular" curves have a particularly rich endomorphism ring; their isogeny graph is the playground of SIKE / CSIDH / SQIsign.',
	},
	{
		term: 'Shor’s algorithm',
		def: 'Peter Shor (1994): polynomial-time quantum algorithms for integer factoring and discrete logarithms. With sufficient fault-tolerant quantum hardware, these algorithms threaten RSA and schemes based on finite-field or elliptic-curve discrete logarithms.',
	},
	{
		term: 'Grover’s algorithm',
		def: 'Quadratic query speedup for unstructured search. For ideal unstructured search, the quantum query count scales with the square root of the number of possibilities. Hardware, circuit depth and the attack goal determine the cost of a concrete attack.',
	},
	{
		term: 'Hybrid (in PQ deployment)',
		def: 'Combining classical and PQ components. Preserving security when one breaks requires a robust composition for the intended property, including appropriate binding and downgrade resistance; merely combining algorithms is insufficient.',
	},
	{
		term: 'Harvest now, decrypt later',
		def: 'Someone records ciphertext and public handshake data today. A future quantum computer that can break the key-establishment scheme could make the stored ciphertext readable.',
	},
	{
		term: 'NIST PQC rounds & FIPS 203/204/205',
		def: 'NIST’s post-quantum standardisation ran four rounds (2016–2025). FIPS 203 specifies ML-KEM, derived from CRYSTALS-Kyber. FIPS 204 specifies ML-DSA, derived from CRYSTALS-Dilithium. FIPS 205 specifies SLH-DSA, derived from SPHINCS+. Use the FIPS specification for interoperability with the standardized scheme. Falcon is being standardised as FIPS 206 / FN-DSA; HQC was selected in 2025; additional signatures run in a separate on-ramp, whose Round 3 opened on 14 May 2026 when NIST advanced nine of its candidates (NIST IR 8610).',
	},
];

