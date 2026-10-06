#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const checker = resolve(repoRoot, 'scripts', 'check-hook-readiness-generator.mjs');
const generator = resolve(repoRoot, 'scripts', 'prepare-hook-readiness-packet.mjs');
const validGenerator = readFileSync(generator, 'utf8');
const tempRoot = mkdtempSync(join(tmpdir(), 'relics-hook-readiness-generator-'));

function writeGenerator(name, body) {
  const path = join(tempRoot, `${name}.mjs`);
  writeFileSync(path, body, { flag: 'wx' });
  return path;
}

function runChecker(generatorPath) {
  return spawnSync(process.execPath, [checker, '--generator-source', generatorPath], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

function expect(condition, message, details = '') {
  if (!condition) {
    console.error(`Hook readiness generator fixture check failed: ${message}`);
    if (details) console.error(details);
    process.exit(1);
  }
}

function removeBlockById(source, id, nextId) {
  const start = source.indexOf(`    id: '${id}'`);
  const next = source.indexOf(`    id: '${nextId}'`, start + 1);
  if (start === -1 || next === -1) throw new Error(`fixture could not locate command block ${id}`);
  const blockStart = source.lastIndexOf('  {', start);
  const blockEnd = source.lastIndexOf('  {', next);
  return source.slice(0, blockStart) + source.slice(blockEnd);
}

const fixtures = [
  {
    name: 'valid-generator-accepted',
    body: validGenerator,
    shouldPass: true,
    mustInclude: 'Hook readiness generator check passed',
  },
  {
    name: 'missing-secret-scan-command-rejected',
    body: removeBlockById(validGenerator, 'secret-scan', 'diff-check'),
    shouldPass: false,
    mustInclude: 'generator command evidence must include id secret-scan',
  },
  {
    name: 'missing-competition-rules-command-rejected',
    body: removeBlockById(validGenerator, 'competition-rules', 'competition-rules-example'),
    shouldPass: false,
    mustInclude: 'generator command evidence must include id competition-rules',
  },
  {
    name: 'missing-workflow-fixtures-command-rejected',
    body: removeBlockById(validGenerator, 'hook-readiness-workflow-fixtures', 'public-claims'),
    shouldPass: false,
    mustInclude: 'generator command evidence must include id hook-readiness-workflow-fixtures',
  },
  {
    name: 'missing-routing-draft-file-rejected',
    body: validGenerator.replaceAll("'routing-local-draft.json'", "'missing-routing-local-draft.json'"),
    shouldPass: false,
    mustInclude: 'generator local evidence list must include routing-local-draft.json',
  },
  {
    name: 'submitted-status-rejected',
    body: validGenerator.replaceAll("submissionStatus: 'not-submitted'", "submissionStatus: 'submitted'"),
    shouldPass: false,
    mustInclude: 'generator must include "submissionStatus: \'not-submitted\'"',
  },
  {
    name: 'live-competition-rules-reference-rejected',
    body: validGenerator.replace('competitionRules: null', "competitionRules: 'https://example.com/rules'"),
    shouldPass: false,
    mustInclude: 'generator must include "competitionRules: null"',
  },
  {
    name: 'missing-human-authorization-review-rejected',
    body: validGenerator.replace("    id: 'human-authorization',", "    id: 'human-review-optional',"),
    shouldPass: false,
    mustInclude: 'generator external review checklist must include human-authorization',
  },
  {
    name: 'broadcast-deploy-signal-rejected',
    body: `${validGenerator}\n// forbidden example: --broadcast\n`,
    shouldPass: false,
    mustInclude: 'generator must not include broadcast-deploy signal',
  },
  {
    name: 'network-fetch-signal-rejected',
    body: `${validGenerator}\nasync function submitPacket() { return fetch('https://example.invalid'); }\n`,
    shouldPass: false,
    mustInclude: 'generator must not include network-fetch signal',
  },
  {
    name: 'private-key-signal-rejected',
    body: `${validGenerator}\nconst DEPLOYER_PRIVATE_KEY = 'nope';\n`,
    shouldPass: false,
    mustInclude: 'generator must not include private-key signal',
  },
  {
    name: 'github-write-signal-rejected',
    body: `${validGenerator}\n// gh issue create --title hook --body packet\n`,
    shouldPass: false,
    mustInclude: 'generator must not include github-write signal',
  },
];

try {
  const results = fixtures.map((fixture) => {
    const path = writeGenerator(fixture.name, fixture.body);
    const result = runChecker(path);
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

  console.log('Hook readiness generator fixture checks passed');
  for (const result of results) console.log(`- ${result.name}: ${result.verdict} (exit ${result.status})`);
} finally {
  rmSync(tempRoot, { recursive: true, force: true });
}
