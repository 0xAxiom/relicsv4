#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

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
const includeFullSuite = args.includes('--full-suite');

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
const packet = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  repository: 'relics-v4-starter',
  hook: 'src/ExampleV4Hook.sol',
  submissionStatus: 'not-submitted',
  scope: 'local-readiness-evidence-only',
  caveat:
    'This packet is not an audit, deployment proof, Hooklist listing, routing approval, competition submission, or competition acceptance.',
  commands: results,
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

const markdown = `# Hook readiness packet\n\nGenerated: ${packet.generatedAt}\n\nStatus: **${packet.submissionStatus}**\n\nScope: ${packet.scope}\n\n> ${packet.caveat}\n\n## Summary\n\n- Overall pass: ${packet.summary.pass ? 'yes' : 'no'}\n- Commands passed: ${packet.summary.passed}\n- Commands failed: ${packet.summary.failed}\n- Full suite included: ${packet.summary.fullSuiteIncluded ? 'yes' : 'no'}\n\n## Command evidence\n\n${results
  .map(
    (result) =>
      `### ${result.id}\n\n- Command: \`${result.command}\`\n- Why: ${result.why}\n- Exit: ${result.status}${result.signal ? ` (${result.signal})` : ''}\n- Pass: ${result.pass ? 'yes' : 'no'}\n\n#### stdout${fence(result.stdout)}\n#### stderr${fence(result.stderr)}`,
  )
  .join('\n')}\n`;

mkdirSync(outputDir, { recursive: true });
writeFileSync(resolve(outputDir, 'release-evidence.json'), `${JSON.stringify(packet, null, 2)}\n`);
writeFileSync(resolve(outputDir, 'hook-readiness.md'), markdown);

console.log(`Wrote hook readiness packet to ${outputDir}`);
console.log(`Overall pass: ${packet.summary.pass ? 'yes' : 'no'} (${packet.summary.passed}/${results.length})`);

if (!packet.summary.pass) process.exit(1);
