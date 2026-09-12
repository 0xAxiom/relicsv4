#!/usr/bin/env node
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const checker = resolve(repoRoot, 'scripts/check-links.mjs');

function makeRoot() {
  const root = mkdtempSync(join(tmpdir(), 'relicsv4-link-fixture-'));
  mkdirSync(join(root, 'docs'), { recursive: true });
  writeFileSync(
    join(root, 'README.md'),
    [
      '# Fixture README',
      '',
      'See [guide](docs/guide.md#guide-heading) and [local](#fixture-readme).',
      'External [link](https://example.com/not-checked) is skipped.',
    ].join('\n'),
  );
  writeFileSync(join(root, 'SECURITY.md'), '# Security\n\nBack to [README](README.md#fixture-readme).\n');
  writeFileSync(join(root, 'CONTRIBUTING.md'), '# Contributing\n\nSee [Security](SECURITY.md#security).\n');
  writeFileSync(
    join(root, 'docs/guide.md'),
    ['# Guide heading', '', 'Return to [README](../README.md#fixture-readme).'].join('\n'),
  );
  return root;
}

function run(root) {
  return spawnSync(process.execPath, [checker, '--root', root], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

function expect(condition, message, result) {
  if (condition) return;
  console.error(message);
  if (result) {
    console.error(result.stdout);
    console.error(result.stderr);
  }
  process.exit(1);
}

const cases = [
  {
    name: 'valid markdown files and anchors pass',
    mutate(root) {
      return root;
    },
    shouldPass: true,
    reason: 'Internal Markdown link check passed',
  },
  {
    name: 'missing relative file fails',
    mutate(root) {
      writeFileSync(join(root, 'README.md'), '# Fixture README\n\n[missing](docs/missing.md)\n');
      return root;
    },
    shouldPass: false,
    reason: 'target file does not exist',
  },
  {
    name: 'missing markdown anchor fails',
    mutate(root) {
      writeFileSync(join(root, 'README.md'), '# Fixture README\n\n[bad anchor](docs/guide.md#not-here)\n');
      return root;
    },
    shouldPass: false,
    reason: 'anchor #not-here not found',
  },
];

for (const testCase of cases) {
  const root = testCase.mutate(makeRoot());
  try {
    const result = run(root);
    expect(
      testCase.shouldPass ? result.status === 0 : result.status !== 0,
      `${testCase.name}: unexpected exit status ${result.status}`,
      result,
    );
    const combined = `${result.stdout}\n${result.stderr}`;
    expect(
      combined.includes(testCase.reason),
      `${testCase.name}: expected output to include ${JSON.stringify(testCase.reason)}`,
      result,
    );
    console.log(`Fixture passed: ${testCase.name}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

console.log(`Link checker fixtures passed: ${cases.length} case(s).`);
