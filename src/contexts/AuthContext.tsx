import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { type User, getAdditionalUserInfo } from 'firebase/auth';
import { track, setAnalyticsUser } from '@/lib/analytics';
import { FirebaseDB } from '@/lib/firebase';
import { SITE_CONFIG } from '@/config';

export type AuthModalMode = 'signin' | 'register';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  /** True for the super admin and anyone granted at least one admin permission. */
  isAdmin: boolean;
  /** True while we're still checking whether the signed-in account is an admin. */
  adminLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name?: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Profile photo to show: the one uploaded on the site, else the sign-in provider's (Google). */
  photo: string | null;
  /** Username to show: display name, else the part of the email before @. */
  displayName: string;
  /** Re-read the account after changing the username or email. */
  refreshUser: () => Promise<void>;
  /** Show a just-saved (or removed) photo straight away, before Firestore echoes it back. */
  setLocalPhoto: (photo: string | null) => void;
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
  const [adminLoading, setAdminLoading] = useState(true);
  const [authModal, setAuthModal] = useState<AuthModalMode | null>(null);
  const [customPhoto, setCustomPhoto] = useState<string | null>(null);
  // Bumped after profile edits: the Firebase User object changes in place.
  const [, setVersion] = useState(0);

  useEffect(() => {
    setCustomPhoto(null);
    if (!user) return;
    let unsub = () => {};
    let retry = 0;
    const listen = () => {
      unsub = FirebaseDB.watchProfile(user.uid, (p, failed) => {
        if (failed) { retry = window.setTimeout(listen, 8000); return; }
        setCustomPhoto(p?.photo ?? null);
      });
    };
    listen();
    return () => { unsub(); window.clearTimeout(retry); };
  }, [user]);

  const refreshUser = useCallback(async () => {
    await user?.reload().catch(() => {});
    setVersion((v) => v + 1);
  }, [user]);

  // customPhoto: a data URL, "" = the user removed their photo (show none,
  // not even Google's), null = never set (use the sign-in provider's).
  const photo = customPhoto === '' ? null : customPhoto || user?.photoURL || null;
  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Account';

  useEffect(() => {
    const unsub = FirebaseDB.onAuthStateChanged((u) => {
      setUser(u);
      setAnalyticsUser(!!u);
      setLoading(false);
    });
    return unsub;
  }, []);

  // Work out whether this account may open the admin panel.
  useEffect(() => {
    let cancelled = false;
    const email = user?.email;
    if (loading) return;
    if (!email) { setIsAdmin(false); setAdminLoading(false); return; }
    if (email === SITE_CONFIG.email.adminEmail) { setIsAdmin(true); setAdminLoading(false); return; }
    setIsAdmin(false);
    setAdminLoading(true);
    FirebaseDB.getAdminRole(email)
      .then((role) => {
        const perms = (role?.permissions ?? {}) as Record<string, boolean>;
        if (!cancelled) setIsAdmin(Object.values(perms).some(Boolean));
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setAdminLoading(false); });
    return () => { cancelled = true; };
  }, [user, loading]);

  async function login(email: string, password: string) {
    await FirebaseDB.adminSignIn(email, password);
    track('sign_in', { label: 'email' });
  }

  async function register(email: string, password: string, name?: string) {
    await FirebaseDB.adminRegister(email, password);
    track('sign_up', { label: 'email' });
    if (name?.trim()) {
      await FirebaseDB.setDisplayName(name.trim()).catch(() => {});
    }
  }

  async function loginWithGoogle() {
    const cred = await FirebaseDB.googleSignIn();
    const isNew = cred ? getAdditionalUserInfo(cred)?.isNewUser : false;
    track(isNew ? 'sign_up' : 'sign_in', { label: 'google' });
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
      value={{ user, loading, isAdmin, adminLoading, login, register, loginWithGoogle, resetPassword, logout, photo, displayName, refreshUser, setLocalPhoto: setCustomPhoto, authModal, openAuth, closeAuth }}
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
