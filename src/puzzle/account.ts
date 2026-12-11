import { useEffect } from 'react';
import type { User } from 'firebase/auth';
import { useAuth } from '@/contexts/AuthContext';
import { PUZZLE_API } from './api';
import { setAccountName, setAccountUnlock, setProfile } from './settings';

let fetchedFor: string | null = null;

async function fetchUnlock(user: User) {
  const token = await user.getIdToken();
  const r = await fetch(`${PUZZLE_API}/api/puzzle-unlock`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(String(r.status));
  const d = await r.json() as { cursor: string | null; all?: boolean };
  return { cursor: d.cursor, all: !!d.all };
}

/** Keeps the puzzle profile in step with the site account: signed-in players use their TrueBeast username
 *  and get the one special cursor they unlocked. */
export function usePuzzleAccount() {
  const { user, displayName, loading } = useAuth();
  useEffect(() => {
    if (loading) return;
    setAccountName(user ? (displayName || user.displayName || user.email?.split('@')[0] || 'Player').slice(0, 24) : null);
  }, [user, displayName, loading]);
  useEffect(() => {
    if (loading) return;
    if (!user) { fetchedFor = null; return; }
    if (fetchedFor === user.uid) return;
    fetchedFor = user.uid;
    fetchUnlock(user).then(setAccountUnlock).catch(() => { fetchedFor = null; });
  }, [user, loading]);
}

/** Claim this account's one free cursor unlock. Resolves with the unlocked id, or throws a readable error. */
export async function claimCursorUnlock(user: User, cursor: string) {
  const token = await user.getIdToken();
  const r = await fetch(`${PUZZLE_API}/api/puzzle-unlock`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ cursor }),
  });
  const d = await r.json().catch(() => ({})) as { cursor?: string; error?: string };
  if (r.status === 409 && d.cursor) { setAccountUnlock({ cursor: d.cursor, all: false }); throw new Error(d.error || 'You\'ve already unlocked a cursor.'); }
  if (!r.ok || !d.cursor) throw new Error(d.error || 'Couldn\'t unlock that cursor. Try again.');
  setAccountUnlock({ cursor: d.cursor, all: false });
  setProfile({ cursor: d.cursor });
  return d.cursor;
}
