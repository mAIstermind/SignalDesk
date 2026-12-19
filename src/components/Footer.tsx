import { Download } from 'lucide-react';
import type { UserProfile } from '../lib/types';

interface FooterProps {
  navigate: (to: string) => void;
  user: UserProfile | null;
  onOpenAuth: () => void;
  isInstalled: boolean;
  onOpenInstall: () => void;
}

export function Footer({
  navigate,
  user,
  onOpenAuth,
  isInstalled,
  onOpenInstall,
}: FooterProps) {
  return (
    <footer className="no-print border-t border-slate-200 bg-white mt-auto">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-8 pb-10 border-b border-slate-200">
          {/* Brand & PWA Install */}
          <div className="sm:col-span-2 lg:col-span-4 space-y-3">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                navigate('/');
              }}
              className="font-display text-lg font-bold tracking-tight text-slate-950 inline-block"
            >
              SignalDesk
            </a>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-xs">
              Global B2B &amp; local-service lead marketplace, PWA daily push hub, and AI proposal
              &amp; outreach studio.
            </p>
            {!isInstalled && (
              <div className="pt-1.5">
                <button
                  type="button"
                  onClick={onOpenInstall}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-900 bg-slate-100 border border-slate-200 rounded-md hover:bg-slate-200 transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-blue-700" />
                  Install App (PWA)
                </button>
              </div>
            )}
          </div>

          {/* Column 1: Product */}
          <div className="lg:col-span-3 space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-950">Product</h3>
            <ul className="space-y-2 text-xs text-slate-600">
              <li>
                <a
                  href="/#how-it-works"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/#how-it-works');
                  }}
                  className="hover:text-slate-950 transition-colors"
                >
                  How It Works
                </a>
              </li>
              <li>
                <a
                  href="/daily-hub"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/daily-hub');
                  }}
                  className="hover:text-slate-950 transition-colors"
                >
                  Daily Hub
                </a>
              </li>
              <li>
                <a
                  href="/leads"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/leads');
                  }}
                  className="hover:text-slate-950 transition-colors"
                >
                  Leads
                </a>
              </li>
              <li>
                <a
                  href="/proposals"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/proposals');
                  }}
                  className="hover:text-slate-950 transition-colors"
                >
                  Proposals &amp; Outreach
                </a>
              </li>
            </ul>
          </div>

          {/* Column 2: Account & Plans */}
          <div className="lg:col-span-3 space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-950">Account &amp; Plans</h3>
            <ul className="space-y-2 text-xs text-slate-600">
              <li>
                <a
                  href="/#pricing"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/#pricing');
                  }}
                  className="hover:text-slate-950 transition-colors"
                >
                  Pricing &amp; Lead Packs
                </a>
              </li>
              <li>
                <a
                  href="/profile"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/profile');
                  }}
                  className="hover:text-slate-950 transition-colors"
                >
                  Workspace Settings
                </a>
              </li>
              <li>
                {user ? (
                  <a
                    href="/profile"
                    onClick={(e) => {
                      e.preventDefault();
                      navigate('/profile');
                    }}
                    className="hover:text-slate-950 transition-colors"
                  >
                    Signed In ({user.tier})
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenAuth}
                    className="hover:text-slate-950 transition-colors cursor-pointer"
                  >
                    Sign In
                  </button>
                )}
              </li>
            </ul>
          </div>

          {/* Column 3: Legal & Help */}
          <div className="lg:col-span-2 space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-950">Legal &amp; Help</h3>
            <ul className="space-y-2 text-xs text-slate-600">
              <li>
                <a
                  href="/manual"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/manual');
                  }}
                  className="hover:text-slate-950 transition-colors"
                >
                  User Guide
                </a>
              </li>
              <li>
                <a
                  href="/privacy"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/privacy');
                  }}
                  className="hover:text-slate-950 transition-colors"
                >
                  Privacy Policy
                </a>
              </li>
              <li>
                <a
                  href="/terms"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/terms');
                  }}
                  className="hover:text-slate-950 transition-colors"
                >
                  Terms of Service
                </a>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Legal Line */}
        <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <div>© {new Date().getFullYear()} SignalDesk. All rights reserved.</div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <a
              href="/privacy"
              onClick={(e) => {
                e.preventDefault();
                navigate('/privacy');
              }}
              className="hover:text-slate-900"
            >
              Privacy
            </a>
            <span aria-hidden="true">·</span>
            <a
              href="/terms"
              onClick={(e) => {
                e.preventDefault();
                navigate('/terms');
              }}
              className="hover:text-slate-900"
            >
              Terms
            </a>
            <span aria-hidden="true">·</span>
            <a
              href="/manual"
              onClick={(e) => {
                e.preventDefault();
                navigate('/manual');
              }}
              className="hover:text-slate-900"
            >
              User Guide
            </a>
            {!isInstalled && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={onOpenInstall}
                  className="hover:text-slate-900 cursor-pointer"
                >
                  Install App
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
}
