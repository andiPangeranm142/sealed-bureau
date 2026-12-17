import type { Address } from 'viem';

/**
 * Contract addresses on BNB Chain testnet (chain 97), deployed and proven
 * with one full flow. See deployments.json at the project root.
 */
export const BUREAU_ADDRESS: Address = '0x63dca947f287075f7c49453d953cfca205600337';
export const TOKEN_ADDRESS: Address = '0x73d818fec545720ffaebfc42327baac4519eb31f';

export const ZERO_ADDRESS: Address = '0x0000000000000000000000000000000000000000';

export const CHAIN_ID = 97;
export const CHAIN_ID_HEX = '0x61';
export const CHAIN_NAME = 'BNB Smart Chain Testnet';
export const RPC_URL = 'https://bsc-testnet-dataseed.bnbchain.org';
export const EXPLORER_URL = 'https://testnet.bscscan.com';

/** Public RPC used only to verify FHE keys; required by the relayer setup. */
export const SEPOLIA_RPC_URL = 'https://ethereum-sepolia-rpc.publicnode.com';

/** cUSDT amounts are handled in micro units: 1 USDT = 1,000,000 micro. */
export const TOKEN_DECIMALS = 6;

export const contractsConfigured =
  BUREAU_ADDRESS !== ZERO_ADDRESS && TOKEN_ADDRESS !== ZERO_ADDRESS;

export function explorerAddressUrl(address: string): string {
  return `${EXPLORER_URL}/address/${address}`;
}

export function explorerTxUrl(hash: string): string {
  return `${EXPLORER_URL}/tx/${hash}`;
}
