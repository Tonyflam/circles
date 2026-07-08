// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {RoscaCircles} from "../src/RoscaCircles.sol";

/// @notice Deploys RoscaCircles.
///
/// World Chain mainnet (chain id 480):
///   PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3  (canonical, all chains)
///   WLD     = 0x2cFc85d8E48F8EAB294be644d9E25C3030863003
///   USDC    = 0x79A02482A880bCE3F13e09Da970dC34db4CD24d1
///   >>> VERIFY both token addresses against docs.world.org "useful contracts"
///   >>> immediately before mainnet deploy — the allowlist is immutable.
///
/// Usage:
///   PERMIT2=0x... TOKENS=0xWLD,0xUSDC \
///   forge script script/Deploy.s.sol --rpc-url worldchain_sepolia --broadcast --verify
contract Deploy is Script {
    function run() external {
        address permit2 = vm.envAddress("PERMIT2");
        address[] memory tokens = vm.envAddress("TOKENS", ",");

        vm.startBroadcast();
        RoscaCircles rosca = new RoscaCircles(permit2, tokens);
        vm.stopBroadcast();

        console.log("RoscaCircles deployed:", address(rosca));
        for (uint256 i = 0; i < tokens.length; i++) {
            console.log("  allowlisted token:", tokens[i]);
        }
    }
}
