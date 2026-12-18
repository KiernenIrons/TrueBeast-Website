import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, Download, LoaderCircle, CircleAlert, CircleCheck, Film, Music, Search, ClipboardPaste, X, Info, Volume2, VolumeX,
} from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import { track } from '@/lib/analytics';
import {
  ytInfo, ytPrepare, ytStartDownload, ytFastDownload, canFastDownload, watchTicket, formatBytes, formatDuration,
  type YtInfo, type YtTicket,
} from '@/lib/convertApi';

type Kind = 'video' | 'audio';

interface Dl {
  key: string;
  ticketId: string | null;
  title: string;
  thumb: string;
  label: string;
  expected: number | null;
  ticket: YtTicket | null;
  error: string | null;
  /** Downloading through the page (fast path): closing the tab stops it. */
  fast?: boolean;
}

const YT_RE = /(?:youtube\.com|youtu\.be|youtube-nocookie\.com)\//i;
let seq = 0;

export default function YouTubeDownloader() {
  const [url, setUrl] = useState('');
  const [info, setInfo] = useState<YtInfo | null>(null);
  const [infoUrl, setInfoUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind>('video');
  const [height, setHeight] = useState<number>(1080);
  const [vFormat, setVFormat] = useState('mp4');
  const [sound, setSound] = useState(true);
  const [aFormat, setAFormat] = useState('mp3');
  const [bitrate, setBitrate] = useState('192');
  const [downloads, setDownloads] = useState<Dl[]>([]);
  const [starting, setStarting] = useState(false);
  const stops = useRef(new Map<string, () => void>());

  useEffect(() => () => { for (const s of stops.current.values()) s(); }, []);

  const lookup = async (raw = url) => {
    const u = raw.trim();
    if (!u) return;
    if (!YT_RE.test(u)) { setError('Paste a YouTube video link (youtube.com or youtu.be).'); return; }
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      const i = await ytInfo(u);
      setInfo(i);
      setInfoUrl(u);
      const best = i.heights.find((h) => h <= 1080) || i.heights[i.heights.length - 1] || 1080;
      setHeight(best);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const paste = async () => {
    try {
      const t = (await navigator.clipboard.readText()).trim();
      if (t) { setUrl(t); lookup(t); }
    } catch { /* clipboard blocked; they can paste by hand */ }
  };

  const patch = (key: string, p: Partial<Dl>) =>
    setDownloads((list) => list.map((d) => (d.key === key ? { ...d, ...p } : d)));

  const start = async () => {
    if (!info) return;
    const label = kind === 'video' ? `${height}p ${vFormat.toUpperCase()}${sound ? '' : ' · no sound'}` :`${aFormat.toUpperCase()}${aFormat === 'mp3' ? ` ${bitrate} kbps` : ''}`;
    const key = `d${++seq}`;
    setDownloads((list) => [{ key, ticketId: null, title: info.title, thumb: info.thumbnail, label, expected: null, ticket: null, error: null }, ...list]);
    setStarting(true);
    try {
      const t = await ytPrepare(
        infoUrl, kind,
        kind === 'video' ? String(height) : bitrate,
        kind === 'video' ? vFormat : aFormat,
        kind === 'audio' || sound,
      );
      patch(key, { ticketId: t.id, expected: t.expected });
      track('yt_download', { label });
      // Fast path: pieces over several connections, saved through the service worker.
      if (t.parallel && canFastDownload()) {
        try {
          const dl = await ytFastDownload(t, (saved, final) => patch(key, {
            fast: true,
            ticket: { status: 'sending', error: null, sent: saved, size: final, name: t.name },
          }));
          stops.current.set(key, dl.cancel);
          patch(key, { fast: true });
          dl.done.then(
            () => setDownloads((list) => list.map((d) => (d.key === key && d.ticket ? { ...d, ticket: { ...d.ticket, status: 'done' } } : d))),
            (e) => patch(key, { error: (e as Error).message }),
          );
          return;
        } catch (e) {
          console.warn('[ytdl] fast download unavailable, using one connection:', e);
        }
      }
      // One connection: the server streams the file while it fetches it from YouTube,
      // so the browser's download starts right away; we just follow along.
      ytStartDownload(t.id);
      const stop = watchTicket(t.id, (tk) => patch(key, { ticket: tk, error: tk.status === 'error' ? tk.error : null }));
      stops.current.set(key, stop);
    } catch (e) {
      patch(key, { error: (e as Error).message });
    } finally {
      setStarting(false);
    }
  };

  const removeDl = (d: Dl) => {
    stops.current.get(d.key)?.();
    stops.current.delete(d.key);
    setDownloads((list) => list.filter((x) => x.key !== d.key));
  };

  return (
    <PageLayout
      title="YouTube Downloader | TrueBeast Tools"
      description="Save YouTube videos as MP4 up to 4K, or grab just the audio as MP3. Free, no account, no ads."
      gradientVariant="purple"
    >
      <section className="py-10 sm:py-20 lg:py-24">
        <div className="max-w-4xl mx-auto px-5 sm:px-8">

          <Link to="/tools" className="inline-flex items-center gap-2 text-gray-400 hover:text-white text-sm transition-colors mb-10">
            <ArrowLeft size={14} />
            Back to Tools
          </Link>

          <div className="text-center mb-12 space-y-5">
            <div className="inline-flex items-center gap-2 glass rounded-full px-5 py-2.5">
              <Download size={16} className="text-red-400" />
              <span className="text-sm text-gray-300 font-medium">Free Tool</span>
            </div>
            <h1 className="font-display text-4xl sm:text-5xl font-bold">
              <span className="text-gradient">YouTube Downloader</span>
            </h1>
            <p className="text-gray-400 max-w-[36rem] mx-auto leading-relaxed">
              Paste a link, pick a quality, save it. Video up to 4K or just the audio as MP3.
              No ads, no pop-ups, no account.
            </p>
          </div>

          {/* URL bar */}
          <form
            onSubmit={(e) => { e.preventDefault(); lookup(); }}
            className="glass rounded-2xl p-2 flex flex-col sm:flex-row gap-2"
          >
            <div className="flex-1 flex items-center gap-2 px-3">
              <Search size={16} className="text-gray-500 shrink-0" />
              <input
                type="url"
                inputMode="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onPaste={(e) => {
                  const t = e.clipboardData.getData('text').trim();
                  if (YT_RE.test(t)) { e.preventDefault(); setUrl(t); lookup(t); }
                }}
                placeholder="https://www.youtube.com/watch?v=…"
                aria-label="YouTube link"
                className="flex-1 bg-transparent py-3 text-white text-sm placeholder:text-gray-500 focus:outline-none min-w-0"
              />
              {url && (
                <button type="button" onClick={() => { setUrl(''); setInfo(null); setError(null); }} aria-label="Clear" className="text-gray-500 hover:text-white">
                  <X size={16} />
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={paste} className="btn-secondary flex-1 sm:flex-none !py-3">
                <ClipboardPaste size={16} /> Paste
              </button>
              <button type="submit" disabled={loading || !url.trim()} className="btn-primary flex-1 sm:flex-none !py-3 disabled:opacity-50" data-track="ytdl:lookup">
                {loading ? <LoaderCircle size={16} className="animate-spin" /> : <Search size={16} />}
                Get video
              </button>
            </div>
          </form>

          {loading && (
            <p className="text-center text-sm text-gray-400 mt-6 inline-flex w-full justify-center items-center gap-2">
              <LoaderCircle size={14} className="animate-spin" /> Looking up the video… (the first one can take a few seconds)
            </p>
          )}
          {error && (
            <p className="text-center text-sm text-red-400 mt-6 inline-flex w-full justify-center items-center gap-2">
              <CircleAlert size={14} /> {error}
            </p>
          )}

          {/* Video card */}
          {info && (
            <div className="glass rounded-2xl overflow-hidden mt-6">
              <div className="flex flex-col sm:flex-row">
                <div className="sm:w-72 shrink-0 relative bg-black/40">
                  <img src={info.thumbnail} alt="" className="w-full aspect-video object-cover" />
                  {info.duration > 0 && (
                    <span className="absolute bottom-2 right-2 text-xs font-semibold bg-black/80 text-white px-1.5 py-0.5 rounded">
                      {formatDuration(info.duration)}
                    </span>
                  )}
                </div>
                <div className="p-5 flex-1 min-w-0">
                  <h2 className="text-white font-semibold text-lg leading-snug line-clamp-2 normal-case font-sans">{info.title}</h2>
                  <p className="text-gray-400 text-sm mt-1">{info.author}</p>

                  {/* Video / audio switch */}
                  <div className="flex gap-2 mt-5">
                    {([['video', 'Video', Film], ['audio', 'Audio only', Music]] as const).map(([k, label, Icon]) => (
                      <button
                        key={k}
                        onClick={() => setKind(k)}
                        className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border transition-all ${
                          kind === k
                            ? 'border-green-500/50 bg-green-500/10 text-green-400'
                            : 'border-white/10 text-gray-400 hover:text-gray-200 hover:border-white/20'
                        }`}
                      >
                        <Icon size={15} /> {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="p-5 border-t border-white/5 space-y-5">
                {kind === 'video' ? (
                  <>
                    <div>
                      <p className="text-xs text-gray-400 mb-2">Quality</p>
                      <div className="flex flex-wrap gap-2">
                        {info.heights.map((h) => (
                          <Chip key={h} active={height === h} onClick={() => setHeight(h)}>
                            {h >= 2160 ? `4K${h > 2160 ? '+' : ''}` : h >= 1440 ? '1440p' : `${h}p`}
                            {h >= 720 && <span className="ml-1 text-[10px] opacity-70">{h >= 2160 ? 'UHD' : 'HD'}</span>}
                          </Chip>
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="text-xs text-gray-400 mb-2">Format</p>
                      <div className="flex flex-wrap gap-2">
                        <Chip active={vFormat === 'mp4'} onClick={() => setVFormat('mp4')}>MP4</Chip>
                        <Chip active={vFormat === 'webm'} onClick={() => setVFormat('webm')}>WEBM</Chip>
                        <Chip active={vFormat === 'mkv'} onClick={() => setVFormat('mkv')}>MKV</Chip>
                      </div>
                      {vFormat === 'mp4' && height > 1080 && (
                        <p className="text-[11px] text-gray-500 mt-2">
                          Above 1080p YouTube only has newer codecs (VP9/AV1). Most players handle them; very old ones may not.
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="text-xs text-gray-400 mb-2">Sound</p>
                      <div className="flex flex-wrap gap-2">
                        <Chip active={sound} onClick={() => setSound(true)}>
                          <span className="inline-flex items-center gap-1.5"><Volume2 size={14} /> With sound</span>
                        </Chip>
                        <Chip active={!sound} onClick={() => setSound(false)}>
                          <span className="inline-flex items-center gap-1.5"><VolumeX size={14} /> No sound</span>
                        </Chip>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-wrap gap-6">
                    <div>
                      <p className="text-xs text-gray-400 mb-2">Format</p>
                      <div className="flex flex-wrap gap-2">
                        <Chip active={aFormat === 'mp3'} onClick={() => setAFormat('mp3')}>MP3</Chip>
                        <Chip active={aFormat === 'm4a'} onClick={() => setAFormat('m4a')}>M4A (original)</Chip>
                      </div>
                    </div>
                    {aFormat === 'mp3' && (
                      <div>
                        <p className="text-xs text-gray-400 mb-2">Bitrate</p>
                        <div className="flex flex-wrap gap-2">
                          {['128', '192', '320'].map((b) => (
                            <Chip key={b} active={bitrate === b} onClick={() => setBitrate(b)}>{b} kbps</Chip>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <button onClick={start} disabled={starting} className="btn-primary w-full sm:w-auto" data-track={`ytdl:download:${kind}`}>
                  {starting ? <LoaderCircle size={16} className="animate-spin" /> : <Download size={16} />}
                  Download {kind === 'video' ? 'video' : 'audio'}
                </button>
              </div>
            </div>
          )}

          {/* Downloads */}
          {downloads.length > 0 && (
            <div className="mt-8 space-y-3">
              <h2 className="text-sm font-bold tracking-widest text-gray-400 uppercase">Your downloads</h2>
              {downloads.map((d) => <DownloadRow key={d.key} d={d} onRemove={() => removeDl(d)} />)}
            </div>
          )}

          <div className="glass rounded-2xl p-5 flex gap-4 mt-12">
            <Info size={20} className="text-gray-400 shrink-0 mt-0.5" />
            <p className="text-gray-400 text-sm leading-relaxed">
              Only download videos you made yourself or have permission to use. Private, members-only and
              age-restricted videos can't be downloaded, and live streams work once they've finished.
              Videos up to 4 hours long. Nothing is saved on our server: the video streams straight to your device.
            </p>
          </div>
        </div>
      </section>
    </PageLayout>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`px-3.5 py-2 rounded-xl text-sm font-semibold border transition-all ${
        active
          ? 'border-green-500/50 bg-green-500/10 text-green-400'
          : 'border-white/10 text-gray-300 hover:border-white/25 hover:text-white'
      }`}
    >
      {children}
    </button>
  );
}

function DownloadRow({ d, onRemove }: { d: Dl; onRemove: () => void }) {
  const t = d.ticket;
  const done = t?.status === 'done';
  const failed = !!d.error;
  const total = t?.size || d.expected;
  const sent = t?.sent || 0;
  // Estimated sizes can be a little off, so never show 100% until it's really done.
  const pct = total && sent ? Math.min(99, Math.round((sent / total) * 100)) : null;
  const stage = !t || t.status === 'ready' ? 'Starting your download…' : `Downloading · ${formatBytes(sent)}${total ? ` of ${t?.size ? '' : '~'}${formatBytes(total)}` : ''}`;
  return (
    <div className="glass rounded-2xl p-3 flex items-center gap-4">
      <img src={d.thumb} alt="" className="w-24 aspect-video object-cover rounded-lg shrink-0 bg-black/40" />
      <div className="min-w-0 flex-1">
        <p className="text-white text-sm font-medium truncate">{d.title}</p>
        <p className="text-xs text-gray-500">{d.label}{done && sent ? ` · ${formatBytes(sent)}` : ''}</p>
        {!done && !failed && (
          <div className="mt-2">
            <div className="flex justify-between text-[11px] text-gray-400 mb-1">
              <span>{stage}</span>
              {pct != null && <span>{pct}%</span>}
            </div>
            {d.fast && <p className="text-[11px] text-gray-500 mt-1">Keep this tab open until it finishes.</p>}
            <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
              {pct != null
                ? <div className="h-full rounded-full bg-green-500 transition-all duration-500" style={{ width: `${pct}%` }} />
                : <div className="h-full w-1/3 rounded-full bg-green-500/70 animate-pulse" />}
            </div>
          </div>
        )}
        {done && (
          <p className="text-xs text-gray-400 mt-1 inline-flex items-center gap-1.5">
            <CircleCheck size={12} className="text-green-400" /> Done. It's in your downloads folder.
          </p>
        )}
        {failed && (
          <p className="text-xs text-red-400 mt-1 inline-flex items-center gap-1.5"><CircleAlert size={12} /> {d.error}</p>
        )}
      </div>
      <button onClick={onRemove} aria-label="Remove" className="w-9 h-9 rounded-xl flex items-center justify-center text-gray-500 hover:text-white hover:bg-white/5 shrink-0">
        <X size={16} />
      </button>
    </div>
  );
}
