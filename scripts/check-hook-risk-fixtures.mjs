#!/usr/bin/env node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = resolve(repoRoot, 'src', 'ExampleV4Hook.sol');
const riskScript = resolve(repoRoot, 'scripts', 'check-hook-risk.mjs');
const source = readFileSync(sourcePath, 'utf8');
const tempDir = mkdtempSync(join(tmpdir(), 'relics-hook-risk-'));

function writeFixture(name, content) {
  const path = join(tempDir, `${name}.sol`);
  writeFileSync(path, content);
  return path;
}

function runRisk(hookSource) {
  return spawnSync(process.execPath, [riskScript, '--hook-source', hookSource], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

function expect(condition, message, details = '') {
  if (!condition) {
    console.error(`Hook risk fixture check failed: ${message}`);
    if (details) console.error(details);
    process.exit(1);
  }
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
    mustInclude: '"actualMask": "0x1440"',
  },
  {
    name: 'before-swap-rejected',
    path: writeFixture(
      'before-swap-rejected',
      mutateOnce('beforeSwap', 'beforeSwap: false,', 'beforeSwap: true,'),
    ),
    shouldPass: false,
    mustInclude: 'beforeSwap=true but expected false',
  },
  {
    name: 'before-remove-liquidity-rejected',
    path: writeFixture(
      'before-remove-liquidity-rejected',
      mutateOnce('beforeRemoveLiquidity', 'beforeRemoveLiquidity: false,', 'beforeRemoveLiquidity: true,'),
    ),
    shouldPass: false,
    mustInclude: 'beforeRemoveLiquidity=true but expected false',
  },
  {
    name: 'before-swap-return-delta-rejected',
    path: writeFixture(
      'before-swap-return-delta-rejected',
      mutateOnce(
        'beforeSwapReturnDelta',
        'beforeSwapReturnDelta: false,',
        'beforeSwapReturnDelta: true,',
      ),
    ),
    shouldPass: false,
    mustInclude: 'return-delta flags enabled: beforeSwapReturnDelta',
  },
  {
    name: 'after-swap-return-delta-rejected',
    path: writeFixture(
      'after-swap-return-delta-rejected',
      mutateOnce('afterSwapReturnDelta', 'afterSwapReturnDelta: false,', 'afterSwapReturnDelta: true,'),
    ),
    shouldPass: false,
    mustInclude: 'return-delta flags enabled: afterSwapReturnDelta',
  },
  {
    name: 'after-add-liquidity-return-delta-rejected',
    path: writeFixture(
      'after-add-liquidity-return-delta-rejected',
      mutateOnce(
        'afterAddLiquidityReturnDelta',
        'afterAddLiquidityReturnDelta: false,',
        'afterAddLiquidityReturnDelta: true,',
      ),
    ),
    shouldPass: false,
    mustInclude: 'return-delta flags enabled: afterAddLiquidityReturnDelta',
  },
  {
    name: 'after-remove-liquidity-return-delta-rejected',
    path: writeFixture(
      'after-remove-liquidity-return-delta-rejected',
      mutateOnce(
        'afterRemoveLiquidityReturnDelta',
        'afterRemoveLiquidityReturnDelta: false',
        'afterRemoveLiquidityReturnDelta: true',
      ),
    ),
    shouldPass: false,
    mustInclude: 'return-delta flags enabled: afterRemoveLiquidityReturnDelta',
  },
  {
    name: 'after-swap-removal-rejected',
    path: writeFixture(
      'after-swap-removal-rejected',
      mutateOnce('afterSwap', 'afterSwap: true,', 'afterSwap: false,'),
    ),
    shouldPass: false,
    mustInclude: 'afterSwap=false but expected true',
  },
  {
    name: 'tx-origin-rejected',
    path: writeFixture(
      'tx-origin-rejected',
      mutateOnce(
        'tx.origin guard',
        'function getMarketState() external view returns (MarketState memory) {',
        'function unsafeOriginProbe() external view returns (address) { return tx.origin; }\n\n    function getMarketState() external view returns (MarketState memory) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'tx.origin authorization signal detected',
  },
];

try {
  const results = fixtures.map((fixture) => {
    const result = runRisk(fixture.path);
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

  console.log('Hook risk fixture checks passed');
  for (const result of results) {
    console.log(`- ${result.name}: ${result.verdict} (exit ${result.status})`);
  }
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
