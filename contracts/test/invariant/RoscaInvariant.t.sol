// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {RoscaCircles} from "../../src/RoscaCircles.sol";
import {MockERC20} from "../mocks/MockERC20.sol";

/// @dev Bounded, guard-replicating action handler for invariant fuzzing.
///      Every action picks a random actor and a random circle, checks the same
///      preconditions the contract enforces, and only then acts — so runs are
///      dense with successful state transitions across the whole lifecycle:
///      create → join/leave/cancel → contribute → settle → default → refund.
contract RoscaHandler is Test {
    RoscaCircles public immutable rosca;
    MockERC20 public immutable token;

    address[] public actors;
    uint256[] public circleIds;
    mapping(bytes32 => uint256) public calls;

    uint32 internal constant PERIOD_MIN = 1 days;
    uint32 internal constant PERIOD_MAX = 31 days;

    constructor(RoscaCircles rosca_, MockERC20 token_) {
        rosca = rosca_;
        token = token_;
        for (uint256 i = 0; i < 6; i++) {
            address a = address(uint160(0xC0FFEE + i));
            actors.push(a);
            token.mint(a, 1e40);
            vm.prank(a);
            token.approve(address(rosca), type(uint256).max);
        }
    }

    function circleCount() external view returns (uint256) {
        return circleIds.length;
    }

    // ------------------------------------------------------------------
    // Actions
    // ------------------------------------------------------------------

    function createCircle(uint256 actorSeed, uint96 cSeed, uint8 nSeed, uint32 pSeed) external {
        calls["create"]++;
        address actor = _actor(actorSeed);
        uint96 c = uint96(bound(uint256(cSeed), 1, 1e24));
        uint8 n = uint8(bound(uint256(nSeed), 3, 6));
        uint32 p = uint32(bound(uint256(pSeed), PERIOD_MIN, PERIOD_MAX));

        vm.prank(actor);
        uint256 id = rosca.createCircle(address(token), c, n, p, 31 days);
        circleIds.push(id);
    }

    function join(uint256 actorSeed, uint256 circleSeed) external {
        calls["join"]++;
        uint256 id = _circle(circleSeed);
        if (id == 0) return;
        address actor = _actor(actorSeed);

        (,,,, uint40 joinDeadline,,,, RoscaCircles.Status status,,) = rosca.circles(id);
        if (status != RoscaCircles.Status.Open) return;
        if (block.timestamp > joinDeadline) return;
        if (rosca.isMember(id, actor)) return;

        vm.prank(actor);
        rosca.join(id);
    }

    function leave(uint256 actorSeed, uint256 circleSeed) external {
        calls["leave"]++;
        uint256 id = _circle(circleSeed);
        if (id == 0) return;
        address actor = _actor(actorSeed);

        (address creator,,,,,,,, RoscaCircles.Status status,,) = rosca.circles(id);
        if (status != RoscaCircles.Status.Open) return;
        if (!rosca.isMember(id, actor)) return;
        if (actor == creator) return;

        vm.prank(actor);
        rosca.leave(id);
    }

    function cancel(uint256 actorSeed, uint256 circleSeed) external {
        calls["cancel"]++;
        uint256 id = _circle(circleSeed);
        if (id == 0) return;
        address actor = _actor(actorSeed);

        (address creator,,,, uint40 joinDeadline,,,, RoscaCircles.Status status,,) = rosca.circles(id);
        if (status != RoscaCircles.Status.Open) return;
        if (actor != creator && block.timestamp <= joinDeadline) return;

        vm.prank(actor);
        rosca.cancel(id);
    }

    function contribute(uint256 actorSeed, uint256 circleSeed) external {
        calls["contribute"]++;
        uint256 id = _circle(circleSeed);
        if (id == 0) return;
        address actor = _actor(actorSeed);

        (,,,,,, uint8 currentRound,, RoscaCircles.Status status,,) = rosca.circles(id);
        if (status != RoscaCircles.Status.Active) return;
        if (!rosca.isMember(id, actor)) return;
        if (rosca.hasContributed(id, currentRound, actor)) return;
        if (block.timestamp > rosca.roundDeadline(id, currentRound)) return;

        vm.prank(actor);
        rosca.contribute(id);
    }

    function markDefaulted(uint256 circleSeed) external {
        calls["default"]++;
        uint256 id = _circle(circleSeed);
        if (id == 0) return;

        (,,,,,, uint8 currentRound,, RoscaCircles.Status status,,) = rosca.circles(id);
        if (status != RoscaCircles.Status.Active) return;
        if (block.timestamp <= rosca.roundDeadline(id, currentRound)) return;

        rosca.markDefaulted(id);
    }

    function claimRefund(uint256 actorSeed, uint256 circleSeed) external {
        calls["refund"]++;
        uint256 id = _circle(circleSeed);
        if (id == 0) return;
        address actor = _actor(actorSeed);

        (,,,,,,, uint8 defaultRound, RoscaCircles.Status status,,) = rosca.circles(id);
        if (status != RoscaCircles.Status.Defaulted) return;
        if (!rosca.hasContributed(id, defaultRound, actor)) return;
        if (rosca.hasRefunded(id, actor)) return;

        vm.prank(actor);
        rosca.claimRefund(id);
    }

    /// @dev Advance time up to 8 days — long enough to blow past round
    ///      deadlines and join windows, forcing default/cancel paths.
    function warp(uint256 secondsSeed) external {
        calls["warp"]++;
        vm.warp(block.timestamp + bound(secondsSeed, 1 hours, 8 days));
    }

    // ------------------------------------------------------------------
    // Internals
    // ------------------------------------------------------------------

    function _actor(uint256 seed) internal view returns (address) {
        return actors[bound(seed, 0, actors.length - 1)];
    }

    function _circle(uint256 seed) internal view returns (uint256) {
        if (circleIds.length == 0) return 0;
        return circleIds[bound(seed, 0, circleIds.length - 1)];
    }
}

/// @title Invariant proofs for RoscaCircles
/// @dev THE property that makes this escrow safe to hold strangers' money:
///      at every reachable state, the contract's token balance equals exactly
///      what it owes — current-round escrow of active circles plus unclaimed
///      refunds of defaulted circles. Nothing can be drained, nothing stranded.
contract RoscaInvariantTest is Test {
    RoscaCircles internal rosca;
    MockERC20 internal token;
    RoscaHandler internal handler;

    function setUp() public {
        token = new MockERC20("Worldcoin", "WLD");
        address[] memory tokens = new address[](1);
        tokens[0] = address(token);
        rosca = new RoscaCircles(address(0xBEEF), tokens); // permit2 unused here

        handler = new RoscaHandler(rosca, token);

        bytes4[] memory selectors = new bytes4[](8);
        selectors[0] = RoscaHandler.createCircle.selector;
        selectors[1] = RoscaHandler.join.selector;
        selectors[2] = RoscaHandler.leave.selector;
        selectors[3] = RoscaHandler.cancel.selector;
        selectors[4] = RoscaHandler.contribute.selector;
        selectors[5] = RoscaHandler.markDefaulted.selector;
        selectors[6] = RoscaHandler.claimRefund.selector;
        selectors[7] = RoscaHandler.warp.selector;
        targetSelector(FuzzSelector({addr: address(handler), selectors: selectors}));
        targetContract(address(handler));
    }

    /// @notice Solvency: balance == exact sum of outstanding obligations.
    function invariant_Solvency() public view {
        uint256 expected;
        uint256 count = handler.circleCount();
        for (uint256 i = 0; i < count; i++) {
            uint256 id = handler.circleIds(i);
            (
                ,
                uint96 contribution,
                ,
                ,
                ,
                ,
                ,
                uint8 defaultRound,
                RoscaCircles.Status status,
                ,
                uint16 contributedCount
            ) = rosca.circles(id);

            if (status == RoscaCircles.Status.Active) {
                expected += uint256(contribution) * contributedCount;
            } else if (status == RoscaCircles.Status.Defaulted) {
                address[] memory mems = rosca.getMembers(id);
                for (uint256 j = 0; j < mems.length; j++) {
                    if (
                        rosca.hasContributed(id, defaultRound, mems[j])
                            && !rosca.hasRefunded(id, mems[j])
                    ) {
                        expected += contribution;
                    }
                }
            }
            // Open / Cancelled / Completed circles hold nothing.
        }
        assertEq(token.balanceOf(address(rosca)), expected, "escrow balance != obligations");
    }

    /// @notice State-machine sanity: an active circle's round pointer and
    ///         contribution counter can never exceed their bounds (a full
    ///         round settles atomically, so count < members always holds).
    function invariant_ActiveStateBounds() public view {
        uint256 count = handler.circleCount();
        for (uint256 i = 0; i < count; i++) {
            uint256 id = handler.circleIds(i);
            (
                ,
                ,
                ,
                ,
                ,
                uint8 maxMembers,
                uint8 currentRound,
                ,
                RoscaCircles.Status status,
                ,
                uint16 contributedCount
            ) = rosca.circles(id);
            if (status == RoscaCircles.Status.Active) {
                assertLt(currentRound, maxMembers, "round out of range");
                assertLt(contributedCount, maxMembers, "unsettled full round");
                assertEq(rosca.memberCount(id), maxMembers, "active but not full");
            }
        }
    }
}
