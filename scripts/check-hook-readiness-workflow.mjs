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
  'npm run hook:risk',
  'npm run hook:risk:fixtures',
  'npm run hook:gas-ceilings',
  'npm run hook:gas-ceilings:fixtures',
  'npm run hook:readiness:fixtures',
  'npm run hook:readiness:workflow',
  'npm run hook:readiness:workflow:fixtures',
  'npm run public-claims',
  'npm run public-claims:fixtures',
  'node scripts/check-links.mjs',
  'forge build',
  'forge test --match-contract ExampleV4HookTest',
  'forge test --match-contract ExampleV4HookTest --gas-report',
  'git diff --check',
];

const forbiddenPatterns = [
  { id: 'secret-context', pattern: /\$\{\{\s*secrets\./i },
  { id: 'broadcast-deploy', pattern: /\b--broadcast\b/i },
  { id: 'private-key', pattern: /\b(?:PRIVATE_KEY|DEPLOYER_PRIVATE_KEY|HOOK_OWNER_PRIVATE_KEY|--private-key)\b/i },
  { id: 'submission-curl', pattern: /\bcurl\b/i },
  { id: 'github-write', pattern: /\bgh\s+(?:issue|pr|api|release)\b/i },
  { id: 'workflow-write-permission', pattern: /\bcontents:\s*write\b/i },
  { id: 'id-token-permission', pattern: /\bid-token:\s*write\b/i },
  { id: 'package-publish', pattern: /\bnpm\s+publish\b/i },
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
for (const { line, number } of runLines) {
  expect(!/\b(?:scp|ssh|rsync|ftp|nc)\b/i.test(line), `line ${number} must not perform network/file submission: ${line}`);
  expect(!/\bforge\s+script\b/i.test(line), `line ${number} must not run deploy scripts: ${line}`);
}

if (errors.length > 0) {
  console.error(`Hook readiness workflow check failed:\n- ${errors.join('\n- ')}`);
  process.exit(1);
}

console.log('Hook readiness workflow check passed');
console.log(`Required gates: ${requiredSnippets.length}; forbidden submission/deploy signals: ${forbiddenPatterns.length}`);
console.log(`Run steps inspected: ${runLines.length}`);
