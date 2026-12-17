import { useCallback, useEffect, useState } from 'react';
import { tokenAbi } from '../abi';
import { BUREAU_ADDRESS, TOKEN_ADDRESS } from '../config';
import { writeAndConfirm } from '../lib/actions';
import type { BureauContext } from '../lib/context';
import { publicClient } from '../lib/chain';
import { BlockedNote } from '../components/fields';
import { OperationPanel, useOperation } from '../components/operation';

const OPERATOR_DAYS = 30;

/**
 * The bureau moves cUSDT on your behalf during disbursement and repayment,
 * which the token only allows after you name the bureau as an operator.
 * This block checks that grant and offers the button that sets it.
 */
export function OperatorBlock({ ctx, purpose }: { ctx: BureauContext; purpose: string }) {
  const [isOperator, setIsOperator] = useState<boolean | null>(null);
  const op = useOperation();
  const blocked = ctx.writeBlockedReason;

  const refresh = useCallback(async () => {
    if (!ctx.account || !ctx.configured) {
      setIsOperator(null);
      return;
    }
    try {
      const value = await publicClient.readContract({
        address: TOKEN_ADDRESS,
        abi: tokenAbi,
        functionName: 'isOperator',
        args: [ctx.account, BUREAU_ADDRESS],
      });
      setIsOperator(value);
    } catch {
      setIsOperator(null);
    }
  }, [ctx.account, ctx.configured]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function grant() {
    if (!ctx.account || !ctx.walletClient) return;
    const account = ctx.account;
    const walletClient = ctx.walletClient;
    const until = BigInt(Math.floor(Date.now() / 1000) + OPERATOR_DAYS * 24 * 3600);
    await op.run(async (report) => {
      report.stage('Granting the bureau operator rights on your cUSDT');
      await writeAndConfirm(
        walletClient,
        account,
        { address: TOKEN_ADDRESS, abi: tokenAbi, functionName: 'setOperator', args: [BUREAU_ADDRESS, until] },
        report,
      );
      report.note(
        `The bureau can now move your cUSDT for ${purpose}, for the next ${OPERATOR_DAYS} days. Amounts stay encrypted.`,
      );
      await refresh();
    });
  }

  return (
    <div className="operator-block">
      <p className="operator-status">
        Bureau operator rights on your cUSDT:{' '}
        <strong>
          {isOperator === null ? 'not checked yet' : isOperator ? 'granted' : 'not granted'}
        </strong>
        {isOperator === false && (
          <> The bureau cannot move funds for {purpose} until you grant them.</>
        )}
      </p>
      <div className="action-row">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={Boolean(blocked) || op.running || isOperator === true}
          onClick={grant}
        >
          {op.running
            ? 'Granting…'
            : isOperator === true
              ? 'Operator rights granted'
              : `Grant operator rights (${OPERATOR_DAYS} days)`}
        </button>
        <button type="button" className="btn btn-ghost" disabled={op.running} onClick={() => void refresh()}>
          Recheck
        </button>
      </div>
      <BlockedNote reason={blocked} />
      <OperationPanel operation={op} slowNote="Waiting on the wallet and the testnet. This step does not use the encryption relayer." />
    </div>
  );
}
