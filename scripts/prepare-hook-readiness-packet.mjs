#!/usr/bin/env node
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

function readArg(name, fallback) {
  const exact = args.indexOf(name);
  if (exact !== -1) return args[exact + 1];
  const prefixed = args.find((arg) => arg.startsWith(`${name}=`));
  if (prefixed) return prefixed.slice(name.length + 1);
  return fallback;
}

const outputDir = resolve(repoRoot, readArg('--output', 'output/hook-readiness/latest'));
const tmpOutputDir = resolve(repoRoot, `output/hook-readiness/.tmp-${process.pid}-${Date.now()}`);
const includeFullSuite = args.includes('--full-suite');

function runReadOnly(command, commandArgs) {
  const result = spawnSync(command, commandArgs, {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 5 * 1024 * 1024,
  });
  return {
    command: [command, ...commandArgs].join(' '),
    status: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function trimLine(text) {
  return text.trim().split('\n').filter(Boolean).at(-1) ?? '';
}

function firstLine(text) {
  return text.trim().split('\n').filter(Boolean).at(0) ?? '';
}

const hookSourcePath = resolve(repoRoot, 'src/ExampleV4Hook.sol');
const hookSource = readFileSync(hookSourcePath, 'utf8');
const gitStatus = runReadOnly('git', ['status', '--short', '--branch']);
const gitHead = runReadOnly('git', ['rev-parse', 'HEAD']);
const gitRemote = runReadOnly('git', ['remote', 'get-url', 'origin']);
const gitDiffNameOnly = runReadOnly('git', ['diff', '--name-only']);
const gitDiffCachedNameOnly = runReadOnly('git', ['diff', '--cached', '--name-only']);
const gitLsUntracked = runReadOnly('git', ['ls-files', '--others', '--exclude-standard']);
const toolVersionCommands = [
  ['node', process.execPath, ['--version']],
  ['npm', 'npm', ['--version']],
  ['forge', 'forge', ['--version']],
  ['git', 'git', ['--version']],
];
const toolVersions = Object.fromEntries(
  toolVersionCommands.map(([id, command, commandArgs]) => {
    const result = runReadOnly(command, commandArgs);
    return [
      id,
      {
        command: [command, ...commandArgs].join(' '),
        status: result.status,
        version: firstLine(result.stdout || result.stderr),
      },
    ];
  }),
);

const commands = [
  {
    id: 'hook-risk',
    command: 'npm',
    args: ['run', 'hook:risk'],
    why: 'static permission/risk gate for the observation-only hook',
  },
  {
    id: 'hook-risk-fixtures',
    command: 'npm',
    args: ['run', 'hook:risk:fixtures'],
    why: 'fixture-backed proof that high-risk permission drift is rejected by the static gate',
  },
  {
    id: 'hook-gas-ceilings',
    command: 'npm',
    args: ['run', 'hook:gas-ceilings'],
    why: 'static guard that focused hook callback gas tests remain pinned to v4 security hard ceilings',
  },
  {
    id: 'hook-gas-ceilings-fixtures',
    command: 'npm',
    args: ['run', 'hook:gas-ceilings:fixtures'],
    why: 'fixture-backed proof that raised callback gas ceilings or missing gas tests are rejected',
  },
  {
    id: 'hook-permission-docs',
    command: 'npm',
    args: ['run', 'hook:permission-docs'],
    why: 'static guard that human-facing permission docs match the current hook mask and enabled callbacks',
  },
  {
    id: 'hook-permission-docs-fixtures',
    command: 'npm',
    args: ['run', 'hook:permission-docs:fixtures'],
    why: 'fixture-backed proof that stale permission docs, source permission drift, and return-delta drift are rejected',
  },
  {
    id: 'hook-marketstate-abi',
    command: 'npm',
    args: ['run', 'hook:marketstate-abi'],
    why: 'static guard that IExampleHook.MarketState and the web hook ABI tuple stay aligned by field order and type',
  },
  {
    id: 'hook-marketstate-abi-fixtures',
    command: 'npm',
    args: ['run', 'hook:marketstate-abi:fixtures'],
    why: 'fixture-backed proof that missing, reordered, mistyped, or unmirrored MarketState fields are rejected before web/readiness evidence can drift',
  },
  {
    id: 'hook-signal-manifest',
    command: 'npm',
    args: ['run', 'hook:signal-manifest'],
    why: 'static guard that the public hook signal manifest matches MarketState and config SignalMap without oracle/financial-use drift',
  },
  {
    id: 'hook-signal-manifest-fixtures',
    command: 'npm',
    args: ['run', 'hook:signal-manifest:fixtures'],
    why: 'fixture-backed proof that stale signal manifests, unsafe financial-use labels, and SignalMap drift are rejected',
  },
  {
    id: 'competition-rules',
    command: 'npm',
    args: ['run', 'competition:rules'],
    why: 'local guard that no competition prize/deadline/eligibility fact is claimed without a human-recorded live rules source',
  },
  {
    id: 'competition-rules-example',
    command: 'npm',
    args: ['run', 'competition:rules:example'],
    why: 'machine-validated blank intake template for recording future human-reviewed competition rules without prefilled claims',
  },
  {
    id: 'competition-rules-fixtures',
    command: 'npm',
    args: ['run', 'competition:rules:fixtures'],
    why: 'fixture-backed proof that unsourced competition facts and approval wording are rejected',
  },
  {
    id: 'hook-readiness-fixtures',
    command: 'npm',
    args: ['run', 'hook:readiness:fixtures'],
    why: 'fixture-backed proof that stale packets, deployment claims, return-delta drift, and routing conflation are rejected',
  },
  {
    id: 'hook-readiness-workflow',
    command: 'npm',
    args: ['run', 'hook:readiness:workflow'],
    why: 'static guard that the hook-readiness GitHub Actions workflow remains read-only and local-evidence-only',
  },
  {
    id: 'hook-readiness-workflow-fixtures',
    command: 'npm',
    args: ['run', 'hook:readiness:workflow:fixtures'],
    why: 'fixture-backed proof that the read-only CI workflow guard rejects deploy, secret, write, and submission drift',
  },
  {
    id: 'public-claims',
    command: 'npm',
    args: ['run', 'public-claims'],
    why: 'public README/docs wording guard against audit, endorsement, guarantee, routing approval, competition acceptance, and LP-burn claims',
  },
  {
    id: 'public-claims-fixtures',
    command: 'npm',
    args: ['run', 'public-claims:fixtures'],
    why: 'fixture-backed proof that unsafe public claims fail while explicit negated caveats pass',
  },
  {
    id: 'forge-build',
    command: 'forge',
    args: ['build'],
    why: 'compile contracts and v4 dependencies before packaging claims',
  },
  {
    id: 'hook-tests',
    command: 'forge',
    args: ['test', '--match-contract', 'ExampleV4HookTest'],
    why: 'focused callback, binding, permission, and signal-classification tests',
  },
  {
    id: 'hook-gas-report',
    command: 'forge',
    args: ['test', '--match-contract', 'ExampleV4HookTest', '--gas-report'],
    why: 'focused gas evidence for bounded v4 callbacks before any competition/readiness claim',
  },
  ...(includeFullSuite
    ? [
        {
          id: 'forge-test',
          command: 'forge',
          args: ['test'],
          why: 'full feasible Solidity suite requested by --full-suite',
        },
      ]
    : []),
  {
    id: 'docs-links',
    command: 'npm',
    args: ['run', 'docs:links'],
    why: 'offline README/docs internal-link and Markdown-anchor integrity',
  },
  {
    id: 'docs-links-fixtures',
    command: 'npm',
    args: ['run', 'docs:links:fixtures'],
    why: 'fixture-backed proof that missing files and stale Markdown anchors are rejected',
  },
  {
    id: 'public-export-manifest',
    command: 'npm',
    args: ['run', 'manifest:check'],
    why: 'clean-room public-export inventory freshness check before packaging Hooklist/routing/competition evidence',
  },
  {
    id: 'secret-scan',
    command: 'npm',
    args: ['run', 'secrets:scan'],
    why: 'clean-room guard that the local review packet is not generated on top of obvious private keys, env values, or production artifacts',
  },
  {
    id: 'diff-check',
    command: 'git',
    args: ['diff', '--check'],
    why: 'whitespace/error guard for the current worktree diff',
  },
];

function run(step) {
  const startedAt = new Date().toISOString();
  const result = spawnSync(step.command, step.args, {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 25 * 1024 * 1024,
  });
  const finishedAt = new Date().toISOString();
  return {
    id: step.id,
    command: [step.command, ...step.args].join(' '),
    why: step.why,
    startedAt,
    finishedAt,
    status: result.status ?? 1,
    signal: result.signal,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    pass: result.status === 0,
  };
}

const results = commands.map(run);
const hookRiskResult = results.find((result) => result.id === 'hook-risk');
let hookRisk = null;
try {
  hookRisk = JSON.parse(hookRiskResult?.stdout?.slice(hookRiskResult.stdout.indexOf('{')) ?? '');
} catch {
  hookRisk = null;
}

const changedFiles = [
  ...gitDiffNameOnly.stdout.trim().split('\n'),
  ...gitDiffCachedNameOnly.stdout.trim().split('\n'),
  ...gitLsUntracked.stdout.trim().split('\n'),
].filter(Boolean);
const localEvidenceFiles = [
  'release-evidence.json',
  'hook-readiness.md',
  'hooklist-local-draft.json',
  'competition-local-draft.json',
  'routing-local-draft.json',
];

const externalReviewChecklist = [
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
];

const upstreamReviewReferences = {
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
};

const packet = {
  schemaVersion: 2,
  generatedAt: new Date().toISOString(),
  repository: 'relics-v4-starter',
  hook: 'src/ExampleV4Hook.sol',
  hookSourceSha256: createHash('sha256').update(hookSource).digest('hex'),
  git: {
    head: trimLine(gitHead.stdout),
    origin: trimLine(gitRemote.stdout),
    status: gitStatus.stdout.trim(),
    changedFiles,
  },
  toolVersions,
  submissionStatus: 'not-submitted',
  scope: 'local-readiness-evidence-only',
  caveat:
    'This packet is not an audit, deployment proof, Hooklist listing, routing approval, competition submission, or competition acceptance.',
  commands: results,
  hookRisk,
  externalReviewChecklist,
  upstreamReviewReferences: structuredClone(upstreamReviewReferences),
  summary: {
    pass: results.every((result) => result.pass),
    passed: results.filter((result) => result.pass).length,
    failed: results.filter((result) => !result.pass).length,
    fullSuiteIncluded: includeFullSuite,
  },
};

const enabledPermissionNames = hookRisk?.enabledPermissions?.map((permission) => permission.name) ?? [];
const noReturnDeltaFlags = (hookRisk?.returnDeltaFlagsEnabled?.length ?? 1) === 0;
const reviewDraftCaveat =
  'Local draft only: this file is not a Hooklist entry, routing allowlist intake, competition submission, audit, deployment proof, or approval. Re-check live upstream schemas and rules before copying any value into an external process.';

const hooklistDraft = {
  schemaVersion: 1,
  generatedAt: packet.generatedAt,
  submissionStatus: 'not-submitted',
  destination: 'human-reviewed-hooklist-intake-only',
  caveat: reviewDraftCaveat,
  liveUpstreamSchemaChecked: false,
  upstreamReviewReferences: structuredClone(upstreamReviewReferences),
  repository: packet.repository,
  sourcePath: packet.hook,
  hookSourceSha256: packet.hookSourceSha256,
  deploymentStatus: 'not-deployed-by-this-packet',
  hookAddress: null,
  chainId: null,
  permissions: {
    expectedMask: hookRisk?.expectedMask ?? null,
    actualMask: hookRisk?.actualMask ?? null,
    enabled: enabledPermissionNames,
    noReturnDeltaFlags,
    permissionRiskScore: hookRisk?.permissionRiskScore ?? null,
  },
  sourceRisk: {
    score: hookRisk?.sourceRiskScore ?? null,
    band: hookRisk?.sourceRiskBand ?? null,
    notes: hookRisk?.sourceRiskNotes ?? [],
  },
  propertiesForHumanReview: {
    dynamicFee: false,
    requiresCustomSwapData: false,
    vanillaSwapCompatibleFromLocalSource: true,
    returnsDelta: false,
    swapAccess: 'none-in-hook-source; routers still need route testing before public claims',
    hookDataBehavior: 'ignored by the starter hook source; verify live router behavior before routing claims',
    upgradeable: 'not-assessed-from-runtime; requires deployed-bytecode/proxy-slot checks',
  },
  requiredBeforeExternalUse: [
    'Verify the current public Hooklist schema and issue template.',
    'Populate real deployed hook address, chain id, source verification, and runtime code evidence from receipts/RPC reads.',
    'Run exact-input and exact-output quote checks through the intended router path.',
    'Remove or qualify any field unsupported by live source, tests, or runtime evidence.',
    'Get explicit human authorization before submitting anything externally.',
  ],
};

const competitionDraft = {
  schemaVersion: 1,
  generatedAt: packet.generatedAt,
  submissionStatus: 'not-submitted',
  destination: 'human-reviewed-competition-intake-only',
  caveat: reviewDraftCaveat,
  repository: packet.repository,
  sourcePath: packet.hook,
  hookSourceSha256: packet.hookSourceSha256,
  upstreamReviewReferences: structuredClone(upstreamReviewReferences),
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
  note:
    'Melted flagged a $10,000 Uniswap v4 hook competition, but this local packet does not verify live competition rules or claim eligibility. Populate these fields only from current official public sources during human review.',
  localEvidenceFiles,
  requiredBeforeExternalUse: [
    'Verify live competition rules from official public sources: URL, access date, allowed chains, deadline, judging criteria, submission destination, required artifacts, licensing, and unaudited-example eligibility.',
    'Record whether deployment, signing, payment, or account submission is required; those actions need explicit human authorization and stay outside this autonomous packet generator.',
    'Keep competition review separate from Hooklist and routing review; none implies the others.',
    'Remove or qualify any field unsupported by live source, tests, or runtime evidence.',
  ],
};

const routingDraft = {
  schemaVersion: 1,
  generatedAt: packet.generatedAt,
  submissionStatus: 'not-submitted',
  destination: 'human-reviewed-routing-intake-only',
  caveat: reviewDraftCaveat,
  repository: packet.repository,
  sourcePath: packet.hook,
  hookSourceSha256: packet.hookSourceSha256,
  liveRoutingIntakeChecked: false,
  upstreamReviewReferences: structuredClone(upstreamReviewReferences),
  deploymentStatus: 'not-deployed-by-this-packet',
  hookAddress: null,
  chainId: null,
  routingFactsFromLocalSource: {
    customSwapDataRequired: false,
    vanillaSwapCompatibleFromLocalSource: true,
    hookDataBehavior: 'ignored by the starter hook source; no custom swap data dependency detected by hook:risk',
    swapAccess: 'none-in-hook-source; no router allowlist or sender identity dependency detected by hook:risk',
    returnDeltaHook: !noReturnDeltaFlags,
    beforeSwapEnabled: hookRisk ? enabledPermissionNames.includes('beforeSwap') : null,
    afterSwapEnabled: hookRisk ? enabledPermissionNames.includes('afterSwap') : null,
    expectedMask: hookRisk?.expectedMask ?? null,
    actualMask: hookRisk?.actualMask ?? null,
  },
  localEvidenceFiles,
  requiredBeforeExternalUse: [
    'Re-check the current routing intake destination and questions from public sources.',
    'Attach deployment manifest, source verification, runtime code hash, and proxy/upgrade checks for the actual hook.',
    'Run live quote and swap-path tests for buy and sell routes on the intended chain.',
    'Document hookData behavior, access restrictions, partial-fill behavior, and fee bounds from live tests.',
    'Keep routing review separate from Hooklist/competition review; neither implies the other.',
  ],
};

function fence(text) {
  const trimmed = text.trim();
  return trimmed.length > 0 ? `\n\`\`\`text\n${trimmed}\n\`\`\`\n` : '\n_(no output)_\n';
}

const changedFileLines = changedFiles.length > 0 ? changedFiles.map((file) => `- ${file}`).join('\n') : '- none';
const hookRiskLines = hookRisk
  ? [
      `- Expected mask: ${hookRisk.expectedMask}`,
      `- Actual mask: ${hookRisk.actualMask}`,
      `- Permission risk score: ${hookRisk.permissionRiskScore}`,
      `- Composite source risk score: ${hookRisk.sourceRiskScore?.total ?? 'n/a'} (${hookRisk.sourceRiskBand ?? 'n/a'})`,
      `- Return-delta flags enabled: ${hookRisk.returnDeltaFlagsEnabled.length > 0 ? hookRisk.returnDeltaFlagsEnabled.join(', ') : 'none'}`,
      `- Enabled permissions: ${hookRisk.enabledPermissions.map((permission) => permission.name).join(', ')}`,
    ].join('\n')
  : '- hook:risk JSON was unavailable; inspect command output below';
const externalReviewChecklistLines = externalReviewChecklist
  .map((entry) => `- [ ] \`${entry.id}\` (${entry.status}): ${entry.item}`)
  .join('\n');
const upstreamReviewReferenceLines = [
  `- Status: ${upstreamReviewReferences.status}`,
  `- Hooklist repository: ${upstreamReviewReferences.hooklistRepository}`,
  `- Hooklist schema: ${upstreamReviewReferences.hooklistSchema}`,
  `- Hooklist issue template: ${upstreamReviewReferences.hooklistIssueTemplate}`,
  `- Routing intake: ${upstreamReviewReferences.routingIntake}`,
  `- Competition rules: ${upstreamReviewReferences.competitionRules ?? 'not verified'}`,
  `- Live checked at: ${upstreamReviewReferences.liveCheckedAt ?? 'not checked'}`,
].join('\n');
const localEvidenceFileLines = localEvidenceFiles.map((file) => `- \`${file}\``).join('\n');

const markdown = `# Hook readiness packet\n\nGenerated: ${packet.generatedAt}\n\nStatus: **${packet.submissionStatus}**\n\nScope: ${packet.scope}\n\n> ${packet.caveat}\n\n## Repository snapshot\n\n- Git HEAD: \`${packet.git.head}\`\n- Origin: \`${packet.git.origin}\`\n- Hook source: \`${relative(repoRoot, hookSourcePath)}\`\n- Hook source SHA-256: \`${packet.hookSourceSha256}\`\n\n### Worktree status\n\n\`\`\`text\n${packet.git.status || '(clean)'}\n\`\`\`\n\n### Changed/untracked files at packet time\n\n${changedFileLines}\n\n## Hook risk summary\n\n${hookRiskLines}\n\n## Summary\n\n- Overall pass: ${packet.summary.pass ? 'yes' : 'no'}\n- Commands passed: ${packet.summary.passed}\n- Commands failed: ${packet.summary.failed}\n- Full suite included: ${packet.summary.fullSuiteIncluded ? 'yes' : 'no'}\n\n## Local evidence files\n\n${localEvidenceFileLines}\n\n## Upstream review references\n\n${upstreamReviewReferenceLines}\n\n> ${upstreamReviewReferences.note}\n\n## External review checklist\n\n${externalReviewChecklistLines}\n\n## Command evidence\n\n${results
  .map(
    (result) =>
      `### ${result.id}\n\n- Command: \`${result.command}\`\n- Why: ${result.why}\n- Exit: ${result.status}${result.signal ? ` (${result.signal})` : ''}\n- Pass: ${result.pass ? 'yes' : 'no'}\n\n#### stdout${fence(result.stdout)}\n#### stderr${fence(result.stderr)}`,
  )
  .join('\n')}\n`;

rmSync(tmpOutputDir, { recursive: true, force: true });
mkdirSync(tmpOutputDir, { recursive: true });
writeFileSync(resolve(tmpOutputDir, 'release-evidence.json'), `${JSON.stringify(packet, null, 2)}\n`);
writeFileSync(resolve(tmpOutputDir, 'hooklist-local-draft.json'), `${JSON.stringify(hooklistDraft, null, 2)}\n`);
writeFileSync(resolve(tmpOutputDir, 'competition-local-draft.json'), `${JSON.stringify(competitionDraft, null, 2)}\n`);
writeFileSync(resolve(tmpOutputDir, 'routing-local-draft.json'), `${JSON.stringify(routingDraft, null, 2)}\n`);
writeFileSync(resolve(tmpOutputDir, 'hook-readiness.md'), markdown);
rmSync(outputDir, { recursive: true, force: true });
mkdirSync(dirname(outputDir), { recursive: true });
renameSync(tmpOutputDir, outputDir);

console.log(`Wrote hook readiness packet to ${outputDir}`);
console.log(`Overall pass: ${packet.summary.pass ? 'yes' : 'no'} (${packet.summary.passed}/${results.length})`);

if (!packet.summary.pass) process.exit(1);
