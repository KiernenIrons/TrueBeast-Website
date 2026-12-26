import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Check, ChevronDown, Loader2, Monitor, Pencil, Plus, Settings, Share, Sun, Trash2, X } from 'lucide-react';
import { track } from '@/lib/analytics';
import {
  DeckConn, deviceName, forgetRemote, lastRemote, relayPost, remotes, saveRemote, setLastRemote,
  type Board, type ConnStatus, type DeckMsg, type DeckState, type Presence, type RemoteCreds,
} from '@/lib/deck';
import DeckEditor from './DeckEditor';
import { DECK_CSS, DeckKey } from './DeckKey';

const BG = '#140b13';
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;

/** Home-screen apps on iPhone get their own storage, so the pairing also rides in the address (#r=…). */
function credsFromHash(): RemoteCreds | null {
  const m = window.location.hash.match(/^#r=([\w-]+)\.([\w-]+)\.([\w-]+)(?:\.(.*))?$/);
  return m ? { deck: m[1], dev: m[2], token: m[3], pcName: decodeURIComponent(m[4] || 'My PC') } : null;
}
const hashFor = (r: RemoteCreds) => `#r=${r.deck}.${r.dev}.${r.token}.${encodeURIComponent(r.pcName)}`;

export default function DeckRemote() {
  const [cur, setCur] = useState<RemoteCreds | null>(() => {
    const h = credsFromHash();
    if (h) { saveRemote(h); return h; }
    return /^#[\w-]+\.[\w-]+$/.test(window.location.hash) ? null : lastRemote();
  });
  const [adding, setAdding] = useState(false);

  // App-like page: dark bars, home-screen manifest that reopens this board.
  useEffect(() => {
    document.documentElement.style.background = BG;
    document.body.style.background = BG;
    return () => { document.documentElement.style.background = ''; document.body.style.background = ''; };
  }, []);
  useEffect(() => {
    if (cur) history.replaceState(null, '', '/d' + hashFor(cur));
    else if (location.hash.startsWith('#r=')) history.replaceState(null, '', '/d');
    const start = cur ? `${location.origin}/d${hashFor(cur)}` : `${location.origin}/d`;
    const manifest = {
      name: 'TrueBeast Deck', short_name: 'Deck', start_url: start, scope: `${location.origin}/d`, display: 'standalone',
      background_color: BG, theme_color: BG, icons: [{ src: `${location.origin}/assets/logos/tb-icon.png`, sizes: '512x512', type: 'image/png', purpose: 'any' }],
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' }));
    let link = document.querySelector<HTMLLinkElement>('link[rel="manifest"][data-deck]');
    if (!link) { link = document.createElement('link'); link.rel = 'manifest'; link.dataset.deck = '1'; document.head.appendChild(link); }
    link.href = url;
    return () => URL.revokeObjectURL(url);
  }, [cur]);
  useEffect(() => () => { document.querySelector('link[rel="manifest"][data-deck]')?.remove(); }, []);

  const pairedNow = (r: RemoteCreds) => { saveRemote(r); setCur(r); setAdding(false); };

  return (
    <div className="deck-root min-h-[100dvh] text-[#f3e9f0] font-sans" style={{ background: BG, ['--font-sans' as string]: "'Inter', system-ui, sans-serif", ['--font-display' as string]: "'Barlow Condensed', 'Arial Narrow', system-ui, sans-serif" }}>
      <Helmet>
        <title>TrueBeast Deck</title>
        <meta name="theme-color" content={BG} />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Deck" />
        <meta name="robots" content="noindex" />
      </Helmet>
      <style>{DECK_CSS}</style>
      {cur && !adding
        ? <Remote key={cur.deck} creds={cur} onSwitch={(r) => { setLastRemote(r.deck); setCur(r); }} onAdd={() => setAdding(true)} onUnpaired={() => { forgetRemote(cur.deck); setCur(lastRemote()); }} />
        : <Pairing onPaired={pairedNow} onCancel={cur ? () => setAdding(false) : undefined} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pairing: from the QR (#deck.secret) or by typing the code
// ---------------------------------------------------------------------------

function Pairing({ onPaired, onCancel }: { onPaired: (r: RemoteCreds) => void; onCancel?: () => void }) {
  const fromQr = useMemo(() => { const m = window.location.hash.match(/^#([\w-]+)\.([\w-]+)$/); return m ? { deck: m[1], secret: m[2] } : null; }, []);
  const [peek, setPeek] = useState<{ deck: string; secret: string; pcName: string } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!fromQr) return;
    setBusy(true);
    relayPost<{ deck: string; secret: string; pcName: string }>('/api/peek', fromQr).then(setPeek).catch((e) => setErr(e.message)).finally(() => setBusy(false));
  }, [fromQr]);

  const lookCode = async (c: string) => {
    setBusy(true); setErr('');
    try { setPeek(await relayPost('/api/peek', { code: c })); } catch (e) { setErr(e instanceof Error ? e.message : 'Try again.'); }
    setBusy(false);
  };
  const pair = async () => {
    if (!peek) return;
    setBusy(true); setErr('');
    try {
      const r = await relayPost<{ dev: string; token: string; pcName: string }>('/api/pair', { deck: peek.deck, secret: peek.secret, name: deviceName() });
      track('deck_pair', { label: deviceName() });
      onPaired({ deck: peek.deck, dev: r.dev, token: r.token, pcName: r.pcName });
    } catch (e) { setErr(e instanceof Error ? e.message : 'Try again.'); setBusy(false); }
  };

  return (
    <div className="min-h-[100dvh] max-w-md mx-auto px-6 pt-[max(48px,env(safe-area-inset-top))] pb-8 flex flex-col gap-6"
      style={{ background: 'radial-gradient(130% 50% at 50% -5%, rgba(251,124,55,.28), rgba(214,51,132,.14) 50%, rgba(20,11,19,0) 80%)' }}>
      <div className="flex items-center justify-between">
        <span className="font-display uppercase text-2xl font-extrabold text-white">TrueBeast Deck</span>
        {onCancel && <button type="button" onClick={onCancel} className="p-2 rounded-lg text-[#cbb8c6]" aria-label="Back"><X size={20} /></button>}
      </div>

      {peek ? (
        <div className="flex-1 flex flex-col gap-5 pt-8">
          <div className="w-20 h-20 rounded-3xl bg-orange-500/15 flex items-center justify-center self-center"><Monitor size={40} className="text-[#fb7c37]" /></div>
          <div className="text-center flex flex-col gap-2">
            <h1 className="font-display uppercase text-4xl leading-none text-white break-words">Control {peek.pcName}?</h1>
            <p className="text-[15px] leading-relaxed text-[#cbb8c6]">This {deviceName().toLowerCase().includes('pc') ? 'device' : deviceName()} will be able to press the buttons on that computer&apos;s board. You can remove it any time from the PC.</p>
          </div>
          {err && <p className="text-sm text-center text-red-300">{err}</p>}
          <button type="button" onClick={pair} disabled={busy} className="mt-2 rounded-2xl py-4 text-[17px] font-bold bg-[#fb7c37] text-[#1b1019] disabled:opacity-60 flex items-center justify-center gap-2">
            {busy && <Loader2 size={18} className="animate-spin" />} Pair this {/iPad|tablet/i.test(deviceName()) ? 'tablet' : /phone|iPhone/i.test(deviceName()) ? 'phone' : 'device'}
          </button>
          <button type="button" onClick={() => { setPeek(null); history.replaceState(null, '', '/d'); }} className="py-3 text-[15px] text-[#b9a5b4]">Not now</button>
        </div>
      ) : fromQr && busy ? (
        <div className="flex-1 flex items-center justify-center"><Loader2 className="animate-spin text-[#8f7b8b]" /></div>
      ) : (
        <div className="flex-1 flex flex-col gap-5 pt-6">
          <div className="flex flex-col gap-2">
            <h1 className="font-display uppercase text-4xl leading-none text-white">Type the code</h1>
            <p className="text-[15px] leading-relaxed text-[#cbb8c6]">On your computer, open <b className="text-white">truebeast.io/deck</b>. Scan the QR code with your camera, or type the 6-letter code here.</p>
          </div>
          <form onSubmit={(e) => { e.preventDefault(); if (code.length === 6) lookCode(code); }} className="flex flex-col gap-4">
            <input
              value={code.length > 3 ? `${code.slice(0, 3)} ${code.slice(3)}` : code}
              onChange={(e) => { const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); setCode(v); setErr(''); if (v.length === 6) lookCode(v); }}
              autoFocus autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} inputMode="text" aria-label="Pairing code" placeholder="K7F Q2M"
              className="w-full text-center font-display text-5xl tracking-[.2em] rounded-2xl bg-[#2a1a27] border border-white/10 py-5 text-[#fb7c37] placeholder:text-white/15 focus:outline-none focus:border-[#fb7c37]" />
            {err && <p className="text-sm text-center text-red-300">{err}</p>}
            <button type="submit" disabled={code.length !== 6 || busy} className="rounded-2xl py-4 text-[17px] font-bold bg-[#fb7c37] text-[#1b1019] disabled:opacity-40 flex items-center justify-center gap-2">
              {busy && <Loader2 size={18} className="animate-spin" />} Continue
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The board
// ---------------------------------------------------------------------------

function Remote({ creds, onSwitch, onAdd, onUnpaired }: { creds: RemoteCreds; onSwitch: (r: RemoteCreds) => void; onAdd: () => void; onUnpaired: () => void }) {
  const [conn, setConn] = useState<DeckConn | null>(null);
  const [status, setStatus] = useState<ConnStatus>('connecting');
  const [board, setBoardState] = useState<Board | null>(null);
  const [state, setState] = useState<DeckState>({});
  const [presence, setPresence] = useState<Presence | null>(null);
  const [pageIdx, setPageIdx] = useState(0);
  const [flash, setFlash] = useState<Record<string, 'ok' | 'err'>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState('');
  const [ms, setMs] = useState<number | null>(null);
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [awake, setAwake] = useState(() => localStorage.getItem('tb-deck-awake') !== '0');
  const sendT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);

  const say = useCallback((t: string) => { setToast(t); setTimeout(() => setToast((x) => (x === t ? '' : x)), 3500); }, []);

  useEffect(() => {
    const c = new DeckConn({ deck: creds.deck, role: 'device', dev: creds.dev, key: creds.token });
    c.onStatus = setStatus;
    c.onMsg = (m: DeckMsg) => {
      switch (m.t) {
        case 'hello': setBoardState(m.board); setState(m.state); setPresence(m.presence); break;
        case 'board': if (m.by !== c.cid) setBoardState(m.board); break;
        case 'state': setState(m.state); break;
        case 'presence': setPresence(m.presence); break;
        case 'unpaired': break;
      }
    };
    setConn(c);
    const vis = () => { if (document.visibilityState === 'visible') c.kick(); };
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('online', vis);
    return () => { c.close(); document.removeEventListener('visibilitychange', vis); window.removeEventListener('online', vis); };
  }, [creds]);

  // Live timers on buttons (LIVE 1:23:04).
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);

  // Keep the screen on while the board is open.
  useEffect(() => {
    localStorage.setItem('tb-deck-awake', awake ? '1' : '0');
    if (!awake || !('wakeLock' in navigator)) return;
    let lock: any = null, dead = false;
    const get = async () => { try { if (document.visibilityState === 'visible') lock = await (navigator as any).wakeLock.request('screen'); } catch {} };
    get();
    const vis = () => { if (!dead && document.visibilityState === 'visible') get(); };
    document.addEventListener('visibilitychange', vis);
    return () => { dead = true; document.removeEventListener('visibilitychange', vis); lock?.release?.().catch(() => {}); };
  }, [awake]);

  const pages = board?.pages || [];
  const page = pages[Math.min(pageIdx, pages.length - 1)];

  const press = async (id: string) => {
    if (!conn || !board) return;
    const b = page?.buttons.find((x) => x.id === id);
    if (!b) return;
    navigator.vibrate?.(12);
    if (b.action.kind === 'page') {
      const i = pages.findIndex((p) => p.id === (b.action as { page: string }).page);
      if (i >= 0) setPageIdx(i);
      return;
    }
    setBusy((s) => ({ ...s, [id]: true }));
    const r = await conn.press(id);
    setBusy((s) => ({ ...s, [id]: false }));
    if (r.ok) setMs(r.ms); else { say(r.err || 'That didn\'t work.'); navigator.vibrate?.([30, 40, 30]); }
    setFlash((f) => ({ ...f, [id]: r.ok ? 'ok' : 'err' }));
    setTimeout(() => setFlash((f) => { const n = { ...f }; delete n[id]; return n; }), r.ok ? 350 : 1200);
  };

  const setBoard = (b: Board) => {
    setBoardState(b);
    if (sendT.current) clearTimeout(sendT.current);
    sendT.current = setTimeout(() => conn?.send({ t: 'board', board: b }), 350);
  };

  const others = remotes().filter((r) => r.deck !== creds.deck);
  const live = state.obs?.streaming;
  const pcOnline = !!(presence && (presence.pc || presence.helper));

  if (status === 'refused') {
    return (
      <div className="min-h-[100dvh] max-w-md mx-auto px-6 flex flex-col items-center justify-center gap-4 text-center">
        <h1 className="font-display uppercase text-4xl text-white">Not paired any more</h1>
        <p className="text-[#cbb8c6]">This device was removed from {creds.pcName}. Pair it again with the code on the computer.</p>
        <button type="button" onClick={onUnpaired} className="rounded-2xl px-6 py-4 font-bold bg-[#fb7c37] text-[#1b1019]">Pair again</button>
      </div>
    );
  }

  if (editing && board) {
    return (
      <div className="min-h-[100dvh] px-4 pt-[max(16px,env(safe-area-inset-top))] pb-10 max-w-5xl mx-auto">
        <div className="sticky top-0 z-10 -mx-4 px-4 py-3 mb-3 flex items-center justify-between bg-[#140b13]/95 backdrop-blur border-b border-white/[.06]">
          <span className="font-display text-2xl font-extrabold text-white">Edit board</span>
          <button type="button" onClick={() => setEditing(false)} className="px-5 py-2.5 rounded-xl text-sm font-bold bg-[#fb7c37] text-[#1b1019]">Done</button>
        </div>
        <DeckEditor board={board} setBoard={setBoard} state={state} presence={presence} conn={conn} onPc={false} />
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] flex flex-col px-3 sm:px-5 pt-[max(14px,env(safe-area-inset-top))] pb-[max(14px,env(safe-area-inset-bottom))] gap-3"
      onTouchStart={(e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
      onTouchEnd={(e) => {
        const t = touch.current; touch.current = null;
        if (!t || pages.length < 2) return;
        const dx = e.changedTouches[0].clientX - t.x, dy = e.changedTouches[0].clientY - t.y;
        if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) setPageIdx((i) => Math.max(0, Math.min(pages.length - 1, i + (dx < 0 ? 1 : -1))));
      }}>
      <header className="flex items-center gap-3 px-1">
        <button type="button" onClick={() => setMenu(true)} className="min-w-0 flex flex-col items-start text-left">
          <span className="font-display uppercase text-[26px] font-extrabold leading-none text-white truncate max-w-full">{page?.name || 'Deck'}</span>
          <span className="inline-flex items-center gap-1.5 text-xs text-[#b9a5b4] mt-0.5">
            <span className={`w-[7px] h-[7px] rounded-full ${status !== 'open' ? 'bg-gray-500 animate-pulse' : pcOnline ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            {status !== 'open' ? 'Connecting…' : pcOnline ? `${presence?.pcName || creds.pcName}${ms !== null ? ` · ${ms} ms` : ''}` : `${presence?.pcName || creds.pcName} is offline`}
            <ChevronDown size={13} />
          </span>
        </button>
        <div className="ml-auto flex items-center gap-2">
          {live && <span className="font-display uppercase px-2.5 py-1.5 rounded-lg bg-[#e5383b] text-white text-[15px] font-bold tracking-wide tabular-nums">Live {state.obs?.streamSince ? fmt(now - state.obs.streamSince) : ''}</span>}
          <button type="button" onClick={() => setEditing(true)} aria-label="Edit board" className="w-10 h-10 rounded-xl border border-white/10 text-[#cbb8c6] flex items-center justify-center"><Pencil size={18} /></button>
          <button type="button" onClick={() => setMenu(true)} aria-label="Settings" className="w-10 h-10 rounded-xl border border-white/10 text-[#cbb8c6] flex items-center justify-center"><Settings size={18} /></button>
        </div>
      </header>

      {pages.length > 1 && (
        <nav className="flex gap-1.5 overflow-x-auto px-1 -mb-1 no-scrollbar" aria-label="Pages">
          {pages.map((p, i) => (
            <button key={p.id} type="button" onClick={() => setPageIdx(i)} className={`shrink-0 px-3.5 py-1.5 rounded-full text-[13px] font-semibold ${i === pageIdx ? 'bg-[#fb7c37] text-[#1b1019]' : 'bg-white/[.06] text-[#cbb8c6]'}`}>{p.name}</button>
          ))}
        </nav>
      )}

      {!board ? (
        <div className="flex-1 flex items-center justify-center"><Loader2 className="animate-spin text-[#8f7b8b]" /></div>
      ) : page && page.buttons.length ? (
        <div className="grid gap-2.5 sm:gap-3 content-start" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(30%, 104px), 1fr))' }}>
          {page.buttons.map((b) => <DeckKey key={b.id} b={b} state={state} now={now} onPress={() => press(b.id)} flash={flash[b.id]} busy={busy[b.id]} />)}
        </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center text-[#b9a5b4]">
          <p>No buttons on this page yet.</p>
          <button type="button" onClick={() => setEditing(true)} className="rounded-xl px-4 py-3 font-bold bg-[#fb7c37] text-[#1b1019]">Add buttons</button>
        </div>
      )}

      {!standalone() && board && <AddToHome />}

      {toast && <div role="status" className="fixed left-1/2 -translate-x-1/2 bottom-[calc(max(24px,env(safe-area-inset-bottom))+96px)] z-40 max-w-[90vw] rounded-2xl px-4 py-3 bg-[#2b1a28] border border-white/10 text-sm text-white shadow-xl text-center">{toast}</div>}

      {menu && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center" onClick={() => setMenu(false)}>
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#22141f] border border-white/10 p-5 pb-[max(20px,env(safe-area-inset-bottom))] flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between"><h2 className="font-display uppercase text-2xl text-white">Deck</h2>
              <button type="button" onClick={() => setMenu(false)} className="p-2 text-[#cbb8c6]" aria-label="Close"><X size={20} /></button></div>
            <p className="text-xs font-semibold uppercase tracking-[.08em] text-[#8f7b8b]">Computers</p>
            <div className="flex items-center gap-3 rounded-xl bg-white/[.05] px-3.5 py-3"><Monitor size={18} className="text-[#fb7c37]" /><span className="flex-1">{presence?.pcName || creds.pcName}</span><Check size={16} className="text-[#fb7c37]" /></div>
            {others.map((r) => (
              <button key={r.deck} type="button" onClick={() => { setMenu(false); onSwitch(r); }} className="flex items-center gap-3 rounded-xl bg-white/[.03] px-3.5 py-3 text-left"><Monitor size={18} className="text-[#8f7b8b]" /><span className="flex-1">{r.pcName}</span></button>
            ))}
            <button type="button" onClick={() => { setMenu(false); onAdd(); }} className="flex items-center gap-3 rounded-xl px-3.5 py-3 text-[#fb7c37] font-semibold"><Plus size={18} /> Pair another computer</button>
            <label className="flex items-center justify-between gap-3 rounded-xl bg-white/[.05] px-3.5 py-3 mt-1">
              <span className="flex items-center gap-3"><Sun size={18} className="text-[#cbb8c6]" /> Keep the screen on</span>
              <input type="checkbox" checked={awake} onChange={(e) => setAwake(e.target.checked)} className="w-5 h-5 accent-[#fb7c37]" />
            </label>
            <button type="button" onClick={() => { if (confirm(`Unpair from ${creds.pcName}?`)) { setMenu(false); onUnpaired(); } }} className="flex items-center gap-3 rounded-xl px-3.5 py-3 text-red-300"><Trash2 size={18} /> Unpair this device</button>
          </div>
        </div>
      )}
    </div>
  );
}

const fmt = (ms: number) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

function AddToHome() {
  const [hide, setHide] = useState(() => localStorage.getItem('tb-deck-a2hs') === '1');
  const [prompt, setPrompt] = useState<any>(null);
  useEffect(() => {
    const h = (e: Event) => { e.preventDefault(); setPrompt(e); };
    window.addEventListener('beforeinstallprompt', h);
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);
  if (hide) return null;
  const close = () => { localStorage.setItem('tb-deck-a2hs', '1'); setHide(true); };
  return (
    <div className="mt-auto rounded-2xl bg-[#2a1a27] border border-white/10 p-4 flex gap-3 items-start text-sm">
      <Share size={20} className="text-[#fb7c37] shrink-0 mt-0.5" />
      <div className="flex-1 text-[#cbb8c6] leading-relaxed">
        {prompt ? <>Install it as an app: full screen, no browser bars. <button type="button" className="text-[#fb7c37] font-semibold" onClick={() => { prompt.prompt(); close(); }}>Install</button></>
          : isIOS ? <>Tap <b className="text-white">Share</b> then <b className="text-white">Add to Home Screen</b> to open it full screen like an app.</>
          : <>Use your browser menu’s <b className="text-white">Add to Home screen</b> or <b className="text-white">Install</b> to open it full screen like an app.</>}
      </div>
      <button type="button" onClick={close} className="p-1 text-[#8f7b8b]" aria-label="Dismiss"><X size={16} /></button>
    </div>
  );
}
