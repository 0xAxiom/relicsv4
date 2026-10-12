#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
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

const scanRoot = resolve(repoRoot, readArg('--root', '.'));
const explicitFiles = args
  .filter((arg) => arg.startsWith('--file='))
  .map((arg) => resolve(scanRoot, arg.slice('--file='.length)));

function collectMarkdownFiles() {
  if (explicitFiles.length > 0) return explicitFiles;
  const roots = ['README.md', 'CONTRIBUTING.md', 'SECURITY.md']
    .map((file) => resolve(scanRoot, file))
    .filter((file) => existsSync(file));
  const docsDir = resolve(scanRoot, 'docs');
  if (existsSync(docsDir)) {
    for (const file of readdirSync(docsDir)) {
      if (file.endsWith('.md')) roots.push(resolve(docsDir, file));
    }
  }
  return roots;
}

const rules = [
  {
    id: 'lp-burned',
    pattern: /\b(?:LP|liquidity)\s+burn(?:ed|t|s|ing)?\b/i,
    why: 'Locked v4 LP principal must not be described as burned.',
    allowed: /\b(?:never|avoid|remove|unsupported|unsafe|overstate|language|wording)\b[^\n]{0,120}\b(?:LP|liquidity)[^\n]{0,40}\bburn|\b(?:LP|liquidity)[^\n]{0,40}\bburn[^\n]{0,120}\b(?:never|avoid|remove|unsupported|unsafe|overstate|language|wording|say)\b/i,
  },
  {
    id: 'audited-claim',
    pattern: /\b(?:audited|audit(?:ed)?\s+by|externally\s+audited)\b/i,
    why: 'This educational starter has no audit claim.',
    allowed: /\b(?:not|never|no|without|unaudited|un-audited|not\s+externally|avoid|remove|unsupported|unsafe|overstate|claim|claims|wording)\b[^\n]{0,120}\b(?:audited|audit|auditor)|\baudit(?:or|s|ed)?\b[^\n]{0,120}\b(?:not|never|no|without|unaudited|un-audited|avoid|remove|unsupported|unsafe|overstate|claim|claims|wording)|\?/i,
  },
  {
    id: 'production-ready-claim',
    pattern: /\bproduction[-\s]?ready\b/i,
    why: 'Do not imply production readiness from local tests or template code.',
    allowed: /\b(?:not|never|no|unsupported|avoid|without|remove|unsafe|overstate|claim|claims|wording)\b[^\n]{0,120}\bproduction[-\s]?ready\b|\bproduction[-\s]?ready\b[^\n]{0,120}\b(?:not|never|no|unsupported|avoid|without|remove|unsafe|overstate|claim|claims|wording)|\?|^\s*or\s+["`']production[-\s]?ready["`']/i,
  },
  {
    id: 'guarantee-claim',
    pattern: /\bguarantee(?:d|s)?\b/i,
    why: 'Avoid guarantees about safety, routing, economics, or acceptance.',
    allowed: /\b(?:not|never|no|without|avoid|remove|unsupported|unsafe|overstate|claim|claims|wording)\b[^\n]{0,120}\bguarantee(?:d|s)?\b|\bguarantee(?:d|s)?\b[^\n]{0,120}\b(?:not|never|no|without|avoid|remove|unsupported|unsafe|overstate|claim|claims|wording)\b/i,
  },
  {
    id: 'safe-to-deploy-claim',
    pattern: /\b(?:(?:safe|secure)\s+(?:to\s+)?(?:deploy|trade|use|launch|route|swap|submit)|(?:deployment|trading|routing|swap|hook|contracts?)\s+(?:is|are)\s+(?:safe|secure))\b/i,
    why: 'Do not imply local evidence makes the hook or launch safe to deploy, trade, route, submit, or use.',
    allowed: /\b(?:not|never|no|without|avoid|remove|unsupported|unsafe|overstate|claim|claims|wording|independent\s+review)\b[^\n]{0,120}\b(?:(?:safe|secure)\s+(?:to\s+)?(?:deploy|trade|use|launch|route|swap|submit)|(?:deployment|trading|routing|swap|hook|contracts?)\s+(?:is|are)\s+(?:safe|secure))|\b(?:(?:safe|secure)\s+(?:to\s+)?(?:deploy|trade|use|launch|route|swap|submit)|(?:deployment|trading|routing|swap|hook|contracts?)\s+(?:is|are)\s+(?:safe|secure))\b[^\n]{0,120}\b(?:not|never|no|without|avoid|remove|unsupported|unsafe|overstate|claim|claims|wording|independent\s+review)\b/i,
  },
  {
    id: 'endorsement-claim',
    pattern: /\b(?:endorsed\s+by|endorsed|endorsement)\b/i,
    why: 'Do not claim endorsement or affiliation.',
    allowed: /\b(?:not|never|no|without|unsupported|affiliated\s+with\s+or|avoid|remove|unsafe|overstate|claim|claims|wording)\b[^\n]{0,120}\b(?:endorsed|endorsement)|\b(?:endorsed|endorsement)\b[^\n]{0,120}\b(?:not|never|no|without|unsupported|avoid|remove|unsafe|overstate|claim|claims|wording)\b/i,
  },
  {
    id: 'affiliation-claim',
    pattern: /\b(?:(?:official\s+(?:Uniswap|OpenZeppelin|OpenSea|auditor|production\s+collection)\s+(?:project|partner|partnership|hook|starter|template|repo|repository|collection))|(?:(?:partner(?:ed)?|partnership|affiliated|affiliation)\b[^\n]{0,80}\b(?:Uniswap|OpenZeppelin|OpenSea|auditor|production\s+collection))|(?:(?:Uniswap|OpenZeppelin|OpenSea|auditor|production\s+collection)\b[^\n]{0,80}\b(?:partner(?:ed)?|partnership|affiliated|affiliation)))\b/i,
    why: 'Do not imply an official relationship, partnership, or affiliation with third parties.',
    allowed: /\b(?:not|never|no|without|unsupported|unaffiliated|not\s+affiliated|not\s+official|avoid|remove|unsafe|overstate|claim|claims|wording)\b[^\n]{0,160}\b(?:official|partner(?:ed)?|partnership|affiliated|affiliation|Uniswap|OpenZeppelin|OpenSea|auditor|production\s+collection)|\b(?:official|partner(?:ed)?|partnership|affiliated|affiliation|Uniswap|OpenZeppelin|OpenSea|auditor|production\s+collection)\b[^\n]{0,160}\b(?:not|never|no|without|unsupported|unaffiliated|not\s+affiliated|not\s+official|avoid|remove|unsafe|overstate|claim|claims|wording)\b|\?/i,
  },
  {
    id: 'approval-claim',
    pattern: /\b(?:approved|accepted|allowlisted|listed)\b/i,
    why: 'Local evidence is not Hooklist listing, routing approval, competition acceptance, or allowlisting.',
    allowed: /\b(?:not|never|no|without|unsupported|does\s+not|do\s+not|before\s+claiming|proof\s+of|avoid|remove|separate\s+from|human\s+review)\b[^\n]{0,120}\b(?:approved|accepted|allowlisted|listed|listing|approval|acceptance|allowlisting)|\b(?:approved|accepted|allowlisted|listed|listing|approval|acceptance|allowlisting)\b[^\n]{0,120}\b(?:not|never|no|without|unsupported|does\s+not|do\s+not|before\s+claiming|proof\s+of|avoid|remove|separate\s+from|human\s+review)\b/i,
  },
];

const findings = [];
for (const file of collectMarkdownFiles()) {
  if (!existsSync(file)) {
    findings.push({ file, line: 0, rule: 'missing-file', text: '', why: 'Explicit scan file does not exist.' });
    continue;
  }
  const relativePath = file.startsWith(scanRoot) ? file.slice(scanRoot.length + 1) : file;
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, index) => {
    for (const rule of rules) {
      if (rule.pattern.test(line) && !rule.allowed.test(line)) {
        findings.push({ file: relativePath, line: index + 1, rule: rule.id, text: line.trim(), why: rule.why });
      }
    }
  });
}

if (findings.length > 0) {
  console.error('Public claims check failed:');
  for (const finding of findings) {
    console.error(`- ${finding.file}:${finding.line} [${finding.rule}] ${finding.why}`);
    if (finding.text) console.error(`  ${finding.text}`);
  }
  process.exit(1);
}

console.log(`Public claims check passed: ${collectMarkdownFiles().length} Markdown file(s) scanned; ${rules.length} unsafe-claim rule(s) enforced.`);
