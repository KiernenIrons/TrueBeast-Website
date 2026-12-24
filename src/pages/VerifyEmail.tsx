import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, Loader2, MailWarning } from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import { useAuth } from '@/contexts/AuthContext';
import { checkVerifyCode, refreshVerified } from '@/lib/verifyEmail';

// The "Or confirm with one tap" button in our confirmation email lands here
// (/verify-email?t=<ticket>&c=<code>). Works on any device, signed in or not.
export default function VerifyEmail() {
  const [params] = useSearchParams();
  const { user } = useAuth();
  const [state, setState] = useState<'busy' | 'ok' | 'err'>('busy');
  const [error, setError] = useState('');
  const [changed, setChanged] = useState('');
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const t = params.get('t') || '';
    const c = params.get('c') || '';
    if (!t || !c) { setState('err'); setError('This link is missing its code. Send a new one from your account.'); return; }
    checkVerifyCode(t, c)
      .then(async (r) => { if (r.changed) setChanged(r.email); await refreshVerified(user); setState('ok'); })
      .catch((e) => { setState('err'); setError(e instanceof Error ? e.message : 'That link didn\'t work.'); });
  }, [params, user]);

  return (
    <PageLayout title="Confirm your email | TrueBeast" description="Confirm the email on your TrueBeast account.">
      <section className="max-w-xl mx-auto px-5 sm:px-8 py-16 sm:py-24">
        <div className="glass rounded-2xl p-8 text-center">
          {state === 'busy' && (
            <>
              <Loader2 className="w-10 h-10 mx-auto text-orange-300 animate-spin" />
              <h1 className="font-display text-3xl font-bold uppercase text-white mt-5">Confirming…</h1>
            </>
          )}
          {state === 'ok' && (
            <>
              <div className="w-14 h-14 mx-auto rounded-full bg-orange-500/15 border border-orange-400/30 grid place-items-center">
                <Check className="w-7 h-7 text-orange-300" />
              </div>
              <h1 className="font-display text-3xl font-bold uppercase text-white mt-5">{changed ? 'Email changed' : 'Email confirmed'}</h1>
              <p className="text-gray-400 mt-2">
                {changed ? <>Your TrueBeast account now uses <span className="text-white">{changed}</span>. Sign in with it from now on.</> : 'You\'re all set. Your merch orders now show in your account.'}
              </p>
              <div className="flex flex-wrap justify-center gap-2 mt-6">
                <Link to="/account#orders" className="btn-primary rounded-xl">See my orders</Link>
                <Link to="/merch" className="btn-secondary rounded-xl">Visit the store</Link>
              </div>
            </>
          )}
          {state === 'err' && (
            <>
              <MailWarning className="w-10 h-10 mx-auto text-violet-300" />
              <h1 className="font-display text-3xl font-bold uppercase text-white mt-5">That didn't work</h1>
              <p className="text-gray-400 mt-2">{error}</p>
              <div className="flex flex-wrap justify-center gap-2 mt-6">
                <Link to="/account#orders" className="btn-primary rounded-xl">Go to my account</Link>
              </div>
            </>
          )}
        </div>
      </section>
    </PageLayout>
  );
}
