#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const checker = resolve(repoRoot, 'scripts', 'check-hook-readiness-workflow.mjs');
const tempRoot = mkdtempSync(join(tmpdir(), 'relics-hook-readiness-workflow-'));

const validWorkflow = `name: hook-readiness

on:
  push:
    branches: [main]
  pull_request:
  workflow_dispatch:

# Local evidence gates only. This workflow uses no secrets, performs no deployments,
# and submits nothing to Hooklist, routing review, or any competition process.
permissions:
  contents: read

jobs:
  static-readiness:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - name: install public npm dependencies
        run: npm ci
      - name: hook permission and source-risk gate
        run: npm run hook:risk
      - name: hook risk fixture proofs
        run: npm run hook:risk:fixtures
      - name: hook gas-ceiling test guard
        run: npm run hook:gas-ceilings
      - name: hook gas-ceiling fixture proofs
        run: npm run hook:gas-ceilings:fixtures
      - name: hook permission docs drift guard
        run: npm run hook:permission-docs
      - name: hook permission docs fixture proofs
        run: npm run hook:permission-docs:fixtures
      - name: market state web ABI drift guard
        run: npm run hook:marketstate-abi
      - name: market state web ABI fixture proofs
        run: npm run hook:marketstate-abi:fixtures
      - name: hook signal manifest drift guard
        run: npm run hook:signal-manifest
      - name: hook signal manifest fixture proofs
        run: npm run hook:signal-manifest:fixtures
      - name: competition rules intake guard
        run: npm run competition:rules
      - name: competition rules intake template guard
        run: npm run competition:rules:example
      - name: competition rules fixture proofs
        run: npm run competition:rules:fixtures
      - name: readiness packet checker fixture proofs
        run: npm run hook:readiness:fixtures
      - name: readiness generator boundary guard
        run: npm run hook:readiness:generator
      - name: readiness generator fixture proofs
        run: npm run hook:readiness:generator:fixtures
      - name: readiness workflow boundary guard
        run: npm run hook:readiness:workflow
      - name: readiness workflow fixture proofs
        run: npm run hook:readiness:workflow:fixtures
      - name: public claims guard
        run: npm run public-claims
      - name: public claims fixture proofs
        run: npm run public-claims:fixtures
      - name: docs link check
        run: npm run docs:links
      - name: docs link fixture proofs
        run: npm run docs:links:fixtures
      - name: public export manifest freshness
        run: npm run manifest:check
      - name: secret scan
        run: npm run secrets:scan

  foundry-hook-evidence:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
          submodules: recursive
      - uses: foundry-rs/foundry-toolchain@v1
        with:
          version: stable
      - name: forge build
        run: forge build
      - name: focused hook tests
        run: forge test --match-contract ExampleV4HookTest -vvv
      - name: focused hook gas report
        run: forge test --match-contract ExampleV4HookTest --gas-report
      - name: diff whitespace guard
        run: git diff --check
`;

function writeWorkflow(name, body) {
  const path = join(tempRoot, `${name}.yml`);
  writeFileSync(path, body, { flag: 'wx' });
  return path;
}

function runChecker(workflowPath) {
  return spawnSync(process.execPath, [checker, '--workflow-source', workflowPath], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

function expect(condition, message, details = '') {
  if (!condition) {
    console.error(`Hook readiness workflow fixture check failed: ${message}`);
    if (details) console.error(details);
    process.exit(1);
  }
}

const fixtures = [
  {
    name: 'valid-workflow-accepted',
    body: validWorkflow,
    shouldPass: true,
    mustInclude: 'Hook readiness workflow check passed',
  },
  {
    name: 'missing-generator-guard-rejected',
    body: validWorkflow.replace('      - name: readiness generator boundary guard\n        run: npm run hook:readiness:generator\n', ''),
    shouldPass: false,
    mustInclude: 'workflow must include exact run command "npm run hook:readiness:generator"',
  },
  {
    name: 'missing-generator-fixture-proof-rejected',
    body: validWorkflow.replace('      - name: readiness generator fixture proofs\n        run: npm run hook:readiness:generator:fixtures\n', ''),
    shouldPass: false,
    mustInclude: 'workflow must include "npm run hook:readiness:generator:fixtures"',
  },
  {
    name: 'missing-self-fixture-proof-rejected',
    body: validWorkflow.replace('      - name: readiness workflow fixture proofs\n        run: npm run hook:readiness:workflow:fixtures\n', ''),
    shouldPass: false,
    mustInclude: 'workflow must include "npm run hook:readiness:workflow:fixtures"',
  },
  {
    name: 'missing-job-timeout-rejected',
    body: validWorkflow.replace('    timeout-minutes: 20\n', ''),
    shouldPass: false,
    mustInclude: 'workflow must include "static-readiness:',
  },
  {
    name: 'excessive-job-timeout-rejected',
    body: validWorkflow.replace('timeout-minutes: 30', 'timeout-minutes: 90'),
    shouldPass: false,
    mustInclude: 'workflow job timeout must stay within 1-30 minutes',
  },
  {
    name: 'missing-public-export-manifest-check-rejected',
    body: validWorkflow.replace('      - name: public export manifest freshness\n        run: npm run manifest:check\n', ''),
    shouldPass: false,
    mustInclude: 'workflow must include "npm run manifest:check"',
  },
  {
    name: 'missing-secret-scan-rejected',
    body: validWorkflow.replace('      - name: secret scan\n        run: npm run secrets:scan\n', ''),
    shouldPass: false,
    mustInclude: 'workflow must include exact run command "npm run secrets:scan"',
  },
  {
    name: 'missing-competition-rules-guard-rejected',
    body: validWorkflow.replace('      - name: competition rules intake guard\n        run: npm run competition:rules\n', ''),
    shouldPass: false,
    mustInclude: 'workflow must include exact run command "npm run competition:rules"',
  },
  {
    name: 'missing-competition-rules-example-rejected',
    body: validWorkflow.replace('      - name: competition rules intake template guard\n        run: npm run competition:rules:example\n', ''),
    shouldPass: false,
    mustInclude: 'workflow must include exact run command "npm run competition:rules:example"',
  },
  {
    name: 'missing-competition-rules-fixtures-rejected',
    body: validWorkflow.replace('      - name: competition rules fixture proofs\n        run: npm run competition:rules:fixtures\n', ''),
    shouldPass: false,
    mustInclude: 'workflow must include exact run command "npm run competition:rules:fixtures"',
  },
  {
    name: 'npm-install-fallback-rejected',
    body: validWorkflow.replace('run: npm ci', 'run: npm ci || npm install'),
    shouldPass: false,
    mustInclude: 'must not use npm install fallback',
  },
  {
    name: 'secret-context-rejected',
    body: validWorkflow.replace('run: npm run public-claims', 'run: echo ${{ secrets.UNISWAP_TOKEN }}'),
    shouldPass: false,
    mustInclude: 'workflow must not include secret-context signal',
  },
  {
    name: 'pull-request-target-trigger-rejected',
    body: validWorkflow.replace('  pull_request:\n', '  pull_request_target:\n'),
    shouldPass: false,
    mustInclude: 'workflow must not include pull-request-target-trigger signal',
  },
  {
    name: 'broadcast-deploy-rejected',
    body: validWorkflow.replace('run: forge build', 'run: forge script script/DeployExample.s.sol --broadcast'),
    shouldPass: false,
    mustInclude: 'must not run deploy scripts',
  },
  {
    name: 'github-write-rejected',
    body: validWorkflow.replace('run: npm run docs:links', 'run: gh issue create --title hook --body packet'),
    shouldPass: false,
    mustInclude: 'workflow must not include github-write signal',
  },
  {
    name: 'write-permission-rejected',
    body: validWorkflow.replace('contents: read', 'contents: write'),
    shouldPass: false,
    mustInclude: 'workflow must not include workflow-write-permission signal',
  },
  {
    name: 'persisted-checkout-credentials-rejected',
    body: validWorkflow.replace('          persist-credentials: false\n', ''),
    shouldPass: false,
    mustInclude: 'must set persist-credentials: false',
  },
  {
    name: 'network-submission-command-rejected',
    body: validWorkflow.replace('run: git diff --check', 'run: scp output/hook-readiness/latest/hooklist-local-draft.json reviewer@example.invalid:/tmp/'),
    shouldPass: false,
    mustInclude: 'must not perform network/file submission',
  },
  {
    name: 'artifact-upload-rejected',
    body: validWorkflow.replace(
      '      - name: public export manifest freshness\n        run: npm run manifest:check\n',
      '      - name: public export manifest freshness\n        run: npm run manifest:check\n      - uses: actions/upload-artifact@v4\n        with:\n          name: hook-readiness-packet\n          path: output/hook-readiness/latest\n',
    ),
    shouldPass: false,
    mustInclude: 'workflow must not include artifact-upload signal',
  },
];

try {
  const results = fixtures.map((fixture) => {
    const path = writeWorkflow(fixture.name, fixture.body);
    const result = runChecker(path);
    const combined = `${result.stdout}\n${result.stderr}`;
    const passed = result.status === 0;
    expect(
      passed === fixture.shouldPass,
      `${fixture.name} expected ${fixture.shouldPass ? 'pass' : 'fail'} but exit was ${result.status}`,
      combined,
    );
    expect(combined.includes(fixture.mustInclude), `${fixture.name} output missing ${JSON.stringify(fixture.mustInclude)}`, combined);
    return { name: fixture.name, status: result.status, verdict: fixture.shouldPass ? 'accepted' : 'rejected' };
  });

  console.log('Hook readiness workflow fixture checks passed');
  for (const result of results) console.log(`- ${result.name}: ${result.verdict} (exit ${result.status})`);
} finally {
  rmSync(tempRoot, { recursive: true, force: true });
}