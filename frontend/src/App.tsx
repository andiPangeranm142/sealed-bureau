import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

const TABS: Array<{ id: RoleTab; label: string }> = [
  { id: 'proof', label: 'Proof' },
  { id: 'lender', label: 'Lender' },
  { id: 'borrower', label: 'Borrower' },
  { id: 'auditor', label: 'Auditor' },
  { id: 'attestor', label: 'Attestor' },
];

export default function App() {
  const provider = useMemo(() => injectedProvider(), []);
  const walletClient = useMemo(() => (provider ? makeWalletClient(provider) : null), [provider]);
  const [account, setAccount] = useState<Address | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [tab, setTab] = useState<RoleTab>('proof');
  const [roles, setRoles] = useState<BureauContext['roles']>(null);
  const [decisionCount, setDecisionCount] = useState<string | null>(null);
  const [tokenLabel, setTokenLabel] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const panelRef = useRef<HTMLElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);
  const menuCloseRef = useRef<HTMLButtonElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const enterRole = useCallback((role: RoleTab) => {
    setTab(role);
    setMenuOpen(false);
    requestAnimationFrame(() => {
      panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    menuCloseRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; menuBtnRef.current?.focus(); };
  }, [menuOpen]);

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
          <button
            type="button"
            className={menuOpen ? 'menu-btn menu-btn-open' : 'menu-btn'}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            ref={menuBtnRef}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <span /><span /><span />
          </button>
        </div>
      </header>
      <InstallHint />
      {menuOpen && (
        <>
          <div className="menu-scrim" onClick={() => setMenuOpen(false)} aria-hidden="true" />
          <nav className="menu-drawer" aria-label="Bureau menu">
            <button type="button" className="menu-close" aria-label="Close menu" ref={menuCloseRef} onClick={() => setMenuOpen(false)}>×</button>
            <h2>SealedBureau</h2>
            <ul className="menu-list">
              {TABS.map((entry) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    className={tab === entry.id ? 'menu-item menu-item-active' : 'menu-item'}
                    onClick={() => enterRole(entry.id)}
                  >
                    <strong>{entry.label === 'Proof' ? 'Proof Room' : entry.label}</strong>
                  </button>
                </li>
              ))}
            </ul>
            <ul className="menu-list">
              <li><a className="menu-item" href="https://www.youtube.com/watch?v=8gRrlDSPBiI" target="_blank" rel="noreferrer" style={{display:'block',textDecoration:'none'}}><strong>Demo video</strong></a></li>
              <li><a className="menu-item" href="https://github.com/andiPangeranm142/sealed-bureau" target="_blank" rel="noreferrer" style={{display:'block',textDecoration:'none'}}><strong>Documentation and code</strong></a></li>
            </ul>
          </nav>
        </>
      )}
      {walletError && (
        <p className="wallet-error" role="alert">
          {walletError}
        </p>
      )}

      <Hero onProof={() => enterRole('proof')} onLender={() => enterRole('lender')} />
      <VaultWalk onEnter={enterRole} />
      {!contractsConfigured && (
        <p className="intro-note">
Contracts are not configured yet.
        </p>
      )}

      <nav className="role-tabs" aria-label="Choose your role">
        <div className="role-tab-row" role="tablist" aria-label="Roles">
          {TABS.map((entry, i) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              id={`tab-${entry.id}`}
              aria-selected={tab === entry.id}
              aria-controls="role-panel"
              tabIndex={tab === entry.id ? 0 : -1}
              ref={(el) => { tabRefs.current[i] = el; }}
              className={tab === entry.id ? 'role-tab role-tab-active' : 'role-tab'}
              onClick={() => setTab(entry.id)}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
                e.preventDefault();
                const next = e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1
                  : (i + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length;
                setTab(TABS[next].id);
                tabRefs.current[next]?.focus();
              }}
            >
              {entry.label}
            </button>
          ))}
        </div>
      </nav>

      <main key={tab} className="panel-wrap" ref={panelRef} id="role-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'proof' && <ProofPanel />}
        <Suspense fallback={<p className="proof-status" role="status">Opening the room…</p>}>
          {tab === 'lender' && <LenderPanel ctx={ctx} />}
          {tab === 'borrower' && <BorrowerPanel ctx={ctx} />}
          {tab === 'auditor' && <AuditorPanel ctx={ctx} />}
          {tab === 'attestor' && <AttestorPanel ctx={ctx} />}
        </Suspense>
      </main>

      <section className="registry" aria-label="Public registry">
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
      </section>


      <footer className="footer">
        <Seal size={30} />
        <p>
          BNB Chain testnet · Zama FHE. Decryption permits are wallet-signed; transport
          keys stay in this page.
        </p>
      </footer>
    </div>
  );
}
