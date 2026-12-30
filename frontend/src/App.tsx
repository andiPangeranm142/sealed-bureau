import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { InstallHint } from './components/InstallHint';
import type { Address } from 'viem';
import { bureauAbi, tokenAbi } from './abi';
import {
  BUREAU_ADDRESS,
  CHAIN_ID,
  TOKEN_ADDRESS,
  contractsConfigured,
  explorerAddressUrl,
} from './config';
import { readRole } from './lib/actions';
import type { BureauContext } from './lib/context';
import { publicClient } from './lib/chain';
import { describeError, shortAddress } from './lib/format';
import {
  currentAccounts,
  currentChainId,
  injectedProvider,
  makeWalletClient,
  requestAccounts,
  switchToTestnet,
} from './lib/wallet';
import { Seal } from './components/Seal';
import { Hero } from './components/Hero';
import { VaultWalk } from './components/VaultWalk';
import { ProofPanel } from './panels/ProofPanel';

// Role panels load on first visit so the judge path to the Proof Room
// stays light; the FHE machinery rides with the panels that use it.
const LenderPanel = lazy(() => import('./panels/LenderPanel').then((m) => ({ default: m.LenderPanel })));
const BorrowerPanel = lazy(() => import('./panels/BorrowerPanel').then((m) => ({ default: m.BorrowerPanel })));
const AuditorPanel = lazy(() => import('./panels/AuditorPanel').then((m) => ({ default: m.AuditorPanel })));
const AttestorPanel = lazy(() => import('./panels/AttestorPanel').then((m) => ({ default: m.AttestorPanel })));

type RoleTab = 'proof' | 'lender' | 'borrower' | 'auditor' | 'attestor';
type View = 'home' | 'archive' | RoleTab;

/* One navigation, short focused views. No long scrolling page:
   Home, the Archive doorway, then one room per role. */
const VIEWS: Array<{ id: View; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'archive', label: 'Archive' },
  { id: 'proof', label: 'Proof' },
  { id: 'lender', label: 'Lender' },
  { id: 'borrower', label: 'Borrower' },
  { id: 'auditor', label: 'Auditor' },
  { id: 'attestor', label: 'Attestor' },
];

function viewFromHash(): View {
  const h = window.location.hash.replace('#', '') as View;
  return VIEWS.some((v) => v.id === h) ? h : 'home';
}

export default function App() {
  const provider = useMemo(() => injectedProvider(), []);
  const walletClient = useMemo(() => (provider ? makeWalletClient(provider) : null), [provider]);
  const [account, setAccount] = useState<Address | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [view, setView] = useState<View>(() => viewFromHash());
  const [roles, setRoles] = useState<BureauContext['roles']>(null);
  const [decisionCount, setDecisionCount] = useState<string | null>(null);
  const [tokenLabel, setTokenLabel] = useState<string | null>(null);

  const goView = useCallback((next: View) => {
    setView(next);
    window.history.replaceState(null, '', next === 'home' ? window.location.pathname : `#${next}`);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);
  const enterRole = useCallback((role: RoleTab) => goView(role), [goView]);

  useEffect(() => {
    document
      .querySelector('.view-tab-active')
      ?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [view]);

  useEffect(() => {
    const onHash = () => setView(viewFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const onTestnet = chainId === CHAIN_ID;

  const refreshRoles = useCallback(() => {
    if (!account || !contractsConfigured) {
      setRoles(null);
      return;
    }
    readRole(account)
      .then(setRoles)
      .catch(() => setRoles(null));
  }, [account]);

  useEffect(refreshRoles, [refreshRoles]);

  // Restore an already-authorized wallet without prompting, and follow
  // account and network changes made inside the wallet.
  useEffect(() => {
    if (!provider) return;
    let cancelled = false;
    (async () => {
      const [accounts, chain] = await Promise.all([
        currentAccounts(provider),
        currentChainId(provider),
      ]);
      if (cancelled) return;
      if (accounts[0]) setAccount(accounts[0]);
      setChainId(chain);
    })();

    const onAccounts = (...args: unknown[]) => {
      const accounts = args[0] as Address[];
      setAccount(accounts[0] ?? null);
      setRoles(null);
    };
    const onChain = (...args: unknown[]) => {
      setChainId(Number.parseInt(args[0] as string, 16));
    };
    provider.on?.('accountsChanged', onAccounts);
    provider.on?.('chainChanged', onChain);
    return () => {
      cancelled = true;
      provider.removeListener?.('accountsChanged', onAccounts);
      provider.removeListener?.('chainChanged', onChain);
    };
  }, [provider]);

  // Public registry facts, readable with no wallet at all.
  useEffect(() => {
    if (!contractsConfigured) return;
    let cancelled = false;
    (async () => {
      try {
        const [count, name, symbol] = await Promise.all([
          publicClient.readContract({
            address: BUREAU_ADDRESS,
            abi: bureauAbi,
            functionName: 'decisionCount',
          }),
          publicClient.readContract({ address: TOKEN_ADDRESS, abi: tokenAbi, functionName: 'name' }),
          publicClient.readContract({
            address: TOKEN_ADDRESS,
            abi: tokenAbi,
            functionName: 'symbol',
          }),
        ]);
        if (cancelled) return;
        setDecisionCount(count.toString());
        setTokenLabel(`${name} (${symbol})`);
      } catch {
        if (!cancelled) setDecisionCount(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function connect() {
    if (!provider) return;
    setConnecting(true);
    setWalletError(null);
    try {
      const accounts = await requestAccounts(provider);
      if (accounts[0]) setAccount(accounts[0]);
      setChainId(await currentChainId(provider));
    } catch (error) {
      setWalletError(describeError(error).title + '. ' + describeError(error).remedy);
    } finally {
      setConnecting(false);
    }
  }

  async function switchNetwork() {
    if (!provider) return;
    setWalletError(null);
    try {
      await switchToTestnet(provider);
      setChainId(await currentChainId(provider));
    } catch (error) {
      setWalletError(describeError(error).title + '. ' + describeError(error).remedy);
    }
  }

  const writeBlockedReason = !contractsConfigured
    ? 'Contracts not configured. Write actions are disabled.'
    : !provider
      ? 'No wallet found. Open this page in a wallet browser to act.'
      : !account
        ? 'Connect a wallet to act.'
        : !onTestnet
          ? 'Wrong network. Switch to BNB Chain testnet.'
          : null;

  const ctx: BureauContext = {
    account,
    walletClient,
    onTestnet,
    configured: contractsConfigured,
    writeBlockedReason,
    roles,
    refreshRoles,
  };

  return (
    <div className="page">
      <header className="masthead">
        <div className="masthead-brand">
          <Seal size={46} className="masthead-seal" />
          <div>
            <p className="wordmark">SealedBureau</p>
            <p className="masthead-sub">Confidential credit bureau · BNB Chain testnet</p>
          </div>
        </div>
        <div className="masthead-wallet">
          <span className={onTestnet && account ? 'net-dot net-ok' : 'net-dot'} aria-hidden="true" />
          <span className="net-label">
            {!provider
              ? 'No wallet detected'
              : !account
                ? 'Wallet not connected'
                : onTestnet
                  ? 'BNB Chain testnet'
                  : `Wrong network (chain ${chainId ?? '?'})`}
          </span>
          {provider && !account && (
            <button type="button" className="btn btn-primary btn-small" disabled={connecting} onClick={connect}>
              {connecting ? 'Connecting…' : 'Connect wallet'}
            </button>
          )}
          {provider && account && !onTestnet && (
            <button type="button" className="btn btn-primary btn-small" onClick={switchNetwork}>
              Switch to testnet
            </button>
          )}
          {account && <span className="account-chip mono">{shortAddress(account)}</span>}
        </div>
      </header>
      <InstallHint />
      {walletError && (
        <p className="wallet-error" role="alert">
          {walletError}
        </p>
      )}

      <nav className="view-nav" aria-label="Bureau views">
        <div className="view-nav-row" role="tablist" aria-label="Views">
          {VIEWS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={view === entry.id}
              className={view === entry.id ? 'view-tab view-tab-active' : 'view-tab'}
              onClick={() => goView(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </div>
      </nav>

      {view === 'home' && (
        <main key="home" className="view">
          <Hero onProof={() => enterRole('proof')} onLender={() => enterRole('lender')} />
          <button type="button" className="archive-entry" onClick={() => goView('archive')}>
            <span className="archive-entry-label">The Sealed Archive</span>
            <span className="archive-entry-title">Five rooms. Every figure stays ciphertext.</span>
            <span className="archive-entry-cta">Walk in <span aria-hidden="true">→</span></span>
          </button>
          <footer className="home-foot">
            <a href="https://www.youtube.com/watch?v=8gRrlDSPBiI" target="_blank" rel="noreferrer">Demo video</a>
            <a href="https://github.com/andiPangeranm142/sealed-bureau" target="_blank" rel="noreferrer">Documentation and code</a>
          </footer>
        </main>
      )}

      {view === 'archive' && (
        <main key="archive" className="view">
          <VaultWalk onEnter={enterRole} />
        </main>
      )}

      {view !== 'home' && view !== 'archive' && (
        <main key={view} className="view panel-wrap">
          {view === 'proof' && <ProofPanel />}
          <Suspense fallback={<p className="proof-status" role="status">Opening the room…</p>}>
            {view === 'lender' && <LenderPanel ctx={ctx} />}
            {view === 'borrower' && <BorrowerPanel ctx={ctx} />}
            {view === 'auditor' && <AuditorPanel ctx={ctx} />}
            {view === 'attestor' && <AttestorPanel ctx={ctx} />}
          </Suspense>
          {view === 'proof' && (
      <section className="registry" id="registry" aria-label="Public registry">
        <h2>Public registry</h2>
        <dl className="registry-list">
          <div>
            <dt>Bureau contract</dt>
            <dd>
              {contractsConfigured ? (
                <a className="mono" href={explorerAddressUrl(BUREAU_ADDRESS)} target="_blank" rel="noreferrer">
                  {BUREAU_ADDRESS}
                </a>
              ) : (
                <span className="mono muted">not configured yet</span>
              )}
            </dd>
          </div>
          <div>
            <dt>Token contract{tokenLabel ? ` · ${tokenLabel}` : ''}</dt>
            <dd>
              {contractsConfigured ? (
                <a className="mono" href={explorerAddressUrl(TOKEN_ADDRESS)} target="_blank" rel="noreferrer">
                  {TOKEN_ADDRESS}
                </a>
              ) : (
                <span className="mono muted">not configured yet</span>
              )}
            </dd>
          </div>
          <div>
            <dt>Credit decisions recorded</dt>
            <dd>{contractsConfigured ? (decisionCount ?? 'reading…') : 'not configured yet'}</dd>
          </div>
          <div>
            <dt>Network</dt>
            <dd>BNB Chain testnet, chain 97 · test funds only</dd>
          </div>
        </dl>
        <p className="registry-foot">Decryption permits are wallet-signed; transport keys stay in this page.</p>
      </section>
          )}
        </main>
      )}

    </div>
  );
}
