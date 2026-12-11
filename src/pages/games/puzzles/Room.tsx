import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Puzzle, Image as ImageIcon, Users, Share2, Settings, Maximize, Minimize, ChevronUp, ChevronDown, LayoutGrid, Frame,
  Shuffle, Sparkles, Crosshair, Lock, Unlock, MessageSquare, MessageSquareOff, RotateCcw, Trash2, ExternalLink, X, Copy,
  Check, Send, Crown, UserPlus, Tv, ArrowLeft, Plus, Minus, Expand, BadgeCheck, Timer, Trophy, Ghost, UserMinus, HelpCircle,
  Dices, KeyRound, Eye, EyeOff,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import AuthModal from '@/components/auth/AuthModal';
import { PuzzleEngine, type EngineEvent } from '@/puzzle/engine';
import { apiUrl, addRecentRoom, formatDuration, getRoomKeys, forgetRecentRoom } from '@/puzzle/api';
import { getSettings, setSettings, subscribeSettings, useProfile, useSettings, keyLabel } from '@/puzzle/settings';
import { usePuzzleAccount } from '@/puzzle/account';
import { cursorDef } from '@/puzzle/cursors';
import SettingsModal from './SettingsModal';
import { panel, iconBtn, fieldCls, primaryBtn, ghostBtn, Modal, ProfileEditor, CursorSwatch, RANGE_CSS, Check2 } from './ui';

type Pop = 'menu' | 'org' | 'bg' | 'players' | 'share' | null;
type OrgAction = 'organize' | 'organizeAll' | 'shuffle' | 'shuffleAll' | 'zones';
const ORG_LABEL: Record<OrgAction, string> = {
  organize: 'Organize pieces outside frame', organizeAll: 'Organize all pieces', zones: 'Organize pieces by zones',
  shuffle: 'Shuffle pieces outside frame', shuffleAll: 'Shuffle all pieces',
};
const BG_SWATCHES = ['#4e8d89', '#2f6f4f', '#3b5b8c', '#5b3f7a', '#7a3f55', '#8a5a2b', '#1b1019', '#26262b', '#555a63', '#9aa3ad', '#d9d2c5', '#f3efe7'];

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

function MenuItem({ icon, children, onClick, hint, danger, disabled }: { icon: ReactNode; children: ReactNode; onClick: () => void; hint?: string; danger?: boolean; disabled?: boolean }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick}
      className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-left text-[15px] transition-colors disabled:opacity-40 ${danger ? 'text-rose-300 hover:bg-rose-500/10' : 'hover:bg-white/[0.07]'}`}>
      <span className="shrink-0 opacity-90">{icon}</span>
      <span className="flex-1">{children}{hint && <span className="text-[#a99bb3]"> ({hint})</span>}</span>
    </button>
  );
}

// ── Join gate ───────────────────────────────────────────────────────────────
function Gate({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-0 bg-[#1b1019] flex items-center justify-center p-4 overflow-y-auto">
      <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(ellipse at top, rgba(251,124,55,0.18), transparent 60%)' }} />
      <div className={`${panel} relative w-full max-w-lg p-6`}>{children}</div>
    </div>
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
  const [toolbarHidden, setToolbarHidden] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [confirm, setConfirm] = useState<OrgAction | null>(null);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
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

  useEffect(() => {
    if (!engine) return;
    engine.onEvent = (e: EngineEvent) => {
      switch (e.type) {
        case 'toast': toast(e.text); break;
        case 'chat': if (!chatOpenRef.current && !e.msg.sys) setUnread(u => u + 1); break;
        case 'done': setShowDone(true); break;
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
        <style>{RANGE_CSS}</style>
        <div className="flex items-center gap-2 text-[#fb7c37] text-xs font-semibold uppercase tracking-widest mb-1"><Puzzle size={14} /> Jigsaw puzzle</div>
        <h1 className="text-2xl font-semibold mb-1">Join as a guest</h1>
        <p className="text-sm text-[#a99bb3] mb-4">Everyone in the room sees your name and cursor. You can change this any time in Settings → Players.</p>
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
        <div className="flex items-center gap-2 text-[#fb7c37] text-xs font-semibold uppercase tracking-widest mb-2"><Puzzle size={14} /> Jigsaw puzzle</div>
        {needsPw ? (
          <form onSubmit={e => { e.preventDefault(); setPassword(pwDraft); }}>
            <h1 className="text-2xl font-semibold mb-1 flex items-center gap-2"><KeyRound size={22} /> Password needed</h1>
            <p className="text-sm text-[#a99bb3] mb-4">{password ? 'That password didn\'t work. Try again.' : 'Ask whoever invited you for the room password.'}</p>
            <input autoFocus type="password" className={fieldCls} value={pwDraft} onChange={e => setPwDraft(e.target.value)} placeholder="Room password" />
            <button type="submit" className={primaryBtn + ' w-full mt-3'} disabled={!pwDraft}>Join</button>
          </form>
        ) : error.code === 'registered' || (error.code === 'group' && !user) ? (
          <>
            <h1 className="text-2xl font-semibold mb-1">Sign in to join</h1>
            <p className="text-sm text-[#a99bb3] mb-4">{error.text}</p>
            <button type="button" className={primaryBtn + ' w-full'} onClick={() => openAuth('signin')}>Sign in or create an account</button>
          </>
        ) : (
          <>
            <h1 className="text-2xl font-semibold mb-1">{error.code === 'full' ? 'This puzzle is full' : error.code === 'kicked' ? 'Removed' : error.code === 'offline' ? 'Connection lost' : 'Can\'t open this puzzle'}</h1>
            <p className="text-sm text-[#a99bb3] mb-4">{error.text}</p>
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
  const players = engine ? [...engine.players.values()] : [];
  void v;

  return (
    <div className="fixed inset-0 overflow-hidden select-none text-[#ece4f0]" style={{ background: settings.bg }}>
      <Helmet><title>{meta ? `${meta.name} | Puzzles | TrueBeast` : 'Puzzle | TrueBeast'}</title></Helmet>
      <style>{RANGE_CSS}</style>
      <canvas key={settings.perf.lowLatency ? 'll' : 'n'} ref={canvasRef} className="absolute inset-0 w-full h-full touch-none" />

      {/* Loading */}
      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#1b1019]/70 z-20">
          <div className={`${panel} px-6 py-5 w-72 text-center`}>
            <Puzzle className="mx-auto mb-2 text-[#fb7c37] animate-pulse" />
            <div className="text-sm mb-2">{status === 'loading' ? 'Cutting the pieces…' : 'Connecting…'}</div>
            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-[#fb7c37] transition-all" style={{ width: `${Math.round((engine?.loadProgress || 0) * 100)}%` }} /></div>
          </div>
        </div>
      )}
      {engine && ready && !engine.connected && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 rounded-lg bg-amber-500/90 text-[#1b1019] text-sm font-medium px-3 py-1.5">Reconnecting…</div>
      )}

      {/* Toolbar */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center" data-pop>
        {!toolbarHidden && (
          <div className={`${panel} rounded-t-none border-t-0 flex items-center gap-1.5 px-2 py-1.5`}>
            <div className="relative">
              <button type="button" className={iconBtn + ' border-0 bg-transparent'} onClick={() => setPop(pop === 'menu' ? null : 'menu')} title="Menu">
                <img src="/assets/logos/tb.png" alt="TrueBeast" className="h-6 w-6 object-contain" />
              </button>
              {pop === 'menu' && (
                <div className={`${panel} absolute left-0 top-11 w-64 p-1.5`}>
                  <MenuItem icon={<ArrowLeft size={18} />} onClick={() => navigate('/games/puzzles')}>Back to lobby</MenuItem>
                  <MenuItem icon={<Plus size={18} />} onClick={() => navigate('/games/puzzles/new')}>New puzzle</MenuItem>
                  <MenuItem icon={<HelpCircle size={18} />} onClick={() => { setPop(null); setShowHelp(true); }}>How to play</MenuItem>
                  {engine?.done && <MenuItem icon={<Trophy size={18} />} onClick={() => { setPop(null); setShowDone(true); }}>Results</MenuItem>}
                </div>
              )}
            </div>
            <span className="w-px h-6 bg-white/15" />
            <div className="relative">
              <button type="button" className={iconBtn + (pop === 'org' ? ' bg-white/15' : '')} onClick={() => setPop(pop === 'org' ? null : 'org')} title="Organize"><Puzzle size={18} /></button>
              {pop === 'org' && (
                <div className={`${panel} absolute left-1/2 -translate-x-1/2 sm:left-0 sm:translate-x-0 top-11 w-[300px] p-1.5`}>
                  <div className="px-3 pt-1.5 pb-1 text-xs font-semibold text-[#a99bb3] uppercase tracking-wider">Organization</div>
                  <MenuItem icon={<LayoutGrid size={18} />} disabled={!engine?.canAct} onClick={() => runOrg('zones')}>Organize pieces by zones</MenuItem>
                  <MenuItem icon={<Frame size={18} />} disabled={!engine?.canAct} onClick={() => runOrg('organize')} hint={keyLabel(settings.controls.keys.organize)}>Organize pieces outside frame</MenuItem>
                  <MenuItem icon={<Shuffle size={18} />} disabled={!engine?.canAct} onClick={() => runOrg('shuffle')} hint={keyLabel(settings.controls.keys.shuffle)}>Shuffle pieces outside frame</MenuItem>
                  <MenuItem icon={<LayoutGrid size={18} />} disabled={!engine?.canAct} onClick={() => runOrg('organizeAll')} hint={keyLabel(settings.controls.keys.organizeAll)}>Organize all pieces</MenuItem>
                  <MenuItem icon={<Dices size={18} />} disabled={!engine?.canAct} onClick={() => runOrg('shuffleAll')} hint={keyLabel(settings.controls.keys.shuffleAll)}>Shuffle all pieces</MenuItem>
                  <div className="my-1 border-t border-white/10" />
                  <MenuItem icon={<Sparkles size={18} />} onClick={() => { engine?.toggleHighlight(); setPop(null); }} hint={keyLabel(settings.controls.keys.highlight)}>{engine?.highlightOn ? 'Turn off highlight' : 'Toggle highlight'}</MenuItem>
                  <MenuItem icon={<Crosshair size={18} />} onClick={() => { engine?.center(); setPop(null); }} hint={keyLabel(settings.controls.keys.center)}>Find center</MenuItem>
                  <MenuItem icon={<Expand size={18} />} onClick={() => { engine?.fitAll(); setPop(null); }} hint={keyLabel(settings.controls.keys.fit)}>Show everything</MenuItem>
                  <MenuItem icon={<Ghost size={18} />} disabled={!!meta?.mystery} onClick={() => setSettings(s => ({ ...s, ghost: !s.ghost }))}>{settings.ghost ? 'Hide ghost image in frame' : 'Show ghost image in frame'}</MenuItem>
                  {mod && (
                    <>
                      <div className="my-1 border-t border-white/10" />
                      <div className="px-3 pt-1.5 pb-1 text-xs font-semibold text-[#a99bb3] uppercase tracking-wider">Moderation</div>
                      <MenuItem danger icon={meta?.locked ? <Unlock size={18} /> : <Lock size={18} />} onClick={() => engine?.mod('lock', { v: !meta?.locked })}>{meta?.locked ? 'Unlock puzzle' : 'Lock puzzle'}</MenuItem>
                      <MenuItem danger icon={meta?.chatDisabled ? <MessageSquare size={18} /> : <MessageSquareOff size={18} />} onClick={() => engine?.mod('chat', { v: !!meta?.chatDisabled })}>{meta?.chatDisabled ? 'Enable chat' : 'Disable chat'}</MenuItem>
                      <MenuItem danger icon={<RotateCcw size={18} />} onClick={() => { setPop(null); setShowSettings(true); }}>Restart or delete…</MenuItem>
                    </>
                  )}
                </div>
              )}
            </div>
            <button type="button" className={iconBtn + (showPreview ? ' bg-white/15' : '')} disabled={!meta || meta.mystery} onClick={() => setShowPreview(p => !p)} title={meta?.mystery ? 'Mystery puzzle: no preview' : `Preview (${keyLabel(settings.controls.keys.preview)})`}>
              <ImageIcon size={18} />
            </button>
            <div className="relative">
              <button type="button" className={iconBtn} onClick={() => setPop(pop === 'bg' ? null : 'bg')} title="Background colour (only you see this)">
                <span className="h-5 w-5 rounded-[5px] border border-white/40" style={{ background: settings.bg }} />
              </button>
              {pop === 'bg' && (
                <div className={`${panel} absolute left-1/2 -translate-x-1/2 top-11 w-60 p-3`}>
                  <div className="text-xs text-[#a99bb3] mb-2">Background colour · only you see this</div>
                  <div className="grid grid-cols-6 gap-1.5">
                    {BG_SWATCHES.map(c => (
                      <button key={c} type="button" onClick={() => setSettings(s => ({ ...s, bg: c }))} className={`h-8 rounded-md border-2 ${settings.bg === c ? 'border-white' : 'border-white/10'}`} style={{ background: c }} aria-label={c} />
                    ))}
                  </div>
                  <label className="flex items-center gap-2 mt-3 text-sm cursor-pointer">
                    <input type="color" value={settings.bg} onChange={e => setSettings(s => ({ ...s, bg: e.target.value }))} className="h-8 w-10 rounded bg-transparent cursor-pointer" />
                    Custom colour
                  </label>
                </div>
              )}
            </div>
            <span className="w-px h-6 bg-white/15" />
            <div className="relative">
              <button type="button" className={iconBtn + ' relative'} onClick={() => setPop(pop === 'players' ? null : 'players')} title="Players">
                <Users size={18} />
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#fb7c37] text-[#1b1019] text-[11px] font-bold flex items-center justify-center">{players.length}</span>
              </button>
              {pop === 'players' && engine && <PlayersPanel engine={engine} onInvite={() => setPop('share')} />}
            </div>
            <div className="relative">
              <button type="button" className={iconBtn} onClick={() => setPop(pop === 'share' ? null : 'share')} title="Invite & share"><Share2 size={18} /></button>
              {pop === 'share' && engine && <SharePanel engine={engine} />}
            </div>
            <button type="button" className={iconBtn} onClick={() => setShowSettings(true)} title="Settings"><Settings size={18} /></button>
            <span className="w-px h-6 bg-white/15" />
            <button type="button" className={iconBtn} onClick={toggleFullscreen} title="Fullscreen">{fullscreen ? <Minimize size={18} /> : <Maximize size={18} />}</button>
          </div>
        )}
        <button type="button" onClick={() => { setToolbarHidden(h => !h); setPop(null); }}
          className={`${panel} rounded-t-none border-t-0 h-5 w-8 flex items-center justify-center`} title={toolbarHidden ? 'Show toolbar' : 'Hide toolbar'}>
          {toolbarHidden ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>
      </div>

      {/* HUD: name, progress, timer */}
      {meta && ready && <Hud engine={engine!} />}

      {/* Zoom controls */}
      {ready && (
        <div className="absolute bottom-3 right-3 z-20 flex flex-col gap-1.5">
          <button type="button" className={`${iconBtn} ${panel}`} onClick={() => engine?.zoomBy(1.25)} title={`Zoom in (${keyLabel(settings.controls.keys.zoomIn)})`}><Plus size={18} /></button>
          <button type="button" className={`${iconBtn} ${panel}`} onClick={() => engine?.zoomBy(0.8)} title={`Zoom out (${keyLabel(settings.controls.keys.zoomOut)})`}><Minus size={18} /></button>
          <button type="button" className={`${iconBtn} ${panel}`} onClick={() => engine?.fitAll()} title="Show everything"><Expand size={18} /></button>
          {meta?.hard && (
            <div className={`${panel} text-[10px] text-center px-1 py-1 leading-tight`}>Hard<br />mode</div>
          )}
        </div>
      )}
      {engine && engine.pocket.length > 0 && (
        <div className={`${panel} absolute bottom-3 right-16 z-20 px-3 py-1.5 text-sm`}>Pocket: {engine.pocket.length}/10 · click empty space to place</div>
      )}
      {meta?.locked && ready && (
        <div className={`${panel} absolute top-16 right-3 z-20 px-3 py-1.5 text-sm flex items-center gap-2`}><Lock size={14} /> {mod ? 'Locked for everyone else' : 'The owner locked this puzzle'}</div>
      )}

      {/* Chat */}
      {engine && ready && !you?.spectator && (
        <Chat engine={engine} open={chatOpen} setOpen={setChatOpen} unread={unread} inputRef={chatInputRef} />
      )}

      {/* Preview */}
      {showPreview && meta && !meta.mystery && <PreviewWindow engine={engine!} onClose={() => setShowPreview(false)} />}

      {/* Toasts */}
      <div className="absolute top-20 left-1/2 -translate-x-1/2 z-[90] flex flex-col items-center gap-2 pointer-events-none">
        {toasts.map(t => <div key={t.id} className={`${panel} px-4 py-2 text-sm`}>{t.text}</div>)}
      </div>

      {confirm && engine && (
        <Modal title={ORG_LABEL[confirm]} onClose={() => setConfirm(null)} width="max-w-md"
          footer={<>
            <button type="button" className={ghostBtn} onClick={() => setConfirm(null)}>Cancel</button>
            <button type="button" className={primaryBtn} onClick={() => { engine.act(confirm); setConfirm(null); }}>{confirm.startsWith('shuffle') ? 'Shuffle' : 'Organize'}</button>
          </>}>
          <p className="text-sm text-[#d8cde0]">
            {confirm === 'zones' ? 'Sorts every loose piece around the frame: edge pieces together, then the rest grouped by colour.'
              : confirm === 'organize' ? 'Lines up every loose piece that\'s outside the frame into neat rows around it.'
              : confirm === 'organizeAll' ? 'Lines up every loose piece, including ones inside the frame, into neat rows around it.'
              : confirm === 'shuffle' ? 'Scatters every loose piece and group outside the frame to random spots.'
              : 'Scatters every loose piece and group to random spots around the frame.'}
            {' '}This moves pieces for everyone in the room.
          </p>
          <p className="text-xs text-[#a99bb3] mt-2">Tip: hold {keyLabel(settings.controls.forceMod === 'ctrl' ? 'Ctrl' : settings.controls.forceMod === 'alt' ? 'Alt' : 'Shift')} with the hotkey to skip this.</p>
        </Modal>
      )}
      {showSettings && <SettingsModal engine={engine} onClose={() => setShowSettings(false)} />}
      {showHelp && <HelpModal onClose={() => setShowHelp(false)} hard={!!meta?.hard} />}
      {showDone && engine?.done && <DoneModal engine={engine} onClose={() => setShowDone(false)} />}
      <AuthModal />
    </div>
  );
}

// ── HUD ─────────────────────────────────────────────────────────────────────
function Hud({ engine }: { engine: PuzzleEngine }) {
  const now = useNow(1000);
  const meta = engine.meta!;
  const p = engine.progress;
  const elapsed = meta.startedAt ? (meta.completedAt || now) - meta.startedAt : 0;
  return (
    <div className={`${panel} absolute top-3 left-3 z-20 px-3 py-2 w-[min(280px,calc(100vw-24px))] hidden sm:block`}>
      <div className="text-sm font-semibold truncate" title={meta.name}>{meta.name}</div>
      {meta.credit && !meta.mystery && (
        <div className="text-xs text-[#a99bb3] truncate">Photo by {meta.credit.url ? <a href={meta.credit.url} target="_blank" rel="noreferrer" className="text-[#fb7c37] hover:underline">{meta.credit.name}</a> : meta.credit.name}</div>
      )}
      <div className="flex items-center gap-2 mt-2">
        <div className="flex-1 h-2 rounded-full bg-white/10 overflow-hidden"><div className="h-full rounded-full bg-[#fb7c37] transition-all duration-500" style={{ width: `${p * 100}%` }} /></div>
        <span className="text-xs font-semibold tabular-nums">{Math.floor(p * 100)}%</span>
      </div>
      <div className="flex items-center justify-between text-xs text-[#a99bb3] mt-1.5">
        <span>{engine.pieceTotal} pieces{meta.hard ? ' · hard' : ''}{meta.mystery ? ' · mystery' : ''}</span>
        <span className="flex items-center gap-1 tabular-nums"><Timer size={12} />{formatDuration(elapsed)}</span>
      </div>
    </div>
  );
}

// ── Players ─────────────────────────────────────────────────────────────────
function PlayersPanel({ engine, onInvite }: { engine: PuzzleEngine; onInvite: () => void }) {
  const players = [...engine.players.values()];
  const statByName = new Map(engine.stats.map(s => [s.name, s.c]));
  const mod = engine.isMod;
  return (
    <div className={`${panel} absolute right-0 sm:right-auto sm:left-1/2 sm:-translate-x-1/2 top-11 w-[300px] p-2`}>
      <div className="flex items-center justify-between px-2 pt-1 pb-2">
        <div className="text-sm font-semibold">Players <span className="text-[#a99bb3] font-normal">{players.length}/{engine.meta?.maxPlayers}</span></div>
        <button type="button" className={primaryBtn + ' !px-2.5 !py-1 text-xs'} onClick={onInvite}><UserPlus size={14} /> Invite</button>
      </div>
      <div className="max-h-[50vh] overflow-y-auto tb-scroll">
        {players.map(p => (
          <div key={p.pid} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/[0.05]">
            <div className="w-9 h-9 rounded-lg bg-white/[0.05] flex items-center justify-center shrink-0"><CursorSwatch id={p.cursor} color={p.color} size={30} /></div>
            <div className="min-w-0 flex-1">
              <div className="text-sm truncate flex items-center gap-1" style={{ color: p.color }}>
                {p.name}
                {p.verified && <BadgeCheck size={13} className="text-sky-300 shrink-0" />}
                {p.owner && <Crown size={13} className="text-amber-300 shrink-0" />}
                {p.pid === engine.you?.pid && <span className="text-[10px] text-[#a99bb3]">(you)</span>}
              </div>
              <div className="text-[11px] text-[#a99bb3]">{statByName.get(p.name) || 0} connections · {cursorDef(p.cursor).name}</div>
            </div>
            {mod && p.pid !== engine.you?.pid && !p.owner && (
              <button type="button" title="Remove from puzzle" className="h-7 w-7 rounded-md hover:bg-rose-500/20 text-rose-300 flex items-center justify-center" onClick={() => engine.mod('kick', { p: p.pid })}><UserMinus size={14} /></button>
            )}
          </div>
        ))}
      </div>
      {engine.spectators > 0 && <div className="px-2 pt-2 text-xs text-[#a99bb3] flex items-center gap-1"><Tv size={12} /> {engine.spectators} watching (overlays)</div>}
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
  const obsUrl = useMemo(() => {
    if (!meta.obsKey) return '';
    const q = new URLSearchParams({ k: meta.obsKey, view });
    if (view === 'board') {
      (['pieces', 'frame', 'cursors', 'names', 'chat', 'progress'] as const).forEach(k => q.set(k, o[k] ? '1' : '0'));
      q.set('cam', o.cam);
      if (o.cam === 'follow' && o.follow) q.set('follow', o.follow);
      if (!o.transparent) q.set('bg', getSettings().bg.replace('#', ''));
    }
    return `${origin}/overlay/puzzle/${meta.id}?${q}`;
  }, [meta.obsKey, meta.id, o, view, origin]);
  return (
    <div className={`${panel} absolute right-0 top-11 w-[min(360px,calc(100vw-16px))] p-4 max-h-[80vh] overflow-y-auto tb-scroll`}>
      <div className="text-sm font-semibold mb-2 flex items-center gap-2"><UserPlus size={16} /> Invite players</div>
      <CopyField value={invite} />
      {engine.isMod && meta.password && <div className="mt-1"><Check2 checked={withPw} onChange={setWithPw} label="Include the password in the link" /></div>}
      <p className="text-xs text-[#a99bb3] mt-2">
        {meta.visibility === 'public' ? 'This puzzle is listed in the lobby.' : meta.visibility === 'unlisted' ? 'Only people with the link can find this puzzle.' : `Only members of ${meta.groupName || 'the group'} can join.`}
        {meta.hasPassword && !withPw ? ' They\'ll need the password.' : ''}
      </p>
      <div className="border-t border-white/10 my-4" />
      <div className="text-sm font-semibold mb-1 flex items-center gap-2"><Tv size={16} /> OBS overlay</div>
      {!meta.obsKey ? (
        <p className="text-xs text-[#a99bb3]">Only the puzzle owner can make overlay links. Ask them for one.</p>
      ) : (
        <>
          <p className="text-xs text-[#a99bb3] mb-3">Add as a <b>Browser source</b> in OBS (e.g. 1920×1080). It shows the puzzle live and doesn't take a player slot. Keep it private: anyone with it can watch.</p>
          <div className="grid grid-cols-5 gap-1 mb-3">
            {([['board', 'Board'], ['preview', 'Picture'], ['progress', 'Progress'], ['chat', 'Chat'], ['players', 'Players']] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setView(k)} className={`rounded-md py-1.5 text-xs font-medium ${view === k ? 'bg-[#fb7c37] text-[#1b1019]' : 'bg-white/[0.06] hover:bg-white/10'}`}>{l}</button>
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
                  {([['table', 'Whole table'], ['frame', 'Frame only'], ['follow', 'Follow player']] as const).map(([k, l]) => (
                    <button key={k} type="button" onClick={() => setO({ ...o, cam: k })} className={`rounded-md py-1.5 text-xs ${o.cam === k ? 'bg-white/20' : 'bg-white/[0.06] hover:bg-white/10'}`}>{l}</button>
                  ))}
                </div>
                {o.cam === 'follow' && (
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
            <button type="button" className={ghostBtn + ' !py-1.5 text-xs flex-1'} onClick={() => engine.mod('obsKey')} title="Old overlay links stop working">Reset key</button>
          </div>
        </>
      )}
    </div>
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
      <button type="button" onClick={() => setOpen(true)} className={`${panel} absolute bottom-3 left-3 z-20 h-10 px-3 flex items-center gap-2 text-sm`}>
        <MessageSquare size={16} /> Chat
        {unread > 0 && <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#fb7c37] text-[#1b1019] text-[11px] font-bold flex items-center justify-center">{unread}</span>}
      </button>
    );
  }
  return (
    <div className={`${panel} absolute bottom-3 left-3 z-20 w-[min(340px,calc(100vw-80px))] flex flex-col`}>
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/10">
        <span className="text-sm font-semibold flex items-center gap-2"><MessageSquare size={14} /> Chat {engine.meta?.chatDisabled && <span className="text-[10px] text-rose-300">(off)</span>}</span>
        <button type="button" onClick={() => setOpen(false)} className="h-6 w-6 rounded hover:bg-white/10 flex items-center justify-center"><ChevronDown size={14} /></button>
      </div>
      <div ref={listRef} className="h-44 sm:h-52 overflow-y-auto tb-scroll px-3 py-2 space-y-1 text-[13px] select-text">
        {chat.length === 0 && <div className="text-[#a99bb3] text-xs">Say hi 👋</div>}
        {chat.map(m => m.sys ? (
          <div key={m.id} className="text-[#a99bb3] text-xs italic">{m.text}</div>
        ) : (
          <div key={m.id} className="break-words">
            <span className="font-semibold" style={{ color: m.col }}>{m.n}</span>
            {m.v ? <BadgeCheck size={11} className="inline text-sky-300 ml-0.5 -mt-0.5" /> : null}
            <span className="text-[#a99bb3]">: </span>{m.text}
          </div>
        ))}
      </div>
      <form className="flex gap-1.5 p-2 border-t border-white/10" onSubmit={e => { e.preventDefault(); if (text.trim()) { engine.sendChat(text); setText(''); } }}>
        <input ref={inputRef} value={text} onChange={e => setText(e.target.value)} maxLength={300} disabled={disabled}
          onKeyDown={e => { if (e.key === 'Escape') (e.target as HTMLInputElement).blur(); }}
          placeholder={disabled ? 'Chat is turned off' : 'Message (Enter to chat)'} className={fieldCls + ' !py-1.5'} />
        <button type="submit" className={iconBtn + ' shrink-0'} disabled={disabled || !text.trim()}><Send size={15} /></button>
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
      <div className="h-9 flex items-center justify-between pl-3 pr-1.5 cursor-move bg-white/[0.03] shrink-0"
        onPointerDown={e => { if ((e.target as HTMLElement).closest('button,a')) return; drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y, mode: 'move', sw: 0, sh: 0, sx: 0, sy: 0 }; }}>
        <div className="text-sm truncate">
          {meta.credit ? <>Puzzle by <span className="text-[#fb7c37]">{meta.credit.name}</span></> : meta.name}
        </div>
        <div className="flex gap-1">
          <a href={src} target="_blank" rel="noreferrer" className={iconBtn + ' !h-7 !w-7'} title="Open in new tab"><ExternalLink size={14} /></a>
          <button type="button" className={iconBtn + ' !h-7 !w-7' + (settings.ghost ? ' bg-white/20' : '')} title="Show ghost image in frame" onClick={() => setSettings(s => ({ ...s, ghost: !s.ghost }))}>{settings.ghost ? <EyeOff size={14} /> : <Eye size={14} />}</button>
          <button type="button" className={iconBtn + ' !h-7 !w-7 hover:!bg-rose-500/20'} title="Close" onClick={onClose}><X size={14} /></button>
        </div>
      </div>
      <img src={src} alt="Puzzle preview" className="flex-1 min-h-0 w-full object-contain bg-black/30" draggable={false} />
      <div className="absolute bottom-0 right-0 w-4 h-4 cursor-se-resize" style={{ background: 'linear-gradient(135deg, transparent 50%, rgba(255,255,255,0.6) 50%)' }}
        onPointerDown={e => { e.stopPropagation(); drag.current = { dx: 0, dy: 0, mode: 'resize', sw: size.w, sh: size.h, sx: e.clientX, sy: e.clientY }; }} />
    </div>
  );
}

// ── Completion ──────────────────────────────────────────────────────────────
function DoneModal({ engine, onClose }: { engine: PuzzleEngine; onClose: () => void }) {
  const d = engine.done!;
  const meta = engine.meta!;
  const time = d.startedAt ? d.at - d.startedAt : 0;
  const top = d.stats.slice(0, 10);
  const total = top.reduce((a, s) => a + s.c, 0) || 1;
  return (
    <Modal title={<span className="flex items-center gap-2"><Trophy className="text-amber-300" size={20} /> Puzzle complete!</span>} onClose={onClose} width="max-w-md">
      <img src={apiUrl(meta.thumb)} alt="" className="w-full rounded-lg mb-4" />
      <div className="grid grid-cols-3 gap-2 text-center mb-4">
        <div className="rounded-lg bg-white/[0.05] py-2"><div className="text-lg font-semibold">{engine.pieceTotal}</div><div className="text-[11px] text-[#a99bb3]">pieces</div></div>
        <div className="rounded-lg bg-white/[0.05] py-2"><div className="text-lg font-semibold tabular-nums">{formatDuration(time)}</div><div className="text-[11px] text-[#a99bb3]">time</div></div>
        <div className="rounded-lg bg-white/[0.05] py-2"><div className="text-lg font-semibold">{d.stats.length}</div><div className="text-[11px] text-[#a99bb3]">puzzlers</div></div>
      </div>
      {top.length > 0 && (
        <div className="space-y-1.5 mb-4">
          {top.map((s, i) => (
            <div key={s.name + i} className="flex items-center gap-2 text-sm">
              <span className="w-5 text-[#a99bb3] text-right">{i + 1}</span>
              <span className="w-28 truncate" style={{ color: s.color }}>{s.name}</span>
              <div className="flex-1 h-2 rounded-full bg-white/10 overflow-hidden"><div className="h-full" style={{ width: `${(s.c / total) * 100}%`, background: s.color }} /></div>
              <span className="w-10 text-right tabular-nums text-[#d8cde0]">{s.c}</span>
            </div>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <button type="button" className={ghostBtn + ' flex-1'} onClick={onClose}>Admire it</button>
        <Link to="/games/puzzles/new" className={primaryBtn + ' flex-1'}>New puzzle</Link>
      </div>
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
    ['Pocket pieces', 'Right-click pieces to carry up to 10, right-click empty space to drop them'],
    ['Find lost pieces', `${keyLabel(s.keys.highlight)} highlights loose pieces`],
    ['Preview', `${keyLabel(s.keys.preview)} opens the picture (not in mystery puzzles)`],
    ['Chat', `${keyLabel(s.keys.chat)} to type`],
  ];
  return (
    <Modal title="How to play" onClose={onClose} width="max-w-lg">
      <p className="text-sm text-[#d8cde0] mb-3">Pieces snap together when you drop them next to the right neighbour. Edge pieces lock into the frame. Everyone in the room works on the same puzzle live.{hard ? ' This is a hard mode puzzle: pieces are rotated too.' : ''}</p>
      <div className="divide-y divide-white/10 text-sm">
        {rows.map(([k, val]) => <div key={k} className="flex gap-3 py-2"><span className="w-36 shrink-0 font-semibold">{k}</span><span className="text-[#d8cde0]">{val}</span></div>)}
      </div>
      <p className="text-xs text-[#a99bb3] mt-3">Change every control in Settings → Controls.</p>
    </Modal>
  );
}
