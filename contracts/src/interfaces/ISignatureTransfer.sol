// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ISignatureTransfer (minimal Permit2 interface)
/// @notice Subset of Uniswap's canonical Permit2 SignatureTransfer used by RoscaCircles.
///         Canonical deployment on all chains (incl. World Chain):
///         0x000000000022D473030F116dDEE9F6B43aC78BA3
interface ISignatureTransfer {
    /// @notice The token and amount a spender is permitted to transfer.
    struct TokenPermissions {
        address token;
        uint256 amount;
    }

    /// @notice The signed permit message for a single token transfer.
    struct PermitTransferFrom {
        TokenPermissions permitted;
        uint256 nonce;
        uint256 deadline;
    }

    /// @notice Where and how much of the permitted token to transfer.
    struct SignatureTransferDetails {
        address to;
        uint256 requestedAmount;
    }

    /// @notice Transfers a token using a signed permit message.
    /// @param permit The permit data signed over by the owner
    /// @param transferDetails The spender's requested transfer details
    /// @param owner The owner of the tokens to transfer
    /// @param signature The signature to verify
    function permitTransferFrom(
        PermitTransferFrom memory permit,
        SignatureTransferDetails calldata transferDetails,
        address owner,
        bytes calldata signature
    ) external;
}
