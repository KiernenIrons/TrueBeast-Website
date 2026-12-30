import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, LayoutGrid, Upload, Link as LinkIcon, Images, Dices, Loader2, Eye, EyeOff, Puzzle, RotateCw, HelpCircle, Globe, Lock, UsersRound, RefreshCw } from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import { useAuth } from '@/contexts/AuthContext';
import { api, saveRoomKeys, clientId, addRecentRoom, type PuzzleGroup, type Credit } from '@/puzzle/api';
import { gridOptions } from '@/puzzle/geometry';
import { PuzzleEngine } from '@/puzzle/engine';
import { getProfile, useProfile } from '@/puzzle/settings';
import { usePuzzleAccount } from '@/puzzle/account';
import { GuestOrAccount, PickCursorBanner, guestChosen } from './AccountPrompt';
import { useGallery, buildThemes, type Pic } from '@/puzzle/themes';
import ThemePicker from './ThemePicker';
import { VIVID_CSS } from '@/puzzle/gifPlayer';
import { track } from '@/lib/analytics';

const MAX_GIF = 12 * 1024 * 1024;
const readDataUrl = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(b); });

/** Seeded shuffle, so the gallery order stays put until "Shuffle" is pressed. */
function shuffle<T>(list: T[], seed: number): T[] {
  const a = list.slice();
  let s = seed || 1;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const PAGE = 24;
type Source = 'gallery' | 'upload' | 'link';
const ASPECTS: [string, number | null][] = [['Original', null], ['16:9', 16 / 9], ['3:2', 3 / 2], ['4:3', 4 / 3], ['1:1', 1], ['3:4', 3 / 4], ['9:16', 9 / 16]];
const input = 'w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-orange-400/60';
const MAX_OUT = 2400, MIN_OUT = 1200;

function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button type="button" onClick={() => onChange(!on)} className="w-full flex items-start gap-3 text-left py-2">
      <span className={`mt-0.5 w-10 h-6 rounded-full shrink-0 relative transition-colors ${on ? 'bg-orange-500' : 'bg-white/15'}`}>
        <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
      <span>
        <span className="block text-sm font-semibold text-white">{label}</span>
        {hint && <span className="block text-xs text-gray-400 mt-0.5">{hint}</span>}
      </span>
    </button>
  );
}

// ── Cropper ─────────────────────────────────────────────────────────────────
interface Rect { x: number; y: number; w: number; h: number }
// Vivid colours: many gallery photos are lovely but muted. Boost saturation most where colours are dull (vibrance),
// barely touch colours that are already strong, and add a touch of contrast. VIVID_CSS approximates it for previews.
const VIVID_KEY = 'tb-puzzle-vivid';
function vivid(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const im = ctx.getImageData(0, 0, w, h), d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const sat = (mx - mn) / 255;
    const k = 1.15 + 0.85 * Math.pow(1 - sat, 1.2); // +15% for everything, up to +100% where colours are dull
    const L = 0.299 * r + 0.587 * g + 0.114 * b;
    d[i] = (L + (r - L) * k - 128) * 1.1 + 128;
    d[i + 1] = (L + (g - L) * k - 128) * 1.1 + 128;
    d[i + 2] = (L + (b - L) * k - 128) * 1.1 + 128;
  }
  ctx.putImageData(im, 0, 0);
}

/** The whole uncropped picture (max 2400px, no Vivid boost) + a 360x240 thumb, for Admin → Puzzles → Submitted.
 *  A GIF is sent once already as the animation, so only its size and thumb go along. */
function suggestion(im: HTMLImageElement, from: { kind: string; url?: string }, isGif: boolean) {
  const w0 = im.naturalWidth, h0 = im.naturalHeight;
  const tc = document.createElement('canvas'); tc.width = 360; tc.height = 240;
  const tk = Math.max(360 / w0, 240 / h0);
  tc.getContext('2d')!.drawImage(im, (360 - w0 * tk) / 2, (240 - h0 * tk) / 2, w0 * tk, h0 * tk);
  const thumb = tc.toDataURL('image/jpeg', 0.8);
  if (isGif) return { kind: from.kind, url: from.url, thumb, w: w0, h: h0 };
  const k = Math.min(1, MAX_OUT / Math.max(w0, h0));
  const cv = document.createElement('canvas'); cv.width = Math.round(w0 * k); cv.height = Math.round(h0 * k);
  const x = cv.getContext('2d')!; x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, cv.width, cv.height);
  let q = 0.88, image = cv.toDataURL('image/jpeg', q);
  while (image.length > 7_500_000 && q > 0.5) { q -= 0.1; image = cv.toDataURL('image/jpeg', q); }
  return { kind: from.kind, url: from.url, image, thumb, w: cv.width, h: cv.height };
}

function fitRect(iw: number, ih: number, aspect: number | null): Rect {
  if (!aspect) return { x: 0, y: 0, w: iw, h: ih };
  let w = iw, h = iw / aspect;
  if (h > ih) { h = ih; w = ih * aspect; }
  return { x: (iw - w) / 2, y: (ih - h) / 2, w, h };
}

function Cropper({ img, crop, setCrop, aspect, cols, rows, boost }: { img: HTMLImageElement; crop: Rect; setCrop: (r: Rect) => void; aspect: number | null; cols: number; rows: number; boost: boolean }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const drag = useRef<{ mode: 'move' | 'nw' | 'ne' | 'sw' | 'se'; sx: number; sy: number; start: Rect } | null>(null);
  const iw = img.naturalWidth, ih = img.naturalHeight;
  useEffect(() => {
    const el = boxRef.current; if (!el) return;
    const ro = new ResizeObserver(() => setScale(el.clientWidth / iw));
    ro.observe(el);
    return () => ro.disconnect();
  }, [iw]);
  useEffect(() => {
    const mv = (e: PointerEvent) => {
      const d = drag.current; if (!d) return;
      const dx = (e.clientX - d.sx) / scale, dy = (e.clientY - d.sy) / scale;
      const s = d.start;
      if (d.mode === 'move') {
        setCrop({ ...s, x: Math.max(0, Math.min(iw - s.w, s.x + dx)), y: Math.max(0, Math.min(ih - s.h, s.y + dy)) });
        return;
      }
      const a = aspect || s.w / s.h;
      const left = d.mode === 'nw' || d.mode === 'sw', top = d.mode === 'nw' || d.mode === 'ne';
      // anchor = opposite corner
      const ax = left ? s.x + s.w : s.x, ay = top ? s.y + s.h : s.y;
      let w = Math.max(80, s.w + (left ? -dx : dx));
      let h = aspect ? w / a : Math.max(80, s.h + (top ? -dy : dy));
      const maxW = left ? ax : iw - ax, maxH = top ? ay : ih - ay;
      if (w > maxW) { w = maxW; if (aspect) h = w / a; }
      if (h > maxH) { h = maxH; if (aspect) w = h * a; }
      setCrop({ x: left ? ax - w : ax, y: top ? ay - h : ay, w, h });
    };
    const up = () => { drag.current = null; };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
  }, [scale, aspect, iw, ih, setCrop]);
  const start = (mode: 'move' | 'nw' | 'ne' | 'sw' | 'se') => (e: React.PointerEvent) => { e.preventDefault(); e.stopPropagation(); drag.current = { mode, sx: e.clientX, sy: e.clientY, start: crop }; };
  const r = { left: crop.x * scale, top: crop.y * scale, width: crop.w * scale, height: crop.h * scale };
  // Corner brackets sit on a layer that isn't clipped by the picture's rounded corners (they used to hide under
  // them), with a big grab area and a dark outline so they show on any picture.
  const corners: ['nw' | 'ne' | 'sw' | 'se', string, string, string][] = [
    ['nw', '-left-5 -top-5 cursor-nwse-resize', 'left-[16px] top-[16px] border-l-[5px] border-t-[5px] rounded-tl-md', 'nw'],
    ['ne', '-right-5 -top-5 cursor-nesw-resize', 'right-[16px] top-[16px] border-r-[5px] border-t-[5px] rounded-tr-md', 'ne'],
    ['sw', '-left-5 -bottom-5 cursor-nesw-resize', 'left-[16px] bottom-[16px] border-l-[5px] border-b-[5px] rounded-bl-md', 'sw'],
    ['se', '-right-5 -bottom-5 cursor-nwse-resize', 'right-[16px] bottom-[16px] border-r-[5px] border-b-[5px] rounded-br-md', 'se'],
  ];
  return (
    <div className="p-3">
    <div ref={boxRef} className="relative mx-auto select-none touch-none" style={{ aspectRatio: `${iw} / ${ih}`, width: `min(100%, calc(62vh * ${iw / ih}))` }}>
      <div className="absolute inset-0 rounded-xl overflow-hidden bg-black/40 pointer-events-none">
        <img src={img.src} alt="" className="absolute inset-0 w-full h-full" style={boost ? { filter: VIVID_CSS } : undefined} draggable={false} />
        <div className="absolute" style={{ ...r, boxShadow: '0 0 0 9999px rgba(0,0,0,0.55)' }} />
      </div>
      <div className="absolute cursor-move" style={r} onPointerDown={start('move')}>
        <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox={`0 0 ${cols} ${rows}`} preserveAspectRatio="none">
          {Array.from({ length: cols - 1 }, (_, i) => <line key={'c' + i} x1={i + 1} y1={0} x2={i + 1} y2={rows} stroke="rgba(255,255,255,0.45)" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
          {Array.from({ length: rows - 1 }, (_, i) => <line key={'r' + i} x1={0} y1={i + 1} x2={cols} y2={i + 1} stroke="rgba(255,255,255,0.45)" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
        </svg>
        <div className="absolute inset-0 border-2 border-white/90 pointer-events-none" style={{ boxShadow: '0 0 0 1px rgba(0,0,0,0.35)' }} />
        {corners.map(([m, hit, bracket]) => (
          <div key={m} className={'group absolute h-10 w-10 z-10 ' + hit} onPointerDown={start(m)} title="Drag to resize">
            <span className={'absolute h-7 w-7 border-[#fb7c37] transition-[border-color,transform] duration-100 group-hover:border-white group-active:border-white group-hover:scale-110 ' + bracket}
              style={{ filter: 'drop-shadow(0 0 1.5px rgba(0,0,0,0.9)) drop-shadow(0 1px 3px rgba(0,0,0,0.5))' }} />
          </div>
        ))}
      </div>
    </div>
    </div>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────
export default function CreatePuzzle() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  usePuzzleAccount();
  const profile = useProfile();
  const { user, openAuth, loading: authLoading } = useAuth();
  const [guestOk, setGuestOk] = useState(guestChosen);
  const [source, setSource] = useState<Source>('gallery');
  const [cat, setCat] = useState<string | null>(null); // null = choosing a theme
  const [shuffleSeed, setShuffleSeed] = useState(() => 1 + Math.floor(Math.random() * 1e9));
  const [shown, setShown] = useState(PAGE);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [imgLoading, setImgLoading] = useState(false);
  const [credit, setCredit] = useState<Credit | null>(null);
  // animated puzzles: the original GIF is kept and played on the pieces (null = still picture)
  const [gif, setGif] = useState<Blob | null>(null);
  const [link, setLink] = useState('');
  // where the loaded picture came from: uploaded or linked ones are suggested for the gallery (Admin → Puzzles → Submitted)
  const [picFrom, setPicFrom] = useState<{ kind: Source; url?: string }>({ kind: 'gallery' });
  const [suggest, setSuggest] = useState(true);
  const [err, setErr] = useState('');
  const [aspectIdx, setAspectIdx] = useState(0);
  const [crop, setCrop] = useState<Rect>({ x: 0, y: 0, w: 1, h: 1 });

  const [name, setName] = useState('');
  const [target, setTarget] = useState(200);
  const [hard, setHard] = useState(false);
  const [mystery, setMystery] = useState(false);
  const [boost, setBoostState] = useState(() => localStorage.getItem(VIVID_KEY) !== '0');
  const setBoost = (v: boolean) => { setBoostState(v); localStorage.setItem(VIVID_KEY, v ? '1' : '0'); };
  const [visibility, setVisibility] = useState<'public' | 'unlisted' | 'group'>('public');
  const [groupId, setGroupId] = useState(params.get('group') || '');
  const [myGroups, setMyGroups] = useState<PuzzleGroup[]>([]);
  const [maxPlayers, setMaxPlayers] = useState(10);
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [registeredOnly, setRegisteredOnly] = useState(false);
  const [creating, setCreating] = useState(false);

  const aspect = ASPECTS[aspectIdx][1];
  const cropAspect = img ? crop.w / crop.h : 3 / 2;
  const options = useMemo(() => gridOptions(cropAspect), [cropAspect]);
  // The slider picks any number; we use the closest piece count this picture's shape allows
  const chosen = options.reduce((best, o) => Math.abs(o.count - target) < Math.abs(best.count - target) ? o : best, options[0] || { cols: 4, rows: 3, count: 12 });
  const minCount = options[0]?.count ?? 4, maxCount = options[options.length - 1]?.count ?? 1500;
  // Slider position 0–1000 maps to piece counts on a curve, so small counts are as easy to pick as big ones
  const toPos = (n: number) => Math.round(Math.sqrt(Math.max(0, (n - minCount) / Math.max(1, maxCount - minCount))) * 1000);
  const fromPos = (v: number) => minCount + (maxCount - minCount) * (v / 1000) ** 2;


  const { gallery: galleryData } = useGallery();
  const themes = useMemo(() => buildThemes(galleryData), [galleryData]);
  const allPics = useMemo(() => { const seen = new Set<string>(); return themes.flatMap(t => t.pics).filter(p => !seen.has(p.key) && !!seen.add(p.key)); }, [themes]);
  const theme = cat && cat !== 'all' ? themes.find(t => t.key === cat) || null : null;
  const galleryIds = useMemo(() => shuffle(theme ? theme.pics : allPics, shuffleSeed), [theme, allPics, shuffleSeed]);
  const gallery = useMemo(() => galleryIds.slice(0, shown), [galleryIds, shown]);
  const pickTheme = (k: string | null) => { setCat(k); setShown(PAGE); };

  useEffect(() => {
    if (!user) { setMyGroups([]); return; }
    user.getIdToken().then(token => api<{ groups: PuzzleGroup[] }>('/api/puzzle-groups?mine=1', { token })).then(r => {
      setMyGroups(r.groups);
      if (params.get('group') && r.groups.some(g => g.id === params.get('group'))) setVisibility('group');
    }).catch(() => {});
  }, [user, params]);

  const loadPicture = (src: string, cred: Credit | null, cors: boolean, gifFile?: Blob | null) => {
    setErr(''); setImgLoading(true); setGif(null);
    const keepGif = (b: Blob | null | undefined) => {
      if (!b || b.type !== 'image/gif') return;
      if (b.size > MAX_GIF) { setErr('That GIF is over 12 MB, so it\'ll be a still picture. Use a smaller GIF to keep it moving.'); return; }
      setGif(b);
    };
    if (gifFile) keepGif(gifFile);
    else if (/\.gif($|\?)/i.test(src) && cors) fetch(src).then(r => r.ok ? r.blob() : null).then(keepGif).catch(() => {});
    const im = new Image();
    if (cors) im.crossOrigin = 'anonymous';
    im.onload = () => {
      setImgLoading(false);
      if (im.naturalWidth < 200 || im.naturalHeight < 200) { setErr('That picture is too small. Pick one at least 200 pixels wide.'); return; }
      setImg(im); setCredit(cred);
      setCrop(fitRect(im.naturalWidth, im.naturalHeight, ASPECTS[aspectIdx][1]));
    };
    im.onerror = () => { setImgLoading(false); setErr(cors ? 'Couldn\'t load that picture. Some sites block this; download it and use Upload instead.' : 'Couldn\'t read that file. Try a JPG, PNG or WebP.'); };
    im.src = src;
  };

  const pickGallery = (i: Pic) => {
    setPicFrom({ kind: 'gallery' });
    loadPicture(i.full(Math.min(MAX_OUT, i.width)), i.author ? { name: i.author, url: i.url } : null, true);
  };
  const surprise = () => {
    if (galleryIds.length) pickGallery(galleryIds[Math.floor(Math.random() * galleryIds.length)]);
  };

  const setAspect = (i: number) => {
    setAspectIdx(i);
    if (img) setCrop(fitRect(img.naturalWidth, img.naturalHeight, ASPECTS[i][1]));
  };

  const create = async () => {
    if (!img) return;
    setErr(''); setCreating(true);
    try {
      const long = Math.max(crop.w, crop.h);
      const outLong = Math.max(MIN_OUT, Math.min(MAX_OUT, long));
      const k = outLong / long;
      const ow = Math.round(crop.w * k), oh = Math.round(crop.h * k);
      const cv = document.createElement('canvas'); cv.width = ow; cv.height = oh;
      const ctx = cv.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, crop.x, crop.y, crop.w, crop.h, 0, 0, ow, oh);
      if (boost) vivid(ctx, ow, oh);
      let q = 0.9, image = cv.toDataURL('image/jpeg', q);
      while (image.length > 7_500_000 && q > 0.5) { q -= 0.1; image = cv.toDataURL('image/jpeg', q); }
      const tk = 480 / Math.max(ow, oh);
      const tc = document.createElement('canvas'); tc.width = Math.round(ow * tk); tc.height = Math.round(oh * tk);
      tc.getContext('2d')!.drawImage(cv, 0, 0, tc.width, tc.height);
      const thumb = tc.toDataURL('image/jpeg', 0.82);
      const zones = PuzzleEngine.zonesFor(cv, chosen.cols, chosen.rows);
      const sug = suggest && picFrom.kind !== 'gallery' ? suggestion(img, picFrom, !!gif) : undefined;
      const token = user ? await user.getIdToken() : null;
      const prof = getProfile();
      const res = await api<{ id: string; ownerKey: string; obsKey: string }>('/api/puzzles', {
        token,
        body: {
          name: name.trim() || `${prof.name}'s puzzle`, ownerName: prof.name, image, thumb, w: ow, h: oh,
          cols: chosen.cols, rows: chosen.rows, hard, mystery, maxPlayers, password, registeredOnly,
          visibility: groupId ? visibility : (visibility === 'group' ? 'public' : visibility), groupId: groupId || null,
          zones, credit, clientId: clientId(), suggest: sug,
          anim: gif ? { data: await readDataUrl(gif), vivid: boost, crop: [crop.x / img.naturalWidth, crop.y / img.naturalHeight, crop.w / img.naturalWidth, crop.h / img.naturalHeight] } : undefined,
        },
      });
      saveRoomKeys(res.id, { ownerKey: res.ownerKey, obsKey: res.obsKey });
      addRecentRoom(res.id);
      track('puzzle_create', { label: `${chosen.cols * chosen.rows} pieces${gif ? ' · GIF' : ''}`, value: chosen.cols * chosen.rows });
      navigate(`/games/puzzles/${res.id}`);
    } catch (e) {
      setErr(e instanceof Error ? (e.message.includes('tainted') || e.name === 'SecurityError' ? 'That site doesn\'t allow its pictures to be used. Download it and use Upload instead.' : e.message) : 'Something went wrong.');
      setCreating(false);
    }
  };

  const tab = (s: Source, icon: React.ReactNode, label: string) => (
    <button type="button" onClick={() => setSource(s)} className={`flex-1 inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${source === s ? 'bg-white/10 text-white' : 'text-gray-400 hover:text-white'}`}>{icon}{label}</button>
  );

  return (
    <PageLayout title="Create a puzzle | TrueBeast" description="Turn any picture into a multiplayer jigsaw puzzle and solve it with friends.">
      <div className="max-w-7xl mx-auto px-5 sm:px-8 py-8 sm:py-12">
        <Link to="/games/puzzles" className="inline-flex items-center gap-2 text-sm text-gray-400 hover:text-white mb-4"><ArrowLeft size={16} /> All puzzles</Link>
        <h1 className="font-display text-4xl sm:text-5xl font-bold text-white mb-2">Create a puzzle</h1>
        <p className="text-gray-400 mb-8">Pick a picture, crop it, choose how many pieces, then share the link.</p>
        {!authLoading && !user && !guestOk ? <GuestOrAccount onGuest={() => setGuestOk(true)} /> : <>
        {user && <div className="mb-5"><PickCursorBanner /></div>}

        <div className="grid lg:grid-cols-[1fr_380px] gap-6 items-start">
          {/* Left: picture */}
          <div className="glass rounded-2xl p-4 sm:p-5 min-w-0">
            {!img ? (
              <>
                <div className="flex gap-1 rounded-xl bg-black/20 p-1 mb-4">
                  {tab('gallery', <Images size={16} />, 'Gallery')}
                  {tab('upload', <Upload size={16} />, 'Upload')}
                  {tab('link', <LinkIcon size={16} />, 'Link')}
                </div>
                {source === 'gallery' && (
                  <>
                    {!cat ? (
                      <ThemePicker themes={themes} total={allPics.length} onPick={pickTheme} onSurprise={surprise} filter={boost ? VIVID_CSS : undefined} />
                    ) : (<>
                    <div className="relative rounded-2xl overflow-hidden mb-3 ring-1 ring-white/10" style={{ background: `linear-gradient(110deg, ${theme?.accent ?? '#fb7c37'}38, rgba(27,16,25,0.6) 60%)` }}>
                      <div className="flex items-center gap-3 p-3 sm:p-4">
                        <span className="h-11 w-11 shrink-0 rounded-xl bg-black/30 flex items-center justify-center text-2xl">{theme?.emoji ?? '✨'}</span>
                        <div className="min-w-0 flex-1">
                          <div className="font-display uppercase text-xl text-white leading-none">{theme?.label ?? 'Everything'}</div>
                          <div className="text-xs text-gray-300 mt-1 truncate">{theme?.blurb || 'Every picture from every theme.'} {galleryIds.length} pictures.</div>
                        </div>
                        <div className="flex gap-2 shrink-0">
                          <button type="button" onClick={() => pickTheme(null)} className="btn-secondary !py-2 !px-3"><LayoutGrid size={16} /> <span className="hidden sm:inline">All themes</span></button>
                          <button type="button" onClick={surprise} className="btn-secondary !py-2 !px-3" title="Surprise me"><Dices size={16} /></button>
                          <button type="button" onClick={() => { setShuffleSeed(1 + Math.floor(Math.random() * 1e9)); setShown(PAGE); }} className="btn-secondary !py-2 !px-3" title="Shuffle"><RefreshCw size={16} /></button>
                        </div>
                      </div>
                    </div>
                    {gallery.length ? (<>
                      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2">
                        {gallery.map(i => (
                          <button key={i.key} type="button" onClick={() => pickGallery(i)} className="group relative rounded-lg overflow-hidden aspect-[3/2] bg-white/5">
                            <img src={i.thumb} alt={i.author ? `Picture by ${i.author}` : 'Gallery picture'} loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform" style={boost ? { filter: VIVID_CSS } : undefined} />
                            {i.gif && <span className="absolute top-1.5 right-1.5 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-bold text-white">GIF</span>}
                            {i.author && <span className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-2.5 pt-6 pb-1.5 text-left">
                              <span className="block text-[10px] uppercase tracking-wider text-white/60 leading-none">{i.kind === 'picsum' ? 'Photo by' : 'By'}</span>
                              <span className="block text-[13px] font-semibold text-white truncate">{i.author}</span>
                            </span>}
                          </button>
                        ))}
                      </div>
                      {shown < galleryIds.length && (
                        <button type="button" onClick={() => setShown(n => n + PAGE)} className="btn-secondary w-full mt-3 !py-2">Show more ({galleryIds.length - shown} left)</button>
                      )}
                    </>) : null}
                    </>)}
                  </>
                )}
                {source === 'upload' && (
                  <label
                    className="flex flex-col items-center justify-center gap-3 h-72 rounded-xl border-2 border-dashed border-white/15 hover:border-orange-400/60 cursor-pointer text-center px-4"
                    onDragOver={e => e.preventDefault()}
                    onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) setPicFrom({ kind: 'upload' }); if (f) loadPicture(URL.createObjectURL(f), null, false, f); }}
                  >
                    <Upload size={32} className="text-gray-400" />
                    <span className="text-white font-semibold">Drop a picture here or click to choose</span>
                    <span className="text-sm text-gray-400">JPG, PNG, WebP or GIF (GIFs keep moving, even on the pieces). Only upload pictures you're allowed to share.</span>
                    <input type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) setPicFrom({ kind: 'upload' }); if (f) loadPicture(URL.createObjectURL(f), null, false, f); }} />
                  </label>
                )}
                {source === 'link' && (
                  <form className="py-10 max-w-lg mx-auto" onSubmit={e => { e.preventDefault(); if (/^https?:\/\//.test(link)) { setPicFrom({ kind: 'link', url: link }); loadPicture(link, null, true); } else setErr('Paste a link starting with https://'); }}>
                    <label className="text-sm font-semibold text-white">Picture link</label>
                    <div className="flex gap-2 mt-1.5">
                      <input className={input} value={link} onChange={e => setLink(e.target.value)} placeholder="https://…/picture.jpg" />
                      <button type="submit" className="btn-primary !py-2">Use</button>
                    </div>
                    <p className="text-xs text-gray-400 mt-2">Some sites block their pictures from being used elsewhere. If it doesn't work, download it and upload it.</p>
                  </form>
                )}
                {imgLoading && <div className="flex items-center gap-2 text-sm text-gray-400 mt-4"><Loader2 size={16} className="animate-spin" /> Loading picture…</div>}
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div className="flex flex-wrap gap-1">
                    {ASPECTS.map(([l], i) => (
                      <button key={l} type="button" onClick={() => setAspect(i)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${aspectIdx === i ? 'bg-orange-500 text-[#1a0c08]' : 'bg-white/5 text-gray-300 hover:bg-white/10'}`}>{l}</button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    {gif && <span className="rounded-full bg-violet-500/20 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-violet-200">Animated GIF</span>}
                    <button type="button" onClick={() => { setImg(null); setCredit(null); setGif(null); }} className="btn-secondary !py-1.5 !px-3 text-xs">Change picture</button>
                  </div>
                </div>
                <Cropper img={img} crop={crop} setCrop={setCrop} aspect={aspect} cols={chosen.cols} rows={chosen.rows} boost={boost} />
                <div className="flex items-center justify-between text-xs text-gray-400 mt-2">
                  <span>Drag the box to move it, drag a corner to resize. Lines show where pieces will be cut.</span>
                  {credit && <span>Photo by {credit.url ? <a href={credit.url} target="_blank" rel="noreferrer" className="text-orange-400 hover:underline">{credit.name}</a> : credit.name}</span>}
                </div>
              </>
            )}
            {err && <p className="mt-3 text-sm text-red-400">{err}</p>}
          </div>

          {/* Right: options */}
          <div className="glass rounded-2xl p-5 lg:sticky lg:top-20">
            <label className="text-sm font-semibold text-white">Name</label>
            <input className={input + ' mt-1.5 mb-4'} value={name} maxLength={60} onChange={e => setName(e.target.value)} placeholder={`${profile.name}'s puzzle`} />

            <div className="flex items-baseline justify-between">
              <label className="text-sm font-semibold text-white">Pieces</label>
              <span className="text-2xl font-bold text-orange-400 tabular-nums">{chosen.count}</span>
            </div>
            <input type="range" min={0} max={1000} step={1} value={toPos(chosen.count)} onChange={e => setTarget(fromPos(Number(e.target.value)))} className="w-full accent-orange-500 mt-1 cursor-pointer" />
            <div className="flex justify-between text-xs text-gray-400"><span>{minCount}</span><span>{chosen.cols} × {chosen.rows} grid</span><span>{maxCount}</span></div>
            <div className="flex flex-wrap gap-1.5 mt-2 mb-4">
              {[50, 100, 250, 500, 1000].map(n => (
                <button key={n} type="button" onClick={() => setTarget(n)} className={`rounded-md px-2.5 py-1 text-xs font-semibold ${Math.abs(chosen.count - n) / n < 0.08 ? 'bg-orange-500 text-[#1a0c08]' : 'bg-white/5 text-gray-300 hover:bg-white/10'}`}>{n}</button>
              ))}
            </div>

            <label className="text-sm font-semibold text-white">Mode</label>
            <div className="grid grid-cols-2 gap-2 mt-1.5 mb-2">
              <button type="button" onClick={() => setHard(false)} className={`rounded-xl border p-3 text-left ${!hard ? 'border-orange-400 bg-orange-500/10' : 'border-white/10 bg-white/5'}`}>
                <Puzzle size={18} className="mb-1 text-orange-400" /><div className="text-sm font-semibold text-white">Normal</div><div className="text-xs text-gray-400">Pieces face the right way</div>
              </button>
              <button type="button" onClick={() => setHard(true)} className={`rounded-xl border p-3 text-left ${hard ? 'border-orange-400 bg-orange-500/10' : 'border-white/10 bg-white/5'}`}>
                <RotateCw size={18} className="mb-1 text-orange-400" /><div className="text-sm font-semibold text-white">Hard</div><div className="text-xs text-gray-400">Pieces are rotated too</div>
              </button>
            </div>
            {picFrom.kind !== 'gallery' && <Toggle on={suggest} onChange={setSuggest} label="Suggest it for the gallery" hint="TrueBeast may add your picture to the puzzle gallery for everyone. Turn off for personal photos." />}
            <Toggle on={boost} onChange={setBoost} label="Vivid colours" hint="Makes dull colours pop. Turn off to keep the photo exactly as it is." />
            <Toggle on={mystery} onChange={setMystery} label="Mystery puzzle" hint="Turns off the picture preview for everyone. Good luck!" />

            <div className="border-t border-white/10 my-4" />
            <label className="text-sm font-semibold text-white">Who can join</label>
            <div className="grid grid-cols-3 gap-2 mt-1.5 mb-2">
              {([['public', <Globe size={16} key="g" />, 'Public'], ['unlisted', <Lock size={16} key="l" />, 'Link only'], ['group', <UsersRound size={16} key="u" />, 'Group']] as const).map(([v, icon, l]) => (
                <button key={v} type="button" onClick={() => setVisibility(v)} disabled={v === 'group' && !myGroups.length}
                  className={`rounded-lg border px-2 py-2 text-xs font-semibold flex flex-col items-center gap-1 disabled:opacity-40 ${visibility === v ? 'border-orange-400 bg-orange-500/10 text-white' : 'border-white/10 bg-white/5 text-gray-300'}`}>{icon}{l}</button>
              ))}
            </div>
            <p className="text-xs text-gray-400 mb-3">
              {visibility === 'public' ? 'Listed in the lobby for anyone to join.' : visibility === 'unlisted' ? 'Not listed. Only people with the link can join.' : 'Only members of the group can join.'}
              {!user && ' Sign in to make puzzles for your groups.'}
            </p>
            {myGroups.length > 0 && (
              <div className="mb-3">
                <label className="text-xs text-gray-400">Group (optional)</label>
                <select className={input + ' mt-1'} value={groupId} onChange={e => { setGroupId(e.target.value); if (!e.target.value && visibility === 'group') setVisibility('public'); }}>
                  <option value="">No group</option>
                  {myGroups.map(g => <option key={g.id} value={g.id}>{g.emoji} {g.name}</option>)}
                </select>
                {visibility === 'group' && !groupId && <p className="text-xs text-red-400 mt-1">Pick a group.</p>}
              </div>
            )}

            <div className="flex items-baseline justify-between">
              <label className="text-sm font-semibold text-white">Player limit</label>
              <span className="text-sm font-bold text-white tabular-nums">{maxPlayers}</span>
            </div>
            <input type="range" min={1} max={30} value={maxPlayers} onChange={e => setMaxPlayers(Number(e.target.value))} className="w-full accent-orange-500 mb-3" />

            <label className="text-sm font-semibold text-white">Room password <span className="text-gray-400 font-normal">(optional)</span></label>
            <div className="relative mt-1.5">
              <input className={input + ' pr-10'} type={showPw ? 'text' : 'password'} value={password} maxLength={40} onChange={e => setPassword(e.target.value)} placeholder="No password" autoComplete="new-password" />
              <button type="button" onClick={() => setShowPw(!showPw)} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white p-1">{showPw ? <EyeOff size={16} /> : <Eye size={16} />}</button>
            </div>
            <p className="text-xs text-gray-400 mt-1 mb-2">Won't be required for those who have already joined.</p>
            <Toggle on={registeredOnly} onChange={setRegisteredOnly} label="Allow only registered users" hint="Players must be signed in to a TrueBeast account." />

            <button type="button" onClick={create} disabled={!img || creating || (visibility === 'group' && !groupId)} className="btn-primary w-full mt-4 disabled:opacity-50">
              {creating ? <><Loader2 size={18} className="animate-spin" /> Creating…</> : <><Puzzle size={18} /> Create {chosen.count}-piece puzzle</>}
            </button>
            {!user && (
              <p className="text-xs text-gray-400 mt-3 flex gap-1.5"><HelpCircle size={14} className="shrink-0 mt-px" />
                <span>Playing as a guest. <button type="button" className="text-orange-400 underline" onClick={() => openAuth('register')}>Make a free account</button> to unlock a special cursor of your choice.</span>
              </p>
            )}
          </div>
        </div>
        </>}
      </div>
    </PageLayout>
  );
}
