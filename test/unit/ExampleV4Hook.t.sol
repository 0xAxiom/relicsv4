// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { HookTestBase } from "../utils/HookTestBase.sol";
import { ExampleV4Hook } from "../../src/ExampleV4Hook.sol";
import { IExampleHook } from "../../src/interfaces/IExampleHook.sol";
import { MintableERC20 } from "../mocks/MintableERC20.sol";
import { Currency } from "@uniswap/v4-core/src/types/Currency.sol";
import { PoolKey } from "@uniswap/v4-core/src/types/PoolKey.sol";
import { PoolId } from "@uniswap/v4-core/src/types/PoolId.sol";
import { IHooks } from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import { TickMath } from "@uniswap/v4-core/src/libraries/TickMath.sol";
import { Hooks } from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {
    BalanceDelta,
    BalanceDeltaLibrary,
    toBalanceDelta
} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import { SwapParams, ModifyLiquidityParams } from "@uniswap/v4-core/src/types/PoolOperation.sol";
import { BaseHook } from "@openzeppelin/uniswap-hooks/src/base/BaseHook.sol";
import { IPoolManager } from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";

contract ExampleV4HookTest is HookTestBase {
    uint256 internal constant AFTER_INITIALIZE_CALLBACK_GAS_CEILING = 100_000;
    uint256 internal constant AFTER_SWAP_CALLBACK_GAS_CEILING = 100_000;
    uint256 internal constant AFTER_ADD_LIQUIDITY_CALLBACK_GAS_CEILING = 100_000;

    MintableERC20 internal tokenA;
    MintableERC20 internal tokenB;

    function setUp() public {
        _deployCore();
        tokenA = new MintableERC20("Art", "ART");
        tokenB = new MintableERC20("Quote", "QUOTE");
    }

    function deployHookWithSalt(
        bytes32 salt,
        IPoolManager poolManager,
        address artToken,
        address initialOwner
    )
        external
        returns (ExampleV4Hook)
    {
        return new ExampleV4Hook{ salt: salt }(poolManager, artToken, initialOwner);
    }

    // ---- address flags ----

    function test_plainDeployWithWrongFlagsReverts() public {
        // A CREATE (no mined salt) almost never lands on a 0x1440 address, so BaseHook's
        // constructor validation must reject it. This is the "hook address encodes flags" lesson.
        vm.expectRevert();
        new ExampleV4Hook(manager, address(tokenA), address(this));
    }

    function test_minedDeployRejectsZeroPoolManager() public {
        // Mine the exact constructor args so this proves the explicit zero-address guard, not just
        // BaseHook's address-bit validation. A zero PoolManager would make caller verification
        // meaningless because every hook wrapper compares msg.sender to the stored PoolManager.
        (, bytes32 salt) =
            _mineHookAddress(IPoolManager(address(0)), address(tokenA), address(this));
        vm.expectRevert(ExampleV4Hook.ZeroAddress.selector);
        this.deployHookWithSalt(salt, IPoolManager(address(0)), address(tokenA), address(this));
    }

    function test_minedDeployRejectsZeroArtToken() public {
        // Same exact-init-code mining rule: constructor safety checks should fail even when the
        // CREATE2 address has valid hook bits.
        (, bytes32 salt) = _mineHookAddress(manager, address(0), address(this));
        vm.expectRevert(ExampleV4Hook.ZeroAddress.selector);
        this.deployHookWithSalt(salt, manager, address(0), address(this));
    }

    function test_minedDeployRejectsZeroInitialOwner() public {
        // A zero owner would make the one-shot canonical-pool bind unreachable. Reject it at
        // construction rather than leaving a hook deployed in an unusable configuration.
        (, bytes32 salt) = _mineHookAddress(manager, address(tokenA), address(0));
        vm.expectRevert(abi.encodeWithSignature("OwnableInvalidOwner(address)", address(0)));
        this.deployHookWithSalt(salt, manager, address(tokenA), address(0));
    }

    function test_minedHookHasExactFlagBits() public {
        ExampleV4Hook hook = _mineAndDeployHook(address(tokenA));
        assertEq(uint160(address(hook)) & 0x3FFF, 0x1440, "low 14 bits must equal 0x1440");
    }

    function test_permissionsEnableObservationOnlyAndNoReturnDeltas() public {
        ExampleV4Hook hook = _mineAndDeployHook(address(tokenA));
        Hooks.Permissions memory permissions = hook.getHookPermissions();

        assertFalse(permissions.beforeInitialize);
        assertTrue(permissions.afterInitialize);
        assertFalse(permissions.beforeAddLiquidity);
        assertTrue(permissions.afterAddLiquidity);
        assertFalse(permissions.beforeRemoveLiquidity);
        assertFalse(permissions.afterRemoveLiquidity);
        assertFalse(permissions.beforeSwap);
        assertTrue(permissions.afterSwap);
        assertFalse(permissions.beforeDonate);
        assertFalse(permissions.afterDonate);
        assertFalse(permissions.beforeSwapReturnDelta, "NoOp return-delta flag must stay disabled");
        assertFalse(permissions.afterSwapReturnDelta);
        assertFalse(permissions.afterAddLiquidityReturnDelta);
        assertFalse(permissions.afterRemoveLiquidityReturnDelta);
    }

    function test_permissionsStructAndMinedAddressMaskStayCoupled() public {
        ExampleV4Hook hook = _mineAndDeployHook(address(tokenA));
        Hooks.Permissions memory permissions = hook.getHookPermissions();
        uint256 mask;

        if (permissions.beforeInitialize) mask |= 1 << 13;
        if (permissions.afterInitialize) mask |= 1 << 12;
        if (permissions.beforeAddLiquidity) mask |= 1 << 11;
        if (permissions.afterAddLiquidity) mask |= 1 << 10;
        if (permissions.beforeRemoveLiquidity) mask |= 1 << 9;
        if (permissions.afterRemoveLiquidity) mask |= 1 << 8;
        if (permissions.beforeSwap) mask |= 1 << 7;
        if (permissions.afterSwap) mask |= 1 << 6;
        if (permissions.beforeDonate) mask |= 1 << 5;
        if (permissions.afterDonate) mask |= 1 << 4;
        if (permissions.beforeSwapReturnDelta) mask |= 1 << 3;
        if (permissions.afterSwapReturnDelta) mask |= 1 << 2;
        if (permissions.afterAddLiquidityReturnDelta) mask |= 1 << 1;
        if (permissions.afterRemoveLiquidityReturnDelta) mask |= 1;

        assertEq(mask, 0x1440, "declared permissions must require the mined 0x1440 address mask");
        assertEq(
            uint160(address(hook)) & 0x3FFF, mask, "mined address must match declared permissions"
        );
    }

    function test_directExternalObservationCallbacksRequirePoolManager() public {
        ExampleV4Hook hook = _mineAndDeployHook(address(tokenA));
        (Currency c0, Currency c1) = _sorted(address(tokenA), address(tokenB));
        PoolKey memory key = _poolKey(hook, c0, c1);

        vm.expectRevert(BaseHook.NotPoolManager.selector);
        hook.afterInitialize(address(this), key, TickMath.getSqrtPriceAtTick(0), 0);

        vm.expectRevert(BaseHook.NotPoolManager.selector);
        hook.afterAddLiquidity(
            address(this),
            key,
            ModifyLiquidityParams({
                tickLower: -600, tickUpper: 600, liquidityDelta: 1e21, salt: bytes32(0)
            }),
            BalanceDeltaLibrary.ZERO_DELTA,
            BalanceDeltaLibrary.ZERO_DELTA,
            ""
        );

        vm.expectRevert(BaseHook.NotPoolManager.selector);
        hook.afterSwap(
            address(this),
            key,
            SwapParams({
                zeroForOne: false,
                amountSpecified: -1e15,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            BalanceDeltaLibrary.ZERO_DELTA,
            ""
        );
    }

    function test_poolManagerObservationCallbacksReturnOnlySelectorsAndZeroDeltas() public {
        (ExampleV4Hook hook, PoolKey memory key, uint160 sqrtPriceX96) =
            _boundPool(address(tokenA), 0);

        vm.prank(address(manager));
        bytes4 initializeSelector = hook.afterInitialize(address(swapRouter), key, sqrtPriceX96, 0);
        assertEq(initializeSelector, BaseHook.afterInitialize.selector);

        vm.prank(address(manager));
        (bytes4 addLiquiditySelector, BalanceDelta liquidityDelta) = hook.afterAddLiquidity(
            address(modifyRouter),
            key,
            ModifyLiquidityParams({
                tickLower: -600, tickUpper: 600, liquidityDelta: 1e21, salt: bytes32(0)
            }),
            BalanceDeltaLibrary.ZERO_DELTA,
            BalanceDeltaLibrary.ZERO_DELTA,
            ""
        );
        assertEq(addLiquiditySelector, BaseHook.afterAddLiquidity.selector);
        assertEq(
            BalanceDelta.unwrap(liquidityDelta), BalanceDelta.unwrap(BalanceDeltaLibrary.ZERO_DELTA)
        );

        vm.prank(address(manager));
        (bytes4 swapSelector, int128 swapDelta) = hook.afterSwap(
            address(swapRouter),
            key,
            SwapParams({
                zeroForOne: false,
                amountSpecified: -1e15,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            toBalanceDelta(1e15, -1e15),
            ""
        );
        assertEq(swapSelector, BaseHook.afterSwap.selector);
        assertEq(swapDelta, 0, "afterSwap must never return a custom delta");
    }

    function test_afterInitializeIgnoresRouterSenderIdentity() public {
        (ExampleV4Hook hook, PoolKey memory key, uint160 sqrtPriceX96) =
            _boundPool(address(tokenA), 0);
        uint256 snapshot = vm.snapshot();

        vm.prank(address(manager));
        hook.afterInitialize(address(0x1111), key, sqrtPriceX96, 0);
        IExampleHook.MarketState memory first = hook.getMarketState();

        vm.revertTo(snapshot);
        vm.prank(address(manager));
        hook.afterInitialize(address(0x2222), key, sqrtPriceX96, 0);
        IExampleHook.MarketState memory second = hook.getMarketState();

        assertEq(first.swapCount, second.swapCount);
        assertEq(first.liquidityEventCount, second.liquidityEventCount);
        assertEq(first.lastActivityBlock, second.lastActivityBlock);
        assertEq(first.lastTick, second.lastTick);
        assertEq(first.highTick, second.highTick);
        assertEq(first.lowTick, second.lowTick);
        assertEq(first.entropy, second.entropy);
    }

    function test_afterAddLiquidityIgnoresHookDataAndBalanceDeltas() public {
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(address(tokenA), 0);

        vm.prank(address(manager));
        (bytes4 selector, BalanceDelta returnedDelta) = hook.afterAddLiquidity(
            address(modifyRouter),
            key,
            ModifyLiquidityParams({
                tickLower: -600, tickUpper: 600, liquidityDelta: 1e21, salt: bytes32(0)
            }),
            toBalanceDelta(123, -456),
            toBalanceDelta(-789, 321),
            hex"deadbeef"
        );

        IExampleHook.MarketState memory state = hook.getMarketState();
        assertEq(selector, BaseHook.afterAddLiquidity.selector);
        assertEq(
            BalanceDelta.unwrap(returnedDelta),
            BalanceDelta.unwrap(BalanceDeltaLibrary.ZERO_DELTA),
            "afterAddLiquidity must never return a custom delta"
        );
        assertEq(state.swapCount, 0, "liquidity callback must not count a swap");
        assertEq(state.liquidityEventCount, 1, "liquidity callback must count its event");
    }

    function test_afterAddLiquidityClassificationIgnoresRouterSenderIdentity() public {
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(address(tokenA), 0);
        ModifyLiquidityParams memory params = ModifyLiquidityParams({
            tickLower: -600, tickUpper: 600, liquidityDelta: 1e21, salt: bytes32(0)
        });
        uint256 snapshot = vm.snapshot();

        vm.prank(address(manager));
        hook.afterAddLiquidity(
            address(0x1111),
            key,
            params,
            BalanceDeltaLibrary.ZERO_DELTA,
            BalanceDeltaLibrary.ZERO_DELTA,
            hex"0102"
        );
        IExampleHook.MarketState memory first = hook.getMarketState();

        vm.revertTo(snapshot);
        vm.prank(address(manager));
        hook.afterAddLiquidity(
            address(0x2222),
            key,
            params,
            BalanceDeltaLibrary.ZERO_DELTA,
            BalanceDeltaLibrary.ZERO_DELTA,
            hex"aabb"
        );
        IExampleHook.MarketState memory second = hook.getMarketState();

        assertEq(first.swapCount, second.swapCount);
        assertEq(first.liquidityEventCount, second.liquidityEventCount);
        assertEq(first.epoch, second.epoch);
        assertEq(first.lastActivityBlock, second.lastActivityBlock);
        assertEq(first.cumulativeBuyVolume, second.cumulativeBuyVolume);
        assertEq(first.cumulativeSellVolume, second.cumulativeSellVolume);
        assertEq(first.lastTick, second.lastTick);
        assertEq(first.highTick, second.highTick);
        assertEq(first.lowTick, second.lowTick);
        assertEq(first.drawdownBand, second.drawdownBand);
        assertEq(first.recoveryBand, second.recoveryBand);
        assertEq(first.volatility, second.volatility);
        assertEq(first.holderCount, second.holderCount);
        assertEq(first.entropy, second.entropy);
    }

    // ---- binding + init price ----

    function test_bindThenInitAtExpectedPrice() public {
        (ExampleV4Hook hook,,) = _boundPool(address(tokenA), 0);
        assertTrue(hook.isPoolBound());
        IExampleHook.MarketState memory s = hook.getMarketState();
        assertEq(s.lastTick, 0);
        assertEq(s.highTick, 0);
    }

    function test_bindRejectsAlreadyInitializedPoolBeforeStateWrite() public {
        ExampleV4Hook hook = _mineAndDeployHook(address(tokenA));
        (Currency c0, Currency c1) = _sorted(address(tokenA), address(tokenB));
        PoolKey memory key = _poolKey(hook, c0, c1);
        bytes32 slot = keccak256(abi.encodePacked(PoolId.unwrap(key.toId()), bytes32(uint256(6))));

        // StateLibrary.getSlot0 reads the packed Pool.State slot through extsload. A non-zero
        // sqrt price is the PoolManager's initialized sentinel.
        vm.mockCall(
            address(manager),
            abi.encodeWithSelector(bytes4(keccak256("extsload(bytes32)")), slot),
            abi.encode(bytes32(uint256(1)))
        );
        vm.expectRevert(ExampleV4Hook.PoolAlreadyInitialized.selector);
        hook.bindCanonicalPool(
            PoolId.unwrap(key.toId()),
            Currency.unwrap(c0),
            Currency.unwrap(c1),
            key.fee,
            key.tickSpacing,
            TickMath.getSqrtPriceAtTick(0),
            0
        );

        _assertPoolBindingUnset(hook);
    }

    function test_doubleBindReverts() public {
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(address(tokenA), 0);
        vm.expectRevert(ExampleV4Hook.CanonicalPoolAlreadyBound.selector);
        hook.bindCanonicalPool(
            PoolId.unwrap(key.toId()),
            Currency.unwrap(key.currency0),
            Currency.unwrap(key.currency1),
            key.fee,
            key.tickSpacing,
            TickMath.getSqrtPriceAtTick(0),
            0
        );
    }

    function test_bindRequiresOwner() public {
        ExampleV4Hook hook = _mineAndDeployHook(address(tokenA));
        (Currency c0, Currency c1) = _sorted(address(tokenA), address(tokenB));
        PoolKey memory key = _poolKey(hook, c0, c1);

        vm.prank(address(0xB0B));
        vm.expectRevert();
        hook.bindCanonicalPool(
            PoolId.unwrap(key.toId()),
            Currency.unwrap(c0),
            Currency.unwrap(c1),
            key.fee,
            key.tickSpacing,
            TickMath.getSqrtPriceAtTick(0),
            0
        );

        assertFalse(hook.isPoolBound(), "unauthorized bind must not write state");
    }

    function test_bindRejectsZeroPoolIdBeforeStateWrite() public {
        ExampleV4Hook hook = _mineAndDeployHook(address(tokenA));
        (Currency c0, Currency c1) = _sorted(address(tokenA), address(tokenB));
        PoolKey memory key = _poolKey(hook, c0, c1);

        vm.expectRevert(ExampleV4Hook.InvalidPool.selector);
        hook.bindCanonicalPool(
            bytes32(0),
            Currency.unwrap(c0),
            Currency.unwrap(c1),
            key.fee,
            key.tickSpacing,
            TickMath.getSqrtPriceAtTick(0),
            0
        );

        assertFalse(hook.isPoolBound(), "invalid bind must not write state");
    }

    function test_bindRejectsEqualCurrenciesBeforeStateWrite() public {
        ExampleV4Hook hook = _mineAndDeployHook(address(tokenA));
        (Currency c0, Currency c1) = _sorted(address(tokenA), address(tokenB));
        PoolKey memory key = _poolKey(hook, c0, c1);

        vm.expectRevert(ExampleV4Hook.InvalidPool.selector);
        hook.bindCanonicalPool(
            PoolId.unwrap(key.toId()),
            Currency.unwrap(c0),
            Currency.unwrap(c0),
            key.fee,
            key.tickSpacing,
            TickMath.getSqrtPriceAtTick(0),
            0
        );

        _assertPoolBindingUnset(hook);
    }

    function test_bindRejectsUnsortedCurrenciesBeforeStateWrite() public {
        ExampleV4Hook hook = _mineAndDeployHook(address(tokenA));
        (Currency c0, Currency c1) = _sorted(address(tokenA), address(tokenB));
        PoolKey memory sortedKey = _poolKey(hook, c0, c1);
        PoolKey memory unsortedKey = PoolKey({
            currency0: c1,
            currency1: c0,
            fee: sortedKey.fee,
            tickSpacing: sortedKey.tickSpacing,
            hooks: IHooks(address(hook))
        });

        vm.expectRevert(ExampleV4Hook.InvalidPool.selector);
        hook.bindCanonicalPool(
            PoolId.unwrap(unsortedKey.toId()),
            Currency.unwrap(c1),
            Currency.unwrap(c0),
            sortedKey.fee,
            sortedKey.tickSpacing,
            TickMath.getSqrtPriceAtTick(0),
            0
        );

        _assertPoolBindingUnset(hook);
    }

    function test_bindRejectsZeroExpectedInitialPriceBeforeStateWrite() public {
        ExampleV4Hook hook = _mineAndDeployHook(address(tokenA));
        (Currency c0, Currency c1) = _sorted(address(tokenA), address(tokenB));
        PoolKey memory key = _poolKey(hook, c0, c1);

        vm.expectRevert(ExampleV4Hook.InvalidInitialPrice.selector);
        hook.bindCanonicalPool(
            PoolId.unwrap(key.toId()),
            Currency.unwrap(c0),
            Currency.unwrap(c1),
            key.fee,
            key.tickSpacing,
            0,
            0
        );

        assertFalse(hook.isPoolBound(), "invalid bind must not write state");
    }

    function test_bindRejectsOpeningTickThatDoesNotMatchSqrtPriceBeforeStateWrite() public {
        ExampleV4Hook hook = _mineAndDeployHook(address(tokenA));
        (Currency c0, Currency c1) = _sorted(address(tokenA), address(tokenB));
        PoolKey memory key = _poolKey(hook, c0, c1);
        uint160 sqrtPriceX96 = TickMath.getSqrtPriceAtTick(0);

        vm.expectRevert(
            abi.encodeWithSelector(ExampleV4Hook.InvalidInitialTick.selector, int24(60), int24(0))
        );
        hook.bindCanonicalPool(
            PoolId.unwrap(key.toId()),
            Currency.unwrap(c0),
            Currency.unwrap(c1),
            key.fee,
            key.tickSpacing,
            sqrtPriceX96,
            60
        );

        _assertPoolBindingUnset(hook);
    }

    function test_bindRejectsInvalidTickSpacingBeforeStateWrite() public {
        ExampleV4Hook hook = _mineAndDeployHook(address(tokenA));
        (Currency c0, Currency c1) = _sorted(address(tokenA), address(tokenB));
        PoolKey memory key = _poolKey(hook, c0, c1);

        vm.expectRevert(ExampleV4Hook.InvalidTickSpacing.selector);
        hook.bindCanonicalPool(
            PoolId.unwrap(key.toId()),
            Currency.unwrap(c0),
            Currency.unwrap(c1),
            key.fee,
            0,
            TickMath.getSqrtPriceAtTick(0),
            0
        );

        assertFalse(hook.isPoolBound(), "invalid tick spacing must not bind the pool");
        assertEq(hook.canonicalPoolId(), bytes32(0), "invalid tick spacing must not write pool id");
    }

    function test_bindRejectsTickSpacingAbovePoolManagerLimitBeforeStateWrite() public {
        ExampleV4Hook hook = _mineAndDeployHook(address(tokenA));
        (Currency c0, Currency c1) = _sorted(address(tokenA), address(tokenB));
        PoolKey memory key = _poolKey(hook, c0, c1);

        vm.expectRevert(ExampleV4Hook.InvalidTickSpacing.selector);
        hook.bindCanonicalPool(
            PoolId.unwrap(key.toId()),
            Currency.unwrap(c0),
            Currency.unwrap(c1),
            key.fee,
            int24(32_768),
            TickMath.getSqrtPriceAtTick(0),
            0
        );

        assertFalse(hook.isPoolBound(), "oversized tick spacing must not bind the pool");
        assertEq(
            hook.canonicalPoolId(), bytes32(0), "oversized tick spacing must not write pool id"
        );
    }

    function test_bindRejectsPoolWithoutArtTokenBeforeStateWrite() public {
        ExampleV4Hook hook = _mineAndDeployHook(address(tokenA));
        MintableERC20 other0 = new MintableERC20("Other 0", "O0");
        MintableERC20 other1 = new MintableERC20("Other 1", "O1");
        (Currency c0, Currency c1) = _sorted(address(other0), address(other1));
        PoolKey memory key = _poolKey(hook, c0, c1);

        vm.expectRevert(ExampleV4Hook.ArtTokenNotInPool.selector);
        hook.bindCanonicalPool(
            PoolId.unwrap(key.toId()),
            Currency.unwrap(c0),
            Currency.unwrap(c1),
            key.fee,
            key.tickSpacing,
            TickMath.getSqrtPriceAtTick(0),
            0
        );

        assertFalse(hook.isPoolBound(), "foreign-token bind must not write state");
    }

    function test_bindRejectsPoolIdThatDoesNotMatchPoolKeyFields() public {
        ExampleV4Hook hook = _mineAndDeployHook(address(tokenA));
        (Currency c0, Currency c1) = _sorted(address(tokenA), address(tokenB));
        PoolKey memory key = _poolKey(hook, c0, c1);
        PoolKey memory wrongFeeKey = PoolKey({
            currency0: c0,
            currency1: c1,
            fee: 500,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(hook))
        });
        bytes32 providedPoolId = PoolId.unwrap(wrongFeeKey.toId());
        bytes32 expectedPoolId = PoolId.unwrap(key.toId());

        vm.expectRevert(
            abi.encodeWithSelector(
                ExampleV4Hook.PoolIdMismatch.selector, expectedPoolId, providedPoolId
            )
        );
        hook.bindCanonicalPool(
            providedPoolId,
            Currency.unwrap(c0),
            Currency.unwrap(c1),
            key.fee,
            key.tickSpacing,
            TickMath.getSqrtPriceAtTick(0),
            0
        );

        assertFalse(hook.isPoolBound(), "mismatched bind must not write state");
    }

    function test_initAtUnexpectedPriceReverts() public {
        ExampleV4Hook hook = _mineAndDeployHook(address(tokenA));
        (Currency c0, Currency c1) = _sorted(address(tokenA), address(tokenB));
        PoolKey memory key = _poolKey(hook, c0, c1);
        // Bind expecting tick 0, then initialize at tick 60 -> revert.
        hook.bindCanonicalPool(
            PoolId.unwrap(key.toId()),
            Currency.unwrap(c0),
            Currency.unwrap(c1),
            FEE,
            TICK_SPACING,
            TickMath.getSqrtPriceAtTick(0),
            0
        );
        vm.expectRevert();
        manager.initialize(key, TickMath.getSqrtPriceAtTick(60));
    }

    function test_afterInitializeUnexpectedPriceRevertsBeforeStateWrite() public {
        ExampleV4Hook hook = _mineAndDeployHook(address(tokenA));
        (Currency c0, Currency c1) = _sorted(address(tokenA), address(tokenB));
        PoolKey memory key = _poolKey(hook, c0, c1);
        uint160 expectedPrice = TickMath.getSqrtPriceAtTick(0);
        hook.bindCanonicalPool(
            PoolId.unwrap(key.toId()),
            Currency.unwrap(c0),
            Currency.unwrap(c1),
            FEE,
            TICK_SPACING,
            expectedPrice,
            0
        );
        IExampleHook.MarketState memory beforeState = hook.getMarketState();

        uint160 wrongPrice = TickMath.getSqrtPriceAtTick(TICK_SPACING);
        vm.prank(address(manager));
        vm.expectRevert(
            abi.encodeWithSelector(
                ExampleV4Hook.UnexpectedInitialPrice.selector,
                expectedPrice,
                wrongPrice,
                int24(0),
                TICK_SPACING
            )
        );
        hook.afterInitialize(address(swapRouter), key, wrongPrice, TICK_SPACING);

        IExampleHook.MarketState memory afterState = hook.getMarketState();
        assertEq(
            afterState.lastTick, beforeState.lastTick, "wrong init price must not set last tick"
        );
        assertEq(
            afterState.highTick, beforeState.highTick, "wrong init price must not set high tick"
        );
        assertEq(afterState.lowTick, beforeState.lowTick, "wrong init price must not set low tick");
        assertEq(
            afterState.lastActivityBlock,
            beforeState.lastActivityBlock,
            "wrong init price must not set activity block"
        );
        assertEq(
            afterState.entropy, beforeState.entropy, "wrong init price must not advance entropy"
        );
    }

    function test_afterInitializeUnexpectedTickRevertsWhenPriceMatchesBeforeStateWrite() public {
        (ExampleV4Hook hook, PoolKey memory key, uint160 sqrtPriceX96) =
            _boundPool(address(tokenA), 0);
        IExampleHook.MarketState memory beforeState = hook.getMarketState();

        vm.prank(address(manager));
        vm.expectRevert(
            abi.encodeWithSelector(
                ExampleV4Hook.UnexpectedInitialPrice.selector,
                sqrtPriceX96,
                sqrtPriceX96,
                int24(0),
                int24(TICK_SPACING)
            )
        );
        hook.afterInitialize(address(swapRouter), key, sqrtPriceX96, TICK_SPACING);

        IExampleHook.MarketState memory afterState = hook.getMarketState();
        assertEq(
            afterState.lastTick, beforeState.lastTick, "wrong init tick must not set last tick"
        );
        assertEq(
            afterState.highTick, beforeState.highTick, "wrong init tick must not set high tick"
        );
        assertEq(afterState.lowTick, beforeState.lowTick, "wrong init tick must not set low tick");
        assertEq(
            afterState.lastActivityBlock,
            beforeState.lastActivityBlock,
            "wrong init tick must not set activity block"
        );
        assertEq(
            afterState.entropy, beforeState.entropy, "wrong init tick must not advance entropy"
        );
    }

    function test_unboundAfterInitializeRevertsBeforeStateWrite() public {
        ExampleV4Hook hook = _mineAndDeployHook(address(tokenA));
        (Currency c0, Currency c1) = _sorted(address(tokenA), address(tokenB));
        PoolKey memory key = _poolKey(hook, c0, c1);
        IExampleHook.MarketState memory beforeState = hook.getMarketState();

        vm.prank(address(manager));
        vm.expectRevert(
            abi.encodeWithSelector(
                ExampleV4Hook.UnauthorizedPool.selector, PoolId.unwrap(key.toId())
            )
        );
        hook.afterInitialize(address(swapRouter), key, TickMath.getSqrtPriceAtTick(0), 0);

        IExampleHook.MarketState memory afterState = hook.getMarketState();
        assertEq(afterState.lastTick, beforeState.lastTick, "unbound init must not set last tick");
        assertEq(afterState.highTick, beforeState.highTick, "unbound init must not set high tick");
        assertEq(afterState.lowTick, beforeState.lowTick, "unbound init must not set low tick");
        assertEq(
            afterState.lastActivityBlock,
            beforeState.lastActivityBlock,
            "unbound init must not write activity block"
        );
        assertEq(afterState.entropy, beforeState.entropy, "unbound init must not advance entropy");
    }

    function test_unboundAfterSwapRevertsBeforeStateWrite() public {
        ExampleV4Hook hook = _mineAndDeployHook(address(tokenA));
        (Currency c0, Currency c1) = _sorted(address(tokenA), address(tokenB));
        PoolKey memory key = _poolKey(hook, c0, c1);
        IExampleHook.MarketState memory beforeState = hook.getMarketState();

        vm.prank(address(manager));
        vm.expectRevert(
            abi.encodeWithSelector(
                ExampleV4Hook.UnauthorizedPool.selector, PoolId.unwrap(key.toId())
            )
        );
        hook.afterSwap(
            address(swapRouter),
            key,
            SwapParams({
                zeroForOne: false,
                amountSpecified: -1e15,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            toBalanceDelta(1e15, -1e15),
            ""
        );

        IExampleHook.MarketState memory afterState = hook.getMarketState();
        assertEq(afterState.swapCount, beforeState.swapCount, "unbound swap must not count swaps");
        assertEq(afterState.entropy, beforeState.entropy, "unbound swap must not advance entropy");
        assertEq(
            afterState.lastActivityBlock,
            beforeState.lastActivityBlock,
            "unbound swap must not write activity block"
        );
    }

    function test_unboundAfterAddLiquidityRevertsBeforeStateWrite() public {
        ExampleV4Hook hook = _mineAndDeployHook(address(tokenA));
        (Currency c0, Currency c1) = _sorted(address(tokenA), address(tokenB));
        PoolKey memory key = _poolKey(hook, c0, c1);
        IExampleHook.MarketState memory beforeState = hook.getMarketState();

        vm.prank(address(manager));
        vm.expectRevert(
            abi.encodeWithSelector(
                ExampleV4Hook.UnauthorizedPool.selector, PoolId.unwrap(key.toId())
            )
        );
        hook.afterAddLiquidity(
            address(modifyRouter),
            key,
            ModifyLiquidityParams({
                tickLower: -600, tickUpper: 600, liquidityDelta: 1e21, salt: bytes32(0)
            }),
            BalanceDeltaLibrary.ZERO_DELTA,
            BalanceDeltaLibrary.ZERO_DELTA,
            ""
        );

        IExampleHook.MarketState memory afterState = hook.getMarketState();
        assertEq(
            afterState.liquidityEventCount,
            beforeState.liquidityEventCount,
            "unbound liquidity add must not count events"
        );
        assertEq(
            afterState.lastActivityBlock,
            beforeState.lastActivityBlock,
            "unbound liquidity add must not write activity block"
        );
        assertEq(
            afterState.entropy,
            beforeState.entropy,
            "unbound liquidity add must not advance entropy"
        );
    }

    function test_spoofedPoolCannotDriveState() public {
        (ExampleV4Hook hook,,) = _boundPool(address(tokenA), 0);
        // Try to initialize a DIFFERENT pool (different fee) using the same hook. The full
        // PoolKey validation rejects it: poolId != canonicalPoolId.
        (Currency c0, Currency c1) = _sorted(address(tokenA), address(tokenB));
        PoolKey memory spoof = PoolKey({
            currency0: c0,
            currency1: c1,
            fee: 500, // different fee => different poolId
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(hook))
        });
        vm.expectRevert();
        manager.initialize(spoof, TickMath.getSqrtPriceAtTick(0));
    }

    function test_afterInitializeRejectsPoolKeyThatDoesNotNameThisHookBeforeStateWrite() public {
        (ExampleV4Hook hook, PoolKey memory key, uint160 sqrtPriceX96) =
            _boundPool(address(tokenA), 0);
        PoolKey memory wrongHookKey = PoolKey({
            currency0: key.currency0,
            currency1: key.currency1,
            fee: key.fee,
            tickSpacing: key.tickSpacing,
            hooks: IHooks(address(0))
        });
        IExampleHook.MarketState memory beforeState = hook.getMarketState();

        vm.prank(address(manager));
        vm.expectRevert(ExampleV4Hook.HookAddressMismatch.selector);
        hook.afterInitialize(address(swapRouter), wrongHookKey, sqrtPriceX96, 0);

        IExampleHook.MarketState memory afterState = hook.getMarketState();
        assertEq(
            afterState.lastActivityBlock,
            beforeState.lastActivityBlock,
            "wrong hook init must not write activity block"
        );
        assertEq(
            afterState.entropy, beforeState.entropy, "wrong hook init must not advance entropy"
        );
    }

    function test_afterSwapRejectsPoolKeyThatDoesNotNameThisHookBeforeStateWrite() public {
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(address(tokenA), 0);
        PoolKey memory wrongHookKey = PoolKey({
            currency0: key.currency0,
            currency1: key.currency1,
            fee: key.fee,
            tickSpacing: key.tickSpacing,
            hooks: IHooks(address(0))
        });
        IExampleHook.MarketState memory beforeState = hook.getMarketState();

        vm.prank(address(manager));
        vm.expectRevert(ExampleV4Hook.HookAddressMismatch.selector);
        hook.afterSwap(
            address(swapRouter),
            wrongHookKey,
            SwapParams({
                zeroForOne: false,
                amountSpecified: -1e15,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            BalanceDeltaLibrary.ZERO_DELTA,
            ""
        );

        IExampleHook.MarketState memory afterState = hook.getMarketState();
        assertEq(afterState.swapCount, beforeState.swapCount, "wrong hook swap must not count");
        assertEq(
            afterState.entropy, beforeState.entropy, "wrong hook swap must not advance entropy"
        );
    }

    function test_afterSwapRejectsPoolKeyWithWrongFeeBeforeStateWrite() public {
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(address(tokenA), 0);
        PoolKey memory wrongFeeKey = PoolKey({
            currency0: key.currency0,
            currency1: key.currency1,
            fee: 500,
            tickSpacing: key.tickSpacing,
            hooks: key.hooks
        });
        IExampleHook.MarketState memory beforeState = hook.getMarketState();

        vm.prank(address(manager));
        vm.expectRevert(
            abi.encodeWithSelector(
                ExampleV4Hook.UnauthorizedPool.selector, PoolId.unwrap(wrongFeeKey.toId())
            )
        );
        hook.afterSwap(
            address(swapRouter),
            wrongFeeKey,
            SwapParams({
                zeroForOne: false,
                amountSpecified: -1e15,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            toBalanceDelta(1e15, -1e15),
            ""
        );

        IExampleHook.MarketState memory afterState = hook.getMarketState();
        assertEq(afterState.swapCount, beforeState.swapCount, "wrong fee swap must not count");
        assertEq(afterState.entropy, beforeState.entropy, "wrong fee swap must not advance entropy");
    }

    function test_afterInitializeRejectsPoolKeyWithWrongFeeBeforeStateWrite() public {
        (ExampleV4Hook hook, PoolKey memory key, uint160 sqrtPriceX96) =
            _boundPool(address(tokenA), 0);
        PoolKey memory wrongFeeKey = PoolKey({
            currency0: key.currency0,
            currency1: key.currency1,
            fee: 500,
            tickSpacing: key.tickSpacing,
            hooks: key.hooks
        });
        IExampleHook.MarketState memory beforeState = hook.getMarketState();

        vm.prank(address(manager));
        vm.expectRevert(
            abi.encodeWithSelector(
                ExampleV4Hook.UnauthorizedPool.selector, PoolId.unwrap(wrongFeeKey.toId())
            )
        );
        hook.afterInitialize(address(swapRouter), wrongFeeKey, sqrtPriceX96, 0);

        IExampleHook.MarketState memory afterState = hook.getMarketState();
        assertEq(afterState.swapCount, beforeState.swapCount, "wrong fee init must not count");
        assertEq(afterState.entropy, beforeState.entropy, "wrong fee init must not advance entropy");
    }

    function test_afterAddLiquidityRejectsPoolKeyWithWrongFeeBeforeStateWrite() public {
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(address(tokenA), 0);
        PoolKey memory wrongFeeKey = PoolKey({
            currency0: key.currency0,
            currency1: key.currency1,
            fee: 500,
            tickSpacing: key.tickSpacing,
            hooks: key.hooks
        });
        IExampleHook.MarketState memory beforeState = hook.getMarketState();

        vm.prank(address(manager));
        vm.expectRevert(
            abi.encodeWithSelector(
                ExampleV4Hook.UnauthorizedPool.selector, PoolId.unwrap(wrongFeeKey.toId())
            )
        );
        hook.afterAddLiquidity(
            address(modifyRouter),
            wrongFeeKey,
            ModifyLiquidityParams({
                tickLower: -600, tickUpper: 600, liquidityDelta: 1e21, salt: bytes32(0)
            }),
            BalanceDeltaLibrary.ZERO_DELTA,
            BalanceDeltaLibrary.ZERO_DELTA,
            ""
        );

        IExampleHook.MarketState memory afterState = hook.getMarketState();
        assertEq(
            afterState.liquidityEventCount,
            beforeState.liquidityEventCount,
            "wrong fee liquidity add must not count"
        );
        assertEq(
            afterState.entropy,
            beforeState.entropy,
            "wrong fee liquidity add must not advance entropy"
        );
    }

    function test_afterSwapRejectsPoolKeyWithWrongTickSpacingBeforeStateWrite() public {
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(address(tokenA), 0);
        PoolKey memory wrongSpacingKey = PoolKey({
            currency0: key.currency0,
            currency1: key.currency1,
            fee: key.fee,
            tickSpacing: 10,
            hooks: key.hooks
        });
        IExampleHook.MarketState memory beforeState = hook.getMarketState();

        vm.prank(address(manager));
        vm.expectRevert(
            abi.encodeWithSelector(
                ExampleV4Hook.UnauthorizedPool.selector, PoolId.unwrap(wrongSpacingKey.toId())
            )
        );
        hook.afterSwap(
            address(swapRouter),
            wrongSpacingKey,
            SwapParams({
                zeroForOne: false,
                amountSpecified: -1e15,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            toBalanceDelta(1e15, -1e15),
            ""
        );

        IExampleHook.MarketState memory afterState = hook.getMarketState();
        assertEq(afterState.swapCount, beforeState.swapCount, "wrong spacing swap must not count");
        assertEq(
            afterState.entropy, beforeState.entropy, "wrong spacing swap must not advance entropy"
        );
    }

    function test_afterSwapRejectsPoolKeyWithWrongCurrencyBeforeStateWrite() public {
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(address(tokenA), 0);
        PoolKey memory wrongCurrencyKey = PoolKey({
            currency0: key.currency0,
            currency1: Currency.wrap(address(0xBEEF)),
            fee: key.fee,
            tickSpacing: key.tickSpacing,
            hooks: key.hooks
        });
        IExampleHook.MarketState memory beforeState = hook.getMarketState();

        vm.prank(address(manager));
        vm.expectRevert(
            abi.encodeWithSelector(
                ExampleV4Hook.UnauthorizedPool.selector, PoolId.unwrap(wrongCurrencyKey.toId())
            )
        );
        hook.afterSwap(
            address(swapRouter),
            wrongCurrencyKey,
            SwapParams({
                zeroForOne: false,
                amountSpecified: -1e15,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            toBalanceDelta(1e15, -1e15),
            ""
        );

        IExampleHook.MarketState memory afterState = hook.getMarketState();
        assertEq(afterState.swapCount, beforeState.swapCount, "wrong currency swap must not count");
        assertEq(
            afterState.entropy, beforeState.entropy, "wrong currency swap must not advance entropy"
        );
    }

    function test_allObservationCallbacksRejectWrongCurrencyBeforeStateWrite() public {
        (ExampleV4Hook hook, PoolKey memory key, uint160 sqrtPriceX96) =
            _boundPool(address(tokenA), 0);
        PoolKey memory wrongCurrencyKey = PoolKey({
            currency0: key.currency0,
            currency1: Currency.wrap(address(0xBEEF)),
            fee: key.fee,
            tickSpacing: key.tickSpacing,
            hooks: key.hooks
        });
        IExampleHook.MarketState memory beforeState = hook.getMarketState();

        vm.startPrank(address(manager));
        vm.expectRevert(
            abi.encodeWithSelector(
                ExampleV4Hook.UnauthorizedPool.selector, PoolId.unwrap(wrongCurrencyKey.toId())
            )
        );
        hook.afterInitialize(address(swapRouter), wrongCurrencyKey, sqrtPriceX96, 0);

        vm.expectRevert(
            abi.encodeWithSelector(
                ExampleV4Hook.UnauthorizedPool.selector, PoolId.unwrap(wrongCurrencyKey.toId())
            )
        );
        hook.afterSwap(
            address(swapRouter),
            wrongCurrencyKey,
            SwapParams({
                zeroForOne: false,
                amountSpecified: -1e15,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            toBalanceDelta(1e15, -1e15),
            ""
        );

        vm.expectRevert(
            abi.encodeWithSelector(
                ExampleV4Hook.UnauthorizedPool.selector, PoolId.unwrap(wrongCurrencyKey.toId())
            )
        );
        hook.afterAddLiquidity(
            address(modifyRouter),
            wrongCurrencyKey,
            ModifyLiquidityParams({
                tickLower: -600, tickUpper: 600, liquidityDelta: 1e21, salt: bytes32(0)
            }),
            BalanceDeltaLibrary.ZERO_DELTA,
            BalanceDeltaLibrary.ZERO_DELTA,
            ""
        );
        vm.stopPrank();

        IExampleHook.MarketState memory afterState = hook.getMarketState();
        assertEq(afterState.swapCount, beforeState.swapCount, "wrong currency must not count swaps");
        assertEq(
            afterState.liquidityEventCount,
            beforeState.liquidityEventCount,
            "wrong currency must not count liquidity"
        );
        assertEq(afterState.entropy, beforeState.entropy, "wrong currency must not advance entropy");
    }

    function test_allObservationCallbacksRejectWrongTickSpacingBeforeStateWrite() public {
        (ExampleV4Hook hook, PoolKey memory key, uint160 sqrtPriceX96) =
            _boundPool(address(tokenA), 0);
        PoolKey memory wrongSpacingKey = PoolKey({
            currency0: key.currency0,
            currency1: key.currency1,
            fee: key.fee,
            tickSpacing: 10,
            hooks: key.hooks
        });
        IExampleHook.MarketState memory beforeState = hook.getMarketState();

        vm.startPrank(address(manager));
        vm.expectRevert(
            abi.encodeWithSelector(
                ExampleV4Hook.UnauthorizedPool.selector, PoolId.unwrap(wrongSpacingKey.toId())
            )
        );
        hook.afterInitialize(address(swapRouter), wrongSpacingKey, sqrtPriceX96, 0);

        vm.expectRevert(
            abi.encodeWithSelector(
                ExampleV4Hook.UnauthorizedPool.selector, PoolId.unwrap(wrongSpacingKey.toId())
            )
        );
        hook.afterSwap(
            address(swapRouter),
            wrongSpacingKey,
            SwapParams({
                zeroForOne: false,
                amountSpecified: -1e15,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            toBalanceDelta(1e15, -1e15),
            ""
        );

        vm.expectRevert(
            abi.encodeWithSelector(
                ExampleV4Hook.UnauthorizedPool.selector, PoolId.unwrap(wrongSpacingKey.toId())
            )
        );
        hook.afterAddLiquidity(
            address(modifyRouter),
            wrongSpacingKey,
            ModifyLiquidityParams({
                tickLower: -600, tickUpper: 600, liquidityDelta: 1e21, salt: bytes32(0)
            }),
            BalanceDeltaLibrary.ZERO_DELTA,
            BalanceDeltaLibrary.ZERO_DELTA,
            ""
        );
        vm.stopPrank();

        IExampleHook.MarketState memory afterState = hook.getMarketState();
        assertEq(afterState.swapCount, beforeState.swapCount, "wrong spacing must not count swaps");
        assertEq(
            afterState.liquidityEventCount,
            beforeState.liquidityEventCount,
            "wrong spacing must not count liquidity"
        );
        assertEq(afterState.entropy, beforeState.entropy, "wrong spacing must not advance entropy");
    }

    function test_afterAddLiquidityRejectsPoolKeyThatDoesNotNameThisHookBeforeStateWrite() public {
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(address(tokenA), 0);
        PoolKey memory wrongHookKey = PoolKey({
            currency0: key.currency0,
            currency1: key.currency1,
            fee: key.fee,
            tickSpacing: key.tickSpacing,
            hooks: IHooks(address(0))
        });
        IExampleHook.MarketState memory beforeState = hook.getMarketState();

        vm.prank(address(manager));
        vm.expectRevert(ExampleV4Hook.HookAddressMismatch.selector);
        hook.afterAddLiquidity(
            address(modifyRouter),
            wrongHookKey,
            ModifyLiquidityParams({
                tickLower: -600, tickUpper: 600, liquidityDelta: 1e21, salt: bytes32(0)
            }),
            BalanceDeltaLibrary.ZERO_DELTA,
            BalanceDeltaLibrary.ZERO_DELTA,
            ""
        );

        IExampleHook.MarketState memory afterState = hook.getMarketState();
        assertEq(
            afterState.liquidityEventCount,
            beforeState.liquidityEventCount,
            "wrong hook liquidity add must not count"
        );
        assertEq(
            afterState.entropy,
            beforeState.entropy,
            "wrong hook liquidity add must not advance entropy"
        );
    }

    // ---- observation, both orderings ----

    function test_buyClassification_artIsCurrency0() public {
        (Currency c0,) = _sorted(address(tokenA), address(tokenB));
        address art = Currency.unwrap(c0);
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(art, 0);
        assertTrue(hook.artTokenIsCurrency0());

        _addLiquidity(key, -600, 600, 1e21);
        // Buy art (currency0): swapper receives currency0 -> zeroForOne = false, exact input.
        _swap(key, false, -1e15);

        IExampleHook.MarketState memory s = hook.getMarketState();
        assertEq(s.swapCount, 1);
        assertGt(s.cumulativeBuyVolume, 0);
        assertEq(s.cumulativeSellVolume, 0);
    }

    function test_sellClassification_artIsCurrency1() public {
        (, Currency c1) = _sorted(address(tokenA), address(tokenB));
        address art = Currency.unwrap(c1);
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(art, 0);
        assertFalse(hook.artTokenIsCurrency0());

        _addLiquidity(key, -600, 600, 1e21);
        // Sell art (currency1): swapper gives currency1 -> zeroForOne = false gives currency1?
        // zeroForOne=false means swap currency1 -> currency0, i.e. paying art (currency1): SELL.
        _swap(key, false, -1e15);

        IExampleHook.MarketState memory s = hook.getMarketState();
        assertEq(s.swapCount, 1);
        assertGt(s.cumulativeSellVolume, 0);
        assertEq(s.cumulativeBuyVolume, 0);
    }

    function test_directSwapVolumeClassificationUsesArtTokenDeltaSign_artCurrency0() public {
        (Currency c0,) = _sorted(address(tokenA), address(tokenB));
        address art = Currency.unwrap(c0);
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(art, 0);
        assertTrue(hook.artTokenIsCurrency0());

        vm.prank(address(manager));
        hook.afterSwap(
            address(swapRouter),
            key,
            SwapParams({
                zeroForOne: false,
                amountSpecified: -1e15,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            toBalanceDelta(5 ether, -1 ether),
            ""
        );

        IExampleHook.MarketState memory afterBuy = hook.getMarketState();
        assertEq(
            afterBuy.cumulativeBuyVolume, 5 ether, "positive currency0 art delta is buy volume"
        );
        assertEq(
            afterBuy.cumulativeSellVolume, 0, "positive currency0 art delta is not sell volume"
        );

        vm.prank(address(manager));
        hook.afterSwap(
            address(swapRouter),
            key,
            SwapParams({
                zeroForOne: true,
                amountSpecified: 1e15,
                sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1
            }),
            toBalanceDelta(-3 ether, 1 ether),
            ""
        );

        IExampleHook.MarketState memory afterSell = hook.getMarketState();
        assertEq(afterSell.cumulativeBuyVolume, 5 ether, "sell must not change buy volume");
        assertEq(
            afterSell.cumulativeSellVolume, 3 ether, "negative currency0 art delta is sell volume"
        );
    }

    function test_directSwapVolumeClassificationUsesArtTokenDeltaSign_artCurrency1() public {
        (, Currency c1) = _sorted(address(tokenA), address(tokenB));
        address art = Currency.unwrap(c1);
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(art, 0);
        assertFalse(hook.artTokenIsCurrency0());

        vm.prank(address(manager));
        hook.afterSwap(
            address(swapRouter),
            key,
            SwapParams({
                zeroForOne: true,
                amountSpecified: -1e15,
                sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1
            }),
            toBalanceDelta(-1 ether, 7 ether),
            ""
        );

        IExampleHook.MarketState memory afterBuy = hook.getMarketState();
        assertEq(
            afterBuy.cumulativeBuyVolume, 7 ether, "positive currency1 art delta is buy volume"
        );
        assertEq(
            afterBuy.cumulativeSellVolume, 0, "positive currency1 art delta is not sell volume"
        );

        vm.prank(address(manager));
        hook.afterSwap(
            address(swapRouter),
            key,
            SwapParams({
                zeroForOne: false,
                amountSpecified: 1e15,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            toBalanceDelta(1 ether, -4 ether),
            ""
        );

        IExampleHook.MarketState memory afterSell = hook.getMarketState();
        assertEq(afterSell.cumulativeBuyVolume, 7 ether, "sell must not change buy volume");
        assertEq(
            afterSell.cumulativeSellVolume, 4 ether, "negative currency1 art delta is sell volume"
        );
    }

    function test_directSwapClassificationIgnoresRouterIntentParams() public {
        (Currency c0,) = _sorted(address(tokenA), address(tokenB));
        address art = Currency.unwrap(c0);
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(art, 0);
        assertTrue(hook.artTokenIsCurrency0());

        vm.prank(address(manager));
        hook.afterSwap(
            address(swapRouter),
            key,
            SwapParams({
                zeroForOne: true,
                amountSpecified: -1e15,
                sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1
            }),
            toBalanceDelta(2 ether, -1 ether),
            ""
        );

        vm.prank(address(manager));
        hook.afterSwap(
            address(swapRouter),
            key,
            SwapParams({
                zeroForOne: false,
                amountSpecified: 1e15,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            toBalanceDelta(3 ether, -1 ether),
            ""
        );

        IExampleHook.MarketState memory afterBuys = hook.getMarketState();
        assertEq(afterBuys.cumulativeBuyVolume, 5 ether, "positive art deltas count as buys");
        assertEq(afterBuys.cumulativeSellVolume, 0, "router intent must not create sell volume");

        vm.prank(address(manager));
        hook.afterSwap(
            address(swapRouter),
            key,
            SwapParams({
                zeroForOne: false,
                amountSpecified: -1e15,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            toBalanceDelta(-4 ether, 1 ether),
            ""
        );

        IExampleHook.MarketState memory afterSell = hook.getMarketState();
        assertEq(afterSell.cumulativeBuyVolume, 5 ether, "negative art delta is not buy volume");
        assertEq(afterSell.cumulativeSellVolume, 4 ether, "negative art delta is sell volume");
    }

    function test_directSwapVolumeSaturatesSignedExtremes_artCurrency0() public {
        (Currency c0,) = _sorted(address(tokenA), address(tokenB));
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(Currency.unwrap(c0), 0);
        uint128 maxSignedMagnitude = uint128(type(int128).max);

        vm.startPrank(address(manager));
        hook.afterSwap(
            address(swapRouter),
            key,
            SwapParams({
                zeroForOne: false,
                amountSpecified: -1,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            toBalanceDelta(type(int128).max, 0),
            ""
        );
        hook.afterSwap(
            address(swapRouter),
            key,
            SwapParams({
                zeroForOne: true, amountSpecified: 1, sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1
            }),
            toBalanceDelta(type(int128).min, 0),
            ""
        );
        vm.stopPrank();

        IExampleHook.MarketState memory state = hook.getMarketState();
        assertEq(
            state.cumulativeBuyVolume, maxSignedMagnitude, "max positive art delta must be a buy"
        );
        assertEq(
            state.cumulativeSellVolume,
            maxSignedMagnitude + 1,
            "min negative art delta must saturate without overflow"
        );
    }

    function test_directSwapVolumeSaturatesSignedExtremes_artCurrency1() public {
        (, Currency c1) = _sorted(address(tokenA), address(tokenB));
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(Currency.unwrap(c1), 0);
        uint128 maxSignedMagnitude = uint128(type(int128).max);

        vm.startPrank(address(manager));
        hook.afterSwap(
            address(swapRouter),
            key,
            SwapParams({
                zeroForOne: true,
                amountSpecified: -1,
                sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1
            }),
            toBalanceDelta(0, type(int128).max),
            ""
        );
        hook.afterSwap(
            address(swapRouter),
            key,
            SwapParams({
                zeroForOne: false,
                amountSpecified: 1,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            toBalanceDelta(0, type(int128).min),
            ""
        );
        vm.stopPrank();

        IExampleHook.MarketState memory state = hook.getMarketState();
        assertEq(
            state.cumulativeBuyVolume, maxSignedMagnitude, "max positive art delta must be a buy"
        );
        assertEq(
            state.cumulativeSellVolume,
            maxSignedMagnitude + 1,
            "min negative art delta must saturate without overflow"
        );
    }

    function test_directSwapClassificationIgnoresArbitraryHookData() public {
        (Currency c0,) = _sorted(address(tokenA), address(tokenB));
        address art = Currency.unwrap(c0);
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(art, 0);
        bytes memory arbitraryHookData = hex"deadbeef";

        vm.prank(address(manager));
        hook.afterSwap(
            address(swapRouter),
            key,
            SwapParams({
                zeroForOne: false,
                amountSpecified: -1e15,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            toBalanceDelta(7 ether, -1 ether),
            arbitraryHookData
        );

        IExampleHook.MarketState memory s = hook.getMarketState();
        assertEq(s.cumulativeBuyVolume, 7 ether, "classification still uses final art delta");
        assertEq(s.cumulativeSellVolume, 0, "arbitrary hook data must not create sell volume");
        assertEq(s.swapCount, 1, "arbitrary hook data must not duplicate observations");
    }

    function test_directSwapClassificationIgnoresRouterSenderIdentity() public {
        (Currency c0,) = _sorted(address(tokenA), address(tokenB));
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(Currency.unwrap(c0), 0);
        SwapParams memory params = SwapParams({
            zeroForOne: false,
            amountSpecified: -1e15,
            sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
        });

        vm.startPrank(address(manager));
        hook.afterSwap(address(0x1111), key, params, toBalanceDelta(3 ether, -1 ether), "");
        hook.afterSwap(address(0x2222), key, params, toBalanceDelta(3 ether, -1 ether), "");
        vm.stopPrank();

        IExampleHook.MarketState memory s = hook.getMarketState();
        assertEq(
            s.cumulativeBuyVolume, 6 ether, "sender identity must not alter art-flow classification"
        );
        assertEq(s.cumulativeSellVolume, 0, "sender identity must not create sell volume");
        assertEq(s.swapCount, 2, "both PoolManager observations must be counted");
    }

    function test_liquidityObservationIncrementsCounter() public {
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(address(tokenA), 0);
        _addLiquidity(key, -600, 600, 1e21);
        IExampleHook.MarketState memory s = hook.getMarketState();
        assertEq(s.liquidityEventCount, 1);
    }

    function test_entropyChangesOnEveryObservation() public {
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(address(tokenA), 0);
        bytes32 e0 = hook.getMarketState().entropy;
        _addLiquidity(key, -600, 600, 1e21);
        bytes32 e1 = hook.getMarketState().entropy;
        _swap(key, false, -1e15);
        bytes32 e2 = hook.getMarketState().entropy;
        assertTrue(e0 != e1 && e1 != e2, "entropy must advance");
    }

    function test_swapEntropyCommitsNormalizedObservation() public {
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(address(tokenA), 0);
        IExampleHook.MarketState memory beforeState = hook.getMarketState();
        uint128 artAmount = 123_456;
        int128 quoteAmount = -654_321;
        uint64 observationBlock = uint64(block.number);
        bytes32 expectedEntropy = keccak256(
            abi.encode(
                beforeState.entropy,
                true,
                true,
                uint256(artAmount),
                int128(0),
                int24(0),
                observationBlock
            )
        );

        vm.prank(address(manager));
        hook.afterSwap(
            address(swapRouter),
            key,
            SwapParams({
                zeroForOne: false,
                amountSpecified: -1e15,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            toBalanceDelta(int128(artAmount), quoteAmount),
            ""
        );

        IExampleHook.MarketState memory afterState = hook.getMarketState();
        assertEq(afterState.entropy, expectedEntropy, "swap entropy must commit normalized event");
        assertEq(afterState.cumulativeBuyVolume, uint128(artAmount), "positive art flow is a buy");
        assertEq(afterState.cumulativeSellVolume, 0, "buy observation must not add sell volume");
        assertEq(afterState.lastActivityBlock, observationBlock, "observation block is committed");
    }

    function test_swapEntropyCommitsNormalizedObservation_artIsCurrency1() public {
        (, Currency c1) = _sorted(address(tokenA), address(tokenB));
        address art = Currency.unwrap(c1);
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(art, 0);
        IExampleHook.MarketState memory beforeState = hook.getMarketState();
        int128 artAmount = -123_456;
        int128 quoteAmount = 654_321;
        uint64 observationBlock = uint64(block.number);
        bytes32 expectedEntropy = keccak256(
            abi.encode(
                beforeState.entropy,
                true,
                false,
                uint256(uint128(-artAmount)),
                int128(0),
                int24(0),
                observationBlock
            )
        );

        vm.prank(address(manager));
        hook.afterSwap(
            address(swapRouter),
            key,
            SwapParams({
                zeroForOne: false,
                amountSpecified: -1e15,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            toBalanceDelta(quoteAmount, artAmount),
            ""
        );

        IExampleHook.MarketState memory afterState = hook.getMarketState();
        assertEq(afterState.entropy, expectedEntropy, "currency1 sell must commit normalized event");
        assertEq(afterState.cumulativeBuyVolume, 0, "negative currency1 art flow is not buy volume");
        assertEq(
            afterState.cumulativeSellVolume,
            uint128(uint256(uint128(-artAmount))),
            "negative currency1 art flow is sell volume"
        );
        assertEq(afterState.lastActivityBlock, observationBlock, "observation block is committed");
    }

    function testFuzz_directObservationBandsStayCapped(
        int24 launchTick,
        int128 amount0,
        int128 amount1
    )
        public
    {
        launchTick = int24(
            bound(launchTick, TickMath.MIN_TICK + TICK_SPACING, TickMath.MAX_TICK - TICK_SPACING)
        );
        launchTick -= launchTick % TICK_SPACING;
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(address(tokenA), launchTick);

        vm.prank(address(manager));
        hook.afterSwap(
            address(swapRouter),
            key,
            SwapParams({
                zeroForOne: amount0 >= 0,
                amountSpecified: -1e15,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            toBalanceDelta(amount0, amount1),
            ""
        );

        IExampleHook.MarketState memory s = hook.getMarketState();
        assertLe(s.drawdownBand, 10_000, "drawdown band must stay capped");
        assertLe(s.recoveryBand, 10_000, "recovery band must stay capped");
        assertEq(s.lastTick, launchTick, "direct callback reads PoolManager tick");
    }

    function testFuzz_observationStateStaysBoundedForBothArtCurrencyOrderings(
        bool artIsCurrency0,
        int24 launchTick,
        int128 artAmount,
        int128 liquidityDelta
    )
        public
    {
        launchTick = int24(
            bound(launchTick, TickMath.MIN_TICK + TICK_SPACING, TickMath.MAX_TICK - TICK_SPACING)
        );
        launchTick -= launchTick % TICK_SPACING;
        address art = artIsCurrency0 ? address(tokenA) : address(tokenB);
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(art, launchTick);

        vm.prank(address(manager));
        hook.afterSwap(
            address(swapRouter),
            key,
            SwapParams({
                zeroForOne: artIsCurrency0,
                amountSpecified: -1e15,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            artIsCurrency0 ? toBalanceDelta(artAmount, 0) : toBalanceDelta(0, artAmount),
            ""
        );

        vm.prank(address(manager));
        hook.afterAddLiquidity(
            address(modifyRouter),
            key,
            ModifyLiquidityParams({
                tickLower: -600, tickUpper: 600, liquidityDelta: liquidityDelta, salt: bytes32(0)
            }),
            BalanceDeltaLibrary.ZERO_DELTA,
            BalanceDeltaLibrary.ZERO_DELTA,
            ""
        );

        IExampleHook.MarketState memory s = hook.getMarketState();
        assertLe(s.drawdownBand, 10_000, "drawdown band must stay capped");
        assertLe(s.recoveryBand, 10_000, "recovery band must stay capped");
        assertEq(s.swapCount, 1, "swap observation must be counted once");
        assertEq(s.liquidityEventCount, 1, "liquidity observation must be counted once");
        assertEq(s.lastTick, launchTick, "both callbacks must read the canonical pool tick");
        assertEq(
            s.lastActivityBlock,
            uint64(block.number),
            "observation block must be bounded and current"
        );
    }

    function test_directSwapBuyVolumeSaturatesInsteadOfOverflowing() public {
        (Currency c0,) = _sorted(address(tokenA), address(tokenB));
        address art = Currency.unwrap(c0);
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(art, 0);
        assertTrue(hook.artTokenIsCurrency0());

        for (uint256 i = 0; i < 3; ++i) {
            vm.prank(address(manager));
            hook.afterSwap(
                address(swapRouter),
                key,
                SwapParams({
                    zeroForOne: false,
                    amountSpecified: -1e15,
                    sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
                }),
                toBalanceDelta(type(int128).max, 0),
                ""
            );
        }

        IExampleHook.MarketState memory s = hook.getMarketState();
        assertEq(s.cumulativeBuyVolume, type(uint128).max, "buy volume should saturate");
        assertEq(s.cumulativeSellVolume, 0, "sell volume unchanged");
        assertEq(s.swapCount, 3, "all observations counted");
    }

    function test_directSwapSellVolumeSaturatesInsteadOfOverflowing() public {
        (Currency c0,) = _sorted(address(tokenA), address(tokenB));
        address art = Currency.unwrap(c0);
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(art, 0);
        assertTrue(hook.artTokenIsCurrency0());

        for (uint256 i = 0; i < 3; ++i) {
            vm.prank(address(manager));
            hook.afterSwap(
                address(swapRouter),
                key,
                SwapParams({
                    zeroForOne: true,
                    amountSpecified: -1e15,
                    sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1
                }),
                toBalanceDelta(type(int128).min, 0),
                ""
            );
        }

        IExampleHook.MarketState memory s = hook.getMarketState();
        assertEq(s.cumulativeBuyVolume, 0, "buy volume unchanged");
        assertEq(s.cumulativeSellVolume, type(uint128).max, "sell volume should saturate");
        assertEq(s.swapCount, 3, "all observations counted");
    }

    function test_directSwapExtremeVolumeSaturatesWhenArtIsCurrency1() public {
        (, Currency c1) = _sorted(address(tokenA), address(tokenB));
        address art = Currency.unwrap(c1);
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(art, 0);
        assertFalse(hook.artTokenIsCurrency0());

        for (uint256 i = 0; i < 3; ++i) {
            vm.prank(address(manager));
            hook.afterSwap(
                address(swapRouter),
                key,
                SwapParams({
                    zeroForOne: true,
                    amountSpecified: -1e15,
                    sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1
                }),
                toBalanceDelta(0, type(int128).max),
                ""
            );
        }

        IExampleHook.MarketState memory afterBuys = hook.getMarketState();
        assertEq(
            afterBuys.cumulativeBuyVolume, type(uint128).max, "currency1 buy volume should saturate"
        );
        assertEq(afterBuys.cumulativeSellVolume, 0, "currency1 buys must not count as sells");
        assertEq(afterBuys.swapCount, 3, "buy observations counted");

        for (uint256 i = 0; i < 3; ++i) {
            vm.prank(address(manager));
            hook.afterSwap(
                address(swapRouter),
                key,
                SwapParams({
                    zeroForOne: false,
                    amountSpecified: -1e15,
                    sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
                }),
                toBalanceDelta(0, type(int128).min),
                ""
            );
        }

        IExampleHook.MarketState memory afterSells = hook.getMarketState();
        assertEq(
            afterSells.cumulativeBuyVolume,
            type(uint128).max,
            "currency1 sells must not reduce saturated buy volume"
        );
        assertEq(
            afterSells.cumulativeSellVolume,
            type(uint128).max,
            "currency1 sell volume should saturate"
        );
        assertEq(afterSells.swapCount, 6, "all extreme currency1 observations counted");
    }

    function test_liquidityEventsAdvanceEpochByConfiguredWeight() public {
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(address(tokenA), 0);

        for (uint256 i = 0; i < 10; ++i) {
            vm.prank(address(manager));
            hook.afterAddLiquidity(
                address(modifyRouter),
                key,
                ModifyLiquidityParams({
                    tickLower: -600, tickUpper: 600, liquidityDelta: 1e21, salt: bytes32(i)
                }),
                BalanceDeltaLibrary.ZERO_DELTA,
                BalanceDeltaLibrary.ZERO_DELTA,
                ""
            );
        }

        IExampleHook.MarketState memory s = hook.getMarketState();
        assertEq(s.swapCount, 0, "liquidity-only path must not count swaps");
        assertEq(s.liquidityEventCount, 10, "all liquidity observations counted");
        assertEq(s.epoch, 1, "10 liquidity events at weight 2 should age one epoch");
    }

    function test_positiveLiquidityDeltaContributesToRollingEntropy() public {
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(address(tokenA), 0);
        IExampleHook.MarketState memory beforeState = hook.getMarketState();
        int128 liquidityDelta = 123_456;

        bytes32 expectedEntropy = keccak256(
            abi.encode(
                beforeState.entropy,
                false,
                false,
                uint256(0),
                liquidityDelta,
                int24(0),
                uint64(block.number)
            )
        );

        vm.prank(address(manager));
        hook.afterAddLiquidity(
            address(modifyRouter),
            key,
            ModifyLiquidityParams({
                tickLower: -600, tickUpper: 600, liquidityDelta: liquidityDelta, salt: bytes32(0)
            }),
            BalanceDeltaLibrary.ZERO_DELTA,
            BalanceDeltaLibrary.ZERO_DELTA,
            ""
        );

        IExampleHook.MarketState memory afterState = hook.getMarketState();
        assertEq(
            afterState.entropy, expectedEntropy, "positive liquidity delta must mix into entropy"
        );
        assertEq(afterState.liquidityEventCount, 1, "liquidity observation still counts once");
        assertEq(afterState.swapCount, 0, "liquidity observation must not count as a swap");
    }

    function test_negativeLiquidityDeltaContributesToRollingEntropy() public {
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(address(tokenA), 0);
        IExampleHook.MarketState memory beforeState = hook.getMarketState();
        int128 liquidityDelta = -123_456;

        bytes32 expectedEntropy = keccak256(
            abi.encode(
                beforeState.entropy,
                false,
                false,
                uint256(0),
                liquidityDelta,
                int24(0),
                uint64(block.number)
            )
        );

        vm.prank(address(manager));
        hook.afterAddLiquidity(
            address(modifyRouter),
            key,
            ModifyLiquidityParams({
                tickLower: -600, tickUpper: 600, liquidityDelta: liquidityDelta, salt: bytes32(0)
            }),
            BalanceDeltaLibrary.ZERO_DELTA,
            BalanceDeltaLibrary.ZERO_DELTA,
            ""
        );

        IExampleHook.MarketState memory afterState = hook.getMarketState();
        assertEq(
            afterState.entropy, expectedEntropy, "negative liquidity delta must mix into entropy"
        );
        assertEq(afterState.liquidityEventCount, 1, "liquidity observation still counts once");
        assertEq(afterState.swapCount, 0, "liquidity observation must not count as a swap");
    }

    function test_afterAddLiquidityRejectsPositiveInt128OverflowBeforeStateWrite() public {
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(address(tokenA), 0);
        bytes32 entropyBefore = hook.getMarketState().entropy;

        vm.prank(address(manager));
        vm.expectRevert(ExampleV4Hook.Int128Overflow.selector);
        hook.afterAddLiquidity(
            address(modifyRouter),
            key,
            ModifyLiquidityParams({
                tickLower: -600,
                tickUpper: 600,
                liquidityDelta: int256(type(int128).max) + 1,
                salt: bytes32(0)
            }),
            BalanceDeltaLibrary.ZERO_DELTA,
            BalanceDeltaLibrary.ZERO_DELTA,
            ""
        );

        IExampleHook.MarketState memory s = hook.getMarketState();
        assertEq(s.liquidityEventCount, 0, "positive overflow must not increment");
        assertEq(s.entropy, entropyBefore, "positive overflow must not advance entropy");
    }

    function test_afterAddLiquidityRejectsNegativeInt128OverflowBeforeStateWrite() public {
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(address(tokenA), 0);
        bytes32 entropyBefore = hook.getMarketState().entropy;

        vm.prank(address(manager));
        vm.expectRevert(ExampleV4Hook.Int128Overflow.selector);
        hook.afterAddLiquidity(
            address(modifyRouter),
            key,
            ModifyLiquidityParams({
                tickLower: -600,
                tickUpper: 600,
                liquidityDelta: int256(type(int128).min) - 1,
                salt: bytes32(0)
            }),
            BalanceDeltaLibrary.ZERO_DELTA,
            BalanceDeltaLibrary.ZERO_DELTA,
            ""
        );

        IExampleHook.MarketState memory s = hook.getMarketState();
        assertEq(s.liquidityEventCount, 0, "negative overflow must not increment");
        assertEq(s.entropy, entropyBefore, "negative overflow must not advance entropy");
    }

    // ---- focused callback gas ceilings ----

    function test_afterInitializeDirectCallbackStaysBelowHardGasCeiling() public {
        (ExampleV4Hook hook, PoolKey memory key, uint160 sqrtPriceX96) =
            _boundPool(address(tokenA), 0);

        uint256 beforeGas = gasleft();
        vm.prank(address(manager));
        hook.afterInitialize(address(swapRouter), key, sqrtPriceX96, 0);
        uint256 gasUsed = beforeGas - gasleft();

        assertLt(
            gasUsed,
            AFTER_INITIALIZE_CALLBACK_GAS_CEILING,
            "afterInitialize callback over gas ceiling"
        );
    }

    function test_afterSwapDirectCallbackStaysBelowHardGasCeiling() public {
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(address(tokenA), 0);
        _addLiquidity(key, -600, 600, 1e21);

        uint256 beforeGas = gasleft();
        vm.prank(address(manager));
        hook.afterSwap(
            address(swapRouter),
            key,
            SwapParams({
                zeroForOne: false,
                amountSpecified: -1e15,
                sqrtPriceLimitX96: TickMath.MAX_SQRT_PRICE - 1
            }),
            toBalanceDelta(1e15, -1e15),
            ""
        );
        uint256 gasUsed = beforeGas - gasleft();

        assertLt(gasUsed, AFTER_SWAP_CALLBACK_GAS_CEILING, "afterSwap callback over gas ceiling");
    }

    function test_afterAddLiquidityDirectCallbackStaysBelowHardGasCeiling() public {
        (ExampleV4Hook hook, PoolKey memory key,) = _boundPool(address(tokenA), 0);

        uint256 beforeGas = gasleft();
        vm.prank(address(manager));
        hook.afterAddLiquidity(
            address(modifyRouter),
            key,
            ModifyLiquidityParams({
                tickLower: -600, tickUpper: 600, liquidityDelta: 1e21, salt: bytes32(0)
            }),
            BalanceDeltaLibrary.ZERO_DELTA,
            BalanceDeltaLibrary.ZERO_DELTA,
            ""
        );
        uint256 gasUsed = beforeGas - gasleft();

        assertLt(
            gasUsed,
            AFTER_ADD_LIQUIDITY_CALLBACK_GAS_CEILING,
            "afterAddLiquidity callback over gas ceiling"
        );
    }

    // ---- helper ----

    function _assertPoolBindingUnset(ExampleV4Hook hook) internal view {
        assertFalse(hook.isPoolBound(), "failed bind must leave pool unbound");
        assertEq(hook.canonicalPoolId(), bytes32(0), "failed bind must not set pool id");
        assertEq(hook.currency0(), address(0), "failed bind must not set currency0");
        assertEq(hook.currency1(), address(0), "failed bind must not set currency1");
        assertEq(hook.poolFee(), 0, "failed bind must not set fee");
        assertEq(hook.poolTickSpacing(), 0, "failed bind must not set spacing");
        assertEq(hook.expectedSqrtPriceX96(), 0, "failed bind must not set expected price");
        assertEq(hook.expectedInitialTick(), 0, "failed bind must not set expected tick");
        assertFalse(hook.artTokenIsCurrency0(), "failed bind must not set token ordering");
    }

    function _boundPool(
        address art,
        int24 launchTick
    )
        internal
        returns (ExampleV4Hook hook, PoolKey memory key, uint160 sqrtPriceX96)
    {
        hook = _mineAndDeployHook(art);
        (Currency c0, Currency c1) = _sorted(address(tokenA), address(tokenB));
        key = _poolKey(hook, c0, c1);
        sqrtPriceX96 = _bindAndInit(hook, key, launchTick);
    }
}
