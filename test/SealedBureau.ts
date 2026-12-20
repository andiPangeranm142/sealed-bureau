import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';
import { encodePacked, keccak256, zeroHash } from 'viem';

const USDT = 1_000_000n;
const FAR_FUTURE = 4_102_444_800n;

void describe('SealedBureau', async function () {
  const connection = await network.create();
  const { fhevm, viem, networkHelpers } = connection;
  const publicClient = await viem.getPublicClient();
  const [owner, lenderOne, lenderTwo, borrower, attestor, auditor, stranger] =
    await viem.getWalletClients();

  async function asBureau(wallet: typeof owner, address: `0x${string}`) {
    return viem.getContractAt('SealedBureau', address, { client: { wallet } });
  }

  async function asToken(wallet: typeof owner, address: `0x${string}`) {
    return viem.getContractAt('ConfidentialUSDT', address, { client: { wallet } });
  }

  async function deployAll() {
    const token = await viem.deployContract('ConfidentialUSDT');
    const bureau = await viem.deployContract('SealedBureau', [token.address]);
    await bureau.write.registerLender([lenderOne.account.address]);
    await bureau.write.registerLender([lenderTwo.account.address]);
    await bureau.write.registerAttestor([attestor.account.address]);
    for (const wallet of [lenderOne, lenderTwo, attestor]) {
      const bureauAsWallet = await asBureau(wallet, bureau.address);
      await bureauAsWallet.write.stakeBond({ value: 10_000_000_000_000_000n });
    }
    const bureauAsBorrower = await asBureau(borrower, bureau.address);
    await bureauAsBorrower.write.registerBorrower();
    return { token, bureau };
  }

  async function encryptFor(contractAddress: `0x${string}`, wallet: typeof owner, value: bigint) {
    return fhevm.helpers.encryptUint64({
      value,
      contractAddress,
      userAddress: wallet.account.address,
    });
  }

  async function attest(
    bureau: Awaited<ReturnType<typeof deployAll>>['bureau'],
    cashflow: bigint,
    nonce: bigint,
    signer: typeof owner = attestor,
    submitter: typeof owner = borrower,
  ) {
    const block = await publicClient.getBlock();
    const issuedAt = block.timestamp;
    const encrypted = await encryptFor(bureau.address, submitter, cashflow);
    const chainId = BigInt(await publicClient.getChainId());
    const digest = keccak256(
      encodePacked(
        ['string', 'address', 'uint256', 'address', 'bytes32', 'uint64', 'uint64'],
        [
          'SealedBureauCashflow',
          bureau.address,
          chainId,
          borrower.account.address,
          encrypted.externalEuint64,
          issuedAt,
          nonce,
        ],
      ),
    );
    const signature = await signer.signMessage({ message: { raw: digest } });
    const bureauAsSubmitter = await asBureau(submitter, bureau.address);
    const submit = () =>
      bureauAsSubmitter.write.submitCashflowAttestation([
        borrower.account.address,
        encrypted.externalEuint64,
        encrypted.inputProof,
        issuedAt,
        nonce,
        signature,
      ]);
    return { submit };
  }

  async function decrypt64(
    handle: unknown,
    contractAddress: `0x${string}`,
    wallet: typeof owner,
  ): Promise<bigint> {
    return fhevm.helpers.decryptUint64({
      euint64: handle as `0x${string}`,
      contractAddress,
      userAddress: wallet.account.address,
    });
  }

  async function decrypt8(
    handle: unknown,
    contractAddress: `0x${string}`,
    wallet: typeof owner,
  ): Promise<number> {
    return fhevm.helpers.decryptUint8({
      euint8: handle as `0x${string}`,
      contractAddress,
      userAddress: wallet.account.address,
    });
  }

  async function decryptBool(
    handle: unknown,
    contractAddress: `0x${string}`,
    wallet: typeof owner,
  ): Promise<boolean> {
    return fhevm.helpers.decryptBool({
      ebool: handle as `0x${string}`,
      contractAddress,
      userAddress: wallet.account.address,
    });
  }

  async function reportExposure(
    bureau: Awaited<ReturnType<typeof deployAll>>['bureau'],
    lender: typeof owner,
    amount: bigint,
  ) {
    const encrypted = await encryptFor(bureau.address, lender, amount);
    const bureauAsLender = await asBureau(lender, bureau.address);
    await bureauAsLender.write.reportExposure([
      borrower.account.address,
      encrypted.externalEuint64,
      encrypted.inputProof,
    ]);
  }

  async function requestCredit(
    bureau: Awaited<ReturnType<typeof deployAll>>['bureau'],
    lender: typeof owner,
    amount: bigint,
  ): Promise<bigint> {
    const decisionId = (await bureau.read.decisionCount()) as bigint;
    const encrypted = await encryptFor(bureau.address, lender, amount);
    const bureauAsLender = await asBureau(lender, bureau.address);
    await bureauAsLender.write.requestCredit([
      borrower.account.address,
      encrypted.externalEuint64,
      encrypted.inputProof,
    ]);
    return decisionId;
  }

  void it('token metadata, faucet, balance capped transfer, and operator window', async function () {
    const token = await viem.deployContract('ConfidentialUSDT');
    assert.equal(await token.read.name(), 'Confidential USDT Mock');
    assert.equal(await token.read.symbol(), 'cUSDT');
    assert.equal(await token.read.decimals(), 6);

    const tokenAsLender = await asToken(lenderOne, token.address);
    await tokenAsLender.write.faucet([100n * USDT]);

    // Asking to move more than the balance moves only the balance.
    const tooMuch = await encryptFor(token.address, lenderOne, 150n * USDT);
    await tokenAsLender.write.confidentialTransfer([
      borrower.account.address,
      tooMuch.externalEuint64,
      tooMuch.inputProof,
    ]);
    assert.equal(
      await decrypt64(await token.read.confidentialBalanceOf([borrower.account.address]), token.address, borrower),
      100n * USDT,
    );
    assert.equal(
      await decrypt64(await token.read.confidentialBalanceOf([lenderOne.account.address]), token.address, lenderOne),
      0n,
    );

    const tokenAsBorrower = await asToken(borrower, token.address);
    await tokenAsBorrower.write.setOperator([stranger.account.address, FAR_FUTURE]);
    assert.equal(await token.read.isOperator([borrower.account.address, stranger.account.address]), true);
    await tokenAsBorrower.write.setOperator([stranger.account.address, 0n]);
    assert.equal(await token.read.isOperator([borrower.account.address, stranger.account.address]), false);
  });

  void it('cashflow attestation: fake signature rejected, valid accepted, replay rejected', async function () {
    const { bureau } = await deployAll();

    // Without cashflow the limit is zero and the band is 4.
    assert.equal(await decrypt64(await bureau.read.getGlobalLimit([borrower.account.address]), bureau.address, borrower), 0n);
    assert.equal(await decrypt8(await bureau.read.getBand([borrower.account.address]), bureau.address, borrower), 4);
    const earlyDecision = await requestCredit(bureau, lenderOne, 1n * USDT);
    const [, , , earlyApproved, , earlyBand] = await bureau.read.getDecision([earlyDecision]) as [`0x${string}`, `0x${string}`, boolean, `0x${string}`, `0x${string}`, `0x${string}`];
    assert.equal(await decryptBool(earlyApproved, bureau.address, lenderOne), false);
    assert.equal(await decrypt8(earlyBand, bureau.address, lenderOne), 4);

    const fake = await attest(bureau, 10_000n * USDT, 1n, stranger);
    await assert.rejects(fake.submit());

    const valid = await attest(bureau, 10_000n * USDT, 2n);
    await valid.submit();
    // Limit is six times monthly cashflow: 60,000 cUSDT.
    assert.equal(
      await decrypt64(await bureau.read.getGlobalLimit([borrower.account.address]), bureau.address, borrower),
      60_000n * USDT,
    );
    assert.equal(
      await decrypt64(await bureau.read.getRemainingLimit([borrower.account.address]), bureau.address, borrower),
      60_000n * USDT,
    );
    assert.equal(await decrypt8(await bureau.read.getBand([borrower.account.address]), bureau.address, borrower), 1);
    assert.equal(await decryptBool(await bureau.read.getHealth([borrower.account.address]), bureau.address, borrower), true);

    await assert.rejects(valid.submit());
  });

  void it('double borrowing: total debt across lenders blocks the next request', async function () {
    const { bureau } = await deployAll();
    await (await attest(bureau, 10_000n * USDT, 1n)).submit();

    await reportExposure(bureau, lenderOne, 40_000n * USDT);
    await reportExposure(bureau, lenderTwo, 15_000n * USDT);

    assert.equal(
      await decrypt64(await bureau.read.getTotalDebt([borrower.account.address]), bureau.address, borrower),
      55_000n * USDT,
    );
    assert.equal(
      await decrypt64(await bureau.read.getRemainingLimit([borrower.account.address]), bureau.address, borrower),
      5_000n * USDT,
    );
    assert.equal(await decrypt8(await bureau.read.getBand([borrower.account.address]), bureau.address, borrower), 3);

    // Lender two asks for 10,000 while only 5,000 of global limit remains,
    // even though lender two alone only holds 15,000 of exposure.
    const decisionId = await requestCredit(bureau, lenderTwo, 10_000n * USDT);
    const [decisionLender, , executed, approved, , bandSnapshot] = await bureau.read.getDecision([decisionId]) as [`0x${string}`, `0x${string}`, boolean, `0x${string}`, `0x${string}`, `0x${string}`];
    assert.equal(decisionLender.toLowerCase(), lenderTwo.account.address.toLowerCase());
    assert.equal(executed, false);
    assert.equal(await decryptBool(approved, bureau.address, lenderTwo), false);
    assert.equal(await decrypt8(bandSnapshot, bureau.address, lenderTwo), 3);
  });

  void it('approved request disburses cUSDT and repay reduces total debt', async function () {
    const { token, bureau } = await deployAll();
    await (await attest(bureau, 10_000n * USDT, 1n)).submit();

    const tokenAsLender = await asToken(lenderOne, token.address);
    await tokenAsLender.write.faucet([100_000n * USDT]);
    await tokenAsLender.write.setOperator([bureau.address, FAR_FUTURE]);

    const decisionId = await requestCredit(bureau, lenderOne, 20_000n * USDT);
    const [, , , approved] = await bureau.read.getDecision([decisionId]) as [`0x${string}`, `0x${string}`, boolean, `0x${string}`, `0x${string}`, `0x${string}`];
    assert.equal(await decryptBool(approved, bureau.address, lenderOne), true);

    const bureauAsLender = await asBureau(lenderOne, bureau.address);
    await bureauAsLender.write.executeDisbursement([decisionId]);
    const [, , executedAfter] = await bureau.read.getDecision([decisionId]) as [`0x${string}`, `0x${string}`, boolean, `0x${string}`, `0x${string}`, `0x${string}`];
    assert.equal(executedAfter, true);
    await assert.rejects(bureauAsLender.write.executeDisbursement([decisionId]));

    assert.equal(
      await decrypt64(await token.read.confidentialBalanceOf([borrower.account.address]), token.address, borrower),
      20_000n * USDT,
    );
    assert.equal(
      await decrypt64(await token.read.confidentialBalanceOf([lenderOne.account.address]), token.address, lenderOne),
      80_000n * USDT,
    );
    assert.equal(
      await decrypt64(await bureau.read.getTotalDebt([borrower.account.address]), bureau.address, borrower),
      20_000n * USDT,
    );

    const tokenAsBorrower = await asToken(borrower, token.address);
    await tokenAsBorrower.write.setOperator([bureau.address, FAR_FUTURE]);
    const repayment = await encryptFor(bureau.address, borrower, 5_000n * USDT);
    const bureauAsBorrower = await asBureau(borrower, bureau.address);
    await bureauAsBorrower.write.repay([
      lenderOne.account.address,
      repayment.externalEuint64,
      repayment.inputProof,
    ]);

    assert.equal(
      await decrypt64(await bureau.read.getTotalDebt([borrower.account.address]), bureau.address, borrower),
      15_000n * USDT,
    );
    assert.equal(
      await decrypt64(await bureau.read.getRepaidTotal([borrower.account.address]), bureau.address, borrower),
      5_000n * USDT,
    );
    assert.equal(
      await decrypt64(await token.read.confidentialBalanceOf([borrower.account.address]), token.address, borrower),
      15_000n * USDT,
    );
    assert.equal(
      await decrypt64(await token.read.confidentialBalanceOf([lenderOne.account.address]), token.address, lenderOne),
      85_000n * USDT,
    );
  });

  void it('ACL: another lender cannot decrypt total debt or a rival exposure', async function () {
    const { bureau } = await deployAll();
    await (await attest(bureau, 10_000n * USDT, 1n)).submit();
    await reportExposure(bureau, lenderOne, 40_000n * USDT);

    const totalDebt = await bureau.read.getTotalDebt([borrower.account.address]);
    const rivalExposure = await bureau.read.getExposure([
      borrower.account.address,
      lenderOne.account.address,
    ]);

    // The owning lender and the borrower can decrypt their own handles.
    assert.equal(await decrypt64(rivalExposure, bureau.address, lenderOne), 40_000n * USDT);
    assert.equal(await decrypt64(totalDebt, bureau.address, borrower), 40_000n * USDT);

    await assert.rejects(decrypt64(totalDebt, bureau.address, lenderTwo));
    await assert.rejects(decrypt64(rivalExposure, bureau.address, lenderTwo));
    await assert.rejects(decrypt64(totalDebt, bureau.address, stranger));
  });

  void it('auditor receives only the derived band and health', async function () {
    const { bureau } = await deployAll();
    await (await attest(bureau, 10_000n * USDT, 1n)).submit();
    // Debt 20,000 against limit 60,000: band 2, healthy.
    await reportExposure(bureau, lenderOne, 20_000n * USDT);

    assert.equal(
      await bureau.read.getAuditorBand([borrower.account.address, auditor.account.address]),
      zeroHash,
    );

    const bureauAsBorrower = await asBureau(borrower, bureau.address);
    await bureauAsBorrower.write.grantAuditor([auditor.account.address]);
    assert.equal(await bureau.read.isAuditor([borrower.account.address, auditor.account.address]), true);

    const bureauAsAuditor = await asBureau(auditor, bureau.address);
    await bureauAsAuditor.write.refreshAuditorView([borrower.account.address]);

    const auditorBand = await bureau.read.getAuditorBand([borrower.account.address, auditor.account.address]);
    const auditorHealth = await bureau.read.getAuditorHealth([borrower.account.address, auditor.account.address]);
    assert.equal(await decrypt8(auditorBand, bureau.address, auditor), 2);
    assert.equal(await decryptBool(auditorHealth, bureau.address, auditor), true);

    // The derived handles do not open the raw handles for the auditor.
    const totalDebt = await bureau.read.getTotalDebt([borrower.account.address]);
    await assert.rejects(decrypt64(totalDebt, bureau.address, auditor));
    await assert.rejects(decrypt8(auditorBand, bureau.address, stranger));
  });

  void it('reportExposure replaces instead of adding, reportRepayment reduces', async function () {
    const { bureau } = await deployAll();
    await (await attest(bureau, 10_000n * USDT, 1n)).submit();

    await reportExposure(bureau, lenderOne, 40_000n * USDT);
    await reportExposure(bureau, lenderOne, 10_000n * USDT);
    assert.equal(
      await decrypt64(await bureau.read.getTotalDebt([borrower.account.address]), bureau.address, borrower),
      10_000n * USDT,
    );

    await reportExposure(bureau, lenderOne, 25_000n * USDT);
    assert.equal(
      await decrypt64(await bureau.read.getTotalDebt([borrower.account.address]), bureau.address, borrower),
      25_000n * USDT,
    );

    const repayment = await encryptFor(bureau.address, lenderOne, 30_000n * USDT);
    const bureauAsLender = await asBureau(lenderOne, bureau.address);
    await bureauAsLender.write.reportRepayment([
      borrower.account.address,
      repayment.externalEuint64,
      repayment.inputProof,
    ]);
    // Repayment is bounded by the running exposure of 25,000.
    assert.equal(
      await decrypt64(await bureau.read.getTotalDebt([borrower.account.address]), bureau.address, borrower),
      0n,
    );
    assert.equal(
      await decrypt64(await bureau.read.getRepaidTotal([borrower.account.address]), bureau.address, borrower),
      25_000n * USDT,
    );
  });

  void it('anti probing: cooldown, window cap, and bucket granularity', async function () {
    const { token, bureau } = await deployAll();
    await (await attest(bureau, 10_000n * USDT, 1n)).submit();

    // First check passes. An immediate second check with a varied amount
    // is rejected by the cooldown, before any decision is produced.
    await requestCredit(bureau, lenderOne, 10_000n * USDT);
    await assert.rejects(requestCredit(bureau, lenderOne, 9_000n * USDT));

    // Spaced checks pass until the window cap of three is reached.
    await networkHelpers.time.increase(61);
    await requestCredit(bureau, lenderOne, 9_000n * USDT);
    await networkHelpers.time.increase(61);
    await requestCredit(bureau, lenderOne, 8_000n * USDT);
    await networkHelpers.time.increase(61);

    // The fourth varied amount inside the same window is rate limited.
    await assert.rejects(requestCredit(bureau, lenderOne, 7_000n * USDT));

    const [checksInWindow, , , totalChecks, nextAllowedAt] = await bureau.read.getCheckGate([
      lenderOne.account.address,
      borrower.account.address,
    ]) as [number, bigint, bigint, number, bigint];
    assert.equal(checksInWindow, 3);
    assert.equal(totalChecks, 3);
    assert.ok(nextAllowedAt > 0n);

    // A different lender has its own gate and is not blocked.
    await requestCredit(bureau, lenderTwo, 5_000n * USDT);

    // After the window passes, the same lender can check again.
    await networkHelpers.time.increase(3600);
    await requestCredit(bureau, lenderOne, 6_000n * USDT);

    // Bucket granularity: asking for 10,999 disburses a whole 10,000
    // bucket, so fine amount variations cannot move the outcome.
    const tokenAsLender = await asToken(lenderTwo, token.address);
    await tokenAsLender.write.faucet([100_000n * USDT]);
    await tokenAsLender.write.setOperator([bureau.address, FAR_FUTURE]);
    await networkHelpers.time.increase(61);
    const bucketDecision = await requestCredit(bureau, lenderTwo, 10_999n * USDT);
    const [, , , bucketApproved] = await bureau.read.getDecision([bucketDecision]) as [`0x${string}`, `0x${string}`, boolean, `0x${string}`, `0x${string}`, `0x${string}`];
    assert.equal(await decryptBool(bucketApproved, bureau.address, lenderTwo), true);
    const bureauAsLenderTwo = await asBureau(lenderTwo, bureau.address);
    await bureauAsLenderTwo.write.executeDisbursement([bucketDecision]);
    assert.equal(
      await decrypt64(await token.read.confidentialBalanceOf([borrower.account.address]), token.address, borrower),
      10_000n * USDT,
    );
  });

  void it('slashes a bonded attestor when an attestation is proven false', async function () {
    const { bureau } = await deployAll();
    const { submit } = await attest(bureau, 10_000n * USDT, 41n);
    await submit();
    assert.equal(await bureau.read.attestationCount(), 1n);
    const bureauAsAuditor = await asBureau(auditor, bureau.address);
    await bureauAsAuditor.write.challengeAttestation([0n], { value: 2_000_000_000_000_000n });
    const borrowerBefore = await publicClient.getBalance({ address: borrower.account.address });
    await bureau.write.resolveAttestationChallenge([0n, true]);
    assert.equal(await bureau.read.bondOf([attestor.account.address]), 0n);
    assert.equal(await bureau.read.isAttestor([attestor.account.address]), false);
    const borrowerAfter = await publicClient.getBalance({ address: borrower.account.address });
    assert.equal(borrowerAfter - borrowerBefore, 5_000_000_000_000_000n);
  });

  void it('rejects unbonded attestors and slashes under reporting lenders', async function () {
    const { bureau } = await deployAll();
    await bureau.write.registerAttestor([stranger.account.address]);
    const { submit } = await attest(bureau, 10_000n * USDT, 42n, stranger);
    await assert.rejects(submit());
    const bureauAsAuditor = await asBureau(auditor, bureau.address);
    await bureauAsAuditor.write.disputeLenderReport(
      [lenderOne.account.address, borrower.account.address],
      { value: 2_000_000_000_000_000n },
    );
    await bureau.write.resolveLenderDispute([0n, true]);
    assert.equal(await bureau.read.bondOf([lenderOne.account.address]), 0n);
    assert.equal(await bureau.read.isLender([lenderOne.account.address]), false);
  });
});
