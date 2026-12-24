import { useEffect, useState, type FormEvent } from 'react';
import ThemeLogo from '@/components/brand/ThemeLogo';
import { X, Loader2, Mail } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';

// ---------------------------------------------------------------------------
// Site-wide sign in / create account dialog. Opened from the header (or any
// page) with useAuth().openAuth('signin' | 'register').
// ---------------------------------------------------------------------------

function friendlyError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-login-credentials':
      return 'That email and password don’t match an account.';
    case 'auth/email-already-in-use':
      return 'There’s already an account with that email. Try signing in.';
    case 'auth/weak-password':
      return 'Use a password with at least 6 characters.';
    case 'auth/invalid-email':
      return 'That doesn’t look like a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a minute and try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return '';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google window. Allow pop-ups and try again.';
    case 'auth/operation-not-allowed':
      return 'This sign-in method isn’t switched on yet.';
    default:
      return 'Something went wrong. Please try again.';
  }
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4" aria-hidden="true">
      <path fill="#EA4335" d="M12 10.2v3.9h5.4c-.24 1.4-1.66 4.1-5.4 4.1-3.25 0-5.9-2.7-5.9-6s2.65-6 5.9-6c1.85 0 3.1.79 3.8 1.47l2.6-2.5C16.76 3.6 14.6 2.6 12 2.6 6.8 2.6 2.6 6.8 2.6 12s4.2 9.4 9.4 9.4c5.43 0 9.02-3.81 9.02-9.18 0-.62-.07-1.09-.15-1.56H12z" />
    </svg>
  );
}

const inputCls =
  'w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm placeholder:text-gray-500 focus:outline-none focus:border-orange-400/70 transition-colors';
const labelCls = 'text-gray-300 text-xs font-semibold uppercase tracking-wider block mb-1.5';

export default function AuthModal() {
  const { authModal, closeAuth, openAuth, login, register, loginWithGoogle, resetPassword } = useAuth();
  const mode = authModal;

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  // Reset messages when the dialog opens or switches mode.
  useEffect(() => {
    setError('');
    setNotice('');
    setPassword('');
  }, [mode]);

  useEffect(() => {
    if (!mode) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeAuth(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, closeAuth]);

  if (!mode) return null;
  const isRegister = mode === 'register';

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      if (isRegister) await register(email.trim(), password, name);
      else await login(email.trim(), password);
      closeAuth();
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogle() {
    setError('');
    setNotice('');
    try {
      await loginWithGoogle();
      closeAuth();
    } catch (err) {
      setError(friendlyError(err));
    }
  }

  async function handleReset() {
    setError('');
    if (!email.trim()) {
      setError('Type your email above first, then hit “Forgot password?” again.');
      return;
    }
    try {
      await resetPassword(email.trim());
      setNotice('If there\'s an account for that email, a TrueBeast email with a reset link is on its way. Check your inbox (and spam).');
    } catch (err) {
      setError(friendlyError(err));
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" onClick={closeAuth}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-title"
        className="auth-panel relative rounded-2xl p-7 sm:p-8 w-full max-w-sm shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={closeAuth}
          aria-label="Close"
          className="absolute top-4 right-4 text-gray-400 hover:text-white transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        <ThemeLogo kind="tb" alt="" className="w-11 h-11 mb-4" />
        <h2 id="auth-title" className="font-display text-3xl text-white leading-none">
          {isRegister ? 'Create your account' : 'Welcome back'}
        </h2>
        <p className="text-gray-400 text-sm mt-2 mb-6">
          {isRegister
            ? 'See your orders and support tickets in one place.'
            : 'Sign in to see your orders and tickets.'}
        </p>

        <button
          type="button"
          onClick={handleGoogle}
          className="w-full flex items-center justify-center gap-2.5 rounded-xl py-3 text-sm font-semibold bg-white text-[#1a0c08] hover:bg-gray-100 transition-colors"
        >
          <GoogleMark />
          Continue with Google
        </button>

        <div className="flex items-center gap-3 my-5 text-xs text-gray-500 uppercase tracking-wider">
          <span className="h-px flex-1 bg-white/10" />or<span className="h-px flex-1 bg-white/10" />
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          {isRegister && (
            <div>
              <label htmlFor="auth-name" className={labelCls}>Name</label>
              <input id="auth-name" type="text" value={name} onChange={(e) => setName(e.target.value)}
                placeholder="What should we call you?" autoComplete="name" className={inputCls} />
            </div>
          )}
          <div>
            <label htmlFor="auth-email" className={labelCls}>Email</label>
            <input id="auth-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com" required autoFocus autoComplete="email" className={inputCls} />
          </div>
          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="auth-password" className={labelCls}>Password</label>
              {!isRegister && (
                <button type="button" onClick={handleReset} className="text-xs text-orange-300 hover:text-orange-200 mb-1.5">
                  Forgot password?
                </button>
              )}
            </div>
            <input id="auth-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
              placeholder={isRegister ? 'At least 6 characters' : '••••••••'}
              required minLength={6} autoComplete={isRegister ? 'new-password' : 'current-password'} className={inputCls} />
          </div>

          {error && <p className="text-red-400 text-sm" role="alert">{error}</p>}
          {notice && (
            <p className="text-sm text-orange-200 flex items-start gap-2" role="status">
              <Mail className="w-4 h-4 mt-0.5 shrink-0" />{notice}
            </p>
          )}

          <button type="submit" disabled={busy} className="btn-primary w-full rounded-xl mt-1 disabled:opacity-60">
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            {isRegister ? 'Create account' : 'Sign in'}
          </button>
        </form>

        <p className="text-sm text-gray-400 text-center mt-6">
          {isRegister ? 'Already have an account?' : 'New here?'}{' '}
          <button
            type="button"
            onClick={() => openAuth(isRegister ? 'signin' : 'register')}
            className="font-semibold text-orange-300 hover:text-orange-200"
          >
            {isRegister ? 'Sign in' : 'Create an account'}
          </button>
        </p>
      </div>
    </div>
  );
}
