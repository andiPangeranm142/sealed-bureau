// Prove SealedBureau settlement in the official Zama ERC-7984 cUSDCMock
// wrapper on BNB Chain testnet (chain 97). A parallel bureau is deployed
// against the official token, so the recorded demo bureau and its receipts
// stay untouched. Testnet only. Keys stay local, mode 600, never printed.
import { readFileSync, writeFileSync } from 'node:fs';
import {
  createPublicClient, createWalletClient, http, formatEther, parseEther,
  keccak256, encodePacked, toBytes, parseAbi,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet as viemBscTestnet, sepolia as viemSepolia } from 'viem/chains';
import { createFhevmClient, initFhevmRuntime, setFhevmRuntimeConfig } from '@fhevm/sdk/viem';
import { bscTestnet, sepolia } from '@fhevm/sdk/chains';

const RPC = 'https://bsc-testnet-dataseed.bnbchain.org';
const OFFICIAL_TOKEN = '0xbD875FBC6048461f703691793049Da082CeF9e78'; // cUSDCMock, ERC-7984
const UNDERLYING = '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC'; // USDCMock, public mint
const root = new URL('../', import.meta.url);
const key = readFileSync(new URL('../../spike-zama/throwaway.key', import.meta.url), 'utf8').trim();
const owner = privateKeyToAccount(key.startsWith('0x') ? key : `0x${key}`);
const demo = JSON.parse(readFileSync(new URL('.demo-wallets.json', root), 'utf8'));
const borrower = privateKeyToAccount(demo.borrower);

const publicClient = createPublicClient({ chain: viemBscTestnet, transport: http(RPC) });
const wallet = (account) => createWalletClient({ account, chain: viemBscTestnet, transport: http(RPC) });
const ownerWallet = wallet(owner);
const borrowerWallet = wallet(borrower);
const MICRO = 1_000_000n;

const erc20Abi = parseAbi([
  'function mint(address to, uint256 amount)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function balanceOf(address account) view returns (uint256)',
]);
const wrapperAbi = parseAbi([
  'function wrap(address to, uint256 amount) returns (bytes32)',
  'function setOperator(address operator, uint48 until)',
  'function isOperator(address holder, address operator) view returns (bool)',
  'function confidentialBalanceOf(address account) view returns (bytes32)',
  'function underlying() view returns (address)',
  'function rate() view returns (uint256)',
]);

console.log('owner/lender/attestor', owner.address);
console.log('borrower', borrower.address);
console.log('chainId', await publicClient.getChainId());
const bal0 = await publicClient.getBalance({ address: owner.address });
console.log('owner balance tBNB', formatEther(bal0));
console.log('official underlying', await publicClient.readContract({ address: OFFICIAL_TOKEN, abi: wrapperAbi, functionName: 'underlying' }));
console.log('official rate', String(await publicClient.readContract({ address: OFFICIAL_TOKEN, abi: wrapperAbi, functionName: 'rate' })));

const proof = { officialToken: OFFICIAL_TOKEN, underlying: UNDERLYING, steps: [] };
async function send(label, hashPromise) {
  const hash = await hashPromise;
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  console.log(label, 'tx', hash, 'status', receipt.status, 'gas', receipt.gasUsed.toString());
  proof.steps.push({ label, tx: hash, status: receipt.status, gasUsed: receipt.gasUsed.toString(), block: receipt.blockNumber.toString() });
  if (receipt.status !== 'success') throw new Error(`${label} reverted`);
  return receipt;
}

const borrowerBal = await publicClient.getBalance({ address: borrower.address });
if (borrowerBal < parseEther('0.002')) {
  await send('fund borrower', ownerWallet.sendTransaction({ to: borrower.address, value: parseEther('0.004') }));
}

// Parallel bureau settling in the official token.
const bureauArtifact = JSON.parse(readFileSync(new URL('artifacts/contracts/SealedBureau.sol/SealedBureau.json', root), 'utf8'));
const deployHash = await ownerWallet.deployContract({ abi: bureauArtifact.abi, bytecode: bureauArtifact.bytecode, args: [OFFICIAL_TOKEN] });
const deployReceipt = await publicClient.waitForTransactionReceipt({ hash: deployHash });
const bureauAddress = deployReceipt.contractAddress;
console.log('deploy SealedBureau (official token)', bureauAddress, 'tx', deployHash, 'gas', deployReceipt.gasUsed.toString());
proof.bureau = { address: bureauAddress, tx: deployHash, gasUsed: deployReceipt.gasUsed.toString(), block: deployReceipt.blockNumber.toString() };
const bureau = { address: bureauAddress, abi: bureauArtifact.abi };

// Lender funds official settlement balance: mint USDCMock, approve, wrap.
await send('mint 100000 USDCMock to lender', ownerWallet.writeContract({ address: UNDERLYING, abi: erc20Abi, functionName: 'mint', args: [owner.address, 100_000n * MICRO] }));
await send('approve wrapper 100000', ownerWallet.writeContract({ address: UNDERLYING, abi: erc20Abi, functionName: 'approve', args: [OFFICIAL_TOKEN, 100_000n * MICRO] }));
await send('wrap 100000 into cUSDCMock', ownerWallet.writeContract({ address: OFFICIAL_TOKEN, abi: wrapperAbi, functionName: 'wrap', args: [owner.address, 100_000n * MICRO] }));

await send('registerLender owner', ownerWallet.writeContract({ ...bureau, functionName: 'registerLender', args: [owner.address] }));
await send('registerAttestor owner', ownerWallet.writeContract({ ...bureau, functionName: 'registerAttestor', args: [owner.address] }));
await send('registerBorrower', borrowerWallet.writeContract({ ...bureau, functionName: 'registerBorrower', args: [] }));
const until = Math.floor(Date.now() / 1000) + 30 * 86400;
await send('lender setOperator bureau (official token)', ownerWallet.writeContract({ address: OFFICIAL_TOKEN, abi: wrapperAbi, functionName: 'setOperator', args: [bureauAddress, until] }));
await send('borrower setOperator bureau (official token)', borrowerWallet.writeContract({ address: OFFICIAL_TOKEN, abi: wrapperAbi, functionName: 'setOperator', args: [bureauAddress, until] }));
console.log('isOperator lender', await publicClient.readContract({ address: OFFICIAL_TOKEN, abi: wrapperAbi, functionName: 'isOperator', args: [owner.address, bureauAddress] }));

setFhevmRuntimeConfig({});
await initFhevmRuntime();
const sepoliaClient = createPublicClient({ chain: viemSepolia, transport: http('https://ethereum-sepolia-rpc.publicnode.com') });
const fhe = createFhevmClient({
  publicClient, chain: bscTestnet,
  options: { keyVerification: { chain: sepolia, client: sepoliaClient } },
});
async function encrypt(amountMicro, userAddress) {
  return fhe.encryptValue({ value: { type: 'euint64', value: amountMicro }, contractAddress: bureauAddress, userAddress });
}
async function decrypt(handle, contractAddress, account) {
  const transportKeyPair = await fhe.generateTransportKeyPair();
  const signedPermit = await fhe.signLegacyDecryptionPermit({
    contractAddresses: [contractAddress],
    startTimestamp: Math.floor(Date.now() / 1000),
    durationSeconds: 86400,
    signerAddress: account.address, signer: account, transportKeyPair,
  });
  const out = await fhe.decryptValue({ encryptedValue: handle, contractAddress, transportKeyPair, signedPermit });
  console.log('decrypted', String(out.value));
  return out.value;
}

// Cashflow attestation 10,000, limit 60,000.
const cashflowEnc = await encrypt(10_000n * MICRO, owner.address);
const issuedAt = BigInt(Math.floor(Date.now() / 1000));
const nonce = 1n;
const digest = keccak256(encodePacked(
  ['string', 'address', 'uint256', 'address', 'bytes32', 'uint64', 'uint64'],
  ['SealedBureauCashflow', bureauAddress, 97n, borrower.address, cashflowEnc.encryptedValue, issuedAt, nonce],
));
const signature = await owner.signMessage({ message: { raw: toBytes(digest) } });
await send('submitCashflowAttestation 10000', ownerWallet.writeContract({
  ...bureau, functionName: 'submitCashflowAttestation',
  args: [borrower.address, cashflowEnc.encryptedValue, cashflowEnc.inputProof, issuedAt, nonce, signature],
}));
proof.borrowerLimit = String(await decrypt(
  await publicClient.readContract({ ...bureau, functionName: 'getGlobalLimit', args: [borrower.address] }),
  bureauAddress, borrower));

// Request 20,000, disburse in official cUSDCMock.
const reqEnc = await encrypt(20_000n * MICRO, owner.address);
await send('requestCredit 20000', ownerWallet.writeContract({
  ...bureau, functionName: 'requestCredit', args: [borrower.address, reqEnc.encryptedValue, reqEnc.inputProof],
}));
const decision = await publicClient.readContract({ ...bureau, functionName: 'getDecision', args: [0n] });
proof.decisionApproved = String(await decrypt(decision[3], bureauAddress, owner));
await send('executeDisbursement 0 (official cUSDCMock)', ownerWallet.writeContract({ ...bureau, functionName: 'executeDisbursement', args: [0n] }));
proof.borrowerOfficialBalanceMicro = String(await decrypt(
  await publicClient.readContract({ address: OFFICIAL_TOKEN, abi: wrapperAbi, functionName: 'confidentialBalanceOf', args: [borrower.address] }),
  OFFICIAL_TOKEN, borrower));

// Repay 5,000 in official cUSDCMock.
const repayEnc = await encrypt(5_000n * MICRO, borrower.address);
await send('repay 5000 (official cUSDCMock)', borrowerWallet.writeContract({
  ...bureau, functionName: 'repay', args: [owner.address, repayEnc.encryptedValue, repayEnc.inputProof],
}));
proof.totalDebtAfterRepayMicro = String(await decrypt(
  await publicClient.readContract({ ...bureau, functionName: 'getTotalDebt', args: [borrower.address] }),
  bureauAddress, borrower));
proof.borrowerOfficialBalanceAfterRepayMicro = String(await decrypt(
  await publicClient.readContract({ address: OFFICIAL_TOKEN, abi: wrapperAbi, functionName: 'confidentialBalanceOf', args: [borrower.address] }),
  OFFICIAL_TOKEN, borrower));

const bal1 = await publicClient.getBalance({ address: owner.address });
console.log('owner spent tBNB', formatEther(bal0 - bal1));
proof.owner = owner.address;
proof.borrower = borrower.address;
writeFileSync(new URL('official-settlement.json', root), JSON.stringify(proof, null, 2));
console.log('PROOF', JSON.stringify(proof, null, 2));
