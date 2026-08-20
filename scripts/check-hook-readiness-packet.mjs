#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

function readArg(name, fallback) {
  const exact = args.indexOf(name);
  if (exact !== -1) return args[exact + 1];
  const prefixed = args.find((arg) => arg.startsWith(`${name}=`));
  if (prefixed) return prefixed.slice(name.length + 1);
  return fallback;
}

const packetDir = resolve(repoRoot, readArg('--packet-dir', 'output/hook-readiness/latest'));
const hookSourcePath = resolve(repoRoot, 'src/ExampleV4Hook.sol');
const requiredFiles = [
  'release-evidence.json',
  'hook-readiness.md',
  'hooklist-local-draft.json',
  'routing-local-draft.json',
];

function fail(message) {
  console.error(`Hook readiness packet check failed: ${message}`);
  process.exit(1);
}

function readJson(file) {
  const path = resolve(packetDir, file);
  if (!existsSync(path)) fail(`missing ${file} in ${packetDir}`);
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    fail(`${file} is not valid JSON: ${error.message}`);
  }
}

for (const file of requiredFiles) {
  if (!existsSync(resolve(packetDir, file))) fail(`missing ${file} in ${packetDir}`);
}

const evidence = readJson('release-evidence.json');
const hooklistDraft = readJson('hooklist-local-draft.json');
const routingDraft = readJson('routing-local-draft.json');
const markdown = readFileSync(resolve(packetDir, 'hook-readiness.md'), 'utf8');
const currentHookSourceSha256 = createHash('sha256').update(readFileSync(hookSourcePath, 'utf8')).digest('hex');
const currentGitHead = spawnSync('git', ['rev-parse', 'HEAD'], {
  cwd: repoRoot,
  encoding: 'utf8',
}).stdout?.trim();

const errors = [];
function expect(condition, message) {
  if (!condition) errors.push(message);
}

const requiredCommandIds = [
  'hook-risk',
  'hook-risk-fixtures',
  'hook-gas-ceilings',
  'hook-gas-ceilings-fixtures',
  'hook-readiness-fixtures',
  'public-claims',
  'public-claims-fixtures',
  'forge-build',
  'hook-tests',
  'hook-gas-report',
  'docs-links',
  'diff-check',
];
const expectedCommandsById = new Map([
  ['hook-risk', 'npm run hook:risk'],
  ['hook-risk-fixtures', 'npm run hook:risk:fixtures'],
  ['hook-gas-ceilings', 'npm run hook:gas-ceilings'],
  ['hook-gas-ceilings-fixtures', 'npm run hook:gas-ceilings:fixtures'],
  ['hook-readiness-fixtures', 'npm run hook:readiness:fixtures'],
  ['public-claims', 'npm run public-claims'],
  ['public-claims-fixtures', 'npm run public-claims:fixtures'],
  ['forge-build', 'forge build'],
  ['hook-tests', 'forge test --match-contract ExampleV4HookTest'],
  ['hook-gas-report', 'forge test --match-contract ExampleV4HookTest --gas-report'],
  ['docs-links', 'node scripts/check-links.mjs'],
  ['diff-check', 'git diff --check'],
]);
const commandsById = new Map((evidence.commands ?? []).map((command) => [command.id, command]));

expect(evidence.submissionStatus === 'not-submitted', 'release evidence must remain not-submitted');
expect(evidence.scope === 'local-readiness-evidence-only', 'release evidence scope must stay local-only');
expect(evidence.summary?.pass === true, 'release evidence summary must pass before packet is reusable');
expect(evidence.git?.head === currentGitHead, 'release evidence Git HEAD must match the current checkout; regenerate the packet');
expect(
  evidence.hookSourceSha256 === currentHookSourceSha256,
  'release evidence hook source hash must match the current ExampleV4Hook.sol; regenerate the packet',
);
expect(Array.isArray(evidence.commands) && evidence.commands.length >= requiredCommandIds.length, 'release evidence must include the full required command evidence set');
expect(evidence.commands.every((command) => typeof command.id === 'string' && typeof command.command === 'string' && typeof command.status === 'number'), 'every command must record id, command text, and exit status');
expect(evidence.commands.every((command) => command.pass === (command.status === 0)), 'command pass flags must match zero exit status');
for (const id of requiredCommandIds) {
  const command = commandsById.get(id);
  expect(Boolean(command), `release evidence must include required command id ${id}`);
  expect(command?.command === expectedCommandsById.get(id), `required command ${id} must be recorded as ${expectedCommandsById.get(id)}`);
  expect(command?.pass === true, `required command ${id} must pass before packet reuse`);
}
if (evidence.summary?.fullSuiteIncluded === true) {
  const fullSuite = commandsById.get('forge-test');
  expect(Boolean(fullSuite), 'full-suite packets must include forge-test command evidence');
  expect(fullSuite?.command === 'forge test', 'full-suite forge-test command must be recorded as forge test');
  expect(fullSuite?.pass === true, 'full-suite forge-test command must pass before packet reuse');
}
expect(evidence.hookRisk?.actualMask === '0x1440', 'hook risk actual mask must be 0x1440');
expect(evidence.hookRisk?.expectedMask === '0x1440', 'hook risk expected mask must be 0x1440');
expect((evidence.hookRisk?.returnDeltaFlagsEnabled ?? []).length === 0, 'return-delta flags must be empty');
expect(evidence.hookRisk?.permissionRiskScore <= 5, 'permission risk score must remain in low band');
expect(evidence.hookRisk?.sourceRiskScore?.total <= 12, 'composite source risk must remain below high band');
expect(evidence.caveat?.includes('not an audit'), 'release caveat must explicitly say not an audit');
expect(evidence.caveat?.includes('competition acceptance'), 'release caveat must explicitly avoid competition-acceptance claims');

expect(hooklistDraft.submissionStatus === 'not-submitted', 'hooklist draft must remain not-submitted');
expect(hooklistDraft.liveUpstreamSchemaChecked === false, 'hooklist draft must require live upstream schema re-check');
expect(hooklistDraft.deploymentStatus === 'not-deployed-by-this-packet', 'hooklist draft must not imply deployment');
expect(hooklistDraft.hookSourceSha256 === evidence.hookSourceSha256, 'hooklist draft hook source hash must match release evidence');
expect(hooklistDraft.hookAddress === null && hooklistDraft.chainId === null, 'hooklist draft must leave deployment identifiers null');
expect(hooklistDraft.permissions?.actualMask === evidence.hookRisk?.actualMask, 'hooklist draft mask must match hook risk output');
expect(hooklistDraft.propertiesForHumanReview?.returnsDelta === false, 'hooklist draft must mark returnsDelta false for the starter hook');
expect(hooklistDraft.propertiesForHumanReview?.upgradeable !== false, 'hooklist draft must not assert non-upgradeability without deployed runtime checks');
expect(hooklistDraft.competitionRulesIntake?.status === 'not-verified', 'competition rules intake must remain not-verified until live public rules are checked');
expect(hooklistDraft.competitionRulesIntake?.eligibilityClaimed === false, 'competition rules intake must not claim eligibility from local-only evidence');
expect(hooklistDraft.competitionRulesIntake?.rulesUrl === null, 'competition rules URL must stay null until sourced from a live public rules page');
expect(hooklistDraft.competitionRulesIntake?.accessDate === null, 'competition rules access date must stay null until sourced from a live public rules page');
expect(hooklistDraft.competitionRulesIntake?.allowedChains === null, 'competition allowed chains must stay null until live public rules are checked');
expect(hooklistDraft.competitionRulesIntake?.deadline === null, 'competition deadline must stay null until live public rules are checked');
expect(hooklistDraft.competitionRulesIntake?.judgingCriteria === null, 'competition judging criteria must stay null until live public rules are checked');
expect(hooklistDraft.competitionRulesIntake?.submissionDestination === null, 'competition submission destination must stay null until live public rules are checked');
expect(hooklistDraft.competitionRulesIntake?.requiredArtifacts === null, 'competition required artifacts must stay null until live public rules are checked');
expect(hooklistDraft.competitionRulesIntake?.licensingTerms === null, 'competition licensing terms must stay null until live public rules are checked');
expect(
  hooklistDraft.competitionRulesIntake?.unauditedEducationalExamplesEligible === null,
  'competition unaudited-example eligibility must stay null until live public rules are checked',
);

expect(routingDraft.submissionStatus === 'not-submitted', 'routing draft must remain not-submitted');
expect(routingDraft.destination === 'human-reviewed-routing-intake-only', 'routing draft must stay separate from Hooklist/competition intake');
expect(routingDraft.deploymentStatus === 'not-deployed-by-this-packet', 'routing draft must not imply deployment');
expect(routingDraft.sourcePath === evidence.hook, 'routing draft source path must match release evidence');
expect(routingDraft.routingFactsFromLocalSource?.returnDeltaHook === false, 'routing draft must record no return-delta hook from local source');
expect(routingDraft.routingFactsFromLocalSource?.beforeSwapEnabled === false, 'routing draft must record beforeSwap disabled');
expect(routingDraft.routingFactsFromLocalSource?.afterSwapEnabled === true, 'routing draft must record afterSwap enabled');

expect(markdown.includes('Status: **not-submitted**'), 'markdown must show not-submitted status');
expect(markdown.includes('This packet is not an audit'), 'markdown must include caveat');
expect(markdown.includes('## Command evidence'), 'markdown must include command evidence section');

if (errors.length > 0) fail(`\n- ${errors.join('\n- ')}`);

console.log(`Hook readiness packet check passed for ${packetDir}`);
console.log(`Validated files: ${requiredFiles.join(', ')}`);
console.log(`Commands recorded: ${evidence.commands.length}; hook mask: ${evidence.hookRisk.actualMask}; source risk: ${evidence.hookRisk.sourceRiskScore.total} (${evidence.hookRisk.sourceRiskBand})`);
console.log(`Current hook source SHA-256: ${currentHookSourceSha256}`);
