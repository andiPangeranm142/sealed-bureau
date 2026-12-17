import { useId, type ReactNode } from 'react';
import { shortHandle } from '../lib/format';

/** One ruled ledger row: label and hint on the left, control on the right. */
export function LedgerField({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: ReactNode;
}) {
  return (
    <div className="ledger-field">
      <div className="ledger-field-text">
        <span className="ledger-field-label">{label}</span>
        {hint && <span className="ledger-field-hint">{hint}</span>}
        {error && (
          <span className="ledger-field-error" role="alert">
            {error}
          </span>
        )}
      </div>
      <div className="ledger-field-control">{children}</div>
    </div>
  );
}

export function AddressInput({
  value,
  onChange,
  placeholder,
  disabled,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  disabled?: boolean;
  label: string;
}) {
  const id = useId();
  return (
    <input
      id={id}
      className="text-input mono"
      type="text"
      inputMode="text"
      autoComplete="off"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      aria-label={label}
      placeholder={placeholder}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function AmountInput({
  value,
  onChange,
  disabled,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  label: string;
}) {
  const id = useId();
  return (
    <span className="amount-input">
      <input
        id={id}
        className="text-input amount"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        aria-label={label}
        placeholder="0.00"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
      <span className="amount-unit" aria-hidden="true">
        USDT
      </span>
    </span>
  );
}

/**
 * A sealed value row: shows the ciphertext handle until the wallet decrypts
 * it, then the plaintext. The handle stays visible so the state is honest
 * about what is on chain.
 */
export function SealedRow({
  label,
  handle,
  plaintext,
  emptyNote,
}: {
  label: string;
  handle: string | null;
  plaintext: string | null;
  emptyNote?: string;
}) {
  return (
    <div className="sealed-row">
      <span className="sealed-row-label">{label}</span>
      <span className="sealed-row-value">
        {plaintext !== null ? (
          <strong>{plaintext}</strong>
        ) : handle ? (
          <span className="sealed-handle" title={handle}>
            sealed · {shortHandle(handle)}
          </span>
        ) : (
          <span className="sealed-empty">{emptyNote ?? 'not read yet'}</span>
        )}
      </span>
    </div>
  );
}

export function SectionTitle({
  index,
  title,
  children,
}: {
  index: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="section-head">
      <span className="section-index" aria-hidden="true">
        {index}
      </span>
      <div>
        <h3>{title}</h3>
        {children && <p>{children}</p>}
      </div>
    </div>
  );
}

/** Disabled-with-reason note placed under an action that cannot run yet. */
export function BlockedNote({ reason }: { reason: string | null }) {
  if (!reason) return null;
  return <p className="blocked-note">{reason}</p>;
}
