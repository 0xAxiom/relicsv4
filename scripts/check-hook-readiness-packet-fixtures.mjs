#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const checker = resolve(repoRoot, 'scripts', 'check-hook-readiness-packet.mjs');
const hookSource = readFileSync(resolve(repoRoot, 'src', 'ExampleV4Hook.sol'), 'utf8');
const hookSourceSha256 = createHash('sha256').update(hookSource).digest('hex');
const gitHead = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).stdout.trim();
const tempRoot = mkdtempSync(join(tmpdir(), 'relics-hook-readiness-packet-'));

function gitLines(commandArgs) {
  return spawnSync('git', commandArgs, { cwd: repoRoot, encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean);
}

const currentChangedFiles = [
  ...gitLines(['diff', '--name-only']),
  ...gitLines(['diff', '--cached', '--name-only']),
  ...gitLines(['ls-files', '--others', '--exclude-standard']),
];

function basePacket() {
  const generatedAt = new Date('2026-01-01T00:00:00.000Z').toISOString();
  const evidence = {
    schemaVersion: 2,
    generatedAt,
    repository: 'relics-v4-starter',
    hook: 'src/ExampleV4Hook.sol',
    hookSourceSha256,
    git: { head: gitHead, origin: 'https://github.com/0xAxiom/relicsv4.git', status: '## main...origin/main', changedFiles: currentChangedFiles },
    toolVersions: {
      node: { command: `${process.execPath} --version`, status: 0, version: process.version },
      npm: { command: 'npm --version', status: 0, version: '10.0.0' },
      forge: { command: 'forge --version', status: 0, version: 'forge 1.0.0-stable' },
      git: { command: 'git --version', status: 0, version: 'git version 2.0.0' },
    },
    submissionStatus: 'not-submitted',
    scope: 'local-readiness-evidence-only',
    caveat:
      'This packet is not an audit, deployment proof, Hooklist listing, routing approval, competition submission, or competition acceptance.',
    commands: [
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
    ].map(([id, command], index) => ({
      id,
      command,
      startedAt: new Date(Date.parse(generatedAt) + index * 1000).toISOString(),
      finishedAt: new Date(Date.parse(generatedAt) + index * 1000 + 500).toISOString(),
      status: 0,
      pass: true,
      stdout: `${id} passed\n`,
      stderr: '',
    })),
    hookRisk: {
      actualMask: '0x1440',
      expectedMask: '0x1440',
      returnDeltaFlagsEnabled: [],
      permissionRiskScore: 4,
      sourceRiskScore: { total: 7 },
      sourceRiskBand: 'medium',
    },
    externalReviewChecklist: [
      {
        id: 'live-rules-source',
        status: 'required-before-external-use',
        item: 'Read the current public competition or Hooklist rules page and record URL plus access date.',
      },
      {
        id: 'eligibility-scope',
        status: 'required-before-external-use',
        item: 'Verify allowed chains, deadline, judging criteria, submission destination, licensing terms, and whether unaudited educational examples are eligible.',
      },
      {
        id: 'deployment-runtime-evidence',
        status: 'required-before-external-use',
        item: 'Populate deployed hook address, chain id, source verification, runtime code hash, proxy/upgrade checks, and receipts from live reads.',
      },
      {
        id: 'routing-evidence',
        status: 'required-before-external-use',
        item: 'Run exact-input and exact-output quote checks plus buy/sell route tests through the intended router path.',
      },
      {
        id: 'claims-review',
        status: 'required-before-external-use',
        item: 'Remove or qualify unsupported claims; local evidence is not an audit, listing, routing approval, competition submission, or acceptance.',
      },
      {
        id: 'human-authorization',
        status: 'required-before-external-use',
        item: 'Get explicit human authorization before any external submission, signing, deployment, or fund movement.',
      },
    ],
    upstreamReviewReferences: {
      status: 'reference-only-not-live-verified',
      note:
        'These are starting points for human review, not a claim that the live upstream schema, routing intake, or competition rules were checked during packet generation.',
      hooklistRepository: 'https://github.com/Uniswap/hooklist',
      hooklistSchema: 'https://github.com/Uniswap/hooklist/blob/main/schema.json',
      hooklistIssueTemplate: 'https://github.com/Uniswap/hooklist/blob/main/.github/ISSUE_TEMPLATE/submit-hook.yml',
      routingIntake: 'https://share.hsforms.com/15fMHwt6NTzuKuQdxw6nHwws8pgg',
      competitionRules: null,
      liveCheckedAt: null,
      requiredBeforeExternalUse: [
        'Open each upstream URL at review time and record the live commit, schema version, or form revision where available.',
        'Replace or remove any reference that has moved before copying packet values into an external process.',
        'Populate competitionRules only from an official public rules page; Melted flagged a prize, but this packet does not verify contest terms.',
      ],
    },
    summary: { pass: true, passed: 26, failed: 0, fullSuiteIncluded: false },
  };

  const hooklistDraft = {
    schemaVersion: 1,
    generatedAt,
    submissionStatus: 'not-submitted',
    destination: 'human-reviewed-hooklist-intake-only',
    caveat: 'Local draft only: not a submission, audit, deployment proof, or approval.',
    liveUpstreamSchemaChecked: false,
    upstreamReviewReferences: structuredClone(evidence.upstreamReviewReferences),
    repository: 'relics-v4-starter',
    sourcePath: 'src/ExampleV4Hook.sol',
    hookSourceSha256,
    deploymentStatus: 'not-deployed-by-this-packet',
    hookAddress: null,
    chainId: null,
    permissions: { actualMask: '0x1440' },
    propertiesForHumanReview: {
      requiresCustomSwapData: false,
      vanillaSwapCompatibleFromLocalSource: true,
      returnsDelta: false,
      hookDataBehavior: 'ignored by the starter hook source; verify live router behavior before routing claims',
      upgradeable: 'requires deployed-bytecode/proxy-slot checks',
    },
  };

  const competitionDraft = {
    schemaVersion: 1,
    generatedAt,
    submissionStatus: 'not-submitted',
    destination: 'human-reviewed-competition-intake-only',
    caveat: 'Local draft only: not a competition submission, audit, deployment proof, or approval.',
    repository: 'relics-v4-starter',
    sourcePath: 'src/ExampleV4Hook.sol',
    hookSourceSha256,
    upstreamReviewReferences: structuredClone(evidence.upstreamReviewReferences),
    ruleSourceStatus: 'not-verified',
    eligibilityClaimed: false,
    rulesUrl: null,
    accessDate: null,
    allowedChains: null,
    deadline: null,
    judgingCriteria: null,
    submissionDestination: null,
    requiredArtifacts: null,
    licensingTerms: null,
    unauditedEducationalExamplesEligible: null,
    deploymentRequired: null,
    signingOrPaymentRequired: null,
    localEvidenceFiles: [
      'release-evidence.json',
      'hook-readiness.md',
      'hooklist-local-draft.json',
      'competition-local-draft.json',
      'routing-local-draft.json',
    ],
    requiredBeforeExternalUse: [
      'Verify live competition rules from official public sources: URL, access date, allowed chains, deadline, judging criteria, submission destination, required artifacts, licensing, and unaudited-example eligibility.',
      'Record whether deployment, signing, payment, or account submission is required; those actions need explicit human authorization and stay outside this autonomous packet generator.',
      'Keep competition review separate from Hooklist and routing review; none implies the others.',
      'Remove or qualify any field unsupported by live source, tests, or runtime evidence.',
    ],
  };

  const routingDraft = {
    schemaVersion: 1,
    generatedAt,
    submissionStatus: 'not-submitted',
    destination: 'human-reviewed-routing-intake-only',
    caveat: 'Local draft only: not a routing approval.',
    repository: 'relics-v4-starter',
    sourcePath: 'src/ExampleV4Hook.sol',
    hookSourceSha256,
    liveRoutingIntakeChecked: false,
    upstreamReviewReferences: structuredClone(evidence.upstreamReviewReferences),
    deploymentStatus: 'not-deployed-by-this-packet',
    hookAddress: null,
    chainId: null,
    routingFactsFromLocalSource: {
      customSwapDataRequired: false,
      vanillaSwapCompatibleFromLocalSource: true,
      hookDataBehavior: 'ignored by the starter hook source; no custom swap data dependency detected by hook:risk',
      swapAccess: 'none-in-hook-source; no router allowlist or sender identity dependency detected by hook:risk',
      returnDeltaHook: false,
      beforeSwapEnabled: false,
      afterSwapEnabled: true,
    },
    localEvidenceFiles: [
      'release-evidence.json',
      'hook-readiness.md',
      'hooklist-local-draft.json',
      'competition-local-draft.json',
      'routing-local-draft.json',
    ],
    requiredBeforeExternalUse: [
      'Re-check the current routing intake destination and questions from public sources.',
      'Attach deployment manifest, source verification, runtime code hash, and proxy/upgrade checks for the actual hook.',
      'Run live quote and swap-path tests for buy and sell routes on the intended chain.',
      'Document hookData behavior, access restrictions, partial-fill behavior, and fee bounds from live tests.',
      'Keep routing review separate from Hooklist/competition review; neither implies the other.',
    ],
  };

  const markdown = `# Hook readiness packet\n\nStatus: **not-submitted**\n\n> This packet is not an audit, deployment proof, Hooklist listing, routing approval, competition submission, or competition acceptance.\n\n## Local evidence files\n\n- \`release-evidence.json\`\n- \`hook-readiness.md\`\n- \`hooklist-local-draft.json\`\n- \`competition-local-draft.json\`\n- \`routing-local-draft.json\`\n\n## Upstream review references\n\n- Hooklist repository: https://github.com/Uniswap/hooklist\n- Routing intake: https://share.hsforms.com/15fMHwt6NTzuKuQdxw6nHwws8pgg\n\n## External review checklist\n\n- [ ] \`live-rules-source\` (required-before-external-use): Read the current public competition or Hooklist rules page and record URL plus access date.\n- [ ] \`eligibility-scope\` (required-before-external-use): Verify allowed chains, deadline, judging criteria, submission destination, licensing terms, and whether unaudited educational examples are eligible.\n- [ ] \`deployment-runtime-evidence\` (required-before-external-use): Populate deployed hook address, chain id, source verification, runtime code hash, proxy/upgrade checks, and receipts from live reads.\n- [ ] \`routing-evidence\` (required-before-external-use): Run exact-input and exact-output quote checks plus buy/sell route tests through the intended router path.\n- [ ] \`claims-review\` (required-before-external-use): Remove or qualify unsupported claims; local evidence is not an audit, listing, routing approval, competition submission, or acceptance.\n- [ ] \`human-authorization\` (required-before-external-use): Get explicit human authorization before any external submission, signing, deployment, or fund movement.\n\n## Command evidence\n`;

  return { evidence, hooklistDraft, competitionDraft, routingDraft, markdown };
}

function writePacket(name, mutate = () => {}) {
  const dir = join(tempRoot, name);
  const packet = basePacket();
  mutate(packet);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'release-evidence.json'), `${JSON.stringify(packet.evidence, null, 2)}\n`, { flag: 'wx' });
  writeFileSync(join(dir, 'hooklist-local-draft.json'), `${JSON.stringify(packet.hooklistDraft, null, 2)}\n`, { flag: 'wx' });
  writeFileSync(join(dir, 'competition-local-draft.json'), `${JSON.stringify(packet.competitionDraft, null, 2)}\n`, { flag: 'wx' });
  writeFileSync(join(dir, 'routing-local-draft.json'), `${JSON.stringify(packet.routingDraft, null, 2)}\n`, { flag: 'wx' });
  writeFileSync(join(dir, 'hook-readiness.md'), packet.markdown, { flag: 'wx' });
  return dir;
}

function runChecker(packetDir) {
  return spawnSync(process.execPath, [checker, '--packet-dir', packetDir], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

function expect(condition, message, details = '') {
  if (!condition) {
    console.error(`Hook readiness packet fixture check failed: ${message}`);
    if (details) console.error(details);
    process.exit(1);
  }
}

const fixtures = [
  {
    name: 'valid-local-packet-accepted',
    shouldPass: true,
    mustInclude: 'Hook readiness packet check passed',
  },
  {
    name: 'stale-git-head-rejected',
    mutate: (packet) => {
      packet.evidence.git.head = '0000000000000000000000000000000000000000';
    },
    shouldPass: false,
    mustInclude: 'Git HEAD must match the current checkout',
  },
  {
    name: 'stale-changed-files-rejected',
    mutate: (packet) => {
      packet.evidence.git.changedFiles = ['docs/stale-local-change.md'];
    },
    shouldPass: false,
    mustInclude: 'release evidence changedFiles must match the current checkout',
  },
  {
    name: 'stale-hook-source-hash-rejected',
    mutate: (packet) => {
      packet.evidence.hookSourceSha256 = '0'.repeat(64);
      packet.hooklistDraft.hookSourceSha256 = '0'.repeat(64);
    },
    shouldPass: false,
    mustInclude: 'hook source hash must match the current ExampleV4Hook.sol',
  },
  {
    name: 'wrong-origin-rejected',
    mutate: (packet) => {
      packet.evidence.git.origin = 'https://github.com/MeltedMindz/relicsv4.git';
    },
    shouldPass: false,
    mustInclude: 'release evidence origin must match the 0xAxiom/relicsv4 mirror',
  },
  {
    name: 'stale-hooklist-generated-at-rejected',
    mutate: (packet) => {
      packet.hooklistDraft.generatedAt = '2025-01-01T00:00:00.000Z';
    },
    shouldPass: false,
    mustInclude: 'hooklist draft generatedAt must match release evidence generatedAt',
  },
  {
    name: 'stale-competition-generated-at-rejected',
    mutate: (packet) => {
      packet.competitionDraft.generatedAt = '2025-01-01T00:00:00.000Z';
    },
    shouldPass: false,
    mustInclude: 'competition draft generatedAt must match release evidence generatedAt',
  },
  {
    name: 'stale-routing-generated-at-rejected',
    mutate: (packet) => {
      packet.routingDraft.generatedAt = '2025-01-01T00:00:00.000Z';
    },
    shouldPass: false,
    mustInclude: 'routing draft generatedAt must match release evidence generatedAt',
  },
  {
    name: 'hooklist-repository-drift-rejected',
    mutate: (packet) => {
      packet.hooklistDraft.repository = 'programmable';
    },
    shouldPass: false,
    mustInclude: 'hooklist draft repository must match release evidence repository',
  },
  {
    name: 'competition-repository-drift-rejected',
    mutate: (packet) => {
      packet.competitionDraft.repository = 'programmable';
    },
    shouldPass: false,
    mustInclude: 'competition draft repository must match release evidence repository',
  },
  {
    name: 'routing-repository-drift-rejected',
    mutate: (packet) => {
      packet.routingDraft.repository = 'programmable';
    },
    shouldPass: false,
    mustInclude: 'routing draft repository must match release evidence repository',
  },
  {
    name: 'missing-required-command-rejected',
    mutate: (packet) => {
      packet.evidence.commands = packet.evidence.commands.filter((command) => command.id !== 'public-export-manifest');
      packet.evidence.summary.passed = packet.evidence.commands.length;
    },
    shouldPass: false,
    mustInclude: 'release evidence must include required command id public-export-manifest',
  },
  {
    name: 'missing-secret-scan-command-rejected',
    mutate: (packet) => {
      packet.evidence.commands = packet.evidence.commands.filter((command) => command.id !== 'secret-scan');
      packet.evidence.summary.passed = packet.evidence.commands.length;
    },
    shouldPass: false,
    mustInclude: 'release evidence must include required command id secret-scan',
  },
  {
    name: 'summary-command-count-drift-rejected',
    mutate: (packet) => {
      packet.evidence.summary.passed += 1;
    },
    shouldPass: false,
    mustInclude: 'release evidence summary.passed must equal actual passing command count',
  },
  {
    name: 'summary-failed-count-drift-rejected',
    mutate: (packet) => {
      packet.evidence.summary.failed = 1;
    },
    shouldPass: false,
    mustInclude: 'release evidence summary.failed must equal actual failing command count',
  },
  {
    name: 'duplicate-command-id-rejected',
    mutate: (packet) => {
      packet.evidence.commands.push({ ...packet.evidence.commands[0], command: 'npm run public-claims' });
      packet.evidence.summary.passed = packet.evidence.commands.length;
    },
    shouldPass: false,
    mustInclude: 'release evidence command ids must be unique',
  },
  {
    name: 'missing-command-timestamps-rejected',
    mutate: (packet) => {
      delete packet.evidence.commands[0].startedAt;
      delete packet.evidence.commands[0].finishedAt;
    },
    shouldPass: false,
    mustInclude: 'every command must record ISO-8601 UTC startedAt and finishedAt timestamps',
  },
  {
    name: 'missing-command-output-fields-rejected',
    mutate: (packet) => {
      delete packet.evidence.commands[0].stdout;
      delete packet.evidence.commands[0].stderr;
    },
    shouldPass: false,
    mustInclude: 'every command must record stdout and stderr strings',
  },
  {
    name: 'inverted-command-timestamps-rejected',
    mutate: (packet) => {
      packet.evidence.commands[0].startedAt = '2026-01-01T00:00:10.000Z';
      packet.evidence.commands[0].finishedAt = '2026-01-01T00:00:09.000Z';
    },
    shouldPass: false,
    mustInclude: 'every command finishedAt timestamp must be greater than or equal to startedAt',
  },
  {
    name: 'full-suite-flag-without-forge-test-rejected',
    mutate: (packet) => {
      packet.evidence.summary.fullSuiteIncluded = true;
    },
    shouldPass: false,
    mustInclude: 'full-suite packets must include forge-test command evidence',
  },
  {
    name: 'missing-tool-version-rejected',
    mutate: (packet) => {
      delete packet.evidence.toolVersions.forge;
    },
    shouldPass: false,
    mustInclude: 'release evidence must record forge version command',
  },
  {
    name: 'missing-external-review-checklist-item-rejected',
    mutate: (packet) => {
      packet.evidence.externalReviewChecklist = packet.evidence.externalReviewChecklist.filter(
        (entry) => entry.id !== 'live-rules-source',
      );
      packet.markdown = packet.markdown.replace(/- \[ \] `live-rules-source`[^\n]+\n/, '');
    },
    shouldPass: false,
    mustInclude: 'external review checklist must include live-rules-source',
  },
  {
    name: 'external-review-checklist-status-drift-rejected',
    mutate: (packet) => {
      packet.evidence.externalReviewChecklist.find((entry) => entry.id === 'human-authorization').status = 'complete';
    },
    shouldPass: false,
    mustInclude: 'external review checklist human-authorization must remain required-before-external-use',
  },
  {
    name: 'return-delta-drift-rejected',
    mutate: (packet) => {
      packet.evidence.hookRisk.returnDeltaFlagsEnabled = ['beforeSwapReturnDelta'];
      packet.routingDraft.routingFactsFromLocalSource.returnDeltaHook = true;
    },
    shouldPass: false,
    mustInclude: 'return-delta flags must be empty',
  },
  {
    name: 'deployment-claim-rejected',
    mutate: (packet) => {
      packet.hooklistDraft.deploymentStatus = 'deployed';
      packet.hooklistDraft.hookAddress = '0x0000000000000000000000000000000000001440';
    },
    shouldPass: false,
    mustInclude: 'hooklist draft must not imply deployment',
  },
  {
    name: 'routing-hooklist-conflation-rejected',
    mutate: (packet) => {
      packet.routingDraft.destination = 'human-reviewed-hooklist-intake-only';
    },
    shouldPass: false,
    mustInclude: 'routing draft must stay separate from Hooklist/competition intake',
  },
  {
    name: 'routing-live-intake-claim-rejected',
    mutate: (packet) => {
      packet.routingDraft.liveRoutingIntakeChecked = true;
    },
    shouldPass: false,
    mustInclude: 'routing draft must require live routing intake re-check',
  },
  {
    name: 'missing-upstream-references-rejected',
    mutate: (packet) => {
      delete packet.evidence.upstreamReviewReferences;
    },
    shouldPass: false,
    mustInclude: 'release evidence upstream references must remain reference-only, not live-verified',
  },
  {
    name: 'hooklist-live-upstream-reference-claim-rejected',
    mutate: (packet) => {
      packet.hooklistDraft.upstreamReviewReferences.status = 'live-verified';
      packet.hooklistDraft.upstreamReviewReferences.liveCheckedAt = '2026-01-01T00:00:00.000Z';
    },
    shouldPass: false,
    mustInclude: 'hooklist draft upstream references must remain reference-only, not live-verified',
  },
  {
    name: 'routing-intake-url-drift-rejected',
    mutate: (packet) => {
      packet.routingDraft.upstreamReviewReferences.routingIntake = 'https://example.invalid/routing';
    },
    shouldPass: false,
    mustInclude: 'routing draft upstream references must include routingIntake=https://share.hsforms.com/15fMHwt6NTzuKuQdxw6nHwws8pgg',
  },
  {
    name: 'routing-stale-source-hash-rejected',
    mutate: (packet) => {
      packet.routingDraft.hookSourceSha256 = '0'.repeat(64);
    },
    shouldPass: false,
    mustInclude: 'routing draft hook source hash must match release evidence',
  },
  {
    name: 'routing-deployment-identifiers-rejected',
    mutate: (packet) => {
      packet.routingDraft.hookAddress = '0x0000000000000000000000000000000000001440';
      packet.routingDraft.chainId = 1;
    },
    shouldPass: false,
    mustInclude: 'routing draft must leave deployment identifiers null',
  },
  {
    name: 'routing-local-evidence-omission-rejected',
    mutate: (packet) => {
      packet.routingDraft.localEvidenceFiles = packet.routingDraft.localEvidenceFiles.filter(
        (file) => file !== 'routing-local-draft.json',
      );
    },
    shouldPass: false,
    mustInclude: 'routing draft local evidence files must include routing-local-draft.json',
  },
  {
    name: 'routing-custom-swap-data-drift-rejected',
    mutate: (packet) => {
      packet.routingDraft.routingFactsFromLocalSource.customSwapDataRequired = true;
    },
    shouldPass: false,
    mustInclude: 'routing draft must record no custom swap-data requirement from local source',
  },
  {
    name: 'routing-vanilla-swap-local-fact-omission-rejected',
    mutate: (packet) => {
      delete packet.routingDraft.routingFactsFromLocalSource.vanillaSwapCompatibleFromLocalSource;
    },
    shouldPass: false,
    mustInclude: 'routing draft must record vanilla-swap compatibility as a local-source fact before live routing review',
  },
  {
    name: 'hooklist-hookdata-behavior-omission-rejected',
    mutate: (packet) => {
      delete packet.hooklistDraft.propertiesForHumanReview.hookDataBehavior;
    },
    shouldPass: false,
    mustInclude: 'hooklist draft must describe hookData behavior from local source before routing review',
  },
  {
    name: 'markdown-local-evidence-omission-rejected',
    mutate: (packet) => {
      packet.markdown = packet.markdown.replace('- `routing-local-draft.json`\n', '');
    },
    shouldPass: false,
    mustInclude: 'markdown local evidence files must include routing-local-draft.json',
  },
  {
    name: 'routing-required-review-steps-omission-rejected',
    mutate: (packet) => {
      packet.routingDraft.requiredBeforeExternalUse = packet.routingDraft.requiredBeforeExternalUse.filter(
        (step) => !step.includes('live quote and swap-path tests'),
      );
    },
    shouldPass: false,
    mustInclude: 'routing draft required-before-external-use steps must mention live quote and swap-path tests',
  },
  {
    name: 'competition-eligibility-claim-rejected',
    mutate: (packet) => {
      packet.competitionDraft.ruleSourceStatus = 'verified';
      packet.competitionDraft.eligibilityClaimed = true;
      packet.competitionDraft.rulesUrl = 'https://example.invalid/rules';
    },
    shouldPass: false,
    mustInclude: 'competition rules intake must remain not-verified until live public rules are checked',
  },
  {
    name: 'competition-deadline-claim-rejected',
    mutate: (packet) => {
      packet.competitionDraft.deadline = '2026-12-31T23:59:59Z';
    },
    shouldPass: false,
    mustInclude: 'competition deadline must stay null until live public rules are checked',
  },
  {
    name: 'competition-required-review-steps-omission-rejected',
    mutate: (packet) => {
      packet.competitionDraft.requiredBeforeExternalUse = packet.competitionDraft.requiredBeforeExternalUse.filter(
        (step) => !step.includes('deployment, signing, payment, or account submission'),
      );
    },
    shouldPass: false,
    mustInclude: 'competition draft required-before-external-use steps must mention deployment, signing, payment, or account submission',
  },
  {
    name: 'generated-audit-claim-rejected',
    mutate: (packet) => {
      packet.markdown += '\nThis hook is audited by an external reviewer.\n';
    },
    shouldPass: false,
    mustInclude: 'generated readiness packet must not include unsafe public claim wording',
  },
  {
    name: 'generated-routing-approval-claim-rejected',
    mutate: (packet) => {
      packet.routingDraft.caveat = 'This hook is approved for routing.';
    },
    shouldPass: false,
    mustInclude: 'generated readiness packet must not include unsafe public claim wording',
  },
  {
    name: 'generated-safe-to-deploy-claim-rejected',
    mutate: (packet) => {
      packet.competitionDraft.caveat = 'These contracts are safe to deploy for the competition.';
    },
    shouldPass: false,
    mustInclude: 'generated readiness packet must not include unsafe public claim wording',
  },
  {
    name: 'generated-affiliation-claim-rejected',
    mutate: (packet) => {
      packet.hooklistDraft.caveat = 'This is an official Uniswap partner hook.';
    },
    shouldPass: false,
    mustInclude: 'generated readiness packet must not include unsafe public claim wording',
  },
];

try {
  const results = fixtures.map((fixture) => {
    const packetDir = writePacket(fixture.name, fixture.mutate);
    const result = runChecker(packetDir);
    const combined = `${result.stdout}\n${result.stderr}`;
    const passed = result.status === 0;
    expect(
      passed === fixture.shouldPass,
      `${fixture.name} expected ${fixture.shouldPass ? 'pass' : 'fail'} but exit was ${result.status}`,
      combined,
    );
    expect(combined.includes(fixture.mustInclude), `${fixture.name} output missing ${JSON.stringify(fixture.mustInclude)}`, combined);
    return { name: fixture.name, status: result.status, verdict: fixture.shouldPass ? 'accepted' : 'rejected' };
  });

  console.log('Hook readiness packet fixture checks passed');
  for (const result of results) console.log(`- ${result.name}: ${result.verdict} (exit ${result.status})`);
} finally {
  rmSync(tempRoot, { recursive: true, force: true });
}
