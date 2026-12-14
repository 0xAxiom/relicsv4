#!/usr/bin/env node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = resolve(repoRoot, 'test/unit/ExampleV4Hook.t.sol');
const gasScript = resolve(repoRoot, 'scripts/check-hook-gas-ceilings.mjs');
const source = readFileSync(sourcePath, 'utf8');
const tempDir = mkdtempSync(join(tmpdir(), 'relics-hook-gas-ceilings-'));

function expect(condition, message, details = '') {
  if (!condition) {
    console.error(`Hook gas ceiling fixture check failed: ${message}`);
    if (details) console.error(details);
    process.exit(1);
  }
}

function writeFixture(name, content) {
  const path = join(tempDir, `${name}.sol`);
  writeFileSync(path, content);
  return path;
}

function runCheck(testSource) {
  return spawnSync(process.execPath, [gasScript, '--test-source', testSource], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

function mutateOnce(label, from, to) {
  expect(source.includes(from), `fixture mutation anchor missing for ${label}`);
  return source.replace(from, to);
}

const fixtures = [
  {
    name: 'current-source-passes',
    path: sourcePath,
    shouldPass: true,
    mustInclude: '"summary":',
  },
  {
    name: 'after-initialize-ceiling-too-high-rejected',
    path: writeFixture(
      'after-initialize-ceiling-too-high-rejected',
      mutateOnce(
        'afterInitialize gas ceiling',
        'uint256 internal constant AFTER_INITIALIZE_CALLBACK_GAS_CEILING = 100_000;',
        'uint256 internal constant AFTER_INITIALIZE_CALLBACK_GAS_CEILING = 100_001;',
      ),
    ),
    shouldPass: false,
    mustInclude: 'AFTER_INITIALIZE_CALLBACK_GAS_CEILING=100001 exceeds',
  },
  {
    name: 'after-swap-ceiling-too-high-rejected',
    path: writeFixture(
      'after-swap-ceiling-too-high-rejected',
      mutateOnce(
        'afterSwap gas ceiling',
        'uint256 internal constant AFTER_SWAP_CALLBACK_GAS_CEILING = 100_000;',
        'uint256 internal constant AFTER_SWAP_CALLBACK_GAS_CEILING = 100_001;',
      ),
    ),
    shouldPass: false,
    mustInclude: 'AFTER_SWAP_CALLBACK_GAS_CEILING=100001 exceeds',
  },
  {
    name: 'after-add-liquidity-ceiling-too-high-rejected',
    path: writeFixture(
      'after-add-liquidity-ceiling-too-high-rejected',
      mutateOnce(
        'afterAddLiquidity gas ceiling',
        'uint256 internal constant AFTER_ADD_LIQUIDITY_CALLBACK_GAS_CEILING = 100_000;',
        'uint256 internal constant AFTER_ADD_LIQUIDITY_CALLBACK_GAS_CEILING = 100_001;',
      ),
    ),
    shouldPass: false,
    mustInclude: 'AFTER_ADD_LIQUIDITY_CALLBACK_GAS_CEILING=100001 exceeds',
  },
  {
    name: 'missing-after-initialize-gas-test-rejected',
    path: writeFixture(
      'missing-after-initialize-gas-test-rejected',
      mutateOnce(
        'afterInitialize gas test name',
        'function test_afterInitializeDirectCallbackStaysBelowHardGasCeiling() public {',
        'function test_afterInitializeDirectCallbackGasMeasurementWasRenamed() public {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'missing focused gas test test_afterInitializeDirectCallbackStaysBelowHardGasCeiling',
  },
  {
    name: 'missing-after-swap-gas-test-rejected',
    path: writeFixture(
      'missing-after-swap-gas-test-rejected',
      mutateOnce(
        'afterSwap gas test name',
        'function test_afterSwapDirectCallbackStaysBelowHardGasCeiling() public {',
        'function test_afterSwapDirectCallbackGasMeasurementWasRenamed() public {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'missing focused gas test test_afterSwapDirectCallbackStaysBelowHardGasCeiling',
  },
  {
    name: 'missing-after-add-liquidity-assertion-rejected',
    path: writeFixture(
      'missing-after-add-liquidity-assertion-rejected',
      mutateOnce(
        'afterAddLiquidity gas assertion',
        'AFTER_ADD_LIQUIDITY_CALLBACK_GAS_CEILING,',
        '100_000,',
      ),
    ),
    shouldPass: false,
    mustInclude: 'missing assertLt against AFTER_ADD_LIQUIDITY_CALLBACK_GAS_CEILING',
  },
  {
    name: 'missing-after-swap-gas-measurement-rejected',
    path: writeFixture(
      'missing-after-swap-gas-measurement-rejected',
      mutateOnce(
        'afterSwap gas measurement',
        'uint256 gasUsed = beforeGas - gasleft();\n\n        assertLt(gasUsed, AFTER_SWAP_CALLBACK_GAS_CEILING, "afterSwap callback over gas ceiling");',
        'uint256 gasUsed = 0;\n\n        assertLt(gasUsed, AFTER_SWAP_CALLBACK_GAS_CEILING, "afterSwap callback over gas ceiling");',
      ),
    ),
    shouldPass: false,
    mustInclude: 'missing gasleft measurement in test_afterSwapDirectCallbackStaysBelowHardGasCeiling',
  },
  {
    name: 'missing-pool-manager-prank-rejected',
    path: writeFixture(
      'missing-pool-manager-prank-rejected',
      source.replaceAll('vm.prank(address(manager));', 'vm.prank(address(this));'),
    ),
    shouldPass: false,
    mustInclude: 'missing PoolManager prank in test_',
  },
];

try {
  const results = fixtures.map((fixture) => {
    const result = runCheck(fixture.path);
    const combined = `${result.stdout}\n${result.stderr}`;
    const passed = result.status === 0;
    expect(
      passed === fixture.shouldPass,
      `${fixture.name} expected ${fixture.shouldPass ? 'pass' : 'fail'} but exit was ${result.status}`,
      combined,
    );
    expect(
      combined.includes(fixture.mustInclude),
      `${fixture.name} output missing ${JSON.stringify(fixture.mustInclude)}`,
      combined,
    );
    return {
      name: fixture.name,
      status: result.status,
      verdict: fixture.shouldPass ? 'accepted' : 'rejected',
    };
  });

  console.log('Hook gas ceiling fixture checks passed');
  for (const result of results) {
    console.log(`- ${result.name}: ${result.verdict} (exit ${result.status})`);
  }
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
