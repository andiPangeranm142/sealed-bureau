import type { Address, WalletClient } from 'viem';

/** Everything a role panel needs to act, assembled once in the app shell. */
export interface BureauContext {
  /** Connected wallet address, or null when no wallet is connected. */
  account: Address | null;
  walletClient: WalletClient | null;
  /** True when the wallet sits on BNB Chain testnet (chain 97). */
  onTestnet: boolean;
  /** True when both contract addresses are configured in src/config.ts. */
  configured: boolean;
  /**
   * Why write actions are currently unavailable, in plain words.
   * Null when writes are allowed.
   */
  writeBlockedReason: string | null;
  /** On-chain roles for the connected wallet; null until read. */
  roles: { isLender: boolean; isBorrower: boolean; isAttestor: boolean } | null;
  refreshRoles: () => void;
}
