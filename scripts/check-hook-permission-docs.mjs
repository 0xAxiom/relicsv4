#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function read(path) {
  return readFileSync(resolve(repoRoot, path), 'utf8');
}

function parsePermissions(source) {
  const match = source.match(/function\s+getHookPermissions\s*\([^)]*\)\s+public\s+pure\s+override\s+returns\s*\(Hooks\.Permissions\s+memory\)\s*{[\s\S]*?return\s+Hooks\.Permissions\s*\(\s*{([\s\S]*?)}\s*\)\s*;\s*}/m);
  if (!match) throw new Error('Could not locate ExampleV4Hook.getHookPermissions() return struct');
  return Object.fromEntries(
    [...match[1].matchAll(/(beforeInitialize|afterInitialize|beforeAddLiquidity|afterAddLiquidity|beforeRemoveLiquidity|afterRemoveLiquidity|beforeSwap|afterSwap|beforeDonate|afterDonate|beforeSwapReturnDelta|afterSwapReturnDelta|afterAddLiquidityReturnDelta|afterRemoveLiquidityReturnDelta)\s*:\s*(true|false)/g)]
      .map(([, name, value]) => [name, value === 'true']),
  );
}

const orderedFlags = [
  ['beforeInitialize', 1 << 13],
  ['afterInitialize', 1 << 12],
  ['beforeAddLiquidity', 1 << 11],
  ['afterAddLiquidity', 1 << 10],
  ['beforeRemoveLiquidity', 1 << 9],
  ['afterRemoveLiquidity', 1 << 8],
  ['beforeSwap', 1 << 7],
  ['afterSwap', 1 << 6],
  ['beforeDonate', 1 << 5],
  ['afterDonate', 1 << 4],
  ['beforeSwapReturnDelta', 1 << 3],
  ['afterSwapReturnDelta', 1 << 2],
  ['afterAddLiquidityReturnDelta', 1 << 1],
  ['afterRemoveLiquidityReturnDelta', 1 << 0],
];

const permissions = parsePermissions(read('src/ExampleV4Hook.sol'));
const missingFields = orderedFlags.filter(([name]) => !(name in permissions)).map(([name]) => name);
if (missingFields.length > 0) {
  throw new Error(`Permission struct missing field(s): ${missingFields.join(', ')}`);
}

const enabled = orderedFlags.filter(([name]) => permissions[name]).map(([name]) => name);
const returnDeltaEnabled = enabled.filter((name) => name.includes('ReturnDelta'));
const mask = orderedFlags.reduce((value, [name, bit]) => (permissions[name] ? value | bit : value), 0);
const maskHex = `0x${mask.toString(16).padStart(4, '0')}`;

const docSpecs = [
  {
    path: 'AGENTS.md',
    mustContain: [maskHex, ...enabled],
  },
  {
    path: 'README.md',
    mustContain: [maskHex],
  },
  {
    path: 'docs/03-uniswap-v4-hooks.md',
    mustContain: [maskHex, ...enabled],
  },
  {
    path: 'docs/04-the-hook.md',
    mustContain: [maskHex, ...enabled, 'return-delta'],
  },
  {
    path: 'docs/13-mining-hook-address.md',
    mustContain: [maskHex],
  },
  {
    path: 'docs/19-competition-readiness.md',
    mustContain: [maskHex, ...enabled, 'return-delta'],
  },
];

const errors = [];
for (const spec of docSpecs) {
  const content = read(spec.path);
  for (const text of spec.mustContain) {
    if (!content.includes(text)) {
      errors.push(`${spec.path} does not mention ${JSON.stringify(text)} from current getHookPermissions()`);
    }
  }
}

if (returnDeltaEnabled.length > 0) {
  errors.push(`return-delta permission(s) enabled in source and require security justification before docs can pass: ${returnDeltaEnabled.join(', ')}`);
}

const result = {
  hookSource: 'src/ExampleV4Hook.sol',
  actualMask: maskHex,
  enabledPermissions: enabled,
  returnDeltaFlagsEnabled: returnDeltaEnabled,
  checkedDocs: docSpecs.map((spec) => spec.path),
  status: errors.length === 0 ? 'pass' : 'fail',
};

console.log(JSON.stringify(result, null, 2));

if (errors.length > 0) {
  console.error(`\nHook permission docs check failed:\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
