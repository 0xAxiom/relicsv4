#!/usr/bin/env node
import { readFileSync } from 'node:fs';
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
const abiPath = resolve(repoRoot, readArg('--abi-source', 'apps/web/lib/abis.ts'));
const interfaceSource = readFileSync(interfacePath, 'utf8');
const abiSource = readFileSync(abiPath, 'utf8');

const solidityToAbiType = new Map([
  ['uint64', 'uint64'],
  ['uint128', 'uint128'],
  ['uint32', 'uint32'],
  ['int24', 'int24'],
  ['bytes32', 'bytes32'],
]);

const structMatch = interfaceSource.match(/struct\s+MarketState\s*{([\s\S]*?)\n\s*}/m);
if (!structMatch) {
  throw new Error('Could not locate IExampleHook.MarketState struct');
}

const marketStateFields = [...structMatch[1].matchAll(/^\s*(uint64|uint128|uint32|int24|bytes32)\s+([A-Za-z_][A-Za-z0-9_]*)\s*;/gm)].map(
  ([, solidityType, name]) => ({ name, type: solidityToAbiType.get(solidityType) ?? solidityType }),
);

const hookAbiBlock = abiSource.match(/export\s+const\s+hookAbi\s*=\s*\[([\s\S]*?)\n\]\s+as\s+const\s*;/m)?.[1] ?? '';
const getMarketStateBlock = hookAbiBlock.match(/name:\s*['"]getMarketState['"][\s\S]*?components:\s*\[([\s\S]*?)\n\s*\]/m)?.[1] ?? '';
if (!getMarketStateBlock) {
  throw new Error('Could not locate hookAbi getMarketState tuple components');
}

const abiFields = [...getMarketStateBlock.matchAll(/\{\s*name:\s*['"]([^'"]+)['"],\s*type:\s*['"]([^'"]+)['"]\s*}/g)].map(
  ([, name, type]) => ({ name, type }),
);

const errors = [];
function formatField(field) {
  return `${field.name}:${field.type}`;
}

if (marketStateFields.length === 0) {
  errors.push('MarketState struct has no parsed ABI-visible fields');
}

if (marketStateFields.length !== abiFields.length) {
  errors.push(`field count mismatch: Solidity has ${marketStateFields.length}, web ABI has ${abiFields.length}`);
}

const maxLength = Math.max(marketStateFields.length, abiFields.length);
for (let index = 0; index < maxLength; index += 1) {
  const expected = marketStateFields[index];
  const actual = abiFields[index];
  if (!expected || !actual) continue;
  if (expected.name !== actual.name || expected.type !== actual.type) {
    errors.push(
      `field ${index} mismatch: Solidity ${formatField(expected)} vs web ABI ${formatField(actual)}`,
    );
  }
}

if (errors.length > 0) {
  console.error(`MarketState ABI drift check failed:\n- ${errors.join('\n- ')}`);
  process.exit(1);
}

console.log('MarketState ABI drift check passed');
console.log(`Fields checked: ${marketStateFields.map(formatField).join(', ')}`);
