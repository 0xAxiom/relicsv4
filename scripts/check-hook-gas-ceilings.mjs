#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

function readArg(name, fallback) {
  const exact = args.indexOf(name);
  if (exact !== -1) return args[exact + 1];
  const prefixed = args.find((arg) => arg.startsWith(`${name}=`));
  if (prefixed) return prefixed.slice(name.length + 1);
  return fallback;
}

const testPath = resolve(repoRoot, readArg('--test-source', 'test/unit/ExampleV4Hook.t.sol'));
const source = readFileSync(testPath, 'utf8');

const requiredCeilings = [
  {
    id: 'afterInitialize',
    constantName: 'AFTER_INITIALIZE_CALLBACK_GAS_CEILING',
    hardCeiling: 100_000,
    requiredTest: 'test_afterInitializeDirectCallbackStaysBelowHardGasCeiling',
  },
  {
    id: 'afterSwap',
    constantName: 'AFTER_SWAP_CALLBACK_GAS_CEILING',
    hardCeiling: 100_000,
    requiredTest: 'test_afterSwapDirectCallbackStaysBelowHardGasCeiling',
  },
  {
    id: 'afterAddLiquidity',
    constantName: 'AFTER_ADD_LIQUIDITY_CALLBACK_GAS_CEILING',
    hardCeiling: 100_000,
    requiredTest: 'test_afterAddLiquidityDirectCallbackStaysBelowHardGasCeiling',
  },
];

const errors = [];
const checks = requiredCeilings.map((check) => {
  const match = source.match(
    new RegExp(`uint256\\s+internal\\s+constant\\s+${check.constantName}\\s*=\\s*([0-9_]+)\\s*;`),
  );
  const value = match ? Number.parseInt(match[1].replaceAll('_', ''), 10) : null;
  const testPresent = new RegExp(`function\\s+${check.requiredTest}\\s*\\(`).test(source);
  const assertionPresent = new RegExp(
    `assertLt\\s*\\([\\s\\S]*?${check.constantName}[\\s\\S]*?\\)\\s*;`,
  ).test(source);

  if (value === null || Number.isNaN(value)) {
    errors.push(`missing ${check.constantName} in ${testPath}`);
  } else if (value > check.hardCeiling) {
    errors.push(
      `${check.constantName}=${value} exceeds v4-security-foundations hard ceiling ${check.hardCeiling}`,
    );
  }
  if (!testPresent) errors.push(`missing focused gas test ${check.requiredTest}`);
  if (!assertionPresent) errors.push(`missing assertLt against ${check.constantName}`);

  return {
    callback: check.id,
    constantName: check.constantName,
    configuredCeiling: value,
    hardCeiling: check.hardCeiling,
    requiredTest: check.requiredTest,
    testPresent,
    assertionPresent,
    pass: value !== null && value <= check.hardCeiling && testPresent && assertionPresent,
  };
});

const output = {
  source: testPath,
  policy: 'v4-security-foundations callback gas hard ceilings for local hook readiness',
  checks,
  summary: {
    pass: errors.length === 0,
    checked: checks.length,
    failed: errors.length,
  },
  note: 'This is a static guard for the gas-budget tests themselves. It does not replace forge test --match-contract ExampleV4HookTest --gas-report.',
};

console.log(JSON.stringify(output, null, 2));

if (errors.length > 0) {
  console.error(`\nHook gas ceiling check failed:\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
