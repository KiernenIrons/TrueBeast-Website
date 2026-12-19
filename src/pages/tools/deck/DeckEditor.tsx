import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Copy, Loader2, Play, Plus, Trash2, Upload, X, LayoutTemplate, Pencil } from 'lucide-react';
import {
  CATEGORIES, COLORS, MEDIA_KEYS, NEEDS, TEMPLATES, comboFromEvent, describeAction, needsOf, prettyKeys, uid,
  type Action, type ActionDef, type Board, type DeckButton, type DeckConn, type DeckState, type Presence,
} from '@/lib/deck';
import { putSound } from '@/lib/deckSounds';
import { DeckIcon, DeckKey, ICON_NAMES } from './DeckKey';

const input = 'w-full rounded-xl border border-white/10 bg-[#1b1019] px-3 py-2.5 text-[15px] text-white placeholder:text-[#8f7b8b] focus:border-[#fb7c37] focus:outline-none';
const lab = 'block text-[11px] font-semibold uppercase tracking-[.08em] text-[#8f7b8b] mb-1.5';
const chip = (on: boolean) => `rounded-full px-3 py-1.5 text-[13px] font-semibold border transition-colors ${on ? 'bg-[#fb7c37] border-[#fb7c37] text-[#1b1019]' : 'bg-white/5 border-white/10 text-[#cbb8c6] hover:text-white'}`;

/** Which catalogue entry a button's action is (Discord mute/deafen are keys actions with their own entry). */
function defFor(b: DeckButton): { cat: string; def: ActionDef } | null {
  if (b.def) for (const c of CATEGORIES) for (const d of c.actions) if (d.name === b.def && d.kind === b.action.kind) return { cat: c.name, def: d };
  for (const c of CATEGORIES) for (const d of c.actions) if (d.kind === b.action.kind && !(c.name === 'Discord' && d.kind === 'keys')) return { cat: c.name, def: d };
  return null;
}

export default function DeckEditor({ board, setBoard, state, presence, conn, onPc, onClose }: {
  board: Board; setBoard: (b: Board) => void; state: DeckState; presence: Presence | null; conn: DeckConn | null; onPc: boolean; onClose?: () => void;
}) {
  const [pageId, setPageId] = useState(board.pages[0]?.id);
  const page = board.pages.find((p) => p.id === pageId) || board.pages[0];
  const [selId, setSelId] = useState<string | null>(page?.buttons[0]?.id ?? null);
  const sel = page?.buttons.find((b) => b.id === selId) || null;
  const [showTemplates, setShowTemplates] = useState(false);
  const now = Date.now();

  useEffect(() => { if (!board.pages.some((p) => p.id === pageId)) setPageId(board.pages[0]?.id); }, [board, pageId]);

  const updPage = (fn: (bs: DeckButton[]) => DeckButton[]) =>
    setBoard({ ...board, pages: board.pages.map((p) => (p.id === page.id ? { ...p, buttons: fn(p.buttons) } : p)) });
  const updBtn = (patch: Partial<DeckButton>) => sel && updPage((bs) => bs.map((b) => (b.id === sel.id ? { ...b, ...patch } : b)));

  const addBtn = () => {
    const b: DeckButton = { id: uid(), label: 'New button', icon: 'Zap', color: COLORS[0], action: { kind: 'none' } };
    updPage((bs) => [...bs, b]);
    setSelId(b.id);
  };
  const move = (dir: -1 | 1) => sel && updPage((bs) => {
    const i = bs.findIndex((b) => b.id === sel.id), j = i + dir;
    if (j < 0 || j >= bs.length) return bs;
    const out = [...bs]; [out[i], out[j]] = [out[j], out[i]]; return out;
  });
  const dup = () => sel && updPage((bs) => { const i = bs.findIndex((b) => b.id === sel.id); const c = { ...sel, id: uid() }; const out = [...bs]; out.splice(i + 1, 0, c); setSelId(c.id); return out; });
  const del = () => sel && updPage((bs) => { const i = bs.findIndex((b) => b.id === sel.id); const out = bs.filter((b) => b.id !== sel.id); setSelId(out[Math.min(i, out.length - 1)]?.id ?? null); return out; });

  const addPage = () => {
    const p = { id: uid(), name: `Page ${board.pages.length + 1}`, buttons: [] };
    setBoard({ ...board, pages: [...board.pages, p] });
    setPageId(p.id); setSelId(null);
  };
  const renamePage = () => {
    const n = prompt('Page name', page.name);
    if (n && n.trim()) setBoard({ ...board, pages: board.pages.map((p) => (p.id === page.id ? { ...p, name: n.trim().slice(0, 24) } : p)) });
  };
  const deletePage = () => {
    if (board.pages.length < 2) return;
    if (!confirm(`Delete the page "${page.name}" and its ${page.buttons.length} buttons?`)) return;
    const rest = board.pages.filter((p) => p.id !== page.id);
    setBoard({ ...board, pages: rest });
    setPageId(rest[0].id);
  };
  const useTemplate = (id: string, replace: boolean) => {
    const t = TEMPLATES.find((x) => x.id === id)!;
    const made = t.make();
    if (replace) setBoard({ ...board, pages: board.pages.map((p) => (p.id === page.id ? { ...p, buttons: made } : p)) });
    else { const p = { id: uid(), name: t.name, buttons: made }; setBoard({ ...board, pages: [...board.pages, p] }); setPageId(p.id); }
    setSelId(made[0]?.id ?? null);
    setShowTemplates(false);
  };

  return (
    <div className="text-[#f3e9f0]">
      <style>{'.deck-key{cursor:pointer}'}</style>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-white/5">
          {board.pages.map((p) => (
            <button key={p.id} type="button" onClick={() => { setPageId(p.id); setSelId(p.buttons[0]?.id ?? null); }}
              className={`px-3.5 py-2 rounded-lg text-sm font-semibold ${p.id === page.id ? 'bg-[#fb7c37] text-[#1b1019]' : 'text-[#cbb8c6] hover:text-white'}`}>{p.name}</button>
          ))}
          <button type="button" onClick={addPage} className="px-3 py-2 rounded-lg text-sm font-semibold text-[#fb7c37]">+ Page</button>
        </div>
        <button type="button" onClick={renamePage} className="p-2 rounded-lg text-[#cbb8c6] hover:text-white" aria-label="Rename page"><Pencil size={16} /></button>
        {board.pages.length > 1 && <button type="button" onClick={deletePage} className="p-2 rounded-lg text-[#cbb8c6] hover:text-red-300" aria-label="Delete page"><Trash2 size={16} /></button>}
        <button type="button" onClick={() => setShowTemplates((v) => !v)} className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-semibold text-[#fb7c37] hover:bg-white/5">
          <LayoutTemplate size={16} /> Templates
        </button>
        {onClose && <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-bold bg-[#fb7c37] text-[#1b1019]">Done</button>}
      </div>

      {showTemplates && (
        <div className="mb-4 grid sm:grid-cols-3 gap-2">
          {TEMPLATES.map((t) => (
            <div key={t.id} className="rounded-xl border border-white/10 bg-white/[.03] p-3">
              <p className="font-semibold text-white">{t.name}</p>
              <p className="text-xs text-[#b9a5b4] mt-0.5 mb-2">{t.blurb}</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => useTemplate(t.id, false)} className="text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15">Add as page</button>
                <button type="button" onClick={() => { if (confirm(`Replace the buttons on "${page.name}"?`)) useTemplate(t.id, true); }} className="text-xs font-semibold px-2.5 py-1.5 rounded-lg text-[#cbb8c6] hover:text-white">Replace this page</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-5 items-start">
        <div className="flex-[999_1_340px] min-w-0">
          <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))' }}>
            {page.buttons.map((b) => (
              <DeckKey key={b.id} b={b} state={state} now={now} compact selected={b.id === selId} onPress={() => setSelId(b.id)} />
            ))}
            <button type="button" onClick={addBtn} className="aspect-square rounded-[18px] border border-dashed border-white/20 text-[#8f7b8b] hover:text-white hover:border-white/40 flex flex-col items-center justify-center gap-1 text-xs font-semibold">
              <Plus size={22} /> Add button
            </button>
          </div>
          <p className="mt-3 text-xs text-[#8f7b8b]">Tap a button to edit it. Each phone and tablet fits the buttons to its own screen.</p>
        </div>

        <div className="flex-[1_1_380px] min-w-0 max-w-full lg:max-w-[460px]">
          {sel ? (
            <ButtonPanel key={sel.id} b={sel} board={board} upd={updBtn} state={state} presence={presence} conn={conn} onPc={onPc}
              onMove={move} onDup={dup} onDel={del} />
          ) : (
            <div className="rounded-2xl border border-white/10 bg-[#2b1a28]/80 p-6 text-center text-sm text-[#b9a5b4]">
              {page.buttons.length ? 'Pick a button to edit it.' : 'This page is empty. Add a button or start from a template.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function ButtonPanel({ b, board, upd, state, presence, conn, onPc, onMove, onDup, onDel }: {
  b: DeckButton; board: Board; upd: (p: Partial<DeckButton>) => void; state: DeckState; presence: Presence | null; conn: DeckConn | null;
  onPc: boolean; onMove: (d: -1 | 1) => void; onDup: () => void; onDel: () => void;
}) {
  const found = defFor(b);
  const [cat, setCat] = useState(found?.cat || 'OBS');
  const [icons, setIcons] = useState(false);
  const [test, setTest] = useState<{ busy?: boolean; msg?: string; ok?: boolean }>({});
  const defs = CATEGORIES.find((c) => c.name === cat)?.actions || [];

  const pickDef = (d: ActionDef) => {
    const prev = found?.def;
    const keepLabel = b.label && b.label !== 'New button' && b.label !== prev?.label;
    upd({ action: d.make(), def: d.name, label: keepLabel ? b.label : d.label, icon: keepLabel ? b.icon : d.icon });
  };
  const setAction = (a: Action) => upd({ action: a });
  const runTest = async () => {
    if (!conn) return;
    setTest({ busy: true });
    const r = await conn.test(b.action);
    setTest({ ok: r.ok, msg: r.ok ? `Worked (${r.ms} ms)` : r.err });
  };

  const needs = needsOf(b.action);
  const warn = b.action.kind === 'none' ? null
    : needs === 'helper' && !presence?.helper ? 'The Deck helper isn\'t running on your PC, so this button won\'t work yet.'
    : needs === 'obs' && !presence?.obs ? 'OBS isn\'t connected yet. Set it up on truebeast.io/deck on your PC.'
    : needs === 'twitch' && !presence?.twitch ? 'Connect Twitch on truebeast.io/deck on your PC first.'
    : needs === 'pc' && !presence?.pc ? 'Keep truebeast.io/deck open on your PC for this one.'
    : null;

  return (
    <div className="rounded-2xl border border-white/10 bg-[#2b1a28]/85 p-5 flex flex-col gap-4">
      <div className="flex gap-3 items-end">
        <button type="button" onClick={() => setIcons((v) => !v)} aria-label="Change icon"
          className="shrink-0 w-14 h-14 rounded-2xl flex items-center justify-center border border-white/10" style={{ background: b.color }}>
          <DeckIcon name={b.icon} size={26} />
        </button>
        <div className="flex-1 min-w-0">
          <label className={lab} htmlFor="deck-label">Label</label>
          <input id="deck-label" className={input} value={b.label} maxLength={28} onChange={(e) => upd({ label: e.target.value })} />
        </div>
      </div>

      {icons && (
        <div className="grid grid-cols-8 gap-1 p-2 rounded-xl bg-[#1b1019] border border-white/10 max-h-48 overflow-y-auto">
          {ICON_NAMES.map((n) => (
            <button key={n} type="button" onClick={() => { upd({ icon: n }); setIcons(false); }} aria-label={n}
              className={`aspect-square rounded-lg flex items-center justify-center hover:bg-white/10 ${b.icon === n ? 'bg-white/15 text-[#fb7c37]' : 'text-[#e8dbe4]'}`}>
              <DeckIcon name={n} size={18} />
            </button>
          ))}
        </div>
      )}

      <div>
        <span className={lab}>Colour</span>
        <div className="flex flex-wrap gap-2">
          {COLORS.map((c) => (
            <button key={c} type="button" onClick={() => upd({ color: c })} aria-label={`Colour ${c}`}
              className="w-8 h-8 rounded-lg border" style={{ background: c, borderColor: b.color === c ? '#fb7c37' : 'rgba(255,255,255,.15)', borderWidth: b.color === c ? 2 : 1 }} />
          ))}
        </div>
      </div>

      <div>
        <span className={lab}>What it does</span>
        <div className="flex flex-wrap gap-1.5 mb-3">
          {CATEGORIES.map((c) => <button key={c.name} type="button" className={chip(c.name === cat)} onClick={() => setCat(c.name)}>{c.name}</button>)}
        </div>
        <div className="flex flex-col gap-1.5">
          {defs.map((d) => {
            const on = found?.def === d;
            return (
              <button key={d.name} type="button" onClick={() => pickDef(d)}
                className={`flex items-center gap-3 rounded-xl px-3.5 py-3 text-left border ${on ? 'border-[#fb7c37]/60 bg-[#fb7c37]/10' : 'border-white/[.07] bg-white/[.03] hover:bg-white/[.06]'}`}>
                <span className={`w-4 h-4 rounded-full shrink-0 ${on ? 'border-[5px] border-[#fb7c37]' : 'border-2 border-white/30'}`} />
                <span className="flex-1 text-sm text-white">{d.name}</span>
                <span className={`text-[11px] font-semibold px-2 py-1 rounded-md ${NEEDS[d.needs].tone}`}>{NEEDS[d.needs].label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {found?.def.hint && <p className="text-xs leading-relaxed text-[#b9a5b4] -mt-1">{found.def.hint}</p>}
      <ActionFields a={b.action} set={setAction} board={board} state={state} onPc={onPc} selfId={b.id} />

      {warn && <p className="text-xs rounded-lg px-3 py-2 bg-amber-400/10 text-amber-200">{warn}</p>}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        {conn && b.action.kind !== 'none' && b.action.kind !== 'page' && (
          <button type="button" onClick={runTest} disabled={test.busy} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold bg-white/10 hover:bg-white/15">
            {test.busy ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />} Test
          </button>
        )}
        <button type="button" onClick={() => onMove(-1)} className="p-2 rounded-lg hover:bg-white/10" aria-label="Move left"><ArrowLeft size={16} /></button>
        <button type="button" onClick={() => onMove(1)} className="p-2 rounded-lg hover:bg-white/10" aria-label="Move right"><ArrowRight size={16} /></button>
        <button type="button" onClick={onDup} className="p-2 rounded-lg hover:bg-white/10" aria-label="Duplicate"><Copy size={16} /></button>
        <button type="button" onClick={onDel} className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm text-red-300 hover:bg-red-500/10"><Trash2 size={15} /> Delete</button>
      </div>
      {test.msg && <p className={`text-xs ${test.ok ? 'text-emerald-300' : 'text-red-300'}`}>{test.msg}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------

function ActionFields({ a, set, board, state, onPc, selfId }: { a: Action; set: (a: Action) => void; board: Board; state: DeckState; onPc: boolean; selfId: string }) {
  switch (a.kind) {
    case 'obs.scene': return <Choose label="Scene" value={a.scene} options={state.obs?.scenes} onChange={(v) => set({ ...a, scene: v })} empty="Type the scene name exactly as in OBS" />;
    case 'obs.mute': return <Choose label="Mic or source" value={a.input} options={state.obs?.inputs} onChange={(v) => set({ ...a, input: v })} empty="Type the source name exactly as in OBS" />;
    case 'twitch.marker': return <Field label="Note (optional)" value={a.text || ''} onChange={(v) => set({ ...a, text: v })} max={140} />;
    case 'twitch.chat': return <Field label="Message" value={a.text} onChange={(v) => set({ ...a, text: v })} max={500} area />;
    case 'twitch.ad':
      return (
        <div><span className={lab}>Ad length</span>
          <div className="flex flex-wrap gap-1.5">{[30, 60, 90, 120, 180].map((l) => <button key={l} type="button" className={chip(a.length === l)} onClick={() => set({ ...a, length: l })}>{l < 60 ? `${l} s` : `${l / 60} min`}</button>)}</div>
        </div>
      );
    case 'discord.webhook':
      return (
        <div className="flex flex-col gap-3">
          <Field label="Webhook link" value={a.url} onChange={(v) => set({ ...a, url: v.trim() })} placeholder="https://discord.com/api/webhooks/…" />
          <Field label="Message" value={a.text} onChange={(v) => set({ ...a, text: v })} max={2000} area />
        </div>
      );
    case 'media':
      return (
        <div><span className={lab}>Key</span>
          <div className="flex flex-wrap gap-1.5">{MEDIA_KEYS.map((m) => <button key={m.key} type="button" className={chip(a.key === m.key)} onClick={() => set({ ...a, key: m.key })}>{m.name}</button>)}</div>
        </div>
      );
    case 'keys': return <KeyRecorder keys={a.keys} onChange={(k) => set({ ...a, keys: k })} />;
    case 'text': return <Field label="Text to type" value={a.text} onChange={(v) => set({ ...a, text: v })} max={2000} area />;
    case 'url': return <Field label="Website" value={a.url} onChange={(v) => set({ ...a, url: v.trim() })} placeholder="https://…" />;
    case 'app':
      return (
        <div>
          <Field label="App, game, file or folder" value={a.path} onChange={(v) => set({ ...a, path: v.replace(/^"|"$/g, '') })} placeholder="C:\Program Files\…\app.exe  or  Spotify" />
          <p className="text-xs text-[#b9a5b4] mt-1.5">Windows: hold Shift, right-click the app or its shortcut, choose <b className="text-white">Copy as path</b> and paste it here. Mac: just the app's name works (e.g. Spotify).</p>
        </div>
      );
    case 'sound': return <SoundField a={a} set={set} onPc={onPc} />;
    case 'page':
      return <Choose label="Page" value={a.page} options={board.pages.map((p) => p.name)} values={board.pages.map((p) => p.id)} onChange={(v) => set({ ...a, page: v })} />;
    case 'multi': return <MultiField a={a} set={set} board={board} selfId={selfId} />;
    default: return null;
  }
}

function Field({ label, value, onChange, max = 300, placeholder, area }: { label: string; value: string; onChange: (v: string) => void; max?: number; placeholder?: string; area?: boolean }) {
  const id = useMemo(() => 'f' + uid(4), []);
  return (
    <div>
      <label className={lab} htmlFor={id}>{label}</label>
      {area
        ? <textarea id={id} className={input + ' min-h-[84px] resize-y'} value={value} maxLength={max} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
        : <input id={id} className={input} value={value} maxLength={max} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />}
    </div>
  );
}

function Choose({ label, value, options, values, onChange, empty }: { label: string; value: string; options?: string[]; values?: string[]; onChange: (v: string) => void; empty?: string }) {
  if (!options?.length) return <Field label={label} value={value} onChange={onChange} placeholder={empty} />;
  const vals = values || options;
  return (
    <div><span className={lab}>{label}</span>
      <div className="flex flex-wrap gap-1.5">{options.map((o, i) => <button key={vals[i]} type="button" className={chip(value === vals[i])} onClick={() => onChange(vals[i])}>{o}</button>)}</div>
    </div>
  );
}

function KeyRecorder({ keys, onChange }: { keys: string[]; onChange: (k: string[]) => void }) {
  const [rec, setRec] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!rec) return;
    const h = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation();
      const c = comboFromEvent(e);
      if (c) { onChange(c); setRec(false); }
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [rec, onChange]);
  const mods = ['ctrl', 'shift', 'alt', 'win'];
  const main = keys.filter((k) => !mods.includes(k));
  const toggle = (m: string) => {
    const has = keys.includes(m);
    const ms = mods.filter((x) => (x === m ? !has : keys.includes(x)));
    onChange([...ms, ...main]);
  };
  return (
    <div className="flex flex-col gap-2">
      <span className={lab}>Keys</span>
      <button ref={ref} type="button" onClick={() => setRec((v) => !v)} onBlur={() => setRec(false)}
        className={`rounded-xl border border-dashed px-4 py-4 text-left ${rec ? 'border-[#fb7c37] bg-[#fb7c37]/10' : 'border-white/20 bg-white/[.03] hover:bg-white/[.06]'}`}>
        <span className="block text-sm font-semibold text-white">{rec ? 'Press the keys now…' : keys.length ? 'Click to record again' : 'Click, then press the keys on your keyboard'}</span>
        {keys.length > 0 && <span className="block mt-1 font-display text-2xl tracking-wide text-[#fb7c37] uppercase">{prettyKeys(keys)}</span>}
      </button>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-[#8f7b8b] mr-1">Or tick:</span>
        {mods.map((m) => <button key={m} type="button" className={chip(keys.includes(m))} onClick={() => toggle(m)}>{prettyKeys([m])}</button>)}
      </div>
      <p className="text-xs text-[#8f7b8b]">Some keys (like Win + L) are caught by your computer before the browser sees them: tick the modifier and record just the last key.</p>
    </div>
  );
}

function SoundField({ a, set, onPc }: { a: Extract<Action, { kind: 'sound' }>; set: (a: Action) => void; onPc: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const pick = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) return setErr('That file is over 20 MB.');
    setBusy(true); setErr('');
    try { const id = a.sound || uid(10); await putSound(id, f); set({ ...a, sound: id, name: f.name.replace(/\.[^.]+$/, '').slice(0, 40) }); }
    catch { setErr('Could not save that file in this browser.'); }
    setBusy(false);
  };
  if (!onPc) return <p className="text-xs text-[#b9a5b4]">{a.name ? `Plays "${a.name}" on your PC.` : 'Add the sound file from truebeast.io/deck on your PC: sounds are kept there.'}</p>;
  return (
    <div className="flex flex-col gap-2">
      <span className={lab}>Sound file</span>
      <label className="inline-flex items-center gap-2 self-start px-3.5 py-2 rounded-lg text-sm font-semibold bg-white/10 hover:bg-white/15 cursor-pointer">
        {busy ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />} {a.name ? `“${a.name}” · change` : 'Choose a sound (MP3, WAV, OGG)'}
        <input type="file" accept="audio/*" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
      </label>
      <label className="flex items-center gap-3 text-sm text-[#cbb8c6]">Volume
        <input type="range" min={0} max={1} step={0.05} value={a.volume ?? 1} onChange={(e) => set({ ...a, volume: Number(e.target.value) })} className="flex-1 accent-[#fb7c37]" />
      </label>
      {err && <p className="text-xs text-red-300">{err}</p>}
    </div>
  );
}

function MultiField({ a, set, board, selfId }: { a: Extract<Action, { kind: 'multi' }>; set: (a: Action) => void; board: Board; selfId: string }) {
  const others = board.pages.flatMap((p) => p.buttons.filter((b) => b.id !== selfId && b.action.kind !== 'multi' && b.action.kind !== 'none').map((b) => ({ b, page: p.name })));
  const [adding, setAdding] = useState(false);
  const upd = (steps: typeof a.steps) => set({ ...a, steps });
  return (
    <div className="flex flex-col gap-2">
      <span className={lab}>Steps (run in order)</span>
      {a.steps.map((s, i) => (
        <div key={i} className="flex items-center gap-2 rounded-xl bg-white/[.04] border border-white/[.07] px-3 py-2">
          <span className="text-xs font-bold text-[#fb7c37] w-4">{i + 1}</span>
          <span className="flex-1 text-sm truncate">{describeAction(s.action)}</span>
          <label className="text-xs text-[#8f7b8b] flex items-center gap-1">wait
            <input type="number" min={0} max={10} step={0.5} value={(s.delay || 0) / 1000} onChange={(e) => upd(a.steps.map((x, j) => (j === i ? { ...x, delay: Math.round(Number(e.target.value) * 1000) } : x)))}
              className="w-14 rounded-md bg-[#1b1019] border border-white/10 px-1.5 py-1 text-white" />s first</label>
          <button type="button" aria-label="Remove step" onClick={() => upd(a.steps.filter((_, j) => j !== i))} className="p-1 text-[#cbb8c6] hover:text-red-300"><X size={15} /></button>
        </div>
      ))}
      {adding ? (
        <div className="flex flex-col gap-1 max-h-56 overflow-y-auto rounded-xl border border-white/10 p-1.5">
          {others.length === 0 && <p className="text-xs text-[#8f7b8b] p-2">Make the buttons first, then combine them here.</p>}
          {others.map(({ b, page }) => (
            <button key={b.id} type="button" onClick={() => { upd([...a.steps, { action: b.action }].slice(0, 12)); setAdding(false); }}
              className="flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-white/10 text-left text-sm">
              <DeckIcon name={b.icon} size={16} /> <span className="flex-1">{b.label}</span><span className="text-xs text-[#8f7b8b]">{page}</span>
            </button>
          ))}
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="self-start inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-semibold bg-white/10 hover:bg-white/15"><Plus size={15} /> Add a step (copy another button)</button>
      )}
    </div>
  );
}
