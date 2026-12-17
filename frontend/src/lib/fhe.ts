import { createPublicClient, http, type Address, type Hex, type WalletClient } from 'viem';
import { sepolia as viemSepolia } from 'viem/chains';
import { BUREAU_ADDRESS, SEPOLIA_RPC_URL, TOKEN_ADDRESS } from '../config';
import { publicClient } from './chain';

/**
 * FHE client wiring, following the proven testnet pattern:
 * the client runs against BNB Chain testnet, while key verification reads
 * from Sepolia. Without that second client the relayer keys cannot be
 * verified and encryption fails.
 *
 * The SDK carries several megabytes of WebAssembly, so it loads lazily on
 * the first encrypt or decrypt instead of blocking the first paint.
 */

type SdkModule = typeof import('@fhevm/sdk/viem');
type FheClient = ReturnType<SdkModule['createFhevmClient']>;

let clientPromise: Promise<FheClient> | null = null;

export function getFheClient(): Promise<FheClient> {
  if (!clientPromise) {
    clientPromise = (async () => {
      const [{ createFhevmClient, initFhevmRuntime, setFhevmRuntimeConfig }, { bscTestnet, sepolia }] =
        await Promise.all([import('@fhevm/sdk/viem'), import('@fhevm/sdk/chains')]);
      setFhevmRuntimeConfig({});
      await initFhevmRuntime();
      const sepoliaClient = createPublicClient({
        chain: viemSepolia,
        transport: http(SEPOLIA_RPC_URL),
      });
      return createFhevmClient({
        publicClient,
        chain: bscTestnet,
        options: { keyVerification: { chain: sepolia, client: sepoliaClient } },
      });
    })();
    // A failed start should not poison later attempts.
    clientPromise.catch(() => {
      clientPromise = null;
    });
  }
  return clientPromise;
}

export interface EncryptedAmount {
  handle: Hex;
  inputProof: Hex;
}

/**
 * Encrypt a micro-unit amount as euint64, bound to the contract that will
 * receive it and to the sending wallet. The plaintext never leaves the page;
 * the relayer only issues the input proof.
 */
export async function encryptAmount(
  micro: bigint,
  contractAddress: Address,
  userAddress: Address,
): Promise<EncryptedAmount> {
  const client = await getFheClient();
  const result = await client.encryptValue({
    value: { type: 'euint64', value: micro },
    contractAddress,
    userAddress,
  });
  return {
    handle: result.encryptedValue as unknown as Hex,
    inputProof: result.inputProof as Hex,
  };
}

interface PermitBundle {
  transportKeyPair: Awaited<ReturnType<FheClient['generateTransportKeyPair']>>;
  signedPermit: Awaited<ReturnType<FheClient['signLegacyDecryptionPermit']>>;
  expiresAt: number;
}

const permitCache = new Map<string, PermitBundle>();

/**
 * One signed decryption permit per wallet per session, covering both the
 * bureau and the token, so reading several sealed values costs one wallet
 * signature instead of one per value. The permit lives for a day; the
 * transport key pair never leaves this page.
 */
async function getPermit(
  account: Address,
  walletClient: WalletClient,
  onStage: (stage: string) => void,
): Promise<PermitBundle> {
  const key = account.toLowerCase();
  const cached = permitCache.get(key);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached;

  const client = await getFheClient();
  onStage('Preparing a decryption permit');
  const transportKeyPair = await client.generateTransportKeyPair();
  onStage('Waiting for the wallet to sign the decryption permit');
  const startTimestamp = Math.floor(Date.now() / 1000);
  const signedPermit = await client.signLegacyDecryptionPermit({
    contractAddresses: [BUREAU_ADDRESS, TOKEN_ADDRESS],
    startTimestamp,
    durationSeconds: 86400,
    signerAddress: account,
    signer: walletClient,
    transportKeyPair,
  });
  const bundle: PermitBundle = {
    transportKeyPair,
    signedPermit,
    expiresAt: (startTimestamp + 86400) * 1000,
  };
  permitCache.set(key, bundle);
  return bundle;
}

export type DecryptedValue =
  | { type: 'bool'; value: boolean }
  | { type: 'uint'; value: bigint };

/**
 * Decrypt one sealed handle for the connected wallet. Only succeeds when the
 * contract granted this address rights over the handle; otherwise the
 * relayer refuses and the caller shows that refusal honestly.
 */
export async function decryptHandle(
  handle: Hex,
  contractAddress: Address,
  account: Address,
  walletClient: WalletClient,
  onStage: (stage: string) => void,
): Promise<DecryptedValue> {
  const client = await getFheClient();
  const { transportKeyPair, signedPermit } = await getPermit(account, walletClient, onStage);
  onStage('Decrypting with the relayer');
  const result = await client.decryptValue({
    encryptedValue: handle as never,
    contractAddress,
    transportKeyPair,
    signedPermit,
    options: {
      onProgress: (args: unknown) => {
        const note = progressNote(args);
        if (note) onStage(note);
      },
    },
  });
  if (result.type === 'bool') return { type: 'bool', value: Boolean(result.value) };
  return { type: 'uint', value: BigInt(result.value as bigint | number) };
}

function progressNote(args: unknown): string | null {
  if (!args || typeof args !== 'object') return null;
  const record = args as Record<string, unknown>;
  const stage = record.stage ?? record.status ?? record.type;
  if (typeof stage === 'string' && stage.length > 0) {
    return `Decrypting with the relayer (${stage.replace(/[_-]+/g, ' ')})`;
  }
  return null;
}
