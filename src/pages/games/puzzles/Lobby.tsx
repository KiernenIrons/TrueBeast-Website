import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, UsersRound, Search, Lock, BadgeCheck, RotateCw, HelpCircle, Users, Puzzle, Trophy, Loader2, Tv, MessageSquare, Sparkles, Radio } from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import { usePuzzleAccount } from '@/puzzle/account';
import { api, apiUrl, recentRooms, ownedRoomIds, timeAgo, formatDuration, type RoomSummary } from '@/puzzle/api';

type Filter = 'all' | 'live' | 'open' | 'done';

function PlayerDots({ r }: { r: RoomSummary }) {
  const list = r.playerList || [];
  if (!list.length) return <span className="text-xs text-gray-500">Nobody here yet</span>;
  return (
    <div className="flex items-center gap-1.5 min-w-0">
      <div className="flex -space-x-1.5 shrink-0">
        {list.slice(0, 5).map((p, i) => (
          <span key={i} title={p.name} className="w-5 h-5 rounded-full border-2 border-[#1b1019] text-[9px] font-bold flex items-center justify-center text-[#1a0c08]" style={{ background: p.color }}>
            {p.name.slice(0, 1).toUpperCase()}
          </span>
        ))}
      </div>
      <span className="text-xs text-gray-400 truncate">{list.slice(0, 3).map(p => p.name).join(', ')}{r.players > 3 ? ` +${r.players - 3}` : ''}</span>
    </div>
  );
}

export function RoomCard({ r, mine }: { r: RoomSummary; mine?: boolean }) {
  const pct = Math.floor(r.progress * 100);
  const full = r.players >= r.maxPlayers;
  const solveTime = r.completedAt && r.startedAt ? formatDuration(r.completedAt - r.startedAt) : null;
  return (
    <Link to={`/games/puzzles/${r.id}`} className="group glass rounded-2xl overflow-hidden card-lift block">
      <div className="relative aspect-[3/2] bg-black/30 overflow-hidden">
        {r.thumb ? (
          <img src={apiUrl(r.thumb)} alt="" loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-purple-900/60 to-black text-white/80">
            <HelpCircle size={44} />
            <span className="text-xs font-semibold uppercase tracking-widest mt-2">Mystery</span>
          </div>
        )}
        <div className="absolute top-2 left-2 flex flex-wrap gap-1">
          {r.players > 0 && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-500 text-white flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" /> LIVE</span>}
          {r.completedAt && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-black/70 text-white flex items-center gap-1"><Trophy size={11} /> {solveTime ? `Done in ${solveTime}` : 'Done'}</span>}
          {mine && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-orange-500 text-[#1a0c08]">Yours</span>}
        </div>
        <div className="absolute top-2 right-2 flex gap-1">
          {r.hasPassword && <span className="w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center" title="Password"><Lock size={12} /></span>}
          {r.registeredOnly && <span className="w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center" title="Signed-in players only"><BadgeCheck size={12} /></span>}
          {r.hard && <span className="w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center" title="Hard mode"><RotateCw size={12} /></span>}
        </div>
        <div className="absolute bottom-0 inset-x-0 h-1.5 bg-black/40"><div className="h-full bg-orange-500" style={{ width: `${pct}%` }} /></div>
      </div>
      <div className="p-3.5">
        <div className="font-semibold text-white truncate">{r.name}</div>
        <div className="flex items-center justify-between text-xs text-gray-400 mt-1">
          <span>{r.pieces} pieces · {solveTime ? <span className="text-orange-300 font-semibold">solved in {solveTime}</span> : `${pct}%`}</span>
          <span className={`flex items-center gap-1 ${full ? 'text-red-400' : ''}`}><Users size={12} /> {r.players}/{r.maxPlayers}</span>
        </div>
        <div className="text-xs text-gray-500 mt-1 truncate">by {r.ownerName}{r.groupName ? ` · ${r.groupName}` : ''} · {timeAgo(r.lastActive)}</div>
        {r.credit && !r.mystery && <div className="text-xs text-gray-500 mt-0.5 truncate">Picture by <span className="text-gray-300">{r.credit.name}</span></div>}
      </div>
    </Link>
  );
}

/** Row in the "Public lobbies" list: who's in it, how far along, and a join button. */
function LobbyRow({ r, mine }: { r: RoomSummary; mine?: boolean }) {
  const pct = Math.floor(r.progress * 100);
  const full = r.players >= r.maxPlayers;
  return (
    <div className="glass rounded-xl p-3 flex items-center gap-3">
      <div className="w-20 h-14 rounded-lg overflow-hidden bg-black/30 shrink-0 relative">
        {r.thumb ? <img src={apiUrl(r.thumb)} alt="" loading="lazy" className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center text-white/70"><HelpCircle size={22} /></div>}
        <div className="absolute bottom-0 inset-x-0 h-1 bg-black/50"><div className="h-full bg-orange-500" style={{ width: `${pct}%` }} /></div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-semibold text-white truncate">{r.name}</span>
          {mine && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-orange-500 text-[#1a0c08] shrink-0">Yours</span>}
          {r.hasPassword && <Lock size={12} className="text-gray-400 shrink-0" />}
          {r.registeredOnly && <BadgeCheck size={12} className="text-gray-400 shrink-0" />}
          {r.hard && <RotateCw size={12} className="text-gray-400 shrink-0" />}
          {r.mystery && <HelpCircle size={12} className="text-gray-400 shrink-0" />}
        </div>
        <div className="text-xs text-gray-400 mt-0.5 truncate">{r.pieces} pieces · {pct}% done · by {r.ownerName}{r.groupName ? ` · ${r.groupName}` : ''}{r.credit && !r.mystery ? ` · picture by ${r.credit.name}` : ''}</div>
        <div className="mt-1"><PlayerDots r={r} /></div>
      </div>
      <div className="text-right shrink-0 flex flex-col items-end gap-1.5">
        <span className={`text-xs font-semibold flex items-center gap-1 ${full ? 'text-red-400' : 'text-gray-300'}`}><Users size={12} /> {r.players}/{r.maxPlayers}</span>
        {full ? (
          <span className="btn-secondary !py-1.5 !px-3 text-xs opacity-60 cursor-not-allowed">Full</span>
        ) : (
          <Link to={`/games/puzzles/${r.id}`} className="btn-primary !py-1.5 !px-4 text-xs">Join</Link>
        )}
      </div>
    </div>
  );
}

export default function PuzzleLobby() {
  usePuzzleAccount();
  const [rooms, setRooms] = useState<RoomSummary[] | null>(null);
  const [mine, setMine] = useState<RoomSummary[]>([]);
  const [online, setOnline] = useState(0);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const owned = useMemo(() => new Set(ownedRoomIds()), []);

  useEffect(() => {
    let dead = false;
    const load = async () => {
      try {
        const r = await api<{ rooms: RoomSummary[]; online: number }>('/api/puzzles');
        if (dead) return;
        setRooms(r.rooms); setOnline(r.online); setErr('');
        const ids = [...new Set([...recentRooms(), ...ownedRoomIds()])].slice(0, 40);
        if (ids.length) {
          const m = await api<{ rooms: RoomSummary[] }>(`/api/puzzles?ids=${ids.join(',')}`);
          if (!dead) setMine(m.rooms.sort((a, b) => b.lastActive - a.lastActive));
        }
      } catch (e) { if (!dead) { setErr(e instanceof Error ? e.message : 'Couldn\'t load puzzles.'); setRooms(rs => rs || []); } }
    };
    load();
    const t = setInterval(load, 10000);
    return () => { dead = true; clearInterval(t); };
  }, []);

  // Public lobbies = public rooms that aren't finished, busiest first
  const lobbies = (rooms || []).filter(r => !r.completedAt).sort((a, b) => (b.players - a.players) || (b.lastActive - a.lastActive));
  const shown = (rooms || []).filter(r => {
    if (q && !`${r.name} ${r.ownerName} ${r.groupName || ''}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (filter === 'live') return r.players > 0;
    if (filter === 'open') return !r.completedAt && r.players < r.maxPlayers;
    if (filter === 'done') return !!r.completedAt;
    return true;
  });

  return (
    <PageLayout title="Jigsaw Puzzles | TrueBeast" description="Live multiplayer jigsaw puzzles. Make one from any picture, share the link and solve it together.">
      <div className="max-w-7xl mx-auto px-5 sm:px-8 py-10 sm:py-14">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-10">
          <div>
            <Link to="/games" className="text-green-400 text-sm font-semibold uppercase tracking-widest mb-3 block">Games</Link>
            <h1 className="font-display text-5xl sm:text-6xl font-bold text-gradient mb-3">Jigsaw Puzzles</h1>
            <p className="text-gray-400 max-w-xl text-lg">Live multiplayer jigsaws. Turn any picture into a puzzle, share the link and solve it together, right in your browser.</p>
            <div className="flex items-center gap-4 mt-4 text-sm text-gray-400">
              <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" /> {online} puzzling now</span>
              <span>{lobbies.length} open lobbies</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link to="/games/puzzles/groups" className="btn-secondary"><UsersRound size={18} /> Groups</Link>
            <Link to="/games/puzzles/new" className="btn-primary"><Plus size={18} /> Create a puzzle</Link>
          </div>
        </div>

        {/* Public lobbies */}
        <section className="mb-12">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-2xl font-bold text-white flex items-center gap-2"><Radio size={20} className="text-red-400" /> Public lobbies</h2>
            <span className="text-xs text-gray-500">Updates every 10 seconds</span>
          </div>
          {rooms === null ? (
            <div className="h-32 flex items-center justify-center text-gray-400"><Loader2 className="animate-spin" /></div>
          ) : lobbies.length ? (
            <div className="grid lg:grid-cols-2 gap-3">
              {lobbies.slice(0, 12).map(r => <LobbyRow key={r.id} r={r} mine={owned.has(r.id)} />)}
            </div>
          ) : (
            <div className="glass rounded-2xl p-8 text-center">
              <Puzzle size={32} className="mx-auto text-gray-500 mb-2" />
              <p className="text-white font-semibold mb-1">No open lobbies right now.</p>
              <p className="text-gray-400 text-sm mb-4">Start one and it'll show up here for anyone to join.</p>
              <Link to="/games/puzzles/new" className="btn-primary"><Plus size={18} /> Create a puzzle</Link>
            </div>
          )}
          {err && <p className="text-sm text-red-400 mt-3">{err}</p>}
        </section>

        {mine.length > 0 && (
          <section className="mb-12">
            <h2 className="font-display text-2xl font-bold text-white mb-4 flex items-center gap-2"><Sparkles size={20} className="text-orange-400" /> Your puzzles</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {mine.slice(0, 8).map(r => <RoomCard key={r.id} r={r} mine={owned.has(r.id)} />)}
            </div>
          </section>
        )}

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-12">
          {[
            [<Users size={18} key="a" />, 'Up to 30 players', 'Everyone sees each other\'s cursors and pieces live.'],
            [<RotateCw size={18} key="b" />, 'Normal or hard mode', 'Hard mode rotates the pieces too.'],
            [<MessageSquare size={18} key="c" />, 'Chat & custom cursors', 'Pick an animated cursor and talk while you solve.'],
            [<Tv size={18} key="d" />, 'OBS overlays', 'Put the live puzzle, cursors and chat on stream.'],
          ].map(([icon, t, d], i) => (
            <div key={i} className="glass rounded-xl p-4">
              <div className="w-9 h-9 rounded-lg bg-orange-500/15 text-orange-400 flex items-center justify-center mb-2">{icon}</div>
              <div className="font-semibold text-white text-sm">{t}</div>
              <div className="text-xs text-gray-400 mt-0.5">{d}</div>
            </div>
          ))}
        </div>

        <section>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <h2 className="font-display text-2xl font-bold text-white flex items-center gap-2"><Puzzle size={20} className="text-orange-400" /> Browse all puzzles</h2>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
                <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search" className="bg-white/5 border border-white/10 rounded-lg pl-9 pr-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none w-44" />
              </div>
              <div className="flex rounded-lg bg-white/5 border border-white/10 p-1">
                {([['all', 'All'], ['live', 'Live'], ['open', 'Has space'], ['done', 'Completed']] as const).map(([f, l]) => (
                  <button key={f} type="button" onClick={() => setFilter(f)} className={`px-3 py-1 rounded-md text-xs font-semibold ${filter === f ? 'bg-white/15 text-white' : 'text-gray-400 hover:text-white'}`}>{l}</button>
                ))}
              </div>
            </div>
          </div>
          {rooms === null ? null : shown.length ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {shown.map(r => <RoomCard key={r.id} r={r} mine={owned.has(r.id)} />)}
            </div>
          ) : (
            <p className="text-gray-400 text-sm glass rounded-xl p-6 text-center">{rooms.length ? 'Nothing matches that.' : 'No public puzzles yet.'}</p>
          )}
        </section>
      </div>
    </PageLayout>
  );
}
