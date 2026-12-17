import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { describeError } from '../lib/format';
import { explorerTxUrl } from '../config';

export interface OperationState {
  status: 'idle' | 'running' | 'done' | 'failed';
  stage: string;
  startedAt: number | null;
  elapsedSeconds: number;
  txHash: string | null;
  error: { title: string; detail: string; remedy: string } | null;
  /** Plain-language result lines recorded by the operation itself. */
  notes: string[];
}

const IDLE: OperationState = {
  status: 'idle',
  stage: '',
  startedAt: null,
  elapsedSeconds: 0,
  txHash: null,
  error: null,
  notes: [],
};

export interface OperationHandle {
  state: OperationState;
  running: boolean;
  /**
   * Run one asynchronous operation with honest stage reporting.
   * The callback receives reporters for stage text, transaction hash and
   * result notes. Returns the callback value, or null when it failed.
   */
  run: <T>(
    work: (report: {
      stage: (text: string) => void;
      tx: (hash: string) => void;
      note: (text: string) => void;
    }) => Promise<T>,
  ) => Promise<T | null>;
  reset: () => void;
}

export function useOperation(): OperationHandle {
  const [state, setState] = useState<OperationState>(IDLE);
  const timer = useRef<number | null>(null);

  const stopTimer = useCallback(() => {
    if (timer.current !== null) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
  }, []);

  useEffect(() => stopTimer, [stopTimer]);

  const run = useCallback<OperationHandle['run']>(
    async (work) => {
      stopTimer();
      const startedAt = Date.now();
      setState({
        status: 'running',
        stage: 'Starting',
        startedAt,
        elapsedSeconds: 0,
        txHash: null,
        error: null,
        notes: [],
      });
      timer.current = window.setInterval(() => {
        setState((prev) =>
          prev.status === 'running'
            ? { ...prev, elapsedSeconds: Math.floor((Date.now() - startedAt) / 1000) }
            : prev,
        );
      }, 500);

      const report = {
        stage: (text: string) =>
          setState((prev) => (prev.status === 'running' ? { ...prev, stage: text } : prev)),
        tx: (hash: string) => setState((prev) => ({ ...prev, txHash: hash })),
        note: (text: string) =>
          setState((prev) => ({ ...prev, notes: [...prev.notes, text] })),
      };

      try {
        const value = await work(report);
        stopTimer();
        setState((prev) => ({
          ...prev,
          status: 'done',
          stage: 'Complete',
          elapsedSeconds: Math.floor((Date.now() - startedAt) / 1000),
        }));
        return value;
      } catch (error) {
        stopTimer();
        setState((prev) => ({
          ...prev,
          status: 'failed',
          stage: 'Stopped',
          elapsedSeconds: Math.floor((Date.now() - startedAt) / 1000),
          error: describeError(error),
        }));
        return null;
      }
    },
    [stopTimer],
  );

  const reset = useCallback(() => {
    stopTimer();
    setState(IDLE);
  }, [stopTimer]);

  return { state, running: state.status === 'running', run, reset };
}

/**
 * The status ledger shown under every action: current stage, a running
 * clock, the transaction link once known, result notes, and failures with
 * their cause and remedy. Nothing here pretends to be instant.
 */
export function OperationPanel({
  operation,
  slowNote,
  children,
}: {
  operation: OperationHandle;
  slowNote?: string;
  children?: ReactNode;
}) {
  const { state } = operation;
  if (state.status === 'idle') return null;

  return (
    <div
      className={`op-panel op-${state.status}`}
      role="status"
      aria-live="polite"
      aria-busy={state.status === 'running'}
    >
      <div className="op-head">
        <span className="op-stage">
          {state.status === 'running' && <span className="op-pulse" aria-hidden="true" />}
          {state.stage}
        </span>
        <span className="op-clock" aria-label={`Elapsed ${state.elapsedSeconds} seconds`}>
          {formatClock(state.elapsedSeconds)}
        </span>
      </div>

      {state.status === 'running' && (
        <p className="op-hint">
          {slowNote ??
            'Encryption and decryption pass through the Zama relayer and can take tens of seconds. Keep this page open.'}
        </p>
      )}

      {state.txHash && (
        <p className="op-tx">
          Transaction{' '}
          <a href={explorerTxUrl(state.txHash)} target="_blank" rel="noreferrer">
            {state.txHash.slice(0, 10)}…{state.txHash.slice(-6)}
          </a>{' '}
          on the testnet explorer
        </p>
      )}

      {state.notes.length > 0 && (
        <ul className="op-notes">
          {state.notes.map((note, index) => (
            <li key={index}>{note}</li>
          ))}
        </ul>
      )}

      {state.error && (
        <div className="op-error">
          <p className="op-error-title">{state.error.title}</p>
          <p>{state.error.detail}</p>
          <p className="op-remedy">{state.error.remedy}</p>
        </div>
      )}

      {children}
    </div>
  );
}

function formatClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}
