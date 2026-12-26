import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CONVERSIONS, conversion, seoFor, shortName } from '@/lib/seo';
import {
  ArrowLeft, ArrowRightLeft, Upload, X, Download, Settings2, LoaderCircle, CircleCheck, CircleAlert,
  RotateCcw, Image as ImageIcon, Film, Music, FileText, FileSpreadsheet, Presentation, BookOpen,
  Archive, Type, PenTool, ShieldCheck, Clock, Trash2,
} from 'lucide-react';
import JSZip from 'jszip';
import PageLayout from '@/components/layout/PageLayout';
import { track } from '@/lib/analytics';
import {
  getFormats, extOf, startConvert, watchJob, cancelJob, downloadJob, fileUrl, formatBytes,
  type FormatMap,
} from '@/lib/convertApi';

// ---------------------------------------------------------------------------
// Types + constants
// ---------------------------------------------------------------------------

type Status = 'idle' | 'uploading' | 'queued' | 'running' | 'done' | 'error';
type OptKind = 'image' | 'video' | 'gif' | 'audio' | 'pages' | null;

interface Item {
  key: string;
  file: File;
  ext: string;
  group: string | null;
  to: string;
  opts: Record<string, any>;
  status: Status;
  progress: number | null;
  stage: string;
  error: string | null;
  jobId: string | null;
  outName: string | null;
  size: number | null;
  position: number;
  showOpts: boolean;
}

const GROUP_META: Record<string, { label: string; icon: typeof ImageIcon }> = {
  image: { label: 'Images', icon: ImageIcon },
  vector: { label: 'Vector', icon: PenTool },
  video: { label: 'Video', icon: Film },
  audio: { label: 'Audio', icon: Music },
  document: { label: 'Documents', icon: FileText },
  pdf: { label: 'PDF', icon: FileText },
  spreadsheet: { label: 'Spreadsheets', icon: FileSpreadsheet },
  presentation: { label: 'Presentations', icon: Presentation },
  ebook: { label: 'Ebooks', icon: BookOpen },
  archive: { label: 'Archives', icon: Archive },
  font: { label: 'Fonts', icon: Type },
};

const PREFERRED: Record<string, string[]> = {
  image: ['png', 'jpg'], vector: ['png'], video: ['mp4', 'mp3'], audio: ['mp3', 'wav'],
  document: ['pdf', 'docx'], pdf: ['docx', 'png'], spreadsheet: ['xlsx', 'pdf'],
  presentation: ['pdf', 'pptx'], ebook: ['pdf'], archive: ['zip', '7z'], font: ['woff2', 'ttf'],
};

const IMAGE_FORMATS = new Set(['png', 'jpg', 'webp', 'avif', 'gif', 'bmp', 'tiff', 'ico', 'pdf']);
const AUDIO_FORMATS = new Set(['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus', 'wma', 'aiff', 'ac3', 'm4r']);
const LOSSLESS_AUDIO = new Set(['wav', 'flac', 'aiff']);
const LOSSY_IMAGE = new Set(['jpg', 'webp', 'avif']);
const POOL = 3;

function optKind(group: string | null, ext: string, to: string): OptKind {
  if (!group) return null;
  if (group === 'image' && ext === 'gif' && ['mp4', 'webm', 'mov'].includes(to)) return 'video';
  if ((group === 'image' || group === 'vector') && IMAGE_FORMATS.has(to)) return 'image';
  if (group === 'video') return to === 'gif' ? 'gif' : AUDIO_FORMATS.has(to) ? 'audio' : 'video';
  if (group === 'audio') return 'audio';
  if (['pdf', 'document', 'presentation'].includes(group) && (to === 'png' || to === 'jpg')) return 'pages';
  return null;
}

function defaultOpts(kind: OptKind): Record<string, any> {
  switch (kind) {
    case 'image': return { quality: 90, width: '' };
    case 'video': return { height: '', quality: 'balanced', mute: false };
    case 'gif': return { width: 480, fps: 12 };
    case 'audio': return { bitrate: '192' };
    case 'pages': return { dpi: 150 };
    default: return {};
  }
}

const allTargets = (formats: FormatMap | null, ext: string) =>
  (formats?.[ext]?.targets || []).flatMap((t) => t.formats);

function pickTarget(formats: FormatMap | null, ext: string, group: string | null, want?: string): string {
  const list = allTargets(formats, ext);
  // On a landing page like /tools/file-converter/jpg-to-png, use its format when this file can become it.
  if (want && list.includes(want)) return want;
  const pref = (group && PREFERRED[group]) || [];
  return pref.find((f) => list.includes(f) && f !== ext) || list[0] || '';
}

let keySeq = 0;

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function FileConverter() {
  const { pair: pairSlug } = useParams();
  const pair = conversion(pairSlug);
  const pairSeo = pair ? seoFor(`/tools/file-converter/${pair.slug}`) : null;
  const [formats, setFormats] = useState<FormatMap | null>(null);
  const [formatsError, setFormatsError] = useState<string | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  const [zipping, setZipping] = useState(false);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const aborts = useRef(new Map<string, () => void>());
  const inputRef = useRef<HTMLInputElement>(null);

  const loadFormats = useCallback(() => {
    setFormatsError(null);
    getFormats().then(setFormats).catch(() => setFormatsError('Couldn\'t reach the converter. Try again in a moment.'));
  }, []);
  useEffect(loadFormats, [loadFormats]);

  // Files dropped before the format list arrived get their targets once it does.
  useEffect(() => {
    if (!formats) return;
    setItems((list) => list.map((it) => {
      if (it.to) return it;
      const group = formats[it.ext]?.group ?? null;
      const to = pickTarget(formats, it.ext, group, pair?.to);
      return { ...it, group, to, opts: defaultOpts(optKind(group, it.ext, to)) };
    }));
  }, [formats]);

  useEffect(() => () => {
    for (const abort of aborts.current.values()) abort();
  }, []);

  const update = (key: string, patch: Partial<Item>) =>
    setItems((list) => list.map((it) => (it.key === key ? { ...it, ...patch } : it)));

  const addFiles = (files: FileList | File[]) => {
    const added: Item[] = [...files].map((file) => {
      const ext = extOf(file.name);
      const group = formats?.[ext]?.group ?? null;
      const to = formats ? pickTarget(formats, ext, group, pair?.to) : '';
      return {
        key: `f${++keySeq}`, file, ext, group, to, opts: defaultOpts(optKind(group, ext, to)),
        status: 'idle', progress: null, stage: '', error: null, jobId: null, outName: null, size: null,
        position: 0, showOpts: false,
      };
    });
    setItems((list) => [...list, ...added]);
  };

  const setTarget = (key: string, to: string) => {
    setItems((list) => list.map((it) => {
      if (it.key !== key) return it;
      const kind = optKind(it.group, it.ext, to);
      const sameKind = kind === optKind(it.group, it.ext, it.to);
      return { ...it, to, opts: sameKind ? it.opts : defaultOpts(kind), status: 'idle', error: null, jobId: null };
    }));
  };

  // Runs one item to the end (upload, convert, done/error).
  const runOne = (key: string) => new Promise<void>((resolve) => {
    const it = itemsRef.current.find((x) => x.key === key);
    if (!it || !it.to) return resolve();
    update(key, { status: 'uploading', progress: 0, stage: 'Uploading', error: null, jobId: null });
    const { promise, abort } = startConvert(it.file, it.to, it.opts, (f) => update(key, { progress: f }));
    aborts.current.set(key, abort);
    promise.then((id) => {
      aborts.current.delete(key);
      update(key, { jobId: id, status: 'queued', progress: null, stage: 'Waiting in line' });
      const stop = watchJob(id, (j) => {
        if (!itemsRef.current.some((x) => x.key === key)) { stop(); resolve(); return; }
        update(key, {
          status: j.status, progress: j.progress, stage: j.stage, error: j.error,
          outName: j.name, size: j.size, position: j.position,
        });
        if (j.status === 'done' || j.status === 'error') {
          if (j.status === 'done') track('file_convert', { label: `${extOf(it.file.name).toUpperCase() || '?'} → ${String(it.to).toUpperCase()}` });
          resolve();
        }
      });
      aborts.current.set(key, () => { stop(); cancelJob(id); });
    }).catch((e: Error) => {
      aborts.current.delete(key);
      if (itemsRef.current.some((x) => x.key === key)) update(key, { status: 'error', error: e.message, progress: null });
      resolve();
    });
  });

  const convertMany = async (keys: string[]) => {
    // Mark them so the buttons switch state at once; the pool starts them a few at a time.
    setItems((list) => list.map((it) => (keys.includes(it.key) ? { ...it, status: 'queued', stage: 'Waiting', error: null, progress: null } : it)));
    const todo = [...keys];
    const worker = async () => { while (todo.length) await runOne(todo.shift()!); };
    await Promise.all(Array.from({ length: Math.min(POOL, todo.length) }, worker));
  };

  const convertAll = () => {
    const keys = itemsRef.current.filter((it) => it.to && (it.status === 'idle' || it.status === 'error')).map((it) => it.key);
    if (keys.length) convertMany(keys);
  };

  const remove = (key: string) => {
    aborts.current.get(key)?.();
    aborts.current.delete(key);
    setItems((list) => list.filter((it) => it.key !== key));
  };

  const clearAll = () => {
    for (const it of itemsRef.current) aborts.current.get(it.key)?.();
    aborts.current.clear();
    setItems([]);
  };

  const done = items.filter((it) => it.status === 'done' && it.jobId);
  const pending = items.filter((it) => it.to && (it.status === 'idle' || it.status === 'error'));
  const busy = items.some((it) => ['uploading', 'queued', 'running'].includes(it.status));

  // Formats every waiting file can be converted to, for "Convert all to".
  const commonTargets = useMemo(() => {
    const lists = pending.map((it) => allTargets(formats, it.ext));
    if (lists.length < 2) return [];
    return lists.reduce((acc, l) => acc.filter((f) => l.includes(f)));
  }, [pending, formats]);

  const setAllTo = (to: string) => {
    for (const it of pending) setTarget(it.key, to);
  };

  const downloadZip = async () => {
    setZipping(true);
    try {
      const zip = new JSZip();
      const used = new Set<string>();
      for (const it of done) {
        const res = await fetch(fileUrl(it.jobId!));
        if (!res.ok) continue;
        let name = it.outName || `${it.key}.${it.to}`;
        for (let n = 2; used.has(name); n++) name = name.replace(/(\.[^.]+)?$/, ` (${n})$1`);
        used.add(name);
        zip.file(name, await res.blob());
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'converted-files.zip';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    } finally { setZipping(false); }
  };

  const formatGroups = useMemo(() => {
    if (!formats) return [];
    const by: Record<string, string[]> = {};
    for (const [ext, v] of Object.entries(formats)) (by[v.group] ||= []).push(ext);
    return Object.keys(GROUP_META).filter((g) => by[g]).map((g) => ({ group: g, exts: by[g] }));
  }, [formats]);

  return (
    <PageLayout
      title="File Converter | TrueBeast Tools"
      description="Convert video, audio, images, documents, spreadsheets, ebooks, archives and fonts between hundreds of formats. Free, no account needed."
      gradientVariant="purple"
    >
      <section className="py-10 sm:py-20 lg:py-24">
        <div className="max-w-5xl mx-auto px-5 sm:px-8">

          <Link to="/tools" className="inline-flex items-center gap-2 text-gray-400 hover:text-white text-sm transition-colors mb-10">
            <ArrowLeft size={14} />
            Back to Tools
          </Link>

          <div className="text-center mb-12 space-y-5">
            <div className="inline-flex items-center gap-2 glass rounded-full px-5 py-2.5">
              <ArrowRightLeft size={16} className="text-green-400" />
              <span className="text-sm text-gray-300 font-medium">Free Tool</span>
            </div>
            {pair && pairSeo ? (
              <>
                <h1 className="font-display text-4xl sm:text-5xl font-bold">
                  {shortName(pair.fromName)} to <span className="text-gradient">{shortName(pair.toName)}</span> Converter
                </h1>
                <p className="text-gray-400 max-w-[38rem] mx-auto leading-relaxed">{pairSeo.intro}</p>
                {pairSeo.note && <p className="text-gray-400 max-w-[38rem] mx-auto leading-relaxed text-sm">{pairSeo.note}</p>}
              </>
            ) : (
              <>
                <h1 className="font-display text-4xl sm:text-5xl font-bold">
                  Free <span className="text-gradient">File Converter</span>
                </h1>
                <p className="text-gray-400 max-w-[38rem] mx-auto leading-relaxed">
                  Video, audio, images, documents, spreadsheets, slides, ebooks, archives and fonts.
                  Drop your files in, pick a format, done. Free, no account needed.
                </p>
              </>
            )}
          </div>

          {/* Drop zone */}
          <div
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
            onDrop={(e) => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files); }}
            onClick={() => inputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click(); } }}
            className={`glass rounded-2xl border-2 border-dashed cursor-pointer transition-all text-center px-6 ${
              items.length ? 'py-8' : 'py-16'
            } ${dragging ? 'border-green-400/70 bg-green-500/5' : 'border-white/10 hover:border-white/25'}`}
            data-track="converter:choose"
          >
            <input
              ref={inputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => { if (e.target.files?.length) addFiles(e.target.files); e.target.value = ''; }}
            />
            <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-green-500/10 border border-green-500/20 flex items-center justify-center">
              <Upload size={24} className="text-green-400" />
            </div>
            <p className="text-white font-semibold text-lg">{dragging ? 'Drop to add' : 'Drop files here or click to choose'}</p>
            <p className="text-gray-500 text-sm mt-1">Up to 500 MB per file</p>
            {formatsError && (
              <p className="text-red-400 text-sm mt-4">
                {formatsError}{' '}
                <button className="underline" onClick={(e) => { e.stopPropagation(); loadFormats(); }}>Retry</button>
              </p>
            )}
          </div>

          {/* File list */}
          {items.length > 0 && (
            <div className="mt-6 space-y-3">
              {commonTargets.length > 0 && (
                <div className="flex flex-wrap items-center justify-end gap-2 text-sm text-gray-400">
                  Convert all to
                  <select
                    aria-label="Convert all files to"
                    value=""
                    onChange={(e) => e.target.value && setAllTo(e.target.value)}
                    className="glass rounded-xl px-3 py-2 text-white text-sm cursor-pointer bg-transparent"
                  >
                    <option value="">Choose…</option>
                    {commonTargets.map((f) => <option key={f} value={f}>{f.toUpperCase()}</option>)}
                  </select>
                </div>
              )}

              {items.map((it) => (
                <FileRow
                  key={it.key}
                  item={it}
                  formats={formats}
                  onTarget={(to) => setTarget(it.key, to)}
                  onOpts={(opts) => update(it.key, {
                    opts: { ...it.opts, ...opts },
                    ...(it.status === 'done' ? { status: 'idle' as const, jobId: null } : {}),
                  })}
                  onToggleOpts={() => update(it.key, { showOpts: !it.showOpts })}
                  onConvert={() => convertMany([it.key])}
                  onRemove={() => remove(it.key)}
                />
              ))}

              <div className="flex flex-wrap items-center gap-3 pt-3">
                <button
                  onClick={convertAll}
                  disabled={!pending.length}
                  className="btn-primary disabled:opacity-40 disabled:cursor-not-allowed"
                  data-track="converter:convert-all"
                >
                  {busy ? <LoaderCircle size={16} className="animate-spin" /> : <ArrowRightLeft size={16} />}
                  {pending.length > 1 ? `Convert ${pending.length} files` : 'Convert'}
                </button>
                {done.length > 1 && (
                  <button onClick={downloadZip} disabled={zipping} className="btn-secondary" data-track="converter:zip">
                    {zipping ? <LoaderCircle size={16} className="animate-spin" /> : <Download size={16} />}
                    Download all (.zip)
                  </button>
                )}
                <button onClick={clearAll} className="ml-auto inline-flex items-center gap-2 text-sm text-gray-400 hover:text-white transition-colors">
                  <Trash2 size={14} /> Clear all
                </button>
              </div>
            </div>
          )}

          {/* Notes */}
          <div className="grid sm:grid-cols-2 gap-4 mt-14">
            <div className="glass rounded-2xl p-5 flex gap-4">
              <ShieldCheck size={20} className="text-green-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-white font-semibold mb-1">Private by default</h3>
                <p className="text-gray-400 text-sm leading-relaxed">
                  Files go straight to our converter, are never shared, and are deleted automatically after an hour.
                </p>
              </div>
            </div>
            <div className="glass rounded-2xl p-5 flex gap-4">
              <Clock size={20} className="text-green-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-white font-semibold mb-1">First one takes a moment</h3>
                <p className="text-gray-400 text-sm leading-relaxed">
                  The converter sleeps when nobody's using it, so the first file can take a few extra seconds to start.
                </p>
              </div>
            </div>
          </div>

          {/* Supported formats */}
          {formatGroups.length > 0 && (
            <div className="mt-14">
              <div className="flex items-center gap-3 mb-6">
                <div className="h-px flex-1 bg-white/5" />
                <span className="text-xs font-bold tracking-widest text-purple-400 uppercase">What it can open</span>
                <div className="h-px flex-1 bg-white/5" />
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {formatGroups.map(({ group, exts }) => {
                  const meta = GROUP_META[group];
                  const Icon = meta.icon;
                  return (
                    <div key={group} className="glass rounded-2xl p-5">
                      <div className="flex items-center gap-2.5 mb-3">
                        <Icon size={16} className="text-purple-400" />
                        <h3 className="text-white font-semibold">{meta.label}</h3>
                      </div>
                      <p className="text-gray-400 text-xs leading-relaxed uppercase tracking-wide">
                        {exts.join(' · ')}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* This landing page's own how-to and background (seo.json converter.details), for people and search */}
          {pair && (pairSeo?.steps?.length || pairSeo?.about?.length) ? (
            <div className="mt-14 max-w-3xl mx-auto glass rounded-2xl p-6 sm:p-8 text-left">
              {pairSeo.steps?.length ? (
                <>
                  <h2 className="font-display text-2xl font-bold text-white mb-4">How to convert {shortName(pair.fromName)} to {shortName(pair.toName)}</h2>
                  <ol className="space-y-3 mb-6">
                    {pairSeo.steps.map((s, i) => (
                      <li key={i} className="flex gap-3 text-gray-300 leading-relaxed">
                        <span className="w-7 h-7 shrink-0 rounded-full bg-orange-500/15 text-orange-300 grid place-items-center text-sm font-bold">{i + 1}</span>
                        <span className="pt-0.5">{s}</span>
                      </li>
                    ))}
                  </ol>
                </>
              ) : null}
              {pairSeo.about?.map((para, i) => <p key={i} className="text-gray-400 leading-relaxed mb-3 last:mb-0">{para}</p>)}
            </div>
          ) : null}

          {/* Popular conversions: one page each, so searches like "jpg to png" can find them */}
          <div className="mt-14">
            <div className="flex items-center gap-3 mb-6">
              <div className="h-px flex-1 bg-white/5" />
              <h2 className="text-xs font-bold tracking-widest text-purple-400 uppercase font-sans">Popular conversions</h2>
              <div className="h-px flex-1 bg-white/5" />
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {CONVERSIONS.map((c) => (
                <Link
                  key={c.slug}
                  to={`/tools/file-converter/${c.slug}`}
                  aria-current={c.slug === pair?.slug ? 'page' : undefined}
                  className={`glass rounded-full px-3.5 py-1.5 text-sm transition-colors ${
                    c.slug === pair?.slug ? 'text-white border-green-400/60' : 'text-gray-400 hover:text-white'
                  }`}
                >
                  {shortName(c.fromName)} to {shortName(c.toName)}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>
    </PageLayout>
  );
}

// ---------------------------------------------------------------------------
// One file
// ---------------------------------------------------------------------------

function FileRow({ item: it, formats, onTarget, onOpts, onToggleOpts, onConvert, onRemove }: {
  item: Item;
  formats: FormatMap | null;
  onTarget: (to: string) => void;
  onOpts: (o: Record<string, any>) => void;
  onToggleOpts: () => void;
  onConvert: () => void;
  onRemove: () => void;
}) {
  const groups = formats?.[it.ext]?.targets || [];
  const unsupported = formats && !it.group;
  const kind = optKind(it.group, it.ext, it.to);
  const working = it.status === 'uploading' || it.status === 'queued' || it.status === 'running';
  const Icon = (it.group && GROUP_META[it.group]?.icon) || FileText;
  const pct = it.progress != null ? Math.round(it.progress * 100) : null;
  // A finished file can still be switched to another format (that resets it to Convert).
  const locked = working;

  return (
    <div className="glass rounded-2xl p-4">
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 sm:gap-4">
        <div className="w-10 h-10 shrink-0 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center">
          <Icon size={18} className="text-gray-300" />
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-white text-sm font-medium truncate" title={it.file.name}>{it.file.name}</p>
          <p className="text-xs text-gray-500">
            {formatBytes(it.file.size)}
            {it.status === 'done' && it.size != null && <> → <span className="text-gray-300">{formatBytes(it.size)}</span></>}
          </p>
        </div>

        {unsupported ? (
          <span className="text-xs text-red-400">Can't convert .{it.ext || '?'} files yet</span>
        ) : (
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-500 hidden sm:inline">to</span>
            <select
              aria-label={`Convert ${it.file.name} to`}
              value={it.to}
              disabled={locked || !formats}
              onChange={(e) => onTarget(e.target.value)}
              className="glass rounded-xl px-3 py-2 text-white text-sm font-semibold cursor-pointer bg-transparent disabled:opacity-60 disabled:cursor-default"
            >
              {!formats && <option>…</option>}
              {groups.map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.formats.map((f) => (
                    <option key={f} value={f}>{f.toUpperCase()}{f === it.ext ? ' (smaller)' : ''}</option>
                  ))}
                </optgroup>
              ))}
            </select>
            {kind && (
              <button
                onClick={onToggleOpts}
                disabled={locked}
                aria-label="Options"
                aria-expanded={it.showOpts}
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors disabled:opacity-40 ${
                  it.showOpts ? 'bg-green-500/15 text-green-400' : 'text-gray-400 hover:text-white hover:bg-white/5'
                }`}
              >
                <Settings2 size={16} />
              </button>
            )}
          </div>
        )}

        <div className="flex items-center gap-2 ml-auto sm:ml-0">
          {it.status === 'idle' && !unsupported && (
            <button onClick={onConvert} disabled={!it.to} className="btn-secondary !py-2 !px-3.5 text-sm">Convert</button>
          )}
          {it.status === 'done' && it.jobId && (
            <button onClick={() => downloadJob(it.jobId!)} className="btn-primary !py-2 !px-3.5 text-sm" data-track="converter:download">
              <Download size={15} /> Download
            </button>
          )}
          {it.status === 'error' && (
            <button onClick={onConvert} className="btn-secondary !py-2 !px-3.5 text-sm">
              <RotateCcw size={14} /> Retry
            </button>
          )}
          <button onClick={onRemove} aria-label={`Remove ${it.file.name}`} className="w-9 h-9 rounded-xl flex items-center justify-center text-gray-500 hover:text-white hover:bg-white/5 transition-colors">
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Progress / status */}
      {working && (
        <div className="mt-3">
          <div className="flex justify-between text-xs text-gray-400 mb-1.5">
            <span className="inline-flex items-center gap-1.5">
              <LoaderCircle size={12} className="animate-spin" />
              {it.status === 'queued' && it.position > 0 ? `Waiting in line (#${it.position})` : it.stage || 'Working'}
            </span>
            {pct != null && <span>{pct}%</span>}
          </div>
          <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
            {pct != null
              ? <div className="h-full rounded-full bg-green-500 transition-all duration-500" style={{ width: `${pct}%` }} />
              : <div className="h-full w-1/3 rounded-full bg-green-500/70 animate-pulse" />}
          </div>
        </div>
      )}
      {it.status === 'done' && (
        <p className="mt-2 text-xs text-gray-400 inline-flex items-center gap-1.5">
          <CircleCheck size={13} className="text-green-400" /> Ready: {it.outName}
        </p>
      )}
      {it.status === 'error' && it.error && (
        <p className="mt-2 text-xs text-red-400 inline-flex items-center gap-1.5">
          <CircleAlert size={13} /> {it.error}
        </p>
      )}

      {/* Options */}
      {it.showOpts && kind && !locked && (
        <div className="mt-4 pt-4 border-t border-white/5 grid sm:grid-cols-3 gap-4">
          <Options kind={kind} to={it.to} opts={it.opts} onChange={onOpts} />
        </div>
      )}
    </div>
  );
}

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="block text-xs text-gray-400 mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-gray-500 mt-1">{hint}</span>}
    </label>
  );
}

const inputCls = 'w-full glass rounded-xl px-3 py-2 text-white text-sm bg-transparent';

function Options({ kind, to, opts, onChange }: {
  kind: Exclude<OptKind, null>; to: string; opts: Record<string, any>; onChange: (o: Record<string, any>) => void;
}) {
  if (kind === 'image') {
    return (
      <>
        <Field label="Max width / height (px)" hint="Leave empty to keep the original size">
          <input type="number" min={1} max={16000} placeholder="Original" value={opts.width}
            onChange={(e) => onChange({ width: e.target.value })} className={inputCls} />
        </Field>
        {LOSSY_IMAGE.has(to) && (
          <Field label={`Quality: ${opts.quality}`}>
            <input type="range" min={10} max={100} value={opts.quality}
              onChange={(e) => onChange({ quality: +e.target.value })} className="w-full accent-[#fb7c37] mt-2" />
          </Field>
        )}
      </>
    );
  }
  if (kind === 'video') {
    return (
      <>
        <Field label="Resolution">
          <select value={opts.height} onChange={(e) => onChange({ height: e.target.value })} className={inputCls}>
            <option value="">Keep original</option>
            {[2160, 1440, 1080, 720, 480, 360].map((h) => <option key={h} value={h}>{h}p (max)</option>)}
          </select>
        </Field>
        <Field label="Quality">
          <select value={opts.quality} onChange={(e) => onChange({ quality: e.target.value })} className={inputCls}>
            <option value="high">High (bigger file)</option>
            <option value="balanced">Balanced</option>
            <option value="small">Small file</option>
          </select>
        </Field>
        <Field label="Audio">
          <select value={opts.mute ? 'off' : 'on'} onChange={(e) => onChange({ mute: e.target.value === 'off' })} className={inputCls}>
            <option value="on">Keep sound</option>
            <option value="off">Remove sound</option>
          </select>
        </Field>
      </>
    );
  }
  if (kind === 'gif') {
    return (
      <>
        <Field label="Width (px)">
          <select value={opts.width} onChange={(e) => onChange({ width: +e.target.value })} className={inputCls}>
            {[240, 320, 480, 640, 800].map((w) => <option key={w} value={w}>{w}px</option>)}
          </select>
        </Field>
        <Field label="Frames per second">
          <select value={opts.fps} onChange={(e) => onChange({ fps: +e.target.value })} className={inputCls}>
            {[8, 10, 12, 15, 20, 25].map((f) => <option key={f} value={f}>{f} fps</option>)}
          </select>
        </Field>
      </>
    );
  }
  if (kind === 'audio') {
    if (LOSSLESS_AUDIO.has(to)) return <p className="text-xs text-gray-400 sm:col-span-3">{to.toUpperCase()} is lossless, so there's nothing to tune.</p>;
    return (
      <Field label="Bitrate">
        <select value={opts.bitrate} onChange={(e) => onChange({ bitrate: e.target.value })} className={inputCls}>
          {['320', '256', '192', '160', '128', '96'].map((b) => <option key={b} value={b}>{b} kbps</option>)}
        </select>
      </Field>
    );
  }
  return (
    <Field label="Image sharpness" hint="Each page becomes one image; several pages come as a .zip">
      <select value={opts.dpi} onChange={(e) => onChange({ dpi: +e.target.value })} className={inputCls}>
        <option value={100}>Small (100 dpi)</option>
        <option value={150}>Normal (150 dpi)</option>
        <option value={300}>Print (300 dpi)</option>
      </select>
    </Field>
  );
}
