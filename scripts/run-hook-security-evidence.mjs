#!/usr/bin/env node

import { spawnSync } from 'node:child_process';

const steps = [
  ['npm', ['run', 'hook:risk']],
  ['npm', ['run', 'hook:risk:fixtures']],
  ['npm', ['run', 'hook:gas-ceilings']],
  ['npm', ['run', 'hook:gas-ceilings:fixtures']],
  ['npm', ['run', 'hook:permission-docs']],
  ['npm', ['run', 'hook:marketstate-abi']],
  ['npm', ['run', 'hook:signal-manifest']],
  ['npm', ['run', 'security:checklist']],
  ['npm', ['run', 'public-claims']],
  ['npm', ['run', 'docs:links']],
  ['npm', ['run', 'manifest:check']],
  ['forge', ['test', '--match-path', 'test/unit/ExampleV4Hook.t.sol']],
  ['forge', ['build', '--sizes']],
];

console.log('Hook security evidence runner (local-only; not an audit or deployment proof)');
console.log(`Steps: ${steps.length}`);

for (const [command, args] of steps) {
  const label = `${command} ${args.join(' ')}`;
  console.log(`\n==> ${label}`);
  const result = spawnSync(command, args, { stdio: 'inherit', shell: false });
  if (result.error) {
    console.error(`Failed to start ${label}: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`Hook security evidence stopped after failed step: ${label}`);
    process.exit(result.status ?? 1);
  }
}

console.log('\nHook security evidence passed: all local gates completed.');
console.log('This receipt does not establish an audit, deployment, routing approval, or competition acceptance.');
