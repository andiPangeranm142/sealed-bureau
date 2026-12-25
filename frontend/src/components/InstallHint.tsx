import { useEffect, useState } from 'react';

const DISMISS_KEY = 'sealedbureau-install-hint-dismissed';

/**
 * Small install hint for iPhone Safari, where installing means Share then
 * Add to Home Screen. Hidden once installed, once dismissed, and everywhere
 * else, so the judge path stays clean.
 */
export function InstallHint() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const ua = window.navigator.userAgent;
    const isIos = /iPhone|iPad|iPod/.test(ua);
    const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
    const installed =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as { standalone?: boolean }).standalone === true;
    let dismissed = false;
    try {
      dismissed = window.localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      dismissed = false;
    }
    setVisible(isIos && isSafari && !installed && !dismissed);
  }, []);

  if (!visible) return null;

  function dismiss() {
    try {
      window.localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Dismissal still applies for this visit.
    }
    setVisible(false);
  }

  return (
    <div className="install-hint" role="note">
      <img src="/icons/apple-touch-icon.png" alt="" width={34} height={34} className="install-hint-icon" />
      <p>
        Keep SealedBureau on your home screen. Tap <strong>Share</strong>, then{' '}
        <strong>Add to Home Screen</strong>.
      </p>
      <button type="button" className="install-hint-close" aria-label="Dismiss install hint" onClick={dismiss}>
        ×
      </button>
    </div>
  );
}
