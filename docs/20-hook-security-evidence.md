# 20 — Hook security evidence (local, non-audit)

This page records a reproducible local security-readiness snapshot for
`src/ExampleV4Hook.sol`. It is an evidence packet for review, **not an audit,
not a deployment proof, not a routing approval, and not competition acceptance**.
The repository remains an unaudited educational template.

## Snapshot

- **Run date:** December 22, 2026, 10:10 AM PST
- **Git HEAD:** `05bdc40fcc979e8f4a1136f7674bc58e9859a2ce`
- **Hook permissions:** `afterInitialize`, `afterAddLiquidity`, `afterSwap`
- **Permission mask:** `0x1440`
- **Return-delta permissions:** none
- **Permission-only risk score:** `4`
- **Composite source-risk score:** `8` (`medium` review band)
- **External calls in the observation path:** trusted `PoolManager.getSlot0` reads only
- **Upgrade mechanism:** no proxy upgrade mechanism detected; one-shot owner-gated binding remains
- **Constructor configuration:** zero PoolManager, art-token, and initial-owner addresses are rejected
  before the hook can be used; a zero owner would strand canonical-pool binding
- **Token handling in the observation path:** none detected
- **Full Solidity suite:** `116 passed, 0 failed, 0 skipped`
- **Focused hook suite:** `64 passed, 0 failed, 0 skipped`
- **Renderer runtime sizes:** `ExampleOnchainRenderer 18,327`, `OrbitalRenderer 18,572`, `StrataRenderer 19,084` bytes

The composite score is an automated triage heuristic based on the local
`v4-security-foundations` categories. It is not a safety rating and does not
replace focused review, fuzzing, invariants, fork testing, or an independent
audit before any real-value deployment.

## What is covered

The current hook evidence checks that:

- `BaseHook` supplies PoolManager-gated callback wrappers.
- Every enabled observation callback validates the complete canonical `PoolKey`
  before reading the pool or writing state.
- The hook address field is pinned in addition to PoolId, currencies, fee, and
  tick spacing.
- Constructor-supplied PoolManager, art-token, and owner addresses remain the
  only address inputs; the static risk gate rejects non-zero hardcoded address
  literals in the hook source.
- Binding is one-shot and must happen before pool initialization.
- The opening sqrt price and tick are checked before initialization state writes.
- Observation callbacks return selectors and zero deltas only.
- The mapping seam remains `internal pure`, fixed-size, and free of loops,
  untrusted external calls, NFT work, rendering, and financial accounting.
- Swap classification is tested for both currency orderings.
- Wrong-fee, wrong-currency, wrong-spacing, wrong-hook, and unbound callback
  attempts revert without advancing market state.
- The observation callback gas tests enforce a local hard ceiling of 100,000 gas.

## Reproduce the static gates

Run from the repository root:

```bash
npm run hook:risk
npm run hook:gas-ceilings
npm run hook:permission-docs
npm run hook:marketstate-abi
npm run hook:signal-manifest
npm run security:checklist
npm run public-claims
```

Expected key results for this snapshot:

```text
actualMask: 0x1440
returnDeltaFlagsEnabled: []
permissionRiskScore: 4
sourceRiskScore.total: 8
sourceRiskBand: medium
```

## Reproduce the executable tests

```bash
forge test --match-contract ExampleV4HookTest --gas-report
forge build --sizes | grep -E 'Renderer|ExampleV4Hook'
git diff --check
npm run secrets:scan
```

- The focused hook suite must report **64 passed, 0 failed, 0 skipped**. It includes a direct
  regression test proving that a matching sqrt price with a mismatched opening tick is rejected
  before market state writes. Renderer
runtime sizes must remain below the EIP-170 24,576-byte limit; the size command
is an observation gate, not a substitute for renderer tests.

## Verified local receipt — December 22, 2026, 10:10 AM PST

The evidence snapshot was exercised from the repository root on December 22, 2026 at 10:10 AM PST at Git HEAD `05bdc40fcc979e8f4a1136f7674bc58e9859a2ce`, with the following results:

```text
forge test
10 test suites: 116 passed, 0 failed, 0 skipped

forge build --sizes | grep -E 'Renderer|ExampleV4Hook'
ExampleV4Hook              16,787 runtime bytes
ExampleOnchainRenderer     18,327 runtime bytes
OrbitalRenderer            18,572 runtime bytes
StrataRenderer             19,084 runtime bytes

forge test --match-path 'test/unit/ExampleV4Hook.t.sol'
1 test suite: 64 passed, 0 failed, 0 skipped

audit/readiness static gates
actualMask: 0x1440; returnDeltaFlagsEnabled: []; sourceRiskScore.total: 8; sourceRiskBand: medium
Hook risk fixtures: passed; hook gas ceiling fixtures: passed
Permission/docs coupling: passed; MarketState ABI drift: passed; signal manifest: passed
Security checklist: passed; no live competition rules claimed; public claims: passed

npm run hook:gas-report
1 test suite: 64 tests passed, 0 failed, 0 skipped
ExampleV4Hook aggregate report: afterInitialize avg 31,420; afterAddLiquidity avg 62,580; afterSwap avg 88,725 gas

npm run docs:links && npm run manifest:check && npm run secrets:scan && git diff --check
91 relative links passed; manifest up to date (144 files); no secrets/private data detected; diff clean
```

The direct callback ceiling assertions remain the authoritative callback-only gas evidence. The
`forge test --gas-report` rows include PoolManager and test-harness overhead; the aggregate
`afterSwap` maximum reached 103,616 gas in this run and must not be compared to the 100,000-gas
callback-only ceiling. The static gas-ceiling guard and focused tests still passed.

The complete local evidence pass above covered callback risk and gas guards, permission/docs coupling,
MarketState ABI and signal manifest checks, the security checklist, the competition-rule boundary,
public-claims scan, documentation links, export-manifest freshness, full Solidity tests, focused hook
tests, gas reporting, secret scanning, and whitespace validation. Foundry emitted existing lint
warnings in unrelated transfer checks, naming conventions, and explicitly bounded casts; these are
warnings, not test failures, and are not represented as audit findings here.

## Review boundary

This packet does not establish:

- a deployed address, live runtime bytecode, or source verification;
- a successful fork rehearsal or real swap lifecycle;
- resistance to economic manipulation of market-derived art signals;
- eligibility for any current competition or registry;
- independent review, live deployment evidence, or production readiness.

Before a real-value launch, repeat the checks against the exact v4 core and
periphery versions, add fork/lifecycle evidence, review owner powers and
constructor configuration, and obtain independent security, legal, and
economic review.
