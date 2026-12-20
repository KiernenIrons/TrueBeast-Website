import { useRef, useState } from 'react';
import {
  Plus, Trash2, Pencil, Upload, Loader2, CheckCircle2, AlertTriangle, ExternalLink, X, ArrowUp, ArrowDown, Eye, EyeOff, FlaskConical,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useToolkit, saveToolkit, shrinkLogo, toolId, DEFAULT_CATEGORIES, type RecTool, type ToolkitData, type BuiltOverride } from '@/lib/toolkit';
import { BUILT_TOOLS, builtWithEdits, type BuiltTool } from '@/lib/builtTools';

// ---------------------------------------------------------------------------
// Admin → Tools: the /tools page. Recommended tools are fully editable (add,
// edit, picture, hide, reorder, delete); the tools Kiernen built can be
// renamed, re-described, re-tagged, hidden and reordered. Saves the whole
// thing to Firestore siteSettings/tools (src/lib/toolkit.ts).
// ---------------------------------------------------------------------------

const input = 'w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/40';
const label = 'block text-xs text-gray-400 mb-1.5';
const iconBtn = 'btn-secondary rounded-xl !py-2 !px-2.5 text-sm disabled:opacity-40';

const blank = (): RecTool => ({ id: '', name: '', description: '', url: '', category: 'Utilities', emoji: '🛠️', image: '' });

function move<T>(list: T[], i: number, by: number): T[] {
  const j = i + by;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

export default function ToolsTab() {
  const { user } = useAuth();
  const { data, fromFirestore, ready } = useToolkit();
  const [editing, setEditing] = useState<{ t: RecTool; isNew: boolean } | null>(null);
  const [editingBuilt, setEditingBuilt] = useState<BuiltTool | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const built = builtWithEdits(data);
  const categories = [...new Set([...DEFAULT_CATEGORIES, ...data.recommended.map((t) => t.category).filter(Boolean)])];

  const persist = async (next: ToolkitData, ok: string) => {
    setBusy(true); setErr(''); setMsg('');
    try {
      await saveToolkit(next, user?.email ?? '');
      setMsg(ok);
      return true;
    } catch (e) {
      setErr(e instanceof Error ? (/permission/i.test(e.message) ? "You don't have permission to save tools. Kiernen needs to publish the latest Firestore rules, or give you the Tools permission." : e.message) : 'Could not save.');
      return false;
    } finally { setBusy(false); }
  };

  const setRec = (recommended: RecTool[], ok: string) => persist({ ...data, recommended }, ok);

  const saveOne = async (t: RecTool, isNew: boolean) => {
    const clean: RecTool = { ...t, name: t.name.trim(), description: t.description.trim(), url: t.url.trim(), category: t.category.trim(), emoji: t.emoji.trim(), image: t.image?.trim() || undefined };
    if (!clean.name) { setErr('Give the tool a name.'); return; }
    if (!/^https?:\/\//i.test(clean.url)) { setErr('The link needs to start with https://'); return; }
    if (isNew) {
      let id = toolId(clean.name);
      while (data.recommended.some((x) => x.id === id)) id = `${id}-${Math.random().toString(36).slice(2, 5)}`;
      clean.id = id;
    }
    const next = isNew ? [...data.recommended, clean] : data.recommended.map((x) => (x.id === clean.id ? clean : x));
    if (await setRec(next, isNew ? `"${clean.name}" added. It's on /tools now.` : `"${clean.name}" saved.`)) setEditing(null);
  };

  const remove = (t: RecTool) => {
    if (!window.confirm(`Delete "${t.name}"? It disappears from the Toolkit page.`)) return;
    setRec(data.recommended.filter((x) => x.id !== t.id), `"${t.name}" deleted.`);
  };

  const saveBuilt = async (id: string, o: BuiltOverride) => {
    const coded = BUILT_TOOLS.find((t) => t.id === id)!;
    // Only keep what differs from the code, so later code changes still show.
    const clean: BuiltOverride = {};
    if (o.name?.trim() && o.name.trim() !== coded.name) clean.name = o.name.trim();
    if (o.description?.trim() && o.description.trim() !== coded.description) clean.description = o.description.trim();
    if (o.tag?.trim() && o.tag.trim() !== coded.tag) clean.tag = o.tag.trim();
    if ((o.beta ?? false) !== (coded.beta ?? false)) clean.beta = o.beta;
    if (o.hidden) clean.hidden = true;
    const builtEdits = { ...data.built };
    if (Object.keys(clean).length) builtEdits[id] = clean; else delete builtEdits[id];
    return persist({ ...data, built: builtEdits }, `"${clean.name ?? coded.name}" saved.`);
  };

  const moveBuilt = (i: number, by: number) =>
    persist({ ...data, builtOrder: move(built.map((t) => t.id), i, by) }, 'Order saved.');

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <p className="text-sm text-gray-400">
          Everything here shows on <a href="/tools" target="_blank" rel="noopener noreferrer" className="text-orange-300 hover:text-orange-200">truebeast.io/tools</a> straight away.
        </p>
        {ready && !fromFirestore && (
          <p className="text-xs text-gray-400 glass rounded-xl px-4 py-3">
            This is the list from the site&apos;s code. The first change you save moves it into the admin panel, and from then on this is what the site shows.
          </p>
        )}
        {msg && <p className="text-sm text-gray-300 flex gap-2"><CheckCircle2 className="w-4 h-4 text-orange-300 mt-0.5 shrink-0" />{msg}</p>}
        {err && <p className="text-sm text-red-300 flex gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />{err}</p>}
      </div>

      {/* Recommended */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[14rem]">
            <h2 className="font-display text-2xl text-white">Recommended by Kiernen</h2>
            <p className="text-sm text-gray-400">Other people&apos;s tools you recommend. They open in a new tab.</p>
          </div>
          <button type="button" onClick={() => { setEditing({ t: blank(), isNew: true }); setMsg(''); setErr(''); }} className="btn-primary rounded-xl !py-2 text-sm">
            <Plus className="w-4 h-4" /> Add tool
          </button>
        </div>

        {editing && (
          <RecEditor key={editing.t.id || 'new'} initial={editing.t} isNew={editing.isNew} busy={busy} categories={categories}
            onCancel={() => setEditing(null)} onSave={(t) => saveOne(t, editing.isNew)} onError={setErr} />
        )}

        {!ready && data.recommended.length === 0 ? (
          <p className="text-sm text-gray-400 flex gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</p>
        ) : data.recommended.length === 0 ? (
          <div className="glass rounded-2xl p-8 text-center text-sm text-gray-400">No recommended tools yet. Press Add tool.</div>
        ) : (
          <div className="flex flex-col gap-2">
            {data.recommended.map((t, i) => (
              <div key={t.id} className={`glass rounded-2xl p-3 sm:p-4 flex flex-wrap items-center gap-3 ${t.hidden ? 'opacity-60' : ''}`}>
                <div className="w-12 h-12 rounded-xl bg-white/5 flex items-center justify-center shrink-0 overflow-hidden">
                  {t.image ? <img src={t.image} alt="" className="w-full h-full object-contain" /> : <span className="text-2xl">{t.emoji}</span>}
                </div>
                <div className="flex-1 min-w-[12rem]">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-white font-semibold">{t.name}</p>
                    {t.category && <span className="text-[10px] font-bold tracking-wider px-2 py-0.5 rounded-full bg-orange-500/10 text-orange-300 uppercase">{t.category}</span>}
                    {t.hidden && <span className="text-[11px] text-gray-400">Hidden</span>}
                  </div>
                  <p className="text-sm text-gray-400 line-clamp-1">{t.description}</p>
                  <a href={t.url} target="_blank" rel="noopener noreferrer" className="text-xs text-orange-300 hover:text-orange-200 inline-flex items-center gap-1 break-all">{t.url} <ExternalLink className="w-3 h-3 shrink-0" /></a>
                </div>
                <div className="flex gap-1.5">
                  <button type="button" disabled={busy || i === 0} onClick={() => setRec(move(data.recommended, i, -1), 'Order saved.')} className={iconBtn} aria-label={`Move ${t.name} up`}><ArrowUp className="w-4 h-4" /></button>
                  <button type="button" disabled={busy || i === data.recommended.length - 1} onClick={() => setRec(move(data.recommended, i, 1), 'Order saved.')} className={iconBtn} aria-label={`Move ${t.name} down`}><ArrowDown className="w-4 h-4" /></button>
                  <button type="button" disabled={busy} onClick={() => setRec(data.recommended.map((x) => (x.id === t.id ? { ...x, hidden: !x.hidden } : x)), t.hidden ? `"${t.name}" is showing again.` : `"${t.name}" is hidden.`)} className={iconBtn} aria-label={t.hidden ? `Show ${t.name}` : `Hide ${t.name}`} title={t.hidden ? 'Show on the site' : 'Hide from the site'}>
                    {t.hidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                  <button type="button" disabled={busy} onClick={() => { setEditing({ t, isNew: false }); setMsg(''); setErr(''); }} className={iconBtn} aria-label={`Edit ${t.name}`}><Pencil className="w-4 h-4" /></button>
                  <button type="button" disabled={busy} onClick={() => remove(t)} className={`${iconBtn} hover:!text-red-300`} aria-label={`Delete ${t.name}`}><Trash2 className="w-4 h-4" /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Built */}
      <section className="flex flex-col gap-3">
        <div>
          <h2 className="font-display text-2xl text-white">Built by Kiernen</h2>
          <p className="text-sm text-gray-400">Your own tools. You can change the wording, the tag and the Beta badge, hide them or reorder them; the icon and link stay as they are.</p>
        </div>
        <div className="flex flex-col gap-2">
          {built.map((t, i) => {
            const Icon = t.icon;
            return editingBuilt?.id === t.id ? (
              <BuiltEditor key={t.id} tool={t} busy={busy} onCancel={() => setEditingBuilt(null)}
                onSave={async (o) => { if (await saveBuilt(t.id, o)) setEditingBuilt(null); }} />
            ) : (
              <div key={t.id} className={`glass rounded-2xl p-3 sm:p-4 flex flex-wrap items-center gap-3 ${t.hidden ? 'opacity-60' : ''}`}>
                <div className={`w-12 h-12 rounded-xl ${t.bg} border ${t.border} flex items-center justify-center shrink-0`}><Icon size={20} className={t.color} /></div>
                <div className="flex-1 min-w-[12rem]">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-white font-semibold">{t.name}</p>
                    <span className="text-[10px] font-bold tracking-wider px-2 py-0.5 rounded-full bg-white/5 text-gray-300 uppercase">{t.tag}</span>
                    {t.beta && <span className="inline-flex items-center gap-1 text-[10px] font-bold tracking-wider px-2 py-0.5 rounded-full bg-yellow-500/10 text-yellow-400 uppercase"><FlaskConical size={10} /> Beta</span>}
                    {t.hidden && <span className="text-[11px] text-gray-400">Hidden</span>}
                  </div>
                  <p className="text-sm text-gray-400 line-clamp-1">{t.description}</p>
                  <a href={t.to} target="_blank" rel="noopener noreferrer" className="text-xs text-orange-300 hover:text-orange-200">truebeast.io{t.to}</a>
                </div>
                <div className="flex gap-1.5">
                  <button type="button" disabled={busy || i === 0} onClick={() => moveBuilt(i, -1)} className={iconBtn} aria-label={`Move ${t.name} up`}><ArrowUp className="w-4 h-4" /></button>
                  <button type="button" disabled={busy || i === built.length - 1} onClick={() => moveBuilt(i, 1)} className={iconBtn} aria-label={`Move ${t.name} down`}><ArrowDown className="w-4 h-4" /></button>
                  <button type="button" disabled={busy} onClick={() => saveBuilt(t.id, { ...data.built[t.id], hidden: !t.hidden })} className={iconBtn} aria-label={t.hidden ? `Show ${t.name}` : `Hide ${t.name}`} title={t.hidden ? 'Show on the site' : 'Hide from the site'}>
                    {t.hidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                  <button type="button" disabled={busy} onClick={() => { setEditingBuilt(t); setMsg(''); setErr(''); }} className={iconBtn} aria-label={`Edit ${t.name}`}><Pencil className="w-4 h-4" /></button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------

function RecEditor({ initial, isNew, busy, categories, onCancel, onSave, onError }: {
  initial: RecTool; isNew: boolean; busy: boolean; categories: string[]; onCancel: () => void; onSave: (t: RecTool) => void; onError: (m: string) => void;
}) {
  const [t, setT] = useState<RecTool>({ ...initial, image: initial.image ?? '' });
  const [imgMode, setImgMode] = useState<'upload' | 'link'>(/^https?:/.test(initial.image ?? '') ? 'link' : 'upload');
  const [shrinking, setShrinking] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const up = (patch: Partial<RecTool>) => setT((x) => ({ ...x, ...patch }));

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setShrinking(true);
    try { up({ image: await shrinkLogo(f) }); }
    catch (e) { onError(e instanceof Error ? e.message : 'Could not read that image.'); }
    finally { setShrinking(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  return (
    <div className="glass rounded-2xl p-5 border border-orange-500/20">
      <div className="flex items-center justify-between mb-4">
        <p className="text-white font-semibold">{isNew ? 'New recommended tool' : `Edit "${initial.name}"`}</p>
        <button type="button" onClick={onCancel} className="text-gray-400 hover:text-white" aria-label="Close"><X className="w-5 h-5" /></button>
      </div>
      <div className="grid lg:grid-cols-[10rem_1fr] gap-5">
        <div>
          <p className={label}>Picture (logo)</p>
          <div className="aspect-square rounded-xl bg-white/5 border border-white/10 flex items-center justify-center overflow-hidden">
            {shrinking ? <Loader2 className="w-6 h-6 animate-spin text-orange-300" /> : t.image ? <img src={t.image} alt="" className="w-full h-full object-contain p-2" /> : <span className="text-5xl">{t.emoji || '🛠️'}</span>}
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
              <button type="button" onClick={() => fileRef.current?.click()} className="btn-secondary rounded-xl !py-2 text-sm w-full mt-2"><Upload className="w-4 h-4" /> {t.image ? 'Change' : 'Upload'}</button>
            </>
          ) : (
            <input className={`${input} mt-2`} placeholder="https://…/logo.png" value={/^data:/.test(t.image ?? '') ? '' : t.image} onChange={(e) => up({ image: e.target.value.trim() })} aria-label="Picture link" />
          )}
          {t.image && <button type="button" onClick={() => up({ image: '' })} className="text-xs text-gray-500 hover:text-red-300 mt-2">Remove picture (use the emoji)</button>}
        </div>

        <div className="grid sm:grid-cols-[1fr_6rem] gap-4">
          <div>
            <label className={label} htmlFor="tl-name">Title</label>
            <input id="tl-name" className={input} value={t.name} onChange={(e) => up({ name: e.target.value })} placeholder="OBS Studio" maxLength={60} />
          </div>
          <div>
            <label className={label} htmlFor="tl-emoji">Emoji</label>
            <input id="tl-emoji" className={`${input} text-center text-lg`} value={t.emoji} onChange={(e) => up({ emoji: e.target.value })} maxLength={8} />
          </div>
          <div className="sm:col-span-2">
            <label className={label} htmlFor="tl-desc">Description</label>
            <textarea id="tl-desc" className={`${input} min-h-[4.5rem]`} value={t.description} onChange={(e) => up({ description: e.target.value })} placeholder="What it does and why you recommend it." maxLength={240} />
          </div>
          <div className="sm:col-span-2">
            <label className={label} htmlFor="tl-url">Link</label>
            <input id="tl-url" className={input} value={t.url} onChange={(e) => up({ url: e.target.value })} placeholder="https://obsproject.com" />
          </div>
          <div className="sm:col-span-2">
            <label className={label} htmlFor="tl-cat">Category (pick one or type a new one)</label>
            <input id="tl-cat" list="tl-cats" className={input} value={t.category} onChange={(e) => up({ category: e.target.value })} maxLength={30} />
            <datalist id="tl-cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>
          </div>
          <label className="sm:col-span-2 flex items-center gap-2 text-sm text-gray-300">
            <input type="checkbox" checked={!!t.hidden} onChange={(e) => up({ hidden: e.target.checked })} className="accent-orange-500" /> Hidden (keep it here, but don&apos;t show it on the site)
          </label>
          <div className="sm:col-span-2 flex flex-wrap gap-2 pt-1">
            <button type="button" disabled={busy || shrinking} onClick={() => onSave(t)} className="btn-primary rounded-xl !py-2 text-sm">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} {isNew ? 'Add tool' : 'Save changes'}
            </button>
            <button type="button" onClick={onCancel} className="btn-secondary rounded-xl !py-2 text-sm">Cancel</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function BuiltEditor({ tool, busy, onCancel, onSave }: { tool: BuiltTool; busy: boolean; onCancel: () => void; onSave: (o: BuiltOverride) => void }) {
  const coded = BUILT_TOOLS.find((t) => t.id === tool.id)!;
  const [o, setO] = useState<BuiltOverride>({ name: tool.name, description: tool.description, tag: tool.tag, beta: !!tool.beta, hidden: tool.hidden });
  const up = (patch: Partial<BuiltOverride>) => setO((x) => ({ ...x, ...patch }));
  const Icon = tool.icon;
  return (
    <div className="glass rounded-2xl p-5 border border-orange-500/20">
      <div className="flex items-center justify-between mb-4">
        <p className="text-white font-semibold flex items-center gap-2"><Icon size={18} className={tool.color} /> Edit &quot;{coded.name}&quot;</p>
        <button type="button" onClick={onCancel} className="text-gray-400 hover:text-white" aria-label="Close"><X className="w-5 h-5" /></button>
      </div>
      <div className="grid sm:grid-cols-[1fr_12rem] gap-4">
        <div>
          <label className={label} htmlFor="bt-name">Title</label>
          <input id="bt-name" className={input} value={o.name} onChange={(e) => up({ name: e.target.value })} placeholder={coded.name} maxLength={60} />
        </div>
        <div>
          <label className={label} htmlFor="bt-tag">Tag</label>
          <input id="bt-tag" className={input} value={o.tag} onChange={(e) => up({ tag: e.target.value })} placeholder={coded.tag} maxLength={24} />
        </div>
        <div className="sm:col-span-2">
          <label className={label} htmlFor="bt-desc">Description</label>
          <textarea id="bt-desc" className={`${input} min-h-[4.5rem]`} value={o.description} onChange={(e) => up({ description: e.target.value })} placeholder={coded.description} maxLength={240} />
        </div>
        <div className="sm:col-span-2 flex flex-wrap gap-x-6 gap-y-2 text-sm text-gray-300">
          <label className="flex items-center gap-2"><input type="checkbox" checked={!!o.beta} onChange={(e) => up({ beta: e.target.checked })} className="accent-orange-500" /> Show the Beta badge</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={!!o.hidden} onChange={(e) => up({ hidden: e.target.checked })} className="accent-orange-500" /> Hidden from the Toolkit page</label>
        </div>
        <p className="sm:col-span-2 text-xs text-gray-500">Leave a box empty to go back to the original wording. Hiding only removes it from the Toolkit page; the tool itself still works at truebeast.io{tool.to}.</p>
        <div className="sm:col-span-2 flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => onSave(o)} className="btn-primary rounded-xl !py-2 text-sm">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Save changes
          </button>
          <button type="button" onClick={onCancel} className="btn-secondary rounded-xl !py-2 text-sm">Cancel</button>
        </div>
      </div>
    </div>
  );
}
