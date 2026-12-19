import { CheckCircle2, Download, Share, Smartphone, X } from 'lucide-react';
import { useState } from 'react';

interface PWAInstallModalProps {
  open: boolean;
  onClose: () => void;
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  onInstall: () => Promise<boolean>;
}

export function PWAInstallModal({
  open,
  onClose,
  isInstallable,
  isInstalled,
  isIOS,
  onInstall,
}: PWAInstallModalProps) {
  const [installing, setInstalling] = useState(false);
  const [justInstalled, setJustInstalled] = useState(false);

  if (!open) return null;

  async function handleNativeInstall() {
    setInstalling(true);
    try {
      const accepted = await onInstall();
      if (accepted) {
        setJustInstalled(true);
      }
    } finally {
      setInstalling(false);
    }
  }

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-install-title"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <img
              src="/pwa-192x192.png"
              alt="SignalDesk App Icon"
              referrerPolicy="no-referrer"
              className="w-12 h-12 rounded-lg border border-slate-200 shrink-0"
            />
            <div>
              <h2 id="pwa-install-title" className="font-display text-lg font-bold text-slate-950">
                Install SignalDesk App
              </h2>
              <p className="text-xs text-slate-500">
                Standalone mobile &amp; desktop Progressive Web App
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close install dialog"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          {isInstalled || justInstalled ? (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-md flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
              <div className="text-sm text-emerald-950">
                <p className="font-semibold">SignalDesk is installed</p>
                <p className="mt-1 text-xs text-emerald-800">
                  Launch directly from your home screen or desktop dock for instant full-screen
                  access to daily leads and cached proposals.
                </p>
              </div>
            </div>
          ) : isInstallable ? (
            <>
              <p className="text-sm text-slate-600 leading-relaxed">
                Install SignalDesk directly to your device for full-screen standalone navigation,
                instant startup, and offline access to recently viewed lead feeds.
              </p>
              <button
                type="button"
                disabled={installing}
                onClick={handleNativeInstall}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-60 transition-colors"
              >
                <Download className="w-4 h-4" />
                {installing ? 'Opening Install Prompt...' : 'Install SignalDesk Now'}
              </button>
            </>
          ) : isIOS ? (
            <div className="space-y-3">
              <p className="text-sm text-slate-600 leading-relaxed">
                Safari on iPhone and iPad installs web apps directly from the Share menu:
              </p>
              <ol className="space-y-2.5 text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-md p-4">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-blue-700 pt-0.5">01</span>
                  <span>
                    Tap the <strong className="inline-flex items-center gap-1">Share <Share className="w-3.5 h-3.5 inline" /></strong> button in Safari&apos;s toolbar.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-blue-700 pt-0.5">02</span>
                  <span>
                    Scroll down and select <strong>Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-blue-700 pt-0.5">03</span>
                  <span>
                    Tap <strong>Add</strong> to launch SignalDesk full-screen from your home screen.
                  </span>
                </li>
              </ol>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-slate-600 leading-relaxed">
                SignalDesk includes a verified Web App Manifest and service worker. Install it from
                your browser in one click:
              </p>
              <ul className="space-y-2.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-md p-4 leading-relaxed">
                <li>
                  <strong className="text-slate-950">Chrome / Edge / Brave (Desktop):</strong> Click
                  the install icon on the right side of your address bar, or open the browser menu
                  and choose <strong>Cast, save, and share → Install SignalDesk</strong>.
                </li>
                <li>
                  <strong className="text-slate-950">Safari (macOS):</strong> Choose{' '}
                  <strong>File → Add to Dock</strong> in the top menu bar.
                </li>
                <li>
                  <strong className="text-slate-950">Android Chrome:</strong> Tap the browser menu
                  (⋮) and choose <strong>Add to Home screen / Install app</strong>.
                </li>
              </ul>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Smartphone className="w-3.5 h-3.5 shrink-0" />
                <span>Tip: Open the app directly in its own browser tab if viewing inside a preview frame.</span>
              </div>
            </div>
          )}
        </div>

        <div className="mt-6 pt-4 border-t border-slate-100 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
