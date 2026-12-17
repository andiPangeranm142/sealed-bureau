import { useState } from 'react';
import { encodePacked, keccak256 } from 'viem';
import { bureauAbi } from '../abi';
import { BUREAU_ADDRESS, CHAIN_ID } from '../config';
import { writeAndConfirm } from '../lib/actions';
import type { BureauContext } from '../lib/context';
import { encryptAmount } from '../lib/fhe';
import { parseAddressInput, parseUsdtToMicro, shortAddress } from '../lib/format';
import {
  AddressInput,
  AmountInput,
  BlockedNote,
  LedgerField,
  SectionTitle,
} from '../components/fields';
import { OperationPanel, useOperation } from '../components/operation';

/**
 * Cashflow attestation: a registered attestor seals a borrower's monthly
 * cashflow, signs a digest binding the ciphertext to this bureau, this chain
 * and a fresh nonce, and files it. The bureau folds the sealed cashflow into
 * the borrower's limit without ever reading it.
 */
export function AttestorPanel({ ctx }: { ctx: BureauContext }) {
  const blocked = ctx.writeBlockedReason;
  const isAttestor = ctx.roles?.isAttestor ?? null;
  const [borrower, setBorrower] = useState('');
  const [cashflow, setCashflow] = useState('');
  const [error, setError] = useState<string | null>(null);
  const op = useOperation();

  async function runAttest() {
    if (!ctx.account || !ctx.walletClient) return;
    const borrowerAddress = parseAddressInput(borrower);
    if (!borrowerAddress) {
      setError('Enter the borrower wallet address, starting with 0x.');
      return;
    }
    const parsed = parseUsdtToMicro(cashflow);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setError(null);
    const account = ctx.account;
    const walletClient = ctx.walletClient;

    await op.run(async (report) => {
      report.stage('Encrypting the monthly cashflow');
      const encrypted = await encryptAmount(parsed.micro, BUREAU_ADDRESS, account);

      const issuedAt = BigInt(Math.floor(Date.now() / 1000));
      const nonceBytes = new Uint8Array(8);
      crypto.getRandomValues(nonceBytes);
      const nonce = nonceBytes.reduce((acc, byte) => (acc << 8n) + BigInt(byte), 0n);

      const digest = keccak256(
        encodePacked(
          ['string', 'address', 'uint256', 'address', 'bytes32', 'uint64', 'uint64'],
          [
            'SealedBureauCashflow',
            BUREAU_ADDRESS,
            BigInt(CHAIN_ID),
            borrowerAddress,
            encrypted.handle,
            issuedAt,
            nonce,
          ],
        ),
      );

      report.stage('Waiting for the wallet to sign the attestation digest');
      const signature = await walletClient.signMessage({
        account,
        message: { raw: digest },
      });

      report.stage('Filing the signed attestation with the bureau');
      await writeAndConfirm(
        walletClient,
        account,
        {
          address: BUREAU_ADDRESS,
          abi: bureauAbi,
          functionName: 'submitCashflowAttestation',
          args: [borrowerAddress, encrypted.handle, encrypted.inputProof, issuedAt, nonce, signature],
        },
        report,
      );
      report.note(
        `Cashflow attestation for ${shortAddress(borrowerAddress)} filed. The figure itself never appeared in plaintext, in this page's traffic or on chain.`,
      );
    });
  }

  return (
    <div className="panel">
      <p className="role-line">
        Attestor status for this wallet:{' '}
        <strong>
          {!ctx.account
            ? 'no wallet connected'
            : isAttestor === null
              ? 'reading from chain…'
              : isAttestor
                ? 'registered attestor'
                : 'not a registered attestor'}
        </strong>
        {ctx.account && isAttestor === false && (
          <> Attestations from this address will revert until the bureau registers it.</>
        )}
      </p>

      <section className="ledger-section" aria-label="File a cashflow attestation">
        <SectionTitle index="01" title="Attest monthly cashflow">
          The cashflow is encrypted in this page, bound to the borrower and this bureau by your
          signature, and filed as ciphertext. The bureau can size a limit from it without
          reading it, and the borrower cannot inflate it after the fact.
        </SectionTitle>
        <LedgerField label="Borrower address">
          <AddressInput
            value={borrower}
            onChange={setBorrower}
            placeholder="0x…"
            disabled={op.running}
            label="Borrower address"
          />
        </LedgerField>
        <LedgerField
          label="Monthly cashflow"
          hint="Encrypted before signing. The signature covers the ciphertext, not the figure."
          error={error}
        >
          <AmountInput
            value={cashflow}
            onChange={setCashflow}
            disabled={op.running}
            label="Monthly cashflow in USDT"
          />
        </LedgerField>
        <div className="action-row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={Boolean(blocked) || op.running}
            onClick={runAttest}
          >
            {op.running ? 'Sealing and signing…' : 'Seal, sign and file attestation'}
          </button>
        </div>
        <BlockedNote reason={blocked} />
        <OperationPanel operation={op} />
      </section>
    </div>
  );
}
