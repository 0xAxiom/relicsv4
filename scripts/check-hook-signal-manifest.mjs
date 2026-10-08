#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

function readArg(name, fallback) {
  const exact = args.indexOf(name);
  if (exact !== -1) return args[exact + 1];
  const prefixed = args.find((arg) => arg.startsWith(`${name}=`));
  if (prefixed) return prefixed.slice(name.length + 1);
  return fallback;
}

const interfacePath = resolve(repoRoot, readArg('--interface-source', 'src/interfaces/IExampleHook.sol'));
const configPath = resolve(repoRoot, readArg('--config-source', 'config/collection.config.ts'));
const manifestPath = resolve(repoRoot, readArg('--manifest', 'docs/hook-signal-manifest.json'));

function read(path) {
  if (!existsSync(path)) throw new Error(`missing required file: ${path}`);
  return readFileSync(path, 'utf8');
}

function parseMarketState(source) {
  const match = source.match(/struct\s+MarketState\s*{([\s\S]*?)\n\s*}/m);
  if (!match) throw new Error('Could not locate IExampleHook.MarketState struct');
  return match[1]
    .split('\n')
    .map((line) => line.trim())
    .map((line) => line.match(/^(uint\d+|int\d+|bytes32)\s+([A-Za-z_][A-Za-z0-9_]*)\s*;\s*(?:\/\/\s*(.*))?$/))
    .filter(Boolean)
    .map((match) => ({ type: match[1], name: match[2], description: (match[3] ?? '').trim() }));
}

function parseSignalMapKeys(source) {
  const match = source.match(/export\s+interface\s+SignalMap\s*{([\s\S]*?)\n}/m);
  if (!match) throw new Error('Could not locate config SignalMap interface');
  return match[1]
    .split('\n')
    .map((line) => line.trim())
    .map((line) => line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*boolean\s*;/))
    .filter(Boolean)
    .map((match) => match[1]);
}

function expectedSourceForField(name) {
  if (name === 'holderCount') return 'nft-render-injected';
  if (name === 'entropy') return 'hook-rolling-hash';
  return 'hook-observed';
}

const marketStateFields = parseMarketState(read(interfacePath));
const signalMapKeys = parseSignalMapKeys(read(configPath));
let manifest;
try {
  manifest = JSON.parse(read(manifestPath));
} catch (error) {
  throw new Error(`Could not parse hook signal manifest JSON: ${error.message}`);
}

const errors = [];
function expect(condition, message) {
  if (!condition) errors.push(message);
}

expect(manifest.schemaVersion === 1, 'manifest schemaVersion must be 1');
expect(manifest.status === 'local-evidence-only', 'manifest status must stay local-evidence-only');
expect(
  typeof manifest.caveat === 'string' && manifest.caveat.includes('not an oracle') && manifest.caveat.includes('must not gate financial outcomes'),
  'manifest caveat must explicitly say the signals are not an oracle and must not gate financial outcomes',
);
expect(typeof manifest.sourceFiles === 'object' && manifest.sourceFiles !== null, 'manifest must include sourceFiles object');
expect(
  manifest.sourceFiles?.marketState === 'src/interfaces/IExampleHook.sol',
  'manifest sourceFiles.marketState must stay pinned to src/interfaces/IExampleHook.sol',
);
expect(
  manifest.sourceFiles?.webConfig === 'config/collection.config.ts',
  'manifest sourceFiles.webConfig must stay pinned to config/collection.config.ts',
);
expect(
  manifest.sourceFiles?.hookImplementation === 'src/ExampleV4Hook.sol',
  'manifest sourceFiles.hookImplementation must stay pinned to src/ExampleV4Hook.sol',
);
expect(Array.isArray(manifest.marketStateFields), 'manifest must include marketStateFields array');
expect(Array.isArray(manifest.configSignalKeys), 'manifest must include configSignalKeys array');

const manifestFields = manifest.marketStateFields ?? [];
const manifestFieldsByName = new Map(manifestFields.map((field) => [field.name, field]));
const duplicateManifestFields = manifestFields
  .map((field) => field.name)
  .filter((name, index, names) => names.indexOf(name) !== index);
expect(duplicateManifestFields.length === 0, `manifest field names must be unique; duplicates: ${[...new Set(duplicateManifestFields)].join(', ')}`);
expect(manifestFields.length === marketStateFields.length, `manifest field count ${manifestFields.length} must match MarketState field count ${marketStateFields.length}`);

marketStateFields.forEach((field, index) => {
  const manifestField = manifestFields[index];
  expect(manifestField?.name === field.name, `manifest field ${index} must be ${field.name}`);
  expect(manifestField?.type === field.type, `manifest field ${field.name} type must be ${field.type}`);
  expect(manifestField?.source === expectedSourceForField(field.name), `manifest field ${field.name} source must be ${expectedSourceForField(field.name)}`);
  expect(manifestField?.financialUse === 'art-only-not-oracle', `manifest field ${field.name} financialUse must be art-only-not-oracle`);
  expect(typeof manifestField?.description === 'string' && manifestField.description.length >= 12, `manifest field ${field.name} must include a human description`);
});

for (const field of manifestFields) {
  expect(marketStateFields.some((sourceField) => sourceField.name === field.name), `manifest includes unknown MarketState field ${field.name}`);
  expect(!/\b(?:payout|lottery|reward|mint\s+access|trading\s+signal|oracle)\b/i.test(field.description ?? ''), `manifest field ${field.name} description must not imply financial gating/oracle use`);
}

const manifestSignalKeys = manifest.configSignalKeys ?? [];
const duplicateSignalKeys = manifestSignalKeys.filter((key, index, keys) => keys.indexOf(key) !== index);
expect(duplicateSignalKeys.length === 0, `manifest config signal keys must be unique; duplicates: ${[...new Set(duplicateSignalKeys)].join(', ')}`);
expect(JSON.stringify(manifestSignalKeys) === JSON.stringify(signalMapKeys), `manifest configSignalKeys ${JSON.stringify(manifestSignalKeys)} must match config SignalMap keys ${JSON.stringify(signalMapKeys)}`);

const signalCoverage = manifest.signalCoverage ?? {};
const signalCoverageKeys = Object.keys(signalCoverage);
const unknownSignalCoverageKeys = signalCoverageKeys.filter((key) => !signalMapKeys.includes(key));
const missingSignalCoverageKeys = signalMapKeys.filter((key) => !signalCoverageKeys.includes(key));
expect(unknownSignalCoverageKeys.length === 0, `signalCoverage must not include unknown config signal keys: ${unknownSignalCoverageKeys.join(', ')}`);
expect(missingSignalCoverageKeys.length === 0, `signalCoverage must include every config SignalMap key; missing: ${missingSignalCoverageKeys.join(', ')}`);

const marketStateFieldNames = marketStateFields.map((field) => field.name);
for (const [key, coveredFields] of Object.entries(signalCoverage)) {
  expect(Array.isArray(coveredFields), `signalCoverage.${key} must be an array`);
  if (!Array.isArray(coveredFields)) continue;
  const duplicateCoveredFields = coveredFields.filter((field, index, fields) => fields.indexOf(field) !== index);
  expect(
    duplicateCoveredFields.length === 0,
    `signalCoverage.${key} field list must be unique; duplicates: ${[...new Set(duplicateCoveredFields)].join(', ')}`,
  );
  const unknownCoveredFields = coveredFields.filter((field) => !marketStateFieldNames.includes(field));
  expect(
    unknownCoveredFields.length === 0,
    `signalCoverage.${key} must only reference MarketState fields; unknown: ${unknownCoveredFields.join(', ')}`,
  );
}

const expectedCoverage = {
  swaps: ['swapCount'],
  buySellBalance: ['cumulativeBuyVolume', 'cumulativeSellVolume'],
  volatility: ['volatility', 'lastTick'],
  drawdown: ['highTick', 'drawdownBand'],
  recovery: ['lowTick', 'recoveryBand'],
  liquidityEvents: ['liquidityEventCount'],
  holderGrowth: ['holderCount'],
};
expect(typeof manifest.signalCoverage === 'object' && manifest.signalCoverage !== null, 'manifest must include signalCoverage object');
for (const [key, requiredFields] of Object.entries(expectedCoverage)) {
  expect(Array.isArray(manifest.signalCoverage?.[key]), `signalCoverage.${key} must be an array`);
  for (const requiredField of requiredFields) {
    expect(manifest.signalCoverage?.[key]?.includes(requiredField), `signalCoverage.${key} must include ${requiredField}`);
  }
}

const output = {
  status: errors.length === 0 ? 'pass' : 'fail',
  manifest: manifestPath,
  marketStateFields: marketStateFields.map(({ type, name }) => ({ type, name, source: expectedSourceForField(name) })),
  configSignalKeys: signalMapKeys,
  checkedFields: marketStateFields.length,
  checkedConfigSignals: signalMapKeys.length,
};
console.log(JSON.stringify(output, null, 2));

if (errors.length > 0) {
  console.error(`\nHook signal manifest check failed:\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
