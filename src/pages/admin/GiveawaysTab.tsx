import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus, Trash2, Pencil, Trophy, Gift, Clock, Upload, Link2, Loader2, CheckCircle2, AlertTriangle, ExternalLink, Shuffle, X, ArrowUpRight,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { type Giveaway } from '@/config';
import { useGiveaways, saveGiveaways, giveawayImageSrc, shrinkImage } from '@/lib/giveaways';

// ---------------------------------------------------------------------------
// Admin → Giveaways: add, edit, end and delete giveaways, pick a winner.
// Saves the whole list to Firestore siteSettings/giveaways (src/lib/giveaways.ts);
// /giveaways updates live.
// ---------------------------------------------------------------------------

const input = 'w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/40';
const label = 'block text-xs text-gray-400 mb-1.5';

const STATUS: Record<Giveaway['status'], { text: string; cls: string; icon: React.ReactNode }> = {
  open: { text: 'Open now', cls: 'bg-orange-500/15 text-orange-300 border-orange-500/30', icon: <Gift className="w-3 h-3" /> },
  upcoming: { text: 'Coming soon', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30', icon: <Clock className="w-3 h-3" /> },
  ended: { text: 'Ended', cls: 'bg-white/5 text-gray-400 border-white/10', icon: <Trophy className="w-3 h-3" /> },
};

const blank = (): Giveaway => ({ id: '', item: '', winner: '', description: '', image: '', date: new Date().toISOString().slice(0, 10), status: 'upcoming', entryUrl: '' });

function slug(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'giveaway';
}

/** Fair random pick (crypto, no modulo bias worth worrying about at these sizes). */
function pickRandom(names: string[]) {
  const n = new Uint32Array(1);
  crypto.getRandomValues(n);
  return names[n[0] % names.length];
}

export default function GiveawaysTab() {
  const { user } = useAuth();
  const { list, fromFirestore, ready } = useGiveaways();
  const [editing, setEditing] = useState<{ g: Giveaway; isNew: boolean } | null>(null);
  const [winnerFor, setWinnerFor] = useState<Giveaway | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const sorted = useMemo(() => {
    const order = { open: 0, upcoming: 1, ended: 2 } as const;
    return [...list].sort((a, b) => order[a.status] - order[b.status] || (b.date || '').localeCompare(a.date || ''));
  }, [list]);

  const persist = async (next: Giveaway[], ok: string) => {
    setBusy(true); setErr(''); setMsg('');
    try {
      await saveGiveaways(next, user?.email ?? '');
      setMsg(ok);
      return true;
    } catch (e) {
      setErr(e instanceof Error ? (/permission/i.test(e.message) ? "You don't have permission to save giveaways. Kiernen needs to publish the latest Firestore rules, or give you the Giveaways permission." : e.message) : 'Could not save.');
      return false;
    } finally { setBusy(false); }
  };

  const saveOne = async (g: Giveaway, isNew: boolean) => {
    const clean: Giveaway = { ...g, item: g.item.trim(), description: g.description.trim(), winner: g.status === 'ended' ? g.winner.trim() : '', entryUrl: g.entryUrl?.trim() || undefined };
    if (!clean.item) { setErr('Give the giveaway a name.'); return; }
    if (isNew) {
      let id = slug(`${clean.item}-${clean.date?.slice(0, 4) ?? ''}`);
      while (list.some((x) => x.id === id)) id = `${id}-${Math.random().toString(36).slice(2, 5)}`;
      clean.id = id;
    }
    const next = isNew ? [clean, ...list] : list.map((x) => (x.id === clean.id ? clean : x));
    if (await persist(next, isNew ? `"${clean.item}" added. It's on /giveaways now.` : `"${clean.item}" saved.`)) setEditing(null);
  };

  const remove = (g: Giveaway) => {
    if (!window.confirm(`Delete "${g.item}"? It disappears from the site.`)) return;
    persist(list.filter((x) => x.id !== g.id), `"${g.item}" deleted.`);
  };

  const setStatus = (g: Giveaway, status: Giveaway['status']) => {
    if (status === 'ended') { setWinnerFor(g); return; }
    persist(list.map((x) => (x.id === g.id ? { ...x, status, winner: '' } : x)), `"${g.item}" is now ${STATUS[status].text.toLowerCase()}.`);
  };

  const endWith = async (g: Giveaway, winner: string) => {
    if (await persist(list.map((x) => (x.id === g.id ? { ...x, status: 'ended' as const, winner } : x)), winner ? `"${g.item}" ended. Winner: ${winner} 🎉` : `"${g.item}" ended.`)) setWinnerFor(null);
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-gray-400 flex-1 min-w-[16rem]">
          Everything here shows on <a href="/giveaways" target="_blank" rel="noopener noreferrer" className="text-orange-300 hover:text-orange-200">truebeast.io/giveaways</a> straight away.
          Open giveaways are featured at the top with their entry button.
        </p>
        <button type="button" onClick={() => { setEditing({ g: blank(), isNew: true }); setMsg(''); setErr(''); }} className="btn-primary rounded-xl !py-2 text-sm">
          <Plus className="w-4 h-4" /> New giveaway
        </button>
      </div>

      {ready && !fromFirestore && list.length > 0 && (
        <p className="text-xs text-gray-400 glass rounded-xl px-4 py-3">
          These are the giveaways from the site&apos;s code. The first change you save moves them all into the admin panel, and from then on this list is what the site shows.
        </p>
      )}
      {msg && <p className="text-sm text-gray-300 flex gap-2"><CheckCircle2 className="w-4 h-4 text-orange-300 mt-0.5 shrink-0" />{msg}</p>}
      {err && <p className="text-sm text-red-300 flex gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />{err}</p>}

      {editing && (
        <GiveawayEditor key={editing.g.id || 'new'} initial={editing.g} isNew={editing.isNew} busy={busy}
          onCancel={() => setEditing(null)} onSave={(g) => saveOne(g, editing.isNew)} onError={setErr} />
      )}
      {winnerFor && <WinnerPicker g={winnerFor} busy={busy} onCancel={() => setWinnerFor(null)} onEnd={(w) => endWith(winnerFor, w)} />}

      {!ready && list.length === 0 ? (
        <p className="text-sm text-gray-400 flex gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</p>
      ) : sorted.length === 0 ? (
        <div className="glass rounded-2xl p-8 text-center">
          <Gift className="w-8 h-8 text-orange-300 mx-auto mb-3" />
          <p className="text-white font-semibold">No giveaways yet</p>
          <p className="text-sm text-gray-400 mt-1">Press New giveaway to add the first one.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {sorted.map((g) => {
            const src = giveawayImageSrc(g.image);
            const st = STATUS[g.status];
            return (
              <div key={g.id} className="glass rounded-2xl p-4 flex flex-wrap items-center gap-4">
                <div className="w-16 h-16 rounded-xl bg-white/5 overflow-hidden shrink-0">
                  {src ? <img src={src} alt="" className="w-full h-full object-cover" /> : <Gift className="w-6 h-6 m-5 text-gray-600" />}
                </div>
                <div className="flex-1 min-w-[14rem]">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-white font-semibold">{g.item}</p>
                    <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${st.cls}`}>{st.icon} {st.text}</span>
                  </div>
                  <p className="text-sm text-gray-400 mt-1">
                    {g.date ? new Date(g.date + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'No date'}
                    {g.status === 'ended' && (g.winner ? <> · Winner: <span className="text-white">{g.winner}</span></> : ' · No winner set')}
                    {g.status === 'open' && (g.entryUrl ? <> · <a href={g.entryUrl} target="_blank" rel="noopener noreferrer" className="text-orange-300 hover:text-orange-200 inline-flex items-center gap-0.5">entry link <ExternalLink className="w-3 h-3" /></a></> : ' · No entry link (shows "Enter on Discord")')}
                  </p>
                </div>
                <select className={`${input} !w-auto !py-1.5`} value={g.status} disabled={busy} onChange={(e) => setStatus(g, e.target.value as Giveaway['status'])} aria-label={`Status of ${g.item}`}>
                  <option value="upcoming">Coming soon</option>
                  <option value="open">Open now</option>
                  <option value="ended">Ended</option>
                </select>
                {g.status !== 'ended' && (
                  <button type="button" disabled={busy} onClick={() => setWinnerFor(g)} className="btn-secondary rounded-xl !py-2 !px-3 text-sm"><Trophy className="w-4 h-4" /> End & pick winner</button>
                )}
                <button type="button" disabled={busy} onClick={() => { setEditing({ g, isNew: false }); setMsg(''); setErr(''); window.scrollTo({ top: 0, behavior: 'smooth' }); }} className="btn-secondary rounded-xl !py-2 !px-3 text-sm" aria-label={`Edit ${g.item}`}><Pencil className="w-4 h-4" /></button>
                <button type="button" disabled={busy} onClick={() => remove(g)} className="btn-secondary rounded-xl !py-2 !px-3 text-sm hover:!text-red-300" aria-label={`Delete ${g.item}`}><Trash2 className="w-4 h-4" /></button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function GiveawayEditor({ initial, isNew, busy, onCancel, onSave, onError }: {
  initial: Giveaway; isNew: boolean; busy: boolean; onCancel: () => void; onSave: (g: Giveaway) => void; onError: (m: string) => void;
}) {
  const [g, setG] = useState<Giveaway>({ ...initial, entryUrl: initial.entryUrl ?? '' });
  const [imgMode, setImgMode] = useState<'upload' | 'link'>(/^https?:/.test(initial.image) ? 'link' : 'upload');
  const [shrinking, setShrinking] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const up = (patch: Partial<Giveaway>) => setG((x) => ({ ...x, ...patch }));
  const src = giveawayImageSrc(g.image);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setShrinking(true);
    try { up({ image: await shrinkImage(f) }); }
    catch (e) { onError(e instanceof Error ? e.message : 'Could not read that image.'); }
    finally { setShrinking(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  return (
    <div className="glass rounded-2xl p-5">
      <div className="flex items-center justify-between mb-4">
        <p className="text-white font-semibold">{isNew ? 'New giveaway' : `Edit "${initial.item}"`}</p>
        <button type="button" onClick={onCancel} className="text-gray-400 hover:text-white" aria-label="Close"><X className="w-5 h-5" /></button>
      </div>
      <div className="grid lg:grid-cols-[12rem_1fr] gap-5">
        <div>
          <div className="aspect-square rounded-xl bg-white/5 overflow-hidden border border-white/10 flex items-center justify-center">
            {shrinking ? <Loader2 className="w-6 h-6 animate-spin text-orange-300" /> : src ? <img src={src} alt="" className="w-full h-full object-cover" /> : <Gift className="w-8 h-8 text-gray-600" />}
          </div>
          <div className="flex gap-1 mt-2">
            {(['upload', 'link'] as const).map((m) => (
              <button key={m} type="button" onClick={() => setImgMode(m)} aria-pressed={imgMode === m}
                className={`flex-1 text-xs py-1.5 rounded-lg border ${imgMode === m ? 'border-orange-400/60 bg-orange-500/10 text-white' : 'border-white/10 text-gray-400'}`}>
                {m === 'upload' ? 'Upload' : 'Link'}
              </button>
            ))}
          </div>
          {imgMode === 'upload' ? (
            <>
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
              <button type="button" onClick={() => fileRef.current?.click()} className="btn-secondary rounded-xl !py-2 text-sm w-full mt-2"><Upload className="w-4 h-4" /> {src ? 'Change photo' : 'Upload photo'}</button>
            </>
          ) : (
            <input className={`${input} mt-2`} placeholder="https://…/photo.jpg" value={/^data:/.test(g.image) ? '' : g.image} onChange={(e) => up({ image: e.target.value.trim() })} aria-label="Image link" />
          )}
          {src && <button type="button" onClick={() => up({ image: '' })} className="text-xs text-gray-500 hover:text-red-300 mt-2">Remove image</button>}
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className={label} htmlFor="gw-item">Prize</label>
            <input id="gw-item" className={input} value={g.item} onChange={(e) => up({ item: e.target.value })} placeholder="Wireless Gaming Keyboard - Dierya DK63" maxLength={120} />
          </div>
          <div className="sm:col-span-2">
            <label className={label} htmlFor="gw-desc">Description</label>
            <textarea id="gw-desc" className={`${input} min-h-[5rem]`} value={g.description} onChange={(e) => up({ description: e.target.value })} placeholder="What it is, and anything people should know." maxLength={600} />
          </div>
          <div>
            <label className={label} htmlFor="gw-status">Status</label>
            <select id="gw-status" className={input} value={g.status} onChange={(e) => up({ status: e.target.value as Giveaway['status'] })}>
              <option value="upcoming">Coming soon</option>
              <option value="open">Open now (people can enter)</option>
              <option value="ended">Ended</option>
            </select>
          </div>
          <div>
            <label className={label} htmlFor="gw-date">{g.status === 'ended' ? 'Date it ended' : g.status === 'open' ? 'Ends on' : 'Starts on'}</label>
            <input id="gw-date" type="date" className={input} value={g.date} onChange={(e) => up({ date: e.target.value })} />
          </div>
          {g.status === 'open' && (
            <div className="sm:col-span-2">
              <label className={label} htmlFor="gw-entry"><Link2 className="w-3 h-3 inline mr-1" />Entry link (Gleam or similar, optional)</label>
              <input id="gw-entry" className={input} value={g.entryUrl ?? ''} onChange={(e) => up({ entryUrl: e.target.value })} placeholder="https://gleam.io/…  (empty = Enter on Discord button)" />
            </div>
          )}
          {g.status === 'ended' && (
            <div className="sm:col-span-2">
              <label className={label} htmlFor="gw-winner"><Trophy className="w-3 h-3 inline mr-1" />Winner</label>
              <input id="gw-winner" className={input} value={g.winner} onChange={(e) => up({ winner: e.target.value })} placeholder="Their Discord name" maxLength={60} />
            </div>
          )}
          <div className="sm:col-span-2 flex flex-wrap gap-2 pt-1">
            <button type="button" disabled={busy || shrinking} onClick={() => onSave(g)} className="btn-primary rounded-xl !py-2 text-sm">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} {isNew ? 'Add giveaway' : 'Save changes'}
            </button>
            <button type="button" onClick={onCancel} className="btn-secondary rounded-xl !py-2 text-sm">Cancel</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function WinnerPicker({ g, busy, onCancel, onEnd }: { g: Giveaway; busy: boolean; onCancel: () => void; onEnd: (winner: string) => void }) {
  const [winner, setWinner] = useState(g.winner || '');
  const [entrants, setEntrants] = useState('');
  const [rolling, setRolling] = useState(false);
  const names = useMemo(() => [...new Set(entrants.split(/[\n,]/).map((n) => n.trim()).filter(Boolean))], [entrants]);
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current) window.clearInterval(timer.current); }, []);

  // Little shuffle animation, then a fair pick.
  const roll = () => {
    if (names.length === 0) return;
    setRolling(true);
    let ticks = 0;
    timer.current = window.setInterval(() => {
      setWinner(pickRandom(names));
      if (++ticks >= 14) {
        window.clearInterval(timer.current!);
        timer.current = null;
        setWinner(pickRandom(names));
        setRolling(false);
      }
    }, 70);
  };

  return (
    <div className="glass rounded-2xl p-5 border border-orange-500/20">
      <div className="flex items-center justify-between mb-3">
        <p className="text-white font-semibold flex items-center gap-2"><Trophy className="w-4 h-4 text-orange-300" /> End &quot;{g.item}&quot;</p>
        <button type="button" onClick={onCancel} className="text-gray-400 hover:text-white" aria-label="Close"><X className="w-5 h-5" /></button>
      </div>
      <div className="grid md:grid-cols-2 gap-5">
        <div>
          <label className={label} htmlFor="gw-entrants">Entrants (optional): paste names, one per line, to draw at random</label>
          <textarea id="gw-entrants" className={`${input} min-h-[8rem] font-mono text-xs`} value={entrants} onChange={(e) => setEntrants(e.target.value)} placeholder={'nSamity\nSoundLogic\nTinyKay'} />
          <div className="flex items-center gap-3 mt-2">
            <button type="button" disabled={names.length === 0 || rolling} onClick={roll} className="btn-secondary rounded-xl !py-2 text-sm"><Shuffle className="w-4 h-4" /> Draw a winner</button>
            <span className="text-xs text-gray-500">{names.length} {names.length === 1 ? 'name' : 'names'} (duplicates removed)</span>
          </div>
        </div>
        <div>
          <label className={label} htmlFor="gw-win">Winner</label>
          <input id="gw-win" className={`${input} text-lg font-semibold ${rolling ? 'text-orange-300' : ''}`} value={winner} onChange={(e) => setWinner(e.target.value)} placeholder="Type it, or draw from the list" maxLength={60} />
          <p className="text-xs text-gray-500 mt-2">Shown on the giveaway card on /giveaways. Leave it empty to end without naming anyone yet.</p>
          <div className="flex flex-wrap gap-2 mt-4">
            <button type="button" disabled={busy || rolling} onClick={() => onEnd(winner.trim())} className="btn-primary rounded-xl !py-2 text-sm">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowUpRight className="w-4 h-4" />} End giveaway{winner.trim() ? ` · ${winner.trim()} wins` : ''}
            </button>
            <button type="button" onClick={onCancel} className="btn-secondary rounded-xl !py-2 text-sm">Cancel</button>
          </div>
        </div>
      </div>
    </div>
  );
}
