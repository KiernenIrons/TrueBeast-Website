import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Image as ImageIcon, Volume2, LayoutGrid, Plus, Trash2, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Eye, EyeOff, Upload,
  Loader2, Save, RotateCcw, ExternalLink, Star, Pencil, RefreshCw, Users, AlertTriangle, Check, X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { api, apiUrl } from '@/puzzle/api';
import {
  useGallery, setGalleryCache, toPic, HOLIDAYS, type GalleryData, type ThemeData, type PicData, type ThemeGroup, type Credit,
} from '@/puzzle/themes';
import { DEFAULT_SOUNDS, toSoundSet, setSharedSounds, isSample, loadSfx, bakeSample, type SoundSet, type SfxFile } from '@/puzzle/sound';
import { PUZZLE_API } from '@/puzzle/api';
import { SoundEditor } from '@/pages/games/puzzles/SoundPicker';
import { CursorSwatch } from '@/pages/games/puzzles/ui';
import { cursorImage, onCursorsChange, setCursorList, type ImageCursor, type XmasWindow } from '@/puzzle/cursors';
import { readCursorFile, toStrip } from '@/puzzle/cursorFile';
import { MousePointer2, Inbox, Link as LinkIcon } from 'lucide-react';

// ---------------------------------------------------------------------------
// Admin → Puzzles (super admin only; the puzzle server checks it too):
//   Pictures: the themes on the create page and their pictures (upload, credit, order, hide, delete).
//   Sounds:   the sound for each puzzle action, the same for every player (built-in or part of an uploaded file).
//   Cursors:  the uploaded cursors players pick from (free / costs a pick / Christmas), with size and tip.
//   Submitted: pictures players uploaded or linked to make a puzzle, waiting for Kiernen to add them to a theme or remove them.
//   Rooms:    every puzzle on the server, with a delete button.
// Server side: handleAdminHttp in discord-bot/puzzles.js (gallery.json, gallery/, sounds.json).
// ---------------------------------------------------------------------------

const input = 'w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/40';
const label = 'block text-xs text-gray-400 mb-1.5';
const iconBtn = 'h-8 w-8 inline-flex items-center justify-center rounded-lg bg-white/5 hover:bg-white/15 text-gray-300 hover:text-white transition-colors disabled:opacity-30 disabled:pointer-events-none';
const GROUPS: [ThemeGroup, string][] = [['seasonal', 'Holidays'], ['fun', 'Fun & art'], ['photos', 'Photos']];
const CREDIT_KEY = 'tb-admin-puzzle-credit';

type Section = 'pictures' | 'submitted' | 'sounds' | 'cursors' | 'rooms';

export default function PuzzlesTab() {
  const [section, setSection] = useState<Section>('pictures');
  const pill = (id: Section, icon: React.ReactNode, text: string) => (
    <button type="button" onClick={() => setSection(id)}
      className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${section === id ? 'bg-orange-500 text-[#1a0c08]' : 'bg-white/5 text-gray-300 hover:bg-white/10'}`}>{icon}{text}</button>
  );
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        {pill('pictures', <ImageIcon size={16} />, 'Pictures')}
        {pill('submitted', <Inbox size={16} />, 'Submitted')}
        {pill('sounds', <Volume2 size={16} />, 'Sounds')}
        {pill('cursors', <MousePointer2 size={16} />, 'Cursors')}
        {pill('rooms', <LayoutGrid size={16} />, 'Rooms')}
      </div>
      {section === 'pictures' && <PicturesSection />}
      {section === 'submitted' && <SubmittedSection />}
      {section === 'sounds' && <SoundsSection />}
      {section === 'cursors' && <CursorsSection />}
      {section === 'rooms' && <RoomsSection />}
    </div>
  );
}

function useToken() {
  const { user } = useAuth();
  return async () => { const t = await user?.getIdToken(); if (!t) throw new Error('Sign in again.'); return t; };
}

function Status({ msg, err }: { msg: string; err: string }) {
  if (err) return <div className="flex items-center gap-2 rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-sm text-rose-200"><AlertTriangle size={15} /> {err}</div>;
  if (msg) return <div className="flex items-center gap-2 rounded-xl bg-orange-500/10 border border-orange-500/30 px-3 py-2 text-sm text-orange-200"><Check size={15} /> {msg}</div>;
  return null;
}

// ── Pictures ────────────────────────────────────────────────────────────────

const loadImg = (src: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Couldn\'t read that file.')); i.src = src; });
const readDataUrl = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(b); });

/** Shrinks a picture to at most 2400px (GIFs are kept as they are so they keep moving) and makes a 360x240 thumb. */
async function prepareUpload(f: File) {
  const url = URL.createObjectURL(f);
  try {
    const im = await loadImg(url);
    const w0 = im.naturalWidth, h0 = im.naturalHeight;
    if (w0 < 300 || h0 < 300) throw new Error(`${f.name} is too small (at least 300 pixels each way).`);
    const tc = document.createElement('canvas'); tc.width = 360; tc.height = 240;
    const tk = Math.max(360 / w0, 240 / h0);
    tc.getContext('2d')!.drawImage(im, (360 - w0 * tk) / 2, (240 - h0 * tk) / 2, w0 * tk, h0 * tk);
    const thumb = tc.toDataURL('image/jpeg', 0.8);
    if (f.type === 'image/gif') {
      if (f.size > 12 * 1024 * 1024) throw new Error(`${f.name} is over 12 MB. GIFs are kept as they are, so they need to be smaller.`);
      return { data: await readDataUrl(f), thumb, w: w0, h: h0 };
    }
    const k = Math.min(1, 2400 / Math.max(w0, h0));
    const cv = document.createElement('canvas'); cv.width = Math.round(w0 * k); cv.height = Math.round(h0 * k);
    const x = cv.getContext('2d')!; x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, cv.width, cv.height);
    let q = 0.88, data = cv.toDataURL('image/jpeg', q);
    while (data.length > 7_500_000 && q > 0.5) { q -= 0.1; data = cv.toDataURL('image/jpeg', q); }
    return { data, thumb, w: cv.width, h: cv.height };
  } finally { URL.revokeObjectURL(url); }
}

function newKey(themes: ThemeData[], text: string) {
  const base = text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'theme';
  let k = base, n = 2;
  while (themes.some(t => t.key === k)) k = `${base}-${n++}`;
  return k;
}

function PicturesSection() {
  const token = useToken();
  const { gallery, saved, ready } = useGallery();
  const [draft, setDraft] = useState<GalleryData | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [upload, setUpload] = useState<{ done: number; total: number } | null>(null);
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const [editPic, setEditPic] = useState<string | null>(null);
  const [credit, setCredit] = useState<Credit>(() => { try { return JSON.parse(localStorage.getItem(CREDIT_KEY) || '') as Credit; } catch { return { name: '', url: null }; } });
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (ready && !draft) setDraft(structuredClone(gallery)); }, [ready, gallery, draft]);
  useEffect(() => { localStorage.setItem(CREDIT_KEY, JSON.stringify(credit)); }, [credit]);
  const dirty = useMemo(() => !!draft && JSON.stringify(draft.themes) !== JSON.stringify(gallery.themes), [draft, gallery]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (!draft) return <div className="glass rounded-2xl p-8 flex items-center justify-center gap-2 text-gray-400"><Loader2 className="animate-spin" size={18} /> Loading the gallery…</div>;
  const themes = draft.themes;
  const theme = themes.find(t => t.key === sel) || null;

  const setThemes = (f: (t: ThemeData[]) => ThemeData[]) => { setDraft(d => d && ({ ...d, themes: f(d.themes) })); setMsg(''); };
  const updTheme = (key: string, patch: Partial<ThemeData>) => setThemes(ts => ts.map(t => t.key === key ? { ...t, ...patch } : t));
  const moveTheme = (key: string, dir: -1 | 1) => setThemes(ts => {
    // move within its own section, past the neighbouring theme of the same section
    const i = ts.findIndex(t => t.key === key), g = ts[i].group;
    let j = i + dir; while (j >= 0 && j < ts.length && ts[j].group !== g) j += dir;
    if (j < 0 || j >= ts.length) return ts;
    const a = ts.slice(); [a[i], a[j]] = [a[j], a[i]]; return a;
  });
  const addTheme = (group: ThemeGroup) => {
    const key = newKey(themes, 'new theme');
    setThemes(ts => [...ts, { key, label: 'New theme', emoji: '🧩', blurb: '', group, accent: '#fb7c37', holiday: group === 'seasonal' ? '12-25' : null, pics: [] }]);
    setSel(key);
  };
  const updPics = (f: (p: PicData[]) => PicData[]) => theme && updTheme(theme.key, { pics: f(theme.pics) });

  const save = async () => {
    setBusy(true); setErr(''); setMsg('');
    try {
      const r = await api<{ gallery: GalleryData }>('/api/puzzle-gallery', { method: 'PUT', body: { gallery: draft }, token: await token() });
      setGalleryCache(r.gallery); setDraft(structuredClone(r.gallery));
      setMsg('Saved. The create page shows the new gallery now.');
    } catch (e) { setErr(e instanceof Error ? e.message : 'Couldn\'t save.'); }
    setBusy(false);
  };

  const onFiles = async (files: FileList | File[] | null) => {
    if (!theme || !files?.length) return;
    const list = [...files].filter(f => f.type.startsWith('image/'));
    const key = theme.key;
    setErr(''); setMsg(''); setUpload({ done: 0, total: list.length });
    const problems: string[] = [];
    for (const f of list) {
      try {
        const p = await prepareUpload(f);
        const r = await api<{ id: string; gif: boolean }>('/api/puzzle-gallery/upload', { body: { data: p.data, thumb: p.thumb }, token: await token() });
        const pic: PicData = { id: r.id, kind: 'up', w: p.w, h: p.h, credit: credit.name.trim() ? { name: credit.name.trim(), url: credit.url?.trim() || null } : null, ...(r.gif ? { gif: true } : {}) };
        setThemes(ts => ts.map(t => t.key === key ? { ...t, pics: [...t.pics, pic] } : t));
      } catch (e) { problems.push(e instanceof Error ? e.message : f.name); }
      setUpload(u => u && { ...u, done: u.done + 1 });
    }
    setUpload(null);
    if (problems.length) setErr(problems.join(' '));
    else setMsg(`Uploaded ${list.length} picture${list.length === 1 ? '' : 's'}. Press Save to put them live.`);
  };

  return (
    <div className="space-y-4">
      <div className="glass rounded-2xl p-4 flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[240px]">
          <div className="font-semibold text-white">Gallery for the create page</div>
          <div className="text-xs text-gray-400">
            {saved ? 'Changes only go live when you press Save.' : 'These are the built-in defaults. Save once to start using your own setup.'}
            {' '}Themes with no pictures, and hidden ones, don't show to players.
          </div>
        </div>
        {dirty && <span className="text-xs font-semibold text-orange-300">Unsaved changes</span>}
        <button type="button" disabled={!dirty || busy} onClick={() => setDraft(structuredClone(gallery))} className="btn-secondary rounded-xl !py-2 text-sm disabled:opacity-40"><RotateCcw size={15} /> Discard</button>
        <button type="button" disabled={(!dirty && saved) || busy || !!upload} onClick={save} className="btn-primary rounded-xl !py-2 text-sm disabled:opacity-40">{busy ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} Save</button>
      </div>
      <Status msg={msg} err={err} />

      <div className="grid lg:grid-cols-[300px_1fr] gap-4 items-start">
        {/* Theme list */}
        <div className="glass rounded-2xl p-3 space-y-4">
          {GROUPS.map(([g, name]) => (
            <div key={g}>
              <div className="flex items-center justify-between px-1 mb-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">{name}</span>
                <button type="button" onClick={() => addTheme(g)} className="text-xs text-orange-300 hover:text-orange-200 inline-flex items-center gap-1"><Plus size={13} /> Add</button>
              </div>
              <div className="space-y-1">
                {themes.filter(t => t.group === g).map(t => (
                  <div key={t.key} className={`group flex items-center gap-2 rounded-xl px-2 py-1.5 cursor-pointer transition-colors ${sel === t.key ? 'bg-white/10 ring-1 ring-orange-500/50' : 'hover:bg-white/5'}`} onClick={() => setSel(t.key)}>
                    <span className="h-8 w-8 shrink-0 rounded-lg flex items-center justify-center text-lg" style={{ background: t.accent + '33' }}>{t.emoji}</span>
                    <span className="flex-1 min-w-0">
                      <span className={`block text-sm font-semibold truncate ${t.hidden ? 'text-gray-500 line-through' : 'text-white'}`}>{t.label}</span>
                      <span className="block text-[11px] text-gray-500">{t.pics.length ? `${t.pics.length} pictures` : 'No pictures yet'}</span>
                    </span>
                    <span className="flex opacity-0 group-hover:opacity-100 transition-opacity">
                      <button type="button" className={iconBtn + ' !h-6 !w-6'} title="Move up" onClick={e => { e.stopPropagation(); moveTheme(t.key, -1); }}><ArrowUp size={12} /></button>
                      <button type="button" className={iconBtn + ' !h-6 !w-6 ml-0.5'} title="Move down" onClick={e => { e.stopPropagation(); moveTheme(t.key, 1); }}><ArrowDown size={12} /></button>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Theme editor */}
        {!theme ? (
          <div className="glass rounded-2xl p-10 text-center text-gray-400">Pick a theme on the left to edit it and add pictures.</div>
        ) : (
          <div className="space-y-4">
            <div className="glass rounded-2xl p-4 grid sm:grid-cols-2 gap-3">
              <div className="grid grid-cols-[70px_1fr_60px] gap-2 sm:col-span-2">
                <div><label className={label}>Emoji</label><input className={input + ' text-center text-lg !py-1.5'} value={theme.emoji} maxLength={8} onChange={e => updTheme(theme.key, { emoji: e.target.value })} /></div>
                <div><label className={label}>Name</label><input className={input} value={theme.label} maxLength={40} onChange={e => updTheme(theme.key, { label: e.target.value })} /></div>
                <div><label className={label}>Colour</label><input type="color" className="h-[38px] w-full rounded-xl bg-white/5 border border-white/10 cursor-pointer" value={theme.accent} onChange={e => updTheme(theme.key, { accent: e.target.value })} /></div>
              </div>
              <div className="sm:col-span-2"><label className={label}>Line under the name</label><input className={input} value={theme.blurb} maxLength={160} placeholder="Snow, lights and Christmas cheer." onChange={e => updTheme(theme.key, { blurb: e.target.value })} /></div>
              <div>
                <label className={label}>Section</label>
                <select className={input} value={theme.group} onChange={e => { const g = e.target.value as ThemeGroup; updTheme(theme.key, { group: g, holiday: g === 'seasonal' ? theme.holiday || '12-25' : null }); }}>
                  {GROUPS.map(([g, n]) => <option key={g} value={g} className="bg-[#1b1019]">{n}</option>)}
                </select>
              </div>
              {theme.group === 'seasonal' ? (
                <div>
                  <label className={label}>Holiday date (featured when it's 45 days away or less)</label>
                  <div className="flex gap-2">
                    <select className={input} value={HOLIDAYS.some(h => h.key === theme.holiday) ? theme.holiday! : 'custom'}
                      onChange={e => updTheme(theme.key, { holiday: e.target.value === 'custom' ? '12-25' : e.target.value })}>
                      {HOLIDAYS.map(h => <option key={h.key} value={h.key} className="bg-[#1b1019]">{h.label} ({h.when})</option>)}
                      <option value="custom" className="bg-[#1b1019]">Another date…</option>
                    </select>
                    {!HOLIDAYS.some(h => h.key === theme.holiday) && (
                      <input type="date" className={input + ' !w-44'} value={`2026-${theme.holiday || '12-25'}`} onChange={e => e.target.value && updTheme(theme.key, { holiday: e.target.value.slice(5) })} />
                    )}
                  </div>
                </div>
              ) : <div />}
              <div className="sm:col-span-2 flex flex-wrap items-center gap-2 pt-1">
                <button type="button" onClick={() => updTheme(theme.key, { hidden: !theme.hidden })} className="btn-secondary rounded-xl !py-1.5 text-sm">{theme.hidden ? <><Eye size={15} /> Show to players</> : <><EyeOff size={15} /> Hide from players</>}</button>
                <span className="flex-1" />
                <button type="button" onClick={() => { if (confirm(`Delete the "${theme.label}" theme and its ${theme.pics.length} pictures?`)) { setThemes(ts => ts.filter(t => t.key !== theme.key)); setSel(null); } }}
                  className="rounded-xl px-3 py-1.5 text-sm font-semibold text-rose-300 hover:bg-rose-500/15 inline-flex items-center gap-1.5"><Trash2 size={15} /> Delete theme</button>
              </div>
            </div>

            {/* Upload */}
            <div className="glass rounded-2xl p-4"
              onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); onFiles(e.dataTransfer.files); }}>
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[200px]">
                  <label className={label}>Credit new uploads to (optional, e.g. the site or artist)</label>
                  <div className="flex gap-2">
                    <input className={input} placeholder="Name, e.g. Magnific" value={credit.name} maxLength={80} onChange={e => setCredit(c => ({ ...c, name: e.target.value }))} />
                    <input className={input} placeholder="Link (optional)" value={credit.url || ''} onChange={e => setCredit(c => ({ ...c, url: e.target.value || null }))} />
                  </div>
                </div>
                <button type="button" disabled={!!upload} onClick={() => fileRef.current?.click()} className="btn-primary rounded-xl !py-2 text-sm">
                  {upload ? <><Loader2 size={15} className="animate-spin" /> Uploading {upload.done}/{upload.total}</> : <><Upload size={15} /> Upload pictures</>}
                </button>
                <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={e => { onFiles(e.target.files); e.target.value = ''; }} />
              </div>
              <p className="text-[11px] text-gray-500 mt-2">Drop pictures anywhere on this box, or pick several at once. JPG, PNG, WebP or GIF (GIFs keep moving in the puzzle, up to 12 MB). Big pictures are shrunk to 2400 pixels. Only upload pictures you're allowed to use; free stock sites usually need the credit filled in.</p>
            </div>

            {/* Pictures */}
            {theme.pics.length === 0 ? (
              <div className="glass rounded-2xl p-8 text-center text-gray-400 text-sm">No pictures in this theme yet. Upload some above.</div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5">
                {theme.pics.map((pd, i) => {
                  const p = toPic(pd);
                  const editing = editPic === p.key;
                  return (
                    <div key={p.key} className="glass rounded-xl overflow-hidden">
                      <div className="relative aspect-[3/2] bg-black/30 group">
                        <img src={p.thumb} alt="" loading="lazy" className="w-full h-full object-cover" />
                        {i === 0 && <span className="absolute top-1.5 left-1.5 rounded-md bg-orange-500 px-1.5 py-0.5 text-[10px] font-bold text-[#1a0c08]">Cover</span>}
                        {p.gif && <span className="absolute top-1.5 right-1.5 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-bold text-white">GIF</span>}
                        <div className="absolute inset-x-0 bottom-0 flex justify-center gap-1 p-1.5 bg-gradient-to-t from-black/80 to-transparent opacity-0 group-hover:opacity-100 transition-opacity">
                          <button type="button" className={iconBtn + ' !h-7 !w-7'} title="Move left" disabled={i === 0} onClick={() => updPics(ps => { const a = ps.slice(); [a[i - 1], a[i]] = [a[i], a[i - 1]]; return a; })}><ArrowLeft size={13} /></button>
                          <button type="button" className={iconBtn + ' !h-7 !w-7'} title="Make it the cover" disabled={i === 0} onClick={() => updPics(ps => [ps[i], ...ps.filter((_, j) => j !== i)])}><Star size={13} /></button>
                          <button type="button" className={iconBtn + ' !h-7 !w-7'} title="Credit and theme" onClick={() => setEditPic(editing ? null : p.key)}><Pencil size={13} /></button>
                          <button type="button" className={iconBtn + ' !h-7 !w-7 hover:!bg-rose-500/40'} title="Remove" onClick={() => updPics(ps => ps.filter((_, j) => j !== i))}><Trash2 size={13} /></button>
                          <button type="button" className={iconBtn + ' !h-7 !w-7'} title="Move right" disabled={i === theme.pics.length - 1} onClick={() => updPics(ps => { const a = ps.slice(); [a[i + 1], a[i]] = [a[i], a[i + 1]]; return a; })}><ArrowRight size={13} /></button>
                        </div>
                      </div>
                      {editing ? (
                        <div className="p-2 space-y-1.5">
                          <input className={input + ' !py-1.5 !text-xs'} placeholder="Credit name" value={pd.credit?.name || ''} onChange={e => updPics(ps => ps.map((q, j) => j === i ? { ...q, credit: e.target.value ? { name: e.target.value, url: q.credit?.url || null } : null } : q))} />
                          <input className={input + ' !py-1.5 !text-xs'} placeholder="Credit link" value={pd.credit?.url || ''} disabled={!pd.credit} onChange={e => updPics(ps => ps.map((q, j) => j === i && q.credit ? { ...q, credit: { ...q.credit, url: e.target.value || null } } : q))} />
                          <select className={input + ' !py-1.5 !text-xs'} value={theme.key} onChange={e => {
                            const to = e.target.value; if (to === theme.key) return;
                            setThemes(ts => ts.map(t => t.key === theme.key ? { ...t, pics: t.pics.filter((_, j) => j !== i) } : t.key === to ? { ...t, pics: [...t.pics, pd] } : t));
                            setEditPic(null);
                          }}>
                            {themes.map(t => <option key={t.key} value={t.key} className="bg-[#1b1019]">{t.key === theme.key ? 'Move to another theme…' : `${t.emoji} ${t.label}`}</option>)}
                          </select>
                          <button type="button" onClick={() => setEditPic(null)} className="text-xs text-gray-400 hover:text-white inline-flex items-center gap-1"><X size={12} /> Done</button>
                        </div>
                      ) : (
                        <div className="px-2 py-1.5 text-[11px] text-gray-400 truncate">{p.author ? <>By <span className="text-gray-200">{p.author}</span></> : 'No credit'}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Sounds ──────────────────────────────────────────────────────────────────

/** Upload a sound file (raw body) to the puzzle server; returns its file name there. */
async function uploadSfx(body: Blob, name: string, token: string) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  const type = body.type || ({ mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac', webm: 'audio/webm' } as Record<string, string>)[ext] || '';
  const r = await fetch(`${PUZZLE_API}/api/puzzle-sounds/upload`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': type }, body });
  const d = await r.json().catch(() => ({})) as { file?: string; error?: string };
  if (!r.ok || !d.file) throw new Error(d.error || 'Couldn\'t upload that sound.');
  return d.file;
}

function SoundsSection() {
  const token = useToken();
  type State = { sounds: SoundSet; library: SfxFile[] };
  const [server, setServer] = useState<State | null>(null);
  const [draft, setDraft] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const fromReply = (r: { sounds: unknown; library?: SfxFile[] }): State => ({ sounds: toSoundSet(r.sounds), library: r.library || [] });
  useEffect(() => {
    api<{ sounds: unknown; library?: SfxFile[] }>('/api/puzzle-sounds').then(r => { const s = fromReply(r); setServer(s); setDraft(s); }).catch(e => setErr(e.message));
  }, []);
  const dirty = !!draft && !!server && JSON.stringify(draft) !== JSON.stringify(server);
  const put = async (state: State | null) => {
    setBusy(true); setErr(''); setMsg('');
    try {
      const t = await token();
      let sounds = state?.sounds ?? null;
      if (sounds) { // render each changed uploaded-sound part into the small file players download
        sounds = { ...sounds };
        for (const [k, r] of Object.entries(sounds) as [keyof SoundSet, SoundSet[keyof SoundSet]][]) {
          if (!isSample(r) || r.bake) continue;
          setMsg('Getting your sounds ready…');
          const buf = await loadSfx(r.src);
          if (!buf) throw new Error('One of your sound files couldn\'t be read. Pick it again.');
          const baked = await bakeSample(buf, r);
          sounds[k] = { ...r, bake: await uploadSfx(baked.blob, 'part.wav', t), boost: baked.boost };
        }
      }
      const r = await api<{ sounds: unknown; library?: SfxFile[] }>('/api/puzzle-sounds', { method: 'PUT', body: { sounds, library: state?.library ?? server?.library ?? [] }, token: t });
      const s = fromReply(r); setServer(s); setDraft(s); setSharedSounds(r.sounds);
      setMsg(state ? 'Saved. Everyone hears the new sounds now, even in puzzles that are already open.' : 'Back to the built-in sounds for everyone.');
    } catch (e) { setMsg(''); setErr(e instanceof Error ? e.message : 'Couldn\'t save.'); }
    setBusy(false);
  };
  if (!draft) return err ? <Status msg="" err={err} /> : <div className="glass rounded-2xl p-8 flex items-center justify-center gap-2 text-gray-400"><Loader2 className="animate-spin" size={18} /> Loading sounds…</div>;
  return (
    <div className="space-y-4">
      <div className="glass rounded-2xl p-4 flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[240px]">
          <div className="font-semibold text-white">Puzzle sounds</div>
          <div className="text-xs text-gray-400">Every player hears these. Players can still turn the volume down in their own settings.</div>
        </div>
        {dirty && <span className="text-xs font-semibold text-orange-300">Unsaved changes</span>}
        <button type="button" disabled={busy} onClick={() => { if (confirm('Put every sound back to the built-in default?')) put(null); }} className="btn-secondary rounded-xl !py-2 text-sm"><RotateCcw size={15} /> Defaults</button>
        <button type="button" disabled={!dirty || busy} onClick={() => setDraft(server)} className="btn-secondary rounded-xl !py-2 text-sm disabled:opacity-40">Discard</button>
        <button type="button" disabled={!dirty || busy} onClick={() => put(draft)} className="btn-primary rounded-xl !py-2 text-sm disabled:opacity-40">{busy ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} Save for everyone</button>
      </div>
      <Status msg={msg} err={err} />
      <SoundEditor picks={draft.sounds || DEFAULT_SOUNDS} onChange={sounds => setDraft(d => ({ ...d!, sounds }))}
        library={draft.library} onLibrary={library => setDraft(d => ({ ...d!, library }))}
        upload={async f => uploadSfx(f, f.name, await token())} />
    </div>
  );
}

// ── Cursors ─────────────────────────────────────────────────────────────────

const TIER_INFO: [ImageCursor['tier'], string, string][] = [
  ['free', 'Free for everyone', 'Guests too'],
  ['pick', 'Costs a cursor pick', 'Accounts spend a pick (1 to start, more from puzzle points)'],
  ['christmas', 'Christmas', 'Each account claims one free, Dec 1 to Jan 6, and keeps it'],
];
const newCursorId = () => 'c' + Array.from(crypto.getRandomValues(new Uint8Array(12)), b => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[b % 62]).join('');

/** Big first frame of a cursor; click to set where its tip (hotspot) is. */
/** The height a cursor really shows at on a normal screen (pixel cursors snap to whole-number scales, see drawImageCursor). */
function shownSize(c: ImageCursor) {
  const art = Math.max(c.fw, c.fh), want = c.size / art;
  if (want < (art <= 48 ? 0.75 : 0.98)) return c.size;
  return Math.max(1, Math.round(want)) * art;
}
function HotspotPicker({ c, onHot }: { c: ImageCursor; onHot: (h: [number, number]) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const k = Math.max(1, Math.floor(128 / Math.max(c.fw, c.fh)));
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const draw = () => {
      const x = cv.getContext('2d')!; x.clearRect(0, 0, cv.width, cv.height);
      for (let yy = 0; yy < c.fh; yy += 4) for (let xx = 0; xx < c.fw; xx += 4) { x.fillStyle = (xx + yy) % 8 ? '#2b1f2a' : '#352735'; x.fillRect(xx * k, yy * k, 4 * k, 4 * k); }
      const im = cursorImage(c);
      if (im) { x.imageSmoothingEnabled = false; x.drawImage(im, 0, 0, c.fw, c.fh, 0, 0, c.fw * k, c.fh * k); }
      x.strokeStyle = '#22d3ee'; x.lineWidth = 2;
      const hx = c.hot[0] * k + k / 2, hy = c.hot[1] * k + k / 2;
      x.beginPath(); x.moveTo(hx - 9, hy); x.lineTo(hx + 9, hy); x.moveTo(hx, hy - 9); x.lineTo(hx, hy + 9); x.stroke();
    };
    draw();
    return onCursorsChange(draw);
  }, [c, k]);
  return (
    <canvas ref={ref} width={c.fw * k} height={c.fh * k} className="rounded-lg cursor-crosshair border border-white/10 max-w-full"
      onClick={e => { const r = (e.target as HTMLElement).getBoundingClientRect(); onHot([Math.min(c.fw - 1, Math.floor(((e.clientX - r.left) / r.width) * c.fw)), Math.min(c.fh - 1, Math.floor(((e.clientY - r.top) / r.height) * c.fh))]); }} />
  );
}

function CursorsSection() {
  const token = useToken();
  const [server, setServer] = useState<ImageCursor[] | null>(null);
  const [draft, setDraft] = useState<ImageCursor[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const win = useRef<XmasWindow | undefined>(undefined);
  useEffect(() => {
    api<{ cursors: ImageCursor[]; xmas: XmasWindow }>('/api/puzzle-cursors').then(r => { win.current = r.xmas; setServer(r.cursors); setDraft(r.cursors); }).catch(e => setErr(e.message));
  }, []);
  // previews everywhere on this page use the draft
  useEffect(() => { if (draft) setCursorList(draft, win.current, true); }, [draft]);
  const dirty = !!draft && !!server && JSON.stringify(draft) !== JSON.stringify(server);
  const patch = (id: string, p: Partial<ImageCursor>) => setDraft(d => d!.map(c => c.id === id ? { ...c, ...p } : c));
  const move = (i: number, by: number) => setDraft(d => { const n = [...d!]; const [c] = n.splice(i, 1); n.splice(Math.max(0, Math.min(n.length, i + by)), 0, c); return n; });
  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true); setErr(''); setMsg('');
    const added: ImageCursor[] = [];
    for (const f of Array.from(files)) {
      try {
        const strip = toStrip(await readCursorFile(f));
        const { file } = await api<{ file: string }>('/api/puzzle-cursors/upload', { method: 'POST', body: { data: strip.data }, token: await token() });
        added.push({ id: newCursorId(), name: f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').slice(0, 40), file, fw: strip.fw, fh: strip.fh, frames: strip.frames, delays: strip.delays, hot: strip.hot, size: Math.min(32, Math.max(20, strip.fh)), tier: 'pick', hidden: false });
      } catch (e) { setErr(`${f.name}: ${(e as Error).message}`); }
    }
    if (added.length) { setDraft(d => [...(d || []), ...added]); setMsg(`Added ${added.length} cursor${added.length > 1 ? 's' : ''}. Check each one's tip, then save.`); setOpen(added[0].id); }
    setBusy(false);
    if (fileRef.current) fileRef.current.value = '';
  };
  const save = async () => {
    setBusy(true); setErr(''); setMsg('');
    try {
      const r = await api<{ cursors: ImageCursor[]; xmas: XmasWindow }>('/api/puzzle-cursors', { method: 'PUT', body: { cursors: draft }, token: await token() });
      win.current = r.xmas; setServer(r.cursors); setDraft(r.cursors);
      setMsg('Saved. Players see the new cursors straight away, even in puzzles that are already open.');
    } catch (e) { setErr(e instanceof Error ? e.message : 'Couldn\'t save.'); }
    setBusy(false);
  };
  if (!draft) return err ? <Status msg="" err={err} /> : <div className="glass rounded-2xl p-8 flex items-center justify-center gap-2 text-gray-400"><Loader2 className="animate-spin" size={18} /> Loading cursors…</div>;
  const counts = TIER_INFO.map(([t, name]) => `${draft.filter(c => c.tier === t && !c.hidden).length} ${name.toLowerCase()}`).join(' · ');
  return (
    <div className="space-y-4">
      <div className="glass rounded-2xl p-4 flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[240px]">
          <div className="font-semibold text-white">Puzzle cursors</div>
          <div className="text-xs text-gray-400">{draft.length ? counts : 'Until you add some, players get the old drawn cursors.'} Accounts keep the old cursors they picked, under "Your older cursors".</div>
        </div>
        <input ref={fileRef} type="file" multiple accept=".cur,.ani,.ico,.gif,.png,.webp,image/*" className="hidden" onChange={e => onFiles(e.target.files)} />
        <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="btn-secondary rounded-xl !py-2 text-sm"><Upload size={15} /> Add cursors</button>
        {dirty && <span className="text-xs font-semibold text-orange-300">Unsaved changes</span>}
        <button type="button" disabled={!dirty || busy} onClick={() => setDraft(server)} className="btn-secondary rounded-xl !py-2 text-sm disabled:opacity-40">Discard</button>
        <button type="button" disabled={!dirty || busy} onClick={save} className="btn-primary rounded-xl !py-2 text-sm disabled:opacity-40">{busy ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} Save for everyone</button>
      </div>
      <Status msg={msg} err={err} />
      <div className="text-xs text-gray-500">Takes .cur, .ani (animated), .ico, .gif and .png files, several at once. Only use cursors you're allowed to share: original designs, not other games' characters.</div>
      {draft.length === 0 ? (
        <div className="glass rounded-2xl p-10 text-center text-gray-400">No cursors yet. Click <b className="text-white">Add cursors</b> to upload some.</div>
      ) : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {draft.map((c, i) => (
            <div key={c.id} className={`glass rounded-2xl p-3.5 ${c.hidden ? 'opacity-60' : ''}`}>
              <div className="flex items-start gap-3">
                <div className="rounded-xl bg-[#3b6f6c] p-1.5 shrink-0"><CursorSwatch id={c.id} color="#fb7c37" size={56} /></div>
                <div className="min-w-0 flex-1 space-y-2">
                  <input className={input + ' !py-1.5'} value={c.name} maxLength={40} onChange={e => patch(c.id, { name: e.target.value })} aria-label="Cursor name" />
                  <select className={input + ' !py-1.5'} value={c.tier} onChange={e => patch(c.id, { tier: e.target.value as ImageCursor['tier'] })} aria-label="Who gets it">
                    {TIER_INFO.map(([t, name]) => <option key={t} value={t}>{name}</option>)}
                  </select>
                  <div className="text-[11px] text-gray-500">{TIER_INFO.find(t => t[0] === c.tier)![2]} · {c.frames > 1 ? `${c.frames} frames` : 'still'} · {c.fw}×{c.fh}px</div>
                </div>
              </div>
              <div className="flex items-center gap-1 mt-3">
                <button type="button" className={iconBtn} disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move earlier"><ArrowLeft size={14} /></button>
                <button type="button" className={iconBtn} disabled={i === draft.length - 1} onClick={() => move(i, 1)} aria-label="Move later"><ArrowRight size={14} /></button>
                <button type="button" className={iconBtn} onClick={() => patch(c.id, { hidden: !c.hidden })} title={c.hidden ? 'Hidden from the picker (anyone who has it keeps it)' : 'Shown in the picker'}>{c.hidden ? <EyeOff size={14} /> : <Eye size={14} />}</button>
                <button type="button" onClick={() => setOpen(open === c.id ? null : c.id)} className="ml-1 inline-flex items-center gap-1 rounded-lg bg-white/5 hover:bg-white/15 px-2.5 h-8 text-xs font-semibold text-gray-200"><Pencil size={12} /> Size & tip</button>
                <button type="button" className={iconBtn + ' ml-auto hover:!bg-rose-500/20 hover:!text-rose-200'} aria-label={`Delete ${c.name}`}
                  onClick={() => { if (confirm(`Delete "${c.name}"? Anyone who unlocked it goes back to the Classic cursor.`)) setDraft(d => d!.filter(x => x.id !== c.id)); }}><Trash2 size={14} /></button>
              </div>
              {open === c.id && (
                <div className="mt-3 pt-3 border-t border-white/10 space-y-3">
                  <div>
                    <div className={label}>Click the exact point the cursor clicks with (its tip)</div>
                    <HotspotPicker c={c} onHot={hot => patch(c.id, { hot })} />
                  </div>
                  <label className="block">
                    <div className="flex justify-between text-xs mb-1"><span className="text-gray-400">Size on the table</span><span className="text-orange-400 font-semibold">{shownSize(c)}px</span></div>
                    <input type="range" min={12} max={96} step={1} value={c.size} onChange={e => patch(c.id, { size: Number(e.target.value) })} className="w-full accent-orange-500" />
                    {Math.max(c.fw, c.fh) <= 48 && <div className="text-[11px] text-gray-500 mt-1">Pixel cursors jump in whole steps ({Math.max(c.fw, c.fh)}px, {Math.max(c.fw, c.fh) * 2}px…) so every pixel stays sharp.</div>}
                  </label>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Rooms ───────────────────────────────────────────────────────────────────

interface AdminRoom {
  id: string; name: string; thumb: string; pieces: number; players: number; spectators: number; maxPlayers: number; progress: number;
  visibility: string; groupName: string | null; ownerName: string; createdAt: number; lastActive: number; completedAt: number | null;
  hasPassword: boolean; mystery: boolean; hard: boolean; animated: boolean;
}
const ago = (t: number) => {
  const s = Math.max(0, (Date.now() - t) / 1000);
  return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} days ago`;
};

// ── Submitted pictures ──────────────────────────────────────────────────────

interface Submission {
  id: string; gif: boolean; w: number; h: number; kind: 'upload' | 'link'; url: string | null; at: number;
  by: { name: string; uid: string | null; email: string | null }; room: { id: string; name: string }; live: boolean;
  file: string; thumb: string; playerCount?: number; lines?: number;
}
interface SubPlayer { k: string; name: string; color?: string; uid: string | null; email: string | null; first: number; last?: number; pcs: number; online: boolean }
interface SubLine { ts: number; sys?: 1; n?: string; col?: string; text: string; k?: string | null; v?: number }

function clock(ts: number) {
  const d = new Date(ts);
  const sameDay = d.toDateString() === new Date().toDateString();
  return (sameDay ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' ') + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

/** Everyone who played a submitted picture's puzzle, and its chat (Kiernen's ask, Dec 2026). */
function SubmissionLog({ s, onClose }: { s: Submission; onClose: () => void }) {
  const token = useToken();
  const [data, setData] = useState<{ players: SubPlayer[]; chat: SubLine[]; pieces: number | null } | null>(null);
  const [err, setErr] = useState('');
  const chatEnd = useRef<HTMLDivElement>(null);
  const load = async () => {
    try { setData(await api(`/api/puzzle-admin/submitted/${s.id}/log`, { token: await token() })); setErr(''); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Couldn\'t load it.'); }
  };
  useEffect(() => {
    load();
    if (!s.live) return;
    const t = setInterval(load, 5000); return () => clearInterval(t);
  }, [s.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { chatEnd.current?.scrollIntoView({ block: 'end' }); }, [data?.chat.length]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  const names = new Map((data?.players || []).map(p => [p.k, p]));
  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="glass !bg-[#1b1019] rounded-2xl w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="flex items-center gap-3 p-4 border-b border-white/10">
          <img src={apiUrl(s.thumb)} alt="" className="h-10 w-14 rounded-lg object-cover bg-black/30" />
          <div className="flex-1 min-w-0">
            <div className="font-semibold text-white truncate">{s.room.name}</div>
            <div className="text-xs text-gray-400">{s.live ? 'Puzzle still open · updates every 5 seconds' : 'Puzzle closed'}{data?.pieces ? ` · ${data.pieces} pieces` : ''}</div>
          </div>
          <button type="button" onClick={load} className={iconBtn} title="Refresh"><RefreshCw size={15} /></button>
          <button type="button" onClick={onClose} className={iconBtn} title="Close"><X size={15} /></button>
        </div>
        {err && <div className="px-4 pt-3"><Status msg="" err={err} /></div>}
        {!data ? (
          <div className="p-10 flex items-center justify-center gap-2 text-gray-400"><Loader2 className="animate-spin" size={18} /> Loading…</div>
        ) : (
          <div className="grid md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] flex-1 min-h-0">
            <div className="overflow-y-auto p-4 md:border-r border-white/10">
              <div className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-2">Players ({data.players.length})</div>
              {!data.players.length ? <div className="text-sm text-gray-500">Nobody has played it since this was added.</div> : (
                <div className="space-y-1.5">
                  {data.players.map(p => (
                    <div key={p.k} className="rounded-lg bg-white/5 px-2.5 py-2 flex items-center gap-2.5">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.color || '#888' }} />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm text-white truncate flex items-center gap-1.5">
                          <span className="truncate">{p.name}</span>
                          {p.online && <span className="rounded bg-orange-500/20 px-1 text-[10px] font-bold text-orange-200">ONLINE</span>}
                        </div>
                        <div className="text-[11px] text-gray-400 truncate">{p.email || 'guest'} · joined {ago(p.first)}{p.last && !p.online ? ` · last seen ${ago(p.last)}` : ''}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-sm font-semibold text-white">{p.pcs}</div>
                        <div className="text-[10px] text-gray-500">{data.pieces ? `${Math.round(p.pcs / data.pieces * 1000) / 10}%` : 'pieces'}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="overflow-y-auto p-4 min-h-[240px]">
              <div className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-2">Chat log ({data.chat.filter(l => !l.sys).length} messages)</div>
              {!data.chat.length ? <div className="text-sm text-gray-500">No chat yet.</div> : (
                <div className="space-y-1 text-sm">
                  {data.chat.map((l, i) => l.sys ? (
                    <div key={i} className="text-xs text-gray-500"><span className="tabular-nums mr-2">{clock(l.ts)}</span>{l.text}</div>
                  ) : (
                    <div key={i} className="break-words">
                      <span className="text-xs text-gray-500 tabular-nums mr-2">{clock(l.ts)}</span>
                      <span className="font-semibold" style={{ color: l.col || '#fff' }} title={(l.k && names.get(l.k)?.email) || 'guest'}>{l.n}</span>
                      <span className="text-gray-200">: {l.text}</span>
                    </div>
                  ))}
                  <div ref={chatEnd} />
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function SubmittedSection() {
  const token = useToken();
  const { gallery, ready } = useGallery();
  const [items, setItems] = useState<Submission[] | null>(null);
  const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [themeFor, setThemeFor] = useState<Record<string, string>>({});
  const [creditFor, setCreditFor] = useState<Record<string, string>>({});
  const [lastTheme, setLastTheme] = useState(() => localStorage.getItem('tb-admin-submit-theme') || '');
  const [logFor, setLogFor] = useState<Submission | null>(null);
  const load = async () => {
    try { setItems((await api<{ items: Submission[] }>('/api/puzzle-admin/submitted', { token: await token() })).items); setErr(''); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Couldn\'t load the pictures.'); }
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const themes = gallery.themes;
  const pickedTheme = (s: Submission) => themeFor[s.id] ?? (themes.some(t => t.key === lastTheme) ? lastTheme : '');

  const remove = async (s: Submission, quiet = false) => {
    await api(`/api/puzzle-admin/submitted/${s.id}`, { method: 'DELETE', token: await token() });
    setItems(list => list && list.filter(x => x.id !== s.id));
    if (!quiet) setMsg('Removed it.');
  };
  const approve = async (s: Submission) => {
    const key = pickedTheme(s);
    const theme = themes.find(t => t.key === key);
    if (!theme) { setErr('Pick a theme for it first.'); return; }
    setBusy(s.id); setErr(''); setMsg('');
    try {
      const t = await token();
      const up = await api<{ id: string; gif: boolean; w: number; h: number }>(`/api/puzzle-admin/submitted/${s.id}/approve`, { method: 'POST', token: t });
      const name = (creditFor[s.id] || '').trim();
      const pic: PicData = { id: up.id, kind: 'up', w: up.w, h: up.h, credit: name ? { name, url: s.kind === 'link' && s.url ? s.url : null } : null, ...(up.gif ? { gif: true } : {}) };
      // the latest saved gallery, so nothing edited elsewhere is lost
      const fresh = (await api<{ gallery: GalleryData | null }>('/api/puzzle-gallery')).gallery || gallery;
      const next: GalleryData = { ...fresh, themes: fresh.themes.map(th => th.key === key ? { ...th, pics: [...th.pics, pic] } : th) };
      const r = await api<{ gallery: GalleryData }>('/api/puzzle-gallery', { method: 'PUT', body: { gallery: next }, token: t });
      setGalleryCache(r.gallery);
      await remove(s, true);
      localStorage.setItem('tb-admin-submit-theme', key); setLastTheme(key);
      setMsg(`Added to ${theme.emoji} ${theme.label}. Players can pick it now.`);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Couldn\'t add it.'); }
    setBusy(null);
  };

  return (
    <div className="space-y-4">
      <div className="glass rounded-2xl p-4 flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[220px]">
          <div className="font-semibold text-white">{items ? `${items.length} picture${items.length === 1 ? '' : 's'} waiting` : 'Submitted pictures'}</div>
          <div className="text-xs text-gray-400">Pictures people uploaded or linked to make a puzzle (unless they turned off "Suggest it for the gallery"). Nothing shows to players until you add it to a theme. Only add pictures you're allowed to use.</div>
        </div>
        <button type="button" onClick={load} className={iconBtn} title="Refresh"><RefreshCw size={15} /></button>
      </div>
      <Status msg={msg} err={err} />
      {!items || !ready ? (
        <div className="glass rounded-2xl p-8 flex items-center justify-center gap-2 text-gray-400"><Loader2 className="animate-spin" size={18} /> Loading…</div>
      ) : !items.length ? (
        <div className="glass rounded-2xl p-8 text-center text-gray-400 text-sm">Nothing waiting. New uploads and links show up here.</div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {items.map(s => (
            <div key={s.id} className="glass rounded-2xl overflow-hidden flex flex-col">
              <a href={apiUrl(s.file)} target="_blank" rel="noreferrer" className="relative block bg-black/30" title="Open the full picture">
                <img src={apiUrl(s.thumb)} alt="" className="w-full aspect-[3/2] object-cover" loading="lazy" />
                {s.gif && <span className="absolute top-2 left-2 rounded bg-violet-500/80 px-1.5 text-[10px] font-bold text-white">GIF</span>}
                <span className="absolute bottom-2 right-2 rounded bg-black/60 px-1.5 text-[10px] text-gray-200">{s.w}×{s.h}</span>
              </a>
              <div className="p-3 flex-1 flex flex-col gap-2">
                <div className="text-xs text-gray-400 space-y-0.5">
                  <div><span className="text-white font-semibold">{s.by.name}</span>{s.by.email ? <> · {s.by.email}</> : <> · guest</>}</div>
                  <div>{s.kind === 'link' ? 'Linked' : 'Uploaded'} {ago(s.at)} for {s.live ? <a href={`/games/puzzles/${s.room.id}`} target="_blank" rel="noreferrer" className="text-orange-300 hover:underline">{s.room.name}</a> : <span>{s.room.name}</span>}</div>
                  {s.url && <a href={s.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-orange-300 hover:underline truncate"><LinkIcon size={11} className="shrink-0" /><span className="truncate">{s.url}</span></a>}
                </div>
                <button type="button" onClick={() => setLogFor(s)} className="btn-secondary !py-1.5 text-sm justify-center">
                  <Users size={14} /> Players & chat <span className="text-gray-400 font-normal">· {s.playerCount || 0} played · {s.lines || 0} lines</span>
                </button>
                <select className={input + ' !py-1.5'} value={pickedTheme(s)} onChange={e => setThemeFor(m => ({ ...m, [s.id]: e.target.value }))}>
                  <option value="">Pick a theme…</option>
                  {GROUPS.map(([g, gl]) => (
                    <optgroup key={g} label={gl}>
                      {themes.filter(t => t.group === g).map(t => <option key={t.key} value={t.key}>{t.emoji} {t.label}{t.hidden ? ' (hidden)' : ''}</option>)}
                    </optgroup>
                  ))}
                </select>
                <input className={input + ' !py-1.5'} placeholder="Credit (optional): who made it" value={creditFor[s.id] || ''} onChange={e => setCreditFor(m => ({ ...m, [s.id]: e.target.value }))} />
                <div className="flex gap-2 mt-auto">
                  <button type="button" disabled={busy === s.id || !pickedTheme(s)} onClick={() => approve(s)} className="btn-primary !py-1.5 text-sm flex-1 disabled:opacity-40">
                    {busy === s.id ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Add to gallery
                  </button>
                  <button type="button" disabled={busy === s.id} onClick={() => remove(s).catch(e => setErr(e instanceof Error ? e.message : 'Couldn\'t remove it.'))} className="btn-secondary !py-1.5 text-sm" title="Remove"><Trash2 size={14} /> Remove</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {logFor && <SubmissionLog s={logFor} onClose={() => { setLogFor(null); load(); }} />}
    </div>
  );
}

function RoomsSection() {
  const token = useToken();
  const [rooms, setRooms] = useState<AdminRoom[] | null>(null);
  const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  const [q, setQ] = useState('');
  const load = async () => {
    try { setRooms((await api<{ rooms: AdminRoom[] }>('/api/puzzle-admin/rooms', { token: await token() })).rooms); setErr(''); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Couldn\'t load puzzles.'); }
  };
  useEffect(() => { load(); const t = setInterval(load, 10_000); return () => clearInterval(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const del = async (r: AdminRoom) => {
    if (!confirm(`Delete "${r.name}"? Everyone in it is sent back to the lobby.`)) return;
    try { await api(`/api/puzzle-admin/rooms/${r.id}`, { method: 'DELETE', token: await token() }); setMsg(`Deleted "${r.name}".`); load(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Couldn\'t delete it.'); }
  };
  const shown = (rooms || []).filter(r => !q || (r.name + ' ' + r.ownerName + ' ' + r.id).toLowerCase().includes(q.toLowerCase()));
  const live = (rooms || []).reduce((n, r) => n + r.players, 0);
  return (
    <div className="space-y-4">
      <div className="glass rounded-2xl p-4 flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[200px]">
          <div className="font-semibold text-white">{rooms ? `${rooms.length} puzzles · ${live} playing now` : 'Puzzles'}</div>
          <div className="text-xs text-gray-400">Every puzzle on the server, including link-only and group ones. Updates every 10 seconds.</div>
        </div>
        <input className={input + ' !w-56'} placeholder="Search name or owner" value={q} onChange={e => setQ(e.target.value)} />
        <button type="button" onClick={load} className={iconBtn} title="Refresh"><RefreshCw size={15} /></button>
      </div>
      <Status msg={msg} err={err} />
      {!rooms ? (
        <div className="glass rounded-2xl p-8 flex items-center justify-center gap-2 text-gray-400"><Loader2 className="animate-spin" size={18} /> Loading puzzles…</div>
      ) : (
        <div className="space-y-2">
          {shown.map(r => (
            <div key={r.id} className="glass rounded-xl p-2.5 flex items-center gap-3">
              <img src={apiUrl(r.thumb)} alt="" className="h-14 w-20 shrink-0 rounded-lg object-cover bg-black/30" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-semibold text-white truncate">{r.name}</span>
                  {r.animated && <span className="rounded bg-violet-500/20 px-1.5 text-[10px] font-bold text-violet-200">GIF</span>}
                  {r.completedAt && <span className="rounded bg-orange-500/20 px-1.5 text-[10px] font-bold text-orange-200">Finished</span>}
                </div>
                <div className="text-xs text-gray-400 truncate">
                  {r.ownerName} · {r.pieces} pieces · {Math.round(r.progress * 100)}% · {r.visibility === 'unlisted' ? 'link only' : r.visibility === 'group' ? `group: ${r.groupName}` : 'public'}{r.hasPassword ? ' · password' : ''} · active {ago(r.lastActive)}
                </div>
                <div className="mt-1 h-1 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-orange-500" style={{ width: `${Math.round(r.progress * 100)}%` }} /></div>
              </div>
              <span className={`shrink-0 inline-flex items-center gap-1 text-xs font-semibold ${r.players ? 'text-orange-300' : 'text-gray-500'}`}><Users size={13} /> {r.players}/{r.maxPlayers}</span>
              <a href={`/games/puzzles/${r.id}`} target="_blank" rel="noreferrer" className={iconBtn} title="Open"><ExternalLink size={14} /></a>
              <button type="button" onClick={() => del(r)} className={iconBtn + ' hover:!bg-rose-500/40'} title="Delete"><Trash2 size={14} /></button>
            </div>
          ))}
          {!shown.length && <div className="glass rounded-2xl p-8 text-center text-gray-400 text-sm">No puzzles{q ? ' match that search' : ' right now'}.</div>}
        </div>
      )}
    </div>
  );
}
