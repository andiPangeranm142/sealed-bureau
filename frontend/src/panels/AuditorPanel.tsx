import { useState } from 'react';
import { bureauAbi } from '../abi';
import { BUREAU_ADDRESS } from '../config';
import { readAndDecrypt, writeAndConfirm } from '../lib/actions';
import type { BureauContext } from '../lib/context';
import { publicClient } from '../lib/chain';
import { bandLabel, parseAddressInput, shortAddress } from '../lib/format';
import {
  AddressInput,
  BlockedNote,
  LedgerField,
  SealedRow,
  SectionTitle,
} from '../components/fields';
import { OperationPanel, useOperation } from '../components/operation';

interface SealedField {
  handle: string | null;
  plaintext: string | null;
}

const EMPTY_FIELD: SealedField = { handle: null, plaintext: null };

/**
 * The auditor sees derived handles only: a band and a health check that the
 * borrower explicitly granted. Refreshing re-derives those handles from the
 * current sealed record so the view is never stale.
 */
export function AuditorPanel({ ctx }: { ctx: BureauContext }) {
  const blocked = ctx.writeBlockedReason;
  const [borrower, setBorrower] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [band, setBand] = useState<SealedField>(EMPTY_FIELD);
  const [health, setHealth] = useState<SealedField>(EMPTY_FIELD);
  const refreshOp = useOperation();
  const readOp = useOperation();

  function validatedBorrower() {
    const parsed = parseAddressInput(borrower);
    if (!parsed) {
      setError('Enter the borrower wallet address, starting with 0x.');
      return null;
    }
    setError(null);
    return parsed;
  }

  async function runRefresh() {
    if (!ctx.account || !ctx.walletClient) return;
    const borrowerAddress = validatedBorrower();
    if (!borrowerAddress) return;
    const account = ctx.account;
    const walletClient = ctx.walletClient;
    await refreshOp.run(async (report) => {
      report.stage('Refreshing the auditor view on chain');
      await writeAndConfirm(
        walletClient,
        account,
        {
          address: BUREAU_ADDRESS,
          abi: bureauAbi,
          functionName: 'refreshAuditorView',
          args: [borrowerAddress],
        },
        report,
      );
      report.note(
        `Auditor view for ${shortAddress(borrowerAddress)} refreshed.`,
      );
      setBand(EMPTY_FIELD);
      setHealth(EMPTY_FIELD);
    });
  }

  async function runRead() {
    if (!ctx.account || !ctx.walletClient) return;
    const borrowerAddress = validatedBorrower();
    if (!borrowerAddress) return;
    const account = ctx.account;
    const walletClient = ctx.walletClient;
    await readOp.run(async (report) => {
      report.stage('Reading the derived auditor handles');
      const [bandHandle, healthHandle] = await Promise.all([
        publicClient.readContract({
          address: BUREAU_ADDRESS,
          abi: bureauAbi,
          functionName: 'getAuditorBand',
          args: [borrowerAddress, account],
        }),
        publicClient.readContract({
          address: BUREAU_ADDRESS,
          abi: bureauAbi,
          functionName: 'getAuditorHealth',
          args: [borrowerAddress, account],
        }),
      ]);
      setBand({ handle: bandHandle, plaintext: null });
      setHealth({ handle: healthHandle, plaintext: null });

      report.stage('Decrypting the band');
      const bandResult = await readAndDecrypt(bandHandle, BUREAU_ADDRESS, account, walletClient, report);
      setBand({
        handle: bandHandle,
        plaintext:
          bandResult.value === null ? 'nothing recorded yet' : bandLabel(bandResult.value as bigint),
      });

      report.stage('Decrypting the health check');
      const healthResult = await readAndDecrypt(healthHandle, BUREAU_ADDRESS, account, walletClient, report);
      setHealth({
        handle: healthHandle,
        plaintext:
          healthResult.value === null ? 'nothing recorded yet' : healthResult.value ? 'Within limit' : 'Over limit',
      });

      report.note('Band and health only.');
    });
  }

  return (
    <div className="panel">
      <p className="role-line">
        Borrower grant required. Without it, decryption is refused.
      </p>
      <BlockedNote reason={blocked} />

      <section className="ledger-section" aria-label="Auditor view">
        <SectionTitle index="01" title="Inspect a borrower">Refresh, then decrypt.</SectionTitle>
        <LedgerField label="Borrower address" error={error}>
          <AddressInput
            value={borrower}
            onChange={setBorrower}
            placeholder="0x…"
            disabled={refreshOp.running || readOp.running}
            label="Borrower address"
          />
        </LedgerField>
        <div className="action-row">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={Boolean(blocked) || refreshOp.running}
            onClick={runRefresh}
          >
            {refreshOp.running ? 'Refreshing…' : 'Refresh auditor view'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={Boolean(blocked) || readOp.running}
            onClick={runRead}
          >
            {readOp.running ? 'Decrypting…' : 'Decrypt band and health'}
          </button>
        </div>
        <SealedRow label="Risk band (derived)" handle={band.handle} plaintext={band.plaintext} />
        <SealedRow label="Health check (derived)" handle={health.handle} plaintext={health.plaintext} />
        <OperationPanel operation={refreshOp} slowNote="Waiting on the wallet and the testnet." />
        <OperationPanel operation={readOp} />
      </section>

    </div>
  );
}
