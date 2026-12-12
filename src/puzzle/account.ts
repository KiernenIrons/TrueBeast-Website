import { useEffect } from 'react';
import type { User } from 'firebase/auth';
import { useAuth } from '@/contexts/AuthContext';
import { PUZZLE_API } from './api';
import { setAccountName, setAccountUnlock, setProfile, toAccountUnlock, type UnlockReply } from './settings';

let fetchedFor: string | null = null;

async function fetchUnlock(user: User) {
  const token = await user.getIdToken();
  const r = await fetch(`${PUZZLE_API}/api/puzzle-unlock`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(String(r.status));
  return toAccountUnlock(await r.json());
}

/** Keeps the puzzle profile in step with the site account: signed-in players use their TrueBeast username
 *  and get the special cursors they unlocked. */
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

/** Spend one of this account's cursor picks. Resolves with the unlocked id, or throws a readable error. */
export async function claimCursorUnlock(user: User, cursor: string) {
  const token = await user.getIdToken();
  const r = await fetch(`${PUZZLE_API}/api/puzzle-unlock`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ cursor }),
  });
  const d = await r.json().catch(() => ({})) as UnlockReply;
  if (r.status === 409) { if (d.cursors) setAccountUnlock(toAccountUnlock(d)); throw new Error(d.error || 'No cursor picks left.'); }
  if (!r.ok) throw new Error(d.error || 'Couldn\'t unlock that cursor. Try again.');
  setAccountUnlock(toAccountUnlock(d));
  setProfile({ cursor });
  return cursor;
}
