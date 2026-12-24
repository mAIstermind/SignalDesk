import { Menu, X } from 'lucide-react';
import { useState } from 'react';
import type { UserProfile } from '../lib/types';

interface NavbarProps {
  currentPath: string;
  navigate: (to: string) => void;
  user: UserProfile | null;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  onOpenAuth: () => void;
  onSignOut: () => void;
}

const BASE_navItems = [
  { label: 'Overview', path: '/' },
  { label: 'Daily Hub', path: '/daily-hub' },
  { label: 'Marketplace', path: '/leads' },
  { label: 'Proposals', path: '/proposals' },
];

export function Navbar({
  currentPath,
  navigate,
  user,
  isAdmin,
  isSuperAdmin,
  onOpenAuth,
  onSignOut,
}: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const navItems = [
    ...BASE_navItems,
    ...(isAdmin ? [{ label: 'Admin', path: '/admin' }] : []),
    ...(isSuperAdmin ? [{ label: 'SuperAdmin', path: '/superadmin' }] : []),
  ];

  const isActive = (path: string) => {
    if (path === '/') return currentPath === '/';
    return currentPath === path || currentPath.startsWith(`${path}/`);
  };

  return (
    <header className="no-print sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            navigate('/');
          }}
          className="font-display text-lg font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded"
        >
          SignalDesk
        </a>

        {/* Zone 2: 5 concise single-line text navigation links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
        >
          {navItems.map((item) => {
            const active = isActive(item.path);
            return (
              <a
                key={item.path}
                href={item.path}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(item.path);
                }}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
                  active
                    ? 'text-slate-950 border-blue-700'
                    : 'border-transparent hover:text-slate-950 hover:border-slate-300'
                }`}
              >
                {item.label}
              </a>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center gap-3 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => navigate('/profile')}
              className="hidden sm:inline-flex items-center px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
            >
              {isSuperAdmin ? 'SuperAdmin' : isAdmin ? 'Admin Account' : `${user.tier} Plan`}
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="hidden sm:inline-flex items-center px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
            >
              Sign In
            </button>
          )}

          <button
            type="button"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center w-10 h-10 text-slate-700 hover:text-slate-950 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="md:hidden bg-white border-b border-slate-200 px-4 py-4 space-y-2">
          {navItems.map((item) => (
            <a
              key={item.path}
              href={item.path}
              onClick={(e) => {
                e.preventDefault();
                setMobileOpen(false);
                navigate(item.path);
              }}
              className={`block py-2.5 px-3 rounded-md text-sm font-medium ${
                isActive(item.path)
                  ? 'bg-slate-100 text-slate-950'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-950'
              }`}
            >
              {item.label}
            </a>
          ))}
          <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
            {user ? (
              <>
                <span className="text-xs text-slate-500 truncate max-w-[180px]">{user.email}</span>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onSignOut();
                  }}
                  className="px-3 py-2 text-xs font-semibold text-slate-700 hover:text-slate-950"
                >
                  Sign Out
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onOpenAuth();
                }}
                className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800"
              >
                Sign In with Email Code
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
