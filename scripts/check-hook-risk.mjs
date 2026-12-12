#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');
const args = process.argv.slice(2);

function readArg(name, fallback) {
  const exact = args.indexOf(name);
  if (exact !== -1) return args[exact + 1];
  const prefixed = args.find((arg) => arg.startsWith(`${name}=`));
  if (prefixed) return prefixed.slice(name.length + 1);
  return fallback;
}

const hookPath = resolve(repoRoot, readArg('--hook-source', join(repoRoot, 'src', 'ExampleV4Hook.sol')));

const source = readFileSync(hookPath, 'utf8');
const match = source.match(/function\s+getHookPermissions\s*\([^)]*\)\s+public\s+pure\s+override\s+returns\s*\(Hooks\.Permissions\s+memory\)\s*{[\s\S]*?return\s+Hooks\.Permissions\s*\(\s*{([\s\S]*?)}\s*\)\s*;\s*}/m);

if (!match) {
  throw new Error('Could not locate ExampleV4Hook.getHookPermissions() return struct');
}

const permissionBlock = match[1];
const permissions = Object.fromEntries(
  [...permissionBlock.matchAll(/(beforeInitialize|afterInitialize|beforeAddLiquidity|afterAddLiquidity|beforeRemoveLiquidity|afterRemoveLiquidity|beforeSwap|afterSwap|beforeDonate|afterDonate|beforeSwapReturnDelta|afterSwapReturnDelta|afterAddLiquidityReturnDelta|afterRemoveLiquidityReturnDelta)\s*:\s*(true|false)/g)].map(
    ([, name, value]) => [name, value === 'true'],
  ),
);

const orderedFlags = [
  ['beforeInitialize', 1 << 13, 'LOW', 1],
  ['afterInitialize', 1 << 12, 'LOW', 1],
  ['beforeAddLiquidity', 1 << 11, 'MEDIUM', 2],
  ['afterAddLiquidity', 1 << 10, 'LOW', 1],
  ['beforeRemoveLiquidity', 1 << 9, 'HIGH', 4],
  ['afterRemoveLiquidity', 1 << 8, 'LOW', 1],
  ['beforeSwap', 1 << 7, 'HIGH', 4],
  ['afterSwap', 1 << 6, 'MEDIUM', 2],
  ['beforeDonate', 1 << 5, 'LOW', 1],
  ['afterDonate', 1 << 4, 'LOW', 1],
  ['beforeSwapReturnDelta', 1 << 3, 'CRITICAL', 5],
  ['afterSwapReturnDelta', 1 << 2, 'HIGH', 4],
  ['afterAddLiquidityReturnDelta', 1 << 1, 'HIGH', 4],
  ['afterRemoveLiquidityReturnDelta', 1 << 0, 'HIGH', 4],
];

const expected = {
  beforeInitialize: false,
  afterInitialize: true,
  beforeAddLiquidity: false,
  afterAddLiquidity: true,
  beforeRemoveLiquidity: false,
  afterRemoveLiquidity: false,
  beforeSwap: false,
  afterSwap: true,
  beforeDonate: false,
  afterDonate: false,
  beforeSwapReturnDelta: false,
  afterSwapReturnDelta: false,
  afterAddLiquidityReturnDelta: false,
  afterRemoveLiquidityReturnDelta: false,
};

const errors = [];
for (const [name] of orderedFlags) {
  if (!(name in permissions)) errors.push(`missing permission field ${name}`);
  if (permissions[name] !== expected[name]) {
    errors.push(`${name}=${permissions[name]} but expected ${expected[name]}`);
  }
}

const enabled = orderedFlags.filter(([name]) => permissions[name]);
const permissionMask = enabled.reduce((mask, [, bit]) => mask | bit, 0);
const permissionRiskScore = enabled.reduce((score, [, , , points]) => score + points, 0);

const returnDeltaFlags = orderedFlags
  .filter(([name]) => name.includes('ReturnDelta') && permissions[name])
  .map(([name]) => name);
if (returnDeltaFlags.length > 0) errors.push(`return-delta flags enabled: ${returnDeltaFlags.join(', ')}`);
if (permissionMask !== 0x1440) errors.push(`permission mask 0x${permissionMask.toString(16)} != expected 0x1440`);
const usesTxOrigin = /\btx\s*\.\s*origin\b/.test(source);
if (usesTxOrigin) errors.push('tx.origin authorization signal detected; hooks must not rely on transaction origin');
const usesBlockTimestamp = /\bblock\s*\.\s*timestamp\b/.test(source);
if (usesBlockTimestamp) errors.push('block.timestamp signal detected; hook entropy and authorization must not depend on timestamps');
const usesBlockPrevrandao = /\bblock\s*\.\s*prevrandao\b/.test(source);
if (usesBlockPrevrandao) {
  errors.push('block.prevrandao signal detected; observation hook entropy must come from pool events, not block randomness');
}
const usesBlockhash = /\bblockhash\s*\(/.test(source);
if (usesBlockhash) {
  errors.push('blockhash signal detected; observation hook entropy must come from pool events, not block randomness');
}
const hardcodedAddressSignals = [...source.matchAll(/\b0x[0-9a-fA-F]{40}\b/g)]
  .map((match) => match[0])
  .filter((address) => !/^0x0{40}$/i.test(address));
if (hardcodedAddressSignals.length > 0) {
  errors.push(
    `hardcoded non-zero address literal(s) detected in hook source: ${[...new Set(hardcodedAddressSignals)].join(', ')}; wire addresses through constructor/configuration instead`,
  );
}
const dangerousRuntimeControlSignals = [
  ...source.matchAll(/\b(delegatecall|selfdestruct)\b/gi),
].map((match) => match[1]);
if (dangerousRuntimeControlSignals.length > 0) {
  errors.push(
    `dangerous runtime-control signal detected in hook source: ${dangerousRuntimeControlSignals.join(', ')}`,
  );
}
const payableEntryPointSignals = [
  ...source.matchAll(/\breceive\s*\(\s*\)\s*external\s+payable\b/g),
  ...source.matchAll(/\bfallback\s*\(\s*\)\s*external\s+payable\b/g),
].map((match) => match[0].replace(/\s+/g, ' '));
if (payableEntryPointSignals.length > 0) {
  errors.push(
    `payable receive/fallback entrypoint detected in hook source: ${payableEntryPointSignals.join(', ')}; observation hooks must not custody ETH`,
  );
}
const payableFunctionSignals = [
  ...source.matchAll(/\bfunction\s+([A-Za-z_][A-Za-z0-9_]*)\s*\([^)]*\)[^{;]*\bpayable\b/g),
].map((match) => match[1]);
if (payableFunctionSignals.length > 0) {
  errors.push(
    `payable function detected in hook source: ${payableFunctionSignals.join(', ')}; observation hooks must not expose ETH custody or accidental payment surfaces`,
  );
}
const ownerAdminControlSignals = [
  ...source.matchAll(/\b(Ownable|onlyOwner|owner\s*\(|transferOwnership|renounceOwnership)\b/g),
].map((match) => match[1]);
const onlyOwnerFunctionNames = [
  ...source.matchAll(/\bfunction\s+([A-Za-z_][A-Za-z0-9_]*)\s*\([^)]*\)[^{;]*\bonlyOwner\b/g),
].map((match) => match[1]);
const unexpectedOnlyOwnerFunctions = onlyOwnerFunctionNames.filter((name) => name !== 'bindCanonicalPool');
if (unexpectedOnlyOwnerFunctions.length > 0) {
  errors.push(
    `unexpected onlyOwner function(s) detected in hook source: ${unexpectedOnlyOwnerFunctions.join(', ')}; bindCanonicalPool must remain the only owner-gated hook configuration surface`,
  );
}
const contractHeaderMatch = source.match(/contract\s+ExampleV4Hook\s+is\s+([^\{]+)\{/m);
const inheritedContracts = contractHeaderMatch?.[1]
  ?.split(',')
  .map((contractName) => contractName.trim()) ?? [];
const inheritsBaseHook = inheritedContracts.includes('BaseHook');
if (!inheritsBaseHook) {
  errors.push('ExampleV4Hook must inherit BaseHook so external callbacks remain PoolManager-gated');
}
const constructorHeaderMatch = source.match(/constructor\s*\([\s\S]*?\)\s*([\s\S]*?)\s*\{/m);
const constructorInitializerBlock = constructorHeaderMatch?.[1] ?? '';
const constructorUsesBaseHookPoolManager = /\bBaseHook\s*\(\s*poolManager_\s*\)/.test(constructorInitializerBlock);
if (!constructorUsesBaseHookPoolManager) {
  errors.push('constructor must pass poolManager_ into BaseHook(poolManager_) for PoolManager caller verification');
}
const constructorRejectsZeroPoolManager = /address\s*\(\s*poolManager_\s*\)\s*==\s*address\s*\(\s*0\s*\)/.test(source);
if (!constructorRejectsZeroPoolManager) {
  errors.push('constructor must reject a zero PoolManager address before hook use');
}
const constructorRejectsZeroInitialOwner = /initialOwner\s*==\s*address\s*\(\s*0\s*\)/.test(source);
if (!constructorRejectsZeroInitialOwner) {
  errors.push('constructor must reject a zero initial owner address before hook use');
}
const publicHookCallbackEntryPoints = [
  ...source.matchAll(
    /\bfunction\s+(beforeInitialize|afterInitialize|beforeAddLiquidity|afterAddLiquidity|beforeRemoveLiquidity|afterRemoveLiquidity|beforeSwap|afterSwap|beforeDonate|afterDonate)\s*\([^)]*\)[^{;]*\b(?:external|public)\b/g,
  ),
].map((match) => match[1]);
if (publicHookCallbackEntryPoints.length > 0) {
  errors.push(
    `public/external hook callback entrypoint(s) declared in hook source: ${publicHookCallbackEntryPoints.join(', ')}; callbacks must stay behind BaseHook's PoolManager-gated wrappers`,
  );
}

const callbackSource = [
  source.match(/function\s+_afterInitialize[\s\S]*?\n    }\n\n    function\s+_afterSwap/)?.[0] ?? '',
  source.match(/function\s+_afterSwap[\s\S]*?\n    }\n\n    function\s+_afterAddLiquidity/)?.[0] ?? '',
  source.match(/function\s+_afterAddLiquidity[\s\S]*?\n    }\n\n    \/\/ =+/)?.[0] ?? '',
].join('\n');
const callbackBodies = {
  _afterInitialize: source.match(/function\s+_afterInitialize[\s\S]*?\n    }\n\n    function\s+_afterSwap/)?.[0] ?? '',
  _afterSwap: source.match(/function\s+_afterSwap[\s\S]*?\n    }\n\n    function\s+_afterAddLiquidity/)?.[0] ?? '',
  _afterAddLiquidity: source.match(/function\s+_afterAddLiquidity[\s\S]*?\n    }\n\n    \/\/ =+/)?.[0] ?? '',
};
const evolveStateBody = source.match(/function\s+_evolveState[\s\S]*?\n    }\n\n    \/\/ ------------------------------------------------------------------\n    \/\/ validation/)?.[0] ?? '';
const observationHotPathSource = `${callbackSource}\n${evolveStateBody}`;
if (!evolveStateBody) {
  errors.push('could not locate _evolveState body for hot-path safety checks');
}
const evolveStateSignatureMatch = source.match(/function\s+_evolveState\s*\([\s\S]*?\)\s*internal\s+(pure|view)\s+returns\s*\(MarketState\s+memory\)/m);
const evolveStateIsPure = evolveStateSignatureMatch?.[1] === 'pure';
if (!evolveStateIsPure) {
  errors.push('_evolveState must remain internal pure so the customizable mapping seam cannot read live chain state');
}
const callbacksMissingPoolKeyValidation = Object.entries(callbackBodies)
  .filter(([, body]) => !/\b_validatePoolKey\s*\(\s*key\s*\)\s*;/.test(body))
  .map(([name]) => name);
if (callbacksMissingPoolKeyValidation.length > 0) {
  errors.push(`callback(s) missing full PoolKey validation: ${callbacksMissingPoolKeyValidation.join(', ')}`);
}
function firstSensitiveObservationPosition(body) {
  const positions = [
    body.search(/\b_state\s*\./),
    body.search(/\b_state\s*=/),
    body.search(/\bpoolManager\s*\.\s*getSlot0\s*\(/),
    body.search(/\bemit\s+(SwapObserved|LiquidityObserved|MarketStateUpdated|CanonicalPoolBound)\b/),
  ].filter((position) => position !== -1);
  return positions.length > 0 ? Math.min(...positions) : -1;
}
const callbacksWithLatePoolKeyValidation = Object.entries(callbackBodies)
  .filter(([, body]) => {
    const validationPosition = body.search(/\b_validatePoolKey\s*\(\s*key\s*\)\s*;/);
    const sensitivePosition = firstSensitiveObservationPosition(body);
    return validationPosition !== -1 && sensitivePosition !== -1 && validationPosition > sensitivePosition;
  })
  .map(([name]) => name);
if (callbacksWithLatePoolKeyValidation.length > 0) {
  errors.push(
    `callback(s) validate PoolKey after observation read/state write: ${callbacksWithLatePoolKeyValidation.join(', ')}`,
  );
}
const callbacksMissingCurrentTickRead = ['_afterSwap', '_afterAddLiquidity'].filter(
  (name) => !/\bpoolManager\s*\.\s*getSlot0\s*\(\s*key\s*\.\s*toId\s*\(\s*\)\s*\)\s*;/.test(callbackBodies[name] ?? ''),
);
if (callbacksMissingCurrentTickRead.length > 0) {
  errors.push(
    `callback(s) missing current PoolManager.getSlot0(key.toId()) tick read: ${callbacksMissingCurrentTickRead.join(', ')}`,
  );
}
const callbacksWithTickReadBeforePoolKeyValidation = ['_afterSwap', '_afterAddLiquidity'].filter((name) => {
  const body = callbackBodies[name] ?? '';
  const validationPosition = body.search(/\b_validatePoolKey\s*\(\s*key\s*\)\s*;/);
  const tickReadPosition = body.search(/\bpoolManager\s*\.\s*getSlot0\s*\(\s*key\s*\.\s*toId\s*\(\s*\)\s*\)\s*;/);
  return validationPosition !== -1 && tickReadPosition !== -1 && tickReadPosition < validationPosition;
});
if (callbacksWithTickReadBeforePoolKeyValidation.length > 0) {
  errors.push(
    `callback(s) read current tick before PoolKey validation: ${callbacksWithTickReadBeforePoolKeyValidation.join(', ')}`,
  );
}
const validatePoolKeyBody = source.match(/function\s+_validatePoolKey\s*\([\s\S]*?\n    }\n\n    function\s+_emitStateUpdated/)?.[0] ?? '';
if (!validatePoolKeyBody) {
  errors.push('could not locate _validatePoolKey body for canonical pool identity checks');
}
const poolKeyValidatorChecks = [
  {
    pattern: /address\s*\(\s*key\.hooks\s*\)\s*!=\s*address\s*\(\s*this\s*\)/,
    message: '_validatePoolKey must reject PoolKey values whose hooks field is not this hook',
  },
  {
    pattern: /!\s*isPoolBound/,
    message: '_validatePoolKey must reject callbacks before the canonical pool is bound',
  },
  {
    pattern: /poolId\s*!=\s*canonicalPoolId/,
    message: '_validatePoolKey must compare key.toId() against canonicalPoolId',
  },
  {
    pattern: /Currency\.unwrap\s*\(\s*key\.currency0\s*\)\s*!=\s*currency0/,
    message: '_validatePoolKey must compare key.currency0 against the bound currency0',
  },
  {
    pattern: /Currency\.unwrap\s*\(\s*key\.currency1\s*\)\s*!=\s*currency1/,
    message: '_validatePoolKey must compare key.currency1 against the bound currency1',
  },
  {
    pattern: /key\.fee\s*!=\s*poolFee/,
    message: '_validatePoolKey must compare key.fee against the bound poolFee',
  },
  {
    pattern: /key\.tickSpacing\s*!=\s*poolTickSpacing/,
    message: '_validatePoolKey must compare key.tickSpacing against the bound poolTickSpacing',
  },
];
const missingPoolKeyValidatorChecks = poolKeyValidatorChecks
  .filter((check) => !check.pattern.test(validatePoolKeyBody))
  .map((check) => check.message);
if (missingPoolKeyValidatorChecks.length > 0) {
  errors.push(`_validatePoolKey canonical identity check(s) missing: ${missingPoolKeyValidatorChecks.join('; ')}`);
}
const hookAddressCheckPosition = validatePoolKeyBody.search(/address\s*\(\s*key\.hooks\s*\)\s*!=\s*address\s*\(\s*this\s*\)/);
const poolIdComputationPosition = validatePoolKeyBody.search(/PoolId\.unwrap\s*\(\s*key\.toId\s*\(\s*\)\s*\)/);
const validatePoolKeyChecksHookAddressFirst = hookAddressCheckPosition !== -1
  && (poolIdComputationPosition === -1 || hookAddressCheckPosition < poolIdComputationPosition);
if (!validatePoolKeyChecksHookAddressFirst) {
  errors.push('_validatePoolKey must reject a wrong key.hooks address before deriving or accepting the PoolId');
}
const afterInitializeBody = callbackBodies._afterInitialize;
const afterInitializePriceGuard = /if\s*\(\s*sqrtPriceX96\s*!=\s*expectedSqrtPriceX96\s*\|\|\s*tick\s*!=\s*expectedInitialTick\s*\)\s*{[\s\S]*?revert\s+UnexpectedInitialPrice\s*\(/.test(afterInitializeBody);
const firstAfterInitializeStateWrite = afterInitializeBody.search(/\b_state\s*\./);
const afterInitializePriceGuardPosition = afterInitializeBody.search(/if\s*\(\s*sqrtPriceX96\s*!=\s*expectedSqrtPriceX96\s*\|\|\s*tick\s*!=\s*expectedInitialTick\s*\)/);
const afterInitializeGuardsPriceBeforeStateWrite =
  afterInitializePriceGuard
    && afterInitializePriceGuardPosition !== -1
    && (firstAfterInitializeStateWrite === -1 || afterInitializePriceGuardPosition < firstAfterInitializeStateWrite);
if (!afterInitializeGuardsPriceBeforeStateWrite) {
  errors.push('_afterInitialize must reject unexpected sqrtPriceX96/tick before writing market state');
}
const afterInitializeReturnsSelector = /return\s+BaseHook\.afterInitialize\.selector\s*;/.test(callbackBodies._afterInitialize);
if (!afterInitializeReturnsSelector) errors.push('_afterInitialize must return BaseHook.afterInitialize.selector');
const afterSwapReturnsZeroDelta = /return\s*\(\s*BaseHook\.afterSwap\.selector\s*,\s*0\s*\)\s*;/.test(callbackBodies._afterSwap);
if (!afterSwapReturnsZeroDelta) errors.push('_afterSwap must return BaseHook.afterSwap.selector with zero int128 delta');
const afterAddLiquidityReturnsZeroDelta = /return\s*\(\s*BaseHook\.afterAddLiquidity\.selector\s*,\s*BalanceDeltaLibrary\.ZERO_DELTA\s*\)\s*;/.test(callbackBodies._afterAddLiquidity);
if (!afterAddLiquidityReturnsZeroDelta) {
  errors.push('_afterAddLiquidity must return BaseHook.afterAddLiquidity.selector with BalanceDeltaLibrary.ZERO_DELTA');
}
const externalCallSignals = [...observationHotPathSource.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\s*\.\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(/g)]
  .map(([, object, method]) => `${object}.${method}`)
  .filter((call) => !call.startsWith('BaseHook.'));
const trustedPoolManagerReads = externalCallSignals.filter((call) => call === 'poolManager.getSlot0').length;
const knownInternalOrLibraryCalls = new Set(['abi.encode', 'key.toId', 'delta.amount0', 'delta.amount1']);
const untrustedExternalCallSignals = externalCallSignals.filter(
  (call) => call !== 'poolManager.getSlot0' && !knownInternalOrLibraryCalls.has(call),
);
const interfaceCastExternalCallSignals = [
  ...observationHotPathSource.matchAll(/\b([A-Z][A-Za-z0-9_]*)\s*\([^;{}]*?\)\s*\.\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(/g),
].map(([, contractOrInterface, method]) => `${contractOrInterface}(…).${method}`);
const lowLevelExternalCallSignals = [
  ...observationHotPathSource.matchAll(/\.\s*(call|staticcall|callcode)\s*(?:\{|\()/g),
].map((match) => match[1]);
const contractCreationSignals = [
  ...observationHotPathSource.matchAll(/\bnew\s+[A-Za-z_][A-Za-z0-9_]*\s*\(/g),
  ...observationHotPathSource.matchAll(/\b(create|create2)\s*\(/gi),
].map((match) => match[1] ?? match[0].trim());
const inlineAssemblySignals = [...observationHotPathSource.matchAll(/\bassembly\b/g)].map((match) => match[0]);
if (untrustedExternalCallSignals.length > 0) {
  errors.push(
    `untrusted/external-call signal detected inside observation hot path: ${untrustedExternalCallSignals.join(', ')}`,
  );
}
if (interfaceCastExternalCallSignals.length > 0) {
  errors.push(
    `interface-cast external-call signal detected inside observation hot path: ${interfaceCastExternalCallSignals.join(', ')}`,
  );
}
if (lowLevelExternalCallSignals.length > 0) {
  errors.push(
    `low-level external-call signal detected inside observation hot path: ${lowLevelExternalCallSignals.join(', ')}`,
  );
}
if (contractCreationSignals.length > 0) {
  errors.push(
    `contract-creation signal detected inside observation hot path: ${contractCreationSignals.join(', ')}`,
  );
}
if (inlineAssemblySignals.length > 0) {
  errors.push(
    'inline assembly signal detected inside observation hot path; assembly can hide calls, storage writes, and gas hazards from the static gate',
  );
}
const tokenHandlingSignals = [
  ...observationHotPathSource.matchAll(/\.\s*(transfer|transferFrom|safeTransfer|safeTransferFrom)\s*\(/g),
  ...observationHotPathSource.matchAll(/\b(sync|settle|settleFor|take|clear|mint|burn)\s*\(/g),
  ...observationHotPathSource.matchAll(/\bpoolManager\s*\.\s*(sync|settle|settleFor|take|clear|mint|burn)\s*\(/g),
].map((match) => match[1]);
if (tokenHandlingSignals.length > 0) {
  errors.push(
    `token-handling/PoolManager accounting signal detected inside observation hot path: ${tokenHandlingSignals.join(', ')}`,
  );
}
const hookDataSignals = [...observationHotPathSource.matchAll(/\bhookData\b/g)].map((match) => match[0]);
if (hookDataSignals.length > 0) {
  errors.push('hookData signal detected inside observation hot path; starter routing must not require custom swap data');
}
const namedHookDataParameterSignals = Object.entries(callbackBodies).flatMap(([name, body]) => {
  const signature = body.slice(0, body.indexOf('{'));
  return [...signature.matchAll(/\bbytes\s+calldata\s+([A-Za-z_][A-Za-z0-9_]*)/g)].map(
    ([, parameter]) => `${name}.${parameter}`,
  );
});
if (namedHookDataParameterSignals.length > 0) {
  errors.push(
    `named hook-data callback parameter detected: ${namedHookDataParameterSignals.join(', ')}; observation callbacks must keep hook data unnamed so routing cannot drift into a custom-data dependency`,
  );
}
const namedCallbackSenderParameterSignals = Object.entries(callbackBodies).flatMap(([name, body]) => {
  const signature = body.slice(0, body.indexOf('{'));
  return [...signature.matchAll(/function\s+_[A-Za-z0-9_]+\s*\(\s*address\s+([A-Za-z_][A-Za-z0-9_]*)\s*,/g)].map(
    ([, parameter]) => `${name}.${parameter}`,
  );
});
if (namedCallbackSenderParameterSignals.length > 0) {
  errors.push(
    `named callback sender/router parameter detected: ${namedCallbackSenderParameterSignals.join(', ')}; observation callbacks must keep the v4 sender address unnamed so routing/user identity cannot drift into the hot path`,
  );
}
const namedAfterSwapParamsSignals = (() => {
  const body = callbackBodies._afterSwap ?? '';
  const signature = body.slice(0, body.indexOf('{'));
  return [...signature.matchAll(/\bSwapParams\s+calldata\s+([A-Za-z_][A-Za-z0-9_]*)/g)].map(
    ([, parameter]) => `_afterSwap.${parameter}`,
  );
})();
if (namedAfterSwapParamsSignals.length > 0) {
  errors.push(
    `named afterSwap params parameter detected: ${namedAfterSwapParamsSignals.join(', ')}; observation-only classification must use final BalanceDelta, not swap intent fields`,
  );
}
const senderIdentitySignals = [
  ...observationHotPathSource.matchAll(/\bmsg\s*\.\s*sender\b/g),
  ...observationHotPathSource.matchAll(/\bsender\b/g),
].map((match) => match[0]);
if (senderIdentitySignals.length > 0) {
  errors.push(
    'sender identity signal detected inside observation hot path; starter hook must not authorize or classify users from msg.sender/router sender',
  );
}
const loopSignals = [...observationHotPathSource.matchAll(/\b(for|while|do)\b/g)].map((match) => match[1]);
if (loopSignals.length > 0) {
  errors.push(
    `loop signal detected inside observation hot path: ${loopSignals.join(', ')}; hook callbacks and _evolveState must stay O(1) and bounded`,
  );
}
const uncheckedSignals = [...observationHotPathSource.matchAll(/\bunchecked\s*{/g)].map((match) => match[0]);
if (uncheckedSignals.length > 0) {
  errors.push(
    'unchecked arithmetic block detected inside observation hot path; counters and epochs must saturate or use checked arithmetic instead of wrapping',
  );
}
const requiredEntropyEventFields = ['isSwap', 'isBuy', 'volume', 'liquidityDelta', 'tick', 'observationBlock'];
const entropyAbiEncodeMatch = evolveStateBody.match(/s\.entropy\s*=\s*keccak256\s*\(\s*abi\.encode\s*\(([\s\S]*?)\)\s*\)\s*;/m);
const entropyAbiEncodeArgs = entropyAbiEncodeMatch?.[1] ?? '';
const missingEntropyEventFields = requiredEntropyEventFields.filter(
  (field) => !new RegExp(`\\be\\s*\\.\\s*${field}\\b`).test(entropyAbiEncodeArgs),
);
if (!entropyAbiEncodeMatch) {
  errors.push('_evolveState must update entropy with keccak256(abi.encode(...event fields...))');
} else if (missingEntropyEventFields.length > 0) {
  errors.push(
    `_evolveState entropy hash missing MarketEvent field(s): ${missingEntropyEventFields.join(', ')}; art entropy must mix every event-discriminating field`,
  );
}
const stateWrites = [...source.matchAll(/\b(canonicalPoolId|currency0|currency1|poolFee|poolTickSpacing|expectedSqrtPriceX96|expectedInitialTick|artTokenIsCurrency0|isPoolBound|_state)\s*=/g)].map(
  ([, name]) => name,
);
const sourceRiskScore = {
  permissions: permissionRiskScore,
  externalCalls:
    untrustedExternalCallSignals.length > 0 || interfaceCastExternalCallSignals.length > 0 || lowLevelExternalCallSignals.length > 0 || contractCreationSignals.length > 0 || inlineAssemblySignals.length > 0
      ? 3
      : trustedPoolManagerReads > 0
        ? 1
        : 0,
  stateComplexity: new Set(stateWrites).size >= 6 ? 2 : 1,
  upgradeMechanism:
    dangerousRuntimeControlSignals.length > 0
      || /upgradeTo|implementation\(|EIP1967|UUPS|TransparentUpgradeableProxy/i.test(source)
      ? 5
      : ownerAdminControlSignals.length > 0
        ? 1
      : 0,
  tokenHandling: tokenHandlingSignals.length > 0 ? 3 : 0,
};
sourceRiskScore.total = Object.values(sourceRiskScore).reduce((sum, value) => sum + value, 0);
const sourceRiskBand = sourceRiskScore.total <= 5 ? 'low' : sourceRiskScore.total <= 12 ? 'medium' : sourceRiskScore.total <= 20 ? 'high' : 'critical';

const checks = {
  expectedMask: '0x1440',
  actualMask: `0x${permissionMask.toString(16).padStart(4, '0')}`,
  enabledPermissions: enabled.map(([name, bit, level]) => ({ name, bit: `0x${bit.toString(16)}`, risk: level })),
  returnDeltaFlagsEnabled: returnDeltaFlags,
  permissionRiskScore,
  sourceRiskScore,
  sourceRiskBand,
  sourceRiskNotes: [
    trustedPoolManagerReads > 0
      ? `${trustedPoolManagerReads} trusted PoolManager.getSlot0 read(s) inside observation callbacks`
      : 'no PoolManager reads detected inside observation callbacks',
    untrustedExternalCallSignals.length > 0
      ? `untrusted/external-call signal(s) detected inside observation hot path: ${untrustedExternalCallSignals.join(', ')}`
      : 'no untrusted external-call signal detected inside observation hot path',
    lowLevelExternalCallSignals.length > 0
      ? `low-level external-call signal(s) detected inside observation hot path: ${lowLevelExternalCallSignals.join(', ')}`
      : 'no low-level call/staticcall/callcode signal detected inside observation hot path',
    interfaceCastExternalCallSignals.length > 0
      ? `interface-cast external-call signal(s) detected inside observation hot path: ${interfaceCastExternalCallSignals.join(', ')}`
      : 'no interface-cast external-call signal detected inside observation hot path',
    contractCreationSignals.length > 0
      ? `contract-creation signal(s) detected inside observation hot path: ${contractCreationSignals.join(', ')}`
      : 'no contract-creation signal detected inside observation hot path',
    inlineAssemblySignals.length > 0
      ? 'inline assembly signal detected inside observation hot path; manual review required before local readiness can pass'
      : 'no inline assembly signal detected inside observation hot path',
    usesTxOrigin
      ? 'tx.origin signal detected in hook source; this is forbidden for authorization'
      : 'no tx.origin signal detected in hook source',
    usesBlockTimestamp
      ? 'block.timestamp signal detected in hook source; this is forbidden for hook entropy/authorization'
      : 'no block.timestamp signal detected in hook source',
    usesBlockPrevrandao
      ? 'block.prevrandao signal detected in hook source; observation hook entropy must stay event-derived'
      : 'no block.prevrandao signal detected in hook source',
    usesBlockhash
      ? 'blockhash signal detected in hook source; observation hook entropy must stay event-derived'
      : 'no blockhash signal detected in hook source',
    hardcodedAddressSignals.length > 0
      ? `hardcoded non-zero address literal(s) detected in hook source: ${[...new Set(hardcodedAddressSignals)].join(', ')}`
      : 'no hardcoded non-zero address literal detected in hook source',
    dangerousRuntimeControlSignals.length > 0
      ? `dangerous runtime-control signal(s) detected in hook source: ${dangerousRuntimeControlSignals.join(', ')}`
      : 'no delegatecall or selfdestruct signal detected in hook source',
    payableEntryPointSignals.length > 0
      ? `payable receive/fallback entrypoint(s) detected in hook source: ${payableEntryPointSignals.join(', ')}`
      : 'no payable receive/fallback entrypoint detected in hook source',
    payableFunctionSignals.length > 0
      ? `payable function(s) detected in hook source: ${payableFunctionSignals.join(', ')}`
      : 'no payable function detected in hook source',
    ownerAdminControlSignals.length > 0
      ? `owner/admin-control signal(s) detected in hook source: ${[...new Set(ownerAdminControlSignals)].join(', ')}; review what powers remain before external launch claims`
      : 'no owner/admin-control signal detected in hook source',
    unexpectedOnlyOwnerFunctions.length > 0
      ? `unexpected onlyOwner function(s) detected in hook source: ${unexpectedOnlyOwnerFunctions.join(', ')}`
      : 'bindCanonicalPool is the only owner-gated hook configuration function in the source',
    inheritsBaseHook
      ? 'ExampleV4Hook inherits BaseHook for PoolManager-gated external callback wrappers'
      : 'ExampleV4Hook no longer inherits BaseHook; callback caller verification requires manual review',
    constructorUsesBaseHookPoolManager
      ? 'constructor passes poolManager_ into BaseHook(poolManager_)'
      : 'constructor does not pass poolManager_ into BaseHook(poolManager_)',
    constructorRejectsZeroPoolManager
      ? 'constructor rejects a zero PoolManager address'
      : 'constructor does not visibly reject a zero PoolManager address',
    publicHookCallbackEntryPoints.length > 0
      ? `public/external hook callback entrypoint(s) declared in hook source: ${publicHookCallbackEntryPoints.join(', ')}`
      : 'no public/external hook callback implementations declared in hook source; callbacks remain behind BaseHook wrappers',
    tokenHandlingSignals.length > 0
      ? `token-handling/PoolManager accounting signal(s) detected inside observation hot path: ${tokenHandlingSignals.join(', ')}`
      : 'no token transfer or PoolManager accounting signal detected inside observation hot path',
    hookDataSignals.length > 0
      ? 'hookData signal detected inside observation hot path; custom swap data would need routing review'
      : 'no hookData signal detected inside observation hot path',
    namedHookDataParameterSignals.length > 0
      ? `named hook-data callback parameter(s) detected: ${namedHookDataParameterSignals.join(', ')}`
      : 'hook-data callback parameters remain unnamed; starter routes require no custom swap data',
    namedCallbackSenderParameterSignals.length > 0
      ? `named callback sender/router parameter(s) detected: ${namedCallbackSenderParameterSignals.join(', ')}`
      : 'callback sender/router address parameters remain unnamed; starter routes do not inspect router identity',
    namedAfterSwapParamsSignals.length > 0
      ? `named afterSwap params parameter(s) detected: ${namedAfterSwapParamsSignals.join(', ')}`
      : 'afterSwap SwapParams parameter remains unnamed; starter classifies swaps from final BalanceDelta only',
    senderIdentitySignals.length > 0
      ? 'sender identity signal detected inside observation hot path; router/user identity handling would need explicit routing review'
      : 'no msg.sender or router sender identity signal detected inside observation hot path',
    loopSignals.length > 0
      ? `loop signal(s) detected inside observation hot path: ${loopSignals.join(', ')}`
      : 'no loop signal detected inside observation hot path',
    uncheckedSignals.length > 0
      ? 'unchecked arithmetic block detected inside observation hot path; counter/epoch wrap requires review'
      : 'no unchecked arithmetic block detected inside observation hot path',
    missingEntropyEventFields.length > 0
      ? `_evolveState entropy hash missing MarketEvent field(s): ${missingEntropyEventFields.join(', ')}`
      : '_evolveState entropy hash mixes every MarketEvent discriminator field',
    evolveStateIsPure
      ? '_evolveState remains internal pure; market mapping reads only the normalized event and prior state'
      : '_evolveState is not internal pure; customizable mapping could read live chain state',
    callbacksMissingPoolKeyValidation.length > 0
      ? `callback(s) missing full PoolKey validation: ${callbacksMissingPoolKeyValidation.join(', ')}`
      : 'all enabled observation callbacks call _validatePoolKey(key)',
    callbacksWithLatePoolKeyValidation.length > 0
      ? `callback(s) validate PoolKey after observation read/state write: ${callbacksWithLatePoolKeyValidation.join(', ')}`
      : 'all enabled observation callbacks validate PoolKey before observation reads/state writes',
    callbacksMissingCurrentTickRead.length > 0
      ? `callback(s) missing current PoolManager.getSlot0(key.toId()) tick read: ${callbacksMissingCurrentTickRead.join(', ')}`
      : 'swap and liquidity observation callbacks read the current tick from PoolManager.getSlot0(key.toId())',
    callbacksWithTickReadBeforePoolKeyValidation.length > 0
      ? `callback(s) read current tick before PoolKey validation: ${callbacksWithTickReadBeforePoolKeyValidation.join(', ')}`
      : 'swap and liquidity callbacks read the current tick only after PoolKey validation',
    missingPoolKeyValidatorChecks.length > 0
      ? `_validatePoolKey canonical identity check(s) missing: ${missingPoolKeyValidatorChecks.join('; ')}`
      : '_validatePoolKey checks hook address, bound flag, PoolId, both currencies, fee, and tick spacing',
    validatePoolKeyChecksHookAddressFirst
      ? '_validatePoolKey rejects wrong key.hooks before deriving the PoolId'
      : '_validatePoolKey does not reject wrong key.hooks before PoolId derivation',
    afterInitializeGuardsPriceBeforeStateWrite
      ? 'afterInitialize rejects an unexpected opening sqrtPriceX96/tick before state writes'
      : 'afterInitialize missing expected opening-price guard before state writes',
    afterInitializeReturnsSelector
      ? 'afterInitialize returns the expected BaseHook.afterInitialize.selector'
      : 'afterInitialize no longer returns the expected BaseHook.afterInitialize.selector',
    afterSwapReturnsZeroDelta && afterAddLiquidityReturnsZeroDelta
      ? 'afterSwap and afterAddLiquidity return zero deltas'
      : 'one or more observation callbacks no longer returns the expected zero delta',
    'composite source risk is an automated heuristic for review triage, not an audit verdict',
  ],
  releasePacketDiscipline: {
    submissionStatus: 'not-submitted',
    note: 'This is a local static readiness check only. It is not an audit, deployment proof, Hooklist listing, routing approval, or competition acceptance.',
  },
  checklist: [
    { item: 'Observation-only permissions match afterInitialize + afterAddLiquidity + afterSwap', pass: permissionMask === 0x1440 },
    { item: 'No beforeSwap / remove-liquidity / return-delta hook powers enabled', pass: returnDeltaFlags.length === 0 && !permissions.beforeSwap && !permissions.beforeRemoveLiquidity },
    { item: 'Permission score stays in low/medium self-review band before external launch claims', pass: permissionRiskScore <= 5 },
    { item: 'Composite source risk score remains below high-risk band for local experiment packaging', pass: sourceRiskScore.total <= 12 },
    { item: 'No untrusted external-call signal detected in observation callbacks or _evolveState', pass: untrustedExternalCallSignals.length === 0 },
    { item: 'No interface-cast external-call signal detected in observation callbacks or _evolveState', pass: interfaceCastExternalCallSignals.length === 0 },
    { item: 'No low-level call/staticcall/callcode signal detected in observation callbacks or _evolveState', pass: lowLevelExternalCallSignals.length === 0 },
    { item: 'No contract creation detected in observation callbacks or _evolveState', pass: contractCreationSignals.length === 0 },
    { item: 'No inline assembly detected in observation callbacks or _evolveState', pass: inlineAssemblySignals.length === 0 },
    { item: 'No tx.origin authorization signal detected in hook source', pass: !usesTxOrigin },
    { item: 'No block.timestamp signal detected in hook source', pass: !usesBlockTimestamp },
    { item: 'No block.prevrandao randomness signal detected in hook source', pass: !usesBlockPrevrandao },
    { item: 'No blockhash randomness signal detected in hook source', pass: !usesBlockhash },
    { item: 'No delegatecall or selfdestruct signal detected in hook source', pass: dangerousRuntimeControlSignals.length === 0 },
    { item: 'No payable receive/fallback entrypoint detected in hook source', pass: payableEntryPointSignals.length === 0 },
    { item: 'No payable function detected in hook source', pass: payableFunctionSignals.length === 0 },
    { item: 'Owner/admin-control powers are visible in the source-risk score for human review', pass: true },
    { item: 'bindCanonicalPool is the only owner-gated hook configuration function declared by the hook', pass: unexpectedOnlyOwnerFunctions.length === 0 },
    { item: 'Hook inherits BaseHook for PoolManager caller verification', pass: inheritsBaseHook },
    { item: 'Constructor wires poolManager_ into BaseHook(poolManager_)', pass: constructorUsesBaseHookPoolManager },
    { item: 'Constructor rejects a zero PoolManager address', pass: constructorRejectsZeroPoolManager },
    { item: 'Constructor rejects a zero initial owner address', pass: constructorRejectsZeroInitialOwner },
    { item: 'No public/external hook callback implementation bypasses BaseHook PoolManager-gated wrappers', pass: publicHookCallbackEntryPoints.length === 0 },
    { item: 'No token transfer or PoolManager accounting signal detected in observation callbacks or _evolveState', pass: tokenHandlingSignals.length === 0 },
    { item: 'No hookData dependency in observation callbacks or _evolveState', pass: hookDataSignals.length === 0 },
    { item: 'Hook-data callback parameters remain unnamed to avoid custom routing-data dependencies', pass: namedHookDataParameterSignals.length === 0 },
    { item: 'Callback sender/router address parameters remain unnamed to avoid identity/routing drift', pass: namedCallbackSenderParameterSignals.length === 0 },
    { item: 'afterSwap SwapParams parameter remains unnamed so classification uses final BalanceDelta, not swap intent fields', pass: namedAfterSwapParamsSignals.length === 0 },
    { item: 'No msg.sender/router sender identity dependency in observation callbacks or _evolveState', pass: senderIdentitySignals.length === 0 },
    { item: 'No loop signal in observation callbacks or _evolveState', pass: loopSignals.length === 0 },
    { item: 'No unchecked arithmetic block in observation callbacks or _evolveState', pass: uncheckedSignals.length === 0 },
    { item: 'Entropy hash mixes every normalized MarketEvent discriminator field', pass: entropyAbiEncodeMatch && missingEntropyEventFields.length === 0 },
    { item: '_evolveState stays internal pure and cannot read live chain state directly', pass: evolveStateIsPure },
    { item: 'All enabled observation callbacks validate the full PoolKey before writing state', pass: callbacksMissingPoolKeyValidation.length === 0 },
    { item: 'All enabled observation callbacks validate the full PoolKey before observation reads or state writes', pass: callbacksWithLatePoolKeyValidation.length === 0 },
    { item: 'Swap and liquidity callbacks read the current tick from PoolManager after validation', pass: callbacksMissingCurrentTickRead.length === 0 && callbacksWithTickReadBeforePoolKeyValidation.length === 0 },
    { item: '_validatePoolKey pins hook address, bound PoolId, both currencies, fee, and tick spacing', pass: missingPoolKeyValidatorChecks.length === 0 },
    { item: '_validatePoolKey rejects a wrong hooks field before deriving PoolId', pass: validatePoolKeyChecksHookAddressFirst },
    { item: 'afterInitialize rejects unexpected opening price before writing market state', pass: afterInitializeGuardsPriceBeforeStateWrite },
    { item: 'afterInitialize returns the expected selector', pass: afterInitializeReturnsSelector },
    { item: 'Observation callbacks return zero deltas only', pass: afterSwapReturnsZeroDelta && afterAddLiquidityReturnsZeroDelta },
    { item: 'External current competition rules still require separate public-source verification before any submission wording', pass: true },
  ],
};

console.log(JSON.stringify(checks, null, 2));

if (errors.length > 0) {
  console.error(`\nHook risk check failed:\n- ${errors.join('\n- ')}`);
  process.exit(1);
}

if (permissionRiskScore > 5) {
  console.error(`\nHook permission risk score ${permissionRiskScore} exceeds low band; keep professional review language in public docs.`);
  process.exit(1);
}

if (sourceRiskScore.total > 12) {
  console.error(`\nComposite source risk score ${sourceRiskScore.total} is ${sourceRiskBand}; local readiness packet should not pass without deeper review.`);
  process.exit(1);
}
