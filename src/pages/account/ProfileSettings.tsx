import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Camera, Check, KeyRound, Loader2, Mail, Trash2, UserRound } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { FirebaseDB } from '@/lib/firebase';

// ---------------------------------------------------------------------------
// Profile & security on the Account page: photo, username, email, password.
// Photos are cropped to a square and shrunk to a small JPEG in the browser,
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

/** Centre-crop to a square and shrink to a small JPEG data URL. */
async function shrinkPhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("That file isn't a picture we can read."));
      i.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const size = Math.min(256, side);
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error("Your browser couldn't process the picture.");
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
    let q = 0.86;
    let out = c.toDataURL('image/jpeg', q);
    while (out.length > 150_000 && q > 0.4) { q -= 0.12; out = c.toDataURL('image/jpeg', q); }
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------------------------------------------------------------------------

function ProfileCard() {
  const { user, photo, displayName, refreshUser } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(user?.displayName ?? '');
  const [busy, setBusy] = useState<'photo' | 'name' | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const hasCustomPhoto = !!photo && photo !== user?.photoURL;

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    setStatus(null);
    if (!file.type.startsWith('image/')) { setStatus({ kind: 'error', text: 'Choose a picture file (JPG, PNG, GIF or WebP).' }); return; }
    if (file.size > 15 * 1024 * 1024) { setStatus({ kind: 'error', text: 'That picture is over 15 MB. Try a smaller one.' }); return; }
    setBusy('photo');
    try {
      await FirebaseDB.saveProfilePhoto(await shrinkPhoto(file));
      setStatus({ kind: 'ok', text: 'Profile photo updated.' });
    } catch (err) {
      setStatus({ kind: 'error', text: authError(err) });
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const removePhoto = async () => {
    setBusy('photo');
    setStatus(null);
    try {
      await FirebaseDB.saveProfilePhoto(null);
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
            {hasCustomPhoto && (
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

function EmailCard() {
  const { user } = useAuth();
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  if (!user) return null;
  const canEdit = FirebaseDB.hasPassword(user);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setStatus(null);
    const next = email.trim();
    if (!next || next.toLowerCase() === user.email?.toLowerCase()) { setStatus({ kind: 'error', text: 'Enter a new email address.' }); return; }
    setBusy(true);
    try {
      await FirebaseDB.changeEmail(pw, next);
      setStatus({ kind: 'ok', text: `We sent a link to ${next}. Your email changes once you click it, then sign in with the new address.` });
      setEmail('');
      setPw('');
    } catch (err) {
      setStatus({ kind: 'error', text: authError(err) });
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setStatus(null);
    try {
      await FirebaseDB.resendVerification();
      setStatus({ kind: 'ok', text: `Verification email sent to ${user.email}.` });
    } catch (err) {
      setStatus({ kind: 'error', text: authError(err) });
    }
  };

  return (
    <Card icon={<Mail className="w-4.5 h-4.5" />} title="Email">
      <p className="text-sm text-gray-400 mb-4">
        Current: <span className="text-white font-medium break-all">{user.email}</span>
        {!user.emailVerified && (
          <>
            {' '}· <span className="text-gray-400">not verified</span>{' '}
            <button type="button" onClick={resend} className="text-orange-300 hover:text-orange-200 font-semibold">Resend link</button>
          </>
        )}
      </p>
      {canEdit ? (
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

function PasswordCard() {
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

export default function ProfileSettings() {
  return (
    <div className="flex flex-col gap-5">
      <ProfileCard />
      <div className="grid md:grid-cols-2 gap-5 items-start">
        <EmailCard />
        <PasswordCard />
      </div>
    </div>
  );
}
