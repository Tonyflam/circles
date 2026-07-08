// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ISignatureTransfer} from "../../src/interfaces/ISignatureTransfer.sol";

interface IERC20Minimal {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @dev Test double for canonical Permit2: skips signature verification but
///      enforces amount/deadline semantics and moves tokens via ERC-20
///      allowance granted TO this mock (mirroring real Permit2's pull model).
contract MockPermit2 is ISignatureTransfer {
    mapping(address => mapping(uint256 => bool)) public usedNonce;

    function permitTransferFrom(
        PermitTransferFrom memory permit,
        SignatureTransferDetails calldata transferDetails,
        address owner,
        bytes calldata /* signature */
    ) external {
        require(block.timestamp <= permit.deadline, "Permit2: expired");
        require(transferDetails.requestedAmount <= permit.permitted.amount, "Permit2: amount");
        require(!usedNonce[owner][permit.nonce], "Permit2: nonce used");
        usedNonce[owner][permit.nonce] = true;
        require(
            IERC20Minimal(permit.permitted.token).transferFrom(
                owner, transferDetails.to, transferDetails.requestedAmount
            ),
            "Permit2: transfer failed"
        );
    }
}
