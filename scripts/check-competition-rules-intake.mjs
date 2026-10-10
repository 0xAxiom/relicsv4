#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

function readArg(name, fallback) {
  const exact = args.indexOf(name);
  if (exact !== -1) return args[exact + 1];
  const prefixed = args.find((arg) => arg.startsWith(`${name}=`));
  if (prefixed) return prefixed.slice(name.length + 1);
  return fallback;
}

const inputPath = resolve(repoRoot, readArg('--input', 'docs/competition-rules-intake.json'));
const today = readArg('--today', new Date().toISOString().slice(0, 10));
const maxAccessAgeDays = Number.parseInt(readArg('--max-access-age-days', '14'), 10);

function fail(message) {
  console.error(`Competition rules intake check failed: ${message}`);
  process.exit(1);
}

if (!existsSync(inputPath)) {
  console.log(`Competition rules intake check passed: no intake file at ${inputPath}`);
  console.log('Status: no live competition rules claimed; local readiness remains evidence-only.');
  process.exit(0);
}

let intake;
try {
  intake = JSON.parse(readFileSync(inputPath, 'utf8'));
} catch (error) {
  fail(`${inputPath} is not valid JSON: ${error.message}`);
}

const errors = [];
function expect(condition, message) {
  if (!condition) errors.push(message);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isHttpUrl(value) {
  return isNonEmptyString(value) && /^https:\/\/[\w.-]+(?:\/|$)/i.test(value);
}

function hostnameFor(value) {
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function isPlaceholderHost(value) {
  const hostname = hostnameFor(value);
  return hostname === 'localhost'
    || hostname.endsWith('.localhost')
    || hostname === 'example.com'
    || hostname === 'example.org'
    || hostname === 'example.net'
    || hostname.endsWith('.example.com')
    || hostname.endsWith('.example.org')
    || hostname.endsWith('.example.net')
    || hostname.endsWith('.test')
    || hostname.endsWith('.invalid');
}

function isIsoDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

function daysBetweenIsoDates(earlier, later) {
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.floor((Date.parse(`${later}T00:00:00Z`) - Date.parse(`${earlier}T00:00:00Z`)) / msPerDay);
}

function stringArray(value) {
  return Array.isArray(value) && value.length > 0 && value.every(isNonEmptyString);
}

function isSha256Hex(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
}

const allowedStatuses = new Set(['not-verified', 'live-verified']);
const sourceStatus = intake.sourceStatus ?? intake.ruleSourceStatus;
const liveVerified = sourceStatus === 'live-verified';
const notVerified = sourceStatus === 'not-verified';
const fieldsThatRequireLiveVerification = [
  'rulesUrl',
  'rulesPageSha256',
  'reviewedRuleSections',
  'accessDate',
  'allowedChains',
  'deadline',
  'deadlineStillOpen',
  'judgingCriteria',
  'submissionDestination',
  'requiredArtifacts',
  'licensingTerms',
  'unauditedEducationalExamplesEligible',
  'deploymentRequired',
  'signingOrPaymentRequired',
  'externalActionsRequired',
  'competitionPrizeUsd',
  'prizeSourceUrl',
];

expect(intake.schemaVersion === 1, 'schemaVersion must be 1');
expect(intake.submissionStatus === 'not-submitted', 'submissionStatus must remain not-submitted');
expect(allowedStatuses.has(sourceStatus), 'sourceStatus must be not-verified or live-verified');
expect(intake.eligibilityClaimed !== true || liveVerified, 'eligibilityClaimed=true requires live-verified source status');
expect(intake.humanAuthorizationForExternalAction !== true, 'humanAuthorizationForExternalAction must not be pre-set by a local intake file');
expect(isIsoDate(today), '--today must be a YYYY-MM-DD date when provided');
expect(Number.isInteger(maxAccessAgeDays) && maxAccessAgeDays > 0, '--max-access-age-days must be a positive integer');

if (notVerified) {
  for (const field of fieldsThatRequireLiveVerification) {
    expect(
      intake[field] === null || intake[field] === undefined,
      `${field} must stay null/omitted while sourceStatus is not-verified`,
    );
  }
  expect(intake.eligibilityClaimed === false, 'eligibilityClaimed must be false while sourceStatus is not-verified');
}

if (liveVerified) {
  expect(isHttpUrl(intake.rulesUrl), 'live-verified intake requires an https rulesUrl');
  expect(!isPlaceholderHost(intake.rulesUrl), 'live-verified rulesUrl must not use localhost, example.*, .test, or .invalid placeholder hosts');
  expect(
    isSha256Hex(intake.rulesPageSha256),
    'live-verified intake requires rulesPageSha256 as a 64-character SHA-256 hex digest of the reviewed rules page/content',
  );
  expect(
    stringArray(intake.reviewedRuleSections),
    'live-verified intake requires non-empty reviewedRuleSections naming the rule sections checked by a human',
  );
  expect(isIsoDate(intake.accessDate), 'live-verified intake requires accessDate as YYYY-MM-DD');
  if (isIsoDate(intake.accessDate) && isIsoDate(today)) {
    const accessAgeDays = daysBetweenIsoDates(intake.accessDate, today);
    expect(accessAgeDays >= 0, 'live-verified accessDate must not be in the future');
    expect(
      accessAgeDays <= maxAccessAgeDays,
      `live-verified accessDate must be no more than ${maxAccessAgeDays} day(s) old; re-check live competition rules before carrying contest facts`,
    );
  }
  expect(intake.accessedByHuman === true, 'live-verified intake requires accessedByHuman=true');
  expect(stringArray(intake.allowedChains), 'live-verified intake requires non-empty allowedChains');
  expect(isNonEmptyString(intake.deadline), 'live-verified intake requires a deadline string');
  expect(
    typeof intake.deadlineStillOpen === 'boolean',
    'live-verified intake requires boolean deadlineStillOpen from the human-reviewed rules source',
  );
  expect(
    intake.eligibilityClaimed !== true || intake.deadlineStillOpen === true,
    'eligibilityClaimed=true requires deadlineStillOpen=true; do not carry eligibility claims for closed or unknown deadlines',
  );
  expect(stringArray(intake.judgingCriteria), 'live-verified intake requires non-empty judgingCriteria');
  expect(isHttpUrl(intake.submissionDestination), 'live-verified intake requires an https submissionDestination');
  expect(
    !isPlaceholderHost(intake.submissionDestination),
    'live-verified submissionDestination must not use localhost, example.*, .test, or .invalid placeholder hosts',
  );
  expect(stringArray(intake.requiredArtifacts), 'live-verified intake requires non-empty requiredArtifacts');
  expect(isNonEmptyString(intake.licensingTerms), 'live-verified intake requires licensingTerms');
  expect(
    typeof intake.unauditedEducationalExamplesEligible === 'boolean',
    'live-verified intake requires boolean unauditedEducationalExamplesEligible',
  );
  expect(typeof intake.deploymentRequired === 'boolean', 'live-verified intake requires boolean deploymentRequired');
  expect(
    typeof intake.signingOrPaymentRequired === 'boolean',
    'live-verified intake requires boolean signingOrPaymentRequired',
  );
  if (intake.competitionPrizeUsd !== null && intake.competitionPrizeUsd !== undefined) {
    expect(Number.isInteger(intake.competitionPrizeUsd) && intake.competitionPrizeUsd > 0, 'competitionPrizeUsd must be a positive integer when present');
    expect(isHttpUrl(intake.prizeSourceUrl), 'competitionPrizeUsd requires an https prizeSourceUrl');
    expect(
      !isPlaceholderHost(intake.prizeSourceUrl),
      'competitionPrizeUsd requires prizeSourceUrl to avoid localhost, example.*, .test, or .invalid placeholder hosts',
    );
  }
  if (intake.deploymentRequired || intake.signingOrPaymentRequired) {
    expect(
      stringArray(intake.externalActionsRequired),
      'deployment/signing/payment requirements must list externalActionsRequired for explicit human authorization',
    );
  }
}

const unsafeClaimText = JSON.stringify(intake, null, 2);
const unsafeClaimRules = [
  ['audit claim', /(?<!not |not-)(?<!un-)\baudited\b/i],
  ['approval claim', /\b(?:approved|accepted|allowlisted|listed)\b/i],
  ['production-ready claim', /\bproduction[-\s]?ready\b/i],
  ['guarantee claim', /\bguarantee(?:d|s)?\b/i],
  ['safe-to-deploy claim', /\b(?:(?:safe|secure)\s+(?:to\s+)?(?:deploy|trade|use|launch|route|swap|submit)|(?:deployment|trading|routing|swap|hook|contracts?)\s+(?:is|are)\s+(?:safe|secure))\b/i],
  ['endorsement claim', /\bendorsed\b/i],
];
for (const [label, pattern] of unsafeClaimRules) {
  expect(!pattern.test(unsafeClaimText), `intake must not include unsupported ${label} wording`);
}

if (errors.length > 0) fail(`\n- ${errors.join('\n- ')}`);

console.log(`Competition rules intake check passed for ${inputPath}`);
console.log(`Source status: ${sourceStatus}; submissionStatus: ${intake.submissionStatus}`);
if (liveVerified) {
  console.log(`Rules URL: ${intake.rulesUrl}; accessDate: ${intake.accessDate}`);
  console.log(`Freshness window: accessDate must be within ${maxAccessAgeDays} day(s) of ${today}`);
  console.log(`Allowed chains: ${intake.allowedChains.join(', ')}`);
} else {
  console.log('No live competition rules claimed; fields that require public-source verification remain empty.');
}
