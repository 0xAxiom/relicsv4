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

const hookSourcePath = resolve(repoRoot, 'src/ExampleV4Hook.sol');
const hookSource = readFileSync(hookSourcePath, 'utf8');
const gitStatus = runReadOnly('git', ['status', '--short', '--branch']);
const gitHead = runReadOnly('git', ['rev-parse', 'HEAD']);
const gitRemote = runReadOnly('git', ['remote', 'get-url', 'origin']);
const gitDiffNameOnly = runReadOnly('git', ['diff', '--name-only']);
const gitDiffCachedNameOnly = runReadOnly('git', ['diff', '--cached', '--name-only']);
const gitLsUntracked = runReadOnly('git', ['ls-files', '--others', '--exclude-standard']);

const commands = [
  {
    id: 'hook-risk',
    command: 'npm',
    args: ['run', 'hook:risk'],
    why: 'static permission/risk gate for the observation-only hook',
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
    command: 'node',
    args: ['scripts/check-links.mjs'],
    why: 'offline README/docs internal-link integrity',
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
  submissionStatus: 'not-submitted',
  scope: 'local-readiness-evidence-only',
  caveat:
    'This packet is not an audit, deployment proof, Hooklist listing, routing approval, competition submission, or competition acceptance.',
  commands: results,
  hookRisk,
  summary: {
    pass: results.every((result) => result.pass),
    passed: results.filter((result) => result.pass).length,
    failed: results.filter((result) => !result.pass).length,
    fullSuiteIncluded: includeFullSuite,
  },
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
      `- Return-delta flags enabled: ${hookRisk.returnDeltaFlagsEnabled.length > 0 ? hookRisk.returnDeltaFlagsEnabled.join(', ') : 'none'}`,
      `- Enabled permissions: ${hookRisk.enabledPermissions.map((permission) => permission.name).join(', ')}`,
    ].join('\n')
  : '- hook:risk JSON was unavailable; inspect command output below';

const markdown = `# Hook readiness packet\n\nGenerated: ${packet.generatedAt}\n\nStatus: **${packet.submissionStatus}**\n\nScope: ${packet.scope}\n\n> ${packet.caveat}\n\n## Repository snapshot\n\n- Git HEAD: \`${packet.git.head}\`\n- Origin: \`${packet.git.origin}\`\n- Hook source: \`${relative(repoRoot, hookSourcePath)}\`\n- Hook source SHA-256: \`${packet.hookSourceSha256}\`\n\n### Worktree status\n\n\`\`\`text\n${packet.git.status || '(clean)'}\n\`\`\`\n\n### Changed/untracked files at packet time\n\n${changedFileLines}\n\n## Hook risk summary\n\n${hookRiskLines}\n\n## Summary\n\n- Overall pass: ${packet.summary.pass ? 'yes' : 'no'}\n- Commands passed: ${packet.summary.passed}\n- Commands failed: ${packet.summary.failed}\n- Full suite included: ${packet.summary.fullSuiteIncluded ? 'yes' : 'no'}\n\n## Command evidence\n\n${results
  .map(
    (result) =>
      `### ${result.id}\n\n- Command: \`${result.command}\`\n- Why: ${result.why}\n- Exit: ${result.status}${result.signal ? ` (${result.signal})` : ''}\n- Pass: ${result.pass ? 'yes' : 'no'}\n\n#### stdout${fence(result.stdout)}\n#### stderr${fence(result.stderr)}`,
  )
  .join('\n')}\n`;

rmSync(tmpOutputDir, { recursive: true, force: true });
mkdirSync(tmpOutputDir, { recursive: true });
writeFileSync(resolve(tmpOutputDir, 'release-evidence.json'), `${JSON.stringify(packet, null, 2)}\n`);
writeFileSync(resolve(tmpOutputDir, 'hook-readiness.md'), markdown);
rmSync(outputDir, { recursive: true, force: true });
mkdirSync(dirname(outputDir), { recursive: true });
renameSync(tmpOutputDir, outputDir);

console.log(`Wrote hook readiness packet to ${outputDir}`);
console.log(`Overall pass: ${packet.summary.pass ? 'yes' : 'no'} (${packet.summary.passed}/${results.length})`);

if (!packet.summary.pass) process.exit(1);
