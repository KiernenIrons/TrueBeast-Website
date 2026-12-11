// Small building blocks shared by the puzzle room, settings and overlay.
import { useEffect, useRef, type ReactNode } from 'react';
import { Check, X, Lock, BadgeCheck, Sparkles } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { CURSORS, cursorDef, drawCursor, MEMBER_CURSOR_COUNT } from '@/puzzle/cursors';
import { PLAYER_COLORS, setProfile, useProfile } from '@/puzzle/settings';

export const ACCENT = '#fb7c37';
export const panel = 'bg-[#221a26]/95 border border-white/10 rounded-xl shadow-[0_20px_60px_rgba(0,0,0,0.5)] backdrop-blur text-[#ece4f0]';
export const iconBtn = 'h-9 w-9 inline-flex items-center justify-center rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/10 text-[#ece4f0] transition-colors disabled:opacity-40 disabled:cursor-not-allowed';
export const fieldCls = 'w-full rounded-lg bg-[#2d2433] border border-white/10 px-3 py-2 text-sm text-[#ece4f0] placeholder:text-[#8d7f97] focus:outline-none focus:border-[#fb7c37]/70';
export const primaryBtn = 'inline-flex items-center justify-center gap-2 rounded-lg bg-[#fb7c37] hover:bg-[#ff8f51] text-[#1b1019] font-semibold px-4 py-2 text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
export const ghostBtn = 'inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/10 text-[#ece4f0] font-medium px-4 py-2 text-sm transition-colors disabled:opacity-50';
export const dangerBtn = 'inline-flex items-center justify-center gap-2 rounded-lg border border-rose-400/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 font-medium px-4 py-2 text-sm transition-colors';

export function Check2({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode; disabled?: boolean }) {
  return (
    <label className={`flex items-start gap-3 py-1.5 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
      <button
        type="button" role="checkbox" aria-checked={checked} disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`mt-0.5 h-5 w-5 shrink-0 rounded-md border flex items-center justify-center transition-colors ${checked ? 'bg-[#fb7c37] border-[#fb7c37] text-[#1b1019]' : 'border-white/25 bg-white/[0.04]'}`}
      >
        {checked && <Check size={14} strokeWidth={3} />}
      </button>
      <span className="min-w-0">
        <span className="block text-sm text-[#ece4f0]">{label}</span>
        {hint && <span className="block text-xs text-[#a99bb3] mt-0.5">{hint}</span>}
      </span>
    </label>
  );
}

export function Seg<T extends string | number>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex rounded-lg bg-[#1a1320] p-1 gap-1">
      {options.map(([v, l]) => (
        <button key={String(v)} type="button" onClick={() => onChange(v)}
          className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${value === v ? 'bg-white/[0.12] text-white' : 'text-[#a99bb3] hover:text-white'}`}>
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
      {label && <div className="text-sm text-center text-[#d8cde0] mb-1">{label}</div>}
      <input
        type="range" min={min} max={max} step={step} value={value} disabled={disabled}
        onChange={e => onChange(Number(e.target.value))}
        className="tb-range w-full"
        style={{ background: `linear-gradient(to right, ${ACCENT} ${pct}%, rgba(255,255,255,0.18) ${pct}%)` }}
      />
      {ticks && (
        <div className="flex justify-between text-[11px] text-[#a99bb3] mt-1 px-0.5">
          {ticks.map(t => <span key={t}>{format ? format(t) : t}</span>)}
        </div>
      )}
    </div>
  );
}

export function SelectBox<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <select value={value} onChange={e => onChange(e.target.value as T)} className={fieldCls + ' appearance-none cursor-pointer'}>
      {options.map(([v, l]) => <option key={v} value={v} className="bg-[#2d2433]">{l}</option>)}
    </select>
  );
}

export function Divider({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 my-5 text-[#ece4f0] text-[15px] font-medium">
      <span className="flex-1 border-t border-dashed border-white/25" />{children}<span className="flex-1 border-t border-dashed border-white/25" />
    </div>
  );
}

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="mb-3">
      <div className="text-sm font-semibold text-[#ece4f0]">{label}</div>
      {hint && <div className="text-xs text-[#a99bb3] mb-1.5">{hint}</div>}
      <div className={hint ? '' : 'mt-1.5'}>{children}</div>
    </div>
  );
}

/** Modal shell. data-puzzle-modal makes the room ignore hotkeys while it's open. */
export function Modal({ title, onClose, children, width = 'max-w-xl', footer }: { title: ReactNode; onClose: () => void; children: ReactNode; width?: string; footer?: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div data-puzzle-modal className="fixed inset-0 z-[80] flex items-center justify-center bg-black/55 p-3 sm:p-6" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`${panel} w-full ${width} max-h-[92vh] flex flex-col`}>
        <div className="flex items-center justify-between px-5 pt-4 pb-3">
          <div className="text-lg font-medium">{title}</div>
          <button type="button" onClick={onClose} className="h-8 w-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-[#ece4f0]" aria-label="Close"><X size={18} /></button>
        </div>
        <div className="px-5 pb-5 overflow-y-auto tb-scroll">{children}</div>
        {footer && <div className="px-5 py-3 border-t border-white/10 flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

/** A small animated canvas showing a cursor (and optionally a name label). */
export function CursorSwatch({ id, color, size = 44, label, bg }: { id: string; color: string; size?: number; label?: string; bg?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = label ? size * 2.4 : size, h = size;
    cv.width = w * dpr; cv.height = h * dpr;
    const ctx = cv.getContext('2d')!;
    const def = cursorDef(id);
    let raf = 0;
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
      if (def.animated) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [id, color, size, label, bg]);
  return <canvas ref={ref} style={{ width: label ? size * 2.4 : size, height: size }} />;
}

/** Name, colour and cursor picker. Signed-in players use their site username; guests pick a guest name. */
export function ProfileEditor({ onChange, compact }: { onChange?: () => void; compact?: boolean }) {
  const profile = useProfile();
  const { openAuth } = useAuth();
  const set = (p: Parameters<typeof setProfile>[0]) => { setProfile(p); onChange?.(); };
  const statics = CURSORS.filter(c => !c.animated), animated = CURSORS.filter(c => c.animated);
  const grid = (list: typeof CURSORS) => (
    <div className="grid grid-cols-6 sm:grid-cols-8 gap-1.5">
      {list.map(c => {
        const locked = c.tier === 'member' && !profile.registered;
        return (
          <button key={c.id} type="button" title={locked ? `${c.name}: sign in to unlock` : c.name}
            onClick={() => locked ? openAuth('register') : set({ cursor: c.id })}
            className={`relative rounded-lg flex items-center justify-center p-1 border transition-colors ${profile.cursor === c.id ? 'border-[#fb7c37] bg-[#fb7c37]/15' : 'border-white/10 bg-white/[0.03] hover:bg-white/10'}`}>
            <span className={locked ? 'opacity-35 grayscale' : ''}><CursorSwatch id={c.id} color={profile.color} size={34} /></span>
            {locked && <span className="absolute bottom-0.5 right-0.5 w-4 h-4 rounded-full bg-[#1b1019] border border-white/20 flex items-center justify-center"><Lock size={9} /></span>}
          </button>
        );
      })}
    </div>
  );
  return (
    <div>
      {profile.registered ? (
        <Field label="Name">
          <div className="flex items-center gap-2 rounded-lg bg-[#2d2433] border border-white/10 px-3 py-2 text-sm">
            <BadgeCheck size={15} className="text-sky-300 shrink-0" />
            <span className="font-semibold truncate">{profile.name}</span>
            <a href="/account#general" className="ml-auto text-xs text-[#fb7c37] hover:underline shrink-0">Change username</a>
          </div>
          <div className="text-xs text-[#a99bb3] mt-1">Your TrueBeast username. You have every cursor unlocked.</div>
        </Field>
      ) : (
        <>
          <div className="rounded-xl border border-[#fb7c37]/40 bg-[#fb7c37]/10 p-3 mb-3">
            <div className="text-sm font-semibold flex items-center gap-1.5"><Sparkles size={15} className="text-[#fb7c37]" /> Make a free account</div>
            <div className="text-xs text-[#d8cde0] mt-0.5">Play with your TrueBeast username and a verified badge, and unlock {MEMBER_CURSOR_COUNT} more cursors, including animated ones and the TrueBeast cursors.</div>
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
      <Field label="Cursor" hint={profile.registered ? 'Other players see this cursor. Animated ones move for everyone.' : 'Locked cursors unlock with a free account.'}>
        <div className="text-xs uppercase tracking-wider text-[#a99bb3] mb-1">Static</div>
        {grid(statics)}
        <div className="text-xs uppercase tracking-wider text-[#a99bb3] mt-3 mb-1">Animated</div>
        {grid(animated)}
      </Field>
      {!compact && (
        <div className="flex flex-col items-center mt-2">
          <div className="rounded-lg overflow-hidden"><CursorSwatch id={profile.cursor} color={profile.color} size={64} label={profile.name} bg="#4e8d89" /></div>
          <div className="text-xs text-[#a99bb3] mt-1">Player preview</div>
        </div>
      )}
    </div>
  );
}

export const RANGE_CSS = `
.tb-range{-webkit-appearance:none;appearance:none;height:6px;border-radius:999px;outline:none}
.tb-range::-webkit-slider-thumb{-webkit-appearance:none;width:18px;height:18px;border-radius:50%;background:#fff;border:4px solid ${ACCENT};cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.4)}
.tb-range::-moz-range-thumb{width:12px;height:12px;border-radius:50%;background:#fff;border:4px solid ${ACCENT};cursor:pointer}
.tb-scroll::-webkit-scrollbar{width:8px}.tb-scroll::-webkit-scrollbar-thumb{background:rgba(255,255,255,.18);border-radius:8px}
`;
