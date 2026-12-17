import { useState } from 'react';
import { bureauAbi } from '../abi';
import { BUREAU_ADDRESS } from '../config';
import { readAndDecrypt, writeAndConfirm, type Reporter } from '../lib/actions';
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

interface DecisionView {
  id: string;
  lender: string;
  borrower: string;
  executed: boolean;
  approvedHandle: string;
  bandHandle: string;
  amountHandle: string;
  approved: string | null;
  band: string | null;
  amount: string | null;
}

export function LenderPanel({ ctx }: { ctx: BureauContext }) {
  const blocked = ctx.writeBlockedReason;
  const isLender = ctx.roles?.isLender ?? null;

  const [reportKind, setReportKind] = useState<'exposure' | 'repayment'>('exposure');
  const [reportBorrower, setReportBorrower] = useState('');
  const [reportAmount, setReportAmount] = useState('');
  const [reportError, setReportError] = useState<string | null>(null);
  const reportOp = useOperation();

  const [creditBorrower, setCreditBorrower] = useState('');
  const [creditAmount, setCreditAmount] = useState('');
  const [creditError, setCreditError] = useState<string | null>(null);
  const creditOp = useOperation();

  const [decision, setDecision] = useState<DecisionView | null>(null);
  const [decisionIdInput, setDecisionIdInput] = useState('');
  const decisionOp = useOperation();
  const disburseOp = useOperation();

  async function runReport() {
    if (!ctx.account || !ctx.walletClient) return;
    const borrower = parseAddressInput(reportBorrower);
    if (!borrower) {
      setReportError('Enter the borrower wallet address, starting with 0x.');
      return;
    }
    const parsed = parseUsdtToMicro(reportAmount);
    if (!parsed.ok) {
      setReportError(parsed.error);
      return;
    }
    setReportError(null);
    const account = ctx.account;
    const walletClient = ctx.walletClient;
    await reportOp.run(async (report) => {
      report.stage(`Encrypting the ${reportKind} amount`);
      const encrypted = await encryptAmount(parsed.micro, BUREAU_ADDRESS, account);
      report.stage('Sealed. Submitting the ciphertext to the bureau');
      await writeAndConfirm(
        walletClient,
        account,
        {
          address: BUREAU_ADDRESS,
          abi: bureauAbi,
          functionName: reportKind === 'exposure' ? 'reportExposure' : 'reportRepayment',
          args: [borrower, encrypted.handle, encrypted.inputProof],
        },
        report,
      );
      report.note(
        reportKind === 'exposure'
          ? `Exposure for ${shortAddress(borrower)} recorded under encryption. Other lenders see only the borrower's band move, never this amount.`
          : `Repayment for ${shortAddress(borrower)} recorded under encryption. The bureau lowers the sealed total debt.`,
      );
    });
  }

  async function loadDecision(id: bigint, report: Reporter): Promise<DecisionView> {
    const [lender, borrower, executed, approved, amount, band] =
      await publicClient.readContract({
        address: BUREAU_ADDRESS,
        abi: bureauAbi,
        functionName: 'getDecision',
        args: [id],
      });
    const view: DecisionView = {
      id: id.toString(),
      lender,
      borrower,
      executed,
      approvedHandle: approved,
      bandHandle: band,
      amountHandle: amount,
      approved: null,
      band: null,
      amount: null,
    };
    setDecision(view);
    report.note(
      `Decision ${view.id}: lender ${shortAddress(lender)}, borrower ${shortAddress(borrower)}, ${
        executed ? 'already disbursed' : 'not disbursed yet'
      }.`,
    );
    return view;
  }

  async function decryptDecisionFields(view: DecisionView, report: Reporter) {
    if (!ctx.account || !ctx.walletClient) return;
    const account = ctx.account;
    const walletClient = ctx.walletClient;
    const approved = await readAndDecrypt(view.approvedHandle as `0x${string}`, BUREAU_ADDRESS, account, walletClient, report);
    const band = await readAndDecrypt(view.bandHandle as `0x${string}`, BUREAU_ADDRESS, account, walletClient, report);
    setDecision((prev) =>
      prev && prev.id === view.id
        ? {
            ...prev,
            approved:
              approved.value === null
                ? 'no verdict recorded'
                : approved.value
                  ? 'Approved'
                  : 'Declined',
            band: band.value === null ? 'no band recorded' : bandLabel(band.value as bigint),
          }
        : prev,
    );
    if (approved.value !== null) {
      report.note(
        approved.value
          ? 'Verdict decrypted: approved. Disburse from the section below once operator rights are granted.'
          : 'Verdict decrypted: declined. The sealed limit does not cover this request.',
      );
    }
  }

  async function runRequestCredit() {
    if (!ctx.account || !ctx.walletClient) return;
    const borrower = parseAddressInput(creditBorrower);
    if (!borrower) {
      setCreditError('Enter the borrower wallet address, starting with 0x.');
      return;
    }
    const parsed = parseUsdtToMicro(creditAmount);
    if (!parsed.ok) {
      setCreditError(parsed.error);
      return;
    }
    setCreditError(null);
    const account = ctx.account;
    const walletClient = ctx.walletClient;
    await creditOp.run(async (report) => {
      report.stage('Encrypting the requested amount');
      const encrypted = await encryptAmount(parsed.micro, BUREAU_ADDRESS, account);
      report.stage('Sealed. Asking the bureau for a decision');
      await writeAndConfirm(
        walletClient,
        account,
        {
          address: BUREAU_ADDRESS,
          abi: bureauAbi,
          functionName: 'requestCredit',
          args: [borrower, encrypted.handle, encrypted.inputProof],
        },
        report,
      );
      report.stage('Reading the decision record');
      const count = await publicClient.readContract({
        address: BUREAU_ADDRESS,
        abi: bureauAbi,
        functionName: 'decisionCount',
      });
      if (count === 0n) throw new Error('The bureau recorded no decision for this request.');
      const view = await loadDecision(count - 1n, report);
      if (
        view.lender.toLowerCase() !== account.toLowerCase() ||
        view.borrower.toLowerCase() !== borrower.toLowerCase()
      ) {
        report.note(
          'Heads up: the newest decision on chain names a different lender or borrower, so another request may have landed in between. Load your decision by its ID below to be sure.',
        );
        return;
      }
      setDecisionIdInput(view.id);
      await decryptDecisionFields(view, report);
    });
  }

  async function runLoadDecision() {
    const raw = decisionIdInput.trim();
    if (!/^\d+$/.test(raw)) {
      await decisionOp.run(async () => {
        throw new Error('Enter a decision ID as a whole number, for example 0.');
      });
      return;
    }
    await decisionOp.run(async (report) => {
      report.stage('Reading the decision record');
      const view = await loadDecision(BigInt(raw), report);
      await decryptDecisionFields(view, report);
    });
  }

  async function runDecryptAmount() {
    if (!ctx.account || !ctx.walletClient || !decision) return;
    const account = ctx.account;
    const walletClient = ctx.walletClient;
    const view = decision;
    await decisionOp.run(async (report) => {
      const amount = await readAndDecrypt(view.amountHandle as `0x${string}`, BUREAU_ADDRESS, account, walletClient, report);
      setDecision((prev) =>
        prev && prev.id === view.id
          ? {
              ...prev,
              amount:
                amount.value === null
                  ? 'no amount recorded'
                  : `${formatMicro(amount.value as bigint)} cUSDT`,
            }
          : prev,
      );
      report.note('Requested amount decrypted for this wallet. It stays sealed for everyone else.');
    });
  }

  async function runDisburse() {
    if (!ctx.account || !ctx.walletClient) return;
    const raw = decisionIdInput.trim();
    if (!/^\d+$/.test(raw)) {
      await disburseOp.run(async () => {
        throw new Error('Enter the decision ID to disburse, as a whole number.');
      });
      return;
    }
    const account = ctx.account;
    const walletClient = ctx.walletClient;
    await disburseOp.run(async (report) => {
      report.stage('Executing the disbursement');
      await writeAndConfirm(
        walletClient,
        account,
        {
          address: BUREAU_ADDRESS,
          abi: bureauAbi,
          functionName: 'executeDisbursement',
          args: [BigInt(raw)],
        },
        report,
      );
      report.note(
        'Disbursement executed. The cUSDT moved as ciphertext; the amount does not appear on chain.',
      );
      const view = await loadDecision(BigInt(raw), report);
      await decryptDecisionFields(view, report);
    });
  }

  return (
    <div className="panel">
      <p className="role-line">
        Lender status for this wallet:{' '}
        <strong>
          {!ctx.account
            ? 'no wallet connected'
            : isLender === null
              ? 'reading from chain…'
              : isLender
                ? 'registered lender'
                : 'not a registered lender'}
        </strong>
        {ctx.account && isLender === false && (
          <> Reporting and credit requests will revert until the bureau registers this address.</>
        )}
      </p>

      <section className="ledger-section" aria-label="Report exposure or repayment">
        <SectionTitle index="01" title="Report to the bureau">
          Your book stays yours. The amount is encrypted in this page and the bureau adds it
          to the borrower&apos;s sealed total across every lender.
        </SectionTitle>
        <div className="segmented" role="group" aria-label="Report kind">
          <button
            type="button"
            className={reportKind === 'exposure' ? 'segment segment-active' : 'segment'}
            aria-pressed={reportKind === 'exposure'}
            onClick={() => setReportKind('exposure')}
          >
            New exposure
          </button>
          <button
            type="button"
            className={reportKind === 'repayment' ? 'segment segment-active' : 'segment'}
            aria-pressed={reportKind === 'repayment'}
            onClick={() => setReportKind('repayment')}
          >
            Repayment received
          </button>
        </div>
        <LedgerField label="Borrower address" hint="The wallet that owes, or owed, this amount.">
          <AddressInput
            value={reportBorrower}
            onChange={setReportBorrower}
            placeholder="0x…"
            disabled={reportOp.running}
            label="Borrower address"
          />
        </LedgerField>
        <LedgerField
          label={reportKind === 'exposure' ? 'Exposure amount' : 'Repayment amount'}
          hint="Encrypted before it leaves this page."
          error={reportError}
        >
          <AmountInput
            value={reportAmount}
            onChange={setReportAmount}
            disabled={reportOp.running}
            label="Report amount in USDT"
          />
        </LedgerField>
        <div className="action-row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={Boolean(blocked) || reportOp.running}
            onClick={runReport}
          >
            {reportOp.running ? 'Sealing…' : reportKind === 'exposure' ? 'Seal and report exposure' : 'Seal and report repayment'}
          </button>
        </div>
        <BlockedNote reason={blocked} />
        <OperationPanel operation={reportOp} />
      </section>

      <section className="ledger-section" aria-label="Request a credit decision">
        <SectionTitle index="02" title="Request a credit decision">
          Ask before you lend. The bureau compares the sealed request against the borrower&apos;s
          sealed remaining limit and answers with a verdict and a band snapshot. You never see
          the debt behind it.
        </SectionTitle>
        <LedgerField label="Borrower address">
          <AddressInput
            value={creditBorrower}
            onChange={setCreditBorrower}
            placeholder="0x…"
            disabled={creditOp.running}
            label="Borrower address for credit request"
          />
        </LedgerField>
        <LedgerField label="Requested amount" hint="Encrypted before it leaves this page. Decisions run in whole 1,000 cUSDT buckets, at most three checks per lender and borrower each hour, spaced one minute apart." error={creditError}>
          <AmountInput
            value={creditAmount}
            onChange={setCreditAmount}
            disabled={creditOp.running}
            label="Requested amount in USDT"
          />
        </LedgerField>
        <div className="action-row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={Boolean(blocked) || creditOp.running}
            onClick={runRequestCredit}
          >
            {creditOp.running ? 'Asking the bureau…' : 'Seal and request decision'}
          </button>
        </div>
        <BlockedNote reason={blocked} />
        <OperationPanel operation={creditOp} />

        {decision && (
          <div className="decision-card" aria-label={`Decision ${decision.id}`}>
            <p className="decision-head">
              Decision <strong>#{decision.id}</strong>
              <span className={decision.executed ? 'stamp stamp-done' : 'stamp'}>
                {decision.executed ? 'Disbursed' : 'Awaiting disbursement'}
              </span>
            </p>
            <SealedRow label="Verdict" handle={decision.approvedHandle} plaintext={decision.approved} />
            <SealedRow label="Band snapshot" handle={decision.bandHandle} plaintext={decision.band} />
            <SealedRow label="Requested amount" handle={decision.amountHandle} plaintext={decision.amount} />
            <p className="decision-meta">
              Lender {shortAddress(decision.lender)} · Borrower {shortAddress(decision.borrower)}
            </p>
            <div className="action-row">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={Boolean(blocked) || decisionOp.running}
                onClick={runDecryptAmount}
              >
                Decrypt requested amount
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="ledger-section" aria-label="Disburse an approved decision">
        <SectionTitle index="03" title="Disburse">
          Funds move from your sealed cUSDT balance to the borrower, executed by the bureau.
          Grant operator rights first, or the transfer cannot run.
        </SectionTitle>
        <OperatorBlock ctx={ctx} purpose="disbursement" />
        <LedgerField label="Decision ID" hint="From the decision card above, or load any past decision.">
          <input
            className="text-input amount"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            aria-label="Decision ID"
            placeholder="0"
            value={decisionIdInput}
            disabled={disburseOp.running || decisionOp.running}
            onChange={(event) => setDecisionIdInput(event.target.value)}
          />
        </LedgerField>
        <div className="action-row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={Boolean(blocked) || disburseOp.running}
            onClick={runDisburse}
          >
            {disburseOp.running ? 'Disbursing…' : 'Execute disbursement'}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={Boolean(blocked) || decisionOp.running}
            onClick={runLoadDecision}
          >
            {decisionOp.running ? 'Reading…' : 'Load decision and decrypt verdict'}
          </button>
        </div>
        <BlockedNote reason={blocked} />
        <OperationPanel operation={disburseOp} slowNote="Waiting on the wallet and the testnet. The transfer itself is ciphertext arithmetic on chain." />
        <OperationPanel operation={decisionOp} />
      </section>

      <TokenBlock ctx={ctx} index="04" />
    </div>
  );
}
