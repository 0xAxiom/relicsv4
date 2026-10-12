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
const expectedOriginUrls = new Set([
  'https://github.com/0xAxiom/relicsv4',
  'https://github.com/0xAxiom/relicsv4.git',
]);
const requiredFiles = [
  'release-evidence.json',
  'hook-readiness.md',
  'hooklist-local-draft.json',
  'competition-local-draft.json',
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
const competitionDraft = readJson('competition-local-draft.json');
const routingDraft = readJson('routing-local-draft.json');
const markdown = readFileSync(resolve(packetDir, 'hook-readiness.md'), 'utf8');
const currentHookSourceSha256 = createHash('sha256').update(readFileSync(hookSourcePath, 'utf8')).digest('hex');
const currentGitHead = spawnSync('git', ['rev-parse', 'HEAD'], {
  cwd: repoRoot,
  encoding: 'utf8',
}).stdout?.trim();

function gitLines(commandArgs) {
  return spawnSync('git', commandArgs, {
    cwd: repoRoot,
    encoding: 'utf8',
  }).stdout.trim().split('\n').filter(Boolean);
}

const currentChangedFiles = [
  ...gitLines(['diff', '--name-only']),
  ...gitLines(['diff', '--cached', '--name-only']),
  ...gitLines(['ls-files', '--others', '--exclude-standard']),
];

function sortedUnique(values) {
  return [...new Set(values)].sort();
}

function sameStringSet(a, b) {
  const left = sortedUnique(a ?? []);
  const right = sortedUnique(b ?? []);
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

const errors = [];
function expect(condition, message) {
  if (!condition) errors.push(message);
}

function isIsoDate(value) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;
}

const unsafeClaimRules = [
  {
    id: 'lp-burned',
    pattern: /\b(?:LP|liquidity)\s+burn(?:ed|t|s|ing)?\b/i,
    allowed: /\b(?:never|avoid|remove|unsupported|unsafe|overstate|language|wording|not|no)\b[^\n]{0,160}\b(?:LP|liquidity)[^\n]{0,60}\bburn|\b(?:LP|liquidity)[^\n]{0,60}\bburn[^\n]{0,160}\b(?:never|avoid|remove|unsupported|unsafe|overstate|language|wording|say|not|no)\b/i,
  },
  {
    id: 'audited-claim',
    pattern: /\b(?:audited|audit(?:ed)?\s+by|externally\s+audited)\b/i,
    allowed: /\b(?:not|never|no|without|unaudited|un-audited|not\s+externally|avoid|remove|unsupported|unsafe|overstate|claim|claims|wording)\b[^\n]{0,160}\b(?:audited|audit|auditor)|\baudit(?:or|s|ed)?\b[^\n]{0,160}\b(?:not|never|no|without|unaudited|un-audited|avoid|remove|unsupported|unsafe|overstate|claim|claims|wording)|\?/i,
  },
  {
    id: 'production-ready-claim',
    pattern: /\bproduction[-\s]?ready\b/i,
    allowed: /\b(?:not|never|no|unsupported|avoid|without|remove|unsafe|overstate|claim|claims|wording)\b[^\n]{0,160}\bproduction[-\s]?ready\b|\bproduction[-\s]?ready\b[^\n]{0,160}\b(?:not|never|no|unsupported|avoid|without|remove|unsafe|overstate|claim|claims|wording)|\?/i,
  },
  {
    id: 'guarantee-claim',
    pattern: /\bguarantee(?:d|s)?\b/i,
    allowed: /\b(?:not|never|no|without|avoid|remove|unsupported|unsafe|overstate|claim|claims|wording)\b[^\n]{0,160}\bguarantee(?:d|s)?\b|\bguarantee(?:d|s)?\b[^\n]{0,160}\b(?:not|never|no|without|avoid|remove|unsupported|unsafe|overstate|claim|claims|wording)\b/i,
  },
  {
    id: 'safe-to-deploy-claim',
    pattern: /\b(?:(?:safe|secure)\s+(?:to\s+)?(?:deploy|trade|use|launch|route|swap|submit)|(?:deployment|trading|routing|swap|hook|contracts?)\s+(?:is|are)\s+(?:safe|secure))\b/i,
    allowed: /\b(?:not|never|no|without|avoid|remove|unsupported|unsafe|overstate|claim|claims|wording|independent\s+review)\b[^\n]{0,160}\b(?:(?:safe|secure)\s+(?:to\s+)?(?:deploy|trade|use|launch|route|swap|submit)|(?:deployment|trading|routing|swap|hook|contracts?)\s+(?:is|are)\s+(?:safe|secure))|\b(?:(?:safe|secure)\s+(?:to\s+)?(?:deploy|trade|use|launch|route|swap|submit)|(?:deployment|trading|routing|swap|hook|contracts?)\s+(?:is|are)\s+(?:safe|secure))\b[^\n]{0,160}\b(?:not|never|no|without|avoid|remove|unsupported|unsafe|overstate|claim|claims|wording|independent\s+review)\b/i,
  },
  {
    id: 'endorsement-claim',
    pattern: /\b(?:endorsed\s+by|endorsed|endorsement)\b/i,
    allowed: /\b(?:not|never|no|without|unsupported|affiliated\s+with\s+or|avoid|remove|unsafe|overstate|claim|claims|wording)\b[^\n]{0,160}\b(?:endorsed|endorsement)|\b(?:endorsed|endorsement)\b[^\n]{0,160}\b(?:not|never|no|without|unsupported|avoid|remove|unsafe|overstate|claim|claims|wording)\b/i,
  },
  {
    id: 'affiliation-claim',
    pattern: /\b(?:(?:official\s+(?:Uniswap|OpenZeppelin|OpenSea|auditor|production\s+collection)\s+(?:project|partner|partnership|hook|starter|template|repo|repository|collection))|(?:(?:partner(?:ed)?|partnership|affiliated|affiliation)\b[^\n]{0,100}\b(?:Uniswap|OpenZeppelin|OpenSea|auditor|production\s+collection))|(?:(?:Uniswap|OpenZeppelin|OpenSea|auditor|production\s+collection)\b[^\n]{0,100}\b(?:partner(?:ed)?|partnership|affiliated|affiliation)))\b/i,
    allowed: /\b(?:not|never|no|without|unsupported|unaffiliated|not\s+affiliated|not\s+official|avoid|remove|unsafe|overstate|claim|claims|wording)\b[^\n]{0,180}\b(?:official|partner(?:ed)?|partnership|affiliated|affiliation|Uniswap|OpenZeppelin|OpenSea|auditor|production\s+collection)|\b(?:official|partner(?:ed)?|partnership|affiliated|affiliation|Uniswap|OpenZeppelin|OpenSea|auditor|production\s+collection)\b[^\n]{0,180}\b(?:not|never|no|without|unsupported|unaffiliated|not\s+affiliated|not\s+official|avoid|remove|unsafe|overstate|claim|claims|wording)\b|\?/i,
  },
  {
    id: 'approval-claim',
    pattern: /\b(?:approved|accepted|allowlisted|listed)\b/i,
    allowed: /\b(?:not|never|no|without|unsupported|does\s+not|do\s+not|before\s+claiming|proof\s+of|avoid|remove|separate\s+from|human\s+review|re-check)\b[^\n]{0,160}\b(?:approved|accepted|allowlisted|listed|listing|approval|acceptance|allowlisting)|\b(?:approved|accepted|allowlisted|listed|listing|approval|acceptance|allowlisting)\b[^\n]{0,160}\b(?:not|never|no|without|unsupported|does\s+not|do\s+not|before\s+claiming|proof\s+of|avoid|remove|separate\s+from|human\s+review|re-check)\b/i,
  },
];

function unsafeClaimFindings(file, text) {
  return text.split('\n').flatMap((line, index) =>
    unsafeClaimRules
      .filter((rule) => rule.pattern.test(line) && !rule.allowed.test(line))
      .map((rule) => `${file}:${index + 1} [${rule.id}] ${line.trim()}`),
  );
}

function packetEvidenceForClaimScan(rawEvidence) {
  return {
    ...rawEvidence,
    commands: (rawEvidence.commands ?? []).map(({ stdout, stderr, ...command }) => ({
      ...command,
      outputOmittedFromPublicClaimScan: Boolean(stdout || stderr),
    })),
  };
}

function markdownOutsideFencedBlocks(text) {
  let insideFence = false;
  return text
    .split('\n')
    .map((line) => {
      if (/^```/.test(line.trim())) {
        insideFence = !insideFence;
        return '';
      }
      return insideFence ? '' : line;
    })
    .join('\n');
}

const generatedPublicClaimFindings = [
  ...unsafeClaimFindings('release-evidence.json', JSON.stringify(packetEvidenceForClaimScan(evidence), null, 2)),
  ...unsafeClaimFindings('hooklist-local-draft.json', JSON.stringify(hooklistDraft, null, 2)),
  ...unsafeClaimFindings('competition-local-draft.json', JSON.stringify(competitionDraft, null, 2)),
  ...unsafeClaimFindings('routing-local-draft.json', JSON.stringify(routingDraft, null, 2)),
  ...unsafeClaimFindings('hook-readiness.md', markdownOutsideFencedBlocks(markdown)),
];

const requiredCommandIds = [
  'hook-risk',
  'hook-risk-fixtures',
  'hook-gas-ceilings',
  'hook-gas-ceilings-fixtures',
  'hook-permission-docs',
  'hook-permission-docs-fixtures',
  'hook-marketstate-abi',
  'hook-marketstate-abi-fixtures',
  'hook-signal-manifest',
  'hook-signal-manifest-fixtures',
  'competition-rules',
  'competition-rules-example',
  'competition-rules-fixtures',
  'hook-readiness-fixtures',
  'hook-readiness-workflow',
  'hook-readiness-workflow-fixtures',
  'public-claims',
  'public-claims-fixtures',
  'forge-build',
  'hook-tests',
  'hook-gas-report',
  'docs-links',
  'docs-links-fixtures',
  'public-export-manifest',
  'secret-scan',
  'diff-check',
];
const requiredExternalReviewChecklistIds = [
  'live-rules-source',
  'eligibility-scope',
  'deployment-runtime-evidence',
  'routing-evidence',
  'claims-review',
  'human-authorization',
];
const expectedUpstreamReviewReferences = {
  status: 'reference-only-not-live-verified',
  hooklistRepository: 'https://github.com/Uniswap/hooklist',
  hooklistSchema: 'https://github.com/Uniswap/hooklist/blob/main/schema.json',
  hooklistIssueTemplate: 'https://github.com/Uniswap/hooklist/blob/main/.github/ISSUE_TEMPLATE/submit-hook.yml',
  routingIntake: 'https://share.hsforms.com/15fMHwt6NTzuKuQdxw6nHwws8pgg',
};
const expectedExternalReviewText = new Map([
  ['live-rules-source', 'public competition or Hooklist rules page'],
  ['eligibility-scope', 'allowed chains, deadline, judging criteria'],
  ['deployment-runtime-evidence', 'deployed hook address, chain id, source verification'],
  ['routing-evidence', 'exact-input and exact-output quote checks'],
  ['claims-review', 'local evidence is not an audit'],
  ['human-authorization', 'explicit human authorization'],
]);
const expectedCompetitionDraftRequiredText = [
  'Verify live competition rules from official public sources',
  'deployment, signing, payment, or account submission',
  'separate from Hooklist and routing review',
  'unsupported by live source, tests, or runtime evidence',
];
const expectedRoutingDraftRequiredText = [
  'current routing intake destination and questions',
  'deployment manifest, source verification, runtime code hash',
  'live quote and swap-path tests',
  'hookData behavior, access restrictions, partial-fill behavior, and fee bounds',
  'separate from Hooklist/competition review',
];
const expectedCommandsById = new Map([
  ['hook-risk', 'npm run hook:risk'],
  ['hook-risk-fixtures', 'npm run hook:risk:fixtures'],
  ['hook-gas-ceilings', 'npm run hook:gas-ceilings'],
  ['hook-gas-ceilings-fixtures', 'npm run hook:gas-ceilings:fixtures'],
  ['hook-permission-docs', 'npm run hook:permission-docs'],
  ['hook-permission-docs-fixtures', 'npm run hook:permission-docs:fixtures'],
  ['hook-marketstate-abi', 'npm run hook:marketstate-abi'],
  ['hook-marketstate-abi-fixtures', 'npm run hook:marketstate-abi:fixtures'],
  ['hook-signal-manifest', 'npm run hook:signal-manifest'],
  ['hook-signal-manifest-fixtures', 'npm run hook:signal-manifest:fixtures'],
  ['competition-rules', 'npm run competition:rules'],
  ['competition-rules-example', 'npm run competition:rules:example'],
  ['competition-rules-fixtures', 'npm run competition:rules:fixtures'],
  ['hook-readiness-fixtures', 'npm run hook:readiness:fixtures'],
  ['hook-readiness-workflow', 'npm run hook:readiness:workflow'],
  ['hook-readiness-workflow-fixtures', 'npm run hook:readiness:workflow:fixtures'],
  ['public-claims', 'npm run public-claims'],
  ['public-claims-fixtures', 'npm run public-claims:fixtures'],
  ['forge-build', 'forge build'],
  ['hook-tests', 'forge test --match-contract ExampleV4HookTest'],
  ['hook-gas-report', 'forge test --match-contract ExampleV4HookTest --gas-report'],
  ['docs-links', 'npm run docs:links'],
  ['docs-links-fixtures', 'npm run docs:links:fixtures'],
  ['public-export-manifest', 'npm run manifest:check'],
  ['secret-scan', 'npm run secrets:scan'],
  ['diff-check', 'git diff --check'],
]);
const commandsById = new Map((evidence.commands ?? []).map((command) => [command.id, command]));
const commandIds = (evidence.commands ?? []).map((command) => command.id);
const duplicateCommandIds = commandIds.filter((id, index) => commandIds.indexOf(id) !== index);
const actualPassedCommandCount = (evidence.commands ?? []).filter((command) => command.pass === true).length;
const actualFailedCommandCount = (evidence.commands ?? []).filter((command) => command.pass !== true).length;
const externalReviewChecklist = evidence.externalReviewChecklist ?? [];
const externalReviewChecklistById = new Map(externalReviewChecklist.map((entry) => [entry.id, entry]));
const externalReviewChecklistIds = externalReviewChecklist.map((entry) => entry.id);
const duplicateExternalReviewIds = externalReviewChecklistIds.filter(
  (id, index) => externalReviewChecklistIds.indexOf(id) !== index,
);

function expectUpstreamReviewReferences(references, label) {
  expect(references?.status === expectedUpstreamReviewReferences.status, `${label} upstream references must remain reference-only, not live-verified`);
  for (const [key, value] of Object.entries(expectedUpstreamReviewReferences)) {
    expect(references?.[key] === value, `${label} upstream references must include ${key}=${value}`);
  }
  expect(references?.competitionRules === null, `${label} competition rules reference must stay null until an official public rules page is verified`);
  expect(references?.liveCheckedAt === null, `${label} upstream liveCheckedAt must stay null until live upstream sources are verified`);
  expect(
    Array.isArray(references?.requiredBeforeExternalUse) && references.requiredBeforeExternalUse.length >= 3,
    `${label} upstream references must include required-before-external-use review steps`,
  );
}

function expectRequiredBeforeExternalUse(entries, label, expectedFragments) {
  expect(Array.isArray(entries), `${label} must include required-before-external-use steps`);
  expect(
    (entries ?? []).length >= expectedFragments.length,
    `${label} must include at least ${expectedFragments.length} required-before-external-use steps`,
  );
  for (const fragment of expectedFragments) {
    expect(
      (entries ?? []).some((entry) => typeof entry === 'string' && entry.includes(fragment)),
      `${label} required-before-external-use steps must mention ${fragment}`,
    );
  }
}

expect(evidence.submissionStatus === 'not-submitted', 'release evidence must remain not-submitted');
expect(evidence.scope === 'local-readiness-evidence-only', 'release evidence scope must stay local-only');
expect(evidence.summary?.pass === true, 'release evidence summary must pass before packet is reusable');
expect(
  evidence.summary?.passed === actualPassedCommandCount,
  `release evidence summary.passed must equal actual passing command count (expected ${actualPassedCommandCount}, got ${evidence.summary?.passed})`,
);
expect(
  evidence.summary?.failed === actualFailedCommandCount,
  `release evidence summary.failed must equal actual failing command count (expected ${actualFailedCommandCount}, got ${evidence.summary?.failed})`,
);
expect(
  evidence.summary?.passed + evidence.summary?.failed === (evidence.commands ?? []).length,
  'release evidence summary passed+failed counts must equal command evidence length',
);
expect(evidence.git?.head === currentGitHead, 'release evidence Git HEAD must match the current checkout; regenerate the packet');
expect(
  sameStringSet(evidence.git?.changedFiles, currentChangedFiles),
  `release evidence changedFiles must match the current checkout; regenerate the packet (expected ${JSON.stringify(sortedUnique(currentChangedFiles))}, got ${JSON.stringify(sortedUnique(evidence.git?.changedFiles ?? []))})`,
);
expect(
  expectedOriginUrls.has(evidence.git?.origin),
  'release evidence origin must match the 0xAxiom/relicsv4 mirror; regenerate the packet in the mirror checkout',
);
expect(
  evidence.hookSourceSha256 === currentHookSourceSha256,
  'release evidence hook source hash must match the current ExampleV4Hook.sol; regenerate the packet',
);
expect(Array.isArray(evidence.commands) && evidence.commands.length >= requiredCommandIds.length, 'release evidence must include the full required command evidence set');
expect(evidence.commands.every((command) => typeof command.id === 'string' && typeof command.command === 'string' && typeof command.status === 'number'), 'every command must record id, command text, and exit status');
expect(
  evidence.commands.every((command) => typeof command.stdout === 'string' && typeof command.stderr === 'string'),
  'every command must record stdout and stderr strings, even when empty, so packet evidence is backed by real execution output',
);
expect(duplicateCommandIds.length === 0, `release evidence command ids must be unique; duplicates: ${[...new Set(duplicateCommandIds)].join(', ')}`);
expect(evidence.commands.every((command) => command.pass === (command.status === 0)), 'command pass flags must match zero exit status');
expect(isIsoDate(evidence.generatedAt), 'release evidence generatedAt must be an ISO-8601 UTC timestamp');
expect(evidence.commands.every((command) => isIsoDate(command.startedAt) && isIsoDate(command.finishedAt)), 'every command must record ISO-8601 UTC startedAt and finishedAt timestamps');
expect(
  evidence.commands.every((command) => Date.parse(command.finishedAt) >= Date.parse(command.startedAt)),
  'every command finishedAt timestamp must be greater than or equal to startedAt',
);
for (const tool of ['node', 'npm', 'forge', 'git']) {
  expect(typeof evidence.toolVersions?.[tool]?.command === 'string', `release evidence must record ${tool} version command`);
  expect(evidence.toolVersions?.[tool]?.status === 0, `release evidence ${tool} version command must pass`);
  expect(
    typeof evidence.toolVersions?.[tool]?.version === 'string' && evidence.toolVersions[tool].version.length > 0,
    `release evidence must record non-empty ${tool} version`,
  );
}
for (const id of requiredCommandIds) {
  const command = commandsById.get(id);
  expect(Boolean(command), `release evidence must include required command id ${id}`);
  expect(command?.command === expectedCommandsById.get(id), `required command ${id} must be recorded as ${expectedCommandsById.get(id)}`);
  expect(command?.pass === true, `required command ${id} must pass before packet reuse`);
}
expect(Array.isArray(externalReviewChecklist), 'release evidence must include an external review checklist');
expect(
  duplicateExternalReviewIds.length === 0,
  `external review checklist ids must be unique; duplicates: ${[...new Set(duplicateExternalReviewIds)].join(', ')}`,
);
for (const id of requiredExternalReviewChecklistIds) {
  const entry = externalReviewChecklistById.get(id);
  expect(Boolean(entry), `external review checklist must include ${id}`);
  expect(entry?.status === 'required-before-external-use', `external review checklist ${id} must remain required-before-external-use`);
  expect(
    typeof entry?.item === 'string' && entry.item.includes(expectedExternalReviewText.get(id)),
    `external review checklist ${id} must mention ${expectedExternalReviewText.get(id)}`,
  );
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
expectUpstreamReviewReferences(evidence.upstreamReviewReferences, 'release evidence');
expect(
  generatedPublicClaimFindings.length === 0,
  `generated readiness packet must not include unsafe public claim wording:\n${generatedPublicClaimFindings.join('\n')}`,
);

expect(hooklistDraft.submissionStatus === 'not-submitted', 'hooklist draft must remain not-submitted');
expect(hooklistDraft.generatedAt === evidence.generatedAt, 'hooklist draft generatedAt must match release evidence generatedAt');
expect(hooklistDraft.repository === evidence.repository, 'hooklist draft repository must match release evidence repository');
expect(hooklistDraft.destination === 'human-reviewed-hooklist-intake-only', 'hooklist draft must stay separate from competition and routing intake');
expect(hooklistDraft.liveUpstreamSchemaChecked === false, 'hooklist draft must require live upstream schema re-check');
expectUpstreamReviewReferences(hooklistDraft.upstreamReviewReferences, 'hooklist draft');
expect(hooklistDraft.deploymentStatus === 'not-deployed-by-this-packet', 'hooklist draft must not imply deployment');
expect(hooklistDraft.hookSourceSha256 === evidence.hookSourceSha256, 'hooklist draft hook source hash must match release evidence');
expect(hooklistDraft.hookAddress === null && hooklistDraft.chainId === null, 'hooklist draft must leave deployment identifiers null');
expect(hooklistDraft.permissions?.actualMask === evidence.hookRisk?.actualMask, 'hooklist draft mask must match hook risk output');
expect(hooklistDraft.propertiesForHumanReview?.returnsDelta === false, 'hooklist draft must mark returnsDelta false for the starter hook');
expect(hooklistDraft.propertiesForHumanReview?.requiresCustomSwapData === false, 'hooklist draft must mark custom swap data not required by the starter hook source');
expect(
  hooklistDraft.propertiesForHumanReview?.vanillaSwapCompatibleFromLocalSource === true,
  'hooklist draft must mark vanilla-swap compatibility as a local-source fact for human review',
);
expect(
  typeof hooklistDraft.propertiesForHumanReview?.hookDataBehavior === 'string'
    && hooklistDraft.propertiesForHumanReview.hookDataBehavior.includes('ignored'),
  'hooklist draft must describe hookData behavior from local source before routing review',
);
expect(hooklistDraft.propertiesForHumanReview?.upgradeable !== false, 'hooklist draft must not assert non-upgradeability without deployed runtime checks');
expect(hooklistDraft.competitionRulesIntake === undefined, 'hooklist draft must not carry competition rules intake fields');

expect(competitionDraft.submissionStatus === 'not-submitted', 'competition draft must remain not-submitted');
expect(competitionDraft.generatedAt === evidence.generatedAt, 'competition draft generatedAt must match release evidence generatedAt');
expect(competitionDraft.repository === evidence.repository, 'competition draft repository must match release evidence repository');
expect(competitionDraft.destination === 'human-reviewed-competition-intake-only', 'competition draft must stay separate from Hooklist and routing intake');
expectUpstreamReviewReferences(competitionDraft.upstreamReviewReferences, 'competition draft');
expect(competitionDraft.hookSourceSha256 === evidence.hookSourceSha256, 'competition draft hook source hash must match release evidence');
expect(competitionDraft.sourcePath === evidence.hook, 'competition draft source path must match release evidence');
expect(competitionDraft.ruleSourceStatus === 'not-verified', 'competition rules intake must remain not-verified until live public rules are checked');
expect(competitionDraft.eligibilityClaimed === false, 'competition rules intake must not claim eligibility from local-only evidence');
expect(competitionDraft.rulesUrl === null, 'competition rules URL must stay null until sourced from a live public rules page');
expect(competitionDraft.accessDate === null, 'competition rules access date must stay null until sourced from a live public rules page');
expect(competitionDraft.allowedChains === null, 'competition allowed chains must stay null until live public rules are checked');
expect(competitionDraft.deadline === null, 'competition deadline must stay null until live public rules are checked');
expect(competitionDraft.judgingCriteria === null, 'competition judging criteria must stay null until live public rules are checked');
expect(competitionDraft.submissionDestination === null, 'competition submission destination must stay null until live public rules are checked');
expect(competitionDraft.requiredArtifacts === null, 'competition required artifacts must stay null until live public rules are checked');
expect(competitionDraft.licensingTerms === null, 'competition licensing terms must stay null until live public rules are checked');
expect(
  competitionDraft.unauditedEducationalExamplesEligible === null,
  'competition unaudited-example eligibility must stay null until live public rules are checked',
);
expect(competitionDraft.deploymentRequired === null, 'competition deployment-required status must stay null until live public rules are checked');
expect(competitionDraft.signingOrPaymentRequired === null, 'competition signing/payment status must stay null until live public rules are checked');
expect(Array.isArray(competitionDraft.localEvidenceFiles), 'competition draft must list its local evidence files');
for (const file of requiredFiles) {
  expect(
    competitionDraft.localEvidenceFiles?.includes(file),
    `competition draft local evidence files must include ${file}`,
  );
}
expectRequiredBeforeExternalUse(
  competitionDraft.requiredBeforeExternalUse,
  'competition draft',
  expectedCompetitionDraftRequiredText,
);

expect(routingDraft.submissionStatus === 'not-submitted', 'routing draft must remain not-submitted');
expect(routingDraft.generatedAt === evidence.generatedAt, 'routing draft generatedAt must match release evidence generatedAt');
expect(routingDraft.repository === evidence.repository, 'routing draft repository must match release evidence repository');
expect(routingDraft.destination === 'human-reviewed-routing-intake-only', 'routing draft must stay separate from Hooklist/competition intake');
expect(routingDraft.liveRoutingIntakeChecked === false, 'routing draft must require live routing intake re-check');
expectUpstreamReviewReferences(routingDraft.upstreamReviewReferences, 'routing draft');
expect(routingDraft.deploymentStatus === 'not-deployed-by-this-packet', 'routing draft must not imply deployment');
expect(routingDraft.hookSourceSha256 === evidence.hookSourceSha256, 'routing draft hook source hash must match release evidence');
expect(routingDraft.hookAddress === null && routingDraft.chainId === null, 'routing draft must leave deployment identifiers null');
expect(routingDraft.sourcePath === evidence.hook, 'routing draft source path must match release evidence');
expect(routingDraft.routingFactsFromLocalSource?.returnDeltaHook === false, 'routing draft must record no return-delta hook from local source');
expect(routingDraft.routingFactsFromLocalSource?.customSwapDataRequired === false, 'routing draft must record no custom swap-data requirement from local source');
expect(
  routingDraft.routingFactsFromLocalSource?.vanillaSwapCompatibleFromLocalSource === true,
  'routing draft must record vanilla-swap compatibility as a local-source fact before live routing review',
);
expect(
  typeof routingDraft.routingFactsFromLocalSource?.hookDataBehavior === 'string'
    && routingDraft.routingFactsFromLocalSource.hookDataBehavior.includes('ignored'),
  'routing draft must describe hookData behavior from local source',
);
expect(
  typeof routingDraft.routingFactsFromLocalSource?.swapAccess === 'string'
    && routingDraft.routingFactsFromLocalSource.swapAccess.includes('none-in-hook-source'),
  'routing draft must describe local swap-access facts separately from live router tests',
);
expect(routingDraft.routingFactsFromLocalSource?.beforeSwapEnabled === false, 'routing draft must record beforeSwap disabled');
expect(routingDraft.routingFactsFromLocalSource?.afterSwapEnabled === true, 'routing draft must record afterSwap enabled');
expect(Array.isArray(routingDraft.localEvidenceFiles), 'routing draft must list its local evidence files');
for (const file of requiredFiles) {
  expect(
    routingDraft.localEvidenceFiles?.includes(file),
    `routing draft local evidence files must include ${file}`,
  );
}
expectRequiredBeforeExternalUse(
  routingDraft.requiredBeforeExternalUse,
  'routing draft',
  expectedRoutingDraftRequiredText,
);

expect(markdown.includes('Status: **not-submitted**'), 'markdown must show not-submitted status');
expect(markdown.includes('This packet is not an audit'), 'markdown must include caveat');
expect(markdown.includes('## Local evidence files'), 'markdown must include local evidence files section');
for (const file of requiredFiles) {
  expect(markdown.includes(`\`${file}\``), `markdown local evidence files must include ${file}`);
}
expect(markdown.includes('## External review checklist'), 'markdown must include external review checklist section');
expect(markdown.includes('## Upstream review references'), 'markdown must include upstream review references section');
expect(markdown.includes(expectedUpstreamReviewReferences.hooklistRepository), 'markdown must include Hooklist repository reference');
expect(markdown.includes(expectedUpstreamReviewReferences.routingIntake), 'markdown must include routing intake reference');
for (const id of requiredExternalReviewChecklistIds) {
  expect(markdown.includes(`\`${id}\``), `markdown external review checklist must include ${id}`);
}
expect(markdown.includes('## Command evidence'), 'markdown must include command evidence section');

if (errors.length > 0) fail(`\n- ${errors.join('\n- ')}`);

console.log(`Hook readiness packet check passed for ${packetDir}`);
console.log(`Validated files: ${requiredFiles.join(', ')}`);
console.log(`Commands recorded: ${evidence.commands.length}; hook mask: ${evidence.hookRisk.actualMask}; source risk: ${evidence.hookRisk.sourceRiskScore.total} (${evidence.hookRisk.sourceRiskBand})`);
console.log(`Tool versions: node=${evidence.toolVersions.node.version}; npm=${evidence.toolVersions.npm.version}; forge=${evidence.toolVersions.forge.version}; git=${evidence.toolVersions.git.version}`);
console.log(`Current hook source SHA-256: ${currentHookSourceSha256}`);
