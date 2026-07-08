// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ISignatureTransfer} from "./interfaces/ISignatureTransfer.sol";

/// @title RoscaCircles — human-verified rotating savings circles (ROSCA) escrow
/// @author Circles (built for World App mini app "Circles")
/// @notice On-chain escrow for rotating savings circles. A fixed group of members
///         each contributes a fixed amount per round; each round the full pot is
///         paid out to one member, rotating until every member has received the
///         pot exactly once.
///
/// @dev DESIGN PRINCIPLES (trust-minimized by construction):
///      1. NO ADMIN KEYS. No owner, no upgradability, no pause over funds.
///         The token allowlist is fixed at deployment. Nobody can touch escrowed
///         funds except through the rules below.
///      2. MINIMAL ESCROW WINDOW. The contract only ever holds the CURRENT
///         round's contributions. The moment the last member contributes, the
///         pot is paid out in the same transaction. Solvency invariant:
///         balance == (current-round contributions of active circles)
///                  + (unclaimed refunds of defaulted circles).
///      3. CREATOR PAYS FIRST, COLLECTS LAST. Payout order is join order
///         shifted by one, so the creator (member index 0) receives the final
///         round. The circle organizer carries the tail risk, not the invitees.
///      4. FAIL-SAFE DEFAULT PATH. If any member misses a round deadline, the
///         circle can be marked defaulted and every member who DID pay that
///         round pull-withdraws their contribution back. Prior rounds are
///         already settled. No funds can be stranded.
///      5. PULL-BASED REFUNDS, CEI everywhere, reentrancy-guarded externals,
///         balance-delta checks on inbound transfers (fee-on-transfer safety),
///         O(1) round settlement (no unbounded loops in state-changing paths).
///
///      KNOWN SOCIAL RISK (inherent to every ROSCA, on- or off-chain): members
///      who already received a payout in earlier rounds and then stop paying
///      come out ahead. Mitigations live at the app layer: World ID
///      proof-of-personhood (one human = one identity, permanent on-chain
///      history), creator-curated membership, and creator-collects-last.
contract RoscaCircles is ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ---------------------------------------------------------------------
    // Types
    // ---------------------------------------------------------------------

    enum Status {
        None,      // circle does not exist
        Open,      // accepting members
        Active,    // full; rounds in progress
        Completed, // all rounds settled
        Cancelled, // never filled / cancelled before start (no funds held)
        Defaulted  // a round deadline was missed; refunds claimable
    }

    /// @dev Packed into 3 storage slots.
    struct Circle {
        // ---- slot 0 ----
        address creator;        // 20 bytes
        uint96 contribution;    // 12 bytes — per member, per round
        // ---- slot 1 ----
        address token;          // 20 bytes — allowlisted ERC-20
        uint40 startTime;       //  5 bytes — set when circle fills
        uint40 joinDeadline;    //  5 bytes — circle must fill by this time
        uint8 maxMembers;       //  1 byte  — == number of rounds
        uint8 currentRound;     //  1 byte  — 0-indexed
        // ---- slot 2 ----
        uint8 defaultRound;     //  1 byte  — round at which default occurred
        Status status;          //  1 byte
        uint32 periodDuration;  //  4 bytes — seconds per round
        uint16 contributedCount;//  2 bytes — contributions in current round
    }

    // ---------------------------------------------------------------------
    // Constants & immutables
    // ---------------------------------------------------------------------

    uint256 public constant MIN_MEMBERS = 3;
    uint256 public constant MAX_MEMBERS = 20;
    uint256 public constant MIN_PERIOD = 1 days;
    uint256 public constant MAX_PERIOD = 31 days;
    uint256 public constant MAX_JOIN_WINDOW = 31 days;

    /// @notice Canonical Permit2 (0x000000000022D473030F116dDEE9F6B43aC78BA3 on World Chain).
    ISignatureTransfer public immutable PERMIT2;

    // ---------------------------------------------------------------------
    // Storage
    // ---------------------------------------------------------------------

    /// @notice Next circle id (ids start at 1).
    uint256 public nextCircleId = 1;

    /// @notice Circle id => circle data.
    mapping(uint256 => Circle) public circles;

    /// @notice Circle id => members in join order (index 0 == creator).
    mapping(uint256 => address[]) internal _members;

    /// @notice Circle id => account => is member.
    mapping(uint256 => mapping(address => bool)) public isMember;

    /// @notice Circle id => round => account => contributed for that round.
    mapping(uint256 => mapping(uint256 => mapping(address => bool))) public hasContributed;

    /// @notice Circle id => account => refund claimed after default.
    mapping(uint256 => mapping(address => bool)) public hasRefunded;

    /// @notice Account => ids of every circle the account ever joined or created.
    ///         Append-only history (ids are NOT removed on `leave`) — the app
    ///         filters by membership/status. Enables O(1)-RPC client reads
    ///         without an indexer.
    mapping(address => uint256[]) internal _circlesOf;

    /// @notice Tokens accepted for circles. Fixed at deployment — no admin.
    mapping(address => bool) public allowedToken;

    // ---------------------------------------------------------------------
    // Events
    // ---------------------------------------------------------------------

    event CircleCreated(
        uint256 indexed circleId,
        address indexed creator,
        address indexed token,
        uint96 contribution,
        uint8 maxMembers,
        uint32 periodDuration,
        uint40 joinDeadline
    );
    event MemberJoined(uint256 indexed circleId, address indexed member, uint256 memberCount);
    event MemberLeft(uint256 indexed circleId, address indexed member);
    event CircleStarted(uint256 indexed circleId, uint40 startTime);
    event ContributionMade(uint256 indexed circleId, uint256 indexed round, address indexed member);
    event RoundSettled(uint256 indexed circleId, uint256 indexed round, address indexed recipient, uint256 pot);
    event CircleCompleted(uint256 indexed circleId);
    event CircleCancelled(uint256 indexed circleId);
    event CircleDefaulted(uint256 indexed circleId, uint256 indexed round);
    event RefundClaimed(uint256 indexed circleId, address indexed member, uint256 amount);

    // ---------------------------------------------------------------------
    // Errors
    // ---------------------------------------------------------------------

    error TokenNotAllowed();
    error InvalidParams();
    error NotOpen();
    error NotActive();
    error NotDefaulted();
    error JoinClosed();
    error AlreadyMember();
    error NotMember();
    error CreatorCannotLeave();
    error NotAuthorized();
    error AlreadyContributed();
    error RoundClosed();
    error RoundNotExpired();
    error NothingToRefund();
    error TransferAmountMismatch();

    // ---------------------------------------------------------------------
    // Constructor
    // ---------------------------------------------------------------------

    /// @param permit2_ Canonical Permit2 deployment on this chain.
    /// @param tokens_  ERC-20 tokens accepted for circles (e.g. WLD, USDC).
    ///                 Must be plain ERC-20s: no fee-on-transfer, no rebasing.
    constructor(address permit2_, address[] memory tokens_) {
        if (permit2_ == address(0) || tokens_.length == 0) revert InvalidParams();
        PERMIT2 = ISignatureTransfer(permit2_);
        for (uint256 i = 0; i < tokens_.length; i++) {
            if (tokens_[i] == address(0)) revert InvalidParams();
            allowedToken[tokens_[i]] = true;
        }
    }

    // ---------------------------------------------------------------------
    // Circle lifecycle
    // ---------------------------------------------------------------------

    /// @notice Create a circle. Caller becomes member 0 and receives the FINAL payout.
    /// @param token          Allowlisted ERC-20 used for contributions.
    /// @param contribution   Amount each member pays per round (> 0).
    /// @param maxMembers     Exact number of members == number of rounds (3–20).
    /// @param periodDuration Length of each round in seconds (1–31 days).
    /// @param joinWindow     Time allowed for the circle to fill (≤ 31 days).
    function createCircle(
        address token,
        uint96 contribution,
        uint8 maxMembers,
        uint32 periodDuration,
        uint32 joinWindow
    ) external returns (uint256 circleId) {
        if (!allowedToken[token]) revert TokenNotAllowed();
        if (contribution == 0) revert InvalidParams();
        if (maxMembers < MIN_MEMBERS || maxMembers > MAX_MEMBERS) revert InvalidParams();
        if (periodDuration < MIN_PERIOD || periodDuration > MAX_PERIOD) revert InvalidParams();
        if (joinWindow == 0 || joinWindow > MAX_JOIN_WINDOW) revert InvalidParams();

        circleId = nextCircleId++;
        Circle storage c = circles[circleId];
        c.creator = msg.sender;
        c.contribution = contribution;
        c.token = token;
        c.joinDeadline = uint40(block.timestamp + joinWindow);
        c.maxMembers = maxMembers;
        c.periodDuration = periodDuration;
        c.status = Status.Open;

        _members[circleId].push(msg.sender);
        isMember[circleId][msg.sender] = true;
        _circlesOf[msg.sender].push(circleId);

        emit CircleCreated(
            circleId, msg.sender, token, contribution, maxMembers, periodDuration, c.joinDeadline
        );
        emit MemberJoined(circleId, msg.sender, 1);
    }

    /// @notice Join an open circle. The circle starts automatically when full.
    function join(uint256 circleId) external {
        Circle storage c = circles[circleId];
        if (c.status != Status.Open) revert NotOpen();
        if (block.timestamp > c.joinDeadline) revert JoinClosed();
        if (isMember[circleId][msg.sender]) revert AlreadyMember();

        address[] storage mems = _members[circleId];
        mems.push(msg.sender);
        isMember[circleId][msg.sender] = true;
        _circlesOf[msg.sender].push(circleId);
        emit MemberJoined(circleId, msg.sender, mems.length);

        if (mems.length == c.maxMembers) {
            c.status = Status.Active;
            c.startTime = uint40(block.timestamp);
            emit CircleStarted(circleId, c.startTime);
        }
    }

    /// @notice Leave a circle that has not started yet. The creator cannot leave
    ///         (they cancel instead). Preserves join order for remaining members.
    function leave(uint256 circleId) external {
        Circle storage c = circles[circleId];
        if (c.status != Status.Open) revert NotOpen();
        if (!isMember[circleId][msg.sender]) revert NotMember();
        if (msg.sender == c.creator) revert CreatorCannotLeave();

        address[] storage mems = _members[circleId];
        uint256 len = mems.length;
        // Ordered removal — max 20 members, bounded loop.
        for (uint256 i = 1; i < len; i++) {
            if (mems[i] == msg.sender) {
                for (uint256 j = i; j < len - 1; j++) {
                    mems[j] = mems[j + 1];
                }
                mems.pop();
                break;
            }
        }
        isMember[circleId][msg.sender] = false;
        emit MemberLeft(circleId, msg.sender);
    }

    /// @notice Cancel an unfilled circle. Creator may cancel any time before start;
    ///         anyone may cancel after the join deadline passes unfilled.
    ///         No funds are ever held before start, so there is nothing to refund.
    function cancel(uint256 circleId) external {
        Circle storage c = circles[circleId];
        if (c.status != Status.Open) revert NotOpen();
        if (msg.sender != c.creator && block.timestamp <= c.joinDeadline) revert NotAuthorized();
        c.status = Status.Cancelled;
        emit CircleCancelled(circleId);
    }

    // ---------------------------------------------------------------------
    // Contributions & settlement
    // ---------------------------------------------------------------------

    /// @notice Contribute to the current round using a prior ERC-20 approval.
    function contribute(uint256 circleId) external nonReentrant {
        (Circle storage c, uint256 round) = _preContribute(circleId);

        IERC20 token = IERC20(c.token);
        uint256 amount = c.contribution;
        uint256 balBefore = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), amount);
        if (token.balanceOf(address(this)) - balBefore != amount) revert TransferAmountMismatch();

        _maybeSettle(circleId, c, round);
    }

    /// @notice Contribute to the current round via a Permit2 signature — single
    ///         transaction, no prior approval (native World App wallet flow).
    function contributeWithPermit2(
        uint256 circleId,
        uint256 nonce,
        uint256 deadline,
        bytes calldata signature
    ) external nonReentrant {
        (Circle storage c, uint256 round) = _preContribute(circleId);

        IERC20 token = IERC20(c.token);
        uint256 amount = c.contribution;
        uint256 balBefore = token.balanceOf(address(this));
        PERMIT2.permitTransferFrom(
            ISignatureTransfer.PermitTransferFrom({
                permitted: ISignatureTransfer.TokenPermissions({token: c.token, amount: amount}),
                nonce: nonce,
                deadline: deadline
            }),
            ISignatureTransfer.SignatureTransferDetails({to: address(this), requestedAmount: amount}),
            msg.sender,
            signature
        );
        if (token.balanceOf(address(this)) - balBefore != amount) revert TransferAmountMismatch();

        _maybeSettle(circleId, c, round);
    }

    /// @dev Shared guards + effects (CEI: all state changes before token pull).
    function _preContribute(uint256 circleId) internal returns (Circle storage c, uint256 round) {
        c = circles[circleId];
        if (c.status != Status.Active) revert NotActive();
        round = c.currentRound;
        if (block.timestamp > _roundDeadline(c, round)) revert RoundClosed();
        if (!isMember[circleId][msg.sender]) revert NotMember();
        if (hasContributed[circleId][round][msg.sender]) revert AlreadyContributed();

        hasContributed[circleId][round][msg.sender] = true;
        c.contributedCount++;
        emit ContributionMade(circleId, round, msg.sender);
    }

    /// @dev If the round is fully funded, pay the pot to this round's recipient
    ///      and advance (or complete) — state updated before the outbound transfer.
    function _maybeSettle(uint256 circleId, Circle storage c, uint256 round) internal {
        if (c.contributedCount != c.maxMembers) return;

        address recipient = _members[circleId][(round + 1) % c.maxMembers];
        uint256 pot = uint256(c.contribution) * c.maxMembers;

        c.contributedCount = 0;
        if (round + 1 == c.maxMembers) {
            c.status = Status.Completed;
            emit CircleCompleted(circleId);
        } else {
            c.currentRound = uint8(round + 1);
        }

        IERC20(c.token).safeTransfer(recipient, pot);
        emit RoundSettled(circleId, round, recipient, pot);
    }

    // ---------------------------------------------------------------------
    // Default & refunds
    // ---------------------------------------------------------------------

    /// @notice Mark a circle defaulted after a round deadline passed unfunded.
    ///         Callable by anyone (keeper-friendly; the app calls it too).
    function markDefaulted(uint256 circleId) external {
        Circle storage c = circles[circleId];
        if (c.status != Status.Active) revert NotActive();
        uint256 round = c.currentRound;
        if (block.timestamp <= _roundDeadline(c, round)) revert RoundNotExpired();
        // A fully-funded round settles atomically on the last contribution, so
        // reaching here implies contributedCount < maxMembers.
        c.status = Status.Defaulted;
        c.defaultRound = uint8(round);
        emit CircleDefaulted(circleId, round);
    }

    /// @notice After default: members who paid into the broken round pull their
    ///         contribution back. Isolated per member — one blocked transfer
    ///         (e.g. a USDC blacklisting) cannot block anyone else's refund.
    function claimRefund(uint256 circleId) external nonReentrant {
        Circle storage c = circles[circleId];
        if (c.status != Status.Defaulted) revert NotDefaulted();
        if (!hasContributed[circleId][c.defaultRound][msg.sender]) revert NothingToRefund();
        if (hasRefunded[circleId][msg.sender]) revert NothingToRefund();

        hasRefunded[circleId][msg.sender] = true;
        uint256 amount = c.contribution;
        IERC20(c.token).safeTransfer(msg.sender, amount);
        emit RefundClaimed(circleId, msg.sender, amount);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @notice Members of a circle in join order (index 0 == creator).
    function getMembers(uint256 circleId) external view returns (address[] memory) {
        return _members[circleId];
    }

    /// @notice Ids of every circle `account` ever created or joined (append-only;
    ///         includes circles later left or cancelled — filter client-side).
    function circlesOf(address account) external view returns (uint256[] memory) {
        return _circlesOf[account];
    }

    /// @notice Current number of members.
    function memberCount(uint256 circleId) external view returns (uint256) {
        return _members[circleId].length;
    }

    /// @notice Recipient of a given round (only meaningful once the circle is full).
    function payoutRecipient(uint256 circleId, uint256 round) external view returns (address) {
        Circle storage c = circles[circleId];
        if (round >= c.maxMembers || _members[circleId].length != c.maxMembers) revert InvalidParams();
        return _members[circleId][(round + 1) % c.maxMembers];
    }

    /// @notice Deadline (unix seconds) of a given round of an active circle.
    function roundDeadline(uint256 circleId, uint256 round) external view returns (uint256) {
        Circle storage c = circles[circleId];
        if (c.startTime == 0) revert InvalidParams();
        return _roundDeadline(c, round);
    }

    /// @notice Pot paid to each round's recipient.
    function potSize(uint256 circleId) external view returns (uint256) {
        Circle storage c = circles[circleId];
        return uint256(c.contribution) * c.maxMembers;
    }

    function _roundDeadline(Circle storage c, uint256 round) internal view returns (uint256) {
        return uint256(c.startTime) + (round + 1) * uint256(c.periodDuration);
    }
}
