#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

function readArg(name, fallback) {
  const exact = args.indexOf(name);
  if (exact !== -1) return args[exact + 1];
  const prefixed = args.find((arg) => arg.startsWith(`${name}=`));
  if (prefixed) return prefixed.slice(name.length + 1);
  return fallback;
}

const workflowPath = resolve(repoRoot, readArg('--workflow-source', '.github/workflows/hook-readiness.yml'));
const workflow = readFileSync(workflowPath, 'utf8');

const requiredSnippets = [
  'permissions:\n  contents: read',
  'static-readiness:\n    runs-on: ubuntu-latest\n    timeout-minutes: 20',
  'foundry-hook-evidence:\n    runs-on: ubuntu-latest\n    timeout-minutes: 30',
  'npm ci',
  'npm run hook:risk',
  'npm run hook:risk:fixtures',
  'npm run hook:gas-ceilings',
  'npm run hook:gas-ceilings:fixtures',
  'npm run hook:permission-docs',
  'npm run hook:permission-docs:fixtures',
  'npm run hook:marketstate-abi',
  'npm run hook:marketstate-abi:fixtures',
  'npm run hook:signal-manifest',
  'npm run hook:signal-manifest:fixtures',
  'npm run competition:rules',
  'npm run competition:rules:example',
  'npm run competition:rules:fixtures',
  'npm run hook:readiness:fixtures',
  'npm run hook:readiness:generator',
  'npm run hook:readiness:generator:fixtures',
  'npm run hook:readiness:workflow',
  'npm run hook:readiness:workflow:fixtures',
  'npm run public-claims',
  'npm run public-claims:fixtures',
  'npm run docs:links',
  'npm run docs:links:fixtures',
  'npm run manifest:check',
  'npm run secrets:scan',
  'forge build',
  'forge test --match-contract ExampleV4HookTest',
  'forge test --match-contract ExampleV4HookTest --gas-report',
  'git diff --check',
];

const forbiddenPatterns = [
  { id: 'pull-request-target-trigger', pattern: /^\s*pull_request_target\s*:/m },
  { id: 'secret-context', pattern: /\$\{\{\s*secrets\./i },
  { id: 'broadcast-deploy', pattern: /\b--broadcast\b/i },
  { id: 'private-key', pattern: /\b(?:PRIVATE_KEY|DEPLOYER_PRIVATE_KEY|HOOK_OWNER_PRIVATE_KEY|--private-key)\b/i },
  { id: 'submission-curl', pattern: /\bcurl\b/i },
  { id: 'github-write', pattern: /\bgh\s+(?:issue|pr|api|release)\b/i },
  { id: 'workflow-write-permission', pattern: /\bcontents:\s*write\b/i },
  { id: 'id-token-permission', pattern: /\bid-token:\s*write\b/i },
  { id: 'package-publish', pattern: /\bnpm\s+publish\b/i },
  { id: 'artifact-upload', pattern: /\bactions\/upload-artifact\b/i },
];

const errors = [];
function expect(condition, message) {
  if (!condition) errors.push(message);
}

expect(/^name:\s*hook-readiness\s*$/m.test(workflow), 'workflow name must remain hook-readiness');
expect(/# Local evidence gates only\./.test(workflow), 'workflow must carry local-only evidence caveat');

for (const snippet of requiredSnippets) {
  expect(workflow.includes(snippet), `workflow must include ${JSON.stringify(snippet)}`);
}

for (const rule of forbiddenPatterns) {
  const match = workflow.match(rule.pattern);
  expect(!match, `workflow must not include ${rule.id} signal: ${match?.[0] ?? ''}`);
}

const runLines = workflow
  .split('\n')
  .map((line, index) => ({ line: line.trim(), number: index + 1 }))
  .filter(({ line }) => line.startsWith('run:'));

expect(runLines.length > 0, 'workflow must contain run steps');

const exactRunCommands = new Set(runLines.map(({ line }) => line.replace(/^run:\s*/, '')));
const requiredExactRunCommands = [
  'npm ci',
  'npm run competition:rules',
  'npm run competition:rules:example',
  'npm run competition:rules:fixtures',
  'npm run hook:readiness:generator',
  'npm run hook:readiness:generator:fixtures',
  'npm run secrets:scan',
];
for (const command of requiredExactRunCommands) {
  expect(exactRunCommands.has(command), `workflow must include exact run command ${JSON.stringify(command)}`);
}

const checkoutBlocks = [...workflow.matchAll(/^\s*-\s+uses:\s+actions\/checkout@v4\s*\n([\s\S]*?)(?=^\s*-\s+(?:uses|name):|^\s{2}[A-Za-z0-9_-]+:|(?![\s\S]))/gm)];
expect(checkoutBlocks.length >= 2, 'workflow must contain explicit checkout steps for both evidence jobs');
for (const [index, checkoutBlock] of checkoutBlocks.entries()) {
  expect(
    /\n\s+with:\s*\n[\s\S]*?\n\s+persist-credentials:\s*false\s*(?:\n|$)/.test(checkoutBlock),
    `checkout step ${index + 1} must set persist-credentials: false so local evidence jobs cannot reuse GitHub write credentials`,
  );
}

const timeoutMatches = [...workflow.matchAll(/^\s*timeout-minutes:\s*(\d+)\s*$/gm)].map((match) => Number(match[1]));
expect(timeoutMatches.length >= 2, 'workflow jobs must declare explicit timeout-minutes');
for (const timeout of timeoutMatches) {
  expect(timeout > 0 && timeout <= 30, `workflow job timeout must stay within 1-30 minutes, found ${timeout}`);
}

for (const { line, number } of runLines) {
  expect(!/\b(?:scp|ssh|rsync|ftp|nc)\b/i.test(line), `line ${number} must not perform network/file submission: ${line}`);
  expect(!/\bforge\s+script\b/i.test(line), `line ${number} must not run deploy scripts: ${line}`);
  expect(!/\bnpm\s+install\b/i.test(line), `line ${number} must not use npm install fallback; use npm ci so readiness evidence is lockfile-reproducible: ${line}`);
}

if (errors.length > 0) {
  console.error(`Hook readiness workflow check failed:\n- ${errors.join('\n- ')}`);
  process.exit(1);
}

console.log('Hook readiness workflow check passed');
console.log(`Required gates: ${requiredSnippets.length}; forbidden trigger/submission/deploy signals: ${forbiddenPatterns.length}`);
console.log(`Run steps inspected: ${runLines.length}`);
console.log(`Job timeouts inspected: ${timeoutMatches.join(', ')}`);
