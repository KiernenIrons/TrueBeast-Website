import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { Check, Download, Loader2, Monitor, Pencil, Smartphone, Tablet, Twitch, X } from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import { useAuth } from '@/contexts/AuthContext';
import { track } from '@/lib/analytics';
import {
  DeckConn, HELPER_DOWNLOAD, TWITCH_CLIENT_ID, boardNeeds, defaultPcName, newBoard, pcCreds, relayPost, setPcCreds,
  type Board, type ConnStatus, type DeckMsg, type DeckState, type PcCreds, type Presence,
} from '@/lib/deck';
import { ObsClient } from '@/lib/obs';
import { playSound } from '@/lib/deckSounds';
import DeckEditor from './DeckEditor';
import { DECK_CSS } from './DeckKey';

const OBS_KEY = 'tb-deck-obs';
type ObsCfg = { port: number; password: string; on: boolean };
const readObs = (): ObsCfg => { try { return { port: 4455, password: '', on: true, ...JSON.parse(localStorage.getItem(OBS_KEY) || '{}') }; } catch { return { port: 4455, password: '', on: true }; } };

function Qr({ text }: { text: string }) {
  const { n, d } = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { n, d };
  }, [text]);
  return (
    <svg viewBox={`-2 -2 ${n + 4} ${n + 4}`} className="w-full h-full block" shapeRendering="crispEdges" role="img" aria-label="QR code to pair a device">
      <rect x={-2} y={-2} width={n + 4} height={n + 4} fill="#fff" />
      <path d={d} fill="#1b1019" />
    </svg>
  );
}

const ago = (t: number) => {
  const s = (Date.now() - t) / 1000;
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
};

export default function DeckPc() {
  const { user, loading, openAuth } = useAuth();
  const [creds, setCreds] = useState<PcCreds | null>(() => pcCreds());
  const [fatal, setFatal] = useState('');
  const [conn, setConn] = useState<DeckConn | null>(null);
  const [status, setStatus] = useState<ConnStatus>('connecting');
  const [board, setBoardState] = useState<Board | null>(null);
  const [state, setState] = useState<DeckState>({});
  const [presence, setPresence] = useState<Presence | null>(null);
  const [code, setCode] = useState<{ code: string; secret: string; exp: number } | null>(null);
  const [toast, setToast] = useState('');
  const [, setTick] = useState(0);
  const [obsCfg, setObsCfg] = useState<ObsCfg>(readObs);
  const [obsErr, setObsErr] = useState('');
  const [obsOk, setObsOk] = useState(false);
  const obsRef = useRef<ObsClient | null>(null);
  const sendT = useRef<ReturnType<typeof setTimeout> | null>(null);

  const say = useCallback((t: string) => { setToast(t); setTimeout(() => setToast((x) => (x === t ? '' : x)), 4000); }, []);

  // 1. This PC's deck: saved in this browser, else the signed-in account's, else a new one.
  useEffect(() => {
    if (creds || loading) return;
    (async () => {
      try {
        if (user) {
          const r = await relayPost<{ mine: PcCreds | null }>('/api/mine', {}, await user.getIdToken());
          if (r.mine) { setPcCreds(r.mine); setCreds(r.mine); return; }
        }
        const r = await relayPost<{ deck: string; key: string }>('/api/new', { name: defaultPcName() });
        const c = { deck: r.deck, key: r.key };
        setPcCreds(c); setCreds(c);
        track('deck_setup');
      } catch (e) { setFatal(e instanceof Error ? e.message : 'Could not start the deck.'); }
    })();
  }, [creds, loading, user]);

  // Signed in: remember this deck on the account (so a new PC can pick it up).
  useEffect(() => {
    if (!user || !creds) return;
    const k = 'tb-deck-linked-' + user.uid;
    if (localStorage.getItem(k) === creds.deck) return;
    user.getIdToken().then((t) => relayPost('/api/mine', creds, t)).then(() => localStorage.setItem(k, creds.deck)).catch(() => {});
  }, [user, creds]);

  // 2. Live connection.
  useEffect(() => {
    if (!creds) return;
    const c = new DeckConn({ deck: creds.deck, role: 'pc', key: creds.key });
    c.onStatus = setStatus;
    c.onMsg = (m: DeckMsg) => {
      switch (m.t) {
        case 'hello': {
          if (m.board) setBoardState(m.board);
          else { const b = newBoard(); setBoardState(b); c.send({ t: 'board', board: b }); }
          setState(m.state); setPresence(m.presence);
          c.send({ t: 'code' });
          const o = obsRef.current;
          c.send({ t: 'caps', caps: { obs: !!o?.state.connected, sound: true } });
          if (o?.state.connected) c.send({ t: 'state', patch: { obs: o.state } });
          break;
        }
        case 'board': if (m.by !== c.cid) setBoardState(m.board); break;
        case 'state': setState(m.state); break;
        case 'presence': setPresence(m.presence); break;
        case 'code': setCode(m); break;
        case 'paired': say(`${m.name} is paired and ready.`); c.send({ t: 'code' }); break;
        case 'do': runHere(c, m); break;
      }
    };
    setConn(c);
    const vis = () => { if (document.visibilityState === 'visible') c.kick(); };
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('online', vis);
    return () => { c.close(); document.removeEventListener('visibilitychange', vis); window.removeEventListener('online', vis); };
  }, [creds, say]);

  async function runHere(c: DeckConn, m: Extract<DeckMsg, { t: 'do' }>) {
    let ok = true, err: string | undefined;
    try {
      if (m.action.kind.startsWith('obs.')) {
        if (!obsRef.current?.state.connected) throw new Error('OBS isn\'t connected on the PC.');
        await obsRef.current.run(m.action);
      } else if (m.action.kind === 'sound') await playSound(m.action.sound, m.action.volume ?? 1);
      else throw new Error('The deck page can\'t do that one: it needs the Deck helper.');
    } catch (e) { ok = false; err = e instanceof Error ? e.message : 'Failed.'; }
    c.send({ t: 'ack', n: m.n, to: m.to, ok, err });
  }

  // Pairing code: refresh before it runs out.
  useEffect(() => {
    if (!code || !conn) return;
    const t = setTimeout(() => conn.send({ t: 'code' }), Math.max(5000, code.exp - Date.now() - 20000));
    return () => clearTimeout(t);
  }, [code, conn]);
  useEffect(() => { const i = setInterval(() => setTick((x) => x + 1), 1000); return () => clearInterval(i); }, []);

  // Links from the helper app and the Twitch sign-in land here with a #hash.
  useEffect(() => {
    if (!creds) return;
    const h = new URLSearchParams(window.location.hash.slice(1));
    const clear = () => history.replaceState(null, '', window.location.pathname);
    const helper = h.get('helper');
    if (helper) {
      const [hid, hs] = helper.split('.');
      clear();
      relayPost('/api/helper/link', { deck: creds.deck, key: creds.key, hid, hs })
        .then(() => say('Deck helper linked. You can close its window: it lives in your tray now.'))
        .catch((e) => say(e.message));
    }
    const token = h.get('access_token');
    if (token && h.get('state') === 'deck') {
      clear();
      relayPost<{ login: string }>('/api/twitch', { deck: creds.deck, key: creds.key, token })
        .then((r) => say(`Twitch connected as ${r.login}.`))
        .catch((e) => say(e.message));
    }
  }, [creds, say]);

  // 3. OBS, straight from this page (unless the helper already has it).
  const helperObs = !!presence?.helper?.obs;
  useEffect(() => {
    if (!conn || helperObs || !obsCfg.on) { obsRef.current?.close(); obsRef.current = null; setObsOk(false); return; }
    const o = new ObsClient(obsCfg.port, obsCfg.password);
    obsRef.current = o;
    let was = false;
    o.onState = (s) => {
      setObsOk(!!s.connected);
      conn.send({ t: 'state', patch: { obs: s.connected ? s : null } });
      if (!!s.connected !== was) { was = !!s.connected; conn.send({ t: 'caps', caps: { obs: was, sound: true } }); }
    };
    o.onError = setObsErr;
    return () => { o.close(); if (was) { conn.send({ t: 'state', patch: { obs: null } }); conn.send({ t: 'caps', caps: { obs: false, sound: true } }); } };
  }, [conn, helperObs, obsCfg]);
  const saveObs = (c: ObsCfg) => { setObsCfg(c); setObsErr(''); localStorage.setItem(OBS_KEY, JSON.stringify(c)); };

  const setBoard = (b: Board) => {
    setBoardState(b);
    if (sendT.current) clearTimeout(sendT.current);
    sendT.current = setTimeout(() => conn?.send({ t: 'board', board: b }), 350);
  };

  const pairUrl = code && creds ? `https://truebeast.io/d#${creds.deck}.${code.secret}` : '';
  const left = code ? Math.max(0, code.exp - Date.now()) : 0;
  const needs = boardNeeds(board);
  const connectTwitch = () => {
    const p = new URLSearchParams({ client_id: TWITCH_CLIENT_ID, redirect_uri: 'https://truebeast.io/deck', response_type: 'token', scope: 'clips:edit channel:manage:broadcast channel:edit:commercial user:write:chat', state: 'deck', force_verify: 'true' });
    window.location.href = `https://id.twitch.tv/oauth2/authorize?${p}`;
  };

  return (
    <PageLayout title="TrueBeast Deck: Free Stream Deck in Your Browser | TrueBeast" description="Turn your phone, tablet or any browser into a Stream Deck. Scan a code, no app store, no IP addresses.">
      <style>{DECK_CSS}</style>
      <section className="max-w-7xl mx-auto px-5 sm:px-8 py-8 sm:py-12">
        <div className="flex flex-wrap gap-10 items-start">
          <div className="flex-[999_1_480px] min-w-0 flex flex-col gap-5">
            <span className="self-start rounded-full px-3 py-1.5 text-[13px] font-semibold bg-orange-500/15 text-orange-300">Free · works in any browser</span>
            <h1 className="font-display uppercase text-5xl sm:text-6xl leading-[.95] text-white">Your phone is now<br />a Stream Deck</h1>
            <p className="text-lg text-gray-300 max-w-xl leading-relaxed">Scan the code with your phone, tablet or another computer. No IP addresses, no Bluetooth, no app store. It works over Wi-Fi or mobile data.</p>
            <ol className="flex flex-col gap-3.5 mt-1">
              {[
                ['Scan the code', 'Opens your board instantly. Tap “Add to Home Screen” and it opens full screen like an app.'],
                ['Pick your buttons', 'OBS scenes, go live, clip, mic mute, music, apps. Ready-made, no shortcuts to type.'],
                ['Optional: the Deck helper', 'A tiny app for what a browser can\'t do (volume, mic, opening apps, keys). We only ask when you add one.'],
              ].map(([t, d], i) => (
                <li key={t} className="flex gap-3.5 items-start">
                  <span className="shrink-0 w-8 h-8 rounded-[10px] bg-orange-500 text-[#1b1019] font-display text-lg font-bold flex items-center justify-center">{i + 1}</span>
                  <div><p className="font-semibold text-white">{t}</p><p className="text-sm text-gray-400 mt-0.5">{d}</p></div>
                </li>
              ))}
            </ol>
          </div>

          <aside className="flex-[1_1_380px] min-w-0 max-w-[460px] glass p-6 flex flex-col gap-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display uppercase text-2xl text-white">Connect a device</h2>
              <span className={`inline-flex items-center gap-1.5 text-xs ${status === 'open' ? 'text-emerald-300' : 'text-gray-400'}`}>
                <span className={`w-2 h-2 rounded-full ${status === 'open' ? 'bg-emerald-400' : 'bg-gray-500 animate-pulse'}`} />{status === 'open' ? 'Ready' : 'Connecting…'}
              </span>
            </div>
            {fatal ? <p className="text-sm text-red-300">{fatal}</p> : (
              <div className="flex gap-5 items-center">
                <div className="shrink-0 w-40 h-40 rounded-2xl overflow-hidden bg-white p-1.5">
                  {pairUrl ? <Qr text={pairUrl} /> : <div className="w-full h-full flex items-center justify-center"><Loader2 className="animate-spin text-gray-400" /></div>}
                </div>
                <div className="min-w-0 flex flex-col gap-1">
                  <p className="text-sm text-gray-400">Or go to</p>
                  <p className="font-semibold text-white">truebeast.io/d</p>
                  <p className="text-sm text-gray-400 mt-1">and type</p>
                  <p className="font-display text-4xl tracking-[.12em] text-orange-400 tabular-nums">{code ? `${code.code.slice(0, 3)} ${code.code.slice(3)}` : '··· ···'}</p>
                  {code && <p className="text-xs text-gray-500">New code in {Math.floor(left / 60000)}:{String(Math.floor(left / 1000) % 60).padStart(2, '0')}</p>}
                </div>
              </div>
            )}

            <PcName name={presence?.pcName || ''} onSave={(n) => conn?.send({ t: 'rename', name: n })} />

            <div className="flex flex-col gap-2 pt-4 border-t border-white/10">
              <p className="text-xs font-semibold tracking-[.08em] uppercase text-gray-500">Paired devices</p>
              {presence?.devices.length ? presence.devices.sort((a, b) => b.lastUsed - a.lastUsed).map((d) => (
                <div key={d.id} className="flex items-center gap-3 text-sm">
                  {/iPad|tablet/i.test(d.name) ? <Tablet size={16} className="text-gray-400" /> : /PC|Mac|Chromebook|Browser/i.test(d.name) ? <Monitor size={16} className="text-gray-400" /> : <Smartphone size={16} className="text-gray-400" />}
                  <span className="flex-1 min-w-0 truncate">{d.name} · <span className={d.online ? 'text-emerald-300' : 'text-gray-400'}>{d.online ? 'connected' : ago(d.lastUsed)}</span></span>
                  <button type="button" onClick={() => { if (confirm(`Remove ${d.name}? It will need to scan the code again.`)) conn?.send({ t: 'removeDevice', dev: d.id }); }}
                    className="text-xs text-gray-300 border border-white/15 rounded-lg px-2.5 py-1.5 hover:text-white">Remove</button>
                </div>
              )) : <p className="text-sm text-gray-400">None yet. Scan the code with your phone.</p>}
            </div>
            {!user && <p className="text-xs text-gray-400">Your board is saved in this browser. <button type="button" onClick={() => openAuth('signin')} className="text-orange-400 hover:underline">Sign in</button> to keep it when you use another PC.</p>}
          </aside>
        </div>
      </section>

      {toast && <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 rounded-full px-5 py-3 bg-[#2b1a28] border border-white/10 text-sm text-white shadow-xl">{toast}</div>}

      <section className="max-w-7xl mx-auto px-5 sm:px-8 pb-6">
        <div className="grid md:grid-cols-3 gap-4">
          <SetupCard title="OBS" ok={helperObs || obsOk} okText={helperObs ? 'Connected through the helper' : 'Connected'} needed={needs.has('obs')}>
            {helperObs ? <p>The Deck helper is talking to OBS, so it works even with this page closed.</p> : (
              <ObsSetup cfg={obsCfg} save={saveObs} ok={obsOk} err={obsErr} />
            )}
          </SetupCard>
          <SetupCard title="Deck helper" ok={!!presence?.helper} okText={`Running on ${presence?.helper?.host || 'this PC'}`} needed={needs.has('helper')}>
            {presence?.helper ? <p>Keys, volume, mic mute and opening apps all work, even with this page closed. It starts with your computer.</p> : (
              <>
                <p>Needed for keys, volume, mic mute and opening apps. Run it once: it opens this page and links itself. No setup.</p>
                <div className="flex flex-wrap gap-2 mt-3">
                  <a href={HELPER_DOWNLOAD.windows} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-bold bg-orange-500 text-[#1b1019]"><Download size={15} /> Windows</a>
                  <a href={HELPER_DOWNLOAD.mac} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold bg-white/10 text-white"><Download size={15} /> Mac</a>
                </div>
                <p className="text-xs text-gray-500 mt-2">Windows may say “Windows protected your PC” the first time: click <b>More info</b> → <b>Run anyway</b>. It&apos;s free and small, we just don&apos;t pay for a code-signing certificate.</p>
              </>
            )}
          </SetupCard>
          <SetupCard title="Twitch" ok={!!presence?.twitch && !presence.twitch.expired} okText={`Connected as ${presence?.twitch?.login}`} needed={needs.has('twitch')}>
            {presence?.twitch && !presence.twitch.expired ? (
              <div className="flex items-center justify-between gap-3"><p>Clips, markers, ads and chat messages.</p>
                <button type="button" onClick={() => conn?.send({ t: 'twitchOff' })} className="text-xs text-gray-300 border border-white/15 rounded-lg px-2.5 py-1.5">Disconnect</button></div>
            ) : TWITCH_CLIENT_ID ? (
              <>
                <p>{presence?.twitch?.expired ? 'Your Twitch sign-in ran out. Connect again.' : 'For the clip, marker, ad and chat buttons.'}</p>
                <button type="button" onClick={connectTwitch} className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-bold bg-[#9146ff] text-white"><Twitch size={15} /> Connect Twitch</button>
              </>
            ) : <p>Twitch buttons are coming soon.</p>}
          </SetupCard>
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-5 sm:px-8 pb-16">
        <div className="rounded-3xl bg-[#1f1220] border border-white/10 p-5 sm:p-7 text-[#f3e9f0]">
          <h2 className="font-display uppercase text-3xl text-white mb-1">Your board</h2>
          <p className="text-sm text-[#b9a5b4] mb-5">Changes show on every paired device straight away.</p>
          {board ? <DeckEditor board={board} setBoard={setBoard} state={state} presence={presence} conn={conn} onPc /> : <div className="py-16 flex justify-center"><Loader2 className="animate-spin text-[#8f7b8b]" /></div>}
        </div>
      </section>
    </PageLayout>
  );
}

function SetupCard({ title, ok, okText, needed, children }: { title: string; ok: boolean; okText: string; needed: boolean; children: React.ReactNode }) {
  return (
    <div className="glass p-5 text-sm text-gray-300 leading-relaxed">
      <div className="flex items-center justify-between gap-2 mb-2">
        <h3 className="font-display uppercase text-xl text-white">{title}</h3>
        {ok ? <span className="inline-flex items-center gap-1 text-xs text-emerald-300"><Check size={14} />{okText}</span>
          : needed ? <span className="text-xs text-amber-300">Your board uses this</span> : <span className="text-xs text-gray-500">Optional</span>}
      </div>
      {children}
    </div>
  );
}

function ObsSetup({ cfg, save, ok, err }: { cfg: ObsCfg; save: (c: ObsCfg) => void; ok: boolean; err: string }) {
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState(cfg.password);
  const [port, setPort] = useState(String(cfg.port));
  if (ok) return <p>Scenes, going live, recording and source mutes work while this page is open. Install the helper to keep them working with it closed.</p>;
  return (
    <div>
      <p>In OBS: <b className="text-white">Tools → WebSocket Server Settings</b> → tick <b className="text-white">Enable WebSocket server</b>, then <b className="text-white">Show Connect Info</b> and copy the password here.</p>
      {err && <p className="text-xs text-amber-300 mt-2">{err}</p>}
      {open ? (
        <div className="flex flex-col gap-2 mt-3">
          <input className="rounded-lg bg-black/20 border border-white/10 px-3 py-2 text-white" type="password" placeholder="Server password" value={pw} onChange={(e) => setPw(e.target.value)} />
          <div className="flex gap-2">
            <input className="w-24 rounded-lg bg-black/20 border border-white/10 px-3 py-2 text-white" inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))} aria-label="Port" />
            <button type="button" onClick={() => { save({ port: Number(port) || 4455, password: pw, on: true }); setOpen(false); }} className="flex-1 rounded-lg bg-orange-500 text-[#1b1019] font-bold">Connect</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="mt-3 px-3.5 py-2 rounded-lg text-sm font-bold bg-orange-500 text-[#1b1019]">Enter OBS password</button>
      )}
      <p className="text-xs text-gray-500 mt-2">Your browser may ask to let truebeast.io talk to apps on this device: allow it, that&apos;s OBS.</p>
    </div>
  );
}

function PcName({ name, onSave }: { name: string; onSave: (n: string) => void }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(name);
  useEffect(() => setV(name), [name]);
  if (!name) return null;
  return edit ? (
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (v.trim()) onSave(v.trim()); setEdit(false); }}>
      <input autoFocus className="flex-1 rounded-lg bg-black/20 border border-white/10 px-3 py-2 text-white text-sm" value={v} maxLength={40} onChange={(e) => setV(e.target.value)} aria-label="Computer name" />
      <button type="submit" className="px-3 rounded-lg bg-orange-500 text-[#1b1019]" aria-label="Save"><Check size={16} /></button>
      <button type="button" onClick={() => setEdit(false)} className="px-3 rounded-lg bg-white/10" aria-label="Cancel"><X size={16} /></button>
    </form>
  ) : (
    <p className="text-sm text-gray-400 -mt-1">Phones will see this computer as <b className="text-white">{name}</b>
      <button type="button" onClick={() => setEdit(true)} className="ml-2 inline-flex text-gray-400 hover:text-white align-middle" aria-label="Rename"><Pencil size={14} /></button></p>
  );
}
