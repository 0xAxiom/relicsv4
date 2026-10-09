#!/usr/bin/env node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scriptPath = resolve(repoRoot, 'scripts', 'check-hook-signal-manifest.mjs');
const manifestPath = resolve(repoRoot, 'docs', 'hook-signal-manifest.json');
const configPath = resolve(repoRoot, 'config', 'collection.config.ts');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const config = readFileSync(configPath, 'utf8');
const tempDir = mkdtempSync(join(tmpdir(), 'relics-hook-signal-manifest-'));

function writeFixture(name, content) {
  const path = join(tempDir, name);
  writeFileSync(path, content);
  return path;
}

function run(args = []) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

function expect(condition, message, details = '') {
  if (!condition) {
    console.error(`Hook signal manifest fixture check failed: ${message}`);
    if (details) console.error(details);
    rmSync(tempDir, { recursive: true, force: true });
    process.exit(1);
  }
}

function manifestFixture(name, mutator) {
  const next = structuredClone(manifest);
  mutator(next);
  return writeFixture(`${name}.json`, `${JSON.stringify(next, null, 2)}\n`);
}

try {
  const current = run();
  expect(current.status === 0, 'current signal manifest should pass', `${current.stdout}\n${current.stderr}`);
  expect(current.stdout.includes('"status": "pass"'), 'current check should report pass', current.stdout);

  const missingFieldPath = manifestFixture('missing-field', (next) => {
    next.marketStateFields = next.marketStateFields.filter((field) => field.name !== 'volatility');
  });
  const missingField = run(['--manifest', missingFieldPath]);
  expect(missingField.status !== 0, 'missing MarketState field should fail', `${missingField.stdout}\n${missingField.stderr}`);
  expect(
    `${missingField.stdout}\n${missingField.stderr}`.includes('manifest field count'),
    'missing field failure should mention field count',
    `${missingField.stdout}\n${missingField.stderr}`,
  );

  const reorderedFieldPath = manifestFixture('reordered-field', (next) => {
    const volatilityIndex = next.marketStateFields.findIndex((field) => field.name === 'volatility');
    const lastTickIndex = next.marketStateFields.findIndex((field) => field.name === 'lastTick');
    [next.marketStateFields[volatilityIndex], next.marketStateFields[lastTickIndex]] = [
      next.marketStateFields[lastTickIndex],
      next.marketStateFields[volatilityIndex],
    ];
  });
  const reorderedField = run(['--manifest', reorderedFieldPath]);
  expect(reorderedField.status !== 0, 'reordered MarketState fields should fail', `${reorderedField.stdout}\n${reorderedField.stderr}`);
  expect(
    `${reorderedField.stdout}\n${reorderedField.stderr}`.includes('manifest field')
      && `${reorderedField.stdout}\n${reorderedField.stderr}`.includes('must be'),
    'reordered field failure should mention the expected field order',
    `${reorderedField.stdout}\n${reorderedField.stderr}`,
  );

  const mistypedFieldPath = manifestFixture('mistyped-field', (next) => {
    next.marketStateFields.find((field) => field.name === 'cumulativeBuyVolume').type = 'uint256';
  });
  const mistypedField = run(['--manifest', mistypedFieldPath]);
  expect(mistypedField.status !== 0, 'mistyped MarketState field should fail', `${mistypedField.stdout}\n${mistypedField.stderr}`);
  expect(
    `${mistypedField.stdout}\n${mistypedField.stderr}`.includes('type must be uint128'),
    'mistyped field failure should mention expected ABI type',
    `${mistypedField.stdout}\n${mistypedField.stderr}`,
  );

  const unsafeFinancialUsePath = manifestFixture('unsafe-financial-use', (next) => {
    next.marketStateFields[0].financialUse = 'mint-access';
  });
  const unsafeFinancialUse = run(['--manifest', unsafeFinancialUsePath]);
  expect(unsafeFinancialUse.status !== 0, 'unsafe financialUse should fail', `${unsafeFinancialUse.stdout}\n${unsafeFinancialUse.stderr}`);
  expect(
    `${unsafeFinancialUse.stdout}\n${unsafeFinancialUse.stderr}`.includes('financialUse must be art-only-not-oracle'),
    'unsafe financialUse failure should mention art-only-not-oracle',
    `${unsafeFinancialUse.stdout}\n${unsafeFinancialUse.stderr}`,
  );

  const unsafeDescriptionPath = manifestFixture('unsafe-description', (next) => {
    next.marketStateFields[0].description = 'Trading signal for payout decisions.';
  });
  const unsafeDescription = run(['--manifest', unsafeDescriptionPath]);
  expect(unsafeDescription.status !== 0, 'unsafe field description should fail', `${unsafeDescription.stdout}\n${unsafeDescription.stderr}`);
  expect(
    `${unsafeDescription.stdout}\n${unsafeDescription.stderr}`.includes('must not imply financial gating/oracle use'),
    'unsafe description failure should mention financial gating/oracle use',
    `${unsafeDescription.stdout}\n${unsafeDescription.stderr}`,
  );

  const staleSignalKeysPath = manifestFixture('stale-signal-keys', (next) => {
    next.configSignalKeys = next.configSignalKeys.filter((key) => key !== 'recovery');
  });
  const staleSignalKeys = run(['--manifest', staleSignalKeysPath]);
  expect(staleSignalKeys.status !== 0, 'stale config signal key list should fail', `${staleSignalKeys.stdout}\n${staleSignalKeys.stderr}`);
  expect(
    `${staleSignalKeys.stdout}\n${staleSignalKeys.stderr}`.includes('must match config SignalMap keys'),
    'stale signal key failure should mention SignalMap keys',
    `${staleSignalKeys.stdout}\n${staleSignalKeys.stderr}`,
  );

  const staleSourceFilePath = manifestFixture('stale-source-files', (next) => {
    next.sourceFiles.marketState = 'src/interfaces/StaleHook.sol';
  });
  const staleSourceFile = run(['--manifest', staleSourceFilePath]);
  expect(staleSourceFile.status !== 0, 'stale sourceFiles path should fail', `${staleSourceFile.stdout}\n${staleSourceFile.stderr}`);
  expect(
    `${staleSourceFile.stdout}\n${staleSourceFile.stderr}`.includes('sourceFiles.marketState must stay pinned'),
    'stale sourceFiles failure should mention pinned source file',
    `${staleSourceFile.stdout}\n${staleSourceFile.stderr}`,
  );

  const unknownCoverageKeyPath = manifestFixture('unknown-coverage-key', (next) => {
    next.signalCoverage.whaleCount = ['swapCount'];
  });
  const unknownCoverageKey = run(['--manifest', unknownCoverageKeyPath]);
  expect(unknownCoverageKey.status !== 0, 'unknown signalCoverage key should fail', `${unknownCoverageKey.stdout}\n${unknownCoverageKey.stderr}`);
  expect(
    `${unknownCoverageKey.stdout}\n${unknownCoverageKey.stderr}`.includes('signalCoverage must not include unknown config signal keys'),
    'unknown signalCoverage key failure should mention unknown config signal keys',
    `${unknownCoverageKey.stdout}\n${unknownCoverageKey.stderr}`,
  );

  const unknownCoverageFieldPath = manifestFixture('unknown-coverage-field', (next) => {
    next.signalCoverage.swaps.push('oracleScore');
  });
  const unknownCoverageField = run(['--manifest', unknownCoverageFieldPath]);
  expect(unknownCoverageField.status !== 0, 'unknown signalCoverage field should fail', `${unknownCoverageField.stdout}\n${unknownCoverageField.stderr}`);
  expect(
    `${unknownCoverageField.stdout}\n${unknownCoverageField.stderr}`.includes('must only reference MarketState fields'),
    'unknown signalCoverage field failure should mention MarketState fields',
    `${unknownCoverageField.stdout}\n${unknownCoverageField.stderr}`,
  );

  const duplicateCoverageFieldPath = manifestFixture('duplicate-coverage-field', (next) => {
    next.signalCoverage.swaps.push('swapCount');
  });
  const duplicateCoverageField = run(['--manifest', duplicateCoverageFieldPath]);
  expect(duplicateCoverageField.status !== 0, 'duplicate signalCoverage field should fail', `${duplicateCoverageField.stdout}\n${duplicateCoverageField.stderr}`);
  expect(
    `${duplicateCoverageField.stdout}\n${duplicateCoverageField.stderr}`.includes('field list must be unique'),
    'duplicate signalCoverage field failure should mention unique field lists',
    `${duplicateCoverageField.stdout}\n${duplicateCoverageField.stderr}`,
  );

  const configDriftPath = writeFixture(
    'config-drift.ts',
    config.replace('  holderGrowth: boolean; // active holders -> nucleus size (Orbital)', '  holderGrowth: boolean; // active holders -> nucleus size (Orbital)\n  whaleCount: boolean; // fixture-only drift'),
  );
  const configDrift = run(['--config-source', configDriftPath]);
  expect(configDrift.status !== 0, 'new config SignalMap key without manifest update should fail', `${configDrift.stdout}\n${configDrift.stderr}`);
  expect(
    `${configDrift.stdout}\n${configDrift.stderr}`.includes('must match config SignalMap keys'),
    'config drift failure should mention SignalMap keys',
    `${configDrift.stdout}\n${configDrift.stderr}`,
  );

  console.log('Hook signal manifest fixture checks passed');
  console.log('- current manifest: accepted');
  console.log(`- missing MarketState field: rejected (exit ${missingField.status})`);
  console.log(`- reordered MarketState field: rejected (exit ${reorderedField.status})`);
  console.log(`- mistyped MarketState field: rejected (exit ${mistypedField.status})`);
  console.log(`- unsafe financialUse: rejected (exit ${unsafeFinancialUse.status})`);
  console.log(`- unsafe description: rejected (exit ${unsafeDescription.status})`);
  console.log(`- stale config signal keys: rejected (exit ${staleSignalKeys.status})`);
  console.log(`- stale sourceFiles path: rejected (exit ${staleSourceFile.status})`);
  console.log(`- unknown signalCoverage key: rejected (exit ${unknownCoverageKey.status})`);
  console.log(`- unknown signalCoverage field: rejected (exit ${unknownCoverageField.status})`);
  console.log(`- duplicate signalCoverage field: rejected (exit ${duplicateCoverageField.status})`);
  console.log(`- config SignalMap drift: rejected (exit ${configDrift.status})`);
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
