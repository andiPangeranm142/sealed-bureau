import { useCallback, useEffect, useState } from 'react';
import { bureauAbi } from '../abi';
import { BUREAU_ADDRESS, RPC_URL, TOKEN_ADDRESS, explorerAddressUrl, explorerTxUrl } from '../config';
import { publicClient } from '../lib/chain';

type Receipt = {
  label: string;
  claim: string;
  hash: `0x${string}`;
  expectedGas: number;
};

const RECEIPTS: Receipt[] = [
  {
    label: 'Cashflow attested',
    claim: 'Signed attestation accepted. Borrower limit decrypted as 60,000, band 1.',
    hash: '0x55c1d8a3c9576d2c401f125b64c0962f3ebbd883485c1d2df326bfc9f6b8c674',
    expectedGas: 914390,
  },
  {
    label: 'First check approved',
    claim: 'Lender one approved for 20,000 and decrypted only the verdict and band.',
    hash: '0x7e8f1ff8e1567a5715eef70e10fd193944b44632b81024d1126fc1d6504ae79b',
    expectedGas: 879914,
  },
  {
    label: 'Rival exposure sealed',
    claim: 'Lender two reported 35,000 as ciphertext. Total debt reached 55,000 of 60,000.',
    hash: '0xc0d05391536ae64791b0aa60630d30375b0e2fab7e958f41be8c30ca6d0c03ce',
    expectedGas: 1260640,
  },
  {
    label: 'Double borrowing declined',
    claim: 'A further 10,000 request was declined on ciphertext. Neither lender saw the other exposure.',
    hash: '0x74988f77896f32cd864d9157bf21feba56d2e61b59787a73a258dbdefef80061',
    expectedGas: 862814,
  },
  {
    label: 'Repayment reduced sealed debt',
    claim: '20,000 repaid. Total debt decrypted 55,000 before and 35,000 after.',
    hash: '0xc3203c6a2f920567859035947bbcad2d3019f6edd0d7da2beac3b200171d1e1e',
    expectedGas: 1412724,
  },
  {
    label: 'Same request approved after repayment',
    claim: 'Headroom restored on ciphertext, so the declined 10,000 request then approved.',
    hash: '0xa557364e2fbebd4beaf2c5caecb3afb192ca82c89f400ef22696378441d5add8',
    expectedGas: 845871,
  },
  {
    label: 'Official token wrapped',
    claim: 'Lender wrapped 100,000 USDCMock into the official Zama ERC-7984 cUSDCMock wrapper on chain 97.',
    hash: '0x7c4db4881591f84edcc4c6e9b9c60235fde3e6e5a89a3016b39fa0e2e2eefb8c',
    expectedGas: 374973,
  },
  {
    label: 'Disbursement in official cUSDCMock',
    claim: 'A parallel bureau settling in the official token disbursed 20,000. Borrower official balance decrypted as 20,000.',
    hash: '0xeca80668f8b044b038525ce4070c79417ca78ff1b49d557e1706d55a291b3d69',
    expectedGas: 1269382,
  },
  {
    label: 'Repayment in official cUSDCMock',
    claim: '5,000 repaid in the official token. Total debt and borrower official balance both decrypted as 15,000.',
    hash: '0x33728fa07be875013cf1557b53fc8d5e0d089bfd396cb0751f0a79808345643e',
    expectedGas: 1481345,
  },
  {
    label: 'Attestor bond locked',
    claim: 'The attestor locked a 0.01 tBNB bond before its attestation counted. Unbonded attestations revert.',
    hash: '0x7ee04dbfa66897367edc42ec95f3b52fc72ac945e68d08042cdf1ca1891f60d2',
    expectedGas: 45465,
  },
  {
    label: 'Settlement bound exposure',
    claim: 'Disbursement of 20,000 in official cUSDCMock recorded exposure from the transfer itself, not a voluntary lender report. Total debt decrypted as 20,000.',
    hash: '0xb987b7e6fad60d37f28454b505f488fa05a1f23198eef99947aba4da62307d80',
    expectedGas: 1221756,
  },
  {
    label: 'False attestation slashed',
    claim: 'A challenged attestation resolved as fraud proven. The attestor bond went to zero and the attestor was deregistered on chain.',
    hash: '0xf2adb6ccd7bda7214a521676e0c7bb41af00ae56015d9f2b09740b7446dc176f',
    expectedGas: 88787,
  },
];

type CheckState =
  | { status: 'idle' }
  | { status: 'running' }
  | {
      status: 'done';
      checkedAt: string;
      blockNumber: string;
      bureauCodeBytes: number;
      tokenCodeBytes: number;
      officialTokenCodeBytes: number;
      decisionCount: string;
      rows: Array<Receipt & { ok: boolean; gasUsed: number | null; block: string | null; logs: number | null }>;
    }
  | { status: 'failed'; message: string };

const SDK_SNIPPET = `import { createPublicClient, http } from 'viem';
import { bscTestnet } from 'viem/chains';

const bureau = '0x63dca947f287075f7c49453d953cfca205600337';
const client = createPublicClient({ chain: bscTestnet, transport: http() });

// Public facts need no wallet and reveal no amount.
const decisionCount = await client.readContract({
  address: bureau,
  abi: bureauAbi,
  functionName: 'decisionCount',
});

// A lender then encrypts the proposed amount with the Zama SDK,
// calls requestCredit(borrower, encryptedAmount, inputProof),
// and decrypts only its own approved flag and band snapshot.`;

export function ProofPanel() {
  const [state, setState] = useState<CheckState>({ status: 'idle' });
  const [copied, setCopied] = useState(false);

  const verify = useCallback(async () => {
    setState({ status: 'running' });
    try {
      const [blockNumber, bureauCode, tokenCode, officialTokenCode, decisionCount, receipts] = await Promise.all([
        publicClient.getBlockNumber(),
        publicClient.getCode({ address: BUREAU_ADDRESS }),
        publicClient.getCode({ address: TOKEN_ADDRESS }),
        publicClient.getCode({ address: '0xbD875FBC6048461f703691793049Da082CeF9e78' }),
        publicClient.readContract({
          address: BUREAU_ADDRESS,
          abi: bureauAbi,
          functionName: 'decisionCount',
        }),
        Promise.all(
          RECEIPTS.map(async (receipt) => {
            const found = await publicClient.getTransactionReceipt({ hash: receipt.hash });
            const gasUsed = Number(found.gasUsed);
            return {
              ...receipt,
              ok: found.status === 'success' && gasUsed === receipt.expectedGas,
              gasUsed,
              block: found.blockNumber.toString(),
              logs: found.logs.length,
            };
          }),
        ),
      ]);
      setState({
        status: 'done',
        checkedAt: new Date().toLocaleString(),
        blockNumber: blockNumber.toString(),
        bureauCodeBytes: bureauCode ? (bureauCode.length - 2) / 2 : 0,
        tokenCodeBytes: tokenCode ? (tokenCode.length - 2) / 2 : 0,
        officialTokenCodeBytes: officialTokenCode ? (officialTokenCode.length - 2) / 2 : 0,
        decisionCount: decisionCount.toString(),
        rows: receipts,
      });
    } catch (error) {
      setState({
        status: 'failed',
        message: error instanceof Error ? error.message : 'The public RPC did not answer.',
      });
    }
  }, []);

  useEffect(() => {
    void verify();
  }, [verify]);

  async function copySnippet() {
    try {
      await navigator.clipboard.writeText(SDK_SNIPPET);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const passed = state.status === 'done' ? state.rows.filter((row) => row.ok).length : 0;

  return (
    <div className="panel proof-panel">
      <p className="role-line">
        <strong>Judge proof room.</strong> No wallet, no trust in this page. Every row below is
        read live from BNB Chain testnet RPC and matched against the recorded gas. Amounts stay
        sealed. The receipts prove the flow ran.
      </p>

      <section className="ledger-section" aria-label="Live proof verification">
        <div className="section-head">
          <span className="section-index">01</span>
          <div>
            <h3>Verify the double borrowing shield live</h3>
            <p>
              One click re-reads twelve receipts, both contract code objects, and the public decision
              count from {RPC_URL}. A row passes only when the receipt succeeded and its gas
              matches the deployment record exactly.
            </p>
          </div>
        </div>

        <div className="action-row">
          <button type="button" className="btn btn-primary" onClick={verify} disabled={state.status === 'running'}>
            {state.status === 'running' ? 'Reading chain 97...' : 'Verify again from RPC'}
          </button>
          <a className="btn btn-ghost proof-link" href={explorerAddressUrl(BUREAU_ADDRESS)} target="_blank" rel="noreferrer">
            Open bureau on explorer
          </a>
        </div>

        {state.status === 'running' && (
          <p className="proof-status" role="status">Reading receipts and contract code from chain 97.</p>
        )}
        {state.status === 'failed' && (
          <p className="wallet-error" role="alert">
            Live verification could not complete: {state.message}. The recorded hashes below stay
            available on the explorer.
          </p>
        )}
        {state.status === 'done' && (
          <>
            <div className="proof-summary" role="status">
              <strong>{passed} of {state.rows.length} receipts matched.</strong>
              <span>Block {state.blockNumber}</span>
              <span>{state.decisionCount} decisions recorded</span>
              <span>Bureau code {state.bureauCodeBytes.toLocaleString()} bytes</span>
              <span>Token code {state.tokenCodeBytes.toLocaleString()} bytes</span>
              <span>Checked {state.checkedAt}</span>
            </div>
            <ol className="proof-list">
              {state.rows.map((row, index) => (
                <li key={row.hash} className="proof-row">
                  <span className={row.ok ? 'proof-mark proof-pass' : 'proof-mark proof-fail'} aria-label={row.ok ? 'passed' : 'failed'}>
                    {row.ok ? 'PASS' : 'CHECK'}
                  </span>
                  <div>
                    <h4>{index + 1}. {row.label}</h4>
                    <p>{row.claim}</p>
                    <p className="proof-meta mono">
                      block {row.block} · gas {row.gasUsed?.toLocaleString()} · {row.logs} logs ·{' '}
                      <a href={explorerTxUrl(row.hash)} target="_blank" rel="noreferrer">
                        {row.hash.slice(0, 10)}...{row.hash.slice(-8)}
                      </a>
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>

      <section className="ledger-section" aria-label="Confidentiality boundary">
        <div className="section-head">
          <span className="section-index">02</span>
          <div>
            <h3>Who can decrypt what</h3>
            <p>The boundary is narrow because grants persist per handle. This is the product, stated plainly.</p>
          </div>
        </div>
        <div className="proof-table-wrap">
          <table className="proof-table">
            <thead>
              <tr><th>Value</th><th>Borrower</th><th>Requesting lender</th><th>Rival lender</th><th>Auditor</th></tr>
            </thead>
            <tbody>
              <tr><td>Cashflow</td><td>No</td><td>No</td><td>No</td><td>No</td></tr>
              <tr><td>Total debt and limit</td><td>Own file</td><td>No</td><td>No</td><td>No</td></tr>
              <tr><td>Exposure</td><td>No split</td><td>Own only</td><td>No</td><td>No</td></tr>
              <tr><td>Verdict and band</td><td>No</td><td>Own check</td><td>No</td><td>Derived band</td></tr>
              <tr><td>Approved amount</td><td>No</td><td>No grant</td><td>No</td><td>No</td></tr>
            </tbody>
          </table>
        </div>
        <p className="proof-note">
          Measured cost: one credit check is about 2.71 million HCU. The anti probing bucket
          division costs 715,000 HCU on purpose, so fine amount changes cannot move a verdict.
          No contract event carries a credit amount, a band, or a credit verdict. Addresses,
          timing, public bond amounts, dispute outcomes, and check frequency remain public.
          This protects credit figures, not footsteps.
        </p>
      </section>

      <section className="ledger-section" aria-label="Adversary view">
        <div className="section-head">
          <span className="section-index">03</span>
          <div>
            <h3>Adversary view, measured</h3>
            <p>
              What a rival lender or a chain watcher actually learns, counted instead of asserted.
              The bureau contract defines 19 events. Zero of them carry a credit amount, a band,
              or a credit verdict. Event fields are addresses, ids, public bond amounts, and
              dispute outcomes, so the public record shows who acted and when, never how much
              credit moved.
            </p>
          </div>
        </div>
        <div className="proof-table-wrap">
          <table className="proof-table">
            <thead>
              <tr><th>Attack</th><th>What it can learn</th><th>Cost imposed on chain</th></tr>
            </thead>
            <tbody>
              <tr><td>Read every event</td><td>Relationships and timing only</td><td>Free, and useless for amounts</td></tr>
              <tr><td>Probe with varied amounts</td><td>Nothing finer than a 1,000 cUSDT bucket</td><td>3 checks per lender and borrower each hour, 1 minute apart</td></tr>
              <tr><td>Binary search the headroom</td><td>One coarse bucket boundary</td><td>About 6 checks for a 60,000 limit, so at least 2 hours, fully attributable</td></tr>
              <tr><td>Decrypt a rival figure</td><td>Denied by the ACL grant table above</td><td>No grant exists to abuse</td></tr>
            </tbody>
          </table>
        </div>
        <p className="proof-note">
          Probing is not impossible and this page does not claim it is. A patient lender can
          learn coarse headroom over hours. The gate makes that slow, coarse, and attributable
          to a registered lender identity, which is the honest boundary of the design.
          {state.status === 'done' && (
            <> Official settlement, checked live: the official Zama ERC-7984 cUSDCMock on
            chain 97 carries {state.officialTokenCodeBytes.toLocaleString()} bytes of code at
            0xbD875FBC6048461f703691793049Da082CeF9e78. A parallel bureau at
            0x34b527b6070eaf5b2f153e216b0e9188cc2c90da settles in that token: wrap, disbursement,
            and repayment receipts are rows 7 to 9 above, with decrypted balances matching.
            Bonded governance runs on a parallel bureau at
            0x68c09f92cc54627ad1209ab54d28035fda292032: attestor and lender bonds, settlement
            bound exposure, and a slashed false attestation are rows 10 to 12 above. The arbiter
            of record resolves disputes in this deployment, so fraud judgment stays a governed
            decision while the economic cost is enforced by the contract.
            The recorded demo bureau keeps its local mock so its six receipts stay untouched.</>
          )}
        </p>
      </section>

      <section className="ledger-section" aria-label="Lender integration">
        <div className="section-head">
          <span className="section-index">04</span>
          <div>
            <h3>Lender integration in minutes</h3>
            <p>
              Winners in this ecosystem meet builders inside familiar workflows. SealedBureau
              exposes the same boundary to any lender backend: read public facts freely, encrypt
              the request, receive only a verdict and a band.
            </p>
          </div>
        </div>
        <pre className="proof-code"><code>{SDK_SNIPPET}</code></pre>
        <div className="action-row">
          <button type="button" className="btn btn-secondary" onClick={copySnippet}>
            {copied ? 'Copied' : 'Copy lender starter'}
          </button>
          <a className="btn btn-ghost proof-link" href="https://github.com/andiPangeranm142/sealed-bureau" target="_blank" rel="noreferrer">
            Read the code
          </a>
        </div>
        <p className="proof-note">
          Mainnet readiness, without theatre: point settlement at a production confidential token through the same
          ERC-7984 interface proven here, govern attestor admission beyond one registered attestor, monitor
          probing beyond the onchain gate, remove the Sepolia key verification dependency when
          BNB Chain support lands, and complete an independent security review before real funds.
        </p>
      </section>
    </div>
  );
}
