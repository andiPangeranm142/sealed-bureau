import {
  createWalletClient,
  custom,
  type Address,
  type EIP1193Provider,
  type WalletClient,
} from 'viem';
import { bscTestnet } from 'viem/chains';
import { CHAIN_ID, CHAIN_ID_HEX, CHAIN_NAME, EXPLORER_URL, RPC_URL } from '../config';

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

export function injectedProvider(): EIP1193Provider | null {
  if (typeof window === 'undefined') return null;
  return window.ethereum ?? null;
}

export function makeWalletClient(provider: EIP1193Provider): WalletClient {
  return createWalletClient({ chain: bscTestnet, transport: custom(provider) });
}

export async function requestAccounts(provider: EIP1193Provider): Promise<Address[]> {
  return (await provider.request({ method: 'eth_requestAccounts' })) as Address[];
}

export async function currentAccounts(provider: EIP1193Provider): Promise<Address[]> {
  try {
    return (await provider.request({ method: 'eth_accounts' })) as Address[];
  } catch {
    return [];
  }
}

export async function currentChainId(provider: EIP1193Provider): Promise<number | null> {
  try {
    const hex = (await provider.request({ method: 'eth_chainId' })) as string;
    return Number.parseInt(hex, 16);
  } catch {
    return null;
  }
}

/** Ask the wallet to move to BNB Chain testnet, adding the network if needed. */
export async function switchToTestnet(provider: EIP1193Provider): Promise<void> {
  try {
    await provider.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: CHAIN_ID_HEX }],
    });
  } catch (error) {
    const code = (error as { code?: number })?.code;
    if (code !== 4902) throw error;
    await provider.request({
      method: 'wallet_addEthereumChain',
      params: [
        {
          chainId: CHAIN_ID_HEX,
          chainName: CHAIN_NAME,
          nativeCurrency: { name: 'BNB', symbol: 'tBNB', decimals: 18 },
          rpcUrls: [RPC_URL],
          blockExplorerUrls: [EXPLORER_URL],
        },
      ],
    });
  }
}

export { CHAIN_ID };
