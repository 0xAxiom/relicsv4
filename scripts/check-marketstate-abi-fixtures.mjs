#!/usr/bin/env node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const checker = join(repoRoot, 'scripts/check-marketstate-abi.mjs');
const interfaceSource = readFileSync(join(repoRoot, 'src/interfaces/IExampleHook.sol'), 'utf8');
const abiSource = readFileSync(join(repoRoot, 'apps/web/lib/abis.ts'), 'utf8');

function run(args) {
  return spawnSync(process.execPath, [checker, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

const valid = run([]);
expect(valid.status === 0, `valid checkout should pass:\n${valid.stdout}\n${valid.stderr}`);

const tempRoot = mkdtempSync(join(tmpdir(), 'relics-marketstate-abi-'));
try {
  const validInterface = join(tempRoot, 'IExampleHook.sol');
  const validAbi = join(tempRoot, 'abis.ts');
  writeFileSync(validInterface, interfaceSource);
  writeFileSync(validAbi, abiSource);

  const cases = [
    {
      name: 'missing ABI field',
      interfaceText: interfaceSource,
      abiText: abiSource.replace('\n          { name: "holderCount", type: "uint64" },', ''),
      expected: 'field count mismatch',
    },
    {
      name: 'wrong ABI field type',
      interfaceText: interfaceSource,
      abiText: abiSource.replace('{ name: "volatility", type: "uint32" }', '{ name: "volatility", type: "uint64" }'),
      expected: 'volatility:uint32 vs web ABI volatility:uint64',
    },
    {
      name: 'wrong ABI field order',
      interfaceText: interfaceSource,
      abiText: abiSource.replace(
        '{ name: "drawdownBand", type: "uint32" },\n          { name: "recoveryBand", type: "uint32" }',
        '{ name: "recoveryBand", type: "uint32" },\n          { name: "drawdownBand", type: "uint32" }',
      ),
      expected: 'field 9 mismatch',
    },
    {
      name: 'new Solidity field not mirrored',
      interfaceText: interfaceSource.replace(
        '        uint64 holderCount; // active token holders (injected by the NFT at render time)\n',
        '        uint64 holderCount; // active token holders (injected by the NFT at render time)\n        uint32 averageTradeSize; // fixture-only ABI drift signal\n',
      ),
      abiText: abiSource,
      expected: 'field count mismatch',
    },
  ];

  for (const testCase of cases) {
    const interfacePath = join(tempRoot, `${testCase.name.replaceAll(' ', '-')}.sol`);
    const abiPath = join(tempRoot, `${testCase.name.replaceAll(' ', '-')}.ts`);
    writeFileSync(interfacePath, testCase.interfaceText);
    writeFileSync(abiPath, testCase.abiText);
    const result = run(['--interface-source', interfacePath, '--abi-source', abiPath]);
    expect(result.status !== 0, `${testCase.name} should fail but passed:\n${result.stdout}`);
    const output = `${result.stdout}\n${result.stderr}`;
    expect(output.includes(testCase.expected), `${testCase.name} failed for wrong reason:\n${output}`);
  }
} finally {
  rmSync(tempRoot, { recursive: true, force: true });
}

console.log('MarketState ABI fixture checks passed');
