// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {RoscaCircles} from "../src/RoscaCircles.sol";
import {MockERC20} from "./mocks/MockERC20.sol";
import {MockPermit2} from "./mocks/MockPermit2.sol";

/// @dev Fee-on-transfer token used to prove the balance-delta defense works
///      even if a bad token were ever (mistakenly) allowlisted.
contract FeeERC20 is MockERC20 {
    constructor() MockERC20("Fee Token", "FEE") {}

    function _transfer(address from, address to, uint256 amount) internal override returns (bool) {
        uint256 fee = amount / 100; // 1% burn
        require(balanceOf[from] >= amount, "ERC20: insufficient balance");
        balanceOf[from] -= amount;
        balanceOf[to] += amount - fee;
        totalSupply -= fee;
        emit Transfer(from, to, amount - fee);
        return true;
    }
}

contract RoscaCirclesTest is Test {
    RoscaCircles internal rosca;
    MockERC20 internal wld;
    FeeERC20 internal feeToken;
    MockPermit2 internal permit2;

    address internal creator = makeAddr("creator");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    address internal stranger = makeAddr("stranger");

    uint96 internal constant CONTRIBUTION = 100e18;
    uint8 internal constant MEMBERS = 3;
    uint32 internal constant PERIOD = 7 days;
    uint32 internal constant JOIN_WINDOW = 3 days;
    uint256 internal constant START_BALANCE = 1_000_000e18;

    function setUp() public {
        wld = new MockERC20("Worldcoin", "WLD");
        feeToken = new FeeERC20();
        permit2 = new MockPermit2();

        address[] memory tokens = new address[](2);
        tokens[0] = address(wld);
        tokens[1] = address(feeToken);
        rosca = new RoscaCircles(address(permit2), tokens);

        address[5] memory users = [creator, alice, bob, carol, stranger];
        for (uint256 i = 0; i < users.length; i++) {
            wld.mint(users[i], START_BALANCE);
            feeToken.mint(users[i], START_BALANCE);
            vm.startPrank(users[i]);
            wld.approve(address(rosca), type(uint256).max);
            wld.approve(address(permit2), type(uint256).max);
            feeToken.approve(address(rosca), type(uint256).max);
            vm.stopPrank();
        }
    }

    // ------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------

    /// @dev Creates a 3-member circle (creator, alice, bob) and returns its id.
    ///      The circle auto-starts when bob (3rd member) joins.
    function _createFullCircle() internal returns (uint256 id) {
        vm.prank(creator);
        id = rosca.createCircle(address(wld), CONTRIBUTION, MEMBERS, PERIOD, JOIN_WINDOW);
        vm.prank(alice);
        rosca.join(id);
        vm.prank(bob);
        rosca.join(id);
    }

    function _contributeAll(uint256 id) internal {
        vm.prank(creator);
        rosca.contribute(id);
        vm.prank(alice);
        rosca.contribute(id);
        vm.prank(bob);
        rosca.contribute(id);
    }

    function _status(uint256 id) internal view returns (RoscaCircles.Status s) {
        (,,,,,,,, s,,) = rosca.circles(id);
    }

    // ------------------------------------------------------------------
    // Constructor
    // ------------------------------------------------------------------

    function test_ConstructorSetsAllowlist() public view {
        assertTrue(rosca.allowedToken(address(wld)));
        assertFalse(rosca.allowedToken(address(0xdead)));
        assertEq(address(rosca.PERMIT2()), address(permit2));
    }

    function test_ConstructorRevertsOnBadParams() public {
        address[] memory tokens = new address[](1);
        tokens[0] = address(wld);

        vm.expectRevert(RoscaCircles.InvalidParams.selector);
        new RoscaCircles(address(0), tokens);

        vm.expectRevert(RoscaCircles.InvalidParams.selector);
        new RoscaCircles(address(permit2), new address[](0));

        tokens[0] = address(0);
        vm.expectRevert(RoscaCircles.InvalidParams.selector);
        new RoscaCircles(address(permit2), tokens);
    }

    // ------------------------------------------------------------------
    // createCircle
    // ------------------------------------------------------------------

    function test_CreateCircle() public {
        vm.prank(creator);
        uint256 id = rosca.createCircle(address(wld), CONTRIBUTION, MEMBERS, PERIOD, JOIN_WINDOW);

        assertEq(id, 1);
        assertEq(rosca.nextCircleId(), 2);
        (
            address cCreator,
            uint96 contribution,
            address token,
            uint40 startTime,
            uint40 joinDeadline,
            uint8 maxMembers,
            uint8 currentRound,
            ,
            RoscaCircles.Status status,
            uint32 periodDuration,
            uint16 contributedCount
        ) = rosca.circles(id);
        assertEq(cCreator, creator);
        assertEq(contribution, CONTRIBUTION);
        assertEq(token, address(wld));
        assertEq(startTime, 0);
        assertEq(joinDeadline, block.timestamp + JOIN_WINDOW);
        assertEq(maxMembers, MEMBERS);
        assertEq(currentRound, 0);
        assertEq(uint8(status), uint8(RoscaCircles.Status.Open));
        assertEq(periodDuration, PERIOD);
        assertEq(contributedCount, 0);

        assertEq(rosca.memberCount(id), 1);
        assertTrue(rosca.isMember(id, creator));
        assertEq(rosca.getMembers(id)[0], creator);
    }

    function test_CirclesOfTracksHistory() public {
        // create + join are both recorded, append-only across circles
        vm.prank(creator);
        uint256 id1 = rosca.createCircle(address(wld), CONTRIBUTION, MEMBERS, PERIOD, JOIN_WINDOW);
        vm.prank(alice);
        rosca.join(id1);

        vm.prank(alice);
        uint256 id2 = rosca.createCircle(address(wld), CONTRIBUTION, MEMBERS, PERIOD, JOIN_WINDOW);

        uint256[] memory ofCreator = rosca.circlesOf(creator);
        assertEq(ofCreator.length, 1);
        assertEq(ofCreator[0], id1);

        uint256[] memory ofAlice = rosca.circlesOf(alice);
        assertEq(ofAlice.length, 2);
        assertEq(ofAlice[0], id1);
        assertEq(ofAlice[1], id2);

        // leave does NOT remove history (append-only); membership flag flips off
        vm.prank(alice);
        rosca.leave(id1);
        assertEq(rosca.circlesOf(alice).length, 2);
        assertFalse(rosca.isMember(id1, alice));

        // re-join appends again
        vm.prank(alice);
        rosca.join(id1);
        assertEq(rosca.circlesOf(alice).length, 3);
        assertTrue(rosca.isMember(id1, alice));

        assertEq(rosca.circlesOf(bob).length, 0);
    }

    function test_CreateCircleRevertsOnBadParams() public {
        vm.startPrank(creator);

        vm.expectRevert(RoscaCircles.TokenNotAllowed.selector);
        rosca.createCircle(address(0xdead), CONTRIBUTION, MEMBERS, PERIOD, JOIN_WINDOW);

        vm.expectRevert(RoscaCircles.InvalidParams.selector);
        rosca.createCircle(address(wld), 0, MEMBERS, PERIOD, JOIN_WINDOW);

        vm.expectRevert(RoscaCircles.InvalidParams.selector);
        rosca.createCircle(address(wld), CONTRIBUTION, 2, PERIOD, JOIN_WINDOW); // < MIN_MEMBERS

        vm.expectRevert(RoscaCircles.InvalidParams.selector);
        rosca.createCircle(address(wld), CONTRIBUTION, 21, PERIOD, JOIN_WINDOW); // > MAX_MEMBERS

        vm.expectRevert(RoscaCircles.InvalidParams.selector);
        rosca.createCircle(address(wld), CONTRIBUTION, MEMBERS, 1 hours, JOIN_WINDOW); // < MIN_PERIOD

        vm.expectRevert(RoscaCircles.InvalidParams.selector);
        rosca.createCircle(address(wld), CONTRIBUTION, MEMBERS, 32 days, JOIN_WINDOW); // > MAX_PERIOD

        vm.expectRevert(RoscaCircles.InvalidParams.selector);
        rosca.createCircle(address(wld), CONTRIBUTION, MEMBERS, PERIOD, 0); // joinWindow == 0

        vm.expectRevert(RoscaCircles.InvalidParams.selector);
        rosca.createCircle(address(wld), CONTRIBUTION, MEMBERS, PERIOD, 32 days); // > MAX_JOIN_WINDOW

        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // join / leave / cancel
    // ------------------------------------------------------------------

    function test_JoinAutoStartsWhenFull() public {
        vm.prank(creator);
        uint256 id = rosca.createCircle(address(wld), CONTRIBUTION, MEMBERS, PERIOD, JOIN_WINDOW);

        vm.prank(alice);
        rosca.join(id);
        assertEq(uint8(_status(id)), uint8(RoscaCircles.Status.Open));

        vm.prank(bob);
        rosca.join(id);
        assertEq(uint8(_status(id)), uint8(RoscaCircles.Status.Active));

        (,,, uint40 startTime,,,,,,,) = rosca.circles(id);
        assertEq(startTime, block.timestamp);

        address[] memory mems = rosca.getMembers(id);
        assertEq(mems.length, 3);
        assertEq(mems[0], creator);
        assertEq(mems[1], alice);
        assertEq(mems[2], bob);
    }

    function test_JoinReverts() public {
        vm.prank(creator);
        uint256 id = rosca.createCircle(address(wld), CONTRIBUTION, MEMBERS, PERIOD, JOIN_WINDOW);

        // duplicate join
        vm.prank(creator);
        vm.expectRevert(RoscaCircles.AlreadyMember.selector);
        rosca.join(id);

        // nonexistent circle
        vm.prank(alice);
        vm.expectRevert(RoscaCircles.NotOpen.selector);
        rosca.join(999);

        // past join deadline
        vm.warp(block.timestamp + JOIN_WINDOW + 1);
        vm.prank(alice);
        vm.expectRevert(RoscaCircles.JoinClosed.selector);
        rosca.join(id);
    }

    function test_JoinRevertsWhenActive() public {
        uint256 id = _createFullCircle();
        vm.prank(carol);
        vm.expectRevert(RoscaCircles.NotOpen.selector);
        rosca.join(id);
    }

    function test_LeavePreservesJoinOrder() public {
        vm.prank(creator);
        uint256 id = rosca.createCircle(address(wld), CONTRIBUTION, 4, PERIOD, JOIN_WINDOW);
        vm.prank(alice);
        rosca.join(id);
        vm.prank(bob);
        rosca.join(id);

        vm.prank(alice);
        rosca.leave(id);

        address[] memory mems = rosca.getMembers(id);
        assertEq(mems.length, 2);
        assertEq(mems[0], creator);
        assertEq(mems[1], bob); // order preserved after alice left
        assertFalse(rosca.isMember(id, alice));

        // alice can rejoin
        vm.prank(alice);
        rosca.join(id);
        assertEq(rosca.getMembers(id)[2], alice);
    }

    function test_LeaveReverts() public {
        vm.prank(creator);
        uint256 id = rosca.createCircle(address(wld), CONTRIBUTION, MEMBERS, PERIOD, JOIN_WINDOW);
        vm.prank(alice);
        rosca.join(id);

        vm.prank(creator);
        vm.expectRevert(RoscaCircles.CreatorCannotLeave.selector);
        rosca.leave(id);

        vm.prank(stranger);
        vm.expectRevert(RoscaCircles.NotMember.selector);
        rosca.leave(id);

        vm.prank(bob);
        rosca.join(id); // circle starts
        vm.prank(alice);
        vm.expectRevert(RoscaCircles.NotOpen.selector);
        rosca.leave(id);
    }

    function test_Cancel() public {
        vm.prank(creator);
        uint256 id = rosca.createCircle(address(wld), CONTRIBUTION, MEMBERS, PERIOD, JOIN_WINDOW);

        // stranger cannot cancel before the join deadline
        vm.prank(stranger);
        vm.expectRevert(RoscaCircles.NotAuthorized.selector);
        rosca.cancel(id);

        // creator can cancel any time while open
        vm.prank(creator);
        rosca.cancel(id);
        assertEq(uint8(_status(id)), uint8(RoscaCircles.Status.Cancelled));

        // anyone can cancel an expired unfilled circle
        vm.prank(creator);
        uint256 id2 = rosca.createCircle(address(wld), CONTRIBUTION, MEMBERS, PERIOD, JOIN_WINDOW);
        vm.warp(block.timestamp + JOIN_WINDOW + 1);
        vm.prank(stranger);
        rosca.cancel(id2);
        assertEq(uint8(_status(id2)), uint8(RoscaCircles.Status.Cancelled));
    }

    function test_CancelRevertsWhenActive() public {
        uint256 id = _createFullCircle();
        vm.prank(creator);
        vm.expectRevert(RoscaCircles.NotOpen.selector);
        rosca.cancel(id);
    }

    // ------------------------------------------------------------------
    // Full happy-path lifecycle
    // ------------------------------------------------------------------

    function test_FullLifecycle_ExactBalances() public {
        uint256 id = _createFullCircle();
        uint256 pot = uint256(CONTRIBUTION) * MEMBERS;
        assertEq(rosca.potSize(id), pot);

        // Round 0 -> alice (creator receives LAST)
        assertEq(rosca.payoutRecipient(id, 0), alice);
        assertEq(rosca.payoutRecipient(id, 1), bob);
        assertEq(rosca.payoutRecipient(id, 2), creator);

        // --- Round 0 ---
        _contributeAll(id);
        assertEq(wld.balanceOf(alice), START_BALANCE - CONTRIBUTION + pot);
        assertEq(wld.balanceOf(address(rosca)), 0); // escrow empties every settle

        // --- Round 1 ---
        _contributeAll(id);
        assertEq(wld.balanceOf(bob), START_BALANCE - 2 * CONTRIBUTION + pot);

        // --- Round 2 ---
        _contributeAll(id);
        assertEq(wld.balanceOf(creator), START_BALANCE - 3 * CONTRIBUTION + pot);

        // Everyone ends exactly flat; contract holds nothing.
        assertEq(wld.balanceOf(creator), START_BALANCE);
        assertEq(wld.balanceOf(alice), START_BALANCE);
        assertEq(wld.balanceOf(bob), START_BALANCE);
        assertEq(wld.balanceOf(address(rosca)), 0);
        assertEq(uint8(_status(id)), uint8(RoscaCircles.Status.Completed));
    }

    function test_PartialRoundEscrowsFunds() public {
        uint256 id = _createFullCircle();
        vm.prank(creator);
        rosca.contribute(id);
        vm.prank(alice);
        rosca.contribute(id);
        // 2 of 3 contributed — funds escrowed, round not settled.
        assertEq(wld.balanceOf(address(rosca)), 2 * uint256(CONTRIBUTION));
        (,,,,,, uint8 currentRound,,,, uint16 contributedCount) = rosca.circles(id);
        assertEq(currentRound, 0);
        assertEq(contributedCount, 2);
    }

    // ------------------------------------------------------------------
    // contribute guards
    // ------------------------------------------------------------------

    function test_ContributeReverts() public {
        vm.prank(creator);
        uint256 id = rosca.createCircle(address(wld), CONTRIBUTION, MEMBERS, PERIOD, JOIN_WINDOW);

        // circle not active yet
        vm.prank(creator);
        vm.expectRevert(RoscaCircles.NotActive.selector);
        rosca.contribute(id);

        vm.prank(alice);
        rosca.join(id);
        vm.prank(bob);
        rosca.join(id); // starts

        // non-member
        vm.prank(stranger);
        vm.expectRevert(RoscaCircles.NotMember.selector);
        rosca.contribute(id);

        // double contribute
        vm.startPrank(creator);
        rosca.contribute(id);
        vm.expectRevert(RoscaCircles.AlreadyContributed.selector);
        rosca.contribute(id);
        vm.stopPrank();

        // after round deadline
        vm.warp(block.timestamp + PERIOD + 1);
        vm.prank(alice);
        vm.expectRevert(RoscaCircles.RoundClosed.selector);
        rosca.contribute(id);
    }

    function test_ContributeRevertsAfterCompletion() public {
        uint256 id = _createFullCircle();
        _contributeAll(id);
        _contributeAll(id);
        _contributeAll(id); // completed
        vm.prank(creator);
        vm.expectRevert(RoscaCircles.NotActive.selector);
        rosca.contribute(id);
    }

    function test_ContributeRevertsWithoutAllowance() public {
        uint256 id = _createFullCircle();
        vm.startPrank(creator);
        wld.approve(address(rosca), 0);
        vm.expectRevert();
        rosca.contribute(id);
        vm.stopPrank();
    }

    /// @dev Balance-delta defense: even an allowlisted fee-on-transfer token
    ///      cannot poison the escrow accounting — contribution reverts instead.
    function test_FeeOnTransferTokenRejected() public {
        vm.prank(creator);
        uint256 id = rosca.createCircle(address(feeToken), CONTRIBUTION, MEMBERS, PERIOD, JOIN_WINDOW);
        vm.prank(alice);
        rosca.join(id);
        vm.prank(bob);
        rosca.join(id);

        vm.prank(creator);
        vm.expectRevert(RoscaCircles.TransferAmountMismatch.selector);
        rosca.contribute(id);
    }

    // ------------------------------------------------------------------
    // Permit2 path
    // ------------------------------------------------------------------

    function test_ContributeWithPermit2() public {
        uint256 id = _createFullCircle();

        vm.prank(creator);
        rosca.contributeWithPermit2(id, 1, block.timestamp + 1 hours, "sig");
        vm.prank(alice);
        rosca.contributeWithPermit2(id, 2, block.timestamp + 1 hours, "sig");
        vm.prank(bob);
        rosca.contributeWithPermit2(id, 3, block.timestamp + 1 hours, "sig");

        // Round 0 settled to alice through the permit2 path.
        assertEq(wld.balanceOf(alice), START_BALANCE - CONTRIBUTION + uint256(CONTRIBUTION) * MEMBERS);
        assertEq(wld.balanceOf(address(rosca)), 0);
    }

    function test_Permit2ExpiredReverts() public {
        uint256 id = _createFullCircle();
        vm.warp(block.timestamp + 10);
        vm.prank(creator);
        vm.expectRevert("Permit2: expired");
        rosca.contributeWithPermit2(id, 1, block.timestamp - 1, "sig");
    }

    // ------------------------------------------------------------------
    // Default & refunds
    // ------------------------------------------------------------------

    function test_DefaultFlow_ExactRefunds() public {
        uint256 id = _createFullCircle();
        uint256 pot = uint256(CONTRIBUTION) * MEMBERS;
        uint256 start = block.timestamp;

        // Round 0 completes -> alice gets pot.
        _contributeAll(id);

        // Round 1: creator and alice pay; bob defaults.
        vm.prank(creator);
        rosca.contribute(id);
        vm.prank(alice);
        rosca.contribute(id);

        // Cannot default before the round deadline.
        vm.expectRevert(RoscaCircles.RoundNotExpired.selector);
        rosca.markDefaulted(id);

        vm.warp(start + 2 * uint256(PERIOD) + 1); // past round-1 deadline

        // bob can no longer contribute.
        vm.prank(bob);
        vm.expectRevert(RoscaCircles.RoundClosed.selector);
        rosca.contribute(id);

        rosca.markDefaulted(id); // callable by anyone
        assertEq(uint8(_status(id)), uint8(RoscaCircles.Status.Defaulted));

        // Contributors of the broken round pull their money back.
        vm.prank(creator);
        rosca.claimRefund(id);
        vm.prank(alice);
        rosca.claimRefund(id);

        // Defaulter has nothing to claim.
        vm.prank(bob);
        vm.expectRevert(RoscaCircles.NothingToRefund.selector);
        rosca.claimRefund(id);

        // Double-claim blocked.
        vm.prank(creator);
        vm.expectRevert(RoscaCircles.NothingToRefund.selector);
        rosca.claimRefund(id);

        // Exact final balances:
        // creator: -100 (r0)         -100 (r1) +100 (refund)   => -100
        // alice:   -100 (r0) +300 (pot) -100 (r1) +100 (refund) => +200
        // bob:     -100 (r0)                                    => -100
        assertEq(wld.balanceOf(creator), START_BALANCE - CONTRIBUTION);
        assertEq(wld.balanceOf(alice), START_BALANCE - 2 * uint256(CONTRIBUTION) + pot + CONTRIBUTION);
        assertEq(wld.balanceOf(bob), START_BALANCE - CONTRIBUTION);
        // Escrow fully drained — nothing stranded.
        assertEq(wld.balanceOf(address(rosca)), 0);
    }

    function test_MarkDefaultedReverts() public {
        vm.prank(creator);
        uint256 id = rosca.createCircle(address(wld), CONTRIBUTION, MEMBERS, PERIOD, JOIN_WINDOW);

        vm.expectRevert(RoscaCircles.NotActive.selector);
        rosca.markDefaulted(id);

        vm.prank(alice);
        rosca.join(id);
        vm.prank(bob);
        rosca.join(id);

        vm.expectRevert(RoscaCircles.RoundNotExpired.selector);
        rosca.markDefaulted(id);
    }

    function test_ClaimRefundRevertsWhenNotDefaulted() public {
        uint256 id = _createFullCircle();
        vm.prank(creator);
        rosca.contribute(id);
        vm.prank(creator);
        vm.expectRevert(RoscaCircles.NotDefaulted.selector);
        rosca.claimRefund(id);
    }

    // ------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------

    function test_PayoutRecipientRevertsBeforeFull() public {
        vm.prank(creator);
        uint256 id = rosca.createCircle(address(wld), CONTRIBUTION, MEMBERS, PERIOD, JOIN_WINDOW);
        vm.expectRevert(RoscaCircles.InvalidParams.selector);
        rosca.payoutRecipient(id, 0);
    }

    function test_RoundDeadline() public {
        uint256 id = _createFullCircle();
        (,,, uint40 startTime,,,,,,,) = rosca.circles(id);
        assertEq(rosca.roundDeadline(id, 0), uint256(startTime) + PERIOD);
        assertEq(rosca.roundDeadline(id, 2), uint256(startTime) + 3 * uint256(PERIOD));
    }

    function test_RoundDeadlineRevertsBeforeStart() public {
        vm.prank(creator);
        uint256 id = rosca.createCircle(address(wld), CONTRIBUTION, MEMBERS, PERIOD, JOIN_WINDOW);
        vm.expectRevert(RoscaCircles.InvalidParams.selector);
        rosca.roundDeadline(id, 0);
    }

    // ------------------------------------------------------------------
    // Fuzz: full lifecycle with arbitrary size & amounts
    // ------------------------------------------------------------------

    function testFuzz_FullLifecycle(uint8 nSeed, uint96 cSeed, uint32 periodSeed) public {
        uint256 n = bound(uint256(nSeed), 3, 20);
        uint96 c = uint96(bound(uint256(cSeed), 1, 1e27));
        uint32 period = uint32(bound(uint256(periodSeed), 1 days, 31 days));

        address[] memory mems = new address[](n);
        for (uint256 i = 0; i < n; i++) {
            mems[i] = address(uint160(0xA000 + i));
            wld.mint(mems[i], uint256(c) * n);
            vm.prank(mems[i]);
            wld.approve(address(rosca), type(uint256).max);
        }

        vm.prank(mems[0]);
        uint256 id = rosca.createCircle(address(wld), c, uint8(n), period, JOIN_WINDOW);
        for (uint256 i = 1; i < n; i++) {
            vm.prank(mems[i]);
            rosca.join(id);
        }
        assertEq(uint8(_status(id)), uint8(RoscaCircles.Status.Active));

        // Play every round; check each recipient receives exactly the pot.
        for (uint256 r = 0; r < n; r++) {
            address recipient = rosca.payoutRecipient(id, r);
            uint256 before = wld.balanceOf(recipient);
            for (uint256 i = 0; i < n; i++) {
                vm.prank(mems[i]);
                rosca.contribute(id);
            }
            // Recipient paid c into the round and received the whole pot.
            assertEq(wld.balanceOf(recipient), before - c + uint256(c) * n);
        }

        assertEq(uint8(_status(id)), uint8(RoscaCircles.Status.Completed));
        assertEq(wld.balanceOf(address(rosca)), 0);
        // Conservation: every member ends exactly where they started.
        for (uint256 i = 0; i < n; i++) {
            assertEq(wld.balanceOf(mems[i]), uint256(c) * n);
        }
        // Creator (index 0) received the final round.
        assertEq(rosca.payoutRecipient(id, n - 1), mems[0]);
    }

    // ------------------------------------------------------------------
    // Fuzz: default at an arbitrary round with an arbitrary defaulter
    // ------------------------------------------------------------------

    function testFuzz_DefaultAndRefunds(
        uint8 nSeed,
        uint8 defaultRoundSeed,
        uint8 defaulterSeed,
        uint96 cSeed
    ) public {
        uint256 n = bound(uint256(nSeed), 3, 10);
        uint256 dRound = bound(uint256(defaultRoundSeed), 0, n - 1);
        uint256 defaulterIdx = bound(uint256(defaulterSeed), 0, n - 1);
        uint96 c = uint96(bound(uint256(cSeed), 1, 1e27));

        address[] memory mems = new address[](n);
        uint256[] memory paid = new uint256[](n);
        uint256[] memory received = new uint256[](n);
        for (uint256 i = 0; i < n; i++) {
            mems[i] = address(uint160(0xB000 + i));
            wld.mint(mems[i], uint256(c) * n);
            vm.prank(mems[i]);
            wld.approve(address(rosca), type(uint256).max);
        }

        vm.prank(mems[0]);
        uint256 id = rosca.createCircle(address(wld), c, uint8(n), PERIOD, JOIN_WINDOW);
        for (uint256 i = 1; i < n; i++) {
            vm.prank(mems[i]);
            rosca.join(id);
        }
        uint256 start = block.timestamp;

        // Fully play rounds [0, dRound).
        for (uint256 r = 0; r < dRound; r++) {
            for (uint256 i = 0; i < n; i++) {
                vm.prank(mems[i]);
                rosca.contribute(id);
                paid[i] += c;
            }
            uint256 recipientIdx = (r + 1) % n;
            received[recipientIdx] += uint256(c) * n;
        }

        // Round dRound: everyone except the defaulter pays.
        for (uint256 i = 0; i < n; i++) {
            if (i == defaulterIdx) continue;
            vm.prank(mems[i]);
            rosca.contribute(id);
            paid[i] += c;
        }

        vm.warp(start + (dRound + 1) * uint256(PERIOD) + 1);
        rosca.markDefaulted(id);

        // Refunds: everyone who paid into the broken round claims.
        for (uint256 i = 0; i < n; i++) {
            if (i == defaulterIdx) {
                vm.prank(mems[i]);
                vm.expectRevert(RoscaCircles.NothingToRefund.selector);
                rosca.claimRefund(id);
            } else {
                vm.prank(mems[i]);
                rosca.claimRefund(id);
                received[i] += c;
            }
        }

        // Escrow fully drained; every balance exactly explainable.
        assertEq(wld.balanceOf(address(rosca)), 0);
        for (uint256 i = 0; i < n; i++) {
            assertEq(wld.balanceOf(mems[i]), uint256(c) * n - paid[i] + received[i]);
        }
    }
}
