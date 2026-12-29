import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Image as ImageIcon, Users, Maximize, Minimize, ChevronUp, ChevronDown, LayoutGrid,
  Sparkles, Crosshair, Lock, Unlock, MessageSquare, MessageSquareOff, RotateCcw, ExternalLink, X, Copy,
  Check, Send, Crown, UserPlus, ChevronLeft, ChevronRight, Tv, ArrowLeft, Plus, Minus, Expand, BadgeCheck, Timer, Trophy, Ghost, UserMinus, HelpCircle,
  Dices, KeyRound, Eye, EyeOff, Wand2, Palette, Shapes, SlidersHorizontal, UsersRound, Trash2, House, MoreVertical,
} from 'lucide-react';
import DeletePuzzleDialog from './DeletePuzzle';
import { useAuth } from '@/contexts/AuthContext';
import AuthModal from '@/components/auth/AuthModal';
import { PuzzleEngine, type EngineEvent, type OrgAct } from '@/puzzle/engine';
import { preloadSounds } from '@/puzzle/sound';
import { api, apiUrl, addRecentRoom, formatDuration, getRoomKeys, forgetRecentRoom } from '@/puzzle/api';
import { getProfile, getSettings, setSettings, subscribeSettings, useProfile, useSettings, keyLabel } from '@/puzzle/settings';
import { usePuzzleAccount } from '@/puzzle/account';
import SettingsModal from './SettingsModal';
import OwnCursor from './OwnCursor';
import { PickCursorBanner } from './AccountPrompt';
import { softwareRendering } from '@/puzzle/gpu';
import { panel, iconBtn, fieldCls, primaryBtn, ghostBtn, Modal, ProfileEditor, CursorSwatch, RANGE_CSS, Check2, Eyebrow, LivePicture } from './ui';
import { track } from '@/lib/analytics';

type Pop = 'menu' | 'org' | 'bg' | 'players' | 'share' | 'me' | null;
const CURSOR_SEEN = 'tb-puzzle-cursor-seen';
const COARSE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
type OrgAction = OrgAct;
const ORG_LABEL: Record<OrgAction, string> = {
  zones: 'Sort by colour & edges', shapes: 'Sort by shape', organizeAll: 'Tidy everything', shuffleAll: 'Scatter everything',
};
// Backdrops: plums and warm darks from the site palette, then a few neutrals and lights
const BG_SWATCHES = ['#2a1a2b', '#1b1019', '#3a2238', '#4b2741', '#2c1f45', '#41261c', '#1d2230', '#232026', '#4a4048', '#8c7a86', '#d8ccd3', '#f4eee9'];
const tableBg = (c: string) => `radial-gradient(90% 60% at 15% -10%, rgba(222,92,40,0.16), transparent 60%), radial-gradient(80% 60% at 95% -10%, rgba(100,50,196,0.16), transparent 60%), ${c}`;

function useEngine(engine: PuzzleEngine | null) {
  return useSyncExternalStore(
    useCallback((l: () => void) => engine ? engine.subscribe(l) : () => {}, [engine]),
    () => engine ? engine.version : -1,
  );
}

function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

function copy(text: string) { return navigator.clipboard?.writeText(text).catch(() => {}); }

function CopyField({ value, label }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <div>
      {label && <div className="text-xs text-[#a99bb3] mb-1">{label}</div>}
      <div className="flex gap-1.5">
        <input readOnly value={value} className={fieldCls + ' font-mono text-xs'} onFocus={e => e.target.select()} />
        <button type="button" className={iconBtn + ' shrink-0'} onClick={() => { copy(value); setDone(true); setTimeout(() => setDone(false), 1500); }} title="Copy">
          {done ? <Check size={16} className="text-emerald-300" /> : <Copy size={16} />}
        </button>
      </div>
    </div>
  );
}

function Kbd({ k }: { k: string }) {
  if (!k || k === '—') return null;
  return <span className="ml-auto shrink-0 rounded-md border border-white/[0.12] bg-black/25 px-1.5 py-0.5 text-[10px] font-mono text-[#c5b1bf]">{k}</span>;
}

function MenuItem({ icon, children, onClick, hint, danger, disabled, on }: { icon: ReactNode; children: ReactNode; onClick: () => void; hint?: string; danger?: boolean; disabled?: boolean; on?: boolean }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick}
      className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-left text-sm font-medium transition-colors disabled:opacity-35 ${danger ? 'text-rose-200 hover:bg-rose-500/15' : 'hover:bg-white/[0.07]'}`}>
      <span className={`shrink-0 h-7 w-7 rounded-lg flex items-center justify-center ${on ? 'bg-[#fb7c37] text-[#1a0c08]' : danger ? 'bg-rose-500/15' : 'bg-white/[0.06] text-[#fb7c37]'}`}>{icon}</span>
      <span className="flex-1">{children}</span>
      {hint && <Kbd k={hint} />}
    </button>
  );
}

/** Big square action tile used in the Sort flyout. */
function Tile({ icon, label, k, onClick, disabled }: { icon: ReactNode; label: string; k?: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick}
      className="group relative flex flex-col items-start gap-2 rounded-2xl border border-white/[0.07] bg-white/[0.035] p-3 text-left transition-all hover:border-[#fb7c37]/50 hover:bg-[#fb7c37]/10 disabled:opacity-35 disabled:pointer-events-none">
      <span className="h-8 w-8 rounded-xl bg-gradient-to-br from-[#fb7c37] to-[#c2367a] text-[#1a0c08] flex items-center justify-center shadow-[0_4px_14px_-4px_rgba(251,124,55,0.8)]">{icon}</span>
      <span className="text-[13px] font-semibold leading-tight">{label}</span>
      {k && k !== '—' && <span className="absolute top-2.5 right-2.5 text-[10px] font-mono text-[#a6909f]">{k}</span>}
    </button>
  );
}

/** Panel that opens above the tool bar (to its left on phones). */
function Flyout({ title, children, width = 'w-[300px]', action, sheet }: { title: ReactNode; children: ReactNode; width?: string; action?: ReactNode; sheet?: boolean }) {
  // sheet: on phones, a panel across the bottom of the screen instead of beside the dock
  const pos = sheet
    ? `fixed left-3 right-3 bottom-3 z-40 max-h-[75vh] sm:absolute sm:left-auto sm:right-0 sm:bottom-full sm:mb-3 sm:max-h-[calc(100vh-90px)] sm:w-[360px] sm:max-w-[calc(100vw-24px)]`
    : `absolute right-full mr-3 bottom-0 sm:right-0 sm:mr-0 sm:bottom-full sm:mb-3 ${width} max-w-[calc(100vw-76px)] sm:max-w-[calc(100vw-24px)] max-h-[calc(100vh-90px)]`;
  return (
    <div className={`${panel} tb-pop ${pos} overflow-y-auto tb-scroll`}>
      <div className="tb-glowtop flex items-center justify-between gap-2 px-4 pt-3.5 pb-2.5">
        <div className="tb-display text-[19px] text-white">{title}</div>
        {action}
      </div>
      <div className="px-3 pb-3">{children}</div>
    </div>
  );
}

function DockBtn({ tip, on, onClick, children, disabled, badge }: { tip: string; on?: boolean; onClick: () => void; children: ReactNode; disabled?: boolean; badge?: ReactNode }) {
  return (
    <button type="button" className="tb-dock-btn" data-on={on ? '1' : '0'} onClick={onClick} disabled={disabled} aria-label={tip}>
      {children}
      {badge !== undefined && <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-gradient-to-br from-[#fb7c37] to-[#c2367a] text-[#1a0c08] text-[10px] font-extrabold flex items-center justify-center ring-2 ring-[#1b1019]">{badge}</span>}
      <span className="tb-tip">{tip}</span>
    </button>
  );
}

// ── Join gate ───────────────────────────────────────────────────────────────
function Gate({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-0 bg-[#1b1019] overflow-y-auto text-[#f1e8ee]">
      <style>{RANGE_CSS}</style>
      <div className="fixed inset-0 pointer-events-none" style={{ background: 'radial-gradient(60% 50% at 20% 0%, rgba(222,92,40,0.45), transparent 70%), radial-gradient(50% 45% at 55% 0%, rgba(168,36,104,0.35), transparent 70%), radial-gradient(55% 50% at 92% 0%, rgba(100,50,196,0.45), transparent 70%)' }} />
      <div className="relative min-h-full flex items-center justify-center p-4 sm:p-8">
        <div className={`${panel} tb-pop w-full max-w-lg p-6`}>{children}</div>
      </div>
    </div>
  );
}

/** Group-only puzzle: say which group, and let people sign in and/or join it right here. */
function GroupGate({ group, text }: { group?: { id: string; name: string; emoji: string; private: boolean }; text: string }) {
  const { user, openAuth } = useAuth();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const join = async () => {
    if (!user || !group) return;
    setBusy(true); setErr('');
    try {
      await api(`/api/puzzle-groups/${group.id}/join`, { method: 'POST', body: { name: getProfile().name }, token: await user.getIdToken() });
      window.location.reload();
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  const name = group ? `${group.emoji} ${group.name}` : 'the group';
  return (
    <>
      <GateTitle><UsersRound size={26} className="text-[#fb7c37]" /> Group puzzle</GateTitle>
      {!group ? <p className="text-sm text-[#a6909f] mb-4">{text}</p>
      : group.private ? (
        <p className="text-sm text-[#a6909f] mb-4">This puzzle is for members of <b className="text-white">{name}</b>. It's a private group, so ask whoever sent you this link for the group's invite link{user ? '' : ', then sign in and join'}.</p>
      ) : (
        <p className="text-sm text-[#a6909f] mb-4">This puzzle is for members of <b className="text-white">{name}</b>. {user ? 'Join the group (it\'s free) and you\'ll go straight in.' : 'Sign in or make a free account, then join the group in one click.'}</p>
      )}
      {err && <p className="text-sm text-rose-300 mb-3">{err}</p>}
      {!user ? (
        <button type="button" className={primaryBtn + ' w-full'} onClick={() => openAuth('signin')}>Sign in or create an account</button>
      ) : group && !group.private ? (
        <button type="button" className={primaryBtn + ' w-full'} disabled={busy} onClick={join}>{busy ? 'Joining…' : `Join ${group.name} & play`}</button>
      ) : null}
      {group && <Link to={`/games/puzzles/groups/${group.id}`} className={ghostBtn + ' w-full mt-2'}><UsersRound size={16} /> See the group</Link>}
    </>
  );
}

function GateTitle({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="flex items-center gap-2 mb-2">
        <img src="/assets/logos/tb-icon.png" alt="" className="h-6 w-6 object-contain" />
        <Eyebrow>TrueBeast jigsaw</Eyebrow>
      </div>
      <h1 className="tb-display text-[34px] text-white mb-1 flex items-center gap-2">{children}</h1>
    </>
  );
}

// ── Main page ───────────────────────────────────────────────────────────────
export default function PuzzleRoom() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  usePuzzleAccount();
  const { user, loading: authLoading, openAuth } = useAuth();
  const profile = useProfile();
  const [cursorSeen, setCursorSeen] = useState(() => { try { return !!localStorage.getItem(CURSOR_SEEN); } catch { return true; } });
  const settings = useSettings();

  // Signed-in players go straight in with their username; guests pick a guest name first (once)
  const [guestReady, setGuestReady] = useState(profile.set);
  const step: 'wait' | 'profile' | 'join' = authLoading ? 'wait' : user || guestReady ? 'join' : 'profile';
  const setStep = (_: 'join') => setGuestReady(true);
  const [password, setPassword] = useState(params.get('pw') || '');
  const [pwDraft, setPwDraft] = useState('');
  const [engine, setEngine] = useState<PuzzleEngine | null>(null);
  const v = useEngine(engine);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [pop, setPop] = useState<Pop>(null);
  const [dockHidden, setDockHidden] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [confirm, setConfirm] = useState<OrgAction | null>(null);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  // Hardware acceleration off = a laggy, flickering table. Tell the player once how to fix it.
  const [gpuTip, setGpuTip] = useState(() => { try { return !localStorage.getItem('tb-puzzle-gpu-tip') && softwareRendering(); } catch { return false; } });
  const closeGpuTip = () => { setGpuTip(false); try { localStorage.setItem('tb-puzzle-gpu-tip', '1'); } catch { /* ignore */ } };
  const [showDone, setShowDone] = useState(false);
  const [chatOpen, setChatOpen] = useState(true);
  const [unread, setUnread] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const chatInputRef = useRef<HTMLInputElement>(null);
  const userRef = useRef(user);
  userRef.current = user;
  const uid = user?.uid || null;
  const chatOpenRef = useRef(chatOpen);
  chatOpenRef.current = chatOpen;

  const toast = useCallback((text: string) => {
    const tid = Date.now() + Math.random();
    setToasts(t => [...t.slice(-3), { id: tid, text }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== tid)), 3200);
  }, []);

  // Connect once the profile is chosen and auth has settled
  useEffect(() => {
    if (step !== 'join' || authLoading || !id) return;
    let dead = false;
    let eng: PuzzleEngine | null = null;
    (async () => {
      const u = userRef.current;
      const token = u ? await u.getIdToken().catch(() => null) : null;
      if (dead) return;
      eng = new PuzzleEngine({ roomId: id, mode: 'play', token, password, ownerKey: getRoomKeys(id).ownerKey });
      setEngine(eng);
    })();
    return () => { dead = true; eng?.destroy(); setEngine(null); };
  }, [step, authLoading, id, uid, password]);

  // Canvas: re-attach when the low latency option flips (needs a new context)
  useEffect(() => {
    if (engine && canvasRef.current) engine.attach(canvasRef.current);
  }, [engine, settings.perf.lowLatency]);

  useEffect(() => subscribeSettings(() => engine?.settingsChanged()), [engine]);
  useEffect(() => { if (engine) preloadSounds(); }, [engine]);

  useEffect(() => {
    if (!engine) return;
    engine.onEvent = (e: EngineEvent) => {
      switch (e.type) {
        case 'toast': toast(e.text); break;
        case 'chat': if (!chatOpenRef.current && !e.msg.sys) setUnread(u => u + 1); break;
        case 'done': setShowDone(true); track('puzzle_finish'); break;
        case 'preview': setShowPreview(p => !p); break;
        case 'focusChat': setChatOpen(true); setTimeout(() => chatInputRef.current?.focus(), 30); break;
        case 'action':
          if (!engine.canAct) return;
          if (e.force) engine.act(e.a); else setConfirm(e.a);
          break;
      }
    };
    return () => { engine.onEvent = null; };
  }, [engine, toast]);

  const meta = engine?.meta;
  // everyone sees an eye on your players-list cursor while the faint picture is on
  const ghostUsed = settings.ghost && !!meta && !meta.mystery;
  useEffect(() => { engine?.setGhost(ghostUsed); }, [engine, ghostUsed]);
  const status = engine?.status;
  const error = engine?.error;
  useEffect(() => {
    if (status === 'ready' && meta) addRecentRoom(meta.id);
    if (error?.code === 'missing' || error?.code === 'gone') forgetRecentRoom(id);
  }, [status, meta?.id, error?.code, id]);
  useEffect(() => { if (meta?.mystery) setShowPreview(false); }, [meta?.mystery]);
  useEffect(() => {
    const f = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);
  useEffect(() => { if (chatOpen) setUnread(0); }, [chatOpen]);

  // Close popovers on outside click
  useEffect(() => {
    if (!pop) return;
    const h = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('[data-pop]')) setPop(null); };
    window.addEventListener('mousedown', h);
    return () => window.removeEventListener('mousedown', h);
  }, [pop]);

  const runOrg = (a: OrgAction) => { setPop(null); if (engine?.canAct) setConfirm(a); };
  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
  };

  // ── Gates ────────────────────────────────────────────────────────────────
  if (step === 'profile') {
    return (
      <Gate>
        <Helmet><title>Join puzzle | TrueBeast</title></Helmet>
        <GateTitle>Hop in as a guest</GateTitle>
        <p className="text-sm text-[#a6909f] mb-4">Pick a name and a cursor. Everyone at the table sees them, and you can swap them later in Settings.</p>
        <ProfileEditor compact />
        <button type="button" className={primaryBtn + ' w-full mt-4'} onClick={() => setStep('join')}>Join as {profile.name}</button>
        <AuthModal />
      </Gate>
    );
  }

  if (error) {
    const needsPw = error.code === 'password';
    return (
      <Gate>
        <Helmet><title>Puzzle | TrueBeast</title></Helmet>
        {needsPw ? (
          <form onSubmit={e => { e.preventDefault(); setPassword(pwDraft); }}>
            <GateTitle><KeyRound size={26} className="text-[#fb7c37]" /> Locked table</GateTitle>
            <p className="text-sm text-[#a6909f] mb-4">{password ? 'That password didn\'t work. Try again.' : 'Ask whoever invited you for the room password.'}</p>
            <input autoFocus type="password" className={fieldCls} value={pwDraft} onChange={e => setPwDraft(e.target.value)} placeholder="Room password" />
            <button type="submit" className={primaryBtn + ' w-full mt-3'} disabled={!pwDraft}>Join</button>
          </form>
        ) : error.code === 'group' ? (
          <GroupGate group={error.group} text={error.text} />
        ) : error.code === 'registered' ? (
          <>
            <GateTitle>Accounts only</GateTitle>
            <p className="text-sm text-[#a6909f] mb-4">{error.text}</p>
            <button type="button" className={primaryBtn + ' w-full'} onClick={() => openAuth('signin')}>Sign in or create an account</button>
          </>
        ) : (
          <>
            <GateTitle>{error.code === 'full' ? 'Table\'s full' : error.code === 'kicked' ? 'Removed' : error.code === 'offline' ? 'Lost connection' : 'Can\'t open this one'}</GateTitle>
            <p className="text-sm text-[#a6909f] mb-4">{error.text}</p>
            {(error.code === 'full' || error.code === 'offline' || error.code === 'closed' || error.code === 'image') && (
              <button type="button" className={primaryBtn + ' w-full mb-2'} onClick={() => window.location.reload()}>Try again</button>
            )}
          </>
        )}
        <Link to="/games/puzzles" className={ghostBtn + ' w-full mt-2'}><ArrowLeft size={16} /> Back to puzzles</Link>
        <AuthModal />
      </Gate>
    );
  }

  const ready = status === 'ready';
  const you = engine?.you;
  const mod = !!you?.mod;
  void v;

  return (
    <div className="fixed inset-0 overflow-hidden select-none text-[#f1e8ee]" style={{ background: tableBg(settings.bg) }}>
      <Helmet><title>{meta ? `${meta.name} | Puzzles | TrueBeast` : 'Puzzle | TrueBeast'}</title></Helmet>
      <style>{RANGE_CSS}</style>
      <canvas key={settings.perf.lowLatency ? 'll' : 'n'} ref={canvasRef} className="absolute inset-0 w-full h-full touch-none" />
      <OwnCursor engine={engine} />

      {/* Loading */}
      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#1b1019]/80 z-20">
          <div className={`${panel} tb-pop px-6 py-5 w-72 text-center`}>
            <img src="/assets/logos/tb-icon.png" alt="" className="h-10 w-10 mx-auto mb-2 object-contain animate-pulse" />
            <div className="tb-display text-lg text-white">{status === 'loading' ? 'Cutting the pieces' : 'Finding the table'}</div>
            <div className="mt-3 h-1.5 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-gradient-to-r from-[#fb7c37] to-[#c2367a] transition-all" style={{ width: `${Math.round((engine?.loadProgress || 0) * 100)}%` }} /></div>
          </div>
        </div>
      )}
      {engine && ready && !engine.connected && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 rounded-full bg-[#fb7c37] text-[#1a0c08] text-sm font-bold px-4 py-1.5 shadow-[0_0_20px_rgba(251,124,55,0.6)]">Reconnecting…</div>
      )}

      {/* Header card: home button, name, progress, timer, menu */}
      <div className="absolute top-3 left-3 z-30" data-pop>
        <div className={`${panel} flex items-center gap-3 p-2 w-[min(340px,calc(100vw-130px))] sm:w-[340px]`}>
          <Link to="/games/puzzles" title="Back to all puzzles" aria-label="Home: back to all puzzles"
            className="h-12 w-12 shrink-0 rounded-xl flex flex-col items-center justify-center gap-0.5 bg-gradient-to-br from-[#3a2238] to-[#241622] hover:from-[#fb7c37] hover:to-[#e0457f] hover:text-[#1a0c08] text-white transition-all">
            <House size={20} />
            <span className="text-[9px] font-bold uppercase tracking-wider leading-none">Home</span>
          </Link>
          {meta && ready ? <Hud engine={engine!} /> : <div className="tb-display text-lg text-white/70 flex-1">Puzzle</div>}
          <button type="button" onClick={() => setPop(pop === 'menu' ? null : 'menu')} aria-label="Menu" title="Menu"
            className={`h-9 w-9 shrink-0 rounded-lg flex items-center justify-center transition-all ${pop === 'menu' ? 'bg-[#fb7c37] text-[#1a0c08] shadow-[0_0_18px_rgba(251,124,55,0.7)]' : 'text-[#c5b1bf] hover:text-white hover:bg-white/10'}`}>
            <MoreVertical size={18} />
          </button>
        </div>
        {pop === 'menu' && (
          <div className={`${panel} tb-pop absolute right-0 top-full mt-2 w-64 p-1.5`}>
            <MenuItem icon={<ArrowLeft size={15} />} onClick={() => navigate('/games/puzzles')}>All puzzles</MenuItem>
            <MenuItem icon={<House size={15} />} onClick={() => navigate('/')}>TrueBeast home page</MenuItem>
            <MenuItem icon={<Plus size={15} />} onClick={() => navigate('/games/puzzles/new')}>Start a new puzzle</MenuItem>
            <MenuItem icon={<HelpCircle size={15} />} onClick={() => { setPop(null); setShowHelp(true); }}>How it works</MenuItem>
            {engine?.done && <MenuItem icon={<Trophy size={15} />} onClick={() => { setPop(null); setShowDone(true); }}>Scoreboard</MenuItem>}
            {mod && ready && (
              <>
                <div className="my-1 h-px bg-white/10" />
                <MenuItem danger icon={<Trash2 size={15} />} onClick={() => { setPop(null); setShowDelete(true); }}>Delete this puzzle</MenuItem>
              </>
            )}
          </div>
        )}
        {ready && <div className="mt-2 w-[min(320px,calc(100vw-130px))] sm:w-[320px]"><PickCursorBanner compact onChange={() => engine?.updateProfile()} /></div>}
        {meta?.locked && ready && (
          <div className={`${panel} mt-2 px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-2`}><Lock size={13} className="text-[#fb7c37]" /> {mod ? 'Frozen for everyone but you' : 'The host froze this puzzle'}</div>
        )}
      </div>

      {/* Players + their stats (top right) */}
      {engine && ready && <div className="absolute top-3 right-3 z-30"><Roster engine={engine} onInvite={() => setPop('share')} /></div>}

      {/* Tool bar (bottom right): a row on desktop, a column on phones */}
      <div className="absolute bottom-3 right-3 z-30 flex flex-col sm:flex-row items-end gap-1.5" data-pop>
        {/* Your cursor: its own button so people find it */}
        {ready && !you?.spectator && (
          <div className="relative">
            <button type="button" onClick={() => { setPop(pop === 'me' ? null : 'me'); try { localStorage.setItem(CURSOR_SEEN, '1'); } catch { /* ignore */ } setCursorSeen(true); }}
              className={`${panel} h-[54px] flex items-center gap-2.5 pl-2 pr-2 sm:pr-4 transition-all hover:text-white ${pop === 'me' ? '!border-[#fb7c37]/70 shadow-[0_0_22px_-4px_rgba(251,124,55,0.8)]' : ''} ${!cursorSeen ? 'tb-cursor-nudge' : ''}`}
              aria-label="Change your cursor">
              <span className="relative h-10 w-10 rounded-xl bg-black/30 flex items-center justify-center shrink-0">
                <CursorSwatch id={profile.cursor} color={profile.color} size={30} />
                {!cursorSeen && <span className="absolute -top-1 -right-1 h-3 w-3 rounded-full bg-[#fb7c37] ring-2 ring-[#1b1019]" />}
              </span>
              <span className="hidden sm:block text-left leading-tight">
                <span className="block tb-display text-[16px] text-white">Your cursor</span>
                <span className="block text-[11px] text-[#a6909f]">Name, colour & style</span>
              </span>
            </button>
            {pop === 'me' && (
              <Flyout title="Your cursor" width="w-[360px]" sheet action={<button type="button" onClick={() => setPop(null)} className="h-7 w-7 rounded-full hover:bg-white/10 flex items-center justify-center text-[#c5b1bf]" aria-label="Close"><X size={15} /></button>}>
                <ProfileEditor compact onChange={() => engine?.updateProfile()} />
              </Flyout>
            )}
          </div>
        )}
        <button type="button" onClick={() => { setDockHidden(h => !h); setPop(null); }}
          className={`${panel} h-7 w-[54px] sm:h-[54px] sm:w-7 flex items-center justify-center text-[#c5b1bf] hover:text-white`} aria-label={dockHidden ? 'Show tools' : 'Hide tools'}>
          <span className="sm:hidden">{dockHidden ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</span>
          <span className="hidden sm:inline">{dockHidden ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}</span>
        </button>
        <div className="relative">
          {!dockHidden && (
            <div className={`${panel} tb-dock flex flex-col sm:flex-row items-center gap-1 p-1.5`}>
              <DockBtn tip="Sort & find pieces" on={pop === 'org'} onClick={() => setPop(pop === 'org' ? null : 'org')}><Wand2 size={19} /></DockBtn>
              <DockBtn tip={meta?.mystery ? 'Mystery puzzle: no picture' : `Picture (${keyLabel(settings.controls.keys.preview)})`} on={showPreview} disabled={!meta || meta.mystery} onClick={() => setShowPreview(p => !p)}><ImageIcon size={19} /></DockBtn>
              <DockBtn tip="Table colour" on={pop === 'bg'} onClick={() => setPop(pop === 'bg' ? null : 'bg')}>
                <span className="h-[18px] w-[18px] rounded-md ring-2 ring-white/50" style={{ background: settings.bg }} />
              </DockBtn>
              <span className="my-0.5 h-px w-7 sm:my-0 sm:mx-0.5 sm:h-7 sm:w-px bg-white/10" />
              <DockBtn tip="Invite & stream" on={pop === 'share'} onClick={() => setPop(pop === 'share' ? null : 'share')}><UserPlus size={19} /></DockBtn>
              <DockBtn tip="Settings" onClick={() => { setPop(null); setShowSettings(true); }}><SlidersHorizontal size={19} /></DockBtn>
              <span className="my-0.5 h-px w-7 sm:my-0 sm:mx-0.5 sm:h-7 sm:w-px bg-white/10" />
              <DockBtn tip={`Zoom in (${keyLabel(settings.controls.keys.zoomIn)})`} onClick={() => engine?.zoomBy(1.25)} disabled={!ready}><Plus size={19} /></DockBtn>
              <DockBtn tip={`Zoom out (${keyLabel(settings.controls.keys.zoomOut)})`} onClick={() => engine?.zoomBy(0.8)} disabled={!ready}><Minus size={19} /></DockBtn>
              <DockBtn tip="Zoom to fit" onClick={() => engine?.fitAll()} disabled={!ready}><Expand size={18} /></DockBtn>
              <DockBtn tip={fullscreen ? 'Leave fullscreen' : 'Fullscreen'} onClick={toggleFullscreen}>{fullscreen ? <Minimize size={18} /> : <Maximize size={18} />}</DockBtn>
            </div>
          )}

          {pop === 'org' && (
            <Flyout title="Sort the table" width="w-[320px]">
              <div className="grid grid-cols-2 gap-2">
                <Tile icon={<Palette size={16} />} label="Sort by colour & edges" k={keyLabel(settings.controls.keys.zones)} disabled={!engine?.canAct} onClick={() => runOrg('zones')} />
                <Tile icon={<Shapes size={16} />} label="Sort by shape" k={keyLabel(settings.controls.keys.shapes)} disabled={!engine?.canAct} onClick={() => runOrg('shapes')} />
                <Tile icon={<LayoutGrid size={16} />} label="Tidy everything" k={keyLabel(settings.controls.keys.organizeAll)} disabled={!engine?.canAct} onClick={() => runOrg('organizeAll')} />
                <Tile icon={<Dices size={16} />} label="Scatter everything" k={keyLabel(settings.controls.keys.shuffleAll)} disabled={!engine?.canAct} onClick={() => runOrg('shuffleAll')} />
              </div>
              <Eyebrow className="mt-4 mb-1 px-1">Find pieces</Eyebrow>
              <MenuItem icon={<Sparkles size={15} />} on={engine?.highlightOn} onClick={() => { engine?.toggleHighlight(); setPop(null); }} hint={keyLabel(settings.controls.keys.highlight)}>Spotlight loose pieces</MenuItem>
              <MenuItem icon={<Crosshair size={15} />} onClick={() => { engine?.center(); setPop(null); }} hint={keyLabel(settings.controls.keys.center)}>Jump to the frame</MenuItem>
              <MenuItem icon={<Ghost size={15} />} on={settings.ghost} disabled={!!meta?.mystery} onClick={() => setSettings(s => ({ ...s, ghost: !s.ghost }))}>Faint picture in the frame</MenuItem>
              {mod && (
                <>
                  <Eyebrow className="mt-4 mb-1 px-1">Host tools</Eyebrow>
                  <MenuItem icon={meta?.locked ? <Unlock size={15} /> : <Lock size={15} />} on={meta?.locked} onClick={() => engine?.mod('lock', { v: !meta?.locked })}>{meta?.locked ? 'Unfreeze puzzle' : 'Freeze puzzle'}</MenuItem>
                  <MenuItem icon={meta?.chatDisabled ? <MessageSquare size={15} /> : <MessageSquareOff size={15} />} on={meta?.chatDisabled} onClick={() => engine?.mod('chat', { v: !!meta?.chatDisabled })}>{meta?.chatDisabled ? 'Unmute chat' : 'Mute chat'}</MenuItem>
                  <MenuItem danger icon={<RotateCcw size={15} />} onClick={() => { setPop(null); setShowSettings(true); }}>Restart puzzle…</MenuItem>
                  <MenuItem danger icon={<Trash2 size={15} />} onClick={() => { setPop(null); setShowDelete(true); }}>Delete puzzle</MenuItem>
                </>
              )}
            </Flyout>
          )}
          {pop === 'bg' && (
            <Flyout title="Table colour" width="w-[260px]">
              <p className="text-xs text-[#a6909f] mb-2.5 px-1">Only changes your screen.</p>
              <div className="grid grid-cols-6 gap-1.5">
                {BG_SWATCHES.map(c => (
                  <button key={c} type="button" onClick={() => setSettings(s => ({ ...s, bg: c }))} className={`h-8 rounded-lg transition-all ${settings.bg === c ? 'ring-2 ring-[#fb7c37] ring-offset-2 ring-offset-[#1f1320]' : 'ring-1 ring-white/10 hover:ring-white/40'}`} style={{ background: c }} aria-label={c} />
                ))}
              </div>
              <label className="flex items-center gap-2.5 mt-3 px-1 text-sm font-medium cursor-pointer">
                <span className="relative h-8 w-8 rounded-lg ring-1 ring-white/20 overflow-hidden" style={{ background: 'conic-gradient(#fb7c37,#c2367a,#6432c4,#1d6fd6,#2bb673,#f5c02a,#fb7c37)' }}>
                  <input type="color" value={settings.bg} onChange={e => setSettings(s => ({ ...s, bg: e.target.value }))} className="absolute inset-0 opacity-0 cursor-pointer" />
                </span>
                Pick any colour
              </label>
            </Flyout>
          )}
          {pop === 'share' && engine && <SharePanel engine={engine} />}
        </div>
      </div>
      {engine && engine.pocket.length > 0 && (
        <div className={`${panel} absolute top-[5.5rem] sm:top-auto sm:bottom-3 left-1/2 -translate-x-1/2 z-30 pl-4 pr-1.5 py-1.5 text-sm flex items-center gap-2 max-w-[calc(100vw-1.5rem)]`}>
          <span className="whitespace-nowrap"><span className="tb-display text-[#fb7c37] text-base">{engine.pocket.length}/{engine.pocketMax}</span> in your pocket</span>
          <span className="hidden sm:inline text-white/55 whitespace-nowrap">· {COARSE ? 'tap' : 'click'} open table to put one down</span>
          <button onClick={() => engine.dropPocket()} className="rounded-lg bg-[#fb7c37] text-[#1a0c08] font-semibold px-2.5 py-1 whitespace-nowrap hover:brightness-110">Put one down</button>
          {engine.pocket.length > 1 && <button onClick={() => engine.dropPocket(true)} className="rounded-lg bg-white/10 px-2.5 py-1 whitespace-nowrap hover:bg-white/15">All</button>}
        </div>
      )}

      {/* Chat */}
      {engine && ready && !you?.spectator && (
        <Chat engine={engine} open={chatOpen} setOpen={setChatOpen} unread={unread} inputRef={chatInputRef} />
      )}

      {/* Preview */}
      {showPreview && meta && !meta.mystery && <PreviewWindow engine={engine!} onClose={() => setShowPreview(false)} />}

      {/* Toasts */}
      <div className="absolute top-4 left-1/2 -translate-x-1/2 z-[90] flex flex-col items-center gap-2 pointer-events-none">
        {toasts.map(t => <div key={t.id} className={`${panel} tb-pop px-4 py-2 text-sm font-medium border-l-2 !border-l-[#fb7c37]`}>{t.text}</div>)}
      </div>
      {gpuTip && engine && (
        <div className={`${panel} tb-pop absolute top-24 sm:top-4 left-1/2 -translate-x-1/2 z-[89] w-[min(92vw,460px)] p-4 text-sm border-l-2 !border-l-[#fb7c37]`}>
          <div className="font-semibold text-white">The puzzle might lag on this browser</div>
          <p className="text-[#d8cde0] mt-1">Your browser isn't using your graphics card. Turn on <b className="text-white">hardware acceleration</b> and restart the browser for a smooth table.</p>
          <p className="text-xs text-[#a99bb3] mt-1.5">Chrome / Edge / Opera: Settings → System → "Use graphics acceleration when available". Firefox: Settings → General → Performance.</p>
          <button type="button" onClick={closeGpuTip} className={primaryBtn + ' !py-1.5 text-xs mt-3'}>Got it</button>
        </div>
      )}

      {confirm && engine && (
        <Modal title={ORG_LABEL[confirm]} onClose={() => setConfirm(null)} width="max-w-md"
          footer={<>
            <button type="button" className={ghostBtn} onClick={() => setConfirm(null)}>Never mind</button>
            <button type="button" className={primaryBtn} onClick={() => { engine.act(confirm); setConfirm(null); }}>{confirm === 'shuffleAll' ? 'Scatter them' : 'Do it'}</button>
          </>}>
          <p className="text-sm text-[#e6d9e2]">
            {confirm === 'zones' ? 'Pulls every loose piece out around the frame: edges in one pile, the rest grouped by colour.'
              : confirm === 'shapes' ? 'Puts every loose piece with the same shape together in its own block around the frame: corners, then edges, then pieces by their tabs and holes.'
              : confirm === 'organizeAll' ? 'Lays out every loose piece in tidy rows, including the ones inside the frame.'
              : 'Throws every loose piece and group to a random spot around the frame.'}
            {' '}Everyone at the table sees this happen.
          </p>
          <p className="text-xs text-[#a6909f] mt-2">Hold {settings.controls.forceMod === 'ctrl' ? 'Ctrl' : settings.controls.forceMod === 'alt' ? 'Alt' : 'Shift'} with the hotkey to skip this check.</p>
        </Modal>
      )}
      {showSettings && <SettingsModal engine={engine} onClose={() => setShowSettings(false)} />}
      {showHelp && <HelpModal onClose={() => setShowHelp(false)} hard={!!meta?.hard} />}
      {showDone && engine?.done && <DoneModal engine={engine} onClose={() => setShowDone(false)} onDelete={mod ? () => { setShowDone(false); setShowDelete(true); } : undefined} />}
      {showDelete && meta && (
        <DeletePuzzleDialog id={meta.id} name={meta.name} players={Math.max(0, (engine?.players.size || 1) - 1)}
          token={async () => (user ? user.getIdToken() : null)}
          onClose={() => setShowDelete(false)} onDone={() => navigate('/games/puzzles')} />
      )}
      <AuthModal />
    </div>
  );
}

// ── HUD (inside the header card) ────────────────────────────────────────────
function Hud({ engine }: { engine: PuzzleEngine }) {
  const now = useNow(1000);
  const meta = engine.meta!;
  const p = engine.progress;
  const elapsed = meta.startedAt ? (meta.completedAt || now) - meta.startedAt : 0;
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-baseline gap-2">
        <div className="tb-display text-[19px] text-white truncate" title={meta.name}>{meta.name}</div>
        <span className="ml-auto tb-display text-[19px] text-[#fb7c37] tabular-nums">{Math.floor(p * 100)}%</span>
      </div>
      <div className="mt-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
        <div className="h-full rounded-full bg-gradient-to-r from-[#fb7c37] via-[#e0457f] to-[#8b4ae0] transition-all duration-500" style={{ width: `${p * 100}%` }} />
      </div>
      <div className="flex items-center gap-2 text-[11px] text-[#a6909f] mt-1">
        <span className="truncate">{engine.pieceTotal} pieces{meta.hard ? <> · <span className="text-[#fb7c37] font-semibold">hard</span></> : ''}{meta.mystery ? ' · mystery' : ''}{meta.credit && !meta.mystery ? <> · <span className="hidden sm:inline">picture by </span>{meta.credit.url ? <a href={meta.credit.url} target="_blank" rel="noreferrer" className="text-[#fb7c37] hover:underline">{meta.credit.name}</a> : meta.credit.name}</> : null}</span>
        <span className="ml-auto flex items-center gap-1 tabular-nums shrink-0"><Timer size={11} />{formatDuration(elapsed)}</span>
      </div>
    </div>
  );
}

// ── Players (top right, always visible) ─────────────────────────────────────
function Roster({ engine, onInvite }: { engine: PuzzleEngine; onInvite: () => void }) {
  const [open, setOpen] = useState(() => window.innerWidth >= 640);
  // by the row's id (names can repeat, e.g. someone's guest row and account row); by name only for an older server
  const statById = new Map(engine.stats.filter(s => s.k).map(s => [s.k, s.c]));
  const statByName = new Map([...engine.stats].reverse().map(s => [s.name, s.c]));
  const merges = Math.max(1, engine.pieceTotal - 1); // joins needed to finish the puzzle
  const players = [...engine.players.values()]
    .map(p => ({ p, c: (p.sk ? statById.get(p.sk) : statByName.get(p.name)) || 0 }))
    .sort((a, b) => b.c - a.c || a.p.name.localeCompare(b.p.name));
  const mod = engine.isMod;
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${panel} h-11 px-3.5 flex items-center gap-2 hover:text-white`} aria-label="Show players">
        <Users size={17} className="text-[#fb7c37]" />
        <span className="tb-display text-[17px]">{players.length}<span className="text-[#a6909f]">/{engine.meta?.maxPlayers}</span></span>
        <ChevronDown size={14} className="text-[#a6909f]" />
      </button>
    );
  }
  return (
    <div className={`${panel} w-[min(280px,calc(100vw-24px))] overflow-hidden`}>
      <div className="tb-glowtop flex items-center gap-2 pl-3.5 pr-2 py-2">
        <span className="tb-display text-[17px] text-white">Players <span className="text-[#fb7c37]">{players.length}/{engine.meta?.maxPlayers}</span></span>
        <button type="button" className={primaryBtn + ' ml-auto !px-2.5 !py-1 text-xs'} onClick={onInvite}><UserPlus size={13} /> Invite</button>
        <button type="button" onClick={() => setOpen(false)} className="h-7 w-7 rounded-full hover:bg-white/10 flex items-center justify-center text-[#c5b1bf]" aria-label="Hide players"><ChevronUp size={14} /></button>
      </div>
      <div className="max-h-[42vh] overflow-y-auto tb-scroll px-2 pb-2 space-y-1">
        {players.map(({ p, c }) => {
          const pct = Math.min(100, (c / merges) * 100);
          return (
            <div key={p.pid} className="group relative flex items-center gap-2 pl-1.5 pr-2 py-1 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] overflow-hidden">
              {/* the row itself fills up with the player's share of the puzzle */}
              <div className="absolute inset-y-0 left-0 transition-all duration-500 pointer-events-none" style={{ width: `${pct}%`, background: `linear-gradient(90deg, ${p.color}10, ${p.color}38)` }} />
              <div className="relative w-7 h-7 rounded-lg bg-black/25 flex items-center justify-center shrink-0">
                <CursorSwatch id={p.cursor} color={p.color} size={22} />
                {!!p.ghost && <span title="Using the faint picture in the frame" className="absolute -bottom-px -right-1 h-3.5 w-3.5 rounded-full bg-[#2a1a2b] ring-1 ring-white/30 flex items-center justify-center text-[#e6d9e2]"><Eye size={9} strokeWidth={2.5} /></span>}
              </div>
              <div className="relative min-w-0 flex-1 flex items-center gap-1 text-[13px] font-semibold">
                <span className="truncate" style={{ color: p.color }}>{p.name}</span>
                {p.verified && <BadgeCheck size={12} className="text-sky-300 shrink-0" />}
                {p.owner && <Crown size={12} className="text-amber-300 shrink-0" />}
                {p.pid === engine.you?.pid && <span className="text-[9px] font-bold uppercase tracking-wider text-[#a6909f]">you</span>}
              </div>
              <span className="relative text-[11px] text-[#c5b1bf] tabular-nums shrink-0" title={`${c} ${c === 1 ? 'piece' : 'pieces'} placed`}>{c} pcs</span>
              <span className="relative tb-display text-[15px] text-white tabular-nums shrink-0 w-11 text-right">{pct < 10 && pct > 0 ? pct.toFixed(1) : Math.round(pct)}%</span>
              {mod && p.pid !== engine.you?.pid && !p.owner && (
                <button type="button" title="Remove from puzzle" className="relative h-7 w-7 rounded-md opacity-0 group-hover:opacity-100 hover:bg-rose-500/20 text-rose-300 flex items-center justify-center shrink-0" onClick={() => engine.mod('kick', { p: p.pid })}><UserMinus size={14} /></button>
              )}
            </div>
          );
        })}
      </div>
      {engine.spectators > 0 && <div className="px-3.5 pb-2 text-[11px] text-[#a6909f] flex items-center gap-1"><Tv size={12} /> {engine.spectators} watching on stream overlays</div>}
    </div>
  );
}

// ── Share / invite / OBS ────────────────────────────────────────────────────
function SharePanel({ engine }: { engine: PuzzleEngine }) {
  const meta = engine.meta!;
  const origin = window.location.origin;
  const [withPw, setWithPw] = useState(false);
  const invite = `${origin}/games/puzzles/${meta.id}${withPw && meta.password ? `?pw=${encodeURIComponent(meta.password)}` : ''}`;
  const [o, setO] = useState({ pieces: true, frame: true, cursors: true, names: true, chat: false, progress: true, cam: 'table' as 'table' | 'frame' | 'follow', follow: '', transparent: true });
  const [view, setView] = useState<'board' | 'preview' | 'progress' | 'chat' | 'players'>('board');
  // Stream link: one overlay link per account that follows you to every puzzle
  const { user, openAuth } = useAuth();
  const [scope, setScope] = useState<'all' | 'room'>(user ? 'all' : 'room');
  const [streamKey, setStreamKey] = useState('');
  const [streamErr, setStreamErr] = useState('');
  const streamCall = useCallback(async (reset: boolean) => {
    if (!user) return;
    try {
      const token = await user.getIdToken();
      const r = await api<{ key: string }>('/api/puzzle-stream', reset ? { method: 'POST', body: { reset: true }, token } : { token });
      setStreamKey(r.key); setStreamErr('');
    } catch (e) { setStreamErr((e as Error).message); }
  }, [user]);
  useEffect(() => { if (user) streamCall(false); else setScope('room'); }, [user, streamCall]);
  const live = scope === 'all';
  const obsUrl = useMemo(() => {
    const key = live ? streamKey : meta.obsKey;
    if (!key) return '';
    const q = new URLSearchParams(live ? { s: key, view } : { k: key, view });
    if (view === 'board') {
      (['pieces', 'frame', 'cursors', 'names', 'chat', 'progress'] as const).forEach(k => q.set(k, o[k] ? '1' : '0'));
      q.set('cam', o.cam);
      if (o.cam === 'follow' && o.follow && !live) q.set('follow', o.follow);
      if (!o.transparent) q.set('bg', getSettings().bg.replace('#', ''));
    }
    return `${origin}/overlay/puzzle/${live ? 'live' : meta.id}?${q}`;
  }, [live, streamKey, meta.obsKey, meta.id, o, view, origin]);
  return (
    <Flyout title="Invite & stream" width="w-[360px]">
      <div className="px-1">
      <Eyebrow className="mb-1.5">Invite link</Eyebrow>
      <CopyField value={invite} />
      {engine.isMod && meta.password && <div className="mt-1"><Check2 checked={withPw} onChange={setWithPw} label="Include the password in the link" /></div>}
      <p className="text-xs text-[#a99bb3] mt-2">
        {meta.visibility === 'public' ? 'This puzzle is listed in the lobby.' : meta.visibility === 'unlisted' ? 'Only people with the link can find this puzzle.' : `Only members of ${meta.groupName || 'the group'} can join.`}
        {meta.hasPassword && !withPw ? ' They\'ll need the password.' : ''}
      </p>
      <div className="h-px bg-gradient-to-r from-white/15 to-transparent my-4" />
      <Eyebrow className="mb-1.5 flex items-center gap-1.5"><Tv size={13} /> Stream overlay (OBS)</Eyebrow>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-black/25 p-1 mb-3">
        {([['all', 'Every puzzle'], ['room', 'This puzzle only']] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setScope(k)} className={`rounded-lg py-1.5 text-xs font-semibold transition-all ${scope === k ? 'bg-white/15 text-white' : 'text-[#c5b1bf] hover:text-white'}`}>{l}</button>
        ))}
      </div>
      {live && !user ? (
        <p className="text-xs text-[#a6909f]">Get one overlay link that follows you to every puzzle you join, so you never have to change it in OBS. <button type="button" className="text-[#fb7c37] underline" onClick={() => openAuth('signin')}>Sign in</button> to get yours.</p>
      ) : live && !streamKey ? (
        <p className="text-xs text-[#a6909f]">{streamErr || 'Getting your stream link…'}</p>
      ) : !live && !meta.obsKey ? (
        <p className="text-xs text-[#a6909f]">Only the host can make overlay links for this puzzle. Ask them for one, or use your own <b className="text-[#e6d9e2]">Every puzzle</b> link.</p>
      ) : (
        <>
          <p className="text-xs text-[#a6909f] mb-3">Paste this into a <b className="text-[#e6d9e2]">Browser source</b> (1920×1080 works well). {live ? <>It always shows the <b className="text-[#e6d9e2]">last puzzle you joined</b>, so set it up once and it switches by itself.</> : 'It mirrors this table live.'} It doesn't use a player slot. Keep the link to yourself: anyone who has it can watch.</p>
          <div className="grid grid-cols-5 gap-1 mb-3">
            {([['board', 'Board'], ['preview', 'Picture'], ['progress', 'Progress'], ['chat', 'Chat'], ['players', 'Players']] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setView(k)} className={`rounded-lg py-1.5 text-xs font-semibold transition-all ${view === k ? 'bg-[#fb7c37] text-[#1a0c08] shadow-[0_4px_12px_-4px_rgba(251,124,55,0.8)]' : 'bg-white/[0.06] hover:bg-white/10'}`}>{l}</button>
            ))}
          </div>
          {view === 'board' && (
            <div className="grid grid-cols-2 gap-x-2 mb-2">
              {(['pieces', 'frame', 'cursors', 'names', 'progress', 'chat'] as const).map(k => (
                <Check2 key={k} checked={o[k]} onChange={vv => setO({ ...o, [k]: vv })} label={{ pieces: 'Pieces', frame: 'Frame', cursors: 'Cursors', names: 'Names', progress: 'Progress bar', chat: 'Chat' }[k]} />
              ))}
              <div className="col-span-2"><Check2 checked={o.transparent} onChange={vv => setO({ ...o, transparent: vv })} label="Transparent background" hint="Off = uses your current background colour." /></div>
              <div className="col-span-2 mt-1">
                <div className="text-xs text-[#a99bb3] mb-1">Camera</div>
                <div className="grid grid-cols-3 gap-1">
                  {([['table', 'Whole table'], ['frame', 'Frame only'], ['follow', live ? 'Follow me' : 'Follow player']] as const).map(([k, l]) => (
                    <button key={k} type="button" onClick={() => setO({ ...o, cam: k })} className={`rounded-lg py-1.5 text-xs font-semibold ${o.cam === k ? 'bg-white/20 text-white' : 'bg-white/[0.06] hover:bg-white/10'}`}>{l}</button>
                  ))}
                </div>
                {o.cam === 'follow' && !live && (
                  <select className={fieldCls + ' mt-2'} value={o.follow} onChange={e => setO({ ...o, follow: e.target.value })}>
                    <option value="">The owner</option>
                    {[...engine.players.values()].map(p => <option key={p.pid} value={p.name}>{p.name}</option>)}
                  </select>
                )}
              </div>
            </div>
          )}
          <CopyField value={obsUrl} />
          <div className="flex gap-2 mt-2">
            <a href={obsUrl} target="_blank" rel="noreferrer" className={ghostBtn + ' !py-1.5 text-xs flex-1'}><ExternalLink size={14} /> Open</a>
            <button type="button" className={ghostBtn + ' !py-1.5 text-xs flex-1'} onClick={() => live ? streamCall(true) : engine.mod('obsKey')} title="Old overlay links stop working">New link</button>
          </div>
        </>
      )}
      </div>
    </Flyout>
  );
}

// ── Chat ────────────────────────────────────────────────────────────────────
function Chat({ engine, open, setOpen, unread, inputRef }: { engine: PuzzleEngine; open: boolean; setOpen: (v: boolean) => void; unread: number; inputRef: React.RefObject<HTMLInputElement | null> }) {
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const disabled = !!engine.meta?.chatDisabled && !engine.isMod;
  const chat = engine.chat;
  useEffect(() => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight; }, [chat.length, open]);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${panel} absolute bottom-3 left-3 z-20 h-10 px-3.5 flex items-center gap-2 tb-display text-[15px] hover:text-white`}>
        <MessageSquare size={16} className="text-[#fb7c37]" /> Chat
        {unread > 0 && <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#fb7c37] text-[#1b1019] text-[11px] font-bold flex items-center justify-center">{unread}</span>}
      </button>
    );
  }
  return (
    <div className={`${panel} absolute bottom-3 left-3 z-20 w-[min(340px,calc(100vw-80px))] flex flex-col overflow-hidden`}>
      <div className="tb-glowtop flex items-center justify-between px-3.5 py-2">
        <span className="tb-display text-[15px] text-white flex items-center gap-2"><MessageSquare size={14} className="text-[#fb7c37]" /> Table chat {engine.meta?.chatDisabled && <span className="text-[10px] text-rose-300 normal-case">(muted)</span>}</span>
        <button type="button" onClick={() => setOpen(false)} className="h-6 w-6 rounded-full hover:bg-white/10 flex items-center justify-center" aria-label="Hide chat"><ChevronDown size={14} /></button>
      </div>
      <div ref={listRef} className="h-44 sm:h-52 overflow-y-auto tb-scroll px-3 py-2 space-y-1 text-[13px] select-text">
        {chat.length === 0 && <div className="text-[#a6909f] text-xs">Nobody's said anything yet. Say hi!</div>}
        {chat.map(m => m.sys ? (
          <div key={m.id} className="text-[#a6909f] text-xs"><span className="text-[#fb7c37]">›</span> {m.text}</div>
        ) : (
          <div key={m.id} className="break-words">
            <span className="font-semibold" style={{ color: m.col }}>{m.n}</span>
            {m.v ? <BadgeCheck size={11} className="inline text-sky-300 ml-0.5 -mt-0.5" /> : null}
            <span className="text-[#a6909f]"> </span><span className="text-[#efe4ec]">{m.text}</span>
          </div>
        ))}
      </div>
      <form className="flex gap-1.5 p-2 border-t border-white/[0.07]" onSubmit={e => { e.preventDefault(); if (text.trim()) { engine.sendChat(text); setText(''); } }}>
        <input ref={inputRef} value={text} onChange={e => setText(e.target.value)} maxLength={300} disabled={disabled}
          onKeyDown={e => { if (e.key === 'Escape') (e.target as HTMLInputElement).blur(); }}
          placeholder={disabled ? 'The host muted chat' : 'Say something…'} className={fieldCls + ' !py-1.5'} />
        <button type="submit" className={primaryBtn + ' !px-3 shrink-0'} disabled={disabled || !text.trim()} aria-label="Send"><Send size={15} /></button>
      </form>
    </div>
  );
}

// ── Preview window ──────────────────────────────────────────────────────────
function PreviewWindow({ engine, onClose }: { engine: PuzzleEngine; onClose: () => void }) {
  const meta = engine.meta!;
  const settings = useSettings();
  const [pos, setPos] = useState(() => ({ x: Math.max(8, window.innerWidth / 2 - 300), y: 70 }));
  const [size, setSize] = useState(() => { const w = Math.min(600, window.innerWidth - 16); return { w, h: w * meta.h / meta.w + 36 }; });
  const drag = useRef<{ dx: number; dy: number; mode: 'move' | 'resize'; sw: number; sh: number; sx: number; sy: number } | null>(null);
  useEffect(() => {
    const mv = (e: PointerEvent) => {
      const d = drag.current; if (!d) return;
      if (d.mode === 'move') setPos({ x: Math.max(0, Math.min(window.innerWidth - 80, e.clientX - d.dx)), y: Math.max(0, Math.min(window.innerHeight - 40, e.clientY - d.dy)) });
      else { const w = Math.max(200, d.sw + e.clientX - d.sx); setSize({ w, h: w * meta.h / meta.w + 36 }); }
    };
    const up = () => { drag.current = null; };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
  }, [meta.w, meta.h]);
  const src = apiUrl(meta.img);
  return (
    <div className={`${panel} absolute z-40 flex flex-col overflow-hidden`} style={{ left: pos.x, top: pos.y, width: size.w, height: size.h }}>
      <div className="tb-glowtop h-9 flex items-center justify-between pl-3 pr-1.5 cursor-move shrink-0"
        onPointerDown={e => { if ((e.target as HTMLElement).closest('button,a')) return; drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y, mode: 'move', sw: 0, sh: 0, sx: 0, sy: 0 }; }}>
        <div className="tb-display text-[15px] truncate">
          {meta.credit ? <>Picture · <span className="text-[#fb7c37]">{meta.credit.name}</span></> : meta.name}
        </div>
        <div className="flex gap-1">
          <a href={src} target="_blank" rel="noreferrer" className={iconBtn + ' !h-7 !w-7'} title="Open in new tab"><ExternalLink size={14} /></a>
          <button type="button" className={iconBtn + ' !h-7 !w-7' + (settings.ghost ? ' bg-white/20' : '')} title="Faint picture in the frame" onClick={() => setSettings(s => ({ ...s, ghost: !s.ghost }))}>{settings.ghost ? <EyeOff size={14} /> : <Eye size={14} />}</button>
          <button type="button" className={iconBtn + ' !h-7 !w-7 hover:!bg-rose-500/20'} title="Close" onClick={onClose}><X size={14} /></button>
        </div>
      </div>
      <LivePicture engine={engine} src={src} className="flex-1 min-h-0 w-full object-contain bg-black/30" />
      <div className="absolute bottom-0 right-0 w-4 h-4 cursor-se-resize" style={{ background: 'linear-gradient(135deg, transparent 50%, rgba(255,255,255,0.6) 50%)' }}
        onPointerDown={e => { e.stopPropagation(); drag.current = { dx: 0, dy: 0, mode: 'resize', sw: size.w, sh: size.h, sx: e.clientX, sy: e.clientY }; }} />
    </div>
  );
}

// ── Completion ──────────────────────────────────────────────────────────────
function DoneModal({ engine, onClose, onDelete }: { engine: PuzzleEngine; onClose: () => void; onDelete?: () => void }) {
  const d = engine.done!;
  const meta = engine.meta!;
  const time = d.startedAt ? d.at - d.startedAt : 0;
  const top = d.stats.slice(0, 10);
  const total = top.reduce((a, s) => a + s.c, 0) || 1;
  return (
    <Modal title={<span className="flex items-center gap-2"><Trophy className="text-[#fb7c37]" size={22} /> Finished!</span>} onClose={onClose} width="max-w-md">
      {/* animated puzzles keep playing here (LivePicture follows the GIF); still ones show the full picture */}
      <LivePicture engine={engine} src={apiUrl(meta.img)} className="block w-full h-auto rounded-xl mb-4 ring-1 ring-white/10 shadow-[0_10px_30px_-10px_rgba(251,124,55,0.5)]" />
      <div className="grid grid-cols-3 gap-2 text-center mb-4">
        <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] py-2"><div className="tb-display text-2xl text-[#fb7c37]">{engine.pieceTotal}</div><div className="text-[11px] text-[#a6909f]">pieces</div></div>
        <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] py-2"><div className="tb-display text-2xl text-[#fb7c37] tabular-nums">{formatDuration(time)}</div><div className="text-[11px] text-[#a6909f]">time</div></div>
        <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] py-2"><div className="tb-display text-2xl text-[#fb7c37]">{d.stats.length}</div><div className="text-[11px] text-[#a6909f]">puzzlers</div></div>
      </div>
      {top.length > 0 && (
        <div className="space-y-1.5 mb-4">
          {top.map((s, i) => (
            <div key={s.name + i} className="flex items-center gap-2 text-sm">
              <span className={`w-5 text-right tb-display ${i === 0 ? 'text-[#fb7c37]' : 'text-[#a6909f]'}`}>{i + 1}</span>
              <span className="w-28 truncate" style={{ color: s.color }}>{s.name}</span>
              <div className="flex-1 h-2 rounded-full bg-white/10 overflow-hidden"><div className="h-full" style={{ width: `${(s.c / total) * 100}%`, background: s.color }} /></div>
              <span className="w-10 text-right tabular-nums text-[#d8cde0]">{s.c}</span>
            </div>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <button type="button" className={ghostBtn + ' flex-1'} onClick={onClose}>Keep looking</button>
        <Link to="/games/puzzles/new" className={primaryBtn + ' flex-1'}>New puzzle</Link>
      </div>
      {onDelete && (
        <button type="button" onClick={onDelete} className="mt-3 w-full text-sm text-[#a6909f] hover:text-rose-400 flex items-center justify-center gap-1.5 py-1">
          <Trash2 size={14} /> Done with it? Delete this puzzle
        </button>
      )}
    </Modal>
  );
}

function HelpModal({ onClose, hard }: { onClose: () => void; hard: boolean }) {
  const s = getSettings().controls;
  const rows: [string, string][] = [
    ['Move a piece', 'Drag it with the left mouse button'],
    ['Move around', 'Drag empty space, or ' + [s.keys.up, s.keys.left, s.keys.down, s.keys.right].map(keyLabel).join(' ')],
    ['Zoom', 'Mouse wheel, or ' + keyLabel(s.keys.zoomOut) + ' / ' + keyLabel(s.keys.zoomIn)],
    ['Rotate (hard mode)', `Click a piece, or ${keyLabel(s.keys.rotCCW)} / ${keyLabel(s.keys.rotCW)} while holding it`],
    ['Pocket pieces', 'Right-click pieces to carry a few at once, right-click open table to put them down one at a time'],
    ['On a phone', 'Press and hold a piece to pocket it, tap open table (or Put one down) to drop it, pinch to zoom'],
    ['Find strays', `${keyLabel(s.keys.highlight)} spotlights every loose piece`],
    ['See the picture', `${keyLabel(s.keys.preview)} (not in mystery puzzles)`],
    ['Chat', `${keyLabel(s.keys.chat)} to type`],
  ];
  return (
    <Modal title="How it works" onClose={onClose} width="max-w-lg">
      <p className="text-sm text-[#e6d9e2] mb-3">Drop a piece next to its neighbour and it clicks into place. Pieces that belong in the frame lock there. Everyone at the table builds the same puzzle together, live.{hard ? ' Hard mode is on, so pieces also need turning.' : ''}</p>
      <div className="space-y-1.5 text-sm">
        {rows.map(([k, val]) => <div key={k} className="flex gap-3 rounded-xl bg-white/[0.035] px-3 py-2"><span className="w-32 shrink-0 font-semibold text-[#fb7c37]">{k}</span><span className="text-[#e6d9e2]">{val}</span></div>)}
      </div>
      <p className="text-xs text-[#a6909f] mt-3">Every button and key can be changed in Settings.</p>
    </Modal>
  );
}
