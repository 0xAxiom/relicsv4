# 20 — Hook security evidence (local, non-audit)

This page records a reproducible local security-readiness snapshot for
`src/ExampleV4Hook.sol`. It is an evidence packet for review, **not an audit,
not a deployment proof, not a routing approval, and not competition acceptance**.
The repository remains an unaudited educational template.

## Snapshot

- **Run date:** January 1, 2027, 4:06 PM PST
- **Source commit:** verify with `git rev-parse HEAD` when reproducing; this human-readable snapshot intentionally avoids pinning a mutable commit hash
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
- **Full Solidity suite:** `120 passed, 0 failed, 0 skipped`
- **Focused hook suite:** `68 passed, 0 failed, 0 skipped`
- **Runtime sizes:** `ExampleV4Hook 9,296`, `ExampleOnchainRenderer 6,249`, `OrbitalRenderer 6,004`, `StrataRenderer 5,492` bytes; all remain below the 24,576-byte EIP-170 limit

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

For a single local receipt that runs the static gates, focused hook tests, and
renderer size measurement in sequence:

```bash
npm run hook:security
```

The runner stops at the first failed step and is deliberately local-only. It
does not broadcast, submit a registry or routing packet, or create a deployment
claim. Its final success line means only that the repository checks ran
successfully against the current checkout.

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

- The focused hook suite must report **68 passed, 0 failed, 0 skipped**. It includes a direct
  regression test proving that a matching sqrt price with a mismatched opening tick is rejected
  before market state writes. Renderer
runtime sizes must remain below the EIP-170 24,576-byte limit; the size command
is an observation gate, not a substitute for renderer tests.

## Latest core-gate rerun — January 1, 2027, 4:06 PM PST

The core executable evidence was rerun against the current checkout. The full
Foundry suite and renderer size gate were also rerun during this refresh:

```text
forge test
10 test suites: 120 passed, 0 failed, 0 skipped

forge test --match-path 'test/unit/ExampleV4Hook.t.sol'
1 test suite: 68 passed, 0 failed, 0 skipped

forge build --sizes | grep -E 'Renderer|ExampleV4Hook'
ExampleV4Hook              9,296 runtime bytes
ExampleOnchainRenderer     6,249 runtime bytes
OrbitalRenderer            6,004 runtime bytes
StrataRenderer             5,492 runtime bytes

npm run hook:security
Hook security evidence passed: all local gates completed.

npm run docs:links
91 relative links passed

npm run manifest:check
Manifest up to date (145 files).

npm run secrets:scan
no secrets or private data detected

git diff --check
passed
```

The hook risk receipt remained `actualMask: 0x1440`, `returnDeltaFlagsEnabled: []`, `sourceRiskScore.total: 8`, and `sourceRiskBand: medium`. The gas-ceiling guard reported 3 checks passed and 0 failed. Foundry emitted the repository's existing lint warnings; they did not fail compilation or tests.

## Verified local receipt — December 24, 2026, 4:10 PM PST

The evidence snapshot was exercised from the repository root on December 24, 2026 at 4:10 PM PST. The run was performed against the current working-tree source; reproduce the exact source binding with `git rev-parse HEAD` before review.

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

npm run docs:links && npm run manifest:check && npm run secrets:scan && git diff --check
91 relative links passed; manifest up to date (144 files); no secrets/private data detected; whitespace check passed
```

The direct callback ceiling assertions remain the authoritative callback-only gas evidence. The
`forge test --gas-report` rows include PoolManager and test-harness overhead; the aggregate
`afterSwap` row may exceed 100,000 gas without showing that the callback-only assertion crossed its
100,000-gas ceiling. Record both outputs, but do not compare the aggregate row to the callback-only
threshold.

The complete local evidence pass above covered callback risk and gas guards, permission/docs coupling,
MarketState ABI and signal manifest checks, the security checklist, the competition-rule boundary,
public-claims scan, documentation links, export-manifest freshness, full Solidity tests, focused hook
tests, secret scanning, and whitespace validation. Foundry emitted existing lint warnings in unrelated
transfer checks, naming conventions, and explicitly bounded casts; these are warnings, not test
failures, and are not represented as audit findings here.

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
