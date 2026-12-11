import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Plus, UsersRound, Lock, Globe, Crown, Shield, Loader2, Copy, Check, LogOut, Trash2, UserMinus, RefreshCw, Puzzle } from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import { useAuth } from '@/contexts/AuthContext';
import { api, type PuzzleGroup, type RoomSummary } from '@/puzzle/api';
import { getProfile } from '@/puzzle/settings';
import { usePuzzleAccount } from '@/puzzle/account';
import { RoomCard } from './Lobby';

const input = 'w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-orange-400/60';
const EMOJIS = ['🧩', '🎮', '🐸', '🔥', '🌙', '⭐', '🦊', '🍕', '🎨', '🌲', '👾', '💎'];
const COLORS = ['#fb7c37', '#f43f5e', '#ec4899', '#a855f7', '#6366f1', '#3b82f6', '#14b8a6', '#22c55e', '#eab308'];

function useToken() {
  const { user } = useAuth();
  return useCallback(async () => (user ? user.getIdToken() : null), [user]);
}

function GroupBadge({ g, size = 'md' }: { g: Pick<PuzzleGroup, 'emoji' | 'color'>; size?: 'md' | 'lg' }) {
  const s = size === 'lg' ? 'w-16 h-16 text-3xl rounded-2xl' : 'w-11 h-11 text-xl rounded-xl';
  return <div className={`${s} flex items-center justify-center shrink-0`} style={{ background: g.color + '33', border: `1px solid ${g.color}66` }}>{g.emoji}</div>;
}

function CreateGroup({ onCreated }: { onCreated: (g: PuzzleGroup) => void }) {
  const token = useToken();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [emoji, setEmoji] = useState('🧩');
  const [color, setColor] = useState(COLORS[0]);
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async () => {
    setBusy(true); setErr('');
    try {
      const r = await api<{ group: PuzzleGroup }>('/api/puzzle-groups', { token: await token(), body: { name, description, emoji, color, visibility, ownerName: getProfile().name } });
      onCreated(r.group);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Couldn\'t create the group.'); }
    setBusy(false);
  };
  return (
    <div className="glass rounded-2xl p-5">
      <h2 className="font-display text-xl font-bold text-white mb-3">New group</h2>
      <div className="flex gap-3 mb-3">
        <GroupBadge g={{ emoji, color }} size="lg" />
        <div className="flex-1">
          <input className={input} value={name} maxLength={40} onChange={e => setName(e.target.value)} placeholder="Group name" />
          <div className="flex flex-wrap gap-1 mt-2">{EMOJIS.map(e => <button key={e} type="button" onClick={() => setEmoji(e)} className={`w-8 h-8 rounded-lg text-lg ${emoji === e ? 'bg-white/15' : 'hover:bg-white/10'}`}>{e}</button>)}</div>
        </div>
      </div>
      <div className="flex gap-1.5 mb-3">{COLORS.map(c => <button key={c} type="button" onClick={() => setColor(c)} className={`w-7 h-7 rounded-full border-2 ${color === c ? 'border-white' : 'border-transparent'}`} style={{ background: c }} />)}</div>
      <textarea className={input + ' mb-3'} rows={2} maxLength={300} value={description} onChange={e => setDescription(e.target.value)} placeholder="What's the group about? (optional)" />
      <div className="grid grid-cols-2 gap-2 mb-3">
        <button type="button" onClick={() => setVisibility('public')} className={`rounded-lg border p-2.5 text-left text-sm ${visibility === 'public' ? 'border-orange-400 bg-orange-500/10' : 'border-white/10 bg-white/5'}`}><Globe size={16} className="mb-1 text-orange-400" /><b className="text-white">Public</b><div className="text-xs text-gray-400">Anyone signed in can join</div></button>
        <button type="button" onClick={() => setVisibility('private')} className={`rounded-lg border p-2.5 text-left text-sm ${visibility === 'private' ? 'border-orange-400 bg-orange-500/10' : 'border-white/10 bg-white/5'}`}><Lock size={16} className="mb-1 text-orange-400" /><b className="text-white">Private</b><div className="text-xs text-gray-400">Join with an invite link</div></button>
      </div>
      {err && <p className="text-sm text-red-400 mb-2">{err}</p>}
      <button type="button" className="btn-primary w-full" disabled={busy || name.trim().length < 2} onClick={submit}>{busy ? <Loader2 size={18} className="animate-spin" /> : <Plus size={18} />} Create group</button>
    </div>
  );
}

export function PuzzleGroups() {
  usePuzzleAccount();
  const { user, loading, openAuth } = useAuth();
  const token = useToken();
  const navigate = useNavigate();
  const [groups, setGroups] = useState<PuzzleGroup[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (loading) return;
    token().then(t => api<{ groups: PuzzleGroup[] }>('/api/puzzle-groups', { token: t })).then(r => setGroups(r.groups)).catch(e => { setErr(e.message); setGroups([]); });
  }, [loading, token]);
  const mine = (groups || []).filter(g => g.role), others = (groups || []).filter(g => !g.role);
  const card = (g: PuzzleGroup) => (
    <Link key={g.id} to={`/games/puzzles/groups/${g.id}`} className="glass rounded-xl p-4 flex gap-3 card-lift">
      <GroupBadge g={g} />
      <div className="min-w-0">
        <div className="font-semibold text-white truncate flex items-center gap-1.5">{g.name}{g.visibility === 'private' && <Lock size={12} className="text-gray-400" />}{g.role === 'owner' && <Crown size={12} className="text-amber-300" />}</div>
        <div className="text-xs text-gray-400">{g.memberCount} members · {g.rooms || 0} puzzles</div>
        {g.description && <div className="text-xs text-gray-500 mt-1 line-clamp-2">{g.description}</div>}
      </div>
    </Link>
  );
  return (
    <PageLayout title="Puzzle groups | TrueBeast" description="Puzzle together with your friends, Discord server or community.">
      <div className="max-w-7xl mx-auto px-5 sm:px-8 py-8 sm:py-12">
        <Link to="/games/puzzles" className="inline-flex items-center gap-2 text-sm text-gray-400 hover:text-white mb-4"><ArrowLeft size={16} /> All puzzles</Link>
        <h1 className="font-display text-4xl sm:text-5xl font-bold text-white mb-2 flex items-center gap-3"><UsersRound /> Groups</h1>
        <p className="text-gray-400 mb-8 max-w-2xl">Groups are communities that puzzle together. Members see the group's puzzles in one place, and group-only puzzles are open to members only.</p>
        <div className="grid lg:grid-cols-[1fr_380px] gap-6 items-start">
          <div className="space-y-8 min-w-0">
            {groups === null ? <div className="h-40 flex items-center justify-center text-gray-400"><Loader2 className="animate-spin" /></div> : (
              <>
                {mine.length > 0 && <section><h2 className="font-display text-xl font-bold text-white mb-3">Your groups</h2><div className="grid sm:grid-cols-2 gap-3">{mine.map(card)}</div></section>}
                <section>
                  <h2 className="font-display text-xl font-bold text-white mb-3">Public groups</h2>
                  {others.length ? <div className="grid sm:grid-cols-2 gap-3">{others.map(card)}</div> : <p className="text-sm text-gray-400 glass rounded-xl p-6 text-center">No public groups yet. Start the first one!</p>}
                </section>
              </>
            )}
            {err && <p className="text-sm text-red-400">{err}</p>}
          </div>
          {user ? <CreateGroup onCreated={g => navigate(`/games/puzzles/groups/${g.id}`)} /> : (
            <div className="glass rounded-2xl p-5 text-center">
              <UsersRound size={28} className="mx-auto text-orange-400 mb-2" />
              <p className="text-white font-semibold mb-1">Sign in to create or join groups</p>
              <p className="text-sm text-gray-400 mb-4">Groups need an account so members stay members.</p>
              <button type="button" className="btn-primary w-full" onClick={() => openAuth('signin')}>Sign in</button>
            </div>
          )}
        </div>
      </div>
    </PageLayout>
  );
}

export function PuzzleGroupPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const code = params.get('code') || '';
  const navigate = useNavigate();
  usePuzzleAccount();
  const { user, loading, openAuth } = useAuth();
  const token = useToken();
  const [g, setG] = useState<PuzzleGroup | null>(null);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const t = await token();
      const r = await api<{ group: PuzzleGroup }>(`/api/puzzle-groups/${id}${code ? `?code=${encodeURIComponent(code)}` : ''}`, { token: t });
      setG(r.group);
      if (!r.group.locked && (r.group.visibility === 'public' || r.group.role)) {
        const rr = await api<{ rooms: RoomSummary[] }>(`/api/puzzles?group=${id}`, { token: t }).catch(() => ({ rooms: [] }));
        setRooms(rr.rooms);
      }
    } catch (e) { setErr(e instanceof Error ? e.message : 'Couldn\'t load the group.'); }
  }, [id, code, token]);
  useEffect(() => { if (!loading) load(); }, [loading, load]);

  const act = async (path: string, body: Record<string, unknown> = {}, method = 'POST') => {
    setBusy(true); setErr('');
    try {
      const r = await api<{ group?: PuzzleGroup }>(`/api/puzzle-groups/${id}${path}`, { token: await token(), body: method === 'POST' ? body : undefined, method });
      if (r.group) setG(r.group); else await load();
    } catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong.'); }
    setBusy(false);
  };

  const isMod = g?.role === 'owner' || g?.role === 'mod';
  const invite = g?.code ? `${window.location.origin}/games/puzzles/groups/${id}?code=${g.code}` : '';

  return (
    <PageLayout title={g ? `${g.name} | Puzzle groups | TrueBeast` : 'Puzzle group | TrueBeast'}>
      <div className="max-w-7xl mx-auto px-5 sm:px-8 py-8 sm:py-12">
        <Link to="/games/puzzles/groups" className="inline-flex items-center gap-2 text-sm text-gray-400 hover:text-white mb-4"><ArrowLeft size={16} /> All groups</Link>
        {!g ? (err ? <p className="text-red-400">{err}</p> : <div className="h-40 flex items-center justify-center text-gray-400"><Loader2 className="animate-spin" /></div>) : (
          <>
            <div className="glass rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row gap-4 sm:items-center mb-6">
              <GroupBadge g={g} size="lg" />
              <div className="flex-1 min-w-0">
                <h1 className="font-display text-3xl sm:text-4xl font-bold text-white flex items-center gap-2">{g.name}{g.visibility === 'private' && <Lock size={20} className="text-gray-400" />}</h1>
                <div className="text-sm text-gray-400">{g.memberCount} members{g.ownerName ? ` · started by ${g.ownerName}` : ''}</div>
                {g.description && <p className="text-gray-300 mt-2">{g.description}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                {g.role ? (
                  <>
                    <Link to={`/games/puzzles/new?group=${g.id}`} className="btn-primary"><Plus size={18} /> New group puzzle</Link>
                    {g.role !== 'owner' && <button type="button" className="btn-secondary" disabled={busy} onClick={() => act('/leave')}><LogOut size={16} /> Leave</button>}
                  </>
                ) : user ? (
                  <button type="button" className="btn-primary" disabled={busy} onClick={() => act('/join', { code, name: getProfile().name })}>
                    {busy ? <Loader2 size={18} className="animate-spin" /> : <UsersRound size={18} />} Join group
                  </button>
                ) : (
                  <button type="button" className="btn-primary" onClick={() => openAuth('signin')}>Sign in to join</button>
                )}
              </div>
            </div>
            {err && <p className="text-sm text-red-400 mb-4">{err}</p>}
            {g.locked ? (
              <div className="glass rounded-2xl p-8 text-center text-gray-400"><Lock className="mx-auto mb-2" />This group is private. You need an invite link from a member to join.</div>
            ) : (
              <div className="grid lg:grid-cols-[1fr_320px] gap-6 items-start">
                <section className="min-w-0">
                  <h2 className="font-display text-xl font-bold text-white mb-3 flex items-center gap-2"><Puzzle size={18} className="text-orange-400" /> Group puzzles</h2>
                  {rooms.length ? (
                    <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">{rooms.map(r => <RoomCard key={r.id} r={r} />)}</div>
                  ) : <p className="text-sm text-gray-400 glass rounded-xl p-6 text-center">No puzzles in this group yet.{g.role ? ' Make the first one!' : ''}</p>}
                </section>
                <aside className="space-y-4">
                  {isMod && invite && (
                    <div className="glass rounded-2xl p-4">
                      <div className="text-sm font-semibold text-white mb-2">Invite link</div>
                      <div className="flex gap-1.5">
                        <input readOnly value={invite} className={input + ' text-xs font-mono'} onFocus={e => e.target.select()} />
                        <button type="button" className="btn-secondary !p-2" onClick={() => { navigator.clipboard?.writeText(invite); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? <Check size={16} /> : <Copy size={16} />}</button>
                      </div>
                      <button type="button" className="text-xs text-gray-400 hover:text-white mt-2 inline-flex items-center gap-1" onClick={() => act('/code')}><RefreshCw size={12} /> Reset link (old links stop working)</button>
                    </div>
                  )}
                  {g.members && (
                    <div className="glass rounded-2xl p-4">
                      <div className="text-sm font-semibold text-white mb-2">Members</div>
                      <div className="space-y-1 max-h-[420px] overflow-y-auto">
                        {g.members.map(m => (
                          <div key={m.uid} className="flex items-center gap-2 text-sm py-1">
                            <span className="flex-1 truncate text-gray-200">{m.name}</span>
                            {m.role === 'owner' && <Crown size={14} className="text-amber-300" />}
                            {m.role === 'mod' && <Shield size={14} className="text-sky-300" />}
                            {g.role === 'owner' && m.role !== 'owner' && (
                              <button type="button" className="text-xs text-gray-400 hover:text-white" onClick={() => act('/role', { uid: m.uid, role: m.role === 'mod' ? 'member' : 'mod' })}>{m.role === 'mod' ? 'Unmod' : 'Make mod'}</button>
                            )}
                            {isMod && m.role !== 'owner' && m.uid !== user?.uid && (g.role === 'owner' || m.role === 'member') && (
                              <button type="button" title="Remove" className="text-rose-300 hover:text-rose-200" onClick={() => act('/kick', { uid: m.uid })}><UserMinus size={14} /></button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {g.role === 'owner' && (
                    <button type="button" className="btn-secondary w-full !text-rose-300" disabled={busy} onClick={async () => {
                      if (!confirm(`Delete ${g.name}? Its puzzles stay but become link-only.`)) return;
                      await act('', {}, 'DELETE'); navigate('/games/puzzles/groups');
                    }}><Trash2 size={16} /> Delete group</button>
                  )}
                </aside>
              </div>
            )}
          </>
        )}
      </div>
    </PageLayout>
  );
}
