import { useState } from 'react';
import { Seal } from './Seal';

/**
 * The sealed file cover. The interactive verdict machine replays the exact
 * scenario proven on BSC testnet: a sealed global limit of 60,000, sealed
 * total debt of 55,000 across lenders who cannot see each other, a further
 * 10,000 request declined, then approved after a 20,000 repayment.
 */
export function Hero({ onProof, onLender }: { onProof: () => void; onLender: () => void }) {
  const [request, setRequest] = useState(10000);
  const [repaid, setRepaid] = useState(false);
  const debt = repaid ? 35000 : 55000;
  const approved = debt + request <= 60000;
  const fill = Math.min(100, ((debt + request) / 60000) * 100);

  return (
    <section className="hero" aria-label="SealedBureau">
      <div className="hero-cover">
        <div className="hero-top">
          <span className="hero-file">Credit file · chain 97</span>
          <span className="hero-file hero-file-right">Zama FHE · BSC testnet</span>
        </div>
        <h1 className="hero-title">
          Credit checks
          <br />
          without seeing
          <br />
          <span className="hero-title-sealed">the credit.</span>
        </h1>
        <p className="hero-lede">
          A borrower can look safe to every lender and be stretched across all of them.
          SealedBureau checks one shared limit on ciphertext and returns only a verdict
          and a band. No lender sees another lender&apos;s book.
        </p>
        <div className="hero-actions">
          <button type="button" className="btn btn-seal" onClick={onLender}>
            Run a credit check
          </button>
          <button type="button" className="btn btn-paper" onClick={onProof}>
            Verify 12 receipts live
          </button>
        </div>
        <Seal size={150} className="hero-seal" />
      </div>

      <div className="ticker" aria-hidden="true">
        <div className="ticker-track">
          {[0, 1].map((copy) => (
            <span key={copy} className="ticker-copy">
              19 events · 0 credit amounts · 0 bands · 0 verdicts in public logs · probing
              capped at 3 checks an hour · settlement in official cUSDCMock · false
              attestation slashes the bond ·
            </span>
          ))}
        </div>
      </div>

      <div className="verdict-machine">
        <div className="vm-head">
          <h2>The proven scenario, in your hands</h2>
          <p>
            Real figures from the live proof. The lenders never saw them. Move the request
            and watch the bureau answer from sealed numbers alone.
          </p>
        </div>
        <div className="vm-envelopes" aria-hidden="true">
          <div className="envelope">
            <span>Lender one filed</span>
            <strong>••••••</strong>
            <em>sealed exposure</em>
          </div>
          <div className="envelope">
            <span>Lender two filed</span>
            <strong>••••••</strong>
            <em>sealed exposure</em>
          </div>
          <div className="envelope envelope-bureau">
            <span>Bureau computed</span>
            <strong>••••••</strong>
            <em>sealed total debt</em>
          </div>
        </div>
        <div className="vm-bar" aria-hidden="true">
          <div className="vm-bar-debt" style={{ width: `${(debt / 60000) * 100}%` }} />
          <div
            className={approved ? 'vm-bar-req vm-bar-ok' : 'vm-bar-req vm-bar-over'}
            style={{ width: `${Math.min(100 - (debt / 60000) * 100, (request / 60000) * 100)}%` }}
          />
          <span className="vm-bar-limit">sealed limit 60,000</span>
        </div>
        <div className="vm-controls">
          <label className="vm-slider">
            <span>
              New request <strong>{request.toLocaleString('en-US')} cUSDT</strong>
            </span>
            <input
              type="range"
              min={1000}
              max={30000}
              step={1000}
              value={request}
              onChange={(e) => setRequest(Number(e.target.value))}
              aria-label="New credit request amount"
            />
          </label>
          <button
            type="button"
            className={repaid ? 'btn btn-secondary vm-repay vm-repay-on' : 'btn btn-secondary vm-repay'}
            aria-pressed={repaid}
            onClick={() => setRepaid((v) => !v)}
          >
            {repaid ? '20,000 repaid ✓' : 'Repay 20,000 first'}
          </button>
          <div className="vm-verdict" role="status" aria-live="polite">
            <span key={String(approved) + String(repaid)} className={approved ? 'vm-stamp vm-approved' : 'vm-stamp vm-declined'}>
              {approved ? 'Approved' : 'Declined'}
            </span>
            <p>
              {approved
                ? 'Sealed total plus this request stays inside the sealed limit.'
                : 'Sealed total plus this request crosses the sealed limit. On chain, this exact 10,000 request was declined.'}
            </p>
          </div>
        </div>
        <p className="vm-note">
          Headroom used: {Math.round(fill)}% of the sealed limit. Amounts shown here are the
          published proof figures; on chain every one of them is ciphertext.
        </p>
      </div>
    </section>
  );
}
