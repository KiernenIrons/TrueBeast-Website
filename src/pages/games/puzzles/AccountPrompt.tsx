// Account nudges for the puzzles: the "guest or account?" choice before creating a puzzle, and the
// "pick a cursor" prompt for signed-in players with a cursor pick to spend.
import { useState } from 'react';
import { Gift, UserRound, Sparkles, BadgeCheck, MonitorSmartphone, KeyRound, ArrowRight, Trophy } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useProfile } from '@/puzzle/settings';
import { LEGACY_CURSORS, imageCursors, useCursorList, xmasOffered } from '@/puzzle/cursors';
import { CursorSwatch, Modal, ProfileEditor, RANGE_CSS } from './ui';

const GUEST_KEY = 'tb-puzzle-guest-ok';
export function guestChosen() { try { return sessionStorage.getItem(GUEST_KEY) === '1'; } catch { return false; } }

/** Full-width choice card: make a free account (recommended) or carry on as a guest. */
export function GuestOrAccount({ onGuest }: { onGuest: () => void }) {
  const { openAuth } = useAuth();
  useCursorList();
  const xmasOpen = xmasOffered();
  // show off the uploaded special cursors (Christmas ones first while they can be claimed), else the old drawn ones
  const special = imageCursors().filter(c => !c.img!.hidden && c.tier !== 'free' && (c.tier !== 'christmas' || xmasOpen))
    .sort((a, b) => Number(b.tier === 'christmas') - Number(a.tier === 'christmas'));
  const showcase = special.length ? special.slice(0, 6) : LEGACY_CURSORS.filter(c => ['ghost', 'fire', 'tb-glow', 'unicorn', 'rocket', 'crown'].includes(c.id));
  const perks: [React.ReactNode, string][] = [
    ...(xmasOpen ? [[<span key="x">🎄</span>, 'Claim a free Christmas cursor (until January 6)'] as [React.ReactNode, string]] : []),
    [<Gift size={16} key="g" />, 'Unlock 1 special cursor of your choice, animated ones included'],
    [<Trophy size={16} key="t" />, 'Earn puzzle points for every piece you connect and unlock more cursors'],
    [<BadgeCheck size={16} key="b" />, 'Play with your own username and a verified badge'],
    [<MonitorSmartphone size={16} key="m" />, 'Manage your puzzles from any device'],
    [<KeyRound size={16} key="k" />, 'Join account-only puzzles and groups'],
  ];
  return (
    <div className="grid md:grid-cols-[1.4fr_1fr] gap-4">
      <div className="glass rounded-2xl p-6 relative overflow-hidden !border-orange-500/50 shadow-[0_0_40px_-12px_rgba(251,124,55,0.7)]">
        <div className="absolute -top-16 -right-16 w-56 h-56 rounded-full blur-3xl opacity-40" style={{ background: 'radial-gradient(circle, #fb7c37, #a82468 60%, transparent 70%)' }} />
        <div className="relative">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-orange-500 text-[#1a0c08] text-xs font-bold px-2.5 py-1 mb-3"><Sparkles size={12} /> Recommended · free</div>
          <h2 className="font-display text-3xl sm:text-4xl text-white leading-none">Make a free account</h2>
          <p className="text-gray-300 mt-2">and pick a special cursor to keep, free.</p>
          <div className="flex gap-2 my-4">
            {showcase.map(c => <span key={c.id} className="rounded-xl bg-black/30 border border-white/10 p-1"><CursorSwatch id={c.id} color="#fb7c37" size={42} /></span>)}
          </div>
          <ul className="space-y-2 mb-5">
            {perks.map(([icon, text]) => <li key={text} className="flex items-center gap-2.5 text-sm text-gray-200"><span className="text-orange-400">{icon}</span>{text}</li>)}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary px-5 py-2.5" onClick={() => openAuth('register')}>Create free account</button>
            <button type="button" className="btn-secondary px-5 py-2.5" onClick={() => openAuth('signin')}>I have an account</button>
          </div>
        </div>
      </div>
      <div className="glass rounded-2xl p-6 flex flex-col">
        <div className="h-11 w-11 rounded-xl bg-white/[0.06] flex items-center justify-center text-gray-300 mb-3"><UserRound size={20} /></div>
        <h2 className="font-display text-2xl text-white leading-none">Continue as a guest</h2>
        <p className="text-sm text-gray-400 mt-2 flex-1">Jump straight in with a guest name and the standard cursors. You can make an account any time later.</p>
        <button type="button" className="btn-secondary w-full mt-5 inline-flex items-center justify-center gap-2 py-2.5"
          onClick={() => { try { sessionStorage.setItem(GUEST_KEY, '1'); } catch { /* ignore */ } onGuest(); }}>
          Continue as guest <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
}

/** Banner + modal for signed-in players with a cursor pick to spend (the free first one, or one earned with points). */
export function PickCursorBanner({ onChange, compact }: { onChange?: () => void; compact?: boolean }) {
  const profile = useProfile();
  const [open, setOpen] = useState(false);
  useCursorList();
  const xmasFree = profile.registered && profile.unlockKnown && !profile.allCursors && profile.xmasOpen && xmasOffered() && !profile.xmasClaimed;
  const canPick = (profile.registered && profile.unlockKnown && !profile.allCursors && profile.picksLeft > 0) || xmasFree;
  const first = !profile.unlocked.length;
  if (!canPick && !open) return null;
  return (
    <>
      {canPick && (
        <button type="button" onClick={() => setOpen(true)}
          className={`w-full flex items-center gap-3 rounded-2xl backdrop-blur-md bg-[#1b1019]/80 border border-orange-500/45 text-left transition-all hover:shadow-[0_0_24px_-6px_rgba(251,124,55,0.8)] ${compact ? 'p-2.5' : 'p-4'}`}
          style={{ background: 'linear-gradient(135deg, rgba(251,124,55,0.2), rgba(168,36,104,0.16) 60%, rgba(100,50,196,0.16))' }}>
          <span className={`${compact ? 'h-8 w-8' : 'h-10 w-10'} shrink-0 rounded-xl bg-orange-500 text-[#1a0c08] flex items-center justify-center`}><Gift size={compact ? 16 : 19} /></span>
          <span className="flex-1 min-w-0">
            <span className={`block font-bold text-white ${compact ? 'text-sm' : ''}`}>{xmasFree ? '🎄 Claim your free Christmas cursor' : first ? 'Pick your free cursor' : 'You earned a new cursor pick'}</span>
            <span className="block text-xs text-gray-300">{xmasFree ? 'Pick one to keep. You can claim it until January 6.' : first ? 'Your account comes with 1 special cursor of your choice.' : `Your puzzle points unlocked ${profile.picksLeft > 1 ? `${profile.picksLeft} picks` : 'another special cursor'}.`}</span>
          </span>
          <ArrowRight size={16} className="text-orange-300 shrink-0" />
        </button>
      )}
      {open && (
        <Modal title={xmasFree ? 'Your free Christmas cursor' : first ? 'Pick your free cursor' : 'Pick a cursor'} onClose={() => setOpen(false)} width="max-w-xl">
          <style>{RANGE_CSS}</style>
          <ProfileEditor compact onChange={onChange} />
        </Modal>
      )}
    </>
  );
}
