import type { User } from 'firebase/auth';
import { SITE_CONFIG } from '@/config';

/**
 * Our own email confirmation (Dec 2026), replacing Firebase's plain
 * "Verify your email" message that came from firebaseapp.com and went to spam.
 * The email worker (cloudflare-worker/email-proxy.js, /verify/*) sends a
 * TrueBeast-branded email with a 6-digit code + a one-tap link
 * (/verify-email?t=…&c=…), and marks the account verified when it checks out.
 * The signed ticket is kept in sessionStorage so the code box survives a reload.
 */
const BASE = SITE_CONFIG.email.workerUrl.replace(/\/+$/, '');
const KEY = 'tb-verify-ticket';

export function savedTicket(uid: string): string | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    return s && s.uid === uid && s.until > Date.now() ? s.ticket : null;
  } catch {
    return null;
  }
}

/** Emails a code. Returns true if the account turned out to be verified already. */
export async function sendVerifyCode(user: User): Promise<{ verified: boolean }> {
  const token = await user.getIdToken();
  const r = await fetch(`${BASE}/verify/send`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Couldn\'t send the email right now.');
  if (j.verified) return { verified: true };
  try { sessionStorage.setItem(KEY, JSON.stringify({ uid: user.uid, ticket: j.ticket, until: Date.now() + 29 * 60 * 1000 })); } catch { /* ignore */ }
  return { verified: false };
}

/** Checks a code (or the one in the email's link). Throws with a friendly message.
 * `changed` is set when the ticket was for an email change (Account → Security). */
export async function checkVerifyCode(ticket: string, code: string): Promise<{ changed: boolean; email: string }> {
  const r = await fetch(`${BASE}/verify/check`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticket, code }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.verified) throw new Error(j.error || 'That code didn\'t work.');
  try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
  return { changed: !!j.changed, email: j.email || '' };
}

/** After a code checks out: refresh the signed-in user so emailVerified is true everywhere. */
export async function refreshVerified(user: User | null) {
  if (!user) return;
  await user.reload().catch(() => {});
  await user.getIdToken(true).catch(() => {});
}
