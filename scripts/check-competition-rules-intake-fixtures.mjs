#!/usr/bin/env node
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const checker = resolve(repoRoot, 'scripts', 'check-competition-rules-intake.mjs');
const tempRoot = mkdtempSync(join(tmpdir(), 'relics-competition-rules-intake-'));

function baseIntake() {
  return {
    schemaVersion: 1,
    submissionStatus: 'not-submitted',
    sourceStatus: 'not-verified',
    eligibilityClaimed: false,
    rulesUrl: null,
    rulesPageSha256: null,
    reviewedRuleSections: null,
    accessDate: null,
    allowedChains: null,
    deadline: null,
    deadlineStillOpen: null,
    judgingCriteria: null,
    submissionDestination: null,
    requiredArtifacts: null,
    licensingTerms: null,
    unauditedEducationalExamplesEligible: null,
    deploymentRequired: null,
    signingOrPaymentRequired: null,
    competitionPrizeUsd: null,
    prizeSourceUrl: null,
  };
}

function liveVerifiedIntake() {
  return {
    schemaVersion: 1,
    submissionStatus: 'not-submitted',
    sourceStatus: 'live-verified',
    accessedByHuman: true,
    eligibilityClaimed: false,
    rulesUrl: 'https://official-rules.fixture/v4-hook-competition',
    rulesPageSha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    reviewedRuleSections: ['eligibility', 'deadline', 'judging criteria', 'required artifacts'],
    accessDate: '2026-09-22',
    allowedChains: ['Base Sepolia'],
    deadline: '2026-10-01T00:00:00Z',
    deadlineStillOpen: true,
    judgingCriteria: ['technical merit', 'v4 hook relevance'],
    submissionDestination: 'https://official-rules.fixture/v4-hook-competition/submit',
    requiredArtifacts: ['repository URL', 'demo video'],
    licensingTerms: 'MIT-compatible source submission required by the referenced rules page.',
    unauditedEducationalExamplesEligible: true,
    deploymentRequired: false,
    signingOrPaymentRequired: false,
    competitionPrizeUsd: 10000,
    prizeSourceUrl: 'https://official-rules.fixture/v4-hook-competition',
  };
}

function writeIntake(name, intake) {
  const path = join(tempRoot, `${name}.json`);
  writeFileSync(path, `${JSON.stringify(intake, null, 2)}\n`, { flag: 'wx' });
  return path;
}

function runChecker(inputPath) {
  return spawnSync(process.execPath, [checker, '--input', inputPath, '--today', '2026-09-24'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

function expect(condition, message, details = '') {
  if (!condition) {
    console.error(`Competition rules intake fixture check failed: ${message}`);
    if (details) console.error(details);
    process.exit(1);
  }
}

const fixtures = [
  {
    name: 'not-verified-empty-intake-accepted',
    intake: baseIntake,
    shouldPass: true,
    mustInclude: 'No live competition rules claimed',
  },
  {
    name: 'live-verified-complete-intake-accepted',
    intake: liveVerifiedIntake,
    shouldPass: true,
    mustInclude: 'Source status: live-verified',
  },
  {
    name: 'submission-status-drift-rejected',
    intake: () => ({ ...baseIntake(), submissionStatus: 'submitted' }),
    shouldPass: false,
    mustInclude: 'submissionStatus must remain not-submitted',
  },
  {
    name: 'unsourced-prize-rejected',
    intake: () => ({ ...baseIntake(), competitionPrizeUsd: 10000 }),
    shouldPass: false,
    mustInclude: 'competitionPrizeUsd must stay null/omitted while sourceStatus is not-verified',
  },
  {
    name: 'unsourced-deadline-rejected',
    intake: () => ({ ...baseIntake(), deadline: '2026-10-01T00:00:00Z' }),
    shouldPass: false,
    mustInclude: 'deadline must stay null/omitted while sourceStatus is not-verified',
  },
  {
    name: 'unsourced-external-actions-rejected',
    intake: () => ({ ...baseIntake(), externalActionsRequired: ['submit through the contest form'] }),
    shouldPass: false,
    mustInclude: 'externalActionsRequired must stay null/omitted while sourceStatus is not-verified',
  },
  {
    name: 'eligibility-claim-without-live-source-rejected',
    intake: () => ({ ...baseIntake(), eligibilityClaimed: true }),
    shouldPass: false,
    mustInclude: 'eligibilityClaimed=true requires live-verified source status',
  },
  {
    name: 'live-verified-missing-page-digest-rejected',
    intake: () => ({ ...liveVerifiedIntake(), rulesPageSha256: null }),
    shouldPass: false,
    mustInclude: 'live-verified intake requires rulesPageSha256',
  },
  {
    name: 'live-verified-placeholder-url-rejected',
    intake: () => ({ ...liveVerifiedIntake(), rulesUrl: 'https://example.org/official-rules' }),
    shouldPass: false,
    mustInclude: 'live-verified rulesUrl must not use localhost, example.*, .test, or .invalid placeholder hosts',
  },
  {
    name: 'live-verified-placeholder-submission-url-rejected',
    intake: () => ({ ...liveVerifiedIntake(), submissionDestination: 'https://hooks.test/submit' }),
    shouldPass: false,
    mustInclude: 'live-verified submissionDestination must not use localhost, example.*, .test, or .invalid placeholder hosts',
  },
  {
    name: 'live-verified-placeholder-prize-url-rejected',
    intake: () => ({ ...liveVerifiedIntake(), prizeSourceUrl: 'https://localhost/prize' }),
    shouldPass: false,
    mustInclude: 'competitionPrizeUsd requires prizeSourceUrl to avoid localhost, example.*, .test, or .invalid placeholder hosts',
  },
  {
    name: 'live-verified-missing-reviewed-sections-rejected',
    intake: () => ({ ...liveVerifiedIntake(), reviewedRuleSections: [] }),
    shouldPass: false,
    mustInclude: 'live-verified intake requires non-empty reviewedRuleSections',
  },
  {
    name: 'live-verified-missing-human-access-rejected',
    intake: () => ({ ...liveVerifiedIntake(), accessedByHuman: false }),
    shouldPass: false,
    mustInclude: 'live-verified intake requires accessedByHuman=true',
  },
  {
    name: 'live-verified-future-access-date-rejected',
    intake: () => ({ ...liveVerifiedIntake(), accessDate: '2026-09-25' }),
    shouldPass: false,
    mustInclude: 'live-verified accessDate must not be in the future',
  },
  {
    name: 'live-verified-stale-access-date-rejected',
    intake: () => ({ ...liveVerifiedIntake(), accessDate: '2026-09-01' }),
    shouldPass: false,
    mustInclude: 're-check live competition rules before carrying contest facts',
  },
  {
    name: 'live-verified-missing-artifacts-rejected',
    intake: () => ({ ...liveVerifiedIntake(), requiredArtifacts: [] }),
    shouldPass: false,
    mustInclude: 'live-verified intake requires non-empty requiredArtifacts',
  },
  {
    name: 'live-verified-missing-deadline-status-rejected',
    intake: () => ({ ...liveVerifiedIntake(), deadlineStillOpen: null }),
    shouldPass: false,
    mustInclude: 'live-verified intake requires boolean deadlineStillOpen',
  },
  {
    name: 'eligibility-claim-after-closed-deadline-rejected',
    intake: () => ({ ...liveVerifiedIntake(), eligibilityClaimed: true, deadlineStillOpen: false }),
    shouldPass: false,
    mustInclude: 'eligibilityClaimed=true requires deadlineStillOpen=true',
  },
  {
    name: 'deployment-required-without-actions-rejected',
    intake: () => ({ ...liveVerifiedIntake(), deploymentRequired: true, externalActionsRequired: [] }),
    shouldPass: false,
    mustInclude: 'deployment/signing/payment requirements must list externalActionsRequired',
  },
  {
    name: 'approval-wording-rejected',
    intake: () => ({ ...liveVerifiedIntake(), note: 'This hook is accepted by the competition.' }),
    shouldPass: false,
    mustInclude: 'unsupported approval claim',
  },
  {
    name: 'safe-to-deploy-wording-rejected',
    intake: () => ({ ...liveVerifiedIntake(), note: 'These contracts are safe to deploy for the competition.' }),
    shouldPass: false,
    mustInclude: 'unsupported safe-to-deploy claim',
  },
];

try {
  const results = fixtures.map((fixture) => {
    const inputPath = writeIntake(fixture.name, fixture.intake());
    const result = runChecker(inputPath);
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

  console.log('Competition rules intake fixture checks passed');
  for (const result of results) console.log(`- ${result.name}: ${result.verdict} (exit ${result.status})`);
} finally {
  rmSync(tempRoot, { recursive: true, force: true });
}
