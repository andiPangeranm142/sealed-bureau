// Deploy ArbiterCouncil on BSC testnet and prove the full dispute path:
// two of three votes queue a fraud verdict, execution reverts inside the
// timelock, an appeal pauses it, two reaffirmations restart the timelock,
// then execution slashes the escrowed bond. Signer keys are generated in
// memory for this proof only and never written to disk. Production seats
// must be three genuinely separate people, none of them the operator.
import { readFileSync, writeFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, http, keccak256, parseEther, toBytes } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

const RPC = 'https://bsc-testnet-dataseed.bnbchain.org';
const TIMELOCK = 90n; // proof instance only; production parameter is 48 hours

let key = readFileSync(`${process.env.HOME}/workspace/bnb-privacy/spike-zama/throwaway.key`, 'utf8').trim();
if (!key.startsWith('0x')) key = `0x${key}`;
const funder = privateKeyToAccount(key);
const signers = [0, 1, 2].map(() => privateKeyToAccount(generatePrivateKey()));
const challenged = privateKeyToAccount(generatePrivateKey());
const borrower = privateKeyToAccount(generatePrivateKey());
const challenger = privateKeyToAccount(generatePrivateKey());

const publicClient = createPublicClient({ chain: bscTestnet, transport: http(RPC) });
const wallet = (account) => createWalletClient({ account, chain: bscTestnet, transport: http(RPC) });
const artifact = JSON.parse(readFileSync('artifacts/contracts/ArbiterCouncil.sol/ArbiterCouncil.json', 'utf8'));
const abi = artifact.abi;

const steps = [];
async function send(label, account, request) {
  const hash = await wallet(account).writeContract(request);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  steps.push({ label, tx: hash, status: receipt.status, gasUsed: receipt.gasUsed.toString(), block: receipt.blockNumber.toString() });
  console.log(label, receipt.status, hash);
  return receipt;
}

const balance = await publicClient.getBalance({ address: funder.address });
console.log('funder balance tBNB', Number(balance) / 1e18);

// Fund the three proof signers and the challenged party for gas.
for (const [i, s] of signers.entries()) {
  const hash = await wallet(funder).sendTransaction({ to: s.address, value: parseEther('0.00008') });
  await publicClient.waitForTransactionReceipt({ hash });
  steps.push({ label: `fund signer ${i + 1}`, tx: hash, status: 'success' });
}
{
  const hash = await wallet(funder).sendTransaction({ to: challenged.address, value: parseEther('0.00008') });
  await publicClient.waitForTransactionReceipt({ hash });
  steps.push({ label: 'fund challenged', tx: hash, status: 'success' });
}

const deployHash = await wallet(funder).deployContract({
  abi,
  bytecode: artifact.bytecode,
  args: [signers.map((s) => s.address), TIMELOCK],
});
const deployReceipt = await publicClient.waitForTransactionReceipt({ hash: deployHash });
const council = deployReceipt.contractAddress;
steps.push({ label: 'deploy ArbiterCouncil', tx: deployHash, status: deployReceipt.status, gasUsed: deployReceipt.gasUsed.toString(), block: deployReceipt.blockNumber.toString() });
console.log('council', council);

await send('openCase escrow 0.0003 tBNB', funder, {
  address: council, abi, functionName: 'openCase',
  args: [challenged.address, borrower.address, challenger.address, keccak256(toBytes('evidence bundle: signed attestation contradicts settlement record'))],
  value: parseEther('0.0003'),
});
await send('signer A votes fraud', signers[0], { address: council, abi, functionName: 'vote', args: [0n, true] });
await send('signer B votes fraud, verdict queued', signers[1], { address: council, abi, functionName: 'vote', args: [0n, true] });

// Execution inside the timelock must revert.
let earlyExecuteReverted = false;
try {
  await publicClient.simulateContract({ address: council, abi, functionName: 'execute', args: [0n], account: funder });
} catch {
  earlyExecuteReverted = true;
}
console.log('early execute reverted', earlyExecuteReverted);

await send('challenged appeals with new evidence hash', challenged, {
  address: council, abi, functionName: 'appeal',
  args: [0n, keccak256(toBytes('appeal evidence: borrower repayment receipt'))],
});
await send('signer A reaffirms', signers[0], { address: council, abi, functionName: 'reaffirm', args: [0n] });
await send('signer C reaffirms, fresh timelock', signers[2], { address: council, abi, functionName: 'reaffirm', args: [0n] });

console.log(`waiting ${TIMELOCK} seconds for timelock`);
await new Promise((r) => setTimeout(r, Number(TIMELOCK) * 1000 + 5000));

const challengerBefore = await publicClient.getBalance({ address: challenger.address });
const borrowerBefore = await publicClient.getBalance({ address: borrower.address });
await send('execute slash after timelock', funder, { address: council, abi, functionName: 'execute', args: [0n] });
const challengerAfter = await publicClient.getBalance({ address: challenger.address });
const borrowerAfter = await publicClient.getBalance({ address: borrower.address });

const proof = {
  network: 'BSC testnet chain 97',
  council,
  signers: signers.map((s) => s.address),
  threshold: '2 of 3',
  timelockSecondsProofInstance: Number(TIMELOCK),
  timelockProductionParameter: '48 hours minimum, constructor parameter',
  earlyExecuteReverted,
  challengerReceived: (challengerAfter - challengerBefore).toString(),
  borrowerReceived: (borrowerAfter - borrowerBefore).toString(),
  note: 'Proof signers were generated for this run to prove the mechanism. Production seats must be three genuinely separate people, none of them the bureau operator.',
  steps,
};
writeFileSync('arbiter-council-proof.json', JSON.stringify(proof, null, 2));
console.log(JSON.stringify({ council, earlyExecuteReverted, challengerReceived: proof.challengerReceived, borrowerReceived: proof.borrowerReceived }, null, 2));
