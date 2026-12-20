// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {euint64} from "@fhevm/solidity/lib/FHE.sol";

/// @title Confidential settlement token interface
/// @notice The single call SealedBureau makes into its settlement token.
/// The signature matches ERC-7984 confidentialTransferFrom, so the bureau
/// settles in any compliant confidential token: the local demo mock and
/// the official Zama cUSDCMock wrapper on BNB Chain testnet both satisfy
/// it. The caller grants transient access to the amount handle first.
interface IConfidentialSettlementToken {
    /// @notice Move an encrypted amount on behalf of a holder.
    /// @return transferred The actual amount moved, capped at the holder
    /// balance inside the ciphertext.
    function confidentialTransferFrom(address from, address to, euint64 amount)
        external
        returns (euint64 transferred);
}
