// Deploy SealedBureau to BNB Smart Chain testnet and prove one full flow.
// Testnet only. Keys stay local, mode 600, never printed.
import { readFileSync, writeFileSync, existsSync, chmodSync } from 'node:fs';
import {
  createPublicClient, createWalletClient, http, formatEther, parseEther,
  keccak256, encodePacked, toBytes,
} from 'viem';
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import { bscTestnet as viemBscTestnet, sepolia as viemSepolia } from 'viem/chains';
import { createFhevmClient, initFhevmRuntime, setFhevmRuntimeConfig } from '@fhevm/sdk/viem';
import { bscTestnet, sepolia } from '@fhevm/sdk/chains';

const RPC = 'https://bsc-testnet-dataseed.bnbchain.org';
const root = new URL('../', import.meta.url);
const key = readFileSync(new URL('../../spike-zama/throwaway.key', import.meta.url), 'utf8').trim();
const owner = privateKeyToAccount(key.startsWith('0x') ? key : `0x${key}`);

// Demo wallets for borrower and second lender, generated once and kept local.
const demoPath = new URL('.demo-wallets.json', root);
let demo;
if (existsSync(demoPath)) {
  demo = JSON.parse(readFileSync(demoPath, 'utf8'));
} else {
  demo = { borrower: generatePrivateKey(), lender2: generatePrivateKey() };
  writeFileSync(demoPath, JSON.stringify(demo), { mode: 0o600 });
  chmodSync(demoPath, 0o600);
}
const borrower = privateKeyToAccount(demo.borrower);
const lender2 = privateKeyToAccount(demo.lender2);

const publicClient = createPublicClient({ chain: viemBscTestnet, transport: http(RPC) });
const wallet = (account) => createWalletClient({ account, chain: viemBscTestnet, transport: http(RPC) });
const ownerWallet = wallet(owner);
const borrowerWallet = wallet(borrower);
const lender2Wallet = wallet(lender2);

console.log('owner/lender1/attestor', owner.address);
console.log('borrower', borrower.address);
console.log('lender2/auditor', lender2.address);
console.log('chainId', await publicClient.getChainId());
const bal0 = await publicClient.getBalance({ address: owner.address });
console.log('owner balance tBNB', formatEther(bal0));

const artifact = (name) =>
  JSON.parse(readFileSync(new URL(`artifacts/contracts/${name}.sol/${name}.json`, root), 'utf8'));
const tokenArtifact = artifact('ConfidentialUSDT');
const bureauArtifact = artifact('SealedBureau');

const proof = { steps: [] };
async function send(label, hashPromise) {
  const t0 = Date.now();
  const hash = await hashPromise;
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  console.log(label, 'tx', hash, 'status', receipt.status, 'gas', receipt.gasUsed.toString(), 'ms', Date.now() - t0);
  proof.steps.push({ label, tx: hash, status: receipt.status, gasUsed: receipt.gasUsed.toString(), block: receipt.blockNumber.toString() });
  if (receipt.status !== 'success') throw new Error(`${label} reverted`);
  return receipt;
}

// Fund demo wallets with a little testnet gas.
for (const [label, account] of [['borrower', borrower], ['lender2', lender2]]) {
  const bal = await publicClient.getBalance({ address: account.address });
  if (bal < parseEther('0.002')) {
    await send(`fund ${label}`, ownerWallet.sendTransaction({ to: account.address, value: parseEther('0.004') }));
  }
}

// Deploy token, then bureau.
let t0 = Date.now();
const tokenHash = await ownerWallet.deployContract({ abi: tokenArtifact.abi, bytecode: tokenArtifact.bytecode });
const tokenReceipt = await publicClient.waitForTransactionReceipt({ hash: tokenHash });
const tokenAddress = tokenReceipt.contractAddress;
console.log('deploy ConfidentialUSDT', tokenAddress, 'tx', tokenHash, 'status', tokenReceipt.status, 'gas', tokenReceipt.gasUsed.toString(), 'ms', Date.now() - t0);
proof.token = { address: tokenAddress, tx: tokenHash, gasUsed: tokenReceipt.gasUsed.toString() };

t0 = Date.now();
const bureauHash = await ownerWallet.deployContract({
  abi: bureauArtifact.abi, bytecode: bureauArtifact.bytecode, args: [tokenAddress],
});
const bureauReceipt = await publicClient.waitForTransactionReceipt({ hash: bureauHash });
const bureauAddress = bureauReceipt.contractAddress;
console.log('deploy SealedBureau', bureauAddress, 'tx', bureauHash, 'status', bureauReceipt.status, 'gas', bureauReceipt.gasUsed.toString(), 'ms', Date.now() - t0);
proof.bureau = { address: bureauAddress, tx: bureauHash, gasUsed: bureauReceipt.gasUsed.toString() };

const bureau = { address: bureauAddress, abi: bureauArtifact.abi };
const token = { address: tokenAddress, abi: tokenArtifact.abi };
const MICRO = 1_000_000n;

// Roles and setup.
await send('registerLender owner', ownerWallet.writeContract({ ...bureau, functionName: 'registerLender', args: [owner.address] }));
await send('registerLender lender2', ownerWallet.writeContract({ ...bureau, functionName: 'registerLender', args: [lender2.address] }));
await send('registerAttestor owner', ownerWallet.writeContract({ ...bureau, functionName: 'registerAttestor', args: [owner.address] }));
await send('registerBorrower', borrowerWallet.writeContract({ ...bureau, functionName: 'registerBorrower', args: [] }));
await send('faucet lender1 100000 cUSDT', ownerWallet.writeContract({ ...token, functionName: 'faucet', args: [100_000n * MICRO] }));
const until = BigInt(Math.floor(Date.now() / 1000) + 30 * 86400);
await send('lender1 setOperator bureau', ownerWallet.writeContract({ ...token, functionName: 'setOperator', args: [bureauAddress, until] }));
await send('borrower setOperator bureau', borrowerWallet.writeContract({ ...token, functionName: 'setOperator', args: [bureauAddress, until] }));

// FHE client with Sepolia key verification, as proven in the spike.
setFhevmRuntimeConfig({});
await initFhevmRuntime();
const sepoliaClient = createPublicClient({ chain: viemSepolia, transport: http('https://ethereum-sepolia-rpc.publicnode.com') });
const fhe = createFhevmClient({
  publicClient, chain: bscTestnet,
  options: { keyVerification: { chain: sepolia, client: sepoliaClient } },
});

async function encrypt(amountMicro, userAddress) {
  const t = Date.now();
  const enc = await fhe.encryptValue({
    value: { type: 'euint64', value: amountMicro },
    contractAddress: bureauAddress, userAddress,
  });
  console.log('encrypt', amountMicro.toString(), 'micro ms', Date.now() - t);
  return enc;
}

async function decrypt(handle, contractAddress, account) {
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
    options: { onProgress: (a) => console.log('decrypt progress', Date.now() - t, JSON.stringify(a).slice(0, 160)) },
  });
  console.log('decrypt ms', Date.now() - t, 'value', String(out.value));
  return out.value;
}

// Cashflow attestation: 10,000 USDT monthly, signed over the ciphertext handle.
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

// Borrower decrypts own limit and band. Expected limit 60,000, band 1.
const limitHandle = await publicClient.readContract({ ...bureau, functionName: 'getGlobalLimit', args: [borrower.address] });
proof.borrowerLimit = String(await decrypt(limitHandle, bureauAddress, borrower));
const bandHandle = await publicClient.readContract({ ...bureau, functionName: 'getBand', args: [borrower.address] });
proof.borrowerBand = String(await decrypt(bandHandle, bureauAddress, borrower));

// Lender1 requests 20,000, decrypts verdict, disburses.
const reqEnc = await encrypt(20_000n * MICRO, owner.address);
await send('requestCredit 20000 lender1', ownerWallet.writeContract({
  ...bureau, functionName: 'requestCredit', args: [borrower.address, reqEnc.encryptedValue, reqEnc.inputProof],
}));
let decision = await publicClient.readContract({ ...bureau, functionName: 'getDecision', args: [0n] });
proof.decision0Approved = String(await decrypt(decision[3], bureauAddress, owner));
proof.decision0Band = String(await decrypt(decision[5], bureauAddress, owner));
await send('executeDisbursement 0', ownerWallet.writeContract({ ...bureau, functionName: 'executeDisbursement', args: [0n] }));

// Borrower decrypts cUSDT balance. Expected 20,000 USDT in micro.
const balHandle = await publicClient.readContract({ ...token, functionName: 'confidentialBalanceOf', args: [borrower.address] });
proof.borrowerBalanceMicro = String(await decrypt(balHandle, tokenAddress, borrower));

// Lender2 reports 35,000 exposure. Total becomes 55,000 of 60,000 limit.
const expEnc = await encrypt(35_000n * MICRO, lender2.address);
await send('reportExposure 35000 lender2', lender2Wallet.writeContract({
  ...bureau, functionName: 'reportExposure', args: [borrower.address, expEnc.encryptedValue, expEnc.inputProof],
}));

// Lender2 requests 10,000 more. Only 5,000 remains, so the bureau declines
// without lender2 ever seeing lender1 exposure.
const req2Enc = await encrypt(10_000n * MICRO, lender2.address);
await send('requestCredit 10000 lender2', lender2Wallet.writeContract({
  ...bureau, functionName: 'requestCredit', args: [borrower.address, req2Enc.encryptedValue, req2Enc.inputProof],
}));
decision = await publicClient.readContract({ ...bureau, functionName: 'getDecision', args: [1n] });
proof.decision1Approved = String(await decrypt(decision[3], bureauAddress, lender2));
proof.decision1Band = String(await decrypt(decision[5], bureauAddress, lender2));

// Anti probing proof: an immediate second check by lender2 with a varied
// amount must revert on the cooldown instead of producing a decision.
const probeEnc = await encrypt(9_000n * MICRO, lender2.address);
try {
  await publicClient.simulateContract({
    ...bureau, functionName: 'requestCredit',
    args: [borrower.address, probeEnc.encryptedValue, probeEnc.inputProof],
    account: lender2.address,
  });
  proof.antiProbingCooldownRevert = 'NOT REVERTED';
  console.log('anti probing probe NOT REVERTED');
} catch (err) {
  proof.antiProbingCooldownRevert = String(err.shortMessage || err.message).slice(0, 300);
  console.log('anti probing probe reverted as expected:', proof.antiProbingCooldownRevert);
}
const gate = await publicClient.readContract({
  ...bureau, functionName: 'getCheckGate', args: [lender2.address, borrower.address],
});
proof.checkGateLender2 = {
  checksInWindow: Number(gate[0]), windowStart: String(gate[1]),
  lastCheckAt: String(gate[2]), totalChecks: Number(gate[3]), nextAllowedAt: String(gate[4]),
};
console.log('check gate lender2', JSON.stringify(proof.checkGateLender2));

// Repay proof on this deployment: borrower repays lender1 in full.
// Total debt falls from 55,000 to 35,000 and remaining limit rises from
// 5,000 to 25,000. Band stays 3 at this utilization, stated as measured.
async function borrowerView(tag) {
  const view = {};
  for (const [field, fn] of [
    ['totalDebtMicro', 'getTotalDebt'], ['band', 'getBand'],
    ['remainingLimitMicro', 'getRemainingLimit'], ['repaidTotalMicro', 'getRepaidTotal'],
  ]) {
    const handle = await publicClient.readContract({ ...bureau, functionName: fn, args: [borrower.address] });
    view[field] = String(await decrypt(handle, bureauAddress, borrower));
  }
  console.log(tag, JSON.stringify(view));
  return view;
}
const repayBefore = await borrowerView('before repay');
const repayEnc = await encrypt(20_000n * MICRO, borrower.address);
const repayReceipt = await send('repay 20000 borrower to lender1', borrowerWallet.writeContract({
  ...bureau, functionName: 'repay', args: [owner.address, repayEnc.encryptedValue, repayEnc.inputProof],
}));
const repayAfter = await borrowerView('after repay');
proof.repayProof = {
  amountMicro: (20_000n * MICRO).toString(),
  tx: proof.steps[proof.steps.length - 1].tx,
  block: repayReceipt.blockNumber.toString(),
  before: repayBefore, after: repayAfter,
};

// Headroom restored: after the cooldown, lender2 asks for the same 10,000
// that was declined before the repay. Remaining limit is now 25,000, so
// the bureau approves. Wait for the gate instead of fighting it.
const gateNow = await publicClient.readContract({
  ...bureau, functionName: 'getCheckGate', args: [lender2.address, borrower.address],
});
const waitMs = Math.max(0, Number(gateNow[4]) * 1000 - Date.now()) + 2000;
if (waitMs > 0 && gateNow[4] > 0n) {
  console.log('waiting for check cooldown ms', waitMs);
  await new Promise((r) => setTimeout(r, waitMs));
}
const req3Enc = await encrypt(10_000n * MICRO, lender2.address);
await send('requestCredit 10000 lender2 after repay', lender2Wallet.writeContract({
  ...bureau, functionName: 'requestCredit', args: [borrower.address, req3Enc.encryptedValue, req3Enc.inputProof],
}));
decision = await publicClient.readContract({ ...bureau, functionName: 'getDecision', args: [2n] });
proof.decision2Approved = String(await decrypt(decision[3], bureauAddress, lender2));
proof.decision2Band = String(await decrypt(decision[5], bureauAddress, lender2));

// Auditor derived view, granted by borrower to lender2 wallet as auditor.
await send('grantAuditor', borrowerWallet.writeContract({ ...bureau, functionName: 'grantAuditor', args: [lender2.address] }));
await send('refreshAuditorView', lender2Wallet.writeContract({ ...bureau, functionName: 'refreshAuditorView', args: [borrower.address] }));
const auditorBandHandle = await publicClient.readContract({ ...bureau, functionName: 'getAuditorBand', args: [borrower.address, lender2.address] });
proof.auditorBand = String(await decrypt(auditorBandHandle, bureauAddress, lender2));
const auditorHealthHandle = await publicClient.readContract({ ...bureau, functionName: 'getAuditorHealth', args: [borrower.address, lender2.address] });
proof.auditorHealth = String(await decrypt(auditorHealthHandle, bureauAddress, lender2));

const bal1 = await publicClient.getBalance({ address: owner.address });
console.log('owner balance after tBNB', formatEther(bal1), 'spent', formatEther(bal0 - bal1));
proof.owner = owner.address;
proof.borrower = borrower.address;
proof.lender2 = lender2.address;
// Keep the earlier deployment record, including its repay proof, intact.
try {
  proof.previousDeployment = JSON.parse(readFileSync(new URL('deployments.json', root), 'utf8'));
} catch { /* first deployment */ }
writeFileSync(new URL('deployments.json', root), JSON.stringify(proof, null, 2));
console.log('PROOF', JSON.stringify(proof, null, 2));
