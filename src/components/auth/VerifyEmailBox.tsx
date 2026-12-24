import { useEffect, useRef, useState } from 'react';
import { Loader2, MailCheck, Check } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { savedTicket, sendVerifyCode, checkVerifyCode, refreshVerified } from '@/lib/verifyEmail';

/**
 * "Confirm your email" box: sends our 6-digit code email and takes the code.
 * Used in Account → Orders and Account → Security. `title`/`blurb` let each
 * place say why it matters.
 */
export default function VerifyEmailBox({ title, blurb, onVerified, compact }: {
  title?: string; blurb?: string; onVerified?: () => void; compact?: boolean;
}) {
  const { user } = useAuth();
  const [ticket, setTicket] = useState<string | null>(() => (user ? savedTicket(user.uid) : null));
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'send' | 'check' | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [done, setDone] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { if (ticket) input.current?.focus(); }, [ticket]);

  if (!user) return null;

  const finish = async () => {
    await refreshVerified(user);
    setDone(true);
    onVerified?.();
  };

  const send = async () => {
    setBusy('send'); setMsg(null);
    try {
      const r = await sendVerifyCode(user);
      if (r.verified) return finish();
      setTicket(savedTicket(user.uid));
      setCode('');
      setMsg({ kind: 'ok', text: `Code sent to ${user.email}. It can take a minute to arrive.` });
    } catch (e) {
      setMsg({ kind: 'err', text: e instanceof Error ? e.message : 'Couldn\'t send the email.' });
    } finally {
      setBusy(null);
    }
  };

  const check = async (value = code) => {
    if (!ticket || value.length !== 6) return;
    setBusy('check'); setMsg(null);
    try {
      await checkVerifyCode(ticket, value);
      await finish();
    } catch (e) {
      setMsg({ kind: 'err', text: e instanceof Error ? e.message : 'That code didn\'t work.' });
    } finally {
      setBusy(null);
    }
  };

  if (done) {
    return (
      <div className={`${compact ? '' : 'glass rounded-2xl p-6'} flex items-center gap-2 text-orange-300 font-semibold`}>
        <Check className="w-5 h-5" /> Email confirmed
      </div>
    );
  }

  return (
    <div className={compact ? 'space-y-3' : 'glass rounded-2xl p-6 sm:p-7 space-y-4'}>
      {(title || blurb) && (
        <div>
          {title && <p className="text-white font-semibold">{title}</p>}
          {blurb && <p className="text-gray-400 text-sm mt-1.5 leading-relaxed">{blurb}</p>}
        </div>
      )}

      {ticket ? (
        <form onSubmit={(e) => { e.preventDefault(); check(); }} className="flex flex-wrap items-center gap-2">
          <input
            ref={input}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, '').slice(0, 6);
              setCode(v);
              if (v.length === 6) check(v);
            }}
            placeholder="6-digit code"
            aria-label="6-digit code from the email"
            className="w-44 px-4 py-3 rounded-xl bg-white/5 border border-white/15 text-white text-lg tracking-[0.35em] font-semibold placeholder:tracking-normal placeholder:text-sm placeholder:font-normal placeholder:text-gray-500 focus:outline-none focus:border-orange-400"
          />
          <button type="submit" disabled={busy !== null || code.length !== 6} className="btn-primary rounded-xl">
            {busy === 'check' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Confirm
          </button>
          <button type="button" onClick={send} disabled={busy !== null} className="text-sm text-gray-400 hover:text-white px-2">
            {busy === 'send' ? 'Sending…' : 'Send a new code'}
          </button>
        </form>
      ) : (
        <button onClick={send} disabled={busy !== null} className="btn-primary rounded-xl">
          {busy === 'send' ? <Loader2 className="w-4 h-4 animate-spin" /> : <MailCheck className="w-4 h-4" />} Email me a code
        </button>
      )}

      {msg && <p className={`text-sm ${msg.kind === 'ok' ? 'text-gray-400' : 'text-red-300'}`}>{msg.text}</p>}
    </div>
  );
}
