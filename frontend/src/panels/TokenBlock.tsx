import { useState } from 'react';
import { tokenAbi } from '../abi';
import { TOKEN_ADDRESS } from '../config';
import { readAndDecrypt, writeAndConfirm } from '../lib/actions';
import type { BureauContext } from '../lib/context';
import { publicClient } from '../lib/chain';
import { formatMicro, parseUsdtToMicro } from '../lib/format';
import { AmountInput, BlockedNote, LedgerField, SealedRow, SectionTitle } from '../components/fields';
import { OperationPanel, useOperation } from '../components/operation';

/**
 * Mock cUSDT faucet and the wallet's own sealed balance. The balance exists
 * on chain only as a ciphertext handle; reading it costs a decryption permit
 * signature the first time.
 */
export function TokenBlock({ ctx, index }: { ctx: BureauContext; index: string }) {
  const [amount, setAmount] = useState('1000');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [balanceHandle, setBalanceHandle] = useState<string | null>(null);
  const [balance, setBalance] = useState<string | null>(null);
  const faucetOp = useOperation();
  const balanceOp = useOperation();
  const blocked = ctx.writeBlockedReason;

  async function runFaucet() {
    if (!ctx.account || !ctx.walletClient) return;
    const parsed = parseUsdtToMicro(amount);
    if (!parsed.ok) {
      setAmountError(parsed.error);
      return;
    }
    setAmountError(null);
    const account = ctx.account;
    const walletClient = ctx.walletClient;
    await faucetOp.run(async (report) => {
      report.stage('Requesting mock cUSDT from the faucet');
      await writeAndConfirm(
        walletClient,
        account,
        { address: TOKEN_ADDRESS, abi: tokenAbi, functionName: 'faucet', args: [parsed.micro] },
        report,
      );
      report.note(
        `${formatMicro(parsed.micro)} cUSDT minted to your wallet as an encrypted balance. The amount is not visible on chain.`,
      );
      setBalance(null);
    });
  }

  async function runBalance() {
    if (!ctx.account || !ctx.walletClient) return;
    const account = ctx.account;
    const walletClient = ctx.walletClient;
    await balanceOp.run(async (report) => {
      report.stage('Reading the sealed balance handle');
      const handle = await publicClient.readContract({
        address: TOKEN_ADDRESS,
        abi: tokenAbi,
        functionName: 'confidentialBalanceOf',
        args: [account],
      });
      setBalanceHandle(handle);
      const result = await readAndDecrypt(handle, TOKEN_ADDRESS, account, walletClient, report);
      if (result.empty || result.value === null) {
        setBalance('0 cUSDT (nothing minted yet)');
        report.note('No balance is recorded for this wallet yet. The faucet above mints mock cUSDT.');
        return;
      }
      setBalance(`${formatMicro(result.value as bigint)} cUSDT`);
      report.note('Decrypted locally for this wallet only. The chain still holds ciphertext.');
    });
  }

  return (
    <section className="ledger-section" aria-label="Mock cUSDT">
      <SectionTitle index={index} title="Mock cUSDT">
        Test funds with encrypted balances. The faucet amount is a plain number in the
        transaction; the resulting balance is sealed.
      </SectionTitle>

      <LedgerField label="Faucet amount" error={amountError}>
        <AmountInput value={amount} onChange={setAmount} disabled={faucetOp.running} label="Faucet amount in USDT" />
      </LedgerField>
      <div className="action-row">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={Boolean(blocked) || faucetOp.running}
          onClick={runFaucet}
        >
          {faucetOp.running ? 'Minting…' : 'Mint from faucet'}
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={Boolean(blocked) || balanceOp.running}
          onClick={runBalance}
        >
          {balanceOp.running ? 'Decrypting…' : 'Decrypt my balance'}
        </button>
      </div>
      <BlockedNote reason={blocked} />
      <SealedRow label="Your cUSDT balance" handle={balanceHandle} plaintext={balance} />
      <OperationPanel operation={faucetOp} slowNote="Waiting on the wallet and the testnet. This step does not use the encryption relayer." />
      <OperationPanel operation={balanceOp} />
    </section>
  );
}
