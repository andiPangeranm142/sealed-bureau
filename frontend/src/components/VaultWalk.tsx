import { useEffect, useRef, useState } from 'react';
import { Seal } from './Seal';

export type WalkRole = 'proof' | 'lender' | 'borrower' | 'auditor' | 'attestor';

const STOPS: Array<{
  id: WalkRole | 'entrance';
  door: string;
  title: string;
  line: string;
  fact: string;
  cta?: string;
}> = [
  {
    id: 'entrance',
    door: 'The Sealed Archive',
    title: 'Walk into the bureau.',
    line: 'Every credit file in this room is an envelope nobody can open. Scroll, and the doors open one role at a time.',
    fact: 'Cashflow, limit, exposure and total debt stay ciphertext from filing to verdict.',
  },
  {
    id: 'proof',
    door: 'Door I · Proof Room',
    title: 'Twelve receipts, re-read live.',
    line: 'No wallet, no trust in screenshots. This room re-reads twelve BSC testnet receipts from RPC and stamps each one only when status and gas match.',
    fact: 'Settlement in Zama official cUSDCMock and a bond slashed to zero are among the twelve.',
    cta: 'Enter the Proof Room',
  },
  {
    id: 'lender',
    door: 'Door II · Lender',
    title: 'Ask. Get a verdict. See nothing else.',
    line: 'A lender requests a check and receives only the decision and the risk band. The borrower total across rival lenders never leaves the ciphertext.',
    fact: 'Proven: 55,000 of a 60,000 limit sealed across two lenders, a further 10,000 declined.',
    cta: 'Act as lender',
  },
  {
    id: 'borrower',
    door: 'Door III · Borrower',
    title: 'Your file. Your key.',
    line: 'The borrower opens their own record with a signed decryption permit, reads the sealed totals, and repays. Nobody else holds that key.',
    fact: 'After a 20,000 repayment, the same declined request was approved on chain.',
    cta: 'Act as borrower',
  },
  {
    id: 'auditor',
    door: 'Door IV · Auditor',
    title: 'Health without figures.',
    line: 'An auditor sees the derived band and health of a file, never the cashflow behind it. Oversight without exposure.',
    fact: 'Nineteen contract events exist. None carries a credit amount, a band, or a verdict.',
    cta: 'Act as auditor',
  },
  {
    id: 'attestor',
    door: 'Door V · Attestor',
    title: 'Sign it sealed. Bond it real.',
    line: 'Attestors sign cashflow into a borrower file under a slashable bond. A false attestation was challenged, slashed to zero, and deregistered on chain.',
    fact: 'Exposure is recorded from the settlement transfer itself, not from a lender report.',
    cta: 'Act as attestor',
  },
];

const ENVELOPES = ['••••••', '••••••', '••••••', '••••••', '••••••', '••••••', '••••••', '••••••'];

export function VaultWalk({ onEnter }: { onEnter: (role: WalkRole) => void }) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [progress, setProgress] = useState(0);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onMq = () => setReduced(mq.matches);
    mq.addEventListener?.('change', onMq);
    return () => mq.removeEventListener?.('change', onMq);
  }, []);

  useEffect(() => {
    if (reduced) return;
    let raf = 0;
    const update = () => {
      const el = sectionRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const total = el.offsetHeight - window.innerHeight;
      const p = total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 0;
      setProgress(p);
    };
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [reduced]);

  const activeFloat = progress * (STOPS.length - 1);
  const active = Math.round(activeFloat);
  const local = activeFloat - Math.floor(activeFloat);
  const doorOpen = reduced
    ? 1
    : activeFloat < 0.5
      ? Math.min(1, Math.max(0, (activeFloat - 0.08) / 0.4))
      : Math.min(1, 0.72 + local * 0.28);
  const walkScale = reduced ? 1 : 1 + progress * 0.35;

  if (reduced) {
    return (
      <section className="vault-walk vault-walk-static" aria-label="The sealed archive, room by room">
        {STOPS.map((stop) => (
          <article key={stop.id} className="vault-stop-static">
            <p className="vault-door-label">{stop.door}</p>
            <h2>{stop.title}</h2>
            <p>{stop.line}</p>
            <p className="vault-fact">{stop.fact}</p>
            {stop.cta && stop.id !== 'entrance' && (
              <button type="button" className="btn btn-seal" onClick={() => onEnter(stop.id as WalkRole)}>
                {stop.cta}
              </button>
            )}
          </article>
        ))}
      </section>
    );
  }

  const stop = STOPS[active];

  return (
    <section
      ref={sectionRef}
      className="vault-walk"
      aria-label="Walk through the sealed archive"
      style={{ height: `${STOPS.length * 115}vh` }}
    >
      <div className="vault-stage">
        <div className="vault-room" style={{ transform: `scale(${walkScale})` }} aria-hidden="true">
          <div className="vault-wall vault-wall-left">
            {ENVELOPES.map((e, i) => (
              <span key={i} className="vault-envelope">{e}</span>
            ))}
          </div>
          <div className="vault-wall vault-wall-right">
            {ENVELOPES.map((e, i) => (
              <span key={i} className="vault-envelope">{e}</span>
            ))}
          </div>
          <div className="vault-ceiling" />
          <div className="vault-floor" />
          <div className="vault-doorway">
            <div className="vault-glow" style={{ opacity: 0.25 + doorOpen * 0.75 }} />
            <div
              className="vault-door vault-door-left"
              style={{ transform: `rotateY(${-doorOpen * 72}deg)` }}
            >
              <span className="vault-door-panel" />
              <span className="vault-door-panel" />
            </div>
            <div
              className="vault-door vault-door-right"
              style={{ transform: `rotateY(${doorOpen * 72}deg)` }}
            >
              <span className="vault-door-panel" />
              <span className="vault-door-panel" />
            </div>
            <div className="vault-seal-wrap" style={{ opacity: 1 - doorOpen, transform: `translate(-50%,-50%) rotate(-8deg) scale(${1 - doorOpen * 0.35})` }}>
              <Seal size={92} />
            </div>
          </div>
        </div>

        <div className="vault-caption" key={stop.id}>
          <p className="vault-door-label">{stop.door}</p>
          <h2>{stop.title}</h2>
          <p className="vault-line">{stop.line}</p>
          <p className="vault-fact">{stop.fact}</p>
          {stop.cta && stop.id !== 'entrance' ? (
            <button type="button" className="btn btn-seal vault-cta" onClick={() => onEnter(stop.id as WalkRole)}>
              {stop.cta}
            </button>
          ) : (
            <p className="vault-scroll-hint">Scroll to walk in ↓</p>
          )}
        </div>

        <ol className="vault-progress" aria-label="Archive stops">
          {STOPS.map((s, i) => (
            <li key={s.id} className={i === active ? 'vault-dot vault-dot-active' : 'vault-dot'}>
              <span className="sr-only">{s.door}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
