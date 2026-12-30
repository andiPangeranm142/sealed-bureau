import { useState } from 'react';
import { Seal } from './Seal';

export type WalkRole = 'proof' | 'lender' | 'borrower' | 'auditor' | 'attestor';

const STOPS: Array<{
  id: WalkRole | 'entrance';
  door: string;
  title: string;
  line: string;
  cta?: string;
}> = [
  {
    id: 'entrance',
    door: 'The Sealed Archive',
    title: 'Walk into the bureau.',
    line: 'Five rooms. Every figure inside stays ciphertext.',
  },
  {
    id: 'proof',
    door: 'Door I · Proof Room',
    title: 'Twelve receipts, re-read live.',
    line: 'Status and gas checked against RPC. No wallet needed.',
    cta: 'Enter the Proof Room',
  },
  {
    id: 'lender',
    door: 'Door II · Lender',
    title: 'Ask. Get a verdict. See nothing else.',
    line: 'Proven: 55,000 of a 60,000 limit across two lenders; a further 10,000 declined.',
    cta: 'Act as lender',
  },
  {
    id: 'borrower',
    door: 'Door III · Borrower',
    title: 'Your file. Your key.',
    line: 'After a 20,000 repayment, the declined request was approved on chain.',
    cta: 'Act as borrower',
  },
  {
    id: 'auditor',
    door: 'Door IV · Auditor',
    title: 'Health without figures.',
    line: 'Derived band and health only. 19 events, none carries an amount, band or verdict.',
    cta: 'Act as auditor',
  },
  {
    id: 'attestor',
    door: 'Door V · Attestor',
    title: 'Sign it sealed. Bond it real.',
    line: 'A false attestation was slashed to zero and deregistered on chain.',
    cta: 'Act as attestor',
  },
];

const ENVELOPES = ['••••••', '••••••', '••••••', '••••••', '••••••', '••••••', '••••••', '••••••'];

/**
 * The archive is a doorway, not a scroll: one stage, six rooms,
 * doors swing open as the room changes, each room enters its view.
 */
export function VaultWalk({ onEnter }: { onEnter: (role: WalkRole) => void }) {
  const [active, setActive] = useState(0);
  const stop = STOPS[active];
  const go = (i: number) => setActive(Math.min(STOPS.length - 1, Math.max(0, i)));

  return (
    <section className="vault-walk" aria-label="The sealed archive, room by room">
      <div className="vault-stage">
        <div className="vault-room" aria-hidden="true">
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
          <div className="vault-doorway" key={stop.id}>
            <div className="vault-glow" />
            <div className="vault-door vault-door-left vault-door-open-l">
              <span className="vault-door-panel" />
              <span className="vault-door-panel" />
            </div>
            <div className="vault-door vault-door-right vault-door-open-r">
              <span className="vault-door-panel" />
              <span className="vault-door-panel" />
            </div>
            <div className="vault-seal-wrap vault-seal-fade">
              <Seal size={92} />
            </div>
          </div>
        </div>

        <div className="vault-caption" key={stop.id}>
          <p className="vault-door-label">{stop.door}</p>
          <h2>{stop.title}</h2>
          <p className="vault-line">{stop.line}</p>
          {stop.cta && stop.id !== 'entrance' ? (
            <button type="button" className="btn btn-seal vault-cta" onClick={() => onEnter(stop.id as WalkRole)}>
              {stop.cta}
            </button>
          ) : (
            <button type="button" className="btn btn-seal vault-cta" onClick={() => go(1)}>
              Open the first door
            </button>
          )}
        </div>

        <div className="vault-controls">
          <button
            type="button"
            className="vault-arrow"
            aria-label="Previous room"
            disabled={active === 0}
            onClick={() => go(active - 1)}
          >
            ←
          </button>
          <ol className="vault-progress" aria-label="Archive rooms">
            {STOPS.map((s, i) => (
              <li key={s.id}>
                <button
                  type="button"
                  className={i === active ? 'vault-dot vault-dot-active' : 'vault-dot'}
                  aria-label={s.door}
                  aria-current={i === active ? 'true' : undefined}
                  onClick={() => go(i)}
                />
              </li>
            ))}
          </ol>
          <button
            type="button"
            className="vault-arrow"
            aria-label="Next room"
            disabled={active === STOPS.length - 1}
            onClick={() => go(active + 1)}
          >
            →
          </button>
        </div>
        <p className="vault-room-count" aria-hidden="true">{active + 1} / {STOPS.length}</p>
      </div>
    </section>
  );
}
