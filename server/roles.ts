import type { UserProfile } from '../src/lib/types';

/** Comma-separated verified email allowlist for platform owners (server-only). */
export function getSuperAdminEmails(): string[] {
  return (process.env.SUPERADMIN_EMAILS || '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export function isSuperAdminEmail(email: string | undefined): boolean {
  const needle = (email || '').trim().toLowerCase();
  return Boolean(needle) && getSuperAdminEmails().includes(needle);
}

/** SuperAdmin authority comes from a verified session AND the server-side email allowlist. */
export function isSuperAdminUser(user: UserProfile | null | undefined): boolean {
  return Boolean(user) && isSuperAdminEmail(user?.email);
}
