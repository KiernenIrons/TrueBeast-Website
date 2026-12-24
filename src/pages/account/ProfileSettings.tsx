import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Camera, Check, KeyRound, Loader2, Mail, Trash2, UserRound } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { FirebaseDB } from '@/lib/firebase';
import PhotoCropper from '@/pages/account/PhotoCropper';
import VerifyEmailBox from '@/components/auth/VerifyEmailBox';
import { checkVerifyCode, refreshVerified } from '@/lib/verifyEmail';

// ---------------------------------------------------------------------------
// Profile & security on the Account page: photo, username, email, password.
// Photos are positioned/zoomed in PhotoCropper and saved as a small JPEG
// then saved to Firestore userProfiles/{uid} (see firestore.rules).
// Email and password changes need the current password (Firebase asks for a
// fresh sign-in). Google-only accounts manage those through Google.
// ---------------------------------------------------------------------------

const input =
  'w-full glass !rounded-xl px-4 py-3 text-sm text-white placeholder-gray-500 focus:outline-none focus:!border-orange-400/70';
const label = 'block text-sm font-medium text-gray-300 mb-1.5';

type Status = { kind: 'ok' | 'error'; text: string } | null;

function authError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
      return "That current password isn't right.";
    case 'auth/too-many-requests':
      return 'Too many tries. Wait a few minutes and try again.';
    case 'auth/email-already-in-use':
      return 'Another account already uses that email.';
    case 'auth/invalid-email':
      return "That doesn't look like an email address.";
    case 'auth/weak-password':
      return 'Pick a stronger password (at least 8 characters).';
    case 'auth/requires-recent-login':
      return 'For security, sign out and back in, then try again.';
    case 'auth/operation-not-allowed':
      return 'Email changes need the new address verified first. Check your inbox.';
    case 'permission-denied':
      return "Couldn't save. The site's database rules need updating (admin).";
    default:
      return (err as Error)?.message || 'Something went wrong. Try again.';
  }
}

function StatusLine({ status }: { status: Status }) {
  if (!status) return null;
  return (
    <p role="status" className={`text-sm mt-3 ${status.kind === 'ok' ? 'text-orange-300' : 'text-red-400'}`}>
      {status.kind === 'ok' && <Check className="inline w-4 h-4 mr-1 -mt-0.5" />}
      {status.text}
    </p>
  );
}

function Card({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="glass rounded-2xl p-6 sm:p-7">
      <h3 className="flex items-center gap-2.5 text-white font-semibold mb-5">
        <span className="text-orange-300">{icon}</span>
        {title}
      </h3>
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------

export function ProfileCard() {
  const { user, photo, displayName, refreshUser, setLocalPhoto } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(user?.displayName ?? '');
  const [busy, setBusy] = useState<'photo' | 'name' | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);

  const pickPhoto = (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    setStatus(null);
    if (!file.type.startsWith('image/')) { setStatus({ kind: 'error', text: 'Choose a picture file (JPG, PNG, GIF or WebP).' }); return; }
    if (file.size > 25 * 1024 * 1024) { setStatus({ kind: 'error', text: 'That picture is over 25 MB. Try a smaller one.' }); return; }
    setCropFile(file);
  };

  const savePhoto = async (dataUrl: string) => {
    setBusy('photo');
    try {
      await FirebaseDB.saveProfilePhoto(dataUrl);
      setLocalPhoto(dataUrl);
      setCropFile(null);
      setStatus({ kind: 'ok', text: 'Profile photo updated.' });
    } catch (err) {
      setCropFile(null);
      setStatus({ kind: 'error', text: authError(err) });
    } finally {
      setBusy(null);
    }
  };

  // Saves "" (no photo at all), so a Google picture doesn't come back either.
  const removePhoto = async () => {
    setBusy('photo');
    setStatus(null);
    try {
      await FirebaseDB.saveProfilePhoto('');
      setLocalPhoto('');
      setStatus({ kind: 'ok', text: 'Profile photo removed.' });
    } catch (err) {
      setStatus({ kind: 'error', text: authError(err) });
    } finally {
      setBusy(null);
    }
  };
  const saveName = async (e: FormEvent) => {
    e.preventDefault();
    const clean = name.trim().replace(/\s+/g, ' ');
    setStatus(null);
    if (clean.length < 2 || clean.length > 32) { setStatus({ kind: 'error', text: 'Usernames are 2 to 32 characters.' }); return; }
    setBusy('name');
    try {
      await FirebaseDB.setDisplayName(clean);
      await refreshUser();
      setName(clean);
      setStatus({ kind: 'ok', text: 'Username saved.' });
    } catch (err) {
      setStatus({ kind: 'error', text: authError(err) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card icon={<UserRound className="w-4.5 h-4.5" />} title="Profile">
      {cropFile && (
        <PhotoCropper file={cropFile} saving={busy === 'photo'} onCancel={() => setCropFile(null)} onSave={savePhoto} />
      )}
      <div className="flex flex-col sm:flex-row gap-6 sm:gap-8">
        <div className="flex sm:flex-col items-center gap-4 shrink-0">
          {photo ? (
            <img src={photo} alt="Your profile photo" referrerPolicy="no-referrer" className="w-24 h-24 rounded-2xl object-cover" />
          ) : (
            <span className="w-24 h-24 rounded-2xl bg-orange-500 text-[#1a0c08] text-4xl font-bold flex items-center justify-center">
              {displayName.charAt(0).toUpperCase()}
            </span>
          )}
          <div className="flex sm:flex-col gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="sr-only"
              id="profile-photo"
              onChange={(e) => pickPhoto(e.target.files?.[0])}
            />
            <button type="button" onClick={() => fileRef.current?.click()} disabled={busy === 'photo'} className="btn-secondary !py-2 !px-3.5 rounded-xl">
              {busy === 'photo' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
              Change photo
            </button>
            {photo && (
              <button type="button" onClick={removePhoto} disabled={busy === 'photo'} className="text-sm text-gray-400 hover:text-white inline-flex items-center justify-center gap-1.5 py-1">
                <Trash2 className="w-3.5 h-3.5" /> Remove
              </button>
            )}
          </div>
        </div>

        <form onSubmit={saveName} className="flex-1 min-w-0">
          <label htmlFor="username" className={label}>Username</label>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              id="username"
              className={input}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={displayName}
              maxLength={32}
              autoComplete="nickname"
            />
            <button type="submit" disabled={busy === 'name'} className="btn-primary rounded-xl shrink-0">
              {busy === 'name' && <Loader2 className="w-4 h-4 animate-spin" />} Save
            </button>
          </div>
          <p className="text-xs text-gray-500 mt-2">Shown on your account and next to your support tickets.</p>
          <StatusLine status={status} />
        </form>
      </div>
    </Card>
  );
}

export function EmailCard() {
  const { user } = useAuth();
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  // After sending: the ticket + address waiting for the 6-digit code.
  const [pending, setPending] = useState<{ ticket: string; email: string } | null>(null);
  const [code, setCode] = useState('');
  const { refreshUser } = useAuth();
  if (!user) return null;
  const canEdit = FirebaseDB.hasPassword(user);

  const confirm = async (value = code) => {
    if (!pending || value.length !== 6) return;
    setBusy(true); setStatus(null);
    try {
      const r = await checkVerifyCode(pending.ticket, value);
      await refreshVerified(user);
      await refreshUser?.();
      setStatus({ kind: 'ok', text: `Done! Your account email is now ${r.email || pending.email}. Sign in with it from now on.` });
      setPending(null); setCode('');
    } catch (err) {
      setStatus({ kind: 'error', text: authError(err) });
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setStatus(null);
    const next = email.trim();
    if (!next || next.toLowerCase() === user.email?.toLowerCase()) { setStatus({ kind: 'error', text: 'Enter a new email address.' }); return; }
    setBusy(true);
    try {
      const ticket = await FirebaseDB.changeEmail(pw, next);
      setPending({ ticket, email: next });
      setCode('');
      setStatus({ kind: 'ok', text: `We sent a 6-digit code to ${next}. Enter it below (or tap the button in that email) to finish.` });
      setEmail('');
      setPw('');
    } catch (err) {
      setStatus({ kind: 'error', text: authError(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card icon={<Mail className="w-4.5 h-4.5" />} title="Email">
      <p className="text-sm text-gray-400 mb-4">
        Current: <span className="text-white font-medium break-all">{user.email}</span>
        {!user.emailVerified && (
          <>
            {' '}· <span className="text-gray-400">not confirmed yet</span>
          </>
        )}
      </p>
      {!user.emailVerified && (
        <div className="mb-5"><VerifyEmailBox compact /></div>
      )}
      {canEdit && pending ? (
        <form onSubmit={(e) => { e.preventDefault(); confirm(); }} className="flex flex-col gap-3">
          <div>
            <label htmlFor="email-code" className={label}>Code sent to {pending.email}</label>
            <input id="email-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
              onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 6); setCode(v); if (v.length === 6) confirm(v); }}
              placeholder="6-digit code" className={`${input} !w-44 text-lg tracking-[0.35em] font-semibold placeholder:tracking-normal placeholder:text-sm placeholder:font-normal`} />
          </div>
          <div className="flex flex-wrap items-center gap-3 mt-1">
            <button type="submit" disabled={busy || code.length !== 6} className="btn-primary rounded-xl">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Confirm new email
            </button>
            <button type="button" onClick={() => { setPending(null); setStatus(null); }} className="text-sm text-gray-400 hover:text-white">Cancel</button>
          </div>
        </form>
      ) : canEdit ? (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <div>
            <label htmlFor="new-email" className={label}>New email</label>
            <input id="new-email" type="email" className={input} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </div>
          <div>
            <label htmlFor="email-pw" className={label}>Current password</label>
            <input id="email-pw" type="password" className={input} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" required />
          </div>
          <button type="submit" disabled={busy} className="btn-secondary rounded-xl self-start mt-1">
            {busy && <Loader2 className="w-4 h-4 animate-spin" />} Change email
          </button>
        </form>
      ) : (
        <p className="text-sm text-gray-400">You sign in with Google, so your email comes from your Google account.</p>
      )}
      <StatusLine status={status} />
    </Card>
  );
}

export function DeleteAccountCard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  if (!user) return null;
  const usesPassword = FirebaseDB.hasPassword(user);
  const ready = confirmText.trim().toUpperCase() === 'DELETE' && (!usesPassword || password.length > 0);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setStatus(null);
    try {
      await FirebaseDB.deleteAccount(usesPassword ? password : undefined);
      navigate('/', { replace: true });
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      setStatus({
        kind: 'error',
        text: code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request'
          ? 'The Google sign-in window was closed, so nothing was deleted.'
          : code === 'auth/user-mismatch'
            ? 'That was a different Google account. Pick the one you use here.'
            : authError(err).replace('current password', 'password'),
      });
      setBusy(false);
    }
  };

  return (
    <div className="glass rounded-2xl p-6 sm:p-7 !border-red-500/30">
      <h3 className="flex items-center gap-2.5 text-white font-semibold mb-2">
        <span className="text-red-400"><Trash2 className="w-4.5 h-4.5" /></span>
        Delete account
      </h3>
      <p className="text-sm text-gray-400 leading-relaxed">
        Removes your sign-in, username, profile photo and game saves for good. Support tickets you sent are kept so the
        conversation isn&apos;t lost, but they won&apos;t be linked to you anymore. Merch orders stay with Shopify for receipts and refunds.
      </p>
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="mt-5 inline-flex items-center gap-2 rounded-xl border border-red-500/40 px-4 py-2.5 text-sm font-semibold text-red-400 hover:bg-red-500/10 transition-colors">
          <Trash2 className="w-4 h-4" /> Delete my account
        </button>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-3 mt-5">
          <div>
            <label htmlFor="del-confirm" className={label}>Type DELETE to confirm</label>
            <input id="del-confirm" className={input} value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoComplete="off" />
          </div>
          {usesPassword ? (
            <div>
              <label htmlFor="del-pw" className={label}>Your password</label>
              <input id="del-pw" type="password" className={input} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            </div>
          ) : (
            <p className="text-sm text-gray-400">You&apos;ll be asked to sign in with Google once more to confirm it&apos;s you.</p>
          )}
          <div className="flex flex-wrap items-center gap-3 mt-1">
            <button type="submit" disabled={!ready || busy}
              className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />} Delete forever
            </button>
            <button type="button" onClick={() => { setOpen(false); setConfirmText(''); setPassword(''); setStatus(null); }} className="text-sm text-gray-400 hover:text-white">
              Cancel
            </button>
          </div>
        </form>
      )}
      <StatusLine status={status} />
    </div>
  );
}

export function PasswordCard() {
  const { user, resetPassword } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  if (!user) return null;
  const canEdit = FirebaseDB.hasPassword(user);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setStatus(null);
    if (next.length < 8) { setStatus({ kind: 'error', text: 'New password needs at least 8 characters.' }); return; }
    if (next !== confirm) { setStatus({ kind: 'error', text: "The new passwords don't match." }); return; }
    setBusy(true);
    try {
      await FirebaseDB.changePassword(current, next);
      setStatus({ kind: 'ok', text: 'Password changed.' });
      setCurrent(''); setNext(''); setConfirm('');
    } catch (err) {
      setStatus({ kind: 'error', text: authError(err) });
    } finally {
      setBusy(false);
    }
  };

  const forgot = async () => {
    if (!user.email) return;
    setStatus(null);
    try {
      await resetPassword(user.email);
      setStatus({ kind: 'ok', text: `Reset link sent to ${user.email}.` });
    } catch (err) {
      setStatus({ kind: 'error', text: authError(err) });
    }
  };

  return (
    <Card icon={<KeyRound className="w-4.5 h-4.5" />} title="Password">
      {canEdit ? (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <div>
            <label htmlFor="cur-pw" className={label}>Current password</label>
            <input id="cur-pw" type="password" className={input} value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
          </div>
          <div>
            <label htmlFor="new-pw" className={label}>New password</label>
            <input id="new-pw" type="password" className={input} value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={8} required />
          </div>
          <div>
            <label htmlFor="new-pw2" className={label}>Confirm new password</label>
            <input id="new-pw2" type="password" className={input} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" minLength={8} required />
          </div>
          <div className="flex flex-wrap items-center gap-4 mt-1">
            <button type="submit" disabled={busy} className="btn-secondary rounded-xl">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Change password
            </button>
            <button type="button" onClick={forgot} className="text-sm text-gray-400 hover:text-white">Forgot it?</button>
          </div>
        </form>
      ) : (
        <p className="text-sm text-gray-400">You sign in with Google, so there's no TrueBeast password. Your Google account's security settings cover it.</p>
      )}
      <StatusLine status={status} />
    </Card>
  );
}

