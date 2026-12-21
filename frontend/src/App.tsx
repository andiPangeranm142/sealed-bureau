import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { AttestorPanel } from './panels/AttestorPanel';
import { AuditorPanel } from './panels/AuditorPanel';
import { BorrowerPanel } from './panels/BorrowerPanel';
import { LenderPanel } from './panels/LenderPanel';
import { ProofPanel } from './panels/ProofPanel';

type RoleTab = 'proof' | 'lender' | 'borrower' | 'auditor' | 'attestor';

const TABS: Array<{ id: RoleTab; label: string; line: string }> = [
  { id: 'proof', label: 'Proof', line: 'Verify the sealed flow live from chain 97, no wallet needed.' },
  { id: 'lender', label: 'Lender', line: 'Report sealed exposure, ask for a verdict, disburse.' },
  { id: 'borrower', label: 'Borrower', line: 'Open your file, read your record, repay.' },
  { id: 'auditor', label: 'Auditor', line: 'Derived band and health, nothing more.' },
  { id: 'attestor', label: 'Attestor', line: 'Sign sealed cashflow into a borrower file.' },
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

  const enterRole = useCallback((role: RoleTab) => {
    setTab(role);
    setMenuOpen(false);
    requestAnimationFrame(() => {
      panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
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
    ? 'Contracts are not configured yet, so write actions are disabled. The registry below is read-only until the bureau and token addresses are set.'
    : !provider
      ? 'No wallet was found in this browser. Install a wallet extension or open this page in a wallet browser to act.'
      : !account
        ? 'Connect a wallet to act. Reading the registry below needs no wallet.'
        : !onTestnet
          ? 'This wallet is on the wrong network. Switch to BNB Chain testnet to act.'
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
            onClick={() => setMenuOpen((v) => !v)}
          >
            <span /><span /><span />
          </button>
        </div>
      </header>
      {menuOpen && (
        <>
          <div className="menu-scrim" onClick={() => setMenuOpen(false)} aria-hidden="true" />
          <nav className="menu-drawer" aria-label="Bureau menu">
            <button type="button" className="menu-close" aria-label="Close menu" onClick={() => setMenuOpen(false)}>×</button>
            <p className="vault-door-label">SealedBureau</p>
            <h2>Rooms of the archive</h2>
            <p className="vault-door-label">Enter a room</p>
            <ul className="menu-list">
              {TABS.map((entry) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    className={tab === entry.id ? 'menu-item menu-item-active' : 'menu-item'}
                    onClick={() => enterRole(entry.id)}
                  >
                    <strong>{entry.label === 'Proof' ? 'Proof Room' : entry.label}</strong>
                    <small>{entry.line}</small>
                  </button>
                </li>
              ))}
            </ul>
            <p className="vault-door-label">Beyond the archive</p>
            <ul className="menu-list">
              <li><a className="menu-item" href="https://www.youtube.com/watch?v=8gRrlDSPBiI" target="_blank" rel="noreferrer" style={{display:'block',textDecoration:'none'}}><strong>Demo video</strong><small>Watch the sealed flow in under two minutes.</small></a></li>
              <li><a className="menu-item" href="https://github.com/andiPangeranm142/sealed-bureau" target="_blank" rel="noreferrer" style={{display:'block',textDecoration:'none'}}><strong>Documentation and code</strong><small>Contracts, proof files and the full write-up.</small></a></li>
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
      {!provider && (
        <p className="intro-note">
          No injected wallet was found in this browser. The Proof tab below still verifies
          the sealed flow live with no wallet. For lender, borrower, auditor, and attestor
          actions, open this page in a browser with a wallet extension, or inside a wallet
          app, then connect on BNB Chain testnet.
        </p>
      )}
      {!contractsConfigured && (
        <p className="intro-note">
          Contracts are not configured yet. Once the bureau and token are deployed on BNB Chain
          testnet and their addresses are set in the configuration, every action on this page
          goes live against them.
        </p>
      )}

      <nav className="role-tabs" aria-label="Choose your role">
        <div className="role-tab-row" role="tablist" aria-label="Roles">
          {TABS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={tab === entry.id}
              className={tab === entry.id ? 'role-tab role-tab-active' : 'role-tab'}
              onClick={() => setTab(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </div>
        <p className="role-line-tab">{TABS.find((entry) => entry.id === tab)?.line}</p>
      </nav>

      <main key={tab} className="panel-wrap" ref={panelRef}>
        {tab === 'proof' && <ProofPanel />}
        {tab === 'lender' && <LenderPanel ctx={ctx} />}
        {tab === 'borrower' && <BorrowerPanel ctx={ctx} />}
        {tab === 'auditor' && <AuditorPanel ctx={ctx} />}
        {tab === 'attestor' && <AttestorPanel ctx={ctx} />}
      </main>

      <section className="registry" aria-label="Public registry">
        <h2>The public registry</h2>
        <p className="registry-intro">
          Anyone can read this much, with or without a wallet. It is deliberately thin: two
          contract addresses and a count of decisions. The figures behind them are ciphertext.
        </p>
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
            <dd>BNB Chain testnet, chain 97. Test funds only; nothing here holds real value.</dd>
          </div>
        </dl>
      </section>

      <section className="privacy" aria-label="What stays hidden">
        <h2>What stays hidden, and what does not</h2>
        <div className="privacy-columns">
          <div>
            <h3>Sealed</h3>
            <ul>
              <li>Every reported exposure and repayment amount.</li>
              <li>Total debt across lenders, global limit, remaining limit.</li>
              <li>Requested amounts, verdicts and band snapshots, until the requesting lender opens them.</li>
              <li>Cashflow figures behind attestations.</li>
              <li>cUSDT balances and transfer amounts.</li>
            </ul>
          </div>
          <div>
            <h3>Public</h3>
            <ul>
              <li>Wallet addresses and who transacts with the bureau.</li>
              <li>Timing and frequency of reports, requests and repayments.</li>
              <li>That a decision exists, and whether it was disbursed.</li>
              <li>Faucet mint amounts, which are test funds.</li>
            </ul>
          </div>
        </div>
        <p className="privacy-note">
          Encryption hides figures, not footsteps. A determined observer can still see that a
          borrower is active and when. Amounts, however, are computed on as ciphertext from
          filing to verdict, so no lender, auditor or bystander can reconstruct the book.
        </p>
      </section>

      <footer className="footer">
        <Seal size={30} />
        <p>
          SealedBureau runs on BNB Chain testnet with Zama fully homomorphic encryption. Amounts
          are encrypted in your browser; decryption permits are signed by your wallet and the
          transport keys never leave this page.
        </p>
      </footer>
    </div>
  );
}
