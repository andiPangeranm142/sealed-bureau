import { isAddress, type Address } from 'viem';
import { TOKEN_DECIMALS } from '../config';

export function shortAddress(address: string): string {
  if (address.length < 12) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function parseAddressInput(raw: string): Address | null {
  const trimmed = raw.trim();
  return isAddress(trimmed) ? trimmed : null;
}

export type AmountParse =
  | { ok: true; micro: bigint }
  | { ok: false; error: string };

/**
 * Parse a human USDT amount ("1250", "12.5", "0.000001") into micro units.
 * Rejects anything that cannot be represented exactly at 6 decimals.
 */
export function parseUsdtToMicro(raw: string): AmountParse {
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: false, error: 'Enter an amount in USDT.' };
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    return {
      ok: false,
      error: 'Use digits with an optional decimal point, for example 250 or 12.5.',
    };
  }
  const [whole, fraction = ''] = trimmed.split('.');
  if (fraction.length > TOKEN_DECIMALS) {
    return {
      ok: false,
      error: `cUSDT carries ${TOKEN_DECIMALS} decimals. Keep at most ${TOKEN_DECIMALS} digits after the point.`,
    };
  }
  const micro =
    BigInt(whole) * 10n ** BigInt(TOKEN_DECIMALS) +
    BigInt(fraction.padEnd(TOKEN_DECIMALS, '0') || '0');
  if (micro === 0n) return { ok: false, error: 'The amount must be greater than zero.' };
  if (micro > 2n ** 64n - 1n) {
    return { ok: false, error: 'The amount is larger than an encrypted 64-bit value can hold.' };
  }
  return { ok: true, micro };
}

/** Format micro units back to a grouped USDT string with trimmed decimals. */
export function formatMicro(micro: bigint): string {
  const scale = 10n ** BigInt(TOKEN_DECIMALS);
  const whole = micro / scale;
  const fraction = (micro % scale).toString().padStart(TOKEN_DECIMALS, '0').replace(/0+$/, '');
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction ? `${grouped}.${fraction}` : grouped;
}

const BAND_LETTERS = ['A', 'B', 'C', 'D'] as const;

/**
 * Display convention for the encrypted risk band: 1 is the strongest band, 4 the weakest.
 * The raw number is always shown next to the letter so nothing is hidden
 * behind the label.
 */
export function bandLabel(value: bigint | number): string {
  const n = Number(value);
  const letter = BAND_LETTERS[n - 1];
  return letter ? `Band ${letter} (${n})` : `Band ${n}`;
}

export function isZeroHandle(handle: string): boolean {
  return /^0x0{64}$/i.test(handle);
}

export function shortHandle(handle: string): string {
  return handle.length > 18 ? `${handle.slice(0, 10)}…${handle.slice(-6)}` : handle;
}

/** Turn a thrown wallet / RPC / relayer error into a readable cause. */
export function describeError(error: unknown): { title: string; detail: string; remedy: string } {
  const raw =
    error instanceof Error ? error.message : typeof error === 'string' ? error : 'Unknown error';
  const lower = raw.toLowerCase();

  if (lower.includes('user rejected') || lower.includes('user denied') || lower.includes('4001')) {
    return {
      title: 'Request declined in the wallet',
      detail: 'Nothing was sent. The operation stopped at the wallet prompt.',
      remedy: 'Start the operation again and approve the prompt when you are ready.',
    };
  }
  if (lower.includes('insufficient funds')) {
    return {
      title: 'Not enough testnet BNB for gas',
      detail: 'The wallet cannot pay the network fee for this transaction.',
      remedy: 'Fund the wallet from a BNB Chain testnet faucet, then retry.',
    };
  }
  if (lower.includes('not authorized') || lower.includes('acl') || lower.includes('not allowed')) {
    return {
      title: 'This wallet is not cleared to read that value',
      detail:
        'The encrypted value exists, but the contract has not granted this address decryption rights for it.',
      remedy:
        'Check that you are connected with the address the value was sealed for. Borrowers can grant an auditor from the Borrower tab.',
    };
  }
  if (lower.includes('relayer') || lower.includes('fetch') || lower.includes('network')) {
    return {
      title: 'The encryption relayer did not answer',
      detail: 'Encryption and decryption run through the Zama relayer, which can be slow or briefly unavailable.',
      remedy: 'Wait a few seconds and retry. No funds move until a transaction is confirmed.',
    };
  }
  // Contract reverts and everything else: show the first meaningful line.
  const firstLine = raw.split('\n').find((line) => line.trim().length > 0) ?? raw;
  return {
    title: 'The operation did not complete',
    detail: firstLine.slice(0, 280),
    remedy: 'Check the inputs and your role status, then retry. If it keeps failing, the contract may be rejecting the call.',
  };
}
