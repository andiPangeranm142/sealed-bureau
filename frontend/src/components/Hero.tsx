import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Seal } from './Seal';

/**
 * The sealed file cover. The interactive verdict machine replays the exact
 * scenario proven on BSC testnet: a sealed global limit of 60,000, sealed
 * total debt of 55,000 across lenders who cannot see each other, a further
 * 10,000 request declined, then approved after a 20,000 repayment.
 */

function useCountUp(target: number, duration = 1400) {
  const [value, setValue] = useState(0);
  const ref = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setValue(target);
      return;
    }
    let raf = 0;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries[0].isIntersecting) return;
        io.disconnect();
        const start = performance.now();
        const tick = (now: number) => {
          const p = Math.min(1, (now - start) / duration);
          setValue(Math.round(target * (1 - Math.pow(1 - p, 3))));
          if (p < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [target, duration]);
  return { ref, value };
}

function Stat({ target, suffix, label }: { target: number; suffix?: string; label: string }) {
  const { ref, value } = useCountUp(target);
  return (
    <div className="hero-stat">
      <span className="hero-stat-num" ref={ref}>
        {value.toLocaleString('en-US')}
        {suffix}
      </span>
      <span className="hero-stat-label">{label}</span>
    </div>
  );
}

export function Hero({ onProof, onLender }: { onProof: () => void; onLender: () => void }) {
  const [request, setRequest] = useState(10000);
  const [repaid, setRepaid] = useState(false);
  const debt = repaid ? 35000 : 55000;
  const approved = debt + request <= 60000;
  const fill = Math.min(100, ((debt + request) / 60000) * 100);
  const coverRef = useRef<HTMLDivElement | null>(null);

  // The sealed cover tilts in 3D under a finger or pointer, and the wax
  // seal floats above the paper. Transform only, eased back on leave.
  function onTilt(e: PointerEvent<HTMLDivElement>) {
    const el = coverRef.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--tilt-x', `${(-y * 7).toFixed(2)}deg`);
    el.style.setProperty('--tilt-y', `${(x * 9).toFixed(2)}deg`);
    el.style.setProperty('--seal-x', `${(x * 18).toFixed(1)}px`);
    el.style.setProperty('--seal-y', `${(y * 14).toFixed(1)}px`);
  }
  function onTiltEnd() {
    const el = coverRef.current;
    if (!el) return;
    el.style.setProperty('--tilt-x', '0deg');
    el.style.setProperty('--tilt-y', '0deg');
    el.style.setProperty('--seal-x', '0px');
    el.style.setProperty('--seal-y', '0px');
  }

  return (
    <section className="hero" aria-label="SealedBureau">
      <div className="hero-cover" ref={coverRef} onPointerMove={onTilt} onPointerLeave={onTiltEnd} onPointerUp={onTiltEnd}>
        <div className="hero-light" aria-hidden="true" />
        <div className="hero-top">
          <span className="hero-file">Sealed credit file</span>
          <span className="hero-file hero-file-right">Chain 97 · Zama FHE</span>
        </div>
        <h1 className="hero-title">
          <span className="hero-line hero-line-1">Credit checks</span>
          <span className="hero-line hero-line-2">without seeing</span>
          <span className="hero-line hero-line-3 hero-title-sealed">the credit.</span>
        </h1>
        <p className="hero-lede">
          One shared limit, checked on ciphertext. Lenders get a verdict and a band,
          never another lender&apos;s book.
        </p>
        <div className="hero-stats" aria-label="Proven on chain">
          <Stat target={12} suffix="/12" label="receipts re-read live" />
          <Stat target={60000} label="sealed limit, cUSDT" />
          <Stat target={19} label="events, zero amounts" />
        </div>
        <div className="hero-actions">
          <button type="button" className="btn btn-seal hero-cta" onClick={onLender}>
            Run a credit check
          </button>
          <button type="button" className="hero-proof-link" onClick={onProof}>
            Verify the 12 receipts <span aria-hidden="true">→</span>
          </button>
        </div>
        <span className="hero-seal-wrap" aria-hidden="true">
          <span className="hero-seal-ring" />
          <span className="hero-seal-ring hero-seal-ring-2" />
          <Seal size={150} className="hero-seal" />
        </span>
      </div>

      <div className="verdict-machine">
        <div className="vm-head">
          <h2>The proven scenario</h2>
          <p className="vm-proof-label">Drag the request. On chain, these figures are ciphertext.</p>
        </div>
        <div className="vm-envelopes" aria-hidden="true">
          <div className="envelope">
            <span>Lender one</span>
            <strong>••••••</strong>
          </div>
          <div className="envelope">
            <span>Lender two</span>
            <strong>••••••</strong>
          </div>
          <div className="envelope envelope-bureau">
            <span>Sealed total debt</span>
            <strong>••••••</strong>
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
              aria-valuetext={`${request.toLocaleString('en-US')} cUSDT, ${approved ? 'approved' : 'declined'}`}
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
            <span className="vm-stamp-wrap" key={String(approved) + String(repaid)}>
              <span className={approved ? 'vm-shock vm-shock-ok' : 'vm-shock vm-shock-no'} aria-hidden="true" />
              <span className={approved ? 'vm-stamp vm-approved' : 'vm-stamp vm-declined'}>
                {approved ? 'Approved' : 'Declined'}
              </span>
            </span>
            <p>
              {approved
                ? `A ${request.toLocaleString('en-US')} cUSDT request fits inside the sealed limit.`
                : `A ${request.toLocaleString('en-US')} cUSDT request goes over the sealed limit.`}
            </p>
          </div>
        </div>
        <p className="vm-note">
          Headroom used <strong className="vm-fill-num">{Math.round(fill)}%</strong> of the sealed limit.
        </p>
      </div>
    </section>
  );
}
