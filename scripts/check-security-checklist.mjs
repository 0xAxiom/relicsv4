#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

function readArg(name, fallback) {
  const exact = args.indexOf(name);
  if (exact !== -1) return args[exact + 1];
  const prefixed = args.find((arg) => arg.startsWith(`${name}=`));
  if (prefixed) return prefixed.slice(name.length + 1);
  return fallback;
}

const securityPath = resolve(repoRoot, readArg('--security-source', 'SECURITY.md'));
if (!existsSync(securityPath)) throw new Error(`missing SECURITY.md source: ${securityPath}`);

const source = readFileSync(securityPath, 'utf8');
const lines = source.split('\n');
const headingIndex = lines.findIndex((line) => /^##\s+Audit checklist for forks\s*$/.test(line));
if (headingIndex === -1) throw new Error('Could not locate "## Audit checklist for forks" in SECURITY.md');
const nextHeadingIndex = lines.findIndex((line, index) => index > headingIndex && /^##\s+/.test(line));
const sectionLines = lines.slice(headingIndex + 1, nextHeadingIndex === -1 ? lines.length : nextHeadingIndex);
const bullets = sectionLines
  .map((line, index) => ({ text: line.trim(), line: headingIndex + 2 + index }))
  .filter(({ text }) => text.startsWith('- '));

const requiredChecklistItems = [
  {
    id: 'hook-address-flags-create2',
    patterns: [/hook address flag bits/i, /CREATE2 mining/i],
  },
  {
    id: 'no-hardcoded-addresses',
    patterns: [/no non-zero production address is hardcoded/i, /constructor\/configuration inputs/i],
  },
  {
    id: 'poolmanager-caller-verification',
    patterns: [/PoolManager caller verification|PoolManager-gated|msg\.sender\s*==\s*address\(poolManager\)/i],
  },
  {
    id: 'canonical-poolkey-hooks-field',
    patterns: [/canonical [`']?PoolKey[`']? validation/i, /hooks field|hooks\s*==\s*address\(this\)/i],
  },
  {
    id: 'return-delta-noop-disabled',
    patterns: [/return-delta|return delta|NoOp/i, /disabled|false|off/i],
  },
  {
    id: 'swap-sign-conventions',
    patterns: [/swap amount sign conventions/i, /currency orderings/i],
  },
  {
    id: 'bounded-loops',
    patterns: [/unbounded loops/i, /hook|renderer/i],
  },
  {
    id: 'external-call-reentrancy-review',
    patterns: [/external call/i, /reentrancy/i, /return values/i],
  },
  {
    id: 'market-state-not-oracle',
    patterns: [/market state|ticks|volumes|drawdown|volatility/i, /never|not/i, /oracle|payouts|mint access|financial/i],
  },
  {
    id: 'gas-profile-callbacks',
    patterns: [/gas profil/i, /afterSwap|callback|hook/i],
  },
  {
    id: 'fuzz-invariant-fork',
    patterns: [/fuzz/i, /invariant/i, /fork/i],
  },
  {
    id: 'holder-count-accounting',
    patterns: [/holder-count accounting|activeHolderCount/i, /ERC-20 transfer/i],
  },
  {
    id: 'tokenuri-representative-states',
    patterns: [/tokenURI/i, /representative token ids/i, /market states/i],
  },
  {
    id: 'locker-fee-asset-donations',
    patterns: [/locker/i, /fee asset/i, /donations/i],
  },
  {
    id: 'exact-v4-periphery-version',
    patterns: [/v4 behavior/i, /exact periphery version/i, /fork/i],
  },
  {
    id: 'public-claims-secret-scan',
    patterns: [/secret scan|public claims/i, /commit|publish|public/i],
  },
];

const errors = [];
function expect(condition, message) {
  if (!condition) errors.push(message);
}

expect(bullets.length >= requiredChecklistItems.length, `audit checklist must include at least ${requiredChecklistItems.length} bullet items; found ${bullets.length}`);

const matchedItems = [];
for (const item of requiredChecklistItems) {
  const match = bullets.find(({ text }) => item.patterns.every((pattern) => pattern.test(text)));
  if (match) matchedItems.push({ id: item.id, line: match.line });
  expect(Boolean(match), `audit checklist missing required v4 security item: ${item.id}`);
}

const unsafeChecklistPatterns = [
  { id: 'safe-to-deploy', pattern: /\bsafe\s+to\s+(?:deploy|launch|trade|use|route|submit)\b/i },
  { id: 'audit-claim', pattern: /\b(?:audited|externally audited|audit approved)\b/i, allowed: /\b(?:not|never|no|without|unaudited)\b/i },
  { id: 'approval-claim', pattern: /\b(?:approved|accepted|allowlisted|listed)\b/i, allowed: /\b(?:not|never|no|without|unsupported|does not|do not)\b/i },
  { id: 'guarantee-claim', pattern: /\bguarantee(?:d|s)?\b/i, allowed: /\b(?:not|never|no|without)\b/i },
];

for (const { text, line } of bullets) {
  for (const rule of unsafeChecklistPatterns) {
    if (rule.pattern.test(text) && !rule.allowed?.test(text)) {
      errors.push(`audit checklist line ${line} contains unsafe ${rule.id} wording: ${text}`);
    }
  }
}

const output = {
  status: errors.length === 0 ? 'pass' : 'fail',
  securityFile: securityPath,
  checklistBulletCount: bullets.length,
  matchedItems,
};
console.log(JSON.stringify(output, null, 2));

if (errors.length > 0) {
  console.error(`\nSecurity checklist check failed:\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
