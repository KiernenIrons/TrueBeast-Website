import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Upload, Link as LinkIcon, Images, Dices, Loader2, Eye, EyeOff, Puzzle, RotateCw, HelpCircle, Globe, Lock, UsersRound, RefreshCw } from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import { useAuth } from '@/contexts/AuthContext';
import { api, saveRoomKeys, clientId, addRecentRoom, type PuzzleGroup, type Credit } from '@/puzzle/api';
import { gridOptions } from '@/puzzle/geometry';
import { PuzzleEngine } from '@/puzzle/engine';
import { getProfile } from '@/puzzle/settings';

interface PicsumItem { id: string; author: string; width: number; height: number; url: string }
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
function fitRect(iw: number, ih: number, aspect: number | null): Rect {
  if (!aspect) return { x: 0, y: 0, w: iw, h: ih };
  let w = iw, h = iw / aspect;
  if (h > ih) { h = ih; w = ih * aspect; }
  return { x: (iw - w) / 2, y: (ih - h) / 2, w, h };
}

function Cropper({ img, crop, setCrop, aspect, cols, rows }: { img: HTMLImageElement; crop: Rect; setCrop: (r: Rect) => void; aspect: number | null; cols: number; rows: number }) {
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
  const handle = 'absolute w-4 h-4 bg-white border-2 border-orange-500 rounded-sm';
  return (
    <div ref={boxRef} className="relative mx-auto select-none touch-none rounded-xl overflow-hidden bg-black/40" style={{ aspectRatio: `${iw} / ${ih}`, width: `min(100%, calc(62vh * ${iw / ih}))` }}>
      <img src={img.src} alt="" className="absolute inset-0 w-full h-full" draggable={false} />
      <div className="absolute cursor-move" style={{ ...r, boxShadow: '0 0 0 9999px rgba(0,0,0,0.55)' }} onPointerDown={start('move')}>
        <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox={`0 0 ${cols} ${rows}`} preserveAspectRatio="none">
          {Array.from({ length: cols - 1 }, (_, i) => <line key={'c' + i} x1={i + 1} y1={0} x2={i + 1} y2={rows} stroke="rgba(255,255,255,0.45)" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
          {Array.from({ length: rows - 1 }, (_, i) => <line key={'r' + i} x1={0} y1={i + 1} x2={cols} y2={i + 1} stroke="rgba(255,255,255,0.45)" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
        </svg>
        <div className="absolute inset-0 border-2 border-white pointer-events-none" />
        <div className={handle + ' -left-2 -top-2 cursor-nwse-resize'} onPointerDown={start('nw')} />
        <div className={handle + ' -right-2 -top-2 cursor-nesw-resize'} onPointerDown={start('ne')} />
        <div className={handle + ' -left-2 -bottom-2 cursor-nesw-resize'} onPointerDown={start('sw')} />
        <div className={handle + ' -right-2 -bottom-2 cursor-nwse-resize'} onPointerDown={start('se')} />
      </div>
    </div>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────
export default function CreatePuzzle() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { user, openAuth } = useAuth();
  const [source, setSource] = useState<Source>('gallery');
  const [gallery, setGallery] = useState<PicsumItem[]>([]);
  const [page, setPage] = useState(() => 1 + Math.floor(Math.random() * 30));
  const [galleryLoading, setGalleryLoading] = useState(false);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [imgLoading, setImgLoading] = useState(false);
  const [credit, setCredit] = useState<Credit | null>(null);
  const [link, setLink] = useState('');
  const [err, setErr] = useState('');
  const [aspectIdx, setAspectIdx] = useState(0);
  const [crop, setCrop] = useState<Rect>({ x: 0, y: 0, w: 1, h: 1 });

  const [name, setName] = useState('');
  const [countIdx, setCountIdx] = useState(-1);
  const [hard, setHard] = useState(false);
  const [mystery, setMystery] = useState(false);
  const [visibility, setVisibility] = useState<'public' | 'unlisted' | 'group'>('public');
  const [groupId, setGroupId] = useState(params.get('group') || '');
  const [myGroups, setMyGroups] = useState<PuzzleGroup[]>([]);
  const [maxPlayers, setMaxPlayers] = useState(10);
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [registeredOnly, setRegisteredOnly] = useState(false);
  const [creating, setCreating] = useState(false);

  const aspect = ASPECTS[aspectIdx][1];
  const cropAspect = crop.w / crop.h;
  const options = useMemo(() => gridOptions(cropAspect), [cropAspect]);
  const chosen = options[Math.max(0, Math.min(options.length - 1, countIdx))] || { cols: 4, rows: 3, count: 12 };

  // Default to ~200 pieces whenever the options change and nothing was picked
  useEffect(() => {
    if (!options.length) return;
    setCountIdx(i => {
      if (i >= 0 && i < options.length) return i;
      let best = 0; options.forEach((o, k) => { if (Math.abs(o.count - 200) < Math.abs(options[best].count - 200)) best = k; });
      return best;
    });
  }, [options]);

  const loadGallery = useCallback(async (p: number) => {
    setGalleryLoading(true);
    try {
      const res = await fetch(`https://picsum.photos/v2/list?page=${p}&limit=24`);
      const list: PicsumItem[] = await res.json();
      setGallery(list.filter(i => i.width >= 1200));
    } catch { setGallery([]); }
    setGalleryLoading(false);
  }, []);
  useEffect(() => { loadGallery(page); }, [page, loadGallery]);

  useEffect(() => {
    if (!user) { setMyGroups([]); return; }
    user.getIdToken().then(token => api<{ groups: PuzzleGroup[] }>('/api/puzzle-groups?mine=1', { token })).then(r => {
      setMyGroups(r.groups);
      if (params.get('group') && r.groups.some(g => g.id === params.get('group'))) setVisibility('group');
    }).catch(() => {});
  }, [user, params]);

  const loadPicture = (src: string, cred: Credit | null, cors: boolean) => {
    setErr(''); setImgLoading(true);
    const im = new Image();
    if (cors) im.crossOrigin = 'anonymous';
    im.onload = () => {
      setImgLoading(false);
      if (im.naturalWidth < 200 || im.naturalHeight < 200) { setErr('That picture is too small. Pick one at least 200 pixels wide.'); return; }
      setImg(im); setCredit(cred);
      setCrop(fitRect(im.naturalWidth, im.naturalHeight, ASPECTS[aspectIdx][1]));
      setCountIdx(-1);
    };
    im.onerror = () => { setImgLoading(false); setErr(cors ? 'Couldn\'t load that picture. Some sites block this; download it and use Upload instead.' : 'Couldn\'t read that file. Try a JPG, PNG or WebP.'); };
    im.src = src;
  };

  const pickGallery = (i: PicsumItem) => {
    const w = Math.min(MAX_OUT, i.width), h = Math.round(w * i.height / i.width);
    loadPicture(`https://picsum.photos/id/${i.id}/${w}/${h}`, { name: i.author, url: i.url }, true);
  };
  const surprise = async () => {
    const p = 1 + Math.floor(Math.random() * 30);
    try {
      const list: PicsumItem[] = await (await fetch(`https://picsum.photos/v2/list?page=${p}&limit=30`)).json();
      const ok = list.filter(i => i.width >= 1200);
      if (ok.length) pickGallery(ok[Math.floor(Math.random() * ok.length)]);
    } catch { setErr('Couldn\'t reach the photo gallery.'); }
  };

  const setAspect = (i: number) => {
    setAspectIdx(i);
    if (img) setCrop(fitRect(img.naturalWidth, img.naturalHeight, ASPECTS[i][1]));
    setCountIdx(-1);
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
      let q = 0.9, image = cv.toDataURL('image/jpeg', q);
      while (image.length > 7_500_000 && q > 0.5) { q -= 0.1; image = cv.toDataURL('image/jpeg', q); }
      const tk = 480 / Math.max(ow, oh);
      const tc = document.createElement('canvas'); tc.width = Math.round(ow * tk); tc.height = Math.round(oh * tk);
      tc.getContext('2d')!.drawImage(cv, 0, 0, tc.width, tc.height);
      const thumb = tc.toDataURL('image/jpeg', 0.82);
      const zones = PuzzleEngine.zonesFor(cv, chosen.cols, chosen.rows);
      const token = user ? await user.getIdToken() : null;
      const prof = getProfile();
      const res = await api<{ id: string; ownerKey: string; obsKey: string }>('/api/puzzles', {
        token,
        body: {
          name: name.trim() || `${prof.name}'s puzzle`, ownerName: prof.name, image, thumb, w: ow, h: oh,
          cols: chosen.cols, rows: chosen.rows, hard, mystery, maxPlayers, password, registeredOnly,
          visibility: groupId ? visibility : (visibility === 'group' ? 'public' : visibility), groupId: groupId || null,
          zones, credit, clientId: clientId(),
        },
      });
      saveRoomKeys(res.id, { ownerKey: res.ownerKey, obsKey: res.obsKey });
      addRecentRoom(res.id);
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
                    <div className="flex items-center justify-between mb-3 gap-2">
                      <p className="text-sm text-gray-400">Free photos from Unsplash photographers via Lorem Picsum.</p>
                      <div className="flex gap-2 shrink-0">
                        <button type="button" onClick={surprise} className="btn-secondary !py-2 !px-3"><Dices size={16} /> Surprise me</button>
                        <button type="button" onClick={() => setPage(1 + Math.floor(Math.random() * 30))} className="btn-secondary !py-2 !px-3" title="More photos"><RefreshCw size={16} /></button>
                      </div>
                    </div>
                    {galleryLoading ? (
                      <div className="h-64 flex items-center justify-center text-gray-400"><Loader2 className="animate-spin" /></div>
                    ) : gallery.length ? (
                      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2">
                        {gallery.map(i => (
                          <button key={i.id} type="button" onClick={() => pickGallery(i)} className="group relative rounded-lg overflow-hidden aspect-[3/2] bg-white/5">
                            <img src={`https://picsum.photos/id/${i.id}/360/240`} alt={`Photo by ${i.author}`} loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                            <span className="absolute bottom-0 inset-x-0 text-[11px] text-white/90 bg-gradient-to-t from-black/70 to-transparent px-2 pt-4 pb-1 text-left truncate">{i.author}</span>
                          </button>
                        ))}
                      </div>
                    ) : <p className="text-sm text-gray-400 py-10 text-center">Couldn't load the gallery. Try Upload instead.</p>}
                  </>
                )}
                {source === 'upload' && (
                  <label
                    className="flex flex-col items-center justify-center gap-3 h-72 rounded-xl border-2 border-dashed border-white/15 hover:border-orange-400/60 cursor-pointer text-center px-4"
                    onDragOver={e => e.preventDefault()}
                    onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) loadPicture(URL.createObjectURL(f), null, false); }}
                  >
                    <Upload size={32} className="text-gray-400" />
                    <span className="text-white font-semibold">Drop a picture here or click to choose</span>
                    <span className="text-sm text-gray-400">JPG, PNG, WebP or GIF. Only upload pictures you're allowed to share.</span>
                    <input type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) loadPicture(URL.createObjectURL(f), null, false); }} />
                  </label>
                )}
                {source === 'link' && (
                  <form className="py-10 max-w-lg mx-auto" onSubmit={e => { e.preventDefault(); if (/^https?:\/\//.test(link)) loadPicture(link, null, true); else setErr('Paste a link starting with https://'); }}>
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
                  <button type="button" onClick={() => { setImg(null); setCredit(null); }} className="btn-secondary !py-1.5 !px-3 text-xs">Change picture</button>
                </div>
                <Cropper img={img} crop={crop} setCrop={setCrop} aspect={aspect} cols={chosen.cols} rows={chosen.rows} />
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
            <input className={input + ' mt-1.5 mb-4'} value={name} maxLength={60} onChange={e => setName(e.target.value)} placeholder={`${getProfile().name}'s puzzle`} />

            <div className="flex items-baseline justify-between">
              <label className="text-sm font-semibold text-white">Pieces</label>
              <span className="text-2xl font-bold text-orange-400 tabular-nums">{chosen.count}</span>
            </div>
            <input type="range" min={0} max={Math.max(0, options.length - 1)} value={Math.max(0, countIdx)} onChange={e => setCountIdx(Number(e.target.value))} className="w-full accent-orange-500 mt-1" disabled={!img} />
            <div className="flex justify-between text-xs text-gray-400 mb-4"><span>{options[0]?.count ?? 4}</span><span>{chosen.cols} × {chosen.rows}</span><span>{options[options.length - 1]?.count ?? 1500}</span></div>

            <label className="text-sm font-semibold text-white">Mode</label>
            <div className="grid grid-cols-2 gap-2 mt-1.5 mb-2">
              <button type="button" onClick={() => setHard(false)} className={`rounded-xl border p-3 text-left ${!hard ? 'border-orange-400 bg-orange-500/10' : 'border-white/10 bg-white/5'}`}>
                <Puzzle size={18} className="mb-1 text-orange-400" /><div className="text-sm font-semibold text-white">Normal</div><div className="text-xs text-gray-400">Pieces face the right way</div>
              </button>
              <button type="button" onClick={() => setHard(true)} className={`rounded-xl border p-3 text-left ${hard ? 'border-orange-400 bg-orange-500/10' : 'border-white/10 bg-white/5'}`}>
                <RotateCw size={18} className="mb-1 text-orange-400" /><div className="text-sm font-semibold text-white">Hard</div><div className="text-xs text-gray-400">Pieces are rotated too</div>
              </button>
            </div>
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
                <span>You can play as a guest. <button type="button" className="text-orange-400 underline" onClick={() => openAuth('signin')}>Sign in</button> to manage your puzzle from any device.</span>
              </p>
            )}
          </div>
        </div>
      </div>
    </PageLayout>
  );
}
