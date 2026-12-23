// Small building blocks shared by the puzzle room, settings and overlay.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PuzzleEngine } from '@/puzzle/engine';
import { X, Lock, BadgeCheck, Sparkles, Gift, Trophy } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { LEGACY_CURSORS, cursorDef, drawCursor, imageCursors, xmasWindow, xmasOffered, onCursorsChange, useCursorList, type CursorDef } from '@/puzzle/cursors';
import { claimCursorUnlock } from '@/puzzle/account';
import { PLAYER_COLORS, setProfile, useProfile } from '@/puzzle/settings';

// TrueBeast "Stream Glow" look: deep plum glass, orange accent with a soft glow, Barlow Condensed headings.
export const ACCENT = '#fb7c37';
export const display = 'tb-display';
export const panel = 'tb-glass rounded-2xl text-[#f1e8ee]';
export const iconBtn = 'h-9 w-9 inline-flex items-center justify-center rounded-xl bg-white/[0.05] hover:bg-[#fb7c37]/20 hover:text-white text-[#e6d9e2] transition-colors disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-white/[0.05]';
export const fieldCls = 'w-full rounded-xl bg-[#140b13]/70 border border-white/[0.09] px-3 py-2 text-sm text-[#f1e8ee] placeholder:text-[#8f7a8a] focus:outline-none focus:border-[#fb7c37]/70 focus:shadow-[0_0_0_3px_rgba(251,124,55,0.15)]';
export const primaryBtn = 'inline-flex items-center justify-center gap-2 rounded-xl bg-[#fb7c37] hover:bg-[#ff8d4d] text-[#1a0c08] font-bold px-4 py-2 text-sm transition-all shadow-[0_6px_20px_-6px_rgba(251,124,55,0.7)] hover:shadow-[0_8px_26px_-6px_rgba(251,124,55,0.9)] disabled:opacity-50 disabled:shadow-none disabled:cursor-not-allowed';
export const ghostBtn = 'inline-flex items-center justify-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.04] hover:bg-white/[0.09] hover:border-white/25 text-[#f1e8ee] font-semibold px-4 py-2 text-sm transition-colors disabled:opacity-50';
export const dangerBtn = 'inline-flex items-center justify-center gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-200 font-semibold px-4 py-2 text-sm transition-colors';

/** Small uppercase label used above groups. */
export function Eyebrow({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`tb-display text-[12px] tracking-[0.14em] text-[#fb7c37] ${className}`}>{children}</div>;
}

/** On/off switch row: label (and hint) on the left, pill switch on the right. */
export function Check2({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode; disabled?: boolean }) {
  return (
    <div className={`flex items-center gap-4 py-2 ${disabled ? 'opacity-50' : 'cursor-pointer'}`} onClick={() => !disabled && onChange(!checked)}>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-[#f1e8ee]">{label}</span>
        {hint && <span className="block text-xs text-[#a6909f] mt-0.5 leading-snug">{hint}</span>}
      </span>
      <button
        type="button" role="switch" aria-checked={checked} disabled={disabled}
        onClick={e => { e.stopPropagation(); onChange(!checked); }}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-all ${checked ? 'bg-[#fb7c37] shadow-[0_0_14px_rgba(251,124,55,0.55)]' : 'bg-white/[0.12]'}`}
      >
        <span className={`absolute top-1 h-4 w-4 rounded-full transition-all ${checked ? 'left-6 bg-[#1a0c08]' : 'left-1 bg-[#d8c8d2]'}`} />
      </button>
    </div>
  );
}

export function Seg<T extends string | number>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex rounded-xl bg-[#140b13]/70 border border-white/[0.07] p-1 gap-1">
      {options.map(([v, l]) => (
        <button key={String(v)} type="button" onClick={() => onChange(v)}
          className={`flex-1 rounded-lg px-3 py-1.5 text-sm font-semibold transition-all ${value === v ? 'bg-[#fb7c37] text-[#1a0c08] shadow-[0_4px_14px_-4px_rgba(251,124,55,0.8)]' : 'text-[#a6909f] hover:text-white hover:bg-white/[0.05]'}`}>
          {l}
        </button>
      ))}
    </div>
  );
}

export function Range({ value, min, max, step = 0.01, onChange, ticks, format, disabled, label }: {
  value: number; min: number; max: number; step?: number; onChange: (v: number) => void;
  ticks?: number[]; format?: (v: number) => string; disabled?: boolean; label?: ReactNode;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className={disabled ? 'opacity-40 pointer-events-none' : ''}>
      {label && <div className="text-sm text-[#e6d9e2] mb-2">{label}</div>}
      <input
        type="range" min={min} max={max} step={step} value={value} disabled={disabled}
        onChange={e => onChange(Number(e.target.value))}
        className="tb-range w-full"
        style={{ background: `linear-gradient(to right, #c2367a 0%, ${ACCENT} ${pct}%, rgba(255,255,255,0.12) ${pct}%)` }}
      />
      {ticks && (
        <div className="flex justify-between text-[11px] text-[#8f7a8a] mt-1.5 px-0.5 tabular-nums">
          {ticks.map(t => <span key={t}>{format ? format(t) : t}</span>)}
        </div>
      )}
    </div>
  );
}

export function SelectBox<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <select value={value} onChange={e => onChange(e.target.value as T)} className={fieldCls + ' appearance-none cursor-pointer'}>
      {options.map(([v, l]) => <option key={v} value={v} className="bg-[#241622]">{l}</option>)}
    </select>
  );
}

/** Section heading: orange bar + Barlow title, with a fading hairline. */
export function Divider({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-2.5 mt-6 mb-3 first:mt-0">
      <span className="h-4 w-1 rounded-full bg-gradient-to-b from-[#fb7c37] to-[#c2367a]" />
      <span className="tb-display text-[17px] text-white">{children}</span>
      <span className="flex-1 h-px bg-gradient-to-r from-white/15 to-transparent" />
    </div>
  );
}

/** A soft card that groups related settings. */
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl bg-white/[0.035] border border-white/[0.07] px-4 py-2 ${className}`}>{children}</div>;
}

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="mb-3">
      <div className="text-sm font-semibold text-[#f1e8ee]">{label}</div>
      {hint && <div className="text-xs text-[#a6909f] mb-1.5 leading-snug">{hint}</div>}
      <div className={hint ? '' : 'mt-1.5'}>{children}</div>
    </div>
  );
}

/** Modal shell. data-puzzle-modal makes the room ignore hotkeys while it's open. */
export function Modal({ title, onClose, children, width = 'max-w-xl', footer, bare }: { title: ReactNode; onClose: () => void; children: ReactNode; width?: string; footer?: ReactNode; bare?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div data-puzzle-modal className="fixed inset-0 z-[80] flex items-center justify-center bg-[#0d060c]/70 backdrop-blur-[2px] p-3 sm:p-6" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`${panel} tb-pop w-full ${width} max-h-[92vh] flex flex-col overflow-hidden`}>
        <div className="tb-glowtop flex items-center justify-between px-5 pt-4 pb-3">
          <div className="tb-display text-[22px] text-white">{title}</div>
          <button type="button" onClick={onClose} className="h-8 w-8 rounded-full bg-white/[0.06] hover:bg-[#fb7c37] hover:text-[#1a0c08] flex items-center justify-center text-[#e6d9e2] transition-colors" aria-label="Close"><X size={16} /></button>
        </div>
        {bare ? children : <div className="px-5 pb-5 overflow-y-auto tb-scroll">{children}</div>}
        {footer && <div className="px-5 py-3 border-t border-white/[0.07] bg-black/15 flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

/** A small animated canvas showing a cursor (and optionally a name label). */
// All cursor previews share ONE animation loop at ~30fps, and only previews on screen animate. Each preview used
// to run its own 60fps loop, which halved the frame rate while the cursor picker was open.
type SwatchJob = { draw: (t: number) => void; on: boolean };
const swatchJobs = new Set<SwatchJob>();
let swatchRaf = 0, swatchLast = 0;
function swatchTick(t: number) {
  swatchRaf = 0;
  if (t - swatchLast >= 32) { swatchLast = t; for (const j of swatchJobs) if (j.on) j.draw(t); }
  if (swatchJobs.size) swatchRaf = requestAnimationFrame(swatchTick);
}
function addSwatchJob(j: SwatchJob) {
  swatchJobs.add(j);
  if (!swatchRaf) swatchRaf = requestAnimationFrame(swatchTick);
  return () => { swatchJobs.delete(j); };
}

/** still: draw one frame and don't animate (locked cursors in the picker animate only on hover). */
export function CursorSwatch({ id, color, size = 44, label, bg, still }: { id: string; color: string; size?: number; label?: string; bg?: string; still?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const listVersion = useCursorList();
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = label ? size * 2.4 : size, h = size;
    if (cv.width !== Math.round(w * dpr)) cv.width = Math.round(w * dpr);
    if (cv.height !== Math.round(h * dpr)) cv.height = Math.round(h * dpr);
    const ctx = cv.getContext('2d')!;
    const def = cursorDef(id);
    const trail: { x: number; y: number; t: number }[] = [];
    const draw = (t: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h); }
      const s = size / 44;
      let x = (label ? w * 0.38 : w * 0.3), y = h * 0.22;
      if (def.anim === 'comet') {
        x += Math.cos(t / 500) * 6 * s; y += Math.sin(t / 500) * 4 * s;
        trail.push({ x, y, t }); if (trail.length > 12) trail.shift();
      }
      drawCursor(ctx, def, x, y, s * 1.05, t, color, trail);
      if (label) {
        ctx.font = `600 ${11 * s}px Inter, system-ui, sans-serif`;
        const tw = ctx.measureText(label).width + 10 * s;
        ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(x - tw / 2 + 8 * s, h * 0.72, tw, 17 * s, 5 * s); ctx.fill();
        ctx.fillStyle = '#140c14'; ctx.fillText(label, x - tw / 2 + 13 * s, h * 0.72 + 12.5 * s);
      }
    };
    draw(still ? 0 : performance.now());
    if (!def.animated || still) {
      // the TrueBeast logo image may still be loading: redraw once it's there
      if (def.kind === 'logo') { const t = setTimeout(() => draw(0), 400); return () => clearTimeout(t); }
      if (def.kind === 'image') return onCursorsChange(() => draw(0)); // its picture may still be loading
      return;
    }
    const job: SwatchJob = { draw, on: false };
    const io = new IntersectionObserver(([en]) => { job.on = en.isIntersecting; });
    io.observe(cv);
    const remove = addSwatchJob(job);
    return () => { io.disconnect(); remove(); };
  }, [id, color, size, label, bg, still, listVersion]);
  return <canvas ref={ref} style={{ width: label ? size * 2.4 : size, height: size }} />;
}

/** Name, colour and cursor picker. Signed-in players use their site username; guests pick a guest name. */
export function ProfileEditor({ onChange, compact }: { onChange?: () => void; compact?: boolean }) {
  const profile = useProfile();
  const { openAuth, user } = useAuth();
  useCursorList();
  const [offer, setOffer] = useState<{ id: string; free: boolean } | null>(null); // special cursor the player is about to unlock
  const [unlockErr, setUnlockErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const set = (p: Parameters<typeof setProfile>[0]) => { setProfile(p); onChange?.(); };
  const picksOk = profile.registered && profile.unlockKnown && !profile.allCursors && profile.picksLeft > 0;
  const xmasFree = profile.registered && profile.unlockKnown && !profile.allCursors && profile.xmasOpen && xmasOffered() && !profile.xmasClaimed;
  const allowed = (c: CursorDef) => c.tier === 'free' || profile.allCursors || profile.unlocked.includes(c.id);
  /** what tapping a locked cursor does: 'free' Christmas claim, 'pick' spends a pick, or null (can't yet) */
  const unlockWay = (c: CursorDef): 'free' | 'pick' | null => {
    if (c.tier === 'christmas') return !profile.xmasOpen ? null : xmasFree ? 'free' : picksOk ? 'pick' : null;
    return picksOk ? 'pick' : null;
  };
  const canPick = picksOk || xmasFree;
  const firstPick = picksOk && !profile.unlocked.length;
  const claim = async (id: string) => {
    if (!user) return;
    setBusy(true); setUnlockErr('');
    try { await claimCursorUnlock(user, id); setOffer(null); onChange?.(); }
    catch (e) { setUnlockErr((e as Error).message); }
    finally { setBusy(false); }
  };
  // Uploaded cursors are the current set; until there are any, the old drawn ones are offered as before.
  const uploaded = imageCursors().filter(c => !c.img!.hidden || profile.unlocked.includes(c.id));
  const legacyOn = !uploaded.some(c => c.tier !== 'christmas');
  const classic = LEGACY_CURSORS.filter(c => c.id === 'arrow');
  const christmas = uploaded.filter(c => c.tier === 'christmas' && (xmasOffered() || allowed(c)));
  const current = [...classic, ...uploaded.filter(c => c.tier === 'free'), ...uploaded.filter(c => c.tier === 'pick')];
  const older = LEGACY_CURSORS.filter(c => c.id !== 'arrow' && (profile.allCursors || profile.kept.includes(c.id) || profile.unlocked.includes(c.id) || profile.cursor === c.id));
  const nextXmas = new Date(xmasWindow().from || Date.now()).getFullYear();
  const grid = (list: CursorDef[]) => (
    <div className="grid grid-cols-6 sm:grid-cols-8 gap-1.5">
      {list.map(c => {
        const locked = !allowed(c);
        const way = locked ? unlockWay(c) : null;
        const title = !locked ? c.name
          : !profile.registered ? `${c.name}: make a free account to unlock cursors`
          : way === 'free' ? `${c.name}: claim it as your free Christmas cursor`
          : way === 'pick' ? `${c.name}: unlock this with a cursor pick`
          : c.tier === 'christmas' && !profile.xmasOpen ? `${c.name}: Christmas cursors come back in December ${nextXmas}`
          : `${c.name}: earn ${profile.nextPickAt - profile.points} more puzzle points for your next pick`;
        const on = profile.cursor === c.id || offer?.id === c.id;
        return (
          <button key={c.id} type="button" title={title} onPointerEnter={() => setHover(c.id)} onPointerLeave={() => setHover(h => (h === c.id ? null : h))}
            onClick={() => !locked ? set({ cursor: c.id }) : !profile.registered ? openAuth('register') : way ? setOffer({ id: c.id, free: way === 'free' }) : undefined}
            className={`relative rounded-xl flex items-center justify-center p-1 border transition-all ${on ? 'border-[#fb7c37] bg-[#fb7c37]/15 shadow-[0_0_14px_-2px_rgba(251,124,55,0.6)]' : way ? 'border-[#fb7c37]/25 bg-white/[0.03] hover:bg-[#fb7c37]/10' : 'border-white/[0.07] bg-white/[0.03] hover:bg-white/[0.08]'} ${locked && !way && profile.registered ? 'cursor-not-allowed' : ''}`}>
            <span className={locked ? 'opacity-60 saturate-50' : ''}><CursorSwatch id={c.id} color={profile.color} size={34} still={locked && hover !== c.id && offer?.id !== c.id} /></span>
            {locked && <span className="absolute bottom-0.5 right-0.5 w-4 h-4 rounded-full bg-[#1b1019] border border-white/20 flex items-center justify-center">{way === 'free' ? <Gift size={9} className="text-[#fb7c37]" /> : <Lock size={9} />}</span>}
          </button>
        );
      })}
    </div>
  );
  const sections: [string, CursorDef[]][] = legacyOn
    ? [['Christmas', christmas], ['Classic', LEGACY_CURSORS.filter(c => !c.animated)], ['Animated', LEGACY_CURSORS.filter(c => c.animated)]]
    : [['Christmas', christmas], ['Cursors', current], ['Your older cursors', older]];
  return (
    <div>
      {profile.registered ? (
        <Field label="Name">
          <div className="flex items-center gap-2 rounded-xl bg-[#140b13]/70 border border-white/[0.09] px-3 py-2 text-sm">
            <BadgeCheck size={15} className="text-sky-300 shrink-0" />
            <span className="font-semibold truncate">{profile.name}</span>
            <a href="/account#general" className="ml-auto text-xs text-[#fb7c37] hover:underline shrink-0">Change username</a>
          </div>
          <div className="text-xs text-[#a99bb3] mt-1">Your TrueBeast username{profile.allCursors ? '. You have every cursor.' : profile.unlocked.length ? `. Unlocked: ${profile.unlocked.map(id => cursorDef(id).name).join(', ')}.` : '.'}</div>
          {profile.unlockKnown && !profile.allCursors && <PointsCard />}
          {xmasFree && !offer && (
            <div className="rounded-2xl border border-emerald-400/35 p-3.5 mt-3" style={{ background: 'linear-gradient(135deg, rgba(22,120,70,0.28), rgba(190,30,45,0.2) 65%, rgba(251,124,55,0.12))' }}>
              <div className="tb-display text-[17px] text-white flex items-center gap-1.5">🎄 Free Christmas cursor</div>
              <div className="text-xs text-[#e3eee6] mt-0.5">Pick any cursor in the Christmas row below. It's yours to keep, but you can only claim it until January 6.</div>
            </div>
          )}
          {profile.kept.length > 0 && !legacyOn && (
            <div className="text-xs text-[#d8cde0] mt-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2">✨ The cursors got a makeover. You keep the ones you had (under "Your older cursors"), and your picks were given back to spend on the new ones.</div>
          )}
          {(picksOk || offer) && (
            <div className="rounded-2xl border border-[#fb7c37]/40 p-3.5 mt-3" style={{ background: 'linear-gradient(135deg, rgba(251,124,55,0.18), rgba(168,36,104,0.14) 60%, rgba(100,50,196,0.14))' }}>
              <div className="tb-display text-[17px] text-white flex items-center gap-1.5"><Gift size={15} className="text-[#fb7c37]" /> {offer?.free ? 'Your free Christmas cursor' : firstPick ? 'Pick your free cursor' : profile.picksLeft > 1 ? `You have ${profile.picksLeft} cursor picks` : 'You earned a cursor pick'}</div>
              {offer ? (
                <div className="flex items-center gap-3 mt-2">
                  <span className="rounded-xl bg-black/25 p-1"><CursorSwatch id={offer.id} color={profile.color} size={40} /></span>
                  <div className="text-xs text-[#e6d9e2] flex-1">{offer.free ? 'Claim' : 'Unlock'} <b className="text-white">{cursorDef(offer.id).name}</b>? It's yours to keep.{offer.free ? ' This is your free Christmas one.' : profile.picksLeft === 1 ? ' This uses your last pick for now.' : ''}</div>
                  <button type="button" className={primaryBtn + ' !py-1.5 text-xs'} disabled={busy} onClick={() => claim(offer.id)}>{busy ? 'Unlocking…' : offer.free ? 'Claim it' : 'Unlock it'}</button>
                  <button type="button" className={ghostBtn + ' !py-1.5 text-xs'} onClick={() => setOffer(null)}>Back</button>
                </div>
              ) : <div className="text-xs text-[#d8cde0] mt-0.5">{firstPick ? 'Your account comes with 1 special cursor of your choice, and you earn more by playing.' : 'Your puzzle points earned you another special cursor.'} Tap any locked cursor below to choose it.</div>}
              {unlockErr && <div className="text-xs text-rose-300 mt-2">{unlockErr}</div>}
            </div>
          )}
        </Field>
      ) : (
        <>
          <div className="rounded-2xl border border-[#fb7c37]/35 p-3.5 mb-3" style={{ background: 'linear-gradient(135deg, rgba(251,124,55,0.16), rgba(168,36,104,0.14) 60%, rgba(100,50,196,0.14))' }}>
            <div className="tb-display text-[17px] text-white flex items-center gap-1.5"><Sparkles size={15} className="text-[#fb7c37]" /> Make a free account</div>
            <div className="text-xs text-[#d8cde0] mt-0.5">{xmasOffered() && <>Get a <b className="text-white">free Christmas cursor</b> (until January 6), </>}{xmasOffered() ? 'pick' : 'Pick'} <b className="text-white">1 special cursor right away</b> (animated ones included), then <b className="text-white">earn more</b> with puzzle points: every piece you connect counts. You also get your own username and a verified badge. It's free and takes a minute.</div>
            <div className="flex gap-2 mt-2.5">
              <button type="button" className={primaryBtn + ' !py-1.5 text-xs'} onClick={() => openAuth('register')}>Create free account</button>
              <button type="button" className={ghostBtn + ' !py-1.5 text-xs'} onClick={() => openAuth('signin')}>Sign in</button>
            </div>
          </div>
          <Field label="Guest name">
            <input className={fieldCls} maxLength={24} defaultValue={profile.name}
              onBlur={e => set({ name: e.target.value })}
              onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
          </Field>
        </>
      )}
      <Field label="Colour">
        <div className="flex flex-wrap gap-1.5 items-center">
          {PLAYER_COLORS.map(c => (
            <button key={c} type="button" onClick={() => set({ color: c })} aria-label={c}
              className={`h-7 w-7 rounded-full border-2 ${profile.color === c ? 'border-white scale-110' : 'border-transparent'}`} style={{ background: c }} />
          ))}
          <label className="h-7 w-7 rounded-full border-2 border-dashed border-white/40 overflow-hidden cursor-pointer relative" title="Custom colour">
            <input type="color" value={profile.color} onChange={e => set({ color: e.target.value })} className="absolute inset-0 opacity-0 cursor-pointer" />
            <span className="absolute inset-0 flex items-center justify-center text-xs">+</span>
          </label>
        </div>
      </Field>
      <Field label="Cursor" hint={!profile.registered ? 'Make a free account to unlock locked cursors.' : canPick ? 'Tap a locked cursor to unlock it with a pick.' : profile.allCursors ? 'Other players see this cursor. Animated ones move for everyone.' : 'Locked cursors open up as you earn picks with puzzle points.'}>
        {sections.filter(([, l]) => l.length).map(([name, l], i) => (
          <div key={name}>
            <Eyebrow className={(i ? 'mt-3 ' : '') + 'mb-1.5'}>{name === 'Christmas' ? '🎄 Christmas' : name}</Eyebrow>
            {grid(l)}
          </div>
        ))}
      </Field>
      {!compact && (
        <div className="flex flex-col items-center mt-2">
          <div className="rounded-2xl overflow-hidden border border-white/[0.08]"><CursorSwatch id={profile.cursor} color={profile.color} size={64} label={profile.name} bg="#2a1a2b" /></div>
          <div className="text-xs text-[#a6909f] mt-1">How others see you</div>
        </div>
      )}
    </div>
  );
}

export const RANGE_CSS = `
.tb-range{-webkit-appearance:none;appearance:none;height:6px;border-radius:999px;outline:none}
.tb-range::-webkit-slider-thumb{-webkit-appearance:none;width:18px;height:18px;border-radius:50%;background:#1a0c08;border:3px solid ${ACCENT};cursor:pointer;box-shadow:0 0 0 4px rgba(251,124,55,.18),0 0 12px rgba(251,124,55,.6)}
.tb-range::-moz-range-thumb{width:12px;height:12px;border-radius:50%;background:#1a0c08;border:3px solid ${ACCENT};cursor:pointer;box-shadow:0 0 12px rgba(251,124,55,.6)}
.tb-scroll::-webkit-scrollbar{width:8px}.tb-scroll::-webkit-scrollbar-thumb{background:rgba(251,124,55,.25);border-radius:8px}.tb-scroll::-webkit-scrollbar-thumb:hover{background:rgba(251,124,55,.45)}
.tb-display{font-family:'Barlow Condensed',Inter,system-ui,sans-serif;font-weight:700;text-transform:uppercase;letter-spacing:.03em;line-height:1.05}
.tb-glass{background:linear-gradient(180deg,rgba(43,25,40,.94),rgba(27,16,25,.94));border:1px solid rgba(255,255,255,.08);box-shadow:0 24px 60px -12px rgba(0,0,0,.65),inset 0 1px 0 rgba(255,255,255,.06);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}
.tb-glowtop{background:radial-gradient(120% 140% at 0% 0%,rgba(222,92,40,.22),transparent 55%),radial-gradient(120% 160% at 100% 0%,rgba(100,50,196,.22),transparent 55%)}
.tb-pop{animation:tbPop .16s ease-out}
@keyframes tbPop{from{opacity:0;transform:translateY(6px) scale(.985)}to{opacity:1;transform:none}}
.tb-dock-btn{position:relative;height:42px;width:42px;display:inline-flex;align-items:center;justify-content:center;border-radius:14px;color:#e6d9e2;transition:background .15s,color .15s,box-shadow .15s}
.tb-dock-btn:hover:not(:disabled){background:rgba(251,124,55,.16);color:#fff}
.tb-dock-btn:disabled{opacity:.35;cursor:not-allowed}
@keyframes tbNudge{0%,100%{box-shadow:0 0 0 0 rgba(251,124,55,0)}50%{box-shadow:0 0 0 4px rgba(251,124,55,.35),0 0 24px -4px rgba(251,124,55,.8)}}
.tb-cursor-nudge{animation:tbNudge 2.2s ease-in-out infinite}
@media (prefers-reduced-motion:reduce){.tb-cursor-nudge{animation:none;box-shadow:0 0 0 2px rgba(251,124,55,.5)}}
.tb-dock-btn[data-on="1"]{background:#fb7c37;color:#1a0c08;box-shadow:0 0 18px -2px rgba(251,124,55,.75)}
.tb-dock-btn .tb-tip{position:absolute;right:calc(100% + 10px);top:50%;transform:translateY(-50%);white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .12s;font-size:12px;font-weight:600;padding:4px 8px;border-radius:8px;background:#120a11;color:#f1e8ee;border:1px solid rgba(255,255,255,.08)}
.tb-dock-btn:hover .tb-tip{opacity:1}
@media (min-width:640px){.tb-dock .tb-tip{right:auto;left:50%;top:auto;bottom:calc(100% + 12px);transform:translateX(-50%)}}
@media (hover:none){.tb-dock-btn .tb-tip{display:none}}
`;

/** Puzzle points progress: how close the player is to their next cursor pick, and how to earn points. */
export function PointsCard() {
  const p = useProfile();
  const span = Math.max(1, p.nextPickAt - p.prevPickAt);
  const pct = Math.min(100, Math.max(0, ((p.points - p.prevPickAt) / span) * 100));
  return (
    <div className="rounded-2xl border border-white/[0.09] bg-white/[0.03] p-3.5 mt-3">
      <div className="flex items-center gap-2">
        <Trophy size={15} className="text-[#fb7c37] shrink-0" />
        <span className="tb-display text-[17px] text-white">Puzzle points</span>
        <span className="ml-auto tb-display text-[19px] text-[#fb7c37]">{p.points.toLocaleString()}</span>
      </div>
      <div className="h-2 rounded-full bg-white/10 overflow-hidden mt-2">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: 'linear-gradient(90deg,#fb7c37,#e0457b,#8b5cf6)' }} />
      </div>
      <div className="flex text-[11px] text-[#a99bb3] mt-1">
        <span>{(p.nextPickAt - p.points).toLocaleString()} more for your next cursor pick</span>
        <span className="ml-auto">{p.nextPickAt.toLocaleString()}</span>
      </div>
      <div className="text-xs text-[#d8cde0] mt-2"><b className="text-white">+1</b> for every piece you connect · <b className="text-white">bonus</b> for helping finish a puzzle (up to +100 on big ones)</div>
    </div>
  );
}

/** The puzzle picture for previews: an <img> for still puzzles, or a canvas that follows the playing GIF. */
export function LivePicture({ engine, src, className }: { engine: PuzzleEngine | null; src: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!engine?.meta?.anim) return;
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const f = engine.animFrame(), cv = ref.current;
      if (!f) return;
      if (!live) setLive(true);
      if (!cv) return;
      if (cv.width !== f.width || cv.height !== f.height) { cv.width = f.width; cv.height = f.height; }
      cv.getContext('2d')!.drawImage(f, 0, 0);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [engine, live]);
  return live
    ? <canvas ref={ref} className={className + ' object-contain'} />
    : <img src={src} alt="Puzzle preview" className={className} draggable={false} />;
}
