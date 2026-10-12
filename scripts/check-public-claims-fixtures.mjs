#!/usr/bin/env node
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const checker = resolve(repoRoot, 'scripts/check-public-claims.mjs');
const tempDir = mkdtempSync(join(tmpdir(), 'relics-public-claims-'));

function run(root) {
  return spawnSync(process.execPath, [checker, '--root', root], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

function expect(condition, message, details = '') {
  if (!condition) {
    console.error(`Public claims fixture check failed: ${message}`);
    if (details) console.error(details);
    rmSync(tempDir, { recursive: true, force: true });
    process.exit(1);
  }
}

try {
  const validRoot = join(tempDir, 'valid');
  mkdirSync(join(validRoot, 'docs'), { recursive: true });
  writeFileSync(
    join(validRoot, 'README.md'),
    [
      '# Valid',
      '',
      'This template is unaudited and not production-ready.',
      'It is not affiliated with or endorsed by Uniswap.',
      'It is not an official Uniswap project or partnership.',
      'Never call locked LP burned.',
      'Do not claim the hook is safe to deploy without independent review.',
      'Local evidence is not approval, listing, routing allowlisting, or competition acceptance.',
      '',
    ].join('\n'),
  );
  writeFileSync(join(validRoot, 'docs', 'guide.md'), 'No guarantee is made by this educational example.\n');

  const valid = run(validRoot);
  expect(valid.status === 0, 'valid negated caveats should pass', `${valid.stdout}\n${valid.stderr}`);

  const cases = [
    ['lp-burned', 'LP burned forever.'],
    ['audited-claim', 'This hook is audited.'],
    ['production-ready-claim', 'This hook is production ready.'],
    ['guarantee-claim', 'This route guarantees execution.'],
    ['safe-to-deploy-claim', 'This hook is safe to deploy.'],
    ['endorsement-claim', 'This is endorsed by Uniswap.'],
    ['affiliation-claim', 'This is an official Uniswap partner hook.'],
    ['approval-claim', 'This hook is approved for routing.'],
  ];

  for (const [id, text] of cases) {
    const root = join(tempDir, id);
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'README.md'), `# Bad\n\n${text}\n`);
    const result = run(root);
    expect(result.status !== 0, `${id} fixture should fail`, `${result.stdout}\n${result.stderr}`);
    expect(result.stderr.includes(`[${id}]`), `${id} fixture should report its rule id`, result.stderr);
  }

  console.log('Public claims fixture checks passed');
  console.log(`- valid caveats pass`);
  for (const [id] of cases) console.log(`- ${id} unsafe claim rejected`);
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
