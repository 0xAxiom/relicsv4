#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const checker = resolve(repoRoot, 'scripts', 'check-security-checklist.mjs');
const tempRoot = mkdtempSync(join(tmpdir(), 'relics-security-checklist-'));

const validSecurity = `# Security

**relics-v4-starter is an unaudited educational project. It ships with NO warranty and is NOT
production-ready.** Do not deploy it, or anything derived from it, to a network holding real value
without your own independent security, legal, and economic review.

## Audit checklist for forks

- Verify the hook address flag bits and CREATE2 mining.
- Verify no non-zero production address is hardcoded in the hook; pass PoolManager, token, and owner addresses through constructor/configuration inputs.
- Verify PoolManager caller verification remains in place through BaseHook's PoolManager-gated wrappers.
- Verify canonical \`PoolKey\` validation, including the hooks field.
- Verify all return-delta / NoOp permissions stay disabled.
- Verify swap amount sign conventions for both currency orderings.
- Verify there are no unbounded loops in the hook or renderer.
- Review every external call in hook callbacks for trust, reentrancy, and ignored return values; keep the observation path free of untrusted external calls.
- Verify market state, ticks, volumes, drawdown, and volatility are never used as an oracle for payouts, mint access, or financial outcomes.
- Gas profile hook callbacks, especially afterSwap.
- Run fuzz, invariant, and fork tests against the exact v4 setup you plan to use.
- Verify holder-count accounting under every ERC-20 transfer path.
- Verify \`tokenURI\` for representative token ids and market states.
- Verify the locker holds no fee asset and that donations cannot alter fee collection.
- Verify v4 behavior against the exact periphery version you deploy with, on a fork.
- Run the secret scan and public claims guard before any commit or public packet.
`;

function writeSecurity(name, body) {
  const path = join(tempRoot, `${name}.md`);
  writeFileSync(path, body, { flag: 'wx' });
  return path;
}

function runChecker(securityPath) {
  return spawnSync(process.execPath, [checker, '--security-source', securityPath], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

function expect(condition, message, details = '') {
  if (!condition) {
    console.error(`Security checklist fixture check failed: ${message}`);
    if (details) console.error(details);
    process.exit(1);
  }
}

const fixtures = [
  {
    name: 'valid-security-accepted',
    body: validSecurity,
    shouldPass: true,
    mustInclude: '"status": "pass"',
  },
  {
    name: 'missing-poolmanager-caller-verification-rejected',
    body: validSecurity.replace('- Verify PoolManager caller verification remains in place through BaseHook\'s PoolManager-gated wrappers.\n', ''),
    shouldPass: false,
    mustInclude: 'poolmanager-caller-verification',
  },
  {
    name: 'missing-hardcoded-address-review-rejected',
    body: validSecurity.replace('- Verify no non-zero production address is hardcoded in the hook; pass PoolManager, token, and owner addresses through constructor/configuration inputs.\n', ''),
    shouldPass: false,
    mustInclude: 'no-hardcoded-addresses',
  },
  {
    name: 'missing-return-delta-noop-rejected',
    body: validSecurity.replace('- Verify all return-delta / NoOp permissions stay disabled.\n', ''),
    shouldPass: false,
    mustInclude: 'return-delta-noop-disabled',
  },
  {
    name: 'missing-market-state-not-oracle-rejected',
    body: validSecurity.replace('- Verify market state, ticks, volumes, drawdown, and volatility are never used as an oracle for payouts, mint access, or financial outcomes.\n', ''),
    shouldPass: false,
    mustInclude: 'market-state-not-oracle',
  },
  {
    name: 'missing-external-call-reentrancy-review-rejected',
    body: validSecurity.replace('- Review every external call in hook callbacks for trust, reentrancy, and ignored return values; keep the observation path free of untrusted external calls.\n', ''),
    shouldPass: false,
    mustInclude: 'external-call-reentrancy-review',
  },
  {
    name: 'missing-fuzz-invariant-fork-rejected',
    body: validSecurity.replace('- Run fuzz, invariant, and fork tests against the exact v4 setup you plan to use.\n', ''),
    shouldPass: false,
    mustInclude: 'fuzz-invariant-fork',
  },
  {
    name: 'unsafe-safe-to-deploy-wording-rejected',
    body: `${validSecurity}- Claim the hook is safe to deploy after local tests.\n`,
    shouldPass: false,
    mustInclude: 'unsafe safe-to-deploy wording',
  },
];

try {
  const results = fixtures.map((fixture) => {
    const path = writeSecurity(fixture.name, fixture.body);
    const result = runChecker(path);
    const combined = `${result.stdout}\n${result.stderr}`;
    const passed = result.status === 0;
    expect(
      passed === fixture.shouldPass,
      `${fixture.name} expected ${fixture.shouldPass ? 'pass' : 'fail'} but got exit ${result.status}`,
      combined,
    );
    expect(
      combined.includes(fixture.mustInclude),
      `${fixture.name} output must include ${JSON.stringify(fixture.mustInclude)}`,
      combined,
    );
    return { name: fixture.name, exit: result.status };
  });

  console.log('Security checklist fixture check passed');
  console.log(JSON.stringify(results, null, 2));
} finally {
  rmSync(tempRoot, { recursive: true, force: true });
}
