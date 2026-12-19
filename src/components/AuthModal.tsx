import { X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { requestOtp, setAuthToken, verifyOtp } from '../lib/api';
import type { UserProfile } from '../lib/types';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (user: UserProfile, isAdmin: boolean) => void;
  navigate: (to: string) => void;
}

export function AuthModal({ open, onClose, onAuthenticated, navigate }: AuthModalProps) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [previewCode, setPreviewCode] = useState<string | null>(null);
  const [sentViaResend, setSentViaResend] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  async function handleRequestCode(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await requestOtp(email);
      setSentViaResend(res.sentViaResend);
      setPreviewCode(res.previewCode || null);
      setStep('code');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send sign-in code.');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyCode(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await verifyOtp(email, code);
      setAuthToken(res.token);
      onAuthenticated(res.user, res.isAdmin);
      setStep('email');
      setCode('');
      setPreviewCode(null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h2 id="auth-modal-title" className="font-display text-xl font-bold text-slate-950">
              {step === 'email' ? 'Sign in to SignalDesk' : 'Enter verification code'}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {step === 'email'
                ? 'Passwordless 6-digit email sign-in. New accounts start on the Free tier.'
                : sentViaResend
                  ? `We emailed a 6-digit code to ${email}.`
                  : `Enter the 6-digit code issued for ${email}.`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign-in dialog"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-md">
            {error}
          </div>
        )}

        {step === 'email' ? (
          <form onSubmit={handleRequestCode} className="space-y-4">
            <div>
              <label htmlFor="otp-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Work Email
              </label>
              <input
                id="otp-email"
                type="email"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="alex@northbounddigital.com"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-md text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-700 focus:border-blue-700"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-60 transition-colors"
            >
              {loading ? 'Sending code...' : 'Send 6-Digit Code'}
            </button>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>Managing internal leads?</span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigate('/admin');
                }}
                className="font-semibold text-slate-900 hover:underline"
              >
                Open Admin Console
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleVerifyCode} className="space-y-4">
            {previewCode && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700 flex items-center justify-between gap-3">
                <span>
                  Preview code (Resend not configured):{' '}
                  <strong className="font-mono text-sm text-slate-950 tracking-wider">
                    {previewCode}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setCode(previewCode)}
                  className="text-blue-700 font-semibold hover:underline whitespace-nowrap shrink-0"
                >
                  Fill Code
                </button>
              </div>
            )}

            <div>
              <label htmlFor="otp-code" className="block text-xs font-semibold text-slate-700 mb-1.5">
                6-Digit Verification Code
              </label>
              <input
                id="otp-code"
                type="text"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                autoFocus
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                className="w-full px-3.5 py-2.5 font-mono text-base tracking-[0.25em] bg-white border border-slate-300 rounded-md text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-700 focus:border-blue-700"
              />
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setStep('email');
                  setError('');
                }}
                className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={loading || code.length !== 6}
                className="flex-1 py-2.5 px-4 text-sm font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-60 transition-colors"
              >
                {loading ? 'Verifying...' : 'Verify & Continue'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
