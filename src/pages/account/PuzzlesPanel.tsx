import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Puzzle, Trophy, Clock, Link2, Sparkles, Loader2, HelpCircle, RotateCw, Users, X, Plus, Timer, Maximize2, Film, Trash2, ArrowRight } from 'lucide-react';
import DeletePuzzleDialog from '@/pages/games/puzzles/DeletePuzzle';
import { useAuth } from '@/contexts/AuthContext';
import { api, apiUrl, recentRooms, ownedRoomIds, hasOwnerKey, timeAgo, formatDuration, type RoomSummary } from '@/puzzle/api';

interface MyPuzzle {
  id: string; name: string; pieces: number; hard: boolean; mystery: boolean; anim: boolean; owner: boolean;
  first: number; last: number; c: number; ms: number; done: number | null; solve: number | null;
  progress: number; live: boolean; canDelete: boolean; players: number; groupName: string | null; thumb: string | null;
}
interface MyStats {
  played: number; finished: number; created: number; connections: number; timeMs: number; hard: number;
  biggest: { id: string; name: string; pieces: number } | null;
  fastest: { id: string; name: string; pieces: number; solve: number } | null;
}
interface MeReply { points: { points: number; picks: number; next: number; prev: number; cursors: string[] }; stats: MyStats; puzzles: MyPuzzle[] }

type Filter = 'all' | 'going' | 'done' | 'mine';

/** "3h 12m", "14m", "40s" */
function playTime(ms: number) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return `${Math.max(0, Math.round(ms / 1000))}s`;
  const h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
}

function Stat({ icon, label, value, sub }: { icon: ReactNode; label: string; value: string; sub?: ReactNode }) {
  return (
    <div className="glass rounded-2xl p-4">
      <div className="flex items-center gap-2 text-gray-400 text-xs font-semibold uppercase tracking-wider">
        <span className="text-orange-400">{icon}</span>{label}
      </div>
      <div className="font-display text-3xl text-white mt-1.5 leading-none">{value}</div>
      {sub && <div className="text-xs text-gray-500 mt-1.5">{sub}</div>}
    </div>
  );
}

function PuzzleCard({ p, onRemove, onDelete }: { p: MyPuzzle; onRemove: () => void; onDelete: () => void }) {
  const pct = Math.floor(p.progress * 100);
  const body = (
    <>
      <div className="relative aspect-[3/2] bg-black/30 overflow-hidden">
        {p.thumb ? (
          <img src={apiUrl(p.thumb)} alt="" loading="lazy" className={`w-full h-full object-cover transition-transform duration-500 ${p.live ? 'group-hover:scale-105' : 'opacity-70'}`} />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-purple-900/60 to-black text-white/80">
            <HelpCircle size={40} />
            <span className="text-xs font-semibold uppercase tracking-widest mt-2">{p.mystery ? 'Mystery' : 'No picture'}</span>
          </div>
        )}
        <div className="absolute top-2 left-2 flex flex-wrap gap-1">
          {p.players > 0 && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-500 text-white flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" /> {p.players} playing</span>}
          {p.done && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-black/70 text-white flex items-center gap-1"><Trophy size={11} /> {p.solve ? `Done in ${formatDuration(p.solve)}` : 'Done'}</span>}
          {p.owner && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-orange-500 text-[#1a0c08]">Yours</span>}
          {!p.live && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-black/70 text-gray-300">Closed</span>}
        </div>
        <div className="absolute bottom-3 right-2 flex gap-1">
          {p.hard && <span className="w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center" title="Hard mode"><RotateCw size={12} /></span>}
          {p.anim && <span className="w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center" title="Animated GIF"><Film size={12} /></span>}
        </div>
        <div className="absolute bottom-0 inset-x-0 h-1.5 bg-black/40"><div className="h-full bg-orange-500" style={{ width: `${pct}%` }} /></div>
      </div>
      <div className="p-3.5">
        <div className="font-semibold text-white truncate">{p.name}</div>
        <div className="text-xs text-gray-400 mt-1">{p.pieces} pieces · {p.done ? 'finished' : `${pct}% done`}{p.groupName ? ` · ${p.groupName}` : ''}</div>
        <div className="text-xs text-gray-500 mt-1">
          You connected <span className="text-gray-300 font-semibold">{p.c.toLocaleString()}</span> · played {playTime(p.ms)} · {timeAgo(p.last)}
        </div>
      </div>
    </>
  );
  return (
    <div className="group glass rounded-2xl overflow-hidden flex flex-col">
      {p.live
        ? <Link to={`/games/puzzles/${p.id}`} className="block flex-1">{body}</Link>
        : <div className="flex-1" title="This puzzle has closed">{body}</div>}
      <div className="flex items-center gap-2 px-3.5 pb-3.5">
        {p.live && <Link to={`/games/puzzles/${p.id}`} className="btn-secondary !py-1.5 !px-3 text-xs"><ArrowRight size={14} /> {p.done ? 'View' : 'Continue'}</Link>}
        {p.canDelete ? (
          <button type="button" onClick={onDelete} className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-red-400 bg-red-500/10 hover:bg-red-500/20 border border-red-500/25">
            <Trash2 size={13} /> Delete puzzle
          </button>
        ) : (
          <button type="button" onClick={onRemove} className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-gray-500 hover:text-white">
            <X size={13} /> Remove from list
          </button>
        )}
      </div>
    </div>
  );
}

export default function PuzzlesPanel() {
  const { user } = useAuth();
  const [data, setData] = useState<MeReply | null>(null);
  const [local, setLocal] = useState<RoomSummary[]>([]);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [deleting, setDeleting] = useState<{ id: string; name: string; players: number } | null>(null);

  useEffect(() => {
    if (!user) return;
    let dead = false;
    const load = async () => {
      try {
        const d = await api<MeReply>('/api/puzzle-me', { token: await user.getIdToken() });
        if (dead) return;
        setData(d); setErr('');
        // puzzles this browser played before signing in (or as a guest) that the account doesn't have yet
        const have = new Set(d.puzzles.map(p => p.id));
        const ids = [...new Set([...recentRooms(), ...ownedRoomIds()])].filter(id => !have.has(id)).slice(0, 40);
        if (ids.length) {
          const m = await api<{ rooms: RoomSummary[] }>(`/api/puzzles?ids=${ids.join(',')}`);
          if (!dead) setLocal(m.rooms.sort((a, b) => b.lastActive - a.lastActive));
        } else setLocal([]);
      } catch (e) { if (!dead) setErr(e instanceof Error ? e.message : 'Couldn\'t load your puzzles.'); }
    };
    load();
    const t = setInterval(load, 30000);
    return () => { dead = true; clearInterval(t); };
  }, [user]);

  const shown = useMemo(() => (data?.puzzles || []).filter(p =>
    filter === 'going' ? !p.done && p.live : filter === 'done' ? !!p.done : filter === 'mine' ? p.owner : true), [data, filter]);

  const remove = async (id: string) => {
    if (!user || !data) return;
    setData({ ...data, puzzles: data.puzzles.filter(p => p.id !== id) });
    try { await api('/api/puzzle-me?id=' + encodeURIComponent(id), { method: 'DELETE', token: await user.getIdToken() }); } catch { /* it comes back on the next refresh */ }
  };

  if (err && !data) return <p className="glass rounded-2xl p-6 text-sm text-red-400">{err}</p>;
  if (!data) return <div className="h-40 flex items-center justify-center text-gray-400"><Loader2 className="animate-spin" /></div>;

  const { stats: s, points: pt } = data;
  const span = Math.max(1, pt.next - pt.prev);
  const ptPct = Math.min(100, Math.max(0, ((pt.points - pt.prev) / span) * 100));
  const counts: Record<Filter, number> = {
    all: data.puzzles.length, going: data.puzzles.filter(p => !p.done && p.live).length,
    done: data.puzzles.filter(p => p.done).length, mine: data.puzzles.filter(p => p.owner).length,
  };

  return (
    <div className="flex flex-col gap-6">
      {deleting && (
        <DeletePuzzleDialog id={deleting.id} name={deleting.name} players={deleting.players}
          token={async () => (user ? user.getIdToken() : null)}
          onClose={() => setDeleting(null)}
          onDone={() => {
            const id = deleting.id;
            setDeleting(null);
            setData(d => d && { ...d, puzzles: d.puzzles.filter(p => p.id !== id) });
            setLocal(l => l.filter(r => r.id !== id));
          }} />
      )}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <Stat icon={<Puzzle size={14} />} label="Puzzles played" value={s.played.toLocaleString()} sub={s.created ? `${s.created} made by you` : 'None made by you yet'} />
        <Stat icon={<Trophy size={14} />} label="Finished" value={s.finished.toLocaleString()} sub={s.hard ? `${s.hard} in hard mode` : s.played ? `${Math.round((s.finished / s.played) * 100)}% of the ones you joined` : undefined} />
        <Stat icon={<Link2 size={14} />} label="Pieces connected" value={s.connections.toLocaleString()} sub="By you, across every puzzle" />
        <Stat icon={<Clock size={14} />} label="Time puzzling" value={playTime(s.timeMs)} sub={s.played ? `About ${playTime(s.timeMs / s.played)} a puzzle` : undefined} />
      </div>

      <div className="grid lg:grid-cols-3 gap-3">
        <div className="glass rounded-2xl p-4 lg:col-span-1">
          <div className="flex items-center gap-2">
            <Sparkles size={15} className="text-orange-400" />
            <span className="text-gray-400 text-xs font-semibold uppercase tracking-wider">Puzzle points</span>
            <span className="ml-auto font-display text-2xl text-orange-400 leading-none">{pt.points.toLocaleString()}</span>
          </div>
          <div className="h-2 rounded-full bg-white/10 overflow-hidden mt-3">
            <div className="h-full rounded-full" style={{ width: `${ptPct}%`, background: 'linear-gradient(90deg,#fb7c37,#e0457b,#8b5cf6)' }} />
          </div>
          <div className="flex text-xs text-gray-500 mt-1.5">
            <span>{(pt.next - pt.points).toLocaleString()} more for your next cursor pick</span>
            <span className="ml-auto">{pt.next.toLocaleString()}</span>
          </div>
          <div className="text-xs text-gray-400 mt-2">{pt.cursors.length} of {pt.picks} cursor pick{pt.picks === 1 ? '' : 's'} used</div>
        </div>
        <div className="glass rounded-2xl p-4">
          <div className="flex items-center gap-2 text-gray-400 text-xs font-semibold uppercase tracking-wider"><Maximize2 size={14} className="text-orange-400" /> Biggest finished</div>
          {s.biggest
            ? <><div className="font-display text-2xl text-white mt-1.5 leading-none">{s.biggest.pieces} pieces</div><div className="text-xs text-gray-500 mt-1.5 truncate">{s.biggest.name}</div></>
            : <div className="text-sm text-gray-500 mt-2">Finish a puzzle to set this.</div>}
        </div>
        <div className="glass rounded-2xl p-4">
          <div className="flex items-center gap-2 text-gray-400 text-xs font-semibold uppercase tracking-wider"><Timer size={14} className="text-orange-400" /> Fastest finish</div>
          {s.fastest
            ? <><div className="font-display text-2xl text-white mt-1.5 leading-none">{formatDuration(s.fastest.solve)}</div><div className="text-xs text-gray-500 mt-1.5 truncate">{s.fastest.pieces} pieces · {s.fastest.name}</div></>
            : <div className="text-sm text-gray-500 mt-2">Finish a puzzle to set this.</div>}
        </div>
      </div>

      <section>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <h2 className="font-display text-2xl text-white">Puzzles you took part in</h2>
          <div className="flex flex-wrap rounded-lg bg-white/5 border border-white/10 p-1 self-start">
            {([['all', 'All'], ['going', 'In progress'], ['done', 'Finished'], ['mine', 'Made by you']] as const).map(([f, l]) => (
              <button key={f} type="button" onClick={() => setFilter(f)} className={`px-3 py-1 rounded-md text-xs font-semibold ${filter === f ? 'bg-white/15 text-white' : 'text-gray-400 hover:text-white'}`}>
                {l} <span className="text-gray-500">{counts[f]}</span>
              </button>
            ))}
          </div>
        </div>
        {shown.length ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {shown.map(p => <PuzzleCard key={p.id} p={p} onRemove={() => remove(p.id)} onDelete={() => setDeleting({ id: p.id, name: p.name, players: p.players })} />)}
          </div>
        ) : (
          <div className="glass rounded-2xl p-8 text-center">
            <Puzzle size={32} className="mx-auto text-gray-500 mb-2" />
            <p className="text-white font-semibold mb-1">{data.puzzles.length ? 'Nothing here.' : 'No puzzles yet.'}</p>
            <p className="text-gray-400 text-sm mb-4">Puzzles you join while signed in show up here, with your stats.</p>
            <div className="flex flex-wrap justify-center gap-2">
              <Link to="/games/puzzles" className="btn-secondary"><Users size={16} /> Public lobbies</Link>
              <Link to="/games/puzzles/new" className="btn-primary"><Plus size={16} /> Create a puzzle</Link>
            </div>
          </div>
        )}
        <p className="text-xs text-gray-500 mt-3">Closed puzzles stay on your list. Finished puzzles close a week after the last player leaves, and unfinished ones after a while with nobody playing.</p>
      </section>

      {local.length > 0 && (
        <section>
          <h2 className="font-display text-xl text-white mb-1">Also on this browser</h2>
          <p className="text-sm text-gray-400 mb-4">Puzzles you opened here before signing in. Join one while signed in to add it to your list.</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-4 gap-3">
            {local.map(r => (
              <div key={r.id} className="glass rounded-xl overflow-hidden flex flex-col">
              <Link to={`/games/puzzles/${r.id}`} className="block flex-1">
                <div className="relative aspect-[3/2] bg-black/30">
                  {r.thumb ? <img src={apiUrl(r.thumb)} alt="" loading="lazy" className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center text-white/70"><HelpCircle size={26} /></div>}
                  <div className="absolute bottom-0 inset-x-0 h-1 bg-black/40"><div className="h-full bg-orange-500" style={{ width: `${Math.floor(r.progress * 100)}%` }} /></div>
                </div>
                <div className="p-2.5">
                  <div className="text-sm font-semibold text-white truncate">{r.name}</div>
                  <div className="text-xs text-gray-500">{r.pieces} pieces · {r.completedAt ? 'finished' : `${Math.floor(r.progress * 100)}%`}</div>
                </div>
              </Link>
              {hasOwnerKey(r.id) && (
                <button type="button" onClick={() => setDeleting({ id: r.id, name: r.name, players: r.players })} className="mx-2.5 mb-2.5 inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-red-400 bg-red-500/10 hover:bg-red-500/20 border border-red-500/25">
                  <Trash2 size={13} /> Delete puzzle
                </button>
              )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
