import type { Address, Hash, WalletClient } from 'viem';
import { bureauAbi, tokenAbi } from '../abi';
import { BUREAU_ADDRESS, TOKEN_ADDRESS } from '../config';
import { publicClient } from './chain';
import { decryptHandle } from './fhe';
import { isZeroHandle } from './format';

export interface Reporter {
  stage: (text: string) => void;
  tx: (hash: string) => void;
  note: (text: string) => void;
}

/** Send a contract write and wait for its receipt, reporting each stage. */
export async function writeAndConfirm(
  walletClient: WalletClient,
  account: Address,
  call: { address: Address; abi: typeof bureauAbi | typeof tokenAbi; functionName: string; args?: readonly unknown[] },
  report: Reporter,
): Promise<Hash> {
  report.stage('Waiting for the wallet to confirm the transaction');
  const hash = await walletClient.writeContract({
    account,
    address: call.address,
    abi: call.abi,
    functionName: call.functionName,
    args: call.args ?? [],
  } as never);
  report.tx(hash);
  report.stage('Transaction submitted, waiting for confirmation');
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') {
    throw new Error('The transaction was included but reverted on chain.');
  }
  report.stage('Confirmed on BNB Chain testnet');
  return hash;
}

export async function readRole(account: Address): Promise<{
  isLender: boolean;
  isBorrower: boolean;
  isAttestor: boolean;
}> {
  const [isLender, isBorrower, isAttestor] = await Promise.all([
    publicClient.readContract({ address: BUREAU_ADDRESS, abi: bureauAbi, functionName: 'isLender', args: [account] }),
    publicClient.readContract({ address: BUREAU_ADDRESS, abi: bureauAbi, functionName: 'isBorrower', args: [account] }),
    publicClient.readContract({ address: BUREAU_ADDRESS, abi: bureauAbi, functionName: 'isAttestor', args: [account] }),
  ]);
  return { isLender, isBorrower, isAttestor };
}

/**
 * Read a sealed handle from a view function and decrypt it for this wallet.
 * Returns null plaintext with an honest note when nothing is recorded yet.
 */
export async function readAndDecrypt(
  handle: `0x${string}`,
  contractAddress: Address,
  account: Address,
  walletClient: WalletClient,
  report: Reporter,
): Promise<{ handle: string; value: bigint | boolean | null; empty: boolean }> {
  if (isZeroHandle(handle)) {
    return { handle, value: null, empty: true };
  }
  const decrypted = await decryptHandle(handle, contractAddress, account, walletClient, report.stage);
  return { handle, value: decrypted.value, empty: false };
}

export { BUREAU_ADDRESS, TOKEN_ADDRESS };
