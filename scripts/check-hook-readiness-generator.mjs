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

const generatorPath = resolve(repoRoot, readArg('--generator-source', 'scripts/prepare-hook-readiness-packet.mjs'));
const source = readFileSync(generatorPath, 'utf8');

const requiredCommandSnippets = [
  ["hook-risk", "id: 'hook-risk'", "args: ['run', 'hook:risk']"],
  ["hook-risk-fixtures", "id: 'hook-risk-fixtures'", "args: ['run', 'hook:risk:fixtures']"],
  ["hook-gas-ceilings", "id: 'hook-gas-ceilings'", "args: ['run', 'hook:gas-ceilings']"],
  ["hook-gas-ceilings-fixtures", "id: 'hook-gas-ceilings-fixtures'", "args: ['run', 'hook:gas-ceilings:fixtures']"],
  ["hook-permission-docs", "id: 'hook-permission-docs'", "args: ['run', 'hook:permission-docs']"],
  ["hook-permission-docs-fixtures", "id: 'hook-permission-docs-fixtures'", "args: ['run', 'hook:permission-docs:fixtures']"],
  ["hook-marketstate-abi", "id: 'hook-marketstate-abi'", "args: ['run', 'hook:marketstate-abi']"],
  ["hook-marketstate-abi-fixtures", "id: 'hook-marketstate-abi-fixtures'", "args: ['run', 'hook:marketstate-abi:fixtures']"],
  ["hook-signal-manifest", "id: 'hook-signal-manifest'", "args: ['run', 'hook:signal-manifest']"],
  ["hook-signal-manifest-fixtures", "id: 'hook-signal-manifest-fixtures'", "args: ['run', 'hook:signal-manifest:fixtures']"],
  ["competition-rules", "id: 'competition-rules'", "args: ['run', 'competition:rules']"],
  ["competition-rules-example", "id: 'competition-rules-example'", "args: ['run', 'competition:rules:example']"],
  ["competition-rules-fixtures", "id: 'competition-rules-fixtures'", "args: ['run', 'competition:rules:fixtures']"],
  ["hook-readiness-fixtures", "id: 'hook-readiness-fixtures'", "args: ['run', 'hook:readiness:fixtures']"],
  ["hook-readiness-workflow", "id: 'hook-readiness-workflow'", "args: ['run', 'hook:readiness:workflow']"],
  ["hook-readiness-workflow-fixtures", "id: 'hook-readiness-workflow-fixtures'", "args: ['run', 'hook:readiness:workflow:fixtures']"],
  ["public-claims", "id: 'public-claims'", "args: ['run', 'public-claims']"],
  ["public-claims-fixtures", "id: 'public-claims-fixtures'", "args: ['run', 'public-claims:fixtures']"],
  ["forge-build", "id: 'forge-build'", "args: ['build']"],
  ["hook-tests", "id: 'hook-tests'", "args: ['test', '--match-contract', 'ExampleV4HookTest']"],
  ["hook-gas-report", "id: 'hook-gas-report'", "args: ['test', '--match-contract', 'ExampleV4HookTest', '--gas-report']"],
  ["docs-links", "id: 'docs-links'", "args: ['run', 'docs:links']"],
  ["docs-links-fixtures", "id: 'docs-links-fixtures'", "args: ['run', 'docs:links:fixtures']"],
  ["public-export-manifest", "id: 'public-export-manifest'", "args: ['run', 'manifest:check']"],
  ["secret-scan", "id: 'secret-scan'", "args: ['run', 'secrets:scan']"],
  ["diff-check", "id: 'diff-check'", "args: ['diff', '--check']"],
];

const requiredLocalEvidenceFiles = [
  'release-evidence.json',
  'hook-readiness.md',
  'hooklist-local-draft.json',
  'competition-local-draft.json',
  'routing-local-draft.json',
];

const requiredExternalReviewIds = [
  'live-rules-source',
  'eligibility-scope',
  'deployment-runtime-evidence',
  'routing-evidence',
  'claims-review',
  'human-authorization',
];

const requiredStatusSnippets = [
  "submissionStatus: 'not-submitted'",
  "scope: 'local-readiness-evidence-only'",
  "destination: 'human-reviewed-hooklist-intake-only'",
  "destination: 'human-reviewed-competition-intake-only'",
  "destination: 'human-reviewed-routing-intake-only'",
  "deploymentStatus: 'not-deployed-by-this-packet'",
  "liveUpstreamSchemaChecked: false",
  "liveRoutingIntakeChecked: false",
  "ruleSourceStatus: 'not-verified'",
  "eligibilityClaimed: false",
  "rulesUrl: null",
  "hookAddress: null",
  "chainId: null",
  "competitionRules: null",
  "liveCheckedAt: null",
  "fullSuiteIncluded: includeFullSuite",
  "writeFileSync(resolve(tmpOutputDir, 'release-evidence.json'",
  "writeFileSync(resolve(tmpOutputDir, 'hook-readiness.md'",
  "writeFileSync(resolve(tmpOutputDir, 'hooklist-local-draft.json'",
  "writeFileSync(resolve(tmpOutputDir, 'competition-local-draft.json'",
  "writeFileSync(resolve(tmpOutputDir, 'routing-local-draft.json'",
  "renameSync(tmpOutputDir, outputDir)",
];

const forbiddenPatterns = [
  { id: 'secret-context', pattern: /\$\{\{\s*secrets\./i },
  { id: 'broadcast-deploy', pattern: /--broadcast/i },
  { id: 'private-key', pattern: /\b(?:PRIVATE_KEY|DEPLOYER_PRIVATE_KEY|HOOK_OWNER_PRIVATE_KEY|--private-key)\b/i },
  { id: 'network-fetch', pattern: /\b(?:fetch|XMLHttpRequest)\s*\(/i },
  { id: 'http-module', pattern: /node:(?:http|https)|from\s+['"](?:http|https)['"]/i },
  { id: 'submission-curl', pattern: /\bcurl\b/i },
  { id: 'github-write', pattern: /\bgh\s+(?:issue|pr|api|release)\b/i },
  { id: 'shell-network-copy', pattern: /\b(?:scp|ssh|rsync|ftp|nc)\b/i },
  { id: 'package-publish', pattern: /\bnpm\s+publish\b/i },
  { id: 'deploy-script-command', pattern: /forge['"],\s*\[\s*['"]script['"]/i },
];

const errors = [];
function expect(condition, message) {
  if (!condition) errors.push(message);
}

expect(source.includes('const commands = ['), 'generator must keep an explicit command evidence list');
expect(source.includes('const localEvidenceFiles = ['), 'generator must keep an explicit local evidence file list');
expect(source.includes('const externalReviewChecklist = ['), 'generator must keep an explicit external-review checklist');
expect(source.includes('const upstreamReviewReferences = {'), 'generator must keep explicit upstream review references');
expect(source.includes('const reviewDraftCaveat ='), 'generator must keep a shared local-draft caveat');

for (const [id, idSnippet, argsSnippet] of requiredCommandSnippets) {
  expect(source.includes(idSnippet), `generator command evidence must include id ${id}`);
  expect(source.includes(argsSnippet), `generator command evidence ${id} must run ${argsSnippet}`);
}

for (const file of requiredLocalEvidenceFiles) {
  expect(source.includes(`'${file}'`), `generator local evidence list must include ${file}`);
}

for (const id of requiredExternalReviewIds) {
  expect(source.includes(`id: '${id}'`), `generator external review checklist must include ${id}`);
}

for (const snippet of requiredStatusSnippets) {
  expect(source.includes(snippet), `generator must include ${JSON.stringify(snippet)}`);
}

for (const rule of forbiddenPatterns) {
  const match = source.match(rule.pattern);
  expect(!match, `generator must not include ${rule.id} signal: ${match?.[0] ?? ''}`);
}

const commandIdMatches = [...source.matchAll(/\bid:\s*'([a-z0-9-]+)'/g)].map((match) => match[1]);
const duplicateCommandIds = commandIdMatches.filter((id, index) => commandIdMatches.indexOf(id) !== index);
expect(duplicateCommandIds.length === 0, `generator must not duplicate id literals; duplicates: ${[...new Set(duplicateCommandIds)].join(', ')}`);

const secretScanPosition = source.indexOf("id: 'secret-scan'");
const diffCheckPosition = source.indexOf("id: 'diff-check'");
expect(secretScanPosition !== -1 && diffCheckPosition !== -1 && secretScanPosition < diffCheckPosition, 'secret-scan command evidence must run before diff-check in the generator');

const fullSuitePosition = source.indexOf("id: 'forge-test'");
const docsLinksPosition = source.indexOf("id: 'docs-links'");
expect(fullSuitePosition !== -1 && docsLinksPosition !== -1 && fullSuitePosition < docsLinksPosition, 'optional full forge test evidence must be inserted before docs/manifest/secret-scan gates');

if (errors.length > 0) {
  console.error(`Hook readiness generator check failed:\n- ${errors.join('\n- ')}`);
  process.exit(1);
}

console.log('Hook readiness generator check passed');
console.log(`Required command evidence ids: ${requiredCommandSnippets.length}`);
console.log(`Local evidence files guarded: ${requiredLocalEvidenceFiles.length}`);
console.log(`External review checklist ids guarded: ${requiredExternalReviewIds.length}`);
console.log(`Forbidden generator side-effect patterns: ${forbiddenPatterns.length}`);
