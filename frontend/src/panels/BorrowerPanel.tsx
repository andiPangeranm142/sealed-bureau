import { useState } from 'react';
import { bureauAbi } from '../abi';
import { BUREAU_ADDRESS } from '../config';
import { readAndDecrypt, writeAndConfirm } from '../lib/actions';
import type { BureauContext } from '../lib/context';
import { encryptAmount } from '../lib/fhe';
import { publicClient } from '../lib/chain';
import {
  bandLabel,
  formatMicro,
  parseAddressInput,
  parseUsdtToMicro,
  shortAddress,
} from '../lib/format';
import {
  AddressInput,
  AmountInput,
  BlockedNote,
  LedgerField,
  SealedRow,
  SectionTitle,
} from '../components/fields';
import { OperationPanel, useOperation } from '../components/operation';
import { OperatorBlock } from './OperatorBlock';
import { TokenBlock } from './TokenBlock';

interface SealedField {
  handle: string | null;
  plaintext: string | null;
}

const EMPTY_FIELD: SealedField = { handle: null, plaintext: null };

export function BorrowerPanel({ ctx }: { ctx: BureauContext }) {
  const blocked = ctx.writeBlockedReason;
  const isBorrower = ctx.roles?.isBorrower ?? null;

  const registerOp = useOperation();
  const readOp = useOperation();
  const [band, setBand] = useState<SealedField>(EMPTY_FIELD);
  const [limit, setLimit] = useState<SealedField>(EMPTY_FIELD);
  const [remaining, setRemaining] = useState<SealedField>(EMPTY_FIELD);
  const [debt, setDebt] = useState<SealedField>(EMPTY_FIELD);
  const [health, setHealth] = useState<SealedField>(EMPTY_FIELD);

  const [repayLender, setRepayLender] = useState('');
  const [repayAmount, setRepayAmount] = useState('');
  const [repayError, setRepayError] = useState<string | null>(null);
  const repayOp = useOperation();

  const [auditor, setAuditor] = useState('');
  const [auditorError, setAuditorError] = useState<string | null>(null);
  const grantOp = useOperation();

  async function runRegister() {
    if (!ctx.account || !ctx.walletClient) return;
    const account = ctx.account;
    const walletClient = ctx.walletClient;
    await registerOp.run(async (report) => {
      report.stage('Registering this wallet as a borrower');
      await writeAndConfirm(
        walletClient,
        account,
        { address: BUREAU_ADDRESS, abi: bureauAbi, functionName: 'registerBorrower' },
        report,
      );
      report.note(
        'Registered. Lenders can now report sealed exposure against this address, and the bureau keeps your totals under encryption.',
      );
      ctx.refreshRoles();
    });
  }

  async function runReadOwn() {
    if (!ctx.account || !ctx.walletClient) return;
    const account = ctx.account;
    const walletClient = ctx.walletClient;
    await readOp.run(async (report) => {
      report.stage('Reading your sealed record handles');
      const [bandHandle, limitHandle, remainingHandle, debtHandle, healthHandle] =
        await Promise.all([
          publicClient.readContract({ address: BUREAU_ADDRESS, abi: bureauAbi, functionName: 'getBand', args: [account] }),
          publicClient.readContract({ address: BUREAU_ADDRESS, abi: bureauAbi, functionName: 'getGlobalLimit', args: [account] }),
          publicClient.readContract({ address: BUREAU_ADDRESS, abi: bureauAbi, functionName: 'getRemainingLimit', args: [account] }),
          publicClient.readContract({ address: BUREAU_ADDRESS, abi: bureauAbi, functionName: 'getTotalDebt', args: [account] }),
          publicClient.readContract({ address: BUREAU_ADDRESS, abi: bureauAbi, functionName: 'getHealth', args: [account] }),
        ]);
      setBand({ handle: bandHandle, plaintext: null });
      setLimit({ handle: limitHandle, plaintext: null });
      setRemaining({ handle: remainingHandle, plaintext: null });
      setDebt({ handle: debtHandle, plaintext: null });
      setHealth({ handle: healthHandle, plaintext: null });

      const entries: Array<{
        label: string;
        handle: `0x${string}`;
        apply: (value: SealedField) => void;
        format: (value: bigint) => string;
      }> = [
        { label: 'risk band', handle: bandHandle, apply: setBand, format: (v) => bandLabel(v) },
        { label: 'global limit', handle: limitHandle, apply: setLimit, format: (v) => `${formatMicro(v)} cUSDT` },
        { label: 'remaining limit', handle: remainingHandle, apply: setRemaining, format: (v) => `${formatMicro(v)} cUSDT` },
        { label: 'total debt', handle: debtHandle, apply: setDebt, format: (v) => `${formatMicro(v)} cUSDT` },
        { label: 'health check', handle: healthHandle, apply: setHealth, format: (v) => (v ? 'Within limit' : 'Over limit') },
      ];

      for (const entry of entries) {
        report.stage(`Decrypting your ${entry.label}`);
        const result = await readAndDecrypt(entry.handle, BUREAU_ADDRESS, account, walletClient, report);
        entry.apply({
          handle: entry.handle,
          plaintext:
            result.value === null ? 'nothing recorded yet' : entry.format(result.value as bigint),
        });
      }
      report.note(
        'Decrypted for this wallet only. Lenders still see a band and a verdict, never these figures.',
      );
    });
  }

  async function runRepay() {
    if (!ctx.account || !ctx.walletClient) return;
    const lender = parseAddressInput(repayLender);
    if (!lender) {
      setRepayError('Enter the lender wallet address, starting with 0x.');
      return;
    }
    const parsed = parseUsdtToMicro(repayAmount);
    if (!parsed.ok) {
      setRepayError(parsed.error);
      return;
    }
    setRepayError(null);
    const account = ctx.account;
    const walletClient = ctx.walletClient;
    await repayOp.run(async (report) => {
      report.stage('Encrypting the repayment amount');
      const encrypted = await encryptAmount(parsed.micro, BUREAU_ADDRESS, account);
      report.stage('Sealed. Sending the repayment through the bureau');
      await writeAndConfirm(
        walletClient,
        account,
        {
          address: BUREAU_ADDRESS,
          abi: bureauAbi,
          functionName: 'repay',
          args: [lender, encrypted.handle, encrypted.inputProof],
        },
        report,
      );
      report.note(
        `Repayment to ${shortAddress(lender)} settled in sealed cUSDT. Your total debt and remaining limit move under encryption; read your record again to see the new figures.`,
      );
    });
  }

  async function runGrantAuditor() {
    if (!ctx.account || !ctx.walletClient) return;
    const auditorAddress = parseAddressInput(auditor);
    if (!auditorAddress) {
      setAuditorError('Enter the auditor wallet address, starting with 0x.');
      return;
    }
    setAuditorError(null);
    const account = ctx.account;
    const walletClient = ctx.walletClient;
    await grantOp.run(async (report) => {
      report.stage('Granting auditor access');
      await writeAndConfirm(
        walletClient,
        account,
        {
          address: BUREAU_ADDRESS,
          abi: bureauAbi,
          functionName: 'grantAuditor',
          args: [auditorAddress],
        },
        report,
      );
      report.note(
        `${shortAddress(auditorAddress)} can now refresh and decrypt your band and health check. Your amounts, debt and limits stay sealed.`,
      );
    });
  }

  return (
    <div className="panel">
      <p className="role-line">
        Borrower status for this wallet:{' '}
        <strong>
          {!ctx.account
            ? 'no wallet connected'
            : isBorrower === null
              ? 'reading from chain…'
              : isBorrower
                ? 'registered borrower'
                : 'not registered yet'}
        </strong>
      </p>

      <section className="ledger-section" aria-label="Register as borrower">
        <SectionTitle index="01" title="Register">
          One transaction opens your sealed file. Registration itself is public; everything
          filed inside it is encrypted.
        </SectionTitle>
        <div className="action-row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={Boolean(blocked) || registerOp.running || isBorrower === true}
            onClick={runRegister}
          >
            {registerOp.running
              ? 'Registering…'
              : isBorrower === true
                ? 'Already registered'
                : 'Register as borrower'}
          </button>
        </div>
        <BlockedNote reason={blocked} />
        <OperationPanel operation={registerOp} slowNote="Waiting on the wallet and the testnet. This step does not use the encryption relayer." />
      </section>

      <section className="ledger-section" aria-label="Your sealed record">
        <SectionTitle index="02" title="Your sealed record">
          The bureau holds your total debt across every lender, your limit and your band as
          ciphertext. Only this wallet can open them. The first read asks for one permit
          signature; later reads reuse it.
        </SectionTitle>
        <SealedRow label="Risk band" handle={band.handle} plaintext={band.plaintext} />
        <SealedRow label="Global limit" handle={limit.handle} plaintext={limit.plaintext} />
        <SealedRow label="Remaining limit" handle={remaining.handle} plaintext={remaining.plaintext} />
        <SealedRow label="Total debt, all lenders" handle={debt.handle} plaintext={debt.plaintext} />
        <SealedRow label="Health check" handle={health.handle} plaintext={health.plaintext} />
        <div className="action-row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={Boolean(blocked) || readOp.running}
            onClick={runReadOwn}
          >
            {readOp.running ? 'Opening the seal…' : 'Decrypt my record'}
          </button>
        </div>
        <BlockedNote reason={blocked} />
        <OperationPanel operation={readOp} />
      </section>

      <section className="ledger-section" aria-label="Repay a lender">
        <SectionTitle index="03" title="Repay a lender">
          Repayment moves sealed cUSDT through the bureau and lowers your sealed total debt in
          the same step. Grant operator rights first so the bureau can move the funds.
        </SectionTitle>
        <OperatorBlock ctx={ctx} purpose="repayment" />
        <LedgerField label="Lender address">
          <AddressInput
            value={repayLender}
            onChange={setRepayLender}
            placeholder="0x…"
            disabled={repayOp.running}
            label="Lender address"
          />
        </LedgerField>
        <LedgerField label="Repayment amount" hint="Encrypted before it leaves this page." error={repayError}>
          <AmountInput
            value={repayAmount}
            onChange={setRepayAmount}
            disabled={repayOp.running}
            label="Repayment amount in USDT"
          />
        </LedgerField>
        <div className="action-row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={Boolean(blocked) || repayOp.running}
            onClick={runRepay}
          >
            {repayOp.running ? 'Sealing…' : 'Seal and repay'}
          </button>
        </div>
        <BlockedNote reason={blocked} />
        <OperationPanel operation={repayOp} />
      </section>

      <section className="ledger-section" aria-label="Grant an auditor">
        <SectionTitle index="04" title="Grant an auditor">
          An auditor you name can decrypt your band and health check, and nothing else. Amounts,
          debt and limits are never part of the grant.
        </SectionTitle>
        <LedgerField label="Auditor address" error={auditorError}>
          <AddressInput
            value={auditor}
            onChange={setAuditor}
            placeholder="0x…"
            disabled={grantOp.running}
            label="Auditor address"
          />
        </LedgerField>
        <div className="action-row">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={Boolean(blocked) || grantOp.running}
            onClick={runGrantAuditor}
          >
            {grantOp.running ? 'Granting…' : 'Grant auditor access'}
          </button>
        </div>
        <BlockedNote reason={blocked} />
        <OperationPanel operation={grantOp} slowNote="Waiting on the wallet and the testnet. This step does not use the encryption relayer." />
      </section>

      <TokenBlock ctx={ctx} index="05" />
    </div>
  );
}
