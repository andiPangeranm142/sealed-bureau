import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';
import { keccak256, parseEther, toBytes } from 'viem';

void describe('ArbiterCouncil', async function () {
  const connection = await network.create();
  const { viem, networkHelpers } = connection;
  const publicClient = await viem.getPublicClient();
  const [deployer, signerA, signerB, signerC, challenged, borrower, challenger, stranger] =
    await viem.getWalletClients();

  async function deploy(timelock = 3600n) {
    return viem.deployContract('ArbiterCouncil', [
      [signerA.account.address, signerB.account.address, signerC.account.address],
      timelock,
    ]);
  }

  async function as(wallet: typeof deployer, address: `0x${string}`) {
    return viem.getContractAt('ArbiterCouncil', address, { client: { wallet } });
  }

  async function openCase(council: Awaited<ReturnType<typeof deploy>>) {
    const hash = await council.write.openCase(
      [
        challenged.account.address,
        borrower.account.address,
        challenger.account.address,
        keccak256(toBytes('evidence bundle v1')),
      ],
      { value: parseEther('0.012') },
    );
    await publicClient.waitForTransactionReceipt({ hash });
    return 0n;
  }

  it('one signer cannot decide, two queue the verdict, slash waits for the timelock', async () => {
    const council = await deploy();
    const caseId = await openCase(council);
    const asA = await as(signerA, council.address);
    const asB = await as(signerB, council.address);
    await asA.write.vote([caseId, true]);
    let state = await council.read.getCase([caseId]);
    assert.equal(state[8], 0); // still Open after one vote
    await assert.rejects(() => council.write.execute([caseId]));
    await asB.write.vote([caseId, true]);
    state = await council.read.getCase([caseId]);
    assert.equal(state[8], 1); // VerdictQueued
    assert.equal(state[6], true);
    // Timelock blocks execution even with two votes.
    await assert.rejects(() => council.write.execute([caseId]));
    const challengerBefore = await publicClient.getBalance({ address: challenger.account.address });
    const borrowerBefore = await publicClient.getBalance({ address: borrower.account.address });
    await networkHelpers.time.increase(3601);
    await council.write.execute([caseId]);
    const challengerAfter = await publicClient.getBalance({ address: challenger.account.address });
    const borrowerAfter = await publicClient.getBalance({ address: borrower.account.address });
    // Challenger bond 0.006 back plus half the 0.006 challenged bond.
    assert.equal(challengerAfter - challengerBefore, parseEther('0.009'));
    assert.equal(borrowerAfter - borrowerBefore, parseEther('0.003'));
  });

  it('appeal pauses execution until two signers reaffirm and a fresh timelock passes', async () => {
    const council = await deploy();
    const caseId = await openCase(council);
    const asA = await as(signerA, council.address);
    const asB = await as(signerB, council.address);
    const asChallenged = await as(challenged, council.address);
    await asA.write.vote([caseId, true]);
    await asB.write.vote([caseId, true]);
    await asChallenged.write.appeal([caseId, keccak256(toBytes('appeal evidence'))]);
    await networkHelpers.time.increase(7200);
    await assert.rejects(() => council.write.execute([caseId]));
    await asA.write.reaffirm([caseId]);
    await assert.rejects(() => council.write.execute([caseId]));
    await asB.write.reaffirm([caseId]);
    await assert.rejects(() => council.write.execute([caseId])); // fresh timelock
    await networkHelpers.time.increase(3601);
    await council.write.execute([caseId]);
    const state = await council.read.getCase([caseId]);
    assert.equal(state[8], 3); // Executed
  });

  it('cleared verdict returns bonds to the challenged party', async () => {
    const council = await deploy(60n);
    const caseId = await openCase(council);
    const asA = await as(signerA, council.address);
    const asC = await as(signerC, council.address);
    await asA.write.vote([caseId, false]);
    await asC.write.vote([caseId, false]);
    const before = await publicClient.getBalance({ address: challenged.account.address });
    await networkHelpers.time.increase(61);
    await council.write.execute([caseId]);
    const after = await publicClient.getBalance({ address: challenged.account.address });
    assert.equal(after - before, parseEther('0.012'));
  });

  it('rejects non signers, double votes, and duplicate council seats', async () => {
    const council = await deploy();
    const caseId = await openCase(council);
    const asStranger = await as(stranger, council.address);
    await assert.rejects(() => asStranger.write.vote([caseId, true]));
    const asA = await as(signerA, council.address);
    await asA.write.vote([caseId, true]);
    await assert.rejects(() => asA.write.vote([caseId, true]));
    await assert.rejects(() =>
      viem.deployContract('ArbiterCouncil', [
        [signerA.account.address, signerA.account.address, signerB.account.address],
        3600n,
      ]),
    );
  });
});
