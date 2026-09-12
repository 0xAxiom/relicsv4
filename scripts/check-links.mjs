#!/usr/bin/env node
// Offline internal Markdown link checker: verifies that relative links in README.md,
// CONTRIBUTING.md, SECURITY.md, and docs/*.md point at files that exist. For Markdown
// files it also verifies same-file and cross-file anchors. No network access, no secrets.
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

function relativeToRoot(path) {
  return path.startsWith(scanRoot) ? path.slice(scanRoot.length + 1) : path;
}

function githubHeadingSlug(headingText) {
  return headingText
    .trim()
    .replace(/^#+\s*/, '')
    .replace(/`([^`]*)`/g, '$1')
    .toLowerCase()
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, 'and')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

const anchorCache = new Map();
function markdownAnchors(file) {
  if (anchorCache.has(file)) return anchorCache.get(file);
  const anchors = new Set();
  const seen = new Map();
  const lines = readFileSync(file, 'utf8').split('\n');
  for (const line of lines) {
    const match = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (!match) continue;
    const base = githubHeadingSlug(match[2]);
    if (!base) continue;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }
  anchorCache.set(file, anchors);
  return anchors;
}

function decodeAnchor(fragment) {
  try {
    return decodeURIComponent(fragment).toLowerCase();
  } catch {
    return fragment.toLowerCase();
  }
}

const linkRe = /(!?)\[[^\]]+\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const findings = [];
let checkedFiles = 0;
let checkedAnchors = 0;
let checkedLinks = 0;

for (const file of collectMarkdownFiles()) {
  if (!existsSync(file)) {
    findings.push(`${relativeToRoot(file)}: explicit Markdown file does not exist`);
    continue;
  }
  const text = readFileSync(file, 'utf8');
  let match;
  while ((match = linkRe.exec(text)) !== null) {
    const rawTarget = match[2].trim();
    if (!rawTarget) continue;
    if (/^(https?:|mailto:|data:)/i.test(rawTarget)) continue;

    const [pathPartRaw, fragmentRaw] = rawTarget.split('#');
    const pathPart = pathPartRaw.split('?')[0];
    const targetFile = pathPart ? resolve(dirname(file), pathPart) : file;

    if (pathPart) {
      checkedFiles++;
      if (!existsSync(targetFile)) {
        findings.push(`${relativeToRoot(file)} -> ${rawTarget}: target file does not exist`);
        continue;
      }
    }

    if (fragmentRaw !== undefined && fragmentRaw !== '') {
      checkedAnchors++;
      const anchor = decodeAnchor(fragmentRaw);
      const isMarkdown = targetFile.endsWith('.md') || targetFile === file;
      if (!isMarkdown) continue;
      const anchors = markdownAnchors(targetFile);
      if (!anchors.has(anchor)) {
        findings.push(`${relativeToRoot(file)} -> ${rawTarget}: anchor #${fragmentRaw} not found in ${relativeToRoot(targetFile)}`);
      }
    }

    checkedLinks++;
  }
}

if (findings.length > 0) {
  console.error('Internal Markdown link check failed:');
  for (const finding of findings) console.error(`- ${finding}`);
  process.exit(1);
}

console.log(`Internal Markdown link check passed: ${checkedLinks} relative link(s), ${checkedFiles} file target(s), ${checkedAnchors} anchor(s).`);
