// Prove bonded governance on BNB Chain testnet (chain 97): attestor and
// lender bonds, settlement bound exposure in official cUSDCMock, and a
// challenged attestation slashed on chain. Parallel bureau, recorded demo
// receipts stay untouched. Testnet only, keys local mode 600, never printed.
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
const OFFICIAL_TOKEN = '0xbD875FBC6048461f703691793049Da082CeF9e78';
const UNDERLYING = '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC';
const root = new URL('../', import.meta.url);
const key = readFileSync(new URL('../../spike-zama/throwaway.key', import.meta.url), 'utf8').trim();
const owner = privateKeyToAccount(key.startsWith('0x') ? key : `0x${key}`);
const demo = JSON.parse(readFileSync(new URL('.demo-wallets.json', root), 'utf8'));
const borrower = privateKeyToAccount(demo.borrower);
const attestor = privateKeyToAccount(demo.lender2);
const publicClient = createPublicClient({ chain: viemBscTestnet, transport: http(RPC) });
const wallet = (account) => createWalletClient({ account, chain: viemBscTestnet, transport: http(RPC) });
const ownerWallet = wallet(owner);
const borrowerWallet = wallet(borrower);
const attestorWallet = wallet(attestor);
const MICRO = 1_000_000n;
const erc20Abi = parseAbi(['function mint(address to, uint256 amount)', 'function approve(address spender, uint256 amount) returns (bool)']);
const wrapperAbi = parseAbi([
  'function wrap(address to, uint256 amount) returns (bytes32)',
  'function setOperator(address operator, uint48 until)',
  'function confidentialBalanceOf(address account) view returns (bytes32)',
]);
console.log('owner/lender', owner.address, 'attestor', attestor.address, 'borrower', borrower.address);
console.log('owner balance tBNB', formatEther(await publicClient.getBalance({ address: owner.address })));
const proof = { officialToken: OFFICIAL_TOKEN, steps: [] };
async function send(label, hashPromise) {
  const hash = await hashPromise;
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  console.log(label, 'tx', hash, 'status', receipt.status, 'gas', receipt.gasUsed.toString());
  proof.steps.push({ label, tx: hash, status: receipt.status, gasUsed: receipt.gasUsed.toString(), block: receipt.blockNumber.toString() });
  if (receipt.status !== 'success') throw new Error(`${label} reverted`);
  return receipt;
}
for (const [label, account] of [['borrower', borrower], ['attestor', attestor]]) {
  if ((await publicClient.getBalance({ address: account.address })) < parseEther('0.03')) {
    await send(`fund ${label}`, ownerWallet.sendTransaction({ to: account.address, value: parseEther('0.03') }));
  }
}
const artifact = JSON.parse(readFileSync(new URL('artifacts/contracts/SealedBureau.sol/SealedBureau.json', root), 'utf8'));
const deployHash = await ownerWallet.deployContract({ abi: artifact.abi, bytecode: artifact.bytecode, args: [OFFICIAL_TOKEN] });
const deployReceipt = await publicClient.waitForTransactionReceipt({ hash: deployHash });
const bureauAddress = deployReceipt.contractAddress;
console.log('deploy governance bureau', bureauAddress, 'tx', deployHash);
proof.bureau = { address: bureauAddress, tx: deployHash, gasUsed: deployReceipt.gasUsed.toString(), block: deployReceipt.blockNumber.toString() };
const bureau = { address: bureauAddress, abi: artifact.abi };

await send('mint 50000 USDCMock', ownerWallet.writeContract({ address: UNDERLYING, abi: erc20Abi, functionName: 'mint', args: [owner.address, 50_000n * MICRO] }));
await send('approve wrapper', ownerWallet.writeContract({ address: UNDERLYING, abi: erc20Abi, functionName: 'approve', args: [OFFICIAL_TOKEN, 50_000n * MICRO] }));
await send('wrap 50000 cUSDCMock', ownerWallet.writeContract({ address: OFFICIAL_TOKEN, abi: wrapperAbi, functionName: 'wrap', args: [owner.address, 50_000n * MICRO] }));
await send('registerLender owner', ownerWallet.writeContract({ ...bureau, functionName: 'registerLender', args: [owner.address] }));
await send('registerAttestor', ownerWallet.writeContract({ ...bureau, functionName: 'registerAttestor', args: [attestor.address] }));
await send('lender stakeBond 0.01', ownerWallet.writeContract({ ...bureau, functionName: 'stakeBond', args: [], value: parseEther('0.01') }));
await send('attestor stakeBond 0.01', attestorWallet.writeContract({ ...bureau, functionName: 'stakeBond', args: [], value: parseEther('0.01') }));
await send('registerBorrower', borrowerWallet.writeContract({ ...bureau, functionName: 'registerBorrower', args: [] }));
const until = Math.floor(Date.now() / 1000) + 30 * 86400;
await send('lender setOperator', ownerWallet.writeContract({ address: OFFICIAL_TOKEN, abi: wrapperAbi, functionName: 'setOperator', args: [bureauAddress, until] }));

setFhevmRuntimeConfig({});
await initFhevmRuntime();
const sepoliaClient = createPublicClient({ chain: viemSepolia, transport: http('https://ethereum-sepolia-rpc.publicnode.com') });
const fhe = createFhevmClient({ publicClient, chain: bscTestnet, options: { keyVerification: { chain: sepolia, client: sepoliaClient } } });
const encrypt = (amount, user) => fhe.encryptValue({ value: { type: 'euint64', value: amount }, contractAddress: bureauAddress, userAddress: user });
async function decrypt(handle, contractAddress, account) {
  const transportKeyPair = await fhe.generateTransportKeyPair();
  const signedPermit = await fhe.signLegacyDecryptionPermit({
    contractAddresses: [contractAddress], startTimestamp: Math.floor(Date.now() / 1000),
    durationSeconds: 86400, signerAddress: account.address, signer: account, transportKeyPair,
  });
  const out = await fhe.decryptValue({ encryptedValue: handle, contractAddress, transportKeyPair, signedPermit });
  console.log('decrypted', String(out.value));
  return out.value;
}
const cashflowEnc = await encrypt(10_000n * MICRO, attestor.address);
const issuedAt = BigInt(Math.floor(Date.now() / 1000));
const digest = keccak256(encodePacked(
  ['string', 'address', 'uint256', 'address', 'bytes32', 'uint64', 'uint64'],
  ['SealedBureauCashflow', bureauAddress, 97n, borrower.address, cashflowEnc.encryptedValue, issuedAt, 1n],
));
const signature = await attestor.signMessage({ message: { raw: toBytes(digest) } });
await send('bonded attestation 10000', attestorWallet.writeContract({
  ...bureau, functionName: 'submitCashflowAttestation',
  args: [borrower.address, cashflowEnc.encryptedValue, cashflowEnc.inputProof, issuedAt, 1n, signature],
}));
const reqEnc = await encrypt(20_000n * MICRO, owner.address);
await send('requestCredit 20000', ownerWallet.writeContract({ ...bureau, functionName: 'requestCredit', args: [borrower.address, reqEnc.encryptedValue, reqEnc.inputProof] }));
await send('settlement bound disbursement 20000', ownerWallet.writeContract({ ...bureau, functionName: 'executeDisbursement', args: [0n] }));
proof.totalDebtMicro = String(await decrypt(await publicClient.readContract({ ...bureau, functionName: 'getTotalDebt', args: [borrower.address] }), bureauAddress, borrower));
proof.attestorBondBefore = String(await publicClient.readContract({ ...bureau, functionName: 'bondOf', args: [attestor.address] }));
await send('challenge attestation', borrowerWallet.writeContract({ ...bureau, functionName: 'challengeAttestation', args: [0n], value: parseEther('0.002') }));
await send('resolve challenge fraud proven slash', ownerWallet.writeContract({ ...bureau, functionName: 'resolveAttestationChallenge', args: [0n, true] }));
proof.attestorBondAfter = String(await publicClient.readContract({ ...bureau, functionName: 'bondOf', args: [attestor.address] }));
proof.attestorRegisteredAfter = await publicClient.readContract({ ...bureau, functionName: 'isAttestor', args: [attestor.address] });
proof.owner = owner.address; proof.attestor = attestor.address; proof.borrower = borrower.address;
writeFileSync(new URL('governance-proof.json', root), JSON.stringify(proof, null, 2));
console.log('PROOF', JSON.stringify(proof, null, 2));
