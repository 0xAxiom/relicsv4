#!/usr/bin/env node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = resolve(repoRoot, 'src', 'ExampleV4Hook.sol');
const riskScript = resolve(repoRoot, 'scripts', 'check-hook-risk.mjs');
const source = readFileSync(sourcePath, 'utf8');
const tempDir = mkdtempSync(join(tmpdir(), 'relics-hook-risk-'));

function writeFixture(name, content) {
  const path = join(tempDir, `${name}.sol`);
  writeFileSync(path, content);
  return path;
}

function runRisk(hookSource) {
  return spawnSync(process.execPath, [riskScript, '--hook-source', hookSource], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

function expect(condition, message, details = '') {
  if (!condition) {
    console.error(`Hook risk fixture check failed: ${message}`);
    if (details) console.error(details);
    process.exit(1);
  }
}

function mutateOnce(label, from, to) {
  expect(source.includes(from), `fixture mutation anchor missing for ${label}`);
  return source.replace(from, to);
}

const expectedPermissions = {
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

function permissionDriftFixture(name, expectedValue) {
  const fromWithComma = `${name}: ${expectedValue},`;
  const fromTerminal = `${name}: ${expectedValue}`;
  const hasComma = source.includes(fromWithComma);
  const from = hasComma ? fromWithComma : fromTerminal;
  const to = hasComma ? `${name}: ${!expectedValue},` : `${name}: ${!expectedValue}`;
  return {
    name: `${name}-drift-rejected`,
    path: writeFixture(`${name}-drift-rejected`, mutateOnce(name, from, to)),
    shouldPass: false,
    mustInclude: `${name}=${!expectedValue} but expected ${expectedValue}`,
  };
}

const fixtures = [
  {
    name: 'current-source-passes',
    path: sourcePath,
    shouldPass: true,
    mustInclude: '"actualMask": "0x1440"',
  },
  ...Object.entries(expectedPermissions).map(([name, expectedValue]) =>
    permissionDriftFixture(name, expectedValue),
  ),
  {
    name: 'tx-origin-rejected',
    path: writeFixture(
      'tx-origin-rejected',
      mutateOnce(
        'tx-origin guard',
        'function getMarketState() external view returns (MarketState memory) {',
        'function unsafeOriginProbe() external view returns (address) { return tx.origin; }\n\n    function getMarketState() external view returns (MarketState memory) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'tx.origin authorization signal detected',
  },
  {
    name: 'block-timestamp-rejected',
    path: writeFixture(
      'block-timestamp-rejected',
      mutateOnce(
        'block timestamp guard',
        'function getMarketState() external view returns (MarketState memory) {',
        'function unsafeTimestampProbe() external view returns (uint256) { return block.timestamp; }\n\n    function getMarketState() external view returns (MarketState memory) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'block.timestamp signal detected',
  },
  {
    name: 'block-prevrandao-rejected',
    path: writeFixture(
      'block-prevrandao-rejected',
      mutateOnce(
        'block prevrandao guard',
        'function getMarketState() external view returns (MarketState memory) {',
        'function unsafePrevrandaoProbe() external view returns (uint256) { return block.prevrandao; }\n\n    function getMarketState() external view returns (MarketState memory) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'block.prevrandao signal detected',
  },
  {
    name: 'blockhash-rejected',
    path: writeFixture(
      'blockhash-rejected',
      mutateOnce(
        'blockhash guard',
        'function getMarketState() external view returns (MarketState memory) {',
        'function unsafeBlockhashProbe() external view returns (bytes32) { return blockhash(block.number - 1); }\n\n    function getMarketState() external view returns (MarketState memory) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'blockhash signal detected',
  },
  {
    name: 'hardcoded-address-rejected',
    path: writeFixture(
      'hardcoded-address-rejected',
      mutateOnce(
        'hardcoded address guard',
        'function getMarketState() external view returns (MarketState memory) {',
        'address private constant UNSAFE_TARGET = 0x1111111111111111111111111111111111111111;\n\n    function getMarketState() external view returns (MarketState memory) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'hardcoded non-zero address literal(s) detected',
  },
  {
    name: 'delegatecall-rejected',
    path: writeFixture(
      'delegatecall-rejected',
      mutateOnce(
        'delegatecall guard',
        'function getMarketState() external view returns (MarketState memory) {',
        'function unsafeDelegatecallProbe(address target) external returns (bool ok) { (ok,) = target.delegatecall(""); }\n\n    function getMarketState() external view returns (MarketState memory) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'dangerous runtime-control signal detected in hook source',
  },
  {
    name: 'selfdestruct-rejected',
    path: writeFixture(
      'selfdestruct-rejected',
      mutateOnce(
        'selfdestruct guard',
        'function getMarketState() external view returns (MarketState memory) {',
        'function unsafeSelfdestructProbe(address payable recipient) external { selfdestruct(recipient); }\n\n    function getMarketState() external view returns (MarketState memory) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'dangerous runtime-control signal detected in hook source',
  },
  {
    name: 'payable-receive-rejected',
    path: writeFixture(
      'payable-receive-rejected',
      mutateOnce(
        'payable receive guard',
        'function getMarketState() external view returns (MarketState memory) {',
        'receive() external payable {}\n\n    function getMarketState() external view returns (MarketState memory) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'payable receive/fallback entrypoint detected in hook source',
  },
  {
    name: 'payable-fallback-rejected',
    path: writeFixture(
      'payable-fallback-rejected',
      mutateOnce(
        'payable fallback guard',
        'function getMarketState() external view returns (MarketState memory) {',
        'fallback() external payable {}\n\n    function getMarketState() external view returns (MarketState memory) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'payable receive/fallback entrypoint detected in hook source',
  },
  {
    name: 'payable-function-rejected',
    path: writeFixture(
      'payable-function-rejected',
      mutateOnce(
        'payable function guard',
        'function getMarketState() external view returns (MarketState memory) {',
        'function unsafePayableProbe() external payable returns (uint256) { return msg.value; }\n\n    function getMarketState() external view returns (MarketState memory) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'payable function detected in hook source',
  },
  {
    name: 'unexpected-only-owner-function-rejected',
    path: writeFixture(
      'unexpected-only-owner-function-rejected',
      mutateOnce(
        'unexpected onlyOwner function guard',
        'function getMarketState() external view returns (MarketState memory) {',
        'function unsafeOwnerTuning() external onlyOwner { _state.epoch = 99; }\n\n    function getMarketState() external view returns (MarketState memory) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'unexpected onlyOwner function(s) detected in hook source',
  },
  {
    name: 'missing-basehook-inheritance-rejected',
    path: writeFixture(
      'missing-basehook-inheritance-rejected',
      mutateOnce(
        'BaseHook inheritance guard',
        'contract ExampleV4Hook is BaseHook, Ownable, IExampleHook {',
        'contract ExampleV4Hook is Ownable, IExampleHook {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'ExampleV4Hook must inherit BaseHook so external callbacks remain PoolManager-gated',
  },
  {
    name: 'constructor-basehook-poolmanager-wiring-rejected',
    path: writeFixture(
      'constructor-basehook-poolmanager-wiring-rejected',
      mutateOnce(
        'BaseHook constructor wiring guard',
        '        BaseHook(poolManager_)\n        Ownable(initialOwner)',
        '        BaseHook(IPoolManager(address(0xBEEF)))\n        Ownable(initialOwner)',
      ),
    ),
    shouldPass: false,
    mustInclude: 'constructor must pass poolManager_ into BaseHook(poolManager_) for PoolManager caller verification',
  },
  {
    name: 'constructor-zero-poolmanager-guard-rejected',
    path: writeFixture(
      'constructor-zero-poolmanager-guard-rejected',
      mutateOnce(
        'zero PoolManager constructor guard',
        '        if (\n            address(poolManager_) == address(0) || artToken_ == address(0)\n                || initialOwner == address(0)\n        ) revert ZeroAddress();',
        '        if (\n            artToken_ == address(0) || initialOwner == address(0)\n        ) revert ZeroAddress();',
      ),
    ),
    shouldPass: false,
    mustInclude: 'constructor must reject a zero PoolManager address before hook use',
  },
  {
    name: 'constructor-zero-owner-guard-rejected',
    path: writeFixture(
      'constructor-zero-owner-guard-rejected',
      mutateOnce(
        'zero owner constructor guard',
        '        if (\n            address(poolManager_) == address(0) || artToken_ == address(0)\n                || initialOwner == address(0)\n        ) revert ZeroAddress();',
        '        if (\n            address(poolManager_) == address(0) || artToken_ == address(0)\n        ) revert ZeroAddress();',
      ),
    ),
    shouldPass: false,
    mustInclude: 'constructor must reject a zero initial owner address before hook use',
  },
  {
    name: 'public-callback-entrypoint-rejected',
    path: writeFixture(
      'public-callback-entrypoint-rejected',
      mutateOnce(
        'public callback entrypoint guard',
        'function getMarketState() external view returns (MarketState memory) {',
        'function afterSwap() external pure returns (bytes4) { return BaseHook.afterSwap.selector; }\n\n    function getMarketState() external view returns (MarketState memory) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'public/external hook callback entrypoint(s) declared in hook source',
  },
  {
    name: 'callback-token-handling-rejected',
    path: writeFixture(
      'callback-token-handling-rejected',
      mutateOnce(
        'callback token handling guard',
        '_state = _evolveState(_state, e);\n        emit SwapObserved',
        'IERC20(artToken).transfer(address(0), 1);\n        _state = _evolveState(_state, e);\n        emit SwapObserved',
      ),
    ),
    shouldPass: false,
    mustInclude: 'token-handling/PoolManager accounting signal detected inside observation hot path',
  },
  {
    name: 'callback-poolmanager-accounting-rejected',
    path: writeFixture(
      'callback-poolmanager-accounting-rejected',
      mutateOnce(
        'callback PoolManager accounting guard',
        '_state = _evolveState(_state, e);\n        emit SwapObserved',
        'poolManager.clear(Currency.wrap(address(0)), 1);\n        _state = _evolveState(_state, e);\n        emit SwapObserved',
      ),
    ),
    shouldPass: false,
    mustInclude: 'token-handling/PoolManager accounting signal detected inside observation hot path',
  },
  {
    name: 'callback-hookdata-dependency-rejected',
    path: writeFixture(
      'callback-hookdata-dependency-rejected',
      mutateOnce(
        'callback hookData guard',
        '        bytes calldata\n    )\n        internal\n        override\n        returns (bytes4, int128)\n    {\n        _validatePoolKey(key);',
        '        bytes calldata hookData\n    )\n        internal\n        override\n        returns (bytes4, int128)\n    {\n        _validatePoolKey(key);\n        bytes32 customSwapDataHash = keccak256(hookData);\n        customSwapDataHash;',
      ),
    ),
    shouldPass: false,
    mustInclude: 'hookData signal detected inside observation hot path',
  },
  {
    name: 'named-custom-hookdata-parameter-rejected',
    path: writeFixture(
      'named-custom-hookdata-parameter-rejected',
      mutateOnce(
        'named hook-data parameter guard',
        '        bytes calldata\n    )\n        internal\n        override\n        returns (bytes4, int128)\n    {\n        _validatePoolKey(key);',
        '        bytes calldata customRouteData\n    )\n        internal\n        override\n        returns (bytes4, int128)\n    {\n        _validatePoolKey(key);',
      ),
    ),
    shouldPass: false,
    mustInclude: 'named hook-data callback parameter detected',
  },
  {
    name: 'named-callback-sender-parameter-rejected',
    path: writeFixture(
      'named-callback-sender-parameter-rejected',
      mutateOnce(
        'named callback sender parameter guard',
        'function _afterSwap(\n        address,\n        PoolKey calldata key,',
        'function _afterSwap(\n        address router,\n        PoolKey calldata key,',
      ),
    ),
    shouldPass: false,
    mustInclude: 'named callback sender/router parameter detected',
  },
  {
    name: 'named-after-swap-params-rejected',
    path: writeFixture(
      'named-after-swap-params-rejected',
      mutateOnce(
        'named afterSwap params guard',
        '        SwapParams calldata,\n        BalanceDelta delta,',
        '        SwapParams calldata params,\n        BalanceDelta delta,',
      ),
    ),
    shouldPass: false,
    mustInclude: 'named afterSwap params parameter detected',
  },
  {
    name: 'callback-sender-identity-rejected',
    path: writeFixture(
      'callback-sender-identity-rejected',
      mutateOnce(
        'callback sender identity guard',
        '        bytes calldata\n    )\n        internal\n        override\n        returns (bytes4, int128)\n    {\n        _validatePoolKey(key);',
        '        bytes calldata\n    )\n        internal\n        override\n        returns (bytes4, int128)\n    {\n        address sender = msg.sender;\n        if (sender == address(0)) revert ZeroAddress();\n        _validatePoolKey(key);',
      ),
    ),
    shouldPass: false,
    mustInclude: 'sender identity signal detected inside observation hot path',
  },
  {
    name: 'callback-loop-rejected',
    path: writeFixture(
      'callback-loop-rejected',
      mutateOnce(
        'callback loop guard',
        '_state = _evolveState(_state, e);\n        emit SwapObserved',
        'for (uint256 i = 0; i < 2; ++i) {\n            _state.entropy = keccak256(abi.encode(_state.entropy, i));\n        }\n        _state = _evolveState(_state, e);\n        emit SwapObserved',
      ),
    ),
    shouldPass: false,
    mustInclude: 'loop signal detected inside observation hot path',
  },
  {
    name: 'mapping-loop-rejected',
    path: writeFixture(
      'mapping-loop-rejected',
      mutateOnce(
        'mapping loop guard',
        '        // --- counts + volume ---\n        if (e.isSwap) {',
        '        for (uint256 i = 0; i < 2; ++i) {\n            s.entropy = keccak256(abi.encode(s.entropy, i));\n        }\n\n        // --- counts + volume ---\n        if (e.isSwap) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'loop signal detected inside observation hot path',
  },
  {
    name: 'mapping-unchecked-arithmetic-rejected',
    path: writeFixture(
      'mapping-unchecked-arithmetic-rejected',
      mutateOnce(
        'mapping unchecked arithmetic guard',
        '        // --- counts + volume ---\n        if (e.isSwap) {',
        '        unchecked {\n            s.swapCount++;\n        }\n\n        // --- counts + volume ---\n        if (e.isSwap) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'unchecked arithmetic block detected inside observation hot path',
  },
  {
    name: 'mapping-entropy-missing-liquidity-delta-rejected',
    path: writeFixture(
      'mapping-entropy-missing-liquidity-delta-rejected',
      mutateOnce(
        'mapping entropy liquidity delta guard',
        '                s.entropy, e.isSwap, e.isBuy, e.volume, e.liquidityDelta, e.tick, e.observationBlock\n            )',
        '                s.entropy, e.isSwap, e.isBuy, e.volume, e.tick, e.observationBlock\n            )',
      ),
    ),
    shouldPass: false,
    mustInclude: '_evolveState entropy hash missing MarketEvent field(s): liquidityDelta',
  },
  {
    name: 'mapping-non-pure-rejected',
    path: writeFixture(
      'mapping-non-pure-rejected',
      mutateOnce(
        'mapping pure guard',
        '        internal\n        pure\n        returns (MarketState memory)',
        '        internal\n        view\n        returns (MarketState memory)',
      ),
    ),
    shouldPass: false,
    mustInclude: '_evolveState must remain internal pure',
  },
  {
    name: 'mapping-external-call-rejected',
    path: writeFixture(
      'mapping-external-call-rejected',
      mutateOnce(
        'mapping external-call guard',
        '        // --- counts + volume ---\n        if (e.isSwap) {',
        '        poolManager.getLiquidity(key.toId());\n\n        // --- counts + volume ---\n        if (e.isSwap) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'untrusted/external-call signal detected inside observation hot path: poolManager.getLiquidity',
  },
  {
    name: 'mapping-interface-cast-external-call-rejected',
    path: writeFixture(
      'mapping-interface-cast-external-call-rejected',
      mutateOnce(
        'mapping interface-cast external-call guard',
        '        // --- counts + volume ---\n        if (e.isSwap) {',
        '        IExampleToken(artToken).activeHolderCount();\n\n        // --- counts + volume ---\n        if (e.isSwap) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'interface-cast external-call signal detected inside observation hot path: IExampleToken(…).activeHolderCount',
  },
  {
    name: 'mapping-low-level-call-with-value-rejected',
    path: writeFixture(
      'mapping-low-level-call-with-value-rejected',
      mutateOnce(
        'mapping low-level call guard',
        '        // --- counts + volume ---\n        if (e.isSwap) {',
        '        (bool ok,) = address(0xBEEF).call{value: 0}("");\n        ok;\n\n        // --- counts + volume ---\n        if (e.isSwap) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'low-level external-call signal detected inside observation hot path: call',
  },
  {
    name: 'mapping-low-level-staticcall-rejected',
    path: writeFixture(
      'mapping-low-level-staticcall-rejected',
      mutateOnce(
        'mapping staticcall guard',
        '        // --- counts + volume ---\n        if (e.isSwap) {',
        '        (bool ok,) = address(0xBEEF).staticcall("");\n        ok;\n\n        // --- counts + volume ---\n        if (e.isSwap) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'low-level external-call signal detected inside observation hot path: staticcall',
  },
  {
    name: 'mapping-low-level-callcode-rejected',
    path: writeFixture(
      'mapping-low-level-callcode-rejected',
      mutateOnce(
        'mapping callcode guard',
        '        // --- counts + volume ---\n        if (e.isSwap) {',
        '        (bool ok,) = address(0xBEEF).callcode("");\n        ok;\n\n        // --- counts + volume ---\n        if (e.isSwap) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'low-level external-call signal detected inside observation hot path: callcode',
  },
  {
    name: 'mapping-contract-creation-rejected',
    path: writeFixture(
      'mapping-contract-creation-rejected',
      mutateOnce(
        'mapping contract creation guard',
        '        // --- counts + volume ---\n        if (e.isSwap) {',
        '        new ExampleV4Hook(poolManager, artToken, address(0xBEEF));\n\n        // --- counts + volume ---\n        if (e.isSwap) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'contract-creation signal detected inside observation hot path',
  },
  {
    name: 'mapping-inline-assembly-rejected',
    path: writeFixture(
      'mapping-inline-assembly-rejected',
      mutateOnce(
        'mapping inline assembly guard',
        '        // --- counts + volume ---\n        if (e.isSwap) {',
        '        assembly {\n            let scratch := 0\n            scratch := add(scratch, 1)\n        }\n\n        // --- counts + volume ---\n        if (e.isSwap) {',
      ),
    ),
    shouldPass: false,
    mustInclude: 'inline assembly signal detected inside observation hot path',
  },
  {
    name: 'missing-poolkey-validation-rejected',
    path: writeFixture(
      'missing-poolkey-validation-rejected',
      mutateOnce(
        'callback PoolKey validation guard',
        '        _validatePoolKey(key);\n        (, int24 tick,,) = poolManager.getSlot0(key.toId());',
        '        (, int24 tick,,) = poolManager.getSlot0(key.toId());',
      ),
    ),
    shouldPass: false,
    mustInclude: 'callback(s) missing full PoolKey validation',
  },
  {
    name: 'late-poolkey-validation-rejected',
    path: writeFixture(
      'late-poolkey-validation-rejected',
      mutateOnce(
        'late PoolKey validation guard',
        '        _validatePoolKey(key);\n        (, int24 tick,,) = poolManager.getSlot0(key.toId());',
        '        (, int24 tick,,) = poolManager.getSlot0(key.toId());\n        _validatePoolKey(key);',
      ),
    ),
    shouldPass: false,
    mustInclude: 'callback(s) validate PoolKey after observation read/state write',
  },
  {
    name: 'missing-current-tick-read-rejected',
    path: writeFixture(
      'missing-current-tick-read-rejected',
      mutateOnce(
        'current tick read guard',
        '        (, int24 tick,,) = poolManager.getSlot0(key.toId());\n\n        // v4 deltas are from the swapper',
        '        int24 tick = 0;\n\n        // v4 deltas are from the swapper',
      ),
    ),
    shouldPass: false,
    mustInclude: 'callback(s) missing current PoolManager.getSlot0(key.toId()) tick read',
  },
  {
    name: 'tick-read-before-validation-rejected',
    path: writeFixture(
      'tick-read-before-validation-rejected',
      mutateOnce(
        'tick read ordering guard',
        '        _validatePoolKey(key);\n        (, int24 tick,,) = poolManager.getSlot0(key.toId());',
        '        (, int24 tick,,) = poolManager.getSlot0(key.toId());\n        _validatePoolKey(key);',
      ),
    ),
    shouldPass: false,
    mustInclude: 'callback(s) validate PoolKey after observation read/state write',
  },
  {
    name: 'poolkey-validator-missing-hook-address-rejected',
    path: writeFixture(
      'poolkey-validator-missing-hook-address-rejected',
      mutateOnce(
        'PoolKey hook-address guard',
        '        if (address(key.hooks) != address(this)) revert HookAddressMismatch();\n        bytes32 poolId = PoolId.unwrap(key.toId());',
        '        bytes32 poolId = PoolId.unwrap(key.toId());',
      ),
    ),
    shouldPass: false,
    mustInclude: '_validatePoolKey canonical identity check(s) missing',
  },
  {
    name: 'poolkey-validator-late-hook-address-rejected',
    path: writeFixture(
      'poolkey-validator-late-hook-address-rejected',
      mutateOnce(
        'PoolKey hook-address ordering guard',
        '        if (address(key.hooks) != address(this)) revert HookAddressMismatch();\n        bytes32 poolId = PoolId.unwrap(key.toId());',
        '        bytes32 poolId = PoolId.unwrap(key.toId());\n        if (address(key.hooks) != address(this)) revert HookAddressMismatch();',
      ),
    ),
    shouldPass: false,
    mustInclude: '_validatePoolKey must reject a wrong key.hooks address before deriving or accepting the PoolId',
  },
  {
    name: 'poolkey-validator-missing-bound-flag-rejected',
    path: writeFixture(
      'poolkey-validator-missing-bound-flag-rejected',
      mutateOnce(
        'PoolKey bound-flag guard',
        '            !isPoolBound || poolId != canonicalPoolId',
        '            poolId != canonicalPoolId',
      ),
    ),
    shouldPass: false,
    mustInclude: '_validatePoolKey canonical identity check(s) missing',
  },
  {
    name: 'poolkey-validator-missing-currency0-rejected',
    path: writeFixture(
      'poolkey-validator-missing-currency0-rejected',
      mutateOnce(
        'PoolKey currency0 guard',
        ' || Currency.unwrap(key.currency0) != currency0\n                || Currency.unwrap(key.currency1) != currency1',
        ' || Currency.unwrap(key.currency1) != currency1',
      ),
    ),
    shouldPass: false,
    mustInclude: '_validatePoolKey canonical identity check(s) missing',
  },
  {
    name: 'poolkey-validator-missing-currency1-rejected',
    path: writeFixture(
      'poolkey-validator-missing-currency1-rejected',
      mutateOnce(
        'PoolKey currency1 guard',
        '                || Currency.unwrap(key.currency1) != currency1 || key.fee != poolFee',
        '                || key.fee != poolFee',
      ),
    ),
    shouldPass: false,
    mustInclude: '_validatePoolKey canonical identity check(s) missing',
  },
  {
    name: 'poolkey-validator-missing-fee-rejected',
    path: writeFixture(
      'poolkey-validator-missing-fee-rejected',
      mutateOnce(
        'PoolKey fee guard',
        ' || key.fee != poolFee\n                || key.tickSpacing != poolTickSpacing',
        ' || key.tickSpacing != poolTickSpacing',
      ),
    ),
    shouldPass: false,
    mustInclude: '_validatePoolKey canonical identity check(s) missing',
  },
  {
    name: 'poolkey-validator-missing-tick-spacing-rejected',
    path: writeFixture(
      'poolkey-validator-missing-tick-spacing-rejected',
      mutateOnce(
        'PoolKey tick spacing guard',
        '                || key.tickSpacing != poolTickSpacing\n        ) {',
        '\n        ) {',
      ),
    ),
    shouldPass: false,
    mustInclude: '_validatePoolKey canonical identity check(s) missing',
  },
  {
    name: 'missing-initial-price-guard-rejected',
    path: writeFixture(
      'missing-initial-price-guard-rejected',
      mutateOnce(
        'afterInitialize initial price guard',
        '        if (sqrtPriceX96 != expectedSqrtPriceX96 || tick != expectedInitialTick) {\n            revert UnexpectedInitialPrice(\n                expectedSqrtPriceX96, sqrtPriceX96, expectedInitialTick, tick\n            );\n        }\n        _state.lastTick = tick;',
        '        _state.lastTick = tick;',
      ),
    ),
    shouldPass: false,
    mustInclude: '_afterInitialize must reject unexpected sqrtPriceX96/tick before writing market state',
  },
  {
    name: 'late-initial-price-guard-rejected',
    path: writeFixture(
      'late-initial-price-guard-rejected',
      mutateOnce(
        'afterInitialize late price guard',
        '        if (sqrtPriceX96 != expectedSqrtPriceX96 || tick != expectedInitialTick) {\n            revert UnexpectedInitialPrice(\n                expectedSqrtPriceX96, sqrtPriceX96, expectedInitialTick, tick\n            );\n        }\n        _state.lastTick = tick;',
        '        _state.lastTick = tick;\n        if (sqrtPriceX96 != expectedSqrtPriceX96 || tick != expectedInitialTick) {\n            revert UnexpectedInitialPrice(\n                expectedSqrtPriceX96, sqrtPriceX96, expectedInitialTick, tick\n            );\n        }',
      ),
    ),
    shouldPass: false,
    mustInclude: '_afterInitialize must reject unexpected sqrtPriceX96/tick before writing market state',
  },
  {
    name: 'after-initialize-wrong-selector-rejected',
    path: writeFixture(
      'after-initialize-wrong-selector-rejected',
      mutateOnce(
        'afterInitialize selector guard',
        '        return BaseHook.afterInitialize.selector;',
        '        return BaseHook.afterSwap.selector;',
      ),
    ),
    shouldPass: false,
    mustInclude: '_afterInitialize must return BaseHook.afterInitialize.selector',
  },
  {
    name: 'after-swap-nonzero-delta-rejected',
    path: writeFixture(
      'after-swap-nonzero-delta-rejected',
      mutateOnce(
        'afterSwap zero delta guard',
        '        return (BaseHook.afterSwap.selector, 0);',
        '        return (BaseHook.afterSwap.selector, 1);',
      ),
    ),
    shouldPass: false,
    mustInclude: '_afterSwap must return BaseHook.afterSwap.selector with zero int128 delta',
  },
  {
    name: 'after-add-liquidity-nonzero-delta-rejected',
    path: writeFixture(
      'after-add-liquidity-nonzero-delta-rejected',
      mutateOnce(
        'afterAddLiquidity zero delta guard',
        '        return (BaseHook.afterAddLiquidity.selector, BalanceDeltaLibrary.ZERO_DELTA);',
        '        return (BaseHook.afterAddLiquidity.selector, BalanceDelta.wrap(1));',
      ),
    ),
    shouldPass: false,
    mustInclude: '_afterAddLiquidity must return BaseHook.afterAddLiquidity.selector with BalanceDeltaLibrary.ZERO_DELTA',
  },
];

try {
  const results = fixtures.map((fixture) => {
    const result = runRisk(fixture.path);
    const combined = `${result.stdout}\n${result.stderr}`;
    const passed = result.status === 0;
    expect(
      passed === fixture.shouldPass,
      `${fixture.name} expected ${fixture.shouldPass ? 'pass' : 'fail'} but exit was ${result.status}`,
      combined,
    );
    expect(
      combined.includes(fixture.mustInclude),
      `${fixture.name} output missing ${JSON.stringify(fixture.mustInclude)}`,
      combined,
    );
    return {
      name: fixture.name,
      status: result.status,
      verdict: fixture.shouldPass ? 'accepted' : 'rejected',
    };
  });

  console.log('Hook risk fixture checks passed');
  for (const result of results) {
    console.log(`- ${result.name}: ${result.verdict} (exit ${result.status})`);
  }
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
