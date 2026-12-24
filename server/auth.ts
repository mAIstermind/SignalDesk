import crypto from 'node:crypto';
import type { ApiRequest } from './http';
import {
  findUserById,
  getStoredAdminHash,
  setStoredAdminHashIfUnset,
  upsertUserByEmail,
} from './teable';
import type { UserProfile } from '../src/lib/types';
import { isSuperAdminEmail } from './roles';

// Ephemeral in-memory fallback if SESSION_SECRET is unset (never hardcoded, never written to disk)
const SIGNING_SECRET =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

export interface SessionPayload {
  userId: string;
  email: string;
  isAdmin: boolean;
  exp: number;
}

interface PendingOtp {
  codeHash: string;
  expiresAt: number;
  attempts: number;
}

const pendingOtps = new Map<string, PendingOtp>();

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const pad = input.length % 4 === 0 ? '' : '='.repeat(4 - (input.length % 4));
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/') + pad;
  return Buffer.from(b64, 'base64').toString('utf-8');
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>): string {
  const full: SessionPayload = {
    ...payload,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 days
  };
  const body = base64UrlEncode(JSON.stringify(full));
  const sig = base64UrlEncode(
    crypto.createHmac('sha256', SIGNING_SECRET).update(body).digest()
  );
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;

  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', SIGNING_SECRET).update(body).digest()
  );
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(base64UrlDecode(body)) as SessionPayload;
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: ApiRequest): string | undefined {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return undefined;
  return auth.slice(7).trim();
}

export async function resolveAuthContext(req: ApiRequest): Promise<{
  session: SessionPayload | null;
  user: UserProfile | null;
  isAdmin: boolean;
}> {
  const token = extractBearerToken(req);
  const session = verifySessionToken(token);
  if (!session) {
    return { session: null, user: null, isAdmin: false };
  }
  const user = await findUserById(session.userId);
  if (!user) {
    return { session: null, user: null, isAdmin: false };
  }
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const isAdmin =
    session.isAdmin || (Boolean(adminEmail) && user.email.toLowerCase() === adminEmail);
  return {
    session,
    user: { ...user, is_admin: isAdmin, is_super_admin: isSuperAdminEmail(user.email) },
    isAdmin,
  };
}

export function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// ============================================================================
// ADMIN CREDENTIAL HASHING (scrypt) & ENV OVERRIDE
// ============================================================================

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasswordHash(password: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function getAdminSetupStatus(): {
  hasEnvPasscode: boolean;
  isClaimed: boolean;
  needsBootstrap: boolean;
} {
  const hasEnvPasscode = Boolean(process.env.ADMIN_PASSCODE?.trim());
  const isClaimed = Boolean(getStoredAdminHash());
  return {
    hasEnvPasscode,
    isClaimed,
    needsBootstrap: !hasEnvPasscode && !isClaimed,
  };
}

export function verifyAdminPasscode(passcode: string): boolean {
  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  if (envPasscode) {
    return timingSafeEquals(passcode, envPasscode);
  }
  const storedHash = getStoredAdminHash();
  if (!storedHash) return false;
  return verifyPasswordHash(passcode, storedHash);
}

export function claimAdminPasscode(passcode: string): { ok: boolean; error?: string } {
  if (process.env.ADMIN_PASSCODE?.trim()) {
    return { ok: false, error: 'Admin passcode is managed via environment configuration.' };
  }
  if (passcode.length < 8) {
    return { ok: false, error: 'Choose an admin passcode of at least 8 characters.' };
  }
  const hashed = hashPassword(passcode);
  const saved = setStoredAdminHashIfUnset(hashed);
  if (!saved) {
    return { ok: false, error: 'Admin access has already been claimed. Sign in instead.' };
  }
  return { ok: true };
}

// ============================================================================
// PASSWORDLESS OTP VIA RESEND
// ============================================================================

export async function issueOtpCode(email: string): Promise<{
  sentViaResend: boolean;
  previewCode?: string;
}> {
  const normalized = email.trim().toLowerCase();
  const code = String(crypto.randomInt(100000, 999999));
  const codeHash = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(`${normalized}:${code}`)
    .digest('hex');

  pendingOtps.set(normalized, {
    codeHash,
    expiresAt: Date.now() + 1000 * 60 * 10, // 10 minutes
    attempts: 0,
  });

  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: 'SignalDesk <onboarding@resend.dev>',
        to: [normalized],
        subject: `Your SignalDesk sign-in code: ${code}`,
        html: `<p>Enter this 6-digit code to sign in to SignalDesk:</p><h2 style="font-family:monospace;letter-spacing:4px;">${code}</h2><p>This code expires in 10 minutes.</p>`,
      }),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Resend email delivery failed (${res.status}): ${errBody.slice(0, 180)}`);
    }
    return { sentViaResend: true };
  }

  // Preview fallback when RESEND_API_KEY is not configured
  return { sentViaResend: false, previewCode: code };
}

export async function verifyOtpCode(
  email: string,
  code: string
): Promise<{ ok: boolean; user?: UserProfile; token?: string; error?: string }> {
  const normalized = email.trim().toLowerCase();
  const entry = pendingOtps.get(normalized);
  if (!entry) {
    return { ok: false, error: 'No active verification code found. Request a new code.' };
  }
  if (entry.expiresAt < Date.now()) {
    pendingOtps.delete(normalized);
    return { ok: false, error: 'Verification code expired. Request a new code.' };
  }
  if (entry.attempts >= 5) {
    pendingOtps.delete(normalized);
    return { ok: false, error: 'Too many incorrect attempts. Request a new code.' };
  }

  entry.attempts += 1;
  const candidateHash = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(`${normalized}:${code.trim()}`)
    .digest('hex');

  if (!timingSafeEquals(candidateHash, entry.codeHash)) {
    return { ok: false, error: 'Invalid verification code.' };
  }

  pendingOtps.delete(normalized);

  const user = await upsertUserByEmail(normalized);
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const isAdmin = Boolean(adminEmail) && normalized === adminEmail;
  const token = signSessionToken({
    userId: user.id,
    email: user.email,
    isAdmin,
  });

  return {
    ok: true,
    user: { ...user, is_admin: isAdmin, is_super_admin: isSuperAdminEmail(user.email) },
    token,
  };
}

// ============================================================================
// SAFE URL VALIDATION (blocks javascript:, data:text/html, etc.)
// ============================================================================

export function isSafeHttpUrl(url: string): boolean {
  if (!url) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeLogoUrl(url: string): boolean {
  if (!url) return true;
  if (/^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(url)) {
    return url.length <= 600_000;
  }
  return isSafeHttpUrl(url);
}
