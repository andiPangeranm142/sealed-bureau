// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title Confidential USDT Mock
/// @notice Mock confidential token in the ERC-7984 style. Balances are
/// encrypted euint64 handles. A transfer never moves more than the sender
/// balance, so no account can overdraft and no balance can underflow.
/// The actual moved amount is decided inside the ciphertext with min,
/// never with a plaintext branch on an encrypted value.
contract ConfidentialUSDT is ZamaMultiChainConfig {
    string public constant name = "Confidential USDT Mock";
    string public constant symbol = "cUSDT";
    uint8 public constant decimals = 6;

    /// @notice Hard cap on the total plaintext amount the faucet can mint,
    /// in micro units (100,000,000 cUSDT at 6 decimals).
    uint64 public constant FAUCET_CAP = 100_000_000_000_000;

    uint64 public totalMinted;

    mapping(address account => euint64 balance) private _balances;
    mapping(address holder => mapping(address operator => uint64 until)) private _operators;

    event FaucetClaimed(address indexed account);
    event OperatorSet(address indexed holder, address indexed operator, uint64 until);
    event ConfidentialTransfer(address indexed from, address indexed to);

    error FaucetCapExceeded();
    error NotOperator(address holder, address operator);
    error ZeroAddress();

    /// @notice Mint mock tokens to the caller, bounded by the faucet cap.
    function faucet(uint64 amount) external {
        if (amount > FAUCET_CAP - totalMinted) revert FaucetCapExceeded();
        totalMinted += amount;
        euint64 balance = _balanceOrZero(msg.sender);
        balance = FHE.add(balance, FHE.asEuint64(amount));
        _storeBalance(msg.sender, balance);
        emit FaucetClaimed(msg.sender);
    }

    /// @notice Encrypted balance handle. Only the account itself is allowed
    /// to decrypt it.
    function confidentialBalanceOf(address account) external view returns (euint64) {
        return _balances[account];
    }

    /// @notice Allow an operator to move the caller balance until a
    /// plaintext timestamp. Setting until to zero revokes the operator.
    function setOperator(address operator, uint64 until) external {
        if (operator == address(0)) revert ZeroAddress();
        _operators[msg.sender][operator] = until;
        emit OperatorSet(msg.sender, operator, until);
    }

    function isOperator(address holder, address operator) public view returns (bool) {
        if (holder == operator) return true;
        return _operators[holder][operator] > block.timestamp;
    }

    /// @notice Move an encrypted amount from the caller to another account.
    /// The moved amount is capped at the caller balance inside the
    /// ciphertext.
    function confidentialTransfer(address to, externalEuint64 amount, bytes calldata proof) external {
        euint64 clear = FHE.fromExternal(amount, proof);
        _move(msg.sender, to, clear);
    }

    /// @notice Move an encrypted amount on behalf of a holder. Only a
    /// currently valid operator may call this. The caller must grant this
    /// contract transient access to the amount handle before calling.
    /// @return transferred The actual amount moved, capped at the holder
    /// balance. The caller receives transient access to this handle so it
    /// can use it in the same transaction.
    function confidentialTransferFrom(address from, address to, euint64 amount)
        external
        returns (euint64 transferred)
    {
        if (!isOperator(from, msg.sender)) revert NotOperator(from, msg.sender);
        FHE.allowThis(amount);
        transferred = _move(from, to, amount);
        FHE.allowTransient(transferred, msg.sender);
    }

    function _move(address from, address to, euint64 amount) internal returns (euint64 transferred) {
        if (to == address(0)) revert ZeroAddress();
        euint64 fromBalance = _balanceOrZero(from);
        transferred = FHE.min(amount, fromBalance);
        FHE.allowThis(transferred);
        if (from == to) {
            _storeBalance(from, fromBalance);
            emit ConfidentialTransfer(from, to);
            return transferred;
        }
        _storeBalance(from, FHE.sub(fromBalance, transferred));
        euint64 toBalance = _balanceOrZero(to);
        _storeBalance(to, FHE.add(toBalance, transferred));
        emit ConfidentialTransfer(from, to);
    }

    function _balanceOrZero(address account) internal returns (euint64) {
        euint64 balance = _balances[account];
        if (!FHE.isInitialized(balance)) {
            balance = FHE.asEuint64(0);
            _storeBalance(account, balance);
        }
        return balance;
    }

    function _storeBalance(address account, euint64 balance) internal {
        _balances[account] = balance;
        FHE.allowThis(balance);
        FHE.allow(balance, account);
    }
}
