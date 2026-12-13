/* OBS browser-source overlay for a puzzle room: /overlay/puzzle/:id?k=<obsKey>&view=board|preview|progress|chat|players
   Stream link: /overlay/puzzle/live?s=<streamKey>&… follows whichever puzzle that account last joined (polls the server).
   Board options: pieces, frame, cursors, names, chat, progress (1/0), cam=table|frame|follow, follow=<name>, zoom, bg=<hex>.
   Joins as a spectator (doesn't take a player slot), transparent background by default. */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Helmet } from 'react-helmet-async';
import { useParams, useSearchParams } from 'react-router-dom';
import { PuzzleEngine } from '@/puzzle/engine';
import { LivePicture } from '@/pages/games/puzzles/ui';
import { api, apiUrl, formatDuration } from '@/puzzle/api';
import { watchForNewVersion } from '@/lib/lazyPage';

const IN_OBS = /\bOBS\//.test(navigator.userAgent);

export default function PuzzleOverlay() {
  const { id = '' } = useParams();
  const [q] = useSearchParams();
  const flag = (k: string, d: boolean) => (q.get(k) === null ? d : q.get(k) === '1');
  const view = (q.get('view') || 'board') as 'board' | 'preview' | 'progress' | 'chat' | 'players';
  const bg = q.get('bg') && /^[0-9a-fA-F]{6}$/.test(q.get('bg')!) ? '#' + q.get('bg') : null;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [engine, setEngine] = useState<PuzzleEngine | null>(null);
  useSyncExternalStore(useCallback((l: () => void) => engine ? engine.subscribe(l) : () => {}, [engine]), () => engine?.version ?? -1);
  const [now, setNow] = useState(Date.now());
  // OBS keeps this page open for hours: pick up new site versions without the streamer refreshing the source
  useEffect(() => watchForNewVersion(), []);

  // Stream link: ask the server which puzzle the streamer is in, every few seconds
  const live = id === 'live';
  const streamKey = live ? q.get('s') || '' : '';
  const [liveRoom, setLiveRoom] = useState<string | null>(null);
  const [liveName, setLiveName] = useState('');
  const [liveErr, setLiveErr] = useState('');
  useEffect(() => {
    if (!live) return;
    let stop = false;
    const poll = () => api<{ room: string | null; name: string }>(`/api/puzzle-stream?k=${encodeURIComponent(streamKey)}`)
      .then(r => { if (stop) return; setLiveErr(''); setLiveRoom(r.room); setLiveName(r.name); })
      .catch(e => { if (!stop && /wrong|reset/i.test((e as Error).message)) setLiveErr((e as Error).message); });
    poll();
    const t = setInterval(poll, 4000);
    return () => { stop = true; clearInterval(t); };
  }, [live, streamKey]);
  const roomId = live ? liveRoom : id;

  useEffect(() => {
    const prev = [document.documentElement.style.background, document.body.style.background, document.documentElement.style.colorScheme];
    // color-scheme: dark (site default) makes browsers paint a dark backdrop behind a transparent page
    document.documentElement.style.colorScheme = 'normal';
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => { document.documentElement.style.background = prev[0]; document.body.style.background = prev[1]; document.documentElement.style.colorScheme = prev[2]; clearInterval(t); };
  }, []);

  useEffect(() => {
    if (!roomId) { setEngine(null); return; }
    const e = new PuzzleEngine({
      roomId, mode: 'overlay', obsKey: q.get('k') || '', streamKey: streamKey || undefined,
      overlay: {
        pieces: flag('pieces', true), frame: flag('frame', true), cursors: flag('cursors', true), names: flag('names', true),
        cam: (['table', 'frame', 'follow'].includes(q.get('cam') || '') ? q.get('cam') : 'table') as 'table' | 'frame' | 'follow',
        follow: q.get('follow') || liveName, zoom: Number(q.get('zoom')) || 0.6, bg,
      },
    });
    setEngine(e);
    return () => e.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  useEffect(() => { if (engine && canvasRef.current && view === 'board') engine.attach(canvasRef.current); }, [engine, view]);

  const meta = engine?.meta;
  const p = engine?.progress || 0;
  const elapsed = meta?.startedAt ? (meta.completedAt || now) - meta.startedAt : 0;
  const box = 'bg-[#1b1019]/85 text-white rounded-xl border border-white/10 backdrop-blur';

  if (liveErr) return <div className="fixed top-4 left-4 bg-black/80 text-white text-sm px-4 py-2 rounded-lg">Puzzle overlay: {liveErr}</div>;
  // Waiting for the streamer to join a puzzle: stay invisible on stream, explain in a normal browser
  if (live && !roomId) return IN_OBS ? null : <div className="fixed top-4 left-4 bg-black/80 text-white text-sm px-4 py-2 rounded-lg">Stream overlay is ready. Join any puzzle and it will show up here.</div>;
  if (engine?.error) {
    if (live) return null; // the poll will move us to the next puzzle
    return <div className="fixed top-4 left-4 bg-black/80 text-white text-sm px-4 py-2 rounded-lg">Puzzle overlay: {engine.error.text}</div>;
  }

  const progressBar = meta && (
    <div className={`${box} px-4 py-3 w-[420px]`}>
      <div className="flex items-center justify-between text-sm mb-1.5">
        <span className="font-semibold truncate">{meta.name}</span>
        <span className="tabular-nums text-white/80">{formatDuration(elapsed)}</span>
      </div>
      <div className="flex items-center gap-3">
        <div className="flex-1 h-3 rounded-full bg-white/15 overflow-hidden"><div className="h-full rounded-full bg-[#fb7c37] transition-all duration-700" style={{ width: `${p * 100}%` }} /></div>
        <span className="font-bold tabular-nums w-12 text-right">{Math.floor(p * 100)}%</span>
      </div>
      <div className="text-xs text-white/60 mt-1">{engine!.pieceTotal} pieces · {engine!.players.size} puzzling{meta.completedAt ? ' · complete! 🎉' : ''}</div>
    </div>
  );

  const chatBox = engine && (
    <div className={`${box} p-3 w-[360px] space-y-1 text-[15px]`}>
      {engine.chat.filter(m => !m.sys || view === 'chat').slice(-10).map(m => m.sys
        ? <div key={m.id} className="text-white/55 text-sm italic">{m.text}</div>
        : <div key={m.id} className="break-words"><b style={{ color: m.col }}>{m.n}</b>: {m.text}</div>)}
      {!engine.chat.length && <div className="text-white/50 text-sm">No messages yet</div>}
    </div>
  );

  return (
    <div className="fixed inset-0 overflow-hidden" style={{ background: bg || 'transparent' }}>
      <Helmet><title>Puzzle overlay</title></Helmet>
      {view === 'board' && (
        <>
          <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />
          {flag('progress', true) && <div className="absolute top-4 left-4">{progressBar}</div>}
          {flag('chat', false) && <div className="absolute bottom-4 left-4">{chatBox}</div>}
        </>
      )}
      {view === 'preview' && meta && (
        meta.mystery
          ? <div className="absolute inset-0 flex items-center justify-center"><div className={`${box} px-6 py-4 text-2xl font-bold`}>❓ Mystery puzzle</div></div>
          : <LivePicture engine={engine} src={apiUrl(meta.img)} className="absolute inset-0 w-full h-full object-contain" />
      )}
      {view === 'progress' && <div className="absolute top-4 left-4">{progressBar}</div>}
      {view === 'chat' && <div className="absolute bottom-4 left-4">{chatBox}</div>}
      {view === 'players' && engine && (
        <div className={`${box} absolute top-4 left-4 p-3 w-[300px]`}>
          <div className="text-sm font-semibold mb-2">Puzzling now ({engine.players.size})</div>
          {[...engine.players.values()].map(pl => {
            const c = engine.stats.find(s => s.name === pl.name)?.c || 0;
            return <div key={pl.pid} className="flex justify-between text-[15px] py-0.5"><span style={{ color: pl.color }} className="font-semibold truncate">{pl.name}</span><span className="text-white/70 tabular-nums">{c}</span></div>;
          })}
        </div>
      )}
    </div>
  );
}
