// Repay on the already deployed SealedBureau and prove the encrypted
// total debt moves. Testnet only. Keys stay local, never printed.
import { readFileSync, writeFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, http, formatEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet as viemBscTestnet, sepolia as viemSepolia } from 'viem/chains';
import { createFhevmClient, initFhevmRuntime, setFhevmRuntimeConfig } from '@fhevm/sdk/viem';
import { bscTestnet, sepolia } from '@fhevm/sdk/chains';

const RPC = 'https://bsc-testnet-dataseed.bnbchain.org';
const root = new URL('../', import.meta.url);
const deployments = JSON.parse(readFileSync(new URL('deployments.json', root), 'utf8'));
const bureauAddress = deployments.bureau.address;
const tokenAddress = deployments.token.address;

const key = readFileSync(new URL('../../spike-zama/throwaway.key', import.meta.url), 'utf8').trim();
const owner = privateKeyToAccount(key.startsWith('0x') ? key : `0x${key}`);
const demo = JSON.parse(readFileSync(new URL('.demo-wallets.json', root), 'utf8'));
const borrower = privateKeyToAccount(demo.borrower);

const publicClient = createPublicClient({ chain: viemBscTestnet, transport: http(RPC) });
const borrowerWallet = createWalletClient({ account: borrower, chain: viemBscTestnet, transport: http(RPC) });

const artifact = (name) =>
  JSON.parse(readFileSync(new URL(`artifacts/contracts/${name}.sol/${name}.json`, root), 'utf8'));
const bureau = { address: bureauAddress, abi: artifact('SealedBureau').abi };
const token = { address: tokenAddress, abi: artifact('ConfidentialUSDT').abi };
const MICRO = 1_000_000n;

console.log('bureau', bureauAddress);
console.log('borrower', borrower.address, 'lender', owner.address);
console.log('borrower tBNB', formatEther(await publicClient.getBalance({ address: borrower.address })));

setFhevmRuntimeConfig({});
await initFhevmRuntime();
const sepoliaClient = createPublicClient({ chain: viemSepolia, transport: http('https://ethereum-sepolia-rpc.publicnode.com') });
const fhe = createFhevmClient({
  publicClient, chain: bscTestnet,
  options: { keyVerification: { chain: sepolia, client: sepoliaClient } },
});

async function decrypt(handle, contractAddress, account, label) {
  const t = Date.now();
  const transportKeyPair = await fhe.generateTransportKeyPair();
  const signedPermit = await fhe.signLegacyDecryptionPermit({
    contractAddresses: [contractAddress],
    startTimestamp: Math.floor(Date.now() / 1000),
    durationSeconds: 86400,
    signerAddress: account.address, signer: account, transportKeyPair,
  });
  const out = await fhe.decryptValue({
    encryptedValue: handle, contractAddress, transportKeyPair, signedPermit,
    options: { onProgress: (a) => console.log(label, 'decrypt progress', Date.now() - t, JSON.stringify(a).slice(0, 120)) },
  });
  console.log(label, 'decrypt ms', Date.now() - t, 'value', String(out.value));
  return out.value;
}

async function borrowerView(tag) {
  const view = {};
  for (const [field, fn] of [
    ['totalDebtMicro', 'getTotalDebt'],
    ['band', 'getBand'],
    ['remainingLimitMicro', 'getRemainingLimit'],
    ['repaidTotalMicro', 'getRepaidTotal'],
  ]) {
    const handle = await publicClient.readContract({ ...bureau, functionName: fn, args: [borrower.address] });
    view[field] = String(await decrypt(handle, bureauAddress, borrower, `${tag} ${fn}`));
  }
  const balHandle = await publicClient.readContract({ ...token, functionName: 'confidentialBalanceOf', args: [borrower.address] });
  view.borrowerBalanceMicro = String(await decrypt(balHandle, tokenAddress, borrower, `${tag} balance`));
  return view;
}

const before = await borrowerView('before repay');
console.log('BEFORE', JSON.stringify(before));

const repayMicro = 15_000n * MICRO;
const tEnc = Date.now();
const enc = await fhe.encryptValue({
  value: { type: 'euint64', value: repayMicro },
  contractAddress: bureauAddress, userAddress: borrower.address,
});
console.log('encrypt repay ms', Date.now() - tEnc);

const hash = await borrowerWallet.writeContract({
  ...bureau, functionName: 'repay', args: [owner.address, enc.encryptedValue, enc.inputProof],
});
const receipt = await publicClient.waitForTransactionReceipt({ hash });
console.log('repay 15000 tx', hash, 'status', receipt.status, 'gas', receipt.gasUsed.toString(), 'block', receipt.blockNumber.toString());
if (receipt.status !== 'success') throw new Error('repay reverted');

// Independent receipt re-check against the RPC.
const recheck = await publicClient.getTransactionReceipt({ hash });
console.log('receipt recheck status', recheck.status, 'to', recheck.to, 'from', recheck.from);

const after = await borrowerView('after repay');
console.log('AFTER', JSON.stringify(after));

deployments.steps.push({
  label: 'repay 15000 borrower to lender1',
  tx: hash, status: receipt.status,
  gasUsed: receipt.gasUsed.toString(), block: receipt.blockNumber.toString(),
});
deployments.repayProof = {
  amountMicro: repayMicro.toString(),
  tx: hash,
  before, after,
};
writeFileSync(new URL('deployments.json', root), JSON.stringify(deployments, null, 2));
console.log('deployments.json updated');
