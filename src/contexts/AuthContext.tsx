import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { type User } from 'firebase/auth';
import { FirebaseDB } from '@/lib/firebase';
import { SITE_CONFIG } from '@/config';

export type AuthModalMode = 'signin' | 'register';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  /** True for the super admin and anyone granted at least one admin permission. */
  isAdmin: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name?: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  /** The site-wide sign-in / create-account dialog. */
  authModal: AuthModalMode | null;
  openAuth: (mode?: AuthModalMode) => void;
  closeAuth: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authModal, setAuthModal] = useState<AuthModalMode | null>(null);

  useEffect(() => {
    const unsub = FirebaseDB.onAuthStateChanged((u) => {
      setUser(u);
      setLoading(false);
    });
    return unsub;
  }, []);

  // Work out whether this account may open the admin panel.
  useEffect(() => {
    let cancelled = false;
    const email = user?.email;
    if (!email) { setIsAdmin(false); return; }
    if (email === SITE_CONFIG.email.adminEmail) { setIsAdmin(true); return; }
    setIsAdmin(false);
    FirebaseDB.getAdminRole(email)
      .then((role) => {
        const perms = (role?.permissions ?? {}) as Record<string, boolean>;
        if (!cancelled) setIsAdmin(Object.values(perms).some(Boolean));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user]);

  async function login(email: string, password: string) {
    await FirebaseDB.adminSignIn(email, password);
  }

  async function register(email: string, password: string, name?: string) {
    await FirebaseDB.adminRegister(email, password);
    if (name?.trim()) {
      await FirebaseDB.setDisplayName(name.trim()).catch(() => {});
    }
  }

  async function loginWithGoogle() {
    await FirebaseDB.googleSignIn();
  }

  async function resetPassword(email: string) {
    await FirebaseDB.sendPasswordReset(email);
  }

  async function logout() {
    await FirebaseDB.adminSignOut();
  }

  const openAuth = useCallback((mode: AuthModalMode = 'signin') => setAuthModal(mode), []);
  const closeAuth = useCallback(() => setAuthModal(null), []);

  return (
    <AuthContext.Provider
      value={{ user, loading, isAdmin, login, register, loginWithGoogle, resetPassword, logout, authModal, openAuth, closeAuth }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
