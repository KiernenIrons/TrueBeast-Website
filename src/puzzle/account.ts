import { useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { setAccountName } from './settings';

/** Keeps the puzzle profile in step with the site account: signed-in players use their TrueBeast username. */
export function usePuzzleAccount() {
  const { user, displayName, loading } = useAuth();
  useEffect(() => {
    if (loading) return;
    setAccountName(user ? (displayName || user.displayName || user.email?.split('@')[0] || 'Player').slice(0, 24) : null);
  }, [user, displayName, loading]);
}
