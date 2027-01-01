# 04 — The hook in detail (`ExampleV4Hook`)

`ExampleV4Hook` extends OpenZeppelin's `uniswap-hooks` `BaseHook`. It observes one canonical pool
and maintains a compact `MarketState` struct used purely as **art entropy**.

## Declared permissions

```solidity
function getHookPermissions() public pure override returns (Hooks.Permissions memory) {
    return Hooks.Permissions({
        afterInitialize: true,
        afterAddLiquidity: true,
        afterSwap: true,
        // everything else false, including every return-delta flag
        ...
    });
}
```

`BaseHook`'s constructor calls `Hooks.validateHookPermissions(this, getHookPermissions())`,
which reverts unless the deployed address carries exactly these bits (`0x1440`). That is why a
plain `new ExampleV4Hook(...)` almost always reverts and you must deploy via a mined CREATE2 salt.
The constructor also rejects zero addresses for the PoolManager, art token, or initial owner. A
zero owner would make the one-shot `bindCanonicalPool` configuration step unreachable, leaving an
otherwise valid hook unusable.
The unit suite pins the explicit permission struct and verifies that the three enabled external
observation callbacks revert with `BaseHook.NotPoolManager` when called directly instead of through
the PoolManager. `npm run hook:risk` also parses the source permission struct, recomputes the
`0x1440` mask, and fails closed if any return-delta or higher-risk callback is accidentally enabled.

## One-shot binding, before initialize

```solidity
function bindCanonicalPool(bytes32 poolId, address c0, address c1, uint24 fee,
    int24 tickSpacing, uint160 expectedSqrtPriceX96, int24 expectedInitialTick) external onlyOwner
```

- Callable **once** (`CanonicalPoolAlreadyBound` otherwise).
- Records the full PoolKey identity **and** the exact opening price you intend.
- Requires canonical v4 currency ordering (`currency0 < currency1`) before any binding state is
  written, so an inverted hand-copied PoolKey cannot become the stored launch identity.
- Requires a positive `tickSpacing` no larger than `type(int16).max`, matching the PoolManager's
  `initialize` bounds, so a one-shot bind cannot store a PoolKey that v4 would reject later.
- Derives the opening tick from `expectedSqrtPriceX96` and rejects a mismatched supplied tick before
  writing binding state, so a one-shot bind cannot create a configuration that initialization would
  inevitably reject.
- Requires the art token to be one of the currencies.
- Recomputes `PoolId` from the provided currencies, fee, tick spacing, and `hooks == address(this)`
  before writing state, so a stale or hand-copied pool id cannot be bound to mismatched fields.
- Reads the PoolManager's packed slot-zero state and rejects a non-zero square-root price, so a
  pool that has already initialized cannot be bound late (`PoolAlreadyInitialized`).

Binding *before* the pool is initialized is what lets the hook reject a wrong opening price:

```solidity
function _afterInitialize(address, PoolKey calldata key, uint160 sqrtPriceX96, int24 tick)
    internal override returns (bytes4)
{
    _validatePoolKey(key);
    if (sqrtPriceX96 != expectedSqrtPriceX96 || tick != expectedInitialTick) {
        revert UnexpectedInitialPrice(...);
    }
    ...
}
```

## Full PoolKey validation on every callback

```solidity
function _validatePoolKey(PoolKey calldata key) private view {
    if (address(key.hooks) != address(this)) revert HookAddressMismatch();
    bytes32 poolId = PoolId.unwrap(key.toId());
    if (!isPoolBound || poolId != canonicalPoolId
        || Currency.unwrap(key.currency0) != currency0
        || Currency.unwrap(key.currency1) != currency1
        || key.fee != poolFee || key.tickSpacing != poolTickSpacing) {
        revert UnauthorizedPool(poolId);
    }
}
```

A spoofed pool — same hook, different fee/currencies/tick spacing — produces a different PoolId and
is rejected. The unit suite exercises wrong fee, currency, and tick-spacing boundaries through all
three enabled observation callbacks, and asserts the compact market state remains unchanged.
Crucially it also checks `key.hooks == address(this)`: a pool that *names* your hook but is otherwise
different cannot drive your state.

## Plumbing vs mapping — the one function you customize

The callbacks split cleanly into **plumbing** (validate the pool, read the tick, build a normalized
`MarketEvent`) and **mapping** (turn that event into the next `MarketState`). The mapping is one
pure function:

```solidity
function _evolveState(MarketState memory s, MarketEvent memory e) internal pure returns (MarketState memory)
```

`_afterSwap` and `_afterAddLiquidity` each build a `MarketEvent` and call `_evolveState`. To change
how the market drives the art, you edit `_evolveState` and the `CUSTOMIZE` weight constants above
it — you never touch the PoolKey validation or the callback wiring. See
[00 — Make it your own](00-make-it-your-own.md).

`_evolveState` only updates a **fixed-size** struct (saturating counts, saturating volumes, a
saturating epoch, high/low tick, a drawdown band, a recovery band, an EMA volatility, and a
rolling entropy hash). Liquidity callbacks also mix the signed liquidity delta into that rolling
hash, so two same-block liquidity observations with different sizes do not collapse into the same
art-entropy input. Callback plumbing captures the observation block and passes it in the
`MarketEvent`; the customizable mapping seam is `pure` and does not read block randomness such as
`block.prevrandao`. There are **no arrays**, **no loops over user input**, **no external calls into
untrusted code**, **no NFT reads/writes**, and **no renderer calls**. Every swap's hook cost stays
O(1) and predictable. The unit suite includes direct PoolManager-pranked callback gas ceiling
tests for `_afterInitialize`, `_afterSwap`, and `_afterAddLiquidity`, each pinned below the
100,000-gas hard ceiling used by the readiness checklist. It also pins the runtime observation
contract: arbitrary hook data and callback balance deltas are ignored by `afterAddLiquidity`, which
returns only `ZERO_DELTA`; the swap callback likewise returns zero. It also pins the exact
normalized swap mapping for both currency orderings: entropy commits the art-token sign,
magnitude, tick, and observation block, while cumulative buy/sell volume follows the same final
art-token delta. `npm run hook:risk` also rejects unchecked arithmetic blocks inside callbacks or
`_evolveState`, so counter/epoch wrap cannot hide inside the observation hot path.
The holder-growth signal is NOT computed here: it is a token fact, so `ExampleArtNFT` reads
`token.activeHolderCount()` and injects it into `MarketState.holderCount` at render time. The
observation callbacks do not use the router `sender` argument; the unit suite runs the
`afterInitialize`, `afterAddLiquidity`, and `afterSwap` paths with different sender values to pin
that sender identity cannot alter market state.

## Buy/sell sign convention

v4 deltas are from the swapper's perspective. A **positive art-token amount** means the swapper
*received* the art token → a **buy**. The hook classifies volume accordingly and works for both
currency orderings (verified in `test/unit/ExampleV4Hook.t.sol`).

## Market state is not an oracle

`drawdownBand`, `volatility`, ticks, and volumes are **texture for the art**, nothing more. They
are manipulable, especially in shallow liquidity. Never gate a payout, mint, or lottery on them.
See [07 — Market state as art](07-market-state-as-art.md).

## Local security evidence loop

The starter keeps the observation surface deliberately narrow, but passing tests are not an audit.
Before treating a hook change as a reviewable experiment, run the local evidence gates:

```bash
npm run hook:risk
npm run hook:risk:fixtures
npm run hook:gas-ceilings
npm run hook:gas-ceilings:fixtures
forge test --match-path 'test/unit/ExampleV4Hook.t.sol'
```

These checks bind three separate facts: the explicit permission struct still maps to the mined
`0x1440` mask, negative fixtures fail closed when callback safety properties drift, and each enabled
observation callback remains below the repository's 100,000-gas hard ceiling. The focused Foundry
suite additionally exercises direct-caller rejection, canonical `PoolKey` validation, wrong opening
price rejection, both currency orderings, zero return deltas, and bounded state evolution.

This packet is local experiment evidence only. It is not an audit, deployment proof, Hooklist
listing, routing approval, or competition acceptance.
