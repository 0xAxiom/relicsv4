#!/usr/bin/env node
import { mkdtempSync, readFileSync, rmSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = mkdtempSync(join(tmpdir(), 'relics-hook-permission-docs-'));

function run(cwd) {
  return spawnSync(process.execPath, [resolve(cwd, 'scripts', 'check-hook-permission-docs.mjs')], {
    cwd,
    encoding: 'utf8',
  });
}

function expect(condition, message, details = '') {
  if (!condition) {
    console.error(`Hook permission docs fixture check failed: ${message}`);
    if (details) console.error(details);
    process.exit(1);
  }
}

function cloneRepo(name) {
  const target = join(tempDir, name);
  for (const path of ['src', 'docs', 'scripts', 'AGENTS.md', 'README.md']) {
    cpSync(resolve(repoRoot, path), join(target, path), { recursive: true });
  }
  return target;
}

function replaceOnce(path, from, to) {
  const content = readFileSync(path, 'utf8');
  expect(content.includes(from), `mutation anchor missing in ${path}: ${JSON.stringify(from)}`);
  writeFileSync(path, content.replace(from, to));
}

function replaceAll(path, from, to) {
  const content = readFileSync(path, 'utf8');
  expect(content.includes(from), `mutation anchor missing in ${path}: ${JSON.stringify(from)}`);
  writeFileSync(path, content.replaceAll(from, to));
}

try {
  const current = run(repoRoot);
  expect(current.status === 0, 'current docs should pass', `${current.stdout}\n${current.stderr}`);
  expect(current.stdout.includes('"actualMask": "0x1440"'), 'current output should report 0x1440', current.stdout);

  const staleMaskRepo = cloneRepo('stale-mask');
  replaceAll(join(staleMaskRepo, 'docs', '03-uniswap-v4-hooks.md'), '0x1440', '0x0000');
  const staleMask = run(staleMaskRepo);
  expect(staleMask.status !== 0, 'stale docs mask should fail', `${staleMask.stdout}\n${staleMask.stderr}`);
  expect(
    `${staleMask.stdout}\n${staleMask.stderr}`.includes('docs/03-uniswap-v4-hooks.md does not mention "0x1440"'),
    'stale docs mask failure should identify docs/03',
    `${staleMask.stdout}\n${staleMask.stderr}`,
  );

  const permissionDriftRepo = cloneRepo('permission-drift');
  replaceOnce(
    join(permissionDriftRepo, 'src', 'ExampleV4Hook.sol'),
    'beforeSwap: false,',
    'beforeSwap: true,',
  );
  const permissionDrift = run(permissionDriftRepo);
  expect(permissionDrift.status !== 0, 'source permission drift should fail docs sync', `${permissionDrift.stdout}\n${permissionDrift.stderr}`);
  expect(
    `${permissionDrift.stdout}\n${permissionDrift.stderr}`.includes('0x14c0'),
    'source permission drift failure should report changed mask',
    `${permissionDrift.stdout}\n${permissionDrift.stderr}`,
  );

  const returnDeltaRepo = cloneRepo('return-delta');
  replaceOnce(
    join(returnDeltaRepo, 'src', 'ExampleV4Hook.sol'),
    'beforeSwapReturnDelta: false,',
    'beforeSwapReturnDelta: true,',
  );
  const returnDelta = run(returnDeltaRepo);
  expect(returnDelta.status !== 0, 'return-delta source drift should fail docs sync', `${returnDelta.stdout}\n${returnDelta.stderr}`);
  expect(
    `${returnDelta.stdout}\n${returnDelta.stderr}`.includes('return-delta permission(s) enabled'),
    'return-delta failure should require security justification',
    `${returnDelta.stdout}\n${returnDelta.stderr}`,
  );

  console.log('Hook permission docs fixture checks passed');
  console.log('- current docs: accepted (exit 0)');
  console.log(`- stale docs mask: rejected (exit ${staleMask.status})`);
  console.log(`- source permission drift: rejected (exit ${permissionDrift.status})`);
  console.log(`- return-delta drift: rejected (exit ${returnDelta.status})`);
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
