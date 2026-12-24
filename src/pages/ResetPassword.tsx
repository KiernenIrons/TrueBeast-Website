import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, KeyRound, Loader2, MailWarning } from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import { useAuth } from '@/contexts/AuthContext';
import { FirebaseDB } from '@/lib/firebase';

// The "Pick a new password" button in our reset email lands here
// (/reset-password?oobCode=…). The email itself comes from the email worker's
// /auth/reset, so nobody ever sees Firebase's own reset page.
export default function ResetPassword() {
  const [params] = useSearchParams();
  const code = params.get('oobCode') || '';
  const { openAuth, user } = useAuth();
  const [state, setState] = useState<'check' | 'form' | 'done' | 'bad'>('check');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!code) { setState('bad'); return; }
    FirebaseDB.checkResetCode(code).then((e) => { setEmail(e); setState('form'); }).catch(() => setState('bad'));
  }, [code]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (pw.length < 8) { setError('Use at least 8 characters.'); return; }
    if (pw !== pw2) { setError('The two passwords don\'t match.'); return; }
    setBusy(true);
    try {
      await FirebaseDB.finishReset(code, pw);
      setState('done');
    } catch (err) {
      const c = (err as { code?: string })?.code ?? '';
      setError(c === 'auth/weak-password' ? 'Pick a stronger password.'
        : c === 'auth/expired-action-code' || c === 'auth/invalid-action-code' ? 'This link has expired. Ask for a new one.'
          : 'Couldn\'t save it right now. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const input = 'w-full glass !rounded-xl px-4 py-3 text-sm text-white placeholder-gray-500 focus:outline-none focus:!border-orange-400/70';

  return (
    <PageLayout title="Reset your password | TrueBeast" description="Pick a new password for your TrueBeast account.">
      <section className="max-w-md mx-auto px-5 sm:px-8 py-16 sm:py-24">
        <div className="glass rounded-2xl p-7 sm:p-8">
          {state === 'check' && (
            <div className="text-center">
              <Loader2 className="w-10 h-10 mx-auto text-orange-300 animate-spin" />
              <h1 className="font-display text-3xl font-bold uppercase text-white mt-5">Checking your link…</h1>
            </div>
          )}

          {state === 'form' && (
            <>
              <div className="w-12 h-12 rounded-xl bg-orange-500/15 grid place-items-center mb-4"><KeyRound className="w-6 h-6 text-orange-300" /></div>
              <h1 className="font-display text-3xl font-bold uppercase text-white">Pick a new password</h1>
              <p className="text-gray-400 text-sm mt-2">For <span className="text-white break-all">{email}</span></p>
              <form onSubmit={submit} className="flex flex-col gap-3 mt-6">
                <div>
                  <label htmlFor="rp1" className="block text-sm font-medium text-gray-300 mb-1.5">New password</label>
                  <input id="rp1" type="password" className={input} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" minLength={8} required autoFocus />
                </div>
                <div>
                  <label htmlFor="rp2" className="block text-sm font-medium text-gray-300 mb-1.5">Type it again</label>
                  <input id="rp2" type="password" className={input} value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" minLength={8} required />
                </div>
                {error && <p className="text-sm text-red-300">{error}</p>}
                <button type="submit" disabled={busy} className="btn-primary rounded-xl mt-1">
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />} Save new password
                </button>
              </form>
            </>
          )}

          {state === 'done' && (
            <div className="text-center">
              <div className="w-14 h-14 mx-auto rounded-full bg-orange-500/15 border border-orange-400/30 grid place-items-center">
                <Check className="w-7 h-7 text-orange-300" />
              </div>
              <h1 className="font-display text-3xl font-bold uppercase text-white mt-5">Password changed</h1>
              <p className="text-gray-400 mt-2">Sign in with your new password.</p>
              <div className="flex flex-wrap justify-center gap-2 mt-6">
                {user ? <Link to="/account" className="btn-primary rounded-xl">Go to my account</Link>
                  : <button onClick={() => openAuth('signin')} className="btn-primary rounded-xl">Sign in</button>}
              </div>
            </div>
          )}

          {state === 'bad' && (
            <div className="text-center">
              <MailWarning className="w-10 h-10 mx-auto text-violet-300" />
              <h1 className="font-display text-3xl font-bold uppercase text-white mt-5">This link has expired</h1>
              <p className="text-gray-400 mt-2">Reset links work for 1 hour and only once. Ask for a new one from the sign-in window ("Forgot password?").</p>
              <div className="flex flex-wrap justify-center gap-2 mt-6">
                <button onClick={() => openAuth('signin')} className="btn-primary rounded-xl">Open sign in</button>
              </div>
            </div>
          )}
        </div>
      </section>
    </PageLayout>
  );
}
