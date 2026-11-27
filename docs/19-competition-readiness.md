# 19 — Competition and hook-readiness packet

This repo can be used as a local evidence bundle for a Uniswap v4 hook experiment, but a local
bundle is not a submission, listing, audit, route approval, or proof of acceptance. Before writing
anything public about a contest, grant, Hooklist entry, or routing review, verify the current rules
and schema from public upstream sources at the time of submission.

The safe default is: **prepare facts locally; submit nothing automatically.**

## Competition-source boundary (checked 2026-11-27)

Melted identified a possible **$10,000 Uniswap v4 hook competition** as a product axis. A current
rules intake was re-checked on **November 27, 2026** against the official Uniswap Foundation
builder surface, current v4 developer resources, the current builder-support page, and the current
routing-allowlist page. Those sources do **not** establish an open contest, current prize, deadline,
eligibility, or acceptance status for this repository. An older official Uniswap Foundation builder
update contains a historical reference to the ETHGlobal New Delhi event beginning **October 26,
2025**, where hackers could win *up to* $10,000 for projects built with v4 hooks. That historical
announcement is not a current rules page and does not establish that the event is open now.

The current official builder surface points builders toward grants, the Hook Incubator, Hook Design
Lab, audit subsidies, and router support; it does not publish a $10,000 hook-contest rule set. The
official v4 docs describe hook mechanics and deployment requirements, not contest eligibility. The
current builder-support and routing-allowlist pages describe routing compatibility review and custom-
hook support, not a contest submission or acceptance path; the routing review is explicitly not a
security audit and does not confer routing status. The official Hooklist describes registry submission and separately
states that registry submission does not automatically allowlist a hook for routing. Keep the local
intake absent or `not-verified`; do not convert the historical event reference into a live deadline,
eligibility, submission, or acceptance claim.

Before any contest-specific wording or submission, record a fresh, human-reviewed rules intake with
an HTTPS source, reviewed-section markers, source digest, access date, deadline state, eligibility,
judging criteria, required artifacts, licensing terms, and the separate external-action approval.
Until then, use only the generic local readiness language in this document. This is a source
verification boundary, not evidence that no such competition exists.

Reviewed public sources:

- [Uniswap Foundation builder update #35](https://www.uniswapfoundation.org/blog/builder-update-35) — historical v4-hook hackathon prize reference; not current contest rules.
- [Uniswap Hooklist](https://github.com/Uniswap/hooklist) — registry scope and routing boundary.
- [Uniswap builder support](https://developers.uniswap.org/docs/ecosystem/builder-support/build-with-us) — current public builder-support surface; routing review is compatibility-only.
- [Routing for hooked pools](https://support.uniswap.org/hc/en-us/articles/48291859140621-Routing-for-hooked-pools) — current routing criteria and manual-review boundary for hooks using `afterSwap`.
- [Local rules-intake checker](../scripts/check-competition-rules-intake.mjs) — fail-closed fields and freshness rules.

CI mirrors that boundary in `.github/workflows/hook-readiness.yml`: it runs the local hook-risk,
gas-ceiling, hook-permission-docs drift, MarketState/web-ABI drift, competition-rules intake,
competition-rules template, readiness-fixture, readiness-generator boundary, workflow-fixture,
public-claims, docs-link, public-export-manifest, secret-scan, focused hook-test, and gas-report
gates with no secrets and no submission/deployment step. The additional local
`npm run security:checklist` / `npm run security:checklist:fixtures` guard keeps `SECURITY.md`'s
fork audit checklist aligned with the v4 callback, NoOp, oracle-use, gas, fuzz, invariant, fork,
public-claims, and secret-scan gates before a packet treats the human checklist as current. A green
workflow is evidence that the local gates still hold; it is not a listing, routing approval, audit,
competition submission, or competition acceptance.

## What this packet checks today

`ExampleV4Hook` is intentionally observation-only:

| Enabled callback | Purpose | Risk note |
| --- | --- | --- |
| `afterInitialize` | Reject a wrong opening price after the canonical pool initializes. | Low; one-time lifecycle guard. |
| `afterAddLiquidity` | Observe liquidity events and update bounded art state. | Low; returns zero delta. |
| `afterSwap` | Observe swap deltas and update bounded art state. | Medium; hot-path state update, but no returned delta. |

Everything else stays off, especially:

- `beforeSwap`
- `beforeRemoveLiquidity`
- all four return-delta flags
- donate callbacks

The required address mask is therefore still `0x1440`.

## Local static gate

Run:

```bash
npm run hook:risk
npm run hook:risk:fixtures
npm run hook:gas-ceilings
npm run hook:gas-ceilings:fixtures
npm run hook:gas-report
npm run hook:permission-docs
npm run hook:permission-docs:fixtures
npm run hook:marketstate-abi
npm run hook:marketstate-abi:fixtures
npm run hook:signal-manifest
npm run hook:signal-manifest:fixtures
npm run security:checklist
npm run security:checklist:fixtures
npm run competition:rules
npm run competition:rules:example
npm run competition:rules:fixtures
npm run hook:readiness:fixtures
npm run hook:readiness:generator
npm run hook:readiness:generator:fixtures
npm run hook:readiness:workflow
npm run hook:readiness:workflow:fixtures
npm run public-claims
npm run public-claims:fixtures
npm run docs:links
npm run docs:links:fixtures
npm run manifest:check
npm run secrets:scan
```

The script parses `src/ExampleV4Hook.sol`, extracts `getHookPermissions()`, and fails closed unless:

1. the enabled permissions exactly match `afterInitialize + afterAddLiquidity + afterSwap`,
2. the computed low-14-bit mask is `0x1440`,
3. no return-delta hook is enabled,
4. no `tx.origin` authorization signal is present in the hook source,
5. no `block.timestamp` signal is present in the hook source,
6. no `block.prevrandao` randomness signal is present in the hook source,
7. no `blockhash(...)` randomness signal is present in the hook source,
8. no `delegatecall` or `selfdestruct` signal is present in the hook source,
9. no payable `receive()` / `fallback()` entrypoint or payable function is present in the hook
   source, so the observation hook cannot quietly become an ETH custodian or accidental payment surface,
10. `bindCanonicalPool` remains the only `onlyOwner` hook configuration function declared by the
    hook source, so future forks cannot add an owner-controlled hot-path or signal-tuning surface
    without failing the local readiness gate,
11. `ExampleV4Hook` still inherits `BaseHook`, wires the constructor's `poolManager_` into
    `BaseHook(poolManager_)`, and visibly rejects a zero PoolManager address, so the static gate
    treats inherited PoolManager caller verification as an explicit dependency rather than an
    assumption,
12. no untrusted external-call signal appears inside the observation hot path (callbacks plus `_evolveState`), including interface-cast calls such as `IToken(token).balanceOf(...)` and low-level `.call{...}`, `.call(...)`, `.staticcall(...)`, or `.callcode(...)` patterns that bypass ordinary method-call scanning,
13. no contract-creation signal (`new`, `create`, or `create2`) appears inside the observation hot path,
14. no inline assembly appears inside the observation hot path, because assembly can hide calls,
   storage writes, contract creation, and gas hazards from the static gate,
15. no token-transfer or PoolManager accounting signal (`sync`, `settle`, `settleFor`, `take`,
   `clear`, `mint`, or `burn`) appears inside the observation hot path,
16. no observation hot path reads `hookData` or creates a custom swap-data dependency,
17. hook-data callback parameters stay unnamed, so a future custom routing-data dependency cannot
    hide behind a renamed bytes parameter,
18. callback sender/router address parameters stay unnamed, so a future router/user identity
    dependency cannot hide behind a renamed first address parameter,
19. the `afterSwap` `SwapParams` parameter stays unnamed, so buy/sell classification cannot drift
    from final `BalanceDelta` into router intent fields such as `zeroForOne` or `amountSpecified`,
20. no observation hot path reads `msg.sender` or a router `sender` value for identity/routing,
21. no `for` / `while` / `do` loop signal appears inside observation callbacks or `_evolveState`,
22. no `unchecked` arithmetic block appears inside observation callbacks or `_evolveState`, so
    counters, epoch math, and compact art-state updates cannot wrap silently in the hot path,
23. `_evolveState` remains `internal pure`, so the customizable market-mapping seam cannot read live chain state directly,
24. `_evolveState` mixes every normalized `MarketEvent` discriminator into the rolling entropy hash
    (`isSwap`, `isBuy`, `volume`, signed `liquidityDelta`, `tick`, and `observationBlock`), so
    liquidity events with different sizes or event classes cannot collapse into identical art-entropy transitions,
25. `_evolveState` is located and included in the hot-path scan, so the customizable mapping seam cannot quietly add loops, unchecked arithmetic, token settlement, sender identity, block randomness, contract creation, inline assembly, or unreviewed external-call dependencies,
26. one-shot canonical pool binding rejects zero pool ids, duplicate or inverted currency order,
    missing art-token pairs, mismatched PoolId values, zero expected opening price, and already-
    initialized pools before any binding state is written,
27. every enabled observation callback still calls `_validatePoolKey(key)`,
28. every enabled observation callback still performs that PoolKey validation before any observation
    read, event emission, or market-state write,
29. swap and liquidity observation callbacks still read the current tick from
    `poolManager.getSlot0(key.toId())`, and only after the full PoolKey has been validated, so a
    fork cannot quietly replace live pool price with a stale fixture or constant,
30. `_validatePoolKey` itself still pins the full canonical identity: `key.hooks == address(this)`,
    the bound-state flag, `key.toId() == canonicalPoolId`, both currencies, fee, and tick spacing,
31. `_validatePoolKey` rejects the wrong `hooks` field before deriving or accepting a PoolId, so a
    stale hand-copied PoolId cannot bypass the hook-address identity check,
32. `afterInitialize` still rejects an unexpected opening `sqrtPriceX96` / tick before writing market state,
33. `afterInitialize` still returns `BaseHook.afterInitialize.selector`, so selector drift cannot
    silently break the initialization callback while the permission bit remains enabled,
34. `afterSwap` and `afterAddLiquidity` still return zero deltas,
35. the hook source does not declare public/external callback implementations that could bypass
    `BaseHook`'s PoolManager-gated wrappers, and
36. the permission risk score remains in the low self-review band.

The unit suite also exercises the full PoolKey boundary on the hot swap path: a callback using the
right hook address but a different fee is rejected before it can read the tick or mutate market
state. This is separate from the wrong-`hooks`-field case; both identity dimensions remain
covered.

The permission-only score is intentionally distinct from the composite source-risk score: the
starter's enabled callback permissions remain low-risk, while the current composite heuristic may
be medium because it also counts PoolManager reads, mutable state, and owner-gated binding. Do not
collapse those two numbers into a single "low risk" public claim.

It also emits a composite source-risk score using the v4 security-foundations categories:
permissions, callback external-call surface, mutable-state complexity, upgradeability/admin-control
signals, and token-handling signals. Owner powers such as the one-shot `bindCanonicalPool` control
are scored as a visible review item even when they are not proxy upgradeability. For the starter hook
this is still an automated triage heuristic, not an audit verdict. A medium composite score means
exactly what it says: local experiment packaging can continue, but any real deployment or
competition wording still needs independent review and live source/rules verification.

This is a static source check. It complements, but does not replace, Foundry unit/fuzz/invariant
tests, gas profiling, fork rehearsal, source verification, independent review, and live runtime
checks.

`npm run hook:gas-ceilings` separately guards the gas-budget tests themselves. It parses
`test/unit/ExampleV4Hook.t.sol` and fails closed unless the focused `afterInitialize`, `afterSwap`,
and `afterAddLiquidity` callback gas tests exist, measure `gasleft()` before and after the direct
callback, assert the measured `gasUsed` against named ceiling constants, and keep those constants at
or below the 100,000 gas hard ceiling from the v4 security checklist. The fixture variant proves
raised ceilings, renamed tests, missing measurements, and missing assertions are rejected before a
readiness packet can treat gas evidence as meaningful. The direct callback tests are the authoritative ceiling
measurement: `forge test --gas-report` also reports the surrounding PoolManager/test harness call,
so its `afterSwap` row can be higher than the callback-only assertion without showing that the hook
callback itself crossed the ceiling. Record both outputs, but do not compare the aggregate row to the
callback-only threshold.

`npm run hook:permission-docs` keeps the human-facing permission map in sync with
`ExampleV4Hook.getHookPermissions()`. It parses the current source mask and enabled callbacks,
then fails closed unless AGENTS, README, docs/03, docs/04, docs/13, and this readiness guide still
mention the derived mask (`0x1440` today) and the enabled observation callbacks where those docs
teach the hook surface. The fixture variant proves stale mask wording, source permission drift, and
return-delta permission drift are rejected before a readiness packet can treat documentation as
release evidence.

`npm run hook:marketstate-abi` guards the seam between the hook and the web product surface. It
parses `IExampleHook.MarketState` and `apps/web/lib/abis.ts`, then fails closed unless the
`getMarketState()` tuple components match the Solidity struct exactly by field count, order, name,
and ABI type. The fixture variant proves missing fields, reordered fields, mistyped fields, and new
Solidity fields that were not mirrored into the web ABI are rejected. This matters because a hook
signal added for a renderer or competition demo should not leave the Explore/readiness surface
quietly decoding stale tuple positions.

`npm run hook:signal-manifest` guards [`hook-signal-manifest.json`](hook-signal-manifest.json), a
machine-readable map from `MarketState` fields to public signal labels. It parses
`IExampleHook.MarketState` and `config.collectionConfig.signals`, then fails closed unless the
manifest pins the expected source-file paths, keeps every field in exact order with the right ABI
type, identifies holder count as NFT-injected, labels every field `art-only-not-oracle`, keeps the
public `SignalMap` keys in sync, and keeps each `signalCoverage` entry tied to known config signal
keys and known `MarketState` fields with no duplicate coverage fields. The fixture variant proves
missing, reordered, or mistyped fields, unsafe financial-use labels, oracle/gating wording, stale signal
keys, stale source-file pointers, unknown coverage keys or fields, duplicate coverage fields, and
config-signal drift are rejected before a readiness packet treats the signal surface as public evidence.

`npm run security:checklist` guards the human-facing fork audit checklist in `SECURITY.md`. It fails
closed unless the checklist still calls out hook address bits/CREATE2 mining, PoolManager caller
verification, canonical PoolKey validation including the `hooks` field, disabled return-delta/NoOp
permissions, swap sign conventions for both currency orderings, bounded hook/renderer loops,
external-call trust/reentrancy/return-value review, market-state-not-oracle use, hook gas profiling,
fuzz/invariant/fork testing, holder-count transfer
accounting, representative `tokenURI` checks, locker/donation review, exact v4 periphery fork
rehearsal, and secret-scan/public-claims review before public packets. The fixture variant proves
missing PoolManager verification, missing return-delta/NoOp coverage, missing market-state oracle
caveats, missing fuzz/invariant/fork coverage, and unsafe "safe to deploy" wording are rejected.

`npm run competition:rules` validates an optional local `docs/competition-rules-intake.json` review
note. If the file is absent, it passes with an explicit "no live competition rules claimed" status.
`docs/competition-rules-intake.example.json` is the copy-ready blank intake template, and
`npm run competition:rules:example` keeps that template machine-validated in its default
not-verified state. If a human later records live rules, the checker requires
`sourceStatus: "live-verified"`, an HTTPS rules URL, a SHA-256 digest of the reviewed rules
page/content, named rule sections reviewed by a human, access date, human-access marker, allowed
chains, deadline, a human-reviewed `deadlineStillOpen` boolean, judging criteria, submission
destination, required artifacts, licensing terms, eligibility/deployment booleans, and separate external-action notes before any local packet can
carry contest facts such as a prize or deadline. Live-verified access dates must not be in the
future and must stay within the checker’s freshness window (14 days by default), so an old rules
note cannot keep carrying contest facts after the public source may have changed. It also refuses
`eligibilityClaimed: true` unless `deadlineStillOpen: true`, so a closed or unknown deadline cannot
be converted into a current eligibility claim. It rejects
pre-filled human authorization and unsafe approval/audit/endorsement wording so Melted's prize note
cannot silently become a public eligibility claim.

`npm run competition:rules:fixtures` proves the rules-intake guard accepts an empty not-verified
intake and a complete sourced intake while rejecting unsourced prize/deadline values, eligibility
claims without live rules, unsourced external-action lists, missing rules-page digests, missing reviewed-section markers, missing
human access, future or stale access dates, missing deadline-open status, eligibility claims after a
closed deadline, missing required artifacts, deployment/signing
requirements without explicit external-action notes, placeholder localhost/example/test rule,
submission, or prize-source URLs in live-verified intakes, and approval wording.

`npm run hook:readiness:check` validates the generated local packet before anyone reuses it. It
fails closed unless the packet matches the current Git HEAD, changed-file set, mirror origin, hook
source hash, command evidence, caveats, upstream-review boundaries, and synchronized `generatedAt`
stamps across the Hooklist, competition, and routing drafts. This prevents a fresh-looking bundle
from mixing drafts generated from different runs.

`npm run hook:readiness:generator` statically guards the packet generator itself. It fails closed
unless `scripts/prepare-hook-readiness-packet.mjs` still records the full local command-evidence
set, writes all five local evidence files through a temporary directory, keeps Hooklist,
competition, and routing drafts at `not-submitted` with null deployment/rules identifiers, keeps
the external-review checklist explicit, and contains no deploy, secret, GitHub-write,
package-publish, network-fetch, or shell submission signals. This covers the witness-maker, not
just the witness.

`npm run hook:readiness:generator:fixtures` fixture-tests that generator guard against temporary
mutated generators. The valid generator must pass, while missing secret-scan/competition/workflow
evidence, missing local draft files, submitted statuses, prefilled competition rules, missing human
authorization review, and deploy/network/private-key/GitHub-write signals must fail with the
expected reason.

`npm run hook:readiness:workflow` guards the GitHub Actions boundary for this packet. It parses
`.github/workflows/hook-readiness.yml` and fails closed unless the workflow remains read-only,
keeps the local-only evidence caveat, pins explicit bounded job timeouts for the static and Foundry
evidence jobs, installs dependencies with lockfile-reproducible `npm ci` rather than an
`npm install` fallback, disables persisted checkout credentials in every checkout step, runs the required
static/docs/secret-scan/Foundry gates, and contains no secret context, broadcast deploy, private-key,
package-publish, GitHub-write, artifact-upload, privileged `pull_request_target`, or submission signals.
This keeps the CI witness from drifting into deployment or external-submission behavior.

`npm run hook:readiness:workflow:fixtures` fixture-tests that workflow boundary guard against
temporary mutated workflows. The valid workflow must pass, while missing self-fixture coverage,
missing or excessive job timeouts, `npm install` fallbacks, secret context, broadcast deploy scripts, GitHub write commands,
write permissions, persisted checkout credentials, privileged `pull_request_target` triggers, and network/file submission commands must fail with the expected reason. This
makes the CI guard corrigible instead of just another unchecked witness.
It also rejects `actions/upload-artifact`, so local review packets cannot quietly become durable CI
attachments that look like an externally published evidence bundle.

`npm run hook:risk:fixtures` exercises the static gate against temporary mutated copies of the
hook source. The current source must pass, while every synthetic one-bit permission drift across all
14 v4 hook flags, synthetic `tx.origin` usage, synthetic `block.timestamp` usage, synthetic
synthetic `block.prevrandao` usage, synthetic `blockhash` usage, synthetic `delegatecall` / `selfdestruct` runtime-control signals, synthetic callback-local token handling,
synthetic payable `receive()` / `fallback()` ETH custody entrypoints, synthetic payable functions,
synthetic missing BaseHook inheritance, synthetic constructor PoolManager wiring drift, synthetic missing zero-PoolManager constructor guards,
synthetic public/external hook callback entrypoints that would bypass `BaseHook`'s PoolManager-gated wrappers,
synthetic unexpected `onlyOwner` hook configuration functions,
synthetic PoolManager accounting calls,
synthetic hot-path contract creation, synthetic hot-path inline assembly,
synthetic hookData dependence, synthetic named hook-data callback parameters, synthetic named callback sender/router parameters, synthetic named afterSwap params parameters, synthetic sender-identity dependence, synthetic callback loops,
synthetic `_evolveState` loops, synthetic `_evolveState` unchecked arithmetic blocks, synthetic `_evolveState` entropy omissions, synthetic `_evolveState` non-pure signatures, synthetic `_evolveState` external-call dependencies, synthetic interface-cast external-call dependencies, synthetic low-level call-with-value / `staticcall` / `callcode` dependencies, missing PoolKey
validation, late PoolKey validation after an observation read, missing or pre-validation current-tick reads, missing `_validatePoolKey` canonical identity checks, late hook-address checks inside `_validatePoolKey`, missing or late initial-price validation, wrong `afterInitialize` selector returns, and non-zero observation callback deltas must fail with the expected reason. This keeps
the local competition/readiness gate honest: it is not enough for the happy-path source to pass; the
guard itself has to prove it catches permission, authorization, entropy, runtime-control,
token-accounting, routing-data, swap-intent, sender-identity, boundedness, arithmetic-wrap, customizable mapping drift,
pool-validation, current-tick observation drift, opening-price guard drift, selector drift, assembly-obfuscation drift, and zero-delta drift across the whole v4 flag matrix called out by the v4 security
checklist.

`npm run public-claims` scans README, SECURITY, CONTRIBUTING, and `docs/*.md` for public wording
that would overstate this starter's status: audit claims, production-ready claims, guarantees,
safe-to-deploy/trade/use claims, endorsement claims, routing/competition approval claims, and "LP
burned" language. Explicit negative caveats such as "not audited", "not production-ready", and
"do not claim the hook is safe to deploy" are allowed. The fixture variant proves the unsafe forms
fail while the required caveat forms still pass.

`npm run docs:links` scans README, CONTRIBUTING, SECURITY, and `docs/*.md` for relative Markdown
links that point at missing files or missing Markdown anchors. It is offline-only and skips external
URLs, so it can run in the local packet and CI without turning a documentation check into a network
or submission surface. The fixture variant proves valid file/anchor links pass while missing files
and stale anchors fail before a readiness packet treats the public docs as navigable evidence.

## Public-source intake before any external claim

### Competition-source check — November 13, 2026

The repository's current local intake remains deliberately unverified: no official rules page,
submission deadline, judging rubric, or eligibility statement for a claimed **$10,000 Uniswap v4
hook competition** has been recorded here. The official Uniswap sources reviewed for this run describe
builder support, hook development programs, and routing/allowlisting paths, but they do not establish
that competition claim for this repository. Treat Melted's $10,000 note as a lead for human follow-up,
not as a public fact. Do not add prize, deadline, eligibility, or acceptance language to
`docs/competition-rules-intake.json` until a human verifies the exact official source.

Sources reviewed on November 13, 2026:

- Uniswap Developers — Build with Us: <https://developers.uniswap.org/docs/ecosystem/builder-support/build-with-us>
- Uniswap Foundation — Build: <https://www.uniswapfoundation.org/build>
- Uniswap Foundation — v4 Hook Design Lab: <https://www.uniswapfoundation.org/v4-hooks>

These are source leads, not competition rules and not an application or submission. The local
`competition:rules` gate should continue to report `no live competition rules claimed` until the
exact rules source is independently confirmed.

Before claiming eligibility for any current competition or registry process:

1. read the live official competition/rules page,
2. record the URL and access date in a local review note,
3. verify allowed chains, deadline, judging criteria, submission form, licensing, and required
   artifacts,
4. check whether unaudited educational examples are eligible,
5. remove any unsupported wording like "approved", "accepted", "safe", "audited", "endorsed",
   or "production-ready", and
6. keep `submissionStatus` as `not-submitted` until a human explicitly performs the external
   action.

If the rules require deployment, signing, payment, or account submission, stop: those are outside
this repo's autonomous loop.

## Evidence bundle checklist

A review packet should include real outputs, not prose alone:

- `npm run hook:risk`
- `npm run hook:risk:fixtures`
- `npm run hook:gas-ceilings`
- `npm run hook:gas-ceilings:fixtures`
- `npm run hook:permission-docs`
- `npm run hook:permission-docs:fixtures`
- `npm run hook:marketstate-abi`
- `npm run hook:marketstate-abi:fixtures`
- `npm run hook:signal-manifest`
- `npm run hook:signal-manifest:fixtures`
- `npm run security:checklist`
- `npm run security:checklist:fixtures`
- `npm run competition:rules`
- `npm run competition:rules:example`
- `npm run competition:rules:fixtures`
- `npm run hook:readiness:fixtures`
- `npm run hook:readiness:generator`
- `npm run hook:readiness:generator:fixtures`
- `npm run hook:readiness:workflow`
- `npm run hook:readiness:workflow:fixtures`
- `npm run public-claims`
- `npm run public-claims:fixtures`
- `npm run docs:links`
- `npm run docs:links:fixtures`
- `npm run manifest:check`
- `forge build`
- focused hook tests, e.g. `forge test --match-contract ExampleV4HookTest`
- focused hook gas profile, e.g. `forge test --match-contract ExampleV4HookTest --gas-report`
- full feasible Solidity suite, `forge test`
- renderer size gate if renderer code changed: `forge build --sizes | grep -E "Renderer"`
- docs link check: `node scripts/check-links.mjs`
- secret scan before any commit: `npm run secrets:scan`

For a local machine-readable packet, run:

```bash
npm run hook:readiness
npm run hook:readiness:check
```

This writes:

- `output/hook-readiness/latest/release-evidence.json` — command stdout/stderr, exit codes,
  `submissionStatus: not-submitted`, current Git HEAD/origin/status, changed-file list at packet
  time, local Node/npm/Forge/git versions, a SHA-256 digest of `src/ExampleV4Hook.sol`, the
  parsed `hook:risk` summary including permission and composite source-risk scores, and an
  explicit external-review checklist that keeps live rules, eligibility, deployment/runtime,
  routing, claims, and human-authorization work marked `required-before-external-use`. The command
  evidence includes the MarketState/web-ABI drift guard, the hook-readiness workflow guard, their
  self-fixtures, the public-export manifest freshness check, and the secret scan, so the packet does not treat an
  untested CI witness, stale web tuple, stale clean-room inventory, or an unscanned worktree as release evidence. It also carries reference-only upstream
  starting points for Hooklist schema/issue review and routing intake review, with
  `status: reference-only-not-live-verified`, `competitionRules: null`, and `liveCheckedAt: null`
  until a human verifies current public sources.
- `output/hook-readiness/latest/hook-readiness.md` — a human-readable copy of the same evidence.
  It includes a `Local evidence files` section naming every generated JSON/Markdown file in the
  packet, and the checker rejects markdown that omits one, so a reviewer can see when a draft has
  been detached from the rest of the local bundle.
- `output/hook-readiness/latest/hooklist-local-draft.json` — a local Hooklist intake draft with
  deployment fields deliberately left null and `liveUpstreamSchemaChecked: false` until a human
  verifies the current public Hooklist schema and issue template. It records local-source-only
  routing facts for human review: the starter hook requires no custom swap data, returns no deltas,
  and ignores `hookData`; live router compatibility still requires quote and swap-path tests.
- `output/hook-readiness/latest/competition-local-draft.json` — a separate competition intake
  draft with rule-source status `not-verified`, `eligibilityClaimed: false`, and live-rule fields
  left null until a human verifies current official public competition rules. It records whether
  deployment, signing, payment, or account submission is required as unknown/null rather than
  inferring those facts from local tests, and carries required-before-external-use steps for live
  rules, authorization-gated actions, Hooklist/routing separation, and unsupported-field review.
- `output/hook-readiness/latest/routing-local-draft.json` — a separate local routing-review draft
  that keeps routing facts and required live quote/swap checks separate from Hooklist or contest
  review. It also carries the current hook source SHA-256, keeps `liveRoutingIntakeChecked: false`,
  records local-source-only vanilla-swap compatibility facts (`beforeSwap` disabled, no return
  delta, no custom `hookData` dependency, no router allowlist in hook source), leaves routing
  deployment identifiers null until a human re-checks the live intake surface and populates real
  deployed-hook evidence, and lists all five local packet files so a reviewer does not accidentally
  detach routing facts from the release evidence, human-readable packet, Hooklist draft,
  competition draft, or the routing draft itself.

`npm run hook:readiness:check` is a deterministic guard for the generated packet. It validates
that the packet still says `submissionStatus: not-submitted`, keeps deployment identifiers null,
preserves the Hooklist/routing separation, carries the full required command evidence set with
stable command ids including the secret scan, records stdout/stderr strings and ISO
`startedAt` / `finishedAt` timestamps for every command with no
inverted intervals, requires the packet summary pass/fail counts to match the recorded command
evidence, pins the local hook mask to `0x1440`, matches the current checkout's Git HEAD,
current changed-file set, and `src/ExampleV4Hook.sol` SHA-256, requires the recorded origin remote to be the
`0xAxiom/relicsv4` mirror rather than an upstream/reference checkout, requires every local draft
(Hooklist, competition, and routing) to carry the same repository identity as the release evidence,
records non-empty local Node/npm/Forge/git versions, keeps competition-rule fields and routing-intake fields
`not-verified` / null until backed by current public sources and deployed-hook evidence, and scans the
generated JSON/Markdown packet files for unsafe public wording. It refuses any packet that implies
audit, deployment, routing approval, competition eligibility, competition acceptance, or other
unsupported status claims from local-only evidence.
The generated-packet scan is specifically there to avoid endorsement claims, avoid guarantees, avoid
production-readiness claims, avoid allowlisting claims, and avoid LP burning wording. If the hook
source, commit, or local changed-file set moves, regenerate the packet instead of reusing stale
command output.

`npm run hook:readiness:fixtures` fixture-tests the packet checker itself against temporary local
packets. The valid local packet must pass, while stale Git/source hashes, stale changed-file lists,
wrong origin remotes,
missing required command evidence, duplicate command identifiers, full-suite flags without matching
forge-test evidence, mismatched summary pass/fail counts, missing command stdout/stderr fields,
missing or inverted command timestamps,
missing tool-version evidence, return-delta drift, deployment claims,
Hooklist/routing conflation, unsourced
competition eligibility/deadline claims, missing competition required-before-external-use review
steps, routing live-intake/source-hash/deployment-identifier drift,
missing routing local-evidence file listings, missing routing required-before-external-use review
steps, missing local-source vanilla-swap / hookData behavior facts, missing or live-claimed upstream-review references,
routing-intake URL drift, and generated packet audit/routing-approval claims must fail with the expected reason. This keeps
the local readiness evidence from becoming another stale
witness.

The draft files are scaffolding for human review, not submissions and not schema-valid proof that a
live upstream process will accept them. The packet is written through a temporary directory and then
moved into place so a failed run does not leave mixed old/new evidence. Add `-- --full-suite` when
you want the packet command to run the full `forge test` suite in addition to the focused hook
tests. The generated packet directory is intentionally gitignored; it is a local review artifact,
not public proof by itself.

For deployed hooks, add separate deployment evidence from receipts and live RPC reads. Never copy
addresses, salts, tx hashes, or manifests from another project as placeholder proof.
